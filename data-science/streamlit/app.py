
from pathlib import Path
import json
import textwrap

import pandas as pd
import streamlit as st
import plotly.express as px
import plotly.graph_objects as go


# =========================================================
# 1. PAGE CONFIG
# =========================================================

st.set_page_config(
    page_title="Performa Warung | Mie Ayam Surabaya",
    page_icon="🍜",
    layout="wide"
)

RED = "#B51222"
GOLD = "#D9AD43"


# =========================================================
# 2. THEME
# =========================================================

theme_base = st.get_option("theme.base") or "light"

if theme_base == "dark":
    BG = "#171717"
    CARD = "#222222"
    TEXT = "#F3F0EB"
    MUTED = "#AAA39B"
    BORDER = "#393939"
    GRID = "#383838"
    INPUT = "#292929"
    chart_template = "plotly_dark"
else:
    BG = "#F3F0EB"
    CARD = "#FFFFFF"
    TEXT = "#262320"
    MUTED = "#77716B"
    BORDER = "#E2DDD6"
    GRID = "#EEE9E3"
    INPUT = "#FFFFFF"
    chart_template = "plotly_white"


# =========================================================
# 3. CUSTOM CSS
# =========================================================

st.markdown(
    f"""
    <style>
    :root {{
        --bg: {BG};
        --card: {CARD};
        --text: {TEXT};
        --muted: {MUTED};
        --border: {BORDER};
        --grid: {GRID};
        --input: {INPUT};
    }}

    .stApp {{
        background: var(--bg);
        color: var(--text);
    }}

    .block-container {{
        max-width: 1500px;
        padding-top: 1.5rem;
        padding-bottom: 2rem;
    }}

    [data-testid="stSidebar"] {{
        background: var(--card);
        border-right: 1px solid var(--border);
    }}


    /* SIDEBAR WIDTH */
    [data-testid="stSidebar"] {{
        min-width: 220px !important;
        max-width: 220px !important;
        width: 220px !important;
    }}

    /* MAIN DASHBOARD WIDTH */
    [data-testid="stAppViewContainer"] > .main {{
        margin-left: 0 !important;
    }}

    .block-container {{
        max-width: 100% !important;
        padding-left: 2rem !important;
        padding-right: 2rem !important;
    }}


    h1, h2, h3, h4, p, label {{
        color: var(--text);
    }}

    .eyebrow {{
        color: #B51222;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 2px;
    }}

    .subtitle {{
        color: var(--muted);
        font-size: 14px;
    }}

    [data-testid="stMetric"] {{
        background: var(--card);
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 18px;
    }}

    [data-testid="stVerticalBlockBorderWrapper"] {{
        background: var(--card);
        border: 1px solid var(--border);
        border-radius: 18px;
        padding: 14px 18px;
    }}

    [data-testid="stMetricLabel"],
    [data-testid="stMetricValue"],
    [data-testid="stMetricDelta"] {{
        color: var(--text);
    }}

    [data-baseweb="radio"] label {{
        color: var(--text);
    }}

    [data-baseweb="select"] > div {{
        background: var(--input);
        color: var(--text);
        border-color: var(--border);
    }}

    [data-testid="stDataFrame"] {{
        border: 1px solid var(--border);
        border-radius: 10px;
    }}

    .revenue {{
        background: linear-gradient(
            125deg,
            #C91627,
            #8E0B18 60%,
            #33080C
        );
        color: white;
        border-radius: 20px;
        padding: 26px;
        min-height: 225px;
    }}

    .revenue .label {{
        color: #F7DDE0;
        font-size: 14px;
    }}

    .revenue .amount {{
        color: white;
        font-size: 36px;
        font-weight: 800;
        margin: 20px 0;
    }}

    .revenue .foot {{
        border-top: 1px solid #ffffff45;
        padding-top: 14px;
        display: flex;
        gap: 28px;
        color: #F7DDE0;
        font-size: 12px;
    }}

    .revenue b {{
        display: block;
        color: white;
        margin-top: 6px;
        font-size: 13px;
    }}

    .stProgress > div > div > div {{
        background-color: #B51222;
    }}

    #MainMenu, footer {{
        visibility: hidden;
    }}

        /* SIDEBAR BRAND */
    .sidebar-brand {{
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 0 20px 0;
    }}

    .sidebar-logo {{
        width: 48px;
        height: 48px;
        border-radius: 12px;
        background: #B51222;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 23px;
    }}

    </style>
    """,
    unsafe_allow_html=True
)


