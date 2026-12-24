#!/usr/bin/env python3
"""Relieve y recorte de cada simulación, para que el 3D aparezca completo y se pueda ver el terreno solo, sin lo de alrededor.

relieve3d.bin  cuadros de altura que usan las vistas, en un solo archivo (el mismo formato de tools/machin_relieve3d.py):
               uint32 (largo del índice) + índice JSON {"z/x/y": [inicio, largo]} + cuadros terrarium en WebP sin pérdida,
               de lo general a lo fino. Mismas fuentes que relieve.js; las alturas solo se redondean según el zoom (PASO).
corte.json     {n: nombre, p: [anillo [lon, lat], ...]}: el contorno del bloque que queda al quitar los alrededores.

Volver a correrlo si cambia data/relieve, y subir VER en simulacion-mapa.js.
Mocoa usa Copernicus DEM GLO-30 desde el zoom 9 (--dem=carpeta con los Copernicus_DSM_COG_10_*.tif): el relieve de Mapzen tiene ahí un
salto en la ladera de la quebrada Taruca. Es el mismo modelo de la malla del flujo (tools/simulacion_mocoa.py).
Uso: python3 tools/simulacion_relieve.py [evento ...] [--dem=carpeta]        (necesita numpy, pillow, shapely; para Mocoa también rasterio y scipy)
"""
import io, json, math, re, struct, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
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
    "simulacion/mocoa-2017": (lambda: ("Cuencas de Mocoa", box(-76.73, 1.11, -76.605, 1.225)), {12: [(-76.78, 1.06, -76.55, 1.28)], 13: [(-76.75, 1.09, -76.585, 1.245)]})}
COPERNICUS = {"simulacion/mocoa-2017"}


def cuadro(z, lon, lat):
    n, s = 2 ** z, math.sin(math.radians(lat))
    return int((lon + 180) / 360 * n), int((.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)


def copernicus(dem, z, x, y, h):
    """alturas de un cuadro según Copernicus; donde no hay, queda h (Mapzen)"""
    from simulacion_mocoa import altura
    t = 2 * math.pi * 6378137 / 2 ** z; k = (np.arange(256) + .5) / 256
    c = altura(dem, *np.meshgrid((x + k) * t - math.pi * 6378137, math.pi * 6378137 - (y + k) * t)); return np.where(np.isfinite(c), c, h)


def lee(k, dem=None):
    z, x, y = k
    p = RAIZ / f"data/relieve/{z}/{x}/{y}.webp"
    if p.exists(): b = p.read_bytes()
    else:
        with urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", timeout=60) as r: b = r.read()
    a = np.asarray(Image.open(io.BytesIO(b)).convert("RGB")).astype(float)
    h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    if dem and z > 8: h = copernicus(dem, z, x, y, h)
    h = np.maximum(np.round(h / PASO[z]) * PASO[z], 0).astype(int) + 32768
    o = io.BytesIO(); Image.fromarray(np.dstack([h // 256, h % 256, h * 0]).astype("uint8")).save(o, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return o.getvalue()


def main():
    pide = [a for a in sys.argv[1:] if not a.startswith("--")]; carpeta = next((a[6:] for a in sys.argv if a.startswith("--dem=")), None)
    for ev in [e for e in EVENTOS if not pide or e.split("/")[1] in pide]:
        if ev in COPERNICUS and not carpeta: sys.exit(ev + ": falta --dem=carpeta")
        f, finas = EVENTOS[ev]; n, g = f(); o, s, e, t = g.bounds; ps = getattr(g, "geoms", [g])
        (RAIZ / "data" / ev / "corte.json").write_text(json.dumps({"n": n, "p": [[[round(x, 5), round(y, 5)] for x, y in p.exterior.simplify(.0004).coords] for p in ps if p.area > 1e-4]}, ensure_ascii=False, separators=(",", ":")) + "\n")
        cajas = {4: [(-82, -3, -69, 12)], 5: [(-82, -3, -69, 12)], 6: [(o - 4, s - 4, e + 4, t + 4)], 7: [(o - 2, s - 2, e + 2, t + 2)], 8: [(o - 1, s - 1, e + 1, t + 1)], 9: [(o - .5, s - .5, e + .5, t + .5)], 10: [(o - .15, s - .15, e + .15, t + .15)], 11: [(o, s, e, t)], **finas}
        ks = []
        for z, cs in cajas.items():
            v = {(z, x, y) for a, b, c, d in cs for x in range(cuadro(z, a, d)[0], cuadro(z, c, b)[0] + 1) for y in range(cuadro(z, a, d)[1], cuadro(z, c, b)[1] + 1)}
            ks += sorted(v)
        with ThreadPoolExecutor(8) as ex: bs = list(ex.map(lambda k: lee(k, carpeta if ev in COPERNICUS else None), ks))
        idx, i, por = {}, 0, {}
        for k, b in zip(ks, bs): idx["%d/%d/%d" % k] = [i, len(b)]; i += len(b); por.setdefault(k[0], [0, 0]); por[k[0]][0] += 1; por[k[0]][1] += len(b) // 1024
        cab = json.dumps(idx, separators=(",", ":")).encode()
        (RAIZ / "data" / ev / "relieve3d.bin").write_bytes(struct.pack("<I", len(cab)) + cab + b"".join(bs))
        print(ev, n, [round(v, 3) for v in g.bounds], len(ks), "cuadros,", i // 1024, "KB", por, flush=True)


if __name__ == "__main__":
    main()
