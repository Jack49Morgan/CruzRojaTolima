#!/usr/bin/env python3
"""Temperatura, humedad del suelo y NDVI de cada mes y municipio del Tolima, para la página 🌡️ El Niño (el-nino.html).

  tierra  ERA5-Land (ECMWF, Copernicus), 0,1° (9 km), por hora desde 1981, leído de la copia abierta de Open-Meteo en AWS
          (bucket openmeteo). Por mes: t = temperatura media del aire a 2 m, tx = promedio de la máxima de cada día (día de
          Colombia, UTC-5), hs = humedad del suelo de 0 a 100 cm en % del volumen (capas 0-7, 7-28 y 28-100 cm, según su grosor).
  ndvi    NOAA Climate Data Record de NDVI, sensor VIIRS, 0,05° (5,5 km), diario desde 2014 (bucket noaa-cdr-ndvi-pds).
          Por mes y celda: el valor más alto de los días sin nube según la marca de calidad (compuesto de valor máximo).
          dias = días sin nube del mes, promedio de las celdas. En la montaña son 1 o 2 al mes y el NDVI sale por debajo de lo real
          por las nubes que la marca no ve: la página solo usa los municipios con 4,5 o más (allí sí sigue a la lluvia).

La lluvia (CHIRPS) y el índice ONI no se repiten aquí: la página los toma de data/historico-lluvia.json (tools/chirps_historico.py).
Nada se rellena: un mes sin todos sus días (o, en NDVI, con menos de la mitad del municipio visto o menos de 3 días sin nube) queda vacío (null).
El promedio de un municipio pesa cada celda por la parte de su área que cae en él, igual que tools/chirps_historico.py.

Salida: data/el-nino/clima.json. Si ya existe, solo se vuelven a leer los últimos meses; con --todo se lee desde el comienzo.
Uso: python3 tools/el_nino.py [--todo] tierra ndvi
Necesita numpy, scipy, omfiles, fsspec, s3fs y h5py."""
import asyncio, calendar, datetime as dt, json, multiprocessing, os, re, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import municipios, weights

