"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type {
  FeedbackSample,
  FeedbackSampleStatus,
  FeedbackStagingSummary,
} from "@/lib/admin/types";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { Badge } from "@/components/admin/ui/Badge";
import { EmptyState } from "@/components/admin/ui/EmptyState";
import { ErrorState } from "@/components/admin/ui/ErrorState";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  ScanLine,
  Scissors,
  Terminal,
  XCircle,
} from "lucide-react";

const OFFICIAL_14_CLASSES = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "MA",
  "MP",
  "MB",
  "MK",
  "es teh",
  "teh hangat",
  "es teler",
  "air mineral",
  "unknown",
];

type FilterTab = FeedbackSampleStatus | "all";

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: "pending", label: "Menunggu Kurasi" },
  { id: "approved", label: "Disetujui" },
  { id: "rejected", label: "Ditolak" },
  { id: "archived_out_of_scope", label: "Luar 14 Kelas" },
  { id: "trained", label: "Sudah Dilatih" },
  { id: "all", label: "Semua" },
];

function kindLabel(kind: string): string {
  if (kind === "qty") return "Angka Qty";
  if (kind === "unknown_candidate") return "Kandidat Unknown";
  return "Nama Menu";
}

function statusBadgeVariant(status: FeedbackSampleStatus) {
  switch (status) {
    case "approved":
      return "sukses" as const;
    case "pending":
      return "peringatan" as const;
    case "rejected":
      return "bahaya" as const;
    case "trained":
      return "emas" as const;
    default:
      return "netral" as const;
  }
}

