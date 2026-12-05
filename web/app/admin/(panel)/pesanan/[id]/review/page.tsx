"use client";

import React, { useState, useEffect, useRef } from "react";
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
  photoRefToBlob,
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
  ClipboardCheck,
  Sun,
  Contrast,
  Sparkles,
  RotateCcw,
  RotateCw,
  Crop,
  SlidersHorizontal,
} from "lucide-react";

function GeminiIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <img
      src="/images/gemini-color.svg"
      alt=""
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    />
  );
}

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
  const [photoRotation, setPhotoRotation] = useState(0);
  const [photoBrightness, setPhotoBrightness] = useState(108);
  const [photoExposure, setPhotoExposure] = useState(0);
  const [photoContrast, setPhotoContrast] = useState(105);
  const [photoSharpness, setPhotoSharpness] = useState(0);
  const [cropBox, setCropBox] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const [activePhotoTool, setActivePhotoTool] = useState<
    "brightness" | "exposure" | "contrast" | "sharpness" | "crop" | null
  >(null);
  const cropContainerRef = useRef<HTMLDivElement>(null);
  const cropDragRef = useRef<{
    mode: "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e";
    startX: number;
    startY: number;
    startBox: { x: number; y: number; w: number; h: number };
    rect: DOMRect;
  } | null>(null);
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
    const onPointerMove = (e: PointerEvent) => {
      const drag = cropDragRef.current;
      if (!drag) return;
      const dx = ((e.clientX - drag.startX) / Math.max(1, drag.rect.width)) * 100;
      const dy = ((e.clientY - drag.startY) / Math.max(1, drag.rect.height)) * 100;
      const minSize = 15;
      const { x, y, w, h } = drag.startBox;

      let nx = x;
      let ny = y;
      let nw = w;
      let nh = h;

      if (drag.mode === "move") {
        nx = Math.min(Math.max(0, x + dx), 100 - w);
        ny = Math.min(Math.max(0, y + dy), 100 - h);
      } else {
        if (drag.mode.includes("w")) {
          const maxDelta = w - minSize;
          const clampedDx = Math.min(Math.max(-x, dx), maxDelta);
          nx = x + clampedDx;
          nw = w - clampedDx;
        }
        if (drag.mode.includes("e")) {
          nw = Math.min(Math.max(minSize, w + dx), 100 - x);
        }
        if (drag.mode.includes("n")) {
          const maxDelta = h - minSize;
          const clampedDy = Math.min(Math.max(-y, dy), maxDelta);
          ny = y + clampedDy;
          nh = h - clampedDy;
        }
        if (drag.mode.includes("s")) {
          nh = Math.min(Math.max(minSize, h + dy), 100 - y);
        }
      }

      setCropBox({ x: nx, y: ny, w: nw, h: nh });
    };

    const onPointerUp = () => {
      cropDragRef.current = null;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const startCropDrag = (
    e: React.PointerEvent,
    mode: "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e"
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = cropContainerRef.current?.getBoundingClientRect();
    if (!rect) return;
    cropDragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startBox: cropBox,
      rect,
    };
  };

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

  const reprocessCurrentPhoto = async (forceGemini: boolean) => {
    const photoSource = displayPhotoUrl || job?.photoUrl || "";
    if (!photoSource) {
      bahaya(
        forceGemini
          ? "Foto tidak tersedia untuk dibaca ulang dengan Gemini."
          : "Foto tidak tersedia untuk dibaca ulang."
      );
      return;
    }

    const setBusy = forceGemini ? setIsRetranscribingGemini : setIsRetranscribing;
    setBusy(true);
    try {
      const blob = await photoRefToBlob(photoSource);
      const preservedPhotoRef = job?.photoUrl || photoSource;
      const updatedJob = await processPhotoExtractionService({
        file: blob,
        filename: `${forceGemini ? "reocr_gemini" : "reocr"}_${jobId}.jpg`,
        photoUrl: preservedPhotoRef,
        photoDataUrl: preservedPhotoRef.startsWith("data:") ? preservedPhotoRef : undefined,
        catalog: menuList,
        forceGemini,
      });

      if (!forceGemini) {
        sukses("Catatan berhasil dibaca ulang oleh layanan OCR.");
      } else if (updatedJob.result?.geminiFallbackUsed) {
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
      bahaya(
        err instanceof Error
          ? err.message
          : forceGemini
          ? "Gagal membaca ulang foto catatan dengan Gemini."
          : "Gagal membaca ulang foto catatan."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRetranscribe = () => reprocessCurrentPhoto(false);
  const handleRetranscribeWithGemini = () => reprocessCurrentPhoto(true);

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
          undefined,
          "foto"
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
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isManual ? "Input pesanan" : "Periksa catatan OCR"}</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            {isManual ? "Input pesanan manual" : "Periksa hasil catatan"}
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            {isManual
              ? "Pilih menu dan jumlah porsi. Total dihitung otomatis sebelum pesanan disimpan."
              : "Cocokkan hasil pembacaan foto dengan menu warung sebelum pesanan disimpan."}
          </p>
        </div>
        <Link
          href="/admin/pesanan"
          className="inline-flex min-h-11 items-center gap-2 self-start rounded-[10px] border border-[#CFC7BF] bg-white px-4 text-sm font-semibold text-[#51463E] transition-colors hover:bg-[#F1ECE6] sm:self-auto"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Kembali ke riwayat
        </Link>
      </section>

      {/* Banner Peringatan Tinjauan Manual / Baris Tertolak */}
      {!isManual && hasManualReviewFlag && (
        <div
          role="status"
          className="rounded-[16px] border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#78350F] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
            {/* SVG Sharpen Filter untuk kontrol sharpness foto */}
            <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
              <defs>
                <filter id="ocr-sharpen-filter">
                  <feConvolveMatrix
                    order="3"
                    preserveAlpha="true"
                    kernelMatrix={`0 ${-photoSharpness} 0 ${-photoSharpness} ${1 + 4 * photoSharpness} ${-photoSharpness} 0 ${-photoSharpness} 0`}
                  />
                </filter>
              </defs>
            </svg>

            <div className="p-4 sm:p-5 rounded-[22px] bg-white border-2 border-[#D4CBC2] shadow-[0_14px_34px_rgba(31,21,20,0.09)]">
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
                    onClick={() => {
                      setPhotoZoom(1);
                      setPhotoRotation(0);
                      setPhotoBrightness(108);
                      setPhotoExposure(0);
                      setPhotoContrast(105);
                      setPhotoSharpness(0);
                      setCropBox({ x: 0, y: 0, w: 100, h: 100 });
                      setActivePhotoTool(null);
                    }}
                    className="inline-flex h-8 items-center rounded-lg px-2 text-[11px] font-semibold text-[#635552] hover:bg-[#FAF7F5] hover:text-[#A30D15]"
                    title="Reset edit foto"
                  >
                    Reset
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
                <>
                  {/* Toolbar Edit Foto: Brightness, Exposure, Contrast, Sharpness, Rotate, Zoom, Crop */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 rounded-[12px] border border-[#E7E0D8] bg-[#FAF7F5] p-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: "brightness", label: "Terang", icon: Sun },
                          { id: "exposure", label: "Exposure", icon: SlidersHorizontal },
                          { id: "contrast", label: "Kontras", icon: Contrast },
                          { id: "sharpness", label: "Tajam", icon: Sparkles },
                          { id: "crop", label: "Crop", icon: Crop },
                        ] as const
                      ).map((tool) => {
                        const Icon = tool.icon;
                        const isActive = activePhotoTool === tool.id;
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            onClick={() => setActivePhotoTool(isActive ? null : tool.id)}
                            aria-pressed={isActive}
                            className={`inline-flex min-h-9 items-center gap-1 rounded-[8px] px-2.5 text-[11px] font-semibold transition-colors ${
                              isActive
                                ? "admin-pill-gradient text-white shadow-xs"
                                : "bg-white text-[#51463E] border border-[#E5DFD8] hover:border-[#C8101A]/40 hover:text-[#1F1514]"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{tool.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPhotoRotation((r) => (r - 90 + 360) % 360)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E5DFD8] bg-white text-[#1F1514] hover:border-[#C8101A]/40"
                        title="Putar kiri 90°"
                        aria-label="Putar kiri 90 derajat"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoRotation((r) => (r + 90) % 360)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E5DFD8] bg-white text-[#1F1514] hover:border-[#C8101A]/40"
                        title="Putar kanan 90°"
                        aria-label="Putar kanan 90 derajat"
                      >
                        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E5DFD8] bg-white text-[#1F1514] hover:border-[#C8101A]/40"
                        title="Perkecil foto"
                        aria-label="Perkecil foto"
                      >
                        <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPhotoZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E5DFD8] bg-white text-[#1F1514] hover:border-[#C8101A]/40"
                        title="Perbesar foto"
                        aria-label="Perbesar foto"
                      >
                        <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {activePhotoTool && (
                    <div className="mt-2 rounded-[12px] border border-[#E7E0D8] bg-[#FAF7F5] px-3 py-2.5 text-xs">
                      {activePhotoTool === "brightness" && (
                        <div className="flex items-center gap-3">
                          <span className="w-20 font-semibold text-[#51463E]">Brightness</span>
                          <input
                            type="range"
                            min={70}
                            max={170}
                            value={photoBrightness}
                            onChange={(e) => setPhotoBrightness(Number(e.target.value))}
                            className="flex-1 accent-[#C8101A]"
                          />
                          <span className="w-10 text-right font-bold tabular-nums text-[#1F1514]">
                            {photoBrightness}%
                          </span>
                        </div>
                      )}
                      {activePhotoTool === "exposure" && (
                        <div className="flex items-center gap-3">
                          <span className="w-20 font-semibold text-[#51463E]">Exposure</span>
                          <input
                            type="range"
                            min={-30}
                            max={45}
                            value={photoExposure}
                            onChange={(e) => setPhotoExposure(Number(e.target.value))}
                            className="flex-1 accent-[#C8101A]"
                          />
                          <span className="w-10 text-right font-bold tabular-nums text-[#1F1514]">
                            {photoExposure > 0 ? `+${photoExposure}` : photoExposure}
                          </span>
                        </div>
                      )}
                      {activePhotoTool === "contrast" && (
                        <div className="flex items-center gap-3">
                          <span className="w-20 font-semibold text-[#51463E]">Contrast</span>
                          <input
                            type="range"
                            min={80}
                            max={180}
                            value={photoContrast}
                            onChange={(e) => setPhotoContrast(Number(e.target.value))}
                            className="flex-1 accent-[#C8101A]"
                          />
                          <span className="w-10 text-right font-bold tabular-nums text-[#1F1514]">
                            {photoContrast}%
                          </span>
                        </div>
                      )}
                      {activePhotoTool === "sharpness" && (
                        <div className="flex items-center gap-3">
                          <span className="w-20 font-semibold text-[#51463E]">Sharpness</span>
                          <input
                            type="range"
                            min={0}
                            max={1.5}
                            step={0.15}
                            value={photoSharpness}
                            onChange={(e) => setPhotoSharpness(Number(e.target.value))}
                            className="flex-1 accent-[#C8101A]"
                          />
                          <span className="w-10 text-right font-bold tabular-nums text-[#1F1514]">
                            {Math.round((photoSharpness / 1.5) * 100)}%
                          </span>
                        </div>
                      )}
                      {activePhotoTool === "crop" && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#51463E]">
                            Seret kotak atau sudut langsung pada foto untuk memotong
                          </span>
                          <div className="flex items-center gap-1.5">
                            {(cropBox.x > 0.5 ||
                              cropBox.y > 0.5 ||
                              cropBox.w < 99.5 ||
                              cropBox.h < 99.5) && (
                              <button
                                type="button"
                                onClick={() => setCropBox({ x: 0, y: 0, w: 100, h: 100 })}
                                className="rounded-[8px] border border-[#D4CBC2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#51463E] hover:bg-[#FAF7F5]"
                              >
                                Reset Crop
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActivePhotoTool(null)}
                              className="admin-pill-gradient rounded-[8px] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-95"
                            >
                              Terapkan
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-3 relative w-full h-[320px] sm:h-[460px] rounded-[16px] border border-[#2C221E] bg-[radial-gradient(circle_at_center,#3B302B_0%,#19120F_100%)] overflow-auto flex items-center justify-center shadow-[inset_0_0_32px_rgba(0,0,0,0.45)] p-3">
                    <div
                      ref={cropContainerRef}
                      style={{
                        transform:
                          activePhotoTool === "crop"
                            ? "none"
                            : `scale(${photoZoom}) rotate(${photoRotation}deg)`,
                      }}
                      className="relative inline-flex items-center justify-center overflow-hidden transition-transform duration-150 select-none"
                    >
                      <img
                        src={displayPhotoUrl}
                        alt="Foto catatan pesanan"
                        draggable={false}
                        style={{
                          filter: `brightness(${((photoBrightness / 100) * (1 + photoExposure / 100)).toFixed(2)}) contrast(${(photoContrast / 100).toFixed(2)})${photoSharpness > 0 ? " url(#ocr-sharpen-filter)" : ""}`,
                          clipPath:
                            activePhotoTool === "crop"
                              ? "none"
                              : `inset(${cropBox.y}% ${(100 - (cropBox.x + cropBox.w)).toFixed(2)}% ${(100 - (cropBox.y + cropBox.h)).toFixed(2)}% ${cropBox.x}%)`,
                        }}
                        className="block max-h-[296px] sm:max-h-[430px] max-w-full w-auto h-auto object-contain"
                      />

                      {activePhotoTool === "crop" && (
                        <div
                          onPointerDown={(e) => startCropDrag(e, "move")}
                          style={{
                            left: `${cropBox.x}%`,
                            top: `${cropBox.y}%`,
                            width: `${cropBox.w}%`,
                            height: `${cropBox.h}%`,
                            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
                          }}
                          className="absolute cursor-move border-2 border-white touch-none"
                        >
                          {/* Grid 3x3 bantu crop */}
                          <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35" />
                          <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35" />
                          <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35" />
                          <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35" />

                          {/* 4 Sudut (touch hit area diperluas untuk mobile) */}
                          <span
                            onPointerDown={(e) => startCropDrag(e, "nw")}
                            className="absolute -left-2 -top-2 h-4 w-4 cursor-nwse-resize rounded-sm border border-[#1F1514] bg-white shadow before:absolute before:-inset-3 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "ne")}
                            className="absolute -right-2 -top-2 h-4 w-4 cursor-nesw-resize rounded-sm border border-[#1F1514] bg-white shadow before:absolute before:-inset-3 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "sw")}
                            className="absolute -bottom-2 -left-2 h-4 w-4 cursor-nesw-resize rounded-sm border border-[#1F1514] bg-white shadow before:absolute before:-inset-3 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "se")}
                            className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-sm border border-[#1F1514] bg-white shadow before:absolute before:-inset-3 before:content-['']"
                          />

                          {/* 4 Sisi */}
                          <span
                            onPointerDown={(e) => startCropDrag(e, "n")}
                            className="absolute -top-1 left-1/2 h-2 w-7 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "s")}
                            className="absolute -bottom-1 left-1/2 h-2 w-7 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "w")}
                            className="absolute -left-1 top-1/2 h-7 w-2 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow before:absolute before:-inset-x-3 before:-inset-y-2 before:content-['']"
                          />
                          <span
                            onPointerDown={(e) => startCropDrag(e, "e")}
                            className="absolute -right-1 top-1/2 h-7 w-2 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow before:absolute before:-inset-x-3 before:-inset-y-2 before:content-['']"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        <div className={isManual || !displayPhotoUrl ? "lg:col-span-12 space-y-5" : "lg:col-span-7 space-y-5"}>
          <div className="flex flex-col justify-between gap-4 rounded-[20px] border border-[#DED8D1] bg-white p-4 sm:p-5 lg:flex-row lg:items-center shadow-[0_6px_18px_rgba(46,31,21,0.035)]">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#1F1514] flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-[#1F1514]">
                  {rows.length} {isManual ? "item pesanan" : "baris terbaca"}
                </span>
                {!isManual && job?.result?.engineUsed && (
                  <span className="inline-flex min-h-6 items-center rounded-full bg-[#F5F2EE] px-2.5 text-[11px] font-medium text-[#635552] ring-1 ring-[#E7E0D8]">
                    {job.result.engineUsed}
                  </span>
                )}
                {!isManual &&
                  (job?.result?.geminiFallbackUsed ||
                    (job?.result?.geminiQuotaRemaining !== null &&
                      job?.result?.geminiQuotaRemaining !== undefined)) && (
                    <span
                      className={`inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold ${
                        job?.result?.geminiFallbackReason === "daily_quota_reached" ||
                        job?.result?.geminiQuotaRemaining === 0
                          ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                          : "border-[#DCE3F8] bg-gradient-to-r from-[#EEF4FF] via-[#F5EEFF] to-[#FFF6E5] text-[#334155]"
                      }`}
                    >
                      <GeminiIcon className="h-3.5 w-3.5" />
                      <span>
                        {job?.result?.geminiFallbackUsed
                          ? job.result.geminiCached
                            ? "Cache Gemini"
                            : "Dibantu Gemini"
                          : "Gemini"}
                      </span>
                      {job?.result?.geminiQuotaRemaining !== null &&
                        job?.result?.geminiQuotaRemaining !== undefined && (
                          <span className="text-[#64748B] font-medium tabular-nums">
                            · {job.result.geminiQuotaRemaining}
                            {job.result.geminiDailyLimit != null ? `/${job.result.geminiDailyLimit}` : ""}
                          </span>
                        )}
                    </span>
                  )}
              </div>
              {!isManual && job?.result?.geminiFallbackReason === "daily_quota_reached" && (
                <div className="text-[11px] font-medium text-[#8A5A00]">
                  Batas panggilan Gemini harian tercapai. Menampilkan hasil OCR lokal.
                </div>
              )}
              {!isManual &&
                job?.result?.geminiFallbackReason &&
                !["daily_quota_reached", "cache_hit", "low_confidence", "unmatched_item", "unknown_or_missing_code", "empty_local_items", "manual_force_gemini", "blank_or_solid_image"].includes(
                  job.result.geminiFallbackReason
                ) && (
                  <div className="text-[11px] text-[#635552]">
                    Gemini fallback tidak aktif ({job.result.geminiFallbackReason}). Menggunakan hasil lokal.
                  </div>
                )}
              <div className="text-[11px]">
                {hasManualReviewFlag && !isManual ? (
                  <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 font-semibold text-[#92400E]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />
                    <span>
                      {rows.length === 0
                        ? "Belum ada item valid. Silakan tambah item manual"
                        : needsCheckCount > 0
                        ? `${needsCheckCount} perlu diperiksa ulang`
                        : "Perlu pemeriksaan ulang dengan foto asli"}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[#9CD6A3] bg-[#DFF5E1] px-3 py-0.5 font-semibold text-[#17571D] shadow-[0_2px_8px_rgba(39,107,43,0.1)]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Semua item cocok dengan menu resmi</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isManual && displayPhotoUrl && (
                <>
                  <button
                    type="button"
                    disabled={isRetranscribing || isRetranscribingGemini}
                    onClick={handleRetranscribe}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-[11px] border border-[#D4CBC2] bg-white px-3.5 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] disabled:opacity-50"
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
                    className="inline-flex min-h-10 items-center gap-2 rounded-[11px] border border-[#DCE3F8] bg-gradient-to-r from-[#F4F7FF] via-[#F9F4FF] to-[#FFF9EE] px-3.5 text-xs font-semibold text-[#1F2937] transition-all hover:border-[#B9C8F5] hover:shadow-xs disabled:opacity-50"
                  >
                    <GeminiIcon className={`h-4 w-4 ${isRetranscribingGemini ? "animate-pulse" : ""}`} />
                    <span>
                      {isRetranscribingGemini ? "Membaca Gemini..." : "Baca Ulang dengan Gemini"}
                    </span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[11px] border border-[#E7B9B2] bg-[#FDECEB] px-3.5 text-xs font-semibold text-[#A30D15] transition-colors hover:bg-[#F9D8D6]"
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

          <div className="space-y-5">
            {rows.map((row, idx) => {
              const isInvalid = row.menuItemId === null || !row.matched;
              const isWarning = row.confidence < CONFIDENCE_REVIEW_THRESHOLD && !isInvalid;

              return (
                <div
                  key={idx}
                  className={`relative rounded-[24px] p-6 sm:p-7 transition-all duration-150 hover:-translate-y-0.5 ${
                    isInvalid
                      ? "border-2 border-[#F97316] bg-[#FFFBEB] shadow-[0_12px_28px_rgba(249,115,22,0.12)] hover:shadow-[0_16px_34px_rgba(249,115,22,0.16)]"
                      : isWarning
                      ? "border border-[#FDE68A] bg-[#FFFDF5] shadow-[0_10px_28px_rgba(46,31,21,0.055)] hover:shadow-[0_14px_32px_rgba(46,31,21,0.08)]"
                      : "border border-[#DCD4CC] bg-white shadow-[0_10px_28px_rgba(46,31,21,0.055)] hover:shadow-[0_14px_32px_rgba(46,31,21,0.09)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleDeleteRow(idx)}
                    className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-[10px] text-[#A30D15]/80 transition-colors hover:bg-[#FDECEB] hover:text-[#A30D15]"
                    title="Hapus baris item"
                    aria-label={`Hapus baris item ${idx + 1}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pr-9 sm:pr-10">
                    {!isManual && (
                      <div className="sm:w-[34%] space-y-3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#635552] block">
                          Teks Asli Catatan
                        </span>
                        <div
                          className={`font-mono text-xs font-semibold px-3 py-2 rounded-[10px] border inline-block ${
                            isInvalid
                              ? "border-[#FDBA74] bg-white text-[#9A3412]"
                              : "border-[#E7E0D8] bg-[#FAF7F5] text-[#1F1514]"
                          }`}
                        >
                          {row.rawText}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {isInvalid ? (
                            <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[#FDBA74] bg-[#FFEDD5] px-2.5 text-[11px] font-semibold text-[#C2410C]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Belum dicocokkan</span>
                            </span>
                          ) : row.confidence >= CONFIDENCE_REVIEW_THRESHOLD ? (
                            <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[#17571D] bg-[#1E7227] px-2.5 text-[11px] font-semibold text-white shadow-xs">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Yakin ({(row.confidence * 100).toFixed(0)}%)</span>
                            </span>
                          ) : (
                            <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FEF3C7] px-2.5 text-[11px] font-semibold text-[#92400E]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Kurang yakin ({(row.confidence * 100).toFixed(0)}%)</span>
                            </span>
                          )}
                          {row.assistedByGemini && (
                            <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[#DCE3F8] bg-gradient-to-r from-[#EEF4FF] via-[#F5EEFF] to-[#FFF6E5] px-2.5 text-[11px] font-semibold text-[#334155]">
                              <GeminiIcon className="h-3.5 w-3.5" />
                              <span>Dibantu Gemini · Cek ulang</span>
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex-1 space-y-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#1F1514]">
                          Pilih menu
                        </label>
                        <select
                          value={row.menuItemId ?? ""}
                          onChange={(e) => handleMenuChange(idx, e.target.value)}
                          className={`h-12 w-full rounded-[12px] border bg-white px-3.5 text-sm font-medium text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15 ${
                            isInvalid ? "border-[#F97316]" : "border-[#CFC7BF]"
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

                      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs font-semibold text-[#1F1514]">Porsi</span>
                          <StepperField
                            value={row.qty}
                            onChange={(q) => handleQtyChange(idx, q)}
                            min={1}
                          />
                        </div>

                        <div className="text-right">
                          <span className="text-[11px] font-medium text-[#635552] block">Subtotal</span>
                          <span className="text-lg sm:text-xl font-bold text-[#A30D15] tabular-nums">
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
                          className="h-10 w-full rounded-[11px] border border-[#E7E0D8] bg-[#FAF7F5]/75 px-3.5 text-xs text-[#635552] placeholder:text-[#9C9086] focus:border-[#C8101A] focus:bg-white focus:text-[#1F1514] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="sticky bottom-20 z-30 rounded-[20px] border border-[#DED8D1] border-t-2 border-t-[#C8101A]/25 bg-gradient-to-r from-[#FFFDF9] via-white to-[#FFF8F6] p-3.5 sm:p-4 shadow-[0_16px_50px_rgba(31,21,20,0.14)] lg:bottom-4">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="rounded-[12px] border border-[#ECE6DF] bg-[#FAF7F5] px-3.5 py-2 sm:px-4">
            <div className="text-[11px] font-medium text-[#635552]">Total Estimasi Pembayaran</div>
            <div className="text-lg font-bold tracking-[-0.03em] text-[#A30D15] sm:text-2xl tabular-nums">
              Rp {totalAmount.toLocaleString("id-ID")}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isSaving || invalidRowsCount > 0 || rows.length === 0}
              onClick={handleSaveOrder}
              className="admin-pill-gradient inline-flex min-h-12 items-center gap-2 rounded-[12px] px-4 sm:px-6 text-xs font-semibold text-white shadow-[0_10px_24px_-8px_rgba(200,16,26,0.48)] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#BDAFA4] disabled:shadow-none sm:text-sm"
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
