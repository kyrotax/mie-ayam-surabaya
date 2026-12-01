"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, MessageSquare, Send, X } from "lucide-react";

interface ChatMessage {
  id: string;
  role: "user" | "bot";
  text: string;
  intent?: string;
  escalated?: boolean;
  timestamp: string;
}

const QUICK_PROMPTS = [
  "Buka jam berapa hari ini?",
  "Menu dan harga mie ayam apa saja?",
  "Alamat warung di mana?",
];

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const senderIdRef = useRef<string>("web-guest");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const existing = window.sessionStorage.getItem("mas_chat_sender_id");
      if (existing) {
        senderIdRef.current = existing;
      } else {
        const generated = `web-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem("mas_chat_sender_id", generated);
        senderIdRef.current = generated;
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading, errorMessage]);

  const sendMessage = async (rawText: string, skipUserAppend = false) => {
    const text = rawText.trim();
    if (!text || isLoading) return;

    setErrorMessage(null);
    setLastFailedText(null);

    if (!skipUserAppend) {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        text,
        timestamp: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInputValue("");
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/whatsapp/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          senderId: senderIdRef.current,
          platform: "web",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.reply) {
        throw new Error(data.error || "Gagal menghubungi asisten warung.");
      }

      const botMsg: ChatMessage = {
        id: `b-${Date.now()}`,
        role: "bot",
        text: data.reply,
        intent: data.intent,
        escalated: Boolean(data.escalated),
        timestamp: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Terjadi gangguan koneksi. Silakan coba lagi.";
      setErrorMessage(msg);
      setLastFailedText(text);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(inputValue);
  };

  return (
    <div className="fixed bottom-24 right-6 z-40 flex flex-col items-end">
      {isOpen && (
        <section
          id="mie-ayam-chat-dialog"
          role="dialog"
          aria-label="Asisten Mie Ayam Surabaya"
          className="mb-3 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-stone-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
        >
          {/* Header */}
          <div className="bg-[#BA382A] text-white px-4 py-3.5 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold uppercase tracking-wide leading-tight">
                Asisten Mie Ayam Surabaya
              </h2>
              <p className="text-xs text-red-100">
                Info menu, harga, jam buka, dan lokasi
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Tutup jendela obrolan"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-white hover:bg-[#8B1E1E] transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto bg-[#FAF8F5] p-4 space-y-3 min-h-[260px]">
            {messages.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-xl rounded-tl-none bg-white border border-stone-200 p-3.5 text-sm text-[#1C1917] leading-relaxed">
                  Halo, ada yang bisa dibantu seputar menu, harga, atau jadwal buka warung hari ini?
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-stone-600">
                    Pertanyaan cepat:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="min-h-[44px] text-left text-xs font-semibold text-[#8B1E1E] bg-white border border-[#BA382A]/30 hover:border-[#BA382A] hover:bg-[#FDF2F0] rounded-xl px-3 py-2 transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[#BA382A] text-white rounded-tr-none"
                        : "bg-white text-[#1C1917] border border-stone-200 rounded-tl-none"
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.text}</p>
                    {msg.escalated && (
                      <div className="mt-2 rounded-lg bg-[#FDF2F0] border border-[#BA382A]/30 px-2.5 py-1.5 text-xs font-semibold text-[#8B1E1E]">
                        Keluhan diteruskan ke pemilik warung.
                      </div>
                    )}
                    <div
                      className={`mt-1 text-[11px] text-right ${
                        msg.role === "user" ? "text-red-100" : "text-stone-500"
                      }`}
                    >
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              ))
            )}

            {isLoading && (
              <div className="flex justify-start" aria-live="polite">
                <div className="rounded-2xl rounded-tl-none bg-white border border-stone-200 px-3.5 py-2.5 text-xs font-medium text-stone-600">
                  Asisten sedang menyiapkan jawaban...
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-[#BA382A]/40 bg-[#FDF2F0] p-3 text-xs text-[#8B1E1E] space-y-2"
              >
                <div className="flex items-start gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
                {lastFailedText && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedText, true)}
                    className="min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-lg bg-[#BA382A] text-white font-semibold hover:bg-[#8B1E1E] transition-colors"
                  >
                    Coba Lagi
                  </button>
                )}
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-stone-200 bg-white p-2.5 flex items-center gap-2"
          >
            <label htmlFor="chat-widget-input" className="sr-only">
              Tulis pertanyaan Anda
            </label>
            <input
              ref={inputRef}
              id="chat-widget-input"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Tanya menu, harga, atau jam buka..."
              disabled={isLoading}
              maxLength={1000}
              className="flex-1 min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm text-[#1C1917] placeholder:text-stone-500 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isLoading || !inputValue.trim()}
              aria-label="Kirim pesan"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-[#BA382A] hover:bg-[#8B1E1E] text-white transition-colors disabled:opacity-50"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      {/* Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls="mie-ayam-chat-dialog"
        aria-label={isOpen ? "Tutup asisten obrolan" : "Buka asisten obrolan warung"}
        className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#BA382A] hover:bg-[#8B1E1E] text-white px-4 py-3 shadow-xl border-2 border-white/80 transition-colors"
      >
        <MessageSquare className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="text-xs uppercase tracking-wider font-bold">
          {isOpen ? "Tutup Chat" : "Tanya Warung"}
        </span>
      </button>
    </div>
  );
}
