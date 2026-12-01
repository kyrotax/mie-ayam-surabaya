"""Unit & Integration tests untuk Tahap 4 (Opsi A Active Learning): feedback_staging, kurasi, group-split, & zero-regression gate."""

import hashlib
import io
import os
from pathlib import Path
import sys
import time

import cv2
import numpy as np
from PIL import Image
import pytest
import torch
from fastapi.testclient import TestClient

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.core.config import settings
from app.main import app
from app.ocr.ocr_service import get_ocr_service, reload_ocr_service
from app.pipeline.feedback_staging import (
    OFFICIAL_CLASSES_14,
    cleanup_old_snapshots,
    curate_sample,
    get_staging_summary,
    ingest_feedback_corrections,
    list_staging_samples,
    mark_samples_trained,
)
from app.pipeline.retrain_gate import (
    check_zero_regression_gate,
    evaluate_checkpoint_metrics,
    group_split_feedback_samples,
    promote_candidate_checkpoint,
    run_retrain_pipeline,
)
from scripts import curate_feedback_staging, retrain_from_feedback

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_staging_env(tmp_path, monkeypatch):
    staging_dir = tmp_path / "feedback_staging"
    monkeypatch.setenv("FEEDBACK_STAGING_DIR", str(staging_dir))
    monkeypatch.setattr(settings, "FEEDBACK_STAGING_DIR", str(staging_dir))
    monkeypatch.setattr(settings, "FEEDBACK_RETRAIN_THRESHOLD", 50)
    monkeypatch.setattr(settings, "FEEDBACK_SNAPSHOT_TTL_HOURS", 72)
    monkeypatch.setattr(settings, "FEEDBACK_SNAPSHOT_MAX_COUNT", 200)
    monkeypatch.delenv("ML_API_KEY", raising=False)
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(settings, "ML_API_KEY", None)
    monkeypatch.setattr(settings, "REQUIRE_API_KEY", False)
    monkeypatch.setattr(settings, "API_KEY", "changeme")
    monkeypatch.setattr(settings, "ENABLE_GEMINI_FALLBACK", False)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    yield staging_dir
    # Pastikan singleton OCR kembali memakai model produksi default setelah test
    reload_ocr_service()


