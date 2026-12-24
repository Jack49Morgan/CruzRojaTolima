#!/usr/bin/env python3
"""🌊 Simulación Mocoa, 31 mar 2017 (simulacion-mocoa.html): baja los datos oficiales y arma data/simulacion/mocoa-2017/.

Tiempo: minutos desde t0 = 2017-03-31T12:00 hora Colombia, hasta FIN = 1080 (1 abr 06:00).
Pasos (uno o varios como argumentos; sin argumentos, todos):
  ideam     lluvia cada 10 min de las dos estaciones de Mocoa (datos.gov.co) → ideam.json
  goes      GOES-16: topes de nube (CMIP banda 13) cada 15 min → goes/*.png, goes.json
  cmorph    lluvia por satélite cada 30 min (NOAA CMORPH CDR, 8 km) → lluvia/*.png, cmorph.json
  s2        Sentinel-2 sin nubes antes / después → antes.webp, despues.webp, s2.json
  crecida   zonas de UNOSAT (--unosat=carpeta con los shapefiles) → crecida.png, relieve.png, crecida.json, zonas.json
  danos     edificios dañados de UNOSAT → danos.json (después de «crecida»)

UNOSAT, producto LS20170403COL (CC BY-SA): unosat.org/static/unosat_filesystem/2488/LS20170403COL_SHP.zip, tres capas:
  RST2_20170404_Mocoa_Flood  zona con agua o lodo el 4 de abril (Resourcesat-2, 5 m)
  GE_20170410_Mocoa_Flood    lo mismo el 10 de abril (GeoEye-1)
  PL_20170410_Mocoa_Damage_Sites  1.082 edificios: 736 destruidos y 346 con daño severo (Pléiades y GeoEye-1)
En abril de 2017 GOES-16 estaba en pruebas (89,5° O). Existen los topes de nube, pero no hay lluvia RRQPE, altura de nubes ni rayos GLM.

crecida.png (5 m, EPSG:3857): R,G = décima de minuto en que llega el flujo (0 = no llega), B = 255 en el cauce del río Mocoa. Alfa 255.
  · La EXTENSIÓN es la zona del 10 de abril más las partes de la del 4 de abril que la tocan.
  · La HORA es una estimación: el flujo entra por los extremos de aguas arriba de la zona, baja por dentro a VEL_ALTA m/s hasta el barrio
    San Miguel y a VEL_BAJA de ahí en adelante, y llega a San Miguel a las 11:30 p. m., la hora del Decreto 601 de 2017. El Sangoyaco
    se ajusta para llegar a San Miguel, y el Mulato al río Mocoa, al mismo tiempo que la Taruca (no hay hora para cada uno). VEL_ALTA es el centro del rango publicado (8-12 m/s, García-Delgado y otros, 2019) y VEL_BAJA
    sale de los relatos de testigos (unos 5 m/s, Prada-Sarmiento y otros, ISL 2020).
Relieve: Copernicus DEM GLO-30 (--dem=carpeta con los Copernicus_DSM_COG_10_*.tif).
Necesita numpy, scipy, h5py, pyproj, pillow, rasterio, pyshp.
"""
import concurrent.futures as cf, datetime as dt, glob, io, json, os, re, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacion", "mocoa-2017")
T0 = dt.datetime(2017, 3, 31, 17)          # UTC = 12:00 hora Colombia
FIN = 1080
SAN_MIGUEL, T_SM = (1.15648, -76.65894), 690          # 23:30; sitio del rótulo del barrio en el mapa de UNOSAT del 4 de abril
VEL_ALTA, VEL_BAJA = 10.0, 5.0
VER = (-78.5, -74.8, -0.6, 2.9)            # W, E, S, N: caja que se ve
MOCOA = (1.17, -76.67)
K = 20037508.342789244 / 180
my = lambda la: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) * K
lat = lambda y: np.degrees(2 * np.arctan(np.exp(np.radians(y / K))) - np.pi / 2)

def bajar(url, n=4):
    for i in range(n):
        try: return urllib.request.urlopen(url, timeout=90).read()
        except Exception:
            if i == n - 1: raise
def guardar(n, o):
    os.makedirs(OUT, exist_ok=True); json.dump(o, open(os.path.join(OUT, n), "w"), ensure_ascii=False, separators=(",", ":"))

