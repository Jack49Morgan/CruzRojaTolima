#!/usr/bin/env python3
"""Pronóstico de temperatura frente a lo normal, para «¿Más calor de lo normal?» de 🎨 Visualización de datos.

  pronóstico  GFS de NOAA, unos 13 km, por hora; viento a 700 hPa (unos 3.100 m), 25 km. Copia abierta de Open-Meteo en AWS.
  lo normal   ERA5-Land (ECMWF, Copernicus), 0,1°, promedio 1991-2020 de cada época del año (media y tres armónicos por celda).
  corrección  GFS y ERA5-Land no dan la misma temperatura en la misma montaña. A cada celda se le resta la diferencia que han tenido
              desde mayo de 2023 en esa época del año (±30 días). Sin esto el mapa mostraría esa diferencia y no el calor.

Un día es de medianoche a medianoche en Colombia (UTC-5) y solo vale con sus 24 horas. Nada se rellena.

Salida, data/visualizacion/:
  pronostico-prueba.json  error medio de la prueba, por día de anticipación
  region.npz              lo que necesita este programa: armónicos de lo normal y corrección de cada mes
  pronostico.json         corrida, días, cuadrículas y error medido en las pruebas
  pronostico.bin.gz       int8, 0,1 °C (-128 = sin dato): 3 planos (media, máxima, mínima) × días × filas × columnas, de sur a norte;
                          después el viento, int8 en 0,5 m/s: 2 planos (hacia el este, hacia el norte) × días × filas × columnas

Uso: python3 tools/pronostico_temperatura.py [normal] [correccion] pronostico
  normal      una sola vez (lee 30 años)          correccion   una vez al mes          pronostico   cada día
Necesita numpy, omfiles, fsspec y s3fs."""
import asyncio, datetime as dt, gzip, json, sys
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
ANTES, DESPUES, DESPUES_MAX = 3, 7, 3
# Prueba con 94 corridas (29 sep a 31 dic de 2026) contra ERA5-Land, promedio de todo el Tolima: error medio en °C de cada día de
# anticipación. «normal» es el error de decir siempre «lo normal». Las tardes dejan de servir después del tercer día.
ERROR = json.loads((SAL / "pronostico-prueba.json").read_text()) if (SAL / "pronostico-prueba.json").exists() else {}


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


def historia():
    """Diferencia GFS − ERA5-Land de cada día desde mayo de 2023."""
    async def f(fs):
        import fsspec
        hay = lambda p: {Path(x).stem for x in fsspec.filesystem("s3", anon=True).ls(OM + p)}
        E, G = "copernicus_era5_land/temperature_2m", "ncep_gfs013/temperature_2m"; he, hg = hay(E), sorted((x for x in hay(G) if x.startswith("chunk")), key=lambda x: int(x[6:]))
        A = sorted(x for x in he if x.startswith("year") and int(x[5:]) >= 2023); fin = max([int(x[5:]) for x in A] or [2022]) + 1; c0 = (dt.date(fin, 1, 1) - EP).days * 24 // 504
        A += sorted(x for x in he if x.startswith("chunk") and int(x[6:]) >= c0)
        g, e = await asyncio.gather(varios(fs, [f"{G}/{x}.om" for x in hg], GY, GNY, GX, GNX, 3072), varios(fs, [f"{E}/{x}.om" for x in A], EY, NY, EX, NX, 3600, n=4)); return hg, g, A, e
    hg, g, A, e = corre(f); print("historia leída", flush=True)
    def junta(N, P, largo, conv=lambda a: a):          # los días partidos entre dos archivos se unen
        h = {}
        for x, a in zip(N, P):
            k = int(x.split("_")[1]); h0 = k * largo if x[0] == "c" else (dt.date(k, 1, 1) - EP).days * 24; h[h0] = conv(a)
        o = {}; L = sorted(h)
        for i, h0 in enumerate(L):
            a = h[h0]; z = h.get(h0 + a.shape[2]); o |= dias(h0, np.concatenate([a, z[:, :, :30]], 2) if z is not None else a)
        return o
    G, E = junta(hg, g, 481, a_01), junta(A, e, 504)
    return {n: G[n] - E[n] for n in G if n in E and not np.isnan(E[n]).all()}, G, E


