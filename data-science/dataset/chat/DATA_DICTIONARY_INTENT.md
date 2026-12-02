# Data Dictionary: Customer Chat Intent Dataset

## 1. Ringkasan & Sumber Data
- **Nama Dataset:** `intent_dataset.csv` (`ml-chatbot/dataset/intent_dataset.csv`)
- **Tujuan:** Pelatihan model klasifikasi intent chatbot layanan otomatis WhatsApp & Web Chat UMKM Mie Ayam Surabaya.
- **Karakteristik Sumber:** Data sintetis realistis dan kurasi percakapan pelanggan warung makan lokal di Sidoarjo/Surabaya, memuat dialek Suroboyoan, singkatan percakapan (*slang*), *typo* wajar WhatsApp, serta *hard negatives* untuk membatasi tumpang tindih antar-intent.
- **Keterbatasan (Data Limitations):** Tidak mencakup seluruh variasi *typo* ekstrem atau bahasa daerah tanpa padanan Indonesia. Kalimat campuran dua topik diprioritaskan ke intent aksi/eskalasi yang paling kritis (mis. `keluhan` > `pemesanan` > `operasional` > `tanya_produk` > `oot`).

---

## 2. Struktur Kolom (Fitur & Target)

| Nama Kolom | Tipe Data | Deskripsi | Contoh Nilai |
| :--- | :--- | :--- | :--- |
| `text` | `String` | Kalimat atau teks pesan masuk dari pelanggan via WhatsApp/web chat. | `"kak mie ayam komplit seporsi berapa ya?"` |
| `intent` | `String (Kategorikal)` | Label kelas intent tujuan pesan pelanggan (Target Variabel, 5 kelas). | `tanya_produk`, `pemesanan`, `operasional`, `keluhan`, `oot` |

---

## 3. Definisi & Batas Tegas Label Kelas Intent (5 Kelas)

| Label Intent | Definisi Ruang Lingkup & Aturan Batas Tegas | Tindakan Sistem (Routing) |
| :--- | :--- | :--- |
| **`tanya_produk`** | Pertanyaan seputar daftar menu, varian hidangan, harga satuan, kehalalan, bahan/topping, tingkat kepedasan, ukuran porsi, estimasi waktu penyajian, **kustomisasi menu** (*"bisa minta kuah dipisah tidak?"*, *"kalau pesan mie ayam tanpa sayur bisa?"*), serta **tanya promo/diskon/potongan harga grosir** (*"kalau beli 10 porsi ada potongan harga?"*). **Catatan:** Pertanyaan netral yang memakai kata sensitif seperti *"pedas banget tidak?"*, *"lama tidak bikinnya?"*, atau *"porsinya banyak atau sedikit?"* masuk `tanya_produk`, **bukan** `keluhan`. | Jawaban katalog menu / RAG / LLM tergrounded katalog toko. |
| **`pemesanan`** | **Khusus** untuk niat langsung melakukan order atau pertanyaan tentang **alur/cara/metode pemesanan & pembayaran**: pesan makan di tempat/bungkus/takeaway/delivery, tambah/ubah pesanan aktif, reservasi acara/katering, serta cara order via WhatsApp/GoFood/QRIS/transfer. **Bukan** sekadar tanya apakah menu bisa dikustomisasi atau ada diskon. | Panduan alur pemesanan resmi warung via WA / Ojol / Format order. |
| **`operasional`** | Pertanyaan khusus tentang **jam buka/tutup warung, status buka/libur hari ini/besok/hari tertentu, serta lokasi/alamat/rute/Google Maps** warung Mie Ayam Surabaya. | Jawaban jam operasional & lokasi real-time dari database toko. |
| **`keluhan`** | Komplain nyata atau ketidakpuasan pelanggan terkait keterlambatan pesanan yang sudah dipesan, salah menu, kualitas hidangan (kuah dingin, mie lembek/basi, terlalu asin/kotor), kekeliruan kembalian kasir, atau higienitas. | **Eskalasi ke Pemilik Usaha** (`escalate_to_owner = true`) & respon permohonan maaf. |
| **`oot`** | Sapaan umum polos (*"halo min"*, *"malam kakak"*, *"pagi kak"*), ucapan terima kasih/pamit, serta pertanyaan di luar topik bisnis/operasional warung (*out-of-topic*: cuaca Surabaya/Sidoarjo hari ini atau besok, resep rahasia, politik, coding, hiburan), **termasuk** yang mengandung kata waktu atau kota (*"ramalan cuaca surabaya besok cerah atau hujan"*). | Respon sapaan ramah atau penolakan sopan sesuai Guardrail Anti-OOT. |

---

## 4. Aturan Audit & Kualitas Dataset
1. **Unik & Bebas Duplikasi:** Setiap baris `text` (setelah *lowercase* & *strip*) harus unik.
2. **Pemisahan `tanya_produk` vs `pemesanan`:**
   - Memuat kata `"pesan"` / `"beli"` / `"minta"` **tetapi** menanyakan ketersediaan, kustomisasi (*kuah dipisah*, *tanpa sayur*), atau potongan harga → **`tanya_produk`**.
   - Menyatakan niat membeli/order (*"mau pesan 2 porsi"*, *"order mie ayam 1"*) atau menanyakan mekanisme order/bayar (*"cara pesan"*, *"bisa bayar QRIS?"*) → **`pemesanan`**.
3. **Pemisahan `oot` vs `operasional`:**
   - Kata waktu/kota (*"malam"*, *"besok"*, *"hari ini"*, *"surabaya"*, *"sidoarjo"*) tanpa konteks buka/tutup/alamat warung → **`oot`**.
4. **Pemisahan `tanya_produk` vs `keluhan`:**
   - Pertanyaan netral tentang rasa/pedas/porsi/durasi masak sebelum atau tanpa komplain → **`tanya_produk`**.
5. **Distribusi Kelas:** Seimbang (~180–200 sampel per kelas, total ~900–1.000 sampel unik) dan dilatih dengan TF-IDF (1,2-gram) + `LinearSVC` terkalibrasi (`CalibratedClassifierCV`).
