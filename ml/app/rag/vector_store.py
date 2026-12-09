"""Vector Database RAG persisten berbasis FAISS (IndexFlatIP cosine similarity)."""

from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import logging
import os
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Tuple

import faiss
import joblib

from app.core.config import settings
from app.rag.embedder import (
    GeminiEmbeddingBackend,
    ResiliencyEmbeddingBackend,
    TfidfEmbeddingBackend,
    create_embedding_backend,
)
from app.rag.knowledge_loader import (
    KnowledgeChunk,
    compute_knowledge_hash,
    load_knowledge_chunks,
)

logger = logging.getLogger(__name__)
_STORE_LOCK = threading.RLock()
_RAG_STORE: Optional["FaissRagStore"] = None
_VALID_BACKENDS = {
    GeminiEmbeddingBackend.backend_name,
    TfidfEmbeddingBackend.backend_name,
}


@dataclass(frozen=True)
class RagSearchHit:
    """Satu hasil retrieval dokumen beserta skor kesamaan kosinus FAISS."""

    chunk_id: str
    source: str
    title: str
    content: str
    score: float
    backend: str


def _to_search_hit(chunk: KnowledgeChunk, score: float, backend_name: str) -> RagSearchHit:
    return RagSearchHit(
        chunk_id=chunk.chunk_id,
        source=chunk.source,
        title=chunk.title,
        content=chunk.content,
        score=round(min(1.0, max(0.0, float(score))), 4),
        backend=backend_name,
    )


def _atomic_write_text(path: Path, text: str) -> None:
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(text, encoding="utf-8")
    os.replace(tmp_path, path)


