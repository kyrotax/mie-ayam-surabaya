"""
Training & evaluasi classifier 5-kelas intent chatbot Mie Ayam Surabaya.
Menggunakan stdlib csv + scikit-learn tanpa dependency pandas pada environment serving ml/.

Metodologi anti-leakage:
1. Normalisasi teks (dialek Suroboyoan & slang) + deduplikasi.
2. Stratified train/test split (80/20, random_state=42) SEBELUM fitting TfidfVectorizer.
3. Evaluasi kandidat model via Stratified 5-Fold Cross-Validation pada train split
   (Pipeline menjaga TF-IDF hanya di-fit pada fold latih).
4. Evaluasi final pada holdout test split (accuracy, macro-F1, weighted-F1, per-class F1).
5. Pelatihan ulang model terbaik pada seluruh dataset untuk artefak produksi .joblib.
"""

from __future__ import annotations

import argparse
from collections import Counter
import csv
from pathlib import Path
import sys

import joblib
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

ML_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = ML_DIR.parent
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from app.classifier.normalize import normalize_text

DEFAULT_DATASET_PATH = REPO_ROOT / "data-science" / "dataset" / "chat" / "intent_dataset.csv"
DEFAULT_OUTPUT_PATH = ML_DIR / "app" / "classifier" / "intent_model_best.joblib"
DEFAULT_DS_OUTPUT_PATH = REPO_ROOT / "data-science" / "models" / "intent_model_best.joblib"


def load_dataset(dataset_path: Path) -> tuple[list[str], list[str]]:
    """Memuat CSV intent (text, intent), menormalisasi, dan membuang duplikat identik."""
    if not dataset_path.exists():
        raise FileNotFoundError(f"Dataset tidak ditemukan: {dataset_path}")

    texts: list[str] = []
    labels: list[str] = []
    seen_norm: set[str] = set()

    with dataset_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            raw_text = (row.get("text") or "").strip()
            intent = (row.get("intent") or "").strip()
            if not raw_text or not intent:
                continue
            norm = normalize_text(raw_text)
            if not norm or norm in seen_norm:
                continue
            seen_norm.add(norm)
            texts.append(norm)
            labels.append(intent)

    if not texts:
        raise ValueError(f"Dataset kosong atau tidak valid: {dataset_path}")
    return texts, labels


def _make_word_vectorizer() -> TfidfVectorizer:
    return TfidfVectorizer(
        ngram_range=(1, 2),
        sublinear_tf=True,
        min_df=1,
        max_df=0.95,
    )


def _make_word_char_vectorizer() -> FeatureUnion:
    return FeatureUnion(
        [
            (
                "word",
                TfidfVectorizer(
                    ngram_range=(1, 2),
                    sublinear_tf=True,
                    min_df=1,
                    max_df=0.95,
                ),
            ),
            (
                "char_wb",
                TfidfVectorizer(
                    analyzer="char_wb",
                    ngram_range=(3, 5),
                    sublinear_tf=True,
                    min_df=2,
                    max_df=0.95,
                ),
            ),
        ]
    )


def _make_vectorizer() -> FeatureUnion:
    return _make_word_char_vectorizer()


def _candidate_specs() -> list[tuple[str, object, object]]:
    """Daftar kandidat (nama, vectorizer_factory, estimator) untuk seleksi via 5-Fold CV."""
    return [
        (
            "Word TF-IDF + Logistic Regression (C=2.0, balanced)",
            _make_word_vectorizer,
            LogisticRegression(
                C=2.0,
                max_iter=1000,
                class_weight="balanced",
                random_state=42,
            ),
        ),
        (
            "Word TF-IDF + Calibrated Linear SVM (C=1.0, balanced)",
            _make_word_vectorizer,
            CalibratedClassifierCV(
                estimator=LinearSVC(C=1.0, class_weight="balanced", random_state=42),
                cv=5,
            ),
        ),
        (
            "Word+Char TF-IDF + Logistic Regression (C=2.0, balanced)",
            _make_word_char_vectorizer,
            LogisticRegression(
                C=2.0,
                max_iter=1000,
                class_weight="balanced",
                random_state=42,
            ),
        ),
        (
            "Word+Char TF-IDF + Calibrated Linear SVM (C=0.5, balanced)",
            _make_word_char_vectorizer,
            CalibratedClassifierCV(
                estimator=LinearSVC(C=0.5, class_weight="balanced", random_state=42),
                cv=5,
            ),
        ),
        (
            "Word+Char TF-IDF + Calibrated Linear SVM (C=1.0, balanced)",
            _make_word_char_vectorizer,
            CalibratedClassifierCV(
                estimator=LinearSVC(C=1.0, class_weight="balanced", random_state=42),
                cv=5,
            ),
        ),
        (
            "Word+Char TF-IDF + Calibrated Linear SVM (C=2.0, balanced)",
            _make_word_char_vectorizer,
            CalibratedClassifierCV(
                estimator=LinearSVC(C=2.0, class_weight="balanced", random_state=42),
                cv=5,
            ),
        ),
    ]


