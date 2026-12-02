# Mie Ayam Surabaya ML Service (FastAPI + Custom OCR & Intent Chatbot)

Layanan ML/AI terpadu berbasis FastAPI untuk ekstraksi nota tulisan tangan (Custom OCR CNN + OpenCV, dengan opsi fallback Gemini), pencocokan menu katalog resmi, active learning `feedback_staging`, serta klasifikasi 5 kelas intent chatbot dengan normalisasi dialek Suroboyoan.

## Struktur Direktori `ml/`

- `app/api/`: Router FastAPI (`/health`, `/extract`, `/match`, `/api/v1/ai/ocr-recap`, `/api/v1/ai/chat`, dll.).
- `app/ocr/` & `app/pipeline/`: Custom OCR CNN, preprocessing kolom kiri, menu matcher, feedback staging, dan Gemini fallback.
- `app/classifier/`: Normalizer dialek Suroboyoan (`normalize.py`), service classifier 5 kelas (`intent_service.py`), dan artefak model (`intent_model_best.joblib`).
- `scripts/`: Skrip utilitas & training (`train_intent.py`, `curate_feedback_staging.py`, `retrain_from_feedback.py`).
- `tests/`: Pengujian unit dan integrasi (`test_api.py`, `test_intent_chat.py`, `test_modal_app.py`, `test_feedback_staging.py`, dll.).

Untuk melatih ulang model intent 5 kelas dari dataset gabungan `data-science/dataset/chat/intent_dataset.csv`:
```bash
python ml/scripts/train_intent.py
```

> [!NOTE]
> **Rekomendasi Deploy Gratis:** Karena Hugging Face Spaces kini mewajibkan paket PRO untuk Docker/Gradio dan pendaftaran Leapcell sedang bermasalah, jalur deploy gratis yang direkomendasikan adalah **Modal (`https://modal.com`)** dengan free tier **$0 / $1 kredit starter per bulan tanpa kartu kredit**. Konfigurasi serverless tersedia di [`modal_app.py`](modal_app.py), sementara [`Dockerfile`](Dockerfile) tetap dipertahankan sebagai opsi container/PaaS berbayar (Railway, Koyeb, atau VPS).

---

## 1. Deploy Gratis ke Modal (`modal.com`) — Direkomendasikan

Konfigurasi [`modal_app.py`](modal_app.py) menggunakan:
- **App**: `mie-ayam-surabaya-ml`
- **Persistent Volume**: `mie-ayam-ml-data` yang di-mount ke `/data` agar `feedback_staging/` dan `gemini_quota.db` tersimpan persisten di `/data/feedback_staging`
- **Image ringan**: `python:3.12-slim` + PyTorch & TorchVision **CPU-only** + dependensi `requirements.txt` (tanpa CUDA wheels & `pytest`)
- **Hemat kredit ($1/bulan free tier)**: `cpu=0.5`, `memory=1024` MB, `scaledown_window=60` detik (scale-to-zero saat idle), dan `@modal.concurrent(max_inputs=10)`

### Langkah 1 — Buat Secret di Modal Web
Buka dashboard Modal (**Secrets -> Create new secret -> Custom**), beri nama **`mie-ayam-ml-secrets`**, lalu isi key-value berikut:

| Nama | Nilai / Keterangan |
|---|---|
| `ML_API_KEY` | Kunci rahasia acak panjang (harus **sama persis** dengan `ML_API_KEY` di Vercel) |
| `REQUIRE_API_KEY` | `true` |
| `GEMINI_API_KEY` | *(Opsional)* API Key Google Gemini untuk fallback nota dengan confidence rendah |
| `ENABLE_GEMINI_FALLBACK` | `true` *(atau `false` jika tanpa `GEMINI_API_KEY`)* |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_CONFIDENCE_THRESHOLD` | `0.80` |
| `GEMINI_DAILY_MAX_CALLS` | `20` |
| `GEMINI_TIMEOUT_SECONDS` | `30.0` |
| `FEEDBACK_STAGING_DIR` | `/data/feedback_staging` |

### Langkah 2 — Deploy dari Folder `ml/`
Jalankan perintah berikut dari direktori `ml/`:

```bash
cd ml
pip install modal
python -m modal setup
python -m modal deploy modal_app.py
```

Setelah deploy selesai, Modal akan menampilkan URL publik ASGI berakhiran `modal.run`, misalnya:
`https://<workspace>--mie-ayam-surabaya-ml-fastapi-app.modal.run`

Verifikasi endpoint `/health`:
```bash
curl https://<workspace>--mie-ayam-surabaya-ml-fastapi-app.modal.run/health
```

> [!CAUTION]
> **Jangan pernah** meng-commit atau mengunggah `.env`, `data/`, `app/ocr/backups/`, atau secret API key ke repository maupun environment publik.

---

## 2. Menghubungkan `web/` di Vercel ke Modal

Di **Vercel Project Settings -> Environment Variables** (untuk **`Root Directory = web`**), tambahkan / pastikan variabel berikut terpasang:

| Nama | Nilai / Keterangan |
|---|---|
| `ML_SERVICE_URL` | URL `https://...modal.run` hasil `modal deploy` *(tanpa `/` di akhir)* |
| `ML_API_KEY` | **Sama persis** dengan `ML_API_KEY` pada Secret `mie-ayam-ml-secrets` di Modal |
| `GROQ_API_KEY` | API Key Groq untuk chatbot AI |
| `CHATBOT_CATALOG_URL` | URL katalog chatbot (bila digunakan) |
| `WHATSAPP_API_TOKEN` | Token integrasi WhatsApp |
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase (`https://...supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key Supabase |

Setelah menyimpan seluruh Environment Variables di Vercel, lakukan **Redeploy** pada project Vercel agar konfigurasi terbaru aktif.

### Catatan Operasional Modal + Vercel
- **Scale-to-Zero & Cold Start**: Container Modal otomatis turun ke 0 setelah `scaledown_window=60` detik tanpa traffic sehingga nyaris tidak memakan kredit saat idle; request pertama setelah idle dapat memakan waktu beberapa detik untuk cold start.
- **Persistent Volume**: Data `feedback_staging` dan `gemini_quota.db` tersimpan di Modal Volume `mie-ayam-ml-data` (`/data/feedback_staging`), tidak hilang saat container scale-down.
- **Katalog Menu di Vercel**: Jika `web/` berjalan di Vercel tanpa file SQLite `dev.db`, endpoint ekstraksi otomatis fallback ke katalog default `INITIAL_MENU` + `clientCatalog` dari browser tanpa error 500.

---

## 3. Opsi Alternatif: Docker / PaaS Berbayar (Railway / Koyeb / VPS)

[`Dockerfile`](Dockerfile) dan [`.dockerignore`](.dockerignore) tetap dipertahankan menggunakan **PyTorch & TorchVision CPU-only** (`python:3.12-slim`), berjalan sebagai non-root user (`uid=1000`), dan mendengarkan port dinamis `${PORT:-7860}`.

- **PaaS dengan `Root Directory` (Railway / Koyeb, RAM `>= 1–2 GB`)**: Sambungkan repo monorepo ini, atur **`Root Directory = ml`**, dan set Environment Variables (`ML_API_KEY`, `REQUIRE_API_KEY=true`, `GEMINI_*`, dll.).
- **Menjalankan via Docker Lokal** (dari folder `ml/`):
  ```bash
  docker build -t mie-ayam-ml .
  docker run --rm -p 8000:8000 -e PORT=8000 --env-file .env mie-ayam-ml
  ```
  Cek kesehatan container lokal:
  ```bash
  curl http://127.0.0.1:8000/health
  ```
