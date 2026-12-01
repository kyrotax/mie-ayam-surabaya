"""Pipeline retrain berkala (Opsi A Active Learning) dengan Group-Split Anti-Leakage & Zero-Regression Gate."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import random
import shutil
import tempfile
from typing import Any, Dict, List, Optional, Tuple
from urllib import request as urllib_request

import torch
from sklearn.metrics import accuracy_score, f1_score, recall_score
from torch.utils.data import DataLoader
from torchvision import datasets, transforms

from app.core.config import settings
from app.ocr.ocr_service import CustomOCRService
from app.pipeline.feedback_staging import (
    OFFICIAL_CLASSES_14,
    list_staging_samples,
    mark_samples_trained,
    resolve_staging_dir,
)
from app.pipeline.postprocess import postprocess_extraction

_ML_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _ML_ROOT.parent
_DEFAULT_MODEL_PATH = _ML_ROOT / "app" / "ocr" / "ocr_handwriting_best.pth"
_DEFAULT_CLASSES_PATH = _ML_ROOT / "app" / "ocr" / "ocr_classes.json"
_DEFAULT_DS_MODEL_PATH = _REPO_ROOT / "data-science" / "models" / "ocr_handwriting_best.pth"
_TRAIN_SCRIPT_PATH = _REPO_ROOT / "data-science" / "evaluation" / "train_custom_ocr.py"


def load_train_custom_ocr_module():
    """Memuat modul data-science/evaluation/train_custom_ocr.py secara dinamis."""
    spec = importlib.util.spec_from_file_location("train_custom_ocr", _TRAIN_SCRIPT_PATH)
    if spec is None or spec.loader is None:
        raise FileNotFoundError(f"Script training tidak ditemukan di {_TRAIN_SCRIPT_PATH}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def fetch_approved_trainable_samples(
    staging_dir: Optional[Path] = None,
) -> List[Dict[str, Any]]:
    """Mengambil seluruh sampel berstatus 'approved' yang valid dalam 14 kelas resmi."""
    base = resolve_staging_dir(staging_dir)
    data = list_staging_samples(status="approved", limit=10000, offset=0, staging_dir=base)
    valid: List[Dict[str, Any]] = []
    for sample in data["samples"]:
        if not sample.get("in_14_classes"):
            continue
        if sample.get("corrected_label") not in OFFICIAL_CLASSES_14:
            continue
        crop_file = base / sample["crop_path"]
        if crop_file.exists():
            valid.append(sample)
    return valid


def group_split_feedback_samples(
    samples: List[Dict[str, Any]],
    val_ratio: float = 0.20,
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Memisahkan sampel feedback menjadi (train_samples, eval_samples) secara ketat berdasarkan
    `source_photo_hash` sehingga sampel dari foto yang sama tidak pernah bocor antar split.
    """
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for sample in samples:
        photo_hash = str(sample.get("source_photo_hash") or sample.get("extraction_id") or sample["sample_id"])
        groups.setdefault(photo_hash, []).append(sample)

    if len(groups) <= 1:
        return list(samples), []

    keys = sorted(groups.keys())
    rng = random.Random(seed)
    rng.shuffle(keys)
    n_eval = max(1, min(len(keys) - 1, int(round(len(keys) * val_ratio))))
    eval_keys = set(keys[:n_eval])

    train_out: List[Dict[str, Any]] = []
    eval_out: List[Dict[str, Any]] = []
    for key in keys:
        if key in eval_keys:
            eval_out.extend(groups[key])
        else:
            train_out.extend(groups[key])
    return train_out, eval_out


def _copy_imagefolder_tree(src_dir: Path, dst_dir: Path) -> int:
    copied = 0
    for cls in OFFICIAL_CLASSES_14:
        (dst_dir / cls).mkdir(parents=True, exist_ok=True)
    if not src_dir.exists():
        return 0
    for cls_dir in src_dir.iterdir():
        if not cls_dir.is_dir() or cls_dir.name not in OFFICIAL_CLASSES_14:
            continue
        target_cls_dir = dst_dir / cls_dir.name
        for img_path in cls_dir.iterdir():
            if img_path.is_file() and img_path.suffix.lower() in {".png", ".jpg", ".jpeg"}:
                shutil.copy2(img_path, target_cls_dir / img_path.name)
                copied += 1
    return copied


