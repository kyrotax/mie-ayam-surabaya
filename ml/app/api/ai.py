"""Router AI Capstone (/api/v1/ai/*): OCR Recap 100% Lokal, Sync Katalog, & Chatbot Intent."""

from datetime import date
import json
from pathlib import Path
import re
from typing import Optional
import uuid
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from app.classifier.intent_service import get_intent_classifier
from app.classifier.normalize import normalize_text
from app.classifier.sentiment_service import get_sentiment_classifier
from app.core.auth import verify_api_key
from app.core.catalog import (
    get_official_menu_specs,
    load_catalog_from_prisma_sqlite,
    set_synced_catalog,
)
from app.ocr.ocr_service import reload_ocr_service
from app.pipeline.feedback_staging import (
    compute_photo_hash,
    curate_sample,
    get_sample_crop_path,
    get_staging_summary,
    ingest_feedback_corrections,
    list_staging_samples,
    save_extraction_snapshot,
)
from app.pipeline.gemini_fallback import maybe_apply_gemini_fallback
from app.pipeline.postprocess import postprocess_extraction
from app.pipeline.recommendation_service import generate_weekly_recommendations
from app.pipeline.vision_extract import run_vision_extraction
from app.schemas.order import (
    CatalogSyncItem,
    CatalogSyncRequest,
    CatalogSyncResponse,
    ChatRequest,
    ChatResponse,
    FeedbackSampleCurateRequest,
    FeedbackSampleItem,
    FeedbackStagingSamplesResponse,
    FeedbackStagingSubmitRequest,
    FeedbackStagingSubmitResponse,
    FeedbackStagingSummaryResponse,
    OcrRecapResponse,
    RecommendationRequest,
    RecommendationResponse,
    ReloadModelRequest,
    ReloadModelResponse,
    SentimentBatchItem,
    SentimentBatchRequest,
    SentimentBatchResponse,
    SentimentRequest,
    SentimentResponse,
)

router = APIRouter()

_GREETING_KEYWORDS = (
    "halo", "hai", "pagi", "siang", "sore", "malam", "assalamualaikum",
    "waalaikumsalam", "permisi", "terima kasih", "makasih", "suwun", "nuwun",
    "salam kenal", "noted", "siap", "oke",
)
_DOMAIN_KEYWORDS = (
    "mie", "ayam", "pangsit", "bakso", "komplit", "ceker", "teh", "teler", "jeruk", "mineral", "aqua",
    "ma", "mp", "mb", "mk", "map", "mab", "mak", "menu", "porsi", "porsinya", "pesen", "pesan", "pesanan", "order",
    "buka", "bukak", "tutup", "libur", "prei", "jam", "lokasi", "alamat", "warung", "toko", "tempat",
    "gofood", "grabfood", "shopeefood", "gojek", "grab", "wa", "whatsapp", "halal", "kuah", "kuahnya",
    "sambal", "sambel", "keluhan", "komplain", "rego", "regane", "piro", "qris", "delivery", "ongkir",
    "takeaway", "booking", "reservasi", "dinein", "dine in", "parkir", "mushola", "musholla",
    "toilet", "sawi", "kecap", "topping", "mangkok", "kembalian", "struk", "nota", "catering",
    "cabang", "antrian", "antrean", "potongan harga", "diskon", "promo",
    "pelayanan", "pelayan", "kasir", "driver", "rasa", "rasanya", "makanan", "minuman",
    "lembek", "basi", "keasinan", "asin", "hambar",
    "kotor", "lalat", "rambut", "tumpah", "bocor", "ketukar", "keliru", "meja", "kursi",
)
_OOT_KEYWORDS = (
    "saham", "crypto", "bitcoin", "politik", "presiden", "pemilu", "pilkada", "gubernur", "walikota",
    "menteri", "cuaca", "hujan", "mendung", "banjir", "suhu udara", "bmkg", "panasnya", "gerah",
    "sumuk", "terik", "macet", "jalanan", "lalu lintas", "bola", "sepak bola",
    "persebaya", "timnas", "liga", "piala dunia", "film", "coding", "python", "javascript", "html",
    "css", "mysql", "docker", "excel", "vlookup", "api rest", "matematika", "pr sekolah", "dollar",
    "dolar", "kurs", "emas", "antam", "beasiswa", "lpdp", "cpns", "wisata", "kereta api",
    "tata surya", "planet", "gerhana", "arti mimpi", "puisi", "dongeng", "pantun", "shio", "togel",
)
_STRONG_OOT_PHRASES = (
    "resep rahasia", "bumbu rahasia", "cara bikin mie", "cara bikin kuah",
    "lowongan kerja", "loker", "pinjam seratus", "pinjam uang", "pinjam duit",
    "ramalan cuaca", "prakiraan cuaca",
)


