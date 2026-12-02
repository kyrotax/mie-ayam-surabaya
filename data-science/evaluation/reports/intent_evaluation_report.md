# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset `data-science/dataset/chat/intent_dataset.csv` yang telah melalui audit label dan penambahan *hard negatives* (sapaan polos, OOT cuaca/kota/waktu, pertanyaan produk netral dengan kata sensitif seperti `pedas`/`kuah dipisah`/`tanpa sayur`/`potongan harga`, serta variasi *typo* WhatsApp & dialek Suroboyoan) dengan loader dan normalisasi teks identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **981** pesan chat ternormalisasi (naik dari baseline 551 sampel dan iterasi sebelumnya 921 sampel setelah audit label, perluasan variasi natural, & deduplikasi berbasis `normalize_text`).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **784 sampel Train** dan **197 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` / `FeatureUnion` (verifikasi `overlap == 0`).
- **Seleksi Model & Fitur:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=784`) menggunakan `Pipeline` untuk membandingkan `Word`-only (`word` n-gram `(1, 2)`) vs `Word+Char` `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`). Model terpilih kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=197`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `oot` | 206 | 21.00% | 165 | 41 |
| `pemesanan` | 199 | 20.29% | 159 | 40 |
| `operasional` | 194 | 19.78% | 155 | 39 |
| `tanya_produk` | 193 | 19.67% | 154 | 39 |
| `keluhan` | 189 | 19.27% | 151 | 38 |
| **Total** | **981** | **100.00%** | **784** | **197** |

---

## 2. Perbandingan 6 Kandidat Model & Fitur (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan strictly berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.8927 ± 0.0178 | 0.9289 | 0.9295 | 0.9289 | Baseline Word-Only Linear |
| **Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.8975 ± 0.0116 | 0.9442 | 0.9444 | 0.9440 | Baseline Word-Only SVM |
| **Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9039 ± 0.0186 | 0.9543 | 0.9546 | 0.9542 | FeatureUnion Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`)** | 0.9150 ± 0.0222 | 0.9645 | 0.9647 | 0.9643 | FeatureUnion SVM (`C=0.5`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9202 ± 0.0184 | 0.9695 | 0.9697 | 0.9694 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9266 ± 0.0202** | **0.9797** | **0.9798** | **0.9797** | **Model Terpilih (CV Tertinggi)** |

**Perbandingan terhadap Baseline Lama (551 sampel, Word-only `Calibrated LinearSVC C=1.0`):**
- **CV Macro-F1:** `0.8848` -> **`0.9266`** (**+0.0418**, standar deviasi turun dari `0.0253` ke `0.0202`)
- **Holdout Test Accuracy:** `88.29%` -> **`97.97%`** (**+9.68 pp**)
- **Holdout Test Macro-F1:** `0.8824` -> **`0.9798`** (**+0.0974**)

> **Catatan Metodologis (Ekspektasi Produksi):** Skor **Holdout Test (`97.97%` Accuracy / `0.9798` Macro-F1)** berasal dari satu partisi acak (`n=197`), sehingga berpotensi lebih optimistis pada sampel kecil. Sebagai ekspektasi performa realistis pada lalu lintas produksi, acuan utama tetap **Stratified 5-Fold CV Macro-F1 (`0.9266 ± 0.0202`, ~92.7%)** yang mengagregasi evaluasi lintas 5 lipatan data latih (`n=784`).

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **197 sampel holdout** untuk model terpilih **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `pemesanan` | 1.0000 | 1.0000 | 1.0000 | 40 |
| `keluhan` | 0.9744 | 1.0000 | 0.9870 | 38 |
| `operasional` | 0.9744 | 0.9744 | 0.9744 | 39 |
| `tanya_produk` | 1.0000 | 0.9487 | 0.9737 | 39 |
| `oot` | 0.9524 | 0.9756 | 0.9639 | 41 |
| **Macro Avg** | **0.9802** | **0.9797** | **0.9798** | **197** |
| **Weighted Avg** | **0.9801** | **0.9797** | **0.9797** | **197** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py --skip-ocr` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=197)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)
