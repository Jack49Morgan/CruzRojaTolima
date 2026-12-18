# Ibagué Vivo "ciudad de juguete": colours of every catastro block of Comuna 1 from the Alcaldía 3D model (Falcon 2025),
# plus tree crowns found in the model. Reads data/ibague-vivo/comuna1.json (tools/ibague_vivo.py) and the model's b3dm tiles.
# python3 tools/ibague_vivo_colores.py comuna1.json arboles.bin tiles/*.b3dm   (rewrites comuna1.json with "c": colours)
import sys, struct, json, math, io
import numpy as np
from PIL import Image, ImageFilter
CJ, outb, tiles = sys.argv[1], sys.argv[2], sys.argv[3:]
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
def hexc(c): return "%02x%02x%02x" % tuple(int(max(0, min(255, round(v)))) for v in c)
cols = []; usados = np.zeros(len(E), bool); sin = 0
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
    if len(techo): cols.append(hexc(np.median(COL[techo], 0)))
    else: cols.append(""); sin += 1
D["c"] = cols
print("bloques sin color", sin, file=sys.stderr)
json.dump(D, open(CJ, "w"), separators=(",", ":"))
# toy trees: green vertices more than 2.5 m above the ground and outside the blocks, in 3 m cells joined into crowns
gx = COL[:, 1] * 2 - COL[:, 0] - COL[:, 2]
veg = (gx > 22) & (COL[:, 1] > COL[:, 2]) & (hag > 2.5) & (hag < 35) & ~usados
vid = np.flatnonzero(veg); print("vertices verdes", len(vid), file=sys.stderr)
CS2 = 3; gi, gj = np.floor(E[vid] / CS2).astype(int), np.floor(Nn[vid] / CS2).astype(int)
cells = {}
for k, c in enumerate(zip(gi.tolist(), gj.tolist())): cells.setdefault(c, []).append(vid[k])
cells = {c: v for c, v in cells.items() if len(v) >= 3}
lab = {}; ARB = []
for c in cells:
    if c in lab: continue
    pila = [c]; lab[c] = 1; comp = []
    while pila:
        q = pila.pop(); comp.append(q)
        for d in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,-1),(1,-1),(-1,1)):
            nb = (q[0] + d[0], q[1] + d[1])
            if nb in cells and nb not in lab: lab[nb] = 1; pila.append(nb)
    grupos = {}
    for q in comp: grupos.setdefault((q[0] // 3, q[1] // 3), []).append(q)
    for gq in grupos.values():
        if len(gq) < 2: continue
        ids = np.array([i for q in gq for i in cells[q]])
        top = np.percentile(h[ids], 85); gr = np.median(h[ids] - hag[ids])
        if top - gr < 3: continue
        r = min(max(math.sqrt(len(gq) * CS2 * CS2 / math.pi) * 1.15, 1.8), 7.0)
        ARB.append((E[ids].mean(), Nn[ids].mean(), gr, top, r))
print("copas", len(ARB), file=sys.stderr)
# keep only crowns inside Comuna 1
cm = D["comuna"]; polys = cm["coordinates"] if cm["type"] == "MultiPolygon" else [cm["coordinates"]]
ax = np.array([a_[0] for a_ in ARB]); ay = np.array([a_[1] for a_ in ARB]); okc = np.zeros(len(ARB), bool)
for pg in polys: okc |= dentro(ax, ay, [((lo_ - lon0) * KX, (la_ - lat0) * KY) for lo_, la_ in pg[0]])
ARB = [a_ for a_, k in zip(ARB, okc) if k]; print("copas en la comuna", len(ARB), file=sys.stderr)
h0 = math.floor(min(a_[2] for a_ in ARB))
with open(outb, "wb") as f:
    f.write(b"IVM2" + struct.pack("<3d2I", lon0, lat0, h0, 0, 0))
    f.write(struct.pack("<I", len(ARB))); f.write(np.array([(x_, y_, g_ - h0, t_ - h0, r_) for x_, y_, g_, t_, r_ in ARB], dtype=np.float32).tobytes())
