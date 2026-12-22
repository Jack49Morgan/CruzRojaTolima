#!/usr/bin/env python3
"""🔥 Simulación de incendios forestales reales (simulacion-incendio.html): baja los datos oficiales y arma cada evento.

Eventos (EV): natagaima-2024 (oriente del río Magdalena + cerro Pacandé, 10-22 sep 2024) y san-luis-2026 (10-14 ago 2026).
Pasos (cada uno guarda su resultado en la carpeta de trabajo, CACHE=/tmp/simulacion por defecto):
  firms   focos VIIRS de 375 m (NOAA-20, NOAA-21, S-NPP) de NASA FIRMS, sin llave.
  viirs-noaa  respaldo del anterior: producto operacional de incendios activos de NOAA/NESDIS
          (VIIRS_EFIRE_VIIRSI_EDR), buckets abiertos noaa-nesdis-{n20,n21,snpp}-pds. Los pasos sobre el Tolima se hallan con
          el TLE de hoy y el ciclo exacto de 16 días de esos satélites (DESFASE: calibrado con la geolocalización).
  goes    focos GOES (ABI-L2-FDCF, disco completo cada 10 min, píxel de ~2 km): GOES-16 en 2024, GOES-19 en 2026.
  ideam   temperatura, humedad, viento y lluvia de estaciones IDEAM (datos.gov.co). OJO: datos.gov.co no tiene 1-11 ago 2026
          para el Tolima, y en 2024 varias estaciones (Nataima, Chaparral, Ibagué) traen la hora corrida 5 h: no se usan.
  era5    ERA5 (ECMWF/Copernicus, espejo NSF NCAR en AWS) por hora en la celda del incendio, desde el 1 de junio.
  s2      Sentinel-2 L2A (sentinel-cogs): compuestos sin nubes antes y después, y dNBR (Key & Benson 2006).
  armar   data/simulacion/<evento>/{evento.json, llegada-*.png, relieve-*.png, antes.webp, despues.webp}

Cómo se reconstruye el avance (armar):
  1. Huella = píxeles de 20 m con dNBR >= 0,1 (umbral USGS; se resta la mediana del terreno sin quemar) conectados con focos VIIRS.
  2. Hora de llegada del fuego a cada píxel = interpolación espacio-temporal de los focos VIIRS (Parks 2014, Int. J. Wildland
     Fire 23:215-223: media ponderada por distancia de los 5 focos más cercanos; aquí con la hora de cada paso y peso 1/d²).
  3. Entre dos pasos de VIIRS el área crece al ritmo de la energía radiada (FRP) que GOES midió cada 10 min (la biomasa quemada
     es proporcional a la energía radiada: Wooster et al. 2005); sin GOES en ese lapso, a ritmo constante. Lo que ya ardía en el
     primer paso de VIIRS se reparte desde el primer píxel GOES.
  No es un modelo de propagación: es la mejor lectura de lo que vieron los satélites. Entre pasos es una estimación.

Uso: python3 tools/simulacion_incendio.py <evento> <paso> [<paso> ...]   (o "todo")
Necesita: numpy scipy rasterio pyproj netCDF4 h5py fsspec aiohttp sgp4 pillow. TLE: rama focos-datos (focos.json).
"""
import concurrent.futures as cf, csv, datetime as dt, io, json, math, os, re, subprocess, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request
import numpy as np

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CACHE = os.environ.get("CACHE", "/tmp/simulacion")
UTC5 = dt.timedelta(hours=5)
EV = {
    "natagaima-2024": dict(
        ini="2024-09-10T00:00", fin="2024-09-23T00:00", goes="goes16",
        zona=(-75.35, 3.2, -74.6, 3.95),                       # focos (O, S, E, N)
        s2=dict(box=(-75.20, 3.44, -74.905, 3.71), cuadros=("VJ", "VK"),
                antes=["20240904", "20240830", "20240825", "20240815"], despues=["20240924", "20241014", "20241024", "20241029"]),
        era5=dict(celda=(3.5, 285.0), meses=["202406", "202407", "202408", "202409"]),
        ideam=["0022055020", "0021185080"],
        fuegos={"oriente": (-75.075, 3.46, -74.91, 3.70), "pacande": (-75.20, 3.47, -75.11, 3.585)}),
    "san-luis-2026": dict(
        ini="2026-08-10T06:00", fin="2026-08-15T00:00", goes="goes19",
        zona=(-75.30, 3.98, -74.90, 4.40),
        s2=dict(box=(-75.16, 4.045, -75.005, 4.275), cuadros=("VK",),
                antes=["20260810", "20260807", "20260721"], despues=["20260820", "20260827", "20260904", "20260909"]),
        era5=dict(celda=(4.25, 285.0), meses=["202606", "202607", "202608"]),
        ideam=["0021185080", "0021185030", "0021185090"],
        fuegos={"flor": (-75.105, 4.215, -75.055, 4.265), "cerrogordo": (-75.103, 4.085, -75.012, 4.165), "puno": (-75.16, 4.105, -75.108, 4.165)}),
}
SATS = {"N20": ("noaa-nesdis-n20-pds", "n20"), "N21": ("noaa-nesdis-n21-pds", "n21"), "SNPP": ("noaa-nesdis-snpp-pds", "npp")}
FIRMS = {"SNPP": ("N", "SNPP"), "NOAA20": ("N20", "N20"), "NOAA21": ("N21", "N21")}
# días que hay que sumar para usar la órbita de hoy de NOAA-20 (S-NPP vuela media órbita detrás; NOAA-20 cambió de puesto en 2024-26)
DESFASE = {("N20", 2024): 6, ("SNPP", 2024): 7, ("N20", 2026): 0, ("SNPP", 2026): 1, ("N21", 2024): 0, ("N21", 2026): 0}


