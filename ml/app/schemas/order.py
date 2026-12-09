"""Skema Pydantic untuk endpoint ekstraksi, matching, sinkronisasi katalog, OCR recap, dan chatbot."""

from typing import List, Optional
from pydantic import BaseModel, Field


class CatalogSyncItem(BaseModel):
    """Satu item menu dari Web/Prisma untuk disinkronkan ke engine matching ML."""

    id: Optional[int] = None
    code: Optional[str] = None
    name: str = Field(..., min_length=1)
    category: str = "Makanan"
    price: int = Field(default=0, ge=0)
    aliases: List[str] = Field(default_factory=list)
    isAvailable: bool = True


class CatalogSyncRequest(BaseModel):
    """Request sinkronisasi katalog menu dari Web/Prisma atau pembacaan SQLite Prisma lokal."""

    items: Optional[List[CatalogSyncItem]] = None
    from_prisma: bool = False
    prisma_db_path: Optional[str] = None


class CatalogSyncResponse(BaseModel):
    """Response sinkronisasi katalog menu."""

    status: str = "success"
    source: str
    catalog_count: int
    items: List[CatalogSyncItem] = Field(default_factory=list)


class ExtractedLineItem(BaseModel):
    """Satu baris kandidat teks mentah hasil Custom OCR lokal (Stage 1)."""

    raw_text: str
    qty: int = Field(default=1, ge=1)
    raw_item: str
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    metode_bayar: Optional[str] = None
    bbox: Optional[List[int]] = None


class ExtractResponse(BaseModel):
    """Response endpoint POST /extract."""

    status: str = "success"
    raw_text: str = ""
    items: List[ExtractedLineItem] = Field(default_factory=list)
    overall_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    perlu_tinjauan_manual: bool = True


class MatchItemInput(BaseModel):
    """Satu item mentah untuk dicocokkan ke katalog resmi."""

    raw_text: Optional[str] = None
    raw_item: Optional[str] = None
    qty: Optional[int] = Field(default=None, ge=1)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    metode_bayar: Optional[str] = None


class MatchRequest(BaseModel):
    """Request body untuk endpoint POST /match."""

    items: List[MatchItemInput | str] = Field(default_factory=list)
    catalog: Optional[List[CatalogSyncItem]] = None


class MatchedItem(BaseModel):
    """Hasil pencocokan satu item terhadap katalog menu resmi."""

    menu_item_id: Optional[int] = None
    menu_code: Optional[str] = None
    nama_menu: str
    qty: int = Field(default=1, ge=1)
    harga_satuan: int = Field(default=0, ge=0)
    subtotal: int = Field(default=0, ge=0)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    matched: bool = False
    raw_text: str = ""
    raw_item: str = ""
    metode_bayar: str = "Tunai"


class MatchResponse(BaseModel):
    """Response endpoint POST /match."""

    status: str = "success"
    matched: List[MatchedItem] = Field(default_factory=list)
    unmatched_count: int = 0
    grand_total: int = 0


class OcrRecapItem(BaseModel):
    """Satu baris item pada laporan rekapitulasi nota."""

    teks_mentah_ocr: str
    ocr_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    menu_item_id: Optional[int] = None
    menu_code: Optional[str] = None
    nama_menu: str
    qty: int = Field(default=1, ge=1)
    harga_satuan: int = Field(default=0, ge=0)
    subtotal: int = Field(default=0, ge=0)
    metode_bayar: str = "Tunai"
    matched: bool = True
    row_index: Optional[int] = None
    bbox: Optional[List[int]] = None
    qty_bbox: Optional[List[int]] = None
    item_bbox: Optional[List[int]] = None
    predicted_qty: Optional[int] = None
    predicted_item: Optional[str] = None
    predicted_menu_code: Optional[str] = None
    qty_confidence: Optional[float] = None
    item_confidence: Optional[float] = None
    assisted_by_gemini: bool = False


