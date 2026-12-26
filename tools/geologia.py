#!/usr/bin/env python3
"""⛏ Geología del Tolima para el Visor de lluvia 3D (geologia3d.js) → data/geologia/.

  mapa.json      unidades del mapa geológico departamental del SGC (servicio Geologia_Por_Departamentos, Tolima), líneas simplificadas ~40 m
  lineas.json    fallas y pliegues del mismo mapa. A las fallas que coinciden con la base de fallas activas del SGC (data/sismos3d/activas.json)
                 se les pone la inclinación que da el SGC; las demás quedan sin inclinación
  medidas.json   inclinaciones de capas y foliaciones medidas en campo, del mismo mapa: [lon, lat, hacia dónde baja, grados, tipo]
  unidades.json  nombre, roca, edad, espesor publicado (solo con fuente), cómo se comporta, y deslizamientos por 100 km²
                 contados con el inventario y el catálogo SIMMA del SGC (sitios distintos dentro de cada unidad)

RUM es la dirección hacia donde baja la capa (se comprobó contra los pliegues: en los sinclinales apunta al eje). BUZ = 0 en las capas
inclinadas es «sin número», no una capa plana: esas no se usan.
Uso: pip install shapely requests && python3 tools/geologia.py"""
import collections, json, math, pathlib, requests
from shapely import coverage_simplify, set_precision
from shapely.geometry import shape, mapping, Point, LineString
from shapely.strtree import STRtree

RAIZ = pathlib.Path(__file__).resolve().parent.parent; SAL = RAIZ / "data/geologia"; SAL.mkdir(parents=True, exist_ok=True)
SGC = "https://srvags.sgc.gov.co/arcgis/rest/services/"
CAJA = {"geometry":"-76.15,2.85,-74.45,5.35", "geometryType":"esriGeometryEnvelope", "inSR":4326}
KM2 = lambda g: g.area * 110.6 * 111.3 * math.cos(math.radians(4.1))

def capa(ruta, caja=False):   # el servicio no admite paginar: se piden los identificadores y luego por partes
    q = {"where":"OBJECTID>0", "f":"json", "returnIdsOnly":"true", **(CAJA if caja else {})}
    ids = requests.get(SGC + ruta + "/query", params=q, timeout=120).json()["objectIds"]; F = []
    for k in range(0, len(ids), 200):
        r = requests.post(SGC + ruta + "/query", data={"objectIds":",".join(map(str, ids[k:k + 200])), "outFields":"*", "outSR":4326, "f":"geojson", "geometryPrecision":6}, timeout=180).json()
        F += r["features"]
    assert len(F) == len(ids), (ruta, len(F), len(ids)); return F

