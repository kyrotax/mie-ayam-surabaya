"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Order } from "@/lib/admin/types";
import { getOrderByIdService, getOrdersService, deleteOrderService } from "@/lib/admin/services/order-service";
import {
  detailHref, historyHref, readOrderHistory, readSequence, rememberSequence, selectHistoryOrders, sequenceStorageKey,
} from "@/lib/admin/order-history";
import { usePanelUser } from "@/components/admin/shell/PanelShell";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Trash2,
  PenLine,
} from "lucide-react";

function OrderStep({ href, previous = false }: { href?: string; previous?: boolean }) {
  const Icon = previous ? ChevronLeft : ChevronRight;
  const label = previous ? "Sebelumnya" : "Berikutnya";
  const style = `inline-flex min-h-11 items-center justify-center gap-1 rounded-[10px] border px-2.5 text-xs font-semibold sm:px-4 ${previous ? "justify-self-start" : "flex-row-reverse justify-self-end"}`;
  const content = <><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</>;
  return href ? (
    <Link replace href={href} className={`${style} border-[#D4CBC2] bg-white text-[#51463E] hover:border-[#A30D15] hover:text-[#A30D15] active:bg-[#FDECEB] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A30D15]`}>
      {content}
    </Link>
  ) : (
    <button type="button" disabled className={`${style} cursor-not-allowed border-[#DED8D1] text-[#82756B]`}>{content}</button>
  );
}