# =========================================================
# 4. DATA LOCATION
# =========================================================

DATA_DIR = Path(__file__).resolve().parent / "data"

TRANSACTION_PATH = DATA_DIR / "transaksi.csv"
DETAIL_PATH = DATA_DIR / "detail_transaksi.csv"
MENU_PATH = DATA_DIR / "menu.csv"
CHAT_PATH = DATA_DIR / "chat_logs.csv"


# =========================================================
# 5. DATA LOADING
# =========================================================

@st.cache_data
def load_data():

    transaksi = pd.read_csv(TRANSACTION_PATH)
    detail = pd.read_csv(DETAIL_PATH)
    menu = pd.read_csv(MENU_PATH)

    # -----------------------------------------------------
    # Normalisasi nama kolom transaksi
    # -----------------------------------------------------

    transaksi.columns = (
        transaksi.columns.str.strip().str.lower()
    )

    detail.columns = (
        detail.columns.str.strip().str.lower()
    )

    menu.columns = (
        menu.columns.str.strip().str.lower()
    )

    # -----------------------------------------------------
    # Penyesuaian nama kolom transaksi
    # -----------------------------------------------------

    transaction_aliases = {
        "id": "order_id",
        "orderid": "order_id",
        "createdat": "created_at",
        "created_at": "created_at",
        "order_number": "order_number",
        "total": "total",
        "status": "status",
        "source": "source"
    }

    transaksi = transaksi.rename(
        columns={
            key: value
            for key, value in transaction_aliases.items()
            if key in transaksi.columns
        }
    )

    # -----------------------------------------------------
    # Penyesuaian nama kolom detail
    # -----------------------------------------------------

    detail_aliases = {
        "orderid": "order_id",
        "menuitemid": "menu_item_id",
        "menuitemname": "menu_name",
        "name": "menu_name",
        "qty": "quantity",
        "price": "unit_price",
        "createdat": "created_at"
    }

    detail = detail.rename(
        columns={
            key: value
            for key, value in detail_aliases.items()
            if key in detail.columns
        }
    )

    # -----------------------------------------------------
    # Validasi kolom wajib
    # -----------------------------------------------------

    required_transaction = [
        "order_id",
        "created_at",
        "total"
    ]

    required_detail = [
        "order_id",
        "quantity"
    ]

    for column in required_transaction:
        if column not in transaksi.columns:
            raise ValueError(
                f"Kolom transaksi '{column}' tidak ditemukan."
            )

    for column in required_detail:
        if column not in detail.columns:
            raise ValueError(
                f"Kolom detail '{column}' tidak ditemukan."
            )

    # -----------------------------------------------------
    # Konversi tipe data
    # -----------------------------------------------------

    transaksi["created_at"] = pd.to_datetime(
        transaksi["created_at"],
        errors="coerce",
        utc=True
    ).dt.tz_convert("Asia/Jakarta")

    detail["quantity"] = pd.to_numeric(
        detail["quantity"],
        errors="coerce"
    ).fillna(0)

    transaksi["total"] = pd.to_numeric(
        transaksi["total"],
        errors="coerce"
    ).fillna(0)

    if "unit_price" in detail.columns:
        detail["unit_price"] = pd.to_numeric(
            detail["unit_price"],
            errors="coerce"
        ).fillna(0)

    if "subtotal" in detail.columns:
        detail["subtotal"] = pd.to_numeric(
            detail["subtotal"],
            errors="coerce"
        ).fillna(0)

    # -----------------------------------------------------
    # Menggunakan transaksi terkonfirmasi
    # -----------------------------------------------------

    if "status" in transaksi.columns:
        transaksi = transaksi[
            transaksi["status"].astype(str).str.lower()
            == "terkonfirmasi"
        ].copy()

    transaksi = transaksi.dropna(
        subset=["created_at"]
    )

    transaksi = transaksi.drop_duplicates(
        subset=["order_id"]
    )

    # -----------------------------------------------------
    # Mengambil nama menu dari tabel menu jika diperlukan
    # -----------------------------------------------------

    if "menu_name" not in detail.columns:
        if (
            "menu_item_id" in detail.columns
            and "id" in menu.columns
            and "name" in menu.columns
        ):
            menu_lookup = menu[["id", "name"]].rename(
                columns={
                    "id": "menu_item_id",
                    "name": "menu_name"
                }
            )

            detail = detail.merge(
                menu_lookup,
                on="menu_item_id",
                how="left"
            )

    # -----------------------------------------------------
    # Melengkapi waktu detail dari tabel transaksi
    # -----------------------------------------------------

    if "created_at" not in detail.columns:
        time_lookup = transaksi[
            ["order_id", "created_at"]
        ]

        detail = detail.merge(
            time_lookup,
            on="order_id",
            how="left"
        )

    else:
        detail["created_at"] = pd.to_datetime(
            detail["created_at"],
            errors="coerce",
            utc=True
        ).dt.tz_convert("Asia/Jakarta")

    # Hanya detail dari transaksi yang valid
    valid_ids = transaksi["order_id"].unique()

    detail = detail[
        detail["order_id"].isin(valid_ids)
    ].copy()

    # -----------------------------------------------------
    # Membuat kolom tanggal dan jam
    # -----------------------------------------------------

    transaksi["tanggal"] = (
        transaksi["created_at"].dt.date
    )

    transaksi["jam"] = (
        transaksi["created_at"].dt.hour
    )

    detail["tanggal"] = (
        detail["created_at"].dt.date
    )

    detail["jam"] = (
        detail["created_at"].dt.hour
    )

    return transaksi, detail, menu


