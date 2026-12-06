from datetime import datetime
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


FEATURE_COLUMNS = [
    "lag_1",
    "lag_2",
    "lag_3",
    "lag_7",
    "rolling_mean_3",
    "rolling_mean_7",
    "rolling_std_7",
    "day_of_week",
    "is_weekend",
    "day_of_month",
]


def buat_fitur_time_series(df_penjualan_harian: pd.DataFrame) -> pd.DataFrame:
    """
    Membangun fitur time-series secara kausal (strictly shifted) tanpa data leakage
    untuk memprediksi total_porsi harian UMKM.

    Parameters
    ----------
    df_penjualan_harian : DataFrame
        Kolom wajib: tanggal, total_porsi

    Returns
    -------
    DataFrame
        DataFrame dengan kolom fitur time-series siap latih/prediksi.
    """
    if df_penjualan_harian is None or df_penjualan_harian.empty:
        raise ValueError("df_penjualan_harian tidak boleh kosong.")

    if not {"tanggal", "total_porsi"}.issubset(df_penjualan_harian.columns):
        raise ValueError("df_penjualan_harian harus memiliki kolom 'tanggal' dan 'total_porsi'.")

    df = df_penjualan_harian[["tanggal", "total_porsi"]].copy()
    df["tanggal"] = pd.to_datetime(df["tanggal"])
    df = df.sort_values("tanggal").reset_index(drop=True)

    # Pastikan kalender harian kontinu tanpa tanggal terlewat
    full_dates = pd.date_range(start=df["tanggal"].min(), end=df["tanggal"].max(), freq="D")
    df = (
        pd.DataFrame({"tanggal": full_dates})
        .merge(df, on="tanggal", how="left")
        .fillna({"total_porsi": 0})
    )
    df["total_porsi"] = df["total_porsi"].astype(float)

    # Fitur lag historis (strictly shifted agar bebas data leakage)
    df["lag_1"] = df["total_porsi"].shift(1)
    df["lag_2"] = df["total_porsi"].shift(2)
    df["lag_3"] = df["total_porsi"].shift(3)
    df["lag_7"] = df["total_porsi"].shift(7)

    # Statistik rolling historis dari data sebelum hari t
    shifted_series = df["total_porsi"].shift(1)
    df["rolling_mean_3"] = shifted_series.rolling(window=3, min_periods=1).mean()
    df["rolling_mean_7"] = shifted_series.rolling(window=7, min_periods=1).mean()
    df["rolling_std_7"] = shifted_series.rolling(window=7, min_periods=2).std().fillna(0.0)

    # Fitur kalender operasional warung
    df["day_of_week"] = df["tanggal"].dt.dayofweek
    df["is_weekend"] = (df["day_of_week"] >= 4).astype(int)  # Jumat (4), Sabtu (5), Minggu (6)
    df["day_of_month"] = df["tanggal"].dt.day

    # Imputasi kausal untuk baris awal (hari 1..7) menggunakan nilai historis yang tersedia
    fallback_val = df["total_porsi"].iloc[:7].mean() if len(df) >= 7 else df["total_porsi"].mean()
    for col in ["lag_1", "lag_2", "lag_3", "lag_7", "rolling_mean_3", "rolling_mean_7"]:
        df[col] = df[col].bfill().fillna(fallback_val)

    return df


def _buat_kandidat_model(random_state: int = 42) -> dict:
    """Mendefinisikan kandidat model regresi time-series untuk dibandingkan."""
    return {
        "Ridge Regression": Pipeline([
            ("scaler", StandardScaler()),
            ("model", Ridge(alpha=10.0, random_state=random_state)),
        ]),
        "Random Forest Regressor": RandomForestRegressor(
            n_estimators=120,
            max_depth=5,
            min_samples_leaf=2,
            random_state=random_state,
        ),
        "Gradient Boosting Regressor": GradientBoostingRegressor(
            n_estimators=100,
            learning_rate=0.05,
            max_depth=3,
            random_state=random_state,
        ),
    }


def _hitung_metrik_regresi(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    """Menghitung MAE, RMSE, dan MAPE (%) pada evaluasi forecasting."""
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)

    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(np.sqrt(mean_squared_error(y_true, y_pred)))

    valid_mask = y_true > 0
    if np.any(valid_mask):
        mape = float(
            np.mean(np.abs((y_true[valid_mask] - y_pred[valid_mask]) / y_true[valid_mask])) * 100.0
        )
    else:
        mape = 0.0

    return {
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "mape_persen": round(mape, 2),
    }


