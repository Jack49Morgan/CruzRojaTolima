#!/usr/bin/env python3
"""ERA5 (ECMWF) para el Simulacro del Combeima 2021: humedad del suelo
(swvl1 0-7 cm, swvl2 7-28 cm, swvl3 28-100 cm, m3/m3) y CAPE (J/kg) por hora,
agosto-septiembre 2021, en la celda 0.25° 4.5 N, -75.25 (cuenca alta del Combeima).

Fuente: espejo NSF NCAR de ERA5 en AWS (nsf-ncar-era5, e5.oper.an.sfc), leído por
rangos HTTP sin descargar los archivos completos. Salida:
data/simulacro/combeima-2021/era5.json
Uso: python3 tools/simulacro_era5.py   (pip install fsspec aiohttp h5py numpy)
"""
import json, os, sys
import fsspec, h5py, numpy as np

B = "https://nsf-ncar-era5.s3.amazonaws.com/e5.oper.an.sfc/{m}/e5.oper.an.sfc.{v}.ll025sc.{a}_{b}.nc"
LAT, LON = 4.5, 284.75
MESES = [("202108", "2021080100", "2021083123"), ("202109", "2021090100", "2021093023")]
VARS = ["128_039_swvl1", "128_040_swvl2", "128_041_swvl3", "128_059_cape"]
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "era5.json")

def main():
    serie, t0 = {}, None
    for m, a, b in MESES:
        for v in VARS:
            url = B.format(m=m, v=v, a=a, b=b)
            with fsspec.open(url, "rb", block_size=2**20) as fh, h5py.File(fh, "r") as f:
                k = v.split("_")[-1]
                name = [x for x in f.keys() if x.upper() == k.upper()][0]
                lat = f["latitude"][:]; lon = f["longitude"][:]
                i = int(np.argmin(abs(lat - LAT))); j = int(np.argmin(abs(lon - LON)))
                vals = f[name][:, i, j]
                t = f["time"][:]
                if t0 is None: t0 = int(t[0])
                print(v, m, len(vals), file=sys.stderr)
                d = 0 if k == "cape" else 3
                serie.setdefault(k, []).extend(round(float(x), d) for x in vals)
    # t0 = horas desde 1900-01-01 UTC del primer dato (2021-08-01 00 UTC)
    out = {"fuente": "ERA5 (ECMWF/Copernicus) vía NSF NCAR en AWS", "celda": [LAT, LON - 360],
           "t0": "2021-08-01T00:00Z", "paso_h": 1, **serie}
    json.dump(out, open(OUT, "w"), separators=(",", ":"))
    print("OK", OUT, {k: len(v) for k, v in serie.items()}, file=sys.stderr)

if __name__ == "__main__":
    main()
