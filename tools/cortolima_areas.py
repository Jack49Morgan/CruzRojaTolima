# Áreas protegidas (RUNAP) y ecosistemas estratégicos del Tolima publicados por CORTOLIMA (sia.cortolima.gov.co)
# → data/cuencas/areas.json, para el botón 🏞️ de cuencas (tablero y vistas 3D).
# Uso: python3 tools/cortolima_areas.py
# Capas:
#   AreasProtegidas/Protegidas_RUNAP/0            Registro Único Nacional de Áreas Protegidas (copia de Cortolima, con resoluciones hasta 2026): cada categoría por separado
#   AreasProtegidas/HumedalesPlanManejo/0         humedales con plan de manejo (Cortolima 2020)
#   AreasProtegidas/BosqueSeco/0                  bosque seco tropical (IAvH 1:100.000, 2012)
#   AreasProtegidas/ComplejosParamos/0            complejos de páramo delimitados (MADS 2018)
#   TematicaTolima/Reserva_CentralLey2da_2022/0   Reserva Forestal Central de Ley 2ª, zonificación (MADS Res. 1922, 2022)
# Cada polígono: g (grupo, índice en "grupos"), n (nombre), d (detalle: resolución, municipio…), ha. Simplificado ~15 m.
import json, re, os, sys, time, urllib.parse, urllib.request
import shapely

C = "https://sia.cortolima.gov.co/arcgis/rest/services/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cuencas", "areas.json")
HA = 111320 * 110574 * 0.997 / 1e4

def pedir(u):
    for k in range(6):
        try: return json.load(urllib.request.urlopen(u, timeout=240))
        except Exception as e:
            if k == 5: raise
            print("  reintento", k + 1, e, file=sys.stderr); time.sleep(10 * (k + 1))
def consulta(svc, campos):
    feats, off = [], 0
    while True:
        q = {"where": "1=1", "outFields": campos, "outSR": 4326, "geometryPrecision": 6, "maxAllowableOffset": 0.0001,
             "resultOffset": off, "resultRecordCount": 1000, "orderByFields": "OBJECTID", "f": "geojson"}
        d = pedir(C + svc + "/query?" + urllib.parse.urlencode(q))
        if "error" in d: raise RuntimeError(svc + ": " + json.dumps(d["error"]))
        fs = d.get("features", []); feats += [f for f in fs if f.get("geometry")]
        if len(fs) < 1000 and not d.get("properties", {}).get("exceededTransferLimit"): return feats
        off += len(fs)
def forma(g):
    def c2(c): return [c2(x) for x in c] if isinstance(c[0], list) else [c[0], c[1]]
    try: return shapely.geometry.shape({"type": g["type"], "coordinates": c2(g["coordinates"])}).buffer(0)
    except Exception: return shapely.Polygon()
# accents and underscores the source tables lost
ARREGLOS = [(r"(\d)_(\d)", r"\1 del \2"), (r"_", " "), (r"\bResolucion\b", "Resolución"), (r"\bIbague\b", "Ibagué"), (r"\bMachin\b", "Machín"), (r"\bCastano\b", "Castaño"),
            (r"\bPenon\b", "Peñón"), (r"\bSantisima\b", "Santísima"), (r"\bRio\b", "Río"), (r"\bJabiru\b", "Jabirú"), (r"\bSaman\b", "Samán")]
def limpio(s):
    s = " ".join(str(s or "").split()).strip()
    for a, b in ARREGLOS: s = re.sub(a, b, s)
    return " ".join(s.split())

# group key → (label, colour, section); RUNAP categories in the order of the national system
RUNAP = {"Parque Nacional Natural": ("Parques Nacionales Naturales", "#1b5e20"),
         "Santuario de Flora": ("Santuarios de flora", "#33691e"),
         "Reservas Forestales Protectoras Nacionales": ("Reservas forestales protectoras nacionales", "#2e7d32"),
         "Parques Naturales Regionales": ("Parques naturales regionales", "#00796b"),
         "Reservas Forestales Protectoras Regionales": ("Reservas forestales protectoras regionales", "#43a047"),
         "Distritos de Conservacion de Suelos": ("Distritos de conservación de suelos", "#827717"),
         "Distritos de Manejo Integrado": ("Distritos de manejo integrado", "#689f38"),
         "Reserva Natural de la Sociedad Civil": ("Reservas naturales de la sociedad civil", "#ad1457")}
grupos, feats = [], []
def grupo(clave, n, c, sec):
    for i, g in enumerate(grupos):
        if g["k"] == clave: return i
    grupos.append({"k": clave, "n": n, "c": c, "sec": sec}); return len(grupos) - 1
