#!/usr/bin/env python3
"""GOES ABI L2 products over Tolima for the tablero (live, GOES-19) and the Simulacro Combeima 2021 (GOES-16).

Reads NOAA's open AWS buckets (noaa-goes19 / noaa-goes16, no key), crops Tolima and a margin, puts every product on
one regular lat/lon grid of 0.02° (about 2 km) and writes each field as an 8-bit grayscale PNG that the browser
decodes back to physical values with the scale in index.json:  value = b + (byte - 1) * a,  byte 0 = no data.

  tb    Cloud-top brightness temperature, band 13 (10.3 µm), ABI-L2-CMIPF C13, 2 km, every 10 min  (K)
        Kept for the point values in the tablero popups (measured band 13 temperature). The page does not turn it
        into rain: only official products are shown (Jack 2026-12-20).
  w8 w9 w10  Water vapour bands 8 (6.2 µm, upper), 9 (6.9 µm, mid) and 10 (7.3 µm, low-mid levels), CMIPF, 2 km (K)
  rr    Rain rate RRQPE, ABI-L2-RRQPEF, 2 km (mm/h): only where the bucket still has it (GOES-16 in 2021). NOAA stopped
        publishing this one on 2 Nov 2026, so live frames have none.
  rr2   Rain rate of its official replacement, the NOAA Enterprise Rainfall Rate for GOES-19 (ABI-L2-FLDK-RRQPE-AWIPS), 2 km,
        every 10 min (mm/h), in its own open bucket noaa-enterprise-rainrate-pds: the tablero's rain layer and the rain under the 3D clouds (gotas3d.js)
  ht    Cloud-top height, ABI-L2-ACHAF, 10 km (km)
  ht2   The same cloud-top height at full detail, ABI-L2-ACHA2KMF, 2 km (km): the 3D clouds of the tablero (nubes3d.js)
  ph    Cloud-top phase, ABI-L2-ACTPF, 2 km (0 clear, 1 liquid, 2 supercooled liquid, 3 mixed, 4 ice, 5 unknown)
  tpw   Total precipitable water, ABI-L2-TPWF, 10 km, clear sky only (mm)
  cape  CAPE, ABI-L2-DSIF, 10 km, clear sky only (J/kg)
  li    Lifted index, ABI-L2-DSIF (K)
  dsr   Sunlight reaching the ground (downward shortwave radiation at the surface), ABI-L2-DSRF, 2 km, every 10 min, by day only (W/m²):
        the layer "Radiación solar" of the tablero and the ☀️ Sol of the 3D views (sol3d.js)
  lst   Land surface temperature, ABI-L2-LSTF, 10 km, hourly, clear sky only (K)
plus GLM lightning flashes (GLM-L2-LCFA, 20 s files) in each 10-minute frame, as points in index.json.

Live:      goes_productos.py live <dir>      keeps <dir>/index.json + <dir>/f/<frame>/<product>.png (last 24 h,
                                              LST last 24 h); only reads frames it does not have yet, newest first,
                                              at most GOES_NEW_MAX new frames per run (so a first run fills in the
                                              24 h over several runs while the newest image is always published).
Simulacro: goes_productos.py simulacro       writes data/simulacro/combeima-2021/goes-productos/ (22 sep 2021
                                              18:00 to 23 sep 12:00 hora Colombia, every 10 min, GOES-16).
Needs numpy, netCDF4, pillow.
"""
import concurrent.futures as cf, io, json, math, os, re, sys, tempfile, time, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

import numpy as np

