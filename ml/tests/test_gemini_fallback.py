"""Unit & Integration tests untuk Gemini Confidence Fallback, Daily Cap, dan Hash Cache."""

import io
import json
from pathlib import Path
import sys

import cv2
import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.core.catalog import set_synced_catalog
from app.core.config import Settings, settings
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_gemini_env(tmp_path, monkeypatch):
    staging_dir = tmp_path / "feedback_staging"
    monkeypatch.setenv("FEEDBACK_STAGING_DIR", str(staging_dir))
    monkeypatch.setattr(settings, "FEEDBACK_STAGING_DIR", str(staging_dir))
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.setattr(settings, "ML_API_KEY", None)
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", False)
    monkeypatch.setattr(settings, "API_KEY", "changeme")
    monkeypatch.setattr(settings, "ENABLE_GEMINI_FALLBACK", True)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "dummy-test-key-never-real")
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-3.5-flash-lite")
    monkeypatch.setattr(settings, "GEMINI_CONFIDENCE_THRESHOLD", 0.80)
    monkeypatch.setattr(settings, "GEMINI_DAILY_MAX_CALLS", 20)
    monkeypatch.setattr(settings, "GEMINI_TIMEOUT_SECONDS", 15.0)
    set_synced_catalog(None)
    yield staging_dir
    set_synced_catalog(None)


def _encode_png(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def _make_blank_image_bytes(val: int = 255) -> bytes:
    img = np.full((240, 320, 3), val, dtype=np.uint8)
    return _encode_png(img)


def _make_non_blank_note_bytes(tag: str = "1 MA") -> bytes:
    img = np.full((260, 420, 3), 255, dtype=np.uint8)
    cv2.putText(img, tag, (30, 80), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (20, 20, 20), 2)
    return _encode_png(img)


def _mock_gemini_response(items_payload, status_code: int = 200):
    body = {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": json.dumps({"items": items_payload})}]
                }
            }
        ]
    }
    return httpx.Response(status_code=status_code, json=body)


def test_confident_local_ocr_does_not_call_gemini(monkeypatch):
    calls = []

    def fake_post(*args, **kwargs):
        calls.append((args, kwargs))
        raise AssertionError("Gemini tidak boleh dipanggil saat OCR lokal sudah yakin.")

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 MA\n2 es teh",
            "items": [
                {"row_index": 0, "raw_text": "1 MA", "qty": 1, "raw_item": "ma", "confidence": 0.93, "bbox": [10, 10, 90, 30]},
                {"row_index": 1, "raw_text": "2 es teh", "qty": 2, "raw_item": "es teh", "confidence": 0.89, "bbox": [10, 50, 90, 30]},
            ],
            "overall_confidence": 0.91,
            "perlu_tinjauan_manual": False,
        },
    )

    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(_make_non_blank_note_bytes()), "image/png")},
        data={"tanggal": "2026-12-01", "metode_bayar": "Tunai"},
    )
    assert res.status_code == 200
    data = res.json()
    assert len(calls) == 0
    assert data["engine_used"] == "custom_ocr_local"
    assert data["gemini_fallback_used"] is False
    assert data["gemini_fallback_reason"] is None
    assert data["gemini_quota_remaining"] == 20
    assert data["gemini_daily_limit"] == 20
    assert data["grand_total"] == 30000
    assert all(item["assisted_by_gemini"] is False for item in data["items"])


