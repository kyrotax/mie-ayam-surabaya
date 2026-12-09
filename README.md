# Mie Ayam System

Monorepo sistem operasional & layanan pelanggan **Mie Ayam Surabaya**, mencakup company profile publik, dashboard admin/kasir berbasis Supabase Auth & RBAC, layanan ML FastAPI (Custom OCR 3-Stage Hybrid, Chatbot Intent 5-Kelas, Analisis Sentimen Pelanggan `C15`, & Forecasting/Recommendation Engine), serta pipeline evaluasi Data Science.

## Struktur Direktori & Kapabilitas Utama

- `docs/`: Dokumentasi API contract ([`docs/api-contract/openapi.yaml`](docs/api-contract/openapi.yaml)), ERD ([`docs/erd.md`](docs/erd.md)), dan alur sistem ([`docs/flows.md`](docs/flows.md)).
- `web/`: Aplikasi Next.js (Company Profile, `ChatWidget`, webhook WhatsApp, dan Dashboard Admin terintegrasi Supabase Auth/RBAC & Database, termasuk halaman `/admin/sentimen` dan badge sentimen di `/admin/chatbot`).
- `ml/`: FastAPI ML service terpadu untuk:
  - **Custom OCR 3-Stage Hybrid** (`app/ocr/`, `app/pipeline/`):
    - *Stage 1*: Custom OCR lokal berbasis OpenCV + PyTorch **MobileNetV2** (14 kelas: `1`–`5`, `MA`, `MB`, `MK`, `MP`, `air mineral`, `es teh`, `es teler`, `teh hangat`, `unknown`) dengan *batch inference* (`_OCR_BATCH_SIZE=64`), deduplikasi *forward pass* per *crop*, `TORCH_NUM_THREADS=1` agar ringan di 1-vCPU tanpa retrain, serta `run_in_threadpool` agar server tetap responsif.
    - *Stage 2*: Normalisasi & pencocokan menu katalog resmi (`app/matching/`).
    - *Stage 3 (Opsional)*: **Gemini Confidence Fallback** (`gemini-3.5-flash-lite`) dengan batas kuota harian (`GEMINI_DAILY_MAX_CALLS=20`), *hash cache*, dan ambang batas keyakinan (`GEMINI_CONFIDENCE_THRESHOLD=0.80`).
  - **Active Learning (`feedback_staging`)**: Kurasi koreksi kasir dari UI Review untuk retrain berkala ber-*gate*.
  - **Chatbot Intent Classifier (5 Kelas) + RAG FAISS** (`app/classifier/`, `app/rag/`): Normalisasi dialek Suroboyoan/slang (`normalize.py`) + TF-IDF Word+Char & Calibrated Linear SVM (`intent_model_best.joblib`) untuk 5 kelas (`tanya_produk`, `pemesanan`, `operasional`, `keluhan`, `oot`), dipadukan dengan sistem **RAG** (`FAISS` + `gemini-embedding-001` dengan fallback `tfidf_local`) atas knowledge base `app/rag/knowledge/*.md`.
  - **Sentiment Classifier (`C15` — 2 Kelas)** (`app/classifier/sentiment_service.py`): Klasifikasi sentimen ulasan & pesan pelanggan (`positif` / `negatif`) menggunakan `Word+Char TF-IDF + Calibrated Linear SVM` (`sentiment_model.joblib`) melalui endpoint `POST /api/v1/ai/sentiment` & `POST /api/v1/ai/sentiment/batch` (status `sentiment_ready` di `/health`, panel `/admin/sentimen`, dan monitoring di `/admin/chatbot`).
  - **Recommendation & Forecasting Service** (`app/pipeline/recommendation_service.py`): Endpoint `/api/v1/ai/recommendations` yang menghubungkan `data-science/analytics/` dan `data-science/models/forecast_model_best.joblib`.
- `data-science/`: Dataset, skrip pelatihan & evaluasi (`evaluation/`), laporan metrik (`evaluation/reports/`), modul analitik (`analytics/`), dan artefak model (`models/`).

### Masalah UMKM yang Diselesaikan Tiap Model

