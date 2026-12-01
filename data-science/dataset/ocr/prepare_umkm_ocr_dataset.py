"""
Dataset Preparation Pipeline Tahap 2A — Custom OCR UMKM Mie Ayam Surabaya.

Menyusun dataset train/val/test bebas kebocoran data (page-level & device-aware split):
1. Held-out REAL TEST pages : page_003, page_005, page_009, page_013, page_019 (mencakup 13 kelas & multi-device)
2. Held-out REAL VAL pages  : page_007, page_011, page_014, page_017 (mencakup 13 kelas & multi-device)
3. DEV / TRAIN pages        : page_001, page_002, page_004, page_006, page_008, page_010, page_012, page_015, page_016, page_018
4. Memanfaatkan segmentasi ml/app/pipeline/preprocess.py, membersihkan kotak centang kosong,
   fragmen tepi, dan harga kolom kanan, lalu menjalankan bootstrap Stage-0 (font sintetis + MNIST)
   + Monotone Dynamic Programming gabungan (qty + item) dengan gerbang keamanan 1-to-1 per-crop.
5. Menginventarisasi kandidat potongan non-menu / noise / spiral / background / kotak centang ke
   `_unknown_candidates/` (termasuk foto artefak opsional dari `unknown_raw/`) sebagai persiapan kelas `unknown` pada Tahap 2B.
6. Mendukung mode `--validate-only` untuk memeriksa kelengkapan file, validitas label 13 kelas,
   dan perbandingan jumlah baris GT vs deteksi `preprocess.py` pada halaman baru (`page_016+`) sebelum panen penuh.
"""

import argparse
import json
import math
import os
import random
import re
import shutil
import sys
import tempfile
import zlib
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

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
    build_ink_mask,
    decode_image_bytes,
    normalize_crop_for_ocr,
    segment_left_column_rows,
    split_row_qty_and_item_bboxes,
)

RAW_UMKM_DIR = ROOT_DIR / "data-science" / "dataset" / "raw" / "DATASET_TULIS"
OCR_DATASET_DIR = ROOT_DIR / "data-science" / "dataset" / "ocr"

# 13 kelas menu/qty resmi + kelas ke-14 'unknown' (Tahap 2B)
CLASSES = [
    "1", "2", "3", "4", "5",
    "MA", "MB", "MK", "MP",
    "air mineral", "es teh", "es teler", "teh hangat",
]
UNKNOWN_CLASS = "unknown"
ALL_CLASSES = [*CLASSES, UNKNOWN_CLASS]
QTY_CLASSES = {"1", "2", "3", "4", "5"}
SHORT_MENU_CODES = {"MA", "MB", "MK", "MP"}
VALID_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".heic"}

# Pemisahan sheet fisik unknown_raw agar bebas kebocoran antar split
# (unknown_01/02 = lembar coretan, unknown_05 = lembar kosong+checkbox, unknown_03/04 = lembar catatan non-menu)
UNKNOWN_RAW_SHEET_SPLITS: Dict[str, str] = {
    "unknown_01": "train",
    "unknown_02": "train",
    "unknown_05": "val",
    "unknown_03": "test",
    "unknown_04": "test",
}

UNKNOWN_TEXT_VARIANTS: List[str] = [
    "Bungkus", "Dibungkus", "Makan Sini", "Bawa Pulang", "Takeaway",
    "Pedas", "Manis", "Ekstra Pedas", "Tidak Pedas", "Sedang",
    "Tanpa Sawi", "Tanpa Sayur", "Kuah Pisah", "Kuah Sendiri", "Pisah Sambal",
    "Tambah Kuah", "Lunas", "Sudah Bayar", "Belum Lunas", "QRIS", "Qris",
    "Transfer", "Cash", "Tunai", "Non Tunai", "Catatan", "Keterangan",
    "Selesai", "Antrian", "Meja 7", "Meja 12", "Subtotal", "Total",
    "Diskon", "Kembali", "Batal", "Cancel", "No. 12", "Date.", "Rp 45.000",
    "20", "25", "30", "40", "45", "50", "60", "70", "75", "80", "90",
    "100", "120", "135", "150", "200", "}", "{", "[ ]", "---",
]

# Pemisahan page-level & device-aware bebas leakage (semua 13 kelas terwakili di train/val/test)
TRAIN_PAGES = {
    "page_001", "page_002", "page_004", "page_006", "page_008",
    "page_010", "page_012", "page_015", "page_016", "page_018",
}
VAL_PAGES = {"page_007", "page_011", "page_014", "page_017"}
TEST_PAGES = {"page_003", "page_005", "page_009", "page_013", "page_019"}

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


def parse_label_file_with_errors(label_path: Path) -> Tuple[List[Tuple[str, str]], List[Dict[str, Any]]]:
    """
    Membaca baris pasangan (qty, menu_class) dari *_label.txt, mengabaikan baris kosong & TOTAL:,
    serta melaporkan baris yang melanggar format atau di luar 13 kelas resmi.
    """
    pairs: List[Tuple[str, str]] = []
    errors: List[Dict[str, Any]] = []
    with open(label_path, "r", encoding="utf-8", errors="replace") as fh:
        for line_no, raw in enumerate(fh, start=1):
            line = raw.strip()
            if not line or line.upper().startswith("TOTAL:"):
                continue
            m = re.match(r"^(\d+)\s+(.+)$", line)
            if not m:
                errors.append({
                    "line_no": line_no,
                    "line": line,
                    "reason": "Format baris tidak dikenali (harus '<qty> <menu>' atau 'TOTAL: <angka>').",
                })
                continue
            qty_str, item_str = m.group(1), m.group(2)
            norm_item = normalize_gt_item(item_str)
            if qty_str not in QTY_CLASSES:
                errors.append({
                    "line_no": line_no,
                    "line": line,
                    "reason": f"Qty '{qty_str}' di luar kelas resmi {sorted(QTY_CLASSES)}.",
                })
                continue
            if norm_item is None or norm_item not in CLASSES:
                errors.append({
                    "line_no": line_no,
                    "line": line,
                    "reason": (
                        f"Menu '{item_str}' tidak dikenal. Kelas resmi: "
                        "MA, MB, MK, MP, Air Mineral, Es Teh, Es Teler, Teh Hangat."
                    ),
                })
                continue
            pairs.append((qty_str, norm_item))
    return pairs, errors


def parse_label_file(label_path: Path) -> List[Tuple[str, str]]:
    """Membaca baris pasangan (qty, menu_class) dari *_label.txt dan membuang baris TOTAL."""
    pairs, _ = parse_label_file_with_errors(label_path)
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


def _render_handwriting_text_crop(text: str, font_pool: List[str]) -> Image.Image:
    """Merender teks tulisan tangan sintetis realistis lalu memprosesnya lewat normalize_crop_for_ocr."""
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

    angle = random.uniform(-6.5, 6.5)
    img = img.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=bg_color)

    arr_bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(arr_bgr, cv2.COLOR_BGR2GRAY)
    gray = _apply_elastic_handwriting_warp(gray)

    op = random.random()
    if op < 0.28:
        gray = cv2.erode(gray, np.ones((2, 2), np.uint8), iterations=1)
    elif op < 0.50:
        gray = cv2.dilate(gray, np.ones((2, 2), np.uint8), iterations=1)

    dark_ys, dark_xs = np.where(gray < bg_val - 25)
    if dark_xs.size > 10:
        pad_x = random.randint(2, 8)
        pad_y = random.randint(2, 8)
        x1 = max(0, int(dark_xs.min()) - pad_x)
        x2 = min(gray.shape[1], int(dark_xs.max()) + pad_x + 1)
        y1 = max(0, int(dark_ys.min()) - pad_y)
        y2 = min(gray.shape[0], int(dark_ys.max()) + pad_y + 1)
        gray = gray[y1:y2, x1:x2]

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


def render_generalized_handwriting_crop(cls_name: str, font_pool: List[str]) -> Image.Image:
    """Merender gambar sintetis tulisan tangan realistis untuk 13 kelas resmi."""
    text = random.choice(TEXT_VARIANTS[cls_name])
    return _render_handwriting_text_crop(text, font_pool)


