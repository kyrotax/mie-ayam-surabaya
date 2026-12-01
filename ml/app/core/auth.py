"""Verifikasi API Key untuk komunikasi internal antar-layanan."""

import hmac
from typing import Optional
from fastapi import Header, HTTPException, status
from app.core.config import settings


async def verify_api_key(x_api_key: Optional[str] = Header(default=None, alias="X-API-Key")):
    """Memvalidasi header X-API-Key bila ML_API_KEY/API_KEY dikonfigurasi atau diwajibkan."""
    expected_key = settings.get_effective_api_key()

    if not settings.is_api_key_enforced():
        if x_api_key is not None and not hmac.compare_digest(x_api_key, settings.API_KEY):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid API Key",
            )
        return

    if not expected_key or not x_api_key or not hmac.compare_digest(x_api_key, expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API Key",
        )
