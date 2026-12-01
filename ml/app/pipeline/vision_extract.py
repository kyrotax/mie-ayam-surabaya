"""Stage 1 ekstraksi teks mentah 100% lokal menggunakan Custom OCR PyTorch + OpenCV."""

from typing import Any, Dict


def run_vision_extraction(image_bytes: bytes) -> Dict[str, Any]:
    """
    Menjalankan Stage 1 ekstraksi nota kolom kiri dengan model Custom OCR lokal.
    """
    from app.ocr.ocr_service import get_ocr_service

    ocr = get_ocr_service()
    return ocr.extract_raw_rows(image_bytes, include_deskewed_image=True)