# ---------- IDEAM ----------
def ideam():
    r = {}
    for c, n in (("0044015060", "Acueducto Mocoa"), ("0044015070", "El Pepino")):
        q = {"$select": "fechaobservacion,valorobservado,latitud,longitud", "$order": "fechaobservacion", "$limit": "5000",
             "$where": f"codigoestacion='{c}' AND fechaobservacion between '2017-03-28T00:00:00' and '2017-04-02T00:00:00'"}
        f = json.loads(bajar("https://www.datos.gov.co/resource/s54a-sgyg.json?" + urllib.parse.urlencode(q))); t0 = T0 - dt.timedelta(hours=5)
        s = [[round((dt.datetime.fromisoformat(x["fechaobservacion"][:19]) - t0).total_seconds() / 60), round(float(x["valorobservado"]), 2)] for x in f]
        r[c.lstrip("0")] = {"n": n, "lat": float(f[0]["latitud"]), "lon": float(f[0]["longitud"]), "lecturas": len(s), "s": [p for p in s if p[1] > 0]}
        print(n, len(s), "lecturas;", round(sum(v for t, v in s if 0 < t <= FIN), 1), "mm en el periodo;", round(sum(v for t, v in s if 600 < t <= 780), 1), "mm de 10 p. m. a 1 a. m.")
    guardar("ideam.json", {"fuente": "IDEAM vía datos.gov.co (s54a-sgyg)", "est": r})

