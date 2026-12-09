import type { SentimentLabel } from "@/lib/ml-client";

const NEGATIVE_KEYWORDS = [
  "kecewa",
  "buruk",
  "lembek",
  "keasinan",
  "asin",
  "hambar",
  "tawar",
  "basi",
  "dingin",
  "adem",
  "lama",
  "suwe",
  "suwi",
  "judes",
  "jutek",
  "kotor",
  "lalat",
  "rambut",
  "alot",
  "gosong",
  "pahit",
  "mahal",
  "sedikit",
  "dikit",
  "sitik",
  "bocor",
  "tumpah",
  "salah",
  "kurang",
  "kapok",
  "parah",
  "komplain",
];

/**
 * Fallback klasifikasi sentimen berbasis kata kunci bila layanan FastAPI ML tidak dapat dihubungi.
 */
export function classifySentimentFallback(text: string): {
  sentiment: SentimentLabel;
  confidence: number;
  normalized_text: string;
  scores: Record<string, number>;
} {
  const lower = text.toLowerCase().trim();
  const negHits = NEGATIVE_KEYWORDS.filter((kw) => lower.includes(kw)).length;
  const sentiment: SentimentLabel = negHits > 0 ? "negatif" : "positif";
  const confidence = negHits > 0 ? Math.min(0.92, 0.72 + negHits * 0.06) : 0.78;
  return {
    sentiment,
    confidence,
    normalized_text: lower,
    scores:
      sentiment === "positif"
        ? { positif: confidence, negatif: Number((1 - confidence).toFixed(4)) }
        : { positif: Number((1 - confidence).toFixed(4)), negatif: confidence },
  };
}
