import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import {
  bestEffortSyncCatalogToMl,
  formatSupabaseMenuItem,
  normalizeSupabaseMenuCategory,
  type SupabaseMenuRow,
} from "@/lib/catalog";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function normalizeAliases(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.map((a) => String(a).trim().toLowerCase()).filter(Boolean))
  );
}

export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("menu_items")
      .select("id, name, category, description, price, is_available, aliases, image_url, order_index")
      .order("order_index", { ascending: true })
      .order("id", { ascending: true });

    if (error) {
      console.error("Supabase GET /api/admin/menu error:", error);
      return NextResponse.json(
        { items: [], error: `Gagal memuat daftar menu: ${error.message}` },
        { status: 500 }
      );
    }

    const items = ((data ?? []) as SupabaseMenuRow[]).map(formatSupabaseMenuItem);
    return NextResponse.json({ source: "supabase", items });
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
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Sesi admin tidak valid atau sudah berakhir." }, { status: 401 });
    }
    if (admin.role !== "owner") {
      return NextResponse.json({ error: "Hanya Owner yang dapat menambah menu." }, { status: 403 });
    }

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

    const categoryName = normalizeSupabaseMenuCategory(
      typeof body.category === "string" ? body.category : undefined
    );

    const supabase = await createSupabaseServerClient();

    const { data: maxOrderRow } = await supabase
      .from("menu_items")
      .select("order_index")
      .order("order_index", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextOrder =
      typeof body.order === "number" && Number.isFinite(body.order)
        ? body.order
        : Number(maxOrderRow?.order_index ?? 0) + 1;

    const customAliases = normalizeAliases(body.aliases);

    const { data: created, error } = await supabase
      .from("menu_items")
      .insert([
        {
          user_id: admin.user.id,
          name,
          category: categoryName,
          description: typeof body.description === "string" ? body.description.trim() : "",
          price: Math.round(price),
          image_url:
            typeof body.imageUrl === "string" && body.imageUrl.trim() ? body.imageUrl.trim() : null,
          is_available: body.isAvailable !== false,
          aliases: customAliases,
          order_index: nextOrder,
          updated_at: new Date().toISOString(),
        },
      ])
      .select("id, name, category, description, price, is_available, aliases, image_url, order_index")
      .single();

    if (error || !created) {
      console.error("Supabase POST /api/admin/menu error:", error);
      return NextResponse.json(
        { error: error?.message || "Gagal menambahkan menu ke database." },
        { status: 500 }
      );
    }

    await bestEffortSyncCatalogToMl();

    return NextResponse.json(
      { item: formatSupabaseMenuItem(created as SupabaseMenuRow) },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error in POST /api/admin/menu:", error);
    return NextResponse.json(
      { error: "Gagal menambahkan menu ke database." },
      { status: 500 }
    );
  }
}
