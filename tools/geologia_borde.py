#!/usr/bin/env python3
"""⛏ Geología de las paredes del bloque del Tolima (Visor de lluvia 3D, geologia3d.js) → data/geologia/borde.png y borde.json.

Recorre el contorno del departamento cada 50 m y decide qué hay debajo con las mismas reglas de «Cortar el relieve» (geologia3d.js, que()):
  franja de arriba   la unidad que dibujó el SGC en la superficie
  cubierta           su espesor promedio publicado, si existe; debajo, la roca que sale a los dos lados sobre el contorno, si es la misma
  rocas en capas     se sube por la capa, con la inclinación medida más cercana (≤ 8 km, misma clase de roca, sin una falla ni el eje de un
                     pliegue en medio), hasta donde sale a la superficie. Si quedara una roca más joven debajo de una más vieja: «?»
  rocas macizas      se suponen iguales hacia abajo
  detrás de una falla inclinada: «?»
Al otro lado del contorno se usan los mapas del SGC de los vecinos (Huila, Valle, Caldas, Cundinamarca y Risaralda): sus fallas, pliegues e
inclinaciones, y las unidades que tienen un equivalente claro en la leyenda del Tolima (VEC; se comprobó mirando qué unidades se tocan en el
límite). Las demás cuentan como «no se sabe». RUM también es allá la dirección hacia donde baja la capa (se comprobó con los pliegues).
Aquí la capa se sigue en su inclinación real, no en la que se ve sobre un corte: así las paredes coinciden en las esquinas.

borde.png: un byte por celda (50 m × 15 m) = unidad (6 bits, orden de borde.json) + 64 × (0 mapa o espesor publicado, 1 deducido, 2 no se sabe).
Fila 0 = z1. El contorno va doblado en franjas de ANCHO columnas, una debajo de otra.
Uso: pip install numpy pillow shapely && python3 tools/geologia_borde.py   (después de tools/geologia.py)"""
import json, math, pathlib, requests
import numpy as np
from PIL import Image
from shapely.geometry import shape, LineString, Point
from shapely.strtree import STRtree
from shapely import points

RAIZ = pathlib.Path(__file__).resolve().parent.parent; G = RAIZ / "data/geologia"
PASO, FILA, ANCHO, PROF, LEJOS, FRANJA, TOPE = 50, 15, 4096, 3000, 8000, 130, 5400
KX, KY = 111320 * math.cos(math.radians(4.1)), 110574   # las mismas en geologia3d.js: con ellas se mide el recorrido
J = lambda n: json.loads((G / f"{n}.json").read_text())
FAM = {"sed":"c", "vsd":"c", "met":"f"}; ORDEN = {k:i for i, k in enumerate("Ngm Ngh Pgg KPgg K1 K2 Jsv Trp Trl Di Pza".split())}

uni = J("unidades")["u"]; SIM = [k for k in uni if k]; IDX = {k:i + 1 for i, k in enumerate(SIM)}   # 0 = agua o sin información
assert len(SIM) < 63
polis = [(IDX.get(f["properties"]["c"], 0), p) for f in J("mapa")["features"] for g in [shape(f["geometry"]).buffer(0)] for p in getattr(g, "geoms", [g])]
arbol = STRtree([p for _, p in polis]); COD = np.array([c for c, _ in polis])

# ---------- los departamentos vecinos ----------
SGC = "https://srvags.sgc.gov.co/arcgis/rest/services/Geologia/Geologia_Por_Departamentos/MapServer/"
CAJA = {"geometry":"-76.3,2.7,-74.3,5.5", "geometryType":"esriGeometryEnvelope", "inSR":4326}
def capa(n):
    ids = requests.get(SGC + f"{n}/query", params={"where":"OBJECTID>0", "f":"json", "returnIdsOnly":"true", **CAJA}, timeout=120).json()["objectIds"]; F = []
    for k in range(0, len(ids), 200): F += requests.post(SGC + f"{n}/query", data={"objectIds":",".join(map(str, ids[k:k + 200])), "outFields":"*", "outSR":4326, "f":"geojson", "geometryPrecision":6}, timeout=180).json()["features"]
    assert len(F) == len(ids), n; return F
