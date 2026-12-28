#!/usr/bin/env python3
"""Lluvia y temperatura de cada día desde 1981, para la página 🎨 Visualización de datos (visualizacion.html).

  lluvia  CHIRPS v3.0 diario final, 0,05° (Climate Hazards Center, UCSB): satélite y pluviómetros. El total de cada cinco días se reparte
          entre los días con ERA5 («rnl»), por eso el mes es más seguro que un día suelto. Se lee solo el trozo del Tolima de cada
          archivo anual (NetCDF por HTTP, de a una petición y con pausas: el servidor contesta 429 si se le pide seguido).
  temp    ERA5-Land (ECMWF, Copernicus), 0,1°, por hora, copia abierta de Open-Meteo en AWS: media, máxima y mínima de cada día de
          Colombia (UTC-5).
  perales aeropuerto Perales de Ibagué (GHCN-Daily de NOAA, 1973 en adelante, con años sin datos): medido en tierra.
  ideam   estaciones automáticas del IDEAM (datos.gov.co, sin validar): temperatura leída cada hora y lluvia de cada 10 minutos. Un día vale
          con 20 horas o más. Entre el 29 de octubre de 2024 y el 24 de julio de 2026 la hora viene en UTC y aquí se corre. Quedan sin dato las lecturas imposibles y
          los pluviómetros que casi no marcan mientras llueve alrededor, o que marcan muchísimo más que toda la zona.

Los días que faltan quedan sin dato: nada se rellena. El promedio de un municipio pesa cada celda por la parte de su área que cae en él,
igual que tools/chirps_historico.py. Lo normal es el promedio 1991-2020 de cada día del año (xarray); el 29 de febrero, solo de los bisiestos.

Salida, data/visualizacion/ (.bin.gz = gzip de enteros de 16 bits little endian; -32768 = sin dato):
  indice.json                 fechas, cuadrículas, lugares, fuentes
  lugar/<clave>.bin.gz        4 planos de n días: lluvia (0,1 mm), media, máxima, mínima (0,1 °C)
  lluvia/<año>.bin.gz         días × filas × columnas (de sur a norte), 0,1 mm
  temp/<año>.bin.gz           3 planos (media, máxima, mínima) de días × filas × columnas, 0,1 °C
  normal.bin.gz               366 × celdas de lluvia (0,01 mm) y 3 × 366 × celdas de temperatura (0,01 °C)
  perales.bin.gz              4 planos como «lugar», desde 1973-01-01
  estacion/<código>.bin.gz    4 planos como «lugar», desde el primer día con dato de la estación (en el índice)

Uso: python3 tools/visualizacion_datos.py lluvia temp ideam arma [--todo]     (lo ya leído queda en VISUAL_TMP; en GitHub: visualizacion.yml)
Necesita numpy, xarray, h5netcdf, requests, omfiles, fsspec, s3fs y rasterio."""
import asyncio, calendar, csv, datetime as dt, gzip, io, json, multiprocessing, os, re, sys, time, unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import municipios, weights

RAIZ = Path(__file__).resolve().parent.parent
SAL = RAIZ / "data/visualizacion"
TMP = Path(os.environ.get("VISUAL_TMP", "/tmp/visualizacion"))
INI = dt.date(1981, 1, 1); D0 = (INI - dt.date(1970, 1, 1)).days
CAJA = (-76.15, 2.80, -74.35, 5.40)                 # O, S, E, N
NADA = -32768
PAUSA = float(os.environ.get("CHC_PAUSA", "6"))      # segundos entre peticiones al servidor del CHC
CHC = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/netcdf/byYear/"
ERA = "openmeteo/data/copernicus_era5_land/temperature_2m"
GHCN = "https://noaa-ghcn-pds.s3.amazonaws.com/csv/by_station/COM00080214.csv"
hoy = dt.datetime.now(dt.timezone.utc).date()
llano = lambda t: re.sub(r"[^a-z]+", "-", "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")).strip("-")


