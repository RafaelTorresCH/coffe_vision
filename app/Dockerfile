# App: API de análisis (NCNN, sin PyTorch) + la web React compilada.
# Se construye en el PC para linux/arm64; la etapa "web" corre en la arquitectura del PC
# (sin emulación) porque su salida son archivos estáticos.

FROM --platform=$BUILDPLATFORM node:24-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund || (rm -rf node_modules && npm install --no-audit --no-fund)
COPY web/ ./
RUN npm run build

FROM python:3.13-slim-trixie
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv
COPY app/requirements.txt app/requirements.txt
RUN pip install --only-binary=:all: -r app/requirements.txt
COPY app/coffeevision app/coffeevision
COPY app/model/model.json app/model/model.ncnn.param app/model/model.ncnn.bin app/model/
COPY app/model/training app/model/training
COPY --from=web /web/dist web/dist
WORKDIR /srv/app
ENV MODEL_DIR=/srv/app/model WEB_DIR=/srv/web/dist INFER_THREADS=2
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import json,urllib.request as u; s=json.load(u.urlopen('http://127.0.0.1:8000/api/status', timeout=4)); raise SystemExit(0 if s['model_ready'] else 1)"
CMD ["python", "-m", "uvicorn", "coffeevision.server:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
