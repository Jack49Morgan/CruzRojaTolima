#!/usr/bin/env python3
"""🌊 Simulación Montería, febrero de 2026 (simulacion-monteria.html): arma data/simulacion/monteria-2026/ con datos oficiales.

Tiempo: horas desde T0 = 2026-01-30 00:00 hora Colombia, hasta FIN = 720 (fin del 28 feb).
Pasos (uno o varios como argumentos; sin argumentos, todos):
  datos     embalse de Urrá por hora (hidrologia.urra.com.co), nivel y lluvia del IDEAM (datos.gov.co), Urrá e Hidroituango por día (XM) → datos.json
  region    contorno de Córdoba y sus municipios, uniendo las veredas CRVeredas 2024 (--veredas=ruta.shp) → region.json
  agua      extensión y profundidad de la inundación → agua1.png, agua2.png, relieve.png, agua.json
  edificios edificios afectados que marcó UNOSAT en Tierralta y Santa Cruz de Lorica → edificios.json
  s2        Sentinel-2 antes / después, primera fecha despejada en cada punto → antes.webp, despues.webp, s2.json

--fuentes=carpeta: unosat/ = FL20260210COL_shp.zip abierto (unosat.docs.cern.ch/RM_activations/CO/FL20260210COL/) y
ems/{DEL_PRODUCT,DEL_MONIT01,DEL_MONIT02}/ = los tres zip de EMSR865 AOI01 (rapidmapping.emergency.copernicus.eu).

agua1.png y agua2.png (50 m, EPSG:3857; la misma malla):
  agua1 R, G, B = estado del 2, 8 y 14 de febrero (Copernicus EMSR865). Código 0 … 63 = seco, según la distancia al agua;
    64 … 255 = profundidad estimada por Copernicus, 5 · ((c − 64) / 191)² metros
    (valor medio de la clase: 0,25 / 0,75 / 1,5 / 3 / 4,5 m).
  agua2 R = 255 si UNOSAT ya veía agua el 27 de enero; G = bits de lo que el radar vio directamente (1: 2 feb, 2: 8 feb, 4: 14 feb);
    B = bits de UNOSAT: 1 Montería 8–10 feb, 2 acumulado 1–20 feb, 4 Tierralta 4 feb, 8 Santa Cruz de Lorica 15 feb.
  · Los TRES ESTADOS son los de Copernicus, solo pasados a 50 m. La profundidad es su modelo, no una medición.
  · Entre estados la página mezcla los códigos (transición calculada). La distancia al agua solo sirve para que el borde se mueva
    de forma continua: no es un modelo hidráulico.
Necesita numpy, scipy, pillow, rasterio, pyogrio, shapely, pyshp.
"""
import concurrent.futures as cf, datetime as dt, glob, json, os, re, sys, urllib.parse, urllib.request
from collections import defaultdict
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacion", "monteria-2026")
T0, FIN = dt.datetime(2026, 1, 30), 720
CAJA = (-76.26, 7.96, -75.54, 9.47)        # del embalse de Urrá a Lorica: la zona que analizó Copernicus
RES, PASO = 50, 4                           # metros (Mercator) por píxel; píxeles por celda de la malla 3D
FECHAS = (("DEL_PRODUCT", "2026-02-02T18:14"), ("DEL_MONIT01", "2026-02-08T18:14"), ("DEL_MONIT02", "2026-02-14T05:50"))   # hora Colombia
K = 20037508.342789244 / 180
MY = lambda la: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) * K
LAT = lambda y: np.degrees(2 * np.arctan(np.exp(np.radians(y / K))) - np.pi / 2)
X0, Y1 = np.floor(CAJA[0] * K / 200) * 200, np.ceil(MY(CAJA[3]) / 200) * 200
W, H = (int(np.ceil(v / (RES * PASO))) * PASO for v in (CAJA[2] * K - X0, Y1 - MY(CAJA[1])))

