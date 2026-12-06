# Mie Ayam System

Monorepo arsitektur sistem Mie Ayam Surabaya.

## Struktur Direktori
- `docs/`: Dokumentasi API contract, ERD, dan Flow sistem.
- `web/`: Next.js frontend (Company Profile & Dashboard Admin Fase 2).
- `ml/`: FastAPI ML service terpadu untuk Custom OCR, Menu Matcher, Active Learning (`app/ocr/`, `app/pipeline/`), dan Chatbot Intent Classification 5 kelas dengan normalisasi dialek Suroboyoan (`app/classifier/`, `app/api/`, `scripts/`, `tests/`).
- `data-science/`: Dataset, notebooks, evaluasi model, dan analitik.

---

## Cara Menjalankan Secara Lokal

### 1. Prasyarat
- **Python 3.12+** dan `pip` (untuk backend ML FastAPI & pipeline OCR/Active Learning)
- **Node.js 18+ / 20+** dan `npm` (untuk frontend Web Next.js & Prisma SQLite)
- **Git**

### 2. Setup Environment & Database (Sekali di Awal)

#### A. Install Dependencies Backend ML (`ml/`)
Disarankan menggunakan virtual environment (`.venv`) di root repo atau di dalam `ml/`:

**Windows (PowerShell):**
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r ml/requirements.txt
```

**Linux / macOS:**
```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r ml/requirements.txt
```

#### B. Konfigurasi `ml/.env`
Salin `ml/.env.example` menjadi `ml/.env`:

```powershell
# Windows (PowerShell)
Copy-Item ml/.env.example ml/.env
```
```bash
# Linux / macOS
cp ml/.env.example ml/.env
```

Isi bawaan `ml/.env.example`:
```env
ML_API_KEY=your_ml_service_secret_key
REQUIRE_API_KEY=false
AIR_MINERAL_PRICE=5000
SYNC_CATALOG_FROM_PRISMA=false
PORT=8000
```
- Jika `REQUIRE_API_KEY=false` dan `ML_API_KEY` masih berupa placeholder (`your_ml_service_secret_key`), endpoint ML dapat diakses lokal tanpa header `X-API-Key`.
- Jika `REQUIRE_API_KEY=true` (atau `ML_API_KEY` diubah ke kunci rahasia asli), nilai `ML_API_KEY` di `ml/.env` **harus sama persis** dengan `ML_API_KEY` di `web/.env`.
- **Opsional — Gemini Confidence Fallback** (sudah tercantum di `ml/.env.example`): isi `GEMINI_API_KEY` bila ingin mengaktifkan fallback otomatis untuk nota dengan confidence rendah (`ENABLE_GEMINI_FALLBACK=true`, default `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_CONFIDENCE_THRESHOLD=0.80`, `GEMINI_DAILY_MAX_CALLS=20`, `GEMINI_TIMEOUT_SECONDS=15.0`). Jika `GEMINI_API_KEY` dikosongkan, service tetap berjalan 100% lokal dengan Custom OCR.

#### C. Install Dependencies & Konfigurasi `web/.env`
```bash
cd web
npm install
```

Salin `web/.env.example` menjadi `web/.env`:
```powershell
# Windows (PowerShell, dari folder web/)
Copy-Item .env.example .env
```
```bash
# Linux / macOS (dari folder web/)
cp .env.example .env
```

Pastikan variabel penting berikut tersedia di `web/.env`:
```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
DATABASE_URL="file:./dev.db"
NEXT_PUBLIC_DUMMY_MODE=true
ML_SERVICE_URL=http://127.0.0.1:8000
ML_API_KEY=your_ml_service_secret_key
```

#### D. Setup & Seed Database Prisma SQLite (`web/`)
Jalankan dari folder `web/`:
```bash
npx prisma generate
npx prisma db push
node prisma/seed.js
```
> [!NOTE]
> **Catatan Windows:** Jika muncul error `EPERM` pada `query_engine-windows.dll.node` saat menjalankan `npx prisma generate`, hentikan terlebih dahulu dev server Next.js (`npm run dev`) atau proses Node.js yang sedang berjalan, lalu jalankan ulang perintah di atas.

---

### 3. Menjalankan 2 Server Secara Bersamaan (2 Terminal)

Buka **2 terminal terpisah** (aktifkan `.venv` pada Terminal 1 jika memakai virtual environment):

**Terminal 1 — Backend ML FastAPI (Port `8000`):**
```bash
cd ml
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
*(Di Windows jika `uvicorn` tidak langsung dikenali di PATH atau memakai Python Launcher: `py -3.12 -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`.)*

Verifikasi service ML aktif dengan membuka `http://127.0.0.1:8000/health` di browser atau terminal:
```bash
curl http://127.0.0.1:8000/health
```

**Terminal 2 — Frontend Web Next.js (Port `3000`):**
```bash
cd web
npm run dev
```
Akses aplikasi melalui browser:
- Company Profile: `http://localhost:3000`
- Dashboard Admin: `http://localhost:3000/admin`

---

### 4. Halaman & Alur Uji Utama + Tahap 4 (Active Learning)