# =========================================================
# 6. FORMAT RUPIAH
# =========================================================

def rp(value):
    return "Rp " + f"{int(value):,.0f}".replace(",", ".")


# =========================================================
# 7. LOAD DATA WITH ERROR HANDLING
# =========================================================

try:
    transaksi, detail, menu = load_data()

except FileNotFoundError as error:
    st.error(f"Dataset tidak ditemukan: {error}")

    st.info(
        "Pastikan file transaksi.csv, detail_transaksi.csv, "
        "dan menu.csv berada di folder data."
    )

    st.stop()

except Exception as error:
    st.error(f"Terjadi kesalahan saat memuat data: {error}")
    st.stop()


if transaksi.empty:
    st.warning("Data transaksi belum tersedia.")
    st.stop()



# =========================================================
# 8. SIDEBAR
# =========================================================

with st.sidebar:

    st.markdown("""
        <div class="sidebar-brand">
            <div class="sidebar-logo">🍜</div>
            <div class="sidebar-info">
                <div class="sidebar-brand-name">
                    Mie Ayam Surabaya
                </div>
                <div class="sidebar-brand-caption">
                    Panel Owner
                </div>
            </div>
        </div>

        <div class="sidebar-divider"></div>

        <div class="sidebar-menu-title">
            LAPORAN
        </div>

        <div class="sidebar-active-menu">
            <span class="sidebar-menu-icon">▥</span>
            <span>Laporan Penjualan</span>
        </div>
    """, unsafe_allow_html=True)



# =========================================================
# 9. HEADER
# =========================================================

st.markdown(
    '<div class="eyebrow">▤ &nbsp; LAPORAN PENJUALAN</div>',
    unsafe_allow_html=True
)

st.title("Performa warung")

st.markdown(
    '<div class="subtitle">'
    'Ringkasan transaksi, menu terlaris, dan waktu pemesanan '
    'untuk membantu keputusan operasional.'
    '</div>',
    unsafe_allow_html=True
)


# =========================================================
# 10. FILTER PERIODE
# =========================================================

with st.container(border=True):

    a, b = st.columns([2, 1])

    a.markdown("**Rentang laporan**")
    a.caption("Pilih periode data yang ingin ditampilkan")

    period = b.radio(
        "Periode",
        [7, 14, 30],
        index=2,
        horizontal=True,
        format_func=lambda x: f"{x} hari",
        label_visibility="collapsed"
    )

    end = pd.Timestamp(
        transaksi["tanggal"].max()
    )

    start = end - pd.Timedelta(
        days=period - 1
    )

    df = transaksi[
        (transaksi["tanggal"] >= start.date())
        & (transaksi["tanggal"] <= end.date())
    ].copy()

    selected_ids = df["order_id"].unique()

    df_detail = detail[
        detail["order_id"].isin(selected_ids)
    ].copy()


