# Panduan Penggunaan Aplikasi Mie Ayam Surabaya

Panduan ini disusun sesuai antarmuka dan rute aktual pada aplikasi web (`web/`) dan layanan ML FastAPI (`ml/`) untuk tiga peran pengguna utama: **Pelanggan**, **Kasir / Admin**, dan **Pemilik UMKM (Owner)**.

---

## 1. Ringkasan Akses & Hak Peran

| Peran | Titik Masuk | Kemampuan Utama |
| :--- | :--- | :--- |
| **Pelanggan** | `/` (Publik, tanpa login) | Cek status buka/tutup warung real-time (WIB), jelajahi menu & harga (`/menu`), lihat lokasi & jam buka (`/lokasi`, `/tentang`), susun pesanan lewat keranjang WhatsApp, atau bertanya ke chatbot (`ChatWidget`). |
| **Kasir / Admin** | `/admin/login` (Akun peran `admin`) | Ringkasan operasional harian (`/admin`), catat pesanan via foto nota OCR (`/admin/pesanan/baru`) & input manual (`/admin/pesanan/manual/review`), review & koreksi nota (`/admin/pesanan/[id]/review`), riwayat pesanan (`/admin/pesanan`), buka/tutup toko & kalender libur (`/admin/toko`), pantau & tangani pesan otomatis/eskalasi (`/admin/chatbot`), lihat & uji sentimen ulasan/chat (`/admin/sentimen`), dan ubah profil pribadi (`/admin/akun`). |
| **Pemilik UMKM (Owner)** | `/admin/login` (Akun peran `owner`) | Seluruh akses Kasir/Admin ditambah: pop-up **Insight Mingguan** (`/admin`), **Laporan Penjualan & Ekspor CSV/Cetak** (`/admin/laporan`), **Kelola Menu, Harga, Stok & Alias Nota** (`/admin/menu`), **Pengaturan** (`/admin/pengaturan`), **Konten Situs Publik** (`/admin/konten`), **Manajemen Akun Staf** (`/admin/pengguna`), serta **Kurasi OCR & Active Learning** (`/admin/kurasi-ocr`). |

> [!NOTE]
> Jika akun peran `admin` mencoba membuka halaman khusus Owner (`/admin/laporan`, `/admin/pengaturan`, `/admin/konten`, `/admin/kurasi-ocr`, atau `/admin/pengguna`), sistem akan membatasi akses melalui guard peran (`web/lib/admin/permissions.ts`) dan menampilkan halaman `/admin/akses-ditolak`.

---

## 2. Panduan untuk Pelanggan (Situs Publik)

Akses situs publik melalui browser desktop maupun ponsel di `https://www.mieayamsurabaya.web.id/` (atau `http://localhost:3000` saat dijalankan lokal).

### A. Mengecek Status Warung, Lokasi, dan Menu
1. Buka beranda (`/`). Periksa indikator status **Buka** atau **Tutup** real-time (mengikuti zona waktu **WIB** dan status operasional toko).
2. Gunakan navigasi untuk membuka **Menu** (`/menu`), **Tentang** (`/tentang`), atau **Lokasi** (`/lokasi`, lengkap dengan alamat Taman Pinang Indah, Sidoarjo, jadwal buka harian, dan peta Google Maps).
3. Pada bagian menu di beranda, gunakan filter kategori (**Semua**, **Mie**, **Minuman**) untuk menyaring hidangan dan melihat harga serta deskripsi tiap menu.

### B. Memesan Melalui Keranjang WhatsApp atau GoFood
1. Tekan tombol tambah (`+`) pada menu yang diinginkan. Bilah ringkasan pesanan di bagian bawah layar akan menampilkan jumlah item dan total harga.
2. Tekan **Lihat pesanan** untuk membuka laci keranjang (`CartDrawer`).
3. Atur jumlah porsi (`+` / `-`), lalu lengkapi formulir pesanan:
   - **Nama pemesan** (wajib diisi).
   - **Cara makan**: pilih *Makan di tempat* atau *Bungkus*.
   - **Jam datang** (opsional; harus dalam jam operasional warung).
   - **Catatan** (opsional, misalnya: *kuah dipisah*, *tanpa sawi*, *sambal dipisah*).