| Komponen / Model | Masalah UMKM yang Diselesaikan | Solusi Teknis |
| :--- | :--- | :--- |
| **Custom OCR 3-Stage Hybrid** | Pencatatan nota pesanan tulisan tangan di kasir lambat jika diinput manual dan rentan terhadap variasi pencahayaan/tulisan tangan. | Ekstraksi otomatis kolom kiri nota via MobileNetV2 (14 kelas) + pencocokan katalog + opsi fallback Gemini, disertai review kasir (*human-in-the-loop*). |
| **Chatbot Intent (5-Kelas) + RAG FAISS** | Pertanyaan pelanggan via Web & WhatsApp memakai singkatan dan dialek Suroboyoan, serta butuh jawaban akurat seputar FAQ warung (halal, kuah pisah, QRIS, katering H-1). | Normalisasi dialek Suroboyoan + SVM 5-kelas untuk routing (`keluhan` eskalasi ke owner; `oot` *soft pivot*), dan retrieval **FAISS** (`gemini-embedding-001` / fallback `tfidf_local`) + Groq/Gemini untuk jawaban grounded. |
| **Sentiment Classifier (`C15` — 2 Kelas)** | Pemilik usaha kesulitan memantau kecenderungan kepuasan pelanggan dari ulasan maupun log chat WhatsApp/Web yang masuk setiap hari. | Klasifikasi sentimen otomatis (`positif` / `negatif`) memakai Word+Char TF-IDF + Calibrated Linear SVM yang disajikan di `/admin/sentimen`, badge sentimen `/admin/chatbot`, dan guardrail eskalasi `hasStoreComplaintContext`. |
| **Forecasting & Recommendation Engine** | Kesulitan memperkirakan kebutuhan porsi harian untuk perencanaan stok bahan baku dan strategi mingguan. | Proyeksi permintaan harian 7 hari ke depan (H+1 s/d H+7) menggunakan Ridge Regression yang disalurkan ke pop-up rekomendasi Dashboard Admin. |

### Ringkasan Alur Fitur Utama

- **Alur Catat Pesanan (`/admin/pesanan/baru` -> `/admin/pesanan/[id]/review`)**:
  - Foto nota dikirim ke layanan OCR (`/api/orders/extract` -> `/api/v1/ai/ocr-recap`) tanpa disimpan ke Supabase Storage (`photo_url=null` di tabel `orders`).
  - Preview foto terkompresi tetap disimpan sementara secara lokal di browser (`localStorage`) untuk ditampilkan pada halaman Review selama proses pengecekan & koreksi kasir.
- **Chatbot Web (`ChatWidget`) & WhatsApp (`web/lib/whatsapp/index.ts`)**:
  - Arsitektur hybrid: klasifikasi 5-kelas intent & analisis sentimen di layanan ML FastAPI, retrieval chunk pengetahuan **FAISS** (`/api/v1/ai/rag/retrieve`), lalu digabungkan dengan data live DB (`loadLiveStoreGrounding()`) dan gaya bahasa penjual ramah via **Groq** (`GROQ_MODEL`, dengan fallback Gemini / `db_fallback`).
  - `ChatWidget` (`web/components/public/ChatWidget.tsx`) memiliki **memori sesi sementara (*ephemeral*)** hingga **8 pesan terakhir** dalam state sesi aktif (otomatis hilang saat halaman di-refresh atau tab/browser ditutup).
  - Deteksi status buka/tutup warung otomatis berbasis zona waktu **WIB** (`computeIsOpenNow`) yang membaca `store_status` Supabase dan jadwal operasional.
  - Guardrail konteks keluhan (`hasStoreComplaintContext` di [`web/lib/whatsapp/index.ts`](web/lib/whatsapp/index.ts)) memadukan prediksi intent dengan skor sentimen: jika pesan terdeteksi `oot` namun bersentimen `negatif` kuat (`confidence >= 0.85`) dan mengandung konteks warung/produk, intent dialihkan ke `keluhan`; pesan curhat OOT bernada negatif tanpa konteks warung (mis. `"gaenak"` soal cuaca atau macet) tetap dipertahankan sebagai `oot`.
