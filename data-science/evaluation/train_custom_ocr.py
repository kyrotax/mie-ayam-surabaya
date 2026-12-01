"""
Training & Evaluasi 2 Model Custom OCR (MobileNetV2 vs ResNet18) — Tahap 2B (14 Kelas).
Menggunakan dataset gabungan crop nyata UMKM (split per halaman/lembar bebas leakage),
WeightedRandomSampler agar crop tulisan tangan asli tidak tenggelam oleh font sintetis,
augmentasi online (affine, blur, noise, brightness/contrast), serta pemilihan model
dan epoch terbaik HANYA menggunakan val/ (test/ disentuh tepat sekali di evaluasi akhir).

Menghasilkan:
- Model terbaik: data-science/models/ocr_handwriting_best.pth & ml/app/ocr/ocr_handwriting_best.pth
- Daftar kelas: ml/app/ocr/ocr_classes.json
- Laporan evaluasi lengkap (Real Held-out UMKM + Unknown + Unseen Font Generalization):
  data-science/evaluation/reports/ocr_evaluation_report.md
"""

import argparse
import copy
import json
import os
import random
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Dict, List, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from sklearn.metrics import accuracy_score, classification_report, f1_score
from torch.utils.data import ConcatDataset, DataLoader, Subset, WeightedRandomSampler
from torchvision import datasets, models, transforms

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)


class RandomGaussianNoise:
    """Menambahkan Gaussian noise ringan secara online pada tensor [0, 1]."""

    def __init__(self, std_range: Tuple[float, float] = (0.01, 0.04), p: float = 0.25):
        self.std_range = std_range
        self.p = p

    def __call__(self, tensor: torch.Tensor) -> torch.Tensor:
        if random.random() >= self.p:
            return tensor
        std = random.uniform(self.std_range[0], self.std_range[1])
        noise = torch.randn_like(tensor) * std
        return torch.clamp(tensor + noise, 0.0, 1.0)


def split_train_val_indices(
    dataset: datasets.ImageFolder,
    val_ratio: float = 0.15,
    seed: int = SEED,
) -> Tuple[List[int], List[int]]:
    """
    Memisahkan train vs validation secara deterministik dari TRAIN_DIR saja (fallback bila val_dir tidak dipakai):
    - Sampel real (`real__page_XXX__...`) dibagi di level halaman (page-aware) agar bebas kebocoran halaman.
    - Sampel sintetis/MNIST (`synth__`, `mnist__`) dibagi secara stratified per (sumber, kelas).
    """
    rng = random.Random(seed)
    real_by_page: Dict[str, List[int]] = {}
    stratified_groups: Dict[Tuple[str, int], List[int]] = {}

    for idx, (path_str, label) in enumerate(dataset.samples):
        name = Path(path_str).name
        if name.startswith("real__"):
            parts = name.split("__")
            page_key = parts[1] if len(parts) > 1 else "unknown_page"
            real_by_page.setdefault(page_key, []).append(idx)
        else:
            prefix = name.split("__", 1)[0] if "__" in name else "other"
            stratified_groups.setdefault((prefix, int(label)), []).append(idx)

    train_indices: List[int] = []
    val_indices: List[int] = []

    if real_by_page:
        pages = sorted(real_by_page.keys())
        rng.shuffle(pages)
        n_val_pages = max(1, int(round(len(pages) * val_ratio))) if len(pages) > 1 else 0
        val_pages = set(pages[:n_val_pages])
        for page_key, idxs in real_by_page.items():
            if page_key in val_pages:
                val_indices.extend(idxs)
            else:
                train_indices.extend(idxs)

    for _, idxs in sorted(stratified_groups.items()):
        group_idxs = list(idxs)
        rng.shuffle(group_idxs)
        n_val = max(1, int(round(len(group_idxs) * val_ratio))) if len(group_idxs) > 1 else 0
        val_indices.extend(group_idxs[:n_val])
        train_indices.extend(group_idxs[n_val:])

    train_indices.sort()
    val_indices.sort()
    return train_indices, val_indices


