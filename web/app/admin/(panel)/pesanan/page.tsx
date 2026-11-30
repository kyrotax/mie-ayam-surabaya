"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FeedbackStagingSummary, Order } from "@/lib/admin/types";
import { getOrdersService } from "@/lib/admin/services/order-service";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { DataTable, Column } from "@/components/admin/ui/DataTable";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { ManualOrderModal } from "@/components/admin/features/ManualOrderModal";
import {
  Camera,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Sparkles,
} from "lucide-react";

export default function AdminPesananPage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [dateRangeFilter, setDateRangeFilter] = useState<"today" | "7d" | "30d" | "all">("30d");
  const [sourceFilter, setSourceFilter] = useState<"all" | "foto" | "manual">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [stagingSummary, setStagingSummary] = useState<FeedbackStagingSummary | null>(null);
  const pageSize = 10;

  useEffect(() => {
    async function load() {
      try {
        const data = await getOrdersService();
        setOrders(data);
      } catch (err) {
        console.error(err);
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
    }
    load();
  }, []);

  // Filter logika
  const now = Date.now();
  const filteredOrders = orders.filter((order) => {
    const orderTime = new Date(order.createdAt).getTime();

    if (dateRangeFilter === "today") {
      const today = new Date();
      const created = new Date(order.createdAt);
      if (
        created.getFullYear() !== today.getFullYear() ||
        created.getMonth() !== today.getMonth() ||
        created.getDate() !== today.getDate()
      ) return false;
    } else if (dateRangeFilter === "7d") {
      if (now - orderTime > 7 * 24 * 60 * 60 * 1000) return false;
    } else if (dateRangeFilter === "30d") {
      if (now - orderTime > 30 * 24 * 60 * 60 * 1000) return false;
    }

    if (sourceFilter !== "all" && order.source !== sourceFilter) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchNum = order.orderNumber.toLowerCase().includes(q);
      const matchMenu = order.items.some((i) => i.name.toLowerCase().includes(q));
      if (!matchNum && !matchMenu) return false;
    }

    return true;
  });

  // Paginasi
  const totalPages = Math.ceil(filteredOrders.length / pageSize) || 1;
  const paginatedOrders = filteredOrders.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Ekspor CSV Sisi Klien
  const handleExportCSV = () => {
    const headers = ["Nomor Pesanan", "Tanggal", "Sumber", "Jumlah Item", "Total (Rp)", "Dibuat Oleh"];
    const rows = filteredOrders.map((o) => [
      o.orderNumber,
      new Date(o.createdAt).toLocaleString("id-ID"),
      o.source,
      o.items.length,
      o.total,
      `"${o.createdBy}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `pesanan-mie-ayam-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const columns: Column<Order>[] = [
    {
      header: "Nomor Pesanan",
      accessorKey: "orderNumber",
      className: "font-mono font-bold text-xs text-[#3B2416]",
    },
    {
      header: "Waktu",
      render: (o) => (
        <span className="text-xs text-[#6B5240]">
          {new Date(o.createdAt).toLocaleDateString("id-ID", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      ),
    },
    {
      header: "Sumber",
      render: (o) => (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium">
          {o.source === "foto" ? <Camera className="h-3.5 w-3.5" aria-hidden="true" /> : <PenLine className="h-3.5 w-3.5" aria-hidden="true" />}
          {o.source === "foto" ? "Foto Catatan" : "Manual"}
        </span>
      ),
    },
    {
      header: "Item Terjual",
      render: (o) => (
        <span className="text-xs text-[#6B5240]">
          {o.items.reduce((sum, i) => sum + i.qty, 0)} porsi ({o.items.length} jenis)
        </span>
      ),
    },
    {
      header: "Total",
      render: (o) => (
        <span className="text-xs font-bold text-[#8D0D00]">
          Rp {o.total.toLocaleString("id-ID")}
        </span>
      ),
    },
    {
      header: "Status",
      render: (o) => (
        <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-[#E4F2E5] text-[#276B2B]">
          Terkonfirmasi
        </span>
      ),
    },
    {
      header: "Kasir",
      accessorKey: "createdBy",
      className: "text-xs text-[#6B5240]",
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Riwayat Pesanan"
        description="Daftar transaksi yang dicatat dari foto catatan maupun input manual."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B2416]/20 bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#3B2416] transition"
            >
              <Download className="w-4 h-4 text-[#8D0D00]" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setIsManualModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-[11px] border border-[#8D0D00] bg-white px-4 text-xs font-semibold text-[#8D0D00] transition-colors hover:bg-[#F8E8E4] active:bg-[#F2D8D2]"
            >
              <PenLine className="h-4 w-4" aria-hidden="true" />
              <span>Input manual</span>
            </button>
            <Link
              href="/admin/pesanan/baru"
              className="inline-flex min-h-11 items-center gap-2 rounded-[11px] bg-[#8D0D00] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#6B0A00] active:bg-[#540800]"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Baca catatan foto</span>
            </Link>
          </div>
        }
      />

      {/* Banner Kurasi OCR & Kuota Retrain (Opsi A) */}
      {stagingSummary && (stagingSummary.pending > 0 || stagingSummary.ready_to_retrain) && (
        <div className="flex flex-col justify-between gap-3 rounded-[14px] border border-[#E8D19F] bg-[#FFF8EB] px-4 py-3 text-xs text-[#51463E] sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#8D0D00]" />
            <span>
              <strong>Kurasi OCR:</strong>{" "}
              {stagingSummary.ready_to_retrain
                ? `${stagingSummary.approved_trainable} sampel siap untuk retrain (${stagingSummary.pending} menunggu kurasi).`
                : `${stagingSummary.pending} koreksi kasir menunggu kurasi (${stagingSummary.approved_trainable}/${stagingSummary.retrain_threshold} disetujui).`}
            </span>
          </div>
          <Link
            href="/admin/kurasi-ocr"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8B979] bg-white px-3 py-1.5 font-semibold text-[#8D0D00] hover:bg-[#FAF8F5] shrink-0"
          >
            <span>Buka Kurasi OCR</span>
          </Link>
        </div>
      )}

      {/* Filter Kontrol */}
      <div className="p-4 rounded-2xl bg-white border border-[#3B2416]/10 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#6B5240]/60" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari No. #ORD atau nama menu..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#3B2416]/20 text-xs text-[#1C1917] focus:outline-none focus:ring-2 focus:ring-[#8D0D00]"
          />
        </div>

        {/* Date Filter & Source Filter */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="inline-flex items-center rounded-xl border border-[#3B2416]/15 bg-[#FAF8F5] p-1 gap-1 text-xs">
            {[
              { id: "today", label: "Hari Ini" },
              { id: "7d", label: "7 Hari" },
              { id: "30d", label: "30 Hari" },
              { id: "all", label: "Semua" },
            ].map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setDateRangeFilter(d.id as any);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                  dateRangeFilter === d.id
                    ? "bg-[#8D0D00] text-white"
                    : "text-[#6B5240] hover:text-[#3B2416]"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-xl border border-[#3B2416]/15 bg-[#FAF8F5] p-1 gap-1 text-xs">
            {[
              { id: "all", label: "Semua Sumber" },
              { id: "foto", label: "Foto" },
              { id: "manual", label: "Manual" },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSourceFilter(s.id as any);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                  sourceFilter === s.id
                    ? "bg-[#3B2416] text-white"
                    : "text-[#6B5240] hover:text-[#3B2416]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tabel & Mobile List */}
      <DataTable
        data={paginatedOrders}
        columns={columns}
        onRowClick={(order) => router.push(`/admin/pesanan/${order.id}`)}
        emptyMessage="Belum ada pesanan pada rentang filter ini."
        emptyAction={
          <Link
            href="/admin/pesanan/baru"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8D0D00] text-white text-xs font-semibold"
          >
            <Camera className="w-4 h-4" />
            <span>Input Pesanan Baru</span>
          </Link>
        }
        mobileRender={(order) => (
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="font-mono font-bold text-xs text-[#3B2416]">{order.orderNumber}</span>
              <span className="text-xs font-bold text-[#8D0D00]">
                Rp {order.total.toLocaleString("id-ID")}
              </span>
            </div>
            <div className="flex justify-between text-[11px] text-[#6B5240]">
              <span className="inline-flex items-center gap-1.5">
                {order.source === "foto" ? <Camera className="h-3 w-3" aria-hidden="true" /> : <PenLine className="h-3 w-3" aria-hidden="true" />}
                {order.source === "foto" ? "Foto" : "Manual"}
              </span>
              <span>
                {new Date(order.createdAt).toLocaleDateString("id-ID", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
            <div className="text-[11px] text-[#6B5240]">
              {order.items.map((i) => `${i.name} (x${i.qty})`).join(", ")}
            </div>
          </div>
        )}
      />

      {/* Paginasi Kontrol */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between p-4 bg-white rounded-2xl border border-[#3B2416]/10 shadow-xs text-xs">
          <span className="text-[#6B5240]">
            Halaman {currentPage} dari {totalPages} ({filteredOrders.length} total pesanan)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-[#3B2416]/15 disabled:opacity-30 hover:bg-[#FAF8F5]"
              aria-label="Halaman sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-[#3B2416]/15 disabled:opacity-30 hover:bg-[#FAF8F5]"
              aria-label="Halaman berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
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
          setCurrentPage(1);
        }}
      />
    </div>
  );
}

