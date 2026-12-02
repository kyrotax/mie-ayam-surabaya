import os
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
API_KEY = os.getenv("ML_CHATBOT_API_KEY", "dev-chatbot-key")


def test_health_check() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_predict_intent_missing_api_key() -> None:
    response = client.post("/chat/intent", json={"message": "mak brp?"})
    assert response.status_code == 401


def test_predict_intent_invalid_api_key() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": "wrong-key"},
        json={"message": "mak brp?"},
    )
    assert response.status_code == 401


def test_predict_intent_empty_message_validation() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": ""},
    )
    assert response.status_code == 422


def test_predict_intent_punctuation_only() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": "???"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "oot"
    assert data["normalized_text"] == ""
    assert 0.0 <= data["confidence"] <= 1.0


def test_predict_intent_tanya_produk() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": "mak brp?"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "tanya_produk"
    assert data["normalized_text"] == "mie ayam komplit berapa"
    assert 0.0 <= data["confidence"] <= 1.0


def test_predict_intent_operasional() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": "skrg bukak ga rek?"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "operasional"
    assert data["normalized_text"] == "sekarang buka tidak teman"
    assert 0.0 <= data["confidence"] <= 1.0


def test_predict_intent_keluhan() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": "suwe pol pesenanku belum datang"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "keluhan"
    assert data["normalized_text"] == "lama banget pesenanku belum datang"
    assert 0.0 <= data["confidence"] <= 1.0


def test_predict_intent_oot() -> None:
    response = client.post(
        "/chat/intent",
        headers={"x-api-key": API_KEY},
        json={"message": "siapa juara piala dunia"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["intent"] == "oot"
    assert 0.0 <= data["confidence"] <= 1.0


def test_predict_intent_auditor_hard_negatives() -> None:
    cases = [
        ("bisa minta kuah dipisah tidak", "tanya_produk"),
        ("kalau pesan mie ayam tanpa sayur bisa", "tanya_produk"),
        ("kalau beli 10 porsi ada potongan harga", "tanya_produk"),
        ("kakak mau tanya sambal mie ayamnya pedas banget tidak admin terima kasih", "tanya_produk"),
        ("mau pesan mie ayam komplit 2 porsi dibungkus ya kak", "pemesanan"),
        ("malam kakak", "oot"),
        ("ramalan cuaca surabaya besok cerah atau hujan", "oot"),
        ("cuaca surabaya hari ini hujan tidak", "oot"),
    ]
    for message, expected_intent in cases:
        response = client.post(
            "/chat/intent",
            headers={"x-api-key": API_KEY},
            json={"message": message},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["intent"] == expected_intent, f"Failed for '{message}': got {data['intent']}"

