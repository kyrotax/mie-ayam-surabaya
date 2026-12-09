# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset `data-science/dataset/chat/intent_dataset.csv` yang telah diperluas dan diaudit untuk menutup *blind spot* pertanyaan pembuka umum pengunjung baru (`tanya_produk` tanpa menyebut kata `mie`/`menu`), *hard negatives* (sapaan polos, OOT cuaca/kota/waktu/curhat macet/panas bernada negatif, serta pertanyaan OOT yang tetap menyebut `jualan`/`mie`/`menu`/`warung`/`toko`), pertanyaan produk netral dengan kata sensitif (`pedas`/`kuah dipisah`/`tanpa sayur`/`potongan harga`/`halal`), serta variasi *typo* WhatsApp (`gaenak`, `bukak`, `piro`, dll.) dengan loader dan normalisasi teks identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **1.204** pesan chat ternormalisasi (naik dari baseline 551 sampel dan iterasi sebelumnya 1.188 sampel setelah penambahan variasi OOT curhat cuaca/macet bernada negatif & deduplikasi berbasis `normalize_text`).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **963 sampel Train** dan **241 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` / `FeatureUnion` (verifikasi `overlap == 0`).
- **Seleksi Model & Fitur:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=963`) menggunakan `Pipeline` untuk membandingkan `Word`-only (`word` n-gram `(1, 2)`) vs `Word+Char` `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`). Model terpilih kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=241`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `oot` | 261 | 21.68% | 209 | 52 |
| `tanya_produk` | 242 | 20.10% | 194 | 48 |
| `operasional` | 239 | 19.85% | 191 | 48 |
| `pemesanan` | 234 | 19.44% | 187 | 47 |
| `keluhan` | 228 | 18.94% | 182 | 46 |
| **Total** | **1.204** | **100.00%** | **963** | **241** |

---

## 2. Perbandingan 6 Kandidat Model & Fitur (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan strictly berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9037 ± 0.0299 | 0.9087 | 0.9090 | 0.9080 | Baseline Word-Only Linear |
| **Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9152 ± 0.0200 | 0.9253 | 0.9255 | 0.9249 | Baseline Word-Only SVM |
| **Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9256 ± 0.0159 | 0.9253 | 0.9254 | 0.9244 | FeatureUnion Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`)** | 0.9309 ± 0.0209 | 0.9378 | 0.9379 | 0.9371 | FeatureUnion SVM (`C=0.5`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9329 ± 0.0214 | 0.9378 | 0.9379 | 0.9373 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9370 ± 0.0170** | **0.9378** | **0.9379** | **0.9373** | **Model Terpilih (CV Tertinggi)** |

> **Catatan Metodologis (Ekspektasi Produksi):** Acuan utama generalisasi tetap **Stratified 5-Fold CV Macro-F1 (`0.9370 ± 0.0170`)** yang mengagregasi evaluasi lintas 5 lipatan data latih (`n=963`), selaras dengan hasil Holdout Test (`93.78%` Accuracy / `0.9379` Macro-F1, `n=241`).

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **241 sampel holdout** untuk model terpilih **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `keluhan` | 0.9583 | 1.0000 | 0.9787 | 46 |
| `operasional` | 0.9583 | 0.9583 | 0.9583 | 48 |
| `pemesanan` | 0.9184 | 0.9574 | 0.9375 | 47 |
| `oot` | 0.9400 | 0.9038 | 0.9216 | 52 |
| `tanya_produk` | 0.9130 | 0.8750 | 0.8936 | 48 |
| **Macro Avg** | **0.9376** | **0.9389** | **0.9379** | **241** |
| **Weighted Avg** | **0.9376** | **0.9378** | **0.9373** | **241** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py --skip-ocr` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=241)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)

### Kurva Loss & Akurasi per Epoch (30 Epoch, Word+Char Linear SVM / SGD)
![Kurva Loss & Akurasi per Epoch](./chatbot_loss_accuracy_per_epoch.png)
