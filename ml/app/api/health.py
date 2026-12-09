"""Endpoint health check untuk layanan ML/AI lokal."""

from fastapi import APIRouter
from app.core.catalog import get_official_menu_specs
from app.core.config import settings
from app.classifier.intent_service import get_intent_classifier
from app.classifier.sentiment_service import get_sentiment_classifier
from app.ocr.ocr_service import get_ocr_service

router = APIRouter()


@router.get("")
async def health_check():
    """Mengembalikan status kesehatan service serta kesiapan model lokal."""
    ocr_ready = False
    intent_ready = False
    sentiment_ready = False

    try:
        get_ocr_service()
        ocr_ready = True
    except Exception:
        ocr_ready = False

    try:
        get_intent_classifier()
        intent_ready = True
    except Exception:
        intent_ready = False

    try:
        get_sentiment_classifier()
        sentiment_ready = True
    except Exception:
        sentiment_ready = False

    return {
        "status": "healthy" if (ocr_ready and intent_ready) else "degraded",
        "ocr_engine": "custom_ocr_local",
        "api_key_enforced": settings.is_api_key_enforced(),
        "models": {
            "ocr_ready": ocr_ready,
            "intent_ready": intent_ready,
            "sentiment_ready": sentiment_ready,
        },
        "catalog_count": len(get_official_menu_specs()),
    }
