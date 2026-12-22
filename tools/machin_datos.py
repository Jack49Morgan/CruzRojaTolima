#!/usr/bin/env python3
"""Datos de la página «Mapa de Amenaza Volcán Machín» (mapa-machin.html) → data/machin/.

  python3 tools/machin_datos.py zonas <carpeta con los shapefiles del SGC>
      VCM_AmenazaVolcanica_2daVersion2026 (6 polígonos) y CaidaPiroclastosCenizaLapilli_omni_L (3 círculos), SGC 2026,
      MAGNA-SIRGAS Origen-Nacional → zonas.json (WGS84). Los atributos del SGC se copian sin cambios; la geometría solo
      se simplifica TOL metros para que la página abra rápido.
  python3 tools/machin_datos.py rios
      Drenaje sencillo y doble IGAC 2022, escala 1:100.000 (servicio público de la RAP-E Región Central), recortado al
      límite del POMCA del río Coello (data/cuencas/indice.json, CORTOLIMA) → rios.json
  python3 tools/machin_datos.py poblacion <ghspop_2025_tolima_100m_54009.tif>
      Celdas de 100 m de GHS-POP R2023A 2025 (GHSL, JRC) dentro del Tolima → ghsl.png + ghsl.json. El tif está en la rama ghs-raw.

Necesita: pyshp shapely pyproj numpy pillow tifffile imagecodecs
"""
import json, math, os, sys, urllib.parse, urllib.request
from shapely.geometry import shape, mapping
from shapely import transform as _tr
from shapely.ops import unary_union, linemerge
from shapely import make_valid

SAL = os.path.join(os.path.dirname(__file__), "..", "data", "machin")
TOL = 8  # m
IGAC = "https://services7.arcgis.com/k1118j5Yq1X3KjMf/arcgis/rest/services/"