def _compile_keyword_pattern(keywords: tuple[str, ...]) -> re.Pattern[str]:
    escaped = sorted((re.escape(kw) for kw in keywords), key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(escaped) + r")\b")


_GREETING_PATTERN = _compile_keyword_pattern(_GREETING_KEYWORDS)
_DOMAIN_PATTERN = _compile_keyword_pattern(_DOMAIN_KEYWORDS)
_OOT_PATTERN = _compile_keyword_pattern(_OOT_KEYWORDS)
_STRONG_OOT_PATTERN = _compile_keyword_pattern(_STRONG_OOT_PHRASES)
_OPERATIONAL_HINT_PATTERN = _compile_keyword_pattern(
    ("jam", "buka", "bukak", "tutup", "libur", "prei", "lokasi", "alamat")
)
_OOT_QUESTION_HINT_PATTERN = _compile_keyword_pattern(
    ("apa manfaat", "kenapa", "berapa", "siapa", "dimana", "kapan", "gimana", "bagaimana", "tolong buatkan", "rekomendasi", "cara")
)


def _is_out_of_topic(message: str) -> bool:
    """Mendeteksi pertanyaan di luar konteks bisnis Mie Ayam Surabaya (anti-OOT guardrail)."""
    lower_msg = message.lower()
    norm_msg = normalize_text(message)
    if _STRONG_OOT_PATTERN.search(lower_msg) or (norm_msg and _STRONG_OOT_PATTERN.search(norm_msg)):
        return True
    has_oot = bool(_OOT_PATTERN.search(lower_msg) or (norm_msg and _OOT_PATTERN.search(norm_msg)))
    has_domain = bool(_DOMAIN_PATTERN.search(lower_msg) or (norm_msg and _DOMAIN_PATTERN.search(norm_msg)))
    return has_oot and not has_domain


def _format_menu_list_reply() -> str:
    specs = get_official_menu_specs()
    lines = [f"- {item.name} ({item.code}): Rp{item.price:,}".replace(",", ".") for item in specs]
    return "\n".join(lines)


def _build_chat_reply(intent: str, message: str) -> tuple[str, bool, list[str]]:
    """
    Menghasilkan balasan chatbot terstruktur sementara (RAG stub) berdasarkan 5 kelas intent kanonik.
    """
    lower_msg = message.lower()

    if intent == "keluhan":
        return (
            "Mohon maaf atas ketidaknyamanannya, Kak. Keluhan Kakak sudah kami catat dan segera "
            "kami teruskan langsung ke pemilik Mie Ayam Surabaya agar cepat ditindaklanjuti.",
            True,
            ["escalation_policy.md"],
        )

    if intent == "pemesanan":
        return (
            "Halo Kak! Untuk pemesanan Mie Ayam Surabaya, Kakak bisa kirim format order lewat WhatsApp "
            "(nama, daftar menu & jumlah, serta metode ambil/antar) atau pesan langsung melalui GoFood/GrabFood/ShopeeFood.",
            False,
            ["order_guide.md", "menu_catalog.md"],
        )

    if intent == "operasional":
        return (
            "Halo Kak! Mie Ayam Surabaya buka setiap hari pukul 09.00 - 21.00 WIB di "
            "Jl. Raya Taman Pinang Indah, Sidoarjo. Silakan hubungi WhatsApp resmi kami bila ingin memastikan ketersediaan tempat atau jadwal hari ini.",
            False,
            ["operational_hours.md"],
        )

    if intent == "tanya_produk":
        if _OPERATIONAL_HINT_PATTERN.search(lower_msg):
            return (
                "Halo Kak! Mie Ayam Surabaya buka setiap hari pukul 09.00 - 21.00 WIB di "
                "Jl. Raya Taman Pinang Indah, Sidoarjo. Berikut daftar menu resmi kami:\n"
                f"{_format_menu_list_reply()}",
                False,
                ["operational_hours.md", "menu_catalog.md"],
            )
        return (
            "Halo Kak! Berikut daftar menu resmi Mie Ayam Surabaya beserta harganya:\n"
            f"{_format_menu_list_reply()}\nSilakan kabari jika ingin memesan ya Kak!",
            False,
            ["menu_catalog.md"],
        )

    # Intent 'oot' (termasuk alias historis 'lainnya'): bedakan sapaan ramah vs anti-OOT guardrail
    norm_msg = normalize_text(message)
    has_greeting = bool(
        _GREETING_PATTERN.search(lower_msg) or (norm_msg and _GREETING_PATTERN.search(norm_msg))
    )
    has_question_hint = bool(
        _OOT_QUESTION_HINT_PATTERN.search(lower_msg)
        or (norm_msg and _OOT_QUESTION_HINT_PATTERN.search(norm_msg))
    )
    if (
        has_greeting
        and not has_question_hint
        and not _is_out_of_topic(message)
        and len(lower_msg.split()) <= 8
    ):
        return (
            "Halo Kak! Selamat datang di Mie Ayam Surabaya. Ada yang bisa dibantu terkait daftar menu, "
            "harga, jam operasional, atau cara pemesanan?",
            False,
            ["greeting_template.md"],
        )

    return (
        "Maaf Kak, asisten ini khusus melayani informasi seputar Mie Ayam Surabaya (daftar menu, harga, "
        "jam operasional, lokasi, dan pemesanan). Jika ada pertanyaan di luar topik tersebut, mohon maaf kami belum bisa membantu.",
        False,
        ["guardrail_policy.md"],
    )


