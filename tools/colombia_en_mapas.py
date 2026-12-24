# Colombia en Mapas and linked official services → data/cem/ (Jack 2026-12-24: public buildings, IGAC floors, official names,
# SGC landslide hazard and La Niña flood footprints). Run by hand; the site only reads the results.
#   equipamientos.json  DANE, equipamientos MGN 2025 (the DANE server has no CORS, so the page cannot read it live):
#                       {fuente, mun, tipos:[[categoría, tipo]], p:[[lon·1e5, lat·1e5, tipo, mun, nombre]]}
#                       towns and centros poblados only. Left out: hotels, banks, brothels and military sites.
#   nombres.json        IGAC, nombres geográficos: {fuente, mun, tipos, n:[[nombre, tipo, mun, lon·1e5, lat·1e5, otro nombre?]]}
#                       the same name repeated along a river (points under 3 km apart) is kept once.
#   inundaciones.json   IDEAM/IGAC, areas flooded in La Niña 1988, 2000, 2011 and 2012, cut to Tolima and simplified to ~30 m:
#                       {fuente, a:{año:{km2, p:[[ring, hole…]…]}}}, ring = [lon·1e5, lat·1e5, dx, dy, …]
#   catastro-igac.json  where the IGAC cadastre (Oct 2026) has constructions: {fuente, c:{"i_j":n}} in cells of 0.005°, so the
#                       page (igac-catastro.js) only asks the live service where there is something
#   amenaza-mm.json + amenaza-mm/{z}/{x}/{y}.png   SGC landslide hazard 1:100.000 as map tiles z7–z12, exact official colours,
#                       cut to Tolima; the JSON has the share of each municipio per category (SGC table)
# Usage: python3 tools/colombia_en_mapas.py [eq nom inu cat sgc]      (needs shapely and Pillow)
import sys, os, json, math, time, io, collections, urllib.parse, urllib.request
import concurrent.futures as cf
from shapely.geometry import shape, Polygon, MultiPolygon
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "cem")
DANE = "https://geoportal.dane.gov.co/mparcgis/rest/services/Equipamientos/Serv_Equipamientos_MGN_2025/MapServer/1/query"
BNNG = "https://sigi.igac.gov.co/geografia/rest/services/Diccionario_geografico/Ngeografico_BNNG_v2/MapServer/0/query"
INU = "https://mapas.igac.gov.co/server/rest/services/ambiente/areasafectadasinundacionnina/MapServer/"
CAT = "https://services2.arcgis.com/RVvWzU3lgJISqdke/arcgis/rest/services/Base_Catastral_Publica_del_Gestor_IGAC_10_2026/FeatureServer/"
SGC = "https://srvags.sgc.gov.co/arcgis/rest/services/SIMMA/ZonificacionAmenazaCache/MapServer/export"
SGC_MUN = "https://srvags.sgc.gov.co/arcgis/rest/services/Mapa_Nacional_Amenaza_Mov_Masa_100K/Mapa_Nacional_Amenaza_Movimientos_Masa_100K/MapServer/3/query"

lim = json.load(open(os.path.join(ROOT, "data", "analisis", "limites.json"), encoding="utf8"))
LIMITE = unary_union([shape(m[2]).buffer(0) for m in lim["mun"]])
TOLIMA = LIMITE.buffer(0.0005)          # ~50 m more than the simplified limit, so nothing on the border is cut

def get(url, p, t=60):
    u = url + "?" + urllib.parse.urlencode(p)
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent":"Mozilla/5.0"}), timeout=t) as r: d = r.read()
            if p.get("f") == "image":
                if d[:4] != b"\x89PNG": raise RuntimeError("no es PNG")
                return d
            d = json.loads(d)
            if "error" in d: raise RuntimeError(str(d["error"])[:200])
            return d
        except Exception as e: err = e; time.sleep(2 * (k + 1))
    raise SystemExit(f"{url}: {err}")
