"""Unit & Integration tests untuk layanan FastAPI ML/AI Mie Ayam Surabaya (100% lokal)."""

import io
import json
import sqlite3
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

# Pastikan folder ml/ berada di sys.path agar import 'app.*' berjalan dari root maupun ml/
ML_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = ML_DIR.parent
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.core.catalog import set_synced_catalog
from app.core.config import settings
from app.main import app
from app.pipeline.preprocess import segment_left_column_rows

UPLOADED_SAMPLE_PATH = Path(
    r"C:\Users\pc\.gemini\antigravity-cli\brain\39f0f887-7632-40de-9429-cbd4208e022b\.user_uploaded\uploaded_media_1795590391287.jpg"
)
UNKNOWN_03_PATH = Path(
    r"D:\mie-ayam-surabaya\data-science\dataset\raw\DATASET_TULIS\unknown_raw\unknown_03.jpeg"
)


@pytest.fixture(autouse=True)
def reset_settings_and_env(monkeypatch, tmp_path):
    """Memastikan setiap test dimulai dengan konfigurasi bersih dan katalog default."""
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("PRISMA_DATABASE_PATH", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "ML_API_KEY", None)
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", False)
    monkeypatch.setattr(settings, "API_KEY", "changeme")
    monkeypatch.setattr(settings, "AIR_MINERAL_PRICE", 5000)
    monkeypatch.setattr(settings, "SYNC_CATALOG_FROM_PRISMA", False)
    monkeypatch.setattr(settings, "ENABLE_GEMINI_FALLBACK", False)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(settings, "RAG_INDEX_DIR", str(tmp_path / "rag_index"))
    set_synced_catalog(None)
    from app.rag.vector_store import reset_rag_store

    reset_rag_store()
    yield
    set_synced_catalog(None)
    reset_rag_store()


client = TestClient(app)


