#!/usr/bin/env python3
"""Lluvia por satélite de cada hora en la cuadrícula de 2 km del visor, sumada de las imágenes de 10 minutos de NOAA (GOES-19, RRQPE).

Es la lluvia de los días anteriores que usa el análisis de deslizamientos (tools/deslizamientos.py). Mismo producto y misma
cuadrícula que "rr2" de tools/goes_productos.py; lee solo los trozos del Tolima (Trozos, de tools/lluvia_cuencas.py).
Un archivo por día UTC: AAAA-MM-DD.npz  mm = uint16 24 × ny × nx, en 0,01 mm; n = imágenes leídas en cada hora (0 a 6), m = cuáles.
Las imágenes que faltan se cuentan y no se rellenan.

Uso: python3 tools/lluvia_diaria.py <carpeta> [AAAA-MM-DD AAAA-MM-DD]     sin fechas: los últimos DIAS días y borra los más viejos
"""
import concurrent.futures as cf, os, sys, time
from datetime import datetime, timedelta, timezone
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goes_productos as gp
import lluvia_cuencas as lc

DIAS = 10
MAX_S = float(os.environ.get("DIARIA_MAX_S", "150"))
_Q = None


def leer(clave):
    """mm of the 10 minutes in the grid (nan = no value), or None if it could not be read."""
    global _Q
    import h5py
    for k in range(3):
        try:
            with h5py.File(lc.Trozos(f"{lc.CUBO}/{clave}"), "r") as f:
                if _Q is None:
                    x, y = gp.geos_xy({a: float(np.ravel(v)[0]) for a, v in f["goes_imager_projection"].attrs.items() if a in (
                        "semi_major_axis", "semi_minor_axis", "perspective_point_height", "longitude_of_projection_origin")})
                    ix = {}
                    for e, v in (("x", x), ("y", y)):
                        o, s = float(np.ravel(f[e].attrs["add_offset"])[0]), float(np.ravel(f[e].attrs["scale_factor"])[0])
                        ix[e] = np.rint(((v - o) / s - int(f[e][0])) / (int(f[e][1]) - int(f[e][0]))).astype(int)
                    r0, c0 = ix["y"].min(), ix["x"].min()
                    _Q = (slice(r0, ix["y"].max() + 1), slice(c0, ix["x"].max() + 1), ix["y"] - r0, ix["x"] - c0)
                r, c, i, j = _Q
                v, q = f["RRQPE"][r, c], f["DQF"][r, c]
                e = float(np.ravel(f["RRQPE"].attrs["scale_factor"])[0])
            return np.where((v >= 0) & (q == 0), v * e / 6, np.nan)[i, j]
        except Exception as e:  # noqa: BLE001
            if k == 2:
                print(f"{clave[-60:]}: {e}", file=sys.stderr)
                return None
            time.sleep(1 + k)


def hora(h, ya):
    m, s = 0, np.zeros((gp.NY, gp.NX))
    for i, k in lc.claves(h).items():
        if ya >> i & 1:
            continue
        v = leer(k)
        if v is not None and np.isfinite(v).mean() > .8:
            m |= 1 << i
            s += np.nan_to_num(v)
    return m, s


def main():
    carpeta, ahora = sys.argv[1], datetime.now(timezone.utc)
    os.makedirs(carpeta, exist_ok=True)
    hoy = ahora.replace(hour=0, minute=0, second=0, microsecond=0)
    if len(sys.argv) > 3:
        a, b = (datetime.strptime(x, "%Y-%m-%d").replace(tzinfo=timezone.utc) for x in sys.argv[2:4])
        dias = [a + timedelta(days=k) for k in range((b - a).days + 1)]
        fin = time.time() + 1e6
    else:
        dias, fin = [hoy - timedelta(days=k) for k in range(DIAS)], time.time() + MAX_S
        for x in os.listdir(carpeta):
            if x.endswith(".npz") and x[:10] < f"{dias[-1]:%Y-%m-%d}":
                os.remove(os.path.join(carpeta, x))
    D, fut = {}, {}
    with cf.ProcessPoolExecutor(int(os.environ.get("CUENCAS_PROC", "6"))) as ex:   # processes: HDF5 is not thread safe
        for d in dias:
            p = os.path.join(carpeta, f"{d:%Y-%m-%d}.npz")
            if os.path.exists(p):
                z = np.load(p)
                mm, m = z["mm"].astype(np.uint32), z["m"].astype(int)
            else:
                mm, m = np.zeros((24, gp.NY, gp.NX), np.uint32), np.full(24, -1)
            D[d] = [mm, m, p, False]
            for k in range(24)[::-1]:
                h = d + timedelta(hours=k)
                if h < ahora and (m[k] < 0 or bin(m[k]).count("1") < 6 and ahora - h < lc.REINTENTO + timedelta(hours=1)):
                    fut[ex.submit(hora, h, max(0, m[k]))] = (d, k)
        pend = {d: sum(1 for x in fut.values() if x[0] == d) for d in dias}
        try:
            for f in cf.as_completed(list(fut), timeout=max(1, fin - time.time())):
                d, k = fut.pop(f)
                try:
                    si, s = f.result()
                    if si or D[d][1][k] < 0:
                        D[d][1][k] = max(0, D[d][1][k]) | si
                        D[d][0][k] += np.rint(s * 100).astype(np.uint32)
                        D[d][3] = True
                except Exception as e:  # noqa: BLE001
                    print(f"{d:%d/%m} {k} h: {e}", file=sys.stderr)
                pend[d] -= 1
                if not pend[d]:
                    guardar(D[d])
        except cf.TimeoutError:
            for f in fut:
                f.cancel()
    for v in D.values():
        guardar(v)
    n = sum(bin(x).count("1") for v in D.values() for x in v[1] if x > 0)
    print(f"{len(dias)} días, {n} imágenes, {sum((v[1] < 0).sum() for v in D.values())} h sin leer")


def guardar(v):
    mm, m, p, cambio = v
    if cambio:
        np.savez_compressed(p, mm=np.minimum(mm, 65535).astype(np.uint16), m=m.astype(np.int8), n=np.array([bin(max(0, x)).count("1") for x in m], np.uint8))
        v[3] = False


if __name__ == "__main__":
    main()
