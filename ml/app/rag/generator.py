"""Generator jawaban chatbot berbasis chunk hasil retrieval FAISS (Gemini API + fallback lokal)."""

from __future__ import annotations

import logging
import re
from typing import List, Optional, Tuple

import httpx

from app.classifier.normalize import normalize_text
from app.core.catalog import get_official_menu_specs
from app.core.config import settings
from app.rag.knowledge_loader import format_idr
from app.rag.vector_store import RagSearchHit

logger = logging.getLogger(__name__)

_GREETING_KEYWORDS = (
    "halo", "hai", "pagi", "siang", "sore", "malam", "assalamualaikum",
    "waalaikumsalam", "permisi", "terima kasih", "makasih", "suwun", "nuwun",
    "salam kenal", "noted", "siap", "oke",
)
_OOT_QUESTION_HINT_WORDS = (
    "apa manfaat", "kenapa", "berapa", "siapa", "dimana", "kapan",
    "gimana", "bagaimana", "tolong buatkan", "rekomendasi", "cara",
)


def _compile_word_pattern(words: Tuple[str, ...]) -> re.Pattern[str]:
    escaped = sorted((re.escape(w) for w in words), key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(escaped) + r")\b")


_GREETING_RE = _compile_word_pattern(_GREETING_KEYWORDS)
_OOT_HINT_RE = _compile_word_pattern(_OOT_QUESTION_HINT_WORDS)
_OPERATIONAL_HINT_RE = _compile_word_pattern(
    ("jam", "buka", "bukak", "tutup", "libur", "prei", "lokasi", "alamat")
)
_MENU_LIST_HINT_RE = _compile_word_pattern(
    ("menu", "harga", "daftar", "berapa", "rego", "regane", "piro", "jualan", "minuman", "makanan")
)


def _format_menu_list_reply() -> str:
    specs = get_official_menu_specs()
    lines = [f"- {item.name} ({item.code}): {format_idr(item.price)}" for item in specs]
    return "\n".join(lines)


def _build_local_rag_reply(
    intent: str,
    message: str,
    hits: List[RagSearchHit],
) -> str:
    """Merangkai jawaban natural terstruktur langsung dari Top-K chunk FAISS saat offline."""
    lower_msg = message.lower()

    if intent == "operasional":
        lead = "Halo Kak! Berikut informasi operasional & lokasi Mie Ayam Surabaya:"
        snippets = [h.content for h in hits[:2]] if hits else [
            "Mie Ayam Surabaya berlokasi di Jl. Raya Taman Pinang Indah, Jetis, Lemahputro, Sidoarjo."
        ]
        return f"{lead}\n" + "\n\n".join(snippets)

    if intent == "pemesanan":
        lead = "Halo Kak! Berikut panduan pemesanan Mie Ayam Surabaya:"
        snippets = [h.content for h in hits[:2]] if hits else [
            "Silakan pesan via WhatsApp (0823-1919-5854) atau lewat GoFood/GrabFood/ShopeeFood."
        ]
        return f"{lead}\n" + "\n\n".join(snippets)

    snippets = [h.content for h in hits[:2]]
    parts = ["Halo Kak! Berikut informasi Mie Ayam Surabaya berdasarkan pertanyaan Kakak:"]
    if snippets:
        parts.append("\n\n".join(snippets))
    if _OPERATIONAL_HINT_RE.search(lower_msg) and not any(h.source == "operational_hours.md" for h in hits[:2]):
        parts.append(
            "Lokasi warung: Jl. Raya Taman Pinang Indah, Sidoarjo (buka sesuai jadwal operasional harian di web)."
        )
    if _MENU_LIST_HINT_RE.search(lower_msg) or not any(h.source == "menu_catalog.md" for h in hits[:2]):
        parts.append("Daftar menu & harga resmi saat ini:\n" + _format_menu_list_reply())
    return "\n\n".join(parts)


