#!/usr/bin/env python3
"""Monthly CHIRPS rain (1981 to the latest month) averaged over each Tolima municipio, plus the NOAA ONI index
(El Niño / La Niña), into data/historico-lluvia.json for the "Histórico climático" panel.

CHIRPS v3.0 monthly, final (UCSB Climate Hazards Center): one GeoTIFF per month for Latin America, of 4 MB, of
which only the Tolima box is kept. The first run, or --todo, reads every month since 1981 (one at a time: the server answers
429 to parallel requests). Later runs read only the months the server has
published again since the last run; it also corrects past months. Until 24 Dec 2026 this file was CHIRPS v2.0, which ends with
December 2026. The two versions must not be mixed in one series: v3 corrects the rain that gauges miss with wind, so it is wetter.
Municipio shapes are the ones the dashboard draws (TOLIMA_GEO in index.html). Each 0.05° CHIRPS cell counts with the share of
its area that falls in the municipio (5x5 sample points per cell), so small municipios are measured fairly.

Neither source lets browsers on other sites read it, so this runs on GitHub Actions (historico.yml).
Usage: python3 tools/chirps_historico.py [index.html] [data/historico-lluvia.json] [--todo]
Needs numpy and rasterio."""
import datetime as dt, json, pathlib, re, sys, time, urllib.request
import numpy as np
import rasterio
from rasterio.windows import from_bounds

BOX = (-76.15, -74.35, 2.80, 5.40)          # W, E, S, N: Tolima plus a margin
URL = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/latam/tifs/"
FUENTE = "CHIRPS v3.0 mensual (Climate Hazards Center, UCSB); índice ONI de NOAA CPC"
ONI_URLS = ["https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt",
            "https://origin.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"]
START = 1981
UA = {"User-Agent": "sat-tolima-dashboard (GitHub Actions)"}


