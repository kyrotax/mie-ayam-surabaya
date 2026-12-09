"""Dual-backend text embedder untuk RAG: Gemini Embedding API + fallback TF-IDF lokal."""

from __future__ import annotations

from contextlib import nullcontext
import logging
from typing import Any, Optional, Sequence

import httpx
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import FeatureUnion

from app.classifier.normalize import normalize_text
from app.core.config import settings

logger = logging.getLogger(__name__)


def l2_normalize_vectors(vectors: np.ndarray) -> np.ndarray:
    """Menormalisasi baris vektor ke panjang unit L2 bertipe float32 untuk FAISS IndexFlatIP."""
    arr = np.asarray(vectors, dtype=np.float32)
    if arr.ndim == 1:
        arr = arr.reshape(1, -1)
    if arr.size == 0:
        return arr
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms > 1e-12, norms, 1.0)
    return (arr / norms).astype(np.float32, copy=False)


def _prepare_rag_text(text: str) -> str:
    norm = normalize_text(text or "")
    raw = (text or "").strip().lower()
    if norm and norm != raw:
        return f"{raw} {norm}".strip()
    return norm or raw


class TfidfEmbeddingBackend:
    """Backend embedding lokal 100% offline berbasis Word+Char TF-IDF L2-normalized."""

    backend_name = "tfidf_local"

    def __init__(self, vectorizer: Optional[FeatureUnion] = None) -> None:
        self.vectorizer = vectorizer or FeatureUnion(
            [
                (
                    "word",
                    TfidfVectorizer(
                        ngram_range=(1, 2),
                        sublinear_tf=True,
                        lowercase=True,
                    ),
                ),
                (
                    "char",
                    TfidfVectorizer(
                        analyzer="char_wb",
                        ngram_range=(3, 5),
                        sublinear_tf=True,
                        lowercase=True,
                    ),
                ),
            ]
        )
        self._fitted = vectorizer is not None

    def fit_embed_documents(self, texts: Sequence[str]) -> np.ndarray:
        prepared = [_prepare_rag_text(t) for t in texts]
        matrix = self.vectorizer.fit_transform(prepared)
        self._fitted = True
        return l2_normalize_vectors(matrix.toarray())

    def embed_query(self, query: str) -> np.ndarray:
        if not self._fitted:
            raise RuntimeError("TfidfEmbeddingBackend belum di-fit pada dokumen.")
        matrix = self.vectorizer.transform([_prepare_rag_text(query)])
        return l2_normalize_vectors(matrix.toarray())


class GeminiEmbeddingBackend:
    """Backend embedding semantik menggunakan Gemini API (`gemini-embedding-001`) via google-genai."""

    backend_name = "gemini_embedding_001"

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        output_dim: Optional[int] = None,
        client: Any = None,
    ) -> None:
        self.api_key = (api_key or "").strip() or None
        self.model = model or settings.GEMINI_EMBEDDING_MODEL
        self.output_dim = int(output_dim or settings.GEMINI_EMBEDDING_DIM)
        self._client = client

    def _open_client(self):
        if self._client is not None:
            return nullcontext(self._client)
        if not self.api_key:
            raise RuntimeError("GEMINI_API_KEY tidak tersedia untuk GeminiEmbeddingBackend.")
        from google import genai
        from google.genai import types

        timeout_s = max(1.0, float(settings.GEMINI_TIMEOUT_SECONDS))
        return genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(httpx_client=httpx.Client(timeout=timeout_s)),
        )

    def _embed_many(self, texts: Sequence[str]) -> np.ndarray:
        from google.genai import types

        prepared = [str(t).strip() or "kosong" for t in texts]
        config = types.EmbedContentConfig(output_dimensionality=self.output_dim)
        with self._open_client() as client:
            response = client.models.embed_content(
                model=self.model,
                contents=prepared if len(prepared) > 1 else prepared[0],
                config=config,
            )
        embeddings = getattr(response, "embeddings", None) or []
        if len(embeddings) != len(prepared):
            raise RuntimeError(
                f"Jumlah embedding Gemini tidak sesuai: {len(embeddings)} != {len(prepared)}"
            )
        matrix = np.array([list(item.values) for item in embeddings], dtype=np.float32)
        return l2_normalize_vectors(matrix)

    def fit_embed_documents(self, texts: Sequence[str]) -> np.ndarray:
        return self._embed_many(texts)

    def embed_query(self, query: str) -> np.ndarray:
        return self._embed_many([_prepare_rag_text(query) or query])


class ResiliencyEmbeddingBackend:
    """Wrapper tangguh: mencoba backend utama (Gemini), lalu fallback otomatis ke TF-IDF lokal."""

    def __init__(
        self,
        primary: Optional[GeminiEmbeddingBackend] = None,
        fallback: Optional[TfidfEmbeddingBackend] = None,
    ) -> None:
        self.primary = primary
        self.fallback = fallback or TfidfEmbeddingBackend()
        self.active_backend_name = (
            primary.backend_name if primary is not None else self.fallback.backend_name
        )

    @property
    def backend_name(self) -> str:
        return self.active_backend_name

    def fit_embed_documents(self, texts: Sequence[str]) -> np.ndarray:
        if self.primary is not None:
            try:
                vecs = self.primary.fit_embed_documents(texts)
                self.active_backend_name = self.primary.backend_name
                return vecs
            except Exception as exc:
                logger.warning("Gemini embedding unavailable during indexing, falling back to tfidf_local: %s", exc)
        vecs = self.fallback.fit_embed_documents(texts)
        self.active_backend_name = self.fallback.backend_name
        return vecs

    def embed_query(self, query: str) -> np.ndarray:
        if self.active_backend_name == self.fallback.backend_name or self.primary is None:
            return self.fallback.embed_query(query)
        try:
            return self.primary.embed_query(query)
        except Exception as exc:
            raise RuntimeError(f"Primary embedding query failed: {exc}") from exc


def create_embedding_backend(api_key: Optional[str] = None) -> ResiliencyEmbeddingBackend:
    """Membangun backend embedding sesuai ketersediaan GEMINI_API_KEY."""
    resolved_key = api_key if api_key is not None else settings.get_gemini_api_key()
    primary = GeminiEmbeddingBackend(api_key=resolved_key) if resolved_key else None
    return ResiliencyEmbeddingBackend(primary=primary, fallback=TfidfEmbeddingBackend())
