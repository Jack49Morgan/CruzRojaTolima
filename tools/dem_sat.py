"""Elevation for the terrain models that run in GitHub Actions (WindNinja, TRIGRS), from the site's own tiles (data/relieve/,
built by tools/relieve_tiles.py) when the area touches a municipio with an IGAC terrain model; elsewhere they keep reading
Copernicus GLO-30 directly. Those models work on ~30 m cells, so zoom 13 (~19 m, already averaged from the 5-10 m data) is enough."""
import io, json, math, os, subprocess, urllib.request
import numpy as np

SITIO = os.environ.get("RELIEVE_URL") or f"https://raw.githubusercontent.com/{os.environ.get('GITHUB_REPOSITORY', 'Jack49Morgan/CruzRojaTolima')}/main/data/relieve/"
R, Z = 20037508.342789244, 13


def _lee(ruta):
    if os.path.isdir(SITIO):
        with open(os.path.join(SITIO, ruta), "rb") as f:
            return f.read()
    with urllib.request.urlopen(SITIO + ruta, timeout=60) as r:
        return r.read()


def _dentro(x, y, anillo):
    c, j = False, len(anillo) - 1
    for i, (xi, yi) in enumerate(anillo):
        xj, yj = anillo[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def igac_en(idx, w, s, e, n):
    """municipios whose IGAC model covers part of the box (15 x 15 sample points)"""
    P = [(w + (e - w) * i / 14, s + (n - s) * j / 14) for i in range(15) for j in range(15)]
    out = []
    for h in idx.get("igac", []):
        polys = [h["g"]["coordinates"]] if h["g"]["type"] == "Polygon" else h["g"]["coordinates"]
        if any(sum(_dentro(x, y, r) for r in p) % 2 for x, y in P for p in polys):
            out.append(h)
    return out


def _tesela(idx, z, x, y):
    from PIL import Image
    if any(a <= y <= b for a, b in idx["z"].get(str(z), {}).get(str(x), [])):
        a = np.asarray(Image.open(io.BytesIO(_lee(f"{z}/{x}/{y}.webp"))).convert("RGB"), np.float32)
        return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    if z <= 7:
        raise ValueError("fuera del relieve del sitio")
    p = _tesela(idx, z - 1, x // 2, y // 2)[(y % 2) * 128:(y % 2) * 128 + 128, (x % 2) * 128:(x % 2) * 128 + 128]
    return np.asarray(Image.fromarray(p.copy(), "F").resize((256, 256), Image.BILINEAR))


def igac_tif(w, s, e, n, tmp):
    """GeoTIFF of the box with the IGAC model where it exists -> (path, source text); None when the box has no IGAC data"""
    try:
        idx = json.loads(_lee("indice.json"))
        hay = igac_en(idx, w, s, e, n)
        if not hay:
            return None
        N = 2 ** Z
        tx = lambda lon: int((lon + 180) / 360 * N)
        ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N)
        x0, x1, y0, y1 = tx(w), tx(e), ty(n), ty(s)
        a = np.vstack([np.hstack([_tesela(idx, Z, x, y) for x in range(x0, x1 + 1)]) for y in range(y0, y1 + 1)]).astype("<f4")
        k = 2 * R / N
        raw, tif = os.path.join(tmp, "igac.bin"), os.path.join(tmp, "igac.tif")
        a.tofile(raw)
        with open(os.path.join(tmp, "igac.hdr"), "w") as f:
            f.write(f"ENVI\nsamples = {a.shape[1]}\nlines = {a.shape[0]}\nbands = 1\nheader offset = 0\nfile type = ENVI Standard\n"
                    "data type = 4\ninterleave = bsq\nbyte order = 0\n")
        subprocess.run(["gdal_translate", "-q", "-of", "GTiff", "-a_srs", "EPSG:3857", "-a_ullr", str(-R + x0 * k), str(R - y0 * k),
                        str(-R + (x1 + 1) * k), str(R - (y1 + 1) * k), raw, tif], check=True)
        return tif, "MDT del IGAC (" + ", ".join(sorted({h.get("mun", "") for h in hay})) + ") y Copernicus GLO-30 en el resto"
    except Exception as ex:
        print("  relieve IGAC no disponible, se usa Copernicus:", ex, flush=True)
        return None
