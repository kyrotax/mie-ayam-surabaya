import type {
  FeedbackCorrectionPayload,
  FeedbackSample,
  FeedbackStagingSummary,
} from "@/lib/admin/types";

// Satu-satunya tempat memanggil service FastAPI ML (server-side)

export interface MlCatalogItemInput {
  id?: number | null;
  code?: string;
  name: string;
  category?: string;
  price: number;
  aliases?: string[];
  isAvailable?: boolean;
}

export interface MlOcrRecapItem {
  teks_mentah_ocr: string;
  ocr_confidence: number;
  menu_item_id?: number | null;
  menu_code: string | null;
  nama_menu: string;
  qty: number;
  harga_satuan: number;
  subtotal: number;
  metode_bayar: string;
  matched: boolean;
  row_index?: number | null;
  bbox?: number[] | null;
  qty_bbox?: number[] | null;
  item_bbox?: number[] | null;
  predicted_qty?: number | null;
  predicted_item?: string | null;
  predicted_menu_code?: string | null;
  qty_confidence?: number | null;
  item_confidence?: number | null;
  assisted_by_gemini?: boolean;
}

export interface MlOcrRecapResponse {
  status: string;
  engine_used: string;
  tanggal_catatan: string;
  raw_text: string;
  items: MlOcrRecapItem[];
  total_tunai: number;
  total_qris: number;
  grand_total: number;
  ringkasan_harian: string;
  perlu_tinjauan_manual: boolean;
  extraction_id?: string | null;
  source_photo_hash?: string | null;
  gemini_fallback_used?: boolean;
  gemini_fallback_reason?: string | null;
  gemini_quota_remaining?: number | null;
  gemini_daily_limit?: number | null;
  gemini_cached?: boolean;
}

export interface MlExtractedLineItem {
  raw_text: string;
  qty: number;
  raw_item: string;
  confidence: number;
  metode_bayar?: string | null;
  bbox?: number[] | null;
}

export interface MlExtractResponse {
  status: string;
  raw_text: string;
  items: MlExtractedLineItem[];
  overall_confidence: number;
  perlu_tinjauan_manual: boolean;
}

export type MlErrorCode =
  | "ML_UNREACHABLE"
  | "ML_TIMEOUT"
  | "ML_UNAUTHORIZED"
  | "ML_BAD_REQUEST"
  | "ML_FAILED";

export class MlServiceError extends Error {
  readonly statusCode: number;
  readonly code: MlErrorCode;

  constructor(message: string, statusCode = 502, code: MlErrorCode = "ML_FAILED") {
    super(message);
    this.name = "MlServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CallMlServiceOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: BodyInit;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

function resolveMlBaseUrl(): string {
  const raw = process.env.ML_SERVICE_URL?.trim();
  return (raw || "http://127.0.0.1:8000").replace(/\/+$/, "");
}

function resolveMlApiKey(): string | undefined {
  const raw = (process.env.ML_API_KEY || process.env.API_KEY || "").trim();
  if (!raw || raw === "changeme" || raw === "your_ml_service_secret_key") {
    return undefined;
  }
  return raw;
}

export async function callMlService<T = unknown>(
  endpoint: string,
  payloadOrOptions?: CallMlServiceOptions | Record<string, unknown>
): Promise<T> {
  const baseUrl = resolveMlBaseUrl();
  const normalizedPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = `${baseUrl}${normalizedPath}`;

  let options: CallMlServiceOptions;
  if (
    payloadOrOptions &&
    ("method" in payloadOrOptions ||
      "body" in payloadOrOptions ||
      "headers" in payloadOrOptions ||
      "timeoutMs" in payloadOrOptions)
  ) {
    options = payloadOrOptions as CallMlServiceOptions;
  } else if (payloadOrOptions !== undefined) {
    options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadOrOptions),
    };
  } else {
    options = { method: "GET" };
  }

  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const apiKey = resolveMlApiKey();
  if (apiKey && !headers["X-API-Key"] && !headers["x-api-key"]) {
    headers["X-API-Key"] = apiKey;
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 30000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "POST",
      headers,
      body: options.body,
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === "AbortError";
    if (isAbort) {
      throw new MlServiceError(
        `Permintaan ke layanan OCR ML (${baseUrl}) melewati batas waktu (${timeoutMs} ms). Silakan coba lagi atau gunakan input manual.`,
        504,
        "ML_TIMEOUT"
      );
    }
    const reason = err instanceof Error ? err.message : "koneksi ditolak";
    throw new MlServiceError(
      `Layanan OCR ML tidak terjangkau di ${baseUrl} (${reason}). Pastikan server FastAPI ML aktif atau gunakan input manual.`,
      503,
      "ML_UNREACHABLE"
    );
  } finally {
    clearTimeout(timer);
  }

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const parsedBody = isJson ? await response.json().catch(() => null) : await response.text().catch(() => "");

