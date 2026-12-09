"""Unit & Integration tests untuk sistem RAG (FAISS + Embedding + Grounded Generator)."""

from __future__ import annotations

import sys
from pathlib import Path

import faiss
import numpy as np
import pytest
from fastapi.testclient import TestClient

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.core.catalog import set_synced_catalog
from app.core.config import settings
from app.main import app


@pytest.fixture(autouse=True)
def isolated_rag_env(monkeypatch, tmp_path):
    """Mengisolasi direktori indeks RAG dan menonaktifkan panggilan eksternal saat unit test."""
    rag_dir = tmp_path / "rag_index"
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.setattr(settings, "ML_API_KEY", None)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", False)
    monkeypatch.setattr(settings, "API_KEY", "changeme")
    monkeypatch.setattr(settings, "RAG_INDEX_DIR", str(rag_dir))
    set_synced_catalog(None)
    from app.rag.vector_store import reset_rag_store

    reset_rag_store()
    yield rag_dir
    set_synced_catalog(None)
    reset_rag_store()


client = TestClient(app)


def test_knowledge_loader_reads_docs_and_reflects_synced_catalog():
    from app.rag.knowledge_loader import load_knowledge_chunks

    chunks = load_knowledge_chunks()
    assert len(chunks) >= 5
    sources = {c.source for c in chunks}
    assert {
        "menu_catalog.md",
        "faq_kustomisasi.md",
        "operational_hours.md",
        "order_guide.md",
        "escalation_policy.md",
    }.issubset(sources)
    assert all(c.chunk_id and c.title and c.content.strip() for c in chunks)

    set_synced_catalog(
        [
            {
                "id": 99,
                "code": "MA",
                "name": "Mie Ayam Spesial Uji",
                "category": "Makanan",
                "price": 23000,
                "aliases": ["ma"],
            }
        ]
    )
    updated_chunks = load_knowledge_chunks()
    menu_text = "\n".join(c.content for c in updated_chunks if c.source == "menu_catalog.md")
    assert "Mie Ayam Spesial Uji" in menu_text
    assert "23.000" in menu_text


def test_embedder_fallback_and_gemini_mock(monkeypatch):
    from app.rag.embedder import (
        GeminiEmbeddingBackend,
        TfidfEmbeddingBackend,
        create_embedding_backend,
    )

    tfidf = TfidfEmbeddingBackend()
    vecs = tfidf.fit_embed_documents(["kuah dipisah tanpa sawi", "pesanan lewat gofood dan qris"])
    assert vecs.dtype == np.float32
    assert vecs.shape[0] == 2
    norms = np.linalg.norm(vecs, axis=1)
    assert np.allclose(norms, 1.0, atol=1e-4)

    q_vec = tfidf.embed_query("kuah dipisah")
    assert q_vec.dtype == np.float32
    assert q_vec.shape == (1, vecs.shape[1])

    # Ketika API key tidak tersedia -> otomatis pakai fallback tfidf
    backend = create_embedding_backend(api_key=None)
    assert backend.backend_name == "tfidf_local"

    # Mock GeminiEmbeddingBackend agar tidak memanggil jaringan nyata
    class FakeEmbeddingItem:
        def __init__(self, values):
            self.values = values

    class FakeEmbedResponse:
        def __init__(self, n: int):
            self.embeddings = [FakeEmbeddingItem([3.0, 4.0, 0.0, 0.0]) for _ in range(n)]

    class FakeModels:
        def embed_content(self, model, contents, config=None):
            assert model == "gemini-embedding-001"
            items = [contents] if isinstance(contents, str) else contents
            return FakeEmbedResponse(len(items))

    class FakeClient:
        models = FakeModels()

    gem = GeminiEmbeddingBackend(api_key="dummy-key", model="gemini-embedding-001", output_dim=4, client=FakeClient())
    gem_vecs = gem.fit_embed_documents(["tes satu", "tes dua"])
    assert gem_vecs.shape == (2, 4)
    assert np.allclose(np.linalg.norm(gem_vecs, axis=1), 1.0, atol=1e-5)

    # Jika Gemini gagal saat embed -> create_or_run fallback ke tfidf_local
    class FailingModels:
        def embed_content(self, **kwargs):
            raise RuntimeError("429 RESOURCE_EXHAUSTED")

    class FailingClient:
        models = FailingModels()

    failing_gem = GeminiEmbeddingBackend(api_key="dummy-key", client=FailingClient())
    from app.rag.embedder import ResiliencyEmbeddingBackend

    resilient = ResiliencyEmbeddingBackend(primary=failing_gem, fallback=TfidfEmbeddingBackend())
    out = resilient.fit_embed_documents(["kuah pisah", "jam buka warung"])
    assert resilient.active_backend_name == "tfidf_local"
    assert out.shape[0] == 2


