#!/usr/bin/env python3
"""Lluvia y temperatura de cada día desde 1981, para la página 🎨 Visualización de datos (visualizacion.html).

  lluvia  CHIRPS v3.0 diario final, 0,05° (Climate Hazards Center, UCSB): satélite y pluviómetros. El total de cada cinco días se reparte
          entre los días con ERA5 («rnl»), por eso el mes es más seguro que un día suelto. Se lee solo el trozo del Tolima de cada
          archivo anual (NetCDF por HTTP, de a una petición y con pausas: el servidor contesta 429 si se le pide seguido).
  temp    ERA5-Land (ECMWF, Copernicus), 0,1°, por hora, copia abierta de Open-Meteo en AWS: media, máxima y mínima de cada día de
          Colombia (UTC-5).
  perales aeropuerto Perales de Ibagué (GHCN-Daily de NOAA, 1973 en adelante, con años sin datos): medido en tierra.

Los días que faltan quedan sin dato: nada se rellena. El promedio de un municipio pesa cada celda por la parte de su área que cae en él,
igual que tools/chirps_historico.py. Lo normal es el promedio 1991-2020 de cada día del año (xarray); el 29 de febrero, solo de los bisiestos.

Salida, data/visualizacion/ (.bin.gz = gzip de enteros de 16 bits little endian; -32768 = sin dato):
  indice.json                 fechas, cuadrículas, lugares, fuentes
  lugar/<clave>.bin.gz        4 planos de n días: lluvia (0,1 mm), media, máxima, mínima (0,1 °C)
  lluvia/<año>.bin.gz         días × filas × columnas (de sur a norte), 0,1 mm
  temp/<año>.bin.gz           3 planos (media, máxima, mínima) de días × filas × columnas, 0,1 °C
  normal.bin.gz               366 × celdas de lluvia (0,01 mm) y 3 × 366 × celdas de temperatura (0,01 °C)
  perales.bin.gz              4 planos como «lugar», desde 1973-01-01

Uso: python3 tools/visualizacion_datos.py lluvia temp arma [--todo]     (lo ya leído queda en VISUAL_TMP; en GitHub: visualizacion.yml)
Necesita numpy, xarray, h5netcdf, requests, omfiles, fsspec, s3fs y rasterio."""
import asyncio, calendar, csv, datetime as dt, gzip, io, json, multiprocessing, os, re, sys, time, unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import municipios, weights

RAIZ = Path(__file__).resolve().parent.parent
SAL = RAIZ / "data/visualizacion"
TMP = Path(os.environ.get("VISUAL_TMP", "/tmp/visualizacion"))
INI = dt.date(1981, 1, 1); D0 = (INI - dt.date(1970, 1, 1)).days
CAJA = (-76.15, 2.80, -74.35, 5.40)                 # O, S, E, N
NADA = -32768
PAUSA = float(os.environ.get("CHC_PAUSA", "6"))      # segundos entre peticiones al servidor del CHC
CHC = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/netcdf/byYear/"
ERA = "openmeteo/data/copernicus_era5_land/temperature_2m"
GHCN = "https://noaa-ghcn-pds.s3.amazonaws.com/csv/by_station/COM00080214.csv"
hoy = dt.datetime.now(dt.timezone.utc).date()
llano = lambda t: re.sub(r"[^a-z]+", "-", "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")).strip("-")


# ---------- lluvia: CHIRPS ----------
class Remoto(io.RawIOBase):
    """Un archivo del servidor del CHC, leído por trozos, de a una petición."""
    B = 1 << 20

    def __init__(self, url):
        import requests
        self.get, self.u, self.p, self.c = requests.get, url, 0, {}
        r = self.pide(0, 9); self.n = int(r.headers["content-range"].split("/")[1])

    def pide(self, a, b):
        w = 15
        for _ in range(40):
            try:
                r = self.get(self.u, timeout=90, headers={"Range": f"bytes={a}-{b}"})   # una conexión nueva cada vez: el servidor corta las que se quedan abiertas
                if r.status_code == 206 and len(r.content) == b - a + 1: time.sleep(PAUSA); return r
                if r.status_code == 404: raise FileNotFoundError(self.u)
                print("  otra vez", r.status_code, flush=True); time.sleep(w); w = min(90, w * 1.5)     # 429: más despacio
            except FileNotFoundError: raise
            except Exception as e: print("  otra vez", type(e).__name__, flush=True)  # noqa: BLE001 - cualquier fallo de red se intenta otra vez
            time.sleep(4)
        raise OSError("el servidor del CHC no contesta")

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.p
    def seek(self, o, w=0): self.p = o + (0, self.p, self.n)[w]; return self.p
    def readinto(self, b): d = self.read(len(b)); b[:len(d)] = d; return len(d)

    def read(self, n=-1):
        n = min(n if n >= 0 else self.n, self.n - self.p)
        if n <= 0: return b""
        a, z = self.p // self.B, (self.p + n - 1) // self.B; f = [k for k in range(a, z + 1) if k not in self.c]
        if f:
            d = self.pide(f[0] * self.B, min(self.n, (f[-1] + 1) * self.B) - 1).content
            for k in range(f[0], f[-1] + 1): self.c[k] = d[(k - f[0]) * self.B:(k - f[0] + 1) * self.B]
        o = b"".join(self.c[k] for k in range(a, z + 1))[self.p - a * self.B:][:n]; self.p += n; return o


