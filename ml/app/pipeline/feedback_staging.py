"""Manajemen Feedback Staging (Opsi A Active Learning) untuk Custom OCR lokal."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import threading
import uuid
from typing import Any, Dict, Iterable, List, Optional, Tuple

import cv2
import numpy as np

from app.core.catalog import _default_official_menu_specs, lookup_menu_by_code_or_name
from app.core.config import settings
from app.pipeline.preprocess import decode_image_bytes, normalize_crop_for_ocr

OFFICIAL_CLASSES_14: Tuple[str, ...] = (
    "1",
    "2",
    "3",
    "4",
    "5",
    "MA",
    "MB",
    "MK",
    "MP",
    "air mineral",
    "es teh",
    "es teler",
    "teh hangat",
    "unknown",
)
QTY_14_CLASSES = {"1", "2", "3", "4", "5"}
MENU_14_CLASSES = {
    "MA",
    "MB",
    "MK",
    "MP",
    "air mineral",
    "es teh",
    "es teler",
    "teh hangat",
}
VALID_SAMPLE_KINDS = {"qty", "item", "unknown_candidate"}
VALID_SAMPLE_STATUSES = {
    "pending",
    "approved",
    "rejected",
    "archived_out_of_scope",
    "trained",
}

_OFFICIAL_SPECS = _default_official_menu_specs()
_CANONICAL_MENU_BY_LOWER = {c.lower(): c for c in MENU_14_CLASSES}
_LEGACY_MENU_CODE_MAP = {
    "ma": "MA",
    "mp": "MP",
    "map": "MP",
    "mb": "MB",
    "mab": "MB",
    "mk": "MK",
    "mak": "MK",
    "esteh": "es teh",
    "es teh": "es teh",
    "teh": "teh hangat",
    "teh hangat": "teh hangat",
    "teler": "es teler",
    "es teler": "es teler",
    "mineral": "air mineral",
    "aqua": "air mineral",
    "air mineral": "air mineral",
}

_DB_LOCK = threading.Lock()


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_iso() -> str:
    return _utc_now().isoformat()


def resolve_staging_dir(staging_dir: Optional[Path] = None) -> Path:
    base = Path(staging_dir) if staging_dir is not None else settings.get_feedback_staging_dir()
    base.mkdir(parents=True, exist_ok=True)
    return base


def _get_db_path(staging_dir: Optional[Path] = None) -> Path:
    return resolve_staging_dir(staging_dir) / "staging.db"


def _connect_db(staging_dir: Optional[Path] = None) -> sqlite3.Connection:
    db_path = _get_db_path(staging_dir)
    conn = sqlite3.connect(str(db_path), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS feedback_samples (
            sample_id TEXT PRIMARY KEY,
            extraction_id TEXT NOT NULL,
            source_photo_hash TEXT NOT NULL,
            row_index INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            kind TEXT NOT NULL,
            predicted_label TEXT NOT NULL,
            predicted_conf REAL NOT NULL,
            corrected_label TEXT NOT NULL,
            in_14_classes INTEGER NOT NULL,
            crop_path TEXT NOT NULL,
            status TEXT NOT NULL,
            rejection_reason TEXT,
            model_version TEXT,
            notes TEXT
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_fb_status ON feedback_samples (status, in_14_classes)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_fb_hash ON feedback_samples (source_photo_hash)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_fb_dedup ON feedback_samples (extraction_id, row_index, kind)"
    )
    conn.commit()
    return conn


def compute_photo_hash(image_bytes: bytes) -> str:
    """Menghitung SHA-256 isi foto untuk group split anti-leakage."""
    return hashlib.sha256(image_bytes).hexdigest()


def map_qty_to_14_class(qty: Any) -> Tuple[str, bool]:
    """Memetakan kuantitas ke kelas 1..5, atau menandai di luar ruang 14 kelas."""
    try:
        qty_int = int(qty)
    except (TypeError, ValueError):
        clean = str(qty or "").strip()
        return clean or "unknown_qty", False
    if 1 <= qty_int <= 5:
        return str(qty_int), True
    return str(qty_int), False


def map_menu_to_14_class(
    menu_code: Optional[str] = None,
    menu_name: Optional[str] = None,
) -> Tuple[str, bool]:
    """
    Memetakan kode/nama menu koreksi ke salah satu 8 kelas menu resmi + 'unknown'.
    Jika menu berada di luar 8 menu resmi (mis. menu baru warung), in_14_classes=False.
    """
    probes = [p.strip() for p in (menu_code or "", menu_name or "") if p and p.strip()]
    for probe in probes:
        norm = re.sub(r"\s+", " ", probe.lower())
        if norm == "unknown":
            return "unknown", True
        if norm in _CANONICAL_MENU_BY_LOWER:
            return _CANONICAL_MENU_BY_LOWER[norm], True
        if norm in _LEGACY_MENU_CODE_MAP:
            return _LEGACY_MENU_CODE_MAP[norm], True
        matched_spec = lookup_menu_by_code_or_name(norm, specs=_OFFICIAL_SPECS)
        if matched_spec is not None and matched_spec.code in MENU_14_CLASSES:
            return matched_spec.code, True

    fallback = probes[0] if probes else "out_of_scope_menu"
    return fallback, False


def resolve_label_scope(kind: str, label: str) -> Tuple[str, bool]:
    """Menormalisasi label manual saat kurasi dan mengecek apakah masuk 14 kelas resmi."""
    clean = re.sub(r"\s+", " ", (label or "").strip())
    if not clean:
        return "", False
    if clean.lower() == "unknown":
        return "unknown", True
    if kind == "qty":
        return map_qty_to_14_class(clean)
    if kind == "unknown_candidate":
        if clean.lower() in _CANONICAL_MENU_BY_LOWER or clean.lower() in _LEGACY_MENU_CODE_MAP:
            return map_menu_to_14_class(menu_name=clean)
        if clean in QTY_14_CLASSES:
            return clean, True
        return ("unknown", True) if clean.lower() == "unknown" else (clean, False)
    return map_menu_to_14_class(menu_code=clean, menu_name=clean)


def cleanup_old_snapshots(staging_dir: Optional[Path] = None) -> int:
    """Membersihkan arsip snapshot foto sementara yang melewati TTL atau batas jumlah maksimum."""
    root = resolve_staging_dir(staging_dir) / "_snapshots"
    if not root.exists():
        return 0

    ttl_hours = max(1, int(settings.FEEDBACK_SNAPSHOT_TTL_HOURS))
    max_count = max(1, int(settings.FEEDBACK_SNAPSHOT_MAX_COUNT))
    cutoff = _utc_now() - timedelta(hours=ttl_hours)

    entries: List[Tuple[float, Path]] = []
    removed = 0
    for item in root.iterdir():
        if not item.is_dir():
            continue
        mtime = item.stat().st_mtime
        created_dt = datetime.fromtimestamp(mtime, tz=timezone.utc)
        if created_dt < cutoff:
            shutil.rmtree(item, ignore_errors=True)
            removed += 1
        else:
            entries.append((mtime, item))

    if len(entries) > max_count:
        entries.sort(key=lambda pair: pair[0])
        excess = len(entries) - max_count
        for _, old_dir in entries[:excess]:
            shutil.rmtree(old_dir, ignore_errors=True)
            removed += 1
    return removed


def save_extraction_snapshot(
    extraction_id: str,
    source_photo_hash: str,
    image_bytes: Optional[bytes] = None,
    deskewed_image: Optional[np.ndarray] = None,
    rows: Optional[List[Dict[str, Any]]] = None,
    staging_dir: Optional[Path] = None,
) -> Optional[Path]:
    """
    Menyimpan arsip snapshot gambar ter-deskew dan metadata baris OCR sementara
    agar koreksi kasir dapat memotong crop yang konsisten tanpa menyimpan base64 di browser.
    """
    if not extraction_id:
        return None

    img = deskewed_image
    if img is None and image_bytes:
        img = decode_image_bytes(image_bytes)
    if img is None or img.size == 0:
        return None

    base = resolve_staging_dir(staging_dir)
    cleanup_old_snapshots(base)

    snap_dir = base / "_snapshots" / extraction_id
    snap_dir.mkdir(parents=True, exist_ok=True)
    img_path = snap_dir / "deskewed.png"
    cv2.imwrite(str(img_path), img)

    manifest = {
        "extraction_id": extraction_id,
        "source_photo_hash": source_photo_hash,
        "created_at": _utc_iso(),
        "image_shape": [int(img.shape[0]), int(img.shape[1])],
        "rows": rows or [],
    }
    (snap_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return snap_dir


def _load_snapshot(
    extraction_id: str,
    staging_dir: Optional[Path] = None,
) -> Tuple[Optional[np.ndarray], Dict[str, Any]]:
    snap_dir = resolve_staging_dir(staging_dir) / "_snapshots" / extraction_id
    manifest_path = snap_dir / "manifest.json"
    img_path = snap_dir / "deskewed.png"
    if not manifest_path.exists() or not img_path.exists():
        return None, {}
    img = cv2.imread(str(img_path), cv2.IMREAD_COLOR)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    return img, manifest


def _extract_and_save_crop(
    img: np.ndarray,
    bbox: Optional[List[int]],
    pad: int,
    out_path: Path,
) -> bool:
    if img is None or img.size == 0 or not bbox or len(bbox) != 4:
        return False
    h_img, w_img = img.shape[:2]
    bx, by, bw, bh = [int(round(v)) for v in bbox]
    if bw < 2 or bh < 2:
        return False
    y1 = max(0, by - pad)
    y2 = min(h_img, by + bh + pad)
    x1 = max(0, bx - pad)
    x2 = min(w_img, bx + bw + pad)
    patch = img[y1:y2, x1:x2]
    if patch.size == 0 or patch.shape[0] < 2 or patch.shape[1] < 2:
        return False

    pil_norm = normalize_crop_for_ocr(patch)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil_norm.save(out_path, format="PNG")
    return True


def _row_to_sample_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "sample_id": row["sample_id"],
        "extraction_id": row["extraction_id"],
        "source_photo_hash": row["source_photo_hash"],
        "row_index": row["row_index"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "kind": row["kind"],
        "predicted_label": row["predicted_label"],
        "predicted_conf": float(row["predicted_conf"]),
        "corrected_label": row["corrected_label"],
        "in_14_classes": bool(row["in_14_classes"]),
        "crop_path": row["crop_path"],
        "status": row["status"],
        "rejection_reason": row["rejection_reason"],
        "model_version": row["model_version"],
        "notes": row["notes"],
    }


def _upsert_sample(
    conn: sqlite3.Connection,
    *,
    extraction_id: str,
    source_photo_hash: str,
    row_index: Optional[int],
    kind: str,
    predicted_label: str,
    predicted_conf: float,
    corrected_label: str,
    in_14_classes: bool,
    crop_rel_path: str,
    status: str,
    rejection_reason: Optional[str] = None,
    notes: Optional[str] = None,
) -> Dict[str, Any]:
    now = _utc_iso()
    existing = None
    if row_index is not None:
        existing = conn.execute(
            """
            SELECT * FROM feedback_samples
            WHERE extraction_id = ? AND row_index = ? AND kind = ? AND status != 'trained'
            """,
            (extraction_id, int(row_index), kind),
        ).fetchone()

    if existing is not None:
        sample_id = existing["sample_id"]
        conn.execute(
            """
            UPDATE feedback_samples
            SET updated_at = ?, predicted_label = ?, predicted_conf = ?,
                corrected_label = ?, in_14_classes = ?, crop_path = ?,
                status = ?, rejection_reason = ?, notes = ?
            WHERE sample_id = ?
            """,
            (
                now,
                predicted_label,
                float(predicted_conf),
                corrected_label,
                int(in_14_classes),
                crop_rel_path,
                status,
                rejection_reason,
                notes,
                sample_id,
            ),
        )
    else:
        sample_id = f"fb_{uuid.uuid4().hex[:12]}"
        conn.execute(
            """
            INSERT INTO feedback_samples (
                sample_id, extraction_id, source_photo_hash, row_index,
                created_at, updated_at, kind, predicted_label, predicted_conf,
                corrected_label, in_14_classes, crop_path, status,
                rejection_reason, model_version, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
            """,
            (
                sample_id,
                extraction_id,
                source_photo_hash,
                row_index,
                now,
                now,
                kind,
                predicted_label,
                float(predicted_conf),
                corrected_label,
                int(in_14_classes),
                crop_rel_path,
                status,
                rejection_reason,
                notes,
            ),
        )
    row = conn.execute("SELECT * FROM feedback_samples WHERE sample_id = ?", (sample_id,)).fetchone()
    return _row_to_sample_dict(row)


def ingest_feedback_corrections(
    extraction_id: str,
    corrections: List[Dict[str, Any]],
    source_photo_hash: Optional[str] = None,
    staging_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Memproses diff koreksi kasir dari UI Review menjadi kandidat crop di feedback_staging.
    - Koreksi qty/menu -> crop qty (pad=3) dan/atau crop item (pad=4) ter-normalisasi 128x64.
    - Hapus baris (deleted_noise) -> kandidat kelas 'unknown'.
    - Koreksi di luar 14 kelas resmi -> disimpan berstatus 'archived_out_of_scope'.
    """
    base = resolve_staging_dir(staging_dir)
    img, manifest = _load_snapshot(extraction_id, staging_dir=base)
    if img is None:
        raise FileNotFoundError(
            f"Snapshot ekstraksi '{extraction_id}' tidak ditemukan atau sudah kedaluwarsa."
        )

    resolved_hash = (source_photo_hash or manifest.get("source_photo_hash") or "").strip()
    if not resolved_hash:
        resolved_hash = hashlib.sha256(extraction_id.encode("utf-8")).hexdigest()

    manifest_rows: Dict[int, Dict[str, Any]] = {}
    for idx, row_meta in enumerate(manifest.get("rows") or []):
        r_idx = row_meta.get("row_index") if "row_index" in row_meta else idx
        if r_idx is None:
            continue
        manifest_rows[int(r_idx)] = row_meta

    saved_samples: List[Dict[str, Any]] = []
    skipped_items: List[Dict[str, Any]] = []

    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            for item in corrections:
                action = str(item.get("action_type") or "corrected").strip().lower()
                raw_row_idx = item.get("row_index")
                if raw_row_idx is None:
                    skipped_items.append({"reason": "missing_row_index", "item": item})
                    continue

                row_idx = int(raw_row_idx)
                snap_row = manifest_rows.get(row_idx, {})
                row_bbox = item.get("bbox") or snap_row.get("bbox")
                qty_bbox = item.get("qty_bbox") if item.get("qty_bbox") is not None else snap_row.get("qty_bbox")
                item_bbox = item.get("item_bbox") or snap_row.get("item_bbox") or row_bbox

                pred_qty = item.get("predicted_qty") if item.get("predicted_qty") is not None else snap_row.get("predicted_qty")
                pred_item = str(
                    item.get("predicted_item")
                    or snap_row.get("predicted_item")
                    or snap_row.get("teks_mentah_ocr")
                    or ""
                ).strip()
                pred_menu_code = item.get("predicted_menu_code") or snap_row.get("predicted_menu_code")
                ocr_conf = float(item.get("ocr_confidence") if item.get("ocr_confidence") is not None else snap_row.get("ocr_confidence", 0.0))
                qty_conf = float(item.get("qty_confidence") if item.get("qty_confidence") is not None else (snap_row.get("qty_confidence") or ocr_conf))
                item_conf = float(item.get("item_confidence") if item.get("item_confidence") is not None else (snap_row.get("item_confidence") or ocr_conf))

                if action == "deleted_noise":
                    crop_bbox = row_bbox or item_bbox
                    temp_id = uuid.uuid4().hex[:10]
                    rel_path = f"crops/{extraction_id}_r{row_idx}_unk_{temp_id}.png"
                    if not _extract_and_save_crop(img, crop_bbox, pad=4, out_path=base / rel_path):
                        skipped_items.append({"row_index": row_idx, "reason": "invalid_unknown_crop"})
                        continue
                    saved = _upsert_sample(
                        conn,
                        extraction_id=extraction_id,
                        source_photo_hash=resolved_hash,
                        row_index=row_idx,
                        kind="unknown_candidate",
                        predicted_label=pred_menu_code or pred_item or "unknown",
                        predicted_conf=ocr_conf,
                        corrected_label="unknown",
                        in_14_classes=True,
                        crop_rel_path=rel_path,
                        status="pending",
                        notes=item.get("notes"),
                    )
                    saved_samples.append(saved)
                    continue

                # Action: corrected
                corr_qty = item.get("corrected_qty")
                corr_menu_code = item.get("corrected_menu_code")
                corr_menu_name = item.get("corrected_menu_name")
                qty_changed = (
                    corr_qty is not None
                    and pred_qty is not None
                    and int(corr_qty) != int(pred_qty)
                )

                # Cek perubahan menu (termasuk baris Tertolak / matched=False yang kini dipetakan kasir)
                target_label, target_in_14 = map_menu_to_14_class(
                    menu_code=corr_menu_code,
                    menu_name=corr_menu_name,
                )
                pred_norm_code, _ = map_menu_to_14_class(
                    menu_code=pred_menu_code,
                    menu_name=pred_item,
                )
                has_menu_correction = bool(corr_menu_code or corr_menu_name)
                was_unmatched = snap_row.get("matched") is False or pred_menu_code is None
                menu_changed = has_menu_correction and (
                    was_unmatched or target_label != pred_norm_code
                )

                if qty_changed:
                    if qty_bbox is None:
                        skipped_items.append({"row_index": row_idx, "reason": "missing_qty_bbox"})
                    else:
                        qty_lbl, qty_in_14 = map_qty_to_14_class(corr_qty)
                        temp_id = uuid.uuid4().hex[:10]
                        rel_path = f"crops/{extraction_id}_r{row_idx}_qty_{temp_id}.png"
                        if _extract_and_save_crop(img, qty_bbox, pad=3, out_path=base / rel_path):
                            saved = _upsert_sample(
                                conn,
                                extraction_id=extraction_id,
                                source_photo_hash=resolved_hash,
                                row_index=row_idx,
                                kind="qty",
                                predicted_label=str(pred_qty),
                                predicted_conf=qty_conf,
                                corrected_label=qty_lbl,
                                in_14_classes=qty_in_14,
                                crop_rel_path=rel_path,
                                status="pending" if qty_in_14 else "archived_out_of_scope",
                                rejection_reason=None if qty_in_14 else "out_of_14_classes_qty",
                                notes=item.get("notes"),
                            )
                            saved_samples.append(saved)
                        else:
                            skipped_items.append({"row_index": row_idx, "reason": "invalid_qty_crop"})

                if menu_changed:
                    temp_id = uuid.uuid4().hex[:10]
                    rel_path = f"crops/{extraction_id}_r{row_idx}_item_{temp_id}.png"
                    if _extract_and_save_crop(img, item_bbox, pad=4, out_path=base / rel_path):
                        saved = _upsert_sample(
                            conn,
                            extraction_id=extraction_id,
                            source_photo_hash=resolved_hash,
                            row_index=row_idx,
                            kind="item",
                            predicted_label=str(pred_menu_code or pred_item or "unknown"),
                            predicted_conf=item_conf,
                            corrected_label=target_label,
                            in_14_classes=target_in_14,
                            crop_rel_path=rel_path,
                            status="pending" if target_in_14 else "archived_out_of_scope",
                            rejection_reason=None if target_in_14 else "out_of_14_classes_menu",
                            notes=item.get("notes"),
                        )
                        saved_samples.append(saved)
                    else:
                        skipped_items.append({"row_index": row_idx, "reason": "invalid_item_crop"})

                if not qty_changed and not menu_changed:
                    skipped_items.append({"row_index": row_idx, "reason": "no_diff_detected"})

            conn.commit()
        finally:
            conn.close()

    return {
        "saved_count": len(saved_samples),
        "skipped_count": len(skipped_items),
        "saved_samples": saved_samples,
        "skipped": skipped_items,
        "summary": get_staging_summary(staging_dir=base),
    }


def get_staging_summary(staging_dir: Optional[Path] = None) -> Dict[str, Any]:
    """Mengembalikan ringkasan statistik sampel feedback_staging & status kesiapan retrain."""
    base = resolve_staging_dir(staging_dir)
    threshold = max(1, int(settings.FEEDBACK_RETRAIN_THRESHOLD))
    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            rows = conn.execute(
                "SELECT status, in_14_classes, COUNT(*) AS cnt FROM feedback_samples GROUP BY status, in_14_classes"
            ).fetchall()
            counts = {
                "pending": 0,
                "approved": 0,
                "rejected": 0,
                "archived_out_of_scope": 0,
                "trained": 0,
            }
            approved_trainable = 0
            total = 0
            for r in rows:
                st = str(r["status"])
                cnt = int(r["cnt"])
                total += cnt
                if st in counts:
                    counts[st] += cnt
                if st == "approved" and int(r["in_14_classes"]) == 1:
                    approved_trainable += cnt

            uniq_row = conn.execute(
                "SELECT COUNT(DISTINCT source_photo_hash) AS uniq FROM feedback_samples WHERE status = 'approved' AND in_14_classes = 1"
            ).fetchone()
            unique_photos_approved = int(uniq_row["uniq"]) if uniq_row else 0
        finally:
            conn.close()

    return {
        **counts,
        "total": total,
        "approved_trainable": approved_trainable,
        "unique_photos_approved": unique_photos_approved,
        "retrain_threshold": threshold,
        "ready_to_retrain": approved_trainable >= threshold,
    }


def list_staging_samples(
    status: Optional[str] = None,
    kind: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    staging_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Mengembalikan daftar sampel feedback_staging terurut dari yang terbaru."""
    base = resolve_staging_dir(staging_dir)
    clauses: List[str] = []
    params: List[Any] = []
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if kind and kind != "all":
        clauses.append("kind = ?")
        params.append(kind)
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            total_row = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM feedback_samples {where_sql}",
                params,
            ).fetchone()
            total = int(total_row["cnt"]) if total_row else 0
            rows = conn.execute(
                f"""
                SELECT * FROM feedback_samples
                {where_sql}
                ORDER BY created_at DESC, sample_id DESC
                LIMIT ? OFFSET ?
                """,
                [*params, int(limit), int(offset)],
            ).fetchall()
        finally:
            conn.close()

    return {
        "total": total,
        "samples": [_row_to_sample_dict(r) for r in rows],
    }


def get_sample(sample_id: str, staging_dir: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    base = resolve_staging_dir(staging_dir)
    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            row = conn.execute(
                "SELECT * FROM feedback_samples WHERE sample_id = ?",
                (sample_id,),
            ).fetchone()
            return _row_to_sample_dict(row) if row else None
        finally:
            conn.close()


def get_sample_crop_path(sample_id: str, staging_dir: Optional[Path] = None) -> Optional[Path]:
    base = resolve_staging_dir(staging_dir).resolve()
    sample = get_sample(sample_id, staging_dir=base)
    if not sample:
        return None
    candidate = (base / sample["crop_path"]).resolve()
    if base not in candidate.parents or not candidate.exists():
        return None
    return candidate


def curate_sample(
    sample_id: str,
    status: str,
    rejection_reason: Optional[str] = None,
    corrected_label: Optional[str] = None,
    staging_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Mengubah status kurasi sampel ('approved' / 'rejected' / 'pending' / 'archived_out_of_scope')."""
    if status not in VALID_SAMPLE_STATUSES - {"trained"}:
        raise ValueError(f"Status kurasi tidak valid: {status}")

    base = resolve_staging_dir(staging_dir)
    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            row = conn.execute(
                "SELECT * FROM feedback_samples WHERE sample_id = ?",
                (sample_id,),
            ).fetchone()
            if row is None:
                raise KeyError(f"Sampel '{sample_id}' tidak ditemukan.")

            next_label = row["corrected_label"]
            next_in_14 = bool(row["in_14_classes"])
            if corrected_label is not None and corrected_label.strip():
                next_label, next_in_14 = resolve_label_scope(row["kind"], corrected_label)

            if status == "approved" and not next_in_14:
                raise ValueError(
                    f"Label '{next_label}' berada di luar 14 kelas resmi CNN dan tidak dapat di-approve untuk training."
                )

            reason = rejection_reason if status in {"rejected", "archived_out_of_scope"} else None
            conn.execute(
                """
                UPDATE feedback_samples
                SET status = ?, rejection_reason = ?, corrected_label = ?, in_14_classes = ?, updated_at = ?
                WHERE sample_id = ?
                """,
                (status, reason, next_label, int(next_in_14), _utc_iso(), sample_id),
            )
            conn.commit()
            updated = conn.execute(
                "SELECT * FROM feedback_samples WHERE sample_id = ?",
                (sample_id,),
            ).fetchone()
            return _row_to_sample_dict(updated)
        finally:
            conn.close()


def mark_samples_trained(
    sample_ids: Iterable[str],
    model_version: str,
    staging_dir: Optional[Path] = None,
) -> int:
    """Menandai sampel approved yang sudah masuk batch retrain menjadi status 'trained'."""
    ids = [sid for sid in sample_ids if sid]
    if not ids:
        return 0
    base = resolve_staging_dir(staging_dir)
    now = _utc_iso()
    with _DB_LOCK:
        conn = _connect_db(base)
        try:
            placeholders = ",".join("?" for _ in ids)
            cur = conn.execute(
                f"""
                UPDATE feedback_samples
                SET status = 'trained', model_version = ?, updated_at = ?
                WHERE sample_id IN ({placeholders}) AND status = 'approved'
                """,
                [model_version, now, *ids],
            )
            conn.commit()
            return int(cur.rowcount)
        finally:
            conn.close()
