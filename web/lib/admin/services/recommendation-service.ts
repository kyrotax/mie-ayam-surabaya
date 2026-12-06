import type {
  BusinessRecommendationResponse,
  ChatLog,
  Order,
} from "../types";

export async function getWeeklyRecommendationsService(
  orders: Order[],
  chats: ChatLog[] = [],
  periodeHari = 7,
  maxInsights = 3
): Promise<BusinessRecommendationResponse> {
  const response = await fetch("/api/recommendations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      periode_hari: periodeHari,
      max_insights: maxInsights,
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        createdAt: o.createdAt,
        total: o.total,
        source: o.source,
        status: o.status,
        items: o.items.map((item) => ({
          name: item.name,
          qty: item.qty,
          price: item.price,
          subtotal: item.price * item.qty,
        })),
      })),
      chats: chats.map((c) => ({
        timestamp: c.timestamp,
        storeStatusAtTime: c.storeStatusAtTime,
      })),
    }),
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as
      | { message?: string }
      | null;
    throw new Error(
      errBody?.message || "Gagal memuat rekomendasi penjualan mingguan."
    );
  }

  return (await response.json()) as BusinessRecommendationResponse;
}
