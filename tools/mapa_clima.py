#!/usr/bin/env python3
"""Pronósticos y resúmenes mensuales para los «Mapas del clima» de 🎨 Visualización de datos.

  GFS     NOAA, unos 13 km        } copia abierta de Open-Meteo en AWS, por hora: temperatura, humedad y lluvia
  ECMWF   IFS, unos 9 km          }
  viento  GFS a 700 hPa (unos 3.100 m), 25 km
  lo normal   temperatura: ERA5-Land, 0,1°, 1991-2020 (media y tres armónicos por celda); lluvia: CHIRPS v3, 0,05°, 1991-2020 (±15 días)

Corrección. Los modelos no dan la misma temperatura que ERA5-Land en la misma montaña y pronostican mucha más lluvia que CHIRPS. A la
temperatura de cada celda se le resta la diferencia que han tenido desde 2023 en esa época del año (±30 días); la lluvia se multiplica
por la razón CHIRPS/modelo (±45 días, con 20 mm de amortiguación y entre 0,2 y 3). La humedad va tal como sale del modelo.
El viento cerca del suelo no se publica: frente a las estaciones del IDEAM no acertó (correlación de día a día de 0,2).

Un día es de medianoche a medianoche en Colombia (UTC-5) y solo vale con sus 24 horas. Nada se rellena.

Entrada, data/visualizacion/: region.npz (lo normal y la corrección), mapa-prueba.json (error medido en las pruebas)
Salida: mapa.json (corridas, días, cuadrículas y dónde está cada capa) y mapa.bin.gz (int16 little endian, -32768 = sin dato);
        mensual.json y mensual.bin.gz (promedio o total de cada mes completo desde 1981, de los archivos de tools/visualizacion_datos.py)

Uso: python3 tools/mapa_clima.py [normal] [correccion] [pronostico] [mensual] [--a carpeta]
  normal       una sola vez (lee 30 años)          correccion   una vez al mes
  pronostico   cada seis horas                     mensual      junto con el pronóstico (no lee nada de afuera)
Necesita numpy, omfiles, fsspec y s3fs."""
import asyncio, datetime as dt, gzip, json, sys, zlib
from pathlib import Path
import numpy as np

SAL = Path(__file__).resolve().parent.parent / "data/visualizacion"
OM = "openmeteo/data/"
EP = dt.date(1970, 1, 1)
LON0, LAT0, NX, NY = -77.6, 2.0, 47, 43                       # región, 0,1°: el Tolima y sus vecinos
LON, LAT = LON0 + np.arange(NX) * .1, LAT0 + np.arange(NY) * .1
EX, EY = round((LON0 + 180) * 10), round((LAT0 + 90) * 10)
GDX, GDY, GLAT = 360 / 3072, 179.82425 / 1535, -89.912125     # cuadrícula de GFS
GX, GY = int((LON0 + 180) / GDX), int((LAT0 - GLAT) / GDY)
GNX, GNY = int((LON[-1] + 180) / GDX) + 2 - GX, int((LAT[-1] - GLAT) / GDY) + 2 - GY
VX, VY, VNX, VNY = round((-77.75 + 180) * 4), round((1.75 + 90) * 4), 21, 19      # viento, 0,25°
ANTES, DESPUES = 3, 7
CORR = {"gfs": "correccion", "ifs": "correccion_ifs"}
NADA = -32768


def corre(f):
    async def todo():
        import fsspec
        fs = fsspec.filesystem("s3", anon=True, asynchronous=True, config_kwargs={"max_pool_connections": 64}); ses = await fs.set_session()
        try: return await f(fs)
        finally: await ses.close()
    return asyncio.run(todo())