def ruta(ev, n):
    os.makedirs(os.path.join(CACHE, ev), exist_ok=True)
    return os.path.join(CACHE, ev, n)


def bajar(url, timeout=90, intentos=4, ok=()):
    for i in range(intentos):
        try:
            return urllib.request.urlopen(url, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            if e.code in ok:   # FIRMS responde 400 «No data.» cuando no hay focos ese día
                return e.read()
            if i == intentos - 1:
                raise
            time.sleep(2 + 3 * i)
        except Exception:  # noqa: BLE001
            if i == intentos - 1:
                raise
            time.sleep(2 + 3 * i)


def listar(bucket, pre):
    return re.findall(r"<Key>([^<]+)</Key>", bajar(f"https://{bucket}.s3.amazonaws.com/?list-type=2&max-keys=1000&prefix={pre}").decode())


def horas(ev):
    c = EV[ev]
    return dt.datetime.fromisoformat(c["ini"]), dt.datetime.fromisoformat(c["fin"])


# ---------- VIIRS ----------
def pasos_orbita(tle, a, b, la, lo):
    from sgp4.api import Satrec, jday
    sat, out, t = Satrec.twoline2rv(*tle), [], a
    ref = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None) - dt.timedelta(days=1)
    while t < b:
        q = t + dt.timedelta(days=16 * math.floor((ref - t).total_seconds() / 86400 / 16))
        jd, fr = jday(q.year, q.month, q.day, q.hour, q.minute, q.second)
        e, r, _ = sat.sgp4(jd, fr)
        if not e:
            g = math.radians((280.46061837 + 360.98564736629 * (jd + fr - 2451545.0)) % 360)
            x, y = r[0] * math.cos(g) + r[1] * math.sin(g), -r[0] * math.sin(g) + r[1] * math.cos(g)
            dla, dlo = abs(math.degrees(math.atan2(r[2], math.hypot(x, y))) - la), abs(math.degrees(math.atan2(y, x)) - lo)
            if dla < 2.5 and dlo < 15.5:
                if out and (t - out[-1][0]).total_seconds() < 200:
                    if dla < out[-1][1]:
                        out[-1] = (t, dla)
                else:
                    out.append((t, dla))
        t += dt.timedelta(seconds=20)
    return [x[0] for x in out]


NC = threading.Lock()   # la librería netCDF no es segura con varios hilos


def firms(ev):
    """Focos VIIRS de 375 m de NASA FIRMS (consulta pública sin llave, por satélite y día): SP = versión definitiva, NRT = casi tiempo real."""
    o, s, e, n = EV[ev]["zona"]
    a, b = horas(ev)
    r = max(n - s, e - o) / 2 + .01
    ds = [a.date() + dt.timedelta(days=i) for i in range(-1, (b.date() - a.date()).days + 2)]

    def q(z):
        sat, d = z
        for v in ("SP", "NRT"):
            t = bajar(f"https://firms.modaps.eosdis.nasa.gov/api/identify/csv/VIIRS_{sat}_{v}/{FIRMS[sat][0]}/{d}..{d}/{(o + e) / 2:.4f},{(s + n) / 2:.4f},{r:.3f}", ok=(400,)).decode()
            f = list(csv.DictReader(io.StringIO(t))) if t.startswith("latitude") else []
            if f:
                return v, sat, f
        return "", sat, []
    R, V = set(), {}
    with cf.ThreadPoolExecutor(6) as ex:
        for v, sat, f in ex.map(q, [(x, d) for x in FIRMS for d in ds]):
            for x in f:
                la, lo = float(x["latitude"]), float(x["longitude"])
                if s <= la <= n and o <= lo <= e:
                    R.add((x["acquire_time"].replace(" ", "T") + "Z", la, lo, float(x["frp"]), FIRMS[sat][1], x["confidence"]))
                    V[f"{sat} {v}"] = V.get(f"{sat} {v}", 0) + 1
    json.dump(sorted(R), open(ruta(ev, "viirs.json"), "w"))
    print("firms", ev, len(R), "focos", V)


