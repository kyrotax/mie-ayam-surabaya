import { NextResponse } from "next/server";
import { callMlService, MlServiceError } from "@/lib/ml-client";
import type { BusinessRecommendationResponse } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      periode_hari?: number;
      max_insights?: number;
      orders?: unknown[];
      chats?: unknown[];
    };

    const result = await callMlService<BusinessRecommendationResponse>(
      "/api/v1/ai/recommendations",
      {
        periode_hari: body.periode_hari ?? 7,
        max_insights: body.max_insights ?? 3,
        orders: Array.isArray(body.orders) ? body.orders : [],
        chats: Array.isArray(body.chats) ? body.chats : [],
      }
    );

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof MlServiceError) {
      const friendlyMessage =
        err.statusCode === 502 || err.statusCode === 504
          ? "Layanan analitik ML belum aktif di port 8000. Jalankan server FastAPI ML (uvicorn app.main:app --port 8000) lalu klik Coba Lagi."
          : err.message;
      return NextResponse.json(
        {
          status: "error",
          message: friendlyMessage,
        },
        { status: err.statusCode || 502 }
      );
    }

    const message =
      err instanceof Error
        ? err.message
        : "Gagal mengambil rekomendasi bisnis dari layanan ML.";
    return NextResponse.json(
      { status: "error", message },
      { status: 500 }
    );
  }
}
