# Zonificación ambiental de un POMCA (shapefiles del POMCA adoptado, entregados por Jack) → data/cuencas/zonif/<CODPOMCA>.json
# Uso: python3 tools/pomca_zonificacion.py <CODPOMCA> <archivo.shp> [más .shp ...]
#   p. ej. python3 tools/pomca_zonificacion.py 2121 Pomcacolleo.shp
#          python3 tools/pomca_zonificacion.py 2125-01 DESCRIP_*.shp        (POMCA Recio-Venadillo, una capa por categoría)
# Campos esperados (formato Cortolima / Guía MADS 2014): CAT_ORD (01 conservación y protección, 02 uso múltiple),
# ZO_US_MA (zona de uso y manejo), SZO_US_M (subzona), DESCRIP (categoría). Se reproyecta a WGS84, se simplifica (~11 m), se omiten polígonos de menos de 0,5 ha
# y cada polígono guarda el índice de su categoría en la leyenda (l) y su área en hectáreas (ha).
import sys, os, json, re
import pyogrio, shapely
from shapely.ops import transform, unary_union
from pyproj import Transformer, CRS

cod, archivos = sys.argv[1], sys.argv[2:]
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cuencas", "zonif")
os.makedirs(RAIZ, exist_ok=True)

CAT = {"01": "Conservación y protección ambiental", "02": "Uso múltiple"}
ZONA = {("01", "01"): "Áreas protegidas", ("01", "02"): "Áreas de protección", ("01", "03"): "Áreas de restauración",
        ("02", "03"): "Áreas de restauración", ("02", "04"): "Áreas para la producción agrícola, ganadera y de uso sostenible",
        ("02", "05"): "Áreas urbanas"}
ACENTOS = [("conservacion", "conservación"), ("inundacion", "inundación"), ("volcanica", "volcánica"), ("ecologica", "ecológica"),
           ("Paramo", "Páramo"), ("Agrosilvicolas", "Agrosilvícolas"), ("recuperacion", "recuperación"), ("Recuperacion", "Recuperación"),
           ("corporacion autonoma", "corporación autónoma"), ("articulo", "artículo"), ("recreacion", "recreación"),
           ("Restauracion", "Restauración"), ("Area ", "Área "), ("Areas ", "Áreas "), ("proteccion", "protección"),
           ("semi intensivos", "semiintensivos"), ("Sistema ", "Sistemas "), ("Distrito de conservación", "Distrito de conservación")]
def bonito(s):
    s = re.sub(r"\s+", " ", (s or "").replace("_", " ")).strip()
    for a, b in ACENTOS: s = s.replace(a, b)
    if s.startswith("Predios 1%"): s = "Predios artículo 111 (1 % para el agua)"
    s = s.replace("Predios artículo 111", "Predios artículo 111 (1 % para el agua)") if s == "Predios artículo 111" else s
    s = s.replace("Areas", "Áreas").replace("tambien recreación", "y recreación").replace("también recreación", "y recreación").replace("naturaleza recreación", "naturaleza y recreación")
    s = s.replace("uso multiple", "uso múltiple").replace("Sistemas forestal productor", "Sistemas forestales productores").replace("Sistemas forestal protector", "Sistemas forestales protectores")
    if re.search(r"corporaci[oó]n aut[oó]noma", s, re.I): s = "Predios de Cortolima"
    return s[0].upper() + s[1:] if s else "Sin categoría"
# colours: greens = conservation/protection, reds/purples = threat, blue = water, yellow-orange = restoration/production, grey = urban
COLORES = [(r"parque|sociedad civil|reserva forestal protectora|distrito de conserv|parques nacionales", "#1b5e20"),
           (r"avenidas", "#b71c1c"), (r"inundaci", "#5e35b1"), (r"movimientos en masa|amenaza natural", "#e53935"), (r"volc", "#8e24aa"),
           (r"p[aá]ramo", "#4db6ac"), (r"humedal|ramsar|cuerpos de agua", "#29b6f6"), (r"bosque seco", "#9e9d24"),
           (r"faja forestal", "#2e7d32"), (r"aves|aicas", "#00897b"), (r"ley 2", "#388e3c"), (r"vegetaci[oó]n natural", "#66bb6a"),
           (r"naturaleza", "#81c784"), (r"predios", "#00695c"), (r"prioridad", "#43a047"),
           (r"restauraci[oó]n ecol", "#c0ca33"), (r"uso m[uú]ltiple", "#ffb74d"),
           (r"permanentes intensivos", "#f4511e"), (r"permanentes", "#ff8a65"), (r"transitorios intensivos", "#ffb300"), (r"transitorios", "#ffd54f"),
           (r"pastoreo intensivo", "#fff176"), (r"pastoreo", "#fff9c4"), (r"agrosilvopast", "#bcaaa4"), (r"agrosilv", "#a1887f"),
           (r"silvopast", "#d7ccc8"), (r"forestal(es)? productor", "#8d6e63"), (r"forestal(es)? protector|protectores productores", "#6d4c41"),
           (r"urbano|centro poblado", "#616161")]
