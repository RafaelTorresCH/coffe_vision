#!/bin/sh
# Compila web/ -> web/dist dentro de un contenedor node desechable: ni Node ni
# node_modules quedan en la Pi (todo vive en el /tmp del contenedor, que se borra).
# CPU limitada (CPUS=1.5 por defecto) para que la Pi 3 no se apague por consumo.
# Después: APP_DOCKERFILE=app/Dockerfile.pi docker compose build app && docker compose up -d
set -eu
cd "$(dirname "$0")/.."
rm -rf web/dist.new && mkdir web/dist.new
docker run --rm --cpus "${CPUS:-1.5}" --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e npm_config_cache=/tmp/.npm -e npm_config_update_notifier=false \
  -v "$PWD/web:/src:ro" -v "$PWD/web/dist.new:/out" \
  node:24-slim sh -c '
    set -e
    mkdir /tmp/w && cd /src && tar --exclude=./node_modules --exclude=./dist --exclude=./dist.new -cf - . | tar -xf - -C /tmp/w
    cd /tmp/w && npm ci --no-audit --no-fund && npm run build && cp -r dist/. /out/'
rm -rf web/dist && mv web/dist.new web/dist
echo "web/dist listo: $(du -sh web/dist | cut -f1)"
