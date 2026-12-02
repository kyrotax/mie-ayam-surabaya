import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import {
  bestEffortSyncCatalogToMl,
  formatSupabaseMenuItem,
  normalizeSupabaseMenuCategory,
  type SupabaseMenuRow,
} from "@/lib/catalog";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cleanupUnusedMenuImage } from "@/lib/storage/server";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Sesi admin tidak valid atau sudah berakhir." }, { status: 401 });
    }
    if (admin.role !== "owner") {
      return NextResponse.json({ error: "Hanya Owner yang dapat mengubah menu dan harga." }, { status: 403 });
    }

    const { id: rawId } = await context.params;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "ID menu tidak valid." }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body.name === "string" && body.name.trim()) {
      updates.name = body.name.trim();
    }
    if (typeof body.description === "string") {
      updates.description = body.description.trim();
    }
    if (body.price !== undefined) {
      const price = Number(body.price);
      if (!Number.isFinite(price) || price < 0) {
        return NextResponse.json({ error: "Harga menu tidak valid." }, { status: 400 });
      }
      updates.price = Math.round(price);
    }
    if (body.isAvailable !== undefined) {
      updates.is_available = Boolean(body.isAvailable);
    }
    if (body.imageUrl !== undefined) {
      updates.image_url =
        typeof body.imageUrl === "string" && body.imageUrl.trim() ? body.imageUrl.trim() : null;
    }
    if (body.order !== undefined && Number.isFinite(Number(body.order))) {
      updates.order_index = Number(body.order);
    }
    if (typeof body.category === "string" && body.category.trim()) {
      updates.category = normalizeSupabaseMenuCategory(body.category);
    }
    if (Array.isArray(body.aliases)) {
      updates.aliases = Array.from(
        new Set(body.aliases.map((a: unknown) => String(a).trim().toLowerCase()).filter(Boolean))
      );
    }

    const supabase = await createSupabaseServerClient();

    let previousImageUrl: string | null = null;
    if (updates.image_url !== undefined) {
      const { data: existingRow } = await supabase
        .from("menu_items")
        .select("image_url")
        .eq("id", id)
        .maybeSingle();
      previousImageUrl = (existingRow?.image_url as string | null) ?? null;
    }

    const { data: updated, error } = await supabase
      .from("menu_items")
      .update(updates)
      .eq("id", id)
      .select("id, name, category, description, price, is_available, aliases, image_url, order_index")
      .single();

    if (error || !updated) {
      console.error("Supabase PATCH /api/admin/menu/[id] error:", error);
      return NextResponse.json(
        { error: error?.message || "Gagal memperbarui menu di database." },
        { status: error?.code === "PGRST116" ? 404 : 500 }
      );
    }

    if (
      updates.image_url !== undefined &&
      previousImageUrl &&
      previousImageUrl !== updated.image_url
    ) {
      await cleanupUnusedMenuImage(supabase, previousImageUrl, id);
    }

    await bestEffortSyncCatalogToMl();

    return NextResponse.json({ item: formatSupabaseMenuItem(updated as SupabaseMenuRow) });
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
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Sesi admin tidak valid atau sudah berakhir." }, { status: 401 });
    }
    if (admin.role !== "owner") {
      return NextResponse.json({ error: "Hanya Owner yang dapat mengubah menu dan harga." }, { status: 403 });
    }

    const { id: rawId } = await context.params;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "ID menu tidak valid." }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const { data: existingRow } = await supabase
      .from("menu_items")
      .select("image_url")
      .eq("id", id)
      .maybeSingle();

    const { error } = await supabase.from("menu_items").delete().eq("id", id);

    if (error) {
      console.error("Supabase DELETE /api/admin/menu/[id] error:", error);
      return NextResponse.json(
        { error: error.message || "Gagal menghapus menu dari database." },
        { status: 500 }
      );
    }

    if (existingRow?.image_url) {
      await cleanupUnusedMenuImage(supabase, existingRow.image_url as string, id);
    }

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
