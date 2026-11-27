import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveUserRole } from "@/lib/admin/auth/supabase-user";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const role = resolveUserRole(user);
  return role ? user : null;
}

export async function GET(req: Request) {
  const user = await requireAdmin();
  if (!user) {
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
    });
  } catch (error) {
    console.error("Error in GET /api/chatbot/logs:", error);
    return NextResponse.json(
      { error: "Gagal memuat log percakapan chatbot." },
      { status: 500 }
    );
  }
}
