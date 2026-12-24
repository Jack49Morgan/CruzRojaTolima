# Zonificación ambiental oficial de todos los POMCA que Cortolima publica (sia.cortolima.gov.co,
# POMCAS/ZONIFICACION_POMCAS, una capa por POMCA) → data/cuencas/zonif/<CODPOMCA>.json (mismo formato que tools/pomca_zonificacion.py).
# Uso: python3 tools/pomca_zonif_cortolima.py            (descarga las 13 capas, unos minutos; el servidor a veces responde 500)
#      python3 tools/pomca_zonif_cortolima.py --local DIR (usa DIR/<capa>.geojson ya descargados)
# Las capas tienen formatos distintos según el año del POMCA (2007-2010: categoría en Des_Zonificacion; 2014-2023: CAT_ORD /
# ZO_US_MA / SZO_US_M de la Guía MADS 2014). Todo se lleva a: categoría (n), zona de uso y manejo (zona), categoría de ordenación (cat)
# y detalle (det, la descripción original cuando agrega algo). Cada capa se recorta al límite de su POMCA en el Tolima
# (Sumapaz también cubre Cundinamarca), se simplifica (~14 m) y se omiten polígonos de menos de 0,5 ha.
import sys, os, json, re, time, unicodedata, urllib.parse, urllib.request
import shapely
from shapely.ops import unary_union

B = "https://sia.cortolima.gov.co/arcgis/rest/services/POMCAS/ZONIFICACION_POMCAS/MapServer/"
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cuencas")
ZD = os.path.join(RAIZ, "zonif"); os.makedirs(ZD, exist_ok=True)
# capa → (nombre, POMCA del Tolima donde cae; Mendarco y Guanábano son POMCA de una parte del Alto y del Medio Saldaña,
# checked by area overlap 2026-12-24)
CAPAS = {0: ("Amoyá (2022, preliminar)", "2204"), 1: ("Guarinó (2017)", "2302"), 2: ("Gualí (2014)", "2301"), 3: ("Lagunilla (2010)", "2125-02"),
         4: ("Recio y Venadillo (2019)", "2125-01"), 5: ("Totare (2019)", "2124"), 6: ("Coello (2019)", "2121"),
         7: ("Luisa y otros directos al Magdalena (2019)", "2118"), 8: ("Anamichú (2010)", "2201-03"), 9: ("Mendarco (2010)", "2201-01"),
         10: ("Guanábano (2010)", "2203"), 11: ("Prado (2007)", "2116"), 12: ("Sumapaz (2023)", "2119")}

def pedir(u):
    for k in range(6):
        try: return json.load(urllib.request.urlopen(u, timeout=240))
        except Exception as e:
            if k == 5: raise
            print("  reintento", k + 1, e, file=sys.stderr); time.sleep(10 * (k + 1))
def descargar(l):
    feats, off = [], 0
    while True:
        q = {"where": "1=1", "outFields": "*", "outSR": 4326, "geometryPrecision": 6, "maxAllowableOffset": 0.00008,
             "resultOffset": off, "resultRecordCount": 1000, "orderByFields": "OBJECTID", "f": "geojson"}
        d = pedir(B + f"{l}/query?" + urllib.parse.urlencode(q))
        if "error" in d: raise RuntimeError(json.dumps(d["error"]))
        fs = d.get("features", []); feats += [f for f in fs if f.get("geometry")]
        if len(fs) < 1000 and not d.get("properties", {}).get("exceededTransferLimit"): return feats
        off += len(fs)

def forma(g):
    """polygon from GeoJSON, keeping x, y only (some layers carry z = null)"""
    def c2(c): return [c2(x) for x in c] if isinstance(c[0], list) else [c[0], c[1]]
    try: return shapely.geometry.shape({"type": g["type"], "coordinates": c2(g["coordinates"])}).buffer(0)
    except Exception: return shapely.Polygon()
