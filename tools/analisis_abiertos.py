# Open data for the Análisis tool, from datos.gov.co (Socrata API, no key), written to data/analisis/abiertos.json:
#   agro   per municipio (order of limites.json "mun"):
#          eva = [[cultivo, grupo, ha sembradas, ha cosechadas, toneladas], …] for the latest year of the
#                Evaluaciones Agropecuarias Municipales (EVA, MinAgricultura/UPRA, uejq-wxrr); transitory crops add
#                both semesters of that year
#          bov = [bovinos, bufalinos, predios] from the ICA vaccination census (cea5-4ctf), latest cycle
#          fr  = [ha frontera agrícola no condicionada, ha condicionada] (UPRA 1:100.000, fyc7-sbtz)
#   col    sedes educativas (MinEducación x5ay-984n, 2019, with matrícula): [lat, lon, sede, establecimiento,
#          "O"/"N" (oficial / no oficial), "U"/"R", matrícula, mun, prec, barrio o vereda]
#          prec 0 = position taken from the OpenStreetMap school with the same name nearby, 1 = MinEducación's
#          own coordinate, which is rounded to 0.01° (±600 m), 2 = no coordinate (lat, lon null; counted per municipio)
# and data/analisis/zppa.json: Zonas de Protección para la Producción de Alimentos in Tolima (UPRA, enwm-c2z6),
#   [[mun, ha, polygons as [[ [lon,lat]… ]]] ], simplified to ~10 m.
# Usage: python3 tools/analisis_abiertos.py data/analisis
import sys, os, json, re, math, unicodedata, difflib, urllib.request, urllib.parse
import shapely
from shapely.geometry import shape, mapping

out = sys.argv[1]
API = "https://www.datos.gov.co/resource/"
def q(ds, **p):
    url = API + ds + ".json?" + urllib.parse.urlencode({"$" + k: v for k, v in p.items()})
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent":"sat-tolima-analisis"}), timeout=120) as r:
        return json.load(r)
def geo(ds, **p):
    url = API + ds + ".geojson?" + urllib.parse.urlencode({"$" + k: v for k, v in p.items()})
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent":"sat-tolima-analisis"}), timeout=300) as r:
        return json.load(r)
def norm(s):
    s = unicodedata.normalize("NFD", str(s).lower()); s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s)).strip()
lim = json.load(open(os.path.join(out, "limites.json"), encoding="utf8"))
MUN = [m[0] for m in lim["mun"]]
ALIAS = {"san sebastian de mariquita":"mariquita", "armero":"armero guayabal"}
MI = {norm(n): i for i, n in enumerate(MUN)}
def mun_i(n):
    k = norm(n); k = ALIAS.get(k, k)
    if k not in MI: raise SystemExit("municipio? " + n)
    return MI[k]
num = lambda x: float(x or 0)

# --- EVA: latest year with all municipios
años = q("uejq-wxrr", select="a_o,count(*)", where="c_digo_dane_departamento='73'", group="a_o", order="a_o desc")
año = años[0]["a_o"]
eva = q("uejq-wxrr", where=f"c_digo_dane_departamento='73' and a_o='{año}'", limit=50000)
agro = [{"eva":{}, "bov":None, "fr":[0, 0]} for _ in MUN]
for r in eva:
    m = agro[mun_i(r["municipio"])]["eva"]; k = r["cultivo"]
    x = m.setdefault(k, [k, r["grupo_cultivo"], 0, 0, 0])
    x[2] += num(r.get("rea_sembrada")); x[3] += num(r.get("rea_cosechada")); x[4] += num(r.get("producci_n"))
for a in agro: a["eva"] = [[c, g, round(s, 1), round(h, 1), round(t, 1)] for c, g, s, h, t in sorted(a["eva"].values(), key=lambda x: -x[2])]

# --- ICA bovinos: latest vigencia/ciclo
ciclos = q("cea5-4ctf", select="vigencia,ciclo", where="departamento='TOLIMA'", group="vigencia,ciclo")
vig, cic = max(((float(c["vigencia"]), c["ciclo"]) for c in ciclos), key=lambda x: (x[0], x[1]))
bov = q("cea5-4ctf", where=f"departamento='TOLIMA' and vigencia={vig:g} and ciclo='{cic}'", limit=200)
for r in bov: agro[mun_i(r["municipio"])]["bov"] = [int(num(r["total_bovinos_pm"])), int(num(r["total_bufalinos_pm"])), int(num(r["total_predios_pm"]))]

