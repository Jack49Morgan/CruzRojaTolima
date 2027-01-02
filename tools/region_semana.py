#!/usr/bin/env python3
"""🌎 Rain and clouds of the last 7 days from Central America to the Amazon, for the animation of the Visor de lluvia 3D (Jack 2027-01-01,
after NASA's page "Near Real-Time Global Precipitation").

One image every 30 minutes, the same minute for both:
  clouds  GOES-19 band 13 (10.3 µm), ABI-L2-CMIPF of NOAA's open bucket noaa-goes19: temperature of the cloud tops, on a 0.05° grid
  rain    PARDIG, Google DeepMind's satellite rain (tools/pardig.py), 0.1°, mm/h. It comes 2 to 8 hours late, and the animation ends where it ends.
Values as published. An image that is missing stays missing: the page says so and nothing is filled in here.

Writes in <carpeta>, which is published as the branch "region-datos" (a push only when something changed):
  n-AAAAMMDDTHH.webp  clouds of 6 hours (HH = 00, 06, 12, 18 UTC), 12 tiles in 4 columns; byte = K - 164, 0 = no data. Lossy: only for drawing.
  l-AAAAMMDDTHH.png   rain of the same 6 hours; byte = 29 × log2(1 + 4 × mm/h), 0 = less than 0.1 mm/h, 255 = no data. Lossless.
  region.json         the grids and, per 6 hours, which of the 12 tiles have clouds (n) and rain (l)
At most REGION_MAX new cloud images per run (24 MB each), the newest first: the first week fills up over several runs of the loop in goes-productos.yml.

Uso: python3 tools/region_semana.py <carpeta> [carpeta temporal]
"""
import concurrent.futures as cf, json, os, sys, threading, time
from datetime import datetime, timedelta, timezone

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goes_productos as gp  # noqa: E402
import pardig  # noqa: E402

W, S, E, N = -88, -6, -64, 16
CN, CL = 0.05, 0.1                            # clouds and rain, degrees per cell
NXN, NYN, NXL, NYL = 480, 440, 240, 220
DIAS, PASO, POR, COLS = 7, timedelta(minutes=30), 12, 4
MAX = int(os.environ.get("REGION_MAX", "48"))
# every cloud cell is the mean of 2 × 2 points (the image has about 2 km, the cell 5.5 km)
LATN, LONN = N - CN / 4 - CN / 2 * np.arange(NYN * 2), W + CN / 4 + CN / 2 * np.arange(NXN * 2)
# PARDIG's cells are centred on whole tenths, so the rain grid starts half a rain cell outside the cloud grid (caja_l)
LATL, LONL = N - CL * np.arange(NYL), W + CL * np.arange(NXL)
FILAS, COLUM = np.rint((LATL + 90) * 10).astype(int), np.rint((LONL + 360) * 10).astype(int)

UNO = threading.Lock()                       # the NetCDF library cannot read two files at once


def nubes(t):
    try:
        k = gp.find_key("https://noaa-goes19.s3.amazonaws.com", "tb", t)
        if not k:
            return None
        d = gp.get(f"https://noaa-goes19.s3.amazonaws.com/{k}")
        with UNO:
            f = gp.read_field(d, gp.SRC["tb"][1], LATN, LONN).reshape(NYN, 2, NXN, 2)
        q = np.isfinite(f).sum((1, 3))
        v = np.nansum(f, (1, 3)) / np.maximum(q, 1)
        return np.where(q > 0, np.clip(np.rint(v - 164), 1, 255), 0).astype("u1")
    except Exception as e:  # noqa: BLE001
        print(f"nubes {t:%d/%m %H:%M}: {e}", file=sys.stderr)
        return None


def lluvia(t):
    v = pardig.leer(t, FILAS, COLUM)
    if v is None:
        return None
    mm = v.reshape(NYL, NXL) / 100
    return np.where(v.reshape(NYL, NXL) == 65535, 255, np.where(mm < .1, 0, np.minimum(np.rint(29 * np.log2(1 + 4 * mm)), 254))).astype("u1")


TIPOS = {"n": (nubes, NXN, NYN, "webp"), "l": (lluvia, NXL, NYL, "png")}


