#!/usr/bin/env python3
"""Clima de todo el Tolima para la simulación de incendios de 2026: capas que cambian con la fecha y cifras por municipio.

  tierra  temperatura del aire a 2 m y punto de rocío, por hora y cada 0,1° (9 km): ERA5-Land (ECMWF, Copernicus), leído de la
          copia abierta de Open-Meteo en AWS (bucket openmeteo). -> temp.webp
  chirps  lluvia diaria, 0,05° (5,5 km): CHIRPS v2.0 (Climate Hazards Center, UCSB), de la biblioteca de datos de IRI.
          Año del evento y 1991-2020 para comparar. -> lluvia-dias.webp, lluvia-mun.json, lluvia.json
  antes   la misma lluvia sumada de los 90 días antes del primer incendio, celda por celda. -> lluvia-antes.webp
  fwi     índice FWI de cada día (ECMWF, 8 km) con los colores de GWIS (Copernicus): imagen WMS tal como la publica GWIS.
          -> fwi.webp (un cuadro por día). También para Natagaima 2024.
  municipios  límites municipales del tablero (TOLIMA_GEO de index.html) -> municipios.json

Nada se corrige ni se rellena: donde falta un dato la página lo dice. El promedio de un municipio pesa cada celda por la parte de
su área que cae en él (5 × 5 puntos por celda), igual que tools/chirps_historico.py.
IRI y GWIS no se pueden leer desde todas partes: esos pasos corren en GitHub Actions (simulacion-clima.yml).
Uso: python3 tools/simulacion_clima.py tierra chirps fwi municipios
Necesita numpy, pillow, scipy; el paso tierra, además, omfiles, fsspec y s3fs.
"""
import datetime as dt, io, json, re, sys, time, urllib.parse
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import weights
import simulacion_lluvia as sl

EV, RAIZ = "san-luis-2026", sl.RAIZ
INI, FIN, G = dt.date(2026, 8, 10), dt.date(2026, 9, 11), sl.G
CAJA = (-76.15, 2.80, -74.40, 5.40)          # O, S, E, N: el Tolima con un margen
ANTES = 90
GWIS = "https://maps.effis.emergency.copernicus.eu/gwis?"
FWI = {"san-luis-2026": (CAJA, INI, FIN), "natagaima-2024": ((-75.45, 3.25, -74.65, 3.95), dt.date(2024, 9, 10), dt.date(2024, 9, 22))}


def municipios():
    s = (RAIZ.parent.parent / "index.html").read_text(encoding="utf8")
    g = json.loads(re.search(r"const TOLIMA_GEO = (\{.*?\});\n", s).group(1)); o = {}
    for f in g["mun"]["features"]:
        q = f["geometry"]; o[f["properties"]["n"]] = [q["coordinates"]] if q["type"] == "Polygon" else q["coordinates"]
    return o


def guardar(n, d, ev=EV):
    p = RAIZ / ev / n; p.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8"); print(n, p.stat().st_size)


