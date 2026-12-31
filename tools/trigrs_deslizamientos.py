#!/usr/bin/env python3
"""⛰️ Deslizamientos por lluvia (TRIGRS, USGS) para la Planificación de operativo y el Visor de lluvia 3D.

TRIGRS (Transient Rainfall Infiltration and Grid-based Regional Slope-stability model, USGS, dominio público,
https://code.usgs.gov/usgs/landslides-trigrs) calcula, celda por celda, cómo entra la lluvia en el suelo y cuánto baja
el factor de seguridad (FS) de una ladera infinita. FS < 1 = la ladera puede fallar (deslizamiento superficial).

Corre en GitHub Actions (.github/workflows/trigrs.yml). Para cada pedido pendiente en public.deslizamiento_trigrs
(supabase/deslizamiento-trigrs.sql; clave = evento vinculado o "op-<plan>"), y cada 6 h durante las 24 h siguientes:
  1. recorta el DEM (el del sitio: IGAC, GEM-15 o Copernicus; fuera del Tolima Copernicus GLO-30; en celdas de 1" ≈ 30 m; otro DEM con VIENTO_DEM_URL) y calcula la pendiente,
  2. suelo: textura de SoilGrids 250 m (ISRIC) -> 4 grupos con parámetros típicos (cohesión, fricción, Ks, porosidad);
     cobertura ESA WorldCover -> cohesión de raíces; profundidad del suelo según la pendiente (más empinado = más delgado),
  3. humedad inicial: humedad del suelo 0-81 cm de Open-Meteo relativa a su máximo de 92 días (la misma idea de la capa
     del tablero) -> profundidad inicial del nivel freático,
  4. lluvia: 72 h pasadas del satélite NOAA GOES-19 y 72 h de pronóstico del WRF del IDEAM (tools/deslizamientos.py), en bloques de 6 h;
     si no están completas, Open-Meteo,
  5. corre TRIGRS (modelo no saturado + saturado, sin enrutamiento de escorrentía) una vez con los valores típicos (FS)
     y varias veces más variando cohesión, fricción, Ks y profundidad (Monte Carlo) -> probabilidad de falla,
  6. guarda FS y probabilidad para ahora, +24 h, +48 h y +72 h como JSON en deslizamiento_trigrs.resultado.
Todo es orientativo: los parámetros del suelo no son medidos en campo.

Prueba local (sin Supabase):  python3 tools/trigrs_deslizamientos.py --punto 4.45 -75.24 --radio 2 --salida /tmp/t.json
Variables: SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL (opcional), TRIGRS (ruta al ejecutable trg), VIENTO_DEM_URL (opcional),
TRIGRS_CLIMA_JSON (pruebas sin red: respuesta guardada de Open-Meteo), TRIGRS_CORRIDAS (n.º de corridas Monte Carlo).
"""
import argparse, concurrent.futures, datetime as dt, json, math, os, random, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
try:
    import numpy as np
except ImportError:          # el paso --revisar del Action no necesita numpy
    np = None
if np:
    import dem_sat               # relieve del sitio: IGAC, GEM-15 y Copernicus

SB = os.environ.get("SUPABASE_URL", "https://hxwntvubhxahzsfhxgav.supabase.co")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
TRG = os.environ.get("TRIGRS", "trg")
DEM_URL = os.environ.get("VIENTO_DEM_URL", "").strip()
TZ = dt.timezone(dt.timedelta(hours=-5))            # Colombia
CELDA = 1 / 3600                                     # 1 segundo de arco ≈ 30 m (la malla nativa de Copernicus GLO-30)
PASADO_H, FUTURO_H, BLOQUE_H = 72, 72, 6             # lluvia: 72 h antes de ahora y 72 h de pronóstico, en bloques de 6 h
SALIDAS_H = [-72, 0, 24, 48, 72]                     # resultados: inicio (72 h antes, sin la lluvia reciente), ahora, +24, +48, +72 h
CORRIDAS = int(os.environ.get("TRIGRS_CORRIDAS", "12"))   # corridas Monte Carlo para la probabilidad
REFRESCO_H = 6
FS_CORTES = [1.0, 1.2, 1.5, 2.0]                     # clases de FS: 1 <1 (inestable), 2 1-1,2, 3 1,2-1,5, 4 1,5-2, 5 >2 (estable)
PROB_CORTES = [0.05, 0.2, 0.4, 0.6, 0.8]             # clases de probabilidad de falla

