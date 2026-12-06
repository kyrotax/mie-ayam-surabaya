"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  SiteContent,
  GalleryItem,
  Testimonial,
  StoreHour,
  SitePerkItem,
} from "@/lib/admin/types";
import {
  getSiteContentService,
  updateSiteContentService,
} from "@/lib/admin/services/content-service";
import { getStoreHoursService } from "@/lib/admin/services/status-service";
import { siteConfig } from "@/src/data/site.config";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { InputField, TextareaField } from "@/components/admin/ui/Field";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import {
  Save,
  ExternalLink,
  Plus,
  Trash2,
  MapPin,
  Monitor,
  Smartphone,
  RefreshCw,
  GripVertical,
  Camera,
  CheckCircle2,
  Clock,
  AlertCircle,
  Send,
  Lock,
  ImagePlus,
  ArrowUpRight,
  Sparkles,
  BookOpen,
  UtensilsCrossed,
  MessageSquareHeart,
  Palette,
} from "lucide-react";
import { z } from "zod";

const MAX_GALLERY_ITEMS = 8;
const PUBLISH_META_KEY = "mie_ayam_konten_publish_meta";
const CP_SYNC_VERSION_KEY = "mie_ayam_konten_cp_synced_v3";

const THEME_PRESETS = [
  { id: "#c8101a", label: "Merah Klasik", swatch: "#C8101A" },
  { id: "#8b0d14", label: "Marun Pekat", swatch: "#8B0D14" },
  { id: "#b83b1d", label: "Terracotta", swatch: "#B83B1D" },
  { id: "#1e4d3b", label: "Hijau Warung", swatch: "#1E4D3B" },
];

const DEFAULT_PERK_ITEMS: SitePerkItem[] = [
  {
    title: "Mie giling segar",
    description: "Dibuat sendiri setiap pagi tanpa pengawet, jadi kenyal alami.",
  },
  {
    title: "Kuah kaldu gurih",
    description: "Kaldu sapi murni dimasak perlahan bersama rempah.",
  },
  {
    title: "Topping melimpah",
    description: "Ayam berbumbu rempah dengan cita rasa khas oriental.",
  },
  {
    title: "Halal dan terjangkau",
    description: "Bahan terjamin halal, diolah di dapur terbuka. Mulai Rp5.000.",
  },
];

const DEFAULT_STORY_IMAGES = [
  "/images/galeri-warung/1.jpg",
  "/images/mie-ayam-pangsit.png",
  "/images/mie-ayam-komplit.png",
];

const contentSchema = z.object({
  whatsapp: z
    .string()
    .regex(
      /^62\d+$/,
      "Nomor WhatsApp harus diawali angka 62 dan hanya berisi digit angka."
    ),
  instagram: z.string().url("URL Instagram harus berupa tautan valid."),
  mapsUrl: z.string().url("URL Google Maps harus berupa tautan valid."),
  gallery: z.array(
    z.object({
      id: z.string(),
      url: z.string(),
      alt: z
        .string()
        .min(3, "Teks alternatif (alt) foto wajib diisi minimal 3 karakter."),
      order: z.number(),
    })
  ),
});

type SectionTab = "hero" | "tentang" | "galeri" | "ulasan" | "lokasi";
type PreviewViewport = "desktop" | "mobile";
type PublishStatus = "draft" | "published";

type ImageUploadTarget =
  | { kind: "gallery"; id: string }
  | { kind: "heroBowl" }
  | { kind: "logo" }
  | { kind: "storyImg"; index: number };

function buildCompanyProfileContent(): SiteContent {
  return {
    storeName: siteConfig.brandName,
    tagline: siteConfig.tagline,
    description:
      "Mie ayam oriental khas Sidoarjo. Mie digiling segar tiap pagi, kuah kaldu sapi gurih murni.",
    story: `${siteConfig.copy.tentang.p1}\n\n${siteConfig.copy.tentang.p2}`,
    establishedYear: Number(siteConfig.tahunBerdiri) || 2024,
    highlights: siteConfig.copy.kenapaPilihKami.items.map((item) => item.judul),
    whatsapp: siteConfig.kontak.wa,
    instagram: siteConfig.sosmed.igUrl,
    address: siteConfig.kontak.alamat,
    mapsUrl: siteConfig.kontak.mapsLink,
    mapsEmbedUrl: siteConfig.kontak.mapsEmbedUrl,
    gallery: siteConfig.galeri.slice(0, MAX_GALLERY_ITEMS).map((g, idx) => ({
      id: `cp_gal_${idx + 1}`,
      url: g.src,
      alt: g.caption || g.alt,
      order: idx + 1,
    })),
    testimonials: siteConfig.testimoni.map((t, idx) => ({
      id: `cp_testi_${idx + 1}`,
      name: t.nama,
      content: t.teks,
      rating: t.rating,
      origin: t.asal || "Ulasan Google Maps",
    })),
    themeAccent: "#c8101a",
    logoUrl: "/images/logo-umkm.jpg",
    heroTitleLine1: "Mie",
    heroTitleLine2: "Ayam",
    heroImageUrl: "/images/mangkokmi.png",
    heroRatingScore: "5.0",
    heroRatingCount: "23 ulasan Google Maps",
    heroHoursLabel: "Selasa–Minggu, 13.00–habis",
    heroCtaMenu: "Lihat menu",
    heroCtaWa: "Pesan via WhatsApp",
    storyImages: [...DEFAULT_STORY_IMAGES],
    perksHeading: "Kenapa memilih mie kami",
    perksSubheading:
      "Bahan segar, dapur terbuka yang bersih, dan harga yang ramah di kantong.",
    perkItems: DEFAULT_PERK_ITEMS.map((item) => ({ ...item })),
    menuHeading: "Menu favorit",
    menuSubheading:
      "Dibuat segar tiap pagi. Tambahkan ke pesanan, lalu kirim lewat WhatsApp.",
    igHighlightUrl:
      "https://www.instagram.com/stories/highlights/18547028014076242/",
    orderWaTitle: "Makan di tempat atau bungkus",
    orderWaDesc:
      "Chat WhatsApp, sebut menu dan jam datang. Pesananmu dibuat fresh dan siap saat kamu tiba tanpa antre lama.",
    orderGfTitle: "Diantar kurir ke rumah",
    orderGfDesc:
      "Cari Mie Ayam Surabaya, Taman Pinang di GoFood, lalu pantau pengantarannya real-time sampai depan rumah.",
    gofoodUrl: siteConfig.kontak.gofoodUrl || "",
    tiktok: siteConfig.sosmed.tiktok,
    tiktokUrl: siteConfig.sosmed.tiktokUrl,
    openDaysLabel: "Selasa – Minggu",
    openHoursLabel: "13.00 – habis",
    closedDayLabel: "Senin",
    serviceTags: ["Makan di tempat", "Bungkus", "GoFood", "Parkir luas"],
  };
}

