#!/usr/bin/env python3
"""Near real-time river levels from IDEAM's FEWS Colombia viewer (https://fews.ideam.gov.co/visorfews/nacional).

datos.gov.co publishes the same stations several hours late; FEWS updates every few minutes, but its files can't be read
from another website (no CORS). This script runs in GitHub Actions every ~10 minutes, reads:
  - data/ReporteTablaEstaciones.json: every level station with its latest level (sensor and observer) and IDEAM thresholds
  - data/series/jsonH/<id>.json:     the level series of one station
keeps the Tolima stations plus the nearby ones the dashboard shows (VEC in index.html), and writes one small JSON file.
The workflow publishes it on the branch datos-fews (one commit, replaced each time) so main's history stays clean."""
import json, sys, re, pathlib, urllib.request, datetime as dt, concurrent.futures as cf

BASE = "https://fews.ideam.gov.co/visorfews/data/"
UA = {"User-Agent": "Mozilla/5.0 (sat-tolima-dashboard; Cruz Roja Tolima)"}
ROOT = pathlib.Path(__file__).resolve().parent.parent
DAYS = 7          # keep this many days of each series
COL = dt.timezone(dt.timedelta(hours=-5))


def get(url, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read(), r.headers.get("Last-Modified")


def sid(x):
    return str(x).lstrip("0")


def vec_ids():
    """Neighbour station ids from the VEC table in index.html (so the page and this script list the same stations)."""
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    m = re.search(r"const VEC = \{(.*?)\n\};", html, re.S)
    return {sid(k) for k in re.findall(r'"(\d{8,12})"\s*:', m.group(1))} if m else set()


def num(v):
    try:
        return None if v is None else round(float(v), 3)
    except (TypeError, ValueError):
        return None


def series(fid, since):
    """Level series of one station: {key: {label, d:[[ 'YYYY-MM-DD HH:MM', value ], ...]}} for keys that start with H."""
    try:
        raw, _ = get(BASE + f"series/jsonH/{fid}.json")
        js = json.loads(raw)
    except Exception as e:  # missing series or HTML fallback page
        return {}, str(e)[:120]
    out = {}
    for k, v in js.items():
        if not k.startswith("H") or not isinstance(v, dict):
            continue
        pts = []
        for p in v.get("data", []):
            t, y = p.get("Fecha"), num(p.get(k))
            if not t or y is None:
                continue
            t = t.replace("/", "-")[:16]
            if t >= since:
                pts.append([t, y])
        if pts:
            out[k] = {"label": v.get("label") or k, "d": pts}
    return out, None


def main(dest):
    raw, lastmod = get(BASE + "ReporteTablaEstaciones.json")
    feats = json.loads(raw)["features"]
    want = vec_ids()
    now = dt.datetime.now(COL)
    since = (now - dt.timedelta(days=DAYS)).strftime("%Y-%m-%d %H:%M")
    keep = [f["properties"] for f in feats
            if (f["properties"].get("depart") or "").upper() == "TOLIMA" or sid(f["properties"].get("id")) in want]
    est, errs = {}, []
    with cf.ThreadPoolExecutor(6) as ex:
        res = dict(zip([p["id"] for p in keep], ex.map(lambda p: series(p["id"], since), keep)))
    for p in keep:
        s, err = res[p["id"]]
        if err:
            errs.append(f'{p["id"]}: {err}')
        last = max((pts["d"][-1] for pts in s.values()), key=lambda x: x[0], default=None)
        est[sid(p["id"])] = {
            "n": re.sub(r"\s*\[\d+\]\s*$", "", p.get("nombre") or "").strip(),
            "rio": p.get("corriente"), "mun": p.get("municipio"), "dep": p.get("depart"),
            "lat": num(p.get("lat")), "lon": num(p.get("lng")),
            "sen": num(p.get("ultimonivelsen")), "obs": num(p.get("ultimonivelobs")),
            "a": num(p.get("uamarilla")), "na": num(p.get("unaranja")), "r": num(p.get("uroja")),
            "bajos": num(p.get("ubajos")), "maxhis": num(p.get("umaxhis")), "estado": p.get("Estado"),
            "ult": last, "s": s,
        }
    out = {"fuente": "IDEAM FEWS Colombia (fews.ideam.gov.co/visorfews)", "consultado": now.strftime("%Y-%m-%d %H:%M"),
           "reporte_modificado": lastmod, "est": est}
    pathlib.Path(dest).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(est)} estaciones, {sum(len(v['s']) for v in est.values())} series; sin serie: {len(errs)}")
    for e in errs:
        print("  ", e)
    for k, v in sorted(est.items()):
        print(f"  {k} {v['n']:<28} sen={v['sen']} obs={v['obs']} ult={v['ult']} series={ {a: len(b['d']) for a, b in v['s'].items()} }")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "fews-niveles.json")
