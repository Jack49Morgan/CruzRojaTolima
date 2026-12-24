# Ibagué Vivo: bakes the whole toy city into small binary tiles that the page sends straight to the graphics card (Jack 2026-12-22:
# "very slow loading, it needs to be perfect like Living DC"). Before, the page downloaded each comuna whole (2-3.7 MB of JSON)
# and built every wall, roof and tree in JavaScript (~1.5 s of frozen screen per comuna). Now this script does that work once.
#
#   python3 tools/ibague_vivo_bloques.py            (reads data/ibague-vivo/comunaN.json, arbolesN.bin, arboles-infoN.json)
#
# Output, in data/ibague-vivo/b/ :
#   15/X/Y.bin       buildings + trees of one web-mercator z15 tile (~1.2 km), "IVT3" below
#   15/X/Y-i.json    tree cards (species, state…) in the same order as the trees of the tile, read only when a tree is clicked
#   14/X/Y.bin       far view: simplified buildings of a z14 tile (no blocks under 45 m²) and its trees (cards only in z15)
#   indice.json      which tiles exist, with their size
#
# IVT3 (little endian; the whole file gzip-compressed, since GitHub Pages does not compress .bin). Only what the browser cannot
# work out itself is stored; ivciudad.js rebuilds walls, roofs and the facade coordinates from it in a few milliseconds.
#   header 72 bytes = "IVT3", u32 blocks, u32 corners, u32 roof indices, u32 trees, f64 lon0, f64 lat0, f32 h0,
#     u32 trees per shape ×7, 4 bytes 0
#   per block: u16 corners (counter-clockwise), i16 ground, i16 top (1/32 m above h0), u8 rgb wall, u8 rgb roof; pad to 4
#   per corner: i16 x, y (1/32 m from lon0/lat0, each the difference from the previous corner), i16 wall foot (1/32 m
#     from its block's ground); then u16 roof triangles (corner numbers within the block, n-2 triangles per block); pad to 4
#   per tree, 16 bytes, sorted by shape: i16 x, y, z (ground at the trunk), u8 shape, u8 flowering group, u8 height×5,
#     u8 trunk×10, u8 crown radius×10, u8 r,g,b,
#   u8 random 0-255 (frond turn), u8 0.
# Ground heights come from the SAME terrain tiles the map drapes (data/relieve z13, as relieve.js), sampled bilinearly, so
# nothing floats (Jack 2026-12-18). Building colours: the same toy paint the page used (juguete() in ibague-vivo.html).
import json, math, os, struct, sys, shutil, gzip
from io import BytesIO
import numpy as np
from PIL import Image
from shapely.geometry import Polygon

DAT = "data/ibague-vivo/"
OUT = DAT + "b/"
REL = "data/relieve/"
KY = 110574
Z, ZL, DEMZ = 15, 14, 13

def tx(lon, z): return (lon + 180) / 360 * 2 ** z
def ty(lat, z):
    r = math.radians(lat); return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z
def lon_of(x, z): return x / 2 ** z * 360 - 180
def lat_of(y, z): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))

# ---------- terrain: data/relieve z13 webp (R*256 + G + B/256 - 32768) ----------
DEM = {}
def dem_tile(x, y):
    k = (x, y)
    if k not in DEM:
        p = f"{REL}{DEMZ}/{x}/{y}.webp"
        if not os.path.exists(p): sys.exit(f"falta el relieve {p}")
        a = np.asarray(Image.open(p).convert("RGB"), dtype=np.float64)
        DEM[k] = a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768
    return DEM[k]
def alt(lon, lat):
    u, w = tx(lon, DEMZ) * 256, ty(lat, DEMZ) * 256
    i, j = math.floor(u), math.floor(w); fu, fw = u - i, w - j
    def e(a, b): return dem_tile(a >> 8, b >> 8)[b & 255, a & 255]
    return (e(i, j) * (1 - fu) + e(i + 1, j) * fu) * (1 - fw) + (e(i, j + 1) * (1 - fu) + e(i + 1, j + 1) * fu) * fw

# ---------- toy paint (port of juguete() in ibague-vivo.html, bit for bit) ----------
FACHADAS = [[.90,.88,.83], [.90,.88,.83], [.86,.81,.70], [.78,.72,.62], [.62,.40,.30], [.70,.48,.37], [.70,.69,.66], [.80,.69,.52], [.84,.83,.79], [.66,.67,.68]]
def jround(x): return math.floor(x + .5)
def touint32(v):   # JS ToUint32 of a double
    v = math.trunc(v); return int(v) % 4294967296
