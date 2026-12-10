#!/bin/bash
# Red Wi-Fi propia para la demo: la Pi crea la red y su DNS lleva todo a la app.
#
#   sudo ./scripts/red-demo.sh instalar NOMBRE CLAVE   deja la red guardada, sin encenderla
#   sudo coffeevision-red probar [MINUTOS]             la enciende y vuelve sola al Wi-Fi de antes (10 min)
#   sudo coffeevision-red activar                      la deja fija: se crea sola al prender la Pi
#   sudo coffeevision-red casa                         vuelve al Wi-Fi de antes
#   coffeevision-red estado
#
# La Pi tiene un solo Wi-Fi: mientras crea la red no puede estar en el de la casa. Con cable
# al router, el cable toma la IP que tenía el Wi-Fi, así la dirección de siempre sigue sirviendo.
set -euo pipefail

CON=coffeevision-demo
IP_DEMO=10.42.0.1
DNS=/etc/NetworkManager/dnsmasq-shared.d/coffeevision.conf
PERFIL=/etc/NetworkManager/system-connections/$CON.nmconnection
PROGRAMA=/usr/local/sbin/coffeevision-red
GUARDADO=/run/coffeevision-ip-cable
VUELTA=coffeevision-vuelta

con_root() { [ "$(id -u)" = 0 ] || { echo "Falta sudo: sudo $0 $*" >&2; exit 1; }; }
instalada() { nmcli -t con show "$CON" >/dev/null 2>&1 || { echo "Primero: sudo ./scripts/red-demo.sh instalar NOMBRE CLAVE" >&2; exit 1; }; }
cancelar_vuelta() { systemctl stop "$VUELTA.timer" 2>/dev/null || true; }
ip_de() { ip -4 -o addr show dev "$1" scope global 2>/dev/null | awk '{print $4; exit}'; }

perfil() {  # solo escribe el archivo: no toca la red
  nmcli --offline connection add type wifi con-name "$CON" ifname wlan0 ssid "$1" \
    connection.autoconnect no connection.autoconnect-priority 100 \
    802-11-wireless.mode ap 802-11-wireless.band bg 802-11-wireless.channel 6 802-11-wireless.powersave 2 \
    wifi-sec.key-mgmt wpa-psk wifi-sec.proto rsn wifi-sec.pairwise ccmp wifi-sec.group ccmp wifi-sec.pmf 1 wifi-sec.psk "$2" \
    ipv4.method shared ipv4.addresses "$IP_DEMO/24" ipv6.method disabled
}

dns() {
  printf '%s\n' "# CoffeeVision: en la red de la demo todos los nombres llevan a la Pi." \
    "address=/#/$IP_DEMO" "local=/#/" "no-resolv"
}

instalar() {
  [ $# = 2 ] || { echo "Uso: sudo $0 instalar NOMBRE CLAVE" >&2; exit 1; }
  [ ${#2} -ge 8 ] || { echo "La clave debe tener al menos 8 caracteres" >&2; exit 1; }
  install -m 755 "$0" "$PROGRAMA"   # copia de root: la usa el temporizador que devuelve el Wi-Fi
  mkdir -p "$(dirname "$DNS")"; dns > "$DNS"
  perfil "$1" "$2" | install -m 600 /dev/stdin "$PERFIL"
  nmcli con load "$PERFIL"
  echo "Lista la red «$1», todavía apagada. El Wi-Fi actual sigue igual."
}

encender() {
  local ip
  if [ "$(cat /sys/class/net/eth0/carrier 2>/dev/null)" = 1 ] && [ -n "$(ip_de eth0)" ]; then
    ip=$(ip_de wlan0)
    [ -n "$ip" ] && [ "${ip%/*}" != "$IP_DEMO" ] && echo "$ip" > "$GUARDADO"
  else
    rm -f "$GUARDADO"
    echo "Sin cable al router: se cortará la conexión con la Pi desde la casa."
  fi
  nmcli -w 40 con up "$CON" || return 1
  if [ -s "$GUARDADO" ]; then
    ip=$(cat "$GUARDADO")
    ip addr replace "$ip" dev eth0
    arping -U -c 3 -I eth0 "${ip%/*}" >/dev/null 2>&1 || true   # avisa al router que esa IP va por cable
  fi
}

volver() {
  cancelar_vuelta
  nmcli con mod "$CON" connection.autoconnect no 2>/dev/null || true
  nmcli con down "$CON" >/dev/null 2>&1 || true
  if [ -s "$GUARDADO" ]; then ip addr del "$(cat "$GUARDADO")" dev eth0 2>/dev/null || true; rm -f "$GUARDADO"; fi
  for _ in 1 2 3 4 5; do
    nmcli -w 40 device connect wlan0 >/dev/null 2>&1 && { echo "De vuelta en el Wi-Fi: $(ip_de wlan0)"; return 0; }
    sleep 5
  done
  echo "No se pudo volver al Wi-Fi de antes; NetworkManager lo seguirá intentando." >&2
  return 1
}

orden="${1:-}"; [ $# -gt 0 ] && shift
case "$orden" in
  instalar) con_root instalar; instalar "$@" ;;
  probar)
    con_root probar; instalada
    min="${1:-10}"; [[ "$min" =~ ^[0-9]+$ ]] || { echo "Los minutos deben ser un número" >&2; exit 1; }
    cancelar_vuelta
    # Primero se programa la vuelta: si se corta la conexión, la Pi regresa sola.
    systemd-run --quiet --collect --unit "$VUELTA" --on-active="${min}min" "$PROGRAMA" casa
    encender || { echo "No se pudo crear la red; vuelvo al Wi-Fi." >&2; volver; exit 1; }
    echo "Red encendida. Vuelve sola al Wi-Fi de antes en $min minutos."
    ;;
  activar)
    con_root activar; instalada; cancelar_vuelta
    encender || { echo "No se pudo crear la red; vuelvo al Wi-Fi." >&2; volver; exit 1; }
    nmcli con mod "$CON" connection.autoconnect yes
    echo "Red encendida y fija: se crea sola al prender la Pi. Para volver: sudo coffeevision-red casa"
    ;;
  casa) con_root casa; volver ;;
  estado)
    nmcli -t -f DEVICE,STATE,CONNECTION device status | grep -E "^(wlan0|eth0):"
    echo "wlan0: $(ip_de wlan0)   eth0: $(ip_de eth0)   MAC del cable: $(cat /sys/class/net/eth0/address)"
    n=$(/usr/sbin/iw dev wlan0 station dump 2>/dev/null | grep -c '^Station' || true)
    echo "Celulares conectados (si la Pi es la red): $n"
    ;;
  *) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