async def lee(fs, ruta, y0, ny, x0, nx, ancho):
    """Un trozo de un archivo: filas × columnas × horas. Los archivos viejos vienen con filas y columnas en una sola dimensión."""
    import omfiles
    for i in range(4):
        try:
            r = await omfiles.OmFileReaderAsync.from_fsspec(fs, OM + ruta); s = r.shape
            if len(s) == 3:                               # por partes a la vez: es mucho más rápido
                T = range(0, s[2], 2016); Y = range(y0 - y0 % 6, y0 + ny, 6)
                q = await asyncio.gather(*[r.read_array((slice(max(a, y0), min(a + 6, y0 + ny)), slice(x0, x0 + nx), slice(t, min(t + 2016, s[2])))) for a in Y for t in T])
                return np.concatenate([np.concatenate(q[i * len(T):(i + 1) * len(T)], 2) for i in range(len(Y))])
            return np.stack(await asyncio.gather(*[r.read_array((slice(y * ancho + x0, y * ancho + x0 + nx), slice(None))) for y in range(y0, y0 + ny)]))
        except Exception as e:  # noqa: BLE001
            if i == 3: raise
            print("otra vez", ruta, repr(e)[:100], flush=True); await asyncio.sleep(4 * (i + 1))


async def varios(fs, rutas, *a, n=8):
    s = asyncio.Semaphore(n)
    async def uno(r):
        async with s: return await lee(fs, r, *a)
    return await asyncio.gather(*[uno(r) for r in rutas])


# cuadrícula de ECMWF (gaussiana reducida O1280): cada fila tiene distinto número de columnas; todo va en una sola dimensión, de norte a sur
OL = 1280; ODY = 180 / (2 * OL + .5); ofila = lambda y: 20 + y * 4 if y < OL else (2 * OL - y - 1) * 4 + 20
oini = lambda y: 2 * y * y + 18 * y if y < OL else 4 * OL * (OL + 9) - (2 * (2 * OL - y) ** 2 + 18 * (2 * OL - y)); olat = lambda y: (OL - y - 1) * ODY + ODY / 2
OY = [y for y in range(2 * OL) if LAT[0] - ODY <= olat(y) <= LAT[-1] + ODY]
def _tramo(y): d = 360 / ofila(y); a, z = int((LON[0] + 360) / d), int((LON[-1] + 360) / d) + 2; return oini(y) + a, oini(y) + z, np.arange(a, z) * d - 360
OF = [_tramo(y) for y in OY]


async def lee_ifs(fs, ruta):
    """Un archivo de ECMWF en las celdas de 0,1° de la región."""
    import omfiles
    for i in range(4):
        try:
            r = await omfiles.OmFileReaderAsync.from_fsspec(fs, OM + ruta); R = [x[0] for x in await asyncio.gather(*[r.read_array((slice(0, 1), slice(a, z), slice(None))) for a, z, _ in OF])]; break
        except Exception as e:  # noqa: BLE001
            if i == 3: raise
            print("otra vez", ruta, repr(e)[:100], flush=True); await asyncio.sleep(4 * (i + 1))
    Q = []
    for (_, _, lo), q in zip(OF, R):
        f = (LON - lo[0]) / (lo[1] - lo[0]); k = np.minimum(f.astype(int), len(lo) - 2); w = (f - k)[:, None]; Q.append(q[k] * (1 - w) + q[k + 1] * w)
    Q = np.array(Q); f = (olat(OY[0]) - LAT) / ODY; k = np.minimum(f.astype(int), len(OY) - 2); w = (f - k)[:, None, None]; return (Q[k] * (1 - w) + Q[k + 1] * w).astype("f4")


async def lee_gfs(fs, ruta): return a_01(await lee(fs, ruta, GY, GNY, GX, GNX, 3072)).astype("f4")


MOD = {"gfs": ("ncep_gfs013", 481, lee_gfs), "ifs": ("ecmwf_ifs", 504, lee_ifs)}
async def capa(fs, m, var, K, n=12):
    """Varios archivos de una variable: {primera hora: filas × columnas × horas}."""
    carpeta, largo, f = MOD[m]; s = asyncio.Semaphore(n)
    async def uno(k):
        async with s: return k * largo, await f(fs, f"{carpeta}/{var}/chunk_{k}.om")
    return dict(await asyncio.gather(*[uno(k) for k in K]))