def viirs_noaa(ev):
    """Respaldo si FIRMS no responde: el mismo sensor en el producto de NOAA/NESDIS (AWS)."""
    import netCDF4
    tle = json.loads(subprocess.run(["git", "-C", RAIZ, "show", "origin/focos-datos:focos.json"], capture_output=True, check=True).stdout)["tle"]["s"]
    o, s, e, n = EV[ev]["zona"]
    a, b = horas(ev)
    a, b = a - dt.timedelta(days=1) + UTC5, b + dt.timedelta(days=1) + UTC5

    def leer(z):
        sat, k = z
        fd, fn = tempfile.mkstemp(suffix=".nc")
        os.close(fd)
        try:
            open(fn, "wb").write(bajar(f"https://{SATS[sat][0]}.s3.amazonaws.com/{k}"))
            with NC, netCDF4.Dataset(fn) as d:
                if "FP_Latitude" not in d.variables or not d["FP_Latitude"].size:
                    return []
                v = [np.ma.filled(d["FP_" + x][:].astype("f8"), np.nan) for x in ("Latitude", "Longitude", "FireRadiativePower", "Confidence", "Line")]
                t0 = dt.datetime.strptime(d.time_coverage_start, "%Y-%m-%dT%H:%M:%SZ")
                return [[(t0 + dt.timedelta(seconds=r[4] * .0559)).strftime("%Y-%m-%dT%H:%M:%SZ"), round(r[0], 5), round(r[1], 5), round(r[2], 2), sat,
                         None if math.isnan(r[3]) else int(r[3])] for r in zip(*v) if s <= r[0] <= n and o <= r[1] <= e]
        finally:
            os.remove(fn)

    with cf.ThreadPoolExecutor(16) as ex:
        pre = set()
        for sat in SATS:
            d = dt.timedelta(days=DESFASE[(sat, a.year)])
            for t in pasos_orbita(tle["N21" if sat == "N21" else "N20"], a + d, b + d, (s + n) / 2, (o + e) / 2):
                for m in range(-5, 6):
                    u = t - d + dt.timedelta(minutes=m)
                    pre.add((sat, f"VIIRS_EFIRE_VIIRSI_EDR/{u:%Y/%m/%d}/EFIRE-VIIRSI_v1r3_{SATS[sat][1]}_s{u:%Y%m%d%H%M}"))
        pre = sorted(pre)
        ks = sorted({(z[0], k) for z, l in zip(pre, ex.map(lambda z: listar(SATS[z[0]][0], z[1]), pre)) for k in l})
        f = sorted(r for l in ex.map(leer, ks) for r in l)
    json.dump(f, open(ruta(ev, "viirs.json"), "w"))
    print("viirs", ev, len(ks), "gránulos", len(f), "focos")


