"""
Generator Grafik & Ringkasan Evaluasi Model Custom OCR (14 Kelas) & Chatbot Intent (5 Kelas).

Prinsip anti-kebocoran & keamanan:
- OCR: inference-only pada checkpoint terlatih (`ocr_handwriting_best.pth`, mode `eval()`,
  `torch.no_grad()`), tepat 1x evaluasi pada test split tanpa training ulang atau menimpa `.pth`.
- Chatbot Intent: deduplikasi + split 80/20 terstratifikasi SEBELUM fitting `TfidfVectorizer`,
  Stratified 5-Fold CV pada `X_train` untuk 3 kandidat model, dan 1x evaluasi holdout pada `X_test`
  (tidak pernah mengevaluasi `.joblib` 100%-data pada `X_test`).

Menghasilkan di `--out-dir` (default: `data-science/evaluation/reports`):
- `ocr_confusion_matrix.png`
- `ocr_per_class_f1.png`
- `intent_confusion_matrix.png`
- `intent_model_comparison.png`
- `evaluation_summary.json` (ringkasan metrik eksak untuk audit & laporan)
"""

from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys
from typing import Any, Dict, List, Tuple

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.base import clone
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms

REPO_ROOT = Path(__file__).resolve().parents[2]
ML_SCRIPTS_DIR = REPO_ROOT / "ml" / "scripts"
EVAL_DIR = Path(__file__).resolve().parent

for _p in (str(ML_SCRIPTS_DIR), str(EVAL_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import train_intent as intent_mod  # noqa: E402
from train_custom_ocr import compute_subset_metrics, evaluate_predictions  # noqa: E402


# Palet warna profesional konsisten
NAVY = "#1E3A5F"
BLUE = "#2563EB"
TEAL = "#0D9488"
AMBER = "#D97706"
SLATE = "#475569"
LIGHT_SLATE = "#E2E8F0"
BG_PANEL = "#F8FAFC"


def _configure_matplotlib() -> None:
    plt.rcParams.update(
        {
            "font.family": "DejaVu Sans",
            "axes.edgecolor": "#CBD5E1",
            "axes.linewidth": 0.9,
            "xtick.color": "#1E293B",
            "ytick.color": "#1E293B",
            "text.color": "#0F172A",
            "figure.facecolor": "white",
            "axes.facecolor": "white",
            "savefig.facecolor": "white",
            "savefig.dpi": 300,
        }
    )


def _build_ocr_backbone_no_download(arch: str, num_classes: int) -> nn.Module:
    """Bangun arsitektur OCR tanpa mengunduh bobot pretrained eksternal."""
    normalized = (arch or "resnet18").lower().strip()
    if normalized == "mobilenet_v2":
        model = models.mobilenet_v2(weights=None)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=0.3),
            nn.Linear(in_features, num_classes),
        )
        return model

    if normalized == "resnet18":
        model = models.resnet18(weights=None)
        in_features = model.fc.in_features
        model.fc = nn.Sequential(
            nn.Dropout(p=0.3),
            nn.Linear(in_features, num_classes),
        )
        return model

    raise ValueError(f"Arsitektur OCR tidak dikenal: {arch}")


