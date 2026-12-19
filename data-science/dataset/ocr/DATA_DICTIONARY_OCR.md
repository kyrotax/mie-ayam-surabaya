# Data Dictionary: Custom OCR Handwriting Dataset (14 Kelas Produksi)

## 1. Ringkasan & Sumber Data
- **Direktori:** `data-science/dataset/ocr/` (`train/`, `val/`, `test/`)
- **Tujuan:** Pelatihan dan evaluasi model Custom OCR lokal berbasis **MobileNetV2 (14 kelas)** untuk membaca kuantitas dan nama/singkatan menu pada kolom kiri foto nota tulisan tangan UMKM **Mie Ayam Surabaya**.
- **Skrip Pembentuk Dataset:** [`data-science/dataset/ocr/prepare_umkm_ocr_dataset.py`](prepare_umkm_ocr_dataset.py) (lihat juga [`NEW_PAGES_GUIDE.md`](NEW_PAGES_GUIDE.md)).
- **Komposisi Sumber Data Final (Bukan IAM-line / CORD-v2):**
  1. **Data Primer UMKM (`DATASET_TULIS`, 19 halaman nota tulisan tangan asli + `unknown_raw`)**: total **`1.658` crop real** (`961` pada `train/`, `331` pada `val/`, `366` pada `test/`) yang dipisahkan secara ketat di level halaman (*page-level split*) dan lembar fisik (*sheet-level split*) untuk mencegah *data leakage*:
     - `TRAIN_PAGES`: `page_001`, `page_002`, `page_004`, `page_006`, `page_008`, `page_010`, `page_012`, `page_015`, `page_016`, `page_018` + `unknown_01/02`.
     - `VAL_PAGES`: `page_007`, `page_011`, `page_014`, `page_017` + `unknown_05`.
     - `TEST_PAGES`: `page_003`, `page_005`, `page_009`, `page_013`, `page_019` + `unknown_03/04`.
  2. **Dataset Publik MNIST (`torchvision.datasets.MNIST`, khusus digit `1`–`5`)**: **`600` crop** pada `train/` untuk memperkaya variasi tulisan tangan angka kuantitas.
  3. **Data Sintetis Tulisan Tangan (`prepare_umkm_ocr_dataset.py`)**:
     - **`3.609` crop sintetis** pada `train/` menggunakan 12 font latih (`TRAIN_FONTS`: Inkfree, Segoe Print/Bold, Segoe Script/Bold, MV Boli, Comic Sans/Bold, Pristina, Mistral, Calibri, Arial) + distorsi elastis tulisan tangan, garis buku tulis, variasi tinta pulpen, dan normalisasi `illumination_letterbox_v1` (`128x64`).
     - **`490` crop *unseen handwriting fonts*** pada `test/` menggunakan 4 font uji yang sepenuhnya terpisah (`UNSEEN_TEST_FONTS`: Bradley Hand ITC, Kristen ITC, Gabriola, Times New Roman) untuk mengukur generalisasi terhadap gaya tulisan tangan baru.
- **Perbedaan dengan Eksperimen Awal EasyOCR:** Dataset publik **IAM-line** (`Teklia/IAM-line`) dan **CORD-v2** (`naver-clova-ix/cord-v2`) hanya digunakan pada notebook eksperimen awal EasyOCR ([`data-science/notebooks/eda_and_ocr_experiment.ipynb`](../../notebooks/eda_and_ocr_experiment.ipynb)) untuk mengukur keterbatasan OCR siap pakai dan **tidak** digunakan dalam pelatihan model Custom OCR produksi ini.
- **Catatan Versi Prototipe Sebelumnya:** Skrip [`generate_handwriting_dataset.py`](generate_handwriting_dataset.py) sebelumnya menghasilkan prototipe sintetis 16 kelas (`MAP`, `MAB`, `MAK`, `BKS`, `PGR`, `TUNAI`, `QRIS`, 800 gambar) sebelum penyelarasan dengan katalog aktual 8 menu resmi UMKM dan skema 14 kelas produksi pada `prepare_umkm_ocr_dataset.py`.

---

## 2. Pembagian Data Aktual di Disk (`data-science/dataset/ocr/`)

