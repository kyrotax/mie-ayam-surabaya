import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/admin/auth/account";
import { curateFeedbackSampleInMl, MlServiceError } from "@/lib/ml-client";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ sampleId: string }> }
) {
  if (!(await requireOwner())) {
    return NextResponse.json({ error: "Hanya Owner yang dapat melakukan kurasi OCR." }, { status: 403 });
  }
  const { sampleId } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
  }

  const nextStatus = body.status;
  if (
    nextStatus !== "approved" &&
    nextStatus !== "rejected" &&
    nextStatus !== "pending" &&
    nextStatus !== "archived_out_of_scope"
  ) {
    return NextResponse.json({ error: "Status kurasi tidak valid." }, { status: 400 });
  }

  try {
    const updated = await curateFeedbackSampleInMl(sampleId, {
      status: nextStatus,
      rejection_reason:
        typeof body.rejection_reason === "string"
          ? body.rejection_reason
          : typeof body.rejectionReason === "string"
          ? body.rejectionReason
          : undefined,
      corrected_label:
        typeof body.corrected_label === "string"
          ? body.corrected_label
          : typeof body.correctedLabel === "string"
          ? body.correctedLabel
          : undefined,
    });
    return NextResponse.json({ status: "success", sample: updated });
  } catch (err: unknown) {
    if (err instanceof MlServiceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memperbarui status sampel." },
      { status: 500 }
    );
  }
}
