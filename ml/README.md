# Mie Ayam Surabaya ML Service (FastAPI + Custom OCR, Intent/Sentiment Chatbot, RAG FAISS, & Recommendation Engine)

Layanan ML/AI terpadu berbasis FastAPI untuk ekstraksi nota tulisan tangan (Custom OCR 3-Stage Hybrid: MobileNetV2 + Menu Matcher + opsi fallback Gemini), active learning `feedback_staging`, klasifikasi 5 kelas intent & 2 kelas sentimen (`positif` / `negatif`) dengan normalisasi dialek Suroboyoan, sistem **RAG** (`FAISS IndexFlatIP` + `gemini-embedding-001` fallback `tfidf_local`), serta endpoint rekomendasi bisnis mingguan berbasis forecasting.

## Struktur Direktori `ml/`

- `app/api/`: Router FastAPI (`app/main.py`):
  - `GET /health` (`health.py`): status kesehatan service serta kesiapan model OCR, intent, sentimen (`sentiment_ready`), dan indeks RAG FAISS (`rag_ready`).
  - `POST /extract` (`extract.py`): ekstraksi teks mentah nota via Custom OCR lokal (dengan `run_in_threadpool`).
  - `POST /match` (`match.py`): pencocokan item hasil ekstraksi ke katalog menu resmi.
  - `POST /api/v1/ai/ocr-recap` (`ai.py`): pipeline lengkap OCR 3-Stage Hybrid (lokal + matcher + opsi Gemini fallback).
  - `POST /api/v1/ai/catalog/sync` (`ai.py`): sinkronisasi katalog menu & harga aktual dari `web/` sekaligus memperbarui indeks RAG FAISS.
  - `POST / GET / PATCH /api/v1/ai/feedback-staging*` (`ai.py`): karantina & kurasi koreksi kasir untuk active learning.
  - `POST /api/v1/ai/reload-model` (`ai.py`): hot-reload checkpoint `.pth` tanpa restart uvicorn.
  - `POST /api/v1/ai/chat` (`ai.py`): klasifikasi 5 kelas intent + normalisasi dialek Suroboyoan + retrieval FAISS & grounded reply.
  - `POST /api/v1/ai/rag/retrieve` & `POST /api/v1/ai/rag/rebuild` (`ai.py`): retrieval Top-K dokumen knowledge base dari FAISS dan pembangunan ulang indeks vektor.
  - `POST /api/v1/ai/sentiment` & `POST /api/v1/ai/sentiment/batch` (`ai.py`): klasifikasi sentimen 2 kelas (`positif` / `negatif`) tunggal maupun batch.
  - `POST /api/v1/ai/recommendations` (`ai.py`): insight bisnis mingguan dari `recommendation_service.py` (`data-science/analytics/` + `data-science/models/forecast_model_best.joblib`).
- `app/ocr/` & `app/pipeline/`: Custom OCR CNN (`ocr_service.py`), preprocessing kolom kiri, menu matcher, `feedback_staging`, Gemini fallback, dan `recommendation_service.py`.
- `app/classifier/`: Normalizer dialek Suroboyoan (`normalize.py`), service intent 5 kelas (`intent_service.py`, `intent_model_best.joblib`), serta service sentimen 2 kelas (`sentiment_service.py`, `sentiment_model.joblib`).
- `app/rag/`: Pipeline RAG (`knowledge/*.md`, `knowledge_loader.py`, `embedder.py`, `vector_store.py`, `generator.py`) dengan **FAISS (`IndexFlatIP`)** persisten di `ml/data/rag_index/`.
- `scripts/`: Skrip utilitas & training (`train_intent.py`, `curate_feedback_staging.py`, `retrain_from_feedback.py`).
- `tests/`: Pengujian unit dan integrasi (`test_api.py`, `test_intent_chat.py`, `test_rag.py`, `test_modal_app.py`, `test_feedback_staging.py`, `test_gemini_fallback.py`, `test_ocr_pipeline_regression.py`).

Untuk melatih ulang model intent 5 kelas dan sentimen 2 kelas:
```bash
python ml/scripts/train_intent.py
python data-science/evaluation/train_sentiment.py
```

---

## Install & Menjalankan Secara Lokal (`ml/`)

1. **Buat dan aktifkan virtual environment (`.venv`)**, lalu install dependensi dari `ml/requirements.txt`:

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

