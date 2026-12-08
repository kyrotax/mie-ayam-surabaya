# Mie Ayam System

Monorepo sistem operasional & layanan pelanggan **Mie Ayam Surabaya**, mencakup company profile publik, dashboard admin/kasir berbasis Supabase Auth & RBAC, layanan ML FastAPI (Custom OCR 3-Stage Hybrid, Chatbot Intent 5-Kelas, & Forecasting/Recommendation Engine), serta pipeline evaluasi Data Science.

## Struktur Direktori & Kapabilitas Utama

- `docs/`: Dokumentasi API contract ([`docs/api-contract/openapi.yaml`](docs/api-contract/openapi.yaml)), ERD ([`docs/erd.md`](docs/erd.md)), dan alur sistem ([`docs/flows.md`](docs/flows.md)).
- `web/`: Aplikasi Next.js (Company Profile, `ChatWidget`, webhook WhatsApp, dan Dashboard Admin terintegrasi Supabase Auth/RBAC & Database).
- `ml/`: FastAPI ML service terpadu untuk:
  - **Custom OCR 3-Stage Hybrid** (`app/ocr/`, `app/pipeline/`):
    - *Stage 1*: Custom OCR lokal berbasis OpenCV + PyTorch **MobileNetV2** (14 kelas: `1`–`5`, `MA`, `MB`, `MK`, `MP`, `air mineral`, `es teh`, `es teler`, `teh hangat`, `unknown`) dengan *batch inference* (`_OCR_BATCH_SIZE=64`), deduplikasi *forward pass* per *crop*, `TORCH_NUM_THREADS=1` agar ringan di 1-vCPU tanpa retrain, serta `run_in_threadpool` agar server tetap responsif.
    - *Stage 2*: Normalisasi & pencocokan menu katalog resmi (`app/matching/`).
    - *Stage 3 (Opsional)*: **Gemini Confidence Fallback** (`gemini-3.5-flash-lite`) dengan batas kuota harian (`GEMINI_DAILY_MAX_CALLS=20`), *hash cache*, dan ambang batas keyakinan (`GEMINI_CONFIDENCE_THRESHOLD=0.80`).
  - **Active Learning (`feedback_staging`)**: Kurasi koreksi kasir dari UI Review untuk retrain berkala ber-*gate*.
  - **Chatbot Intent Classifier (5 Kelas)** (`app/classifier/`): Normalisasi dialek Suroboyoan/slang (`normalize.py`) + TF-IDF Word+Char & Calibrated Linear SVM (`intent_model_best.joblib`) untuk 5 kelas (`tanya_produk`, `pemesanan`, `operasional`, `keluhan`, `oot`).
  - **Recommendation & Forecasting Service** (`app/pipeline/recommendation_service.py`): Endpoint `/api/v1/ai/recommendations` yang menghubungkan `data-science/analytics/` dan `data-science/models/forecast_model_best.joblib`.
- `data-science/`: Dataset, skrip pelatihan & evaluasi (`evaluation/`), laporan metrik (`evaluation/reports/`), modul analitik (`analytics/`), dan artefak model (`models/`).

### Ringkasan Alur Fitur Utama

- **Alur Catat Pesanan (`/admin/pesanan/baru` -> `/admin/pesanan/[id]/review`)**:
  - Foto nota dikirim ke layanan OCR (`/api/orders/extract` -> `/api/v1/ai/ocr-recap`) tanpa disimpan ke Supabase Storage (`photo_url=null` di tabel `orders`).
  - Preview foto terkompresi tetap disimpan sementara secara lokal di browser (`localStorage`) untuk ditampilkan pada halaman Review selama proses pengecekan & koreksi kasir.
- **Chatbot Web (`ChatWidget`) & WhatsApp (`web/lib/whatsapp/index.ts`)**:
  - Arsitektur hybrid: klasifikasi 5-kelas intent di layanan ML FastAPI (dengan normalisasi dialek Suroboyoan/slang) dipadukan dengan **Soft Conversational Pivot** via **Groq** (`GROQ_MODEL`, dengan fallback ke Gemini / template DB) di sisi `web/`.
  - `ChatWidget` (`web/components/public/ChatWidget.tsx`) memiliki **memori sesi sementara (*ephemeral*)** hingga **8 pesan terakhir** dalam state sesi aktif (otomatis hilang saat halaman di-refresh atau tab/browser ditutup).
  - Deteksi status buka/tutup warung otomatis berbasis zona waktu **WIB** (`computeIsOpenNow`) yang membaca `store_status` Supabase dan jadwal operasional.
