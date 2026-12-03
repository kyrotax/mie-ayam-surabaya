"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  RotateCcw,
  Send,
  UtensilsCrossed,
} from "lucide-react";
import { useCart } from "@/lib/public/CartContext";
import { useLiveData } from "@/lib/public/LiveDataContext";

interface ChatMessage {
  id: string;
  role: "user" | "bot";
  text: string;
  intent?: string;
  escalated?: boolean;
  timestamp: string;
}

interface ReplyShortcut {
  kind: "catalog" | "maps";
  label: string;
  href: string;
  internalPath?: string;
}

function parseBotMessage(rawText: string): {
  cleanText: string;
  shortcuts: ReplyShortcut[];
} {
  const shortcuts: ReplyShortcut[] = [];
  const lines = rawText.split("\n");
  const keptLines: string[] = [];

  for (const line of lines) {
    const catalogMatch = line.match(/^\s*Katalog menu:\s*(https?:\/\/\S+)\s*$/i);
    if (catalogMatch) {
      const href = catalogMatch[1];
      let internalPath: string | undefined;
      try {
        const parsed = new URL(href);
        if (
          parsed.pathname === "/menu" ||
          parsed.hash === "#menu" ||
          parsed.hostname.includes("mie-ayam-surabaya")
        ) {
          internalPath = "/#menu";
        }
      } catch {
        // Keep external href
      }
      shortcuts.push({
        kind: "catalog",
        label: "Buka Katalog Menu",
        href,
        internalPath,
      });
      continue;
    }

    const mapsMatch = line.match(/^\s*Google Maps:\s*(https?:\/\/\S+)\s*$/i);
    if (mapsMatch) {
      shortcuts.push({
        kind: "maps",
        label: "Buka Google Maps",
        href: mapsMatch[1],
      });
      continue;
    }

    keptLines.push(line);
  }

  return {
    cleanText: keptLines.join("\n").trim(),
    shortcuts,
  };
}

