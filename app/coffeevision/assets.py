"""Archivos de la web comprimidos una sola vez, al arrancar.

Con varios celulares entrando a la vez por el Wi-Fi de la Pi, el JavaScript pesa la tercera
parte y la CPU no tiene que comprimirlo en cada visita. El video no pasa por aquí.
"""

from __future__ import annotations

import gzip
import mimetypes
from pathlib import Path

from starlette.datastructures import Headers
from starlette.responses import Response
from starlette.staticfiles import StaticFiles

_TEXT = {".js", ".css", ".svg"}
# Vite pone un hash en cada nombre: si el archivo cambia, cambia el nombre.
_FOREVER = {"Cache-Control": "public, max-age=31536000, immutable", "Vary": "Accept-Encoding"}


class WebAssets(StaticFiles):
    def __init__(self, directory: Path):
        super().__init__(directory=directory)
        self._gzip = {
            f.relative_to(directory).as_posix(): gzip.compress(f.read_bytes(), 9)
            for f in directory.rglob("*")
            if f.suffix in _TEXT and f.stat().st_size > 1024
        }

    async def get_response(self, path: str, scope) -> Response:
        body = self._gzip.get(path)
        if body is not None and scope["method"] == "GET" and "gzip" in Headers(scope=scope).get("accept-encoding", ""):
            kind = mimetypes.guess_type(path)[0] or "application/octet-stream"
            return Response(body, media_type=kind, headers={**_FOREVER, "Content-Encoding": "gzip"})
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers.update(_FOREVER)
        return response
