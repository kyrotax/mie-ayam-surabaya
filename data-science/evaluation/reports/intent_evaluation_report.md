# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset `data-science/dataset/chat/intent_dataset.csv` yang telah diperluas dan diaudit untuk menutup *blind spot* pertanyaan pembuka umum pengunjung baru (`tanya_produk` tanpa menyebut kata `mie`/`menu`, seperti *"jualan apa ya ini?"*, *"ini warung apa?"*, *"dodolan opo wae?"*, *"yang paling laris apa?"*), *hard negatives* (sapaan polos, OOT cuaca/kota/waktu, serta pertanyaan OOT yang tetap menyebut `jualan`/`mie`/`menu`/`warung`/`toko` seperti resep jualan, modal usaha, atau desain menu Canva), pertanyaan produk netral dengan kata sensitif (`pedas`/`kuah dipisah`/`tanpa sayur`/`potongan harga`/`halal`), serta variasi *typo* WhatsApp & dialek Suroboyoan dengan loader dan normalisasi teks identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **1.196** pesan chat ternormalisasi (naik dari baseline 551 sampel dan iterasi sebelumnya 981 sampel setelah perluasan pertanyaan pembuka umum, variasi Suroboyoan/WA, *hard-negative* boundary `oot`, & deduplikasi berbasis `normalize_text`).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **956 sampel Train** dan **240 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` / `FeatureUnion` (verifikasi `overlap == 0`).
- **Seleksi Model & Fitur:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=956`) menggunakan `Pipeline` untuk membandingkan `Word`-only (`word` n-gram `(1, 2)`) vs `Word+Char` `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`). Model terpilih kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=240`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `oot` | 253 | 21.15% | 202 | 51 |
| `tanya_produk` | 242 | 20.23% | 194 | 48 |
| `operasional` | 239 | 19.98% | 191 | 48 |
| `pemesanan` | 234 | 19.57% | 187 | 47 |
| `keluhan` | 228 | 19.06% | 182 | 46 |
| **Total** | **1.196** | **100.00%** | **956** | **240** |

---

## 2. Perbandingan 6 Kandidat Model & Fitur (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan strictly berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9061 ± 0.0119 | 0.9167 | 0.9170 | 0.9163 | Baseline Word-Only Linear |
| **Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9270 ± 0.0030 | 0.9292 | 0.9296 | 0.9289 | Baseline Word-Only SVM |
| **Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9272 ± 0.0113 | 0.9292 | 0.9295 | 0.9288 | FeatureUnion Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`)** | 0.9272 ± 0.0071 | 0.9458 | 0.9460 | 0.9452 | FeatureUnion SVM (`C=0.5`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9303 ± 0.0069 | 0.9500 | 0.9501 | 0.9494 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9366 ± 0.0067** | **0.9500** | **0.9501** | **0.9494** | **Model Terpilih (CV Tertinggi)** |

**Perkembangan Lintas Iterasi:**
- **Baseline Awal (551 sampel, Word-only `Calibrated LinearSVC C=1.0`):** CV Macro-F1 `0.8848 ± 0.0253`, Holdout Test Accuracy `88.29%`, Macro-F1 `0.8824`.
- **Iterasi Sebelumnya (981 sampel):** CV Macro-F1 `0.9266 ± 0.0202`, Holdout Test Accuracy `97.97%` (`n=197`), namun stress-test unseen skenario pembuka umum & boundary `oot` hanya `40/54` (`74.07%`).
- **Iterasi Saat Ini (1.196 sampel):** CV Macro-F1 naik menjadi **`0.9366 ± 0.0067`** (variansi antar-fold turun lebih dari setengahnya), Holdout Test Accuracy **`95.00%`** / Macro-F1 **`0.9501`** (`n=240` dengan kasus boundary lebih menantang), dan akurasi stress-test unseen meningkat dari `40/54` (`74.07%`) menjadi **`54/54` (`100.00%`)**.

> **Catatan Metodologis (Ekspektasi Produksi):** Acuan utama generalisasi tetap **Stratified 5-Fold CV Macro-F1 (`0.9366 ± 0.0067`, ~93.7%)** yang mengagregasi evaluasi lintas 5 lipatan data latih (`n=956`), selaras dengan hasil Holdout Test (`95.00%` Accuracy / `0.9501` Macro-F1, `n=240`).

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **240 sampel holdout** untuk model terpilih **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `keluhan` | 1.0000 | 1.0000 | 1.0000 | 46 |
| `operasional` | 0.9231 | 1.0000 | 0.9600 | 48 |
| `pemesanan` | 0.9200 | 0.9787 | 0.9485 | 47 |
| `oot` | 0.9400 | 0.9216 | 0.9307 | 51 |
| `tanya_produk` | 0.9762 | 0.8542 | 0.9111 | 48 |
| **Macro Avg** | **0.9519** | **0.9509** | **0.9501** | **240** |
| **Weighted Avg** | **0.9514** | **0.9500** | **0.9494** | **240** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py --skip-ocr` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=240)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)
