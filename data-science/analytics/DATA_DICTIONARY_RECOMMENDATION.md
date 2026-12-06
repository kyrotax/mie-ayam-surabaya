# Data Dictionary & Pipeline Specification
## Time-Series Forecasting & Rule-Based Business Insight Engine — UMKM Mie Ayam Surabaya

Dokumen ini mendefinisikan alur *end-to-end* ranah Data Science yang menghubungkan modul prediksi permintaan harian (`forecasting_engine.py`) dengan mesin rekomendasi bisnis (`recommendation_engine.py`).

---

## 1. Struktur Lokasi File di Repository `data-science/`

```text
data-science/
├── analytics/
│   ├── forecasting_engine.py               # Pipeline feature engineering & model time-series forecasting
│   ├── recommendation_engine.py            # Modul utama Rule-Based Recommendation Engine
│   └── DATA_DICTIONARY_RECOMMENDATION.md   # Dokumentasi spesifikasi model, rules, & kontrak JSON
├── models/
│   └── forecast_model_best.joblib          # Artefak model forecasting terbaik (MAE terendah)
├── notebooks/
│   └── Analisis_Insight.ipynb              # Notebook analisis penjualan, forecasting, & simulasi rule
└── evaluation/
    ├── train_forecasting.py                # Skrip training & perbandingan model time-series forecasting
    ├── evaluate_recommendation.py          # Skrip pengujian otomatis skenario rule engine
    └── reports/
        ├── forecasting_eval_report.json    # Hasil evaluasi metrik (MAE, RMSE, MAPE) & prediksi 7 hari
        ├── forecasting_evaluation_report.md # Tabel markdown evaluasi siap salin ke README
        └── recommendation_eval_report.json # Hasil validasi & sampel output JSON dashboard
```

---

## 2. Spesifikasi Modul Time-Series Forecasting (`forecasting_engine.py`)

### 2.1 Feature Engineering Kausal (Bebas *Data Leakage*)
Seluruh fitur historis digeser minimal 1 hari ke belakang (`shift(1)`) agar prediksi hari ke-$t$ tidak pernah melihat nilai aktual hari ke-$t$:

| Nama Fitur | Rumus / Definisi | Tujuan Bisnis |
| :--- | :--- | :--- |
| `lag_1`, `lag_2`, `lag_3` | Penjualan aktual $1, 2, 3$ hari sebelumnya | Menangkap momentum jangka pendek permintaan |
| `lag_7` | Penjualan aktual $7$ hari sebelumnya | Menangkap pola berulang hari yang sama tiap minggu |
| `rolling_mean_3`, `rolling_mean_7` | Rata-rata bergerak $3$ dan $7$ hari sebelumnya | Menghaluskan fluktuasi acak harian |
| `rolling_std_7` | Standar deviasi bergerak $7$ hari sebelumnya | Mengukur volatilitas permintaan mingguan |
| `day_of_week` | Indeks hari dalam seminggu (`0` = Senin s/d `6` = Minggu) | Membedakan pola keramaian tiap hari |
| `is_weekend` | Bernilai `1` untuk Jumat–Minggu, `0` untuk Senin–Kamis | Menangkap lonjakan pembelian akhir pekan |
| `day_of_month` | Tanggal dalam bulan (`1` s/d `31`) | Menangkap efek siklus awal/akhir bulan |

### 2.2 Metodologi Validasi & Pemilihan Model
* **Temporal Holdout Split:** 7 hari terakhir dipisahkan secara kronologis sebagai *out-of-sample test set* (tanpa *random shuffle*).
* **Kandidat Model yang Dibandingkan:**
  1. `Baseline (7-Day Moving Average)`
  2. `Ridge Regression` (dengan `StandardScaler`)
  3. `Random Forest Regressor`
  4. `Gradient Boosting Regressor`