def sa(s): return "".join(c for c in unicodedata.normalize("NFD", s or "") if unicodedata.category(c) != "Mn").lower()
ARREGLOS = [(r"\bconservacion\b", "conservación"), (r"\binundacion\b", "inundación"), (r"\bvolcanica\b", "volcánica"),
            (r"\becologica\b", "ecológica"), (r"\bparamos?\b", lambda m: "páramo" + m.group(0)[6:]), (r"\bagrosilvicolas\b", "agrosilvícolas"),
            (r"\brecuperacion\b", "recuperación"), (r"\brestauracion\b", "restauración"), (r"\bproteccion\b", "protección"),
            (r"\brecreacion\b", "recreación"), (r"\bareas?\b", lambda m: "área" + m.group(0)[4:]), (r"\bremocion\b", "remoción"),
            (r"\bhidrico\b", "hídrico"), (r"\bmultiple\b", "múltiple"), (r"\bagricola\b", "agrícola"), (r"\bcana\b", "caña"),
            (r"\bcafe\b", "café"), (r"\bplatano\b", "plátano"), (r"\brehabilitacion\b", "rehabilitación"), (r"\bproduccion\b", "producción"),
            (r"\bganaderia\b", "ganadería"), (r"\bproposito\b", "propósito"), (r"\bcalido\b", "cálido"), (r"\bfrio\b", "frío"),
            (r"\bsignificancia\b", "significancia"), (r"\bescenica\b", "escénica"), (r"\bpaisajistica\b", "paisajística"),
            (r"\bdegradacion\b", "degradación"), (r"\berosion\b", "erosión"), (r"\bhidrica\b", "hídrica"), (r"\bcontaminacion\b", "contaminación"),
            (r"\btambien\b", "también"), (r"\bsilvicolas\b", "silvícolas"), (r"\bpecuaria\b", "pecuaria"), (r"\bminero energetico\b", "minero-energético"),
            (r"\bvegetacion\b", "vegetación"), (r"\bpreservacion\b", "preservación"), (r"\breservas?\b", lambda m: m.group(0))]
def bonito(s):
    s = re.sub(r"\s+", " ", str(s or "").replace("_", " ").replace("\r", " ").replace("\n", " ")).strip(" ,.*")
    s = re.sub(r"\s*\((CTS|ASP|SPA|CPI|FPR|PIN|AGS|CPS|FPD)\)$", "", s)
    s = s.replace("recuperaciónde", "recuperación de").replace("agro silvícolas", "agrosilvícolas").replace("agrosilvo pastoriles", "agrosilvopastoriles")
    for rx, b in ARREGLOS: s = re.sub(rx, b, s, flags=re.I) if callable(b) else re.sub(rx, lambda m, b=b: b if m.group(0).islower() else b[0].upper() + b[1:], s, flags=re.I)
    s = s.replace("semi intensiv", "semiintensiv").replace("semi-intensiv", "semiintensiv").replace("Sistema forestal", "Sistemas forestales")
    s = re.sub(r"Sistemas forestales (productor|protector)\b", lambda m: "Sistemas forestales " + m.group(1) + "es", s)
    s = re.sub(r"\bparque nacionales\b", "parques nacionales", s)
    if s.isupper(): s = s.capitalize()
    t = sa(s)
    if re.search(r"predios.*(1 ?%|111)", t): s = "Predios artículo 111 (1 % para el agua)"
    elif re.search(r"predios.*cortolima|predios de la corporacion", t): s = "Predios de Cortolima"
    s = re.sub(r"\barticulo\b", "artículo", s); s = re.sub(r"\bordenacion\b", "ordenación", s); s = re.sub(r"\brios\b", "ríos", s)
    s = s.replace("Barragan", "Barragán")
    return s[0].upper() + s[1:] if s else "Sin categoría"

CAT = {"01": "Conservación y protección ambiental", "02": "Uso múltiple"}
ZONA = {("01", "01"): "Áreas protegidas", ("01", "02"): "Áreas de protección", ("01", "03"): "Áreas de restauración",
        ("02", "02"): "Áreas de protección", ("02", "03"): "Áreas de restauración",
        ("02", "04"): "Áreas para la producción agrícola, ganadera y de uso sostenible", ("02", "05"): "Áreas urbanas"}
SUBZ = {"01": "Áreas del SINAP", "02": "Áreas complementarias para la conservación", "03": "Áreas de importancia ambiental",
        "04": "Áreas con reglamentación especial", "05": "Áreas de amenazas naturales", "06": "Áreas de restauración ecológica",
        "07": "Áreas de rehabilitación", "08": "Áreas de recuperación para el uso múltiple", "09": "Áreas agrícolas",
        "10": "Áreas agrosilvopastoriles", "11": "Áreas urbanas"}
# zone of use from the category name (old POMCA without codes)
ZREGLAS = [(r"parque|sinap|reserva forestal protectora|sociedad civil|distrito de manejo", ("01", "Áreas protegidas")),
           (r"urban|centro poblado|cabecera|zona urbana|articulo 31", ("02", "Áreas urbanas")),
           (r"recuperacion para el uso|deterioro ambiental", ("02", "Áreas de restauración")),
           (r"restauracion|rehabilitacion|degradadas", ("01", "Áreas de restauración")),
           (r"cultivo|pastoreo|agroforest|silvopast|agrosilv|forestales? protectores? productores?|forestal productor|forestal protector|comando y control|agricola|produccion",
            ("02", "Áreas para la producción agrícola, ganadera y de uso sostenible")),
           (r".", ("01", "Áreas de protección"))]
