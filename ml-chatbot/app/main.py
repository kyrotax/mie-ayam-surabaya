import hmac
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
from fastapi import Depends, FastAPI, Header, HTTPException, status

from app.normalize import normalize_text
from app.schemas import ChatIntentRequest, ChatIntentResponse

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_PATH = BASE_DIR / "models" / "intent_svm.joblib"

app = FastAPI(
    title="Mie Ayam Surabaya Chatbot Intent API",
    version="1.0.0",
    description="Intent classification and Surabaya slang normalization service.",
)


@lru_cache(maxsize=1)
def get_model() -> Any:
    if not MODEL_PATH.exists():
        raise RuntimeError(f"Model file not found at {MODEL_PATH}. Run train_intent.py first.")
    return joblib.load(MODEL_PATH)


def get_expected_api_key() -> str:
    return os.getenv("ML_CHATBOT_API_KEY") or os.getenv("ML_API_KEY") or "dev-chatbot-key"


def verify_api_key(x_api_key: str | None = Header(default=None, alias="x-api-key")) -> str:
    expected = get_expected_api_key()
    if not x_api_key or not hmac.compare_digest(x_api_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing API Key",
        )
    return x_api_key


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/chat/intent", response_model=ChatIntentResponse)
def predict_chat_intent(
    payload: ChatIntentRequest,
    _: str = Depends(verify_api_key),
) -> ChatIntentResponse:
    normalized = normalize_text(payload.message)
    if not normalized:
        return ChatIntentResponse(
            intent="oot",
            confidence=1.0,
            normalized_text="",
        )

    model = get_model()
    probabilities = model.predict_proba([normalized])[0]
    classes = model.classes_
    best_idx = int(probabilities.argmax())
    intent = str(classes[best_idx])
    confidence = round(float(probabilities[best_idx]), 4)
    confidence = max(0.0, min(1.0, confidence))

    return ChatIntentResponse(
        intent=intent,  # type: ignore[arg-type]
        confidence=confidence,
        normalized_text=normalized,
    )
