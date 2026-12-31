#!/usr/bin/env python3
"""⛰️ Simulación Rosas (Cauca), deslizamiento del 9 ene 2023 (simulacion-rosas.html): arma data/simulacion/rosas-2023/.

Tiempo: minutos desde t0 = 2023-01-04T00:00 hora Colombia (el día de las primeras grietas), hasta FIN = 21600 (19 ene 00:00).
Pasos (uno o varios como argumentos; sin argumentos, todos):
  ideam     lluvia de las estaciones automáticas de alrededor (datos.gov.co) → ideam.json. Ninguna está en Rosas; la de Párraga, a 1,6 km,
            es convencional y no está en los datos abiertos: sus cifras son las que publica el informe del SGC
  diaria    lluvia diaria por satélite desde el 1 dic 2022 (NOAA CMORPH CDR, 0,25°) → diaria.json
  parraga   lluvia de cada día en el pluviómetro de Párraga, calcada de las figuras 23 y 24 del informe del SGC (--sgc=pdf) → parraga.json
  s2        Sentinel-2 antes (3 oct 2022) y después (5 feb 2023) → antes.webp, despues.webp, s2.json
  masa      hora en que llega el movimiento a cada punto, con los contornos de trazo.json → masa.png, relieve.png, masa.json
            (--dem=carpeta, Copernicus GLO-30). Antes hay que correr tools/simulacion_rosas_trazo.py
  contexto  veredas (--veredas=shp_CRVeredas_2024, sin extensión), trazado viejo de la Panamericana en OpenStreetMap (--osm=carpeta) → contexto.json
Además: tools/simulacion_nubes.py rosas-2023, tools/simulacion_cmorph.py rosas-2023 y tools/simulacion_relieve.py simulacion/rosas-2023.

Fuentes principales:
  · Servicio Geológico Colombiano, informe de visita de emergencia de enero de 2023: hora del movimiento (9 ene, 4:00 a. m.), contornos y hectáreas
    del 10, 13 y 18 de enero, velocidad del flujo (cerca de 7 km/h) y hogares por vereda.
  · ICube-SERTIT para la Carta Internacional (activación 794): contorno, edificios y vías el 3 de febrero de 2023. UNOSAT no tiene ningún producto de
    Rosas (se revisó su catálogo completo y HDX el 25 dic 2026).

masa.png (5 m, EPSG:3857): R,G = medio minuto en que empieza el movimiento (0 = no llega); B: bit 1 = quebrada, bit 2 = suelo desnudo en Sentinel-2
el 5 feb 2023, y desde el 4 el tramo: 0 = flujo que baja por la quebrada (su hora es la de llegada a cada punto), 1 = ladera del 9 de enero,
2 = lo que se sumó del 10 al 13, 3 = del 13 al 18. Alfa 255.   ruta.png: R,G = dirección cuesta abajo (este y sur, 128 = 0).
  · El CONTORNO de cada fecha es del SGC. La ladera de un tramo se mueve toda a la vez, como lo contaron los testigos: no se dibuja un borde que
    avance hacia arriba, porque parecería que el suelo sube. La corona sí retrocedió cuesta arriba, y eso se ve en los contornos.
  · Estimado: los DUR minutos de la primera ladera y el reparto parejo entre fecha y fecha. El flujo baja por la quebrada a VEL.
Necesita numpy, scipy, h5py, pyproj, pillow, rasterio, shapely.
"""
import concurrent.futures as cf, datetime as dt, glob, io, json, os, struct, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacion", "rosas-2023")
T0, FIN = dt.datetime(2023, 1, 4), 21600          # hora Colombia
T_MOV = 5 * 1440 + 240                            # 9 ene, 4:00 a. m.
VEL = 7 / 3.6                                     # m/s, SGC
HA = [(T_MOV, 0), (6 * 1440 + 720, 64.72), (9 * 1440 + 720, 87.16), (14 * 1440 + 720, 89.12)]   # SGC; mediodía de cada fecha
ROSAS = (2.248, -76.779)
CAJA = (-76.7985, 2.205, -76.752, 2.268)          # O, S, E, N (al oeste termina la escena de Sentinel-2)
K = 20037508.342789244 / 180
my = lambda la: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) * K
lat = lambda y: np.degrees(2 * np.arctan(np.exp(np.radians(y / K))) - np.pi / 2)
RES, ESC = 5, np.cos(np.radians(2.24))
PIE = (2.24195, -76.7775)                         # donde la masa entra a la quebrada: al norte, la ladera; al sur, el flujo
DUR = 60                                          # min en que la ladera del 9 de enero aparece como suelo removido: ningún informe da el tiempo