def tierra():
    import fsspec, omfiles
    fs = fsspec.filesystem("s3", anon=True); x0, x1 = round((CAJA[0] + 180) / .1), round((CAJA[2] + 180) / .1) + 1; y0, y1 = round((CAJA[1] + 90) / .1), round((CAJA[3] + 90) / .1) + 1
    a = int(dt.datetime(INI.year, INI.month, INI.day, 11, tzinfo=dt.timezone.utc).timestamp()) // 3600; n = ((FIN - INI).days + 1) * 24 - 5   # desde las 6:00 a. m. de Colombia
    def leer(v):
        P = [omfiles.OmFileReader.from_fsspec(fs, f"openmeteo/data/copernicus_era5_land/{v}/chunk_{c}.om")[y0:y1, x0:x1, :] for c in range(a // 504, (a + n - 1) // 504 + 1)]
        q = np.concatenate(P, axis=2)[::-1]; return q[:, :, a % 504:a % 504 + n]          # fila 0 = norte
    T, D = leer("temperature_2m"), leer("dew_point_2m"); h, w, _ = T.shape; print(T.shape, np.isnan(T).sum(), T.min(), T.max())
    es = lambda t: np.exp(17.625 * t / (243.04 + t)); H = np.clip(100 * es(D) / es(T), 0, 100)
    if np.isnan(T).any() or np.isnan(H).any(): sys.exit("faltan datos de ERA5-Land")
    # imagen: una franja de h filas por hora; R = temperatura (0,2 °C desde -10), G = humedad relativa
    im = np.zeros((h * n, w, 3), np.uint8); im[..., 0] = np.rint((T + 10) * 5).clip(0, 255).transpose(2, 0, 1).reshape(-1, w); im[..., 1] = np.rint(H).transpose(2, 0, 1).reshape(-1, w)
    cols = 24   # un día por fila de cuadros, para no pasar del tamaño máximo de una imagen
    f = -(-n // cols); A = np.zeros((f * h, cols * w, 3), np.uint8)
    for k in range(n): A[k // cols * h:(k // cols + 1) * h, k % cols * w:(k % cols + 1) * w] = im[k * h:(k + 1) * h]
    Image.fromarray(A).save(RAIZ / EV / "temp.webp", lossless=True, quality=100, method=6)
    lons = [round((x0 + i) * .1 - 180, 1) for i in range(w)]; lats = [round((y1 - 1 - j) * .1 - 90, 1) for j in range(h)]
    guardar("temp.json", {"lo": lons, "la": lats, "n": n, "cols": cols})


def chirps():
    c0, c1 = round((CAJA[0] + 180) / G), round((CAJA[2] + 180) / G) - 1; r0, r1 = round((50 - CAJA[3]) / G), round((50 - CAJA[1]) / G) - 1; w, h = c1 - c0 + 1, r1 - r0 + 1
    nd = ANTES + (FIN - INI).days + 1; lons = [(c + .5) * G - 180 for c in range(c0, c1 + 1)]; lats = [50 - (r + .5) * G for r in range(r0, r1 + 1)]
    def ano(a):
        d0 = dt.date(a, INI.month, INI.day) - dt.timedelta(ANTES); X = sl.recorte(d0, d0 + dt.timedelta(nd - 1), c0, c1, r0, r1); M = np.full((nd, h, w), -1.)
        for k in range(nd):
            for (c, r), v in X.get(d0 + dt.timedelta(k), {}).items():
                if c0 <= c <= c1 and r0 <= r <= r1: M[k, r - r0, c - c0] = v
        print(a, "días completos:", int((M >= 0).all(axis=(1, 2)).sum()), "de", nd, "media", round(float(M.mean()), 2), flush=True)
        return None if (M < 0).any() else M
    E = ano(INI.year)
    if E is None: sys.exit("faltan días del año del evento")
    im = np.rint(E[ANTES:] * 10).astype(int).reshape(-1, w); Image.fromarray(np.dstack([im >> 8, im & 255, im * 0]).astype(np.uint8)).save(RAIZ / EV / "lluvia-dias.webp", lossless=True, quality=100, method=6)
    B = {a: ano(a) for a in range(1991, 2021)}; mal = [a for a, m in B.items() if m is None]
    if mal: sys.exit(f"faltan días en {mal}")
    # municipios
    W = {n: weights(np.array(lons), np.array(lats), p) for n, p in municipios().items()}; o = {}
    for n, p in W.items():
        p = p / p.sum(); s = lambda M: (M * p).sum(axis=(1, 2)); e = s(E); ref = np.array([s(M) for M in B.values()])
        o[n] = {"dias": [round(float(x), 1) for x in e[ANTES:]], "antes": round(float(e[:ANTES].sum()), 1), "antes_n": round(float(ref[:, :ANTES].sum(axis=1).mean()), 1), "secos": int((ref[:, :ANTES].sum(axis=1) < e[:ANTES].sum()).sum()),
                "dur": round(float(e[ANTES:].sum()), 1), "dur_n": round(float(ref[:, ANTES:].sum(axis=1).mean()), 1)}
    guardar("lluvia-mun.json", {"caja": [round(c0 * G - 180, 2), round(50 - (r0) * G, 2)], "g": G, "w": w, "h": h, "n": nd - ANTES, "mun": o})
    # terreno quemado en todo el Tolima, en bloques de 10 días
    P = np.zeros((h, w)); 
    for (c, r), v in sl.pesos(EV, None).items(): P[r - r0, c - c0] = v
    q = lambda M: [float((M[i:i + 10] * P).sum()) for i in range(0, ANTES, 10)]; mm = q(E); R = np.array([q(M) for M in B.values()])
    guardar("lluvia.json", {"fuente": "CHIRPS v2.0 diario, 0,05° (Climate Hazards Center, UCSB)", "ini": INI.isoformat(), "zona": None, "celdas": int((P > 0).sum()), "mm": [round(x, 1) for x in mm], "normal": [round(float(x), 1) for x in R.mean(axis=0)],
            "total": round(sum(mm), 1), "normal_total": round(float(R.sum(axis=1).mean()), 1), "anios": sorted(round(float(x), 1) for x in R.sum(axis=1))})


def antes():
    """Lluvia sumada de los 90 días antes del primer incendio, celda por celda: lluvia-antes.webp (mm*10 = R*256+G, misma caja de lluvia-mun.json)."""
    c0, c1 = round((CAJA[0] + 180) / G), round((CAJA[2] + 180) / G) - 1; r0, r1 = round((50 - CAJA[3]) / G), round((50 - CAJA[1]) / G) - 1; w, h = c1 - c0 + 1, r1 - r0 + 1
    X = sl.recorte(INI - dt.timedelta(ANTES), INI - dt.timedelta(1), c0, c1, r0, r1); M = np.full((ANTES, h, w), -1.)
    for k in range(ANTES):
        for (c, r), v in X.get(INI + dt.timedelta(k - ANTES), {}).items():
            if c0 <= c <= c1 and r0 <= r <= r1: M[k, r - r0, c - c0] = v
    if (M < 0).any(): sys.exit("faltan días")
    im = np.rint(M.sum(axis=0) * 10).astype(int); print("mm por celda", im.min() / 10, im.max() / 10)
    Image.fromarray(np.dstack([im >> 8, im & 255, im * 0]).astype(np.uint8)).save(RAIZ / EV / "lluvia-antes.webp", lossless=True, quality=100, method=6)


def fwi():
    for ev, (caja, a, b) in FWI.items():
        X = lambda lo: lo * sl.R / 180; Y = lambda la: np.log(np.tan(np.pi / 4 + la * np.pi / 360)) * sl.R / np.pi; bb = [X(caja[0]), Y(caja[1]), X(caja[2]), Y(caja[3])]; w = 256; h = round(w * (bb[3] - bb[1]) / (bb[2] - bb[0])); C = []
        for k in range((b - a).days + 1):
            d = a + dt.timedelta(k)
            z = sl.baja(GWIS + urllib.parse.urlencode({"service": "WMS", "version": "1.1.1", "request": "GetMap", "layers": "ecmwf.fwi", "styles": "", "srs": "EPSG:3857", "bbox": ",".join(f"{v:.1f}" for v in bb), "width": w, "height": h, "format": "image/png", "transparent": "true", "time": d.isoformat()}))
            if z is None or z[:4] != b"\x89PNG": sys.exit(f"GWIS no dio imagen para {d}: {(z or b'')[:300]}")
            im = np.asarray(Image.open(io.BytesIO(z)).convert("RGBA")); C.append(im); u, n = np.unique(im.reshape(-1, 4), axis=0, return_counts=True); o = np.argsort(-n)[:7]
            print(ev, d, [("#%02x%02x%02x/%d" % tuple(u[i]), int(n[i])) for i in o], flush=True); time.sleep(1)
        cols = 8; f = -(-len(C) // cols); A = np.zeros((f * h, cols * w, 4), np.uint8)
        for k, im in enumerate(C): A[k // cols * h:(k // cols + 1) * h, k % cols * w:(k % cols + 1) * w] = im
        Image.fromarray(A).save(RAIZ / ev / "fwi.webp", lossless=True, quality=100, method=6); guardar("fwi.json", {"caja": list(caja), "w": w, "h": h, "n": len(C), "cols": cols, "ini": a.isoformat()}, ev)


def pasos_municipios():
    guardar("municipios.json", {n: [[[[round(x, 4), round(y, 4)] for x, y in r] for r in p] for p in P] for n, P in municipios().items()})


if __name__ == "__main__":
    for p in sys.argv[1:]: {"tierra": tierra, "chirps": chirps, "antes": antes, "fwi": fwi, "municipios": pasos_municipios}[p]()