def build_real_oversampling_weights(
    dataset: datasets.ImageFolder,
    indices: List[int],
    real_share: float = 0.55,
) -> Tuple[torch.Tensor, Dict[str, int]]:
    """
    Menyusun bobot WeightedRandomSampler per sampel agar:
    1. Seluruh kelas seimbang secara merata per epoch.
    2. Crop tulisan tangan asli (`real__*`) mendapat proporsi sampling `real_share` (~55%)
       sehingga tidak tenggelam oleh ribuan gambar font sintetis.
    """
    num_classes = len(dataset.classes)
    real_counts = [0] * num_classes
    synth_counts = [0] * num_classes
    is_real_flags: List[bool] = []
    sample_labels: List[int] = []

    for ds_idx in indices:
        path_str, lbl = dataset.samples[ds_idx]
        is_real = Path(path_str).name.startswith("real__")
        is_real_flags.append(is_real)
        sample_labels.append(int(lbl))
        if is_real:
            real_counts[lbl] += 1
        else:
            synth_counts[lbl] += 1

    weights = torch.zeros(len(indices), dtype=torch.double)
    for pos, (is_real, lbl) in enumerate(zip(is_real_flags, sample_labels)):
        r_cnt = real_counts[lbl]
        s_cnt = synth_counts[lbl]
        if r_cnt > 0 and s_cnt > 0:
            w = (real_share / r_cnt) if is_real else ((1.0 - real_share) / s_cnt)
        elif r_cnt > 0:
            w = 1.0 / r_cnt
        else:
            w = 1.0 / max(1, s_cnt)
        weights[pos] = w / float(num_classes)

    stats = {
        "real_train_crops": sum(real_counts),
        "synth_mnist_train_crops": sum(synth_counts),
    }
    return weights, stats


