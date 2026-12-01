import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import {
  bestEffortSyncCatalogToMl,
  formatDbMenuItem,
  getOfficialMenuListFromDb,
  resolveMenuCategoryId,
} from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { items, source } = await getOfficialMenuListFromDb();
    return NextResponse.json({ source, items });
  } catch (error) {
    console.error("Error in GET /api/admin/menu:", error);
    return NextResponse.json(
      { items: [], error: "Gagal memuat daftar menu dari database." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ error: "Nama menu wajib diisi." }, { status: 400 });
    }

    const price = Number(body.price ?? 0);
    if (!Number.isFinite(price) || price < 0) {
      return NextResponse.json({ error: "Harga menu tidak valid." }, { status: 400 });
    }

    const categoryName =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "Makanan";
    const categoryId = await resolveMenuCategoryId(categoryName);

    const maxOrder = await prisma.menuItem.aggregate({ _max: { order: true } });
    const nextOrder =
      typeof body.order === "number" && Number.isFinite(body.order)
        ? body.order
        : (maxOrder._max.order ?? 0) + 1;

    const created = await prisma.menuItem.create({
      data: {
        categoryId,
        name,
        description: typeof body.description === "string" ? body.description.trim() : "",
        price: Math.round(price),
        imageUrl:
          typeof body.imageUrl === "string" && body.imageUrl.trim() ? body.imageUrl.trim() : null,
        isAvailable: body.isAvailable !== false,
        order: nextOrder,
      },
      include: { category: true },
    });

    await bestEffortSyncCatalogToMl();

    const customAliases = Array.isArray(body.aliases)
      ? body.aliases.map((a: unknown) => String(a).trim().toLowerCase()).filter(Boolean)
      : [];

    return NextResponse.json({ item: formatDbMenuItem(created, customAliases) }, { status: 201 });
  } catch (error) {
    console.error("Error in POST /api/admin/menu:", error);
    return NextResponse.json(
      { error: "Gagal menambahkan menu ke database." },
      { status: 500 }
    );
  }
}
