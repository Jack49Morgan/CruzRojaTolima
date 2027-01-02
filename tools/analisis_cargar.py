# Loads data/analisis/ (built by tools/analisis_datos.py) into the PostGIS tables of supabase/analisis.sql.
# Run by .github/workflows/analisis-cargar.yml with SUPABASE_SERVICE_ROLE_KEY. Without that variable it writes
# CSV files (an_edificios.csv, an_lugares.csv, an_unidades.csv) to the folder given as argument, for psql \copy.
import os, sys, re, json, csv, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
DATA = os.path.join(ROOT, "data", "analisis")
SB = os.environ.get("SUPABASE_URL", "https://hxwntvubhxahzsfhxgav.supabase.co")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

src = open(os.path.join(ROOT, "index.html"), encoding="utf8").read().split("\n")
def const(name):
    for l in src:
        if l.startswith("const " + name + " = "): return json.loads(l[len("const " + name + " = "):].rstrip().rstrip(";"))
def leer_veredas():   # the outlines live in veredas.js; two municipios keep the DANE name in the index
    v = json.loads(re.search(r"^const INC_VEREDAS = (.*?);?[ \t]*$", open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "veredas.js"), encoding="utf8").read(), re.M)[1])
    v["m"] = [{"Mariquita": "San Sebastián de Mariquita", "Armero (Guayabal)": "Armero"}.get(m, m) for m in v["m"]]; return v
GEO, MUNPOP, VER, VPOP = const("TOLIMA_GEO"), const("MUNPOP"), leer_veredas(), const("VPOP")
res = json.load(open(os.path.join(DATA, "resumen.json"), encoding="utf8"))
MUNS = res["mun"]

def dec(s):
    out, i, x, y = [], 0, 0, 0
    def nx():
        nonlocal i
        r = sh = 0
        while True:
            b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
            if b < 32: break
        return ~(r >> 1) if r & 1 else r >> 1
    while i < len(s):
        y += nx(); x += nx(); out.append((x / 1e4, y / 1e4))
    return out
def ring_wkt(pts):
    if pts[0] != pts[-1]: pts = pts + [pts[0]]
    return "(" + ",".join(f"{x:.5f} {y:.5f}" for x, y in pts) + ")"

edif = []
k = 0
for t in res["teselas"]:
    i, j = map(int, t.split("_"))
    for b in json.load(open(os.path.join(DATA, "edif", t + ".json")))["b"]:
        lat, lon = (i * 50000 + b[0]) / 1e6, (j * 50000 + b[1]) / 1e6
        edif.append([k, f"SRID=4326;POINT({lon:.6f} {lat:.6f})", b[2], b[3] / 10, MUNS[b[4]], VER["f"][b[5]][1] if b[5] >= 0 else None])
        k += 1
lug = [[p[5], f"SRID=4326;POINT({p[1]} {p[0]})", p[2], p[3] or None, p[4] or None] for p in json.load(open(os.path.join(DATA, "osm.json"), encoding="utf8"))["p"]]
uni = []
for n, f in enumerate(GEO["mun"]["features"]):
    g = f["geometry"]; polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    w = "MULTIPOLYGON(" + ",".join("(" + ",".join(ring_wkt([tuple(c) for c in r]) for r in p) + ")" for p in polys) + ")"
    nm = f["properties"]["n"]
    uni.append([f"m:{n}", "municipio", nm, nm, MUNPOP[nm][2], "SRID=4326;" + w])
for n, (mi, nm, polys) in enumerate(VER["f"]):
    w = "MULTIPOLYGON(" + ",".join("(" + ",".join(ring_wkt(dec(r)) for r in p) + ")" for p in polys) + ")"
    uni.append([f"v:{n}", "vereda", nm, VER["m"][mi], VPOP[n], "SRID=4326;" + w])
# a few outlines cross themselves after simplification; PostGIS needs valid shapes for ST_Area and friends
import shapely
for u in uni:
    g = shapely.from_wkt(u[5].split(";", 1)[1])
    if not g.is_valid:
        g = shapely.make_valid(g)
        g = shapely.MultiPolygon([p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon"] +
                                 [q for p in getattr(g, "geoms", []) if p.geom_type == "MultiPolygon" for q in p.geoms])
        u[5] = "SRID=4326;" + shapely.to_wkt(g, rounding_precision=5)
COLS = {"an_edificios": ["id", "geom", "area_m2", "pob", "mun", "vereda"], "an_lugares": ["id", "geom", "cat", "nombre", "tipo"],
        "an_unidades": ["id", "tipo", "nombre", "municipio", "pob", "geom"]}
TABLES = {"an_edificios": edif, "an_lugares": lug, "an_unidades": uni}
print({t: len(r) for t, r in TABLES.items()})

if not KEY:
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    for t, rows in TABLES.items():
        with open(os.path.join(out, t + ".csv"), "w", newline="") as f:
            csv.writer(f).writerows([["" if v is None else v for v in r] for r in rows])
    raise SystemExit(0)

def req(method, path, body=None, extra=None):
    h = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json"}
    h.update(extra or {})
    for attempt in range(5):
        try:
            r = urllib.request.Request(SB + "/rest/v1/" + path, data=body, method=method, headers=h)
            with urllib.request.urlopen(r, timeout=120) as resp: return resp.status
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:400]
            if e.code < 500: raise SystemExit(f"{method} {path}: {e.code} {msg}\n¿Ya corrió supabase/analisis.sql en el SQL Editor?")
            print("retry", e.code, msg)
        except Exception as e: print("retry", e)
        time.sleep(3 * (attempt + 1))
    raise SystemExit("Supabase no responde")

for t, rows in TABLES.items():
    req("DELETE", f"{t}?id=not.is.null")
    cols, step = COLS[t], (5000 if t != "an_unidades" else 100)
    for s in range(0, len(rows), step):
        body = json.dumps([dict(zip(cols, r)) for r in rows[s:s + step]], ensure_ascii=False).encode()
        req("POST", t, body, {"Prefer": "return=minimal,resolution=merge-duplicates"})
        print(t, min(s + step, len(rows)), "/", len(rows), flush=True)
print("listo")