def test_uncertain_and_extra_row_triggers_gemini_anchors_local_and_locks_catalog_price(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return _mock_gemini_response(
            [
                # Gemini mengarang harga 999999 -> wajib diabaikan, pakai harga katalog
                {"qty": 1, "raw_item": "MA", "menu_code": "MA", "metode_bayar": "Tunai", "harga": 999999},
                {"qty": 2, "raw_item": "es teh", "menu_code": "es teh", "metode_bayar": "QRIS"},
                {"qty": 1, "raw_item": "MP", "menu_code": "MP", "metode_bayar": "Tunai"},
            ]
        )

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 MA\n1 unknown",
            "items": [
                {
                    "row_index": 0,
                    "raw_text": "1 MA",
                    "qty": 1,
                    "raw_item": "ma",
                    "confidence": 0.94,
                    "bbox": [15, 20, 100, 35],
                    "qty_bbox": [15, 20, 28, 35],
                    "item_bbox": [48, 20, 67, 35],
                    "predicted_qty": 1,
                    "predicted_item": "MA",
                    "qty_confidence": 0.96,
                    "item_confidence": 0.94,
                },
                {
                    "row_index": 1,
                    "raw_text": "1 unknown",
                    "qty": 1,
                    "raw_item": "unknown",
                    "confidence": 0.41,
                    "bbox": [15, 70, 110, 35],
                    "qty_bbox": [15, 70, 28, 35],
                    "item_bbox": [48, 70, 77, 35],
                    "predicted_qty": 1,
                    "predicted_item": "unknown",
                    "qty_confidence": 0.80,
                    "item_confidence": 0.41,
                },
            ],
            "overall_confidence": 0.68,
            "perlu_tinjauan_manual": True,
        },
    )

    custom_catalog = json.dumps(
        [
            {"id": 501, "name": "Mie Ayam", "price": 22000, "aliases": ["ma"]},
            {"id": 502, "name": "Mie Ayam Pangsit", "price": 27000, "aliases": ["mp"]},
            {"id": 503, "name": "Es Teh", "price": 6000, "aliases": ["es teh"]},
        ]
    )
    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(_make_non_blank_note_bytes()), "image/png")},
        data={"tanggal": "2026-12-01", "metode_bayar": "Tunai", "catalog": custom_catalog},
    )
    assert res.status_code == 200
    data = res.json()

    assert Settings(_env_file=None).GEMINI_MODEL == "gemini-3.5-flash-lite"
    assert len(calls) == 1
    assert calls[0].endswith("/gemini-3.5-flash-lite:generateContent")
    assert data["engine_used"] == "custom_ocr_local+gemini_fallback"
    assert data["gemini_fallback_used"] is True
    assert data["gemini_quota_remaining"] == 19
    assert data["gemini_cached"] is False
    assert data["perlu_tinjauan_manual"] is True

    items = data["items"]
    assert len(items) == 3

    # Baris 0 anchor lokal dipertahankan utuh
    assert items[0]["menu_item_id"] == 501
    assert items[0]["menu_code"] == "MA"
    assert items[0]["harga_satuan"] == 22000
    assert items[0]["ocr_confidence"] == 0.94
    assert items[0]["assisted_by_gemini"] is False
    assert items[0]["row_index"] == 0
    assert items[0]["bbox"] == [15, 20, 100, 35]

    # Baris 1 ragu diperbarui Gemini dengan menjaga row_index & bbox lokal
    assert items[1]["menu_item_id"] == 503
    assert items[1]["menu_code"] == "es teh"
    assert items[1]["qty"] == 2
    assert items[1]["harga_satuan"] == 6000
    assert items[1]["subtotal"] == 12000
    assert items[1]["metode_bayar"] == "QRIS"
    assert items[1]["assisted_by_gemini"] is True
    assert items[1]["row_index"] == 1
    assert items[1]["bbox"] == [15, 70, 110, 35]

    # Baris 2 tambahan dari Gemini tanpa OpenCV row -> row_index=None, bbox=None
    assert items[2]["menu_item_id"] == 502
    assert items[2]["menu_code"] == "MP"
    assert items[2]["harga_satuan"] == 27000
    assert items[2]["assisted_by_gemini"] is True
    assert items[2]["row_index"] is None
    assert items[2]["bbox"] is None

    assert data["total_tunai"] == 49000
    assert data["total_qris"] == 12000
    assert data["grand_total"] == 61000

    # Pastikan feedback-staging aman memproses koreksi baris 1 dan tidak error karena baris 2 row_index=None
    fb_res = client.post(
        "/api/v1/ai/feedback-staging",
        json={
            "extraction_id": data["extraction_id"],
            "source_photo_hash": data["source_photo_hash"],
            "corrections": [
                {
                    "action_type": "corrected",
                    "row_index": 1,
                    "corrected_qty": 2,
                    "corrected_menu_code": "es teh",
                    "corrected_menu_name": "Es Teh",
                }
            ],
        },
    )
    assert fb_res.status_code == 200
    assert fb_res.json()["saved_count"] >= 1


