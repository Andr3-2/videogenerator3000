FROM nvidia/cuda:12.8.1-cudnn-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# build-essential + python3.11-dev: some audio libraries (diffq) compile a small C extension on install.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3.11 python3.11-dev python3.11-venv python3-pip build-essential ffmpeg git libsndfile1 \
    && rm -rf /var/lib/apt/lists/* \
    && ln -sf /usr/bin/python3.11 /usr/local/bin/python

WORKDIR /app
# Install the PyTorch versions WhisperX needs first, from the CUDA 12.8 index, so pip never swaps them out.
RUN python -m pip install --upgrade pip \
    && python -m pip install torch==2.8.0 torchaudio==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cu128
COPY requirements.txt .
RUN python -m pip install -r requirements.txt \
    # faster-whisper pulls in CPU-only onnxruntime, which hides the GPU build: keep only onnxruntime-gpu.
    && python -m pip uninstall -y onnxruntime \
    && python -m pip install --force-reinstall --no-deps "onnxruntime-gpu>=1.17"

COPY *.py ./
CMD ["python", "main.py"]
