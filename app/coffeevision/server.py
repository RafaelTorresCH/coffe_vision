"""API + web estática de CoffeeVision.

El video en vivo NO pasa por aquí: el navegador lo pide directo a ustreamer (MJPEG tal
cual sale de la cámara). Este proceso solo pide una foto cuando alguien oprime el
botón, la analiza con NCNN y sirve la página React compilada.
"""

from __future__ import annotations

import asyncio
import base64
import csv
import json
import os
import time
import urllib.request
from contextlib import asynccontextmanager
from pathlib import Path

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from .detector import Busy, Detector, decode_jpeg
from .portal import LocalPortal
from .stream import StreamHub
from .system import health

MODEL_DIR = Path(os.environ.get("MODEL_DIR", Path(__file__).resolve().parents[1] / "model"))
WEB_DIR = Path(os.environ.get("WEB_DIR", Path(__file__).resolve().parents[2] / "web" / "dist"))
CAMERA_URL = os.environ.get("CAMERA_URL", "http://127.0.0.1:8080").rstrip("/")
STREAM_PORT = int(os.environ.get("STREAM_PORT", "8080"))
STREAM_FPS = float(os.environ.get("STREAM_FPS", "6"))
THREADS = int(os.environ.get("INFER_THREADS", "2"))
DEFAULT_CONF = float(os.environ.get("CONF", "0.25"))
DEFAULT_IOU = float(os.environ.get("IOU", "0.7"))
HTTPS_PORT = int(os.environ.get("HTTPS_PORT", "8443"))
# HTTPS solo existe si hay certificado (lo crea entrypoint.sh). La web lo usa para ofrecer
# la versión segura, la única donde el navegador presta la cámara del dispositivo.
TLS_CERT = Path(os.environ.get("TLS_CERT", "/srv/certs/cert.pem"))
MAX_UPLOAD = 15 * 1024 * 1024
MAX_QUEUE = int(os.environ.get("MAX_QUEUE", "15"))  # fotos esperando turno, para no llenar la RAM
MAX_PIXELS = 40_000_000
TRAINING_DIR = MODEL_DIR / "training"
PLOTS = (
    "results.png",
    "BoxPR_curve.png",
    "BoxF1_curve.png",
    "BoxP_curve.png",
    "BoxR_curve.png",
    "confusion_matrix_normalized.png",
    "confusion_matrix.png",
)

state: dict = {"detector": None, "started": time.time(), "analyses": 0}
hub = StreamHub(CAMERA_URL, STREAM_FPS)
turn = asyncio.Lock()  # por orden de llegada
waiting = 0


@asynccontextmanager
async def lifespan(app):
    # Carga + calentamiento al arrancar: la primera inferencia del público ya es rápida.
    state["detector"] = await run_in_threadpool(Detector, MODEL_DIR, "ncnn", THREADS)
    yield


def _detector() -> Detector:
    det = state["detector"]
    if det is None:
        raise RuntimeError("modelo cargando")
    return det


def _float_param(request: Request, name: str, default: float, lo: float, hi: float) -> float:
    try:
        v = float(request.query_params.get(name, default))
    except ValueError:
        v = default
    return min(hi, max(lo, v))


def _fetch_snapshot() -> bytes:
    with urllib.request.urlopen(f"{CAMERA_URL}/snapshot", timeout=4) as r:
        return r.read()


def _run_analysis(data: bytes, square_crop: bool, conf: float, iou: float) -> dict:
    t0 = time.perf_counter()
    img, crop = decode_jpeg(data, square_crop=square_crop)
    if img.width * img.height > MAX_PIXELS:
        raise ValueError("Imagen demasiado grande")
    t1 = time.perf_counter()
    result = _detector().analyze(img, conf=conf, iou=iou)
    result["timing_ms"]["decode"] = round((t1 - t0) * 1000, 1)
    result["crop"] = None if crop is None else dict(zip(("x", "y", "size", "_"), crop))
    if result["crop"]:
        result["crop"].pop("_")
    return result