def _walk_forward_backtest(
    df_feat: pd.DataFrame,
    model_factory,
    min_train_days: int = 10,
) -> np.ndarray:
    """
    Menghasilkan prediksi out-of-sample (walk-forward expanding window) untuk seluruh periode
    historis agar setiap hari diprediksi hanya dari data sebelum hari tersebut.
    """
    n = len(df_feat)
    preds = np.zeros(n, dtype=float)

    for i in range(n):
        if i < min_train_days:
            # Periode warmup awal: gunakan rolling_mean_7 historis
            preds[i] = max(1.0, round(float(df_feat.loc[i, "rolling_mean_7"])))
        else:
            X_tr = df_feat.loc[: i - 1, FEATURE_COLUMNS]
            y_tr = df_feat.loc[: i - 1, "total_porsi"]
            X_te = df_feat.loc[[i], FEATURE_COLUMNS]

            mdl = model_factory()
            mdl.fit(X_tr, y_tr)
            pred_val = float(mdl.predict(X_te)[0])
            preds[i] = max(1.0, round(pred_val))

    return preds


def latih_dan_evaluasi_forecasting(
    df_penjualan_harian: pd.DataFrame,
    test_days: int = 7,
    random_state: int = 42,
) -> dict:
    """
    Melatih dan membandingkan model time-series forecasting menggunakan Temporal Holdout Split
    (tanpa random shuffle agar bebas data leakage), memilih model terbaik berdasarkan MAE,
    dan menghasilkan df_forecast out-of-sample yang siap dipakai recommendation_engine.py.

    Returns
    -------
    dict
        Berisi:
        - best_model_name: str
        - best_model: fitted estimator pada seluruh data historis
        - feature_columns: list[str]
        - residual_std: float
        - comparison_df: DataFrame perbandingan model (MAE, RMSE, MAPE)
        - df_forecast: DataFrame dengan kolom ['tanggal', 'prediksi_porsi']
    """
    df_feat = buat_fitur_time_series(df_penjualan_harian)
    if len(df_feat) <= test_days + 5:
        raise ValueError(
            f"Data historis minimal {test_days + 6} hari untuk evaluasi temporal split."
        )

    split_idx = len(df_feat) - test_days
    train_df = df_feat.iloc[:split_idx].copy()
    test_df = df_feat.iloc[split_idx:].copy()

    X_train = train_df[FEATURE_COLUMNS]
    y_train = train_df["total_porsi"].values
    X_test = test_df[FEATURE_COLUMNS]
    y_test = test_df["total_porsi"].values

    kandidat = _buat_kandidat_model(random_state=random_state)
    hasil_evaluasi = []

    # 1. Evaluasi Baseline (7-Day Moving Average)
    baseline_pred = np.maximum(1.0, np.round(test_df["rolling_mean_7"].values))
    metrik_base = _hitung_metrik_regresi(y_test, baseline_pred)
    hasil_evaluasi.append({
        "model": "Baseline (7-Day Moving Average)",
        "tipe": "Statistical Baseline",
        **metrik_base,
        "keterangan": "Acuan dasar rata-rata 7 hari sebelumnya",
    })

    # 2. Evaluasi Kandidat Model ML (Scikit-Learn)
    for nama_model, estimator in kandidat.items():
        estimator.fit(X_train, y_train)
        pred_test = np.maximum(1.0, np.round(estimator.predict(X_test)))
        metrik = _hitung_metrik_regresi(y_test, pred_test)
        hasil_evaluasi.append({
            "model": nama_model,
            "tipe": "Machine Learning Regressor",
            **metrik,
            "keterangan": "Kandidat model berbasis fitur lag & kalender",
        })

    comparison_df = pd.DataFrame(hasil_evaluasi).sort_values(
        by=["mae", "rmse"], ascending=[True, True]
    ).reset_index(drop=True)

    # Pilih model ML terbaik untuk pipeline produksi
    ml_only = comparison_df[comparison_df["tipe"] == "Machine Learning Regressor"].reset_index(drop=True)
    best_model_name = str(ml_only.iloc[0]["model"])
    comparison_df.loc[comparison_df["model"] == best_model_name, "keterangan"] = "Model ML Terpilih (MAE Terendah)"

    # Walk-forward out-of-sample prediction untuk seluruh kalender historis (input df_forecast)
    walk_forward_preds = _walk_forward_backtest(
        df_feat=df_feat,
        model_factory=lambda: _buat_kandidat_model(random_state=random_state)[best_model_name],
        min_train_days=max(7, min(10, split_idx)),
    )

    df_forecast = pd.DataFrame({
        "tanggal": df_feat["tanggal"],
        "prediksi_porsi": walk_forward_preds.astype(int),
    })

    # Hitung residual std dari periode setelah warmup untuk interval kepercayaan prediksi
    warmup = max(7, min(10, split_idx))
    residuals = df_feat["total_porsi"].values[warmup:] - walk_forward_preds[warmup:]
    residual_std = float(np.std(residuals)) if len(residuals) > 1 else 5.0

    # Latih final model pada seluruh data historis untuk prediksi hari mendatang (H+1 .. H+7)
    best_model_final = _buat_kandidat_model(random_state=random_state)[best_model_name]
    best_model_final.fit(df_feat[FEATURE_COLUMNS], df_feat["total_porsi"].values)

    return {
        "best_model_name": best_model_name,
        "best_model": best_model_final,
        "feature_columns": FEATURE_COLUMNS,
        "residual_std": round(residual_std, 2),
        "comparison_df": comparison_df,
        "df_forecast": df_forecast,
    }


