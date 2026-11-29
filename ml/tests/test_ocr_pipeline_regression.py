"""Regression & unit tests untuk perbaikan circular import, pre-masking gate, dan isolasi kertas OCR."""

import importlib.util
import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
from PIL import Image

ML_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = ML_DIR.parent
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.core.config import settings
from app.ocr.ocr_service import get_ocr_service
from app.pipeline.postprocess import postprocess_extraction
from app.pipeline.preprocess import segment_left_column_rows


def _encode_jpg(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    assert ok
    return buf.tobytes()


def test_direct_import_ocr_service_has_no_circular_import():
    """Import langsung app.ocr.ocr_service di proses Python bersih tidak boleh gagal ImportError."""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(ML_DIR)
    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            "import app.ocr.ocr_service as s; assert callable(s.get_ocr_service)",
        ],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"Circular import terdeteksi:\n{proc.stderr}"


def test_predict_crop_rejects_noise_and_spiral_without_inflated_confidence():
    """Crop kosong, bintik noise, dan fragmen spiral ditolak sebelum re-normalisasi softmax."""
    ocr = get_ocr_service()
    rng = np.random.default_rng(123)

    blank = Image.new("RGB", (128, 64), color=(242, 242, 242))

    speckle_arr = np.full((64, 128, 3), 236, dtype=np.uint8)
    for _ in range(28):
        cx = int(rng.integers(6, 122))
        cy = int(rng.integers(6, 58))
        cv2.circle(speckle_arr, (cx, cy), 1, (75, 75, 75), -1)
    speckle_pil = Image.fromarray(speckle_arr)

    spiral_arr = np.full((64, 128, 3), 215, dtype=np.uint8)
    cv2.ellipse(spiral_arr, (64, 32), (10, 26), 0, 0, 360, (55, 55, 55), 3)
    spiral_pil = Image.fromarray(spiral_arr)

    for crop in (blank, speckle_pil, spiral_pil):
        lbl_menu, conf_menu = ocr.predict_crop(crop, allowed_indices=ocr._menu_indices)
        assert lbl_menu == ""
        assert conf_menu == 0.0

    lbl_blank_unconstrained, conf_blank_unconstrained = ocr.predict_crop(blank)
    assert lbl_blank_unconstrained == ""
    assert conf_blank_unconstrained == 0.0

    # Simulasi distribusi logit noise/ambiguous dengan massa kelas menu < 0.50:
    # wajib ditolak sebelum re-normalisasi agar confidence tidak melambung artifisial.
    import torch

    orig_model = ocr.model
    try:
        class _AmbiguousLogitModel(torch.nn.Module):
            def __init__(self, num_classes: int):
                super().__init__()
                self.num_classes = num_classes

            def forward(self, x):
                logits = torch.zeros((x.shape[0], self.num_classes), dtype=torch.float32)
                # Beri massa dominan ke kelas qty[0] ('1') sehingga massa menu < 0.50
                logits[:, ocr._qty_indices[0]] = 2.0
                logits[:, ocr._menu_indices[0]] = 0.6
                return logits

        ocr.model = _AmbiguousLogitModel(ocr.num_classes)
        dummy_ink = Image.new("RGB", (128, 64), color=(240, 240, 240))
        arr_d = np.array(dummy_ink)
        cv2.line(arr_d, (20, 20), (100, 40), (30, 30, 30), 3)
        lbl_amb, conf_amb = ocr.predict_crop(Image.fromarray(arr_d), allowed_indices=ocr._menu_indices)
        assert lbl_amb == ""
        assert conf_amb == 0.0
    finally:
        ocr.model = orig_model


