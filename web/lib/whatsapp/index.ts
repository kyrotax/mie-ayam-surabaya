import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/db";
import {
  INITIAL_HOURS,
  INITIAL_MENU,
  INITIAL_STORE_STATUS,
} from "@/lib/admin/mock/seed";
import {
  predictChatIntent,
  type ChatIntent,
  type ChatIntentPrediction,
} from "@/lib/ml-client";
import { formatRupiah } from "@/lib/utils";
import { siteConfig } from "@/data/site.config";

export interface IncomingChatInput {
  message: string;
  senderId?: string;
  platform?: "web" | "whatsapp";
}

export interface IncomingChatResult {
  logId: number;
  reply: string;
  intent: ChatIntent;
  confidence: number;
  normalizedText: string;
  escalated: boolean;
  intentSource: "ml" | "fallback";
  replySource: "template" | "gemini" | "groq" | "db_fallback";
}

interface StoreGroundingContext {
  storeName: string;
  address: string;
  mapsUrl: string;
  whatsappNumber: string;
  isOpenNow: boolean;
  statusNote: string;
  nextOpenText: string | null;
  todayScheduleText: string;
  weeklyScheduleText: string;
  menuText: string;
  availableMenuCount: number;
}

const KELUHAN_KEYWORDS = [
  "kecewa",
  "komplain",
  "keluhan",
  "basi",
  "dingin",
  "lama",
  "suwe",
  "suwi",
  "salah",
  "kurang",
  "asin",
  "keras",
  "mentah",
  "kotor",
  "mahal banget",
  "jelek",
  "parah",
];

const OPERASIONAL_KEYWORDS = [
  "buka",
  "bukak",
  "tutup",
  "libur",
  "prei",
  "jam",
  "alamat",
  "lokasi",
  "dimana",
  "di mana",
  "maps",
  "sidoarjo",
  "taman pinang",
  "jadwal",
  "hari ini",
  "ready",
  "buka gak",
];

const PRODUK_KEYWORDS = [
  "mie",
  "menu",
  "harga",
  "porsi",
  "bakso",
  "pangsit",
  "ceker",
  "minum",
  "es",
  "teh",
  "jeruk",
  "halal",
  "komplit",
  "spesial",
  "jumbo",
  "pesan",
  "order",
  "piro",
  "berapa",
  "mak",
];

function fallbackClassifyIntent(message: string): ChatIntentPrediction {
  const lower = message.toLowerCase().trim();
  if (KELUHAN_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { intent: "keluhan", confidence: 0.72, normalized_text: lower };
  }
  if (/\b(?:cara|mau|ingin|bisa|boleh)\s+(?:pesan|order|memesan)(?:\b|$)/.test(lower)) {
    return { intent: "pemesanan", confidence: 0.72, normalized_text: lower };
  }
  if (OPERASIONAL_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { intent: "operasional", confidence: 0.72, normalized_text: lower };
  }
  if (PRODUK_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { intent: "tanya_produk", confidence: 0.72, normalized_text: lower };
  }
  return { intent: "oot", confidence: 0.65, normalized_text: lower };
}

async function classifyWithFallback(
  message: string
): Promise<{ prediction: ChatIntentPrediction; source: "ml" | "fallback" }> {
  try {
    const prediction = await predictChatIntent(message);
    return { prediction, source: "ml" };
  } catch (error) {
    console.warn("ML Chatbot service unavailable, using keyword fallback:", error);
    return { prediction: fallbackClassifyIntent(message), source: "fallback" };
  }
}

function asksForStoreLocation(message: string): boolean {
  const text = message.toLowerCase().replace(/[?!.,]+/g, " ").replace(/\s+/g, " ").trim();
  const place = "(?:lokasi(?:nya)?|alamat(?:nya)?|(?:link )?(?:google )?maps|(?:lokasi |alamat )?(?:toko|warung)(?:nya)?|(?:lokasi |alamat )?mie ayam surabaya)";
  const where = "(?:di ?mana|ke mana|mana)";
  return new RegExp(`^(?:${place}(?: ${where})?|${where} ${place})(?: (?:ya|kak|rek|min)){0,2}$`).test(text);
}

