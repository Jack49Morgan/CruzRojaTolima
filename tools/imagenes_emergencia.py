#!/usr/bin/env python3
"""Imágenes satelitales de emergencia: open disaster imagery that covers Tolima or its surroundings.

Walks the public STAC catalogs of
  - Vantor Open Data (formerly Maxar Open Data): https://vantor-opendata.s3.amazonaws.com/events/catalog.json
    and the older Maxar catalog it replaced:     https://maxar-opendata.s3.amazonaws.com/events/catalog.json
  - Planet Disaster Data on Source Cooperative: https://data.source.coop/planet/disasterdata/catalog.json
and keeps every image whose footprint touches Tolima or a band of about 30 km around it.
All three are plain HTTPS with no key; the images are cloud-optimized GeoTIFFs (COG) that the
dashboard reads straight from the browser.

    python3 tools/imagenes_emergencia.py index.html data/imagenes-emergencia.json

A source that fails keeps the collections it had in the previous file, so a bad run never empties the layer.
"""
import json, re, sys, time, urllib.request
from urllib.parse import urljoin
from concurrent.futures import ThreadPoolExecutor

SOURCES = [
    ("Vantor", "https://vantor-opendata.s3.amazonaws.com/events/catalog.json"),
    ("Vantor", "https://maxar-opendata.s3.amazonaws.com/events/catalog.json"),
    ("Planet", "https://data.source.coop/planet/disasterdata/catalog.json"),
]
NEAR = 0.3           # degrees around Tolima (~33 km) that still count as "cerca"
UA = {"User-Agent": "Mozilla/5.0 (compatible; SAT-Tolima-imagenes/1.0)"}


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(2 * (k + 1))


# ---------- Tolima outline (the same one the dashboard draws) ----------
def tolima_rings(index_html):
    src = open(index_html, encoding="utf8").read()
    m = re.search(r"const TOLIMA_GEO = (\{.*?\});?\n", src)
    geo = json.loads(m.group(1))["dep"]
    feats = geo["features"] if geo.get("type") == "FeatureCollection" else [geo]
    rings = []
    for f in feats:
        g = f.get("geometry", f)
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        rings += [p[0] for p in polys]
    return rings


def pip(x, y, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][:2]; xj, yj = ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def seg_x(a, b, c, d):
    def o(p, q, r): return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return (o(a, b, c) > 0) != (o(a, b, d) > 0) and (o(c, d, a) > 0) != (o(c, d, b) > 0)


def rings_touch(r1, r2):
    if any(pip(p[0], p[1], r2) for p in r1) or any(pip(p[0], p[1], r1) for p in r2):
        return True
    for i in range(len(r1) - 1):
        for j in range(len(r2) - 1):
            if seg_x(r1[i], r1[i + 1], r2[j], r2[j + 1]):
                return True
    return False


def bbox_of(ring):
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    return [min(xs), min(ys), max(xs), max(ys)]


def bb_hit(a, b):
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def near_dist(ring, tol):
    """Rough distance in degrees between a footprint and Tolima (edges sampled every ~2 km)."""
    pts = []
    for i in range(len(ring) - 1):
        (x0, y0), (x1, y1) = ring[i][:2], ring[i + 1][:2]
        n = max(1, int(max(abs(x1 - x0), abs(y1 - y0)) / 0.02))
        pts += [(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n) for k in range(n)]
    best = 9e9
    for t in tol:
        for q in t[::2]:
            for x, y in pts:
                d = (x - q[0]) ** 2 + (y - q[1]) ** 2
                if d < best:
                    best = d
    return best ** 0.5


def thin(ring, n=40):
    """Footprint with at most n points (enough to draw it)."""
    if len(ring) <= n:
        return [[round(p[0], 5), round(p[1], 5)] for p in ring]
    step = len(ring) / (n - 1)
    out = [ring[int(i * step)] for i in range(n - 1)] + [ring[-1]]
    return [[round(p[0], 5), round(p[1], 5)] for p in out]


def item_ring(g):
    if not g:
        return None
    if g["type"] == "Polygon":
        return g["coordinates"][0]
    if g["type"] == "MultiPolygon":   # the biggest part is enough for a footprint
        return max((p[0] for p in g["coordinates"]), key=len)
    return None


