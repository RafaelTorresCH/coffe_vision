# CoffeeVision

CoffeeVision detecta daño visible en hojas de café en una Raspberry Pi 3B: **roya**, **coco** (daño atribuido a picudos) y **minador**. El modelo es YOLO11n, afinado con CoffeeLeaf‑CO v2.1.0. La página muestra el video en vivo de la webcam. Al presionar **Analizar hoja**, la Pi toma una foto, la analiza y marca las zonas dañadas.

La foto también puede venir de la cámara del equipo que abre la página (PC o celular): abre **`https://192.168.1.57:8443`**, acepta el aviso del certificado propio la primera vez, elige **Mi cámara** y presiona **Analizar hoja**. El navegador solo presta la cámara por HTTPS; por `http://…:8000` todo lo demás funciona igual.

Arquitectura: dos contenedores.

- `camara`: ustreamer reenvía el MJPEG de la webcam tal cual, sin recomprimir. Solo lo lee la app, en `127.0.0.1:8080`. El navegador ve el video en `:8000/api/stream`: la app reenvía el último cuadro sin recomprimirlo y reparte `STREAM_FPS` (6 por defecto) entre todas las pantallas, para no llenar el Wi-Fi.
- `app`: Starlette con NCNN, sin PyTorch, que además sirve la web React/Vite/shadcn ya compilada en `:8000`.

## Lo que el plan original tenía mal

Todo lo de esta tabla se midió en esta Pi el 10 de diciembre de 2026.

| El plan decía | Lo que se midió | Qué hicimos |
|---|---|---|
| "Pi 4" | Es una **Raspberry Pi 3 Model B Rev 1.2**: Cortex‑A53 a 1.2 GHz, 904 MiB de RAM. El sistema operativo sí sirve: la imagen de 64 bits es la misma para Pi 3, 4 y 5. | Todo se dimensionó para la Pi 3B. |
| Agregar swap si hay 2 GB o menos | Ya hay zram de 904 MiB. Un swap en la microSD es lento y la desgasta. | No agregamos swap. Bajamos el consumo de RAM quitando torch. |
| WebRTC solo si la cámara entrega H.264 | La webcam (USB `4a54:5233`) solo da MJPEG y YUYV, sin H.264. | Coincidimos con el plan: MJPEG directo, sin transcodificar. |
| 1080p a 15 fps como compromiso | Frames MJPEG medidos: 1080p ≈ 88 KiB, 720p ≈ 172 KiB y 480p ≈ 71 KiB. A 15 fps, 1080p ocupa ≈ 11 Mbit/s y 720p ≈ 21 Mbit/s. | 1080p. Con esta cámara, bajar a 720p no ahorra ancho de banda: lo duplica. |
| Conectar por cable "conviene" | La Pi está por Wi‑Fi de 2.4 GHz (tx 72 Mbit/s) con `eth0` apagado. | En la presentación, cable Ethernet directo al portátil. |
| Imagen `ultralytics/ultralytics:latest-arm64` | La imagen pesa 1.00 GB comprimida y arrastra torch. Con torch + ultralytics: `import torch` 10.7 s, 1.ª inferencia 13.0 s, 1328 ms de mediana a 640, RSS pico 429 MiB. | Imagen propia con NCNN, sin torch: 1068 ms de mediana en la ruta completa (forward 871 ms), calentamiento 0.95 s, 180 MiB. |
| NCNN es lo mejor en Raspberry Pi | Confirmado en esta Pi: NCNN con 2 hilos 1068 ms, ONNX Runtime con 2 hilos 1556 ms, NCNN con 1 hilo 1550 ms. | NCNN con 2 hilos: casi igual de rápido que con 4 y con menos pico de consumo. |
| Exportar y listo | Al principio NCNN daba 6 cajas contra 4 del `.pt`. La causa: Pillow suaviza (antialias) al reducir y Ultralytics no. | Redimensionado bilineal tipo cv2 (`ncnn.Mat.from_pixels_resize`). Paridad con el `.pt`: mismas cajas, IoU 0.997, Δconf 0.000. |
| (No lo mencionaba) ExecuTorch | El runtime de ExecuTorch importa, pero el exportador `executorch.exir` revienta con `Illegal instruction`. El Cortex‑A53 solo tiene `fp asimd crc32`. | El `.pte` para la comparación del curso se exporta en el PC x86. |
| Revisar `get_throttled` una vez | Subvoltaje registrado a las 13:16, 13:17, 13:52 y al arrancar (14:00). **La Pi se reinició sola a las 14:00** durante una prueba con 4 hilos. Llegó a 76 °C sin disipador. Con la app en vivo hubo subvoltaje otra vez (14:19–14:21): la CPU bajó a 600 MHz y la red pasó de 0.87 s a 1.4–1.6 s. | Son obligatorios: fuente oficial de 5.1 V y 2.5 A micro‑USB, cable corto y disipador. La pestaña Raspberry Pi vigila el subvoltaje. |
| "La resolución es un compromiso" | Con una foto 16:9 y letterbox, el modelo ve la hoja a 640×360. | Recortamos el cuadrado central de 1080×1080 (la guía del visor), así el modelo ve la hoja a 640×640. |
| Astro "para bajar la carga" | Vite ya produce archivos estáticos. El JavaScript corre en el portátil, no en la Pi. | React + Vite + shadcn/ui, sin Astro. |
| Responder "ocupado" | Correcto. | Un solo análisis a la vez: HTTP 409 si está ocupado, y el botón se desactiva mientras analiza. |
| Devolver la imagen anotada | Generar PNG o recomprimir en la Pi gasta CPU. | La Pi devuelve el JPEG tal cual y las cajas. El navegador dibuja todo en SVG. |