def _make_sample_note_bytes() -> bytes:
    img = np.full((300, 440, 3), 250, dtype=np.uint8)
    font = cv2.FONT_HERSHEY_SIMPLEX
    for y_line in (85, 155, 225):
        cv2.line(img, (10, y_line), (430, y_line), (205, 205, 220), 1)
    cv2.putText(img, "1 MA", (30, 68), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "1 MP", (30, 138), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "1 MB", (30, 208), font, 1.0, (20, 20, 20), 2)
    cv2.putText(img, "45", (300, 100), font, 1.0, (20, 20, 20), 2)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_ocr_recap_tracking_feedback_ingest_scope_guard_and_curation():
    note_bytes = _make_sample_note_bytes()
    expected_hash = hashlib.sha256(note_bytes).hexdigest()

    recap_res = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
        data={"tanggal": "2026-11-30", "metode_bayar": "Tunai"},
    )
    assert recap_res.status_code == 200
    recap = recap_res.json()

    assert recap["extraction_id"].startswith("ext_")
    assert recap["source_photo_hash"] == expected_hash
    assert len(recap["items"]) == 3
    for idx, item in enumerate(recap["items"]):
        assert item["row_index"] == idx
        assert isinstance(item["bbox"], list) and len(item["bbox"]) == 4
        assert isinstance(item["item_bbox"], list) and len(item["item_bbox"]) == 4
        assert item["predicted_qty"] == item["qty"]
        assert item["predicted_menu_code"] == item["menu_code"]

    # Kirim koreksi:
    # - row 0: koreksi qty 1 -> 3 dan menu -> MK
    # - row 1: deleted_noise -> kandidat unknown
    # - row 2: out-of-scope (qty=7 & menu="Es Jeruk") -> archived_out_of_scope
    fb_res = client.post(
        "/api/v1/ai/feedback-staging",
        json={
            "extraction_id": recap["extraction_id"],
            "source_photo_hash": recap["source_photo_hash"],
            "corrections": [
                {
                    "action_type": "corrected",
                    "row_index": 0,
                    "predicted_qty": recap["items"][0]["predicted_qty"],
                    "predicted_item": recap["items"][0]["predicted_item"],
                    "predicted_menu_code": recap["items"][0]["predicted_menu_code"],
                    "ocr_confidence": recap["items"][0]["ocr_confidence"],
                    "corrected_qty": 3,
                    "corrected_menu_code": "MK",
                    "corrected_menu_name": "Mie Ayam Komplit",
                },
                {
                    "action_type": "deleted_noise",
                    "row_index": 1,
                    "predicted_qty": recap["items"][1]["predicted_qty"],
                    "predicted_item": recap["items"][1]["predicted_item"],
                    "predicted_menu_code": recap["items"][1]["predicted_menu_code"],
                    "ocr_confidence": recap["items"][1]["ocr_confidence"],
                },
                {
                    "action_type": "corrected",
                    "row_index": 2,
                    "predicted_qty": recap["items"][2]["predicted_qty"],
                    "predicted_item": recap["items"][2]["predicted_item"],
                    "predicted_menu_code": recap["items"][2]["predicted_menu_code"],
                    "ocr_confidence": recap["items"][2]["ocr_confidence"],
                    "corrected_qty": 7,
                    "corrected_menu_name": "Es Jeruk Segar",
                },
            ],
        },
    )
    assert fb_res.status_code == 200
    fb_body = fb_res.json()
    assert fb_body["saved_count"] == 5

    saved = fb_body["saved_samples"]
    by_kind_lbl = {(s["kind"], s["corrected_label"]): s for s in saved}
    assert by_kind_lbl[("qty", "3")]["status"] == "pending"
    assert by_kind_lbl[("qty", "3")]["in_14_classes"] is True
    assert by_kind_lbl[("item", "MK")]["status"] == "pending"
    assert by_kind_lbl[("item", "MK")]["in_14_classes"] is True
    assert by_kind_lbl[("unknown_candidate", "unknown")]["status"] == "pending"
    assert by_kind_lbl[("unknown_candidate", "unknown")]["in_14_classes"] is True

    out_qty = by_kind_lbl[("qty", "7")]
    out_menu = by_kind_lbl[("item", "Es Jeruk Segar")]
    assert out_qty["status"] == "archived_out_of_scope"
    assert out_qty["in_14_classes"] is False
    assert out_menu["status"] == "archived_out_of_scope"
    assert out_menu["in_14_classes"] is False

    # Crop preview endpoint harus mengembalikan PNG 128x64 valid
    crop_res = client.get(f"/api/v1/ai/feedback-staging/samples/{by_kind_lbl[('item', 'MK')]['sample_id']}/crop")
    assert crop_res.status_code == 200
    assert crop_res.headers["content-type"].startswith("image/png")
    with Image.open(io.BytesIO(crop_res.content)) as im:
        assert im.size == (128, 64)

    # Pencegahan label invalid: sampel out-of-scope tidak boleh bisa di-approve!
    bad_approve = client.patch(
        f"/api/v1/ai/feedback-staging/samples/{out_qty['sample_id']}",
        json={"status": "approved"},
    )
    assert bad_approve.status_code == 400

    # Approve 2 sampel valid & reject 1 sampel
    app1 = client.patch(
        f"/api/v1/ai/feedback-staging/samples/{by_kind_lbl[('item', 'MK')]['sample_id']}",
        json={"status": "approved"},
    )
    assert app1.status_code == 200
    assert app1.json()["status"] == "approved"

    app2 = client.patch(
        f"/api/v1/ai/feedback-staging/samples/{by_kind_lbl[('qty', '3')]['sample_id']}",
        json={"status": "approved"},
    )
    assert app2.status_code == 200

    rej = client.patch(
        f"/api/v1/ai/feedback-staging/samples/{by_kind_lbl[('unknown_candidate', 'unknown')]['sample_id']}",
        json={"status": "rejected", "rejection_reason": "crop_terpotong"},
    )
    assert rej.status_code == 200
    assert rej.json()["rejection_reason"] == "crop_terpotong"

    sum_res = client.get("/api/v1/ai/feedback-staging/summary")
    assert sum_res.status_code == 200
    summary = sum_res.json()
    assert summary["approved"] == 2
    assert summary["approved_trainable"] == 2
    assert summary["rejected"] == 1
    assert summary["archived_out_of_scope"] == 2
    assert summary["pending"] == 0
    assert summary["ready_to_retrain"] is False


def test_feedback_staging_and_reload_require_api_key(monkeypatch):
    monkeypatch.setenv("ML_API_KEY", "rahasia-tahap4")

    assert client.get("/api/v1/ai/feedback-staging/summary").status_code == 401
    assert client.get("/api/v1/ai/feedback-staging/samples").status_code == 401
    assert client.post(
        "/api/v1/ai/feedback-staging",
        json={"extraction_id": "ext_x", "corrections": []},
    ).status_code == 401
    assert client.patch(
        "/api/v1/ai/feedback-staging/samples/fb_missing",
        json={"status": "approved"},
    ).status_code == 401
    assert client.post("/api/v1/ai/reload-model").status_code == 401

    ok_sum = client.get(
        "/api/v1/ai/feedback-staging/summary",
        headers={"X-API-Key": "rahasia-tahap4"},
    )
    assert ok_sum.status_code == 200

    ok_reload = client.post(
        "/api/v1/ai/reload-model",
        headers={"X-API-Key": "rahasia-tahap4"},
    )
    assert ok_reload.status_code == 200
    assert ok_reload.json()["num_classes"] == 14


