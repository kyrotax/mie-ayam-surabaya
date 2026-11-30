import prisma from "@/lib/db";
import { INITIAL_MENU } from "@/lib/admin/mock/seed";
import type { MlCatalogItemInput } from "@/lib/ml-client";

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

/**
 * Mengambil katalog menu & harga aktual dari database Prisma SQLite web,
 * diperkaya dengan alias standar OCR, dengan fallback ke INITIAL_MENU jika DB kosong/unavailable.
 */
export async function getActiveMenuCatalogForMl(
  clientOverride?: MlCatalogItemInput[]
): Promise<MlCatalogItemInput[]> {
  if (clientOverride && clientOverride.length > 0) {
    return clientOverride.map(enrichCatalogAliases);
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
      isAvailable: item.isAvailable,
      aliases: item.aliases,
    })
  );
}
