#!/usr/bin/env python3
"""Fotos de dron y avión de OpenAerialMap (openaerialmap.org) sobre el Tolima -> data/oam-tolima.json.

OpenAerialMap's list (api.openaerialmap.org/meta) can only be read from its own site in a browser (CORS), so a daily job
(.github/workflows/oam-tolima.yml) keeps the images that touch a municipio of Tolima. The tiles are read live by oam.js.
Left out: Vantor satellite scenes (they have their own layer, "Imágenes de emergencia") and anything coarser than 1 m.
The contact field (personal e-mail addresses) and the titles (some are names of private people) are never saved; the author is,
because the licence asks for it.

    python3 tools/oam_tolima.py index.html data/oam-tolima.json

The file is only rewritten when the list changed; if the service fails, the previous file stays.
"""
import json, re, sys, time, urllib.request

API = "https://api.openaerialmap.org/meta?bbox={}&limit=100&page={}"
UA = {"User-Agent": "Mozilla/5.0 (compatible; SAT-Tolima-oam/1.0)"}
MAX_GSD = 1.0        # m per pixel


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(3 * (k + 1))


def pip(x, y, ring):
    c, j = False, len(ring) - 1
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i][:2], ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def municipios(index_html):
    m = re.search(r"const TOLIMA_GEO = (\{.*?\});?\n", open(index_html, encoding="utf8").read())
    out = []
    for f in json.loads(m.group(1))["mun"]["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        out.append((f["properties"]["n"], [p[0] for p in polys]))
    return out


def donde(b, muns, n=15):
    """Municipios under the image's box, the one with most of it first (n x n sample points), and the share of it in Tolima."""
    pts = [(b[0] + (b[2] - b[0]) * (i + .5) / n, b[1] + (b[3] - b[1]) * (j + .5) / n) for i in range(n) for j in range(n)]
    c = {name: sum(any(pip(x, y, r) for r in rings) for x, y in pts) for name, rings in muns}
    return [k for k, v in sorted(c.items(), key=lambda kv: -kv[1]) if v], sum(c.values()) / len(pts)


def main(index_html, out):
    muns = municipios(index_html)
    pts = [p for _, rings in muns for r in rings for p in r]
    bb = [min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)]
    res, page = [], 1
    while True:
        d = get(API.format(",".join(f"{v:.4f}" for v in bb), page))
        res += d["results"]
        if not d["results"] or len(res) >= d["meta"]["found"]:
            break
        page += 1
    items = []
    for x in res:
        p, b, gsd = x.get("properties") or {}, x.get("bbox"), x.get("gsd") or 0
        if gsd < 1e-4:       # some old entries give the pixel size in degrees
            gsd *= 111320
        prov = " ".join((x.get("provider") or "").split())
        # only the service's own tile addresses, which the page loads directly
        t = re.fullmatch(r"https?://tiles\.openaerialmap\.org/([\w/-]+)/\{z\}/\{x\}/\{y\}(?:\.png)?", p.get("tms") or "")
        if not b or not t or not 0 < gsd <= MAX_GSD or prov.lower().startswith("vantor"):
            continue
        mun, dentro = donde(b, muns)
        if not mun:
            continue
        items.append({"id": x["_id"], "mun": mun[:3], "borde": dentro < .5, "fecha": x["acquisition_end"][:10],
                      "gsd": round(gsd, 3), "bbox": [round(v, 6) for v in b], "autor": prov, "tipo": x.get("platform") or "",
                      "lic": p.get("license") or d["meta"]["license"], "k": t.group(1)})
    # the same picture uploaded twice (same place, date and size): keep one
    seen, uniq = set(), []
    for i in sorted(items, key=lambda i: (i["fecha"], i["id"]), reverse=True):
        key = (i["fecha"], i["gsd"], tuple(round(v, 4) for v in i["bbox"]))
        if key not in seen:
            seen.add(key); uniq.append(i)
    try:
        old = json.load(open(out, encoding="utf8"))
    except Exception:
        old = {}
    if not uniq and old.get("items"):
        sys.exit("OpenAerialMap answered with no images for Tolima: the previous list stays")
    if old.get("items") == uniq:
        print("sin cambios,", len(uniq), "imágenes"); return
    json.dump({"actualizado": time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime()), "items": uniq}, open(out, "w", encoding="utf8"), ensure_ascii=False, indent=1)
    print(len(uniq), "imágenes")


main(*sys.argv[1:3])