def test_snapshot_auto_cleanup_enforces_max_count_and_ttl(isolated_staging_env, monkeypatch):
    monkeypatch.setattr(settings, "FEEDBACK_SNAPSHOT_MAX_COUNT", 2)
    monkeypatch.setattr(settings, "FEEDBACK_SNAPSHOT_TTL_HOURS", 1)

    snap_root = isolated_staging_env / "_snapshots"
    for idx in range(4):
        d = snap_root / f"ext_{idx}"
        d.mkdir(parents=True, exist_ok=True)
        (d / "manifest.json").write_text("{}", encoding="utf-8")
        ts = time.time() - (100 - idx * 10)
        os.utime(d, (ts, ts))

    removed = cleanup_old_snapshots(isolated_staging_env)
    remaining = [p.name for p in snap_root.iterdir() if p.is_dir()]
    assert removed == 2
    assert set(remaining) == {"ext_2", "ext_3"}


def test_group_split_prevents_source_photo_hash_leakage():
    samples = []
    for p_idx in range(5):
        h = hashlib.sha256(f"photo_{p_idx}".encode("utf-8")).hexdigest()
        for r_idx in range(4):
            samples.append(
                {
                    "sample_id": f"fb_{p_idx}_{r_idx}",
                    "source_photo_hash": h,
                    "corrected_label": "MA",
                }
            )

    train_s, eval_s = group_split_feedback_samples(samples, val_ratio=0.20, seed=42)
    train_hashes = {s["source_photo_hash"] for s in train_s}
    eval_hashes = {s["source_photo_hash"] for s in eval_s}

    assert len(train_s) + len(eval_s) == len(samples)
    assert train_hashes and eval_hashes
    assert train_hashes.isdisjoint(eval_hashes)