TRES = lambda b: np.stack([b.mean(2), b.max(2), b.min(2)]).astype("f4")
def por_dia(H, f=TRES, corre_h=5):
    """{primera hora: horas} → {día de Colombia: f(sus 24 horas)}; une los días partidos entre dos archivos. En lluvia corre_h es 6: cada
    dato es lo que cayó en la hora anterior."""
    o = {}
    for h0 in sorted(H):
        a = H[h0]; z = H.get(h0 + a.shape[2]); a = a if z is None else np.concatenate([a, z[:, :, :30]], 2); d = (h0 - corre_h + np.arange(a.shape[2])) // 24
        for q in np.unique(d):
            b = a[:, :, d == q]
            if b.shape[2] == 24 and not np.isnan(b).all(): o[int(q)] = f(b)
    return o


def dias(h0, a):
    """Horas (desde 1970, UTC) → {día de Colombia: [media, máxima, mínima]}, solo días de 24 horas."""
    d = (h0 - 5 + np.arange(a.shape[2])) // 24; o = {}
    for q in np.unique(d):
        b = a[:, :, d == q]
        if b.shape[2] == 24 and not np.isnan(b).all():
            with np.errstate(all="ignore"): o[int(q)] = np.stack([b.mean(2), b.max(2), b.min(2)]).astype("f4")
    return o


def a_01(a):
    """GFS → celdas de 0,1°, bilineal."""
    fy, fx = (LAT - GLAT) / GDY - GY, (LON + 180) / GDX - GX; y, x = fy.astype(int), fx.astype(int); wy, wx = (fy - y)[:, None, None], (fx - x)[None, :, None]
    return (a[y][:, x] * (1 - wx) + a[y][:, x + 1] * wx) * (1 - wy) + (a[y + 1][:, x] * (1 - wx) + a[y + 1][:, x + 1] * wx) * wy


def angulo(n):
    d = EP + dt.timedelta(int(n)); return 2 * np.pi * (d.timetuple().tm_yday - .5) / (366 if d.year % 4 == 0 else 365)


def base(n):
    t = angulo(n); return np.array([1, *[f(k * t) for k in (1, 2, 3) for f in (np.cos, np.sin)]])


def normal():
    """1991-2020: mínimos cuadrados de media + 3 armónicos, sumando año por año."""
    async def f(fs):
        A = np.zeros((7, 7)); B = np.zeros((7, 3, NY, NX)); s = asyncio.Semaphore(4)
        async def uno(y):
            async with s: a = await lee(fs, f"copernicus_era5_land/temperature_2m/year_{y}.om", EY, NY, EX, NX, 3600)
            for n, v in dias((dt.date(y, 1, 1) - EP).days * 24, a).items():
                b = base(n); A[:] += np.outer(b, b); B[:] += b[:, None, None, None] * v
            print("normal", y, flush=True)
        await asyncio.gather(*[uno(y) for y in range(1991, 2021)]); return np.linalg.solve(A, B.reshape(7, -1)).reshape(B.shape)
    return corre(f).astype("f4")


def historia(m):
    """Los días de un modelo desde 2023: temperatura {día: [media, máxima, mínima]} y lluvia {día: mm}."""
    c, largo, _ = MOD[m]; c0 = (dt.date(2023, 6, 1) - EP).days * 24 // largo
    async def f(fs):
        import fsspec
        o = []
        for v in ("temperature_2m", "precipitation"):
            K = sorted(int(Path(x).stem[6:]) for x in fsspec.filesystem("s3", anon=True).ls(f"{OM}{c}/{v}") if "chunk_" in x); o.append(await capa(fs, m, v, [k for k in K if k >= c0]))
        return o
    t, l = corre(f); print("historia", m, flush=True); return por_dia(t), por_dia(l, lambda b: np.nansum(b, 2), 6)