def juguete(hx, i):
    if not hx: hx = "c9b9a3"
    r, g, b = [int(hx[k:k + 2], 16) / 255 for k in (0, 2, 4)]
    mx, mn = max(r, g, b), min(r, g, b); l0 = (mx + mn) / 2; dd = mx - mn
    h = 0; s = dd / (1 - abs(2 * l0 - 1)) if dd else 0
    if dd: h = math.fmod((g - b) / dd + 6, 6) if mx == r else ((b - r) / dd + 2 if mx == g else (r - g) / dd + 4)
    def hsl(h, s, l):
        c = (1 - abs(2 * l - 1)) * s; x = c * (1 - abs(math.fmod(h, 2) - 1)); m0 = l - c / 2
        a = [c, x, 0] if h < 1 else [x, c, 0] if h < 2 else [0, c, x] if h < 3 else [0, x, c] if h < 4 else [x, 0, c] if h < 5 else [c, 0, x]
        return [jround((v + m0) * 255) for v in a]
    s = min(.55, s * .9); l = min(.66, max(.36, l0))
    f = FACHADAS[touint32(float(i) * 2654435761.0) % len(FACHADAS)]; rg = [r, g, b]
    cw = [jround((v * .82 + rg[k] * .18) * 255) for k, v in enumerate(f)]
    return hsl(h, s, l), cw

# ---------- roof triangulation (port of ear() in ivciudad.js) ----------
def ear(pts):
    n = len(pts); idx = list(range(n)); out = []
    def cross(a, b, c): return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    def inside(p, a, b, c): return cross(a, b, p) >= 0 and cross(b, c, p) >= 0 and cross(c, a, p) >= 0
    guard = 0
    while len(idx) > 3 and guard < 5000:
        guard += 1; cut = False
        for i in range(len(idx)):
            ia, ib, ic = idx[(i - 1) % len(idx)], idx[i], idx[(i + 1) % len(idx)]; a, b, c = pts[ia], pts[ib], pts[ic]
            if cross(a, b, c) <= 1e-9: continue
            if any(j not in (ia, ib, ic) and inside(pts[j], a, b, c) for j in idx): continue
            out += [ia, ib, ic]; idx.pop(i); cut = True; break
        if not cut: break
    if len(idx) == 3: out += idx
    else:
        for i in range(1, len(idx) - 1): out += [idx[0], idx[i], idx[i + 1]]
    return out

class Tesela:
    def __init__(s, z, x, y):
        s.z, s.x, s.y = z, x, y
        s.lon0, s.lat0 = lon_of(x + .5, z), lat_of(y + .5, z)
        s.KX = 111320 * math.cos(math.radians(s.lat0))
        s.h0 = round(alt(s.lon0, s.lat0))
        s.N, s.G, s.ZT, s.CW, s.CR = [], [], [], [], []
        s.X, s.Y, s.ZB, s.R = [], [], [], []
        s.T = []
    def loc(s, lon, lat): return (lon - s.lon0) * s.KX, (lat - s.lat0) * KY
    def edificio(s, ring, b, t, cr, cw, lod):
        P = Polygon([s.loc(lon, lat) for lon, lat in ring])
        if not P.is_valid: P = P.buffer(0)
        if P.geom_type == "MultiPolygon": P = max(P.geoms, key=lambda g: g.area)
        if P.is_empty or P.geom_type != "Polygon": return
        P = P.simplify(2.0 if lod else .2, preserve_topology=True)
        if P.is_empty or P.geom_type != "Polygon" or P.area < (45 if lod else .5): return
        q = lambda a: max(-32768, min(32767, jround(a * 32)))
        pts = [(q(x) / 32, q(y) / 32) for x, y in list(P.exterior.coords)[:-1]]   # quantised first, so the roof matches
        pts = [p for k, p in enumerate(pts) if p != pts[k - 1]]
        if len(pts) < 3 or len(pts) > 65535: return
        A = sum(p[0] * r[1] - r[0] * p[1] for p, r in zip(pts, pts[1:] + pts[:1]))
        if A < 0: pts.reverse()
        gs = [alt(s.lon0 + p[0] / s.KX, s.lat0 + p[1] / KY) for p in pts]; g = sum(gs) / len(gs); z1 = g + t * 3
        s.N.append(len(pts)); s.G.append(q(g - s.h0)); s.ZT.append(q(z1 - s.h0)); s.CW += cw; s.CR += cr
        for k, p in enumerate(pts):
            zb = g + b * 3 if b else min(gs[k], g) - 2.5
            s.X.append(q(p[0])); s.Y.append(q(p[1])); s.ZB.append(q(zb - g))
        s.R += ear(pts)
    def guardar(s):
        if not s.N and not s.T: return 0
        s.T.sort(key=lambda e: e[0])
        por = [0] * 7
        for e in s.T: por[e[0]] += 1
        dl = lambda a: [a[0]] + [((a[i] - a[i - 1] + 32768) % 65536) - 32768 for i in range(1, len(a))] if a else []
        pk = lambda f, a: struct.pack(f"<{len(a)}{f}", *a)
        al = lambda B: B + b"\0" * (-len(B) % 4)
        B = al(pk("H", s.N) + pk("h", s.G) + pk("h", s.ZT) + bytes(s.CW) + bytes(s.CR))
        B += al(pk("h", dl(s.X)) + pk("h", dl(s.Y)) + pk("h", s.ZB) + pk("H", s.R))
        B += b"".join(e[1] for e in s.T)
        head = b"IVT3" + struct.pack("<IIIIddf7Ixxxx", len(s.N), len(s.X), len(s.R), len(s.T), s.lon0, s.lat0, s.h0, *por)
        assert len(head) == 72, len(head)
        d = f"{OUT}{s.z}/{s.x}/"; os.makedirs(d, exist_ok=True)
        data = gzip.compress(head + B, 9, mtime=0)
        open(f"{d}{s.y}.bin", "wb").write(data)
        if s.T and s.z == Z: json.dump([e[2] for e in s.T], open(f"{d}{s.y}-i.json", "w"), ensure_ascii=False, separators=(",", ":"))
        return len(data)