def _candidate_estimators() -> list[tuple[str, object]]:
    return [(name, est) for name, _, est in _candidate_specs()]


def train_and_evaluate(
    dataset_path: Path = DEFAULT_DATASET_PATH,
    output_path: Path = DEFAULT_OUTPUT_PATH,
    ds_output_path: Path | None = DEFAULT_DS_OUTPUT_PATH,
) -> dict:
    """Menjalankan pipeline training, CV, evaluasi holdout, dan export model .joblib."""
    texts, labels = load_dataset(dataset_path)
    dist = Counter(labels)
    unique_labels = sorted(dist.keys())

    print("=" * 64)
    print("TRAINING & EVALUASI INTENT CLASSIFIER (5 KELAS)")
    print("=" * 64)
    print(f"Dataset      : {dataset_path}")
    print(f"Total unik   : {len(texts)} sampel")
    print(f"Distribusi   : {dict(sorted(dist.items()))}")

    X_train, X_test, y_train, y_test = train_test_split(
        texts,
        labels,
        test_size=0.20,
        random_state=42,
        stratify=labels,
    )
    overlap = set(X_train) & set(X_test)
    assert not overlap, f"Terdeteksi kebocoran sampel identik train/test: {len(overlap)}"

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    best_score = -1.0
    best_name = ""
    best_vec_factory = None
    best_estimator = None

    print("\n--- Stratified 5-Fold Cross-Validation (Train Split) ---")
    for name, vec_factory, est in _candidate_specs():
        cv_pipe = Pipeline([("tfidf", vec_factory()), ("clf", clone(est))])
        cv_scores = cross_val_score(cv_pipe, X_train, y_train, cv=skf, scoring="f1_macro")
        mean_cv = float(cv_scores.mean())
        std_cv = float(cv_scores.std())
        print(f"  {name:<58} | CV Macro-F1: {mean_cv:.4f} (+/- {std_cv:.4f})")
        if mean_cv > best_score:
            best_score = mean_cv
            best_name = name
            best_vec_factory = vec_factory
            best_estimator = est

    assert best_estimator is not None and best_vec_factory is not None

    # Evaluasi holdout test (fit vectorizer & model HANYA pada X_train)
    eval_vectorizer = best_vec_factory()
    X_train_vec = eval_vectorizer.fit_transform(X_train)
    X_test_vec = eval_vectorizer.transform(X_test)

    eval_model = clone(best_estimator)
    eval_model.fit(X_train_vec, y_train)
    y_pred = eval_model.predict(X_test_vec)

    test_acc = float(accuracy_score(y_test, y_pred))
    test_macro_f1 = float(f1_score(y_test, y_pred, average="macro"))
    test_weighted_f1 = float(f1_score(y_test, y_pred, average="weighted"))
    report_dict = classification_report(
        y_test, y_pred, labels=unique_labels, digits=4, output_dict=True
    )
    report_text = classification_report(y_test, y_pred, labels=unique_labels, digits=4)

    print("\n--- Evaluasi Holdout Test Split (20%) ---")
    print(f"Model Terpilih   : {best_name}")
    print(f"Test Accuracy    : {test_acc:.4f}")
    print(f"Test Macro-F1    : {test_macro_f1:.4f}")
    print(f"Test Weighted-F1 : {test_weighted_f1:.4f}")
    print("\nClassification Report:")
    print(report_text)

    # Fit produksi pada seluruh dataset bersih
    prod_vectorizer = best_vec_factory()
    X_all_vec = prod_vectorizer.fit_transform(texts)
    prod_model = clone(best_estimator)
    prod_model.fit(X_all_vec, labels)

    artifact = {
        "vectorizer": prod_vectorizer,
        "model": prod_model,
        "labels": unique_labels,
        "model_name": best_name,
        "cv_macro_f1": round(best_score, 4),
        "test_accuracy": round(test_acc, 4),
        "test_macro_f1": round(test_macro_f1, 4),
        "test_weighted_f1": round(test_weighted_f1, 4),
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, output_path)
    print(f"Model produksi tersimpan di: {output_path}")

    if ds_output_path is not None:
        ds_output_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(artifact, ds_output_path)
        print(f"Salinan sinkron tersimpan di: {ds_output_path}")

    return {
        "total_samples": len(texts),
        "distribution": dict(sorted(dist.items())),
        "best_model": best_name,
        "cv_macro_f1": best_score,
        "test_accuracy": test_acc,
        "test_macro_f1": test_macro_f1,
        "test_weighted_f1": test_weighted_f1,
        "classification_report": report_dict,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Train 5-class intent classifier for Mie Ayam Surabaya.")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    parser.add_argument("--ds-output", type=Path, default=DEFAULT_DS_OUTPUT_PATH)
    parser.add_argument("--no-sync-ds", action="store_true", help="Jangan tulis salinan ke data-science/models/.")
    args = parser.parse_args(argv)

    train_and_evaluate(
        dataset_path=args.dataset,
        output_path=args.output,
        ds_output_path=None if args.no_sync_ds else args.ds_output,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
