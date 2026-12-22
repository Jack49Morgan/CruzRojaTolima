"""Relief of Tolima for sismos3d.html, from the Copernicus GLO-30 DEM (AWS open data, no key).

Writes data/sismos3d/:
  relieve.webp  colour by altitude + hillshade, ~93 m pixels, transparent outside Tolima
  alt.bin       Int16 altitudes in metres, one of every 4 pixels (~370 m), row 0 = north; the 3D mesh and the text use it
  base.json     box, sizes, department outline (simplified), municipal seats

  pip install rasterio numpy pillow shapely
  AWS_NO_SIGN_REQUEST=YES python3 tools/sismos3d_relieve.py
"""
import json, os, re
import numpy as np, rasterio
from rasterio.merge import merge
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import Polygon, MultiPolygon
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "sismos3d"); os.makedirs(OUT, exist_ok=True)
W, S, E, N = -76.35, 2.70, -74.30, 5.45
RES, STEP = 1200, 4                      # pixels per degree, mesh step
BUCKET = "/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/"

def dem():
    srcs = []
    for la in range(2, 6):
        for lo in (75, 76, 77):
            n = f"Copernicus_DSM_COG_10_N{la:02d}_00_W{lo:03d}_00_DEM"
            srcs.append(rasterio.open(f"{BUCKET}{n}/{n}.tif"))
    a, _ = merge(srcs, bounds=(W, S, E, N), res=1 / RES, resampling=Resampling.average)
    return a[0].astype("float32")

def outline():
    js = open(os.path.join(ROOT, "limites-tolima.js"), encoding="utf8").read()
    raw = json.loads(re.search(r"window\.TOLIMA_DEP\s*=\s*(\[.*?\]);", js, re.S).group(1))
    return MultiPolygon([Polygon([(lo, la) for la, lo in p[0]], [[(lo, la) for la, lo in h] for h in p[1:]]) for p in raw])

RAMP = [(150, "#5f8f5a"), (500, "#86a765"), (1000, "#b3b975"), (1700, "#c9ad75"), (2500, "#b08a62"),
        (3300, "#94765f"), (4000, "#a39a92"), (4700, "#d6d3cf"), (5400, "#ffffff")]

def paint(z):
    xs = [r[0] for r in RAMP]; cs = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for _, c in RAMP], float)
    rgb = np.stack([np.interp(z, xs, cs[:, k]) for k in range(3)], -1)
    m = 111195 / RES
    gy, gx = np.gradient(z, m); gx = gx / np.cos(np.radians(4.1))
    # light from the north-west, 45 degrees up; true slopes, no exaggeration
    k = 1 / np.sqrt(1 + gx**2 + gy**2); L = np.array([-0.5, 0.5, 0.7071])
    shade = (-gx * L[0] + gy * L[1] + L[2]) * k       # rows run south, so +gy is a slope facing north
    f = np.clip(0.42 + 0.82 * shade, 0.25, 1.35)
    return np.clip(rgb * f[..., None], 0, 255).astype("uint8")

if __name__ == "__main__":
    z = dem(); H, Wd = z.shape
    dep = outline()
    tr = from_origin(W, N, 1 / RES, 1 / RES)
    big = rasterize([dep], (H * 2, Wd * 2), transform=from_origin(W, N, 0.5 / RES, 0.5 / RES), default_value=255, dtype="uint8")
    alpha = big.reshape(H, 2, Wd, 2).mean((1, 3)).astype("uint8")
    Image.fromarray(np.dstack([paint(z), alpha]), "RGBA").save(os.path.join(OUT, "relieve.webp"), quality=82, method=6)
    mesh = z[::STEP, ::STEP]
    np.round(mesh).astype("<i2").tofile(os.path.join(OUT, "alt.bin"))
    rings = [[[round(x, 4), round(y, 4)] for x, y in p.simplify(0.002).exterior.coords] for p in dep.geoms if p.area > 1e-3]
    json.dump({"caja": [W, S, E, N], "cols": mesh.shape[1], "filas": mesh.shape[0], "paso": STEP / RES, "borde": rings},
              open(os.path.join(OUT, "base.json"), "w"), separators=(",", ":"))
    print(z.shape, mesh.shape, [len(r) for r in rings], z[alpha > 128].min(), z[alpha > 128].max())
