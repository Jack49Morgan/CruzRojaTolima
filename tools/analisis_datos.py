# Builds the data of the Análisis tool (analisis.html) in data/analisis/:
#   edif/<i>_<j>.json  buildings of one 0.05° cell (i = floor(lat*20), j = floor(lon*20)):
#                      {"b":[[dy, dx, area_m2, pob×10, mun, vereda, [ring dx,dy pairs…]], …]}
#                      dy/dx = centroid in 1e-6° from the cell's south-west corner; ring = exterior ring,
#                      delta-encoded 1e-6° steps starting at the centroid (closing point dropped).
#   resumen.json       0.01° grid [[i, j, edificios, área m², población], …] + totals per municipio and vereda
#   limites.json       municipios (GeoJSON) and veredas (index.html encoding) with GHS-POP 2025, for the page
#   osm.json           points of interest from OpenStreetMap (escuelas, salud, policía, bomberos, iglesias…)
# Inputs:
#   1. Google Open Buildings v3 (CC BY-4.0 / ODbL), already cut to the box 2.8–5.4 N, 76.2–74.3 W, as CSV
#      latitude,longitude,area_in_meters,confidence,geometry (tools/analisis_gob_bbox.py makes it from the
#      s2 tiles 8e3 and 8e5: https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/)
#   2. folder with HOT's OpenStreetMap parquet layers for Colombia (ODbL):
#      https://production-raw-data-api.s3.amazonaws.com/ISO3/COL/_layers/osm/<layer>.parquet
#      layers: education_facilities health_facilities points_of_interest airports populated_places
#   3. output folder (data/analisis)
# Boundaries and population (GHS-POP 2025 per municipio and vereda) come from index.html, so the numbers
# agree with the rest of SAT: each vereda's population is spread over its buildings by roof area, and each
# municipio's population outside its veredas (cabecera) over its buildings outside the veredas.
import sys, os, json, csv, math, collections
import numpy as np, shapely
from shapely.geometry import Polygon, MultiPolygon

csv.field_size_limit(10**8)
gob_csv, osm_dir, out = sys.argv[1:4]
MIN_CONF = 0.75     # Google: 0.75+ keeps most real buildings with few false ones in rural Colombia
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, "..", "index.html"), encoding="utf8").read().split("\n")
def const(name):
    for l in src:
        if l.startswith("const " + name + " = "): return json.loads(l[len("const " + name + " = "):].rstrip().rstrip(";"))
    raise SystemExit("no " + name)
GEO, MUNPOP, VER, VPOP = const("TOLIMA_GEO"), const("MUNPOP"), const("VEREDAS"), const("VPOP")
MUNS = [f["properties"]["n"] for f in GEO["mun"]["features"]]
VMUN = {"San Sebastián de Mariquita": "Mariquita", "Armero": "Armero (Guayabal)"}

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
dep = shapely.geometry.shape(GEO["dep"]["geometry"])
mun_g = [shapely.geometry.shape(f["geometry"]) for f in GEO["mun"]["features"]]
ver_g = []
for mi, name, polys in VER["f"]:
    ps = [Polygon(dec(rs[0]), [dec(h) for h in rs[1:]]) for rs in polys]
    ver_g.append(shapely.make_valid(MultiPolygon(ps) if len(ps) > 1 else ps[0]))
ver_mun = [MUNS.index(VMUN.get(VER["m"][f[0]], VER["m"][f[0]])) for f in VER["f"]]
shapely.prepare(dep)

# ---- buildings
lat, lon, area, conf, wkt = [], [], [], [], []
for row in csv.reader(open(gob_csv)):
    c = float(row[3])
    if c < MIN_CONF: continue
    lat.append(float(row[0])); lon.append(float(row[1])); area.append(float(row[2])); conf.append(c); wkt.append(row[4])
lat, lon, area = np.array(lat), np.array(lon), np.array(area)
inside = shapely.contains_xy(dep, lon, lat)
idx = np.nonzero(inside)[0]
print("buildings ≥ conf", len(lat), "in Tolima", len(idx))
lat, lon, area = lat[idx], lon[idx], area[idx]
wkt = [wkt[i] for i in idx]
pts = shapely.points(lon, lat)
def assign(geoms):
    a = np.full(len(pts), -1, dtype=np.int32)
    p, g = shapely.STRtree(geoms).query(pts, predicate="within")
    a[p] = g
    return a
