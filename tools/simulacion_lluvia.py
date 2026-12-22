#!/usr/bin/env python3
"""Lluvia de los 90 días antes de cada incendio de Simulación, en bloques de 10 días: data/simulacion/<evento>/lluvia.json

CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB; satélite infrarrojo + estaciones). Cada celda pesa según las hectáreas
que se quemaron en ella (llegada.webp), así la lluvia es la del terreno quemado y no la de un cuadro. Para comparar, el promedio
de los mismos 10 días entre 1991 y 2020. No se corrige ni se rellena nada: un día sin dato deja el bloque sin valor.

El servidor de CHIRPS no se puede leer desde la página, así que corre en GitHub Actions (simulacion-lluvia.yml).
Uso: python3 tools/simulacion_lluvia.py        (necesita numpy, pillow, rasterio)
"""
import datetime as dt, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import numpy as np
import rasterio
import rasterio.windows
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent / "data/simulacion"
BASE = "https://data.chc.ucsb.edu/products/CHIRPS-2.0/global_daily/"
R, G = 20037508.342789244, 0.05
# evento: primer día de fuego y qué incendios cuentan (None = todos)
EVENTOS = {"natagaima-2024": (dt.date(2024, 9, 10), None),
           "san-luis-2026": (dt.date(2026, 8, 10), "San Luis")}


def pesos(ev, mun):
    """{(columna, fila) de la celda de CHIRPS: hectáreas quemadas}"""
    J = json.loads((RAIZ / ev / "evento.json").read_text()); A = np.asarray(Image.open(RAIZ / ev / "llegada.webp").convert("RGB")).astype(int); P = {}
    for f in J["fuegos"]:
        if mun and f["lug"][1] != mun: continue
        x, y = f["at"]; q = A[y:y + f["h"], x:x + f["w"]]; j, i = np.nonzero(q[..., 0] * 256 + q[..., 1])
        lon = (f["esq"][0] + (i + .5) * f["res"]) / R * 180
        lat = np.degrees(2 * np.arctan(np.exp((f["esq"][1] - (j + .5) * f["res"]) / R * np.pi)) - np.pi / 2)
        for c, r in zip(np.floor((lon + 180) / G).astype(int), np.floor((50 - lat) / G).astype(int)): P[(int(c), int(r))] = P.get((int(c), int(r)), 0) + 1
        # todos los píxeles miden 20 × 20 m, así que cuentan igual
    s = sum(P.values()); return {k: v / s for k, v in P.items()}


def dia(d, pp):
    """Lluvia de un día para varios eventos con una sola lectura del archivo. pp = {evento: pesos}"""
    K = [k for P in pp.values() for k in P]; c0, c1 = min(c for c, _ in K), max(c for c, _ in K); r0, r1 = min(r for _, r in K), max(r for _, r in K)
    u = f"{BASE}cogs/p05/{d.year}/chirps-v2.0.{d:%Y.%m.%d}.cog"
    for i in range(4):
        try:
            with rasterio.Env(**GDAL), rasterio.open("/vsicurl/" + u) as s:
                b = s.bounds; a = s.read(1, window=rasterio.windows.Window(c0 - round((b.left + 180) / G), r0 - round((50 - b.top) / G), c1 - c0 + 1, r1 - r0 + 1))
            o = {}
            for ev, P in pp.items():
                v = np.array([a[r - r0, c - c0] for c, r in P], float); o[ev] = None if (v < 0).any() else float(v @ np.array(list(P.values())))
            return o
        except Exception as e:  # noqa: BLE001
            if i == 3: print("sin dato", d, e, file=sys.stderr, flush=True); return dict.fromkeys(pp)
            time.sleep(3 * (i + 1))


GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".cog,.tif", GDAL_HTTP_TIMEOUT=60, GDAL_HTTP_MAX_RETRY=3, GDAL_INGESTED_BYTES_AT_OPEN=65536)


def main():
    PP = {ev: pesos(ev, mun) for ev, (_, mun) in EVENTOS.items()}
    # los 90 días de los dos eventos se cruzan casi todos: cada archivo se lee una sola vez
    pide = {}
    for ev, (ini, _) in EVENTOS.items():
        for a in [ini.year, *range(1991, 2021)]:
            for k in range(1, 91): pide.setdefault(dt.date(a, ini.month, ini.day) - dt.timedelta(k), []).append(ev)
    V, t0 = {}, time.time()
    with ThreadPoolExecutor(24) as ex:
        F = {ex.submit(dia, d, {e: PP[e] for e in evs}): d for d, evs in sorted(pide.items(), reverse=True)}
        for n, f in enumerate(as_completed(F), 1):
            V[F[f]] = f.result()
            if n % 100 == 0: print(n, "de", len(F), "días,", round(time.time() - t0), "s", flush=True)
    for ev, (ini, mun) in EVENTOS.items():
        def bloques(a):
            v = [V[dt.date(a, ini.month, ini.day) - dt.timedelta(90 - k)][ev] for k in range(90)]
            return [None if None in v[i:i + 10] else sum(v[i:i + 10]) for i in range(0, 90, 10)]
        B = {a: bloques(a) for a in [ini.year, *range(1991, 2021)]}; P = PP[ev]
        ref = [[B[a][i] for a in range(1991, 2021) if B[a][i] is not None] for i in range(9)]
        print(ev, len(P), "celdas", B[ini.year], [len(x) for x in ref])
        if None in B[ini.year] or min(map(len, ref)) < 28: print("incompleto: no se escribe", file=sys.stderr); continue
        o = {"fuente": "CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB)", "ini": ini.isoformat(), "zona": mun, "celdas": len(P), "mm": [round(x, 1) for x in B[ini.year]],
             "normal": [round(sum(x) / len(x), 1) for x in ref], "total": round(sum(B[ini.year]), 1), "normal_total": round(sum(sum(x) / len(x) for x in ref), 1),
             "anios": sorted(round(sum(B[a]), 1) for a in range(1991, 2021) if None not in B[a])}
        (RAIZ / ev / "lluvia.json").write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n"); print(o)


main()
