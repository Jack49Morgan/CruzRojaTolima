#!/usr/bin/env python3
"""Focos de calor (active fire detections) for Tolima from polar and geostationary satellites.

Writes one compact JSON that the dashboard and Planificación de operativo read:
  {"gen": "<UTC ISO>", "bbox": [w, s, e, n], "goes_ult": "<last GOES file key>",
   "f": [[lat, lon, t, sat, conf, frp, dn], ...]}
  t    = detection time, minutes since 1970-01-01 UTC
  sat  = "N20" | "N21" | "SNPP" | "MODIS-A" | "MODIS-T" | "G19"
  conf = VIIRS "l"/"n"/"h"; MODIS 0..100; GOES fire mask code (10..14, 30..34)
  frp  = fire radiative power, MW (null when the sensor gave none)
  dn   = "D" day, "N" night ("" for GOES)

Sources (no key needed):
  - NASA FIRMS 7-day CSV files for South America: VIIRS S-NPP, NOAA-20, NOAA-21 (375 m) and MODIS (1 km).
  - GOES-19 (GOES East) ABI L2 Fire/Hot Spot Characterization, full disk every 10 minutes (about 2 km over Colombia),
    from NOAA's open bucket on AWS. These are the same NOAA FDC detections FIRMS shows as "GOES East (NOAA FDC)".
    Each run reads only the files that came out since the previous run (key kept in "goes_ult").

FIRMS_PERIODO=24h reads the small 24-hour files instead and keeps the earlier polar detections of the previous JSON.
Usage: firms_focos.py <previous.json or missing> <out.json>
Offline test: FIRMS_CSV_DIR=<dir with the CSV files> skips the FIRMS download; GOES_MAX_FILES limits GOES files read.
"""
import csv, io, json, math, os, re, sys, tempfile, time, urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

BBOX = (-76.3, 2.7, -73.8, 5.5)   # W, S, E, N: Tolima and a margin around it (east to -73.8: fires on the Cundinamarca side, e.g. Cerro Gordo)
KEEP_DAYS = 7
UA = {"User-Agent": "SAT-Tolima focos de calor (GitHub Actions)"}
FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/active_fire"
FIRMS_FILES = [   # (sat label default, path)
    ("SNPP", "suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_South_America_7d.csv"),
    ("N20", "noaa-20-viirs-c2/csv/J1_VIIRS_C2_South_America_7d.csv"),
    ("N21", "noaa-21-viirs-c2/csv/J2_VIIRS_C2_South_America_7d.csv"),
    ("MODIS", "modis-c6.1/csv/MODIS_C6_1_South_America_7d.csv"),
]
GOES_BUCKET = "https://noaa-goes19.s3.amazonaws.com"
GOES_BUCKETS = {"G19": GOES_BUCKET, "G18": "https://noaa-goes18.s3.amazonaws.com"}   # East and West: FIRMS shows both (Jack: all relevant GOES points)
GOES_PRODUCT = "ABI-L2-FDCF"
GOES_BACKFILL_H = int(os.environ.get("GOES_BACKFILL_H", "168"))   # first run (no previous file): read this many hours back
GOES_FIRE = {10, 11, 12, 13, 14, 30, 31, 32, 33, 34}   # good, saturated, cloudy, high and medium probability (low = 15/35 left out, as FIRMS does)