def evaluate_ocr(checkpoint_path: Path, test_dir: Path) -> Dict[str, Any]:
    """Muat checkpoint OCR dan jalankan 1x inferensi evaluasi pada test_dir."""
    if not checkpoint_path.exists():
        raise FileNotFoundError(f"Checkpoint OCR tidak ditemukan: {checkpoint_path}")
    if not test_dir.is_dir():
        raise FileNotFoundError(f"Direktori test OCR tidak ditemukan: {test_dir}")

    checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
    classes: List[str] = list(checkpoint["classes"])
    num_classes = int(checkpoint.get("num_classes", len(classes)))
    arch = str(checkpoint.get("model_architecture", "mobilenet_v2"))
    input_norm = str(checkpoint.get("input_norm", "illumination_letterbox_v1"))

    # Identik dengan eval_transforms pada data-science/evaluation/train_custom_ocr.py
    eval_transforms = transforms.Compose(
        [
            transforms.Resize((64, 128)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )

    test_dataset = datasets.ImageFolder(str(test_dir), transform=eval_transforms)
    if test_dataset.classes != classes:
        raise ValueError(
            f"Urutan kelas test_dir tidak cocok dengan checkpoint: {test_dataset.classes} vs {classes}"
        )

    test_loader = DataLoader(test_dataset, batch_size=32, shuffle=False, num_workers=0)
    model = _build_ocr_backbone_no_download(arch, num_classes)
    model.load_state_dict(checkpoint["model_state_dict"])
    device = torch.device("cpu")
    model.to(device)

    preds, targets = evaluate_predictions(model, test_loader, device)

    overall_acc = float(accuracy_score(targets, preds))
    macro_f1 = float(f1_score(targets, preds, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(targets, preds, average="weighted", zero_division=0))
    real_metrics = compute_subset_metrics(test_dataset, preds, targets, "real__")
    unseen_metrics = compute_subset_metrics(test_dataset, preds, targets, "unseen__")

    cm = confusion_matrix(targets, preds, labels=list(range(num_classes)))
    report = classification_report(
        targets,
        preds,
        labels=list(range(num_classes)),
        target_names=classes,
        output_dict=True,
        zero_division=0,
    )

    return {
        "architecture": arch,
        "input_norm": input_norm,
        "classes": classes,
        "total_samples": len(targets),
        "overall_accuracy": overall_acc,
        "macro_f1": macro_f1,
        "weighted_f1": weighted_f1,
        "real_umkm": real_metrics,
        "unseen_fonts": unseen_metrics,
        "confusion_matrix": cm,
        "classification_report": report,
    }


def _plot_confusion_matrix_heatmap(
    cm: np.ndarray,
    classes: List[str],
    title: str,
    subtitle: str,
    out_path: Path,
    figsize: Tuple[float, float],
    cell_fontsize: float,
    tick_fontsize: float,
    cmap_name: str = "Blues",
    rotate_xticks: int = 35,
) -> None:
    """Gambar heatmap Confusion Matrix ternormalisasi per baris dengan anotasi count & %."""
    row_sums = cm.sum(axis=1, keepdims=True)
    cm_pct = np.divide(cm.astype(float), np.maximum(row_sums, 1.0)) * 100.0

    fig, ax = plt.subplots(figsize=figsize)
    im = ax.imshow(cm_pct, interpolation="nearest", cmap=cmap_name, vmin=0.0, vmax=100.0)

    cbar = fig.colorbar(im, ax=ax, fraction=0.042, pad=0.03)
    cbar.set_label("Recall per Kelas Aktual (%)", fontsize=10, fontweight="bold", labelpad=8)
    cbar.ax.tick_params(labelsize=9)

    n_cls = len(classes)
    ax.set_xticks(np.arange(n_cls))
    ax.set_yticks(np.arange(n_cls))
    ax.set_xticklabels(classes, fontsize=tick_fontsize, rotation=rotate_xticks, ha="right" if rotate_xticks else "center")
    ax.set_yticklabels(classes, fontsize=tick_fontsize)

    ax.set_xlabel("Kelas Prediksi (Predicted)", fontsize=11, fontweight="bold", labelpad=10)
    ax.set_ylabel("Kelas Aktual (True)", fontsize=11, fontweight="bold", labelpad=10)

    # Grid pemisah tipis antar sel agar matriks mudah dibaca
    ax.set_xticks(np.arange(-0.5, n_cls, 1), minor=True)
    ax.set_yticks(np.arange(-0.5, n_cls, 1), minor=True)
    ax.grid(which="minor", color="#E2E8F0", linestyle="-", linewidth=0.7)
    ax.tick_params(which="minor", bottom=False, left=False)

    for i in range(n_cls):
        for j in range(n_cls):
            count = int(cm[i, j])
            pct = cm_pct[i, j]
            if count == 0:
                label = "0"
                color = "#94A3B8"
                weight = "normal"
            else:
                label = f"{count}\n({pct:.0f}%)" if n_cls > 6 else f"{count}\n({pct:.1f}%)"
                color = "white" if pct >= 52.0 else "#0F172A"
                weight = "bold" if i == j else "medium"
            ax.text(
                j,
                i,
                label,
                ha="center",
                va="center",
                color=color,
                fontsize=cell_fontsize,
                fontweight=weight,
                linespacing=1.15,
            )

    fig.suptitle(title, fontsize=13.5, fontweight="bold", y=0.98)
    ax.set_title(subtitle, fontsize=10.2, color="#334155", pad=12)

    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.94))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def plot_ocr_confusion_matrix(ocr_res: Dict[str, Any], out_path: Path) -> None:
    classes = ocr_res["classes"]
    acc_pct = ocr_res["overall_accuracy"] * 100.0
    macro_f1 = ocr_res["macro_f1"]
    n_total = ocr_res["total_samples"]
    arch = ocr_res["architecture"]
    subtitle = (
        f"Model: {arch} (Inference-Only)  |  Overall Acc: {acc_pct:.2f}%  |  "
        f"Macro-F1: {macro_f1:.4f}  |  Test Set: n={n_total} crops"
    )
    _plot_confusion_matrix_heatmap(
        cm=ocr_res["confusion_matrix"],
        classes=classes,
        title="Custom OCR (14 Kelas) — Held-Out Test Confusion Matrix",
        subtitle=subtitle,
        out_path=out_path,
        figsize=(13.5, 11.2),
        cell_fontsize=7.6,
        tick_fontsize=9.5,
        cmap_name="Blues",
        rotate_xticks=35,
    )


def plot_ocr_per_class_f1(ocr_res: Dict[str, Any], out_path: Path) -> None:
    report = ocr_res["classification_report"]
    classes = ocr_res["classes"]

    rows = []
    for cls in classes:
        m = report[cls]
        rows.append(
            {
                "cls": cls,
                "f1": float(m["f1-score"]),
                "precision": float(m["precision"]),
                "recall": float(m["recall"]),
                "support": int(m["support"]),
            }
        )
    # Urutkan dari F1 terendah di bawah ke tertinggi di atas (horizontal bar)
    rows.sort(key=lambda r: (r["f1"], r["recall"], r["support"]))

    labels = [f"{r['cls']}  (n={r['support']})" for r in rows]
    f1_vals = [r["f1"] for r in rows]
    y_pos = np.arange(len(rows))

    fig, ax = plt.subplots(figsize=(12.4, 7.8))
    colors = [NAVY if v >= 0.97 else (BLUE if v >= 0.95 else TEAL) for v in f1_vals]
    bars = ax.barh(y_pos, f1_vals, height=0.66, color=colors, edgecolor="none", zorder=3)

    macro_f1 = ocr_res["macro_f1"]
    ax.axvline(macro_f1, color=AMBER, linestyle="--", linewidth=1.8, zorder=2, label=f"Macro-F1 = {macro_f1:.4f}")

    for bar, r in zip(bars, rows):
        ax.text(
            min(r["f1"] + 0.0035, 1.005),
            bar.get_y() + bar.get_height() / 2.0,
            f"F1: {r['f1']:.4f}  (P={r['precision']:.3f}, R={r['recall']:.3f})",
            va="center",
            ha="left",
            fontsize=8.8,
            color="#0F172A",
            fontweight="medium",
            bbox=dict(facecolor="white", edgecolor="none", pad=1.2, alpha=0.90),
            zorder=5,
        )

    ax.set_yticks(y_pos)
    ax.set_yticklabels(labels, fontsize=9.8)
    ax.set_xlim(0.88, 1.105)
    ax.set_ylim(-0.75, len(rows) - 0.3)
    ax.set_xlabel("F1-Score (Held-Out Test Set)", fontsize=10.8, fontweight="bold", labelpad=8)
    ax.grid(axis="x", linestyle=":", color="#CBD5E1", alpha=0.85, zorder=0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)

    # Box ringkasan metrik subset di kanan bawah agar tidak menumpuk di atas bar
    real_acc = ocr_res["real_umkm"]["accuracy"] * 100.0
    real_n = int(ocr_res["real_umkm"]["count"])
    unseen_acc = ocr_res["unseen_fonts"]["accuracy"] * 100.0
    unseen_n = int(ocr_res["unseen_fonts"]["count"])
    overall_acc = ocr_res["overall_accuracy"] * 100.0
    total_n = ocr_res["total_samples"]

    summary_text = (
        "Ringkasan Held-Out Test\n"
        "─────────────────────────────\n"
        f"Overall Test Acc  : {overall_acc:.2f}% ({total_n})\n"
        f"Macro-F1 Score    : {macro_f1:.4f}\n"
        f"Real UMKM Held-Out: {real_acc:.2f}% ({real_n})\n"
        f"Unseen Fonts      : {unseen_acc:.2f}% ({unseen_n})"
    )
    ax.text(
        0.985,
        0.04,
        summary_text,
        transform=ax.transAxes,
        ha="right",
        va="bottom",
        fontsize=8.8,
        family="DejaVu Sans Mono",
        bbox=dict(boxstyle="round,pad=0.55", facecolor=BG_PANEL, edgecolor="#94A3B8", linewidth=1.0),
        zorder=6,
    )

    ax.legend(loc="upper right", frameon=True, facecolor="white", edgecolor="#CBD5E1", fontsize=9.5)
    fig.suptitle(
        "Custom OCR (14 Kelas) — Per-Class F1-Score & Generalization Summary",
        fontsize=13.2,
        fontweight="bold",
        y=0.98,
    )
    ax.set_title(
        f"Checkpoint: {ocr_res['architecture']} ({ocr_res['input_norm']}) | Dievaluasi 1x pada {total_n} test crops",
        fontsize=10.0,
        color="#334155",
        pad=10,
    )

    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.94))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def evaluate_intent_anti_leakage(dataset_path: Path) -> Dict[str, Any]:
    """
    Evaluasi kandidat model 5-kelas intent chatbot bebas data leakage:
    - Deduplikasi menggunakan `train_intent.load_dataset`
    - Stratified split 80/20 (`random_state=42`) SEBELUM fitting vectorizer
    - Stratified 5-Fold CV pada `X_train` untuk kandidat di `train_intent._candidate_specs()`,
      dan 1x evaluasi holdout pada `X_test` (tidak pernah mengevaluasi `.joblib` 100%-data pada `X_test`).
    """
    texts, labels = intent_mod.load_dataset(dataset_path)
    full_dist = dict(sorted(Counter(labels).items()))
    classes = sorted(full_dist.keys())

    X_train, X_test, y_train, y_test = train_test_split(
        texts,
        labels,
        test_size=0.20,
        random_state=42,
        stratify=labels,
    )
    overlap = set(X_train) & set(X_test)
    if overlap:
        raise AssertionError(f"Kebocoran sampel train/test terdeteksi: {len(overlap)}")

    train_dist = dict(sorted(Counter(y_train).items()))
    test_dist = dict(sorted(Counter(y_test).items()))

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    candidates_results: List[Dict[str, Any]] = []

    best_cv_mean = -1.0
    best_candidate_idx = 0

    for idx, (name, vec_factory, est) in enumerate(intent_mod._candidate_specs()):
        cv_pipe = Pipeline([("tfidf", vec_factory()), ("clf", clone(est))])
        cv_scores = cross_val_score(cv_pipe, X_train, y_train, cv=skf, scoring="f1_macro")
        cv_mean = float(cv_scores.mean())
        cv_std = float(cv_scores.std())

        # Fit vectorizer & model HANYA pada X_train untuk evaluasi holdout yang bersih
        vec = vec_factory()
        X_train_vec = vec.fit_transform(X_train)
        X_test_vec = vec.transform(X_test)
        eval_model = clone(est)
        eval_model.fit(X_train_vec, y_train)
        y_pred = eval_model.predict(X_test_vec)

        test_acc = float(accuracy_score(y_test, y_pred))
        test_macro_f1 = float(f1_score(y_test, y_pred, average="macro"))
        test_weighted_f1 = float(f1_score(y_test, y_pred, average="weighted"))

        candidates_results.append(
            {
                "name": name,
                "cv_macro_f1_mean": cv_mean,
                "cv_macro_f1_std": cv_std,
                "test_accuracy": test_acc,
                "test_macro_f1": test_macro_f1,
                "test_weighted_f1": test_weighted_f1,
                "y_pred": y_pred,
            }
        )
        if cv_mean > best_cv_mean:
            best_cv_mean = cv_mean
            best_candidate_idx = idx

    best = candidates_results[best_candidate_idx]
    best_y_pred = best["y_pred"]
    cm = confusion_matrix(y_test, best_y_pred, labels=classes)
    report = classification_report(
        y_test, best_y_pred, labels=classes, digits=4, output_dict=True
    )

    return {
        "total_samples": len(texts),
        "train_samples": len(X_train),
        "test_samples": len(X_test),
        "classes": classes,
        "full_distribution": full_dist,
        "train_distribution": train_dist,
        "test_distribution": test_dist,
        "candidates": [
            {k: v for k, v in c.items() if k != "y_pred"} for c in candidates_results
        ],
        "selected_index": best_candidate_idx,
        "selected_model": best["name"],
        "selected_test_accuracy": best["test_accuracy"],
        "selected_test_macro_f1": best["test_macro_f1"],
        "selected_test_weighted_f1": best["test_weighted_f1"],
        "selected_cv_macro_f1": best["cv_macro_f1_mean"],
        "selected_cv_macro_f1_std": best["cv_macro_f1_std"],
        "confusion_matrix": cm,
        "classification_report": report,
    }