def bajar(url, n=4):
    for i in range(n):
        try: return urllib.request.urlopen(url, timeout=90).read()
        except Exception:
            if i == n - 1: raise
def guardar(n, o):
    os.makedirs(OUT, exist_ok=True); json.dump(o, open(os.path.join(OUT, n), "w"), ensure_ascii=False, separators=(",", ":"))

def ideam():
    r = {}
    def una(c):
        q = {"$select": "fechaobservacion,valorobservado,nombreestacion,municipio,latitud,longitud", "$order": "fechaobservacion", "$limit": "9000",
             "$where": f"codigoestacion='{c}' AND fechaobservacion between '2023-01-04T00:00:00' and '2023-01-19T00:00:00'"}
        return c, json.loads(bajar("https://www.datos.gov.co/resource/s54a-sgyg.json?" + urllib.parse.urlencode(q)))
    with cf.ThreadPoolExecutor(4) as ex:
        for c, f in ex.map(una, ("2603500127", "0026027200", "0026015040", "0052015501")):
            s = {}; la, lo = float(f[0]["latitud"]), float(f[0]["longitud"])
            for x in f: h = int((dt.datetime.fromisoformat(x["fechaobservacion"][:19]) - T0).total_seconds() // 3600); s.setdefault(h, []).append(float(x["valorobservado"]))
            km = np.hypot((la - ROSAS[0]) * 110.6, (lo - ROSAS[1]) * 111.2)
            r[c.lstrip("0")] = {"n": f[0]["nombreestacion"].split(" - AUT")[0].strip(), "mun": f[0]["municipio"], "lat": la, "lon": lo, "km": round(float(km)), "horas": len(s), "s": [[h, round(sum(v), 1)] for h, v in sorted(s.items()) if sum(v) > 0]}
            print(r[c.lstrip("0")]["n"], round(km), "km;", len(f), "lecturas,", len(s), "de 360 horas;", round(sum(sum(v) for v in s.values()), 1), "mm")
    guardar("ideam.json", {"fuente": "IDEAM vía datos.gov.co (s54a-sgyg)", "est": r})

def diaria():
    import h5py
    D = [dt.date(2022, 12, 1) + dt.timedelta(days=i) for i in range(49)]
    def uno(d):
        b = bajar(f"https://noaa-cdr-precip-cmorph-pds.s3.amazonaws.com/data/daily/0.25deg/{d:%Y/%m}/CMORPH_V1.0_ADJ_0.25deg-DLY_00Z_{d:%Y%m%d}.nc")
        with h5py.File(io.BytesIO(b)) as f:
            la, lo = f["lat"][:], f["lon"][:]; j, i = abs(la - ROSAS[0]).argmin(), abs((lo + 180) % 360 - 180 - ROSAS[1]).argmin(); q = f["cmorph"]; v = float(q[0, j, i]); fa = q.attrs.get("scale_factor", [1])[0]
            return round(v * float(fa), 1) if v >= 0 else None, float(la[j]), float((lo[i] + 180) % 360 - 180)
    with cf.ThreadPoolExecutor(12) as ex: R = list(ex.map(uno, D))
    guardar("diaria.json", {"fuente": "NOAA CMORPH CDR V1.0 diario, 0,25°. Cada día va de 7 p. m. a 7 p. m. hora Colombia (00Z a 00Z)", "desde": str(D[0]), "celda": [round(v, 3) for v in R[0][1:]], "mm": [r[0] for r in R]})
    print([(str(d)[5:], r[0]) for d, r in zip(D, R)]); print("1 dic a 8 ene:", round(sum(r[0] or 0 for r in R[:39]), 1))

# ---------- el pluviómetro de Párraga (IDEAM 52010050) ----------
# Las figuras 23 y 24 son curvas acumuladas; los totales y el valor del 9 de enero están escritos. Lo demás se lee con un error de unos 2 mm.
def parraga(pdf):
    import subprocess, tempfile
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["pdfimages", "-f", "26", "-l", "26", "-png", pdf, d + "/h"], check=True); F = [np.asarray(Image.open(f).convert("RGB")).astype(float) for f in sorted(glob.glob(d + "/h*.png"))]
    def curva(a, n, x0, x1, y0, px):       # x del primer y del último día, y del cero, píxeles por mm
        w = np.clip((a[..., 2] - a[..., 0]) / 130, 0, 1); w[w < .35] = 0; Y = np.arange(len(w))
        return [(y0 - np.mean([(w[:, q] * Y).sum() / w[:, q].sum() for q in (int(np.floor(x)), int(np.ceil(x)))])) / px for x in np.linspace(x0, x1, n)]
    A, B = curva(F[0], 31, 86, 934, 282, 236 / 450), curva(F[1], 16, 68, 921, 350, 299 / 300)
    A[0] = 0; A[14] = 416.2 - 282.4; B[14] = 282.4 - 94.8; B[15] = 282.4
    v = [round(max(0, x)) for x in np.diff(A[:15])] + [round(B[0])] + [round(max(0, x)) for x in np.diff(B)]; v[-1] = 94.8
    guardar("parraga.json", {"fuente": "IDEAM, estación Párraga [52010050]; figuras 23 y 24 y tabla 1 del informe del SGC", "lat": 2.23225, "lon": -76.787861, "desde": "2022-12-11", "d15": 282.4, "d30": 416.2, "mm": v}); print(v, round(sum(v), 1), round(sum(v[14:]), 1))