async def _analyze_in_turn(request: Request, data: bytes, crop: bool, conf: float, iou: float) -> dict:
    """Analiza por orden de llegada: la Pi solo puede con una foto a la vez.

    Así varios celulares pueden analizar al tiempo: cada uno espera su turno (~1,2 s por
    foto) en vez de recibir un error.
    """
    global waiting
    if waiting >= MAX_QUEUE:
        raise Busy("Hay muchas fotos en espera. Intenta de nuevo en unos segundos.")
    t = time.perf_counter()
    waiting += 1
    try:
        await turn.acquire()
    finally:
        waiting -= 1
    try:
        if await request.is_disconnected():  # se fue mientras esperaba: no se gasta CPU en su foto
            raise Busy("El celular se desconectó")
        queue_ms = (time.perf_counter() - t) * 1000
        # shield: si el navegador cancela a mitad, el turno no se suelta hasta que termine la red.
        job = asyncio.ensure_future(run_in_threadpool(_run_analysis, data, crop, conf, iou))
        try:
            result = await asyncio.shield(job)
        except asyncio.CancelledError:
            await asyncio.wait([job])
            raise
    finally:
        turn.release()
    result["timing_ms"]["queue"] = round(queue_ms, 1)
    return result


def _error(msg: str, status: int) -> JSONResponse:
    return JSONResponse({"error": msg}, status_code=status)


async def analyze_capture(request: Request) -> Response:
    conf = _float_param(request, "conf", DEFAULT_CONF, 0.01, 0.99)
    iou = _float_param(request, "iou", DEFAULT_IOU, 0.1, 0.95)
    crop = request.query_params.get("crop", "1") != "0"
    t = time.perf_counter()
    try:
        data = await run_in_threadpool(_fetch_snapshot)
    except Exception as exc:  # cámara caída o desconectada
        return _error(f"No se pudo tomar la foto de la cámara: {exc}", 503)
    fetch_ms = (time.perf_counter() - t) * 1000
    try:
        result = await _analyze_in_turn(request, data, crop, conf, iou)
    except Busy as exc:
        return _error(str(exc), 409)
    result["timing_ms"]["capture"] = round(fetch_ms, 1)
    result["timing_ms"]["total"] = round((time.perf_counter() - t) * 1000, 1)
    result["source"] = "camera"
    result["conf"], result["iou"] = conf, iou
    # Se devuelve el JPEG tal cual salió de la cámara (sin recomprimir en la Pi);
    # el navegador recorta y dibuja las cajas.
    result["image"] = "data:image/jpeg;base64," + base64.b64encode(data).decode("ascii")
    state["analyses"] += 1
    return JSONResponse(result)


async def analyze_upload(request: Request) -> Response:
    conf = _float_param(request, "conf", DEFAULT_CONF, 0.01, 0.99)
    iou = _float_param(request, "iou", DEFAULT_IOU, 0.1, 0.95)
    crop = request.query_params.get("crop", "0") == "1"
    if int(request.headers.get("content-length") or 0) > MAX_UPLOAD:
        return _error("Archivo demasiado grande (máx. 15 MB)", 413)
    data = await request.body()
    if not data or len(data) > MAX_UPLOAD:
        return _error("Archivo vacío o demasiado grande", 400)
    t = time.perf_counter()
    try:
        result = await _analyze_in_turn(request, data, crop, conf, iou)
    except Busy as exc:
        return _error(str(exc), 409)
    except Exception as exc:
        return _error(f"No se pudo leer la imagen: {exc}", 400)
    result["timing_ms"]["total"] = round((time.perf_counter() - t) * 1000, 1)
    result["source"] = "upload"
    result["conf"], result["iou"] = conf, iou
    state["analyses"] += 1
    return JSONResponse(result)