def era5():
    """ERA5-Land desde 2023, los mismos días."""
    async def f(fs):
        import fsspec
        E = "copernicus_era5_land/temperature_2m"; he = {Path(x).stem for x in fsspec.filesystem("s3", anon=True).ls(OM + E)}; A = sorted(x for x in he if x.startswith("year") and int(x[5:]) >= 2023)
        c0 = (dt.date(max([int(x[5:]) for x in A] or [2022]) + 1, 1, 1) - EP).days * 24 // 504; A += sorted(x for x in he if x.startswith("chunk") and int(x[6:]) >= c0); return A, await varios(fs, [f"{E}/{x}.om" for x in A], EY, NY, EX, NX, 3600, n=4)
    A, e = corre(f); print("ERA5-Land", flush=True); return {n: v for n, v in por_dia({(int(x[6:]) * 504 if x[0] == "c" else (dt.date(int(x[5:]), 1, 1) - EP).days * 24): a for x, a in zip(A, e)}).items() if not np.isnan(v).all()}


# ---------- lluvia, en las celdas de CHIRPS ----------
def abre(p): return np.frombuffer(gzip.open(SAL / f"{p}.bin.gz").read(), "<i2")
IND = json.loads((SAL / "indice.json").read_text()); LL = IND["lluvia"]; LX, LY = LL["nx"], LL["ny"]
ACUM = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335]
def md(n): d = EP + dt.timedelta(int(n)); return ACUM[d.month - 1] + d.day - 1


def a_chirps(a):
    fy, fx = (LL["lat0"] + np.arange(LY) * LL["paso"] - LAT0) / .1, (LL["lon0"] + np.arange(LX) * LL["paso"] - LON0) / .1; y, x = fy.astype(int), fx.astype(int); wy, wx = (fy - y)[:, None], fx - x
    return (a[y][:, x] * (1 - wx) + a[y][:, x + 1] * wx) * (1 - wy) + (a[y + 1][:, x] * (1 - wx) + a[y + 1][:, x + 1] * wx) * wy


def chirps(desde):
    o = {}
    for y in range(desde, dt.date.today().year + 1):
        if not (SAL / f"lluvia/{y}.bin.gz").exists(): continue
        for i, a in enumerate(abre(f"lluvia/{y}").reshape(-1, LY, LX)):
            if (a != NADA).any(): o[(dt.date(y, 1, 1) - EP).days + i] = np.where(a == NADA, np.nan, a / 10)
    return o


def razon(P, C, hasta=None):
    """Doce campos: lluvia de CHIRPS sobre lluvia del modelo, los días a 45 o menos del 15 de cada mes."""
    dd = lambda n: angulo(n) / 2 / np.pi * 365.25; K = [n for n in P if n in C and (hasta is None or n < hasta)]; o = []
    for m in range(12):
        q = [n for n in K if abs((dd(n) - (m + .5) * 365.25 / 12 + 182.6) % 365.25 - 182.6) <= 45]
        o.append(np.clip((np.sum([C[n] for n in q], 0) + 20) / (np.sum([P[n] for n in q], 0) + 20), .2, 3) if q else np.full((LY, LX), np.nan))
    return np.array(o, "f4")


def lluvia_normal(n, W=abre("normal")[:366 * LX * LY].reshape(366, LY, LX)):
    return np.where(W[0] == NADA, np.nan, np.mean([W[(md(n) + w) % 366] / 100 for w in range(-15, 16)], 0))


def correccion(D, hasta=None):
    """Doce campos, uno por mes: diferencia media de los días a 30 o menos del 15 de ese mes."""
    dd = lambda n: angulo(n) / 2 / np.pi * 365.25; o = []; K = [n for n in D if hasta is None or n < hasta]
    for m in range(12):
        c = (m + .5) * 365.25 / 12; q = [n for n in K if abs((dd(n) - c + 182.6) % 365.25 - 182.6) <= 30]; o.append(np.nanmean([D[n] for n in q], 0) if q else np.full((3, NY, NX), np.nan))
    return np.array(o, "f4")


