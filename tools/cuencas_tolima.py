#!/usr/bin/env python3
"""🏞️ Cuencas (POMCA) del Tolima para el tablero (index.html) y la vista 3D compartida (edif3d.js: Planificación y Análisis).
Misma fuente que el simulacro del Combeima (tools/simulacro_cuencas.py), ahora para todo el departamento:
servicios ArcGIS públicos de CORTOLIMA (sia.cortolima.gov.co).

· POMCAS_adoptados, capa 1 «Limite POMCAS Adoptados»: el límite de cada POMCA adoptado (todos los del Tolima).
· SZH/SZH_NSS_MCC_2022, capa 0: microcuencas 1:25.000 (2022). COD_MICROC = SZH.subcuenca.tramo.microcuenca (p. ej. 2121.10.4.32).
· Hidrologia/Drenajes_Tolima, capa 0: drenajes 1:25.000 con ORDEN 1 = corriente principal de la microcuenca, 2 = afluente.

Salida (GeoJSON en WGS84, 5 decimales):
  data/cuencas/indice.json   límites POMCA + corrientes principales (ORDEN 1) de todo el Tolima + lista de subzonas con su caja
  data/cuencas/szh/<SZH>.json  microcuencas y todos los drenajes de una subzona hidrográfica (se cargan solo al acercarse)
Uso: python3 tools/cuencas_tolima.py      (unos minutos; el servidor de Cortolima a veces responde 500 por un rato)
     python3 tools/cuencas_tolima.py --limites   solo los límites de los 24 POMCA desde la copia de Cortolima en ArcGIS Online
       («Áreas Objeto de POMCA», adoptados y sin adoptar); conserva las microcuencas y quebradas que ya estén en data/cuencas.
     python3 tools/cuencas_tolima.py --aligerar  solo el paso final (se hace solo al terminar la descarga): sin microcuencas,
       drenajes simplificados con el POMCA de cada uno, y en el índice solo los ríos.
"""
import json, os, sys, time, urllib.parse, urllib.request
from collections import defaultdict

C = "https://sia.cortolima.gov.co/arcgis/rest/services/"
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cuencas")
MC = "SZH/SZH_NSS_MCC_2022/MapServer/0"
DR = "Hidrologia/Drenajes_Tolima/MapServer/0"

def pedir(url, intentos=5):
    for k in range(intentos):
        try:
            return json.load(urllib.request.urlopen(url, timeout=240))
        except Exception as e:  # 500 del servidor, cortes: reintentar con espera creciente
            if k == intentos - 1:
                raise
            print("  reintento", k + 1, e, file=sys.stderr)
            time.sleep(10 * (k + 1))

def consulta(svc, where, campos, simp, pagina=1000):
    feats, off = [], 0
    while True:
        q = {"where": where, "outFields": campos, "outSR": 4326, "geometryPrecision": 5, "maxAllowableOffset": simp,
             "resultOffset": off, "resultRecordCount": pagina, "orderByFields": "OBJECTID", "f": "geojson"}
        d = pedir(C + svc + "/query?" + urllib.parse.urlencode(q))
        if "error" in d:
            raise RuntimeError(svc + ": " + json.dumps(d["error"]))
        fs = d.get("features", [])
        feats += [f for f in fs if f.get("geometry")]
        if len(fs) < pagina and not d.get("properties", {}).get("exceededTransferLimit"):
            return feats
        off += len(fs)

AGOL = ("https://services2.arcgis.com/7tTyW38oqNslR5t7/arcgis/rest/services/"
        "Subzonas_Hidrogr%C3%A1ficas_y_Niveles_Subsiguientes_del_Tolima/FeatureServer/0/query?")

def area_ha(g):
    import math
    def ring(r):
        a = 0
        for i in range(len(r)):
            x1, y1 = r[i - 1]; x2, y2 = r[i]
            a += (x1 + x2) * (y2 - y1)
        return abs(a / 2) * 111320 * 110570 * math.cos(math.radians(4.2)) / 1e4
    ps = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    return round(sum(ring(p[0]) - sum(ring(h) for h in p[1:]) for p in ps), 1)

