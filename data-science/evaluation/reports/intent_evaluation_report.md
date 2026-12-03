# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset `data-science/dataset/chat/intent_dataset.csv` yang telah diperluas dan diaudit untuk menutup *blind spot* pertanyaan pembuka umum pengunjung baru (`tanya_produk` tanpa menyebut kata `mie`/`menu`, seperti *"jualan apa ya ini?"*, *"ini warung apa?"*, *"dodolan opo wae?"*, *"yang paling laris apa?"*), *hard negatives* (sapaan polos, OOT cuaca/kota/waktu, serta pertanyaan OOT yang tetap menyebut `jualan`/`mie`/`menu`/`warung`/`toko` seperti resep jualan, modal usaha, atau desain menu Canva), pertanyaan produk netral dengan kata sensitif (`pedas`/`kuah dipisah`/`tanpa sayur`/`potongan harga`/`halal`), serta variasi *typo* WhatsApp & dialek Suroboyoan dengan loader dan normalisasi teks identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **1.188** pesan chat ternormalisasi (naik dari baseline 551 sampel dan iterasi sebelumnya 981 sampel setelah perluasan pertanyaan pembuka umum, variasi Suroboyoan/WA, *hard-negative* boundary `oot`, & deduplikasi berbasis `normalize_text`).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **950 sampel Train** dan **238 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` / `FeatureUnion` (verifikasi `overlap == 0`).
- **Seleksi Model & Fitur:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=950`) menggunakan `Pipeline` untuk membandingkan `Word`-only (`word` n-gram `(1, 2)`) vs `Word+Char` `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`). Model terpilih kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=238`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `oot` | 253 | 21.30% | 202 | 51 |
| `tanya_produk` | 242 | 20.37% | 194 | 48 |
| `pemesanan` | 234 | 19.70% | 187 | 47 |
| `operasional` | 231 | 19.44% | 185 | 46 |
| `keluhan` | 228 | 19.19% | 182 | 46 |
| **Total** | **1.188** | **100.00%** | **950** | **238** |

---

## 2. Perbandingan 6 Kandidat Model & Fitur (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan strictly berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9081 ± 0.0071 | 0.9118 | 0.9124 | 0.9115 | Baseline Word-Only Linear |
| **Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9289 ± 0.0105 | 0.9370 | 0.9373 | 0.9367 | Baseline Word-Only SVM |
| **Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.9279 ± 0.0185 | 0.9286 | 0.9288 | 0.9282 | FeatureUnion Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`)** | 0.9341 ± 0.0134 | 0.9454 | 0.9456 | 0.9448 | FeatureUnion SVM (`C=0.5`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | 0.9383 ± 0.0099 | 0.9496 | 0.9497 | 0.9490 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9416 ± 0.0089** | **0.9496** | **0.9497** | **0.9490** | **Model Terpilih (CV Tertinggi)** |

**Perkembangan Lintas Iterasi:**
- **Baseline Awal (551 sampel, Word-only `Calibrated LinearSVC C=1.0`):** CV Macro-F1 `0.8848 ± 0.0253`, Holdout Test Accuracy `88.29%`, Macro-F1 `0.8824`.
- **Iterasi Sebelumnya (981 sampel):** CV Macro-F1 `0.9266 ± 0.0202`, Holdout Test Accuracy `97.97%` (`n=197`), namun stress-test unseen skenario pembuka umum & boundary `oot` hanya `40/54` (`74.07%`).
- **Iterasi Saat Ini (1.188 sampel):** CV Macro-F1 naik menjadi **`0.9416 ± 0.0089`** (variansi antar-fold turun lebih dari setengahnya), Holdout Test Accuracy **`94.96%`** / Macro-F1 **`0.9497`** (`n=238` dengan kasus boundary lebih menantang), dan akurasi stress-test unseen meningkat dari `40/54` (`74.07%`) menjadi **`54/54` (`100.00%`)**.

> **Catatan Metodologis (Ekspektasi Produksi):** Acuan utama generalisasi tetap **Stratified 5-Fold CV Macro-F1 (`0.9416 ± 0.0089`, ~94.2%)** yang mengagregasi evaluasi lintas 5 lipatan data latih (`n=950`), selaras dengan hasil Holdout Test (`94.96%` Accuracy / `0.9497` Macro-F1, `n=238`).

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **238 sampel holdout** untuk model terpilih **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `keluhan` | 1.0000 | 1.0000 | 1.0000 | 46 |
| `operasional` | 0.9200 | 1.0000 | 0.9583 | 46 |
| `pemesanan` | 0.9200 | 0.9787 | 0.9485 | 47 |
| `oot` | 0.9400 | 0.9216 | 0.9307 | 51 |
| `tanya_produk` | 0.9762 | 0.8542 | 0.9111 | 48 |
| **Macro Avg** | **0.9512** | **0.9509** | **0.9497** | **238** |
| **Weighted Avg** | **0.9511** | **0.9496** | **0.9490** | **238** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py --skip-ocr` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=238)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)
