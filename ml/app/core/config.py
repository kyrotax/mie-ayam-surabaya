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
    FEEDBACK_STAGING_DIR: Optional[str] = None
    RAG_INDEX_DIR: Optional[str] = None
    FEEDBACK_RETRAIN_THRESHOLD: int = 50
    FEEDBACK_SNAPSHOT_TTL_HOURS: int = 72
    FEEDBACK_SNAPSHOT_MAX_COUNT: int = 200
    GEMINI_API_KEY: Optional[str] = None
    ENABLE_GEMINI_FALLBACK: bool = True
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_EMBEDDING_MODEL: str = "gemini-embedding-001"
    GEMINI_EMBEDDING_DIM: int = 768
    RAG_TOP_K: int = 3
    GEMINI_CONFIDENCE_THRESHOLD: float = 0.80
    GEMINI_DAILY_MAX_CALLS: int = 20
    GEMINI_TIMEOUT_SECONDS: float = 15.0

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

    def get_feedback_staging_dir(self) -> Path:
        """Mengembalikan direktori runtime feedback_staging aktif."""
        raw_dir = os.getenv("FEEDBACK_STAGING_DIR") or self.FEEDBACK_STAGING_DIR
        if raw_dir:
            return Path(raw_dir)
        return _ML_ROOT / "data" / "feedback_staging"

    def get_rag_index_dir(self) -> Path:
        """Mengembalikan direktori persisten indeks vektor FAISS RAG."""
        raw_dir = os.getenv("RAG_INDEX_DIR") or self.RAG_INDEX_DIR
        if raw_dir:
            return Path(raw_dir)
        return _ML_ROOT / "data" / "rag_index"

    def get_gemini_api_key(self) -> Optional[str]:
        """Mengembalikan GEMINI_API_KEY aktif yang valid (non-placeholder), tanpa pernah me-log nilainya."""
        for candidate in (os.getenv("GEMINI_API_KEY"), self.GEMINI_API_KEY):
            if candidate and candidate.strip().lower() not in _API_KEY_PLACEHOLDERS:
                return candidate.strip()
        return None


settings = Settings()
