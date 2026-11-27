export type ChatIntent = "tanya_produk" | "operasional" | "keluhan" | "oot";

export interface ChatIntentPrediction {
  intent: ChatIntent;
  confidence: number;
  normalized_text: string;
}

const VALID_INTENTS: ReadonlySet<string> = new Set<ChatIntent>([
  "tanya_produk",
  "operasional",
  "keluhan",
  "oot",
]);

function getChatbotMlConfig() {
  const baseUrl = (process.env.ML_CHATBOT_URL || "http://localhost:8001").replace(/\/+$/, "");
  const apiKey = process.env.ML_CHATBOT_API_KEY || process.env.ML_API_KEY || "dev-chatbot-key";
  return { baseUrl, apiKey };
}

/**
 * Call the Python ML Chatbot service to normalize Surabaya slang and classify intent.
 */
export async function predictChatIntent(message: string): Promise<ChatIntentPrediction> {
  const trimmed = message.trim();
  if (!trimmed) {
    throw new Error("Pesan tidak boleh kosong.");
  }

  const { baseUrl, apiKey } = getChatbotMlConfig();
  const response = await fetch(`${baseUrl}/chat/intent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ message: trimmed }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    const errorDetail = await response.text().catch(() => "");
    throw new Error(`ML Chatbot service error (${response.status}): ${errorDetail || response.statusText}`);
  }

  const data = (await response.json()) as Partial<ChatIntentPrediction>;
  if (
    !data ||
    typeof data.intent !== "string" ||
    !VALID_INTENTS.has(data.intent) ||
    typeof data.confidence !== "number" ||
    typeof data.normalized_text !== "string"
  ) {
    throw new Error("Format respons dari ML Chatbot service tidak valid.");
  }

  return {
    intent: data.intent as ChatIntent,
    confidence: Math.max(0, Math.min(1, data.confidence)),
    normalized_text: data.normalized_text,
  };
}

// Satu-satunya tempat memanggil service ML lainnya
export async function callMlService(endpoint: string, payload: unknown) {
  const mlServiceUrl = (process.env.ML_SERVICE_URL || "http://localhost:8000").replace(/\/+$/, "");
  const apiKey = process.env.ML_API_KEY || "";
  const response = await fetch(`${mlServiceUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "x-api-key": apiKey } : {}),
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`ML service error (${response.status}): ${response.statusText}`);
  }

  return response.json();
}
