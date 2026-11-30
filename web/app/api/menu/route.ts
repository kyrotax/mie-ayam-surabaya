import { NextResponse } from "next/server";
import { getOfficialMenuListFromDb } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { items, source } = await getOfficialMenuListFromDb();

    const categoryMap: Record<
      string,
      { name: string; order: number; items: typeof items }
    > = {};
    for (const item of items) {
      const cat = item.category || "Lainnya";
      if (!categoryMap[cat]) {
        categoryMap[cat] = { name: cat, order: item.order ?? 99, items: [] };
      }
      categoryMap[cat].items.push(item);
    }

    const categories = Object.values(categoryMap).sort((a, b) => a.order - b.order);

    return NextResponse.json({
      source,
      items,
      categories,
      totalCategories: categories.length,
      totalItems: items.length,
    });
  } catch (error) {
    console.error("Error in GET /api/menu:", error);
    return NextResponse.json(
      {
        items: [],
        categories: [],
        error: "Gagal memuat data menu",
      },
      { status: 500 }
    );
  }
}