# Grupos de textura (SoilGrids, USDA) -> parámetros típicos de suelos residuales / cenizas volcánicas andinas (los andisoles
# del Tolima son livianos, porosos y con fricción alta).
# c = cohesión efectiva del suelo (Pa), phi (°), uws = peso unitario (N/m³), ks (m/s), ts/tr = humedad saturada/residual,
# alfa = parámetro de Gardner (1/m). D0 (difusividad hidráulica) = 100 × Ks. Valores de literatura (Rawls y otros 1982;
# Baum y otros 2008; estudios TRIGRS en los Andes): orientativos, no reemplazan ensayos de laboratorio.
SUELOS = [
    ("Arenoso", dict(c=2500, phi=34, uws=18500, ks=2e-5, ts=0.45, tr=0.05, alfa=4.0)),
    ("Franco", dict(c=5000, phi=32, uws=18000, ks=8e-6, ts=0.52, tr=0.08, alfa=2.0)),
    ("Franco arcilloso", dict(c=8000, phi=29, uws=18500, ks=3e-6, ts=0.55, tr=0.10, alfa=1.0)),
    ("Arcilloso", dict(c=12000, phi=26, uws=19000, ks=1e-6, ts=0.55, tr=0.12, alfa=0.5)),
]
# WorldCover -> cohesión de raíces (Pa) y grupo para el nombre
RAICES = [("Bosque", 5000), ("Arbustos, pastos o cultivos", 1500), ("Sin vegetación", 0)]
WC_RAIZ = {10: 0, 20: 1, 30: 1, 40: 1, 90: 1, 95: 0, 100: 1, 50: 2, 60: 2, 70: 2}   # 80 = agua: no se calcula
Z_MAX, Z_MIN, PEND_Z0, PEND_Z1 = 3.0, 0.6, 10.0, 50.0  # suelo de 3 m en pendientes ≤ 10°, 0,6 m en ≥ 50°


def sh(*a, entrada=None, cwd=None, timeout=None):
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True, input=entrada, cwd=cwd, timeout=timeout)
    if r.returncode:
        raise RuntimeError(f"{a[0]} falló: {(r.stderr or r.stdout)[-800:]}")
    return r.stdout


def get_json(url, headers=None, data=None, method=None, intentos=3):
    for k in range(intentos):
        try:
            req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": "SAT-Tolima/1.0", **(headers or {})})
            with urllib.request.urlopen(req, timeout=60) as r:
                b = r.read()
            return json.loads(b) if b else None
        except urllib.error.HTTPError:
            raise
        except Exception:
            if k == intentos - 1:
                raise
            time.sleep(3 * (k + 1))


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


def soilgrids(prop):
    return f"/vsicurl/https://files.isric.org/soilgrids/latest/data/{prop}/{prop}_15-30cm_mean.vrt"


# ---------- grillas ASCII ----------
class Grilla:
    def __init__(self, w, s, nx, ny):
        self.w, self.s, self.nx, self.ny = w, s, nx, ny
        self.e, self.n = w + nx * CELDA, s + ny * CELDA

    def warp(self, src, dst, rs="bilinear", tipo=None, extra=()):
        sh("gdalwarp", "-q", "-overwrite", "-t_srs", "EPSG:4326", "-te", self.w, self.s, self.e, self.n, "-ts", self.nx, self.ny,
           "-r", rs, *(["-ot", tipo] if tipo else []), *extra, src, dst)
        return dst

    def escribir(self, path, a, fmt="%.4g"):
        with open(path, "w") as f:
            f.write(f"ncols {self.nx}\nnrows {self.ny}\nxllcorner {self.w:.10f}\nyllcorner {self.s:.10f}\n"
                    f"cellsize {CELDA:.12f}\nNODATA_value -9999\n")
            np.savetxt(f, np.where(np.isnan(a), -9999, a), fmt=fmt)


def leer_tif(path):
    sh("gdal_translate", "-q", "-of", "AAIGrid", path, path + ".asc")
    return leer_asc(path + ".asc")


def leer_asc(path):
    h, n = {}, 0
    with open(path) as f:
        for line in f:
            p = line.split()
            if len(p) != 2 or not p[0][0].isalpha():
                break
            h[p[0].lower()] = float(p[1])
            n += 1
    a = np.loadtxt(path, skiprows=n, dtype=np.float64, ndmin=2)
    a[a <= -9998] = np.nan
    if "nodata_value" in h:
        a[a == h["nodata_value"]] = np.nan
    return a


