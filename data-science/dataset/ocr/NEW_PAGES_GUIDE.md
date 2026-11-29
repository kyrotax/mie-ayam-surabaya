# Panduan Menambahkan Halaman Nota Baru (`page_016`–`page_019`+) & Foto Artefak `unknown`

Panduan ini menyiapkan penambahan halaman foto nota baru ke `DATASET_TULIS` dan pemanenan ulang ke `data-science/dataset/ocr/` sebelum Tahap 2B tanpa kebocoran halaman (*page-level split*).

---

## 1. Struktur Folder & Routing Split Default

Taruh halaman baru di dalam folder `DATASET_TULIS` (misalnya `D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS/`):

```text
DATASET_TULIS/
├── page_001/ ... page_015/          # 15 halaman existing
├── page_016/                        # Default -> TRAIN
│   ├── page_016_bright.jpeg
│   ├── page_016_shadow.jpeg
│   ├── page_016_zoom_in.jpeg
│   ├── page_016_zoom_out.jpeg
│   └── page_016_label.txt
├── page_017/                        # Default -> VAL
│   ├── page_017_bright.jpeg
│   ├── page_017_shadow.jpeg
│   └── page_017_label.txt
├── page_018/                        # Default -> TRAIN
│   ├── page_018_bright.jpeg
│   ├── page_018_shadow.jpeg
│   └── page_018_label.txt
├── page_019/                        # Default -> TEST
│   ├── page_019_bright.jpeg
│   ├── page_019_shadow.jpeg
│   └── page_019_label.txt
└── unknown_raw/                     # OPSIONAL (tanpa *_label.txt)
    ├── spiral_01.jpeg               # Foto kawat spiral / coretan / catatan non-menu
    ├── coretan_02.jpeg
    └── catatan_03.jpeg
```

### Routing Split Default
- **`TRAIN_PAGES`**: `page_001`, `page_002`, `page_004`, `page_006`, `page_008`, `page_010`, `page_012`, `page_015`, **`page_016`**, **`page_018`** *(serta `page_020+` jika tidak dioverride)*
- **`VAL_PAGES`**: `page_007`, `page_011`, `page_014`, **`page_017`**
- **`TEST_PAGES`**: `page_003`, `page_005`, `page_009`, `page_013`, **`page_019`**
- Ekstensi foto yang didukung: `.jpg`, `.jpeg`, `.png`, `.heic` (hindari kata `rotate` di nama file foto yang ingin dipanen karena otomatis dilewati oleh pipeline).
- `unknown_raw/` bersifat **opsional** dan tidak memerlukan `*_label.txt`. Seluruh kandidat crop dari folder ini disimpan ke `data-science/dataset/ocr/_unknown_candidates/`.

---

## 2. Format Persis File `page_016_label.txt`

Format harus sesuai fungsi `parse_label_file()` (sama persis dengan `page_014_label.txt` dan `page_015_label.txt`):
- Setiap baris item ditulis `<qty> <nama_menu>`.
- **`qty` resmi (5 kelas):** `1`, `2`, `3`, `4`, `5`
- **`nama_menu` resmi (8 kelas):** `MA`, `MB`, `MK`, `MP`, `Air Mineral`, `Es Teh` (atau `EsTeh`), `Es Teler`, `Teh Hangat`
- Pemisah transaksi ditulis `TOTAL: <angka>` (otomatis diabaikan saat parsing label). Baris kosong antar transaksi diperbolehkan.
- **Urutan baris wajib sama persis (atas ke bawah)** dengan baris menu di kertas nota.

Contoh isi `page_016_label.txt` siap pakai:

```text
4 MA
1 Es Teler
TOTAL: 100

5 MP
2 Teh Hangat
TOTAL: 135

3 MK
3 Air Mineral
TOTAL: 105

2 MB
4 Es Teh
TOTAL: 70

1 Air Mineral
5 Teh Hangat
TOTAL: 30

3 MP
2 Es Teler
1 MA
TOTAL: 135
```

---

## 3. Tips Foto Agar Lolos Gate 1-to-1 Tanpa Terpental