def test_faiss_store_persists_retrieves_and_rebuilds_on_catalog_sync(isolated_rag_env):
    from app.rag.vector_store import FaissRagStore

    store = FaissRagStore(index_dir=isolated_rag_env)
    info = store.ensure_index()
    assert info["vector_db"] == "faiss"
    assert info["chunk_count"] >= 5
    assert isinstance(store._index, faiss.IndexFlatIP)
    assert (isolated_rag_env / "index.faiss").exists()
    assert (isolated_rag_env / "chunks.json").exists()

    store_reloaded = FaissRagStore(index_dir=isolated_rag_env)
    hits_kuah = store_reloaded.search("bisa minta kuah dipisah dan tanpa sawi?", top_k=3)
    assert len(hits_kuah) > 0
    assert any(h.source == "faq_kustomisasi.md" for h in hits_kuah)

    hits_halal = store_reloaded.search("apakah mie ayamnya 100 persen halal tanpa minyak babi?", top_k=3)
    assert any(h.source == "faq_kustomisasi.md" for h in hits_halal)

    hits_order = store_reloaded.search("bisa pesan antar lewat gofood dan bayar qris?", top_k=3)
    assert any(h.source == "order_guide.md" for h in hits_order)

    hits_hours = store_reloaded.search("alamat lengkap dan lokasi dine in di mana?", top_k=3)
    assert any(h.source == "operational_hours.md" for h in hits_hours)

    set_synced_catalog(
        [{"id": 50, "code": "MA", "name": "Mie Ayam Test Sync", "category": "Makanan", "price": 27000, "aliases": ["ma"]}]
    )
    hits_menu = store_reloaded.search("berapa harga Mie Ayam Test Sync?", top_k=3)
    assert any("27.000" in h.content for h in hits_menu)


def test_transient_gemini_query_error_keeps_persisted_index(isolated_rag_env, monkeypatch):
    import json
    from app.rag.embedder import GeminiEmbeddingBackend, ResiliencyEmbeddingBackend, TfidfEmbeddingBackend
    from app.rag.vector_store import FaissRagStore

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "dummy-key")
    monkeypatch.setattr(GeminiEmbeddingBackend, "fit_embed_documents", lambda self, texts: np.full((len(texts), 4), 0.5, dtype=np.float32))
    monkeypatch.setattr(GeminiEmbeddingBackend, "embed_query", lambda self, query: (_ for _ in ()).throw(RuntimeError("429 transient")))

    store = FaissRagStore(index_dir=isolated_rag_env)
    info = store.rebuild(force=True)
    assert info["embedding_backend"] == "gemini_embedding_001"
    assert not (isolated_rag_env / "tfidf_vectorizer.joblib").exists()

    hits = store.search("kuah dipisah tanpa sawi", top_k=2, intent="tanya_produk")
    assert len(hits) > 0
    assert hits[0].backend == "tfidf_local"

    persisted_meta = json.loads((isolated_rag_env / "backend_meta.json").read_text(encoding="utf-8"))
    assert persisted_meta["backend"] == "gemini_embedding_001"


def test_rag_endpoints_and_grounded_chat_pipeline():
    health_res = client.get("/health")
    assert health_res.status_code == 200
    health = health_res.json()
    assert health["models"]["rag_ready"] is True
    assert health["rag"]["vector_db"] == "faiss"
    assert health["rag"]["chunk_count"] >= 5

    ret_res = client.post(
        "/api/v1/ai/rag/retrieve",
        json={"query": "apakah mie ayamnya halal dan bisa kuah dipisah?", "top_k": 3},
    )
    assert ret_res.status_code == 200
    ret = ret_res.json()
    assert ret["status"] == "success"
    assert ret["vector_db"] == "faiss"
    assert ret["embedding_backend"] == "tfidf_local"
    assert len(ret["hits"]) > 0
    assert all("source" in h and "score" in h and "content" in h for h in ret["hits"])

    reb_res = client.post("/api/v1/ai/rag/rebuild", json={"force": True})
    assert reb_res.status_code == 200
    assert reb_res.json()["chunk_count"] >= 5

    chat_custom = client.post(
        "/api/v1/ai/chat",
        json={"message": "bisa minta kuah dipisah dan tanpa sawi tidak?"},
    )
    assert chat_custom.status_code == 200
    body_custom = chat_custom.json()
    assert body_custom["predicted_intent"] == "tanya_produk"
    assert body_custom["escalate_to_owner"] is False
    assert "faq_kustomisasi.md" in body_custom["sources"]
    assert "kuah" in body_custom["reply"].lower()
    assert len(body_custom["retrieved_chunks"]) > 0

    chat_skip_gen = client.post(
        "/api/v1/ai/chat",
        json={"message": "bisa minta kuah dipisah dan tanpa sawi tidak?", "skip_generation": True},
    )
    assert chat_skip_gen.status_code == 200
    body_skip = chat_skip_gen.json()
    assert body_skip["generation_source"] == "skipped"
    assert body_skip["reply"] == ""
    assert len(body_skip["retrieved_chunks"]) > 0
    assert "faq_kustomisasi.md" in body_skip["sources"]

    chat_order = client.post(
        "/api/v1/ai/chat",
        json={"message": "kalau mau pesan katering 30 porsi untuk acara kantor bagaimana caranya?"},
    )
    assert chat_order.status_code == 200
    body_order = chat_order.json()
    assert body_order["predicted_intent"] == "pemesanan"
    assert "order_guide.md" in body_order["sources"]
    assert "h-1" in body_order["reply"].lower() or "whatsapp" in body_order["reply"].lower()

    chat_keluhan = client.post(
        "/api/v1/ai/chat",
        json={"message": "mie nya terlalu asin dan pangsitnya dingin banget kecewa"},
    )
    assert chat_keluhan.status_code == 200
    assert chat_keluhan.json()["predicted_intent"] == "keluhan"
    assert chat_keluhan.json()["escalate_to_owner"] is True
