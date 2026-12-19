# System Flows

Dokumentasi alur sistem aktual untuk **Mie Ayam Surabaya** mencakup empat pipeline utama: (1) Pemindaian Nota OCR 3-Stage Hybrid & Input Manual, (2) Active Learning Kurasi OCR, (3) Chatbot Web/WhatsApp dengan Intent Classification + RAG FAISS + Analisis Sentimen, dan (4) Forecasting & Recommendation Engine.

---

## 1. Alur Catat Pesanan: OCR 3-Stage Hybrid, Review Kasir, & Input Manual

```mermaid
flowchart TD
    A["Kasir di /admin/pesanan/baru"] --> B{"Pilih Metode Input"}
    B -- "Ambil / Unggah Foto Nota" --> C["POST /api/orders/extract (Next.js)"]
    B -- "Input manual tanpa foto" --> M["/admin/pesanan/manual/review"]
    C --> D["POST /api/v1/ai/ocr-recap (FastAPI ML)"]
    D --> E["Stage 1: OpenCV Preprocess + MobileNetV2 14-Kelas"]
    E --> F["Stage 2: Normalisasi & Pencocokan Katalog Menu"]
    F --> G{"Confidence < 0.80 / force_gemini & Kuota Tersedia?"}
    G -- "Ya" --> H["Stage 3: Gemini Confidence Fallback (gemini-3.5-flash-lite + Hash Cache)"]
    G -- "Tidak / Offline" --> I["Hasil OCR Lokal"]
    H --> J["Halaman Review (/admin/pesanan/[id]/review)"]
    I --> J
    C -- "ML Error / Gagal Ekstraksi" --> K["Tampilkan Error + Tombol Foto Ulang / Input Manual"]
    K --> M
    J --> L["Kasir Cek Foto, Koreksi / Tambah / Hapus Item"]
    L --> N["Simpan Pesanan ke Supabase / Store (photo_url = null)"]
    M --> N
    L -- "Ada Diff Koreksi OCR (Non-Blocking)" --> O["POST /api/orders/feedback -> /api/v1/ai/feedback-staging"]
```

---

## 2. Alur Active Learning & Kurasi OCR (Tahap 4)

```mermaid
flowchart LR
    A["Koreksi Kasir di Halaman Review"] --> B["Karantina ml/data/feedback_staging/ (status: pending)"]
    B --> C["Owner Tinjau Crop 128x64 di /admin/kurasi-ocr"]
    C --> D{"Keputusan Kurasi"}
    D -- "Setujui (14 kelas resmi)" --> E["status: approved"]
    D -- "Crop Rusak / Tolak" --> F["status: rejected"]
    D -- "Di Luar 14 Kelas" --> G["status: archived_out_of_scope"]
    E --> H{"Kuota >= 50 Approved?"}
    H -- "Ya" --> I["CLI: retrain_from_feedback.py + Zero-Regression Gate"]
    I -- "Lolos Gate" --> J["Promosi Checkpoint + POST /api/v1/ai/reload-model"]
    I -- "Gagal Gate" --> K["Pertahankan Model Produksi"]
```

---

## 3. Alur Chatbot Multi-Kanal (Web & WhatsApp), RAG FAISS, & Analisis Sentimen

```mermaid
flowchart TD
    A["Pesan Pelanggan (Web ChatWidget / WhatsApp Webhook / Twilio)"] --> B["Validasi Zod & Rate Limit / Cooldown"]
    B --> C["Paralel ke FastAPI ML & Live DB"]
    C --> D["POST /api/v1/ai/chat (Normalisasi Suroboyoan + SVM 5-Kelas Intent)"]
    C --> E["POST /api/v1/ai/sentiment (SVM 2-Kelas Sentimen, fallback keyword lokal)"]
    C --> F["loadLiveStoreGrounding() (Status Buka/Tutup WIB, Jadwal, Menu Live)"]
    D --> G{"Guardrail Konteks Keluhan (hasStoreComplaintContext)"}
    E --> G
    G -- "keluhan (atau oot negatif kuat + konteks warung)" --> H["escalate_to_owner = true + Arahkan Tindak Lanjut Owner"]
    G -- "tanya_produk / pemesanan / operasional" --> I["POST /api/v1/ai/rag/retrieve (FAISS IndexFlatIP Top-K)"]
    G -- "oot (termasuk curhat non-warung)" --> J["Anti-OOT Guardrail + Soft Conversational Pivot"]
    I --> K["Groq LLM (openai/gpt-oss-20b) -> Fallback Gemini -> db_fallback"]
    J --> K
    H --> L["Simpan ke ChatLog (intent, confidence, sentiment, escalateToOwner)"]
    K --> L
    L --> M["Tampil di Pelanggan + Panel Monitoring /admin/chatbot & /admin/sentimen"]
```

---

## 4. Alur Data Science: Forecasting, Recommendation Engine, & Dasbor Analitik

```mermaid
flowchart LR
    A["Data Transaksi & Log Chat (Supabase / seed.ts 30 Hari)"] --> B["POST /api/recommendations (Next.js)"]
    B --> C["POST /api/v1/ai/recommendations (FastAPI ML)"]
    C --> D["forecasting_engine.py + forecast_model_best.joblib (Ridge Regression)"]
    D --> E["recommendation_engine.py (7 Business Rules + Market Basket)"]
    E --> F["Pop-up Insight Mingguan di Dashboard Owner (/admin)"]
    A --> G["data-science/streamlit/export_data.ts -> CSV"]
    G --> H["Dasbor Interaktif Streamlit (data-science/streamlit/app.py)"]
```
