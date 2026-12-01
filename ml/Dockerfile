FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=7860

WORKDIR /app

# Dependensi sistem minimal untuk OpenCV headless, Pillow, dan runtime OpenMP
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libglib2.0-0 \
        libgl1 \
        libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install PyTorch & TorchVision CPU-only lebih dulu agar tidak mengunduh CUDA wheels (~2GB),
# lalu install sisa dependencies tanpa menimpa torch/torchvision CPU.
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
        "torch>=2.2.0" \
        "torchvision>=0.17.0" \
    && sed 's/\r$//' requirements.txt \
        | grep -vE '^(torch|torchvision)([<>=!~[:space:]]|$)' \
        > /tmp/requirements-no-torch.txt \
    && pip install --no-cache-dir -r /tmp/requirements-no-torch.txt \
    && rm -f /tmp/requirements-no-torch.txt

# Non-root user sesuai standar keamanan Hugging Face Spaces
RUN useradd -m -u 1000 appuser

COPY app/ ./app

# Direktori runtime writable untuk feedback_staging dan gemini_quota.db
RUN mkdir -p /app/data/feedback_staging \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
