"""
Layanan Prediksi Intent untuk Chatbot Mie Ayam Surabaya.
Memuat model terbaik yang telah dilatih (TF-IDF + Linear SVM / Logistic Regression)
dan melakukan normalisasi dialek Suroboyoan serta inferensi cepat untuk 5 kelas intent.
"""

from pathlib import Path
import joblib
import numpy as np

from app.classifier.normalize import normalize_text, preprocess_text

CANONICAL_INTENTS = (
    "tanya_produk",
    "pemesanan",
    "operasional",
    "keluhan",
    "oot",
)

_DEFAULT_MODEL_PATH = Path(__file__).resolve().parent / "intent_model_best.joblib"
_ALT_DATA_SCIENCE_PATH = (
    Path(__file__).resolve().parents[3] / "data-science" / "models" / "intent_model_best.joblib"
)


class IntentClassifierService:
    """Wrapper inferensi TF-IDF + Classifier untuk klasifikasi 5 kelas intent."""

    def __init__(self, model_path: str | None = None):
        candidates = []
        if model_path:
            candidates.append(Path(model_path))
        candidates.extend(
            [
                _DEFAULT_MODEL_PATH,
                Path("ml/app/classifier/intent_model_best.joblib"),
                _ALT_DATA_SCIENCE_PATH,
                Path("data-science/models/intent_model_best.joblib"),
            ]
        )

        resolved_path = next((p for p in candidates if p.exists()), None)
        if resolved_path is None:
            raise FileNotFoundError(
                f"Model file tidak ditemukan di {[str(p) for p in candidates]}"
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
            self.labels = [str(lbl) for lbl in artifact.get("labels", self.model.classes_)]
            self.model_name = artifact.get("model_name", "TF-IDF + Linear SVM")
        else:
            # Kompatibilitas jika artefak berupa sklearn Pipeline langsung
            self.vectorizer = None
            self.model = artifact
            self.labels = [str(lbl) for lbl in getattr(artifact, "classes_", CANONICAL_INTENTS)]
            self.model_name = type(artifact).__name__

    @staticmethod
    def _softmax(x: np.ndarray) -> np.ndarray:
        e_x = np.exp(x - np.max(x))
        return e_x / e_x.sum(axis=0)

    def predict(self, text: str) -> dict:
        """Memprediksi intent dan confidence score dari teks pesan pelanggan."""
        clean = normalize_text(text)
        if not clean:
            return {
                "intent": "oot",
                "confidence": 1.0,
                "clean_text": "",
                "normalized_text": "",
                "all_scores": {lbl: (1.0 if lbl == "oot" else 0.0) for lbl in self.labels},
            }

        features = self.vectorizer.transform([clean]) if self.vectorizer is not None else [clean]
        classes = [str(c) for c in self.model.classes_]

        if hasattr(self.model, "predict_proba"):
            probs = self.model.predict_proba(features)[0]
            pred_idx = int(np.argmax(probs))
            pred_label = classes[pred_idx]
            confidence = float(probs[pred_idx])
            all_scores = {
                cls_name: round(float(prob), 4)
                for cls_name, prob in zip(classes, probs)
            }
        elif hasattr(self.model, "decision_function"):
            scores = self.model.decision_function(features)[0]
            probs = self._softmax(scores)
            pred_idx = int(np.argmax(probs))
            pred_label = classes[pred_idx]
            confidence = float(probs[pred_idx])
            all_scores = {
                cls_name: round(float(prob), 4)
                for cls_name, prob in zip(classes, probs)
            }
        else:
            pred_label = str(self.model.predict(features)[0])
            confidence = 0.90
            all_scores = {pred_label: 0.90}

        confidence = max(0.0, min(1.0, round(confidence, 4)))

        return {
            "intent": pred_label,
            "confidence": confidence,
            "clean_text": clean,
            "normalized_text": clean,
            "all_scores": all_scores,
        }


_service_instance: IntentClassifierService | None = None


def get_intent_classifier() -> IntentClassifierService:
    """Mengembalikan singleton IntentClassifierService."""
    global _service_instance
    if _service_instance is None:
        _service_instance = IntentClassifierService()
    return _service_instance


def reload_intent_classifier(model_path: str | None = None) -> IntentClassifierService:
    """Memuat ulang singleton IntentClassifierService (berguna setelah retrain / test)."""
    global _service_instance
    _service_instance = IntentClassifierService(model_path=model_path)
    return _service_instance
