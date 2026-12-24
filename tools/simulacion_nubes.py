#!/usr/bin/env python3
"""Clouds of an event for the Simulación pages: height of the cloud tops and infrared temperature, as NOAA published them.

Sources (NOAA open buckets, no key), only regridded to 0.02° (nearest pixel):
  ht  cloud-top height, ACHA: ABI-L2-ACHA2KMF (2 km) for GOES-19; in 2021 GOES-16 only had ABI-L2-ACHAF (10 km)
  tb  temperature seen by band 13 (10.3 µm infrared), ABI-L2-CMIPF, 2 km
Good and degraded heights are kept (DQF 0 and 1), as in tools/goes_productos.py; the rest stay empty.
Output, read by simulacion-nubes.js:
  nubes/<YYYYMMDD>.webp  one UTC day, lossless: a grid of `cols` pictures of nx × ny; red = ht, green = tb; value = b + (byte - 1) * a, 0 = no data
  nubes.json             {sat, det (km), bbox, step, nx, ny, cols, enc, dias: {day: ["HHMM", ...]}}
Only the crop is read from each file, so one image takes a few seconds.
Usage: python3 tools/simulacion_nubes.py monteria-2026|combeima-2021 /tmp/nubes     Needs numpy, pillow, h5py, s3fs.
"""
import datetime as dt, json, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent / "data"; D = dt.datetime; H = dt.timedelta(hours=1); M10 = dt.timedelta(minutes=10); STEP = .02
ENC = {"ht": {"a": .1, "b": 0, "u": "km"}, "tb": {"a": 1, "b": 164, "u": "K"}}


def cada(a, b, paso):
    while a <= b: yield a; a += paso


EVENTOS = {   # times in UTC (Colombia + 5 h)
    "monteria-2026": dict(dir="simulacion/monteria-2026", cubo="noaa-goes19", sat="GOES-19", ht="ABI-L2-ACHA2KMF", det=2, caja=(-77.2, 7.0, -74.7, 10.0), t=list(cada(D(2026, 1, 30, 5), D(2026, 3, 1, 5), H))),
    "combeima-2021": dict(dir="simulacro/combeima-2021", cubo="noaa-goes16", sat="GOES-16", ht="ABI-L2-ACHAF", det=10, caja=(-76.3, 2.7, -73.8, 5.5),
                          t=sorted({*cada(D(2021, 9, 21, 5), D(2021, 9, 24, 5), H), *cada(D(2021, 9, 22, 23), D(2021, 9, 23, 17), M10)}))}
_fs = None


def angulos(lon, lat, lon0):
    """Scan angles of the GOES-R fixed grid (PUG manual, vol. 3)."""
    a, b = 6378137., 6356752.31414; h = 35786023. + a; e2 = 1 - (b / a) ** 2; l = np.radians(lon - lon0); c = np.arctan((b / a) ** 2 * np.tan(np.radians(lat))); r = b / np.sqrt(1 - e2 * np.cos(c) ** 2)
    x = h - r * np.cos(c) * np.cos(l); y = -r * np.cos(c) * np.sin(l); z = r * np.sin(c); return np.arcsin(-y / np.sqrt(x * x + y * y + z * z)), np.arctan(z / x)


def malla(c): n, m = round((c[2] - c[0]) / STEP), round((c[3] - c[1]) / STEP); return n, m, *np.meshgrid(c[0] + (np.arange(n) + .5) * STEP, c[3] - (np.arange(m) + .5) * STEP)


def lee(ruta, var, caja, peor):
    import h5py
    _, _, lo, la = malla(caja)
    with _fs.open(ruta) as fh, h5py.File(fh) as h:
        X, Y = angulos(lo, la, float(np.ravel(h["goes_imager_projection"].attrs["longitude_of_projection_origin"])[0])); at = lambda q, k: float(np.ravel(q.attrs[k])[0])
        u, v = (np.rint((A - at(h[k], "add_offset")) / at(h[k], "scale_factor")).astype(int) for A, k in ((X, "x"), (Y, "y")))
        s = np.s_[v.min():v.max() + 1, u.min():u.max() + 1]; q = h[var]; z = q[s].astype(np.uint16); f = z * at(q, "scale_factor") + at(q, "add_offset")
        f[(z == np.uint16(np.ravel(q.attrs["_FillValue"])[0])) | (h["DQF"][s].astype(np.uint8) > peor)] = np.nan
    return f[v - v.min(), u - u.min()]


def codifica(p, f): e = ENC[p]; b = np.zeros(f.shape, np.uint8); ok = np.isfinite(f); b[ok] = np.clip(np.rint((f[ok] - e["b"]) / e["a"]) + 1, 1, 255); return b


def cuadro(ev, t, sal):
    global _fs
    import s3fs
    if sal.exists(): return
    if _fs is None: _fs = s3fs.S3FileSystem(anon=True, default_block_size=2 ** 19, default_cache_type="readahead")
    e = EVENTOS[ev]
    for i in range(4):
        try:
            r = []
            for prod, filtro in ((e["ht"], ""), ("ABI-L2-CMIPF", "M6C13_")):
                L = [x for x in _fs.ls(f"{e['cubo']}/{prod}/{t:%Y}/{t:%j}/{t:%H}") if f"_s{t:%Y%j%H%M}"[:-1] in x and filtro in x]
                if not L: print(t, "NOAA no tiene", prod, flush=True); return
                r.append(L[0])
            ht = lee(r[0], "HT", e["caja"], 1) / 1000; ht[ht <= 0] = np.nan; tb = lee(r[1], "CMI", e["caja"], 0)
            if np.isnan(tb).mean() > .05: print(t, "imagen incompleta", flush=True); return
            np.save(sal, np.dstack([codifica("ht", ht), codifica("tb", tb)])); return
        except FileNotFoundError: print(t, "NOAA no tiene esa hora", flush=True); return
        except Exception as x:
            if i == 3: print(t, repr(x)[:160], flush=True)
            time.sleep(3 * (i + 1))


def main(ev, tmp):
    e = EVENTOS[ev]; tmp = Path(tmp) / ev; tmp.mkdir(parents=True, exist_ok=True); T = e["t"]; R = [tmp / f"{t:%Y%m%dT%H%M}.npy" for t in T]
    with ProcessPoolExecutor(12) as ex: list(ex.map(cuadro, [ev] * len(T), T, R))
    nx, ny, *_ = malla(e["caja"]); cols = 6; dias = {}; sal = RAIZ / e["dir"] / "nubes"; sal.mkdir(exist_ok=True)
    for t, r in zip(T, R):
        if r.exists(): dias.setdefault(f"{t:%Y%m%d}", []).append((f"{t:%H%M}", r))
    for d, L in dias.items():
        im = np.zeros((-(-len(L) // cols) * ny, cols * nx, 3), np.uint8)
        for k, (_, r) in enumerate(L): y, x = k // cols * ny, k % cols * nx; im[y:y + ny, x:x + nx, :2] = np.load(r)
        Image.fromarray(im).save(sal / f"{d}.webp", lossless=True, quality=100, method=6)
    json.dump({"sat": e["sat"], "det": e["det"], "bbox": e["caja"], "step": STEP, "nx": nx, "ny": ny, "cols": cols, "enc": ENC, "dias": {d: [h for h, _ in L] for d, L in dias.items()}}, open(sal.parent / "nubes.json", "w"), separators=(",", ":"))
    print(ev, sum(map(len, dias.values())), "de", len(T), "imágenes,", round(sum(f.stat().st_size for f in sal.iterdir()) / 1e6, 1), "MB")


if __name__ == "__main__": main(*sys.argv[1:])
