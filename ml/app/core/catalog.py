"""Single Source of Truth katalog menu resmi, harga, alias, serta sinkronisasi katalog Web/Prisma."""

import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional
from app.core.config import settings


@dataclass(frozen=True)
class MenuSpec:
    """Definisi satu item menu resmi."""

    code: str
    name: str
    category: str
    price: int
    aliases: tuple[str, ...]
    id: Optional[int] = None


def _default_official_menu_specs() -> tuple[MenuSpec, ...]:
    """Mengembalikan 8 item menu resmi default dengan harga Air Mineral yang configurable."""
    return (
        MenuSpec(
            id=1,
            code="MA",
            name="Mie Ayam",
            category="Makanan",
            price=20000,
            aliases=("ma", "mie ayam", "mie ayam biasa", "mie biasa", "mie ayam original", "mie ori"),
        ),
        MenuSpec(
            id=2,
            code="MP",
            name="Mie Ayam Pangsit",
            category="Makanan",
            price=25000,
            aliases=("mp", "map", "mie pangsit", "mie ayam pangsit"),
        ),
        MenuSpec(
            id=3,
            code="MB",
            name="Mie Ayam Bakso",
            category="Makanan",
            price=25000,
            aliases=("mb", "mab", "mie bakso", "mie ayam bakso"),
        ),
        MenuSpec(
            id=4,
            code="MK",
            name="Mie Ayam Komplit",
            category="Makanan",
            price=30000,
            aliases=("mk", "mak", "komplit", "mie komplit", "mie ayam komplit"),
        ),
        MenuSpec(
            id=5,
            code="es teh",
            name="Es Teh",
            category="Minuman",
            price=5000,
            aliases=("es teh", "esteh", "es teh manis", "teh es", "teh manis dingin"),
        ),
        MenuSpec(
            id=6,
            code="teh hangat",
            name="Teh Hangat",
            category="Minuman",
            price=5000,
            aliases=("teh hangat", "teh", "teh panas", "teh tubruk"),
        ),
        MenuSpec(
            id=7,
            code="es teler",
            name="Es Teler",
            category="Minuman",
            price=20000,
            aliases=("es teler", "esteler", "teler", "es teler istimewa"),
        ),
        MenuSpec(
            id=8,
            code="air mineral",
            name="Air Mineral",
            category="Minuman",
            price=int(settings.AIR_MINERAL_PRICE),
            aliases=("air mineral", "mineral", "aqua"),
        ),
    )


_synced_catalog_specs: Optional[tuple[MenuSpec, ...]] = None


def _match_default_spec(name: str, code: Optional[str] = None, aliases: Iterable[str] = ()) -> Optional[MenuSpec]:
    """Mencocokkan item katalog eksternal ke definisi kode/alias standar OCR jika ada."""
    defaults = _default_official_menu_specs()
    probe_tokens = [t.strip().lower() for t in (code or "", name or "", *aliases) if t and t.strip()]
    for spec in defaults:
        known = {spec.code.lower(), spec.name.lower(), *(a.lower() for a in spec.aliases)}
        if any(tok in known for tok in probe_tokens):
            return spec
    return None


def build_catalog_specs_from_items(items: Iterable[Dict[str, Any]]) -> tuple[MenuSpec, ...]:
    """
    Membangun tuple MenuSpec dari payload katalog Web/Prisma sambil menjaga
    kode & alias OCR standar agar token tulisan tangan tetap cocok.
    """
    specs: List[MenuSpec] = []
    for raw in items:
        if not isinstance(raw, dict):
            continue
        name = str(raw.get("name") or "").strip()
        if not name:
            continue
        if raw.get("isAvailable") is False or raw.get("is_available") is False:
            continue

        raw_id = raw.get("id")
        try:
            item_id = int(raw_id) if raw_id is not None else None
        except (TypeError, ValueError):
            item_id = None

        try:
            price = max(0, int(raw.get("price", 0)))
        except (TypeError, ValueError):
            price = 0

        category = str(raw.get("category") or "Makanan").strip() or "Makanan"
        raw_aliases = raw.get("aliases") or []
        if isinstance(raw_aliases, str):
            raw_aliases = [a.strip() for a in raw_aliases.split(",") if a.strip()]
        custom_aliases = [str(a).strip().lower() for a in raw_aliases if str(a).strip()]
        raw_code = str(raw.get("code") or "").strip()

        base = _match_default_spec(name, code=raw_code, aliases=custom_aliases)
        resolved_code = raw_code or (base.code if base else name.lower())
        merged_aliases: List[str] = []
        seen = set()
        for alias in (
            resolved_code.lower(),
            name.lower(),
            *(base.aliases if base else ()),
            *custom_aliases,
        ):
            clean_a = alias.strip().lower()
            if clean_a and clean_a not in seen:
                seen.add(clean_a)
                merged_aliases.append(clean_a)

        specs.append(
            MenuSpec(
                id=item_id if item_id is not None else (base.id if base else None),
                code=resolved_code,
                name=name,
                category=category,
                price=price,
                aliases=tuple(merged_aliases),
            )
        )

    return tuple(specs)


