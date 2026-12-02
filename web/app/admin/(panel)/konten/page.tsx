"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import { SiteContent, GalleryItem, Testimonial } from "@/lib/admin/types";
import { getSiteContentService, updateSiteContentService } from "@/lib/admin/services/content-service";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { InputField, TextareaField } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import {
  Save,
  ExternalLink,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Home,
  BookOpen,
  MapPin,
  Globe,
} from "lucide-react";
import { z } from "zod";

const contentSchema = z.object({
  whatsapp: z
    .string()
    .regex(/^62\d+$/, "Nomor WhatsApp harus diawali angka 62 dan hanya berisi digit angka."),
  instagram: z.string().url("URL Instagram harus berupa tautan valid."),
  mapsUrl: z.string().url("URL Google Maps harus berupa tautan valid."),
  gallery: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      alt: z.string().min(3, "Teks alternatif (alt) foto wajib diisi minimal 3 karakter."),
      order: z.number(),
    })
  ),
});

type ContentTab = "beranda" | "tentang" | "kontak" | "brand";

export default function AdminKontenPage() {
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [content, setContent] = useState<SiteContent | null>(null);
  const [initialContent, setInitialContent] = useState<SiteContent | null>(null);
  const [activeTab, setActiveTab] = useState<ContentTab>("beranda");
  const [hasChanges, setHasChanges] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    async function load() {
      try {
        const data = await getSiteContentService();
        setContent(JSON.parse(JSON.stringify(data)));
        setInitialContent(JSON.parse(JSON.stringify(data)));
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const updateField = (field: keyof SiteContent, val: any) => {
    if (!content) return;
    setContent({ ...content, [field]: val });
    setHasChanges(true);
  };

  const handleHighlightChange = (index: number, val: string) => {
    if (!content) return;
    const next = [...content.highlights];
    next[index] = val;
    setContent({ ...content, highlights: next });
    setHasChanges(true);
  };

  const handleGalleryAltChange = (id: string, alt: string) => {
    if (!content) return;
    const next = content.gallery.map((g) => (g.id === id ? { ...g, alt } : g));
    setContent({ ...content, gallery: next });
    setHasChanges(true);
  };

  const handleGalleryMove = (index: number, direction: "up" | "down") => {
    if (!content) return;
    const next = [...content.gallery];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= next.length) return;

    const temp = next[index];
    next[index] = next[targetIdx];
    next[targetIdx] = temp;

    setContent({ ...content, gallery: next });
    setHasChanges(true);
  };

  const handleGalleryDelete = (id: string) => {
    if (!content) return;
    setContent({ ...content, gallery: content.gallery.filter((g) => g.id !== id) });
    setHasChanges(true);
  };

  const handleAddGalleryItem = () => {
    if (!content) return;
    const newItem: GalleryItem = {
      id: `g_${Date.now()}`,
      url: "/images/mie-ayam-komplit.png",
      alt: "Foto sajian baru",
      order: content.gallery.length + 1,
    };
    setContent({ ...content, gallery: [...content.gallery, newItem] });
    setHasChanges(true);
  };

  const handleTestimonialChange = (index: number, field: keyof Testimonial, val: any) => {
    if (!content) return;
    const next = [...content.testimonials];
    next[index] = { ...next[index], [field]: val };
    setContent({ ...content, testimonials: next });
    setHasChanges(true);
  };

  const handleSave = async () => {
    if (!content) return;
    setErrors({});

    // Validasi Zod
    const result = contentSchema.safeParse({
      whatsapp: content.whatsapp,
      instagram: content.instagram,
      mapsUrl: content.mapsUrl,
      gallery: content.gallery,
    });

    if (!result.success) {
      const errMap: Record<string, string> = {};
      result.error.issues.forEach((err) => {
        const path = err.path.join(".");
        errMap[path] = err.message;
      });
      setErrors(errMap);
      bahaya("Terdapat kesalahan format data. Silakan periksa kembali formulir.");
      return;
    }

    try {
      await updateSiteContentService(content);
      setInitialContent(JSON.parse(JSON.stringify(content)));
      setHasChanges(false);
      sukses("Draf konten tersimpan di browser ini.");
    } catch {
      bahaya("Gagal menyimpan perubahan konten.");
    }
  };

  const handleReset = () => {
    if (initialContent) {
      setContent(JSON.parse(JSON.stringify(initialContent)));
      setHasChanges(false);
      setErrors({});
    }
  };

  if (isLoading || !content) {
    return (
      <div className="space-y-6">
        <SettingsBackLink />
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const tabs = [
    {
      id: "beranda" as ContentTab,
      label: "Beranda",
      icon: Home,
    },
    {
      id: "tentang" as ContentTab,
      label: "Tentang warung",
      icon: BookOpen,
    },
    {
      id: "kontak" as ContentTab,
      label: "Lokasi dan kontak",
      icon: MapPin,
    },
    {
      id: "brand" as ContentTab,
      label: "Identitas situs",
      icon: Globe,
    },
  ];

  return (
    <div className="max-w-6xl space-y-4 pb-4">
      <SettingsBackLink />
      <PageHeader
        title="Konten situs"
        description="Draf perubahan tersimpan di browser ini sebelum diterbitkan ke situs utama."
        action={
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-[12px] border border-[#D4CBC2] bg-white px-4 text-xs font-semibold text-[#A30D15] transition-colors hover:border-[#C8101A] hover:bg-[#FDECEB]"
          >
            <span>Lihat situs</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        }
      />

      <nav aria-label="Bagian konten situs" className="grid grid-cols-2 gap-1 rounded-[14px] border border-[#DED8D1] bg-white p-1.5 sm:flex sm:w-fit shadow-[0_4px_14px_rgba(46,31,21,0.03)]">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}
            className={`flex min-h-11 items-center gap-2 rounded-[10px] px-3 text-left text-xs font-semibold transition-colors sm:px-4 ${activeTab === id ? "admin-pill-gradient text-white shadow-xs" : "text-[#635552] hover:bg-[#FAF7F5] hover:text-[#1F1514]"}`}>
            <Icon size={16} className="shrink-0" aria-hidden="true" />{label}
          </button>
        ))}
      </nav>

      {/* ════════════════ TAB 1: HALAMAN BERANDA ════════════════ */}
      {activeTab === "beranda" && (
        <div className="divide-y divide-[#DFD9D1] overflow-hidden rounded-2xl border border-[#D8D1C9] bg-white">
          {/* Card 1: Hero Section */}
          <div className="space-y-4 px-4 py-5 sm:px-7 sm:py-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Sambutan beranda</h3>
                <p className="text-xs text-[#6B4423]">
                  Teks pembuka di bawah judul utama.
                </p>
              </div>
            </div>

            <TextareaField
              label="Teks sambutan"
              rows={3}
              value={content.description}
              onChange={(e) => updateField("description", e.target.value)}
            />
          </div>

          {/* Card 2: Galeri Foto Beranda */}
          <div className="space-y-4 px-4 py-5 sm:px-7 sm:py-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Galeri beranda</h3>
                <p className="text-xs text-[#6B4423]">
                  Atur urutan foto dan deskripsi untuk pembaca layar.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddGalleryItem}
                className="admin-pill-gradient inline-flex min-h-11 items-center gap-1.5 px-4 py-1.5 rounded-[11px] text-white text-xs font-semibold shadow-xs transition-opacity hover:opacity-95"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah foto</span>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {content.gallery.map((g, idx) => (
                <div
                  key={g.id}
                  className="min-w-0 overflow-hidden rounded-xl border border-[#DED8D1] bg-white"
                >
                  <div className="relative aspect-[2.2] bg-[#F1ECE5]">
                    <Image src={g.url} alt={g.alt} sizes="(min-width: 1280px) 320px, (min-width: 640px) 45vw, 90vw" fill className="object-cover" />
                  </div>
                  <div className="space-y-1 px-3 pt-3">
                    <InputField
                      label={`Deskripsi foto ${idx + 1}`}
                      value={g.alt}
                      onChange={(e) => handleGalleryAltChange(g.id, e.target.value)}
                      placeholder="Deskripsi foto untuk aksesibilitas"
                      error={errors[`gallery.${idx}.alt`]}
                    />
                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleGalleryMove(idx, "up")}
                          className="inline-grid h-11 w-11 place-items-center rounded hover:bg-black/5 disabled:opacity-20 text-[#2C1810]"
                          title="Geser posisi naik"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === content.gallery.length - 1}
                          onClick={() => handleGalleryMove(idx, "down")}
                          className="inline-grid h-11 w-11 place-items-center rounded hover:bg-black/5 disabled:opacity-20 text-[#2C1810]"
                          title="Geser posisi turun"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleGalleryDelete(g.id)}
                        className="inline-grid h-11 w-11 place-items-center text-[#B42318] hover:bg-[#FBE4E1] rounded transition"
                        title="Hapus foto ini"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 3: Ulasan & Testimoni Pelanggan */}
          <div className="space-y-4 px-4 py-5 sm:px-7 sm:py-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Ulasan pelanggan</h3>
                <p className="text-xs text-[#6B4423]">
                  Nama dan kutipan yang muncul di beranda.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {content.testimonials.map((t, idx) => (
                <div
                  key={t.id}
                  className="space-y-3 rounded-xl bg-[#F8F6F2] p-4"
                >
                  <InputField
                    label={`Nama Pelanggan #${idx + 1}`}
                    value={t.name}
                    onChange={(e) => handleTestimonialChange(idx, "name", e.target.value)}
                  />
                  <TextareaField
                    label="Isi Ulasan"
                    rows={4}
                    value={t.content}
                    onChange={(e) => handleTestimonialChange(idx, "content", e.target.value)}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ TAB 2: TENTANG KAMI ════════════════ */}
      {activeTab === "tentang" && (
        <div className="max-w-3xl space-y-5 rounded-2xl border border-[#D8D1C9] bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Tentang warung</h3>
              <p className="text-xs text-[#6B4423]">
                Narasi sejarah, tahun berdirinya warung, dan 3 poin keunggulan utama produk.
              </p>
            </div>
          </div>

          <InputField
            label="Tahun Berdiri Usaha"
            type="number"
            value={content.establishedYear}
            onChange={(e) => updateField("establishedYear", Number(e.target.value))}
            helperText="Muncul pada stempel warung dan narasi profil."
          />

          <TextareaField
            label="Paragraf Cerita Warung (Story)"
            rows={6}
            value={content.story}
            onChange={(e) => updateField("story", e.target.value)}
            helperText="Ceritakan resep otentik, proses pembuatan mie segar setiap pagi, dan komitmen rasa."
          />

          <div className="space-y-3 pt-2">
            <div>
              <label className="block text-xs font-semibold text-[#3F352E]">
                3 Poin Keunggulan Utama (Highlights)
              </label>
              <p className="text-xs text-[#6B4423] mt-0.5">
                Muncul sebagai poin checklist keunggulan warung.
              </p>
            </div>
            {content.highlights.map((h, i) => (
              <InputField
                key={i}
                value={h}
                onChange={(e) => handleHighlightChange(i, e.target.value)}
                placeholder={`Keunggulan ke-${i + 1}`}
              />
            ))}
          </div>
        </div>
      )}

      {/* ════════════════ TAB 3: LOKASI & KONTAK ════════════════ */}
      {activeTab === "kontak" && (
        <div className="max-w-3xl space-y-5 rounded-2xl border border-[#D8D1C9] bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Lokasi dan pemesanan</h3>
              <p className="text-xs text-[#6B4423]">
                Informasi nomor pemesanan WhatsApp, link peta Google Maps, dan akun media sosial resmi.
              </p>
            </div>
          </div>

          <InputField
            label="Nomor WhatsApp Resmi (Awali dengan 62)"
            value={content.whatsapp}
            onChange={(e) => updateField("whatsapp", e.target.value)}
            error={errors["whatsapp"]}
            helperText="Nomor tujuan saat pelanggan klik tombol 'Pesan Sekarang' di Navbar, Beranda, dan Tombol Melayang."
          />

          <InputField
            label="URL Akun Instagram Resmi"
            value={content.instagram}
            onChange={(e) => updateField("instagram", e.target.value)}
            error={errors["instagram"]}
            helperText="Tautan akun Instagram yang tampil di kartu kontak dan footer."
          />

          <TextareaField
            label="Alamat Lengkap Toko"
            rows={3}
            value={content.address}
            onChange={(e) => updateField("address", e.target.value)}
            helperText="Alamat fisik warung yang tertera di kartu lokasi dan footer website."
          />

          <InputField
            label="Tautan Langsung Google Maps"
            value={content.mapsUrl}
            onChange={(e) => updateField("mapsUrl", e.target.value)}
            error={errors["mapsUrl"]}
            helperText="Link rute saat pelanggan klik tombol 'Buka rute di Google Maps'."
          />

          <InputField
            label="URL Embed Peta Google Maps"
            value={content.mapsEmbedUrl}
            onChange={(e) => updateField("mapsEmbedUrl", e.target.value)}
            helperText="URL iframe peta interaktif pada seksi Lokasi & Jam Buka."
          />
        </div>
      )}

      {/* ════════════════ TAB 4: IDENTITAS BRAND ════════════════ */}
      {activeTab === "brand" && (
        <div className="max-w-3xl space-y-5 rounded-2xl border border-[#D8D1C9] bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Identitas situs</h3>
              <p className="text-xs text-[#6B4423]">
                Nama brand dan tagline utama yang ditampilkan di bagian navigasi atas, footer bawah, dan judul tab browser.
              </p>
            </div>
          </div>

          <InputField
            label="Nama Brand / Usaha"
            value={content.storeName}
            onChange={(e) => updateField("storeName", e.target.value)}
            helperText="Nama warung yang tampil di logo samping navbar, judul website, dan hak cipta footer."
          />

          <InputField
            label="Tagline Resmi"
            value={content.tagline}
            onChange={(e) => updateField("tagline", e.target.value)}
            helperText="Slogan singkat di bawah logo brand pada footer dan profil UMKM."
          />
        </div>
      )}

      {/* Bilah Simpan Melekat di Bawah (Floating Save Bar) */}
      {hasChanges && (
        <div className="sticky bottom-20 z-20 rounded-[16px] border border-[#DED8D1] bg-white p-3.5 shadow-[0_14px_40px_rgba(31,21,20,0.14)] lg:bottom-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#8A5A00]">
              Ada perubahan konten yang belum disimpan.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-10 px-4 rounded-[10px] border border-[#D4CBC2] text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5] transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="admin-pill-gradient inline-flex min-h-10 items-center gap-2 px-5 rounded-[10px] text-white text-xs font-semibold shadow-xs transition-opacity hover:opacity-95"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>Simpan Perubahan</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
