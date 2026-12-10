"""Arranque del servidor: python -m coffeevision"""

import os
import socket

import uvicorn

# Cola de envío corta por conexión. Sin este tope Linux la deja crecer a varios MB y, con
# Wi-Fi lento, el video llega con segundos de atraso y no deja pasar lo demás (SSH incluido).
SEND_BUFFER = 192 * 1024


def main() -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, SEND_BUFFER)  # lo heredan las conexiones
    sock.bind(("0.0.0.0", int(os.environ.get("PORT", "8000"))))
    config = uvicorn.Config("coffeevision.server:app", access_log=False, timeout_graceful_shutdown=3)
    uvicorn.Server(config).run(sockets=[sock])


if __name__ == "__main__":
    main()