# ---------- clima (Open-Meteo) ----------
def clima(lat, lon):
    if os.environ.get("TRIGRS_CLIMA_JSON"):
        return json.load(open(os.environ["TRIGRS_CLIMA_JSON"]))
    q = urllib.parse.urlencode({"latitude": f"{lat:.4f}", "longitude": f"{lon:.4f}", "timezone": "America/Bogota",
        "hourly": "precipitation,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm",
        "past_days": 92, "forecast_days": 5})
    return get_json("https://api.open-meteo.com/v1/forecast?" + q)


def lluvia_propia(h, lat, lon, ahora):
    """puts the satellite's rain (NOAA GOES-19) and IDEAM's WRF forecast in the hours of Open-Meteo; returns what was used, to be said"""
    om = "Open-Meteo: lluvia por hora (72 h pasadas + 72 h de pronóstico) y humedad del suelo 0-81 cm"
    if os.environ.get("TRIGRS_LLUVIA") == "om":
        return om
    try:
        import deslizamientos
        P = deslizamientos.en_punto(lat, lon, ahora, PASADO_H, FUTURO_H)
        faltan = sum(x is None for x in P["antes"])
        if faltan > PASADO_H // 6:
            raise RuntimeError(f"faltan {faltan} de {PASADO_H} horas del satélite")
        i0 = next(i for i, x in enumerate(h["time"]) if x >= (ahora - dt.timedelta(hours=PASADO_H)).strftime("%Y-%m-%dT%H:%M"))
        p = h["precipitation"]
        for k, v in enumerate(P["antes"] + P["despues"]):
            if v is not None and i0 + k < len(p):
                p[i0 + k] = v
        return (f"lluvia de las 72 h pasadas: satélite NOAA GOES-19{f' ({faltan} h sin imágenes, con Open-Meteo)' if faltan else ''}; próximas 72 h: modelo WRF del IDEAM, "
                f"corrida {P['corrida']}, llevado a la escala del satélite; humedad del suelo 0-81 cm: Open-Meteo")
    except Exception as ex:
        print("  lluvia de Open-Meteo, porque la del satélite y el IDEAM no está completa:", ex, flush=True)
        return om


