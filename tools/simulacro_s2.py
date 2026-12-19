#!/usr/bin/env python3
"""Sentinel-2 L2A antes/después para el simulacro Combeima 23 sep 2021 (bucket público sentinel-cogs, AWS, sin llave).

En septiembre el cañón casi siempre está nublado, así que se arman dos mosaicos SIN NUBES (percentil 35 por píxel de todas
las tomas donde la clasificación SCL dice suelo/vegetación/agua, con un margen de 60 m alrededor de nubes y sombras):
  antes   = 1 jun → 20 sep 2021      después = 25 sep → 10 dic 2021
y un mapa de "cambios": lugares que perdieron vegetación (NDVI baja > 0,2 y queda < 0,4), típico de deslizamientos,
socavación de orillas y depósitos de la avenida. Se recorta el cañón del Combeima + Ibagué en Web Mercator (20 m).
Salida: data/simulacro/combeima-2021/s2/{antes,despues}.webp, cambios.png, s2.json.
"""
import datetime as dt, json, os, re, urllib.request, concurrent.futures as cf
import numpy as np, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from pyproj import Transformer
from PIL import Image
from scipy import ndimage

BUCKET = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "s2")
W, S, E, N = -75.42, 4.38, -75.15, 4.63
RES = 20
PERIODOS = {"antes": ("20210601", "20210920"), "despues": ("20210925", "20211210")}

tr = Transformer.from_crs(4326, 3857, always_xy=True)
x0, y0 = tr.transform(W, S); x1, y1 = tr.transform(E, N)
WIDTH, HEIGHT = int((x1 - x0) / RES), int((y1 - y0) / RES)
DST = from_bounds(x0, y0, x1, y1, WIDTH, HEIGHT)

def escenas():
    out = []
    for t in ("VK", "VL"):
        for m in range(6, 13):
            x = urllib.request.urlopen(f"{BUCKET}/?list-type=2&prefix=sentinel-s2-l2a-cogs/18/N/{t}/2021/{m}/&delimiter=/").read().decode()
            out += re.findall(r"<Prefix>([^<]*_L2A/)</Prefix>", x)
    # varias versiones por fecha (procesamientos 03.01 y 05.00): solo la más nueva de cada cuadro y fecha
    ult = {}
    for p in out:
        k = re.sub(r"_\d+_L2A/$", "", p)
        ult[k] = max(ult.get(k, p), p, key=lambda q: int(re.search(r"_(\d+)_L2A/$", q).group(1)))
    return sorted(ult.values())

def leer(prefijo, b):
    with rasterio.open(f"{BUCKET}/{prefijo}{b}.tif") as src, WarpedVRT(
            src, crs="EPSG:3857", transform=DST, width=WIDTH, height=HEIGHT, nodata=0,
            resampling=Resampling.nearest if b == "SCL" else Resampling.bilinear) as vrt:
        return vrt.read(1)

def toma(prefijo):
    scl = leer(prefijo, "SCL")
    malo = np.isin(scl, [0, 1, 3, 7, 8, 9, 10]) | (scl == 0)
    malo = ndimage.binary_dilation(np.isin(scl, [3, 8, 9, 10]), iterations=3) | malo
    ok = ~malo
    if ok.mean() < 0.03:
        return None
    bandas = {}
    azul = leer(prefijo, "B02")
    ok &= (azul > 0) & (azul < 1300)          # bruma y nube delgada que SCL no marca: azul muy brillante
    for b in ("B02", "B03", "B04", "B08"):
        a = azul.copy() if b == "B02" else leer(prefijo, b)
        a[~ok] = 0
        bandas[b] = a
    return bandas

def mosaico(lista):
    with cf.ThreadPoolExecutor(3) as ex:
        tomas = [t for t in ex.map(toma, lista) if t is not None]
    res = {}
    for b in ("B02", "B03", "B04", "B08"):
        st = np.stack([t[b] for t in tomas])           # uint16, 0 = sin dato
        out = np.full(st.shape[1:], np.nan, np.float32)
        for i in range(0, st.shape[1], 200):             # por bloques de filas para no llenar la memoria
            blk = st[:, i:i + 200].astype(np.float32); blk[blk == 0] = np.nan
            out[i:i + 200] = np.nanpercentile(blk, 35, axis=0)
        res[b] = out
        for t in tomas: t[b] = None
    return res, len(tomas)

def color(m):
    rgb = np.stack([m["B04"], m["B03"], m["B02"]], -1)
    rgb = np.clip(rgb / 1400.0, 0, 1) ** (1 / 1.6) * 255   # reflectancia ×10000 → 8 bits con realce suave
    rgb[np.isnan(rgb)] = 0
    return rgb.astype(np.uint8)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    todas = escenas()
    meta = {"fuente": "Copernicus Sentinel-2 L2A (ESA), AWS Open Data sentinel-cogs; mosaico sin nubes (percentil 35)",
            "bounds": [[S, W], [N, E]], "imagenes": []}
    ndvi = {}
    for k, (a, b) in PERIODOS.items():
        lista = [p for p in todas if a <= re.search(r"_(\d{8})_", p).group(1) <= b]
        m, n = mosaico(lista)
        rgb = color(m)
        alfa = np.where(np.isnan(m["B04"]), 0, 255).astype(np.uint8)   # sin dato (nube en todas las tomas) = transparente
        Image.fromarray(np.dstack([rgb, alfa]), "RGBA").save(os.path.join(OUT, f"{k}.webp"), quality=78, method=6)
        ndvi[k] = (m["B08"] - m["B04"]) / (m["B08"] + m["B04"])
        f0 = dt.datetime.strptime(a, "%Y%m%d"); f1 = dt.datetime.strptime(b, "%Y%m%d")
        meta["imagenes"].append({"k": k, "img": f"s2/{k}.webp", "desde": f0.strftime("%d/%m/%Y"), "hasta": f1.strftime("%d/%m/%Y"), "tomas": n})
        print(k, n, "tomas", flush=True)
    caida = ndvi["antes"] - ndvi["despues"]
    cambio = (caida > 0.2) & (ndvi["despues"] < 0.4)
    cambio = ndimage.binary_opening(cambio, iterations=1)           # quita píxeles sueltos
    lab, nl = ndimage.label(cambio)
    tam = ndimage.sum(cambio, lab, range(1, nl + 1))
    cambio = np.isin(lab, 1 + np.where(tam >= 3)[0])                  # manchas de al menos 1.200 m²
    rgba = np.zeros(cambio.shape + (4,), np.uint8)
    rgba[cambio] = (255, 30, 200, 235)
    Image.fromarray(rgba, "RGBA").save(os.path.join(OUT, "cambios.png"), optimize=True)
    meta["cambios"] = {"img": "s2/cambios.png", "ha": round(float(cambio.sum()) * RES * RES / 1e4, 1),
                       "nota": "Perdieron vegetación entre los dos mosaicos (NDVI baja más de 0,2 y queda por debajo de 0,4), manchas de 1.200 m² o más. "
                               "Incluye cambios que no son de la avenida (cultivos, potreros, obras): mírelos junto al río."}
    json.dump(meta, open(os.path.join(OUT, "..", "s2.json"), "w"), ensure_ascii=False, indent=1)
    print(meta["cambios"])