def zona_de(n):
    for rx, (c, z) in ZREGLAS:
        if re.search(rx, sa(n)): return c, z

def norm(l, p):
    """→ (categoría, zona, cat, detalle) for one polygon of layer l"""
    g = lambda *k: next((p[x] for x in k if p.get(x) not in (None, "")), "")
    if l == 1:   # Guarinó: DESCRIP_ is the ecosystem, the use subzone is SubZon_Uso
        c, z, sz = g("CAT_ORD_"), g("ZON_USO_MA_"), str(g("SubZon_Uso")).zfill(2)
        return SUBZ.get(sz, "Sin subzona"), ZONA.get((c, z), ""), CAT.get(c, ""), bonito(g("DESCRIP_"))
    if l == 2:   # Gualí: text fields
        n = bonito(g("DESC_ZON")); zt = sa(g("ZON_USOMAN"))
        m = re.match(r"(?i)(cp|zu) (.+)", n)
        if m: return ("Centro poblado" if m.group(1).lower() == "cp" else "Suelo urbano"), "Áreas urbanas", "Uso múltiple", m.group(2)
        z = "Áreas urbanas" if "urban" in zt else "Áreas de restauración" if "restaur" in zt else "Áreas protegidas" if "protegid" in zt \
            else "Áreas de protección" if "proteccion" in zt else "Áreas para la producción agrícola, ganadera y de uso sostenible"
        return n, z, ("Uso múltiple" if "multiple" in sa(g("CAT_ORD")) else "Conservación y protección ambiental"), bonito(g("SZON_USOMA"))
    if "Des_Zonificacion" in p:   # 2007-2010
        n = bonito(g("Des_Zonificacion")); c, z = zona_de(n)
        return n, z, CAT[c], bonito(g("DESCRIP", "DESCRIPCION", "DESCRIPCIO"))
    c, z = g("CAT_ORD"), g("ZO_US_MA")
    n = bonito(g("DESCRIP"))
    if sa(n) in ("proteccion", "restauracion"): n = "Otras " + ZONA.get((c, z), n).lower()   # Amoyá: generic «Proteccion» / «Restauracion»
    return n, ZONA.get((c, z), zona_de(n)[1]), CAT.get(c, ""), ""

COLORES = [(r"parque|sociedad civil|reserva forestal protectora|reservas? (comunitarias|natural)|distrito de|sinap|parques nacionales|mistela|quinini|futuras generaciones|oseras", "#1b5e20"),
           (r"volc", "#8e24aa"), (r"avenidas|flujos torrenciales", "#b71c1c"), (r"inundaci", "#5e35b1"), (r"movimientos en masa|remocion|amenaza", "#e53935"),
           (r"paramo|chili|cruz verde", "#4db6ac"), (r"humedal|ramsar|cuerpos de agua|ronda|recarga|acuifer|hidric", "#29b6f6"),
           (r"bosque seco", "#9e9d24"), (r"faja forestal|area forestal protectora|bosques? protector", "#2e7d32"),
           (r"aves|aicas|biodiversidad|fauna", "#00897b"), (r"ley 2|central|reserva forestal", "#388e3c"),
           (r"vegetacion natural|bosques municipales|complementarias", "#66bb6a"), (r"especial significancia|importancia ambiental|arqueolog|interes", "#26a69a"),
           (r"naturaleza|turismo|belleza", "#81c784"), (r"predios|adquiridos|comprados", "#00695c"), (r"prioridad", "#43a047"),
           (r"restauracion ecol|requieren proteccion|rehabilit", "#c0ca33"), (r"manejo sostenible", "#d4e157"),
           (r"uso multiple|deterioro|recuperacion", "#ffb74d"),
           (r"permanentes intensivos", "#f4511e"), (r"permanentes", "#ff8a65"), (r"transitorios intensivos|semestral", "#ffb300"), (r"transitorios", "#ffd54f"),
           (r"pastoreo intensivo|pecuaria", "#fff176"), (r"pastoreo", "#fff9c4"), (r"agrosilvopast", "#bcaaa4"), (r"agrosilv|agroforest", "#a1887f"),
           (r"silvopast", "#d7ccc8"), (r"forestales? productor|forestal comercial", "#8d6e63"), (r"forestales? protector", "#6d4c41"),
           (r"comando y control|minero", "#78909c"), (r"urban|centro poblado|cabecera|articulo 31", "#616161"), (r"agricola", "#ffd54f")]
