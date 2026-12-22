"""Downloads the IGAC terrain models (MDT, bare ground, 1 to 10 m) of the municipios of Tolima, for tools/relieve_tiles.py.

Source: the ImageServers behind Colombia en Mapas (mapas2.igac.gov.co, CC BY 4.0). Every raster is exported at its own cell size
(5 m at the finest: the site's tiles are ~10 m) in blocks, because the direct file download often answers 500. The server is slow
and refuses many requests at once: run it again until it prints "faltan 0"; it skips what is already there.
Writes DIR/<raster>.tif and DIR/<raster>.json (municipio, cell size, date).

  pip install rasterio numpy
  python3 tools/igac_mdt.py DIR
"""
import json, math, os, shutil, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin

BASE = "https://mapas2.igac.gov.co/"
MUN = {"73026": "Alvarado", "73030": "Ambalema", "73043": "Anzoátegui", "73055": "Armero", "73067": "Ataco", "73124": "Cajamarca", "73148": "Carmen de Apicalá",
       "73152": "Casabianca", "73168": "Chaparral", "73200": "Coello", "73217": "Coyaima", "73226": "Cunday", "73236": "Dolores", "73268": "Espinal",
       "73270": "Falan", "73275": "Flandes", "73283": "Fresno", "73319": "Guamo", "73347": "Herveo", "73349": "Honda", "73352": "Icononzo", "73408": "Lérida",
       "73411": "Líbano", "73443": "Mariquita", "73449": "Melgar", "73461": "Murillo", "73483": "Natagaima", "73504": "Ortega", "73520": "Palocabildo",
       "73547": "Piedras", "73555": "Planadas", "73563": "Prado", "73585": "Purificación", "73616": "Rioblanco", "73622": "Roncesvalles", "73624": "Rovira",
       "73671": "Saldaña", "73675": "San Antonio", "73678": "San Luis", "73686": "Santa Isabel", "73770": "Suárez", "73854": "Valle de San Juan",
       "73861": "Venadillo", "73870": "Villahermosa", "73873": "Villarrica", "73001": "Ibagué", "73024": "Alpujarra"}


def pide(u, js=True, n=25):
    # a request either answers within seconds or never does: short waits and many tries
    err = None
    for i in range(n):
        try:
            b = urllib.request.urlopen(u, timeout=4 if js else 7).read()
            if not js:
                if b[:2] in (b"II", b"MM"):
                    return b
                err = b[:120]
            else:
                d = json.loads(b)
                if "error" not in d:
                    return d
                err = d["error"]
        except Exception as ex:
            err = ex
        time.sleep(.5)
    raise RuntimeError(str(err))


def servicios():
    for h in ("image", "image2"):
        for x in pide(f"{BASE}{h}/rest/services/md?f=json")["services"]:
            if x["name"].startswith("md/mdt73") and x["name"][6:11] in MUN:
                yield f"{BASE}{h}/rest/services/{x['name']}/ImageServer", x["name"][6:11]


def bloque(a):
    b, oid, sr, ps, X, Y, w, h = a          # oid None: the service's own mosaic
    q = {"bbox": f"{X},{Y - h * ps},{X + w * ps},{Y}", "bboxSR": sr, "imageSR": sr, "size": f"{w},{h}", "format": "tiff", "pixelType": "F32",
         "noData": -9999, "interpolation": "RSP_BilinearInterpolation", "f": "image"}
    if oid is not None:
        q["mosaicRule"] = json.dumps({"mosaicMethod": "esriMosaicLockRaster", "lockRasterIds": [oid]})
    with MemoryFile(pide(b + "/exportImage?" + urllib.parse.urlencode(q), False)) as m, m.open() as d:
        z = d.read(1).astype("f4")
    z[~((z > 100) & (z < 6000))] = -9999
    return z


