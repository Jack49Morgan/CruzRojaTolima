#!/usr/bin/env python3
"""Lluvia de los 90 días antes de cada incendio de Simulación, en bloques de 10 días: data/simulacion/<evento>/lluvia.json

CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB; satélite infrarrojo + estaciones). Cada celda pesa según las hectáreas
que se quemaron en ella (llegada.webp), así la lluvia es la del terreno quemado y no la de un cuadro. Para comparar, el promedio
de los mismos 10 días entre 1991 y 2020. No se corrige ni se rellena nada: un día sin dato deja el bloque sin valor.

Los años viejos se piden a NOAA CoastWatch (ERDDAP), que tiene el mismo CHIRPS y entrega solo el recuadro; lo reciente, a UCSB.
Los servidores no se pueden leer desde la página, así que corre en GitHub Actions (simulacion-lluvia.yml).
Uso: python3 tools/simulacion_lluvia.py        (necesita numpy, pillow, rasterio)
"""
import datetime as dt, gzip, json, sys, time, urllib.parse, urllib.request
from pathlib import Path
import numpy as np
import rasterio
import rasterio.windows
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent / "data/simulacion"
UCSB = "https://data.chc.ucsb.edu/products/CHIRPS-2.0/global_daily/tifs/p05/"
ERDDAP = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/chirps20GlobalDailyP05.csv?"      # el mismo CHIRPS, servido por NOAA CoastWatch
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


def baja(u):
    for i in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (compatible; open-data-script)"}), timeout=180) as r: return r.read()
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", 0) == 404 or i == 4: print("sin dato", u[:160], e, file=sys.stderr, flush=True); return None
            time.sleep(8 * (i + 1))


def periodo(d0, d1, P):
    """{día: lluvia} entre dos fechas. ERDDAP corta el recuadro en su servidor; un día que no tenga se lee del archivo original de UCSB."""
    c0, c1 = min(c for c, _ in P), max(c for c, _ in P); r0, r1 = min(r for _, r in P), max(r for _, r in P); X = {}
    q = f"precip[({d0}T00:00:00Z):1:({d1}T00:00:00Z)][({50 - (r1 + .5) * G:.3f}):1:({50 - (r0 + .5) * G:.3f})][({(c0 + .5) * G - 180:.3f}):1:({(c1 + .5) * G - 180:.3f})]"
    if d1 <= dt.date(2026, 5, 31):  # la copia de ERDDAP va atrasada varios meses
        t = baja(ERDDAP + urllib.parse.quote(q, safe="():,"))
        for l in (t or b"").decode().splitlines()[2:]:
            f, la, lo, v = l.split(","); X.setdefault(dt.date.fromisoformat(f[:10]), {})[(int((float(lo) + 180) // G), int((50 - float(la)) // G))] = float(v) if v != "NaN" else -1
    o = {}
    for n in range((d1 - d0).days + 1):
        d = d0 + dt.timedelta(n)
        if d not in X:
            z = baja(f"{UCSB}{d.year}/chirps-v2.0.{d:%Y.%m.%d}.tif.gz")
            if z is None: o[d] = None; continue
            with rasterio.MemoryFile(gzip.decompress(z)) as m, m.open() as s:
                b = s.bounds; cc, rr = c0 - round((b.left + 180) / G), r0 - round((50 - b.top) / G)
                a = s.read(1, window=rasterio.windows.Window(cc, rr, c1 - c0 + 1, r1 - r0 + 1))
            X[d] = {k: float(a[k[1] - r0, k[0] - c0]) for k in P}
        v = [X[d].get(k, -1) for k in P]; o[d] = None if min(v) < 0 else sum(x * w for x, w in zip(v, P.values()))
    return o


def main():
    for ev, (ini, mun) in EVENTOS.items():
        P = pesos(ev, mun); B = {}
        for a in [ini.year, *range(1991, 2021)]:
            d0 = dt.date(a, ini.month, ini.day); V = periodo(d0 - dt.timedelta(90), d0 - dt.timedelta(1), P)
            v = [V[d0 - dt.timedelta(90 - k)] for k in range(90)]
            B[a] = [None if None in v[i:i + 10] else sum(v[i:i + 10]) for i in range(0, 90, 10)]; print(ev, a, B[a], flush=True)
        ref = [[B[a][i] for a in range(1991, 2021) if B[a][i] is not None] for i in range(9)]
        print(ev, len(P), "celdas", B[ini.year], [len(x) for x in ref])
        if None in B[ini.year] or min(map(len, ref)) < 28: print("incompleto: no se escribe", file=sys.stderr); continue
        o = {"fuente": "CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB)", "ini": ini.isoformat(), "zona": mun, "celdas": len(P), "mm": [round(x, 1) for x in B[ini.year]],
             "normal": [round(sum(x) / len(x), 1) for x in ref], "total": round(sum(B[ini.year]), 1), "normal_total": round(sum(sum(x) / len(x) for x in ref), 1),
             "anios": sorted(round(sum(B[a]), 1) for a in range(1991, 2021) if None not in B[a])}
        (RAIZ / ev / "lluvia.json").write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n"); print(o)


main()
