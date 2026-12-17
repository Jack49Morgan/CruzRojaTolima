# walk Falcon 3D tiles near a point, down to tiles with geometricError <= GE, list content URIs
import json, math, urllib.request, sys
B = "https://3d-ibague-col.falconprecision.co/"
lat, lon, RAD, GE = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
a, e2 = 6378137.0, 6.69437999014e-3
def ecef(la, lo, h=1250):
    la, lo = math.radians(la), math.radians(lo); N = a / math.sqrt(1 - e2 * math.sin(la) ** 2)
    return ((N + h) * math.cos(la) * math.cos(lo), (N + h) * math.cos(la) * math.sin(lo), (N * (1 - e2) + h) * math.sin(la))
P = ecef(lat, lon)
def near(bv):
    if "sphere" in bv: s = bv["sphere"]; return math.dist(s[:3], P) <= s[3] + RAD
    b = bv.get("box")
    if not b: return True
    c = b[:3]; ext = sum(math.dist([0,0,0], b[i:i+3]) for i in (3, 6, 9))
    return math.dist(c, P) <= ext + RAD
cache = {}
def get(u):
    if u not in cache: cache[u] = json.load(urllib.request.urlopen(B + u, timeout=60))
    return cache[u]
out = []
def walk(t, base):
    if not near(t["boundingVolume"]): return
    c = t.get("content", {}).get("uri")
    if c and c.endswith(".json"):
        j = get(base + c); nb = (base + c).rsplit("/", 1)[0] + "/" if "/" in base + c else ""
        walk(j["root"], nb); return
    if c and (t["geometricError"] <= GE or not t.get("children")): out.append((base + c, t["geometricError"])); return
    for ch in t.get("children", []): walk(ch, base)
walk(get("cesium.json")["root"], "")
print(json.dumps(out))
