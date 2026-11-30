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
  try {
    const res = await fetch("/api/admin/menu", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = (await res.json()) as { items?: MenuItem[] };
    const items = Array.isArray(payload.items) ? payload.items : [];
    const sorted = [...items].sort((a, b) => a.order - b.order);
    const resolved = await resolveMenuImages(sorted);
    syncLocalMenuCache(resolved);
    return resolved;
  } catch (err) {
    console.error("Failed to fetch menu list from Prisma API, using local fallback:", err);
    return [...getDummyState().menu].sort((a, b) => a.order - b.order);
  }
}

export async function createMenuItemService(
  item: Omit<MenuItem, "id" | "order">
): Promise<MenuItem> {
  try {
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
      throw new Error(payload?.error || "Gagal menambahkan menu.");
    }

    const [resolved] = await resolveMenuImages([payload.item]);
    const state = getDummyState();
    syncLocalMenuCache([...state.menu, resolved].sort((a, b) => a.order - b.order));
    return resolved;
  } catch (err) {
    console.error("createMenuItemService API fallback:", err);
    const state = getDummyState();
    const maxId = state.menu.reduce((max, m) => Math.max(max, m.id), 0);
    const maxOrder = state.menu.reduce((max, m) => Math.max(max, m.order), 0);
    const newItem: MenuItem = { ...item, id: maxId + 1, order: maxOrder + 1 };
    saveDummyState({ ...state, menu: [...state.menu, newItem] });
    return newItem;
  }
}

export async function updateMenuItemService(
  id: number,
  updates: Partial<MenuItem>
): Promise<MenuItem> {
  try {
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
      throw new Error(payload?.error || "Gagal memperbarui menu.");
    }

    const [resolved] = await resolveMenuImages([payload.item]);
    const state = getDummyState();
    syncLocalMenuCache(state.menu.map((m) => (m.id === id ? resolved : m)));
    return resolved;
  } catch (err) {
    console.error("updateMenuItemService API fallback:", err);
    const state = getDummyState();
    const existing = state.menu.find((m) => m.id === id);
    if (!existing) throw new Error("Menu tidak ditemukan.");
    const updated: MenuItem = { ...existing, ...updates };
    saveDummyState({ ...state, menu: state.menu.map((m) => (m.id === id ? updated : m)) });
    return updated;
  }
}

export async function deleteMenuItemService(id: number): Promise<boolean> {
  try {
    const res = await fetch(`/api/admin/menu/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const state = getDummyState();
    syncLocalMenuCache(state.menu.filter((m) => m.id !== id));
  } catch (err) {
    console.error("deleteMenuItemService API fallback:", err);
    const state = getDummyState();
    saveDummyState({ ...state, menu: state.menu.filter((m) => m.id !== id) });
  }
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
