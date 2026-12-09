"""Endpoint health check untuk layanan ML/AI lokal."""

from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from app.core.catalog import get_official_menu_specs
from app.core.config import settings
from app.classifier.intent_service import get_intent_classifier
from app.classifier.sentiment_service import get_sentiment_classifier
from app.ocr.ocr_service import get_ocr_service
from app.rag.vector_store import get_rag_store

router = APIRouter()


@router.get("")
async def health_check():
    """Mengembalikan status kesehatan service serta kesiapan model lokal."""
    ocr_ready = False
    intent_ready = False
    sentiment_ready = False
    rag_ready = False
    rag_info = {"vector_db": "faiss", "embedding_backend": "uninitialized", "chunk_count": 0}

    try:
        await run_in_threadpool(get_ocr_service)
        ocr_ready = True
    except Exception:
        ocr_ready = False

    try:
        await run_in_threadpool(get_intent_classifier)
        intent_ready = True
    except Exception:
        intent_ready = False

    try:
        await run_in_threadpool(get_sentiment_classifier)
        sentiment_ready = True
    except Exception:
        sentiment_ready = False

    try:
        rag_info = await run_in_threadpool(get_rag_store().ensure_index)
        rag_ready = bool(rag_info.get("ready", False))
    except Exception:
        rag_ready = False

    return {
        "status": "healthy" if (ocr_ready and intent_ready) else "degraded",
        "ocr_engine": "custom_ocr_local",
        "api_key_enforced": settings.is_api_key_enforced(),
        "models": {
            "ocr_ready": ocr_ready,
            "intent_ready": intent_ready,
            "sentiment_ready": sentiment_ready,
            "rag_ready": rag_ready,
        },
        "rag": {
            "vector_db": rag_info.get("vector_db", "faiss"),
            "embedding_backend": rag_info.get("embedding_backend", "uninitialized"),
            "chunk_count": rag_info.get("chunk_count", 0),
        },
        "catalog_count": len(get_official_menu_specs()),
    }
