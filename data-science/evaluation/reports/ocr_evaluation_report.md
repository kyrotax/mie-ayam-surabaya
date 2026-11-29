# Laporan Evaluasi Model Custom OCR — Fase 3 ML (Data Nyata UMKM + Generalisasi)

## 1. Perbandingan Arsitektur Model (Wajib Rubrik Capstone Spec)

- **Split Data Bebas Kebocoran (Page-Level):** Halaman `page_003`, `page_005`, dan `page_009` ditahan eksklusif untuk **Test Set Nyata**, terpisah dari halaman training.
- **Pencegahan Overfitting ke Tulisan Tertentu:** Data training memadukan potongan asli UMKM dengan 12 gaya tulisan tangan & distorsi elastis (*Gaussian illumination normalization + proportional letterbox padding*), sedangkan uji generalisasi (*Unseen Fonts*) memakai 4 font baru yang tidak pernah masuk data training.

| Nama Model / Konfigurasi | Overall Macro F1 | Overall Akurasi | Real UMKM Held-Out (`page_003, 005, 009`) | Unseen Handwriting Fonts | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Model 1: MobileNetV2 (Tuned)** | **0.9642** | **96.50%** | **98.31%** (59 crops) | **96.26%** (455 crops) | Pembanding Ringan |
| **Model 2: ResNet18 (Fine-Tuned)** | **0.9846** | **98.44%** | **100.00%** (59 crops) | **98.24%** (455 crops) | **Model Terpilih** |

---

## 2. Detail Evaluasi per Kelas (Model Terpilih: ResNet18 (Fine-Tuned))

| Label Kelas | Precision | Recall | F1-Score | Support (Test Set) |
| :--- | :---: | :---: | :---: | :---: |
| `1` | 0.9500 | 1.0000 | 0.9744 | 57 |
| `2` | 1.0000 | 0.9286 | 0.9630 | 42 |
| `3` | 0.9167 | 0.9429 | 0.9296 | 35 |
| `4` | 1.0000 | 0.9714 | 0.9855 | 35 |
| `5` | 0.9714 | 0.9714 | 0.9714 | 35 |
| `MA` | 1.0000 | 0.9762 | 0.9880 | 42 |
| `MB` | 0.9762 | 1.0000 | 0.9880 | 41 |
| `MK` | 1.0000 | 1.0000 | 1.0000 | 40 |
| `MP` | 1.0000 | 1.0000 | 1.0000 | 38 |
| `air mineral` | 1.0000 | 1.0000 | 1.0000 | 35 |
| `es teh` | 1.0000 | 1.0000 | 1.0000 | 41 |
| `es teler` | 1.0000 | 1.0000 | 1.0000 | 38 |
| `teh hangat` | 1.0000 | 1.0000 | 1.0000 | 35 |
| **Macro Avg** | **0.9857** | **0.9839** | **0.9846** | **514** |
| **Accuracy** | **0.9844** | **0.9844** | **0.9844** | **514** |
