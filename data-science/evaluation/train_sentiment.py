"""
Model Klasifikasi Sentimen Ulasan Pelanggan Mie Ayam Surabaya (Side Quest).
2 Kelas: 'positif' dan 'negatif'.
Metodologi anti data leakage:
1. Memuat dataset ulasan bersih (data-science/dataset/chat/sentiment_dataset.csv).
2. Normalisasi teks & dialek Suroboyoan menggunakan ml/app/classifier/normalize.py.
3. Deduplikasi sebelum split 80/20 stratified.
4. Perbandingan 2 model via Stratified 5-Fold CV (Logistic Regression vs Linear SVM).
5. Pelatihan ulang model terbaik pada seluruh dataset ke ml/app/classifier/sentiment_model.joblib.
"""

from __future__ import annotations

from pathlib import Path
import sys

import joblib
import pandas as pd
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

REPO_ROOT = Path(__file__).resolve().parents[2]
ML_DIR = REPO_ROOT / "ml"
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.classifier.normalize import normalize_text

DATASET_PATH = REPO_ROOT / "data-science" / "dataset" / "chat" / "sentiment_dataset.csv"
ML_MODEL_PATH = ML_DIR / "app" / "classifier" / "sentiment_model.joblib"
DS_MODEL_PATH = REPO_ROOT / "data-science" / "models" / "sentiment_model.joblib"
REPORT_PATH = REPO_ROOT / "data-science" / "evaluation" / "reports" / "sentiment_evaluation_report.md"


def build_features() -> FeatureUnion:
    return FeatureUnion(
        [
            (
                "word",
                TfidfVectorizer(ngram_range=(1, 3), sublinear_tf=True, min_df=1, max_df=0.95),
            ),
            (
                "char",
                TfidfVectorizer(
                    analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=2, max_df=0.95
                ),
            ),
        ]
    )