def entre(C, n):
    x = angulo(n) / 2 / np.pi * 12 - .5; i = int(np.floor(x)); u = x - i; return C[i % 12] * (1 - u) + C[(i + 1) % 12] * u


def lo_normal(N, n): return np.tensordot(base(n), N, 1)


def guarda(nombre, J, capas):
    """capas: {nombre: (cuadrícula, escala, arreglo)}."""
    o = 0; B = []; J["capas"] = {}
    for k, (g, e, a) in capas.items():
        J["capas"][k] = {"g": g, "e": e, "o": o, "d": list(a.shape)}; o += a.size; B.append(np.where(np.isnan(a), NADA, np.clip(np.round(a * e), -32767, 32767)).astype("<i2").tobytes())
    b = b"".join(B); J["sello"] = zlib.crc32(b) & 0x7FFF     # va también al final del .bin: la página no mezcla dos entregas
    DEST.mkdir(parents=True, exist_ok=True); (DEST / f"{nombre}.bin.gz").write_bytes(gzip.compress(b + J["sello"].to_bytes(2, "little"), 9, mtime=0)); (DEST / f"{nombre}.json").write_text(json.dumps(J, ensure_ascii=False, separators=(",", ":")))
    print(nombre, round((DEST / f"{nombre}.bin.gz").stat().st_size / 1024), "KB")


def humedad(t, r): e = lambda x: np.exp(17.625 * x / (243.04 + x)); return np.minimum(100, 100 * e(r) / e(t))


