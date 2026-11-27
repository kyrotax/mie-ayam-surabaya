import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/db";
import {
  predictChatIntent,
  type ChatIntent,
  type ChatIntentPrediction,
} from "@/lib/ml-client";
import { formatRupiah } from "@/lib/utils";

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
  replySource: "template" | "gemini" | "db_fallback";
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

async function loadLiveStoreGrounding(): Promise<StoreGroundingContext> {
  const [profile, status, schedules, categories] = await Promise.all([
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

  const { isOpenNow, currentDay } = computeIsOpenNow(status, schedules);
  const todaySchedule = schedules.find((s) => s.dayOfWeek === currentDay);
  const todayScheduleText = todaySchedule
    ? todaySchedule.isClosed
      ? `${todaySchedule.dayName}: Tutup`
      : `${todaySchedule.dayName}: ${todaySchedule.openTime} - ${todaySchedule.closeTime} WIB`
    : "Setiap hari 09:00 - 21:00 WIB";

  const weeklyScheduleText =
    schedules.length > 0
      ? schedules
          .map((s) =>
            s.isClosed
              ? `- ${s.dayName}: Tutup`
              : `- ${s.dayName}: ${s.openTime} - ${s.closeTime} WIB`
          )
          .join("\n")
      : "- Buka setiap hari: 09:00 - 21:00 WIB";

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
    storeName: profile?.name || "Mie Ayam Surabaya",
    address:
      profile?.address ||
      "Jl. Raya Taman Pinang Indah, Sidoarjo, Jawa Timur",
    mapsUrl:
      profile?.mapsUrl || "https://www.google.com/maps/place/MIE+AYAM+SURABAYA",
    whatsappNumber: profile?.whatsappNumber || "6282319195854",
    isOpenNow,
    statusNote:
      status?.statusNote ||
      (isOpenNow
        ? "Warung sedang buka, siap melayani pesanan Anda."
        : "Warung sedang tutup sementara."),
    nextOpenText: status?.nextOpenText ?? null,
    todayScheduleText,
    weeklyScheduleText,
    menuText:
      menuLines.length > 0
        ? menuLines.join("\n")
        : "Menu belum tersedia di database.",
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

async function generateGroundedGeminiReply(
  userMessage: string,
  normalizedText: string,
  intent: ChatIntent,
  ctx: StoreGroundingContext
): Promise<{ reply: string; source: "gemini" | "db_fallback" }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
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
    const ai = new GoogleGenAI({ apiKey });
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
    console.warn("Gemini API call failed, falling back to DB template:", error);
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

  const { prediction, source: intentSource } = await classifyWithFallback(message);
  const { intent, confidence, normalized_text: normalizedText } = prediction;

  let botReply = "";
  let escalateToOwner = false;
  let isResolved = true;
  let replySource: IncomingChatResult["replySource"] = "template";

  if (intent === "keluhan") {
    escalateToOwner = true;
    isResolved = false;
    const profile = await prisma.storeProfile.findFirst();
    const storeName = profile?.name || "Mie Ayam Surabaya";
    const wa = profile?.whatsappNumber || "6282319195854";
    botReply =
      `Mohon maaf atas ketidaknyamanan yang Anda alami di ${storeName}. ` +
      `Keluhan Anda sudah kami catat dan diteruskan ke pemilik warung agar segera ditindaklanjuti. ` +
      `Anda juga dapat menghubungi langsung pemilik melalui WhatsApp di wa.me/${wa}.`;
  } else if (intent === "oot") {
    botReply =
      "Maaf, saya hanya dapat membantu informasi seputar menu, harga, jam buka, dan lokasi Mie Ayam Surabaya. " +
      "Silakan tanyakan seputar menu atau jadwal buka warung kami.";
  } else {
    const grounding = await loadLiveStoreGrounding();
    const generated = await generateGroundedGeminiReply(
      message,
      normalizedText,
      intent,
      grounding
    );
    botReply = generated.reply;
    replySource = generated.source;
  }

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

  return {
    logId: savedLog.id,
    reply: botReply,
    intent,
    confidence,
    normalizedText,
    escalated: escalateToOwner,
    intentSource,
    replySource,
  };
}
