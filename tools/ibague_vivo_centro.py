# Ibagué Vivo: the blocks round the Plaza de Bolívar rebuilt from the Alcaldía 3D model (Falcon 2025) instead of the catastro
# (Jack 2026-12-24: "use the photos as well as the 3D model and model it perfectly the same for the Alcaldía and the dos
# cuadras from the plaza Bolívar; I want it to look outstanding").
#
#   python3 tools/ibague_vivo_teselas.py 4.44467 -75.24303 330 0.25 > l18.json   (38 tiles, ~21 MB, ~25 cm detail)
#   (download each "Data/.../*.b3dm" of l18.json from https://3d-ibague-col.falconprecision.co/ into a folder)
#   python3 tools/ibague_vivo_centro.py folder/*.b3dm
#
# From the model: a 0.5 m surface grid with the colour seen from above, and the facade colours (steep triangles). Buildings =
# what stands 2.5 m over the street and is not green (trees: the census draws those). Each building is cut into parts of
# equal height (3 m steps, so towers, setbacks and roof boxes come out) and every part becomes one toy block with the roof
# colour seen from above and the facade colour of its own walls. Output: data/ibague-vivo/centro.json, read by
# tools/ibague_vivo_bloques.py, which leaves out the catastro blocks inside the same circle.
import sys, struct, json, math, io
import numpy as np
from PIL import Image
from scipy import ndimage
import shapely
from shapely.geometry import Polygon