* **Metrik Evaluasi:** **MAE** (utama), **RMSE**, dan **MAPE (%)**. Model ML dengan **MAE** terendah otomatis dipilih dan menghasilkan `df_forecast` (`tanggal`, `prediksi_porsi`) melalui *walk-forward out-of-sample backtest* untuk dikonsumsi `recommendation_engine.py`, serta prediksi rekursif 7 hari mendatang (`H+1` s/d `H+7`) beserta interval prediksi 80%.

---

## 3. Skema Input Data (`DataFrame`)

### 3.1 `df_penjualan` (Agregasi Harian Kalender Penuh)
| Nama Kolom | Tipe Data | Wajib | Deskripsi |
| :--- | :--- | :---: | :--- |
| `tanggal` | `datetime64[ns]` | Ya | Tanggal kalender harian (tanpa gap/hari kosong). |
| `total_porsi` | `int` | Ya | Total kuantitas seluruh item terjual pada tanggal tersebut. |
| `total_pendapatan` | `int / float` | Opsional* | Total omzet (`subtotal`) harian dalam Rupiah (*wajib untuk Rule Tren Pendapatan*). |
| `total_transaksi` | `int` | Opsional | Jumlah nota unik (`id_nota`) per hari. |

### 3.2 `df_forecast` (Output Model Time-Series Forecasting)
| Nama Kolom | Tipe Data | Wajib | Deskripsi |
| :--- | :--- | :---: | :--- |
| `tanggal` | `datetime64[ns]` | Ya | Tanggal prediksi yang sejajar dengan kalender `df_penjualan`. |
| `prediksi_porsi` | `int / float` | Ya | Jumlah porsi hasil prediksi model forecasting. |

### 3.3 `df_detail` (Detail Item per Nota)
| Nama Kolom | Tipe Data | Wajib | Deskripsi |
| :--- | :--- | :---: | :--- |
| `id_nota` | `str` | Ya | Identifier nota transaksi untuk analisis *Market Basket* (asosiasi item). |
| `tanggal` | `datetime64[ns]` | Opsional | Tanggal transaksi (otomatis dipetakan dari `df_transaksi` jika belum ada). |
| `nama_menu` | `str` | Ya | Nama produk/menu (misal: `Mie Ayam Bakso`, `Es Teh`). |
| `qty` | `int` | Ya | Jumlah item terjual dalam nota tersebut. |
| `kategori_menu` | `str` | Opsional | Kategori `Makanan` atau `Minuman` (dideteksi otomatis jika tidak tersedia). |

### 3.4 `df_transaksi` (Header Transaksi)
| Nama Kolom | Tipe Data | Wajib | Deskripsi |
| :--- | :--- | :---: | :--- |
| `id_nota` | `str` | Ya | Nomor nota unik transaksi. |
| `tanggal` | `datetime64[ns]` | Ya | Tanggal transaksi. |
| `jam_utc` / `jam_wib` | `int` | Opsional | Jam transaksi (`jam_utc` otomatis dikonversi ke `jam_wib = (jam_utc + 7) % 24`). |
| `source` | `str` | Opsional | Kanal pemesanan (`kasir`, `whatsapp`, `web`). |

### 3.5 `df_chats` (Log Percakapan Pelanggan — Opsional)
| Nama Kolom | Tipe Data | Wajib | Deskripsi |
| :--- | :--- | :---: | :--- |
| `timestamp` | `datetime64[ns, UTC]` | Ya | Waktu pesan masuk. |
| `store_status_at_time` | `str` | Ya | Status operasional warung saat pesan diterima (`buka` / `tutup`). |

---

## 4. Definisi Aturan Bisnis (*Business Rules*) & Threshold

Seluruh *threshold* disimpan pada konstanta `DEFAULT_THRESHOLDS` di `recommendation_engine.py` dan telah dikalibrasi terhadap distribusi variasi harian historis 30 hari.

