#!/usr/bin/env python3
"""Datos de los mapas de 🎨 Visualización de datos (visualizacion-mapas.js) → data/visualizacion/mapas/.

  python3 tools/mapas_visualizacion.py ideam      mapas oficiales del IDEAM (no cambian; a mano, unos minutos)
  python3 tools/mapas_visualizacion.py rios       agua que cambió de sitio, 1984-2021 (JRC; a mano)
  python3 tools/mapas_visualizacion.py focos      focos de calor por satélite (NASA FIRMS, un archivo por año)
  python3 tools/mapas_visualizacion.py cultivos   hectáreas por municipio (UPRA, datos.gov.co)

Cada mapa oficial se guarda como una cuadrícula de clases (un byte por celda, de norte a sur, comprimida), con 0 = sin dato
o fuera del Tolima. Las clases y los años quedan en mapas/indice.json. El servidor del IDEAM no pide clave; sus capas de imagen
(escenarios y bosque) solo se dejan pedir como dibujo, así que cada color se devuelve a su clase con la leyenda del mismo servidor."""
import base64, concurrent.futures as cf, datetime, gzip, io, json, os, re, sys, time, unicodedata
import numpy as np, requests

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAL = os.path.join(AQUI, "data/visualizacion/mapas")
CAJA = (-76.15, 2.83, -74.43, 5.37)                      # oeste, sur, este, norte
MES, FINO, CAMPO, BOSQUE = (344, 508), (1032, 1524), (1720, 2540), (3440, 5080)      # columnas y filas de cada tipo de cuadrícula
IDEAM = "https://visualizador.ideam.gov.co/gisserver/rest/services/"
S = requests.Session()
MUN = json.load(open(os.path.join(AQUI, "data/municipios-tolima.json"), encoding="utf-8"))["geo"]["features"]


def pide(u, post=None, veces=5, **k):
    for i in range(veces):
        try:
            r = S.post(u, data=post, timeout=120) if post else S.get(u, timeout=120, **k)
            if r.ok: return r
            e = f"{r.status_code}"
        except requests.RequestException as x: e = str(x)[:120]
        time.sleep(2 * 2 ** i)
    raise RuntimeError(f"{u}: {e}")


def guarda(nombre, a):
    os.makedirs(os.path.dirname(f"{SAL}/{nombre}"), exist_ok=True)
    with open(f"{SAL}/{nombre}.bin.gz", "wb") as f: f.write(gzip.compress(np.ascontiguousarray(a).tobytes(), 9, mtime=0))


