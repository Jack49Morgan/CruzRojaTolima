#!/usr/bin/env python3
"""Relieve y recorte de cada simulación, para que el 3D aparezca completo y se pueda ver el terreno solo, sin lo de alrededor.

relieve3d.bin  cuadros de altura que usan las vistas, en un solo archivo (el mismo formato de tools/machin_relieve3d.py):
               uint32 (largo del índice) + índice JSON {"z/x/y": [inicio, largo]} + cuadros terrarium en WebP sin pérdida,
               de lo general a lo fino. Mismas fuentes que relieve.js; las alturas solo se redondean según el zoom (PASO).
corte.json     {n: nombre, p: [anillo [lon, lat], ...]}: el contorno del bloque que queda al quitar los alrededores.

Alturas: data/relieve donde existe (IGAC, GEM-15 y Copernicus, Tolima); en lo demás Copernicus DEM GLO-30, leído de su bucket abierto en AWS.
Mapzen/AWS (SRTM) queda solo para el zoom 4 a 6: de cerca tenía agujas de cientos de metros, sobre todo en los embalses (Jack 2026-12-24).
Al final se revisa que ningún cuadro tenga agujas: una celda muy por encima o por debajo de las de al lado.

Volver a correrlo si cambia data/relieve, y subir VER en simulacion-mapa.js.
Uso: python3 tools/simulacion_relieve.py [evento ...]        (necesita numpy, pillow, shapely, scipy, rasterio)
     python3 tools/simulacion_relieve.py --base              completa con Copernicus los cuadros generales de data/relieve que tenían
                                                             ceros por fuera del Tolima; después, subir VER en relieve.js
"""
import io, json, math, os, re, struct, sys, urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
from shapely.geometry import MultiPolygon, Polygon, box, shape
from shapely.ops import unary_union

RAIZ = Path(__file__).resolve().parent.parent
PASO = {4: 16, 5: 16, 6: 16, 7: 8, 8: 8, 9: 4, 10: 4, 11: 2, 12: 2, 13: 1}   # metros


def tolima():
    s = (RAIZ / "limites-tolima.js").read_text(encoding="utf8")
    a = json.loads(re.search(r"TOLIMA_DEP\s*=\s*(\[.*?\]);", s, re.S).group(1))
    return "Tolima", MultiPolygon([Polygon([(x, y) for y, x in p[0]]) for p in a])


def natagaima():
    # el municipio dejaría por fuera la parte del incendio del oriente que pasó a Prado, Dolores y Alpujarra
    return "Terreno de los incendios de Natagaima", box(-75.21, 3.455, -74.885, 3.715).intersection(tolima()[1])


def combeima():
    C = json.loads((RAIZ / "data/simulacro/combeima-2021/cuencas.json").read_text())
    return "Cuenca del río Combeima", unary_union([shape(f["geometry"]).buffer(.0003) for f in C["microcuencas"]["features"]]).buffer(-.0003)


# carpeta: (contorno, {zoom: cajas oeste, sur, este, norte}); hasta el zoom 11 se usa la caja del contorno, si no se da otra;
# fuera de ellas la página pide los cuadros de siempre
EVENTOS = {
    "simulacion/natagaima-2024": (natagaima, {12: [(-75.24, 3.44, -74.86, 3.74)], 13: [(-75.2, 3.48, -75.1, 3.58)]}),
    "simulacion/san-luis-2026": (tolima, {11: [(-75.35, 3.85, -74.85, 4.4)], 12: [(-75.27, 3.93, -74.93, 4.33)]}),
    "simulacro/combeima-2021": (combeima, {12: [(-75.42, 4.34, -75.14, 4.68)], 13: [(-75.36, 4.41, -75.18, 4.58)]}),
    "simulacion/quetame-2023": (lambda: ("Cañón del río Negro", box(-73.93, 4.19, -73.75, 4.37)), {12: [(-73.96, 4.16, -73.72, 4.4)], 13: [(-73.9, 4.22, -73.78, 4.35)]}),
    "simulacion/monteria-2026": (lambda: ("Valle del río Sinú", box(-76.26, 7.96, -75.54, 9.47)), {12: [(-75.97, 8.68, -75.8, 8.86), (-76.24, 7.98, -76.02, 8.22)]}),
    "simulacion/mocoa-2017": (lambda: ("Cuencas de Mocoa", box(-76.73, 1.11, -76.605, 1.225)), {12: [(-76.78, 1.06, -76.55, 1.28)], 13: [(-76.75, 1.09, -76.585, 1.245)]}),
    "simulacion/rosas-2023": (lambda: ("Quebrada Chontaduro", box(-76.8, 2.205, -76.752, 2.272)), {12: [(-76.86, 2.15, -76.69, 2.33)], 13: [(-76.82, 2.185, -76.73, 2.29)]})}