RAIZ = Path(__file__).resolve().parent.parent
SAL = RAIZ / "data/el-nino/clima.json"
CAJA = (-76.15, 2.80, -74.40, 5.40)                 # O, S, E, N: el Tolima con un margen
INI, INI_NDVI = 1981, 2014
DIAS = 3                                            # días sin nube que debe tener en promedio un mes para dar su NDVI
ATRAS = 4                                           # meses que se releen: ERA5-Land cambia de preliminar a definitivo a los 2-3 meses
ERA = "openmeteo/data/copernicus_era5_land/"
CAPAS = {"soil_moisture_0_to_7cm": 7, "soil_moisture_7_to_28cm": 21, "soil_moisture_28_to_100cm": 72}
TMP = Path(os.environ.get("EL_NINO_TMP", "/tmp/el-nino"))   # lo ya leído, por si se corta la bajada
H0 = dt.datetime(1970, 1, 1)
mes_de = lambda i: (INI + i // 12, i % 12 + 1)
hoy = dt.datetime.now(dt.timezone.utc).date()
N = (hoy.year - INI) * 12 + hoy.month - 1           # meses completos hasta hoy


# ---------- ERA5-Land ----------
X0, X1 = round((CAJA[0] + 180) / .1), round((CAJA[2] + 180) / .1) + 1
Y0, Y1 = round((CAJA[1] + 90) / .1), round((CAJA[3] + 90) / .1) + 1
LON, LAT = np.arange(X0, X1) * .1 - 180, np.arange(Y0, Y1) * .1 - 90


async def leer(v, f):
    """Un archivo completo sobre la caja, reducido a días de Colombia: (primer día, suma, máximo, horas)."""
    import fsspec, omfiles
    p = TMP / f"{v}-{f}.npz"
    if p.exists() and f.startswith("year"): z = np.load(p); return int(z["d0"]), z["s"], z["m"], z["n"]
    fs = fsspec.filesystem("s3", anon=True, asynchronous=True); ses = await fs.set_session()
    try:
        for i in range(4):
            try:
                r = await omfiles.OmFileReaderAsync.from_fsspec(fs, f"{ERA}{v}/{f}.om")
                a = await r.read_array((slice(Y0, Y1), slice(X0, X1), slice(None))); break
            except Exception as e:  # noqa: BLE001 - cualquier fallo de red se intenta otra vez
                if i == 3: raise
                print("otra vez", v, f, repr(e)[:120], flush=True); await asyncio.sleep(5 * (i + 1))
    finally: await ses.close()
    k = int(f.split("_")[1]); h = k * 504 if f.startswith("chunk") else int((dt.datetime(k, 1, 1) - H0).total_seconds()) // 3600
    d = (h - 5 + np.arange(a.shape[2])) // 24; d0 = int(d[0]); nd = int(d[-1]) - d0 + 1
    s, m, n = np.zeros((nd, *a.shape[:2])), np.full((nd, *a.shape[:2]), -np.inf), np.zeros((nd, *a.shape[:2]), int)
    for q in range(nd):
        b = a[:, :, d == d0 + q]; ok = ~np.isnan(b); s[q] = np.where(ok, b, 0).sum(axis=2); n[q] = ok.sum(axis=2); m[q] = np.where(ok, b, -np.inf).max(axis=2)
    TMP.mkdir(parents=True, exist_ok=True); np.savez(p, d0=d0, s=s.astype("f4"), m=m.astype("f4"), n=n.astype("i2")); return d0, s, m, n


def uno(a): return asyncio.run(leer(*a))


def tierra(desde):
    import fsspec
    fs = fsspec.filesystem("s3", anon=True); V = ["temperature_2m", *CAPAS]
    a0, m0 = mes_de(desde); arch = {Path(x).stem for x in fs.ls(ERA + V[0])}
    A = [f"year_{a}" for a in range(a0, hoy.year + 1) if f"year_{a}" in arch]; ult = max([int(x[5:]) for x in arch if x.startswith("year_")])
    c0 = int((max(dt.datetime(ult + 1, 1, 1), dt.datetime(a0, m0, 1)) - H0).total_seconds()) // 3600 // 504
    A += sorted(x for x in arch if x.startswith("chunk_") and int(x[6:]) >= c0)
    T = [(v, f) for v in V for f in A]; print(len(T), "archivos de ERA5-Land", flush=True); t = time.time()
    dia0 = (dt.date(a0, m0, 1) - H0.date()).days; nd = (hoy - H0.date()).days - dia0 + 1; forma = (nd, len(LAT), len(LON))
    D = {v: [np.zeros(forma), np.full(forma, -np.inf), np.zeros(forma, int)] for v in V}
    with ProcessPoolExecutor(5, mp_context=multiprocessing.get_context("spawn")) as ex:              # procesos y no hilos: cada uno con su propio ciclo asyncio
        for i, ((v, f), (d0, s, m, n)) in enumerate(zip(T, ex.map(uno, T))):
            corte = (dt.date(ult + 1, 1, 1) - H0.date()).days   # los «chunk» solo valen después del último año completo
            for q in range(len(s)):
                j = d0 + q - dia0
                # la medianoche de fin de año queda repartida entre dos archivos; el pedazo que se repite no se suma dos veces
                if 0 <= j < nd and not (f.startswith("chunk") and d0 + q < corte) and not (f.startswith("year") and d0 + q >= corte):
                    D[v][0][j] += s[q]; D[v][1][j] = np.maximum(D[v][1][j], m[q]); D[v][2][j] += n[q]
            if i % 20 == 19: print(i + 1, round(time.time() - t), "s", flush=True)
    W = {k: weights(LON, LAT, p) for k, p in municipios(RAIZ / "index.html").items()}; W["Tolima"] = np.minimum(sum(W.values()), 1)
    fuera = lambda G, w: float((G * w).sum() / w.sum())
    sal = {k: {"t": [], "tx": [], "hs": []} for k in W}
    for i in range(desde, N):
        a, m = mes_de(i); j = (dt.date(a, m, 1) - H0.date()).days - dia0; k = j + calendar.monthrange(a, m)[1]
        # se acepta un mes al que le falte como mucho el último pedazo de un día (corte entre archivos)
        bien = all((D[v][2][j:k] >= 18).all() for v in V)
        if bien:
            c = lambda v: D[v][0][j:k].sum(axis=0) / D[v][2][j:k].sum(axis=0)
            G = {"t": c("temperature_2m"), "tx": D["temperature_2m"][1][j:k].mean(axis=0), "hs": sum(c(v) * g for v, g in CAPAS.items())}   # Σ m³/m³ × cm / 100 cm × 100 %
        for q, w in W.items():
            for v in sal[q]: sal[q][v].append(round(fuera(G[v], w), 2) if bien else None)
    return sal


# ---------- NDVI ----------
GN = .05
C0, C1 = round((CAJA[0] + 180) / GN), round((CAJA[2] + 180) / GN)
R0, R1 = round((90 - CAJA[3]) / GN), round((90 - CAJA[1]) / GN)


def dia(d, x):
    """NDVI de un día sobre la caja; sin dato donde la marca de calidad dice nube o sombra de nube. None si no se pudo leer."""
    import fsspec, h5py
    p = TMP / f"ndvi-{d}.npy"
    if p.exists(): return d, np.load(p)
    fs = fsspec.filesystem("s3", anon=True)
    for i in range(4):
        try:
            with fs.open(x, block_size=2 ** 18, cache_type="readahead") as f, h5py.File(f, "r") as h:
                b = h["NDVI"][0, R0:R1, C0:C1].astype(float); q = h["QA"][0, R0:R1, C0:C1].astype(int); e = float(np.ravel(h["NDVI"].attrs["scale_factor"])[0])
            # bits 0-1: 0 despejado, 1 probablemente despejado, 2 probablemente nublado, 3 nublado; bit 2: sombra de nube
            b = np.where((b < -1000) | (b > 10000) | ((q & 3) > 1) | ((q >> 2 & 1) == 1), np.nan, b * e)
            TMP.mkdir(parents=True, exist_ok=True); np.save(p, b.astype("f4")); return d, b
        except Exception as z:  # noqa: BLE001
            if i == 3: print("sin", d, repr(z)[:120], flush=True); return d, None
            time.sleep(3 * (i + 1))


def ndvi(desde):
    import fsspec
    fs = fsspec.filesystem("s3", anon=True)
    lon, lat = -180 + (np.arange(C0, C1) + .5) * GN, 90 - (np.arange(R0, R1) + .5) * GN
    dias = {}
    for a in range(max(INI_NDVI, mes_de(desde)[0]), hoy.year + 1):
        for x in sorted(fs.ls(f"noaa-cdr-ndvi-pds/data/{a}/")):
            q = re.search(r"VIIRS.*_(\d{8})_c", x)
            if q: dias[q[1]] = x                    # si un día está repetido queda el último de la lista
    dias = {d: dias[d] for d in sorted(dias) if desde <= (int(d[:4]) - INI) * 12 + int(d[4:6]) - 1 < N}
    print(len(dias), "días de NDVI", flush=True); t = time.time(); M, VIS = {}, {}
    with ProcessPoolExecutor(10, mp_context=multiprocessing.get_context("spawn")) as ex:   # h5py lee de a un archivo por proceso
        for i, (d, b) in enumerate(ex.map(dia, dias, dias.values(), chunksize=8)):
            if b is None: continue
            k = (int(d[:4]) - INI) * 12 + int(d[4:6]) - 1; M[k] = np.fmax(M[k], b) if k in M else b; VIS[k] = VIS.get(k, 0) + ~np.isnan(b)
            if i % 500 == 499: print(i + 1, round(time.time() - t), "s", flush=True)
    W = {k: weights(lon, lat, p) for k, p in municipios(RAIZ / "index.html").items()}
    sal = {k: {"ndvi": [], "dias": []} for k in W}
    for i in range(desde, N):
        for q, w in W.items():
            G = M.get(i); ok = w * ~np.isnan(G) if G is not None else w * 0; d = float((VIS[i] * w).sum() / w.sum()) if i in VIS else None
            sal[q]["dias"].append(None if d is None else round(d, 1))
            sal[q]["ndvi"].append(round(float((np.nan_to_num(G) * ok).sum() / ok.sum()), 3) if ok.sum() > .5 * w.sum() and d >= DIAS else None)
    return sal


def main():
    pasos = [a for a in sys.argv[1:] if not a.startswith("-")] or ["tierra", "ndvi"]
    J = json.loads(SAL.read_text(encoding="utf8")) if SAL.exists() else {"mun": {}}
    for p in pasos:
        previo = 0 if "--todo" in sys.argv else J.get("n_" + p, 0); desde = max(0, min(previo, N) - ATRAS) if previo else 0
        print(p, "desde", mes_de(desde), "hasta", mes_de(N - 1), flush=True)
        for q, s in {"tierra": tierra, "ndvi": ndvi}[p](desde).items():
            m = J["mun"].setdefault(q, {})
            for v, x in s.items():
                y = (m.get(v, []) + [None] * N)[:N]
                # un valor que ya estaba no se borra porque la fuente falle hoy
                for i, z in enumerate(x): y[desde + i] = z if z is not None else y[desde + i]
                m[v] = y
        J["n_" + p] = N
    J.update({"actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "inicio": f"{INI}-01", "fin": "%d-%02d" % mes_de(N - 1),
              "fuentes": {"tierra": "ERA5-Land (ECMWF, Copernicus), 0,1°, copia abierta de Open-Meteo", "ndvi": "NOAA CDR NDVI, VIIRS, 0,05°, compuesto mensual de valor máximo sin nubes"},
              "unidades": {"t": "°C, media del mes", "tx": "°C, promedio de la máxima diaria", "hs": "% del volumen del suelo, 0 a 100 cm", "ndvi": "sin unidad", "dias": "días sin nube en el mes, promedio de las celdas"}})
    SAL.parent.mkdir(parents=True, exist_ok=True); SAL.write_text(json.dumps(J, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
    print(SAL, SAL.stat().st_size, "bytes")


if __name__ == "__main__": main()
