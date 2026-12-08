"""
Layanan Custom OCR Lokal untuk Rekapitulasi Catatan Transaksi Harian (Stage 1).
- Mendukung arsitektur ResNet18 maupun MobileNetV2 sesuai hasil evaluasi terbaik.
- Fokus ke kolom kiri (qty + kode makanan / nama minuman), mengabaikan '}' & harga kanan.
- Grouping baris berbasis koordinat Y + pemisahan token (qty, item phrase) konsisten.
- Tidak pernah mengarang baris dummy hardcoded ketika gambar kosong/gagal terbaca.
"""

import hashlib
import os
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Tuple
import cv2
import numpy as np
from PIL import Image
import torch
import torch.nn as nn
from torchvision import models, transforms

from app.matching.normalize import normalize_item_name, parse_qty_and_item
from app.pipeline.confidence import calculate_confidence, needs_manual_review
from app.pipeline.preprocess import (
    normalize_crop_for_ocr,
    segment_left_column_rows,
    split_row_qty_and_item_bboxes,
)

_DEFAULT_WEIGHTS_PATH = Path(__file__).resolve().parent / "ocr_handwriting_best.pth"
_ALT_DATA_SCIENCE_WEIGHTS = Path(__file__).resolve().parents[3] / "data-science" / "models" / "ocr_handwriting_best.pth"

# Pemetaan token model .pth lama ke singkatan/nama standar katalog baru
_LEGACY_TOKEN_MAP = {
    "MAP": "MP",
    "MAB": "MB",
    "MAK": "MK",
    "ESTEH": "es teh",
    "TEH": "teh hangat",
    "TELER": "es teler",
}

_QTY_TOKENS = {"1", "2", "3", "4", "5", "6", "7", "8", "9"}
# Hasil kalibrasi pada split val/ (254 crop valid + 77 unknown + halaman penuh val + unknown_05):
# 0.35 mempertahankan 254/254 crop valid, 0 FP pada unknown_05, dan lebih aman dari noise dibanding 0.32.
_CROP_CONF_THRESHOLD = 0.35
_OCR_BATCH_SIZE = 64


def _build_ocr_backbone(arch: str, num_classes: int) -> nn.Module:
    """Membangun kepala klasifikasi PyTorch sesuai arsitektur tersimpan di checkpoint."""
    normalized_arch = (arch or "resnet18").lower().strip()
    if normalized_arch == "mobilenet_v2":
        model = models.mobilenet_v2(weights=None)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=0.3),
            nn.Linear(in_features, num_classes),
        )
        return model

    model = models.resnet18(weights=None)
    in_features = model.fc.in_features
    model.fc = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, num_classes),
    )
    return model


