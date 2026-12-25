#!/usr/bin/env python3
"""Hora por hora (tablero): the hourly forecast of IDEAM's own model, WRF 10 km, for the 47 towns of the Tolima. Run by
.github/workflows/pronosticos.yml; writes horas-ideam.json on the branch datos-pronosticos, which hora-a-hora.js reads.

IDEAM publishes one run a day (00 UTC, 19:00 in Colombia the day before) as GeoTIFFs with 168 hours from 00:00 of the date in the name.
Each town takes the grid cell it is in. Only the temperature is changed: a cell is the mean of about 100 km2, in the mountains often
hundreds of metres higher or lower than the town, so 0.65 °C are added or taken away per 100 m of difference. Against 19 IDEAM
stations (16 to 22 December 2026) that takes the mean error from 2.7 to 2.0 °C.

The rain of the same run is also saved cell by cell over the Tolima (lluvia-ideam.json): the forecast map of the Visor de lluvia 3D
(visor-lluvia.js).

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


def mapa(dia, bajar=bajar):
    """rain of every cell of the model over the Tolima: d = uint16 in tenths of mm (65535 = no data), hour by hour, rows from the north.
    Hour k starts at t0 + k (IDEAM's file hh is the rain of the hour that ends at hh). lat: edges of the rows, which are Mercator rows"""
    o, s, e, n = CAJA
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


def main(carpeta):
    guardar_mapa(carpeta)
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


def guardar_mapa(carpeta):
    ruta, hoy = os.path.join(carpeta, "lluvia-ideam.json"), dt.datetime.now(P.CO).date()
    viejo = P.leer(ruta, {})
    tengo = viejo.get("corrida", "") if viejo.get("horas") == HORAS_MAPA else ""
    for dia in (hoy, hoy - dt.timedelta(days=1)):
        if tengo >= dia.isoformat():
            print(f"Mapa de lluvia: ya está la corrida del {tengo}"); return
        try:
            P.escribir(ruta, mapa(dia)); print(f"Mapa de lluvia: corrida del {dia}"); return
        except (OSError, zipfile.BadZipFile, RuntimeError) as e:
            print(f"Mapa de lluvia, corrida del {dia}: {e}")
    print("::warning::Mapa de lluvia: no hay corrida nueva del WRF del IDEAM")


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