Pipeline `prepare_umkm_ocr_dataset.py` menerapkan gate ketat agar tidak ada label bergeser (*zero label drift*). Ikuti checklist berikut saat memotret:

1. **Jumlah baris ideal 10–16 baris per halaman** (seperti `page_014` dengan 13 baris dan `page_015` dengan 12 baris). Halaman terlalu padat (>25 baris) lebih mudah membuat segmentasi baris menyatu atau terpecah.
2. **Posisikan kertas tegak & lurus:** hindari sudut miring ekstrem (`side_angle` ekstrem sering gagal `SKIP_LOW_STAGE0` atau `SKIP_LOW_COVERAGE`).
3. **Bingkai proporsional (60–85% area foto):** pastikan seluruh baris atas hingga bawah masuk utuh ke dalam frame. Jangan terlalu `zoom_out` sampai kertas sangat kecil di lantai/meja, dan jangan terlalu `zoom_in` sampai tepi teks terpotong.
4. **Pencahayaan merata / bayangan lembut:** variasi `bright` dan `shadow` ringan lolos dengan baik. Hindari bayangan jari/HP yang sangat gelap atau silau lampu (*glare*) yang memutus goresan tinta (filter stroke membutuhkan komponen tinta minimal ~11px).
5. **Beri jarak jelas antar elemen di baris:**
   - Sisakan spasi jelas antara angka qty di kiri dan nama menu (mis. `2  MB`, bukan menempel rapat).
   - Pisahkan kolom harga di sebelah kanan dengan jarak lebar atau kurung kurawal `}` agar `_clean_row_tokens()` membuang kolom harga dengan bersih ke `_unknown_candidates/`.
6. **Jarak aman dari kawat spiral / coretan:** sisakan 1–2 baris kosong di bawah ring kawat spiral sebelum baris pesanan pertama agar spiral tidak menempel ke tulisan. Jika ingin menyumbang foto kawat spiral/coretan sebagai data `unknown`, taruh di `unknown_raw/`.
7. **Target lolos 1-to-1:** jalankan `--validate-only` setelah memotret. Jika kolom `clean` sama persis dengan `GT` (`1-to-1 OK`), pipeline hanya mensyaratkan akurasi Stage-0 `>= 65%` untuk memanen seluruh baris secara penuh.

---

## 4. Perintah 1-Baris (Validasi & Panen Ulang)

Jalankan dari root repository:

**1) Validasi cepat & read-only sebelum panen** (cek kelengkapan foto/label, typo 13 kelas, dan bandingkan `GT` vs deteksi `preprocess.py` untuk `page_016+`):

```powershell
C:\Users\pc\AppData\Local\Python\pythoncore-3.12-64\python.exe data-science/dataset/ocr/prepare_umkm_ocr_dataset.py --raw-dir D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS --validate-only
```

**2) Dry-run panen (opsional, audit Stage-0 + DP tanpa menimpa folder `train/val/test`):**

```powershell
C:\Users\pc\AppData\Local\Python\pythoncore-3.12-64\python.exe data-science/dataset/ocr/prepare_umkm_ocr_dataset.py --raw-dir D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS --dry-run
```

**3) Panen penuh ulang `train/` + `val/` + `test/` + `_unknown_candidates/`:**

```powershell
C:\Users\pc\AppData\Local\Python\pythoncore-3.12-64\python.exe data-science/dataset/ocr/prepare_umkm_ocr_dataset.py --raw-dir D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS
```

**4) Contoh jika nanti menambah `page_020+` dengan override split & folder `unknown_raw` terpisah:**

```powershell
C:\Users\pc\AppData\Local\Python\pythoncore-3.12-64\python.exe data-science/dataset/ocr/prepare_umkm_ocr_dataset.py --raw-dir D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS --val-pages page_007,page_011,page_014,page_017,page_020 --test-pages page_003,page_005,page_009,page_013,page_019,page_021 --unknown-raw-dir D:/mie-ayam-surabaya/data-science/dataset/raw/DATASET_TULIS/unknown_raw
```
