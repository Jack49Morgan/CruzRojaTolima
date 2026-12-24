#!/usr/bin/env python3
"""Pronósticos (pronosticos.html): saves what each forecast model says for the Tolima and compares it with the rain the
IDEAM stations measured. Run by .github/workflows/pronosticos.yml; the results live on the branch datos-pronosticos:

  pronosticos.json  latest forecast per model for 7 rain days: per municipio, and on the model's own grid cells over the Tolima
                    (centres in data/pronosticos-rejillas.json, made by tools/pronosticos_rejillas.py)
  historia.json     one entry per rain day: the forecasts saved BEFORE it (1, 2 and 3 days ahead), IDEAM's, and the measured rain

Rain day = 07:00 to 07:00 the next day, Colombia time (12 to 12 UTC): IDEAM's forecast day, and it fits the 6-hour steps
of the AI models. A day is named after the date it starts.

Nothing is modelled here. The rain of a model is the mean of its ensemble members, and a probability is the share of
members at or above a threshold. Sources: Open-Meteo (CC BY 4.0), IDEAM OSPA 24 h grid, datos.gov.co.

Usage: python3 tools/pronosticos.py DIR [--forzar]     (DIR holds the two files; missing = start from zero)
"""
import array, datetime as dt, io, json, math, os, re, struct, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ENS = "https://ensemble-api.open-meteo.com/v1/ensemble"
OM = "https://api.open-meteo.com/v1/forecast"
SODA = "https://www.datos.gov.co/resource/"
# hourly rain of IDEAM's WRF, 00 UTC run (19:00 of the day before), uploaded in the morning: one GeoTIFF per hour, 7 days from 00:00
WRF = "https://bart.ideam.gov.co/wrfideam/new_modelo/WRF00COLOMBIA/tif/geoTIFFprechorario%s00Z.zip"
IDF = "https://visualizador.ideam.gov.co/gisserver/rest/services/StoryMaps_IDA/Pronostico_24_horas/MapServer"
# the portal item gives the publication time; IDEAM republishes it under new ids, so it is found by the service it points to
IDF_BUSCAR = "https://visualizador.ideam.gov.co/portal/sharing/rest/search?f=json&num=20&q=Pronostico_24_horas"
# id in our files -> (address, models= parameter, members expected)
MODELOS = {                                       # ... , grid in data/pronosticos-rejillas.json)
    "tablero": (OM, None, 1, None),               # the forecast the tablero shows today (Open-Meteo best match)
    "ecmwf9": (OM, "ecmwf_ifs", 1, "ecmwf9"),     # single forecasts on finer grids, 9 to 13 km
    "ukmo": (OM, "ukmo_global_deterministic_10km", 1, "ukmo"),
    "icon": (OM, "icon_global", 1, "icon"),
    "gfs": (OM, "gfs_global", 1, "gfs"),
    "wrf": (WRF, None, 1, "wrf"),                 # IDEAM's own model, 10 km, from its public folder
    "aifs": (ENS, "ecmwf_aifs025_ensemble", 51, "r025"),
    "wn2": (ENS, "google_weathernext2_ensemble", 64, "r025"),
    "aigefs": (ENS, "ncep_aigefs025", 31, "r025"),
    "ifs": (ENS, "ecmwf_ifs025_ensemble", 51, "r025"),
}
UMBRALES = [1, 10, 30, 50]                        # mm in a rain day
DIAS, PLAZOS = 7, [1, 2, 3]
MANANA = (4, 10)                                  # local hours in which a run counts as "the forecast of the morning"
MIN_LECTURAS = 130                                # of 144 ten-minute readings; fewer = the station's day is not used
MAX_10MIN = 60                                    # mm in 10 min; above it is a sensor error
LUGARES_MIN = 420                                 # Open-Meteo allows 600 places a minute (10 members count as one more)
CO = dt.timezone(dt.timedelta(hours=-5))


