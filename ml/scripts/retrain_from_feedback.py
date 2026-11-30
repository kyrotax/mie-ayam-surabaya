"""CLI Retrain Berkala Custom OCR dengan Group-Split Anti-Leakage & Zero-Regression Gate."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
from typing import Optional

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.pipeline.retrain_gate import (  # noqa: E402
    _DEFAULT_CLASSES_PATH,
    _DEFAULT_DS_MODEL_PATH,
    _DEFAULT_MODEL_PATH,
    run_retrain_pipeline,
)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Retrain berkala Custom OCR dari feedback_staging (Opsi A) + Zero-Regression Gate."
    )
    parser.add_argument("--staging-dir", type=str, default=None, help="Override direktori feedback_staging.")
    parser.add_argument("--train-dir", type=str, default=None, help="Path dataset train inti (default: data-science/dataset/ocr/train).")
    parser.add_argument("--val-dir", type=str, default=None, help="Path dataset val inti (default: data-science/dataset/ocr/val).")
    parser.add_argument("--test-dir", type=str, default=None, help="Path dataset held-out test (default: data-science/dataset/ocr/test).")
    parser.add_argument("--model-target", type=str, default=str(_DEFAULT_MODEL_PATH), help="Path bobot .pth produksi.")
    parser.add_argument("--min-approved", type=int, default=None, help="Kuota minimal sampel approved (default: 50).")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--real-share", type=float, default=0.55)
    parser.add_argument("--tolerance", type=float, default=0.0, help="Toleransi gate (default 0.0 = strict zero regression).")
    parser.add_argument("--run-page-benchmark", action="store_true", help="Evaluasi juga halaman nota raw bila tersedia.")
    parser.add_argument("--reload-url", type=str, default=None, help="URL POST /api/v1/ai/reload-model setelah promosi berhasil.")
    parser.add_argument("--api-key", type=str, default=None, help="X-API-Key untuk endpoint reload-model.")
    parser.add_argument("--report-out", type=str, default=None, help="Path output laporan JSON.")
    parser.add_argument("--dry-run", action="store_true", help="Hanya cek kuota & rencana group-split tanpa training.")

    args = parser.parse_args(argv)
    api_key = args.api_key or os.getenv("ML_API_KEY") or os.getenv("API_KEY")

    try:
        result = run_retrain_pipeline(
            staging_dir=Path(args.staging_dir) if args.staging_dir else None,
            core_train_dir=Path(args.train_dir) if args.train_dir else None,
            core_val_dir=Path(args.val_dir) if args.val_dir else None,
            core_test_dir=Path(args.test_dir) if args.test_dir else None,
            target_model_path=Path(args.model_target),
            ds_model_path=_DEFAULT_DS_MODEL_PATH,
            classes_json_path=_DEFAULT_CLASSES_PATH,
            min_approved=args.min_approved,
            epochs=args.epochs,
            batch_size=args.batch_size,
            real_share=args.real_share,
            dry_run=args.dry_run,
            tolerance=args.tolerance,
            run_page_benchmark=args.run_page_benchmark,
            reload_url=args.reload_url,
            api_key=api_key,
            report_out=Path(args.report_out) if args.report_out else None,
        )
    except FileNotFoundError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print(json.dumps(result, indent=2, ensure_ascii=False))
    if result.get("status") == "rejected_by_gate":
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
