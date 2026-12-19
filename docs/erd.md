# Entity Relationship Diagram (ERD)

Dokumentasi rancangan database untuk sistem **Mie Ayam Surabaya**, mencakup skema **Prisma ORM / SQLite** (`web/prisma/schema.prisma`, digunakan untuk profil, log chatbot, dan pengembangan lokal) serta tabel **Supabase PostgreSQL + RLS/RBAC** (`web/supabase-auth-rbac.sql`, digunakan untuk autentikasi staf dan operasional produksi).

---

## 1. Skema Prisma ORM (`web/prisma/schema.prisma`)

```mermaid
erDiagram
    StoreProfile {
        Int id PK
        String name
        String tagline
        String shortDescription
        String story
        String address
        String mapsUrl
        String mapsEmbedUrl
        String whatsappNumber
        String instagramUrl
        String logoUrl
        String heroImageUrl
        DateTime updatedAt
    }

    StoreStatus {
        Int id PK
        Boolean isOpen
        Boolean manualOverride
        String statusNote
        String nextOpenText
        DateTime updatedAt
    }

    OperatingSchedule {
        Int id PK
        String dayName
        Int dayOfWeek
        String openTime
        String closeTime
        Boolean isClosed
    }

    MenuCategory {
        Int id PK
        String name
        String slug UK
        Int order
        DateTime createdAt
    }

    MenuItem {
        Int id PK
        Int categoryId FK
        String name
        String description
        Int price
        String imageUrl
        Boolean isAvailable
        Boolean isFeatured
        String badge
        Int order
        DateTime createdAt
        DateTime updatedAt
    }

    GalleryImage {
        Int id PK
        String title
        String caption
        String imageUrl
        Int order
        DateTime createdAt
    }

    ChatLog {
        Int id PK
        String senderId
        String platform
        String userMessage
        String normalizedMessage
        String detectedIntent
        Float confidence
        String botReply
        Boolean escalateToOwner
        Boolean isResolved
        String sentiment
        Float sentimentConfidence
        DateTime createdAt
    }

    MenuCategory ||--o{ MenuItem : "has"
```

## 2. Tabel Produksi Supabase PostgreSQL & RBAC (`web/supabase-auth-rbac.sql`)

Pada lingkungan produksi, autentikasi dan data operasional utama dikelola di Supabase PostgreSQL dengan **Row Level Security (RLS)**:

| Tabel Supabase | Fungsi Utama | Kebijakan Akses (RLS) |
| :--- | :--- | :--- |
| `public.user_profiles` | Profil & peran staf dashboard (`id` FK ke `auth.users`, `email`, `full_name`, `role` in `'owner' \| 'admin'`, `is_active`, `avatar_path`). | Staf membaca/memperbarui profil sendiri; Owner penuh mengelola seluruh profil staf. |
| `public.menu_items` | Katalog menu publik & referensi harga/alias OCR. | Publik dapat membaca (`SELECT`); hanya Owner aktif yang dapat menambah, mengubah, atau menghapus. |
| `public.orders` | Transaksi pesanan terkonfirmasi dari OCR foto (`photo_url = null`) maupun input manual. | Owner dan Admin aktif dapat mengelola penuh (`FOR ALL`). |
| `public.store_status` | Status operasional buka/tutup warung real-time untuk halaman publik & *live grounding* chatbot. | Publik dapat membaca (`SELECT`); Owner dan Admin aktif dapat memperbarui. |

## 3. Ringkasan Kelompok Tabel

1. **Profil & Operasional Toko**
   - `StoreProfile`: Informasi identitas warung (nama, tagline, cerita, alamat, link Maps, nomor WhatsApp, Instagram).
   - `StoreStatus` / `store_status`: Status buka/tutup real-time (`isOpen`, `manualOverride`, `statusNote`, `nextOpenText`) untuk halaman publik dan *live grounding* chatbot.
   - `OperatingSchedule`: Jadwal operasional harian (Senin–Minggu, jam buka/tutup, flag libur).
2. **Katalog Menu, Pesanan, & Galeri**
   - `MenuCategory`, `MenuItem` / `menu_items`: Daftar kategori dan menu makanan/minuman beserta harga, ketersediaan (`isAvailable`), alias nota, dan badge.
   - `orders` (Supabase): Catatan transaksi pesanan terkonfirmasi (sumber foto/manual, daftar item, total).
   - `GalleryImage`: Aset gambar dokumentasi/hidangan.
3. **Chatbot Auto-Reply & Analisis Sentimen (`C15`)**
   - `ChatLog`: Menyimpan riwayat percakapan dari Web Chat Widget maupun WhatsApp Webhook (`senderId`, `platform`), hasil normalisasi slang (`normalizedMessage`), prediksi intent (`detectedIntent`, `confidence`), balasan bot (`botReply`), flag eskalasi keluhan ke pemilik (`escalateToOwner`, `isResolved`), serta hasil klasifikasi sentimen (`sentiment`, `sentimentConfidence`).
4. **Autentikasi & RBAC**
   - `user_profiles` (Supabase): Memetakan pengguna `auth.users` ke peran `owner` atau `admin` serta status aktif (`is_active`).