def get_json(url, intentos=4, espera=65, timeout=120):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read()[:300].decode("utf8", "replace")
            # a daily or hourly limit does not clear by waiting here: the next scheduled run tries again
            if e.code not in (429, 500, 502, 503, 504) or i == intentos - 1 or "Daily" in msg or "Hourly" in msg:
                raise RuntimeError(f"HTTP {e.code}: {msg}") from None
            print(f"  HTTP {e.code}, se reintenta: {msg[:120]}", flush=True)
            time.sleep(espera if e.code == 429 else 10 * (i + 1))      # Open-Meteo limits per minute
        except (urllib.error.URLError, TimeoutError, ValueError, ConnectionError) as e:
            if i == intentos - 1:
                raise RuntimeError(str(e)) from None
            time.sleep(10 * (i + 1))


def inicio(dia):
    """first instant of a rain day (date) in unix time"""
    return int(dt.datetime.combine(dia, dt.time(7), CO).timestamp())


def resumen(miembros):
    """[mean, p10, p90, share of members >= each threshold (%)...] of the members' totals in mm"""
    v = sorted(miembros)
    q = lambda p: v[min(len(v) - 1, max(0, round(p * (len(v) - 1))))]
    return [round(sum(v) / len(v), 1), round(q(.1), 1), round(q(.9), 1)] + [round(100 * sum(x >= u for x in v) / len(v)) for u in UMBRALES]


def dias_de(h, d0):
    """hourly answer of one place -> list of DIAS summaries (None where the model has no complete data).
    Each hour's value is the rain of the hour that ends then, so a day adds the hours after 07:00 up to 07:00."""
    series = [v for k, v in h.items() if k == "precipitation" or k.startswith("precipitation_member")]
    t = h["time"]
    out = []
    for i in range(DIAS):
        a = inicio(d0 + dt.timedelta(days=i))
        idx = [k for k, x in enumerate(t) if a < x <= a + 86400]
        tot = [sum(s[k] for k in idx) for s in series if len(idx) == 24 and all(s[k] is not None for k in idx)]
        out.append(resumen(tot) if tot else None)
    return out, len(series)


def bloques(h, d0):
    """hourly answer of one place in a single forecast -> rain of each 6-hour block (7-13, 13-19, 19-1, 1-7), 4 per rain day"""
    por = dict(zip(h["time"], h["precipitation"]))
    a, out = inicio(d0), []
    for b in range(DIAS * 4):
        v = [por.get(a + (b * 6 + k) * 3600) for k in range(1, 7)]
        out.append(None if None in v else round(sum(v), 1))
    return out


def nubes(h, d0):
    """mean cloud cover (%) between 07:00 and 18:00 of each rain day"""
    por = dict(zip(h["time"], h.get("cloud_cover") or []))
    out = []
    for i in range(DIAS):
        v = [por.get(inicio(d0 + dt.timedelta(days=i)) + k * 3600) for k in range(12)]
        out.append(None if None in v else round(sum(v) / 12))
    return out


def tormentas(h, d0):
    """hours with thunderstorm (WMO weather code 95 to 99) in each rain day; None where the model does not say. ICON gives the code
    itself; for the other fine models Open-Meteo derives it from CAPE and rain"""
    por = dict(zip(h["time"], h.get("weather_code") or []))
    out = []
    for i in range(DIAS):
        v = [por.get(inicio(d0 + dt.timedelta(days=i)) + k * 3600) for k in range(24)]
        out.append(None if v.count(None) > 2 else sum(x is not None and x >= 95 for x in v))
    return out


def cercana(p, celdas):
    """index of the cell centre nearest to a point"""
    c = math.cos(math.radians(p[0]))
    return min(range(len(celdas)), key=lambda i: (celdas[i][0] - p[0]) ** 2 + ((celdas[i][1] - p[1]) * c) ** 2)


