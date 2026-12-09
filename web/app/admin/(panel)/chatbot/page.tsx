"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AutoReplyTemplate, Faq } from "@/lib/admin/types";
import {
  getAutoReplyService,
  updateAutoReplyService,
  getFaqListService,
  createFaqService,
  updateFaqService,
  deleteFaqService,
} from "@/lib/admin/services/chatbot-service";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { WhatsAppPreview } from "@/components/admin/features/WhatsAppPreview";
import { InputField, TextareaField } from "@/components/admin/ui/Field";
import { Modal } from "@/components/admin/ui/Modal";
import { Drawer } from "@/components/admin/ui/Drawer";
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit,
  ExternalLink,
  HelpCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";

interface RealChatLog {
  id: number;
  senderId: string;
  platform: string;
  userMessage: string;
  normalizedMessage: string | null;
  detectedIntent: string;
  confidence: number;
  botReply: string;
  escalateToOwner: boolean;
  isResolved: boolean;
  sentiment?: string | null;
  sentimentConfidence?: number | null;
  createdAt: string;
}

type LogStatusFilter = "all" | "escalated" | "unresolved" | "resolved";
type IntentFilter = "all" | "tanya_produk" | "pemesanan" | "operasional" | "keluhan" | "oot";
type SentimentFilter = "all" | "positif" | "negatif";

interface SentimentSummary {
  totalAnalyzed: number;
  positifCount: number;
  negatifCount: number;
  positifPct: number;
  negatifPct: number;
}

function getSentimentBadgeProps(
  sentiment?: string | null,
  confidence?: number | null
): { label: string; style: string } {
  if (sentiment === "positif") {
    const pct = typeof confidence === "number" ? ` (${Math.round(confidence * 100)}%)` : "";
    return { label: `Positif${pct}`, style: "bg-[#E4F2E5] text-[#276B2B]" };
  }
  if (sentiment === "negatif") {
    const pct = typeof confidence === "number" ? ` (${Math.round(confidence * 100)}%)` : "";
    return { label: `Negatif${pct}`, style: "bg-[#FBE4E1] text-[#B42318]" };
  }
  return { label: "Belum dianalisis", style: "bg-stone-100 text-stone-600" };
}

const INTENT_LABELS: Record<string, { label: string; style: string }> = {
  tanya_produk: { label: "Tanya Produk", style: "bg-[#E4F2E5] text-[#276B2B]" },
  pemesanan: { label: "Pemesanan", style: "bg-[#EEF2FF] text-[#3730A3]" },
  operasional: { label: "Operasional", style: "bg-[#FFF4E0] text-[#8A5A00]" },
  keluhan: { label: "Keluhan", style: "bg-[#FBE4E1] text-[#B42318]" },
  oot: { label: "Di Luar Topik", style: "bg-stone-100 text-stone-700" },
};

function getSafeWhatsAppUrl(platform: string, senderId: string): string | null {
  if (platform !== "whatsapp") return null;
  const cleaned = senderId.trim().replace(/@c\.us$/i, "");
  if (!cleaned || /[a-zA-Z@]/.test(cleaned)) return null;
  let digits = cleaned.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 14) {
    digits = `62${digits.slice(1)}`;
  }
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `https://wa.me/${digits}`;
}