def get_dataloaders(
    train_dir: str,
    test_dir: str,
    val_dir: Optional[str] = "data-science/dataset/ocr/val",
    batch_size: int = 32,
    val_ratio: float = 0.15,
    real_share: float = 0.55,
):
    train_transforms = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.RandomAffine(
            degrees=10,
            translate=(0.06, 0.06),
            scale=(0.88, 1.10),
            shear=8,
            fill=(250, 250, 250),
        ),
        transforms.RandomApply([transforms.GaussianBlur(kernel_size=3, sigma=(0.15, 0.85))], p=0.25),
        transforms.ColorJitter(brightness=0.20, contrast=0.24),
        transforms.ToTensor(),
        RandomGaussianNoise(std_range=(0.01, 0.04), p=0.25),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    eval_transforms = transforms.Compose([
        transforms.Resize((64, 128)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    train_full_aug = datasets.ImageFolder(train_dir, transform=train_transforms)
    test_dataset = datasets.ImageFolder(test_dir, transform=eval_transforms)
    assert train_full_aug.classes == test_dataset.classes, (
        f"Mismatch classes: {train_full_aug.classes} vs {test_dataset.classes}"
    )

    use_external_val = bool(val_dir and Path(val_dir).is_dir() and any(Path(val_dir).rglob("*.png")))
    if use_external_val:
        val_dataset = datasets.ImageFolder(str(val_dir), transform=eval_transforms)
        assert train_full_aug.classes == val_dataset.classes, (
            f"Mismatch classes (train vs val): {train_full_aug.classes} vs {val_dataset.classes}"
        )
        # Pisahkan 15% sintetis/MNIST dari train_dir untuk val sintetis agar seleksi epoch/arsitektur
        # memvalidasi real val/ (100% real) sekaligus generalisasi font & unknown sintetis tanpa menyentuh test/.
        train_full_eval = datasets.ImageFolder(train_dir, transform=eval_transforms)
        rng = random.Random(SEED)
        synth_groups: Dict[Tuple[str, int], List[int]] = {}
        train_indices = []
        for idx, (path_str, lbl) in enumerate(train_full_aug.samples):
            name = Path(path_str).name
            if name.startswith("real__"):
                train_indices.append(idx)
            else:
                prefix = name.split("__", 1)[0] if "__" in name else "other"
                synth_groups.setdefault((prefix, int(lbl)), []).append(idx)
        val_synth_indices: List[int] = []
        for _, idxs in sorted(synth_groups.items()):
            g = list(idxs)
            rng.shuffle(g)
            n_val = max(1, int(round(len(g) * val_ratio))) if len(g) > 1 else 0
            val_synth_indices.extend(g[:n_val])
            train_indices.extend(g[n_val:])
        train_indices.sort()
        val_synth_indices.sort()

        train_subset = Subset(train_full_aug, train_indices)
        val_synth_subset = Subset(train_full_eval, val_synth_indices)
        val_subset = ConcatDataset([val_dataset, val_synth_subset])
        combined_val_samples = list(val_dataset.samples) + [train_full_eval.samples[i] for i in val_synth_indices]
        val_source_dataset = SimpleNamespace(samples=combined_val_samples, classes=val_dataset.classes)
        val_indices = list(range(len(combined_val_samples)))
    else:
        train_full_eval = datasets.ImageFolder(train_dir, transform=eval_transforms)
        train_indices, val_indices = split_train_val_indices(train_full_aug, val_ratio=val_ratio, seed=SEED)
        train_subset = Subset(train_full_aug, train_indices)
        val_subset = Subset(train_full_eval, val_indices)
        val_source_dataset = train_full_eval

    sample_weights, sampling_stats = build_real_oversampling_weights(
        train_full_aug, train_indices, real_share=real_share
    )
    gen = torch.Generator()
    gen.manual_seed(SEED)
    sampler = WeightedRandomSampler(
        weights=sample_weights,
        num_samples=len(train_indices),
        replacement=True,
        generator=gen,
    )

    train_loader = DataLoader(train_subset, batch_size=batch_size, sampler=sampler, num_workers=0)
    val_loader = DataLoader(val_subset, batch_size=batch_size, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_dataset, batch_size=batch_size, shuffle=False, num_workers=0)
    return (
        train_loader,
        val_loader,
        test_loader,
        train_full_aug.classes,
        train_full_aug,
        val_source_dataset,
        train_indices,
        val_indices,
        test_dataset,
        sampling_stats,
        use_external_val,
    )


def build_mobilenet_v2(num_classes: int) -> nn.Module:
    try:
        model = models.mobilenet_v2(weights=models.MobileNet_V2_Weights.DEFAULT)
    except Exception:
        model = models.mobilenet_v2(weights=None)
    in_features = model.classifier[1].in_features
    model.classifier = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, num_classes),
    )
    return model


def build_resnet18(num_classes: int) -> nn.Module:
    try:
        model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
    except Exception:
        model = models.resnet18(weights=None)
    in_features = model.fc.in_features
    model.fc = nn.Sequential(
        nn.Dropout(p=0.3),
        nn.Linear(in_features, num_classes),
    )
    return model


def compute_class_weights(dataset: datasets.ImageFolder, indices: List[int]) -> torch.Tensor:
    train_targets = [dataset.targets[i] for i in indices]
    counts = np.bincount(train_targets, minlength=len(dataset.classes)).astype(np.float32)
    counts = np.maximum(counts, 1.0)
    inv = counts.sum() / (len(dataset.classes) * counts)
    return torch.tensor(inv, dtype=torch.float32)


def evaluate_predictions(
    model: nn.Module,
    loader: DataLoader,
    device: torch.device,
) -> Tuple[List[int], List[int]]:
    model.eval()
    all_preds: List[int] = []
    all_targets: List[int] = []
    with torch.no_grad():
        for images, labels in loader:
            images = images.to(device)
            outputs = model(images)
            _, preds = torch.max(outputs, 1)
            all_preds.extend(preds.cpu().numpy().tolist())
            all_targets.extend(labels.numpy().tolist())
    return all_preds, all_targets


def train_and_evaluate(
    model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    class_weights: Optional[torch.Tensor] = None,
    epochs: int = 10,
    lr: float = 0.0008,
    device: torch.device = torch.device("cpu"),
    model_name: str = "Model",
) -> Tuple[nn.Module, float, float, List[int], List[int]]:
    weight_t = class_weights.to(device) if class_weights is not None else None
    criterion = nn.CrossEntropyLoss(weight=weight_t, label_smoothing=0.05)
    optimizer = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    model.to(device)
    best_state = copy.deepcopy(model.state_dict())
    best_score = -1.0
    best_macro_f1 = 0.0
    best_acc = 0.0
    best_preds: List[int] = []
    best_targets: List[int] = []

    for epoch in range(epochs):
        t0 = time.perf_counter()
        model.train()
        running_loss = 0.0
        for images, labels in train_loader:
            images, labels = images.to(device), labels.to(device)
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, labels)
            loss.backward()
            optimizer.step()
            running_loss += loss.item()
        scheduler.step()

        preds, targets = evaluate_predictions(model, val_loader, device)
        acc = float(accuracy_score(targets, preds))
        macro_f1 = float(f1_score(targets, preds, average="macro", zero_division=0))
        sel_score = 0.5 * macro_f1 + 0.5 * acc
        train_loss = running_loss / max(1, len(train_loader))
        elapsed = time.perf_counter() - t0
        print(
            f"[{model_name}] Epoch {epoch + 1:02d}/{epochs:02d} | train_loss={train_loss:.4f} | "
            f"val_acc={acc * 100:.2f}% | val_macro_f1={macro_f1:.4f} | elapsed={elapsed:.1f}s",
            flush=True,
        )

        if sel_score >= best_score:
            best_score = sel_score
            best_macro_f1 = macro_f1
            best_acc = acc
            best_preds = preds
            best_targets = targets
            best_state = copy.deepcopy(model.state_dict())

    model.load_state_dict(best_state)
    return model, best_acc, best_macro_f1, best_preds, best_targets


