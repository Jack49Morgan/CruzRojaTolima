# Ibagué Vivo "ciudad de juguete": colours of every catastro block of Comuna 1 from the Alcaldía 3D model (Falcon 2025),
# plus tree crowns found in the model. Reads data/ibague-vivo/comuna1.json (tools/ibague_vivo.py) and the model's b3dm tiles.
# python3 tools/ibague_vivo_colores.py comuna1.json arboles.bin censo-comuna1.json tiles/*.b3dm
# (rewrites comuna1.json with "c": roof colours and "g": ground height of each block, m above the arboles.bin h0)
# censo: https://www.datos.gov.co/resource/am4p-tz7w.json?comuna=1&$limit=50000 (Censo de Arbolado urbano, Alcaldía de Ibagué)
import sys, struct, json, math, io
import numpy as np
from PIL import Image, ImageFilter
CJ, outb, censo, tiles = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
D = json.load(open(CJ))
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
def acc(j, b, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]; n, k, t = a["count"], NC[a["type"]], CT[a["componentType"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); st = bv.get("byteStride", 0); sz = np.dtype(t).itemsize * k
    if not st or st == sz: return np.frombuffer(b, t, n * k, off).reshape(n, k).astype(np.float64)
    raw = np.frombuffer(b, np.uint8, (n - 1) * st + sz, off)
    return np.stack([raw[i * st:i * st + sz].view(t) for i in range(n)]).astype(np.float64)
X, COL = [], []
for f in tiles:
    b = open(f, "rb").read(); _, _, _, ftj, ftb, btj, btb = struct.unpack("<4s6I", b[:28])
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
            if tex is None or "TEXCOORD_0" not in p["attributes"]: continue
            src = j["textures"][tex["index"]]["source"]
            if src not in ims:
                bv = j["bufferViews"][j["images"][src]["bufferView"]]; o = bv.get("byteOffset", 0)
                ims[src] = np.asarray(Image.open(io.BytesIO(bb[o:o + bv["byteLength"]])).convert("RGB").filter(ImageFilter.BoxBlur(2)), dtype=np.float32)
            im = ims[src]; H, W = im.shape[:2]; uv = acc(j, bb, p["attributes"]["TEXCOORD_0"])
            px = np.clip((uv[:, 0] % 1) * W, 0, W - 1).astype(int); py = np.clip((uv[:, 1] % 1) * H, 0, H - 1).astype(int)
            X.append(v); COL.append(im[py, px])
X = np.vstack(X); COL = np.vstack(COL)
a, e2 = 6378137.0, 6.69437999014e-3; b_ = a * math.sqrt(1 - e2); ep2 = (a * a - b_ * b_) / (b_ * b_)
x, y, z = X.T; p = np.hypot(x, y); th = np.arctan2(z * a, p * b_)
la = np.arctan2(z + ep2 * b_ * np.sin(th) ** 3, p - e2 * a * np.cos(th) ** 3); lo = np.arctan2(y, x)
N = a / np.sqrt(1 - e2 * np.sin(la) ** 2); h = p / np.cos(la) - N
lat0, lon0 = 4.4488, -75.2500; KX = 111320 * math.cos(math.radians(lat0)); KY = 110574
E = (np.degrees(lo) - lon0) * KX; Nn = (np.degrees(la) - lat0) * KY
print("vertices", len(E), file=sys.stderr)
# ground: 5th percentile per 12 m cell, lowest of the 5x5 neighbourhood
C = 12; ci, cj = np.floor(E / C).astype(int), np.floor(Nn / C).astype(int); i0, j0 = ci.min(), cj.min()
G = np.full((ci.max() - i0 + 1, cj.max() - j0 + 1), np.inf); key = (ci - i0) * G.shape[1] + (cj - j0)
o_ = np.argsort(key); ks, hs = key[o_], h[o_]; st = np.r_[0, np.flatnonzero(np.diff(ks)) + 1]
for s, e in zip(st, np.r_[st[1:], len(ks)]): G.flat[ks[s]] = np.percentile(hs[s:e], 5)
from numpy.lib.stride_tricks import sliding_window_view
G2 = sliding_window_view(np.pad(G, 2, constant_values=np.inf), (5, 5)).min(axis=(2, 3)); hag = h - G2[ci - i0, cj - j0]
# vertex index by 4 m cell
CS = 4; vi, vj = np.floor(E / CS).astype(int), np.floor(Nn / CS).astype(int)
vk = vi.astype(np.int64) * 100000 + vj; vo = np.argsort(vk); vks = vk[vo]
def cerca(x0, y0, x1, y1):
    out = []
    for i in range(int(math.floor(x0 / CS)), int(math.floor(x1 / CS)) + 1):
        lo_ = np.searchsorted(vks, i * 100000 + int(math.floor(y0 / CS))); hi_ = np.searchsorted(vks, i * 100000 + int(math.floor(y1 / CS)), "right")
        out.append(vo[lo_:hi_])
    return np.concatenate(out) if out else np.zeros(0, int)
def dentro(px, py, ring):
    r = np.asarray(ring); c = np.zeros(len(px), bool); xj, yj = r[-1]
    for xi, yi in r:
        m = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi); c ^= m; xj, yj = xi, yi
    return c
