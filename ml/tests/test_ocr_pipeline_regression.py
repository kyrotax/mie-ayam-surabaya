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
from app.matching.matcher import match_items
from app.ocr.ocr_service import get_ocr_service
from app.pipeline.postprocess import postprocess_extraction
from app.pipeline.preprocess import _deskew_if_tilted, segment_left_column_rows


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


def test_neutral_shadowed_spiral_sheet_isolation_and_postprocess():
    """
    Foto nota spiral berlatar netral gelap/bayangan dengan garis nat keramik, kawat spiral atas,
    kurung kurawal '}', dan harga kanan tetap mengekstrak 1 MA, 1 MP, 1 MB (total Rp70.000).
    """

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

    assert recap["engine_used"] == "custom_ocr_local"
    assert [(it["menu_code"], it["qty"], it["matched"]) for it in recap["items"]] == [
        ("MA", 1, True),
        ("MP", 1, True),
        ("MB", 1, True),
    ]
    assert recap["grand_total"] == 70000
    assert recap["perlu_tinjauan_manual"] is False


def test_warm_shadow_on_full_page_does_not_erase_valid_rows():
    """Bayangan hangat mulus di sisi kiri kertas tidak boleh terhapus oleh filter background bertekstur."""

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


def _load_prepare_dataset_module():
    prep_script = REPO_ROOT / "data-science" / "dataset" / "ocr" / "prepare_umkm_ocr_dataset.py"
    spec = importlib.util.spec_from_file_location("prepare_umkm_ocr_dataset", prep_script)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_prepare_dataset_split_disjoint_and_row_cleaning():
    """prepare_umkm_ocr_dataset.py wajib bebas overlap halaman, membuang kotak centang/harga, dan DP tahan noise."""
    mod = _load_prepare_dataset_module()

    assert mod.TRAIN_PAGES.isdisjoint(mod.VAL_PAGES)
    assert mod.TRAIN_PAGES.isdisjoint(mod.TEST_PAGES)
    assert mod.VAL_PAGES.isdisjoint(mod.TEST_PAGES)
    assert len(mod.TRAIN_PAGES | mod.VAL_PAGES | mod.TEST_PAGES) == 19
    assert {"page_016", "page_018"}.issubset(mod.TRAIN_PAGES)
    assert "page_017" in mod.VAL_PAGES
    assert "page_019" in mod.TEST_PAGES

    # Simulasi kotak centang kosong di kiri + teks '1 MA' + ekor harga '20' di kanan
    img = np.full((120, 420, 3), 235, dtype=np.uint8)
    cv2.rectangle(img, (20, 40), (62, 68), (50, 50, 50), 2)
    cv2.putText(img, "1 MA", (110, 66), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (30, 30, 30), 2)
    cv2.putText(img, "20", (245, 66), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (30, 30, 30), 2)

    row = {
        "row_bbox": [20, 40, 265, 32],
        "token_bboxes": [
            [20, 40, 42, 28],   # hollow checkbox
            [110, 44, 14, 24],  # '1'
            [140, 44, 42, 24],  # 'MA'
            [245, 44, 34, 24],  # '20' price tail
        ],
    }
    cleaned, unknowns = mod._clean_row_tokens(img, row, med_rh=26.0)
    assert cleaned is not None
    assert len(cleaned["token_bboxes"]) == 2
    assert cleaned["token_bboxes"][0] == [110, 44, 14, 24]
    assert cleaned["token_bboxes"][1] == [140, 44, 42, 24]
    cats = [c for c, _ in unknowns]
    assert "hollow_checkbox" in cats
    assert "price_or_brace" in cats

    # Pastikan '2 MB' lebar yang diikuti harga '60' tidak dibuang sebagai border_fragment
    img2 = np.full((120, 420, 3), 235, dtype=np.uint8)
    cv2.putText(img2, "2 MB", (80, 66), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (30, 30, 30), 2)
    cv2.putText(img2, "60", (220, 66), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (30, 30, 30), 2)
    row2 = {
        "row_bbox": [80, 42, 175, 28],
        "token_bboxes": [
            [80, 42, 72, 26],   # '2 MB'
            [220, 42, 34, 26],  # '60'
        ],
    }
    cleaned2, unknowns2 = mod._clean_row_tokens(img2, row2, med_rh=26.0)
    assert cleaned2 is not None
    assert cleaned2["token_bboxes"] == [[80, 42, 72, 26]]
    assert [c for c, _ in unknowns2] == ["price_or_brace"]

    # Simulasi N_det == N_gt (2 == 2) dengan 1 noise di atas + 1 baris bergeser: DP tidak boleh membuta [(0,0),(1,1)]
    c2i = {c: idx for idx, c in enumerate(mod.CLASSES)}
    lp_noise = np.full(len(mod.CLASSES), -4.0)
    lp_ma = np.full(len(mod.CLASSES), -5.0)
    lp_ma[c2i["MA"]] = -0.1
    fake_rows = [
        {"row_bbox": [100, 20, 40, 20], "token_bboxes": [[100, 20, 40, 20]]},
        {"row_bbox": [100, 80, 60, 25], "token_bboxes": [[100, 80, 60, 25]]},
    ]
    gt_pairs = [("1", "MA"), ("2", "MK")]
    aligned = mod._dp_align_rows_to_gt(
        [lp_noise, lp_ma],
        [None, None],
        fake_rows,
        gt_pairs,
        c2i,
        img_height=150,
    )
    assert (1, 0) in aligned
    assert (0, 0) not in aligned


