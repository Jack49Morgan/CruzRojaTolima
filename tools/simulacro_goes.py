#!/usr/bin/env python3
"""GOES-16 ABI banda 13 (infrarrojo 10,3 µm) para el simulacro Combeima 23 sep 2021.

Descarga los archivos Full Disk L2 CMIP C13 del bucket público noaa-goes16 (AWS Open Data, sin llave),
recorta la zona del Tolima, la pasa a una grilla lat/lon de 0,02° y la colorea como "nubes" (topes fríos =
tormentas) en PNG transparentes: data/simulacro/combeima-2021/goes/AAAAMMDDTHHMM.png (hora UTC).
También guarda la temperatura mínima de topes sobre la cuenca alta del Combeima en goes.json.
Uso: python3 tools/simulacro_goes.py  (necesita numpy, h5py, pyproj, pillow)
"""
import datetime as dt, json, os, re, sys, urllib.request, concurrent.futures as cf
import numpy as np, h5py
from pyproj import Proj
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "goes")
W, E, S, N, STEP = -77.5, -73.0, 1.5, 6.5, 0.02
CUENCA = (-75.42, -75.22, 4.42, 4.62)   # cuenca alta del Combeima (Juntas, El Silencio, Villa Restrepo)
BUCKET = "https://noaa-goes16.s3.amazonaws.com"
TMP = "/tmp/goes-sim"

def tiempos():
    t, fin = dt.datetime(2021, 9, 21, 5), dt.datetime(2021, 9, 24, 5)   # 21 sep 00:00 → 24 sep 00:00 hora Colombia
    while t <= fin:
        yield t
        fino = dt.datetime(2021, 9, 22, 23) <= t < dt.datetime(2021, 9, 23, 17)   # 22 sep 18:00 → 23 sep 12:00 local cada 10 min
        t += dt.timedelta(minutes=10 if fino else 60)

def listar(t):
    pre = f"ABI-L2-CMIPF/{t:%Y}/{t.timetuple().tm_yday:03d}/{t:%H}/"
    x = urllib.request.urlopen(f"{BUCKET}/?list-type=2&prefix={pre}OR_ABI-L2-CMIPF-M6C13", timeout=60).read().decode()
    return re.findall(r"<Key>([^<]+)</Key>", x)

def colorear(bt):
    h, w = bt.shape
    rgba = np.zeros((h, w, 4), np.uint8)
    ok = np.isfinite(bt)
    # nubes medias/bajas: gris con transparencia creciente al enfriarse
    g = ok & (bt < 290) & (bt >= 250)
    f = (290 - bt[g]) / 40
    v = (140 + 100 * f).astype(np.uint8)
    rgba[g] = np.stack([v, v, v, (f * 190).astype(np.uint8)], -1)
    # topes fríos (convección): azul → verde → amarillo → rojo → magenta
    paleta = [(250, (120, 200, 255)), (235, (40, 90, 230)), (225, (40, 200, 80)), (215, (250, 230, 40)),
              (205, (245, 120, 20)), (195, (220, 20, 30)), (180, (200, 40, 200)), (160, (255, 255, 255))]
    c = ok & (bt < 250)
    b = np.clip(bt[c], 160, 250)
    ts = np.array([p[0] for p in paleta], float)[::-1]
    cols = np.array([p[1] for p in paleta], float)[::-1]
    out = np.stack([np.interp(b, ts, cols[:, k]) for k in range(3)], -1)
    rgba[c] = np.concatenate([out.astype(np.uint8), np.full((len(b), 1), 215, np.uint8)], -1)
    return rgba

def malla(f):
    p = f["goes_imager_projection"].attrs
    h = float(p["perspective_point_height"][0])
    pr = Proj(proj="geos", h=h, lon_0=float(p["longitude_of_projection_origin"][0]), sweep="x",
              a=float(p["semi_major_axis"][0]), b=float(p["semi_minor_axis"][0]))
    lons = np.arange(W + STEP / 2, E, STEP); lats = np.arange(N - STEP / 2, S, -STEP)
    LO, LA = np.meshgrid(lons, lats)
    X, Y = pr(LO, LA)
    xs, ys = f["x"].attrs, f["y"].attrs
    ix = np.rint((X / h - xs["add_offset"][0]) / xs["scale_factor"][0]).astype(int)
    iy = np.rint((Y / h - ys["add_offset"][0]) / ys["scale_factor"][0]).astype(int)
    return ix, iy, LO, LA

MALLA = None
def procesar(t):
    global MALLA
    nombre = f"{t:%Y%m%dT%H%M}"
    png = os.path.join(OUT, nombre + ".png")
    keys = [k for k in listar(t) if f"_s{t:%Y}{t.timetuple().tm_yday:03d}{t:%H%M}" in k]
    if not keys:
        return nombre, None
    os.makedirs(TMP, exist_ok=True)
    tmp = os.path.join(TMP, nombre + ".nc")
    urllib.request.urlretrieve(f"{BUCKET}/{keys[0]}", tmp)
    try:
        with h5py.File(tmp, "r") as f:
            if MALLA is None:
                MALLA = malla(f)
            ix, iy, LO, LA = MALLA
            c = f["CMI"]
            x0, x1, y0, y1 = ix.min(), ix.max() + 1, iy.min(), iy.max() + 1
            raw = c[y0:y1, x0:x1].view(np.uint16).astype(float)
            raw[raw == 65535] = np.nan
            bt = raw * c.attrs["scale_factor"][0] + c.attrs["add_offset"][0]
            bt = bt[iy - y0, ix - x0]
    finally:
        os.remove(tmp)
    Image.fromarray(colorear(bt), "RGBA").quantize(colors=96, method=Image.Quantize.FASTOCTREE).save(png, optimize=True)
    m = (LO >= CUENCA[0]) & (LO <= CUENCA[1]) & (LA >= CUENCA[2]) & (LA <= CUENCA[3])
    return nombre, round(float(np.nanmin(bt[m])) - 273.15, 1)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    ts = list(tiempos())
    procesar(ts[0])   # crea la malla una vez
    res = {}
    with cf.ThreadPoolExecutor(6) as ex:
        for nombre, tmin in ex.map(procesar, ts):
            res[nombre] = tmin
            print(nombre, tmin, flush=True)
    meta = {"fuente": "NOAA GOES-16 ABI L2 CMIP Full Disk banda 13 (10,3 µm), AWS Open Data noaa-goes16",
            "bounds": [[S, W], [N, E]], "hora": "UTC",
            "frames": [{"t": k, "tmin_cuenca_c": v} for k, v in sorted(res.items()) if v is not None]}
    json.dump(meta, open(os.path.join(OUT, "..", "goes.json"), "w"), ensure_ascii=False, separators=(",", ":"))