# ---------- GOES ----------
def goes():
    import h5py, simulacro_goes as sg
    sg.W, sg.E, sg.S, sg.N = VER; B = "https://noaa-goes16.s3.amazonaws.com"; os.makedirs(os.path.join(OUT, "goes"), exist_ok=True); malla = []
    hs = [T0 + dt.timedelta(hours=h) for h in range(FIN // 60 + 1)]
    ks = [k for h in hs for k in re.findall(r"<Key>([^<]+)</Key>", bajar(f"{B}/?list-type=2&prefix=ABI-L2-CMIPF/{h:%Y}/{h.timetuple().tm_yday:03d}/{h:%H}/OR_ABI-L2-CMIPF-M3C13").decode())]
    def uno(k):
        s = re.search(r"_s(\d{11})", k)[1]; t = dt.datetime.strptime(s, "%Y%j%H%M"); m = round((t - T0).total_seconds() / 60)
        if m > FIN: return None
        with h5py.File(io.BytesIO(bajar(f"{B}/{k}")), "r") as f:
            if not malla: malla.append(sg.malla(f)); print("satélite en", f["goes_imager_projection"].attrs["longitude_of_projection_origin"], flush=True)
            ix, iy, LO, LA = malla[0]; c = f["CMI"]; x0, y0 = ix.min(), iy.min(); raw = c[y0:iy.max() + 1, x0:ix.max() + 1].view(np.uint16).astype(float); raw[raw == 65535] = np.nan
            v = (raw * c.attrs["scale_factor"][0] + c.attrs["add_offset"][0])[iy - y0, ix - x0]
        n = f"{t:%Y%m%dT%H%M}"; Image.fromarray(sg.colorear(v), "RGBA").quantize(colors=96, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, "goes", n + ".png"), optimize=True)
        q = np.hypot(LO - MOCOA[1], LA - MOCOA[0]) < .1; return {"m": m, "t": n, "c": round(float(np.nanmin(v[q])) - 273.15, 1)}
    F = [uno(ks[0])]
    with cf.ThreadPoolExecutor(8) as ex: F += [r for r in ex.map(uno, ks[1:]) if r]
    guardar("goes.json", {"fuente": "NOAA GOES-16 ABI L2 CMIP banda 13 (10,3 µm), AWS noaa-goes16. Datos preliminares, no operacionales", "bounds": [VER[0], VER[2], VER[1], VER[3]], "f": F})
    print(len(F), "imágenes; tope más frío cerca de Mocoa", min(F, key=lambda r: r["c"]))

# ---------- CMORPH ----------
ESCALA = [(.5, (170, 215, 255, 110)), (2, (95, 170, 245, 150)), (5, (45, 110, 225, 175)), (10, (60, 190, 110, 190)), (20, (250, 215, 60, 205)), (30, (240, 120, 40, 215)), (45, (205, 30, 60, 225))]   # mm/h
def cmorph():
    import h5py
    B = "https://noaa-cdr-precip-cmorph-pds.s3.amazonaws.com/data/30min/8km"; os.makedirs(os.path.join(OUT, "lluvia"), exist_ok=True)
    def hora(h):
        t = T0 + dt.timedelta(hours=h); r = []
        with h5py.File(io.BytesIO(bajar(f"{B}/{t:%Y/%m/%d}/CMORPH_V1.0_ADJ_8km-30min_{t:%Y%m%d%H}.nc")), "r") as f:
            la, lo = f["lat"][:], f["lon"][:] - 360; j = np.nonzero((la > VER[2]) & (la < VER[3]))[0]; i = np.nonzero((lo > VER[0]) & (lo < VER[1]))[0]
            d = f["cmorph"]; a = d[:, j[0]:j[-1] + 1, i[0]:i[-1] + 1].astype(float); a[a < 0] = np.nan; a *= d.attrs["scale_factor"][0]
            for q in range(2):
                m = round((dt.datetime(1970, 1, 1) + dt.timedelta(seconds=int(f["time"][q])) - T0).total_seconds() / 60); r.append((m, a[q], la[j], lo[i]))
        return r
    with cf.ThreadPoolExecutor(8) as ex: T = [x for l in ex.map(hora, range(FIN // 60)) for x in l]
    la, lo = T[0][2], T[0][3]; da, do = la[1] - la[0], lo[1] - lo[0]; F = []
    jm, im = np.argmin(abs(la - MOCOA[0])), np.argmin(abs(lo - MOCOA[1]))
    for m, a, *_ in T:
        z = np.nan_to_num(a)[::-1]; p = np.zeros((*z.shape, 4), "u1")
        for v, c in ESCALA: p[z >= v] = c
        Image.fromarray(p, "RGBA").save(os.path.join(OUT, "lluvia", f"{m:04d}.png"), optimize=True); F.append({"m": m, "r": round(float(a[jm, im]), 2)})   # m: inicio de la media hora
    acum = np.nansum([a for _, a, *_ in T], 0) / 2
    guardar("cmorph.json", {"fuente": "NOAA CMORPH CDR V1.0, 30 min, 8 km", "bounds": [round(float(v), 4) for v in (lo[0] - do / 2, la[0] - da / 2, lo[-1] + do / 2, la[-1] + da / 2)], "escala": [[v, list(c)] for v, c in ESCALA],
        "celda": [round(float(la[jm]), 3), round(float(lo[im]), 3)], "f": F, "max_caja_mm": round(float(np.nanmax(acum)), 1), "max_25km_mm": round(float(np.nanmax(acum[jm - 3:jm + 4, im - 3:im + 4])), 1)})
    print(len(F), "mapas; en la celda de Mocoa", round(sum(f["r"] for f in F) / 2, 1), "mm; máx. 25 km", np.nanmax(acum[jm - 3:jm + 4, im - 3:im + 4]).round(1)); print([(f["m"], f["r"]) for f in F if f["r"] > 0])

# ---------- Sentinel-2 ----------
CAJA = (-76.73, 1.105, -76.60, 1.225)
def s2():
    import rasterio
    from rasterio.transform import from_bounds
    from rasterio.vrt import WarpedVRT
    from scipy import ndimage as nd
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60")
    if os.path.exists(os.path.expanduser("~/.ccr/ca-bundle.crt")): os.environ["CURL_CA_BUNDLE"] = os.path.expanduser("~/.ccr/ca-bundle.crt")
    A = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/18/N/UG/"
    b = (CAJA[0] * K, my(CAJA[1]), CAJA[2] * K, my(CAJA[3])); w, h = round((b[2] - b[0]) / 10), round((b[3] - b[1]) / 10); tr = from_bounds(*b, w, h)
    def leer(f):
        d8 = f.split("_")[0]
        def g(n):
            with rasterio.open(f"{A}{d8[:4]}/{int(d8[4:6])}/S2A_18NUG_{f}_L2A/{n}") as d, WarpedVRT(d, crs="EPSG:3857", transform=tr, width=w, height=h, resampling=rasterio.enums.Resampling.nearest if n[0] == "S" else rasterio.enums.Resampling.bilinear) as v: return v.read()
        rgb, scl = g("TCI.tif"), g("SCL.tif")[0]; nube = np.isin(scl, [0, 1, 3, 8, 9, 10])
        nube = nd.binary_opening(nube, iterations=2) | (rgb.min(0) > 215); return d8, rgb, ~nd.binary_dilation(nube, iterations=5)
    meta = {}
    for n, fs in (("antes", ["20170104_0", "20170213_0", "20170203_0"]), ("despues", ["20170802_1", "20170901_0", "20171031_0"])):
        im = np.zeros((3, h, w), "u1"); ok = np.zeros((h, w), bool); us = []
        with cf.ThreadPoolExecutor(3) as ex: L = list(ex.map(leer, fs))
        for f, t, c in L:
            q = c & ~ok
            if q.mean() > .002: im[:, q] = t[:, q]; ok |= q; us.append(f)
        im[:, ~ok] = L[0][1][:, ~ok]
        Image.fromarray(im.transpose(1, 2, 0)).save(os.path.join(OUT, n + ".webp"), quality=82, method=6); meta[n] = us; print(n, us, "despejado", round(100 * ok.mean(), 1))
    guardar("s2.json", {**meta, "o": CAJA})

# ---------- relieve ----------
def altura(dem, X, Y):
    """Copernicus GLO-30, bilineal, en puntos Web Mercator."""
    import rasterio
    from scipy.ndimage import map_coordinates
    lo, la = X / K, lat(Y); o = np.full(lo.shape, np.nan)
    for f in glob.glob(os.path.join(dem, "Copernicus_DSM_COG_10_*.tif")):
        with rasterio.open(f) as d:
            b = d.bounds; q = (lo >= b.left) & (lo < b.right) & (la >= b.bottom) & (la < b.top)
            if not q.any(): continue
            c, r = ~d.transform * (lo[q], la[q]); w = rasterio.windows.Window(max(int(c.min()) - 2, 0), max(int(r.min()) - 2, 0), int(np.ptp(c)) + 6, int(np.ptp(r)) + 6)
            o[q] = map_coordinates(d.read(1, window=w).astype("f4"), [r - w.row_off - .5, c - w.col_off - .5], order=1, mode="nearest")
    return o

# ---------- crecida ----------
RES, ESC = 5, np.cos(np.radians(1.16))
def leer_unosat(d, n):
    import shapefile
    return shapefile.Reader(glob.glob(os.path.join(d, "**", n + ".shp"), recursive=True)[0], encodingErrors="replace")
def crecida(uno, dem):
    from PIL import ImageDraw
    from scipy import ndimage as nd
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    S = {"10 abr": leer_unosat(uno, "GE_20170410_Mocoa_Flood"), "4 abr": leer_unosat(uno, "RST2_20170404_Mocoa_Flood")}
    bb = [f(s.bbox[i] for s in S.values()) for i, f in enumerate((min, min, max, max))]
    x0 = np.floor(bb[0] * K / 20) * 20 - 40; y1 = np.ceil(my(bb[3]) / 20) * 20 + 40; w = int(np.ceil((bb[2] * K + 40 - x0) / 20) * 4); h = int(np.ceil((y1 - my(bb[1]) + 40) / 20) * 4)
    def anillos(s):
        for g in s.shapes():
            pa = list(g.parts) + [len(g.points)]
            for a, b in zip(pa, pa[1:]):
                p = np.array(g.points[a:b]); yield ((p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]).sum()) / 2, p
    F = 4; M = {}
    for n, s in S.items():
        im = Image.new("L", (w * F, h * F)); D = ImageDraw.Draw(im)
        for a, p in sorted(anillos(s), key=lambda q: -abs(q[0])): D.polygon([((x * K - x0) / RES * F, (y1 - y) / RES * F) for x, y in zip(p[:, 0], my(p[:, 1]))], fill=255 if a < 0 else 0)
        M[n] = np.asarray(im).reshape(h, F, w, F).mean((1, 3)) > 127
        print(n, "raster ha", round(M[n].sum() * 25 * ESC ** 2 / 1e4, 1), "UNOSAT ha", round(sum(r["Area_ha"] if isinstance(r["Area_ha"], float) else float(r["Area_ha"]) for r in s.records()), 1))
    A, B = M["10 abr"], M["4 abr"]; L, n = nd.label(B, np.ones((3, 3))); toca = np.unique(L[nd.binary_dilation(A, np.ones((3, 3))) & B]); Z = A | np.isin(L, toca[toca > 0])
    L, n = nd.label(Z, np.ones((3, 3))); G = L == np.argmax(np.bincount(L.ravel())[1:]) + 1; print("piezas", n, "fuera de la principal ha", round((Z & ~G).sum() * 25 / 1e4, 2))
    px = lambda la, lo: (int((lo * K - x0) / RES), int((y1 - my(la)) / RES))
    ys, xs = np.nonzero(G); idx = -np.ones(G.shape, int); idx[ys, xs] = np.arange(len(ys)); ed = nd.distance_transform_edt(Z)
    def cerca(la, lo): X, Y = px(la, lo); return int(np.argmin((xs - X) ** 2 + (ys - Y) ** 2))
    I, J, V = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = idx[ys, xs]; yy, xx = ys + dy, xs + dx; ok = (yy < h) & (xx >= 0) & (xx < w); a = a[ok]; b = idx[yy[ok], xx[ok]]; q = b >= 0; a, b = a[q], b[q]
        I.append(a); J.append(b); V.append(np.hypot(dy, dx) * RES * ESC * (1 + 1.2 / np.minimum(ed[ys[a], xs[a]], ed[ys[b], xs[b]])))
    I, J, V = map(np.concatenate, (I, J, V)); g = coo_matrix((V, (I, J)), shape=(len(ys),) * 2).tocsr()
    # río Mocoa: el corredor entre el extremo norte y el sur de la zona
    rn, rs = cerca(1.18684, -76.64646), cerca(1.1272, -76.63065); dn, ds = dijkstra(g, directed=False, indices=[rn, rs]); rio = dn + ds < dn[rs] + 200
    # el flujo no sube por el río: ahí solo cuenta de las bocas hacia abajo
    ini = [cerca(1.18123, -76.67233), cerca(1.1614, -76.67233), cerca(1.14207, -76.67233)]; ks = cerca(*SAN_MIGUEL)
    d1 = dijkstra(g, directed=False, indices=ini); bocas = [dn[rio][np.argmin(q[rio])] for q in d1]
    # el Sangoyaco llega a San Miguel, y el Mulato al río Mocoa, a la vez que el flujo de la Taruca
    d1[1] += d1[0][ks] - d1[1][ks]; d1[2] += d1[0][rio].min() - d1[2][rio].min(); d = d1.min(0); arriba = rio & (dn < min(bocas) - 60)
    # lo que solo se alcanza remontando el río (orillas de aguas arriba) también es río
    v = ~(arriba[I] | arriba[J]); solo = coo_matrix((V[v], (I[v], J[v])), shape=g.shape).tocsr(); arriba |= ~np.isfinite(dijkstra(solo, directed=False, indices=ini).min(0)); rio |= arriba
    dk = d1[0][ks]; seg = np.where(d <= dk, d / VEL_ALTA, dk / VEL_ALTA + (d - dk) / VEL_BAJA) / 60; arr = T_SM - dk / VEL_ALTA / 60 + seg
    H = np.zeros(G.shape); H[ys, xs] = np.where(arriba, 0, arr); R_ = np.zeros(G.shape, bool); R_[ys, xs] = rio
    near = nd.distance_transform_edt(~G, return_distances=False, return_indices=True); sue = Z & ~G; H[sue] = H[near[0][sue], near[1][sue]]
    T = np.round(H * 10).astype(int); os.makedirs(OUT, exist_ok=True)
    Image.fromarray(np.dstack([T >> 8, T & 255, R_ * 255]).astype("u1")).save(os.path.join(OUT, "crecida.png"), optimize=True)
    paso = 4; mw, mh = w // paso + 1, h // paso + 1; X, Y = np.meshgrid(x0 + np.arange(mw) * paso * RES, y1 - np.arange(mh) * paso * RES); z = altura(dem, X, Y); assert np.isfinite(z).all()
    zi = np.clip(np.round(z * 8), 0, 65535).astype(int); Image.fromarray(np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")).save(os.path.join(OUT, "relieve.png"), optimize=True)
    # recorrido de la cámara: el camino de la Taruca hasta el río Mocoa, suavizado
    fin = np.nonzero(rio)[0][np.argmin(d1[0][rio])]; _, pr = dijkstra(g, directed=False, indices=ini[0], return_predecessors=True); c = [fin]
    while pr[c[-1]] >= 0: c.append(pr[c[-1]])
    c = c[::-1]; q = np.array([[arr[i], ys[i], xs[i]] for i in c]); q = np.maximum.accumulate(q[:, 0]), nd.gaussian_filter1d(q[:, 1], 40, mode="nearest"), nd.gaussian_filter1d(q[:, 2], 40, mode="nearest")
    cam = [[round(float(t), 2), round(float(lat(y1 - (np.interp(t, q[0], q[1]) + .5) * RES)), 5), round(float((x0 + (np.interp(t, q[0], q[2]) + .5) * RES) / K), 5)] for t in np.arange(q[0][0], q[0][-1], .25)]
    ha = lambda m: round(float(m.sum() * 25 * ESC ** 2 / 1e4), 1)
    guardar("crecida.json", {"w": w, "h": h, "res": RES, "esq": [float(x0), float(y1)], "malla": [mw, mh, paso * RES], "ha": ha(Z), "ha_flujo": ha((H > 0) & ~R_), "ha_rio": ha(R_), "ha_abr10": 255.2, "ha_abr4": round(sum(float(r["Area_ha"]) for r in S["4 abr"].records()), 1),
        "largo_m": round(float(dk)), "ini": round(float(H[H > 0].min()), 1), "fin": round(float(H.max()), 1), "t_rio": round(float(arr[fin]), 1), "vel": [VEL_ALTA, VEL_BAJA], "cam": cam})
    zona = lambda s: {"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": [[[[round(float(a), 5), round(float(b), 5)] for a, b in simp(p)]] for a_, p in anillos(s) if a_ < 0 and abs(a_) > 3e-8]}}
    def simp(p):
        from shapely.geometry import Polygon
        return Polygon(p).simplify(.00002).exterior.coords
    guardar("zonas.json", {"abr4": zona(S["4 abr"]), "abr10": zona(S["10 abr"])})
    print({k: v for k, v in json.load(open(os.path.join(OUT, "crecida.json"))).items() if k != "cam"}, "cam", len(cam), "bocas", bocas)

def danos(uno):
    C = json.load(open(os.path.join(OUT, "crecida.json"))); A = np.asarray(Image.open(os.path.join(OUT, "crecida.png")).convert("RGB")).astype(int); H = (A[..., 0] * 256 + A[..., 1]) / 10; Z = (H > 0) | (A[..., 2] > 0)
    s = leer_unosat(uno, "PL_20170410_Mocoa_Damage_Sites"); P = []; r = 8       # 40 m
    for g, q in zip(s.shapes(), s.records()):
        lo, la = g.points[0]; X, Y = int((lo * K - C["esq"][0]) / RES), int((C["esq"][1] - my(la)) / RES); d, t = None, None
        if 0 <= X < C["w"] and 0 <= Y < C["h"]:
            v = H[max(0, Y - r):Y + r + 1, max(0, X - r):X + r + 1]; j, i = np.nonzero(v > 0)
            if len(j): e = np.hypot(j - min(Y, r), i - min(X, r)); k = e.argmin(); d = float(e[k] * RES * ESC); t = float(v[j[k], i[k]]) if d <= 40 else None
        P.append([round(float(lo), 6), round(float(la), 6), 1 if q["Main_Damag"] == "Destroyed" else 0, None if t is None else round(t, 1), int(d is not None and d < 4)])
    n = [sum(p[2] for p in P), sum(1 - p[2] for p in P)]; assert n == [736, 346], n
    guardar("danos.json", {"fuente": "UNITAR-UNOSAT, LS20170403COL, 12 abr 2017 (CC BY-SA)", "campos": ["lon", "lat", "destruido", "minuto", "dentro"], "destruidos": n[0], "severos": n[1], "dentro": sum(p[4] for p in P), "cerca": sum(p[3] is not None for p in P), "p": P})
    print(n, "dentro de la zona", sum(p[4] for p in P), "a 40 m o menos", sum(p[3] is not None for p in P))

if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")] or ["ideam", "goes", "cmorph", "s2", "crecida", "danos"]
    arg = lambda k, d: next((x[len(k) + 3:] for x in sys.argv if x.startswith(f"--{k}=")), d)
    for p in a:
        if p == "crecida": crecida(arg("unosat", "unosat"), arg("dem", "dem"))
        elif p == "danos": danos(arg("unosat", "unosat"))
        else: globals()[p]()
