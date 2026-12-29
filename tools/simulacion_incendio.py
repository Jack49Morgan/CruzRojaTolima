#!/usr/bin/env python3
"""🔥 Simulación de incendios forestales reales (simulacion-incendio.html): baja los datos oficiales y arma cada evento.

Eventos (EV): natagaima-2024 (oriente del río Magdalena + cerro Pacandé, 10-22 sep 2024) y san-luis-2026 (San Luis y todos los
incendios del Tolima, 10 ago - 11 sep 2026). Solo se guarda lo que cae dentro del departamento.
Pasos (cada uno guarda su resultado en la carpeta de trabajo, CACHE=/tmp/simulacion por defecto):
  firms   focos VIIRS de 375 m (NOAA-20, NOAA-21, S-NPP) de NASA FIRMS, sin llave.
  viirs-noaa  respaldo del anterior: producto operacional de incendios activos de NOAA/NESDIS
          (VIIRS_EFIRE_VIIRSI_EDR), buckets abiertos noaa-nesdis-{n20,n21,snpp}-pds. Los pasos sobre el Tolima se hallan con
          el TLE de hoy y el ciclo exacto de 16 días de esos satélites (DESFASE: calibrado con la geolocalización).
  goes    focos GOES (ABI-L2-FDCF, disco completo cada 10 min, píxel de ~2 km): GOES-16 en 2024, GOES-19 en 2026.
  ideam   temperatura, humedad, viento y lluvia de estaciones IDEAM (datos.gov.co). OJO: datos.gov.co no tiene 1-11 ago 2026
          para el Tolima, y en 2024 varias estaciones (Nataima, Chaparral, Ibagué) traen la hora corrida 5 h: no se usan.
  era5    ERA5 (ECMWF/Copernicus, espejo NSF NCAR en AWS) por hora en la celda del incendio, desde el 1 de junio.
  era5-malla  ERA5 en los nodos de 0,25° del Tolima (viento, temperatura, punto de rocío, nubes): entrada de WindNinja y clima en
          cualquier punto. El espejo de NCAR no tiene la lluvia de septiembre de 2026: ese mes usa el promedio de las estaciones.
  viento  WindNinja 4.0 (US Forest Service, conservación de masa + vientos diurnos de ladera) con ERA5 de entrada, sobre
          Copernicus GLO-30. Variables: WINDNINJA = ejecutable, WINDNINJA_DATA = su carpeta data, HILOS. Se compila como en
          .github/workflows/viento-terreno.yml. Cada hora queda guardada: si se corta, sigue donde iba.
  s2c     (sin recuadros fijos) dNBR de cada incendio = focos VIIRS encadenados a menos de 1 km, con la fecha de cada sitio.
  s2t     antes y después de todo el Tolima a 60 m.
  s2      Sentinel-2 L2A (sentinel-cogs): compuestos sin nubes antes y después, y dNBR (Key & Benson 2006).
  armar   data/simulacion/<evento>/{evento.json, llegada.webp, relieve.webp, clima.webp, viento-<malla>-<día>.webp, antes.webp, despues.webp}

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
import concurrent.futures as cf, csv, datetime as dt, io, json, math, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request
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
        viento={"zona": (-75.24, 3.41, -74.87, 3.74, 250, 400, 1), "tolima": (-76.13, 2.85, -74.45, 5.34, 1000, 2000, 3)},   # O, S, E, N, malla de WindNinja (m), malla guardada (m), cada cuántas horas
        fuegos={"oriente": (-75.075, 3.46, -74.91, 3.70), "pacande": (-75.20, 3.47, -75.11, 3.585)}),
    "san-luis-2026": dict(
        ini="2026-08-10T06:00", fin="2026-09-12T00:00", goes="goes19",
        zona=(-76.13, 2.85, -74.45, 5.34),                     # todo el departamento
        era5=dict(celda=(4.25, 285.0), meses=["202606", "202607", "202608", "202609"]),
        ideam=["0021185080", "0021185030", "0021185090"],
        viento={"zona": (-75.25, 3.99, -74.93, 4.35, 250, 400, 1), "tolima": (-76.13, 2.85, -74.45, 5.34, 1000, 2000, 3)},
        ),   # sin recuadros: cada incendio del Tolima se arma con sus focos (complejos) y lleva el nombre de su vereda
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


def en_tolima(la, lo):
    """¿Está dentro del departamento? (límite de limites-tolima.js)"""
    global TOL
    if "TOL" not in globals():
        t = open(os.path.join(RAIZ, "limites-tolima.js"), encoding="utf8").read()
        TOL = [r for g in json.loads(t[t.index("=") + 1:].strip().rstrip(";")) for r in g]
    c = False
    for r in TOL:
        for (y1, x1), (y0, x0) in zip(r, r[-1:] + r[:-1]):
            if (y1 > la) != (y0 > la) and lo < (x0 - x1) * (la - y1) / (y0 - y1) + x1:
                c = not c
    return c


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
    # FIRMS responde en cuadros de hasta 1° de lado: la zona se cubre con varios
    nx, ny = max(1, math.ceil((e - o) / .98)), max(1, math.ceil((n - s) / .98))
    r = max((e - o) / nx, (n - s) / ny) / 2 + .005
    cs = [(o + (i + .5) * (e - o) / nx, s + (j + .5) * (n - s) / ny) for i in range(nx) for j in range(ny)]
    ds = [a.date() + dt.timedelta(days=i) for i in range(-1, (b.date() - a.date()).days + 2)]

    def q(z):
        sat, d, c = z
        for v in ("SP", "NRT"):
            t = bajar(f"https://firms.modaps.eosdis.nasa.gov/api/identify/csv/VIIRS_{sat}_{v}/{FIRMS[sat][0]}/{d}..{d}/{c[0]:.4f},{c[1]:.4f},{r:.3f}", ok=(400,)).decode()
            f = list(csv.DictReader(io.StringIO(t))) if t.startswith("latitude") else []
            if f:
                return v, sat, f
        return "", sat, []
    R, V = set(), {}
    with cf.ThreadPoolExecutor(6) as ex:
        for v, sat, f in ex.map(q, [(x, d, c) for x in FIRMS for d in ds for c in cs]):
            for x in f:
                la, lo = float(x["latitude"]), float(x["longitude"])
                if s <= la <= n and o <= lo <= e and x.get("type", "0") in ("0", "") and en_tolima(la, lo):   # tipo 0 = fuego de vegetación (sin volcanes ni industria)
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


def era5_malla(ev):
    """Viento a 10 m, temperatura y nubes de ERA5 en cada nodo de 0,25° sobre el Tolima: la entrada de WindNinja."""
    a, b = horas(ev)
    ms = sorted({f"{a + UTC5 + dt.timedelta(days=i):%Y%m}" for i in range((b - a).days + 2)})
    js = [(v, k, ruta(ev, f"malla_{v}_{m}.npz")) for m in ms for v, c in (("10u", "128_165_10u"), ("10v", "128_166_10v"), ("2t", "128_167_2t"), ("2d", "128_168_2d"), ("tcc", "128_164_tcc"))
          for k in listar("nsf-ncar-era5", f"e5.oper.an.sfc/{m}/") if f".{c}." in k and k.endswith(".nc")]
    with cf.ThreadPoolExecutor(5) as ex:
        list(ex.map(lambda z: os.path.exists(z[2]) or subprocess.run([sys.executable, os.path.abspath(__file__), ev, "era5-malla-archivo", z[1], z[2]], check=True), js))
    print("era5-malla", ev, len(js), "archivos")


def era5_malla_archivo(ev, k, fn):
    import fsspec, h5py
    with fsspec.open(ERA + k, "rb", block_size=2 ** 20) as fh, h5py.File(fh, "r") as f:
        v = [x for x in f if f[x].ndim >= 3][0]
        la, lo = f["latitude"][:], f["longitude"][:]
        i, j = np.nonzero((la >= 2.5) & (la <= 5.75))[0], np.nonzero((lo >= 283.5) & (lo <= 286))[0]
        np.savez(fn, t=f["time"][:], la=la[i], lo=lo[j] - 360, d=f[v][:, i[0]:i[-1] + 1, j[0]:j[-1] + 1])


# ---------- viento sobre el terreno: WindNinja ----------
WN, WN_DATA = os.environ.get("WINDNINJA", "WindNinja_cli"), os.environ.get("WINDNINJA_DATA", "")
WESC = .15   # m/s por unidad en los archivos de viento


def viento(ev, dom):
    """WindNinja (US Forest Service, masa conservada con vientos diurnos de ladera) con el viento ERA5 de cada nodo como entrada.
    Guarda viento_<dom>.npz: u, v (m/s, hacia dónde sopla, 10 m sobre la vegetación) por hora en una malla Web Mercator."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.warp import reproject
    from pyproj import Transformer
    from scipy.interpolate import RegularGridInterpolator
    o, s, e, n, malla, sal, cada = EV[ev]["viento"][dom]
    tmp = ruta(ev, "wn_" + dom)
    os.makedirs(tmp, exist_ok=True)
    env = {**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", **({"WINDNINJA_DATA": WN_DATA} if WN_DATA else {})}
    dem = os.path.join(tmp, "dem.tif")
    if not os.path.exists(dem):   # Copernicus GLO-30 en UTM 18N, a un cuarto de la malla, con borde de sobra
        T = [f"/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/{x}/{x}.tif" for la in range(math.floor(s - .03), math.floor(n + .03) + 1) for lo in range(math.floor(o - .03), math.floor(e + .03) + 1)
             for x in [f"Copernicus_DSM_COG_10_N{la:02d}_00_W{-lo:03d}_00_DEM"]]
        subprocess.run(["gdalbuildvrt", "-q", os.path.join(tmp, "dem.vrt"), *T], check=True, env=env)
        subprocess.run(["gdalwarp", "-q", "-multi", "-t_srs", "EPSG:32618", "-tr", str(malla / 4), str(malla / 4), "-r", "average", "-te_srs", "EPSG:4326", "-te", str(o - .03), str(s - .03), str(e + .03), str(n + .03),
                        "-dstnodata", "-9999", os.path.join(tmp, "dem.vrt"), dem], check=True, env=env)
    with rasterio.open(dem) as d:
        b = d.bounds
    M = {}
    for v in ("10u", "10v", "2t", "tcc"):
        zs = [np.load(os.path.join(CACHE, ev, f)) for f in sorted(os.listdir(os.path.join(CACHE, ev))) if f.startswith(f"malla_{v}_")]
        M[v] = (np.concatenate([z["t"] for z in zs]), zs[0]["la"], zs[0]["lo"], np.concatenate([z["d"] for z in zs]))
    # rejilla de entrada (5 km, UTM) y de salida (Web Mercator)
    C = 5000
    ex, ny = np.arange(b.left - C, b.right + 2 * C, C), np.arange(b.top + C, b.bottom - 2 * C, -C)
    GX, GY = np.meshgrid(ex + C / 2, ny - C / 2)
    glo, gla = Transformer.from_crs(32618, 4326, always_xy=True).transform(GX, GY)
    tr = Transformer.from_crs(4326, 3857, always_xy=True)
    (X0, Y0), (X1, Y1) = tr.transform(o, s), tr.transform(e, n)
    W, H = int((X1 - X0) / sal), int((Y1 - Y0) / sal)
    T0, T1 = horas(ev)
    hs = [T0 + dt.timedelta(hours=i) for i in range(0, int((T1 - T0).total_seconds() // 3600) + 1, cada)]

    def corre(t):
        fn = os.path.join(tmp, f"{t:%Y%m%d%H}.npy")
        if os.path.exists(fn):
            return np.load(fn)
        k = round((t + UTC5 - dt.datetime(1900, 1, 1)).total_seconds() / 3600)
        g = {}
        for v, (tt, la, lo, d) in M.items():
            g[v] = RegularGridInterpolator((la[::-1], lo), d[int(np.nonzero(tt == k)[0][0])][::-1], bounds_error=False, fill_value=None)((gla, glo))
        od = os.path.join(tmp, f"r{t:%Y%m%d%H}")
        os.makedirs(od, exist_ok=True)
        prj = rasterio.crs.CRS.from_epsg(32618).to_wkt(version="WKT1_ESRI")
        for nom, a in (("vel", np.maximum(np.hypot(g["10u"], g["10v"]), .2)), ("dir", np.degrees(np.arctan2(-g["10u"], -g["10v"])) % 360)):
            with open(os.path.join(od, nom + ".asc"), "w") as f:
                f.write(f"ncols {GX.shape[1]}\nnrows {GX.shape[0]}\nxllcorner {ex[0]}\nyllcorner {ny[-1] - C}\ncellsize {C}\nNODATA_value -9999\n")
                np.savetxt(f, a, fmt="%.2f")
            open(os.path.join(od, nom + ".prj"), "w").write(prj)
        r = subprocess.run([WN, "--num_threads", "1", "--elevation_file", dem, "--initialization_method", "griddedInitialization", "--input_speed_grid", os.path.join(od, "vel.asc"), "--input_dir_grid", os.path.join(od, "dir.asc"),
                            "--input_speed_units", "mps", "--output_speed_units", "mps", "--time_zone", "America/Bogota", "--input_wind_height", "10", "--units_input_wind_height", "m", "--output_wind_height", "10",
                            "--units_output_wind_height", "m", "--vegetation", "brush", "--diurnal_winds", "true", "--year", str(t.year), "--month", str(t.month), "--day", str(t.day), "--hour", str(t.hour), "--minute", "0",
                            "--uni_air_temp", f"{g['2t'].mean() - 273.15:.1f}", "--air_temp_units", "C", "--uni_cloud_cover", f"{100 * min(1, max(0, g['tcc'].mean())):.0f}", "--cloud_cover_units", "percent",
                            "--mesh_resolution", str(malla), "--units_mesh_resolution", "m", "--write_ascii_output", "true", "--ascii_out_uv", "true", "--output_path", od], capture_output=True, text=True, env=env)
        us = [f for f in os.listdir(od) if f.endswith("_u.asc")]
        if not us:
            raise RuntimeError(f"WindNinja {t}: {(r.stdout + r.stderr)[-600:]}")
        out = np.zeros((2, H, W), "f4")
        for i, q in enumerate(("_u.asc", "_v.asc")):
            with rasterio.open(os.path.join(od, us[0].replace("_u.asc", q))) as d:
                reproject(d.read(1), out[i], src_transform=d.transform, src_crs="EPSG:32618", src_nodata=-9999, dst_transform=from_origin(X0, Y0 + H * sal, sal, sal), dst_crs="EPSG:3857", resampling=Resampling.bilinear)
        np.save(fn, out)
        shutil.rmtree(od)
        return out
    with cf.ThreadPoolExecutor(int(os.environ.get("HILOS", "4"))) as ex_:
        R = np.stack(list(ex_.map(corre, hs)))
    np.savez_compressed(ruta(ev, f"viento_{dom}.npz"), uv=R, marco=[X0, Y0 + H * sal, W, H, sal, cada])
    print("viento", ev, dom, R.shape, "vel. media", round(float(np.hypot(R[:, 0], R[:, 1]).mean()), 2), "m/s")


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


def complejos(V, km=1.0, minimo=3):
    """Focos VIIRS encadenados a menos de `km` = un incendio (la regla de Monitoreo de incendios). V: [min, x, y, ...] en metros reales."""
    from scipy.spatial import cKDTree
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    P = np.array([r[1:3] for r in V])
    q = cKDTree(P).query_pairs(km * 1000, output_type="ndarray")
    _, g = connected_components(coo_matrix((np.ones(len(q)), (q[:, 0], q[:, 1])), shape=(len(P), len(P))), directed=False)
    out = [[V[i] for i in np.nonzero(g == j)[0]] for j in np.unique(g)]
    return sorted((c for c in out if len(c) >= minimo), key=lambda c: -len(c))


def focos_m(ev):
    """Focos VIIRS del evento: [minuto desde t0, x, y (Web Mercator), lat, lon, FRP, satélite]."""
    from pyproj import Transformer
    tr = Transformer.from_crs(4326, 3857, always_xy=True)
    T0 = horas(ev)[0]
    return [[(dt.datetime.strptime(r[0], "%Y-%m-%dT%H:%M:%SZ") - UTC5 - T0).total_seconds() / 60, *tr.transform(r[2], r[1]), *r[1:]] for r in json.load(open(ruta(ev, "viirs.json")))]


def cuadros_mgrs(lons, lats):
    """Cuadros Sentinel-2 (zona 18N) que contienen esos puntos."""
    from pyproj import Transformer
    e, n = Transformer.from_crs(4326, 32618, always_xy=True).transform(lons, lats)
    return sorted({"STUVWXYZ"[int(a // 1e5) - 1] + "ABCDEFGHJKLMNPQRSTUV"[(int(b // 1e5) + 5) % 20] for a, b in zip(e, n)})


S2B = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"


def s2_fechas(q, a, b):
    """{fecha: carpeta} de las escenas L2A del cuadro q entre dos días."""
    out = {}
    for m in sorted({(d.year, d.month) for d in (a + dt.timedelta(days=i) for i in range((b - a).days + 1))}):
        x = bajar(f"{S2B}/?list-type=2&prefix=sentinel-s2-l2a-cogs/18/N/{q}/{m[0]}/{m[1]}/&delimiter=/").decode()
        for p in re.findall(r"<Prefix>([^<]*_L2A/)</Prefix>", x):
            d = dt.datetime.strptime(p.split("_")[2], "%Y%m%d").date()
            if a <= d <= b:
                out[d] = max(p, out.get(d, ""))
    return out


def s2_banda(p, b, x0, y1, w, h, res=20):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT
    for i in range(4):
        try:
            with rasterio.open(f"{S2B}/{p}{b}.tif") as src, WarpedVRT(src, crs="EPSG:3857", transform=from_origin(x0, y1, res, res), width=w, height=h, nodata=0,
                                                                  resampling=Resampling.nearest if b == "SCL" else Resampling.bilinear) as v:
                return v.read(1)
        except Exception:  # noqa: BLE001
            if i == 3:
                raise
            time.sleep(2 + 2 * i)


MARGEN = 3   # días entre la imagen y el primer o el último foco


def s2_complejos(ev):
    """dNBR de cada incendio con la fecha que le toca a cada píxel: antes = última escena sin nube antes del primer foco cercano;
    después = primera escena sin nube tras el último foco de ese sitio (hasta 45 días)."""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1")
    T0 = horas(ev)[0]
    V = focos_m(ev)
    FE = {}
    dia = lambda m: (T0 + dt.timedelta(minutes=m)).date()
    for j, c in enumerate(complejos(V)):
        fn = ruta(ev, f"s2c_{j}.npz")
        X = np.array([r[1:3] for r in c])
        x0, y1 = math.floor(X[:, 0].min() / RES - 60) * RES, math.ceil(X[:, 1].max() / RES + 60) * RES
        w, h = int((X[:, 0].max() - x0) / RES + 60), int((y1 - X[:, 1].min()) / RES + 60)
        t = np.array([r[0] for r in c])
        clave = f"m{MARGEN}_{len(c)}_{x0}_{y1}_{w}_{h}"
        if os.path.exists(fn) and str(np.load(fn)["clave"]) == clave:
            continue
        # primer y último foco de cada sitio (500 m, huecos < 5 días)
        T = cKDTree(X)
        ini, ult = t.copy(), t.copy()
        for i, vs in enumerate(T.query_ball_point(X, 500)):
            tv = np.sort(t[vs])
            ini[i] = tv[0]
            u = tv[0]
            for q in tv:
                if q - u < 7200:
                    u = q
            ult[i] = u
        ii, jj = np.mgrid[0:h, 0:w]
        _, k = T.query(np.c_[x0 + (jj.ravel() + .5) * RES, y1 - (ii.ravel() + .5) * RES], workers=2)
        d0 = np.array([dia(m).toordinal() for m in ini])[k].reshape(h, w)
        d1 = np.array([dia(m).toordinal() for m in ult])[k].reshape(h, w)
        a, b = dt.date.fromordinal(int(d0.min()) - 50), dt.date.fromordinal(int(d1.max()) + 45)
        lo, la = [min(r[4] for r in c), max(r[4] for r in c)], [min(r[3] for r in c), max(r[3] for r in c)]
        E = {}
        for q in cuadros_mgrs([lo[0], lo[0], lo[1], lo[1]], [la[0], la[1], la[0], la[1]]):
            if q not in FE:
                FE[q] = s2_fechas(q, T0.date() - dt.timedelta(days=60), horas(ev)[1].date() + dt.timedelta(days=60))
            for d, p in FE[q].items():
                if a <= d <= b:
                    E.setdefault(d, []).append(p)
        with cf.ThreadPoolExecutor(24) as ex:
            js = [(d, p) for d in sorted(E) for p in E[d]]
            L = {}
            for (d, _), z in zip(js, ex.map(lambda z: s2_banda(z[1], "SCL", x0, y1, w, h), js)):
                L[d] = np.where(L[d] == 0, z, L[d]) if d in L else z
            claro = {d: np.isin(z, [2, 4, 5, 6, 7]) & ~ndimage.binary_dilation(np.isin(z, [3, 8, 9, 10]), iterations=4) for d, z in L.items()}
            pre, pos = np.zeros((h, w), "i4"), np.zeros((h, w), "i4")
            for d in sorted(claro):   # antes: la última, con margen (VIIRS no ve el fuego chico ni el de entre pasos)
                o = d.toordinal()
                pre[claro[d] & (o <= d0 - MARGEN)] = o
            for d in sorted(claro, reverse=True):
                o = d.toordinal()
                pos[claro[d] & (o >= d1 + MARGEN) & (o <= d1 + 45)] = o
            usa = [o for o in np.unique(np.r_[pre.ravel(), pos.ravel()]) if o]
            js = [(o, p, b) for o in usa for p in E[dt.date.fromordinal(int(o))] for b in ("B03", "B08", "B12")]
            B = {}
            for (o, _, b_), z in zip(js, ex.map(lambda z: s2_banda(z[1], z[2], x0, y1, w, h), js)):
                B[o, b_] = np.where(B[o, b_] == 0, z, B[o, b_]) if (o, b_) in B else z
        out = {}
        for n, D in (("antes", pre), ("despues", pos)):
            for b_ in ("B03", "B08", "B12"):
                A = np.zeros((h, w), "u2")
                for o in np.unique(D):
                    if o:
                        A[D == o] = B[o, b_][D == o]
                out[f"{n}_{b_}"] = A
        np.savez_compressed(fn, clave=clave, marco=[x0, y1, w, h], pre=pre, pos=pos, **out)
        print("s2c", j, len(c), "focos", f"{w}x{h}", len(L), "escenas", f"visto {((pre > 0) & (pos > 0)).mean():.0%}", flush=True)


def s2_tolima(ev, res=60):
    """Antes y después en color infrarrojo (B12, B8, B4) de todo el departamento, a 60 m, recortado al límite."""
    from PIL import Image, ImageDraw
    from pyproj import Transformer
    from scipy import ndimage
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1")
    tr = Transformer.from_crs(4326, 3857, always_xy=True)
    en_tolima(0, 0)
    P = [[tr.transform(lo, la) for la, lo in q] for q in TOL]
    xs, ys = [p[0] for q in P for p in q], [p[1] for q in P for p in q]
    x0, y1 = min(xs), max(ys)
    w, h = int((max(xs) - x0) / res) + 1, int((y1 - min(ys)) / res) + 1
    m = Image.new("L", (w, h))
    for q in P:
        ImageDraw.Draw(m).polygon([((x - x0) / res, (y1 - y) / res) for x, y in q], fill=255)
    m = np.asarray(m)
    T0, T1 = (d.date() for d in horas(ev))
    qs = sorted({q for la in np.arange(2.9, 5.35, .2) for lo in np.arange(-76.1, -74.4, .2) if en_tolima(la, lo) for q in cuadros_mgrs([lo], [la])})
    out = os.path.join(RAIZ, "data", "simulacion", ev)
    for lado, a, b in (("antes", T0 - dt.timedelta(days=50), T0), ("despues", T1, T1 + dt.timedelta(days=50))):
        A, ok = np.zeros((3, h, w), "u2"), m == 0
        F = {}
        for q in qs:
            for d, p in s2_fechas(q, a, b).items():
                F.setdefault(d, []).append(p)
        with cf.ThreadPoolExecutor(8) as ex:
            for d in sorted(F, reverse=lado == "antes"):
                if ok.mean() > .995:
                    break
                L = {}
                js = [(p, b_) for p in F[d] for b_ in ("SCL", "B12", "B08", "B04")]
                for (_, b_), z in zip(js, ex.map(lambda z: s2_banda(z[0], z[1], x0, y1, w, h, res), js)):
                    L[b_] = np.maximum(L[b_], z) if b_ in L else z
                c = np.isin(L["SCL"], [2, 4, 5, 6, 7]) & ~ndimage.binary_dilation(np.isin(L["SCL"], [3, 8, 9, 10]), iterations=2) & ~ok
                for i, b_ in enumerate(("B12", "B08", "B04")):
                    A[i][c] = L[b_][c]
                ok |= c
        rgb = np.clip(np.stack([A[0] / 4200, A[1] / 4500, A[2] / 3000], -1), 0, 1) ** .7 * 255
        Image.fromarray(np.dstack([rgb, np.where((A[1] > 0) & (m > 0), 255, 0)]).astype("u1"), "RGBA").save(os.path.join(out, lado + ".webp"), quality=60, method=6)
        print("s2t", lado, f"{ok.mean():.1%}", w, h, flush=True)
    json.dump([x0, y1, w * res, h * res], open(ruta(ev, "s2t.json"), "w"))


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
    # lluvia: ERA5; donde el espejo de NCAR no la tiene (desde el 1 sep 2026), promedio de las estaciones IDEAM del evento
    Li = {}
    for e in json.load(open(ruta(ev, "ideam.json"))).values():
        for a, b in e.get("lluvia", []):
            q = Li.setdefault(h(dt.datetime.fromisoformat(a)), {})
            q[e["n"]] = q.get(e["n"], 0) + b
    lluvia = lambda k: 1000 * max(0., E["lsp"][k] + E["cp"].get(k, 0)) if k in E["lsp"] else sum(Li[k].values()) / len(Li[k]) if k in Li else 0.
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
    """Altura (m) de las teselas del mapa 3D (data/relieve: IGAC, GEM-15 y Copernicus; fuera de ellas, Terrarium de AWS) en puntos Web Mercator (x, y del mismo largo)."""
    from PIL import Image
    R = 20037508.342789244
    res = 2 * R / (256 * 2 ** z)
    px, py = (xs + R) / res - .5, (R - ys) / res - .5
    a0, a1, b0, b1 = int(px.min() // 256), int((px.max() + 2) // 256), int(py.min() // 256), int((py.max() + 2) // 256)
    M = np.zeros(((b1 - b0 + 1) * 256, (a1 - a0 + 1) * 256))
    def uno(z_):
        a, b = z_
        f = os.path.join(RAIZ, "data", "relieve", str(z), str(a), f"{b}.webp")
        t = np.asarray(Image.open(f if os.path.exists(f) else io.BytesIO(bajar(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{a}/{b}.png"))).convert("RGB")).astype(float)
        M[(b - b0) * 256:(b - b0 + 1) * 256, (a - a0) * 256:(a - a0 + 1) * 256] = t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768
    usados = {(int(u // 256) + i, int(v // 256) + j) for u, v in zip(px, py) for i in (0, 1) for j in (0, 1) if i + j == 0 or (u % 256 > 254 and i) or (v % 256 > 254 and j)}   # solo teselas con puntos
    with cf.ThreadPoolExecutor(16) as ex:
        list(ex.map(uno, sorted(q for q in usados if a0 <= q[0] <= a1 and b0 <= q[1] <= b1)))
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


def nombres(pts):
    """Vereda y municipio (CRVeredas DANE 2024, veredas.js) de cada [lat, lon]."""
    js = ("const window={};" + open(os.path.join(RAIZ, "veredas.js"), encoding="utf8").read() +
          ";console.log(JSON.stringify(" + json.dumps(pts) + ".map(([a,b])=>{const v=window.incVeredaAt(a,b);return v?[v.name,v.mun]:null})))")
    return json.loads(subprocess.run(["node", "-"], input=js, capture_output=True, text=True, check=True).stdout)


def fuentes_cicatriz(ev, V):
    """Por cada incendio: (id, focos, x0, y1, w, h, dNBR, agua). Natagaima: recuadros fijos sobre un solo compuesto; San Luis y Tolima: focos encadenados."""
    nd = lambda a, b: (a.astype("f4") - b) / np.maximum(a.astype("f4") + b, 1)
    c = EV[ev]
    if "fuegos" in c:
        tr, x0, y1, w, h = marco(ev)
        S = np.load(ruta(ev, "s2.npz"))
        d = np.where(S["antes_ok"] & S["despues_ok"], nd(S["antes_B08"], S["antes_B12"]) - nd(S["despues_B08"], S["despues_B12"]), np.nan)
        agua = (nd(S["antes_B03"], S["antes_B08"]) > 0) | (nd(S["despues_B03"], S["despues_B08"]) > 0)
        for g, (o, s, e, n) in c["fuegos"].items():
            sel = sorted(r for r in V if s <= r[3] <= n and o <= r[4] <= e)
            lim = np.zeros((h, w), bool)
            (a0, b0), (a1, b1) = tr.transform(o, s), tr.transform(e, n)
            lim[max(0, int((y1 - b1) / RES)):int((y1 - b0) / RES), max(0, int((a0 - x0) / RES)):int((a1 - x0) / RES)] = True
            yield g, sel, x0, y1, w, h, d, agua, lim
    else:
        for j, sel in enumerate(complejos(V)):
            S = np.load(ruta(ev, f"s2c_{j}.npz"))
            x0, y1, w, h = (int(q) for q in S["marco"])
            d = np.where((S["pre"] > 0) & (S["pos"] > 0), nd(S["antes_B08"], S["antes_B12"]) - nd(S["despues_B08"], S["despues_B12"]), np.nan)
            agua = (nd(S["antes_B03"], S["antes_B08"]) > 0) | (nd(S["despues_B03"], S["despues_B08"]) > 0)
            yield f"f{j}", sorted(sel), x0, y1, w, h, d, agua, np.ones((h, w), bool)


def empacar(ims, ancho=2048):
    """Junta las imágenes en una sola (estantes por altura). Devuelve la imagen y la esquina de cada una."""
    x = y = alto = 0
    pos = {}
    for i in sorted(range(len(ims)), key=lambda i: -ims[i].shape[0]):
        h, w = ims[i].shape[:2]
        if x + w > ancho:
            x, y, alto = 0, y + alto + 1, 0
        pos[i] = [x, y]
        x, alto = x + w + 1, max(alto, h)
    W = max(p[0] + ims[i].shape[1] for i, p in pos.items())
    A = np.zeros((y + alto, W, 3), "u1")
    for i, (a, b) in pos.items():
        A[b:b + ims[i].shape[0], a:a + ims[i].shape[1]] = ims[i]
    return A, [pos[i] for i in range(len(ims))]


def guardar(a, fn):
    from PIL import Image
    Image.fromarray(a.astype("u1")).save(fn, lossless=True, quality=90, method=6, exact=True)


def armar_viento(ev, out, I):
    """Viento de WindNinja en imágenes de un día (R, G = u, v / WESC + 128; 24 h + la primera del día siguiente) y su comparación con las estaciones."""
    T0, T1 = horas(ev)
    D = {}
    for dom in EV[ev]["viento"]:
        Z = np.load(ruta(ev, f"viento_{dom}.npz"))
        uv, (X0, Y1, W, H, sal, cada) = Z["uv"], Z["marco"]
        por = int(24 / cada)
        nd = 0
        for i in range(0, len(uv) - 1, por):
            f = np.clip(np.round(uv[i:i + por + 1] / WESC) + 128, 0, 255)
            a = np.concatenate([np.dstack([q[0], q[1], np.zeros_like(q[0])]) for q in f])
            guardar(a, os.path.join(out, f"viento-{dom}-{nd}.webp"))
            nd += 1
        D[dom] = dict(esq=[float(X0), float(Y1)], w=int(W), h=int(H), res=int(sal), cada=int(cada) * 60, esc=WESC, malla=EV[ev]["viento"][dom][4], dias=nd)
        for e in I.values():   # estación dentro de la malla: velocidad y dirección medidas (promedio de la hora) contra el modelo
            from pyproj import Transformer
            x, y = Transformer.from_crs(4326, 3857, always_xy=True).transform(e["lon"], e["lat"])
            c, r = int((x - X0) / sal), int((Y1 - y) / sal)
            if not (0 <= c < W and 0 <= r < H) or "wn" in e:
                continue
            obs = {}
            for m, v in e["vvel"]:
                obs.setdefault(round(m / 60), []).append(v)
            p = [(float(np.mean(v)), float(np.hypot(*uv[k // int(cada), :, r, c]))) for k, v in obs.items() if k % int(cada) == 0 and 0 <= k // int(cada) < len(uv)]
            if len(p) > 48:
                p = np.array(p) * 3.6
                e["wn"] = dict(dom=dom, n=len(p), med=round(float(p[:, 0].mean()), 1), mod=round(float(p[:, 1].mean()), 1), err=round(float(abs(p[:, 0] - p[:, 1]).mean()), 1), r=round(float(np.corrcoef(p.T)[0, 1]), 2))
                print("viento contra IDEAM", ev, e["n"], e["wn"])
    return D


def armar_clima_malla(ev, out):
    """Temperatura (R, 0,2 °C), humedad relativa (G, %) y viento a 10 m (B, 0,1 m/s) de ERA5 en cada nodo de 0,25°: una fila por hora."""
    T0, T1 = horas(ev)
    M = {}
    for v in ("2t", "2d", "10u", "10v"):
        zs = [np.load(os.path.join(CACHE, ev, f)) for f in sorted(os.listdir(os.path.join(CACHE, ev))) if f.startswith(f"malla_{v}_")]
        M[v] = np.concatenate([z["d"] for z in zs]) - (273.15 if v[0] == "2" else 0)
        t, la, lo = np.concatenate([z["t"] for z in zs]), zs[0]["la"], zs[0]["lo"]
    k = int(np.nonzero(t == round((T0 + UTC5 - dt.datetime(1900, 1, 1)).total_seconds() / 3600))[0][0])
    n = int((T1 - T0).total_seconds() // 3600) + 1
    T, Td = M["2t"][k:k + n], M["2d"][k:k + n]
    es = lambda c: np.exp(17.67 * c / (c + 243.5))
    hr = np.clip(100 * es(Td) / es(T), 0, 100)
    f = lambda a: a.reshape(n, -1)
    guardar(np.dstack([np.clip(np.round(f(T) * 5), 0, 255), np.round(f(hr)), np.clip(np.round(10 * f(np.hypot(M["10u"], M["10v"])[k:k + n])), 0, 255)]), os.path.join(out, "clima.webp"))
    return dict(la=[float(x) for x in la], lo=[float(x) for x in lo], n=n)


def armar(ev):
    from PIL import Image, ImageDraw
    from pyproj import Transformer
    from scipy import ndimage
    from scipy.spatial import cKDTree
    c, out = EV[ev], os.path.join(RAIZ, "data", "simulacion", ev)
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if re.match(r"(llegada|relieve|viento)[-.]", f):
            os.remove(os.path.join(out, f))
    T0, T1 = horas(ev)
    fin = (T1 - T0).total_seconds() / 60
    tr = Transformer.from_crs(4326, 3857, always_xy=True)
    V = focos_m(ev)
    G = json.load(open(ruta(ev, "goes.json")))
    e0 = (T0 + UTC5 - dt.datetime(1970, 1, 1)).total_seconds() / 60
    Gf = [[r[0] - e0, *r[1:]] for r in G["f"]]
    k = math.cos(math.radians((c["zona"][1] + c["zona"][3]) / 2))      # metro real por metro Mercator
    pha = (RES * k) ** 2 / 1e4
    en_tolima(0, 0)
    TP = [[tr.transform(lo, la) for la, lo in q] for q in TOL]
    F = list(fuentes_cicatriz(ev, V))
    # cada píxel GOES (2 km) va a un solo incendio: el del foco VIIRS más cercano en espacio y tiempo (1 km = 10 h), a menos de 3,5 km
    VF = [(i, r) for i, f in enumerate(F) for r in f[1]]
    vx, vt, vg = np.array([r[1:3] for _, r in VF]) * k / 1000, np.array([r[0] for _, r in VF]), np.array([i for i, _ in VF])
    TV = cKDTree(vx)
    GF = [{} for _ in F]
    for r in Gf:
        p = np.array(tr.transform(r[2], r[1])) * k / 1000
        near = TV.query_ball_point(p, 3.5)
        if near:
            j = min(near, key=lambda j: math.dist(p, vx[j]) + abs(vt[j] - r[0]) / 600)
            if abs(vt[j] - r[0]) < 2880:
                g = GF[vg[j]]
                g[r[0]] = g.get(r[0], 0) + (r[3] or 0)
    fuegos, IA, IR, sin = [], [], [], 0

    def uno(z):
        i, (g, sel, x0, y1, w, h, d, agua, lim) = z
        fi, co = lambda y: int((y1 - y) / RES), lambda x: int((x - x0) / RES)
        tm = Image.new("L", (w, h))
        for q in TP:
            ImageDraw.Draw(tm).polygon([((x - x0) / RES, (y1 - y) / RES) for x, y in q], fill=1)
        lim = lim & (np.asarray(tm) > 0)
        lejos = np.ones((h, w), bool)
        for r in V:
            a, b = fi(r[2]), co(r[1])
            if -60 < a < h + 60 and -60 < b < w + 60:
                lejos[max(0, a - 50):max(0, a + 50), max(0, b - 50):max(0, b + 50)] = False
        d = d - float(np.nanmedian(d[lejos] if np.isfinite(d[lejos]).sum() > 2000 else d))
        # huella: dNBR ≥ 0,1 conectado con los focos; donde hubo nube, solo el píxel de 375 m del foco
        sem = np.zeros((h, w), bool)
        for r in sel:
            if 0 <= fi(r[2]) < h and 0 <= co(r[1]) < w:
                sem[fi(r[2]), co(r[1])] = True
        if not sem.any():
            return None
        cerca = ndimage.distance_transform_edt(~sem) * RES * k
        m = ((ndimage.median_filter(np.nan_to_num(d), 5) >= .1) | (np.isnan(d) & (cerca < 190))) & ~agua & lim & (cerca < 2500)
        m = ndimage.binary_closing(m, iterations=2) & ~agua & lim
        # manchas de 2 ha o más que tocan un foco (de cualquier incendio: una mancha puede repartirse entre dos)
        todos = sem.copy()
        for r in V:
            if 0 <= fi(r[2]) < h and 0 <= co(r[1]) < w:
                todos[fi(r[2]), co(r[1])] = True
        lb, nl = ndimage.label(m, np.ones((3, 3)))
        ok = np.zeros(nl + 1, bool)
        ok[np.unique(lb[ndimage.binary_dilation(sem if "fuegos" in c else todos, iterations=9)])] = True
        ok &= ndimage.sum(m, lb, range(nl + 1)) * pha >= 2
        ok[0] = False
        m = ok[lb]
        if "fuegos" not in c:   # el píxel es del incendio con el foco más cercano
            ii, jj = np.nonzero(m)
            if not len(ii):
                return None
            _, q = TV.query(np.c_[x0 + (jj + .5) * RES, y1 - (ii + .5) * RES] * k / 1000)
            m[ii[vg[q] != i], jj[vg[q] != i]] = False
        if not m.any():
            return None
        hl, hn = ndimage.label(ndimage.binary_fill_holes(m) & ~m & ~agua)
        m |= (hl > 0) & (ndimage.sum(hl > 0, hl, range(hn + 1))[hl] * pha < 1)
        # primer foco de cada sitio, desde que hay focos seguidos (Natagaima: huecos < 48 h)
        dm = ndimage.distance_transform_edt(~m) * RES * k
        sel = [r for r in sel if 0 <= fi(r[2]) < h and 0 <= co(r[1]) < w and dm[fi(r[2]), co(r[1])] < 300 and r[0] <= fin]
        if "fuegos" in c:
            t = np.array([r[0] for r in sel])
            cortes = [i for i in range(1, len(t)) if t[i] - t[i - 1] > 2880]
            sel = sel[cortes[-1] if cortes and cortes[-1] < len(t) / 2 else 0:]
        else:
            sel = [r for r in sel if r[0] >= 0]
        if not sel:
            return None
        X, t = np.array([r[1:3] for r in sel]), np.array([r[0] for r in sel])
        kp = []
        for a in range(len(t)):
            if not any(np.hypot(*(X[a] - X[j])) * k < 260 for j in kp):
                kp.append(a)
        ii, jj = np.nonzero(m)
        D, I = cKDTree(X[kp]).query(np.c_[x0 + (jj + .5) * RES, y1 - (ii + .5) * RES], k=min(5, len(kp)))
        D, I = D.reshape(len(ii), -1), I.reshape(len(ii), -1)
        ti = t[kp][I]
        pe = (abs(ti - ti[:, :1]) < 2880) / np.maximum(D * k, 20) ** 2      # solo se promedian focos de la misma oleada (48 h)
        v = (pe * ti).sum(1) / pe.sum(1)
        if "fuegos" in c or np.ptp(t) < 2880:
            Fz = np.zeros((h, w))
            Fz[ii, jj] = v
            v = (ndimage.gaussian_filter(Fz, 3) / np.maximum(ndimage.gaussian_filter(m.astype(float), 3), 1e-9))[ii, jj]
        # ritmo entre pasos: energía radiada medida por GOES
        gm = {x: y for x, y in GF[i].items() if x >= 0}
        gt = np.array(sorted(gm))
        gv = np.array([gm[x] for x in gt], float)
        ps = np.unique(np.round(t))
        ps = np.array([p for j, p in enumerate(ps) if not j or p - ps[j - 1] > 12] + [t.max() + 1])
        # lo que ya ardía en el primer paso de VIIRS se quemó antes: desde el primer píxel GOES seguido (huecos < 2 h, máximo 12 h antes)
        a0 = ps[0]
        for x in gt[(gt < ps[0]) & (gt > ps[0] - 720)][::-1]:
            if a0 - x > 120:
                break
            a0 = x
        a0 = min(a0, ps[0] - 13)      # sin GOES: el tiempo entre dos imágenes
        a0 = max(a0, 0)
        ya = (D[:, 0] * k < 260) & (t[kp][I[:, 0]] <= ps[0] + 12)
        if ya.any() and a0 < ps[0]:
            v[ya] = a0 + 1 + (np.argsort(np.argsort(v[ya], kind="stable")) + .5) / ya.sum() * (ps[0] - a0 - 1)
            ps = np.r_[a0, ps]
        ll = v.copy()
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
                ll[q] = b - (1 - u) * min(b - a, 720)      # sin GOES: ritmo constante, a lo sumo en las 12 h antes del paso
        A = np.zeros((h, w), "u2")
        A[ii, jj] = np.clip(np.round(ll), 1, fin - 1)
        # recorte: R,G = minuto de llegada (0 = no se quemó), B = dNBR × 255
        r0, r1, c0, c1 = max(0, ii.min() - 6), min(h, ii.max() + 7), max(0, jj.min() - 6), min(w, jj.max() + 7)
        a = A[r0:r1, c0:c1]
        sv = (np.clip(np.nan_to_num(d[r0:r1, c0:c1], nan=.3), 0, 1) * 255).astype("u1")
        paso = 5
        mw, mh = -(-(c1 - c0) // paso) + 1, -(-(r1 - r0) // paso) + 1
        zz = relieve(x0 + c0 * RES, y1 - r0 * RES, mw, mh, paso * RES)
        zi = np.round(np.clip(zz, 0, 6000) * 8).astype("u2")
        zf = ndimage.zoom(zz, paso, order=1)[:r1 - r0, :c1 - c0]
        gy, gx = np.gradient(zf, RES * k)
        pen = np.degrees(np.arctan(np.hypot(gx, gy)))[a > 0]
        ha = float(m.sum() * pha)
        dd = d[m]
        dd = dd[np.isfinite(dd)]
        sev = [round(float(((dd >= x) & (dd < y)).mean() * ha)) if len(dd) else 0 for x, y in ((-9, .27), (.27, .44), (.44, .66), (.66, 9))]
        wc = cobertura(x0 + c0 * RES, y1 - r0 * RES, c1 - c0, r1 - r0)[a > 0]
        cob = sorted(((CLASES.get(int(x), "Otra"), round(float((wc == x).mean() * ha))) for x in np.unique(wc)), key=lambda q: -q[1])
        tt = np.sort(A[m])
        sup = [[int(x), round(float(np.searchsorted(tt, x, "right") * pha), 1)] for x in range(0, int(fin) + 1, 10)]
        sup = [p for j, p in enumerate(sup) if j in (0, len(sup) - 1) or not sup[j - 1][1] == p[1] == sup[j + 1][1]]
        cen = min(((x, y) for x, y in X), key=lambda q: sum(math.dist(q, z) for z in X))      # foco más central
        inv = Transformer.from_crs(3857, 4326, always_xy=True)
        lo, la = inv.transform(*cen)
        J = dict(id=g, ha=round(ha), cen=[round(la, 4), round(lo, 4)], esq=[x0 + c0 * RES, y1 - r0 * RES], w=c1 - c0, h=r1 - r0, res=RES, malla=[mw, mh, paso * RES],
                 pend=[round(float(np.median(pen))), round(float(np.percentile(pen, 90)))], sev=sev, cob=[q for q in cob if q[1] >= max(1, ha * .005)],
                 primera=round(min(r[0] for r in sel)), ultima=round(max(r[0] for r in sel)), n=len(sel), frp=[[int(a), round(float(b))] for a, b in zip(gt, gv)], sup=sup)
        return J, np.dstack([a >> 8, a & 255, np.where(a > 0, sv, 0)]).astype("u1"), np.dstack([zi >> 8, zi & 255, zi * 0]).astype("u1")

    with cf.ThreadPoolExecutor(4) as ex:
        for z in ex.map(uno, enumerate(F)):
            if z is None:
                sin += 1
            else:
                fuegos.append(z[0]), IA.append(z[1]), IR.append(z[2])
    for f, q in zip(fuegos, nombres([f["cen"] for f in fuegos])):
        f["lug"] = q
    A, pa = empacar(IA)
    Z, pz = empacar(IR, 1024)
    for f, a, b in zip(fuegos, pa, pz):
        f["at"], f["zt"] = a, b
    guardar(A, os.path.join(out, "llegada.webp"))
    guardar(Z, os.path.join(out, "relieve.webp"))
    print("armar", ev, len(fuegos), "incendios con cicatriz,", sin, "sin cicatriz de 2 ha;", sum(f["ha"] for f in fuegos), "ha; atlas", A.shape, Z.shape)
    if "s2" in c:      # Sentinel-2 en color SWIR (B12, B8, B4): el terreno quemado se ve rojizo
        _, x0, y1, w, h = marco(ev)
        S = np.load(ruta(ev, "s2.npz"))
        for lado in ("antes", "despues"):
            rgb = np.dstack([S[lado + "_B12"] / 4200, S[lado + "_B08"] / 4500, S[lado + "_B04"] / 3000])
            rgb = np.dstack([np.clip(rgb, 0, 1) ** .7 * 255, S[lado + "_ok"] * 255]).astype("u1")
            Image.fromarray(rgb, "RGBA").save(os.path.join(out, lado + ".webp"), quality=72, method=6)
        ext, f1, f2 = [x0, y1, w * RES, h * RES], c["s2"]["antes"], c["s2"]["despues"]
    else:
        ext, f1, f2 = json.load(open(ruta(ev, "s2t.json"))), [], []
    I = json.load(open(ruta(ev, "ideam.json")))
    for e in I.values():
        for v in ("temp", "hum", "vvel", "vdir", "lluvia"):
            e[v] = [[int((dt.datetime.fromisoformat(a) - T0).total_seconds() / 60), b] for a, b in e.get(v, []) if v != "lluvia" or b > 0]
            e[v] = [p for p in e[v] if -120 <= p[0] <= fin]
    vi = armar_viento(ev, out, I)
    for e in I.values():
        for v in ("vvel", "vdir"):
            e[v] = [p for p in e[v] if p[0] % 60 == 0]
    inv = Transformer.from_crs(3857, 4326, always_xy=True)
    Vj, Gj = [r for r in V if 0 <= r[0] <= fin], [r for r in Gf if 0 <= r[0] <= fin and en_tolima(r[1], r[2])]
    zv = altura(np.array([r[1] for r in Vj]), np.array([r[2] for r in Vj]))
    gx, gy = tr.transform([r[2] for r in Gj], [r[1] for r in Gj])
    zg = altura(np.array(gx), np.array(gy))
    # viirs: minuto, lat, lon, FRP MW, satélite, altura m · goes: minuto, lat, lon, FRP MW (null si NOAA no la calculó), altura m
    J = dict(t0=c["ini"], fin=int(fin), sat=c["goes"], s2={"o": list(inv.transform(ext[0], ext[1] - ext[3])) + list(inv.transform(ext[0] + ext[2], ext[1])), "antes": f1, "despues": f2},
             fuegos=fuegos, sin=sin, viirs=[[round(r[0]), r[3], r[4], r[5], r[6], round(z)] for r, z in zip(Vj, zv)],
             goes=[[int(r[0]), r[1], r[2], r[3], round(z)] for r, z in zip(Gj, zg)], goes_img=G["imagenes"], clima=clima(ev, T0, fin), malla=armar_clima_malla(ev, out), viento=vi, ideam=I)
    json.dump(J, open(os.path.join(out, "evento.json"), "w"), ensure_ascii=False, separators=(",", ":"), default=lambda v: v.item())


if __name__ == "__main__":
    ev, pasos = sys.argv[1], sys.argv[2:]
    if pasos[0] == "era5-malla-archivo":
        era5_malla_archivo(ev, *pasos[1:])
    elif pasos[0] == "era5-archivo":
        era5_archivo(ev, *pasos[1:])
    else:
        for p in ["firms", "goes", "ideam", "era5", "era5-malla", "viento", *(["s2"] if "s2" in EV[ev] else ["s2c", "s2t"]), "armar"] if pasos == ["todo"] else pasos:
            {"firms": firms, "viirs-noaa": viirs_noaa, "goes": goes, "ideam": ideam, "era5": era5, "era5-malla": era5_malla, "s2": s2, "s2c": s2_complejos, "s2t": s2_tolima, "viento": lambda e: [viento(e, d) for d in EV[e]["viento"]], "armar": armar}[p](ev)
