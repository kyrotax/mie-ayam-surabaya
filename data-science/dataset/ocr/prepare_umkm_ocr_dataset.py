"""
Dataset Preparation Pipeline Fase 3 — Custom OCR UMKM Mie Ayam Surabaya.

Menyusun dataset train/test bebas kebocoran data (page-level split):
1. Held-out REAL TEST pages : page_003, page_005, page_009 (sesuai split tim DS)
2. DEV / TRAIN pages       : page_001, 002, 004, 006, 007, 008, 010, 011, 012
3. Melakukan bootstrap Stage-0 (hanya font tulisan tangan umum) + Monotone Dynamic Programming
   untuk menyelaraskan baris segmentasi ke _label.txt dan mengekstrak crop nyata (qty & item).
4. Menggabungkan crop nyata (DEV) + domain randomization 12 font tulisan tangan & distorsi elastis
   di TRAIN agar model OCR tidak overfitting ke tulisan 12 halaman saja.
5. Menambahkan evaluasi UNSEEN TEST (4 font baru yang tidak pernah dipakai di train) pada seluruh
   13 kelas resmi (termasuk 4, 5, air mineral) sebagai benchmark generalisasi.
"""

import json
import math
import os
import random
import re
import shutil
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms

ROOT_DIR = Path(__file__).resolve().parents[3]
ML_DIR = ROOT_DIR / "ml"
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.pipeline.preprocess import (  # noqa: E402
    normalize_crop_for_ocr,
    segment_left_column_rows,
    split_row_qty_and_item_bboxes,
)

RAW_UMKM_DIR = ROOT_DIR / "data-science" / "dataset" / "raw" / "DATASET_TULIS"
OCR_DATASET_DIR = ROOT_DIR / "data-science" / "dataset" / "ocr"
TRAIN_DIR = OCR_DATASET_DIR / "train"
TEST_DIR = OCR_DATASET_DIR / "test"
SYNTH_BOOT_DIR = OCR_DATASET_DIR / "_stage0_synth"

# 13 kelas resmi aktif (tanpa BKS/PGR yang sudah dihapus, fokus kolom kiri menu + qty)
CLASSES = [
    "1", "2", "3", "4", "5",
    "MA", "MB", "MK", "MP",
    "air mineral", "es teh", "es teler", "teh hangat",
]

TEST_PAGES = {"page_003", "page_005", "page_009"}

# Split font ketat agar generalisasi diuji pada gaya tulisan yang belum pernah dilihat model
TRAIN_FONTS = [
    r"C:\Windows\Fonts\Inkfree.ttf",
    r"C:\Windows\Fonts\segoepr.ttf",
    r"C:\Windows\Fonts\segoeprb.ttf",
    r"C:\Windows\Fonts\segoesc.ttf",
    r"C:\Windows\Fonts\segoescb.ttf",
    r"C:\Windows\Fonts\mvboli.ttf",
    r"C:\Windows\Fonts\comic.ttf",
    r"C:\Windows\Fonts\comicbd.ttf",
    r"C:\Windows\Fonts\PRISTINA.TTF",
    r"C:\Windows\Fonts\MISTRAL.TTF",
    r"C:\Windows\Fonts\calibri.ttf",
    r"C:\Windows\Fonts\arial.ttf",
]
UNSEEN_TEST_FONTS = [
    r"C:\Windows\Fonts\BRADHITC.TTF",
    r"C:\Windows\Fonts\ITCKRIST.TTF",
    r"C:\Windows\Fonts\Gabriola.ttf",
    r"C:\Windows\Fonts\times.ttf",
]

VALID_TRAIN_FONTS = [f for f in TRAIN_FONTS if os.path.exists(f)]
VALID_TEST_FONTS = [f for f in UNSEEN_TEST_FONTS if os.path.exists(f)]