def lluvia(todo):
    import xarray as xr
    (TMP / "chirps").mkdir(parents=True, exist_ok=True)
    for a in range(hoy.year, 1980, -1):
        p = TMP / f"chirps/{a}.npz"
        if p.exists() or (not todo and a < hoy.year - (hoy.month < 4)): continue
        try: f = Remoto(f"{CHC}chirps-v3.0.rnl.{a}.days_p05.nc")
        except FileNotFoundError: continue           # el año nuevo todavía no sale
        with xr.open_dataset(f, engine="h5netcdf") as d:
            q = d.precip.sel(latitude=slice(CAJA[1], CAJA[3]), longitude=slice(CAJA[0], CAJA[2])).load()
        np.savez_compressed(TMP / f"{a}.tmp.npz", v=q.values.astype("f4"), lat=q.latitude.values, lon=q.longitude.values, t=q.time.values.astype("datetime64[D]").astype(int))
        (TMP / f"{a}.tmp.npz").rename(p); print("lluvia", a, q.shape, flush=True)


# ---------- temperatura: ERA5-Land ----------
X0, X1 = round((CAJA[0] + 180) / .1), round((CAJA[2] + 180) / .1) + 1
Y0, Y1 = round((CAJA[1] + 90) / .1), round((CAJA[3] + 90) / .1) + 1
TLON, TLAT = np.arange(X0, X1) * .1 - 180, np.arange(Y0, Y1) * .1 - 90


async def lee_era(f):
    import fsspec, omfiles
    fs = fsspec.filesystem("s3", anon=True, asynchronous=True); ses = await fs.set_session()
    try:
        for i in range(4):
            try:
                r = await omfiles.OmFileReaderAsync.from_fsspec(fs, f"{ERA}/{f}.om")
                return await r.read_array((slice(Y0, Y1), slice(X0, X1), slice(None)))
            except Exception as e:  # noqa: BLE001
                if i == 3: raise
                print("otra vez", f, repr(e)[:120], flush=True); await asyncio.sleep(5 * (i + 1))
    finally: await ses.close()


def era(f):
    """Un archivo → días de Colombia: primer día, suma, máxima, mínima, horas (los días partidos se unen al armar)."""
    p = TMP / f"era/{f}.npz"
    if p.exists() and f.startswith("year"): return
    a = asyncio.run(lee_era(f)); k = int(f.split("_")[1])
    h = k * 504 if f.startswith("chunk") else (dt.date(k, 1, 1) - dt.date(1970, 1, 1)).days * 24
    d = (h - 5 + np.arange(a.shape[2])) // 24; n = int(d[-1] - d[0]) + 1; S, M, m, H = (np.zeros((n, *a.shape[:2]), "f4") for _ in range(4))
    for q in range(n):
        b = a[:, :, d == d[0] + q]; ok = ~np.isnan(b)
        S[q], H[q], M[q], m[q] = np.where(ok, b, 0).sum(2), ok.sum(2), np.where(ok, b, -99).max(2), np.where(ok, b, 99).min(2)
    np.savez_compressed(p, d0=d[0], S=S, M=M, m=m, H=H); print("temp", f, flush=True)


def temp(todo):
    import fsspec
    (TMP / "era").mkdir(parents=True, exist_ok=True)
    fs = fsspec.filesystem("s3", anon=True); hay = {Path(x).stem for x in fs.ls(ERA)}
    desde = 1981 if todo else hoy.year - (hoy.month < 4); ult = max(int(x[5:]) for x in hay if x.startswith("year_"))
    c0 = (dt.date(max(ult + 1, desde), 1, 1) - dt.date(1970, 1, 1)).days * 24 // 504
    A = [f"year_{a}" for a in range(desde, ult + 1) if f"year_{a}" in hay] + sorted(x for x in hay if x.startswith("chunk_") and int(x[6:]) >= c0)
    with ProcessPoolExecutor(4, mp_context=multiprocessing.get_context("spawn")) as ex: list(ex.map(era, A))