def bajar(url, datos=None, n=4):
    for i in range(n):
        try:
            r = urllib.request.Request(url, json.dumps(datos).encode() if datos else None, {"Content-Type": "application/json"} if datos else {})
            return urllib.request.urlopen(r, timeout=120).read()
        except Exception:
            if i == n - 1: raise
def guardar(n, o):
    os.makedirs(OUT, exist_ok=True); json.dump(o, open(os.path.join(OUT, n), "w"), ensure_ascii=False, separators=(",", ":"))
hora = lambda s: round((dt.datetime.fromisoformat(s[:19]) - T0).total_seconds() / 3600, 2)

# ---------- series ----------
def datos():
    u = json.loads(bajar("https://hidrologia.urra.com.co/api/readings?start=2026-01-30&end=2026-02-28"))["data"]; urra = []
    for d in u:
        for r in d["readings"]: urra.append([hora(d["date"]) + int(r["hour"].split(":")[0]), r["level"], round(r["flowReservoir"]), round((r["turbine"] or 0) + (r["spillway"] or 0)), round(r["spillway"] or 0)])
    def ideam(tabla, c, desde="2026-01-30", hasta="2026-03-01"):
        q = {"$select": "fechaobservacion,valorobservado,latitud,longitud,codigosensor", "$order": "fechaobservacion", "$limit": "50000",
             "$where": f"codigoestacion='{c}' AND fechaobservacion between '{desde}T00:00:00' and '{hasta}T00:00:00'"}
        return json.loads(bajar(f"https://www.datos.gov.co/resource/{tabla}.json?" + urllib.parse.urlencode(q)))
    est = {}
    # el sensor de Montería marcó 2,7 m fijos hasta el 20 de febrero: solo se usan las lecturas desde el 21
    for c, n, desde in (("0013067020", "Montería", "2026-02-21"), ("0013057010", "Nueva Colombia", "2026-02-22"), ("0013077060", "Cotocá Abajo (Lorica)", "2026-02-22")):
        f = ideam("bdmn-sqnh", c, desde); est[c] = {"n": n, "v": "nivel", "lat": float(f[0]["latitud"]), "lon": float(f[0]["longitud"]), "s": [[hora(x["fechaobservacion"]), round(float(x["valorobservado"]), 2)] for x in f]}
    for c, n in (("0013015040", "Represa Urrá"), ("0013075010", "Chimá")):
        f = ideam("s54a-sgyg", c); h = defaultdict(float)
        for x in f: h[int(np.ceil(hora(x["fechaobservacion"])))] += float(x["valorobservado"])
        est[c] = {"n": n, "v": "lluvia", "lat": float(f[0]["latitud"]), "lon": float(f[0]["longitud"]), "s": [[k, round(v, 1)] for k, v in sorted(h.items()) if v > 0]}
    xm = defaultdict(dict)
    for m, e, k in (("PorcVoluUtilDiar", "Embalse", "vol"), ("AporCaudal", "Rio", "aporte")):
        for a, b in (("2026-01-30", "2026-02-15"), ("2026-02-16", "2026-02-28")):
            for it in json.loads(bajar("https://servapibi.xm.com.co/daily", {"MetricId": m, "StartDate": a, "EndDate": b, "Entity": e}))["Items"]:
                for q in it["DailyEntities"]:
                    n = {"URRA1": "urra", "SINU URRA": "urra", "ITUANGO": "ituango"}.get(q["Name"])
                    if n: xm[n].setdefault(k, []).append([it["Date"], round(float(q["Value"]) * (100 if k == "vol" else 1), 1)])
    guardar("datos.json", {"fuentes": "Urrá: hidrologia.urra.com.co; IDEAM vía datos.gov.co (bdmn-sqnh, s54a-sgyg); XM (servapibi.xm.com.co)", "urra": urra, "est": est, "xm": xm})
    print(len(urra), "horas de Urrá; aporte máx", max(r[2] for r in urra), "descarga máx", max(r[3] for r in urra), {e["n"]: len(e["s"]) for e in est.values()}, {k: {a: len(b) for a, b in v.items()} for k, v in xm.items()})