# ---------- GOES ----------
def goes(ev):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import firms_focos as F
    F.BBOX = EV[ev]["zona"]
    sat = EV[ev]["goes"]
    a, b = horas(ev)
    hs = [a + UTC5 + dt.timedelta(hours=i) for i in range(int((b - a).total_seconds() // 3600))]
    out, n = [], 0

    def dl(k):
        fn = os.path.join(tempfile.gettempdir(), "sim_" + os.path.basename(k))
        open(fn, "wb").write(bajar(f"https://noaa-{sat}.s3.amazonaws.com/{k}"))
        return k, fn
    with cf.ThreadPoolExecutor(16) as ex:
        ks = [k for l in ex.map(lambda h: listar(f"noaa-{sat}", f"ABI-L2-FDCF/{h:%Y}/{h.timetuple().tm_yday:03d}/{h:%H}/"), hs) for k in l]
        for i in range(0, len(ks), 64):
            for k, fn in ex.map(dl, ks[i:i + 64]):
                out += [[r[2], r[0], r[1], r[5]] for r in F.goes_file(fn, k, sat)]
                os.remove(fn)
                n += 1
    json.dump({"imagenes": n, "f": out}, open(ruta(ev, "goes.json"), "w"))
    print("goes", ev, n, "imágenes", len(out), "píxeles")


# ---------- IDEAM ----------
def ideam(ev):
    a, b = horas(ev)
    sets = {"temp": "sbwg-7ju4", "hum": "uext-mhny", "vvel": "sgfv-3yp8", "vdir": "kiw7-v9ta", "lluvia": "s54a-sgyg"}

    def q(z):
        v, c = z
        w = f"codigoestacion='{c}' AND fechaobservacion between '{a - dt.timedelta(days=2):%Y-%m-%dT00:00:00}' and '{b:%Y-%m-%dT%H:%M:00}'"
        return v, c, json.loads(bajar(f"https://www.datos.gov.co/resource/{sets[v]}.json?" + urllib.parse.urlencode(
            {"$select": "nombreestacion,municipio,latitud,longitud,fechaobservacion,valorobservado", "$where": w, "$order": "fechaobservacion", "$limit": "9000"}), intentos=12))
    R = {}
    with cf.ThreadPoolExecutor(3) as ex:
        for v, c, f in ex.map(q, [(v, c) for v in sets for c in EV[ev]["ideam"]]):
            if f:
                e = R.setdefault(c.lstrip("0"), {"n": f[0]["nombreestacion"].split("[")[0].replace(" - AUT", "").strip().title(), "mun": f[0]["municipio"].title(), "lat": float(f[0]["latitud"]), "lon": float(f[0]["longitud"])})
                e[v] = [[r["fechaobservacion"][:16], round(float(r["valorobservado"]), 2)] for r in f]
    json.dump(R, open(ruta(ev, "ideam.json"), "w"))
    print("ideam", ev, {c: {k: len(x) for k, x in e.items() if isinstance(x, list)} for c, e in R.items()})


# ---------- ERA5 ----------
ERA = "https://nsf-ncar-era5.s3.amazonaws.com/"
ERAV = {"2t": ("e5.oper.an.sfc", "128_167_2t"), "2d": ("e5.oper.an.sfc", "128_168_2d"), "10u": ("e5.oper.an.sfc", "128_165_10u"),
        "10v": ("e5.oper.an.sfc", "128_166_10v"), "swvl1": ("e5.oper.an.sfc", "128_039_swvl1"),
        "lsp": ("e5.oper.fc.sfc.accumu", "128_142_lsp"), "cp": ("e5.oper.fc.sfc.accumu", "128_143_cp"), "10fg": ("e5.oper.fc.sfc.minmax", "128_049_10fg")}


def era5_archivo(ev, k, fn):
    """Una serie de un archivo (un proceso por archivo: h5py + fsspec se traban con multiprocessing)."""
    import fsspec, h5py
    la, lo = EV[ev]["era5"]["celda"]
    with fsspec.open(ERA + k, "rb", block_size=2 ** 19) as fh, h5py.File(fh, "r") as f:
        v = [x for x in f if f[x].ndim >= 3][0]
        i, j = int(np.argmin(abs(f["latitude"][:] - la))), int(np.argmin(abs(f["longitude"][:] - lo)))
        if f[v].ndim == 3:
            d, t = f[v][:, i, j], f["time"][:]
        else:   # pronóstico corto: inicio × hora
            d = f[v][:, :, i, j].ravel()
            t = (f["forecast_initial_time"][:][:, None] + f["forecast_hour"][:][None, :]).ravel()
    json.dump([[int(x) for x in t], [float(x) for x in d]], open(fn, "w"))


def era5(ev):
    jobs = []
    for m in EV[ev]["era5"]["meses"]:
        ls = {p: listar("nsf-ncar-era5", f"{p}/{m}/") for p in {v[0] for v in ERAV.values()}}
        jobs += [(v, k) for v, (p, c) in ERAV.items() for k in ls[p] if f".{c}." in k and k.endswith(".nc")]

    def uno(z):
        v, k = z
        fn = ruta(ev, f"era5_{v}_{k.split('.')[-2]}.json")
        if not os.path.exists(fn):
            subprocess.run([sys.executable, os.path.abspath(__file__), ev, "era5-archivo", k, fn], check=True, timeout=600)
        return v, json.load(open(fn))
    R = {}
    with cf.ThreadPoolExecutor(7) as ex:
        for v, (t, d) in ex.map(uno, jobs):
            R.setdefault(v, {}).update(zip(t, d))
    json.dump(R, open(ruta(ev, "era5.json"), "w"))
    print("era5", ev, {v: len(d) for v, d in R.items()})


# ---------- Sentinel-2 ----------
RES = 20   # m en Web Mercator (19,95 m reales a 4° N)


def marco(ev):
    from pyproj import Transformer
    tr = Transformer.from_crs(4326, 3857, always_xy=True)
    o, s, e, n = EV[ev]["s2"]["box"]
    x0, y0 = tr.transform(o, s)
    x1, y1 = tr.transform(e, n)
    w, h = int((x1 - x0) / RES), int((y1 - y0) / RES)
    return tr, x0, y0 + h * RES, w, h   # esquina noroeste


def s2(ev):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT
    from scipy import ndimage
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1")
    c, B = EV[ev]["s2"], "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
    _, x0, y1, w, h = marco(ev)

    def banda(p, b):
        with rasterio.open(f"{B}/{p}{b}.tif") as src, WarpedVRT(src, crs="EPSG:3857", transform=from_origin(x0, y1, RES, RES), width=w, height=h, nodata=0,
                                                              resampling=Resampling.nearest if b == "SCL" else Resampling.bilinear) as v:
            return v.read(1)

    def escena(d):
        o = {}
        for q in c["cuadros"]:
            x = bajar(f"{B}/?list-type=2&prefix=sentinel-s2-l2a-cogs/18/N/{q}/{d[:4]}/{int(d[4:6])}/&delimiter=/").decode()
            ps = sorted(p for p in re.findall(r"<Prefix>([^<]*_L2A/)</Prefix>", x) if f"_{d}_" in p)
            for b in ("SCL", "B02", "B03", "B04", "B08", "B12") if ps else ():
                a = banda(ps[-1], b)
                o[b] = np.where(o[b] == 0, a, o[b]) if b in o else a
        return d, o
    with cf.ThreadPoolExecutor(8) as ex:
        S = dict(ex.map(escena, c["antes"] + c["despues"]))
    R = {}
    for lado in ("antes", "despues"):   # por píxel, la primera fecha de la lista sin nube
        out, ok = {b: np.zeros((h, w), "u2") for b in ("B02", "B03", "B04", "B08", "B12")}, np.zeros((h, w), bool)
        for d in c[lado]:
            m = np.isin(S[d]["SCL"], [2, 4, 5, 6, 7]) & (S[d]["B08"] > 0) & ~ndimage.binary_dilation(np.isin(S[d]["SCL"], [3, 8, 9, 10]), iterations=4) & ~ok
            for b in out:
                out[b][m] = S[d][b][m]
            ok |= m
            print("s2", lado, d, f"{ok.mean():.1%} visto")
        R[lado + "_ok"] = ok
        R.update({f"{lado}_{b}": v for b, v in out.items()})
    np.savez_compressed(ruta(ev, "s2.npz"), **R)


# ---------- armar ----------
def fwi(T, H, W, P):
    """Índices del sistema canadiense (Van Wagner 1987), con los factores de duración del día para el ecuador."""
    ff, dm, dc, out = 85., 6., 15., []
    for t, h, w, p in zip(T, H, W, P):
        h = min(h, 100.)
        mo = 147.2 * (101 - ff) / (59.5 + ff)
        if p > .5:
            r = p - .5
            mr = mo + 42.5 * r * math.exp(-100 / (251 - mo)) * (1 - math.exp(-6.93 / r)) + (.0015 * (mo - 150) ** 2 * math.sqrt(r) if mo > 150 else 0)
            mo = min(mr, 250.)
        ed = .942 * h ** .679 + 11 * math.exp((h - 100) / 10) + .18 * (21.1 - t) * (1 - math.exp(-.115 * h))
        ew = .618 * h ** .753 + 10 * math.exp((h - 100) / 10) + .18 * (21.1 - t) * (1 - math.exp(-.115 * h))
        x, u = (h / 100, ed) if mo > ed else ((100 - h) / 100, ew)
        if mo > ed or mo < ew:
            k = (.424 * (1 - x ** 1.7) + .0694 * math.sqrt(w) * (1 - x ** 8)) * .581 * math.exp(.0365 * t)
            mo = u + (mo - u) * 10 ** -k
        ff = 59.5 * (250 - mo) / (147.2 + mo)
        if p > 1.5:
            re_ = .92 * p - 1.27
            mm = 20 + math.exp(5.6348 - dm / 43.43)
            b = 100 / (.5 + .3 * dm) if dm <= 33 else 14 - 1.3 * math.log(dm) if dm <= 65 else 6.2 * math.log(dm) - 17.2
            dm = max(0., 244.72 - 43.43 * math.log(mm + 1000 * re_ / (48.77 + b * re_) - 20))
        dm += 1.894 * (max(t, -1.1) + 1.1) * (100 - h) * 9 * 1e-4
        if p > 2.8:
            dc = max(0., dc - 400 * math.log(1 + 3.937 * (.83 * p - 1.27) / (800 * math.exp(-dc / 400))))
        dc += .5 * max(0., .36 * (max(t, -2.8) + 2.8) + 1.4)
        m_ = 147.2 * (101 - ff) / (59.5 + ff)
        isi = .208 * math.exp(.05039 * w) * 91.9 * math.exp(-.1386 * m_) * (1 + m_ ** 5.31 / 4.93e7)
        bui = .8 * dm * dc / (dm + .4 * dc) if dm <= .4 * dc else dm - (1 - .8 * dc / (dm + .4 * dc)) * (.92 + (.0114 * dm) ** 1.7)
        bui = max(bui, 0.)
        fd = .626 * bui ** .809 + 2 if bui <= 80 else 1000 / (25 + 108.64 * math.exp(-.023 * bui))
        b = .1 * isi * fd
        out.append([round(x, 1) for x in (ff, dm, dc, isi, bui, math.exp(2.72 * (.434 * math.log(b)) ** .647) if b > 1 else b)])
    return out


def clima(ev, T0, n_min):
    E = {v: {int(k): x for k, x in d.items()} for v, d in json.load(open(ruta(ev, "era5.json"))).items()}
    H0 = dt.datetime(1900, 1, 1)
    h = lambda t: round((t + UTC5 - H0).total_seconds() / 3600)   # hora local → horas ERA5 (UTC desde 1900)
    es = lambda c: 6.112 * math.exp(17.67 * c / (c + 243.5))      # hPa (Bolton 1980)
    rh = lambda k: min(100., 100 * es(E["2d"][k] - 273.15) / es(E["2t"][k] - 273.15))
    lluvia = lambda k: 1000 * max(0., E["lsp"].get(k, 0) + E["cp"].get(k, 0))
    out = {"celda": [EV[ev]["era5"]["celda"][0], EV[ev]["era5"]["celda"][1] - 360], "h": []}
    for i in range(int(n_min // 60) + 1):
        k = h(T0 + dt.timedelta(hours=i))
        t, r, u, v = E["2t"][k] - 273.15, rh(k), E["10u"][k], E["10v"][k]
        # temperatura, humedad, viento km/h, dirección DE DONDE viene, ráfaga km/h, déficit de presión de vapor kPa, lluvia mm/h, suelo m³/m³
        out["h"].append([round(t, 1), round(r), round(3.6 * math.hypot(u, v), 1), round(math.degrees(math.atan2(-u, -v)) % 360),
                         round(3.6 * E["10fg"].get(k, math.nan), 1) if k in E["10fg"] else None, round(es(t) * (1 - r / 100) / 10, 2), round(lluvia(k), 2), round(E["swvl1"][k], 3)])
    d0 = dt.datetime.strptime(EV[ev]["era5"]["meses"][0] + "02", "%Y%m%d")
    dias = [d0 + dt.timedelta(days=i, hours=12) for i in range(((T0 + dt.timedelta(minutes=n_min)).date() - d0.date()).days + 1)]
    dias = [d for d in dias if h(d) in E["2t"]]
    P = [sum(lluvia(h(d) - j) for j in range(24)) for d in dias]
    I = fwi([E["2t"][h(d)] - 273.15 for d in dias], [rh(h(d)) for d in dias], [3.6 * math.hypot(E["10u"][h(d)], E["10v"][h(d)]) for d in dias], P)
    out["fwi"] = {f"{d:%Y-%m-%d}": x for d, x in zip(dias, I) if d.date() >= T0.date()}
    ant = [(d, p) for d, p in zip(dias, P) if d < T0 + dt.timedelta(hours=12)]
    out["lluvia30"] = round(sum(p for _, p in ant[-30:]), 1)
    out["secos"] = next((i for i, (_, p) in enumerate(reversed(ant)) if p >= 5), len(ant))   # días seguidos con menos de 5 mm
    return out


def altura(xs, ys, z=12):
    """Altura (m) de las teselas Terrarium (AWS, las mismas del mapa 3D) en puntos Web Mercator (x, y del mismo largo)."""
    from PIL import Image
    R = 20037508.342789244
    res = 2 * R / (256 * 2 ** z)
    px, py = (xs + R) / res - .5, (R - ys) / res - .5
    a0, a1, b0, b1 = int(px.min() // 256), int((px.max() + 2) // 256), int(py.min() // 256), int((py.max() + 2) // 256)
    M = np.zeros(((b1 - b0 + 1) * 256, (a1 - a0 + 1) * 256))
    for a in range(a0, a1 + 1):
        for b in range(b0, b1 + 1):
            t = np.asarray(Image.open(io.BytesIO(bajar(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{a}/{b}.png"))).convert("RGB")).astype(float)
            M[(b - b0) * 256:(b - b0 + 1) * 256, (a - a0) * 256:(a - a0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    from scipy import ndimage
    return ndimage.map_coordinates(M, [py - b0 * 256, px - a0 * 256], order=1)


def relieve(x0, y1, w, h, paso, z=12):
    X, Y = np.meshgrid(x0 + np.arange(w) * paso, y1 - np.arange(h) * paso)
    return altura(X.ravel(), Y.ravel(), z).reshape(h, w)


CLASES = {10: "Bosque y arbolado", 20: "Arbustos", 30: "Pastos", 40: "Cultivos", 50: "Construido", 60: "Suelo desnudo", 80: "Agua", 90: "Humedal"}


def cobertura(x0, y1, w, h):
    """ESA WorldCover 2021 (10 m) en la misma cuadrícula de 20 m."""
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT
    out = np.zeros((h, w), "u1")
    for t in ("N03W078", "N03W075"):
        with rasterio.open(f"https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif") as src, \
                WarpedVRT(src, crs="EPSG:3857", transform=from_origin(x0, y1, RES, RES), width=w, height=h, nodata=0) as v:
            a = v.read(1)
            out = np.where(out == 0, a, out)
    return out


def armar(ev):
    from PIL import Image
    from scipy import ndimage
    from scipy.spatial import cKDTree
    c, out = EV[ev], os.path.join(RAIZ, "data", "simulacion", ev)
    os.makedirs(out, exist_ok=True)
    T0, T1 = horas(ev)
    fin = (T1 - T0).total_seconds() / 60
    tr, x0, y1, w, h = marco(ev)
    S = np.load(ruta(ev, "s2.npz"))
    B = {k: S[k].astype("f4") for k in S.files if not k.endswith("_ok")}
    nd = lambda a, b: (a - b) / np.maximum(a + b, 1)
    d = np.where(S["antes_ok"] & S["despues_ok"], nd(B["antes_B08"], B["antes_B12"]) - nd(B["despues_B08"], B["despues_B12"]), np.nan)
    agua = (nd(B["antes_B03"], B["antes_B08"]) > 0) | (nd(B["despues_B03"], B["despues_B08"]) > 0)
    V = [[(dt.datetime.strptime(r[0], "%Y-%m-%dT%H:%M:%SZ") - UTC5 - T0).total_seconds() / 60, *tr.transform(r[2], r[1]), *r[1:]] for r in json.load(open(ruta(ev, "viirs.json")))]
    G = json.load(open(ruta(ev, "goes.json")))
    e0 = (T0 + UTC5 - dt.datetime(1970, 1, 1)).total_seconds() / 60
    Gf = [[r[0] - e0, *r[1:]] for r in G["f"]]
    k = math.cos(math.radians((c["zona"][1] + c["zona"][3]) / 2))      # metro real por metro Mercator
    pha = (RES * k) ** 2 / 1e4
    fi, co = lambda y: int((y1 - y) / RES), lambda x: int((x - x0) / RES)
    lejos = np.ones((h, w), bool)
    for r in V:
        i, j = fi(r[2]), co(r[1])
        lejos[max(0, i - 60):max(0, i + 60), max(0, j - 60):max(0, j + 60)] = False
    d -= float(np.nanmedian(d[lejos]))
    WC = cobertura(x0, y1, w, h)
    # cada píxel GOES (2 km) va a un solo incendio: el del foco VIIRS más cercano en espacio y tiempo (1 km = 10 h), a menos de 3,5 km
    VF = [(g, r) for g, (o, s, e, n) in c["fuegos"].items() for r in V if s <= r[3] <= n and o <= r[4] <= e]
    vx, vt, vg = np.array([r[1:3] for _, r in VF]) * k / 1000, np.array([r[0] for _, r in VF]), [g for g, _ in VF]
    GF = {g: {} for g in c["fuegos"]}
    for r in Gf:
        km = np.hypot(*(vx - np.array(tr.transform(r[2], r[1])) * k / 1000).T)
        j = int(np.argmin(np.where(km < 3.5, km + abs(vt - r[0]) / 600, 1e9)))
        if km[j] < 3.5:
            GF[vg[j]][r[0]] = GF[vg[j]].get(r[0], 0) + (r[3] or 0)
    fuegos = []
    for g, (o, s, e, n) in c["fuegos"].items():
        sel = sorted(r for r in V if s <= r[3] <= n and o <= r[4] <= e)
        # huella: dNBR ≥ 0,1 conectado con los focos; donde hubo nube, solo el píxel de 375 m del foco
        sem = np.zeros((h, w), bool)
        for r in sel:
            sem[fi(r[2]), co(r[1])] = True
        cerca = ndimage.distance_transform_edt(~sem) * RES * k
        lim = np.zeros((h, w), bool)
        a0, b0 = tr.transform(o, s)
        a1, b1 = tr.transform(e, n)
        lim[max(0, fi(b1)):fi(b0), max(0, co(a0)):co(a1)] = True
        m = ((ndimage.median_filter(np.nan_to_num(d), 5) >= .1) | (np.isnan(d) & (cerca < 190))) & ~agua & lim
        m = ndimage.binary_closing(m, iterations=2) & ~agua
        lb, nl = ndimage.label(m, np.ones((3, 3)))
        ok = np.zeros(nl + 1, bool)
        ok[np.unique(lb[ndimage.binary_dilation(sem, iterations=9)])] = True
        ok &= ndimage.sum(m, lb, range(nl + 1)) * pha >= 2
        ok[0] = False
        m = ok[lb]
        hl, hn = ndimage.label(ndimage.binary_fill_holes(m) & ~m & ~agua)
        m |= (hl > 0) & (ndimage.sum(hl > 0, hl, range(hn + 1))[hl] * pha < 1)
        # primer foco de cada sitio (dentro de la huella, desde que hay focos seguidos: huecos < 48 h)
        dm = ndimage.distance_transform_edt(~m) * RES * k
        sel = [r for r in sel if dm[fi(r[2]), co(r[1])] < 300]
        t = np.array([r[0] for r in sel])
        cortes = [i for i in range(1, len(t)) if t[i] - t[i - 1] > 2880]
        sel = sel[cortes[-1] if cortes and cortes[-1] < len(t) / 2 else 0:]
        X, t = np.array([r[1:3] for r in sel]), np.array([r[0] for r in sel])
        kp = []
        for i in range(len(t)):
            if not any(np.hypot(*(X[i] - X[j])) * k < 260 for j in kp):
                kp.append(i)
        ii, jj = np.nonzero(m)
        D, I = cKDTree(X[kp]).query(np.c_[x0 + (jj + .5) * RES, y1 - (ii + .5) * RES], k=min(5, len(kp)))
        pe = 1 / np.maximum(D * k, 20) ** 2
        F = np.zeros((h, w))
        F[ii, jj] = (pe * t[kp][I]).sum(1) / pe.sum(1)
        v = (ndimage.gaussian_filter(F, 3) / np.maximum(ndimage.gaussian_filter(m.astype(float), 3), 1e-9))[ii, jj]
        # ritmo entre pasos: energía radiada medida por GOES
        gm = GF[g]
        gt = np.array(sorted(gm))
        gv = np.array([gm[x] for x in gt])
        ps = [p for i, p in enumerate(np.unique(np.round(t)))]
        ps = np.array([p for i, p in enumerate(ps) if not i or p - ps[i - 1] > 12] + [t.max() + 1])
        ll = v.copy()
        # lo que ya ardía en el primer paso de VIIRS se quemó antes: desde el primer píxel GOES seguido (huecos < 2 h, máximo 12 h antes)
        a0 = ps[0]
        for x in gt[(gt < ps[0]) & (gt > ps[0] - 720)][::-1]:
            if a0 - x > 120:
                break
            a0 = x
        if a0 < ps[0] - 12:
            D, I = D.reshape(len(ii), -1)[:, 0], I.reshape(len(ii), -1)[:, 0]
            ya = (D * k < 260) & (t[kp][I] <= ps[0] + 12)
            v[ya] = a0 + 1 + (np.argsort(np.argsort(v[ya], kind="stable")) + .5) / max(1, ya.sum()) * (ps[0] - a0 - 1)
            ps = np.r_[a0, ps]
        for a, b in zip(ps[:-1], ps[1:]):
            q = (v > a) & (v <= b)
            if not q.any():
                continue
            u = np.empty(q.sum())
            u[np.argsort(v[q], kind="stable")] = (np.arange(q.sum()) + .5) / q.sum()
            en = (gt >= a) & (gt < b)
            if gv[en].sum() > 0:
                cs = np.cumsum(gv[en])
                xs = np.r_[a, np.repeat(gt[en], 2) + np.tile([0, 10], en.sum())]
                ys = np.r_[0, np.stack([np.r_[0, cs[:-1]], cs], 1).ravel()] / cs[-1] + np.linspace(0, 1e-6, 2 * len(cs) + 1)
                ll[q] = np.minimum(np.interp(u, ys / ys[-1], xs), b)
            else:
                ll[q] = a + u * (b - a)
        A = np.zeros((h, w), "u2")
        A[ii, jj] = np.clip(np.round(ll), 1, fin - 1)
        # recorte + PNG: R,G = minuto de llegada (0 = no se quemó), B = dNBR × 255
        r0, r1, c0, c1 = max(0, ii.min() - 12), min(h, ii.max() + 13), max(0, jj.min() - 12), min(w, jj.max() + 13)
        a = A[r0:r1, c0:c1]
        sv = (np.clip(np.nan_to_num(d[r0:r1, c0:c1], nan=.3), 0, 1) * 255).astype("u1")
        Image.fromarray(np.dstack([a >> 8, a & 255, np.where(a > 0, sv, 0)]).astype("u1")).save(os.path.join(out, f"llegada-{g}.png"), optimize=True)
        paso = 5
        mw, mh = -(-(c1 - c0) // paso) + 1, -(-(r1 - r0) // paso) + 1
        z = relieve(x0 + c0 * RES, y1 - r0 * RES, mw, mh, paso * RES)
        zi = np.round(np.clip(z, 0, 6000) * 8).astype("u2")
        Image.fromarray(np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")).save(os.path.join(out, f"relieve-{g}.png"), optimize=True)
        zf = ndimage.zoom(z, paso, order=1)[:r1 - r0, :c1 - c0]
        gy, gx = np.gradient(zf, RES * k)
        pen = np.degrees(np.arctan(np.hypot(gx, gy)))[a > 0]
        ha = float(m.sum() * pha)
        dd = d[m]
        dd = dd[np.isfinite(dd)]
        sev = [round(float(((dd >= x) & (dd < y)).mean() * ha)) for x, y in ((-9, .27), (.27, .44), (.44, .66), (.66, 9))]
        wc = WC[m]
        cob = sorted(((CLASES.get(int(x), "Otra"), round(float((wc == x).mean() * ha))) for x in np.unique(wc)), key=lambda q: -q[1])
        tt = np.sort(A[m])
        sup = [[int(x), round(float(np.searchsorted(tt, x, "right") * pha), 1)] for x in range(0, int(fin) + 1, 10)]
        sup = [p for i, p in enumerate(sup) if i in (0, len(sup) - 1) or not sup[i - 1][1] == p[1] == sup[i + 1][1]]
        fuegos.append(dict(id=g, ha=round(ha), esq=[x0 + c0 * RES, y1 - r0 * RES], w=c1 - c0, h=r1 - r0, res=RES, malla=[mw, mh, paso * RES],
                           pend=[round(float(np.median(pen))), round(float(np.percentile(pen, 90)))], sev=sev, cob=[q for q in cob if q[1] >= max(1, ha * .005)],
                           primera=round(min(r[0] for r in sel)), ultima=round(max(r[0] for r in sel)), n=len(sel),
                           frp=[[int(a), round(float(b))] for a, b in zip(gt, gv)], sup=sup))
        print("armar", ev, g, round(ha), "ha", len(sel), "focos", "severidad", sev, "pendiente", fuegos[-1]["pend"], cob[:4])
    # Sentinel-2 en color SWIR (B12, B8, B4): el terreno quemado se ve rojizo
    for lado in ("antes", "despues"):
        rgb = np.dstack([B[lado + "_B12"] / 4200, B[lado + "_B08"] / 4500, B[lado + "_B04"] / 3000])
        rgb = np.dstack([np.clip(rgb, 0, 1) ** .7 * 255, S[lado + "_ok"] * 255]).astype("u1")
        Image.fromarray(rgb, "RGBA").save(os.path.join(out, lado + ".webp"), quality=72, method=6)
    I = json.load(open(ruta(ev, "ideam.json")))
    for e in I.values():
        for v in ("temp", "hum", "vvel", "vdir", "lluvia"):
            e[v] = [[int((dt.datetime.fromisoformat(a) - T0).total_seconds() / 60), b] for a, b in e.get(v, []) if v != "lluvia" or b > 0]
            e[v] = [p for p in e[v] if -120 <= p[0] <= fin]
    from pyproj import Transformer
    inv = Transformer.from_crs(3857, 4326, always_xy=True)
    Vj, Gj = [r for r in V if 0 <= r[0] <= fin], [r for r in Gf if 0 <= r[0] <= fin]
    zv = altura(np.array([r[1] for r in Vj]), np.array([r[2] for r in Vj]))
    gx, gy = tr.transform([r[2] for r in Gj], [r[1] for r in Gj])
    zg = altura(np.array(gx), np.array(gy))
    # viirs: minuto, lat, lon, FRP MW, satélite, altura m · goes: minuto, lat, lon, FRP MW (null si NOAA no la calculó), altura m
    J = dict(t0=c["ini"], fin=int(fin), sat=c["goes"], s2={"o": list(inv.transform(x0, y1 - h * RES)) + list(inv.transform(x0 + w * RES, y1)), "antes": c["s2"]["antes"], "despues": c["s2"]["despues"]},
             fuegos=fuegos, viirs=[[round(r[0]), r[3], r[4], r[5], r[6], round(z)] for r, z in zip(Vj, zv)],
             goes=[[int(r[0]), r[1], r[2], r[3], round(z)] for r, z in zip(Gj, zg)], goes_img=G["imagenes"], clima=clima(ev, T0, fin), ideam=I)
    json.dump(J, open(os.path.join(out, "evento.json"), "w"), ensure_ascii=False, separators=(",", ":"), default=lambda v: v.item())


if __name__ == "__main__":
    ev, pasos = sys.argv[1], sys.argv[2:]
    if pasos[0] == "era5-archivo":
        era5_archivo(ev, *pasos[1:])
    else:
        for p in ["firms", "goes", "ideam", "era5", "s2", "armar"] if pasos == ["todo"] else pasos:
            {"firms": firms, "viirs-noaa": viirs_noaa, "goes": goes, "ideam": ideam, "era5": era5, "s2": s2, "armar": armar}[p](ev)
