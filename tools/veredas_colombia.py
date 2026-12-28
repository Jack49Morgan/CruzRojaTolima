#!/usr/bin/env python3
"""Veredas of all Colombia for 🇨🇴 Situación Colombia (Importar > Veredas): one file per departamento, data/colombia/veredas-XX.json.
Source: DANE, CRVeredas 2024. The shapefile is 260 MB, so it is simplified first, with mapshaper:
  mapshaper-xl shp_CRVeredas_2024.shp encoding=utf8 -filter 'DPTOMPIO != null' -filter-fields DPTOMPIO,NOMBRE_VER,COD_DPTO \
    -simplify 4% keep-shapes -o ver.geojson precision=0.0001
  python3 tools/veredas_colombia.py ver.geojson
Format: {"52835": [[name, [[ring, ...], ...]], ...]}, each ring an encoded polyline (lat, lon) of 1e-4 degrees, not closed."""
import collections, json, os, sys

def codifica(anillo):
    o, y0, x0 = [], 0, 0
    for x, y in anillo[:-1]:
        X, Y = round(x * 1e4), round(y * 1e4)
        for v in (Y - y0, X - x0):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32: o.append(chr((v & 31 | 32) + 63)); v >>= 5
            o.append(chr(v + 63))
        y0, x0 = Y, X
    return "".join(o)

d = json.load(open(sys.argv[1], encoding="utf8")); deps = collections.defaultdict(lambda: collections.defaultdict(list))
for f in d["features"]:
    p, g = f["properties"], f["geometry"]
    if not g: continue
    cs = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    deps[p["DPTOMPIO"][:2]][p["DPTOMPIO"]].append([(p["NOMBRE_VER"] or "").strip(), [[codifica(r) for r in c] for c in cs]])
os.makedirs("data/colombia", exist_ok=True)
for k, m in sorted(deps.items()):
    with open(f"data/colombia/veredas-{k}.json", "w", encoding="utf8") as s: json.dump(m, s, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
print(len(d["features"]), "veredas,", len(deps), "departamentos,", sum(len(m) for m in deps.values()), "municipios")