# ---------- región ----------
def region(shp):
    import shapefile
    from shapely.geometry import Polygon, shape
    from shapely.ops import unary_union
    s = shapefile.Reader(shp, encoding="utf8", encodingErrors="replace"); G, N = defaultdict(list), {}
    for i, r in enumerate(s.iterRecords(fields=["COD_DPTO", "DPTOMPIO", "NOMB_MPIO"])):
        if str(r["COD_DPTO"]).zfill(2) == "23": c = str(r["DPTOMPIO"]); G[c].append(shape(s.shape(i).__geo_interface__).buffer(0).simplify(.0005).buffer(.0015)); N[c] = r["NOMB_MPIO"].title()
    mun = {}
    for c, v in G.items():
        u = unary_union(v).buffer(-.0015); u = max(getattr(u, "geoms", [u]), key=lambda q: q.area); mun[c] = {"n": N[c], "p": [[round(a, 3), round(b, 3)] for a, b in Polygon(u.exterior).simplify(.002).exterior.coords]}
    u = unary_union([Polygon(m["p"]).buffer(.004) for m in mun.values()]).buffer(-.004); u = Polygon(max(getattr(u, "geoms", [u]), key=lambda q: q.area).exterior).simplify(.003)
    guardar("region.json", {"fuente": "Córdoba: unión de las veredas CRVeredas 2024", "p": [[round(a, 3), round(b, 3)] for a, b in u.exterior.coords], "mun": mun}); print(len(mun), "municipios", u.bounds, len(u.exterior.coords))

# ---------- agua ----------
def malla():
    from rasterio.transform import from_origin
    return from_origin(X0, Y1, RES, RES)
def capa(f, donde=None):
    """Rasteriza un shapefile en grados a la malla: un píxel cuenta si queda cubierto en más de la mitad."""
    import pyogrio, shapely
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    m, _, g, v = pyogrio.raw.read(f); g = shapely.from_wkb(g)
    if len(g) == 0: return np.zeros((H, W), bool)
    g = shapely.clip_by_rect(g, *CAJA) if len(g) == 1 else g
    g = shapely.transform(g, lambda c: np.c_[c[:, 0] * K, MY(c[:, 1])]); g = [q for q in g if not q.is_empty]; q = 5
    a = rasterize(((x, 1) for x in g), (H * q, W * q), transform=from_origin(X0, Y1, RES / q, RES / q), dtype="uint8")
    return a.reshape(H, q, W, q).mean((1, 3)) >= .5
# la profundidad sale de las clases que publica Copernicus (el ráster del 14 de febrero no cubre toda su propia inundación)
CLASE = {"Below 0.50": .25, "0.50 to 1.00": .75, "1.00 to 2.00": 1.5, "2.00 to 4.00": 3, "Above 4.00": 4.5}
def profundidad(f):
    import pyogrio, shapely
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    m, _, g, v = pyogrio.raw.read(f); v = v[list(m["fields"]).index("value")]
    g = shapely.transform(shapely.from_wkb(g), lambda c: np.c_[c[:, 0] * K, MY(c[:, 1])]); q = 5
    a = rasterize(((x, CLASE[c]) for x, c in zip(g, v)), (H * q, W * q), transform=from_origin(X0, Y1, RES / q, RES / q), dtype="float32").reshape(H, q, W, q)
    n = (a > 0).sum((1, 3)); return np.where(n, a.sum((1, 3)) / np.maximum(n, 1), .25)
