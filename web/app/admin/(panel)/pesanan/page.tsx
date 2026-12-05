"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FeedbackStagingSummary, MenuItem, Order, OrderItem } from "@/lib/admin/types";
import { deleteOrderService, getOrdersService } from "@/lib/admin/services/order-service";
import { getMenuListService } from "@/lib/admin/services/menu-service";
import { getDummyState, saveDummyState } from "@/lib/admin/mock/store";
import { supabase } from "@/src/supabaseClient";
import { can } from "@/lib/admin/permissions";
import { usePanelUser } from "@/components/admin/shell/PanelShell";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { DataTable, Column } from "@/components/admin/ui/DataTable";
import { ErrorState } from "@/components/admin/ui/ErrorState";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { Modal } from "@/components/admin/ui/Modal";
import { useToast } from "@/components/admin/ui/Toast";
import { ManualOrderModal } from "@/components/admin/features/ManualOrderModal";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit,
  Minus,
  PenLine,
  Plus,
  ReceiptText,
  ScanLine,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  UtensilsCrossed,
} from "lucide-react";

type DateRangeFilter = "today" | "7d" | "30d" | "custom" | "all";
type SourceFilter = "all" | "foto" | "manual";
type SortField = "orderNumber" | "createdAt" | "total";
type SortOrder = "desc" | "asc";

const toWibDateKey = (value: string | Date) =>
  new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