2. **Salin `.env.example` menjadi `ml/.env`:**
   ```powershell
   # Windows (PowerShell)
   Copy-Item ml/.env.example ml/.env
   ```
   ```bash
   # Linux / macOS
   cp ml/.env.example ml/.env
   ```
   *(Secara default `REQUIRE_API_KEY=false` sehingga endpoint lokal dapat diuji tanpa header `X-API-Key`, dan `GEMINI_API_KEY` boleh dikosongkan bila hanya menjalankan Custom OCR lokal.)*

3. **Jalankan server FastAPI lokal (Port `8000`):**
   ```bash
   cd ml
   uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```
   *(Di Windows bila `uvicorn` tidak langsung dikenali di PATH: `py -3.12 -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`.)*

4. **Verifikasi endpoint & dokumentasi API interaktif:**
   - **Health check**: `http://127.0.0.1:8000/health` (`curl http://127.0.0.1:8000/health`)
   - **Swagger UI interaktif**: `http://127.0.0.1:8000/docs`
   - **Skema OpenAPI JSON**: `http://127.0.0.1:8000/openapi.json` (kontrak spesifikasi juga terdokumentasi di [`../docs/api-contract/openapi.yaml`](../docs/api-contract/openapi.yaml), disinkronkan penuh dari 4 endpoint kerangka awal `8fcfe98` `2026-11-13` ke seluruh 17 endpoint FastAPI aktif)

5. **Jalankan unit & integration tests (dari root repo):**
   ```bash
   pytest ml/tests/ -v
   ```

---

## Evaluasi Model, Sumber Data & Rujukan Laporan

### Sumber Data & Pemisahan Eksperimen Awal vs Pelatihan Final
- **Eksperimen Awal EasyOCR ([`eda_and_ocr_experiment.ipynb`](../data-science/notebooks/eda_and_ocr_experiment.ipynb))**: Menguji dataset publik **IAM-line** (`Teklia/IAM-line`, `6.482` train / `976` val / `2.915` test) dan **CORD-v2** (`naver-clova-ix/cord-v2`, `800` train / `100` val / `100` test) bersama `10` halaman awal `DATASET_TULIS` UMKM. Karena model `en` bawaan EasyOCR masih menghasilkan `CER micro 0.5778` pada tulisan tangan nota UMKM, **IAM-line dan CORD-v2 tidak digunakan dalam pelatihan model Custom OCR produksi**.
- **Dataset Custom OCR Final (14 Kelas — [`DATA_DICTIONARY_OCR.md`](../data-science/dataset/ocr/DATA_DICTIONARY_OCR.md))**: Menggunakan data primer UMKM (`DATASET_TULIS` 19 halaman + `unknown_raw`: **`1.658` crop real** pada `961` train / `331` val / `366` test), **MNIST** (`torchvision.datasets.MNIST`, `600` crop digit `1`–`5` pada `train/`), dan **data sintetis tulisan tangan** (`3.609` crop `train/` dari 12 font latih + `490` crop `test/` dari 4 *unseen handwriting fonts*), serta karantina *active learning* `ml/data/feedback_staging/`. Keterbatasan: *closed-set* 14 kelas (kuantitas `1`–`5`, 8 menu resmi, `unknown`); variasi di luar kelas atau foto ekstrem buram ditangani melalui review kasir, Stage 3 Gemini fallback, atau input manual.
- **Dataset Chatbot Intent (`1.204` sampel unik, 5 kelas — [`DATA_DICTIONARY_INTENT.md`](../data-science/dataset/chat/DATA_DICTIONARY_INTENT.md))** dan **Sentimen (`326` sampel unik, 2 kelas: `160` positif / `166` negatif — [`DATA_DICTIONARY_SENTIMENT.md`](../data-science/dataset/chat/DATA_DICTIONARY_SENTIMENT.md))**: Data kurasi internal UMKM dengan dialek Suroboyoan/singkatan WhatsApp, bebas duplikasi & *data leakage*; keterbatasan berupa *typo* ekstrem multi-karakter, pesan panjang multi-intent, dan klasifikasi sentimen biner (tanpa kelas `netral`).
- **Dataset Forecasting & Recommendation**: Data simulasi transaksi 30 hari dari [`web/lib/admin/mock/seed.ts`](../web/lib/admin/mock/seed.ts) (`45` transaksi, `224` porsi, `Rp 3.850.000`, `CV = 100.70%`).