igual = lambda t: {k:k for k in t.split()}
VEC = {52:{"Pes":"Pzes", "Pnq":"Pzq", "Pev":"Pzev", "Tsh":"Ngh", "Tsm":"Ngm", "TQa":"NgQl", "Qto":"NgQp", "Qa":"Qal", "Qar":"Qal", "Qg":"Qal", "Kgdm":"Km", "Pin":"Pz(?)in"},   # Caldas
 80:{**igual("KPgg Ngh Qal"), "Ksg":"K1", "Ksc":"K1", "Kso":"K1", "Kscn":"K1", "Ksna":"K1", "Pgf":"Pgg", "Qt":"Qal", "Qc":"Qal"},   # Cundinamarca
 111:{**igual("Ngh Ji Jn Jd Ja Trl Trp"), "Js":"Jsv", "Pg":"Pgg", "KI":"K2", "KII":"K1", "KPg":"KPgg", "Qr":"Qal", "NgQvi":"NgQl"},   # Huila
 168:{"Qto":"NgQp", "TQgq":"NgQl", "TQa":"NgQl", "Qg":"Qal", "Qar":"Qal"}, 198:{"Jcd-t":"Ji", "Qg":"Qal"}}   # Risaralda, Valle (con Quindío)
vec = [(IDX.get(q.get(f["properties"]["COD"].strip()), -1), p) for n, q in VEC.items() for f in capa(n) for g in [shape(f["geometry"]).buffer(0)] for p in getattr(g, "geoms", [g])]
aV = STRtree([p for _, p in vec]); CV = np.array([c for c, _ in vec])
def unidad(lon, lat, cerca=0):
    pts = points(lon, lat); out = np.full(len(lon), -1); a, b = arbol.query(pts, predicate="intersects"); out[a] = COD[b]
    if not cerca: f = np.flatnonzero(out < 0); a, b = aV.query(pts[f], predicate="intersects"); out[f[a]] = CV[b]
    if cerca:   # el contorno y el mapa geológico no calzan al metro: se toma la unidad más cercana
        f = np.flatnonzero(out < 0); a, b = arbol.query_nearest(pts[f], max_distance=cerca, all_matches=False); out[f[a]] = COD[b]
    return out

Z = 12; N = 2 ** Z * 256; TES = {}
def tesela(x, y):
    if (x, y) not in TES:
        p = RAIZ / f"data/relieve/{Z}/{x}/{y}.webp"
        if p.exists(): a = np.asarray(Image.open(p).convert("RGB")).astype(np.float32); TES[x, y] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        else: TES[x, y] = np.full((256, 256), np.nan, np.float32)
    return TES[x, y]
def altura(lon, lat):
    s = np.sin(np.radians(lat)); X = ((lon + 180) / 360 * N).astype(int); Y = ((.5 - np.log((1 + s) / (1 - s)) / (4 * math.pi)) * N).astype(int); o = np.empty(len(lon), np.float32)
    for tx, ty in set(zip(X >> 8, Y >> 8)): q = (X >> 8 == tx) & (Y >> 8 == ty); o[q] = tesela(tx, ty)[Y[q] & 255, X[q] & 255]
    return o

M = lambda c: (c[0] * KX, c[1] * KY)
lineas = [(f["properties"], [M(c) for c in l]) for f in J("lineas")["features"] for l in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "LineString" else f["geometry"]["coordinates"])]
for n in (51, 79, 110, 167, 197, 78, 109, 196):
    for f in capa(n):
        g = f["geometry"]
        for l in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]): lineas.append(({"t":"vecino"}, [M(c) for c in l]))
L = [LineString(l) for _, l in lineas]; aL = STRtree(L)
fallas = [i for i, (p, _) in enumerate(lineas) if p["t"] == "f"]; inclinadas = [i for i in fallas if lineas[i][0].get("b")]
def primer(p, ang, i0=None):   # a qué distancia cruza el rayo una falla o un eje (o solo las de i0)
    r = LineString([p, (p[0] + math.sin(ang) * LEJOS, p[1] + math.cos(ang) * LEJOS)]); m = []
    for i in aL.query(r, predicate="intersects"):
        if i0 is None or i in i0: m.append((Point(p).distance(r.intersection(L[i])), i))
    return m
