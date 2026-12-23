#!/usr/bin/env python3
"""Lluvia de los 90 días antes de cada incendio de Simulación, en bloques de 10 días: data/simulacion/<evento>/lluvia.json

CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB; satélite infrarrojo + estaciones). Cada celda pesa según las hectáreas
que se quemaron en ella (llegada.webp), así la lluvia es la del terreno quemado y no la de un cuadro. Para comparar, el promedio
de los mismos 10 días entre 1991 y 2020. No se corrige ni se rellena nada: un día sin dato deja el bloque sin valor.

Se pide a la biblioteca de datos de IRI (Columbia), que entrega solo el recuadro, igual que tools/chirps_historico.py.
No se puede leer desde la página, así que corre en GitHub Actions (simulacion-lluvia.yml).
Uso: python3 tools/simulacion_lluvia.py        (necesita numpy, pillow, scipy)
"""
import datetime as dt, io, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.io import netcdf_file

RAIZ = Path(__file__).resolve().parent.parent / "data/simulacion"
IRI = "https://iridl.ldeo.columbia.edu/SOURCES/.UCSB/.CHIRPS/.v2p0/.daily-improved/.global/.0p05/.prcp/"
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
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (compatible; open-data-script)"}), timeout=120) as r: return r.read()
        except Exception as e:  # noqa: BLE001
            if i == 2: print("sin dato", u, e, file=sys.stderr, flush=True); return None
            time.sleep(8 * (i + 1))


def recorte(d0, d1, c0, c1, r0, r1):
    """{día: {celda: mm}} del recuadro, en netCDF cortado por el servidor de IRI"""
    q = f"T/({d0.day} {d0:%b %Y})/({d1.day} {d1:%b %Y})/RANGEEDGES/X/{(c0 + .5) * G - 180:.3f}/{(c1 + .5) * G - 180:.3f}/RANGEEDGES/Y/{50 - (r1 + .5) * G:.3f}/{50 - (r0 + .5) * G:.3f}/RANGEEDGES/data.nc"
    z = baja(IRI + urllib.parse.quote(q, safe="/()"))
    if z is None: return {}
    n = netcdf_file(io.BytesIO(z), mmap=False); v = n.variables; p = v[next(k for k in v if k.lower().startswith("prcp"))]
    if tuple(p.dimensions) != ("T", "Y", "X"): sys.exit(f"dimensiones inesperadas: {p.dimensions}")
    u = v["T"].units; u = u.decode() if isinstance(u, bytes) else u; m = re.match(r"days since (\d{4})-(\d\d)-(\d\d)", u)
    if m: dias = [dt.date(*map(int, m.groups())) + dt.timedelta(int(np.floor(t))) for t in v["T"].data]
    elif u == "julian_day": dias = [dt.date.fromordinal(int(np.floor(t)) - 1721425) for t in v["T"].data]
    else: sys.exit(f"unidad de tiempo inesperada: {u}")
    a = np.array(p.data, float); a[~np.isfinite(a)] = -1
    cel = [[(int((x + 180) // G), int((50 - y) // G)) for x in v["X"].data.astype(float)] for y in v["Y"].data.astype(float)]
    return {d: {cel[j][i]: a[k, j, i] for j in range(a.shape[1]) for i in range(a.shape[2])} for k, d in enumerate(dias)}


def periodo(d0, d1, P):
    """{día: lluvia} entre dos fechas; None si al día le falta alguna celda"""
    X = recorte(d0, d1, min(c for c, _ in P), max(c for c, _ in P), min(r for _, r in P), max(r for _, r in P)); o = {}
    for n in range((d1 - d0).days + 1):
        d = d0 + dt.timedelta(n); v = [X.get(d, {}).get(k, -1) for k in P]
        o[d] = None if min(v) < 0 else sum(x * w for x, w in zip(v, P.values()))
    return o


def main():
    for ev, (ini, mun) in EVENTOS.items():
        P = pesos(ev, mun); B = {}
        for a in [ini.year, *range(1991, 2021)]:
            d0 = dt.date(a, ini.month, ini.day); V = periodo(d0 - dt.timedelta(90), d0 - dt.timedelta(1), P)
            v = [V[d0 - dt.timedelta(90 - k)] for k in range(90)]
            B[a] = [None if None in v[i:i + 10] else sum(v[i:i + 10]) for i in range(0, 90, 10)]; print(ev, a, B[a], flush=True)
            if a == ini.year and None in B[a]: break
        if None in B[ini.year]: print("faltan días del año del incendio: no se escribe", file=sys.stderr); continue
        ref = [[B[a][i] for a in range(1991, 2021) if B[a][i] is not None] for i in range(9)]
        print(ev, len(P), "celdas", B[ini.year], [len(x) for x in ref])
        if min(map(len, ref)) < 28: print("incompleto: no se escribe", file=sys.stderr); continue
        o = {"fuente": "CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB)", "ini": ini.isoformat(), "zona": mun, "celdas": len(P), "mm": [round(x, 1) for x in B[ini.year]],
             "normal": [round(sum(x) / len(x), 1) for x in ref], "total": round(sum(B[ini.year]), 1), "normal_total": round(sum(sum(x) / len(x) for x in ref), 1),
             "anios": sorted(round(sum(B[a]), 1) for a in range(1991, 2021) if None not in B[a])}
        (RAIZ / ev / "lluvia.json").write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n"); print(o)


main()
