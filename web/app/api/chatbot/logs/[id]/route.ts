import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth/account";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  isResolved: z.boolean().default(true),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "ID log tidak valid." }, { status: 400 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
    }

    const updated = await prisma.chatLog.update({
      where: { id: numericId },
      data: { isResolved: parsed.data.isResolved },
    });

    return NextResponse.json({ log: updated });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code: unknown }).code)
        : "";
    if (code === "P2025") {
      return NextResponse.json(
        { error: "Log percakapan tidak ditemukan." },
        { status: 404 }
      );
    }

    console.warn("Error in PATCH /api/chatbot/logs/[id]:", error);
    return NextResponse.json(
      {
        error:
          "Log percakapan tidak dapat diperbarui karena database tidak tersedia atau read-only.",
      },
      { status: 503 }
    );
  }
}
