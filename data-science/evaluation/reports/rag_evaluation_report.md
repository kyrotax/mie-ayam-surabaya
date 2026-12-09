# Laporan Evaluasi Sistem RAG Chatbot UMKM (FAISS + Embedding + Generation)

## 1. Arsitektur Komponen RAG

Sistem *Retrieval-Augmented Generation* (RAG) dibangun terintegrasi pada layanan FastAPI (`ml/app/rag/`) dan aplikasi Web/WhatsApp (`web/lib/whatsapp/index.ts`) tanpa tambahan biaya server:

1. **Knowledge Base Terstruktur (`ml/app/rag/knowledge/` & `knowledge_loader.py`):**
   - [`faq_kustomisasi.md`](../../../ml/app/rag/knowledge/faq_kustomisasi.md): Kehalalan (100% halal tanpa minyak babi/arak), kustomisasi (kuah dipisah, tanpa sawi/daun bawang/bawang goreng, level pedas/sambal pisah gratis), porsi & pesanan acara.
   - [`operational_hours.md`](../../../ml/app/rag/knowledge/operational_hours.md): Alamat lengkap warung di Sidoarjo, Google Maps, catatan jam operasional & fasilitas *dine-in*/*takeaway*.
   - [`order_guide.md`](../../../ml/app/rag/knowledge/order_guide.md): Format order WhatsApp (`0823-1919-5854`), GoFood/GrabFood/ShopeeFood, metode bayar (Tunai & QRIS), serta ketentuan katering/rombongan (`>20 porsi`, minimal H-1).
   - [`escalation_policy.md`](../../../ml/app/rag/knowledge/escalation_policy.md): SOP eskalasi keluhan pelanggan ke pemilik & ulasan Google Maps.
   - **`menu_catalog.md` Dinamis (`_build_menu_catalog_chunks`):** Dibentuk otomatis dari katalog aktif (`get_official_menu_specs()`) agar perubahan harga/menu dari `/api/v1/ai/catalog/sync` langsung memperbarui indeks vektor.
   - Total indeks aktif saat ini: **13 chunk** (`knowledge_hash: 3121f4e82ad27ee6b675d264`).

2. **Model Embedding Dual-Backend (`ml/app/rag/embedder.py`):**
   - **Utama (`gemini_embedding_001`):** Gemini Embedding API (`client.models.embed_content`, `768` dimensi L2-normalized) via SDK `google-genai` — bebas beban RAM PyTorch tambahan di VPS.
   - **Fallback Lokal (`tfidf_local`):** `FeatureUnion` (`word` n-gram `(1, 2)` + `char_wb` n-gram `(3, 5)`) + normalisasi dialek Suroboyoan (`5.126` dimensi L2-normalized) — otomatis aktif bila `GEMINI_API_KEY` kosong, offline, atau limit (`429`).

3. **Vector Database (`ml/app/rag/vector_store.py`):**
   - **FAISS (`faiss-cpu`, `faiss.IndexFlatIP`)** untuk pencarian *cosine similarity* persisten di `ml/data/rag_index/` (`index.faiss`, `chunks.json`, `backend_meta.json`, `tfidf_vectorizer.joblib`) dengan *auto-rebuild* saat hash knowledge base berubah serta penyaringan keselarasan *intent*.

4. **Model Generation & Grounding Live DB (`ml/app/rag/generator.py` & `web/lib/whatsapp/index.ts`):**
   - **Di `ml/` (`/api/v1/ai/chat`):** Intent Classifier → Anti-OOT Guardrail / Eskalasi Keluhan → FAISS Top-K Retrieval → Gemini Generation (atau fallback ringkasan chunk lokal).
   - **Di `web/` (Web Chat & WhatsApp):** Mengambil Top-K chunk via `/api/v1/ai/rag/retrieve` secara paralel dengan data real-time Prisma/Supabase (`loadLiveStoreGrounding()`) sebelum memanggil **Groq** (`openai/gpt-oss-20b`), **Gemini**, atau `db_fallback`.

---

## 2. Hasil Pengujian Retrieval FAISS (`Hit@1` & `Hit@3`)

Pengujian dijalankan langsung terhadap `FaissRagStore` pada kedua backend embedding (**6 skenario query UMKM**, `top_k=3`) dengan hasil aktual sebagai berikut:

### A. Backend Utama: `gemini_embedding_001` (`768` dimensi, FAISS `IndexFlatIP`)
- **Hit@1:** **`5/6` (`83.33%`)** | **Hit@3:** **`6/6` (`100.00%`)**

| Query Uji | Intent | Dokumen Target | Top-1 Terambil | Skor Top-1 | Top-3 Sources |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `"apakah mie ayamnya halal tanpa minyak babi?"` | `tanya_produk` | `faq_kustomisasi.md` | `faq_kustomisasi.md` | `0.9394` | `faq_kustomisasi.md`, `faq_kustomisasi.md`, `menu_catalog.md` |
| `"bisa minta kuah dipisah dan tanpa sawi?"` | `tanya_produk` | `faq_kustomisasi.md` | `faq_kustomisasi.md` | `0.9489` | `faq_kustomisasi.md`, `menu_catalog.md`, `faq_kustomisasi.md` |
| `"kalau pesan katering 25 porsi minimal kapan dan bayar qris?"` | `pemesanan` | `order_guide.md` | `order_guide.md` | `0.8545` | `order_guide.md`, `order_guide.md`, `faq_kustomisasi.md` |
| `"bisa order lewat gofood atau grabfood?"` | `pemesanan` | `order_guide.md` | `order_guide.md` | `0.9034` | `order_guide.md`, `order_guide.md`, `order_guide.md` |
| `"alamat warung dan lokasi dine in di mana?"` | `operasional` | `operational_hours.md` | `operational_hours.md` | `0.9328` | `operational_hours.md`, `operational_hours.md`, `order_guide.md` |
| `"harga mie ayam komplit berapa?"` | `tanya_produk` | `menu_catalog.md` | `faq_kustomisasi.md`* | `0.9453` | `faq_kustomisasi.md`, `menu_catalog.md`, `menu_catalog.md` |

*\*Catatan: chunk `faq_kustomisasi.md#3` juga memuat informasi harga resmi `Mie Ayam Komplit (Rp30.000)`, sementara `menu_catalog.md` terambil tepat di peringkat 2 dan 3.*

### B. Backend Fallback Offline: `tfidf_local` (`5.126` dimensi, FAISS `IndexFlatIP`)
- **Hit@1:** **`6/6` (`100.00%`)** | **Hit@3:** **`6/6` (`100.00%`)**

| Query Uji | Intent | Dokumen Target | Top-1 Terambil | Skor Top-1 | Top-3 Sources |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `"apakah mie ayamnya halal tanpa minyak babi?"` | `tanya_produk` | `faq_kustomisasi.md` | `faq_kustomisasi.md` | `0.5252` | `faq_kustomisasi.md`, `faq_kustomisasi.md`, `faq_kustomisasi.md` |
| `"bisa minta kuah dipisah dan tanpa sawi?"` | `tanya_produk` | `faq_kustomisasi.md` | `faq_kustomisasi.md` | `0.4581` | `faq_kustomisasi.md`, `faq_kustomisasi.md`, `faq_kustomisasi.md` |
| `"kalau pesan katering 25 porsi minimal kapan dan bayar qris?"` | `pemesanan` | `order_guide.md` | `order_guide.md` | `0.4026` | `order_guide.md`, `faq_kustomisasi.md`, `order_guide.md` |
| `"bisa order lewat gofood atau grabfood?"` | `pemesanan` | `order_guide.md` | `order_guide.md` | `0.4304` | `order_guide.md`, `order_guide.md`, `faq_kustomisasi.md` |
| `"alamat warung dan lokasi dine in di mana?"` | `operasional` | `operational_hours.md` | `operational_hours.md` | `0.3407` | `operational_hours.md`, `operational_hours.md`, `order_guide.md` |
| `"harga mie ayam komplit berapa?"` | `tanya_produk` | `menu_catalog.md` | `menu_catalog.md` | `0.3657` | `menu_catalog.md`, `faq_kustomisasi.md`, `menu_catalog.md` |

---

## 3. Verifikasi Integrasi, Keandalan & Anti-OOT Guardrail

- **Unit & Integration Tests (`ml/tests/test_rag.py`, `test_intent_chat.py`, `test_api.py`):**
  - Verifikasi penuh `python -m pytest -q` menghasilkan **`112 passed, 2 skipped`** (`24.80s`).
  - Memastikan fallback `gemini_embedding_001` → `tfidf_local` berjalan otomatis ketika kuota Gemini habis (`429`) / offline tanpa error dimensi FAISS.
  - Memastikan `/api/v1/ai/catalog/sync` otomatis memperbarui chunk `menu_catalog.md` dan me-rebuild index FAISS persisten.
  - Memastikan pertanyaan `keluhan` tetap memicu `escalate_to_owner=true` (arahan ulasan Google Maps) dan pertanyaan `oot` (termasuk *"jujur hari ini panasnya gaenak banget"*) tetap ditahan oleh Anti-OOT Guardrail tanpa menembak retrieval FAQ warung.
- **Integrasi End-to-End Web (`web/`):**
  - `npx tsc --noEmit` & `npm run build` lulus (exit code `0`).
  - Uji live `POST /api/chat` pada chat web menggabungkan status toko real-time DB (*tutup/buka* WIB) dengan chunk RAG (`minimal H-1`, `QRIS`, `100% halal`, `kuah dipisah & tanpa sawi`) melalui Groq (`replySource=groq`).