def fetch(url, timeout=300, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001 - network errors of every kind get a retry
            if i == tries - 1: raise
            print(f"retry {url}: {e}", file=sys.stderr); time.sleep(10 * (i + 1))


def municipios(index_html):
    s = pathlib.Path(index_html).read_text(encoding="utf8")
    g = json.loads(re.search(r"const TOLIMA_GEO = (\{.*?\});\n", s).group(1))
    out = {}
    for f in g["mun"]["features"]:
        geom = f["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        out[f["properties"]["n"]] = polys
    return out


def inside(px, py, poly):
    """Even-odd point-in-polygon for arrays of points; poly = [outer ring, holes...]."""
    res = np.zeros(px.shape, bool)
    for ring in poly:
        r = np.asarray(ring, float); x1, y1 = r[:, 0], r[:, 1]; x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
        for a, b, c, d in zip(x1, y1, x2, y2):
            if b == d: continue
            hit = ((b > py) != (d > py)) & (px < (c - a) * (py - b) / (d - b) + a)
            res ^= hit
    return res


def weights(lons, lats, polys, sub=5):
    """Share (0..1) of each grid cell inside the municipio, shape (len(lats), len(lons))."""
    dx, dy = abs(lons[1] - lons[0]), abs(lats[1] - lats[0])
    off = (np.arange(sub) + 0.5) / sub - 0.5
    gx, gy = np.meshgrid(lons, lats); sx, sy = np.meshgrid(off * dx, off * dy)
    px = (gx[..., None] + sx.ravel()).ravel(); py = (gy[..., None] + sy.ravel()).ravel()
    xs = np.concatenate([np.asarray(r)[:, 0] for p in polys for r in p]); ys = np.concatenate([np.asarray(r)[:, 1] for p in polys for r in p])
    box = (px >= xs.min()) & (px <= xs.max()) & (py >= ys.min()) & (py <= ys.max())
    hit = np.zeros(px.shape, bool)
    for p in polys: hit[box] |= inside(px[box], py[box], p)
    return hit.reshape(len(lats), len(lons), sub * sub).mean(axis=2)


def listing():
    """{absolute month index: day the server published that month's file}, from the folder listing."""
    txt = re.sub(r"<[^>]*>", " ", fetch(URL, timeout=60).decode("utf8", "replace"))
    out = {}
    for y, m, day in re.findall(r"chirps-v3\.0\.(\d{4})\.(\d{2})\.tif\s.*?(\d{4}-[A-Z][a-z]{2}-\d{2})", txt):
        out[int(y) * 12 + int(m) - 1] = dt.datetime.strptime(day, "%Y-%b-%d").date()
    if len(out) < 500: raise SystemExit(f"unexpected CHIRPS listing: {len(out)} months")
    return out


def read_month(mi):
    """(lats, lons, mm) of the Tolima box for one month. The whole file is one request; reading only the rows needed takes several
    small ones, and the server counts requests (429), not megabytes."""
    w, e, s, n = BOX
    with rasterio.MemoryFile(fetch(f"{URL}chirps-v3.0.{mi // 12}.{mi % 12 + 1:02d}.tif", timeout=90, tries=7)) as f, f.open() as d:
        win = from_bounds(w, s, e, n, d.transform).round_offsets().round_lengths()
        a = d.read(1, window=win).astype(float); t = d.window_transform(win)
    a[a < 0] = np.nan
    return t.f + t.e * (np.arange(a.shape[0]) + .5), t.c + t.a * (np.arange(a.shape[1]) + .5), a


def oni():
    """{absolute month index: ONI} with each 3-month season placed on its middle month (DJF -> January)."""
    seas = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"]
    for u in ONI_URLS:
        try: txt = fetch(u, timeout=60, tries=2).decode()
        except Exception as e: print(f"ONI {u}: {e}", file=sys.stderr); continue  # noqa: BLE001
        out = {}
        for line in txt.splitlines():
            f = line.split()
            if len(f) >= 4 and f[0] in seas:
                try: out[int(f[1]) * 12 + seas.index(f[0])] = float(f[3])
                except ValueError: pass
        if out: return out
    return {}


def phases(vals):
    """NOAA rule: El Niño (N) / La Niña (L) when ONI >= +0.5 / <= -0.5 for at least 5 overlapping seasons in a row;
    a run still going at the end of the record counts from its start (the page recomputes this the same way)."""
    ph = ["."] * len(vals)
    last = max([i for i, v in enumerate(vals) if v is not None], default=-1)
    for sign, ch in ((1, "N"), (-1, "L")):
        i = 0
        while i < len(vals):
            j = i
            while j < len(vals) and vals[j] is not None and sign * vals[j] >= 0.5: j += 1
            if j - i >= 5 or (j > i and j == last + 1): ph[i:j] = ch * (j - i)   # a run still going at the end is provisional
            i = max(j, i + 1)
    return "".join(ph)


def main():
    args = [a for a in sys.argv[1:] if a != "--todo"]
    src = args[0] if args else "index.html"
    dst = pathlib.Path(args[1] if len(args) > 1 else "data/historico-lluvia.json")
    muns = municipios(src); pub = listing()
    m0, m1 = START * 12, max(pub); n = m1 - m0 + 1
    old = json.loads(dst.read_text(encoding="utf8")) if dst.exists() else {}
    series = {name: [None] * n for name in [*muns, "Tolima"]}
    if "--todo" in sys.argv or old.get("fuente") != FUENTE or set(old["mun"]) != set(series):
        todo = [m for m in range(m0, m1 + 1) if m in pub]
    else:
        for name, v in old["mun"].items(): series[name][:len(v)] = v[:n]
        seen = dt.date.fromisoformat(old["actualizado"][:10]) - dt.timedelta(days=1)   # one day of margin for the server's time zone
        todo = [m for m in range(m0, m1 + 1) if m in pub and (pub[m] >= seen or series["Tolima"][m - m0] is None)]
    print(f"{len(todo)} months to read")
    wts = None
    for m in todo:
        lats, lons, a = read_month(m); time.sleep(2)      # more than one file every 3 s or so gives 429
        if wts is None:
            wts = {name: weights(lons, lats, polys) for name, polys in muns.items()}
            for name, wt in wts.items():
                if wt.sum() == 0: raise SystemExit(f"no CHIRPS cells for {name}")
            wts["Tolima"] = np.minimum(sum(wts.values()), 1)
        ok = ~np.isnan(a)
        for name, wt in wts.items():
            den = (ok * wt).sum()
            series[name][m - m0] = int(round(float(np.nansum(a * wt) / den))) if den > 0.5 * wt.sum() else None
    tol = [x for x in series["Tolima"] if x is not None]
    if np.mean(tol) * 12 < 500 or np.mean(tol) * 12 > 6000:
        raise SystemExit(f"implausible Tolima annual rain {np.mean(tol) * 12:.0f} mm")
    o = oni(); ov = [o.get(m) for m in range(m0, m1 + 1)]
    res = {
        "fuente": FUENTE,
        "actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "inicio": f"{m0 // 12}-{m0 % 12 + 1:02d}",
        "fin": f"{m1 // 12}-{m1 % 12 + 1:02d}",
        "unidad": "mm por mes, promedio del municipio",
        "oni": [None if x is None else round(x, 1) for x in ov],
        "fase": phases(ov),
        "mun": series,
    }
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"{dst}: {res['inicio']}..{res['fin']}, {len(series)} series, {dst.stat().st_size / 1024:.0f} KB, Tolima mean {np.mean(tol) * 12:.0f} mm/año")


if __name__ == "__main__":
    main()