export default function PesananDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { sukses, bahaya } = useToast();
  const orderId = params?.id as string;

  const query = useSearchParams();
  const history = useMemo(() => {
    const filters = readOrderHistory(query);
    if (!query.size) filters.dateRangeFilter = "all";
    return filters;
  }, [query]);
  const sequence = query.get("seq");
  const uid = usePanelUser()?.uid;
  const [detail, setDetail] = useState<{ id: string; order: Order | null; ids: string[]; key: string }>();
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const returnHref = historyHref(history);

  useEffect(() => {
    let active = true;
    async function load() {
      const key = sequence || Math.random().toString(36).slice(2);
      const storageKey = sequenceStorageKey(uid, history, key);
      try {
        const saved = sequence && readSequence(storageKey);
        let ids: string[];
        let order: Order | null;
        if (saved && saved.includes(orderId)) {
          ids = saved;
          order = await getOrderByIdService(orderId);
        } else {
          const orders = await getOrdersService();
          ids = selectHistoryOrders(orders, history).map((item) => item.id);
          order = orders.find((item) => item.id === orderId) ?? await getOrderByIdService(orderId);
          if (active && ids.includes(orderId)) rememberSequence(storageKey, ids);
        }
        if (active) setDetail({ id: orderId, order, ids, key });
      } catch (err) {
        console.error(err);
        if (active) setDetail({ id: orderId, order: null, ids: [], key });
      }
    }
    void load();
    return () => { active = false; };
  }, [orderId, history, sequence, uid]);

  const order = detail?.order;
  const index = detail?.ids.indexOf(orderId) ?? -1;
  const adjacentHref = (offset: number) => {
    const id = index >= 0 && detail?.ids[index + offset];
    return id && detail ? detailHref(id, history, detail.key) : undefined;
  };
  const previous = adjacentHref(-1);
  const next = adjacentHref(1);

  const handleDelete = async () => {
    if (!order) return;
    try {
      await deleteOrderService(order.id);
      sukses(`Pesanan ${order.orderNumber} berhasil dihapus.`);
      router.replace(returnHref);
    } catch {
      bahaya("Gagal menghapus pesanan.");
    }
  };

  if (detail?.id !== orderId) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="py-12 text-center space-y-4">
        <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Pesanan tidak ditemukan</h3>
        <p className="text-xs text-[#6B5240]">ID pesanan yang Anda cari mungkin telah dihapus.</p>
        <Link
          href={returnHref}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#8D0D00] text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Riwayat</span>
        </Link>
      </div>
    );
  }

  return (
    <div
      className="space-y-6 max-w-4xl mx-auto pb-16 [touch-action:pan-y_pinch-zoom]"
      onTouchStart={(event) => {
        const target = event.target as Element;
        const touch = event.touches[0];
        touchStart.current = event.touches.length === 1 && !isDeleteDialogOpen &&
          !target.closest("a,button,input,select,textarea,[role=dialog]")
          ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchCancel={() => { touchStart.current = null; }}
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start || event.touches.length) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const href = dx < 0 ? next : previous;
        if (href) router.replace(href);
      }}
    >
      <div className="flex items-center justify-between">
        <Link
          href={returnHref}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B5240] hover:text-[#8D0D00] transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Riwayat</span>
        </Link>

        {/* Aksi Owner: Hapus Pesanan */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsDeleteDialogOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#B42318]/30 hover:bg-[#FBE4E1] text-xs font-semibold text-[#B42318] transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Pesanan</span>
          </button>
        </div>
      </div>

      <PageHeader
        title={`Detail Pesanan ${order.orderNumber}`}
        description="Rincian item terverifikasi dan metadata pencatatan kasir."
      />

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Foto Asli (Jika ada) */}
        {order.photoUrl && (
          <div className="md:col-span-5 p-4 rounded-2xl bg-white border border-[#3B2416]/10 shadow-xs space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-[#3B2416]/10">
              <Camera className="w-4 h-4 text-[#C8101A]" />
              <span className="text-xs font-semibold text-[#1F1514]">
                Foto Catatan Asli
              </span>
            </div>
            <div className="relative w-full h-[320px] bg-stone-900 rounded-xl overflow-hidden flex items-center justify-center">
              <Image
                src={order.photoUrl}
                alt="Foto catatan"
                fill
                className="object-contain"
              />
            </div>
          </div>
        )}

        {/* Rincian Transaksi */}
        <div className={order.photoUrl ? "md:col-span-7 space-y-4" : "md:col-span-12 space-y-4"}>
          {/* Metadata Card */}
          <div className="p-5 rounded-2xl bg-white border border-[#DED8D1] shadow-[0_4px_14px_rgba(46,31,21,0.03)] space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-[#ECE6DF]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-[#E4F2E5] text-[#276B2B]">
                  Terkonfirmasi
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#635552]">
                  {order.source === "foto" ? <Camera className="h-3.5 w-3.5 text-[#C8101A]" aria-hidden="true" /> : <PenLine className="h-3.5 w-3.5" aria-hidden="true" />}
                  Sumber: {order.source === "foto" ? "Foto Catatan" : "Input Manual"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-[#635552] block">Waktu Transaksi</span>
                <span className="font-semibold text-[#1F1514]">
                  {new Date(order.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB
                </span>
              </div>
              <div>
                <span className="text-[#635552] block">Petugas Kasir</span>
                <span className="font-semibold text-[#1F1514]">{order.createdBy}</span>
              </div>
            </div>
          </div>

          {/* Rincian Item */}
          <div className="p-5 rounded-2xl bg-white border border-[#DED8D1] shadow-[0_4px_14px_rgba(46,31,21,0.03)] space-y-4">
            <h4 className="text-sm font-semibold text-[#1F1514]">Daftar item pesanan</h4>
            <div className="divide-y divide-[#ECE6DF]">
              {order.items.map((item, idx) => (
                <div key={idx} className="py-2.5 flex items-start justify-between text-xs">
                  <div>
                    <div className="font-semibold text-[#1F1514]">
                      {item.name} <span className="text-[#A30D15]">×{item.qty}</span>
                    </div>
                    {item.note && (
                      <div className="text-[11px] text-[#8A5A00] italic">{item.note}</div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-[#1F1514] tabular-nums">
                      Rp {(item.price * item.qty).toLocaleString("id-ID")}
                    </div>
                    <div className="text-[10px] text-[#635552] tabular-nums">
                      @ Rp {item.price.toLocaleString("id-ID")}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Total Pembayaran */}
            <div className="pt-3 border-t border-[#DED8D1] flex items-center justify-between">
              <span className="font-semibold text-sm text-[#1F1514]">Total Pembayaran</span>
              <span className="text-xl font-semibold tracking-[-0.025em] text-[#A30D15] tabular-nums">
                Rp {order.total.toLocaleString("id-ID")}
              </span>
            </div>
          </div>
          <nav aria-label="Navigasi pesanan" className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 max-[370px]:grid-cols-2">
            <OrderStep href={previous} previous />
            <span className="text-center text-xs font-medium tabular-nums text-[#635552] max-[370px]:col-span-2 max-[370px]:row-start-1" aria-live="polite">
              Pesanan {index >= 0 ? index + 1 : 1} dari {index >= 0 ? detail.ids.length : 1}
            </span>
            <OrderStep href={next} />
          </nav>
        </div>
      </div>

      {/* Dialog Hapus Pesanan */}
      <ConfirmDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={handleDelete}
        title="Hapus Pesanan?"
        message={`Apakah Anda yakin ingin menghapus data pesanan ${order.orderNumber}?`}
        confirmText="Hapus Pesanan"
        isDanger={true}
      />
    </div>
  );
}