# ---------- armar ----------
def guarda(p, a):
    p.parent.mkdir(parents=True, exist_ok=True); b = np.ascontiguousarray(a, "<i2").tobytes()
    if p.exists() and gzip.decompress(p.read_bytes()) == b: return
    p.write_bytes(gzip.compress(b, 9, mtime=0))


abre = lambda p, forma: np.frombuffer(gzip.decompress(p.read_bytes()), "<i2").reshape(forma)
entero = lambda a, e: np.where(np.isnan(a), NADA, np.rint(np.nan_to_num(a) * e)).astype("i2")
real = lambda a: np.where(a == NADA, np.nan, a / 10)


def arma():
    import xarray as xr
    CLON, CLAT = np.arange(round((CAJA[0] + 180) / .05), round((CAJA[2] + 180) / .05)) * .05 - 180 + .025, np.arange(round((CAJA[1] + 60) / .05), round((CAJA[3] + 60) / .05)) * .05 - 60 + .025
    viejo = json.loads((SAL / "indice.json").read_text()) if (SAL / "indice.json").exists() else None
    n = (hoy - INI).days + 1; R = np.full((n, len(CLAT), len(CLON)), np.nan, "f4"); T = np.full((3, n, len(TLAT), len(TLON)), np.nan, "f4")
    i0 = lambda a: (dt.date(a, 1, 1) - INI).days
    if viejo:                                          # lo de los años ya publicados
        for a in range(1981, hoy.year + 1):
            for c, G, forma in (("lluvia", R[None], (-1, len(CLAT), len(CLON))), ("temp", T, (3, -1, len(TLAT), len(TLON)))):
                p = SAL / f"{c}/{a}.bin.gz"
                if p.exists():
                    v = real(abre(p, forma)); v = v[None] if c == "lluvia" else v; G[:, i0(a):i0(a) + v.shape[1]] = v
    for p in sorted((TMP / "chirps").glob("????.npz")):
        z = np.load(p); assert np.allclose(z["lat"], CLAT, atol=1e-3) and np.allclose(z["lon"], CLON, atol=1e-3)
        R[z["t"] - D0] = np.where(z["v"] < 0, np.nan, z["v"])
    A = {}                                             # días partidos entre dos archivos de ERA5-Land
    ult = max((int(p.stem[5:]) for p in (TMP / "era").glob("year_*.npz")), default=2021); corte = (dt.date(ult + 1, 1, 1) - dt.date(1970, 1, 1)).days
    for p in sorted((TMP / "era").glob("*.npz"), key=lambda p: (p.stem[0] == "c", p.stem)):
        z = np.load(p); d0, Z = int(z["d0"]), {k: z[k] for k in "SMmH"}
        for q in range(len(Z["S"])):
            d = d0 + q
            if (p.stem[0] == "c") == (d < corte): continue      # los «chunk» solo valen después del último año completo
            s, M, m, h = (Z[k][q] for k in "SMmH"); b = A.get(d)
            A[d] = (s, M, m, h) if b is None else (b[0] + s, np.maximum(b[1], M), np.minimum(b[2], m), b[3] + h)
    for d, (s, M, m, h) in A.items():
        if 0 <= d - D0 < n:
            ok = h >= 24 if d != corte - 1 else h >= 19        # el 31 dic del último año completo llega solo hasta las 19 h
            T[:, d - D0] = np.where(ok, [s / np.maximum(h, 1), M, m], T[:, d - D0])     # un día a medias no borra el ya publicado
    sirve = lambda G: int(np.nonzero(np.isfinite(G).any(axis=(-1, -2)))[0].max()) + 1
    nr, nt = sirve(R), sirve(T[0]); n = max(nr, nt); R, T = R[:n], T[:, :n]; fecha = lambda i: str(INI + dt.timedelta(i - 1))
    print("lluvia hasta", fecha(nr), "· temperatura hasta", fecha(nt), "· días sin dato", int(np.isnan(R[:nr]).all((1, 2)).sum()), int(np.isnan(T[0, :nt]).all((1, 2)).sum()))
    falta = [i for i in range(nr) if np.isnan(R[i]).all()]
    if len(falta) > 40: sys.exit(f"Faltan {len(falta)} días de lluvia: no se publica")

    W = {k: weights(CLON, CLAT, p) for k, p in municipios(RAIZ / "index.html").items()}; W = {"Tolima": np.minimum(sum(W.values()), 1), **W}
    V = {k: weights(TLON, TLAT, p) for k, p in municipios(RAIZ / "index.html").items()}; V = {"Tolima": np.minimum(sum(V.values()), 1), **V}
    media = lambda G, w: np.nansum(G * w, axis=(-1, -2)) / np.where(np.isfinite(G), w, 0).sum((-1, -2)).clip(1e-9) if w.any() else None
    vacio = np.isnan(R).all((1, 2)), np.isnan(T[0]).all((1, 2))
    for k in W:
        r = np.where(vacio[0], np.nan, media(R, W[k])); t = np.where(vacio[1], np.nan, media(T, V[k]))
        guarda(SAL / f"lugar/{llano(k)}.bin.gz", np.concatenate([entero(r, 10), *entero(t, 10)]))
    # en los mapas solo quedan las celdas del Tolima y dos alrededor, las que necesita el suavizado
    for G, w in ((R, W["Tolima"]), (T, V["Tolima"])):
        m = w > 0
        for _ in range(2): q = np.pad(m, 1); m = m | q[:-2, 1:-1] | q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]
        G[..., ~m] = np.nan
    for a in range(1981, (INI + dt.timedelta(n - 1)).year + 1):
        i, j = i0(a), i0(a + 1)
        if i < nr: guarda(SAL / f"lluvia/{a}.bin.gz", entero(R[i:min(j, nr)], 10))
        if i < nt: guarda(SAL / f"temp/{a}.bin.gz", entero(T[:, i:min(j, nt)], 10))

    # lo normal de cada día del año, 1991-2020 (clave mmdd: el 1 de marzo es siempre el mismo puesto)
    t = np.array([INI + dt.timedelta(i) for i in range(i0(1991), i0(2021))], "datetime64[ns]")
    ds = xr.Dataset({"r": (("t", "y", "x"), R[i0(1991):i0(2021)]), "T": (("v", "t", "b", "l"), T[:, i0(1991):i0(2021)])}, coords={"t": t})
    ds = ds.assign_coords(md=("t", (ds.t.dt.month * 100 + ds.t.dt.day).values)).groupby("md").mean("t")
    assert ds.sizes["md"] == 366
    guarda(SAL / "normal.bin.gz", np.concatenate([entero(ds.r.transpose("md", "y", "x").values, 100).ravel(), entero(ds["T"].transpose("v", "md", "b", "l").values, 100).ravel()]))

    pi, pn = dt.date(1973, 1, 1), 0
    try:
        import requests
        q = requests.get(GHCN, timeout=120); q.raise_for_status(); C = {"PRCP": 0, "TAVG": 1, "TMAX": 2, "TMIN": 3}; P = np.full((4, (hoy - pi).days + 1), NADA, "i2")
        for r in csv.DictReader(io.StringIO(q.text)):
            if r["ELEMENT"] in C and not r["Q_FLAG"]:
                j = (dt.datetime.strptime(r["DATE"], "%Y%m%d").date() - pi).days; P[C[r["ELEMENT"]], j] = int(r["DATA_VALUE"]); pn = max(pn, j + 1)
        guarda(SAL / "perales.bin.gz", P[:, :pn])
    except Exception as e:  # noqa: BLE001 - la estación puede faltar: queda la copia anterior
        print("perales:", e); pn = viejo["perales"]["n"] if viejo else 0
    pesos = lambda P: [[[int(i), round(float(w), 2)] for i, w in enumerate(P[k].ravel()) if w > 0] for k in W]     # celdas de cada lugar: el navegador promedia con los mismos pesos
    red = lambda v: [round(float(x), 3) for x in v]
    (SAL / "indice.json").write_text(json.dumps({"actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "inicio": str(INI), "n": n, "lluvia": {"fin": fecha(nr), "lon0": red(CLON)[0], "lat0": red(CLAT)[0], "paso": .05, "nx": len(CLON), "ny": len(CLAT), "pesos": pesos(W)},
        "temp": {"fin": fecha(nt), "lon0": red(TLON)[0], "lat0": red(TLAT)[0], "paso": .1, "nx": len(TLON), "ny": len(TLAT), "pesos": pesos(V)}, "perales": {"inicio": str(pi), "n": pn},
        "lugares": [[k, llano(k)] for k in W]}, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    A = sys.argv[1:]; todo = "--todo" in A or not (SAL / "indice.json").exists()
    if "lluvia" in A: lluvia(todo)
    if "temp" in A: temp(todo)
    if "arma" in A: arma()