def compute_subset_metrics(
    dataset: datasets.ImageFolder,
    preds: List[int],
    targets: List[int],
    prefix: str,
    indices_subset: Optional[List[int]] = None,
) -> Dict[str, float]:
    sample_indices = indices_subset if indices_subset is not None else list(range(len(dataset.samples)))
    matched_positions = [
        pos for pos, ds_idx in enumerate(sample_indices)
        if Path(dataset.samples[ds_idx][0]).name.startswith(prefix)
    ]
    if not matched_positions:
        return {"count": 0, "accuracy": 0.0, "macro_f1": 0.0}
    sub_preds = [preds[pos] for pos in matched_positions]
    sub_targets = [targets[pos] for pos in matched_positions]
    present_labels = sorted(set(sub_targets))
    return {
        "count": len(matched_positions),
        "accuracy": float(accuracy_score(sub_targets, sub_preds)),
        "macro_f1": float(f1_score(sub_targets, sub_preds, labels=present_labels, average="macro", zero_division=0)),
    }


def main():
    parser = argparse.ArgumentParser(description="Train & evaluate Custom OCR (MobileNetV2 vs ResNet18).")
    parser.add_argument("--train-dir", default="data-science/dataset/ocr/train")
    parser.add_argument("--val-dir", default="data-science/dataset/ocr/val")
    parser.add_argument("--test-dir", default="data-science/dataset/ocr/test")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--real-share", type=float, default=0.55)
    parser.add_argument("--staging-pth", type=str, default=None, help="Jika diisi, simpan checkpoint ke path staging ini saja sebelum promosi.")
    parser.add_argument("--report-path", type=str, default="data-science/evaluation/reports/ocr_evaluation_report.md")
    args = parser.parse_args()

    print("=" * 64)
    print("TRAINING & EVALUASI CUSTOM OCR UMKM (14 KELAS + UNKNOWN)")
    print("=" * 64)

    (
        train_loader,
        val_loader,
        test_loader,
        class_names,
        train_dataset,
        val_dataset,
        train_indices,
        val_indices,
        test_dataset,
        sampling_stats,
        used_external_val,
    ) = get_dataloaders(
        args.train_dir,
        args.test_dir,
        val_dir=args.val_dir,
        batch_size=args.batch_size,
        val_ratio=0.15,
        real_share=args.real_share,
    )
    num_classes = len(class_names)
    print(f"Total kelas: {num_classes} -> {class_names}")
    print(
        f"Train samples: {len(train_indices)} (real={sampling_stats['real_train_crops']}, "
        f"synth/mnist={sampling_stats['synth_mnist_train_crops']}, real_share={args.real_share:.2f})"
    )
    print(f"Val samples ({'external val/' if used_external_val else 'train split'}): {len(val_indices)} | Held-out Test samples: {len(test_dataset)}")

    device = torch.device("cpu")

    print("\n1. Training Model 1: MobileNetV2 (WeightedRandomSampler + Online Augmentation)...", flush=True)
    model_mobilenet = build_mobilenet_v2(num_classes)
    model_mobilenet, val_acc_mb, val_f1_mb, val_preds_mb, val_targets = train_and_evaluate(
        model_mobilenet, train_loader, val_loader, class_weights=None, epochs=args.epochs, lr=0.001, device=device, model_name="MobileNetV2"
    )
    mb_val_real = compute_subset_metrics(val_dataset, val_preds_mb, val_targets, "real__", indices_subset=val_indices)
    print(
        f"   [MobileNetV2 Val] Acc: {val_acc_mb * 100:.2f}% | Macro F1: {val_f1_mb:.4f} | "
        f"Real Val Acc: {mb_val_real['accuracy'] * 100:.2f}% ({mb_val_real['count']} crops)",
        flush=True,
    )

    print("\n2. Training Model 2: ResNet18 (WeightedRandomSampler + Online Augmentation)...", flush=True)
    model_resnet = build_resnet18(num_classes)
    model_resnet, val_acc_res, val_f1_res, val_preds_res, _ = train_and_evaluate(
        model_resnet, train_loader, val_loader, class_weights=None, epochs=args.epochs, lr=0.0007, device=device, model_name="ResNet18"
    )
    res_val_real = compute_subset_metrics(val_dataset, val_preds_res, val_targets, "real__", indices_subset=val_indices)
    print(
        f"   [ResNet18 Val]    Acc: {val_acc_res * 100:.2f}% | Macro F1: {val_f1_res:.4f} | "
        f"Real Val Acc: {res_val_real['accuracy'] * 100:.2f}% ({res_val_real['count']} crops)",
        flush=True,
    )

    # Pilih arsitektur & checkpoint terbaik HANYA berdasarkan validation split (bebas kebocoran test set)
    score_mb = 0.5 * val_f1_mb + 0.5 * mb_val_real["accuracy"] if mb_val_real["count"] > 0 else 0.5 * val_f1_mb + 0.5 * val_acc_mb
    score_res = 0.5 * val_f1_res + 0.5 * res_val_real["accuracy"] if res_val_real["count"] > 0 else 0.5 * val_f1_res + 0.5 * val_acc_res

    if score_res >= score_mb:
        best_model = model_resnet
        best_arch = "resnet18"
        best_name = "ResNet18 (Fine-Tuned)"
    else:
        best_model = model_mobilenet
        best_arch = "mobilenet_v2"
        best_name = "MobileNetV2 (Transfer Learning)"

    # Sentuh test_loader HANYA SEKALI pada evaluasi akhir model terpilih
    test_preds, targets = evaluate_predictions(best_model, test_loader, device)
    best_acc = float(accuracy_score(targets, test_preds))
    best_f1 = float(f1_score(targets, test_preds, average="macro", zero_division=0))
    best_real = compute_subset_metrics(test_dataset, test_preds, targets, "real__")
    best_unseen = compute_subset_metrics(test_dataset, test_preds, targets, "unseen__")

    print("\n" + "=" * 64)
    print(f"MODEL OCR TERPILIH (via Validation Split): {best_name} ({best_arch})")
    print(f"Final Test Overall Acc: {best_acc * 100:.2f}% | Macro F1: {best_f1:.4f}")
    print(f"Final Test Real UMKM Held-Out Acc: {best_real['accuracy'] * 100:.2f}% ({best_real['count']} crops)")
    print(f"Final Test Unseen Handwriting Fonts Acc: {best_unseen['accuracy'] * 100:.2f}% ({best_unseen['count']} crops)")
    print("=" * 64)

    payload = {
        "model_state_dict": best_model.state_dict(),
        "model_architecture": best_arch,
        "input_norm": "illumination_letterbox_v1",
        "classes": class_names,
        "num_classes": num_classes,
        "macro_f1": best_f1,
        "accuracy": best_acc,
        "real_umkm_accuracy": best_real["accuracy"],
        "unseen_fonts_accuracy": best_unseen["accuracy"],
    }

    if args.staging_pth:
        staging_path = Path(args.staging_pth)
        staging_path.parent.mkdir(parents=True, exist_ok=True)
        torch.save(payload, staging_path)
        print(f"Checkpoint staging tersimpan di: {staging_path}")
    else:
        os.makedirs("data-science/models", exist_ok=True)
        os.makedirs("ml/app/ocr", exist_ok=True)
        torch.save(payload, "data-science/models/ocr_handwriting_best.pth")
        torch.save(payload, "ml/app/ocr/ocr_handwriting_best.pth")
        with open("ml/app/ocr/ocr_classes.json", "w", encoding="utf-8") as f:
            json.dump({"classes": class_names}, f, indent=2)

    report_dict = classification_report(targets, test_preds, target_names=class_names, output_dict=True, zero_division=0)
    report_md = f"""# Laporan Evaluasi Model Custom OCR — Tahap 2B (14 Kelas + `unknown` + Deskewing)

## 1. Perbandingan Arsitektur Model (Pemilihan via Validation Split Bersih)

- **Split Data Bebas Kebocoran (Page-Level + Sheet-Level):** Halaman `page_003`, `page_005`, `page_009`, `page_013`, `page_019` serta lembar catatan non-menu `unknown_03/04` ditahan eksklusif untuk **Held-Out Test Set**. Halaman `page_007`, `page_011`, `page_014`, `page_017` serta `unknown_05` digunakan eksklusif untuk **Validation Split (`val/`)**. Pemilihan epoch checkpoint terbaik dan arsitektur terbaik dilakukan **100% menggunakan `val/`**, dan `test_loader` hanya disentuh sekali di evaluasi akhir.
- **Penanganan Ketidakseimbangan Real vs Sintetis:** Menggunakan `WeightedRandomSampler` (`real_share={args.real_share:.2f}`) + augmentasi online (`RandomAffine`, `GaussianBlur`, `ColorJitter`, `RandomGaussianNoise`) agar {sampling_stats['real_train_crops']} crop tulisan tangan asli seimbang dan tidak tenggelam oleh {sampling_stats['synth_mnist_train_crops']} crop sintetis/MNIST.

| Nama Model / Konfigurasi | Validation Macro F1 | Validation Akurasi | Real UMKM Val | Keterangan |
| :--- | :---: | :---: | :---: | :--- |
| **Model 1: MobileNetV2 (Tuned)** | **{val_f1_mb:.4f}** | **{val_acc_mb * 100:.2f}%** | **{mb_val_real['accuracy'] * 100:.2f}%** ({mb_val_real['count']} crops) | {"**Model Terpilih**" if best_arch == "mobilenet_v2" else "Pembanding Ringan"} |
| **Model 2: ResNet18 (Fine-Tuned)** | **{val_f1_res:.4f}** | **{val_acc_res * 100:.2f}%** | **{res_val_real['accuracy'] * 100:.2f}%** ({res_val_real['count']} crops) | {"**Model Terpilih**" if best_arch == "resnet18" else "Pembanding Deep CNN"} |

### Evaluasi Akhir Model Terpilih pada Held-Out Test Set (1x Evaluasi)

- **Model Terpilih:** {best_name} (`{best_arch}`)
- **Overall Test Accuracy:** **{best_acc * 100:.2f}%** | **Macro F1:** **{best_f1:.4f}**
- **Real UMKM Held-Out (`page_003, 005, 009, 013, 019` + `unknown`):** **{best_real['accuracy'] * 100:.2f}%** ({best_real['count']} crops)
- **Unseen Handwriting Fonts:** **{best_unseen['accuracy'] * 100:.2f}%** ({best_unseen['count']} crops)

---

## 2. Detail Evaluasi per Kelas (Model Terpilih: {best_name})

| Label Kelas | Precision | Recall | F1-Score | Support (Test Set) |
| :--- | :---: | :---: | :---: | :---: |
"""
    for cls in class_names:
        p = report_dict[cls]["precision"]
        r = report_dict[cls]["recall"]
        f = report_dict[cls]["f1-score"]
        s = int(report_dict[cls]["support"])
        report_md += f"| `{cls}` | {p:.4f} | {r:.4f} | {f:.4f} | {s} |\n"

    report_md += f"""| **Macro Avg** | **{report_dict['macro avg']['precision']:.4f}** | **{report_dict['macro avg']['recall']:.4f}** | **{report_dict['macro avg']['f1-score']:.4f}** | **{len(targets)}** |
| **Accuracy** | **{best_acc:.4f}** | **{best_acc:.4f}** | **{best_acc:.4f}** | **{len(targets)}** |
"""

    report_out = Path(args.report_path)
    report_out.parent.mkdir(parents=True, exist_ok=True)
    report_out.write_text(report_md, encoding="utf-8")
    print(f"Laporan evaluasi OCR tersimpan di: {report_out}")


if __name__ == "__main__":
    main()