W, S, E, N, STEP = -76.3, 2.7, -73.8, 5.5, 0.02
NX, NY = round((E - W) / STEP), round((N - S) / STEP)
UA = {"User-Agent": "SAT-Tolima productos GOES (GitHub Actions)"}
ENC = {   # value = b + (byte - 1) * a
    "tb": {"a": 1, "b": 164, "u": "K"},
    "w8": {"a": 1, "b": 164, "u": "K"},
    "w9": {"a": 1, "b": 164, "u": "K"},
    "w10": {"a": 1, "b": 164, "u": "K"},
    "rr": {"a": 0.25, "b": 0, "u": "mm/h"},
    "rr2": {"a": 0.4, "b": 0, "u": "mm/h"},   # the product goes up to 100 mm/h
    "ht": {"a": 0.1, "b": 0, "u": "km"},
    "ht2": {"a": 0.1, "b": 0, "u": "km"},
    "ph": {"a": 1, "b": 0, "u": ""},
    "tpw": {"a": 1 / 3, "b": 0, "u": "mm"},
    "cape": {"a": 20, "b": 0, "u": "J/kg"},
    "li": {"a": 0.2, "b": -20, "u": "K"},
    "dsr": {"a": 5, "b": 0, "u": "W/m²"},   # up to 1270
    "lst": {"a": 0.5, "b": 250, "u": "K"},
}
# product -> (S3 folder, variable, extra file-name filter)
SRC = {
    "tb": ("ABI-L2-CMIPF", "CMI", "M6C13_"),
    "w8": ("ABI-L2-CMIPF", "CMI", "M6C08_"),
    "w9": ("ABI-L2-CMIPF", "CMI", "M6C09_"),
    "w10": ("ABI-L2-CMIPF", "CMI", "M6C10_"),
    "rr": ("ABI-L2-RRQPEF", "RRQPE", ""),
    "rr2": ("G19/ABI-L2-FLDK-RRQPE-AWIPS", "RRQPE", ""),
    "ht": ("ABI-L2-ACHAF", "HT", ""),
    "ht2": ("ABI-L2-ACHA2KMF", "HT", ""),
    "ph": ("ABI-L2-ACTPF", "Phase", ""),
    "tpw": ("ABI-L2-TPWF", "TPW", ""),
    "cape": ("ABI-L2-DSIF", "CAPE", ""),
    "li": ("ABI-L2-DSIF", "LI", ""),
    "dsr": ("ABI-L2-DSRF", "DSR", ""),
    "lst": ("ABI-L2-LSTF", "LST", ""),
}
OTRO_BUCKET = {"rr2": "https://noaa-enterprise-rainrate-pds.s3.amazonaws.com"}   # products outside the satellite's own bucket
LIVE_PRODUCTS = ["tb", "w8", "w9", "w10", "ht", "ht2", "rr2", "ph", "tpw", "cape", "li", "dsr"]   # no "rr": RRQPE retired on AWS (Nov 2026)
BACKFILL = ["ht2", "rr2", "dsr"]   # products added later: also read for the frames already kept, once each, so the 24 h replay is complete soon
KEEP_H = float(os.environ.get("GOES_KEEP_H", "24"))   # Jack 2026-12-20: GOES over a 24 h period
NEW_MAX = int(os.environ.get("GOES_NEW_MAX", "18"))
LST_KEEP_H = 24


def get(url, timeout=90, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            print(f"  reintento {url.rsplit('/', 1)[-1][:60]}: {e}", file=sys.stderr)
            time.sleep(3 * (i + 1))


_LIST = {}


def listar(bucket, folder, h):
    """Keys in one hour folder (cached for the run; the current hour is re-read each run)."""
    dia = f"{h:%m/%d}" if bucket in OTRO_BUCKET.values() else f"{h.timetuple().tm_yday:03d}"   # month and day, or day of the year
    pre = f"{folder}/{h:%Y}/{dia}/{h:%H}/"
    ck = (bucket, pre)
    if ck in _LIST:
        return _LIST[ck]
    keys, token = [], None
    while True:
        url = f"{bucket}/?list-type=2&prefix={pre}" + (f"&continuation-token={urllib.parse.quote(token)}" if token else "")
        x = ET.fromstring(get(url, timeout=30))
        ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
        keys += [k.text for k in x.findall("s:Contents/s:Key", ns)]
        t = x.find("s:NextContinuationToken", ns)
        if t is None:
            break
        token = t.text
    _LIST[ck] = keys
    return keys


import urllib.parse  # noqa: E402


def key_time(key):
    m = re.search(r"_s(\d{12})\d{3}_", key)      # Enterprise products: year, month, day, hour, minute
    if m:
        return datetime.strptime(m.group(1), "%Y%m%d%H%M").replace(tzinfo=timezone.utc)
    m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})", key)
    y, doy, hh, mm = map(int, m.groups())
    return datetime(y, 1, 1, hh, mm, tzinfo=timezone.utc) + timedelta(days=doy - 1)


def frame_of(t):
    return t.replace(minute=t.minute - t.minute % 10, second=0, microsecond=0)


def fkey(t):
    return f"{t:%Y%m%dT%H%M}"


def de_dia(t):
    """Can there be sunlight in the box? 05:30 to 18:40 in Colombia (UTC-5) covers sunrise and sunset all year."""
    m = ((t.hour - 5) % 24) * 60 + t.minute
    return 330 <= m <= 1120


def find_key(bucket, prod, t):
    if prod == "dsr" and not de_dia(t):   # no need to read 30 MB to find the night
        return None
    folder, _, filt = SRC[prod]
    for k in listar(bucket, folder, t):
        if k.endswith(".nc") and filt in k and frame_of(key_time(k)) == t:
            return k
    return None


