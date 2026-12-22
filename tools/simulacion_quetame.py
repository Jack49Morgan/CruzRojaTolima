#!/usr/bin/env python3
"""🌊 Simulación Quetame, 17 jul 2023 (simulacion-quetame.html): baja los datos oficiales y arma data/simulacion/quetame-2023/.

Tiempo: minutos desde t0 = 2023-07-17T12:00 hora Colombia, hasta FIN = 1080 (18 jul 06:00).
Pasos (uno o varios como argumentos; sin argumentos, todos):
  ideam     lluvia 10 min y nivel por hora (datos.gov.co) → ideam.json
  goes      GOES-16: topes de nube (CMIP C13) cada 10 min → goes/*.png, y tasa de lluvia RRQPE sobre la cuenca → goes.json
  rayos     destellos GLM → rayos.json
  s2        Sentinel-2 sin nubes antes / después → antes.webp, despues.webp, s2.json
  crecida   polígono «Flood extent» (shapefile aportado por Jack; argumento --shp=ruta) → crecida.png, relieve.png, crecida.json

crecida.png (5 m, EPSG:3857): R,G = décima de minuto en que llega el flujo de la quebrada (0 = no llega por la quebrada),
B = río Negro, 1 (centro del cauce) … 255 (borde del polígono), 0 = no es río. Alfa 255.
  · La EXTENSIÓN es la del polígono, sin cambios (solo se rasteriza a 5 m).
  · La HORA es una estimación: el flujo entra por el extremo alto del polígono y baja por dentro a VEL m/s, ajustado para que
    llegue al punto de la UNGRD (peaje Naranjal) a las 11:15 p. m., la hora que dieron los bomberos.
  · El río se ensancha con el nivel que midió el IDEAM en Guayabetal (la página lo hace con B); el borde se alcanza en el máximo.
Necesita numpy, scipy, h5py, pyproj, pillow, rasterio, pyshp.
"""
import concurrent.futures as cf, datetime as dt, io, json, os, re, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacion", "quetame-2023")
T0 = dt.datetime(2023, 7, 17, 17)          # UTC = 12:00 hora Colombia
FIN = 1080
PEAJE = (4.27908, -73.83428)               # punto de la emergencia en el registro de la UNGRD: 4°16'44.7"N 73°50'03.4"W
T_PEAJE = 675                              # 23:15
VEL = 5.0                                  # m/s, supuesto (los flujos de detritos bajan entre unos 3 y 10 m/s)
CUENCA = (-73.86, -73.76, 4.27, 4.37)      # quebrada Naranjal y sus cabeceras
B16 = "https://noaa-goes16.s3.amazonaws.com"

def bajar(url, n=4):
    for i in range(n):
        try: return urllib.request.urlopen(url, timeout=90).read()
        except Exception:
            if i == n - 1: raise
def guardar(n, o):
    os.makedirs(OUT, exist_ok=True); json.dump(o, open(os.path.join(OUT, n), "w"), ensure_ascii=False, separators=(",", ":"))

# ---------- IDEAM ----------
EST = {"0035020300": ("Gutiérrez", "lluvia"), "0035027001": ("Cáqueza", "lluvia"), "0035060210": ("Claraval (Junín)", "lluvia"),
       "3502500135": ("Guayabetal, Pollo Olímpico", "lluvia"), "3502700147": ("Río Negro en Guayabetal", "nivel")}
def ideam():
    r = {}
    def una(kv):
        c, (n, v) = kv
        q = {"$select": "fechaobservacion,valorobservado,latitud,longitud", "$order": "fechaobservacion", "$limit": "5000",
             "$where": f"codigoestacion='{c}' AND fechaobservacion between '2023-07-14T00:00:00' and '2023-07-19T00:00:00'"}
        f = json.loads(bajar(f"https://www.datos.gov.co/resource/{'s54a-sgyg' if v == 'lluvia' else 'bdmn-sqnh'}.json?" + urllib.parse.urlencode(q)))
        t0 = T0 - dt.timedelta(hours=5)
        s = [[round((dt.datetime.fromisoformat(x["fechaobservacion"][:19]) - t0).total_seconds() / 60), round(float(x["valorobservado"]), 2)] for x in f]
        o = {"n": n, "v": v, "lat": float(f[0]["latitud"]), "lon": float(f[0]["longitud"]), "lecturas": len(s), "s": [p for p in s if v == "nivel" or p[1] > 0]}
        return c.lstrip("0"), o
    with cf.ThreadPoolExecutor(3) as ex: r = dict(ex.map(una, EST.items()))
    guardar("ideam.json", {"fuente": "IDEAM vía datos.gov.co (s54a-sgyg, bdmn-sqnh)", "est": r})
    for c, e in r.items(): print(c, e["n"], e["lecturas"], len(e["s"]), sum(p[1] for p in e["s"] if 0 <= p[0] <= FIN) if e["v"] == "lluvia" else "")

