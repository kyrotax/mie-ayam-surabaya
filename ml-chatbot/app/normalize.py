import re

# Kamus normalisasi singkatan chat & dialek Surabaya -> Bahasa Indonesia baku
SLANG_MAP: dict[str, str] = {
    # Produk & menu
    "mak": "mie ayam komplit",
    "ma": "mie ayam",
    "mi": "mie",
    "yam": "ayam",
    "esteh": "es teh",
    "esjeruk": "es jeruk",
    # Harga & ketersediaan
    "brp": "berapa",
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
    # Negasi, kata sambung & sapaan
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
    "yg": "yang",
    "utk": "untuk",
    "dg": "dengan",
    "dgn": "dengan",
    "krn": "karena",
    "soale": "karena",
    "sdh": "sudah",
    "udah": "sudah",
    "wes": "sudah",
    "wis": "sudah",
    "blm": "belum",
    "durung": "belum",
    "bgt": "banget",
    "pol": "banget",
    "min": "admin",
    "cak": "mas",
    "rek": "teman",
    "nuwun": "terima kasih",
    "suwun": "terima kasih",
    "makasih": "terima kasih",
    "mks": "terima kasih",
    "tks": "terima kasih",
    # Keluhan
    "adem": "dingin",
    "suwe": "lama",
    "suwi": "lama",
    "lemot": "lama",
    "telat": "terlambat",
    "keliru": "salah",
    "komplain": "keluhan",
    "protes": "keluhan",
}


def normalize_text(text: str) -> str:
    """Normalize chat text and translate Surabaya slang/abbreviations."""
    if not text:
        return ""

    cleaned = text.lower().strip()
    # Ringkas huruf berulang berlebihan (contoh: "bukaaak" -> "bukak", "lamaaa" -> "lama")
    cleaned = re.sub(r"(.)\1{2,}", r"\1", cleaned)
    # Ganti karakter non-alfanumerik dengan spasi
    cleaned = re.sub(r"[^a-z0-9\s]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    if not cleaned:
        return ""

    tokens = [SLANG_MAP.get(token, token) for token in cleaned.split()]
    return " ".join(tokens)
