import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json({ error: "Hanya Owner yang dapat mengubah akun staf." }, { status: 403 });
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
  }

  if (id === session.user.id && body.isActive === false) {
    return NextResponse.json(
      { error: "Anda tidak dapat menonaktifkan akun Owner Anda sendiri." },
      { status: 400 }
    );
  }

  const adminClient = createSupabaseAdminClient();

  if (typeof body.newPassword === "string" && body.newPassword.length > 0) {
    if (body.newPassword.length < 8) {
      return NextResponse.json({ error: "Kata sandi baru minimal 8 karakter." }, { status: 400 });
    }
    if (!adminClient) {
      return NextResponse.json(
        { error: "SUPABASE_SERVICE_ROLE_KEY belum diisi di web/.env untuk reset kata sandi." },
        { status: 503 }
      );
    }
    const { error: pwdError } = await adminClient.auth.admin.updateUserById(id, {
      password: body.newPassword,
    });
    if (pwdError) {
      return NextResponse.json(
        { error: pwdError.message || "Gagal memperbarui kata sandi staf." },
        { status: 400 }
      );
    }
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof body.isActive === "boolean") {
    updates.is_active = body.isActive;
  }
  if (typeof body.fullName === "string" && body.fullName.trim()) {
    updates.full_name = body.fullName.trim();
  }

  const supabase = adminClient ?? (await createSupabaseServerClient());
  const { data: updated, error } = await supabase
    .from("user_profiles")
    .update(updates)
    .eq("id", id)
    .select("id, email, full_name, role, is_active, created_at")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || "Gagal memperbarui status akun staf." },
      { status: 500 }
    );
  }

  if (typeof body.isActive === "boolean" && adminClient) {
    await adminClient.auth.admin
      .updateUserById(id, {
        ban_duration: body.isActive ? "none" : "876000h",
      })
      .catch(() => {});
  }

  return NextResponse.json({
    user: {
      id: updated.id as string,
      email: updated.email as string,
      fullName: updated.full_name as string,
      role: updated.role as "owner" | "admin",
      isActive: Boolean(updated.is_active),
      createdAt: updated.created_at as string,
    },
  });
}
