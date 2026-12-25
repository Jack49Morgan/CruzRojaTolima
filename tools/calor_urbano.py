"""🌇 Islas de calor de Ibagué: surface temperature measured by Landsat, and a model of what makes each block hotter or cooler.

    python3 tools/calor_urbano.py base       buildings, trees, relief, sun hours, sky view and Sentinel-2   -> $CALOR_TMP/base.npz
    python3 tools/calor_urbano.py landsat    Landsat 8/9 surface temperature, one picture per clear pass    -> $CALOR_TMP/landsat.npz
    python3 tools/calor_urbano.py goes       hour-by-hour surface temperature of GOES-19 (2 km), one year       -> $CALOR_TMP/goes.npz
    python3 tools/calor_urbano.py aire       air temperature at the IDEAM station Batallón Rooke, for one check  -> $CALOR_TMP/aire.json
    python3 tools/calor_urbano.py modelo     fits and checks the model, writes the page's data              -> data/calor-urbano/

needs: numpy scipy rasterio pyproj shapely scikit-learn pillow h5py
Surface temperature (roofs, streets, tree tops seen from space) is NOT air temperature: the two never mix in this file.
"""
import datetime as dt, io, json, math, os, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from affine import Affine
from pyproj import Transformer

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SAL = os.path.join(RAIZ, "data", "calor-urbano")
TMP = os.environ.get("CALOR_TMP", "/tmp/calor-urbano")
CRS = "EPSG:32618"
CAJA = (-75.30, 4.36, -75.08, 4.505)                      # w, s, e, n: the 13 comunas and the countryside around them
AUTM = Transformer.from_crs(4326, 32618, always_xy=True)
_x0, _y0 = AUTM.transform(CAJA[0], CAJA[1]); _x1, _y1 = AUTM.transform(CAJA[2], CAJA[3])
X0, Y1 = math.floor(_x0 / 120) * 120, math.ceil(_y1 / 120) * 120
ANCHO, ALTO = math.ceil((_x1 - X0) / 120) * 120, math.ceil((Y1 - _y0) / 120) * 120
PISO = 3.0                                                # metres per floor, as in the 3D views
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=4, GDAL_HTTP_RETRY_DELAY=2)


def malla(r):
    """grid of r metres over the study box -> (affine, (rows, cols))"""
    return Affine(r, 0, X0, 0, -r, Y1), (int(ALTO // r), int(ANCHO // r))


def lee_json(url, datos=None, espera=90):
    for n in range(4):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, datos), timeout=espera))
        except Exception as e:
            err = e
    raise err


def bloques(a, k, f=np.mean):
    """mean (or f) of k x k blocks"""
    h, w = a.shape[0] // k, a.shape[1] // k
    return f(a[:h * k, :w * k].reshape(h, k, w, k), axis=(1, 3))


# ---------- sun ----------
def sol(cuando, lat=4.435, lon=-75.21):
    """solar height and azimuth (degrees) at a UTC time (NOAA equations)"""
    d = (cuando - dt.datetime(2000, 1, 1, 12, tzinfo=dt.timezone.utc)).total_seconds() / 86400
    g = math.radians((357.529 + .98560028 * d) % 360); q = 280.459 + .98564736 * d
    L = math.radians(q + 1.915 * math.sin(g) + .02 * math.sin(2 * g)); e = math.radians(23.439 - 3.6e-7 * d)
    ra = math.atan2(math.cos(e) * math.sin(L), math.cos(L)); de = math.asin(math.sin(e) * math.sin(L))
    H = math.radians((280.46061837 + 360.98564736629 * d + lon) % 360) - ra; f = math.radians(lat)
    h = math.asin(math.sin(f) * math.sin(de) + math.cos(f) * math.cos(de) * math.cos(H))
    az = math.atan2(-math.sin(H), math.tan(de) * math.cos(f) - math.sin(f) * math.cos(H))
    return math.degrees(h), math.degrees(az) % 360


