"use client";

import React, { useState, useEffect } from "react";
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
import { ConfirmDialog } from "@/components/admin/ui/ConfirmDialog";
import { useToast } from "@/components/admin/ui/Toast";
import { Skeleton } from "@/components/admin/ui/Skeleton";
import {
  MessageSquare,
  HelpCircle,
  Plus,
  Edit,
  Trash2,
  Save,
  Info,
} from "lucide-react";

export default function AdminChatbotPage() {
  const { sukses, bahaya } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"autoreply" | "faq">("autoreply");

  // State Auto-Reply
  const [autoReply, setAutoReply] = useState<AutoReplyTemplate | null>(null);
  const [isSavingAutoReply, setIsSavingAutoReply] = useState(false);

  // State FAQ
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [isFaqModalOpen, setIsFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<Faq | null>(null);
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [deleteFaqTarget, setDeleteFaqTarget] = useState<Faq | null>(null);

  useEffect(() => {
    async function load() {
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
    load();
  }, []);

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
      setFaqs((prev) => prev.map((item) => (item.id === f.id ? { ...item, isActive: nextActive } : item)));
      sukses(`FAQ "${f.question.slice(0, 20)}..." diubah ke ${nextActive ? "Aktif" : "Nonaktif"}`);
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
      <PageHeader
        title="Pesan otomatis"
        description="Siapkan balasan WhatsApp untuk pelanggan warung."
      />

      <p className="flex items-center gap-2 text-sm text-[#64584F]"><Info size={16} aria-hidden="true" /> Mode demo. Pesan tidak dikirim ke pelanggan.</p>
      <div className="flex w-full gap-1 overflow-x-auto rounded-[12px] border border-[#DED8D1] bg-white p-1 sm:w-fit">
        {([
          { id: "autoreply", label: "Saat warung tutup", icon: MessageSquare },
          { id: "faq", label: "Jawaban umum", icon: HelpCircle },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-10 shrink-0 items-center gap-2 rounded-[9px] px-4 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? "bg-[#251C17] text-white"
                  : "text-[#71645B] hover:bg-[#F5F2EE] hover:text-[#251C17]"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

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
                  className="min-h-11 rounded-[8px] border border-[#D8D1C9] bg-[#F7F4F0] px-2.5 text-xs font-semibold text-[#8D0D00] hover:bg-[#F8E8E4]"
                >
                  + Waktu buka kembali
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertVariable("{alasan}")}
                  className="min-h-11 rounded-[8px] border border-[#D8D1C9] bg-[#F7F4F0] px-2.5 text-xs font-semibold text-[#8D0D00] hover:bg-[#F8E8E4]"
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
              className="inline-flex min-h-11 items-center gap-2 self-start rounded-[11px] bg-[#8D0D00] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#6B0A00] disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingAutoReply ? "Menyimpan..." : "Simpan pesan"}</span>
            </button>
          </form>
          <aside className="min-w-0 border-t border-[#DDD7D0] bg-[#F6F3EE] p-5 sm:p-7 lg:border-l lg:border-t-0">
            <h2 className="mb-4 text-lg font-semibold">Pratinjau WhatsApp</h2>
            <WhatsAppPreview message={samplePreviewText || "Balasan akan muncul di sini."} />
          </aside>
        </div>
      )}

      {/* Tab 2: FAQ */}
      {activeTab === "faq" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-[#6B5240]">
              Jawaban yang dipakai ketika pesan pelanggan cocok dengan pertanyaan berikut.
            </p>
            <button
              type="button"
              onClick={openCreateFaq}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8D0D00] hover:bg-[#6B0A00] text-white text-xs font-semibold transition"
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
              className="px-4 py-2 rounded-xl border border-[#3B2416]/20 text-xs font-semibold text-[#3B2416]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#8D0D00] hover:bg-[#6B0A00] text-white text-xs font-semibold transition"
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
    </div>
  );
}