bm, bv = assign(mun_g), assign(ver_g)
# a few buildings fall in gaps between the simplified municipio outlines: nearest municipio
miss = np.nonzero(bm < 0)[0]
if len(miss):
    near = shapely.STRtree(mun_g).nearest(pts[miss]); bm[miss] = near
bm[bv >= 0] = np.array(ver_mun)[bv[bv >= 0]]     # the vereda decides the municipio, as on the map

# ---- population per building (dasymetric, by roof area)
pob = np.zeros(len(pts))
va = np.bincount(bv[bv >= 0], weights=area[bv >= 0], minlength=len(ver_g))
sel = bv >= 0
pob[sel] = np.array(VPOP)[bv[sel]] * area[sel] / np.maximum(va[bv[sel]], 1e-9)
urb = bv < 0
vp_m = collections.Counter()
for vi, m in enumerate(ver_mun): vp_m[m] += VPOP[vi]
ua = np.bincount(bm[urb], weights=area[urb], minlength=len(MUNS))
upop = np.array([max(MUNPOP[n][2] - vp_m[mi], 0) for mi, n in enumerate(MUNS)])
pob[urb] = upop[bm[urb]] * area[urb] / np.maximum(ua[bm[urb]], 1e-9)
print("population on buildings", round(pob.sum()), "of", sum(v[2] for v in MUNPOP.values()))

# ---- tiles
polys = shapely.from_wkt(wkt)
os.makedirs(os.path.join(out, "edif"), exist_ok=True)
for f in os.listdir(os.path.join(out, "edif")): os.remove(os.path.join(out, "edif", f))
tiles = collections.defaultdict(list)
ti, tj = np.floor(lat * 20).astype(int), np.floor(lon * 20).astype(int)
for k in range(len(pts)):
    i, j = int(ti[k]), int(tj[k])
    cy, cx = round(lat[k] * 1e6), round(lon[k] * 1e6)
    g = polys[k]
    if g.geom_type == "MultiPolygon": g = max(g.geoms, key=lambda q: q.area)
    ring = list(g.simplify(2e-6).exterior.coords)[:-1]
    r, px, py = [], cx, cy
    for x, y in ring:
        qx, qy = round(x * 1e6), round(y * 1e6)
        r += [qx - px, qy - py]; px, py = qx, qy
    tiles[(i, j)].append([cy - i * 50000, cx - j * 50000, round(area[k]), round(pob[k] * 10), int(bm[k]), int(bv[k]), r])
size = 0
for (i, j), b in tiles.items():
    s = json.dumps({"b": b}, separators=(",", ":"))
    size += len(s)
    open(os.path.join(out, "edif", f"{i}_{j}.json"), "w").write(s)
print("tiles", len(tiles), "MB", round(size / 1e6, 1))

# ---- summary grid + totals
gi, gj = np.floor(lat * 100).astype(int), np.floor(lon * 100).astype(int)
cell = collections.defaultdict(lambda: [0, 0.0, 0.0])
for k in range(len(pts)):
    c = cell[(int(gi[k]), int(gj[k]))]; c[0] += 1; c[1] += area[k]; c[2] += pob[k]
def tot(a, n):
    r = [[0, 0, 0] for _ in range(n)]
    for k in range(len(pts)):
        if a[k] >= 0: t = r[a[k]]; t[0] += 1; t[1] += area[k]; t[2] += pob[k]
    return [[t[0], round(t[1]), round(t[2])] for t in r]
res = {"fuente": "Google Open Buildings v3 (CC BY 4.0 / ODbL), confianza ≥ %.2f; población GHS-POP 2025 (JRC) repartida por área de techo" % MIN_CONF,
       "conf": MIN_CONF, "celda": 0.01, "mun": MUNS, "teselas": sorted(f"{i}_{j}" for i, j in tiles),
       "c": [[i, j, c[0], round(c[1]), round(c[2], 1)] for (i, j), c in sorted(cell.items())],
       "tm": tot(bm, len(MUNS)), "tv": tot(bv, len(ver_g)), "total": [len(pts), round(float(area.sum())), round(float(pob.sum()))]}