- **Forecasting & Recommendation Engine**:
  - Proyeksi permintaan harian memakai model **Ridge Regression** (`MAE 5.43`, `RMSE 7.69`, `MAPE 33.08%`) untuk menyuplai insight bisnis mingguan di Dashboard Admin.

---

## Cara Menjalankan Secara Lokal

### 1. Prasyarat
- **Python 3.12+** dan `pip` (untuk backend ML FastAPI & pipeline OCR/Active Learning)
- **Node.js 18+ / 20+** dan `npm` (untuk frontend Web Next.js & Prisma SQLite dev)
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

Contoh isi `ml/.env` (gunakan placeholder aman saat belum diisi):
```env
ML_API_KEY=your_ml_service_secret_key
REQUIRE_API_KEY=false
AIR_MINERAL_PRICE=5000
SYNC_CATALOG_FROM_PRISMA=false
PORT=8000
TORCH_NUM_THREADS=1
GEMINI_API_KEY=
ENABLE_GEMINI_FALLBACK=true
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_CONFIDENCE_THRESHOLD=0.80
GEMINI_DAILY_MAX_CALLS=20
GEMINI_TIMEOUT_SECONDS=15.0
```
- Jika `REQUIRE_API_KEY=false` dan `ML_API_KEY` masih berupa placeholder (`your_ml_service_secret_key`), endpoint ML dapat diakses lokal tanpa header `X-API-Key`.
- Jika `REQUIRE_API_KEY=true` (atau `ML_API_KEY` diubah ke kunci rahasia asli), nilai `ML_API_KEY` di `ml/.env` **harus sama persis** dengan `ML_API_KEY` di `web/.env`.
- `TORCH_NUM_THREADS=1` menjaga konsumsi CPU tetap hemat saat inferensi PyTorch.
- **Opsional — Gemini Confidence Fallback**: isi `GEMINI_API_KEY` bila ingin mengaktifkan fallback otomatis untuk nota dengan confidence rendah (`ENABLE_GEMINI_FALLBACK=true`, default `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_CONFIDENCE_THRESHOLD=0.80`, `GEMINI_DAILY_MAX_CALLS=20`, `GEMINI_TIMEOUT_SECONDS=15.0`). Jika `GEMINI_API_KEY` dikosongkan, service tetap berjalan 100% lokal dengan Custom OCR.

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
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
NEXT_PUBLIC_APP_URL=http://localhost:3000
DATABASE_URL="file:./dev.db"
NEXT_PUBLIC_DUMMY_MODE=true
NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS=true
ML_SERVICE_URL=http://127.0.0.1:8000
ML_API_KEY=your_ml_service_secret_key
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
GEMINI_API_KEY=
GEMINI_MODEL=gemini-4-hydrogen
CHATBOT_CATALOG_URL=
WHATSAPP_API_TOKEN=your_whatsapp_token
```

#### D. Setup & Seed Database Prisma SQLite (`web/`, untuk Dev/Fallback Lokal)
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
- Company Profile & `ChatWidget`: `http://localhost:3000`
- Dashboard Admin: `http://localhost:3000/admin`

---

### 4. Halaman & Alur Uji Utama + Tahap 4 (Active Learning)

1. **Scan & Ekstraksi Nota Kasir (`/admin/pesanan/baru`)**
   - Masuk melalui `/admin/login`.
   - Buka `/admin/pesanan/baru`, unggah atau ambil foto nota tulisan tangan.
   - Foto dikirim ke `/api/orders/extract` -> `/api/v1/ai/ocr-recap`, tanpa diunggah ke Supabase Storage (`photo_url=null`), sementara preview foto lokal ditampilkan sementara di halaman Review.
   - Periksa dan koreksi hasil ekstraksi di `/admin/pesanan/[id]/review`, lalu **Simpan Pesanan**.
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

## Deployment Produksi (RyHarPanel + Vercel + Supabase)

Panduan lengkap konfigurasi runtime ML (`ml/`), opsi serverless Modal, dan Docker tersedia di [`ml/README.md`](ml/README.md).

### Arsitektur 3 Komponen Produksi

1. **Frontend Web (`web/` di Vercel)**:
   - Terdeploy di `https://mie-ayam-surabaya.vercel.app` dengan **`Root Directory = web`**.
   - Menangani Company Profile, `ChatWidget` (memori sesi *ephemeral* 8 pesan + Soft Conversational Pivot via Groq), webhook WhatsApp, Dashboard Admin, serta proxy API ke layanan ML (`/api/orders/extract`, `/api/chat`, `/api/recommendations`, `/api/feedback-staging`).