def render_generalized_unknown_crop(font_pool: List[str]) -> Image.Image:
    """Merender variasi sintetis kelas `unknown`: kata non-menu, harga kanan, kotak centang, spiral, coretan, dan bintik."""
    mode = random.random()
    if mode < 0.62:
        text = random.choice(UNKNOWN_TEXT_VARIANTS)
        return _render_handwriting_text_crop(text, font_pool)

    w, h = random.randint(72, 132), random.randint(44, 68)
    bg_val = random.randint(220, 248)
    canvas = np.full((h, w, 3), bg_val, dtype=np.uint8)
    ink_v = random.randint(25, 65)
    color = (ink_v, ink_v, ink_v)

    if mode < 0.74:
        # Kotak centang kosong
        x1, y1 = random.randint(8, 16), random.randint(6, 12)
        x2, y2 = w - random.randint(8, 16), h - random.randint(6, 12)
        cv2.rectangle(canvas, (x1, y1), (x2, y2), color, random.choice([1, 2]))
    elif mode < 0.85:
        # Coretan / silang tidak beraturan
        pts = np.array(
            [
                [random.randint(8, w - 8), random.randint(8, h - 8)]
                for _ in range(random.randint(5, 9))
            ],
            dtype=np.int32,
        )
        cv2.polylines(canvas, [pts], False, color, random.choice([2, 3]))
    elif mode < 0.93:
        # Kawat spiral / lengkungan berulang
        for cx in range(18, w - 12, random.randint(18, 26)):
            cv2.ellipse(canvas, (cx, h // 2), (random.randint(6, 10), max(12, h // 2 - 6)), 0, 0, 360, color, 2)
    else:
        # Bintik noise meja / karpet
        for _ in range(random.randint(18, 42)):
            cx = random.randint(4, w - 5)
            cy = random.randint(4, h - 5)
            cv2.circle(canvas, (cx, cy), random.choice([1, 2]), (random.randint(50, 120),) * 3, -1)

    return normalize_crop_for_ocr(canvas)


def _resolve_mnist_cache(raw_dir: Optional[Path] = None, mnist_cache: Optional[Path] = None) -> Tuple[Path, bool]:
    """Menemukan cache MNIST lokal secara read-only bila sudah tersedia agar tidak mengunduh ulang."""
    candidates: List[Path] = []
    if mnist_cache is not None:
        candidates.append(mnist_cache)
    if raw_dir is not None:
        candidates.append(raw_dir.parent / "_mnist_cache")
    candidates.append(ROOT_DIR / "data-science" / "dataset" / "raw" / "_mnist_cache")

    for cand in candidates:
        if (cand / "MNIST" / "raw").exists():
            return cand, False
    fallback = mnist_cache or (ROOT_DIR / "data-science" / "dataset" / "raw" / "_mnist_cache")
    return fallback, True


def load_mnist_digit_samples(
    per_digit: int = 120,
    raw_dir: Optional[Path] = None,
    mnist_cache: Optional[Path] = None,
) -> Dict[str, List[Image.Image]]:
    """
    Mengambil sampel tulisan tangan manusia nyata untuk angka '1'..'5' dari MNIST,
    lalu merendernya di atas kertas bergaris/kompresi ringan agar kuat di tulisan kecil/miring.
    """
    result: Dict[str, List[Image.Image]] = {str(d): [] for d in range(1, 6)}
    try:
        mnist_root, should_download = _resolve_mnist_cache(raw_dir=raw_dir, mnist_cache=mnist_cache)
        ds = datasets.MNIST(root=str(mnist_root), train=True, download=should_download)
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
                inv = 255 - arr
                ys, xs = np.where(inv < 210)
                if xs.size > 8:
                    inv = inv[max(0, ys.min() - 1) : min(28, ys.max() + 2), max(0, xs.min() - 1) : min(28, xs.max() + 2)]
                new_h = random.randint(16, 36)
                squeeze = random.uniform(0.75, 1.15)
                new_w = max(6, int(round(inv.shape[1] * (new_h / float(max(1, inv.shape[0]))) * squeeze)))
                digit = cv2.resize(inv, (new_w, new_h), interpolation=cv2.INTER_AREA)
                if random.random() > 0.5:
                    ly = random.randint(max(0, new_h - 6), new_h - 1)
                    digit[ly : ly + 1, :] = np.minimum(digit[ly : ly + 1, :], random.randint(145, 195))
                bgr = cv2.cvtColor(digit, cv2.COLOR_GRAY2BGR)
                result[str(d)].append(normalize_crop_for_ocr(bgr))
    except Exception as exc:
        print(f"   [Info] Skip MNIST digit enrichment ({exc}), lanjut dengan font + data UMKM.")
    return result


def train_stage0_bootstrap_model(
    boot_dir: Path,
    raw_dir: Optional[Path] = None,
    mnist_cache: Optional[Path] = None,
    samples_per_class: int = 100,
    epochs: int = 6,
) -> Tuple[nn.Module, List[str]]:
    """
    Melatih classifier Stage-0 dari font sintetis generalisasi + digit MNIST
    (tanpa menyentuh DATASET_TULIS) untuk membantu DP alignment baris nota terhadap _label.txt.
    """
    if boot_dir.exists():
        shutil.rmtree(boot_dir)
    mnist_digits = load_mnist_digit_samples(per_digit=samples_per_class, raw_dir=raw_dir, mnist_cache=mnist_cache)
    for cls in CLASSES:
        cdir = boot_dir / cls
        cdir.mkdir(parents=True, exist_ok=True)
        for idx in range(samples_per_class):
            pil = render_generalized_handwriting_crop(cls, VALID_TRAIN_FONTS)
            pil.save(cdir / f"s0_{idx:03d}.png")
        for idx, pil_m in enumerate(mnist_digits.get(cls, [])):
            pil_m.save(cdir / f"m0_{idx:03d}.png")

    tfm = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.RandomAffine(
            degrees=8,
            translate=(0.04, 0.04),
            scale=(0.92, 1.06),
            shear=6,
            fill=(250, 250, 250),
        ),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])
    ds = datasets.ImageFolder(str(boot_dir), transform=tfm)
    loader = DataLoader(ds, batch_size=32, shuffle=True)

    model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
    model.fc = nn.Sequential(nn.Dropout(0.3), nn.Linear(model.fc.in_features, len(ds.classes)))
    criterion = nn.CrossEntropyLoss(label_smoothing=0.05)
    optimizer = optim.AdamW(model.parameters(), lr=0.0009, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    model.train()
    for _ in range(epochs):
        for imgs, lbls in loader:
            optimizer.zero_grad()
            loss = criterion(model(imgs), lbls)
            loss.backward()
            optimizer.step()
        scheduler.step()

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


def _is_hollow_checkbox_crop(img: np.ndarray, bbox: List[int]) -> bool:
    """
    Mendeteksi kotak centang kosong tercetak di tepi kiri agar tidak masuk sebagai angka qty.
    Mensyaratkan tinta ada di keempat sisi tepi (atas/bawah/kiri/kanan) dan bagian tengah kosong.
    """
    bx, by, bw, bh = bbox
    if bw < 16 or bh < 12:
        return False
    aspect = bw / float(max(1, bh))
    if not (0.95 <= aspect <= 3.6):
        return False
    h_img, w_img = img.shape[:2]
    patch = img[max(0, by) : min(h_img, by + bh), max(0, bx) : min(w_img, bx + bw)]
    if patch.size == 0:
        return False
    gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY) if len(patch.shape) == 3 else patch
    k = max(15, (max(bh, bw) // 2) | 1)
    bg = cv2.GaussianBlur(gray, (k, k), 0)
    ink = (cv2.subtract(bg, gray) > 18).astype(np.uint8)
    cy1, cy2 = max(1, bh // 4), max(2, (3 * bh) // 4)
    cx1, cx2 = max(1, bw // 4), max(2, (3 * bw) // 4)
    center = ink[cy1:cy2, cx1:cx2]
    if center.size == 0:
        return False
    if float(np.mean(center > 0)) >= 0.055:
        return False
    edge = max(2, min(5, min(bh, bw) // 5))
    top_d = float(np.mean(ink[:edge, :] > 0))
    bot_d = float(np.mean(ink[-edge:, :] > 0))
    left_d = float(np.mean(ink[:, :edge] > 0))
    right_d = float(np.mean(ink[:, -edge:] > 0))
    return min(top_d, bot_d, left_d, right_d) >= 0.08


def _clean_row_tokens(
    img: np.ndarray,
    row: Dict[str, Any],
    med_rh: float,
) -> Tuple[Optional[Dict[str, Any]], List[Tuple[str, List[int]]]]:
    """
    Membersihkan kotak centang kosong, kurung kurawal '}', dan ekor angka harga kanan
    dari token_bboxes baris sebelum penyelarasan DP, sekaligus mencatat kandidat kelas `unknown`.
    """
    toks = [list(t) for t in (row.get("token_bboxes") or [])]
    if not toks:
        return None, []
    unknown_boxes: List[Tuple[str, List[int]]] = []

    while toks and _is_hollow_checkbox_crop(img, toks[0]):
        unknown_boxes.append(("hollow_checkbox", toks.pop(0)))
    if not toks:
        return None, unknown_boxes

    # Hanya buang fragmen tepi kertas sempit di kiri (garis margin/centang pecah) yang sangat tipis, bukan teks menu
    while len(toks) >= 2:
        t0_w, t0_h = toks[0][2], toks[0][3]
        gap0 = toks[1][0] - (toks[0][0] + t0_w)
        is_thin_edge_bar = t0_w <= max(8.0, med_rh * 0.25) and t0_h >= med_rh * 0.65 and gap0 > max(24.0, med_rh * 0.90)
        is_vertical_margin_line = (
            t0_w <= 5
            and t0_h >= med_rh * 0.50
            and (t0_w / float(max(1, t0_h))) <= 0.16
            and gap0 >= max(16.0, med_rh * 0.35)
        )
        is_tall_margin_fragment = t0_h >= med_rh * 1.75 and t0_h > t0_w * 2.2 and gap0 >= 12.0
        if is_thin_edge_bar or is_vertical_margin_line or is_tall_margin_fragment:
            unknown_boxes.append(("border_fragment", toks.pop(0)))
        else:
            break

    cut = len(toks)
    for k in range(1, len(toks)):
        bx, _, bw, bh = toks[k]
        prev_end = toks[k - 1][0] + toks[k - 1][2]
        gap = bx - prev_end
        is_brace = bh > max(med_rh * 1.35, 34.0) and bh > bw * 1.35
        prefix_w = prev_end - toks[0][0]
        # Pangkas angka harga pendek di kanan yang terpisah celah lebar tanpa memotong kata kedua ('Hangat'/'Mineral')
        is_price_tail = (
            (k >= 2 or prefix_w >= max(24.0, med_rh * 1.2))
            and gap >= max(24.0, med_rh * 0.88)
            and bw <= med_rh * 1.75
        )
        if is_brace or is_price_tail:
            cut = k
            break

    if cut < len(toks):
        for tok in toks[cut:]:
            unknown_boxes.append(("price_or_brace", tok))
        toks = toks[:cut]

    if not toks:
        return None, unknown_boxes

    rx = min(b[0] for b in toks)
    ry = min(b[1] for b in toks)
    rx2 = max(b[0] + b[2] for b in toks)
    ry2 = max(b[1] + b[3] for b in toks)
    return {"row_bbox": [rx, ry, rx2 - rx, ry2 - ry], "token_bboxes": toks}, unknown_boxes


def _trim_short_menu_price_tail(item_bbox: List[int], row_tokens: List[List[int]], med_rh: float) -> List[int]:
    """Untuk kode menu 2 huruf (MA/MB/MK/MP), pangkas token harga di kanan jika terpisah celah jelas."""
    ix, _, iw, _ = item_bbox
    in_item = [t for t in row_tokens if ix - 2 <= (t[0] + t[2] * 0.5) <= ix + iw + 2]
    if len(in_item) <= 1:
        return item_bbox
    kept = [in_item[0]]
    for tok in in_item[1:]:
        prev_end = kept[-1][0] + kept[-1][2]
        gap = tok[0] - prev_end
        cur_w = prev_end - kept[0][0]
        if gap >= max(13.0, med_rh * 0.48) and cur_w >= max(18.0, med_rh * 0.70):
            break
        kept.append(tok)
    nx = min(b[0] for b in kept)
    ny = min(b[1] for b in kept)
    nx2 = max(b[0] + b[2] for b in kept)
    ny2 = max(b[1] + b[3] for b in kept)
    return [nx, ny, nx2 - nx, ny2 - ny]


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
    tfm: transforms.Compose,
    img: np.ndarray,
    rows: List[Dict[str, Any]],
) -> Tuple[List[np.ndarray], List[Optional[np.ndarray]], List[Tuple[Optional[List[int]], List[int]]]]:
    """Menghitung log-probabilitas kelas untuk item dan qty tiap baris bersih."""
    split_bboxes = [split_row_qty_and_item_bboxes(img, r) for r in rows]
    item_tensors = []
    qty_tensors = []
    qty_map: List[Optional[int]] = []

    for qty_box, item_box in split_bboxes:
        item_crop = _crop_padded(img, item_box, pad=4)
        item_tensors.append(tfm(normalize_crop_for_ocr(item_crop)))
        if qty_box is not None and qty_box[2] <= qty_box[3] * 1.45:
            qty_crop = _crop_padded(img, qty_box, pad=3)
            if _is_clean_stroke_crop(qty_crop, min_largest_h=10) and not _is_hollow_checkbox_crop(img, qty_box):
                qty_map.append(len(qty_tensors))
                qty_tensors.append(tfm(normalize_crop_for_ocr(qty_crop)))
                continue
        qty_map.append(None)

    if not item_tensors:
        return [], [], split_bboxes

    with torch.no_grad():
        item_probs = torch.softmax(model(torch.stack(item_tensors, dim=0)), dim=1).numpy()
        item_lps = [np.log(np.clip(p, 1e-6, 1.0)) for p in item_probs]
        if qty_tensors:
            qty_probs = torch.softmax(model(torch.stack(qty_tensors, dim=0)), dim=1).numpy()
            qty_lps: List[Optional[np.ndarray]] = [
                np.log(np.clip(qty_probs[m], 1e-6, 1.0)) if m is not None else None for m in qty_map
            ]
        else:
            qty_lps = [None] * len(rows)
    return item_lps, qty_lps, split_bboxes


def _dp_align_rows_to_gt(
    item_log_probs: List[np.ndarray],
    qty_log_probs: List[Optional[np.ndarray]],
    rows: List[Dict[str, Any]],
    gt_pairs: List[Tuple[str, str]],
    class_to_idx: Dict[str, int],
    img_height: int,
) -> List[Tuple[int, int]]:
    """
    Monotone sequence alignment gabungan (item + qty) antara N baris bersih dan M baris ground truth.
    Selalu menjalankan DP meski N == M agar noise/missed yang kebetulan berjumlah sama tidak menggeser label.
    """
    n_det = len(rows)
    n_gt = len(gt_pairs)
    if n_det == 0 or n_gt == 0:
        return []

    skip_det_cost = -1.6
    skip_gt_cost = -3.4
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
            gt_qty, gt_item = gt_pairs[j - 1]
            match_ll = float(item_log_probs[i - 1][class_to_idx[gt_item]])
            if qty_log_probs[i - 1] is not None:
                match_ll += 0.45 * float(qty_log_probs[i - 1][class_to_idx[gt_qty]])
            rel_y_gt = (j - 0.5) / float(n_gt)
            pos_pen = -1.8 * abs(rel_y_det - rel_y_gt)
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


def parse_page_list(raw_values: Optional[Iterable[str]]) -> Optional[Set[str]]:
    """Mem-parse daftar page ID dari argumen CLI (mendukung pemisah spasi maupun koma)."""
    if raw_values is None:
        return None
    pages: Set[str] = set()
    for token in raw_values:
        for part in str(token).split(","):
            cleaned = part.strip()
            if cleaned:
                pages.add(cleaned)
    return pages


def resolve_split_pages(
    val_pages: Optional[Iterable[str]] = None,
    test_pages: Optional[Iterable[str]] = None,
) -> Tuple[Set[str], Set[str], Set[str]]:
    """
    Menghasilkan set halaman (train, val, test) tanpa kebocoran data.
    Jika val_pages/test_pages diberikan, nilai tersebut meng-override VAL_PAGES/TEST_PAGES default.
    """
    active_val = set(VAL_PAGES) if val_pages is None else set(val_pages)
    active_test = set(TEST_PAGES) if test_pages is None else set(test_pages)
    overlap = active_val & active_test
    if overlap:
        raise ValueError(f"Page leakage antara VAL dan TEST: {sorted(overlap)}")
    known_pages = TRAIN_PAGES | VAL_PAGES | TEST_PAGES
    active_train = known_pages - active_val - active_test
    return active_train, active_val, active_test


def _page_split_name(
    page_id: str,
    val_pages: Optional[Set[str]] = None,
    test_pages: Optional[Set[str]] = None,
) -> str:
    active_val = VAL_PAGES if val_pages is None else val_pages
    active_test = TEST_PAGES if test_pages is None else test_pages
    if page_id in active_test:
        return "test"
    if page_id in active_val:
        return "val"
    return "train"


def _extract_page_num(page_id: str) -> Optional[int]:
    m = re.search(r"(\d+)$", page_id)
    return int(m.group(1)) if m else None


def _orient_unknown_raw_image(img_bytes: bytes) -> bytes:
    """
    Memutar foto landscape lembar buku unknown (seperti unknown_01..04.jpeg yang kotak centangnya
    berada di tepi bawah atau barisnya vertikal) sebesar 90° searah jarum jam agar tegak.
    """
    img = decode_image_bytes(img_bytes)
    if img is None:
        return img_bytes
    h, w = img.shape[:2]
    if w <= h:
        return img_bytes

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    bg_k = max(31, (max(h, w) // 16) | 1)
    bg = cv2.GaussianBlur(gray, (bg_k, bg_k), 0)
    ink = (cv2.subtract(bg, gray) > 18).astype(np.uint8) * 255

    # Cek deretan kotak centang kosong di pita bawah (y >= 0.78*h) atau dominasi garis vertikal
    bot_strip = ink[int(h * 0.76) :, :]
    contours, _ = cv2.findContours(bot_strip, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    hollow_bot = 0
    for cnt in contours:
        bx, by, bw, bh = cv2.boundingRect(cnt)
        if bh >= max(16, int(h * 0.025)) and bw >= 12 and 0.95 <= (bh / float(max(1, bw))) <= 3.6:
            cx1, cx2 = bx + max(1, bw // 4), bx + max(2, (3 * bw) // 4)
            cy1, cy2 = by + max(1, bh // 4), by + max(2, (3 * bh) // 4)
            if float(np.mean(bot_strip[cy1:cy2, cx1:cx2] > 0)) < 0.08:
                hollow_bot += 1

    v_lines = cv2.morphologyEx(ink, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(45, int(h * 0.14)))))
    h_lines = cv2.morphologyEx(ink, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(45, int(w * 0.14)), 1)))
    is_vertical_ruled = cv2.countNonZero(v_lines) > max(400, cv2.countNonZero(h_lines) * 2)

    if hollow_bot >= 3 or is_vertical_ruled:
        rotated = cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
        ok, buf = cv2.imencode(".jpg", rotated, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        if ok:
            return buf.tobytes()
    return img_bytes


def _unknown_raw_split_name(stem: str) -> str:
    """Menentukan split train/val/test untuk foto unknown_raw di level lembar fisik (0 kebocoran)."""
    low = stem.lower().strip()
    if low in UNKNOWN_RAW_SHEET_SPLITS:
        return UNKNOWN_RAW_SHEET_SPLITS[low]
    bucket = zlib.crc32(low.encode("utf-8")) % 10
    if bucket < 7:
        return "train"
    if bucket == 7:
        return "val"
    return "test"


def _is_single_vertical_bar_like_1(pil_img: Image.Image) -> bool:
    """Menolak fragmen garis vertikal tipis tunggal '|' yang identik dengan tulisan tangan angka '1'."""
    gray = np.array(pil_img.convert("L"), dtype=np.uint8)
    ink = (gray < 180).astype(np.uint8) * 255
    n_cc, _, stats, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    if n_cc <= 1:
        return True
    areas = stats[1:, cv2.CC_STAT_AREA]
    ys = np.where(ink > 0)[0]
    xs = np.where(ink > 0)[1]
    if ys.size > 0 and xs.size > 0 and ys.min() <= 2 and ys.max() >= gray.shape[0] - 3 and len(areas) <= 3:
        if (xs.max() - xs.min()) <= 10:
            return True
    if len(areas) <= 2:
        main_idx = 1 + int(np.argmax(areas))
        _, _, bw, bh, _ = stats[main_idx]
        if bh >= 20 and bw <= 16:
            return True
    return False


def _save_unknown_candidate(
    img: np.ndarray,
    bbox: List[int],
    category: str,
    page_id: str,
    stem: str,
    idx: int,
    unk_dir: Optional[Path],
) -> bool:
    crop = _crop_padded(img, bbox, pad=3)
    if crop is None or crop.size == 0 or crop.shape[0] < 6 or crop.shape[1] < 4:
        return False
    if unk_dir is not None:
        pil_unk = normalize_crop_for_ocr(crop)
        pil_unk.save(unk_dir / f"{category}__{page_id}__{stem}__u{idx:03d}.png")
    return True


def _extract_clean_rows_from_image(
    img_bytes: bytes,
    page_id: str = "",
    stem: str = "",
    unk_dir: Optional[Path] = None,
    unknown_counts: Optional[Counter] = None,
) -> Tuple[Optional[np.ndarray], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Menjalankan segment_left_column_rows() lalu pembersihan token, penyaringan speckle/low-ink,
    dan penyaringan x-outlier agar identik antara tahap validasi dan panen dataset.
    """
    img, raw_rows = segment_left_column_rows(img_bytes)
    if img is None or not raw_rows:
        return img, [], []

    med_rh = float(np.median([r["row_bbox"][3] for r in raw_rows]))
    clean_rows: List[Dict[str, Any]] = []
    unk_seq = 0

    for raw_r in raw_rows:
        cleaned_r, stripped_unks = _clean_row_tokens(img, raw_r, med_rh)
        for cat, ubox in stripped_unks:
            if unknown_counts is not None:
                unknown_counts[cat] += 1
            if unk_dir is not None:
                _save_unknown_candidate(img, ubox, cat, page_id, stem, unk_seq, unk_dir)
                unk_seq += 1
        if cleaned_r is None:
            continue
        _, _, bw, bh = cleaned_r["row_bbox"]
        if bh > med_rh * 1.85 or bw > img.shape[1] * 0.55:
            continue
        row_crop = _crop_padded(img, cleaned_r["row_bbox"], pad=3)
        if not _is_clean_stroke_crop(row_crop, min_largest_h=max(9, int(med_rh * 0.36))):
            if unknown_counts is not None:
                unknown_counts["speckle_or_low_ink"] += 1
            if unk_dir is not None:
                _save_unknown_candidate(img, cleaned_r["row_bbox"], "speckle", page_id, stem, unk_seq, unk_dir)
                unk_seq += 1
            continue
        clean_rows.append(cleaned_r)

    if len(clean_rows) >= 4:
        anchor_x = float(np.median([r["row_bbox"][0] for r in clean_rows]))
        kept_rows: List[Dict[str, Any]] = []
        for cr in clean_rows:
            rx = cr["row_bbox"][0]
            if rx > anchor_x + max(48.0, med_rh * 1.85) or rx < anchor_x - max(55.0, med_rh * 1.85):
                if unknown_counts is not None:
                    unknown_counts["x_outlier_noise"] += 1
                if unk_dir is not None:
                    _save_unknown_candidate(img, cr["row_bbox"], "outlier", page_id, stem, unk_seq, unk_dir)
                    unk_seq += 1
            else:
                kept_rows.append(cr)
        clean_rows = kept_rows

    return img, raw_rows, clean_rows


def _bbox_iou(box_a: List[int], box_b: List[int]) -> float:
    ax1, ay1, aw, ah = box_a
    bx1, by1, bw, bh = box_b
    ax2, ay2 = ax1 + aw, ay1 + ah
    bx2, by2 = bx1 + bw, by1 + bh
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
    if inter <= 0:
        return 0.0
    union = aw * ah + bw * bh - inter
    return float(inter) / float(max(1, union))


def _collect_unknown_raw_crops(
    img: np.ndarray,
    raw_rows: List[Dict[str, Any]],
    max_extra_contours: int = 20,
) -> List[Tuple[str, List[int]]]:
    """
    Mengambil kandidat crop kelas `unknown` dari foto artefak tanpa label (kawat spiral,
    coretan, catatan non-menu) baik dari baris terdeteksi maupun kontur artefak bebas.
    """
    candidates: List[Tuple[str, List[int]]] = []
    seen_boxes: List[List[int]] = []

    for row in raw_rows:
        toks = [list(t) for t in (row.get("token_bboxes") or [])]
        boxes = toks if len(toks) > 1 else [list(row["row_bbox"])]
        for box in boxes:
            crop = _crop_padded(img, box, pad=4)
            if _is_clean_stroke_crop(crop, min_largest_h=9):
                candidates.append(("unknown_raw_row", box))
                seen_boxes.append(box)

    if len(candidates) < 4:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img.copy()
        h_img, w_img = gray.shape[:2]
        bg_k = max(31, (max(h_img, w_img) // 12) | 1)
        bg = cv2.GaussianBlur(gray, (bg_k, bg_k), 0)
        norm = np.clip((gray.astype(np.float32) / np.maximum(bg.astype(np.float32), 1.0)) * 220.0, 0, 255).astype(np.uint8)
        block_size = max(15, (max(h_img, w_img) // 50) | 1)
        thresh = cv2.adaptiveThreshold(
            cv2.GaussianBlur(norm, (3, 3), 0),
            255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY_INV,
            block_size,
            12,
        )
        # Buang garis panjang lurus buku agar yang terambil hanya spiral, coretan, atau catatan
        h_open = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(32, int(w_img * 0.12)), 1)))
        v_open = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(55, int(h_img * 0.08)))))
        art_mask = cv2.subtract(cv2.subtract(thresh, h_open), v_open)
        contours, _ = cv2.findContours(art_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        extra_added = 0
        for cnt in contours:
            bx, by, bw, bh = cv2.boundingRect(cnt)
            if bh < 12 or bw < 8 or (bw * bh) < 120:
                continue
            if bh > h_img * 0.25 or bw > w_img * 0.45:
                continue
            box = [bx, by, bw, bh]
            if any(_bbox_iou(box, prev) >= 0.40 for prev in seen_boxes):
                continue
            crop = _crop_padded(img, box, pad=4)
            if _is_clean_stroke_crop(crop, min_largest_h=10):
                candidates.append(("unknown_raw_art", box))
                seen_boxes.append(box)
                extra_added += 1
                if extra_added >= max_extra_contours:
                    break

    return candidates


def _resolve_unknown_raw_dir(raw_dir: Path, unknown_raw_dir: Optional[Path] = None) -> Optional[Path]:
    if unknown_raw_dir is not None:
        return unknown_raw_dir
    default_dir = raw_dir / "unknown_raw"
    return default_dir if default_dir.is_dir() else None


def _harvest_unknown_raw_dir(
    unk_raw_dir: Optional[Path],
    unk_dir: Optional[Path],
    unknown_counts: Counter,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Memanen crop artefak `unknown` dari folder `unknown_raw/` tanpa memerlukan *_label.txt."""
    if unk_raw_dir is None:
        return {"enabled": False, "dir": None, "images": []}
    if not unk_raw_dir.exists() or not unk_raw_dir.is_dir():
        raise FileNotFoundError(f"Direktori unknown_raw tidak ditemukan: {unk_raw_dir}")

    img_files = sorted(f for f in unk_raw_dir.iterdir() if f.is_file() and f.suffix.lower() in VALID_IMAGE_EXTS)
    audits: List[Dict[str, Any]] = []
    for img_path in img_files:
        if "rotate" in img_path.name.lower():
            audits.append({"image": img_path.name, "status": "SKIP_ROTATE", "crops": 0})
            continue
        oriented_bytes = _orient_unknown_raw_image(img_path.read_bytes())
        img, raw_rows = segment_left_column_rows(oriented_bytes)
        if img is None:
            audits.append({"image": img_path.name, "status": "INVALID_IMAGE", "crops": 0})
            continue
        crops = _collect_unknown_raw_crops(img, raw_rows)
        saved = 0
        for idx, (cat, bbox) in enumerate(crops):
            ok = _save_unknown_candidate(
                img,
                bbox,
                cat,
                "unknown_raw",
                img_path.stem,
                idx,
                None if dry_run else unk_dir,
            )
            if ok:
                unknown_counts[cat] += 1
                saved += 1
        audits.append({
            "image": img_path.name,
            "split": _unknown_raw_split_name(img_path.stem),
            "status": "HARVESTED_UNKNOWN",
            "crops": saved,
        })

    return {"enabled": True, "dir": str(unk_raw_dir), "images": audits}


def _is_compact_non_phrase_crop(pil_img: Image.Image) -> bool:
    """Memastikan kandidat price_or_brace bukan fragmen frasa menu lebar atau gabungan 2 baris."""
    gray = np.array(pil_img.convert("L"), dtype=np.uint8)
    ys, xs = np.where(gray < 175)
    if xs.size == 0:
        return False
    ink_w = int(xs.max() - xs.min())
    ink_h = int(ys.max() - ys.min())
    return (ink_w <= 88) and (ink_h <= 46)


def _promote_unknown_candidates(
    unk_dir: Path,
    split_dirs: Dict[str, Path],
    s0_model: nn.Module,
    tfm: transforms.Compose,
    class_to_idx: Dict[str, int],
    qty_indices: List[int],
    menu_indices: List[int],
    val_pages: Set[str],
    test_pages: Set[str],
) -> Dict[str, int]:
    """
    Mempromosikan kandidat `unknown` yang terverifikasi bersih ke train/val/test/unknown/
    tanpa kebocoran antar halaman atau lembar fisik unknown_raw.
    """
    promoted_counts: Dict[str, int] = {"train": 0, "val": 0, "test": 0}
    if not unk_dir.exists():
        return promoted_counts

    candidates = sorted(unk_dir.glob("*.png"))
    pob_batch: List[Tuple[Path, str, Image.Image]] = []

    def _save_to_split(src_path: Path, split_name: str, pil_img: Image.Image) -> None:
        out_name = f"real__{src_path.name}"
        pil_img.save(split_dirs[split_name] / UNKNOWN_CLASS / out_name)
        promoted_counts[split_name] += 1

    for cand_path in candidates:
        parts = cand_path.stem.split("__")
        if len(parts) < 3:
            continue
        cat, page_id, stem = parts[0], parts[1], parts[2]
        if cat == "outlier":
            continue

        if cat in ("unknown_raw_row", "unknown_raw_art") or page_id == "unknown_raw":
            split_name = _unknown_raw_split_name(stem)
        else:
            split_name = _page_split_name(page_id, val_pages=val_pages, test_pages=test_pages)

        with Image.open(cand_path) as im:
            pil_img = im.convert("RGB")

        if cat in ("hollow_checkbox", "speckle", "unknown_raw_row", "unknown_raw_art"):
            _save_to_split(cand_path, split_name, pil_img)
        elif cat == "border_fragment":
            if not _is_single_vertical_bar_like_1(pil_img):
                _save_to_split(cand_path, split_name, pil_img)
        elif cat == "price_or_brace":
            if not _is_single_vertical_bar_like_1(pil_img) and _is_compact_non_phrase_crop(pil_img):
                pob_batch.append((cand_path, split_name, pil_img))

    if pob_batch:
        tensors = torch.stack([tfm(item[2]) for item in pob_batch], dim=0)
        with torch.no_grad():
            probs_all = torch.softmax(s0_model(tensors), dim=1).numpy()
        for (cand_path, split_name, pil_img), probs in zip(pob_batch, probs_all):
            max_prob = float(probs.max())
            qty_max = max(float(probs[i]) for i in qty_indices)
            menu_max = max(float(probs[i]) for i in menu_indices)
            if max_prob < 0.38 and qty_max < 0.25 and menu_max < 0.30:
                _save_to_split(cand_path, split_name, pil_img)

    return promoted_counts


def validate_dataset_pages(
    raw_dir: Path = RAW_UMKM_DIR,
    val_pages: Optional[Iterable[str]] = None,
    test_pages: Optional[Iterable[str]] = None,
    unknown_raw_dir: Optional[Path] = None,
    new_page_min_num: int = 16,
    check_all_detection: bool = False,
) -> Dict[str, Any]:
    """
    Memvalidasi seluruh folder page_* (dan unknown_raw opsional) di DATASET_TULIS secara read-only:
    1. Minimal 1 gambar valid (.jpg/.jpeg/.png/.heic) dan 1 file *_label.txt per page_*.
    2. Seluruh pasangan (qty, item) valid terhadap 13 kelas resmi tanpa baris typo/tak dikenal.
    3. Perbandingan jumlah baris GT vs jumlah baris terdeteksi preprocess.py untuk halaman baru (page_016+).
    """
    if not raw_dir.exists():
        raise FileNotFoundError(f"Direktori dataset mentah tidak ditemukan: {raw_dir}")

    active_train, active_val, active_test = resolve_split_pages(val_pages=val_pages, test_pages=test_pages)
    errors: List[str] = []
    warnings: List[str] = []
    page_reports: Dict[str, Dict[str, Any]] = {}

    page_dirs = [p for p in sorted(raw_dir.glob("page_*")) if p.is_dir()]
    if not page_dirs:
        errors.append(f"Tidak ada folder page_* ditemukan di {raw_dir}")

    print("=" * 72)
    print(f"VALIDATING DATASET_TULIS (READ-ONLY) | raw={raw_dir}")
    print("=" * 72)

    new_page_detection_rows: List[Dict[str, Any]] = []
    for page_dir in page_dirs:
        page_id = page_dir.name
        split_name = _page_split_name(page_id, val_pages=active_val, test_pages=active_test)
        label_files = sorted(page_dir.glob("*_label.txt"))
        img_files = sorted(f for f in page_dir.iterdir() if f.is_file() and f.suffix.lower() in VALID_IMAGE_EXTS)

        page_err: List[str] = []
        valid_images: List[Path] = []
        invalid_images: List[str] = []
        for img_path in img_files:
            img_bytes = img_path.read_bytes()
            if decode_image_bytes(img_bytes) is None:
                invalid_images.append(img_path.name)
                page_err.append(f"[{page_id}] File gambar rusak / gagal didekode: {img_path.name}")
            else:
                valid_images.append(img_path)

        if not valid_images:
            page_err.append(f"[{page_id}] Minimal harus memiliki 1 file gambar valid (.jpg/.jpeg/.png/.heic).")
        elif all("rotate" in f.name.lower() for f in valid_images):
            warnings.append(f"[{page_id}] Semua gambar mengandung 'rotate' di nama file sehingga akan dilewati saat panen.")

        gt_pairs: List[Tuple[str, str]] = []
        label_errors: List[Dict[str, Any]] = []
        label_file_name: Optional[str] = None
        if not label_files:
            page_err.append(f"[{page_id}] Tidak ditemukan file *_label.txt.")
        else:
            if len(label_files) > 1:
                warnings.append(f"[{page_id}] Ditemukan >1 file *_label.txt; memakai {label_files[0].name}.")
            label_file_name = label_files[0].name
            gt_pairs, label_errors = parse_label_file_with_errors(label_files[0])
            for err in label_errors:
                page_err.append(
                    f"[{page_id}/{label_file_name}] Baris {err['line_no']} ('{err['line']}'): {err['reason']}"
                )
            if not gt_pairs:
                page_err.append(f"[{page_id}/{label_file_name}] Tidak ada pasangan (qty, item) valid.")

        page_num = _extract_page_num(page_id)
        should_check_det = check_all_detection or (page_num is not None and page_num >= new_page_min_num)
        det_checks: List[Dict[str, Any]] = []
        if should_check_det and valid_images:
            for img_path in valid_images:
                if "rotate" in img_path.name.lower():
                    det_checks.append({
                        "image": img_path.name,
                        "status": "SKIP_ROTATE",
                        "raw_rows": 0,
                        "clean_rows": 0,
                        "gt_rows": len(gt_pairs),
                        "diff": None,
                    })
                    continue
                _, raw_rows, clean_rows = _extract_clean_rows_from_image(img_path.read_bytes())
                diff = len(clean_rows) - len(gt_pairs)
                status = "1-to-1 OK" if gt_pairs and diff == 0 else (f"SELISIH({diff:+d})" if gt_pairs else "NO_GT")
                row_info = {
                    "image": img_path.name,
                    "status": status,
                    "raw_rows": len(raw_rows),
                    "clean_rows": len(clean_rows),
                    "gt_rows": len(gt_pairs),
                    "diff": diff,
                }
                det_checks.append(row_info)
                new_page_detection_rows.append({"page_id": page_id, "split": split_name, **row_info})

        errors.extend(page_err)
        page_reports[page_id] = {
            "split": split_name,
            "label_file": label_file_name,
            "gt_rows": len(gt_pairs),
            "valid_images": [f.name for f in valid_images],
            "invalid_images": invalid_images,
            "label_errors": label_errors,
            "detection_checks": det_checks,
            "ok": len(page_err) == 0,
        }

        status_tag = "OK" if not page_err else "ERROR"
        print(
            f" - {page_id:<8} | split={split_name:<5} | imgs={len(valid_images)} | "
            f"gt_rows={len(gt_pairs):>2} | {status_tag}"
        )
        for e in page_err:
            print(f"     [!] {e}")

    print("\nPERBANDINGAN GT VS DETEKSI PREPROCESS.PY (HALAMAN BARU page_016+):")
    if new_page_detection_rows:
        for item in new_page_detection_rows:
            print(
                f" - {item['page_id']} ({item['split']}) | {item['image']:<26} | "
                f"GT={item['gt_rows']:>2} | raw={item['raw_rows']:>2} | clean={item['clean_rows']:>2} | {item['status']}"
            )
    else:
        print(f" - Belum ada folder halaman baru (page_{new_page_min_num:03d}+) di {raw_dir}.")

    unk_report: Dict[str, Any] = {"enabled": False, "dir": None, "valid_images": 0, "invalid_images": [], "candidate_crops": 0}
    resolved_unk_dir = _resolve_unknown_raw_dir(raw_dir, unknown_raw_dir)
    if unknown_raw_dir is not None and (not unknown_raw_dir.exists() or not unknown_raw_dir.is_dir()):
        errors.append(f"Direktori --unknown-raw-dir tidak ditemukan: {unknown_raw_dir}")
    elif resolved_unk_dir is not None:
        unk_report["enabled"] = True
        unk_report["dir"] = str(resolved_unk_dir)
        unk_imgs = sorted(f for f in resolved_unk_dir.iterdir() if f.is_file() and f.suffix.lower() in VALID_IMAGE_EXTS)
        for img_path in unk_imgs:
            if "rotate" in img_path.name.lower():
                continue
            img, raw_rows = segment_left_column_rows(_orient_unknown_raw_image(img_path.read_bytes()))
            if img is None:
                unk_report["invalid_images"].append(img_path.name)
                errors.append(f"[unknown_raw] File gambar rusak / gagal didekode: {img_path.name}")
            else:
                unk_report["valid_images"] += 1
                unk_report["candidate_crops"] += len(_collect_unknown_raw_crops(img, raw_rows))
        print(
            f"\nUNKNOWN_RAW ({resolved_unk_dir.name}): valid_imgs={unk_report['valid_images']}, "
            f"kandidat_crop_unknown={unk_report['candidate_crops']}"
        )

    if warnings:
        print("\nPERINGATAN:")
        for w in warnings:
            print(f" - {w}")

    ok = len(errors) == 0
    print(f"\nSTATUS VALIDASI: {'PASS (SIAP PANEN)' if ok else f'GAGAL ({len(errors)} error)'}")
    return {
        "ok": ok,
        "raw_dir": str(raw_dir),
        "split_pages_config": {
            "train": sorted(active_train | {p for p in page_reports if page_reports[p]["split"] == "train"}),
            "val": sorted(active_val),
            "test": sorted(active_test),
        },
        "errors": errors,
        "warnings": warnings,
        "pages": page_reports,
        "unknown_raw": unk_report,
    }


def prepare_dataset(
    raw_dir: Path = RAW_UMKM_DIR,
    out_dir: Path = OCR_DATASET_DIR,
    dry_run: bool = False,
    mnist_cache: Optional[Path] = None,
    stage0_samples: int = 100,
    stage0_epochs: int = 6,
    val_pages: Optional[Iterable[str]] = None,
    test_pages: Optional[Iterable[str]] = None,
    unknown_raw_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Menjalankan ekstraksi real crops, pemisahan train/val/test, penyeimbangan sintetis, dan audit."""
    active_train, active_val, active_test = resolve_split_pages(val_pages=val_pages, test_pages=test_pages)
    assert active_train.isdisjoint(active_val), "Page leakage antara TRAIN dan VAL!"
    assert active_train.isdisjoint(active_test), "Page leakage antara TRAIN dan TEST!"
    assert active_val.isdisjoint(active_test), "Page leakage antara VAL dan TEST!"

    if not raw_dir.exists():
        raise FileNotFoundError(f"Direktori dataset mentah tidak ditemukan: {raw_dir}")

    resolved_unk_raw = _resolve_unknown_raw_dir(raw_dir, unknown_raw_dir)
    if unknown_raw_dir is not None and (not unknown_raw_dir.exists() or not unknown_raw_dir.is_dir()):
        raise FileNotFoundError(f"Direktori unknown_raw tidak ditemukan: {unknown_raw_dir}")

    train_dir = out_dir / "train"
    val_dir = out_dir / "val"
    test_dir = out_dir / "test"
    unk_dir = None if dry_run else (out_dir / "_unknown_candidates")

    print("=" * 72)
    print(f"PREPARING UMKM OCR DATASET (14 KELAS) | raw={raw_dir} | dry_run={dry_run}")
    print("=" * 72)

    if not dry_run:
        for target in (train_dir, val_dir, test_dir):
            if target.exists():
                shutil.rmtree(target)
            for cls in ALL_CLASSES:
                (target / cls).mkdir(parents=True, exist_ok=True)
        if unk_dir is not None:
            if unk_dir.exists():
                shutil.rmtree(unk_dir)
            unk_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="umkm_stage0_") as tmp_boot:
        print("[1/4] Training Stage-0 Bootstrap (synthetic train fonts + MNIST digits)...")
        s0_model, s0_classes = train_stage0_bootstrap_model(
            boot_dir=Path(tmp_boot),
            raw_dir=raw_dir,
            mnist_cache=mnist_cache,
            samples_per_class=stage0_samples,
            epochs=stage0_epochs,
        )

    class_to_idx = {c: idx for idx, c in enumerate(s0_classes)}
    menu_indices = [class_to_idx[c] for c in CLASSES if c not in QTY_CLASSES]
    qty_indices = [class_to_idx[c] for c in ("1", "2", "3", "4", "5")]
    tfm = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    print("[2/4] Mengekstrak & memverifikasi crop nyata 1-to-1 dari DATASET_TULIS (train/val/test)...")
    counts_real = {sp: {c: 0 for c in ALL_CLASSES} for sp in ("train", "val", "test")}
    split_pages_harvested: Dict[str, Set[str]] = {"train": set(), "val": set(), "test": set()}
    unknown_counts: Counter = Counter()
    page_audit: Dict[str, Dict[str, Any]] = {}
    discovered_train_pages: Set[str] = set(active_train)

    for page_dir in sorted(raw_dir.glob("page_*")):
        if not page_dir.is_dir():
            continue
        page_id = page_dir.name
        label_files = sorted(page_dir.glob("*_label.txt"))
        if not label_files:
            continue
        gt_pairs = parse_label_file(label_files[0])
        if not gt_pairs:
            continue

        split_name = _page_split_name(page_id, val_pages=active_val, test_pages=active_test)
        if split_name == "train":
            discovered_train_pages.add(page_id)
        out_root = {"train": train_dir, "val": val_dir, "test": test_dir}[split_name]
        counter = counts_real[split_name]
        img_audits: List[Dict[str, Any]] = []

        img_files = sorted(
            f for f in page_dir.iterdir()
            if f.is_file() and f.suffix.lower() in VALID_IMAGE_EXTS
        )
        for img_path in img_files:
            lname = img_path.name.lower()
            if "rotate" in lname:
                img_audits.append({"image": img_path.name, "status": "SKIP_ROTATE", "items": 0, "qty": 0})
                continue

            stem = img_path.stem
            img, raw_rows, clean_rows = _extract_clean_rows_from_image(
                img_path.read_bytes(),
                page_id=page_id,
                stem=stem,
                unk_dir=unk_dir,
                unknown_counts=unknown_counts,
            )
            if img is None or not raw_rows:
                img_audits.append({"image": img_path.name, "status": "SKIP_NO_ROWS", "items": 0, "qty": 0})
                continue
            if not clean_rows:
                img_audits.append({"image": img_path.name, "status": "SKIP_NO_CLEAN_ROWS", "items": 0, "qty": 0})
                continue

            med_rh = float(np.median([r["row_bbox"][3] for r in raw_rows]))

            item_lps, qty_lps, split_bboxes = _score_row_probs(s0_model, tfm, img, clean_rows)
            aligned = _dp_align_rows_to_gt(item_lps, qty_lps, clean_rows, gt_pairs, class_to_idx, img.shape[0])
            if not aligned:
                img_audits.append({"image": img_path.name, "status": "SKIP_NO_ALIGN", "items": 0, "qty": 0})
                continue

            s0_m_hits = 0
            s0_q_hits = 0
            s0_q_tot = 0
            for det_idx, gt_idx in aligned:
                gt_qty, gt_item = gt_pairs[gt_idx]
                if max(menu_indices, key=lambda idx: float(item_lps[det_idx][idx])) == class_to_idx[gt_item]:
                    s0_m_hits += 1
                if qty_lps[det_idx] is not None:
                    s0_q_tot += 1
                    if max(qty_indices, key=lambda idx: float(qty_lps[det_idx][idx])) == class_to_idx[gt_qty]:
                        s0_q_hits += 1

            m_acc = s0_m_hits / float(len(aligned))
            q_acc = (s0_q_hits / float(s0_q_tot)) if s0_q_tot > 0 else 1.0
            exact_1to1 = (len(clean_rows) == len(gt_pairs)) and (len(aligned) == len(gt_pairs))

            coverage = len(aligned) / float(len(gt_pairs))
            if not exact_1to1:
                if len(aligned) < max(7, int(0.50 * len(gt_pairs))):
                    img_audits.append({
                        "image": img_path.name,
                        "status": f"SKIP_LOW_COVERAGE({len(aligned)}/{len(gt_pairs)})",
                        "items": 0,
                        "qty": 0,
                    })
                    continue
                # Halaman dengan cakupan parsial (<75% baris) wajib sangat yakin di Stage-0 agar nol label drift
                if coverage < 0.75:
                    if m_acc < 0.92 or (s0_q_tot >= 4 and q_acc < 0.90):
                        img_audits.append({
                            "image": img_path.name,
                            "status": f"SKIP_PARTIAL_AMBIGUOUS(cov={coverage:.2f},m={m_acc:.2f},q={q_acc:.2f})",
                            "items": 0,
                            "qty": 0,
                        })
                        continue
                elif m_acc < 0.80 or (s0_q_tot >= 4 and q_acc < 0.80):
                    img_audits.append({
                        "image": img_path.name,
                        "status": f"SKIP_LOW_STAGE0(m={m_acc:.2f},q={q_acc:.2f})",
                        "items": 0,
                        "qty": 0,
                    })
                    continue
            elif m_acc < 0.65:
                img_audits.append({
                    "image": img_path.name,
                    "status": f"SKIP_LOW_STAGE0_1TO1(m={m_acc:.2f})",
                    "items": 0,
                    "qty": 0,
                })
                continue

            saved_items = 0
            saved_qty = 0
            for pos, (det_idx, gt_idx) in enumerate(aligned):
                gt_qty, gt_item = gt_pairs[gt_idx]
                row_toks = clean_rows[det_idx]["token_bboxes"]
                qty_bbox, item_bbox = split_bboxes[det_idx]
                if gt_item in SHORT_MENU_CODES:
                    item_bbox = _trim_short_menu_price_tail(item_bbox, row_toks, med_rh)

                best_menu_idx = max(menu_indices, key=lambda idx: float(item_lps[det_idx][idx]))
                item_prob = math.exp(float(item_lps[det_idx][class_to_idx[gt_item]]))
                locked_neighbors = (
                    0 < pos < len(aligned) - 1
                    and aligned[pos - 1] == (det_idx - 1, gt_idx - 1)
                    and aligned[pos + 1] == (det_idx + 1, gt_idx + 1)
                )

                # Jika detektor melewatkan angka qty sehingga kata pertama ('Air'/'Es'/'Teh') masuk ke qty_bbox,
                # jangan potong item menjadi setengah kata ('Mineral'/'Teh') dan jangan panen kata tersebut sebagai qty.
                qty_is_likely_word = (
                    qty_bbox is not None
                    and qty_lps[det_idx] is not None
                    and len(row_toks) >= 2
                    and gt_item not in SHORT_MENU_CODES
                    and qty_bbox[2] > med_rh * 0.95
                    and max(qty_indices, key=lambda idx: float(qty_lps[det_idx][idx])) != class_to_idx[gt_qty]
                    and math.exp(float(qty_lps[det_idx][class_to_idx[gt_qty]])) < 0.25
                )
                if qty_is_likely_word:
                    item_bbox = list(clean_rows[det_idx]["row_bbox"])
                    qty_bbox = None

                if not exact_1to1:
                    if best_menu_idx != class_to_idx[gt_item] and not (locked_neighbors and m_acc >= 0.85 and item_prob >= 0.35):
                        continue
                elif best_menu_idx != class_to_idx[gt_item] and item_prob < 0.25:
                    continue
                if gt_item in SHORT_MENU_CODES and item_bbox[2] > med_rh * 2.8 and (best_menu_idx != class_to_idx[gt_item] or item_prob < 0.45):
                    continue
                if gt_item not in SHORT_MENU_CODES:
                    ix1, ix2 = item_bbox[0] - 2, item_bbox[0] + item_bbox[2] + 2
                    tall_tok_w = sum(
                        t[2] for t in row_toks
                        if ix1 <= (t[0] + t[2] * 0.5) <= ix2 and t[3] >= med_rh * 0.45
                    )
                    if tall_tok_w < med_rh * 1.25:
                        continue

                item_crop = _crop_padded(img, item_bbox, pad=4)
                if _is_clean_stroke_crop(item_crop, min_largest_h=11) and item_crop.shape[1] >= 12:
                    if not dry_run:
                        pil_item = normalize_crop_for_ocr(item_crop)
                        pil_item.save(out_root / gt_item / f"real__{page_id}__{stem}__r{det_idx:02d}_item.png")
                    counter[gt_item] += 1
                    saved_items += 1

                if qty_bbox is not None and qty_lps[det_idx] is not None:
                    if gt_qty != "1" and qty_bbox[2] <= 7:
                        continue
                    if qty_bbox[2] > med_rh * 1.15:
                        continue
                    best_qty_idx = max(qty_indices, key=lambda idx: float(qty_lps[det_idx][idx]))
                    qty_prob = math.exp(float(qty_lps[det_idx][class_to_idx[gt_qty]]))
                    # Jika baris hanya punya 1 token (hasil belah paksa), wajib terkonfirmasi kuat oleh Stage-0
                    if len(row_toks) == 1 and (best_qty_idx != class_to_idx[gt_qty] or qty_prob < 0.55):
                        continue
                    qty_ok = (
                        (exact_1to1 and (best_qty_idx == class_to_idx[gt_qty] or qty_prob >= 0.25))
                        or (best_qty_idx == class_to_idx[gt_qty] and qty_prob >= 0.40)
                        or (locked_neighbors and q_acc >= 0.90 and qty_prob >= 0.25)
                    )
                    if qty_ok:
                        qty_crop = _crop_padded(img, qty_bbox, pad=3)
                        if _is_clean_stroke_crop(qty_crop, min_largest_h=10) and not _is_hollow_checkbox_crop(img, qty_bbox):
                            if not dry_run:
                                pil_qty = normalize_crop_for_ocr(qty_crop)
                                pil_qty.save(out_root / gt_qty / f"real__{page_id}__{stem}__r{det_idx:02d}_qty.png")
                            counter[gt_qty] += 1
                            saved_qty += 1

            if saved_items > 0 or saved_qty > 0:
                split_pages_harvested[split_name].add(page_id)
            img_audits.append({
                "image": img_path.name,
                "status": f"HARVESTED(aln={len(aligned)}/{len(gt_pairs)},m={m_acc:.2f},q={q_acc:.2f})",
                "items": saved_items,
                "qty": saved_qty,
            })

        page_audit[page_id] = {
            "split": split_name,
            "gt_rows": len(gt_pairs),
            "images": img_audits,
        }

    unknown_raw_audit = _harvest_unknown_raw_dir(
        unk_raw_dir=resolved_unk_raw,
        unk_dir=unk_dir,
        unknown_counts=unknown_counts,
        dry_run=dry_run,
    )

    if not dry_run and unk_dir is not None:
        promoted_unk = _promote_unknown_candidates(
            unk_dir=unk_dir,
            split_dirs={"train": train_dir, "val": val_dir, "test": test_dir},
            s0_model=s0_model,
            tfm=tfm,
            class_to_idx=class_to_idx,
            qty_indices=qty_indices,
            menu_indices=menu_indices,
            val_pages=active_val,
            test_pages=active_test,
        )
        for sp_k, cnt_v in promoted_unk.items():
            counts_real[sp_k][UNKNOWN_CLASS] = cnt_v

    print("   Real TRAIN crops per class:", counts_real["train"])
    print("   Real VAL   crops per class:", counts_real["val"])
    print("   Real TEST  crops per class:", counts_real["test"])
    if unknown_raw_audit["enabled"]:
        print(f"   Unknown raw harvested ({unknown_raw_audit['dir']}): {len(unknown_raw_audit['images'])} images")

    if not dry_run:
        print("[3/4] Menyeimbangkan TRAIN (14 kelas) dengan domain randomization multi-font, MNIST & artefak unknown...")
        mnist_digits = load_mnist_digit_samples(per_digit=120, raw_dir=raw_dir, mnist_cache=mnist_cache)
        target_train_per_class = 360
        for cls in CLASSES:
            cdir = train_dir / cls
            mnist_list = mnist_digits.get(cls, [])
            for idx, pil_m in enumerate(mnist_list):
                pil_m.save(cdir / f"mnist__{idx:04d}.png")
            existing = counts_real["train"][cls] + len(mnist_list)
            synth_needed = max(180, target_train_per_class - existing)
            for idx in range(synth_needed):
                pil = render_generalized_handwriting_crop(cls, VALID_TRAIN_FONTS)
                pil.save(cdir / f"synth__{idx:04d}.png")

        unk_train_dir = train_dir / UNKNOWN_CLASS
        unk_synth_needed = max(180, target_train_per_class - counts_real["train"][UNKNOWN_CLASS])
        for idx in range(unk_synth_needed):
            pil = render_generalized_unknown_crop(VALID_TRAIN_FONTS)
            pil.save(unk_train_dir / f"synth__{idx:04d}.png")

        print("[4/4] Menambahkan subset UNSEEN-FONT ke TEST (uji generalisasi tulisan baru di semua 14 kelas)...")
        for cls in CLASSES:
            cdir = test_dir / cls
            for idx in range(35):
                pil = render_generalized_handwriting_crop(cls, VALID_TEST_FONTS)
                pil.save(cdir / f"unseen__{idx:03d}.png")
        unk_test_dir = test_dir / UNKNOWN_CLASS
        for idx in range(35):
            pil = render_generalized_unknown_crop(VALID_TEST_FONTS)
            pil.save(unk_test_dir / f"unseen__{idx:03d}.png")
    else:
        print("[3/4] Dry-run aktif: melewati penulisan file train/val/test dan sintetis.")

    summary: Dict[str, Any] = {
        "dry_run": dry_run,
        "raw_dir": str(raw_dir),
        "out_dir": str(out_dir),
        "classes": ALL_CLASSES,
        "split_pages_config": {
            "train": sorted(discovered_train_pages),
            "val": sorted(active_val),
            "test": sorted(active_test),
        },
        "split_pages_harvested": {k: sorted(v) for k, v in split_pages_harvested.items()},
        "real_counts": counts_real,
        "unknown_candidates_inventory": dict(unknown_counts),
        "unknown_raw_audit": unknown_raw_audit,
        "page_audit": page_audit,
    }
    if not dry_run:
        summary["total_train_per_class"] = {c: len(list((train_dir / c).glob("*.png"))) for c in ALL_CLASSES}
        summary["total_val_per_class"] = {c: len(list((val_dir / c).glob("*.png"))) for c in ALL_CLASSES}
        summary["total_test_per_class"] = {c: len(list((test_dir / c).glob("*.png"))) for c in ALL_CLASSES}
        if unk_dir is not None:
            (unk_dir / "audit_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    print("\nRINGKASAN DATASET:")
    print(json.dumps({k: v for k, v in summary.items() if k != "page_audit"}, indent=2))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare UMKM OCR dataset (train/val/test + unknown inventory).")
    parser.add_argument("--raw-dir", type=Path, default=RAW_UMKM_DIR, help="Path ke folder DATASET_TULIS (read-only).")
    parser.add_argument("--out-dir", type=Path, default=OCR_DATASET_DIR, help="Path output dataset OCR (train/val/test).")
    parser.add_argument("--mnist-cache", type=Path, default=None, help="Path opsional cache MNIST lokal.")
    parser.add_argument("--unknown-raw-dir", type=Path, default=None, help="Folder opsional foto artefak unknown tanpa label (default: <raw-dir>/unknown_raw jika ada).")
    parser.add_argument("--val-pages", nargs="+", default=None, help="Override daftar page_* untuk split VAL (pisahkan spasi atau koma).")
    parser.add_argument("--test-pages", nargs="+", default=None, help="Override daftar page_* untuk split TEST (pisahkan spasi atau koma).")
    parser.add_argument("--validate-only", action="store_true", help="Validasi read-only kelengkapan file, label 13 kelas, dan deteksi halaman baru (page_016+) tanpa menulis dataset.")
    parser.add_argument("--dry-run", action="store_true", help="Hanya audit & hitung ringkasan tanpa menulis file PNG.")
    args = parser.parse_args()

    val_pages = parse_page_list(args.val_pages)
    test_pages = parse_page_list(args.test_pages)

    if args.validate_only:
        report = validate_dataset_pages(
            raw_dir=args.raw_dir,
            val_pages=val_pages,
            test_pages=test_pages,
            unknown_raw_dir=args.unknown_raw_dir,
        )
        if not report["ok"]:
            sys.exit(1)
        return

    prepare_dataset(
        raw_dir=args.raw_dir,
        out_dir=args.out_dir,
        dry_run=args.dry_run,
        mnist_cache=args.mnist_cache,
        val_pages=val_pages,
        test_pages=test_pages,
        unknown_raw_dir=args.unknown_raw_dir,
    )


if __name__ == "__main__":
    main()