function computeIsOpenNow(
  status: { isOpen: boolean; manualOverride: boolean } | null,
  schedules: Array<{
    dayOfWeek: number;
    dayName: string;
    openTime: string;
    closeTime: string;
    isClosed: boolean;
  }>
): { isOpenNow: boolean; currentDay: number } {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const wibDate = new Date(utc + 3600000 * 7);
  const currentDay = wibDate.getDay();

  if (!status) {
    return { isOpenNow: true, currentDay };
  }
  if (status.manualOverride) {
    return { isOpenNow: status.isOpen, currentDay };
  }

  const currentMinutes = wibDate.getHours() * 60 + wibDate.getMinutes();
  const todaySchedule = schedules.find((s) => s.dayOfWeek === currentDay);
  if (!todaySchedule || todaySchedule.isClosed) {
    return { isOpenNow: false, currentDay };
  }

  const [openH, openM] = todaySchedule.openTime.split(":").map(Number);
  const [closeH, closeM] = todaySchedule.closeTime.split(":").map(Number);
  const openMinutes = openH * 60 + openM;
  const closeMinutes = closeH * 60 + closeM;

  return {
    isOpenNow: currentMinutes >= openMinutes && currentMinutes < closeMinutes,
    currentDay,
  };
}

interface GroundingMenuCategory {
  name: string;
  items: Array<{
    name: string;
    price: number;
    isAvailable: boolean;
    description?: string | null;
  }>;
}

function buildFallbackMenuCategories(): GroundingMenuCategory[] {
  const grouped = new Map<string, GroundingMenuCategory["items"]>();
  const sorted = [...INITIAL_MENU].sort((a, b) => a.order - b.order);
  for (const item of sorted) {
    const categoryName = item.category || "Makanan";
    const list = grouped.get(categoryName) ?? [];
    list.push({
      name: item.name,
      price: item.price,
      isAvailable: item.isAvailable,
      description: item.description,
    });
    grouped.set(categoryName, list);
  }
  return Array.from(grouped.entries()).map(([name, items]) => ({ name, items }));
}

function formatMenuGrounding(categories: GroundingMenuCategory[]): {
  menuText: string;
  availableMenuCount: number;
} {
  let availableMenuCount = 0;
  const menuLines: string[] = [];

  for (const cat of categories) {
    if (cat.items.length === 0) continue;
    menuLines.push(`[${cat.name}]`);
    for (const item of cat.items) {
      if (item.isAvailable) availableMenuCount += 1;
      const availability = item.isAvailable ? "Tersedia" : "Habis/Tidak tersedia";
      const desc = item.description ? ` (${item.description})` : "";
      menuLines.push(
        `- ${item.name}: ${formatRupiah(item.price)} [${availability}]${desc}`
      );
    }
  }

  return {
    menuText:
      menuLines.length > 0
        ? menuLines.join("\n")
        : "Menu belum tersedia di database.",
    availableMenuCount,
  };
}

async function loadLiveStoreGrounding(): Promise<StoreGroundingContext> {
  let profile: Awaited<ReturnType<typeof prisma.storeProfile.findFirst>> = null;
  let status: Awaited<ReturnType<typeof prisma.storeStatus.findFirst>> = null;
  let schedules: Awaited<ReturnType<typeof prisma.operatingSchedule.findMany>> = [];
  let categories: GroundingMenuCategory[] = [];

  try {
    [profile, status, schedules, categories] = await Promise.all([
      prisma.storeProfile.findFirst(),
      prisma.storeStatus.findFirst(),
      prisma.operatingSchedule.findMany({ orderBy: { dayOfWeek: "asc" } }),
      prisma.menuCategory.findMany({
        orderBy: { order: "asc" },
        include: {
          items: {
            orderBy: { order: "asc" },
          },
        },
      }),
    ]);
  } catch (err) {
    console.warn(
      "Prisma store grounding unavailable, falling back to siteConfig and seed data:",
      err
    );
  }

  const effectiveSchedules = schedules.length > 0 ? schedules : INITIAL_HOURS;
  const { isOpenNow, currentDay } = computeIsOpenNow(status, effectiveSchedules);
  const todaySchedule = effectiveSchedules.find((s) => s.dayOfWeek === currentDay);
  const todayScheduleText = todaySchedule
    ? todaySchedule.isClosed
      ? `${todaySchedule.dayName}: Tutup`
      : `${todaySchedule.dayName}: ${todaySchedule.openTime} - ${todaySchedule.closeTime} WIB`
    : "Setiap hari 09:00 - 21:00 WIB";

  const weeklyScheduleText =
    effectiveSchedules.length > 0
      ? effectiveSchedules
          .map((s) =>
            s.isClosed
              ? `- ${s.dayName}: Tutup`
              : `- ${s.dayName}: ${s.openTime} - ${s.closeTime} WIB`
          )
          .join("\n")
      : "- Buka setiap hari: 09:00 - 21:00 WIB";

  const hasDbMenu = categories.some((cat) => cat.items.length > 0);
  const { menuText, availableMenuCount } = formatMenuGrounding(
    hasDbMenu ? categories : buildFallbackMenuCategories()
  );

  return {
    storeName: profile?.name || siteConfig.brandName,
    address: profile?.address || siteConfig.kontak.alamat,
    mapsUrl: profile?.mapsUrl || siteConfig.kontak.mapsLink,
    whatsappNumber: profile?.whatsappNumber || siteConfig.kontak.wa,
    isOpenNow,
    statusNote:
      status?.statusNote ||
      (!status && INITIAL_STORE_STATUS.statusNote
        ? INITIAL_STORE_STATUS.statusNote
        : isOpenNow
          ? "Warung sedang buka, siap melayani pesanan Anda."
          : "Warung sedang tutup sementara."),
    nextOpenText: status
      ? (status.nextOpenText ?? null)
      : (INITIAL_STORE_STATUS.nextOpenText ?? null),
    todayScheduleText,
    weeklyScheduleText,
    menuText,
    availableMenuCount,
  };
}

