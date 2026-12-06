"""
Skrip Evaluasi Otomatis Rule-Based Recommendation Engine
Lokasi target di repo: data-science/evaluation/evaluate_recommendation.py
"""
import importlib.util
import json
from datetime import datetime
from pathlib import Path
import pandas as pd


def load_engine():
    candidates = [
        Path(__file__).resolve().parent / "recommendation_engine.py",
        Path(__file__).resolve().parent.parent / "analytics" / "recommendation_engine.py",
        Path("recommendation_engine.py"),
    ]
    engine_path = next((p for p in candidates if p.exists()), None)
    if engine_path is None:
        raise FileNotFoundError("recommendation_engine.py tidak ditemukan.")

    spec = importlib.util.spec_from_file_location("recommendation_engine", engine_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_evaluation():
    engine = load_engine()
    tanggal_14d = pd.date_range(start="2026-12-01", periods=14, freq="D")

    def make_df(aktual, forecast, pendapatan):
        return (
            pd.DataFrame({
                "tanggal": tanggal_14d,
                "total_porsi": aktual,
                "total_pendapatan": pendapatan,
            }),
            pd.DataFrame({
                "tanggal": tanggal_14d,
                "prediksi_porsi": forecast,
            }),
        )

    # Skenario uji
    p_high, f_high = make_df(
        [80] * 7 + [110, 115, 120, 125, 130, 135, 140],
        [80] * 7 + [85, 85, 90, 90, 95, 95, 100],
        [1_500_000] * 7 + [2_100_000, 2_200_000, 2_300_000, 2_400_000, 2_500_000, 2_600_000, 2_700_000],
    )
    p_low, f_low = make_df(
        [100] * 7 + [60, 55, 50, 65, 55, 50, 45],
        [100] * 7 + [100, 100, 95, 100, 95, 90, 100],
        [2_000_000] * 7 + [1_100_000, 1_050_000, 950_000, 1_200_000, 1_000_000, 900_000, 850_000],
    )
    p_stable, f_stable = make_df(
        [100] * 7 + [100, 105, 98, 102, 100, 103, 97],
        [100] * 7 + [100, 100, 100, 100, 100, 100, 100],
        [1_900_000] * 14,
    )

    df_detail_test = pd.DataFrame({
        "id_nota": ["N1", "N1", "N2", "N2", "N3", "N4"],
        "tanggal": [pd.Timestamp("2026-12-10")] * 6,
        "nama_menu": ["Mie Ayam Bakso", "Es Teh", "Mie Ayam Pangsit", "Es Teh", "Mie Ayam", "Mie Ayam Komplit"],
        "qty": [120, 150, 115, 140, 110, 45],
    })

    df_trx_test = pd.DataFrame({
        "id_nota": [f"T{i}" for i in range(10)],
        "tanggal": [pd.Timestamp("2026-12-11")] * 10,
        "jam_utc": [5] * 6 + [12] * 4,  # 5 UTC = 12.00 WIB (Lunch Peak)
    })

    df_chats_test = pd.DataFrame({
        "timestamp": pd.date_range("2026-12-08", periods=8, freq="12h", tz="UTC"),
        "store_status_at_time": ["tutup"] * 6 + ["buka"] * 2,
    })

    scenarios = [
        ("high_demand_scenario", p_high, f_high, "high_demand"),
        ("low_demand_scenario", p_low, f_low, "low_demand"),
        ("stable_demand_scenario", p_stable, f_stable, "stable_demand"),
    ]

    results = []
    for name, df_p, df_f, expected in scenarios:
        single = engine.generate_detailed_insights(df_p, df_f, hari=7)
        assert single["kategori"] == expected, f"Expected {expected}, got {single['kategori']}"

        multi = engine.generate_multiple_insights(
            df_penjualan=df_p,
            df_forecast=df_f,
            df_detail=df_detail_test,
            df_transaksi=df_trx_test,
            hari=7,
            max_insights=4,
            df_chats=df_chats_test,
        )
        formatted = engine.format_dashboard_response(multi, periode=7)
        # Validasi JSON serializable
        json.dumps(formatted)

        results.append({
            "scenario": name,
            "status": "PASS",
            "expected_primary_category": expected,
            "actual_primary_category": single["kategori"],
            "detected_categories": [item["kategori"] for item in formatted["data"]],
            "sample_dashboard_response": formatted,
        })

    # Uji empty data
    empty_res = engine.generate_detailed_insights(pd.DataFrame(), pd.DataFrame(), hari=7)
    assert empty_res["kategori"] == "data_tidak_tersedia"
    results.append({
        "scenario": "empty_data_scenario",
        "status": "PASS",
        "expected_primary_category": "data_tidak_tersedia",
        "actual_primary_category": empty_res["kategori"],
        "detected_categories": [empty_res["kategori"]],
        "sample_dashboard_response": None,
    })

    report = {
        "evaluated_at": datetime.now().isoformat(),
        "total_scenarios": len(results),
        "passed": sum(1 for r in results if r["status"] == "PASS"),
        "results": results,
    }

    report_dir = Path(__file__).resolve().parent / "reports"
    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / "recommendation_eval_report.json"
    report_path.write_text(json.dumps(report, indent=4, ensure_ascii=False), encoding="utf-8")
    print(f"Evaluasi selesai ({report['passed']}/{report['total_scenarios']} PASS). Laporan: {report_path}")


if __name__ == "__main__":
    run_evaluation()
