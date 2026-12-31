"""Elevation for the terrain models that run in GitHub Actions (WindNinja, TRIGRS), from the site's own tiles (data/relieve/,
built by tools/relieve_tiles.py): IGAC, GEM-15 and, where neither has data, Copernicus. Outside Tolima they keep reading Copernicus
GLO-30 directly. Those models work on ~30 m cells, so zoom 13 (~19 m, already averaged from the 5-10 m data) is enough."""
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


def gem_en(idx, w, s, e, n):
    """share of the box whose heights are GEM-15 (data/relieve/gem.png), 0 to 1"""
    from PIL import Image
    if not idx.get("gem"):
        return 0.0
    c = idx["gem"]["caja"]
    m = np.asarray(Image.open(io.BytesIO(_lee("gem.png"))).convert("L")) > 127
    fx, fy = m.shape[1] / (c[2] - c[0]), m.shape[0] / (c[3] - c[1])
    q = m[max(0, int((c[3] - n) * fy)):max(0, int((c[3] - s) * fy) + 1), max(0, int((w - c[0]) * fx)):max(0, int((e - c[0]) * fx) + 1)]
    return float(q.mean()) if q.size else 0.0


def _tesela(idx, z, x, y):
    from PIL import Image
    if any(a <= y <= b for a, b in idx["z"].get(str(z), {}).get(str(x), [])):
        a = np.asarray(Image.open(io.BytesIO(_lee(f"{z}/{x}/{y}.webp"))).convert("RGB"), np.float32)
        return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    if z <= 7:
        raise ValueError("fuera del relieve del sitio")
    p = _tesela(idx, z - 1, x // 2, y // 2)[(y % 2) * 128:(y % 2) * 128 + 128, (x % 2) * 128:(x % 2) * 128 + 128]
    return np.asarray(Image.fromarray(p.copy(), "F").resize((256, 256), Image.BILINEAR))


def sitio_tif(w, s, e, n, tmp):
    """GeoTIFF of the box from the site's tiles -> (path, source text); None when the box is mostly outside them"""
    try:
        idx = json.loads(_lee("indice.json"))
        hay = igac_en(idx, w, s, e, n)
        N = 2 ** Z
        tx = lambda lon: int((lon + 180) / 360 * N)
        ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * N)
        x0, x1, y0, y1 = tx(w), tx(e), ty(n), ty(s)
        propias = [any(a <= y <= b for a, b in idx["z"].get(str(Z), {}).get(str(x), [])) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
        if not hay and sum(propias) < len(propias) / 2:      # beyond Tolima the site only has ~38 m tiles
            return None
        a = np.vstack([np.hstack([_tesela(idx, Z, x, y) for x in range(x0, x1 + 1)]) for y in range(y0, y1 + 1)]).astype("<f4")
        k = 2 * R / N
        raw, tif = os.path.join(tmp, "sitio.bin"), os.path.join(tmp, "sitio.tif")
        a.tofile(raw)
        with open(os.path.join(tmp, "sitio.hdr"), "w") as f:
            f.write(f"ENVI\nsamples = {a.shape[1]}\nlines = {a.shape[0]}\nbands = 1\nheader offset = 0\nfile type = ENVI Standard\n"
                    "data type = 4\ninterleave = bsq\nbyte order = 0\n")
        subprocess.run(["gdal_translate", "-q", "-of", "GTiff", "-a_srs", "EPSG:3857", "-a_ullr", str(-R + x0 * k), str(R - y0 * k),
                        str(-R + (x1 + 1) * k), str(R - (y1 + 1) * k), raw, tif], check=True)
        F = ["MDT del IGAC (" + ", ".join(sorted({h.get("mun", "") for h in hay})) + ")"] if hay else []
        g = gem_en(idx, w, s, e, n)
        F += ["GEM-15 de Google (15 m)"] if g > .01 else []
        F += ["Copernicus GLO-30 (30 m)"] if g < .99 else []
        return tif, F[0] + (" y " + F[1] if len(F) == 2 else f", {F[1]} y {F[2]}" if len(F) == 3 else "") + (" en el resto" if len(F) > 1 else "")
    except Exception as ex:
        print("  relieve del sitio no disponible, se usa Copernicus:", ex, flush=True)
        return None