def _generate_with_gemini(
    intent: str,
    message: str,
    normalized_text: str,
    hits: List[RagSearchHit],
    api_key: str,
) -> Optional[str]:
    """Menghasilkan jawaban natural dari chunk RAG menggunakan Gemini API."""
    from google import genai
    from google.genai import types

    context_blocks = [
        f"[{idx + 1}. {h.source} - {h.title} | skor={h.score:.2f}]\n{h.content}"
        for idx, h in enumerate(hits)
    ]
    system_instruction = (
        "Kamu adalah asisten ramah warung Mie Ayam Surabaya (Sidoarjo). "
        "Jawab pertanyaan pelanggan dengan bahasa Indonesia sehari-hari yang santai, jelas, dan sopan (panggil 'Kak'). "
        "ATURAN WAJIB:\n"
        "1. Gunakan HANYA fakta yang ada di KONTEKS PENGETAHUAN WARUNG berikut.\n"
        "2. Jangan mengarang menu, harga, atau kebijakan di luar konteks.\n"
        "3. Tulis dalam teks biasa tanpa formatting Markdown (** atau ###).\n"
        "4. Jawab ringkas maksimal 4-6 baris.\n\n"
        "CONTOH GAYA JAWABAN (FEW-SHOT):\n"
        "Pelanggan: mak piro regane?\n"
        "Asisten: Halo Kak! Untuk Mie Ayam Komplit (kode MK) harganya Rp30.000 per porsi, lengkap berisi topping ayam melimpah, bakso sapi, pangsit rebus, dan pangsit goreng.\n\n"
        "Pelanggan: bisa minta kuah dipisah dan tanpa sawi?\n"
        "Asisten: Bisa banget, Kak! Kuah bisa dipisah (pas buat bungkus supaya mie tetap kenyal) dan bisa request tanpa sayur sawi serta ekstra sambal gratis. Tinggal tulis di catatan saat pesan ya Kak.\n\n"
        "Pelanggan: pesan 25 porsi buat acara bisa bayar qris?\n"
        "Asisten: Bisa, Kak! Untuk pesanan rombongan di atas 20 porsi silakan hubungi WhatsApp resmi kami (0823-1919-5854) minimal H-1 ya, dan pembayarannya bisa Tunai maupun QRIS."
    )
    prompt = (
        f"Intent terdeteksi: {intent}\n"
        f"Pertanyaan pelanggan: {message}\n"
        + (f"Versi normalisasi: {normalized_text}\n" if normalized_text and normalized_text != message else "")
        + "\n=== KONTEKS PENGETAHUAN WARUNG ===\n"
        + ("\n\n".join(context_blocks) if context_blocks else _format_menu_list_reply())
    )

    model_id = settings.GEMINI_MODEL or "gemini-3.5-flash-lite"
    timeout_s = max(1.0, float(settings.GEMINI_TIMEOUT_SECONDS))
    with genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(httpx_client=httpx.Client(timeout=timeout_s)),
    ) as client:
        response = client.models.generate_content(
            model=model_id,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.3,
            ),
        )
    text = (getattr(response, "text", None) or "").strip()
    return text or None


def generate_rag_reply(
    intent: str,
    message: str,
    normalized_text: str,
    hits: List[RagSearchHit],
    is_oot_blocked: bool = False,
) -> Tuple[str, bool, List[str], str]:
    """Menghasilkan balasan grounded dari RAG FAISS + Gemini API atau fallback ringkasan lokal."""
    if intent == "keluhan":
        return (
            "Mohon maaf atas ketidaknyamanannya, Kak. Keluhan Kakak sudah kami catat dan segera "
            "kami teruskan langsung ke pengelola/pemilik Mie Ayam Surabaya agar cepat ditindaklanjuti.",
            True,
            ["escalation_policy.md"],
            "policy_template",
        )

    if intent == "oot":
        lower_msg = message.lower()
        norm_msg = normalize_text(message)
        has_greeting = bool(
            _GREETING_RE.search(lower_msg) or (norm_msg and _GREETING_RE.search(norm_msg))
        )
        has_question_hint = bool(
            _OOT_HINT_RE.search(lower_msg) or (norm_msg and _OOT_HINT_RE.search(norm_msg))
        )
        if has_greeting and not has_question_hint and not is_oot_blocked and len(lower_msg.split()) <= 8:
            return (
                "Halo Kak! Selamat datang di Mie Ayam Surabaya. Ada yang bisa dibantu terkait daftar menu, "
                "harga, jam operasional, atau cara pemesanan?",
                False,
                ["greeting_template.md"],
                "policy_template",
            )
        return (
            "Maaf Kak, asisten ini khusus melayani informasi seputar Mie Ayam Surabaya (daftar menu, harga, "
            "jam operasional, lokasi, dan pemesanan). Jika ada pertanyaan di luar topik tersebut, mohon maaf kami belum bisa membantu.",
            False,
            ["guardrail_policy.md"],
            "policy_template",
        )

    sources = list(dict.fromkeys(h.source for h in hits)) or ["menu_catalog.md"]
    api_key = settings.get_gemini_api_key()
    if api_key:
        try:
            gen_text = _generate_with_gemini(
                intent=intent,
                message=message,
                normalized_text=normalized_text,
                hits=hits,
                api_key=api_key,
            )
            if gen_text:
                return gen_text, False, sources, "rag_gemini"
        except Exception as exc:
            logger.warning("Gemini RAG generation failed, falling back to local summary: %s", exc)

    return _build_local_rag_reply(intent, message, hits), False, sources, "rag_local_fallback"