open(os.path.join(out, "resumen.json"), "w").write(json.dumps(res, separators=(",", ":"), ensure_ascii=False))

# ---- boundaries for the page (the same ones index.html draws)
open(os.path.join(out, "limites.json"), "w").write(json.dumps({"fuente": "DANE 2020 (municipios y veredas); población GHS-POP 2025 (JRC)",
    "mun": [[n, MUNPOP[n][2], f["geometry"]] for n, f in zip(MUNS, GEO["mun"]["features"])], "dep": GEO["dep"]["geometry"],
    "vm": VER["m"], "v": VER["f"], "vp": VPOP, "mm": const("MOVMASA")}, separators=(",", ":"), ensure_ascii=False))

# ---- OpenStreetMap points of interest
import pyarrow.parquet as pq, pyarrow.compute as pc
def cat_of(t, r):
    a, h = r.get("amenity"), r.get("healthcare")
    if t == "education_facilities": return "educacion"
    if t == "health_facilities":
        return "farmacia" if a == "pharmacy" or h == "pharmacy" else "salud"
    if t == "airports":
        ae = r.get("aeroway")
        return "helipuerto" if ae == "helipad" else ("aerodromo" if ae == "aerodrome" else None)
    if t == "populated_places":
        return "poblado" if r.get("place") in ("city", "town", "village", "hamlet") and r.get("name") else None
    m = {"police": "policia", "fire_station": "bomberos", "place_of_worship": "culto", "fuel": "combustible",
         "townhall": "alcaldia", "community_centre": "comunitario", "social_facility": "comunitario", "shelter": "comunitario",
         "marketplace": "mercado", "prison": "carcel", "bank": "banco", "school": "educacion", "kindergarten": "educacion",
         "college": "educacion", "university": "educacion", "hospital": "salud", "clinic": "salud", "doctors": "salud",
         "bus_station": "transporte", "courthouse": "alcaldia", "childcare": "educacion"}
    if a in m: return m[a]
    mm = r.get("man_made")
    if mm in ("water_works", "water_tower", "reservoir_covered", "water_well", "wastewater_plant"): return "agua"
    if mm in ("tower", "mast", "antenna", "communications_tower"): return "telecom"
    if mm in ("petroleum_well", "storage_tank", "works"): return "industria"
    if r.get("tourism") in ("hotel", "hostel", "guest_house", "motel"): return "alojamiento"
    return None
seen, pois = set(), []
for t in ["education_facilities", "health_facilities", "airports", "points_of_interest", "populated_places"]:
    tb = pq.read_table(os.path.join(osm_dir, t + ".parquet"))
    tb = tb.filter(pc.equal(tb["adm1_name"], "Tolima"))
    d = tb.to_pydict()
    gs = shapely.from_wkb(d["geom"])
    for k in range(tb.num_rows):
        oid = d["id"][k]
        if oid in seen: continue
        r = {c: d[c][k] for c in d if c not in ("geom", "bbox")}
        c = cat_of(t, r)
        if not c: continue
        p = gs[k].representative_point() if gs[k].geom_type != "Point" else gs[k]
        if not shapely.contains_xy(dep, p.x, p.y): continue
        seen.add(oid)
        nm = (r.get("name") or r.get("name_es") or "").strip()
        extra = r.get("place") or r.get("amenity") or r.get("healthcare") or r.get("aeroway") or r.get("man_made") or r.get("tourism") or ""
        pois.append([round(p.y, 5), round(p.x, 5), c, nm, extra, oid])
cnt = collections.Counter(p[2] for p in pois)
print("osm", len(pois), dict(cnt))
open(os.path.join(out, "osm.json"), "w").write(json.dumps(
    {"fuente": "OpenStreetMap (ODbL), capas HOT Export Tool para Colombia", "p": pois}, separators=(",", ":"), ensure_ascii=False))
