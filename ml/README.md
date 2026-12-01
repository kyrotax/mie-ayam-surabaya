---
title: Mie Ayam Surabaya ML Service
emoji: 🍜
colorFrom: red
colorTo: yellow
sdk: docker
app_port: 7860
---

# Mie Ayam Surabaya ML Service (FastAPI + Custom OCR)

Layanan ML/AI berbasis FastAPI untuk ekstraksi nota tulisan tangan (Custom OCR CNN + OpenCV, dengan opsi fallback Gemini), pencocokan menu katalog resmi, active learning `feedback_staging`, dan klasifikasi intent chatbot.

Image Docker menggunakan **PyTorch & TorchVision CPU-only** (`python:3.12-slim`), berjalan sebagai non-root user (`uid=1000`), dan mendengarkan port dinamis `${PORT:-7860}` sesuai standar **Hugging Face Spaces (Docker SDK)**.

---

## 1. Deploy Gratis ke Hugging Face Spaces (Docker SDK)

> [!IMPORTANT]
> **Perbedaan Penting (`Root Directory` vs HF Spaces):**
> Hugging Face Spaces **tidak** memiliki pengaturan `Root Directory = ml` seperti Vercel atau Railway — HF Spaces selalu membaca `Dockerfile` dan `README.md` langsung dari **root repository Space**.
> - Untuk **Hugging Face Spaces**, cukup jalankan **1 perintah `git subtree push`** dari monorepo (Opsi A) atau unggah langsung **isi folder `ml/`** ke root Space (Opsi B).
> - Jika menggunakan **PaaS lain** yang mendukung Docker + `Root Directory` (misalnya **Railway** atau **Koyeb** dengan RAM `>= 1–2 GB`), barulah Anda dapat langsung menyambungkan repo GitHub monorepo ini dan mengatur **`Root Directory = ml`**.

Buat Space baru di Hugging Face dengan **SDK: Docker** (template *Blank*, Hardware *CPU basic - free*), lalu unggah isi folder `ml/` menggunakan salah satu cara berikut:

### Opsi A — Push Folder `ml/` via `git subtree` (Disarankan)
Dari root monorepo (`mie-ayam-surabaya/`):

```bash
git subtree push --prefix ml https://huggingface.co/spaces/<username>/<space-name> main
```

*(Atau simpan remote terlebih dahulu dengan `git remote add hf-space https://huggingface.co/spaces/<username>/<space-name>`, lalu jika Space sudah berisi commit awal gunakan `git push hf-space "$(git subtree split --prefix ml main)":main --force`.)*

### Opsi B — Upload Manual via Web UI / `huggingface-cli`
Jika mengunggah manual ke root Space, sertakan **hanya** file/folder berikut:
- `Dockerfile`
- `.dockerignore`
- `requirements.txt`
- `README.md`
- `app/` (beserta model `.pth` & `.joblib` di dalamnya)

> [!CAUTION]
> **Jangan pernah** mengunggah `.env`, `data/`, `tests/`, `app/ocr/backups/`, atau `__pycache__/` ke Hugging Face Spaces.

---

## 2. Environment Variables & Secrets di Hugging Face Spaces

Buka **Space Settings -> Variables and secrets**, lalu atur:

### Secrets (Rahasia)
| Nama | Contoh / Keterangan |
|---|---|
| `ML_API_KEY` | Kunci rahasia acak panjang (harus **sama persis** dengan `ML_API_KEY` di Vercel) |
| `GEMINI_API_KEY` | *(Opsional)* API Key Google Gemini untuk fallback nota dengan confidence rendah |

### Variables (Konfigurasi)
| Nama | Nilai Disarankan | Keterangan |
|---|---|---|
| `REQUIRE_API_KEY` | `true` | Wajibkan header `X-API-Key` pada endpoint AI |
| `ENABLE_GEMINI_FALLBACK` | `true` | Aktifkan fallback Gemini (tetap aman `false` jika tanpa `GEMINI_API_KEY`) |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Model Gemini yang digunakan saat fallback |
| `GEMINI_CONFIDENCE_THRESHOLD` | `0.80` | Ambang confidence OCR lokal sebelum fallback dipanggil |
| `GEMINI_DAILY_MAX_CALLS` | `20` | Batas panggilan Gemini harian (WIB) untuk menjaga kuota gratis |
| `GEMINI_TIMEOUT_SECONDS` | `30.0` | Timeout request ke Gemini API (detik) |

Setelah container berstatus **Running**, verifikasi endpoint publik:
```bash
curl https://<username>-<space-name>.hf.space/health
```

---

## 3. Menghubungkan `web/` di Vercel ke Hugging Face Spaces

Di **Vercel Project Settings -> Environment Variables** (untuk root directory `web`), tambahkan:

| Nama | Nilai |
|---|---|
| `ML_SERVICE_URL` | `https://<username>-<space-name>.hf.space` *(tanpa `/` di akhir)* |
| `ML_API_KEY` | Sama persis dengan Secret `ML_API_KEY` di Hugging Face Spaces |

### Catatan Operasional
- **Cold Start Free Tier**: HF Spaces CPU gratis masuk mode *sleep* setelah ~48 jam tidak aktif; request pertama setelah *sleep* dapat memakan waktu ~15–30 detik.
- **Penyimpanan Runtime Ephemeral**: Data `feedback_staging/` dan `gemini_quota.db` ditulis ke `/app/data/feedback_staging` yang bersifat sementara pada container gratis (terhapus saat rebuild/restart kecuali mengaktifkan *Persistent Storage* di HF Spaces).
- **Katalog Menu di Vercel**: Jika `web/` berjalan di Vercel tanpa file SQLite `dev.db`, endpoint ekstraksi otomatis fallback ke katalog default `INITIAL_MENU` + `clientCatalog` dari browser tanpa error 500.

---

## 4. Menjalankan via Docker Lokal

Dari folder `ml/`:

```bash
docker build -t mie-ayam-ml .
docker run --rm -p 8000:8000 -e PORT=8000 --env-file .env mie-ayam-ml
```

Cek kesehatan container lokal:
```bash
curl http://127.0.0.1:8000/health
```
