"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { siteConfig as defaultSiteConfig } from "@/data/site.config";
import { supabase } from "@/src/supabaseClient";
import { getSignedFileUrl } from "@/lib/storage";
import { SiteConfig, MenuItem } from "@/types/site";
import type { SiteContent } from "@/lib/admin/types";
import { getDummyState } from "@/lib/admin/mock/store";

const PUBLISH_META_KEY = "mie_ayam_konten_publish_meta";

const THEME_PALETTES: Record<
  string,
  { red: string; redHot: string; maroon: string }
> = {
  "#c8101a": { red: "#c8101a", redHot: "#e3262f", maroon: "#5a0a0e" },
  "#8b0d14": { red: "#8b0d14", redHot: "#b51821", maroon: "#3d0508" },
  "#b83b1d": { red: "#b83b1d", redHot: "#d9502e", maroon: "#5c1a0a" },
  "#1e4d3b": { red: "#1e4d3b", redHot: "#286950", maroon: "#0c241b" },
};

function applySiteContentToConfig(
  base: SiteConfig,
  content: Partial<SiteContent>
): SiteConfig {
  const storyParagraphs = content.story
    ? content.story.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)
    : [];

  const theme =
    content.themeAccent && THEME_PALETTES[content.themeAccent]
      ? THEME_PALETTES[content.themeAccent]
      : content.themeAccent
      ? {
          red: content.themeAccent,
          redHot: content.themeAccent,
          maroon: "#3a0709",
        }
      : base.theme;

  return {
    ...base,
    brandName: content.storeName || base.brandName,
    tagline: content.tagline || base.tagline,
    logoUrl: content.logoUrl || base.logoUrl,
    theme,
    tahunBerdiri: content.establishedYear
      ? String(content.establishedYear)
      : base.tahunBerdiri,
    heroVisual: {
      titleLine1: content.heroTitleLine1 || base.heroVisual?.titleLine1,
      titleLine2: content.heroTitleLine2 || base.heroVisual?.titleLine2,
      bowlImage: content.heroImageUrl || base.heroVisual?.bowlImage,
      ratingScore: content.heroRatingScore || base.heroVisual?.ratingScore,
      ratingLabel: content.heroRatingCount || base.heroVisual?.ratingLabel,
      hoursLabel: content.heroHoursLabel || base.heroVisual?.hoursLabel,
    },
    storyImages:
      Array.isArray(content.storyImages) && content.storyImages.length > 0
        ? content.storyImages
        : base.storyImages,
    perksSection: {
      heading: content.perksHeading || base.perksSection?.heading,
      subheading: content.perksSubheading || base.perksSection?.subheading,
      items:
        Array.isArray(content.perkItems) && content.perkItems.length > 0
          ? content.perkItems
          : base.perksSection?.items,
    },
    orderSection: {
      waTitle: content.orderWaTitle || base.orderSection?.waTitle,
      waDesc: content.orderWaDesc || base.orderSection?.waDesc,
      gfTitle: content.orderGfTitle || base.orderSection?.gfTitle,
      gfDesc: content.orderGfDesc || base.orderSection?.gfDesc,
    },
    lokasiSection: {
      openDaysLabel:
        content.openDaysLabel || base.lokasiSection?.openDaysLabel,
      openHoursLabel:
        content.openHoursLabel || base.lokasiSection?.openHoursLabel,
      closedDayLabel:
        content.closedDayLabel || base.lokasiSection?.closedDayLabel,
      serviceTags:
        Array.isArray(content.serviceTags) && content.serviceTags.length > 0
          ? content.serviceTags
          : base.lokasiSection?.serviceTags,
    },
    igHighlightUrl: content.igHighlightUrl || base.igHighlightUrl,
    kontak: {
      ...base.kontak,
      wa: content.whatsapp || base.kontak.wa,
      alamat: content.address || base.kontak.alamat,
      mapsLink: content.mapsUrl || base.kontak.mapsLink,
      mapsEmbedUrl: content.mapsEmbedUrl || base.kontak.mapsEmbedUrl,
      gofoodUrl: content.gofoodUrl || base.kontak.gofoodUrl,
    },
    sosmed: {
      ...base.sosmed,
      igUrl: content.instagram || base.sosmed.igUrl,
      tiktok: content.tiktok || base.sosmed.tiktok,
      tiktokUrl: content.tiktokUrl || base.sosmed.tiktokUrl,
      gofoodUrl: content.gofoodUrl || base.sosmed.gofoodUrl,
    },
    galeri:
      Array.isArray(content.gallery) && content.gallery.length > 0
        ? content.gallery.map((g) => ({
            src: g.url,
            alt: g.alt,
            caption: g.alt,
          }))
        : base.galeri,
    testimoni:
      Array.isArray(content.testimonials) && content.testimonials.length > 0
        ? content.testimonials.map((t) => ({
            nama: t.name,
            teks: t.content,
            rating: t.rating ?? 5,
            asal: t.origin || "Ulasan Google Maps",
          }))
        : base.testimoni,
    copy: {
      ...base.copy,
      hero: {
        ...base.copy.hero,
        subteks: content.description || base.copy.hero.subteks,
        ctaMenu: content.heroCtaMenu || base.copy.hero.ctaMenu,
        ctaWa: content.heroCtaWa || base.copy.hero.ctaWa,
      },
      tentang: {
        ...base.copy.tentang,
        p1: storyParagraphs[0] || base.copy.tentang.p1,
        p2: storyParagraphs[1] || base.copy.tentang.p2,
      },
      menu: {
        ...base.copy.menu,
        heading: content.menuHeading || base.copy.menu.heading,
        subheading: content.menuSubheading || base.copy.menu.subheading,
      },
    },
  };
}