# ---------- geometry: our grid -> GOES fixed-grid scan angles ----------
GRID_LAT = N - STEP / 2 - STEP * np.arange(NY)
GRID_LON = W + STEP / 2 + STEP * np.arange(NX)
_GEO = {}


def geos_xy(p, lat=GRID_LAT, lon=GRID_LON):
    k = (*p.values(), len(lat), len(lon))
    if k in _GEO:
        return _GEO[k]
    lon, lat = np.meshgrid(lon, lat)
    req, rpol, lon0 = p["semi_major_axis"], p["semi_minor_axis"], math.radians(p["longitude_of_projection_origin"])
    H = p["perspective_point_height"] + req
    e2 = (req ** 2 - rpol ** 2) / req ** 2
    phi = np.arctan((rpol ** 2 / req ** 2) * np.tan(np.radians(lat)))
    rc = rpol / np.sqrt(1 - e2 * np.cos(phi) ** 2)
    sx = H - rc * np.cos(phi) * np.cos(np.radians(lon) - lon0)
    sy = -rc * np.cos(phi) * np.sin(np.radians(lon) - lon0)
    sz = rc * np.sin(phi)
    x = np.arcsin(-sy / np.sqrt(sx * sx + sy * sy + sz * sz))
    y = np.arctan(sz / sx)
    _GEO[k] = (x, y)
    return x, y


def read_field(data, var, lat=GRID_LAT, lon=GRID_LON):
    """Product field on our grid, or on another one (float, NaN = no data)."""
    import netCDF4
    with netCDF4.Dataset("mem.nc", memory=data) as d:
        pv = d["goes_imager_projection"]
        p = {k: float(pv.getncattr(k)) for k in ("semi_major_axis", "semi_minor_axis", "perspective_point_height", "longitude_of_projection_origin")}
        gx, gy = geos_xy(p, lat, lon)
        x, y = d["x"][:].astype("f8"), d["y"][:].astype("f8")
        ix = np.rint((gx - x[0]) / (x[1] - x[0])).astype(int)
        iy = np.rint((gy - y[0]) / (y[1] - y[0])).astype(int)
        ok = (ix >= 0) & (ix < len(x)) & (iy >= 0) & (iy < len(y))
        c0, c1, r0, r1 = ix[ok].min(), ix[ok].max() + 1, iy[ok].min(), iy[ok].max() + 1
        v = d[var]
        v.set_auto_maskandscale(True)
        a = np.ma.filled(v[r0:r1, c0:c1].astype("f8"), np.nan)
        if "DQF" in d.variables and var in ("HT", "Phase", "LST", "CMI", "RRQPE", "DSR"):
            q = np.ma.filled(d["DQF"][r0:r1, c0:c1], 255)
            # keep good data (0); ACHA/LST also flag 1 = degraded/marginal, still useful over the mountains
            a[q > (0 if var in ("CMI", "RRQPE", "DSR") else 1)] = np.nan
        elif "DQF_Overall" in d.variables:
            q = np.ma.filled(d["DQF_Overall"][r0:r1, c0:c1], 255)
            a[q > 1] = np.nan
    out = np.full(gx.shape, np.nan)
    out[ok] = a[iy[ok] - r0, ix[ok] - c0]
    return out


def encode(prod, f):
    e = ENC[prod]
    b = np.zeros(f.shape, np.uint8)
    ok = np.isfinite(f)
    b[ok] = np.clip(np.rint((f[ok] - e["b"]) / e["a"]) + 1, 1, 255).astype(np.uint8)
    return b


def write_png(path, arr):
    from PIL import Image
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(arr, "L").save(path, optimize=True)


def product_png(bucket, prod, t, path):
    bucket = OTRO_BUCKET.get(prod, bucket)
    k = find_key(bucket, prod, t)
    if not k:
        return False
    f = read_field(get(f"{bucket}/{k}"), SRC[prod][1])
    if prod == "ph":
        f[(f < 0) | (f > 5)] = np.nan
    if prod in ("ht", "ht2"):
        f = f / 1000          # m -> km
        f[f <= 0] = np.nan
    write_png(path, encode(prod, f))
    return True