4. Tekan tombol kirim untuk membuka WhatsApp dengan format pesan pesanan yang sudah terisi otomatis, lalu kirim pesan ke nomor warung.
5. Untuk layanan pesan antar ojek daring, gunakan tautan **GoFood** yang tersedia di halaman publik.

### C. Menggunakan Asisten Chat Web (`ChatWidget`)
1. Klik tombol chat di sudut kanan bawah halaman publik untuk membuka `ChatWidget`.
2. Anda dapat memilih tombol cepat (**Jam buka**, **Menu & harga**, **Lokasi**) atau mengetik pertanyaan bebas dalam Bahasa Indonesia santai maupun dialek Suroboyoan (contoh: *"mie ayam komplit piro?"*, *"bisa kuah pisah tanpa sawi?"*, *"halal nggak kak?"*).
3. Chatbot menjawab berdasarkan data live warung (status buka/tutup & harga terbaru) dan basis pengetahuan FAQ (RAG FAISS), serta menyimpan memori percakapan sementara hingga **8 pesan terakhir** dalam sesi aktif (hilang otomatis saat halaman di-refresh atau tab ditutup).
4. Jika Anda menyampaikan keluhan pesanan atau layanan, sistem akan menandai pesan untuk eskalasi ke pemilik usaha dan menyertakan tautan tindak lanjut. Pertanyaan di luar topik warung (misalnya cuaca, pemrograman, atau resep rahasia) akan ditolak secara sopan dan diarahkan kembali ke menu warung.

---

## 3. Panduan untuk Kasir / Admin

### A. Masuk dan Keluar Panel Admin
1. Buka `/admin` atau `/admin/login`.
2. Masukkan **Email** dan **Kata sandi** akun staf yang didaftarkan oleh Owner, lalu tekan **Masuk sebagai Owner / Admin**.
3. Di komputer atau ponsel bersama, selalu tekan **Keluar dari panel** pada bagian bawah sidebar setelah selesai bertugas.

### B. Mencatat Pesanan dari Foto Nota (`/admin/pesanan/baru`)
1. Pilih menu **Catat pesanan** (`/admin/pesanan/baru`) di sidebar atau tombol cepat di beranda admin.
2. Siapkan nota tulisan tangan dengan memperhatikan tiga panduan pemotretan:
   - **Posisi tegak lurus**: seluruh isi nota terlihat utuh dari jarak sedang agar baris tidak terpotong.
   - **Cahaya merata**: hindari bayangan tangan/ponsel menutupi tulisan tinta.
   - **Kode singkatan resmi**: sertakan angka porsi (`1` sampai `5`) di kiri singkatan menu resmi: `MA` (Mie Ayam Original), `MP` (Mie Ayam Pangsit), `MB` (Mie Ayam Bakso), `MK` (Mie Ayam Komplit), `Es Teh`, `Teh Hangat`, `Es Teler`, dan `Air Mineral`.
3. Pilih **Ambil foto** (kamera langsung) atau **Pilih berkas** / seret file ke area unggah (format **JPG, PNG, WebP, atau HEIC**, maksimal **10 MB**).
4. Periksa pratinjau foto. Jika foto miring, gunakan tombol **Putar kiri** atau **Putar kanan** (90 derajat), atau tekan **Ganti foto**.
5. Tekan **Baca catatan**. Sistem akan mengirim foto ke endpoint `/api/orders/extract` -> layanan ML `/api/v1/ai/ocr-recap` dan menampilkan indikator pemrosesan.
   - Foto nota **tidak** disimpan permanen ke Supabase Storage (`photo_url = null` saat transaksi disimpan); pratinjau terkompresi disimpan sementara secara lokal di browser untuk keperluan pengecekan di halaman Review.

