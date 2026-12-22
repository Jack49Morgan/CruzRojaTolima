"""Elevation tiles of the whole site (relieve.js), from the best DEM that is free to use in each place.

  1. Where there is an IGAC terrain model (MDT, 5 to 10 m, bare ground): that one, passed with --igac.
  2. Everywhere else: Copernicus DEM GLO-30 (ESA / Airbus, TanDEM-X 2011-2015, 30 m, AWS open data, no key).
Outside this box relieve.js falls back to the Mapzen/AWS Terrain Tiles (SRTM), which the site used for everything before.

Writes data/relieve/:
  {z}/{x}/{y}.webp   256 px Web Mercator tiles, "terrarium" encoding (metres = R*256 + G + B/256 - 32768), lossless, steps of 0.5 m.
                     z 7-12 for Tolima and ~15 km around, z 13 for Tolima and 2 km around, z 14 only where there is IGAC data
  indice.json        which tiles exist (per zoom: x -> list of y ranges), the sources, and the IGAC footprints

  pip install rasterio numpy pillow shapely scipy
  python3 tools/relieve_tiles.py --copernicus DIR [--igac DIR]     # tools/igac_mdt.py downloads the IGAC ones. DIR: folder with the GeoTIFFs (Copernicus: Copernicus_DSM_COG_10_*.tif)
"""
import argparse, glob, json, math, os, re, shutil, tempfile
from multiprocessing import Pool
import numpy as np, rasterio, shapely
from rasterio.enums import Resampling
from rasterio.features import rasterize, shapes
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds
from PIL import Image
from shapely.geometry import MultiPolygon, Polygon, box, mapping, shape
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "relieve")
R = 20037508.342789244
PASO = 0.5                       # m; far below the error of either DEM, and it halves the files
MARGEN = 0.14                    # degrees around Tolima for z <= 12
ZMIN, ZCOP, ZIGAC = 7, 13, 14
BLEND = 60                       # m: the IGAC model fades into Copernicus over this distance, so there is no step at its edge


def merc(p):
    return shapely.transform(p, lambda c: np.column_stack([c[:, 0] * R / 180, np.log(np.tan(np.pi / 4 + np.radians(c[:, 1]) / 2)) * R / np.pi]))


def tolima():
    js = open(os.path.join(ROOT, "limites-tolima.js"), encoding="utf8").read()
    raw = json.loads(re.search(r"window\.TOLIMA_DEP\s*=\s*(\[.*?\]);", js, re.S).group(1))
    return MultiPolygon([Polygon([(lo, la) for la, lo in p[0]]) for p in raw]).buffer(0)


def caja(z, x, y):
    s = 2 * R / 2 ** z
    return -R + x * s, R - (y + 1) * s, -R + (x + 1) * s, R - y * s