def get(url, timeout=60, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            print(f"  reintento {url}: {e}", file=sys.stderr)
            time.sleep(3 * (i + 1))


def inside(lat, lon):
    return BBOX[1] <= lat <= BBOX[3] and BBOX[0] <= lon <= BBOX[2]


def tmin(dt):
    return int(dt.timestamp() // 60)


# ---------- FIRMS (VIIRS, MODIS) ----------
def firms_rows():
    out, ok = [], []
    local = os.environ.get("FIRMS_CSV_DIR")
    per = "24h" if os.environ.get("FIRMS_PERIODO") == "24h" else "7d"
    for sat0, path in FIRMS_FILES:
        path = path.replace("_7d.csv", f"_{per}.csv")
        name = path.rsplit("/", 1)[1]
        try:
            raw = open(os.path.join(local, name), "rb").read() if local else get(f"{FIRMS}/{path}", timeout=120)
        except Exception as e:  # noqa: BLE001
            print(f"FIRMS {name}: {e}", file=sys.stderr)
            continue
        ok.append(sat0)
        n = 0
        for r in csv.DictReader(io.StringIO(raw.decode("utf-8", "replace"))):
            try:
                lat, lon = float(r["latitude"]), float(r["longitude"])
            except (KeyError, ValueError):
                continue
            if not inside(lat, lon):
                continue
            hm = (r.get("acq_time") or "0").zfill(4)
            dt = datetime.strptime(r["acq_date"] + hm, "%Y-%m-%d%H%M").replace(tzinfo=timezone.utc)
            if sat0 == "MODIS":
                sat = "MODIS-A" if r.get("satellite", "").upper().startswith("A") else "MODIS-T"
                try:
                    conf = int(float(r.get("confidence") or 0))
                except ValueError:
                    conf = 0
            else:
                sat = sat0
                conf = (r.get("confidence") or "n").strip()[:1].lower()
            try:
                frp = round(float(r.get("frp")), 1)
            except (TypeError, ValueError):
                frp = None
            out.append([round(lat, 4), round(lon, 4), tmin(dt), sat, conf, frp, (r.get("daynight") or "").strip()[:1]])
            n += 1
        print(f"FIRMS {name}: {n} focos en la zona")
    return out, ok


# ---------- GOES-19 ABI Fire Detection (FDC), full disk ----------
def goes_keys(since_key, now, bucket=GOES_BUCKET):
    """Keys of full-disk fire files newer than since_key, oldest first (looks back at most KEEP_DAYS)."""
    start = now - timedelta(hours=GOES_BACKFILL_H) if not since_key else max(now - timedelta(days=KEEP_DAYS), key_time(since_key) - timedelta(hours=1))
    keys, h = [], start.replace(minute=0, second=0, microsecond=0)
    while h <= now:
        prefix = f"{GOES_PRODUCT}/{h:%Y}/{h.timetuple().tm_yday:03d}/{h:%H}/"
        try:
            xml = get(f"{bucket}/?list-type=2&prefix={prefix}", timeout=30)
            ns = {"s": "http://s3.amazonaws.com/doc/2006-03-01/"}
            keys += [k.text for k in ET.fromstring(xml).findall("s:Contents/s:Key", ns)]
        except Exception as e:  # noqa: BLE001
            print(f"GOES lista {prefix}: {e}", file=sys.stderr)
        h += timedelta(hours=1)
    keys = sorted(k for k in keys if k.endswith(".nc"))
    return [k for k in keys if not since_key or k > since_key]


def key_time(key):
    m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})", key)
    y, doy, hh, mm, ss = map(int, m.groups())
    return datetime(y, 1, 1, hh, mm, ss, tzinfo=timezone.utc) + timedelta(days=doy - 1)


def geos_xy(lat, lon, p):
    """Latitude/longitude (deg) to GOES fixed-grid scan angles x, y (rad) (GOES-R PUG vol. 4, 4.2.8)."""
    req, rpol, lon0 = p["semi_major_axis"], p["semi_minor_axis"], math.radians(p["longitude_of_projection_origin"])
    H = p["perspective_point_height"] + req
    e2 = (req ** 2 - rpol ** 2) / req ** 2
    phi = math.atan((rpol ** 2 / req ** 2) * math.tan(math.radians(lat)))
    rc = rpol / math.sqrt(1 - e2 * math.cos(phi) ** 2)
    sx = H - rc * math.cos(phi) * math.cos(math.radians(lon) - lon0)
    sy = -rc * math.cos(phi) * math.sin(math.radians(lon) - lon0)
    sz = rc * math.sin(phi)
    return math.asin(-sy / math.sqrt(sx * sx + sy * sy + sz * sz)), math.atan(sz / sx)


