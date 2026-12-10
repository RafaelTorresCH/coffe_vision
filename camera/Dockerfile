# Cámara: ustreamer reenvía el MJPEG que ya comprime la webcam (sin decodificar ni
# recomprimir en la Pi). Expone /stream (video) y /snapshot (foto JPEG).
FROM debian:trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ustreamer curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV CAMERA_DEVICE=/dev/video0 \
    CAMERA_RESOLUTION=1920x1080 \
    CAMERA_FPS=15 \
    CAMERA_PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${CAMERA_PORT}/state" | grep -Eq '"online": ?true' || exit 1
# --encoder=HW: usa los JPEG que entrega la cámara tal cual (casi 0 % de CPU).
# --host=127.0.0.1: solo la app lee la cámara; ella reparte el video sin llenar el Wi-Fi.
# --persistent / --device-timeout: si se desconecta la cámara, reintenta sin morir.
CMD exec ustreamer \
      --device="${CAMERA_DEVICE}" \
      --format=MJPEG \
      --encoder=HW \
      --resolution="${CAMERA_RESOLUTION}" \
      --desired-fps="${CAMERA_FPS}" \
      --host=127.0.0.1 --port="${CAMERA_PORT}" \
      --persistent --device-timeout=2 --device-error-delay=1 \
      --buffers=3 --workers=1