def exporta(b, oid, sr, ps, caja, p):
    x0, y0, x1, y1 = caja; W, H, K = math.ceil((x1 - x0) / ps), math.ceil((y1 - y0) / ps), 1000
    A = np.full((H, W), -9999, "f4")
    tmp = p + ".bloques"; os.makedirs(tmp, exist_ok=True)      # finished blocks survive a failed round

    def uno(a):
        c = os.path.join(tmp, f"{a[4]:.0f}_{a[5]:.0f}.npy")
        try:
            return np.load(c)
        except (OSError, ValueError, EOFError):
            z = bloque(a); np.save(c, z); return z

    def intenta(a):
        try:
            return uno(a)
        except RuntimeError as ex:
            return ex
    J = [(b, oid, sr, ps, x0 + i * ps, y1 - j * ps, min(K, W - i), min(K, H - j)) for j in range(0, H, K) for i in range(0, W, K)]
    with ThreadPoolExecutor(4) as pool:
        res = list(pool.map(intenta, J)); mal = [z for z in res if isinstance(z, Exception)]
        if mal:
            raise RuntimeError(f"{len(mal)} de {len(J)} bloques: {mal[0]}")
        for (*_, X, Y, w, h), z in zip(J, res):
            i, j = round((X - x0) / ps), round((y1 - Y) / ps); A[j:j + h, i:i + w] = z
    with rasterio.open(p + ".part", "w", driver="GTiff", width=W, height=H, count=1, dtype="float32", crs=f"EPSG:{sr}",
                       transform=from_origin(x0, y1, ps, ps), nodata=-9999, compress="lzw", tiled=True) as d:
        d.write(A, 1)
    os.rename(p + ".part", p); shutil.rmtree(tmp, ignore_errors=True); print("  ", os.path.basename(p), f"{W}x{H}", flush=True)


def ficha(out, n, cod, celda, fecha=None):
    json.dump({"mun": MUN[cod], "celda": celda, **({"fecha": fecha} if fecha else {})}, open(os.path.join(out, n + ".json"), "w"), ensure_ascii=False)


def raster(b, cod, f, sr, out):
    t = {k.lower(): v for k, v in f["attributes"].items()}; n = t["name"]; p = os.path.join(out, n + ".tif")
    xs = [q for r in f["geometry"]["rings"] for q in r]; ps = float(n.split("_")[0][3:] or t["lowps"])
    ficha(out, n, cod, ps, n.split("_")[-1][:4])
    if not os.path.exists(p):
        exporta(b, t["objectid"], sr, max(5.0, ps), (min(q[0] for q in xs), min(q[1] for q in xs), max(q[0] for q in xs), max(q[1] for q in xs)), p)


def completo(b, cod, out):
    """the whole service in one piece, for when its list of rasters does not answer (the image2 server in Dec 2026)"""
    n = f"MDT_{cod}_servicio"; p = os.path.join(out, n + ".tif")
    if os.path.exists(p):
        return
    d = pide(b + "?f=json"); e = d["extent"]; ps = max(5.0, d["pixelSizeX"])
    exporta(b, None, e["spatialReference"]["wkid"], ps, (e["xmin"], e["ymin"], e["xmax"], e["ymax"]), p); ficha(out, n, cod, ps, "2026")  # the 5 m models are all from 2026


def servicio(a, out):
    b, cod = a
    try:
        try:
            q = pide(b + "/query?where=Category%3D1&outFields=*&returnGeometry=true&f=json", n=6)
        except RuntimeError:
            completo(b, cod, out); return 0
        for f in q["features"]:
            if (f["attributes"].get("Name") or f["attributes"].get("name", "")).startswith("MDT"):
                raster(b, cod, f, q["spatialReference"]["wkid"], out)
        return 0
    except Exception as ex:
        print(MUN[cod], "falta:", str(ex)[:100], flush=True)
        return 1


if __name__ == "__main__":
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        print("faltan", sum(pool.map(lambda a: servicio(a, out), list(servicios()))))
