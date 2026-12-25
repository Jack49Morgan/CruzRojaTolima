# Ibagué Vivo: real building heights from the Alcaldía 3D model (Falcon 2025), for the blocks whose catastro floors are wrong
# (Jack 2026-12-24: "certain elements are missing, the estadio, the gobernación etc": the stadium stands and the Gobernación
# came out as 1-2 floor slabs because the catastro layer gives them 1-2 floors).
#
#   python3 tools/ibague_vivo_teselas.py 4.43 -75.2 9000 8 > l13.json     (463 tiles, ~100 MB, level 13: ~1 m detail)
#   (download each "Data/.../*.b3dm" of l13.json from https://3d-ibague-col.falconprecision.co/ into a folder)
#   python3 tools/ibague_vivo_alturas.py folder/*.b3dm
#
# Writes "m" into every data/ibague-vivo/comunaN.json: per block, the model's height above the ground in decimetres (median
# over the block, so a tree over a roof does not count, above the lowest tenth of the street ring 2-15 m around it), or -1 where the model has no data. tools/ibague_vivo_bloques.py
# "x": for blocks over 2,500 m², the parts that stand above the ground, [height dm, rings like "p"], drawn instead of the block.
# tools/ibague_vivo_bloques.py uses "m" where the model says the block is clearly taller than its catastro floors, and drops large blocks that the
# model shows flat (a football pitch or a car park drawn as a building).
import sys, struct, json, math
import numpy as np
import shapely
from shapely.geometry import Polygon
from numpy.lib.stride_tricks import sliding_window_view

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
def acc(j, b, i):
    a = j["accessors"][i]; bv = j["bufferViews"][a["bufferView"]]; n, k, t = a["count"], NC[a["type"]], CT[a["componentType"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); st = bv.get("byteStride", 0); sz = np.dtype(t).itemsize * k
    if not st or st == sz: return np.frombuffer(b, t, n * k, off).reshape(n, k).astype(np.float64)
    raw = np.frombuffer(b, np.uint8, (n - 1) * st + sz, off)
    return np.stack([raw[i * st:i * st + sz].view(t) for i in range(n)]).astype(np.float64)

LON0, LAT0 = -75.30, 4.36; KX = 111320 * math.cos(math.radians(4.43)); KY = 110574
CEL = 2.0                                   # surface grid, m
W, H = int(22000 / CEL), int(14000 / CEL)
DSM = np.full((H, W), -np.inf, np.float32)
a_, e2 = 6378137.0, 6.69437999014e-3; b_ = a_ * math.sqrt(1 - e2); ep2 = (a_ * a_ - b_ * b_) / (b_ * b_)
for f in sys.argv[1:]:
    b = open(f, "rb").read()
    if b[:4] != b"b3dm": continue
    _, _, _, ftj, ftb, btj, btb = struct.unpack("<4s6I", b[:28])
    rtc = json.loads(b[28:28 + ftj]).get("RTC_CENTER", [0, 0, 0]); g = b[28 + ftj + ftb + btj + btb:]
    jl = struct.unpack("<I", g[12:16])[0]; j = json.loads(g[20:20 + jl]); bl = struct.unpack("<I", g[20 + jl:24 + jl])[0]; bb = g[28 + jl:28 + jl + bl]
    V = []
    for node in j["nodes"]:
        if "mesh" not in node: continue
        M = np.array(node.get("matrix", np.eye(4).flatten().tolist())).reshape(4, 4).T
        for p in j["meshes"][node["mesh"]]["primitives"]:
            v = acc(j, bb, p["attributes"]["POSITION"]); v = (np.c_[v, np.ones(len(v))] @ M.T)[:, :3]
            v = np.c_[v[:, 0], -v[:, 2], v[:, 1]] + rtc; V.append(v)
            if "indices" in p:   # the mesh is sparse (~4 m between points): also sample inside each triangle
                t = acc(j, bb, p["indices"]).astype(np.int64).reshape(-1, 3); A, B, Cc = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
                for wa, wb in ((1/3, 1/3), (.5, .5), (.5, 0), (0, .5), (2/3, 1/6), (1/6, 2/3), (1/6, 1/6)):
                    V.append(A * wa + B * wb + Cc * (1 - wa - wb))
    if not V: continue
    x, y, z = np.vstack(V).T; p = np.hypot(x, y); th = np.arctan2(z * a_, p * b_)
    la = np.arctan2(z + ep2 * b_ * np.sin(th) ** 3, p - e2 * a_ * np.cos(th) ** 3); lo = np.arctan2(y, x)
    N = a_ / np.sqrt(1 - e2 * np.sin(la) ** 2); h = (p / np.cos(la) - N).astype(np.float32)
    E = (np.degrees(lo) - LON0) * KX; Nn = (np.degrees(la) - LAT0) * KY
    i = (E / CEL).astype(int); k = (Nn / CEL).astype(int); ok = (i >= 0) & (i < W) & (k >= 0) & (k < H)
    np.maximum.at(DSM, (k[ok], i[ok]), h[ok])
    print(f, len(h), file=sys.stderr, flush=True)
DSM[~np.isfinite(DSM)] = np.nan
F = sliding_window_view(np.pad(DSM, 1, constant_values=np.nan), (3, 3))   # fill the odd empty cell from its neighbours
hueco = np.isnan(DSM)
for r0 in range(0, H, 500):
    m = hueco[r0:r0 + 500]
    if m.any(): DSM[r0:r0 + 500][m] = np.nanmedian(F[r0:r0 + 500][m].reshape(-1, 9), axis=1)
del F, hueco

C = json.load(open("data/ibague-vivo/ciudad.json"))["comunas"]
tot = cam = 0
for c in C:
    n = c["n"]; P = f"data/ibague-vivo/comuna{n}.json"; d = json.load(open(P)); M = []; X_ = {}
    for bl, t, rings in d["p"]:
        polys = []
        for e in rings:
            xs = ys = 0; R = []
            for q in range(0, len(e), 2): xs += e[q]; ys += e[q + 1]; R.append(((xs / 1e6 - LON0) * KX / CEL, (ys / 1e6 - LAT0) * KY / CEL))
            polys.append(R)
        try:
            Pg = Polygon(polys[0], polys[1:]) if len(polys[0]) >= 3 else None
            if Pg is not None and not Pg.is_valid: Pg = Pg.buffer(0)
        except Exception: Pg = None
        if Pg is None or Pg.is_empty: M.append(-1); continue
        dentro = Pg.buffer(-0.6)    # 1.2 m inside the walls, off the eaves
        fuera = Pg.buffer(7.5).difference(Pg.buffer(1.0))   # 2-15 m around it: the street, the yard
        if dentro.is_empty: M.append(-1); continue
        x0, y0, x1, y1 = fuera.bounds; i0, k0 = max(int(x0), 0), max(int(y0), 0); i1, k1 = min(int(x1) + 1, W - 1), min(int(y1) + 1, H - 1)
        if i1 < i0 or k1 < k0: M.append(-1); continue
        gx, gy = np.meshgrid(np.arange(i0, i1 + 1) + .5, np.arange(k0, k1 + 1) + .5); gx, gy = gx.ravel(), gy.ravel()
        sub = DSM[k0:k1 + 1, i0:i1 + 1].ravel()
        vin = sub[shapely.contains_xy(dentro, gx, gy)]; vin = vin[np.isfinite(vin)]
        vout = sub[shapely.contains_xy(fuera, gx, gy)]; vout = vout[np.isfinite(vout)]
        if len(vin) < 2 or len(vout) < 4: M.append(-1); continue
        g0 = float(np.percentile(vout, 10)); hm = float(np.median(vin) - g0); M.append(max(0, round(hm * 10)))
        if Pg.area * CEL * CEL > 2500:
            # a big block (stadium, market, school): its catastro outline holds a pitch, yards, car parks. Keep only where the
            # model stands above the ground, as its own shapes with their own heights (the stadium stands round the pitch).
            sel = shapely.contains_xy(Pg, gx, gy) & np.isfinite(sub) & (sub - g0 > 2.5)
            if sel.sum() >= 10:
                U = shapely.unary_union([shapely.box(a - .5, b - .5, a + .5, b + .5) for a, b in zip(gx[sel], gy[sel])]).simplify(.6)
                partes = []
                for Q in (U.geoms if U.geom_type == "MultiPolygon" else [U]):
                    Q = Q.intersection(Pg)
                    for Q2 in (Q.geoms if Q.geom_type in ("MultiPolygon", "GeometryCollection") else [Q]):
                        if Q2.geom_type != "Polygon" or Q2.area * CEL * CEL < 40: continue
                        ins = shapely.contains_xy(Q2, gx, gy) & np.isfinite(sub)
                        if ins.sum() < 3: continue
                        hq = float(np.median(sub[ins]) - g0)
                        def enc(c):
                            out, px, py = [], 0, 0
                            for x, y in list(c)[:-1]:
                                X, Y = round((x * CEL / KX + LON0) * 1e6), round((y * CEL / KY + LAT0) * 1e6); out += [X - px, Y - py]; px, py = X, Y
                            return out
                        partes.append([max(0, round(hq * 10)), [enc(Q2.exterior.coords)] + [enc(r.coords) for r in Q2.interiors]])
                if partes: X_[str(len(M) - 1)] = partes
        tot += 1; cam += hm / 3 > t + 1.5
    d["m"] = M; d["x"] = X_
    json.dump(d, open(P, "w"), separators=(",", ":"))
    print(f"comuna {n}: {len(M)} bloques", file=sys.stderr, flush=True)
print(f"{tot} bloques medidos, {cam} más altos que su catastro", file=sys.stderr)
