#!/usr/bin/env python3
"""How often a 24 h rain is expected: IDEAM's own maps, cut to the Tolima and its surroundings -> data/lluvia-retorno.json

Source: IDEAM, «Lluvias máximas absolutas en 24 horas» for return periods of 10, 20, 30, 40, 50 and 100 years, period 1981-2010
(visualizador.ideam.gov.co, service Clima_Analisis_Climatico, layers 24 to 29). IDEAM publishes a class of 50 mm, not an exact figure,
and gives no value above 200 mm: the page (lluvia-retorno.js) only says what those classes allow. Nothing is calculated here: the
polygons are cut to the box and their outline simplified by at most 0.001° (about 110 m).

Output: {"fuente","periodo","consultado","caja":[W,S,E,N],"mapas":[{"t":10,"zonas":[[low,high|null,[[ring],…]],…]},…]}; a ring is
[lon,lat,lon,lat,…] in thousandths of a degree; all rings of a zone together, holes too (even-odd rule).
Usage: python3 tools/lluvia_retorno.py data/lluvia-retorno.json      (needs shapely)"""
import datetime as dt, json, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from shapely import make_valid
from shapely.geometry import box, shape
from shapely.ops import unary_union

URL = "https://visualizador.ideam.gov.co/gisserver/rest/services/Clima_Analisis_Climatico/MapServer/"
CAPAS = {10: 24, 20: 25, 30: 26, 40: 27, 50: 28, 100: 29}
CAJA = (-76.6, 2.5, -74.0, 5.8)


def pedir(u):
    for k in range(4):
        try:
            with urllib.request.urlopen(u, timeout=60) as r:
                return json.load(r)
        except OSError:
            if k == 3:
                raise
            time.sleep(3 * (k + 1))


def anillos(g):
    ps = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1e-6]
    return [[round(1000 * v) for x, y in r.coords[:-1] for v in (x, y)] for p in ps for r in (p.exterior, *p.interiors)]


def mapa(t):
    capa = URL + str(CAPAS[t])
    nombre = pedir(capa + "?f=json")["name"]
    if f"Retorno {t} a" not in nombre or "24 horas" not in nombre:
        raise SystemExit(f"IDEAM changed layer {CAPAS[t]}: {nombre}")
    q = {"geometry": ",".join(map(str, CAJA)), "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326, "outFields": "rango",
         "geometryPrecision": 5, "f": "geojson"}
    zonas, caja = {}, box(*CAJA)
    for f in pedir(capa + "/query?" + urllib.parse.urlencode(q))["features"]:
        n = [int(x) for x in re.findall(r"\d+", f["properties"]["rango"])]
        zonas.setdefault((n[0], n[1] if len(n) > 1 else None), []).append(make_valid(shape(f["geometry"])).intersection(caja))
    zonas = {k: unary_union(v) for k, v in zonas.items()}
    print(t, nombre, {k: f"{100 * g.area / caja.area:.1f} %" for k, g in zonas.items()}, "total", f"{100 * sum(g.area for g in zonas.values()) / caja.area:.2f} %")
    return {"t": t, "zonas": [[a, b, r] for (a, b), g in sorted(zonas.items()) if (r := anillos(g.simplify(.001)))]}


if __name__ == "__main__":
    with ThreadPoolExecutor(3) as p:
        m = list(p.map(mapa, CAPAS))
    d = {"fuente": "IDEAM, Lluvias máximas absolutas en 24 horas por periodo de retorno", "periodo": "1981-2010", "consultado": dt.date.today().isoformat(), "caja": CAJA, "mapas": m}
    open(sys.argv[1], "w").write(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