# ground under a block or tree: lowest 5th percentile of the 3x3 cells around it (36 m), finer than the 60 m used above
G3 = sliding_window_view(np.pad(G, 1, constant_values=np.inf), (3, 3)).min(axis=(2, 3))
GF = np.where(np.isfinite(G3), G3, np.nan); GMED = float(np.nanmedian(GF))
def suelo(x_, y_):
    i, j = int(math.floor(x_ / C)) - i0, int(math.floor(y_ / C)) - j0
    if 0 <= i < G3.shape[0] and 0 <= j < G3.shape[1] and np.isfinite(G3[i, j]): return float(G3[i, j])
    return GMED
def hexc(c): return "%02x%02x%02x" % tuple(int(max(0, min(255, round(v)))) for v in c)
cols = []; gs = []; usados = np.zeros(len(E), bool); sin = 0
for b0, t, rings in D["p"]:
    e = rings[0]; xs, ys, px_, py_ = [], [], 0, 0
    for k in range(0, len(e), 2): px_ += e[k]; py_ += e[k + 1]; xs.append((px_ / 1e6 - lon0) * KX); ys.append((py_ / 1e6 - lat0) * KY)
    ring = list(zip(xs, ys)); x0, x1, y0, y1 = min(xs) - 2, max(xs) + 2, min(ys) - 2, max(ys) + 2
    ids = cerca(x0, y0, x1, y1)
    if not len(ids): ids = cerca(x0 - 6, y0 - 6, x1 + 6, y1 + 6)
    if len(ids):
        ins = dentro(E[ids], Nn[ids], ring); top = t * 3
        techo = ids[ins & (hag[ids] > max(1.5, top * .55))]
        if len(techo) < 3: techo = ids[ins]
        if len(techo) < 3: techo = ids
        usados[ids[ins]] = True
    else: techo = ids
    gs.append(suelo(np.mean(xs), np.mean(ys)))
    if len(techo): cols.append(hexc(np.median(COL[techo], 0)))
    else: cols.append(""); sin += 1
D["c"] = cols
print("bloques sin color", sin, file=sys.stderr)
# real trees: the census (one point per tree, EPSG:3116 MAGNA-SIRGAS Bogotá; the export lost its decimal points, so
# x/y keep 6 integer digits and heights/diameters >= 13 are read as tenths, e.g. "65" = 6,5 m)
from pyproj import Transformer
tr = Transformer.from_crs(3116, 4326, always_xy=True)
def num(v, cap=13):
    try: f = float(v)
    except Exception: return None
    return f / 10 if f >= cap else f
FLOR = {"Ocobo": 1, "Guayacan": 2, "Acacio_amarillo": 2, "Cana_fistula": 2, "Tulipan_africano": 3, "Cambulo": 3, "Gualanday": 4, "Jacaranda": 4}
ARB = []
for t_ in json.load(open(censo)):
    try: X_ = float(t_["x"][:6] + "." + t_["x"][6:]); Y_ = float(t_["y"][:6] + "." + t_["y"][6:])
    except Exception: continue
    lo_, la_ = tr.transform(X_, Y_); ex, ny = (lo_ - lon0) * KX, (la_ - lat0) * KY
    alt = num(t_.get("altura_total")) or 5; fus = num(t_.get("altura_fuste")) or min(2, alt / 3); cop = num(t_.get("diametro_copa")) or 3
    alt = min(max(alt, 1.5), 30); fus = min(max(fus, .3), alt * .8); cop = min(max(cop, 1), 20)
    nom = t_.get("nom_comun") or ""; tipo = 9 if nom.startswith("Palma") else next((v for k, v in FLOR.items() if nom.startswith(k)), 0)
    ARB.append((ex, ny, suelo(ex, ny), alt, fus, cop / 2, tipo))
print("arboles del censo", len(ARB), file=sys.stderr)
h0 = math.floor(GMED - 60)
D["g"] = [round(g_ - h0, 1) for g_ in gs]; D["h0"] = h0; D["o"] = [lon0, lat0]
json.dump(D, open(CJ, "w"), separators=(",", ":"))
with open(outb, "wb") as f:
    # IVA1: f64 lon0, lat0, h0, u32 n, then f32[n*7]: x, y (m east/north), ground (m above h0), total height, trunk height, crown radius, kind
    # (0 green, 1 pink ocobo, 2 yellow, 3 orange, 4 purple, 9 palm)
    f.write(b"IVA1" + struct.pack("<3dI", lon0, lat0, h0, len(ARB)))
    f.write(np.array([(x_, y_, g_ - h0, a_, b2, r_, k_) for x_, y_, g_, a_, b2, r_, k_ in ARB], dtype=np.float32).tobytes())
