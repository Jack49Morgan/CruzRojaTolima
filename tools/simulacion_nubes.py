#!/usr/bin/env python3
"""Clouds and GOES rain of an event for the Simulación pages: height of the cloud tops, infrared temperature and rain rate, as NOAA published them.

Sources (NOAA open buckets, no key), only regridded to 0.02° (nearest pixel):
  ht  cloud-top height, ACHA: ABI-L2-ACHA2KMF (2 km) for GOES-19; in 2021 and January 2023 GOES-16 only had ABI-L2-ACHAF (10 km)
  tb  temperature seen by band 13 (10.3 µm infrared), ABI-L2-CMIPF, 2 km
  rr2 rain rate RRQPE, ABI-L2-RRQPEF, 2 km (mm/h): NOAA's estimate from the satellite. Only good quality (DQF 0). Named rr2 because
      gotas3d.js asks for it by that name; in the tablero rr2 is the product that replaced this one in November 2026
Good and degraded heights are kept (DQF 0 and 1), as in tools/goes_productos.py; the rest stay empty.
Output, read by simulacion-nubes.js:
  nubes/<YYYYMMDD>.webp  one UTC day, lossless: a grid of `cols` pictures of nx × ny; red = ht, green = tb, blue = rr2; value = b + (byte - 1) * a, 0 = no data
  nubes.json             {sat, det (km), bbox, step, nx, ny, cols, enc, dias: {day: ["HHMM", ...]}}
Only the crop is read from each file, so one image takes a few seconds.
What is already in nubes/ is not downloaded again: only the images or products that are missing.
Mocoa 2017 is not here: GOES-16 was in testing and NOAA has neither cloud height nor rain for that date.
Usage: python3 tools/simulacion_nubes.py monteria-2026|combeima-2021|quetame-2023|rosas-2023 /tmp/nubes     Needs numpy, pillow, h5py, s3fs.
"""
import datetime as dt, json, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent / "data"; D = dt.datetime; H = dt.timedelta(hours=1); M10 = dt.timedelta(minutes=10); STEP = .02
ENC = {"ht": {"a": .1, "b": 0, "u": "km"}, "tb": {"a": 1, "b": 164, "u": "K"}, "rr2": {"a": .4, "b": 0, "u": "mm/h"}}


def cada(a, b, paso):
    while a <= b: yield a; a += paso


