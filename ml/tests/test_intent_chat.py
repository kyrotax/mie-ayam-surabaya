"""Unit & Integration tests untuk normalizer Suroboyoan, IntentClassifierService 5 kelas, dan /api/v1/ai/chat."""

import sys
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.classifier.intent_service import CANONICAL_INTENTS, get_intent_classifier
from app.classifier.normalize import normalize_text
from app.core.config import settings
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_auth_settings(monkeypatch, tmp_path):
    """Memastikan setiap test dimulai dengan kondisi auth & RAG offline yang bersih."""
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "ML_API_KEY", None)
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", False)
    monkeypatch.setattr(settings, "API_KEY", "changeme")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(settings, "RAG_INDEX_DIR", str(tmp_path / "rag_index"))
    from app.rag.vector_store import reset_rag_store

    reset_rag_store()
    yield
    reset_rag_store()


# ---------------------------------------------------------------------------
# 1. Unit Tests: Normalizer Dialek Suroboyoan & Singkatan Chat
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw_text", "expected"),
    [
        ("mak brp?", "mie ayam komplit berapa"),
        ("skrg bukak ga rek?", "sekarang buka tidak teman"),
        ("suwe pol pesenanku belum datang", "lama banget pesenanku belum datang"),
        ("piro regane ma saiki?", "berapa harga mie ayam sekarang"),
        ("warung prei opo bukak besok?", "warung libur apa buka besok"),
        ("bukaaak gak???", "buka tidak"),
        ("https://example.com cek", "cek"),
        ("piye regane mp cak?", "bagaimana harga mie ayam pangsit mas"),
        ("assalamu alaikum go food onok ta?", "assalamualaikum gofood ada kah"),
        ("dodolan opo wae cak?", "jual apa saja mas"),
        ("regone piroan saiki?", "harga berapa sekarang"),
        ("orderanku nangdi? kuahe mambu kecut", "pesananku dimana kuahnya bau asam"),
        ("porsine gede gak?", "porsine besar tidak"),
        ("???", ""),
        ("", ""),
    ],
)
def test_normalize_text_suroboyoan_and_slang(raw_text: str, expected: str) -> None:
    assert normalize_text(raw_text) == expected


# ---------------------------------------------------------------------------
# 2. Unit Tests: IntentClassifierService (5 Kelas Kanonik)
# ---------------------------------------------------------------------------


def test_intent_classifier_loads_5_canonical_classes() -> None:
    clf = get_intent_classifier()
    assert set(clf.labels) == set(CANONICAL_INTENTS)


@pytest.mark.parametrize(
    ("message", "expected_intent"),
    [
        ("mak brp harganya?", "tanya_produk"),
        ("es teh manis onok ta cak?", "tanya_produk"),
        ("pesen mak loro ambek es teh loro cak", "pemesanan"),
        ("bisa order lewat gofood atau grabfood gak min?", "pemesanan"),
        ("skrg bukak ga rek?", "operasional"),
        ("lokasi warung nang ndi ya?", "operasional"),
        ("suwe pol pesenanku belum datang", "keluhan"),
        ("kuahnya tumpah semua dan mie nya dingin", "keluhan"),
        ("siapa juara piala dunia kemarin", "oot"),
        ("tolong buatkan kode python untuk sorting", "oot"),
        # Hard negatives: OOT sapaan polos & cuaca/kota/waktu
        ("malam kakak", "oot"),
        ("pagi min", "oot"),
        ("cuaca surabaya hari ini hujan tidak", "oot"),
        ("ramalan cuaca surabaya besok cerah atau hujan", "oot"),
        # Hard negatives: tanya_produk netral dengan kata sensitif & promo jumlah beli
        ("bisa minta kuah dipisah tidak", "tanya_produk"),
        ("kakak mau tanya sambal mie ayamnya pedas banget tidak", "tanya_produk"),
        ("kalau beli 10 porsi ada potongan harga", "tanya_produk"),
        ("pesan tanpa sayur bisa gak", "tanya_produk"),
        # Hard negatives: dialek Suroboyoan & typo singkat
        ("rego mp piro cak", "tanya_produk"),
        ("saiki warung bukak ta rek", "operasional"),
        ("suwe pol pesenanku durung teko", "keluhan"),
        # Regression: pertanyaan pembuka umum pengunjung baru (tanya_produk) tanpa kata mie/menu
        ("jualan apa ya ini?", "tanya_produk"),
        ("ini warung apa ya kak?", "tanya_produk"),
        ("ini toko apa?", "tanya_produk"),
        ("disini jualan apa aja?", "tanya_produk"),
        ("disini sedia apa saja?", "tanya_produk"),
        ("dodolan opo wae cak?", "tanya_produk"),
        ("yang paling laris disini apa?", "tanya_produk"),
        ("ada minuman apa aja?", "tanya_produk"),
        ("halal gak?", "tanya_produk"),
        ("bisa request pedas atau tanpa sawi?", "tanya_produk"),
        # Hard negatives: OOT boundary walau mengandung kata jualan/mie/menu
        ("resep mie ayam enak buat jualan", "oot"),
        ("modal buka usaha mie ayam berapa?", "oot"),
        ("buatkan caption promosi jualan makanan", "oot"),
        ("beli kaus kaki di mana?", "oot"),
    ],
)
def test_intent_classifier_predicts_all_5_classes_including_suroboyoan(
    message: str, expected_intent: str
) -> None:
    clf = get_intent_classifier()
    res = clf.predict(message)
    assert res["intent"] == expected_intent
    assert 0.0 <= res["confidence"] <= 1.0
    assert res["normalized_text"] == normalize_text(message)
    assert set(res["all_scores"].keys()) == set(CANONICAL_INTENTS)