# Cómo se comporta cada grupo de rocas. c: explicación; m: qué pasa con los movimientos en masa
GRUPOS = {
 "dep": {"n":"Depósitos sueltos", "c":"Arena, grava, bloques y lodo que dejaron los ríos, los abanicos y los volcanes. No están cementados o lo están poco: el agua entra fácil y se pueden excavar con pala.",
         "m":"En terreno plano son estables. En los bordes de las terrazas y en los taludes de los cañones se desploman cuando el río socava el pie o cuando se llenan de agua."},
 "vol": {"n":"Rocas y cenizas de volcán", "c":"Lavas duras y capas de ceniza y piedra pómez. La ceniza guarda mucha agua y pierde resistencia cuando se satura.",
         "m":"La lava sana aguanta bien, aunque suelta bloques. La ceniza sobre una ladera inclinada se desliza o fluye cuando se satura, sobre todo encima de una roca que no deja pasar el agua."},
 "sed": {"n":"Rocas en capas (sedimentarias)", "c":"Areniscas, conglomerados, calizas y arcillolitas, una capa sobre otra. Las areniscas y los conglomerados son duros; las arcillolitas y lutitas son blandas, se ablandan con el agua y sirven de superficie de deslizamiento.",
         "m":"Lo que más importa es hacia dónde bajan las capas. Si bajan en el mismo sentido que la ladera, un paquete completo puede resbalar sobre una capa de arcilla. Si bajan hacia adentro del cerro, son más estables."},
 "vsd": {"n":"Rocas volcánicas antiguas en capas", "c":"Tobas, lavas y aglomerados del Jurásico, con capas de arenisca y limolita. Son duras cuando están sanas y se vuelven arcillosas al meteorizarse.",
         "m":"Se comportan como roca dura con fracturas: caídas de roca en los taludes empinados y deslizamientos en la parte meteorizada."},
 "ign": {"n":"Rocas macizas (ígneas)", "c":"Granodioritas, tonalitas y pórfidos que se enfriaron bajo tierra. Sanas son muy duras y no tienen capas. En el clima del Tolima la parte de arriba se convierte en saprolito: roca podrida, arenosa, que conserva la forma pero se deshace.",
         "m":"Lo que se mueve es el saprolito, no la roca sana. Con lluvias fuertes resbala en capas poco profundas y puede bajar como flujo de arena y bloques por las quebradas."},
 "met": {"n":"Rocas con láminas (metamórficas)", "c":"Esquistos, filitas, cuarcitas y neises. Los esquistos se parten en láminas; los de grafito y mica son los más débiles, se meteorizan rápido y dejan suelos arcillosos gruesos. Las cuarcitas y los neises son más duros.",
         "m":"Se deslizan por las láminas y por el suelo grueso que queda encima. Cortolima señala que los esquistos de Cajamarca dejan «espesos niveles de alteritas que son susceptibles a la remoción»."}}
