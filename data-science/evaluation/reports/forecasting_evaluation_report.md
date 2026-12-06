# Evaluasi & Perbandingan Model Time-Series Forecasting

- **Sumber Data:** `web/lib/admin/mock/seed.ts (30 hari kalender penuh)`
- **Metode Validasi:** Temporal Holdout Split (7 hari terakhir sebagai *out-of-sample test set*, bebas *data leakage*)
- **Model Terpilih:** **Ridge Regression**
- **Artefak Model:** `forecast_model_best.joblib`

## Tabel Perbandingan Model Forecasting (Out-of-Sample 7 Hari Terakhir)

| Nama Model / Konfigurasi | Tipe | MAE (Porsi) | RMSE (Porsi) | MAPE (%) | Keterangan |
| :--- | :--- | :---: | :---: | :---: | :--- |
| Ridge Regression | Machine Learning Regressor | 5.43 | 7.69 | 33.08% | Model ML Terpilih (MAE Terendah) |
| Baseline (7-Day Moving Average) | Statistical Baseline | 6.71 | 8.71 | 54.38% | Acuan dasar rata-rata 7 hari sebelumnya |
| Random Forest Regressor | Machine Learning Regressor | 6.86 | 9.13 | 68.05% | Kandidat model berbasis fitur lag & kalender |
| Gradient Boosting Regressor | Machine Learning Regressor | 7.29 | 10.26 | 83.35% | Kandidat model berbasis fitur lag & kalender |

## Hasil Prediksi Permintaan 7 Hari Mendatang (H+1 s/d H+7)

| Tanggal | Hari | Kategori | Prediksi Porsi | Rentang Aman (80% PI) |
| :--- | :--- | :---: | :---: | :---: |
| 2026-11-15 | Minggu | Weekend | **8 porsi** | 1 – 18 porsi |
| 2026-11-16 | Senin | Weekday | **11 porsi** | 1 – 21 porsi |
| 2026-11-17 | Selasa | Weekday | **8 porsi** | 1 – 18 porsi |
| 2026-11-18 | Rabu | Weekday | **9 porsi** | 1 – 19 porsi |
| 2026-11-19 | Kamis | Weekday | **12 porsi** | 2 – 22 porsi |
| 2026-11-20 | Jumat | Weekend | **8 porsi** | 1 – 18 porsi |
| 2026-11-21 | Sabtu | Weekend | **7 porsi** | 1 – 17 porsi |