if df.empty:
    st.warning(
        "Tidak ada transaksi pada rentang periode yang dipilih."
    )
    st.stop()


# =========================================================
# 11. DAILY SUMMARY
# =========================================================

daily = (
    df.groupby("tanggal", as_index=False)
    .agg(
        transaksi=("order_id", "nunique"),
        omzet=("total", "sum")
    )
)

daily_portions = (
    df_detail.groupby("tanggal")["quantity"]
    .sum()
    .rename("porsi")
)

daily = daily.merge(
    daily_portions,
    on="tanggal",
    how="left"
).fillna({"porsi": 0})

daily["tanggal"] = pd.to_datetime(daily["tanggal"])

daily = daily.sort_values("tanggal")


# =========================================================
# 12. KPI CALCULATIONS
# =========================================================

orders = df["order_id"].nunique()

portions = int(df_detail["quantity"].sum())

revenue = df["total"].sum()

avg = revenue / orders if orders else 0

active_days = daily["tanggal"].nunique()

peak_day = (
    daily.loc[
        daily["transaksi"].idxmax(),
        "tanggal"
    ].strftime("%d %b")
    if not daily.empty else "-"
)

hour_mode = df["jam"].mode()

peak_hour = (
    f"{int(hour_mode.iloc[0]):02d}.00 WIB"
    if not hour_mode.empty else "-"
)


# =========================================================
# 13. REVENUE & METRIC CARDS
# =========================================================

left, right = st.columns([1.1, 2.3])


with left:

    revenue_html = f"""<div class="revenue">
<div class="label">Estimasi omzet</div>
<div class="label">{period} hari terakhir</div>
<div class="amount">{rp(revenue)}</div>
<div class="foot">
<div>
Hari terpadat
<b>{peak_day}</b>
</div>
<div>
Jam terpadat
<b>{peak_hour}</b>
</div>
</div>
</div>"""

    st.markdown(
        revenue_html.strip(),
        unsafe_allow_html=True
    )



with right:

    c1, c2, c3 = st.columns(3)

    c1.metric(
        "Total transaksi",
        f"{orders:,}",
        f"Tercatat selama {period} hari"
    )

    c2.metric(
        "Porsi terjual",
        f"{portions:,}",
        "Akumulasi seluruh menu"
    )

    c3.metric(
        "Menu tersedia",
        f"{len(menu):,}",
        "Menu dalam katalog"
    )

    with st.container(border=True):

        st.metric(
            "Rata-rata nilai transaksi",
            rp(avg),
            "Berdasarkan transaksi tercatat"
        )


# =========================================================
# 14. SALES TREND & BEST SELLING MENU
# =========================================================

c1, c2 = st.columns([2.1, 1.1])

with c1, st.container(border=True):

    st.subheader("Tren pesanan")
    st.caption("Jumlah transaksi yang tercatat per hari")

    all_dates = pd.date_range(
        start=start,
        end=end,
        freq="D"
    )

    trend = (
        daily.set_index("tanggal")["transaksi"]
        .reindex(all_dates, fill_value=0)
        .rename_axis("tanggal")
        .reset_index()
    )

    fig = px.line(
        trend,
        x="tanggal",
        y="transaksi"
    )

    fig.update_traces(
        line=dict(color=RED, width=3, shape="spline"),
        fill="tozeroy",
        fillcolor="rgba(181,18,34,.10)"
    )

    fig.update_layout(
        template=chart_template,
        height=320,
        margin=dict(l=8, r=8, t=8, b=8),
        paper_bgcolor=CARD,
        plot_bgcolor=CARD,
        font=dict(color=TEXT),
        xaxis_title=None,
        yaxis_title=None,
        showlegend=False
    )

    fig.update_xaxes(
        showgrid=False,
        tickformat="%d %b"
    )

    fig.update_yaxes(
        gridcolor=GRID,
        rangemode="tozero"
    )

    st.plotly_chart(
        fig,
        use_container_width=True
    )


