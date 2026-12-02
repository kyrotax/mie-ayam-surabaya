"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ExtractionJob,
  FeedbackCorrectionPayload,
  MenuItem,
  OrderItem,
} from "@/lib/admin/types";
import {
  getExtractionJobByIdService,
  confirmOrderFromJobService,
  createOrderService,
  processPhotoExtractionService,
  submitOcrFeedbackBestEffort,
} from "@/lib/admin/services/order-service";
import { getMenuListService } from "@/lib/admin/services/menu-service";
import { getSignedFileUrl } from "@/lib/storage";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { StepperField } from "@/components/admin/ui/Field";
import { ErrorState } from "@/components/admin/ui/ErrorState";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";
import {
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Camera,
  FileEdit,
  Save,
  ArrowLeft,
  ScanLine,
} from "lucide-react";

const CONFIDENCE_REVIEW_THRESHOLD = 0.80;

type ReviewRow = {
  rawText: string;
  menuItemId: number | null;
  name: string;
  qty: number;
  price: number;
  note: string;
  confidence: number;
  matched: boolean;
  ocrRowIndex?: number;
  isManualAdded?: boolean;
  initialMenuItemId?: number | null;
  initialQty?: number;
  initialMatched?: boolean;
  predictedItem?: string;
  predictedMenuCode?: string | null;
  qtyConfidence?: number | null;
  itemConfidence?: number | null;
  bbox?: number[];
  qtyBbox?: number[] | null;
  itemBbox?: number[];
  assistedByGemini?: boolean;
};

const OFFICIAL_CODE_BY_ALIAS: Record<string, string> = {
  ma: "MA",
  "mie ayam": "MA",
  mp: "MP",
  "mie ayam pangsit": "MP",
  mb: "MB",
  "mie ayam bakso": "MB",
  mk: "MK",
  "mie ayam komplit": "MK",
  "es teh": "es teh",
  "teh hangat": "teh hangat",
  "es teler": "es teler",
  "air mineral": "air mineral",
};

function resolveMenuCodeForFeedback(menu: MenuItem | undefined): string | undefined {
  if (!menu) return undefined;
  const nameKey = menu.name.trim().toLowerCase();
  if (OFFICIAL_CODE_BY_ALIAS[nameKey]) return OFFICIAL_CODE_BY_ALIAS[nameKey];
  for (const alias of menu.aliases || []) {
    const code = OFFICIAL_CODE_BY_ALIAS[alias.trim().toLowerCase()];
    if (code) return code;
  }
  return undefined;
}

function findMatchingMenu(
  menus: MenuItem[],
  menuItemId: number | null,
  rawName: string,
  menuCode?: string | null,
  rawText?: string
): MenuItem | undefined {
  if (menuItemId !== null) {
    const byId = menus.find((m) => m.id === menuItemId);
    if (byId) return byId;
  }
  const strippedRaw = (rawText || "").replace(/^\s*\d+\s+/, "").trim();
  const targets = [rawName, menuCode || "", strippedRaw]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const t of targets) {
    const found = menus.find(
      (m) =>
        m.name.toLowerCase() === t ||
        m.aliases.some((a) => a.toLowerCase() === t)
    );
    if (found) return found;
  }
  return undefined;
}