# ---------- GOES ----------
def goes():
    import h5py, simulacro_goes as sg
    sg.W, sg.E, sg.S, sg.N = -75.6, -72.0, 2.6, 6.0
    os.makedirs(os.path.join(OUT, "goes"), exist_ok=True)
    mallas = {}
    def uno(t):
        base = f"{t:%Y}/{t.timetuple().tm_yday:03d}/{t:%H}/"; r = {"m": round((t - T0).total_seconds() / 60)}
        for prod, var in (("ABI-L2-CMIPF", "CMI"), ("ABI-L2-RRQPEF", "RRQPE")):
            pre = f"{prod}/{base}OR_{prod}-M6" + ("C13" if var == "CMI" else "")
            ks = [k for k in re.findall(r"<Key>([^<]+)</Key>", bajar(f"{B16}/?list-type=2&prefix={pre}").decode()) if f"_s{t:%Y}{t.timetuple().tm_yday:03d}{t:%H%M}" in k]
            if not ks: continue
            with h5py.File(io.BytesIO(bajar(f"{B16}/{ks[0]}")), "r") as f:
                if var not in mallas: mallas[var] = sg.malla(f)
                ix, iy, LO, LA = mallas[var]; c = f[var]; x0, y0 = ix.min(), iy.min()
                raw = c[y0:iy.max() + 1, x0:ix.max() + 1].view(np.uint16).astype(float); raw[raw == 65535] = np.nan
                v = (raw * c.attrs["scale_factor"][0] + c.attrs["add_offset"][0])[iy - y0, ix - x0]
            q = (LO >= CUENCA[0]) & (LO <= CUENCA[1]) & (LA >= CUENCA[2]) & (LA <= CUENCA[3])
            if var == "CMI":
                n = f"{t:%Y%m%dT%H%M}"; Image.fromarray(sg.colorear(v), "RGBA").quantize(colors=96, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, "goes", n + ".png"), optimize=True)
                r.update(t=n, c=round(float(np.nanmin(v[q])) - 273.15, 1))
            else: r["r"] = round(float(np.nanmean(np.nan_to_num(v[q]))), 1)
        return r
    ts = [T0 + dt.timedelta(minutes=m) for m in range(0, FIN + 1, 10)]
    uno(ts[0])
    with cf.ThreadPoolExecutor(10) as ex: F = [r for r in ex.map(uno, ts) if "t" in r]
    guardar("goes.json", {"fuente": "NOAA GOES-16 ABI L2 (CMIP banda 13 y RRQPE), AWS noaa-goes16", "bounds": [sg.W, sg.S, sg.E, sg.N], "f": F})
    print(len(F), "imágenes; lluvia estimada acumulada", round(sum(r.get("r", 0) for r in F) / 6, 1), "mm; máx", max(r.get("r", 0) for r in F), "mm/h")