  if (!response.ok) {
    const detail =
      parsedBody && typeof parsedBody === "object" && "detail" in parsedBody
        ? String((parsedBody as { detail: unknown }).detail)
        : typeof parsedBody === "string" && parsedBody.trim()
        ? parsedBody.trim()
        : `HTTP ${response.status}`;

    if (response.status === 401 || response.status === 403) {
      throw new MlServiceError(
        `Autentikasi ke layanan ML ditolak (${detail}). Periksa ML_API_KEY di environment.`,
        response.status,
        "ML_UNAUTHORIZED"
      );
    }
    if (response.status === 400 || response.status === 422) {
      throw new MlServiceError(
        `Gambar catatan tidak valid atau gagal diproses (${detail}).`,
        400,
        "ML_BAD_REQUEST"
      );
    }
    throw new MlServiceError(
      `Layanan OCR ML gagal memproses catatan (${detail}).`,
      response.status >= 500 ? 502 : response.status,
      "ML_FAILED"
    );
  }

  return parsedBody as T;
}

export type ChatIntent = "tanya_produk" | "pemesanan" | "operasional" | "keluhan" | "oot";

export interface RagHit {
  chunk_id: string;
  source: string;
  title: string;
  content: string;
  score: number;
  backend: string;
}

export interface RagRetrieveResponse {
  status: string;
  query: string;
  vector_db: string;
  embedding_backend: string;
  hits: RagHit[];
}

export interface ChatIntentPrediction {
  intent: ChatIntent;
  confidence: number;
  normalized_text: string;
  reply?: string;
  escalate_to_owner?: boolean;
  sources?: string[];
  rag_backend?: string;
  retrieved_chunks?: RagHit[];
}

interface MlChatApiResponse {
  predicted_intent?: string;
  confidence?: number;
  normalized_text?: string;
  reply?: string;
  escalate_to_owner?: boolean;
  sources?: string[];
  rag_backend?: string;
  retrieved_chunks?: RagHit[];
}

function mapMlIntent(predictedIntent: string, escalateToOwner?: boolean): ChatIntent {
  if (escalateToOwner || predictedIntent === "keluhan") {
    return "keluhan";
  }
  if (predictedIntent === "operasional") {
    return "operasional";
  }
  if (predictedIntent === "tanya_produk" || predictedIntent === "pemesanan") {
    return predictedIntent;
  }
  return "oot";
}

export async function predictChatIntent(
  message: string,
  options?: { skipGeneration?: boolean }
): Promise<ChatIntentPrediction> {
  const trimmed = message.trim();
  if (!trimmed) {
    throw new Error("Pesan tidak boleh kosong.");
  }

  const data = await callMlService<MlChatApiResponse>("/api/v1/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: trimmed,
      ...(options?.skipGeneration ? { skip_generation: true } : {}),
    }),
    timeoutMs: 5000,
  });

  if (
    typeof data?.predicted_intent !== "string" ||
    typeof data.confidence !== "number" ||
    !Number.isFinite(data.confidence)
  ) {
    throw new Error("Format respons dari ML service tidak valid.");
  }

  return {
    intent: mapMlIntent(data.predicted_intent, data.escalate_to_owner),
    confidence: Math.max(0, Math.min(1, data.confidence)),
    normalized_text:
      typeof data.normalized_text === "string" && data.normalized_text.trim()
        ? data.normalized_text
        : trimmed,
    ...(typeof data.reply === "string" ? { reply: data.reply } : {}),
    ...(typeof data.escalate_to_owner === "boolean"
      ? { escalate_to_owner: data.escalate_to_owner }
      : {}),
    ...(Array.isArray(data.sources) ? { sources: data.sources } : {}),
    ...(typeof data.rag_backend === "string" ? { rag_backend: data.rag_backend } : {}),
    ...(Array.isArray(data.retrieved_chunks)
      ? { retrieved_chunks: data.retrieved_chunks }
      : {}),
  };
}

export async function retrieveRagContext(
  query: string,
  intent?: ChatIntent,
  topK = 3
): Promise<RagRetrieveResponse | null> {
  const trimmed = query.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const data = await callMlService<RagRetrieveResponse>("/api/v1/ai/rag/retrieve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: trimmed,
        top_k: topK,
        ...(intent ? { intent } : {}),
      }),
      timeoutMs: 2500,
    });
    if (!Array.isArray(data?.hits)) {
      return null;
    }
    return data;
  } catch (err) {
    console.warn("ML RAG retrieve unavailable, continuing without vector chunks:", err);
    return null;
  }
}

export type SentimentLabel = "positif" | "negatif";

export interface SentimentPrediction {
  sentiment: SentimentLabel;
  confidence: number;
  normalized_text: string;
  scores: Record<string, number>;
}

interface MlSentimentApiResponse {
  sentiment?: string;
  confidence?: number;
  normalized_text?: string;
  scores?: Record<string, number>;
}