2. **Database & Auth/RBAC (Supabase)**:
   - Menyimpan data operasional pada tabel `menu_items`, `orders` (`photo_url=null` untuk nota OCR baru), `store_status`, dan `user_profiles` (RBAC Owner & Admin melalui skrip [`web/supabase-auth-rbac.sql`](web/supabase-auth-rbac.sql)).
3. **ML Service (`ml/` di RyHarPanel — Container Pterodactyl Python 3.12 CPU-only)**:
   - Menjalankan FastAPI (`uvicorn app.main:app`) secara persisten untuk OCR 3-Stage Hybrid, Chatbot Intent Classifier 5 kelas, Active Learning `feedback_staging`, dan Recommendation Engine.

### A. Setup & Update ML Service di RyHarPanel (Tanpa `git`)

Container Python di RyHarPanel umumnya tidak menyediakan `git` dan memiliki batas `/tmp` kecil, sehingga kode diambil menggunakan `curl` + `tar` dan direktori temporer diarahkan ke `/home/container/.tmp`.

1. **Siapkan direktori kerja & unduh source terbaru dari branch `main`:**
   ```bash
   cd /home/container
   mkdir -p /home/container/.tmp
   export TMPDIR=/home/container/.tmp

   curl -L https://github.com/kyrotax/mie-ayam-surabaya/archive/refs/heads/main.tar.gz -o /home/container/.tmp/repo.tar.gz
   tar -xzf /home/container/.tmp/repo.tar.gz --strip-components=1 -C /home/container \
     mie-ayam-surabaya-main/ml \
     mie-ayam-surabaya-main/data-science/dataset/chat \
     mie-ayam-surabaya-main/data-science/analytics \
     mie-ayam-surabaya-main/data-science/models
   rm -f /home/container/.tmp/repo.tar.gz
   ```
   *(Folder `data-science/analytics` dan `data-science/models` wajib ikut diekstrak agar endpoint `/api/v1/ai/recommendations` dapat memuat `forecasting_engine.py`, `recommendation_engine.py`, dan `forecast_model_best.joblib`.)*

2. **Install dependencies Python (CPU-only + `requirements.txt` + `pandas`):**
   ```bash
   cd /home/container
   python3 -m pip install --no-cache-dir --upgrade pip
   python3 -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
     "torch>=2.2.0" "torchvision>=0.17.0"
   grep -vE '^(torch|torchvision)([<>=!~[:space:]]|$)' ml/requirements.txt > /home/container/.tmp/req-no-torch.txt
   python3 -m pip install --no-cache-dir -r /home/container/.tmp/req-no-torch.txt pandas
   rm -f /home/container/.tmp/req-no-torch.txt
   ```

3. **Konfigurasi `ml/.env` di `/home/container/ml/.env`:**
   ```env
   ML_API_KEY=<ML_API_KEY>
   REQUIRE_API_KEY=true
   AIR_MINERAL_PRICE=5000
   SYNC_CATALOG_FROM_PRISMA=false
   PORT=<PORT>
   TORCH_NUM_THREADS=1
   FEEDBACK_STAGING_DIR=/home/container/ml/data/feedback_staging
   GEMINI_API_KEY=<GEMINI_API_KEY>
   ENABLE_GEMINI_FALLBACK=true
   GEMINI_MODEL=gemini-3.5-flash-lite
   GEMINI_CONFIDENCE_THRESHOLD=0.80
   GEMINI_DAILY_MAX_CALLS=20
   GEMINI_TIMEOUT_SECONDS=15.0
   ```

4. **Buat `start.sh` di `/home/container/start.sh` untuk membatasi thread CPU:**
   ```bash
   #!/usr/bin/env bash
   set -e
   export TMPDIR=/home/container/.tmp
   export OMP_NUM_THREADS=1
   export MKL_NUM_THREADS=1
   export OPENBLAS_NUM_THREADS=1
   export TORCH_NUM_THREADS=1

   cd /home/container/ml
   exec python3 -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --workers 1
   ```
   Beri izin eksekusi (`chmod +x /home/container/start.sh`) lalu verifikasi kesehatan service:
   ```bash
   curl http://<RYHARPANEL_HOST>:<PORT>/health
   ```

### B. Environment Variables di Vercel (`Root Directory = web`)

Di **Vercel Project Settings -> Environment Variables**, atur variabel berikut lalu lakukan **Redeploy**:

