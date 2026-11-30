"""Konfigurasi terpusat untuk layanan ML/AI Mie Ayam Surabaya."""

import os
from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

_ML_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _ML_ROOT.parent
_API_KEY_PLACEHOLDERS = {"", "changeme", "your_ml_service_secret_key", "none", "null"}


class Settings(BaseSettings):
    """Pengaturan environment service FastAPI ML (100% lokal)."""

    API_KEY: str = "changeme"
    ML_API_KEY: Optional[str] = None
    REQUIRE_API_KEY: bool = False
    AIR_MINERAL_PRICE: int = 5000
    DEFAULT_PAYMENT_METHOD: str = "Tunai"
    PRISMA_DATABASE_PATH: Optional[str] = None
    SYNC_CATALOG_FROM_PRISMA: bool = False

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_ML_ROOT / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def get_effective_api_key(self) -> Optional[str]:
        """Mengembalikan API key aktif dari ML_API_KEY atau API_KEY bila valid (non-placeholder)."""
        candidates = (
            os.getenv("ML_API_KEY"),
            self.ML_API_KEY,
            os.getenv("API_KEY"),
            self.API_KEY,
        )
        for key in candidates:
            if key and key.strip().lower() not in _API_KEY_PLACEHOLDERS:
                return key.strip()
        if self.REQUIRE_API_KEY and self.API_KEY and self.API_KEY.strip():
            return self.API_KEY.strip()
        return None

    def is_api_key_enforced(self) -> bool:
        """Menentukan apakah header X-API-Key wajib divalidasi."""
        return bool(self.REQUIRE_API_KEY or self.get_effective_api_key())

    def get_prisma_db_path(self) -> Optional[Path]:
        """Mengembalikan path SQLite Prisma web jika dikonfigurasi atau tersedia secara default."""
        raw_path = os.getenv("PRISMA_DATABASE_PATH") or self.PRISMA_DATABASE_PATH
        if raw_path:
            candidate = Path(raw_path)
            return candidate if candidate.exists() else None
        default_db = _REPO_ROOT / "web" / "prisma" / "dev.db"
        return default_db if default_db.exists() else None


settings = Settings()