C04 = "POMCA del río Coello, Cortolima 2004"; TOT = "POMCA del río Totare, Cortolima"; GUA = "POMCA del río Guarinó"; P303 = "memoria de la plancha 303, SGC"; ULL = "guía geológica Bogotá – Honda, C. Ulloa, INGEOMINAS"
# símbolo: (nombre, grupo, edad, roca, espesor publicado, metros que se dibujan si es una cubierta)
U = {
 "Qal":("Depósitos de los ríos", "dep", "Cuaternario", "Gravas, arenas y lodos de ríos y quebradas, y sus terrazas."),
 "NgQac":("Abanicos y conos de quebrada", "dep", "Neógeno a Cuaternario", "Material grueso que las quebradas dejaron al salir de la montaña."),
 "NgQace":("Abanico de El Espinal", "dep", "Cuaternario", "Arenas con piedra pómez y lodos que bajaron del volcán Cerro Machín."),
 "NgQacg":("Abanico de El Guamo", "dep", "Cuaternario", "Arenas con piedra pómez y lodos que bajaron del volcán Cerro Machín."),
 "NgQacl":("Abanico de Ibagué", "dep", "Neógeno a Cuaternario", "Lahares, flujos piroclásticos y material glaciar: gravas, arenas y lodos.", f"108 m en promedio ({TOT}, capítulo de hidrogeología)", 108),
 "NgQacv":("Abanico volcánico (NgQacv)", "dep", "Neógeno a Cuaternario", "Flujos de material volcánico."),
 "NgQp":("Cenizas y piroclastos", "vol", "Neógeno a Cuaternario", "Ceniza, lapilli y piedra pómez de los volcanes de la cordillera.", f"de unos centímetros a 3 m en la cuenca del Coello ({C04}); más de 30 m en las vías a Letras y Murillo ({GUA})"),
 "NgQl":("Lavas de los volcanes", "vol", "Neógeno a Cuaternario", "Lavas de andesita de Tolima, Ruiz, Santa Isabel y sus vecinos."),
 "NgQc":("Formación Casabianca", "vol", "Plioceno", "Tobas con aglomerados, brechas, conglomerados, lodolitas y arenitas."),
 "Ngpa":("Pórfidos andesíticos", "ign", "Mioceno", "Cuerpos de andesita y dacita que entraron en las rocas más antiguas."),
 "Ngm":("Formación Mesa", "sed", "Plioceno", "Conglomerados, arenas y arcillolitas con mucho material volcánico.", f"entre 350 y 750 m según el autor ({GUA})"),
 "Ngh":("Grupo Honda", "sed", "Mioceno", "Areniscas grises y verdosas con arcillolitas rojas y conglomerados.", f"unos 1.100 m en promedio ({TOT})"),
 "Pgg":("Grupo Gualanday", "sed", "Paleógeno", "Conglomerados y areniscas duros, con arcillolitas en el medio.", f"unos 700 m: 130 + 270 + 300 ({C04})"),
 "Pgb":("Batolito de El Bosque", "ign", "Eoceno", "Granodiorita. Cortolima describe meteorización avanzada y saprolito de arcilla blanca."),
 "Pgh":("Stock de El Hatillo", "ign", "Eoceno", "Cuarzodiorita que varía a diorita."),
 "Pgsi":("Stock de Santa Isabel", "ign", "Paleoceno", "Cuarzodiorita, con saprolito."),
 "KPgg":("Formación Guaduas o Seca", "sed", "Cretácico a Paleoceno", "Arcillolitas rojizas y grises con areniscas y algo de carbón.", f"450 m en la cuenca del Coello ({C04}); 300 m cerca de Honda ({ULL})"),
 "K1":("Rocas marinas del Cretácico", "sed", "Cretácico", "Lutitas negras, calizas, areniscas y chert (Villeta, Loma Gorda, Olini y otras).", f"entre 1.200 y 1.500 m solo las formaciones Hondita y Loma Gorda, en el sur ({P303})"),
 "K2":("Formaciones Caballos y Yaví", "sed", "Cretácico Inferior", "Areniscas de cuarzo, conglomerados rojizos, arcillolitas y calizas.", f"Caballos, de 110 a 226 m; Yaví, de 117 a 320 m ({P303})"),
 "Kiq":("Complejo Quebradagrande", "met", "Cretácico", "Basaltos y andesitas con lodolitas y calizas."),
 "Km":("Stock de Mariquita", "ign", "Cretácico Inferior", "Granodiorita a diorita."),
 "Ji":("Batolito de Ibagué", "ign", "Jurásico", "Granodiorita y tonalita. Es la roca que ocupa más área en el Tolima. Tiene mucha meteorización."),
 "Jp":("Stock de Payandé", "ign", "Jurásico", "Cuarzodiorita y granodiorita."),
 "Jsc":("Intrusivo jurásico (Jsc)", "ign", "Jurásico", "Granodioritas y rocas parecidas."), "Ja":("Intrusivo jurásico (Ja)", "ign", "Jurásico", "Granodioritas y rocas parecidas."),
 "Jn":("Intrusivo jurásico (Jn)", "ign", "Jurásico", "Granodioritas y rocas parecidas."), "Jd":("Intrusivo jurásico (Jd)", "ign", "Jurásico", "Roca ígnea junto a la Formación Saldaña."),
 "Jsp":("Pórfidos de Saldaña", "ign", "Jurásico", "Pórfidos de andesita y dacita."),
 "Jsv":("Formación Saldaña", "vsd", "Jurásico", "Tobas, lavas y aglomerados, con capas de arenisca y limolita rojas.", f"unos 1.800 m medidos, puede ser más ({P303})"),
 "Trp":("Formación Payandé", "sed", "Triásico", "Calizas con arcillolitas, limolitas y areniscas. El agua disuelve la caliza y deja cavidades."),
 "Trl":("Formación Luisa", "sed", "Triásico", "Capas rojas de limolita, arenisca, conglomerado y brecha."),
 "Di":("Rocas sedimentarias devónicas", "sed", "Devónico", "Areniscas, arcillolitas y lodolitas grises."), "Pza":("Formación Amoyá", "sed", "Paleozoico", "Areniscas y arcillolitas muy antiguas."),
 "Pzan":("Filitas y pizarras (Pzan)", "met", "Paleozoico", "Pizarras, filitas y limolitas con areniscas de cuarzo."), "Pzrst":("Rocas de Santa Teresa", "met", "Edad en discusión", "Areniscas y lodolitas algo metamorfizadas."),
 "Pzes":("Esquistos negros de Cajamarca", "met", "Paleozoico a Jurásico, según el autor", "Esquistos de grafito, cuarzo y mica: brillan, manchan y se parten en láminas. Cortolima los describe como los que más fácil se degradan."),
 "Pzev":("Esquistos verdes de Cajamarca", "met", "Paleozoico a Jurásico, según el autor", "Esquistos de clorita y anfíbol. Cortolima reporta deslizamientos y coluviones cerca de las fallas."),
 "Pzq":("Cuarcitas de Cajamarca", "met", "Paleozoico a Triásico, según el autor", "Cuarcitas, duras, con esquistos en medio."),
 "Pzg":("Intrusivos graníticos antiguos", "ign", "Paleozoico", "Granodioritas, cuarzomonzonitas y granitos."), "Pz(?)in":("Neis intrusivo de Padua", "met", "Paleozoico o Triásico", "Granito convertido en neis."),
 "PEnat":("Neises y anfibolitas de Tierradentro", "met", "Precámbrico o Triásico, según el autor", "Neises y anfibolitas fracturados."), "PEnd":("Neis de Davis", "met", "Precámbrico o Triásico, según el autor", "Neises, migmatitas y anfibolitas."),
 "PEi":("Complejo Icarcó", "met", "Precámbrico o Triásico, según el autor", "Neises, granulitas y anfibolitas."),
 "":("Agua o sin información", "nada", "", "El mapa del SGC no da una unidad aquí: embalse, hielo o vacío.")}

