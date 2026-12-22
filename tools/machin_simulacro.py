#!/usr/bin/env python3
"""Rejilla del simulacro del volcán Machín (simulacro-machin.js) → data/machin/sim-a.png, sim-b.png y sim.json.

  python3 tools/machin_simulacro.py <ghspop_2025_tolima_100m_54009.tif>      (el tif está en la rama ghs-raw)

Para cada celda de ~100 m dentro de las zonas del SGC de CDP (4) y lahares (5 y 6) calcula una vez lo que el simulacro necesita, y
la página solo compara números. Ningún escenario puede salirse de las zonas del SGC, porque fuera de ellas la rejilla está vacía.
  sim-a.png  R  lahar: distancia recorrida desde el volcán por dentro de la zona, 0,5 km por unidad (0 = fuera)
             G  lahar: lejanía del eje del río, 1 (cauce) a 255 (borde de la zona del SGC)
             B  zona: 1 = CDP (4), 2 = lahares Espinal (5), 4 = lahares Guamo (6), sumadas
  sim-b.png  R  CDP por colapso de domos: H/L máximo con que el cono de energía llega (altura equivalente HD), 250 por unidad
             G  CDP por colapso de columna: igual, con altura de colapso HC
             B  habitantes GHS-POP 2025, raíz cuadrada x 10
  sim-c.png  R, G  lugar (vereda o cabecera) = R*256 + G, posición en "lug" de sim.json (0 = fuera del Tolima)
Método de las CDP: cono de energía, el mismo que cita la memoria del SGC (p. 37: altura de colapso máx. 700 m, H/L mín. 0,18; p. 36: 18° para
bloques y ceniza), sin su zona de seguridad. Relieve: data/relieve (relieve.js), nivel 12.
Necesita: numpy scipy scikit-image shapely pillow tifffile imagecodecs
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely.geometry import shape
from skimage.graph import MCP_Geometric

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."); SAL = os.path.join(RAIZ, "data", "machin")
HC = 500        # m, altura de colapso de columna del simulacro (el SGC usa hasta 700)
HD = 250        # m, altura equivalente (v²/2g) a una velocidad inicial de 70 m/s en el colapso de domos (el SGC usa hasta 100 m/s)
CIMA = 2750     # m s.n.m. (memoria, p. 14)
R = 6378137.0
mx = lambda lo: math.radians(lo) * R
my = lambda la: math.log(math.tan(math.pi / 4 + math.radians(la) / 2)) * R

def main(tif):
    leer = lambda n: json.load(open(os.path.join(SAL, n), encoding="utf-8"))
    Z, RIOS = leer("zonas.json"), leer("rios.json"); g = {z["id"]: shape(z["g"]) for z in Z["zonas"]}; la0, lo0 = Z["centro"]
    bs = [g[i].bounds for i in (4, 5, 6)]; W, S, E, N = min(b[0] for b in bs) - .004, min(b[1] for b in bs) - .004, max(b[2] for b in bs) + .004, max(b[3] for b in bs) + .004
    w = round((mx(E) - mx(W)) / 100); h = round((my(N) - my(S)) / 100); px = (mx(E) - mx(W)) / w; km = px * math.cos(math.radians(4.3)) / 1000
    col = lambda lo: (mx(lo) - mx(W)) / px; fil = lambda la: (my(N) - my(la)) / px
    def mascara(geo):
        m = Image.new("L", (w, h), 0); d = ImageDraw.Draw(m)
        for p in (geo.geoms if hasattr(geo, "geoms") else [geo]):
            d.polygon([(col(x), fil(y)) for x, y in p.exterior.coords], fill=1)
            for r in p.interiors: d.polygon([(col(x), fil(y)) for x, y in r.coords], fill=0)
        return np.array(m) > 0
    z4, z5, z6 = (mascara(g[i]) for i in (4, 5, 6)); cv, fv = int(col(lo0)), int(fil(la0))
    print("rejilla", w, h, f"celda {km*1000:.0f} m;", "km2", [round(m.sum() * km * km, 1) for m in (z4, z5, z6)])

    # ---- relieve
    n = 2 ** 12 * 256; X = (np.arange(w) + .5) * px + mx(W); Y = my(N) - (np.arange(h) + .5) * px
    cx = ((X / (2 * math.pi * R) + .5) * n).astype(int); cy = ((.5 - Y / (2 * math.pi * R)) * n).astype(int); dem = np.zeros((h, w))
    for tx in range(cx[0] >> 8, (cx[-1] >> 8) + 1):
        for ty in range(cy[0] >> 8, (cy[-1] >> 8) + 1):
            a = np.array(Image.open(f"{RAIZ}/data/relieve/12/{tx}/{ty}.webp").convert("RGB")).astype(float); alt = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
            ix, iy = np.where(cx >> 8 == tx)[0], np.where(cy >> 8 == ty)[0]; dem[np.ix_(iy, ix)] = alt[np.ix_(cy[iy] & 255, cx[ix] & 255)]
    print("cima en el relieve", dem[fv - 5:fv + 6, cv - 5:cv + 6].max())

    # ---- CDP: cono de energía a lo largo de cada rayo desde el volcán
    def cono(hc):
        mu = np.zeros((h, w)); fs, cs = np.where(z4)
        for f, c in zip(fs, cs):
            L = math.hypot(f - fv, c - cv); k = max(2, int(L * 1.5)); t = np.arange(1, k + 1) / k; d = t * L * km * 1000; ok = d > 400
            if not ok.any(): mu[f, c] = 1; continue
            z = dem[np.rint(fv + (f - fv) * t).astype(int), np.rint(cv + (c - cv) * t).astype(int)]; mu[f, c] = ((CIMA + hc - z) / d)[ok].min()
        return np.clip(mu, 0, 1)
    dom, colu = cono(HD), cono(HC); mx7 = cono(700)
    for n_, m, q in (("domo .325", dom, .325), ("columna .18", colu, .18), ("columna .22", colu, .22), ("columna .28", colu, .28), ("SGC 700 m y .18", mx7, .18)): print(n_, f"{(z4 & (m >= q)).sum() * km * km:.0f} km2 de {z4.sum() * km * km:.0f}")

    # ---- lahares: distancia por dentro de la zona y lejanía del eje
    eje = Image.new("L", (w, h), 0); d = ImageDraw.Draw(eje)
    for x in RIOS["rios"]:
        if x["n"] in ("Río Coello", "Río Toche", "Río Bermellón"):
            for l in ([x["g"]["coordinates"]] if x["g"]["type"] == "LineString" else x["g"]["coordinates"]): d.line([(col(a), fil(b)) for a, b in l], fill=1, width=1)
    for x in RIOS["doble"]:
        if x["n"] == "Río Coello":
            for p in ([x["g"]["coordinates"]] if x["g"]["type"] == "Polygon" else x["g"]["coordinates"]): d.line([(col(a), fil(b)) for a, b in p[0]], fill=1, width=1)
    eje = (np.array(eje) > 0) & z5
    def recorrido(mask, fuente): c = np.where(mask, 1.0, -1); return MCP_Geometric(c).find_costs([tuple(p) for p in fuente])[0] * km
    nd8 = np.ones((3, 3)); paso = nd.binary_dilation(z5, nd8) | z4                    # un píxel de más: la zona es angosta en los cañones
    dis = recorrido(paso, [(fv, cv)]); de5 = nd.distance_transform_edt(z5); da = nd.distance_transform_edt(~eje)
    print("Coello al final", dis[z5 & np.isfinite(dis)].max(), "km; sin llegar", (z5 & ~np.isfinite(dis)).sum())
    lej5 = da / (da + de5)
    # zona 6: el desborde entra por la parte de Payandé (memoria, p. 41): el punto del río Coello más cerca de la zona 6
    d6 = nd.distance_transform_edt(~z6); p = np.where(eje & np.isfinite(dis), d6, 1e9); fe, ce = np.unravel_index(p.argmin(), p.shape); print("desborde", N - (N - S) * fe / h, W + (E - W) * ce / w, "km", dis[fe, ce], "a", d6[fe, ce] * km, "km de la zona 6")
    e6 = np.argwhere(z6 & (nd.distance_transform_edt(~(np.indices((h, w)) == np.array([fe, ce])[:, None, None]).all(0)) < d6[fe, ce] + 3)); dis6 = recorrido(nd.binary_dilation(z6, nd8), e6) + dis[fe, ce] + d6[fe, ce] * km
    # eje de la zona 6: el camino más holgado por dentro de ella, desde el desborde hasta el punto más lejano
    de6 = nd.distance_transform_edt(z6); m6 = MCP_Geometric(np.where(nd.binary_dilation(z6, nd8), 1 / (de6 + .5) ** 2, -1)); m6.find_costs([tuple(p) for p in e6])
    lejos = np.where(z6 & np.isfinite(dis6), dis6, -1); eje6 = np.ones((h, w), bool)
    for p in m6.traceback(np.unravel_index(lejos.argmax(), lejos.shape)): eje6[tuple(p)] = False
    da6 = nd.distance_transform_edt(eje6); lej6 = da6 / (da6 + de6 + 1e-9)
    solo6 = z6 & ~z5; D = np.where(z5, dis, np.where(solo6, dis6, 0)); LJ = np.where(z5, lej5, np.where(solo6, lej6, 0)); D[~np.isfinite(D)] = 0
    print("km máx.", D.max(), "zona 5 y 6 comunes km2", (z5 & z6).sum() * km * km)

    # ---- población (Mollweide 100 m, como tools/ghspop_zonal.py): cada celda del tif se suma en la suya de la rejilla
    import tifffile
    a = tifffile.imread(tif).astype(float); a[a < 0] = 0; RM = 6378137.0; ff, cc = np.nonzero(a); y = 700000 - (ff + .5) * 100; x = -7650000 + (cc + .5) * 100
    th = np.arcsin(y / (RM * math.sqrt(2))); lat = np.arcsin((2 * th + np.sin(2 * th)) / math.pi); lon = math.pi * x / (2 * math.sqrt(2) * RM * np.cos(th))
    pc = ((lon * R - mx(W)) / px).astype(int); pf = ((my(N) - np.log(np.tan(math.pi / 4 + lat / 2)) * R) / px).astype(int); ok = (pc >= 0) & (pc < w) & (pf >= 0) & (pf < h)
    pob = np.zeros((h, w)); np.add.at(pob, (pf[ok], pc[ok]), a[ff, cc][ok]); zz = z4 | z5 | z6; pob[~zz] = 0
    print("habitantes GHS en las zonas", [round(pob[m].sum()) for m in (z4, z5, z6)], "máx celda", pob.max())

    # ---- lugares: veredas y, en lo que no es vereda, la cabecera del municipio
    LIM = json.load(open(os.path.join(SAL, "..", "analisis", "limites.json"), encoding="utf-8"))
    def dec(t):
        out, i, x, y = [], 0, 0, 0
        def nx():
            nonlocal i
            r = sh = 0
            while True:
                b = ord(t[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: return ~(r >> 1) if r & 1 else r >> 1
        while i < len(t): y += nx(); x += nx(); out.append((x / 1e4, y / 1e4))
        return out
    im = Image.new("I", (w, h), 0); d = ImageDraw.Draw(im); todos = []
    for n_, _, q in LIM["mun"]:
        todos.append([n_, n_, 1])
        for p in ([q["coordinates"]] if q["type"] == "Polygon" else q["coordinates"]): d.polygon([(col(x), fil(y)) for x, y in p[0]], fill=len(todos))
    for m, n_, ps in LIM["v"]:
        todos.append([n_.strip(), LIM["vm"][m], 0])
        for p in ps: d.polygon([(col(x), fil(y)) for x, y in dec(p[0])], fill=len(todos))
    L0 = np.array(im); L0[~zz] = 0; usados = [i for i in np.unique(L0) if i]; nuevo = np.zeros(len(todos) + 1, int); nuevo[usados] = np.arange(1, len(usados) + 1); LU = nuevo[L0]
    print(len(usados), "lugares;", [todos[i - 1][0] for i in usados if todos[i - 1][2]])

    u8 = lambda v: np.clip(np.rint(v), 0, 255).astype("uint8")
    A = np.dstack([np.where(D > 0, np.maximum(1, u8(D * 2)), 0), np.where(D > 0, np.maximum(1, u8(LJ * 255)), 0), z4 * 1 + z5 * 2 + z6 * 4]).astype("uint8")
    B = np.dstack([u8(dom * 250) * z4, u8(colu * 250) * z4, u8(np.sqrt(pob) * 10)]).astype("uint8")
    for n_, q in (("sim-a.png", A), ("sim-b.png", B), ("sim-c.png", np.dstack([LU >> 8, LU & 255, LU * 0]).astype("uint8"))): Image.fromarray(q, "RGB").save(os.path.join(SAL, n_), optimize=True); print(n_, os.path.getsize(os.path.join(SAL, n_)) // 1024, "KB")
    json.dump({"w": w, "h": h, "bounds": [[S, W], [N, E]], "km": round(km, 5), "hc": HC, "hd": HD, "desborde_km": round(float(dis[fe, ce]), 1), "km_max": round(float(D.max()), 1),
               "metodo": "tools/machin_simulacro.py",
               "lug": [todos[i - 1] for i in usados]}, open(os.path.join(SAL, "sim.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__": main(sys.argv[1])
