# =============================================================================
# export_loadpilot.py — Demo de reglas de LoadPilot, con paridad contra el C++.
#
# 1. Genera casos deterministas (SOC, FV, carga, red, hora, relé).
# 2. Compila tools/loadpilot_rules_ref.cpp con la Rules.cpp REAL del repo
#    (g++ -I <repo>/lib/core) y la ejecuta sobre esos casos.
# 3. Escribe en el sitio:
#       assets/loadpilot/config.json   las 5 configuraciones, tal como las
#                                      construyen las plantillas de Templates.h
#       tools/loadpilot_expected.json  decisión esperada por caso
# 4. Falla si g++ no está o si el harness no compila.
#
# Uso: python tools/export_loadpilot.py [--repo B:/dev/InversorMaestro]
# =============================================================================

from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
DEFAULT_REPO = r"B:\dev\InversorMaestro"

# Vars/ops tal como los enumera Rules.h
VAR = {"Grid": 0, "Soc": 1, "BatteryV": 2, "PvW": 3, "PvSurplusW": 4, "LoadW": 5, "TimeOfDay": 6, "Alarm": 7}
OP = {"Lt": 0, "Gt": 1, "Is": 2, "InWindow": 3}


def grid_case(rng: random.Random):
    """Un estado de sistema plausible; mezcla presente/ausente y ventanas."""
    present = rng.random() < 0.5
    soc = round(rng.uniform(5, 100), 1)
    pv = round(rng.uniform(0, 3500), 0)
    load = round(rng.uniform(80, 2500), 0)
    # La red se detecta por tensión (>80 V) o por el bit del inversor.
    mode = rng.random()
    if mode < 0.45:
        grid_v, flag = 120.0, 1
    elif mode < 0.75:
        grid_v, flag = 0.0, 0
    elif mode < 0.9:
        grid_v, flag = 0.0, 1          # bit diciendo red con tensión 0: caso raro
    else:
        grid_v, flag = 120.0, -1       # tensión con bit desconocido
    if not present:
        grid_v = 0.0
        if mode < 0.9:
            flag = 0
    batt_v = round(rng.uniform(23.0, 27.5), 2)
    batt_a = round(rng.uniform(-60, 30), 1) if not present else round(rng.uniform(-10, 40), 1)
    minute = rng.randrange(0, 1440)
    return soc, pv, load, batt_v, batt_a, grid_v, flag, 0, minute, rng.randint(0, 1)


def boundary_cases():
    """Bordes exactos: 40 %, 60 %, 800 W de excedente, 19:00 y 7:00."""
    out = []
    for soc in (39.9, 40.0, 40.1, 59.9, 60.0, 60.1, 29.9, 30.0, 30.1):
        for grid_v in (0.0, 120.0):
            out.append((soc, 900.0, 400.0, 26.8, -12.0, grid_v, 1 if grid_v else 0, 0, 1200, 0))
    for surplus in (799.0, 800.0, 801.0, 1000.0):
        for soc in (59.0, 65.0):
            out.append((soc, 400.0 + surplus, 400.0, 26.8, 5.0, 120.0, 1, 0, 780, 0))
    for minute in (1139, 1140, 1141, 1379, 1380, 419, 420, 421):
        out.append((55.0, 500.0, 300.0, 26.8, 0.0, 120.0, 1, 0, minute, 0))
        out.append((55.0, 500.0, 300.0, 26.8, -5.0, 0.0, 0, 0, minute, 0))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=DEFAULT_REPO)
    ap.add_argument("--cases", type=int, default=600)
    args = ap.parse_args()

    repo = os.path.abspath(args.repo)
    rules_cpp = os.path.join(repo, "lib", "core", "Rules.cpp")
    if not os.path.isfile(rules_cpp):
        print(f"no encuentro {rules_cpp}")
        return 1

    # MinGW instalado bajo "C:\Users\Miguel Angel\..." rompe el link (el ld parte
    # la ruta en el espacio al enlazar default-manifest.o). Se usa una copia en
    # B:\mingw64, sin espacios, si existe.
    local = r"B:\mingw64\bin\g++.exe"
    gxx = local if os.path.isfile(local) else shutil.which("g++")
    if not gxx:
        print("no hay g++ (ni B:\\mingw64 ni en PATH)")
        return 1

    rng = random.Random(20261211)
    cases = []
    for relay in range(5):
        for _ in range(args.cases // 5):
            cases.append((relay,) + grid_case(rng))
    for c in boundary_cases():
        for relay in range(5):
            cases.append((relay,) + c)

    # sin espacios en la ruta: el ld de MinGW parte la ruta de -o en el primer espacio
    tmp = os.path.join(os.path.dirname(SITE), "_lp_build")
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp, exist_ok=True)
    exe = os.path.join(tmp, "ref.exe")
    cmd = [gxx, "-std=gnu++17", "-O2", f"-I{os.path.join(repo, 'lib', 'core')}",
           os.path.join(HERE, "loadpilot_rules_ref.cpp"), rules_cpp, "-o", exe]
    print("[1/3] compilando el motor de reglas real con g++")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout, r.stderr)
        return 1

    path = os.path.join(tmp, "cases.txt")
    with open(path, "w") as fh:
        fh.write(f"{len(cases)}\n")
        for c in cases:
            fh.write(" ".join(str(x) for x in c) + "\n")

    print(f"[2/3] {len(cases)} casos por el C++")
    r = subprocess.run([exe, path], capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr)
        return 1

    lines = r.stdout.strip().splitlines()
    config = json.loads(lines[0])
    decisions = lines[1:]

    out_dir = os.path.join(SITE, "assets", "loadpilot")
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "config.json"), "w", newline="\n") as fh:
        json.dump(config, fh, indent=1)
        fh.write("\n")

    expected = []
    for i, (c, d) in enumerate(zip(cases, decisions)):
        parts = d.split()
        expected.append({
            "i": i,
            "relay": c[0],
            "state": dict(zip(
                ["soc", "pv", "load", "battV", "battA", "gridV", "gridFlag", "alarms", "minute", "relayOn"],
                c[1:])),
            "rule": int(parts[0]),
            "action": int(parts[1]),
        })
    with open(os.path.join(HERE, "loadpilot_expected.json"), "w", newline="\n") as fh:
        json.dump(expected, fh)

    print("[3/3] escrito")
    for i, relay in enumerate(config["relays"]):
        print(f"      {relay['kind']:10s} {len(relay['rules'])} reglas · default {relay['default']['type']}")
    print(f"      {len(expected)} decisiones de referencia · "
          f"config.json {os.path.getsize(os.path.join(out_dir, 'config.json'))} B")
    shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
