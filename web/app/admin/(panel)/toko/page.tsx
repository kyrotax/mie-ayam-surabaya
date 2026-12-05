"use client";

import React, { useState, useEffect } from "react";
import { StoreClosure, StoreStatus } from "@/lib/admin/types";
import {
  getStoreClosuresService,
  getStoreStatusService,
  updateStoreClosuresService,
  updateStoreStatusService,
} from "@/lib/admin/services/status-service";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { Modal } from "@/components/admin/ui/Modal";
import { WhatsAppPreview } from "@/components/admin/features/WhatsAppPreview";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { CalendarDays, ChevronLeft, ChevronRight, Store, Trash2 } from "lucide-react";

const toDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;

const expandDateRange = (startKey: string, endKey: string): string[] => {
  const [a, b] = startKey <= endKey ? [startKey, endKey] : [endKey, startKey];
  const [sy, sm, sd] = a.split("-").map(Number);
  const [ey, em, ed] = b.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  const days: string[] = [];
  for (let ts = startUtc; ts <= endUtc && days.length < 90; ts += 86400000) {
    const d = new Date(ts);
    days.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate()
      ).padStart(2, "0")}`
    );
  }
  return days;
};

const formatShortDate = (dateKey: string) =>
  new Date(`${dateKey}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const monthCells = (month: Date) => {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const leading = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const count = new Date(year, monthIndex + 1, 0).getDate();
  return [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: count }, (_, index) => new Date(year, monthIndex, index + 1)),
  ];
};