### Ringkasan Performa Model pada Held-Out Test Set
Detail arsitektur, preprocessing, *class imbalance*, dan perbandingan kandidat tersedia di [`../README.md`](../README.md) serta [`../data-science/evaluation/reports/`](../data-science/evaluation/reports/):

- **Custom OCR (`mobilenet_v2`, 14 kelas, `n=856`)** — [`ocr_evaluation_report.md`](../data-science/evaluation/reports/ocr_evaluation_report.md):
  - Overall Test Accuracy: **`96.50%`** | Macro-F1: **`0.9668`** | Weighted-F1: **`0.9648`**
  - Real UMKM Held-Out (`n=366`): **`96.99%`** | Unseen Handwriting Fonts (`n=490`): **`96.12%`**
- **Chatbot Intent Classifier (`Word+Char TF-IDF + Calibrated Linear SVM C=2.0, balanced`, 5 kelas, `n=241` dari `1.204` sampel)** — [`intent_evaluation_report.md`](../data-science/evaluation/reports/intent_evaluation_report.md), [`evaluation_summary.json`](../data-science/evaluation/reports/evaluation_summary.json):
  - 5-Fold CV Macro-F1: **`0.9370 ± 0.0170`** | Holdout Accuracy: **`93.78%`** | Macro-F1: **`0.9379`** | Weighted-F1: **`0.9373`**
- **Sentiment Classifier (`Word+Char TF-IDF + Calibrated Linear SVM C=1.0, balanced`, 2 kelas, `n=66` dari `326` sampel)** — [`sentiment_evaluation_report.md`](../data-science/evaluation/reports/sentiment_evaluation_report.md):
  - 5-Fold CV Macro-F1: **`0.8572 ± 0.0528`** | Holdout Accuracy: **`92.42%`** | Macro-F1: **`0.9241`**
- **Sistem RAG Chatbot (`FAISS IndexFlatIP`, `13` chunk)** — [`rag_evaluation_report.md`](../data-science/evaluation/reports/rag_evaluation_report.md):
  - `gemini_embedding_001` (`768` dim): **Hit@1 = `5/6`**, **Hit@3 = `6/6`** | Fallback `tfidf_local` (`5.126` dim): **Hit@1 = `6/6`**, **Hit@3 = `6/6`**

---

### Optimasi CPU Runtime & Dependensi Rekomendasi

- **Optimasi Inferensi CPU (`app/ocr/ocr_service.py` & `app/api/extract.py`)**:
  - **Batch Inference**: seluruh *crop* valid per nota dikumpulkan dan diinferensi sekaligus dalam batch (`_OCR_BATCH_SIZE = 64`), mengurangi overhead pemanggilan PyTorch berulang.
  - **Deduplikasi Forward Pass**: setiap *crop* dideduplikasi berdasarkan key `(bbox, pad)` sebelum masuk batch tensor sehingga area yang sama tidak dihitung ulang.
  - **Pembatasan Thread CPU**: `TORCH_NUM_THREADS=1` (default `1`), `torch.set_num_interop_threads(1)`, dan `cv2.setNumThreads(1)` menjaga performa tetap stabil dan hemat RAM/CPU pada container 1-vCPU tanpa perlu retrain model.
  - **Non-blocking Threadpool**: endpoint `/extract` (`app/api/extract.py`) serta `/api/v1/ai/ocr-recap` dan `/api/v1/ai/recommendations` (`app/api/ai.py`) menjalankan inferensi sinkron di dalam `run_in_threadpool` agar event loop FastAPI tetap responsif.
- **Dependensi & Artefak `/api/v1/ai/recommendations`**:
  - `requirements.txt` menyertakan **`pandas>=2.2.0`** (bersama `scikit-learn` dan `joblib`) untuk agregasi transaksi & fitur lag forecasting.
  - Pada lingkungan produksi (mis. RyHarPanel), pastikan folder `data-science/analytics/` (`forecasting_engine.py`, `recommendation_engine.py`) dan `data-science/models/` (`forecast_model_best.joblib`) ikut tersedia relatif di parent direktori `ml/`, karena `app/pipeline/recommendation_service.py` memuat kedua modul & model tersebut secara langsung.

---

## 1. Deployment Produksi Utama: RyHarPanel (CPU Container) + Vercel

Jalur produksi utama menjalankan service FastAPI ML secara persisten di container Python 3.12 CPU-only **RyHarPanel** (Pterodactyl) dan menghubungkannya ke frontend Next.js (`web/`) di **Vercel** (`https://www.mieayamsurabaya.web.id/` / `https://mie-ayam-surabaya.vercel.app`).