def _create_synthetic_eval_folder(root: Path, ocr_svc) -> Path:
    """Membuat folder test kecil dengan 1 crop valid per kelas (terprediksi benar oleh model produksi)."""
    rng = np.random.default_rng(7)
    for cls in OFFICIAL_CLASSES_14:
        cls_dir = root / cls
        cls_dir.mkdir(parents=True, exist_ok=True)
        img = np.full((64, 128, 3), 245, dtype=np.uint8)
        if cls == "unknown":
            cv2.putText(img, "Bungkus", (8, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (25, 25, 25), 2)
        elif cls in {"1", "2", "3", "4", "5"}:
            cv2.putText(img, cls, (48, 46), cv2.FONT_HERSHEY_SIMPLEX, 1.3, (25, 25, 25), 3)
        else:
            cv2.putText(img, cls, (12, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (25, 25, 25), 2)
        # Tambahkan variasi tipis agar ImageFolder valid
        noise = rng.integers(0, 4, size=img.shape, dtype=np.uint8)
        img = np.clip(img.astype(np.int32) - noise, 0, 255).astype(np.uint8)
        Image.fromarray(img).save(cls_dir / f"real__page_003__s_{cls.replace(' ', '_')}.png")
    return root


def test_zero_regression_gate_blocks_bad_model_and_promotes_good_model_with_hot_reload(
    tmp_path,
    isolated_staging_env,
    monkeypatch,
):
    prod_svc = get_ocr_service()
    prod_pth = tmp_path / "prod_model" / "ocr_handwriting_best.pth"
    prod_pth.parent.mkdir(parents=True, exist_ok=True)
    orig_bytes = prod_svc.model_path.read_bytes()
    prod_pth.write_bytes(orig_bytes)

    test_dir = _create_synthetic_eval_folder(tmp_path / "heldout_test", prod_svc)
    baseline_metrics = evaluate_checkpoint_metrics(prod_pth, test_dir=test_dir)

    # Buat 1 sampel approved di feedback_staging
    note_bytes = _make_sample_note_bytes()
    recap = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    ).json()
    ingest = ingest_feedback_corrections(
        extraction_id=recap["extraction_id"],
        source_photo_hash=recap["source_photo_hash"],
        corrections=[
            {
                "action_type": "corrected",
                "row_index": 0,
                "predicted_qty": 1,
                "predicted_item": "MA",
                "predicted_menu_code": "MA",
                "corrected_qty": 2,
                "corrected_menu_code": "MK",
                "corrected_menu_name": "Mie Ayam Komplit",
            }
        ],
        staging_dir=isolated_staging_env,
    )
    approved_ids = [
        curate_sample(s["sample_id"], status="approved", staging_dir=isolated_staging_env)["sample_id"]
        for s in ingest["saved_samples"]
    ]

    # Skenario 1: Kandidat model rusak (bobot dinolkan -> prediksi 1 kelas saja -> regresi besar)
    bad_ckpt = torch.load(prod_pth, map_location="cpu", weights_only=False)
    for k, v in bad_ckpt["model_state_dict"].items():
        if v.is_floating_point():
            bad_ckpt["model_state_dict"][k] = torch.zeros_like(v)
    bad_pth = tmp_path / "bad_candidate.pth"
    torch.save(bad_ckpt, bad_pth)

    bad_metrics = evaluate_checkpoint_metrics(bad_pth, test_dir=test_dir)
    fail_gate = check_zero_regression_gate(baseline_metrics, bad_metrics, tolerance=0.0)
    assert fail_gate["passed"] is False
    assert len(fail_gate["reasons"]) >= 1
    # Pastikan bobot produksi tidak tertimpa dan sampel tetap 'approved'
    assert prod_pth.read_bytes() == orig_bytes
    assert len(list_staging_samples(status="approved", staging_dir=isolated_staging_env)["samples"]) == len(approved_ids)

    # Skenario 2: Kandidat model lolos Zero-Regression Gate
    good_ckpt = torch.load(prod_pth, map_location="cpu", weights_only=False)
    good_ckpt["model_version"] = "phase4_test_v2"
    good_pth = tmp_path / "good_candidate.pth"
    torch.save(good_ckpt, good_pth)

    good_metrics = evaluate_checkpoint_metrics(good_pth, test_dir=test_dir)
    pass_gate = check_zero_regression_gate(baseline_metrics, good_metrics, tolerance=0.0)
    assert pass_gate["passed"] is True

    promo = promote_candidate_checkpoint(
        candidate_path=good_pth,
        target_path=prod_pth,
        backup_dir=tmp_path / "prod_model" / "backups",
        ds_target_path=None,
        classes_json_path=tmp_path / "prod_model" / "ocr_classes.json",
    )
    assert Path(promo["backup_path"]).exists()
    assert promo["model_version"] == "phase4_test_v2"

    marked = mark_samples_trained(approved_ids, model_version=promo["model_version"], staging_dir=isolated_staging_env)
    assert marked == len(approved_ids)
    assert get_staging_summary(staging_dir=isolated_staging_env)["trained"] == len(approved_ids)

    # Uji hot-reload di FastAPI mengaktifkan versi baru tanpa restart
    reload_res = client.post("/api/v1/ai/reload-model", json={"model_path": str(prod_pth)})
    assert reload_res.status_code == 200
    assert reload_res.json()["model_version"] == "phase4_test_v2"


def test_curation_and_retrain_cli_dry_run(isolated_staging_env, monkeypatch):
    note_bytes = _make_sample_note_bytes()
    recap = client.post(
        "/api/v1/ai/ocr-recap",
        files={"file": ("nota.png", io.BytesIO(note_bytes), "image/png")},
    ).json()
    ingest = ingest_feedback_corrections(
        extraction_id=recap["extraction_id"],
        source_photo_hash=recap["source_photo_hash"],
        corrections=[
            {
                "action_type": "corrected",
                "row_index": 0,
                "predicted_qty": 1,
                "predicted_item": "MA",
                "predicted_menu_code": "MA",
                "corrected_qty": 4,
                "corrected_menu_code": "MP",
                "corrected_menu_name": "Mie Ayam Pangsit",
            }
        ],
        staging_dir=isolated_staging_env,
    )
    assert ingest["saved_count"] == 2

    # CLI stats & approve --all-pending
    assert curate_feedback_staging.main(["--staging-dir", str(isolated_staging_env), "stats"]) == 0
    assert curate_feedback_staging.main(["--staging-dir", str(isolated_staging_env), "list", "--status", "pending"]) == 0
    assert curate_feedback_staging.main(["--staging-dir", str(isolated_staging_env), "approve", "--all-pending"]) == 0

    # Retrain dry-run dengan min-approved=50 -> not_ready, lalu min-approved=2 -> dry_run
    not_ready = run_retrain_pipeline(staging_dir=isolated_staging_env, min_approved=50, dry_run=True)
    assert not_ready["status"] == "not_ready"

    assert (
        retrain_from_feedback.main(
            [
                "--staging-dir",
                str(isolated_staging_env),
                "--min-approved",
                "2",
                "--dry-run",
            ]
        )
        == 0
    )