- **Analisis Sentimen Pelanggan (`C15`) (`/admin/sentimen` & `/admin/chatbot`)**:
  - Setiap pesan chat disimpan beserta `ChatLog.sentiment` dan `sentimentConfidence` di Prisma/PostgreSQL, serta ditampilkan sebagai badge sentimen di `/admin/chatbot` dan ringkasan sentimen ulasan + chat di `/admin/sentimen` (`/api/admin/sentiment`).
  - Apabila layanan ML FastAPI tidak dapat dihubungi, sistem `web/` beralih ke keyword fallback di [`web/lib/whatsapp/sentiment-fallback.ts`](web/lib/whatsapp/sentiment-fallback.ts).
- **Forecasting & Recommendation Engine**:
  - Proyeksi permintaan harian memakai model **Ridge Regression** (`MAE 5.43`, `RMSE 7.69`, `MAPE 33.08%`) untuk menyuplai insight bisnis mingguan di Dashboard Admin.

---

## Arsitektur Teknis Gen AI & Data Science

### 1. Penyesuaian Model & Tahapan Preprocessing Data

- **Custom OCR (14 Kelas Target)**: `1`, `2`, `3`, `4`, `5`, `MA`, `MB`, `MK`, `MP`, `air mineral`, `es teh`, `es teler`, `teh hangat`, dan `unknown`.
  - **Preprocessing ([`ml/app/pipeline/preprocess.py`](ml/app/pipeline/preprocess.py))**: dekode gambar & koreksi rotasi EXIF (`decode_image_bytes`), pemotongan area kolom kiri nota & segmentasi baris, normalisasi pencahayaan (`illumination_normalize` + `CLAHE`), serta `normalize_crop_for_ocr` (`illumination_letterbox_v1`: normalisasi background Gaussian dengan `BORDER_REPLICATE`, *contrast stretching* persentil `p5–p85`, dan *letterbox padding* proporsional ke kanvas putih `128x64` agar proporsi tulisan tidak terdistorsi; disertai *deskewing* pada pipeline evaluasi).
- **Chatbot Intent Classifier (5 Kelas Kanonik)**: `tanya_produk`, `pemesanan`, `operasional`, `keluhan`, dan `oot` (lihat [`data-science/dataset/chat/DATA_DICTIONARY_INTENT.md`](data-science/dataset/chat/DATA_DICTIONARY_INTENT.md)).
  - **Preprocessing ([`ml/app/classifier/normalize.py`](ml/app/classifier/normalize.py))**: fungsi `normalize_text` melakukan *case folding*, penghapusan URL, peringkasan huruf berulang berlebihan (`"bukaaak"` -> `"bukak"`), penghapusan tanda baca, pemetaan frasa multi-kata (`PHRASE_MAP`, mis. `"nang ndi"` -> `"dimana"`, `"es teh manis"` -> `"es teh"`), serta kamus token singkatan chat & dialek Suroboyoan/Sidoarjo (`SLANG_MAP`, mis. `"mak"` -> `"mie ayam komplit"`, `"bukak"` -> `"buka"`, `"piro"`/`"regane"` -> `"berapa"`/`"harga"`, `"suwe"` -> `"lama"`).
- **Sentiment Classifier (`C15` — 2 Kelas)**: `positif` dan `negatif` (lihat [`data-science/evaluation/train_sentiment.py`](data-science/evaluation/train_sentiment.py)).
  - **Preprocessing & Deduplikasi**: Menggunakan `normalize_text` dari [`ml/app/classifier/normalize.py`](ml/app/classifier/normalize.py) pada [`data-science/dataset/chat/sentiment_dataset.csv`](data-science/dataset/chat/sentiment_dataset.csv), diikuti deduplikasi berbasis `clean_text` sebelum *stratified 80/20 split* (`260` train / `66` held-out test) agar bebas duplikasi dan *data leakage*.

### 2. Sumber Dataset, API Eksternal & Library Utama

