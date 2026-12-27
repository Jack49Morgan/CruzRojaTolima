#!/usr/bin/env python3
"""💧 «¿A dónde va esta agua?» (rio-abajo.js, Visor de lluvia 3D): red de drenaje aguas abajo del Tolima.

Las líneas son las oficiales de CORTOLIMA (Drenajes_Tolima, 1:25.000, 135 mil). Este programa solo las une y dice hacia dónde corre cada una:
1. Descarga las líneas completas (sin simplificar) y las parte donde se tocan. El 95 % ya llega exactamente a otra línea.
2. Donde una línea no llega: si otra está a 60 m o menos, se unen (diferencia de dibujo). Si no, se sigue el terreno (data/relieve: IGAC y
   Copernicus) hasta la siguiente línea, máximo 1,5 km, y ese tramo queda marcado como SALTO. Más lejos no se une: la línea termina ahí.
   Única excepción: el río Cabrera, que sale al Huila (sin líneas de CORTOLIMA) antes de llegar al Magdalena; también queda como SALTO.
3. Sentido: aguas abajo es hacia la salida del Magdalena, al norte del Tolima, según la altura de las puntas de cada línea y cómo está dibujada.
4. Área que drena a cada tramo: cada celda de 50 m sigue la pendiente (con las líneas oficiales hundidas en el terreno) hasta la primera línea.

Los tramos se numeran de modo que todo lo que está aguas arriba del tramo i son los números i … i+sub-1.
Salida, data/cuencas/red/: indice.json (nombres, ríos con nombre, ríos junto a cada cabecera, celdas), areas.png (tramo al que drena cada celda,
en Web Mercator: id+1 = R·65536 + G·256 + B, 0 = sin dato) y t<N>.json (tramos por bloques de 4096, con su línea en el sentido del agua).
Uso: pip install numpy scipy shapely rasterio numba pillow; python3 tools/red_drenajes.py CARPETA_TEMPORAL   (unos 5 minutos)
Después, siempre: python3 tools/tiempos_viaje.py (agrega los tiempos de viaje a los t<N>.json).
"""
import collections, glob, json, os, pickle, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numba as nb, numpy as np, shapely
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform
from scipy.ndimage import binary_dilation, binary_erosion
from scipy.sparse import coo_matrix, csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
SAL = os.path.join(RAIZ, "cuencas", "red")
URL = "https://sia.cortolima.gov.co/arcgis/rest/services/Hidrologia/Drenajes_Tolima/MapServer/0/query?"
CRS = "EPSG:9377"                                        # MAGNA-SIRGAS origen nacional, metros
UNE, SALTO, BLOQUE = 60, 1500, 4096
S, X0, Y1, NX, NY = 50., 4640000., 2165000., 4800, 6060  # grid of 50 m
CAB = {"caja": (-76.15, 2.85, -74.38, 5.42), "nx": 2200} # grid of areas.png
SALIDA = (4807890.7, 2142499.2)                          # the Magdalena leaves the Tolima
OID_MAG, OID_SALD, OID_PRADO = 62385, 74282, 139811      # Magdalena, last piece of the Saldaña, Prado (its line is the shore of the reservoir)
TILDES = {"Río Guarino": "Río Guarinó", "Río Ata": "Río Atá", "Río Chili": "Río Chilí", "Río Totare": "Río Totaré", "Río San Jose": "Río San José", "Río Amoya": "Río Amoyá", "Río Cocora": "Río Cócora"}

# ---------- 1. official lines ----------
def pedir(q):
    for k in range(6):
        try:
            d = json.load(urllib.request.urlopen(URL + urllib.parse.urlencode(q), timeout=240))
            if "error" in d: raise RuntimeError(d["error"])
            return d
        except Exception:
            if k == 5: raise
            time.sleep(5 * (k + 1))