def stage_merged_dataset(
    work_dir: Path,
    train_samples: List[Dict[str, Any]],
    eval_samples: List[Dict[str, Any]],
    core_train_dir: Optional[Path] = None,
    core_val_dir: Optional[Path] = None,
    core_test_dir: Optional[Path] = None,
    staging_dir: Optional[Path] = None,
) -> Dict[str, Path]:
    """Menyusun direktori train/val/test/feedback_eval gabungan secara bersih tanpa menyentuh dataset inti."""
    base = resolve_staging_dir(staging_dir)
    staged_train = work_dir / "train"
    staged_val = work_dir / "val"
    staged_test = work_dir / "test"
    staged_fb_eval = work_dir / "feedback_eval"

    if core_train_dir and core_train_dir.exists():
        _copy_imagefolder_tree(core_train_dir, staged_train)
    else:
        for cls in OFFICIAL_CLASSES_14:
            (staged_train / cls).mkdir(parents=True, exist_ok=True)

    if core_val_dir and core_val_dir.exists():
        _copy_imagefolder_tree(core_val_dir, staged_val)

    if core_test_dir and core_test_dir.exists():
        _copy_imagefolder_tree(core_test_dir, staged_test)

    for sample in train_samples:
        lbl = sample["corrected_label"]
        hash_tag = str(sample.get("source_photo_hash") or "unknown")[:12]
        src = base / sample["crop_path"]
        dst_name = f"real__fb_{hash_tag}__{sample['sample_id']}.png"
        dst_dir = staged_train / lbl
        dst_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst_dir / dst_name)

    if eval_samples:
        for sample in eval_samples:
            lbl = sample["corrected_label"]
            hash_tag = str(sample.get("source_photo_hash") or "unknown")[:12]
            src = base / sample["crop_path"]
            dst_name = f"real__fb_{hash_tag}__{sample['sample_id']}.png"
            dst_dir = staged_fb_eval / lbl
            dst_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst_dir / dst_name)
            if staged_val.exists():
                val_cls_dir = staged_val / lbl
                val_cls_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, val_cls_dir / dst_name)

    return {
        "train_dir": staged_train,
        "val_dir": staged_val if staged_val.exists() and any(staged_val.rglob("*.png")) else staged_train,
        "test_dir": staged_test,
        "feedback_eval_dir": staged_fb_eval,
    }