med = [(M(q), q[2], q[3], "f" if q[4] == "f" else "c") for q in J("medidas")]
for n in (107, 195):
    for f in capa(n):
        q = f["properties"]; c = q["COD"]; b = {"100200":90, "200200":90, "420000":22.5, "430000":37.5}.get(c) or q["BUZ"]
        if c[0] in "124" and b: med.append((M(f["geometry"]["coordinates"]), q["RUM"], b, "f" if c[0] == "2" else "c"))
grupo = lambda k: uni[SIM[k - 1]]["g"] if k > 0 else None
CUB = np.array([True] + [uni[k]["g"] in ("dep", "vol", "nada") for k in SIM]); cap = lambda k: uni[SIM[k - 1]].get("cap") if k > 0 else None
def debajo(u, cierra=False):   # la roca a los dos lados de cada depósito, si es la misma; -1 si no se sabe
    r = u.copy(); cu = (u < 0) | CUB[np.maximum(u, 0)]; n = len(u); ro = np.flatnonzero(~cu)
    if not len(ro): r[:] = -1; return r
    for i in np.flatnonzero(cu):
        j = np.searchsorted(ro, i); a = ro[j - 1] if j else (ro[-1] if cierra else None); b = ro[j] if j < len(ro) else (ro[0] if cierra else None)
        fuera = (u[a:b] < 0).any() if a is not None and b is not None and a < b else False
        r[i] = u[a] if a is not None and b is not None and u[a] == u[b] and not fuera else -1
    return r