def poner(gi, geom, n, d, tol=0.00013):
    g = forma(geom)
    if g.is_empty: return
    for pg in (g.geoms if hasattr(g, "geoms") else [g]):
        if pg.geom_type != "Polygon": continue
        ha = pg.area * HA
        pg = shapely.set_precision(pg.simplify(tol), 0.00001)
        if pg.is_empty or ha < 0.3: continue
        p = {"g": gi, "ha": round(ha, 1)}
        if n: p["n"] = n
        if d: p["d"] = d
        feats.append({"type": "Feature", "properties": p, "geometry": json.loads(shapely.to_geojson(pg))})

print("RUNAP…")
for f in consulta("AreasProtegidas/Protegidas_RUNAP/MapServer/0", "nombre,categoria,resolucion,organizaci"):
    p = f["properties"]; cat = limpio(p["categoria"])
    n, c = RUNAP.get(cat, (cat, "#558b2f"))
    poner(grupo("runap:" + cat, n, c, "runap"), f["geometry"], limpio(p["nombre"]),
          " · ".join(x for x in (limpio(p["resolucion"]), limpio(p["organizaci"])) if x))
print("humedales…")
for f in consulta("AreasProtegidas/HumedalesPlanManejo/MapServer/0", "NOMBRE_GEO,Municipio,Vereda,Res_Aproba"):
    p = f["properties"]
    poner(grupo("humedal", "Humedales con plan de manejo", "#0288d1", "eco"), f["geometry"], limpio(p["NOMBRE_GEO"]),
          " · ".join(x for x in (limpio(p["Vereda"]), limpio(p["Municipio"]), limpio(p["Res_Aproba"])) if x))
print("bosque seco…")
for f in consulta("AreasProtegidas/BosqueSeco/MapServer/0", "COBERTURA"):
    poner(grupo("bst", "Bosque seco tropical", "#9e9d24", "eco"), f["geometry"], "Bosque seco tropical", "")
print("páramos…")
for f in consulta("AreasProtegidas/ComplejosParamos/MapServer/0", "Complejo_paramo,Sector,Adopcion"):
    p = f["properties"]
    poner(grupo("paramo", "Complejos de páramo (MADS 2018)", "#4db6ac", "eco"), f["geometry"], "Páramo " + limpio(p["Complejo_paramo"]),
          " · ".join(x for x in (limpio(p["Sector"]), limpio(p["Adopcion"])) if x))
print("Ley 2ª…")
# zones: A, B and areas with an earlier zoning decision; the sustracciones (land taken out of the reserve) are left out
L2 = {"Tipo A": ("zona tipo A", "#2e7d32"), "Tipo B": ("zona tipo B", "#66bb6a"),
      "Áreas con Previa Decisión de Ordenamiento": ("áreas con previa decisión de ordenamiento", "#c5e1a5")}
for f in consulta("TematicaTolima/Reserva_CentralLey2da_2022/MapServer/0", "tipo_zoni,nom_ley2"):
    t = limpio(f["properties"]["tipo_zoni"])
    if t not in L2: continue
    n, c = L2[t]
    poner(grupo("ley2:" + t, "Reserva Forestal Central Ley 2ª, " + n, c, "ley2"), f["geometry"],
          "Reserva Forestal Central (Ley 2ª de 1959)", n[0].upper() + n[1:] + " · zonificación MADS (Res. 1922 de 2013, capa 2022)")

orden = {"runap": 0, "eco": 1, "ley2": 2}
idx = sorted(range(len(grupos)), key=lambda i: (orden[grupos[i]["sec"]], list(RUNAP).index(grupos[i]["k"][6:]) if grupos[i]["k"].startswith("runap:") and grupos[i]["k"][6:] in RUNAP else 99, grupos[i]["k"]))
nuevo = {o: i for i, o in enumerate(idx)}; grupos = [grupos[o] for o in idx]
for f in feats: f["properties"]["g"] = nuevo[f["properties"]["g"]]
for g in grupos: g["cuantos"] = sum(1 for f in feats if grupos[f["properties"]["g"]] is g)
feats.sort(key=lambda f: -f["properties"]["ha"])
out = {"fuente": "CORTOLIMA (sia.cortolima.gov.co): RUNAP (copia de Cortolima), humedales con plan de manejo 2020, bosque seco tropical IAvH 2012, complejos de páramo MADS 2018, Reserva Forestal Central Ley 2ª (MADS 2022)",
       "fecha": time.strftime("%Y-%m-%d"), "grupos": grupos, "fc": {"type": "FeatureCollection", "features": feats}}
json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
# the list of groups alone, for the on/off panel (so the 2.5 MB file loads only when a group is switched on)
json.dump({k: out[k] for k in ("fuente", "fecha", "grupos")}, open(OUT.replace(".json", "-grupos.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print(len(feats), "polígonos,", os.path.getsize(OUT) // 1024, "KB")
for g in grupos: print(f"  {g['c']} {g['cuantos']:>5}  {g['n']}")