TONOS = [[64, 96, 50], [84, 116, 58], [112, 138, 70], [56, 88, 66]]
def main():
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    C = json.load(open(DAT + "ciudad.json"))["comunas"]
    TS = {}
    def tes(z, lon, lat):
        k = (z, int(tx(lon, z)), int(ty(lat, z)))
        if k not in TS: TS[k] = Tesela(*k)
        return TS[k]
    ne = na = 0
    for c in C:
        n = c["n"]; d = json.load(open(f"{DAT}comuna{n}.json")); cols = d.get("c") or []
        for i, (b, t, rings) in enumerate(d["p"]):
            e = rings[0]; ring = []; x = y = 0
            for k in range(0, len(e), 2): x += e[k]; y += e[k + 1]; ring.append((x / 1e6, y / 1e6))
            if len(ring) < 3: continue
            cr, cw = juguete(cols[i] if i < len(cols) else None, jround(e[0] / 40) * 7919 + jround(e[1] / 40))
            clon = sum(p[0] for p in ring) / len(ring); clat = sum(p[1] for p in ring) / len(ring)
            tes(Z, clon, clat).edificio(ring, b, t, cr, cw, False)
            tes(ZL, clon, clat).edificio(ring, b, t, cr, cw, True)
            ne += 1
        # trees: arbolesN.bin (IVA2) in metres from the comuna origin; their cards in arboles-infoN.json, same order
        raw = open(f"{DAT}arboles{n}.bin", "rb").read(); cnt = struct.unpack_from("<I", raw, 28)[0]
        A = np.frombuffer(raw, np.float32, cnt * 7, 32).reshape(-1, 7)
        info = json.load(open(f"{DAT}arboles-info{n}.json"))
        o0, o1 = d["o"]; KXc = 111320 * math.cos(math.radians(o1))
        for j, (x, y, _, al, fus, r, cod) in enumerate(A.tolist()):
            lon, lat = o0 + x / KXc, o1 + y / KY; g = alt(lon, lat)
            cod = int(cod); forma = cod % 10; grupo = cod // 100
            hs = abs(math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1
            base = TONOS[(cod // 10) % 10] if (cod // 10) % 10 < 4 else TONOS[1]; sh = .9 + .2 * hs
            col = [min(255, int(cc * sh)) for cc in base]
            q = lambda a: max(-32768, min(32767, jround(a * 32)))
            u8 = lambda a: max(0, min(255, jround(a)))
            for zz in (Z, ZL):   # the far view carries the trees too (drawn as little pictures, Jack 2026-12-24)
                T = tes(zz, lon, lat); X, Y = T.loc(lon, lat)
                rec = struct.pack("<hhhBBBBBBBBBx", q(X), q(Y), q(g - T.h0), forma, grupo, u8(al * 5), u8(fus * 10), u8(r * 10), *col, u8(hs * 255))
                T.T.append((forma, rec, info[j] if j < len(info) and zz == Z else None))
            na += 1
        print(f"comuna {n}: {len(d['p'])} bloques, {cnt} árboles", flush=True)
    idx = {}; tot = 0
    for (z, x, y), T in sorted(TS.items()):
        sz = T.guardar()
        if sz: idx.setdefault(str(z), []).append([x, y, sz]); tot += sz
    json.dump({"z": idx, "edificios": ne, "arboles": na}, open(OUT + "indice.json", "w"), separators=(",", ":"))
    print(f"{ne} bloques, {na} árboles, {sum(len(v) for v in idx.values())} teselas, {tot / 1e6:.1f} MB", {z: len(v) for z, v in idx.items()})

if __name__ == "__main__": main()
