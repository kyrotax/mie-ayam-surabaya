import type { Metadata } from "next";
import { supabase } from "@/src/supabaseClient";
import { getSignedFileUrl } from "@/lib/storage";
import MenuBoard from "@/components/public/MenuBoard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daftar Menu & Harga",
  description:
    "Daftar menu lengkap Mie Ayam Surabaya oriental: Mie Ayam Komplit, Pangsit, Bakso, dan aneka minuman segar seperti Es Teler dan Es Teh.",
};

export default async function MenuPage() {
  const { data: items } = await supabase
    .from("menu_items")
    .select("*")
    .order("order_index", { ascending: true })
    .order("id", { ascending: true });

  const resolvedItems = await Promise.all(
    (items ?? []).map(async (row) => ({
      ...row,
      resolvedImageUrl: row.image_url ? await getSignedFileUrl(row.image_url) : null,
    }))
  );

  const categoryMap: Record<
    string,
    { id: number; name: string; slug: string; order: number; items: ReturnType<typeof mapItem>[] }
  > = {};

  let catIdCounter = 1;

  function mapItem(row: (typeof resolvedItems)[number]) {
    return {
      id: Number(row.id),
      name: row.name as string,
      description: (row.description as string | null) ?? null,
      price: Number(row.price ?? 0),
      imageUrl: row.resolvedImageUrl,
      isAvailable: Boolean(row.is_available),
      isFeatured: false,
      badge: (row.name as string).toLowerCase().includes("komplit") ? "Best seller" : null,
    };
  }

  for (const item of resolvedItems) {
    const cat = (item.category as string) ?? "Lainnya";
    if (!categoryMap[cat]) {
      categoryMap[cat] = {
        id: catIdCounter++,
        name: cat,
        slug: cat.toLowerCase().replace(/\s+/g, "-"),
        order: (item.order_index as number) ?? 99,
        items: [],
      };
    }
    categoryMap[cat].items.push(mapItem(item));
  }

  const categories = Object.values(categoryMap).sort((a, b) => a.order - b.order);

  return (
    <>
      <section className="subhero">
        <div className="wrap">
          <h1>Menu & harga lengkap</h1>
          <p>
            Seluruh menu dibuat dari mie kenyal giling segar tiap pagi, disajikan hangat dengan kuah kaldu sapi dan ayam rempah. Pilih menu lalu kirim lewat WhatsApp.
          </p>
        </div>
      </section>

      <MenuBoard categories={categories} />
    </>
  );
}
