"""Elevation tiles of the whole site (relieve.js), from the best DEM that is free to use in each place.

  1. Where there is an IGAC terrain model (MDT, 5 to 10 m, bare ground): that one, passed with --igac.
  2. Then GEM-15 v1.1, the bare-ground model (DTM, 15 m) of Google, passed with --gem (CC BY 4.0, public bucket, no key).
  3. Where GEM-15 has no data (cloudy high mountain, some forest, water): Copernicus DEM GLO-30 (ESA / Airbus, TanDEM-X 2011-2015,
     30 m, AWS open data, no key). It is a surface model, ~4 to 10 m above the ground, so near the edge of a gap it is shifted by the
     difference measured there with GEM-15, and that shift fades with distance (base()).
Checked 2026-12-29 against IGAC in 16 municipios: GEM-15 wins in all of them (RMSE 4.6 m, Copernicus 9.4 m; slopes over 25 degrees 6.1 and
12.2 m). In the real gaps of GEM-15 inside Chaparral, Ataco and Ortega the shift lowers the error of Copernicus from ~14 to ~10-11 m.
Outside this box relieve.js falls back to the Mapzen/AWS Terrain Tiles (SRTM), which the site used for everything before.

Writes data/relieve/:
  {z}/{x}/{y}.webp   256 px Web Mercator tiles, "terrarium" encoding (metres = R*256 + G + B/256 - 32768), lossless, steps of 0.5 m.
                     z 7-12 for Tolima and ~15 km around, z 13 for Tolima and 2 km around, z 14 only where there is IGAC data
  indice.json        which tiles exist (per zoom: x -> list of y ranges), the sources, and the IGAC footprints
  gem.png            1 bit, ~110 m cells over the box "gem.caja" of indice.json: white where the heights are GEM-15
z 13 (19 m) is enough for GEM-15: against IGAC, z 13 and z 14 tiles have the same error.

  pip install rasterio numpy pillow shapely scipy
  python3 tools/relieve_tiles.py --bajar DIR                       # downloads Copernicus and GEM-15 to DIR/copernicus and DIR/gem (~2.6 GB)
  python3 tools/relieve_tiles.py --copernicus DIR/copernicus --gem DIR/gem [--igac DIR]     # IGAC: tools/igac_mdt.py downloads them
  python3 tools/simulacion_relieve.py --base                       # z 7-8: fills what is outside these GeoTIFFs. Then raise VER in relieve.js
"""
import argparse, glob, json, math, os, re, shutil, tempfile, urllib.request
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


GEM = "https://storage.googleapis.com/climate-and-sustainability/gem-15_v1.1.0/p0_m80/"      # wm76s4 = the cell 76-75 W, 4-5 N
COP = "https://copernicus-dem-30m.s3.amazonaws.com/"
CELDAS = [(lo, la) for lo in (77, 76, 75) for la in (2, 3, 4, 5)]                              # 1 x 1 degree cells around Tolima
SUAVE, LEJOS = 120, 3000         # m: smoothing of the GEM-15 - Copernicus difference, and distance over which the shift fades


def bajar(d):
    from concurrent.futures import ThreadPoolExecutor
    L = []
    for lo, la in CELDAS:
        n = f"Copernicus_DSM_COG_10_N{la:02d}_00_W{lo:03d}_00_DEM"
        L += [(COP + f"{n}/{n}.tif", f"{d}/copernicus/{n}.tif"), (GEM + f"wm{lo}s{la}/dtm/zall/mosaic.tif", f"{d}/gem/wm{lo}s{la}.tif")]
    def uno(a):
        if not os.path.exists(a[1]):
            os.makedirs(os.path.dirname(a[1]), exist_ok=True); urllib.request.urlretrieve(a[0], a[1] + ".parte"); os.replace(a[1] + ".parte", a[1])
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(uno, L))