function renderTextWithLinks(text: string, isUser: boolean) {
  const tokenRegex = /(https?:\/\/[^\s]+|wa\.me\/\d+)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^(https?:\/\/|wa\.me\/)/.test(part)) {
      const cleaned = part.replace(/[.,;!?)]+$/, "");
      const trailing = part.slice(cleaned.length);
      const href = cleaned.startsWith("http") ? cleaned : `https://${cleaned}`;
      return (
        <React.Fragment key={idx}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={`underline underline-offset-2 break-all ${
              isUser
                ? "text-white hover:text-[#FFF3D6]"
                : "font-medium text-[#A30D15] hover:text-[#C8101A]"
            }`}
          >
            {cleaned}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const QUICK_PROMPTS = [
  { label: "Jam buka", prompt: "Buka jam berapa hari ini?", icon: Clock },
  { label: "Menu & harga", prompt: "Menu dan harga mie ayam apa saja?", icon: UtensilsCrossed },
  { label: "Lokasi", prompt: "Alamat warung di mana?", icon: MapPin },
];

export default function ChatWidget() {
  const { totalQty } = useCart();
  const { siteData } = useLiveData();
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

    const baseMessages =
      skipUserAppend &&
      messages.length > 0 &&
      messages[messages.length - 1]?.role === "user" &&
      messages[messages.length - 1].text.trim() === text
        ? messages.slice(0, -1)
        : messages;

    const history = baseMessages
      .slice(-8)
      .map((m) => ({
        role: m.role === "bot" ? ("assistant" as const) : ("user" as const),
        content: m.text.trim().slice(0, 600).trim(),
      }))
      .filter((m) => m.content.length > 0);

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
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          senderId: senderIdRef.current,
          history,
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

  const directWaUrl = `https://wa.me/${siteData.kontak.wa}?text=${encodeURIComponent(
    `Halo ${siteData.brandName}, saya ingin bertanya atau memesan.`
  )}`;

  return (
    <div
      className={`fixed right-4 z-40 flex flex-col items-end transition-[bottom] duration-200 sm:right-5 ${
        totalQty > 0 ? "bottom-[82px]" : "bottom-5"
      }`}
    >
      {isOpen && (
        <section
          id="mie-ayam-chat-dialog"
          role="dialog"
          aria-label="Asisten Mie Ayam Surabaya"
          className="mb-3 flex h-[500px] max-h-[75dvh] w-[calc(100vw-2rem)] max-w-[380px] flex-col overflow-hidden rounded-[26px] border border-[#E6DFDA] bg-gradient-to-b from-[#FAF7F5] via-[#FAF7F5] to-[#FDECEB]/75 shadow-[0_24px_60px_-14px_rgba(31,21,20,0.32)]"
        >
          {/* Minimal Top Header */}
          <header className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Tutup asisten obrolan"
              title="Tutup"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E6DFDA] bg-white text-[#1F1514] shadow-[0_2px_8px_rgba(31,21,20,0.06)] transition-colors hover:border-[#C8101A] hover:text-[#A30D15]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[#E6DFDA] bg-white px-3.5 py-1 shadow-[0_2px_8px_rgba(31,21,20,0.04)]">
              <MessageSquare className="h-3.5 w-3.5 text-[#C8101A]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#1F1514]">Asisten Warung</span>
            </div>

            {messages.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorMessage(null);
                  setLastFailedText(null);
                }}
                aria-label="Mulai ulang percakapan"
                title="Mulai ulang"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E6DFDA] bg-white text-[#635552] shadow-[0_2px_8px_rgba(31,21,20,0.06)] transition-colors hover:border-[#C8101A] hover:text-[#A30D15]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <a
                href={directWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Chat via WhatsApp"
                title="Chat via WhatsApp"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E6DFDA] bg-white text-[#A30D15] shadow-[0_2px_8px_rgba(31,21,20,0.06)] transition-colors hover:border-[#C8101A] hover:bg-[#FDECEB]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
          </header>

          {/* Main Area: Centered Welcome or Message Thread */}
          <div className="flex-1 overflow-y-auto px-4 py-3">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center px-3">
                <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-[#FDECEB] p-2.5 ring-1 ring-[#F2D3D0]">
                  <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 border-[#C8101A] bg-[#5A0A0E] shadow-[0_10px_24px_-8px_rgba(200,16,26,0.45)]">
                    <img
                      src="/images/logo-umkm.jpg"
                      alt="Logo Mie Ayam Surabaya"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
                <h2 className="text-[22px] font-semibold leading-[1.2] tracking-[-0.025em] text-[#1F1514]">
                  Ada yang bisa{" "}
                  <span className="font-medium text-[#635552]">kami bantu hari ini?</span>
                </h2>
                <p className="mt-2 max-w-[26ch] text-xs leading-5 text-[#635552]">
                  Tanyakan menu, harga porsi, jadwal buka, atau lokasi warung.
                </p>
              </div>
            ) : (
              <div className="space-y-3 pb-1">
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const parsed = isUser
                    ? { cleanText: msg.text, shortcuts: [] }
                    : parseBotMessage(msg.text);

                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          isUser
                            ? "rounded-br-sm bg-[#C8101A] text-white shadow-[0_6px_16px_-6px_rgba(200,16,26,0.45)]"
                            : "rounded-bl-sm border border-[#E6DFDA] bg-white text-[#1F1514]"
                        }`}
                      >
                        {parsed.cleanText && (
                          <p className="whitespace-pre-line">
                            {renderTextWithLinks(parsed.cleanText, isUser)}
                          </p>
                        )}
                        {parsed.shortcuts.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {parsed.shortcuts.map((shortcut) => {
                              const Icon =
                                shortcut.kind === "catalog" ? UtensilsCrossed : MapPin;
                              if (shortcut.internalPath) {
                                return (
                                  <Link
                                    key={`${shortcut.kind}-${shortcut.href}`}
                                    href={shortcut.internalPath}
                                    onClick={() => setIsOpen(false)}
                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#F2D3D0] bg-[#FDECEB] px-3.5 py-1.5 text-xs font-semibold text-[#A30D15] transition-colors hover:bg-[#C8101A] hover:text-white"
                                  >
                                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>{shortcut.label}</span>
                                    <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  </Link>
                                );
                              }
                              return (
                                <a
                                  key={`${shortcut.kind}-${shortcut.href}`}
                                  href={shortcut.href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#E6DFDA] bg-[#FAF7F5] px-3.5 py-1.5 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:bg-[#FDECEB] hover:text-[#A30D15]"
                                >
                                  <Icon className="h-3.5 w-3.5 shrink-0 text-[#C8101A]" aria-hidden="true" />
                                  <span>{shortcut.label}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                              );
                            })}
                          </div>
                        )}
                        {msg.escalated && (
                          <div className="mt-2 rounded-lg border border-[#F2D3D0] bg-[#FDECEB] px-2.5 py-1.5 text-xs font-semibold text-[#A30D15]">
                            Keluhan diteruskan ke pemilik warung.
                          </div>
                        )}
                        <div
                          className={`mt-1 text-right text-[10px] ${
                            isUser ? "text-[#FDECEB]" : "text-[#635552]"
                          }`}
                        >
                          {msg.timestamp}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {isLoading && (
                  <div className="flex justify-start" aria-live="polite">
                    <div className="rounded-2xl rounded-bl-sm border border-[#E6DFDA] bg-white px-3.5 py-2.5 text-xs font-medium text-[#635552]">
                      Asisten sedang menyiapkan jawaban...
                    </div>
                  </div>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="space-y-2 rounded-2xl border border-[#F2D3D0] bg-[#FDECEB] p-3 text-xs text-[#A30D15]"
                  >
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{errorMessage}</span>
                    </div>
                    {lastFailedText && (
                      <button
                        type="button"
                        onClick={() => void sendMessage(lastFailedText, true)}
                        className="inline-flex min-h-[40px] items-center rounded-xl bg-[#C8101A] px-3 py-1.5 font-semibold text-white transition-colors hover:bg-[#A30D15]"
                      >
                        Coba lagi
                      </button>
                    )}
                  </div>
                )}

                <div ref={listEndRef} />
              </div>
            )}
          </div>

          {/* Bottom Dock: Quick Prompt Chips + Elevated Composer */}
          <div className="space-y-2.5 px-3.5 pb-3.5 pt-1">
            <div
              className="flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Pertanyaan cepat"
            >
              {QUICK_PROMPTS.map(({ label, prompt, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  disabled={isLoading}
                  onClick={() => void sendMessage(prompt)}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#E6DFDA] bg-white px-3 text-xs font-medium text-[#1F1514] shadow-[0_2px_8px_rgba(31,21,20,0.04)] transition-colors hover:border-[#C8101A] hover:text-[#A30D15] disabled:opacity-50"
                >
                  <Icon className="h-3.5 w-3.5 text-[#C8101A]" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <form
              onSubmit={handleSubmit}
              className="rounded-[20px] border border-[#E6DFDA] bg-white p-2.5 shadow-[0_8px_24px_-8px_rgba(31,21,20,0.12)] focus-within:border-[#C8101A] focus-within:ring-2 focus-within:ring-[#C8101A]/20"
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
                className="w-full bg-transparent px-1.5 py-1.5 text-sm text-[#1F1514] placeholder:text-[#74675E] focus:outline-none focus-visible:outline-none disabled:opacity-60"
              />

              <div className="mt-1.5 flex items-center justify-between gap-2 pt-1">
                <a
                  href={directWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#ECE6E3] bg-[#FAF7F5] px-3 text-[11px] font-semibold text-[#51463E] transition-colors hover:border-[#C8101A] hover:bg-[#FDECEB] hover:text-[#A30D15]"
                >
                  <span>Chat WhatsApp</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>

                <button
                  type="submit"
                  disabled={isLoading || !inputValue.trim()}
                  aria-label="Kirim pesan"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C8101A] text-white shadow-[0_6px_14px_-4px_rgba(200,16,26,0.5)] transition-all hover:bg-[#A30D15] disabled:bg-[#E5DFD8] disabled:text-[#8A7E75] disabled:shadow-none"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
        </section>
      )}

      {/* Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls="mie-ayam-chat-dialog"
        aria-label={isOpen ? "Tutup asisten obrolan" : "Buka asisten obrolan warung"}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E6DFDA] bg-white px-4 py-2.5 text-sm font-semibold text-[#1F1514] shadow-[0_12px_30px_-8px_rgba(31,21,20,0.3)] transition-colors hover:border-[#C8101A] hover:text-[#A30D15]"
      >
        <MessageSquare className="h-4 w-4 shrink-0 text-[#C8101A]" strokeWidth={2} aria-hidden="true" />
        <span>{isOpen ? "Tutup chat" : "Tanya warung"}</span>
      </button>
    </div>
  );
}