# ---------- mapa ----------
D = "Geologia/Geologia_Por_Departamentos/MapServer/"
F = capa(D + "188"); cod = [f["properties"]["COD"].strip() for f in F]; assert set(cod) <= set(U), set(cod) - set(U)
g0 = [shape(f["geometry"]).buffer(0) for f in F]; g = coverage_simplify(g0, .0006); g = [set_precision(x, 1e-5) for x in g]
sim = requests.get(SGC + D + "188", params={"f":"json"}, timeout=60).json()["drawingInfo"]["renderer"]["uniqueValueInfos"]
color = {u["value"].strip():"#%02x%02x%02x" % tuple(u["symbol"]["color"][:3]) for u in sim}; color[""] = "#c9d6df"
def corto(o): return [corto(x) for x in o] if isinstance(o[0], (list, tuple)) else [round(o[0], 5), round(o[1], 5)]
def guarda(n, o): (SAL / n).write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) + "\n"); print(n, (SAL / n).stat().st_size // 1024, "KB")
fs = [{"type":"Feature", "properties":{"c":c}, "geometry":{"type":x.geom_type, "coordinates":corto(mapping(x)["coordinates"])}} for c, x in zip(cod, g) if not x.is_empty and x.geom_type in ("Polygon", "MultiPolygon")]
guarda("mapa.json", {"type":"FeatureCollection", "features":fs})

# ---------- fallas y pliegues ----------
act = json.loads((RAIZ / "data/sismos3d/activas.json").read_text())["f"]; RUMBO = dict(zip("N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(), [i * 22.5 for i in range(16)]))
def eje(l): a, b = l.interpolate(0), l.interpolate(l.length); return math.degrees(math.atan2(b.x - a.x, b.y - a.y)) % 180
AC = [(LineString(l), f) for f in act for l in f["l"] if len(l) > 1 and f["buz"] and f["hacia"] in RUMBO]; L = []; con = 0
for f in capa(D + "187"):
    x = shape(f["geometry"]); p = {"t":"f", "k":{"100000":"d", "100100":"i", "100300":"c", "120000":"v"}[f["properties"]["COD"]]}; largo = x if x.geom_type == "LineString" else max(x.geoms, key=lambda q: q.length)
    m = [largo.interpolate(t, normalized=True) for t in (.1, .3, .5, .7, .9)]
    for l, a in AC:
        d = sorted(q.distance(l) for q in m); da = abs(eje(largo) - eje(l)) % 180
        if d[3] < .009 and min(da, 180 - da) < 25: p.update(n=a["n"], b=a["buz"], h=RUMBO[a["hacia"]], cin=a["cin"]); con += 1; break
    L.append({"type":"Feature", "properties":p, "geometry":{"type":x.geom_type, "coordinates":corto(mapping(x.simplify(.0004))["coordinates"])}})
for f in capa(D + "186"):
    x = shape(f["geometry"]); L.append({"type":"Feature", "properties":{"t":"s" if f["properties"]["COD"][0] == "4" else "a"}, "geometry":{"type":x.geom_type, "coordinates":corto(mapping(x.simplify(.0004))["coordinates"])}})
guarda("lineas.json", {"type":"FeatureCollection", "features":L}); print("fallas con inclinación del SGC:", con)

# ---------- inclinaciones medidas ----------
M = []
for f in capa(D + "185"):
    p = f["properties"]; c = p["COD"]; b = {"100200":90, "200200":90, "420000":22.5, "430000":37.5}.get(c) or p["BUZ"]
    if c[0] == "5" or (c in ("100000", "200000", "100300") and not p["BUZ"]): continue   # diaclasas; y capas sin número
    M.append([round(f["geometry"]["coordinates"][0], 5), round(f["geometry"]["coordinates"][1], 5), round(p["RUM"]) % 360, b, "r" if c[0] == "4" else "f" if c[0] == "2" else "c"])
guarda("medidas.json", M); print("medidas", len(M), collections.Counter(m[4] for m in M))

# ---------- deslizamientos por unidad ----------
T = STRtree(g0); sitios = {}
for n in ("1", "5"):
    for f in capa("SIMMA/Capas_Principales/MapServer/" + n, True):
        if f.get("geometry"): x, y = f["geometry"]["coordinates"][:2]; sitios.setdefault((round(x, 4), round(y, 4)), f["properties"].get("TIPO") or "")
N = collections.Counter(); TI = collections.defaultdict(collections.Counter); A = collections.Counter()
for c, x in zip(cod, g0): A[c] += KM2(x)
for (x, y), t in sitios.items():
    p = Point(x, y); i = next((i for i in T.query(p) if g0[i].contains(p)), None)
    if i is not None: N[cod[i]] += 1; TI[cod[i]][t] += 1
media = sum(N.values()) / sum(A.values()) * 100; R = {}
for c, u in U.items():
    if c not in A: continue
    d = N[c] / A[c] * 100; r = {"n":u[0], "g":u[1], "e":u[2], "r":u[3], "c":color.get(c, "#cccccc"), "km2":round(A[c]), "mm":N[c], "d":round(d, 1), "t":dict(TI[c].most_common())}
    if len(u) > 4: r["esp"] = u[4]
    if len(u) > 5: r["cap"] = u[5]
    # con menos de 5 sitios o de 20 km² la cuenta no dice nada
    r["v"] = "" if N[c] < 5 or A[c] < 20 or not c else "mucho" if d >= 2 * media else "mas" if d >= 1.25 * media else "igual" if d >= .75 * media else "menos"
    R[c] = r
guarda("unidades.json", {"media":round(media, 1), "sitios":sum(N.values()), "grupos":GRUPOS, "u":R})
print("media", round(media, 2), sum(N.values())); [print(k, v["n"], v["km2"], v["mm"], v["d"], v["v"]) for k, v in sorted(R.items(), key=lambda q: -q[1]["d"])]
gd = collections.Counter(); ga = collections.Counter()
for k, v in R.items(): gd[v["g"]] += v["mm"]; ga[v["g"]] += v["km2"]
print({k:round(gd[k] / ga[k] * 100, 1) for k in ga})
