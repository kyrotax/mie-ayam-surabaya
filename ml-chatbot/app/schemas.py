from typing import Literal
from pydantic import BaseModel, Field

IntentLabel = Literal["tanya_produk", "pemesanan", "operasional", "keluhan", "oot"]


class ChatIntentRequest(BaseModel):
    message: str = Field(..., min_length=1, description="Pesan pelanggan yang akan diklasifikasikan")


class ChatIntentResponse(BaseModel):
    intent: IntentLabel
    confidence: float = Field(..., ge=0.0, le=1.0)
    normalized_text: str
