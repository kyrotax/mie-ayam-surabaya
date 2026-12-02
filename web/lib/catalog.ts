import prisma from "@/lib/db";
import { INITIAL_MENU } from "@/lib/admin/mock/seed";
import type { MenuCategoryType, MenuItem } from "@/lib/admin/types";
import { syncCatalogToMl, type MlCatalogItemInput } from "@/lib/ml-client";
import { supabase } from "@/lib/supabaseClient";

export interface SupabaseMenuRow {
  id: number | string;
  name: string;
  category?: string | null;
  description?: string | null;
  price?: number | string | null;
  is_available?: boolean | null;
  aliases?: string[] | null;
  image_url?: string | null;
  order_index?: number | null;
}

const STANDARD_ALIAS_MAP: Record<string, { code: string; aliases: string[] }> = {
  "mie ayam": {
    code: "MA",
    aliases: ["ma", "mie ayam", "mie ayam biasa", "mie biasa", "mie ayam original", "mie ori"],
  },
  "mie ayam original": {
    code: "MA",
    aliases: ["ma", "mie ayam", "mie ayam biasa", "mie biasa", "mie ayam original", "mie ori"],
  },
  "mie ayam pangsit": {
    code: "MP",
    aliases: ["mp", "map", "mie pangsit", "mie ayam pangsit"],
  },
  "mie ayam bakso": {
    code: "MB",
    aliases: ["mb", "mab", "mie bakso", "mie ayam bakso"],
  },
  "mie ayam komplit": {
    code: "MK",
    aliases: ["mk", "mak", "komplit", "mie komplit", "mie ayam komplit"],
  },
  "es teh": {
    code: "es teh",
    aliases: ["es teh", "esteh", "es teh manis", "teh es", "teh manis dingin"],
  },
  "es teh manis": {
    code: "es teh",
    aliases: ["es teh", "esteh", "es teh manis", "teh es", "teh manis dingin"],
  },
  "teh hangat": {
    code: "teh hangat",
    aliases: ["teh hangat", "teh", "teh panas", "teh tubruk"],
  },
  "es teler": {
    code: "es teler",
    aliases: ["es teler", "esteler", "teler", "es teler istimewa"],
  },
  "es teler istimewa": {
    code: "es teler",
    aliases: ["es teler", "esteler", "teler", "es teler istimewa"],
  },
  "air mineral": {
    code: "air mineral",
    aliases: ["air mineral", "mineral", "aqua"],
  },
};

export function enrichCatalogAliases(item: MlCatalogItemInput): MlCatalogItemInput {
  const key = item.name.trim().toLowerCase();
  const known = STANDARD_ALIAS_MAP[key];
  const mergedAliases = Array.from(
    new Set([
      ...(item.aliases ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean),
      ...(known?.aliases ?? []),
      key,
    ])
  );
  return {
    ...item,
    code: item.code || known?.code,
    aliases: mergedAliases,
  };
}

export type SupabaseMenuCategory = "Mie Ayam" | "Topping/Tambahan" | "Minuman";

export function normalizeSupabaseMenuCategory(raw?: string | null): SupabaseMenuCategory {
  const val = (raw || "").trim().toLowerCase();
  if (val === "minuman") return "Minuman";
  if (val === "topping/tambahan" || val === "topping" || val === "tambahan") {
    return "Topping/Tambahan";
  }
  return "Mie Ayam";
}

export function formatSupabaseMenuItem(row: SupabaseMenuRow): MenuItem {
  const categoryName = normalizeSupabaseMenuCategory(row.category);
  const rawAliases = Array.isArray(row.aliases)
    ? row.aliases.map((a) => String(a).trim().toLowerCase()).filter(Boolean)
    : [];
  const enriched = enrichCatalogAliases({
    id: Number(row.id),
    name: row.name,
    category: categoryName,
    price: Number(row.price ?? 0),
    isAvailable: row.is_available !== false,
    aliases: rawAliases,
  });

  return {
    id: Number(row.id),
    name: row.name,
    category: categoryName,
    description: row.description || "",
    price: Number(row.price ?? 0),
    isAvailable: row.is_available !== false,
    aliases: enriched.aliases ?? [row.name.toLowerCase()],
    imageUrl: row.image_url || undefined,
    order: Number(row.order_index ?? 0),
  };
}

async function fetchSupabaseMenuRows(): Promise<SupabaseMenuRow[] | null> {
  try {
    const { data, error } = await supabase
      .from("menu_items")
      .select("id, name, category, description, price, is_available, aliases, image_url, order_index")
      .order("order_index", { ascending: true })
      .order("id", { ascending: true });

    if (error) {
      console.warn("Supabase menu_items lookup failed:", error.message);
      return null;
    }
    return (data as SupabaseMenuRow[]) || [];
  } catch (err) {
    console.warn("Supabase menu_items lookup exception:", err);
    return null;
  }
}

/**
 * Mengambil katalog menu & harga aktual dari Supabase `menu_items` (utama)
 * atau Prisma SQLite (fallback), diperkaya dengan alias standar OCR.
 */
