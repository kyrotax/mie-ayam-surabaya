"""Preprocessing OpenCV/PIL dan segmentasi baris kolom kiri nota tulisan tangan."""

import io
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np
from PIL import Image, ImageOps

try:
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:  # pragma: no cover - optional fallback if pillow-heif unavailable
    pass

_MAX_IMAGE_SIDE = 1600


def decode_image_bytes(image_bytes: bytes, max_side: int = _MAX_IMAGE_SIDE) -> Optional[np.ndarray]:
    """
    Mendekode bytes gambar (JPG/PNG/WEBP/HEIC) menjadi array BGR OpenCV
    dengan koreksi rotasi EXIF dan resize proporsional untuk foto beresolusi tinggi.
    """
    if not image_bytes:
        return None
    try:
        with Image.open(io.BytesIO(image_bytes)) as pil_img:
            transposed = ImageOps.exif_transpose(pil_img).convert("RGB")
            w, h = transposed.size
            if w <= 0 or h <= 0:
                return None
            if max_side > 0 and max(w, h) > max_side:
                scale = max_side / float(max(w, h))
                new_size = (max(1, int(round(w * scale))), max(1, int(round(h * scale))))
                transposed = transposed.resize(new_size, Image.Resampling.LANCZOS)
            rgb = np.array(transposed, dtype=np.uint8)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        nparr = np.frombuffer(image_bytes, np.uint8)
        if nparr.size == 0:
            return None
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            return None
        h, w = img.shape[:2]
        if max_side > 0 and max(h, w) > max_side:
            scale = max_side / float(max(h, w))
            img = cv2.resize(
                img,
                (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
                interpolation=cv2.INTER_AREA,
            )
        return img


def illumination_normalize(gray: np.ndarray) -> np.ndarray:
    """Normalisasi pencahayaan dengan pembagian background Gaussian skala besar."""
    h, w = gray.shape[:2]
    bg_k = max(31, (max(h, w) // 12) | 1)
    bg = cv2.GaussianBlur(gray, (bg_k, bg_k), 0)
    norm = np.clip((gray.astype(np.float32) / np.maximum(bg.astype(np.float32), 1.0)) * 220.0, 0, 255)
    return cv2.normalize(norm.astype(np.uint8), None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)


def preprocess_image(image_bytes: bytes) -> bytes:
    """Membersihkan pencahayaan dan kontras gambar lalu mengembalikan bytes PNG ternormalisasi."""
    img = decode_image_bytes(image_bytes)
    if img is None:
        return image_bytes

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    norm = illumination_normalize(gray)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(norm)
    ok, buf = cv2.imencode(".png", clahe)
    return buf.tobytes() if ok else image_bytes


def normalize_crop_for_ocr(crop_bgr: np.ndarray, target_size: Tuple[int, int] = (128, 64)) -> Image.Image:
    """
    Menormalkan pencahayaan crop kata/angka serta melakukan letterbox padding
    proporsional ke kanvas putih (128x64) agar proporsi huruf/angka tidak terdistorsi.
    """
    tw, th = target_size
    if crop_bgr is None or crop_bgr.size == 0:
        return Image.new("RGB", (tw, th), color=(250, 250, 250))

    gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY) if len(crop_bgr.shape) == 3 else crop_bgr.copy()
    h, w = gray.shape[:2]
    # Gunakan padding BORDER_REPLICATE dan kernel besar agar crop angka kecil (<40px) tidak ber-halo abu-abu
    bg_k = max(31, (max(h, w) // 2) | 1)
    pad_sz = bg_k // 2
    padded_g = cv2.copyMakeBorder(gray, pad_sz, pad_sz, pad_sz, pad_sz, cv2.BORDER_REPLICATE)
    bg_full = cv2.GaussianBlur(padded_g, (bg_k, bg_k), 0)
    bg = bg_full[pad_sz : pad_sz + h, pad_sz : pad_sz + w]
    norm = np.clip((gray.astype(np.float32) / np.maximum(bg.astype(np.float32), 1.0)) * 238.0, 0, 255).astype(np.uint8)
    p5, p85 = np.percentile(norm, [5, 85])
    if p85 - p5 > 12:
        stretched = np.clip((norm.astype(np.float32) - p5) * (250.0 / max(1.0, p85 - p5)), 0, 255).astype(np.uint8)
    else:
        stretched = norm

    # Letterbox proporsional (sisakan margin 4px di tiap sisi agar tidak memotong tepi huruf)
    inner_w = max(8, tw - 8)
    inner_h = max(8, th - 8)
    scale = min(inner_w / float(max(1, w)), inner_h / float(max(1, h)))
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_CUBIC
    resized = cv2.resize(stretched, (new_w, new_h), interpolation=interp)

    canvas = np.full((th, tw), 250, dtype=np.uint8)
    y_off = (th - new_h) // 2
    x_off = (tw - new_w) // 2
    canvas[y_off : y_off + new_h, x_off : x_off + new_w] = resized

    rgb = cv2.cvtColor(canvas, cv2.COLOR_GRAY2RGB)
    return Image.fromarray(rgb)


def build_ink_mask(img: np.ndarray) -> np.ndarray:
    """
    Menghasilkan binary mask tinta tulisan tangan (foreground=255) dengan:
    - Normalisasi iluminasi Gaussian (tahan foto gelap/bayangan),
    - Penghapusan garis buku horizontal & garis margin vertikal tipis,
    - Penekanan latar meja/karpet bertekstur dan berwarna di tepi foto.
    """
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img.copy()

    bg_k = max(31, (max(h, w) // 12) | 1)
    bg = cv2.GaussianBlur(gray, (bg_k, bg_k), 0)
    norm = np.clip((gray.astype(np.float32) / np.maximum(bg.astype(np.float32), 1.0)) * 220.0, 0, 255).astype(np.uint8)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(norm)
    blurred = cv2.GaussianBlur(clahe, (3, 3), 0)

    block_size = max(15, (max(h, w) // 50) | 1)
    thresh = cv2.adaptiveThreshold(
        blurred,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        block_size,
        12,
    )

    norm_bg = cv2.GaussianBlur(norm, (bg_k, bg_k), 0)
    norm_diff = cv2.subtract(norm_bg, norm)
    cleaned = cv2.bitwise_and(thresh, (norm_diff > 12).astype(np.uint8) * 255)

    # Hapus garis horizontal panjang buku tulis (termasuk segmen terputus) serta garis vertikal margin penuh
    h_len = max(32, int(w * 0.12))
    v_len = max(55, int(h * 0.08))
    horiz_lines = cv2.morphologyEx(cleaned, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (h_len, 1)))
    vert_lines = cv2.morphologyEx(cleaned, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, v_len)))
    cleaned = cv2.subtract(cleaned, horiz_lines)
    cleaned = cv2.subtract(cleaned, vert_lines)

    # Tekan tepi karpet/meja bertekstur & berwarna (tanpa mengganggu bayangan netral pada kertas putih)
    if len(img.shape) == 3 and max(h, w) >= 500:
        small_bg = cv2.GaussianBlur(gray, (25, 25), 0).astype(np.float32)
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        sat_smooth = cv2.GaussianBlur(hsv[:, :, 1], (25, 25), 0).astype(np.float32)
        center_sat = float(np.median(sat_smooth[h // 4 : 3 * h // 4, w // 4 : 3 * w // 4]))
        paper_ref = float(np.percentile(small_bg, 85))
        abs_hf = cv2.absdiff(gray, cv2.GaussianBlur(gray, (9, 9), 0))
        hf = cv2.blur(abs_hf.astype(np.float32), (35, 35))
        sat_delta = sat_smooth - center_sat
        dark_margin = small_bg < (paper_ref - 28.0)
        colored_textured_bg = ((sat_delta > 30.0) & dark_margin) | ((sat_delta > 20.0) & dark_margin & (hf > 4.0) & (sat_smooth > 28.0))
        n_c, lbl_c, st_c, _ = cv2.connectedComponentsWithStats(colored_textured_bg.astype(np.uint8), connectivity=8)
        border_ctb = np.zeros((h, w), dtype=np.uint8)
        for cid in range(1, n_c):
            cx_c, cy_c, cw_c, ch_c, carea = st_c[cid]
            if (cx_c <= 4 or cy_c <= 4 or (cx_c + cw_c) >= w - 4 or (cy_c + ch_c) >= h - 4) and carea < h * w * 0.45:
                comp_mask = lbl_c == cid
                # Bayangan mulus di atas kertas putih memiliki kuartil-1 tekstur rendah (<3.8),
                # sedangkan karpet/meja bertekstur memiliki tekstur seragam di seluruh area.
                if carea >= 200 and float(np.percentile(hf[comp_mask], 25)) >= 3.8:
                    border_ctb[comp_mask] = 255
        if float(np.mean(border_ctb > 0)) > 0.01:
            cb_u8 = cv2.dilate(border_ctb, np.ones((17, 17), np.uint8))
            cleaned = cv2.bitwise_and(cleaned, cv2.bitwise_not(cb_u8))

        # Jika kertas nota kecil/terpusat di atas lantai/meja gelap/netral (semua tepi luar lebih gelap),
        # isolasi area dalam kertas agar nat keramik lantai & ring spiral di tepi atas terbuang bersih.
        bg_u8 = np.clip(small_bg, 0, 255).astype(np.uint8)
        otsu_val, _ = cv2.threshold(bg_u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        edge_max_med = max(
            float(np.median(bg_u8[:16, :])),
            float(np.median(bg_u8[-16:, :])),
            float(np.median(bg_u8[:, :16])),
            float(np.median(bg_u8[:, -16:])),
        )
        otsu_gap = max(10.0, float(otsu_val) * 0.12)
        if edge_max_med < float(otsu_val) - otsu_gap:
            sheet_cand = (bg_u8 >= otsu_val).astype(np.uint8) * 255
            sheet_cand = cv2.morphologyEx(sheet_cand, cv2.MORPH_CLOSE, np.ones((21, 21), np.uint8))
            n_s, l_s, s_s, _ = cv2.connectedComponentsWithStats(sheet_cand, connectivity=8)
            if n_s > 1:
                best_s = 1 + int(np.argmax(s_s[1:, cv2.CC_STAT_AREA]))
                sx, sy, sw, sh, sarea = s_s[best_s]
                area_frac = float(sarea) / float(h * w)
                rect_ratio = float(sarea) / float(max(1, sw * sh))
                interior_med = float(np.median(bg_u8[sy : sy + sh, sx : sx + sw]))
                if (
                    0.12 < area_frac < 0.55
                    and rect_ratio > 0.72
                    and interior_med >= edge_max_med + max(24.0, interior_med * 0.20)
                    and sw < w * 0.74
                    and sh < h * 0.64
                    and sx > w * 0.06
                    and (sx + sw) < w * 0.94
                    and sy > h * 0.10
                    and (sy + sh) < h * 0.88
                ):
                    sheet_mask = (l_s == best_s).astype(np.uint8) * 255
                    sheet_mask = cv2.erode(sheet_mask, np.ones((21, 21), np.uint8))
                    # Hapus komponen kawat spiral yang berakar di pita tepi atas kertas sebelum pemangkasan
                    spiral_root_y = sy + max(18, int(sh * 0.095))
                    spiral_max_y = sy + max(30, int(sh * 0.16))
                    n_sp, lbl_sp, st_sp, _ = cv2.connectedComponentsWithStats(cleaned, connectivity=8)
                    for cid in range(1, n_sp):
                        bx_s, by_s, bw_s, bh_s, _ = st_sp[cid]
                        if (
                            by_s <= spiral_root_y
                            and (by_s + bh_s) <= spiral_max_y
                            and (bx_s + bw_s) >= sx
                            and bx_s <= (sx + sw)
                        ):
                            cleaned[lbl_sp == cid] = 0
                    # Pangkas tipis tepi paling atas (potensi sisa kawat spiral buku)
                    top_trim = sy + max(18, int(sh * 0.085))
                    sheet_mask[:top_trim, :] = 0
                    cleaned = cv2.bitwise_and(cleaned, sheet_mask)

    return cleaned


def _estimate_char_height(boxes: List[Tuple[int, int, int, int]], img_height: int) -> float:
    """Mengestimasi skala tinggi huruf dominan (persentil ke-75 agar kebal bintik noise & spiral)."""
    if not boxes:
        return 20.0
    cand_h = [bh for (_, _, _, bh) in boxes if bh <= img_height * 0.055]
    if cand_h:
        return float(np.percentile(cand_h, 75))
    return float(np.median([bh for (_, _, _, bh) in boxes]))


def _drop_hollow_checkboxes(
    boxes: List[Tuple[int, int, int, int]],
    ink_mask: Optional[np.ndarray],
    img_width: int,
    char_h: float,
) -> List[Tuple[int, int, int, int]]:
    """Menghapus deretan kotak centang kosong tercetak di tepi kiri buku nota."""
    if ink_mask is None or len(boxes) < 10:
        return boxes

    hollow_xs: List[int] = []
    for bx, by, bw, bh in boxes:
        if bx < img_width * 0.22 and 0.8 <= (bw / max(1, bh)) <= 3.5 and bw >= char_h * 0.8:
            cy1, cy2 = by + max(1, bh // 4), by + max(2, (3 * bh) // 4)
            cx1, cx2 = bx + max(1, bw // 4), bx + max(2, (3 * bw) // 4)
            center = ink_mask[cy1:cy2, cx1:cx2]
            if center.size > 0 and float(np.mean(center > 0)) < 0.06:
                hollow_xs.append(bx)

    if len(hollow_xs) < 5:
        return boxes

    hx_med = float(np.median(hollow_xs))
    kept: List[Tuple[int, int, int, int]] = []
    for bx, by, bw, bh in boxes:
        if abs(bx - hx_med) <= char_h * 0.8:
            cy1, cy2 = by + max(1, bh // 4), by + max(2, (3 * bh) // 4)
            cx1, cx2 = bx + max(1, bw // 4), bx + max(2, (3 * bw) // 4)
            center = ink_mask[cy1:cy2, cx1:cx2]
            if center.size > 0 and float(center.mean()) < 20.0:
                continue
        kept.append((bx, by, bw, bh))
    return kept if kept else boxes


def _estimate_left_column_start(
    boxes: List[Tuple[int, int, int, int]],
    img_width: int,
    char_h: float,
) -> float:
    """Menemukan batas X margin kiri kolom pesanan utama menggunakan puncak awal baris multi-karakter."""
    if not boxes:
        return 0.0

    small_c = sorted([b for b in boxes if b[3] <= char_h * 1.8], key=lambda b: b[1] + b[3] * 0.5)
    pre_rows: List[List[Tuple[int, int, int, int]]] = []
    pre_cys: List[float] = []
    y_tol = max(10.0, char_h * 0.6)
    for box in small_c:
        cy = box[1] + box[3] * 0.5
        if pre_rows and abs(cy - pre_cys[-1]) <= y_tol:
            pre_rows[-1].append(box)
            pre_cys[-1] = float(np.mean([b[1] + b[3] * 0.5 for b in pre_rows[-1]]))
        else:
            pre_rows.append([box])
            pre_cys.append(cy)

    row_starts = [
        min(b[0] for b in row)
        for row in pre_rows
        if len(row) >= 2 and (max(b[0] + b[2] for b in row) - min(b[0] for b in row)) >= char_h * 1.2
    ]
    if len(row_starts) >= 4:
        nbins = max(10, min(32, int(img_width / max(24.0, char_h * 1.4))))
        hist, edges = np.histogram(row_starts, bins=nbins, range=(0, img_width))
        smoothed = np.convolve(hist, [1, 1, 1], mode="same")
        major_bins = np.where(smoothed >= max(2.0, float(smoothed.max()) * 0.55))[0]
        best_bin = int(major_bins[0]) if len(major_bins) > 0 else int(np.argmax(smoothed))
        return max(0.0, float(edges[best_bin]) - max(10.0, char_h * 0.5))

    return float(np.percentile([b[0] for b in boxes], 10))


def _filter_left_column_boxes(
    boxes: List[Tuple[int, int, int, int]],
    img_width: int,
    img_height: int = 1000,
    col_start_x: Optional[float] = None,
    char_h: Optional[float] = None,
) -> List[Tuple[int, int, int, int]]:
    """
    Mengabaikan kurung kurawal '}' secara lokal per rentang Y-nya serta menjaga kata panjang
    di baris lain agar tidak terpotong oleh brace yang posisinya lebih ke kiri.
    """
    if not boxes:
        return []

    est_h = char_h if char_h is not None else _estimate_char_height(boxes, img_height)
    left_origin = col_start_x if col_start_x is not None else _estimate_left_column_start(boxes, img_width, est_h)

    braces: List[Tuple[int, int, int, int]] = []
    char_boxes: List[Tuple[int, int, int, int]] = []
    max_brace_h = min(img_height * 0.25, max(est_h * 11.0, 180.0))
    for bx, by, bw, bh in boxes:
        is_brace = (
            max(est_h * 2.0, 36.0) < bh <= max_brace_h
            and bh > bw * 1.35
            and bx > max(img_width * 0.22, left_origin + est_h * 2.4)
        )
        if is_brace:
            braces.append((bx, by, bw, bh))
        else:
            char_boxes.append((bx, by, bw, bh))

    if not char_boxes:
        return []

    kept: List[Tuple[int, int, int, int]] = []
    for bx, by, bw, bh in char_boxes:
        cx = bx + bw * 0.5
        cy = by + bh * 0.5
        if any(
            (ry - est_h * 0.35) <= cy <= (ry + rh + est_h * 0.35) and cx >= rx - 2
            for rx, ry, _, rh in braces
        ):
            continue
        kept.append((bx, by, bw, bh))

    return kept if kept else char_boxes


def _cluster_rows_and_tokens(
    boxes: List[Tuple[int, int, int, int]],
    img_width: Optional[int] = None,
    col_start_x: Optional[float] = None,
    char_h: Optional[float] = None,
    ink_mask: Optional[np.ndarray] = None,
) -> List[Dict[str, Any]]:
    """Mengelompokkan bounding box berdasarkan Y (baris), memotong harga kanan berjarak jauh, lalu menyatukan token."""
    if not boxes:
        return []

    est_h = char_h if char_h is not None else float(np.median([b[3] for b in boxes]))
    w_ref = float(img_width) if img_width else float(max(b[0] + b[2] for b in boxes) + 40)
    origin_x = col_start_x if col_start_x is not None else float(np.percentile([b[0] for b in boxes], 10))

    row_y_tol = max(12.0, est_h * 0.65)
    sorted_by_y = sorted(boxes, key=lambda b: b[1] + b[3] * 0.5)
    raw_rows: List[List[Tuple[int, int, int, int]]] = []
    row_centers: List[float] = []

    for box in sorted_by_y:
        cy = box[1] + box[3] * 0.5
        if raw_rows and abs(cy - row_centers[-1]) <= row_y_tol:
            raw_rows[-1].append(box)
            row_centers[-1] = float(np.mean([b[1] + b[3] * 0.5 for b in raw_rows[-1]]))
        else:
            raw_rows.append([box])
            row_centers.append(cy)

    structured_rows: List[Dict[str, Any]] = []
    token_gap_tol = max(3.5, est_h * 0.28)

    for row in raw_rows:
        row_sorted = sorted([b for b in row if b[0] >= origin_x - est_h * 2.0], key=lambda b: b[0])
        if not row_sorted:
            continue
        # Buang fragmen tepi kotak centang/garis margin di paling kiri jika terpisah celah lebar dari teks utama
        while len(row_sorted) >= 2:
            left_b = row_sorted[0]
            gap_left = row_sorted[1][0] - (left_b[0] + left_b[2])
            at_left_edge = left_b[0] <= max(8.0, w_ref * 0.025) and row_sorted[-1][0] > w_ref * 0.07
            if at_left_edge or (
                gap_left > max(est_h * 1.25, w_ref * 0.045)
                and (left_b[0] < w_ref * 0.14 or left_b[0] < origin_x - est_h * 0.6 or left_b[2] <= max(10.0, est_h * 0.38))
            ):
                row_sorted.pop(0)
            else:
                break
        if img_width and row_sorted[0][0] > max(w_ref * 0.55, origin_x + max(est_h * 7.5, w_ref * 0.32)):
            continue

        # Potong angka harga di kolom kanan jika terpisah celah lebar
        row_anchor_x = min(origin_x, float(row_sorted[0][0]))
        cutoff_idx = len(row_sorted)
        for idx in range(len(row_sorted) - 1):
            curr_end = row_sorted[idx][0] + row_sorted[idx][2]
            next_start = row_sorted[idx + 1][0]
            gap = next_start - curr_end
            # Jangan memotong celah antara digit qty tunggal di idx==0 dan awal nama menu di kolom kiri
            if idx == 0 and row_sorted[0][2] <= est_h * 1.45 and next_start <= origin_x + max(est_h * 7.0, w_ref * 0.28):
                continue
            min_price_x = (
                row_anchor_x + max(est_h * 3.8, w_ref * 0.10)
                if idx >= 1
                else origin_x + max(est_h * 4.5, w_ref * 0.12)
            )
            if gap > max(est_h * 1.85, w_ref * 0.055) and next_start > min_price_x:
                cutoff_idx = idx + 1
                break
        row_sorted = row_sorted[:cutoff_idx]
        if not row_sorted:
            continue

        merged_tokens: List[Tuple[int, int, int, int]] = []
        for bx, by, bw, bh in row_sorted:
            if not merged_tokens:
                merged_tokens.append((bx, by, bw, bh))
                continue
            px, py, pw, ph = merged_tokens[-1]
            if bx - (px + pw) <= token_gap_tol:
                nx = min(px, bx)
                ny = min(py, by)
                nx2 = max(px + pw, bx + bw)
                ny2 = max(py + ph, by + bh)
                merged_tokens[-1] = (nx, ny, nx2 - nx, ny2 - ny)
            else:
                merged_tokens.append((bx, by, bw, bh))

        rx = min(b[0] for b in merged_tokens)
        ry = min(b[1] for b in merged_tokens)
        rx2 = max(b[0] + b[2] for b in merged_tokens)
        ry2 = max(b[1] + b[3] for b in merged_tokens)

        total_bw = sum(b[2] for b in merged_tokens)
        if total_bw < max(8.0, est_h * 0.8) and (ry2 - ry) < est_h * 0.9:
            continue
        if (rx2 - rx) < est_h * 1.1 and len(merged_tokens) == 1:
            continue

        # Tolak baris berbintik meja terrazzo/karpet atau kotak bayangan kosong (terutama tepi atas/bawah)
        if ink_mask is not None and w_ref >= 500:
            h_img = ink_mask.shape[0]
            patch_ink = ink_mask[max(0, ry) : min(h_img, ry2), max(0, rx) : min(ink_mask.shape[1], rx2)]
            if patch_ink.size > 0:
                ink_density = float(np.mean(patch_ink > 0))
                near_vert_edge = (ry < h_img * 0.03) or (ry2 > h_img * 0.92)
                if near_vert_edge and (len(merged_tokens) >= 6 or (rx2 - rx) > w_ref * 0.42):
                    continue
                min_density = 0.048 if near_vert_edge else 0.03
                if (rx2 - rx) > max(120, int(est_h * 3.5)) and ink_density < min_density:
                    continue
                n_cc, _, stats_cc, _ = cv2.connectedComponentsWithStats(patch_ink, connectivity=8)
                if n_cc > 1:
                    areas = stats_cc[1:, cv2.CC_STAT_AREA]
                    heights_cc = stats_cc[1:, cv2.CC_STAT_HEIGHT]
                    max_area = int(areas.max())
                    max_h = int(heights_cc.max())
                    min_edge_area = max(28, int(est_h * 1.5)) if near_vert_edge else max(24, int(est_h * 1.35))
                    if max_h < max(10, int(est_h * 0.52)) or max_area < min_edge_area:
                        continue
                    tiny_cnt = int(np.sum(areas < 14))
                    if len(areas) >= 8 and tiny_cnt > len(areas) * 0.72 and max_area < est_h * 3.5:
                        continue

        structured_rows.append(
            {
                "row_bbox": [rx, ry, rx2 - rx, ry2 - ry],
                "token_bboxes": [list(t) for t in merged_tokens],
            }
        )

    # Buang outlier X jauh di luar blok kolom utama (kiri tepi maupun fragmen 1-token jauh di kanan)
    if len(structured_rows) >= 4:
        multi_xs = [r["row_bbox"][0] for r in structured_rows if len(r["token_bboxes"]) >= 2]
        col_anchor = float(np.median(multi_xs)) if multi_xs else float(np.median([r["row_bbox"][0] for r in structured_rows]))
        structured_rows = [
            r
            for r in structured_rows
            if not (len(r["token_bboxes"]) == 1 and r["row_bbox"][0] > col_anchor + max(est_h * 3.5, w_ref * 0.10))
            and r["row_bbox"][0] >= col_anchor - max(est_h * 3.2, w_ref * 0.12)
        ]

    return structured_rows


def _detect_ruled_line_segments(img: np.ndarray, max_angle: float = 35.0) -> List[Tuple[float, float]]:
    """Mendeteksi segmen garis buku panjang beserta (y_tengah, sudut_derajat) sebelum pembersihan garis."""
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img
    bg_k = max(31, (max(h, w) // 16) | 1)
    bg = cv2.GaussianBlur(gray, (bg_k, bg_k), 0)
    diff = cv2.subtract(bg, gray)
    edges = (diff > 10).astype(np.uint8) * 255
    lines = cv2.HoughLinesP(
        edges,
        1,
        np.pi / 360.0,
        threshold=max(60, int(w * 0.14)),
        minLineLength=max(90, int(w * 0.25)),
        maxLineGap=max(12, int(w * 0.02)),
    )
    segs: List[Tuple[float, float]] = []
    if lines is None:
        return segs
    min_len = max(90.0, w * 0.25)
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        dx, dy = float(x2 - x1), float(y2 - y1)
        if float(np.hypot(dx, dy)) < min_len:
            continue
        ang = float(np.degrees(np.arctan2(dy, dx)))
        if ang > 90.0:
            ang -= 180.0
        elif ang < -90.0:
            ang += 180.0
        if -max_angle <= ang <= max_angle:
            segs.append((0.5 * (y1 + y2), ang))
    return segs


def _rotate_image_expanded(img: np.ndarray, angle_deg: float) -> np.ndarray:
    """Memutar gambar sebesar angle_deg dengan perluasan kanvas agar tepi tulisan tidak terpotong."""
    h, w = img.shape[:2]
    rad = np.deg2rad(angle_deg)
    cos_a, sin_a = abs(np.cos(rad)), abs(np.sin(rad))
    nw = max(1, int(round(h * sin_a + w * cos_a)))
    nh = max(1, int(round(h * cos_a + w * sin_a)))
    mat = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), angle_deg, 1.0)
    mat[0, 2] += (nw - w) * 0.5
    mat[1, 2] += (nh - h) * 0.5
    return cv2.warpAffine(img, mat, (nw, nh), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def _deskew_if_tilted(
    img: np.ndarray,
    min_angle: float = 1.5,
    max_angle: float = 35.0,
) -> np.ndarray:
    """
    Meluruskan foto nota miring secara aman (1.5° s/d 35°):
    1. Jika terdapat garis buku sejajar/mengerucut di >=5 pita vertikal, koreksi perspective keystone
       atau rotasi seragam (foto yang sudah tegak tetap identik 100%).
    2. Jika kertas polos tanpa garis buku, gunakan orientasi dominan blok baris tulisan (>=3.0° atau IQR ketat).
    """
    h, w = img.shape[:2]
    if max(h, w) < 500:
        return img

    segs = _detect_ruled_line_segments(img, max_angle=max_angle)
    y_bands = {int(s[0] // max(20.0, h * 0.08)) for s in segs}
    if len(segs) >= 12 and len(y_bands) >= 5:
        ys = np.array([s[0] for s in segs], dtype=np.float64)
        angs = np.array([s[1] for s in segs], dtype=np.float64)
        if np.ptp(ys) >= h * 0.25:
            top_angs = angs[ys < h * 0.40]
            bot_angs = angs[ys > h * 0.60]
            if len(top_angs) >= 4 and len(bot_angs) >= 4:
                a_top_med = float(np.median(top_angs))
                a_bot_med = float(np.median(bot_angs))
                top_iqr = float(np.percentile(top_angs, 75) - np.percentile(top_angs, 25))
                bot_iqr = float(np.percentile(bot_angs, 75) - np.percentile(bot_angs, 25))
                if top_iqr <= 6.5 and bot_iqr <= 6.5 and (abs(a_top_med) >= min_angle or abs(a_bot_med) >= min_angle):
                    slope, intercept = np.polyfit(ys, angs, 1)
                    res = np.abs(angs - (slope * ys + intercept))
                    inliers = res <= max(2.5, float(np.median(res)) * 2.2)
                    if int(np.sum(inliers)) >= 10:
                        slope, intercept = np.polyfit(ys[inliers], angs[inliers], 1)
                        ang_0 = float(np.clip(intercept, -max_angle, max_angle))
                        ang_h = float(np.clip(slope * h + intercept, -max_angle, max_angle))
                        if abs(ang_0 - ang_h) >= 2.5 and abs(ang_0) <= 25.0 and abs(ang_h) <= 25.0:
                            dy0 = 0.5 * w * np.tan(np.deg2rad(ang_0))
                            dyh = 0.5 * w * np.tan(np.deg2rad(ang_h))
                            src = np.float32([
                                [0.0, -dy0],
                                [float(w), dy0],
                                [float(w), float(h) + dyh],
                                [0.0, float(h) - dyh],
                            ])
                            dst = np.float32([[0.0, 0.0], [float(w), 0.0], [float(w), float(h)], [0.0, float(h)]])
                            mat = cv2.getPerspectiveTransform(src, dst)
                            return cv2.warpPerspective(img, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

        med_ang = float(np.median(angs))
        iqr = float(np.percentile(angs, 75) - np.percentile(angs, 25))
        if min_angle <= abs(med_ang) <= max_angle and iqr <= 5.0:
            return _rotate_image_expanded(img, med_ang)

    ink = build_ink_mask(img)
    if cv2.countNonZero(ink) == 0:
        return img

    bar_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(21, int(w * 0.025)), 5))
    bars = cv2.dilate(ink, bar_k, iterations=1)
    contours, _ = cv2.findContours(bars, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    angles: List[float] = []
    min_bar_w = max(40, int(w * 0.04))
    for cnt in contours:
        (_, _), (rw, rh), ang = cv2.minAreaRect(cnt)
        if rw < rh:
            rw, rh = rh, rw
            ang += 90.0
        if ang > 45.0:
            ang -= 90.0
        elif ang < -45.0:
            ang += 90.0
        if rw >= min_bar_w and rh >= 8 and rw >= rh * 1.8 and -max_angle <= ang <= max_angle:
            angles.append(float(ang))

    if len(angles) < 5:
        return img

    med_angle = float(np.median(angles))
    iqr_text = float(np.percentile(angles, 75) - np.percentile(angles, 25))
    if abs(med_angle) > max_angle:
        return img
    if abs(med_angle) >= 3.0 and iqr_text <= 10.0:
        return _rotate_image_expanded(img, med_angle)
    if min_angle <= abs(med_angle) < 3.0 and iqr_text <= 3.5:
        return _rotate_image_expanded(img, med_angle)
    return img


def segment_left_column_rows(image_bytes: bytes) -> Tuple[Optional[np.ndarray], List[Dict[str, Any]]]:
    """
    Mengekstrak gambar (sudah dikoreksi EXIF, diskalakan proporsional & diluruskan jika miring)
    serta daftar baris + potongan token kolom kiri secara berurutan atas-ke-bawah.
    """
    img = decode_image_bytes(image_bytes)
    if img is None:
        return None, []

    img = _deskew_if_tilted(img)
    ink = build_ink_mask(img)
    if cv2.countNonZero(ink) == 0:
        return img, []

    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 3))
    connected = cv2.dilate(ink, kernel, iterations=1)
    contours, _ = cv2.findContours(connected, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    img_h, img_w = ink.shape
    min_bh = max(6, int(img_h * 0.0075))
    min_bw = max(3, int(img_w * 0.003))
    raw_boxes: List[Tuple[int, int, int, int]] = []
    for cnt in contours:
        bx, by, bw, bh = cv2.boundingRect(cnt)
        if bh < min_bh or bw < min_bw:
            continue
        if (bw * bh) < max(18, int(img_h * img_w * 0.00002)):
            continue
        if bw > bh * 8.5 and bh <= max(10, int(img_h * 0.012)):
            continue
        if bh > bw * 6.0 and bw <= max(12, int(img_w * 0.015)) and bh > img_h * 0.07:
            continue
        if bw > img_w * 0.45 or bh > img_h * 0.30:
            continue
        raw_boxes.append((bx, by, bw, bh))

    if not raw_boxes:
        return img, []

    char_h = _estimate_char_height(raw_boxes, img_h)
    min_keep_h = min(max(min_bh, char_h * 0.40), max(min_bh, img_h * 0.011))
    filtered = [b for b in raw_boxes if b[3] >= min_keep_h]
    # Buang kotak artefak besar non-teks (cincin spiral / sudut kertas kosong)
    filtered = [
        b for b in filtered
        if not (
            (b[2] * b[3] > max(3500, img_h * img_w * 0.003))
            and float(np.mean(ink[b[1] : b[1] + b[3], b[0] : b[0] + b[2]] > 0)) < 0.14
        )
    ]
    filtered = _drop_hollow_checkboxes(filtered, ink, img_w, char_h)
    if not filtered:
        return img, []

    col_start_x = _estimate_left_column_start(filtered, img_w, char_h)
    left_boxes = _filter_left_column_boxes(filtered, img_w, img_h, col_start_x=col_start_x, char_h=char_h)
    rows = _cluster_rows_and_tokens(
        left_boxes,
        img_width=img_w,
        col_start_x=col_start_x,
        char_h=char_h,
        ink_mask=ink,
    )
    return img, rows


def split_row_qty_and_item_bboxes(
    img: np.ndarray,
    row: Dict[str, Any],
) -> Tuple[Optional[List[int]], List[int]]:
    """
    Memisahkan satu baris nota kolom kiri menjadi pasangan bbox (qty_bbox, item_bbox).
    Jika token sudah terpisah (>1), token kiri dianggap kandidat angka qty dan sisa token
    digabung menjadi satu bbox menu penuh ('Es Teh', 'Teh Hangat', 'Es Teler', 'Air Mineral').
    Jika hanya ada 1 token lebar (tulisan rapat '1 MP' / '2 MK'), dicari celah proyeksi vertikal
    setelah membersihkan garis buku horizontal.
    """
    tokens: List[List[int]] = row.get("token_bboxes") or []
    rx, ry, rw, rh = row["row_bbox"]

    if len(tokens) >= 2:
        t0 = tokens[0]
        _, _, tw, th = t0
        if tw <= max(th * 1.6, 8.0) and tw < rw * 0.48:
            rest = tokens[1:]
            ix1 = min(b[0] for b in rest)
            iy1 = min(b[1] for b in rest)
            ix2 = max(b[0] + b[2] for b in rest)
            iy2 = max(b[1] + b[3] for b in rest)
            return list(t0), [ix1, iy1, ix2 - ix1, iy2 - iy1]
        return None, [rx, ry, rw, rh]

    if img is not None and rw > max(rh * 1.30, 22.0):
        h_img, w_img = img.shape[:2]
        y1, y2 = max(0, ry), min(h_img, ry + rh)
        x1, x2 = max(0, rx), min(w_img, rx + rw)
        patch = img[y1:y2, x1:x2]
        if patch.size > 0 and patch.shape[1] >= 16:
            gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY) if len(patch.shape) == 3 else patch
            bg_p = cv2.GaussianBlur(gray, (max(15, (max(rh, rw) // 2) | 1), max(15, (max(rh, rw) // 2) | 1)), 0)
            rel_ink = np.clip((cv2.subtract(bg_p, gray).astype(np.float32) * 255.0) / np.maximum(bg_p.astype(np.float32), 40.0), 0, 255).astype(np.uint8)
            th_inv = (rel_ink > 34).astype(np.uint8) * 255
            h_line_k = cv2.getStructuringElement(cv2.MORPH_RECT, (max(12, int(rw * 0.45)), 1))
            th_inv = cv2.subtract(th_inv, cv2.morphologyEx(th_inv, cv2.MORPH_OPEN, h_line_k))
            col_sum = np.sum(th_inv > 0, axis=0)
            s_lo = max(3, int(rw * 0.08))
            s_hi = min(rw - 6, int(rw * 0.44))
            if s_hi > s_lo:
                sub = col_sum[s_lo:s_hi]
                min_pos = int(np.argmin(sub))
                split_x = s_lo + min_pos
                valley_val = int(sub[min_pos])
                left_ink = int(np.sum(col_sum[:split_x]))
                if valley_val <= max(2, int(rh * 0.14)) and left_ink >= max(8, int(rh * 0.30)) and (rw - split_x) >= max(8, int(rh * 0.50)):
                    return [rx, ry, split_x, rh], [rx + split_x, ry, rw - split_x, rh]

    return None, [rx, ry, rw, rh]

