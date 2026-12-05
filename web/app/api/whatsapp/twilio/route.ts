import twilio from "twilio";
import { handleIncomingChat } from "@/lib/whatsapp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const webhookUrl = process.env.TWILIO_WHATSAPP_WEBHOOK_URL;
  if (!authToken || !webhookUrl) {
    return new Response("Twilio webhook is not configured", { status: 503 });
  }

  const signature = request.headers.get("x-twilio-signature");
  const contentType = request.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "application/x-www-form-urlencoded") {
    return new Response("Unsupported content type", { status: 415 });
  }

  const form = new URLSearchParams(await request.text());
  const params = Object.fromEntries(form);
  if (form.size !== Object.keys(params).length) {
    return new Response("Duplicate form fields", { status: 400 });
  }
  if (!signature || !twilio.validateRequest(authToken, signature, webhookUrl, params)) {
    return new Response("Invalid Twilio signature", { status: 403 });
  }

  const response = new twilio.twiml.MessagingResponse();
  const sender = /^whatsapp:(\+[1-9]\d{6,14})$/.exec(params.From ?? "")?.[1];
  const message = params.Body?.trim();
  if (sender && message) {
    if (message.length > 1000) {
      response.message("Pesan maksimal 1000 karakter. Silakan kirim pertanyaan yang lebih singkat.");
    } else {
      const result = await handleIncomingChat({ message, senderId: sender, platform: "whatsapp" });
      if (!result.skipReply && result.reply) {
        response.message(result.reply);
      }
    }
  }

  return new Response(response.toString(), {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}
