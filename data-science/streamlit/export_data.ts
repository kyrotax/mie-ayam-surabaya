
import { generateSeedData } from "../../web/lib/admin/mock/seed.js";
import fs from "node:fs";
import path from "node:path";

// Lokasi folder output
const OUTPUT_DIR = path.resolve(
  process.cwd(),
  "data"
);

// Membuat folder data jika belum tersedia
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

// Mengambil data langsung dari seed.ts
const data = generateSeedData();

type SeedData = ReturnType<typeof generateSeedData>;

type OrderData = SeedData["orders"][number];
type OrderItemData = OrderData["items"][number];
type MenuData = SeedData["menu"][number];
type ChatLogData = SeedData["chatLogs"][number];

// Mengubah data menjadi format CSV
function toCSV(rows: readonly object[]): string {
  if (rows.length === 0) return "";

  const headers = Object.keys(rows[0]);

  function escapeCSV(value: unknown): string {
    if (value === null || value === undefined) return "";

    const text =
      typeof value === "object"
        ? JSON.stringify(value)
        : String(value);

    return `"${text.replace(/"/g, '""')}"`;
  }

  const dataRows = rows.map((row) => {
    const record = row as Record<string, unknown>;

    return headers
      .map((header) => escapeCSV(record[header]))
      .join(",");
  });

  return [
    headers.map(escapeCSV).join(","),
    ...dataRows,
  ].join("\n");
}


// Dataset transaksi
const transactions = data.orders.map((order: OrderData) => ({
  order_id: order.id,
  order_number: order.orderNumber,
  created_at: order.createdAt,
  total: order.total,
  source: order.source,
  status: order.status,
  created_by: order.createdBy,
}));

// Dataset detail transaksi
const transactionDetails = data.orders.flatMap(
  (order: OrderData) =>
    order.items.map((item: OrderItemData, index: number) => ({
      order_id: order.id,
      order_number: order.orderNumber,
      created_at: order.createdAt,
      source: order.source,
      item_number: index + 1,
      menu_item_id: item.menuItemId,
      menu_name: item.name,
      quantity: item.qty,
      unit_price: item.price,
      subtotal: item.qty * item.price,
      confidence: item.confidence,
    }))
);

// Dataset menu
const menus = data.menu.map((menu: MenuData) => ({
  menu_id: menu.id,
  menu_name: menu.name,
  category: menu.category,
  price: menu.price,
  is_available: menu.isAvailable,
  aliases: menu.aliases,
}));

// Dataset percakapan chatbot
const chatLogs = data.chatLogs.map((chat: ChatLogData) => ({
  chat_id: chat.id,
  timestamp: chat.timestamp,
  customer_message: chat.customerMessage,
  bot_reply: chat.botReply,
  store_status: chat.storeStatusAtTime,
}));


// Daftar dataset yang akan diekspor
type DatasetExport = {
  filename: string;
  rows: Record<string, unknown>[];
};

const datasets: DatasetExport[] = [
  {
    filename: "transaksi.csv",
    rows: transactions,
  },
  {
    filename: "detail_transaksi.csv",
    rows: transactionDetails,
  },
  {
    filename: "menu.csv",
    rows: menus,
  },
  {
    filename: "chat_logs.csv",
    rows: chatLogs,
  },
];

// Ekspor seluruh dataset
for (const dataset of datasets) {
  const filePath = path.join(OUTPUT_DIR, dataset.filename);

  fs.writeFileSync(
    filePath,
    "\uFEFF" + toCSV(dataset.rows),
    "utf-8"
  );

  console.log(
    `Berhasil mengekspor ${dataset.filename}: ${dataset.rows.length} baris`
  );
}

console.log("\nSeluruh dataset berhasil diekspor!");