def test_zero_local_items_on_non_blank_note_triggers_gemini(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return _mock_gemini_response([{"qty": 2, "raw_item": "MB", "menu_code": "MB", "metode_bayar": "Tunai"}])

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "",
            "items": [],
            "overall_confidence": 0.0,
            "perlu_tinjauan_manual": True,
        },
    )

    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(_make_non_blank_note_bytes("2 MB")), "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert len(calls) == 1
    assert data["gemini_fallback_used"] is True
    assert len(data["items"]) == 1
    assert data["items"][0]["menu_code"] == "MB"
    assert data["items"][0]["qty"] == 2
    assert data["items"][0]["row_index"] is None
    assert data["items"][0]["bbox"] is None
    assert data["grand_total"] == 50000


def test_blank_and_solid_dark_images_never_call_gemini(monkeypatch):
    calls = []

    def fake_post(*args, **kwargs):
        calls.append(args)
        raise AssertionError("Gambar kosong/gelap polos tidak boleh memanggil Gemini.")

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)

    for bg_val in (255, 0, 128):
        res = client.post(
            "/api/v1/ai/ocr-recap",
            files={"file": (f"blank_{bg_val}.png", io.BytesIO(_make_blank_image_bytes(bg_val)), "image/png")},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["engine_used"] == "custom_ocr_local"
        assert data["gemini_fallback_used"] is False
        assert data["gemini_fallback_reason"] == "blank_or_solid_image"
        assert data["gemini_quota_remaining"] == 20
        assert data["items"] == []

    assert len(calls) == 0


def test_cache_per_source_photo_hash_does_not_decrement_daily_quota(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return _mock_gemini_response([{"qty": 1, "raw_item": "MK", "menu_code": "MK", "metode_bayar": "Tunai"}])

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 unknown",
            "items": [{"row_index": 0, "raw_text": "1 unknown", "qty": 1, "raw_item": "unknown", "confidence": 0.4, "bbox": [10, 10, 80, 30]}],
            "overall_confidence": 0.4,
            "perlu_tinjauan_manual": True,
        },
    )

    same_bytes = _make_non_blank_note_bytes("1 MK")
    res1 = client.post("/api/v1/ai/ocr-recap", files={"file": ("nota.png", io.BytesIO(same_bytes), "image/png")})
    res2 = client.post("/api/v1/ai/ocr-recap", files={"file": ("nota.png", io.BytesIO(same_bytes), "image/png")})

    assert res1.status_code == 200
    assert res2.status_code == 200
    d1, d2 = res1.json(), res2.json()

    assert len(calls) == 1
    assert d1["gemini_fallback_used"] is True
    assert d1["gemini_cached"] is False
    assert d1["gemini_quota_remaining"] == 19

    assert d2["gemini_fallback_used"] is True
    assert d2["gemini_cached"] is True
    assert d2["gemini_fallback_reason"] == "cache_hit"
    assert d2["gemini_quota_remaining"] == 19
    assert d2["grand_total"] == 30000


def test_daily_quota_cap_blocks_excess_calls_and_falls_back_to_local(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_DAILY_MAX_CALLS", 2)
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return _mock_gemini_response([{"qty": 1, "raw_item": "MA", "menu_code": "MA", "metode_bayar": "Tunai"}])

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 ma",
            "items": [{"row_index": 0, "raw_text": "1 ma", "qty": 1, "raw_item": "ma", "confidence": 0.65, "bbox": [10, 10, 80, 30]}],
            "overall_confidence": 0.65,
            "perlu_tinjauan_manual": True,
        },
    )

    r1 = client.post("/api/v1/ai/ocr-recap", files={"file": ("n1.png", io.BytesIO(_make_non_blank_note_bytes("A")), "image/png")}).json()
    r2 = client.post("/api/v1/ai/ocr-recap", files={"file": ("n2.png", io.BytesIO(_make_non_blank_note_bytes("B")), "image/png")}).json()
    r3 = client.post("/api/v1/ai/ocr-recap", files={"file": ("n3.png", io.BytesIO(_make_non_blank_note_bytes("C")), "image/png")}).json()

    assert len(calls) == 2
    assert r1["gemini_fallback_used"] is True and r1["gemini_quota_remaining"] == 1
    assert r2["gemini_fallback_used"] is True and r2["gemini_quota_remaining"] == 0
    assert r3["gemini_fallback_used"] is False
    assert r3["gemini_fallback_reason"] == "daily_quota_reached"
    assert r3["gemini_quota_remaining"] == 0
    assert r3["engine_used"] == "custom_ocr_local"
    assert r3["items"][0]["menu_code"] == "MA"


