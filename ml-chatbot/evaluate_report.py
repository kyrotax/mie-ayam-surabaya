from pathlib import Path
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC
from sklearn.utils.class_weight import compute_sample_weight

from app.normalize import normalize_text

BASE_DIR = Path(__file__).resolve().parent
DATASET_PATH = BASE_DIR / "dataset" / "intent_dataset.csv"
REPORT_DIR = BASE_DIR.parent / "data-science" / "evaluation" / "reports"


def compute_ovr_hinge_loss(decision_scores: np.ndarray, y_true: np.ndarray, classes: np.ndarray) -> float:
    """Average One-vs-Rest hinge loss across samples and classes."""
    # y_bin in {-1, +1} of shape (n_samples, n_classes)
    y_bin = np.where(y_true[:, None] == classes[None, :], 1.0, -1.0)
    margins = 1.0 - y_bin * decision_scores
    hinge = np.maximum(0.0, margins)
    return float(np.mean(hinge))


def plot_confusion_matrix(
    cm: np.ndarray,
    labels: list[str],
    acc: float,
    macro_f1: float,
    out_path: Path,
) -> None:
    cm_norm = cm.astype(float) / cm.sum(axis=1, keepdims=True)

    fig, ax = plt.subplots(figsize=(8.2, 6.8), dpi=200)
    im = ax.imshow(cm_norm, interpolation="nearest", cmap="Blues", vmin=0.0, vmax=1.0)
    cbar = fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    cbar.set_label("Recall (Row-Normalized)", fontsize=10)

    ax.set(
        xticks=np.arange(len(labels)),
        yticks=np.arange(len(labels)),
        xticklabels=labels,
        yticklabels=labels,
        ylabel="True Label (Aktual)",
        xlabel="Predicted Label (Prediksi)",
        title=(
            f"Confusion Matrix Chatbot Intent (Holdout n={int(cm.sum())})\n"
            f"Accuracy: {acc:.2%} | Macro-F1: {macro_f1:.4f}"
        ),
    )
    plt.setp(ax.get_xticklabels(), rotation=25, ha="right", rotation_mode="anchor")

    thresh = 0.5
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            count = cm[i, j]
            pct = cm_norm[i, j] * 100.0
            color = "white" if cm_norm[i, j] > thresh else "black"
            ax.text(
                j,
                i,
                f"{count}\n({pct:.1f}%)",
                ha="center",
                va="center",
                color=color,
                fontsize=9.5,
                fontweight="bold" if i == j else "normal",
            )

    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def plot_epoch_curves(
    epochs: list[int],
    train_losses: list[float],
    val_losses: list[float],
    train_accs: list[float],
    val_accs: list[float],
    out_path: Path,
) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.5, 4.8), dpi=200)

    # Panel 1: Loss per epoch
    ax1.plot(epochs, train_losses, marker="o", markersize=3.5, linewidth=2, label="Train Hinge Loss", color="#1d4ed8")
    ax1.plot(epochs, val_losses, marker="s", markersize=3.5, linewidth=2, label="Validation Hinge Loss", color="#dc2626")
    ax1.set_title("Kurva Loss per Epoch (Linear SVM / SGD)", fontsize=11.5, fontweight="bold")
    ax1.set_xlabel("Epoch")
    ax1.set_ylabel("Average OvR Hinge Loss")
    ax1.grid(True, linestyle="--", alpha=0.35)
    ax1.legend(frameon=True)

    # Panel 2: Accuracy per epoch
    ax2.plot(epochs, [a * 100 for a in train_accs], marker="o", markersize=3.5, linewidth=2, label="Train Accuracy", color="#059669")
    ax2.plot(epochs, [a * 100 for a in val_accs], marker="s", markersize=3.5, linewidth=2, label="Validation Accuracy", color="#d97706")
    ax2.set_title("Kurva Akurasi per Epoch (Linear SVM / SGD)", fontsize=11.5, fontweight="bold")
    ax2.set_xlabel("Epoch")
    ax2.set_ylabel("Accuracy (%)")
    ax2.set_ylim(50, 102)
    ax2.grid(True, linestyle="--", alpha=0.35)
    ax2.legend(frameon=True, loc="lower right")

    fig.suptitle(
        "Training & Validation Dynamics - Chatbot Intent Classifier (TF-IDF + Linear SVM)",
        fontsize=12.5,
        fontweight="bold",
        y=1.02,
    )
    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    REPORT_DIR.mkdir(parents=True, exist_ok=True)

    df = pd.read_csv(DATASET_PATH)
    df["normalized_text"] = df["text"].astype(str).apply(normalize_text)

    X_train_txt, X_test_txt, y_train, y_test = train_test_split(
        df["normalized_text"].values,
        df["intent"].values,
        test_size=0.2,
        random_state=42,
        stratify=df["intent"].values,
    )

    # 1. Production model evaluation & Confusion Matrix
    prod_pipeline = Pipeline(
        [
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, min_df=1)),
            (
                "clf",
                CalibratedClassifierCV(
                    estimator=LinearSVC(C=1.0, class_weight="balanced", random_state=42),
                    cv=5,
                ),
            ),
        ]
    )
    prod_pipeline.fit(X_train_txt, y_train)
    y_pred = prod_pipeline.predict(X_test_txt)

    acc = accuracy_score(y_test, y_pred)
    macro_f1 = f1_score(y_test, y_pred, average="macro")
    labels = sorted(np.unique(y_test).tolist())
    cm = confusion_matrix(y_test, y_pred, labels=labels)

    cm_path = REPORT_DIR / "chatbot_confusion_matrix.png"
    plot_confusion_matrix(cm, labels, acc, macro_f1, cm_path)

    print("=== Production Model (TF-IDF + Calibrated LinearSVC) ===")
    print(f"Train samples: {len(y_train)}, Test samples: {len(y_test)}")
    print(f"Holdout Accuracy: {acc:.4f} ({acc:.2%})")
    print(f"Holdout Macro-F1: {macro_f1:.4f}")
    print(classification_report(y_test, y_pred, digits=4))

    # 2. Epoch-by-epoch training curve using SGDClassifier(loss='hinge')
    vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, min_df=1)
    X_train_vec = vec.fit_transform(X_train_txt)
    X_test_vec = vec.transform(X_test_txt)

    classes = np.array(labels)
    sample_weights = compute_sample_weight("balanced", y_train)

    sgd = SGDClassifier(
        loss="hinge",
        alpha=1e-4,
        learning_rate="optimal",
        random_state=42,
    )

    rng = np.random.default_rng(42)
    n_epochs = 30
    epochs: list[int] = []
    train_losses: list[float] = []
    val_losses: list[float] = []
    train_accs: list[float] = []
    val_accs: list[float] = []

    for epoch in range(1, n_epochs + 1):
        perm = rng.permutation(len(y_train))
        sgd.partial_fit(
            X_train_vec[perm],
            y_train[perm],
            classes=classes,
            sample_weight=sample_weights[perm],
        )

        tr_scores = sgd.decision_function(X_train_vec)
        va_scores = sgd.decision_function(X_test_vec)
        tr_loss = compute_ovr_hinge_loss(tr_scores, y_train, classes)
        va_loss = compute_ovr_hinge_loss(va_scores, y_test, classes)

        tr_acc = accuracy_score(y_train, sgd.predict(X_train_vec))
        va_acc = accuracy_score(y_test, sgd.predict(X_test_vec))

        epochs.append(epoch)
        train_losses.append(tr_loss)
        val_losses.append(va_loss)
        train_accs.append(tr_acc)
        val_accs.append(va_acc)

    curve_path = REPORT_DIR / "chatbot_loss_accuracy_per_epoch.png"
    plot_epoch_curves(epochs, train_losses, val_losses, train_accs, val_accs, curve_path)

    print("=== Epoch Curve Summary (SGD Hinge Loss) ===")
    print(f"Epoch 1  -> Train Loss: {train_losses[0]:.4f}, Val Loss: {val_losses[0]:.4f}, Train Acc: {train_accs[0]:.2%}, Val Acc: {val_accs[0]:.2%}")
    print(f"Epoch 10 -> Train Loss: {train_losses[9]:.4f}, Val Loss: {val_losses[9]:.4f}, Train Acc: {train_accs[9]:.2%}, Val Acc: {val_accs[9]:.2%}")
    print(f"Epoch 20 -> Train Loss: {train_losses[19]:.4f}, Val Loss: {val_losses[19]:.4f}, Train Acc: {train_accs[19]:.2%}, Val Acc: {val_accs[19]:.2%}")
    print(f"Epoch 30 -> Train Loss: {train_losses[-1]:.4f}, Val Loss: {val_losses[-1]:.4f}, Train Acc: {train_accs[-1]:.2%}, Val Acc: {val_accs[-1]:.2%}")
    print(f"\nSaved Confusion Matrix to: {cm_path}")
    print(f"Saved Epoch Curves to:     {curve_path}")


if __name__ == "__main__":
    main()
