import {
  Order,
  OrderItem,
  ExtractionJob,
  ExtractionItem,
  MenuItem,
  FeedbackCorrectionPayload,
} from "../types";
import { getDummyState, saveDummyState } from "../mock/store";
import { getMenuListService } from "./menu-service";
import { supabase } from "@/src/supabaseClient";
import { getSignedFileUrl, deleteFileFromStorage } from "@/lib/storage";

export async function getOrdersService(): Promise<Order[]> {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Supabase getOrdersService error:", error.message);
      return [...getDummyState().orders].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }

    if (!data) return [];

    // Resolve signed URLs for private files
    const ordersWithSignedUrls: Order[] = await Promise.all(
      data.map(async (row) => ({
        id: String(row.id),
        orderNumber: row.order_number || `#ORD-${String(row.id).slice(-4)}`,
        createdAt: row.created_at,
        items: (row.items as OrderItem[]) || [],
        total: Number(row.total || 0),
        source: row.source || "manual",
        status: row.status || "terkonfirmasi",
        createdBy: row.created_by || "Kasir / Admin",
        notes: row.notes || undefined,
        photoUrl: row.photo_url ? await getSignedFileUrl(row.photo_url) : undefined,
      }))
    );

    return ordersWithSignedUrls;
  } catch (err) {
    console.error("Failed to fetch orders from Supabase:", err);
    return [...getDummyState().orders].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
}

export async function getOrderByIdService(id: string): Promise<Order | null> {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .single();

    if (error || !data) {
      const state = getDummyState();
      return state.orders.find((o) => o.id === id) || null;
    }

    const resolvedPhotoUrl = data.photo_url ? await getSignedFileUrl(data.photo_url) : undefined;

    return {
      id: String(data.id),
      orderNumber: data.order_number,
      createdAt: data.created_at,
      items: (data.items as OrderItem[]) || [],
      total: Number(data.total || 0),
      source: data.source || "manual",
      status: data.status || "terkonfirmasi",
      createdBy: data.created_by || "Admin",
      notes: data.notes || undefined,
      photoUrl: resolvedPhotoUrl,
    };
  } catch {
    const state = getDummyState();
    return state.orders.find((o) => o.id === id) || null;
  }
}

/**
 * Pastikan kolom photo_url di Supabase tidak pernah menerima data URL base64 besar
 * maupun string kosong; jika kosong atau data: URL, kembalikan undefined (-> null di DB).
 */
function sanitizeOrderPhotoUrl(photoUrl?: string | null): string | undefined {
  if (!photoUrl) return undefined;
  const trimmed = photoUrl.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  return trimmed;
}

/**
 * Mengonversi referensi foto (data URL lokal atau URL HTTP/asset) menjadi Blob
 * untuk dikirim ulang ke layanan OCR.
 */
export async function photoRefToBlob(photoRef: string): Promise<Blob> {
  if (photoRef.startsWith("data:")) {
    const commaIdx = photoRef.indexOf(",");
    if (commaIdx === -1) {
      throw new Error("Format data foto tidak valid.");
    }
    const header = photoRef.slice(0, commaIdx);
    const base64Data = photoRef.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:([^;]+)/);
    const mime = mimeMatch?.[1] || "image/jpeg";
    const binary = atob(base64Data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }

  const res = await fetch(photoRef);
  if (!res.ok) {
    throw new Error("Foto gagal diunduh untuk pembacaan ulang.");
  }
  return res.blob();
}

