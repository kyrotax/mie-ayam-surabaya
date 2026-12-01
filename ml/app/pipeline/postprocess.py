"""
Post-Processing Nota 100% Lokal (Normalisasi Alias, Pencocokan Katalog Web/Prisma, & Kalkulasi Total).
"""

from typing import Any, Dict, List, Optional

from app.matching.normalize import normalize_payment_method
from app.ocr.rule_fallback import parse_recap_locally


def postprocess_extraction(
    extracted_items: List[Dict[str, Any]],
    raw_text: str,
    tanggal: str = "2026-11-19",
    default_payment: str = "Tunai",
    menu_catalog: Optional[Any] = None,
) -> Dict[str, Any]:
    """
    Menjalankan normalisasi & pencocokan menu 100% secara lokal terhadap katalog resmi/tersinkron.
    Bila extracted_items kosong, mengembalikan items=[], grand_total=0, perlu_tinjauan_manual=True.
    """
    clean_default_pay = normalize_payment_method(default_payment, default="Tunai")
    if not extracted_items and not (raw_text or "").strip():
        return parse_recap_locally(
            [],
            tanggal=tanggal,
            default_payment=clean_default_pay,
            raw_text="",
            menu_catalog=menu_catalog,
        )

    return parse_recap_locally(
        extracted_items,
        tanggal=tanggal,
        default_payment=clean_default_pay,
        raw_text=raw_text,
        menu_catalog=menu_catalog,
    )