## Red propia para la demo

La Pi puede crear su propia red Wi-Fi, sin internet. Su DNS responde con la IP de la Pi para cualquier nombre, así que toda dirección `http` lleva a **http://coffeevision.lan**. Con la Pi conectada al router por cable:

```bash
sudo ./scripts/red-demo.sh instalar NOMBRE CLAVE   # la guarda, sin encenderla
sudo coffeevision-red probar 10                    # la enciende y a los 10 minutos vuelve al Wi-Fi de antes
sudo coffeevision-red activar                      # la deja fija: se crea sola al prender la Pi
sudo coffeevision-red casa                         # vuelve al Wi-Fi de antes
```

En la presentación, abre **`/?proyector=1`** en el computador del video beam: muestra un QR para entrar a la red y otro para abrir la página. En el celular se usa **Tomar foto**, que abre la cámara normal y no necesita HTTPS. Varios celulares pueden analizar a la vez: cada foto espera su turno, algo más de un segundo por foto.

## Arranque automático

Los dos contenedores tienen `restart: unless-stopped` y `docker.service` está habilitado: al enchufar la Pi, en 1 a 2 minutos queda `http://192.168.1.57:8000` (IP fija desde el router). Para apagarla sin dañar la microSD, en la Pi: `sudo poweroff`, esperar a que el LED verde deje de parpadear y desconectar.

## Construir en la Pi (sin Node en el sistema)

```bash
cd ~/coffe_vision && ./scripts/build-web.sh && APP_DOCKERFILE=app/Dockerfile.pi docker compose build && docker compose up -d
```

`build-web.sh` compila la web en un contenedor `node:24-slim` desechable con la CPU limitada (`CPUS=1.5`), así que en la Pi no quedan Node ni `node_modules`. `app/Dockerfile.pi` es igual a `app/Dockerfile` pero copia `web/dist` en vez de compilarlo. La primera vez tarda unos 4 minutos; después, segundos.

## Desplegar desde el PC (alternativa)

La Pi 3B se frena (o se reinicia) si se le exige mucho, así que en ella no se compila nada: ni Node, ni `node_modules`, ni pip. Las imágenes `linux/arm64` se construyen en el PC con Docker Desktop. La etapa del frontend (Node) corre nativa en el PC porque su salida son archivos estáticos; la etapa Python se arma bajo emulación arm64.

**Una sola vez, en la Pi** (pide la clave de sudo):

```bash
sudo apt update && sudo apt install -y docker.io docker-compose && sudo usermod -aG docker pi4
```

Cierra la sesión SSH y vuelve a entrar para que el grupo `docker` tome efecto.

**Una sola vez, en el PC:** Docker Desktop instalado y abierto (trae buildx y la emulación arm64) y el proyecto copiado en `E:\projects\coffe_vision` (ver al final).

**Cada vez que cambie algo**, en PowerShell desde `E:\projects\coffe_vision` (con `-NoBuild` usa las imágenes ya construidas):

```powershell
.\scripts\deploy.ps1
```

El script construye las dos imágenes, las empaqueta con `docker save`, las copia por `scp`, las carga en la Pi con `docker load` y arranca `docker compose up -d --no-build`. Al final abre `http://192.168.1.57:8000`.

Para ver qué pasa en la Pi:

```bash
cd ~/coffe_vision && docker compose ps
```

```bash
cd ~/coffe_vision && docker compose logs -f app
```

