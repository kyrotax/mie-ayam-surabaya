import { NextResponse } from "next/server";
import { getActiveMenuCatalogForMl } from "@/lib/catalog";
import {
  extractOrderRecapFromMl,
  MlCatalogItemInput,
  MlServiceError,
} from "@/lib/ml-client";

export const dynamic = "force-dynamic";

function parseDataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Format photoDataUrl tidak valid.");
  }
  const mime = match[1] || "image/jpeg";
  const buffer = Buffer.from(match[2], "base64");
  const ext = mime.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
  return { blob: new Blob([buffer], { type: mime }), ext };
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let fileBlob: Blob | null = null;
    let filename = "nota.jpg";
    let tanggal: string | undefined;
    let metodeBayar: string | undefined;
    let clientCatalog: MlCatalogItemInput[] | undefined;
    let forceGemini = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const uploaded = formData.get("file");
      if (uploaded instanceof Blob) {
        fileBlob = uploaded;
        if ("name" in uploaded && typeof uploaded.name === "string" && uploaded.name) {
          filename = uploaded.name;
        }
      }
      const tgl = formData.get("tanggal");
      if (typeof tgl === "string" && tgl.trim()) tanggal = tgl.trim();
      const pay = formData.get("metode_bayar");
      if (typeof pay === "string" && pay.trim()) metodeBayar = pay.trim();
      const fg = formData.get("force_gemini") ?? formData.get("forceGemini");
      if (typeof fg === "string" && fg.trim().toLowerCase() === "true") {
        forceGemini = true;
      }
      const catRaw = formData.get("catalog");
      if (typeof catRaw === "string" && catRaw.trim()) {
        try {
          const parsed = JSON.parse(catRaw);
          if (Array.isArray(parsed)) clientCatalog = parsed;
        } catch {
          return NextResponse.json(
            { error: "Format catalog JSON tidak valid.", code: "BAD_CATALOG" },
            { status: 400 }
          );
        }
      }
    } else {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json(
          { error: "Payload request tidak valid.", code: "BAD_REQUEST" },
          { status: 400 }
        );
      }
      if (typeof body.photoDataUrl === "string" && body.photoDataUrl.startsWith("data:")) {
        const parsed = parseDataUrlToBlob(body.photoDataUrl);
        fileBlob = parsed.blob;
        filename = typeof body.filename === "string" && body.filename ? body.filename : `nota.${parsed.ext}`;
      }
      if (typeof body.tanggal === "string" && body.tanggal.trim()) tanggal = body.tanggal.trim();
      if (typeof body.metodeBayar === "string" && body.metodeBayar.trim()) metodeBayar = body.metodeBayar.trim();
      if (Array.isArray(body.catalog)) clientCatalog = body.catalog;
      if (body.forceGemini === true || body.force_gemini === true) forceGemini = true;
    }

    if (!fileBlob || fileBlob.size === 0) {
      return NextResponse.json(
        { error: "Berkas foto catatan kosong atau tidak ditemukan.", code: "MISSING_FILE" },
        { status: 400 }
      );
    }

    const activeCatalog = await getActiveMenuCatalogForMl(clientCatalog);
    const mlRecap = await extractOrderRecapFromMl({
      file: fileBlob,
      filename,
      tanggal,
      metodeBayar,
      catalog: activeCatalog,
      forceGemini,
    });

    const mappedItems = mlRecap.items.map((item, idx) => {
      const matchedCatalog = activeCatalog.find(
        (c) =>
          (item.menu_item_id != null && c.id === item.menu_item_id) ||
          (item.menu_code && c.code?.toLowerCase() === item.menu_code.toLowerCase()) ||
          c.name.toLowerCase() === item.nama_menu.toLowerCase()
      );
      const resolvedId = item.matched
        ? item.menu_item_id ?? matchedCatalog?.id ?? null
        : null;

      return {
        name: item.nama_menu,
        rawText: item.teks_mentah_ocr,
        menuCode: item.menu_code,
        qty: item.qty,
        price: item.harga_satuan,
        subtotal: item.subtotal,
        paymentMethod: item.metode_bayar,
        confidence: item.ocr_confidence,
        matched: item.matched,
        menuItemId: resolvedId,
        rowIndex: item.row_index ?? undefined,
        bbox: item.bbox ?? undefined,
        qtyBbox: item.qty_bbox ?? null,
        itemBbox: item.item_bbox ?? undefined,
        predictedQty: item.predicted_qty ?? item.qty,
        predictedItem: item.predicted_item ?? item.teks_mentah_ocr,
        predictedMenuCode: item.predicted_menu_code ?? (item.matched ? item.menu_code : null),
        qtyConfidence: item.qty_confidence ?? null,
        itemConfidence: item.item_confidence ?? item.ocr_confidence,
        assistedByGemini: Boolean(item.assisted_by_gemini),
        note: item.matched
          ? `${item.metode_bayar}${item.teks_mentah_ocr ? ` · OCR: ${item.teks_mentah_ocr}` : ""}`
          : "Tidak cocok dengan menu resmi — perlu dicek",
      };
    });

    return NextResponse.json({
      ...mlRecap,
      extractionId: mlRecap.extraction_id ?? undefined,
      sourcePhotoHash: mlRecap.source_photo_hash ?? undefined,
      geminiFallbackUsed: Boolean(mlRecap.gemini_fallback_used),
      geminiFallbackReason: mlRecap.gemini_fallback_reason ?? null,
      geminiQuotaRemaining: mlRecap.gemini_quota_remaining ?? null,
      geminiDailyLimit: mlRecap.gemini_daily_limit ?? null,
      geminiCached: Boolean(mlRecap.gemini_cached),
      needsReview: mlRecap.perlu_tinjauan_manual,
      mappedItems,
    });
  } catch (err: unknown) {
    if (err instanceof MlServiceError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          perlu_tinjauan_manual: true,
        },
        { status: err.statusCode }
      );
    }
    const message = err instanceof Error ? err.message : "Gagal memproses foto catatan.";
    return NextResponse.json(
      { error: message, code: "INTERNAL_ERROR", perlu_tinjauan_manual: true },
      { status: 500 }
    );
  }
}