export default function AdminTokoPage() {
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<StoreStatus | null>(null);
  const [closures, setClosures] = useState<StoreClosure[]>([]);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [selectionMode, setSelectionMode] = useState<"multi" | "range">("multi");
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [rangeAnchor, setRangeAnchor] = useState<string | null>(null);
  const [closureReason, setClosureReason] = useState("Libur rutin");

  // Dialog Tutup
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [closeReasonCategory, setCloseReasonCategory] = useState("Bahan habis");
  const [customReason, setCustomReason] = useState("");
  const [estimatedReopen, setEstimatedReopen] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const [sData, closureData] = await Promise.all([
          getStoreStatusService(),
          getStoreClosuresService(),
        ]);
        setStatus(sData);
        setClosures(closureData);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const handleToggleOpen = async () => {
    if (!status) return;
    if (status.isOpen) {
      // Buka modal untuk isi alasan tutup
      setIsCloseModalOpen(true);
    } else {
      // Langsung buka kembali
      try {
        const updated = await updateStoreStatusService(
          {
            isOpen: true,
            statusNote: "Warung sedang buka. Melayani pesanan Anda.",
            nextOpenText: "Buka setiap hari pukul 09.00 - 21.00 WIB",
            overrideReason: undefined,
          },
          "Admin",
          "Buka Warung Kembali"
        );
        setStatus(updated);
        sukses("Warung berhasil dibuka kembali.");
      } catch {
        bahaya("Gagal memperbarui status.");
      }
    }
  };

  const handleConfirmClose = async () => {
    const finalReason = closeReasonCategory === "Lainnya" ? customReason : closeReasonCategory;
    try {
      const updated = await updateStoreStatusService(
        {
          isOpen: false,
          overrideReason: finalReason,
          statusNote: `Warung sedang tutup sementara (${finalReason}).`,
          nextOpenText: estimatedReopen ? `Estimasi buka: ${estimatedReopen}` : "Buka kembali besok pukul 09.00 WIB",
        },
        "Admin",
        `Tutup Warung: ${finalReason}`
      );
      setStatus(updated);
      setIsCloseModalOpen(false);
      sukses("Status warung berhasil diubah ke TUTUP.");
    } catch {
      bahaya("Gagal menutup warung.");
    }
  };

  const openClosureEditor = (date: Date, shiftKey = false) => {
    const dateKey = toDateKey(date);
    const existing = closures.find((item) => item.date === dateKey);

    if (selectionMode === "range") {
      if (!rangeAnchor) {
        setRangeAnchor(dateKey);
        setSelectedDates([dateKey]);
        if (existing?.reason) setClosureReason(existing.reason);
      } else {
        const range = expandDateRange(rangeAnchor, dateKey);
        setSelectedDates(range);
        setRangeAnchor(null);
      }
      return;
    }

    if (shiftKey && rangeAnchor) {
      const range = expandDateRange(rangeAnchor, dateKey);
      setSelectedDates((prev) => Array.from(new Set([...prev, ...range])).sort());
      setRangeAnchor(dateKey);
      return;
    }

    setSelectedDates((prev) => {
      const exists = prev.includes(dateKey);
      const next = exists ? prev.filter((d) => d !== dateKey) : [...prev, dateKey].sort();
      if (!exists && prev.length === 0 && existing?.reason) {
        setClosureReason(existing.reason);
      }
      return next;
    });
    setRangeAnchor(dateKey);
  };

  const clearSelectedDates = () => {
    setSelectedDates([]);
    setRangeAnchor(null);
    setClosureReason("Libur rutin");
  };

  const saveClosure = async () => {
    if (selectedDates.length === 0 || !closureReason.trim()) return;
    const selectedSet = new Set(selectedDates);
    const next = [
      ...closures.filter((item) => !selectedSet.has(item.date)),
      ...selectedDates.map((date) => ({ date, reason: closureReason.trim() })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    await updateStoreClosuresService(next);
    setClosures(next);
    setStatus(await getStoreStatusService());
    sukses(
      selectedDates.length === 1
        ? "Tanggal tutup berhasil disimpan."
        : `${selectedDates.length} tanggal tutup berhasil disimpan.`
    );
  };

  const removeClosure = async () => {
    if (selectedDates.length === 0) return;
    const selectedSet = new Set(selectedDates);
    const removedCount = closures.filter((item) => selectedSet.has(item.date)).length;
    const next = closures.filter((item) => !selectedSet.has(item.date));
    await updateStoreClosuresService(next);
    setClosures(next);
    setStatus(await getStoreStatusService());
    setClosureReason("Libur rutin");
    sukses(
      removedCount > 1
        ? `${removedCount} tanggal kembali mengikuti jadwal buka biasa.`
        : "Tanggal kembali mengikuti jadwal buka biasa."
    );
  };

  if (isLoading || !status) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const generatedAutoReply = `Halo! Terima kasih telah menghubungi Mie Ayam Surabaya.\nSaat ini warung kami sedang tutup (${
    status.overrideReason || "Luar jam kerja"
  }).\n${status.nextOpenText || "Buka kembali pukul 09.00 WIB."}`;

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <Store className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Operasional warung</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            Toko dan jadwal
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            Atur status warung yang tampil di situs dan pesan otomatis saat warung tutup.
          </p>
        </div>
      </section>

      <section
        className="grid overflow-hidden rounded-[22px] border border-[#D7CEC4] bg-[#FFF9F0] shadow-[0_14px_40px_rgba(57,38,26,0.07)] md:grid-cols-[minmax(0,1.55fr)_minmax(280px,.72fr)]"
        aria-labelledby="status-toko-title"
      >
        <div className="admin-hero-gradient relative overflow-hidden p-5 text-white sm:p-7 lg:p-8">
          <div className="pointer-events-none absolute hidden sm:block -right-14 top-8 h-56 w-72 rotate-[-12deg] opacity-65" aria-hidden="true">
            <span className="absolute left-0 top-2 h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
            <span className="absolute left-5 top-12 h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
            <span className="absolute left-10 top-[88px] h-20 w-72 rounded-[50%] border-t-2 border-[#F5B53C]" />
          </div>

          <div className="relative flex h-full max-w-2xl flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-[#FDECEB]">
                <span className={`h-2.5 w-2.5 rounded-full ${status.isOpen ? "bg-[#4EE38A]" : "bg-[#C9BCBC]"}`} aria-hidden="true" />
                Status warung saat ini
              </div>
              <h2 id="status-toko-title" className="mt-3 text-[clamp(2.75rem,6vw,4.75rem)] font-semibold uppercase leading-[.86] tracking-[-0.06em]">
                {status.isOpen ? "Buka" : "Tutup"}
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-6 text-[#FDECEB] sm:text-base">{status.statusNote}</p>
              <p className="mt-1.5 text-xs font-medium text-[#FFF3D6]">{status.nextOpenText}</p>
            </div>
            <button
              type="button"
              onClick={handleToggleOpen}
              className="mt-5 min-h-11 self-start rounded-[14px] bg-[#FFF9F0] px-5 text-sm font-semibold text-[#A30D15] transition-colors hover:bg-[#FFF0D4]"
            >
              {status.isOpen ? "Tutup warung sementara" : "Buka warung kembali"}
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-6 p-5 sm:p-7">
          <div>
            <p className="text-base font-semibold tracking-[-0.02em] text-[#1F1514]">Sinkronisasi langsung</p>
            <p className="mt-2 text-xs leading-5 text-[#635552]">
              Setiap perubahan status langsung dipakai oleh halaman beranda Company Profile dan balasan otomatis WhatsApp.
            </p>
          </div>
          <div className="rounded-[14px] border border-[#E5DFD8] bg-white/80 p-3.5 text-xs text-[#51463E]">
            <span className="font-semibold text-[#1F1514]">Jadwal reguler:</span> Selasa–Minggu, 13.00–habis WIB
          </div>
        </div>
      </section>

      <section className="grid overflow-hidden rounded-[16px] border border-[#DED8D1] bg-white lg:grid-cols-[1.35fr_.65fr]" aria-labelledby="calendar-title">
        <div className="p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#C8101A]" strokeWidth={1.8} aria-hidden="true" />
                <h2 id="calendar-title" className="text-lg font-semibold tracking-[-0.025em] text-[#1F1514]">
                  Kalender operasional
                </h2>
              </div>
              <p className="mt-1 text-xs leading-5 text-[#635552]">
                Pilih satu, banyak tanggal (klik / Shift+klik), atau rentang tanggal libur.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
              <div className="inline-flex rounded-[9px] border border-[#DED8D1] bg-[#FAF7F5] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode("multi");
                    setRangeAnchor(null);
                  }}
                  className={`rounded-[7px] px-2.5 py-1.5 transition-colors ${
                    selectionMode === "multi"
                      ? "admin-pill-gradient text-white"
                      : "text-[#51463E] hover:text-[#1F1514]"
                  }`}
                >
                  Pilih banyak
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode("range");
                    setRangeAnchor(null);
                  }}
                  className={`rounded-[7px] px-2.5 py-1.5 transition-colors ${
                    selectionMode === "range"
                      ? "admin-pill-gradient text-white"
                      : "text-[#51463E] hover:text-[#1F1514]"
                  }`}
                >
                  Rentang tanggal
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#CFC7BF] text-[#51463E] hover:border-[#C8101A] hover:text-[#C8101A]"
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <p className="min-w-36 text-center text-sm font-semibold text-[#251C17]">
                  {visibleMonth.toLocaleDateString("id-ID", { month: "long", year: "numeric" })}
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#CFC7BF] text-[#51463E] hover:border-[#8D0D00] hover:text-[#8D0D00]"
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-7 gap-1 text-center">
            {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((day) => (
              <div key={day} className="py-2 text-[11px] font-semibold text-[#71645B]">{day}</div>
            ))}
            {monthCells(visibleMonth).map((date, index) => {
              if (!date) return <div key={`empty-${index}`} aria-hidden="true" />;
              const dateKey = toDateKey(date);
              const closure = closures.find((item) => item.date === dateKey);
              const isSelected = selectedDates.includes(dateKey);
              const isRangeStart = selectionMode === "range" && rangeAnchor === dateKey;
              const isToday = dateKey === toDateKey(new Date());
              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={(e) => openClosureEditor(date, e.shiftKey)}
                  aria-pressed={isSelected}
                  aria-label={`${date.toLocaleDateString("id-ID", { day: "numeric", month: "long" })}${closure ? `, tutup: ${closure.reason}` : ", buka seperti biasa"}`}
                  className={`relative flex min-h-12 flex-col items-center justify-center rounded-[9px] border text-sm font-semibold transition-colors sm:min-h-14 ${
                    closure && isSelected
                      ? "border-[#C8101A] bg-[#FDECEB] text-[#A30D15] ring-2 ring-[#C8101A] ring-offset-1"
                      : closure
                      ? "border-[#F2B8B5] bg-[#FDECEB] text-[#A30D15]"
                      : isSelected
                      ? "border-[#C8101A] bg-[#FFF4E5] text-[#9A3412]"
                      : "border-transparent text-[#3F352E] hover:border-[#E7B9B2] hover:bg-[#FAF7F3]"
                  } ${isRangeStart ? "ring-2 ring-[#C8101A]/45" : ""}`}
                >
                  {date.getDate()}
                  {(isToday || closure) && (
                    <span
                      className={`mt-1 h-1.5 w-1.5 rounded-full ${
                        closure ? "bg-[#C8101A]" : "bg-[#C8101A]/60"
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#635552]">
            <div className="flex flex-wrap gap-4">
              <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-[3px] border border-[#F2B8B5] bg-[#FDECEB]" />Tutup terjadwal</span>
              <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-[3px] border border-[#C8101A] bg-[#FFF4E5]" />Tanggal dipilih</span>
            </div>
            {selectionMode === "range" && rangeAnchor && (
              <span className="font-semibold text-[#A30D15]">
                Awal: {formatShortDate(rangeAnchor)} — klik tanggal akhir
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-[#E7E1DA] bg-[#FAF8F5] p-5 sm:p-6 lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#251C17]">Atur tanggal tutup</h3>
            {selectedDates.length > 0 && (
              <button
                type="button"
                onClick={clearSelectedDates}
                className="text-[11px] font-semibold text-[#A30D15] hover:underline"
              >
                Bersihkan
              </button>
            )}
          </div>
          {selectedDates.length > 0 ? (
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-[11px] text-[#71645B]">
                  {selectedDates.length} tanggal dipilih
                </p>
                {selectedDates.length === 1 ? (
                  <p className="mt-1 text-base font-semibold text-[#251C17]">
                    {new Date(`${selectedDates[0]}T00:00:00`).toLocaleDateString("id-ID", {
                      weekday: "long", day: "numeric", month: "long", year: "numeric",
                    })}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedDates.slice(0, 6).map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1 rounded-[7px] border border-[#E7B9B2] bg-[#FDECEB] px-2 py-0.5 text-[11px] font-semibold text-[#A30D15]"
                      >
                        {formatShortDate(d)}
                      </span>
                    ))}
                    {selectedDates.length > 6 && (
                      <span className="inline-flex items-center rounded-[7px] bg-[#ECE6DF] px-2 py-0.5 text-[11px] font-semibold text-[#51463E]">
                        +{selectedDates.length - 6} lainnya
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="closure-reason" className="mb-1.5 block text-xs font-semibold text-[#3F352E]">
                  Alasan tutup
                </label>
                <input
                  id="closure-reason"
                  value={closureReason}
                  onChange={(event) => setClosureReason(event.target.value)}
                  className="h-11 w-full rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-sm text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
                  placeholder="Contoh: libur rutin atau acara keluarga"
                />
              </div>
              <button
                type="button"
                onClick={saveClosure}
                disabled={!closureReason.trim()}
                className="admin-pill-gradient min-h-11 w-full rounded-[10px] px-4 text-sm font-semibold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#BDAFA4]"
              >
                {selectedDates.length > 1
                  ? `Simpan ${selectedDates.length} tanggal tutup`
                  : "Simpan tanggal tutup"}
              </button>
              {(() => {
                const existingCount = closures.filter((item) =>
                  selectedDates.includes(item.date)
                ).length;
                if (existingCount === 0) return null;
                return (
                  <button
                    type="button"
                    onClick={removeClosure}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-[#E7B9B2] bg-white px-4 text-sm font-semibold text-[#A30D15] hover:bg-[#FDECEB]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {existingCount > 1
                      ? `Hapus jadwal tutup (${existingCount} tanggal)`
                      : "Hapus jadwal tutup"}
                  </button>
                );
              })()}
            </div>
          ) : (
            <div className="mt-4 rounded-[12px] border border-dashed border-[#CFC7BF] bg-white p-5 text-sm leading-6 text-[#71645B]">
              {selectionMode === "range"
                ? "Klik tanggal awal lalu tanggal akhir pada kalender untuk menandai rentang hari libur sekaligus."
                : "Klik satu atau beberapa tanggal pada kalender (atau Shift+klik untuk rentang). Tanggal yang tidak ditandai tetap mengikuti jam operasional biasa."}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[.85fr_1.15fr]">
        {/* Status Publik Saat Ini */}
        <div className="space-y-5 rounded-[16px] border border-[#DED8D1] bg-white p-6">
          <div>
            <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">Tampilan di situs</h3>
            <p className="mt-1 text-xs leading-5 text-[#71645B]">
              Pengunjung melihat status ini sebelum membuka menu atau menghubungi warung.
            </p>
          </div>

          <div className="rounded-[12px] border border-[#E7E1DA] bg-[#F7F4F0] p-4 text-xs text-[#71645B]">
            <div className="mb-3 font-semibold text-[#3F352E]">Status yang sedang tayang</div>
            <div className="flex flex-col items-start gap-3">
              <span
                className={`inline-flex min-h-8 items-center gap-2 rounded-[9px] px-3 text-xs font-semibold ${
                  status.isOpen ? "bg-[#E4F2E5] text-[#276B2B]" : "bg-[#FBE4E1] text-[#B42318]"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                {status.isOpen ? "Warung buka" : "Warung tutup"}
              </span>
              <span className="leading-5">{status.statusNote}</span>
            </div>
          </div>
        </div>

        <div className="rounded-[16px] border border-[#DED8D1] bg-white p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="text-lg font-semibold tracking-[-0.025em] text-[#251C17]">
              Balasan WhatsApp saat tutup
            </h3>
            <p className="mt-1 text-xs leading-5 text-[#71645B]">Pesan ini dikirim ketika pelanggan menghubungi warung di luar waktu operasional.</p>
          </div>
          <WhatsAppPreview message={generatedAutoReply} />
        </div>
      </div>

      {/* Modal Tutup Warung Sementara */}
      <Modal
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        title="Tutup Warung Sementara"
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3F352E]">
              Alasan penutupan
            </label>
            <div className="grid grid-cols-2 gap-2">
              {["Bahan habis", "Libur", "Acara pribadi", "Lainnya"].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCloseReasonCategory(cat)}
                  className={`p-2.5 rounded-[11px] border text-xs font-semibold text-center transition ${
                    closeReasonCategory === cat
                      ? "admin-pill-gradient text-white border-[#C8101A]"
                      : "bg-[#FAF7F5] border-[#DED8D1] text-[#1F1514] hover:bg-white hover:border-[#C8101A]/50"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {closeReasonCategory === "Lainnya" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1F1514]">
                Tulis alasan spesifik
              </label>
              <input
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="mis. Renovasi dapur, cuaca buruk"
                className="h-11 w-full rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-sm text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1F1514]">
              Estimasi buka kembali (opsional)
            </label>
            <input
              type="text"
              value={estimatedReopen}
              onChange={(e) => setEstimatedReopen(e.target.value)}
              placeholder="mis. Besok pukul 10.00 WIB atau Pukul 17.00 WIB"
              className="h-11 w-full rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-sm text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
            />
          </div>

          <div className="pt-4 border-t border-[#ECE6DF] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsCloseModalOpen(false)}
              className="min-h-11 px-4 rounded-[11px] border border-[#D4CBC2] text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmClose}
              className="admin-pill-gradient min-h-11 px-5 rounded-[11px] text-white text-xs font-semibold hover:opacity-95"
            >
              Konfirmasi Tutup Warung
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
