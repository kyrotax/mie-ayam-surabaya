# Laporan Evaluasi Model Custom OCR — Fase 3 ML (Data Nyata UMKM + Generalisasi)

## 1. Perbandingan Arsitektur Model (Wajib Rubrik Capstone Spec)

- **Split Data Bebas Kebocoran (Page-Level):** Halaman `page_003`, `page_005`, dan `page_009` ditahan eksklusif untuk **Test Set Nyata**, terpisah dari halaman training.
- **Pencegahan Overfitting ke Tulisan Tertentu:** Data training memadukan potongan asli UMKM dengan 12 gaya tulisan tangan & distorsi elastis (*Gaussian illumination normalization + proportional letterbox padding*), sedangkan uji generalisasi (*Unseen Fonts*) memakai 4 font baru yang tidak pernah masuk data training.

| Nama Model / Konfigurasi | Overall Macro F1 | Overall Akurasi | Real UMKM Held-Out (`page_003, 005, 009`) | Unseen Handwriting Fonts | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Model 1: MobileNetV2 (Tuned)** | **0.9736** | **97.28%** | **96.67%** (60 crops) | **97.36%** (455 crops) | Pembanding Ringan |
| **Model 2: ResNet18 (Fine-Tuned)** | **0.9821** | **98.06%** | **98.33%** (60 crops) | **98.02%** (455 crops) | **Model Terpilih** |

---

## 2. Detail Evaluasi per Kelas (Model Terpilih: ResNet18 (Fine-Tuned))

| Label Kelas | Precision | Recall | F1-Score | Support (Test Set) |
| :--- | :---: | :---: | :---: | :---: |
| `1` | 0.9483 | 0.9649 | 0.9565 | 57 |
| `2` | 0.9524 | 0.9524 | 0.9524 | 42 |
| `3` | 0.9714 | 0.9714 | 0.9714 | 35 |
| `4` | 1.0000 | 1.0000 | 1.0000 | 35 |
| `5` | 1.0000 | 1.0000 | 1.0000 | 35 |
| `MA` | 0.9767 | 1.0000 | 0.9882 | 42 |
| `MB` | 0.9756 | 0.9756 | 0.9756 | 41 |
| `MK` | 1.0000 | 0.9750 | 0.9873 | 40 |
| `MP` | 0.9737 | 0.9737 | 0.9737 | 38 |
| `air mineral` | 1.0000 | 1.0000 | 1.0000 | 35 |
| `es teh` | 0.9756 | 0.9756 | 0.9756 | 41 |
| `es teler` | 1.0000 | 0.9737 | 0.9867 | 38 |
| `teh hangat` | 1.0000 | 1.0000 | 1.0000 | 36 |
| **Macro Avg** | **0.9826** | **0.9817** | **0.9821** | **515** |
| **Accuracy** | **0.9806** | **0.9806** | **0.9806** | **515** |