class FaissRagStore:
    """Mengelola indeks FAISS persisten, validasi hash katalog, dan pencarian Top-K."""

    def __init__(
        self,
        index_dir: Optional[Path] = None,
        knowledge_dir: Optional[Path] = None,
    ) -> None:
        self._explicit_index_dir = Path(index_dir) if index_dir is not None else None
        self._knowledge_dir = Path(knowledge_dir) if knowledge_dir is not None else None
        self._index: Optional[faiss.IndexFlatIP] = None
        self._chunks: List[KnowledgeChunk] = []
        self._backend: Optional[ResiliencyEmbeddingBackend] = None
        self._tfidf_fallback_index: Optional[faiss.IndexFlatIP] = None
        self._tfidf_fallback_backend: Optional[TfidfEmbeddingBackend] = None
        self._knowledge_hash: Optional[str] = None
        self._lock = threading.RLock()

    @property
    def index_dir(self) -> Path:
        return self._explicit_index_dir or settings.get_rag_index_dir()

    def _index_path(self) -> Path:
        return self.index_dir / "index.faiss"

    def _chunks_path(self) -> Path:
        return self.index_dir / "chunks.json"

    def _meta_path(self) -> Path:
        return self.index_dir / "backend_meta.json"

    def _tfidf_path(self) -> Path:
        return self.index_dir / "tfidf_vectorizer.joblib"

    def _build_in_memory_tfidf_index(
        self,
        chunks: List[KnowledgeChunk],
        fitted_backend: Optional[TfidfEmbeddingBackend] = None,
    ) -> Tuple[faiss.IndexFlatIP, TfidfEmbeddingBackend]:
        """Menyiapkan indeks TF-IDF in-memory agar kegagalan API sementara tidak menimpa indeks disk."""
        tfidf = fitted_backend or TfidfEmbeddingBackend()
        if fitted_backend is not None and tfidf._fitted:
            vecs = tfidf.vectorizer.transform([c.content for c in chunks])
            from app.rag.embedder import l2_normalize_vectors

            matrix = l2_normalize_vectors(vecs.toarray())
        else:
            matrix = tfidf.fit_embed_documents([c.content for c in chunks])
        idx = faiss.IndexFlatIP(int(matrix.shape[1]))
        idx.add(matrix)
        return idx, tfidf

    def _load_persisted_if_fresh(self, current_hash: str) -> bool:
        """Memuat indeks FAISS dari disk jika sesuai dengan hash knowledge base, dimensi, dan backend."""
        idx_path = self._index_path()
        chunks_path = self._chunks_path()
        meta_path = self._meta_path()
        if not (idx_path.exists() and chunks_path.exists() and meta_path.exists()):
            return False

        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if meta.get("knowledge_hash") != current_hash:
                return False

            saved_backend = meta.get("backend")
            if saved_backend not in _VALID_BACKENDS:
                return False

            api_key = settings.get_gemini_api_key()
            if saved_backend == GeminiEmbeddingBackend.backend_name and not api_key:
                return False

            raw_chunks = json.loads(chunks_path.read_text(encoding="utf-8"))
            chunks = [
                KnowledgeChunk(
                    chunk_id=c["chunk_id"],
                    source=c["source"],
                    title=c["title"],
                    content=c["content"],
                    intents=tuple(c.get("intents") or ()),
                )
                for c in raw_chunks
            ]
            index = faiss.read_index(str(idx_path))
            expected_dim = int(meta.get("dim") or 0)
            if index.ntotal != len(chunks) or (expected_dim > 0 and index.d != expected_dim):
                return False

            if saved_backend == TfidfEmbeddingBackend.backend_name:
                if not self._tfidf_path().exists():
                    return False
                vectorizer = joblib.load(self._tfidf_path())
                tfidf_backend = TfidfEmbeddingBackend(vectorizer=vectorizer)
                backend = ResiliencyEmbeddingBackend(primary=None, fallback=tfidf_backend)
                fb_idx, fb_backend = index, tfidf_backend
            else:
                backend = ResiliencyEmbeddingBackend(
                    primary=GeminiEmbeddingBackend(
                        api_key=api_key,
                        model=meta.get("model") or settings.GEMINI_EMBEDDING_MODEL,
                        output_dim=index.d,
                    ),
                    fallback=TfidfEmbeddingBackend(),
                )
                backend.active_backend_name = saved_backend
                fb_idx, fb_backend = self._build_in_memory_tfidf_index(chunks)

            self._index = index
            self._chunks = chunks
            self._backend = backend
            self._tfidf_fallback_index = fb_idx
            self._tfidf_fallback_backend = fb_backend
            self._knowledge_hash = current_hash
            return True
        except Exception as exc:
            logger.warning("Failed to load persisted FAISS index cleanly, rebuilding: %s", exc)
            return False

    def rebuild(self, force: bool = True, prefer_tfidf: bool = False) -> Dict[str, Any]:
        """Membangun ulang indeks FAISS dari dokumen knowledge + katalog aktif secara atomik."""
        with self._lock:
            chunks = load_knowledge_chunks(self._knowledge_dir)
            current_hash = compute_knowledge_hash(chunks)
            if not force and self._index is not None and self._knowledge_hash == current_hash:
                return self.get_status()
            if not force and self._load_persisted_if_fresh(current_hash):
                return self.get_status()

            backend = (
                ResiliencyEmbeddingBackend(primary=None, fallback=TfidfEmbeddingBackend())
                if prefer_tfidf
                else create_embedding_backend()
            )
            doc_texts = [c.content for c in chunks]
            vectors = backend.fit_embed_documents(doc_texts)
            dim = int(vectors.shape[1])

            index = faiss.IndexFlatIP(dim)
            index.add(vectors)

            self.index_dir.mkdir(parents=True, exist_ok=True)
            tmp_idx = self._index_path().with_suffix(".faiss.tmp")
            faiss.write_index(index, str(tmp_idx))
            os.replace(tmp_idx, self._index_path())

            _atomic_write_text(
                self._chunks_path(),
                json.dumps([asdict(c) for c in chunks], ensure_ascii=False, indent=2),
            )
            meta = {
                "vector_db": "faiss",
                "backend": backend.active_backend_name,
                "model": (
                    settings.GEMINI_EMBEDDING_MODEL
                    if backend.active_backend_name == GeminiEmbeddingBackend.backend_name
                    else "tfidf_word_char"
                ),
                "dim": dim,
                "chunk_count": len(chunks),
                "knowledge_hash": current_hash,
            }
            _atomic_write_text(
                self._meta_path(),
                json.dumps(meta, ensure_ascii=False, indent=2),
            )

            if backend.active_backend_name == TfidfEmbeddingBackend.backend_name:
                tmp_vec = self._tfidf_path().with_suffix(".joblib.tmp")
                joblib.dump(backend.fallback.vectorizer, tmp_vec)
                os.replace(tmp_vec, self._tfidf_path())
                fb_idx, fb_backend = index, backend.fallback
            else:
                self._tfidf_path().unlink(missing_ok=True)
                fb_idx, fb_backend = self._build_in_memory_tfidf_index(chunks)

            self._index = index
            self._chunks = chunks
            self._backend = backend
            self._tfidf_fallback_index = fb_idx
            self._tfidf_fallback_backend = fb_backend
            self._knowledge_hash = current_hash
            return self.get_status()

    def ensure_index(self) -> Dict[str, Any]:
        """Memastikan indeks FAISS siap & sinkron dengan katalog terbaru."""
        with self._lock:
            chunks = load_knowledge_chunks(self._knowledge_dir)
            current_hash = compute_knowledge_hash(chunks)
            if self._index is not None and self._knowledge_hash == current_hash:
                return self.get_status()
            if self._load_persisted_if_fresh(current_hash):
                return self.get_status()
            return self.rebuild(force=True)

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "vector_db": "faiss",
                "ready": self._index is not None and len(self._chunks) > 0,
                "embedding_backend": (
                    self._backend.active_backend_name if self._backend is not None else "uninitialized"
                ),
                "chunk_count": len(self._chunks),
                "dim": int(self._index.d) if self._index is not None else 0,
                "knowledge_hash": self._knowledge_hash or "",
            }

    def search(
        self,
        query: str,
        top_k: Optional[int] = None,
        intent: Optional[str] = None,
    ) -> List[RagSearchHit]:
        """Mencari Top-K chunk pengetahuan paling relevan menggunakan FAISS IndexFlatIP."""
        cleaned = (query or "").strip()
        if not cleaned:
            return []

        with self._lock:
            self.ensure_index()
            if self._index is None or not self._chunks or self._backend is None:
                return []
            index = self._index
            chunks = list(self._chunks)
            backend = self._backend
            fb_index = self._tfidf_fallback_index
            fb_backend = self._tfidf_fallback_backend

        active_index = index
        active_backend_name = backend.active_backend_name
        try:
            q_vec = backend.embed_query(cleaned)
        except Exception as exc:
            logger.warning("Gemini embedding query failed transiently, using in-memory TF-IDF fallback: %s", exc)
            if fb_index is None or fb_backend is None:
                return []
            active_index = fb_index
            active_backend_name = fb_backend.backend_name
            q_vec = fb_backend.embed_query(cleaned)

        k = max(1, min(int(top_k or settings.RAG_TOP_K), len(chunks)))
        candidate_k = min(len(chunks), max(k * 4, 12))
        scores, indices = active_index.search(q_vec, candidate_k)

        ranked: List[RagSearchHit] = []
        for raw_score, idx in zip(scores[0], indices[0]):
            if idx < 0 or idx >= len(chunks):
                continue
            chunk = chunks[int(idx)]
            score = float(raw_score)
            intent_match = bool(intent and intent in chunk.intents)
            adjusted = score + (0.12 if intent_match else 0.0)
            if intent and not intent_match and score < 0.25:
                continue
            ranked.append(_to_search_hit(chunk, adjusted, active_backend_name))

        if not ranked:
            for raw_score, idx in zip(scores[0], indices[0]):
                if 0 <= idx < len(chunks):
                    ranked.append(_to_search_hit(chunks[int(idx)], float(raw_score), active_backend_name))

        ranked.sort(key=lambda hit: hit.score, reverse=True)
        return ranked[:k]


def get_rag_store() -> FaissRagStore:
    """Mengembalikan singleton FaissRagStore."""
    global _RAG_STORE
    with _STORE_LOCK:
        if _RAG_STORE is None:
            _RAG_STORE = FaissRagStore()
        return _RAG_STORE


def rebuild_rag_index(force: bool = True) -> Dict[str, Any]:
    """Memicu pembangunan ulang indeks RAG FAISS secara thread-safe."""
    return get_rag_store().rebuild(force=force)


def reset_rag_store() -> None:
    """Mereset singleton RAG store (digunakan pada unit test terisolasi)."""
    global _RAG_STORE
    with _STORE_LOCK:
        _RAG_STORE = None
