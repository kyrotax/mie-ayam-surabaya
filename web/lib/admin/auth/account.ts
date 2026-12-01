import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { BUCKET_FALLBACKS } from "@/lib/storage/buckets";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Role } from "../types";
import { resolveUserRole, toSessionUser } from "./supabase-user";

export function storedAvatar(user: User) {
  const { avatar_path: path, avatar_bucket: bucket } = user.user_metadata;
  if (typeof path !== "string" || !BUCKET_FALLBACKS.includes(bucket)) return null;
  const [uid, folder, item, file, ...rest] = path.split("/");
  if (uid !== user.id || folder !== "avatars" || item !== "profile" || rest.length || !/^[a-f0-9-]{36}\.jpg$/.test(file)) return null;
  return { path, bucket: bucket as string };
}

export const getPanelAccount = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login?reason=expired");
  const role = resolveUserRole(user);
  if (!role) redirect("/admin/akses-ditolak");
  const avatar = storedAvatar(user);
  const account = toSessionUser(user, role);
  if (avatar) {
    const { data } = await supabase.storage.from(avatar.bucket).createSignedUrl(avatar.path, 86400);
    account.avatarUrl = data?.signedUrl;
  }
  return account;
});

/**
 * Resolves the authenticated admin or owner session for API routes without redirecting.
 */
export async function requireAdmin(): Promise<{ user: User; role: Role } | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const role = resolveUserRole(user);
  if (!role) return null;
  return { user, role };
}