@pytest.mark.parametrize(
    "scenario,expected_reason",
    [
        ("disabled", "gemini_fallback_disabled"),
        ("missing_key", "missing_gemini_api_key"),
        ("http_429", "gemini_rate_limited"),
        ("http_401", "gemini_auth_error"),
        ("http_404", "gemini_http_404"),
        ("timeout", "gemini_timeout"),
        ("bad_json", "gemini_invalid_json"),
    ],
)
def test_graceful_fallback_on_api_errors_and_disabled_states(monkeypatch, scenario, expected_reason):
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 ma",
            "items": [{"row_index": 0, "raw_text": "1 ma", "qty": 1, "raw_item": "ma", "confidence": 0.62, "bbox": [10, 10, 80, 30]}],
            "overall_confidence": 0.62,
            "perlu_tinjauan_manual": True,
        },
    )

    if scenario == "disabled":
        monkeypatch.setattr(settings, "ENABLE_GEMINI_FALLBACK", False)
    elif scenario == "missing_key":
        monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    elif scenario == "http_429":
        monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", lambda *a, **kw: httpx.Response(429, json={"error": "rate limit"}))
    elif scenario == "http_401":
        monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", lambda *a, **kw: httpx.Response(401, json={"error": "unauthorized"}))
    elif scenario == "http_404":
        monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", lambda *a, **kw: httpx.Response(404, json={"error": "not found"}))
    elif scenario == "timeout":
        def _raise_timeout(*a, **kw):
            raise httpx.ReadTimeout("timeout")
        monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", _raise_timeout)
    elif scenario == "bad_json":
        monkeypatch.setattr(
            "app.pipeline.gemini_fallback.httpx.post",
            lambda *a, **kw: httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "bukan json valid"}]}}]}),
        )

    res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(_make_non_blank_note_bytes("X")), "image/png")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["engine_used"] == "custom_ocr_local"
    assert data["gemini_fallback_used"] is False
    assert data["gemini_fallback_reason"] == expected_reason
    assert len(data["items"]) == 1
    assert data["items"][0]["menu_code"] == "MA"


def test_force_gemini_parameter_rescues_missed_row_on_confident_local_note(monkeypatch):
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        return _mock_gemini_response(
            [
                {"qty": 1, "raw_item": "MA", "menu_code": "MA", "metode_bayar": "Tunai"},
                {"qty": 1, "raw_item": "MK", "menu_code": "MK", "metode_bayar": "Tunai"},
            ]
        )

    monkeypatch.setattr("app.pipeline.gemini_fallback.httpx.post", fake_post)
    monkeypatch.setattr(
        "app.api.ai.run_vision_extraction",
        lambda _b: {
            "valid_image": True,
            "raw_text": "1 MA",
            "items": [{"row_index": 0, "raw_text": "1 MA", "qty": 1, "raw_item": "ma", "confidence": 0.96, "bbox": [10, 10, 80, 30]}],
            "overall_confidence": 0.96,
            "perlu_tinjauan_manual": False,
        },
    )

    note_bytes = _make_non_blank_note_bytes("1 MA + 1 MK")
    res_no_force = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    )
    assert res_no_force.status_code == 200
    assert len(calls) == 0
    assert len(res_no_force.json()["items"]) == 1

    res_force = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
        data={"force_gemini": "true"},
    )
    assert res_force.status_code == 200
    data_force = res_force.json()
    assert len(calls) == 1
    assert data_force["gemini_fallback_used"] is True
    assert data_force["gemini_fallback_reason"] == "manual_force_gemini"
    assert [(i["menu_code"], i["assisted_by_gemini"], i["row_index"]) for i in data_force["items"]] == [
        ("MA", False, 0),
        ("MK", True, None),
    ]
    assert data_force["grand_total"] == 50000
