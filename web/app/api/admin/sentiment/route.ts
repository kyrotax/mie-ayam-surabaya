import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth/account";
import { prisma } from "@/lib/db";
import { siteConfig } from "@/data/site.config";
import {
  predictSentiment,
  predictSentimentBatch,
  type SentimentLabel,
} from "@/lib/ml-client";
import { classifySentimentFallback } from "@/lib/whatsapp/sentiment-fallback";

export const dynamic = "force-dynamic";

type SentimentResult = {
  sentiment: SentimentLabel;
  confidence: number;
  normalized_text: string;
  scores: Record<string, number>;
};

export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const reviews = siteConfig.testimoni.map((t, idx) => ({
      id: `review-${idx + 1}`,
      author: t.nama,
      rating: t.rating,
      text: t.teks,
      sourceType: "review" as const,
      platform: "Google Maps",
      cachedSentiment: null as SentimentLabel | null,
      cachedConfidence: null as number | null,
      normalizedCached: null as string | null,
    }));

    const recentChats = await prisma.chatLog
      .findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          senderId: true,
          platform: true,
          userMessage: true,
          normalizedMessage: true,
          detectedIntent: true,
          sentiment: true,
          sentimentConfidence: true,
          createdAt: true,
        },
      })
      .catch(() => []);

    const chatEntries = recentChats.map((c) => {
      const validCached =
        c.sentiment === "positif" || c.sentiment === "negatif"
          ? (c.sentiment as SentimentLabel)
          : null;
      return {
        id: `chat-${c.id}`,
        author: c.senderId,
        rating: null as number | null,
        text: c.userMessage,
        sourceType: "chat" as const,
        platform: c.platform === "whatsapp" ? "WhatsApp" : "Web Chat",
        detectedIntent: c.detectedIntent,
        createdAt: c.createdAt.toISOString(),
        cachedSentiment: validCached,
        cachedConfidence:
          validCached && typeof c.sentimentConfidence === "number"
            ? c.sentimentConfidence
            : null,
        normalizedCached: c.normalizedMessage,
      };
    });

    const combined = [...reviews, ...chatEntries];

    // Hanya kirim ke ML batch untuk ulasan & chat lama yang belum memiliki hasil sentimen tersimpan
    const indicesToPredict: number[] = [];
    const textsToPredict: string[] = [];
    combined.forEach((item, idx) => {
      if (!item.cachedSentiment) {
        indicesToPredict.push(idx);
        textsToPredict.push(item.text);
      }
    });

    let modelSource: "ml" | "fallback" = "ml";
    const resolvedPredictions: Array<SentimentResult | null> = combined.map((item) => {
      if (!item.cachedSentiment) return null;
      const conf = item.cachedConfidence ?? 0.85;
      return {
        sentiment: item.cachedSentiment,
        confidence: conf,
        normalized_text: item.normalizedCached || item.text,
        scores:
          item.cachedSentiment === "positif"
            ? { positif: conf, negatif: Number((1 - conf).toFixed(4)) }
            : { positif: Number((1 - conf).toFixed(4)), negatif: conf },
      };
    });

    if (textsToPredict.length > 0) {
      try {
        const batch = await predictSentimentBatch(textsToPredict);
        if (batch.items.length !== textsToPredict.length) {
          throw new Error("Batch prediction length mismatch");
        }
        batch.items.forEach((res, i) => {
          resolvedPredictions[indicesToPredict[i]] = {
            sentiment: res.sentiment,
            confidence: res.confidence,
            normalized_text: res.normalized_text,
            scores: res.scores,
          };
        });
      } catch (err) {
        console.warn("ML sentiment batch unavailable, using fallback:", err);
        modelSource = "fallback";
        indicesToPredict.forEach((targetIdx, i) => {
          resolvedPredictions[targetIdx] = classifySentimentFallback(textsToPredict[i]);
        });
      }
    }

    const items = combined.map((item, idx) => {
      const pred = resolvedPredictions[idx] ?? classifySentimentFallback(item.text);
      return {
        id: item.id,
        author: item.author,
        rating: item.rating,
        text: item.text,
        sourceType: item.sourceType,
        platform: item.platform,
        ...("detectedIntent" in item ? { detectedIntent: item.detectedIntent } : {}),
        ...("createdAt" in item ? { createdAt: item.createdAt } : {}),
        sentiment: pred.sentiment,
        confidence: pred.confidence,
        normalizedText: pred.normalized_text,
        scores: pred.scores,
      };
    });

    const positifCount = items.filter((i) => i.sentiment === "positif").length;
    const negatifCount = items.length - positifCount;
    const total = items.length;

    return NextResponse.json({
      summary: {
        total,
        positifCount,
        negatifCount,
        positifPct: total > 0 ? Math.round((positifCount / total) * 100) : 0,
        negatifPct: total > 0 ? Math.round((negatifCount / total) * 100) : 0,
        reviewCount: reviews.length,
        chatCount: chatEntries.length,
      },
      modelSource,
      items,
    });
  } catch (error) {
    console.error("Error in GET /api/admin/sentiment:", error);
    return NextResponse.json(
      { error: "Gagal menganalisis data sentimen." },
      { status: 500 }
    );
  }
}

const analyzeSchema = z.object({
  text: z.string().trim().min(1, "Teks ulasan tidak boleh kosong.").max(2000),
});

export async function POST(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = analyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Input tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await predictSentiment(parsed.data.text);
    return NextResponse.json({
      ...result,
      source: "ml",
    });
  } catch (err) {
    console.warn("ML sentiment unavailable, using fallback:", err);
    return NextResponse.json({
      ...classifySentimentFallback(parsed.data.text),
      source: "fallback",
    });
  }
}