def geos_latlon(x, y, p):
    import numpy as np
    req, rpol, lon0 = p["semi_major_axis"], p["semi_minor_axis"], math.radians(p["longitude_of_projection_origin"])
    H = p["perspective_point_height"] + req
    a = np.sin(x) ** 2 + np.cos(x) ** 2 * (np.cos(y) ** 2 + (req ** 2 / rpol ** 2) * np.sin(y) ** 2)
    b = -2 * H * np.cos(x) * np.cos(y)
    c = H ** 2 - req ** 2
    rs = (-b - np.sqrt(b * b - 4 * a * c)) / (2 * a)
    sx, sy, sz = rs * np.cos(x) * np.cos(y), -rs * np.sin(x), rs * np.cos(x) * np.sin(y)
    lat = np.degrees(np.arctan((req ** 2 / rpol ** 2) * sz / np.sqrt((H - sx) ** 2 + sy ** 2)))
    lon = np.degrees(lon0 - np.arctan(sy / (H - sx)))
    return lat, lon


def goes_file(path, key, sat="G19"):
    import numpy as np
    import netCDF4
    out = []
    with netCDF4.Dataset(path) as d:
        pv = d["goes_imager_projection"]
        p = {k: float(pv.getncattr(k)) for k in ("semi_major_axis", "semi_minor_axis", "perspective_point_height", "longitude_of_projection_origin")}
        x, y = d["x"][:].astype("f8"), d["y"][:].astype("f8")
        xs, ys = zip(*(geos_xy(la, lo, p) for la in (BBOX[1], BBOX[3]) for lo in (BBOX[0], BBOX[2])))
        ci = np.where((x >= min(xs) - 1e-4) & (x <= max(xs) + 1e-4))[0]
        ri = np.where((y >= min(ys) - 1e-4) & (y <= max(ys) + 1e-4))[0]
        if not len(ci) or not len(ri):
            return out
        r0, r1, c0, c1 = ri.min(), ri.max() + 1, ci.min(), ci.max() + 1
        mask = np.ma.filled(d["Mask"][r0:r1, c0:c1], -99)
        hit = np.isin(mask, list(GOES_FIRE))
        if not hit.any():
            return out
        power = np.ma.filled(d["Power"][r0:r1, c0:c1].astype("f8"), np.nan)
        rr, cc = np.nonzero(hit)
        lat, lon = geos_latlon(x[c0:c1][cc], y[r0:r1][rr], p)
        t = tmin(key_time(key))   # scan start, as FIRMS labels GOES detections
        for la, lo, m, fr in zip(lat, lon, mask[rr, cc], power[rr, cc]):
            if inside(la, lo):
                out.append([round(float(la), 4), round(float(lo), 4), t, sat, int(m), None if math.isnan(fr) else round(float(fr), 1), ""])
    return out


def goes_rows(prev_key, now, sat="G19"):
    max_files = int(os.environ.get("GOES_MAX_FILES", "1100"))
    bucket = GOES_BUCKETS[sat]
    keys = goes_keys(prev_key, now, bucket)
    if len(keys) > max_files:   # long gap: keep the newest files (the time slider still shows what was read)
        keys = keys[-max_files:]
    out, last = [], prev_key
    with tempfile.TemporaryDirectory() as tmp:
        for k in keys:
            fp = os.path.join(tmp, "f.nc")
            try:
                open(fp, "wb").write(get(f"{bucket}/{k}", timeout=90))
                rows = goes_file(fp, k, sat)
            except Exception as e:  # noqa: BLE001
                print(f"GOES {k}: {e}", file=sys.stderr)
                continue
            out += rows
            last = k
            print(f"{sat} {k.rsplit('/', 1)[1][:40]}…: {len(rows)} píxeles con fuego")
    return out, last, len(keys)