def pomca_agol():
    """Los 24 POMCA del Tolima (adoptados y sin adoptar) desde ArcGIS Online de Cortolima, mismo formato que POMCAS_adoptados."""
    q = {"where": "1=1", "outFields": "NOM_POMCA,EST_POMCA,CODPOMCA", "outSR": 4326, "geometryPrecision": 5,
         "maxAllowableOffset": 0.0004, "f": "geojson"}
    fs = [f for f in pedir(AGOL + urllib.parse.urlencode(q)).get("features", []) if f.get("geometry")]
    for f in fs:
        p = f["properties"]
        f["properties"] = {"POMCA_ADOPTADO": p["NOM_POMCA"], "EST_POMCA": p["EST_POMCA"], "AREA_ha": area_ha(f["geometry"]), "COD": p["CODPOMCA"]}
    return sorted(fs, key=lambda f: f["properties"]["COD"])

def fc(fs, props):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {k: f["properties"].get(v) for k, v in props.items()},
                                                       "geometry": f["geometry"]} for f in fs]}

def caja(fs):
    w = s = 999; e = n = -999
    def pts(c):
        if isinstance(c[0], (int, float)):
            yield c
        else:
            for x in c:
                yield from pts(x)
    for f in fs:
        for x, y in pts(f["geometry"]["coordinates"]):
            w, e, s, n = min(w, x), max(e, x), min(s, y), max(n, y)
    return [round(w, 4), round(s, 4), round(e, 4), round(n, 4)]

def orden(f):
    try:
        f["properties"]["ORDEN"] = int(f["properties"].get("ORDEN") or 0)
    except ValueError:
        f["properties"]["ORDEN"] = 0
    return f

def limpio(t):
    return (t or "").strip() or None