TEXT_VARIANTS: Dict[str, List[str]] = {
    "1": ["1"],
    "2": ["2"],
    "3": ["3"],
    "4": ["4"],
    "5": ["5"],
    "MA": ["MA", "Ma", "ma"],
    "MB": ["MB", "Mb", "mb"],
    "MK": ["MK", "Mk", "mk"],
    "MP": ["MP", "Mp", "mp"],
    "es teh": ["Es Teh", "Es teh", "es teh", "EsTeh", "Esteh", "ES TEH"],
    "teh hangat": ["Teh Hangat", "Teh hangat", "teh hangat", "TehHangat"],
    "es teler": ["Es Teler", "Es teler", "es teler", "EsTeler"],
    "air mineral": ["Air Mineral", "Air mineral", "air mineral", "AirMineral"],
}

INK_COLORS = [
    (18, 28, 78),
    (22, 22, 28),
    (38, 48, 92),
    (45, 45, 55),
    (12, 18, 52),
]

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)


def normalize_gt_item(item_raw: str) -> Optional[str]:
    key = re.sub(r"\s+", " ", item_raw.strip().lower())
    mapping = {
        "ma": "MA",
        "mb": "MB",
        "mk": "MK",
        "mp": "MP",
        "es teh": "es teh",
        "esteh": "es teh",
        "teh hangat": "teh hangat",
        "es teler": "es teler",
        "air mineral": "air mineral",
    }
    return mapping.get(key)


def parse_label_file(label_path: Path) -> List[Tuple[str, str]]:
    """Membaca baris pasangan (qty, menu_class) dari *_label.txt dan membuang baris TOTAL."""
    pairs: List[Tuple[str, str]] = []
    with open(label_path, "r", encoding="utf-8", errors="replace") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.upper().startswith("TOTAL:"):
                continue
            m = re.match(r"^(\d+)\s+(.+)$", line)
            if not m:
                continue
            qty_str, item_str = m.group(1), m.group(2)
            norm_item = normalize_gt_item(item_str)
            if qty_str in {"1", "2", "3", "4", "5"} and norm_item in CLASSES:
                pairs.append((qty_str, norm_item))
    return pairs


def _apply_elastic_handwriting_warp(gray: np.ndarray) -> np.ndarray:
    """Memberikan distorsi elastis halus & slant tulisan tangan manusia."""
    h, w = gray.shape[:2]
    # Slant shear
    shear = random.uniform(-0.18, 0.18)
    M_shear = np.float32([[1.0, shear, -shear * h * 0.5], [0.0, 1.0, 0.0]])
    warped = cv2.warpAffine(gray, M_shear, (w, h), borderValue=250, flags=cv2.INTER_LINEAR)

    # Smooth sinusoidal stroke wave (handwriting irregularity)
    amp_x = random.uniform(0.6, 1.8)
    amp_y = random.uniform(0.6, 1.6)
    freq_x = random.uniform(0.05, 0.12)
    freq_y = random.uniform(0.06, 0.14)
    phase_x = random.uniform(0, 2 * math.pi)
    phase_y = random.uniform(0, 2 * math.pi)

    yy, xx = np.indices((h, w), dtype=np.float32)
    map_x = xx + amp_x * np.sin(yy * freq_y + phase_y)
    map_y = yy + amp_y * np.sin(xx * freq_x + phase_x)
    elastic = cv2.remap(warped, map_x, map_y, interpolation=cv2.INTER_LINEAR, borderValue=250)
    return elastic