# ---------- GLM lightning ----------
def glm_flashes(bucket, t):
    """Flash points [lat, lon] inside the box during the 10 minutes from t."""
    import netCDF4
    keys = []
    for h in {t.replace(minute=0), (t + timedelta(minutes=9)).replace(minute=0)}:
        keys += [k for k in listar(bucket, "GLM-L2-LCFA", h) if t <= key_time(k) < t + timedelta(minutes=10)]
    pts = []

    def dl(k):
        try:
            return get(f"{bucket}/{k}", timeout=60)
        except Exception as e:  # noqa: BLE001
            print(f"GLM {k.rsplit('/', 1)[-1][:50]}: {e}", file=sys.stderr)
            return None

    with cf.ThreadPoolExecutor(8) as ex:   # download in parallel, read one by one (netCDF/HDF5 is not thread safe)
        raw = list(ex.map(dl, keys))
    res = []
    for k, data in zip(keys, raw):
        if data is None:
            res.append(None); continue
        try:
            with netCDF4.Dataset("g.nc", memory=data) as d:
                la, lo = d["flash_lat"][:].astype("f8"), d["flash_lon"][:].astype("f8")
                m = (la >= S) & (la <= N) & (lo >= W) & (lo <= E)
                res.append([[round(float(a), 3), round(float(b), 3)] for a, b in zip(la[m], lo[m])])
        except Exception as e:  # noqa: BLE001
            print(f"GLM {k.rsplit('/', 1)[-1][:50]}: {e}", file=sys.stderr)
            res.append(None)
    for r in res:
        pts += r or []
    return pts, len(keys), sum(r is None for r in res)


# ---------- live ----------
def live(out):
    bucket = "https://noaa-goes19.s3.amazonaws.com"
    ip = os.path.join(out, "index.json")
    idx = json.load(open(ip)) if os.path.exists(ip) else {}
    frames = {f["t"]: f for f in idx.get("frames", [])}
    lsts = {f["t"]: f for f in idx.get("lst", [])}
    now = datetime.now(timezone.utc)
    t0 = frame_of(now - timedelta(hours=KEEP_H))
    # frames with band 13 published (the others come out a few minutes later; a frame is retried until 40 min old)
    cand, h = [], t0.replace(minute=0)
    while h <= now:
        for k in listar(bucket, "ABI-L2-CMIPF", h):
            if "M6C13_" in k and key_time(k) >= t0:
                cand.append(frame_of(key_time(k)))
        h += timedelta(hours=1)
    read = 0
    nuevos = 0
    for t in sorted(set(cand), reverse=True):   # newest first; older missing frames are back-filled a few per run
        key = fkey(t)
        if key not in frames:
            if nuevos >= NEW_MAX:
                continue
            nuevos += 1
        fr = frames.get(key, {"t": key, "p": [], "r": None})
        old = now - t > timedelta(minutes=40)
        relleno = [p for p in BACKFILL if (p != "dsr" or de_dia(t)) and old and key in frames and p not in fr["p"] and p not in fr.get("rev", [])]
        if relleno and nuevos < NEW_MAX:
            nuevos += 1
            for p in relleno:
                try:
                    if product_png(bucket, p, t, os.path.join(out, "f", key, p + ".png")):
                        fr["p"].append(p); read += 1
                    fr.setdefault("rev", []).append(p)   # looked for once: not in the bucket = not asked again
                except Exception as e:  # noqa: BLE001
                    print(f"{p} {key}: {e}", file=sys.stderr)
        todo = [p for p in LIVE_PRODUCTS if p not in fr["p"] and (p != "dsr" or de_dia(t)) and not (p == "rr" and fr.get("sinrr"))]
        if (not todo or old and fr["p"]) and fr["r"] is not None:
            continue
        for p in todo:
            try:
                if product_png(bucket, p, t, os.path.join(out, "f", key, p + ".png")):
                    fr["p"].append(p); read += 1
                elif p == "rr":
                    fr["sinrr"] = 1   # RRQPE retired on AWS since Nov 2026
            except Exception as e:  # noqa: BLE001
                print(f"{p} {key}: {e}", file=sys.stderr)
        if fr["r"] is None or not old:
            try:
                pts, n, bad = glm_flashes(bucket, t)
                if n >= 25 and not bad:     # full 10 minutes (30 files of 20 s)
                    fr["r"] = pts
                elif old:
                    fr["r"] = pts
            except Exception as e:  # noqa: BLE001
                print(f"GLM {key}: {e}", file=sys.stderr)
        if fr["p"]:
            frames[key] = fr
            print(f"{key}: {','.join(fr['p'])} · rayos {len(fr['r']) if fr['r'] is not None else '…'}")
    # images around sundown: could the low sun light the clouds of Tolima from below? (tools/cielo_rojo.py → "cr", 0 to 100)
    import cielo_rojo
    for key in sorted(frames, reverse=True):
        t, fr = datetime.strptime(key, "%Y%m%dT%H%M").replace(tzinfo=timezone.utc), frames[key]
        if "cr" in fr or "cr" in fr.get("rev", []) or not cielo_rojo.atardece(t):
            continue
        try:
            v = cielo_rojo.leer(bucket, t)
            if v is not None:
                fr["cr"] = v; read += 2
                print(f"cielo rojo {key}: {v} %")
            elif now - t > timedelta(minutes=90):
                fr.setdefault("rev", []).append("cr")
        except Exception as e:  # noqa: BLE001
            print(f"cielo rojo {key}: {e}", file=sys.stderr)
    # hourly land surface temperature
    h = frame_of(now - timedelta(hours=LST_KEEP_H)).replace(minute=0)
    while h <= now:
        key = fkey(h)
        if key not in lsts:
            try:
                if product_png(bucket, "lst", h, os.path.join(out, "lst", key + ".png")):
                    lsts[key] = {"t": key}; read += 1
                    print(f"LST {key}")
            except Exception as e:  # noqa: BLE001
                print(f"lst {key}: {e}", file=sys.stderr)
        h += timedelta(hours=1)
    # prune
    keep = fkey(t0)
    for k in [k for k in frames if k < keep]:
        del frames[k]
    keepl = fkey(now - timedelta(hours=LST_KEEP_H + 1))
    for k in [k for k in lsts if k < keepl]:
        del lsts[k]
    for sub, live_keys in (("f", set(frames)), ("lst", {k + ".png" for k in lsts})):
        d = os.path.join(out, sub)
        if os.path.isdir(d):
            for n in os.listdir(d):
                if n not in live_keys:
                    pth = os.path.join(d, n)
                    if os.path.isdir(pth):
                        for m in os.listdir(pth):
                            os.remove(os.path.join(pth, m))
                        os.rmdir(pth)
                    else:
                        os.remove(pth)
    idx = {"gen": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "sat": "GOES-19", "bbox": [W, S, E, N], "step": STEP, "nx": NX, "ny": NY,
           "enc": ENC, "frames": [frames[k] for k in sorted(frames)], "lst": [lsts[k] for k in sorted(lsts)]}
    json.dump(idx, open(ip, "w"), separators=(",", ":"))
    print(f"listo: {len(frames)} imágenes de 10 min, {len(lsts)} de LST, {read} archivos leídos")