def corre(a, dx, dy, relleno):
    """picture moved so that each cell reads the one dx columns right and dy rows down"""
    h, w = a.shape; o = np.full_like(a, relleno)
    y0, y1, x0, x1 = max(0, -dy), min(h, h - dy), max(0, -dx), min(w, w - dx)
    o[y0:y1, x0:x1] = a[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
    return o


def sombra(z, suelo, r, alto, az, lejos):
    """cells whose ground is in the shadow of the surface z (buildings and trees, or the mountains)"""
    ux, uy, t = math.sin(math.radians(az)), -math.cos(math.radians(az)), math.tan(math.radians(alto))
    s = np.zeros(z.shape, bool); visto = {(0, 0)}
    for k in range(1, int(lejos / r) + 1):
        p = round(ux * k), round(uy * k)
        if p in visto: continue
        visto.add(p); s |= corre(z, *p, -9999) - k * r * t > suelo
    return s


def horas_de_sol(z, suelo, r, montes, FECHAS=("03-21", "06-21", "09-22", "12-21")):
    """hours per day of direct sun on the ground (clear sky), mean of the equinoxes and solstices, every 30 minutes"""
    zm, rm = montes; k = int(rm / r); tot = np.zeros(z.shape, "f4"); hmax = float((z - suelo).max())
    def una(c):
        h, az = sol(c)
        if h < 3: return None
        m = np.kron(sombra(zm, zm, rm, h, az, 12000), np.ones((k, k), bool))[MARGEN(rm) * k:, MARGEN(rm) * k:][:z.shape[0], :z.shape[1]]
        return ~(m | sombra(z, suelo, r, h, az, min(300, hmax / math.tan(math.radians(h)) + r)))
    T = [dt.datetime.fromisoformat(f"2026-{f}T00:00:00+00:00") + dt.timedelta(hours=10.75 + n / 2) for f in FECHAS for n in range(26)]
    with ThreadPoolExecutor(4) as ex:
        for s in ex.map(una, T):
            if s is not None: tot += s
    return tot * .5 / len(FECHAS)


MARGEN = lambda r: int(12000 // r)


def cielo_visible(z, suelo, r, lejos=100, N=16):
    """sky view factor from the ground: 1 = open field, 0 = no sky"""
    def dirr(n):
        a = 2 * math.pi * n / N; m = np.zeros(z.shape, "f4"); visto = {(0, 0)}
        for k in list(range(1, 11)) + list(range(12, int(lejos / r) + 1, 2)):
            p = round(math.sin(a) * k), round(-math.cos(a) * k)
            if p in visto: continue
            visto.add(p); np.maximum(m, (corre(z, *p, -9999) - suelo) / (math.hypot(*p) * r), out=m)
        return m * m / (1 + m * m)                       # sin² of the horizon angle
    with ThreadPoolExecutor(4) as ex:
        return 1 - sum(ex.map(dirr, range(N))) / N


# ---------- layers ----------
def edificaciones(r):
    """height of buildings (m) on a grid: catastro floors inside the comunas, Google/Microsoft/OSM footprints outside"""
    from rasterio.features import rasterize
    A, S = malla(r); D = os.path.join(RAIZ, "data", "ibague-vivo"); F = []
    com = [c["g"] for c in json.load(open(os.path.join(D, "ciudad.json")))["comunas"]]
    for n in range(1, 14):
        for base, techo, anillos, *_ in json.load(open(os.path.join(D, f"comuna{n}.json")))["p"]:
            P = []
            for a in anillos:
                c = np.cumsum(np.array(a, "f8").reshape(-1, 2), axis=0) / 1e6; P.append(list(zip(*AUTM.transform(c[:, 0], c[:, 1]))))
            if len(P[0]) >= 3: F.append((techo, {"type": "Polygon", "coordinates": [p + p[:1] for p in P if len(p) >= 3]}))
    F.sort(key=lambda f: f[0])                           # the tallest is painted last
    z = rasterize(((g, h * PISO) for h, g in F), S, transform=A, dtype="f4")
    def utm(g):
        P = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        return {"type": "MultiPolygon", "coordinates": [[list(zip(*AUTM.transform(*np.array(q).T))) for q in p] for p in P]}
    urb = rasterize([(utm(g), 1) for g in com], S, transform=A, dtype="u1") > 0
    G = []
    for i in range(math.floor(CAJA[1] * 20), math.floor(CAJA[3] * 20) + 1):
        for j in range(math.floor(CAJA[0] * 20), math.floor(CAJA[2] * 20) + 1):
            f = os.path.join(RAIZ, "data", "analisis", "edif", f"{i}_{j}.json")
            if not os.path.exists(f): continue
            for b in json.load(open(f))["b"]:
                y, x, area, d = i / 20 + b[0] / 1e6, j / 20 + b[1] / 1e6, b[2], b[6]; P = []
                for k in range(0, len(d), 2): x += d[k] / 1e6; y += d[k + 1] / 1e6; P.append(AUTM.transform(x, y))
                if len(P) >= 3: G.append(({"type": "Polygon", "coordinates": [P + P[:1]]}, 3.0 if area < 90 else 4.5))
    return np.where(urb, z, rasterize(G, S, transform=A, dtype="f4")), urb


def relieve(A, S):
    """ground height from the site's own relief tiles (IGAC / Copernicus), zoom 13"""
    from PIL import Image
    from scipy.ndimage import map_coordinates
    inv = Transformer.from_crs(32618, 4326, always_xy=True); N = 2 ** 13
    X, Y = np.meshgrid(A.c + (np.arange(S[1]) + .5) * A.a, A.f + (np.arange(S[0]) + .5) * A.e)
    lon, lat = inv.transform(X, Y)
    px = (lon + 180) / 360 * N * 256 - .5; py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * N * 256 - .5
    a, b, c, d = int(px.min() // 256), int(px.max() // 256) + 1, int(py.min() // 256), int(py.max() // 256) + 1
    M = np.zeros(((d - c) * 256, (b - a) * 256), "f4")
    for x in range(a, b):
        for y in range(c, d):
            t = np.asarray(Image.open(os.path.join(RAIZ, "data", "relieve", "13", str(x), f"{y}.webp")).convert("RGB"), "f4")
            M[(y - c) * 256:(y - c + 1) * 256, (x - a) * 256:(x - a + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    return map_coordinates(M, [py - c * 256, px - a * 256], order=1).astype("f4")


def arboles(r):
    """tree height (m): Meta / World Resources Institute 1 m canopy height map, averaged to r metres"""
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.enums import Resampling
    A, S = malla(r); o = np.zeros(S, "f4")
    for t in ("032232103", "032232102"):
        with rasterio.Env(**GDAL), rasterio.open(f"/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{t}.tif") as d, \
             WarpedVRT(d, crs=CRS, transform=A, height=S[0], width=S[1], resampling=Resampling.average) as v:
            x = v.read(1).astype("f4"); o = np.maximum(o, np.where(x > 90, 0, x))
    return o


S3 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
BANDAS = {"blue": "B02", "green": "B03", "red": "B04", "nir": "B08", "swir16": "B11", "swir22": "B12", "scl": "SCL"}


def sentinel(desde, maximo=26):
    """cloud-free median of the clearest Sentinel-2 L2A pictures since `desde` (year) at 10 m -> reflectance bands"""
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.enums import Resampling
    from scipy.ndimage import binary_dilation
    def lista(p): return re.findall(r"<Prefix>([^<]+/)</Prefix></CommonPrefixes>", urllib.request.urlopen(S3 + "?list-type=2&delimiter=/&prefix=" + p, timeout=60).read().decode())
    hoy = dt.date.today()
    with ThreadPoolExecutor(16) as ex:
        E = [e for l in ex.map(lista, [f"sentinel-s2-l2a-cogs/18/N/VK/{y}/{m}/" for y in range(desde, hoy.year + 1) for m in range(1, 13)]) for e in l]
        def nubes(e):
            try: return json.load(urllib.request.urlopen(S3 + e + e.split("/")[-2] + ".json", timeout=60))["properties"]["eo:cloud_cover"], e
            except Exception: return 101, e
        E = [e for n, e in sorted(ex.map(nubes, E))[:maximo] if n < 45]
    A, S = malla(10)
    def banda(a):
        e, b = a
        try:
            with rasterio.Env(**GDAL), rasterio.open("/vsicurl/" + S3 + e + BANDAS[b] + ".tif") as d, WarpedVRT(d, crs=CRS, transform=A, height=S[0], width=S[1],
                    resampling=Resampling.nearest if b == "scl" else Resampling.bilinear) as v: return a, v.read(1)
        except Exception: return a, None
    with ThreadPoolExecutor(16) as ex: D = dict(ex.map(banda, [(e, b) for e in E for b in BANDAS]))
    E = [e for e in E if all(D[e, b] is not None for b in BANDAS)]
    ok = [np.isin(D[e, "scl"], (4, 5, 6, 7)) & ~binary_dilation(np.isin(D[e, "scl"], (3, 8, 9, 10)), iterations=8) for e in E]
    med = {b: np.nanmedian(np.stack([np.where(o, D[e, b].astype("f4"), np.nan) for e, o in zip(E, ok)]), 0) / 1e4 for b in list(BANDAS)[:-1]}
    return med, [e.split("/")[-2].split("_")[2] for e in E]


def base():
    os.makedirs(TMP, exist_ok=True); r = 5; A, S = malla(r); n = {}
    with ThreadPoolExecutor(2) as ex: fa, fs = ex.submit(arboles, r), ex.submit(sentinel, dt.date.today().year - 2); arb, (s2, fechas) = fa.result(), fs.result()
    edif, urb = edificaciones(r)
    arb = np.where(edif > 0, 0, arb); arb[arb < 1.5] = 0   # the canopy map reads some roofs as trees
    suelo = relieve(A, S); z = suelo + np.maximum(edif, arb)
    rm = 60; mg = MARGEN(rm); Am = Affine(rm, 0, X0 - mg * rm, 0, -rm, Y1 + mg * rm); Sm = (int(ALTO / rm) + 2 * mg, int(ANCHO / rm) + 2 * mg)
    sun = horas_de_sol(z, suelo, r, (relieve(Am, Sm), rm)); sun[arb > 0] = 0
    svf = cielo_visible(z, suelo, r)
    np.savez_compressed(os.path.join(TMP, "base.npz"), edif=edif, urb=urb, arb=arb, suelo=suelo, sol=sun, svf=svf.astype("f4"), fechas=fechas, **{"s2_" + b: v for b, v in s2.items()})
    print("Sentinel-2:", len(fechas), "| edificado %.1f %% de las comunas" % (100 * (edif > 0)[urb].mean()), "| árboles %.1f %%" % (100 * (arb > 0)[urb].mean()),
          "| sol en la calle %.1f h" % sun[urb & (edif == 0)].mean(), "| cielo %.2f" % svf[urb & (edif == 0)].mean())


PC = "https://planetarycomputer.microsoft.com/api/"


def landsat(desde=2021):
    """every Landsat 8/9 pass (about 10:20 in the morning): surface temperature in °C, cloud pixels empty, passes with >= 35 % clear"""
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.enums import Resampling
    from scipy.ndimage import binary_dilation
    q = {"collections": ["landsat-c2-l2"], "bbox": CAJA, "datetime": f"{desde}-01-01/{dt.date.today()}", "query": {"platform": {"in": ["landsat-8", "landsat-9"]}, "eo:cloud_cover": {"lt": 90}}, "limit": 1000}
    F = json.load(urllib.request.urlopen(urllib.request.Request(PC + "stac/v1/search", json.dumps(q).encode(), {"Content-Type": "application/json"}), timeout=120))["features"]
    F = [f for f in F if "lwir11" in f["assets"]]
    llave = lee_json(PC + "sas/v1/token/landsat-c2-l2")["token"]; A, S = malla(30)
    def lee(f, b, modo):
        with rasterio.open("/vsicurl/" + f["assets"][b]["href"] + "?" + llave) as d, WarpedVRT(d, crs=CRS, transform=A, height=S[0], width=S[1], resampling=modo, nodata=0) as v: return v.read(1)
    def pasada(f):
        try:
            with rasterio.Env(**GDAL):
                qa = lee(f, "qa_pixel", Resampling.nearest)
                nube = (qa & 0b11110) > 0                 # dilated cloud, cirrus, cloud, cloud shadow
                ok = (qa > 1) & ~binary_dilation(nube, iterations=5)
                if ok.mean() < .35: return None
                t = lee(f, "lwir11", Resampling.nearest); u = lee(f, "qa", Resampling.nearest)
        except Exception as e:
            print("sin leer", f["id"], str(e)[:80]); return None
        T = np.where(ok & (t > 0) & (u.astype("f4") * .01 < 4), t * .00341802 + 149 - 273.15, np.nan).astype("f4")   # drop uncertainty over 4 K
        return f["properties"]["datetime"][:19], f["id"], T
    with ThreadPoolExecutor(16) as ex: P = sorted((p for p in ex.map(pasada, F) if p), key=lambda p: p[0])
    np.savez_compressed(os.path.join(TMP, "landsat.npz"), T=np.stack([p[2] for p in P]), t=[p[0] for p in P], id=[p[1] for p in P])
    print("pasadas", len(F), "→ con >35 % despejado", len(P))
    for p in P: print(p[0], p[1][:15], round(float(np.isfinite(p[2]).mean()), 2), round(float(np.nanmedian(p[2])), 1))


GOES = "https://noaa-goes19.s3.amazonaws.com/"
GV = (6, 9)                                               # rows and columns read on each side of the city (2 km cells)


class Remoto(io.RawIOBase):
    """file on a web server read in pieces of 128 kB, with a time limit on every request"""
    def __init__(self, url, tam):
        self.u, self.n, self.p, self.c = url, tam, 0, {}
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.p
    def seek(self, d, de=0): self.p = d + (0, self.p, self.n)[de]; return self.p
    def _parte(self, k):
        if k not in self.c:
            for i in range(4):
                try:
                    r = urllib.request.Request(self.u, headers={"Range": f"bytes={k << 17}-{min(self.n, (k + 1) << 17) - 1}"}); self.c[k] = urllib.request.urlopen(r, timeout=15).read(); break
                except Exception:
                    if i == 3: raise
        return self.c[k]
    def readinto(self, b):
        m = max(0, min(len(b), self.n - self.p)); a, z = self.p >> 17, (self.p + m - 1) >> 17
        if m: b[:m] = b"".join(self._parte(k) for k in range(a, z + 1))[self.p - (a << 17):][:m]; self.p += m
        return m


def _goes_hora(h):
    """window of NOAA's hourly land surface temperature (ABI-L2-LST2KMF) around the city, in °C; only good and medium retrievals"""
    import h5py
    from pyproj import Proj
    try:
        l = urllib.request.urlopen(GOES + "?list-type=2&prefix=" + h.strftime("ABI-L2-LST2KMF/%Y/%j/%H/"), timeout=60).read().decode()
        k = re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)", l)
        if not k: return None
        with h5py.File(Remoto(GOES + k[-1][0], int(k[-1][1]))) as d:
            P = Proj(proj="geos", h=35786023., lon_0=float(d["goes_imager_projection"].attrs["longitude_of_projection_origin"][0]), sweep="x")
            x, y = (v / 35786023. for v in P(-75.2, 4.435)); e = [(float(d[a].attrs["scale_factor"][0]), float(d[a].attrs["add_offset"][0])) for a in "xy"]
            c, r = round((x - e[0][1]) / e[0][0]), round((y - e[1][1]) / e[1][0]); w = np.s_[r - GV[0]:r + GV[0] + 1, c - GV[1]:c + GV[1] + 1]
            v = d["LST"]; a = v[w].astype("f4"); t = np.where((a == 65535) | (d["DQF"][w] > 1), np.nan, a * v.attrs["scale_factor"][0] + v.attrs["add_offset"][0] - 273.15)
            q = [np.array([((i * e[n][0] + e[n][1]) * 35786023.) for i in range(m - g, m + g + 1)]) for n, (m, g) in enumerate(((c, GV[1]), (r, GV[0])))]
            X, Y = np.meshgrid(*q); lon, lat = P(X, Y, inverse=True)
            return h.isoformat(), t, lon, lat
    except Exception:
        return None


def goes(dias=365, cada=3):
    """a year of hourly GOES-19 surface temperature (2 km), one day in `cada`: when in the day the city is hotter than the countryside"""
    from concurrent.futures import ProcessPoolExecutor
    f = dt.datetime.combine(dt.date.today(), dt.time()); H = [f - dt.timedelta(days=n) + dt.timedelta(hours=h) for n in range(1, dias, cada) for h in range(24)]
    with ProcessPoolExecutor(20) as ex: R = [r for r in ex.map(_goes_hora, H, chunksize=4) if r]
    np.savez_compressed(os.path.join(TMP, "goes.npz"), t=[r[0] for r in R], T=np.stack([r[1] for r in R]), lon=R[0][2], lat=R[0][3])
    print("horas leídas", len(R), "| celdas despejadas %.0f %%" % (100 * np.isfinite(np.stack([r[1] for r in R])).mean()))


def aire(desde=2021):
    """hourly air temperature of Batallón Rooke (south edge of the city, 1,285 m), local time"""
    def ano(y):
        q = {"$select": "fechaobservacion,valorobservado", "$where": f"codigoestacion='0021215180' and fechaobservacion>='{y}-01-01' and fechaobservacion<'{y + 1}-01-01'", "$limit": 50000}
        return {r["fechaobservacion"][:13]: float(r["valorobservado"]) for r in lee_json("https://www.datos.gov.co/resource/sbwg-7ju4.json?" + urllib.parse.urlencode(q), espera=170)}
    o = {}
    with ThreadPoolExecutor(6) as ex:
        for d in ex.map(ano, range(desde, dt.date.today().year + 1)): o.update({k: v for k, v in d.items() if 5 < v < 42})
    json.dump(o, open(os.path.join(TMP, "aire.json"), "w")); print("horas de aire", len(o))


# ---------- model ----------
def tipica(T, vueltas=8):
    """typical picture from passes with cloud holes: temperature = pass + place (median polish) -> place, pass"""
    s = np.nanmedian(T, axis=(1, 2))
    for _ in range(vueltas):
        p = np.nanmedian(T - s[:, None, None], 0); s = s + np.nanmedian(T - s[:, None, None] - p, axis=(1, 2))
    return p, s


VARS = ["alt", "edif", "vol", "arb", "harb", "svf", "sol", "ndvi", "ndbi", "ndwi", "albedo", "ins"]
EFECTO = {"alt": 100, "edif": .10, "vol": 3, "arb": .10, "albedo": .05, "sol": 1, "svf": .10, "ins": .10}


def variables(B):
    """what the model knows of each 30 m cell"""
    m = lambda x: bloques(x.astype("f4"), 6)
    R = {b: np.nan_to_num(m(np.kron(B["s2_" + b], np.ones((2, 2), "f4")))) for b in list(BANDAS)[:-1]}
    from scipy.ndimage import gaussian_filter
    z = m(B["suelo"]); gy, gx = np.gradient(gaussian_filter(z, 1), 30); ins = 0
    for mes in (3, 6, 9, 12):                             # sun on the slope at the time of the pass (1 = facing the sun)
        h, az = map(math.radians, sol(dt.datetime(2026, mes, 21, 15, 16, tzinfo=dt.timezone.utc)))
        ins = ins + (math.sin(h) - gx * math.sin(az) * math.cos(h) + gy * math.cos(az) * math.cos(h)) / np.sqrt(1 + gx ** 2 + gy ** 2) / 4
    d = lambda a, b: (R[a] - R[b]) / (R[a] + R[b] + 1e-6)
    return {"alt": z, "edif": m(B["edif"] > 0), "vol": m(B["edif"]), "arb": m(B["arb"] > 0), "harb": m(B["arb"]), "svf": m(B["svf"]), "sol": m(B["sol"]),
            "ndvi": d("nir", "red"), "ndbi": d("swir16", "nir"), "ndwi": d("green", "nir"), "ins": ins,
            "albedo": .356 * R["blue"] + .13 * R["red"] + .373 * R["nir"] + .085 * R["swir16"] + .072 * R["swir22"] - .0018}


def modelo():
    import gzip
    from rasterio.features import rasterize
    from rasterio.warp import reproject, Resampling, transform_bounds
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    from shapely.geometry import shape, mapping
    from sklearn.ensemble import HistGradientBoostingRegressor
    from sklearn.linear_model import LinearRegression
    from sklearn.metrics import r2_score
    import warnings; warnings.filterwarnings("ignore", "(Mean of empty|All-NaN)")
    B = np.load(os.path.join(TMP, "base.npz")); L = np.load(os.path.join(TMP, "landsat.npz")); T, t = L["T"], L["t"]
    V = variables(B); urb = bloques(B["urb"].astype("f4"), 6); U = urb > .5
    # passes: city and countryside visible, and the picture agrees with the others (thin cloud does not)
    k = (np.isfinite(T[:, U]).mean(1) > .4) & (np.isfinite(T[:, ~U]).mean(1) > .25); T, t = T[k], t[k]
    p, s = tipica(T); k = np.array([np.nanmedian(np.abs(x - a - p)) for x, a in zip(T, s)]) < 2.2; T, t = T[k], t[k]
    p, s = tipica(T); p1, _ = tipica(T[::2]); p2, _ = tipica(T[1::2]); m = np.isfinite(p1) & np.isfinite(p2) & U
    out = {"pasadas": len(t), "desde": str(t[0])[:10], "hasta": str(t[-1])[:10], "mitades": {"r": round(float(np.corrcoef(p1[m], p2[m])[0, 1]), 3), "dif": round(float(np.abs(p1 - p2 - np.median((p1 - p2)[m]))[m].mean()), 2)},
           "sentinel": sorted(map(str, B["fechas"]))}
    A30, S30 = malla(30); lejos = distance_transform_edt(~U) * 30; dom = lejos < 3000
    # countryside at the height of the city -> what the ground would measure there without a city
    z = V["alt"]; a0, a1 = np.percentile(z[U], [2, 98]); rur = (lejos > 500) & (V["edif"] < .03) & (z > a0) & (z < a1) & np.isfinite(p)
    c = np.polyfit(z[rur], p[rur], 1); campo = np.polyval(c, z); base_c = float(np.median(s))
    out["campo"] = {"grados_km": round(c[0] * 1000, 1), "celdas": int(rur.sum()), "alt": [round(float(a0)), round(float(a1))]}
    # the thermal camera sees ~100 m: fit on 90 m cells, with the variables blurred the same way
    F = {k: gaussian_filter(v, 1.4) for k, v in V.items()}; med = lambda x, n: bloques(x, n, np.nanmean)
    def tabla(n, f=F):
        X = np.stack([med(f[k], n) for k in VARS], -1); y = med(p, n); ok = (med(dom * 1., n) > .5) & np.isfinite(y) & np.isfinite(X).all(-1)
        return X, y, ok, med(urb, n) > .5
    X_, y_, ok, u_ = tabla(3); ii, jj = np.nonzero(ok); X, y, u = X_[ok], y_[ok], u_[ok]
    GB = lambda: HistGradientBoostingRegressor(max_iter=350, learning_rate=.05, max_leaf_nodes=24, min_samples_leaf=25, l2_regularization=1, random_state=0)
    g = (ii // 11) * 1000 + jj // 11; G = np.unique(g); rng = np.random.default_rng(1); pl = dict(zip(G, rng.integers(0, 8, len(G)))); pl = np.array([pl[q] for q in g])
    def ciega(mk, cols, obj):                              # every 1 km square predicted by a model that never saw it
        c = [VARS.index(k) for k in cols]; o = np.zeros(len(y)); h = np.isfinite(obj)
        for f in range(8): o[pl == f] = mk().fit(X[(pl != f) & h][:, c], obj[(pl != f) & h]).predict(X[pl == f][:, c])
        return o
    def nota(o, v, h): return {"r2": round(float(r2_score(v[h], o[h])), 2), "mae": round(float(np.abs(o - v)[h].mean()), 2), "sesgo": round(float((o - v)[h].mean()), 2)}
    o = ciega(GB, VARS, y); todo = np.ones(len(y), bool)
    out["prueba"] = {"celdas": int(len(y)), "celdas_ciudad": int(u.sum()), "modelo": {"todo": nota(o, y, todo), "ciudad": nota(o, y, u)},
                     "solo_altura_y_verde": {"ciudad": nota(ciega(LinearRegression, ["alt", "ndvi"], y), y, u)}}
    corte = str(int(str(t[-1])[:4]) - 1); viejo = t < corte; q1, _ = tipica(T[viejo]); q2, _ = tipica(T[~viejo]); y1, y2 = med(q1, 3)[ok], med(q2, 3)[ok]; h = np.isfinite(y1) & np.isfinite(y2)
    o2 = ciega(GB, VARS, y1); o2 -= np.median((o2 - y2)[h])
    out["prueba"]["anos"] = {"ajuste": f"{t[0][:4]}–{int(corte) - 1}", "prueba": f"{corte}–{t[-1][:4]}", "pasadas": [int(viejo.sum()), int((~viejo).sum())], "ciudad": nota(o2, y2, h & u)}
    # finer detail: the model at the finer cell + what it missed at the coarse one. Checked one step up: 270 m -> 90 m against Landsat
    def afina(n, k):
        Xg, yg, og, _ = tabla(3 * k * n if n else 3); m_ = GB().fit(Xg[og], yg[og]); return m_, Xg, yg, og
    m9, X9, y9, o9 = afina(1, 3); d9 = np.where(o9, y9 - m9.predict(X9.reshape(-1, len(VARS))).reshape(y9.shape), 0)
    sube = lambda a, n, S: gaussian_filter(np.pad(np.kron(a, np.ones((n, n))), ((0, max(0, S[0] - a.shape[0] * n)), (0, max(0, S[1] - a.shape[1] * n))), mode="edge")[:S[0], :S[1]], n / 2)
    f3 = m9.predict(X_.reshape(-1, len(VARS))).reshape(y_.shape) + sube(d9, 3, y_.shape); burdo = sube(np.nan_to_num(np.where(np.isfinite(y9), y9, np.nanmean(y9))), 3, y_.shape); q = ok & u_
    out["prueba"]["detalle"] = {"modelo": nota(f3, y_, q), "sin_modelo": nota(burdo, y_, q)}
    M = GB().fit(X, y); d3 = np.where(ok, y_ - M.predict(np.nan_to_num(X_).reshape(-1, len(VARS))).reshape(y_.shape), 0)
    X30 = np.stack([gaussian_filter(V[k], .5) for k in VARS], -1).reshape(-1, len(VARS)); fino = M.predict(X30).reshape(S30) + sube(d3, 3, S30)
    # what goes with more or less heat inside the city: linear, with the range from redrawing the 1 km squares 400 times
    ci = [VARS.index(k) for k in EFECTO]; Z, Y, gu = X[u][:, ci], y[u], g[u]; ix = {q: np.nonzero(gu == q)[0] for q in np.unique(gu)}; Q = list(ix)
    m0 = LinearRegression().fit(Z, Y); C = []
    for _ in range(400): w = np.concatenate([ix[Q[n]] for n in rng.integers(0, len(Q), len(Q))]); C.append(LinearRegression().fit(Z[w], Y[w]).coef_)
    C = np.array(C); out["efectos"] = {k: [round(float(v), 2) for v in (m0.coef_[n] * e, *np.percentile(C[:, n] * e, [2.5, 97.5]))] for n, (k, e) in enumerate(EFECTO.items())}
    out["r2_lineal"] = round(float(m0.score(Z, Y)), 2)
    # air at Rooke against the ground seen by the satellite there, same hour
    f = os.path.join(TMP, "aire.json")
    if os.path.exists(f):
        a = json.load(open(f)); x, w = AUTM.transform(-75.248055, 4.4180556); i, j = int((Y1 - w) / 30), int((x - X0) / 30); P = []
        for n, q in enumerate(t):
            v = a.get((dt.datetime.fromisoformat(str(q)) - dt.timedelta(hours=5)).isoformat()[:13]); r = np.nanmean(T[n, i - 1:i + 2, j - 1:j + 2])
            if v and np.isfinite(r): P.append((v, float(r)))
        P = np.array(P); out["aire"] = {"n": len(P), "r": round(float(np.corrcoef(P.T)[0, 1]), 2), "aire": round(float(P[:, 0].mean()), 1), "suelo": round(float(P[:, 1].mean()), 1)}
    # hour by hour, GOES
    f = os.path.join(TMP, "goes.npz")
    if os.path.exists(f):
        D = np.load(f); x, w = AUTM.transform(D["lon"], D["lat"]); cu, ca, cp = np.full(x.shape, np.nan), np.full(x.shape, np.nan), 0
        for i, j in np.ndindex(x.shape):
            q = np.s_[max(0, int((Y1 - w[i, j] - 1000) / 30)):max(0, int((Y1 - w[i, j] + 1000) / 30)), max(0, int((x[i, j] - X0 - 1000) / 30)):max(0, int((x[i, j] - X0 + 1000) / 30))]
            if urb[q].size > 3000: cu[i, j], ca[i, j] = urb[q].mean(), z[q].mean()
        ciu = cu > .6; cam = (cu < .05) & (ca > a0) & (ca < a1); H = {}
        for q, a in zip(D["t"], D["T"]):
            if np.isfinite(a[ciu]).sum() >= 3 and np.isfinite(a[cam]).sum() >= 3: H.setdefault((int(str(q)[11:13]) - 5) % 24, []).append((np.nanmean(a[ciu]), np.nanmean(a[cam])))
        out["goes"] = {"ciudad": int(ciu.sum()), "campo": int(cam.sum()), "alt": [round(float(ca[ciu].mean())), round(float(ca[cam].mean()))],
                       "h": [[h, len(H.get(h, [])), *([round(float(np.median([a for a, _ in H[h]])), 1), round(float(np.median([b for _, b in H[h]])), 1), *[round(float(v), 1) for v in np.percentile([a - b for a, b in H[h]], [50, 25, 75])]] if len(H.get(h, [])) >= 8 else [])] for h in range(24)]}
    # ---- files of the page: Web Mercator planes of 1 byte, gzip
    os.makedirs(SAL, exist_ok=True); w, so, e, n = transform_bounds(CRS, "EPSG:3857", X0, Y1 - ALTO, X0 + ANCHO, Y1)
    def plano(a, r, paso, lo, hi, mask=None):
        A, _ = malla(r); Sd = (round((n - so) / paso), round((e - w) / paso)); d = np.full(Sd, np.nan, "f4"); a = a.astype("f4") if mask is None else np.where(mask, a, np.nan).astype("f4")
        reproject(a, d, src_transform=A, src_crs=CRS, dst_transform=Affine(paso, 0, w, 0, -paso, n), dst_crs="EPSG:3857", src_nodata=np.nan, dst_nodata=np.nan, resampling=Resampling.bilinear)
        return np.where(np.isfinite(d), np.clip(np.round((d - lo) / (hi - lo) * 254), 0, 254) + 1, 0).astype("u1")
    exc = p - campo; W = dom
    PL = [("exceso", exc, -12, 14, W & np.isfinite(p)), ("fino", fino - campo, -12, 14, W), ("suelo", p + base_c, 10, 50, W & np.isfinite(p)), ("arb", V["arb"] * 100, 0, 100, W), ("edif", V["edif"] * 100, 0, 100, W),
          ("pisos", np.where(V["edif"] > .02, V["vol"] / np.maximum(V["edif"], .02) / PISO, 0), 0, 20, W), ("albedo", V["albedo"] * 100, 0, 50, W), ("cielo", V["svf"] * 100, 0, 100, W), ("alt", z, 500, 2500, W)]
    paso = 30; P = [plano(a, 30, paso, lo, hi, mk) for _, a, lo, hi, mk in PL]
    open(os.path.join(SAL, "malla.bin.gz"), "wb").write(gzip.compress(b"".join(x.tobytes() for x in P), 9, mtime=0))
    calle = B["sol"].copy(); calle[B["edif"] > 0] = np.nan; sol10 = plano(bloques(calle, 2, np.nanmean), 10, 10, 0, 12, bloques(B["urb"] * 1., 2) > .5)
    open(os.path.join(SAL, "sol.bin.gz"), "wb").write(gzip.compress(sol10.tobytes(), 9, mtime=0))
    lonlat = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(w, so, e, n)
    out["malla"] = {"caja": [round(v, 6) for v in lonlat], "ancho": P[0].shape[1], "alto": P[0].shape[0], "planos": [[k, lo, hi] for k, _, lo, hi, _ in PL], "sol": {"ancho": sol10.shape[1], "alto": sol10.shape[0], "max": 12}}
    # ---- barrios (Alcaldía) and comunas
    q = {"where": "1=1", "outFields": "barrios,comuna", "outSR": 4326, "geometryPrecision": 5, "maxAllowableOffset": .00003, "f": "geojson"}
    bar = lee_json("https://services7.arcgis.com/dky8sxmuaUSlXW9a/arcgis/rest/services/Mapa_Informativo_MIVUC/FeatureServer/5/query?" + urllib.parse.urlencode(q))["features"]
    com = [(f"Comuna {c['n']}", c["n"], c["g"]) for c in json.load(open(os.path.join(RAIZ, "data", "ibague-vivo", "ciudad.json")))["comunas"]]
    gente = np.zeros(S30, "f4")
    for i in range(math.floor(CAJA[1] * 20), math.floor(CAJA[3] * 20) + 1):
        for j in range(math.floor(CAJA[0] * 20), math.floor(CAJA[2] * 20) + 1):
            f = os.path.join(RAIZ, "data", "analisis", "edif", f"{i}_{j}.json")
            for b in json.load(open(f))["b"] if os.path.exists(f) else []:
                x, yy = AUTM.transform(j / 20 + b[1] / 1e6, i / 20 + b[0] / 1e6); r, cc = int((Y1 - yy) / 30), int((x - X0) / 30)
                if 0 <= r < S30[0] and 0 <= cc < S30[1]: gente[r, cc] += b[3] / 10
    A5, S5 = malla(5); calle5, sol5 = B["edif"] == 0, B["sol"]
    def cifras(nom, n, geo):
        utm = {"type": "MultiPolygon", "coordinates": [[[list(AUTM.transform(*c[:2])) for c in r] for r in P] for P in (geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]])]}
        c = np.array([v for P in utm["coordinates"] for r in P for v in r]); x_, y_ = c.min(0), c.max(0)      # only the window of the barrio
        i0, i1, j0, j1 = max(0, int((Y1 - y_[1]) / 30)), min(S30[0], int((Y1 - x_[1]) / 30) + 1), max(0, int((x_[0] - X0) / 30)), min(S30[1], int((y_[0] - X0) / 30) + 1)
        if i1 <= i0 or j1 <= j0: return None
        w3, w5 = np.s_[i0:i1, j0:j1], np.s_[i0 * 6:i1 * 6, j0 * 6:j1 * 6]
        m5 = rasterize([(utm, 1)], ((i1 - i0) * 6, (j1 - j0) * 6), transform=A5 * Affine.translation(j0 * 6, i0 * 6), dtype="u1") > 0
        m = bloques(m5.astype("f4"), 6); q = np.where(np.isfinite(exc[w3]), m, 0)
        if q.sum() < 6: return None                        # under ~0.5 ha the satellite cannot tell it from its neighbours
        pr = lambda a: float((np.nan_to_num(a)[w3] * q).sum() / q.sum())
        return [nom, n, round(pr(exc), 1), round(pr(p + base_c), 1), round(pr(V["arb"]) * 100), round(pr(V["edif"]) * 100), round(float(sol5[w5][m5 & calle5[w5]].mean()), 1), round(pr(z)), round(float((gente[w3] * m).sum())), round(float(m.sum()) * .09, 1)]
    G = {}
    for f in bar:
        nom = " ".join((f["properties"]["barrios"] or "").split())
        if nom and f["geometry"]: G.setdefault((nom, f["properties"]["comuna"]), []).append(shape(f["geometry"]).buffer(0))
    from shapely.ops import unary_union
    red = lambda o: [red(v) for v in o] if isinstance(o, (list, tuple)) else round(o, 5)
    fila = []
    for (nom, n), gs in G.items():
        geo = mapping(unary_union(gs)); d = cifras(nom, n, geo)
        if d: fila.append({"d": d, "g": {"type": geo["type"], "coordinates": red(geo["coordinates"])}})
    fila.sort(key=lambda f: -f["d"][2]); json.dump(fila, open(os.path.join(SAL, "barrios.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    out["comunas"] = [cifras(*c) for c in com]; q = U & np.isfinite(exc)
    out["ciudad"] = {"exceso": round(float(exc[q].mean()), 1), "p10": round(float(np.percentile(exc[q], 10)), 1), "p90": round(float(np.percentile(exc[q], 90)), 1), "suelo": round(float(p[q].mean() + base_c), 1), "campo": round(float(campo[q].mean() + base_c), 1),
                     "arb": round(float(V["arb"][U].mean() * 100)), "edif": round(float(V["edif"][U].mean() * 100)), "sol": round(float(sol5[B["urb"] & calle5].mean()), 1), "gente": round(float(gente[U].sum()))}
    out["hecho"] = str(dt.date.today()); json.dump(out, open(os.path.join(SAL, "resumen.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print(json.dumps(out, ensure_ascii=False, indent=1)[:9000]); print([f["d"] for f in fila[:8]], [f["d"] for f in fila[-5:]], len(fila))


if __name__ == "__main__":
    globals()[sys.argv[1]]()