interface LiveDataContextType {
  siteData: SiteConfig;
}

const LiveDataContext = createContext<LiveDataContextType>({
  siteData: defaultSiteConfig,
});

export function PublicLiveDataProvider({ children }: { children: React.ReactNode }) {
  const [siteData, setSiteData] = useState<SiteConfig>(defaultSiteConfig);

  useEffect(() => {
    let active = true;

    async function fetchFromSupabase() {
      try {
        const [menuRes, statusRes] = await Promise.all([
          supabase
            .from("menu_items")
            .select("*")
            .order("order_index", { ascending: true })
            .order("id", { ascending: true }),
          supabase
            .from("store_status")
            .select("*")
            .order("id", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (!active) return;

        if (menuRes.error) {
          console.warn("Supabase menu_items sync error:", menuRes.error.message);
        }
        if (statusRes.error) {
          console.warn("Supabase store_status sync error:", statusRes.error.message);
        }

        const menuRows = menuRes.data || [];
        const statusRow = statusRes.data;

        let nextMenuMakanan: MenuItem[] | null = null;
        let nextMenuMinuman: MenuItem[] | null = null;

        if (menuRows.length > 0) {
          const resolvedRows = await Promise.all(
            menuRows.map(async (m) => ({
              ...m,
              resolvedPhoto: m.image_url ? await getSignedFileUrl(m.image_url) : null,
            }))
          );

          if (!active) return;

          nextMenuMakanan = resolvedRows
            .filter((m) => m.category !== "Minuman")
            .map((m) => ({
              id: String(m.id),
              nama: m.name,
              deskripsi: m.description || "",
              harga: Number(m.price),
              foto: m.resolvedPhoto || "/images/mie-ayam-komplit.png",
              badge: m.name.toLowerCase().includes("komplit") ? "Paling Laris" : null,
              isAvailable: Boolean(m.is_available),
              kategori: "makanan",
            }));

          nextMenuMinuman = resolvedRows
            .filter((m) => m.category === "Minuman")
            .map((m) => ({
              id: String(m.id),
              nama: m.name,
              deskripsi: m.description || "",
              harga: Number(m.price),
              foto: m.resolvedPhoto || "/images/es-teh.png",
              badge: m.name.toLowerCase().includes("teler") ? "Spesial" : null,
              isAvailable: Boolean(m.is_available),
              kategori: "minuman",
            }));
        }

        setSiteData((prev) => ({
          ...prev,
          ...(statusRow
            ? {
                statusBuka: Boolean(statusRow.is_open),
                statusBukaNote:
                  statusRow.status_note ||
                  (statusRow.is_open
                    ? "Selasa - Minggu: 13.00 - Habis"
                    : "Sedang Tutup"),
              }
            : {}),
          ...(nextMenuMakanan && nextMenuMakanan.length > 0
            ? {
                menuMakanan: nextMenuMakanan,
                menuUnggulan: nextMenuMakanan.slice(0, 3),
              }
            : {}),
          ...(nextMenuMinuman && nextMenuMinuman.length > 0
            ? { menuMinuman: nextMenuMinuman }
            : {}),
        }));
      } catch (err) {
        console.warn("Failed syncing Supabase live site data:", err);
      }
    }

    fetchFromSupabase();

    // Sinkronkan konten yang sudah diterbitkan dari Admin Konten Situs
    const syncPublishedContent = () => {
      try {
        if (typeof window === "undefined") return;
        const rawMeta = window.localStorage.getItem(PUBLISH_META_KEY);
        if (!rawMeta) return;
        const parsed = JSON.parse(rawMeta) as { status?: string };
        if (parsed.status === "published") {
          const savedContent = getDummyState().siteContent;
          if (savedContent) {
            setSiteData((prev) => applySiteContentToConfig(prev, savedContent));
          }
        }
      } catch {
        // Abaikan jika localStorage tidak tersedia
      }
    };

    syncPublishedContent();

    // Terima pembaruan live preview dari halaman Admin Konten Situs
    const onPreviewMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as {
        type?: string;
        payload?: Partial<SiteContent>;
      };
      if (msg?.type === "KONTEN_PREVIEW_UPDATE" && msg.payload) {
        setSiteData((prev) => applySiteContentToConfig(prev, msg.payload!));
      }
    };
    window.addEventListener("message", onPreviewMessage);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        fetchFromSupabase();
        syncPublishedContent();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      active = false;
      window.removeEventListener("message", onPreviewMessage);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, []);

  return (
    <LiveDataContext.Provider value={{ siteData }}>
      {children}
    </LiveDataContext.Provider>
  );
}

export function useLiveData() {
  return useContext(LiveDataContext);
}
