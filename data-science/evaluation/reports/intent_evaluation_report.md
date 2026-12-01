# Laporan Evaluasi Model Klasifikasi Intent Chatbot (5 Kelas)

## 1. Ringkasan Dataset Gabungan & Metodologi Anti Data Leakage

Evaluasi ini menggunakan dataset gabungan `data-science/dataset/chat/intent_dataset.csv` dengan loader dan normalisasi teks Suroboyoan/singkatan chat yang identik dengan `ml/scripts/train_intent.py` (`ml/app/classifier/normalize.py`).

- **Total Sampel Unik:** **551** pesan chat ternormalisasi (setelah deduplikasi teks ternormalisasi).
- **Pembagian Data Bebas Kebocoran:** Stratified **80/20** (`random_state=42`) menghasilkan **440 sampel Train** dan **111 sampel Holdout Test** **sebelum** fitting `TfidfVectorizer` (verifikasi `overlap == 0`).
- **Seleksi Model:** Stratified 5-Fold Cross-Validation (`f1_macro`) dijalankan hanya di dalam Train Split (`n=440`) menggunakan `Pipeline` sehingga `TfidfVectorizer` hanya di-fit pada fold latih. Model terpilih (`class_weight="balanced"`) kemudian dievaluasi tepat satu kali pada Holdout Test Split (`n=111`).

| Kelas Intent | Total Unik | Proporsi | Train Split (80%) | Holdout Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `tanya_produk` | 124 | 22.5% | 99 | 25 |
| `oot` | 120 | 21.8% | 96 | 24 |
| `keluhan` | 110 | 20.0% | 88 | 22 |
| `pemesanan` | 99 | 18.0% | 79 | 20 |
| `operasional` | 98 | 17.8% | 78 | 20 |
| **Total** | **551** | **100.0%** | **440** | **111** |

---

## 2. Perbandingan 3 Kandidat Model (Stratified 5-Fold CV & Holdout Test)

Pemilihan model terbaik dilakukan berdasarkan **5-Fold CV Macro-F1** pada Train Split agar bebas kebocoran dari Holdout Test Split:

| Nama Model / Konfigurasi | CV Macro-F1 (Mean ± Std) | Holdout Test Accuracy | Holdout Test Macro-F1 | Holdout Test Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **TF-IDF + Logistic Regression (`C=2.0`, `balanced`)** | 0.8634 ± 0.0284 | 0.8829 | 0.8826 | 0.8825 | Baseline Linear |
| **TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | **0.8848 ± 0.0253** | **0.8829** | **0.8824** | **0.8817** | **Model Terpilih (CV Tertinggi)** |
| **TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | 0.8825 ± 0.0318 | 0.8919 | 0.8927 | 0.8915 | Pembanding Tuned C=2.0 |

---

## 3. Detail Performa per Kelas pada Holdout Test Split (Model Terpilih)

Evaluasi pada **111 sampel holdout** untuk model terpilih **TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)**:

| Kelas Intent | Precision | Recall | F1-Score | Support (Holdout Test) |
| :--- | :---: | :---: | :---: | :---: |
| `keluhan` | 0.9167 | 1.0000 | 0.9565 | 22 |
| `oot` | 0.9500 | 0.7917 | 0.8636 | 24 |
| `operasional` | 0.8261 | 0.9500 | 0.8837 | 20 |
| `pemesanan` | 0.8182 | 0.9000 | 0.8571 | 20 |
| `tanya_produk` | 0.9091 | 0.8000 | 0.8511 | 25 |
| **Macro Avg** | **0.8840** | **0.8883** | **0.8824** | **111** |
| **Weighted Avg** | **0.8881** | **0.8829** | **0.8817** | **111** |

---

## 4. Visualisasi Evaluasi Model Chatbot Intent

Grafik berikut dihasilkan oleh `data-science/evaluation/generate_eval_charts.py` dengan evaluasi bebas data leakage:

### Confusion Matrix Holdout Test (5 Kelas, n=111)
![Chatbot Intent 5-Class Confusion Matrix](./intent_confusion_matrix.png)

### Perbandingan Kandidat Model & Per-Class F1-Score
![Chatbot Intent Model Comparison & Per-Class F1](./intent_model_comparison.png)