def plot_intent_confusion_matrix(intent_res: Dict[str, Any], out_path: Path) -> None:
    acc_pct = intent_res["selected_test_accuracy"] * 100.0
    macro_f1 = intent_res["selected_test_macro_f1"]
    n_test = intent_res["test_samples"]
    model_name = intent_res["selected_model"]
    subtitle = (
        f"Model: {model_name}  |  Holdout Acc: {acc_pct:.2f}%  |  "
        f"Macro-F1: {macro_f1:.4f}  |  Holdout Split: n={n_test}"
    )
    _plot_confusion_matrix_heatmap(
        cm=intent_res["confusion_matrix"],
        classes=intent_res["classes"],
        title="Chatbot Intent (5 Kelas) — Holdout Test Confusion Matrix (Bebas Data Leakage)",
        subtitle=subtitle,
        out_path=out_path,
        figsize=(9.2, 7.6),
        cell_fontsize=10.2,
        tick_fontsize=10.5,
        cmap_name="GnBu",
        rotate_xticks=20,
    )


def _short_candidate_label(raw_name: str, is_selected: bool) -> str:
    prefix = "Word+Char" if raw_name.startswith("Word+Char") else "Word-Only"
    if "Logistic Regression" in raw_name:
        lbl = f"{prefix}\nLogReg\n(C=2.0)"
    elif "C=0.5" in raw_name:
        lbl = f"{prefix}\nLinearSVC\n(C=0.5)"
    elif "C=1.0" in raw_name:
        lbl = f"{prefix}\nLinearSVC\n(C=1.0)"
    elif "C=2.0" in raw_name:
        lbl = f"{prefix}\nLinearSVC\n(C=2.0)"
    else:
        lbl = raw_name
    if is_selected:
        lbl += "\n[Terpilih]"
    return lbl