# ---------- STAC walk ----------
class Walk:
    def __init__(self, name, root, tol, tol_bb, near_bb):
        self.name, self.root = name, root
        self.tol, self.tol_bb, self.near_bb = tol, tol_bb, near_bb
        self.cols = {}

    def extent_ok(self, node):
        try:
            bbs = node["extent"]["spatial"]["bbox"]
            bbs = bbs if isinstance(bbs[0], list) else [bbs]   # STAC 0.x wrote one flat bbox
            return any(bb_hit(b, self.near_bb) for b in bbs)
        except (KeyError, IndexError, TypeError):
            return True   # a catalog without an extent: look inside

    def node(self, url, ctx):
        n = get(url)
        if n.get("type") == "Collection" and not self.extent_ok(n):
            return
        ctx = dict(ctx)
        path = url.lower()
        if n.get("type") == "Catalog" and url != self.root and "event" not in ctx:
            # Planet: one catalog per event, its id ends in the event date (colombia-earthquake-2026-08-10)
            m = re.search(r"(\d{4}-\d\d-\d\d)$", n.get("id") or "")
            ctx["event"] = {"id": n.get("id"), "titulo": re.sub(r"^Planet Crisis Response\s*[—–-]\s*", "", n.get("title") or n.get("id") or ""),
                            "desc": (n.get("description") or "")[:600], "fecha": m.group(1) + "T00:00:00Z" if m else None}
        if "pre-event" in path:
            ctx["fase"] = "pre"
        elif "post-event" in path:
            ctx["fase"] = "post"
        if n.get("type") == "Collection":
            if "event" not in ctx:   # Vantor and Maxar: one collection per event
                ctx["event"] = {"id": n.get("id"), "titulo": n.get("title") or n.get("id"), "desc": (n.get("description") or "")[:600],
                                "fecha": n.get("odp:event_date")}
            ctx["col"] = {"id": n.get("id"), "titulo": n.get("title") or n.get("id"), "url": url, "licencia": n.get("license")}
        kids = [urljoin(url, l["href"]) for l in n.get("links", []) if l.get("rel") == "child"]
        items = [urljoin(url, l["href"]) for l in n.get("links", []) if l.get("rel") == "item"]
        for k in kids:
            try:
                self.node(k, ctx)
            except Exception as e:
                print(f"  ! {k}: {e}", file=sys.stderr)
                self.failed = True
        if items:
            with ThreadPoolExecutor(8) as ex:
                for it, u in zip(ex.map(self.safe_get, items), items):
                    if it:
                        self.item(it, u, ctx)

    def safe_get(self, u):
        try:
            return get(u)
        except Exception as e:
            print(f"  ! {u}: {e}", file=sys.stderr)
            self.failed = True
            return None

    def item(self, it, url, ctx):
        ring = item_ring(it.get("geometry"))
        if not ring:
            return
        bb = it.get("bbox") or bbox_of(ring)
        if not bb_hit(bb, self.near_bb):
            return
        en = bb_hit(bb, self.tol_bb) and any(rings_touch(ring, t) for t in self.tol)
        if not en and near_dist(ring, self.tol) > NEAR:
            return
        a = it.get("assets", {})
        vis = a.get("visual")
        if not vis:
            return
        p = it.get("properties", {})
        th = a.get("thumbnail")
        epsg = vis.get("proj:code") or (f"EPSG:{vis['proj:epsg']}" if vis.get("proj:epsg") else None) \
            or p.get("proj:code") or (f"EPSG:{p['proj:epsg']}" if p.get("proj:epsg") else None)
        fase = p.get("phase") or ctx.get("fase")
        cons = (p.get("constellation") or "").lower()
        sensor = p.get("vehicle_name") or {"planetscope": "PlanetScope", "skysat": "SkySat", "pelican": "Pelican"}.get(cons, cons.capitalize()) or None
        if p.get("pl:item_type") == "PSScene":
            sensor = "PlanetScope"
        gsd = p.get("pan_gsd") or p.get("gsd") or p.get("pl:pixel_resolution")
        c = ctx["col"]
        key = (self.name, c["url"])
        col = self.cols.setdefault(key, {
            "fuente": self.name, "id": c["id"], "titulo": c["titulo"], "url": c["url"], "licencia": c["licencia"] or "CC-BY-NC-4.0",
            "evento": ctx["event"]["id"], "eventoTitulo": ctx["event"]["titulo"], "eventoDesc": ctx["event"]["desc"],
            "eventoFecha": ctx["event"].get("fecha"), "fase": fase, "mosaico": "basemap" in (c["id"] or "").lower(),
            "items": []})
        col["items"].append({
            "id": it.get("id"), "fecha": p.get("datetime") or p.get("start_datetime"), "fase": fase, "sensor": sensor,
            "gsd": round(gsd, 2) if isinstance(gsd, (int, float)) else None,
            "nubes": p.get("eo:cloud_cover"), "bbox": [round(v, 5) for v in bb], "geom": thin(ring), "enTolima": en,
            "cog": urljoin(url, vis["href"]), "thumb": urljoin(url, th["href"]) if th else None, "epsg": epsg})

    def run(self):
        self.failed = False
        self.node(self.root, {})
        return list(self.cols.values())


def main(index_html, out):
    tol = tolima_rings(index_html)
    tb = [min(bbox_of(r)[0] for r in tol), min(bbox_of(r)[1] for r in tol), max(bbox_of(r)[2] for r in tol), max(bbox_of(r)[3] for r in tol)]
    near = [tb[0] - NEAR, tb[1] - NEAR, tb[2] + NEAR, tb[3] + NEAR]
    try:
        old = json.load(open(out, encoding="utf8"))
    except Exception:
        old = {"colecciones": []}
    cols, estado = [], {}
    for name, root in SOURCES:
        w = Walk(name, root, tol, tb, near)
        try:
            got = w.run()
            if w.failed and not got:
                raise RuntimeError("partes del catálogo no respondieron")
            cols += got
            estado[root] = "ok" if not w.failed else "parcial"
            print(f"{name} {root}: {len(got)} colecciones, {sum(len(c['items']) for c in got)} imágenes")
        except Exception as e:
            keep = [c for c in old.get("colecciones", []) if c["url"].startswith(root.rsplit('/', 1)[0])]
            cols += keep
            estado[root] = f"error: {e}"
            print(f"::warning::{root}: {e} (se conservan {len(keep)} colecciones anteriores)")
    for c in cols:
        c["items"].sort(key=lambda i: i["fecha"] or "")
        c["enTolima"] = any(i["enTolima"] for i in c["items"])
        c["fecha"] = c["items"][0]["fecha"] if c["items"] else None
    cols.sort(key=lambda c: (c.get("eventoFecha") or c["fecha"] or ""), reverse=True)
    data = {"actualizado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "cerca_grados": NEAR, "fuentes": estado, "colecciones": cols}
    prev = {k: v for k, v in old.items() if k not in ("actualizado", "fuentes")}
    now = {k: v for k, v in data.items() if k not in ("actualizado", "fuentes")}
    if prev == now:
        print("sin cambios")
        return
    with open(out, "w", encoding="utf8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"escrito {out}: {len(cols)} colecciones")


if __name__ == "__main__":
    main(*sys.argv[1:3])