def tiles_de(geom, z):
    w, s, e, n = geom.bounds
    k = 2 * R / 2 ** z
    g = shapely.prepared.prep(geom)
    return [(z, x, y) for x in range(int((w + R) // k), int((e + R) // k) + 1) for y in range(int((R - n) // k), int((R - s) // k) + 1)
            if g.intersects(box(*caja(z, x, y)))]


_ds = {}


def leer(path, b, px, rs):
    """a tile (px × px) of a GeoTIFF in Web Mercator; NaN where it has no data"""
    if path not in _ds:
        _ds[path] = rasterio.open(path)
    ds = _ds[path]
    with WarpedVRT(ds, crs="EPSG:3857", transform=from_bounds(*b, px, px), width=px, height=px, resampling=rs,
                   src_nodata=ds.nodata, nodata=-32768, dtype="float32") as v:
        a = v.read(1)
    a[(a <= -500) | (a > 6500)] = np.nan
    return a


def mosaico(srcs, z, b, px=256, pad=0):
    k = (b[2] - b[0]) / px * pad
    b2 = (b[0] - k, b[1] - k, b[2] + k, b[3] + k); n = px + 2 * pad
    o = np.full((n, n), np.nan, "float32")
    for path, bb, res in srcs:
        if bb[0] >= b2[2] or bb[2] <= b2[0] or bb[1] >= b2[3] or bb[3] <= b2[1]:
            continue
        cel = 2 * R / 2 ** z / 256
        a = leer(path, b2, n, Resampling.average if cel > res * 1.3 else Resampling.cubic)
        o = np.where(np.isnan(o), a, o)
    return o


def distancia(ok, m):
    """approx. distance in cells (up to m) from each valid cell to the nearest hole"""
    d = np.where(ok, float(m), 0.0)
    for _ in range(m):
        p = np.pad(d, 1, constant_values=float(m))
        d = np.minimum(d, 1 + np.minimum.reduce([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])) * ok
    return d


def hacer(a):
    (z, x, y), cop, igac = a
    b = caja(z, x, y); cel = (b[2] - b[0]) / 256
    h = mosaico(cop, z, b)
    if igac:
        m = max(1, min(16, round(BLEND / cel)))
        g = mosaico(igac, z, b, pad=m); ok = np.isfinite(g)
        if ok.any():
            w = (distancia(ok, m) / m)[m:-m, m:-m]; g = np.nan_to_num(g)[m:-m, m:-m]
            h = np.where(w > 0, np.where(np.isnan(h), g, g * w + np.nan_to_num(h) * (1 - w)), h)
    if np.isnan(h).all():
        return None
    v = np.rint((np.nan_to_num(h, nan=0) + 32768) / PASO) * PASO
    rgb = np.dstack([v // 256, v % 256, (v % 1) * 256]).astype(np.uint8)
    f = os.path.join(OUT, str(z), str(x), f"{y}.webp"); os.makedirs(os.path.dirname(f), exist_ok=True)
    Image.fromarray(rgb, "RGB").save(f, "WEBP", lossless=True, quality=90, method=5)
    return z, x, y, os.path.getsize(f)


def limpia(a):
    """copy of an IGAC GeoTIFF without the zones that are plainly wrong. The Planadas model (2019), for one, has a whole block
    hundreds of metres off. Rule: where the median difference with Copernicus over ~600 m is more than 40 m (forest explains up
    to ~30 m) the zone is dropped and Copernicus stays. Also returns the share dropped."""
    path, cop, out = a
    from scipy.ndimage import binary_dilation, median_filter
    with rasterio.open(path) as d:
        z = d.read(1).astype("float32"); z[(z < 100) | (z > 6000)] = np.nan
        k = max(1, round(60 / d.res[0])); h, w = -(-d.height // k), -(-d.width // k)
        T = d.transform * d.transform.scale(k)
        p = np.full((h * k, w * k), np.nan, "float32"); p[:d.height, :d.width] = z
        p = p.reshape(h, k, w, k).transpose(0, 2, 1, 3).reshape(h, w, k * k)
        hay = np.isfinite(p); g = np.where(hay.any(-1), np.nansum(np.where(hay, p, 0), -1) / np.maximum(hay.sum(-1), 1), np.nan)
        c = np.full((h, w), np.nan, "float32")
        for q, _, _ in cop:
            with rasterio.open(q) as s, WarpedVRT(s, crs=d.crs, transform=T, width=w, height=h, resampling=Resampling.average, nodata=-32768, dtype="float32") as v:
                b = v.read(1); b[b < 100] = np.nan; c = np.where(np.isnan(c), b, c)
        e = c - g; malo = np.zeros((h, w), bool)
        if min(h, w) >= 11:
            ok = np.isfinite(e); m = median_filter(np.where(ok, e, 0), 11)
            malo = ok & ((np.abs(m) > 40) | (np.abs(e) > 120)); malo = binary_dilation(malo, iterations=3) & ok
        elif np.isfinite(e).any() and abs(np.nanmedian(e)) > 40:
            malo[:] = True
        z[np.repeat(np.repeat(malo, k, 0), k, 1)[:d.height, :d.width]] = np.nan
        f = os.path.join(out, os.path.basename(path)); pr = {**d.profile, "nodata": -32768, "dtype": "float32", "compress": "lzw"}
    with rasterio.open(f, "w", **pr) as o:
        o.write(np.where(np.isnan(z), -32768, z).astype("float32"), 1)
    n = np.isfinite(g).sum()
    return f, float((malo & np.isfinite(g)).sum() / max(1, n)), float(np.nanmedian(np.where(malo, np.nan, e))) if (~malo & np.isfinite(e)).any() else None


def fuente(path):
    with rasterio.open(path) as d:
        b = transform_bounds(d.crs, "EPSG:3857", *d.bounds, densify_pts=21)
        return path, b, (b[2] - b[0]) / d.width


def huella(path):
    """outline of the valid data of an IGAC GeoTIFF (lon/lat, ~100 m)"""
    with rasterio.open(path) as d, WarpedVRT(d, crs="EPSG:4326", src_nodata=d.nodata, nodata=-32768, dtype="float32") as v:
        k = max(1, round(0.001 / v.transform.a)); w, h = max(1, v.width // k), max(1, v.height // k)
        a = v.read(1, out_shape=(h, w)); tr = v.transform * v.transform.scale(v.width / w, v.height / h)
        ok = ((a > -500) & (a < 6500)).astype("uint8")
        return unary_union([shape(g) for g, c in shapes(ok, mask=ok == 1, transform=tr)]).simplify(0.001)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--copernicus", required=True); ap.add_argument("--igac"); o = ap.parse_args()
    cop = [fuente(f) for f in sorted(glob.glob(os.path.join(o.copernicus, "*.tif")))]
    ig = []
    if o.igac:
        lim = tempfile.mkdtemp(prefix="igac-")
        with Pool(os.cpu_count()) as pool:
            for f, malo, dif in pool.imap(limpia, [(f, cop, lim) for f in sorted(glob.glob(os.path.join(o.igac, "*.tif")))]):
                print(os.path.basename(f), f"zonas descartadas {malo:.1%}, Copernicus - IGAC {dif} m", flush=True)
                if malo < .95:
                    ig.append(fuente(f))
        ig.sort(key=lambda s: s[2])
    shutil.rmtree(OUT, ignore_errors=True)
    dep = tolima(); m = merc(dep)
    lejos, cerca = merc(box(*dep.buffer(MARGEN).bounds)), m.buffer(2000)
    T = [t for z in range(ZMIN, ZCOP) for t in tiles_de(lejos, z)] + tiles_de(cerca, ZCOP)
    hu = []
    if ig:
        for p, b, res in ig:
            n = os.path.splitext(os.path.basename(p))[0]; meta = o.igac + "/" + n + ".json"
            hu.append({"id": n, **(json.load(open(meta)) if os.path.exists(meta) else {}), "g": huella(p)})
        T += tiles_de(merc(unary_union([h["g"] for h in hu])), ZIGAC)
    with Pool(os.cpu_count()) as pool:
        res = [r for r in pool.imap_unordered(hacer, [(t, cop, ig) for t in T], chunksize=8) if r]
    idx = {}
    for z, x, y, _ in sorted(res):
        L = idx.setdefault(str(z), {}).setdefault(str(x), [])
        if L and L[-1][1] == y - 1: L[-1][1] = y
        else: L.append([y, y])
    red = lambda g: json.loads(json.dumps(mapping(g)), parse_float=lambda v: round(float(v), 4))
    json.dump({"z": idx, "copernicus": {"celda": 30, "caja": [round(v, 3) for v in dep.buffer(MARGEN).bounds]},
               "igac": [{**h, "g": red(h["g"])} for h in hu]}, open(os.path.join(OUT, "indice.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    for z in idx:
        q = [r[3] for r in res if str(r[0]) == z]; print("z" + z, len(q), "tiles", round(sum(q) / 1e6, 1), "MB")