# orbits (TLE, CelesTrak) of the fire satellites and Sentinel-2, for "próximos pasos" in Monitoreo de incendios:
# refreshed every 12 h, otherwise the previous copy is kept
TLE_SATS = {"N20": 43013, "N21": 54234, "SNPP": 37849, "MODIS-A": 27424, "MODIS-T": 25994, "S2A": 40697, "S2B": 42063, "S2C": 60989}


def tles(prev):
    old = prev.get("tle") or {}
    if old.get("t") and (datetime.now(timezone.utc) - datetime.fromisoformat(old["t"].replace("Z", "+00:00"))) < timedelta(hours=12):
        return old
    out = {"t": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "s": dict(old.get("s") or {})}
    for k, n in TLE_SATS.items():
        try:
            ln = [x.strip() for x in get(f"https://celestrak.org/NORAD/elements/gp.php?CATNR={n}&FORMAT=TLE", 30, 2).decode().splitlines() if x.strip()]
            if len(ln) >= 3 and ln[1].startswith("1 ") and ln[2].startswith("2 "):
                out["s"][k] = [ln[1], ln[2]]
        except Exception as e:  # noqa: BLE001
            print(f"TLE {k}: {e}", file=sys.stderr)
    return out if out["s"] else old


# ---------- GOES FRP-PIXEL (KCL/IPMA) via FIRMS ----------
# FIRMS shows each GOES image with two algorithms: G19/G18 = NOAA FDC (read above from AWS) and G19FRP/G18FRP = the
# KCL/IPMA FRP-PIXEL product, more sensitive to small fires (Jack 2026-12-15: Cerro Gordo every 10 min in FRP-PIXEL while
# FDC had stopped). No files of it on AWS: read from the keyless FIRMS "identify" service (the one its map uses on a click),
# one day at a time, 4 circles of 1° that cover BBOX.
FIRMS_ID = "https://firms.modaps.eosdis.nasa.gov/api/identify/csv/"
FRP_SATS = ("G19FRP", "G18FRP")
FRP_CIRC = [(-75.7, 3.3), (-74.4, 3.3), (-75.7, 4.9), (-74.4, 4.9)]


