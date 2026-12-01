# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset `data-science/dataset/chat/intent_dataset.csv` yang telah melalui audit label dan penambahan *hard negatives* (sapaan polos, OOT cuaca/kota/waktu, pertanyaan produk netral dengan kata sensitif seperti `pedas`/`kuah dipisah`/`tanpa sayur`/`potongan harga`, serta variasi *typo* WhatsApp & dialek Suroboyoan) dengan loader dan normalisasi teks identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **921** pesan chat ternormalisasi (naik dari baseline 551 sampel setelah audit label & deduplikasi berbasis `normalize_text`).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **736 sampel Train** dan **185 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` / `FeatureUnion` (verifikasi `overlap == 0`).
- **Seleksi Model & Fitur:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=736`) menggunakan `Pipeline` untuk membandingkan `Word`-only (`word` n-gram `(1, 2)`) vs `Word+Char` `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`). Model terpilih kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=185`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `tanya_produk` | 188 | 20.41% | 150 | 38 |
| `oot` | 186 | 20.20% | 149 | 37 |
| `keluhan` | 183 | 19.87% | 146 | 37 |
| `operasional` | 183 | 19.87% | 146 | 37 |
| `pemesanan` | 181 | 19.65% | 145 | 36 |
| **Total** | **921** | **100.00%** | **736** | **185** |

---

## 2. Perbandingan 6 Kandidat Model & Fitur (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan strictly berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.8876 ± 0.0228 | 0.8757 | 0.8764 | 0.8760 | Baseline Word-Only Linear |
| **Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.8961 ± 0.0301 | 0.8811 | 0.8818 | 0.8814 | Baseline Word-Only SVM |
| **Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.8977 ± 0.0182 | 0.8973 | 0.8981 | 0.8977 | FeatureUnion Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`)** | 0.9045 ± 0.0199 | 0.9027 | 0.9033 | 0.9030 | FeatureUnion SVM (`C=0.5`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9058 ± 0.0208 | 0.9027 | 0.9033 | 0.9030 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9085 ± 0.0182** | **0.9135** | **0.9141** | **0.9138** | **Model Terpilih (CV Tertinggi)** |

**Perbandingan terhadap Baseline Lama (551 sampel, Word-only `Calibrated LinearSVC C=1.0`):**
- **CV Macro-F1:** `0.8848` -> **`0.9085`** (**+0.0237**, standar deviasi turun dari `0.0253` ke `0.0182`)
- **Holdout Test Accuracy:** `88.29%` -> **`91.35%`** (**+3.06 pp**)
- **Holdout Test Macro-F1:** `0.8824` -> **`0.9141`** (**+0.0317**)

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **185 sampel holdout** untuk model terpilih **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `operasional` | 0.9231 | 0.9730 | 0.9474 | 37 |
| `pemesanan` | 0.9429 | 0.9167 | 0.9296 | 36 |
| `oot` | 1.0000 | 0.8378 | 0.9118 | 37 |
| `keluhan` | 0.8947 | 0.9189 | 0.9067 | 37 |
| `tanya_produk` | 0.8333 | 0.9211 | 0.8750 | 38 |
| **Macro Avg** | **0.9188** | **0.9135** | **0.9141** | **185** |
| **Weighted Avg** | **0.9182** | **0.9135** | **0.9138** | **185** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py --skip-ocr` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=185)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)
