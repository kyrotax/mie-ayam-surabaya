"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { siteConfig as defaultSiteConfig } from "@/data/site.config";
import { supabase } from "@/src/supabaseClient";
import { getSignedFileUrl } from "@/lib/storage";
import { SiteConfig, MenuItem } from "@/types/site";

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

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        fetchFromSupabase();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      active = false;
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
