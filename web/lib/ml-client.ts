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
  method?: "GET" | "POST" | "PUT" | "DELETE";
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

export async function extractOrderRecapFromMl(params: {
  file: Blob;
  filename: string;
  tanggal?: string;
  metodeBayar?: string;
  catalog?: MlCatalogItemInput[];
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
