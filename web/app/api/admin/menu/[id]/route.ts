import { NextResponse } from "next/server";
import prisma from "@/lib/db";
import {
  bestEffortSyncCatalogToMl,
  formatDbMenuItem,
  resolveMenuCategoryId,
} from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "ID menu tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
    }

    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) {
      data.name = body.name.trim();
    }
    if (typeof body.description === "string") {
      data.description = body.description.trim();
    }
    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) {
        return NextResponse.json({ error: "Harga menu tidak valid." }, { status: 400 });
      }
      data.price = Math.round(price);
    }
    if (body.isAvailable !== undefined) {
      data.isAvailable = Boolean(body.isAvailable);
    }
    if (body.imageUrl !== undefined) {
      data.imageUrl =
        typeof body.imageUrl === "string" && body.imageUrl.trim() ? body.imageUrl.trim() : null;
    }
    if (body.order !== undefined && Number.isFinite(Number(body.order))) {
      data.order = Number(body.order);
    }
    if (typeof body.category === "string" && body.category.trim()) {
      data.categoryId = await resolveMenuCategoryId(body.category);
    }

    const updated = await prisma.menuItem.update({
      where: { id },
      data,
      include: { category: true },
    });

    await bestEffortSyncCatalogToMl();

    const customAliases = Array.isArray(body.aliases)
      ? body.aliases.map((a: unknown) => String(a).trim().toLowerCase()).filter(Boolean)
      : [];

    return NextResponse.json({ item: formatDbMenuItem(updated, customAliases) });
  } catch (error) {
    console.error("Error in PATCH /api/admin/menu/[id]:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui menu." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "ID menu tidak valid." }, { status: 400 });
    }

    await prisma.menuItem.delete({ where: { id } });
    await bestEffortSyncCatalogToMl();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error in DELETE /api/admin/menu/[id]:", error);
    return NextResponse.json(
      { error: "Gagal menghapus menu." },
      { status: 500 }
    );
  }
}
