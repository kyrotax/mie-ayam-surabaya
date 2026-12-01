"""Normalisasi teks chat pelanggan dan kamus dialek Suroboyoan / singkatan lokal."""

import re

# Pola frasa multi-kata yang dinormalisasi sebelum pemetaan token tunggal.
PHRASE_MAP: dict[str, str] = {
    r"\bmie biasa\b": "mie ayam",
    r"\bes teh manis\b": "es teh",
    r"\bteh anget\b": "teh hangat",
    r"\bteh panas\b": "teh hangat",
    r"\bdi mana\b": "dimana",
}

# Kamus normalisasi singkatan chat & dialek Surabaya/Sidoarjo -> Bahasa Indonesia baku.
SLANG_MAP: dict[str, str] = {
    # Produk & menu
    "ma": "mie ayam",
    "mp": "mie ayam pangsit",
    "map": "mie ayam pangsit",
    "mb": "mie ayam bakso",
    "mab": "mie ayam bakso",
    "mk": "mie ayam komplit",
    "mak": "mie ayam komplit",
    "mi": "mie",
    "yam": "ayam",
    "esteh": "es teh",
    "esjeruk": "es jeruk",
    "esteler": "es teler",
    "airmineral": "air mineral",
    "mineral": "air mineral",
    "aqua": "air mineral",
    # Harga & ketersediaan
    "brp": "berapa",
    "brpan": "berapa",
    "piro": "berapa",
    "rego": "harga",
    "regane": "harga",
    "hrg": "harga",
    "ready": "tersedia",
    "redy": "tersedia",
    "redi": "tersedia",
    "onok": "ada",
    "ono": "ada",
    "eneng": "ada",
    # Operasional, waktu & lokasi
    "bukak": "buka",
    "prei": "libur",
    "kpn": "kapan",
    "dmn": "dimana",
    "ndi": "dimana",
    "nang": "di",
    "ning": "di",
    "lok": "lokasi",
    "almt": "alamat",
    "saiki": "sekarang",
    "skrg": "sekarang",
    "iki": "ini",
    "sesuk": "besok",
    "bsk": "besok",
    "msh": "masih",
    "sek": "masih",
    "sik": "masih",
    "lg": "lagi",
    "hr": "hari",
    "jm": "jam",
    "tgl": "tanggal",
    "kmrn": "kemarin",
    "td": "tadi",
    "dr": "dari",
    "sampe": "sampai",
    "engko": "nanti",
    "mengko": "nanti",
    # Negasi, kata sambung, kuantitas & sapaan
    "ga": "tidak",
    "gak": "tidak",
    "gk": "tidak",
    "nggak": "tidak",
    "ora": "tidak",
    "g": "tidak",
    "bs": "bisa",
    "iso": "bisa",
    "isok": "bisa",
    "pesen": "pesan",
    "order": "pesan",
    "ordr": "pesan",
    "jupuk": "ambil",
    "njupuk": "ambil",
    "siji": "satu",
    "loro": "dua",
    "telu": "tiga",
    "papat": "empat",
    "limo": "lima",
    "yg": "yang",
    "utk": "untuk",
    "bwt": "buat",
    "dg": "dengan",
    "dgn": "dengan",
    "krn": "karena",
    "soale": "karena",
    "sdh": "sudah",
    "udh": "sudah",
    "udah": "sudah",
    "wes": "sudah",
    "wis": "sudah",
    "blm": "belum",
    "belom": "belum",
    "durung": "belum",
    "bgt": "banget",
    "pol": "banget",
    "temen": "banget",
    "min": "admin",
    "cak": "mas",
    "rek": "teman",
    "kak": "kakak",
    "gmn": "bagaimana",
    "sy": "saya",
    "ak": "aku",
    "nuwun": "terima kasih",
    "suwun": "terima kasih",
    "makasih": "terima kasih",
    "terimakasih": "terima kasih",
    "mks": "terima kasih",
    "tks": "terima kasih",
    "tq": "terima kasih",
    "thx": "terima kasih",
    "klo": "kalau",
    "kalo": "kalau",
    "nek": "kalau",
    "pake": "pakai",
    "kaya": "seperti",
    "kayak": "seperti",
    "opo": "apa",
    "ta": "kah",
    "tok": "saja",
    "nyampe": "sampai",
    "tetep": "tetap",
    # Keluhan
    "adem": "dingin",
    "suwe": "lama",
    "suwi": "lama",
    "lemot": "lama",
    "telat": "terlambat",
    "keliru": "salah",
    "komplain": "keluhan",
    "protes": "keluhan",
    "ketuker": "tertukar",
    "ketukar": "tertukar",
}


def normalize_text(text: str) -> str:
    """Case folding, hapus URL/tanda baca, dan terjemahkan dialek Suroboyoan/slang."""
    if not isinstance(text, str) or not text:
        return ""

    cleaned = text.lower().strip()
    cleaned = re.sub(r"https?://\S+|www\.\S+", " ", cleaned)
    # Ringkas huruf berulang berlebihan (contoh: "bukaaak" -> "bukak", "lamaaa" -> "lama")
    cleaned = re.sub(r"([a-z])\1{2,}", r"\1", cleaned)
    cleaned = re.sub(r"[^a-z0-9\s]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    if not cleaned:
        return ""

    for pattern, replacement in PHRASE_MAP.items():
        cleaned = re.sub(pattern, replacement, cleaned)

    tokens = [SLANG_MAP.get(token, token) for token in cleaned.split()]
    return re.sub(r"\s+", " ", " ".join(tokens)).strip()


preprocess_text = normalize_text
