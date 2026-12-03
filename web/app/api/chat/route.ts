import { NextResponse } from "next/server";
import { z } from "zod";
import { handleIncomingChat } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const chatHistoryItemSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(600),
});

const chatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Pesan tidak boleh kosong.")
    .max(1000, "Pesan maksimal 1000 karakter."),
  senderId: z.string().trim().min(1).max(120).optional(),
  history: z.array(chatHistoryItemSchema).max(8).optional(),
});

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function getRateLimitKey(req: Request, senderId?: string): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  const firstIp = forwardedFor?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = firstIp || realIp;

  if (ip) {
    return `ip:${ip}`;
  }
  return `sender:${senderId || "web-guest"}`;
}

function checkRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();

  if (rateLimitStore.size > 500) {
    for (const [entryKey, entry] of rateLimitStore.entries()) {
      if (entry.resetAt <= now) {
        rateLimitStore.delete(entryKey);
      }
    }
  }

  const current = rateLimitStore.get(key);
  if (!current || current.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = chatSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Payload tidak valid.",
        },
        { status: 400 }
      );
    }

    const rateKey = getRateLimitKey(req, parsed.data.senderId);
    const { allowed, retryAfterSeconds } = checkRateLimit(rateKey);
    if (!allowed) {
      return NextResponse.json(
        {
          error: "Terlalu banyak permintaan. Silakan tunggu sebentar sebelum mengirim pesan lagi.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      );
    }

    const result = await handleIncomingChat({
      message: parsed.data.message,
      senderId: parsed.data.senderId,
      platform: "web",
      history: parsed.data.history,
    });

    return NextResponse.json({
      status: "ok",
      ...result,
    });
  } catch (error) {
    console.error("Error in POST /api/chat:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses pesan chatbot." },
      { status: 500 }
    );
  }
}
