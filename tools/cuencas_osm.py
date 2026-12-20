# NO SE USA POR AHORA (Jack 2026-12-20: solo datos oficiales de Cortolima).
# Ríos y quebradas de OpenStreetMap para los POMCA del Tolima, mientras sia.cortolima.gov.co (drenajes 1:25.000) no responde.
# Cuando Cortolima vuelva, tools/cuencas_tolima.py reconstruye todo con los drenajes oficiales y estos archivos quedan sin uso.
# Entrada: waterways.gpkg del export de OSM de HOT para Colombia (ODbL):
#   https://production-raw-data-api.s3.amazonaws.com/ISO3/COL/waterways/hotosm_col_waterways_osm_gpkg.zip
# Uso: python3 tools/cuencas_osm.py waterways.gpkg
# Escribe:
#   data/cuencas/szh/p<CODPOMCA>.json  ríos (o=1) y quebradas (o=2) de OSM recortados a cada POMCA (se cargan al acercarse)
#   data/cuencas/indice.json           + los ríos de OSM en "rios" (vista general) y una entrada por POMCA en "szh"
# Dentro de las microcuencas del Combeima (ya descargadas de Cortolima) no se agrega nada de OSM.
import sys, os, json
import pyogrio, shapely
from shapely.ops import linemerge, unary_union

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cuencas")
gpkg = sys.argv[1]
I = json.load(open(os.path.join(RAIZ, "indice.json")))
I["szh"] = [s for s in I["szh"] if not s["cod"].startswith("p")]
I["rios"]["features"] = [f for f in I["rios"]["features"] if f["properties"].get("src") != "osm"]

# Cortolima streams already downloaded: leave OSM out of those microcuencas
oficial = []
for s in I["szh"]:
    d = json.load(open(os.path.join(RAIZ, "szh", s["cod"] + ".json")))
    oficial += [shapely.geometry.shape(f["geometry"]).buffer(0) for f in d["mc"]["features"]]
oficial = unary_union(oficial).buffer(0.0005) if oficial else None

pom = [(f["properties"]["cod"], shapely.geometry.shape(f["geometry"]).buffer(0), f["properties"]["n"]) for f in I["pomca"]["features"]]
allp = unary_union([g for _, g, _ in pom])
m, _, geom, fl = pyogrio.raw.read(gpkg, bbox=allp.bounds, columns=["name", "waterway", "tunnel"])
d = dict(zip(m["fields"], fl))
lin = {"river": 1, "stream": 2}

def limpio(n):
    n = " ".join((n or "").split())
    for a, b in (("Rio ", "Río "), ("rio ", "río "), ("Q. ", "Quebrada "), ("Qda. ", "Quebrada "), ("Qda ", "Quebrada ")):
        if n.startswith(a): n = b + n[len(a):]
    return n

def coords(g, tol=0.00012):
    g = shapely.set_precision(g.simplify(tol), 0.00001)
    out = []
    for p in (g.geoms if hasattr(g, "geoms") else [g]):
        if p.geom_type == "LineString" and len(p.coords) > 1: out.append([[round(x, 5), round(y, 5)] for x, y in p.coords])
    return out

lines = []
for i, g in enumerate(geom):
    o = lin.get(d["waterway"][i])
    if not o or d["tunnel"][i] in ("yes", "culvert"): continue
    ln = shapely.from_wkb(g)
    if ln.geom_type not in ("LineString", "MultiLineString") or not ln.intersects(allp): continue
    if oficial is not None: ln = ln.difference(oficial)
    if not ln.is_empty: lines.append((o, limpio(d["name"][i]), ln))
print(len(lines), "ríos y quebradas de OSM")

tree = shapely.STRtree([l[2] for l in lines])
rios = []
for cod, pg, nom in pom:
    grupos = {}
    for k in tree.query(pg, predicate="intersects"):
        o, n, ln = lines[k]
        part = ln.intersection(pg)
        if part.is_empty: continue
        grupos.setdefault((o, n), []).append(part)
    feats = []
    for (o, n), parts in sorted(grupos.items()):
        ms = linemerge(unary_union(parts)) if len(parts) > 1 else parts[0]
        cs = coords(ms)
        if not cs: continue
        g = {"type": "LineString", "coordinates": cs[0]} if len(cs) == 1 else {"type": "MultiLineString", "coordinates": cs}
        f = {"type": "Feature", "properties": {"n": n, "o": o, "src": "osm", "pcod": cod}, "geometry": g}
        feats.append(f)
        if o == 1:   # overview copy (index, whole department): coarser
            cg = coords(ms, 0.0005)
            if cg: rios.append({**f, "geometry": {"type": "LineString", "coordinates": cg[0]} if len(cg) == 1 else {"type": "MultiLineString", "coordinates": cg}})
    if not feats: continue
    fn = "p" + cod
    json.dump({"szh": fn, "fuente": "OpenStreetMap (ODbL)", "mc": {"type": "FeatureCollection", "features": []},
               "dr": {"type": "FeatureCollection", "features": feats}},
              open(os.path.join(RAIZ, "szh", fn + ".json"), "w"), ensure_ascii=False, separators=(",", ":"))
    b = pg.bounds
    I["szh"].append({"cod": fn, "b": [round(v, 4) for v in b], "mc": 0, "dr": len(feats), "src": "osm",
                     "kb": os.path.getsize(os.path.join(RAIZ, "szh", fn + ".json")) // 1024})
    print(" ", fn, nom.strip(), len(feats), "líneas,", I["szh"][-1]["kb"], "KB")

I["rios"]["features"] += rios
if "OpenStreetMap" not in I["fuente"]:
    I["fuente"] += "; ríos y quebradas fuera del Combeima: OpenStreetMap (ODbL) mientras vuelve el servidor de Cortolima"
json.dump(I, open(os.path.join(RAIZ, "indice.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print("indice.json:", os.path.getsize(os.path.join(RAIZ, "indice.json")) // 1024, "KB,", len(I["rios"]["features"]), "ríos")
