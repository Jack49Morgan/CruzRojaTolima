#!/usr/bin/env python3
"""TerraClimate por mes y municipio desde 1950, a data/el-nino/terraclimate.json (páginas 🌡️ El Niño y 🎨 Visualización de datos).

TerraClimate v1.1 (Universidad de California en Merced; Abatzoglou y otros, 2018): balance de agua mensual en celdas de 1/30° (unos 4 km). Junta el
promedio 1981-2010 de CHELSA 2.1 con los cambios de mes a mes de ERA5. Licencia CC BY 4.0. Sale una vez al año, así que no sirve para
ver la sequía en curso.
  def   déficit hídrico: agua que las plantas pedían y el suelo no tenía (evapotranspiración de referencia menos la real), mm
  pdsi  índice de sequía de Palmer: negativo es seco, −2 moderada, −3 severa, −4 extrema
  ppt   lluvia, mm (solo para revisarlo contra CHIRPS)

El servidor recorta la caja del Tolima (OPeNDAP), por décadas. Si no hay meses nuevos no se baja nada. Cuando sale un año se vuelve a leer toda la
serie: los autores piden no mezclar versiones.

Uso: python3 tools/terraclimate.py [--todo]        Necesita numpy, requests y rasterio (por chirps_historico). En GitHub: terraclimate.yml"""
import datetime as dt, json, re, sys, time
from pathlib import Path
import numpy as np, requests
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import BOX, municipios, weights

RAIZ = Path(__file__).resolve().parent.parent
SAL = RAIZ / "data/el-nino/terraclimate.json"
SERV = ["http://thredds.northwestknowledge.net:8080", "https://tds-proxy.nkn.uidaho.edu"]
RUTA = "/thredds/dodsC/agg_terraclimate_{}_1950_CurrentYear_GLOBE.nc"
VARS = {"def": ("def", 1), "pdsi": ("PDSI", 1), "ppt": ("ppt", 0), "pet": ("pet", 1), "soil": ("soil", 1)}          # clave: nombre en el servidor, decimales
INI = 1950
UA = {"User-Agent": "sat-tolima-dashboard (GitHub Actions)"}


def pide(v, resto):
    for i in range(6):
        u = SERV[i % 2] + RUTA.format(v) + resto
        try:
            r = requests.get(u, headers=UA, timeout=180)
            if r.ok and r.content: return r.content
            print("respuesta", r.status_code, len(r.content), u[-70:], flush=True)
        except requests.RequestException as e: print("otra vez", repr(e)[:90], flush=True)
        time.sleep(8 * (i + 1))
    raise SystemExit(f"el servidor no respondió: {v}{resto}")


def meses(v): return int(re.search(r"\[time = (\d+)\]", pide(v, ".dds").decode()).group(1))


def eje(v, n):
    """lat o lon completos, desde la respuesta binaria: tras «Data:» van el largo (dos veces) y los números de 8 bytes."""
    b = pide(v, f".dods?{n}"); p = b.index(b"\nData:\n") + 7; k = int.from_bytes(b[p:p + 4], "big")
    return np.frombuffer(b, ">f8", k, p + 8)


def lee(nom, n, y, x):
    a = pide(nom, ".das").decode(); a = a[a.index(f" {nom} {{"):]; a = a[:a.index("}")]
    at = lambda k, d: float(m.group(1)) if (m := re.search(rf"\b{k} ([-\d.eE]+);", a)) else d
    esc, mas, nada = at("scale_factor", 1), at("add_offset", 0), at("_FillValue", -32768); T = []
    for t0 in range(0, n, 120):
        t1 = min(n, t0 + 120) - 1; b = pide(nom, f".dods?{nom}.{nom}[{t0}:1:{t1}][{y[0]}:1:{y[-1]}][{x[0]}:1:{x[-1]}]")
        tipo = {"Int16": ">i4", "Int32": ">i4", "Float32": ">f4", "Float64": ">f8"}[re.search(rb"(\w+) " + nom.encode() + rb"\[", b).group(1).decode()]      # en DAP2 un Int16 viaja en 4 bytes
        p = b.index(b"\nData:\n") + 7; k = int.from_bytes(b[p:p + 4], "big"); f = (t1 - t0 + 1, len(y), len(x))
        if k != np.prod(f): raise SystemExit(f"{nom}: llegaron {k} números, no {np.prod(f)}")
        v = np.frombuffer(b, tipo, k, p + 8).reshape(f).astype(float); T.append(np.where(v == nada, np.nan, v * esc + mas)); time.sleep(1)
    return np.concatenate(T)


def main():
    n = min(meses(q) for q, _ in VARS.values()) // 12 * 12; fin = f"{INI + n // 12 - 1}-12"
    if SAL.exists() and "--todo" not in sys.argv and json.loads(SAL.read_text())["fin"] >= fin: print("sin años nuevos:", fin); return
    lat, lon = eje("def", "lat"), eje("def", "lon"); w, e, s, nn = BOX
    y, x = np.flatnonzero((lat > s) & (lat < nn)), np.flatnonzero((lon > w) & (lon < e)); G = {k: lee(q, n, y, x) for k, (q, _) in VARS.items()}
    mun = municipios(RAIZ / "index.html"); W = {q: weights(lon[x], lat[y], g) for q, g in mun.items()}; W["Tolima"] = weights(lon[x], lat[y], [p for g in mun.values() for p in g])

    def media(a, p):
        ok = ~np.isnan(a); t = (ok * p).sum((1, 2)); return np.where(t > .5 * p.sum(), (np.where(ok, a, 0) * p).sum((1, 2)) / np.maximum(t, 1e-9), np.nan)
    out = {q: {k: [None if np.isnan(z) else round(float(z), d) if d else round(float(z)) for z in media(G[k], p)] for k, (_, d) in VARS.items()} for q, p in W.items()}
    SAL.write_text(json.dumps({"fuente": "TerraClimate v1.1 (Universidad de California en Merced), 1/30°; promedios de CHELSA 2.1 y cambios de mes a mes de ERA5. Licencia CC BY 4.0",
        "doi": "10.5281/zenodo.23961197", "actualizado": f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%MZ}", "inicio": f"{INI}-01", "fin": fin,
        "unidades": {"def": "mm por mes", "pdsi": "índice de Palmer, sin unidad", "ppt": "mm por mes"}, "mun": out}, ensure_ascii=False, separators=(",", ":")))
    print(fin, {k: a.shape for k, a in G.items()}, SAL.stat().st_size)
    if "--puntos" in sys.argv:      # PRUEBA
        E = json.loads((RAIZ / "data/visualizacion/indice.json").read_text())["estaciones"] + [{"c": "perales", "lat": 4.422, "lon": -75.133}]
        P = {q["c"]: [round(float(z), 1) for z in G["ppt"][:, np.abs(lat[y] - q["lat"]).argmin(), np.abs(lon[x] - q["lon"]).argmin()]] for q in E}
        (RAIZ / "data/el-nino/_puntos.json").write_text(json.dumps(P))


if __name__ == "__main__": main()