class CustomOCRService:
    """Custom OCR lokal berbasis OpenCV + PyTorch CNN (ResNet18 / MobileNetV2)."""

    def __init__(self, model_path: Optional[str] = None):
        raw_threads = (os.getenv("TORCH_NUM_THREADS") or "1").strip()
        try:
            num_threads = max(1, int(raw_threads))
        except ValueError:
            num_threads = 1
        try:
            torch.set_num_threads(num_threads)
        except RuntimeError:
            pass
        try:
            torch.set_num_interop_threads(1)
        except RuntimeError:
            pass
        cv2.setNumThreads(1)

        candidates = []
        if model_path:
            candidates.append(Path(model_path))
        candidates.extend(
            [
                _DEFAULT_WEIGHTS_PATH,
                Path("ml/app/ocr/ocr_handwriting_best.pth"),
                _ALT_DATA_SCIENCE_WEIGHTS,
                Path("data-science/models/ocr_handwriting_best.pth"),
            ]
        )

        resolved_path = next((p for p in candidates if p.exists()), None)
        if resolved_path is None:
            raise FileNotFoundError(
                f"Model checkpoint OCR tidak ditemukan di {[str(p) for p in candidates]}"
            )

        checkpoint = torch.load(resolved_path, map_location="cpu", weights_only=False)
        self.model_path: Path = resolved_path
        ckpt_ver = checkpoint.get("model_version")
        if ckpt_ver:
            self.model_version: str = str(ckpt_ver)
        else:
            digest = hashlib.sha256(resolved_path.read_bytes()).hexdigest()[:8]
            self.model_version = f"{resolved_path.stem}:{digest}"
        self.classes: List[str] = list(checkpoint["classes"])
        self.num_classes: int = int(checkpoint["num_classes"])
        self.architecture: str = str(checkpoint.get("model_architecture", "resnet18"))
        self.input_norm: str = str(checkpoint.get("input_norm", "raw"))
        self._unknown_idx: Optional[int] = (
            self.classes.index("unknown") if "unknown" in self.classes else None
        )
        self._qty_indices: List[int] = [i for i, c in enumerate(self.classes) if c in _QTY_TOKENS]
        self._menu_indices: List[int] = [
            i for i, c in enumerate(self.classes) if c not in _QTY_TOKENS and c != "unknown"
        ]

        self.model = _build_ocr_backbone(self.architecture, self.num_classes)
        self.model.load_state_dict(checkpoint["model_state_dict"])
        self.model.eval()

        self.transform = transforms.Compose(
            [
                transforms.Resize((64, 128)),
                transforms.ToTensor(),
                transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
            ]
        )

    def _prepare_pil_for_model(self, crop_bgr: np.ndarray) -> Image.Image:
        if self.input_norm == "illumination_letterbox_v1":
            return normalize_crop_for_ocr(crop_bgr)
        return Image.fromarray(cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB))

    @staticmethod
    def _is_blank_pil_crop(rgb_image: Image.Image) -> bool:
        """Mengecek apakah crop RGB kosong atau kontrasnya terlalu rendah untuk diinferensi."""
        gray_arr = np.array(rgb_image.convert("L"), dtype=np.uint8)
        return (
            gray_arr.size == 0
            or (int(gray_arr.max()) - int(gray_arr.min()) < 20)
            or float(np.std(gray_arr)) < 3.5
        )

    def _score_probs_for_crop(
        self,
        probs: torch.Tensor,
        allowed_indices: Optional[List[int]] = None,
    ) -> Tuple[str, float]:
        """Menghitung label dan confidence dari vektor probabilitas softmax dengan pre-masking gate."""
        top_idx = int(torch.argmax(probs).item())
        raw_max_prob = float(probs[top_idx].item())
        top2 = torch.topk(probs, k=min(2, len(probs))).values
        raw_margin = float(top2[0].item() - top2[1].item()) if len(top2) >= 2 else raw_max_prob
        entropy = float(-(probs * torch.log(probs.clamp_min(1e-9))).sum().item())

        # Cek skor kelas 'unknown' pada softmax penuh SEBELUM filtering _qty_indices/_menu_indices
        unk_prob = float(probs[self._unknown_idx].item()) if self._unknown_idx is not None else 0.0

        if allowed_indices:
            sub_probs = probs[allowed_indices]
            allowed_mass = float(sub_probs.sum().item())
            conf_t, rel_idx = torch.max(sub_probs, dim=0)
            raw_sub_val = float(conf_t.item())
            is_unknown_pred = (
                self._unknown_idx is not None
                and (top_idx == self._unknown_idx or unk_prob >= 0.30 or unk_prob >= raw_sub_val)
            )
            # Tolak fragmen noise/spiral/unknown/cross-group sebelum re-normalisasi softmax
            if (
                is_unknown_pred
                or allowed_mass < 0.50
                or raw_sub_val < _CROP_CONF_THRESHOLD
                or (entropy > 1.75 and raw_margin < 0.15)
            ):
                return "", 0.0
            pred_idx = allowed_indices[int(rel_idx.item())]
            conf_val = min(1.0, raw_sub_val / max(allowed_mass, 0.85))
            return self.classes[pred_idx], conf_val

        if self._unknown_idx is not None and (top_idx == self._unknown_idx or unk_prob >= _CROP_CONF_THRESHOLD):
            if unk_prob >= _CROP_CONF_THRESHOLD and not (entropy > 1.85 and raw_margin < 0.10):
                return "unknown", unk_prob
            return "", 0.0

        if raw_max_prob < _CROP_CONF_THRESHOLD or (entropy > 1.75 and raw_margin < 0.15):
            return "", 0.0
        return self.classes[top_idx], raw_max_prob

    def predict_crop(
        self,
        pil_image: Image.Image,
        allowed_indices: Optional[List[int]] = None,
    ) -> Tuple[str, float]:
        """Prediksi kelas dan confidence score dengan pre-masking gate agar noise tidak dipaksa cocok."""
        rgb_image = pil_image.convert("RGB")
        if self._is_blank_pil_crop(rgb_image):
            return "", 0.0

        tensor = self.transform(rgb_image).unsqueeze(0)
        with torch.inference_mode():
            outputs = self.model(tensor)
            probs = torch.softmax(outputs, dim=1)[0]
        return self._score_probs_for_crop(probs, allowed_indices=allowed_indices)

    def _crop_bbox_pil(self, img: np.ndarray, bbox: List[int], pad: int = 4) -> Optional[Image.Image]:
        h_img, w_img = img.shape[:2]
        bx, by, bw, bh = bbox
        y1 = max(0, by - pad)
        y2 = min(h_img, by + bh + pad)
        x1 = max(0, bx - pad)
        x2 = min(w_img, bx + bw + pad)
        crop = img[y1:y2, x1:x2]
        if crop.size == 0:
            return None
        return self._prepare_pil_for_model(crop)

    def extract_raw_rows(
        self,
        image_bytes: bytes,
        include_deskewed_image: bool = False,
    ) -> Dict[str, Any]:
        """
        Stage 1: Membaca foto nota kolom kiri menjadi daftar baris teks mentah.
        Mengabaikan kurung kurawal '}' dan angka harga di kolom kanan.
        """
        img, segmented_rows = segment_left_column_rows(image_bytes)
        if img is None:
            return {
                "valid_image": False,
                "raw_text": "",
                "items": [],
                "overall_confidence": 0.0,
                "perlu_tinjauan_manual": True,
            }

        if not segmented_rows:
            out: Dict[str, Any] = {
                "valid_image": True,
                "raw_text": "",
                "items": [],
                "overall_confidence": 0.0,
                "perlu_tinjauan_manual": True,
            }
            if include_deskewed_image:
                out["_deskewed_image"] = img
            return out

        seen_keys = set()
        valid_keys: List[Tuple[Tuple[int, int, int, int], int]] = []
        crop_tensors: List[torch.Tensor] = []
        probs_by_key: Dict[Tuple[Tuple[int, int, int, int], int], Optional[torch.Tensor]] = {}
        row_plans: List[
            Tuple[
                Dict[str, Any],
                Optional[List[int]],
                List[int],
                int,
                Optional[Tuple[Tuple[int, int, int, int], int]],
                Tuple[Tuple[int, int, int, int], int],
                Optional[Tuple[Tuple[int, int, int, int], int]],
            ]
        ] = []

        def _register_crop(bbox: List[int], pad: int) -> Tuple[Tuple[int, int, int, int], int]:
            key = (tuple(int(v) for v in bbox), pad)
            if key not in seen_keys:
                seen_keys.add(key)
                pil_crop = self._crop_bbox_pil(img, bbox, pad=pad)
                if pil_crop is None:
                    probs_by_key[key] = None
                else:
                    rgb_image = pil_crop.convert("RGB")
                    if self._is_blank_pil_crop(rgb_image):
                        probs_by_key[key] = None
                    else:
                        valid_keys.append(key)
                        crop_tensors.append(self.transform(rgb_image))
            return key

        for row in segmented_rows:
            qty_bbox, item_bbox = split_row_qty_and_item_bboxes(img, row)
            n_tok = len(row.get("token_bboxes") or [])
            if qty_bbox is not None:
                qty_key = _register_crop(qty_bbox, 3)
                item_key = _register_crop(item_bbox, 4)
                full_key = _register_crop(row["row_bbox"], 4)
            else:
                qty_key = None
                item_key = _register_crop(item_bbox, 4)
                full_key = None
            row_plans.append((row, qty_bbox, item_bbox, n_tok, qty_key, item_key, full_key))

        if crop_tensors:
            with torch.inference_mode():
                for start in range(0, len(crop_tensors), _OCR_BATCH_SIZE):
                    batch_tensor = torch.stack(crop_tensors[start : start + _OCR_BATCH_SIZE], dim=0)
                    outputs = self.model(batch_tensor)
                    batch_probs = torch.softmax(outputs, dim=1)
                    for offset, key in enumerate(valid_keys[start : start + _OCR_BATCH_SIZE]):
                        probs_by_key[key] = batch_probs[offset]

        def _predict_from_key(
            key: Tuple[Tuple[int, int, int, int], int],
            allowed_indices: Optional[List[int]] = None,
        ) -> Tuple[str, float]:
            probs = probs_by_key.get(key)
            if probs is None:
                return "", 0.0
            raw_label, conf = self._score_probs_for_crop(probs, allowed_indices=allowed_indices)
            return _LEGACY_TOKEN_MAP.get(raw_label, raw_label), conf

        def _unknown_prob_from_key(key: Tuple[Tuple[int, int, int, int], int]) -> float:
            if self._unknown_idx is None:
                return 0.0
            probs = probs_by_key.get(key)
            if probs is None:
                return 1.0
            return float(probs[self._unknown_idx].item())

        extracted_items: List[Dict[str, Any]] = []

        for row, qty_bbox, item_bbox, n_tok, qty_key, item_key, full_key in row_plans:
            token_labels: List[str] = []
            token_confs: List[float] = []
            qty_conf_val: Optional[float] = None
            item_conf_val: Optional[float] = None

            if qty_bbox is not None and qty_key is not None and full_key is not None:
                qty_lbl, qty_conf = _predict_from_key(
                    qty_key, allowed_indices=self._qty_indices or None
                )
                item_lbl, item_conf = _predict_from_key(
                    item_key, allowed_indices=self._menu_indices or None
                )
                full_lbl, full_conf = _predict_from_key(
                    full_key, allowed_indices=self._menu_indices or None
                )
                full_unk = _unknown_prob_from_key(full_key)

                if n_tok <= 1:
                    # Baris 1-token hasil belah paksa: wajib baris penuh tidak condong unknown & tidak bertentangan
                    consistent_full = (not full_lbl) or (full_lbl == item_lbl)
                    if (
                        full_unk < 0.22
                        and qty_bbox[2] >= 8
                        and qty_bbox[3] >= 12
                        and qty_lbl in _QTY_TOKENS
                        and qty_conf >= 0.65
                        and item_lbl
                        and item_lbl not in _QTY_TOKENS
                        and item_conf >= 0.65
                        and consistent_full
                    ):
                        token_labels = [qty_lbl, item_lbl]
                        token_confs = [qty_conf, item_conf]
                        qty_conf_val = round(float(qty_conf), 2)
                        item_conf_val = round(float(item_conf), 2)
                    elif full_lbl and full_conf >= 0.55 and full_unk < 0.22:
                        capped = min(full_conf, 0.72)
                        token_labels = [full_lbl]
                        token_confs = [capped]
                        item_conf_val = round(float(capped), 2)
                else:
                    qty_unk = _unknown_prob_from_key(qty_key)
                    if qty_lbl in _QTY_TOKENS and qty_conf >= 0.55 and item_lbl and item_lbl not in _QTY_TOKENS:
                        token_labels = [qty_lbl, item_lbl]
                        token_confs = [qty_conf, item_conf]
                        qty_conf_val = round(float(qty_conf), 2)
                        item_conf_val = round(float(item_conf), 2)
                    elif item_lbl and full_unk < 0.20 and qty_unk < 0.50:
                        chosen_lbl = item_lbl if item_conf >= full_conf else full_lbl
                        chosen_conf = min(max(item_conf, full_conf), 0.72)
                        if chosen_lbl:
                            token_labels = [chosen_lbl]
                            token_confs = [chosen_conf]
                            item_conf_val = round(float(chosen_conf), 2)
                    elif full_lbl and full_conf >= 0.65 and full_unk < 0.15 and (qty_lbl != "" or item_lbl != ""):
                        capped = min(full_conf, 0.72)
                        token_labels = [full_lbl]
                        token_confs = [capped]
                        item_conf_val = round(float(capped), 2)
            else:
                item_lbl, item_conf = _predict_from_key(
                    item_key, allowed_indices=self._menu_indices or None
                )
                if item_lbl:
                    token_labels = [item_lbl]
                    token_confs = [item_conf]
                    item_conf_val = round(float(item_conf), 2)

            if not token_labels:
                continue

            raw_line = " ".join(token_labels).strip()
            qty, raw_item, detected_pay, qty_ambiguous = parse_qty_and_item(raw_line)
            row_conf = round(float(min(token_confs)), 2) if token_confs else 0.0
            if qty_ambiguous:
                row_conf = min(row_conf, 0.65)
            pred_item = raw_item or normalize_item_name(raw_line)

            extracted_items.append(
                {
                    "row_index": len(extracted_items),
                    "raw_text": raw_line,
                    "qty": qty,
                    "raw_item": pred_item,
                    "confidence": row_conf,
                    "metode_bayar": detected_pay,
                    "bbox": list(row["row_bbox"]),
                    "qty_bbox": list(qty_bbox) if qty_bbox is not None else None,
                    "item_bbox": list(item_bbox) if item_bbox is not None else None,
                    "predicted_qty": qty,
                    "predicted_item": pred_item,
                    "qty_confidence": qty_conf_val,
                    "item_confidence": item_conf_val if item_conf_val is not None else row_conf,
                }
            )

        raw_text = "\n".join(item["raw_text"] for item in extracted_items)
        overall_conf = calculate_confidence(extracted_items)
        manual_review = needs_manual_review(extracted_items)

        result: Dict[str, Any] = {
            "valid_image": True,
            "raw_text": raw_text,
            "items": extracted_items,
            "overall_confidence": overall_conf,
            "perlu_tinjauan_manual": manual_review,
        }
        if include_deskewed_image:
            result["_deskewed_image"] = img
        return result


_ocr_instance: Optional[CustomOCRService] = None
_ocr_lock = threading.Lock()


def get_ocr_service() -> CustomOCRService:
    """Mengembalikan singleton CustomOCRService."""
    global _ocr_instance
    with _ocr_lock:
        if _ocr_instance is None:
            _ocr_instance = CustomOCRService()
        return _ocr_instance


def reload_ocr_service(model_path: Optional[str] = None) -> CustomOCRService:
    """Memuat ulang singleton CustomOCRService dari checkpoint bobot .pth terbaru."""
    global _ocr_instance
    with _ocr_lock:
        _ocr_instance = CustomOCRService(model_path=model_path)
        return _ocr_instance