def load_catalog_from_prisma_sqlite(db_path: Optional[Path] = None) -> Optional[tuple[MenuSpec, ...]]:
    """
    Membaca katalog MenuItem & MenuCategory aktual langsung dari database SQLite Prisma web.
    Mengembalikan None bila file database belum ada atau tabel belum siap.
    """
    target_path = db_path or settings.get_prisma_db_path()
    if target_path is None or not target_path.exists():
        return None

    conn = sqlite3.connect(str(target_path))
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT m.id, m.name, m.price, m.isAvailable, COALESCE(c.name, 'Makanan')
            FROM MenuItem m
            LEFT JOIN MenuCategory c ON c.id = m.categoryId
            ORDER BY m."order" ASC, m.id ASC
            """
        )
        rows = cur.fetchall()
    except sqlite3.Error:
        return None
    finally:
        conn.close()

    if not rows:
        return None

    payload = [
        {
            "id": int(row[0]),
            "name": str(row[1]),
            "price": int(row[2]),
            "isAvailable": bool(row[3]),
            "category": str(row[4]),
        }
        for row in rows
    ]
    specs = build_catalog_specs_from_items(payload)
    return specs or None


def set_synced_catalog(items: Optional[Iterable[Dict[str, Any]]]) -> tuple[MenuSpec, ...]:
    """Menyimpan override katalog hasil sinkronisasi dari aplikasi Web/Prisma."""
    global _synced_catalog_specs
    if items is None:
        _synced_catalog_specs = None
        return get_official_menu_specs()
    specs = build_catalog_specs_from_items(items)
    _synced_catalog_specs = specs if specs else None
    return get_official_menu_specs()


def get_official_menu_specs() -> tuple[MenuSpec, ...]:
    """
    Mengembalikan katalog menu aktif:
    1) Katalog hasil sinkronisasi Web/Prisma bila sudah di-sync,
    2) SQLite Prisma web bila SYNC_CATALOG_FROM_PRISMA=True,
    3) 8 menu resmi default.
    """
    if _synced_catalog_specs:
        return _synced_catalog_specs
    if settings.SYNC_CATALOG_FROM_PRISMA:
        prisma_specs = load_catalog_from_prisma_sqlite()
        if prisma_specs:
            return prisma_specs
    return _default_official_menu_specs()


def get_menu_catalog(specs: Optional[tuple[MenuSpec, ...]] = None) -> Dict[str, Dict]:
    """Mengembalikan mapping kode standar -> detail menu resmi."""
    active_specs = specs if specs is not None else get_official_menu_specs()
    return {
        item.code: {
            "id": item.id,
            "code": item.code,
            "name": item.name,
            "category": item.category,
            "price": item.price,
            "aliases": list(item.aliases),
        }
        for item in active_specs
    }


def get_alias_index(specs: Optional[tuple[MenuSpec, ...]] = None) -> Dict[str, MenuSpec]:
    """Membangun index lookup cepat dari alias ternormalisasi -> MenuSpec."""
    active_specs = specs if specs is not None else get_official_menu_specs()
    index: Dict[str, MenuSpec] = {}
    for item in active_specs:
        index[item.code.lower()] = item
        index[item.name.lower()] = item
        for alias in item.aliases:
            index[alias.lower()] = item
    return index


def lookup_menu_by_code_or_name(
    key: str,
    specs: Optional[tuple[MenuSpec, ...]] = None,
) -> Optional[MenuSpec]:
    """Mencari MenuSpec secara exact dari kode atau alias ternormalisasi."""
    if not key:
        return None
    return get_alias_index(specs=specs).get(key.strip().lower())