# --- UPRA frontera agrícola (hectares per municipio; the shapes are not on datos.gov.co)
for r in q("fyc7-sbtz", select="municipio,tipo_front,sum(area_ha)", where="cod_depart='73'", group="municipio,tipo_front", limit=500):
    agro[mun_i(r["municipio"])]["fr"][0 if r["tipo_front"].startswith("No") else 1] += round(num(r["sum_area_ha"]))

# --- sedes educativas, placed on the OpenStreetMap school of the same name when there is one nearby
osm = json.load(open(os.path.join(out, "osm.json"), encoding="utf8"))["p"]
esc = [(p[0], p[1], norm(p[3])) for p in osm if p[2] == "educacion" and p[3]]
STOP = set("sede escuela esc rural mixta inst educ institucion educativa ie i e colegio centro educativo ce tecnica tecnico "
           "departamental nacional de del la las los el san santa nueva nuevo n no principal concentracion urbana basica primaria jardin".split())
key = lambda s: " ".join(w for w in s.split() if w not in STOP and not w.isdigit())
def dist(a, b, c, d): return 6371000 * math.hypot(math.radians(c - a), math.radians(d - b) * math.cos(math.radians(a)))
sedes = q("x5ay-984n", where="starts_with(cod_dane_municipio,'73')", limit=10000)
col, exact = [], 0
for r in sedes:
    try: la, lo = float(r["coordenada_y_sede"]), float(r["coordenada_x_sede"])
    except (KeyError, TypeError, ValueError): la = lo = 0
    ok = 2.5 < la < 5.6 and -76.5 < lo < -74
    k = key(norm(r["nombre_sede"])); best, bs = None, .72
    if k and ok:
        for a, b, n in esc:
            if abs(a - la) > .012 or abs(b - lo) > .012 or dist(la, lo, a, b) > 1300: continue
            s = difflib.SequenceMatcher(None, k, key(n)).ratio()
            if s > bs: best, bs = (a, b), s
    prec = 1 if ok else 2
    if not ok: la = lo = None
    if best: la, lo, prec = best[0], best[1], 0; exact += 1
    col.append([la and round(la, 5), lo and round(lo, 5), r["nombre_sede"].strip().title(), r["nombre_establecimiento"].strip().title(),
                "O" if r.get("cte_id_sector") == "OFICIAL" else "N", "U" if r.get("zona") == "URBANA" else "R",
                int(num(r.get("total_matricula"))), mun_i(r["municipio"]), prec, (r.get("barrio_vereda") or "").strip().title()])
print(len(col), "sedes,", exact, "placed on OpenStreetMap")

json.dump({"fuentes":{
    "eva":f"Evaluaciones Agropecuarias Municipales (EVA) {año}, MinAgricultura · UPRA, datos.gov.co uejq-wxrr",
    "bov":f"Inventario bovino y bufalino, ICA, ciclo de vacunación {cic} {vig:g}, datos.gov.co cea5-4ctf",
    "fr":"Frontera agrícola de Colombia 1:100.000, UPRA, datos.gov.co fyc7-sbtz",
    "col":"Sedes educativas, MinEducación (SIMAT/DUE 2019), datos.gov.co x5ay-984n; ubicación afinada con OpenStreetMap",
    "zppa":"Zonas de Protección para la Producción de Alimentos, UPRA, datos.gov.co enwm-c2z6"},
    "año_eva":año, "agro":agro, "col":col},
    open(os.path.join(out, "abiertos.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))

# --- ZPPA polygons
fc = geo("enwm-c2z6", where="cod_depart='73'", limit=20000)
z = []
for f in fc["features"]:
    if not f.get("geometry"): continue
    g = shapely.make_valid(shape(f["geometry"])).simplify(0.0001, preserve_topology=True)
    polys = [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon" and not p.is_empty]
    if not polys: continue
    z.append([mun_i(f["properties"]["municipio"]), round(num(f["properties"]["area_ha"]), 1),
              [[[round(x, 5), round(y, 5)] for x, y in p.exterior.coords] for p in polys]])
json.dump({"fuente":"Zonas de Protección para la Producción de Alimentos (ZPPA), UPRA, datos.gov.co enwm-c2z6", "z":z},
          open(os.path.join(out, "zppa.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print(len(z), "ZPPA polygons")
