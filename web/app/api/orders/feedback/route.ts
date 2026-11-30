import { NextResponse } from "next/server";
import type { FeedbackCorrectionPayload } from "@/lib/admin/types";
import { MlServiceError, submitFeedbackToMl } from "@/lib/ml-client";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Payload feedback tidak valid.", forwarded: false },
      { status: 400 }
    );
  }

  const extractionId =
    typeof body.extractionId === "string"
      ? body.extractionId.trim()
      : typeof body.extraction_id === "string"
      ? body.extraction_id.trim()
      : "";
  const sourcePhotoHash =
    typeof body.sourcePhotoHash === "string"
      ? body.sourcePhotoHash.trim()
      : typeof body.source_photo_hash === "string"
      ? body.source_photo_hash.trim()
      : undefined;

  const rawCorrections = Array.isArray(body.corrections)
    ? (body.corrections as FeedbackCorrectionPayload[])
    : [];

  if (!extractionId || rawCorrections.length === 0) {
    return NextResponse.json(
      {
        status: "skipped",
        forwarded: false,
        savedCount: 0,
        reason: "Tidak ada koreksi OCR dengan extractionId yang valid.",
      },
      { status: 200 }
    );
  }

  // Filter pertahanan ganda: wajib punya row_index valid (item tambah manual tidak memiliki row_index)
  const validCorrections = rawCorrections.filter(
    (c) =>
      c &&
      typeof c === "object" &&
      typeof c.row_index === "number" &&
      Number.isInteger(c.row_index) &&
      c.row_index >= 0
  );

  if (validCorrections.length === 0) {
    return NextResponse.json(
      {
        status: "skipped",
        forwarded: false,
        savedCount: 0,
        reason: "Seluruh item berasal dari tambah manual tanpa row_index OCR.",
      },
      { status: 200 }
    );
  }

  try {
    const mlRes = await submitFeedbackToMl({
      extractionId,
      sourcePhotoHash,
      corrections: validCorrections,
      timeoutMs: 4500,
    });

    return NextResponse.json({
      status: mlRes.status,
      forwarded: true,
      savedCount: mlRes.saved_count,
      skippedCount: mlRes.skipped_count,
      savedSamples: mlRes.saved_samples,
      summary: mlRes.summary,
    });
  } catch (err: unknown) {
    // Best-effort & non-blocking: bila ML offline / timeout / snapshot expired, tetap sukses 202
    const reason =
      err instanceof MlServiceError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
        ? err.message
        : "Layanan ML tidak terjangkau";

    return NextResponse.json(
      {
        status: "queued_skipped",
        forwarded: false,
        savedCount: 0,
        reason,
      },
      { status: 202 }
    );
  }
}