CEN = (-75.24303, 4.44467)       # middle of the Plaza de Bolívar
RADIO = 235                      # m: the plaza and two blocks round it
CEL = .5
KX = 111320 * math.cos(math.radians(CEN[1])); KY = 110574
N = int(2 * (RADIO + 40) / CEL)
# the grid runs along the streets of the centre (Carreras ~34° off east), so blocks come out with clean right angles
ROT = math.radians(33.9); CR_, SR_ = math.cos(ROT), math.sin(ROT)
def rot(x, y): return x * CR_ - y * SR_, x * SR_ + y * CR_
def desrot(u, v): return u * CR_ + v * SR_, -u * SR_ + v * CR_
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
def acc(j, b, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]; n, k, t = a["count"], NC[a["type"]], CT[a["componentType"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); st = bv.get("byteStride", 0); sz = np.dtype(t).itemsize * k
    if not st or st == sz: return np.frombuffer(b, t, n * k, off).reshape(n, k).astype(np.float64)
    raw = np.frombuffer(b, np.uint8, (n - 1) * st + sz, off)
    return np.stack([raw[i * st:i * st + sz].view(t) for i in range(n)]).astype(np.float64)
a_, e2 = 6378137.0, 6.69437999014e-3; b_ = a_ * math.sqrt(1 - e2); ep2 = (a_ * a_ - b_ * b_) / (b_ * b_)
def geo(v):
    x, y, z = v.T; p = np.hypot(x, y); th = np.arctan2(z * a_, p * b_)
    la = np.arctan2(z + ep2 * b_ * np.sin(th) ** 3, p - e2 * a_ * np.cos(th) ** 3); lo = np.arctan2(y, x)
    Nn = a_ / np.sqrt(1 - e2 * np.sin(la) ** 2); h = p / np.cos(la) - Nn
    E, Nn = (np.degrees(lo) - CEN[0]) * KX, (np.degrees(la) - CEN[1]) * KY
    u, w = rot(E, Nn)
    return u, w, h

DSM = np.full((N, N), -np.inf, np.float32); RGB = np.zeros((N, N, 3), np.float32)
FX, FY, FC = [], [], []            # facade samples: x, y, colour
for f in sys.argv[1:]:
    b = open(f, "rb").read()
    if b[:4] != b"b3dm": continue
    _, _, _, ftj, ftb, btj, btb = struct.unpack("<4s6I", b[:28])
    rtc = json.loads(b[28:28 + ftj]).get("RTC_CENTER", [0, 0, 0]); g = b[28 + ftj + ftb + btj + btb:]
    jl = struct.unpack("<I", g[12:16])[0]; j = json.loads(g[20:20 + jl]); bl = struct.unpack("<I", g[20 + jl:24 + jl])[0]; bb = g[28 + jl:28 + jl + bl]
    ims = {}
    for node in j["nodes"]:
        if "mesh" not in node: continue
        M = np.array(node.get("matrix", np.eye(4).flatten().tolist())).reshape(4, 4).T
        for p in j["meshes"][node["mesh"]]["primitives"]:
            v = acc(j, bb, p["attributes"]["POSITION"]); v = (np.c_[v, np.ones(len(v))] @ M.T)[:, :3]
            v = np.c_[v[:, 0], -v[:, 2], v[:, 1]] + rtc
            tex = j["materials"][p["material"]]["pbrMetallicRoughness"].get("baseColorTexture") if "material" in p else None
            if tex is None or "TEXCOORD_0" not in p["attributes"] or "indices" not in p: continue
            src = j["textures"][tex["index"]]["source"]
            if src not in ims:
                bv = j["bufferViews"][j["images"][src]["bufferView"]]; o = bv.get("byteOffset", 0)
                ims[src] = np.asarray(Image.open(io.BytesIO(bb[o:o + bv["byteLength"]])).convert("RGB"), dtype=np.float32)
            im = ims[src]; H, W = im.shape[:2]; uv = acc(j, bb, p["attributes"]["TEXCOORD_0"])
            t = acc(j, bb, p["indices"]).astype(np.int64).reshape(-1, 3)
            E, Nn_, h = geo(v)
            P3 = np.c_[E, Nn_, h]
            # samples inside every triangle (the mesh is ~25 cm, the grid 50 cm)
            ws = [(1/3, 1/3), (.6, .2), (.2, .6), (.2, .2)]
            A, B, C = P3[t[:, 0]], P3[t[:, 1]], P3[t[:, 2]]
            nrm = np.cross(B - A, C - A); ln = np.linalg.norm(nrm, axis=1) + 1e-9; nz = np.abs(nrm[:, 2]) / ln
            UA, UB, UC = uv[t[:, 0]], uv[t[:, 1]], uv[t[:, 2]]
            for wa, wb in ws:
                q = A * wa + B * wb + C * (1 - wa - wb); u = UA * wa + UB * wb + UC * (1 - wa - wb)
                px = np.clip((u[:, 0] % 1) * W, 0, W - 1).astype(int); py = np.clip((u[:, 1] % 1) * H, 0, H - 1).astype(int); col = im[py, px]
                i = ((q[:, 0] + RADIO + 40) / CEL).astype(int); k = ((q[:, 1] + RADIO + 40) / CEL).astype(int)
                ok = (i >= 0) & (i < N) & (k >= 0) & (k < N)
                top = ok & (nz > .5)
                # keep the colour of the highest sample per cell
                o = np.argsort(q[top, 2]); ii, kk = i[top][o], k[top][o]
                DSM[kk, ii] = np.maximum(DSM[kk, ii], q[top, 2][o]); RGB[kk, ii] = col[top][o]
                fa = ok & (nz < .3)
                FX.append(q[fa, 0]); FY.append(q[fa, 1]); FC.append(col[fa])
    print(f, file=sys.stderr, flush=True)
FX, FY, FC = np.concatenate(FX), np.concatenate(FY), np.concatenate(FC)
hueco = ~np.isfinite(DSM)
if hueco.any():   # fill small gaps from the nearest cell
    idx = ndimage.distance_transform_edt(hueco, return_distances=False, return_indices=True)
    DSM = DSM[tuple(idx)]; RGB = RGB[tuple(idx)]
# street level: the lowest surface within 30 m, smoothed
G = ndimage.uniform_filter(ndimage.minimum_filter(DSM, size=int(30 / CEL)), size=int(30 / CEL))
H = DSM - G
r, g, bb_ = RGB[..., 0], RGB[..., 1], RGB[..., 2]
verde = (2 * g - r - bb_ > 8) & (g >= r) & (g >= bb_ - 4)
verde = ndimage.binary_dilation(ndimage.binary_opening(verde, iterations=1), iterations=2)
edif = (H > 2.5) & ~verde
edif = ndimage.binary_opening(edif, iterations=1)
yy, xx = np.mgrid[0:N, 0:N]
dist = np.hypot(xx * CEL - RADIO - 40, yy * CEL - RADIO - 40)
edif &= dist < RADIO
NIV = np.where(edif, np.clip(np.round(ndimage.median_filter(H, size=3) / 3), 1, 40), 0).astype(np.int32)
NIV = ndimage.median_filter(NIV, size=7)              # tidy edges between levels
NIV[~edif] = 0
def caja(i, k): return shapely.box(i * CEL - RADIO - 40, k * CEL - RADIO - 40, (i + 1) * CEL - RADIO - 40, (k + 1) * CEL - RADIO - 40)
def hexc(c): return "%02x%02x%02x" % tuple(int(max(0, min(255, v))) for v in c)
# facade samples: which part they belong to (the part a step inside the wall)
partes = []
fi = np.clip(((FX + RADIO + 40) / CEL).astype(int), 0, N - 1); fk = np.clip(((FY + RADIO + 40) / CEL).astype(int), 0, N - 1)
lab_all = np.zeros((N, N), np.int32); nlab = 0
for nv in np.unique(NIV[NIV > 0]):
    lab, n = ndimage.label(NIV == nv)
    for L in range(1, n + 1):
        m = lab == L
        if m.sum() * CEL * CEL < 8: continue
        nlab += 1; lab_all[m] = nlab
# nearest part for each facade sample
near = ndimage.distance_transform_edt(lab_all == 0, return_distances=False, return_indices=True)
lab_near = lab_all[tuple(near)]
fl = lab_near[fk, fi]
for L in range(1, nlab + 1):
    m = lab_all == L
    kk, ii = np.nonzero(m)
    U = shapely.unary_union([caja(i, k) for i, k in zip(ii, kk)])
    U = U.buffer(1.0, join_style=2).buffer(-1.0, join_style=2).simplify(.5)   # clean toy shapes: no 0.5 m steps or pinholes
    nv = int(np.median(NIV[m])); roof = np.median(RGB[m], axis=0)
    fs = FC[fl == L]; wall = np.median(fs, axis=0) if len(fs) > 20 else roof
    hq = float(np.percentile(H[m], 60))
    for Q in (U.geoms if U.geom_type == "MultiPolygon" else [U]):
        Q = Polygon(Q.exterior, [r for r in Q.interiors if Polygon(r).area > 40])   # small holes are noise, real patios stay
        if Q.area >= 6: partes.append({"h": hq, "Q": Q, "roof": roof, "wall": wall})

def uv(lon, lat): return rot((lon - CEN[0]) * KX, (lat - CEN[1]) * KY)
def H_en(u, v):
    i, k = int((u + RADIO + 40) / CEL), int((v + RADIO + 40) / CEL)
    return float(H[k, i]) if 0 <= i < N and 0 <= k < N else 0.
def caja_uv(cu, cv, du, dv, ang=0.):   # a rectangle centred at cu,cv, du along a, dv across
    ca, sa = math.cos(ang), math.sin(ang)
    return Polygon([(cu + ca * a - sa * b, cv + sa * a + ca * b) for a, b in ((-du / 2, -dv / 2), (du / 2, -dv / 2), (du / 2, dv / 2), (-du / 2, dv / 2))])
EXTRA = []   # hand-made parts: Q, b (m), t (m), wall rgb, roof rgb

# --- Gobernación del Tolima (4.444017, -75.241959, OSM/mapcarta), from Jack's photos: a wide slab of 11 floors of window
# rows over terracotta bands in a white frame, an open ground floor behind orange columns, a white box and a slatted
# structure on the roof, a low annex with a mural in front on the plaza, and the YO ♥ MI TOLIMA letters.
gu, gv = uv(-75.241959, 4.444017)
sel = [p for p in partes if p["h"] >= 25 and math.hypot(p["Q"].centroid.x - gu, p["Q"].centroid.y - gv) < 30]
if sel:
    for p in sel: partes.remove(p)
    R = shapely.unary_union([p["Q"] for p in sel]).minimum_rotated_rectangle
    c = list(R.exterior.coords); e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    L1, L2 = math.hypot(*e1), math.hypot(*e2)
    largo, ancho, ang = (L1, L2, math.atan2(e1[1], e1[0])) if L1 >= L2 else (L2, L1, math.atan2(e2[1], e2[0]))
    cu, cv = R.centroid.x, R.centroid.y; ancho = min(ancho, 18.)
    # which long side faces the plaza: the side where the model is lowest 25-45 m out
    nx, ny = -math.sin(ang), math.cos(ang)
    lado = lambda sg: np.mean([H_en(cu + sg * nx * d + math.cos(ang) * a, cv + sg * ny * d + math.sin(ang) * a) for d in (25, 32, 40, 45) for a in (-15, 0, 15)])
    sg = 1 if lado(1) < lado(-1) else -1; fx, fy = sg * nx, sg * ny
    alto = 11 * 3.3 + 4.2
    blanco, terracota, naranja = [238, 236, 230], [226, 132, 92], [206, 104, 62]
    EXTRA.append((caja_uv(cu, cv, largo - 3, ancho - 4, ang), 0, 4.2, naranja, [200, 196, 188]))           # open ground floor
    for k_ in range(5):                                                                                 # orange columns
        a = (k_ - 2) * (largo - 6) / 4; EXTRA.append((caja_uv(cu + math.cos(ang) * a + fx * (ancho / 2 - .6), cv + math.sin(ang) * a + fy * (ancho / 2 - .6), .9, .9, ang), 0, 4.2, naranja, naranja))
    # the slab (banded paint), gently bowed towards the plaza like the real facade (Jack's photos)
    sag = 2.6; ca_, sa_ = math.cos(ang), math.sin(ang)
    def punto(a, b):   # a along the slab, b across (positive = plaza side)
        b += sag * (1 - (2 * a / largo) ** 2)
        return (cu + ca_ * a + fx * b, cv + sa_ * a + fy * b)
    As = np.linspace(-largo / 2, largo / 2, 13)
    curva = Polygon([punto(a, ancho / 2) for a in As] + [punto(a, -ancho / 2) for a in As[::-1]])
    EXTRA.append((curva, 4.2, alto, terracota, [224, 222, 216]))
    for sgn in (-1, 1):                                                                                 # white end frames
        a = sgn * (largo / 2 + .4); EXTRA.append((caja_uv(cu + math.cos(ang) * a, cv + math.sin(ang) * a, .8, ancho + .6, ang), 4.2, alto + .6, blanco, blanco))
    EXTRA.append((caja_uv(cu - math.cos(ang) * largo * .28, cv - math.sin(ang) * largo * .28, largo * .22, ancho * .6, ang), alto, alto + 4.5, blanco, blanco))   # white box
    for k_ in range(6):                                                                                 # slatted structure
        a = largo * .05 + k_ * 1.4; EXTRA.append((caja_uv(cu + math.cos(ang) * a, cv + math.sin(ang) * a, .35, ancho * .55, ang), alto, alto + 3, [214, 214, 212], [214, 214, 212]))
    # the annex in front, with its mural (terracotta frame), on the plaza side
    au, av = cu + fx * (ancho / 2 + 6) + math.cos(ang) * largo * .18, cv + fy * (ancho / 2 + 6) + math.sin(ang) * largo * .18
    for p in [p for p in partes if p["Q"].intersects(caja_uv(au, av, largo * .5, 10, ang))]: partes.remove(p)
    EXTRA.append((caja_uv(au, av, largo * .5, 9, ang), 0, 7.5, [222, 118, 70], [210, 206, 198]))
    # the mural on the annex's plaza face: upright panels in the mural's colours, 0.25 m proud of the wall
    mural = [[38, 92, 168], [244, 196, 40], [52, 150, 86], [214, 58, 52], [96, 60, 140], [242, 140, 40], [40, 160, 190], [230, 220, 200]]
    for k_ in range(8):
        a = (k_ - 3.5) * largo * .5 / 8
        EXTRA.append((caja_uv(au + fx * 4.6 + ca_ * a, av + fy * 4.6 + sa_ * a, largo * .5 / 8, .3, ang), 1.2, 6.6, mural[k_], mural[k_]))
    # YO ♥ MI TOLIMA letters on the plaza, in front of the annex
    lu, lv = au + fx * 9, av + fy * 9
    for k_, ch in enumerate("YO*MI TOLIMA"):
        if ch == " ": continue
        a = (k_ - 5.5) * 1.25; w = .5 if ch == "I" else 1.05
        Q = caja_uv(lu + math.cos(ang) * a, lv + math.sin(ang) * a, w, .6, ang)
        if ch == "*": EXTRA.append((Q, 0, 1.6, [214, 30, 46], [214, 30, 46]))
        else: EXTRA.append((Q, 0, 1.7, [212, 40, 40] if ch in "MI" else [248, 196, 26], [236, 92, 30]))
    print("gobernación", round(largo), "x", round(ancho), "m", file=sys.stderr)

# --- Alcaldía de Ibagué (Palacio Municipal, Calle 9 #2-59, across Calle 9 from the plaza): the big 4-floor white block
# with patios in Jack's aerial photo. White stucco, pale roof, a portico of columns facing the plaza, three flagpoles.
eu, ev = uv(-75.24347, 4.44427)
cand = [p for p in partes if 8 <= p["h"] <= 20 and p["Q"].area > 800 and math.hypot(p["Q"].centroid.x - eu, p["Q"].centroid.y - ev) < 45]
if cand:
    al = max(cand, key=lambda p: p["Q"].area); al["wall"] = np.array([246, 244, 238.]); al["roof"] = np.array([206, 202, 194.]); al["pint"] = True
    ext = list(al["Q"].exterior.coords)
    lados = [(ext[i], ext[i + 1]) for i in range(len(ext) - 1) if math.dist(ext[i], ext[i + 1]) > 15]
    (x0, y0), (x1, y1) = min(lados, key=lambda e: math.hypot((e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2))   # side facing the plaza
    Ls = math.dist((x0, y0), (x1, y1)); ux, uy = (x1 - x0) / Ls, (y1 - y0) / Ls; ox, oy = -uy, ux
    if (ox * (0 - x0) + oy * (0 - y0)) < 0: ox, oy = -ox, -oy        # outward = towards the plaza
    ang_a = math.atan2(uy, ux); n_ = int(Ls // 3.6)
    for k_ in range(1, n_):
        t_ = k_ * Ls / n_; EXTRA.append((caja_uv(x0 + ux * t_ + ox * 2.4, y0 + uy * t_ + oy * 2.4, .7, .7, ang_a), 0, 4.4, [250, 248, 242], [250, 248, 242]))
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    EXTRA.append((caja_uv(mx + ox * 1.4, my + oy * 1.4, Ls - 1, 2.8, ang_a), 4.4, 5.0, [240, 238, 232], [228, 226, 220]))   # portico roof
    for k_, fl in enumerate(([250, 214, 30], [200, 30, 40], [30, 120, 60])):   # Colombia, Tolima, Ibagué
        a = (k_ - 1) * 4; px_, py_ = mx + ox * 7 + ux * a, my + oy * 7 + uy * a
        EXTRA.append((caja_uv(px_, py_, .18, .18, ang_a), 0, 9, [230, 230, 228], [230, 230, 228]))
        EXTRA.append((caja_uv(px_ + ux * .8, py_ + uy * .8, 1.5, .08, ang_a), 7.6, 8.6, fl, fl))
    print("alcaldía", round(al["Q"].area), "m²", round(al["h"], 1), "m", file=sys.stderr)

# --- named buildings round the plaza, painted like their photos on Wikimedia Commons (camera positions, so the building is
# the one within ~30 m with the right height). Colours are the baker's paints (ibague_vivo_bloques.py PINTURAS), so the
# shader adds their details: ochre = grey plinth, red frames, white cornices; white = plinth and shutters; brick = slab edges.
OCRE, BLANCO, LADRILLO, CONCRETO, CREMA = [237, 204, 133], [242, 240, 232], [163, 92, 64], [181, 179, 171], [235, 222, 189]
NOMBRADOS = [  # lon, lat, radius m, min/max height m, paint, photo
    (-75.244239, 4.443897, 32, 4, 14, OCRE, "Conservatorioalbertocastilla2.jpg: Conservatorio del Tolima, ochre, grey-blue plinth, red frames"),
    (-75.244264, 4.443322, 30, 4, 14, OCRE, "Conservatorioalbertocastilla3.jpg: Conservatorio, the side on the plazoleta"),
    (-75.242745, 4.444119, 26, 8, 18, BLANCO, "Colegiotolimenseibague.jpg: white modernist block, ribbon windows"),
    (-75.243940, 4.444461, 26, 6, 16, OCRE, "Palaciojusticiaibague.jpg: Palacio de Justicia, sand-ochre art deco"),
    (-75.243940, 4.444461, 40, 25, 60, CREMA, "Palaciojusticiaibague.jpg: the tall cream slab with vertical fins behind it"),
    (-75.242792, 4.444169, 22, 3, 10, CONCRETO, "Casageometriaibague.jpg: raw concrete, two floors"),
    (-75.243942, 4.445503, 22, 2, 8, BLANCO, "Casashalomibague.jpg: whitewashed colonial house, brick plinth, red doors"),
    (-75.243403, 4.443253, 24, 8, 20, LADRILLO, "PXL_20210501_143102718.jpg: brick block with grey columns"),
    (-75.243336, 4.443567, 26, 6, 16, CREMA, "Seminarioconciliaribague.jpg: Seminario Conciliar, cream with round turrets"),
    (-75.241354, 4.444306, 30, 25, 50, [224, 224, 222], "Edificiobanrepibague.jpg: Banco de la República, pale grey tower"),
    (-75.241079, 4.443995, 30, 25, 60, [219, 153, 122], "Edificiobancocafeteroibague.jpg: Banco Cafetero, salmon brick tower"),
    (-75.243067, 4.445217, 24, 6, 18, BLANCO, "Edificionacionalibague.jpg: Edificio Nacional, white art deco"),
    (-75.241684, 4.444832, 20, 5, 14, BLANCO, "Edificiounijaverianaibague.jpg: white three-floor house with balcony"),
]
for lon, lat, rad, h0, h1, col, _foto in NOMBRADOS:
    nu, nv = uv(lon, lat)
    for p in partes:
        if h0 <= p["h"] <= h1 and p["Q"].area > 40 and p["Q"].distance(shapely.Point(nu, nv)) < rad:
            p["wall"] = np.array(col, float); p["pint"] = True

ROT_CALLE = 0.   # the grid is already rotated to the streets
# --- Catedral Primada (plus code 67P6CQV5+V2, east side of the plaza): white with grey bases, a gold dome on the tower
cu_, cv_ = uv(-75.24244, 4.44469)
cat = [p for p in partes if math.hypot(p["Q"].centroid.x - cu_, p["Q"].centroid.y - cv_) < 28]
for p in cat: p["wall"] = np.array([214, 214, 210.]); p["pint"] = True   # light grey body, white ornaments (Catedralibague.jpg)
if cat:
    torre = max(cat, key=lambda p: p["h"])
    tc = torre["Q"].centroid; r_ = min(3.2, math.sqrt(torre["Q"].area) / 2)
    h_ = torre["h"]; oro = [222, 182, 72]
    if h_ < 28:   # the bell tower is thin and the model's 60th-percentile height cuts it: about three naves tall (Catedralibague.jpg)
        EXTRA.append((caja_uv(tc.x, tc.y, 5.6, 5.6, ROT_CALLE), h_, 24, [214, 214, 210], [200, 200, 196]))      # shaft
        EXTRA.append((caja_uv(tc.x, tc.y, 4.4, 4.4, ROT_CALLE), 24, 28, [236, 235, 230], [210, 210, 206]))      # belfry
        h_ = 28   # a stepped gold dome reads as round at toy scale: drum, cap, lantern, cross
    for w_, z0, z1, c_ in ((3.4, 0, 1.0, [244, 242, 236]), (3.0, 1.0, 2.0, oro), (2.2, 2.0, 2.8, oro), (1.3, 2.8, 3.4, oro), (.7, 3.4, 4.2, [244, 242, 236]), (.25, 4.2, 5.6, [200, 170, 70])):
        EXTRA.append((caja_uv(tc.x, tc.y, w_, w_, ROT_CALLE), h_ + z0, h_ + z1, c_, c_))

# --- Simón Bolívar on his pedestal in the middle of the plaza
EXTRA.append((caja_uv(0, 0, 2.6, 2.6), 0, 4.2, [226, 220, 206], [220, 214, 200]))
EXTRA.append((caja_uv(0, 0, .9, .9), 4.2, 6.9, [92, 84, 70], [80, 74, 62]))

def enc(c):
    out, px, py = [], 0, 0
    for u_, v_ in list(c)[:-1]:
        x, y = desrot(u_, v_)
        X, Y = round((x / KX + CEN[0]) * 1e6), round((y / KY + CEN[1]) * 1e6); out += [X - px, Y - py]; px, py = X, Y
    return out
salida = [[round(p["h"] * 10), [enc(p["Q"].exterior.coords)] + [enc(rr.coords) for rr in p["Q"].interiors], hexc(p["roof"]), hexc(p["wall"])] + ([{"pint": 1}] if p.get("pint") else []) for p in partes]
for Q, b0, t0, cw, cr in EXTRA:
    salida.append([round(t0 * 10), [enc(Q.exterior.coords)], hexc(cr), hexc(cw), {"b": b0, "t": t0, "cw": cw, "cr": cr}])
partes = salida
json.dump({"centro": CEN, "radio": RADIO, "partes": partes}, open("data/ibague-vivo/centro.json", "w"), separators=(",", ":"))
print(len(partes), "partes", file=sys.stderr)
if len(sys.argv) > 1 and __import__("os").environ.get("IV_DEBUG"):
    Image.fromarray(np.flipud(np.clip(RGB, 0, 255).astype(np.uint8))).save("/tmp/iv/centro-rgb.png")
    v = (np.clip(NIV * 18, 0, 255)).astype(np.uint8); Image.fromarray(np.flipud(v)).save("/tmp/iv/centro-niv.png")
    Image.fromarray(np.flipud((np.clip(H, 0, 50) * 5).astype(np.uint8))).save("/tmp/iv/centro-h.png")