def main() -> None:
    if not DATASET_PATH.exists():
        raise FileNotFoundError(f"Dataset sentimen tidak ditemukan: {DATASET_PATH}")

    raw_df = pd.read_csv(DATASET_PATH)
    raw_df["clean_text"] = raw_df["text"].astype(str).apply(normalize_text)
    raw_df["sentiment"] = raw_df["sentiment"].astype(str).str.strip().str.lower()
    df = (
        raw_df[(raw_df["clean_text"] != "") & (raw_df["sentiment"].isin(["positif", "negatif"]))]
        .drop_duplicates(subset=["clean_text"])
        .reset_index(drop=True)
    )

    print(f"Dataset sentimen bersih: {len(df)} sampel unik")
    print("Distribusi kelas:", df["sentiment"].value_counts().to_dict())

    X_train, X_test, y_train, y_test = train_test_split(
        df["clean_text"].values,
        df["sentiment"].values,
        test_size=0.20,
        random_state=42,
        stratify=df["sentiment"].values,
    )

    candidates = [
        (
            "Word+Char TF-IDF + Logistic Regression (C=2.0, balanced)",
            Pipeline(
                [
                    ("features", build_features()),
                    (
                        "clf",
                        LogisticRegression(
                            C=2.0, max_iter=1000, class_weight="balanced", random_state=42
                        ),
                    ),
                ]
            ),
        ),
        (
            "Word+Char TF-IDF + Calibrated Linear SVM (C=1.0, balanced)",
            Pipeline(
                [
                    ("features", build_features()),
                    (
                        "clf",
                        CalibratedClassifierCV(
                            estimator=LinearSVC(C=1.0, class_weight="balanced", random_state=42),
                            cv=5,
                        ),
                    ),
                ]
            ),
        ),
    ]

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    results = []
    best_entry = None

    print("\n--- Stratified 5-Fold CV (Train Split) ---")
    for name, pipe in candidates:
        scores = cross_val_score(pipe, X_train, y_train, cv=cv, scoring="f1_macro")
        fitted = clone(pipe).fit(X_train, y_train)
        preds = fitted.predict(X_test)
        acc = accuracy_score(y_test, preds)
        macro_f1 = f1_score(y_test, preds, average="macro")
        weighted_f1 = f1_score(y_test, preds, average="weighted")
        print(
            f"  {name} | CV Macro-F1: {scores.mean():.4f} (+/- {scores.std():.4f}) "
            f"| Test Acc: {acc:.4f} | Test Macro-F1: {macro_f1:.4f}"
        )
        entry = {
            "name": name,
            "pipeline": pipe,
            "cv_mean": float(scores.mean()),
            "cv_std": float(scores.std()),
            "test_acc": float(acc),
            "test_macro_f1": float(macro_f1),
            "test_weighted_f1": float(weighted_f1),
            "preds": preds,
        }
        results.append(entry)
        if best_entry is None or entry["cv_mean"] > best_entry["cv_mean"]:
            best_entry = entry

    assert best_entry is not None
    print(f"\nModel Terpilih: {best_entry['name']}")
    print(classification_report(y_test, best_entry["preds"], digits=4))

    prod_pipeline = clone(best_entry["pipeline"]).fit(df["clean_text"].values, df["sentiment"].values)
    artifact = {
        "pipeline": prod_pipeline,
        "classes": [str(c) for c in prod_pipeline.classes_],
        "model_name": best_entry["name"],
        "cv_macro_f1": round(best_entry["cv_mean"], 4),
        "test_accuracy": round(best_entry["test_acc"], 4),
        "test_macro_f1": round(best_entry["test_macro_f1"], 4),
    }

    ML_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    DS_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)

    joblib.dump(artifact, ML_MODEL_PATH)
    joblib.dump(artifact, DS_MODEL_PATH)
    print(f"Model sentimen tersimpan di: {ML_MODEL_PATH}")

    report_dict = classification_report(y_test, best_entry["preds"], output_dict=True)
    dist = df["sentiment"].value_counts().to_dict()
    lines = [
        "# Laporan Evaluasi Model Klasifikasi Sentimen Ulasan Pelanggan (2 Kelas)",
        "",
        f"- **Dataset:** `data-science/dataset/chat/sentiment_dataset.csv` ({len(df)} sampel unik bebas duplikasi & data leakage)",
        f"- **Distribusi Kelas:** `positif` = {dist.get('positif', 0)}, `negatif` = {dist.get('negatif', 0)}",
        f"- **Split:** 80% Train ({len(y_train)}) / 20% Holdout Test ({len(y_test)}), Stratified (`random_state=42`)",
        "",
        "## Perbandingan Kandidat Model",
        "",
        "| Model | CV Macro-F1 (5-Fold) | Holdout Accuracy | Holdout Macro-F1 | Keterangan |",
        "| :--- | :---: | :---: | :---: | :--- |",
    ]
    for r in results:
        tag = "**Model Terpilih**" if r["name"] == best_entry["name"] else "Kandidat"
        lines.append(
            f"| {r['name']} | {r['cv_mean']:.4f} ± {r['cv_std']:.4f} | {r['test_acc']:.4f} | {r['test_macro_f1']:.4f} | {tag} |"
        )
    lines.extend(
        [
            "",
            "## Detail Performa per Kelas (Holdout Test)",
            "",
            "| Kelas Sentimen | Precision | Recall | F1-Score | Support |",
            "| :--- | :---: | :---: | :---: | :---: |",
        ]
    )
    for lbl in sorted(dist.keys()):
        m = report_dict[lbl]
        lines.append(f"| `{lbl}` | {m['precision']:.4f} | {m['recall']:.4f} | {m['f1-score']:.4f} | {int(m['support'])} |")
    lines.append(
        f"| **Macro Avg** | **{report_dict['macro avg']['precision']:.4f}** | **{report_dict['macro avg']['recall']:.4f}** | **{report_dict['macro avg']['f1-score']:.4f}** | **{len(y_test)}** |"
    )
    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Laporan evaluasi tersimpan di: {REPORT_PATH}")


if __name__ == "__main__":
    main()