# ---------- lluvia: CHIRPS ----------
class Remoto(io.RawIOBase):
    """Un archivo del servidor del CHC, leído por trozos, de a una petición."""
    B = 1 << 20

    def __init__(self, url):
        import requests
        self.get, self.u, self.p, self.c = requests.get, url, 0, {}
        r = self.pide(0, 9); self.n = int(r.headers["content-range"].split("/")[1])

    def pide(self, a, b):
        w = 15
        for _ in range(40):
            try:
                r = self.get(self.u, timeout=90, headers={"Range": f"bytes={a}-{b}"})   # una conexión nueva cada vez: el servidor corta las que se quedan abiertas
                if r.status_code == 206 and len(r.content) == b - a + 1: time.sleep(PAUSA); return r
                if r.status_code == 404: raise FileNotFoundError(self.u)
                print("  otra vez", r.status_code, flush=True); time.sleep(w); w = min(90, w * 1.5)     # 429: más despacio
            except FileNotFoundError: raise
            except Exception as e: print("  otra vez", type(e).__name__, flush=True)  # noqa: BLE001 - cualquier fallo de red se intenta otra vez
            time.sleep(4)
        raise OSError("el servidor del CHC no contesta")

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.p
    def seek(self, o, w=0): self.p = o + (0, self.p, self.n)[w]; return self.p
    def readinto(self, b): d = self.read(len(b)); b[:len(d)] = d; return len(d)

    def read(self, n=-1):
        n = min(n if n >= 0 else self.n, self.n - self.p)
        if n <= 0: return b""
        a, z = self.p // self.B, (self.p + n - 1) // self.B; f = [k for k in range(a, z + 1) if k not in self.c]
        if f:
            d = self.pide(f[0] * self.B, min(self.n, (f[-1] + 1) * self.B) - 1).content
            for k in range(f[0], f[-1] + 1): self.c[k] = d[(k - f[0]) * self.B:(k - f[0] + 1) * self.B]
        o = b"".join(self.c[k] for k in range(a, z + 1))[self.p - a * self.B:][:n]; self.p += n; return o


def lluvia(todo):
    import xarray as xr
    (TMP / "chirps").mkdir(parents=True, exist_ok=True)
    for a in range(hoy.year, 1980, -1):
        p = TMP / f"chirps/{a}.npz"
        if p.exists() or (not todo and a < hoy.year - (hoy.month < 4)): continue
        try: f = Remoto(f"{CHC}chirps-v3.0.rnl.{a}.days_p05.nc")
        except FileNotFoundError: continue           # el año nuevo todavía no sale
        with xr.open_dataset(f, engine="h5netcdf") as d:
            q = d.precip.sel(latitude=slice(CAJA[1], CAJA[3]), longitude=slice(CAJA[0], CAJA[2])).load()
        np.savez_compressed(TMP / f"{a}.tmp.npz", v=q.values.astype("f4"), lat=q.latitude.values, lon=q.longitude.values, t=q.time.values.astype("datetime64[D]").astype(int))
        (TMP / f"{a}.tmp.npz").rename(p); print("lluvia", a, q.shape, flush=True)


# ---------- temperatura: ERA5-Land ----------
X0, X1 = round((CAJA[0] + 180) / .1), round((CAJA[2] + 180) / .1) + 1
Y0, Y1 = round((CAJA[1] + 90) / .1), round((CAJA[3] + 90) / .1) + 1
TLON, TLAT = np.arange(X0, X1) * .1 - 180, np.arange(Y0, Y1) * .1 - 90


async def lee_era(f):
    import fsspec, omfiles
    fs = fsspec.filesystem("s3", anon=True, asynchronous=True); ses = await fs.set_session()
    try:
        for i in range(4):
            try:
                r = await omfiles.OmFileReaderAsync.from_fsspec(fs, f"{ERA}/{f}.om")
                return await r.read_array((slice(Y0, Y1), slice(X0, X1), slice(None)))
            except Exception as e:  # noqa: BLE001
                if i == 3: raise
                print("otra vez", f, repr(e)[:120], flush=True); await asyncio.sleep(5 * (i + 1))
    finally: await ses.close()


def era(f):
    """Un archivo → días de Colombia: primer día, suma, máxima, mínima, horas (los días partidos se unen al armar)."""
    p = TMP / f"era/{f}.npz"
    if p.exists() and f.startswith("year"): return
    a = asyncio.run(lee_era(f)); k = int(f.split("_")[1])
    h = k * 504 if f.startswith("chunk") else (dt.date(k, 1, 1) - dt.date(1970, 1, 1)).days * 24
    d = (h - 5 + np.arange(a.shape[2])) // 24; n = int(d[-1] - d[0]) + 1; S, M, m, H = (np.zeros((n, *a.shape[:2]), "f4") for _ in range(4))
    for q in range(n):
        b = a[:, :, d == d[0] + q]; ok = ~np.isnan(b)
        S[q], H[q], M[q], m[q] = np.where(ok, b, 0).sum(2), ok.sum(2), np.where(ok, b, -99).max(2), np.where(ok, b, 99).min(2)
    np.savez_compressed(p, d0=d[0], S=S, M=M, m=m, H=H); print("temp", f, flush=True)


