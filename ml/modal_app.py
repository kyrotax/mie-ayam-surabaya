"""Konfigurasi deployment serverless Modal untuk Mie Ayam Surabaya ML Service."""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

import modal

_HERE = Path(__file__).resolve().parent
_APP_DIR = _HERE / "app"
_REQUIREMENTS_FILE = _HERE / "requirements.txt"
_EXCLUDED_PACKAGES = {"torch", "torchvision", "pytest"}


def _load_non_torch_requirements(requirements_path: Path = _REQUIREMENTS_FILE) -> list[str]:
    """Membaca dependensi dari requirements.txt tanpa torch, torchvision, dan pytest."""
    if not requirements_path.exists():
        return []

    packages: list[str] = []
    for raw_line in requirements_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        package_name = re.split(r"[<>=!~;\[\s]", line, maxsplit=1)[0].strip().lower()
        if package_name in _EXCLUDED_PACKAGES:
            continue
        packages.append(line)
    return packages


def _concurrent_decorator(max_inputs: int):
    """Mengembalikan decorator modal.concurrent bila tersedia di Modal SDK."""
    concurrent_fn = getattr(modal, "concurrent", None)
    if callable(concurrent_fn):
        return concurrent_fn(max_inputs=max_inputs)
    return lambda fn: fn


app = modal.App("mie-ayam-surabaya-ml")
volume = modal.Volume.from_name("mie-ayam-ml-data", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libglib2.0-0", "libgl1", "libgomp1")
    .pip_install(
        "torch>=2.2.0",
        "torchvision>=0.17.0",
        index_url="https://download.pytorch.org/whl/cpu",
    )
)

_other_requirements = _load_non_torch_requirements()
if _other_requirements:
    image = image.pip_install(*_other_requirements)

image = image.env(
    {
        "PYTHONUNBUFFERED": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "FEEDBACK_STAGING_DIR": "/data/feedback_staging",
        "RAG_INDEX_DIR": "/data/rag_index",
    }
).workdir("/app")

if _APP_DIR.exists():
    image = image.add_local_dir(
        _APP_DIR,
        remote_path="/app/app",
        ignore=["__pycache__", "*.pyc", "*.pyo", "ocr/backups"],
    )


@app.function(
    image=image,
    cpu=0.5,
    memory=1024,
    scaledown_window=60,
    volumes={"/data": volume},
    secrets=[
        modal.Secret.from_name(
            os.environ.get("MODAL_SECRET_NAME", "mie-ayam-ml-secrets")
        )
    ],
)
@_concurrent_decorator(max_inputs=10)
@modal.asgi_app()
def fastapi_app():
    """Menyiapkan environment container dan mengekspos aplikasi ASGI FastAPI."""
    if "/app" not in sys.path:
        sys.path.insert(0, "/app")

    staging_dir = Path(os.environ.get("FEEDBACK_STAGING_DIR", "/data/feedback_staging"))
    staging_dir.mkdir(parents=True, exist_ok=True)

    from app.main import app as fastapi_application

    return fastapi_application