def correccion(D, hasta=None):
    """Doce campos, uno por mes: diferencia media de los días a 30 o menos del 15 de ese mes."""
    dd = lambda n: angulo(n) / 2 / np.pi * 365.25; o = []; K = [n for n in D if hasta is None or n < hasta]
    for m in range(12):
        c = (m + .5) * 365.25 / 12; q = [n for n in K if abs((dd(n) - c + 182.6) % 365.25 - 182.6) <= 30]; o.append(np.nanmean([D[n] for n in q], 0) if q else np.full((3, NY, NX), np.nan))
    return np.array(o, "f4")


def resta(C, N, n):
    """Lo que se le quita a GFS ese día: la corrección (entre dos meses) y lo normal."""
    x = angulo(n) / 2 / np.pi * 12 - .5; i = int(np.floor(x)); u = x - i; return C[i % 12] * (1 - u) + C[(i + 1) % 12] * u + np.tensordot(base(n), N, 1)


def pronostico(C, N):
    hoy = ((dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)).date() - EP).days; a, z = hoy - ANTES, hoy + DESPUES
    async def f(fs):
        K = range((a * 24 + 5) // 481, (z * 24 + 28) // 481 + 1); m = json.loads(await fs._cat_file(OM + "ncep_gfs013/static/meta.json"))
        t = await varios(fs, [f"ncep_gfs013/temperature_2m/chunk_{k}.om" for k in K], GY, GNY, GX, GNX, 3072)
        w = json.loads(await fs._cat_file(OM + "ncep_gfs025/static/meta.json"))["chunk_time_length"]; Q = range((a * 24 + 5) // w, (z * 24 + 28) // w + 1)
        v = [np.concatenate(await varios(fs, [f"ncep_gfs025/wind_{c}_component_700hPa/chunk_{k}.om" for k in Q], VY, VNY, VX, VNX, 1440), 2) for c in "uv"]; return m, K[0] * 481, np.concatenate(t, 2), Q[0] * w, v
    m, h0, t, w0, v = corre(f); G = dias(h0, a_01(t)); V = [dias(w0, x) for x in v]; L = list(range(a, z + 1))
    if any(n not in G or n not in V[0] for n in L): raise SystemExit("faltan días en el pronóstico: se deja el anterior")
    T = np.stack([G[n] - resta(C, N, n) for n in L], 1); W = np.stack([[V[c][n][0] for n in L] for c in (0, 1)])
    if not np.nanmax(np.abs(T)) < 12.6: raise SystemExit(f"valores imposibles ({np.nanmax(np.abs(T)):.1f} °C): se deja el anterior")
    ent = lambda x, e: np.where(np.isnan(x), -128, np.clip(np.round(x * e), -127, 127)).astype("i1").tobytes()
    (SAL / "pronostico.bin.gz").write_bytes(gzip.compress(ent(T, 10) + ent(W, 2), 9, mtime=0)); fe = lambda n: str(EP + dt.timedelta(n))
    J = {"corrida": dt.datetime.fromtimestamp(m["last_run_initialisation_time"], dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "hoy": fe(hoy), "inicio": fe(a), "n": len(L), "hasta_max": fe(hoy + DESPUES_MAX), "lon0": LON0, "lat0": LAT0, "paso": .1, "nx": NX, "ny": NY,
         "viento": {"lon0": VX / 4 - 180, "lat0": VY / 4 - 90, "paso": .25, "nx": VNX, "ny": VNY}, "error": ERROR}
    (SAL / "pronostico.json").write_text(json.dumps(J, ensure_ascii=False, separators=(",", ":"))); print(J["corrida"], T.shape, "media", np.nanmean(T, (2, 3)).round(1).tolist())


if __name__ == "__main__":
    P = SAL / "region.npz"; que = sys.argv[1:] or ["pronostico"]; Z = dict(np.load(P)) if P.exists() else {}
    if "normal" in que: Z["normal"] = normal(); np.savez_compressed(P, **Z)
    if "correccion" in que:
        Z["correccion"] = np.round(correccion(historia()[0]), 2)
        if np.isnan(Z["correccion"]).all((1, 2, 3)).any(): raise SystemExit("faltan meses en la corrección")
        np.savez_compressed(P, **Z)
    if "pronostico" in que: pronostico(Z["correccion"], Z["normal"])