### C. Memeriksa dan Mengoreksi Hasil Pemindaian (`/admin/pesanan/[id]/review`)
Setelah pemindaian selesai, aplikasi membuka halaman **Periksa hasil catatan** (`/admin/pesanan/[id]/review`).
1. **Periksa Banner Peringatan**: jika muncul banner **Perlu Tinjauan Manual (`perlu_tinjauan_manual`)**, periksa secara khusus baris yang ditandai:
   - Baris yang **belum cocok dengan menu resmi** (*unmatched* / tertolak).
   - Baris dengan tingkat keyakinan (*confidence*) **di bawah 80%**.
   - Baris yang dibantu oleh **Gemini fallback** atau kondisi foto kosong/buram.
2. **Bandingkan dengan Foto Nota Asli**: gunakan toolbar di panel *Foto Catatan Asli* untuk memperjelas tampilan foto tanpa mengubah file asli: **Terang (Brightness)**, **Exposure**, **Kontras**, **Tajam (Sharpness)**, **Crop**, **Putar kiri/kanan**, **Perbesar/Perkecil (Zoom)**, dan **Reset**.
3. **Koreksi Daftar Item**:
   - Pilih menu resmi yang benar pada dropdown menu jika hasil OCR keliru.
   - Ubah jumlah porsi dengan stepper (`-` / `+`) dan tambahkan catatan khusus bila perlu (misalnya: *tanpa sawi*, *pedas*).
   - Gunakan **Tambah Item** jika ada baris pesanan pada nota yang terlewat oleh OCR.
   - Gunakan ikon hapus (tempat sampah) untuk menghapus baris noise/coretan yang bukan pesanan.
4. **Simpan Pesanan**: pastikan total estimasi pembayaran sesuai, minimal ada 1 baris valid, dan seluruh baris telah terpetakan ke menu resmi, lalu tekan **Simpan pesanan**.
   - Setelah tersimpan, sistem membuka detail transaksi (`/admin/pesanan/[id]`).
   - Setiap koreksi kasir pada baris hasil OCR (perubahan menu, perubahan qty, atau penghapusan baris noise) otomatis dikirim secara non-blocking ke ruang karantina *active learning* (`feedback_staging`) agar dapat dikurasi Owner di `/admin/kurasi-ocr`. Item yang ditambahkan lewat **Tambah Item** dikecualikan otomatis karena tidak memiliki *bounding box* crop pada nota.

### D. Penanganan Kegagalan OCR & Input Manual (`/admin/pesanan/manual/review`)
Ikuti langkah pemulihan berikut jika terjadi kendala saat memindai nota:

| Kendala yang Terjadi | Tindakan yang Harus Dilakukan Kasir |
| :--- | :--- |
| **Kamera tidak terbuka atau berkas ditolak** | Izinkan akses kamera pada browser atau pilih **Pilih berkas**. Pastikan format file JPG, PNG, WebP, atau HEIC dengan ukuran maksimal 10 MB. |
| **Hasil pembacaan OCR lokal kurang akurat / banyak baris ragu** | Di halaman Review (`/admin/pesanan/[id]/review`), tekan **Baca Ulang** untuk memindai ulang via OCR lokal, atau tekan **Baca Ulang dengan Gemini** (Stage 3 fallback, dibatasi kuota harian `20` panggilan dan memanfaatkan cache harian untuk foto yang sama). Jika masih buram, tekan **Foto Ulang**. |
| **Foto terlalu buram, nota tidak terbaca (0 baris), atau layanan ML FastAPI tidak terjangkau** | Jangan menunggu antrean kasir terhambat. Tekan tombol **Input manual tanpa foto** (tersedia di bagian atas `/admin/pesanan/baru`, di banner error, dan di layar *Ekstraksi Catatan Gagal*), atau buka `/admin/pesanan` lalu pilih **Input manual**. |
| **Mencatat pesanan sepenuhnya manual** | Pada halaman **`/admin/pesanan/manual/review`** (*Input pesanan manual*), pilih menu dari katalog, atur jumlah porsi, tambahkan catatan bila perlu, gunakan **Tambah Item** untuk item berikutnya, periksa total otomatis, lalu tekan **Simpan pesanan**. |
| **Tombol Simpan pesanan belum aktif / ditolak saat klik** | Pastikan minimal terdapat 1 baris item, setiap baris sudah dipetakan ke menu resmi katalog, dan jumlah porsi minimal `1`. Hapus baris yang tidak valid. |

