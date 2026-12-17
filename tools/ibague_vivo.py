# One-off: builds data/ibague-vivo/comuna1.json (python3 tools/ibague_vivo.py data/ibague-vivo/comuna1.json) for ibague-vivo.html.
# Comuna 1 de Ibagué: floors of the Observatorio Catastral merged into prisms, compact JSON for ibague-vivo.html
import json, urllib.request, urllib.parse, sys
R = "https://services7.arcgis.com/dky8sxmuaUSlXW9a/arcgis/rest/services/"
def q(svc, i, p):
    b = urllib.parse.urlencode(p).encode()
    return json.load(urllib.request.urlopen(R + svc + "/FeatureServer/%d/query" % i, b, timeout=120))
c = q("Mapa_Informativo_MIVUC", 3, {"where": "COMUNAS='COMUNA 1'", "outFields": "COMUNAS", "outSR": 4326, "geometryPrecision": 6, "f": "geojson"})
g = c["features"][0]["geometry"]
rings = [r for p in g["coordinates"] for r in p]
geo = json.dumps({"rings": rings, "spatialReference": {"wkid": 4326}})
base = {"geometry": geo, "geometryType": "esriGeometryPolygon", "inSR": 4326, "spatialRel": "esriSpatialRelIntersects",
        "where": "N_PISOS >= 1 AND N_PISOS <= 60", "outFields": "N_PISOS", "outSR": 4326, "geometryPrecision": 6, "orderByFields": "OBJECTID", "f": "json"}
feats, o = [], 0
while True:
    d = q("Observatorio_Catastral_MIVUC_WFL1", 1, {**base, "resultOffset": o, "resultRecordCount": 2000})
    fs = d.get("features", []); feats += fs; o += len(fs)
    if len(fs) < 2000: break
print("pisos", len(feats), file=sys.stderr)
# same footprint (rounded) on consecutive floors -> one prism from lowest base to highest top
pr = {}
for f in feats:
    rs = f["geometry"].get("rings")
    if not rs: continue
    k = json.dumps([[(round(x, 6), round(y, 6)) for x, y in r] for r in rs])
    n = f["attributes"]["N_PISOS"]
    pr.setdefault(k, set()).add(n)
out = []
for k, ns in pr.items():
    rs = json.loads(k); ns = sorted(ns)
    runs, s = [], ns[0]
    for a, b in zip(ns, ns[1:] + [None]):
        if b != a + 1: runs.append((s, a)); s = b
    # rings as delta-coded integers of 1e-6 degrees
    enc = []
    for r in rs:
        px = py = 0; e = []
        for x, y in r[:-1]:
            ix, iy = round(x * 1e6), round(y * 1e6); e += [ix - px, iy - py]; px, py = ix, iy
        enc.append(e)
    for a, b in runs: out.append([a - 1, b, enc])
print("prismas", len(out), file=sys.stderr)
json.dump({"comuna": c["features"][0]["geometry"], "fuente": "Observatorio Catastral MIVUC, Alcaldía de Ibagué",
           "p": out}, open(sys.argv[1], "w"), separators=(",", ":"))