def aligerar():
    """Microcuencas fuera (no se dibujan: Jack 2026-12-20), cada drenaje con el código de su POMCA (pcod), drenajes simplificados
    (~11 m); en el índice solo los ríos («Río …», ORDEN 1) más simplificados, para la vista general de todo el Tolima."""
    import re, shapely
    ind = json.load(open(os.path.join(RAIZ, "indice.json")))
    pom = [(f["properties"]["cod"], shapely.geometry.shape(f["geometry"]).buffer(0)) for f in ind["pomca"]["features"]]
    arbol = shapely.STRtree([g for _, g in pom])
    def pcod(g):
        c = g.interpolate(0.5, normalized=True) if g.geom_type == "LineString" else max(g.geoms, key=lambda x: x.length).interpolate(0.5, normalized=True)
        for i in arbol.query(c, predicate="within"): return pom[i][0]
        i = arbol.nearest(c); return pom[i][0]
    def geo(g, tol):
        g = shapely.set_precision(g.simplify(tol), 0.00001)
        return json.loads(shapely.to_geojson(g)) if not g.is_empty else None
    for s in ind["szh"]:
        p = os.path.join(RAIZ, "szh", s["cod"] + ".json"); d = json.load(open(p))
        dr = []
        for f in d["dr"]["features"]:
            g = shapely.geometry.shape(f["geometry"]); gj = geo(g, 0.0001)
            if not gj: continue
            pr = {k: v for k, v in f["properties"].items() if v not in (None, "")}; pr["pcod"] = pcod(g)
            if pr.get("n"):
                n = re.sub(r"\s+", " ", pr["n"]).strip()
                n = re.sub(r"^(Quebada|Querbrada|Quebrado|Quebrad|Qda\.?|Q\.)\s", "Quebrada ", n)
                n = re.sub(r"^Rio\b", "Río", n); n = re.sub(r"^Zanjon\b", "Zanjón", n)
                if n: pr["n"] = n
                else: del pr["n"]
            dr.append({"type": "Feature", "properties": pr, "geometry": gj})
        d["mc"] = {"type": "FeatureCollection", "features": []}; d["dr"]["features"] = dr
        json.dump(d, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
        s["mc"] = 0; s["kb"] = os.path.getsize(p) // 1024
        print(" ", s["cod"], len(dr), "drenajes,", s["kb"], "KB")
    rios = []
    for f in ind["rios"]["features"]:
        n = re.sub(r"^Rio\b", "Río", re.sub(r"\s+", " ", f["properties"].get("n") or "").strip())
        if not re.match(r"(?i)r[ií]o ", n): continue
        g = shapely.geometry.shape(f["geometry"]); gj = geo(g, 0.0004)
        if gj: rios.append({"type": "Feature", "properties": {"n": n, "o": 1, "cod": f["properties"].get("cod"), "pcod": pcod(g)}, "geometry": gj})
    ind["rios"]["features"] = rios
    ind["fuente"] = ("CORTOLIMA: límites de los 24 POMCA del Tolima (Áreas Objeto de POMCA, ArcGIS Online de Cortolima); "
                     "drenajes 1:25.000 de sia.cortolima.gov.co")
    json.dump(ind, open(os.path.join(RAIZ, "indice.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print("indice.json", os.path.getsize(os.path.join(RAIZ, "indice.json")) // 1024, "KB,", len(rios), "ríos")

if __name__ == "__main__":
    os.makedirs(os.path.join(RAIZ, "szh"), exist_ok=True)
    if "--aligerar" in sys.argv:
        aligerar(); sys.exit()
    if "--limites" in sys.argv:
        ind = json.load(open(os.path.join(RAIZ, "indice.json")))
        pom = pomca_agol()
        ind["pomca"] = fc(pom, {"n": "POMCA_ADOPTADO", "est": "EST_POMCA", "ha": "AREA_ha", "cod": "COD"})
        ind["fuente"] = ("CORTOLIMA: límites de los 24 POMCA del Tolima (Áreas Objeto de POMCA, ArcGIS Online de Cortolima); "
                         + "microcuencas SZH_NSS_MCC 1:25.000 (2022) y drenajes 1:25.000 de sia.cortolima.gov.co donde ya se descargaron")
        ind["fecha"] = time.strftime("%Y-%m-%d")
        json.dump(ind, open(os.path.join(RAIZ, "indice.json"), "w"), ensure_ascii=False, separators=(",", ":"))
        print(len(pom), "POMCA;", os.path.getsize(os.path.join(RAIZ, "indice.json")) // 1024, "KB")
        sys.exit()
    try:
        pomca = pomca_agol()
    except Exception as e:
        print("ArcGIS Online no respondió, solo POMCA adoptados:", e, file=sys.stderr)
        pomca = consulta("POMCAS_adoptados/MapServer/1", "1=1", "POMCA_ADOPTADO,EST_POMCA,AREA_ha", 0.0004)
    print(len(pomca), "POMCA")
    mc = consulta(MC, "1=1", "MICROC,COD_MICROC,NIVEL_1,NIVEL_2,NIVEL_3", 0.0001)
    print(len(mc), "microcuencas")
    grupos = defaultdict(list)
    for f in mc:
        cod = str(f["properties"].get("COD_MICROC") or "")
        if cod[:4].isdigit():
            grupos[cod[:4]].append(f)
    szh, rios = [], []
    for cod, fs in sorted(grupos.items()):
        dr = [orden(f) for f in consulta(DR, f"COD_MICROC LIKE '{cod}%'", "NMG,ORDEN,MICROC,COD_MICROC", 0.00005)]
        # la corriente principal de cada microcuenca va también al índice (todo el Tolima), más simplificada
        rios += [f for f in consulta(DR, f"COD_MICROC LIKE '{cod}%' AND ORDEN = 1", "NMG,ORDEN,COD_MICROC", 0.0003) if f.get("geometry")]
        out = {"szh": cod,
               "mc": fc(fs, {"n": "MICROC", "cod": "COD_MICROC", "n1": "NIVEL_1", "n2": "NIVEL_2"}),
               "dr": fc(dr, {"n": "NMG", "o": "ORDEN", "cod": "COD_MICROC"})}
        for f in out["mc"]["features"]:
            for k in ("n", "n1", "n2"):
                f["properties"][k] = limpio(f["properties"][k])
        json.dump(out, open(os.path.join(RAIZ, "szh", cod + ".json"), "w"), ensure_ascii=False, separators=(",", ":"))
        # nombre de la subzona: el NIVEL_1 más común no sirve (es la subcuenca); se toma del POMCA si lo hay, si no del río principal
        szh.append({"cod": cod, "b": caja(fs), "mc": len(fs), "dr": len(dr),
                    "kb": os.path.getsize(os.path.join(RAIZ, "szh", cod + ".json")) // 1024})
        print(" ", cod, len(fs), "microcuencas,", len(dr), "drenajes,", szh[-1]["kb"], "KB")
    ind = {"fuente": "CORTOLIMA (sia.cortolima.gov.co): límites de POMCA adoptados; microcuencas SZH_NSS_MCC 1:25.000 (2022); drenajes 1:25.000",
           "fecha": time.strftime("%Y-%m-%d"),
           "pomca": fc(pomca, {"n": "POMCA_ADOPTADO", "est": "EST_POMCA", "ha": "AREA_ha", "cod": "COD"}),
           "rios": fc(rios, {"n": "NMG", "cod": "COD_MICROC"}),
           "szh": szh}
    json.dump(ind, open(os.path.join(RAIZ, "indice.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print("indice.json", os.path.getsize(os.path.join(RAIZ, "indice.json")) // 1024, "KB")
    aligerar()
