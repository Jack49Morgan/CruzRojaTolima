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
#     u32 trees per shape ×7, u32 units per metre (32 in z15 tiles, 16 in z14: positions below are in 1/32 or 1/16 m)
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
import shapely
from shapely.geometry import Polygon, LineString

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
# Facade paints of Ibagué, from photos of the centre (Wikimedia Commons, Jack's photos 2026-12-24): whitewashed colonial
# houses, ochre republican buildings with grey plinths (Conservatorio, Colegio San Simón), cream, bare red brick towers with
# white slab edges, salmon brick, raw concrete, and the pastels of the barrios. Weights by number of floors: the low houses
# are mostly white and pastel, the towers mostly brick and white. The shader recognises brick, ochre and white by colour and
# adds slab lines, plinths and shutters (ivciudad.js).
PINTURAS = {"blanco": [.95, .94, .91], "crema": [.92, .87, .74], "ocre": [.93, .80, .52], "ladrillo": [.64, .36, .25],
            "salmon": [.86, .60, .48], "concreto": [.71, .70, .67], "azul": [.68, .79, .86], "verde": [.75, .85, .71],
            "durazno": [.94, .77, .62], "rosa": [.92, .72, .73]}
PESOS = [  # (up to floors, {paint: weight})
    (2, {"blanco": 30, "crema": 12, "ocre": 10, "durazno": 8, "azul": 6, "verde": 5, "rosa": 5, "ladrillo": 10, "concreto": 8, "salmon": 6}),
    (4, {"blanco": 24, "crema": 14, "ocre": 7, "ladrillo": 19, "salmon": 10, "concreto": 12, "azul": 5, "durazno": 5, "verde": 4}),
    (99, {"blanco": 34, "crema": 16, "ladrillo": 25, "salmon": 10, "concreto": 10, "azul": 5})]
TABLAS = []
for lim, w in PESOS:
    L = []
    for k, v in w.items(): L += [PINTURAS[k]] * v
    TABLAS.append((lim, L))
def techo(hx, umbral):
    """Snap a sampled roof colour to the roofs seen in photos of Ibagué: clay tile, blue or green painted sheet, and
    concrete / fibre-cement in three greys (umbral = brightness limits for light and mid grey)."""
    if not hx: return [176, 172, 166]
    rr, rg_, rb_ = [int(hx[i:i + 2], 16) for i in (0, 2, 4)]
    if rr > rg_ + 12 and rr > rb_ + 20: return [184, 104, 74] if rr > umbral[0] + 15 else [160, 88, 64]   # clay tile
    if rb_ > rr + 12 and rb_ > rg_ + 4: return [116, 146, 178]                                             # blue sheet
    if rg_ > rr + 10 and rg_ > rb_ + 6: return [118, 150, 116]                                             # green sheet
    lum = (rr + rg_ + rb_) / 3
    return [210, 206, 198] if lum > umbral[0] else [176, 172, 166] if lum > umbral[1] else [142, 142, 140]

def jround(x): return math.floor(x + .5)
def touint32(v):   # JS ToUint32 of a double
    v = math.trunc(v); return int(v) % 4294967296