# ---------- Simulacro Combeima 2021 (GOES-16) ----------
def simulacro():
    bucket = "https://noaa-goes16.s3.amazonaws.com"
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacro", "combeima-2021", "goes-productos")
    prods = ["rr", "ht", "ph", "tpw", "cape", "li"]
    t, fin = datetime(2021, 9, 22, 23, tzinfo=timezone.utc), datetime(2021, 9, 23, 17, tzinfo=timezone.utc)
    ts = []
    while t < fin:
        ts.append(t); t += timedelta(minutes=10)

    def fetch(t):   # downloads in parallel; reading stays in the main thread (netCDF/HDF5 is not thread safe)
        got = {}
        for p in prods:
            k = find_key(bucket, p, t)
            if k:
                for i in range(2):
                    try:
                        got[p] = get(f"{bucket}/{k}"); break
                    except Exception as e:  # noqa: BLE001
                        print(f"{p} {fkey(t)}: {e}", file=sys.stderr)
        return t, got

    frames = []
    with cf.ThreadPoolExecutor(6) as ex:
        for t, got in ex.map(fetch, ts):
            key, ok = fkey(t), []
            for p, data in got.items():
                try:
                    f = read_field(data, SRC[p][1])
                    if p == "ph":
                        f[(f < 0) | (f > 5)] = np.nan
                    if p == "ht":
                        f = f / 1000
                        f[f <= 0] = np.nan
                    write_png(os.path.join(out, key, p + ".png"), encode(p, f)); ok.append(p)
                except Exception as e:  # noqa: BLE001
                    print(f"{p} {key}: {e}", file=sys.stderr)
            print(key, ",".join(ok), flush=True)
            if ok:
                frames.append({"t": key, "p": ok})
    json.dump({"fuente": "NOAA GOES-16 ABI L2 (RRQPEF, ACHAF, ACTPF, TPWF, DSIF), bucket abierto noaa-goes16 en AWS",
               "sat": "GOES-16", "bbox": [W, S, E, N], "step": STEP, "nx": NX, "ny": NY, "enc": ENC, "frames": frames},
              open(os.path.join(out, "index.json"), "w"), separators=(",", ":"))
    print(len(frames), "imágenes")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "live":
        live(sys.argv[2])
    elif len(sys.argv) >= 2 and sys.argv[1] == "simulacro":
        simulacro()
    else:
        sys.exit(__doc__)
