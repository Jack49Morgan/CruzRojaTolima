#!/usr/bin/env python3
"""Rayos GOES-16 GLM (Geostationary Lightning Mapper) para el simulacro Combeima 2021.

Lee los archivos GLM-L2-LCFA (cada 20 s) del bucket público noaa-goes16 (AWS Open Data, sin llave) entre el
21 sep 07:00 y el 23 sep 13:00 hora Colombia y guarda los destellos (flashes) dentro del recuadro del Tolima central.
Salida: data/simulacro/combeima-2021/rayos.json  {"t0": "2021-09-20T00:00", "f": [[minuto desde t0, lat, lon], ...]}
"""
import datetime as dt, io, json, os, re, urllib.request, concurrent.futures as cf
import numpy as np, h5py

B = "https://noaa-goes16.s3.amazonaws.com"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "rayos.json")
W, E, S, N = -76.3, -74.3, 3.5, 5.5
T0 = dt.datetime(2021, 9, 20, 5)            # 20 sep 00:00 hora Colombia, en UTC
INI, FIN = dt.datetime(2021, 9, 21, 12), dt.datetime(2021, 9, 23, 18)

def claves(h):
    pre = f"GLM-L2-LCFA/{h:%Y}/{h.timetuple().tm_yday:03d}/{h:%H}/"
    x = urllib.request.urlopen(f"{B}/?list-type=2&prefix={pre}", timeout=60).read().decode()
    return re.findall(r"<Key>([^<]+)</Key>", x)

def leer(k):
    for _ in range(3):
        try:
            data = urllib.request.urlopen(f"{B}/{k}", timeout=60).read(); break
        except Exception:
            data = None
    if not data:
        return []
    with h5py.File(io.BytesIO(data), "r") as f:
        if "flash_lat" not in f or f["flash_lat"].shape[0] == 0:
            return []
        def v(n):
            d = f[n]; a = d[:].astype(float)
            if d.attrs.get("_Unsigned", b"") in (b"true", "true"): a = d[:].view(np.uint16 if d.dtype == np.int16 else np.uint32).astype(float)
            return a * d.attrs.get("scale_factor", [1])[0] + d.attrs.get("add_offset", [0])[0]
        lat, lon, off = v("flash_lat"), v("flash_lon"), v("flash_time_offset_of_first_event")
        m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})", k)
        t = dt.datetime(int(m[1]), 1, 1) + dt.timedelta(days=int(m[2]) - 1, hours=int(m[3]), minutes=int(m[4]), seconds=int(m[5]))
        ok = (lat >= S) & (lat <= N) & (lon >= W) & (lon <= E)
        return [[round(((t - T0).total_seconds() + o) / 60, 1), round(a, 3), round(b, 3)] for a, b, o in zip(lat[ok], lon[ok], off[ok])]

if __name__ == "__main__":
    horas, h = [], INI
    while h < FIN:
        horas.append(h); h += dt.timedelta(hours=1)
    with cf.ThreadPoolExecutor(8) as ex:
        ks = [k for lst in ex.map(claves, horas) for k in lst]
    print(len(ks), "archivos", flush=True)
    fl = []
    with cf.ThreadPoolExecutor(32) as ex:
        for i, r in enumerate(ex.map(leer, ks)):
            fl += r
            if i % 1000 == 0: print(i, len(fl), flush=True)
    fl.sort()
    json.dump({"fuente": "NOAA GOES-16 GLM L2 LCFA (destellos), AWS Open Data noaa-goes16", "t0": "2021-09-20T00:00",
               "bbox": [W, S, E, N], "f": fl}, open(OUT, "w"), separators=(",", ":"))
    print(len(fl), "destellos")
