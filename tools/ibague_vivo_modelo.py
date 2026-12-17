# Bake Falcon/Alcaldía 3D tiles (b3dm) into a light, untextured mesh of buildings for ibague-vivo.html.
# python3 tools/ibague_vivo_modelo.py out.bin lat lon radio_m tile1.b3dm tile2.b3dm ...
# Tiles: python3 tools/ibague_vivo_teselas.py 4.4447 -75.2424 250 1 lists the L16 b3dm near the point (download them first).
# Output (little-endian): "IVM2", f64 lon0, lat0, h0, u32 nV, u32 nT, i16[nV*3] (dm east/north/up from origin),
# u8[nV] height above ground (m), u8[nV*3] RGB colour sampled from the model photo texture (blurred), u32 or u16 [nT*3] indices (u16 when nV < 65536). Flat shading is done in the shader. Trees (green triangles) are
# taken out and stored as crowns at the end: u32 n, f32[n*5] x, y, ground, top, radius.
import sys, struct, json, math
import numpy as np, io
from PIL import Image, ImageFilter
out, lat0, lon0, RAD = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
def acc(j, bin_, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]; n, k, t = a["count"], NC[a["type"]], CT[a["componentType"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); st = bv.get("byteStride", 0); sz = np.dtype(t).itemsize * k
    if not st or st == sz: return np.frombuffer(bin_, t, n * k, off).reshape(n, k).astype(np.float64)
    raw = np.frombuffer(bin_, np.uint8, (n - 1) * st + sz, off)
    return np.stack([raw[i * st:i * st + sz].view(t) for i in range(n)]).astype(np.float64)
P, T, COL = [], [], []; nv = 0
for f in sys.argv[5:]:
    b = open(f, "rb").read(); _, _, _, ftj, ftb, btj, btb = struct.unpack("<4s6I", b[:28])
    rtc = json.loads(b[28:28 + ftj]).get("RTC_CENTER", [0, 0, 0]); g = b[28 + ftj + ftb + btj + btb:]
    jl = struct.unpack("<I", g[12:16])[0]; j = json.loads(g[20:20 + jl]); bl = struct.unpack("<I", g[20 + jl:24 + jl])[0]; bin_ = g[28 + jl:28 + jl + bl]
    for node in j["nodes"]:
        if "mesh" not in node: continue
        M = np.array(node.get("matrix", np.eye(4).flatten().tolist())).reshape(4, 4).T
        for p in j["meshes"][node["mesh"]]["primitives"]:
            v = acc(j, bin_, p["attributes"]["POSITION"]); v = (np.c_[v, np.ones(len(v))] @ M.T)[:, :3]
            v = np.c_[v[:, 0], -v[:, 2], v[:, 1]] + rtc                     # glTF y-up -> 3D Tiles z-up, + RTC
            uv = acc(j, bin_, p["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in p["attributes"] else None
            col = np.full((len(v), 3), 200.0)
            tex = j["materials"][p["material"]]["pbrMetallicRoughness"].get("baseColorTexture") if "material" in p else None
            if uv is not None and tex is not None:
                bv = j["bufferViews"][j["images"][j["textures"][tex["index"]]["source"]]["bufferView"]]; o = bv.get("byteOffset", 0)
                im = Image.open(io.BytesIO(bin_[o:o + bv["byteLength"]])).convert("RGB")
                im = np.asarray(im.filter(ImageFilter.BoxBlur(3)), dtype=np.float64); H, W = im.shape[:2]
                px = np.clip((uv[:, 0] % 1) * W, 0, W - 1).astype(int); py = np.clip((uv[:, 1] % 1) * H, 0, H - 1).astype(int)
                col = im[py, px]
            COL.append(col)
            ix = acc(j, bin_, p["indices"]).astype(np.int64).reshape(-1, 3) if "indices" in p else np.arange(len(v)).reshape(-1, 3)
            P.append(v); T.append(ix + nv); nv += len(v)
X = np.vstack(P); T = np.vstack(T); COL = np.vstack(COL)
# ECEF -> geodetic (Bowring)
a, e2 = 6378137.0, 6.69437999014e-3; b_ = a * math.sqrt(1 - e2); ep2 = (a * a - b_ * b_) / (b_ * b_)
x, y, z = X.T; p = np.hypot(x, y); th = np.arctan2(z * a, p * b_)
la = np.arctan2(z + ep2 * b_ * np.sin(th) ** 3, p - e2 * a * np.cos(th) ** 3); lo = np.arctan2(y, x)
N = a / np.sqrt(1 - e2 * np.sin(la) ** 2); h = p / np.cos(la) - N
E = (np.degrees(lo) - lon0) * 111320 * math.cos(math.radians(lat0)); Nn = (np.degrees(la) - lat0) * 110574
# ground: 5th percentile of heights per 12 m cell, then the lowest of the 5x5 neighbourhood
C = 12; ci, cj = np.floor(E / C).astype(int), np.floor(Nn / C).astype(int); i0, j0 = ci.min(), cj.min()
G = np.full((ci.max() - i0 + 1, cj.max() - j0 + 1), np.inf)
key = (ci - i0) * G.shape[1] + (cj - j0); order = np.argsort(key); ks, hs = key[order], h[order]
starts = np.r_[0, np.flatnonzero(np.diff(ks)) + 1]
for s, e in zip(starts, np.r_[starts[1:], len(ks)]): G.flat[ks[s]] = np.percentile(hs[s:e], 5)
from numpy.lib.stride_tricks import sliding_window_view
Gp = np.pad(G, 2, constant_values=np.inf); G2 = sliding_window_view(Gp, (5, 5)).min(axis=(2, 3))
hag = h - G2[ci - i0, cj - j0]
# keep triangles inside the circle that rise > 2.5 m above the ground (roofs and walls; streets and lawns go)
tm = hag[T].max(1); cx, cy = E[T].mean(1), Nn[T].mean(1)
keep = (tm > 2.5) & (np.hypot(cx, cy) < RAD) & (hag[T].min(1) > -3)
T = T[keep]
tc = COL[T].mean(1); exg = 2 * tc[:, 1] - tc[:, 0] - tc[:, 2]
veg = (exg > 18) & (tc[:, 1] > tc[:, 2])
VT = T[veg]; T = T[~veg]
print("triangulos de vegetacion", len(VT), file=sys.stderr)
# crowns: 3 m cells with vegetation, joined with their neighbours; big patches split into 9 m pieces
vp = np.unique(VT); vp = vp[hag[vp] > 2.5]
CS = 3; gi, gj = np.floor(E[vp] / CS).astype(int), np.floor(Nn[vp] / CS).astype(int)
cells = {}
for k, c in enumerate(zip(gi, gj)): cells.setdefault(c, []).append(vp[k])
lab, comps = {}, []
for c in cells:
    if c in lab: continue
    st = [c]; lab[c] = len(comps); comp = []
    while st:
        a_ = st.pop(); comp.append(a_)
        for d in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,-1),(1,-1),(-1,1)):
            nb = (a_[0] + d[0], a_[1] + d[1])
            if nb in cells and nb not in lab: lab[nb] = lab[c]; st.append(nb)
    comps.append(comp)
ARB = []
for comp in comps:
    groups = {}
    for c in comp: groups.setdefault((c[0] // 3, c[1] // 3), []).append(c)
    for g in groups.values():
        if len(g) < 2: continue
        ids = np.array([i for c in g for i in cells[c]])
        x, y = E[ids].mean(), Nn[ids].mean(); top = np.percentile(h[ids], 85); gr = np.median(h[ids] - hag[ids])
        r = min(max(math.sqrt(len(g) * CS * CS / math.pi) * 1.15, 1.8), 7.0)
        if top - gr < 3: continue
        ARB.append((x, y, gr, top, r))
print("copas", len(ARB), file=sys.stderr)
used = np.unique(T); remap = np.full(len(X), -1); remap[used] = np.arange(len(used)); T = remap[T]
h0 = float(np.floor(min(h[used].min(), min([a[2] for a in ARB], default=1e9)))); E, Nn, h, hag, COL = E[used], Nn[used], h[used] - h0, hag[used], COL[used]
nV, nT = len(used), len(T); print("vertices", nV, "triangulos", nT, "h0", h0, file=sys.stderr)
with open(out, "wb") as f:
    f.write(b"IVM2" + struct.pack("<3d2I", lon0, lat0, h0, nV, nT))
    f.write(np.round(np.c_[E, Nn, h] * 10).astype(np.int16).tobytes())
    f.write(np.clip(np.round(hag), 0, 255).astype(np.uint8).tobytes())
    f.write(np.clip(np.round(COL), 0, 255).astype(np.uint8).tobytes())
    if nV % 2: f.write(b"\0")                                           # align the u16/u32 index block
    pad = (36 + nV * 10 + (nV % 2)) % 4
    if nV >= 65536 and pad: f.write(b"\0" * (4 - pad))
    f.write(T.astype(np.uint16 if nV < 65536 else np.uint32).tobytes())
    # crowns: u32 n, then f32[n*5] (x, y east/north m, ground and top m above h0, radius m)
    f.write(struct.pack("<I", len(ARB)))
    if ARB: f.write(np.array([(x, y, g - h0, t - h0, r) for x, y, g, t, r in ARB], dtype=np.float32).tobytes())