def test_neutral_shadowed_spiral_sheet_isolation_and_postprocess(monkeypatch):
    """
    Foto nota spiral berlatar netral gelap/bayangan dengan garis nat keramik, kawat spiral atas,
    kurung kurawal '}', dan harga kanan tetap mengekstrak 1 MA, 1 MP, 1 MB (total Rp70.000).
    """
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(settings, "VISION_API_KEY", None)

    w, h = 720, 1200
    img = np.full((h, w, 3), 68, dtype=np.uint8)
    # Garis nat keramik diagonal di latar belakang luar kertas
    cv2.line(img, (0, 380), (620, 40), (34, 34, 34), 4)
    cv2.line(img, (0, 1080), (240, 960), (42, 42, 42), 3)

    # Kertas nota kecil di tengah berlatar redup (interior ~122 vs edge ~68 -> otsu gap ~15-20)
    sx, sy, sw, sh = 145, 340, 430, 560
    img[sy : sy + sh, sx : sx + sw] = (118, 124, 128)
    for y_rule in range(sy + 85, sy + sh - 30, 42):
        cv2.line(img, (sx + 10, y_rule), (sx + sw - 10, y_rule), (96, 102, 106), 1)

    # 5 ring kawat spiral di tepi atas kertas
    for rx in range(sx + 55, sx + sw - 45, 78):
        cv2.ellipse(img, (rx, sy + 12), (10, 36), 0, 0, 360, (40, 40, 40), 4)
        cv2.rectangle(img, (rx - 9, sy + 28), (rx + 9, sy + 44), (48, 48, 48), 2)

    font = cv2.FONT_HERSHEY_SIMPLEX
    cv2.putText(img, "1 MA", (sx + 48, sy + 122), font, 0.95, (28, 28, 28), 2)
    cv2.putText(img, "1 MP", (sx + 48, sy + 164), font, 0.95, (28, 28, 28), 2)
    cv2.putText(img, "1 MB", (sx + 48, sy + 206), font, 0.95, (28, 28, 28), 2)

    pts = np.array(
        [[sx + 205, sy + 102], [sx + 218, sy + 118], [sx + 218, sy + 134], [sx + 228, sy + 140], [sx + 218, sy + 146], [sx + 218, sy + 164], [sx + 205, sy + 178]],
        np.int32,
    )
    cv2.polylines(img, [pts], False, (28, 28, 28), 2)
    cv2.putText(img, "45", (sx + 245, sy + 150), font, 0.95, (28, 28, 28), 2)
    cv2.putText(img, "25", (sx + 245, sy + 206), font, 0.95, (28, 28, 28), 2)

    img_bytes = _encode_jpg(img)
    _, rows = segment_left_column_rows(img_bytes)
    assert len(rows) == 3

    ocr = get_ocr_service()
    extracted = ocr.extract_raw_rows(img_bytes)
    recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")

    assert recap["engine_used"] == "custom_ocr_local_fallback"
    assert [(it["menu_code"], it["qty"], it["matched"]) for it in recap["items"]] == [
        ("MA", 1, True),
        ("MP", 1, True),
        ("MB", 1, True),
    ]
    assert recap["grand_total"] == 70000
    assert recap["perlu_tinjauan_manual"] is False


def test_warm_shadow_on_full_page_does_not_erase_valid_rows(monkeypatch):
    """Bayangan hangat mulus di sisi kiri kertas tidak boleh terhapus oleh filter background bertekstur."""
    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    monkeypatch.setattr(settings, "VISION_API_KEY", None)

    w, h = 720, 1280
    img = np.full((h, w, 3), 215, dtype=np.uint8)
    # Simulasi bayangan hangat mulus (B lebih rendah, R/G lebih tinggi) di bagian kiri-bawah kertas
    shadow_alpha = np.zeros((h, w), dtype=np.float32)
    for y in range(h):
        x_lim = min(w, int(140 + 0.32 * y))
        shadow_alpha[y, :x_lim] = 1.0
    shadow_alpha = cv2.GaussianBlur(shadow_alpha, (51, 51), 0)[:, :, None]
    shadow_color = np.array([75.0, 118.0, 132.0], dtype=np.float32)
    img = np.clip(img.astype(np.float32) * (1.0 - shadow_alpha) + shadow_color * shadow_alpha, 0, 255).astype(np.uint8)

    font = cv2.FONT_HERSHEY_SIMPLEX
    expected = [("1 MA", 220), ("1 MP", 290), ("1 MB", 360), ("1 MK", 430), ("2 MA", 500)]
    for text, y_pos in expected:
        cv2.putText(img, text, (180, y_pos), font, 1.0, (25, 25, 25), 2)

    img_bytes = _encode_jpg(img)
    _, rows = segment_left_column_rows(img_bytes)
    assert len(rows) == len(expected)

    ocr = get_ocr_service()
    extracted = ocr.extract_raw_rows(img_bytes)
    recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
    assert recap["grand_total"] == 140000
    assert [it["menu_code"] for it in recap["items"]] == ["MA", "MP", "MB", "MK", "MA"]


def test_train_custom_ocr_page_aware_split_prevents_leakage():
    """Split train/val pada train_custom_ocr.py harus page-aware untuk real__ tanpa overlap halaman."""
    train_script = REPO_ROOT / "data-science" / "evaluation" / "train_custom_ocr.py"
    spec = importlib.util.spec_from_file_location("train_custom_ocr", train_script)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    samples = []
    targets = []
    for p_idx in range(1, 6):
        page_name = f"page_00{p_idx}"
        for cls_idx in range(4):
            samples.append((f"train/{cls_idx}/real__{page_name}__bright__r0{cls_idx}_item.png", cls_idx))
            targets.append(cls_idx)
    for cls_idx in range(4):
        for k in range(10):
            samples.append((f"train/{cls_idx}/synth__{k:04d}.png", cls_idx))
            targets.append(cls_idx)

    dummy_ds = SimpleNamespace(samples=samples, targets=targets, classes=["1", "MA", "MB", "MP"])
    train_idx, val_idx = mod.split_train_val_indices(dummy_ds, val_ratio=0.20, seed=42)

    assert set(train_idx).isdisjoint(set(val_idx))
    assert len(train_idx) + len(val_idx) == len(samples)

    train_pages = {Path(samples[i][0]).name.split("__")[1] for i in train_idx if Path(samples[i][0]).name.startswith("real__")}
    val_pages = {Path(samples[i][0]).name.split("__")[1] for i in val_idx if Path(samples[i][0]).name.startswith("real__")}
    assert train_pages and val_pages
    assert train_pages.isdisjoint(val_pages)
