"""Surroundings of Tolima for sismos3d.html: land, sea floor, tectonic plates and active faults. Official sources only. Writes data/sismos3d/:

  region.webp    land and sea floor in muted colours, tinted by tectonic plate
  region_alt.bin Int16 heights in metres (sea floor negative), row 0 = north
  region.json    box, sizes, plate boundaries (USGS), the Slab2 plate at 0.1 degrees, measured motion of the Nazca plate (SGC GeoRED)
  activas.json   SGC active faults: trace, dip and depth, copied as published

Sources
  heights     Terrain Tiles on AWS open data: NOAA ETOPO1 (sea floor) and NASA SRTM (land)
  boundaries  https://earthquake.usgs.gov/learn/plate-boundaries.kmz
  plate       USGS Slab2, https://www.sciencebase.gov/catalog/item/5aa1b00ee4b0b1c392e86467 (.grd files)
  motion      SGC, Velocidades geodesicas horizontales GPS GeoRED 2.1 (ITRF2014), CC BY 4.0
  faults      SGC, BD fallas activas 2026 (public ArcGIS layer FallasV8)

  pip install numpy pillow shapely rasterio
  python3 tools/sismos3d_region.py <folder with the Slab2 .grd files>
"""
import concurrent.futures as cf, glob, io, json, math, os, re, sys, urllib.parse, urllib.request, zipfile
import numpy as np
from PIL import Image
from shapely.geometry import LineString, Point, box
from shapely.ops import nearest_points, polygonize, unary_union
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "sismos3d")
W, S, E, N = -81.65, 0.5, -71.0, 11.5
RES, STEP = 160, 4                    # pixels per degree, mesh step (0.025 degrees)
SGC = "https://services1.arcgis.com/Og2nrTKe5bptW02d/arcgis/rest/services/"

def get(u, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "sismos3d-builder/1.0"}), timeout=40) as r: return r.read()
        except Exception:
            if k == tries - 1: raise