def plot_intent_model_comparison(intent_res: Dict[str, Any], out_path: Path) -> None:
    candidates = intent_res["candidates"]
    sel_idx = intent_res["selected_index"]
    classes = intent_res["classes"]
    report = intent_res["classification_report"]

    short_names = [
        _short_candidate_label(c["name"], i == sel_idx)
        for i, c in enumerate(candidates)
    ]

    cv_means = [c["cv_macro_f1_mean"] for c in candidates]
    cv_stds = [c["cv_macro_f1_std"] for c in candidates]
    test_accs = [c["test_accuracy"] for c in candidates]
    test_f1s = [c["test_macro_f1"] for c in candidates]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(16.2, 6.8), gridspec_kw={"width_ratios": [1.35, 1.0]})

    # Panel Kiri: Perbandingan kandidat model
    x = np.arange(len(candidates))
    width = 0.25

    b_cv = ax1.bar(
        x - width,
        cv_means,
        width,
        yerr=cv_stds,
        capsize=3,
        color=NAVY,
        label="5-Fold CV Macro-F1 (± std)",
        zorder=3,
        error_kw={"ecolor": "#334155", "elinewidth": 1.1},
    )
    b_acc = ax1.bar(x, test_accs, width, color=BLUE, label="Holdout Test Accuracy", zorder=3)
    b_f1 = ax1.bar(x + width, test_f1s, width, color=TEAL, label="Holdout Test Macro-F1", zorder=3)

    for bars, is_cv in ((b_cv, True), (b_acc, False), (b_f1, False)):
        for idx_b, bar in enumerate(bars):
            val = bar.get_height()
            y_text = val + (cv_stds[idx_b] + 0.004 if is_cv else 0.004)
            ax1.text(
                bar.get_x() + bar.get_width() / 2.0,
                y_text,
                f"{val:.3f}",
                ha="center",
                va="bottom",
                fontsize=7.3,
                fontweight="medium",
                color="#0F172A",
            )

    ax1.set_xticks(x)
    ax1.set_xticklabels(short_names, fontsize=8.4)
    ax1.set_ylim(0.80, 0.99)
    ax1.set_ylabel("Skor Metrik", fontsize=10.5, fontweight="bold")
    ax1.set_title(
        f"Perbandingan {len(candidates)} Kandidat Model\n(Train 5-Fold CV & Holdout Test)",
        fontsize=11.0,
        fontweight="bold",
        pad=10,
    )
    ax1.grid(axis="y", linestyle=":", color="#CBD5E1", alpha=0.85, zorder=0)
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)
    ax1.legend(loc="upper left", ncol=2, frameon=True, facecolor="white", edgecolor="#CBD5E1", fontsize=8.4)

    # Highlight halus pada model terpilih
    ax1.axvspan(sel_idx - 0.44, sel_idx + 0.44, color="#EFF6FF", alpha=0.75, zorder=1)

    # Panel Kanan: F1 per kelas model terpilih
    cls_rows = []
    for cls in classes:
        m = report[cls]
        cls_rows.append(
            {
                "cls": cls,
                "f1": float(m["f1-score"]),
                "precision": float(m["precision"]),
                "recall": float(m["recall"]),
                "support": int(m["support"]),
            }
        )
    cls_rows.sort(key=lambda r: (r["f1"], r["recall"]))

    y_pos = np.arange(len(cls_rows))
    cls_labels = [f"{r['cls']}\n(n={r['support']})" for r in cls_rows]
    cls_f1 = [r["f1"] for r in cls_rows]
    bar_colors = [NAVY if v >= 0.90 else (BLUE if v >= 0.85 else TEAL) for v in cls_f1]

    bars_cls = ax2.barh(y_pos, cls_f1, height=0.56, color=bar_colors, zorder=3)
    sel_macro = intent_res["selected_test_macro_f1"]
    ax2.axvline(sel_macro, color=AMBER, linestyle="--", linewidth=1.8, zorder=2, label=f"Macro-F1 = {sel_macro:.4f}")

    for bar, r in zip(bars_cls, cls_rows):
        ax2.text(
            r["f1"] + 0.008,
            bar.get_y() + bar.get_height() / 2.0,
            f"F1: {r['f1']:.4f}\n(P={r['precision']:.2f}, R={r['recall']:.2f})",
            va="center",
            ha="left",
            fontsize=8.6,
            fontweight="medium",
            color="#0F172A",
            linespacing=1.15,
            bbox=dict(facecolor="white", edgecolor="none", pad=1.2, alpha=0.90),
            zorder=5,
        )

    ax2.set_yticks(y_pos)
    ax2.set_yticklabels(cls_labels, fontsize=9.5)
    ax2.set_xlim(0.70, 1.13)
    ax2.set_xlabel(f"F1-Score (Holdout Test, n={intent_res['test_samples']})", fontsize=10.5, fontweight="bold")
    ax2.set_title(
        f"Per-Class F1 Model Terpilih\n({intent_res['selected_model']})",
        fontsize=11.0,
        fontweight="bold",
        pad=10,
    )
    ax2.grid(axis="x", linestyle=":", color="#CBD5E1", alpha=0.85, zorder=0)
    ax2.spines["top"].set_visible(False)
    ax2.spines["right"].set_visible(False)
    ax2.legend(loc="lower right", frameon=True, facecolor="white", edgecolor="#CBD5E1", fontsize=8.8)

    fig.suptitle(
        f"Chatbot Intent (5 Kelas, n={intent_res['total_samples']} Sampel Unik) — Seleksi Model & Performa Holdout",
        fontsize=13.2,
        fontweight="bold",
        y=0.99,
    )
    fig.tight_layout(rect=(0.0, 0.0, 1.0, 0.93))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=300, bbox_inches="tight")
    plt.close(fig)