| Variabel | Nilai / Keterangan |
|---|---|
| `ML_SERVICE_URL` | `http://<RYHARPANEL_HOST>:<PORT>` *(tanpa `/` di akhir)* |
| `ML_API_KEY` | `<ML_API_KEY>` *(harus sama persis dengan `ml/.env`)* |
| `GROQ_API_KEY` | API Key Groq untuk **Soft Conversational Pivot** chatbot |
| `GROQ_MODEL` | `openai/gpt-oss-20b` *(opsional, sesuai default di `web/lib/whatsapp/index.ts`)* |
| `GEMINI_API_KEY` | API Key Gemini *(fallback chatbot di `web/` bila Groq tidak diisi)* |
| `GEMINI_MODEL` | `gemini-4-hydrogen` *(default fallback Gemini di `web/`)* |
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase (`https://<PROJECT_REF>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key Supabase |
| `WHATSAPP_API_TOKEN` | Token Bearer untuk webhook WhatsApp (`/api/whatsapp/webhook`) |
| `CHATBOT_CATALOG_URL` | URL katalog menu publik untuk lampiran tautan chatbot *(opsional)* |
| `NEXT_PUBLIC_APP_URL` | `https://mie-ayam-surabaya.vercel.app` |
| `NEXT_PUBLIC_DUMMY_MODE` | `false` di lingkungan produksi |
| `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS` | `false` di lingkungan produksi |

### C. Opsi Alternatif Deployment ML

- **Modal (Serverless)**: Menggunakan [`ml/modal_app.py`](ml/modal_app.py) dengan persistent volume `/data` (`python -m modal deploy modal_app.py`).
- **Docker / PaaS CPU-only**: Menggunakan [`ml/Dockerfile`](ml/Dockerfile) (`Root Directory = ml`). Detail langkah Modal & Docker tersedia di [`ml/README.md`](ml/README.md).

---

## Dashboard Admin (Supabase Auth/RBAC & Mode Demo Lokal)

Dashboard Admin dirancang *mobile-first* untuk operasional Owner & Admin (Kasir): kelola status toko, menu, pesanan OCR, kurasi feedback OCR, laporan, chatbot log, serta manajemen akun staf.

### 1. Autentikasi Produksi (Supabase Auth & RBAC)
- Di produksi, login `/admin/login` ([`web/app/admin/login/page.tsx`](web/app/admin/login/page.tsx)) terhubung langsung ke **Supabase Auth** (`supabase.auth.signInWithPassword`) dan memvalidasi peran (`owner` / `admin`) serta status aktif (`is_active`) dari tabel `public.user_profiles` ([`web/lib/admin/auth/supabase-user.ts`](web/lib/admin/auth/supabase-user.ts), skema RLS di [`web/supabase-auth-rbac.sql`](web/supabase-auth-rbac.sql)).
- Data menu (`menu_items`), pesanan (`orders`), dan status buka/tutup warung (`store_status`) dibaca dan diperbarui langsung ke **Supabase Database** melalui RLS policy.

### 2. Mode Demo Lokal (`NEXT_PUBLIC_DUMMY_MODE=true`)
- Saat pengembangan lokal tanpa koneksi Supabase penuh (`NEXT_PUBLIC_DUMMY_MODE=true`), beberapa state UI/katalog dapat menggunakan fallback data lokal ([`web/lib/admin/mock/seed.ts`](web/lib/admin/mock/seed.ts), [`web/lib/admin/mock/store.tsx`](web/lib/admin/mock/store.tsx), dan [`web/lib/admin/mock/users.ts`](web/lib/admin/mock/users.ts)).
- Pastikan pada deployment produksi maupun demo publik:
```env
NEXT_PUBLIC_DUMMY_MODE=false
NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS=false
```

> [!CAUTION]
> **Jangan pernah** mengaktifkan `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS=true` atau meng-commit file `.env`, API key, maupun kredensial akun staf ke repository publik.

### 3. Menguji Alur Ekstraksi Nota & Input Manual
- **Alur OCR & Review**: Buka `/admin/pesanan/baru`, unggah atau potret foto nota, lalu tinjau hasil ekstraksi di `/admin/pesanan/[id]/review`. Preview foto nota ditampilkan dari penyimpanan lokal browser sementara dan **tidak** diunggah ke Supabase Storage (`photo_url=null` saat pesanan disimpan).
- **Fallback Input Manual**: Bila layanan ML tidak terjangkau atau gambar buram/gagal terbaca, tersedia tombol **Input manual tanpa foto** (`/admin/pesanan/manual/review`) dan opsi foto ulang.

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
