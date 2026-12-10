"""Benchmark en la Pi con el mismo motor de la app (sin torch).

Uso: python scripts/bench.py MODEL_DIR IMAGEN [ncnn|onnx] [hilos] [corridas] [--crop]
Reporta import+carga, calentamiento, mediana/p90 de la ruta completa
(decodificar JPEG + recorte + letterbox + forward + NMS) y RSS pico.
"""

import resource
import sys
import time
from pathlib import Path

t_start = time.perf_counter()
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from coffeevision.detector import Detector, decode_jpeg  # noqa: E402

args = [a for a in sys.argv[1:] if not a.startswith("--")]
crop = "--crop" in sys.argv
model_dir, image = args[0], args[1]
backend = args[2] if len(args) > 2 else "ncnn"
threads = int(args[3]) if len(args) > 3 else 2
runs = int(args[4]) if len(args) > 4 else 8

det = Detector(model_dir, backend=backend, threads=threads)
t_ready = time.perf_counter() - t_start
data = Path(image).read_bytes()

times, result = [], None
for _ in range(runs):
    t = time.perf_counter()
    img, _ = decode_jpeg(data, square_crop=crop)
    result = det.analyze(img)
    times.append((time.perf_counter() - t) * 1000)
times.sort()
p90 = times[max(0, int(round(0.9 * len(times))) - 1)]
dets = [(d["class_name"], d["confidence"]) for d in result["detections"]]
print(
    f"{backend:4s} hilos={threads} crop={int(crop)} | listo en {t_ready:4.1f} s (calentamiento {det.warmup_ms:5.0f} ms) | "
    f"mediana {times[len(times) // 2]:5.0f} ms | p90 {p90:5.0f} ms | forward {result['timing_ms']['inference']:5.0f} ms | "
    f"RSS pico {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024:4.0f} MiB | {dets}",
    flush=True,
)