def main(argv: List[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate evaluation confusion matrix & F1/model comparison charts for Custom OCR and Chatbot Intent."
    )
    parser.add_argument(
        "--ocr-checkpoint",
        type=Path,
        default=Path("ml/app/ocr/ocr_handwriting_best.pth"),
    )
    parser.add_argument(
        "--ocr-test-dir",
        type=Path,
        default=Path("data-science/dataset/ocr/test"),
    )
    parser.add_argument(
        "--intent-dataset",
        type=Path,
        default=Path("data-science/dataset/chat/intent_dataset.csv"),
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("data-science/evaluation/reports"),
    )
    parser.add_argument(
        "--skip-ocr",
        action="store_true",
        help="Lewati evaluasi dan regenerasi grafik OCR agar artefak OCR tetap identik.",
    )
    args = parser.parse_args(argv)

    _configure_matplotlib()

    print("=" * 64)
    print("EVALUATION CHART GENERATOR (CUSTOM OCR + CHATBOT INTENT)")
    print("=" * 64)

    summary_path = args.out_dir / "evaluation_summary.json"
    existing_summary: Dict[str, Any] = {}
    if summary_path.exists():
        try:
            existing_summary = json.loads(summary_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            existing_summary = {}

    ocr_summary: Dict[str, Any] | None = existing_summary.get("ocr")
    if not args.skip_ocr:
        # Bagian A: Custom OCR (Inference-Only)
        ocr_res = evaluate_ocr(args.ocr_checkpoint, args.ocr_test_dir)
        ocr_cm_path = args.out_dir / "ocr_confusion_matrix.png"
        ocr_f1_path = args.out_dir / "ocr_per_class_f1.png"
        plot_ocr_confusion_matrix(ocr_res, ocr_cm_path)
        plot_ocr_per_class_f1(ocr_res, ocr_f1_path)

        print(
            f"[OCR]   arch={ocr_res['architecture']} | n={ocr_res['total_samples']} | "
            f"Acc={ocr_res['overall_accuracy'] * 100:.2f}% | Macro-F1={ocr_res['macro_f1']:.4f} | "
            f"Real={ocr_res['real_umkm']['accuracy'] * 100:.2f}% ({ocr_res['real_umkm']['count']}) | "
            f"Unseen={ocr_res['unseen_fonts']['accuracy'] * 100:.2f}% ({ocr_res['unseen_fonts']['count']})"
        )
        print(f"        -> {ocr_cm_path}")
        print(f"        -> {ocr_f1_path}")

        ocr_summary = {
            "architecture": ocr_res["architecture"],
            "input_norm": ocr_res["input_norm"],
            "total_samples": ocr_res["total_samples"],
            "overall_accuracy": round(ocr_res["overall_accuracy"], 6),
            "macro_f1": round(ocr_res["macro_f1"], 6),
            "weighted_f1": round(ocr_res["weighted_f1"], 6),
            "real_umkm": ocr_res["real_umkm"],
            "unseen_fonts": ocr_res["unseen_fonts"],
            "per_class": {
                cls: {
                    "precision": round(ocr_res["classification_report"][cls]["precision"], 6),
                    "recall": round(ocr_res["classification_report"][cls]["recall"], 6),
                    "f1_score": round(ocr_res["classification_report"][cls]["f1-score"], 6),
                    "support": int(ocr_res["classification_report"][cls]["support"]),
                }
                for cls in ocr_res["classes"]
            },
        }
    else:
        print("[OCR]   --skip-ocr aktif: grafik & metrik OCR dipertahankan utuh.")

    # Bagian B: Chatbot Intent (5 Kelas, Anti Data Leakage)
    intent_res = evaluate_intent_anti_leakage(args.intent_dataset)
    intent_cm_path = args.out_dir / "intent_confusion_matrix.png"
    intent_cmp_path = args.out_dir / "intent_model_comparison.png"
    plot_intent_confusion_matrix(intent_res, intent_cm_path)
    plot_intent_model_comparison(intent_res, intent_cmp_path)

    print(
        f"[INTENT] unique={intent_res['total_samples']} (train={intent_res['train_samples']}, test={intent_res['test_samples']}) | "
        f"Selected={intent_res['selected_model']}"
    )
    for c in intent_res["candidates"]:
        print(
            f"         - {c['name']}: CV={c['cv_macro_f1_mean']:.4f} +/- {c['cv_macro_f1_std']:.4f} | "
            f"Test Acc={c['test_accuracy']:.4f} | Macro-F1={c['test_macro_f1']:.4f} | Weighted-F1={c['test_weighted_f1']:.4f}"
        )
    print(f"        -> {intent_cm_path}")
    print(f"        -> {intent_cmp_path}")

    # Simpan ringkasan JSON agar angka laporan dapat diaudit otomatis
    summary_payload: Dict[str, Any] = {}
    if ocr_summary is not None:
        summary_payload["ocr"] = ocr_summary
    summary_payload["intent"] = {
        "total_samples": intent_res["total_samples"],
        "train_samples": intent_res["train_samples"],
        "test_samples": intent_res["test_samples"],
        "full_distribution": intent_res["full_distribution"],
        "train_distribution": intent_res["train_distribution"],
        "test_distribution": intent_res["test_distribution"],
        "candidates": intent_res["candidates"],
        "selected_model": intent_res["selected_model"],
        "selected_test_accuracy": round(intent_res["selected_test_accuracy"], 6),
        "selected_test_macro_f1": round(intent_res["selected_test_macro_f1"], 6),
        "selected_test_weighted_f1": round(intent_res["selected_test_weighted_f1"], 6),
        "per_class": {
            cls: {
                "precision": round(intent_res["classification_report"][cls]["precision"], 6),
                "recall": round(intent_res["classification_report"][cls]["recall"], 6),
                "f1_score": round(intent_res["classification_report"][cls]["f1-score"], 6),
                "support": int(intent_res["classification_report"][cls]["support"]),
            }
            for cls in intent_res["classes"]
        },
    }
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.write_text(json.dumps(summary_payload, indent=2), encoding="utf-8")
    print(f"[SUMMARY] -> {summary_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
