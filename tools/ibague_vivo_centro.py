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
    EXTRA.append((caja_uv(cu, cv, largo, ancho, ang), 4.2, alto, terracota, [224, 222, 216]))            # the slab (banded paint)
    for sgn in (-1, 1):                                                                                 # white end frames
        a = sgn * (largo / 2 + .4); EXTRA.append((caja_uv(cu + math.cos(ang) * a, cv + math.sin(ang) * a, .8, ancho + .6, ang), 4.2, alto + .6, blanco, blanco))
    EXTRA.append((caja_uv(cu - math.cos(ang) * largo * .28, cv - math.sin(ang) * largo * .28, largo * .22, ancho * .6, ang), alto, alto + 4.5, blanco, blanco))   # white box
    for k_ in range(6):                                                                                 # slatted structure
        a = largo * .05 + k_ * 1.4; EXTRA.append((caja_uv(cu + math.cos(ang) * a, cv + math.sin(ang) * a, .35, ancho * .55, ang), alto, alto + 3, [214, 214, 212], [214, 214, 212]))
    # the annex in front, with its mural (terracotta frame), on the plaza side
    au, av = cu + fx * (ancho / 2 + 6) + math.cos(ang) * largo * .18, cv + fy * (ancho / 2 + 6) + math.sin(ang) * largo * .18
    for p in [p for p in partes if p["Q"].intersects(caja_uv(au, av, largo * .5, 10, ang))]: partes.remove(p)
    EXTRA.append((caja_uv(au, av, largo * .5, 9, ang), 0, 7.5, [222, 118, 70], [210, 206, 198]))
    # YO ♥ MI TOLIMA letters on the plaza, in front of the annex
    lu, lv = au + fx * 9, av + fy * 9
    for k_, ch in enumerate("YO*MI TOLIMA"):
        if ch == " ": continue
        a = (k_ - 5.5) * 1.25; w = .5 if ch == "I" else 1.05
        Q = caja_uv(lu + math.cos(ang) * a, lv + math.sin(ang) * a, w, .6, ang)
        if ch == "*": EXTRA.append((Q, 0, 1.6, [214, 30, 46], [214, 30, 46]))
        else: EXTRA.append((Q, 0, 1.7, [212, 40, 40] if ch in "MI" else [248, 196, 26], [236, 92, 30]))
    print("gobernación", round(largo), "x", round(ancho), "m", file=sys.stderr)

# --- Catedral Primada (plus code 67P6CQV5+V2, east side of the plaza): white with grey bases, a gold dome on the tower
cu_, cv_ = uv(-75.24244, 4.44469)
cat = [p for p in partes if math.hypot(p["Q"].centroid.x - cu_, p["Q"].centroid.y - cv_) < 28]
for p in cat: p["wall"] = np.array([242, 240, 234.]); p["pint"] = True
if cat:
    torre = max(cat, key=lambda p: p["h"])
    tc = torre["Q"].centroid; r_ = min(3.2, math.sqrt(torre["Q"].area) / 2)
    EXTRA.append((caja_uv(tc.x, tc.y, r_ * 1.4, r_ * 1.4), torre["h"], torre["h"] + 2.2, [222, 182, 72], [232, 190, 70]))   # gold dome
    EXTRA.append((caja_uv(tc.x, tc.y, .7, .7), torre["h"] + 2.2, torre["h"] + 4.2, [240, 238, 232], [220, 190, 90]))     # lantern and cross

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