# ---------- Sentinel-2 ----------
A = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/18/N/UH/"
ESCENAS = {"antes": "S2B_18NUH_20221003_0_L2A", "despues": "S2A_18NUH_20230205_0_L2A"}
def leer(escena, banda, b, res):
    import rasterio
    from rasterio.transform import from_bounds
    from rasterio.vrt import WarpedVRT
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60"); ca = os.path.expanduser("~/.ccr/ca-bundle.crt")
    if os.path.exists(ca): os.environ["CURL_CA_BUNDLE"] = ca
    d = escena[10:18]; w, h = round((b[2] - b[0]) / res), round((b[3] - b[1]) / res)
    with rasterio.open(f"{A}{d[:4]}/{int(d[4:6])}/{escena}/{banda}.tif") as r, WarpedVRT(r, crs="EPSG:3857", transform=from_bounds(*b, w, h), width=w, height=h, resampling=rasterio.enums.Resampling.bilinear) as v: return v.read()
def s2():
    b = (CAJA[0] * K, my(CAJA[1]), CAJA[2] * K, my(CAJA[3]))
    for n, e in ESCENAS.items():
        im = leer(e, "TCI", b, 5).transpose(1, 2, 0); Image.fromarray(np.clip(im * 1.45, 0, 255).astype("u1")).save(os.path.join(OUT, n + ".webp"), quality=84, method=6); print(n, im.shape)
    guardar("s2.json", {"antes": ["20221003"], "despues": ["20230205"], "o": CAJA})

def altura(dem, X, Y):
    """Copernicus GLO-30, bilineal, en puntos Web Mercator."""
    import rasterio
    from scipy.ndimage import map_coordinates
    lo, la = X / K, lat(Y); o = np.full(lo.shape, np.nan)
    for f in glob.glob(os.path.join(dem, "Copernicus_DSM_COG_10_*.tif")):
        with rasterio.open(f) as d:
            b = d.bounds; q = (lo >= b.left) & (lo < b.right) & (la >= b.bottom) & (la < b.top)
            if not q.any(): continue
            c, r = ~d.transform * (lo[q], la[q]); w = rasterio.windows.Window(int(c.min()) - 2, int(r.min()) - 2, int(np.ptp(c)) + 6, int(np.ptp(r)) + 6)
            o[q] = map_coordinates(d.read(1, window=w).astype("f4"), [r - w.row_off - .5, c - w.col_off - .5], order=1, mode="nearest")
    return o

