#!/usr/bin/env python3
"""Writes data/pronosticos-rejillas.json: the centres of each model's own grid cells that touch the Tolima, for the
🔮 Pronósticos map (tools/pronosticos.py asks exactly these places, so nothing is asked twice or skipped).
Only needs to run again when a model changes its grid.   python3 tools/pronosticos_rejillas.py

- ecmwf: O1280 octahedral grid (row r from the pole has 16 + 4r points), rows 0.0702983° apart
- ukmo: 0.140625° x 0.09375°        - gfs: 0.1171875° x 0.117149°        - r025: 0.25° (all the ensembles)
- wrf: IDEAM's 249 x 249 Mercator grid, 0.0903° wide, corner at 15.7489, -85.38615 (see celda_wrf in tools/pronosticos.py)
- icon: icosahedral, no formula: Open-Meteo is asked on a dense mesh and the cells it answers with are kept
"""
import json, math, os, urllib.parse, urllib.request
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
GEO = json.load(open(os.path.join(RAIZ, "data/municipios-tolima.json"), encoding="utf8"))["geo"]
ANILLOS = [r for f in GEO["features"] for p in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]) for r in p[:1]]
VERT = [(y, x) for r in ANILLOS for x, y in r]
CAJA = (2.7, 5.5, -76.3, -74.3)


def dentro(la, lo):
    for r in ANILLOS:
        ok = False
        for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
            if (y1 > la) != (y2 > la) and lo < (x2 - x1) * (la - y1) / (y2 - y1) + x1:
                ok = not ok
        if ok:
            return True
    return False


def toca(la, lo, dla, dlo):
    """the cell centred there (half sizes dla, dlo) has some of the Tolima inside"""
    return any(dentro(la + i * dla, lo + j * dlo) for i in (-.9, -.45, 0, .45, .9) for j in (-.9, -.45, 0, .45, .9)) or \
        any(abs(y - la) <= dla and abs(x - lo) <= dlo for y, x in VERT)


def regular(dla, dlo, la0=0.0, lo0=0.0):
    s, n, w, e = CAJA
    return [(la0 + i * dla, lo0 + j * dlo) for i in range(math.floor((s - la0) / dla), math.ceil((n - la0) / dla))
            for j in range(math.floor((w - lo0) / dlo), math.ceil((e - lo0) / dlo)) if toca(la0 + i * dla, lo0 + j * dlo, dla / 2, dlo / 2)]


def octaedrica(n=1280):
    paso, out = 0.0702983, []
    for r in range(n - 90, n):
        la = (n - r) * paso + paso / 2
        dlo = 360 / (16 + 4 * r)
        if CAJA[0] < la < CAJA[1]:
            out += [(la, j * dlo) for j in range(int(CAJA[2] / dlo) - 1, int(CAJA[3] / dlo) + 1) if toca(la, j * dlo, paso / 2, dlo / 2)]
    return out


def mercator(la0, lo0, d):
    """cells of a Mercator grid with its north-west corner there"""
    m, inv = lambda g: math.degrees(math.asinh(math.tan(math.radians(g)))), lambda y: math.degrees(math.atan(math.sinh(math.radians(y))))
    s, n, w, e = CAJA
    las = [inv(m(la0) - (i + .5) * d) for i in range(int((m(la0) - m(n)) / d), int((m(la0) - m(s)) / d) + 1)]
    return [(la, lo0 + (j + .5) * d) for la in las for j in range(int((w - lo0) / d), int((e - lo0) / d) + 1) if toca(la, lo0 + (j + .5) * d, d / 2, d / 2)]


def preguntada(modelo, paso=0.07):
    pts = [p for p in regular(paso, paso)]
    out = set()
    for i in range(0, len(pts), 100):
        g = pts[i:i + 100]
        q = urllib.parse.urlencode({"latitude": ",".join(f"{a:.3f}" for a, _ in g), "longitude": ",".join(f"{b:.3f}" for _, b in g),
                                    "hourly": "precipitation", "forecast_hours": 1, "models": modelo, "cell_selection": "nearest"}, safe=",")
        out |= {(x["latitude"], x["longitude"]) for x in json.load(urllib.request.urlopen("https://api.open-meteo.com/v1/forecast?" + q, timeout=60))}
    return sorted(out)


if __name__ == "__main__":
    d = {"ecmwf9": octaedrica(), "ukmo": regular(.09375, .140625), "gfs": regular(.117149, .1171875, 4.0416565 - 34 * .117149), "icon": preguntada("icon_global"), "r025": regular(.25, .25),
         "wrf": mercator(15.7489, -85.38615, .0903)}
    json.dump({k: [[round(a, 4), round(b, 4)] for a, b in v] for k, v in d.items()}, open(os.path.join(RAIZ, "data/pronosticos-rejillas.json"), "w"), separators=(",", ":"))
    print({k: len(v) for k, v in d.items()})
