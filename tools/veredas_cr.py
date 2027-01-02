# Replaces the veredas of the whole system with those of a DANE CRVeredas shapefile (built with CRVeredas 2024).
# Updates, in this order:
#   veredas.js                    INC_VEREDAS (m municipios, f veredas, mb municipal borders), the only copy the pages draw from
#   index.html                    VPOP (GHS-POP 2025 per vereda)
#   data/analisis/limites.json    v, vp, vm
#   data/analisis/edif, resumen   vereda of each building, its people, totals per vereda / municipio / cell
#   data/poblacion-urbana.json    town population: cells now inside a vereda leave, the rest is scaled to the new remainder
# Names already in use keep their spelling, and a vereda that was already there keeps its position in the list: the
# buildings of Análisis point to that position, and saved events and shared maps to the name.
# Outlines: no line of the original is more than about 26 m from the published one (20 m of simplification plus the rounding
# to 1e-4 degrees). Afterwards run tools/revisar_limites.mjs --actualizar with the same shapefile, which checks it.
# Usage: python3 -I tools/veredas_cr.py <shp_CRVeredas.shp> <folder with ghspop_2025_tolima_100m_54009.tif> <mapshaper binary> <temp folder>
#   (the .dbf and .shx go next to the .shp; the GHS-POP file is on the ghs-raw branch; pip install pyshp shapely numpy pillow tifffile imagecodecs)
import sys, os, json, re, math, subprocess, unicodedata, collections
import numpy as np, shapefile, shapely, tifffile
from shapely.geometry import shape, Polygon, MultiPolygon
from PIL import Image, ImageDraw

SHP, GHS, MAPSHAPER, TMP = sys.argv[1:5]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
P = lambda *a: os.path.join(ROOT, *a)
html = open(P("index.html"), encoding="utf8").read()
def const(name): return json.loads(re.search(r"^const " + name + r" = (.*?);?[ \t]*$", html, re.M)[1])
VMUN = {"San Sebastián de Mariquita": "Mariquita", "Armero": "Armero (Guayabal)"}   # name in the layer -> name in SAT
OLD = json.loads(re.search(r"^const INC_VEREDAS = (.*?);?[ \t]*$", open(P("veredas.js"), encoding="utf8").read(), re.M)[1])
OLD["m"] = [{b: a for a, b in VMUN.items()}.get(m, m) for m in OLD["m"]]
OLDPOP, MUNPOP, GEO = const("VPOP"), const("MUNPOP"), const("TOLIMA_GEO")
MUNS = [f["properties"]["n"] for f in GEO["mun"]["features"]]
key = lambda s: re.sub(r"[^A-Z0-9]", "", unicodedata.normalize("NFD", s.upper()).encode("ascii", "ignore").decode())

def dec(s):
    out, i, x, y = [], 0, 0, 0
    def nx():
        nonlocal i
        r = sh = 0
        while True:
            b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
            if b < 32: break
        return ~(r >> 1) if r & 1 else r >> 1
    while i < len(s):
        y += nx(); x += nx(); out.append((x / 1e4, y / 1e4))
    return out
def enc(ring):   # encoded polyline, 1e-4 degrees, lat first, closed like the source
    pts = [(round(y * 1e4), round(x * 1e4)) for x, y in ring]
    out, a, b = [], 0, 0
    for p, q in pts:
        for v in (p - a, q - b):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 32: out.append(chr((32 | (v & 31)) + 63)); v >>= 5
            out.append(chr(v + 63))
        a, b = p, q
    return "".join(out)
