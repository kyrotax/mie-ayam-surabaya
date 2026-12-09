"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import { useToast } from "@/components/admin/ui/Toast";
import {
  RefreshCw,
  Send,
  SmilePlus,
  ThumbsDown,
  ThumbsUp,
  Star,
  MessageSquare,
} from "lucide-react";

type SentimentLabel = "positif" | "negatif";

interface SentimentItem {
  id: string;
  author: string;
  rating: number | null;
  text: string;
  sourceType: "review" | "chat";
  platform: string;
  detectedIntent?: string;
  createdAt?: string;
  sentiment: SentimentLabel;
  confidence: number;
  normalizedText: string;
  scores: Record<string, number>;
}

interface SentimentSummary {
  total: number;
  positifCount: number;
  negatifCount: number;
  positifPct: number;
  negatifPct: number;
  reviewCount: number;
  chatCount: number;
}

interface TestResult {
  sentiment: SentimentLabel;
  confidence: number;
  normalized_text: string;
  scores: Record<string, number>;
  source: "ml" | "fallback";
}

const QUICK_SAMPLES = [
  "Mienya kenyal, kuah kaldunya gurih harum pol, pelayanan ramah dan cepat!",
  "Kuahnya dingin dan keasinan banget, nunggu pesanan suwe pol sampai sejam.",
  "Pangsit gorengnya renyah, porsine akeh regane murah cocok buat keluarga.",
];

