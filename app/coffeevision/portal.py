"""Red propia de la demo: cualquier dirección http lleva a la app.

En esa red el DNS de la Pi responde con su propia IP para todos los nombres
(scripts/red-demo.sh), así que aquí llegan también las pruebas de conexión de los
celulares. Se les responde que todo está bien: si no, el iPhone abre su ventanita de
portal cautivo, que no deja usar la cámara.
"""

from __future__ import annotations

import ipaddress
import os

from starlette.responses import PlainTextResponse, RedirectResponse, Response

LOCAL_NAME = os.environ.get("LOCAL_NAME", "coffeevision.lan").lower()

_APPLE = "<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>"
_PROBES: dict[str, tuple[int, str, str]] = {
    "/hotspot-detect.html": (200, _APPLE, "text/html"),  # iPhone, iPad y Mac
    "/library/test/success.html": (200, _APPLE, "text/html"),
    "/generate_204": (204, "", "text/plain"),  # Android
    "/gen_204": (204, "", "text/plain"),
    "/connecttest.txt": (200, "Microsoft Connect Test", "text/plain"),  # Windows
    "/ncsi.txt": (200, "Microsoft NCSI", "text/plain"),
    "/success.txt": (200, "success\n", "text/plain"),  # Firefox
}


def _is_own(host: str) -> bool:
    """La app misma: por IP, por su nombre local o por el nombre de la Pi."""
    if not host or "." not in host or host == LOCAL_NAME or host.endswith((".local", ".lan", ".localhost")):
        return True
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


class LocalPortal:
    """Middleware ASGI. No envuelve la respuesta, para no retener el video en vivo."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope.get("scheme") != "http":
            return await self.app(scope, receive, send)
        raw = next((v for k, v in scope["headers"] if k == b"host"), b"").decode("latin-1").lower()
        host = raw if raw.startswith("[") else raw.rsplit(":", 1)[0]
        if host.startswith("[") or _is_own(host):
            return await self.app(scope, receive, send)
        response: Response
        if probe := _PROBES.get(scope["path"]):
            status, body, kind = probe
            response = Response(body, status_code=status, media_type=kind, headers={"Cache-Control": "no-store"})
        elif scope["method"] in ("GET", "HEAD"):
            response = RedirectResponse(f"http://{LOCAL_NAME}/", 302, headers={"Cache-Control": "no-store"})
        else:
            response = PlainTextResponse("No encontrado", 404)
        await response(scope, receive, send)