export default function AdminChatbotPage() {
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"logs" | "autoreply" | "faq">("logs");

  // State Real ChatLog
  const [logs, setLogs] = useState<RealChatLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [totalLogCount, setTotalLogCount] = useState(0);
  const [escalatedOpenCount, setEscalatedOpenCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState<LogStatusFilter>("all");
  const [intentFilter, setIntentFilter] = useState<IntentFilter>("all");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("all");
  const [sentimentSummary, setSentimentSummary] = useState<SentimentSummary>({
    totalAnalyzed: 0,
    positifCount: 0,
    negatifCount: 0,
    positifPct: 0,
    negatifPct: 0,
  });
  const [selectedLog, setSelectedLog] = useState<RealChatLog | null>(null);
  const [resolvingId, setResolvingId] = useState<number | null>(null);

  // State Auto-Reply (Template)
  const [autoReply, setAutoReply] = useState<AutoReplyTemplate | null>(null);
  const [isSavingAutoReply, setIsSavingAutoReply] = useState(false);

  // State FAQ (Template)
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [isFaqModalOpen, setIsFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<Faq | null>(null);
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [deleteFaqTarget, setDeleteFaqTarget] = useState<Faq | null>(null);

  const fetchRealLogs = useCallback(
    async (
      nextStatus: LogStatusFilter,
      nextIntent: IntentFilter,
      nextSentiment: SentimentFilter
    ) => {
      setLogsLoading(true);
      setLogsError(null);
      try {
        const params = new URLSearchParams({
          filter: nextStatus,
          intent: nextIntent,
          sentiment: nextSentiment,
        });
        const res = await fetch(`/api/chatbot/logs?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Gagal memuat log percakapan.");
        }
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        setTotalLogCount(data.summary?.total ?? 0);
        setEscalatedOpenCount(data.summary?.escalatedOpen ?? 0);
        if (data.summary?.sentiment) {
          setSentimentSummary(data.summary.sentiment);
        }
      } catch (err) {
        setLogsError(
          err instanceof Error ? err.message : "Gagal memuat data log percakapan."
        );
      } finally {
        setLogsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    async function loadInitial() {
      try {
        const [ar, fList] = await Promise.all([
          getAutoReplyService(),
          getFaqListService(),
        ]);
        setAutoReply(ar);
        setFaqs(fList);
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    }
    void loadInitial();
  }, []);

  useEffect(() => {
    void fetchRealLogs(statusFilter, intentFilter, sentimentFilter);
  }, [fetchRealLogs, statusFilter, intentFilter, sentimentFilter]);

  const handleMarkResolved = async (logId: number) => {
    setResolvingId(logId);
    try {
      const res = await fetch(`/api/chatbot/logs/${logId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isResolved: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Gagal menandai selesai.");
      }

      setLogs((prev) =>
        prev.map((item) =>
          item.id === logId ? { ...item, isResolved: true } : item
        )
      );
      setSelectedLog((prev) =>
        prev && prev.id === logId ? { ...prev, isResolved: true } : prev
      );
      setEscalatedOpenCount((prev) => Math.max(0, prev - 1));
      sukses("Keluhan berhasil ditandai selesai.");
    } catch (err) {
      bahaya(err instanceof Error ? err.message : "Gagal memperbarui status log.");
    } finally {
      setResolvingId(null);
    }
  };

  const handleInsertVariable = (variable: string) => {
    if (!autoReply) return;
    setAutoReply({
      ...autoReply,
      message: autoReply.message + ` ${variable} `,
    });
  };

  const handleSaveAutoReply = async () => {
    if (!autoReply) return;
    setIsSavingAutoReply(true);
    try {
      await updateAutoReplyService(autoReply);
      sukses("Template pesan otomatis berhasil disimpan.");
    } catch {
      bahaya("Gagal menyimpan auto-reply.");
    } finally {
      setIsSavingAutoReply(false);
    }
  };

  const openCreateFaq = () => {
    setEditingFaq(null);
    setFaqQuestion("");
    setFaqAnswer("");
    setIsFaqModalOpen(true);
  };

  const openEditFaq = (f: Faq) => {
    setEditingFaq(f);
    setFaqQuestion(f.question);
    setFaqAnswer(f.answer);
    setIsFaqModalOpen(true);
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQuestion.trim() || !faqAnswer.trim()) return;

    try {
      if (editingFaq) {
        const updated = await updateFaqService(editingFaq.id, {
          question: faqQuestion,
          answer: faqAnswer,
        });
        setFaqs((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        sukses("FAQ berhasil diperbarui.");
      } else {
        const created = await createFaqService({
          question: faqQuestion,
          answer: faqAnswer,
          isActive: true,
        });
        setFaqs((prev) => [...prev, created]);
        sukses("FAQ baru berhasil ditambahkan.");
      }
      setIsFaqModalOpen(false);
    } catch {
      bahaya("Gagal menyimpan FAQ.");
    }
  };

  const handleToggleFaqActive = async (f: Faq) => {
    try {
      const nextActive = !f.isActive;
      await updateFaqService(f.id, { isActive: nextActive });
      setFaqs((prev) =>
        prev.map((item) =>
          item.id === f.id ? { ...item, isActive: nextActive } : item
        )
      );
      sukses(
        `FAQ "${f.question.slice(0, 20)}..." diubah ke ${
          nextActive ? "Aktif" : "Nonaktif"
        }`
      );
    } catch {
      bahaya("Gagal mengubah status FAQ.");
    }
  };

  const handleDeleteFaq = async () => {
    if (!deleteFaqTarget) return;
    try {
      await deleteFaqService(deleteFaqTarget.id);
      setFaqs((prev) => prev.filter((f) => f.id !== deleteFaqTarget.id));
      sukses("FAQ berhasil dihapus.");
      setDeleteFaqTarget(null);
    } catch {
      bahaya("Gagal menghapus FAQ.");
    }
  };

  if (isLoading || !autoReply) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/3" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const samplePreviewText = autoReply.message
    .replace(/\{jam_buka_kembali\}/g, "besok pukul 09.00 WIB")
    .replace(/\{alasan\}/g, "Luar Jam Operasional");

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Asisten &amp; WhatsApp</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            Pesan otomatis
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            Pantau riwayat percakapan nyata, tindak lanjuti keluhan yang dieskalasi ke pemilik, serta atur template auto-reply.
          </p>
        </div>
      </section>

      {/* Escalation Alert */}
      {escalatedOpenCount > 0 && (
        <div className="p-4 rounded-[16px] bg-[#FDECEB] border border-[#E7B9B2] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-[#A30D15]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <span className="font-bold">
                {escalatedOpenCount} keluhan pelanggan memerlukan tindak lanjut pemilik.
              </span>{" "}
              Tinjau pesan dan tandai selesai setelah ditangani.
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab("logs");
              setStatusFilter("escalated");
              setIntentFilter("all");
            }}
            className="admin-pill-gradient min-h-[44px] px-4 py-2 rounded-[11px] text-white text-xs font-semibold shrink-0 transition-opacity hover:opacity-95"
          >
            Lihat Eskalasi Aktif
          </button>
        </div>
      )}

      <div className="flex w-full gap-1.5 overflow-x-auto border-b border-[#DED8D1] bg-transparent pb-0">
        {([
          { id: "logs", label: `Log percakapan (${totalLogCount})`, icon: Clock },
          { id: "autoreply", label: "Saat warung tutup", icon: MessageSquare },
          { id: "faq", label: "Jawaban umum", icon: HelpCircle },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex min-h-11 shrink-0 items-center gap-2 rounded-t-[11px] px-4 text-xs font-semibold transition-all ${
                isActive
                  ? "border-b-2 border-[#C8101A] bg-white text-[#A30D15] shadow-[0_-2px_10px_rgba(46,31,21,0.03)]"
                  : "text-[#635552] hover:bg-white/60 hover:text-[#1F1514]"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Real ChatLog */}
      {activeTab === "logs" && (
        <div className="space-y-4">
          {/* Rasio Sentimen Chat */}
          <div className="rounded-[16px] border border-[#DED8D1] bg-white p-4 shadow-[0_4px_14px_rgba(46,31,21,0.03)]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wide text-[#51463E]">
                  Rasio Sentimen Chat Masuk
                </h2>
                <p className="text-[11px] text-[#71645B]">
                  {sentimentSummary.totalAnalyzed > 0
                    ? `${sentimentSummary.totalAnalyzed} percakapan teranalisis (Web & WhatsApp)`
                    : "Belum ada percakapan yang memiliki label sentimen."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E4F2E5] px-2.5 py-1 text-[#276B2B]">
                  Positif: {sentimentSummary.positifPct}% ({sentimentSummary.positifCount})
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBE4E1] px-2.5 py-1 text-[#B42318]">
                  Negatif: {sentimentSummary.negatifPct}% ({sentimentSummary.negatifCount})
                </span>
              </div>
            </div>
            {sentimentSummary.totalAnalyzed > 0 && (
              <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-[#F2ECE6]">
                <div
                  className="h-full bg-[#276B2B] transition-all"
                  style={{ width: `${sentimentSummary.positifPct}%` }}
                />
                <div
                  className="h-full bg-[#B42318] transition-all"
                  style={{ width: `${sentimentSummary.negatifPct}%` }}
                />
              </div>
            )}
          </div>

          {/* Filter Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 rounded-[16px] border border-[#DED8D1] bg-white p-3.5 shadow-[0_4px_14px_rgba(46,31,21,0.03)]">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-[12px] border border-[#E5DFD8] bg-[#FAF7F5] p-1">
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "escalated", label: `Perlu Tindakan (${escalatedOpenCount})` },
                  { id: "unresolved", label: "Belum Selesai" },
                  { id: "resolved", label: "Selesai" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-9 px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-all ${
                    statusFilter === item.id
                      ? "admin-pill-gradient text-white shadow-xs"
                      : "text-[#51463E] hover:bg-white/80 hover:text-[#1F1514]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="intent-filter" className="text-xs font-semibold text-[#635552]">
                Intent:
              </label>
              <select
                id="intent-filter"
                value={intentFilter}
                onChange={(e) => setIntentFilter(e.target.value as IntentFilter)}
                className="min-h-[40px] rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-xs font-semibold text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
              >
                <option value="all">Semua Intent</option>
                <option value="keluhan">Keluhan</option>
                <option value="operasional">Operasional</option>
                <option value="tanya_produk">Tanya Produk</option>
                <option value="pemesanan">Pemesanan</option>
                <option value="oot">Di Luar Topik</option>
              </select>

              <label htmlFor="sentiment-filter" className="text-xs font-semibold text-[#635552]">
                Sentimen:
              </label>
              <select
                id="sentiment-filter"
                value={sentimentFilter}
                onChange={(e) => setSentimentFilter(e.target.value as SentimentFilter)}
                className="min-h-[40px] rounded-[10px] border border-[#CFC7BF] bg-white px-3 text-xs font-semibold text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
              >
                <option value="all">Semua Sentimen</option>
                <option value="positif">Positif</option>
                <option value="negatif">Negatif</option>
              </select>

              <button
                type="button"
                onClick={() => void fetchRealLogs(statusFilter, intentFilter, sentimentFilter)}
                disabled={logsLoading}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#3B2416]/15 bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#3B2416] disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${logsLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Muat Ulang</span>
              </button>
            </div>
          </div>

          {/* Loading / Error / Empty / Data */}
          {logsLoading ? (
            <div className="p-6 rounded-2xl border border-[#3B2416]/10 bg-white space-y-3">
              <p className="text-xs font-semibold text-[#6B5240]">
                Memuat riwayat percakapan dari database...
              </p>
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
            </div>
          ) : logsError ? (
            <div className="p-6 rounded-2xl border border-[#B42318]/30 bg-[#FBE4E1] text-xs text-[#8D0D00] space-y-3">
              <p className="font-bold">{logsError}</p>
              <button
                type="button"
                onClick={() => void fetchRealLogs(statusFilter, intentFilter, sentimentFilter)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#8D0D00] text-white font-semibold"
              >
                Coba Muat Ulang
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className="rounded-[20px] border border-[#DED8D1] bg-white px-6 py-14 text-center shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A] ring-8 ring-[#FDECEB]/45">
                <MessageSquare className="h-7 w-7" aria-hidden="true" />
              </div>
              <p className="text-base font-semibold tracking-[-0.02em] text-[#1F1514]">
                Belum ada log percakapan yang cocok dengan filter ini
              </p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-[#635552]">
                Percakapan baru akan tercatat otomatis saat pelanggan mengirim pesan melalui widget chat di beranda atau webhook WhatsApp.
              </p>
              {(statusFilter !== "all" || intentFilter !== "all" || sentimentFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setIntentFilter("all");
                    setSentimentFilter("all");
                  }}
                  className="mt-5 inline-flex min-h-11 items-center rounded-[11px] border border-[#D4CBC2] bg-white px-5 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:text-[#A30D15]"
                >
                  Tampilkan Semua Log
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[18px] border border-[#DED8D1] bg-white shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#F5F2EE] border-b border-[#DED8D1] text-[11px] font-semibold text-[#51463E]">
                      <th className="py-3.5 px-4 whitespace-nowrap">Waktu</th>
                      <th className="py-3.5 px-4 whitespace-nowrap">Pengirim</th>
                      <th className="py-3.5 px-4">Pesan Pelanggan</th>
                      <th className="py-3.5 px-4 whitespace-nowrap">Intent</th>
                      <th className="py-3.5 px-4 whitespace-nowrap">Sentimen</th>
                      <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3.5 px-4 text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE7E1]">
                  {logs.map((log) => {
                    const intentInfo = INTENT_LABELS[log.detectedIntent] || {
                      label: log.detectedIntent,
                      style: "bg-stone-100 text-stone-700",
                    };
                    const sentimentInfo = getSentimentBadgeProps(log.sentiment, log.sentimentConfidence);
                    const needsAction = log.escalateToOwner && !log.isResolved;

                    return (
                      <tr
                        key={log.id}
                        className="hover:bg-[#FAF8F5] transition text-xs"
                      >
                        <td className="py-3 px-4 whitespace-nowrap text-[#6B5240]">
                          {new Date(log.createdAt).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-[#3B2416]">
                            {log.senderId}
                          </div>
                          <div className="text-[11px] uppercase text-[#6B5240]">
                            {log.platform}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <div className="font-medium text-[#3B2416] truncate">
                            {log.userMessage}
                          </div>
                          {log.normalizedMessage &&
                            log.normalizedMessage !== log.userMessage && (
                              <div className="text-[11px] text-[#6B5240] truncate">
                                Normalisasi: {log.normalizedMessage}
                              </div>
                            )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold ${intentInfo.style}`}
                          >
                            {intentInfo.label} ({Math.round(log.confidence * 100)}%)
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold ${sentimentInfo.style}`}
                          >
                            {sentimentInfo.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {needsAction ? (
                            <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#FBE4E1] text-[#B42318]">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              Perlu Tindakan
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#E4F2E5] text-[#276B2B]">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              Selesai
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setSelectedLog(log)}
                            className="min-h-10 px-3 rounded-[10px] border border-[#D4CBC2] text-xs font-semibold text-[#1F1514] hover:border-[#C8101A] hover:bg-[#FAF7F5]"
                          >
                            Detail
                          </button>
                          {needsAction && (
                            <button
                              type="button"
                              onClick={() => void handleMarkResolved(log.id)}
                              disabled={resolvingId === log.id}
                              className="admin-pill-gradient min-h-10 px-3 rounded-[10px] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              {resolvingId === log.id ? "Menyimpan..." : "Tandai Selesai"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[#3B2416]/10">
                {logs.map((log) => {
                  const intentInfo = INTENT_LABELS[log.detectedIntent] || {
                    label: log.detectedIntent,
                    style: "bg-stone-100 text-stone-700",
                  };
                  const sentimentInfo = getSentimentBadgeProps(log.sentiment, log.sentimentConfidence);
                  const needsAction = log.escalateToOwner && !log.isResolved;

                  return (
                    <div key={log.id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-mono font-bold text-[#3B2416]">
                          {log.senderId} ({log.platform})
                        </span>
                        <span className="text-[11px] text-[#6B5240]">
                          {new Date(log.createdAt).toLocaleDateString("id-ID", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <div className="font-medium text-[#3B2416]">
                        {log.userMessage}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${intentInfo.style}`}
                        >
                          {intentInfo.label} ({Math.round(log.confidence * 100)}%)
                        </span>
                        <span
                          className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${sentimentInfo.style}`}
                        >
                          {sentimentInfo.label}
                        </span>
                        {needsAction ? (
                          <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#FBE4E1] text-[#B42318]">
                            Perlu Tindakan
                          </span>
                        ) : (
                          <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#E4F2E5] text-[#276B2B]">
                            Selesai
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#3B2416]/15 font-semibold text-[#3B2416]"
                        >
                          Lihat Detail
                        </button>
                        {needsAction && (
                          <button
                            type="button"
                            onClick={() => void handleMarkResolved(log.id)}
                            disabled={resolvingId === log.id}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#8D0D00] text-white font-semibold disabled:opacity-50"
                          >
                            {resolvingId === log.id ? "Menyimpan..." : "Tandai Selesai"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 1: Auto Reply */}
      {activeTab === "autoreply" && (
        <div className="grid max-w-6xl overflow-hidden rounded-2xl border border-[#D8D1C9] bg-white lg:grid-cols-[1.15fr_1fr]">
          <form className="min-w-0 space-y-5 p-5 sm:p-7" onSubmit={(event) => { event.preventDefault(); void handleSaveAutoReply(); }}>
            <h2 className="text-xl font-semibold tracking-tight">Balasan saat tutup</h2>
            <TextareaField id="closed-message" label="Pesan untuk pelanggan" rows={5} required
              value={autoReply.message}
              onChange={(event) => setAutoReply({ ...autoReply, message: event.target.value })}
            />
            <div>
              <span className="text-[11px] font-semibold text-[#6B5240] block mb-1.5">
                Sisipkan informasi
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleInsertVariable("{jam_buka_kembali}")}
                  className="min-h-10 rounded-[9px] border border-[#D8D1C9] bg-[#FAF7F5] px-3 text-xs font-semibold text-[#A30D15] hover:bg-[#FDECEB]"
                >
                  + Waktu buka kembali
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertVariable("{alasan}")}
                  className="min-h-10 rounded-[9px] border border-[#D8D1C9] bg-[#FAF7F5] px-3 text-xs font-semibold text-[#A30D15] hover:bg-[#FDECEB]"
                >
                  + Alasan tutup
                </button>
              </div>
            </div>

            <InputField
              id="cooldown"
              required
              label="Jeda balasan per nomor (menit)"
              type="number"
              min={1}
              value={autoReply.cooldownMinutes}
              onChange={(e) =>
                setAutoReply({ ...autoReply, cooldownMinutes: Number(e.target.value) })
              }
              helperText="Waktu tunggu sebelum nomor yang sama mendapat balasan lagi."
            />

            <button
              type="submit"
              disabled={isSavingAutoReply || !autoReply.message.trim()}
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-2 self-start rounded-[11px] px-5 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingAutoReply ? "Menyimpan..." : "Simpan pesan"}</span>
            </button>
          </form>
          <aside className="min-w-0 border-t border-[#DDD7D0] bg-[#FAF7F5] p-5 sm:p-7 lg:border-l lg:border-t-0">
            <h2 className="mb-4 text-lg font-semibold">Pratinjau WhatsApp</h2>
            <WhatsAppPreview message={samplePreviewText || "Balasan akan muncul di sini."} />
          </aside>
        </div>
      )}

      {/* Tab 2: FAQ */}
      {activeTab === "faq" && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <p className="text-xs text-[#635552]">
              Jawaban yang dipakai ketika pesan pelanggan cocok dengan pertanyaan berikut.
            </p>
            <button
              type="button"
              onClick={openCreateFaq}
              className="admin-pill-gradient inline-flex min-h-11 items-center gap-1.5 px-4 rounded-[11px] text-white text-xs font-semibold transition-opacity hover:opacity-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah jawaban</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {faqs.map((f) => (
              <div
                key={f.id}
                className="flex flex-col justify-between gap-3 rounded-[14px] border border-[#DED8D1] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-bold text-xs sm:text-sm text-[#3B2416] leading-snug">
                      {f.question}
                    </h4>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        f.isActive ? "bg-[#E4F2E5] text-[#276B2B]" : "bg-[#FBE4E1] text-[#B42318]"
                      }`}
                    >
                      {f.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B5240] mt-2 leading-relaxed">{f.answer}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#3B2416]/5">
                  <button
                    type="button"
                    onClick={() => handleToggleFaqActive(f)}
                    className="text-xs font-semibold text-[#8A5A00] hover:underline"
                  >
                    {f.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditFaq(f)}
                      className="p-1.5 rounded-lg text-[#6B5240] hover:text-[#3B2416] hover:bg-[#FAF8F5]"
                      title="Ubah FAQ"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteFaqTarget(f)}
                      className="p-1.5 rounded-lg text-[#B42318] hover:bg-[#FBE4E1]"
                      title="Hapus FAQ"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Tambah/Ubah FAQ */}
      <Modal
        isOpen={isFaqModalOpen}
        onClose={() => setIsFaqModalOpen(false)}
        title={editingFaq ? "Ubah Tanya-Jawab (FAQ)" : "Tambah FAQ Baru"}
      >
        <form onSubmit={handleSaveFaq} className="space-y-4">
          <InputField
            label="Pertanyaan Pelanggan"
            required
            value={faqQuestion}
            onChange={(e) => setFaqQuestion(e.target.value)}
            placeholder="mis. Apakah Mie Ayam halal?"
          />
          <TextareaField
            label="Jawaban Resmi Chatbot"
            required
            rows={4}
            value={faqAnswer}
            onChange={(e) => setFaqAnswer(e.target.value)}
            placeholder="Jawaban ramah dan jelas..."
          />
          <div className="pt-3 border-t border-[#3B2416]/10 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsFaqModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#3B2416]/20 text-xs font-semibold text-[#3B2416]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="admin-pill-gradient min-h-[44px] px-5 py-2 rounded-[11px] text-white text-xs font-semibold transition-opacity hover:opacity-95"
            >
              Simpan FAQ
            </button>
          </div>
        </form>
      </Modal>

      {/* Dialog Hapus FAQ */}
      <ConfirmDialog
        isOpen={!!deleteFaqTarget}
        onClose={() => setDeleteFaqTarget(null)}
        onConfirm={handleDeleteFaq}
        title="Hapus FAQ?"
        message={`Apakah Anda yakin ingin menghapus FAQ "${deleteFaqTarget?.question}"?`}
        confirmText="Hapus FAQ"
        isDanger={true}
      />

      {/* Drawer Detail Log Percakapan */}
      <Drawer
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Detail Percakapan"
        maxWidth="max-w-lg"
      >
        {selectedLog && (() => {
          const intentInfo = INTENT_LABELS[selectedLog.detectedIntent] || {
            label: selectedLog.detectedIntent,
            style: "bg-stone-100 text-stone-700",
          };
          const sentimentInfo = getSentimentBadgeProps(
            selectedLog.sentiment,
            selectedLog.sentimentConfidence
          );
          const needsAction = selectedLog.escalateToOwner && !selectedLog.isResolved;
          const waReplyUrl = getSafeWhatsAppUrl(selectedLog.platform, selectedLog.senderId);
          const hasDifferentNormalized =
            Boolean(selectedLog.normalizedMessage) &&
            selectedLog.normalizedMessage !== selectedLog.userMessage;

          return (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#3B2416]/10 bg-[#FAF8F5] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#6B5240]">
                      Pengirim
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#3B2416] break-all">
                        {selectedLog.senderId}
                      </span>
                      <span className="rounded-full bg-white border border-[#3B2416]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[#6B5240]">
                        {selectedLog.platform}
                      </span>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#6B5240]">
                      Waktu
                    </span>
                    <span className="mt-0.5 block font-medium text-[#3B2416]">
                      {new Date(selectedLog.createdAt).toLocaleString("id-ID", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#3B2416]/10">
                  <span
                    className={`inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold ${intentInfo.style}`}
                  >
                    {intentInfo.label} ({Math.round(selectedLog.confidence * 100)}%)
                  </span>
                  <span
                    className={`inline-block text-[11px] px-2.5 py-0.5 rounded-full font-bold ${sentimentInfo.style}`}
                  >
                    {sentimentInfo.label}
                  </span>
                  {needsAction ? (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#FBE4E1] text-[#B42318]">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      Perlu Tindakan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#E4F2E5] text-[#276B2B]">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      Selesai
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#6B5240]">
                  Pesan Pelanggan
                </h4>
                <div className="rounded-2xl border border-[#3B2416]/10 bg-white p-4 text-sm leading-relaxed text-[#251C17] whitespace-pre-wrap break-words">
                  {selectedLog.userMessage}
                </div>
              </div>

              {hasDifferentNormalized && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#6B5240]">
                    Pesan Hasil Normalisasi
                  </h4>
                  <div className="rounded-2xl border border-[#3B2416]/10 bg-[#FAF8F5] p-3.5 text-xs leading-relaxed text-[#6B5240] whitespace-pre-wrap break-words">
                    {selectedLog.normalizedMessage}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#6B5240]">
                  Balasan Chatbot
                </h4>
                <div className="rounded-2xl border border-[#3B2416]/10 bg-[#FAF8F5] p-4 text-sm leading-relaxed text-[#251C17] whitespace-pre-wrap break-words">
                  {selectedLog.botReply}
                </div>
              </div>

              <div className="pt-4 border-t border-[#3B2416]/10 flex flex-wrap items-center justify-end gap-2">
                {waReplyUrl && (
                  <a
                    href={waReplyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#276B2B]/30 bg-[#E4F2E5] px-4 py-2 text-xs font-semibold text-[#276B2B] hover:bg-[#d5ebd7] transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Balas via WhatsApp</span>
                  </a>
                )}
                {needsAction && (
                  <button
                    type="button"
                    onClick={() => void handleMarkResolved(selectedLog.id)}
                    disabled={resolvingId === selectedLog.id}
                    className="admin-pill-gradient min-h-[44px] inline-flex items-center gap-1.5 rounded-[11px] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{resolvingId === selectedLog.id ? "Menyimpan..." : "Tandai Selesai"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="min-h-[44px] rounded-xl border border-[#3B2416]/20 px-4 py-2 text-xs font-semibold text-[#3B2416] hover:bg-[#FAF8F5] transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
}
