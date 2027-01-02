#!/usr/bin/env python3
"""🛰️ PARDIG, Google DeepMind's satellite rain, for the Visor de lluvia 3D (Jack 2026-12-27).

Global rain rate every 15 minutes on a 0.1° grid, made by a machine-learning model from several satellites. Public bucket gs://pardig_1, read over
plain HTTPS without an account (checked 2026-12-27). CC BY 4.0. Google publishes every 6 hours (about 00:40, 06:40, 12:40 and 18:40 UTC): the newest
image is 2 to 8 hours old. Each image is one 1.2 MB zstd chunk of the whole world, so the page cannot read it: this copy keeps only the Tolima.

Writes <carpeta>/pardig.png, one row per image and two bytes per cell (R × 256 + G = 0,01 mm/h, 65535 = no value), and pardig.json with the times
and the grid. Values as published, only m/h → mm/h. Missing images are left out, never filled in. Runs in the loop of goes-productos.yml.

Against IDEAM's gauges, 1 to 26 December 2026 (31 gauges, 700 complete days; r of the daily rain): PARDIG 0,72, NASA IMERG Early 0,38. PARDIG adds up
26 % less than the gauges, and of 25 days with 25 mm or more it gave 25 mm or more on only 4.

Uso: python3 tools/pardig.py <carpeta>
"""
import concurrent.futures as cf, json, os, sys, urllib.parse
from datetime import datetime, timedelta, timezone

import numpy as np
import urllib3
import zstandard
from PIL import Image

CUBO, RAIZ = "pardig_1", "NRT/zarr/2026_to_present/"
HORAS = 58                                    # the page goes back 24 h, sums up to 24 h, and the newest image can be 8 h old
NLA, NLO = 1801, 3600                         # latitude -90 to 90, longitude 0 to 359.9 (cell centres)
LA = np.arange(27, 56)[::-1] / 10             # 5.5 to 2.7 N, north first
LO = np.arange(-763, -737) / 10               # 76.3 to 73.8 W
FILAS, COLS = np.rint((LA + 90) * 10).astype(int), np.rint((LO + 360) * 10).astype(int)
_H = urllib3.PoolManager(maxsize=8, timeout=60, retries=urllib3.Retry(3, backoff_factor=1, status_forcelist=(429, 500, 502, 503)))


def publicadas(desde):
    """Times of the finished images from `desde` on (each folder gets an empty file "success" at the end)."""
    r, ficha = [], None
    while True:
        q = {"prefix": RAIZ, "startOffset": f"{RAIZ}{desde:%Y%m%dT%H%M%S}", "matchGlob": "**/success", "fields": "nextPageToken,items/name", "maxResults": 1000}
        if ficha:
            q["pageToken"] = ficha
        x = _H.request("GET", f"https://storage.googleapis.com/storage/v1/b/{CUBO}/o?{urllib.parse.urlencode(q)}")
        if x.status != 200:
            raise RuntimeError(f"lista de Google: HTTP {x.status}")
        d = json.loads(x.data)
        r += [datetime.strptime(i["name"][len(RAIZ):].split("/")[0], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc) for i in d.get("items", [])]
        ficha = d.get("nextPageToken")
        if not ficha:
            return sorted(r)


def leer(t, filas=FILAS, cols=COLS):
    """0,01 mm/h of each cell of our grid (or of another one: tools/region_semana.py), or None."""
    try:
        x = _H.request("GET", f"https://storage.googleapis.com/{CUBO}/{RAIZ}{t:%Y%m%dT%H%M%S}/predictions.zarr/precipitation/c/0/0")
        if x.status != 200:
            raise RuntimeError(f"HTTP {x.status}")
        a = np.frombuffer(zstandard.ZstdDecompressor().decompress(x.data, max_output_size=NLA * NLO * 4), "<f4")
        v = a.reshape(NLA, NLO)[np.ix_(filas, cols)] * 1e5                      # m/h → 0,01 mm/h
        return np.where(np.isfinite(v) & (v >= 0), np.minimum(np.rint(np.nan_to_num(v)), 65534), 65535).astype("u2").ravel()
    except Exception as e:  # noqa: BLE001
        print(f"PARDIG {t:%Y%m%dT%H%M}: {e}", file=sys.stderr)
        return None


def main(w):
    fj, fp = os.path.join(w, "pardig.json"), os.path.join(w, "pardig.png")
    fin = datetime.now(timezone.utc)
    desde, ya = fin - timedelta(hours=HORAS), {}
    try:
        with open(fj) as f:
            ts = json.load(f)["t"]
        a = np.asarray(Image.open(fp).convert("RGB")).astype("u2")
        if a.shape[:2] == (len(ts), len(LA) * len(LO)):
            ya = {datetime.fromtimestamp(t, timezone.utc): a[i, :, 0] * 256 + a[i, :, 1] for i, t in enumerate(ts)}
    except (OSError, ValueError, KeyError):
        pass
    faltan = [t for t in publicadas(desde) if t not in ya]
    with cf.ThreadPoolExecutor(6) as ex:
        nuevas = {t: v for t, v in zip(faltan, ex.map(leer, faltan)) if v is not None}
    todo = {t: v for t, v in sorted({**ya, **nuevas}.items()) if t >= desde}
    if not todo:
        sys.exit("PARDIG: ninguna imagen")
    if nuevas or len(todo) != len(ya):
        v = np.stack(list(todo.values()))
        Image.fromarray(np.dstack([v >> 8, v & 255, np.zeros_like(v)]).astype("u1"), "RGB").save(fp + ".tmp", "PNG", optimize=True)
        with open(fj + ".tmp", "w") as f:
            json.dump({"t": [int(t.timestamp()) for t in todo], "paso": 900, "nx": len(LO), "ny": len(LA), "caja": [-76.35, 2.65, -73.75, 5.55]}, f, separators=(",", ":"))
        os.replace(fp + ".tmp", fp)
        os.replace(fj + ".tmp", fj)
    print(f"PARDIG: {len(nuevas)} imágenes nuevas, {len(todo)} guardadas, la última {max(todo):%d/%m %H:%M} UTC")


if __name__ == "__main__":
    main(sys.argv[1])
