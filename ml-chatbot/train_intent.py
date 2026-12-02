from pathlib import Path
import joblib
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

from app.normalize import normalize_text

BASE_DIR = Path(__file__).resolve().parent
DATASET_PATH = BASE_DIR / "dataset" / "intent_dataset.csv"
MODEL_DIR = BASE_DIR / "models"
MODEL_PATH = MODEL_DIR / "intent_svm.joblib"


def build_pipeline() -> Pipeline:
    return Pipeline(
        [
            (
                "tfidf",
                TfidfVectorizer(
                    ngram_range=(1, 2),
                    sublinear_tf=True,
                    min_df=1,
                ),
            ),
            (
                "clf",
                CalibratedClassifierCV(
                    estimator=LinearSVC(C=1.0, class_weight="balanced", random_state=42),
                    cv=5,
                ),
            ),
        ]
    )


def main() -> None:
    df = pd.read_csv(DATASET_PATH)
    df["normalized_text"] = df["text"].astype(str).apply(normalize_text)

    X = df["normalized_text"]
    y = df["intent"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    eval_pipeline = build_pipeline()
    eval_pipeline.fit(X_train, y_train)

    y_pred = eval_pipeline.predict(X_test)
    acc = accuracy_score(y_test, y_pred)
    macro_f1 = f1_score(y_test, y_pred, average="macro")
    labels = sorted(y.unique())

    print(f"Dataset size: {len(df)} unique samples")
    print(f"Holdout size: {len(y_test)}")
    print(f"Validation Accuracy: {acc:.4f}")
    print(f"Validation Macro-F1: {macro_f1:.4f}")
    print("\nClassification Report:")
    print(classification_report(y_test, y_pred, digits=4))
    print("Confusion Matrix (rows=true, cols=pred):", labels)
    print(confusion_matrix(y_test, y_pred, labels=labels))

    # Print any misclassified holdout samples for error analysis
    errors = df.loc[y_test.index][y_test != y_pred]
    if not errors.empty:
        print(f"\nMisclassified holdout samples ({len(errors)}):")
        for idx, row in errors.iterrows():
            pred_lbl = y_pred[list(y_test.index).index(idx)]
            print(f"  - true={row['intent']} pred={pred_lbl} | {row['text']}")

    # Latih ulang pada seluruh dataset untuk artefak produksi
    prod_pipeline = build_pipeline()
    prod_pipeline.fit(X, y)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(prod_pipeline, MODEL_PATH)
    print(f"\nModel saved to: {MODEL_PATH}")


if __name__ == "__main__":
    main()
