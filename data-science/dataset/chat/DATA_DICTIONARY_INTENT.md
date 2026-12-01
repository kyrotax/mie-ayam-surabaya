# Data Dictionary: Customer Chat Intent Dataset

## 1. Ringkasan & Sumber Data
- **Nama Dataset:** `intent_dataset.csv`
- **Jumlah Sampel Unik:** 551 baris (gabungan bersih dari dataset `data-science/dataset/chat/` dan `ml-chatbot/dataset/`, telah melalui deduplikasi exact/near-duplicate setelah normalisasi spasi, tanda baca, dan dialek Suroboyoan, serta penyelarasan 5 kelas kanonik).
- **Tujuan:** Pelatihan model klasifikasi intent chatbot layanan otomatis WhatsApp & Web UMKM Mie Ayam Surabaya.
- **Karakteristik Sumber:** Data percakapan pelanggan warung makan lokal di Surabaya/Sidoarjo yang memuat Bahasa Indonesia informal, singkatan chat (`mak`, `mp`, `mb`, `brp`, `skrg`, `dmn`, `bgt`), dan dialek Suroboyoan (`bukak`, `prei`, `piro`, `rego`/`regane`, `suwe`/`suwi`, `pol`, `nang ndi`, `onok`, `isok`, `wes`, `rek`, `cak`).
- **Keterbatasan (Data Limitations):** Data tidak mencakup seluruh variasi salah ketik (*typo*) ekstrem atau percakapan multi-kalimat panjang dengan topik campuran dalam satu pesan.

---

## 2. Struktur Kolom (Fitur & Target)

| Nama Kolom | Tipe Data | Deskripsi | Contoh Nilai |
| :--- | :--- | :--- | :--- |
| `text` | `String` | Kalimat atau teks pesan masuk dari pelanggan via WhatsApp/chat. | `"mak brp harganya"` |
| `intent` | `String (Kategorikal)` | Label kelas intent tujuan pesan pelanggan (Target Variabel, 5 kelas kanonik). | `tanya_produk`, `pemesanan`, `operasional`, `keluhan`, `oot` |

---

## 3. Definisi Label Kelas Intent (5 Kelas Kanonik)

| Label Intent | Definisi Ruang Lingkup | Tindakan Sistem (Routing) |
| :--- | :--- | :--- |
| **`tanya_produk`** | Pertanyaan seputar daftar menu, varian hidangan (mie, bakso, pangsit, ceker, minuman), topping, harga menu, porsi, kehalalan, bahan, level pedas, serta ketersediaan stok menu. | Grounded reply menggunakan katalog menu resmi (`menu_catalog.md`) / LLM dengan data DB real-time. |
| **`pemesanan`** | Niat/cara order makanan (dine-in, bungkus/take-away, delivery/pesan antar, GoFood/GrabFood/ShopeeFood), ongkir pengiriman, booking meja/acara/catering, serta metode & nomor rekening pembayaran (QRIS/Transfer/COD). | Panduan alur pemesanan resmi warung via WhatsApp / Ojol (`order_guide.md`). |
| **`operasional`** | Pertanyaan jam buka/tutup harian, hari libur/tanggal merah, status buka/tutup saat ini, alamat lengkap, patokan lokasi/rute/Google Maps, cabang, serta fasilitas fisik warung (parkir, AC/outdoor, toilet/mushola, antrian dine-in). | Grounded reply jadwal & lokasi operasional warung (`operational_hours.md`) / DB `StoreStatus` & `OperatingSchedule`. |
| **`keluhan`** | Komplain atau keluhan pelanggan terkait keterlambatan pesanan, pesanan salah/kurang/ketukar, kualitas hidangan (dingin, basi, asin, kurang matang, higienitas), pelayanan, atau selisih pembayaran/kembalian. | **Eskalasi ke Pemilik Usaha** (`escalate_to_owner = true`) & respon permohonan maaf. |
| **`oot`** | Sapaan umum (*greeting*), ucapan terima kasih/basa-basi tanpa konteks transaksi, atau pertanyaan di luar topik bisnis warung (*out-of-topic* seperti cuaca, politik, kode Python, resep rahasia, lowongan kerja, dll.). | Respon sapaan ramah atau penolakan sopan sesuai Guardrail Anti-OOT (`guardrail_policy.md`). |

---

## 4. Distribusi Kelas & Mitigasi Ketidakseimbangan

| Kelas Intent | Jumlah Sampel Unik | Persentase |
| :--- | :---: | :---: |
| `tanya_produk` | 124 | 22.50% |
| `oot` | 120 | 21.78% |
| `keluhan` | 110 | 19.96% |
| `pemesanan` | 99 | 17.97% |
| `operasional` | 98 | 17.79% |
| **Total** | **551** | **100.00%** |

Ketimpangan kelas minor yang tersisa ditangani dengan `class_weight="balanced"` pada model baseline/SVM serta evaluasi berbasis **Macro F1-Score**, **Stratified K-Fold CV**, dan **80/20 Stratified Holdout Test Split** tanpa kebocoran fitur (`TfidfVectorizer` hanya di-fit pada data latih).