- **Sumber Dataset**:
  - **OCR**: Gabungan crop foto nota tulisan tangan asli UMKM Mie Ayam Surabaya (`961` crop real pada train/val/test, termasuk `366` crop real pada held-out test) dan dataset tulisan tangan sintetis/MNIST (`3.577` crop sintetis/MNIST pada train, `490` *unseen handwriting fonts* pada held-out test), serta ruang karantina *active learning* `ml/data/feedback_staging/`.
  - **Chatbot Intent**: [`data-science/dataset/chat/intent_dataset.csv`](data-science/dataset/chat/intent_dataset.csv) (`1.204` sampel unik ternormalisasi pada [`evaluation_summary.json`](data-science/evaluation/reports/evaluation_summary.json)), hasil penggabungan dataset `data-science/dataset/chat/` dan `ml-chatbot/dataset/` dengan perluasan dialek Suroboyoan, *hard negatives*, dan variasi OOT curhat cuaca/macet bernada negatif.
  - **Sentiment Analysis (`C15`)**: [`data-science/dataset/chat/sentiment_dataset.csv`](data-science/dataset/chat/sentiment_dataset.csv) (`326` sampel unik ternormalisasi bebas duplikasi & *data leakage*: `positif = 160`, `negatif = 166`).
  - **RAG Knowledge Base**: Dokumen terstruktur UMKM di [`ml/app/rag/knowledge/`](ml/app/rag/knowledge/) (`faq_kustomisasi.md`, `operational_hours.md`, `order_guide.md`, `escalation_policy.md`) ditambah chunk dinamis `menu_catalog.md` dari katalog aktif (`13` chunk total).
  - **Forecasting**: Data transaksi historis 30 hari kalender penuh pada [`web/lib/admin/mock/seed.ts`](web/lib/admin/mock/seed.ts).
- **API & Layanan Eksternal**:
  - **Groq API** (`GROQ_MODEL`, default `openai/gpt-oss-20b`): LLM utama untuk *Soft Conversational Pivot* & balasan ramah bergaya penjual di [`web/lib/whatsapp/index.ts`](web/lib/whatsapp/index.ts).
  - **Google Gemini API** (`@google/genai`): Stage 3 OCR Confidence Fallback (`gemini-3.5-flash-lite` di `ml/`) dan LLM fallback chatbot di `web/` (`gemini-4-hydrogen`).
  - **Supabase**: Autentikasi, RBAC (`user_profiles`), dan PostgreSQL database (`menu_items`, `orders`, `store_status`).
  - **Twilio / WhatsApp Webhook**: Integrasi kanal WhatsApp melalui [`web/app/api/whatsapp/twilio/route.ts`](web/app/api/whatsapp/twilio/route.ts) (`twilio` SDK) dan [`web/app/api/whatsapp/webhook/route.ts`](web/app/api/whatsapp/webhook/route.ts).
- **Library Utama** (terverifikasi di [`ml/requirements.txt`](ml/requirements.txt) & [`web/package.json`](web/package.json)):
  - **Backend ML (`ml/`)**: `torch>=2.2.0`, `torchvision>=0.17.0`, `opencv-python-headless>=4.9.0`, `pillow>=10.0.0`, `pillow-heif>=0.16.0`, `scikit-learn>=1.4.0`, `pandas>=2.2.0`, `numpy>=1.26.0`, `joblib>=1.3.0`, `fastapi>=0.100.0`, `uvicorn[standard]>=0.23.0`, `pydantic>=2.0.0`, `httpx>=0.27.0`, `faiss-cpu>=1.8.0`, `google-genai>=1.0.0`, `pytest>=7.0.0`.
  - **Frontend Web (`web/`)**: `next` (`^16.4.6`), `react` (`^18.3.1`), `@prisma/client` (`^5.21.1`), `@supabase/supabase-js` (`^2.119.2`), `@supabase/ssr` (`^0.12.7`), `@google/genai` (`^3.6.1`), `twilio` (`^6.3.1`), `whatsapp-web.js` (`^1.34.8`), `recharts` (`^3.10.1`), `zod` (`^4.6.7`).

### 3. Penanganan Class Imbalance, Augmentasi & Tuning Hyperparameter