| ID Rule | Kategori (`kategori`) | Kondisi Trigger | Prioritas | Metrik Utama (`metrik`) |
| :--- | :--- | :--- | :---: | :--- |
| **Rule 1A** | `high_demand` | `persentase_selisih >= +15.0%` antara porsi aktual vs forecast | `tinggi` | `total_porsi`, `total_prediksi`, `selisih_porsi`, `persentase_selisih`, `mae_harian`, `mape_persen` |
| **Rule 1B** | `low_demand` | `persentase_selisih <= -15.0%` antara porsi aktual vs forecast | `sedang` | `total_porsi`, `total_prediksi`, `selisih_porsi`, `persentase_selisih`, `mae_harian`, `mape_persen` |
| **Rule 1C** | `stable_demand` | `-15.0% < persentase_selisih < +15.0%` | `rendah` | `total_porsi`, `total_prediksi`, `selisih_porsi`, `persentase_selisih`, `mae_harian`, `mape_persen` |
| **Rule 2A** | `revenue_increase` | `perubahan_persen >= +15.0%` dibanding periode sebelumnya dengan durasi hari sama | `tinggi` | `pendapatan_terbaru`, `pendapatan_sebelumnya`, `perubahan_persen` |
| **Rule 2B** | `revenue_decrease` | `perubahan_persen <= -15.0%` dibanding periode sebelumnya dengan durasi hari sama | `tinggi` | `pendapatan_terbaru`, `pendapatan_sebelumnya`, `perubahan_persen` |
| **Rule 3** | `low_performing_menu` | Penjualan menu kategori **Makanan** `< 70%` dari rata-rata kategori Makanan (disertai rekomendasi pasangan *Market Basket*) | `sedang` | `nama_menu`, `kategori_menu`, `jumlah_terjual`, `rata_rata_menu`, `rekomendasi_pasangan` |
| **Rule 4** | `weekend_demand_surge` | Rata-rata porsi harian *Weekend* (Jumat–Minggu) `>= +20.0%` di atas *Weekday* (Senin–Kamis) | `sedang` | `rata_porsi_weekend`, `rata_porsi_weekday`, `lonjakan_persen` |
| **Rule 5** | `peak_hour_operations` | Jam puncak dalam **WIB (UTC+7)** memiliki `>= 5` transaksi pada periode berjalan | `sedang` | `jam_puncak_wib`, `shift_operasional`, `jumlah_transaksi_jam_puncak` |
| **Rule 6** | `closed_hours_chat_opportunity` | Jumlah pesan pelanggan saat status warung `tutup` `>= 5` pesan | `sedang` | `pesan_saat_tutup`, `total_pesan_periode` |
| **Rule 7** | `stable_performance` | Fallback jika tidak ada kondisi di atas yang terpicu | `rendah` | `pendapatan_terbaru` |

---

## 5. Kontrak Output JSON (`format_dashboard_response`)

Output dari fungsi `format_dashboard_response(hasil, periode)` dijamin menggunakan tipe data native Python (`int`, `float`, `str`, `list`, `dict`) sehingga siap langsung di-serialize ke JSON oleh API backend.

```json
{
    "status": "success",
    "message": "Analisis insight berhasil dilakukan.",
    "metadata": {
        "periode_hari": 7,
        "jumlah_insight": 3,
        "generated_at": "2026-12-06T11:59:00.000000"
    },
    "data": [
        {
            "id": "INS-7-001",
            "kategori": "high_demand",
            "prioritas": "tinggi",
            "judul": "Permintaan Penjualan Lebih Tinggi",
            "deskripsi": "Penjualan aktual mencapai 740 porsi, lebih tinggi 21.31% dari forecast sebesar 610 porsi.",
            "dampak": "Persediaan bahan baku dan kapasitas produksi berpotensi tidak mencukupi.",
            "rekomendasi": [
                "Evaluasi kebutuhan bahan baku harian (mie, ayam, pangsit, bakso).",
                "Sesuaikan kapasitas produksi dengan permintaan aktual.",
                "Monitor penjualan harian dan akurasi forecast."
            ],
            "metrik": {
                "total_porsi": 740,
                "total_prediksi": 610,
                "selisih_porsi": 130,
                "persentase_selisih": 21.31,
                "mae_harian": 18.57,
                "mape_persen": 17.42
            }
        }
    ]
}
```
