# DevilGuard AI — DevilChain security/moderation API
# Serves ai/api.py (FastAPI) on :8547
# Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . ./

EXPOSE 8547
HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=5 \
  CMD curl -fsS http://127.0.0.1:8547/health || exit 1

CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8547", \
     "--workers", "1", "--timeout-keep-alive", "10"]