- **Custom OCR ([`data-science/evaluation/train_custom_ocr.py`](data-science/evaluation/train_custom_ocr.py))**:
  - **Class Imbalance Real vs Sintetis**: Menggunakan `WeightedRandomSampler` dengan `real_share=0.55` agar `961` crop tulisan tangan asli memperoleh proporsi sampling ~55% per batch dan tidak tenggelam oleh `3.577` crop sintetis/MNIST.
  - **Augmentasi Online & Tuning**: `train_transforms` menerapkan `RandomAffine(degrees=10, translate=(0.06, 0.06), scale=(0.88, 1.10), shear=8)`, `GaussianBlur(kernel_size=3, sigma=(0.15, 0.85), p=0.25)`, `ColorJitter(brightness=0.20, contrast=0.24)`, dan `RandomGaussianNoise(std_range=(0.01, 0.04), p=0.25)`. Model dilatih 12 epoch menggunakan `AdamW` (`weight_decay=1e-4`), `CosineAnnealingLR`, dan `CrossEntropyLoss(label_smoothing=0.05)`. Kombinasi ini menghasilkan akurasi **Real UMKM Held-Out `96.99%`** dan **Unseen Fonts `96.12%`**. Selain itu diterapkan *Promotion Gate* (anti-turun): run reproduksi staging epoch 11 (`val_acc=98.75%`) tidak dipromosikan karena held-out test (`96.03%`) masih di bawah baseline produksi (`96.50%`).
- **Chatbot Intent ([`ml/scripts/train_intent.py`](ml/scripts/train_intent.py))**:
  - **Class Imbalance**: Menggunakan `class_weight="balanced"` dan distribusi seimbang pada `1.204` sampel ([`evaluation_summary.json`](data-science/evaluation/reports/evaluation_summary.json)): `oot` (`261`), `tanya_produk` (`242`), `operasional` (`239`), `pemesanan` (`234`), dan `keluhan` (`228`), dibagi dengan *Stratified 80/20 Split* (`963` Train, `241` Held-Out Test, `overlap == 0`).
  - **Fitur & Tuning Hyperparameter**: Penambahan fitur subword `char_wb` n-gram `(3, 5)` pada `FeatureUnion` bersama `word` n-gram `(1, 2)` menaikkan 5-Fold CV Macro-F1 dari `0.9152` (`Word-only SVM C=1.0`) menjadi `0.9329` (`Word+Char SVM C=1.0`), dan tuning regularisasi `C=2.0` menaikkan CV Macro-F1 menjadi **`0.9370 ± 0.0170`** (Held-Out Test Accuracy **`93.78%`**, Macro-F1 **`0.9379`**, Weighted-F1 **`0.9373`**).
- **Sentiment Classifier (`C15` — [`data-science/evaluation/train_sentiment.py`](data-science/evaluation/train_sentiment.py))**:
  - **Class Imbalance**: Menggunakan `class_weight="balanced"` pada `326` sampel unik (`positif=160`, `negatif=166`), dibagi dengan *Stratified 80/20 Split* (`260` Train, `66` Held-Out Test, `random_state=42`).
  - **Fitur & Tuning**: Menggabungkan fitur `Word+Char TF-IDF` (`word` n-gram `(1, 3)` + `char_wb` n-gram `(3, 5)`), kemudian membandingkan `Logistic Regression (C=2.0)` vs `Calibrated Linear SVM (C=1.0)` via Stratified 5-Fold CV.

### 4. Perbandingan Model, Alasan Pemilihan & Ringkasan Hasil Held-Out Test

Seluruh laporan evaluasi lengkap tersedia di [`data-science/evaluation/reports/`](data-science/evaluation/reports/):
- **Custom OCR** ([`ocr_evaluation_report.md`](data-science/evaluation/reports/ocr_evaluation_report.md), [`evaluation_summary.json`](data-science/evaluation/reports/evaluation_summary.json)):

| Nama Model / Konfigurasi | Validation Macro-F1 | Validation Akurasi | Real UMKM Val (331 crops) | Keterangan |
| :--- | :---: | :---: | :---: | :--- |
| **MobileNetV2 (Tuned)** | **0.9825** | **98.13%** | **99.40%** | **Model Terpilih** — unggul pada data Real UMKM & ringan untuk CPU-only |
| **ResNet18 (Fine-Tuned)** | 0.9867 | 98.55% | 97.89% | Pembanding Deep CNN (lebih berat, akurasi Real UMKM lebih rendah) |

  - **Ringkasan Held-Out Test Set OCR (`n=856`)**: Accuracy **`96.50%`**, Macro-F1 **`0.9668`**, Weighted-F1 **`0.9648`** (Real UMKM `96.99%` pada 366 crops; Unseen Handwriting Fonts `96.12%` pada 490 crops).

