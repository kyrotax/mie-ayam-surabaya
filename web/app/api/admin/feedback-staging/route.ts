import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth/account";
import {
  getFeedbackStagingSamplesFromMl,
  getFeedbackStagingSummaryFromMl,
  MlServiceError,
} from "@/lib/ml-client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get("status") || "pending";
  const kindFilter = searchParams.get("kind") || undefined;
  const limitRaw = Number(searchParams.get("limit") || 100);
  const offsetRaw = Number(searchParams.get("offset") || 0);

  try {
    const [summary, listRes] = await Promise.all([
      getFeedbackStagingSummaryFromMl(),
      getFeedbackStagingSamplesFromMl({
        status: statusFilter,
        kind: kindFilter,
        limit: Number.isFinite(limitRaw) ? limitRaw : 100,
        offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      }),
    ]);

    return NextResponse.json({
      mlReachable: true,
      summary,
      total: listRes.total,
      samples: listRes.samples,
    });
  } catch (err: unknown) {
    const message =
      err instanceof MlServiceError
        ? err.message
        : err instanceof Error
        ? err.message
        : "Layanan ML belum aktif.";

    return NextResponse.json(
      {
        mlReachable: false,
        error: message,
        summary: null,
        total: 0,
        samples: [],
      },
      { status: err instanceof MlServiceError && err.statusCode === 401 ? 401 : 200 }
    );
  }
}
