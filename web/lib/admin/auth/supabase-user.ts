import type { SupabaseClient, User as SupabaseUser } from "@supabase/supabase-js";
import type { Role, SessionUser } from "../types";

export function resolveUserRole(user: SupabaseUser): Role | null {
  const appRole = String(user.app_metadata?.role || "").toLowerCase();
  if (appRole === "owner" || appRole === "admin") {
    return appRole;
  }

  const metadataRole = String(user.user_metadata?.role || "").toLowerCase();
  if (metadataRole === "owner" || metadataRole === "admin") {
    return metadataRole;
  }

  const email = (user.email || "").toLowerCase();
  if (email.includes("owner")) return "owner";
  if (email.includes("admin")) return "admin";
  return null;
}

export async function resolveAccountRoleFromDb(
  supabase: SupabaseClient,
  user: SupabaseUser
): Promise<{ role: Role | null; isActive: boolean; fullName?: string }> {
  try {
    const { data, error } = await supabase
      .from("user_profiles")
      .select("role, is_active, full_name")
      .eq("id", user.id)
      .maybeSingle();

    if (error) {
      // Table not created yet before running supabase-auth-rbac.sql
      if (error.code === "42P01" || error.code === "PGRST205") {
        return { role: resolveUserRole(user), isActive: true };
      }
      return { role: null, isActive: false };
    }

    if (data) {
      const dbRole = data.role === "owner" || data.role === "admin" ? data.role : null;
      return {
        role: dbRole,
        isActive: Boolean(data.is_active),
        fullName: typeof data.full_name === "string" ? data.full_name.trim() : undefined,
      };
    }

    // Row absent in user_profiles: allow only if app_metadata.role was explicitly provisioned
    const appRole = String(user.app_metadata?.role || "").toLowerCase();
    if (appRole === "owner" || appRole === "admin") {
      return { role: appRole, isActive: true };
    }
    return { role: null, isActive: false };
  } catch {
    return { role: resolveUserRole(user), isActive: true };
  }
}

export function toSessionUser(
  user: SupabaseUser,
  role: Role,
  overrideName?: string
): SessionUser {
  const email = user.email || "";
  const metadataName = String(
    user.user_metadata?.name || user.user_metadata?.full_name || ""
  ).trim();

  return {
    uid: user.id,
    name: overrideName || metadataName || email.split("@")[0] || "Pengelola Toko",
    email,
    role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60,
  };
}