function formatHoursSummary(hours: StoreHour[]): string {
  if (!hours || hours.length === 0) {
    return "Selasa–Minggu, 13.00–habis";
  }
  const openDays = hours.filter((h) => !h.isClosed);
  if (openDays.length === 0) return "Sementara tutup";
  const first = openDays[0];
  const allSameTime = openDays.every(
    (h) => h.openTime === first.openTime && h.closeTime === first.closeTime
  );
  if (openDays.length === 7 && allSameTime) {
    return `Setiap hari, ${first.openTime} - ${first.closeTime} WIB`;
  }
  return `${openDays.length} hari/minggu, ${first.openTime} - ${first.closeTime} WIB`;
}

export default function AdminKontenPage() {
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [content, setContent] = useState<SiteContent | null>(null);
  const [initialContent, setInitialContent] = useState<SiteContent | null>(null);
  const [storeHours, setStoreHours] = useState<StoreHour[]>([]);
  const [activeTab, setActiveTab] = useState<SectionTab>("hero");
  const [hasChanges, setHasChanges] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Publish status state
  const [publishStatus, setPublishStatus] = useState<PublishStatus>("published");
  const [lastPublishedAt, setLastPublishedAt] = useState<string | null>(null);

  // Live preview state
  const [previewViewport, setPreviewViewport] =
    useState<PreviewViewport>("desktop");
  const [previewKey, setPreviewKey] = useState(0);
  const [isRefreshingPreview, setIsRefreshingPreview] = useState(false);
  const [previewContainerWidth, setPreviewContainerWidth] = useState(400);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);

  // Gallery drag-and-drop, image replacement, & delete confirmation
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GalleryItem | null>(null);
  const [uploadTarget, setUploadTarget] = useState<ImageUploadTarget | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateWidth = () => {
      if (el.clientWidth > 0) setPreviewContainerWidth(el.clientWidth);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isLoading]);

  const sendPreviewUpdate = (nextContent: SiteContent | null) => {
    if (!nextContent || typeof window === "undefined") return;
    previewIframeRef.current?.contentWindow?.postMessage(
      { type: "KONTEN_PREVIEW_UPDATE", payload: nextContent },
      window.location.origin
    );
  };

  useEffect(() => {
    sendPreviewUpdate(content);
  }, [content]);

  useEffect(() => {
    async function load() {
      try {
        const [data, hours] = await Promise.all([
          getSiteContentService(),
          getStoreHoursService(),
        ]);

        const hasSyncedBefore =
          typeof window !== "undefined" &&
          window.localStorage.getItem(CP_SYNC_VERSION_KEY) === "1";

        const cpDefaults = buildCompanyProfileContent();
        const baseData: SiteContent = hasSyncedBefore
          ? { ...cpDefaults, ...data }
          : cpDefaults;

        // Selalu hubungkan field read-only Company Profile dari siteConfig
        const syncedData: SiteContent = {
          ...baseData,
          storeName: siteConfig.brandName || baseData.storeName,
          tagline: siteConfig.tagline || baseData.tagline,
          whatsapp: siteConfig.kontak.wa || baseData.whatsapp,
          address: siteConfig.kontak.alamat || baseData.address,
        };

        if (!hasSyncedBefore && typeof window !== "undefined") {
          window.localStorage.setItem(CP_SYNC_VERSION_KEY, "1");
          void updateSiteContentService(syncedData);
        }

        setContent(JSON.parse(JSON.stringify(syncedData)));
        setInitialContent(JSON.parse(JSON.stringify(syncedData)));
        setStoreHours(hours);

        if (typeof window !== "undefined") {
          const rawMeta = window.localStorage.getItem(PUBLISH_META_KEY);
          if (rawMeta) {
            const parsed = JSON.parse(rawMeta) as {
              status?: PublishStatus;
              publishedAt?: string;
            };
            if (parsed.status) setPublishStatus(parsed.status);
            if (parsed.publishedAt) setLastPublishedAt(parsed.publishedAt);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const updateField = <K extends keyof SiteContent>(
    field: K,
    val: SiteContent[K]
  ) => {
    if (!content) return;
    setContent({ ...content, [field]: val });
    setHasChanges(true);
  };

  const handlePerkChange = (
    idx: number,
    key: keyof SitePerkItem,
    val: string
  ) => {
    if (!content) return;
    const basePerks = content.perkItems?.length
      ? [...content.perkItems]
      : DEFAULT_PERK_ITEMS.map((item) => ({ ...item }));
    basePerks[idx] = { ...basePerks[idx], [key]: val };
    setContent({ ...content, perkItems: basePerks });
    setHasChanges(true);
  };

  const handleGalleryAltChange = (id: string, alt: string) => {
    if (!content) return;
    const next = content.gallery.map((g) => (g.id === id ? { ...g, alt } : g));
    setContent({ ...content, gallery: next });
    setHasChanges(true);
  };

  const triggerImagePicker = (target: ImageUploadTarget) => {
    setUploadTarget(target);
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTarget || !content) {
      e.target.value = "";
      return;
    }

    if (!file.type.startsWith("image/")) {
      bahaya("Pilih file gambar (JPG, PNG, atau WebP).");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const resultUrl = typeof reader.result === "string" ? reader.result : "";
      if (!resultUrl) return;

      if (uploadTarget.kind === "gallery") {
        const next = content.gallery.map((g) =>
          g.id === uploadTarget.id ? { ...g, url: resultUrl } : g
        );
        setContent({ ...content, gallery: next });
      } else if (uploadTarget.kind === "heroBowl") {
        setContent({ ...content, heroImageUrl: resultUrl });
      } else if (uploadTarget.kind === "logo") {
        setContent({ ...content, logoUrl: resultUrl });
      } else if (uploadTarget.kind === "storyImg") {
        const imgs = [...(content.storyImages || DEFAULT_STORY_IMAGES)];
        imgs[uploadTarget.index] = resultUrl;
        setContent({ ...content, storyImages: imgs });
      }

      setHasChanges(true);
      sukses("Gambar berhasil diperbarui. Jangan lupa simpan perubahan.");
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleDragStart = (idx: number) => {
    setDraggedIdx(idx);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, idx: number) => {
    e.preventDefault();
    if (dragOverIdx !== idx) {
      setDragOverIdx(idx);
    }
  };

  const handleDrop = (targetIdx: number) => {
    if (draggedIdx === null || draggedIdx === targetIdx || !content) {
      setDraggedIdx(null);
      setDragOverIdx(null);
      return;
    }

    const next = [...content.gallery];
    const [moved] = next.splice(draggedIdx, 1);
    next.splice(targetIdx, 0, moved);

    const reordered = next.map((item, i) => ({
      ...item,
      order: i + 1,
    }));

    setContent({ ...content, gallery: reordered });
    setHasChanges(true);
    setDraggedIdx(null);
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    setDraggedIdx(null);
    setDragOverIdx(null);
  };

  const handleConfirmDeleteGallery = () => {
    if (!content || !deleteTarget) return;
    const filtered = content.gallery
      .filter((g) => g.id !== deleteTarget.id)
      .map((item, i) => ({ ...item, order: i + 1 }));
    setContent({ ...content, gallery: filtered });
    setHasChanges(true);
    setDeleteTarget(null);
    sukses("Foto dihapus dari galeri.");
  };

  const handleAddGalleryItem = () => {
    if (!content) return;
    if (content.gallery.length >= MAX_GALLERY_ITEMS) {
      bahaya(`Maksimal ${MAX_GALLERY_ITEMS} foto di galeri beranda.`);
      return;
    }
    const newItem: GalleryItem = {
      id: `g_${Date.now()}`,
      url: "/images/mie-ayam-komplit.png",
      alt: `Foto sajian warung ${content.gallery.length + 1}`,
      order: content.gallery.length + 1,
    };
    setContent({ ...content, gallery: [...content.gallery, newItem] });
    setHasChanges(true);
  };

  const handleTestimonialChange = (
    index: number,
    field: keyof Testimonial,
    val: string
  ) => {
    if (!content) return;
    const next = [...content.testimonials];
    next[index] = { ...next[index], [field]: val };
    setContent({ ...content, testimonials: next });
    setHasChanges(true);
  };

  const handleAddTestimonial = () => {
    if (!content) return;
    const newTesti: Testimonial = {
      id: `t_${Date.now()}`,
      name: "Pelanggan Baru",
      origin: "Ulasan Google Maps",
      content: "Mienya kenyal, kuah kaldunya gurih, porsinya pas banget!",
      rating: 5,
    };
    setContent({
      ...content,
      testimonials: [...content.testimonials, newTesti],
    });
    setHasChanges(true);
  };

  const handleDeleteTestimonial = (id: string) => {
    if (!content) return;
    setContent({
      ...content,
      testimonials: content.testimonials.filter((t) => t.id !== id),
    });
    setHasChanges(true);
  };

  const validateContent = (): boolean => {
    if (!content) return false;
    setErrors({});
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
      return false;
    }
    return true;
  };

  const persistContent = async (mode: PublishStatus) => {
    if (!content || !validateContent()) return;
    setIsSaving(true);
    try {
      await updateSiteContentService(content);
      setInitialContent(JSON.parse(JSON.stringify(content)));
      setHasChanges(false);
      setPublishStatus(mode);

      const nowIso = new Date().toISOString();
      if (mode === "published") {
        setLastPublishedAt(nowIso);
      }
      if (typeof window !== "undefined") {
        window.localStorage.setItem(CP_SYNC_VERSION_KEY, "1");
        window.localStorage.setItem(
          PUBLISH_META_KEY,
          JSON.stringify({
            status: mode,
            publishedAt: mode === "published" ? nowIso : lastPublishedAt,
          })
        );
      }

      if (mode === "draft") {
        sukses("Draft konten berhasil disimpan.");
      } else {
        sukses("Konten situs berhasil diterbitkan.");
      }
    } catch {
      bahaya("Gagal menyimpan perubahan konten.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    if (initialContent) {
      setContent(JSON.parse(JSON.stringify(initialContent)));
      setHasChanges(false);
      setErrors({});
    }
  };

  const handleRefreshPreview = async () => {
    setIsRefreshingPreview(true);
    try {
      const hours = await getStoreHoursService();
      setStoreHours(hours);
      setPreviewKey((k) => k + 1);
    } finally {
      setTimeout(() => setIsRefreshingPreview(false), 300);
    }
  };

  if (isLoading || !content) {
    return (
      <div className="space-y-6">
        <SettingsBackLink />
        <Skeleton className="h-20 w-2/3 rounded-2xl" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  const remainingGallerySlots = Math.max(
    0,
    MAX_GALLERY_ITEMS - content.gallery.length
  );
  const hoursSummary = formatHoursSummary(storeHours);
  const perksList = content.perkItems?.length
    ? content.perkItems
    : DEFAULT_PERK_ITEMS;
  const storyImages = content.storyImages?.length
    ? content.storyImages
    : DEFAULT_STORY_IMAGES;

  // Ordered strictly following Company Profile top-to-bottom sections
  const tabs: Array<{
    id: SectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "hero", label: "1. Hero & Tema", icon: Sparkles },
    { id: "tentang", label: "2. Tentang & Keunggulan", icon: BookOpen },
    { id: "galeri", label: "3. Menu & Galeri", icon: UtensilsCrossed },
    { id: "ulasan", label: "4. Cara Pesan & Ulasan", icon: MessageSquareHeart },
    { id: "lokasi", label: "5. Lokasi & Identitas", icon: MapPin },
  ];

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 pb-10">
      {/* Hidden input for direct image replacement */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <SettingsBackLink />

      {/* ════════════════ TOP BAR: HEADER + STATUS + AKSI UTAMA ════════════════ */}
      <header className="rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#C8101A]">
                Kustomisasi Company Profile
              </span>
              {publishStatus === "published" && !hasChanges ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ABEFC6] bg-[#ECFDF3] px-2.5 py-0.5 text-[11px] font-semibold text-[#067647]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Diterbitkan
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FEDF89] bg-[#FFFAEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#B54708]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Draft
                </span>
              )}

              {hasChanges && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F9DBAF] bg-[#FEF6EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#B93815]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Ada perubahan belum disimpan
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-[-0.03em] text-[#1F1514] sm:text-3xl">
              Konten situs
            </h1>
            <p className="max-w-2xl text-sm text-[#6B5B53]">
              Sesuaikan tampilan, teks, foto, dan informasi setiap bagian
              Company Profile secara berurutan dari atas ke bawah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasChanges && (
              <button
                type="button"
                onClick={handleReset}
                disabled={isSaving}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#D4CBC2] bg-white px-4 text-xs font-semibold text-[#3F352E] transition hover:bg-[#FAF7F5] disabled:opacity-50"
              >
                Batalkan
              </button>
            )}

            <button
              type="button"
              onClick={() => persistContent("draft")}
              disabled={isSaving}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#D4CBC2] bg-white px-4 text-xs font-semibold text-[#1F1514] transition hover:border-[#B9ADA2] hover:bg-[#FAF7F5] disabled:opacity-50"
            >
              <Save className="h-4 w-4 text-[#6B5B53]" aria-hidden="true" />
              <span>Simpan Draft</span>
            </button>

            <button
              type="button"
              onClick={() => persistContent("published")}
              disabled={isSaving}
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{isSaving ? "Menyimpan..." : "Terbitkan"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* ════════════════ MAIN 2-COLUMN LAYOUT: KIRI FORM PER SECTION, KANAN LIVE PREVIEW ════════════════ */}
      <div className="grid items-start gap-7 xl:grid-cols-[minmax(0,1fr)_440px]">
        {/* KOLOM KIRI: TAB NAVIGASI BERURUTAN + FORM CARDS */}
        <div className="min-w-0 space-y-6">
          <nav
            aria-label="Urutan bagian Company Profile"
            className="flex flex-wrap gap-1.5 rounded-2xl border border-[#E5DDD5] bg-white p-2 shadow-[0_6px_18px_rgba(46,31,21,0.04)]"
          >
            {tabs.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveTab(id)}
                  className={`flex min-h-10 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-all ${
                    isActive
                      ? "admin-pill-gradient text-white shadow-[0_4px_12px_rgba(200,16,26,0.28)] ring-2 ring-[#C8101A]/20"
                      : "text-[#635552] hover:bg-[#FAF6F2] hover:text-[#1F1514]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* ════════════════ BAGIAN 1: HERO & TEMA TAMPILAN ════════════════ */}
          {activeTab === "hero" && (
            <div className="space-y-6">
              {/* Tema Warna & Logo */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-[#C8101A]" />
                  <div>
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                      Tema warna & logo
                    </h2>
                    <p className="text-xs text-[#6B5B53]">
                      Pilih nuansa warna utama situs dan ganti logo warung.
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  {THEME_PRESETS.map((preset) => {
                    const selected =
                      (content.themeAccent || "#c8101a") === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => updateField("themeAccent", preset.id)}
                        className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs font-semibold transition ${
                          selected
                            ? "border-[#C8101A] bg-[#FDECEB]/60 text-[#1F1514] ring-2 ring-[#C8101A]/20"
                            : "border-[#E5DDD5] bg-[#FAF7F4] text-[#3F352E] hover:border-[#CFC3B7]"
                        }`}
                      >
                        <span
                          className="h-5 w-5 shrink-0 rounded-full border border-black/10"
                          style={{ backgroundColor: preset.swatch }}
                        />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                  <button
                    type="button"
                    onClick={() => triggerImagePicker({ kind: "logo" })}
                    className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-full border-2 border-[#C8101A] bg-white"
                    title="Klik untuk ganti logo"
                  >
                    <Image
                      src={content.logoUrl || "/images/logo-umkm.jpg"}
                      alt={content.storeName}
                      fill
                      unoptimized={(content.logoUrl || "").startsWith("data:")}
                      className="object-cover"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                      <Camera className="h-4 w-4 text-white" />
                    </span>
                  </button>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#1F1514]">
                      Logo warung (navbar & footer)
                    </p>
                    <p className="text-xs text-[#6B5B53]">
                      Klik lingkaran logo di sebelah kiri untuk mengunggah logo
                      baru.
                    </p>
                  </div>
                </div>
              </section>

              {/* Poster Hero */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                    Bagian Hero (Tampilan Utama)
                  </h2>
                  <p className="mt-1 text-xs text-[#6B5B53]">
                    Atur teks poster raksasa, foto utama di tengah, rating,
                    sambutan, dan tombol ajakan.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <InputField
                    label="Judul Poster Baris 1 (Putih)"
                    value={content.heroTitleLine1 || "Mie"}
                    onChange={(e) =>
                      updateField("heroTitleLine1", e.target.value)
                    }
                    placeholder="Contoh: Mie"
                  />
                  <InputField
                    label="Judul Poster Baris 2 (Outline)"
                    value={content.heroTitleLine2 || "Ayam"}
                    onChange={(e) =>
                      updateField("heroTitleLine2", e.target.value)
                    }
                    placeholder="Contoh: Ayam"
                  />
                </div>

                <div className="flex flex-col gap-4 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => triggerImagePicker({ kind: "heroBowl" })}
                    className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-[#E5DDD5] bg-white"
                    title="Klik untuk ganti foto utama hero"
                  >
                    <Image
                      src={content.heroImageUrl || "/images/mangkokmi.png"}
                      alt="Foto utama hero"
                      fill
                      unoptimized={(content.heroImageUrl || "").startsWith(
                        "data:"
                      )}
                      className="object-contain p-1.5"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                      <Camera className="h-5 w-5 text-white" />
                    </span>
                  </button>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#1F1514]">
                      Foto hidangan utama di tengah poster
                    </p>
                    <p className="text-xs text-[#6B5B53]">
                      Disarankan gambar PNG transparan atau foto sajian
                      unggulan. Klik gambar untuk mengganti.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <InputField
                    label="Skor Rating (Kiri)"
                    value={content.heroRatingScore || "5.0"}
                    onChange={(e) =>
                      updateField("heroRatingScore", e.target.value)
                    }
                  />
                  <InputField
                    label="Keterangan Rating"
                    value={content.heroRatingCount || "23 ulasan Google Maps"}
                    onChange={(e) =>
                      updateField("heroRatingCount", e.target.value)
                    }
                  />
                  <InputField
                    label="Jam Buka Singkat (Kanan)"
                    value={content.heroHoursLabel || "Selasa–Minggu, 13.00–habis"}
                    onChange={(e) =>
                      updateField("heroHoursLabel", e.target.value)
                    }
                  />
                </div>

                <TextareaField
                  label="Teks Sambutan Hero (Kiri Bawah)"
                  rows={3}
                  value={content.description}
                  onChange={(e) => updateField("description", e.target.value)}
                  placeholder='Contoh: "Mie ayam oriental khas Sidoarjo. Mie digiling segar tiap pagi, kuah kaldu sapi gurih murni."'
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <InputField
                    label="Teks Tombol Utama"
                    value={content.heroCtaMenu || "Lihat menu"}
                    onChange={(e) => updateField("heroCtaMenu", e.target.value)}
                  />
                  <InputField
                    label="Teks Tombol WhatsApp"
                    value={content.heroCtaWa || "Pesan via WhatsApp"}
                    onChange={(e) => updateField("heroCtaWa", e.target.value)}
                  />
                </div>
              </section>
            </div>
          )}

          {/* ════════════════ BAGIAN 2: TENTANG & KEUNGGULAN ════════════════ */}
          {activeTab === "tentang" && (
            <div className="space-y-6">
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                    Bagian Tentang & Cerita Warung
                  </h2>
                  <p className="mt-1 text-xs text-[#6B5B53]">
                    Tahun berdiri, cerita utama, dan 3 foto kecil yang muncul di
                    tengah kalimat cerita.
                  </p>
                </div>

                <InputField
                  label="Tahun Berdiri Usaha"
                  type="number"
                  value={content.establishedYear}
                  onChange={(e) =>
                    updateField("establishedYear", Number(e.target.value))
                  }
                />

                <TextareaField
                  label="Paragraf Cerita Warung (Story)"
                  rows={5}
                  value={content.story}
                  onChange={(e) => updateField("story", e.target.value)}
                  helperText="Pisahkan paragraf dengan baris kosong bila ingin menampilkan lebih dari satu paragraf."
                />

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#3F352E]">
                    3 Foto Mini dalam Kalimat Cerita (klik untuk ganti)
                  </span>
                  <div className="grid grid-cols-3 gap-3">
                    {storyImages.slice(0, 3).map((src, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          triggerImagePicker({ kind: "storyImg", index: idx })
                        }
                        className="group relative aspect-[2/1] overflow-hidden rounded-full border border-[#E5DDD5] bg-[#FAF7F4]"
                        title={`Klik untuk ganti foto cerita #${idx + 1}`}
                      >
                        <Image
                          src={src}
                          alt={`Foto cerita ${idx + 1}`}
                          fill
                          unoptimized={src.startsWith("data:")}
                          className="object-cover"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                          <Camera className="h-4 w-4 text-white" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                    Bagian Keunggulan (4 Kartu)
                  </h2>
                  <p className="mt-1 text-xs text-[#6B5B53]">
                    Judul seksi dan 4 poin keunggulan utama yang tampil di bawah
                    cerita warung.
                  </p>
                </div>

                <InputField
                  label="Judul Seksi Keunggulan"
                  value={content.perksHeading || "Kenapa memilih mie kami"}
                  onChange={(e) => updateField("perksHeading", e.target.value)}
                />

                <TextareaField
                  label="Keterangan Singkat Seksi"
                  rows={2}
                  value={
                    content.perksSubheading ||
                    "Bahan segar, dapur terbuka yang bersih, dan harga yang ramah di kantong."
                  }
                  onChange={(e) =>
                    updateField("perksSubheading", e.target.value)
                  }
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  {perksList.slice(0, 4).map((perk, idx) => (
                    <div
                      key={idx}
                      className="space-y-3 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4"
                    >
                      <InputField
                        label={`Judul Keunggulan #${idx + 1}`}
                        value={perk.title}
                        onChange={(e) =>
                          handlePerkChange(idx, "title", e.target.value)
                        }
                      />
                      <TextareaField
                        label="Deskripsi"
                        rows={2}
                        value={perk.description}
                        onChange={(e) =>
                          handlePerkChange(idx, "description", e.target.value)
                        }
                      />
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ════════════════ BAGIAN 3: MENU & GALERI ════════════════ */}
          {activeTab === "galeri" && (
            <div className="space-y-6">
              {/* Seksi Menu Favorit */}
              <section className="space-y-4 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                      Bagian Menu Favorit
                    </h2>
                    <p className="mt-1 text-xs text-[#6B5B53]">
                      Judul & deskripsi seksi menu. Daftar item & harga dikelola
                      di halaman Menu & Harga.
                    </p>
                  </div>
                  <Link
                    href="/admin/menu"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#D4CBC2] bg-[#FAF7F5] px-3.5 text-xs font-semibold text-[#1F1514] transition hover:border-[#C8101A] hover:text-[#C8101A]"
                  >
                    <span>Kelola Daftar Menu</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <InputField
                    label="Judul Seksi Menu"
                    value={content.menuHeading || "Menu favorit"}
                    onChange={(e) => updateField("menuHeading", e.target.value)}
                  />
                  <InputField
                    label="Subjudul Seksi Menu"
                    value={
                      content.menuSubheading ||
                      "Dibuat segar tiap pagi. Tambahkan ke pesanan, lalu kirim lewat WhatsApp."
                    }
                    onChange={(e) =>
                      updateField("menuSubheading", e.target.value)
                    }
                  />
                </div>
              </section>

              {/* Galeri Foto Warung */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                        Bagian Galeri Foto
                      </h2>
                      <span className="rounded-full border border-[#E5DDD5] bg-[#FAF6F2] px-2.5 py-0.5 text-[11px] font-semibold text-[#6B4423]">
                        {content.gallery.length}/{MAX_GALLERY_ITEMS} foto
                        {" · "}
                        {remainingGallerySlots > 0
                          ? `Sisa ${remainingGallerySlots} slot`
                          : "Slot penuh"}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B5B53]">
                      Seret kartu untuk mengubah urutan, atau klik foto untuk
                      langsung mengganti gambar.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddGalleryItem}
                    disabled={remainingGallerySlots === 0}
                    className="admin-pill-gradient inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tambah foto</span>
                  </button>
                </div>

                {content.gallery.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#DDD3C9] bg-[#FCF9F6] px-6 py-12 text-center">
                    <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-[#FDECEB] text-[#C8101A]">
                      <ImagePlus className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#251C17]">
                      Belum ada foto di galeri
                    </h3>
                    <p className="mt-1 max-w-sm text-xs text-[#6B5B53]">
                      Tambahkan hingga {MAX_GALLERY_ITEMS} foto menu andalan
                      atau suasana warung.
                    </p>
                    <button
                      type="button"
                      onClick={handleAddGalleryItem}
                      className="admin-pill-gradient mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-xs font-semibold text-white shadow-xs transition hover:opacity-95"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Tambah Foto Pertama</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-5 sm:grid-cols-2">
                    {content.gallery.map((g, idx) => {
                      const isDragging = draggedIdx === idx;
                      const isDragOver =
                        dragOverIdx === idx && draggedIdx !== idx;
                      return (
                        <div
                          key={g.id}
                          draggable
                          onDragStart={() => handleDragStart(idx)}
                          onDragOver={(e) => handleDragOver(e, idx)}
                          onDrop={() => handleDrop(idx)}
                          onDragEnd={handleDragEnd}
                          className={`group min-w-0 overflow-hidden rounded-2xl border bg-white transition-all ${
                            isDragOver
                              ? "border-[#C8101A] ring-2 ring-[#C8101A]/20"
                              : "border-[#E5DDD5] hover:border-[#CFC3B7]"
                          } ${isDragging ? "opacity-50" : "opacity-100"}`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              triggerImagePicker({ kind: "gallery", id: g.id })
                            }
                            className="relative block aspect-[16/10] w-full overflow-hidden bg-[#F1ECE5] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8101A]"
                            title="Klik untuk ganti gambar"
                          >
                            <Image
                              src={g.url}
                              alt={g.alt}
                              sizes="(min-width: 1280px) 360px, (min-width: 640px) 45vw, 90vw"
                              fill
                              unoptimized={g.url.startsWith("data:")}
                              className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />

                            <span className="absolute left-3 top-3 inline-flex items-center rounded-lg bg-[#1F1514]/80 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs">
                              Slide {Math.floor(idx / 4) + 1} · #{idx + 1}
                            </span>

                            <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#1F1514] shadow-sm">
                                <Camera className="h-3.5 w-3.5 text-[#C8101A]" />
                                Ganti gambar
                              </span>
                            </div>
                          </button>

                          <div className="space-y-3 p-4">
                            <InputField
                              label={`Caption / Deskripsi foto #${idx + 1}`}
                              value={g.alt}
                              onChange={(e) =>
                                handleGalleryAltChange(g.id, e.target.value)
                              }
                              placeholder="Contoh: Semangkuk mie ayam pangsit hangat"
                              error={errors[`gallery.${idx}.alt`]}
                            />

                            <div className="flex items-center justify-between border-t border-[#F0EAE3] pt-2.5">
                              <div className="inline-flex cursor-grab items-center gap-1.5 text-xs font-medium text-[#7A6B63] active:cursor-grabbing">
                                <GripVertical
                                  className="h-4 w-4 text-[#A4968E]"
                                  aria-hidden="true"
                                />
                                <span>Seret untuk urutkan</span>
                              </div>

                              <button
                                type="button"
                                onClick={() => setDeleteTarget(g)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[#B42318] transition hover:bg-[#FBE4E1]"
                                title="Hapus foto ini"
                              >
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <InputField
                  label="URL Highlight Instagram (Di bawah Galeri)"
                  value={content.igHighlightUrl || ""}
                  onChange={(e) => updateField("igHighlightUrl", e.target.value)}
                  placeholder="https://www.instagram.com/stories/highlights/..."
                />
              </section>
            </div>
          )}

          {/* ════════════════ BAGIAN 4: CARA PESAN & ULASAN ════════════════ */}
          {activeTab === "ulasan" && (
            <div className="space-y-6">
              {/* Cara Pesan (WhatsApp & GoFood) */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                    Bagian Cara Pesan (WhatsApp & GoFood)
                  </h2>
                  <p className="mt-1 text-xs text-[#6B5B53]">
                    Atur judul dan keterangan dua kartu pemesanan utama.
                  </p>
                </div>

                <div className="grid gap-5 md:grid-cols-2">
                  <div className="space-y-3 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#067647]">
                      Kartu WhatsApp
                    </span>
                    <InputField
                      label="Judul Kartu"
                      value={
                        content.orderWaTitle || "Makan di tempat atau bungkus"
                      }
                      onChange={(e) =>
                        updateField("orderWaTitle", e.target.value)
                      }
                    />
                    <TextareaField
                      label="Keterangan"
                      rows={3}
                      value={content.orderWaDesc || ""}
                      onChange={(e) =>
                        updateField("orderWaDesc", e.target.value)
                      }
                    />
                  </div>

                  <div className="space-y-3 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#C8101A]">
                      Kartu GoFood
                    </span>
                    <InputField
                      label="Judul Kartu"
                      value={content.orderGfTitle || "Diantar kurir ke rumah"}
                      onChange={(e) =>
                        updateField("orderGfTitle", e.target.value)
                      }
                    />
                    <TextareaField
                      label="Keterangan"
                      rows={3}
                      value={content.orderGfDesc || ""}
                      onChange={(e) =>
                        updateField("orderGfDesc", e.target.value)
                      }
                    />
                    <InputField
                      label="URL Toko GoFood"
                      value={content.gofoodUrl || ""}
                      onChange={(e) => updateField("gofoodUrl", e.target.value)}
                    />
                  </div>
                </div>
              </section>

              {/* Ulasan Pelanggan */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                      Bagian Ulasan Pelanggan
                    </h2>
                    <p className="mt-1 text-xs text-[#6B5B53]">
                      Nama, asal/status, dan kutipan ulasan pelanggan yang
                      ditampilkan di beranda.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddTestimonial}
                    className="admin-pill-gradient inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-95"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Tambah ulasan</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {content.testimonials.map((t, idx) => (
                    <div
                      key={t.id}
                      className="space-y-3.5 rounded-2xl border border-[#ECE4DC] bg-[#FAF7F4] p-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#6B4423]">
                          Ulasan #{idx + 1}
                        </span>
                        {content.testimonials.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTestimonial(t.id)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#B42318] hover:bg-[#FBE4E1]"
                          >
                            <Trash2 className="h-3 w-3" />
                            Hapus
                          </button>
                        )}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <InputField
                          label="Nama Pelanggan"
                          value={t.name}
                          onChange={(e) =>
                            handleTestimonialChange(idx, "name", e.target.value)
                          }
                        />
                        <InputField
                          label="Asal / Keterangan"
                          value={t.origin || "Ulasan Google Maps"}
                          onChange={(e) =>
                            handleTestimonialChange(
                              idx,
                              "origin",
                              e.target.value
                            )
                          }
                        />
                      </div>
                      <TextareaField
                        label="Isi Ulasan"
                        rows={3}
                        value={t.content}
                        onChange={(e) =>
                          handleTestimonialChange(
                            idx,
                            "content",
                            e.target.value
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ════════════════ BAGIAN 5: LOKASI & IDENTITAS ════════════════ */}
          {activeTab === "lokasi" && (
            <div className="space-y-6">
              {/* Read-only Company Profile data card */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F4EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#6B4423]">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Terhubung dengan Company Profile
                    </div>
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                      Identitas utama, alamat & WhatsApp
                    </h2>
                    <p className="text-xs text-[#6B5B53]">
                      Data ini ditarik otomatis dari Pengaturan & Jadwal Toko
                      agar tidak perlu diisi dua kali.
                    </p>
                  </div>

                  <Link
                    href="/admin/toko"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#D4CBC2] bg-[#FAF7F5] px-3.5 text-xs font-semibold text-[#1F1514] transition hover:border-[#C8101A] hover:text-[#C8101A]"
                  >
                    <span>Edit di Pengaturan</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7A6B63]">
                      Nama Brand / Warung
                    </span>
                    <p className="mt-1 text-sm font-semibold text-[#1F1514]">
                      {content.storeName}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7A6B63]">
                      Nomor WhatsApp & Jam Operasional
                    </span>
                    <p className="mt-1 text-sm font-semibold text-[#1F1514]">
                      +{content.whatsapp} · {hoursSummary}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7A6B63]">
                    Tagline Resmi
                  </span>
                  <p className="mt-1 text-sm text-[#1F1514]">
                    {content.tagline}
                  </p>
                </div>

                <div className="rounded-xl border border-[#ECE4DC] bg-[#FAF7F4] p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#7A6B63]">
                    Alamat Lengkap Warung
                  </span>
                  <p className="mt-1 text-sm leading-relaxed text-[#1F1514]">
                    {content.address}
                  </p>
                </div>
              </section>

              {/* Editable Lokasi Card & Socials */}
              <section className="space-y-5 rounded-2xl border border-[#E5DDD5] bg-white p-5 shadow-[0_8px_24px_rgba(46,31,21,0.05)] sm:p-7">
                <div>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#251C17]">
                    Kartu jam operasional, layanan & tautan peta
                  </h2>
                  <p className="mt-1 text-xs text-[#6B5B53]">
                    Teks jadwal pada kartu Lokasi, badge layanan, serta tautan
                    Instagram, TikTok, dan Google Maps.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <InputField
                    label="Hari Buka"
                    value={content.openDaysLabel || "Selasa – Minggu"}
                    onChange={(e) =>
                      updateField("openDaysLabel", e.target.value)
                    }
                  />
                  <InputField
                    label="Jam Buka"
                    value={content.openHoursLabel || "13.00 – habis"}
                    onChange={(e) =>
                      updateField("openHoursLabel", e.target.value)
                    }
                  />
                  <InputField
                    label="Hari Libur"
                    value={content.closedDayLabel || "Senin"}
                    onChange={(e) =>
                      updateField("closedDayLabel", e.target.value)
                    }
                  />
                </div>

                <InputField
                  label="Daftar Layanan (pisahkan dengan koma)"
                  value={(
                    content.serviceTags || [
                      "Makan di tempat",
                      "Bungkus",
                      "GoFood",
                      "Parkir luas",
                    ]
                  ).join(", ")}
                  onChange={(e) =>
                    updateField(
                      "serviceTags",
                      e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean)
                    )
                  }
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <InputField
                    label="URL Akun Instagram Resmi"
                    value={content.instagram}
                    onChange={(e) => updateField("instagram", e.target.value)}
                    error={errors["instagram"]}
                  />
                  <InputField
                    label="URL Akun TikTok Resmi"
                    value={content.tiktokUrl || ""}
                    onChange={(e) => updateField("tiktokUrl", e.target.value)}
                  />
                </div>

                <InputField
                  label="Tautan Langsung Google Maps"
                  value={content.mapsUrl}
                  onChange={(e) => updateField("mapsUrl", e.target.value)}
                  error={errors["mapsUrl"]}
                />

                <InputField
                  label="URL Embed Peta Google Maps"
                  value={content.mapsEmbedUrl}
                  onChange={(e) => updateField("mapsEmbedUrl", e.target.value)}
                />
              </section>
            </div>
          )}
        </div>

        {/* ════════════════ KOLOM KANAN: LIVE PREVIEW COMPANY PROFILE (STICKY) ════════════════ */}
        <aside className="xl:sticky xl:top-6">
          <div className="overflow-hidden rounded-2xl border border-[#E5DDD5] bg-white shadow-[0_10px_28px_rgba(46,31,21,0.07)]">
            {/* Preview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8E0] bg-[#FAF7F4] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#17B26A]" />
                <span className="text-xs font-bold text-[#1F1514]">
                  Live Preview Beranda
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-[#DDD4CA] bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewViewport("desktop")}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                      previewViewport === "desktop"
                        ? "bg-[#C8101A] text-white"
                        : "text-[#6B5B53] hover:bg-[#FAF6F2]"
                    }`}
                    title="Tampilan Desktop"
                    aria-label="Tampilan Desktop"
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport("mobile")}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                      previewViewport === "mobile"
                        ? "bg-[#C8101A] text-white"
                        : "text-[#6B5B53] hover:bg-[#FAF6F2]"
                    }`}
                    title="Tampilan Mobile"
                    aria-label="Tampilan Mobile"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRefreshPreview}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDD4CA] bg-white px-2.5 text-[11px] font-semibold text-[#3F352E] transition hover:bg-[#FAF6F2]"
                  title="Refresh preview"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${
                      isRefreshingPreview ? "animate-spin text-[#C8101A]" : ""
                    }`}
                  />
                  <span>Refresh</span>
                </button>

                <a
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDD4CA] bg-white px-2.5 text-[11px] font-semibold text-[#A30D15] transition hover:border-[#C8101A] hover:bg-[#FDECEB]"
                  title="Lihat di tab baru"
                >
                  <span>Tab baru</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            {/* Preview Viewport Frame — Real Company Profile Iframe */}
            <div className="bg-[#EFEAE4] p-4">
              <div ref={previewContainerRef} className="mx-auto w-full">
                {(() => {
                  const targetWidth = previewViewport === "mobile" ? 390 : 1280;
                  const maxFrameWidth =
                    previewViewport === "mobile"
                      ? Math.min(320, previewContainerWidth)
                      : previewContainerWidth;
                  const scale = Math.min(1, maxFrameWidth / targetWidth);
                  const visibleHeight = 640;
                  const scaledWidth = Math.round(targetWidth * scale);

                  return (
                    <div
                      className="mx-auto overflow-hidden rounded-xl border border-[#DFD6CC] bg-white shadow-sm transition-all duration-200"
                      style={{
                        width: `${scaledWidth}px`,
                        height: `${visibleHeight}px`,
                      }}
                    >
                      <iframe
                        key={`${previewKey}-${previewViewport}`}
                        ref={previewIframeRef}
                        src="/?preview=1"
                        title="Live Preview Company Profile"
                        onLoad={() => sendPreviewUpdate(content)}
                        style={{
                          width: `${targetWidth}px`,
                          height: `${Math.round(visibleHeight / scale)}px`,
                          transform: `scale(${scale})`,
                          transformOrigin: "top left",
                          border: 0,
                        }}
                      />
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Confirm Delete Gallery Item Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteGallery}
        title="Hapus foto galeri?"
        message={
          deleteTarget
            ? `Foto "${deleteTarget.alt}" akan dihapus dari galeri beranda.`
            : ""
        }
        confirmText="Ya, Hapus"
        cancelText="Batal"
        isDanger
      />
    </div>
  );
}
