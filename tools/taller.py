#!/usr/bin/env python3
"""Everything the page «How the graphs are made» (taller.html) needs, in data/taller/:

  *.csv, rain-grid.nc, municipios.geojson   small copies of the data already published in data/visualizacion/, in formats that Python reads directly
  lecciones.json                            the lessons (written in tools/taller_lecciones.py) with what each step prints
  vistas/*.webp                             the picture after each step and after each suggested change, so the page works before Python is downloaded

The lessons really run here: a step or a suggested change that fails stops this script.
Use (needs numpy, pandas, matplotlib, xarray, scipy, pillow):  python3 tools/taller.py            (--datos also rebuilds the data files)"""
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
lecciones()