def _parse_catalog_form_param(catalog_raw: Optional[str]) -> Optional[list]:
    if not catalog_raw or not catalog_raw.strip():
        return None
    try:
        parsed = json.loads(catalog_raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Parameter catalog bukan JSON valid: {exc}",
        ) from exc

    if isinstance(parsed, dict) and isinstance(parsed.get("items"), list):
        return parsed["items"]
    if isinstance(parsed, list):
        return parsed
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Parameter catalog harus berupa array item menu atau objek {items: [...]}.",
    )


@router.post("/catalog/sync", response_model=CatalogSyncResponse, dependencies=[Depends(verify_api_key)])
async def sync_catalog(payload: CatalogSyncRequest):
    """Menyinkronkan katalog menu & harga aktual dari Web Next.js/Prisma ke engine matching ML."""
    source = "payload"
    if payload.from_prisma:
        db_path = Path(payload.prisma_db_path) if payload.prisma_db_path else None
        prisma_specs = load_catalog_from_prisma_sqlite(db_path=db_path)
        if not prisma_specs:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Database SQLite Prisma tidak ditemukan atau belum memiliki item menu.",
            )
        specs = set_synced_catalog(
            {
                "id": s.id,
                "code": s.code,
                "name": s.name,
                "category": s.category,
                "price": s.price,
                "aliases": list(s.aliases),
                "isAvailable": True,
            }
            for s in prisma_specs
        )
        source = "prisma_sqlite"
    elif payload.items is not None:
        specs = set_synced_catalog(item.model_dump() for item in payload.items)
        source = "web_payload"
    else:
        specs = set_synced_catalog(None)
        source = "default_reset"

    return CatalogSyncResponse(
        status="success",
        source=source,
        catalog_count=len(specs),
        items=[
            CatalogSyncItem(
                id=s.id,
                code=s.code,
                name=s.name,
                category=s.category,
                price=s.price,
                aliases=list(s.aliases),
                isAvailable=True,
            )
            for s in specs
        ],
    )


