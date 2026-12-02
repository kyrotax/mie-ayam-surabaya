import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { BUCKET_FALLBACKS } from "@/lib/storage/buckets";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, type Action } from "../permissions";
import type { Role } from "../types";
import { resolveAccountRoleFromDb, toSessionUser } from "./supabase-user";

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
  const { role, isActive, fullName } = await resolveAccountRoleFromDb(supabase, user);
  if (!isActive && role) redirect("/admin/akses-ditolak?reason=inactive");
  if (!role || !isActive) redirect("/admin/akses-ditolak");
  const avatar = storedAvatar(user);
  const account = toSessionUser(user, role, fullName);
  if (avatar) {
    const { data } = await supabase.storage.from(avatar.bucket).createSignedUrl(avatar.path, 86400);
    account.avatarUrl = data?.signedUrl;
  }
  return account;
});

/**
 * Ensures the active panel session has the given permission, otherwise redirects.
 */
export async function requirePanelPermission(action: Action) {
  const account = await getPanelAccount();
  if (!can(account.role, action)) {
    redirect("/admin/akses-ditolak");
  }
  return account;
}

/**
 * Resolves the authenticated active admin or owner session for API routes without redirecting.
 */
export async function requireAdmin(): Promise<{ user: User; role: Role } | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { role, isActive } = await resolveAccountRoleFromDb(supabase, user);
  if (!role || !isActive) return null;
  return { user, role };
}

/**
 * Resolves an authenticated active Owner session for Owner-only API routes.
 */
export async function requireOwner(): Promise<{ user: User; role: "owner" } | null> {
  const session = await requireAdmin();
  if (!session || session.role !== "owner") return null;
  return { user: session.user, role: "owner" };
}
