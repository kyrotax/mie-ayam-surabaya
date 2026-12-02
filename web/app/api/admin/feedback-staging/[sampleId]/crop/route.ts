import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/admin/auth/account";
import { fetchFeedbackSampleCropFromMl } from "@/lib/ml-client";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ sampleId: string }> }
) {
  if (!(await requireOwner())) {
    return new NextResponse(null, { status: 403 });
  }
  const { sampleId } = await context.params;
  try {
    const mlRes = await fetchFeedbackSampleCropFromMl(sampleId);
    if (!mlRes.ok) {
      return new NextResponse(null, { status: mlRes.status });
    }
    const buf = await mlRes.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": mlRes.headers.get("content-type") || "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