```bash
cd ~/coffe_vision && docker compose logs -f camara
```

Los dos contenedores usan la red del host (`network_mode: host`) y `restart: unless-stopped`: si la Pi se reinicia, vuelven a subir solos.

### Desarrollo del frontend en el PC

Con Node 24 en el PC, desde `web/`: `npm ci` y luego `$env:VITE_PI_HOST="192.168.1.57"; npm run dev`. Vite reenvía `/api` (incluido el video) a la Pi. Recarga en caliente sin tocar la Pi; cuando quede bien, `.\scripts\deploy.ps1`.

## Lista de chequeo para la presentación (11 de diciembre)

- [ ] Fuente de 5.1 V y 2.5 A micro‑USB (la oficial) con cable corto y grueso.
- [ ] Disipador o ventilador puesto.
- [ ] Cable Ethernet directo entre la Pi y el portátil. No depender del Wi‑Fi del salón.
- [ ] De 5 a 10 fotos de hojas en el portátil, de respaldo para **Subir foto** si falla la webcam. Probar también con un celular en la misma red: `https://192.168.1.57:8443`, aceptar el certificado, **Mi cámara** y **Analizar hoja**.
- [ ] Luz pareja sobre la hoja y la hoja dentro del cuadro guía.
- [ ] Ensayo de 10 minutos seguidos analizando hojas, vigilando la pestaña **Raspberry Pi**: temperatura por debajo de 75 °C y sin aviso de subvoltaje.
- [ ] Modelo y umbrales congelados: `conf 0.25`, `IoU 0.7` (variables `CONF` e `IOU` en `docker-compose.yml`).

## Estructura

```
coffe_vision/
├── docker-compose.yml      # camara + app
├── camera/Dockerfile       # ustreamer, MJPEG sin recomprimir
├── app/
│   ├── Dockerfile          # python:3.13-slim + NCNN, sin torch
│   ├── requirements.txt
│   ├── entrypoint.sh       # crea el certificado HTTPS la primera vez y arranca la app
│   ├── coffeevision/
│   │   ├── __main__.py     # arranque: HTTP en :8000 y HTTPS en :8443
│   │   ├── detector.py     # letterbox tipo cv2, forward NCNN, NMS por clase
│   │   ├── server.py       # API (/api/status, /api/model, /api/analyze/*) y web estática
│   │   ├── stream.py       # video: una sola lectura de la cámara para todas las pantallas
│   │   └── system.py       # temperatura, CPU, RAM y subvoltaje leídos de /sys
│   └── model/              # model.ncnn.param/.bin, model.json, training/ (results.csv, gráficas)
├── web/                    # React + Vite + Tailwind + shadcn/ui; build en web/dist
└── scripts/
    ├── build-web.sh        # Pi: compila web/ en un contenedor node desechable
    ├── red-demo.sh         # Pi: crea su propia red Wi-Fi y lleva todo a la app
    ├── deploy.ps1          # PC: build arm64 + copia + arranque en la Pi
    ├── bench.py            # latencia y RAM con el mismo motor de la app
    └── parity.py           # compara las cajas de NCNN con las del .pt original
```

El modelo de `app/model` sale de `CoffeVision_Edge/runs/yolo11n-baseline/weights/best.pt` (sha256 en `app/model/model.json`), exportado con Ultralytics 8.4.227 a NCNN con `imgsz=640` y `batch=1`.

### Repetir las mediciones

Detén la app antes de medir, para que no compita por la CPU. `bench.py` solo necesita `app/requirements.txt` (por ejemplo dentro del contenedor `app`):

```bash
cd ~/coffe_vision && python scripts/bench.py app/model foto.jpg ncnn 2 8 --crop
```

Argumentos: modelo, imagen, backend (`ncnn` u `onnx`), hilos, corridas, y `--crop` para el recorte cuadrado. Reporta la mediana, el p90, el forward y el RSS pico.

`parity.py` necesita un entorno con `ultralytics` y `torch` (por ejemplo el `.venv` de `CoffeVision_Edge`):

```bash
cd ~/coffe_vision && python scripts/parity.py ruta/best.pt app/model foto.jpg 0.25
```

Imprime `PARIDAD OK` si las cajas coinciden en número, clase, IoU (> 0.98) y confianza (< 0.02).

## Copiar el proyecto al PC con Windows

En PowerShell, en el PC (la carpeta de la Pi pesa unos 23 MB, sin `node_modules`):

```powershell
scp -r pi4@192.168.1.57:/home/pi4/coffe_vision E:\projects\
```
