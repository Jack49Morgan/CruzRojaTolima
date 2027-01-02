#!/usr/bin/env python3
"""Images of the before-and-after cases of Situación Colombia / América Latina (antes-despues.js).

Downloads the true-colour scenes of Planet's open disaster catalogue (CC BY-NC 4.0, © Planet Labs PBC) and, for places that Planet
did not photograph (Manta), Copernicus Sentinel-2 (10 m, from Microsoft Planetary Computer), and cuts them into 512 px WebP tiles, so
that the phone only downloads what is on the screen.

    pip install rasterio pillow numpy
    python3 tools/antes_despues.py <cache dir> [place ...]

Needs about 6 GB free in the cache dir. Writes data/antes-despues/<case>/<place>-<date>/{z}/{x}/{y}.webp and imagenes.json.
Changes made to the scenes: brightness, contrast and saturation (SkySat and Pelican come out dark or hazy) and, for a scene published without ground
control, a whole-image shift measured against another image of the same place. Nothing is drawn, filled in or sharpened."""
import json, math, os, shutil, subprocess, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

CASO = "ecuador-peru-2026"
RAIZ = "https://data.source.coop/planet/disasterdata/ecuador-peru-coast-floods-2026-11/"
DEST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "antes-despues", CASO)
PS, SS, PE = ("PlanetScope", 3, 15), ("SkySat", .8, 16), ("Pelican", .6, 16); S2 = ("Sentinel-2", 10, 14)   # name, detail in metres (published gsd, rounded), last zoom
SECA = "La imagen anterior es de la época seca: parte del cambio de color de la vegetación se debe a las lluvias y no a la inundación."
# place: box, [(folder, scene, sensor, best?, note, fix position against the scene number n)]; the first one is the "before"
LUGARES = {
    "tumbes": ([-80.495, -3.606, -80.415, -3.536], [
        ("pre-event/planetscope-2026-09-12", "20260912_162024_95_254a", PS, 0, SECA, None),
        ("post-event/skysat-2026-12-06", "20261206_201910_ssc8_u0001", SS, 1, "Las zonas de color café claro junto al río corresponden probablemente a agua con lodo o a sedimentos que dejó la creciente. La imagen sola no permite confirmarlo.", None),
        ("post-event/skysat-2026-12-20", "20261220_202515_ssc6_u0001", SS, 0, "La imagen cubre solo una parte de la zona.", None),
        ("post-event/pelican-2026-12-27", "20261227_160136_89_300c", PE, 0, "Las zonas de color café claro junto al río corresponden probablemente a agua con lodo o a sedimentos que dejó la creciente. La imagen sola no permite confirmarlo.", None)]),
    "huaquillas": ([-80.277, -3.512, -80.197, -3.455], [
        ("pre-event/planetscope-2026-07-08", "20260708_163444_90_251b", PS, 0, "La imagen anterior tiene nubes al sur y es de la época seca.", None),
        ("post-event/skysat-2026-12-06", "20261206_201837_ssc7_u0001", SS, 1, "El cambio más claro es el río Zarumilla, más ancho y con sedimentos. No se observan barrios inundados ese día.", None)]),
    "sanvicente": ([-80.432, -.632, -80.362, -.562], [
        ("pre-event/planetscope-2026-11-29", "20261129_154452_24_255d", PS, 0, None, None),
        ("post-event/planetscope-2026-12-08", "20261208_162401_45_2538", PS, 1, "Se observan el lodo que bajó por las quebradas hasta la zona urbana y muchos deslizamientos nuevos en las laderas.", None),
        ("post-event/planetscope-2026-12-27", "20261227_154705_78_255d", PS, 0, "Imagen de calidad de prueba, según Planet. Se corrigió su posición comparándola con la del 8 de diciembre.", 1)]),
    "guayaquil": ([-79.97, -2.238, -79.892, -2.155], [
        ("pre-event/planetscope-2026-06-15", "20260615_161752_45_252b", PS, 0, None, None),
        ("post-event/pelican-2026-12-21", "20261221_165550_58_3009", PE, 1, "En esta imagen, tomada cinco días después, no se observan calles inundadas. Sirve como registro del estado de la ciudad ese día.", None)]),
    "manta": ([-80.77, -1.0, -80.67, -.9], [
        ("", "20260627_sentinel2", S2, 0, SECA, None),
        ("", "20261219_sentinel2", S2, 1, "Imagen del día siguiente a la inundación. Se observan zonas de color café a lo largo del río, desde el suroccidente hasta el centro, y una mancha de sedimentos en el mar. Con 10 m de detalle no se distinguen calles ni viviendas inundadas. Hay nubes al sur y al oriente.", None)]),
}
LADO, RM = 512, 20037508.342789244
merc = lambda lo, la: (lo * RM / 180, math.log(math.tan((90 + la) * math.pi / 360)) * RM / math.pi)