with c2, st.container(border=True):

    st.subheader("Menu terlaris")
    st.caption("Porsi terjual pada periode ini")

    if "menu_name" in df_detail.columns:

        menus = (
            df_detail.groupby("menu_name", as_index=False)
            .agg(Porsi=("quantity", "sum"))
            .sort_values("Porsi", ascending=False)
            .head(5)
        )

        if not menus.empty:

            max_portions = menus["Porsi"].max()

            for rank, (_, row) in enumerate(
                menus.iterrows(),
                start=1
            ):

                st.markdown(
                    f"**{rank}. {row['menu_name']}**"
                    f" <span style='float:right'>"
                    f"**{int(row['Porsi'])} porsi**</span>",
                    unsafe_allow_html=True
                )

                st.progress(
                    float(row["Porsi"] / max_portions),
                    text=""
                )

                st.write("")

        else:
            st.info("Belum ada data menu.")

    else:
        st.info("Kolom nama menu tidak ditemukan.")


# =========================================================
# 15. ORDERING HOURS & DAILY SUMMARY
# =========================================================


with c1, st.container(border=True):

    st.subheader("Jam pemesanan")
    st.caption(
        "Kepadatan transaksi berdasarkan jam pemesanan"
    )

    # Menghitung jumlah transaksi per jam
    hourly = (
        df.groupby("jam", as_index=False)
        .agg(transaksi=("order_id", "nunique"))
    )

    # Menampilkan rentang jam operasional 09.00–23.00
    hourly = (
        hourly.set_index("jam")
        .reindex(range(9, 24), fill_value=0)
        .rename_axis("jam")
        .reset_index()
    )

    # Menentukan jam paling ramai
    peak = hourly["transaksi"].max()

    # Warna batang: merah untuk jam tersibuk
    bar_colors = [
        RED if value == peak and value > 0 else GOLD
        for value in hourly["transaksi"]
    ]

    fig2 = go.Figure()

    fig2.add_trace(
        go.Bar(
            x=hourly["jam"],
            y=hourly["transaksi"],
            marker=dict(
                color=bar_colors,
                line=dict(width=0),
                cornerradius=5
            ),
            text=[
                str(value) if value > 0 else ""
                for value in hourly["transaksi"]
            ],
            textposition="outside",
            textfont=dict(
                size=11,
                color=TEXT
            ),
            hovertemplate=(
                "Jam %{x:02d}.00 WIB"
                "<br>%{y} transaksi"
                "<extra></extra>"
            )
        )
    )

    fig2.update_layout(
        template=chart_template,
        height=270,
        margin=dict(
            l=10,
            r=10,
            t=25,
            b=35
        ),
        paper_bgcolor=CARD,
        plot_bgcolor=CARD,
        font=dict(
            family="Arial",
            size=11,
            color=TEXT
        ),
        xaxis=dict(
            title=None,
            tickmode="linear",
            tick0=9,
            dtick=1,
            tickformat="02d",
            tickangle=0,
            showgrid=False,
            zeroline=False
        ),
        yaxis=dict(
            title=None,
            rangemode="tozero",
            dtick=5,
            gridcolor=GRID,
            zeroline=False
        ),
        showlegend=False,
        bargap=0.38
    )

    st.plotly_chart(
        fig2,
        use_container_width=True,
        config={"displayModeBar": False}
    )


with c2, st.container(border=True):

    st.subheader("Ringkasan harian")
    st.caption(
        f"{len(daily)} hari dengan transaksi · "
        f"{period} hari terakhir"
    )

    table = daily.sort_values(
        "tanggal",
        ascending=False
    ).copy()

    table["Tanggal"] = table["tanggal"].dt.strftime("%d %b")

    table["Pesanan"] = table["transaksi"].astype(int)

    table["Porsi"] = table["porsi"].astype(int)

    table["Omzet"] = table["omzet"].apply(rp)

    st.dataframe(
        table[["Tanggal", "Pesanan", "Porsi", "Omzet"]],
        hide_index=True,
        use_container_width=True,
        height=390
    )



# =========================================================
# 17. FOOTER
# =========================================================

st.divider()

st.caption(
    "Mie Ayam Surabaya | Sales Analytics Dashboard "
    "| Data simulasi untuk demonstrasi Capstone A26-CS298."
)
