"""Salud de la Raspberry Pi leída de /sys y /proc (funciona dentro del contenedor, sin vcgencmd)."""

from __future__ import annotations

import os
import threading
import time
from pathlib import Path

_events = {"undervoltage_seen": False, "undervoltage_samples": 0, "last_undervoltage": None, "max_temp_c": None}
_lock = threading.Lock()


def _read(path: Path | str) -> str | None:
    try:
        return Path(path).read_text().strip()
    except OSError:
        return None


def _hwmon(name: str) -> Path | None:
    for d in Path("/sys/class/hwmon").glob("hwmon*"):
        if _read(d / "name") == name:
            return d
    return None


_VOLT = _hwmon("rpi_volt")


def _sample() -> tuple[bool | None, float | None]:
    uv = None
    if _VOLT is not None:
        v = _read(_VOLT / "in0_lcrit_alarm")
        uv = v == "1" if v is not None else None
    t = _read("/sys/class/thermal/thermal_zone0/temp")
    temp = round(int(t) / 1000, 1) if t else None
    with _lock:
        if uv:
            _events["undervoltage_seen"] = True
            _events["undervoltage_samples"] += 1
            _events["last_undervoltage"] = time.time()
        if temp is not None and (_events["max_temp_c"] is None or temp > _events["max_temp_c"]):
            _events["max_temp_c"] = temp
    return uv, temp


def _monitor(period: float = 1.0) -> None:
    while True:
        _sample()
        time.sleep(period)


# Muestreo continuo: el subvoltaje dura segundos y se perdería si solo se mira al consultar.
threading.Thread(target=_monitor, daemon=True, name="pi-health").start()


def health() -> dict:
    uv, temp = _sample()
    freq = _read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")
    fmax = _read("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq")
    mem: dict[str, int] = {}
    for line in (_read("/proc/meminfo") or "").splitlines():
        k, _, rest = line.partition(":")
        if k in ("MemTotal", "MemAvailable"):
            mem[k] = int(rest.split()[0]) // 1024
    model = (_read("/proc/device-tree/model") or "").replace("\x00", "")
    with _lock:
        ev = dict(_events)
    return {
        "board": model or None,
        "temp_c": temp,
        "max_temp_c": ev["max_temp_c"],
        "cpu_mhz": int(freq) // 1000 if freq else None,
        "cpu_max_mhz": int(fmax) // 1000 if fmax else None,
        "load_1m": round(os.getloadavg()[0], 2),
        "mem_total_mib": mem.get("MemTotal"),
        "mem_available_mib": mem.get("MemAvailable"),
        "undervoltage_now": uv,
        "undervoltage_seen": ev["undervoltage_seen"],
        "undervoltage_seconds": ev["undervoltage_samples"],
        "last_undervoltage_ago_s": None if ev["last_undervoltage"] is None else round(time.time() - ev["last_undervoltage"]),
    }
