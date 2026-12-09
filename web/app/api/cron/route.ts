// Cron job: laporan harian & pembersihan log percakapan selesai (> 90 hari)
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const RETENTION_DAYS = 90;

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = req.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let deletedResolvedChatLogs = 0;

  try {
    const result = await prisma.chatLog.deleteMany({
      where: {
        isResolved: true,
        createdAt: { lt: cutoff },
      },
    });
    deletedResolvedChatLogs = result.count;
  } catch (err) {
    console.warn("ChatLog retention cleanup skipped:", err);
  }

  return NextResponse.json({
    status: "cron executed",
    retentionDays: RETENTION_DAYS,
    deletedResolvedChatLogs,
  });
}