function buildFallbackReply(
  intent: ChatIntent,
  ctx: StoreGroundingContext
): string {
  if (intent === "operasional") {
    const statusLine = ctx.isOpenNow
      ? `Saat ini ${ctx.storeName} sedang BUKA.`
      : `Saat ini ${ctx.storeName} sedang TUTUP.`;
    const nextLine =
      !ctx.isOpenNow && ctx.nextOpenText ? ` ${ctx.nextOpenText}.` : "";
    return (
      `${statusLine}${nextLine} (${ctx.statusNote})\n` +
      `Jadwal hari ini: ${ctx.todayScheduleText}.\n` +
      `Alamat: ${ctx.address}.\n` +
      `Untuk pemesanan cepat, silakan hubungi WhatsApp kami di wa.me/${ctx.whatsappNumber}.`
    );
  }

  const statusNote = ctx.isOpenNow
    ? "Warung saat ini sedang BUKA."
    : `Warung saat ini sedang TUTUP.${ctx.nextOpenText ? ` ${ctx.nextOpenText}.` : ""}`;

  return (
    `Berikut informasi menu ${ctx.storeName} (${statusNote}):\n\n` +
    `${ctx.menuText}\n\n` +
    `Jika ingin memesan, silakan langsung chat WhatsApp kami di wa.me/${ctx.whatsappNumber}.`
  );
}

function getCatalogLink(): string | undefined {
  const configured = process.env.CHATBOT_CATALOG_URL?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured || appUrl) {
    try {
      const url = configured ? new URL(configured) : new URL("/#menu", appUrl);
      if (url.protocol === "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
        return url.href;
      }
    } catch {
      // The GoFood storefront is reachable from WhatsApp during local demos.
    }
  }
  return siteConfig.kontak.gofoodUrl;
}