def _camera_state() -> dict:
    try:
        with urllib.request.urlopen(f"{CAMERA_URL}/state", timeout=2) as r:
            res = json.loads(r.read()).get("result", {})
        src = res.get("source", {})
        return {
            "online": bool(src.get("online")),
            "width": src.get("resolution", {}).get("width"),
            "height": src.get("resolution", {}).get("height"),
            "captured_fps": src.get("captured_fps"),
            "clients": res.get("stream", {}).get("clients"),
        }
    except Exception as exc:
        return {"online": False, "error": str(exc)}


async def status(request: Request) -> Response:
    det = state["detector"]
    return JSONResponse(
        {
            "model_ready": det is not None,
            "busy": bool(det and det.busy),
            "waiting": waiting,
            "backend": det and f"{det.backend} · {det.threads} hilos",
            "warmup_ms": det and round(det.warmup_ms),
            "uptime_s": round(time.time() - state["started"]),
            "analyses": state["analyses"],
            "camera": await run_in_threadpool(_camera_state),
            "stream_port": STREAM_PORT,
            "stream_path": "/api/stream",
            "stream_viewers": hub.viewers,
            "https_port": HTTPS_PORT if TLS_CERT.is_file() else None,
            "system": health(),
        }
    )


async def stream(request: Request) -> Response:
    """Video en vivo por el mismo origen; `c` identifica la pestaña para no duplicar su video."""
    return await hub.response(request.query_params.get("c"))


def _training_rows() -> list[dict]:
    path = TRAINING_DIR / "results.csv"
    if not path.is_file():
        return []
    rows = []
    with path.open(newline="", encoding="utf-8") as fh:
        for raw in csv.DictReader(fh, skipinitialspace=True):
            row = {}
            for k, v in raw.items():
                key = k.strip()
                try:
                    row[key] = float(v)
                except (TypeError, ValueError):
                    row[key] = v
            rows.append(row)
    return rows


def _training_args() -> dict:
    keep = {"model", "epochs", "patience", "batch", "imgsz", "optimizer", "lr0", "seed", "mosaic", "close_mosaic", "amp"}
    args = {}
    path = TRAINING_DIR / "args.yaml"
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            k, _, v = line.partition(":")
            if k.strip() in keep:
                args[k.strip()] = v.strip().strip('"')
    return args


async def model_info(request: Request) -> Response:
    manifest = json.loads((MODEL_DIR / "model.json").read_text(encoding="utf-8"))
    rows = _training_rows()
    best = max(rows, key=lambda r: r.get("metrics/mAP50-95(B)", 0), default=None)
    files = {
        "model.ncnn.bin": (MODEL_DIR / "model.ncnn.bin"),
        "model.ncnn.param": (MODEL_DIR / "model.ncnn.param"),
    }
    return JSONResponse(
        {
            **manifest,
            "artifact_bytes": sum(p.stat().st_size for p in files.values() if p.is_file()),
            "args": _training_args(),
            "best_epoch": best,
            "final_epoch": rows[-1] if rows else None,
            "history": rows,
            "plots": [p for p in PLOTS if (TRAINING_DIR / p).is_file()],
        }
    )


async def plot(request: Request) -> Response:
    name = request.path_params["name"]
    if name not in PLOTS or not (TRAINING_DIR / name).is_file():
        return _error("No existe", 404)
    return FileResponse(TRAINING_DIR / name, headers={"Cache-Control": "max-age=3600"})


async def spa_fallback(request: Request) -> Response:
    index = WEB_DIR / "index.html"
    if index.is_file():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return _error("Frontend no compilado (web/dist)", 404)


routes = [
    Route("/api/status", status),
    Route("/api/stream", stream),
    Route("/api/model", model_info),
    Route("/api/model/plots/{name}", plot),
    Route("/api/analyze/capture", analyze_capture, methods=["POST"]),
    Route("/api/analyze/upload", analyze_upload, methods=["POST"]),
]
if (WEB_DIR / "assets").is_dir():
    routes.append(Mount("/assets", StaticFiles(directory=WEB_DIR / "assets"), name="assets"))
routes.append(Route("/{path:path}", spa_fallback))

app = Starlette(routes=routes, lifespan=lifespan, middleware=[Middleware(LocalPortal)])