def malla_agua():
    """relieve.png: la altura del terreno bajo la lámina de agua, del mismo Copernicus GLO-30 que usa el 3D."""
    from simulacion_relieve import copernicus
    mw, mh, p = W // PASO + 1, H // PASO + 1, PASO * RES; z = np.maximum(copernicus((X0 - p / 2, Y1 - (mh - .5) * p, X0 + (mw - .5) * p, Y1 + p / 2), mw, mh, p), 0); zi = np.clip(np.round(z * 8), 0, 65535).astype(int)
    Image.fromarray(np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")).save(os.path.join(OUT, "relieve.png"), optimize=True); print("malla", mw, mh, "máximo", round(float(z.max())), "m")
def agua(fu):
    from scipy import ndimage as nd
    esc2 = np.cos(np.radians(LAT(Y1 - (np.arange(H) + .5) * RES)))[:, None] ** 2 * RES * RES / 1e4    # ha reales por píxel
    ha = lambda M: round(float((M * esc2).sum()))
    uno = lambda p: glob.glob(os.path.join(fu, p))[0]; U = lambda n: capa(uno(f"unosat/{n}.shp"))
    canal, vistas, est, prof = [], np.zeros((H, W), "u1"), [], []
    for i, (p, f) in enumerate(FECHAS):
        M = capa(uno(f"ems/{p}/*modelledEventA*.shp")); O = capa(uno(f"ems/{p}/*observedEventA*.shp")); M |= O
        z = np.where(M, profundidad(uno(f"ems/{p}/*floodDepthA*.shp")), np.nan)
        c = np.where(M, np.clip(np.round(64 + 191 * np.sqrt(np.clip(np.nan_to_num(z), 0, 5) / 5)), 65, 255), np.clip(np.round(63 - nd.distance_transform_edt(~M) * 4), 0, 63))
        canal.append(c.astype("u1")); vistas |= O.astype("u1") << i; prof.append((M, z))
        est.append({"t": hora(f), "ha": ha(M), "ha_radar": ha(O), "prof": [ha(M & (z < .5)), ha(M & (z >= .5) & (z < 1)), ha(M & (z >= 1) & (z < 2)), ha(M & (z >= 2))]}); print(p, est[-1])
    ref = U("C*rdoba_WaterExtent_20260127"); mt, ac, ti, sc = (U(n) for n in ("Monteria_FloodExtent_20260210", "C*rdoba_AccomulatedFloodExtent_20260201_20260220", "Tierralta_FloodExtent_20260204", "SantaCruz_FloodExtent_20260215"))
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(np.dstack(canal)).save(os.path.join(OUT, "agua1.png"), optimize=True)
    Image.fromarray(np.dstack([ref * 255, vistas, mt + ac * 2 + ti * 4 + sc * 8]).astype("u1")).save(os.path.join(OUT, "agua2.png"), optimize=True)
    # por municipio: el píxel toma el municipio más cercano (las cabeceras no tienen vereda)
    from rasterio.features import rasterize
    from shapely.geometry import Polygon
    mun = json.load(open(os.path.join(OUT, "region.json")))["mun"]; cs = list(mun)
    R = rasterize([(Polygon([(a * K, MY(b)) for a, b in mun[c]["p"]]), i + 1) for i, c in enumerate(cs)], (H, W), transform=malla(), dtype="uint8")
    dep = rasterize([Polygon([(a * K, MY(b)) for a, b in json.load(open(os.path.join(OUT, "region.json")))["p"]])], (H, W), transform=malla(), dtype="uint8") > 0
    ix = nd.distance_transform_edt(R == 0, return_distances=False, return_indices=True); R = np.where(dep, R[ix[0], ix[1]], R)
    tab = sorted(({"n": mun[c]["n"], "ha": [ha(M & (R == i + 1)) for M, _ in prof]} for i, c in enumerate(cs)), key=lambda q: -max(q["ha"])); fuera = [ha(M & (R == 0)) for M, _ in prof]
    malla_agua()
    mw, mh = W // PASO + 1, H // PASO + 1
    o = {"w": W, "h": H, "res": RES, "esq": [X0, Y1], "malla": [mw, mh, PASO * RES], "estados": est, "municipios": [q for q in tab if max(q["ha"]) > 0], "fuera": fuera,
         "unosat": {"referencia": ha(ref), "monteria": ha(mt), "acumulado_en_el_mapa": ha(ac), "tierralta": ha(ti), "santa_cruz": ha(sc)}, "maximo": ha(prof[0][0] | prof[1][0] | prof[2][0])}
    guardar("agua.json", o); print(W, H, o["unosat"], "máx de los tres", o["maximo"], tab[:8], fuera)

def edificios(fu):
    import pyogrio, shapely
    r = {}
    for n in ("Tierralta_AffectedBuildings_20260210", "SantaCruz_AffectedBuildings_20260215"):
        g = shapely.from_wkb(pyogrio.raw.read(os.path.join(fu, "unosat", n + ".shp"))[2]); r[n.split("_")[0].lower()] = [[round(q.x, 5), round(q.y, 5)] for q in g]
    guardar("edificios.json", {"fuente": "UNOSAT FL20260210COL: edificios potencialmente afectados", **r}); print({k: len(v) for k, v in r.items()})

# ---------- Sentinel-2 ----------
def s2():
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.transform import from_bounds
    from scipy import ndimage as nd
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60")
    if os.path.exists(os.path.expanduser("~/.ccr/ca-bundle.crt")): os.environ["CURL_CA_BUNDLE"] = os.path.expanduser("~/.ccr/ca-bundle.crt")
    A = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"; r = 45; w, h = W * RES // r, H * RES // r; tr = from_bounds(X0, Y1 - h * r, X0 + w * r, Y1, w, h)
    def leer(f):
        im, ok = np.zeros((3, h, w), "u1"), np.zeros((h, w), bool)
        for q in ("P/VR", "P/VQ", "P/UR", "P/UQ", "N/VP", "N/UP"):
            x = bajar(f"{A}?list-type=2&delimiter=/&prefix=sentinel-s2-l2a-cogs/18/{q}/{f[:4]}/{int(f[4:6])}/").decode()
            for p in [p for p in re.findall(r"<Prefix>([^<]+/)</Prefix>", x) if f in p and p.endswith("L2A/")]:
                def g(n, m):
                    with rasterio.open("/vsicurl/" + A + p + n) as d, WarpedVRT(d, crs="EPSG:3857", transform=tr, width=w, height=h, resampling=m) as v: return v.read()
                scl = g("SCL.tif", rasterio.enums.Resampling.nearest)[0]; t = g("TCI.tif", rasterio.enums.Resampling.average)
                c = ~nd.binary_dilation(np.isin(scl, [9, 10]), iterations=4) & ~nd.binary_dilation(scl == 3, iterations=2) & ((scl != 8) | (t.mean(0) < 135)) & (scl > 1) & (t.max(0) > 0) & ~ok; im[:, c] = t[:, c]; ok |= c
        return f, im, ok
    meta = {}
    for n, fs in (("antes", ["20251226", "20251221", "20251206", "20251216", "20251231", "20260125"]), ("despues", ["20260209", "20260211", "20260204", "20260214", "20260219"])):
        im = np.zeros((3, h, w), "u1"); ok = np.zeros((h, w), bool); us = []
        with cf.ThreadPoolExecutor(5) as ex: L = list(ex.map(leer, fs))
        for f, t, c in L:
            q = c & ~ok
            if q.mean() > .002: im[:, q] = t[:, q]; ok |= q; us.append([f, round(100 * float(q.mean()))])
        Image.fromarray(np.dstack([*im, ok * 255]).astype("u1"), "RGBA").save(os.path.join(OUT, n + ".webp"), quality=74, method=6); meta[n] = us; print(n, us, "despejado", round(100 * ok.mean(), 1))
    guardar("s2.json", {**meta, "o": [X0 / K, float(LAT(Y1 - h * r)), (X0 + w * r) / K, float(LAT(Y1))]})

if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")] or ["datos", "region", "agua", "edificios", "s2"]
    arg = lambda k, d: next((x[len(k) + 3:] for x in sys.argv if x.startswith(f"--{k}=")), d)
    for p in a:
        if p == "region": region(arg("veredas", "shp_CRVeredas_2024.shp"))
        elif p in ("agua", "edificios"): globals()[p](arg("fuentes", "fuentes"))
        else: globals()[p]()
