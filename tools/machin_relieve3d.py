#!/usr/bin/env python3
"""Relieve del Mapa de Amenaza Volcán Machín en 3D, en un solo archivo: data/machin/relieve3d.bin

Junta los cuadros de altura que usan las vistas de la historia, para que el 3D aparezca completo de una vez y no por pedazos.
Mismas fuentes que relieve.js: data/relieve (IGAC, GEM-15, Copernicus) y Mapzen/AWS donde no hay cuadros propios. Las alturas solo se
redondean según el zoom (PASO), para que pese menos. Volver a correrlo si cambia data/relieve, y subir VER en mapa-machin-3d.js.

Los cuadros van de lo general a lo fino, y la página los usa a medida que llegan.
Formato: uint32 (largo del índice) + índice JSON {"z/x/y": [inicio, largo]} + cuadros terrarium en WebP sin pérdida.
Uso: python3 tools/machin_relieve3d.py        (necesita numpy, pillow)
"""
import io, json, math, struct, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
# zoom: (oeste, sur, este, norte), más fino hacia el volcán
CAJAS = {4: (-82, -3, -69, 12), 5: (-82, -3, -69, 12), 6: (-81, -1, -70, 10), 7: (-79, 1, -72, 8), 8: (-78, 2.4, -73, 6.8),
         9: (-76.8, 3.3, -74.3, 5.4), 10: (-76, 3.8, -74.6, 5), 11: (-75.8, 4.1, -75, 4.8), 12: (-75.6, 4.25, -75.15, 4.7), 13: (-75.5, 4.38, -75.28, 4.58)}
PASO = {4: 16, 5: 16, 6: 16, 7: 8, 8: 8, 9: 4, 10: 2, 11: 2, 12: 1, 13: 1}   # metros


def cuadro(z, lon, lat):
    n, s = 2 ** z, math.sin(math.radians(lat))
    return int((lon + 180) / 360 * n), int((.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)


def lee(k):
    z, x, y = k
    p = RAIZ / f"data/relieve/{z}/{x}/{y}.webp"
    if p.exists():
        b = p.read_bytes()
    else:
        with urllib.request.urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", timeout=60) as r:
            b = r.read()
    a = np.asarray(Image.open(io.BytesIO(b)).convert("RGB")).astype(float)
    h = np.round((a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768) / PASO[z]) * PASO[z]
    h = np.maximum(h, 0) + 32768       # el fondo del mar no se muestra
    e = np.floor(h)
    rgb = np.dstack([e // 256, e % 256, (h - e) * 256]).astype("uint8")
    o = io.BytesIO()
    Image.fromarray(rgb).save(o, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return o.getvalue()


def main():
    ks = []
    for z, (o, s, e, n) in CAJAS.items():
        (x0, y0), (x1, y1) = cuadro(z, o, n), cuadro(z, e, s)
        ks += [(z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    with ThreadPoolExecutor(8) as ex:
        bs = list(ex.map(lee, ks))
    idx, i = {}, 0
    for k, b in zip(ks, bs):
        idx["%d/%d/%d" % k] = [i, len(b)]
        i += len(b)
    cab = json.dumps(idx, separators=(",", ":")).encode()
    (RAIZ / "data/machin/relieve3d.bin").write_bytes(struct.pack("<I", len(cab)) + cab + b"".join(bs))
    por = {}
    for k, b in zip(ks, bs):
        por.setdefault(k[0], [0, 0])
        por[k[0]][0] += 1
        por[k[0]][1] += len(b) // 1024
    print(len(ks), "cuadros,", i // 1024, "KB", por)


main()