### Langkah 1 — Unduh Source dari `main` Tanpa `git` (`curl` + `tar`)

Container panel biasanya tidak menyertakan `git` dan memiliki kapasitas `/tmp` terbatas, sehingga direktori temporer diarahkan ke `/home/container/.tmp`:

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

*(Untuk melakukan update kode ML dari branch `main`, cukup jalankan ulang perintah `curl` + `tar` di atas lalu restart container.)*

### Langkah 2 — Install Dependencies CPU-Only + `pandas`

Pasang PyTorch & TorchVision build **CPU-only** terlebih dahulu agar tidak mengunduh wheel CUDA berukuran besar, lalu pasang sisa dependensi dari `ml/requirements.txt` beserta `pandas`:

```bash
cd /home/container
export TMPDIR=/home/container/.tmp
python3 -m pip install --no-cache-dir --upgrade pip
python3 -m pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
  "torch>=2.2.0" "torchvision>=0.17.0"
grep -vE '^(torch|torchvision)([<>=!~[:space:]]|$)' ml/requirements.txt > /home/container/.tmp/req-no-torch.txt
python3 -m pip install --no-cache-dir -r /home/container/.tmp/req-no-torch.txt pandas
rm -f /home/container/.tmp/req-no-torch.txt
```

### Langkah 3 — Konfigurasi `ml/.env`

Buat file `/home/container/ml/.env` menggunakan nilai rahasia yang aman (jangan gunakan nilai asli di repository):

| Variabel | Nilai / Keterangan |
|---|---|
| `ML_API_KEY` | `<ML_API_KEY>` *(kunci rahasia acak panjang, harus **sama persis** dengan `ML_API_KEY` di Vercel)* |
| `REQUIRE_API_KEY` | `true` |
| `AIR_MINERAL_PRICE` | `5000` |
| `SYNC_CATALOG_FROM_PRISMA` | `false` |
| `PORT` | `<PORT>` *(sesuai alokasi port container RyHarPanel)* |
| `TORCH_NUM_THREADS` | `1` |
| `FEEDBACK_STAGING_DIR` | `/home/container/ml/data/feedback_staging` |
| `RAG_INDEX_DIR` | `/home/container/ml/data/rag_index` |
| `GEMINI_API_KEY` | `<GEMINI_API_KEY>` *(opsional; dipakai untuk Stage 3 OCR & Gemini Embedding RAG — bila kosong otomatis pakai fallback lokal)* |
| `ENABLE_GEMINI_FALLBACK` | `true` *(atau `false` jika tanpa `GEMINI_API_KEY`)* |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` |
| `GEMINI_EMBEDDING_DIM` | `768` |
| `RAG_TOP_K` | `3` |
| `GEMINI_CONFIDENCE_THRESHOLD` | `0.80` |
| `GEMINI_DAILY_MAX_CALLS` | `20` |
| `GEMINI_TIMEOUT_SECONDS` | `15.0` |

### Langkah 4 — Startup Script (`start.sh`)

Buat `/home/container/start.sh` untuk membatasi thread BLAS/OpenMP/PyTorch pada container CPU dan menjalankan Uvicorn:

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

Berikan izin eksekusi (`chmod +x /home/container/start.sh`), jalankan container, lalu verifikasi `/health`:
```bash
curl http://<RYHARPANEL_HOST>:<PORT>/health
```

> [!CAUTION]
> **Jangan pernah** meng-commit atau mengunggah `.env`, `data/`, `app/ocr/backups/`, IP/port produksi pribadi, atau secret API key ke repository maupun environment publik.

---

## 2. Menghubungkan `web/` di Vercel ke ML Service

Di **Vercel Project Settings -> Environment Variables** (untuk **`Root Directory = web`**), tambahkan / pastikan variabel berikut terpasang:

| Nama | Nilai / Keterangan |
|---|---|
| `ML_SERVICE_URL` | `http://<RYHARPANEL_HOST>:<PORT>` *(tanpa `/` di akhir)* |
| `ML_API_KEY` | `<ML_API_KEY>` *(**sama persis** dengan `ML_API_KEY` di `ml/.env`)* |
| `GROQ_API_KEY` | `<GROQ_API_KEY>` *(API Key Groq untuk Soft Conversational Pivot chatbot)* |
| `GROQ_MODEL` | `openai/gpt-oss-20b` *(opsional)* |
| `GEMINI_API_KEY` | `<GEMINI_API_KEY>` *(fallback LLM chatbot di `web/` bila Groq tidak tersedia)* |
| `GEMINI_MODEL` | `gemini-4-hydrogen` *(opsional, default fallback Gemini di `web/`)* |
| `CHATBOT_CATALOG_URL` | URL katalog chatbot *(opsional)* |
| `WHATSAPP_API_TOKEN` | `<WHATSAPP_API_TOKEN>` *(token Bearer webhook WhatsApp)* |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<PROJECT_REF>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `<SUPABASE_PUBLISHABLE_KEY>` |
| `NEXT_PUBLIC_APP_URL` | `https://www.mieayamsurabaya.web.id/` *(atau `https://mie-ayam-surabaya.vercel.app`)* |
| `NEXT_PUBLIC_DUMMY_MODE` | `false` |
| `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS` | `false` |

