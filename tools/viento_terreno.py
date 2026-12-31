#!/usr/bin/env python3
"""Viento en el terreno (WindNinja) + riesgo de propagación de incendios, para la Planificación de operativo.

Corre en GitHub Actions (.github/workflows/viento-terreno.yml). Para cada pedido pendiente en la tabla
public.viento_terreno (supabase/viento-terreno.sql; clave "op-<plan>"), y cada 3 h durante las 24 h siguientes:
  1. recorta el DEM alrededor del evento (el del sitio: IGAC, GEM-15 o Copernicus; fuera del Tolima Copernicus GLO-30; otro DEM con VIENTO_DEM_URL),
  2. pide a Open-Meteo el pronóstico por hora (viento 10 m, temperatura, humedad, nubes) y la lluvia de los últimos 30 días,
  3. corre WindNinja (solucionador de masa conservada, con vientos diurnos de ladera por el sol) para la hora actual y las 12 siguientes,
  4. calcula pendiente, orientación, combustible (ESA WorldCover 2021) y un índice orientativo de propagación por hora,
  5. guarda todo como JSON en viento_terreno.resultado; el tablero lo dibuja como flechas y colores.

Uso local de prueba (sin Supabase):  python3 tools/viento_terreno.py --punto 4.45 -75.24 --salida /tmp/v.json
Variables: SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL (opcional), WINDNINJA (ruta a WindNinja_cli), WINDNINJA_DATA,
VIENTO_DEM_URL (opcional: DEM legible por GDAL, p. ej. un COG en una Release de GitHub; vacío = el relieve del sitio).
"""
import argparse, datetime as dt, json, math, os, re, shutil, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request
try:
    import numpy as np
except ImportError:          # el paso --revisar del Action no necesita numpy
    np = None

if np:
    import dem_sat               # relieve del sitio: IGAC, GEM-15 y Copernicus

SB = os.environ.get("SUPABASE_URL", "https://hxwntvubhxahzsfhxgav.supabase.co")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
WN = os.environ.get("WINDNINJA", "WindNinja_cli")
DEM_URL = os.environ.get("VIENTO_DEM_URL", "").strip()
TZ = dt.timezone(dt.timedelta(hours=-5))            # Colombia, sin horario de verano
HORAS = 13                                           # hora actual + 12 siguientes
MALLA = 100                                          # m, malla de WindNinja y de la grilla de riesgo
FINA = 3                                             # la cobertura para simular el avance del fuego va 3 veces más fina (~33 m)
FLECHAS = 30                                         # flechas por lado
REFRESCO_H = 3                                       # incendios activos: se recalcula cada 3 h

# ESA WorldCover -> (nombre, combustible 0-1: qué tan bien propaga el fuego)
COB = {10: ("Bosque", 0.6), 20: ("Arbustal", 0.9), 30: ("Pastizal / potrero", 1.0), 40: ("Cultivos", 0.5),
       50: ("Zona construida", 0.1), 60: ("Suelo desnudo", 0.05), 70: ("Nieve / hielo", 0.0), 80: ("Agua", 0.0),
       90: ("Humedal", 0.2), 95: ("Manglar", 0.2), 100: ("Musgo / líquenes", 0.3)}
COB_CHR = {k: chr(ord("a") + i) for i, k in enumerate(COB)}     # una letra por celda en el JSON


def sh(*a):
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{a[0]} falló: {(r.stderr or r.stdout)[-800:]}")
    return r.stdout


def get_json(url, headers=None, data=None, method=None):
    req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": "SAT-Tolima/1.0", **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        b = r.read()
    return json.loads(b) if b else None


GWIS = "https://maps.effis.emergency.copernicus.eu/gwis"


