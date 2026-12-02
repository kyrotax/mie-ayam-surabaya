import { NextResponse } from "next/server";
import { supabase } from "@/src/supabaseClient";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { data: status, error } = await supabase
      .from("store_status")
      .select("*")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !status) {
      return NextResponse.json({
        isOpen: true,
        statusNote: "Buka",
        nextOpenText: null,
      });
    }

    const isOpen = Boolean(status.is_open);

    return NextResponse.json({
      isOpen,
      manualOverride: status.manual_override,
      statusNote: status.status_note || (isOpen ? "Warung sedang Buka" : "Warung sedang Tutup"),
      nextOpenText: status.next_open_text,
      updatedAt: status.updated_at,
    });
  } catch (error) {
    console.error("Error in GET /api/status:", error);
    return NextResponse.json(
      {
        isOpen: true,
        statusNote: "Buka (fallback)",
        nextOpenText: null,
      },
      { status: 200 }
    );
  }
}