def pronostico(modelo, puntos, d0, celdas=None):
    """(DIAS summaries per point, members, per-point clouds, per-point thunderstorm hours, values per grid cell). With a grid, only its cells are asked:
    a point takes the cell it falls in"""
    base, mid, esperado, _ = MODELOS[modelo]
    lugares = celdas or puntos
    r = pedir_wrf(lugares, d0) if modelo == "wrf" else pedir(base, mid, lugares, max(1.0, esperado / 10))
    res = [dias_de(h, d0) for h in r]
    if not any(d for ds, _ in res for d in ds):
        raise RuntimeError("la respuesta no trae lluvia")
    n = res[0][1]
    nub, tor = [nubes(h, d0) for h in r], [tormentas(h, d0) for h in r]
    de = [cercana(p, celdas) for p in puntos] if celdas else range(len(puntos))
    cel = [bloques(h, d0) if esperado == 1 else ds for h, (ds, _) in zip(r, res)] if celdas else None
    return [res[i][0] for i in de], n, [nub[i] for i in de], [tor[i] for i in de], cel


def leer_tif(b):
    """(width, height, corner lon, corner lat, dx, dy, values) of IDEAM's plain float32 GeoTIFF"""
    e = "<" if b[:2] == b"II" else ">"
    o = struct.unpack(e + "I", b[4:8])[0]
    t, tam = {}, {3: (2, "H"), 4: (4, "I"), 12: (8, "d")}
    for i in range(struct.unpack(e + "H", b[o:o + 2])[0]):
        tag, tipo, c, v = struct.unpack(e + "HHI4s", b[o + 2 + 12 * i:o + 14 + 12 * i])
        if tipo in tam:
            n = tam[tipo][0] * c
            t[tag] = struct.unpack(e + tam[tipo][1] * c, v[:n] if n <= 4 else b[struct.unpack(e + "I", v)[0]:][:n])
    if t.get(259, (1,))[0] != 1 or t[258][0] != 32 or t[277][0] != 1:
        raise RuntimeError("el GeoTIFF del WRF cambió de formato")
    val = array.array("f", b"".join(b[a:a + n] for a, n in zip(t[273], t[279])))
    if (e == "<") != (sys.byteorder == "little"):
        val.byteswap()
    return t[256][0], t[257][0], t[33922][3], t[33922][4], t[33550][0], t[33550][1], val


def celda_wrf(la, lo, x0, y0, dx):
    """(row, column) of IDEAM's WRF grid that covers a point. The GeoTIFFs say the rows are 0.0894° apart, but they are the rows of a
    Mercator grid as wide as they are high, which is what WRF runs on: 249 rows fit exactly between the two edges that way. Read as
    written, the Tolima is one row (10 km) out of place. Checked in December 2026: the correlation between WRF's temperature and the
    height of the ground goes from -0.94 to -0.98, and the error against 19 stations goes down"""
    m = lambda g: math.degrees(math.asinh(math.tan(math.radians(g))))
    return int((m(y0) - m(la)) / dx), int((lo - x0) / dx)


