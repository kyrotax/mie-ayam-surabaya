import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import { BUCKET_FALLBACKS } from "@/lib/storage/buckets";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function resolveAvatarUrl(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  avatarPath: string | null | undefined
): Promise<string | undefined> {
  if (!avatarPath) return undefined;
  for (const bucket of BUCKET_FALLBACKS) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(avatarPath, 3600);
    if (!error && data?.signedUrl) {
      return data.signedUrl;
    }
  }
  return undefined;
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json({ error: "Hanya Owner yang dapat mengelola akun staf." }, { status: 403 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("user_profiles")
    .select("id, email, full_name, role, is_active, avatar_path, created_at, updated_at")
    .order("role", { ascending: false })
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json(
      {
        users: [],
        serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
        error:
          error.code === "42P01" || error.code === "PGRST205"
            ? "Tabel user_profiles belum dibuat di Supabase. Jalankan file supabase-auth-rbac.sql terlebih dahulu."
            : error.message,
      },
      { status: 500 }
    );
  }

  const users = await Promise.all(
    (data ?? []).map(async (row) => ({
      id: row.id as string,
      email: row.email as string,
      fullName: (row.full_name as string) || (row.email as string),
      role: row.role as "owner" | "admin",
      isActive: Boolean(row.is_active),
      avatarUrl: await resolveAvatarUrl(supabase, row.avatar_path as string | null),
      createdAt: row.created_at as string,
    }))
  );

  return NextResponse.json({
    users,
    serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  });
}

export async function POST(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return NextResponse.json({ error: "Hanya Owner yang dapat menambah akun Admin." }, { status: 403 });
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      {
        error:
          "Konfigurasi server belum lengkap: tambahkan SUPABASE_SERVICE_ROLE_KEY di web/.env agar Owner dapat membuat akun Admin dari dashboard.",
      },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!fullName || fullName.length > 80) {
    return NextResponse.json({ error: "Nama lengkap wajib diisi (maks. 80 karakter)." }, { status: 400 });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Format email tidak valid." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Kata sandi minimal 8 karakter." }, { status: 400 });
  }

  const { data: createdAuth, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: fullName, role: "admin" },
    app_metadata: { role: "admin" },
  });

  if (authError || !createdAuth.user) {
    return NextResponse.json(
      { error: authError?.message || "Gagal membuat akun di Supabase Auth." },
      { status: 400 }
    );
  }

  const newUserId = createdAuth.user.id;
  const { data: profile, error: profileError } = await adminClient
    .from("user_profiles")
    .upsert({
      id: newUserId,
      email,
      full_name: fullName,
      role: "admin",
      is_active: true,
      updated_at: new Date().toISOString(),
    })
    .select("id, email, full_name, role, is_active, created_at")
    .single();

  if (profileError || !profile) {
    await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
    return NextResponse.json(
      { error: profileError?.message || "Gagal menyimpan profil staf di database." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      user: {
        id: profile.id as string,
        email: profile.email as string,
        fullName: profile.full_name as string,
        role: profile.role as "owner" | "admin",
        isActive: Boolean(profile.is_active),
        createdAt: profile.created_at as string,
      },
    },
    { status: 201 }
  );
}