def base(cop, gem, caja_ll, out):
    """One 15 m GeoTIFF (UTM 18N) of the box: GEM-15, and Copernicus in its gaps, shifted to meet it. Also the mask of GEM-15 (lon/lat)."""
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    crs, c = "EPSG:32618", 15.0
    w, s, e, n = transform_bounds("EPSG:4326", crs, *caja_ll, densify_pts=21)
    x0, y1 = w // c * c, n // c * c + c; W, H = int((e - x0) / c) // 2 * 2 + 2, int((y1 - s) / c) // 2 * 2 + 2
    def une(srcs, k, rs, t=None, wh=None, sis=crs):
        T = t or from_bounds(x0, y1 - H * c, x0 + W * c, y1, W // k, H // k); wh = wh or (W // k, H // k)
        o = np.full(wh[::-1], np.nan, "float32")
        for q, _, _ in srcs:
            with rasterio.open(q) as d, WarpedVRT(d, crs=sis, transform=T, width=wh[0], height=wh[1], resampling=rs, src_nodata=d.nodata, nodata=-32768, dtype="float32") as v:
                a = v.read(1)
            a[~np.isfinite(a) | (a <= -500) | (a > 6500)] = np.nan
            np.copyto(o, a, where=np.isnan(o))
        return o
    # the shift, on a 30 m grid
    d = une(gem, 2, Resampling.average) - une(cop, 2, Resampling.bilinear); ok = np.isfinite(d); g = SUAVE / (2 * c)
    peso = gaussian_filter(ok.astype("float32"), g)
    f = np.where(peso > 1e-3, gaussian_filter(np.where(ok, np.clip(d, -40, 40), 0).astype("float32"), g) / np.maximum(peso, 1e-3), 0).astype("float32"); del d, peso
    dist, ix = distance_transform_edt(~ok, return_indices=True); f = gaussian_filter(f[ix[0], ix[1]], g * .75) * np.exp(-dist * 2 * c / LEJOS).astype("float32"); del ix, dist, ok
    f = np.repeat(np.repeat(f, 2, 0), 2, 1)
    h = une(cop, 1, Resampling.cubic) + f; del f
    z = une(gem, 1, Resampling.nearest); ok = np.isfinite(z); p = np.minimum(distance_transform_edt(ok) * c / BLEND, 1).astype("float32")
    h = np.where(ok, np.where(np.isnan(h), z, np.nan_to_num(z) * p + np.nan_to_num(h) * (1 - p)), h)
    with rasterio.open(out, "w", driver="GTiff", width=W, height=H, count=1, dtype="float32", nodata=-32768, crs=crs, transform=from_bounds(x0, y1 - H * c, x0 + W * c, y1, W, H), tiled=True, compress="lzw", bigtiff="yes") as o:
        o.write(np.where(np.isnan(h), -32768, h).astype("float32"), 1)
    mw, mh = round((caja_ll[2] - caja_ll[0]) / .001), round((caja_ll[3] - caja_ll[1]) / .001)
    m = une(gem, 1, Resampling.nearest, from_bounds(*caja_ll, mw, mh), (mw, mh), "EPSG:4326")
    return Image.fromarray(np.isfinite(m))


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
    ap = argparse.ArgumentParser(); ap.add_argument("--bajar"); ap.add_argument("--copernicus"); ap.add_argument("--gem"); ap.add_argument("--igac"); o = ap.parse_args()
    if o.bajar:
        bajar(o.bajar); raise SystemExit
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
    dep = tolima(); m = merc(dep); caja_ll = [round(v, 3) for v in dep.buffer(MARGEN).bounds]; mascara = None; fondo = cop
    if o.gem:
        f = os.path.join(tempfile.mkdtemp(prefix="gem-"), "base.tif")
        mascara = base(cop, [fuente(q) for q in sorted(glob.glob(os.path.join(o.gem, "*.tif")))], caja_ll, f)
        fondo = [fuente(f)] + cop; print("GEM-15 cubre", f"{np.asarray(mascara).mean():.0%} de la caja", flush=True)
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
    lejos, cerca = merc(box(*dep.buffer(MARGEN).bounds)), m.buffer(2000)
    T = [t for z in range(ZMIN, ZCOP) for t in tiles_de(lejos, z)] + tiles_de(cerca, ZCOP)
    hu = []
    if ig:
        for p, b, res in ig:
            n = os.path.splitext(os.path.basename(p))[0]; meta = o.igac + "/" + n + ".json"
            hu.append({"id": n, **(json.load(open(meta)) if os.path.exists(meta) else {}), "g": huella(p)})
        T += tiles_de(merc(unary_union([h["g"] for h in hu])), ZIGAC)
    with Pool(os.cpu_count()) as pool:
        res = [r for r in pool.imap_unordered(hacer, [(t, fondo, ig) for t in T], chunksize=8) if r]
    idx = {}
    for z, x, y, _ in sorted(res):
        L = idx.setdefault(str(z), {}).setdefault(str(x), [])
        if L and L[-1][1] == y - 1: L[-1][1] = y
        else: L.append([y, y])
    red = lambda g: json.loads(json.dumps(mapping(g)), parse_float=lambda v: round(float(v), 4))
    if mascara:
        mascara.save(os.path.join(OUT, "gem.png"), optimize=True)
    json.dump({"z": idx, "copernicus": {"celda": 30, "caja": caja_ll}, **({"gem": {"celda": 15, "caja": caja_ll}} if mascara else {}),
               "igac": [{**h, "g": red(h["g"])} for h in hu]}, open(os.path.join(OUT, "indice.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    for z in idx:
        q = [r[3] for r in res if str(r[0]) == z]; print("z" + z, len(q), "tiles", round(sum(q) / 1e6, 1), "MB")
