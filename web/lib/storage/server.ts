import type { SupabaseClient } from "@supabase/supabase-js";
import { BUCKET_FALLBACKS } from "./buckets";

/**
 * Extracts a relative Supabase Storage object path from a stored `image_url`.
 * Returns `null` for local static assets (`/images/...`), `data:` URLs, or external URLs.
 */
export function extractInternalStoragePath(imageUrl: string | null | undefined): string | null {
  const raw = (imageUrl || "").trim();
  if (!raw) return null;
  if (raw.startsWith("/images/") || raw.startsWith("data:")) return null;

  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      const markers = [
        "/storage/v1/object/public/",
        "/storage/v1/object/sign/",
        "/storage/v1/object/authenticated/",
      ];
      for (const marker of markers) {
        const idx = parsed.pathname.indexOf(marker);
        if (idx !== -1) {
          const rest = parsed.pathname.slice(idx + marker.length);
          const slashIdx = rest.indexOf("/");
          if (slashIdx !== -1) {
            const bucket = rest.slice(0, slashIdx);
            const path = decodeURIComponent(rest.slice(slashIdx + 1));
            if (BUCKET_FALLBACKS.includes(bucket) && path) {
              return path;
            }
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  if (raw.startsWith("/")) return null;
  return raw.replace(/^\/+/, "");
}

/**
 * Deletes a menu image from Supabase Storage only if it is an internal Storage path
 * and is no longer referenced by any other row in `menu_items`.
 * Best-effort: never throws so database mutations remain authoritative.
 */
export async function cleanupUnusedMenuImage(
  supabase: SupabaseClient,
  imageUrl: string | null | undefined,
  excludeMenuId?: number
): Promise<void> {
  const storagePath = extractInternalStoragePath(imageUrl);
  if (!storagePath || !imageUrl) return;

  try {
    const candidates = Array.from(new Set([imageUrl.trim(), storagePath]));
    let refQuery = supabase
      .from("menu_items")
      .select("id", { count: "exact", head: true })
      .in("image_url", candidates);

    if (excludeMenuId !== undefined) {
      refQuery = refQuery.neq("id", excludeMenuId);
    }

    const { count, error: refError } = await refQuery;
    if (refError) {
      console.warn("Skipping Storage cleanup due to reference check error:", refError.message);
      return;
    }
    if ((count ?? 0) > 0) {
      return;
    }

    for (const bucket of BUCKET_FALLBACKS) {
      const { data, error } = await supabase.storage.from(bucket).remove([storagePath]);
      if (!error && Array.isArray(data) && data.length > 0) {
        break;
      }
    }
  } catch (err) {
    console.warn("Best-effort Storage cleanup failed:", err);
  }
}