@router.post("/ocr-recap", response_model=OcrRecapResponse, dependencies=[Depends(verify_api_key)])
async def ocr_recap(
    file: UploadFile = File(...),
    tanggal: Optional[str] = Form(default=None),
    metode_bayar: str = Form(default="Tunai"),
    catalog: Optional[str] = Form(default=None),
    force_gemini: bool = Form(default=False),
):
    """
    Endpoint orchestrator OCR untuk Web Next.js:
    Stage 1 (Custom OCR lokal kolom kiri) -> Stage 2 (Normalisasi & Menu Matcher lokal)
    -> Stage 3 opsional (Gemini Confidence Fallback + Daily Quota Cap).
    """
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File gambar catatan kosong.",
        )

    catalog_items = _parse_catalog_form_param(catalog)

    extraction = await run_in_threadpool(run_vision_extraction, image_bytes)
    if not extraction.get("valid_image", True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format gambar tidak valid atau gagal didekode.",
        )

    recap_date = (tanggal or "").strip() or date.today().isoformat()
    result = postprocess_extraction(
        extracted_items=extraction["items"],
        raw_text=extraction["raw_text"],
        tanggal=recap_date,
        default_payment=metode_bayar,
        menu_catalog=catalog_items,
    )

    extraction_id = f"ext_{uuid.uuid4().hex[:12]}"
    source_photo_hash = compute_photo_hash(image_bytes)

    result = await run_in_threadpool(
        maybe_apply_gemini_fallback,
        image_bytes=image_bytes,
        deskewed_image=extraction.get("_deskewed_image"),
        valid_image=extraction.get("valid_image", True),
        local_result=result,
        tanggal=recap_date,
        default_payment=metode_bayar,
        menu_catalog=catalog_items,
        force_gemini=force_gemini,
        source_photo_hash=source_photo_hash,
    )

    try:
        save_extraction_snapshot(
            extraction_id=extraction_id,
            source_photo_hash=source_photo_hash,
            image_bytes=image_bytes,
            deskewed_image=extraction.get("_deskewed_image"),
            rows=result.get("items") or [],
        )
    except Exception:
        # Penyimpanan snapshot bersifat best-effort agar OCR recap tetap andal
        pass

    result["extraction_id"] = extraction_id
    result["source_photo_hash"] = source_photo_hash
    return OcrRecapResponse(**result)


@router.post(
    "/feedback-staging",
    response_model=FeedbackStagingSubmitResponse,
    dependencies=[Depends(verify_api_key)],
)
async def submit_feedback_staging(payload: FeedbackStagingSubmitRequest):
    """Menerima diff koreksi kasir dari UI Review dan menyimpannya ke ruang karantina feedback_staging."""
    try:
        out = ingest_feedback_corrections(
            extraction_id=payload.extraction_id,
            corrections=[item.model_dump() for item in payload.corrections],
            source_photo_hash=payload.source_photo_hash,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return FeedbackStagingSubmitResponse(
        status="success",
        saved_count=out["saved_count"],
        skipped_count=out["skipped_count"],
        saved_samples=[FeedbackSampleItem(**s) for s in out["saved_samples"]],
        skipped=out["skipped"],
        summary=FeedbackStagingSummaryResponse(**out["summary"]),
    )


@router.get(
    "/feedback-staging/summary",
    response_model=FeedbackStagingSummaryResponse,
    dependencies=[Depends(verify_api_key)],
)
async def feedback_staging_summary():
    """Mengembalikan statistik karantina feedback_staging & kesiapan kuota retrain."""
    return FeedbackStagingSummaryResponse(**get_staging_summary())


@router.get(
    "/feedback-staging/samples",
    response_model=FeedbackStagingSamplesResponse,
    dependencies=[Depends(verify_api_key)],
)
async def feedback_staging_samples(
    sample_status: Optional[str] = Query(default=None, alias="status"),
    kind: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    """Mengembalikan daftar sampel di ruang karantina feedback_staging."""
    out = list_staging_samples(status=sample_status, kind=kind, limit=limit, offset=offset)
    return FeedbackStagingSamplesResponse(
        status="success",
        total=out["total"],
        samples=[FeedbackSampleItem(**s) for s in out["samples"]],
    )


@router.get(
    "/feedback-staging/samples/{sample_id}/crop",
    dependencies=[Depends(verify_api_key)],
)
async def feedback_staging_sample_crop(sample_id: str):
    """Mengembalikan gambar PNG crop 128x64 ternormalisasi untuk preview kurasi."""
    crop_path = get_sample_crop_path(sample_id)
    if crop_path is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Crop gambar untuk sampel '{sample_id}' tidak ditemukan.",
        )
    return FileResponse(path=crop_path, media_type="image/png")


@router.patch(
    "/feedback-staging/samples/{sample_id}",
    response_model=FeedbackSampleItem,
    dependencies=[Depends(verify_api_key)],
)
async def curate_feedback_staging_sample(
    sample_id: str,
    payload: FeedbackSampleCurateRequest,
):
    """Memperbarui status kurasi sampel (approved / rejected) atau memperbaiki label sebelum approve."""
    try:
        updated = curate_sample(
            sample_id=sample_id,
            status=payload.status,
            rejection_reason=payload.rejection_reason,
            corrected_label=payload.corrected_label,
        )
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return FeedbackSampleItem(**updated)


@router.post(
    "/reload-model",
    response_model=ReloadModelResponse,
    dependencies=[Depends(verify_api_key)],
)
async def reload_ocr_model(payload: Optional[ReloadModelRequest] = Body(default=None)):
    """Hot-reload singleton CustomOCRService agar bobot .pth baru langsung aktif tanpa restart uvicorn."""
    model_path = payload.model_path if payload else None
    try:
        svc = reload_ocr_service(model_path=model_path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Gagal memuat ulang model OCR: {exc}",
        ) from exc

    return ReloadModelResponse(
        status="success",
        architecture=svc.architecture,
        num_classes=svc.num_classes,
        classes=svc.classes,
        model_path=str(svc.model_path),
        model_version=svc.model_version,
    )


@router.post("/chat", response_model=ChatResponse, dependencies=[Depends(verify_api_key)])
async def ai_chat(payload: ChatRequest):
    """
    Mengklasifikasikan intent pesan pelanggan dan mengembalikan respon chatbot terstruktur
    (dengan flag eskalasi otomatis bila intent = keluhan).
    """
    message = payload.message.strip()
    if not message:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pesan tidak boleh kosong.",
        )

    clf = get_intent_classifier()
    pred = clf.predict(message)
    intent = pred["intent"]
    confidence = float(pred["confidence"])

    if _is_out_of_topic(message):
        intent = "oot"
    elif intent == "lainnya":
        intent = "oot"

    reply, escalate, sources = _build_chat_reply(intent, message)

    return ChatResponse(
        status="success",
        predicted_intent=intent,
        confidence=confidence,
        normalized_text=str(pred.get("normalized_text", "")),
        reply=reply,
        escalate_to_owner=escalate,
        sources=sources,
    )


