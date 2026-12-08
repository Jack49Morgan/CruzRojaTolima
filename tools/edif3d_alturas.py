# Builds data/edif3d/alturas.json: the buildings in Tolima whose height is known, for the 🏙️ 3D view of the
# main map (edif3d.js). They are the OpenStreetMap buildings tagged with height or building:levels, read from
# Overture Maps (ODbL), which republishes them with the columns height (m) and num_floors.
# Everything else in the 3D view comes from the Análisis building tiles (data/analisis/edif, no heights).
#   python3 tools/edif3d_alturas.py [overture release, e.g. 2026-11-18.0]
# Needs: pyarrow fsspec aiohttp requests shapely. Reads only the parquet row groups that touch Tolima (HTTP ranges).
# Output: {"fuente":…, "teselas":[Análisis tile keys "i_j"], "b":[[height_m×10, kind, lon0, lat0, dx, dy, dx, dy…], …]}
#   kind 1 = height tag, 0 = from floors (3 m each); coordinates in 1e-6°, first point absolute, then deltas.
import sys, os, re, json, concurrent.futures as cf
import requests, fsspec, pyarrow.parquet as pq, pyarrow.compute as pc
from shapely import wkb
from shapely.geometry import shape
from shapely.prepared import prep

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
S3 = "https://overturemaps-us-west-2.s3.amazonaws.com/"
rel = sys.argv[1] if len(sys.argv) > 1 else None
if not rel:
    t = requests.get(S3 + "?list-type=2&prefix=release/&delimiter=/").text
    rel = sorted(re.findall(r"<Prefix>release/([^<]+)/</Prefix>", t))[-1]
pre = f"release/{rel}/theme=buildings/type=building/"
keys, tok = [], None
while True:
    t = requests.get(S3 + "?list-type=2&prefix=" + pre + ("&continuation-token=" + requests.utils.quote(tok) if tok else "")).text
    keys += re.findall(r"<Key>([^<]*)</Key>", t)
    m = re.search(r"<NextContinuationToken>([^<]*)<", t)
    if not m: break
    tok = m.group(1)

lim = json.load(open(os.path.join(ROOT, "data/analisis/limites.json"), encoding="utf8"))
dep_shape = shape(lim["dep"])
W, S, E, N = dep_shape.bounds
dep = prep(dep_shape.buffer(0.002))
fs = fsspec.filesystem("https")

def groups(k):
    f = pq.ParquetFile(fs.open(S3 + k, block_size=1 << 20)); md = f.metadata
    ix = {md.row_group(0).column(i).path_in_schema: i for i in range(md.num_columns)}
    out = []
    for r in range(md.num_row_groups):
        st = lambda n: md.row_group(r).column(ix[n]).statistics
        if st("bbox.xmin").min > E or st("bbox.xmax").max < W or st("bbox.ymin").min > N or st("bbox.ymax").max < S: continue
        out.append(r)
    return k, out

def read(a):
    k, r = a; f = pq.ParquetFile(fs.open(S3 + k, block_size=1 << 20))
    t = f.read_row_group(r, columns=["bbox", "height", "num_floors"])
    bb = t.column("bbox").combine_chunks(); x = pc.struct_field(bb, "xmin"); y = pc.struct_field(bb, "ymin")
    m = pc.and_(pc.and_(pc.greater(x, W), pc.less(x, E)), pc.and_(pc.greater(y, S), pc.less(y, N)))
    m = pc.and_(m, pc.or_(pc.is_valid(t.column("height")), pc.is_valid(t.column("num_floors"))))
    if not (pc.sum(pc.cast(m, "int64")).as_py() or 0): return []
    g = f.read_row_group(r, columns=["geometry", "height", "num_floors"]).filter(m)
    return list(zip(g.column("geometry").to_pylist(), g.column("height").to_pylist(), g.column("num_floors").to_pylist()))

with cf.ThreadPoolExecutor(32) as ex: jobs = [(k, r) for k, rs in ex.map(groups, keys) for r in rs]
rows = []
with cf.ThreadPoolExecutor(16) as ex:
    for res in ex.map(read, jobs): rows += res

out = []
for g, h, fl in rows:
    p = wkb.loads(g)
    if p.geom_type == "MultiPolygon": p = max(p.geoms, key=lambda q: q.area)
    if p.geom_type != "Polygon" or not dep.contains(p.representative_point()): continue
    hm = h if h else (fl or 0) * 3.0
    if not hm or hm < 2 or hm > 200: continue
    pts = [(round(x * 1e6), round(y * 1e6)) for x, y in p.exterior.coords[:-1]]
    rec = [round(hm * 10), 1 if h else 0, pts[0][0], pts[0][1]]
    for (a, b), (c, d) in zip(pts, pts[1:]): rec += [c - a, d - b]
    out.append(rec)
os.makedirs(os.path.join(ROOT, "data/edif3d"), exist_ok=True)
tes = json.load(open(os.path.join(ROOT, "data/analisis/resumen.json"), encoding="utf8"))["teselas"]   # Análisis tiles that exist
json.dump({"fuente": f"OpenStreetMap (ODbL) vía Overture Maps {rel}: edificaciones con altura o número de pisos", "teselas": tes, "b": out},
          open(os.path.join(ROOT, "data/edif3d/alturas.json"), "w"), separators=(",", ":"))
print(rel, len(out), "edificaciones con altura")
