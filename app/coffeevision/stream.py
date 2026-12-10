"""Video en vivo por el mismo origen de la app (:8000/api/stream), sin llenar el Wi-Fi.

Un solo lector recibe el MJPEG de ustreamer y guarda únicamente el último cuadro, sin
decodificarlo. Cada navegador recibe ese último cuadro cuando puede: si su red va lenta
se salta cuadros en vez de acumularlos. Los cuadros por segundo son un presupuesto total
(STREAM_FPS) que se reparte entre los que miran, así que diez pantallas consumen lo mismo
que una. Si una pestaña vuelve a pedir el video, su conexión anterior termina.
"""

from __future__ import annotations

import asyncio
import re
import uuid
from urllib.parse import urlparse

from starlette.responses import JSONResponse, Response, StreamingResponse

BOUNDARY = b"cuadro"
HEADERS = {"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"}
LENGTH = re.compile(rb"content-length:\s*(\d+)", re.IGNORECASE)


class StreamHub:
    def __init__(self, camera_url: str, max_fps: float):
        u = urlparse(camera_url)
        self._host, self._port = u.hostname or "127.0.0.1", u.port or 80
        self._max_fps = max(0.5, max_fps)
        self._viewers: dict[str, object] = {}
        self._reader: asyncio.Task | None = None
        self._frame: bytes | None = None
        self._seq = 0
        self._new = asyncio.Event()

    @property
    def viewers(self) -> int:
        return len(self._viewers)

    async def response(self, viewer: str | None) -> Response:
        viewer = (viewer or uuid.uuid4().hex)[:40]
        token = object()
        self._viewers[viewer] = token
        if self._reader is None:
            self._reader = asyncio.create_task(self._read())
        try:
            async with asyncio.timeout(5):
                await self._next(-1)
        except BaseException as exc:
            self._leave(viewer, token)
            if isinstance(exc, TimeoutError):
                return JSONResponse({"error": "La cámara no responde"}, status_code=503)
            raise
        return StreamingResponse(
            self._frames(viewer, token),
            media_type=f"multipart/x-mixed-replace;boundary={BOUNDARY.decode()}",
            headers=HEADERS,
        )

    def _leave(self, viewer: str, token: object) -> None:
        if self._viewers.get(viewer) is token:
            del self._viewers[viewer]

    async def _next(self, seq: int) -> tuple[bytes, int]:
        while self._frame is None or self._seq == seq:
            await self._new.wait()
        return self._frame, self._seq

    async def _frames(self, viewer: str, token: object):
        loop = asyncio.get_running_loop()
        seq, due = -1, 0.0
        try:
            yield b"--" + BOUNDARY + b"\r\n"
            while self._viewers.get(viewer) is token:
                await asyncio.sleep(max(0.0, due - loop.time()))
                async with asyncio.timeout(10):
                    frame, seq = await self._next(seq)
                due = loop.time() + max(1, len(self._viewers)) / self._max_fps
                yield (
                    b"Content-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(frame)
                    + frame
                    + b"\r\n--" + BOUNDARY + b"\r\n"
                )
        except TimeoutError:
            pass  # la cámara dejó de mandar cuadros: se corta y el navegador reintenta
        finally:
            self._leave(viewer, token)

    async def _read(self) -> None:
        """Lee ustreamer mientras haya alguien mirando."""
        while self._viewers:
            writer = None
            try:
                async with asyncio.timeout(5):
                    reader, writer = await asyncio.open_connection(self._host, self._port)
                    writer.write(f"GET /stream HTTP/1.0\r\nHost: {self._host}\r\n\r\n".encode())
                    await writer.drain()
                    head = await reader.readuntil(b"\r\n\r\n")
                if b" 200" not in head.split(b"\r\n", 1)[0]:
                    raise ConnectionError("ustreamer no entregó el video")
                while self._viewers:
                    async with asyncio.timeout(10):
                        part = await reader.readuntil(b"\r\n\r\n")
                        size = LENGTH.search(part)
                        if size is None:
                            raise ConnectionError("cuadro sin Content-Length")
                        frame = await reader.readexactly(int(size[1]))
                    self._frame = frame
                    self._seq += 1
                    event, self._new = self._new, asyncio.Event()
                    event.set()
            except (OSError, EOFError, TimeoutError, asyncio.LimitOverrunError):
                await asyncio.sleep(1)
            finally:
                if writer is not None:
                    writer.close()
        self._frame = None  # el próximo que mire no debe ver un cuadro viejo
        self._reader = None