def preparar_clima(om, ahora):
    h = om["hourly"]
    t = h["time"]
    t0 = (ahora - dt.timedelta(hours=PASADO_H)).strftime("%Y-%m-%dT%H:%M")
    i0 = next(i for i, x in enumerate(t) if x >= t0)
    iahora = i0 + PASADO_H
    nb = (PASADO_H + FUTURO_H) // BLOQUE_H
    lluvia = []                                             # mm por bloque de 6 h
    for b in range(nb):
        vals = h["precipitation"][i0 + b * BLOQUE_H:i0 + (b + 1) * BLOQUE_H]
        lluvia.append(round(sum(v or 0 for v in vals), 1))
    # humedad 0-81 cm (ponderada por espesor) relativa al máximo de los 92 días anteriores
    W = []
    for k in range(len(t)):
        v = [h["soil_moisture_3_to_9cm"][k], h["soil_moisture_9_to_27cm"][k], h["soil_moisture_27_to_81cm"][k]]
        W.append(None if any(x is None for x in v) else (9 * v[0] + 18 * v[1] + 54 * v[2]) / 81)
    ref = max([x for x in W[:i0 + 1] if x is not None] or [0])
    w0 = next((W[k] for k in range(i0, -1, -1) if W[k] is not None), None)
    humedad = (w0 / ref) if (w0 and ref) else 0.8
    # lluvia media de los 30 días antes del inicio (flujo de fondo de TRIGRS)
    p30 = [v or 0 for v in h["precipitation"][max(0, i0 - 720):i0]]
    mm_dia30 = sum(p30) / max(1, len(p30)) * 24
    return {"t0": t[i0], "ahora": t[iahora] if iahora < len(t) else t[-1], "lluvia": lluvia, "humedad": round(humedad, 3),
            "w0": round(w0, 3) if w0 else None, "mm_dia30": round(mm_dia30, 1),
            "lluvia72_antes": round(sum(lluvia[:PASADO_H // BLOQUE_H]), 1), "lluvia72_despues": round(sum(lluvia[PASADO_H // BLOQUE_H:]), 1)}


# ---------- TRIGRS ----------
def tr_in(carpeta, fijos, zonas, lluvia_ms, crizero):
    nper = len(lluvia_ms)
    T = (PASADO_H + FUTURO_H) * 3600
    capt = [i * BLOQUE_H * 3600 for i in range(nper + 1)]
    salidas = [max(1, (PASADO_H + h) * 3600) for h in SALIDAS_H]
    L = ["Name of project (up to 255 characters)", "SAT Tolima TRIGRS", "tx, nmax, mmax, zones", f"1, 30, 100, {len(zonas)}",
         "nzs, zmin, uww, nper, t", f"10, 0.001, 9.8e3, {nper}, {T}",
         "zmax, depth, rizero, Min_Slope_Angle (degrees), Max_Slope_Angle (degrees)", f"-3.001, -2.4, {crizero:.3e}, 0., 90.0"]
    for i, z in enumerate(zonas, 1):
        L += [f"zone, {i}", "cohesion,phi,uws,diffus,K-sat,Theta-sat,Theta-res,Alpha",
              f"{z['c']:.4g}, {z['phi']:.4g}, {z['uws']:.4g}, {100 * z['ks']:.4g}, {z['ks']:.4g}, {z['ts']:.4g}, {z['tr']:.4g}, {z['alfa']:.4g}"]
    L += ["cri(1), cri(2), ..., cri(nper)", ", ".join(f"{x:.4e}" for x in lluvia_ms),
          "capt(1), capt(2), ..., capt(n), capt(n+1)", ", ".join(str(x) for x in capt)]
    g, f = (lambda n: os.path.join(carpeta, n)), (lambda n: os.path.join(fijos, n))     # f = archivos comunes a todas las corridas
    L += ["File name of slope angle grid (slofil)", f("slope.asc"), "File name of digital elevation grid (elevfil)", f("dem.asc"),
          "File name of property zone grid (zonfil)", f("zones.asc"), "File name of depth grid (zfil)", g("zmax.asc"),
          "File name of initial depth of water table grid (depfil)", g("depthwt.asc"),
          "File name of initial infiltration rate grid (rizerofil)", f("rizero.asc"),
          "List of file name(s) of rainfall intensity for each period, (rifil())"] + [f(f"ri{i + 1}.asc") for i in range(nper)]
    L += ["File name of grid of D8 runoff receptor cell numbers (nxtfil)", "no_input",
          "File name of list of cells defining runoff computation order (ndxfil)", "no_input",
          "File name of list of all runoff receptor cells (dscfil)", "no_input",
          "File name of list of runoff weighting factors (wffil)", "no_input",
          "Folder where output grid files will be stored (folder)", carpeta + "/out/",
          "Identification code to be added to names of output files (suffix)", "sat",
          "Save grid files of runoff? Enter T (.true.) or F (.false.)", "F",
          "Save grid of minimum factor of safety? Enter T (.true.) or F (.false.)", "T",
          "Save grid of depth of minimum factor of safety? Enter T (.true.) or F (.false.)", "T",
          "Save grid of pressure head at depth of minimum factor of safety? Enter T (.true.) or F (.false.)", "T",
          "Save grid of computed water table depth or elevation? Enter T (.true.) or F (.false.) followed by 'depth,' or 'eleva'", "T, depth",
          "Save grid files of actual infiltration rate? Enter T (.true.) or F (.false.)", "F",
          "Save grid files of unsaturated zone basal flux? Enter T (.true.) or F (.false.)", "F",
          "Save listing of pressure head and factor of safety (flag)", "0,1",
          "Number of times to save output grids", str(len(salidas)),
          "Times of output grids", ", ".join(f"{x}." for x in salidas),
          "Skip other timesteps? Enter T (.true.) or F (.false.)", "F",
          "Use analytic solution for fillable porosity? Enter T (.true.) or F (.false.)", "T",
          "Estimate positive pressure head in rising water table zone (i.e. in lower part of unsat zone)? Enter T (.true.) or F (.false.)", "T",
          "Use psi0=-1/alpha? Enter T (.true.) or F (.false.) (False selects the default value, psi0=0)", "F",
          "Log mass balance results? Enter T (.true.) or F (.false.)", "F",
          "Flow direction (Enter gener, slope, or hydro)", "slope",
          "Add steady background flux to transient infiltration rate to prevent drying beyond the initial conditions during periods of zero infiltration?", "T",
          "Specify file extension for output grids. Enter T (.true.) for .asc or F for .txt", "T",
          "Ignore negative pressure head in computing factor of safety (saturated infiltration only)? Enter T (.true.) or F (.false.)", "T",
          "Ignore height of capillary fringe in computing pressure head for unsaturated infiltration option? Enter T (.true.) or F (.false.)", "T",
          "Parameters for deep pressure-head estimate in SCOOPS ijz output: Depth below ground surface, pressure option", "-50.0,flow", ""]
    with open(os.path.join(carpeta, "tr_in.txt"), "w") as f:
        f.write("\n".join(L))


def correr_trigrs(carpeta):
    shutil.rmtree(os.path.join(carpeta, "out"), ignore_errors=True)
    os.makedirs(os.path.join(carpeta, "out"))
    out = sh(TRG, entrada="\n\n", cwd=carpeta, timeout=1500)
    if "TRIGRS finished" not in out:
        raise RuntimeError("TRIGRS no terminó: " + out[-600:])
    fs = []
    for k in range(1, len(SALIDAS_H) + 1):
        fs.append(leer_asc(os.path.join(carpeta, "out", f"TRfs_min_sat_{k}.asc")))
    return fs


class Cancelado(Exception):
    """el pedido cambió (otra área o se canceló) mientras se calculaba"""


def calcular(lat, lon, radio_km=3.0, trabajo=None, sigue=lambda: True):
    radio_km = max(1.0, min(5.0, float(radio_km or 3)))
    tmp = trabajo or tempfile.mkdtemp(prefix="trigrs-")
    os.makedirs(tmp, exist_ok=True)
    dlat = radio_km / 110.57
    dlon = radio_km / (111.32 * math.cos(math.radians(lat)))
    w, s = lon - dlon, lat - dlat
    nx, ny = int(round(2 * dlon / CELDA)), int(round(2 * dlat / CELDA))
    G = Grilla(w, s, nx, ny)
    G1 = Grilla(w - CELDA, s - CELDA, nx + 2, ny + 2)          # un borde de más para la pendiente
    t_ini = time.time()

    # 1. DEM y pendiente (gdaldem con escala grados -> metros)
    ig = None if DEM_URL else dem_sat.sitio_tif(G1.w, G1.s, G1.e, G1.n, tmp)
    srcs = [DEM_URL] if DEM_URL else [ig[0]] if ig else copernicus_tiles(G1.w, G1.s, G1.e, G1.n)
    dem_src = "DEM propio (" + os.path.basename(urllib.parse.urlparse(DEM_URL).path) + ")" if DEM_URL else ig[1] if ig else "Copernicus GLO-30 (30 m)"
    vrt = os.path.join(tmp, "dem_src.vrt")
    sh("gdalbuildvrt", "-q", "-overwrite", vrt, *srcs)
    dem1 = G1.warp(vrt, os.path.join(tmp, "dem1.tif"), "bilinear", "Float32", ("-dstnodata", "-9999"))
    sl1 = os.path.join(tmp, "slope1.tif")
    sh("gdaldem", "slope", "-q", "-s", f"{111320 * math.cos(math.radians(lat)):.1f}", dem1, sl1)
    dem = leer_tif(G.warp(dem1, os.path.join(tmp, "dem.tif"), "near"))
    pend = np.clip(np.nan_to_num(leer_tif(G.warp(sl1, os.path.join(tmp, "slope.tif"), "near")), nan=0.0), 0, 89)

    # 2. cobertura (WorldCover) y textura (SoilGrids)
    wc_vrt = os.path.join(tmp, "wc.vrt")
    sh("gdalbuildvrt", "-q", "-overwrite", wc_vrt, *worldcover_tiles(G.w, G.s, G.e, G.n))
    cob = np.nan_to_num(leer_tif(G.warp(wc_vrt, os.path.join(tmp, "cob.tif"), "mode")), nan=0).astype(int)
    fuente_suelo = "SoilGrids 2.0 (ISRIC, 250 m), 15-30 cm"
    try:
        arc = leer_tif(G.warp(soilgrids("clay"), os.path.join(tmp, "clay.tif"), "bilinear", "Float32")) / 10   # g/kg -> %
        are = leer_tif(G.warp(soilgrids("sand"), os.path.join(tmp, "sand.tif"), "bilinear", "Float32")) / 10
        if np.all(np.isnan(arc)) or np.nanmax(arc) <= 0:
            raise RuntimeError("SoilGrids sin datos")
        arc, are = np.nan_to_num(arc, nan=np.nanmedian(arc)), np.nan_to_num(are, nan=np.nanmedian(are))
    except Exception as ex:
        print("  SoilGrids no respondió, se usa suelo franco:", ex, flush=True)
        arc, are = np.full((ny, nx), 25.0), np.full((ny, nx), 40.0)
        fuente_suelo = "Suelo franco por defecto (SoilGrids no respondió)"
    # textura -> grupo (simplificación del triángulo USDA)
    tex = np.where(arc >= 40, 3, np.where(arc >= 27, 2, np.where((are >= 52) & (arc < 20), 0, 1)))
    raiz = np.vectorize(lambda c: WC_RAIZ.get(int(c), 1))(cob)
    agua = cob == 80
    # zonas TRIGRS = textura × raíces, numeradas solo las que aparecen (TRIGRS exige que la mayor sea el total)
    combo = tex * 3 + raiz
    usados = sorted(set(int(x) for x in np.unique(combo)))
    num = {c: i + 1 for i, c in enumerate(usados)}
    zonas_grid = np.vectorize(num.get)(combo).astype(float)
    base_zonas = []
    for c in usados:
        nombre_s, p = SUELOS[c // 3]
        nombre_r, cr = RAICES[c % 3]
        base_zonas.append({**p, "c": p["c"] + cr, "nombre": f"{nombre_s} · {nombre_r}"})

    # 3. profundidad del suelo según la pendiente (Saulnier y otros 1997: lineal en la tangente)
    t0, t1 = math.tan(math.radians(PEND_Z0)), math.tan(math.radians(PEND_Z1))
    zmax = Z_MAX - (Z_MAX - Z_MIN) * np.clip((np.tan(np.radians(pend)) - t0) / (t1 - t0), 0, 1)

    # 4. clima
    ahora = dt.datetime.now(TZ).replace(minute=0, second=0, microsecond=0)
    if os.environ.get("TRIGRS_HORA"):
        ahora = dt.datetime.fromisoformat(os.environ["TRIGRS_HORA"]).replace(tzinfo=TZ)
    om = clima(lat, lon)
    fuente_clima = lluvia_propia(om["hourly"], lat, lon, ahora)
    C = preparar_clima(om, ahora)
    # nivel freático inicial (72 h antes de ahora): con el suelo por debajo del 75 % de su máximo de 92 días, en la base del
    # suelo; en su máximo, a 55 % de la profundidad (la lluvia de las 72 h siguientes lo sube)
    frac = 1 - 0.45 * min(1, max(0, (C["humedad"] - 0.75) / 0.25))
    lluvia_ms = [mm / 1000 / (BLOQUE_H * 3600) for mm in C["lluvia"]]
    rizero = min(C["mm_dia30"] / 1000 / 86400 * 0.1, 0.5 * min(z["ks"] for z in base_zonas))
    print(f"  {nx}×{ny} celdas, {len(usados)} zona(s), humedad relativa {C['humedad']}, nivel freático a {frac:.0%} de la profundidad; "
          f"lluvia 72 h antes {C['lluvia72_antes']} mm, 72 h después {C['lluvia72_despues']} mm", flush=True)

    # archivos fijos
    mask = np.isnan(dem) | agua
    nanm = lambda a: np.where(mask, np.nan, a)
    G.escribir(os.path.join(tmp, "dem.asc"), nanm(dem), "%.1f")
    G.escribir(os.path.join(tmp, "slope.asc"), nanm(pend), "%.2f")
    G.escribir(os.path.join(tmp, "zones.asc"), nanm(zonas_grid), "%d")
    G.escribir(os.path.join(tmp, "rizero.asc"), nanm(np.full((ny, nx), rizero)))
    for i in range(len(lluvia_ms)):        # no se usan (cri ≥ 0 = lluvia uniforme), pero TRIGRS pide el nombre
        open(os.path.join(tmp, f"ri{i + 1}.asc"), "w").close()

    for f in ("TRgrid_size.txt", "TIgrid_size.txt", "GMgrid_size.txt"):     # lo escribe TRIGRS junto al DEM en la 1.ª corrida
        if os.path.exists(os.path.join(tmp, f)):
            os.remove(os.path.join(tmp, f))

    def una_corrida(nombre, zonas, fz):
        d = os.path.join(tmp, nombre)
        os.makedirs(d, exist_ok=True)
        z = np.clip(zmax * fz, 0.3, 5)
        G.escribir(os.path.join(d, "zmax.asc"), nanm(z), "%.3f")
        G.escribir(os.path.join(d, "depthwt.asc"), nanm(z * frac), "%.3f")
        tr_in(d, tmp, zonas, lluvia_ms, rizero)
        return correr_trigrs(d)

    # 5a. corrida con valores típicos -> FS (sola: deja escrito TRgrid_size.txt para las demás)
    fs_base = una_corrida("base", base_zonas, 1.0)
    print(f"  corrida base lista a los {time.time() - t_ini:.0f} s", flush=True)
    if not sigue():
        raise Cancelado()
    # 5b. Monte Carlo en paralelo (una corrida por núcleo): cohesión ×lognormal(σ 0,35), fricción ±2,5°,
    #     Ks ×lognormal(σ 0,8), profundidad ×N(1; 0,2)
    rnd = random.Random(f"{lat:.4f},{lon:.4f},{C['ahora']}")
    sorteos = []
    for k in range(CORRIDAS):
        fc, dphi, fk, fz = math.exp(rnd.gauss(0, 0.35)), rnd.gauss(0, 2.5), math.exp(rnd.gauss(0, 0.8)), max(0.5, rnd.gauss(1, 0.2))
        sorteos.append(([{**z, "c": z["c"] * fc, "phi": z["phi"] + dphi, "ks": z["ks"] * fk} for z in base_zonas], fz))

    def mc(k):
        if not sigue():
            return None
        try:
            return una_corrida(f"mc{k}", *sorteos[k])
        except Exception as ex:
            print("  corrida", k + 1, "falló:", str(ex)[:200], flush=True)
            return None
    fallas = [np.zeros((ny, nx)) for _ in SALIDAS_H]
    n_ok = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=os.cpu_count() or 2) as ex:
        for fs in ex.map(mc, range(CORRIDAS)):
            if fs is None:
                continue
            n_ok += 1
            for j, a in enumerate(fs):
                fallas[j] += np.nan_to_num(a, nan=99) < 1
    if not sigue():
        raise Cancelado()
    print(f"  {n_ok} corridas Monte Carlo listas a los {time.time() - t_ini:.0f} s", flush=True)

    def clase_fs(a):
        c = 1 + np.digitize(np.nan_to_num(a, nan=99), FS_CORTES)
        return np.where(mask | (pend < 5), 0, c)          # 0 = agua, sin dato o casi plano (< 5°)

    horas = []
    for j, hh in enumerate(SALIDAS_H):
        t = (ahora + dt.timedelta(hours=hh)).strftime("%Y-%m-%dT%H:%M")
        p = fallas[j] / max(1, n_ok)
        pc = np.where(mask | (pend < 5), 0, np.digitize(p, PROB_CORTES))      # 0 … 5
        cl = clase_fs(fs_base[j])
        vals = np.nan_to_num(fs_base[j], nan=99)[~mask & (pend >= 5)]
        horas.append({"t": t, "h": hh, "fs": "".join(str(int(x)) for x in cl.ravel()),
                      "prob": "".join(str(int(x)) for x in pc.ravel()),
                      "pct_inestable": round(100 * float(np.mean(vals < 1)) if vals.size else 0, 1),
                      "pct_prob": round(100 * float(np.mean(p[~mask & (pend >= 5)] >= 0.4)) if vals.size else 0, 1),
                      "lluvia_hasta": round(sum(C["lluvia"][:(PASADO_H + hh) // BLOQUE_H]), 1)})
        print(f"  {hh:+d} h: FS<1 en {horas[-1]['pct_inestable']} % · probabilidad ≥ 40 % en {horas[-1]['pct_prob']} %", flush=True)

    return {"v": 1, "lat": lat, "lon": lon, "radio_km": radio_km, "calculado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "modelo": "TRIGRS 2.1 (USGS) · infiltración no saturada + saturada, ladera infinita, sin enrutamiento de escorrentía",
            "dem": dem_src, "suelo": fuente_suelo, "cobertura": "ESA WorldCover 2021 (10 m) para la cohesión de raíces",
            "clima": fuente_clima,
            "corridas": n_ok, "grilla": {"w": G.w, "s": G.s, "e": G.e, "n": G.n, "nx": nx, "ny": ny},
            "inicio": C["t0"], "bloque_h": BLOQUE_H, "lluvia": C["lluvia"], "humedad": C["humedad"], "freatico": round(frac, 2),
            "lluvia72_antes": C["lluvia72_antes"], "lluvia72_despues": C["lluvia72_despues"],
            "zonas": [{"n": z["nombre"], "c": round(z["c"] / 1000, 1), "phi": z["phi"], "ks": z["ks"]} for z in base_zonas],
            "zona": "".join(chr(ord("a") + int(x) - 1) if not m else "-" for x, m in zip(zonas_grid.ravel(), mask.ravel())),
            # pendiente (°) y profundidad del suelo (dm) como un carácter por celda: código = 40 + valor
            "pend": "".join(chr(40 + int(min(86, round(x)))) for x in pend.ravel()),
            "prof": "".join(chr(40 + int(min(86, round(10 * x)))) for x in zmax.ravel()),
            "segundos": round(time.time() - t_ini), "horas": horas}


# ---------- Supabase ----------
def sb(path, method="GET", body=None, prefer=None):
    h = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json"}
    if prefer:
        h["Prefer"] = prefer
    return get_json(f"{SB}/rest/v1/{path}", headers=h, data=json.dumps(body).encode() if body is not None else None, method=method, intentos=1)


def pendientes():
    """las pedidas ("pendiente") y, cada 6 h, las pedidas en las últimas 24 h (pronóstico nuevo)"""
    rows = sb("deslizamiento_trigrs?select=incidente_id,lat,lon,radio_km,estado,pedido,corrido") or []
    ahora = dt.datetime.now(dt.timezone.utc)
    limite = (ahora - dt.timedelta(hours=REFRESCO_H, minutes=-10)).isoformat()
    hace24 = (ahora - dt.timedelta(hours=24)).isoformat()
    out = []
    for r in rows:
        if r["estado"] == "pendiente":
            out.append(r)
        elif r["estado"] in ("listo", "error") and (r["corrido"] or "") < limite and (r["pedido"] or "") > hace24:
            out.append(r)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--punto", nargs=2, type=float, metavar=("LAT", "LON"))
    ap.add_argument("--radio", type=float, default=3)
    ap.add_argument("--salida")
    ap.add_argument("--revisar", action="store_true", help="solo dice si hay trabajo (paso barato del Action)")
    a = ap.parse_args()
    if a.punto:
        r = calcular(a.punto[0], a.punto[1], a.radio)
        out = a.salida or "trigrs.json"
        with open(out, "w") as f:
            json.dump(r, f, separators=(",", ":"))
        print("guardado", out, os.path.getsize(out) // 1024, "KB")
        return
    if not KEY:
        sys.exit("Falta el secreto SUPABASE_SERVICE_ROLE_KEY")
    try:
        trabajo = pendientes()
    except urllib.error.HTTPError as ex:
        cuerpo = ex.read()[:300]
        print("No se pudo leer deslizamiento_trigrs:", ex.code, cuerpo)
        if ex.code != 404 and b"42P01" not in cuerpo and b"PGRST205" not in cuerpo:
            sys.exit("Corra supabase/deslizamiento-trigrs.sql en Supabase (permisos de service_role)")
        trabajo = []
    if a.revisar:
        print(f"{len(trabajo)} pedido(s)")
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a") as f:
                f.write(f"hay={'si' if trabajo else 'no'}\n")
        return
    hechos = set()
    for vuelta in range(4):                     # si alguien pide otra área mientras se calcula, se toma en la vuelta siguiente
        if vuelta:
            trabajo = [r for r in pendientes() if r["estado"] == "pendiente" and (r["incidente_id"], r["pedido"]) not in hechos]
        if not trabajo:
            break
        for r in trabajo:
            hechos.add((r["incidente_id"], r["pedido"]))
            procesar(r)


def procesar(r):
    iid = urllib.parse.quote(r["incidente_id"])
    # cada escritura exige que el pedido siga siendo el mismo y no cancelado: si alguien canceló o pidió otra área, no se pisa
    filtro = f"deslizamiento_trigrs?incidente_id=eq.{iid}&pedido=eq.{urllib.parse.quote(r['pedido'])}&estado=neq.cancelado"
    print(f"Plan {r['incidente_id']} ({r['lat']:.4f}, {r['lon']:.4f}, {r['radio_km']} km)", flush=True)
    if not sb(filtro + "&select=incidente_id", "PATCH", {"estado": "corriendo", "mensaje": None}, prefer="return=representation"):
        print("  el pedido cambió antes de empezar", flush=True)
        return
    ultimo = [0.0, True]

    def sigue():                                # se consulta como mucho cada 20 s
        if time.time() - ultimo[0] > 20:
            ultimo[0] = time.time()
            try:
                ultimo[1] = bool(sb(filtro + "&select=incidente_id"))
            except Exception:
                pass
        return ultimo[1]
    try:
        res = calcular(float(r["lat"]), float(r["lon"]), float(r["radio_km"] or 3), sigue=sigue)
        if not sb(filtro + "&select=incidente_id", "PATCH", {"estado": "listo", "resultado": res, "corrido": res["calculado"], "mensaje": None},
                  prefer="return=representation"):
            print("  cancelado o pedido otra área al terminar: no se guarda", flush=True)
    except Cancelado:
        print("  cancelado o pedido otra área: se deja", flush=True)
    except Exception as ex:
        print("  error:", ex, flush=True)
        sb(filtro, "PATCH", {"estado": "error", "mensaje": str(ex)[:500], "corrido": dt.datetime.now(dt.timezone.utc).isoformat()})

if __name__ == "__main__":
    main()