def pronostico(Z):
    hoy = ((dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)).date() - EP).days; a, z = hoy - ANTES, hoy + DESPUES; L = list(range(a, z + 1)); fe = lambda n: str(EP + dt.timedelta(n)); K = lambda w: range((a * 24 + 5) // w, (z * 24 + 30) // w + 1)
    async def f(fs):
        o = {}
        for m, h in (("gfs", "relative_humidity_2m"), ("ifs", "dew_point_2m")):
            try:                                        # si un modelo no se puede leer, el mapa sale con el otro
                c, w, _ = MOD[m]; meta = json.loads(await fs._cat_file(f"{OM}{c}/static/meta.json")); o[m] = (meta["last_run_initialisation_time"], *await asyncio.gather(*[capa(fs, m, v, K(w)) for v in ("temperature_2m", h, "precipitation")]))
            except Exception as e:  # noqa: BLE001
                print("sin", m, repr(e)[:200], flush=True)
        w = json.loads(await fs._cat_file(OM + "ncep_gfs025/static/meta.json"))["chunk_time_length"]
        async def viento(c): return dict(zip([k * w for k in K(w)], await varios(fs, [f"ncep_gfs025/wind_{c}_component_700hPa/chunk_{k}.om" for k in K(w)], VY, VNY, VX, VNX, 1440)))
        return o, await viento("u"), await viento("v")
    M, u, v = corre(f); C = {}; corridas = {}; media = lambda b: b.mean(2)
    for m, (corrida, T, H, P) in M.items():
        if m == "ifs": H = {h: humedad(T[h], H[h]) for h in T}
        T, H, P = por_dia(T), por_dia(H, lambda b: b.min(2)), por_dia(P, lambda b: b.sum(2), 6)
        if any(n not in T or n not in H for n in L) or any(n not in P for n in range(hoy + 1, z + 1)): print("faltan días en", m); continue
        t = np.stack([T[n] - entre(Z[CORR[m]], n) - lo_normal(Z["normal"], n) for n in L], 1); ll = np.stack([a_chirps(P[n]) * entre(Z["razon_" + m], n) for n in range(hoy + 1, z + 1)])
        if not (np.nanmax(np.abs(t)) < 16 and np.nanmax(ll) < 600): print("valores imposibles en", m, np.nanmax(np.abs(t)), np.nanmax(ll)); continue
        C |= {f"t_{m}": ("region", 10, t), f"h_{m}": ("region", 1, np.stack([H[n] for n in L])), f"ll_{m}": ("lluvia", 10, ll)}; corridas[m] = dt.datetime.fromtimestamp(corrida, dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"); print(m, corridas[m], np.nanmean(t, (2, 3)).round(1)[0].tolist(), "lluvia", np.nanmean(ll, (1, 2)).round(1).tolist())
    if not corridas: raise SystemExit("ningún modelo completo: se deja el pronóstico anterior")
    C |= {"t_normal": ("region", 10, np.stack([lo_normal(Z["normal"], n) for n in L], 1)), "ll_normal": ("lluvia", 10, np.stack([lluvia_normal(n) for n in range(hoy + 1, z + 1)]))}
    U, V = por_dia(u, media), por_dia(v, media); C |= {"viento": ("viento", 10, np.stack([[Q[n] for n in L] for Q in (U, V)]))} if all(n in U for n in L) else {}
    guarda("mapa", {"corridas": corridas, "hoy": fe(hoy), "inicio": fe(a), "n": len(L), "prueba": json.loads((SAL / "mapa-prueba.json").read_text()),
        "cuadriculas": {"region": {"lon0": LON0, "lat0": LAT0, "paso": .1, "nx": NX, "ny": NY}, "lluvia": {k: LL[k] for k in ("lon0", "lat0", "paso", "nx", "ny")}, "viento": {"lon0": VX / 4 - 180, "lat0": VY / 4 - 90, "paso": .25, "nx": VNX, "ny": VNY}}}, C)


def mensual():
    """Cada mes completo desde 1981: temperatura media, promedio de las máximas y de las mínimas, y lluvia total."""
    G = IND["temp"]; ny, nx = G["ny"], G["nx"]; T, R = [], []; ft, fl = (dt.date.fromisoformat(x["fin"]) for x in (G, LL)); lleno = lambda y, m, fin: dt.date(y + m // 12, m % 12 + 1, 1) - dt.timedelta(1) <= fin
    for y in range(1981, max(ft, fl).year + 1):
        t = abre(f"temp/{y}").reshape(3, -1, ny, nx) if (SAL / f"temp/{y}.bin.gz").exists() else None; q = abre(f"lluvia/{y}").reshape(-1, LY, LX) if (SAL / f"lluvia/{y}.bin.gz").exists() else None
        for m in range(1, 13):
            d0 = (dt.date(y, m, 1) - dt.date(y, 1, 1)).days; d1 = (dt.date(y + m // 12, m % 12 + 1, 1) - dt.date(y, 1, 1)).days
            if t is not None and lleno(y, m, ft): b = t[:, d0:d1]; T.append(np.where((b == NADA).any(1), np.nan, b.mean(1) / 10))
            if q is not None and lleno(y, m, fl): b = q[d0:d1]; R.append(np.where((b == NADA).any(0), np.nan, b.sum(0) / 10.))
    guarda("mensual", {"inicio": 1981}, {"temp": ("temp", 100, np.stack(T, 1)), "lluvia": ("lluvia", 1, np.stack(R))})


DEST = Path(sys.argv[sys.argv.index("--a") + 1]) if "--a" in sys.argv else SAL
if __name__ == "__main__":
    P = SAL / "region.npz"; que = sys.argv[1:]; Z = dict(np.load(P)) if P.exists() else {}
    if "normal" in que: Z["normal"] = normal(); np.savez_compressed(P, **Z)
    if "correccion" in que:
        E, H = era5(), chirps(2023)
        for m in MOD:
            T, R = historia(m); c, z = np.round(correccion({n: T[n] - E[n] for n in T if n in E}), 2), np.round(razon({n: a_chirps(v) for n, v in R.items()}, H), 3)
            if np.isnan(c).all((1, 2, 3)).any() or np.isnan(z).all((1, 2)).any(): raise SystemExit("faltan meses en la corrección")
            Z[CORR[m]], Z["razon_" + m] = c, z
        np.savez_compressed(P, **Z)
    if "pronostico" in que: pronostico(Z)
    if "mensual" in que: mensual()