def sentinel(f, fecha, ll):
    """The true-colour Sentinel-2 image of one day over a box, joining the scenes that the box touches."""
    pc = "https://planetarycomputer.microsoft.com/api/"; d = f"{fecha[:4]}-{fecha[4:6]}-{fecha[6:8]}"; o = None; (x0, y0), (x1, y1) = merc(*ll[:2]), merc(*ll[2:]); w, h = round((x1 - x0) / 10), round((y1 - y0) / 10)
    def pide(u, q=None):
        with urllib.request.urlopen(urllib.request.Request(u, q and json.dumps(q).encode(), {"Content-Type": "application/json"}), timeout=120) as r:
            return r.read()
    for it in json.loads(pide(pc + "stac/v1/search", {"collections": ["sentinel-2-l2a"], "bbox": ll, "datetime": f"{d}T00:00:00Z/{d}T23:59:59Z", "limit": 20}))["features"]:
        b = pide(f"{pc}data/v1/item/bbox/{','.join(map(str, ll))}/{w}x{h}.tif?collection=sentinel-2-l2a&item={it['id']}&assets=visual&asset_bidx=visual%7C1,2,3&nodata=0&dst_crs=epsg:3857")
        with rasterio.MemoryFile(b) as m, m.open() as s:
            a, p = s.read(), s.profile
        o = a if o is None else np.where(o[3] > 127, o, a)
    with rasterio.open(f, "w", driver="GTiff", width=w, height=h, count=4, dtype="uint8", crs=p["crs"], transform=p["transform"], photometric="RGB", alpha="YES") as s:
        s.write(o)


def traer(cache, carpeta, ident, ll):
    f = os.path.join(cache, ident + ".tif")
    if not carpeta:
        if not os.path.exists(f):
            sentinel(f, ident, ll)
        return f
    if not os.path.exists(f):
        subprocess.run(["curl", "-sSfL", "--retry", "4", "-C", "-", "-o", f + ".part", f"{RAIZ}{carpeta}/items/{ident}/{ident}_visual.tif"], check=True)
        os.replace(f + ".part", f)
    return f


def leer(f, caja, w, h, mueve=(0, 0), re=Resampling.average):
    """RGBA of a box in Web Mercator. mueve: metres to add to the position of the scene (east, north)."""
    x0, y0, x1, y1 = caja; dx, dy = mueve
    with rasterio.open(f) as s, WarpedVRT(s, crs="EPSG:3857", transform=from_bounds(x0 - dx, y0 - dy, x1 - dx, y1 - dy, w, h), width=w, height=h, resampling=re) as v:
        return v.read([1, 2, 3, 4])


def niveles(a):
    """Per channel, the values that become dark and light, without counting clouds or empty pixels."""
    rgb = a[:3]; ok = (a[3] > 250) & (rgb.min(0) < 190)
    return [tuple(np.percentile(c[ok], [.5, 99.5])) for c in rgb]


def corrimiento(a, b, m):
    """Metres (east, north) that b must move to fall on a (phase correlation of the edges), and how clear the match is."""
    def borde(q):
        g = q[:3].astype("f4").mean(0); nube = (q[3] < 250) | (q[:3].min(0) > 170); gy, gx = np.gradient(g); e = np.minimum(np.hypot(gx, gy), 40); e[nube] = 0
        return (e - e.mean()) * np.outer(np.hanning(e.shape[0]), np.hanning(e.shape[1]))
    F = np.fft.fft2(borde(a)) * np.conj(np.fft.fft2(borde(b))); c = np.fft.ifft2(F / (np.abs(F) + 1e-6)).real
    y, x = np.unravel_index(c.argmax(), c.shape); H, W = c.shape
    y, x = y - H if y > H / 2 else y, x - W if x > W / 2 else x
    return (float(x * m), float(-y * m)), float(c.max() / c.std())


