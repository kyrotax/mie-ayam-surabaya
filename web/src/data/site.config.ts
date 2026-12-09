import { SiteConfig } from "@/types/site";

export const siteConfig: SiteConfig = {
  brandName: "Mie Ayam Surabaya",
  tagline: "Mie Ayam Oriental Khas Sidoarjo. Mienya Kenyal, Bumbunya Gurih Meresap, Porsinya Bikin Puas!",
  tahunBerdiri: "2024",
  statusBuka: true,
  statusBukaNote: "Yuk mampir atau pesan via WhatsApp & GoFood!",

  // Kontak & alamat warung
  kontak: {
    wa: "6282319195854",
    waDisplay: "0823-1919-5854",
    email: "kontak@mieayamsurabaya.id",
    alamat: "Jl. Raya Taman Pinang Indah, Jetis, Lemahputro, Kec. Sidoarjo, Kabupaten Sidoarjo, Jawa Timur 61213",
    mapsLink: "https://www.google.com/maps/place/MIE+AYAM+SURABAYA,+Jl.+Raya+Taman+Pinang+Indah,+Jetis,+Lemahputro,+Kec.+Sidoarjo,+Kabupaten+Sidoarjo,+Jawa+Timur+61213/data=!4m2!3m1!1s0x2dd7e1704b5593cd:0x81c8774cf4076883!18m1!1e1",
    mapsEmbedUrl: "https://www.google.com/maps?q=MIE+AYAM+SURABAYA+Taman+Pinang+Indah+Sidoarjo&output=embed",
    gofoodUrl: "https://gofood.co.id/surabaya/restaurant/mie-ayam-surabaya-taman-pinang-sidoarjo-26ae8787-58a9-4a86-bb97-cc99132ddb0e",
  },

  // Media sosial
  sosmed: {
    ig: "@mieayamsurabaya_",
    igUrl: "https://www.instagram.com/mieayamsurabaya_/",
    tiktok: "@mieayamsurabaya__",
    tiktokUrl: "https://www.tiktok.com/@mieayamsurabaya__?_r=1&_t=ZS-97cSwN9t22B",
    maps: "https://www.google.com/maps/place/MIE+AYAM+SURABAYA",
    gofoodUrl: "https://gofood.co.id/surabaya/restaurant/mie-ayam-surabaya-taman-pinang-sidoarjo-26ae8787-58a9-4a86-bb97-cc99132ddb0e",
  },

  // Menu Makanan (termasuk Mie Ayam original)
  menuMakanan: [
    {
      id: "original",
      nama: "Mie Ayam Original",
      deskripsi: "Ayam manis gurih, sawi hijau, dan pangsit goreng renyah.",
      harga: 20000,
      foto: "/images/mie-ayam.png",
      badge: "Terlaris",
      isAvailable: true,
      kategori: "makanan",
    },
    {
      id: "pangsit",
      nama: "Mie Ayam Pangsit",
      deskripsi: "Pangsit rebus lembut dan pangsit goreng renyah.",
      harga: 25000,
      foto: "/images/mie-ayam-pangsit.png",
      badge: null,
      isAvailable: true,
      kategori: "makanan",
    },
    {
      id: "bakso",
      nama: "Mie Ayam Bakso",
      deskripsi: "2 butir bakso sapi kenyal berdaging gurih.",
      harga: 25000,
      foto: "/images/mie-ayam-bakso.png",
      badge: null,
      isAvailable: true,
      kategori: "makanan",
    },
    {
      id: "komplit",
      nama: "Mie Ayam Komplit",
      deskripsi: "Ayam melimpah, bakso sapi, dan pangsit renyah.",
      harga: 30000,
      foto: "/images/mie-ayam-komplit.png",
      badge: "Best seller",
      isAvailable: true,
      kategori: "makanan",
    },
  ],

  // Menu Minuman (termasuk Es Teh, Teh Hangat, Es Teler)
  menuMinuman: [
    {
      id: "esteh",
      nama: "Es Teh Manis",
      deskripsi: "Teh melati seduh dengan es batu.",
      harga: 5000,
      foto: "/images/es-teh.png",
      badge: null,
      isAvailable: true,
      kategori: "minuman",
    },
    {
      id: "tehhangat",
      nama: "Teh Hangat",
      deskripsi: "Teh melati hangat dengan gula alami.",
      harga: 5000,
      foto: "/images/teh-hangat.jpg",
      badge: null,
      isAvailable: true,
      kategori: "minuman",
    },
    {
      id: "esteler",
      nama: "Es Teler",
      deskripsi: "Alpukat, nangka harum, kelapa muda, dan susu kental manis.",
      harga: 20000,
      foto: "/images/es-teler.png",
      badge: "Segar",
      isAvailable: true,
      kategori: "minuman",
    },
  ],

  // Menu unggulan untuk showcase di hero / highlight
  get menuUnggulan() {
    return [
      this.menuMakanan[0], // Mie Ayam Komplit
      this.menuMakanan[1], // Mie Ayam (ori)
      this.menuMakanan[2], // Mie Ayam Bakso
    ];
  },

  // Testimoni asli pelanggan (referensi ulasan Google Maps)
  testimoni: [
    {
      nama: "Rendra Pratama",
      teks: "Porsi mie komplitnya puas banget! Mienya kenyal pas buatan sendiri, kuah kaldu sapinya gurih mantap dan bumbu ayamnya melimpah meresap. Pangsit gorengnya renyah gurih tidak keras.",
      rating: 5,
      asal: "Local Guide Sidoarjo",
    },
    {
      nama: "Dewi Lestari",
      teks: "Sensasi mie oriental beneran di Sidoarjo. Pangsit gorengnya renyah banget dan sambalnya pas pedasnya. Wajib coba mie komplitnya!",
      rating: 5,
      asal: "Warga Taman Pinang",
    },
    {
      nama: "Hendra Kurniawan",
      teks: "Bakso sapinya kenyal daging asli, kuahnya segar harum kaldu. Salah satu rekomendasi mie ayam terenak di kawasan Taman Pinang Indah. Wajib mampir!",
      rating: 5,
      asal: "Ulasan Google Maps",
    },
    {
      nama: "Siti Rahmawati",
      teks: "Tempat makan favorit keluarga kalau lagi pengen mie oriental. Anak-anak suka banget kuah kaldu dan pangsitnya. Pelayanannya cepat dan ramah.",
      rating: 5,
      asal: "Pelanggan Setia",
    },
  ],

  // Galeri foto hidangan & suasana warung autentik (dari public/images/galeri-warung)
  galeri: [
    {
      src: "/images/galeri-warung/1.jpg",
      alt: "Gerai Mie Ayam Surabaya di Taman Pinang Indah",
      caption: "Suasana warung hangat",
    },
    {
      src: "/images/galeri-warung/3.jpg",
      alt: "Mie ayam komplit dengan bakso dan pangsit kuah",
      caption: "Komplit spesial",
    },
    {
      src: "/images/galeri-warung/2.png",
      alt: "Daftar harga dan jam buka di gerai",
      caption: "Daftar harga jelas",
    },
    {
      src: "/images/galeri-warung/4.jpg",
      alt: "Dua porsi mie ayam pangsit hangat di meja",
      caption: "Porsi hangat di meja",
    },
    {
      src: "/images/galeri-warung/5.jpg",
      alt: "Pelanggan sedang menikmati mie ayam di warung",
      caption: "Ramai & nyaman",
    },
    {
      src: "/images/galeri-warung/6.jpg",
      alt: "Mie ayam bakso dan Es Teler segar",
      caption: "Mie ayam & Es Teler",
    },
    {
      src: "/images/galeri-warung/7.jpg",
      alt: "Mie ayam dengan sambal dan Es Teh",
      caption: "Sajian lengkap",
    },
    {
      src: "/images/mie-ayam-bakso.png",
      alt: "Mie ayam bakso sapi kenyal",
      caption: "Bakso sapi kenyal",
    },
  ],

  // Copywriting tiap section (bahasa ramah, santai, hangat, dan komunikatif)
  copy: {
    hero: {
      eyebrow: "Mie Ayam Khas Sidoarjo",
      heading: "Mie Ayam",
      headingAccent: "Surabaya",
      subteks: "Mie kenyal buatan sendiri tiap pagi, topping ayam gurih melimpah, dan kuah kaldu sapi hangat yang sedap. Pas banget buat makan bareng teman dan keluarga!",
      ctaMenu: "Lihat Menu Lengkap",
      ctaWa: "Pesan via WhatsApp",
    },
    tentang: {
      eyebrow: "Cerita Hangat Kami",
      heading: "Kenapa Harus Coba",
      headingAccent: "Mie Ayam Kami?",
      p1: "Bagi kami, semangkuk mie yang enak kuncinya ada di kesegaran bahan. Setiap pagi kami membuat mie sendiri dari adonan segar tanpa bahan pengawet, sehingga tekstur kenyalnya pas, lembut di lidah, dan selalu fresh saat disajikan ke meja kamu.",
      p2: "Dipadukan dengan potongan ayam berbumbu gurih manis yang meresap sempurna, kuah kaldu sapi hangat rebusan berjam-jam, serta pangsit renyah buatan dapur kami. Warung kami di Taman Pinang Indah siap menyambut santap siang dan malammu bareng keluarga serta sahabat.",
      badgeText: "Resep Autentik",
      foto: "/images/galeri-warung/1.jpg",
    },
    kenapaPilihKami: {
      eyebrow: "Kelebihan Warung Kami",
      heading: "Kenapa Banyak yang",
      headingAccent: "Suka & Langganan?",
      items: [
        {
          judul: "Bumbu Ayam Meresap",
          deskripsi: "Potongan ayam dimasak pelan dengan bumbu rempah pilihan sampai rasa gurih manisnya meresap sampai ke serat daging.",
          icon: "bowl",
        },
        {
          judul: "Mie Fresh Buatan Sendiri",
          deskripsi: "Dibuat langsung setiap pagi tanpa bahan pengawet. Teksturnya kenyal pas, lembut alami, dan nggak gampang lembek.",
          icon: "flame",
        },
        {
          judul: "100% Halal & Bersih",
          deskripsi: "Semua bahan dijamin halal dan higienis. Dimasak di dapur bersih dengan porsi mantap yang bikin kenyang bahagia.",
          icon: "shield",
        },
      ],
    },
    menu: {
      eyebrow: "Pilihan Sajian Lezat",
      heading: "Menu Makanan",
      headingAccent: "Paling Favorit",
      subheading: "Pilih menu kesukaanmu! Semuanya disajikan hangat dengan kuah kaldu sapi sedap, sawi hijau segar, dan bumbu ayam yang melimpah.",
    },
    galeri: {
      eyebrow: "Galeri Foto Asli",
      heading: "Porsi Asli",
      headingAccent: "Langsung Dari Dapur",
      subheading: "Intip porsi lezat yang siap tersaji di mejamu saat mampir ke warung kami. Porsi puas dan rasanya mantap!",
    },
    testimoni: {
      eyebrow: "Kata Pelanggan",
      heading: "Apa Kata Teman-Teman",
      headingAccent: "Yang Sudah Mampir?",
      subheading: "Ulasan jujur dan hangat dari para pelanggan serta warga sekitar yang sudah mencicipi mie kami.",
    },
    lokasi: {
      eyebrow: "Arah & Lokasi",
      heading: "Yuk Mampir",
      headingAccent: "Ke Warung Kami!",
      subheading: "Lokasi kami mudah dijangkau di kawasan Taman Pinang Indah, Sidoarjo. Tempatnya bersih, nyaman, dan parkiran luas buat motor maupun mobil.",
      badgeNavigasi: "PANDUAN · RUTE · MAPS ·",
    },
    cta: {
      heading: "Lapar atau Pengen yang Gurih?",
      headingAccent: "Yuk, Langsung Pesan Sekarang!",
      subteks: "Mau makan langsung di tempat, bungkus bawa pulang, atau order via GoFood? Langsung klik tombol di bawah ya!",
      tombolText: "Pesan via WhatsApp Sekarang",
    },
  },
};