def descargar(tmp):
    os.makedirs(tmp, exist_ok=True)
    ids = sorted(pedir({"where": "1=1", "returnIdsOnly": "true", "f": "json"})["objectIds"])
    def pagina(a):
        p = f"{tmp}/{a}.json"
        if os.path.exists(p): return
        d = pedir({"where": f"OBJECTID>={ids[a]} AND OBJECTID<={ids[min(a + 999, len(ids) - 1)]}", "outSR": 9377, "geometryPrecision": 1, "f": "json",
                   "outFields": "OBJECTID,NMG,ESTADO,ORDEN,COD_SZH,COD_SZH_POMCA,MICROC,COD_MICROC,JURISDICCION"})
        json.dump(d["features"], open(p + ".t", "w")); os.rename(p + ".t", p)
    with ThreadPoolExecutor(4) as x: list(x.map(pagina, range(0, len(ids), 1000)))

def leer(tmp):
    P, C = [], []
    for p in sorted(glob.glob(tmp + "/*.json"), key=lambda s: int(os.path.basename(s)[:-5])):
        for f in json.load(open(p)):
            for r in (f.get("geometry") or {}).get("paths", []):
                if len(r) > 1: P.append(f["attributes"]); C.append(np.array(r))
    return P, C

def nombre(p):
    """Name of the stream; a main stream without one takes the official name of its own microcuenca."""
    n = re.sub(r"\s+", " ", p["NMG"] or "").strip(); q = re.sub(r"\s+", " ", p.get("MICROC") or "").strip()
    if not n and p.get("ORDEN") == "01" and re.match(r"(R[ií]o|Quebrada) (?!NN)", q) and not re.search(r"parte |directos|arriba|baja|alta", q, re.I): n = q
    n = re.sub(r"^Rio\b", "Río", n); n = re.sub(r"^Zanjon\b", "Zanjón", n)
    n = re.sub(r"^(Quebrada|Querbrada|Quebrado|Quebrad|Qda\.?|Q\.)\s", "Quebrada ", n)
    return TILDES.get(n, n)