polys = lambda g: [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
def geom(ps): return shapely.make_valid(MultiPolygon([Polygon(dec(r[0]), [dec(h) for h in r[1:]]) for r in ps]))
def titulo(s):
    s = " ".join(w.capitalize() for w in s.split())
    return re.sub(r"(?<= )(De|Del|La|Las|El|Los|Y)(?= )", lambda m: m[0].lower(), s)

# ---- Tolima out of the national layer, simplified with shared borders (at most 20 m away from the original line)
full, simp, mun = (os.path.join(TMP, n) for n in ("veredas-full.geojson", "veredas-simp.geojson", "veredas-mun.geojson"))
mk = {key(m): i for i, m in enumerate(OLD["m"])}
rows, feats = [], []
with shapefile.Reader(SHP, encoding="utf8") as sf:
    campos = [f[0] for f in sf.fields if f[0] != "DeletionFlag"]
    for i, rec in enumerate(sf.iterRecords(fields=["COD_DPTO", "NOMB_MPIO", "NOMBRE_VER", "CODIGO_VER"])):
        r = rec.as_dict()
        if r["COD_DPTO"].strip() != "73": continue
        m = mk[key(r["NOMB_MPIO"])]
        feats.append({"type": "Feature", "properties": {"i": len(rows), "m": m}, "geometry": sf.shape(i).__geo_interface__})
        rows.append((m, r["NOMBRE_VER"].strip()))
json.dump({"type": "FeatureCollection", "features": feats}, open(full, "w"))
run = lambda *a: subprocess.run([MAPSHAPER, *a], check=True)
run(full, "-simplify", "dp", "interval=20", "keep-shapes", "-o", "precision=0.0001", simp)
run(simp, "-dissolve", "m", "-o", "precision=0.0001", mun)
S = {f["properties"]["i"]: f["geometry"] for f in json.load(open(simp))["features"]}
assert len(S) == len(rows)

# ---- match with the current list: same municipio, most shared area
oldg = [geom(f[2]) for f in OLD["f"]]
newg = [shapely.make_valid(shape(S[i])) for i in range(len(rows))]
tree, par = shapely.STRtree(oldg), []
for i, g in enumerate(newg):
    for j in tree.query(g):
        if OLD["f"][j][0] == rows[i][0]:
            a = shapely.area(shapely.intersection(g, oldg[j]))
            if a > 0.4 * min(g.area, oldg[j].area): par.append((a / shapely.union(g, oldg[j]).area, i, int(j)))
slot, of_new = {}, {}
for u, i, j in sorted(par, reverse=True):
    if i not in of_new and j not in slot: slot[j] = i; of_new[i] = j
def name(i):
    m, n = rows[i]
    if i in of_new and key(OLD["f"][of_new[i]][1]) == key(n): return OLD["f"][of_new[i]][1]
    return titulo(n)
nuevas = [i for i in range(len(rows)) if i not in of_new]
libres = [j for j in range(len(OLD["f"])) if j not in slot]
print("veredas", len(OLD["f"]), "->", len(rows), "| new:", [name(i) for i in nuevas], "| gone:", [OLD["f"][j][1] for j in libres],
      "| renamed:", [(OLD["f"][j][1], name(i)) for i, j in of_new.items() if OLD["f"][j][1] != name(i)])
# a free position is taken by a new vereda, so nobody else moves; the others go at the end
for j in libres:
    if nuevas: slot[j] = nuevas.pop(0)
order = [slot[j] for j in sorted(slot)] + nuevas
if len(slot) < len(OLD["f"]): print("note: positions moved; every building gets its vereda again below")
f = [[rows[i][0], name(i), [[enc(r) for r in p] for p in polys(S[i])]] for i in order]
mb = sorted([[x["properties"]["m"], [enc(p[0]) for p in polys(x["geometry"])]] for x in json.load(open(mun))["features"]])
VER = {"m": OLD["m"], "f": f, "mb": mb}

# ---- GHS-POP 2025 per vereda (as in tools/ghspop_zonal.py)
def moll(lon, lat):
    phi = math.radians(lat); t = phi
    for _ in range(30):
        dt = (2 * t + math.sin(2 * t) - math.pi * math.sin(phi)) / (2 + 2 * math.cos(2 * t)); t -= dt
        if abs(dt) < 1e-12: break
    R = 6378137.0
    return R * 2 * math.sqrt(2) / math.pi * math.radians(lon) * math.cos(t), R * math.sqrt(2) * math.sin(t)
def pix(p): x, y = moll(*p); return (x + 7650000) / 100, (700000 - y) / 100
pop = tifffile.imread(os.path.join(GHS, "ghspop_2025_tolima_100m_54009.tif")).astype("float64"); pop[pop < 0] = 0
def zonal(fs):
    im = Image.new("I", pop.shape[::-1], 0); dr = ImageDraw.Draw(im)
    for k, (_, _, ps) in enumerate(fs, 1):
        for r in ps: dr.polygon([pix(p) for p in dec(r[0])], fill=k)
        for r in ps:
            for h in r[1:]: dr.polygon([pix(p) for p in dec(h)], fill=0)
    return [round(v) for v in np.bincount(np.array(im).ravel(), weights=pop.ravel(), minlength=len(fs) + 1)[1:]]
chk = zonal(OLD["f"]); print("GHS check, current veredas:", sum(chk), "embedded", sum(OLDPOP), "| different:", sum(a != b for a, b in zip(chk, OLDPOP)))
VPOP = zonal(f)
print("people in veredas", sum(OLDPOP), "->", sum(VPOP))

J = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
def put(src, name, val):
    out, n = re.subn(r"^(const " + name + r" = ).*?(;?[ \t]*)$", lambda m: m[1] + J(val) + m[2], src, count=1, flags=re.M)
    assert n == 1; return out
open(P("index.html"), "w", encoding="utf8").write(put(html, "VPOP", VPOP))
js = open(P("veredas.js"), encoding="utf8").read()
open(P("veredas.js"), "w", encoding="utf8").write(put(js, "INC_VEREDAS", {**VER, "m": [VMUN.get(m, m) for m in VER["m"]]}))

# ---- Análisis: buildings
A = lambda *a: P("data", "analisis", *a)
lim, res = json.load(open(A("limites.json"), encoding="utf8")), json.load(open(A("resumen.json"), encoding="utf8"))
T = {t: json.load(open(A("edif", t + ".json"))) for t in res["teselas"]}
B = [(b, t) for t in res["teselas"] for b in T[t]["b"]]
org = {t: [int(v) * 50000 for v in t.split("_")] for t in res["teselas"]}
lat = np.array([(org[t][0] + b[0]) / 1e6 for b, t in B]); lon = np.array([(org[t][1] + b[1]) / 1e6 for b, t in B])
area = np.array([b[2] for b, _ in B], float); bm = np.array([b[4] for b, _ in B]); bm0 = bm.copy(); bv0 = np.array([b[5] for b, _ in B]); pob0 = np.array([b[3] for b, _ in B]) / 10
g = [geom(x[2]) for x in f]
bv = np.full(len(B), -1); q, z = shapely.STRtree(g).query(shapely.points(lon, lat), predicate="within"); bv[q] = z
vm = np.array([MUNS.index(VMUN.get(VER["m"][x[0]], VER["m"][x[0]])) for x in f])
bm[bv >= 0] = vm[bv[bv >= 0]]
va = np.bincount(bv[bv >= 0], weights=area[bv >= 0], minlength=len(f))
inv = bv >= 0; pob = np.zeros(len(B)); pob[inv] = np.array(VPOP)[bv[inv]] * area[inv] / np.maximum(va[bv[inv]], 1e-9)
ua = np.bincount(bm[~inv], weights=area[~inv], minlength=len(MUNS)); vs = np.bincount(vm, weights=VPOP, minlength=len(MUNS))
up = np.array([max(MUNPOP[n][2] - vs[i], 0) for i, n in enumerate(MUNS)]); pob[~inv] = up[bm[~inv]] * area[~inv] / np.maximum(ua[bm[~inv]], 1e-9)
# roof areas are rounded in the tiles: where a vereda or town keeps its buildings and its people, keep the figures as they are
grp = np.where(inv, bv, len(f) + bm); G = len(f) + len(MUNS); quedo = bv == bv0
n1, n0 = (np.bincount(grp[quedo], weights=x[quedo], minlength=G) for x in (pob, pob0))
igual = np.abs(n1 - n0) <= np.maximum(1, 0.0005 * n0)
same = quedo & igual[grp]; pob[same] = pob0[same]
print("buildings", len(B), "| other vereda:", int((bv != bv0).sum()), "| people changed:", int((~same).sum()), "| people", round(pob0.sum()), "->", round(pob.sum()))
tocada = set()
for k, (b, t) in enumerate(B):
    n = [round(pob[k] * 10), int(bm[k]), int(bv[k])]
    if b[3:6] != n: b[3:6] = n; tocada.add(t)
for t in tocada: open(A("edif", t + ".json"), "w").write(json.dumps(T[t], separators=(",", ":")))
def tot(a, n):
    c, r, p = (np.bincount(a[a >= 0], weights=w[a >= 0], minlength=n) for w in (np.ones(len(B)), area, pob)); return [[int(x), round(y), round(z)] for x, y, z in zip(c, r, p)]
# totals: only the veredas and municipios with a change get new figures (the others keep theirs, made from unrounded roof areas)
tv, tm = tot(bv, len(f)), tot(bm, len(MUNS))
cv = {int(v) for k in np.nonzero(bv != bv0)[0] for v in (bv[k], bv0[k])} | {i for i in range(len(f)) if not igual[i]}
cm_ = {int(v) for k in np.nonzero(bm != bm0)[0] for v in (bm[k], bm0[k])}
res["tv"] = [tv[i] if i in cv or i >= len(res["tv"]) else res["tv"][i] for i in range(len(f))]
res["tm"] = [tm[i] if i in cm_ else x for i, x in enumerate(res["tm"])]
cel = collections.defaultdict(float); dirty = set()
for k in range(len(B)):
    c = (math.floor(lat[k] * 100), math.floor(lon[k] * 100)); cel[c] += pob[k]
    if not same[k]: dirty.add(c)
for c in res["c"]:
    if (c[0], c[1]) in dirty: c[4] = round(cel[(c[0], c[1])], 1)
open(A("resumen.json"), "w", encoding="utf8").write(J(res))
lim.update(v=f, vp=VPOP, vm=VER["m"], fuente="DANE (municipios; veredas CRVeredas 2024); población GHS-POP 2025 (JRC)")
open(A("limites.json"), "w", encoding="utf8").write(J(lim))
print("tiles rewritten", len(tocada), "of", len(T))

# ---- town population (Medir > Área): people outside the veredas
urb = json.load(open(P("data", "poblacion-urbana.json"), encoding="utf8")); C = urb["celda"]
cx = np.array([(c[1] + .5) * C for c in urb["c"]]); cy = np.array([(c[0] + .5) * C for c in urb["c"]]); cp = np.array([c[2] for c in urb["c"]])
pt = shapely.points(cx, cy)
def dentro(gs): a = np.full(len(pt), -1); q, z = shapely.STRtree(gs).query(pt, predicate="within"); a[q] = z; return a
mg = [shape(x["geometry"]).buffer(0) for x in GEO["mun"]["features"]]; cm = shapely.STRtree(mg).nearest(pt)
sale = (dentro(g) >= 0) & (dentro(oldg) < 0)
osum = np.bincount([MUNS.index(VMUN.get(OLD["m"][x[0]], OLD["m"][x[0]])) for x in OLD["f"]], weights=OLDPOP, minlength=len(MUNS))
for i, n in enumerate(MUNS):
    d = vs[i] - osum[i]; s = cm == i
    if not d and not (s & sale).any(): continue
    antes = cp[s].sum(); cp[s & sale] = 0; quedan = cp[s].sum()
    if quedan > 0: cp[s] *= (antes - d) / quedan
    print("town cells", n, "out:", int((s & sale).sum()), "people", round(antes), "->", round(cp[s].sum()))
urb["c"] = [[c[0], c[1], round(float(p), 1)] for c, p in zip(urb["c"], cp) if p >= 0.05]
open(P("data", "poblacion-urbana.json"), "w", encoding="utf8").write(J(urb))