def indice(**k):
    p = f"{SAL}/indice.json"; J = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
    J.update(k); json.dump(J, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


def simple(s): return re.sub(r"^(san sebastian de|el) ", "", unicodedata.normalize("NFD", s.split(" (")[0].lower()).encode("ascii", "ignore").decode().strip())
NOMBRE = {simple(f["properties"]["n"]): f["properties"]["n"] for f in MUN} | {"armero": "Armero (Guayabal)", "armero guayabal": "Armero (Guayabal)", "valle de san juan": "Valle de San Juan"}


# ---------- IDEAM ----------
def transforma(t):
    from rasterio.transform import from_bounds
    return from_bounds(*CAJA, *t)


def departamento(t, margen=3):
    """Celdas del Tolima, con unas pocas de más para que el recorte por el límite quede limpio."""
    from rasterio.features import rasterize
    m = rasterize([f["geometry"] for f in MUN], out_shape=t[::-1], transform=transforma(t), all_touched=True).astype(bool)
    for _ in range(margen): m = m | np.roll(m, 1, 0) | np.roll(m, -1, 0) | np.roll(m, 1, 1) | np.roll(m, -1, 1)
    return m


def rellena(a, t):
    """Las celdas sin clase dentro del Tolima (bordes entre polígonos o colores mezclados) toman la de la celda más cercana."""
    from scipy.ndimage import distance_transform_edt
    m = departamento(t)
    if (a == 0).all(): raise RuntimeError("capa vacía")
    j = distance_transform_edt(a == 0, return_distances=False, return_indices=True); return np.where(m, a[tuple(j)], 0).astype("u1")


def poligonos(serv, capa):
    """Todos los polígonos de la caja: primero los números y luego de a 60, porque el paginado del servidor se corta antes."""
    u = f"{IDEAM}{serv}/MapServer/{capa}/query"
    ids = pide(u, params=dict(geometry=",".join(map(str, CAJA)), geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects", where="1=1", returnIdsOnly="true", f="json")).json()["objectIds"]; F = []
    for i in range(0, len(ids), 60): F += pide(u, post=dict(objectIds=",".join(map(str, ids[i:i + 60])), outFields="*", outSR=4326, geometryPrecision=4, f="geojson")).json()["features"]
    if len(F) != len(ids): raise RuntimeError(f"{serv}/{capa}: {len(F)} de {len(ids)} polígonos")
    return [f for f in F if f["geometry"]]


def clases(F, campo, tabla, t):
    """tabla: texto sin espacios → clase (1, 2…). Un texto desconocido detiene todo: no se adivina."""
    from rasterio.features import rasterize
    L = []
    for f in F:
        v = re.sub(r"\s", "", str(f["properties"][campo]))
        L.append((f["geometry"], tabla[v] if v else int(f["properties"]["gridcode"])))      # en casi todo 1970 el texto viene vacío y la clase solo está en gridcode
    return rellena(rasterize(L, out_shape=t[::-1], transform=transforma(t), dtype="u1"), t)


def mes_de(f):
    v = next(f["properties"][k] for k in f["properties"] if re.match(r"per(iodo)?_?fin", k))
    return (datetime.datetime(1970, 1, 1) + datetime.timedelta(milliseconds=v)).month if isinstance(v, (int, float)) else int(str(v)[5:7])


MM = ["0-50", "50-100", "100-150", "150-200", "200-300", "300-400", "400-600", "600-800", "800-1000", ">1000"]
DIAS = ["0-4", "4-8", "8-12", "12-16", "16-20", "20-24", "24-28"]
def doce(serv, capa, campo, tabla):
    F = poligonos(serv, capa); M = [[f for f in F if mes_de(f) == m] for m in range(1, 13)]
    return np.stack([clases(q, campo, tabla, MES) for q in M])


def dibujo(serv, capa, t, caja=CAJA):
    from PIL import Image
    r = pide(f"{IDEAM}{serv}/MapServer/export", params=dict(bbox=",".join(map(str, caja)), bboxSR=4326, imageSR=4326, size=f"{t[0]},{t[1]}", layers=f"show:{capa}", format="png32", transparent="true", f="image"))
    a = np.array(Image.open(io.BytesIO(r.content)).convert("RGBA")).astype("i4")
    if a.shape[:2] != t[::-1]: raise RuntimeError(f"{serv}/{capa}: el dibujo llegó de {a.shape}")
    return a


LEY = {}
def leyenda(serv, capa):
    """color → texto, según el mismo servidor"""
    from PIL import Image
    if serv not in LEY: LEY[serv] = {l["layerId"]: l["legend"] for l in pide(f"{IDEAM}{serv}/MapServer/legend?f=json").json()["layers"]}
    o = []
    for x in LEY[serv][capa]:
        im = Image.open(io.BytesIO(base64.b64decode(x["imageData"]))).convert("RGBA"); o.append((im.getpixel((im.width // 2, im.height // 2))[:3], x["label"]))
    return o


def por_color(a, L, tol=1):
    """L: [(rgb, clase)]. Un color que no está en la leyenda queda en 0 y se rellena después."""
    o = np.zeros(a.shape[:2], "u1")
    for c, k in L: o[(np.abs(a[..., :3] - np.array(c)).max(-1) <= tol) & (a[..., 3] > 200)] = k
    return o


def grupo(t):
    c = re.match(r"(\d)\.(\d+)\.?(\d*)", t)
    if not c: return 0
    a, b, d = c[1], c[2], c[3]
    if a == "1": return 1
    if a == "2": return {"1": 2, "2": 3, "3": 4, "4": 5}[b]
    if a == "3": return (7 if d == "5" else 6) if b == "1" else (8 if d == "1" else 9) if b == "2" else 11 if d == "5" else 10
    return 13 if a == "9" else 12


def bosque(pool):
    """De cada celda: 1 a 15 = el período en que el IDEAM la marcó deforestada por primera vez; 20 = bosque en 2024; 21 = sin información en 2024; 22 = lo demás."""
    nx, ny = BOSQUE[0] // 2, BOSQUE[1] // 2; mx, my = (CAJA[0] + CAJA[2]) / 2, (CAJA[1] + CAJA[3]) / 2
    Q = [(0, 0, (CAJA[0], my, mx, CAJA[3])), (0, 1, (mx, my, CAJA[2], CAJA[3])), (1, 0, (CAJA[0], CAJA[1], mx, my)), (1, 1, (mx, CAJA[1], CAJA[2], my))]
    S_ = "Dinamica_Cambio_Cobertura_Bosque"; NOM = {"bosque estable": 1, "deforestación": 2, "sin información": 3, "regeneración": 4, "no bosque estable": 5, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5}
    def uno(i):
        L = [(c, NOM[t.strip().lower()]) for c, t in leyenda(S_, i) if t.strip().lower() in NOM]; o = np.zeros(BOSQUE[::-1], "u1")
        for f, c, q in Q: o[f * ny:(f + 1) * ny, c * nx:(c + 1) * nx] = por_color(dibujo(S_, i, (nx, ny), q), L)
        return o
    m = departamento(BOSQUE, 2); o = np.full(BOSQUE[::-1], 22, "u1"); sin = {}
    for i, a in zip(range(1, 16), pool.map(uno, range(1, 16))):
        o[(a == 2) & (o == 22)] = i; sin[i] = round(float((a[m] == 3).mean()) * 100, 1)
        print("bosque", i, {k: round(float((a[m] == k).mean()) * 100, 2) for k in range(6)}, flush=True)
    # manda la pérdida, aunque después haya vuelto a salir bosque; lo demás es lo que hay en el último período
    r = o == 22; o[r & ((a == 1) | (a == 4))] = 20; o[r & (a == 3)] = 21
    guarda("bosque", np.where(m, o, 0)); return sin


def ideam():
    K = lambda L: {re.sub(r"\s", "", x): i + 1 for i, x in enumerate(L)}
    leyenda("Escenario_Cambio_Climatico", 41); leyenda("Estado_Cobertura_Tierra", 10); leyenda("Dinamica_Cambio_Cobertura_Bosque", 1)
    def hecho(f): print(f.nombre, "listo", flush=True) if not f.exception() else print(f.nombre, "ERROR", repr(f.exception()), flush=True)
    with cf.ThreadPoolExecutor(8) as P, cf.ThreadPoolExecutor(4) as B:
        T = {}
        def va(n, f, *a): T[n] = P.submit(f, *a); T[n].nombre = n; T[n].add_done_callback(hecho)
        for a in range(1970, 2017): va(f"lluvia/{a}", doce, "Clima_Precipitacion", a - 1967, "rango", K(MM))
        va("dias", doce, "Clima_Precipitacion", 60, "rangos", K([x + "días" for x in DIAS])); va("normal", doce, "Clima_Precipitacion", 62, "rangos", K([x + "mm" for x in MM]))
        ll = K(["Déficit Severo (< 40)", "Déficit (40 - 80)", "Normal (80 - 120)", "Excedente (120 - 160)", "Excedente Severo (> 160)"]) | K(["< 40%", "40% - 80%", "80% - 120%", "120% - 160%", "> 160%"])
        te = K(["Enfriamiento Severo (<- 0.5)", "Enfriamiento (- 0.5 - -0.2)", "Normal (-0.2 - 0.2)", "Calentamiento (0.2 - 0.5)", "Calentamiento Severo (> 0.5)"])
        EV = {"nino-lluvia": ("Fenomeno_El_nino", range(24, 34), ll, ["1965-66", "1969-70", "1972-73", "1976-77", "1982-83", "1986-87", "1991-92", "1997-98", "2006-07", "2009-10"]), "nino-temp": ("Fenomeno_El_nino", range(69, 79), te, None),
              "nina-lluvia": ("Fenomeno_La_Nina", [26, *range(1, 9)], ll, ["1964", "1967-68", "1970-71", "1973-74", "1974-75", "1988-89", "1999-00", "2007-08", "2010-11"]), "nina-temp": ("Fenomeno_La_Nina", range(58, 66), te, ["1967-68", "1970-71", "1973-74", "1975-76", "1988-89", "1999-00", "2007-08", "2010-11"])}
        for n, (s, cc, tb, _) in EV.items(): va(n, lambda s=s, cc=cc, tb=tb: np.stack([clases(poligonos(s, c), "rango", tb, MES) for c in cc]))
        PISO = ["Calido", "Templado", "Frio", "Muy frio", "Extremadamente frio", "Nival"]; HUM = ["Arido", "Semiarido", "Semihumedo", "Humedo", "Superhumedo"]
        # 10 × piso + humedad; un piso sin humedad (la nieve) queda en 10 × piso + 5
        va("pisos", clases, poligonos("Clima_Analisis_Climatico", 3), "caldas_lang", {re.sub(r"\s", "", f"{p} {h}"): 10 * (i + 1) + j + 1 for i, p in enumerate(PISO) for j, h in enumerate(HUM)}, FINO)
        # escenarios: 2 datos × 4 escenarios × 4 períodos
        def ssp(c):
            L = leyenda("Escenario_Cambio_Climatico", c); return rellena(por_color(dibujo("Escenario_Cambio_Climatico", c, MES), [(x, i + 1) for i, (x, _) in enumerate(L)]), MES)
        for n, c0 in (("futuro-lluvia", 41), ("futuro-temp", 73)): va(n, lambda c0=c0: np.stack([ssp(c) for c in range(c0, c0 + 16)]))
        def cob(c): return rellena(por_color(dibujo("Estado_Cobertura_Tierra", c, CAMPO), [(x, grupo(t)) for x, t in leyenda("Estado_Cobertura_Tierra", c) if grupo(t)]), CAMPO)
        for n, c in (("2000", 0), ("2005", 1), ("2010", 2), ("2018", 5), ("2020", 6), ("2022", 7), ("2024", 10)): va(f"cobertura/{n}", cob, c)
        CAM = {"Antrópico Estable": 1, "Natural Estable": 2, "Recuperación": 3, "Transformación": 4}
        def cam(c): return rellena(por_color(dibujo("Estado_Cobertura_Tierra", c, CAMPO), [(x, CAM[t.split(",")[0]]) for x, t in leyenda("Estado_Cobertura_Tierra", c)]), CAMPO)
        for n, c in (("2018-2020", 8), ("2020-2022", 9), ("2022-2024", 11)): va(f"cobertura/cambio-{n}", cam, c)
        sin = bosque(B)
        for n, f in T.items(): guarda(n, f.result())
    # glaciares: el borde del hielo en cinco fechas; coordenadas enteras de 1e-5 grados
    G = {}
    for n, c in (("ruiz", 2), ("isabel", 3), ("tolima", 5)):
        from shapely.geometry import shape
        L = []
        for f in poligonos("Dinamica_Ecosistemas", c):
            g = shape(f["geometry"]).simplify(.00008); v = f["properties"]["ano_inter"]; a = (datetime.datetime(1970, 1, 1) + datetime.timedelta(milliseconds=v)).year
            L.append({"a": a, "km2": f["properties"]["area_glaciar"], "p": [[[round(z * 1e5) for xy in r.coords for z in xy[:2]] for r in (p.exterior, *p.interiors)] for p in getattr(g, "geoms", [g])]})
        G[n] = sorted(L, key=lambda q: q["a"])
    R = {}
    for k, s, c, v in (("riesgo", "Riesgo_Ambiental", 0, "riesgo_cc"), ("vulner", "Vulnerabilidad_Cambio_Climatico", 5, "vul_cc")):
        R[k] = {NOMBRE[simple(f["properties"]["nom_mpio"])]: f["properties"][v] for f in poligonos(s, c) if f["properties"]["nom_dpto"] == "TOLIMA"}
        if len(R[k]) != 47: raise RuntimeError(f"{k}: {len(R[k])} municipios")
    indice(caja=CAJA, mes=MES, fino=FINO, campo=CAMPO, bosque=BOSQUE, sin_info=sin, eventos={n: (L or EV["nino-lluvia"][3]) for n, (_, _, _, L) in EV.items()}, glaciares=G, **R)


# ---------- agua que cambió de sitio (Comisión Europea, JRC) ----------
def rios():
    """Transiciones del agua 1984-2021, celdas de 0,00025°; recortes de 0,25° y solo los que tienen agua."""
    import rasterio
    from rasterio.windows import from_bounds
    u = "/vsicurl/https://storage.googleapis.com/global-surface-water/downloads2021/transitions/transitions_80W_10Nv1_4_2021.tif"; B = (-76.25, 2.75, -74.25, 5.5); n = 1000
    with rasterio.open(u) as r: a = r.read(1, window=from_bounds(*B, r.transform).round_offsets().round_lengths())
    if a.shape != (11 * n, 8 * n): raise RuntimeError(f"agua: {a.shape}")
    a = np.where(a > 10, 0, a).astype("u1"); H = []
    for j in range(11):
        for i in range(8):
            q = a[j * n:(j + 1) * n, i * n:(i + 1) * n]
            if (q > 0).sum() > 20: guarda(f"rios/{i}-{j}", q); H.append(f"{i}-{j}")
    # dónde abrir cada municipio: el sitio con más agua nueva o perdida
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from scipy.ndimage import uniform_filter
    c = np.isin(a, (2, 3, 5, 6)); d = uniform_filter(c.astype("f4"), 600); M = rasterize([(f["geometry"], i + 1) for i, f in enumerate(MUN)], out_shape=a.shape, transform=from_origin(B[0], B[3], .00025, .00025), dtype="u1"); T = {}
    for i, f in enumerate(MUN):
        m = M == i + 1; k = int((c & m).sum()) * .09 * .767      # hectáreas: 27,8 m × 27,7 m por celda
        if k < 30: continue
        y, x = np.unravel_index(np.where(m, d, -1).argmax(), d.shape); T[f["properties"]["n"]] = [round(B[0] + x * .00025, 3), round(B[3] - y * .00025, 3)]
    indice(rios={"caja": B, "n": n, "paso": .00025, "hay": H, "ver": T}); print("rios", len(H), T)


# ---------- focos de calor (NASA FIRMS, archivo por año y país) ----------
def dentro(x, y):
    m = np.zeros(len(x), bool)
    for f in MUN:
        g = f["geometry"]; d = np.zeros(len(x), bool)
        for p in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
            for r in p:
                r = np.array(r)[:, :2]
                for (x0, y0), (x1, y1) in zip(r, np.roll(r, -1, 0)):
                    if y0 != y1: k = (y0 > y) != (y1 > y); d[k] ^= x[k] < (x1 - x0) * (y[k] - y0) / (y1 - y0) + x0
        m |= d
    return m


def focos():
    """Suomi NPP (VIIRS, 375 m). Fuera los de confianza baja y las fuentes fijas (tipo distinto de 0). Solo años completos ya revisados por la NASA."""
    import csv
    p = f"{SAL}/focos.bin.gz"; J = json.load(open(f"{SAL}/indice.json", encoding="utf-8")).get("focos") if os.path.exists(p) else None
    A = [] if not J else [np.frombuffer(gzip.open(p).read(), "<i2").reshape(-1, 3)]; a0 = J["hasta"] + 1 if J else 2012
    def lee(a):
        r = S.get(f"https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/{a}/viirs-snpp_{a}_Colombia.csv", timeout=300)
        if r.status_code == 404: return None
        r.raise_for_status(); T = list(csv.DictReader(io.StringIO(r.text)))
        if not any(q["acq_date"][5:7] == "12" for q in T): return None      # año todavía incompleto
        L = [q for q in T if q["type"] == "0" and q["confidence"] != "l" and CAJA[0] < float(q["longitude"]) < CAJA[2] and CAJA[1] < float(q["latitude"]) < CAJA[3]]
        x, y = np.array([float(q["longitude"]) for q in L]), np.array([float(q["latitude"]) for q in L]); m = dentro(x, y)
        return np.stack([np.round((x - CAJA[0]) * 1e4), np.round((y - CAJA[1]) * 1e4), np.array([(a - 2012) * 12 + int(q["acq_date"][5:7]) - 1 for q in L])], 1)[m].astype("<i2")
    hasta = a0 - 1
    with cf.ThreadPoolExecutor(4) as P:
        for a, q in zip(range(a0, datetime.date.today().year), P.map(lee, range(a0, datetime.date.today().year))):
            if q is None: break
            print(a, len(q)); A.append(q); hasta = a
    if hasta < a0: return print("focos: sin años nuevos")
    guarda("focos", np.concatenate(A)); indice(focos={"desde": 2012, "hasta": hasta})


# ---------- cultivos (UPRA, Evaluaciones Agropecuarias Municipales) ----------
def cultivos():
    """Hectáreas sembradas por municipio, cultivo y año. Los de ciclo corto suman los dos semestres, como los publica la UPRA."""
    F = []
    while True:
        q = pide("https://www.datos.gov.co/resource/uejq-wxrr.json", params={"$where": "c_digo_dane_departamento='73'", "$order": ":id", "$limit": 5000, "$offset": len(F)}).json(); F += q
        if len(q) < 5000: break
    Y = sorted({int(f["a_o"]) for f in F}); C = {}
    for f in F:
        h = float(f.get("rea_sembrada") or 0); m = C.setdefault(f["cultivo"].strip().capitalize(), {}).setdefault(NOMBRE[simple(f["municipio"])], [0] * len(Y)); m[Y.index(int(f["a_o"]))] += h
    C = {c: {m: [round(x, 1) for x in v] for m, v in sorted(q.items()) if sum(v)} for c, q in sorted(C.items())}; C = {c: q for c, q in C.items() if q}
    if len(Y) < 7 or len(C) < 20: raise RuntimeError(f"cultivos: {len(Y)} años y {len(C)} cultivos")
    json.dump({"anios": Y, "cultivos": C}, open(f"{SAL}/cultivos.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":")); print("cultivos", Y, len(C))


if __name__ == "__main__":
    os.makedirs(SAL, exist_ok=True)
    for x in sys.argv[1:] or ["focos", "cultivos"]: {"ideam": ideam, "rios": rios, "focos": focos, "cultivos": cultivos}[x]()