def cuadro(z, lon, lat):
    n, s = 2 ** z, math.sin(math.radians(lat))
    return int((lon + 180) / 360 * n), int((.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)


_cop = {}


def copernicus(caja, w, h, paso):
    """Heights (m) of Copernicus DEM GLO-30 on a Web Mercator grid; caja = oeste, sur, este, norte en metros. 0 in the sea."""
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_bounds
    from rasterio.vrt import WarpedVRT
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2")
    if os.path.exists(os.path.expanduser("~/.ccr/ca-bundle.crt")): os.environ["CURL_CA_BUNDLE"] = os.path.expanduser("~/.ccr/ca-bundle.crt")
    global _hay
    if not _cop: _hay = set(urllib.request.urlopen("https://copernicus-dem-30m.s3.amazonaws.com/tileList.txt", timeout=60).read().decode().split())
    r = 20037508.342789244; lon = lambda x: x / r * 180; lat = lambda y: math.degrees(math.atan(math.sinh(y / r * math.pi))); o = np.full((h, w), np.nan, "float32")
    for la in range(math.floor(lat(caja[1])), math.floor(lat(caja[3])) + 1):
        for lo in range(math.floor(lon(caja[0])), math.floor(lon(caja[2])) + 1):
            n = f"Copernicus_DSM_COG_10_{'NS'[la < 0]}{abs(la):02d}_00_{'EW'[lo < 0]}{abs(lo):03d}_00_DEM"
            if n not in _hay: continue
            if n not in _cop: _cop[n] = rasterio.open(f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif")
            with WarpedVRT(_cop[n], crs="EPSG:3857", transform=from_bounds(*caja, w, h), width=w, height=h, resampling=Resampling.average if paso > 40 else Resampling.bilinear, nodata=-32768, dtype="float32") as v: a = v.read(1)
            a[a <= -500] = np.nan; o = np.where(np.isnan(o), a, o)
    _cop.setdefault("", None)
    if np.isnan(o).any() and np.isfinite(o).any():   # the seam between two source tiles can leave a line of empty cells
        for _ in range(2):
            q = np.pad(o, 1, constant_values=np.nan); v = np.stack([q[:-2, 1:-1], q[2:, 1:-1], q[1:-1, :-2], q[1:-1, 2:]]); c = np.isfinite(v).sum(0) > 1
            o = np.where(np.isnan(o) & c, np.nansum(v, 0) / np.maximum(np.isfinite(v).sum(0), 1), o)
    return np.nan_to_num(o)


def alturas(k):
    z, x, y = k; p = RAIZ / f"data/relieve/{z}/{x}/{y}.webp"; R = 20037508.342789244; s = 2 * R / 2 ** z; caja = (-R + x * s, R - (y + 1) * s, -R + (x + 1) * s, R - y * s)
    if p.exists() or z < 7:
        if p.exists(): b = p.read_bytes()
        else:
            with urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", timeout=60) as r: b = r.read()
        a = np.asarray(Image.open(io.BytesIO(b)).convert("RGB")).astype(float); h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return np.where(h == 0, copernicus(caja, 256, 256, s / 256), h) if z > 6 and (h == 0).any() else h
    return copernicus(caja, 256, 256, s / 256)


def lee(k):
    z = k[0]; h = np.maximum(np.round(alturas(k) / PASO[z]) * PASO[z], 0); m = 40075016.68 / 256 / 2 ** z
    from scipy.ndimage import median_filter
    peor = np.abs(h - median_filter(h, 3)).max() / m   # celda suelta que se sale de sus vecinas, en tamaños de celda: las crestas reales llegan a 2,1 y las agujas de SRTM iban de 3 a 17
    h = h.astype(int) + 32768
    o = io.BytesIO(); Image.fromarray(np.dstack([h // 256, h % 256, h * 0]).astype("uint8")).save(o, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return o.getvalue(), peor


def base():
    """data/relieve tiles whose part outside Tolima was left at 0 m."""
    for p in sorted((RAIZ / "data/relieve").glob("[78]/*/*.webp")):
        a = np.asarray(Image.open(p).convert("RGB")).astype(float)
        if not ((a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256) == 32768).any(): continue
        v = np.rint((alturas((int(p.parts[-3]), int(p.parts[-2]), int(p.stem))) + 32768) * 2) / 2
        Image.fromarray(np.dstack([v // 256, v % 256, (v % 1) * 256]).astype("uint8")).save(p, "WEBP", lossless=True, quality=90, method=5); print(p.relative_to(RAIZ))


def main():
    for ev in [e for e in EVENTOS if not sys.argv[1:] or e.split("/")[1] in sys.argv[1:]]:
        f, finas = EVENTOS[ev]; n, g = f(); o, s, e, t = g.bounds; ps = getattr(g, "geoms", [g])
        (RAIZ / "data" / ev / "corte.json").write_text(json.dumps({"n": n, "p": [[[round(x, 5), round(y, 5)] for x, y in p.exterior.simplify(.0004).coords] for p in ps if p.area > 1e-4]}, ensure_ascii=False, separators=(",", ":")) + "\n")
        cajas = {4: [(-82, -3, -69, 12)], 5: [(-82, -3, -69, 12)], 6: [(o - 4, s - 4, e + 4, t + 4)], 7: [(o - 2, s - 2, e + 2, t + 2)], 8: [(o - 1, s - 1, e + 1, t + 1)], 9: [(o - .5, s - .5, e + .5, t + .5)], 10: [(o - .15, s - .15, e + .15, t + .15)], 11: [(o, s, e, t)], **finas}
        ks = []
        for z, cs in cajas.items():
            v = {(z, x, y) for a, b, c, d in cs for x in range(cuadro(z, a, d)[0], cuadro(z, c, b)[0] + 1) for y in range(cuadro(z, a, d)[1], cuadro(z, c, b)[1] + 1)}
            ks += sorted(v)
        with ProcessPoolExecutor(6) as ex: L = list(ex.map(lee, ks, chunksize=2))
        bs = [b for b, _ in L]; malos = [("%d/%d/%d" % k, round(float(p), 2)) for k, (_, p) in zip(ks, L) if k[0] > 6 and p > 2.5]; print("cuadros con agujas:", malos or "ninguno")
        idx, i, por = {}, 0, {}
        for k, b in zip(ks, bs): idx["%d/%d/%d" % k] = [i, len(b)]; i += len(b); por.setdefault(k[0], [0, 0]); por[k[0]][0] += 1; por[k[0]][1] += len(b) // 1024
        cab = json.dumps(idx, separators=(",", ":")).encode()
        (RAIZ / "data" / ev / "relieve3d.bin").write_bytes(struct.pack("<I", len(cab)) + cab + b"".join(bs))
        print(ev, n, [round(v, 3) for v in g.bounds], len(ks), "cuadros,", i // 1024, "KB", por, flush=True)


if __name__ == "__main__":
    base() if "--base" in sys.argv else main()