def temp(todo):
    import fsspec
    (TMP / "era").mkdir(parents=True, exist_ok=True)
    fs = fsspec.filesystem("s3", anon=True); hay = {Path(x).stem for x in fs.ls(ERA)}
    desde = 1981 if todo else hoy.year - (hoy.month < 4); ult = max(int(x[5:]) for x in hay if x.startswith("year_"))
    c0 = (dt.date(max(ult + 1, desde), 1, 1) - dt.date(1970, 1, 1)).days * 24 // 504
    A = [f"year_{a}" for a in range(desde, ult + 1) if f"year_{a}" in hay] + sorted(x for x in hay if x.startswith("chunk_") and int(x[6:]) >= c0)
    with ProcessPoolExecutor(4, mp_context=multiprocessing.get_context("spawn")) as ex: list(ex.map(era, A))


# ---------- estaciones del IDEAM (medido): datos.gov.co ----------
SODA = "https://www.datos.gov.co/resource/%s.json"
TEMPE, LLUVI, CATAL = "sbwg-7ju4", "s54a-sgyg", "hp9r-jxuu"
UTC0, CAMBIO = ((d - INI).days for d in (dt.date(2024, 10, 29), dt.date(2026, 7, 25)))      # entre esos días datos.gov.co trae la hora en UTC (visto en la hora del calor de todas las estaciones); antes y después, la de Colombia


def soda(ds, q, t=100, veces=4):
    import requests
    for i in range(veces):
        try:
            r = requests.get(SODA % ds, params={"$query": q}, timeout=t)
            if r.ok: return r.json()
            e = r.status_code
        except Exception as x: e = type(x).__name__  # noqa: BLE001
        if i < veces - 1: time.sleep(4 * (i + 1))
    print("sin respuesta", ds, e, q[-120:], flush=True); return None


def ideam(todo):
    """Por hora y estación: lo mínimo para el día (el servidor agrupa). Con --todo, la historia; si no, los últimos tres meses, y «arma» conserva lo ya publicado."""
    from concurrent.futures import ThreadPoolExecutor
    (TMP / "ideam").mkdir(parents=True, exist_ok=True); viejo = json.loads((SAL / "indice.json").read_text()) if (SAL / "indice.json").exists() else {}
    desde = dt.date(1981, 1, 1) if todo else (hoy - dt.timedelta(75)).replace(day=1)
    DON = "departamento in('Tolima','TOLIMA')"; prim = {TEMPE: {}, LLUVI: {}}
    dias = [dt.date(a, m, 10) for a in (range(2005, hoy.year + 1) if todo else [hoy.year]) for m in (3, 10)] + [hoy - dt.timedelta(k) for k in (4, 20, 40)]
    def hay(x):
        ds, d = x; return ds, d.year, soda(ds, f"select distinct codigoestacion where {DON} and fechaobservacion between '{d}' and '{d + dt.timedelta(2)}' limit 500", 60) or []
    with ThreadPoolExecutor(6) as ex:
        for ds, a, q in ex.map(hay, [(ds, d) for ds in prim for d in dias if d <= hoy]):
            for r in q: prim[ds][r["codigoestacion"]] = min(a, prim[ds].get(r["codigoestacion"], 9999))
    for e in viejo.get("estaciones", []): prim[TEMPE].setdefault(e["c"][1:], hoy.year); prim[LLUVI].setdefault(e["c"][1:], hoy.year)
    def baja(x):
        ds, c, a, s = x; p = TMP / f"ideam/{ds[:4]}_{c}_{a}_{s}{'' if todo else '_r'}.json"; ini, fin = max(dt.date(a, 1 + 6 * s, 1), desde), min(hoy, dt.date(a, 6 + 6 * s, 30 + s))
        if ini > fin or (p.exists() and a < hoy.year and todo): return
        que = "max(valorobservado) as x,min(valorobservado) as n,avg(valorobservado) as m" if ds == TEMPE else "sum(valorobservado) as s,max(valorobservado) as x"
        def trae(i, z):                              # si el servidor no alcanza, se parte el período en dos
            if ds == LLUVI and i.year >= 2018 and (z - i).days > 45: q = None      # lecturas cada 10 minutos o menos: medio año nunca alcanza
            else: q = soda(ds, f"select date_trunc_ymd(fechaobservacion) as d,date_extract_hh(fechaobservacion) as h,{que},count(*) as c where codigoestacion='{c}'{' and valorobservado!=0' if ds == TEMPE else ''} and fechaobservacion between '{i}T00:00:00' and '{z}T23:59:59' group by d,h limit 50000", 40, 1 if (z - i).days > 20 else 4)
            if q is not None or (z - i).days <= 20: return q
            k = i + (z - i) // 2; u, v = trae(i, k), trae(k + dt.timedelta(1), z); return None if u is None or v is None else u + v
        q = trae(ini, fin)
        if q is not None: p.write_text(json.dumps(q))
    with ThreadPoolExecutor(6) as ex: list(ex.map(baja, [(ds, c, a, s) for ds in prim for c, a0 in prim[ds].items() for a in range(desde.year if not todo else a0 - 1, hoy.year + 1) for s in (0, 1) if dt.date(a, 1 + 6 * s, 1) <= hoy]))