export default function KurasiOcrPage() {
  const { sukses, bahaya } = useToast();
  const [statusFilter, setStatusFilter] = useState<FilterTab>("pending");
  const [summary, setSummary] = useState<FeedbackStagingSummary | null>(null);
  const [samples, setSamples] = useState<FeedbackSample[]>([]);
  const [total, setTotal] = useState(0);
  const [mlReachable, setMlReachable] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [labelOverrides, setLabelOverrides] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/admin/feedback-staging?status=${encodeURIComponent(statusFilter)}&limit=100`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal memuat data kurasi OCR.");
      }
      setMlReachable(Boolean(data.mlReachable));
      setSummary(data.summary ?? null);
      setSamples(Array.isArray(data.samples) ? data.samples : []);
      setTotal(Number(data.total ?? 0));
      if (!data.mlReachable && data.error) {
        setErrorMessage(String(data.error));
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal memuat data kurasi OCR."
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCurate = async (
    sample: FeedbackSample,
    nextStatus: "approved" | "rejected",
    rejectionReason?: string
  ) => {
    setBusyId(sample.sample_id);
    try {
      const overrideLabel = labelOverrides[sample.sample_id];
      const res = await fetch(
        `/api/admin/feedback-staging/${encodeURIComponent(sample.sample_id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            rejection_reason: rejectionReason,
            corrected_label:
              overrideLabel && overrideLabel !== sample.corrected_label
                ? overrideLabel
                : undefined,
          }),
        }
      );
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || "Gagal menyimpan status kurasi.");
      }
      sukses(
        nextStatus === "approved"
          ? `Sampel ${sample.sample_id} disetujui untuk retrain.`
          : `Sampel ${sample.sample_id} ditolak (${rejectionReason || "ditolak"}).`
      );
      await loadData();
    } catch (err: unknown) {
      bahaya(
        err instanceof Error ? err.message : "Gagal memperbarui status sampel."
      );
    } finally {
      setBusyId(null);
    }
  };

  const approvedCount = summary?.approved_trainable ?? 0;
  const threshold = summary?.retrain_threshold ?? 50;
  const progressPct = Math.min(100, Math.round((approvedCount / Math.max(1, threshold)) * 100));

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <SettingsBackLink />
      <PageHeader
        title="Kurasi OCR & Active Learning"
        description="Tinjau potongan gambar hasil koreksi kasir sebelum masuk batch retrain berkala (Opsi A)."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#CFC7BF] bg-white px-3.5 text-xs font-semibold text-[#1F1514] hover:border-[#C8101A] hover:bg-[#FAF7F5]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#C8101A]" aria-hidden="true" />
              <span>Muat ulang</span>
            </button>
            <Link
              href="/admin/pesanan"
              className="admin-pill-gradient inline-flex min-h-10 items-center gap-1.5 rounded-[10px] px-4 text-xs font-semibold text-white hover:opacity-95"
            >
              <span>Riwayat pesanan</span>
            </Link>
          </div>
        }
      />

      {!mlReachable && (
        <ErrorState
          title="Layanan ML Lokal Belum Terhubung"
          message={
            errorMessage ||
            "Pastikan server FastAPI ML aktif untuk melihat antrean crop koreksi kasir."
          }
          onRetry={() => void loadData()}
        />
      )}

      {summary && (
        <div className="space-y-4">
          {/* Quota Readiness Card */}
          <div
            className={`rounded-[20px] border p-5 sm:p-6 shadow-[0_6px_18px_rgba(46,31,21,0.03)] ${
              summary.ready_to_retrain
                ? "border-[#A6D5A9] bg-[#EEF8EF]"
                : "border-[#DED8D1] bg-white"
            }`}
          >
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ScanLine className="h-4 w-4 text-[#C8101A]" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[#1F1514]">
                    {summary.ready_to_retrain
                      ? "Kuota Retrain Terpenuhi: Siap Dilatih!"
                      : "Progres Kuota Retrain Berkala"}
                  </h2>
                  <Badge variant={summary.ready_to_retrain ? "sukses" : "peringatan"}>
                    {approvedCount} / {threshold} approved
                  </Badge>
                </div>
                <p className="text-xs text-[#635552]">
                  {summary.ready_to_retrain
                    ? `Tersedia ${approvedCount} crop valid dari ${summary.unique_photos_approved} foto unik. Jalankan script retrain dengan Zero-Regression Gate.`
                    : `Butuh minimal ${threshold} sampel disetujui (14 kelas resmi) sebelum siklus retrain berikutnya.`}
                </p>
              </div>

              <div className="rounded-[11px] border border-[#D8D1C9] bg-[#FAF7F5] px-3 py-2 text-[11px] font-mono text-[#1F1514] flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-[#C8101A] shrink-0" aria-hidden="true" />
                <span>python ml/scripts/retrain_from_feedback.py</span>
              </div>
            </div>

            <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#ECE6DF]">
              <div
                className={`h-full rounded-full transition-all ${
                  summary.ready_to_retrain ? "bg-[#2E7D32]" : "admin-pill-gradient"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3">
                <div className="text-[11px] text-[#635552]">Menunggu</div>
                <div className="mt-1 text-lg font-semibold text-[#8A5A00] tabular-nums">{summary.pending}</div>
              </div>
              <div className="rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3">
                <div className="text-[11px] text-[#635552]">Disetujui</div>
                <div className="mt-1 text-lg font-semibold text-[#276B2B] tabular-nums">
                  {summary.approved_trainable}
                </div>
              </div>
              <div className="rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3">
                <div className="text-[11px] text-[#635552]">Ditolak</div>
                <div className="mt-1 text-lg font-semibold text-[#A30D15] tabular-nums">{summary.rejected}</div>
              </div>
              <div className="rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3">
                <div className="text-[11px] text-[#635552]">Luar 14 Kelas</div>
                <div className="mt-1 text-lg font-semibold text-[#51463E] tabular-nums">
                  {summary.archived_out_of_scope}
                </div>
              </div>
              <div className="rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-3">
                <div className="text-[11px] text-[#635552]">Sudah Dilatih</div>
                <div className="mt-1 text-lg font-semibold text-[#A30D15] tabular-nums">{summary.trained}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#DED8D1] bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-[9px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.id
                  ? "admin-pill-gradient text-white"
                  : "bg-[#F5F2EE] text-[#51463E] hover:bg-[#EAE3DB]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#71645B]">
          Menampilkan {samples.length} dari {total} sampel
        </span>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-64 rounded-[16px]" />
          <Skeleton className="h-64 rounded-[16px]" />
          <Skeleton className="h-64 rounded-[16px]" />
        </div>
      ) : samples.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Belum ada sampel pada filter ini"
          description="Koreksi kasir dari halaman review pesanan otomatis masuk ke karantina ini."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {samples.map((sample) => {
            const isBusy = busyId === sample.sample_id;
            const currentOverride = labelOverrides[sample.sample_id] ?? sample.corrected_label;
            const canApprove = sample.in_14_classes || OFFICIAL_14_CLASSES.includes(currentOverride);

            return (
              <div
                key={sample.sample_id}
                className="flex flex-col justify-between rounded-[16px] border border-[#DED8D1] bg-white p-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={statusBadgeVariant(sample.status)}>
                      {sample.status}
                    </Badge>
                    <span className="rounded-md bg-[#F5F2EE] px-2 py-0.5 text-[11px] font-semibold text-[#51463E]">
                      {kindLabel(sample.kind)}
                    </span>
                  </div>

                  {/* Crop 128x64 Preview */}
                  <div className="flex h-24 w-full items-center justify-center rounded-[12px] border border-[#E5DFD8] bg-[#FAF9F7] p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/admin/feedback-staging/${encodeURIComponent(sample.sample_id)}/crop`}
                      alt={`Crop ${sample.sample_id}`}
                      className="max-h-16 max-w-full rounded border border-[#DED8D1] bg-white object-contain"
                    />
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#71645B]">Prediksi OCR</span>
                      <span className="font-mono font-semibold text-[#3B2416]">
                        {sample.predicted_label || "-"}{" "}
                        <span className="text-[#71645B]">
                          ({Math.round(sample.predicted_conf * 100)}%)
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#71645B]">Label Koreksi</span>
                      {sample.status === "pending" && sample.in_14_classes ? (
                        <select
                          value={currentOverride}
                          onChange={(e) =>
                            setLabelOverrides((prev) => ({
                              ...prev,
                              [sample.sample_id]: e.target.value,
                            }))
                          }
                          aria-label={`Ubah label ${sample.sample_id}`}
                          className="h-8 rounded-lg border border-[#CFC7BF] bg-white px-2 text-xs font-semibold text-[#A30D15]"
                        >
                          {OFFICIAL_14_CLASSES.map((cls) => (
                            <option key={cls} value={cls}>
                              {cls}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-[#A30D15]">
                          {sample.corrected_label}
                        </span>
                      )}
                    </div>

                    {!sample.in_14_classes && (
                      <div className="flex items-start gap-1.5 rounded-lg border border-[#E8D19F] bg-[#FFF8EB] p-2 text-[11px] text-[#8A5A00]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Di luar 14 kelas resmi CNN. Diarsipkan untuk ekspansi mendatang.
                        </span>
                      </div>
                    )}

                    {sample.rejection_reason && (
                      <div className="text-[11px] text-[#B42318]">
                        Alasan: <span className="font-semibold">{sample.rejection_reason}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1 text-[10px] text-[#8C7E73]">
                      <span className="font-mono">foto:{sample.source_photo_hash.slice(0, 8)}</span>
                      <span>
                        {new Date(sample.created_at).toLocaleString("id-ID", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {sample.status !== "trained" && (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#ECE6DF] pt-3">
                    <button
                      type="button"
                      disabled={isBusy || !canApprove}
                      onClick={() => void handleCurate(sample, "approved")}
                      className="inline-flex flex-1 min-h-9 items-center justify-center gap-1 rounded-[9px] bg-[#276B2B] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1E5321] disabled:bg-[#BDAFA4]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Setujui</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCurate(sample, "rejected", "crop_terpotong")}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-[9px] border border-[#F4BEB7] bg-[#FBE4E1] px-2.5 text-[11px] font-semibold text-[#B42318] hover:bg-[#F7D1CC] disabled:opacity-50"
                      title="Tolak karena crop rusak atau terpotong"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      <span>Crop Rusak</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCurate(sample, "rejected", "label_salah")}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-[9px] border border-[#CFC7BF] bg-white px-2.5 text-[11px] font-semibold text-[#51463E] hover:bg-[#F5F2EE] disabled:opacity-50"
                      title="Tolak sampel"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Tolak</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