export async function createOrderService(
  orderData: Omit<Order, "id" | "orderNumber" | "createdAt" | "status">
): Promise<Order> {
  const numStr = String(Date.now()).slice(-4);
  const orderNumber = `#ORD-${numStr}`;
  const safePhotoUrl = sanitizeOrderPhotoUrl(orderData.photoUrl);

  try {
    const { data: { user } } = await supabase.auth.getUser();

    const { data, error } = await supabase
      .from("orders")
      .insert([
        {
          user_id: user?.id,
          order_number: orderNumber,
          items: orderData.items,
          total: orderData.total,
          source: orderData.source || "manual",
          status: "terkonfirmasi",
          created_by: orderData.createdBy || user?.email || "Admin",
          notes: orderData.notes,
          photo_url: safePhotoUrl ?? null,
        },
      ])
      .select()
      .single();

    if (error || !data) throw error || new Error("Failed to insert order");

    const resolvedPhotoUrl = data.photo_url ? await getSignedFileUrl(data.photo_url) : undefined;

    return {
      id: String(data.id),
      orderNumber: data.order_number,
      createdAt: data.created_at,
      items: data.items,
      total: Number(data.total),
      source: data.source,
      status: data.status,
      createdBy: data.created_by,
      notes: data.notes,
      photoUrl: resolvedPhotoUrl,
    };
  } catch {
    const state = getDummyState();
    const newOrder: Order = {
      ...orderData,
      photoUrl: safePhotoUrl,
      id: `ord_${numStr}`,
      orderNumber,
      createdAt: new Date().toISOString(),
      status: "terkonfirmasi",
    };

    saveDummyState({
      ...state,
      orders: [newOrder, ...state.orders],
    });

    return newOrder;
  }
}

/**
 * Delete logic: removes the file from Storage and removes its reference from the database
 */
export async function deleteOrderService(id: string): Promise<boolean> {
  try {
    const { data: orderData } = await supabase
      .from("orders")
      .select("photo_url")
      .eq("id", id)
      .single();

    if (orderData?.photo_url) {
      await deleteFileFromStorage(orderData.photo_url);
    }

    const { error } = await supabase.from("orders").delete().eq("id", id);
    if (error) throw error;
  } catch {
    const state = getDummyState();
    saveDummyState({
      ...state,
      orders: state.orders.filter((o) => o.id !== id),
    });
  }
  return true;
}

