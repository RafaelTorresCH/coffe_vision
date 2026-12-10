"""Motor de detección YOLO11n sin PyTorch: NCNN (por defecto) u ONNX Runtime.

Ruta completa por foto: JPEG -> RGB -> letterbox 640 -> forward -> NMS por clase
-> cajas en píxeles de la imagen original. Un solo análisis a la vez: si llega
otro mientras corre, se lanza ``Busy`` en vez de encolarlo.
"""

from __future__ import annotations

import io
import json
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

LETTERBOX_FILL = 114


class Busy(RuntimeError):
    """Ya hay un análisis en curso."""


@dataclass(frozen=True)
class Detection:
    class_id: int
    class_name: str
    confidence: float
    box: tuple[float, float, float, float]  # x1, y1, x2, y2 en píxeles de la imagen analizada

    def as_dict(self) -> dict:
        return {
            "class_id": self.class_id,
            "class_name": self.class_name,
            "confidence": round(self.confidence, 4),
            "box": [round(v, 1) for v in self.box],
        }


def _nms(boxes: np.ndarray, scores: np.ndarray, iou: float) -> list[int]:
    order = scores.argsort()[::-1]
    keep: list[int] = []
    areas = (boxes[:, 2] - boxes[:, 0]) * (boxes[:, 3] - boxes[:, 1])
    while order.size:
        i = int(order[0])
        keep.append(i)
        rest = order[1:]
        xx1 = np.maximum(boxes[i, 0], boxes[rest, 0])
        yy1 = np.maximum(boxes[i, 1], boxes[rest, 1])
        xx2 = np.minimum(boxes[i, 2], boxes[rest, 2])
        yy2 = np.minimum(boxes[i, 3], boxes[rest, 3])
        inter = np.clip(xx2 - xx1, 0, None) * np.clip(yy2 - yy1, 0, None)
        order = rest[inter / (areas[i] + areas[rest] - inter + 1e-9) <= iou]
    return keep