export default function PesananReviewPage() {
  const params = useParams();
  const router = useRouter();
  const { sukses, bahaya } = useToast();
  const jobId = params?.id as string;

  const [isLoading, setIsLoading] = useState(true);
  const [job, setJob] = useState<ExtractionJob | null>(null);
  const [menuList, setMenuList] = useState<MenuItem[]>([]);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [isPhotoCollapsed, setIsPhotoCollapsed] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const [isRetranscribing, setIsRetranscribing] = useState(false);
  const [isRetranscribingGemini, setIsRetranscribingGemini] = useState(false);
  const [displayPhotoUrl, setDisplayPhotoUrl] = useState<string>("");

  useEffect(() => {
    if (job?.photoUrl) {
      getSignedFileUrl(job.photoUrl).then(setDisplayPhotoUrl);
    } else {
      setDisplayPhotoUrl("");
    }
  }, [job?.photoUrl]);

  useEffect(() => {
    async function load() {
      try {
        const menus = await getMenuListService();
        setMenuList(menus);

        if (jobId === "manual") {
          setRows([
            {
              rawText: "Input Manual",
              menuItemId: menus[0]?.id || 1,
              name: menus[0]?.name || "Mie Ayam",
              qty: 1,
              price: menus[0]?.price || 20000,
              note: "",
              confidence: 1.0,
              matched: true,
            },
          ]);
          setIsLoading(false);
          return;
        }

        const jobData = await getExtractionJobByIdService(jobId);
        setJob(jobData);

        if (jobData && jobData.result) {
          const mappedRows: ReviewRow[] = jobData.result.items.map((item) => {
            const matchedMenu = findMatchingMenu(
              menus,
              item.menuItemId,
              item.name,
              item.menuCode,
              item.rawText
            );
            const isMatched =
              item.matched !== false && (matchedMenu !== undefined || item.menuItemId !== null);
            const resolvedMenuId = isMatched
              ? matchedMenu
                ? matchedMenu.id
                : item.menuItemId
              : null;
            const resolvedQty = item.qty || 1;
            return {
              rawText: item.rawText || item.name,
              menuItemId: resolvedMenuId,
              name: matchedMenu ? matchedMenu.name : item.name,
              qty: resolvedQty,
              price: matchedMenu ? matchedMenu.price : Number(item.price || 0),
              note: item.note || "",
              confidence: item.confidence,
              matched: isMatched,
              ocrRowIndex: item.rowIndex ?? undefined,
              isManualAdded: false,
              initialMenuItemId: resolvedMenuId,
              initialQty: item.predictedQty ?? resolvedQty,
              initialMatched: isMatched,
              predictedItem: item.predictedItem ?? item.rawText ?? item.name,
              predictedMenuCode:
                item.predictedMenuCode ?? (isMatched ? item.menuCode ?? null : null),
              qtyConfidence: item.qtyConfidence ?? null,
              itemConfidence: item.itemConfidence ?? item.confidence,
              bbox: item.bbox,
              qtyBbox: item.qtyBbox ?? null,
              itemBbox: item.itemBbox,
              assistedByGemini: Boolean(item.assistedByGemini),
            };
          });
          setRows(mappedRows);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, [jobId]);

  const handleMenuChange = (index: number, selectedIdStr: string) => {
    const selectedId = selectedIdStr ? Number(selectedIdStr) : null;
    const matched = menuList.find((m) => m.id === selectedId);

    const next = [...rows];
    next[index] = {
      ...next[index],
      menuItemId: selectedId,
      name: matched ? matched.name : next[index].rawText,
      price: matched ? matched.price : 0,
      confidence: matched ? Math.max(next[index].confidence, 0.95) : 0.3,
      matched: Boolean(matched),
    };
    setRows(next);
  };

  const handleQtyChange = (index: number, qty: number) => {
    const next = [...rows];
    next[index] = { ...next[index], qty };
    setRows(next);
  };

  const handleNoteChange = (index: number, note: string) => {
    const next = [...rows];
    next[index] = { ...next[index], note };
    setRows(next);
  };

  const handleAddRow = () => {
    const defaultMenu = menuList[0];
    const newRow: ReviewRow = {
      rawText: "Item Tambahan",
      menuItemId: defaultMenu ? defaultMenu.id : null,
      name: defaultMenu ? defaultMenu.name : "",
      qty: 1,
      price: defaultMenu ? defaultMenu.price : 0,
      note: "",
      confidence: 1.0,
      matched: Boolean(defaultMenu),
      isManualAdded: true,
    };
    setRows([...rows, newRow]);
  };

  const handleDeleteRow = (index: number) => {
    setRows(rows.filter((_, i) => i !== index));
  };

  const handleRetranscribe = async () => {
    if (!displayPhotoUrl) {
      bahaya("Foto tidak tersedia untuk dibaca ulang.");
      return;
    }
    setIsRetranscribing(true);
    try {
      const res = await fetch(displayPhotoUrl);
      if (!res.ok) throw new Error("Foto gagal diunduh untuk pembacaan ulang.");
      const blob = await res.blob();
      const updatedJob = await processPhotoExtractionService({
        file: blob,
        filename: `reocr_${jobId}.jpg`,
        photoUrl: job?.photoUrl || displayPhotoUrl,
        catalog: menuList,
      });
      sukses("Catatan berhasil dibaca ulang oleh layanan OCR.");
      router.push(`/admin/pesanan/${updatedJob.id}/review`);
    } catch (err: unknown) {
      bahaya(err instanceof Error ? err.message : "Gagal membaca ulang foto catatan.");
    } finally {
      setIsRetranscribing(false);
    }
  };

  const handleRetranscribeWithGemini = async () => {
    if (!displayPhotoUrl) {
      bahaya("Foto tidak tersedia untuk dibaca ulang dengan Gemini.");
      return;
    }
    setIsRetranscribingGemini(true);
    try {
      const res = await fetch(displayPhotoUrl);
      if (!res.ok) throw new Error("Foto gagal diunduh untuk pembacaan ulang.");
      const blob = await res.blob();
      const updatedJob = await processPhotoExtractionService({
        file: blob,
        filename: `reocr_gemini_${jobId}.jpg`,
        photoUrl: job?.photoUrl || displayPhotoUrl,
        catalog: menuList,
        forceGemini: true,
      });
      if (updatedJob.result?.geminiFallbackUsed) {
        sukses(
          updatedJob.result.geminiCached
            ? "Catatan diperbarui dari cache Gemini harian tanpa mengurangi kuota."
            : "Catatan berhasil dibaca ulang dengan bantuan Gemini."
        );
      } else if (updatedJob.result?.geminiFallbackReason === "daily_quota_reached") {
        bahaya("Kuota Gemini harian sudah habis (0 tersisa). Menampilkan hasil OCR lokal.");
      } else if (updatedJob.result?.geminiFallbackReason) {
        bahaya(
          `Fallback Gemini tidak diterapkan (${updatedJob.result.geminiFallbackReason}). Menampilkan hasil OCR lokal.`
        );
      } else {
        sukses("Catatan berhasil dibaca ulang.");
      }
      router.push(`/admin/pesanan/${updatedJob.id}/review`);
    } catch (err: unknown) {
      bahaya(err instanceof Error ? err.message : "Gagal membaca ulang foto catatan dengan Gemini.");
    } finally {
      setIsRetranscribingGemini(false);
    }
  };

  const invalidRowsCount = rows.filter((r) => r.menuItemId === null || !r.matched || r.qty < 1).length;
  const lowConfidenceCount = rows.filter(
    (r) => r.confidence < CONFIDENCE_REVIEW_THRESHOLD && r.menuItemId !== null && r.matched
  ).length;
  const needsCheckCount = invalidRowsCount + lowConfidenceCount;
  const hasManualReviewFlag = Boolean(job?.result?.needsReview) || needsCheckCount > 0 || rows.length === 0;
  const totalAmount = rows.reduce((sum, r) => sum + r.price * r.qty, 0);

  const handleSaveOrder = async () => {
    if (invalidRowsCount > 0 || rows.length === 0) {
      bahaya("Ada item yang belum dipetakan ke menu resmi toko. Silakan pilih menu atau hapus baris tertolak.");
      return;
    }

    setIsSaving(true);
    try {
      const orderItems: OrderItem[] = rows.map((r) => ({
        menuItemId: r.menuItemId,
        name: r.name,
        qty: r.qty,
        price: r.price,
        note: r.note,
        confidence: r.confidence,
      }));

      let savedOrder;
      if (jobId === "manual") {
        savedOrder = await createOrderService({
          items: orderItems,
          total: totalAmount,
          source: "manual",
          createdBy: "H. Bambang (Owner)",
        });
      } else {
        savedOrder = await confirmOrderFromJobService(
          jobId,
          orderItems,
          totalAmount,
          "H. Bambang (Owner)",
          job?.photoUrl
        );

        // Deteksi diff koreksi OCR & kirim best-effort (non-blocking) ke feedback_staging
        const extractionId = job?.result?.extractionId;
        if (extractionId && job?.result?.items) {
          const corrections: FeedbackCorrectionPayload[] = [];
          const survivingRowIndices = new Set<number>();

          for (const row of rows) {
            // Item tambah manual ('+ Tambah Item') WAJIB dikecualikan karena tidak punya crop/bbox nota
            if (row.isManualAdded || row.ocrRowIndex === undefined) {
              continue;
            }
            survivingRowIndices.add(row.ocrRowIndex);

            const initialQty = row.initialQty ?? row.qty;
            const qtyChanged = row.qty !== initialQty;
            const menuChanged =
              row.menuItemId !== row.initialMenuItemId ||
              (row.initialMatched === false && row.matched && row.menuItemId !== null);

            if (qtyChanged || menuChanged) {
              const selectedMenu = menuList.find((m) => m.id === row.menuItemId);
              corrections.push({
                action_type: "corrected",
                row_index: row.ocrRowIndex,
                bbox: row.bbox,
                qty_bbox: row.qtyBbox ?? null,
                item_bbox: row.itemBbox,
                predicted_qty: initialQty,
                predicted_item: row.predictedItem ?? row.rawText,
                predicted_menu_code: row.predictedMenuCode ?? null,
                ocr_confidence: row.confidence,
                qty_confidence: row.qtyConfidence ?? null,
                item_confidence: row.itemConfidence ?? row.confidence,
                corrected_qty: row.qty,
                corrected_menu_code: resolveMenuCodeForFeedback(selectedMenu) ?? null,
                corrected_menu_name: selectedMenu?.name || row.name,
                notes: row.note || undefined,
              });
            }
          }

          job.result.items.forEach((orig) => {
            const origRowIdx = orig.rowIndex;
            if (origRowIdx === undefined || origRowIdx === null) {
              return;
            }
            if (!survivingRowIndices.has(origRowIdx)) {
              corrections.push({
                action_type: "deleted_noise",
                row_index: origRowIdx,
                bbox: orig.bbox,
                qty_bbox: orig.qtyBbox ?? null,
                item_bbox: orig.itemBbox,
                predicted_qty: orig.predictedQty ?? orig.qty,
                predicted_item: orig.predictedItem ?? orig.rawText ?? orig.name,
                predicted_menu_code: orig.predictedMenuCode ?? (orig.matched ? orig.menuCode ?? null : null),
                ocr_confidence: orig.confidence,
              });
            }
          });

          if (corrections.length > 0) {
            await submitOcrFeedbackBestEffort({
              extractionId,
              sourcePhotoHash: job.result.sourcePhotoHash,
              corrections,
            });
          }
        }
      }

      sukses(`Pesanan ${savedOrder.orderNumber} berhasil dikonfirmasi dan disimpan!`);
      router.push(`/admin/pesanan/${savedOrder.id}`);
    } catch {
      bahaya("Gagal menyimpan pesanan.");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="lg:col-span-5 h-96 rounded-2xl" />
          <Skeleton className="lg:col-span-7 h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (job && job.status === "gagal") {
    return (
      <div className="max-w-xl mx-auto py-12 space-y-4">
        <ErrorState
          title="Ekstraksi Catatan Gagal"
          message={job.errorMessage || "Foto catatan tidak dapat terbaca oleh sistem OCR."}
        />
        <div className="flex justify-center gap-3">
          <Link
            href="/admin/pesanan/baru"
            className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 rounded-[11px] px-5 text-xs font-semibold text-white hover:opacity-95"
          >
            <Camera className="w-4 h-4" />
            <span>Foto Ulang</span>
          </Link>
          <Link
            href="/admin/pesanan/manual/review"
            className="inline-flex min-h-11 items-center gap-2 rounded-[11px] border border-[#D4CBC2] bg-white px-5 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
          >
            <FileEdit className="w-4 h-4" />
            <span>Input Manual</span>
          </Link>
        </div>
      </div>
    );
  }

  const isManual = jobId === "manual";

  return (
    <div className="space-y-6 pb-28">
      <PageHeader
        title={isManual ? "Input pesanan manual" : "Periksa hasil catatan"}
        description={
          isManual
            ? "Pilih menu dan jumlah porsi. Total dihitung otomatis sebelum pesanan disimpan."
            : "Cocokkan hasil pembacaan foto dengan menu warung sebelum pesanan disimpan."
        }
        action={
          <Link
            href="/admin/pesanan"
            className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-[#CFC7BF] bg-white px-4 text-sm font-semibold text-[#51463E] hover:bg-[#F1ECE6]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Kembali ke riwayat
          </Link>
        }
      />

      {/* Banner Peringatan Tinjauan Manual / Baris Tertolak */}
      {!isManual && hasManualReviewFlag && (
        <div
          role="status"
          className="rounded-[14px] border border-[#E8D19F] bg-[#FFF8EB] p-4 text-xs text-[#6B4400] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-[#8A5A00] flex items-center gap-2 flex-wrap">
                <span>Perlu Tinjauan Manual</span>
                <span className="rounded-md bg-[#FBEBC8] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#8A5A00]">
                  perlu_tinjauan_manual
                </span>
              </div>
              <p className="text-[11px] leading-relaxed">
                {rows.length === 0
                  ? "Tidak ada baris menu yang terbaca jelas (foto kosong/buram/bukan daftar menu). Silakan foto ulang atau tambah item secara manual."
                  : invalidRowsCount > 0
                  ? `${invalidRowsCount} baris tertolak atau tidak cocok dengan menu resmi dan ${lowConfidenceCount} baris kurang yakin. Mohon periksa terhadap foto nota asli sebelum menyimpan.`
                  : lowConfidenceCount > 0
                  ? `${lowConfidenceCount} baris memiliki keyakinan di bawah 80%. Mohon cocokkan ulang dengan foto nota asli sebelum disimpan.`
                  : "Sebagian item dibantu oleh Gemini fallback. Mohon cocokkan ulang dengan foto nota asli sebelum disimpan."}
              </p>
            </div>
          </div>
          <Link
            href="/admin/pesanan/baru"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8B979] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#8D0D00] hover:bg-[#FAF8F5] shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Foto Ulang</span>
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {!isManual && displayPhotoUrl && (
          <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
            <div className="p-4 rounded-[20px] bg-white border border-[#DED8D1] shadow-[0_6px_18px_rgba(46,31,21,0.04)]">
              <div className="flex items-center justify-between pb-3 border-b border-[#ECE6DF]">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-[#C8101A]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#1F1514]">
                    Foto Catatan Asli
                  </span>
                  <span className="rounded-md bg-[#FAF7F5] px-2 py-0.5 text-[10px] font-semibold text-[#635552] tabular-nums">
                    {Math.round(photoZoom * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPhotoZoom((z) => Math.min(2.25, z + 0.25))}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[#FAF7F5] text-[#1F1514]"
                    title="Perbesar foto"
                    aria-label="Perbesar foto"
                  >
                    <ZoomIn className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoZoom((z) => Math.max(1, z - 0.25))}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[#FAF7F5] text-[#1F1514]"
                    title="Perkecil foto"
                    aria-label="Perkecil foto"
                  >
                    <ZoomOut className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPhotoCollapsed(!isPhotoCollapsed)}
                    className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[#FAF7F5] text-[#1F1514]"
                    title={isPhotoCollapsed ? "Buka foto" : "Lipat foto"}
                    aria-label={isPhotoCollapsed ? "Buka foto" : "Lipat foto"}
                  >
                    {isPhotoCollapsed ? (
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ChevronUp className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {!isPhotoCollapsed && (
                <div className="mt-3 relative w-full h-[300px] sm:h-[460px] bg-[#1F1514] rounded-[14px] overflow-auto flex items-center justify-center">
                  <div
                    style={{ transform: `scale(${photoZoom})` }}
                    className="relative w-full h-full transition-transform duration-150"
                  >
                    <Image
                      src={displayPhotoUrl}
                      alt="Foto catatan pesanan"
                      fill
                      className="object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className={isManual || !displayPhotoUrl ? "lg:col-span-12 space-y-4" : "lg:col-span-7 space-y-4"}>
          <div className="flex flex-col justify-between gap-3 rounded-[18px] border border-[#DED8D1] bg-white p-4 sm:flex-row sm:items-center shadow-[0_4px_14px_rgba(46,31,21,0.03)]">
            <div>
              <div className="text-xs font-semibold text-[#1F1514] flex items-center gap-2 flex-wrap">
                <span>
                  {rows.length} {isManual ? "item pesanan" : "baris terbaca"}
                </span>
                {!isManual && job?.result?.engineUsed && (
                  <span className="rounded-md bg-[#FAF7F5] px-2 py-0.5 text-[10px] font-medium text-[#635552] ring-1 ring-[#ECE6DF]">
                    {job.result.engineUsed}
                  </span>
                )}
                {!isManual && job?.result?.geminiFallbackUsed && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#FDECEB] px-2 py-0.5 text-[10px] font-semibold text-[#A30D15]">
                    <ScanLine className="h-3 w-3" aria-hidden="true" />
                    <span>{job.result.geminiCached ? "Cache Gemini" : "Dibantu Gemini"}</span>
                  </span>
                )}
                {!isManual &&
                  job?.result?.geminiQuotaRemaining !== null &&
                  job?.result?.geminiQuotaRemaining !== undefined && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                        job.result.geminiFallbackReason === "daily_quota_reached" ||
                        job.result.geminiQuotaRemaining === 0
                          ? "bg-[#FBEBC8] text-[#8A5A00]"
                          : "bg-[#FAF7F5] text-[#635552]"
                      }`}
                    >
                      Kuota Gemini: {job.result.geminiQuotaRemaining}
                      {job.result.geminiDailyLimit != null ? `/${job.result.geminiDailyLimit}` : ""}
                    </span>
                  )}
              </div>
              {!isManual && job?.result?.geminiFallbackReason === "daily_quota_reached" && (
                <div className="text-[11px] font-medium text-[#8A5A00] mt-1">
                  Batas panggilan Gemini harian tercapai. Menampilkan hasil OCR lokal.
                </div>
              )}
              {!isManual &&
                job?.result?.geminiFallbackReason &&
                !["daily_quota_reached", "cache_hit", "low_confidence", "unmatched_item", "unknown_or_missing_code", "empty_local_items", "manual_force_gemini", "blank_or_solid_image"].includes(
                  job.result.geminiFallbackReason
                ) && (
                  <div className="text-[11px] text-[#635552] mt-1">
                    Gemini fallback tidak aktif ({job.result.geminiFallbackReason}). Menggunakan hasil lokal.
                  </div>
                )}
              <div className="text-[11px] text-[#635552]">
                {hasManualReviewFlag && !isManual ? (
                  <span className="text-[#8A5A00] font-semibold flex items-center gap-1 mt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {rows.length === 0
                        ? "Belum ada item valid. Silakan tambah item manual"
                        : needsCheckCount > 0
                        ? `${needsCheckCount} perlu diperiksa ulang`
                        : "Perlu pemeriksaan ulang dengan foto asli"}
                    </span>
                  </span>
                ) : (
                  <span className="text-[#276B2B] font-semibold flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Semua item cocok dengan menu resmi</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isManual && displayPhotoUrl && (
                <>
                  <button
                    type="button"
                    disabled={isRetranscribing || isRetranscribingGemini}
                    onClick={handleRetranscribe}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#D4CBC2] bg-white px-3 text-[11px] font-semibold text-[#1F1514] hover:border-[#C8101A] hover:bg-[#FAF7F5] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-[#C8101A] ${isRetranscribing ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>{isRetranscribing ? "Membaca..." : "Baca ulang"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRetranscribing || isRetranscribingGemini}
                    onClick={handleRetranscribeWithGemini}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#DFC79A] bg-[#FFF9F0] px-3 text-[11px] font-semibold text-[#8A5A00] hover:bg-[#FFF0D4] disabled:opacity-50"
                  >
                    <ScanLine
                      className={`h-3.5 w-3.5 ${isRetranscribingGemini ? "animate-pulse" : ""}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isRetranscribingGemini ? "Membaca Gemini..." : "Baca Ulang dengan Gemini"}
                    </span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#E7B9B2] bg-[#FDECEB] px-3 text-[11px] font-semibold text-[#A30D15] hover:bg-[#F9D8D6]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tambah Item</span>
              </button>
            </div>
          </div>

          {rows.length === 0 && (
            <div className="rounded-[18px] border border-dashed border-[#CFC6BC] bg-white p-8 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-[#C8101A] mx-auto" aria-hidden="true" />
              <div className="text-sm font-semibold text-[#1F1514]">
                Tidak ada baris item yang terbaca jelas
              </div>
              <p className="text-xs text-[#635552] max-w-md mx-auto">
                {job?.result?.summary ||
                  "Foto mungkin kosong, terlalu buram, atau tidak memuat singkatan menu resmi. Gunakan tombol Tambah Item atau Foto Ulang."}
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="admin-pill-gradient inline-flex min-h-10 items-center gap-1.5 rounded-[10px] px-4 text-xs font-semibold text-white hover:opacity-95"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tambah Item Manual</span>
                </button>
                <Link
                  href="/admin/pesanan/baru"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#CFC7BF] bg-white px-4 text-xs font-semibold text-[#1F1514] hover:bg-[#FAF7F5]"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Foto Ulang</span>
                </Link>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {rows.map((row, idx) => {
              const isInvalid = row.menuItemId === null || !row.matched;
              const isWarning = row.confidence < CONFIDENCE_REVIEW_THRESHOLD && !isInvalid;

              return (
                <div
                  key={idx}
                  className={`rounded-[18px] border p-5 transition-colors ${
                    isInvalid
                      ? "bg-[#FDECEB]/45 border-[#E7B9B2]"
                      : isWarning
                      ? "bg-[#FFF8EB] border-[#E8D19F]"
                      : "border-[#DED8D1] bg-white shadow-[0_4px_14px_rgba(46,31,21,0.03)]"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    {!isManual && (
                      <div className="sm:w-1/3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#635552] block mb-1.5">
                          Teks Asli Catatan
                        </span>
                        <div className="font-mono text-xs font-semibold text-[#1F1514] bg-[#FAF7F5] px-2.5 py-1.5 rounded-lg border border-[#E7E0D8] inline-block">
                          {row.rawText}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {isInvalid ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#A30D15] bg-[#FDECEB] px-2 py-0.5 rounded-md">
                              <AlertCircle className="w-3 h-3" aria-hidden="true" />
                              <span>Tertolak / Tidak cocok</span>
                            </span>
                          ) : row.confidence >= CONFIDENCE_REVIEW_THRESHOLD ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#276B2B] bg-[#E4F2E5] px-2 py-0.5 rounded-md">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              <span>Yakin ({(row.confidence * 100).toFixed(0)}%)</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8A5A00] bg-[#FBEBC8] px-2 py-0.5 rounded-md">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              <span>Kurang yakin ({(row.confidence * 100).toFixed(0)}%)</span>
                            </span>
                          )}
                          {row.assistedByGemini && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#A30D15] bg-[#FDECEB] px-2 py-0.5 rounded-md">
                              <ScanLine className="w-3 h-3" aria-hidden="true" />
                              <span>Dibantu Gemini · Cek ulang</span>
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex-1 space-y-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#1F1514]">
                          Pilih menu
                        </label>
                        <select
                          value={row.menuItemId ?? ""}
                          onChange={(e) => handleMenuChange(idx, e.target.value)}
                          className={`h-11 w-full rounded-[11px] border bg-white px-3 text-sm font-medium text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15 ${
                            isInvalid ? "border-[#C8101A]" : "border-[#CFC7BF]"
                          }`}
                        >
                          <option value="">-- Pilih Menu Resmi --</option>
                          {menuList.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} (Rp {m.price.toLocaleString("id-ID")})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#1F1514]">Porsi</span>
                          <StepperField
                            value={row.qty}
                            onChange={(q) => handleQtyChange(idx, q)}
                            min={1}
                          />
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] text-[#635552] block">Subtotal</span>
                          <span className="font-bold text-sm text-[#A30D15] tabular-nums">
                            Rp {(row.price * row.qty).toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>

                      <div>
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) => handleNoteChange(idx, e.target.value)}
                          placeholder="Catatan porsi (mis. tanpa sawi, pedas)..."
                          className="h-10 w-full rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-xs text-[#1F1514] placeholder:text-[#8A7E75] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteRow(idx)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-[#A30D15] transition-colors hover:bg-[#FDECEB]"
                      title="Hapus baris item"
                      aria-label={`Hapus baris item ${idx + 1}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="sticky bottom-20 z-30 rounded-[18px] border border-[#DED8D1] bg-white p-4 shadow-[0_16px_50px_rgba(31,21,20,0.14)] lg:bottom-4">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4">
          <div>
            <div className="text-[11px] text-[#635552]">Total Estimasi Pembayaran</div>
            <div className="text-xl font-semibold tracking-[-0.03em] text-[#A30D15] sm:text-2xl tabular-nums">
              Rp {totalAmount.toLocaleString("id-ID")}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isSaving || invalidRowsCount > 0 || rows.length === 0}
              onClick={handleSaveOrder}
              className="admin-pill-gradient inline-flex min-h-12 items-center gap-2 rounded-[12px] px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#BDAFA4] disabled:shadow-none sm:text-sm"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{isSaving ? "Menyimpan..." : "Simpan pesanan"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