def juguete(hx, i, pisos=2):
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
    tabla = next(L for lim, L in TABLAS if pisos <= lim)
    f = tabla[touint32(float(i) * 2654435761.0) % len(tabla)]; rg = [r, g, b]
    cw = [jround((v * .93 + rg[k] * .07) * 255) for k, v in enumerate(f)]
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
        s.esc = 32 if z >= 15 else 16   # units per metre: int16 at 1/32 m reaches only ±1024 m, a z14 tile is 2.4 km wide
        s.N, s.G, s.ZT, s.CW, s.CR = [], [], [], [], []
        s.X, s.Y, s.ZB, s.R = [], [], [], []
        s.T = []
    def loc(s, lon, lat): return (lon - s.lon0) * s.KX, (lat - s.lat0) * KY
    def edificio(s, rings, b, t, cr, cw, lod):
        # rings[0] outside, the rest courtyards: the stadium stands round the pitch, cloisters, patios (Jack 2026-12-24: the
        # stadium was missing; before, only the outside ring was kept and the whole stadium became one low slab)
        R = [[s.loc(lon, lat) for lon, lat in r] for r in rings if len(r) >= 3]
        P = Polygon(R[0], R[1:])
        if not P.is_valid: P = P.buffer(0)
        if P.geom_type == "MultiPolygon": P = max(P.geoms, key=lambda g: g.area)
        if P.is_empty or P.geom_type != "Polygon": return
        P = P.simplify(2.0 if lod else .2, preserve_topology=True)
        if P.is_empty or P.geom_type != "Polygon" or P.area < (45 if lod else .2): return
        q = lambda a: max(-32768, min(32767, jround(a * s.esc)))
        def anillo(c, ccw):
            pts = [(q(x) / s.esc, q(y) / s.esc) for x, y in list(c)[:-1]]   # quantised first, so the roof matches
            pts = [p for k, p in enumerate(pts) if p != pts[k - 1]]
            if len(pts) < 3: return None
            A = sum(p[0] * r[1] - r[0] * p[1] for p, r in zip(pts, pts[1:] + pts[:1]))
            if (A < 0) == ccw: pts.reverse()
            return pts
        pts = anillo(P.exterior.coords, True)
        if not pts: return
        huecos = [h for h in (anillo(i.coords, False) for i in P.interiors if Polygon(i).area >= (45 if lod else 4)) if h]
        if huecos:
            # one ring for the walls: each courtyard joined to the outside by a slit of zero width (its two walls have no area)
            Pq = Polygon(pts, huecos)
            if not Pq.is_valid: huecos = []
        if huecos:
            # the slit must run inside the solid part (its walls are hidden under the roof): try the nearest corners first
            Pin = Pq.buffer(.05)
            quedan = []
            for h in sorted(huecos, key=lambda h: -max(p[0] for p in h)):
                hecho = False
                for j in sorted(range(len(h)), key=lambda k: -h[k][0])[:6]:
                    hv = h[j]
                    for k in sorted(range(len(pts)), key=lambda k: (pts[k][0] - hv[0]) ** 2 + (pts[k][1] - hv[1]) ** 2)[:12]:
                        if pts[k] == hv or not Pin.covers(LineString([pts[k], hv])): continue
                        pts = pts[:k + 1] + h[j:] + h[:j + 1] + pts[k:]; hecho = True; break
                    if hecho: break
                if hecho: quedan.append(h)
            if len(quedan) < len(huecos):   # a courtyard with no clean way in stays filled
                Pq = Polygon(anillo(P.exterior.coords, True), quedan)
            pos = {}
            for k, p in enumerate(pts): pos.setdefault(p, k)
            tri = []
            for T in shapely.constrained_delaunay_triangles(Pq).geoms:
                c = list(T.exterior.coords)[:3]
                if any(p not in pos for p in c): tri = None; break
                a_, b_, c_ = (pos[p] for p in c)
                if (c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[0][0]) < 0: b_, c_ = c_, b_
                tri += [a_, b_, c_]
            if tri is None or len(tri) != (len(pts) - 2) * 3:
                # the format stores n-2 roof triangles per block; pad with empty ones or fall back to the outside ring
                if tri is not None and len(tri) < (len(pts) - 2) * 3: tri += [0, 0, 0] * ((len(pts) - 2) - len(tri) // 3)
                else: pts = anillo(P.exterior.coords, True); tri = ear(pts)
        else: tri = ear(pts)
        if len(pts) > 65535: return
        gs = [alt(s.lon0 + p[0] / s.KX, s.lat0 + p[1] / KY) for p in pts]; g = sum(gs) / len(gs); z1 = g + t * 3
        s.N.append(len(pts)); s.G.append(q(g - s.h0)); s.ZT.append(q(z1 - s.h0)); s.CW += cw; s.CR += cr
        for k, p in enumerate(pts):
            zb = g + b * 3 if b else min(gs[k], g) - 2.5
            s.X.append(q(p[0])); s.Y.append(q(p[1])); s.ZB.append(q(zb - g))
        s.R += tri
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
        head = b"IVT3" + struct.pack("<IIIIddf7II", len(s.N), len(s.X), len(s.R), len(s.T), s.lon0, s.lat0, s.h0, *por, s.esc)
        assert len(head) == 72, len(head)
        d = f"{OUT}{s.z}/{s.x}/"; os.makedirs(d, exist_ok=True)
        data = gzip.compress(head + B, 9, mtime=0)
        open(f"{d}{s.y}.bin", "wb").write(data)
        if s.T and s.z == Z: json.dump([e[2] for e in s.T], open(f"{d}{s.y}-i.json", "w"), ensure_ascii=False, separators=(",", ":"))
        return len(data)

# landmarks the catastro draws as plain boxes, modelled from photos (Jack 2026-12-24): (comuna, block) -> pieces.
# Gobernación del Tolima, on the Plaza de Bolívar by the cathedral: a 20 x 43 m slab, open ground floor set back behind
# orange columns, 11 floors of window rows over terracotta bands in a white frame, a white box on the roof.
HITOS = {}
# "YO ♥ MI TOLIMA" letters on the plaza in front of the Gobernación (Jack 2026-12-24): one block per letter, 1.6 m tall,
# yellow with red tops, the heart red. Saturated colours tell the shader to paint no windows on them.
LETRERO = False
def letrero():
    import math as m_
    A, B = (-75.244308, 4.444352), (-75.24411, 4.444635)           # the plaza side of the Gobernación
    KXg = 111320 * m_.cos(m_.radians(4.4445)); ux, uy = (B[0] - A[0]) * KXg, (B[1] - A[1]) * KY
    L = m_.hypot(ux, uy); ux, uy = ux / L, uy / L; nx, ny = uy, -ux   # along the facade, and out towards the plaza
    c0 = (B[0] * KXg + ux * 3 + nx * 9, B[1] * KY + uy * 3 + ny * 9)
    out = []
    for k, ch in enumerate("YO*MI TOLIMA"):
        if ch == " ": continue
        w = 1.0 if ch != "I" else .45; s0 = k * 1.15 - 6.3
        cx, cy = c0[0] + ux * s0, c0[1] + uy * s0
        pts = [(cx + ux * a + nx * b, cy + uy * a + ny * b) for a, b in ((-w / 2, -.3), (w / 2, -.3), (w / 2, .3), (-w / 2, .3))]
        ring = [(x / KXg, y / KY) for x, y in pts]
        if ch == "*": out.append((ring, .5, [214, 30, 46], [214, 30, 46]))
        else: out.append((ring, .53, [212, 40, 40] if ch in "MI" else [248, 196, 26], [236, 92, 30]))
    return out
TONOS = [[64, 96, 50], [84, 116, 58], [112, 138, 70], [56, 88, 66]]
def main():
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    C = json.load(open(DAT + "ciudad.json"))["comunas"]
    TS = {}
    def tes(z, lon, lat):
        k = (z, int(tx(lon, z)), int(ty(lat, z)))
        if k not in TS: TS[k] = Tesela(*k)
        return TS[k]
    ne = na = 0; nplano, nalto, ngrande, nbajo = [0], [0], [0], [0]
    CENTRO = json.load(open(DAT + "centro.json")) if os.path.exists(DAT + "centro.json") else None
    def en_centro(lon, lat):
        return CENTRO and math.hypot((lon - CENTRO["centro"][0]) * 111000, (lat - CENTRO["centro"][1]) * KY) < CENTRO["radio"]
    if CENTRO:   # the Plaza de Bolívar and two blocks round it, rebuilt from the 3D model (tools/ibague_vivo_centro.py)
        for k, pa in enumerate(CENTRO["partes"]):
            hq, rq, roof, wall = pa[:4]; ex = pa[4] if len(pa) > 4 else {}
            R = []
            for e in rq:
                ring = []; x = y = 0
                for q_ in range(0, len(e), 2): x += e[q_]; y += e[q_ + 1]; ring.append((x / 1e6, y / 1e6))
                R.append(ring)
            if len(R[0]) < 3: continue
            cr, cw = juguete(roof, k, hq / 30)
            cr = techo(roof, (95, 60))   # the model's roof colours are dark and muddy (purples, maroons)
            # the model's wall colour is dark and greyed, but its hue still tells brick and ochre apart from white paint
            wr = [int(wall[i:i + 2], 16) for i in (0, 2, 4)]; R_, G_, B_ = wr
            if R_ > G_ + 14 and R_ > B_ + 28: cw = [round(v * 255) for v in PINTURAS["ladrillo" if R_ - G_ > 22 else "salmon"]]
            elif R_ > B_ + 22 and G_ > B_ + 16: cw = [round(v * 255) for v in PINTURAS["ocre"]]
            if ex.get("pint"): cw = wr                       # painted on purpose (the cathedral's white)
            b0 = 0; t = max(.6, hq / 10 / 3)
            if "t" in ex: b0, t, cw, cr = ex["b"] / 3, ex["t"] / 3, ex["cw"], ex["cr"]   # hand-made from photos
            c0 = R[0]; clon = sum(p[0] for p in c0) / len(c0); clat = sum(p[1] for p in c0) / len(c0)
            for zz in (Z, ZL): tes(zz, clon, clat).edificio(R, b0, t, cr, cw, zz == ZL)
            ne += 1
    for c in C:
        n = c["n"]; d = json.load(open(f"{DAT}comuna{n}.json")); cols = d.get("c") or []
        med = d.get("m") or []; partes = d.get("x") or {}
        def anillos(rings):
            R = []
            for e in rings:
                ring = []; x = y = 0
                for k in range(0, len(e), 2): x += e[k]; y += e[k + 1]; ring.append((x / 1e6, y / 1e6))
                R.append(ring)
            return R
        for i, (b, t, rings) in enumerate(d["p"]):
            R = anillos(rings); ring = R[0]
            if len(ring) < 3: continue
            if en_centro(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)): continue
            hito = HITOS.get((n, i))
            if hito:   # a landmark modelled by hand from photos
                for h in hito:
                    Pp = Polygon(ring).buffer(-h.get("dentro", 0) / 111000, join_style=2)
                    if Pp.is_empty: continue
                    if Pp.geom_type == "MultiPolygon": Pp = max(Pp.geoms, key=lambda g: g.area)
                    Rh = [list(Pp.exterior.coords)[:-1]]; c0 = Rh[0]
                    clon = sum(p[0] for p in c0) / len(c0); clat = sum(p[1] for p in c0) / len(c0)
                    for zz in (Z, ZL): tes(zz, clon, clat).edificio(Rh, h["b"], h["t"], h["cr"], h["cw"], zz == ZL)
                ne += 1; continue
            cr, cw = juguete(cols[i] if i < len(cols) else None, jround(rings[0][0] / 40) * 7919 + jround(rings[0][1] / 40), b + t)
            cr = techo(cols[i] if i < len(cols) else None, (120, 85))   # orthophoto roofs, snapped like the centre's
            # heights: the catastro floors, unless the Alcaldía 3D model shows the block clearly taller (tools/ibague_vivo_alturas.py)
            hm = med[i] / 10 if i < len(med) and med[i] >= 0 else None
            if not b and hm is not None:
                area = Polygon([((lo - ring[0][0]) * 111000, (la - ring[0][1]) * 110574) for lo, la in ring]).area
                if area > 2500:
                    # big block: draw what the model shows standing (stadium stands, halls), not a slab over pitch and yards
                    ps = partes.get(str(i))
                    if not ps: nplano[0] += 1; continue
                    crg = juguete("b8b2a6", i)[0]   # its sampled colour is often the pitch or the yard: plain concrete roofs
                    for hq, rq in ps:
                        Rq = anillos(rq)
                        if len(Rq[0]) < 3: continue
                        tq = max(1, round(hq / 10 / 3)); c0 = Rq[0]
                        clon = sum(p[0] for p in c0) / len(c0); clat = sum(p[1] for p in c0) / len(c0)
                        tes(Z, clon, clat).edificio(Rq, 0, tq, crg, cw, False); tes(ZL, clon, clat).edificio(Rq, 0, tq, crg, cw, True)
                    ngrande[0] += 1; ne += 1; continue
                if hm < .7: nplano[0] += 1; continue          # catastro error: the model shows nothing standing there (Jack 2026-12-24)
                if hm / 3 > t + 1.5: t = max(t + 1, round(hm / 3)); nalto[0] += 1
                elif t >= 4 and hm / 3 < t * .35: t = max(1, round(hm / 3)); nbajo[0] += 1   # a "tower" that is a low house
            elif b and hm is not None and hm < 1.2: nplano[0] += 1; continue   # an upper floor over nothing: the model shows the ground
            clon = sum(p[0] for p in ring) / len(ring); clat = sum(p[1] for p in ring) / len(ring)
            tes(Z, clon, clat).edificio(R, b, t, cr, cw, False)
            tes(ZL, clon, clat).edificio(R, b, t, cr, cw, True)
            ne += 1
        if n == 1 and LETRERO:
            for ring, t_, cw_, cr_ in letrero():
                clon = sum(p[0] for p in ring) / 4; clat = sum(p[1] for p in ring) / 4
                tes(Z, clon, clat).edificio([ring], 0, t_, cr_, cw_, False)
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
            h2 = abs(math.sin(x * 4.1414 + y * 9.731) * 23421.631) % 1 - .5   # a little hue of its own: yellower or bluer green
            col = [min(255, max(0, int(cc * sh + d * h2))) for cc, d in zip(base, (16, 6, -12))]
            qq = lambda a, e: max(-32768, min(32767, jround(a * e)))
            u8 = lambda a: max(0, min(255, jround(a)))
            for zz in (Z, ZL):   # the far view carries the trees too (drawn as little pictures, Jack 2026-12-24)
                T = tes(zz, lon, lat); X, Y = T.loc(lon, lat)
                rec = struct.pack("<hhhBBBBBBBBBx", qq(X, T.esc), qq(Y, T.esc), qq(g - T.h0, T.esc), forma, grupo, u8(al * 5), u8(fus * 10), u8(r * 10), *col, u8(hs * 255))
                T.T.append((forma, rec, info[j] if j < len(info) and zz == Z else None))
            na += 1
        print(f"comuna {n}: {len(d['p'])} bloques, {cnt} árboles", flush=True)
    idx = {}; tot = 0
    for (z, x, y), T in sorted(TS.items()):
        sz = T.guardar()
        if sz: idx.setdefault(str(z), []).append([x, y, sz]); tot += sz
    json.dump({"z": idx, "edificios": ne, "arboles": na}, open(OUT + "indice.json", "w"), separators=(",", ":"))
    print(f"modelo 3D: {nalto[0]} bloques más altos, {nbajo[0]} más bajos, {ngrande[0]} grandes redibujados, {nplano[0]} quitados")
    print(f"{ne} bloques, {na} árboles, {sum(len(v) for v in idx.values())} teselas, {tot / 1e6:.1f} MB", {z: len(v) for z, v in idx.items()})

if __name__ == "__main__": main()