class OcrRecapResponse(BaseModel):
    """Response endpoint orchestrator POST /api/v1/ai/ocr-recap."""

    status: str = "success"
    engine_used: str
    tanggal_catatan: str
    raw_text: str = ""
    items: List[OcrRecapItem] = Field(default_factory=list)
    total_tunai: int = 0
    total_qris: int = 0
    grand_total: int = 0
    ringkasan_harian: str = ""
    perlu_tinjauan_manual: bool = False
    extraction_id: Optional[str] = None
    source_photo_hash: Optional[str] = None
    gemini_fallback_used: bool = False
    gemini_fallback_reason: Optional[str] = None
    gemini_quota_remaining: Optional[int] = None
    gemini_daily_limit: Optional[int] = None
    gemini_cached: bool = False


class FeedbackCorrectionItem(BaseModel):
    """Satu diff koreksi atau baris terhapus dari UI Review kasir."""

    action_type: str = "corrected"  # 'corrected' | 'deleted_noise'
    row_index: Optional[int] = None
    bbox: Optional[List[int]] = None
    qty_bbox: Optional[List[int]] = None
    item_bbox: Optional[List[int]] = None
    predicted_qty: Optional[int] = None
    predicted_item: Optional[str] = None
    predicted_menu_code: Optional[str] = None
    ocr_confidence: Optional[float] = None
    qty_confidence: Optional[float] = None
    item_confidence: Optional[float] = None
    corrected_qty: Optional[int] = None
    corrected_menu_code: Optional[str] = None
    corrected_menu_name: Optional[str] = None
    notes: Optional[str] = None


class FeedbackStagingSubmitRequest(BaseModel):
    """Request pengiriman koreksi UI Review ke karantina feedback_staging."""

    extraction_id: str = Field(..., min_length=1)
    source_photo_hash: Optional[str] = None
    corrections: List[FeedbackCorrectionItem] = Field(default_factory=list)


class FeedbackSampleItem(BaseModel):
    """Representasi satu kandidat sampel crop di karantina feedback_staging."""

    sample_id: str
    extraction_id: str
    source_photo_hash: str
    row_index: Optional[int] = None
    created_at: str
    updated_at: str
    kind: str
    predicted_label: str
    predicted_conf: float
    corrected_label: str
    in_14_classes: bool
    crop_path: str
    status: str
    rejection_reason: Optional[str] = None
    model_version: Optional[str] = None
    notes: Optional[str] = None


class FeedbackStagingSummaryResponse(BaseModel):
    """Ringkasan jumlah sampel dan kesiapan kuota retrain."""

    pending: int = 0
    approved: int = 0
    rejected: int = 0
    archived_out_of_scope: int = 0
    trained: int = 0
    total: int = 0
    approved_trainable: int = 0
    unique_photos_approved: int = 0
    retrain_threshold: int = 50
    ready_to_retrain: bool = False


class FeedbackStagingSubmitResponse(BaseModel):
    """Response penyimpanan koreksi ke feedback_staging."""

    status: str = "success"
    saved_count: int = 0
    skipped_count: int = 0
    saved_samples: List[FeedbackSampleItem] = Field(default_factory=list)
    skipped: List[dict] = Field(default_factory=list)
    summary: FeedbackStagingSummaryResponse


class FeedbackStagingSamplesResponse(BaseModel):
    """Daftar sampel di karantina feedback_staging."""

    status: str = "success"
    total: int = 0
    samples: List[FeedbackSampleItem] = Field(default_factory=list)


class FeedbackSampleCurateRequest(BaseModel):
    """Request kurasi sampel (approve / reject / edit label)."""

    status: str = Field(..., pattern="^(pending|approved|rejected|archived_out_of_scope)$")
    rejection_reason: Optional[str] = None
    corrected_label: Optional[str] = None


class ReloadModelRequest(BaseModel):
    """Opsional payload reload model OCR live."""

    model_path: Optional[str] = None


class ReloadModelResponse(BaseModel):
    """Response reload bobot .pth OCR live di FastAPI."""

    status: str = "success"
    architecture: str
    num_classes: int
    classes: List[str] = Field(default_factory=list)
    model_path: str
    model_version: str


class RagHitItem(BaseModel):
    """Satu potongan dokumen hasil retrieval FAISS."""

    chunk_id: str
    source: str
    title: str
    content: str
    score: float = Field(default=0.0, ge=0.0, le=1.0)
    backend: str = "tfidf_local"


class RagRetrieveRequest(BaseModel):
    """Request body untuk endpoint POST /api/v1/ai/rag/retrieve."""

    query: str = Field(..., min_length=1, max_length=2000)
    top_k: int = Field(default=3, ge=1, le=10)
    intent: Optional[str] = None


class RagRetrieveResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/rag/retrieve."""

    status: str = "success"
    query: str
    vector_db: str = "faiss"
    embedding_backend: str
    hits: List[RagHitItem] = Field(default_factory=list)


class RagRebuildRequest(BaseModel):
    """Request body untuk endpoint POST /api/v1/ai/rag/rebuild."""

    force: bool = True


class RagRebuildResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/rag/rebuild."""

    status: str = "success"
    vector_db: str = "faiss"
    ready: bool = True
    embedding_backend: str
    chunk_count: int = 0
    dim: int = 0
    knowledge_hash: str = ""


class ChatRequest(BaseModel):
    """Request body untuk endpoint POST /api/v1/ai/chat."""

    message: str = Field(..., min_length=1)
    skip_generation: bool = False


class ChatResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/chat."""

    status: str = "success"
    predicted_intent: str
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    normalized_text: str = ""
    reply: str
    escalate_to_owner: bool = False
    sources: List[str] = Field(default_factory=list)
    rag_backend: Optional[str] = None
    generation_source: Optional[str] = None
    retrieved_chunks: List[RagHitItem] = Field(default_factory=list)


class RecommendationOrderItemInput(BaseModel):
    """Item pesanan dalam payload rekomendasi bisnis."""

    name: str
    qty: int = Field(default=1, ge=0)
    price: Optional[float] = None
    subtotal: Optional[float] = None


class RecommendationOrderInput(BaseModel):
    """Ringkasan transaksi pesanan untuk analisis rekomendasi mingguan."""

    id: Optional[str] = None
    orderNumber: Optional[str] = None
    createdAt: str
    total: Optional[float] = 0
    source: Optional[str] = "kasir"
    status: Optional[str] = "terkonfirmasi"
    items: List[RecommendationOrderItemInput] = Field(default_factory=list)


class RecommendationChatInput(BaseModel):
    """Log chat pelanggan opsional untuk rule peluang pesan saat warung tutup."""

    timestamp: str
    storeStatusAtTime: str = "buka"


class RecommendationRequest(BaseModel):
    """Request body untuk endpoint POST /api/v1/ai/recommendations."""

    periode_hari: int = Field(default=7, ge=1, le=90)
    max_insights: int = Field(default=3, ge=1, le=10)
    orders: List[RecommendationOrderInput] = Field(default_factory=list)
    chats: List[RecommendationChatInput] = Field(default_factory=list)


class RecommendationInsightItem(BaseModel):
    """Satu item insight bisnis sesuai DATA_DICTIONARY_RECOMMENDATION.md."""

    id: str
    kategori: str
    prioritas: str
    judul: str
    deskripsi: str
    dampak: str
    rekomendasi: List[str] = Field(default_factory=list)
    metrik: dict = Field(default_factory=dict)


class RecommendationMetadata(BaseModel):
    """Metadata response rekomendasi bisnis."""

    periode_hari: int
    jumlah_insight: int
    generated_at: str


class RecommendationResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/recommendations."""

    status: str = "success"
    message: str
    metadata: RecommendationMetadata
    data: List[RecommendationInsightItem] = Field(default_factory=list)


class SentimentRequest(BaseModel):
    """Request body untuk endpoint POST /api/v1/ai/sentiment."""

    text: str = Field(..., min_length=1, max_length=2000)


class SentimentResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/sentiment."""

    status: str = "success"
    sentiment: str
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    normalized_text: str = ""
    scores: dict = Field(default_factory=dict)


class SentimentBatchRequest(BaseModel):
    """Request body untuk analisis sentimen banyak ulasan sekaligus."""

    texts: List[str] = Field(..., min_length=1, max_length=100)


class SentimentBatchItem(BaseModel):
    """Satu item hasil klasifikasi sentimen batch."""

    text: str
    sentiment: str
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    normalized_text: str = ""
    scores: dict = Field(default_factory=dict)


class SentimentBatchResponse(BaseModel):
    """Response endpoint POST /api/v1/ai/sentiment/batch."""

    status: str = "success"
    total: int = 0
    positif_count: int = 0
    negatif_count: int = 0
    items: List[SentimentBatchItem] = Field(default_factory=list)