def main(w, tmp):
    os.makedirs(w, exist_ok=True)
    os.makedirs(tmp, exist_ok=True)
    fj = os.path.join(w, "region.json")
    try:
        with open(fj) as f:
            viejo = {b["k"]: b for b in json.load(f)["b"]}
    except (OSError, ValueError, KeyError):
        viejo = {}
    pub = [t for t in pardig.publicadas(datetime.now(timezone.utc) - timedelta(days=DIAS, hours=12)) if t.minute % 30 == 0]
    if not pub:
        sys.exit("Región: Google no tiene imágenes")
    fin = pub[-1]
    ini = fin - timedelta(days=DIAS)
    bloque = lambda t: t.replace(hour=t.hour - t.hour % 6, minute=0)  # noqa: E731
    sitio = lambda t: int((t - bloque(t)) / PASO)  # noqa: E731
    horas = [ini + i * PASO for i in range(DIAS * 48 + 1)]
    hay = lambda c, t: sitio(t) in viejo.get(f"{bloque(t):%Y%m%dT%H}", {}).get(c, [])  # noqa: E731
    pubs, nuevas = set(pub), {}
    for c, (leer, *_), hilos in (("l", TIPOS["l"], 6), ("n", TIPOS["n"], 4)):
        faltan = [t for t in reversed(horas) if not hay(c, t) and (c == "n" or t in pubs)][:MAX if c == "n" else 400]
        with cf.ThreadPoolExecutor(hilos) as ex:
            for t, v in zip(faltan, ex.map(leer, faltan)):
                if v is not None:
                    nuevas[c, t] = v
    salida, cambia = [], False
    for b in sorted({bloque(t) for t in horas}):
        k = f"{b:%Y%m%dT%H}"
        o = viejo.get(k, {"k": k, "n": [], "l": []})
        for c, (_, nx, ny, ext) in TIPOS.items():
            mias = {sitio(t): v for (cc, t), v in nuevas.items() if cc == c and bloque(t) == b}
            if not mias:
                continue
            f, crudo = os.path.join(w, f"{c}-{k}.{ext}"), os.path.join(tmp, f"{c}-{k}.npy")   # the raw copy avoids squeezing the clouds again and again
            hoja = np.load(crudo) if os.path.exists(crudo) else np.asarray(Image.open(f).convert("L")).copy() if o[c] and os.path.exists(f) else np.zeros((ny * (POR // COLS), nx * COLS), "u1")
            for i, v in mias.items():
                y, x = i // COLS * ny, i % COLS * nx
                hoja[y:y + ny, x:x + nx] = v
            np.save(crudo, hoja)
            Image.fromarray(hoja, "L").save(f, **({"quality": 62, "method": 5} if ext == "webp" else {"optimize": True}))
            o[c] = sorted({*o[c], *mias})
            o["v"] = int(time.time())
            cambia = True
        if o["n"] or o["l"]:
            salida.append(o)
    vivos = {o["k"] for o in salida}
    for carpeta in (w, tmp):
        for f in os.listdir(carpeta):
            if f[:2] in ("n-", "l-") and f[2:].split(".")[0] not in vivos:
                os.remove(os.path.join(carpeta, f))
    if cambia:
        with open(fj + ".tmp", "w") as f:
            json.dump({"ini": int(ini.timestamp()), "fin": int(fin.timestamp()), "paso": 1800, "cols": COLS, "por": POR, "n": [NXN, NYN], "l": [NXL, NYL], "caja_n": [W, S, E, N],
                       "caja_l": [W - CL / 2, round(S + CL / 2, 2), E - CL / 2, N + CL / 2], "b": salida}, f, separators=(",", ":"))
        os.replace(fj + ".tmp", fj)
    print(f"Región: {sum(c == 'n' for c, _ in nuevas)} imágenes de nubes y {sum(c == 'l' for c, _ in nuevas)} de lluvia nuevas; {sum(len(o['n']) for o in salida)} y {sum(len(o['l']) for o in salida)} guardadas, hasta {fin:%d/%m %H:%M} UTC")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else sys.argv[1].rstrip("/") + "-tmp")