def _eval_imagefolder(
    svc: CustomOCRService,
    folder_dir: Path,
    batch_size: int = 32,
) -> Dict[str, Any]:
    if not folder_dir.exists() or not any(folder_dir.rglob("*.png")):
        return {"count": 0}

    eval_tfm = transforms.Compose(
        [
            transforms.Resize((64, 128)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )
    ds = datasets.ImageFolder(str(folder_dir), transform=eval_tfm)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=0)

    svc_cls_to_idx = {c: i for i, c in enumerate(svc.classes)}
    ds_idx_to_svc_idx = {
        ds_idx: svc_cls_to_idx[cls_name]
        for ds_idx, cls_name in enumerate(ds.classes)
        if cls_name in svc_cls_to_idx
    }

    preds: List[int] = []
    targets: List[int] = []
    svc.model.eval()
    with torch.no_grad():
        for images, labels in loader:
            outputs = svc.model(images)
            _, batch_preds = torch.max(outputs, 1)
            preds.extend(batch_preds.cpu().numpy().tolist())
            targets.extend([ds_idx_to_svc_idx.get(int(lbl), -1) for lbl in labels.numpy().tolist()])

    valid_pairs = [(p, t) for p, t in zip(preds, targets) if t >= 0]
    if not valid_pairs:
        return {"count": 0}
    vp, vt = zip(*valid_pairs)
    overall_acc = float(accuracy_score(vt, vp))
    present = sorted(set(vt))
    macro_f1 = float(f1_score(vt, vp, labels=present, average="macro", zero_division=0))

    real_positions = [
        idx
        for idx, (path_str, _) in enumerate(ds.samples)
        if Path(path_str).name.startswith("real__") and targets[idx] >= 0
    ]
    if real_positions:
        r_preds = [preds[i] for i in real_positions]
        r_targs = [targets[i] for i in real_positions]
        real_acc = float(accuracy_score(r_targs, r_preds))
    else:
        real_acc = overall_acc

    unk_idx = svc_cls_to_idx.get("unknown")
    if unk_idx is not None and unk_idx in vt:
        unknown_recall = float(
            recall_score(vt, vp, labels=[unk_idx], average="macro", zero_division=0)
        )
    else:
        unknown_recall = 1.0

    return {
        "count": len(valid_pairs),
        "overall_acc": overall_acc,
        "macro_f1": macro_f1,
        "real_acc": real_acc,
        "unknown_recall": unknown_recall,
    }


def _run_raw_page_benchmark(
    svc: CustomOCRService,
    raw_dataset_dir: Optional[Path] = None,
) -> Optional[float]:
    """Mengevaluasi benchmark halaman nyata bila dataset raw tersedia secara lokal."""
    raw_dir = raw_dataset_dir or (_REPO_ROOT / "data-science" / "dataset" / "raw" / "DATASET_TULIS")
    if not raw_dir.exists():
        return None

    checks = 0
    passed = 0

    for page_name in ("page_003", "page_005", "page_009", "page_018"):
        page_dir = raw_dir / page_name
        label_files = list(page_dir.glob("*_label.txt")) if page_dir.exists() else []
        img_files = [
            p for p in page_dir.iterdir()
            if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png"}
        ] if page_dir.exists() else []
        if not label_files or not img_files:
            continue

        gt_lines = [
            ln.strip()
            for ln in label_files[0].read_text(encoding="utf-8").splitlines()
            if ln.strip() and not ln.strip().upper().startswith("TOTAL")
        ]
        # Evaluasi gambar utama (_normal atau pertama)
        target_img = next((p for p in img_files if "normal" in p.stem.lower()), img_files[0])
        extracted = svc.extract_raw_rows(target_img.read_bytes())
        recap = postprocess_extraction(extracted["items"], extracted["raw_text"])
        matched_items = [it for it in recap["items"] if it["matched"]]
        checks += 1
        if len(matched_items) == len(gt_lines):
            passed += 1

    unk_03 = raw_dir / "unknown_raw" / "unknown_03.jpeg"
    if unk_03.exists():
        extracted = svc.extract_raw_rows(unk_03.read_bytes())
        recap = postprocess_extraction(extracted["items"], extracted["raw_text"])
        checks += 1
        if len([it for it in recap["items"] if it["matched"]]) == 0:
            passed += 1

    return (passed / checks) if checks > 0 else None


def evaluate_checkpoint_metrics(
    checkpoint_path: Path,
    test_dir: Optional[Path] = None,
    feedback_eval_dir: Optional[Path] = None,
    run_page_benchmark: bool = False,
) -> Dict[str, Any]:
    """Mengukur metrik lengkap sebuah checkpoint .pth pada held-out test, feedback eval, dan benchmark halaman."""
    svc = CustomOCRService(model_path=str(checkpoint_path))
    metrics: Dict[str, Any] = {
        "model_path": str(checkpoint_path),
        "architecture": svc.architecture,
        "model_version": svc.model_version,
    }

    if test_dir and test_dir.exists():
        test_res = _eval_imagefolder(svc, test_dir)
        if test_res["count"] > 0:
            metrics.update(
                {
                    "test_count": test_res["count"],
                    "overall_acc": test_res["overall_acc"],
                    "macro_f1": test_res["macro_f1"],
                    "real_acc": test_res["real_acc"],
                    "unknown_recall": test_res["unknown_recall"],
                }
            )

    if feedback_eval_dir and feedback_eval_dir.exists():
        fb_res = _eval_imagefolder(svc, feedback_eval_dir)
        if fb_res["count"] > 0:
            metrics["feedback_eval_count"] = fb_res["count"]
            metrics["feedback_eval_acc"] = fb_res["overall_acc"]

    if run_page_benchmark:
        bench_score = _run_raw_page_benchmark(svc)
        if bench_score is not None:
            metrics["benchmark_page_acc"] = bench_score

    return metrics


def check_zero_regression_gate(
    baseline_metrics: Dict[str, Any],
    candidate_metrics: Dict[str, Any],
    tolerance: float = 0.0,
    min_feedback_acc: float = 0.0,
) -> Dict[str, Any]:
    """
    Zero-Regression Gate: menolak model kandidat jika terjadi penurunan pada salah satu metrik utama
    dibandingkan model produksi saat ini.
    """
    reasons: List[str] = []
    required_keys = ("overall_acc", "real_acc", "unknown_recall", "macro_f1")
    for key in required_keys:
        if key in baseline_metrics and key in candidate_metrics:
            b_val = float(baseline_metrics[key])
            c_val = float(candidate_metrics[key])
            if c_val + tolerance < b_val:
                reasons.append(f"Regresi {key}: kandidat {c_val:.4f} < produksi {b_val:.4f}")

    if "feedback_eval_acc" in candidate_metrics:
        c_fb = float(candidate_metrics["feedback_eval_acc"])
        if c_fb < min_feedback_acc:
            reasons.append(
                f"Feedback eval acc terlalu rendah: {c_fb:.4f} < {min_feedback_acc:.4f}"
            )
        if "feedback_eval_acc" in baseline_metrics:
            b_fb = float(baseline_metrics["feedback_eval_acc"])
            if c_fb + tolerance < b_fb:
                reasons.append(f"Regresi feedback_eval_acc: {c_fb:.4f} < {b_fb:.4f}")

    if "benchmark_page_acc" in baseline_metrics and "benchmark_page_acc" in candidate_metrics:
        b_pg = float(baseline_metrics["benchmark_page_acc"])
        c_pg = float(candidate_metrics["benchmark_page_acc"])
        if c_pg + tolerance < b_pg:
            reasons.append(f"Regresi benchmark_page_acc: {c_pg:.4f} < {b_pg:.4f}")

    return {
        "passed": len(reasons) == 0,
        "reasons": reasons,
        "baseline": baseline_metrics,
        "candidate": candidate_metrics,
    }


def promote_candidate_checkpoint(
    candidate_path: Path,
    target_path: Path = _DEFAULT_MODEL_PATH,
    backup_dir: Optional[Path] = None,
    ds_target_path: Optional[Path] = _DEFAULT_DS_MODEL_PATH,
    classes_json_path: Optional[Path] = _DEFAULT_CLASSES_PATH,
) -> Dict[str, str]:
    """Membuat backup checkpoint produksi lama lalu mempromosikan bobot .pth baru secara atomik."""
    target_path = Path(target_path)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    backup_root = Path(backup_dir) if backup_dir else (target_path.parent / "backups")
    backup_root.mkdir(parents=True, exist_ok=True)

    backup_path_str = ""
    if target_path.exists():
        backup_file = backup_root / f"{target_path.stem}_{ts}.pth"
        shutil.copy2(target_path, backup_file)
        backup_path_str = str(backup_file)

    # Atomic replace di direktori target yang sama
    tmp_fd, tmp_name = tempfile.mkstemp(dir=str(target_path.parent), suffix=".tmp.pth")
    os.close(tmp_fd)
    shutil.copy2(candidate_path, tmp_name)
    os.replace(tmp_name, target_path)

    if ds_target_path is not None and Path(ds_target_path).parent.exists():
        ds_target = Path(ds_target_path)
        ds_fd, ds_tmp = tempfile.mkstemp(dir=str(ds_target.parent), suffix=".tmp.pth")
        os.close(ds_fd)
        shutil.copy2(candidate_path, ds_tmp)
        os.replace(ds_tmp, ds_target)

    ckpt = torch.load(target_path, map_location="cpu", weights_only=False)
    if classes_json_path is not None and "classes" in ckpt:
        Path(classes_json_path).write_text(
            json.dumps({"classes": list(ckpt["classes"])}, indent=2),
            encoding="utf-8",
        )

    digest = hashlib.sha256(target_path.read_bytes()).hexdigest()[:8]
    model_version = str(ckpt.get("model_version") or f"{target_path.stem}_{ts}_{digest}")
    return {
        "backup_path": backup_path_str,
        "target_path": str(target_path),
        "model_version": model_version,
    }


def trigger_live_reload(reload_url: str, api_key: Optional[str] = None, timeout: int = 10) -> Dict[str, Any]:
    """Memanggil POST /api/v1/ai/reload-model pada FastAPI yang sedang berjalan."""
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["X-API-Key"] = api_key
    req = urllib_request.Request(reload_url, data=b"{}", headers=headers, method="POST")
    with urllib_request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def train_candidate_from_staged_dirs(
    train_dir: Path,
    val_dir: Path,
    test_dir: Path,
    candidate_out_path: Path,
    epochs: int = 12,
    batch_size: int = 32,
    real_share: float = 0.55,
    model_version: Optional[str] = None,
) -> Path:
    """Melatih model kandidat (MobileNetV2 vs ResNet18) menggunakan pipeline train_custom_ocr.py."""
    mod = load_train_custom_ocr_module()
    (
        train_loader,
        val_loader,
        test_loader,
        class_names,
        _train_ds,
        val_dataset,
        _train_indices,
        val_indices,
        test_dataset,
        _sampling_stats,
        _used_external_val,
    ) = mod.get_dataloaders(
        str(train_dir),
        str(test_dir),
        val_dir=str(val_dir),
        batch_size=batch_size,
        val_ratio=0.15,
        real_share=real_share,
    )
    num_classes = len(class_names)
    device = torch.device("cpu")

    model_mb = mod.build_mobilenet_v2(num_classes)
    model_mb, val_acc_mb, val_f1_mb, val_preds_mb, val_targets = mod.train_and_evaluate(
        model_mb, train_loader, val_loader, class_weights=None, epochs=epochs, lr=0.001, device=device, model_name="MobileNetV2"
    )
    mb_real = mod.compute_subset_metrics(val_dataset, val_preds_mb, val_targets, "real__", indices_subset=val_indices)

    model_res = mod.build_resnet18(num_classes)
    model_res, val_acc_res, val_f1_res, val_preds_res, _ = mod.train_and_evaluate(
        model_res, train_loader, val_loader, class_weights=None, epochs=epochs, lr=0.0007, device=device, model_name="ResNet18"
    )
    res_real = mod.compute_subset_metrics(val_dataset, val_preds_res, val_targets, "real__", indices_subset=val_indices)

    score_mb = 0.5 * val_f1_mb + 0.5 * mb_real["accuracy"] if mb_real["count"] > 0 else 0.5 * val_f1_mb + 0.5 * val_acc_mb
    score_res = 0.5 * val_f1_res + 0.5 * res_real["accuracy"] if res_real["count"] > 0 else 0.5 * val_f1_res + 0.5 * val_acc_res

    if score_res >= score_mb:
        best_model, best_arch = model_res, "resnet18"
    else:
        best_model, best_arch = model_mb, "mobilenet_v2"

    test_preds, targets = mod.evaluate_predictions(best_model, test_loader, device)
    best_acc = float(accuracy_score(targets, test_preds))
    best_f1 = float(f1_score(targets, test_preds, average="macro", zero_division=0))
    best_real = mod.compute_subset_metrics(test_dataset, test_preds, targets, "real__")

    payload = {
        "model_state_dict": best_model.state_dict(),
        "model_architecture": best_arch,
        "input_norm": "illumination_letterbox_v1",
        "classes": class_names,
        "num_classes": num_classes,
        "macro_f1": best_f1,
        "accuracy": best_acc,
        "real_umkm_accuracy": best_real["accuracy"],
        "model_version": model_version or f"retrain_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}",
    }
    candidate_out_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(payload, candidate_out_path)
    return candidate_out_path


def run_retrain_pipeline(
    *,
    staging_dir: Optional[Path] = None,
    core_train_dir: Optional[Path] = None,
    core_val_dir: Optional[Path] = None,
    core_test_dir: Optional[Path] = None,
    target_model_path: Path = _DEFAULT_MODEL_PATH,
    ds_model_path: Optional[Path] = _DEFAULT_DS_MODEL_PATH,
    classes_json_path: Optional[Path] = _DEFAULT_CLASSES_PATH,
    min_approved: Optional[int] = None,
    epochs: int = 12,
    batch_size: int = 32,
    real_share: float = 0.55,
    dry_run: bool = False,
    tolerance: float = 0.0,
    run_page_benchmark: bool = False,
    reload_url: Optional[str] = None,
    api_key: Optional[str] = None,
    report_out: Optional[Path] = None,
) -> Dict[str, Any]:
    """Menjalankan siklus retrain Opsi A dari feedback_staging hingga promosi atomik & laporan JSON."""
    base_staging = resolve_staging_dir(staging_dir)
    threshold = int(min_approved if min_approved is not None else settings.FEEDBACK_RETRAIN_THRESHOLD)
    approved_samples = fetch_approved_trainable_samples(staging_dir=base_staging)

    if len(approved_samples) < threshold:
        return {
            "status": "not_ready",
            "promoted": False,
            "approved_count": len(approved_samples),
            "min_approved": threshold,
            "message": f"Kuota sampel approved belum mencukupi ({len(approved_samples)}/{threshold}).",
        }

    fb_train, fb_eval = group_split_feedback_samples(approved_samples, val_ratio=0.20, seed=42)
    train_hashes = {s["source_photo_hash"] for s in fb_train}
    eval_hashes = {s["source_photo_hash"] for s in fb_eval}
    assert train_hashes.isdisjoint(eval_hashes), "Data leakage source_photo_hash terdeteksi!"

    c_train = core_train_dir or (_REPO_ROOT / "data-science" / "dataset" / "ocr" / "train")
    c_val = core_val_dir or (_REPO_ROOT / "data-science" / "dataset" / "ocr" / "val")
    c_test = core_test_dir or (_REPO_ROOT / "data-science" / "dataset" / "ocr" / "test")

    plan = {
        "status": "dry_run" if dry_run else "running",
        "promoted": False,
        "approved_count": len(approved_samples),
        "min_approved": threshold,
        "feedback_train_count": len(fb_train),
        "feedback_eval_count": len(fb_eval),
        "unique_train_hashes": len(train_hashes),
        "unique_eval_hashes": len(eval_hashes),
        "core_train_exists": c_train.exists(),
        "core_val_exists": c_val.exists(),
        "core_test_exists": c_test.exists(),
        "target_model_path": str(target_model_path),
    }

    if dry_run:
        return plan

    if not c_test.exists() or not any(c_test.rglob("*.png")):
        raise FileNotFoundError(
            f"Held-out test dataset tidak ditemukan di {c_test}. "
            "Jalankan prepare_umkm_ocr_dataset.py atau tentukan --test-dir."
        )

    with tempfile.TemporaryDirectory(prefix="ocr_retrain_") as tmp_dir_str:
        work_dir = Path(tmp_dir_str)
        staged = stage_merged_dataset(
            work_dir=work_dir,
            train_samples=fb_train,
            eval_samples=fb_eval,
            core_train_dir=c_train,
            core_val_dir=c_val,
            core_test_dir=c_test,
            staging_dir=base_staging,
        )

        ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        candidate_pth = work_dir / "candidate_ocr.pth"
        train_candidate_from_staged_dirs(
            train_dir=staged["train_dir"],
            val_dir=staged["val_dir"],
            test_dir=staged["test_dir"],
            candidate_out_path=candidate_pth,
            epochs=epochs,
            batch_size=batch_size,
            real_share=real_share,
            model_version=f"retrain_{ts}",
        )

        baseline_metrics = evaluate_checkpoint_metrics(
            target_model_path,
            test_dir=staged["test_dir"],
            feedback_eval_dir=staged["feedback_eval_dir"],
            run_page_benchmark=run_page_benchmark,
        )
        candidate_metrics = evaluate_checkpoint_metrics(
            candidate_pth,
            test_dir=staged["test_dir"],
            feedback_eval_dir=staged["feedback_eval_dir"],
            run_page_benchmark=run_page_benchmark,
        )
        gate = check_zero_regression_gate(
            baseline_metrics=baseline_metrics,
            candidate_metrics=candidate_metrics,
            tolerance=tolerance,
        )

        report: Dict[str, Any] = {
            **plan,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "gate": gate,
        }

        if not gate["passed"]:
            report["status"] = "rejected_by_gate"
            report["promoted"] = False
        else:
            promo = promote_candidate_checkpoint(
                candidate_path=candidate_pth,
                target_path=target_model_path,
                ds_target_path=ds_model_path,
                classes_json_path=classes_json_path,
            )
            trained_count = mark_samples_trained(
                [s["sample_id"] for s in approved_samples],
                model_version=promo["model_version"],
                staging_dir=base_staging,
            )
            report["status"] = "promoted"
            report["promoted"] = True
            report["promotion"] = promo
            report["trained_samples_marked"] = trained_count

            if reload_url:
                try:
                    report["reload_response"] = trigger_live_reload(reload_url, api_key=api_key)
                except Exception as exc:
                    report["reload_error"] = str(exc)

    out_path = report_out or (base_staging / "reports" / f"retrain_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    report["report_path"] = str(out_path)
    return report
