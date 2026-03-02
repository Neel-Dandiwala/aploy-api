FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/training

COPY requirements-training.txt .
RUN pip install --no-cache-dir -r requirements-training.txt

COPY main.py .

ENTRYPOINT ["python3", "main.py"]