def cffdrs(lat, lon, dia):
    """índices canadienses (CFFDRS) de GWIS/ECMWF para el punto y el día: DC (sequía profunda), BUI (combustible disponible), FWI"""
    d = 0.01
    q = urllib.parse.urlencode({"service": "WMS", "version": "1.3.0", "request": "GetFeatureInfo", "layers": "ecmwf.query",
                                "query_layers": "ecmwf.query", "styles": "", "crs": "EPSG:4326", "bbox": f"{lat - d},{lon - d},{lat + d},{lon + d}",
                                "width": 3, "height": 3, "i": 1, "j": 1, "info_format": "text/html", "feature_count": 1, "time": dia})
    try:
        req = urllib.request.Request(f"{GWIS}?{q}", headers={"User-Agent": "SAT-Tolima/1.0"})
        with urllib.request.urlopen(req, timeout=40) as r:
            t = r.read().decode("utf-8", "replace")
    except Exception as ex:
        print("  GWIS no respondió:", ex, flush=True)
        return None
    out = {}
    for k in ("DC", "BUI", "FWI", "DMC"):
        m = re.search(r"\(" + k + r"\)</td><td>([^<]*)", t)
        if m:
            try:
                out[k.lower()] = round(float(m.group(1)), 1)
            except ValueError:
                pass
    return out or None


def read_asc(path):
    """AAIGrid -> (array fila 0 = norte, (xll, yll, cell))"""
    h, n = {}, 0
    with open(path) as f:
        for line in f:
            p = line.split()
            if len(p) != 2 or not p[0][0].isalpha():
                break
            h[p[0].lower()] = float(p[1])
            n += 1
    a = np.loadtxt(path, skiprows=n, dtype=np.float32, ndmin=2)
    a[a == h.get("nodata_value", -9999)] = np.nan
    return a, (h["xllcorner"], h["yllcorner"], h["cellsize"])


def utm_epsg(lon):
    return 32600 + int((lon + 180) // 6) + 1   # hemisferio norte (Tolima)


def copernicus_tiles(w, s, e, n):
    out = []
    for la in range(math.floor(s), math.floor(n) + 1):
        for lo in range(math.floor(w), math.floor(e) + 1):
            name = f"Copernicus_DSM_COG_10_{'N' if la >= 0 else 'S'}{abs(la):02d}_00_{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00_DEM"
            out.append(f"/vsicurl/https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/{name}/{name}.tif")
    return out


def worldcover_tiles(w, s, e, n):
    out = []
    for la in range(math.floor(s / 3) * 3, math.floor(n / 3) * 3 + 1, 3):
        for lo in range(math.floor(w / 3) * 3, math.floor(e / 3) * 3 + 1, 3):
            t = f"{'N' if la >= 0 else 'S'}{abs(la):02d}{'E' if lo >= 0 else 'W'}{abs(lo):03d}"
            out.append(f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif")
    return out


def sol(t_local, lat, lon):
    """elevación y azimut del sol (grados) para una hora local de Colombia (aprox. NOAA, error < 1°)"""
    t = t_local.astimezone(dt.timezone.utc)
    doy = t.timetuple().tm_yday
    g = 2 * math.pi / 365 * (doy - 1 + (t.hour - 12) / 24)
    decl = 0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g) + 0.000907 * math.sin(2 * g) \
        - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g)
    eqt = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    tst = t.hour * 60 + t.minute + eqt + 4 * lon
    ha = math.radians(tst / 4 - 180)
    la = math.radians(lat)
    cz = math.sin(la) * math.sin(decl) + math.cos(la) * math.cos(decl) * math.cos(ha)
    zen = math.acos(max(-1, min(1, cz)))
    az = math.degrees(math.atan2(math.sin(ha), math.cos(ha) * math.sin(la) - math.tan(decl) * math.cos(la))) + 180
    return 90 - math.degrees(zen), az % 360


def clima(lat, lon):
    if os.environ.get("VIENTO_CLIMA_JSON"):          # solo para pruebas sin red: respuesta guardada de Open-Meteo
        d = json.load(open(os.environ["VIENTO_CLIMA_JSON"]))["hourly"]
        return [dict(zip(d, v)) for v in zip(*d.values())]
    q = urllib.parse.urlencode({"latitude": f"{lat:.4f}", "longitude": f"{lon:.4f}", "timezone": "America/Bogota",
        "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,cloud_cover,precipitation",
        "wind_speed_unit": "kmh", "past_days": 30, "forecast_days": 2})
    d = get_json("https://api.open-meteo.com/v1/forecast?" + q)["hourly"]
    return [dict(zip(d, v)) for v in zip(*d.values())]


def sequedad(horas, i):
    """días seguidos sin lluvia (>= 1 mm/día) y lluvia de 7 días hasta la hora i"""
    dias = {}
    for h in horas[:i + 1]:
        dias[h["time"][:10]] = dias.get(h["time"][:10], 0) + (h["precipitation"] or 0)
    orden = sorted(dias)
    sin = 0
    for d in reversed(orden[:-1]):          # el día de hoy está incompleto: se cuenta desde ayer
        if dias[d] >= 1:
            break
        sin += 1
    return sin, round(sum(dias[d] for d in orden[-7:]), 1)


