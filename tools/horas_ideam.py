#!/usr/bin/env python3
"""Hora por hora (tablero): the hourly forecast of IDEAM's own model, WRF 10 km, for the 47 towns of the Tolima. Run by
.github/workflows/pronosticos.yml; writes horas-ideam.json on the branch datos-pronosticos, which hora-a-hora.js reads.

IDEAM publishes one run a day (00 UTC, 19:00 in Colombia the day before) as GeoTIFFs with 168 hours from 00:00 of the date in the name.
Each town takes the grid cell it is in. Only the temperature is changed: a cell is the mean of about 100 km2, in the mountains often
hundreds of metres higher or lower than the town, so 0.65 °C are added or taken away per 100 m of difference. Against 19 IDEAM
stations (16 to 22 December 2026) that takes the mean error from 2.7 to 2.0 °C.

The rain of the same run is also saved cell by cell over the Tolima (lluvia-ideam.json): the forecast map of the Visor de lluvia 3D
(visor-lluvia.js). And, for the whole country, the rain of each municipio by day (lluvia-ideam-municipios.json: situacion.js).

    python3 tools/horas_ideam.py DIR            downloads the run of today, or the one of yesterday if DIR has nothing newer
    python3 tools/horas_ideam.py --lugares      measures the heights of data/horas-ideam-lugares.json again (needs numpy and pillow)
"""
import base64, datetime as dt, io, json, math, os, struct, sys, urllib.request, zipfile
import pronosticos as P

URL = "https://bart.ideam.gov.co/wrfideam/new_modelo/WRF00COLOMBIA/tif/geoTIFF%shorario%s00Z.zip"
VARS = {"t": ("temp", "TEMP1H"), "mm": ("prec", "PREC1H"), "h": ("humedad", "RH1H"), "c": ("nubosidad", "NUBOSIDAD1H"),
        "v": ("viento", "VIENTO1H"), "u": ("UH", "U1H"), "w": ("VH", "V1H")}
HORAS, GRADO = 168, .0065                         # °C per metre
LUGARES = os.path.join(P.RAIZ, "data/horas-ideam-lugares.json")      # {town: [lat, lon, height, mean height of its cell]}
CAJA_COL = (-79.1, -4.3, -66.8, 12.6)            # the mainland of Colombia
CAJA, HORAS_MAPA = (-76.3, 2.7, -73.8, 5.5), 167      # west, south, east, north and hours of the rain map
X0, Y0, D = -85.38615, 15.7489, .0903             # corner and cell of the grid; checked against every download