# ---------- heights ----------
def relieve(z=12):
    R = f"{RAIZ}/relieve/{z}"; xs = sorted(map(int, os.listdir(R))); ys = sorted({int(f[:-5]) for x in xs for f in os.listdir(f"{R}/{x}")})
    H = np.full(((ys[-1] - ys[0] + 1) * 256, (xs[-1] - xs[0] + 1) * 256), np.nan, np.float32)
    for x in xs:
        for f in os.listdir(f"{R}/{x}"):
            y = int(f[:-5]); a = np.asarray(Image.open(f"{R}/{x}/{f}").convert("RGB")).astype(np.float32); i, j = (y - ys[0]) * 256, (x - xs[0]) * 256
            H[i:i + 256, j:j + 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    return H, xs[0] * 256, ys[0] * 256, 256 * 2 ** z

def alturas(DEM, E):
    H, x0, y0, W = DEM; E = np.atleast_2d(E); lo, la = map(np.array, transform(CRS, "EPSG:4326", E[:, 0], E[:, 1])); s = np.sin(np.radians(la))
    return H[((.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * W - y0).astype(int), ((lo / 360 + .5) * W - x0).astype(int)]

# ---------- terrain: where each cell of 50 m drains ----------
DI, DJ = np.array([-1, -1, -1, 0, 0, 1, 1, 1]), np.array([-1, 0, 1, -1, 1, -1, 0, 1])
@nb.njit(cache=True)
def inundar(E, semilla):
    """Priority flood from the edges: for each cell, the cell it drains to (-1 seed, -2 no data) and the order of the visit."""
    ny, nx = E.shape; N = ny * nx; dn = np.full(N, -2, np.int64); F = E.copy().ravel(); ya = np.zeros(N, np.bool_)
    hv = np.empty(N, np.float32); hs = np.empty(N, np.int64); hi = np.empty(N, np.int64); n = 0; c = 0; orden = np.empty(N, np.int64); no = 0
    def lt(a, b): return hv[a] < hv[b] or (hv[a] == hv[b] and hs[a] < hs[b])
    def sw(a, b):
        hv[a], hv[b] = hv[b], hv[a]; hs[a], hs[b] = hs[b], hs[a]; hi[a], hi[b] = hi[b], hi[a]
    for i in range(ny):
        for j in range(nx):
            if semilla[i, j]:
                k = i * nx + j; hv[n] = F[k]; hs[n] = c; hi[n] = k; c += 1; dn[k] = -1; ya[k] = True; a = n; n += 1
                while a > 0 and lt(a, (a - 1) // 2): sw(a, (a - 1) // 2); a = (a - 1) // 2
    while n > 0:
        v = hv[0]; k = hi[0]; n -= 1; hv[0] = hv[n]; hs[0] = hs[n]; hi[0] = hi[n]; a = 0
        while True:
            l = 2 * a + 1
            if l >= n: break
            if l + 1 < n and lt(l + 1, l): l += 1
            if lt(l, a): sw(l, a); a = l
            else: break
        orden[no] = k; no += 1; i, j = k // nx, k % nx
        for q in range(8):
            ii = i + DI[q]; jj = j + DJ[q]
            if ii < 0 or jj < 0 or ii >= ny or jj >= nx: continue
            t = ii * nx + jj
            if ya[t] or np.isnan(F[t]): continue
            ya[t] = True; dn[t] = k; F[t] = max(F[t], v); hv[n] = F[t]; hs[n] = c; hi[n] = t; c += 1; a = n; n += 1
            while a > 0 and lt(a, (a - 1) // 2): sw(a, (a - 1) // 2); a = (a - 1) // 2
    return dn, orden[:no]

@nb.njit(cache=True)
def heredar(lab, dn, orden):
    for k in orden:
        if lab[k] < 0 and dn[k] >= 0: lab[k] = lab[dn[k]]

def pintar_lineas(C, cortes, largo):
    """Cell → (line, first vertex of the stretch); where several share a cell, the longest line."""
    ras = np.full(NX * NY, -1, np.int64); rl = np.zeros(NX * NY); tr = []
    for k, s in enumerate(cortes):
        s = sorted(s)
        for a, b in zip(s, s[1:]):
            c = C[k][a:b + 1]; m = np.maximum(1, np.ceil(np.hypot(*np.diff(c, axis=0).T) / 20)).astype(int)
            t = np.concatenate([np.arange(1, q + 1) / q for q in m]); r = np.repeat(np.arange(len(m)), m); p = np.vstack([c[:1], c[r] + (c[r + 1] - c[r]) * t[:, None]])
            q = ((Y1 - p[:, 1]) / S).astype(int) * NX + ((p[:, 0] - X0) / S).astype(int); w = q[rl[q] < largo[k]]; ras[w] = len(tr); rl[w] = largo[k]; tr.append((k, a, b))
    return ras, rl, tr

celda = lambda p: int((Y1 - p[1]) / S) * NX + int((p[0] - X0) / S)
centro = lambda c: (X0 + (c % NX + .5) * S, Y1 - (c // NX + .5) * S)

def main(tmp):
    descargar(tmp); P, C = leer(tmp); n = len(C); DEM = relieve(); NOM = [nombre(p) for p in P]; oid = {p["OBJECTID"]: i for i, p in enumerate(P)}
    LC = np.array([np.hypot(*np.diff(c, axis=0).T).sum() for c in C]); print(n, "líneas,", round(LC.sum() / 1000), "km")
    ln = np.array([len(c) for c in C]); V = np.concatenate(C); own = np.repeat(np.arange(n), ln); off = np.r_[0, np.cumsum(ln)]; T = cKDTree(V)
    E0, E1 = V[off[:-1]], V[off[1:] - 1]; h0, h1 = alturas(DEM, E0), alturas(DEM, E1); d = h0 - h1
    # ---------- 2. joints. Ends that touch another line exactly
    vec = T.query_ball_point(np.concatenate([E0, E1]), .3); toca = np.array([any(own[j] != o for j in l) for l, o in zip(vec, np.r_[np.arange(n), np.arange(n)])]); c0, c1 = toca[:n], toca[n:]
    # al reves[k]: the water runs against the way the line was drawn
    rev = (d < -5) | ((abs(d) <= 5) & c0 & ~c1) | ((d > 5) & (d < 25) & c0 & ~c1); rev &= ~((d < -5) & (d > -25) & c1 & ~c0)
    mg = np.array([x == "Río Magdalena" for x in NOM]); rev[mg] = E0[mg, 1] > E1[mg, 1]        # it runs north through the Tolima
    uf = np.arange(len(V))
    def raiz(a):
        while uf[a] != a: uf[a] = uf[uf[a]]; a = uf[a]
        return a
    cut = [{0, int(l) - 1} for l in ln]
    for l, e in zip(vec, np.r_[off[:-1], off[1:] - 1]):
        for j in l:
            cut[own[j]].add(int(j - off[own[j]])); a, b = raiz(int(e)), raiz(int(j))
            if a != b: uf[max(a, b)] = min(a, b)
    Lg = np.array([shapely.LineString(c) for c in C], object); ST = shapely.STRtree(Lg); puentes, sueltas = [], []   # (line, vertex, line, vertex, points, m)
    print("puntas que ya llegan a otra línea:", round(100 * np.where(rev, c0, c1).mean(), 1), "%")
    for k in np.where(~np.where(rev, c0, c1))[0]:
        a = 0 if rev[k] else len(C[k]) - 1; p = C[k][a]; hk = alturas(DEM, p)[0]; pt = shapely.Point(p); ok = None
        for r in (5, 30, UNE):
            q = []
            for j in ST.query(pt, predicate="dwithin", distance=r):
                if j != k: iv = int(np.argmin(((C[j] - p) ** 2).sum(1))); q.append((Lg[j].distance(pt), int(j), iv))
            ok = next(((dd, j, iv) for dd, j, iv in sorted(q) if alturas(DEM, C[j][iv])[0] <= hk + 12), None)
            if ok: break
        if ok: cut[ok[1]].add(ok[2]); puentes.append((int(k), a, ok[1], ok[2], [tuple(p), tuple(C[ok[1]][ok[2]])], float(ok[0]), 0))
        else: sueltas.append((int(k), a))
    print("unidas a 60 m o menos:", len(puentes), "· por el terreno:", len(sueltas))
    # terrain with the official lines sunk into it, the main rivers deeper
    H, x0, y0, W = DEM; R = 2 * np.pi * 6378137; s = R / W; D = np.full((NY, NX), np.nan, np.float32)
    reproject(H, D, src_transform=from_origin(-R / 2 + x0 * s, R / 2 - y0 * s, s, s), src_crs="EPSG:3857", dst_transform=from_origin(X0, Y1, S, S), dst_crs=CRS, src_nodata=np.nan, dst_nodata=np.nan, resampling=Resampling.average)
    ras, rl, tr = pintar_lineas(C, cut, LC); E = D.copy().ravel(); li = ras >= 0; E[li] -= 20 + 15 * (rl[li] > 30000) + 15 * (rl[li] > 60000)
    hay = ~np.isnan(D); borde = hay & ~binary_erosion(hay); dn, orden = inundar(E.reshape(NY, NX), borde)
    def bajar(p, sirve, lim):
        q = celda(p); pa = [tuple(p)]; L = 0
        while True:
            e = ras[q]
            if e >= 0 and sirve(tr[e][0]): break
            t = dn[q]
            if t < 0 or L > lim: return None
            L += S * (1.4142 if abs(t - q) not in (1, NX) else 1); q = t; pa.append(centro(q))
        j, a, b = tr[e]; iv = a + int(np.argmin(((C[j][a:b + 1] - centro(q)) ** 2).sum(1))); w = C[j][iv]; L = max(L, float(np.hypot(*(w - p))))
        return j, iv, pa[:-1] + [tuple(w)], L, 1 if L > UNE else 0
    sald, mag = oid[OID_SALD], oid[OID_MAG]; sueltas = [x for x in sueltas if x[0] != sald]
    dd, ii = cKDTree(C[mag]).query(C[sald]); a = int(np.argmin(dd)); cut[sald].add(a); cut[mag].add(int(ii[a]))   # its last piece is a ring around an island, 87 m from the Magdalena
    puentes.append((sald, a, mag, int(ii[a]), [tuple(C[sald][a]), tuple(C[mag][ii[a]])], float(dd[a]), 0))
    for k, a in sueltas:
        x = bajar(C[k][a], lambda j: j != k, 60000 if NOM[k] == "Río Cabrera" else SALTO)
        if x: cut[x[0]].add(x[1]); puentes.append((k, a, *x))
    # graph: nodes = joints, edges = stretches between two joints
    def armar():
        A, B, L, K, I, J = [], [], [], [], [], []
        for k in range(n):
            q = sorted(cut[k]); cl = np.r_[0, np.cumsum(np.hypot(*np.diff(C[k], axis=0).T))]
            for a, b in zip(q, q[1:]): A.append(raiz(off[k] + a)); B.append(raiz(off[k] + b)); L.append(max(cl[b] - cl[a], .01)); K.append(k); I.append(a); J.append(b)
        for q, p in enumerate(puentes): A.append(raiz(off[p[0]] + p[1])); B.append(raiz(off[p[2]] + p[3])); L.append(max(p[5], .01)); K.append(-1 - q); I.append(0); J.append(0)
        A, B, L, K, I, J = map(np.array, (A, B, L, K, I, J)); u, q = np.unique(np.r_[A, B], return_inverse=True); m = len(A); XY = V[u]
        _, lab = connected_components(coo_matrix((np.ones(m), (q[:m], q[m:])), (len(u), len(u))), False)
        return q[:m], q[m:], L, K, I, J, XY, lab, int(np.argmin(((XY - SALIDA) ** 2).sum(1)))
    for _ in range(8):      # groups of lines still apart from the Magdalena: from their lowest ends, down the terrain
        A, B, L, K, I, J, XY, lab, out = armar(); lk = np.zeros(n, int); r = K >= 0; lk[K[r]] = lab[A[r]]; mn = np.full(lab.max() + 1, 1e9); np.minimum.at(mn, lab, alturas(DEM, XY)); mej = {}
        fin = [(k, a) for k in np.where(lk != lab[out])[0] for a in (0, len(C[k]) - 1)]
        for (k, a), h in zip(fin, alturas(DEM, np.array([C[k][a] for k, a in fin]))):
            c = lk[k]
            if h > mn[c] + 4: continue
            x = bajar(C[k][a], lambda j: lk[j] != c, SALTO)
            if x and (c not in mej or x[3] < mej[c][5]): mej[c] = (int(k), int(a), *x)
        g = list(range(lab.max() + 1)); nuevos = 0
        def gr(x):
            while g[x] != x: x = g[x]
            return x
        for c, b in sorted(mej.items(), key=lambda t: t[1][5]):
            x, y = gr(c), gr(lk[b[2]])
            if x != y: g[x] = y; cut[b[0]].add(b[1]); cut[b[2]].add(b[3]); puentes.append(b); nuevos += 1
        if not nuevos: break
    # ---------- 3. direction: shortest way to the outlet, 30 times dearer against the expected direction
    m, N = len(A), len(XY); real = K >= 0; contra = np.zeros(m, bool); contra[real] = rev[K[real]]; baja, sube = np.where(contra, A, B), np.where(contra, B, A)
    sec = np.array([k >= 0 and P[k]["ORDEN"] != "01" for k in K]); w1 = L * np.where(sec, 3, 1); w2 = w1 * 30; pr = K == oid[OID_PRADO]; w2[pr] = w1[pr]
    f, c, w, e = np.r_[baja, sube], np.r_[sube, baja], np.r_[w1, w2], np.r_[np.arange(m), np.arange(m)]; o = np.lexsort((w, c, f)); f, c, w, e = f[o], c[o], w[o], e[o]
    u = np.r_[True, (f[1:] != f[:-1]) | (c[1:] != c[:-1])]; f, c, w, e = f[u], c[u], w[u], e[u]; M = csr_matrix((w, (f, c)), (N, N)); hh = alturas(DEM, XY)
    solos = [int(q[np.argmin(hh[q])]) for g in np.unique(lab[lab != lab[out]]) for q in [np.where(lab == g)[0]]]
    dist, pre = dijkstra(M, indices=out, return_predecessors=True); d2, p2, _ = dijkstra(M, indices=solos, return_predecessors=True, min_only=True); x = np.isinf(dist); dist, pre = np.where(x, d2 + 1e9, dist), np.where(x, p2, pre)
    clave = {(int(a), int(b)): int(q) for a, b, q in zip(f, c, e)}; de = np.array([clave[(int(pre[v]), v)] if pre[v] >= 0 else -1 for v in range(N)])
    U, Dn = np.where(dist[A] < dist[B], B, A), np.where(dist[A] < dist[B], A, B); t = np.where(de >= 0)[0]; U[de[t]] = t; Dn[de[t]] = pre[t]; sig = de[Dn]
    print("km que llegan al Magdalena:", round(100 * L[lab[A] == lab[out]].sum() / L.sum(), 2), "% · grupos sueltos:", len(solos), "· saltos:", sum(p[6] for p in puentes),
          "· km contra lo esperado:", round(L[(Dn != baja) & real & ~pr].sum() / 1000))
    # ---------- 4. area of each stretch
    ras, rl, tr = pintar_lineas(C, cut, LC); ide = {(int(k), int(i)): q for q, (k, i) in enumerate(zip(K, I)) if k >= 0}; te = np.array([ide[(k, a)] for k, a, b in tr])
    La = np.where(ras >= 0, te[ras], -1); heredar(La, dn, orden); cel = np.bincount(La[La >= 0], minlength=m); orilla = np.zeros(m, bool); q = La[(binary_dilation(borde, iterations=2) & hay).ravel()]; orilla[q[q >= 0]] = True
    # number the stretches: a stretch, then everything upstream of it, the largest tributary first
    hijos = collections.defaultdict(list); raices = []
    for q in range(m): (hijos[sig[q]] if sig[q] >= 0 else raices).append(q)
    pos, pila = [], list(raices)
    while pila: q = pila.pop(); pos.append(q); pila += hijos.get(q, [])
    assert len(pos) == m; tot, sub, ori = cel.astype(np.int64).copy(), np.ones(m, int), orilla.copy()
    for q in reversed(pos):
        if sig[q] >= 0: tot[sig[q]] += tot[q]; sub[sig[q]] += sub[q]; ori[sig[q]] |= ori[q]
    ord_, pila = [], sorted(raices, key=lambda q: tot[q])
    while pila: q = pila.pop(); ord_.append(q); pila += sorted(hijos.get(q, []), key=lambda q: tot[q])
    ord_ = np.array(ord_); num = np.empty(m, int); num[ord_] = np.arange(m)
    # ---------- files ----------
    nom = [NOM[k] if k >= 0 else "" for k in K]; lista = sorted({x for x in nom if x}); ix = {x: i + 1 for i, x in enumerate(lista)}; os.makedirs(SAL, exist_ok=True)
    for f in glob.glob(SAL + "/t*.json"): os.remove(f)
    def poli(p):
        o, x, y = [], 0, 0
        for lo, la in p:
            a, b = round(lo * 1e5), round(la * 1e5)
            for v in (b - y, a - x):
                v = ~(v << 1) if v < 0 else v << 1
                while v >= 32: o.append(chr((32 | v & 31) + 63)); v >>= 5
                o.append(chr(v + 63))
            x, y = a, b
        return "".join(o)
    GE = [None] * m
    for q in range(m):
        g = np.array(puentes[-1 - K[q]][4]) if K[q] < 0 else C[K[q]][I[q]:J[q] + 1]
        if (K[q] >= 0 and U[q] != A[q]) or (K[q] < 0 and U[q] != A[q]): g = g[::-1]
        GE[q] = np.array(shapely.LineString(g).simplify(8).coords) if len(g) > 2 else g
    todo = np.concatenate(GE); lo, la = transform(CRS, "EPSG:4326", todo[:, 0], todo[:, 1]); todo = np.c_[lo, la]; o = np.r_[0, np.cumsum([len(g) for g in GE])]
    for b in range(0, m, BLOQUE):
        qs = ord_[b:b + BLOQUE]; ids = range(b, b + len(qs))
        json.dump({"nx": [int(i - num[sig[q]]) if sig[q] >= 0 else 0 for i, q in zip(ids, qs)], "sub": [int(sub[q]) for q in qs], "ha": [round(tot[q] * S * S / 1e4) for q in qs], "m": [round(float(L[q])) for q in qs],
                   "n": [ix.get(nom[q], 0) for q in qs],   # f: 1 main river, 2 gap followed on the terrain, 4 its area reaches the end of the heights we have (more water comes from outside)
                   "f": [int((K[q] >= 0 and P[K[q]]["ORDEN"] == "01") + 2 * (K[q] < 0 and puentes[-1 - K[q]][6]) + 4 * ori[q]) for q in qs], "g": [poli(todo[o[q]:o[q + 1]]) for q in qs]},
                  open(f"{SAL}/t{b // BLOQUE}.json", "w"), ensure_ascii=False, separators=(",", ":"))
    # mouths of the named streams (the last stretch with the name) that drain 10 km² or more
    boca = [q for q in range(m) if nom[q] and tot[q] * S * S >= 1e7]; mejor = {}
    for q in sorted(boca, key=lambda q: -tot[q]):
        z = sig[q]; v = 0
        while z >= 0 and nom[z] != nom[q] and L[z] < 3000 and v < 12: z = sig[z]; v += 1
        if z < 0 or nom[z] != nom[q]: mejor.setdefault((nom[q], int(num[q])), q)
    bocas = [[int(num[q]), ix[nom[q]], round(tot[q] * S * S / 1e4)] for q in mejor.values()]
    # streams by each cabecera municipal, the largest three
    lug = json.load(open(RAIZ + "/horas-ideam-lugares.json")); arb = shapely.STRtree([shapely.LineString(g) if len(g) > 1 else shapely.Point(g[0]) for g in GE]); cab = {}
    for x, v in lug.items():
        px, py = transform("EPSG:4326", CRS, [v[1]], [v[0]]); r = {}
        for lej, ha in ((1500, 200), (3000, 100)):      # a large river counts up to 3 km; without any stream, look a bit farther
            for q in arb.query(shapely.Point(px[0], py[0]), predicate="dwithin", distance=3000):
                if not nom[q] or tot[q] * S * S < ha * 1e4: continue
                if shapely.distance(arb.geometries[q], shapely.Point(px[0], py[0])) > (3000 if tot[q] * S * S > 3e8 else lej): continue
                if nom[q] not in r or tot[q] > tot[r[nom[q]]]: r[nom[q]] = int(q)
            if r: break
        cab[x] = [int(num[q]) for q in sorted(r.values(), key=lambda q: -tot[q])[:3]]
    # grid of areas in Web Mercator
    w, s_, e_, n_ = CAB["caja"]; my = lambda la: .5 - np.log(np.tan(np.pi / 4 + np.radians(la) / 2)) / (2 * np.pi); nx = CAB["nx"]; pas = (e_ - w) / 360 / nx; ny = round((my(s_) - my(n_)) / pas); dst = np.full((ny, nx), -1, np.int32)
    lab2 = np.where(La >= 0, num[La], -1).astype(np.int32).reshape(NY, NX)
    reproject(lab2, dst, src_transform=from_origin(X0, Y1, S, S), src_crs=CRS, dst_transform=from_origin((w / 360) * R, (.5 - my(n_)) * R, pas * R, pas * R), dst_crs="EPSG:3857", src_nodata=-1, dst_nodata=-1, resampling=Resampling.nearest)
    v = (dst + 1).astype(np.uint32); Image.fromarray(np.dstack([v >> 16 & 255, v >> 8 & 255, v & 255]).astype(np.uint8)).save(SAL + "/areas.png", optimize=True)
    y1 = my(n_) + ny * pas; sur = np.degrees(2 * np.arctan(np.exp((.5 - y1) * 2 * np.pi)) - np.pi / 2)
    json.dump({"fuente": "CORTOLIMA, Drenajes_Tolima 1:25.000 (sia.cortolima.gov.co); uniones, sentido y áreas calculados por el SAT con el relieve del IGAC y Copernicus", "fecha": time.strftime("%Y-%m-%d"), "tramos": m, "bloque": BLOQUE,
               "caja": [w, round(float(sur), 7), e_, n_], "nx": nx, "ny": ny, "nombres": lista, "bocas": bocas, "cab": cab}, open(SAL + "/indice.json", "w"), ensure_ascii=False, separators=(",", ":"))
    pickle.dump(dict(num=num, sig=sig, K=K, L=L, P=P, nom=nom, tot=tot, U=U, Dn=Dn, XY=XY, I=I), open(tmp + "/red.pkl", "wb"))
    print(m, "tramos;", {f: os.path.getsize(f"{SAL}/{f}") // 1024 for f in sorted(os.listdir(SAL)) if not f.startswith("t")}, "KB; bloques", sum(os.path.getsize(f) for f in glob.glob(SAL + "/t*.json")) // 1024, "KB")

if __name__ == "__main__":
    main(sys.argv[1])