| Split | Total Crop | Crop Real UMKM | Crop Font Sintetis / Unseen | Crop MNIST (`1`–`5`) | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`train/`** | **`5.170`** | `961` | `3.609` (`synth__*`) | `600` (`mnist__*`) | Saat training (`train_custom_ocr.py`), 15% subset `synth`/`mnist` dipisahkan ke validasi internal sehingga train subset menggunakan `961` real + `3.577` sintetis/MNIST dengan `WeightedRandomSampler(real_share=0.55)`. |
| **`val/`** | **`331`** | `331` | `0` *(+ `632` split internal saat training)* | `0` | 100% halaman real terpisah (`page_007`, `011`, `014`, `017`, `unknown_05`) untuk seleksi epoch & arsitektur terbaik. |
| **`test/`** | **`856`** | `366` | `490` (`unseen__*`) | `0` | Disentuh tepat sekali untuk evaluasi akhir (`Real UMKM 96.99%`, `Unseen Fonts 96.12%`, `Overall 96.50%`). |

---

## 3. Daftar 14 Kelas Target Produksi (`ml/app/ocr/ocr_classes.json`)

| ID | Label Target | Kategori | Arti / Deskripsi Entitas |
| :---: | :--- | :--- | :--- |
| 0 | `1` | Angka Kuantitas | Jumlah 1 porsi |
| 1 | `2` | Angka Kuantitas | Jumlah 2 porsi |
| 2 | `3` | Angka Kuantitas | Jumlah 3 porsi |
| 3 | `4` | Angka Kuantitas | Jumlah 4 porsi |
| 4 | `5` | Angka Kuantitas | Jumlah 5 porsi |
| 5 | `MA` | Singkatan Menu | Mie Ayam Original |
| 6 | `MB` | Singkatan Menu | Mie Ayam Bakso |
| 7 | `MK` | Singkatan Menu | Mie Ayam Komplit |
| 8 | `MP` | Singkatan Menu | Mie Ayam Pangsit |
| 9 | `air mineral` | Nama Menu Minuman | Air Mineral |
| 10 | `es teh` | Nama Menu Minuman | Es Teh |
| 11 | `es teler` | Nama Menu Minuman | Es Teler |
| 12 | `teh hangat` | Nama Menu Minuman | Teh Hangat |
| 13 | `unknown` | Penolakan / Noise | Coretan, kawat spiral buku, kotak centang, catatan non-menu (seperti *pedas*, *bungkus*, *kuah pisah*), dan angka harga kolom kanan agar tidak dipaksa cocok ke menu resmi. |

---

## 4. Keterbatasan Dataset (Data Limitations)
1. Cakupan kelas bersifat tertutup (*closed-set* 14 kelas): kuantitas di atas `5` atau menu baru di luar 8 menu resmi belum dapat diprediksi langsung oleh classifier CNN sebelum ekspansi kelas dan pelatihan ulang; item tersebut ditangani melalui review kasir, fallback Gemini, atau input manual.
2. Data primer UMKM berasal dari 19 halaman nota tulisan tangan dengan jumlah variasi penulis terbatas, sehingga foto dengan kemiringan ekstrem, bayangan pekat, atau goresan tinta sangat pudar tetap memerlukan pratinjau dan koreksi *human-in-the-loop* di halaman Review serta dapat dikurasi melalui `ml/data/feedback_staging/` (`/admin/kurasi-ocr`).

---

## 5. Cara Penggunaan oleh Tim ML & Evaluasi
1. **Validasi halaman nota baru sebelum panen:**
   ```bash
   python data-science/dataset/ocr/prepare_umkm_ocr_dataset.py --raw-dir data-science/dataset/raw/DATASET_TULIS --validate-only
   ```
2. **Evaluasi & pelatihan perbandingan arsitektur (MobileNetV2 vs ResNet18):**
   ```bash
   python data-science/evaluation/train_custom_ocr.py
   ```
   Menghasilkan checkpoint di `data-science/models/ocr_handwriting_best.pth` & `ml/app/ocr/ocr_handwriting_best.pth` serta laporan evaluasi di [`data-science/evaluation/reports/ocr_evaluation_report.md`](../../evaluation/reports/ocr_evaluation_report.md).