export async function getExtractionJobsService(): Promise<ExtractionJob[]> {
  return [...getDummyState().extractionJobs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function getExtractionJobByIdService(id: string): Promise<ExtractionJob | null> {
  const state = getDummyState();
  return state.extractionJobs.find((j) => j.id === id) || null;
}

export interface ProcessPhotoExtractionInput {
  file?: File | Blob;
  filename: string;
  photoUrl: string;
  photoDataUrl?: string;
  tanggal?: string;
  metodeBayar?: string;
  catalog?: MenuItem[];
  forceGemini?: boolean;
}

/**
 * Mengirim foto nota ke Next.js API Route (/api/orders/extract) -> FastAPI ML service.
 * Jika layanan ML tidak terjangkau atau gagal, tidak pernah menyamarkan hasil dummy.
 */
export async function processPhotoExtractionService(
  inputOrFilename: ProcessPhotoExtractionInput | string,
  legacyPhotoUrl?: string
): Promise<ExtractionJob> {
  const input: ProcessPhotoExtractionInput =
    typeof inputOrFilename === "string"
      ? {
          filename: inputOrFilename,
          photoUrl: legacyPhotoUrl || "",
          photoDataUrl: legacyPhotoUrl?.startsWith("data:") ? legacyPhotoUrl : undefined,
        }
      : inputOrFilename;

  let activeMenu: MenuItem[] = [];
  try {
    activeMenu = input.catalog && input.catalog.length > 0 ? input.catalog : await getMenuListService();
  } catch {
    activeMenu = [];
  }

  const catalogPayload = activeMenu.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    price: m.price,
    aliases: m.aliases || [],
    isAvailable: m.isAvailable,
  }));

  const form = new FormData();
  if (input.file) {
    form.append("file", input.file, input.filename || "nota.jpg");
  } else if (input.photoDataUrl) {
    const blob = await photoRefToBlob(input.photoDataUrl);
    form.append("file", blob, input.filename || "nota.jpg");
  } else {
    throw new Error("Berkas foto catatan tidak tersedia untuk diproses OCR.");
  }

  if (input.tanggal) form.append("tanggal", input.tanggal);
  if (input.metodeBayar) form.append("metode_bayar", input.metodeBayar);
  if (input.forceGemini) form.append("force_gemini", "true");
  if (catalogPayload.length > 0) {
    form.append("catalog", JSON.stringify(catalogPayload));
  }

  let response: Response;
  try {
    response = await fetch("/api/orders/extract", {
      method: "POST",
      body: form,
    });
  } catch (networkErr: unknown) {
    const msg =
      networkErr instanceof Error
        ? networkErr.message
        : "Gagal menghubungi server aplikasi.";
    throw new Error(
      `Gagal terhubung ke endpoint ekstraksi OCR (${msg}). Silakan coba lagi atau gunakan input manual.`
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const errorMessage =
      (payload && typeof payload === "object" && "error" in payload && String(payload.error)) ||
      `Layanan OCR gagal memproses gambar (HTTP ${response.status}).`;

    const failedJob: ExtractionJob = {
      id: `job_${Date.now()}`,
      createdAt: new Date().toISOString(),
      status: "gagal",
      photoUrl: input.photoUrl || input.photoDataUrl || "",
      errorMessage,
    };

    const state = getDummyState();
    saveDummyState({
      ...state,
      extractionJobs: [failedJob, ...state.extractionJobs],
    });

    throw new Error(errorMessage);
  }

  const items: ExtractionItem[] = Array.isArray(payload.mappedItems)
    ? payload.mappedItems
    : Array.isArray(payload.items)
    ? payload.items.map((item: Record<string, unknown>, idx: number) => ({
        name: String(item.nama_menu || item.teks_mentah_ocr || ""),
        rawText: String(item.teks_mentah_ocr || ""),
        menuCode: item.menu_code ? String(item.menu_code) : null,
        qty: Number(item.qty || 1),
        price: Number(item.harga_satuan || 0),
        subtotal: Number(item.subtotal || 0),
        paymentMethod: String(item.metode_bayar || "Tunai"),
        confidence: Number(item.ocr_confidence ?? 0),
        matched: Boolean(item.matched),
        menuItemId: item.menu_item_id != null ? Number(item.menu_item_id) : null,
        rowIndex: item.row_index != null ? Number(item.row_index) : undefined,
        bbox: Array.isArray(item.bbox) ? (item.bbox as number[]) : undefined,
        qtyBbox: Array.isArray(item.qty_bbox) ? (item.qty_bbox as number[]) : null,
        itemBbox: Array.isArray(item.item_bbox) ? (item.item_bbox as number[]) : undefined,
        predictedQty: item.predicted_qty != null ? Number(item.predicted_qty) : Number(item.qty || 1),
        predictedItem: item.predicted_item ? String(item.predicted_item) : String(item.teks_mentah_ocr || ""),
        predictedMenuCode: item.predicted_menu_code ? String(item.predicted_menu_code) : null,
        qtyConfidence: item.qty_confidence != null ? Number(item.qty_confidence) : null,
        itemConfidence: item.item_confidence != null ? Number(item.item_confidence) : Number(item.ocr_confidence ?? 0),
        assistedByGemini: Boolean(item.assisted_by_gemini ?? item.assistedByGemini),
        note: item.matched ? String(item.metode_bayar || "") : "Perlu dicek manual",
      }))
    : [];

  const needsReview = Boolean(
    payload.perlu_tinjauan_manual ?? payload.needsReview ?? items.length === 0
  );

  // Jangan simpan gambar data:base64 besar ke localStorage bila sudah ada URL non-data;
  // bila storage upload fallback ke data URL, hindari menyimpan payload berlebih di luar batas aman.
  const safePhotoRef =
    input.photoUrl && !input.photoUrl.startsWith("data:")
      ? input.photoUrl
      : input.photoUrl && input.photoUrl.length <= 200_000
      ? input.photoUrl
      : "";

  const job: ExtractionJob = {
    id: `job_${Date.now()}`,
    createdAt: new Date().toISOString(),
    status: "perlu_review",
    photoUrl: safePhotoRef,
    result: {
      needsReview,
      items,
      engineUsed: payload.engine_used ? String(payload.engine_used) : "custom_ocr_local",
      rawText: payload.raw_text ? String(payload.raw_text) : "",
      totalTunai: Number(payload.total_tunai ?? 0),
      totalQris: Number(payload.total_qris ?? 0),
      grandTotal: Number(payload.grand_total ?? 0),
      summary: payload.ringkasan_harian ? String(payload.ringkasan_harian) : "",
      receiptDate: payload.tanggal_catatan ? String(payload.tanggal_catatan) : undefined,
      extractionId: payload.extractionId
        ? String(payload.extractionId)
        : payload.extraction_id
        ? String(payload.extraction_id)
        : undefined,
      sourcePhotoHash: payload.sourcePhotoHash
        ? String(payload.sourcePhotoHash)
        : payload.source_photo_hash
        ? String(payload.source_photo_hash)
        : undefined,
      geminiFallbackUsed: Boolean(
        payload.geminiFallbackUsed ?? payload.gemini_fallback_used
      ),
      geminiFallbackReason:
        payload.geminiFallbackReason !== undefined
          ? (payload.geminiFallbackReason as string | null)
          : payload.gemini_fallback_reason !== undefined
          ? (payload.gemini_fallback_reason as string | null)
          : null,
      geminiQuotaRemaining:
        payload.geminiQuotaRemaining != null
          ? Number(payload.geminiQuotaRemaining)
          : payload.gemini_quota_remaining != null
          ? Number(payload.gemini_quota_remaining)
          : null,
      geminiDailyLimit:
        payload.geminiDailyLimit != null
          ? Number(payload.geminiDailyLimit)
          : payload.gemini_daily_limit != null
          ? Number(payload.gemini_daily_limit)
          : null,
      geminiCached: Boolean(payload.geminiCached ?? payload.gemini_cached),
    },
  };

  const state = getDummyState();
  saveDummyState({
    ...state,
    extractionJobs: [job, ...state.extractionJobs],
  });

  return job;
}

