# Data Dictionary: Customer Chat Intent Dataset

## 1. Ringkasan & Sumber Data
- **Nama Dataset:** `intent_dataset.csv`
- **Jumlah Sampel Unik:** 1.204 baris (gabungan bersih dari dataset `data-science/dataset/chat/` dan `ml-chatbot/dataset/` serta perluasan *hard negatives* WhatsApp/IG/TikTok, pertanyaan pembuka umum pengunjung baru untuk `tanya_produk`, variasi Suroboyoan/Jawa, batas `oot` curhat cuaca/macet bernada negatif, serta OOT yang menyebut kata `jualan`/`mie`/`menu`/`warung`/`toko`, telah melalui deduplikasi exact/near-duplicate setelah normalisasi spasi, tanda baca, singkatan chat, dan dialek Suroboyoan, serta penyelarasan 5 kelas kanonik).
- **Tujuan:** Pelatihan model klasifikasi intent chatbot layanan otomatis WhatsApp & Web UMKM Mie Ayam Surabaya.
- **Karakteristik Sumber:** Data percakapan pelanggan warung makan lokal di Surabaya/Sidoarjo yang memuat Bahasa Indonesia informal, pesan singkat 1–3 kata, *typo* ringan WhatsApp, singkatan chat (`mak`, `mp`, `mb`, `brp`, `skrg`, `dmn`, `bgt`, `psn`, `tf`, `norek`, `knp`, `orderan`, `orderanku`), pertanyaan pembuka umum pengunjung baru (`jualan apa`, `sedia apa saja`, `warung/toko apa`, `yang paling laris`, `rekomendasi`), dan dialek Suroboyoan (`bukak`, `prei`, `piro`, `rego`/`regane`/`regone`/`hargane`, `suwe`/`suwi`, `pol`, `nang ndi`/`nangdi`, `ndik`, `onok`, `isok`, `wes`, `rek`, `cak`, `piye`, `tuku`, `dodolan`, `wae`/`ae`, `teko`, `mambu`, `kecut`, `gede`, `atos`, `blas`).
- **Keterbatasan (Data Limitations):** Data tidak mencakup *typo* ekstrem multi-karakter atau percakapan multi-kalimat panjang dengan dua intent dominan sekaligus dalam satu pesan.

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
| **`tanya_produk`** | Pertanyaan seputar daftar menu, varian hidangan (mie, bakso, pangsit, ceker, minuman), topping, harga menu, promo/diskon per jumlah beli, kustomisasi hidangan (kuah dipisah, tanpa sayur/micin, level pedas), porsi, kehalalan, bahan, serta ketersediaan stok menu. | Grounded reply menggunakan katalog menu resmi (`menu_catalog.md`) / LLM dengan data DB real-time. |
| **`pemesanan`** | Niat/cara order makanan (dine-in, bungkus/take-away, delivery/pesan antar, GoFood/GrabFood/ShopeeFood), ongkir pengiriman, booking meja/acara/catering, serta metode & nomor rekening pembayaran (QRIS/Transfer/COD). | Panduan alur pemesanan resmi warung via WhatsApp / Ojol (`order_guide.md`). |
| **`operasional`** | Pertanyaan jam buka/tutup harian, hari libur/tanggal merah, status buka/tutup saat ini, alamat lengkap, patokan lokasi/rute/Google Maps, cabang, serta fasilitas fisik warung (parkir, AC/outdoor, toilet/mushola, antrian dine-in). | Grounded reply jadwal & lokasi operasional warung (`operational_hours.md`) / DB `StoreStatus` & `OperatingSchedule`. |
| **`keluhan`** | Komplain atau keluhan pelanggan terkait keterlambatan pesanan, pesanan salah/kurang/ketukar, kualitas hidangan (dingin, basi, asin, kurang matang, higienitas), pelayanan, atau selisih pembayaran/kembalian. | **Eskalasi ke Pemilik Usaha** (`escalate_to_owner = true`) & respon permohonan maaf. |
| **`oot`** | Sapaan umum (*greeting*), ucapan terima kasih/basa-basi tanpa konteks transaksi, atau pertanyaan di luar topik bisnis warung (*out-of-topic* seperti cuaca, politik, kode Python, resep rahasia, lowongan kerja, dll.). | Respon sapaan ramah atau penolakan sopan sesuai Guardrail Anti-OOT (`guardrail_policy.md`). |

---

## 4. Distribusi Kelas & Mitigasi Ketidakseimbangan

| Kelas Intent | Jumlah Sampel Unik | Persentase |
| :--- | :---: | :---: |
| `oot` | 261 | 21.68% |
| `tanya_produk` | 242 | 20.10% |
| `operasional` | 239 | 19.85% |
| `pemesanan` | 234 | 19.44% |
| `keluhan` | 228 | 18.94% |
| **Total** | **1.204** | **100.00%** |

Ketimpangan kelas minor yang tersisa ditangani dengan `class_weight="balanced"`, fitur gabungan `FeatureUnion` (`word` n-gram `1–2` + `char_wb` n-gram `3–5`), serta evaluasi berbasis **Macro F1-Score**, **Stratified 5-Fold CV**, dan **80/20 Stratified Holdout Test Split** tanpa kebocoran fitur (`TfidfVectorizer` / `FeatureUnion` hanya di-fit pada data latih).