def paginas(url, step, hilos, orden="objectid", **p):
    n = get(url, {"where":p["where"], "returnCountOnly":"true", "f":"json"})["count"]
    f = lambda o: get(url, {"outSR":4326, "f":"json", **p, "resultOffset":o, "resultRecordCount":step, "orderByFields":orden})["features"]
    with cf.ThreadPoolExecutor(hilos) as ex: out = [x for l in ex.map(f, range(0, n, step)) for x in l]
    if len(out) != n: raise SystemExit(f"faltan registros: {len(out)} de {n}")
    return out
def guardar(nombre, d):
    os.makedirs(OUT, exist_ok=True); f = os.path.join(OUT, nombre)
    json.dump(d, open(f, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(nombre, round(os.path.getsize(f) / 1024), "KB")
E5 = lambda v: round(v * 1e5)
class Lista(dict):                       # value → position, in order of first use
    def de(self, k): return self.setdefault(k, len(self))
limpio = lambda s: " ".join(str(s or "").split())

def equipamientos():
    CAT_ = {"Educación":"edu", "Salud":"sal", "Seguridad ciudadana":"seg", "Bienestar social":"bie", "Recreación y deporte":"dep", "Culto religioso":"rel",
            "Cultura":"cul", "Administración pública":"adm", "Abastecimiento de alimentos":"aba", "Transporte":"tra",
            "Cementerios y servicios funerarios":"cem", "Parques y zonas verdes":"par"}      # Turístico and Financiero stay out
    FUERA = ("lenocinio", "Batallón")
    NOM = {"Institución de la policía":"Policía", "Básica y media vocacional (escuelas y colegios)":"Escuela o colegio"}
    mun, tipos, p, fuera = Lista(), Lista(), [], 0
    for f in paginas(DANE, 1000, 3, where="DPTO_CCDGO='73'", outFields="*"):
        a, g = f["attributes"], f["geometry"]; c = CAT_.get(a["nsubgrup"]); t = limpio(a["nitem"])
        if not c or any(x in t for x in FUERA): fuera += 1; continue
        t = NOM.get(t, t.replace(" (LEA)", ""))
        p.append([E5(g["x"]), E5(g["y"]), tipos.de((c, t)), mun.de(a["mpio_cnmbr"]), limpio(a["utop_texto"])])
    print("equipamientos", len(p), "fuera", fuera)
    guardar("equipamientos.json", {"fuente":"DANE, Marco Geoestadístico Nacional 2025 (equipamientos)", "mun":list(mun), "tipos":[list(t) for t in tipos], "p":p})

def nombres():
    grupos = collections.defaultdict(list)
    for f in paginas(BNNG, 1000, 5, where="divipola LIKE '73%'", outFields="*"):
        a, g = f["attributes"], f.get("geometry") or {}; n = limpio(a["ngnoficial"])
        if not n or not isinstance(g.get("x"), (int, float)): continue
        t = limpio(a["término"]) or "Lugar"
        if t in ("Nomenclatura", "Municipio"): continue
        grupos[(n, t, limpio(a["municipio"]))].append((g["x"], g["y"], limpio(a["ngalterno"])))
    mun, tipos, out = Lista(), Lista(), []
    for (n, t, m), pts in grupos.items():
        quedan = list(range(len(pts)))
        while quedan:                    # points linked by steps under 3 km are one place
            comp, cola = [], [quedan.pop(0)]
            while cola:
                i = cola.pop(); comp.append(i)
                cerca = [j for j in quedan if math.hypot((pts[i][0] - pts[j][0]) * 111, (pts[i][1] - pts[j][1]) * 111) < 3]
                for j in cerca: quedan.remove(j)
                cola += cerca
            cx = sum(pts[i][0] for i in comp) / len(comp); cy = sum(pts[i][1] for i in comp) / len(comp)
            x, y, _ = pts[min(comp, key=lambda i: math.hypot(pts[i][0] - cx, pts[i][1] - cy))]
            alt = next((pts[i][2] for i in comp if pts[i][2] and pts[i][2] not in (n, "<Null>")), "")
            out.append([n, tipos.de(t), mun.de(m), E5(x), E5(y)] + ([alt] if alt else []))
    out.sort(key=lambda r: r[0])
    print("nombres", len(out))
    guardar("nombres.json", {"fuente":"IGAC, Nombres geográficos de Colombia (CC BY 4.0)", "mun":list(mun), "tipos":list(tipos), "n":out})

def inundaciones():
    a = {}
    for capa, y in enumerate((1988, 2000, 2011, 2012)):
        u = INU + f"{capa}/query"
        ids = get(u, {"where":"1=1", "geometry":",".join(f"{v:.3f}" for v in TOLIMA.bounds), "geometryType":"esriGeometryEnvelope", "inSR":4326,
                      "spatialRel":"esriSpatialRelIntersects", "returnIdsOnly":"true", "f":"json"}, 120)["objectIds"]
        pide = lambda i: get(u, {"objectIds":",".join(map(str, ids[i:i + 40])), "outFields":"*", "outSR":4326, "geometryPrecision":6, "f":"geojson"}, 120)["features"]
        with cf.ThreadPoolExecutor(4) as ex: fs = [f for l in ex.map(pide, range(0, len(ids), 40)) for f in l]      # the old service has no paging: ask by id
        u_ = unary_union([shape(f["geometry"]).buffer(0) for f in fs if f.get("geometry")]); g = u_.intersection(TOLIMA)
        k = 110.57 * 111.32 * math.cos(math.radians(4.05)); km2 = round(u_.intersection(LIMITE).area * k, 1)
        s = g.simplify(0.0003); polys = [q for q in (s.geoms if hasattr(s, "geoms") else [s]) if isinstance(q, Polygon) and q.area * k > 0.005]
        def anillo(r):
            c = [(E5(x), E5(y)) for x, y in r.coords[:-1]]; o = [*c[0]]
            for p, q in zip(c, c[1:]): o += [q[0] - p[0], q[1] - p[1]]
            return o
        a[y] = {"km2":km2, "p":[[anillo(q.exterior)] + [anillo(h) for h in q.interiors if Polygon(h).area * k > 0.005] for q in polys]}
        print(y, len(fs), "polígonos,", km2, "km² en el Tolima; dibujado", round(sum(q.area for q in polys) * k, 1))
    guardar("inundaciones.json", {"fuente":"IDEAM e IGAC, áreas afectadas por inundación en La Niña, 1:100.000", "a":a})

def catastro():
    c = collections.Counter(); n = 0
    for capa in (3, 12):
        for f in paginas(CAT + f"{capa}/query", 2000, 8, "OBJECTID", where="codigo_municipio LIKE '73%' AND NUMERO_PISOS >= 1 AND NUMERO_PISOS <= 60",
                         outFields="OBJECTID", geometryPrecision=5, maxAllowableOffset=0.0001):
            r = (f.get("geometry") or {}).get("rings"); n += 1
            if not r: continue
            xs = [q[0] for q in r[0]]; ys = [q[1] for q in r[0]]
            for i in range(math.floor(min(ys) * 200), math.floor(max(ys) * 200) + 1):
                for j in range(math.floor(min(xs) * 200), math.floor(max(xs) * 200) + 1): c[f"{i}_{j}"] += 1
    print("construcciones", n, "celdas", len(c))
    guardar("catastro-igac.json", {"fuente":"IGAC, Base Catastral Pública, octubre de 2026 (CC BY 4.0)", "n":n, "c":dict(sorted(c.items()))})

def amenaza():
    from PIL import Image, ImageDraw
    COL = {"Muy Baja":(56, 168, 0), "Baja":(152, 230, 0), "Media":(255, 255, 0), "Alta":(255, 170, 0), "Muy Alta":(255, 0, 0)}
    R, Z = 20037508.342789244, 12; T = 2 * R / 2 ** Z; N = 2 ** Z; w, s, e, n = TOLIMA.bounds
    px = lambda lo: (lo + 180) / 360 * N; py = lambda la: (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * N
    x0, x1, y0, y1 = int(px(w)) // 32 * 32, int(px(e)), int(py(n)) // 32 * 32, int(py(s))          # aligned so that z7 tiles are whole
    x1, y1 = (x1 // 32 + 1) * 32, (y1 // 32 + 1) * 32
    img = Image.new("RGBA", ((x1 - x0) * 256, (y1 - y0) * 256))
    def bloque(xy):
        x, y = xy
        return xy, get(SGC, {"bbox":f"{-R + x * T},{R - (y + 4) * T},{-R + (x + 4) * T},{R - y * T}", "bboxSR":3857, "imageSR":3857, "size":"1024,1024",
                             "dpi":96, "format":"png32", "transparent":"true", "layers":"show:11", "f":"image"})
    B = [(x, y) for x in range(int(px(w)) // 4 * 4, int(px(e)) + 1, 4) for y in range(int(py(n)) // 4 * 4, int(py(s)) + 1, 4)]
    with cf.ThreadPoolExecutor(5) as ex:
        for (x, y), d in ex.map(bloque, B): img.paste(Image.open(io.BytesIO(d)).convert("RGBA"), ((x - x0) * 256, (y - y0) * 256))
    # palette image: 0 = no data, 1… = category
    pal = Image.new("L", img.size, 0); m = img.split()
    from PIL import ImageChops
    for i, c in enumerate(COL.values(), 1):
        q = Image.new("L", img.size, 255)
        for b, v in zip(m, (*c, 255)): q = ImageChops.multiply(q, b.point(lambda k, v=v: 255 if k == v else 0))
        pal.paste(i, mask=q)
    mask = Image.new("L", img.size, 0); d = ImageDraw.Draw(mask)
    for g in (TOLIMA.geoms if isinstance(TOLIMA, MultiPolygon) else [TOLIMA]):
        d.polygon([((px(x) - x0) * 256, (py(y) - y0) * 256) for x, y in g.exterior.coords], fill=255)
    pal = Image.composite(pal, Image.new("L", img.size, 0), mask)
    h = pal.histogram()[:6]; tot = sum(h[1:]); print("píxeles por categoría", {k:f"{100 * v / tot:.1f} %" for k, v in zip(COL, h[1:])})
    colores = [0, 0, 0] + [v for c in COL.values() for v in c]; nt = by = 0
    for z in range(Z, 6, -1):
        f = 2 ** (Z - z); p = pal if f == 1 else pal.resize((pal.width // f, pal.height // f), Image.NEAREST)
        for i in range(0, p.width, 256):
            for j in range(0, p.height, 256):
                t = p.crop((i, j, i + 256, j + 256))
                if not t.getbbox(): continue
                t = t.convert("P"); t.putpalette(colores + [0] * (768 - len(colores)))
                fn = os.path.join(OUT, "amenaza-mm", str(z), str(x0 // f + i // 256), f"{y0 // f + j // 256}.png"); os.makedirs(os.path.dirname(fn), exist_ok=True)
                t.save(fn, transparency=0, bits=4, optimize=True); nt += 1; by += os.path.getsize(fn)
    print("teselas", nt, round(by / 1024), "KB")
    mun = {}
    for f in get(SGC_MUN, {"where":"CODIGO_DAN LIKE '73%'", "outFields":"*", "returnGeometry":"false", "f":"json"})["features"]:
        a = f["attributes"]; mun[a["MUNICIPIO"]] = [round(a[k] or 0, 1) for k in ("SUM_BAJA", "SUM_MEDIA", "SUM_ALTA", "SUM_MUY_AL")]
    mun = {n: v for n, v in mun.items() if sum(v) > 50}   # Natagaima comes empty: no figure is not 0 %
    guardar("amenaza-mm.json", {"fuente":"Servicio Geológico Colombiano, Mapa Nacional de Amenaza por Movimientos en Masa, 1:100.000",
                                "col":{k:"#%02x%02x%02x" % c for k, c in COL.items()}, "mun":mun})

if __name__ == "__main__":
    for k in sys.argv[1:] or ["eq", "nom", "inu", "cat", "sgc"]:
        {"eq":equipamientos, "nom":nombres, "inu":inundaciones, "cat":catastro, "sgc":amenaza}[k]()
