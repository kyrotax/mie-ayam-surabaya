"""CLI Kurasi & Status Feedback Staging (Opsi A Active Learning)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Optional

ML_DIR = Path(__file__).resolve().parents[1]
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.pipeline.feedback_staging import (  # noqa: E402
    curate_sample,
    get_sample,
    get_sample_crop_path,
    get_staging_summary,
    list_staging_samples,
)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Kurasi sampel OCR di ruang karantina feedback_staging.")
    parser.add_argument("--staging-dir", type=str, default=None, help="Override direktori feedback_staging.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_stats = sub.add_parser("stats", help="Tampilkan ringkasan kuota & status staging.")
    p_stats.add_argument("--json", action="store_true", help="Output JSON.")

    p_list = sub.add_parser("list", help="Tampilkan daftar sampel feedback_staging.")
    p_list.add_argument("--status", default="pending", help="Filter status (pending|approved|rejected|archived_out_of_scope|trained|all).")
    p_list.add_argument("--kind", default=None, help="Filter jenis (qty|item|unknown_candidate).")
    p_list.add_argument("--limit", type=int, default=50)
    p_list.add_argument("--json", action="store_true")

    p_inspect = sub.add_parser("inspect", help="Lihat detail satu sampel.")
    p_inspect.add_argument("sample_id")
    p_inspect.add_argument("--json", action="store_true")

    p_approve = sub.add_parser("approve", help="Setujui sampel untuk masuk batch retrain berikutnya.")
    p_approve.add_argument("sample_ids", nargs="*", help="Daftar sample_id yang disetujui.")
    p_approve.add_argument("--all-pending", action="store_true", help="Setujui semua sampel pending yang valid dalam 14 kelas.")
    p_approve.add_argument("--label", default=None, help="Opsional koreksi label sebelum approve.")

    p_reject = sub.add_parser("reject", help="Tolak sampel (mis. crop terpotong / blur / label salah).")
    p_reject.add_argument("sample_id")
    p_reject.add_argument("--reason", default="label_salah", help="Alasan penolakan (mis. crop_terpotong, blur, label_salah).")

    args = parser.parse_args(argv)
    staging_dir = Path(args.staging_dir) if args.staging_dir else None

    if args.command == "stats":
        summary = get_staging_summary(staging_dir=staging_dir)
        if args.json:
            print(json.dumps(summary, indent=2, ensure_ascii=False))
        else:
            print("=== Status Feedback Staging (Opsi A) ===")
            print(f"Pending              : {summary['pending']}")
            print(f"Approved (Siap Latih): {summary['approved_trainable']} / {summary['retrain_threshold']}")
            print(f"Rejected             : {summary['rejected']}")
            print(f"Out-of-Scope Archive : {summary['archived_out_of_scope']}")
            print(f"Trained              : {summary['trained']}")
            print(f"Unique Foto Approved : {summary['unique_photos_approved']}")
            print(f"Siap Retrain         : {'YA' if summary['ready_to_retrain'] else 'BELUM'}")
        return 0

    if args.command == "list":
        data = list_staging_samples(
            status=args.status,
            kind=args.kind,
            limit=args.limit,
            staging_dir=staging_dir,
        )
        if args.json:
            print(json.dumps(data, indent=2, ensure_ascii=False))
        else:
            print(f"Total: {data['total']} (menampilkan {len(data['samples'])})")
            for s in data["samples"]:
                print(
                    f"- {s['sample_id']} | {s['status']:21s} | {s['kind']:17s} | "
                    f"pred={s['predicted_label']!r} ({s['predicted_conf']:.2f}) -> "
                    f"corr={s['corrected_label']!r} | in14={s['in_14_classes']} | "
                    f"hash={s['source_photo_hash'][:8]}"
                )
        return 0

    if args.command == "inspect":
        sample = get_sample(args.sample_id, staging_dir=staging_dir)
        if not sample:
            print(f"Sampel '{args.sample_id}' tidak ditemukan.", file=sys.stderr)
            return 1
        crop_path = get_sample_crop_path(args.sample_id, staging_dir=staging_dir)
        sample_out = {**sample, "resolved_crop_path": str(crop_path) if crop_path else None}
        if args.json:
            print(json.dumps(sample_out, indent=2, ensure_ascii=False))
        else:
            for k, v in sample_out.items():
                print(f"{k:22s}: {v}")
        return 0

    if args.command == "approve":
        ids = list(args.sample_ids)
        if args.all_pending:
            pending = list_staging_samples(status="pending", limit=500, staging_dir=staging_dir)["samples"]
            ids.extend(s["sample_id"] for s in pending if s.get("in_14_classes"))
        if not ids:
            print("Tidak ada sample_id untuk disetujui.", file=sys.stderr)
            return 1
        approved_cnt = 0
        for sid in ids:
            try:
                updated = curate_sample(
                    sid,
                    status="approved",
                    corrected_label=args.label,
                    staging_dir=staging_dir,
                )
                print(f"APPROVED: {updated['sample_id']} -> {updated['corrected_label']}")
                approved_cnt += 1
            except (KeyError, ValueError) as exc:
                print(f"SKIP {sid}: {exc}", file=sys.stderr)
        return 0 if approved_cnt > 0 else 1

    if args.command == "reject":
        try:
            updated = curate_sample(
                args.sample_id,
                status="rejected",
                rejection_reason=args.reason,
                staging_dir=staging_dir,
            )
            print(f"REJECTED: {updated['sample_id']} (reason={updated['rejection_reason']})")
            return 0
        except (KeyError, ValueError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
