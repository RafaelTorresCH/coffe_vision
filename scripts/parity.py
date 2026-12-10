"""Compara las cajas del .pt original (Ultralytics/torch) con el motor NCNN de la app.

Uso (con un entorno que tenga ultralytics+torch):
  python scripts/parity.py ruta/best.pt app/model IMAGEN [conf]
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from coffeevision.detector import Detector, decode_jpeg  # noqa: E402

pt, model_dir, image = sys.argv[1:4]
conf = float(sys.argv[4]) if len(sys.argv) > 4 else 0.05

import torch  # noqa: E402
from ultralytics import YOLO  # noqa: E402

torch.set_num_threads(2)
img, _ = decode_jpeg(Path(image).read_bytes(), square_crop=True)
ref = YOLO(pt, task="detect").predict(img, imgsz=640, conf=conf, iou=0.7, verbose=False)[0]
ref_boxes = ref.boxes.xyxy.numpy()
ref_conf = ref.boxes.conf.numpy()
ref_cls = ref.boxes.cls.numpy().astype(int)

out = Detector(model_dir, threads=2).analyze(img, conf=conf, iou=0.7)["detections"]


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


print(f"torch: {len(ref_boxes)} cajas | ncnn: {len(out)} cajas (conf >= {conf})")
worst_iou, worst_dconf, unmatched = 1.0, 0.0, 0
for d in out:
    cands = [(iou(d["box"], rb), i) for i, rb in enumerate(ref_boxes) if ref_cls[i] == d["class_id"]]
    if not cands:
        unmatched += 1
        continue
    best, i = max(cands)
    worst_iou = min(worst_iou, best)
    worst_dconf = max(worst_dconf, abs(d["confidence"] - float(ref_conf[i])))
print(f"peor IoU emparejado {worst_iou:.4f} | mayor diferencia de confianza {worst_dconf:.4f} | sin pareja {unmatched}")
print("PARIDAD OK" if len(out) == len(ref_boxes) and unmatched == 0 and worst_iou > 0.98 and worst_dconf < 0.02 else "REVISAR")