def _make_sample_note_image_bytes(lines: list[str]) -> bytes:
    img = np.full((640, 480, 3), 236, dtype=np.uint8)
    for idx, txt in enumerate(lines):
        cv2.putText(img, txt, (70, 120 + idx * 64), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (25, 25, 25), 2)
    return _encode_jpg(img)


def test_prepare_dataset_routing_and_cli_override(tmp_path):
    """Routing default page_016..019 dan override --val-pages/--test-pages harus bebas leakage."""
    import pytest

    mod = _load_prepare_dataset_module()

    assert mod._page_split_name("page_016") == "train"
    assert mod._page_split_name("page_017") == "val"
    assert mod._page_split_name("page_018") == "train"
    assert mod._page_split_name("page_019") == "test"
    assert mod._page_split_name("page_020") == "train"

    parsed_val = mod.parse_page_list(["page_017,page_020", "page_022"])
    parsed_test = mod.parse_page_list(["page_019,page_021"])
    train_s, val_s, test_s = mod.resolve_split_pages(val_pages=parsed_val, test_pages=parsed_test)
    assert val_s == {"page_017", "page_020", "page_022"}
    assert test_s == {"page_019", "page_021"}
    assert train_s.isdisjoint(val_s) and train_s.isdisjoint(test_s) and val_s.isdisjoint(test_s)
    assert mod._page_split_name("page_020", val_pages=val_s, test_pages=test_s) == "val"
    assert mod._page_split_name("page_021", val_pages=val_s, test_pages=test_s) == "test"
    assert mod._page_split_name("page_016", val_pages=val_s, test_pages=test_s) == "train"

    with pytest.raises(ValueError, match="Page leakage"):
        mod.resolve_split_pages(val_pages={"page_020"}, test_pages={"page_020"})

    raw_dir = tmp_path / "DATASET_TULIS"
    p20 = raw_dir / "page_020"
    p20.mkdir(parents=True)
    (p20 / "page_020_bright.jpg").write_bytes(_make_sample_note_image_bytes(["1 MA", "2 MB"]))
    (p20 / "page_020_label.txt").write_text("1 MA\n2 MB\nTOTAL: 65\n", encoding="utf-8")

    prep_script = REPO_ROOT / "data-science" / "dataset" / "ocr" / "prepare_umkm_ocr_dataset.py"
    proc = subprocess.run(
        [
            sys.executable,
            str(prep_script),
            "--raw-dir",
            str(raw_dir),
            "--val-pages",
            "page_020",
            "--test-pages",
            "page_019",
            "--validate-only",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr + proc.stdout
    assert "page_020" in proc.stdout
    assert "split=val" in proc.stdout
    assert "STATUS VALIDASI: PASS" in proc.stdout


def test_prepare_dataset_validate_labels_detection_and_unknown_raw(tmp_path):
    """Validator mengecek kelengkapan file, typo label 13 kelas, deteksi page_016+, dan unknown_raw."""
    from collections import Counter

    mod = _load_prepare_dataset_module()
    raw_dir = tmp_path / "DATASET_TULIS"

    # page_016: valid 3 baris 1-to-1
    p16 = raw_dir / "page_016"
    p16.mkdir(parents=True)
    (p16 / "page_016_bright.jpeg").write_bytes(_make_sample_note_image_bytes(["1 MA", "2 Es Teh", "1 Air Mineral"]))
    (p16 / "page_016_label.txt").write_text("1 MA\n2 Es Teh\n1 Air Mineral\nTOTAL: 35\n", encoding="utf-8")

    # unknown_raw: foto spiral + coretan tanpa label menu
    unk_raw = raw_dir / "unknown_raw"
    unk_raw.mkdir(parents=True)
    unk_img = np.full((420, 360, 3), 232, dtype=np.uint8)
    for rx in range(60, 300, 60):
        cv2.ellipse(unk_img, (rx, 48), (12, 30), 0, 0, 360, (35, 35, 35), 3)
    cv2.putText(unk_img, "Coretan", (80, 200), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (30, 30, 30), 2)
    (unk_raw / "spiral_01.jpg").write_bytes(_encode_jpg(unk_img))

    ok_report = mod.validate_dataset_pages(raw_dir=raw_dir)
    assert ok_report["ok"] is True
    assert ok_report["pages"]["page_016"]["gt_rows"] == 3
    assert ok_report["pages"]["page_016"]["detection_checks"][0]["clean_rows"] == 3
    assert ok_report["pages"]["page_016"]["detection_checks"][0]["status"] == "1-to-1 OK"
    assert ok_report["unknown_raw"]["enabled"] is True
    assert ok_report["unknown_raw"]["valid_images"] == 1
    assert ok_report["unknown_raw"]["candidate_crops"] >= 1

    # Panen unknown_raw ke folder sementara
    out_unk = tmp_path / "_unknown_candidates"
    out_unk.mkdir()
    unk_counter = Counter()
    unk_audit = mod._harvest_unknown_raw_dir(unk_raw, out_unk, unk_counter, dry_run=False)
    assert unk_audit["enabled"] is True
    assert unk_audit["images"][0]["crops"] >= 1
    assert len(list(out_unk.glob("unknown_raw_*.png"))) >= 1

    # Tambah page_017 dengan typo menu & qty > 5, serta page_018 tanpa label -> harus gagal jelas
    p17 = raw_dir / "page_017"
    p17.mkdir()
    (p17 / "page_017_bright.jpg").write_bytes(_make_sample_note_image_bytes(["2 MA"]))
    (p17 / "page_017_label.txt").write_text("2 Es Jeruk\n6 MA\n", encoding="utf-8")

    p18 = raw_dir / "page_018"
    p18.mkdir()
    (p18 / "page_018_bright.jpg").write_bytes(_make_sample_note_image_bytes(["1 MP"]))

    bad_report = mod.validate_dataset_pages(raw_dir=raw_dir)
    assert bad_report["ok"] is False
    joined_errors = "\n".join(bad_report["errors"])
    assert "Es Jeruk" in joined_errors
    assert "Qty '6'" in joined_errors
    assert "page_018" in joined_errors and "*_label.txt" in joined_errors


def test_deskew_preserves_upright_and_rectifies_tilted_and_perspective_notes():
    """Foto tegak wajib identik 100%, sedangkan nota miring (8°) & perspektif diluruskan aman."""

    w, h = 720, 1080
    upright = np.full((h, w, 3), 238, dtype=np.uint8)
    for y_rule in range(120, h - 80, 60):
        cv2.line(upright, (40, y_rule), (w - 40, y_rule), (175, 180, 188), 1)
    font = cv2.FONT_HERSHEY_SIMPLEX
    cv2.putText(upright, "1 MA", (110, 232), font, 1.0, (25, 25, 25), 2)
    cv2.putText(upright, "1 MP", (110, 292), font, 1.0, (25, 25, 25), 2)
    cv2.putText(upright, "1 MB", (110, 352), font, 1.0, (25, 25, 25), 2)

    out_upright = _deskew_if_tilted(upright)
    assert out_upright.shape == upright.shape
    assert np.array_equal(out_upright, upright)

    # Putar nota -8° (miring nyata) lalu pastikan deskew meluruskan & tetap terbaca Rp70.000
    mat = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), -8.0, 1.0)
    tilted = cv2.warpAffine(upright, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    deskewed = _deskew_if_tilted(tilted)
    assert not np.array_equal(deskewed, tilted)

    tilted_bytes = _encode_jpg(tilted)
    _, rows = segment_left_column_rows(tilted_bytes)
    assert len(rows) == 3

    ocr = get_ocr_service()
    extracted = ocr.extract_raw_rows(tilted_bytes)
    recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
    assert [(it["menu_code"], it["qty"], it["matched"]) for it in recap["items"]] == [
        ("MA", 1, True),
        ("MP", 1, True),
        ("MB", 1, True),
    ]
    assert recap["grand_total"] == 70000


def test_unknown_class_pre_masking_and_non_menu_rejection():
    """Kelas ke-14 'unknown' dicek sebelum filtering indeks & menolak catatan non-menu tanpa tagihan palsu."""
    import json
    import torch

    classes_json = json.loads((ML_DIR / "app" / "ocr" / "ocr_classes.json").read_text(encoding="utf-8"))
    expected_classes = [
        "1", "2", "3", "4", "5",
        "MA", "MB", "MK", "MP",
        "air mineral", "es teh", "es teler", "teh hangat",
        "unknown",
    ]
    assert classes_json["classes"] == expected_classes

    ocr = get_ocr_service()
    assert ocr.classes == expected_classes
    assert ocr.num_classes == 14
    assert ocr._unknown_idx == 13
    assert ocr._unknown_idx not in ocr._menu_indices
    assert ocr._unknown_idx not in ocr._qty_indices

    # Simulasi logit dominan pada kelas 'unknown' sebelum filtering _menu_indices
    orig_model = ocr.model
    try:
        class _UnknownWinningModel(torch.nn.Module):
            def forward(self, x):
                logits = torch.zeros((x.shape[0], ocr.num_classes), dtype=torch.float32)
                logits[:, ocr._unknown_idx] = 3.2
                logits[:, ocr._menu_indices[0]] = 1.8
                return logits

        ocr.model = _UnknownWinningModel()
        crop = Image.new("RGB", (128, 64), color=(240, 240, 240))
        arr = np.array(crop)
        cv2.putText(arr, "Bungkus", (10, 42), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (25, 25, 25), 2)
        pil_c = Image.fromarray(arr)

        lbl_menu, conf_menu = ocr.predict_crop(pil_c, allowed_indices=ocr._menu_indices)
        assert lbl_menu == ""
        assert conf_menu == 0.0

        lbl_all, conf_all = ocr.predict_crop(pil_c)
        assert lbl_all == "unknown"
        assert conf_all > 0.50
    finally:
        ocr.model = orig_model

    # End-to-end catatan non-menu (Bungkus, Pedas, Tanpa Sawi, Qris, Lunas, Catatan, Selesai) -> 0 matched menu
    note = np.full((960, 640, 3), 236, dtype=np.uint8)
    for y_rule in range(90, 900, 75):
        cv2.line(note, (20, y_rule), (620, y_rule), (170, 175, 180), 1)
    for idx, word in enumerate(["Bungkus", "Pedas", "Tanpa Sawi", "Qris", "Lunas", "Catatan", "Selesai"]):
        y_pos = 148 + idx * 75
        cv2.rectangle(note, (35, y_pos - 26), (75, y_pos - 2), (80, 80, 80), 2)
        cv2.putText(note, word, (125, y_pos), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (25, 25, 25), 2)

    extracted = ocr.extract_raw_rows(_encode_jpg(note))
    recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
    assert [it for it in recap["items"] if it["matched"]] == []
    assert recap["grand_total"] == 0

    # Defense-in-depth di matcher: token 'unknown' selalu ditolak
    matched_unk = match_items(["unknown", "1 unknown"])
    assert all(m["matched"] is False and m["subtotal"] == 0 for m in matched_unk)


def test_prepare_dataset_unknown_raw_orientation_and_sheet_split():
    """unknown_raw landscape dengan checkbox di bawah wajib terputar tegak & split sheet bebas leakage."""
    mod = _load_prepare_dataset_module()
    assert mod.ALL_CLASSES[-1] == "unknown" and len(mod.ALL_CLASSES) == 14
    assert mod._unknown_raw_split_name("unknown_01") == "train"
    assert mod._unknown_raw_split_name("unknown_02") == "train"
    assert mod._unknown_raw_split_name("unknown_05") == "val"
    assert mod._unknown_raw_split_name("unknown_03") == "test"
    assert mod._unknown_raw_split_name("unknown_04") == "test"

    # Buat foto landscape dengan checkbox kosong di tepi bawah (rotasi -90° dari portrait)
    portrait = np.full((900, 600, 3), 235, dtype=np.uint8)
    for idx in range(5):
        y = 140 + idx * 80
        cv2.rectangle(portrait, (40, y - 24), (78, y), (40, 40, 40), 2)
        cv2.putText(portrait, "Bungkus", (120, y), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (25, 25, 25), 2)
    landscape = cv2.rotate(portrait, cv2.ROTATE_90_COUNTERCLOCKWISE)
    oriented_bytes = mod._orient_unknown_raw_image(_encode_jpg(landscape))
    decoded = mod.decode_image_bytes(oriented_bytes)
    assert decoded is not None
    assert decoded.shape[0] > decoded.shape[1]


def test_wide_qty_to_item_gap_is_not_cut_off_as_right_price():
    """
    Celah lebar antara angka qty di kolom kiri dan nama menu (mis. saat margin miring
    ke kanan di baris bawah page_018) tidak boleh terpotong sebagai kolom harga kanan.
    """
    from app.pipeline.preprocess import _cluster_rows_and_tokens

    # Simulasi 4 baris dengan qty di x=200 dan nama menu di x=330 (gap=100px, origin_x=105)
    boxes = []
    for i in range(4):
        y = 200 + i * 70
        boxes.extend([
            (198, y, 28, 42),   # digit qty tunggal
            (330, y, 52, 36),   # kata pertama menu
            (395, y, 90, 36),   # kata kedua menu
            (730, y, 54, 38),   # harga kolom kanan yang wajib terpotong
        ])

    rows = _cluster_rows_and_tokens(boxes, img_width=960, col_start_x=105.0, char_h=45.0)
    assert len(rows) == 4
    for r in rows:
        assert len(r["token_bboxes"]) >= 2
        rx, _, rw, _ = r["row_bbox"]
        assert rx <= 200
        assert 480 <= rx + rw < 600  # harga kanan x=730 tetap terpotong

    page_018 = REPO_ROOT / "data-science" / "dataset" / "raw" / "DATASET_TULIS" / "page_018" / "page_018_normal.jpeg"
    if page_018.exists():
        ocr = get_ocr_service()
        extracted = ocr.extract_raw_rows(page_018.read_bytes())
        recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
        assert len(recap["items"]) == 13
        air_rows = [it for it in recap["items"] if it["menu_code"] == "air mineral"]
        assert len(air_rows) == 4
        assert any(it["qty"] == 4 and it["matched"] is True for it in air_rows)


def test_close_right_price_after_short_code_on_downscaled_spiral_note():
    """
    Pada nota spiral berdimensi kecil (mis. 787x1400 hasil kompresi browser), harga kanan '25'
    di sebelah '1 MB' tetap wajib terpotong meskipun char_h sedikit membesar akibat kompresi JPEG.
    """
    from app.pipeline.preprocess import _cluster_rows_and_tokens

    boxes = [
        (208, 527, 5, 20), (224, 522, 34, 23),
        (210, 569, 5, 22), (228, 566, 41, 25),
        (212, 620, 5, 19), (226, 616, 19, 23), (248, 613, 22, 23), (346, 616, 15, 20), (364, 613, 20, 23),
    ]
    rows = _cluster_rows_and_tokens(boxes, img_width=787, col_start_x=211.0, char_h=31.25)
    assert len(rows) == 3
    rx, _, rw, _ = rows[2]["row_bbox"]
    assert rx + rw < 280  # harga '25' di x=346 wajib terpotong

    spiral_sample = Path(
        r"C:\Users\pc\.gemini\antigravity-cli\brain\39f0f887-7632-40de-9429-cbd4208e022b\.user_uploaded\uploaded_media_1795590391287.jpg"
    )
    if spiral_sample.exists():
        import io
        with Image.open(spiral_sample) as im:
            im_rgb = im.convert("RGB")
            w, h = im_rgb.size
            resized = im_rgb.resize((round(w * 1400 / h), 1400), Image.Resampling.BILINEAR)
            buf = io.BytesIO()
            resized.save(buf, format="JPEG", quality=50)
            compressed_bytes = buf.getvalue()

        ocr = get_ocr_service()
        extracted = ocr.extract_raw_rows(compressed_bytes)
        recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
        assert [(it["menu_code"], it["qty"]) for it in recap["items"]] == [("MA", 1), ("MP", 1), ("MB", 1)]
        assert recap["grand_total"] == 70000


def test_batch_extract_raw_rows_consistent_with_predict_crop_and_single_forward(monkeypatch):
    """Batch inference pada extract_raw_rows() wajib hemat forward pass & konsisten dengan predict_crop()."""
    import torch
    from app.ocr.ocr_service import CustomOCRService, _LEGACY_TOKEN_MAP

    monkeypatch.setenv("TORCH_NUM_THREADS", "1")
    local_svc = CustomOCRService()
    assert torch.get_num_threads() == 1
    assert cv2.getNumThreads() == 1

    blank = Image.new("RGB", (128, 64), color=(245, 245, 245))
    assert local_svc._is_blank_pil_crop(blank) is True

    note_bytes = _make_sample_note_image_bytes(
        ["1 MA", "2 MP", "1 MB", "1 MK", "2 es teh", "3 air mineral"]
    )

    forward_batch_sizes = []
    orig_forward = local_svc.model.forward

    def _counting_forward(x, *args, **kwargs):
        forward_batch_sizes.append(int(x.shape[0]))
        return orig_forward(x, *args, **kwargs)

    monkeypatch.setattr(local_svc.model, "forward", _counting_forward)
    extracted = local_svc.extract_raw_rows(note_bytes, include_deskewed_image=True)

    assert extracted["valid_image"] is True
    assert len(extracted["items"]) == 6
    assert len(forward_batch_sizes) == 1
    assert forward_batch_sizes[0] > 1

    deskewed_img = extracted["_deskewed_image"]
    for item in extracted["items"]:
        qty_bbox = item["qty_bbox"]
        item_bbox = item["item_bbox"]
        assert qty_bbox is not None and item_bbox is not None

        qty_pil = local_svc._crop_bbox_pil(deskewed_img, qty_bbox, pad=3)
        assert qty_pil is not None
        assert local_svc._is_blank_pil_crop(qty_pil.convert("RGB")) is False
        qty_lbl_raw, qty_conf_single = local_svc.predict_crop(
            qty_pil, allowed_indices=local_svc._qty_indices
        )
        qty_lbl = _LEGACY_TOKEN_MAP.get(qty_lbl_raw, qty_lbl_raw)
        assert qty_lbl == str(item["predicted_qty"])
        assert round(float(qty_conf_single), 2) == item["qty_confidence"]

        item_pil = local_svc._crop_bbox_pil(deskewed_img, item_bbox, pad=4)
        assert item_pil is not None
        item_lbl_raw, item_conf_single = local_svc.predict_crop(
            item_pil, allowed_indices=local_svc._menu_indices
        )
        item_lbl = _LEGACY_TOKEN_MAP.get(item_lbl_raw, item_lbl_raw)
        assert item_lbl == item["raw_text"].split(" ", 1)[1]
        assert round(float(item_conf_single), 2) == item["item_confidence"]


def test_extract_raw_rows_blank_corrupt_and_multi_row_receipt():
    """extract_raw_rows() menangani input korup, gambar kosong, dan nota multi-baris secara konsisten."""
    ocr = get_ocr_service()

    corrupt = ocr.extract_raw_rows(b"not-an-image")
    assert corrupt["valid_image"] is False
    assert corrupt["items"] == []
    assert corrupt["raw_text"] == ""
    assert corrupt["perlu_tinjauan_manual"] is True

    blank_img = np.full((640, 480, 3), 255, dtype=np.uint8)
    blank_res = ocr.extract_raw_rows(_encode_jpg(blank_img))
    assert blank_res["valid_image"] is True
    assert blank_res["items"] == []
    assert blank_res["raw_text"] == ""
    assert blank_res["overall_confidence"] == 0.0
    assert blank_res["perlu_tinjauan_manual"] is True

    w, h = 720, 1080
    receipt = np.full((h, w, 3), 236, dtype=np.uint8)
    font = cv2.FONT_HERSHEY_SIMPLEX
    rows_text = [
        ("1 MA", "20"),
        ("2 MP", "50"),
        ("1 MB", "25"),
        ("1 MK", "30"),
        ("2 es teh", "10"),
        ("1 teh hangat", "5"),
    ]
    for idx, (left_txt, right_txt) in enumerate(rows_text):
        y_pos = 150 + idx * 80
        cv2.putText(receipt, left_txt, (90, y_pos), font, 0.95, (25, 25, 25), 2)
        cv2.putText(receipt, right_txt, (520, y_pos), font, 0.95, (25, 25, 25), 2)

    extracted = ocr.extract_raw_rows(_encode_jpg(receipt))
    assert extracted["valid_image"] is True
    assert len(extracted["items"]) == 6

    recap = postprocess_extraction(extracted["items"], extracted["raw_text"], tanggal="2026-11-30")
    assert [(it["menu_code"], it["qty"], it["matched"]) for it in recap["items"]] == [
        ("MA", 1, True),
        ("MP", 2, True),
        ("MB", 1, True),
        ("MK", 1, True),
        ("es teh", 2, True),
        ("teh hangat", 1, True),
    ]
    assert recap["grand_total"] == 140000
    assert recap["perlu_tinjauan_manual"] is False