# ---------- masa ----------
def masa(dem):
    from pyproj import Transformer
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    from shapely import transform as mover
    from shapely.geometry import shape
    J = json.load(open(os.path.join(OUT, "trazo.json")))["sgc"]; G = {k: mover(shape(J[k]["g"]), lambda p: np.c_[p[:, 0] * K, my(p[:, 1])]) for k in J}
    x0 = np.floor((G["18"].bounds[0] - 60) / 20) * 20; y1 = np.ceil((G["18"].bounds[3] + 60) / 20) * 20; w, h = int(np.ceil((G["18"].bounds[2] + 60 - x0) / 20) * 4), int(np.ceil((y1 - G["18"].bounds[1] + 60) / 20) * 4); b = (x0, y1 - h * RES, x0 + w * RES, y1)
    en = lambda k: rasterize([G[k]], (h, w), transform=from_origin(x0, y1, RES, RES)).astype(bool); Z10 = en("10"); Z13 = en("13") | Z10; Z = en("18") | Z13
    r, i = (leer(ESCENAS["despues"], k, b, RES)[0].astype(float) for k in ("B04", "B08")); desn = (i - r) / (i + r + 1) < .5
    XX, YY = np.meshgrid(x0 + (np.arange(w) + .5) * RES, y1 - (np.arange(h) + .5) * RES); LA = lat(YY); flujo = Z & (LA < PIE[0])
    # distancia por dentro del contorno
    ys, xs = np.nonzero(Z); idx = -np.ones(Z.shape, int); idx[ys, xs] = np.arange(len(ys)); I, O, V = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = idx[ys, xs]; yy, xx = ys + dy, xs + dx; ok = (yy < h) & (xx >= 0) & (xx < w); a = a[ok]; c = idx[yy[ok], xx[ok]]; k = c >= 0; I.append(a[k]); O.append(c[k]); V.append(np.full(k.sum(), np.hypot(dy, dx) * RES * ESC))
    g = coo_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(O))), shape=(len(ys),) * 2).tocsr(); de = lambda q: dijkstra(g, directed=False, indices=np.nonzero(q)[0], min_only=True)
    z10, z13, fl = Z10[ys, xs], Z13[ys, xs], flujo[ys, xs]; pie = int(np.argmin((XX[ys, xs] / K - PIE[1]) ** 2 + (LA[ys, xs] - PIE[0]) ** 2)); d = de(np.arange(len(ys)) == pie); t = np.full(len(ys), float(FIN))
    q = z10 & fl; t[q] = T_MOV + 1 + d[q] / VEL / 60                                       # el flujo, desde el pie, a la velocidad que midió el SGC
    # la ladera se mueve entera: cada tramo tiene una sola hora de inicio y la página lo hace aparecer parejo, sin un borde que avance
    tramo = np.where(z10, 1, np.where(z13, 2, 3)); ini = np.array([0, T_MOV, HA[1][0], HA[2][0]], float); largo10 = d[z10 & fl].max(); q = ~z10 & (~fl | (d <= largo10) | ~z13); t[q | (z10 & ~fl)] = ini[tramo][q | (z10 & ~fl)]
    q = ~z10 & z13 & fl & (d > largo10); t[q] = HA[1][0] + (d[q] - largo10) / (d[q].max() - largo10) * (HA[2][0] - HA[1][0]); tramo[(z10 & fl) | q] = 0   # el flujo del 10 al 13, quebrada abajo
    T = np.zeros(Z.shape, int); T[ys, xs] = np.ceil(t * 2); TR = np.zeros(Z.shape, int); TR[ys, xs] = tramo
    Image.fromarray(np.dstack([T >> 8, T & 255, np.where(Z, flujo * 1 + (desn | flujo) * 2 + TR * 4, 0)]).astype("u1")).save(os.path.join(OUT, "masa.png"), optimize=True)
    paso = 4; mw, mh = w // paso + 1, h // paso + 1; X, Y = np.meshgrid(x0 + np.arange(mw) * paso * RES, y1 - np.arange(mh) * paso * RES); z = altura(dem, X, Y); assert np.isfinite(z).all()
    zi = np.clip(np.round(z * 8), 0, 65535).astype(int); Image.fromarray(np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")).save(os.path.join(OUT, "relieve.png"), optimize=True)
    # hacia dónde baja cada punto: en la ladera, la pendiente del relieve suavizada a 60 m; en la quebrada, aguas abajo
    zc = altura(dem, XX, YY); gy, gx = np.gradient(gaussian_filter(zc, 12)); L = np.hypot(gx, gy) + 1e-9; lx, ly = -gx / L, -gy / L
    D = np.zeros(Z.shape); D[ys, xs] = d; D = D[tuple(distance_transform_edt(~Z, return_distances=False, return_indices=True))]; qy, qx = np.gradient(gaussian_filter(D, 3)); L = np.hypot(qx, qy) + 1e-9; k = gaussian_filter(flujo.astype(float), 6) / (gaussian_filter(Z.astype(float), 6) + 1e-9)
    ux, uy = lx * (1 - k) + qx / L * k, ly * (1 - k) + qy / L * k; L = np.hypot(ux, uy) + 1e-9; ux, uy = ux / L, uy / L
    Image.fromarray(np.dstack([np.round(ux * 127 + 128), np.round(uy * 127 + 128), ux * 0]).astype("u1")).save(os.path.join(OUT, "ruta.png"), optimize=True)
    ii, jj = np.mgrid[:h, :w]; baja = zc - map_coordinates(zc, [ii + uy * 10, jj + ux * 10], order=1, mode="nearest"); az = lambda q: round(float(np.degrees(np.arctan2(ux[q].mean(), -uy[q].mean())) % 360))
    lo = np.where(Z & ~flujo, jj, w).min(1, keepdims=True); hi = np.where(Z & ~flujo, jj, -1).max(1, keepdims=True); f = (jj - lo) / np.maximum(hi - lo, 1); la = Z & ~flujo
    print("a 50 m en la dirección del movimiento el terreno está más bajo en el", round(float((baja[la] > 0).mean() * 100), 1), "% de la ladera y el", round(float((baja[flujo] > -2).mean() * 100), 1), "% de la quebrada no sube; rumbo oeste, centro y este:", az(la & (f < .25)), az(la & (f > .35) & (f < .65)), az(la & (f > .75)))
    ha = lambda q: round(float(q.sum() * RES ** 2 * ESC ** 2 / 1e4), 1);
    guardar("masa.json", {"w": w, "h": h, "res": RES, "esq": [float(x0), float(y1)], "malla": [mw, mh, paso * RES], "ha": {"10": ha(Z10), "13": ha(Z13), "18": ha(Z)}, "ha_desnuda": ha(Z & desn), "largo_flujo_10": round(float(d[z10 & fl].max())), "largo_flujo": round(float(d[fl].max())),
        "largo_masa": round(float(np.ptp(YY[Z & ~flujo]) * ESC)), "ancho_masa": round(float(np.ptp(XX[Z & ~flujo]) * ESC)), "alto_corona": round(float(np.percentile(zc[Z], 99.5))), "alto_pie": round(float(zc[ys[pie], xs[pie]])), "alto_fin": round(float(zc[flujo].min())),
        "ini": T_MOV, "dur": DUR, "fin_flujo": round(float(t[z10 & fl].max()), 1), "vel": round(VEL, 2), "ha_sgc": HA, "pie": PIE, "fin": [0, T_MOV + DUR, HA[2][0], HA[3][0]]})
    print(json.load(open(os.path.join(OUT, "masa.json"))))
    v = np.zeros((h, w, 3), "u1"); u = np.where(T > 0, T / 2, 0); v[Z] = np.stack([np.interp(u[Z], [T_MOV, T_MOV + 65, HA[1][0] + 1, HA[2][0], HA[3][0]], k) for k in ([255, 250, 40, 40, 255], [40, 230, 220, 90, 60], [40, 40, 90, 255, 255])], 1); return v

# ---------- contexto ----------
VEREDAS = {"19622019": ("La Soledad", 73, 197), "19622007": ("Chontaduro", 64, 182), "19622027": ("Párraga Viejo", 49, 87), "19622034": ("Santa Clara", 29, 133), "19622023": ("Loma Grande", 2, 2)}   # hogares y personas, tabla de la UNGRD en el informe del SGC
def leer_veredas(p):
    d = open(p + ".dbf", "rb"); n, hl, rl = struct.unpack("<IHH", d.read(32)[4:12]); o, F = 1, {}
    while (b := d.read(32))[0] != 13: F[b[:11].split(b"\0")[0].decode()] = (o, b[16]); o += b[16]
    a, l = F["CODIGO_VER"]; d.seek(hl); D = d.read(); S = {i: c for i in range(n) if (c := D[i * rl + a:i * rl + a + l].decode("utf8", "replace").strip()) in VEREDAS}; s = open(p + ".shp", "rb"); s.seek(100)
    for i in range(max(S) + 1):
        L = struct.unpack(">ii", s.read(8))[1] * 2
        if i not in S: s.seek(L, 1); continue
        b = s.read(L); np_, k = struct.unpack("<ii", b[36:44]); pa = [*struct.unpack(f"<{np_}i", b[44:44 + 4 * np_]), k]; q = np.frombuffer(b, "<f8", 2 * k, 44 + 4 * np_).reshape(-1, 2); yield S[i], [q[x:y] for x, y in zip(pa, pa[1:])]
def contexto(ver, osm):
    from shapely.geometry import LineString, Polygon
    from shapely.ops import linemerge, unary_union
    J = json.load(open(os.path.join(OUT, "masa.json"))); P = np.asarray(Image.open(os.path.join(OUT, "masa.png")).convert("RGB")).astype(int); T = (P[..., 0] * 256 + P[..., 1]) / 2; red = lambda c: [[round(float(a), 6), round(float(b), 6)] for a, b in c]
    def hora(lo, la):
        X, Y = int((lo * K - J["esq"][0]) / RES), int((J["esq"][1] - my(la)) / RES); return float(T[Y, X]) if 0 <= X < J["w"] and 0 <= Y < J["h"] and T[Y, X] else None
    V = []
    for c, an in leer_veredas(ver):
        g = unary_union([Polygon(a).buffer(0) for a in an]).simplify(.00004); n, ho, pe = VEREDAS[c]; r = g.representative_point(); V.append({"n": n, "hogares": ho, "personas": pe, "c": red([(r.x, r.y)])[0], "g": {"type": "MultiPolygon", "coordinates": [[red(p.exterior.coords)] for p in getattr(g, "geoms", [g])]}})
    f = lambda n: json.load(open(os.path.join(osm, n + ".geojson")))["features"]; L = []
    for x in f("roads_lines"):   # el trazado de antes: la Panamericana y el tramo viejo, que hoy OSM llama Troncal de Occidente. Sin la variante de 2023
        p = x["properties"]; c = x["geometry"]["coordinates"]; nueva = p.get("name") == "Variante Provisional" or (p.get("highway") == "trunk" and all(-76.7819 <= a <= -76.77 and 2.233 <= b <= 2.2395 for a, b in c))
        vieja = p.get("name") == "Troncal de Occidente" or (p.get("highway") == "tertiary" and abs(c[0][0] + 76.7783913) < 1e-6)
        if (p.get("highway") == "trunk" or vieja) and not nueva: L.append(LineString(c))
    via = linemerge(L); via = max(via.geoms, key=lambda q: q.length) if via.geom_type == "MultiLineString" else via; ln = np.array([via.interpolate(k, normalized=True).coords[0] for k in np.linspace(0, 1, 6000)]); hs = [hora(*q) for q in ln]; k = [i for i, v in enumerate(hs) if v]
    km = lambda a: float(np.hypot(np.diff(a[:, 0]) * 111.2, np.diff(a[:, 1]) * 110.6).sum()); tr = ln[min(k):max(k) + 1]; print("vía", round(km(ln), 1), "km; tramo dentro del área", round(km(tr) * 1000), "m; llega", min(v for v in hs if v))
    s = lambda a: red(LineString(a).simplify(.00001).coords)
    guardar("contexto.json", {"fuente": "Veredas: DANE CRVeredas 2024. Vía: © colaboradores de OpenStreetMap, copia de HOT, may 2026", "veredas": V, "via": s(ln), "tramo": s(tr), "tramo_m": round(km(tr) * 1000), "t_via": min(v for v in hs if v)})

if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")] or ["ideam", "diaria", "parraga", "s2", "masa", "contexto"]
    arg = lambda k, d: next((x[len(k) + 3:] for x in sys.argv if x.startswith(f"--{k}=")), d)
    for p in a:
        if p == "masa":
            v = masa(arg("dem", "dem"))
            if arg("ver", ""): Image.fromarray(v).save(arg("ver", ""))   # para revisar el trazado sobre la imagen
        elif p == "parraga": parraga(arg("sgc", "sgc.pdf"))
        elif p == "contexto": contexto(arg("veredas", "shp_CRVeredas_2024"), arg("osm", "osm"))
        else: globals()[p]()