export default function AdminSentimentPage() {
  const { bahaya } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SentimentSummary | null>(null);
  const [modelSource, setModelSource] = useState<"ml" | "fallback">("ml");
  const [items, setItems] = useState<SentimentItem[]>([]);

  const [activeTab, setActiveTab] = useState<"review" | "chat">("review");
  const [sentimentFilter, setSentimentFilter] = useState<"all" | SentimentLabel>("all");

  const [testText, setTestText] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/sentiment", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Gagal memuat analisis sentimen.");
      }
      setSummary(data.summary ?? null);
      setModelSource(data.modelSource === "fallback" ? "fallback" : "ml");
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat analisis sentimen.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAnalyzeCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = testText.trim();
    if (!trimmed) return;
    setTesting(true);
    try {
      const res = await fetch("/api/admin/sentiment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Gagal menganalisis teks.");
      }
      setTestResult(data as TestResult);
    } catch (err) {
      bahaya(err instanceof Error ? err.message : "Gagal menganalisis sentimen.");
    } finally {
      setTesting(false);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (item.sourceType !== activeTab) return false;
      if (sentimentFilter !== "all" && item.sentiment !== sentimentFilter) return false;
      return true;
    });
  }, [items, activeTab, sentimentFilter]);

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="Sentimen ulasan"
        description="Klasifikasi sentimen 2 kelas (Positif & Negatif) untuk ulasan pelanggan dan pesan chat masuk menggunakan model TF-IDF + Classifier."
        action={
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-[#E1D9D1] bg-white px-3.5 text-[13px] font-medium text-[#251C17] transition-colors hover:bg-[#FAF7F5] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Muat ulang
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#F2D3D0] bg-[#FDECEB] px-4 py-3 text-sm text-[#B42318]">
          {error}
        </div>
      )}

      {/* Ringkasan Metrik */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {loading || !summary ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))
        ) : (
          <>
            <div className="rounded-2xl border border-[#E8E1DA] bg-white p-4">
              <div className="text-xs font-medium text-[#71645B]">Total dianalisis</div>
              <div className="mt-1 text-2xl font-semibold text-[#251C17]">{summary.total}</div>
              <div className="mt-1 text-xs text-[#71645B]">
                {summary.reviewCount} ulasan · {summary.chatCount} chat
              </div>
            </div>

            <div className="rounded-2xl border border-[#CBE4CD] bg-[#F3FAF3] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#276B2B]">
                <span>Sentimen positif</span>
                <ThumbsUp className="h-4 w-4" />
              </div>
              <div className="mt-1 text-2xl font-semibold text-[#276B2B]">
                {summary.positifPct}%
              </div>
              <div className="mt-1 text-xs text-[#276B2B]/80">
                {summary.positifCount} dari {summary.total} teks
              </div>
            </div>

            <div className="rounded-2xl border border-[#F2D3D0] bg-[#FEF3F2] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#B42318]">
                <span>Sentimen negatif</span>
                <ThumbsDown className="h-4 w-4" />
              </div>
              <div className="mt-1 text-2xl font-semibold text-[#B42318]">
                {summary.negatifPct}%
              </div>
              <div className="mt-1 text-xs text-[#B42318]/80">
                {summary.negatifCount} dari {summary.total} teks
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8E1DA] bg-white p-4">
              <div className="text-xs font-medium text-[#71645B]">Status model</div>
              <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-[#FAF7F5] px-2.5 py-1 text-xs font-semibold text-[#251C17]">
                <SmilePlus className="h-3.5 w-3.5 text-[#C8101A]" />
                {modelSource === "ml" ? "FastAPI ML Aktif" : "Fallback Lokal"}
              </div>
              <div className="mt-1.5 text-xs text-[#71645B]">
                Endpoint `/api/v1/ai/sentiment`
              </div>
            </div>
          </>
        )}
      </div>

      {/* Panel Uji Coba Interaktif */}
      <div className="rounded-2xl border border-[#E8E1DA] bg-white p-5">
        <h2 className="text-base font-semibold text-[#251C17]">Uji coba klasifikasi sentimen</h2>
        <p className="mt-1 text-xs text-[#71645B]">
          Masukkan contoh ulasan atau pesan pelanggan (mendukung bahasa santai & dialek Suroboyoan) untuk menguji model secara langsung.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_SAMPLES.map((sample, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setTestText(sample)}
              className="rounded-full border border-[#E8E1DA] bg-[#FAF7F5] px-3 py-1 text-xs text-[#51463E] transition-colors hover:border-[#C8101A] hover:text-[#A30D15]"
            >
              Contoh {i + 1}
            </button>
          ))}
        </div>

        <form onSubmit={handleAnalyzeCustom} className="mt-3 space-y-3">
          <textarea
            rows={3}
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            placeholder="Contoh: Mie ayamnya enak banget kuah kaldunya gurih, atau: Nunggu pesanan suwe pol dan kuah adem..."
            className="w-full rounded-xl border border-[#E1D9D1] bg-[#FFFDFA] p-3 text-sm text-[#251C17] outline-none focus:border-[#C8101A]"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[#71645B]">{testText.trim().length} / 2000 karakter</span>
            <button
              type="submit"
              disabled={testing || !testText.trim()}
              className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[#C8101A] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#A30D15] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {testing ? "Menganalisis..." : "Analisis Sentimen"}
            </button>
          </div>
        </form>

        {testResult && (
          <div className="mt-4 rounded-xl border border-[#E8E1DA] bg-[#FAF7F5] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    testResult.sentiment === "positif"
                      ? "bg-[#E4F2E5] text-[#276B2B]"
                      : "bg-[#FBE4E1] text-[#B42318]"
                  }`}
                >
                  {testResult.sentiment === "positif" ? (
                    <ThumbsUp className="h-3.5 w-3.5" />
                  ) : (
                    <ThumbsDown className="h-3.5 w-3.5" />
                  )}
                  {testResult.sentiment === "positif" ? "Positif" : "Negatif"}
                </span>
                <span className="text-sm font-medium text-[#251C17]">
                  Confidence: {(testResult.confidence * 100).toFixed(1)}%
                </span>
              </div>
              <span className="text-xs text-[#71645B]">
                Sumber: {testResult.source === "ml" ? "FastAPI ML" : "Fallback Lokal"}
              </span>
            </div>
            {testResult.normalized_text && (
              <p className="mt-2 text-xs text-[#71645B]">
                Teks ternormalisasi: <span className="font-mono text-[#251C17]">{testResult.normalized_text}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Daftar Ulasan & Chat yang Dianalisis */}
      <div className="rounded-2xl border border-[#E8E1DA] bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("review")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "review"
                  ? "bg-[#C8101A] text-white"
                  : "bg-[#FAF7F5] text-[#51463E] hover:bg-[#F6EBE8]"
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              Ulasan Pelanggan ({summary?.reviewCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === "chat"
                  ? "bg-[#C8101A] text-white"
                  : "bg-[#FAF7F5] text-[#51463E] hover:bg-[#F6EBE8]"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Pesan Chat Masuk ({summary?.chatCount ?? 0})
            </button>
          </div>

          <div className="flex gap-1.5">
            {(["all", "positif", "negatif"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSentimentFilter(f)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  sentimentFilter === f
                    ? "border-[#C8101A] bg-[#FDECEB] text-[#A30D15]"
                    : "border-[#E8E1DA] bg-white text-[#51463E] hover:bg-[#FAF7F5]"
                }`}
              >
                {f === "all" ? "Semua" : f}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {loading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full rounded-xl" />
            ))
          ) : filteredItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E1D9D1] py-8 text-center text-sm text-[#71645B]">
              Belum ada data untuk filter ini.
            </div>
          ) : (
            filteredItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#ECE6E3] bg-[#FFFDFA] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-[#71645B]">
                    <span className="font-semibold text-[#251C17]">{item.author}</span>
                    <span>·</span>
                    <span>{item.platform}</span>
                    {item.detectedIntent && (
                      <>
                        <span>·</span>
                        <span className="rounded bg-[#FAF7F5] px-1.5 py-0.5 font-mono text-[11px]">
                          {item.detectedIntent}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#71645B]">
                      {(item.confidence * 100).toFixed(1)}%
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        item.sentiment === "positif"
                          ? "bg-[#E4F2E5] text-[#276B2B]"
                          : "bg-[#FBE4E1] text-[#B42318]"
                      }`}
                    >
                      {item.sentiment === "positif" ? "Positif" : "Negatif"}
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-sm text-[#251C17]">{item.text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