def calcular(lat, lon, radio_km=5.0, trabajo=None):
    radio_km = max(2.0, min(10.0, float(radio_km or 5)))
    tmp = trabajo or tempfile.mkdtemp(prefix="viento-")
    os.makedirs(tmp, exist_ok=True)
    dlat = radio_km / 110.57
    dlon = radio_km / (111.32 * math.cos(math.radians(lat)))
    w, e, s, n = lon - dlon, lon + dlon, lat - dlat, lat + dlat
    pad = 0.01
    epsg = utm_epsg(lon)

    # 1. DEM -> UTM 30 m (o la resolución del DEM elegido, mínimo 10 m)
    ig = None if DEM_URL else dem_sat.sitio_tif(w - pad, s - pad, e + pad, n + pad, tmp)
    srcs = [DEM_URL] if DEM_URL else [ig[0]] if ig else copernicus_tiles(w - pad, s - pad, e + pad, n + pad)
    dem_src = "DEM propio (" + os.path.basename(urllib.parse.urlparse(DEM_URL).path) + ")" if DEM_URL else ig[1] if ig else "Copernicus GLO-30 (30 m)"
    vrt = os.path.join(tmp, "dem_src.vrt")
    sh("gdalbuildvrt", "-q", "-overwrite", vrt, *srcs)
    dem = os.path.join(tmp, "dem.tif")
    res = 30
    sh("gdalwarp", "-q", "-overwrite", "-t_srs", f"EPSG:{epsg}", "-tr", res, res, "-r", "bilinear",
       "-te_srs", "EPSG:4326", "-te", w - pad, s - pad, e + pad, n + pad, "-dstnodata", -9999, "-of", "GTiff", vrt, dem)

    # grilla de salida (lat/lon, ~100 m): la misma para viento, pendiente, combustible y riesgo
    cell = MALLA / 111320.0
    nx, ny = int(round((e - w) / cell)), int(round((n - s) / cell))
    ext = ["-te", w, s, w + nx * cell, s + ny * cell, "-ts", nx, ny, "-t_srs", "EPSG:4326"]

    def a_grilla(src, nombre, rs="average", extra=(), ext=ext):
        out = os.path.join(tmp, nombre + ".asc")
        tif = os.path.join(tmp, nombre + "_g.tif")
        sh("gdalwarp", "-q", "-overwrite", *ext, "-r", rs, *extra, src, tif)
        sh("gdal_translate", "-q", "-of", "AAIGrid", tif, out)
        return read_asc(out)[0]

    # 2. pendiente (desde el DEM de 30 m, promedio a 100 m) y orientación
    slope_t = os.path.join(tmp, "slope.tif")
    sh("gdaldem", "slope", "-q", dem, slope_t)
    pend = a_grilla(slope_t, "pend")
    # orientación: de un DEM suavizado a 100 m (la de 30 m cambia de celda en celda); 359° y 1° no se promedian
    dem100, asp_t = os.path.join(tmp, "dem100.tif"), os.path.join(tmp, "aspect100.tif")
    sh("gdalwarp", "-q", "-overwrite", "-tr", MALLA, MALLA, "-r", "average", dem, dem100)
    sh("gdaldem", "aspect", "-q", "-zero_for_flat", dem100, asp_t)
    orient = np.nan_to_num(a_grilla(asp_t, "orient", rs="near"))      # hacia dónde mira la ladera (0 = norte)
    elev = a_grilla(dem, "elev")

    # 3. combustible (ESA WorldCover 10 m: clase más frecuente en cada celda)
    wc_vrt = os.path.join(tmp, "wc.vrt")
    sh("gdalbuildvrt", "-q", "-overwrite", wc_vrt, *worldcover_tiles(w, s, e, n))
    cob = a_grilla(wc_vrt, "cob", rs="mode")
    fina = a_grilla(wc_vrt, "cobfina", rs="mode", ext=ext[:6] + [nx * FINA, ny * FINA] + ext[8:])
    comb = np.zeros_like(cob)
    for k, (_, f) in COB.items():
        comb[cob == k] = f

    # 4. clima por hora (Open-Meteo) desde la hora actual
    horas = clima(lat, lon)
    ahora = dt.datetime.now(TZ).replace(minute=0, second=0, microsecond=0)
    if os.environ.get("VIENTO_HORA"):                 # pruebas: otra hora de inicio (AAAA-MM-DDTHH:00)
        ahora = dt.datetime.fromisoformat(os.environ["VIENTO_HORA"]).replace(tzinfo=TZ)
    i0 = next(i for i, h in enumerate(horas) if h["time"] >= ahora.strftime("%Y-%m-%dT%H:%M"))
    sin_lluvia, lluvia7 = sequedad(horas, i0)
    # DC y BUI (GWIS) de cada día del cálculo: la sequía acumulada del combustible grueso pesa en el riesgo (±15 %)
    indices = {}
    for h in horas[i0:i0 + HORAS]:
        dia = h["time"][:10]
        if dia not in indices:
            indices[dia] = cffdrs(lat, lon, dia)
    print("  CFFDRS (GWIS):", indices, flush=True)

    tanp = np.tan(np.radians(np.nan_to_num(pend)))
    up_x, up_y = np.sin(np.radians(orient + 180)), np.cos(np.radians(orient + 180))   # dirección cuesta arriba
    phi_s = 5.0 * tanp ** 2                                                          # efecto de la pendiente (tipo Rothermel)
    by, bx = max(1, ny // FLECHAS), max(1, nx // FLECHAS)
    fy, fx = ny // by, nx // bx

    salida = []
    for i in range(i0, min(i0 + HORAS, len(horas))):
        h = horas[i]
        t = dt.datetime.fromisoformat(h["time"]).replace(tzinfo=TZ)
        vel0 = max(0.5, float(h["wind_speed_10m"] or 0))
        dir0 = float(h["wind_direction_10m"] or 0)
        temp = float(h["temperature_2m"] or 25)
        hr = float(h["relative_humidity_2m"] or 70)
        nub = float(h["cloud_cover"] or 0)
        od = os.path.join(tmp, f"wn{i}")
        shutil.rmtree(od, ignore_errors=True)
        os.makedirs(od)
        sh(WN, "--num_threads", os.cpu_count() or 2, "--elevation_file", dem,
           "--initialization_method", "domainAverageInitialization", "--time_zone", "America/Bogota",
           "--input_speed", f"{vel0:.1f}", "--input_speed_units", "kph", "--output_speed_units", "kph",
           "--input_direction", f"{dir0:.0f}", "--input_wind_height", 10, "--units_input_wind_height", "m",
           "--output_wind_height", 10, "--units_output_wind_height", "m", "--vegetation", "brush",
           "--diurnal_winds", "true", "--year", t.year, "--month", t.month, "--day", t.day, "--hour", t.hour, "--minute", 0,
           "--uni_air_temp", f"{temp:.1f}", "--air_temp_units", "C", "--uni_cloud_cover", f"{nub:.0f}", "--cloud_cover_units", "percent",
           "--mesh_resolution", MALLA, "--units_mesh_resolution", "m", "--write_ascii_output", "true", "--ascii_out_uv", "true",
           "--output_path", od)
        uf = next(f for f in os.listdir(od) if f.endswith("_u.asc"))
        u = a_grilla(os.path.join(od, uf), f"u{i}", rs="bilinear", extra=("-s_srs", f"EPSG:{epsg}"))
        v = a_grilla(os.path.join(od, uf.replace("_u.asc", "_v.asc")), f"v{i}", rs="bilinear", extra=("-s_srs", f"EPSG:{epsg}"))
        u, v = np.nan_to_num(u), np.nan_to_num(v)
        vel = np.hypot(u, v)

        # sol sobre cada ladera (más sol = combustible más seco a esa hora)
        el, az = sol(t, lat, lon)
        if el > 0 and nub < 85:
            zr, ar = math.radians(90 - el), math.radians(az)
            pr, orr = np.radians(np.nan_to_num(pend)), np.radians(orient)
            cosi = np.cos(zr) * np.cos(pr) + np.sin(zr) * np.sin(pr) * np.cos(ar - orr)
            solf = 1 + 0.25 * (1 - nub / 100) * np.clip(cosi - math.cos(zr), -1, 1)
        else:
            solf = np.ones_like(vel)
        # sequedad del aire y del combustible: humedad, temperatura, días sin llover
        D = 0.35 + 0.65 * np.clip((85 - hr) / 60, 0, 1) + 0.15 * np.clip((temp - 25) / 10, 0, 1) + 0.25 * min(sin_lluvia, 15) / 15
        D *= max(0.3, 1 - lluvia7 / 80)                                   # lluvia reciente: combustible húmedo
        ix = indices.get(h["time"][:10]) or {}
        if ix.get("bui") is not None:                                     # combustible grueso disponible (BUI 0 → ×0,85; 80 o más → ×1,15)
            D *= 0.85 + 0.30 * min(max(ix["bui"] / 80, 0), 1)
        # viento (a favor de la pendiente se suma, en contra se resta en parte) -> dirección de máxima propagación
        phi_w = 0.06 * vel ** 1.3
        wx, wy = u / np.maximum(vel, 1e-6), v / np.maximum(vel, 1e-6)     # u, v = hacia dónde sopla
        px, py = phi_w * wx + phi_s * up_x, phi_w * wy + phi_s * up_y
        R = comb * D * solf * (1 + np.hypot(px, py))
        clase = np.where(comb > 0.05, 1 + np.digitize(R, [0.6, 1.4, 2.6, 4.2]), 0)   # 0 sin combustible, 1 bajo … 5 extremo
        # flechas: promedio de u, v por bloque
        ub = u[:fy * by, :fx * bx].reshape(fy, by, fx, bx).mean(axis=(1, 3))
        vb = v[:fy * by, :fx * bx].reshape(fy, by, fx, bx).mean(axis=(1, 3))
        salida.append({"t": h["time"], "temp": round(temp, 1), "hr": round(hr), "nubes": round(nub), "lluvia": round(float(h["precipitation"] or 0), 1), "vel0": round(vel0, 1), "dir0": round(dir0),
                       "sol": round(el, 1),
                       "vmax": round(float(np.nanmax(vel)), 1), "vmed": round(float(np.nanmean(vel)), 1),
                       "fv": [round(float(x)) for x in np.hypot(ub, vb).ravel()],                      # km/h
                       "fd": [round(float(x)) % 360 for x in ((np.degrees(np.arctan2(-ub, -vb)) + 360) % 360).ravel()],   # de dónde viene
                       "riesgo": "".join(str(int(c)) for c in clase.ravel())})
        print(f"  {h['time']}: viento {vel0:.0f} km/h desde {dir0:.0f}° → {np.nanmean(vel):.1f} (máx {np.nanmax(vel):.1f}); "
              f"riesgo alto o más: {100 * np.mean(clase >= 3):.0f} %", flush=True)

    return {"v": 1, "lat": lat, "lon": lon, "radio_km": radio_km, "calculado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "modelo": "WindNinja " + version_wn() + " · masa conservada, vientos diurnos de ladera, malla 100 m, viento a 10 m",
            "dem": dem_src, "fuente_viento": "Open-Meteo (mejor modelo disponible), viento a 10 m en el punto del evento",
            "combustible": "ESA WorldCover 2021 (10 m)",
            "grilla": {"w": w, "s": s, "e": w + nx * cell, "n": s + ny * cell, "nx": nx, "ny": ny},
            "flechas": {"w": w, "s": s + (ny - fy * by) * cell, "e": w + fx * bx * cell, "n": s + ny * cell, "nx": fx, "ny": fy},
            "sin_lluvia": sin_lluvia, "lluvia7": lluvia7, "cffdrs": indices,
            "pend": [round(float(x)) for x in np.nan_to_num(pend).ravel()],
            "orient": [round(float(x)) for x in np.nan_to_num(orient).ravel()],
            "elev": [round(float(x)) for x in np.nan_to_num(elev).ravel()],
            "cob": "".join(COB_CHR.get(int(k), "z") for k in np.nan_to_num(cob).ravel()),
            "cobfina": {"n": FINA, "c": rle("".join(COB_CHR.get(int(k), "z") for k in np.nan_to_num(fina).ravel()))},   # la usa fuego-simula.js
            "cob_leyenda": {COB_CHR[k]: [COB[k][0], COB[k][1]] for k in COB},
            "horas": salida}


def rle(t):
    """letras repetidas con su cuenta: aaab -> a3b"""
    return re.sub(r"(.)\1+", lambda m: m.group(1) + str(len(m.group(0))), t)


def version_wn():
    try:
        m = re.search(r"(\d+\.\d+\.\d+(?:\.\d+)?)", sh(WN, "--version"))
        return m.group(1) if m else ""
    except Exception:
        return ""


# ---------- Supabase ----------
def sb(path, method="GET", body=None, prefer=None):
    h = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json"}
    if prefer:
        h["Prefer"] = prefer
    return get_json(f"{SB}/rest/v1/{path}", headers=h, data=json.dumps(body).encode() if body is not None else None, method=method)


def pendientes():
    """filas por calcular: las pedidas ("pendiente") y, cada 3 h, las de las últimas 24 h (planes) o de eventos que siguen Activos"""
    rows = sb("viento_terreno?select=incidente_id,lat,lon,radio_km,estado,pedido,corrido") or []
    if not rows:
        return []
    evs = [r["incidente_id"] for r in rows if not r["incidente_id"].startswith("op-")]
    est = {}
    if evs:
        ids = ",".join('"' + i.replace('"', "") + '"' for i in evs)
        est = {r["id"]: r["estado"] for r in (sb(f"incidentes?select=id,estado&id=in.({urllib.parse.quote(ids)})") or [])}
    ahora = dt.datetime.now(dt.timezone.utc)
    limite = (ahora - dt.timedelta(hours=REFRESCO_H, minutes=-10)).isoformat()
    hace24 = (ahora - dt.timedelta(hours=24)).isoformat()
    out = []
    for r in rows:
        clave = r["incidente_id"]
        if r["estado"] == "pendiente":
            out.append(r)
        elif r["estado"] in ("listo", "error") and (r["corrido"] or "") < limite:
            vigente = (r["pedido"] or "") > hace24 if clave.startswith("op-") else est.get(clave) == "activo"
            if vigente:
                out.append(r)      # pronóstico nuevo cada 3 h
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--punto", nargs=2, type=float, metavar=("LAT", "LON"))
    ap.add_argument("--radio", type=float, default=5)
    ap.add_argument("--salida")
    ap.add_argument("--revisar", action="store_true", help="solo dice si hay trabajo (para el paso barato del Action)")
    a = ap.parse_args()
    if a.punto:
        r = calcular(a.punto[0], a.punto[1], a.radio)
        with open(a.salida or "viento.json", "w") as f:
            json.dump(r, f, separators=(",", ":"))
        print("guardado", a.salida, os.path.getsize(a.salida or "viento.json") // 1024, "KB")
        return
    if not KEY:
        sys.exit("Falta el secreto SUPABASE_SERVICE_ROLE_KEY")
    try:
        trabajo = pendientes()
    except urllib.error.HTTPError as ex:      # p. ej. todavía no se corrió supabase/viento-terreno.sql
        cuerpo = ex.read()[:300]
        print("No se pudo leer viento_terreno:", ex.code, cuerpo)
        if ex.code != 404 and b"42P01" not in cuerpo:   # sin permisos u otro error: que el Action quede en rojo y se note
            sys.exit("Corra supabase/viento-terreno.sql en Supabase (permisos de service_role)")
        trabajo = []
    if a.revisar:
        print(f"{len(trabajo)} pedido(s)")
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a") as f:
                f.write(f"hay={'si' if trabajo else 'no'}\n")
        return
    for r in trabajo:
        iid = urllib.parse.quote(r["incidente_id"])
        print(f"Evento {r['incidente_id']} ({r['lat']:.4f}, {r['lon']:.4f}, {r['radio_km']} km)", flush=True)
        sb(f"viento_terreno?incidente_id=eq.{iid}", "PATCH", {"estado": "corriendo", "mensaje": None})
        try:
            res = calcular(float(r["lat"]), float(r["lon"]), float(r["radio_km"] or 5))
            sb(f"viento_terreno?incidente_id=eq.{iid}", "PATCH",
               {"estado": "listo", "resultado": res, "corrido": res["calculado"], "mensaje": None})
        except Exception as ex:   # un evento con error no detiene a los demás
            print("  error:", ex, flush=True)
            sb(f"viento_terreno?incidente_id=eq.{iid}", "PATCH",
               {"estado": "error", "mensaje": str(ex)[:500], "corrido": dt.datetime.now(dt.timezone.utc).isoformat()})


if __name__ == "__main__":
    main()
