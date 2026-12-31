#!/usr/bin/env python3
"""Everything the page «How the graphs are made» (taller.html) needs, in data/taller/:

  tree-cover.nc                             tree cover (Hansen / UMD)
  rivers-tolima.geojson                     streams, from data/cuencas/red
  *.csv, rain-grid.nc, municipios.geojson   small copies of the data already published in data/visualizacion/, in formats that Python reads directly
  lecciones.json                            the lessons (written in tools/taller_lecciones.py) with what each step prints
  vistas/*.webp                             the picture after each step and after each suggested change, so the page works before Python is downloaded

The lessons really run here: a step or a suggested change that fails stops this script.
Use (needs numpy, pandas, matplotlib, xarray, scipy, pillow):  python3 tools/taller.py            (--datos also rebuilds the tables, --mapas the forest and the rivers; --mapas needs rasterio, shapely and geopandas too)"""
import contextlib, gzip, hashlib, io, json, os, sys
from pathlib import Path
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from taller_lecciones import LECCIONES

RAIZ = Path(__file__).resolve().parent.parent
VIS, SAL = RAIZ / "data/visualizacion", RAIZ / "data/taller"
NADA = -32768
ESTACION = "e0021217180"                             # Montezuma, Ibagué


def lee(p, forma):
    q = np.frombuffer(gzip.decompress((VIS / f"{p}.bin.gz").read_bytes()), "<i2").reshape(forma).astype(float)
    q[q == NADA] = np.nan
    return q / 10


def datos():
    import xarray as xr
    SAL.mkdir(parents=True, exist_ok=True); I = json.loads((VIS / "indice.json").read_text())
    def serie(p, ini, n, plano): return pd.Series(lee(p, (4, n))[plano], pd.date_range(ini, periods=n, name="date")).round(1)
    guarda = lambda s, col, f: s.rename(col).to_csv(SAL / f, date_format="%Y-%m-%d", float_format="%.1f")
    e = next(x for x in I["estaciones"] if x["c"] == ESTACION)
    guarda(serie(f"estacion/{ESTACION[1:]}", e["inicio"], e["n_dias"], 0).loc["2026-11-01":"2026-11-30"], "mm", "rain-montezuma.csv")
    guarda(serie("lugar/tolima", I["inicio"], I["n"], 0).loc[:I["lluvia"]["fin"]], "mm", "rain-tolima.csv")
    guarda(serie("lugar/tolima", I["inicio"], I["n"], 1).loc[:I["temp"]["fin"]], "temp", "temp-tolima.csv")
    # rain of each month of 2026 in each CHIRPS cell
    G = I["lluvia"]; d = lee("lluvia/2026", (-1, G["ny"], G["nx"])); t = pd.date_range("2026-01-01", periods=len(d))
    m = np.stack([d[t.month == k].sum(0) for k in range(1, pd.Timestamp(G["fin"]).month + 1)])
    ds = xr.Dataset({"rain": (("month", "lat", "lon"), m.astype("f4"))}, {"month": np.arange(1, len(m) + 1), "lat": (G["lat0"] + np.arange(G["ny"]) * G["paso"]).round(3), "lon": (G["lon0"] + np.arange(G["nx"]) * G["paso"]).round(3)})
    ds.rain.attrs.update(long_name="Rain", units="mm"); ds.attrs["source"] = "CHIRPS v3, Climate Hazards Center (UCSB)"
    ds.to_netcdf(SAL / "rain-grid.nc", engine="scipy")
    # municipios with their rain of November 2026
    g = json.loads((RAIZ / "data/municipios-tolima.json").read_text())["geo"]; clave = dict(I["lugares"])
    for f in g["features"]:
        n = f["properties"]["n"]; s = serie(f"lugar/{clave[n]}", I["inicio"], I["n"], 0); f["properties"] = {"name": n, "rain_nov": round(float(s.loc["2026-11-01":"2026-11-30"].sum()), 1)}
    (SAL / "municipios.geojson").write_text(json.dumps(g, ensure_ascii=False, separators=(",", ":")))