Setelah menyimpan seluruh Environment Variables di Vercel, lakukan **Redeploy** pada project Vercel agar konfigurasi terbaru aktif.

### Catatan Operasional Produksi
- **Katalog Menu di Vercel**: Endpoint `/api/orders/extract` mengambil katalog aktif dari Supabase `menu_items` dengan fallback otomatis ke katalog default `INITIAL_MENU` + `clientCatalog` dari browser tanpa membutuhkan SQLite `dev.db`.
- **Alur Catat Pesanan**: Foto nota dari `/admin/pesanan/baru` dikirim ke `/api/orders/extract` -> `/api/v1/ai/ocr-recap`, sementara penyimpanan order ke Supabase tidak mengunggah foto nota ke Supabase Storage (`photo_url=null`).

---

## 3. Opsi Alternatif: Modal (`modal_app.py`) & Docker (`Dockerfile`)

### A. Modal (Serverless, [`modal_app.py`](modal_app.py))
- **App**: `mie-ayam-surabaya-ml`
- **Persistent Volume**: `mie-ayam-ml-data` di-mount ke `/data` agar `feedback_staging/`, `rag_index/`, dan `gemini_quota.db` tersimpan di `/data/`.
- **Image**: `python:3.12-slim` + PyTorch & TorchVision CPU-only, `cpu=0.5`, `memory=1024` MB, `scaledown_window=60` detik, `@modal.concurrent(max_inputs=10)`.
- Buat Secret di Modal web bernama **`mie-ayam-ml-secrets`** (`ML_API_KEY`, `REQUIRE_API_KEY=true`, `TORCH_NUM_THREADS=1`, `GEMINI_API_KEY`, `ENABLE_GEMINI_FALLBACK=true`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_CONFIDENCE_THRESHOLD=0.80`, `GEMINI_DAILY_MAX_CALLS=20`, `GEMINI_TIMEOUT_SECONDS=30.0`, `FEEDBACK_STAGING_DIR=/data/feedback_staging`), lalu deploy dari folder `ml/`:
  ```bash
  cd ml
  pip install modal
  python -m modal setup
  python -m modal deploy modal_app.py
  ```
- Verifikasi endpoint `/health`:
  ```bash
  curl https://<workspace>--mie-ayam-surabaya-ml-fastapi-app.modal.run/health
  ```
- Jika memakai Modal, arahkan `ML_SERVICE_URL` di Vercel ke URL `https://...modal.run` tersebut.

### B. Docker / PaaS CPU-only ([`Dockerfile`](Dockerfile))
[`Dockerfile`](Dockerfile) dan [`.dockerignore`](.dockerignore) menggunakan **PyTorch & TorchVision CPU-only** (`python:3.12-slim`), berjalan sebagai non-root user (`uid=1000`), dan mendengarkan port dinamis `${PORT:-7860}`.

- **PaaS dengan `Root Directory` (Railway / Koyeb / VPS)**: Sambungkan repo monorepo ini, atur **`Root Directory = ml`**, dan set Environment Variables (`ML_API_KEY`, `REQUIRE_API_KEY=true`, `TORCH_NUM_THREADS=1`, `GEMINI_*`, dll.).
- **Menjalankan via Docker Lokal** (dari folder `ml/`):
  ```bash
  docker build -t mie-ayam-ml .
  docker run --rm -p 8000:8000 -e PORT=8000 -e TORCH_NUM_THREADS=1 --env-file .env mie-ayam-ml
  ```
  Cek kesehatan container lokal:
  ```bash
  curl http://127.0.0.1:8000/health
  ```
