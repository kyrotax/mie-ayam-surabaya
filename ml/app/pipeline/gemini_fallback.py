"""Gemini Confidence Fallback + Daily Quota Cap + Hash Cache untuk OCR Recap Mie Ayam Surabaya."""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import threading
from typing import Any, Dict, List, Optional, Tuple

import cv2
import httpx
import numpy as np

from app.core.catalog import (
    MenuSpec,
    get_official_menu_specs,
    lookup_menu_by_code_or_name,
)
from app.core.config import settings
from app.matching.matcher import _resolve_specs
from app.matching.normalize import normalize_item_name, normalize_payment_method
from app.ocr.rule_fallback import _format_rupiah_summary
from app.pipeline.confidence import needs_manual_review
from app.pipeline.feedback_staging import compute_photo_hash
from app.pipeline.postprocess import postprocess_extraction
from app.pipeline.preprocess import decode_image_bytes

_WIB_TZ = timezone(timedelta(hours=7))
_GEMINI_DB_LOCK = threading.Lock()
_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"


def _local_date_str() -> str:
    """Mengembalikan tanggal lokal WIB (Asia/Jakarta) dalam format YYYY-MM-DD."""
    return datetime.now(_WIB_TZ).date().isoformat()


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _resolve_staging_dir(staging_dir: Optional[Path] = None) -> Path:
    base = Path(staging_dir) if staging_dir is not None else settings.get_feedback_staging_dir()
    base.mkdir(parents=True, exist_ok=True)
    return base


def _get_quota_db_path(staging_dir: Optional[Path] = None) -> Path:
    return _resolve_staging_dir(staging_dir) / "gemini_quota.db"