export async function confirmOrderFromJobService(
  jobId: string,
  items: OrderItem[],
  total: number,
  createdBy: string,
  photoUrl?: string,
  source: "foto" | "manual" = "foto"
): Promise<Order> {
  const savedOrder = await createOrderService({
    items,
    total,
    createdBy,
    source,
    photoUrl: sanitizeOrderPhotoUrl(photoUrl),
  });

  const state = getDummyState();
  saveDummyState({
    ...state,
    extractionJobs: state.extractionJobs.map((j) =>
      j.id === jobId ? { ...j, status: "terkonfirmasi", photoUrl: "" } : j
    ),
  });

  return savedOrder;
}

/**
 * Mengirim diff koreksi kasir secara best-effort & non-blocking ke /api/orders/feedback.
 * Kegagalan koneksi ke layanan ML tidak pernah mengganggu penyimpanan order kasir.
 */
export async function submitOcrFeedbackBestEffort(params: {
  extractionId: string;
  sourcePhotoHash?: string;
  corrections: FeedbackCorrectionPayload[];
}): Promise<void> {
  if (!params.extractionId || params.corrections.length === 0) {
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch("/api/orders/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        extractionId: params.extractionId,
        sourcePhotoHash: params.sourcePhotoHash,
        corrections: params.corrections,
      }),
      keepalive: true,
      signal: controller.signal,
    });
  } catch {
    // Non-blocking best-effort: abaikan bila ML sedang offline atau timeout
  } finally {
    clearTimeout(timer);
  }
}
