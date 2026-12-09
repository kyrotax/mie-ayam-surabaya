# Laporan Evaluasi Model Klasifikasi Sentimen Ulasan Pelanggan (2 Kelas)

- **Dataset:** `data-science/dataset/chat/sentiment_dataset.csv` (326 sampel unik bebas duplikasi & data leakage)
- **Distribusi Kelas:** `positif` = 160, `negatif` = 166
- **Split:** 80% Train (260) / 20% Holdout Test (66), Stratified (`random_state=42`)

## Perbandingan Kandidat Model

| Model | CV Macro-F1 (5-Fold) | Holdout Accuracy | Holdout Macro-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :--- |
| Word+Char TF-IDF + Logistic Regression (C=2.0, balanced) | 0.8415 ± 0.0710 | 0.9091 | 0.9088 | Kandidat |
| Word+Char TF-IDF + Calibrated Linear SVM (C=1.0, balanced) | 0.8572 ± 0.0528 | 0.9242 | 0.9241 | **Model Terpilih** |

## Detail Performa per Kelas (Holdout Test)

| Kelas Sentimen | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| `negatif` | 0.9143 | 0.9412 | 0.9275 | 34 |
| `positif` | 0.9355 | 0.9062 | 0.9206 | 32 |
| **Macro Avg** | **0.9249** | **0.9237** | **0.9241** | **66** |
