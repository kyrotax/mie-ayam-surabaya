# Data Dictionary: Customer Sentiment Dataset (`C15`)

## 1. Ringkasan & Sumber Data
- **Nama Dataset:** `sentiment_dataset.csv`
- **Lokasi:** `data-science/dataset/chat/sentiment_dataset.csv`
- **Jumlah Sampel Unik:** `326` baris unik ternormalisasi (bebas duplikasi exact maupun setelah `normalize_text`, bebas *data leakage*).
- **Tujuan:** Pelatihan model klasifikasi sentimen 2 kelas (`positif` dan `negatif`) untuk memantau ulasan pelanggan dan log percakapan Web/WhatsApp pada panel `/admin/sentimen`, badge sentimen `/admin/chatbot`, serta guardrail eskalasi konteks keluhan (`hasStoreComplaintContext`) pada chatbot Mie Ayam Surabaya.
- **Sumber & Karakteristik Data:** Data teks kurasi internal domain kuliner UMKM Mie Ayam Surabaya yang merepresentasikan ulasan pelanggan dan pesan chat berbahasa Indonesia santai, singkatan WhatsApp, serta dialek Suroboyoan/Jawa Timur (misalnya: *gurih pol*, *porsine akeh*, *regane murah*, *suwe pol*, *kuah adem*, *keasinan*).
- **Keterbatasan (Data Limitations):**
  1. Ukuran sampel masih moderat (`326` teks unik), sehingga kalimat sarkasme kompleks atau ulasan panjang dengan sentimen campuran (*mixed sentiment*) berpotensi memiliki skor kepercayaan lebih rendah.
  2. Skema label bersifat biner (`positif` / `negatif`) dan belum memisahkan kelas `netral` secara eksplisit. Oleh karena itu, integrasi pada chatbot menggabungkan skor sentimen dengan konteks produk/warung (`hasStoreComplaintContext`) agar curhat negatif di luar topik warung tidak salah dieskalasi sebagai keluhan.

---

## 2. Struktur Kolom

| Nama Kolom | Tipe Data | Deskripsi | Contoh Nilai |
| :--- | :--- | :--- | :--- |
| `text` | `String` | Teks ulasan atau pesan pelanggan berbahasa Indonesia informal / dialek Suroboyoan. | `"Mienya kenyal, kuah kaldunya gurih harum pol!"` |
| `sentiment` | `String (Kategorikal)` | Label kelas sentimen target (`positif` atau `negatif`). | `positif`, `negatif` |

---

## 3. Distribusi Kelas & Pembagian Data

Pembagian data dilakukan oleh [`data-science/evaluation/train_sentiment.py`](../../evaluation/train_sentiment.py) dengan *Stratified 80/20 Split* (`random_state=42`) setelah normalisasi teks (`ml/app/classifier/normalize.py`) dan deduplikasi `clean_text`:

| Kelas Sentimen | Total Sampel Unik | Proporsi | Train Split (80%) | Held-Out Test Split (20%) |
| :--- | :---: | :---: | :---: | :---: |
| `negatif` | `166` | `50.92%` | `132` | `34` |
| `positif` | `160` | `49.08%` | `128` | `32` |
| **Total** | **`326`** | **`100.00%`** | **`260`** | **`66`** |

---

## 4. Cara Penggunaan oleh Tim ML & Full-Stack

1. **Pelatihan & Evaluasi Ulang (ML / DS):**
   ```bash
   python data-science/evaluation/train_sentiment.py
   ```
   Menghasilkan artefak `ml/app/classifier/sentiment_model.joblib`, salinan arsip `data-science/models/sentiment_model.joblib`, dan laporan evaluasi `data-science/evaluation/reports/sentiment_evaluation_report.md`.
2. **Konsumsi API di FastAPI (`ml/`):**
   - `POST /api/v1/ai/sentiment` (prediksi satu teks)
   - `POST /api/v1/ai/sentiment/batch` (prediksi batch)
   - Status kesiapan model dilaporkan melalui `GET /health` (`sentiment_ready`).
3. **Konsumsi di Web (`web/`):**
   - Halaman `/admin/sentimen` (`/api/admin/sentiment`), badge & filter sentimen pada `/admin/chatbot`, penyimpanan kolom `ChatLog.sentiment` & `sentimentConfidence`, serta fallback keyword lokal di `web/lib/whatsapp/sentiment-fallback.ts` apabila layanan ML tidak aktif.
