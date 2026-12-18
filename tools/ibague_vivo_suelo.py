# Ibagué Vivo: painted ground of Comuna 1 in the Living DC / Living Boston style (lots beige, streets = the gaps between
# lots, parks green, streams blue). Source: Alcaldía de Ibagué ArcGIS (services7.arcgis.com/dky8sxmuaUSlXW9a):
#   lots   Mapa_Informativo_MIVUC/FeatureServer/0 (U_TERRENO)
#   U9__Sistema_Espacio_Público_WFL1/FeatureServer: 5 separadores, 23 drenaje doble, 26 protección hídrica, 13 conservación,
#   25/28/29 parques, plazas y plazoletas
# Download each as f=geojson (outSR=4326, envelope of the comuna, 2000 per page) into a folder, then:
#   python3 tools/ibague_vivo_suelo.py <folder> data/ibague-vivo/comuna1.json data/ibague-vivo/suelo.json
import sys, json, glob, os
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
carp, cj, out = sys.argv[1:4]
com = shape(json.load(open(cj))["comuna"]).buffer(0.0003)
KIND = {"lotes": "lote", "separador": "verde", "parques": "parque", "parqloc": "parque", "parqprop": "parque",
        "hidrica": "bosque", "conserv": "bosque", "drendoble": "agua"}
feats = []
for pre, k in KIND.items():
    n = 0
    for f in sorted(glob.glob(os.path.join(carp, pre + ".*.json"))):
        for ft in json.load(open(f))["features"]:
            if not ft.get("geometry"): continue
            g = shape(ft["geometry"]).buffer(0)
            if not g.intersects(com): continue
            g = g.intersection(com).simplify(4e-6, preserve_topology=True)
            if g.is_empty or g.area < 1e-10: continue
            gj = mapping(g)
            def r(c): return [round(c[0], 6), round(c[1], 6)]
            def rr(o): return [r(c) for c in o] if o and isinstance(o[0][0], float) else [rr(x) for x in o]
            if gj["type"] not in ("Polygon", "MultiPolygon"): continue
            feats.append({"type": "Feature", "properties": {"k": k, "v": len(feats) % 4}, "geometry": {"type": gj["type"], "coordinates": rr(gj["coordinates"])}}); n += 1
    print(pre, n, file=sys.stderr)
json.dump({"type": "FeatureCollection", "features": feats}, open(out, "w"), separators=(",", ":"))
print(out, os.path.getsize(out), file=sys.stderr)