def horas(ds, c, col):
    """Lecturas por hora desde 1981: {columna: serie de horas}, con la hora tal como viene."""
    N = ((hoy - INI).days + 2) * 24; o = {k: np.full(N, np.nan) for k in col}
    for p in sorted((TMP / "ideam").glob(f"{ds[:4]}_{c}_*.json")):
        for r in json.loads(p.read_text()):
            i = (dt.date.fromisoformat(r["d"][:10]) - INI).days * 24 + int(r["h"])
            if 0 <= i < N:
                for k in col: o[k][i] = float(r[k])
    return o


def a_local(m):
    """Días en que la hora viene en UTC. Después del cambio de 2026 algunas estaciones siguieron en UTC unos meses: ahí decide la hora media del calor (cerca de las 14 h es local, cerca de las 19 h es UTC)."""
    g = m.reshape(-1, 24); mes = np.array([(INI + dt.timedelta(i)).year * 12 + (INI + dt.timedelta(i)).month for i in range(len(g))]); d = np.arange(len(g)); utc = (d >= UTC0) & (d < CAMBIO)
    for k in np.unique(mes[np.isfinite(g).any(1) & (d >= CAMBIO)]):
        b = g[mes == k]
        if (np.isfinite(b).sum(0) < 8).any(): continue
        t = np.nanmean(b, 0); f = (np.angle((t * np.exp(2j * np.pi * np.arange(24) / 24)).sum()) * 12 / np.pi) % 24
        if 11 <= f <= 22: utc[(mes == k) & (d >= CAMBIO)] = f > 16.7
    return utc