def teselas(f, d, caja, zs, lim, mueve, sat=1):
    """Tiles of every zoom inside the box. lim: levels, or None to keep the colours as published. sat: colour saturation (Pelican turns too green without haze)."""
    shutil.rmtree(d, ignore_errors=True); x0, y0, x1, y1 = caja
    def fila(z, x, ys):
        t = 2 * RM / 2 ** z
        for y in ys:
            a = leer(f, (x * t - RM, RM - (y + 1) * t, (x + 1) * t - RM, RM - y * t), LADO, LADO, mueve, Resampling.average if z < zs[1] else Resampling.bilinear)
            rgb = a[:3].astype("f4")
            if lim:
                rgb = np.stack([np.clip((c - lo) / (hi - lo), 0, 1) ** .9 * 235 + 8 for c, (lo, hi) in zip(rgb, lim)]); g = rgb.mean(0); rgb = np.clip(g + (rgb - g) * sat, 0, 255)
            im = Image.fromarray(np.dstack([*rgb.astype("u1"), np.where(a[3] > 127, 255, 0).astype("u1")]), "RGBA")
            os.makedirs(f"{d}/{z}/{x}", exist_ok=True); im.convert("RGB").save(f"{d}/{z}/{x}/{y}.webp", quality=68, method=4) if a[3].min() > 127 else im.save(f"{d}/{z}/{x}/{y}.webp", quality=68, method=4)
    ts = []
    for z in range(zs[0], zs[1] + 1):
        t = 2 * RM / 2 ** z; e = 1e-6
        ys = range(int((RM - y1) / t + e), int((RM - y0) / t - e) + 1)
        ts += [(z, x, ys) for x in range(int((x0 + RM) / t + e), int((x1 + RM) / t - e) + 1)]
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        list(ex.map(lambda q: fila(*q), ts))


def main(cache, pedidos):
    os.makedirs(cache, exist_ok=True); os.makedirs(DEST, exist_ok=True); ind = os.path.join(DEST, "imagenes.json")
    o = json.load(open(ind)) if os.path.exists(ind) else {"v": "1", "lugares": {}}
    for k in pedidos or LUGARES:
        ll, l = LUGARES[k]; (x0, y0), (x1, y1) = merc(*ll[:2]), merc(*ll[2:]); caja = (x0, y0, x1, y1); m = 6; w, h = int((x1 - x0) / m), int((y1 - y0) / m); ims = []
        fs = [traer(cache, c, i, ll) for c, i, *_ in l]; vista = [leer(f, caja, w, h) for f in fs]
        for n, ((_, ident, (sat, det, zmax), mejor, nota, con), f) in enumerate(zip(l, fs)):
            fecha = f"{ident[:4]}-{ident[4:6]}-{ident[6:8]}"; mide, q = corrimiento(vista[con or 0], vista[n], m) if n else ((0, 0), 0); mueve = mide if con is not None else (0, 0)
            d = f"{k}-{fecha}"; zs = [11 if sat == "Sentinel-2" else 12, zmax]; teselas(f, os.path.join(DEST, d), caja, zs, None if sat in ("PlanetScope", "Sentinel-2") else niveles(vista[n]), mueve, .65 if sat == "Pelican" else 1)
            print(k, fecha, sat, "measured shift, m", mide, "clarity", round(q, 1), "applied" if any(mueve) else "", flush=True)
            ims.append({"dir": d, "f": fecha, "id": ident, "sat": sat, "m": det, "z": zs, "caja": ll, **({"nota": nota} if nota else {}), **({"mejor": True} if mejor else {})})
        o["lugares"][k] = {"antes": ims[0], "despues": ims[1:]}
        json.dump(o, open(ind, "w"), ensure_ascii=False, indent=1)


main(sys.argv[1], sys.argv[2:])