- **Chatbot Intent Classifier** ([`intent_evaluation_report.md`](data-science/evaluation/reports/intent_evaluation_report.md), [`evaluation_summary.json`](data-science/evaluation/reports/evaluation_summary.json) — `1.204` sampel: `963` Train, `241` Held-Out Test):

| Nama Model / Konfigurasi | 5-Fold CV Macro-F1 | Holdout Accuracy | Holdout Macro-F1 | Holdout Weighted-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Word TF-IDF + Logistic Regression (`C=2.0`, `balanced`) | 0.9037 ± 0.0299 | 90.87% | 0.9090 | 0.9080 | Baseline Word-Only Linear |
| Word TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`) | 0.9152 ± 0.0200 | 92.53% | 0.9255 | 0.9249 | Baseline Word-Only SVM |
| Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`) | 0.9256 ± 0.0159 | 92.53% | 0.9254 | 0.9244 | FeatureUnion Linear |
| Word+Char TF-IDF + Calibrated Linear SVM (`C=0.5`, `balanced`) | 0.9309 ± 0.0209 | 93.78% | 0.9379 | 0.9371 | FeatureUnion SVM (`C=0.5`) |
| Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`) | 0.9329 ± 0.0214 | 93.78% | 0.9379 | 0.9373 | FeatureUnion SVM (`C=1.0`) |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=2.0`, `balanced`)** | **0.9370 ± 0.0170** | **93.78%** | **0.9379** | **0.9373** | **Model Terpilih** — CV Macro-F1 tertinggi & probabilitas terkalibrasi |

  - **Ringkasan Held-Out Test Set Intent (`n=241`)**: Accuracy **`93.78%`**, Macro-F1 **`0.9379`**, Weighted-F1 **`0.9373`** (`keluhan` F1 `0.9787`, `operasional` F1 `0.9583`, `pemesanan` F1 `0.9375`, `oot` F1 `0.9216`, `tanya_produk` F1 `0.8936`).

- **Sentiment Classifier (`C15`)** ([`sentiment_evaluation_report.md`](data-science/evaluation/reports/sentiment_evaluation_report.md) — `326` sampel: `260` Train, `66` Held-Out Test):

| Nama Model / Konfigurasi | 5-Fold CV Macro-F1 | Holdout Accuracy | Holdout Macro-F1 | Keterangan |
| :--- | :---: | :---: | :---: | :--- |
| Word+Char TF-IDF + Logistic Regression (`C=2.0`, `balanced`) | 0.8415 ± 0.0710 | 90.91% | 0.9088 | Kandidat Linear |
| **Word+Char TF-IDF + Calibrated Linear SVM (`C=1.0`, `balanced`)** | **0.8572 ± 0.0528** | **92.42%** | **0.9241** | **Model Terpilih** — CV Macro-F1 tertinggi (`negatif` F1 `0.9275`, `positif` F1 `0.9206`) |

- **Sistem RAG Chatbot (`FAISS IndexFlatIP`, `13` chunk)** ([`rag_evaluation_report.md`](data-science/evaluation/reports/rag_evaluation_report.md)):
  - **`gemini_embedding_001` (`768` dimensi)**: **Hit@1 = `5/6` (`83.33%`)**, **Hit@3 = `6/6` (`100.00%`)** pada 6 skenario FAQ & menu UMKM.
  - **Fallback Offline `tfidf_local` (`5.126` dimensi)**: **Hit@1 = `6/6` (`100.00%`)**, **Hit@3 = `6/6` (`100.00%`)**.

### 5. Fitur Chatbot, Keandalan API & Pengujian Out-Of-Topic (OOT)