def guardar(n, o):
    p = os.path.join(SAL, n)
    with open(p, "w", encoding="utf-8") as f: json.dump(o, f, ensure_ascii=False, separators=(",", ":"))
    print(n, os.path.getsize(p) // 1024, "KB")

def transform(t, g): return _tr(g, t, interleaved=False)

def redondear(g, d=5):
    def r(c): return [round(c[0], d), round(c[1], d)] if isinstance(c[0], (int, float)) else [r(x) for x in c]
    m = mapping(g); return {"type": m["type"], "coordinates": r(m["coordinates"])}

def zonas(carpeta):
    import shapefile
    from pyproj import Transformer
    t = Transformer.from_crs(9377, 4326, always_xy=True).transform
    def leer(n):
        for x in shapefile.Reader(os.path.join(carpeta, n), encoding="utf-8").iterShapeRecords():
            yield shape(x.shape.__geo_interface__), x.record.as_dict()
    zs = []
    for g, a in leer("VCM_AmenazaVolcanica_2daVersion2026"):
        s = make_valid(make_valid(g).simplify(TOL))
        if s.geom_type == "GeometryCollection": s = unary_union([p for p in s.geoms if "Polygon" in p.geom_type])
        print(a["Id"], a["Fenomeno"], f"{g.area/1e6:.2f} km2 → {s.area/1e6:.2f} km2")
        zs.append({"id": a["Id"], "ame": a["AME"], "fen": a["Fenomeno"], "desc": a["DescFenom"], "g": redondear(transform(t, s))})
    cs, centros = [], []
    for g, a in leer("CaidaPiroclastosCenizaLapilli_omni_L"):
        from shapely.geometry import Polygon
        c = Polygon(g.coords).centroid; centros.append(c)
        print("círculo", a["Id"], a["AME"], f"radio {g.length/2/math.pi/1000:.1f} km", t(c.x, c.y))
        cs.append({"id": a["Id"], "ame": a["AME"], "fen": a["Fenomenos"], "g": redondear(transform(t, g), 4)})
    lo, la = t(centros[0].x, centros[0].y)
    guardar("zonas.json", {"fuente": "Servicio Geológico Colombiano (2026). Mapa de amenaza volcánica del volcán Cerro Machín, segunda versión. CC BY 4.0",
                           "nota": f"Atributos del SGC sin cambios; geometría simplificada {TOL} m para la web",
                           "centro": [round(la, 5), round(lo, 5)], "zonas": zs, "circulos": cs})

def cuenca():
    d = json.load(open(os.path.join(SAL, "..", "cuencas", "indice.json"), encoding="utf-8"))
    fs = [f for f in d["pomca"]["features"] if f["properties"]["cod"] == "2121"]   # Rio Coello - SZH
    return fs[0]["properties"], make_valid(shape(fs[0]["geometry"]))

def rios():
    prop, c = cuenca(); print(prop); b = c.bounds
    def bajar(svc):
        fs, i = [], 0
        while True:
            q = {"where": "1=1", "geometry": ",".join(map(str, b)), "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
                 "outFields": "NOMBRE_GEO", "geometryPrecision": 5, "resultOffset": i, "resultRecordCount": 1000, "orderByFields": "FID", "f": "geojson"}
            r = json.load(urllib.request.urlopen(IGAC + svc + "/FeatureServer/0/query?" + urllib.parse.urlencode(q), timeout=90))
            fs += r["features"]; i += len(r["features"])
            if len(r["features"]) < 1000: return fs
    por = {}
    for f in bajar("Drenaje_Sencillo_IGAC_2022_100K"):
        g = shape(f["geometry"]).intersection(c)
        if not g.is_empty and "Line" in g.geom_type: por.setdefault((f["properties"]["NOMBRE_GEO"] or "").strip(), []).append(g)
    ls = []
    for n, gs in sorted(por.items()):
        u = unary_union(gs); u = linemerge(u) if u.geom_type == "MultiLineString" else u
        ls.append({"n": n, "g": redondear(u.simplify(0.00008))})
    dob = []
    for f in bajar("Drenaje_Doble_IGAC_2022_100K"):
        g = make_valid(shape(f["geometry"])).intersection(c)
        if "Polygon" in g.geom_type and not g.is_empty: dob.append({"n": (f["properties"]["NOMBRE_GEO"] or "").strip(), "g": redondear(g.simplify(0.00005))})
    print(len(ls), "nombres;", [x["n"] for x in ls if x["n"].lower().startswith("r")]); print("doble", [x["n"] for x in dob])
    guardar("rios.json", {"fuente": "Drenaje IGAC 2022, escala 1:100.000 (publicado por la RAP-E Región Central); límite del POMCA del río Coello: CORTOLIMA",
                          "cuenca": redondear(c), "rios": ls, "doble": dob})

CLASES = [(0, "254,217,118"), (5, "254,178,76"), (10, "253,141,60"), (25, "240,59,32"), (50, "189,0,38"), (100, "103,0,55")]
def poblacion(tif):
    import numpy as np, tifffile
    from PIL import Image, ImageDraw
    a = tifffile.imread(tif).astype("float64"); a[a < 0] = 0
    dep = json.load(open(os.path.join(SAL, "..", "analisis", "limites.json"), encoding="utf-8"))["dep"]
    ps = dep["coordinates"] if dep["type"] == "MultiPolygon" else [dep["coordinates"]]
    xs = [p[0] for q in ps for p in q[0]]; ys = [p[1] for q in ps for p in q[0]]
    W, E, S, N = min(xs), max(xs), min(ys), max(ys)
    my = lambda la: math.log(math.tan(math.pi / 4 + math.radians(la) / 2))
    px = 100 / 111320 * .75                     # degrees per pixel: finer than the 100 m cells, so no cell is lost
    w = math.ceil((E - W) / px); h = math.ceil((my(N) - my(S)) / math.radians(px))
    lon = np.radians(W + (np.arange(w) + .5) * (E - W) / w)
    lat = 2 * np.arctan(np.exp(my(N) - (np.arange(h) + .5) * (my(N) - my(S)) / h)) - math.pi / 2
    th = lat.copy()                             # Mollweide (ESRI:54009, same sphere and corner as tools/ghspop_zonal.py)
    for _ in range(30): th -= (2 * th + np.sin(2 * th) - math.pi * np.sin(lat)) / (2 + 2 * np.cos(2 * th))
    R = 6378137.0
    f = ((700000 - R * math.sqrt(2) * np.sin(th)) / 100).astype(int)
    c = ((R * 2 * math.sqrt(2) / math.pi * lon[None, :] * np.cos(th)[:, None] + 7650000) / 100).astype(int)
    f = np.broadcast_to(f[:, None], c.shape); ok = (f >= 0) & (f < a.shape[0]) & (c >= 0) & (c < a.shape[1])
    v = np.where(ok, a[np.clip(f, 0, a.shape[0] - 1), np.clip(c, 0, a.shape[1] - 1)], 0)
    m = Image.new("L", (w, h), 0); dr = ImageDraw.Draw(m)
    for q in ps:
        for k, r in enumerate(q): dr.polygon([((x - W) / (E - W) * w, (my(N) - my(y)) / (my(N) - my(S)) * h) for x, y in r], fill=0 if k else 1)
    k = np.zeros((h, w), "uint8")
    for i, (mn, _) in enumerate(CLASES, 1): k[v > mn] = i
    k[np.array(m) == 0] = 0
    im = Image.fromarray(k, "P"); im.putpalette([0, 0, 0] + [int(x) for _, col in CLASES for x in col.split(",")])
    im.save(os.path.join(SAL, "ghsl.png"), transparency=0, optimize=True)
    print(w, h, os.path.getsize(os.path.join(SAL, "ghsl.png")) // 1024, "KB; máx", v.max())
    guardar("ghsl.json", {"fuente": "GHS-POP R2023A, 2025, celdas de 100 m (GHSL, Comisión Europea, JRC)", "bounds": [[S, W], [N, E]], "clases": CLASES})

if __name__ == "__main__":
    os.makedirs(SAL, exist_ok=True); {"zonas": zonas, "rios": rios, "poblacion": poblacion}[sys.argv[1]](*sys.argv[2:])
