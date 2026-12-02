"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { storedAvatar } from "@/lib/admin/auth/account";
import { resolveAccountRoleFromDb } from "@/lib/admin/auth/supabase-user";
import { BUCKET_FALLBACKS } from "@/lib/storage/buckets";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function saveAccountProfile(accountId: string, form: FormData) {
  const value = form.get("name");
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 80) return { error: "Isi nama tampilan sepanjang 1 sampai 80 karakter." };

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== accountId) {
    return { error: "Sesi akun berubah. Muat ulang halaman sebelum menyimpan." };
  }
  const { role, isActive } = await resolveAccountRoleFromDb(supabase, user);
  if (!role || !isActive) {
    return { error: "Sesi akun berubah atau dinonaktifkan. Muat ulang halaman sebelum menyimpan." };
  }
  const previous = storedAvatar(user);
  const photo = form.get("avatar");
  let uploaded: { bucket: string; path: string } | undefined;
  if (photo !== null) {
    if (typeof photo === "string" || photo.type !== "image/jpeg" || photo.size > 512 * 1024) {
      return { error: "Foto tidak dapat diproses. Pilih foto lain." };
    }
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return { error: "Berkas foto tidak valid." };
    const path = `${user.id}/avatars/profile/${randomUUID()}.jpg`;
    for (const bucket of BUCKET_FALLBACKS) {
      const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: "image/jpeg" });
      if (!error) {
        uploaded = { bucket, path };
        break;
      }
      if (!/bucket not found/i.test(error.message)) break;
    }
    if (!uploaded) return { error: "Foto belum terunggah ke penyimpanan. Coba lagi." };
  }
  const metadata = uploaded ? { name, avatar_path: uploaded.path, avatar_bucket: uploaded.bucket } : { name };
  const { data, error } = await supabase.auth.updateUser({ data: metadata });
  if (error || !data.user) {
    if (uploaded && error?.status && error.status < 500) await supabase.storage.from(uploaded.bucket).remove([uploaded.path]);
    return { error: "Perubahan profil belum terkonfirmasi. Muat ulang sebelum mencoba lagi." };
  }

  // Sync display name and avatar path to public.user_profiles so Owner sees Admin's latest profile
  const profilePatch: Record<string, unknown> = {
    full_name: name,
    updated_at: new Date().toISOString(),
  };
  if (uploaded) {
    profilePatch.avatar_path = uploaded.path;
  }
  await supabase.from("user_profiles").update(profilePatch).eq("id", user.id);

  revalidatePath("/admin", "layout");
  if (uploaded && previous) await supabase.storage.from(previous.bucket).remove([previous.path]).catch(() => {});
  return { name };
}

export async function updateAccountPassword(accountId: string, form: FormData) {
  const newPassword = String(form.get("newPassword") || "");
  const confirmPassword = String(form.get("confirmPassword") || "");

  if (newPassword.length < 8) {
    return { error: "Kata sandi baru minimal harus 8 karakter." };
  }
  if (newPassword !== confirmPassword) {
    return { error: "Konfirmasi kata sandi tidak cocok." };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || user.id !== accountId) {
    return { error: "Sesi akun berubah. Muat ulang halaman sebelum menyimpan." };
  }
  const { role, isActive } = await resolveAccountRoleFromDb(supabase, user);
  if (!role || !isActive) {
    return { error: "Sesi akun berubah atau dinonaktifkan. Muat ulang halaman sebelum menyimpan." };
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    return { error: error.message || "Kata sandi gagal diperbarui. Coba lagi." };
  }

  return { ok: true };
}