# ---------------------------------------------------------------------------
# 3. Integration Tests: Endpoint POST /api/v1/ai/chat
# ---------------------------------------------------------------------------


def test_ai_chat_auth_and_validation(monkeypatch) -> None:
    monkeypatch.setenv("ML_API_KEY", "test-secret-key")

    assert client.post("/api/v1/ai/chat", json={"message": "mak brp?"}).status_code == 401
    assert (
        client.post(
            "/api/v1/ai/chat",
            headers={"X-API-Key": "wrong-key"},
            json={"message": "mak brp?"},
        ).status_code
        == 401
    )

    assert (
        client.post(
            "/api/v1/ai/chat",
            headers={"X-API-Key": "test-secret-key"},
            json={"message": ""},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/ai/chat",
            headers={"X-API-Key": "test-secret-key"},
            json={"message": "   "},
        ).status_code
        == 400
    )


def test_ai_chat_punctuation_only_falls_back_to_oot() -> None:
    res = client.post("/api/v1/ai/chat", json={"message": "???"})
    assert res.status_code == 200
    data = res.json()
    assert data["predicted_intent"] == "oot"
    assert data["normalized_text"] == ""
    assert data["escalate_to_owner"] is False
    assert 0.0 <= data["confidence"] <= 1.0


def test_ai_chat_all_5_intents_end_to_end() -> None:
    cases = [
        ("mak brp?", "tanya_produk", "mie ayam komplit berapa", False),
        ("mau pesan mie ayam bakso 2 porsi bungkus ya", "pemesanan", "mau pesan mie ayam bakso 2 porsi bungkus ya", False),
        ("skrg bukak ga rek?", "operasional", "sekarang buka tidak teman", False),
        ("suwe pol pesenanku belum datang", "keluhan", "lama banget pesenanku belum datang", True),
        ("siapa presiden indonesia sekarang", "oot", "siapa presiden indonesia sekarang", False),
    ]

    for message, expected_intent, expected_norm, expected_escalate in cases:
        res = client.post("/api/v1/ai/chat", json={"message": message})
        assert res.status_code == 200
        data = res.json()
        assert data["status"] == "success"
        assert data["predicted_intent"] == expected_intent
        assert data["normalized_text"] == expected_norm
        assert data["escalate_to_owner"] is expected_escalate
        assert 0.0 <= data["confidence"] <= 1.0
        assert isinstance(data["reply"], str) and len(data["reply"]) > 0
        assert isinstance(data["sources"], list) and len(data["sources"]) > 0


def test_ai_chat_hard_negatives_and_guardrail_routing() -> None:
    cases = [
        ("malam kakak", "oot", False, {"greeting_template.md"}),
        ("cuaca surabaya hari ini hujan tidak", "oot", False, {"guardrail_policy.md"}),
        ("ramalan cuaca surabaya besok cerah atau hujan", "oot", False, {"guardrail_policy.md"}),
        ("bisa minta kuah dipisah tidak", "tanya_produk", False, {"faq_kustomisasi.md", "menu_catalog.md"}),
        ("kakak mau tanya sambal mie ayamnya pedas banget tidak", "tanya_produk", False, {"faq_kustomisasi.md", "menu_catalog.md"}),
        ("kalau beli 10 porsi ada potongan harga", "tanya_produk", False, {"faq_kustomisasi.md", "menu_catalog.md"}),
        ("jualan apa ya ini?", "tanya_produk", False, {"menu_catalog.md", "faq_kustomisasi.md"}),
        ("dodolan opo wae cak?", "tanya_produk", False, {"menu_catalog.md", "faq_kustomisasi.md"}),
        ("resep mie ayam enak buat jualan", "oot", False, {"guardrail_policy.md"}),
        ("modal buka usaha mie ayam berapa?", "oot", False, {"guardrail_policy.md"}),
        ("buatkan caption promosi jualan makanan", "oot", False, {"guardrail_policy.md"}),
    ]

    for message, expected_intent, expected_escalate, expected_sources in cases:
        res = client.post("/api/v1/ai/chat", json={"message": message})
        assert res.status_code == 200
        data = res.json()
        assert data["predicted_intent"] == expected_intent
        assert data["escalate_to_owner"] is expected_escalate
        assert any(src in expected_sources for src in data["sources"])

    # Pastikan kata "jamur" tidak memicu substring match "jam" -> operational_hours.md
    jamur_res = client.post("/api/v1/ai/chat", json={"message": "topping jamur tiram masih tersedia?"})
    assert jamur_res.status_code == 200
    jamur_data = jamur_res.json()
    assert jamur_data["predicted_intent"] == "tanya_produk"
    assert "operational_hours.md" not in jamur_data["sources"]
