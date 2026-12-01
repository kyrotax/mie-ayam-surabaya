# Laporan Evaluasi Model Custom OCR — Tahap 2B (14 Kelas + `unknown` + Deskewing)

## 1. Perbandingan Arsitektur Model (Pemilihan via Validation Split Bersih)

- **Split Data Bebas Kebocoran (Page-Level + Sheet-Level):** Halaman `page_003`, `page_005`, `page_009`, `page_013`, `page_019` serta lembar catatan non-menu `unknown_03/04` ditahan eksklusif untuk **Held-Out Test Set**. Halaman `page_007`, `page_011`, `page_014`, `page_017` serta `unknown_05` digunakan eksklusif untuk **Validation Split (`val/`)**. Pemilihan epoch checkpoint terbaik dan arsitektur terbaik dilakukan **100% menggunakan `val/`**, dan `test_loader` hanya disentuh sekali di evaluasi akhir.
- **Penanganan Ketidakseimbangan Real vs Sintetis:** Menggunakan `WeightedRandomSampler` (`real_share=0.55`) + augmentasi online (`RandomAffine`, `GaussianBlur`, `ColorJitter`, `RandomGaussianNoise`) agar 961 crop tulisan tangan asli seimbang dan tidak tenggelam oleh 3577 crop sintetis/MNIST.

| Nama Model / Konfigurasi | Validation Macro F1 | Validation Akurasi | Real UMKM Val | Keterangan |
| :--- | :---: | :---: | :---: | :--- |
| **Model 1: MobileNetV2 (Tuned)** | **0.9825** | **98.13%** | **99.40%** (331 crops) | **Model Terpilih** |
| **Model 2: ResNet18 (Fine-Tuned)** | **0.9867** | **98.55%** | **97.89%** (331 crops) | Pembanding Deep CNN |

### Evaluasi Akhir Model Terpilih pada Held-Out Test Set (1x Evaluasi)

- **Model Terpilih:** MobileNetV2 (Transfer Learning) (`mobilenet_v2`)
- **Overall Test Accuracy:** **96.50%** | **Macro F1:** **0.9668**
- **Real UMKM Held-Out (`page_003, 005, 009, 013, 019` + `unknown`):** **96.99%** (366 crops)
- **Unseen Handwriting Fonts:** **96.12%** (490 crops)

---

## 2. Detail Evaluasi per Kelas (Model Terpilih: MobileNetV2 (Transfer Learning))

| Label Kelas | Precision | Recall | F1-Score | Support (Test Set) |
| :--- | :---: | :---: | :---: | :---: |
| `1` | 0.9500 | 0.9870 | 0.9682 | 77 |
| `2` | 1.0000 | 1.0000 | 1.0000 | 62 |
| `3` | 0.9565 | 1.0000 | 0.9778 | 44 |
| `4` | 0.9811 | 0.9811 | 0.9811 | 53 |
| `5` | 0.9464 | 0.9636 | 0.9550 | 55 |
| `MA` | 0.9365 | 0.9833 | 0.9593 | 60 |
| `MB` | 0.9492 | 0.9655 | 0.9573 | 58 |
| `MK` | 0.9773 | 0.9149 | 0.9451 | 47 |
| `MP` | 1.0000 | 0.9623 | 0.9808 | 53 |
| `air mineral` | 0.9444 | 0.9808 | 0.9623 | 52 |
| `es teh` | 0.9412 | 0.9412 | 0.9412 | 51 |
| `es teler` | 0.9796 | 1.0000 | 0.9897 | 48 |
| `teh hangat` | 0.9623 | 0.9808 | 0.9714 | 52 |
| `unknown` | 0.9778 | 0.9167 | 0.9462 | 144 |
| **Macro Avg** | **0.9644** | **0.9698** | **0.9668** | **856** |
| **Accuracy** | **0.9650** | **0.9650** | **0.9650** | **856** |

---

## 3. Visualisasi Evaluasi Model Custom OCR

Grafik di bawah dihasilkan melalui inferensi satu kali (*inference-only*, tanpa training ulang) menggunakan `data-science/evaluation/generate_eval_charts.py` terhadap checkpoint `ml/app/ocr/ocr_handwriting_best.pth` (`mobilenet_v2`, `illumination_letterbox_v1`) pada `856` crop held-out test set:

### Confusion Matrix (14 Kelas)
![Custom OCR 14-Class Confusion Matrix](./ocr_confusion_matrix.png)

### Per-Class F1-Score & Ringkasan Generalisasi
![Custom OCR Per-Class F1-Score](./ocr_per_class_f1.png)

---

## 4. Kurva Loss & Akurasi per Epoch (Run Reproduksi Staging & Promotion Gate)

Untuk merekam dinamika training per epoch tanpa menurunkan performa model produksi, dijalankan **1x training terkontrol via `--staging-pth`** (12 epoch, `WeightedRandomSampler` `real_share=0.55`, `AdamW` + `CosineAnnealingLR`, `CrossEntropyLoss(label_smoothing=0.05)`) yang hasilnya tercatat di [`ocr_training_history.json`](./ocr_training_history.json).

- **Ringkasan Run Staging:**
  - `MobileNetV2 (Transfer Learning)` terpilih pada validasi (Best Val Epoch: **11/12**, `val_acc=98.75%`, `val_macro_f1=0.9887`, `val_real_acc=99.70%`), mengungguli pembanding `ResNet18` (Best Val Epoch: **12/12**, `val_acc=98.65%`, `val_macro_f1=0.9881`, `val_real_acc=98.79%`).
- **Keputusan Promotion Gate (Anti-Turun): TIDAK DIPROMOSIKAN — Model Produksi Dipertahankan**

| Metrik Evaluasi | Baseline Produksi (`ml/app/ocr/ocr_handwriting_best.pth`) | Run Reproduksi Staging (Epoch 11) | Gate Promosi | Status |
| :--- | :---: | :---: | :---: | :--- |
| **Validation Accuracy** | **98.13%** | **98.75%** | `>= 98.00%` | Lulus |
| **Real UMKM Val (`val/`, n=331)** | **99.40%** | **99.70%** | — | Naik |
| **Overall Held-Out Test Acc (n=856)** | **96.50%** | **96.03%** | `>= 96.50%` | **Tidak Terpenuhi (-0.47%)** |
| **Held-Out Macro-F1** | **0.9668** | **0.9642** | `>= 0.9650` | **Tidak Terpenuhi (-0.0026)** |
| **Real UMKM Held-Out (n=366)** | **96.99%** | **95.90%** | `>= 96.99%` | **Tidak Terpenuhi (-1.09%)** |
| **Unseen Handwriting Fonts (n=490)** | **96.12%** | **96.12%** | — | Setara |

Karena akurasi held-out test set dan subset Real UMKM pada run staging lebih rendah dari baseline produksi, checkpoint staging **tidak dipromosikan** dan **tidak menimpa** `ml/app/ocr/ocr_handwriting_best.pth`, `ocr_confusion_matrix.png`, `ocr_per_class_f1.png`, maupun `evaluation_summary.json`.

### Kurva Loss & Akurasi per Epoch (Run Reproduksi Staging)
![Custom OCR Training Curves](./ocr_training_curves.png)