POR_ZONA = {"Áreas protegidas": "#1b5e20", "Áreas de protección": "#66bb6a", "Áreas de restauración": "#c0ca33",
            "Áreas para la producción agrícola, ganadera y de uso sostenible": "#ffd54f", "Áreas urbanas": "#616161"}
def color(n, zona=""):
    for rx, c in COLORES:
        if re.search(rx, sa(n)): return c
    return POR_ZONA.get(zona, "#9e9e9e")
ORDEN_Z = ["Áreas protegidas", "Áreas de protección", "Áreas de restauración", "Áreas para la producción agrícola, ganadera y de uso sostenible", "Áreas urbanas", ""]

def main():
    local = sys.argv[sys.argv.index("--local") + 1] if "--local" in sys.argv else None
    I = json.load(open(os.path.join(RAIZ, "indice.json")))
    pom = [(f["properties"]["cod"], shapely.geometry.shape(f["geometry"]).buffer(0)) for f in I["pomca"]["features"]]
    HA = 111320 * 110574 * 0.997 / 1e4
    salida = {}
    POM = dict(pom)
    for l, (nombre, cod) in CAPAS.items():
        fs = json.load(open(os.path.join(local, f"{l}.geojson")))["features"] if local else descargar(l)
        geos = [forma(f["geometry"]) for f in fs]
        pg = POM[cod]
        print(f"capa {l} {nombre}: {len(fs)} polígonos → POMCA {cod}", flush=True)
        S = salida.setdefault(cod, {"capas": [], "ley": [], "idx": {}, "grupos": {}})
        S["capas"].append(nombre)
        pp = shapely.prepared.prep(pg)
        for f, g in zip(fs, geos):
            if g.is_empty or not pp.intersects(g): continue
            if not pp.contains(g): g = g.intersection(pg)
            n, z, c, det = norm(l, f["properties"])
            if det and sa(det) == sa(n): det = ""
            k = (n, z)
            if k not in S["idx"]:
                S["idx"][k] = len(S["ley"]); S["ley"].append({"n": n, "c": color(n, z), "cat": c, "zona": z, "ha": 0})
            i = S["idx"][k]; S["ley"][i]["ha"] += g.area * HA
            S["grupos"].setdefault((i, det), []).append(g)
    lista = []
    for cod, S in salida.items():
        feats = []
        for (i, det), gs in S["grupos"].items():
            u = unary_union(gs)
            for pg in (u.geoms if hasattr(u, "geoms") else [u]):
                if pg.geom_type != "Polygon": continue
                pg = shapely.set_precision(pg.simplify(0.00013), 0.00001)
                if pg.is_empty or pg.area * HA < 0.5: continue
                pr = {"l": i, "ha": round(pg.area * HA, 1)}
                if det: pr["det"] = det
                feats.append({"type": "Feature", "properties": pr, "geometry": shapely.geometry.mapping(pg)})
        ley = S["ley"]
        orden = sorted(range(len(ley)), key=lambda i: (ORDEN_Z.index(ley[i]["zona"]) if ley[i]["zona"] in ORDEN_Z else 9, -ley[i]["ha"]))
        nuevo = {o: k for k, o in enumerate(orden)}; ley = [ley[o] for o in orden]
        for x in ley: x["ha"] = round(x["ha"])
        for f in feats: f["properties"]["l"] = nuevo[f["properties"]["l"]]
        feats.sort(key=lambda f: -f["properties"]["ha"])
        def r5(o): return round(o, 5) if isinstance(o, float) else [r5(x) for x in o] if isinstance(o, (list, tuple)) else o
        for f in feats: f["geometry"]["coordinates"] = r5(f["geometry"]["coordinates"])
        out = {"pomca": cod, "plan": " + ".join(S["capas"]), "fuente": "CORTOLIMA, zonificación ambiental del POMCA " + " + ".join(S["capas"]) + " (sia.cortolima.gov.co, POMCAS/ZONIFICACION_POMCAS)",
               "leyenda": ley, "fc": {"type": "FeatureCollection", "features": feats}}
        p = os.path.join(ZD, cod + ".json"); json.dump(out, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
        print(f"  {cod}: {len(feats)} polígonos, {len(ley)} categorías, {os.path.getsize(p) // 1024} KB")
        for x in ley: print(f"     {x['c']} {x['ha']:>7} ha {x['zona'][:22]:22} · {x['n']}")
    lista = sorted(f[:-5] for f in os.listdir(ZD) if f.endswith(".json") and f != "indice.json")
    json.dump(lista, open(os.path.join(ZD, "indice.json"), "w"))
    print("zonificación:", lista)

if __name__ == "__main__":
    import shapely.prepared
    main()
