"""
Layanan Prediksi Sentimen Ulasan & Pesan Pelanggan Mie Ayam Surabaya.
Mengklasifikasikan teks ke 2 kelas ('positif' dan 'negatif') menggunakan
pipeline TF-IDF (Word+Char) + Classifier terkalibrasi.
"""

from pathlib import Path
from typing import Iterable, List

import joblib
import numpy as np

from app.classifier.normalize import normalize_text

SENTIMENT_LABELS = ("negatif", "positif")

_DEFAULT_MODEL_PATH = Path(__file__).resolve().parent / "sentiment_model.joblib"
_ALT_DATA_SCIENCE_PATH = (
    Path(__file__).resolve().parents[3] / "data-science" / "models" / "sentiment_model.joblib"
)


class SentimentClassifierService:
    """Wrapper inferensi TF-IDF + Classifier untuk analisis sentimen 2 kelas."""

    def __init__(self, model_path: str | None = None):
        candidates = []
        if model_path:
            candidates.append(Path(model_path))
        candidates.extend(
            [
                _DEFAULT_MODEL_PATH,
                Path("ml/app/classifier/sentiment_model.joblib"),
                _ALT_DATA_SCIENCE_PATH,
                Path("data-science/models/sentiment_model.joblib"),
            ]
        )

        resolved_path = next((p for p in candidates if p.exists()), None)
        if resolved_path is None:
            raise FileNotFoundError(
                f"Model sentimen tidak ditemukan di {[str(p) for p in candidates]}"
            )

        self.model_path = resolved_path
        artifact = joblib.load(resolved_path)

        if isinstance(artifact, dict):
            if "pipeline" in artifact and artifact["pipeline"] is not None:
                self.vectorizer = None
                self.model = artifact["pipeline"]
            else:
                self.vectorizer = artifact.get("vectorizer")
                self.model = artifact["model"]
            self.classes = [str(c) for c in artifact.get("classes", self.model.classes_)]
            self.model_name = artifact.get("model_name", "TF-IDF + Classifier")
        else:
            self.vectorizer = None
            self.model = artifact
            self.classes = [str(c) for c in getattr(artifact, "classes_", SENTIMENT_LABELS)]
            self.model_name = type(artifact).__name__

    def predict(self, text: str) -> dict:
        """Memprediksi sentimen ('positif' | 'negatif') dan confidence score."""
        clean = normalize_text(text)
        if not clean:
            return {
                "sentiment": "positif",
                "confidence": 0.5,
                "normalized_text": "",
                "scores": {"positif": 0.5, "negatif": 0.5},
            }

        features = self.vectorizer.transform([clean]) if self.vectorizer is not None else [clean]
        classes = [str(c) for c in self.model.classes_]

        if hasattr(self.model, "predict_proba"):
            probs = self.model.predict_proba(features)[0]
            pred_idx = int(np.argmax(probs))
            sentiment = classes[pred_idx]
            confidence = float(probs[pred_idx])
            scores = {cls_name: round(float(p), 4) for cls_name, p in zip(classes, probs)}
        else:
            sentiment = str(self.model.predict(features)[0])
            confidence = 0.85
            scores = {lbl: (0.85 if lbl == sentiment else 0.15) for lbl in classes}

        confidence = max(0.0, min(1.0, round(confidence, 4)))
        return {
            "sentiment": sentiment,
            "confidence": confidence,
            "normalized_text": clean,
            "scores": scores,
        }

    def predict_batch(self, texts: Iterable[str]) -> List[dict]:
        """Memprediksi sentimen untuk sekumpulan ulasan/pesan sekaligus."""
        return [self.predict(t) for t in texts]


_sentiment_instance: SentimentClassifierService | None = None


def get_sentiment_classifier() -> SentimentClassifierService:
    """Mengembalikan singleton SentimentClassifierService."""
    global _sentiment_instance
    if _sentiment_instance is None:
        _sentiment_instance = SentimentClassifierService()
    return _sentiment_instance


def reload_sentiment_classifier(model_path: str | None = None) -> SentimentClassifierService:
    """Memuat ulang singleton SentimentClassifierService."""
    global _sentiment_instance
    _sentiment_instance = SentimentClassifierService(model_path=model_path)
    return _sentiment_instance