1. **Scan & Ekstraksi Nota Kasir (`/admin/pesanan/baru`)**
   - Masuk melalui `/admin/login` (gunakan kredensial demo di bawah).
   - Buka `/admin/pesanan/baru`, unggah atau ambil foto nota tulisan tangan.
   - Periksa dan koreksi hasil ekstraksi di halaman Review, lalu **Simpan Pesanan**.
   - Koreksi kasir otomatis disimpan ke ruang karantina lokal `ml/data/feedback_staging/`.

2. **Kurasi Sampel OCR di UI (`/admin/kurasi-ocr`)**
   - Buka `/admin/kurasi-ocr` untuk meninjau *preview crop* koreksi dari kasir.
   - Pilih **Approve** (dapat disertai koreksi label ke salah satu dari 14 kelas resmi) atau **Reject** jika crop buram/terpotong.
   - Target kuota minimal sebelum retrain adalah **`>= 50` sampel `approved`**.

3. **CLI Kurasi & Retrain Ber-Gate (Tahap 4)**
   Jalankan dari folder `ml/` (gunakan `py -3.12` jika tidak memakai `.venv` aktif):
   ```bash
   cd ml

   # Lihat ringkasan kuota & status feedback_staging
   python scripts/curate_feedback_staging.py stats

   # Lihat daftar sampel pending
   python scripts/curate_feedback_staging.py list --status pending

   # Approve / reject sampel tertentu via CLI (opsional)
   python scripts/curate_feedback_staging.py approve <sample_id>
   python scripts/curate_feedback_staging.py reject <sample_id> --reason crop_terpotong

   # Cek kuota & rencana group-split tanpa training (dry-run)
   python scripts/retrain_from_feedback.py --dry-run

   # Jalankan retrain berkala dengan Zero-Regression Gate (setelah kuota >= 50 terpenuhi)
   python scripts/retrain_from_feedback.py
   ```

---

### 5. Verifikasi & Testing

**Backend ML (dari root repo):**
```bash
pytest ml/tests/ -v
```

**Frontend Web (dari folder `web/`):**
```bash
cd web
npx tsc --noEmit
npm run build
```

---

## Deployment (Modal + Vercel)

Panduan lengkap konfigurasi serverless Modal, container Docker CPU-only, dan integrasi produksi tersedia di [`ml/README.md`](ml/README.md).

> [!NOTE]
> **Rekomendasi Deploy Gratis (`Modal.com`):** Karena Hugging Face Spaces kini mewajibkan paket PRO untuk Docker/Gradio dan sign-up Leapcell sedang bermasalah, jalur deploy gratis yang direkomendasikan untuk backend ML (`ml/`) adalah **Modal (`https://modal.com`)** menggunakan free tier **$0 / $1 kredit starter per bulan tanpa kartu kredit** melalui [`ml/modal_app.py`](ml/modal_app.py). `ml/Dockerfile` tetap dipertahankan untuk opsi container/PaaS berbayar (seperti **Railway**, **Koyeb**, atau **VPS** dengan `Root Directory = ml`).

- **Backend ML (`ml/`) di Modal (Serverless, Gratis $0 / $1 kredit starter)**:
  1. Di Modal web (**Secrets -> Create new secret -> Custom**), buat secret bernama **`mie-ayam-ml-secrets`** dengan isi: `ML_API_KEY`, `REQUIRE_API_KEY=true`, `GEMINI_API_KEY`, `ENABLE_GEMINI_FALLBACK=true`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_CONFIDENCE_THRESHOLD=0.80`, `GEMINI_DAILY_MAX_CALLS=20`, `GEMINI_TIMEOUT_SECONDS=30.0`, `FEEDBACK_STAGING_DIR=/data/feedback_staging`.
  2. Jalankan dari folder `ml/`:
     ```bash
     cd ml
     pip install modal
     python -m modal setup
     python -m modal deploy modal_app.py
     ```
  3. Ambil URL `https://...modal.run` hasil deploy dan verifikasi endpoint `/health`.
- **Frontend Web (`web/`) di Vercel**:
  - Sambungkan repo GitHub monorepo ini di Vercel dan set **`Root Directory = web`**.
  - Tambahkan Environment Variables di Vercel: `ML_SERVICE_URL` (URL `https://...modal.run` tanpa `/` di akhir), `ML_API_KEY` (sama persis dengan Secret di Modal), `GROQ_API_KEY`, `CHATBOT_CATALOG_URL`, `WHATSAPP_API_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL`, dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, lalu **Redeploy** Vercel.
  - Tanpa file SQLite lokal, endpoint `/api/menu` dan `/api/orders/extract` di Vercel otomatis fallback ke katalog bawaan (`INITIAL_MENU`) dan `clientCatalog`.

---

## Dashboard Admin (Fase 2: Frontend Dummy)

Dashboard Admin dirancang mobile-first untuk memvalidasi alur operasional dan interaksi pengguna (Owner & Kasir) sebelum disambungkan penuh ke backend produksi.