def _encode_png(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def _make_blank_image_bytes(w: int = 320, h: int = 240) -> bytes:
    img = np.full((h, w, 3), 255, dtype=np.uint8)
    return _encode_png(img)


def _make_sample_note_with_right_prices() -> bytes:
    """
    Membuat gambar nota sintetis bergaya:
    Baris 1: '1 MA'   |  '}'  | '45'
    Baris 2: '1 MP'   |  '}'
    Baris 3: '1 MB'   |       | '25'
    """
    img = np.full((260, 420, 3), 255, dtype=np.uint8)
    font = cv2.FONT_HERSHEY_SIMPLEX

    for y_line in (70, 130, 190):
        cv2.line(img, (10, y_line), (410, y_line), (210, 210, 230), 1)

    cv2.putText(img, "1 MA", (25, 55), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "1 MP", (25, 115), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "1 MB", (25, 175), font, 1.0, (20, 20, 20), 2)

    pts = np.array([[220, 30], [235, 50], [235, 70], [248, 78], [235, 86], [235, 108], [220, 125]], np.int32)
    cv2.polylines(img, [pts], False, (20, 20, 20), 2)

    cv2.putText(img, "45", (285, 88), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "25", (285, 175), font, 1.0, (20, 20, 20), 2)

    return _encode_png(img)


# ---------------------------------------------------------------------------
# 1. Health & Auth (ML_API_KEY / X-API-Key)
# ---------------------------------------------------------------------------

def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "healthy"
    assert body["ocr_engine"] == "custom_ocr_local"
    assert body["catalog_count"] == 8
    assert body["models"]["ocr_ready"] is True
    assert body["models"]["intent_ready"] is True


def test_api_key_enforcement(monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", True)
    monkeypatch.setattr(settings, "API_KEY", "rahasia-capstone")

    assert client.get("/health").status_code == 200

    assert client.post("/match", json={"items": ["1 MA"]}).status_code == 401
    assert client.post("/match", headers={"x-api-key": "salah"}, json={"items": ["1 MA"]}).status_code == 401
    assert client.post("/match", headers={"x-api-key": "rahasia-capstone"}, json={"items": ["1 MA"]}).status_code == 200


def test_ml_api_key_env_protects_all_ai_endpoints(monkeypatch):
    """Ketika ML_API_KEY dikonfigurasi di environment, semua endpoint AI/ML wajib validasi X-API-Key."""
    monkeypatch.setenv("ML_API_KEY", "kunci-rahasia-produksi")
    note_bytes = _make_sample_note_with_right_prices()

    assert client.get("/health").status_code == 200
    assert client.get("/health").json()["api_key_enforced"] is True

    # Tanpa header -> 401
    assert client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    ).status_code == 401
    assert client.post("/api/v1/ai/chat", json={"message": "halo"}).status_code == 401
    assert client.post("/api/v1/ai/catalog/sync", json={"items": []}).status_code == 401
    assert client.post(
        "/extract",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    ).status_code == 401

    # Header salah -> 401
    assert client.post(
        "/api/v1/ai/ocr-recap",
        headers={"X-API-Key": "bukan-kunci"},
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    ).status_code == 401

    # Header X-API-Key valid -> 200
    ok_res = client.post(
        "/api/v1/ai/ocr-recap",
        headers={"X-API-Key": "kunci-rahasia-produksi"},
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["engine_used"] == "custom_ocr_local"


# ---------------------------------------------------------------------------
# 2. Matching 8 Menu Resmi, Alias, Penghapusan BKS/PGR, & Sync Katalog Web/Prisma
# ---------------------------------------------------------------------------

def test_match_all_8_official_menus_and_aliases():
    payload = {
        "items": [
            "1 MA",
            "1 MP",
            "1 MAP",
            "1 MB",
            "1 MAB",
            "1 MK",
            "1 MAK",
            "2 es teh",
            "1 teh hangat",
            "1 es teler",
            "2 air mineral",
        ]
    }
    res = client.post("/match", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["unmatched_count"] == 0
    codes = [item["menu_code"] for item in data["matched"]]
    assert codes == ["MA", "MP", "MP", "MB", "MB", "MK", "MK", "es teh", "teh hangat", "es teler", "air mineral"]

    prices = [item["harga_satuan"] for item in data["matched"]]
    assert prices == [20000, 25000, 25000, 25000, 25000, 30000, 30000, 5000, 5000, 20000, 5000]
    assert data["grand_total"] == 225000


def test_match_ignores_right_column_braces_and_prices():
    payload = {"items": ["1 MA } 45", "1 MB 25", "2 es teh 10000"]}
    res = client.post("/match", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["unmatched_count"] == 0
    assert [(i["menu_code"], i["qty"], i["subtotal"]) for i in data["matched"]] == [
        ("MA", 1, 20000),
        ("MB", 1, 25000),
        ("es teh", 2, 10000),
    ]
    assert data["grand_total"] == 55000


def test_match_rejects_removed_bks_and_pgr():
    res = client.post("/match", json={"items": ["2 BKS", "1 PGR", "1 pangsit goreng"]})
    assert res.status_code == 200
    data = res.json()

    assert data["unmatched_count"] == 3
    assert data["grand_total"] == 0
    assert all(item["matched"] is False for item in data["matched"])


def test_match_air_mineral_price_is_configurable(monkeypatch):
    monkeypatch.setattr(settings, "AIR_MINERAL_PRICE", 6000)
    res = client.post("/match", json={"items": ["2 air mineral"]})
    assert res.status_code == 200
    item = res.json()["matched"][0]
    assert item["menu_code"] == "air mineral"
    assert item["harga_satuan"] == 6000
    assert item["subtotal"] == 12000


def test_catalog_sync_from_web_payload_and_prisma_sqlite(tmp_path):
    """Katalog menu & harga dari Web payload maupun SQLite Prisma tersinkron ke matcher & ocr-recap."""
    # 1. Sync via /api/v1/ai/catalog/sync payload
    web_catalog = [
        {"id": 101, "name": "Mie Ayam Original", "category": "Mie Ayam", "price": 22000, "aliases": ["ma", "mie ori"]},
        {"id": 102, "name": "Es Teh Manis", "category": "Minuman", "price": 6000, "aliases": ["es teh"]},
    ]
    sync_res = client.post("/api/v1/ai/catalog/sync", json={"items": web_catalog})
    assert sync_res.status_code == 200
    assert sync_res.json()["catalog_count"] == 2

    match_res = client.post("/match", json={"items": ["2 MA", "1 es teh"]})
    assert match_res.status_code == 200
    matched = match_res.json()["matched"]
    assert [(m["menu_item_id"], m["nama_menu"], m["harga_satuan"], m["subtotal"]) for m in matched] == [
        (101, "Mie Ayam Original", 22000, 44000),
        (102, "Es Teh Manis", 6000, 6000),
    ]
    assert match_res.json()["grand_total"] == 50000

    # 2. Sync dari SQLite Prisma buatan sementara
    db_file = tmp_path / "test_prisma.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE TABLE MenuCategory (id INTEGER PRIMARY KEY, name TEXT)")
    conn.execute(
        'CREATE TABLE MenuItem (id INTEGER PRIMARY KEY, categoryId INTEGER, name TEXT, price INTEGER, isAvailable INTEGER, "order" INTEGER)'
    )
    conn.execute("INSERT INTO MenuCategory VALUES (1, 'Makanan'), (2, 'Minuman')")
    conn.execute("INSERT INTO MenuItem VALUES (55, 1, 'Mie Ayam', 21000, 1, 1)")
    conn.execute("INSERT INTO MenuItem VALUES (56, 2, 'Es Teler', 15000, 1, 2)")
    conn.commit()
    conn.close()

    prisma_res = client.post(
        "/api/v1/ai/catalog/sync",
        json={"from_prisma": True, "prisma_db_path": str(db_file)},
    )
    assert prisma_res.status_code == 200
    assert prisma_res.json()["source"] == "prisma_sqlite"
    assert prisma_res.json()["catalog_count"] == 2

    match_prisma = client.post("/match", json={"items": ["1 MA", "2 es teler"]})
    assert match_prisma.status_code == 200
    assert [(m["menu_item_id"], m["harga_satuan"], m["subtotal"]) for m in match_prisma.json()["matched"]] == [
        (55, 21000, 21000),
        (56, 15000, 30000),
    ]


# ---------------------------------------------------------------------------
# 3. Preprocessing Kolom Kiri & Endpoint /extract
# ---------------------------------------------------------------------------

def test_segment_left_column_ignores_right_brace_and_prices():
    img_bytes = _make_sample_note_with_right_prices()
    img, rows = segment_left_column_rows(img_bytes)
    assert img is not None
    assert len(rows) == 3
    for row in rows:
        rx, _, rw, _ = row["row_bbox"]
        assert rx + rw < 220


def test_extract_blank_image_returns_empty_no_dummy_fallback():
    blank_bytes = _make_blank_image_bytes()
    res = client.post(
        "/extract",
        files={"file": ("blank.png", io.BytesIO(blank_bytes), "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["items"] == []
    assert data["raw_text"] == ""
    assert data["perlu_tinjauan_manual"] is True


def test_extract_rejects_empty_and_corrupt_files():
    res_empty = client.post(
        "/extract",
        files={"file": ("empty.png", io.BytesIO(b""), "image/png")},
    )
    assert res_empty.status_code == 400

    res_corrupt = client.post(
        "/extract",
        files={"file": ("bad.jpg", io.BytesIO(b"not-an-image"), "image/jpeg")},
    )
    assert res_corrupt.status_code == 400


def test_extract_note_image_returns_structured_left_column_rows():
    note_bytes = _make_sample_note_with_right_prices()
    res = client.post(
        "/extract",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert len(data["items"]) == 3
    assert data["raw_text"] != ""


# ---------------------------------------------------------------------------
# 4. Orchestrator /api/v1/ai/ocr-recap (100% Lokal + Live Image Regression)
# ---------------------------------------------------------------------------

def test_ocr_recap_local_with_synced_catalog_override(monkeypatch):
    def fake_extract(_image_bytes: bytes):
        return {
            "valid_image": True,
            "raw_text": "1 MA\n1 MP\n1 MB\n1 es teh\n1 air mineral",
            "items": [
                {"raw_text": "1 MA", "qty": 1, "raw_item": "ma", "confidence": 0.94, "metode_bayar": None},
                {"raw_text": "1 MP", "qty": 1, "raw_item": "mp", "confidence": 0.92, "metode_bayar": None},
                {"raw_text": "1 MB", "qty": 1, "raw_item": "mb", "confidence": 0.91, "metode_bayar": None},
                {"raw_text": "1 es teh", "qty": 1, "raw_item": "es teh", "confidence": 0.95, "metode_bayar": None},
                {"raw_text": "1 air mineral", "qty": 1, "raw_item": "air mineral", "confidence": 0.90, "metode_bayar": None},
            ],
            "overall_confidence": 0.92,
            "perlu_tinjauan_manual": False,
        }

    monkeypatch.setattr("app.api.ai.run_vision_extraction", fake_extract)
    note_bytes = _make_sample_note_with_right_prices()

    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
        data={"tanggal": "2026-11-25", "metode_bayar": "Tunai"},
    )
    assert res.status_code == 200
    data = res.json()

    assert data["engine_used"] == "custom_ocr_local"
    assert data["tanggal_catatan"] == "2026-11-25"
    assert [i["menu_code"] for i in data["items"]] == ["MA", "MP", "MB", "es teh", "air mineral"]
    assert data["total_tunai"] == 80000
    assert data["total_qris"] == 0
    assert data["grand_total"] == 80000
    assert data["perlu_tinjauan_manual"] is False

    # Uji per-request catalog JSON dari web override harga
    custom_catalog = json.dumps(
        [
            {"id": 901, "name": "Mie Ayam", "price": 21000, "aliases": ["ma"]},
            {"id": 902, "name": "Mie Ayam Pangsit", "price": 26000, "aliases": ["mp"]},
            {"id": 903, "name": "Mie Ayam Bakso", "price": 26000, "aliases": ["mb"]},
            {"id": 904, "name": "Es Teh", "price": 5000, "aliases": ["es teh"]},
            {"id": 905, "name": "Air Mineral", "price": 4000, "aliases": ["air mineral"]},
        ]
    )
    res_override = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
        data={"tanggal": "2026-11-25", "metode_bayar": "Tunai", "catalog": custom_catalog},
    )
    assert res_override.status_code == 200
    data_ov = res_override.json()
    assert data_ov["grand_total"] == 82000
    assert [i["menu_item_id"] for i in data_ov["items"]] == [901, 902, 903, 904, 905]


def test_ocr_recap_blank_and_blurry_image_never_invents_dummy_items():
    blank_bytes = _make_blank_image_bytes()
    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("blank.png", io.BytesIO(blank_bytes), "image/png")},
        data={"tanggal": "2026-11-25"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["engine_used"] == "custom_ocr_local"
    assert data["items"] == []
    assert data["grand_total"] == 0
    assert data["perlu_tinjauan_manual"] is True


@pytest.mark.skipif(not UPLOADED_SAMPLE_PATH.exists(), reason="Sample uploaded_media_1795590391287.jpg tidak tersedia di mesin ini")
def test_ocr_recap_live_uploaded_sample_image():
    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": (UPLOADED_SAMPLE_PATH.name, io.BytesIO(UPLOADED_SAMPLE_PATH.read_bytes()), "image/jpeg")},
        data={"tanggal": "2026-11-30", "metode_bayar": "Tunai"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["engine_used"] == "custom_ocr_local"
    assert [(i["menu_code"], i["qty"], i["matched"]) for i in data["items"]] == [
        ("MA", 1, True),
        ("MP", 1, True),
        ("MB", 1, True),
    ]
    assert data["grand_total"] == 70000
    assert data["perlu_tinjauan_manual"] is False


@pytest.mark.skipif(not UNKNOWN_03_PATH.exists(), reason="Sample unknown_03.jpeg tidak tersedia di mesin ini")
def test_ocr_recap_live_unknown_03_rejects_non_menu_items():
    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": (UNKNOWN_03_PATH.name, io.BytesIO(UNKNOWN_03_PATH.read_bytes()), "image/jpeg")},
        data={"tanggal": "2026-11-30"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["engine_used"] == "custom_ocr_local"
    assert [i for i in data["items"] if i["matched"]] == []
    assert data["grand_total"] == 0
    assert data["perlu_tinjauan_manual"] is True


# ---------------------------------------------------------------------------
# 5. Chatbot Intent Endpoint /api/v1/ai/chat
# ---------------------------------------------------------------------------

def test_chat_endpoint_intents_and_escalation():
    res_prod = client.post(
        "/api/v1/ai/chat",
        json={"message": "kak mp sama air mineral brp harganya ya?"},
    )
    assert res_prod.status_code == 200
    body_prod = res_prod.json()
    assert body_prod["predicted_intent"] == "tanya_produk"
    assert body_prod["escalate_to_owner"] is False
    assert "Air Mineral" in body_prod["reply"]
    assert "Bakso Sapi Tambahan" not in body_prod["reply"]

    res_comp = client.post(
        "/api/v1/ai/chat",
        json={"message": "pesanan saya salah menu dan sudah nunggu 1 jam lebih kecewa"},
    )
    assert res_comp.status_code == 200
    body_comp = res_comp.json()
    assert body_comp["predicted_intent"] == "keluhan"
    assert body_comp["escalate_to_owner"] is True

    for oot_msg in (
        "min cuaca di sidoarjo sekarang mendung gak ya?",
        "berapa harga saham bbca hari ini?",
        "jujur hari ini panasnya gaenak banget",
        "hari ini jalanan macet banget bikin pusing",
    ):
        res_oot = client.post(
            "/api/v1/ai/chat",
            json={"message": oot_msg},
        )
        assert res_oot.status_code == 200
        body_oot = res_oot.json()
        assert body_oot["predicted_intent"] == "oot"
        assert body_oot["escalate_to_owner"] is False
        assert "Mie Ayam Surabaya" in body_oot["reply"]


# ---------------------------------------------------------------------------
# 6. Sentiment Classifier Endpoints /api/v1/ai/sentiment
# ---------------------------------------------------------------------------

def test_sentiment_endpoint_single_and_batch():
    res_pos = client.post(
        "/api/v1/ai/sentiment",
        json={"text": "mie ayamnya enak banget kuah kaldunya gurih dan pelayanan ramah"},
    )
    assert res_pos.status_code == 200
    body_pos = res_pos.json()
    assert body_pos["sentiment"] == "positif"
    assert 0.5 <= body_pos["confidence"] <= 1.0

    res_neg = client.post(
        "/api/v1/ai/sentiment",
        json={"text": "kecewa banget mie nya lembek kuah keasinan dan nunggu lama"},
    )
    assert res_neg.status_code == 200
    body_neg = res_neg.json()
    assert body_neg["sentiment"] == "negatif"
    assert 0.5 <= body_neg["confidence"] <= 1.0

    res_batch = client.post(
        "/api/v1/ai/sentiment/batch",
        json={
            "texts": [
                "pangsit gorengnya renyah gurih mantap banget",
                "kuahnya dingin hambar dan pelayanannya lambat sekali",
            ]
        },
    )
    assert res_batch.status_code == 200
    batch_body = res_batch.json()
    assert batch_body["total"] == 2
    assert batch_body["positif_count"] == 1
    assert batch_body["negatif_count"] == 1
