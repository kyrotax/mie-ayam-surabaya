import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const filter = searchParams.get("filter") || "all";
    const intent = searchParams.get("intent") || "all";
    const sentiment = searchParams.get("sentiment") || "all";

    const where: Record<string, unknown> = {};
    if (filter === "escalated") {
      where.escalateToOwner = true;
      where.isResolved = false;
    } else if (filter === "resolved") {
      where.isResolved = true;
    } else if (filter === "unresolved") {
      where.isResolved = false;
    }

    if (intent !== "all") {
      where.detectedIntent = intent;
    }
    if (sentiment === "positif" || sentiment === "negatif") {
      where.sentiment = sentiment;
    }

    const [logs, totalCount, escalatedOpenCount, positifCount, negatifCount] =
      await Promise.all([
        prisma.chatLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.chatLog.count(),
        prisma.chatLog.count({
          where: { escalateToOwner: true, isResolved: false },
        }),
        prisma.chatLog.count({ where: { sentiment: "positif" } }),
        prisma.chatLog.count({ where: { sentiment: "negatif" } }),
      ]);

    const totalAnalyzed = positifCount + negatifCount;

    return NextResponse.json({
      logs,
      summary: {
        total: totalCount,
        escalatedOpen: escalatedOpenCount,
        sentiment: {
          totalAnalyzed,
          positifCount,
          negatifCount,
          positifPct:
            totalAnalyzed > 0 ? Math.round((positifCount / totalAnalyzed) * 100) : 0,
          negatifPct:
            totalAnalyzed > 0 ? Math.round((negatifCount / totalAnalyzed) * 100) : 0,
        },
      },
      source: "prisma_sqlite",
    });
  } catch (error) {
    console.warn(
      "Prisma chatLog unavailable in GET /api/chatbot/logs, returning empty fallback:",
      error
    );
    return NextResponse.json({
      logs: [],
      summary: {
        total: 0,
        escalatedOpen: 0,
        sentiment: {
          totalAnalyzed: 0,
          positifCount: 0,
          negatifCount: 0,
          positifPct: 0,
          negatifPct: 0,
        },
      },
      source: "unavailable",
    });
  }
}
