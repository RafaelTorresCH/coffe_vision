<#
Construye las imágenes linux/arm64 en este PC y las instala en la Raspberry Pi.
En la Pi no se compila nada (ni Node, ni pip): solo se cargan las imágenes y se arrancan.

Uso, desde la carpeta del proyecto (por ejemplo E:\projects\coffe_vision):
    .\scripts\deploy.ps1
    .\scripts\deploy.ps1 -Pi pi4@pi4.local
    .\scripts\deploy.ps1 -NoBuild        # sin reconstruir

En el PC: Docker Desktop (trae buildx y la emulación arm64) y OpenSSH (viene con Windows).
En la Pi: docker.io y docker-compose instalados, y el usuario en el grupo docker.
#>
param([string]$Pi = "pi4@192.168.1.57", [switch]$NoBuild)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$tar = Join-Path $root "coffeevision-images.tar"

function Check($what) { if ($LASTEXITCODE -ne 0) { throw "Falló: $what" } }

if ($NoBuild) {
    Write-Host "1/4 Usando las imágenes ya construidas (-NoBuild)" -ForegroundColor Yellow
} else {
    Write-Host "1/4 Construyendo las imágenes arm64 en este PC..." -ForegroundColor Green
    docker compose build
    Check "docker compose build"
}

Write-Host "2/4 Empaquetando las imágenes..." -ForegroundColor Green
docker save -o $tar coffeevision-app:latest coffeevision-camara:latest
Check "docker save"
"{0:N0} MB" -f ((Get-Item $tar).Length / 1MB)

Write-Host "3/4 Copiando a la Pi ($Pi)..." -ForegroundColor Green
ssh $Pi "mkdir -p ~/coffe_vision"
Check "ssh mkdir"
scp $tar docker-compose.yml "${Pi}:coffe_vision/"
Check "scp"

Write-Host "4/4 Cargando y arrancando en la Pi..." -ForegroundColor Green
# La primera línea detiene la versión de prueba que se dejó corriendo fuera de Docker, si sigue viva.
$remote = @(
  "pkill -f '[.]cache/cv-dl/ustreamer' ; pkill -f '[C]offeVision_Edge/.venv/bin/python -m uvicorn' ; true",
  "cd ~/coffe_vision",
  "docker load -i coffeevision-images.tar",
  "rm -f coffeevision-images.tar",
  "docker compose up -d --no-build --remove-orphans",
  "docker image prune -f >/dev/null",
  "docker compose ps"
) -join " && "
ssh $Pi $remote
Check "despliegue en la Pi"

Remove-Item $tar
$ip = ($Pi -split "@")[-1]
Write-Host "Listo: abre http://${ip}:8000" -ForegroundColor Green
