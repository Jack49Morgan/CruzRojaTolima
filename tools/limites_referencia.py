#!/usr/bin/env python3
"""Writes tools/limites-referencia.json: control points of every vereda taken from the DANE shapefile itself, which
tools/revisar_limites.mjs compares with the outlines the pages draw. Run it only when the DANE layer changes, after
tools/veredas_cr.py. It first compares every outline with the original along its whole length, and stops if one is more
than MAX metres away.
Usage: python3 -I tools/limites_referencia.py <shp_CRVeredas.shp>        (pip install pyshp shapely numpy)
Then:  node tools/revisar_limites.mjs --actualizar"""
import collections, json, math, os, re, sys, unicodedata
import numpy as np, shapefile, shapely
from shapely.geometry import MultiPolygon, Polygon, shape

MAX, PUNTOS = 30, 12
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
V = json.loads(re.search(r"^const INC_VEREDAS = (.*?);?[ \t]*$", open(os.path.join(ROOT, "veredas.js"), encoding="utf8").read(), re.M)[1])
key = lambda s: re.sub(r"[^A-Z0-9]", "", unicodedata.normalize("NFD", s.upper()).encode("ascii", "ignore").decode())
MUN = {"MARIQUITA": "SANSEBASTIANDEMARIQUITA", "ARMEROGUAYABAL": "ARMERO"}
mk = lambda s: MUN.get(key(s), key(s))

def dec(s):
    out, i, x, y = [], 0, 0, 0
    def nx():
        nonlocal i
        r = sh = 0
        while True:
            b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
            if b < 32: break
        return ~(r >> 1) if r & 1 else r >> 1
    while i < len(s): y += nx(); x += nx(); out.append((x / 1e4, y / 1e4))
    return out
K = math.cos(math.radians(4.2)) * 111195
metros = lambda g: shapely.transform(g, lambda c: c * [K, 110600])

orig = collections.defaultdict(list)
with shapefile.Reader(sys.argv[1], encoding="utf8") as sf:
    for i, rec in enumerate(sf.iterRecords(fields=["COD_DPTO", "NOMB_MPIO", "NOMBRE_VER"])):
        r = rec.as_dict()
        if r["COD_DPTO"].strip() == "73": orig[mk(r["NOMB_MPIO"]), key(r["NOMBRE_VER"])].append(shape(sf.shape(i).__geo_interface__))
assert sum(map(len, orig.values())) == len(V["f"]), "different number of veredas"
out, peor = [], (0, "")
for m, n, polys in V["f"]:
    g = shapely.make_valid(MultiPolygon([Polygon(dec(p[0]), [dec(h) for h in p[1:]]) for p in polys]))
    cand = orig[mk(V["m"][m]), key(n)]
    k = min(range(len(cand)), key=lambda j: cand[j].distance(g) - cand[j].intersection(g).area); o = cand.pop(k)
    d = shapely.hausdorff_distance(shapely.segmentize(metros(g).boundary, 10), shapely.segmentize(metros(o).boundary, 10))
    peor = max(peor, (d, f"{n} ({V['m'][m]})"))
    if d > MAX: sys.exit(f"{n} ({V['m'][m]}): {d:.0f} m away from the original")
    b = max((o.boundary.geoms if hasattr(o.boundary, "geoms") else [o.boundary]), key=lambda l: l.length)
    out.append([V["m"][m], n, round(metros(o).area / 1e4, 1), [round(v, 5) for v in o.bounds],
                [[round(c, 5) for c in b.interpolate(i / PUNTOS, normalized=True).coords[0]] for i in range(PUNTOS)]])
print(f"{len(out)} veredas compared with the original along their whole outline; largest gap {peor[0]:.1f} m: {peor[1]}")
p = os.path.join(ROOT, "tools", "limites-referencia.json")
ref = json.load(open(p, encoding="utf8")) if os.path.exists(p) else {"huellas": {}}
ref = {"fuente": "DANE, CRVeredas 2024 (Tolima)", "nota": "veredas: municipio, nombre, area in ha, [w, s, e, n], control points [lon, lat] on the original outline",
       "huellas": ref["huellas"], "veredas": out}
open(p, "w", encoding="utf8").write(json.dumps(ref, ensure_ascii=False, separators=(",", ":")).replace('"veredas":[[', '"veredas":[\n[').replace("]]],[", "]]],\n["))
