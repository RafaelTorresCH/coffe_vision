"""Reenvía el video MJPEG de ustreamer por el mismo origen de la app (:8000/api/stream).

Algunos navegadores, bloqueadores de anuncios y paneles embebidos bloquean un <img>
que apunta a otro puerto (ERR_BLOCKED_BY_CLIENT). Aquí solo se copian bytes, sin
decodificar ni recomprimir: con 1080p son ~1 MB/s y casi nada de CPU.
"""

from __future__ import annotations

import asyncio
from urllib.parse import urlparse

from starlette.responses import JSONResponse, Response, StreamingResponse

DEFAULT_TYPE = "multipart/x-mixed-replace;boundary=boundarydonotcross"


async def mjpeg_proxy(camera_url: str) -> Response:
    u = urlparse(camera_url)
    host, port = u.hostname or "127.0.0.1", u.port or 80
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), 3)
        writer.write(f"GET /stream HTTP/1.0\r\nHost: {host}\r\n\r\n".encode())
        await writer.drain()
        head = (await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 5)).decode("latin-1")
    except Exception as exc:
        return JSONResponse({"error": f"La cámara no responde: {exc}"}, status_code=503)

    status_line, *lines = head.split("\r\n")
    if " 200" not in status_line:
        writer.close()
        return JSONResponse({"error": f"La cámara respondió {status_line}"}, status_code=503)
    ctype = next((ln.split(":", 1)[1].strip() for ln in lines if ln.lower().startswith("content-type:")), DEFAULT_TYPE)

    async def body():
        try:
            while chunk := await reader.read(65536):
                yield chunk
        finally:  # el navegador cerró la pestaña o cambió de página
            writer.close()

    return StreamingResponse(
        body(),
        media_type=ctype,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"},
    )