def corre(v, utc):
    """Pasa a hora de Colombia los días que vienen en UTC."""
    i = np.arange(len(v)); d = np.where(utc[i // 24], i - 5, i); s = np.full(len(v), np.nan); ok = np.isfinite(v) & (d >= 0); s[d[ok]] = v[ok]; return s


def resumen(w, falta, ini=INI):
    """[días con dato, primer año, último año, años completos, años con 300 días o más, meses completos]: la página ofrece solo los sitios que alcanzan para cada estilo."""
    j = np.nonzero(np.isfinite(w))[0]
    if not len(j): return [0]
    F = [ini + dt.timedelta(int(i)) for i in j]; a, m = np.unique([d.year for d in F], return_counts=True), np.unique([d.year * 12 + d.month - 1 for d in F], return_counts=True)
    return [len(j), F[0].year, F[-1].year, sum(int(k >= (366 if calendar.isleap(y) else 365) * (1 - falta)) for y, k in zip(*a)), int((a[1] >= 300).sum()), sum(int(k >= calendar.monthrange(q // 12, q % 12 + 1)[1] * (1 - falta)) for q, k in zip(*m))]


def nombre(s):
    """Nombre del catálogo, legible: «PARAMO DE YERBABUENA» → «Páramo de Yerbabuena», «ESPERANZA LA» → «La Esperanza»."""
    s = re.sub(r"[^\w\s.()-]", "", " ".join(s.split())).strip(" -").title(); s = re.sub(r"^(.*) (El|La|Las|Los)$", r"\2 \1", s); s = re.sub(r"(?<=\s)(De|Del)(?=\s)", lambda m: m[0].lower(), s); s = re.sub(r"(?<!del) Tolima$", "", s)
    for a, b in (("Jabalcon", "Jabalcón"), ("Pena ", "Peña "), ("Paramo", "Páramo"), ("Ibague", "Ibagué"), ("Villarica", "Villarrica"), ("Purificacion", "Purificación"), ("Batallon", "Batallón"), ("Demostracion", "Demostración"), ("Montezuma Aut", "Montezuma")): s = s.replace(a, b)
    return s


def estaciones(viejo, CH):
    """Lluvia, media, máxima y mínima de cada día y estación. Lo dudoso queda sin dato, nunca se corrige."""
    cat = {r["codigo"]: r for r in soda(CATAL, "select codigo,nombre,municipio,latitud,longitud,altitud where departamento in('Tolima','TOLIMA') limit 3000") or []}
    E = {e["c"][1:]: e for e in (viejo or {}).get("estaciones", [])}; cod = sorted({p.stem.split("_")[1] for p in (TMP / "ideam").glob("*.json")} | set(E)); nd = (hoy - INI).days + 2; D, UT = {}, {}; MU = {llano(k): k for k in CH}
    for c in cod:
        h = horas(TEMPE, c, "xnm"); UT[c] = a_local(h["m"]); x, n, m = (corre(h[k], UT[c]).reshape(-1, 24) for k in "xnm")
        mal = (x > 45) | (n < -10); vec = np.fmax(np.roll(x.ravel(), 1), np.roll(x.ravel(), -1)).reshape(-1, 24); mal |= x - vec > 10
        with np.errstate(all="ignore"): md = np.nanmedian(np.where(mal, np.nan, m), 0)      # cada hora contra la mediana de esa hora en la misma estación
        mal |= (x > md + 12) | (n < md - 9); x[mal] = n[mal] = m[mal] = np.nan
        with np.errstate(all="ignore"): Mx, Mn, Md = np.nanmax(np.where(np.isfinite(x), x, -99), 1), np.nanmin(np.where(np.isfinite(n), n, 99), 1), np.nanmean(np.where(np.isfinite(m).any(1)[:, None], m, 0), 1)
        ok = (np.isfinite(x).sum(1) >= 20) & (np.isfinite(x[:, 11:17]).sum(1) >= 5) & (np.isfinite(x[:, 3:8]).sum(1) >= 4) & (Mx - Mn > .5)
        r = horas(LLUVI, c, "sx"); s, mx = corre(r["s"], UT[c]).reshape(-1, 24), corre(r["x"], UT[c]).reshape(-1, 24); s[(s < 0) | (s > 150)] = np.nan
        L = np.where(np.isfinite(s).sum(1) >= 20, np.nansum(s, 1), np.nan); L[L > 300] = np.nan
        D[c] = np.stack([L, *(np.where(ok, q, np.nan) for q in (Md, Mx, Mn))])
    # lo ya publicado se conserva donde no hay lecturas nuevas; la revisión de pluviómetros solo toca los días leídos ahora (repetirla sobre lo ya revisado lo iría borrando)
    f0 = min((int(np.nonzero(np.isfinite(d[0]))[0][0]) for d in D.values() if np.isfinite(d[0]).any()), default=0)
    for c, e in E.items():
        p = SAL / f"estacion/{c}.bin.gz"
        if p.exists(): v = real(abre(p, (4, -1))); i = (dt.date.fromisoformat(e["inicio"]) - INI).days; q = D[c][:, i:i + v.shape[1]]; D[c][:, i:i + v.shape[1]] = np.where(np.isnan(q), v, q)
    # pluviómetro tapado o dañado: en 30 días suma menos del 10 % de la mediana de los cinco más cercanos (o de CHIRPS si no hay vecinos)
    pos = {c: (float(cat[c]["latitud"]), float(cat[c]["longitud"])) if c in cat and "latitud" in cat[c] else (E[c]["lat"], E[c]["lon"]) if c in E else None for c in cod}; V = np.ones(30); crudo = {c: D[c][0].copy() for c in cod}
    def suma(v): return np.convolve(np.nan_to_num(v), V)[29:nd], np.convolve(np.isfinite(v), V)[29:nd]
    S30 = {c: suma(crudo[c]) for c in cod}
    for c in cod:
        if pos[c] is None or not np.isfinite(crudo[c]).any(): continue
        s, k = S30[c]; cer = sorted((a for a in cod if a != c and pos[a]), key=lambda a: np.hypot(pos[a][0] - pos[c][0], pos[a][1] - pos[c][1])); A = np.array([np.where(S30[a][1] >= 27, S30[a][0] * 30 / np.maximum(S30[a][1], 1), np.nan) for a in cer]); m = np.full(len(s), np.nan)
        for i in np.nonzero(k >= 15)[0]:
            b = A[:, i]; b = b[np.isfinite(b)][:5]
            if len(b) >= 3: m[i] = np.median(b) * k[i] / 30
        ch = CH.get(MU.get(llano(cat.get(c, E.get(c, {})).get("municipio") or "")))
        if ch is not None:      # más de 150 mm en un día en que CHIRPS casi no ve lluvia en el municipio (ni la víspera ni al otro día): lectura mala
            u = np.nan_to_num(np.pad(ch, (0, max(0, nd - len(ch))), constant_values=np.nan)[:nd], nan=999); w = np.nonzero((crudo[c][:nd] > 150) & (np.maximum(u, np.maximum(np.roll(u, 1), np.roll(u, -1))) < 20))[0]; D[c][0, w[w >= f0]] = np.nan
        if ch is not None: cs, ck = suma(np.where(np.isfinite(crudo[c]), np.pad(ch, (0, max(0, nd - len(ch))), constant_values=np.nan)[:nd], np.nan)); m = np.where(np.isnan(m) & (ck >= 15) & (cs >= 60), cs, m)
        loco = (ck >= 15) & (s > cs + 400) & (s > 3 * cs) if ch is not None else np.zeros(len(s), bool)      # aparato disparado: 30 días con mucha más lluvia de la que cayó en la zona
        for i in np.nonzero(((k >= 15) & (m >= 20) & (s < .1 * m)) | loco)[0]: D[c][0, max(i, f0):i + 30] = np.nan
    S = []
    for c in cod:
        v = D[c]; ok = np.isfinite(v).any(0)
        if max(np.isfinite(v[0]).sum(), np.isfinite(v[2]).sum()) < 300 or pos[c] is None:
            print("  pocas lecturas, no se usa:", c, cat.get(c, {}).get("nombre")); continue
        i, z = np.nonzero(ok)[0][[0, -1]]; guarda(SAL / f"estacion/{c}.bin.gz", entero(v[:, i:z + 1], 10)); q = cat.get(c, {}); ns = E[c]["n"] if c in E else nombre(re.sub(r"\s*-?\s*AUT\b.*|\s*\[.*", "", q["nombre"], flags=re.I))
        S.append({"c": "e" + c, "n": ns, "municipio": MU.get(llano(q.get("municipio") or ""), q.get("municipio")) or E[c]["municipio"], "lat": round(pos[c][0], 4), "lon": round(pos[c][1], 4), "alt": int(float(q["altitud"])) if q.get("altitud") else E.get(c, {}).get("alt"), "inicio": str(INI + dt.timedelta(int(i))), "n_dias": int(z - i + 1), "t": resumen(v[2], .15), "r": resumen(v[0], .03)})
        print("  estación", c, ns, S[-1]["municipio"], "temp", S[-1]["t"], "lluvia", S[-1]["r"], "máx", np.nanmax(v[2]) if S[-1]["t"][0] else "-", "mín", np.nanmin(v[3]) if S[-1]["t"][0] else "-", "lluvia máx", np.nanmax(v[0]) if S[-1]["r"][0] else "-")
    return S


# ---------- armar ----------
def guarda(p, a):
    p.parent.mkdir(parents=True, exist_ok=True); b = np.ascontiguousarray(a, "<i2").tobytes()
    if p.exists() and gzip.decompress(p.read_bytes()) == b: return
    p.write_bytes(gzip.compress(b, 9, mtime=0))


abre = lambda p, forma: np.frombuffer(gzip.decompress(p.read_bytes()), "<i2").reshape(forma)
entero = lambda a, e: np.where(np.isnan(a), NADA, np.rint(np.nan_to_num(a) * e)).astype("i2")
real = lambda a: np.where(a == NADA, np.nan, a / 10)


def arma():
    import xarray as xr
    CLON, CLAT = np.arange(round((CAJA[0] + 180) / .05), round((CAJA[2] + 180) / .05)) * .05 - 180 + .025, np.arange(round((CAJA[1] + 60) / .05), round((CAJA[3] + 60) / .05)) * .05 - 60 + .025
    viejo = json.loads((SAL / "indice.json").read_text()) if (SAL / "indice.json").exists() else None
    n = (hoy - INI).days + 1; R = np.full((n, len(CLAT), len(CLON)), np.nan, "f4"); T = np.full((3, n, len(TLAT), len(TLON)), np.nan, "f4")
    i0 = lambda a: (dt.date(a, 1, 1) - INI).days
    if viejo:                                          # lo de los años ya publicados
        for a in range(1981, hoy.year + 1):
            for c, G, forma in (("lluvia", R[None], (-1, len(CLAT), len(CLON))), ("temp", T, (3, -1, len(TLAT), len(TLON)))):
                p = SAL / f"{c}/{a}.bin.gz"
                if p.exists():
                    v = real(abre(p, forma)); v = v[None] if c == "lluvia" else v; G[:, i0(a):i0(a) + v.shape[1]] = v
    for p in sorted((TMP / "chirps").glob("????.npz")):
        z = np.load(p); assert np.allclose(z["lat"], CLAT, atol=1e-3) and np.allclose(z["lon"], CLON, atol=1e-3)
        R[z["t"] - D0] = np.where(z["v"] < 0, np.nan, z["v"])
    A = {}                                             # días partidos entre dos archivos de ERA5-Land
    ult = max((int(p.stem[5:]) for p in (TMP / "era").glob("year_*.npz")), default=2021); corte = (dt.date(ult + 1, 1, 1) - dt.date(1970, 1, 1)).days
    for p in sorted((TMP / "era").glob("*.npz"), key=lambda p: (p.stem[0] == "c", p.stem)):
        z = np.load(p); d0, Z = int(z["d0"]), {k: z[k] for k in "SMmH"}
        for q in range(len(Z["S"])):
            d = d0 + q
            if (p.stem[0] == "c") == (d < corte): continue      # los «chunk» solo valen después del último año completo
            s, M, m, h = (Z[k][q] for k in "SMmH"); b = A.get(d)
            A[d] = (s, M, m, h) if b is None else (b[0] + s, np.maximum(b[1], M), np.minimum(b[2], m), b[3] + h)
    for d, (s, M, m, h) in A.items():
        if 0 <= d - D0 < n:
            ok = h >= 24 if d != corte - 1 else h >= 19        # el 31 dic del último año completo llega solo hasta las 19 h
            T[:, d - D0] = np.where(ok, [s / np.maximum(h, 1), M, m], T[:, d - D0])     # un día a medias no borra el ya publicado
    sirve = lambda G: int(np.nonzero(np.isfinite(G).any(axis=(-1, -2)))[0].max()) + 1
    nr, nt = sirve(R), sirve(T[0]); n = max(nr, nt); R, T = R[:n], T[:, :n]; fecha = lambda i: str(INI + dt.timedelta(i - 1))
    print("lluvia hasta", fecha(nr), "· temperatura hasta", fecha(nt), "· días sin dato", int(np.isnan(R[:nr]).all((1, 2)).sum()), int(np.isnan(T[0, :nt]).all((1, 2)).sum()))
    falta = [i for i in range(nr) if np.isnan(R[i]).all()]
    if len(falta) > 40: sys.exit(f"Faltan {len(falta)} días de lluvia: no se publica")

    W = {k: weights(CLON, CLAT, p) for k, p in municipios(RAIZ / "index.html").items()}; W = {"Tolima": np.minimum(sum(W.values()), 1), **W}
    V = {k: weights(TLON, TLAT, p) for k, p in municipios(RAIZ / "index.html").items()}; V = {"Tolima": np.minimum(sum(V.values()), 1), **V}
    media = lambda G, w: np.nansum(G * w, axis=(-1, -2)) / np.where(np.isfinite(G), w, 0).sum((-1, -2)).clip(1e-9) if w.any() else None
    vacio = np.isnan(R).all((1, 2)), np.isnan(T[0]).all((1, 2)); CH = {}
    for k in W:
        r = np.where(vacio[0], np.nan, media(R, W[k])); t = np.where(vacio[1], np.nan, media(T, V[k])); CH[k] = r
        guarda(SAL / f"lugar/{llano(k)}.bin.gz", np.concatenate([entero(r, 10), *entero(t, 10)]))
    # en los mapas solo quedan las celdas del Tolima y dos alrededor, las que necesita el suavizado
    for G, w in ((R, W["Tolima"]), (T, V["Tolima"])):
        m = w > 0
        for _ in range(2): q = np.pad(m, 1); m = m | q[:-2, 1:-1] | q[2:, 1:-1] | q[1:-1, :-2] | q[1:-1, 2:]
        G[..., ~m] = np.nan
    for a in range(1981, (INI + dt.timedelta(n - 1)).year + 1):
        i, j = i0(a), i0(a + 1)
        if i < nr: guarda(SAL / f"lluvia/{a}.bin.gz", entero(R[i:min(j, nr)], 10))
        if i < nt: guarda(SAL / f"temp/{a}.bin.gz", entero(T[:, i:min(j, nt)], 10))

    # lo normal de cada día del año, 1991-2020 (clave mmdd: el 1 de marzo es siempre el mismo puesto)
    t = np.array([INI + dt.timedelta(i) for i in range(i0(1991), i0(2021))], "datetime64[ns]")
    ds = xr.Dataset({"r": (("t", "y", "x"), R[i0(1991):i0(2021)]), "T": (("v", "t", "b", "l"), T[:, i0(1991):i0(2021)])}, coords={"t": t})
    ds = ds.assign_coords(md=("t", (ds.t.dt.month * 100 + ds.t.dt.day).values)).groupby("md").mean("t")
    assert ds.sizes["md"] == 366
    guarda(SAL / "normal.bin.gz", np.concatenate([entero(ds.r.transpose("md", "y", "x").values, 100).ravel(), entero(ds["T"].transpose("v", "md", "b", "l").values, 100).ravel()]))

    pi, pn = dt.date(1973, 1, 1), 0
    try:
        import requests
        q = requests.get(GHCN, timeout=120); q.raise_for_status(); C = {"PRCP": 0, "TAVG": 1, "TMAX": 2, "TMIN": 3}; P = np.full((4, (hoy - pi).days + 1), NADA, "i2")
        for r in csv.DictReader(io.StringIO(q.text)):
            if r["ELEMENT"] in C and not r["Q_FLAG"]:
                j = (dt.datetime.strptime(r["DATE"], "%Y%m%d").date() - pi).days; P[C[r["ELEMENT"]], j] = int(r["DATA_VALUE"]); pn = max(pn, j + 1)
        guarda(SAL / "perales.bin.gz", P[:, :pn])
    except Exception as e:  # noqa: BLE001 - la estación puede faltar: queda la copia anterior
        print("perales:", e); pn = viejo["perales"]["n"] if viejo else 0
    try: EST = estaciones(viejo, CH)
    except Exception as e:  # noqa: BLE001 - datos.gov.co puede fallar: quedan las estaciones ya publicadas
        print("estaciones:", type(e).__name__, e); EST = (viejo or {}).get("estaciones", [])
    pv = real(abre(SAL / "perales.bin.gz", (4, -1)))
    pesos = lambda P: [[[int(i), round(float(w), 2)] for i, w in enumerate(P[k].ravel()) if w > 0] for k in W]     # celdas de cada lugar: el navegador promedia con los mismos pesos
    red = lambda v: [round(float(x), 3) for x in v]
    (SAL / "indice.json").write_text(json.dumps({"actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "inicio": str(INI), "n": n, "lluvia": {"fin": fecha(nr), "lon0": red(CLON)[0], "lat0": red(CLAT)[0], "paso": .05, "nx": len(CLON), "ny": len(CLAT), "pesos": pesos(W)},
        "temp": {"fin": fecha(nt), "lon0": red(TLON)[0], "lat0": red(TLAT)[0], "paso": .1, "nx": len(TLON), "ny": len(TLAT), "pesos": pesos(V)}, "perales": {"inicio": str(pi), "n": pn, "t": resumen(pv[2], .15, pi), "r": resumen(pv[0], .03, pi)}, "estaciones": EST,
        "lugares": [[k, llano(k)] for k in W]}, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    A = sys.argv[1:]; todo = "--todo" in A or not (SAL / "indice.json").exists()
    if "lluvia" in A: lluvia(todo)
    if "temp" in A: temp(todo)
    if "ideam" in A: ideam(todo)
    if "arma" in A: arma()