def prediksi_hari_mendatang(
    df_penjualan_harian: pd.DataFrame,
    model_bundle: dict,
    horizon_hari: int = 7,
) -> pd.DataFrame:
    """
    Melakukan recursive multi-step forecasting untuk `horizon_hari` ke depan (H+1 s/d H+horizon_hari)
    menggunakan model terbaik yang telah dilatih.
    """
    if horizon_hari <= 0:
        raise ValueError("horizon_hari harus lebih dari 0.")

    history = df_penjualan_harian[["tanggal", "total_porsi"]].copy()
    history["tanggal"] = pd.to_datetime(history["tanggal"])
    history = history.sort_values("tanggal").reset_index(drop=True)

    model = model_bundle["best_model"]
    feature_cols = model_bundle["feature_columns"]
    res_std = float(model_bundle.get("residual_std", 5.0))

    nama_hari_id = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
    future_rows = []

    for step in range(1, horizon_hari + 1):
        next_date = history["tanggal"].max() + pd.Timedelta(days=1)
        temp_df = pd.concat(
            [history, pd.DataFrame({"tanggal": [next_date], "total_porsi": [np.nan]})],
            ignore_index=True,
        )
        feat_df = buat_fitur_time_series(temp_df)
        X_next = feat_df.iloc[[-1]][feature_cols]
        pred_porsi = int(max(1, round(float(model.predict(X_next)[0]))))

        # Interval prediksi 80% (±1.28 * residual_std) sebagai panduan stok aman
        margin = max(2, int(round(1.28 * res_std)))
        batas_bawah = max(1, pred_porsi - margin)
        batas_atas = pred_porsi + margin

        future_rows.append({
            "tanggal": next_date,
            "hari": nama_hari_id[next_date.dayofweek],
            "tipe_hari": "Weekend" if next_date.dayofweek >= 4 else "Weekday",
            "prediksi_porsi": pred_porsi,
            "estimasi_batas_bawah": batas_bawah,
            "estimasi_batas_atas": batas_atas,
        })

        # Masukkan hasil prediksi ke history untuk langkah rekursif berikutnya
        history = pd.concat(
            [history, pd.DataFrame({"tanggal": [next_date], "total_porsi": [float(pred_porsi)]})],
            ignore_index=True,
        )

    return pd.DataFrame(future_rows)


def simpan_model_forecasting(model_bundle: dict, output_path: str | Path) -> Path:
    """Menyimpan artefak model forecasting terbaik ke file .joblib."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    artifact = {
        "best_model_name": model_bundle["best_model_name"],
        "best_model": model_bundle["best_model"],
        "feature_columns": model_bundle["feature_columns"],
        "residual_std": model_bundle["residual_std"],
        "saved_at": datetime.now().isoformat(),
    }
    joblib.dump(artifact, out)
    return out


def muat_model_forecasting(model_path: str | Path) -> dict:
    """Memuat artefak model forecasting dari file .joblib."""
    return joblib.load(Path(model_path))