### 1. Akses Cepat Dashboard
Pastikan server Web Next.js (dan ML FastAPI bila menguji ekstraksi/kurasi OCR) sudah berjalan sesuai bagian **Cara Menjalankan Secara Lokal** di atas, lalu buka `http://localhost:3000/admin`. Tidak ada tautan publik dari situs company profile menuju dashboard ini.

### 2. Akun Demo & Akses
Kredensial akun demo berikut tersimpan secara lokal di `lib/admin/mock/users.ts`:

| Peran | Email | Kata Sandi | Keterangan |
|---|---|---|---|
| **Owner** | `owner@mieayam.test` | `Owner123!` | Akses penuh: Toko, Konten, Menu, Chatbot, Pesanan, Laporan, Kelola Akun |
| **Admin (Kasir)** | `admin@mieayam.test` | `Admin123!` | Akses operasional: Status Toko, Menu (tanpa hapus), Pesanan AI, Laporan |
| **Nonaktif** | `admin2@mieayam.test` | `Admin123!` | Akun uji untuk memicu validasi "Akun dinonaktifkan" |

Pada halaman `/admin/login`, tersedia tombol **"Akun Demo Cepat"** untuk pengisian formulir instan (selama `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS=true`).

### 3. Catatan Keamanan (Penting - Sesuai Spesifikasi Bagian 3.5)
> [!IMPORTANT]
> Autentikasi dan sesi dashboard pada Fase 2 ini adalah **simulasi murni (dummy)**. Kata sandi tersimpan langsung di kode sumber dummy dan cookie sesi (`mm_session`) hanya di-encode dalam format base64url tanpa tanda tangan kriptografi (signature).
> 
> **JANGAN PERNAH MENGGUNAKAN UNTUK DATA SUNGGUHAN ATAU LINGKUNGAN PRODUKSI.**
> Di fase backend (Fase 3), seluruh lapisan dummy ini diisolasi di `lib/admin/auth/` dan `lib/admin/services/auth-service.ts` agar mudah diganti dengan:
> - Otentikasi JWT httpOnly sungguhan dari Core API
> - Enkripsi hash kata sandi (Argon2 / bcrypt)
> - Rate limiting server-side & proteksi CSRF
> - Optional 2FA

Jika aplikasi di-deploy untuk demo publik, pastikan variabel berikut diset:
```env
NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS=false
```

### 4. Cara Menguji Simulasi AI Ekstraksi Catatan
- **Alur Sukses & Review**: Ambil foto atau unggah gambar apa pun di `/admin/pesanan/baru`. AI akan memproses secara bertahap dan memunculkan hasil ekstraksi dengan tingkat keyakinan (confidence) dan pemetaan menu otomatis.
- **Memicu Job Gagal**: Unggah berkas gambar dengan nama yang memuat kata `gagal` (contoh: `catatan-gagal.jpg` atau `gagal_foto.png`). Sistem akan menyimulasikan kegagalan OCR (karena buram/kontras rendah) dan menampilkan `ErrorState` beserta opsi "Foto Ulang" dan "Input Manual".

---

## Evaluasi Model Forecasting & Recommendation Engine

Modul forecasting (`data-science/analytics/forecasting_engine.py`) berjalan secara internal di balik layar menggunakan artefak `data-science/models/forecast_model_best.joblib` untuk menyuplai proyeksi permintaan harian ke `recommendation_engine.py`, yang menghasilkan insight bisnis mingguan terstruktur ke pop-up rekomendasi di Dashboard Admin.

### Perbandingan Model Forecasting (Out-of-Sample 7 Hari Terakhir)
Sumber lengkap: `data-science/evaluation/reports/forecasting_evaluation_report.md` (Temporal Holdout Split, bebas *data leakage*).

| Nama Model / Konfigurasi | Tipe | MAE (Porsi) | RMSE (Porsi) | MAPE (%) | Keterangan |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Ridge Regression** | Machine Learning Regressor | **5.43** | **7.69** | **33.08%** | Model ML Terpilih (MAE Terendah) |
| Baseline (7-Day Moving Average) | Statistical Baseline | 6.71 | 8.71 | 54.38% | Acuan dasar rata-rata 7 hari sebelumnya |
| Random Forest Regressor | Machine Learning Regressor | 6.86 | 9.13 | 68.05% | Kandidat model berbasis fitur lag & kalender |
| Gradient Boosting Regressor | Machine Learning Regressor | 7.29 | 10.26 | 83.35% | Kandidat model berbasis fitur lag & kalender |

### Cara Menjalankan Recommendation Engine
1. **Via Endpoint FastAPI (`ml/`)**:
   - Pastikan dependensi terpasang (`pip install -r ml/requirements.txt`, termasuk `pandas`, `scikit-learn`, `joblib`).
   - Jalankan FastAPI service (`uvicorn app.main:app --port 8000` dari folder `ml/`), lalu kirim `POST /api/v1/ai/recommendations` (atau buka Dashboard Admin `/admin` yang memanggil proxy `/api/recommendations`).
2. **Evaluasi Skenario Rule Engine Secara Mandiri**:
   ```bash
   python data-science/evaluation/evaluate_recommendation.py
   ```