def render_generalized_handwriting_crop(cls_name: str, font_pool: List[str]) -> Image.Image:
    """Merender gambar sintetis tulisan tangan realistis dan memprosesnya lewat normalize_crop_for_ocr."""
    text = random.choice(TEXT_VARIANTS[cls_name])
    canvas_w = max(90, len(text) * 28 + 36)
    canvas_h = 74
    bg_val = random.randint(230, 252)
    bg_color = (bg_val, bg_val - random.randint(0, 6), bg_val - random.randint(2, 12))
    img = Image.new("RGB", (canvas_w, canvas_h), color=bg_color)
    draw = ImageDraw.Draw(img)

    # Garis buku tulis opsional di bawah/tengah huruf
    if random.random() > 0.35:
        line_y = random.randint(canvas_h - 24, canvas_h - 10)
        lc = random.randint(175, 215)
        draw.line([(0, line_y), (canvas_w, line_y)], fill=(lc, lc + 5, lc + 12), width=random.choice([1, 1, 2]))

    font_path = random.choice(font_pool) if font_pool else None
    font_size = random.randint(28, 38) if len(text) <= 4 else random.randint(24, 32)
    try:
        font = ImageFont.truetype(font_path, font_size) if font_path else ImageFont.load_default()
    except Exception:
        font = ImageFont.load_default()

    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = max(6, (canvas_w - tw) // 2 + random.randint(-4, 4))
    y = max(4, (canvas_h - th) // 2 - bbox[1] + random.randint(-3, 3))
    ink = random.choice(INK_COLORS)
    draw.text((x, y), text, font=font, fill=ink)
    if random.random() > 0.45:
        draw.text((x + 1, y), text, font=font, fill=ink)

    # Rotasi ringan + gradient bayangan
    angle = random.uniform(-6.5, 6.5)
    img = img.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=bg_color)

    arr_bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(arr_bgr, cv2.COLOR_BGR2GRAY)
    gray = _apply_elastic_handwriting_warp(gray)

    # Simulasi ketebalan pulpen tipis / tebal
    op = random.random()
    if op < 0.28:
        gray = cv2.erode(gray, np.ones((2, 2), np.uint8), iterations=1)
    elif op < 0.50:
        gray = cv2.dilate(gray, np.ones((2, 2), np.uint8), iterations=1)

    # Tight crop mengelilingi tulisan + margin acak seperti output OpenCV segmenter
    dark_ys, dark_xs = np.where(gray < bg_val - 25)
    if dark_xs.size > 10:
        pad_x = random.randint(2, 8)
        pad_y = random.randint(2, 8)
        x1 = max(0, int(dark_xs.min()) - pad_x)
        x2 = min(gray.shape[1], int(dark_xs.max()) + pad_x + 1)
        y1 = max(0, int(dark_ys.min()) - pad_y)
        y2 = min(gray.shape[0], int(dark_ys.max()) + pad_y + 1)
        gray = gray[y1:y2, x1:x2]

    # Simulasi blur kamera + kompresi WhatsApp (resolusi rendah 14-22px) + noise + shadow
    if random.random() < 0.30:
        cur_h, cur_w = gray.shape[:2]
        if cur_h > 18:
            target_h = random.randint(14, 22)
            target_w = max(6, int(round(cur_w * (target_h / float(cur_h)))))
            small = cv2.resize(gray, (target_w, target_h), interpolation=cv2.INTER_AREA)
            _, enc = cv2.imencode(".jpg", small, [int(cv2.IMWRITE_JPEG_QUALITY), random.randint(55, 85)])
            gray = cv2.imdecode(enc, cv2.IMREAD_GRAYSCALE)
    if random.random() > 0.45:
        gray = cv2.GaussianBlur(gray, (3, 3), sigmaX=random.uniform(0.3, 0.9))
    if random.random() > 0.35:
        gh, gw = gray.shape[:2]
        grad = np.linspace(random.uniform(0.65, 1.0), random.uniform(0.65, 1.0), gw, dtype=np.float32)
        gray = np.clip(gray.astype(np.float32) * grad[None, :], 0, 255).astype(np.uint8)
    noise = np.random.normal(0, random.uniform(1.0, 5.0), gray.shape).astype(np.float32)
    gray = np.clip(gray.astype(np.float32) + noise, 0, 255).astype(np.uint8)

    bgr_final = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
    return normalize_crop_for_ocr(bgr_final)


def load_mnist_digit_samples(per_digit: int = 120) -> Dict[str, List[Image.Image]]:
    """
    Mengambil sampel tulisan tangan manusia nyata untuk angka '1'..'5' dari MNIST,
    lalu merendernya di atas kertas bergaris/kompresi ringan agar kuat di tulisan kecil/miring.
    """
    result: Dict[str, List[Image.Image]] = {str(d): [] for d in range(1, 6)}
    try:
        mnist_root = OCR_DATASET_DIR / "_mnist_cache"
        ds = datasets.MNIST(root=str(mnist_root), train=True, download=True)
        by_label: Dict[int, List[np.ndarray]] = {d: [] for d in range(1, 6)}
        for img_pil, lbl in ds:
            if lbl in by_label and len(by_label[lbl]) < per_digit * 2:
                by_label[lbl].append(np.array(img_pil, dtype=np.uint8))
            if all(len(v) >= per_digit * 2 for v in by_label.values()):
                break

        for d in range(1, 6):
            cands = by_label[d]
            random.shuffle(cands)
            for arr in cands[:per_digit]:
                # MNIST putih di atas hitam -> balik menjadi tinta gelap di atas kertas terang
                inv = 255 - arr
                # Crop ketat digit MNIST + variasi skala aspek sempit/lebar
                ys, xs = np.where(inv < 210)
                if xs.size > 8:
                    inv = inv[max(0, ys.min() - 1) : min(28, ys.max() + 2), max(0, xs.min() - 1) : min(28, xs.max() + 2)]
                new_h = random.randint(16, 36)
                squeeze = random.uniform(0.75, 1.15)
                new_w = max(6, int(round(inv.shape[1] * (new_h / float(max(1, inv.shape[0]))) * squeeze)))
                digit = cv2.resize(inv, (new_w, new_h), interpolation=cv2.INTER_AREA)
                # Tambahkan garis buku tipis sesekali
                if random.random() > 0.5:
                    ly = random.randint(max(0, new_h - 6), new_h - 1)
                    digit[ly : ly + 1, :] = np.minimum(digit[ly : ly + 1, :], random.randint(145, 195))
                bgr = cv2.cvtColor(digit, cv2.COLOR_GRAY2BGR)
                result[str(d)].append(normalize_crop_for_ocr(bgr))
        if mnist_root.exists():
            shutil.rmtree(mnist_root, ignore_errors=True)
    except Exception as exc:
        print(f"   [Info] Skip MNIST digit enrichment ({exc}), lanjut dengan font + data UMKM.")
    return result


def train_stage0_bootstrap_model() -> Tuple[nn.Module, List[str]]:
    """
    Melatih classifier Stage-0 cepat HANYA dari font sintetis generalisasi (tanpa menyentuh
    DATASET_TULIS) untuk membantu DP alignment baris nota terhadap _label.txt.
    """
    if SYNTH_BOOT_DIR.exists():
        shutil.rmtree(SYNTH_BOOT_DIR)
    for cls in CLASSES:
        cdir = SYNTH_BOOT_DIR / cls
        cdir.mkdir(parents=True, exist_ok=True)
        for idx in range(70):
            pil = render_generalized_handwriting_crop(cls, VALID_TRAIN_FONTS)
            pil.save(cdir / f"s0_{idx:03d}.png")

    tfm = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])
    ds = datasets.ImageFolder(str(SYNTH_BOOT_DIR), transform=tfm)
    loader = DataLoader(ds, batch_size=32, shuffle=True)

    model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
    model.fc = nn.Sequential(nn.Dropout(0.3), nn.Linear(model.fc.in_features, len(ds.classes)))
    criterion = nn.CrossEntropyLoss()
    optimizer = optim.Adam(model.parameters(), lr=0.0008)

    model.train()
    for epoch in range(4):
        for imgs, lbls in loader:
            optimizer.zero_grad()
            loss = criterion(model(imgs), lbls)
            loss.backward()
            optimizer.step()

    model.eval()
    return model, ds.classes