export async function getActiveMenuCatalogForMl(
  clientOverride?: MlCatalogItemInput[]
): Promise<MlCatalogItemInput[]> {
  if (clientOverride && clientOverride.length > 0) {
    const validOverride = clientOverride.filter(
      (item) => item && typeof item.name === "string" && item.name.trim().length > 0
    );
    if (validOverride.length > 0) {
      return validOverride.map(enrichCatalogAliases);
    }
  }

  const supabaseRows = await fetchSupabaseMenuRows();
  if (supabaseRows && supabaseRows.length > 0) {
    return supabaseRows.map((row) => {
      const formatted = formatSupabaseMenuItem(row);
      return enrichCatalogAliases({
        id: formatted.id,
        name: formatted.name,
        category: formatted.category,
        price: formatted.price,
        isAvailable: formatted.isAvailable,
        aliases: formatted.aliases,
      });
    });
  }

  try {
    const dbItems = await prisma.menuItem.findMany({
      include: { category: true },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });

    if (dbItems.length > 0) {
      const mapped = dbItems.map((row) =>
        enrichCatalogAliases({
          id: row.id,
          name: row.name,
          category: row.category?.name || "Makanan",
          price: row.price,
          isAvailable: row.isAvailable,
          aliases: [],
        })
      );

      // Pastikan menu standar Air Mineral tetap tersedia bila seed SQLite lama belum memuatnya
      const hasAirMineral = mapped.some((m) => m.name.trim().toLowerCase() === "air mineral");
      if (!hasAirMineral) {
        const fallbackAir = INITIAL_MENU.find((m) => m.name.trim().toLowerCase() === "air mineral");
        if (fallbackAir) {
          mapped.push(
            enrichCatalogAliases({
              id: fallbackAir.id,
              name: fallbackAir.name,
              category: fallbackAir.category,
              price: fallbackAir.price,
              isAvailable: fallbackAir.isAvailable,
              aliases: fallbackAir.aliases,
            })
          );
        }
      }

      return mapped;
    }
  } catch (err) {
    console.warn("Prisma menu lookup failed, falling back to INITIAL_MENU:", err);
  }

  return INITIAL_MENU.map((item) =>
    enrichCatalogAliases({
      id: item.id,
      name: item.name,
      category: item.category,
      price: item.price,
      aliases: item.aliases,
      isAvailable: item.isAvailable,
    })
  );
}

/**
 * Mengambil daftar menu resmi dari Supabase `menu_items` untuk UI Admin & API /api/menu,
 * diperkaya alias standar OCR, dengan fallback ke Prisma SQLite lalu INITIAL_MENU.
 */
export async function getOfficialMenuListFromDb(): Promise<{
  items: MenuItem[];
  source: "supabase" | "prisma_sqlite" | "seed_fallback";
}> {
  const supabaseRows = await fetchSupabaseMenuRows();
  if (supabaseRows && supabaseRows.length > 0) {
    return {
      items: supabaseRows.map(formatSupabaseMenuItem),
      source: "supabase",
    };
  }

  try {
    const dbItems = await prisma.menuItem.findMany({
      include: { category: true },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });

    if (dbItems.length > 0) {
      const items: MenuItem[] = dbItems.map((row) => {
        const enriched = enrichCatalogAliases({
          id: row.id,
          name: row.name,
          category: row.category?.name || "Makanan",
          price: row.price,
          isAvailable: row.isAvailable,
          aliases: [],
        });

        return {
          id: row.id,
          name: row.name,
          category: (row.category?.name || "Makanan") as MenuCategoryType,
          description: row.description || "",
          price: row.price,
          isAvailable: row.isAvailable,
          aliases: enriched.aliases ?? [row.name.toLowerCase()],
          imageUrl: row.imageUrl || undefined,
          order: row.order,
        };
      });

      return { items, source: "prisma_sqlite" };
    }
  } catch (err) {
    console.warn("Prisma getOfficialMenuListFromDb failed, falling back to INITIAL_MENU:", err);
  }

  return {
    items: [...INITIAL_MENU].sort((a, b) => a.order - b.order),
    source: "seed_fallback",
  };
}

export async function resolveMenuCategoryId(categoryName: string): Promise<number> {
  const cleanName = categoryName.trim() || "Makanan";
  const slug =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "makanan";

  const existing = await prisma.menuCategory.findFirst({
    where: { OR: [{ slug }, { name: cleanName }] },
  });
  if (existing) return existing.id;

  const maxOrder = await prisma.menuCategory.aggregate({ _max: { order: true } });
  const created = await prisma.menuCategory.create({
    data: {
      name: cleanName,
      slug,
      order: (maxOrder._max.order ?? 0) + 1,
    },
  });
  return created.id;
}

export async function bestEffortSyncCatalogToMl(): Promise<void> {
  try {
    const catalog = await getActiveMenuCatalogForMl();
    await syncCatalogToMl(catalog);
  } catch {
    // Layanan ML mungkin tidak aktif saat pengujian unit/build; abaikan sinkronisasi best-effort
  }
}

export function formatDbMenuItem(
  row: {
    id: number;
    name: string;
    description: string | null;
    price: number;
    isAvailable: boolean;
    imageUrl: string | null;
    order: number;
    category?: { name: string } | null;
  },
  customAliases: string[] = []
): MenuItem {
  const categoryName = row.category?.name || "Makanan";
  const enriched = enrichCatalogAliases({
    id: row.id,
    name: row.name,
    category: categoryName,
    price: row.price,
    isAvailable: row.isAvailable,
    aliases: customAliases,
  });

  return {
    id: row.id,
    name: row.name,
    category: categoryName as MenuCategoryType,
    description: row.description || "",
    price: row.price,
    isAvailable: row.isAvailable,
    aliases: enriched.aliases ?? [],
    imageUrl: row.imageUrl || undefined,
    order: row.order,
  };
}