export interface SentimentBatchResponse {
  total: number;
  positif_count: number;
  negatif_count: number;
  items: Array<{
    text: string;
    sentiment: SentimentLabel;
    confidence: number;
    normalized_text: string;
    scores: Record<string, number>;
  }>;
}

export async function predictSentiment(text: string): Promise<SentimentPrediction> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Teks ulasan tidak boleh kosong.");
  }

  const data = await callMlService<MlSentimentApiResponse>("/api/v1/ai/sentiment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: trimmed }),
    timeoutMs: 5000,
  });

  if (typeof data?.sentiment !== "string" || typeof data.confidence !== "number") {
    throw new Error("Format respons sentimen dari ML service tidak valid.");
  }

  return {
    sentiment: data.sentiment === "negatif" ? "negatif" : "positif",
    confidence: Math.max(0, Math.min(1, data.confidence)),
    normalized_text: typeof data.normalized_text === "string" ? data.normalized_text : trimmed,
    scores: data.scores && typeof data.scores === "object" ? data.scores : {},
  };
}

export async function predictSentimentBatch(texts: string[]): Promise<SentimentBatchResponse> {
  const cleaned = texts.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return { total: 0, positif_count: 0, negatif_count: 0, items: [] };
  }

  return callMlService<SentimentBatchResponse>("/api/v1/ai/sentiment/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texts: cleaned }),
    timeoutMs: 8000,
  });
}

export async function extractOrderRecapFromMl(params: {
  file: Blob;
  filename: string;
  tanggal?: string;
  metodeBayar?: string;
  catalog?: MlCatalogItemInput[];
  forceGemini?: boolean;
  timeoutMs?: number;
}): Promise<MlOcrRecapResponse> {
  const form = new FormData();
  form.append("file", params.file, params.filename || "nota.jpg");
  if (params.tanggal) {
    form.append("tanggal", params.tanggal);
  }
  if (params.metodeBayar) {
    form.append("metode_bayar", params.metodeBayar);
  }
  if (params.catalog && params.catalog.length > 0) {
    form.append("catalog", JSON.stringify(params.catalog));
  }
  if (params.forceGemini) {
    form.append("force_gemini", "true");
  }

  return callMlService<MlOcrRecapResponse>("/api/v1/ai/ocr-recap", {
    method: "POST",
    body: form,
    timeoutMs: params.timeoutMs ?? 45000,
  });
}

export async function syncCatalogToMl(items: MlCatalogItemInput[]) {
  return callMlService<{ status: string; source: string; catalog_count: number }>(
    "/api/v1/ai/catalog/sync",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    }
  );
}

export async function submitFeedbackToMl(params: {
  extractionId: string;
  sourcePhotoHash?: string;
  corrections: FeedbackCorrectionPayload[];
  timeoutMs?: number;
}) {
  return callMlService<{
    status: string;
    saved_count: number;
    skipped_count: number;
    saved_samples: FeedbackSample[];
    skipped: unknown[];
    summary: FeedbackStagingSummary;
  }>("/api/v1/ai/feedback-staging", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      extraction_id: params.extractionId,
      source_photo_hash: params.sourcePhotoHash,
      corrections: params.corrections,
    }),
    timeoutMs: params.timeoutMs ?? 5000,
  });
}

export async function getFeedbackStagingSummaryFromMl(): Promise<FeedbackStagingSummary> {
  return callMlService<FeedbackStagingSummary>("/api/v1/ai/feedback-staging/summary", {
    method: "GET",
    timeoutMs: 6000,
  });
}

export async function getFeedbackStagingSamplesFromMl(params?: {
  status?: string;
  kind?: string;
  limit?: number;
  offset?: number;
}): Promise<{ status: string; total: number; samples: FeedbackSample[] }> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.kind && params.kind !== "all") qs.set("kind", params.kind);
  if (params?.limit) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return callMlService<{ status: string; total: number; samples: FeedbackSample[] }>(
    `/api/v1/ai/feedback-staging/samples${suffix}`,
    {
      method: "GET",
      timeoutMs: 6000,
    }
  );
}

export async function curateFeedbackSampleInMl(
  sampleId: string,
  payload: {
    status: "pending" | "approved" | "rejected" | "archived_out_of_scope";
    rejection_reason?: string;
    corrected_label?: string;
  }
): Promise<FeedbackSample> {
  return callMlService<FeedbackSample>(
    `/api/v1/ai/feedback-staging/samples/${encodeURIComponent(sampleId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 6000,
    }
  );
}

export async function fetchFeedbackSampleCropFromMl(
  sampleId: string,
  timeoutMs = 15000
): Promise<Response> {
  const baseUrl = resolveMlBaseUrl();
  const url = `${baseUrl}/api/v1/ai/feedback-staging/samples/${encodeURIComponent(sampleId)}/crop`;
  const headers: Record<string, string> = {};
  const apiKey = resolveMlApiKey();
  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}