EVENTOS = {   # times in UTC (Colombia + 5 h)
    "monteria-2026": dict(dir="simulacion/monteria-2026", cubo="noaa-goes19", sat="GOES-19", ht="ABI-L2-ACHA2KMF", det=2, caja=(-77.2, 7.0, -74.7, 10.0), t=list(cada(D(2026, 1, 30, 5), D(2026, 3, 1, 5), H))),
    "quetame-2023": dict(dir="simulacion/quetame-2023", cubo="noaa-goes16", sat="GOES-16", ht="ABI-L2-ACHA2KMF", det=2, caja=(-75.1, 2.9, -72.6, 5.7), t=list(cada(D(2023, 7, 17, 17), D(2023, 7, 18, 11), M10))),
    "rosas-2023": dict(dir="simulacion/rosas-2023", cubo="noaa-goes16", sat="GOES-16", ht="ABI-L2-ACHAF", det=10, caja=(-78.0, 1.0, -75.5, 3.5), t=list(cada(D(2023, 1, 4, 5), D(2023, 1, 19, 5), H))),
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


def cuadro(ev, t, sal, tiene):
    """One image: ht and tb (unless the page already has them) and rr2, as bytes."""
    global _fs
    import s3fs
    if sal.exists(): return
    if _fs is None: _fs = s3fs.S3FileSystem(anon=True, default_block_size=2 ** 19, default_cache_type="readahead")
    e = EVENTOS[ev]; n, m, *_ = malla(e["caja"])
    def busca(prod, filtro=""):
        try: return next((x for x in _fs.ls(f"{e['cubo']}/{prod}/{t:%Y}/{t:%j}/{t:%H}") if f"_s{t:%Y%j%H%M}"[:-1] in x and filtro in x), None)
        except FileNotFoundError: return None
    for i in range(4):
        try:
            o = np.zeros((m, n, 3), np.uint8)
            if not tiene:
                r = busca(e["ht"]), busca("ABI-L2-CMIPF", "M6C13_")
                if None in r: print(t, "NOAA no tiene altura o infrarrojo", flush=True); return
                ht = lee(r[0], "HT", e["caja"], 1) / 1000; ht[ht <= 0] = np.nan; tb = lee(r[1], "CMI", e["caja"], 0)
                if np.isnan(tb).mean() > .05: print(t, "imagen incompleta", flush=True); return
                o[..., 0], o[..., 1] = codifica("ht", ht), codifica("tb", tb)
            r = busca("ABI-L2-RRQPEF")
            if r: o[..., 2] = codifica("rr2", lee(r, "RRQPE", e["caja"], 0))
            else: print(t, "NOAA no tiene lluvia RRQPE", flush=True)
            np.save(sal, o); return
        except Exception as x:
            if i == 3: print(t, repr(x)[:160], flush=True)
            time.sleep(3 * (i + 1))


def main(ev, tmp):
    e = EVENTOS[ev]; tmp = Path(tmp) / ev; tmp.mkdir(parents=True, exist_ok=True); T = e["t"]; R = [tmp / f"{t:%Y%m%dT%H%M}.npy" for t in T]
    nx, ny, *_ = malla(e["caja"]); cols = 6; dias = {}; sal = RAIZ / e["dir"] / "nubes"; sal.mkdir(exist_ok=True); jn = sal.parent / "nubes.json"; ya = {}
    if jn.exists():
        J = json.load(open(jn))
        for d, hs in J["dias"].items():
            a = np.array(Image.open(sal / f"{d}.webp").convert("RGB"))
            for k, h in enumerate(hs): y, x = k // cols * ny, k % cols * nx; ya[f"{d}T{h}"] = a[y:y + ny, x:x + nx], "rr2" in J["enc"]
    falta = [(t, r) for t, r in zip(T, R) if not ya.get(r.stem, (0, 0))[1]]
    with ProcessPoolExecutor(12) as ex: list(ex.map(cuadro, *zip(*[(ev, t, r, r.stem in ya) for t, r in falta]))) if falta else None
    for t, r in zip(T, R):
        c = None
        if r.stem in ya: c = ya[r.stem][0].copy()
        if r.exists(): q = np.load(r); c = q if c is None else np.dstack([c[..., :2], q[..., 2]])
        if c is not None: dias.setdefault(f"{t:%Y%m%d}", []).append((f"{t:%H%M}", c))
    for d, L in dias.items():
        im = np.zeros((-(-len(L) // cols) * ny, cols * nx, 3), np.uint8)
        for k, (_, c) in enumerate(L): y, x = k // cols * ny, k % cols * nx; im[y:y + ny, x:x + nx] = c
        Image.fromarray(im).save(sal / f"{d}.webp", lossless=True, quality=100, method=6)
    json.dump({"sat": e["sat"], "det": e["det"], "bbox": e["caja"], "step": STEP, "nx": nx, "ny": ny, "cols": cols, "enc": ENC, "dias": {d: [h for h, _ in L] for d, L in dias.items()}}, open(jn, "w"), separators=(",", ":"))
    C = [c[..., 2] for L in dias.values() for _, c in L]
    print(ev, len(C), "de", len(T), "imágenes,", sum(bool(c.any()) for c in C), "con lluvia RRQPE, máx.", round((max(int(c.max()) for c in C) - 1) * ENC["rr2"]["a"], 1), "mm/h,", round(sum(f.stat().st_size for f in sal.iterdir()) / 1e6, 1), "MB")


if __name__ == "__main__": main(*sys.argv[1:])
