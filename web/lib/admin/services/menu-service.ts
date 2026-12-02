import { MenuItem } from "../types";
import { getDummyState, saveDummyState } from "../mock/store";
import { getSignedFileUrl } from "@/lib/storage";

async function resolveMenuImages(items: MenuItem[]): Promise<MenuItem[]> {
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      imageUrl: item.imageUrl ? await getSignedFileUrl(item.imageUrl) : undefined,
    }))
  );
}

function syncLocalMenuCache(items: MenuItem[]) {
  if (typeof window === "undefined") return;
  try {
    const state = getDummyState();
    saveDummyState({ ...state, menu: items });
  } catch {
    // Abaikan kegagalan cache lokal
  }
}

export async function getMenuListService(): Promise<MenuItem[]> {
  const res = await fetch("/api/admin/menu", { cache: "no-store" });
  const payload = (await res.json().catch(() => null)) as {
    items?: MenuItem[];
    error?: string;
  } | null;

  if (!res.ok) {
    throw new Error(payload?.error || `Gagal memuat daftar menu (HTTP ${res.status}).`);
  }

  const items = Array.isArray(payload?.items) ? payload.items : [];
  const sorted = [...items].sort((a, b) => a.order - b.order);
  const resolved = await resolveMenuImages(sorted);
  syncLocalMenuCache(resolved);
  return resolved;
}

export async function createMenuItemService(
  item: Omit<MenuItem, "id" | "order">
): Promise<MenuItem> {
  const res = await fetch("/api/admin/menu", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item),
  });
  const payload = (await res.json().catch(() => null)) as {
    item?: MenuItem;
    error?: string;
  } | null;

  if (!res.ok || !payload?.item) {
    throw new Error(payload?.error || "Gagal menambahkan menu ke database.");
  }

  const [resolved] = await resolveMenuImages([payload.item]);
  const state = getDummyState();
  syncLocalMenuCache([...state.menu, resolved].sort((a, b) => a.order - b.order));
  return resolved;
}

export async function updateMenuItemService(
  id: number,
  updates: Partial<MenuItem>
): Promise<MenuItem> {
  const res = await fetch(`/api/admin/menu/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updates),
  });
  const payload = (await res.json().catch(() => null)) as {
    item?: MenuItem;
    error?: string;
  } | null;

  if (!res.ok || !payload?.item) {
    throw new Error(payload?.error || "Gagal memperbarui menu di database.");
  }

  const [resolved] = await resolveMenuImages([payload.item]);
  const state = getDummyState();
  syncLocalMenuCache(state.menu.map((m) => (m.id === id ? resolved : m)));
  return resolved;
}

export async function deleteMenuItemService(id: number): Promise<boolean> {
  const res = await fetch(`/api/admin/menu/${id}`, {
    method: "DELETE",
  });
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) {
    throw new Error(payload?.error || `Gagal menghapus menu (HTTP ${res.status}).`);
  }
  const state = getDummyState();
  syncLocalMenuCache(state.menu.filter((m) => m.id !== id));
  return true;
}

export async function toggleMenuAvailabilityService(
  id: number,
  isAvailable: boolean
): Promise<MenuItem> {
  return updateMenuItemService(id, { isAvailable });
}

export async function reorderMenuService(
  id: number,
  direction: "up" | "down"
): Promise<MenuItem[]> {
  const currentList = await getMenuListService();
  const index = currentList.findIndex((m) => m.id === id);
  if (index === -1) return currentList;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= currentList.length) return currentList;

  const currentItem = currentList[index];
  const targetItem = currentList[targetIndex];

  await Promise.all([
    updateMenuItemService(currentItem.id, { order: targetItem.order }),
    updateMenuItemService(targetItem.id, { order: currentItem.order }),
  ]);

  return getMenuListService();
}
