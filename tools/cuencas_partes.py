#!/usr/bin/env python3
"""Parte alta, media y baja de cada cuenca POMCA del Tolima, para la lluvia por cuenca del Visor de lluvia 3D.

CORTOLIMA no publica un límite oficial entre las tres partes (revisado el 25/12/2026 en sia.cortolima.gov.co: microcuencas 2022,
zonificaciones y límites POMCA). Regla usada aquí, igual para las 24 cuencas: el área de la cuenca dentro del Tolima se ordena por
altitud y se corta en tres tercios de igual área. Alta = el tercio más alto; baja = el tercio más bajo.

Entrada: data/cuencas/indice.json (límites POMCA de CORTOLIMA) y data/relieve (IGAC y Copernicus, zoom 11, promedio de ~1 km para que
el corte no siga cada loma).
Salida:  data/lluvia-cuencas/partes.png   un píxel = PASO grados; 0 = fuera, si no 1 + 3 × cuenca + parte (0 alta, 1 media, 2 baja)
         data/lluvia-cuencas/partes.json  caja, nombres, área (km²) y altitudes de cada parte
Uso: python3 tools/cuencas_partes.py      Necesita numpy, pillow.
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
W, S, E, N, PASO = -76.2, 2.8, -74.4, 5.4, 0.002
NX, NY = round((E - W) / PASO), round((N - S) / PASO)
Z = 11


def altitud():
    """Metres at the centre of every pixel, averaged over about 1 km."""
    lon, lat = W + PASO * (np.arange(NX) + .5), N - PASO * (np.arange(NY) + .5)
    px = (lon + 180) / 360 * 2 ** Z * 256
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * 2 ** Z * 256
    x0, x1, y0, y1 = int(px[0] // 256), int(px[-1] // 256), int(py[0] // 256), int(py[-1] // 256)
    m = np.full(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.nan)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            p = os.path.join(RAIZ, "relieve", str(Z), str(x), f"{y}.webp")
            if os.path.exists(p):
                a = np.asarray(Image.open(p).convert("RGB")).astype(float)
                m[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    h = m[np.ix_((py - y0 * 256).astype(int), (px - x0 * 256).astype(int))]
    for eje in (0, 1):   # moving mean of 5 pixels, ignoring the pixels without data
        c = [np.roll(h, k, eje) for k in range(-2, 3)]
        h = np.nanmean(c, axis=0) if np.isfinite(h).all() else np.where(np.isfinite(h), np.nanmean(np.where(np.isfinite(c), c, np.nan), axis=0), np.nan)
    return lat, h


def mascara(g):
    im = Image.new("1", (NX, NY))
    d = ImageDraw.Draw(im)
    for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
        for k, r in enumerate(poly):
            d.polygon([((x - W) / PASO - .5, (N - y) / PASO - .5) for x, y, *_ in r], fill=int(k == 0))
    return np.asarray(im)


# CORTOLIMA's names, without the code of the unit and with their accents
NOM = {"2113-02": "Río Patá", "2113-03": "Ríos Anchique, Chenche y directos al Magdalena", "2114": "Río Cabrera", "2115": "Directos al Magdalena, Cabrera a Sumapaz",
       "2116": "Río Prado", "2118": "Río Luisa y directos al Magdalena", "2119": "Río Sumapaz", "2121": "Río Coello", "2122": "Río Opia", "2124": "Río Totare",
       "2125-01": "Ríos Recio y Venadillo", "2125-02": "Río Lagunilla", "2125-03": "Río Sabandija", "2201-01": "Alto Saldaña", "2201-02": "Río Cambrín",
       "2201-03": "Río Anamichú", "2202": "Río Atá", "2203": "Medio Saldaña", "2204": "Río Amoyá", "2206": "Ríos Tetuán y Ortega", "2207": "Río Cucuana",
       "2208": "Bajo Saldaña", "2301": "Río Gualí", "2302": "Río Guarinó"}


def municipios():
    """mun.png, on the same grid: 1 + the position of the municipio in data/analisis/limites.json (for tools/lluvia_cuencas.py)."""
    z = np.zeros((NY, NX), np.uint8)
    for i, (_, _, g) in enumerate(json.load(open(os.path.join(RAIZ, "analisis", "limites.json")))["mun"]):
        z[mascara(g) & (z == 0)] = 1 + i
    Image.fromarray(z, "L").save(os.path.join(RAIZ, "lluvia-cuencas", "mun.png"), optimize=True)


def main():
    lat, h = altitud()
    km2 = (PASO * 111.32) * (PASO * 110.57) * np.cos(np.radians(lat))[:, None] * np.ones((1, NX))
    F = json.load(open(os.path.join(RAIZ, "cuencas", "indice.json")))["pomca"]["features"]
    z, cu = np.zeros((NY, NX), np.uint8), []
    for i, f in enumerate(F):
        m = mascara(f["geometry"]) & (z == 0)
        assert np.isfinite(h[m]).all(), f["properties"]["n"]
        v, a = h[m], km2[m]
        o = np.argsort(v)
        c = np.cumsum(a[o]) / a.sum()
        b1, b2 = v[o][np.searchsorted(c, 1 / 3)], v[o][np.searchsorted(c, 2 / 3)]
        parte = np.where(v >= b2, 0, np.where(v >= b1, 1, 2))
        z[m] = 1 + 3 * i + parte
        p = f["properties"]
        cu.append({"cod": p["cod"], "n": NOM[p["cod"]], "km2": round(a.sum(), 1), "alt": [round(float(x)) for x in (v.min(), b1, b2, v.max())],
                   "km2p": [round(float(a[parte == k].sum()), 1) for k in range(3)]})
        print(p["cod"], p["n"], cu[-1]["km2"], round(p["ha"] / 100, 1), cu[-1]["alt"])
    d = os.path.join(RAIZ, "lluvia-cuencas")
    os.makedirs(d, exist_ok=True)
    Image.fromarray(z, "L").save(os.path.join(d, "partes.png"), optimize=True)
    json.dump({"regla": "tercios de igual área por altitud", "caja": [W, S, E, N], "paso": PASO, "nx": NX, "ny": NY, "cuencas": cu},
              open(os.path.join(d, "partes.json"), "w"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    municipios()
    if "--mun" not in sys.argv:   # --mun: only the municipios
        main()
