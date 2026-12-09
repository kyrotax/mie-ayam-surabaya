"""Loader & chunker knowledge base UMKM Mie Ayam Surabaya untuk sistem RAG."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.core.catalog import MenuSpec, get_official_menu_specs

_KNOWLEDGE_DIR = Path(__file__).resolve().parent / "knowledge"

_FILE_INTENT_HINTS: Dict[str, Tuple[str, ...]] = {
    "menu_catalog.md": ("tanya_produk", "pemesanan"),
    "faq_kustomisasi.md": ("tanya_produk", "pemesanan"),
    "operational_hours.md": ("operasional",),
    "order_guide.md": ("pemesanan", "operasional"),
    "escalation_policy.md": ("keluhan",),
}

_MENU_DESCRIPTIONS: Dict[str, str] = {
    "MA": "Mie kenyal buatan sendiri dengan topping ayam berbumbu gurih oriental, sawi hijau segar, dan kuah kaldu hangat.",
    "MP": "Mie ayam gurih dengan pangsit rebus lembut isi daging pilihan dan pangsit goreng renyah.",
    "MB": "Mie ayam oriental dengan 2 butir bakso sapi kenyal berdaging gurih dan kuah kaldu hangat.",
    "MK": "Varian paling lengkap: mie ayam dengan topping ayam melimpah, bakso sapi kenyal, pangsit rebus, dan pangsit goreng renyah.",
    "es teh": "Es teh manis melati segar dingin.",
    "teh hangat": "Teh manis melati hangat harum alami.",
    "es teler": "Perpaduan alpukat mentega, kelapa muda, nangka harum, dan susu kental manis.",
    "air mineral": "Air mineral botol dingin atau suhu ruang.",
}


@dataclass(frozen=True)
class KnowledgeChunk:
    """Satu potongan dokumen pengetahuan terstruktur yang diindeks di FAISS."""

    chunk_id: str
    source: str
    title: str
    content: str
    intents: Tuple[str, ...] = ()


def format_idr(amount: int) -> str:
    return f"Rp{int(amount):,}".replace(",", ".")


def _build_menu_catalog_chunks(specs: Tuple[MenuSpec, ...]) -> List[KnowledgeChunk]:
    """Membangun chunk katalog menu dinamis dari katalog aktif agar selalu sinkron."""
    makanan_lines: List[str] = []
    minuman_lines: List[str] = []
    per_item_sections: List[str] = []

    for item in specs:
        desc = _MENU_DESCRIPTIONS.get(item.code.lower(), _MENU_DESCRIPTIONS.get(item.name.lower(), ""))
        alias_preview = ", ".join(item.aliases[:4]) if item.aliases else item.code
        line = f"- {item.name} (kode {item.code}): {format_idr(item.price)} [Tersedia]"
        if desc:
            line += f" — {desc}"
        if item.category.lower() == "minuman":
            minuman_lines.append(line)
        else:
            makanan_lines.append(line)
        per_item_sections.append(
            f"{item.name} ({item.code}) kategori {item.category}, harga {format_idr(item.price)}, status Tersedia, alias {alias_preview}. {desc}".strip()
        )

    chunks: List[KnowledgeChunk] = []
    overview_lines = ["Daftar Menu Makanan & Minuman Resmi Mie Ayam Surabaya:"]
    if makanan_lines:
        overview_lines.append("Kategori Makanan:")
        overview_lines.extend(makanan_lines)
    if minuman_lines:
        overview_lines.append("Kategori Minuman:")
        overview_lines.extend(minuman_lines)

    chunks.append(
        KnowledgeChunk(
            chunk_id="menu_catalog#ringkasan",
            source="menu_catalog.md",
            title="Daftar Menu & Harga Resmi Mie Ayam Surabaya",
            content="\n".join(overview_lines),
            intents=_FILE_INTENT_HINTS["menu_catalog.md"],
        )
    )

    if per_item_sections:
        chunks.append(
            KnowledgeChunk(
                chunk_id="menu_catalog#detail",
                source="menu_catalog.md",
                title="Detail & Deskripsi Tiap Varian Menu Mie Ayam Surabaya",
                content="\n".join(per_item_sections),
                intents=_FILE_INTENT_HINTS["menu_catalog.md"],
            )
        )

    return chunks


def _split_markdown_sections(source_name: str, text: str) -> List[KnowledgeChunk]:
    """Memecah dokumen Markdown berdasarkan heading '##' menjadi chunk fokus."""
    chunks: List[KnowledgeChunk] = []
    current_title = source_name
    buffer: List[str] = []
    intents = _FILE_INTENT_HINTS.get(source_name, ("tanya_produk",))

    def flush(idx: int) -> None:
        body = "\n".join(buffer).strip()
        if not body:
            return
        chunks.append(
            KnowledgeChunk(
                chunk_id=f"{source_name}#{idx}",
                source=source_name,
                title=current_title,
                content=f"{current_title}\n{body}",
                intents=intents,
            )
        )

    section_idx = 0
    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        if line.startswith("## "):
            if buffer:
                flush(section_idx)
                buffer.clear()
            section_idx += 1
            current_title = line[3:].strip()
        elif line.startswith("# "):
            continue
        else:
            buffer.append(line)

    if buffer:
        flush(section_idx + 1 if section_idx == 0 else section_idx)

    return chunks


def load_knowledge_chunks(knowledge_dir: Optional[Path] = None) -> List[KnowledgeChunk]:
    """Memuat seluruh chunk pengetahuan dari katalog aktif dan berkas Markdown knowledge/."""
    base_dir = Path(knowledge_dir) if knowledge_dir is not None else _KNOWLEDGE_DIR
    specs = get_official_menu_specs()
    chunks: List[KnowledgeChunk] = _build_menu_catalog_chunks(specs)

    if base_dir.exists():
        for md_path in sorted(base_dir.glob("*.md")):
            if md_path.name == "menu_catalog.md":
                continue
            raw_text = md_path.read_text(encoding="utf-8")
            chunks.extend(_split_markdown_sections(md_path.name, raw_text))

    return chunks


def compute_knowledge_hash(chunks: List[KnowledgeChunk]) -> str:
    """Menghitung hash deterministik isi knowledge base + katalog untuk deteksi stale index."""
    payload = [
        {"id": c.chunk_id, "source": c.source, "title": c.title, "content": c.content, "intents": list(c.intents)}
        for c in chunks
    ]
    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()[:24]
