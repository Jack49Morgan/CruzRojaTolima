# Ibagué Vivo, whole city (Jack 2026-12-22): one data file per comuna, loaded by the page as the camera gets near.
#   python3 tools/ibague_vivo_ciudad.py N [N...]      -> data/ibague-vivo/comunaN.json (N = 2..13; comuna 1 keeps the
#                                                        roof colours from the Alcaldía 3D model, tools/ibague_vivo_colores.py)
# Buildings: Observatorio Catastral MIVUC floors (3 m each) merged into prisms, kept when their centre is inside the comuna.
# Roof colour: median of 5 points of the footprint on the Alcaldía 2025 urban orthophoto (Falcon, z17 ≈ 1.2 m/px, cached
# in /tmp/orto). Same format as comuna1.json: p = [base floor, top floor, rings delta-coded 1e-6°], c = roof "rrggbb",
# o = origin, h0 = model base altitude (m).
import json, sys, os, io, math, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from shapely.geometry import shape, Polygon
from shapely.prepared import prep
R = "https://services7.arcgis.com/dky8sxmuaUSlXW9a/arcgis/rest/services/"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "ibague-vivo")
def q(svc, i, p):
    for t in range(4):
        try: return json.load(urllib.request.urlopen(R + svc + "/FeatureServer/%d/query" % i, urllib.parse.urlencode(p).encode(), timeout=180))
        except Exception as e: err = e
    raise err
Z = 17; TILES = {}
def tile(x, y):
    k = (x, y)
    if k in TILES: return TILES[k]
    f = "/tmp/orto/%d_%d_%d.png" % (Z, x, y)
    if not os.path.exists(f):
        os.makedirs("/tmp/orto", exist_ok=True)
        try: open(f, "wb").write(urllib.request.urlopen("https://xyz-ibague-col.falconprecision.co/Z%d/%d/%d.png" % (Z, y, x), timeout=60).read())
        except Exception: open(f, "wb").write(b"")
    try: TILES[k] = np.asarray(Image.open(f).convert("RGB"))
    except Exception: TILES[k] = None
    return TILES[k]
def px(lon, lat):
    n = 2 ** Z; X = (lon + 180) / 360 * n; r = math.radians(lat); Y = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n
    return int(X), int(Y), int((X % 1) * 256), int((Y % 1) * 256)
for N in map(int, sys.argv[1:]):
    c = q("Mapa_Informativo_MIVUC", 3, {"where": "COMUNAS='COMUNA %d'" % N, "outFields": "COMUNAS", "outSR": 4326, "geometryPrecision": 6, "f": "geojson"})
    g = c["features"][0]["geometry"]; com = shape(g); pc = prep(com.buffer(0))
    geo = json.dumps({"rings": [r for p in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]) for r in p], "spatialReference": {"wkid": 4326}})
    base = {"geometry": geo, "geometryType": "esriGeometryPolygon", "inSR": 4326, "spatialRel": "esriSpatialRelIntersects",
            "where": "N_PISOS >= 1 AND N_PISOS <= 60", "outFields": "N_PISOS", "outSR": 4326, "geometryPrecision": 6, "orderByFields": "OBJECTID", "f": "json"}
    n = q("Observatorio_Catastral_MIVUC_WFL1", 1, {**base, "returnCountOnly": "true"})["count"]
    with ThreadPoolExecutor(6) as ex:
        pages = list(ex.map(lambda o: q("Observatorio_Catastral_MIVUC_WFL1", 1, {**base, "resultOffset": o, "resultRecordCount": 2000}).get("features", []), range(0, n, 2000)))
    feats = [f for pg in pages for f in pg]
    pr = {}
    for f in feats:
        rs = f["geometry"].get("rings")
        if not rs: continue
        k = json.dumps([[(round(x, 6), round(y, 6)) for x, y in r] for r in rs]); pr.setdefault(k, set()).add(f["attributes"]["N_PISOS"])
    out, cols, need = [], [], set()
    items = []
    for k, ns in pr.items():
        rs = json.loads(k)
        try: pol = Polygon(rs[0])
        except Exception: continue
        if len(rs[0]) < 4 or not pc.contains(pol.representative_point()): continue
        items.append((rs, sorted(ns), pol))
    def muestras(rs, pol):
        cx, cy = pol.representative_point().coords[0]; pts = [(cx, cy)] + [((cx + x) / 2, (cy + y) / 2) for x, y in rs[0][:4]]
        return [px(x, y) for x, y in pts]
    for rs, ns, pol in items:
        for X, Y, _, _ in muestras(rs, pol): need.add((X, Y))
    with ThreadPoolExecutor(6) as ex: list(ex.map(lambda t: tile(*t), sorted(need)))
    for rs, ns, pol in items:
        cs = [TILES[(X, Y)][j, i] for X, Y, i, j in muestras(rs, pol) if TILES.get((X, Y)) is not None]
        col = "%02x%02x%02x" % tuple(int(v) for v in np.median(cs, 0)) if cs else ""
        runs, s = [], ns[0]
        for a, b in zip(ns, ns[1:] + [None]):
            if b != a + 1: runs.append((s, a)); s = b
        enc = []
        for r in rs:
            qx = qy = 0; e = []
            for x, y in r[:-1]:
                ix, iy = round(x * 1e6), round(y * 1e6); e += [ix - qx, iy - qy]; qx, qy = ix, iy
            enc.append(e)
        for a, b in runs: out.append([a - 1, b, enc]); cols.append(col)
    ce = com.centroid
    json.dump({"comuna": g, "fuente": "Observatorio Catastral MIVUC, Alcaldía de Ibagué", "p": out, "c": cols, "h0": 1100,
               "o": [round(ce.x, 4), round(ce.y, 4)]}, open(os.path.join(OUT, "comuna%d.json" % N), "w"), separators=(",", ":"))
    print("comuna", N, "pisos", len(feats), "prismas", len(out), "teselas", len(need), file=sys.stderr, flush=True)