def _connect_quota_db(staging_dir: Optional[Path] = None) -> sqlite3.Connection:
    db_path = _get_quota_db_path(staging_dir)
    conn = sqlite3.connect(str(db_path), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS gemini_daily_usage (
            usage_date TEXT PRIMARY KEY,
            call_count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS gemini_photo_cache (
            cache_key TEXT PRIMARY KEY,
            usage_date TEXT NOT NULL,
            source_photo_hash TEXT NOT NULL,
            catalog_hash TEXT NOT NULL,
            model TEXT NOT NULL,
            gemini_items_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_gemini_cache_lookup ON gemini_photo_cache (usage_date, source_photo_hash, catalog_hash)"
    )
    conn.commit()
    return conn


def get_daily_quota_status(
    daily_limit: Optional[int] = None,
    staging_dir: Optional[Path] = None,
    usage_date: Optional[str] = None,
) -> Tuple[int, int, int]:
    """Mengembalikan (used_calls, remaining_calls, daily_limit) untuk tanggal lokal hari ini."""
    limit = max(0, int(daily_limit if daily_limit is not None else settings.GEMINI_DAILY_MAX_CALLS))
    target_date = usage_date or _local_date_str()
    with _GEMINI_DB_LOCK:
        conn = _connect_quota_db(staging_dir)
        try:
            row = conn.execute(
                "SELECT call_count FROM gemini_daily_usage WHERE usage_date = ?",
                (target_date,),
            ).fetchone()
            used = int(row["call_count"]) if row is not None else 0
        finally:
            conn.close()
    remaining = max(0, limit - used)
    return used, remaining, limit


def _increment_daily_usage(conn: sqlite3.Connection, usage_date: str) -> int:
    now = _utc_iso()
    conn.execute(
        """
        INSERT INTO gemini_daily_usage (usage_date, call_count, updated_at)
        VALUES (?, 1, ?)
        ON CONFLICT(usage_date) DO UPDATE SET
            call_count = call_count + 1,
            updated_at = excluded.updated_at
        """,
        (usage_date, now),
    )
    row = conn.execute(
        "SELECT call_count FROM gemini_daily_usage WHERE usage_date = ?",
        (usage_date,),
    ).fetchone()
    return int(row["call_count"]) if row is not None else 1


def _compute_catalog_fingerprint(
    menu_catalog: Optional[Any],
    default_payment: str,
) -> str:
    specs = _resolve_specs(menu_catalog)
    payload = {
        "default_payment": normalize_payment_method(default_payment, default="Tunai"),
        "specs": [
            {
                "id": s.id,
                "code": s.code,
                "name": s.name,
                "price": s.price,
                "aliases": list(s.aliases),
            }
            for s in specs
        ],
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _make_cache_key(usage_date: str, source_photo_hash: str, catalog_hash: str) -> str:
    return f"{usage_date}:{source_photo_hash}:{catalog_hash}"


def is_blank_or_solid_image(
    image_bytes: bytes,
    deskewed_image: Optional[np.ndarray] = None,
) -> bool:
    """
    Mendeteksi gambar kosong/gelap total/solid polos tanpa tekstur tulisan
    agar kuota Gemini tidak terbakar sia-sia.
    """
    img = deskewed_image if (deskewed_image is not None and deskewed_image.size > 0) else decode_image_bytes(image_bytes)
    if img is None or img.size == 0:
        return True

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img
    if gray.size == 0:
        return True

    ptp = int(gray.max()) - int(gray.min())
    std = float(np.std(gray))
    if ptp < 18 or std < 3.5:
        return True

    # Deteksi gradien mulus tanpa goresan teks/tepi lokal (tahan terhadap nota 1 baris di kertas luas)
    blur = cv2.GaussianBlur(gray, (15, 15), 0)
    abs_hf = cv2.absdiff(gray, blur)
    if int(np.sum(abs_hf > 12)) < 20:
        return True

    return False


def _is_confident_anchor(item: Dict[str, Any], threshold: float) -> bool:
    if item.get("matched") is not True:
        return False
    if item.get("menu_code") is None:
        return False
    pred_item = str(item.get("predicted_item") or "").strip().lower()
    raw_ocr = str(item.get("teks_mentah_ocr") or "").strip().lower()
    if "unknown" in pred_item or "unknown" in raw_ocr:
        return False
    try:
        conf = float(item.get("ocr_confidence", 0.0))
    except (TypeError, ValueError):
        return False
    return conf >= threshold


def should_trigger_gemini_fallback(
    *,
    valid_image: bool,
    is_blank_image: bool,
    local_result: Dict[str, Any],
    threshold: Optional[float] = None,
    force_gemini: bool = False,
) -> Tuple[bool, str]:
    """
    Menentukan apakah Gemini Fallback perlu dipanggil.
    Mengembalikan (should_call, reason).
    """
    if not valid_image:
        return False, "invalid_image"
    if is_blank_image:
        return False, "blank_or_solid_image"
    if force_gemini:
        return True, "manual_force_gemini"

    conf_threshold = float(threshold if threshold is not None else settings.GEMINI_CONFIDENCE_THRESHOLD)
    items = local_result.get("items") or []
    if not items:
        return True, "empty_local_items"

    for item in items:
        if item.get("matched") is False:
            return True, "unmatched_item"
        pred_item = str(item.get("predicted_item") or "").strip().lower()
        raw_ocr = str(item.get("teks_mentah_ocr") or "").strip().lower()
        if item.get("menu_code") is None or "unknown" in pred_item or "unknown" in raw_ocr:
            return True, "unknown_or_missing_code"
        try:
            conf = float(item.get("ocr_confidence", 0.0))
        except (TypeError, ValueError):
            conf = 0.0
        if conf < conf_threshold:
            return True, "low_confidence"

    return False, "local_confident"


def _encode_image_for_gemini(
    image_bytes: bytes,
    deskewed_image: Optional[np.ndarray] = None,
) -> Tuple[str, str]:
    """Menyiapkan (mime_type, base64_data) yang didukung Gemini inline_data."""
    if image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", base64.b64encode(image_bytes).decode("ascii")
    if image_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", base64.b64encode(image_bytes).decode("ascii")
    if len(image_bytes) >= 12 and image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP":
        return "image/webp", base64.b64encode(image_bytes).decode("ascii")

    img = deskewed_image if (deskewed_image is not None and deskewed_image.size > 0) else decode_image_bytes(image_bytes)
    if img is not None and img.size > 0:
        ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
        if ok:
            return "image/jpeg", base64.b64encode(buf.tobytes()).decode("ascii")

    return "image/jpeg", base64.b64encode(image_bytes).decode("ascii")


def _build_gemini_prompt(
    specs: Tuple[MenuSpec, ...],
    local_items: List[Dict[str, Any]],
    threshold: float,
    default_payment: str,
) -> str:
    catalog_lines = [
        f"- code={s.code!r}, name={s.name!r}, aliases={list(s.aliases)}"
        for s in specs
    ]
    local_summary = []
    for idx, item in enumerate(local_items):
        anchor_tag = "ANCHOR_YAKIN" if _is_confident_anchor(item, threshold) else "RAGU_ATAU_TERTOLAK"
        local_summary.append(
            f"  {idx + 1}. [{anchor_tag}] teks={item.get('teks_mentah_ocr')!r}, "
            f"menu={item.get('nama_menu')!r}, code={item.get('menu_code')!r}, "
            f"qty={item.get('qty')}, conf={item.get('ocr_confidence')}"
        )

    local_block = "\n".join(local_summary) if local_summary else "  (kosong / tidak ada baris terbaca lokal)"

    return (
        "Anda membantu membaca foto buku nota tulisan tangan warung Mie Ayam Surabaya.\n"
        "Fokus HANYA pada kolom KIRI pesanan (kuantitas + kode/nama menu + metode bayar bila tertulis QRIS/Tunai).\n"
        "ABAIKAN kurung kurawal '}' dan angka harga/total di kolom kanan.\n\n"
        "Daftar menu resmi (gunakan menu_code persis seperti di daftar jika cocok, atau null jika di luar katalog):\n"
        + "\n".join(catalog_lines)
        + "\n\nRingkasan pembacaan OCR lokal:\n"
        + local_block
        + f"\n\nMetode bayar default jika tidak ditulis di nota: {default_payment}.\n"
        "Kembalikan HANYA JSON valid dengan format persis:\n"
        '{"items": [{"qty": 1, "raw_item": "MA", "menu_code": "MA", "metode_bayar": "Tunai"}]}\n'
        "Jika foto tidak memuat item menu yang terbaca, kembalikan {\"items\": []}."
    )


def _extract_json_from_gemini_response(resp_json: Dict[str, Any]) -> Optional[List[Dict[str, Any]]]:
    """Mengambil array items terstruktur dari payload JSON Gemini generateContent."""
    candidates = resp_json.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        return None
    content = candidates[0].get("content") if isinstance(candidates[0], dict) else None
    parts = content.get("parts") if isinstance(content, dict) else None
    if not isinstance(parts, list):
        return None

    text_chunks = [str(p.get("text")) for p in parts if isinstance(p, dict) and p.get("text")]
    raw_text = "\n".join(text_chunks).strip()
    if not raw_text:
        return None

    # Bersihkan markdown fence jika model membungkus output JSON
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", raw_text, flags=re.IGNORECASE)
    if fence_match:
        raw_text = fence_match.group(1).strip()

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError:
        obj_match = re.search(r"\{[\s\S]*\}", raw_text)
        if not obj_match:
            return None
        try:
            parsed = json.loads(obj_match.group(0))
        except json.JSONDecodeError:
            return None

    if isinstance(parsed, dict) and isinstance(parsed.get("items"), list):
        return [it for it in parsed["items"] if isinstance(it, dict)]
    if isinstance(parsed, list):
        return [it for it in parsed if isinstance(it, dict)]
    return None


def _request_gemini_generate_content(
    *,
    api_key: str,
    model: str,
    timeout_seconds: float,
    mime_type: str,
    image_b64: str,
    prompt_text: str,
) -> Tuple[Optional[List[Dict[str, Any]]], Optional[str], bool]:
    """
    Memanggil Gemini generateContent API 1x untuk 1 foto utuh.
    Returns: (items_or_none, error_reason_or_none, billable_http_200)
    """
    clean_model = (model or "gemini-3.5-flash-lite").strip().removeprefix("models/")
    url = f"{_GEMINI_API_BASE}/{clean_model}:generateContent"
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt_text},
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": image_b64,
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    try:
        resp = httpx.post(
            url,
            headers={
                "x-goog-api-key": api_key,
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=float(timeout_seconds),
        )
    except httpx.TimeoutException:
        return None, "gemini_timeout", False
    except httpx.HTTPError:
        return None, "gemini_network_error", False
    except Exception:
        return None, "gemini_request_error", False

    if resp.status_code == 429:
        return None, "gemini_rate_limited", False
    if resp.status_code in (401, 403):
        return None, "gemini_auth_error", False
    if resp.status_code >= 400:
        return None, f"gemini_http_{resp.status_code}", False

    try:
        data = resp.json()
    except ValueError:
        return None, "gemini_invalid_json", True

    parsed_items = _extract_json_from_gemini_response(data)
    if parsed_items is None:
        return None, "gemini_invalid_json", True
    return parsed_items, None, True


def _lock_gemini_items_to_catalog(
    gemini_raw_items: List[Dict[str, Any]],
    *,
    tanggal: str,
    default_payment: str,
    menu_catalog: Optional[Any],
) -> List[Dict[str, Any]]:
    """
    Memaksa setiap item hasil Gemini melewati postprocess_extraction() terhadap katalog resmi/Prisma
    sehingga harga satuan & menu_item_id selalu berasal dari database resmi.
    """
    specs = _resolve_specs(menu_catalog)
    clean_default_pay = normalize_payment_method(default_payment, default="Tunai")
    matcher_inputs: List[Dict[str, Any]] = []

    for entry in gemini_raw_items:
        try:
            qty = max(1, int(entry.get("qty") or 1))
        except (TypeError, ValueError):
            qty = 1

        raw_item = str(entry.get("raw_item") or "").strip()
        menu_code = str(entry.get("menu_code") or "").strip()
        metode = normalize_payment_method(entry.get("metode_bayar"), default=clean_default_pay)

        chosen_probe = raw_item
        if menu_code and lookup_menu_by_code_or_name(menu_code, specs=specs) is not None:
            chosen_probe = menu_code
        elif raw_item and lookup_menu_by_code_or_name(normalize_item_name(raw_item), specs=specs) is not None:
            chosen_probe = raw_item
        elif not chosen_probe and menu_code:
            chosen_probe = menu_code

        if not chosen_probe:
            continue

        display_raw = f"{qty} {raw_item or menu_code}".strip()
        matcher_inputs.append(
            {
                "raw_text": display_raw,
                "raw_item": chosen_probe,
                "qty": qty,
                "confidence": 0.85,
                "metode_bayar": metode,
            }
        )

    if not matcher_inputs:
        return []

    processed = postprocess_extraction(
        extracted_items=matcher_inputs,
        raw_text="\n".join(i["raw_text"] for i in matcher_inputs),
        tanggal=tanggal,
        default_payment=clean_default_pay,
        menu_catalog=menu_catalog,
    )
    return processed.get("items") or []


def _align_anchor_indices(
    local_items: List[Dict[str, Any]],
    gemini_items: List[Dict[str, Any]],
    threshold: float,
) -> Dict[int, int]:
    """Memetakan indeks baris anchor lokal yang yakin ke indeks item Gemini secara monoton."""
    matched_g_for_local: Dict[int, int] = {}
    g_cursor = 0

    for l_idx, loc in enumerate(local_items):
        if not _is_confident_anchor(loc, threshold):
            continue
        loc_code = str(loc.get("menu_code") or "").strip().lower()
        loc_qty = int(loc.get("qty") or 1)

        exact_idx: Optional[int] = None
        code_idx: Optional[int] = None
        for g_idx in range(g_cursor, len(gemini_items)):
            g = gemini_items[g_idx]
            if not g.get("matched"):
                continue
            g_code = str(g.get("menu_code") or "").strip().lower()
            if g_code != loc_code:
                continue
            if code_idx is None:
                code_idx = g_idx
            if int(g.get("qty") or 1) == loc_qty:
                exact_idx = g_idx
                break

        chosen = exact_idx if exact_idx is not None else code_idx
        if chosen is not None:
            matched_g_for_local[l_idx] = chosen
            g_cursor = chosen + 1

    return matched_g_for_local


def _build_gemini_assisted_row(
    gem: Dict[str, Any],
    local_anchor: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Membentuk baris item hasil bantuan Gemini dengan menjaga bbox/row_index lokal bila ada."""
    is_matched = bool(gem.get("matched"))
    assisted_conf = 0.85 if is_matched else 0.40

    if local_anchor is not None:
        return {
            "teks_mentah_ocr": gem.get("teks_mentah_ocr") or local_anchor.get("teks_mentah_ocr") or "",
            "ocr_confidence": assisted_conf,
            "menu_item_id": gem.get("menu_item_id"),
            "menu_code": gem.get("menu_code"),
            "nama_menu": gem.get("nama_menu"),
            "qty": int(gem.get("qty") or 1),
            "harga_satuan": int(gem.get("harga_satuan") or 0),
            "subtotal": int(gem.get("subtotal") or 0),
            "metode_bayar": gem.get("metode_bayar") or local_anchor.get("metode_bayar") or "Tunai",
            "matched": is_matched,
            "row_index": local_anchor.get("row_index"),
            "bbox": local_anchor.get("bbox"),
            "qty_bbox": local_anchor.get("qty_bbox"),
            "item_bbox": local_anchor.get("item_bbox"),
            "predicted_qty": local_anchor.get("predicted_qty"),
            "predicted_item": local_anchor.get("predicted_item"),
            "predicted_menu_code": local_anchor.get("predicted_menu_code"),
            "qty_confidence": local_anchor.get("qty_confidence"),
            "item_confidence": local_anchor.get("item_confidence"),
            "assisted_by_gemini": True,
        }

    # Baris tambahan dari Gemini yang tidak terdeteksi OpenCV: biarkan row_index=None & bbox=None
    return {
        "teks_mentah_ocr": gem.get("teks_mentah_ocr") or "",
        "ocr_confidence": assisted_conf,
        "menu_item_id": gem.get("menu_item_id"),
        "menu_code": gem.get("menu_code"),
        "nama_menu": gem.get("nama_menu"),
        "qty": int(gem.get("qty") or 1),
        "harga_satuan": int(gem.get("harga_satuan") or 0),
        "subtotal": int(gem.get("subtotal") or 0),
        "metode_bayar": gem.get("metode_bayar") or "Tunai",
        "matched": is_matched,
        "row_index": None,
        "bbox": None,
        "qty_bbox": None,
        "item_bbox": None,
        "predicted_qty": int(gem.get("qty") or 1),
        "predicted_item": gem.get("teks_mentah_ocr") or gem.get("nama_menu") or "",
        "predicted_menu_code": gem.get("menu_code") if is_matched else None,
        "qty_confidence": None,
        "item_confidence": assisted_conf,
        "assisted_by_gemini": True,
    }


def _merge_local_and_gemini_items(
    local_items: List[Dict[str, Any]],
    gemini_items: List[Dict[str, Any]],
    threshold: float,
) -> List[Dict[str, Any]]:
    """
    Targeted Merge:
    - Pertahankan anchor lokal yang sudah yakin (matched=True & conf >= threshold).
    - Perbarui baris lokal yang ragu/tertolak dengan pasangan Gemini (mempertahankan row_index & bbox lokal).
    - Tambahkan baris ekstra dari Gemini dengan row_index=None, bbox=None.
    """
    if not local_items:
        return [_build_gemini_assisted_row(gem, None) for gem in gemini_items]

    anchor_map = _align_anchor_indices(local_items, gemini_items, threshold)
    sorted_pairs = sorted(anchor_map.items(), key=lambda pair: pair[0])

    merged: List[Dict[str, Any]] = []
    boundaries = [*sorted_pairs, (len(local_items), len(gemini_items))]
    prev_l = -1
    prev_g = -1

    for next_l, next_g in boundaries:
        uncertain_locals: List[Dict[str, Any]] = []
        extra_anchors: List[Dict[str, Any]] = []
        for idx in range(prev_l + 1, next_l):
            loc = local_items[idx]
            if _is_confident_anchor(loc, threshold):
                extra_anchors.append({**loc, "assisted_by_gemini": False})
            else:
                uncertain_locals.append(loc)

        merged.extend(extra_anchors)

        segment_gemini = gemini_items[prev_g + 1 : next_g]
        for seg_idx, gem in enumerate(segment_gemini):
            paired_local = uncertain_locals[seg_idx] if seg_idx < len(uncertain_locals) else None
            merged.append(_build_gemini_assisted_row(gem, paired_local))

        if next_l < len(local_items):
            merged.append({**local_items[next_l], "assisted_by_gemini": False})

        prev_l = next_l
        prev_g = next_g

    return merged


def _rebuild_recap_result(
    base_result: Dict[str, Any],
    merged_items: List[Dict[str, Any]],
    *,
    default_payment: str,
    threshold: float,
) -> Dict[str, Any]:
    clean_default_pay = normalize_payment_method(default_payment, default="Tunai")
    total_tunai = 0
    total_qris = 0
    for item in merged_items:
        metode = normalize_payment_method(item.get("metode_bayar"), default=clean_default_pay)
        item["metode_bayar"] = metode
        if item.get("matched"):
            subtotal = int(item.get("subtotal") or 0)
            if metode == "QRIS":
                total_qris += subtotal
            else:
                total_tunai += subtotal

    grand_total = total_tunai + total_qris
    any_assisted = any(bool(item.get("assisted_by_gemini")) for item in merged_items)
    perlu_tinjauan = any_assisted or needs_manual_review(merged_items, min_confidence=threshold)

    return {
        **base_result,
        "engine_used": "custom_ocr_local+gemini_fallback" if any_assisted else "custom_ocr_local",
        "raw_text": "\n".join(str(i.get("teks_mentah_ocr") or "") for i in merged_items if i.get("teks_mentah_ocr")),
        "items": merged_items,
        "total_tunai": total_tunai,
        "total_qris": total_qris,
        "grand_total": grand_total,
        "ringkasan_harian": _format_rupiah_summary(grand_total, total_tunai, total_qris, len(merged_items)),
        "perlu_tinjauan_manual": perlu_tinjauan,
    }


def _with_gemini_metadata(
    result: Dict[str, Any],
    *,
    used: bool,
    reason: Optional[str],
    remaining: Optional[int],
    daily_limit: Optional[int],
    cached: bool = False,
) -> Dict[str, Any]:
    normalized_items = [
        {**item, "assisted_by_gemini": bool(item.get("assisted_by_gemini", False))}
        for item in (result.get("items") or [])
    ]
    return {
        **result,
        "items": normalized_items,
        "gemini_fallback_used": used,
        "gemini_fallback_reason": reason,
        "gemini_quota_remaining": remaining,
        "gemini_daily_limit": daily_limit,
        "gemini_cached": cached,
    }


def _resolve_gemini_api_key() -> Optional[str]:
    env_val = os.getenv("GEMINI_API_KEY")
    if env_val is not None:
        clean = env_val.strip()
        if clean and clean.lower() not in {"changeme", "your_gemini_api_key", "none", "null"}:
            return clean
        return None
    return settings.get_gemini_api_key()


def maybe_apply_gemini_fallback(
    *,
    image_bytes: bytes,
    deskewed_image: Optional[np.ndarray],
    valid_image: bool,
    local_result: Dict[str, Any],
    tanggal: str,
    default_payment: str = "Tunai",
    menu_catalog: Optional[Any] = None,
    force_gemini: bool = False,
    source_photo_hash: Optional[str] = None,
    staging_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Menjalankan Gemini Confidence Fallback dengan proteksi:
    - Non-blank image guard,
    - Hash cache per source_photo_hash (tidak membakar kuota harian),
    - Daily quota cap di SQLite lokal,
    - Kunci harga ke katalog resmi/Prisma,
    - Targeted merge dengan mempertahankan anchor lokal yakin,
    - Graceful fallback penuh ke hasil lokal saat key kosong / disabled / error API.
    """
    daily_limit = max(0, int(settings.GEMINI_DAILY_MAX_CALLS))
    threshold = float(settings.GEMINI_CONFIDENCE_THRESHOLD)
    _, remaining, _ = get_daily_quota_status(daily_limit=daily_limit, staging_dir=staging_dir)

    blank_img = is_blank_or_solid_image(image_bytes, deskewed_image=deskewed_image)
    should_call, trigger_reason = should_trigger_gemini_fallback(
        valid_image=valid_image,
        is_blank_image=blank_img,
        local_result=local_result,
        threshold=threshold,
        force_gemini=force_gemini,
    )

    if not should_call:
        exposed_reason = None if trigger_reason == "local_confident" else trigger_reason
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason=exposed_reason,
            remaining=remaining,
            daily_limit=daily_limit,
            cached=False,
        )

    if not settings.ENABLE_GEMINI_FALLBACK:
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason="gemini_fallback_disabled",
            remaining=remaining,
            daily_limit=daily_limit,
            cached=False,
        )

    photo_hash = source_photo_hash or compute_photo_hash(image_bytes)
    usage_date = _local_date_str()
    catalog_hash = _compute_catalog_fingerprint(menu_catalog, default_payment)
    cache_key = _make_cache_key(usage_date, photo_hash, catalog_hash)

    # 1. Cek cache harian per source_photo_hash + katalog sebelum cek/kurangi kuota
    cached_raw_items: Optional[List[Dict[str, Any]]] = None
    with _GEMINI_DB_LOCK:
        conn = _connect_quota_db(staging_dir)
        try:
            row = conn.execute(
                """
                SELECT gemini_items_json FROM gemini_photo_cache
                WHERE cache_key = ? OR (usage_date = ? AND source_photo_hash = ? AND catalog_hash = ?)
                LIMIT 1
                """,
                (cache_key, usage_date, photo_hash, catalog_hash),
            ).fetchone()
            if row is not None:
                try:
                    loaded = json.loads(row["gemini_items_json"])
                    if isinstance(loaded, list):
                        cached_raw_items = loaded
                except json.JSONDecodeError:
                    cached_raw_items = None
        finally:
            conn.close()

    if cached_raw_items is not None:
        locked_items = _lock_gemini_items_to_catalog(
            cached_raw_items,
            tanggal=tanggal,
            default_payment=default_payment,
            menu_catalog=menu_catalog,
        )
        if not locked_items:
            return _with_gemini_metadata(
                local_result,
                used=False,
                reason="gemini_empty_items",
                remaining=remaining,
                daily_limit=daily_limit,
                cached=True,
            )
        merged = _merge_local_and_gemini_items(local_result.get("items") or [], locked_items, threshold)
        rebuilt = _rebuild_recap_result(
            local_result,
            merged,
            default_payment=default_payment,
            threshold=threshold,
        )
        return _with_gemini_metadata(
            rebuilt,
            used=True,
            reason="cache_hit",
            remaining=remaining,
            daily_limit=daily_limit,
            cached=True,
        )

    # 2. Cek ketersediaan API key dan kuota harian sebelum request eksternal
    api_key = _resolve_gemini_api_key()
    if not api_key:
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason="missing_gemini_api_key",
            remaining=remaining,
            daily_limit=daily_limit,
            cached=False,
        )

    if remaining <= 0:
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason="daily_quota_reached",
            remaining=0,
            daily_limit=daily_limit,
            cached=False,
        )

    # 3. Panggil Gemini API (1x per foto utuh)
    specs = _resolve_specs(menu_catalog)
    mime_type, image_b64 = _encode_image_for_gemini(image_bytes, deskewed_image=deskewed_image)
    prompt_text = _build_gemini_prompt(
        specs=specs,
        local_items=local_result.get("items") or [],
        threshold=threshold,
        default_payment=normalize_payment_method(default_payment, default="Tunai"),
    )

    gemini_raw_items, err_reason, billable_http_200 = _request_gemini_generate_content(
        api_key=api_key,
        model=settings.GEMINI_MODEL,
        timeout_seconds=float(settings.GEMINI_TIMEOUT_SECONDS),
        mime_type=mime_type,
        image_b64=image_b64,
        prompt_text=prompt_text,
    )

    if billable_http_200:
        with _GEMINI_DB_LOCK:
            conn = _connect_quota_db(staging_dir)
            try:
                used_after = _increment_daily_usage(conn, usage_date)
                if gemini_raw_items is not None:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO gemini_photo_cache (
                            cache_key, usage_date, source_photo_hash, catalog_hash,
                            model, gemini_items_json, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            cache_key,
                            usage_date,
                            photo_hash,
                            catalog_hash,
                            settings.GEMINI_MODEL,
                            json.dumps(gemini_raw_items, ensure_ascii=False),
                            _utc_iso(),
                        ),
                    )
                conn.commit()
            finally:
                conn.close()
        remaining = max(0, daily_limit - used_after)

    if gemini_raw_items is None:
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason=err_reason or "gemini_failed",
            remaining=remaining,
            daily_limit=daily_limit,
            cached=False,
        )

    locked_items = _lock_gemini_items_to_catalog(
        gemini_raw_items,
        tanggal=tanggal,
        default_payment=default_payment,
        menu_catalog=menu_catalog,
    )
    if not locked_items:
        return _with_gemini_metadata(
            local_result,
            used=False,
            reason="gemini_empty_items",
            remaining=remaining,
            daily_limit=daily_limit,
            cached=False,
        )

    merged = _merge_local_and_gemini_items(local_result.get("items") or [], locked_items, threshold)
    rebuilt = _rebuild_recap_result(
        local_result,
        merged,
        default_payment=default_payment,
        threshold=threshold,
    )
    return _with_gemini_metadata(
        rebuilt,
        used=True,
        reason=trigger_reason,
        remaining=remaining,
        daily_limit=daily_limit,
        cached=False,
    )