def pedir_wrf(lugares, d0):
    """IDEAM's WRF as if it were an hourly answer per place. In file DIA<d><hh> the value is the rain of the hour that ends at hh
    (checked: adding hours 08 to 06 gives exactly IDEAM's own 24-hour files)"""
    req = urllib.request.Request(WRF % d0.strftime("%d%m%Y"), headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            z = zipfile.ZipFile(io.BytesIO(r.read()))
    except (OSError, zipfile.BadZipFile) as e:
        raise RuntimeError(f"no se pudo bajar: {e}") from None
    t0 = int(dt.datetime.combine(d0, dt.time(0), CO).timestamp())
    out = [{"time": [], "precipitation": []} for _ in lugares]
    for h in range(7 * 24):
        try:
            b = z.read(f"PREC1H_{d0:%d%m%Y}_fcst_DIA{h // 24 + 1}{h % 24:02d}HLC.tif")
        except KeyError:
            continue                                                   # a missing hour leaves its rain day without data
        w, _, x0, y0, dx, _, v = leer_tif(b)
        for (la, lo), o in zip(lugares, out):
            i, j = celda_wrf(la, lo, x0, y0, dx)
            o["time"].append(t0 + h * 3600)
            o["precipitation"].append(max(0.0, v[i * w + j]))
    return out


def pedir(base, mid, lugares, peso):
    """hourly answers of Open-Meteo for each place, at the pace it allows. past_days: after 19:00 in Colombia it is already
    tomorrow in UTC, and the rain day under way would be missing"""
    out, paso = [], min(100, int(300 / peso))
    for i in range(0, len(lugares), paso):
        g = lugares[i:i + paso]
        q = {"latitude": ",".join(f"{p[0]:.4f}" for p in g), "longitude": ",".join(f"{p[1]:.4f}" for p in g),
             "hourly": "precipitation" + (",cloud_cover,weather_code" if peso == 1 else ""), "past_days": 1, "forecast_days": DIAS + 1, "timezone": "GMT", "timeformat": "unixtime"}
        if mid:                                    # the tablero's forecast keeps Open-Meteo's own choice of cell, as the tablero does
            q.update(models=mid, cell_selection="nearest")
        t0 = time.time()
        r = get_json(base + "?" + urllib.parse.urlencode(q, safe=","))
        r = r if isinstance(r, list) else [r]
        if len(r) != len(g):
            raise RuntimeError(f"{len(r)} lugares en la respuesta, se pidieron {len(g)}")
        out += [x["hourly"] for x in r]
        time.sleep(max(0, len(g) * peso * 60 / LUGARES_MIN - (time.time() - t0)))
    return out


def lluvia_medida(dia):
    """{station: {n, mun, lat, lon, mm, k}} of a rain day, adding IDEAM's 10-minute readings (history + current day)"""
    a = dt.datetime.combine(dia, dt.time(7))
    cond = ("departamento in('Tolima','TOLIMA') AND fechaobservacion>'%s' AND fechaobservacion<='%s'"
            % (a.isoformat(), (a + dt.timedelta(days=1)).isoformat()))
    campos = "codigoestacion,nombreestacion,municipio,latitud,longitud,fechaobservacion,valorobservado"
    est, vistas = {}, set()
    for conj, extra in (("s54a-sgyg", ""), ("57sv-p2fu", " AND codigosensor='0240'")):
        filas = get_json(SODA + conj + ".json?" + urllib.parse.urlencode({"$select": campos, "$where": cond + extra, "$limit": 50000}), espera=20)
        for f in filas:
            c, t = f["codigoestacion"].lstrip("0"), f["fechaobservacion"]
            try:
                v, la, lo = float(f["valorobservado"]), float(f["latitud"]), float(f["longitud"])
            except (KeyError, ValueError):
                continue
            if (c, t) in vistas or not 0 <= v <= MAX_10MIN:
                continue
            vistas.add((c, t))
            e = est.setdefault(c, {"n": re.sub(r"\s*-\s*AUT\s*$", "", " ".join(f["nombreestacion"].split("[")[0].split())).title(), "mun": f.get("municipio", ""),
                                   "lat": round(la, 4), "lon": round(lo, 4), "mm": 0.0, "k": 0})
            e["mm"] += v
            e["k"] += 1
    return est


def ideam(puntos, dia):
    """IDEAM's own 24 h forecast (mm) at each point, only when the published one is for `dia`"""
    item = [x for x in get_json(IDF_BUSCAR, espera=15).get("results", []) if (x.get("url") or "").lower() == IDF.lower()]
    if not item:
        raise RuntimeError("no se encontró la fecha de publicación")
    mod = dt.datetime.fromtimestamp(max(x["modified"] for x in item) / 1000, CO)
    if mod.date() != dia or mod.hour < 7:
        return None, mod
    def uno(p):
        la, lo = p
        j = get_json(IDF + "/identify?" + urllib.parse.urlencode({"f": "json", "geometry": f"{lo},{la}", "geometryType": "esriGeometryPoint",
            "sr": 4326, "layers": "all:6", "tolerance": 0, "mapExtent": f"{lo-.05},{la-.05},{lo+.05},{la+.05}",
            "imageDisplay": "100,100,96", "returnGeometry": "false"}), espera=15)
        a = (j.get("results") or [{}])[0].get("attributes", {})
        try:
            return round(max(0.0, float(str(a.get("Classify.Pixel Value", a.get("Pixel Value"))).replace(",", "."))), 1)
        except ValueError:
            return None
    with ThreadPoolExecutor(4) as ex:
        return list(ex.map(uno, puntos)), mod


def leer(ruta, defecto):
    # an unreadable history must stop the run, never be replaced by an empty one
    return json.load(open(ruta, encoding="utf8")) if os.path.exists(ruta) else defecto


def escribir(ruta, d):
    with open(ruta + ".tmp", "w", encoding="utf8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(ruta + ".tmp", ruta)


def main(carpeta, forzar=False, ahora=None):
    ahora = ahora or dt.datetime.now(CO)
    hoy, iso = ahora.date(), ahora.isoformat(timespec="minutes")
    f_pro, f_his = os.path.join(carpeta, "pronosticos.json"), os.path.join(carpeta, "historia.json")
    pro = leer(f_pro, {"modelos": {}})
    his = leer(f_his, {"estaciones": {}, "dias": {}})
    dias, est = his["dias"], his["estaciones"]
    fallas = []

    # 1. measured rain of the last finished rain days (recomputed for 5 days: IDEAM loads late readings)
    ultimo = hoy - dt.timedelta(days=1 if ahora.hour >= 8 else 2)
    for i in range(5):
        d = ultimo - dt.timedelta(days=i)
        if d.isoformat() not in dias and est:
            continue                                                   # no forecast was saved for that day
        try:
            m = lluvia_medida(d)
        except RuntimeError as e:
            fallas.append(f"lluvia medida {d}: {e}"); continue
        for c, e in m.items():
            est[c] = {k: e[k] for k in ("n", "mun", "lat", "lon")}
        ok = {c: round(e["mm"], 1) for c, e in m.items() if e["k"] >= MIN_LECTURAS}
        if d.isoformat() in dias and len(ok) >= len(dias[d.isoformat()].get("obs", {})):
            dias[d.isoformat()]["obs"] = ok
        print(f"Lluvia medida {d}: {len(ok)} de {len(m)} estaciones completas")
    ids = sorted(est)
    muns = json.load(open(os.path.join(RAIZ, "data/municipios-tolima.json"), encoding="utf8"))["puntos"]
    puntos = list(muns.values()) + [(est[c]["lat"], est[c]["lon"]) for c in ids]

    rejillas = json.load(open(os.path.join(RAIZ, "data/pronosticos-rejillas.json"), encoding="utf8"))

    # 2. the models. In the morning the forecast also goes to the history, once per model and day
    man = MANANA[0] <= ahora.hour < MANANA[1]
    malla = rejillas["wrf"][0]                     # tells which version of the WRF grid the saved numbers were read with

    def al_historial(m, d0, en, n, r):
        for p in PLAZOS:
            d = dias.setdefault((d0 + dt.timedelta(days=p - 1)).isoformat(), {})
            # [mean, % at each threshold] per station ([mm] for a single forecast); lead 1 = the rain day that starts this morning
            d.setdefault("pron", {}).setdefault(str(p), {})[m] = {c: [x[p - 1][0]] + (x[p - 1][3:] if n > 1 else []) for c, x in zip(ids, r[len(muns):]) if x[p - 1]}
            d.setdefault("en", {}).setdefault(str(p), {})[m] = en

    # the WRF runs of earlier days that were read with another grid are read again: IDEAM keeps the files
    if his.get("malla_wrf") != malla:
        try:
            for d in [d for d in sorted(dias) if d < hoy.isoformat() and "wrf" in dias[d].get("pron", {}).get("1", {})]:
                r, n, *_ = pronostico("wrf", puntos, dt.date.fromisoformat(d), rejillas["wrf"])
                al_historial("wrf", dt.date.fromisoformat(d), dias[d]["en"]["1"]["wrf"], n, r)
                print(f"wrf: leído otra vez el {d}", flush=True)
            his["malla_wrf"] = malla
        except RuntimeError as e:
            fallas.append(f"wrf: {e}")
    guardado = lambda m: m in dias.get(hoy.isoformat(), {}).get("pron", {}).get("1", {})
    for m in MODELOS:
        x = pro["modelos"].get(m, {})
        # data saved by an older version of this script, without the grid or the thunderstorms, is asked again
        prev = x.get("en") if (MODELOS[m][3] is None or "cel" in x) and (MODELOS[m][2] > 1 or "tor" in x) else None
        reciente = prev and ahora - dt.datetime.fromisoformat(prev) < dt.timedelta(hours=12)
        corregir = m == "wrf" and x.get("malla") != malla
        if m == "wrf":                             # one file a day
            if x.get("desde") == hoy.isoformat() and not corregir:
                continue
        elif not forzar and reciente and (not man or guardado(m)):
            continue
        try:
            r, n, nub, tor, cel = pronostico(m, puntos, hoy, rejillas.get(MODELOS[m][3]))
        except RuntimeError as e:
            if m == "wrf" and ahora.hour < 10:     # not uploaded yet is normal this early; a later run gets it
                print(f"{m}: todavía no ({e})", flush=True)
            else:
                fallas.append(f"{m}: {e}")
            continue
        print(f"{m}: {n} versiones, {len(r)} lugares", flush=True)
        pro["modelos"][m] = {"en": iso, "miembros": n, "desde": hoy.isoformat(), "mun": dict(zip(muns, r))}
        if cel:
            pro["modelos"][m].update(rej=MODELOS[m][3], cel=cel)
        if n == 1:
            pro["modelos"][m]["nub"] = dict(zip(muns, nub))
            pro["modelos"][m]["tor"] = dict(zip(muns, tor))
        if m == "wrf":
            pro["modelos"][m]["malla"] = malla
        if (man or m == "wrf") and (corregir or not guardado(m)):
            al_historial(m, hoy, iso, n, r)

    # 3. IDEAM's forecast of the day (published between 12:30 and 13:30, valid from 07:00)
    if ids and (forzar or "ideam" not in dias.get(hoy.isoformat(), {})) and ahora.hour >= 11:
        try:
            v, mod = ideam([(est[c]["lat"], est[c]["lon"]) for c in ids], hoy)
            if v and any(x is not None for x in v):
                dias.setdefault(hoy.isoformat(), {})["ideam"] = {"en": mod.isoformat(timespec="minutes"),
                    "v": {c: x for c, x in zip(ids, v) if x is not None}}
                print(f"IDEAM: publicado {mod:%d/%m %H:%M}, {sum(x is not None for x in v)} estaciones")
            else:
                print(f"IDEAM: el de hoy no está todavía (último: {mod:%d/%m %H:%M})")
        except (RuntimeError, KeyError) as e:
            fallas.append(f"IDEAM: {e}")

    pro.update({"actualizado": iso, "umbrales": UMBRALES, "fallas": fallas})
    his.update({"actualizado": iso, "umbrales": UMBRALES})
    his["dias"] = dict(sorted(dias.items()))
    escribir(f_pro, pro)
    escribir(f_his, his)
    for x in fallas:
        print("::warning::" + x)
    return 1 if len(fallas) and not pro["modelos"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], "--forzar" in sys.argv))
