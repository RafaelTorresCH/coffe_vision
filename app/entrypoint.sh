#!/bin/sh
# Crea una sola vez un certificado propio para HTTPS (queda en el volumen "certs", así el
# celular no tiene que volver a aceptarlo en cada despliegue) y arranca la app.
set -e
CERT_DIR="$(dirname "${TLS_CERT:-/srv/certs/cert.pem}")"
if [ ! -s "${TLS_CERT:-/srv/certs/cert.pem}" ] || [ ! -s "${TLS_KEY:-/srv/certs/key.pem}" ]; then
  mkdir -p "$CERT_DIR"
  SAN="DNS:localhost,DNS:$(hostname),DNS:$(hostname).local,IP:127.0.0.1"
  for ip in $(hostname -I 2>/dev/null); do
    case "$ip" in *:*) ;; *) SAN="$SAN,IP:$ip" ;; esac
  done
  echo "Generando certificado HTTPS ($SAN)"
  openssl req -x509 -newkey rsa:2048 -nodes -days 800 -subj "/CN=CoffeeVision" \
    -addext "subjectAltName=$SAN" -addext "extendedKeyUsage=serverAuth" \
    -keyout "${TLS_KEY:-/srv/certs/key.pem}" -out "${TLS_CERT:-/srv/certs/cert.pem}" 2>/dev/null \
    || echo "No se pudo crear el certificado: solo HTTP"
fi
exec python -m coffeevision