def rayos():
    import simulacro_rayos as sr
    sr.W, sr.E, sr.S, sr.N = -75.0, -72.6, 3.2, 5.4; sr.T0 = T0
    hs = [T0 + dt.timedelta(hours=h) for h in range(FIN // 60)]
    with cf.ThreadPoolExecutor(8) as ex: ks = [k for l in ex.map(sr.claves, hs) for k in l]
    with cf.ThreadPoolExecutor(32) as ex: fl = sorted(p for l in ex.map(sr.leer, ks) for p in l)
    guardar("rayos.json", {"fuente": "NOAA GOES-16 GLM L2 LCFA, AWS noaa-goes16", "f": fl}); print(len(ks), "archivos,", len(fl), "destellos")

# ---------- Sentinel-2 ----------
CAJA = (-73.905, 4.225, -73.765, 4.365)
def s2():
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.transform import from_bounds
    from scipy import ndimage as nd
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60")
    if os.path.exists(os.path.expanduser("~/.ccr/ca-bundle.crt")): os.environ["CURL_CA_BUNDLE"] = os.path.expanduser("~/.ccr/ca-bundle.crt")
    A = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
    k = 20037508.342789244 / 180; my = lambda la: np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) * k
    b = (CAJA[0] * k, my(CAJA[1]), CAJA[2] * k, my(CAJA[3])); w, h = round((b[2] - b[0]) / 10), round((b[3] - b[1]) / 10); tr = from_bounds(*b, w, h)
    def leer(f):
        x = bajar(f"{A}?list-type=2&delimiter=/&prefix=sentinel-s2-l2a-cogs/18/N/XK/{f[:4]}/{int(f[4:6])}/").decode()
        p = [q for q in re.findall(r"<Prefix>([^<]+/)</Prefix>", x) if f in q and q.endswith("L2A/")][0]
        def g(n):
            with rasterio.open("/vsicurl/" + A + p + n) as d, WarpedVRT(d, crs="EPSG:3857", transform=tr, width=w, height=h, resampling=rasterio.enums.Resampling.nearest if n[0] == "S" else rasterio.enums.Resampling.bilinear) as v: return v.read()
        scl = g("SCL.tif")[0]; return f, g("TCI.tif"), ~nd.binary_dilation(np.isin(scl, [0, 1, 3, 8, 9, 10]), iterations=6)
    meta = {}
    for n, fs in (("antes", ["20230202", "20230128", "20230324", "20230319", "20230217"]), ("despues", ["20230826", "20231005", "20231119", "20240207", "20240123", "20240108"])):
        im = np.zeros((3, h, w), "u1"); ok = np.zeros((h, w), bool); us = []
        with cf.ThreadPoolExecutor(6) as ex: L = list(ex.map(leer, fs))
        for f, t, c in L:
            q = c & ~ok
            if q.mean() > .002: im[:, q] = t[:, q]; ok |= q; us.append(f)
        im[:, ~ok] = L[0][1][:, ~ok]
        Image.fromarray(im.transpose(1, 2, 0)).save(os.path.join(OUT, n + ".webp"), quality=80, method=6); meta[n] = us; print(n, us, "despejado", round(100 * ok.mean(), 1))
    guardar("s2.json", {**meta, "o": CAJA})

# ---------- crecida ----------
def crecida(shp):
    import shapefile
    from PIL import ImageDraw
    from scipy import ndimage as nd
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    from simulacion_incendio import relieve
    RES = 5; s = shapefile.Reader(shp).shape(0); P = np.array(s.points); pa = list(s.parts) + [len(P)]
    x0 = np.floor(s.bbox[0] / 20) * 20 - 40; y1 = np.ceil(s.bbox[3] / 20) * 20 + 40
    w = int(np.ceil((s.bbox[2] + 40 - x0) / 20) * 4); h = int(np.ceil((y1 - s.bbox[1] + 40) / 20) * 4)
    # rasterise at 1.25 m and keep the 5 m pixels more than half covered
    K = 4; im = Image.new("L", (w * K, h * K)); D = ImageDraw.Draw(im); area = 0
    an = []
    for a, b in zip(pa, pa[1:]):
        r = P[a:b]; A = ((r[:-1, 0] * r[1:, 1] - r[1:, 0] * r[:-1, 1]).sum()) / 2; an.append((A, r)); area -= A
    for A, r in sorted(an, key=lambda q: -abs(q[0])):   # outer ring is clockwise (negative area); holes after it
        D.polygon([((x - x0) / RES * K, (y1 - y) / RES * K) for x, y in r[::4]], fill=255 if A < 0 else 0)
    M = np.asarray(im).reshape(h, K, w, K).mean((1, 3)) > 127
    esc = np.cos(np.radians(4.29))             # Mercator → real metres
    ha = area * esc ** 2 / 1e4
    k = 20037508.342789244 / 180
    px = lambda la, lo: (int((lo * k - x0) / RES), int((y1 - np.degrees(np.log(np.tan(np.pi / 4 + np.radians(la) / 2))) * k) / RES))
    # keep the largest connected piece for the routing; small loose pieces take the time of the nearest routed pixel
    L, n = nd.label(M, np.ones((3, 3))); G = L == np.argmax(np.bincount(L.ravel())[1:]) + 1
    ed = nd.distance_transform_edt(M)
    ys, xs = np.nonzero(G); idx = -np.ones(M.shape, int); idx[ys, xs] = np.arange(len(ys))
    I, J, V = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = idx[ys, xs]; yy, xx = ys + dy, xs + dx; ok = (yy < h) & (xx >= 0) & (xx < w); a = a[ok]; b = idx[yy[ok], xx[ok]]; q = b >= 0; a, b = a[q], b[q]
        borde = np.minimum(ed[ys[a], xs[a]], ed[ys[b], xs[b]])
        I += [a]; J += [b]; V += [np.hypot(dy, dx) * RES * esc * (1 + 1.2 / borde)]    # slower along the banks: the front is a tongue
    g = coo_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(J))), shape=(len(ys),) * 2).tocsr()
    ini = np.argmax(xs * 1.0 - ys * 0.2)       # upper (NE) end of the polygon = the quebrada
    d = dijkstra(g, directed=False, indices=ini)
    X, Y = px(*PEAJE); kp = np.argmin((xs - X) ** 2 + (ys - Y) ** 2)
    # río Negro: everything reached from the NW end before (or at) the mouth, plus downstream of it
    nw = np.argmin(xs + ys); dr = dijkstra(g, directed=False, indices=nw); so = np.argmax(ys)
    ds = dijkstra(g, directed=False, indices=so)
    rio = (dr + ds) < (dr[so] + RIO_HOLGURA)
    boca_dr = dr[rio][np.argmin(d[rio])]
    rio |= (dr < boca_dr - 60) & (d > d[rio].min())      # small side channels of the river upstream of the mouth
    boca = d[rio].min()
    arr = T_PEAJE + (d - d[kp]) / VEL / 60
    H = np.zeros(M.shape); H[ys, xs] = arr; R_ = np.zeros(M.shape, bool); R_[ys, xs] = rio
    # the NW reach of the river (upstream of the mouth) never gets the flow of the quebrada
    arriba = rio & (dr < boca_dr - 60); H[ys[arriba], xs[arriba]] = 0
    near = nd.distance_transform_edt(~G, return_distances=False, return_indices=True); sue = M & ~G
    H[sue] = H[near[0][sue], near[1][sue]]; R_[sue] = R_[near[0][sue], near[1][sue]]
    H = np.where(M, np.maximum(H, 0), 0)
    loc = nd.maximum_filter(np.where(R_, ed, 0), size=25); q = np.where(R_, np.clip(1 - (ed - 1) / np.maximum(loc - 1, 1), 0, 1), 0)
    B = np.where(R_, 1 + np.round(q * 254), 0).astype("u1"); T = np.round(H * 10).astype(int)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(np.dstack([T >> 8, T & 255, B]).astype("u1")).save(os.path.join(OUT, "crecida.png"), optimize=True)
    paso = 4; mw, mh = w // paso + 1, h // paso + 1; z = relieve(x0, y1, mw, mh, paso * RES, 13)
    zi = np.clip(np.round(z * 8), 0, 65535).astype(int)
    Image.fromarray(np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")).save(os.path.join(OUT, "relieve.png"), optimize=True)
    # points along the middle of the flow for the camera: [min, lat, lon]
    cam = []
    qb = H[ys, xs] > 0
    for t in np.arange(H[H > 0].min(), H.max(), .5):
        c = qb & (np.abs(arr - t) < .4) & (ed[ys, xs] >= 2)
        if c.sum() > 3:
            X_, Y_ = x0 + (xs[c].mean() + .5) * RES, y1 - (ys[c].mean() + .5) * RES
            cam.append([round(float(t), 1), round(float(np.degrees(2 * np.arctan(np.exp(Y_ / k * np.pi / 180)) - np.pi / 2)), 5), round(float(X_ / k), 5)])
    o = {"w": w, "h": h, "res": RES, "esq": [float(x0), float(y1)], "malla": [mw, mh, paso * RES], "ha": round(float(ha), 1), "ha_raster": round(float(M.sum() * 25 * esc ** 2 / 1e4), 1),
         "ha_quebrada": round(float((M & ~R_).sum() * 25 * esc ** 2 / 1e4), 1), "largo_quebrada_m": round(float(d[kp])), "ini": round(float(H[H > 0].min()), 1), "fin": round(float(H.max()), 1), "vel": VEL, "cam": cam}
    guardar("crecida.json", o); print({a: b for a, b in o.items() if a != "cam"}, "piezas", n, "boca", round(boca), "peaje", X, Y)
RIO_HOLGURA = 150

if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")] or ["ideam", "goes", "rayos", "s2", "crecida"]
    shp = next((x[6:] for x in sys.argv if x.startswith("--shp=")), "Flood extent.shp")
    for p in a: crecida(shp) if p == "crecida" else globals()[p]()
