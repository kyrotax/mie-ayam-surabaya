"""Service internal untuk menghubungkan forecasting_engine + recommendation_engine ke API FastAPI."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any, Dict, List, Optional
import pandas as pd


_REPO_ROOT = Path(__file__).resolve().parents[3]
_ANALYTICS_DIR = _REPO_ROOT / "data-science" / "analytics"
_DEFAULT_MODEL_PATH = _REPO_ROOT / "data-science" / "models" / "forecast_model_best.joblib"

_forecasting_mod = None
_recommendation_mod = None
_model_bundle_cache: Optional[dict] = None


def _load_module(name: str, file_path: Path):
    if not file_path.exists():
        raise FileNotFoundError(f"Modul tidak ditemukan: {file_path}")
    spec = importlib.util.spec_from_file_location(name, file_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Gagal memuat spesifikasi modul: {file_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _get_engines():
    global _forecasting_mod, _recommendation_mod
    if _forecasting_mod is None:
        _forecasting_mod = _load_module(
            "forecasting_engine", _ANALYTICS_DIR / "forecasting_engine.py"
        )
    if _recommendation_mod is None:
        _recommendation_mod = _load_module(
            "recommendation_engine", _ANALYTICS_DIR / "recommendation_engine.py"
        )
    return _forecasting_mod, _recommendation_mod


def _get_model_bundle(model_path: Optional[Path] = None) -> dict:
    global _model_bundle_cache
    target = model_path or _DEFAULT_MODEL_PATH
    if _model_bundle_cache is None:
        forecasting_mod, _ = _get_engines()
        if not target.exists():
            raise FileNotFoundError(f"Artefak model forecasting tidak ditemukan: {target}")
        _model_bundle_cache = forecasting_mod.muat_model_forecasting(target)
    return _model_bundle_cache


def generate_weekly_recommendations(
    orders: List[Dict[str, Any]],
    chats: Optional[List[Dict[str, Any]]] = None,
    periode_hari: int = 7,
    max_insights: int = 3,
) -> Dict[str, Any]:
    """
    Menyiapkan DataFrame penjualan, detail item, transaksi, chat, dan hasil prediksi
    internal dari forecast_model_best.joblib, lalu mengembalikan output JSON standar
    dari recommendation_engine.format_dashboard_response().
    """
    forecasting_mod, recommendation_mod = _get_engines()

    valid_orders = [
        o for o in orders if str(o.get("status", "")).lower() != "dibatalkan"
    ]

    if not valid_orders:
        hasil_kosong = recommendation_mod.generate_multiple_insights(
            df_penjualan=pd.DataFrame(columns=["tanggal", "total_porsi", "total_pendapatan"]),
            df_forecast=pd.DataFrame(columns=["tanggal", "prediksi_porsi"]),
            df_detail=pd.DataFrame(columns=["id_nota", "tanggal", "nama_menu", "qty"]),
            df_transaksi=pd.DataFrame(columns=["id_nota", "tanggal", "jam_wib"]),
            hari=periode_hari,
            max_insights=max_insights,
        )
        return recommendation_mod.format_dashboard_response(hasil_kosong, periode=periode_hari)

    trx_rows = []
    detail_rows = []

    for idx, order in enumerate(valid_orders):
        nota_id = str(order.get("orderNumber") or order.get("id") or f"ORD-{idx + 1}")
        created_raw = order.get("createdAt")
        dt_utc = pd.to_datetime(created_raw, utc=True, errors="coerce")
        if pd.isna(dt_utc):
            continue
        dt_wib = dt_utc + pd.Timedelta(hours=7)
        tanggal_norm = dt_wib.tz_localize(None).normalize()
        jam_wib = int(dt_wib.hour)

        items = order.get("items") or []
        order_total = float(order.get("total") or 0)
        order_porsi = 0

        for item in items:
            qty = int(item.get("qty") or 0)
            if qty <= 0:
                continue
            order_porsi += qty
            detail_rows.append(
                {
                    "id_nota": nota_id,
                    "tanggal": tanggal_norm,
                    "nama_menu": str(item.get("name") or item.get("nama_menu") or "Menu"),
                    "qty": qty,
                }
            )

        if order_total <= 0 and items:
            order_total = sum(
                float(it.get("subtotal") or (float(it.get("price") or 0) * int(it.get("qty") or 0)))
                for it in items
            )

        trx_rows.append(
            {
                "id_nota": nota_id,
                "tanggal": tanggal_norm,
                "jam_wib": jam_wib,
                "source": str(order.get("source") or "kasir"),
                "total_porsi": order_porsi,
                "total_pendapatan": order_total,
            }
        )

    if not trx_rows:
        hasil_kosong = recommendation_mod.generate_multiple_insights(
            df_penjualan=pd.DataFrame(columns=["tanggal", "total_porsi", "total_pendapatan"]),
            df_forecast=pd.DataFrame(columns=["tanggal", "prediksi_porsi"]),
            df_detail=pd.DataFrame(columns=["id_nota", "tanggal", "nama_menu", "qty"]),
            df_transaksi=pd.DataFrame(columns=["id_nota", "tanggal", "jam_wib"]),
            hari=periode_hari,
            max_insights=max_insights,
        )
        return recommendation_mod.format_dashboard_response(hasil_kosong, periode=periode_hari)

    df_trx = pd.DataFrame(trx_rows)
    df_detail = (
        pd.DataFrame(detail_rows)
        if detail_rows
        else pd.DataFrame(columns=["id_nota", "tanggal", "nama_menu", "qty"])
    )

    daily_agg = df_trx.groupby("tanggal", as_index=False).agg(
        total_porsi=("total_porsi", "sum"),
        total_pendapatan=("total_pendapatan", "sum"),
        total_transaksi=("id_nota", "count"),
    )

    full_dates = pd.date_range(
        start=daily_agg["tanggal"].min(),
        end=daily_agg["tanggal"].max(),
        freq="D",
    )
    df_penjualan = (
        pd.DataFrame({"tanggal": full_dates})
        .merge(daily_agg, on="tanggal", how="left")
        .fillna({"total_porsi": 0, "total_pendapatan": 0, "total_transaksi": 0})
    )
    df_penjualan["total_porsi"] = df_penjualan["total_porsi"].astype(int)
    df_penjualan["total_pendapatan"] = df_penjualan["total_pendapatan"].astype(float)
    df_penjualan["total_transaksi"] = df_penjualan["total_transaksi"].astype(int)

    # Jalankan forecasting_engine secara internal menggunakan artefak .joblib
    model_bundle = _get_model_bundle()
    feat_df = forecasting_mod.buat_fitur_time_series(df_penjualan)
    feature_cols = model_bundle["feature_columns"]
    raw_preds = model_bundle["best_model"].predict(feat_df[feature_cols])
    df_forecast = pd.DataFrame(
        {
            "tanggal": feat_df["tanggal"],
            "prediksi_porsi": [max(1, int(round(float(v)))) for v in raw_preds],
        }
    )

    df_chats = None
    if chats:
        chat_rows = []
        for c in chats:
            ts = pd.to_datetime(c.get("timestamp"), utc=True, errors="coerce")
            if pd.isna(ts):
                continue
            chat_rows.append(
                {
                    "timestamp": ts,
                    "store_status_at_time": str(c.get("storeStatusAtTime") or "buka"),
                }
            )
        if chat_rows:
            df_chats = pd.DataFrame(chat_rows)

    hasil = recommendation_mod.generate_multiple_insights(
        df_penjualan=df_penjualan,
        df_forecast=df_forecast,
        df_detail=df_detail,
        df_transaksi=df_trx[["id_nota", "tanggal", "jam_wib", "source"]],
        hari=periode_hari,
        max_insights=max_insights,
        df_chats=df_chats,
    )
    return recommendation_mod.format_dashboard_response(hasil, periode=periode_hari)
