import { NextResponse } from "next/server";
import { z } from "zod";
import { handleIncomingChat } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const webhookSchema = z.object({
  message: z.string().trim().min(1, "Pesan tidak boleh kosong.").max(1000, "Pesan maksimal 1000 karakter."),
  senderId: z.string().trim().min(1).max(120).optional(),
  platform: z.enum(["web", "whatsapp"]).optional(),
});

export async function POST(req: Request) {
  try {
    if (req.headers.get("authorization") !== `Bearer ${process.env.WHATSAPP_API_TOKEN}` || !process.env.WHATSAPP_API_TOKEN) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const parsed = webhookSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Payload tidak valid.",
        },
        { status: 400 }
      );
    }

    const result = await handleIncomingChat({
      message: parsed.data.message,
      senderId: parsed.data.senderId,
      platform: parsed.data.platform ?? "web",
    });

    return NextResponse.json({
      status: "ok",
      ...result,
    });
  } catch (error) {
    console.error("Error in POST /api/whatsapp/webhook:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat memproses pesan chatbot." },
      { status: 500 }
    );
  }
}