dep = json.loads((RAIZ / "data/analisis/limites.json").read_text())["dep"]; dep = dep.get("geometry", dep)
anillos = [p[0] for p in ([dep["coordinates"]] if dep["type"] == "Polygon" else dep["coordinates"])]
T, sal, bajo = [], [], 1e9
for r in anillos:
    a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r, r[1:] + r[:1])); r = r if a >= 0 else r[::-1]   # el sentido de SimMapa.paredes()
    if r[0] != r[-1]: r = r + [r[0]]
    P = np.array([M(c) for c in r]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; n = math.ceil(s[-1] / PASO); x = (np.arange(n) + .5) * PASO; x = np.minimum(x, s[-1])
    p = np.c_[np.interp(x, s, P[:, 0]), np.interp(x, s, P[:, 1])]; h = altura(p[:, 0] / KX, p[:, 1] / KY); T.append((p, s, P, h)); bajo = min(bajo, np.nanmin(h))
z0 = math.floor((bajo - PROF) / FILA) * FILA; nz = math.ceil((TOPE - z0) / FILA); z1 = z0 + nz * FILA; zs = z1 - (np.arange(nz) + .5) * FILA; tot = np.zeros(3); hondo = {}
js = {"paso":PASO, "ancho":ANCHO, "z0":z0, "z1":z1, "filas":nz, "sim":SIM, "anillos":[]}; col0 = 0; tiras = []
for p, s, P, h in T:
    n = len(p); u = unidad(p[:, 0] / KX, p[:, 1] / KY, .03); r = debajo(u, True); q = None
    # bajo un río que va por el límite, la roca puede salir en las dos orillas aunque no se repita a lo largo del contorno
    for i in np.flatnonzero(r < 0):
        a = p[(i + 6) % n] - p[i - 6]; a = a / (np.hypot(*a) or 1); t = np.arange(-LEJOS, LEJOS + 1, 50.); X = p[i, 0] - a[1] * t; Y = p[i, 1] + a[0] * t; r[i] = debajo(unidad(X / KX, Y / KY))[len(t) // 2]
    C = np.zeros((nz, n), np.uint8)
    for i in range(n):
        d = h[i] - zs; k = int(r[i]); u0 = max(int(u[i]), 0); c = np.full(nz, u0 | 128, np.uint8); e = cap(u0); lim = min([1e9] + [w * math.tan(math.radians(sum(lineas[f][0]["b"]) / 2)) for a in {lineas[f][0]["h"] for f in inclinadas} for w, f in primer(p[i], math.radians(a + 180), inclinadas) if lineas[f][0]["h"] == a])
        if k > 0 and grupo(k) == "ign": c[d < lim] = k | 64
        elif k > 0 and grupo(k) in FAM:
            fa = FAM[grupo(k)]
            if i % 3 == 0 or q is None or q[0] != k:   # la inclinación más cercana y lo que hay subiendo por la capa
                q = (k, None)
                for o in sorted((math.dist(p[i], m[0]), m) for m in med if m[3] == fa and math.dist(p[i], m[0]) < LEJOS)[:4]:
                    if not len(aL.query(LineString([p[i], o[1][0]]), predicate="intersects")): q = (k, o[1]); break
            if q[1] and q[1][2] >= 1:
                ang = math.radians(q[1][1] + 180); t = np.arange(0, LEJOS + 1, 40.); X = p[i, 0] + math.sin(ang) * t; Y = p[i, 1] + math.cos(ang) * t
                un = unidad(X / KX, Y / KY); un[0] = u[i]; ro = debajo(un); H = altura(X / KX, Y / KY); H[0] = h[i]; barrera = min([1e9] + [w for w, _ in primer(p[i], ang)])
                E = H[None] - zs[:, None] - t[None] * math.tan(math.radians(min(q[1][2], 89))); j = np.argmax(E <= 0, axis=1); hay = (E <= 0).any(axis=1) & (t[j] < barrera) & (d < lim)
                # por donde pasa una unidad sin equivalente no se sigue
                fuera = np.argmax(un < 0) if (un < 0).any() else len(un); v = ro[j]; hay &= (j < fuera) & (v > 0)
                ok = np.array([w > 0 and FAM.get(grupo(w)) == fa and not ORDEN.get(SIM[w - 1], 99) < ORDEN.get(SIM[k - 1], -1) for w in v]) & hay; c[ok] = v[ok] | 64
        if e: c[(d > 0) & (d <= e)] = u0
        c[(d <= FRANJA) & ~((d > e) if e else np.zeros(nz, bool))] = u0
        C[:, i] = c; a = d > FRANJA; tot += [(a & (c >> 6 == w)).sum() for w in range(3)]
        for w in ((0, 500), (500, 1500), (1500, 3000), (3000, 9000)): b = (d > max(FRANJA, w[0])) & (d <= w[1]); x = hondo.setdefault(w, [0, 0]); x[0] += b.sum(); x[1] += (b & (c < 128)).sum()
    # fallas que cruzan el contorno, con la inclinación que se ve en la pared
    borde = LineString(P); fs = []
    for i in fallas:
        x = borde.intersection(L[i])
        for g in getattr(x, "geoms", [x]):
            if g.is_empty: continue
            w = borde.project(g.centroid); j = min(len(s) - 2, max(0, int(np.searchsorted(s, w)) - 1)); az = math.atan2(*(P[j + 1] - P[j])); f = lineas[i][0]; m = 0
            if f.get("b"):
                m = math.cos(math.radians(f["h"]) - az) / math.tan(math.radians(sum(f["b"]) / 2)); m = m if abs(m) < 2.75 else 0
            fs.append([round(w), round(m, 3), 1 if m else 0, f.get("n") or ""])
    fs.sort(); fs = [f for i, f in enumerate(fs) if not i or f[0] - fs[i - 1][0] > 150]
    # tramos de la superficie, para los nombres
    tr = []; j = 0
    for i in range(1, n + 1):
        if i == n or u[i] != u[j]:
            if u[j] > 0 and (i - j) * PASO >= 400: tr.append([j * PASO, i * PASO, int(u[j])])
            j = i
    js["anillos"].append({"col":col0, "n":n, "largo":round(float(s[-1]), 1), "tramos":tr, "fallas":fs}); col0 += n; tiras.append(C)
C = np.concatenate(tiras, axis=1); k = math.ceil(C.shape[1] / ANCHO); C = np.pad(C, ((0, 0), (0, k * ANCHO - C.shape[1]))); I = np.concatenate([C[:, i * ANCHO:(i + 1) * ANCHO] for i in range(k)])
Image.fromarray(I, "L").save(G / "borde.png", optimize=True); (G / "borde.json").write_text(json.dumps(js, ensure_ascii=False, separators=(",", ":")))
print("anillos", [len(a) for a in anillos], "columnas", col0, "imagen", I.shape, "z", z0, z1, (G / "borde.png").stat().st_size, (G / "borde.json").stat().st_size)
print("bajo la franja: mapa/espesor, deducido, no se sabe", (tot / tot.sum()).round(3)); print({w:round(float(b / a), 3) for w, (a, b) in hondo.items()}); print("fallas", [len(a["fallas"]) for a in js["anillos"]])