def frp_rows(now, days):
    out, ok, err = {}, 0, 0
    for d in range(days - 1, -1, -1):
        dia = (now - timedelta(days=d)).strftime("%Y-%m-%d")
        for sat in FRP_SATS:
            for lon, lat in FRP_CIRC:
                url = f"{FIRMS_ID}GOES_NRT/{sat}/{dia}..{dia}/{lon},{lat},1"
                try:
                    txt = get(url, timeout=90, tries=2).decode("utf-8", "replace").strip().splitlines()
                    ok += 1
                except Exception as e:  # noqa: BLE001
                    err += 1
                    print(f"  {sat} {dia} ({lon},{lat}): {e}", file=sys.stderr)
                    continue
                if not txt:
                    continue
                h = txt[0].split(",")
                ix = {k: h.index(k) for k in ("latitude", "longitude", "acquire_time", "satellite", "confidence", "frp") if k in h}
                if len(ix) < 4:
                    print(f"  {sat} {dia}: respuesta inesperada {txt[0][:120]}", file=sys.stderr)
                    continue
                for line in txt[1:]:
                    c = line.split(",")
                    try:
                        s = c[ix["satellite"]] if "satellite" in ix else sat
                        if s not in FRP_SATS:
                            continue
                        la, lo = float(c[ix["latitude"]]), float(c[ix["longitude"]])
                        if not inside(la, lo):
                            continue
                        t = datetime.strptime(c[ix["acquire_time"]][:16], "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
                        cf = c[ix["confidence"]] if "confidence" in ix else ""
                        fr = float(c[ix["frp"]]) if "frp" in ix and c[ix["frp"]] not in ("", "n/a") else None
                        r = [round(la, 4), round(lo, 4), tmin(t), s, int(round(float(cf))) if cf.replace(".", "", 1).isdigit() else None,
                             round(fr, 1) if fr is not None and fr >= 0 else None, ""]
                        out[(r[0], r[1], r[2], r[3])] = r
                    except (ValueError, IndexError):
                        continue
    print(f"GOES FRP-PIXEL (KCL/IPMA): {len(out)} detecciones, {ok} consultas bien, {err} fallidas")
    return list(out.values()), ok


def main():
    prev_path, out_path = sys.argv[1], sys.argv[2]
    try:
        prev = json.load(open(prev_path))
    except Exception:  # noqa: BLE001
        prev = {}
    now = datetime.now(timezone.utc)
    cutoff = tmin(now - timedelta(days=KEEP_DAYS))

    polar, ok = firms_rows()
    # a FIRMS file that failed this run keeps the detections of the previous run for that satellite; with the small
    # 24 h files (FIRMS_PERIODO=24h) every earlier detection is kept too (NRT detections are not withdrawn)
    fam = lambda s: "MODIS" if s.startswith("MODIS") else s  # noqa: E731
    keep_all = os.environ.get("FIRMS_PERIODO") == "24h"
    kept_polar = [r for r in prev.get("f", []) if r[3] not in GOES_BUCKETS and (keep_all or fam(r[3]) not in ok)]

    # a changed area (BBOX) reads the GOES images again from GOES_BACKFILL_H back: images already read used the old area
    same = prev.get("goes_v") == 3 and prev.get("bbox") == list(BBOX)   # goes_v 3: area east to -73.8 + GOES-18
    goes_new, goes_old, n_files = [], [], 0
    goes_last, g18_last = prev.get("goes_ult"), prev.get("goes18_ult")
    for sat, k_prev in (("G19", "goes_ult"), ("G18", "goes18_ult")):
        try:
            rows, last, n = goes_rows(prev.get(k_prev) if same else None, now, sat)
            goes_new += rows; n_files += n
            if sat == "G19": goes_last = last
            else: g18_last = last
            goes_old += [r for r in prev.get("f", []) if r[3] == sat] if same else []
        except Exception as e:  # noqa: BLE001
            print(f"{sat}: {e}", file=sys.stderr)
            goes_old += [r for r in prev.get("f", []) if r[3] == sat]

    # KCL/IPMA FRP-PIXEL: 7 days the first time, then the last 2 days each run; rows already read are kept
    frp_first = prev.get("frp_v") != 1
    try:
        frp_new, frp_ok = frp_rows(now, 7 if frp_first else 2)
    except Exception as e:  # noqa: BLE001
        print(f"FRP-PIXEL: {e}", file=sys.stderr)
        frp_new, frp_ok = [], 0
    frp_old = [r for r in prev.get("f", []) if r[3] in FRP_SATS]
    kept_polar = [r for r in kept_polar if r[3] not in FRP_SATS]

    rows = [r for r in polar + kept_polar + goes_old + goes_new + frp_old + frp_new if r[2] >= cutoff]
    seen, uniq = set(), []
    for r in sorted(rows, key=lambda r: (r[2], r[3], r[0], r[1])):
        k = (r[0], r[1], r[2], r[3])
        if k not in seen:
            seen.add(k)
            uniq.append(r)
    if not ok and not n_files and prev:
        print("Nada nuevo: FIRMS y GOES fallaron.", file=sys.stderr)
    data = {"gen": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "bbox": list(BBOX), "goes_ult": goes_last, "goes18_ult": g18_last, "goes_v": 3, "frp_v": 1 if (frp_ok or not frp_first) else 0,
            "fuentes": {"firms": ok, "goes_archivos": n_files, "goes_frp_consultas": frp_ok, "goes_hasta": key_time(goes_last).strftime("%Y-%m-%dT%H:%M:%SZ") if goes_last else None}, "tle": tles(prev), "f": uniq}
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "w") as fh:
        json.dump(data, fh, separators=(",", ":"), ensure_ascii=False)
    by = {}
    for r in uniq:
        by[r[3]] = by.get(r[3], 0) + 1
    print(f"{len(uniq)} focos en 7 días: {by}")


if __name__ == "__main__":
    main()
