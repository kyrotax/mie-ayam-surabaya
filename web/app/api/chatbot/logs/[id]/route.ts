import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveUserRole } from "@/lib/admin/auth/supabase-user";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  isResolved: z.boolean().default(true),
});

async function requireAdmin() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const role = resolveUserRole(user);
  return role ? user : null;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await requireAdmin();
  if (!user) {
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
    console.error("Error in PATCH /api/chatbot/logs/[id]:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status log percakapan." },
      { status: 500 }
    );
  }
}