function SortableHeader({
  label,
  field,
  activeField,
  sortOrder,
  onToggle,
  align = "left",
}: {
  label: string;
  field: SortField;
  activeField: SortField;
  sortOrder: SortOrder;
  onToggle: (field: SortField) => void;
  align?: "left" | "right";
}) {
  const isActive = activeField === field;
  const Icon = !isActive ? ArrowUpDown : sortOrder === "asc" ? ArrowUp : ArrowDown;
  const nextLabel = isActive
    ? sortOrder === "desc"
      ? `Urutkan ${label} naik (ASC)`
      : `Urutkan ${label} turun (DESC)`
    : `Urutkan berdasarkan ${label}`;

  return (
    <button
      type="button"
      onClick={() => onToggle(field)}
      aria-label={nextLabel}
      title={nextLabel}
      className={`inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[11px] font-semibold transition-colors hover:text-[#A30D15] ${
        align === "right" ? "ml-auto justify-end" : ""
      } ${isActive ? "text-[#A30D15]" : "text-[#51463E]"}`}
    >
      <span>{label}</span>
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-[#C8101A]" : "text-[#8A7E75]"}`}
        strokeWidth={2}
        aria-hidden="true"
      />
    </button>
  );
}

export default function AdminPesananPage() {
  const router = useRouter();
  const panelUser = usePanelUser();
  const canDeleteOrder = panelUser ? can(panelUser.role, "manage_confirmed_order") : true;
  const { sukses, bahaya } = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [dateRangeFilter, setDateRangeFilter] = useState<DateRangeFilter>("30d");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [stagingSummary, setStagingSummary] = useState<FeedbackStagingSummary | null>(null);

  // Edit & Hapus langsung di tabel
  const [menuList, setMenuList] = useState<MenuItem[]>([]);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editItems, setEditItems] = useState<OrderItem[]>([]);
  const [editNotes, setEditNotes] = useState("");
  const [editAddMenuId, setEditAddMenuId] = useState<string>("");
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const pageSize = 10;

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const data = await getOrdersService();
      setOrders(data);
    } catch (err) {
      console.error(err);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }

    try {
      const res = await fetch("/api/admin/feedback-staging?status=pending&limit=1", {
        cache: "no-store",
      });
      if (res.ok) {
        const payload = await res.json();
        if (payload?.mlReachable && payload.summary) {
          setStagingSummary(payload.summary);
        }
      }
    } catch {
      // Best-effort notification banner
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const openEditOrder = async (order: Order) => {
    setEditingOrder(order);
    setEditItems(order.items.map((item) => ({ ...item })));
    setEditNotes(order.notes || "");
    setEditAddMenuId("");
    setEditError(null);
    if (menuList.length === 0) {
      try {
        const menus = await getMenuListService();
        setMenuList(menus);
      } catch {
        // tetap bisa ubah porsi item yang ada
      }
    }
  };

  const handleSaveEditOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    const validItems = editItems.filter((item) => item.qty > 0);
    if (validItems.length === 0) {
      setEditError("Pesanan harus memiliki minimal 1 item.");
      return;
    }

    const nextTotal = validItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    const nextNotes = editNotes.trim() || undefined;
    setIsSavingEdit(true);
    setEditError(null);

    try {
      if (editingOrder.id.startsWith("ord_")) {
        const state = getDummyState();
        saveDummyState({
          ...state,
          orders: state.orders.map((o) =>
            o.id === editingOrder.id
              ? { ...o, items: validItems, total: nextTotal, notes: nextNotes }
              : o
          ),
        });
      } else {
        const { error } = await supabase
          .from("orders")
          .update({
            items: validItems,
            total: nextTotal,
            notes: nextNotes ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingOrder.id);
        if (error) throw new Error(error.message);
      }

      setOrders((prev) =>
        prev.map((o) =>
          o.id === editingOrder.id
            ? { ...o, items: validItems, total: nextTotal, notes: nextNotes }
            : o
        )
      );
      sukses(`Pesanan ${editingOrder.orderNumber} berhasil diperbarui.`);
      setEditingOrder(null);
    } catch (err: any) {
      setEditError(err?.message || "Gagal menyimpan perubahan pesanan.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteOrderService(deleteTarget.id);
      setOrders((prev) => prev.filter((o) => o.id !== deleteTarget.id));
      sukses(`Pesanan ${deleteTarget.orderNumber} berhasil dihapus.`);
      setDeleteTarget(null);
    } catch {
      bahaya("Gagal menghapus pesanan.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortOrder(field === "orderNumber" ? "asc" : "desc");
    }
    setCurrentPage(1);
  };

  const filteredAndSortedOrders = useMemo(() => {
    const now = Date.now();
    const today = new Date();

    const filtered = orders.filter((order) => {
      const orderTime = new Date(order.createdAt).getTime();

      if (dateRangeFilter === "today") {
        const created = new Date(order.createdAt);
        if (
          created.getFullYear() !== today.getFullYear() ||
          created.getMonth() !== today.getMonth() ||
          created.getDate() !== today.getDate()
        ) {
          return false;
        }
      } else if (dateRangeFilter === "7d") {
        if (now - orderTime > 7 * 24 * 60 * 60 * 1000) return false;
      } else if (dateRangeFilter === "30d") {
        if (now - orderTime > 30 * 24 * 60 * 60 * 1000) return false;
      } else if (dateRangeFilter === "custom") {
        const orderKey = toWibDateKey(order.createdAt);
        if (customStartDate && orderKey < customStartDate) return false;
        if (customEndDate && orderKey > customEndDate) return false;
      }

      if (sourceFilter !== "all" && order.source !== sourceFilter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchNum = order.orderNumber.toLowerCase().includes(q);
        const matchMenu = order.items.some((i) => i.name.toLowerCase().includes(q));
        const matchCashier = order.createdBy.toLowerCase().includes(q);
        if (!matchNum && !matchMenu && !matchCashier) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let comparison = 0;
      if (sortField === "orderNumber") {
        comparison = a.orderNumber.localeCompare(b.orderNumber, "id", { numeric: true });
      } else if (sortField === "total") {
        comparison = a.total - b.total;
      } else {
        comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });
  }, [orders, dateRangeFilter, customStartDate, customEndDate, sourceFilter, searchQuery, sortField, sortOrder]);

  const totalPages = Math.ceil(filteredAndSortedOrders.length / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = filteredAndSortedOrders.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const summaryStats = useMemo(() => {
    const count = filteredAndSortedOrders.length;
    const revenue = filteredAndSortedOrders.reduce((sum, o) => sum + o.total, 0);
    const average = count > 0 ? Math.round(revenue / count) : 0;
    const portions = filteredAndSortedOrders.reduce(
      (sum, o) => sum + o.items.reduce((itemSum, i) => itemSum + i.qty, 0),
      0
    );
    return { count, revenue, average, portions };
  }, [filteredAndSortedOrders]);

  const handleExportCSV = () => {
    if (filteredAndSortedOrders.length === 0) return;
    const headers = [
      "Nomor Pesanan",
      "Waktu",
      "Sumber",
      "Rincian Menu",
      "Total Porsi",
      "Total (Rp)",
      "Kasir",
    ];
    const rows = filteredAndSortedOrders.map((o) => {
      const itemSummary = o.items.map((i) => `${i.name} x${i.qty}`).join("; ");
      const totalQty = o.items.reduce((sum, i) => sum + i.qty, 0);
      return [
        o.orderNumber,
        `"${new Date(o.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}"`,
        o.source === "foto" ? "Foto Catatan" : "Manual",
        `"${itemSummary.replace(/"/g, '""')}"`,
        totalQty,
        o.total,
        `"${o.createdBy.replace(/"/g, '""')}"`,
      ];
    });

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `pesanan-mie-ayam-${sortField}-${sortOrder}-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const columns: Column<Order>[] = [
    {
      header: (
        <SortableHeader
          label="No. Pesanan"
          field="orderNumber"
          activeField={sortField}
          sortOrder={sortOrder}
          onToggle={handleSortToggle}
        />
      ),
      className: "whitespace-nowrap font-mono text-xs font-bold text-[#1F1514]",
      render: (o) => (
        <span className="inline-flex items-center rounded-md bg-[#FAF7F5] px-2 py-1 font-mono text-xs font-bold text-[#1F1514] ring-1 ring-[#E7E0D8]">
          {o.orderNumber}
        </span>
      ),
    },
    {
      header: (
        <SortableHeader
          label="Waktu"
          field="createdAt"
          activeField={sortField}
          sortOrder={sortOrder}
          onToggle={handleSortToggle}
        />
      ),
      className: "whitespace-nowrap",
      render: (o) => (
        <span className="text-xs font-medium text-[#51463E]">
          {new Date(o.createdAt).toLocaleDateString("id-ID", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Jakarta",
          })}{" "}
          WIB
        </span>
      ),
    },
    {
      header: "Sumber",
      className: "whitespace-nowrap",
      render: (o) => (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            o.source === "foto"
              ? "bg-[#FDECEB] text-[#A30D15]"
              : "bg-[#F3EFE9] text-[#51463E]"
          }`}
        >
          {o.source === "foto" ? (
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {o.source === "foto" ? "Foto Catatan" : "Manual"}
        </span>
      ),
    },
    {
      header: "Rincian Menu",
      className: "min-w-[230px]",
      render: (o) => {
        if (!o.items.length) {
          return <span className="text-xs text-[#635552]">Tidak ada rincian item</span>;
        }
        const preview = o.items
          .slice(0, 2)
          .map((i) => `${i.name} ×${i.qty}`)
          .join(", ");
        const extra = o.items.length > 2 ? ` +${o.items.length - 2} lainnya` : "";
        return (
          <div className="max-w-[300px]">
            <p className="truncate text-xs font-medium text-[#1F1514]">{preview}{extra}</p>
            <p className="mt-0.5 text-[11px] text-[#635552]">{o.items.length} jenis menu</p>
          </div>
        );
      },
    },
    {
      header: "Total Porsi",
      className: "whitespace-nowrap",
      render: (o) => (
        <span className="text-xs font-medium text-[#51463E] tabular-nums">
          {o.items.reduce((sum, i) => sum + i.qty, 0)} porsi
        </span>
      ),
    },
    {
      header: (
        <SortableHeader
          label="Total Bayar"
          field="total"
          activeField={sortField}
          sortOrder={sortOrder}
          onToggle={handleSortToggle}
          align="right"
        />
      ),
      className: "whitespace-nowrap text-right",
      render: (o) => (
        <span className="text-xs font-bold text-[#A30D15] tabular-nums">
          Rp {o.total.toLocaleString("id-ID")}
        </span>
      ),
    },
    {
      header: "Status",
      className: "whitespace-nowrap",
      render: () => (
        <span className="inline-flex items-center rounded-full bg-[#E4F2E5] px-2.5 py-1 text-[11px] font-semibold text-[#276B2B]">
          Terkonfirmasi
        </span>
      ),
    },
    {
      header: "Kasir",
      accessorKey: "createdBy",
      className: "whitespace-nowrap text-xs text-[#635552]",
    },
    {
      header: "Aksi",
      className: "whitespace-nowrap text-right",
      render: (o) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Link
            href={`/admin/pesanan/${o.id}`}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#51463E] hover:bg-[#FAF7F5] hover:text-[#1F1514]"
            title="Lihat detail pesanan"
          >
            <span>Detail</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => void openEditOrder(o)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#51463E] transition-colors hover:bg-[#FAF7F5] hover:text-[#1F1514]"
            title={`Edit pesanan ${o.orderNumber}`}
            aria-label={`Edit pesanan ${o.orderNumber}`}
          >
            <Edit className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {canDeleteOrder && (
            <button
              type="button"
              onClick={() => setDeleteTarget(o)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#A30D15] transition-colors hover:bg-[#FDECEB]"
              title={`Hapus pesanan ${o.orderNumber}`}
              aria-label={`Hapus pesanan ${o.orderNumber}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6" aria-label="Memuat riwayat pesanan">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (hasError) {
    return (
      <ErrorState
        title="Riwayat pesanan gagal dimuat"
        message="Data transaksi belum dapat diambil. Periksa koneksi lalu coba muat ulang."
        onRetry={() => void loadOrders()}
      />
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pesanan &amp; transaksi</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            Riwayat pesanan
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            Pantau seluruh transaksi dari foto catatan kasir maupun input manual.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsManualModalOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-[12px] border border-[#D4CBC2] bg-white px-4 text-xs font-semibold text-[#1F1514] shadow-[0_2px_8px_rgba(31,21,20,0.04)] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:text-[#A30D15]"
          >
            <PenLine className="h-4 w-4 text-[#635552]" aria-hidden="true" />
            <span>Input manual</span>
          </button>
          <Link
            href="/admin/pesanan/baru"
            className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 rounded-[12px] px-4 text-xs font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>Baca catatan foto</span>
          </Link>
        </div>
      </section>

      {/* Kartu Statistik Ringkas */}
      <section aria-label="Ringkasan statistik filter" className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <article className="flex flex-col justify-between rounded-[18px] border border-[#DED7CF] bg-white p-4 shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-[#71645B]">Total Transaksi</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A]">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-[#251C17] tabular-nums">
            {summaryStats.count}
          </p>
        </article>

        <article className="flex flex-col justify-between rounded-[18px] border border-[#DED7CF] bg-white p-4 shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-[#71645B]">Total Omzet</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A]">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-[#A30D15] tabular-nums">
            Rp {summaryStats.revenue.toLocaleString("id-ID")}
          </p>
        </article>

        <article className="flex flex-col justify-between rounded-[18px] border border-[#DED7CF] bg-white p-4 shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-[#71645B]">Rata-rata Order</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A]">
              <ReceiptText className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-[#251C17] tabular-nums">
            Rp {summaryStats.average.toLocaleString("id-ID")}
          </p>
        </article>

        <article className="flex flex-col justify-between rounded-[18px] border border-[#DED7CF] bg-white p-4 shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-[#71645B]">Total Porsi</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A]">
              <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tracking-[-0.04em] text-[#251C17] tabular-nums">
            {summaryStats.portions}
          </p>
        </article>
      </section>

      {/* Banner Kurasi OCR & Kuota Retrain */}
      {stagingSummary && (stagingSummary.pending > 0 || stagingSummary.ready_to_retrain) && (
        <div className="flex flex-col justify-between gap-3 rounded-[14px] border border-[#E8D19F] bg-[#FFF8EB] px-4 py-3 text-xs text-[#51463E] sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <ScanLine className="h-4 w-4 shrink-0 text-[#C8101A]" aria-hidden="true" />
            <span>
              <strong>Kurasi OCR:</strong>{" "}
              {stagingSummary.ready_to_retrain
                ? `${stagingSummary.approved_trainable} sampel siap untuk retrain (${stagingSummary.pending} menunggu kurasi).`
                : `${stagingSummary.pending} koreksi kasir menunggu kurasi (${stagingSummary.approved_trainable}/${stagingSummary.retrain_threshold} disetujui).`}
            </span>
          </div>
          <Link
            href="/admin/kurasi-ocr"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D8B979] bg-white px-3 py-1.5 font-semibold text-[#A30D15] hover:bg-[#FAF8F5] shrink-0"
          >
            <span>Buka Kurasi OCR</span>
          </Link>
        </div>
      )}

      {/* Filter & Utility Export Bar */}
      <section
        aria-label="Filter dan ekspor pesanan"
        className="space-y-3 rounded-[18px] border border-[#DED8D1] bg-white p-4 shadow-[0_4px_14px_rgba(46,31,21,0.03)]"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search */}
          <div className="relative w-full lg:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#74675E]" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              aria-label="Cari nomor pesanan, nama menu, atau kasir"
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Cari No. #ORD, nama menu, atau kasir..."
              className="h-11 w-full rounded-[11px] border border-[#CFC7BF] bg-[#FAF7F5] pl-10 pr-3 text-xs text-[#1F1514] placeholder:text-[#7B6E64] focus:border-[#C8101A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
            />
          </div>

          {/* Date Filter & Source Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-[11px] border border-[#E5DFD8] bg-[#FAF7F5] p-1 text-xs" role="group" aria-label="Filter rentang waktu">
              {(
                [
                  { id: "today", label: "Hari Ini" },
                  { id: "7d", label: "7 Hari" },
                  { id: "30d", label: "30 Hari" },
                  { id: "custom", label: "Pilih Tanggal" },
                  { id: "all", label: "Semua" },
                ] as const
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={dateRangeFilter === d.id}
                  onClick={() => {
                    setDateRangeFilter(d.id);
                    if (d.id === "custom" && !customStartDate && !customEndDate) {
                      const todayKey = toWibDateKey(new Date());
                      setCustomStartDate(todayKey);
                      setCustomEndDate(todayKey);
                    }
                    setCurrentPage(1);
                  }}
                  className={`min-h-8 rounded-[8px] px-3 py-1 font-semibold transition-colors ${
                    dateRangeFilter === d.id
                      ? "admin-pill-gradient text-white shadow-xs"
                      : "text-[#635552] hover:text-[#1F1514]"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-[11px] border border-[#E5DFD8] bg-[#FAF7F5] p-1 text-xs" role="group" aria-label="Filter sumber pencatatan">
              {(
                [
                  { id: "all", label: "Semua Sumber" },
                  { id: "foto", label: "Foto" },
                  { id: "manual", label: "Manual" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={sourceFilter === s.id}
                  onClick={() => {
                    setSourceFilter(s.id);
                    setCurrentPage(1);
                  }}
                  className={`min-h-8 rounded-[8px] px-3 py-1 font-semibold transition-colors ${
                    sourceFilter === s.id
                      ? "bg-[#2A0709] text-white"
                      : "text-[#635552] hover:text-[#1F1514]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {dateRangeFilter === "custom" && (
          <div className="flex flex-wrap items-end gap-3 rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3 text-xs">
            <div className="flex items-center gap-1.5 self-center font-semibold text-[#51463E]">
              <Calendar className="h-4 w-4 text-[#C8101A]" aria-hidden="true" />
              <span>Rentang tanggal:</span>
            </div>
            <div>
              <label htmlFor="filter-start-date" className="mb-1 block text-[11px] font-medium text-[#635552]">
                Dari
              </label>
              <input
                id="filter-start-date"
                type="date"
                value={customStartDate}
                max={customEndDate || undefined}
                onChange={(e) => {
                  setCustomStartDate(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-9 rounded-[9px] border border-[#CFC7BF] bg-white px-2.5 text-xs text-[#1F1514] focus:border-[#C8101A] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="filter-end-date" className="mb-1 block text-[11px] font-medium text-[#635552]">
                Sampai
              </label>
              <input
                id="filter-end-date"
                type="date"
                value={customEndDate}
                min={customStartDate || undefined}
                onChange={(e) => {
                  setCustomEndDate(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-9 rounded-[9px] border border-[#CFC7BF] bg-white px-2.5 text-xs text-[#1F1514] focus:border-[#C8101A] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomStartDate("");
                setCustomEndDate("");
                setDateRangeFilter("30d");
                setCurrentPage(1);
              }}
              className="min-h-9 rounded-[9px] border border-[#D4CBC2] bg-white px-3 font-semibold text-[#51463E] hover:bg-[#F5F2EE]"
            >
              Reset
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE7E1] pt-3">
          <p className="text-xs text-[#635552]">
            Menampilkan <span className="font-semibold text-[#1F1514]">{filteredAndSortedOrders.length}</span> dari{" "}
            <span className="font-semibold text-[#1F1514]">{orders.length}</span> pesanan tercatat. Klik judul kolom untuk urutkan.
          </p>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredAndSortedOrders.length === 0}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#D4CBC2] bg-white px-3.5 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:text-[#A30D15] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5 text-[#C8101A]" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </button>
        </div>
      </section>

      {/* Tabel Horizontal Scrollable */}
      <div className="[&_thead_tr]:bg-[#FAF5EE] [&_tbody_tr]:transition-all [&_tbody_tr]:duration-150 [&_tbody_tr:hover]:-translate-y-[1px] [&_tbody_tr:hover]:bg-[#FFF9F6] [&_tbody_tr:hover]:shadow-[0_4px_14px_rgba(46,31,21,0.06)]">
        <DataTable
          data={paginatedOrders}
          columns={columns}
          alwaysTable
          minTableWidth="min-w-[1020px]"
          scrollHint="Tabel lengkap dapat digeser ke kanan dan kiri"
          onRowClick={(order) => router.push(`/admin/pesanan/${order.id}`)}
          emptyMessage="Belum ada pesanan pada rentang filter ini."
          emptyAction={
            <Link
              href="/admin/pesanan/baru"
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-1.5 rounded-[11px] px-4 text-xs font-semibold text-white"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Catat Pesanan Baru</span>
            </Link>
          }
        />
      </div>

      {/* Paginasi Kontrol */}
      {totalPages > 1 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#DED8D1] bg-white p-4 text-xs shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[#635552]">
            Halaman <span className="font-semibold text-[#1F1514]">{safePage}</span> dari{" "}
            <span className="font-semibold text-[#1F1514]">{totalPages}</span> ({filteredAndSortedOrders.length} total pesanan)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-[#D4CBC2] disabled:opacity-35 hover:bg-[#FAF7F5]"
              aria-label="Halaman sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-[#D4CBC2] disabled:opacity-35 hover:bg-[#FAF7F5]"
              aria-label="Halaman berikutnya"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <ManualOrderModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onSaved={(order) => {
          setOrders((current) => [order, ...current]);
          setDateRangeFilter("all");
          setSourceFilter("all");
          setSortField("createdAt");
          setSortOrder("desc");
          setCurrentPage(1);
        }}
      />

      {/* Modal Edit Pesanan */}
      <Modal
        isOpen={!!editingOrder}
        onClose={() => setEditingOrder(null)}
        title={`Edit Pesanan ${editingOrder?.orderNumber || ""}`}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveEditOrder} className="space-y-4">
          {editError && (
            <div className="rounded-xl border border-[#F4BEB7] bg-[#FBE4E1] p-3 text-xs font-semibold text-[#B42318]">
              {editError}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#1F1514]">Daftar Item</label>
            <div className="divide-y divide-[#ECE6DF] rounded-xl border border-[#DED8D1] bg-[#FAF7F5]">
              {editItems.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="flex items-center justify-between gap-3 p-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#1F1514]">{item.name}</p>
                    <p className="text-[11px] text-[#635552] tabular-nums">
                      @ Rp {item.price.toLocaleString("id-ID")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, qty: Math.max(1, it.qty - 1) } : it))
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4CBC2] bg-white hover:bg-[#F5F2EE]"
                      aria-label={`Kurangi ${item.name}`}
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <span className="w-7 text-center font-bold tabular-nums">{item.qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, qty: it.qty + 1 } : it))
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4CBC2] bg-white hover:bg-[#F5F2EE]"
                      aria-label={`Tambah ${item.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-[#A30D15] hover:bg-[#FDECEB]"
                      aria-label={`Hapus ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
              {editItems.length === 0 && (
                <div className="p-4 text-center text-xs text-[#635552]">
                  Belum ada item. Tambahkan menu di bawah.
                </div>
              )}
            </div>

            {menuList.length > 0 && (
              <div className="flex items-center gap-2 pt-1">
                <select
                  value={editAddMenuId}
                  onChange={(e) => setEditAddMenuId(e.target.value)}
                  className="h-10 flex-1 rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-xs text-[#1F1514] focus:border-[#C8101A] focus:outline-none"
                >
                  <option value="">+ Tambah menu ke pesanan...</option>
                  {menuList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (Rp {m.price.toLocaleString("id-ID")})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!editAddMenuId}
                  onClick={() => {
                    const menu = menuList.find((m) => m.id === Number(editAddMenuId));
                    if (!menu) return;
                    setEditItems((prev) => {
                      const existingIdx = prev.findIndex((i) => i.menuItemId === menu.id || i.name === menu.name);
                      if (existingIdx !== -1) {
                        return prev.map((it, i) => (i === existingIdx ? { ...it, qty: it.qty + 1 } : it));
                      }
                      return [...prev, { menuItemId: menu.id, name: menu.name, qty: 1, price: menu.price }];
                    });
                    setEditAddMenuId("");
                  }}
                  className="inline-flex h-10 items-center gap-1 rounded-[10px] border border-[#E7B9B2] bg-[#FDECEB] px-3 text-xs font-semibold text-[#A30D15] hover:bg-[#F9D8D6] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah</span>
                </button>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="edit-order-notes" className="mb-1 block text-xs font-semibold text-[#1F1514]">
              Catatan Pesanan
            </label>
            <input
              id="edit-order-notes"
              type="text"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="mis. Makan di tempat meja 3"
              className="h-10 w-full rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-xs text-[#1F1514] focus:border-[#C8101A] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between border-t border-[#ECE6DF] pt-4">
            <div>
              <span className="block text-[11px] text-[#635552]">Total Baru</span>
              <span className="text-base font-bold text-[#A30D15] tabular-nums">
                Rp{" "}
                {editItems
                  .reduce((sum, i) => sum + i.price * i.qty, 0)
                  .toLocaleString("id-ID")}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="min-h-10 rounded-[10px] border border-[#D4CBC2] px-4 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="admin-pill-gradient min-h-10 rounded-[10px] px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
              >
                {isSavingEdit ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Dialog Konfirmasi Hapus */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteOrder}
        isLoading={isDeleting}
        title="Hapus Pesanan?"
        message={`Apakah Anda yakin ingin menghapus data pesanan ${deleteTarget?.orderNumber}? Tindakan ini tidak dapat dibatalkan.`}
        confirmText="Hapus Pesanan"
        isDanger={true}
      />
    </div>
  );
}