- **Routing 5 Intent, RAG FAISS, Sentimen & Prompt Gaya Penjual**:
  - `tanya_produk`, `pemesanan`, dan `operasional` memanfaatkan retrieval **FAISS** (`/api/v1/ai/rag/retrieve`) untuk menarik FAQ warung (halal, kuah pisah, tanpa sawi, QRIS, GoFood/GrabFood, katering H-1) lalu digabung dengan data real-time warung (`loadLiveStoreGrounding()`) di [`web/lib/whatsapp/index.ts`](web/lib/whatsapp/index.ts).
  - Setiap chat masuk dianalisis sentimennya secara paralel (`POST /api/v1/ai/sentiment`, tersimpan ke `ChatLog`) untuk monitoring rasio kepuasan pelanggan di `/admin/chatbot` dan `/admin/sentimen` (serta retensi log 90 hari untuk log terselesaikan).
  - `keluhan` otomatis memicu **`escalate_to_owner = true`** dan mengarahkan pelanggan ke ulasan Google Maps agar pemilik usaha segera menindaklanjuti.
  - `oot` diproses melalui *Guardrail Anti-OOT* (`guardrail_policy.md` / `greeting_template.md`, termasuk curhat cuaca/macet seperti `"jujur hari ini panasnya gaenak banget"`) dan *Soft Conversational Pivot*.
- **Integrasi Kanal WhatsApp & Kontrak API**:
  - Endpoint webhook WhatsApp tersedia di [`web/app/api/whatsapp/webhook/route.ts`](web/app/api/whatsapp/webhook/route.ts) (autentikasi Bearer `WHATSAPP_API_TOKEN`, validasi `zod` maks. 1000 karakter) dan [`web/app/api/whatsapp/twilio/route.ts`](web/app/api/whatsapp/twilio/route.ts) (verifikasi `x-twilio-signature`), lengkap dengan batas `WHATSAPP_MAX_BOT_REPLIES=3` per jendela cooldown 30 menit.
  - Kontrak API terdokumentasi di [`docs/api-contract/openapi.yaml`](docs/api-contract/openapi.yaml), dan dokumentasi interaktif FastAPI tersedia melalui **Swagger UI (`/docs`)** serta skema **`/openapi.json`**.
- **Penanganan Input Tidak Valid, Kuota & Fallback**:
  - Input kosong/spasi ditolak (`422`/`400`), input hanya tanda baca (`"???"`) otomatis fallback ke `oot`, dan request tanpa `X-API-Key` yang valid ditolak `401` saat proteksi aktif.
  - Stage 3 OCR Gemini dibatasi kuota harian (`GEMINI_DAILY_MAX_CALLS=20`, *hash cache*, threshold `0.80`), dan jika layanan ML tidak terjangkau tersedia **fallback input manual kasir** (`/admin/pesanan/manual/review`).
  - Pada chatbot `web/`, jika API Groq gagal/tidak dikonfigurasi, sistem fallback ke Gemini lalu ke template `db_fallback` berbasis data DB/seed lokal.
- **Hasil Pengujian Pertanyaan Out-Of-Topic (OOT) Terverifikasi** (sumber: [`ml/tests/test_intent_chat.py`](ml/tests/test_intent_chat.py) & [`ml/tests/test_api.py`](ml/tests/test_api.py)):

| No | Pertanyaan Uji (OOT) | Prediksi Intent | `escalate_to_owner` | Sumber / Perilaku Sistem |
| :---: | :--- | :---: | :---: | :--- |
| 1 | `"siapa juara piala dunia kemarin"` | `oot` | `false` | Penolakan sopan & *soft pivot* ke menu warung |
| 2 | `"tolong buatkan kode python untuk sorting"` | `oot` | `false` | Penolakan sopan & *soft pivot* ke menu warung |
| 3 | `"malam kakak"` | `oot` | `false` | `greeting_template.md` — sapaan ramah admin warung |
| 4 | `"pagi min"` | `oot` | `false` | Sapaan ramah & *soft pivot* |
| 5 | `"cuaca surabaya hari ini hujan tidak"` | `oot` | `false` | `guardrail_policy.md` — penolakan sopan di luar topik |
| 6 | `"ramalan cuaca surabaya besok cerah atau hujan"` | `oot` | `false` | `guardrail_policy.md` — penolakan sopan di luar topik |
| 7 | `"resep mie ayam enak buat jualan"` | `oot` | `false` | `guardrail_policy.md` — *hard negative* ditolak sopan |
| 8 | `"modal buka usaha mie ayam berapa?"` | `oot` | `false` | `guardrail_policy.md` — *hard negative* ditolak sopan |
| 9 | `"buatkan caption promosi jualan makanan"` | `oot` | `false` | `guardrail_policy.md` — *hard negative* ditolak sopan |
| 10 | `"beli kaus kaki di mana?"` | `oot` | `false` | Penolakan sopan di luar topik |
| 11 | `"siapa presiden indonesia sekarang"` | `oot` | `false` | Penolakan sopan di luar topik |
| 12 | `"???"` | `oot` | `false` | Fallback input non-alfanumerik ke `oot` |
| 13 | `"jujur hari ini panasnya gaenak banget"` | `oot` | `false` | OOT bernada negatif (`gaenak` cuaca) — tidak dieskalasi (`test_api.py`) |
| 14 | `"hari ini jalanan macet banget bikin pusing"` | `oot` | `false` | OOT bernada negatif (macet) — tidak dieskalasi (`test_api.py`) |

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
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
GEMINI_EMBEDDING_DIM=768
RAG_TOP_K=3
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

