#!/usr/bin/env python3
"""NOAA CMORPH rain of an event for the Simulación pages, as NOAA published it.

Source: CMORPH CDR V1.0 (bias-adjusted), 30 min, 8 km, NOAA open bucket noaa-cdr-precip-cmorph-pds, no key. The value is the mean
rain rate of each half hour, in mm/h, estimated from microwave satellites moved along with the clouds. Nothing is regridded: the
page draws NOAA's own cells.
Output, read by simulacion-nubes.js:
  cmorph.webp  lossless: a grid of `cols` pictures of nx × ny, one per half hour; red × 256 + green = hundredths of mm/h + 1; 0 = no data
  cmorph.json  {bbox, nx, ny, cols, n, t0 (UTC, start of the first half hour), puntos: {gauge: mm in the whole replay in its cell}}
Mocoa 2017 has its own files, made by tools/simulacion_mocoa.py.
Usage: python3 tools/simulacion_cmorph.py monteria-2026|combeima-2021|quetame-2023|rosas-2023     Needs numpy, pillow, h5py.
"""
import datetime as dt, io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent / "data"; D = dt.datetime
CUBO = "https://noaa-cdr-precip-cmorph-pds.s3.amazonaws.com/data/30min/8km"
EVENTOS = {   # dir, W S E N (the box of tools/simulacion_nubes.py), first and last hour in UTC (Colombia + 5 h)
    "monteria-2026": ("simulacion/monteria-2026", (-77.2, 7.0, -74.7, 10.0), D(2026, 1, 30, 5), D(2026, 3, 1, 5)),
    "quetame-2023": ("simulacion/quetame-2023", (-75.1, 2.9, -72.6, 5.7), D(2023, 7, 17, 17), D(2023, 7, 18, 11)),
    "rosas-2023": ("simulacion/rosas-2023", (-78.0, 1.0, -75.5, 3.5), D(2023, 1, 4, 5), D(2023, 1, 19, 5)),
    "combeima-2021": ("simulacro/combeima-2021", (-76.3, 2.7, -73.8, 5.5), D(2021, 9, 21, 5), D(2021, 9, 24, 5))}


def baja(t, caja):
    import h5py
    for i in range(4):
        try: b = urllib.request.urlopen(f"{CUBO}/{t:%Y/%m/%d}/CMORPH_V1.0_ADJ_8km-30min_{t:%Y%m%d%H}.nc", timeout=90).read(); break
        except Exception:
            if i == 3: raise
            time.sleep(3 * (i + 1))
    with h5py.File(io.BytesIO(b)) as f:
        la, lo = f["lat"][:], f["lon"][:]; lo = np.where(lo > 180, lo - 360, lo); w, s, e, n = caja
        j = np.nonzero((la > s) & (la < n))[0]; i = np.nonzero((lo > w) & (lo < e))[0]
        assert [round((D(1970, 1, 1) + dt.timedelta(seconds=int(x)) - t).total_seconds() / 60) for x in f["time"][:]] == [0, 30]
        a = f["cmorph"][:, j[0]:j[-1] + 1, i[0]:i[-1] + 1].astype(int)[:, ::-1]   # north on top
        return np.where(a < 0, 0, a + 1), la[j][::-1], lo[i]


def main(ev):
    d, caja, t0, t1 = EVENTOS[ev]; d = RAIZ / d; T = [t0 + dt.timedelta(hours=h) for h in range(round((t1 - t0).total_seconds() / 3600))]
    with ThreadPoolExecutor(8) as ex: R = list(ex.map(lambda t: baja(t, caja), T))
    A = np.concatenate([r[0] for r in R]); la, lo = R[0][1], R[0][2]; n, ny, nx = A.shape; cols = 48; im = np.zeros((-(-n // cols) * ny, cols * nx, 3), np.uint8)
    for k, a in enumerate(A): y, x = k // cols * ny, k % cols * nx; im[y:y + ny, x:x + nx, 0], im[y:y + ny, x:x + nx, 1] = a >> 8, a & 255
    Image.fromarray(im).save(d / "cmorph.webp", lossless=True, quality=100, method=6)
    da, do = abs(la[1] - la[0]) / 2, abs(lo[1] - lo[0]) / 2; mm = np.maximum(A - 1, 0).sum(0) / 200; P = {}
    est = json.load(open(d / "ideam.json" if (d / "ideam.json").exists() else d / "datos.json"))["est"]
    for c, e in est.items():
        if e.get("lat") and la[-1] - da < e["lat"] < la[0] + da and lo[0] - do < e["lon"] < lo[-1] + do: P[c] = round(float(mm[np.argmin(abs(la - e["lat"])), np.argmin(abs(lo - e["lon"]))]), 1)
    json.dump({"bbox": [round(float(v), 5) for v in (lo[0] - do, la[-1] - da, lo[-1] + do, la[0] + da)], "nx": nx, "ny": ny, "cols": cols, "n": n, "t0": f"{t0:%Y-%m-%dT%H:%M}Z", "puntos": P}, open(d / "cmorph.json", "w"), separators=(",", ":"))
    print(ev, n, "medias horas;", int((A == 0).sum()), "celdas sin dato; máx.", (A.max() - 1) / 100, "mm/h; total máx.", mm.max().round(1), "mm;", round((d / "cmorph.webp").stat().st_size / 1e6, 2), "MB", P)


if __name__ == "__main__": main(*sys.argv[1:])