@router.post(
    "/recommendations",
    response_model=RecommendationResponse,
    dependencies=[Depends(verify_api_key)],
)
async def ai_recommendations(payload: RecommendationRequest):
    """
    Menghasilkan insight rekomendasi bisnis mingguan dari recommendation_engine.py
    dengan suplai forecast internal dari forecasting_engine.py + forecast_model_best.joblib.
    """
    try:
        result = await run_in_threadpool(
            generate_weekly_recommendations,
            [o.model_dump() for o in payload.orders],
            [c.model_dump() for c in payload.chats],
            payload.periode_hari,
            payload.max_insights,
        )
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Artefak model/modul rekomendasi tidak ditemukan: {exc}",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Gagal menghasilkan rekomendasi bisnis: {exc}",
        ) from exc

    return RecommendationResponse(**result)


@router.post(
    "/sentiment",
    response_model=SentimentResponse,
    dependencies=[Depends(verify_api_key)],
)
async def ai_sentiment(payload: SentimentRequest):
    """Mengklasifikasikan sentimen ulasan/pesan pelanggan menjadi 'positif' atau 'negatif'."""
    text = payload.text.strip()
    if not text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Teks ulasan tidak boleh kosong.",
        )

    clf = get_sentiment_classifier()
    pred = clf.predict(text)
    return SentimentResponse(
        status="success",
        sentiment=pred["sentiment"],
        confidence=float(pred["confidence"]),
        normalized_text=str(pred.get("normalized_text", "")),
        scores=pred.get("scores", {}),
    )


@router.post(
    "/sentiment/batch",
    response_model=SentimentBatchResponse,
    dependencies=[Depends(verify_api_key)],
)
async def ai_sentiment_batch(payload: SentimentBatchRequest):
    """Mengklasifikasikan sentimen sekumpulan ulasan pelanggan sekaligus."""
    clf = get_sentiment_classifier()
    items: list[SentimentBatchItem] = []
    positif_count = 0
    negatif_count = 0

    for raw in payload.texts:
        cleaned = raw.strip()
        if not cleaned:
            continue
        pred = clf.predict(cleaned)
        if pred["sentiment"] == "positif":
            positif_count += 1
        else:
            negatif_count += 1
        items.append(
            SentimentBatchItem(
                text=cleaned,
                sentiment=pred["sentiment"],
                confidence=float(pred["confidence"]),
                normalized_text=str(pred.get("normalized_text", "")),
                scores=pred.get("scores", {}),
            )
        )

    return SentimentBatchResponse(
        status="success",
        total=len(items),
        positif_count=positif_count,
        negatif_count=negatif_count,
        items=items,
    )
