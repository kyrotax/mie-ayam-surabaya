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

    const [logs, totalCount, escalatedOpenCount] = await Promise.all([
      prisma.chatLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.chatLog.count(),
      prisma.chatLog.count({
        where: { escalateToOwner: true, isResolved: false },
      }),
    ]);

    return NextResponse.json({
      logs,
      summary: {
        total: totalCount,
        escalatedOpen: escalatedOpenCount,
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
      },
      source: "unavailable",
    });
  }
}