def _is_clean_stroke_crop(crop_bgr: np.ndarray, min_largest_h: int = 11) -> bool:
    """Memastikan crop benar-benar berisi goresan pena yang jelas, bukan bintik meja/karpet."""
    if crop_bgr is None or crop_bgr.size == 0:
        return False
    h, w = crop_bgr.shape[:2]
    if h < 10 or w < 4:
        return False
    gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY) if len(crop_bgr.shape) == 3 else crop_bgr
    bg = cv2.GaussianBlur(gray, (max(15, (max(h, w) // 2) | 1), max(15, (max(h, w) // 2) | 1)), 0)
    diff = cv2.subtract(bg, gray)
    ink = (diff > 22).astype(np.uint8) * 255
    n_cc, _, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    if n_cc <= 1:
        return False
    areas = stats[1:, cv2.CC_STAT_AREA]
    heights = stats[1:, cv2.CC_STAT_HEIGHT]
    max_h = int(heights.max())
    max_area = int(areas.max())
    if max_h < min_largest_h or max_area < 22:
        return False
    tiny_frac = float(np.sum(areas < 12)) / float(len(areas))
    if len(areas) >= 10 and tiny_frac > 0.70 and max_area < 80:
        return False
    return True


def _crop_padded(img: np.ndarray, bbox: List[int], pad: int = 4) -> np.ndarray:
    h_img, w_img = img.shape[:2]
    bx, by, bw, bh = bbox
    x1 = max(0, bx - pad)
    y1 = max(0, by - pad)
    x2 = min(w_img, bx + bw + pad)
    y2 = min(h_img, by + bh + pad)
    return img[y1:y2, x1:x2]


def _score_row_probs(
    model: nn.Module,
    class_to_idx: Dict[str, int],
    tfm: transforms.Compose,
    img: np.ndarray,
    rows: List[Dict],
) -> Tuple[List[np.ndarray], List[Tuple[Optional[List[int]], List[int]]]]:
    """Menghitung distribusi log-probabilitas kelas (item & qty) untuk tiap baris terdeteksi."""
    pairs_bbox = [split_row_qty_and_item_bboxes(img, r) for r in rows]
    tensors = []
    for _, item_box in pairs_bbox:
        crop = _crop_padded(img, item_box, pad=4)
        pil = normalize_crop_for_ocr(crop)
        tensors.append(tfm(pil))
    if not tensors:
        return [], pairs_bbox
    batch = torch.stack(tensors, dim=0)
    with torch.no_grad():
        probs = torch.softmax(model(batch), dim=1).numpy()
    return [np.log(np.clip(p, 1e-6, 1.0)) for p in probs], pairs_bbox


def _dp_align_rows_to_gt(
    row_log_probs: List[np.ndarray],
    rows: List[Dict],
    gt_pairs: List[Tuple[str, str]],
    class_to_idx: Dict[str, int],
    img_height: int,
) -> List[Tuple[int, int]]:
    """
    Monotone sequence alignment antara N baris segmentasi terdeteksi dan M baris ground truth.
    Mengembalikan daftar (det_idx, gt_idx) yang paling konsisten secara urutan & kemiripan Stage-0.
    """
    n_det = len(rows)
    n_gt = len(gt_pairs)
    if n_det == 0 or n_gt == 0:
        return []
    if n_det == n_gt:
        return [(i, i) for i in range(n_det)]

    # Penalti skip noise row vs miss ground truth line
    skip_det_cost = -1.6
    skip_gt_cost = -3.8
    neg_inf = -1e9
    dp = np.full((n_det + 1, n_gt + 1), neg_inf, dtype=np.float64)
    back = np.zeros((n_det + 1, n_gt + 1), dtype=np.int8)  # 1: match, 2: skip det, 3: skip gt
    dp[0, 0] = 0.0
    for i in range(1, n_det + 1):
        dp[i, 0] = dp[i - 1, 0] + skip_det_cost
        back[i, 0] = 2
    for j in range(1, n_gt + 1):
        dp[0, j] = dp[0, j - 1] + skip_gt_cost
        back[0, j] = 3

    for i in range(1, n_det + 1):
        ry = rows[i - 1]["row_bbox"][1] + rows[i - 1]["row_bbox"][3] * 0.5
        rel_y_det = ry / max(1.0, float(img_height))
        for j in range(1, n_gt + 1):
            _, gt_item = gt_pairs[j - 1]
            c_idx = class_to_idx[gt_item]
            match_ll = float(row_log_probs[i - 1][c_idx])
            rel_y_gt = (j - 0.5) / float(n_gt)
            pos_pen = -2.0 * abs(rel_y_det - rel_y_gt)
            cand_match = dp[i - 1, j - 1] + match_ll + pos_pen
            cand_skip_det = dp[i - 1, j] + skip_det_cost
            cand_skip_gt = dp[i, j - 1] + skip_gt_cost

            if cand_match >= cand_skip_det and cand_match >= cand_skip_gt:
                dp[i, j] = cand_match
                back[i, j] = 1
            elif cand_skip_det >= cand_skip_gt:
                dp[i, j] = cand_skip_det
                back[i, j] = 2
            else:
                dp[i, j] = cand_skip_gt
                back[i, j] = 3

    aligned: List[Tuple[int, int]] = []
    i, j = n_det, n_gt
    while i > 0 or j > 0:
        b = back[i, j]
        if b == 1:
            aligned.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif b == 2:
            i -= 1
        else:
            j -= 1
    aligned.reverse()
    return aligned


def main():
    print("=" * 64)
    print("PREPARING GENERALIZED UMKM + HANDWRITING OCR DATASET (13 KELAS)")
    print("=" * 64)

    for target in (TRAIN_DIR, TEST_DIR):
        if target.exists():
            shutil.rmtree(target)
        for cls in CLASSES:
            (target / cls).mkdir(parents=True, exist_ok=True)

    print("[1/4] Training Stage-0 General Handwriting Bootstrap (hanya synthetic train fonts)...")
    s0_model, s0_classes = train_stage0_bootstrap_model()
    class_to_idx = {c: idx for idx, c in enumerate(s0_classes)}
    tfm = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    print("[2/4] Mengekstrak crop nyata terverifikasi dari DATASET_TULIS (page-level split)...")
    counts_real_train = {c: 0 for c in CLASSES}
    counts_real_test = {c: 0 for c in CLASSES}

    for page_dir in sorted(RAW_UMKM_DIR.glob("page_*")):
        if not page_dir.is_dir():
            continue
        page_id = page_dir.name
        label_files = list(page_dir.glob("*_label.txt"))
        if not label_files:
            continue
        gt_pairs = parse_label_file(label_files[0])
        if not gt_pairs:
            continue

        is_test_page = page_id in TEST_PAGES
        out_root = TEST_DIR if is_test_page else TRAIN_DIR
        counter = counts_real_test if is_test_page else counts_real_train

        img_files = sorted(
            f for f in page_dir.iterdir()
            if f.suffix.lower() in {".jpg", ".jpeg", ".png", ".heic"}
        )
        for img_path in img_files:
            # Skip rotated / extreme angle / zoom_out saat ekstraksi crop agar tidak ada baris menyatu vertikal / bergeser
            lname = img_path.name.lower()
            if any(tag in lname for tag in ("rotate", "zoom_out", "side_angle", "left_angle", "right_angle")):
                continue
            with open(img_path, "rb") as fh:
                img, rows = segment_left_column_rows(fh.read())
            if img is None or not rows:
                continue
            max_diff = 0 if is_test_page else max(2, int(len(gt_pairs) * 0.08))
            if abs(len(rows) - len(gt_pairs)) > max_diff:
                continue

            row_heights = [r["row_bbox"][3] for r in rows]
            med_rh = float(np.median(row_heights)) if row_heights else 28.0
            row_lps, split_bboxes = _score_row_probs(s0_model, class_to_idx, tfm, img, rows)
            aligned = _dp_align_rows_to_gt(row_lps, rows, gt_pairs, class_to_idx, img.shape[0])
            if not aligned:
                continue

            # Page-level alignment sanity check: tolak halaman jika banyak baris bergeser (mis. 1 noise box di atas + 1 missed di bawah)
            menu_indices = [class_to_idx[c] for c in CLASSES if c not in {"1", "2", "3", "4", "5"}]
            s0_hits = 0
            for det_idx, gt_idx in aligned:
                _, gt_item = gt_pairs[gt_idx]
                best_menu_idx = max(menu_indices, key=lambda idx: float(row_lps[det_idx][idx]))
                if best_menu_idx == class_to_idx[gt_item]:
                    s0_hits += 1
            if (s0_hits / float(len(aligned))) < 0.55:
                print(f"   [Skip shifted page] {img_path.name}: Stage-0 page agreement {s0_hits}/{len(aligned)}")
                continue

            stem = img_path.stem
            for det_idx, gt_idx in aligned:
                # Tolak baris gabungan multi-baris vertikal atau terlalu lebar masuk kolom harga
                r_box = rows[det_idx]["row_bbox"]
                if r_box[3] > med_rh * 1.40 or r_box[2] > img.shape[1] * 0.55:
                    continue
                gt_qty, gt_item = gt_pairs[gt_idx]
                qty_bbox, item_bbox = split_bboxes[det_idx]
                if len(rows) != len(gt_pairs):
                    prob_item = math.exp(float(row_lps[det_idx][class_to_idx[gt_item]]))
                    if prob_item < 0.45:
                        continue

                item_crop = _crop_padded(img, item_bbox, pad=4)
                if _is_clean_stroke_crop(item_crop, min_largest_h=12) and item_crop.shape[1] >= 12:
                    pil_item = normalize_crop_for_ocr(item_crop)
                    pil_item.save(out_root / gt_item / f"real__{page_id}__{stem}__r{det_idx:02d}_item.png")
                    counter[gt_item] += 1

                if qty_bbox is not None and (qty_bbox[2] <= qty_bbox[3] * 1.45):
                    qty_crop = _crop_padded(img, qty_bbox, pad=3)
                    if _is_clean_stroke_crop(qty_crop, min_largest_h=10):
                        pil_qty = normalize_crop_for_ocr(qty_crop)
                        pil_qty.save(out_root / gt_qty / f"real__{page_id}__{stem}__r{det_idx:02d}_qty.png")
                        counter[gt_qty] += 1

    print("   Real TRAIN crops per class:", counts_real_train)
    print("   Real TEST  crops per class:", counts_real_test)

    print("[3/4] Menyeimbangkan TRAIN dengan domain randomization multi-font, kompresi rendah, & angka MNIST...")
    mnist_digits = load_mnist_digit_samples(per_digit=120)
    target_train_per_class = 360
    for cls in CLASSES:
        cdir = TRAIN_DIR / cls
        mnist_list = mnist_digits.get(cls, [])
        for idx, pil_m in enumerate(mnist_list):
            pil_m.save(cdir / f"mnist__{idx:04d}.png")
        existing = counts_real_train[cls] + len(mnist_list)
        synth_needed = max(180, target_train_per_class - existing)
        for idx in range(synth_needed):
            pil = render_generalized_handwriting_crop(cls, VALID_TRAIN_FONTS)
            pil.save(cdir / f"synth__{idx:04d}.png")

    print("[4/4] Menambahkan subset UNSEEN-FONT ke TEST (uji generalisasi tulisan baru di semua 13 kelas)...")
    for cls in CLASSES:
        cdir = TEST_DIR / cls
        for idx in range(35):
            pil = render_generalized_handwriting_crop(cls, VALID_TEST_FONTS)
            pil.save(cdir / f"unseen__{idx:03d}.png")

    if SYNTH_BOOT_DIR.exists():
        shutil.rmtree(SYNTH_BOOT_DIR)

    summary = {
        "classes": CLASSES,
        "test_pages": sorted(TEST_PAGES),
        "real_train_counts": counts_real_train,
        "real_test_counts": counts_real_test,
        "total_train_per_class": {c: len(list((TRAIN_DIR / c).glob("*.png"))) for c in CLASSES},
        "total_test_per_class": {c: len(list((TEST_DIR / c).glob("*.png"))) for c in CLASSES},
    }
    print("\nRINGKASAN DATASET:")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