def bajar(que, dia):
    req = urllib.request.Request(URL % (que, dia.strftime("%d%m%Y")), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return zipfile.ZipFile(io.BytesIO(r.read()))


def corrida(dia, lugares, bajar=bajar):
    """{variable: [168 lists, one value per town]}; an hour that IDEAM did not include is None"""
    out = {}
    for k, (que, nombre) in VARS.items():
        z, hay = bajar(que, dia), 0
        out[k] = []
        for h in range(HORAS):
            try:
                b = z.read(f"{nombre}_{dia:%d%m%Y}_fcst_DIA{h // 24 + 1}{h % 24:02d}HLC.tif")
            except KeyError:
                out[k].append([None] * len(lugares)); continue
            w, _, x0, y0, dx, _, v = P.leer_tif(b)
            if max(abs(x0 - X0), abs(y0 - Y0), abs(dx - D)) > 1e-4:
                raise RuntimeError("el IDEAM cambió la malla del WRF: hay que volver a hacer data/horas-ideam-lugares.json")
            fila = []
            for la, lo, *_ in lugares:
                i, j = P.celda_wrf(la, lo, x0, y0, dx)
                x = v[i * w + j]
                fila.append(x if -100 < x < 1000 else None)      # GrADS writes a huge number where there is no data
            out[k].append(fila); hay += 1
        if hay < HORAS / 2:
            raise RuntimeError(f"{que}: solo {hay} horas")
    return out


def armar(dia, lug, r):
    def red(x, n=0):
        return None if x is None else round(x, n) if n else round(x)
    mun = {}
    for k, (n, (_, _, alto, celda)) in enumerate(lug.items()):
        s = {q: [f[k] for f in r[q]] for q in r}
        mun[n] = {
            "t": [red(None if x is None else x + (celda - alto) * GRADO, 1) for x in s["t"]],
            # IDEAM's value is the rain of the hour that ends at hh; here, of the hour that starts, so the last one is unknown
            "mm": [red(None if x is None else max(0.0, x), 1) for x in s["mm"][1:]] + [None],
            "h": [red(None if x is None else min(100, max(0, x))) for x in s["h"]],
            "c": [red(None if x is None else min(100, max(0, x))) for x in s["c"]],
            "v": [red(None if x is None else x * 3.6) for x in s["v"]],
            # where the wind comes from
            "d": [None if a is None or b is None else round(math.degrees(math.atan2(-a, -b))) % 360 for a, b in zip(s["u"], s["w"])],
        }
    return {"corrida": dia.isoformat(), "t0": int(dt.datetime.combine(dia, dt.time(0), P.CO).timestamp()), "mun": mun}


def mapa(dia, bajar=bajar, caja=CAJA):
    """rain of every cell of the model over the Tolima: d = uint16 in tenths of mm (65535 = no data), hour by hour, rows from the north.
    Hour k starts at t0 + k (IDEAM's file hh is the rain of the hour that ends at hh). lat: edges of the rows, which are Mercator rows"""
    o, s, e, n = caja
    (i0, j0), (i1, j1) = P.celda_wrf(n, o, X0, Y0, D), P.celda_wrf(s, e, X0, Y0, D)
    ny, nx, z, d, hay = i1 - i0 + 1, j1 - j0 + 1, bajar("prec", dia), [], 0
    for h in range(1, HORAS_MAPA + 1):
        try:
            b = z.read(f"PREC1H_{dia:%d%m%Y}_fcst_DIA{h // 24 + 1}{h % 24:02d}HLC.tif")
        except KeyError:
            d += [65535] * (nx * ny); continue
        w, _, x0, y0, dx, _, v = P.leer_tif(b)
        if max(abs(x0 - X0), abs(y0 - Y0), abs(dx - D)) > 1e-4:
            raise RuntimeError("el IDEAM cambió la malla del WRF")
        d += [min(65534, max(0, round(x * 10))) if -100 < x < 1000 else 65535 for i in range(i0, i1 + 1) for x in v[i * w + j0:i * w + j1 + 1]]
        hay += 1
    if hay < HORAS_MAPA / 2:
        raise RuntimeError(f"mapa de lluvia: solo {hay} horas")
    m = math.degrees(math.asinh(math.tan(math.radians(Y0))))
    return {"corrida": dia.isoformat(), "t0": int(dt.datetime.combine(dia, dt.time(0), P.CO).timestamp()), "horas": HORAS_MAPA, "nx": nx, "ny": ny,
            "lon": [round(X0 + (j0 + j) * D, 5) for j in range(nx + 1)],
            "lat": [round(math.degrees(math.atan(math.sinh(math.radians(m - (i0 + i) * D)))), 5) for i in range(ny + 1)],
            "d": base64.b64encode(struct.pack(f"<{len(d)}H", *d)).decode()}


def dentro(x, y, polis):
    c = False
    for r in (r for p in polis for r in p):
        for (x1, y1), (x2, y2) in zip(r, r[1:]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
    return c


def municipios(dia, bajar=bajar):
    """rain of each rain day (07:00 to 07:00) in every municipio of Colombia: mean and highest of the cells whose centre is inside it, or
    the cell of the town if there is none. {code: [mean, highest, mean, highest…]}; a day with a missing hour is None"""
    g = json.load(open(os.path.join(P.RAIZ, "data/colombia-municipios.json"), encoding="utf8"))["features"]
    m = mapa(dia, bajar, CAJA_COL); nx, ny, lon, lat = m["nx"], m["ny"], m["lon"], m["lat"]
    v = struct.unpack(f"<{nx * ny * m['horas']}H", base64.b64decode(m["d"])); dias = (m["horas"] - 7) // 24
    suma = []
    for k in range(dias):
        h = [v[t * nx * ny:(t + 1) * nx * ny] for t in range(7 + 24 * k, 31 + 24 * k)]
        suma.append([None if 65535 in c else sum(c) / 10 for c in zip(*h)])
    out = {}
    for f in g:
        q = f["geometry"]["coordinates"]; q = [q] if f["geometry"]["type"] == "Polygon" else q
        xs, ys = [x for p in q for x, _ in p[0]], [y for p in q for _, y in p[0]]
        c = [i * nx + j for i in range(ny) if min(ys) < (la := (lat[i] + lat[i + 1]) / 2) < max(ys)
             for j in range(nx) if min(xs) < (lo := (lon[j] + lon[j + 1]) / 2) < max(xs) and dentro(lo, la, q)]
        if not c:
            a = f["properties"]; i = next((i for i in range(ny) if lat[i] >= a["la"] > lat[i + 1]), None); j = int((a["lo"] - lon[0]) / D)
            if i is None or not 0 <= j < nx:
                continue                                  # San Andrés is outside the box
            c = [i * nx + j]
        fila = []
        for s in suma:
            w = [s[k] for k in c if s[k] is not None]
            fila += [round(sum(w) / len(w), 1), round(max(w), 1)] if w else [None, None]
        out[f["properties"]["c"]] = fila
    return {"corrida": m["corrida"], "dia0": dia.isoformat(), "dias": dias, "mun": out}


def main(carpeta):
    guardar_mapa(carpeta)
    try:
        guardar_mapa(carpeta, "lluvia-ideam-municipios.json", municipios, "Lluvia por municipio, Colombia")
    except Exception as e:                                # the tablero's hours below must not wait for it
        print(f"::warning::Lluvia por municipio, Colombia: {e!r}")
    ruta, hoy = os.path.join(carpeta, "horas-ideam.json"), dt.datetime.now(P.CO).date()
    tengo = P.leer(ruta, {}).get("corrida", "")
    lug = json.load(open(LUGARES, encoding="utf8"))
    for dia in (hoy, hoy - dt.timedelta(days=1)):
        if tengo >= dia.isoformat():
            print(f"Hora por hora: ya está la corrida del {tengo}"); return 0
        try:
            P.escribir(ruta, armar(dia, lug, corrida(dia, list(lug.values()))))
            print(f"Hora por hora: corrida del {dia}, {len(lug)} cabeceras"); return 0
        except (OSError, zipfile.BadZipFile, RuntimeError) as e:
            print(f"Hora por hora, corrida del {dia}: {e}")
    print("::warning::Hora por hora: no hay corrida nueva del WRF del IDEAM")
    return 0


def guardar_mapa(carpeta, archivo="lluvia-ideam.json", hacer=mapa, que="Mapa de lluvia"):
    ruta, hoy = os.path.join(carpeta, archivo), dt.datetime.now(P.CO).date()
    viejo = P.leer(ruta, {})
    tengo = viejo.get("corrida", "") if viejo.get("horas", HORAS_MAPA) == HORAS_MAPA else ""
    for dia in (hoy, hoy - dt.timedelta(days=1)):
        if tengo >= dia.isoformat():
            print(f"{que}: ya está la corrida del {tengo}"); return
        try:
            P.escribir(ruta, hacer(dia)); print(f"{que}: corrida del {dia}"); return
        except (OSError, zipfile.BadZipFile, RuntimeError) as e:
            print(f"{que}, corrida del {dia}: {e}")
    print(f"::warning::{que}: no hay corrida nueva del WRF del IDEAM")


def lugares():
    import numpy as np
    from PIL import Image
    tejas = {}
    def alto(la, lo, z):
        n, s = 2 ** z * 256, math.sin(math.radians(la))
        x, y = int((lo + 180) / 360 * n), int((.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)
        k = (z, x >> 8, y >> 8)
        if k not in tejas:
            a = np.asarray(Image.open(os.path.join(P.RAIZ, "data/relieve/%d/%d/%d.webp" % k)).convert("RGB")).astype(float)
            tejas[k] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        return tejas[k][y & 255, x & 255]
    m, inv = lambda g: math.degrees(math.asinh(math.tan(math.radians(g)))), lambda y: math.degrees(math.atan(math.sinh(math.radians(y))))
    out = json.load(open(LUGARES, encoding="utf8"))       # town centres: DANE, Divipola (datos.gov.co gdxc-w37w, December 2024)
    for n, (la, lo, *_) in out.items():
        i, j = P.celda_wrf(la, lo, X0, Y0, D)
        c = [alto(inv(m(Y0) - (i + (a + .5) / 20) * D), X0 + (j + (b + .5) / 20) * D, 10) for a in range(20) for b in range(20)]
        out[n] = [la, lo, round(alto(la, lo, 13)), round(sum(c) / len(c))]
    return out


if __name__ == "__main__":
    if sys.argv[1] == "--lugares":
        d = lugares()
        json.dump(d, open(LUGARES, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print(len(d))
    else:
        sys.exit(main(sys.argv[1]))