### E. Riwayat Pesanan, Status Toko, Pesan Otomatis, dan Sentimen
- **Riwayat Pesanan (`/admin/pesanan` & `/admin/pesanan/[id]`)**: cari berdasarkan nomor pesanan atau nama menu, filter berdasarkan sumber (**Foto** / **Manual**), urutkan kolom, buka detail pesanan (mendukung tombol navigasi sebelumnya/berikutnya serta gestur *swipe* di ponsel), hapus transaksi jika diperlukan, atau ekspor riwayat ke CSV.
- **Toko dan Jadwal (`/admin/toko`)**:
  - Tekan **Tutup warung sementara**, pilih alasan penutupan, isi perkiraan buka kembali, lalu konfirmasi. Perubahan langsung menyinkronkan badge status publik dan jawaban chatbot.
  - Tekan **Buka warung kembali** saat warung mulai melayani lagi.
  - Atur jadwal libur tanggal tertentu melalui **Kalender operasional** (mode pilih beberapa tanggal atau rentang tanggal).
- **Pesan Otomatis & Log Chat (`/admin/chatbot`)**:
  - Tab **Riwayat pesan**: pantau seluruh chat Web & WhatsApp lengkap dengan filter status (*Semua*, *Eskalasi*, *Belum selesai*, *Selesai*), filter intent (5 kelas), serta filter & badge sentimen (*Positif* / *Negatif*). Klik keluhan tereskalasi untuk melihat detail, buka tautan WhatsApp pelanggan bila tersedia, lalu tekan **Tandai selesai** setelah ditangani.
  - Tab **Saat warung tutup**: ubah template balasan tutup memakai variabel `{alasan}` dan `{jam_buka_kembali}`, atur jeda balasan per nomor, lihat pratinjau WhatsApp, lalu simpan.
  - Tab **Jawaban umum (FAQ)**: tambah, ubah, aktifkan/nonaktifkan, atau hapus entri FAQ.
- **Sentimen Ulasan (`/admin/sentimen`)**:
  - Pantau ringkasan persentase sentimen **Positif** vs **Negatif** pada tab *Ulasan Pelanggan* dan *Log Chat*, serta indikator sumber model (*FastAPI ML Aktif* atau *Fallback Lokal*).
  - Gunakan formulir **Uji coba klasifikasi sentimen** (atau klik tombol *Contoh 1–3*) untuk menguji klasifikasi sentimen teks bebas berbahasa Indonesia / dialek Suroboyoan secara langsung.

---

## 4. Panduan Khusus Pemilik UMKM (Owner)

Selain seluruh operasional kasir di atas, akun **Owner** memiliki akses ke modul strategis dan tata kelola berikut:

### A. Ringkasan & Pop-up Insight Mingguan (`/admin`)
- Beranda `/admin` menampilkan omzet & pesanan hari ini, tren 30 hari, antrean review, serta tombol **Insight Mingguan**.
- Pop-up *Insight Mingguan* mengambil rekomendasi bisnis terstruktur dari layanan ML/Data Science (`/api/recommendations` -> `/api/v1/ai/recommendations`) berbasis model *Ridge Regression* dan 7 aturan bisnis (permintaan tinggi/rendah/stabil, tren pendapatan, menu yang perlu evaluasi + rekomendasi bundling *Market Basket*, lonjakan akhir pekan, kesiapan jam sibuk WIB, dan peluang chat saat tutup).