async function generateGroundedReply(
  userMessage: string,
  normalizedText: string,
  intent: ChatIntent,
  ctx: StoreGroundingContext
): Promise<{ reply: string; source: "gemini" | "groq" | "db_fallback" }> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!groqKey && !geminiKey) {
    return {
      reply: buildFallbackReply(intent, ctx),
      source: "db_fallback",
    };
  }

  const systemInstruction = [
    `Kamu adalah asisten pelanggan resmi untuk warung "${ctx.storeName}".`,
    "Jawablah dengan bahasa Indonesia yang ramah, ringkas, jelas, dan sopan (maksimal 4-6 baris).",
    "ATURAN KETAT:",
    "1. Gunakan HANYA data faktual di bawah ini. Jangan pernah mengarang menu, harga, promo, atau jam buka.",
    "2. Jika warung sedang TUTUP, sampaikan dengan sopan bahwa warung sedang tutup dan sebutkan jadwal buka berikutnya.",
    "3. Jika pelanggan ingin memesan atau bertanya detail di luar data, arahkan ke WhatsApp resmi warung.",
    "4. Jangan gunakan karakter em dash.",
    "",
    "=== DATA REAL-TIME WARUNG ===",
    `Nama Warung: ${ctx.storeName}`,
    `Status Saat Ini: ${ctx.isOpenNow ? "BUKA" : "TUTUP"}`,
    `Catatan Status: ${ctx.statusNote}`,
    `Info Buka Berikutnya: ${ctx.nextOpenText || "Sesuai jadwal reguler"}`,
    `Jadwal Hari Ini: ${ctx.todayScheduleText}`,
    `Alamat: ${ctx.address}`,
    `Google Maps: ${ctx.mapsUrl}`,
    `WhatsApp Pemesanan: wa.me/${ctx.whatsappNumber}`,
    "",
    "Jadwal Mingguan:",
    ctx.weeklyScheduleText,
    "",
    "Daftar Menu & Harga:",
    ctx.menuText,
  ].join("\n");

  const prompt = [
    `Intent terdeteksi: ${intent}`,
    `Pesan pelanggan: ${userMessage}`,
    normalizedText && normalizedText !== userMessage
      ? `Pesan setelah normalisasi: ${normalizedText}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    if (groqKey) {
      const model = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: prompt },
          ],
          max_completion_tokens: 600,
          ...(model.startsWith("openai/gpt-oss-") ? { reasoning_effort: "low" } : {}),
        }),
        signal: AbortSignal.timeout(12000),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);
      const data = await response.json() as { choices?: { message?: { content?: unknown } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) throw new Error("Empty Groq completion");
      return { reply: content.trim(), source: "groq" };
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen";
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: prompt,
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error("Empty Gemini output_text");
    }

    return { reply: text, source: "gemini" };
  } catch (error) {
    console.warn(`${groqKey ? "Groq" : "Gemini"} reply failed, using DB fallback:`, error);
    return {
      reply: buildFallbackReply(intent, ctx),
      source: "db_fallback",
    };
  }
}

export async function handleIncomingChat(
  input: IncomingChatInput
): Promise<IncomingChatResult> {
  const message = input.message.trim();
  if (!message) {
    throw new Error("Pesan tidak boleh kosong.");
  }

  const senderId = input.senderId?.trim() || "web-guest";
  const platform = input.platform || "web";

  const locationQuestion = asksForStoreLocation(message);
  const { prediction, source: intentSource } = locationQuestion
    ? { prediction: { intent: "operasional", confidence: 1, normalized_text: message }, source: "fallback" } as const
    : await classifyWithFallback(message);
  const { intent, confidence, normalized_text: normalizedText } = prediction;

  let botReply = "";
  let escalateToOwner = false;
  let isResolved = true;
  let replySource: IncomingChatResult["replySource"] = "template";

  if (locationQuestion) {
    const { storeName, address, mapsUrl } = await loadLiveStoreGrounding();
    botReply = `${storeName} berlokasi di ${address}.\nGoogle Maps: ${mapsUrl}`;
    replySource = "db_fallback";
  } else if (intent === "keluhan") {
    escalateToOwner = true;
    isResolved = false;
    let profile: Awaited<ReturnType<typeof prisma.storeProfile.findFirst>> = null;
    try {
      profile = await prisma.storeProfile.findFirst();
    } catch (err) {
      console.warn(
        "Prisma storeProfile lookup failed in keluhan handler, using siteConfig fallback:",
        err
      );
    }
    const storeName = profile?.name || siteConfig.brandName;
    const wa = profile?.whatsappNumber || siteConfig.kontak.wa;
    botReply =
      `Mohon maaf atas ketidaknyamanan yang Anda alami di ${storeName}. ` +
      `Keluhan Anda sudah kami catat untuk ditinjau pengelola warung. ` +
      `Anda juga dapat menghubungi langsung pemilik melalui WhatsApp di wa.me/${wa}.`;
  } else if (intent === "pemesanan") {
    const ctx = await loadLiveStoreGrounding();
    const status = ctx.isOpenNow ? "" : `Warung sedang tutup. ${ctx.nextOpenText || "Silakan cek jam operasional."}\n`;
    botReply =
      `${status}Untuk memesan, kirim nama menu dan jumlah porsi ke WhatsApp pemesanan: https://wa.me/${ctx.whatsappNumber}`;
  } else if (intent === "oot") {
    botReply =
      "Maaf, saya hanya dapat membantu informasi seputar menu, harga, jam buka, dan lokasi Mie Ayam Surabaya. " +
      "Silakan tanyakan seputar menu atau jadwal buka warung kami.";
  } else {
    const grounding = await loadLiveStoreGrounding();
    const generated = await generateGroundedReply(
      message,
      normalizedText,
      intent,
      grounding
    );
    botReply = generated.reply;
    replySource = generated.source;
  }

  const catalog = getCatalogLink();
  if (catalog && !botReply.includes(catalog)) {
    botReply = `${botReply}\n\nKatalog menu: ${catalog}`;
  }

  let logId = 0;
  try {
    const savedLog = await prisma.chatLog.create({
      data: {
        senderId,
        platform,
        userMessage: message,
        normalizedMessage: normalizedText,
        detectedIntent: intent,
        confidence,
        botReply,
        escalateToOwner,
        isResolved,
      },
    });
    logId = savedLog.id;
  } catch (err) {
    console.warn(
      "Failed to persist chatLog to Prisma, returning response without DB log:",
      err
    );
  }

  return {
    logId,
    reply: botReply,
    intent,
    confidence,
    normalizedText,
    escalated: escalateToOwner,
    intentSource,
    replySource,
  };
}