class Detector:
    """Carga el modelo una vez, hace una inferencia de calentamiento y queda residente."""

    def __init__(self, model_dir: str | Path, backend: str = "ncnn", threads: int = 2):
        self.model_dir = Path(model_dir)
        manifest = json.loads((self.model_dir / "model.json").read_text(encoding="utf-8"))
        self.names: dict[int, str] = {int(k): v for k, v in manifest["names"].items()}
        self.imgsz: int = int(manifest["imgsz"])
        self.backend = backend
        self.threads = threads
        self._lock = threading.Lock()
        t = time.perf_counter()
        if backend == "ncnn":
            import ncnn

            self._ncnn = ncnn
            self._net = ncnn.Net()
            self._net.opt.num_threads = threads
            self._net.opt.use_vulkan_compute = False
            self._net.load_param(str(self.model_dir / "model.ncnn.param"))
            self._net.load_model(str(self.model_dir / "model.ncnn.bin"))
        elif backend == "onnx":
            import onnxruntime as ort

            so = ort.SessionOptions()
            so.intra_op_num_threads = threads
            so.inter_op_num_threads = 1
            self._sess = ort.InferenceSession(str(self.model_dir / "model.onnx"), so, providers=["CPUExecutionProvider"])
            self._in_name = self._sess.get_inputs()[0].name
        else:
            raise ValueError(f"backend desconocido: {backend}")
        self.load_ms = (time.perf_counter() - t) * 1000
        t = time.perf_counter()
        self._forward(np.zeros((1, 3, self.imgsz, self.imgsz), dtype=np.float32))
        self.warmup_ms = (time.perf_counter() - t) * 1000

    @property
    def busy(self) -> bool:
        return self._lock.locked()

    # -- etapas ---------------------------------------------------------------
    def _geometry(self, w: int, h: int):
        """Misma geometría que el LetterBox de Ultralytics (escala, redondeo y relleno)."""
        r = min(self.imgsz / w, self.imgsz / h)
        nw, nh = int(round(w * r)), int(round(h * r))
        dw, dh = (self.imgsz - nw) / 2, (self.imgsz - nh) / 2
        top, bottom = int(round(dh - 0.1)), int(round(dh + 0.1))
        left, right = int(round(dw - 0.1)), int(round(dw + 0.1))
        return r, nw, nh, top, bottom, left, right

    def _letterbox(self, img: Image.Image):
        """Bilineal sin antialias (como cv2.INTER_LINEAR del entrenamiento) + relleno gris 114."""
        w, h = img.size
        r, nw, nh, top, bottom, left, right = self._geometry(w, h)
        rgb = np.ascontiguousarray(np.asarray(img, dtype=np.uint8))
        if self.backend == "ncnn":
            ncnn = self._ncnn
            mat = ncnn.Mat.from_pixels_resize(rgb, ncnn.Mat.PixelType.PIXEL_RGB, w, h, nw, nh)
            mat = ncnn.copy_make_border(mat, top, bottom, left, right, ncnn.BorderType.BORDER_CONSTANT, float(LETTERBOX_FILL))
            mat.substract_mean_normalize([], [1 / 255.0] * 3)
            return mat, r, left, top
        resized = np.asarray(img.resize((nw, nh), Image.BILINEAR, reducing_gap=None), dtype=np.float32)
        canvas = np.full((self.imgsz, self.imgsz, 3), LETTERBOX_FILL, dtype=np.float32)
        canvas[top : top + nh, left : left + nw] = resized
        x = canvas.transpose(2, 0, 1)[None] * (1.0 / 255.0)
        return np.ascontiguousarray(x), r, left, top

    def _forward(self, x) -> np.ndarray:
        if self.backend == "ncnn":
            ex = self._net.create_extractor()
            ex.input("in0", x if isinstance(x, self._ncnn.Mat) else self._ncnn.Mat(x[0]).clone())
            _, out = ex.extract("out0")
            return np.array(out)  # (4 + clases, anclas)
        return self._sess.run(None, {self._in_name: x})[0][0]

    def _postprocess(self, out, r, px, py, w, h, conf_thr, iou_thr) -> list[Detection]:
        out = out.T
        scores = out[:, 4:]
        cls = scores.argmax(1)
        conf = scores.max(1)
        keep = conf >= conf_thr
        b, cls, conf = out[keep, :4], cls[keep], conf[keep]
        xyxy = np.stack([b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2, b[:, 0] + b[:, 2] / 2, b[:, 1] + b[:, 3] / 2], 1)
        dets: list[Detection] = []
        for c in np.unique(cls):  # NMS por clase, como Ultralytics (agnostic_nms=False)
            idx = np.where(cls == c)[0]
            for k in _nms(xyxy[idx], conf[idx], iou_thr):
                j = idx[k]
                x1, y1, x2, y2 = xyxy[j]
                box = (
                    float(np.clip((x1 - px) / r, 0, w)),
                    float(np.clip((y1 - py) / r, 0, h)),
                    float(np.clip((x2 - px) / r, 0, w)),
                    float(np.clip((y2 - py) / r, 0, h)),
                )
                dets.append(Detection(int(c), self.names.get(int(c), str(c)), float(conf[j]), box))
        dets.sort(key=lambda d: d.confidence, reverse=True)
        return dets

    # -- API ------------------------------------------------------------------
    def analyze(self, img: Image.Image, conf: float = 0.25, iou: float = 0.7) -> dict:
        if not self._lock.acquire(blocking=False):
            raise Busy("Ya hay un análisis en curso")
        try:
            w, h = img.size
            t0 = time.perf_counter()
            x, r, px, py = self._letterbox(img)
            t1 = time.perf_counter()
            out = self._forward(x)
            t2 = time.perf_counter()
            dets = self._postprocess(out, r, px, py, w, h, conf, iou)
            t3 = time.perf_counter()
        finally:
            self._lock.release()
        return {
            "width": w,
            "height": h,
            "detections": [d.as_dict() for d in dets],
            "timing_ms": {
                "preprocess": round((t1 - t0) * 1000, 1),
                "inference": round((t2 - t1) * 1000, 1),
                "postprocess": round((t3 - t2) * 1000, 1),
            },
        }


def decode_jpeg(data: bytes, square_crop: bool = False) -> tuple[Image.Image, tuple[int, int, int, int] | None]:
    """Decodifica una foto y, si se pide, recorta el cuadrado central (lo que ve la guía del visor)."""
    with Image.open(io.BytesIO(data)) as im:
        img = ImageOps.exif_transpose(im).convert("RGB")
    if not square_crop:
        return img, None
    w, h = img.size
    s = min(w, h)
    x0, y0 = (w - s) // 2, (h - s) // 2
    return img.crop((x0, y0, x0 + s, y0 + s)), (x0, y0, s, s)
