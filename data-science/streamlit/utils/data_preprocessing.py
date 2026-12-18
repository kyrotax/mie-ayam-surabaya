
import pandas as pd
from pathlib import Path


# ==================================================
# 1. DATASET DIRECTORY
# ==================================================

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BASE_DIR / "data"


# ==================================================
# 2. LOAD DATASET
# ==================================================

def load_data():
    """
    Membaca dataset hasil ekspor dari seed.ts.
    """

    df_transaksi = pd.read_csv(
        DATA_DIR / "transaksi.csv",
        encoding="utf-8-sig"
    )

    df_detail = pd.read_csv(
        DATA_DIR / "detail_transaksi.csv",
        encoding="utf-8-sig"
    )

    df_menu = pd.read_csv(
        DATA_DIR / "menu.csv",
        encoding="utf-8-sig"
    )

    df_chat = pd.read_csv(
        DATA_DIR / "chat_logs.csv",
        encoding="utf-8-sig"
    )

    return df_transaksi, df_detail, df_menu, df_chat


# ==================================================
# 3. DATA TYPE CONVERSION
# ==================================================

def convert_data_types(
    df_transaksi,
    df_detail,
    df_menu,
    df_chat
):

    # Konversi tanggal transaksi
    df_transaksi["created_at"] = pd.to_datetime(
        df_transaksi["created_at"],
        errors="coerce",
        utc=True
    )

    # Konversi tanggal detail transaksi
    df_detail["created_at"] = pd.to_datetime(
        df_detail["created_at"],
        errors="coerce",
        utc=True
    )

    # Konversi waktu percakapan
    df_chat["timestamp"] = pd.to_datetime(
        df_chat["timestamp"],
        errors="coerce",
        utc=True
    )

    # Konversi numerik transaksi
    df_transaksi["total"] = pd.to_numeric(
        df_transaksi["total"],
        errors="coerce"
    )

    # Konversi numerik detail
    numeric_columns = [
        "quantity",
        "unit_price",
        "subtotal",
        "confidence"
    ]

    for column in numeric_columns:
        df_detail[column] = pd.to_numeric(
            df_detail[column],
            errors="coerce"
        )

    # Konversi harga menu
    df_menu["price"] = pd.to_numeric(
        df_menu["price"],
        errors="coerce"
    )

    return df_transaksi, df_detail, df_menu, df_chat


# ==================================================
# 4. DATA QUALITY CHECK
# ==================================================

def check_data_quality(
    df_transaksi,
    df_detail,
    df_menu,
    df_chat
):

    results = {}

    datasets = {
        "Transaksi": df_transaksi,
        "Detail Transaksi": df_detail,
        "Menu": df_menu,
        "Chat Logs": df_chat
    }

    for name, df in datasets.items():

        results[name] = {
            "jumlah_baris": len(df),
            "jumlah_kolom": len(df.columns),
            "missing_values": int(df.isnull().sum().sum()),
            "duplicate_rows": int(df.duplicated().sum())
        }

    return results


# ==================================================
# 5. DATA CLEANING
# ==================================================

def clean_data(
    df_transaksi,
    df_detail,
    df_menu,
    df_chat
):

    # Menghapus duplikasi berdasarkan ID transaksi
    df_transaksi = df_transaksi.drop_duplicates(
        subset=["order_id"]
    ).copy()

    # Menghapus duplikasi detail item
    df_detail = df_detail.drop_duplicates(
        subset=["order_id", "item_number"]
    ).copy()

    # Memastikan transaksi memiliki status terkonfirmasi
    df_transaksi = df_transaksi[
        df_transaksi["status"] == "terkonfirmasi"
    ].copy()

    return df_transaksi, df_detail, df_menu, df_chat


# ==================================================
# 6. VALIDATION
# ==================================================

def validate_data(df_transaksi, df_detail):

    df_detail = df_detail.copy()

    # Menghitung ulang subtotal
    df_detail["calculated_subtotal"] = (
        df_detail["quantity"] * df_detail["unit_price"]
    )

    # Membandingkan subtotal
    df_detail["subtotal_valid"] = (
        df_detail["subtotal"] == df_detail["calculated_subtotal"]
    )

    # Menghitung total item per transaksi
    detail_totals = (
        df_detail.groupby("order_id")["subtotal"]
        .sum()
        .reset_index(name="detail_total")
    )

    # Membandingkan dengan total transaksi
    total_check = df_transaksi[
        ["order_id", "total"]
    ].merge(
        detail_totals,
        on="order_id",
        how="left"
    )

    total_check["total_valid"] = (
        total_check["total"] == total_check["detail_total"]
    )

    return df_detail, total_check


# ==================================================
# 7. MAIN PREPROCESSING PIPELINE
# ==================================================

def preprocess_data():

    # Load dataset
    df_transaksi, df_detail, df_menu, df_chat = load_data()

    # Convert data types
    df_transaksi, df_detail, df_menu, df_chat = (
        convert_data_types(
            df_transaksi,
            df_detail,
            df_menu,
            df_chat
        )
    )

    # Data quality check sebelum cleaning
    quality_before = check_data_quality(
        df_transaksi,
        df_detail,
        df_menu,
        df_chat
    )

    # Cleaning
    df_transaksi, df_detail, df_menu, df_chat = clean_data(
        df_transaksi,
        df_detail,
        df_menu,
        df_chat
    )

    # Validation
    df_detail, total_check = validate_data(
        df_transaksi,
        df_detail
    )

    return {
        "transaksi": df_transaksi,
        "detail": df_detail,
        "menu": df_menu,
        "chat": df_chat,
        "quality_before": quality_before,
        "total_check": total_check
    }