def color(n):
    for rx, c in COLORES:
        if re.search(rx, n, re.I): return c
    return "#9e9e9e"

ley, idx, feats, grupos = [], {}, [], {}
for a in archivos:
    info = pyogrio.read_info(a)
    tr = Transformer.from_crs(CRS.from_wkt(info["crs"]) if info["crs"].startswith(("PROJCS", "GEOGCS", "PROJCRS")) else info["crs"], 4326, always_xy=True)
    m, _, geom, fl = pyogrio.raw.read(a, columns=["CAT_ORD", "ZO_US_MA", "SZO_US_M", "DESCRIP"])
    d = dict(zip(m["fields"], fl))
    for i, g in enumerate(geom):
        if g is None: continue
        sh = shapely.force_2d(shapely.from_wkb(g))
        if sh.is_empty: continue
        ha = sh.area / 1e4 if not info["crs"].endswith("3857") else None
        sh = shapely.transform(sh, lambda xy: __import__('numpy').column_stack(tr.transform(xy[:, 0], xy[:, 1])))
        if ha is None:   # Web Mercator: area from geographic shape
            ha = abs(shapely.area(sh)) * (111320 * 110574 * 0.997) / 1e4
        n = bonito(d["DESCRIP"][i]); c, z = d["CAT_ORD"][i] or "", d["ZO_US_MA"][i] or ""
        k = (c, z, n)
        if k not in idx:
            idx[k] = len(ley); ley.append({"n": n, "c": color(n), "cat": CAT.get(c, ""), "zona": ZONA.get((c, z), ""), "ha": 0, "k": c + z})
        ley[idx[k]]["ha"] += ha
        grupos.setdefault(idx[k], []).append(sh.buffer(0))
# neighbouring polygons of the same category are dissolved into one (far fewer shapes), then simplified (~11 m)
HA = 111320 * 110574 * 0.997 / 1e4
for li, gs in grupos.items():
    u = unary_union(gs)
    for pg in (u.geoms if hasattr(u, "geoms") else [u]):
        pg = shapely.set_precision(pg.simplify(0.0001), 0.00001)
        if pg.is_empty or pg.area * HA < 0.5: continue   # slivers under 0.5 ha left out (~1 % of the area)
        feats.append({"type": "Feature", "properties": {"l": li, "ha": round(pg.area * HA, 1)}, "geometry": shapely.geometry.mapping(pg)})

def redondear(o):
    if isinstance(o, float): return round(o, 5)
    if isinstance(o, (list, tuple)): return [redondear(x) for x in o]
    return o
for f in feats: f["geometry"]["coordinates"] = redondear(f["geometry"]["coordinates"])
# legend order: category, zone, then larger first; renumber
orden = sorted(range(len(ley)), key=lambda i: (ley[i]["k"], -ley[i]["ha"]))
nuevo = {o: i for i, o in enumerate(orden)}
ley = [ley[o] for o in orden]
for l in ley: l["ha"] = round(l["ha"]); del l["k"]
for f in feats: f["properties"]["l"] = nuevo[f["properties"]["l"]]
# big polygons first so small ones are drawn on top
feats.sort(key=lambda f: -f["properties"]["ha"])
out = {"pomca": cod, "fuente": "Zonificación ambiental del POMCA (Cortolima), archivos entregados por la Cruz Roja Tolima",
       "leyenda": ley, "fc": {"type": "FeatureCollection", "features": feats}}
p = os.path.join(RAIZ, cod + ".json")
json.dump(out, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
print(cod, len(feats), "polígonos,", len(ley), "categorías,", os.path.getsize(p) // 1024, "KB")
for l in ley: print(f"  {l['c']} {l['ha']:>8} ha  {l['zona']} · {l['n']}")
# list of POMCA with a zonificación file (read by cuencas.js)
lista = sorted(f[:-5] for f in os.listdir(RAIZ) if f.endswith(".json") and f != "indice.json")
json.dump(lista, open(os.path.join(RAIZ, "indice.json"), "w"))