def bosque():
    """tree-cover.nc: tree cover of Tolima in squares of about 280 m (the average of 10 x 10 pixels of 30 m), Hansen / UMD Global Forest Change.
    cover_2000 = % of the square under trees in 2000; cover_left = the same without the pixels where the forest was lost up to 2025 (regrowth isn't counted)."""
    import rasterio, xarray as xr
    from rasterio.windows import from_bounds
    os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_CHUNK_SIZE=str(8 << 20), GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", GDAL_HTTP_MAX_RETRY="5")
    K, (w, su, e, n) = 10, (-76.15, 2.825, -74.425, 5.375)
    def lee_capa(c):
        with rasterio.open(f"/vsicurl/https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/Hansen_GFC-2025-v1.13_{c}_10N_080W.tif") as d:
            return d.read(1, window=from_bounds(w, su, e, n, d.transform).round_offsets().round_lengths()).astype("f4")
    junta = lambda a: a.reshape(a.shape[0] // K, K, a.shape[1] // K, K).mean((1, 3)).round().astype("i1")[::-1]     # from south to north
    c, p = lee_capa("treecover2000"), lee_capa("lossyear"); A, B = junta(c), junta(np.where(p > 0, 0, c)); paso = .00025 * K
    ds = xr.Dataset({"cover_2000": (("lat", "lon"), A), "cover_left": (("lat", "lon"), B)}, {"lat": (su + paso * (np.arange(A.shape[0]) + .5)).round(5), "lon": (w + paso * (np.arange(A.shape[1]) + .5)).round(5)})
    for k in ds.data_vars: ds[k].attrs["units"] = "%"
    ds.attrs["source"] = "Hansen et al. 2013, Science 342:850-853. Global Forest Change v1.13"
    ds.to_netcdf(SAL / "tree-cover.nc", engine="scipy")


def rios(minimo=200):
    """rivers-tolima.geojson: the streams of data/cuencas/red (CORTOLIMA 1:25,000) that drain `minimo` hectares or more, one line from fork to fork,
    with their name, the area they drain in km² and the basin they belong to."""
    import shapely
    R = RAIZ / "data/cuencas/red"; I = json.loads((R / "indice.json").read_text()); T = [json.loads((R / f"t{b}.json").read_text()) for b in range((I["tramos"] - 1) // I["bloque"] + 1)]
    nx, sub, ha, n = (np.array([v for t in T for v in t[k]]) for k in ("nx", "sub", "ha", "n")); G = [g for t in T for g in t["g"]]; ids = np.arange(len(nx)); baja = np.where(nx > 0, ids - nx, -1); nombre = np.array(["", *I["nombres"]])[n]
    if nombre[0] != "Río Magdalena": nombre = np.array(I["nombres"])[n]
    def linea(s):
        o, i, x, y = [], 0, 0, 0
        def lee1():
            nonlocal i
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: return ~(r >> 1) if r & 1 else r >> 1
        while i < len(s): y += lee1(); x += lee1(); o.append((x / 1e5, y / 1e5))
        return o
    cuenca = np.full(len(nx), "Others", object); cuenca[nombre == "Río Magdalena"] = "Magdalena"; print("river basins, km²:", end=" ")
    for b in ("Saldaña", "Cabrera", "Sumapaz", "Coello", "Prado", "Totaré", "Lagunilla", "Gualí", "Recio"):
        q = ids[nombre == "Río " + b]
        if not len(q): sys.exit(f"no river called {b}")
        i = q[np.argmax(ha[q])]
        while baja[i] >= 0 and nombre[baja[i]] == "" and ha[baja[i]] < 1.1 * ha[i]: i = baja[i]
        z = slice(i, i + sub[i]); cuenca[z] = np.where(cuenca[z] == "Magdalena", "Magdalena", b); print(b, ha[i] // 100, end="; ")
    cuenca[(cuenca == "Others") & (ha > 300000)] = "Magdalena"     # its stretches without a name: no other river here drains so much
    va = ha >= minimo; llegan = np.bincount(baja[va & (baja >= 0)], minlength=len(nx)); hechos = np.zeros(len(nx), bool); F = []
    for i in ids[va]:                                    # each line starts at a source or a fork
        if llegan[i] == 1: continue
        c, j = [i], baja[i]
        while j >= 0 and va[j] and llegan[j] == 1: c.append(j); j = baja[j]
        p = [];
        for k in c: q = linea(G[k]); p += q if not p or q[0] != p[-1] else q[1:]
        if len(p) < 2: continue
        g = shapely.LineString(p).simplify(.0005); u = [nombre[k] for k in c if nombre[k]]
        F.append({"type": "Feature", "properties": {"name": max(set(u), key=u.count) if u else None, "basin": cuenca[c[len(c) // 2]], "km2": round(int(ha[c[-1]]) / 100, 1)}, "geometry": {"type": "LineString", "coordinates": [[round(x, 4), round(y, 4)] for x, y in g.coords]}})
    (SAL / "rivers-tolima.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": F}, ensure_ascii=False, separators=(",", ":"))); print(f"\n{len(F)} lines")


def corre(codigo, ns):
    """Runs the code and returns what it printed."""
    b = io.StringIO()
    with contextlib.redirect_stdout(b): exec(compile(codigo, "lesson", "exec"), ns)  # noqa: S102 - our own lessons
    return b.getvalue().rstrip()


def foto(nombre):
    """Saves the open figure and returns its file name, or None if there is no figure."""
    if not plt.get_fignums(): return None
    b = io.BytesIO(); plt.savefig(b, dpi=150, format="png"); b.seek(0)
    im = Image.open(b).convert("RGB"); f = f"{nombre}.webp"; im.save(SAL / "vistas" / f, quality=82, method=6)
    return {"f": f, "w": im.width, "h": im.height, "v": hashlib.sha1((SAL / "vistas" / f).read_bytes()).hexdigest()[:8]}


def cambia(codigo, edits, quien):
    for a, b in edits:
        if codigo.count(a) != 1: sys.exit(f"{quien}: «{a}» is {codigo.count(a)} times in the code")
        codigo = codigo.replace(a, b)
    return codigo


def lecciones():
    (SAL / "vistas").mkdir(parents=True, exist_ok=True); [p.unlink() for p in (SAL / "vistas").glob("*.webp")]
    os.chdir(SAL); o = []
    for L in LECCIONES:
        plt.close("all"); plt.rcdefaults(); ns = {}; pasos = []
        for i, p in enumerate(L["steps"], 1):
            c = p["code"].strip("\n"); t = corre(c, ns); pasos.append({**p, "code": c, "out": t, "img": foto(f"{L['id']}-{i:02}")})
        codigo = "\n\n".join(p["code"] for p in pasos); q = {**L, "steps": pasos, "tries": []}
        for i, r in enumerate([*L["tries"], {**L["challenge"], "reto": True}], 1):
            plt.close("all"); nuevo = cambia(codigo, r["edits"], f"{L['id']}: {r.get('label', 'challenge')}"); t = corre(nuevo, {}); z = {**{k: v for k, v in r.items() if k not in ("edits", "reto")}, "code": nuevo, "out": t, "img": foto(f"{L['id']}-t{i}")}
            if r.get("reto"): q["challenge"] = z
            else: q["tries"].append(z)
        o.append(q); print(L["id"], len(pasos), "steps")
    (SAL / "lecciones.json").write_text(json.dumps(o, ensure_ascii=False, indent=1))
    print("pictures:", sum(p.stat().st_size for p in (SAL / "vistas").iterdir()) // 1024, "KB")


if "--datos" in sys.argv: datos()
if "--mapas" in sys.argv: bosque(); rios()
lecciones()
