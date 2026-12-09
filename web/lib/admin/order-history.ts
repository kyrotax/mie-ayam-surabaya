import type { Order } from "./types";

const ranges = ["today", "7d", "30d", "custom", "all"] as const;
const sources = ["all", "foto", "manual"] as const;
const sortFields = ["orderNumber", "createdAt", "total"] as const;
export type SortField = (typeof sortFields)[number];
export type SortOrder = "desc" | "asc";

function choice<T extends string>(value: string | null, options: readonly T[], fallback: T) {
  return options.find((option) => option === value) ?? fallback;
}

export function readOrderHistory(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return {
    dateRangeFilter: choice(params.get("range"), ranges, "30d"),
    customStartDate: params.get("from") ?? "",
    customEndDate: params.get("to") ?? "",
    sourceFilter: choice(params.get("source"), sources, "all"),
    sortField: choice(params.get("sort"), sortFields, "createdAt"),
    sortOrder: choice(params.get("dir"), ["asc", "desc"] as const, "desc"),
    searchQuery: params.get("q") ?? "",
    currentPage: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export type OrderHistory = ReturnType<typeof readOrderHistory>;

export function orderHistoryParams(history: OrderHistory) {
  const params = new URLSearchParams();
  if (history.dateRangeFilter !== "30d") params.set("range", history.dateRangeFilter);
  if (history.customStartDate) params.set("from", history.customStartDate);
  if (history.customEndDate) params.set("to", history.customEndDate);
  if (history.sourceFilter !== "all") params.set("source", history.sourceFilter);
  if (history.sortField !== "createdAt") params.set("sort", history.sortField);
  if (history.sortOrder !== "desc") params.set("dir", history.sortOrder);
  if (history.searchQuery) params.set("q", history.searchQuery);
  if (history.currentPage > 1) params.set("page", String(history.currentPage));
  return params;
}

export function historyHref(history: OrderHistory) {
  const query = orderHistoryParams(history).toString();
  return query ? `/admin/pesanan?${query}` : "/admin/pesanan";
}

export function detailHref(id: string, history: OrderHistory, sequence: string) {
  const params = orderHistoryParams(history);
  params.set("seq", sequence);
  return `/admin/pesanan/${encodeURIComponent(id)}?${params}`;
}

export function sequenceStorageKey(userId: string | undefined, history: OrderHistory, sequence: string) {
  return JSON.stringify([userId, orderHistoryParams(history).toString(), sequence]);
}

export const toWibDateKey = (value: string | Date) =>
  new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

export function selectHistoryOrders(orders: Order[], history: OrderHistory) {
  const { dateRangeFilter, customStartDate, customEndDate, sourceFilter, searchQuery, sortField, sortOrder } = history;
  const today = new Date();
  const query = searchQuery.toLowerCase();
  const filtered = orders.filter((order) => {
    if (sourceFilter !== "all" && order.source !== sourceFilter) return false;
    const created = new Date(order.createdAt);
    if (dateRangeFilter === "today" && created.toDateString() !== today.toDateString()) return false;
    if (dateRangeFilter === "7d" || dateRangeFilter === "30d") {
      const days = dateRangeFilter === "7d" ? 7 : 30;
      if (today.getTime() - created.getTime() > days * 86400000) return false;
    }
    if (dateRangeFilter === "custom") {
      const date = toWibDateKey(created);
      if (customStartDate && date < customStartDate) return false;
      if (customEndDate && date > customEndDate) return false;
    }
    return !query.trim() || order.orderNumber.toLowerCase().includes(query) ||
      order.createdBy.toLowerCase().includes(query) ||
      order.items.some((item) => item.name.toLowerCase().includes(query));
  });

  return filtered.sort((a, b) => {
    let comparison: number;
    if (sortField === "orderNumber") {
      comparison = a.orderNumber.localeCompare(b.orderNumber, "id", { numeric: true });
    } else if (sortField === "total") {
      comparison = a.total - b.total;
    } else {
      comparison = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    }
    return sortOrder === "asc" ? comparison : -comparison;
  });
}

// Keep just the last opened sequence per tab. A copied URL can rebuild it from its filters.
const storageKey = "order-history-sequence";

export function rememberSequence(key: string, ids: string[]) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ key, ids }));
  } catch {
    // The query string also works when browser storage is unavailable.
  }
}

export function readSequence(key: string): string[] | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
    if (saved?.key === key && Array.isArray(saved.ids) && saved.ids.every((id: unknown) => typeof id === "string")) {
      return saved.ids;
    }
  } catch {
    // Rebuild an expired or unreadable sequence from the URL.
  }
}
