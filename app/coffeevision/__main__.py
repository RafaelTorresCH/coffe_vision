"""Arranque: la misma app por HTTP (:8000) y, si hay certificado, por HTTPS (:8443).

El navegador solo presta la cámara del celular o del PC en una página segura, por eso
hace falta HTTPS. Los dos servidores corren en un proceso y comparten el modelo: solo el
de HTTP ejecuta el lifespan (cargar y calentar NCNN), así no se duplica la RAM.

Uso: python -m coffeevision
"""

from __future__ import annotations

import asyncio
import os
import socket
from pathlib import Path

import uvicorn

from .server import HTTPS_PORT, TLS_CERT, app

HTTP_PORT = int(os.environ.get("PORT", "8000"))
SHORT_PORT = int(os.environ.get("SHORT_PORT", "0"))  # 80: para abrir la app sin escribir el puerto
TLS_KEY = Path(os.environ.get("TLS_KEY", "/srv/certs/key.pem"))

# Cola de envío corta por conexión. Sin este tope Linux la deja crecer a varios MB y, con
# Wi-Fi lento, el video llega con segundos de atraso y no deja pasar lo demás (SSH incluido).
SEND_BUFFER = 192 * 1024


def _listen(port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, SEND_BUFFER)  # lo heredan las conexiones
    sock.bind(("0.0.0.0", port))
    return sock


def _server(**options) -> uvicorn.Server:
    return uvicorn.Server(uvicorn.Config(app, access_log=False, timeout_graceful_shutdown=3, **options))


async def main() -> None:
    plain = [_listen(HTTP_PORT)]
    if SHORT_PORT:
        try:
            plain.append(_listen(SHORT_PORT))
        except OSError as exc:
            print(f"Puerto {SHORT_PORT} no disponible: {exc}", flush=True)
    pairs = [(_server(lifespan="on"), plain)]
    if TLS_CERT.is_file() and TLS_KEY.is_file():
        try:
            secure = _server(lifespan="off", ssl_certfile=str(TLS_CERT), ssl_keyfile=str(TLS_KEY))
            secure.config.load()  # valida el certificado antes de arrancar
            pairs.append((secure, [_listen(HTTPS_PORT)]))
        except OSError as exc:  # incluye ssl.SSLError: sin HTTPS la app sigue sirviendo por HTTP
            print(f"HTTPS desactivado: {exc}", flush=True)

    async def serve(server: uvicorn.Server, socks: list[socket.socket]) -> None:
        try:
            await server.serve(sockets=socks)
        finally:  # si uno se detiene, se detienen los dos
            for other, _ in pairs:
                other.should_exit = True

    await asyncio.gather(*(serve(*p) for p in pairs))


if __name__ == "__main__":
    asyncio.run(main())