Panduan teknis lengkap instalasi container CPU-only (`curl` + `tar`, `pip install` CPU-only, `start.sh`), serta opsi alternatif **Modal** ([`ml/modal_app.py`](ml/modal_app.py)) dan **Docker** ([`ml/Dockerfile`](ml/Dockerfile)) tersedia di [`ml/README.md`](ml/README.md).

### Arsitektur 3 Komponen Produksi

1. **Frontend Web (`web/` di Vercel)**: Terdeploy di `https://www.mieayamsurabaya.web.id/` (dan `https://mie-ayam-surabaya.vercel.app`) dengan **`Root Directory = web`**. Menangani Company Profile, `ChatWidget` (memori sesi *ephemeral* 8 pesan + *Soft Conversational Pivot* via Groq), webhook WhatsApp, Dashboard Admin, serta proxy API ke layanan ML (`/api/orders/extract`, `/api/chat`, `/api/recommendations`, `/api/feedback-staging`).
2. **Database & Auth/RBAC (Supabase)**: Menyimpan data operasional pada tabel `menu_items`, `orders` (`photo_url=null` untuk nota OCR baru), `store_status`, dan `user_profiles` (RBAC Owner & Admin melalui [`web/supabase-auth-rbac.sql`](web/supabase-auth-rbac.sql)).
3. **ML Service (`ml/` di RyHarPanel — Container Python 3.12 CPU-only)**: Menjalankan FastAPI (`uvicorn app.main:app`) secara persisten untuk OCR 3-Stage Hybrid, Chatbot Intent Classifier 5 kelas, Active Learning `feedback_staging`, dan Recommendation Engine (memuat `data-science/analytics/` & `data-science/models/`).

### Environment Variables Penting di Vercel (`Root Directory = web`)

| Variabel | Nilai / Keterangan |
|---|---|
| `ML_SERVICE_URL` | `http://<RYHARPANEL_HOST>:<PORT>` *(tanpa `/` di akhir)* |
| `ML_API_KEY` | `<ML_API_KEY>` *(harus sama persis dengan `ml/.env`)* |
| `GROQ_API_KEY` | API Key Groq untuk **Soft Conversational Pivot** chatbot |
| `GROQ_MODEL` | `openai/gpt-oss-20b` *(opsional, default di `web/lib/whatsapp/index.ts`)* |
| `GEMINI_API_KEY` | API Key Gemini *(fallback chatbot di `web/` bila Groq tidak diisi)* |
| `GEMINI_MODEL` | `gemini-4-hydrogen` *(default fallback Gemini di `web/`)* |
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase (`https://<PROJECT_REF>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable / anon key Supabase |
| `WHATSAPP_API_TOKEN` | Token Bearer untuk webhook WhatsApp (`/api/whatsapp/webhook`) |
| `CHATBOT_CATALOG_URL` | URL katalog menu publik untuk lampiran tautan chatbot *(opsional)* |
| `NEXT_PUBLIC_APP_URL` | `https://www.mieayamsurabaya.web.id/` *(atau `https://mie-ayam-surabaya.vercel.app`)* |
| `NEXT_PUBLIC_DUMMY_MODE` | `false` di lingkungan produksi |
| `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS` | `false` di lingkungan produksi |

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
Sumber lengkap: [`data-science/evaluation/reports/forecasting_evaluation_report.md`](data-science/evaluation/reports/forecasting_evaluation_report.md) (Temporal Holdout Split, bebas *data leakage*).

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