### B. Laporan Penjualan (`/admin/laporan`)
1. Buka **Laporan penjualan** (`/admin/laporan`).
2. Pilih rentang waktu **7 hari**, **14 hari**, atau **30 hari**.
3. Tinjau estimasi omzet, total transaksi, porsi terjual, pesan saat tutup, rata-rata nilai transaksi, grafik tren pesanan, daftar menu terlaris, grafik kepadatan jam pemesanan (09.00–21.00 WIB), dan tabel ringkasan harian.
4. Tekan **Ekspor CSV** untuk mengunduh ringkasan harian dalam format `.csv`, atau tekan **Cetak** untuk mencetak / menyimpan ke PDF.

### C. Menu & Harga (`/admin/menu`)
- Tambah, ubah, atau hapus menu makanan dan minuman, atur harga satuan, status ketersediaan (*Tersedia* / *Habis*), serta **Alias / singkatan catatan** (misalnya `MA`, `MP`, `MB`, `MK`) agar pencocokan OCR dan katalog chatbot selalu sinkron.

### D. Pengaturan (`/admin/pengaturan`), Konten Situs (`/admin/konten`), & Akun Staf (`/admin/pengguna`)
- **Konten situs publik (`/admin/konten`)**: ubah sambutan beranda, foto galeri & teks alternatif, cerita warung, alamat, nomor WhatsApp, dan tautan Google Maps disertai pratinjau langsung (*live preview iframe*).
- **Manajemen akun staf (`/admin/pengguna`)**: tambah akun Admin/Kasir baru, reset kata sandi, atau aktifkan/nonaktifkan akses staf.
- **Akun saya (`/admin/akun`)**: ubah nama tampilan, foto profil, dan kata sandi akun sendiri.

### E. Kurasi OCR & Active Learning (`/admin/kurasi-ocr`)
Halaman ini diakses melalui **Pengaturan -> Kurasi OCR & model** (`/admin/kurasi-ocr`) dan terhubung ke antrean karantina lokal layanan ML (`ml/data/feedback_staging/`):
1. Periksa kartu **Progres Kuota Retrain Berkala** (target minimal **`50` sampel `approved`** dalam 14 kelas resmi).
2. Buka tab **Menunggu Kurasi** untuk meninjau potongan crop `128x64` dari koreksi kasir, beserta prediksi OCR awal (beserta persentase confidence) dan label koreksi kasir.
3. Ambil keputusan per sampel:
   - **Setujui**: bila tulisan pada crop jelas terbaca; Anda dapat memilih ulang label pada dropdown 14 kelas resmi sebelum menyetujui.
   - **Crop Rusak**: bila potongan tulisan terpotong/buram sehingga tidak layak latih.
   - **Tolak**: bila label keliru atau gambar tidak layak dipakai.
4. Sampel di luar 14 kelas resmi otomatis masuk tab **Luar 14 Kelas** (*archived_out_of_scope*) untuk ekspansi kelas mendatang.
5. Jika halaman menampilkan pesan *Layanan ML Lokal Belum Terhubung*, pastikan server FastAPI ML aktif lalu tekan **Muat ulang**.
6. Setelah kuota `>= 50` sampel `approved` terpenuhi, pengelola teknis menjalankan skrip pelatihan ulang terpisah dengan **Zero-Regression Gate**:
   ```bash
   cd ml
   python scripts/retrain_from_feedback.py --dry-run
   python scripts/retrain_from_feedback.py
   ```
   Persetujuan sampel di UI hanya memperbarui antrean kurasi dan tidak langsung menimpa model produksi sebelum lolos gate evaluasi anti-regresi.
