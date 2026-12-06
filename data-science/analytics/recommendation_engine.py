from datetime import datetime
from itertools import combinations
import numpy as np
import pandas as pd


# Konfigurasi threshold default hasil kalibrasi distribusi historis UMKM
DEFAULT_THRESHOLDS = {
    "demand_diff_pct": 15.0,        # Batas selisih aktual vs forecast (%)
    "revenue_change_pct": 15.0,     # Batas perubahan pendapatan antar-periode (%)
    "low_menu_ratio": 0.70,         # Batas menu rendah (< 70% rata-rata kategori)
    "peak_hour_min_orders": 5,      # Minimum transaksi pada jam puncak
    "weekend_surge_pct": 20.0,      # Minimum lonjakan rata-rata porsi weekend vs weekday (%)
    "closed_chat_min_count": 5,     # Minimum pesan masuk saat warung tutup
}


def _to_native(obj):
    """Konversi tipe NumPy (int64, float64, bool_) ke tipe native Python agar aman di-serialize ke JSON."""
    if isinstance(obj, dict):
        return {k: _to_native(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_native(v) for v in obj]
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        return float(obj)
    if isinstance(obj, np.bool_):
        return bool(obj)
    return obj


def _deteksi_kategori_menu(nama_menu: str) -> str:
    """Memisahkan kategori Minuman dan Makanan berdasarkan nama menu."""
    nama_lower = str(nama_menu).lower()
    kata_kunci_minuman = ["teh", "kopi", "jeruk", "air", "es ", "jus", "minum", "susu"]
    if any(k in nama_lower for k in kata_kunci_minuman):
        return "Minuman"
    return "Makanan"


def _konversi_jam_wib(df_trx: pd.DataFrame) -> pd.Series:
    """
    Mengonversi jam transaksi ke WIB (UTC+7).
    Jika kolom 'jam_wib' sudah tersedia, gunakan langsung; jika hanya 'jam_utc', tambahkan +7 jam.
    """
    if "jam_wib" in df_trx.columns:
        return df_trx["jam_wib"].astype(int) % 24
    return (df_trx["jam_utc"].astype(int) + 7) % 24


def _label_shift_operasional(jam_wib: int) -> str:
    """Mengelompokkan jam WIB ke dalam blok shift operasional warung."""
    if 11 <= jam_wib <= 14:
        return "Lunch Peak (11.00–14.59 WIB)"
    if 15 <= jam_wib <= 17:
        return "Sore (15.00–17.59 WIB)"
    if 18 <= jam_wib <= 21:
        return "Dinner Peak (18.00–21.59 WIB)"
    return "Di Luar Jam Puncak"


def analisis_asosiasi_menu(df_detail_periode: pd.DataFrame, top_n: int = 3) -> list:
    """
    Menghitung pasangan menu yang paling sering dibeli bersamaan dalam satu nota (Market Basket).
    """
    if (
        df_detail_periode is None
        or df_detail_periode.empty
        or "id_nota" not in df_detail_periode.columns
        or "nama_menu" not in df_detail_periode.columns
    ):
        return []

    nota_menus = (
        df_detail_periode.groupby("id_nota")["nama_menu"]
        .apply(lambda s: sorted(set(s.dropna().astype(str))))
    )
    total_nota = len(nota_menus)
    if total_nota == 0:
        return []

    pair_counts = {}
    for items in nota_menus:
        if len(items) >= 2:
            for pair in combinations(items, 2):
                pair_counts[pair] = pair_counts.get(pair, 0) + 1

    sorted_pairs = sorted(pair_counts.items(), key=lambda x: x[1], reverse=True)[:top_n]
    return [
        {
            "menu_1": pair[0],
            "menu_2": pair[1],
            "jumlah_nota_bersama": int(cnt),
            "support_persen": round((cnt / total_nota) * 100, 2),
        }
        for pair, cnt in sorted_pairs
    ]


def generate_detailed_insights(
    df_penjualan,
    df_forecast,
    hari=7,
    thresholds=None
):
    """
    Menghasilkan business insight berdasarkan perbandingan
    penjualan aktual dengan forecast beserta metrik akurasi (MAE & MAPE).

    Parameters
    ----------
    df_penjualan : DataFrame
        Kolom wajib: tanggal, total_porsi

    df_forecast : DataFrame
        Kolom wajib: tanggal, prediksi_porsi

    hari : int
        Periode analisis dalam hari

    thresholds : dict, optional
        Override konfigurasi threshold default

    Returns
    -------
    dict
        Insight, dampak, rekomendasi aksi, dan metrik.
    """
    cfg = {**DEFAULT_THRESHOLDS, **(thresholds or {})}

    if hari <= 0:
        raise ValueError("Periode analisis harus lebih dari 0 hari.")

    if df_penjualan is None or df_penjualan.empty:
        return _to_native({
            "periode": int(hari),
            "kategori": "data_tidak_tersedia",
            "prioritas": "rendah",
            "judul": "Data Penjualan Belum Tersedia",
            "insight": "Belum terdapat data penjualan yang dapat dianalisis.",
            "dampak": "Insight bisnis belum dapat dihasilkan.",
            "aksi": [
                "Periksa ketersediaan data transaksi.",
                "Pastikan data penjualan berhasil diproses.",
                "Jalankan analisis kembali setelah data tersedia."
            ],
            "metrik": {
                "total_porsi": 0,
                "total_prediksi": 0,
                "selisih_porsi": 0,
                "persentase_selisih": 0.0,
                "mae_harian": 0.0,
                "mape_persen": 0.0
            }
        })

    kolom_penjualan = ["tanggal", "total_porsi"]
    if not all(kolom in df_penjualan.columns for kolom in kolom_penjualan):
        raise ValueError(
            "Data penjualan harus memiliki kolom tanggal dan total_porsi."
        )

    kolom_forecast = ["tanggal", "prediksi_porsi"]
    if df_forecast is None or df_forecast.empty:
        return _to_native({
            "periode": int(hari),
            "kategori": "forecast_tidak_tersedia",
            "prioritas": "rendah",
            "judul": "Data Forecast Belum Tersedia",
            "insight": "Data forecast belum tersedia untuk dibandingkan dengan penjualan aktual.",
            "dampak": "Analisis perbandingan permintaan belum dapat dilakukan.",
            "aksi": [
                "Periksa hasil forecasting.",
                "Pastikan data forecast memiliki tanggal dan prediksi porsi.",
                "Jalankan analisis kembali setelah forecast tersedia."
            ],
            "metrik": {
                "total_porsi": 0,
                "total_prediksi": 0,
                "selisih_porsi": 0,
                "persentase_selisih": 0.0,
                "mae_harian": 0.0,
                "mape_persen": 0.0
            }
        })

    if not all(kolom in df_forecast.columns for kolom in kolom_forecast):
        raise ValueError(
            "Data forecast harus memiliki kolom tanggal dan prediksi_porsi."
        )

    df_penjualan = df_penjualan.copy()
    df_forecast = df_forecast.copy()

    df_penjualan["tanggal"] = pd.to_datetime(df_penjualan["tanggal"])
    df_forecast["tanggal"] = pd.to_datetime(df_forecast["tanggal"])

    tanggal_akhir = df_penjualan["tanggal"].max()
    tanggal_mulai = tanggal_akhir - pd.Timedelta(days=hari - 1)

    aktual = df_penjualan[
        (df_penjualan["tanggal"] >= tanggal_mulai) &
        (df_penjualan["tanggal"] <= tanggal_akhir)
    ]

    forecast = df_forecast[
        (df_forecast["tanggal"] >= tanggal_mulai) &
        (df_forecast["tanggal"] <= tanggal_akhir)
    ]

    merged_harian = aktual.merge(forecast, on="tanggal", how="inner")
    if not merged_harian.empty:
        abs_err = (merged_harian["total_porsi"] - merged_harian["prediksi_porsi"]).abs()
        mae_harian = float(round(abs_err.mean(), 2))
        valid_mape = merged_harian[merged_harian["total_porsi"] > 0]
        if not valid_mape.empty:
            mape_persen = float(round(
                ((valid_mape["total_porsi"] - valid_mape["prediksi_porsi"]).abs() / valid_mape["total_porsi"]).mean() * 100,
                2
            ))
        else:
            mape_persen = 0.0
    else:
        mae_harian = 0.0
        mape_persen = 0.0

    total_porsi = int(aktual["total_porsi"].sum())
    total_prediksi = int(forecast["prediksi_porsi"].sum())
    selisih_porsi = int(total_porsi - total_prediksi)

    if total_prediksi > 0:
        persentase_selisih = float(round((selisih_porsi / total_prediksi) * 100, 2))
    else:
        persentase_selisih = 0.0

    metrik = {
        "total_porsi": total_porsi,
        "total_prediksi": total_prediksi,
        "selisih_porsi": selisih_porsi,
        "persentase_selisih": persentase_selisih,
        "mae_harian": mae_harian,
        "mape_persen": mape_persen
    }

    batas_demand = cfg["demand_diff_pct"]

    # Rule 1: High Demand (>= +15% dari forecast)
    if persentase_selisih >= batas_demand:
        return _to_native({
            "periode": int(hari),
            "kategori": "high_demand",
            "prioritas": "tinggi",
            "judul": "Permintaan Penjualan Lebih Tinggi",
            "insight": (
                f"Penjualan aktual mencapai {total_porsi} porsi, "
                f"lebih tinggi {persentase_selisih:.2f}% "
                f"dari forecast sebesar {total_prediksi} porsi."
            ),
            "dampak": (
                "Persediaan bahan baku dan kapasitas produksi "
                "berpotensi tidak mencukupi."
            ),
            "aksi": [
                "Evaluasi kebutuhan bahan baku harian (mie, ayam, pangsit, bakso).",
                "Sesuaikan kapasitas produksi dengan permintaan aktual.",
                "Monitor penjualan harian dan akurasi forecast."
            ],
            "metrik": metrik
        })

    # Rule 2: Low Demand (<= -15% dari forecast)
    elif persentase_selisih <= -batas_demand:
        return _to_native({
            "periode": int(hari),
            "kategori": "low_demand",
            "prioritas": "sedang",
            "judul": "Permintaan Penjualan Lebih Rendah",
            "insight": (
                f"Penjualan aktual mencapai {total_porsi} porsi, "
                f"lebih rendah {abs(persentase_selisih):.2f}% "
                f"dari forecast sebesar {total_prediksi} porsi."
            ),
            "dampak": (
                "Produksi berlebih dan penumpukan bahan baku "
                "berpotensi meningkatkan risiko food waste."
            ),
            "aksi": [
                "Evaluasi jumlah produksi adonan dan topping harian.",
                "Sesuaikan pembelian bahan baku segar agar tidak menumpuk.",
                "Identifikasi hari dengan penjualan rendah untuk penawaran promo."
            ],
            "metrik": metrik
        })

    # Rule 3: Stable Demand (-15% < selisih < +15%)
    else:
        return _to_native({
            "periode": int(hari),
            "kategori": "stable_demand",
            "prioritas": "rendah",
            "judul": "Permintaan Penjualan Relatif Stabil",
            "insight": (
                f"Penjualan aktual mencapai {total_porsi} porsi "
                f"dengan forecast {total_prediksi} porsi. "
                f"Selisih permintaan masih berada dalam batas toleransi (±{batas_demand:.0f}%)."
            ),
            "dampak": (
                "Perencanaan produksi dan pembelian bahan baku dapat mengikuti pola saat ini."
            ),
            "aksi": [
                "Pertahankan kapasitas produksi harian sesuai target forecast.",
                "Evaluasi akurasi forecast secara berkala."
            ],
            "metrik": metrik
        })


def generate_multiple_insights(
    df_penjualan,
    df_forecast,
    df_detail,
    df_transaksi,
    hari=7,
    max_insights=3,
    df_chats=None,
    thresholds=None
):
    """
    Menghasilkan beberapa business insight sekaligus berdasarkan:
    1. Perbandingan demand aktual vs forecast (+ MAE/MAPE)
    2. Tren pendapatan periode terbaru vs periode sebelumnya
    3. Performa menu per kategori (Makanan vs Minuman) + asosiasi paket bundling (Market Basket)
    4. Pola lonjakan akhir pekan (Weekend vs Weekday)
    5. Kepadatan jam pemesanan operasional dalam WIB (UTC+7)
    6. Peluang layanan dari pesan masuk saat warung tutup (jika df_chats tersedia)

    Returns
    -------
    dict
        Berisi periode analisis, jumlah insight, dan daftar insight terurut prioritas.
    """
    cfg = {**DEFAULT_THRESHOLDS, **(thresholds or {})}
    insights = []

    # =========================================
    # RULE 1: DEMAND ANALYSIS (AKTUAL VS FORECAST)
    # =========================================
    hasil_demand = generate_detailed_insights(
        df_penjualan=df_penjualan,
        df_forecast=df_forecast,
        hari=hari,
        thresholds=cfg
    )

    if hasil_demand["kategori"] not in [
        "data_tidak_tersedia",
        "forecast_tidak_tersedia"
    ]:
        insights.append(hasil_demand)

    # =========================================
    # VALIDASI DATA PENJUALAN
    # =========================================
    if (
        df_penjualan is None
        or df_penjualan.empty
        or "tanggal" not in df_penjualan.columns
        or "total_pendapatan" not in df_penjualan.columns
    ):
        return _to_native({
            "periode": int(hari),
            "jumlah_insight": min(len(insights), max_insights),
            "insights": insights[:max_insights]
        })

    df_penjualan = df_penjualan.copy()
    df_penjualan["tanggal"] = pd.to_datetime(df_penjualan["tanggal"])

    tanggal_akhir = df_penjualan["tanggal"].max()
    tanggal_mulai = tanggal_akhir - pd.Timedelta(days=hari - 1)

    # =========================================
    # RULE 2: REVENUE TREND (PERIODE TERBARU VS SEBELUMNYA)
    # =========================================
    periode_terbaru = df_penjualan[
        (df_penjualan["tanggal"] >= tanggal_mulai)
        & (df_penjualan["tanggal"] <= tanggal_akhir)
    ]

    periode_sebelumnya = df_penjualan[
        (df_penjualan["tanggal"] >= tanggal_mulai - pd.Timedelta(days=hari))
        & (df_penjualan["tanggal"] < tanggal_mulai)
    ]

    pendapatan_terbaru = float(periode_terbaru["total_pendapatan"].sum())
    pendapatan_sebelumnya = float(periode_sebelumnya["total_pendapatan"].sum())
    batas_rev = cfg["revenue_change_pct"]

    if len(periode_sebelumnya) == hari and pendapatan_sebelumnya > 0:
        perubahan_pendapatan = float(round(
            ((pendapatan_terbaru - pendapatan_sebelumnya) / pendapatan_sebelumnya) * 100,
            2
        ))

        if perubahan_pendapatan >= batas_rev:
            insights.append({
                "periode": int(hari),
                "kategori": "revenue_increase",
                "prioritas": "tinggi",
                "judul": "Pendapatan Mengalami Peningkatan",
                "insight": (
                    f"Pendapatan periode terbaru mencapai "
                    f"Rp{pendapatan_terbaru:,.0f}, meningkat "
                    f"{perubahan_pendapatan:.1f}% dibanding "
                    f"periode sebelumnya (Rp{pendapatan_sebelumnya:,.0f})."
                ),
                "dampak": (
                    "Peningkatan pendapatan menunjukkan pertumbuhan volume transaksi "
                    "atau nilai belanja rata-rata pelanggan."
                ),
                "aksi": [
                    "Evaluasi faktor atau menu pendorong peningkatan penjualan.",
                    "Pastikan kapasitas produksi dan stok bahan utama tetap aman.",
                    "Pertahankan konsistensi layanan pada jam ramai."
                ],
                "metrik": {
                    "pendapatan_terbaru": int(pendapatan_terbaru),
                    "pendapatan_sebelumnya": int(pendapatan_sebelumnya),
                    "perubahan_persen": perubahan_pendapatan
                }
            })

        elif perubahan_pendapatan <= -batas_rev:
            insights.append({
                "periode": int(hari),
                "kategori": "revenue_decrease",
                "prioritas": "tinggi",
                "judul": "Pendapatan Mengalami Penurunan",
                "insight": (
                    f"Pendapatan periode terbaru mencapai "
                    f"Rp{pendapatan_terbaru:,.0f}, turun "
                    f"{abs(perubahan_pendapatan):.1f}% dibanding "
                    f"periode sebelumnya (Rp{pendapatan_sebelumnya:,.0f})."
                ),
                "dampak": (
                    "Penurunan pendapatan dapat memengaruhi arus kas "
                    "dan efisiensi operasional harian."
                ),
                "aksi": [
                    "Evaluasi menu dengan penurunan penjualan terbesar.",
                    "Aktifkan promo paket hemat atau bundling makan + minum.",
                    "Tinjau hari dengan transaksi terendah."
                ],
                "metrik": {
                    "pendapatan_terbaru": int(pendapatan_terbaru),
                    "pendapatan_sebelumnya": int(pendapatan_sebelumnya),
                    "perubahan_persen": perubahan_pendapatan
                }
            })

    # =========================================
    # RULE 3: MENU PERFORMANCE + MARKET BASKET BUNDLING
    # =========================================
    if (
        df_detail is not None
        and not df_detail.empty
        and "nama_menu" in df_detail.columns
        and "qty" in df_detail.columns
    ):
        df_detail_work = df_detail.copy()

        if "tanggal" in df_detail_work.columns:
            df_detail_work["tanggal"] = pd.to_datetime(df_detail_work["tanggal"])
            detail_periode = df_detail_work[
                (df_detail_work["tanggal"] >= tanggal_mulai)
                & (df_detail_work["tanggal"] <= tanggal_akhir)
            ].copy()
        elif (
            df_transaksi is not None
            and not df_transaksi.empty
            and "id_nota" in df_detail_work.columns
            and "id_nota" in df_transaksi.columns
            and "tanggal" in df_transaksi.columns
        ):
            df_trx_tmp = df_transaksi.copy()
            df_trx_tmp["tanggal"] = pd.to_datetime(df_trx_tmp["tanggal"])
            nota_valid = df_trx_tmp[
                (df_trx_tmp["tanggal"] >= tanggal_mulai)
                & (df_trx_tmp["tanggal"] <= tanggal_akhir)
            ]["id_nota"]
            detail_periode = df_detail_work[
                df_detail_work["id_nota"].isin(nota_valid)
            ].copy()
        else:
            detail_periode = df_detail_work.copy()

        if not detail_periode.empty:
            if "kategori_menu" not in detail_periode.columns:
                detail_periode["kategori_menu"] = detail_periode["nama_menu"].map(
                    _deteksi_kategori_menu
                )

            analisis_menu = (
                detail_periode
                .groupby(["kategori_menu", "nama_menu"], as_index=False)["qty"]
                .sum()
            )

            # Evaluasi khusus kategori Makanan agar tidak bias oleh penjualan Minuman
            menu_makanan = analisis_menu[analisis_menu["kategori_menu"] == "Makanan"]
            target_menu_df = menu_makanan if len(menu_makanan) >= 2 else analisis_menu

            # Cari minuman terlaris & pasangan asosiasi untuk rekomendasi bundling spesifik
            menu_minuman = analisis_menu[analisis_menu["kategori_menu"] == "Minuman"]
            minuman_top = (
                str(menu_minuman.sort_values("qty", ascending=False).iloc[0]["nama_menu"])
                if not menu_minuman.empty
                else "Es Teh"
            )
            top_pairs = analisis_asosiasi_menu(detail_periode, top_n=1)

            if not target_menu_df.empty:
                rata_rata_menu = float(target_menu_df["qty"].mean())
                batas_menu = rata_rata_menu * cfg["low_menu_ratio"]
                menu_rendah = target_menu_df[target_menu_df["qty"] < batas_menu]

                if not menu_rendah.empty:
                    menu_rendah = menu_rendah.sort_values("qty", ascending=True)
                    nama_menu = str(menu_rendah.iloc[0]["nama_menu"])
                    jumlah_menu = int(menu_rendah.iloc[0]["qty"])
                    kategori_label = str(menu_rendah.iloc[0]["kategori_menu"])

                    saran_bundling = (
                        f"Buat paket bundling hemat '{nama_menu} + {minuman_top}' untuk mendongkrak minat beli."
                    )
                    if top_pairs:
                        p = top_pairs[0]
                        saran_bundling += (
                            f" (Pola keranjang tertinggi saat ini: {p['menu_1']} + {p['menu_2']} "
                            f"pada {p['support_persen']:.1f}% nota)."
                        )

                    insights.append({
                        "periode": int(hari),
                        "kategori": "low_performing_menu",
                        "prioritas": "sedang",
                        "judul": f"Menu {nama_menu} Perlu Evaluasi",
                        "insight": (
                            f"Menu {nama_menu} ({kategori_label}) terjual sebanyak "
                            f"{jumlah_menu} porsi, berada di bawah "
                            f"{cfg['low_menu_ratio']*100:.0f}% rata-rata penjualan kategori ({rata_rata_menu:.1f} porsi)."
                        ),
                        "dampak": (
                            "Perputaran bahan baku khusus menu tersebut berpotensi "
                            "lebih lambat dibanding menu utama lainnya."
                        ),
                        "aksi": [
                            saran_bundling,
                            "Tampilkan menu sebagai rekomendasi kasir atau banner promo.",
                            "Sesuaikan porsi stok bahan khusus agar tidak berlebih."
                        ],
                        "metrik": {
                            "nama_menu": nama_menu,
                            "kategori_menu": kategori_label,
                            "jumlah_terjual": jumlah_menu,
                            "rata_rata_menu": float(round(rata_rata_menu, 2)),
                            "rekomendasi_pasangan": minuman_top
                        }
                    })

    # =========================================
    # RULE 4: WEEKEND VS WEEKDAY DEMAND SURGE
    # =========================================
    if not periode_terbaru.empty and "total_porsi" in periode_terbaru.columns:
        df_hari = periode_terbaru.copy()
        df_hari["is_weekend"] = df_hari["tanggal"].dt.dayofweek >= 4  # Jumat (4), Sabtu (5), Minggu (6)
        rata_weekend = df_hari[df_hari["is_weekend"]]["total_porsi"].mean()
        rata_weekday = df_hari[~df_hari["is_weekend"]]["total_porsi"].mean()

        if pd.notna(rata_weekend) and pd.notna(rata_weekday) and rata_weekday > 0:
            lonjakan_weekend = float(round(((rata_weekend - rata_weekday) / rata_weekday) * 100, 2))
            if lonjakan_weekend >= cfg["weekend_surge_pct"]:
                insights.append({
                    "periode": int(hari),
                    "kategori": "weekend_demand_surge",
                    "prioritas": "sedang",
                    "judul": "Lonjakan Permintaan Akhir Pekan (Jumat–Minggu)",
                    "insight": (
                        f"Rata-rata penjualan akhir pekan mencapai {rata_weekend:.1f} porsi/hari, "
                        f"lebih tinggi {lonjakan_weekend:.1f}% dibanding hari kerja ({rata_weekday:.1f} porsi/hari)."
                    ),
                    "dampak": (
                        "Risiko kehabisan stok bahan utama pada Jumat malam hingga Minggu "
                        "jika jadwal belanja tidak dibedakan dari hari biasa."
                    ),
                    "aksi": [
                        f"Tambah stok bahan baku sebesar {min(35, max(15, round(lonjakan_weekend)))}% khusus persiapan Jumat–Minggu.",
                        "Pastikan jadwal piket dapur penuh pada akhir pekan."
                    ],
                    "metrik": {
                        "rata_porsi_weekend": float(round(rata_weekend, 2)),
                        "rata_porsi_weekday": float(round(rata_weekday, 2)),
                        "lonjakan_persen": lonjakan_weekend
                    }
                })

    # =========================================
    # RULE 5: PEAK HOUR OPERATIONAL READINESS (WIB / UTC+7)
    # =========================================
    if (
        df_transaksi is not None
        and not df_transaksi.empty
        and "tanggal" in df_transaksi.columns
        and ("jam_wib" in df_transaksi.columns or "jam_utc" in df_transaksi.columns)
    ):
        df_trx_jam = df_transaksi.copy()
        df_trx_jam["tanggal"] = pd.to_datetime(df_trx_jam["tanggal"])
        trx_periode = df_trx_jam[
            (df_trx_jam["tanggal"] >= tanggal_mulai)
            & (df_trx_jam["tanggal"] <= tanggal_akhir)
        ].copy()

        if not trx_periode.empty:
            trx_periode["jam_wib_aktif"] = _konversi_jam_wib(trx_periode)
            col_id = "id_nota" if "id_nota" in trx_periode.columns else trx_periode.columns[0]
            dist_jam = trx_periode.groupby("jam_wib_aktif")[col_id].count()
            jam_puncak = int(dist_jam.idxmax())
            jml_puncak = int(dist_jam.max())
            shift_label = _label_shift_operasional(jam_puncak)

            if jml_puncak >= cfg["peak_hour_min_orders"]:
                insights.append({
                    "periode": int(hari),
                    "kategori": "peak_hour_operations",
                    "prioritas": "sedang",
                    "judul": f"Kesiapan Operasional Jam Sibuk ({jam_puncak:02d}.00 WIB)",
                    "insight": (
                        f"Pukul {jam_puncak:02d}.00 WIB ({shift_label}) merupakan jam pemesanan terpadat "
                        f"dengan total {jml_puncak} transaksi dalam {hari} hari terakhir."
                    ),
                    "dampak": (
                        "Antrean pesanan berpotensi menumpuk jika persiapan bahan "
                        "dan kuah belum siap sebelum jam puncak."
                    ),
                    "aksi": [
                        f"Selesaikan persiapan mie, kuah, dan topping minimal 30 menit sebelum pukul {jam_puncak:02d}.00 WIB.",
                        "Pastikan kesiapan kru dapur dan kasir pada jam puncak."
                    ],
                    "metrik": {
                        "jam_puncak_wib": jam_puncak,
                        "shift_operasional": shift_label,
                        "jumlah_transaksi_jam_puncak": jml_puncak
                    }
                })

    # =========================================
    # RULE 6: PELUANG PESAN SAAT WARUNG TUTUP (CHATBOT LOG)
    # =========================================
    if (
        df_chats is not None
        and not df_chats.empty
        and "timestamp" in df_chats.columns
        and "store_status_at_time" in df_chats.columns
    ):
        df_c = df_chats.copy()
        df_c["timestamp"] = pd.to_datetime(df_c["timestamp"], utc=True)
        cutoff_chat = pd.Timestamp(tanggal_mulai, tz="UTC")
        end_chat = pd.Timestamp(tanggal_akhir + pd.Timedelta(days=1), tz="UTC")
        chat_tutup = df_c[
            (df_c["timestamp"] >= cutoff_chat)
            & (df_c["timestamp"] < end_chat)
            & (df_c["store_status_at_time"] == "tutup")
        ]
        jml_chat_tutup = int(len(chat_tutup))
        if jml_chat_tutup >= cfg["closed_chat_min_count"]:
            insights.append({
                "periode": int(hari),
                "kategori": "closed_hours_chat_opportunity",
                "prioritas": "sedang",
                "judul": "Peluang Pesanan dari Chat Saat Warung Tutup",
                "insight": (
                    f"Tercatat {jml_chat_tutup} pesan pelanggan masuk saat warung tutup "
                    f"dalam {hari} hari terakhir."
                ),
                "dampak": (
                    "Potensi pesanan berisiko hilang jika pelanggan tidak langsung mendapat "
                    "informasi jam buka atau opsi pemesanan untuk hari berikutnya."
                ),
                "aksi": [
                    "Aktifkan pesan otomatis (auto-reply) jadwal buka warung dan katalog menu.",
                    "Sediakan formulir pre-order untuk pengiriman/pengambilan keesokan harinya."
                ],
                "metrik": {
                    "pesan_saat_tutup": jml_chat_tutup,
                    "total_pesan_periode": int(len(df_c[(df_c["timestamp"] >= cutoff_chat) & (df_c["timestamp"] < end_chat)]))
                }
            })

    # =========================================
    # RULE 7: FALLBACK JIKA TIDAK ADA INSIGHT AKTIF
    # =========================================
    if not insights:
        insights.append({
            "periode": int(hari),
            "kategori": "stable_performance",
            "prioritas": "rendah",
            "judul": "Performa Penjualan Relatif Stabil",
            "insight": (
                f"Seluruh indikator penjualan, pendapatan, dan performa menu dalam "
                f"{hari} hari terakhir berada dalam batas normal."
            ),
            "dampak": "Operasional dan perencanaan stok berjalan sesuai target.",
            "aksi": [
                "Pertahankan standar kualitas menu dan kecepatan pelayanan.",
                "Lanjutkan pemantauan penjualan harian."
            ],
            "metrik": {
                "pendapatan_terbaru": int(pendapatan_terbaru)
            }
        })

    # =========================================
    # SORTING PRIORITAS
    # =========================================
    urutan_prioritas = {
        "tinggi": 1,
        "sedang": 2,
        "rendah": 3
    }

    insights = sorted(
        insights,
        key=lambda x: urutan_prioritas.get(x["prioritas"], 4)
    )

    hasil_akhir = {
        "periode": int(hari),
        "jumlah_insight": min(len(insights), max_insights),
        "insights": insights[:max_insights]
    }
    return _to_native(hasil_akhir)


def format_dashboard_response(hasil, periode=7):
    """
    Memformat hasil analisis menjadi struktur JSON standar API Dashboard.
    """
    insights_formatted = []

    for index, insight in enumerate(
        hasil.get("insights", []), start=1
    ):
        insights_formatted.append({
            "id": f"INS-{periode}-{index:03d}",
            "kategori": insight["kategori"],
            "prioritas": insight["prioritas"],
            "judul": insight["judul"],
            "deskripsi": insight["insight"],
            "dampak": insight["dampak"],
            "rekomendasi": insight["aksi"],
            "metrik": _to_native(insight["metrik"])
        })

    return _to_native({
        "status": "success",
        "message": "Analisis insight berhasil dilakukan.",
        "metadata": {
            "periode_hari": int(periode),
            "jumlah_insight": len(insights_formatted),
            "generated_at": datetime.now().isoformat()
        },
        "data": insights_formatted
    })