def heights(z=8):
    n = 2 ** z; tx = lambda lo: (lo + 180) / 360 * n; ty = lambda la: (1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n
    x0, x1, y0, y1 = int(tx(W)), int(tx(E)), int(ty(N)), int(ty(S))
    def tile(k):
        x, y = k; a = np.asarray(Image.open(io.BytesIO(get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"))).convert("RGB")).astype(float)
        return k, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    big = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    with cf.ThreadPoolExecutor(12) as ex:
        for (x, y), a in ex.map(tile, [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]): big[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a
    w, h = round((E - W) * RES), round((N - S) * RES)
    fx = np.array([(tx(W + (i + .5) / RES) - x0) * 256 - .5 for i in range(w)]).clip(0, big.shape[1] - 1.001); fy = np.array([(ty(N - (j + .5) / RES) - y0) * 256 - .5 for j in range(h)]).clip(0, big.shape[0] - 1.001)
    i, j = fx.astype(int), fy.astype(int); a, b = fx - i, (fy - j)[:, None]
    return (big[j][:, i] * (1 - a) + big[j][:, i + 1] * a) * (1 - b) + (big[j + 1][:, i] * (1 - a) + big[j + 1][:, i + 1] * a) * b

TIPO = {"Convergent Boundary": "c", "Transform Boundary": "t", "Divergent Boundary": "d", "Other": "o"}
def boundaries():
    k = zipfile.ZipFile(io.BytesIO(get("https://earthquake.usgs.gov/learn/plate-boundaries.kmz"))); s = k.read("doc.kml").decode("utf8", "replace"); out = []
    for p in re.findall(r"<Placemark.*?</Placemark>", s, re.S):
        tipo = next((v for t, v in TIPO.items() if re.search(rf"LABEL\s*(<[^>]+>\s*)*{t}", p)), None)
        for g in re.findall(r"<LineString>.*?</LineString>", p, re.S):
            c = [tuple(map(float, q.split(",")[:2])) for q in re.search(r"<coordinates>(.*?)</coordinates>", g, re.S).group(1).split()]
            if tipo and len(c) > 1: out.append((re.search(r"<name>(.*?)</name>", p, re.S).group(1).strip(), tipo, LineString(c)))
    return [b for b in out if b[2].intersects(box(W, S, E, N))]

def plates(bs):
    """The areas between the USGS lines. Each one is named by a point that is clearly inside that plate."""
    marco = box(W, S, E, N); ls = []
    for n, t, l in bs:      # close the gaps under 0.6 degrees that the USGS lines leave where three boundaries meet
        c = list(l.coords)
        for end in (0, -1):
            p = Point(c[end]); o = unary_union([m for _, _, m in bs if m is not l])
            if marco.contains(p) and 0 < p.distance(o) < .6: q = nearest_points(p, o)[1]; c.insert(0, q.coords[0]) if end == 0 else c.append(q.coords[0])
        ls.append(LineString(c))
    pol = list(polygonize(unary_union(ls + [marco.exterior])))
    pts = {"nazca": (-80, 4), "caribe": (-77, 11.2), "suramerica": (-71.5, 4), "andes": (-75.3, 4.1), "panama": (-80, 8.6)}
    r = {k: next(p for p in pol if p.contains(Point(q))) for k, q in pts.items()}
    assert len({id(p) for p in r.values()}) == 5, "two plates came out as one"
    print("areas:", len(pol), {k: round(p.area, 1) for k, p in r.items()}, "unnamed", [[round(v, 1) for v in p.bounds] for p in pol if not any(p is q for q in r.values())], round(marco.area - sum(p.area for p in r.values()), 2))
    return r

RAMP = [(-5000, 40), (-3000, 62), (-1500, 76), (-200, 92), (-1, 100), (0, 114), (500, 128), (1500, 146), (3000, 166), (4500, 196), (5500, 225)]       # grey by height
TINT = {"nazca": (.55, 1.02, .98), "caribe": (.66, .92, 1.28), "suramerica": (1.10, .98, .80), "andes": (1.0, 1.0, .97), "panama": (1.12, .88, 1.14)}
def paint(z, areas):
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    g = np.interp(z, *zip(*RAMP)); m = 111195 / RES; gy, gx = np.gradient(z, m); gx /= math.cos(math.radians(5))
    f = np.clip(.42 + .82 * (gx * .5 + gy * .5 + .7071) / np.sqrt(1 + gx**2 + gy**2), .3, 1.3)
    k = list(areas); ids = rasterize([(areas[a], i + 1) for i, a in enumerate(k)], z.shape, transform=from_origin(W, N, 1 / RES, 1 / RES), fill=0)
    t = np.array([(1, 1, 1)] + [TINT[a] for a in k])[ids]
    t = np.where((z < 0)[..., None], t * (.72, .92, 1.12), t)                     # the sea is bluer than the land of the same plate
    return np.clip((g * f)[..., None] * t, 0, 255).astype("uint8")

def slab(folder):
    import rasterio
    from rasterio.windows import from_bounds
    g = {}
    for k in ("dep", "dip", "thk"):
        with rasterio.open(glob.glob(os.path.join(folder, f"**/sam_slab2_{k}_*.grd"), recursive=True)[0]) as d:
            win = from_bounds(360 + W, S, 360 + E, N, d.transform).round_offsets().round_lengths(); tr = d.window_transform(win); g[k] = d.read(1, window=win).astype(float)[::-1][::2, ::2]; h = d.read(1, window=win).shape[0]
    top = np.abs(g["dep"]); low = top + g["thk"] / np.cos(np.radians(g["dip"])); num = lambda a: [None if np.isnan(v) else round(float(v), 1) for v in a.ravel()]
    print("slab", top.shape, "with data", int((~np.isnan(top)).sum()), np.nanmin(top), np.nanmax(top))
    return dict(lon0=round(tr.c + .025 - 360, 3), lat0=round(tr.f - .025 - .05 * (h - 1), 3), d=.1, nx=top.shape[1], ny=top.shape[0], techo=num(top), piso=num(low))

def query(path, **p):
    j = json.loads(get(SGC + path + "/query?" + urllib.parse.urlencode(dict(f="json", outSR=4326, outFields="*", **p)))); assert "features" in j and not j.get("exceededTransferLimit"), j; return j["features"]

def motion():
    """Motion of Malpelo island (on the Nazca plate) seen from the nearest GeoRED station in Tolima."""
    g = {f["attributes"]["ID_Estaci"]: f["attributes"] for f in query("prueba_vectores_velocidad/FeatureServer/0", where="ID_Estaci IN ('MALO','VPIJ')")}
    a, b = g["MALO"], g["VPIJ"]; e, n = a["Velocidad"] - b["Velocidad"], a["Velocida_1"] - b["Velocida_1"]
    print("Malpelo seen from Tolima, mm/yr: east", round(e, 1), "north", round(n, 1))
    return dict(p=[a["Longitud"], a["Latitud"]], este=round(e, 1), norte=round(n, 1))

ROSA = dict(zip("N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(), np.arange(0, 360, 22.5)))
def faults():
    w, s, e, n = json.load(open(os.path.join(OUT, "base.json")))["caja"]; out = []
    lay = json.loads(get(SGC + "FallasV8/FeatureServer?f=json"))["layers"][0]["id"]
    for f in query(f"FallasV8/FeatureServer/{lay}", where="1=1", geometry=f"{w},{s},{e},{n}", geometryType="esriGeometryEnvelope", inSR=4326):
        a = f["attributes"]; buz, pr = " ".join(a["Buzamiento"].split()), a["Pro_max"]
        d = [float(x) for x in re.findall(r"\d+", buz)]; p = sorted(float(x.replace(",", ".")) for x in re.findall(r"\d+(?:,\d+)?", pr))
        hacia = buz.split("al ")[-1].strip(); az = (float(a["Rumbo"]) + 90) % 360                     # strike follows the right-hand rule: the fault goes down to its right
        ok = bool(d and p) and abs((az - ROSA[hacia] + 180) % 360 - 180) <= 45                        # strike and written direction must agree
        r = [d[0], 90.] if ">" in buz else [min(d), max(d)]
        print(f"{a['COD']:12}{a['Nombre']:18}{buz:18}{pr:16}", "" if ok else "<- strike and dip direction disagree: surface only")
        q = dict(n=a["Nombre"].strip(), cod=a["COD"], cin=(a["Cinematica"] or "").strip(), cer=(a["Certeza"] or "").strip(), buz=r, hacia=hacia, prof=[p[0], p[-1]], com=(a["Com_buz"] or "").strip())
        if ok: q["az"] = az
        q["l"] = []
        for c in f["geometry"]["paths"]:
            g = LineString(c).intersection(box(w - .4, s - .4, e + .4, n + .4))
            for h in getattr(g, "geoms", [g]):
                if h.length > .01: q["l"].append([[round(x, 4), round(y, 4)] for x, y in h.simplify(.002).segmentize(.02).coords])
        out.append(q)
    return out

if __name__ == "__main__":
    with cf.ThreadPoolExecutor(5) as ex:
        fz, fb, fm, ff = ex.submit(heights), ex.submit(boundaries), ex.submit(motion), ex.submit(faults); z, bs = fz.result(), fb.result(); mv, fa = fm.result(), ff.result()
    areas = plates(bs); Image.fromarray(paint(z, areas)).save(os.path.join(OUT, "region.webp"), quality=80, method=6)
    mesh = z[STEP // 2::STEP, STEP // 2::STEP]; np.round(mesh).astype("<i2").tofile(os.path.join(OUT, "region_alt.bin"))
    lim = [dict(n=n, t=t, l=[[round(x, 3), round(y, 3)] for x, y in h.segmentize(.05).coords]) for n, t, l in bs for c in [l.intersection(box(W, S, E, N))] for h in getattr(c, "geoms", [c]) if h.geom_type == "LineString"]
    dump = lambda f, o: json.dump(o, open(os.path.join(OUT, f), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    dump("region.json", dict(caja=[W, S, E, N], lon0=W + (STEP / 2 + .5) / RES, lat1=N - (STEP / 2 + .5) / RES, paso=STEP / RES, cols=mesh.shape[1], filas=mesh.shape[0], limites=lim, placa=slab(sys.argv[1]), mov=mv))
    dump("activas.json", dict(f=fa)); print(z.shape, mesh.shape, z.min(), z.max(), [(l["n"], l["t"], len(l["l"])) for l in lim])
