#!/usr/bin/env python3
"""Sondeos (perfiles verticales del aire) para 🎈 Sondeo del Visor de lluvia 3D (sondeo-lluvia.js).

  modelo   GFS de NOAA, 0,25° (unos 28 km), cada 3 horas hasta 72 h, de la copia abierta de NOAA en AWS (noaa-gfs-bdp-pds). De cada archivo
           de 500 MB solo se bajan los campos que hacen falta. Van también las horas de las últimas 24 h, cada una con la corrida más nueva
           que la pronosticó.
  medido   el globo que sueltan en Bogotá, aeropuerto El Dorado (OMM 80222), del archivo de la Universidad de Wyoming.

Se copian tal como los publica NOAA: CAPE, CIN, índice de levantamiento, agua total y altura de 0 °C. Aquí solo se calcula:
  · el punto de rocío, de la humedad específica (Bolton 1980)
  · la línea de la burbuja de aire que sube desde el suelo, para el dibujo (MetPy, parcel_profile)
  · el índice Gálvez-Davison (GDI) de NOAA WPC para el trópico, con el programa de MetPy, y solo donde el suelo del modelo está a 950 hPa
    o más: sus autores dicen que, en rigor, solo vale allí.

  python3 tools/sondeos.py hacer CARPETA [ANTERIOR]   escribe CARPETA/indice.json, una <fila>-<columna>.json por cuadro y globo.json;
                                                      sale con código 3 si no hay nada nuevo
  python3 tools/sondeos.py normal [DÍAS]              tools/sondeo-normal.json.gz: percentiles de cada mes y hora desde abril de 2021, para decir
                                                      si un valor es alto o bajo para ese sitio. Una vez al año basta (baja unos 20 GB)
Necesita numpy, eccodes, eccodeslib y metpy."""
import datetime as dt, gzip, http.client, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
import numpy as np

S3 = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/"
LAT, LON = np.arange(2.75, 5.51, .25), np.arange(-76.25, -74.24, .25)      # centros de los cuadros: el Tolima y Bogotá
F0, C0 = round((90 - LAT[0]) * 4), round((LON[0] + 360) * 4)
NIV = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200, 150, 100]
SUP = {"ps": "PRES:surface", "zs": "HGT:surface", "t2": "TMP:2 m above ground", "q2": "SPFH:2 m above ground", "u10": "UGRD:10 m above ground", "v10": "VGRD:10 m above ground",
       "cape": "CAPE:surface", "cin": "CIN:surface", "capeu": "CAPE:255-0 mb above ground", "cinu": "CIN:255-0 mb above ground", "li": "LFTX:surface",
       "agua": "PWAT:entire atmosphere (considered as a single layer)", "cero": "HGT:0C isotherm"}
PASO, ATRAS, ADELANTE = 3, 24, 72
H = dt.timedelta(hours=1)
UTC = dt.timezone.utc
NORMAL = Path(__file__).resolve().parent / "sondeo-normal.json.gz"
REC = [q / 100 for q in (10, 25, 50, 75, 90)]


def baja(url, rango=None, n=5):
    for i in range(n):
        try:
            r = urllib.request.Request(url, headers={"User-Agent": "sondeos/1.0", **({"Range": f"bytes={rango[0]}-{rango[1]}"} if rango else {})})
            with urllib.request.urlopen(r, timeout=60) as f: b = f.read()
            if rango and rango[1] != "" and len(b) != rango[1] - rango[0] + 1: raise OSError("incompleto")
            return b
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None
            if i == n - 1: raise
        except (OSError, http.client.HTTPException):
            if i == n - 1: raise
        time.sleep(1.5 * 2 ** i)


def ruta(c, h): return f"{S3}gfs.{c:%Y%m%d}/{c:%H}/atmos/gfs.t{c:%H}z.pgrb2.0p25.f{h:03d}"


def campos(c, h, quiero):
    """{nombre: filas × columnas, de sur a norte} de un archivo, bajando solo sus trozos. None si el archivo no está o le falta un campo."""
    import eccodes as ec
    t = baja(ruta(c, h) + ".idx")
    if not t: return None
    L = [x.split(":") for x in t.decode().strip().split("\n")]; ini = [int(x[1]) for x in L] + [""]; P = []
    inv = {v: k for k, v in quiero.items()}; vistos = set()
    for i, x in enumerate(L):
        k = inv.get(f"{x[3]}:{x[4]}")
        if k and k not in vistos: vistos.add(k); P.append((ini[i], ini[i + 1] - 1 if ini[i + 1] != "" else "", k))
    if len(vistos) < len(quiero): return None
    G = []                                                                 # trozos seguidos, o casi: una sola descarga
    for a, b, k in P:
        if G and a - G[-1][1] < 3e5: G[-1][1] = b; G[-1][2].append((a, b, k))
        else: G.append([a, b, [(a, b, k)]])
    with ThreadPoolExecutor(8) as ex: B = list(ex.map(lambda g: baja(ruta(c, h), (g[0], g[1])), G))
    o = {}
    for (a0, _, ms), b in zip(G, B):
        for a, z, k in ms:
            m = ec.codes_new_from_message(b[a - a0:z - a0 + 1])
            if ec.codes_get(m, "Ni") != 1440 or ec.codes_get(m, "Nj") != 721 or ec.codes_get(m, "latitudeOfFirstGridPointInDegrees") != 90 or ec.codes_get(m, "longitudeOfFirstGridPointInDegrees") != 0: raise ValueError("otra cuadrícula")
            ec.codes_set(m, "missingValue", 9.999e20); v = ec.codes_get_values(m).reshape(721, 1440); ec.codes_release(m)
            v = v[F0 - len(LAT) + 1:F0 + 1, C0:C0 + len(LON)][::-1]; o[k] = np.where(v > 1e20, np.nan, v)
    return o


def rocio(p, q):
    """Punto de rocío en °C de la presión (hPa) y la humedad específica (kg/kg)."""
    e = np.maximum(q, 1e-9) * p / (.622 + .378 * np.maximum(q, 1e-9)); x = np.log(e / 6.112)
    return 243.5 * x / (17.67 - x)


def prepara(a):
    """Los campos de una hora → una lista por cuadro, con los niveles por encima del suelo del modelo."""
    import warnings
    import metpy.calc as mc
    from metpy.units import units as U
    warnings.filterwarnings("ignore"); O = {}; r = lambda v, d=1: None if v is None or not np.isfinite(v) else round(float(v), d) if d else int(round(float(v)))
    for i in range(len(LAT)):
        for j in range(len(LON)):
            g = lambda k: float(a[k][i, j]); ps = g("ps") / 100; t2 = g("t2") - 273.15; d2 = min(t2, float(rocio(ps, g("q2"))))
            N = [[p, g(f"h{p}"), g(f"t{p}") - 273.15, float(rocio(p, g(f"q{p}"))), g(f"u{p}"), g(f"v{p}")] for p in NIV]; gdi = None
            if ps >= 950:
                P = np.array([n[0] for n in N if n[0] <= 1000]); T = np.array([n[2] for n in N]); q = np.array([g(f"q{p}") for p in NIV])
                gdi = float(mc.galvez_davison_index(P * U.hPa, T * U.degC, (q / (1 - q)) * U.dimensionless, ps * U.hPa).m)
            N = [n for n in N if n[0] < ps - 1]; pp = np.array([ps] + [n[0] for n in N])
            bur = mc.parcel_profile(pp * U.hPa, t2 * U.degC, d2 * U.degC).to("degC").m; lp, lt = mc.lcl(ps * U.hPa, t2 * U.degC, d2 * U.degC)
            O[i, j] = {"s": [r(ps), r(g("zs"), 0), r(t2), r(d2), r(g("u10")), r(g("v10"))],
                       "n": [[n[0], r(n[1], 0), r(n[2]), r(min(n[2], n[3])), r(n[4]), r(n[5]), r(b)] for n, b in zip(N, bur[1:])], "nca": [r(lp.m_as("hPa")), r(lt.m_as("degC"))],
                       **{k: r(g(k), d) for k, d in (("cape", 0), ("cin", 0), ("capeu", 0), ("cinu", 0), ("li", 1), ("agua", 1), ("cero", 0))}, "gdi": r(gdi)}
    return O


TODO = {**SUP, **{f"{v}{p}": f"{n}:{p} mb" for v, n in (("t", "TMP"), ("q", "SPFH"), ("h", "HGT"), ("u", "UGRD"), ("v", "VGRD")) for p in NIV}}


def una(x):
    c, h = x; a = campos(c, h, TODO); return x, a and prepara(a)


def corrida():
    """La más nueva que ya tiene sus 72 horas."""
    a = dt.datetime.now(UTC).replace(minute=0, second=0, microsecond=0); a -= a.hour % 6 * H
    for k in range(8):
        if baja(ruta(a - k * 6 * H, ADELANTE) + ".idx"): return a - k * 6 * H
    raise SystemExit("NOAA no tiene ninguna corrida completa de los últimos dos días")


# ---------- el globo de Bogotá ----------
def globo(desde=0):
    """El sondeo medido más nuevo de los últimos 4 días, si es posterior a «desde». None si no hay. Pocas preguntas: el servidor de Wyoming las limita."""
    a = dt.datetime.now(UTC); c = a.replace(hour=a.hour // 12 * 12, minute=0, second=0, microsecond=0)
    for k in range(8):
        t = c - k * 12 * H
        if t.timestamp() <= desde: return None
        try: x = baja("https://weather.uwyo.edu/wsgi/sounding?" + urllib.parse.urlencode({"datetime": f"{t:%Y-%m-%d %H}:00:00", "id": "80222", "src": "FM35", "type": "TEXT:LIST"}), n=1)
        except urllib.error.HTTPError as e:
            if e.code == 400: continue                                      # a esa hora no hubo globo
            raise
        g = x and lee_globo(x.decode("utf-8", "replace"))
        if g: return {"t": int(t.timestamp()), **g}


def lee_globo(x):
    m = re.search(r"<PRE>(.*?)</PRE>", x, re.S | re.I)
    if not m: return None
    N = []
    for l in m[1].split("\n"):
        v = l.split()
        if len(v) < 8 or not re.fullmatch(r"[\d.]+", v[0]): continue
        try: p, z, t, d = map(float, v[:4]); w, s = float(v[6]), float(v[7])
        except ValueError: continue
        N.append([p, z, t, d, w, s])
    N = [n for n in N if n[0] >= 100]
    if len(N) < 8 or N[-1][0] > 400: return None
    u = 1 if "m/s" in m[1] else .514444
    F = [N[0]]                                                              # basta un nivel cada 8 hPa
    for n in N[1:]:
        if F[-1][0] - n[0] >= 8: F.append(n)
    return {"n": [[round(n[0], 1), round(n[1]), round(n[2], 1), round(n[3], 1), round(float(-n[5] * u * np.sin(np.radians(n[4]))), 1), round(float(-n[5] * u * np.cos(np.radians(n[4]))), 1)] for n in F]}


def compara(g, m):
    """Diferencia media, sin signo, entre el modelo y el globo en los niveles que tienen los dos, hasta 300 hPa."""
    G = np.array(g["n"])[::-1]; f = lambda k, p: np.interp(np.log(p), np.log(G[:, 0]), G[:, k])
    N = [n for n in m["n"] if n[0] >= 300 and n[0] < G[-1, 0]]
    if not N: return None
    return {"dt": round(float(np.mean([abs(n[2] - f(2, n[0])) for n in N])), 1), "dd": round(float(np.mean([abs(n[3] - f(3, n[0])) for n in N])), 1), "niveles": len(N)}


def hacer(sal, ant=None):
    c = corrida(); v = [c + h * H for h in range(0, ADELANTE + 1, PASO)]; A, IA = {}, {}
    if ant and (Path(ant) / "indice.json").exists():
        IA = json.loads((Path(ant) / "indice.json").read_text())
        if IA.get("v") == 1 and IA["lat"] == LAT.tolist() and IA["lon"] == LON.tolist():
            for i in range(len(LAT)):
                for j in range(len(LON)): A[i, j] = {h["t"]: h for h in json.loads((Path(ant) / f"{i}-{j}.json").read_text())["horas"]}
    ga = IA.get("globo"); g = None
    try: g = globo(ga["t"] if ga else 0)
    except Exception as e: print("globo:", repr(e)[:200], flush=True)     # noqa: BLE001  sin globo el modelo sale igual
    if A and IA["corrida"] == int(c.timestamp()) and not g: print("nada nuevo"); return 3
    limite = dt.datetime.now(UTC) - (ATRAS + PASO) * H; T = [(c, int((t - c) / H)) for t in v]
    p = c - PASO * H
    while p >= limite: q = p - p.hour % 6 * H; T.append((q, int((p - q) / H))); p -= PASO * H
    O = {k: dict(x) for k, x in A.items()} or {(i, j): {} for i in range(len(LAT)) for j in range(len(LON))}
    T = [x for x in T if (h := O[0, 0].get(int((x[0] + x[1] * H).timestamp()))) is None or h["c"] < int(x[0].timestamp())]
    with ProcessPoolExecutor(4) as ex:
        for (cc, h), r in ex.map(una, T):
            if r is None: print("falta", cc, h, flush=True); continue
            t = int((cc + h * H).timestamp())
            for k, x in r.items(): O[k][t] = {"t": t, "c": int(cc.timestamp()), **x}
    fut = [t for t in O[0, 0] if t >= int(c.timestamp())]
    if len(fut) < 20: raise SystemExit("la corrida llegó incompleta: no se publica")
    if NORMAL.exists():                                                     # lo usual de cada cuadro en ese mes y esa hora
        J = json.loads(gzip.decompress(NORMAL.read_bytes())); Z = {k: np.array(J[k]).reshape(12, 8, len(LAT), len(LON), 5) for k in ("agua", "capeu", "cinu")}
        for (i, j), x in O.items():
            for t, h in x.items(): d = dt.datetime.fromtimestamp(t, UTC); h["nor"] = {k: z[d.month - 1, d.hour // 3, i, j].tolist() for k, z in Z.items()}
    sal = Path(sal); sal.mkdir(parents=True, exist_ok=True)
    for (i, j), x in O.items(): (sal / f"{i}-{j}.json").write_text(json.dumps({"lat": float(LAT[i]), "lon": float(LON[j]), "horas": [x[t] for t in sorted(x) if t >= limite.timestamp()]}, separators=(",", ":")))
    if g:
        # contra lo que el modelo dijo 6 horas antes: a la hora del globo el modelo ya usa ese mismo globo, y no sería una prueba
        m = una((dt.datetime.fromtimestamp(g["t"], UTC) - 6 * H, 6))[1]; g["modelo"] = m and compara(g, m[int(np.argmin(abs(LAT - 4.70))), int(np.argmin(abs(LON + 74.15)))])
    else: g = ga
    (sal / "indice.json").write_text(json.dumps({"v": 1, "corrida": int(c.timestamp()), "hecho": int(time.time()), "lat": LAT.tolist(), "lon": LON.tolist(), "suelo": [[O[i, j][max(O[i, j])]["s"][1] for j in range(len(LON))] for i in range(len(LAT))], "globo": g}, separators=(",", ":")))
    print("corrida", c, "·", len(O[0, 0]), "horas ·", "globo", g and dt.datetime.fromtimestamp(g["t"], UTC)); return 0


# ---------- lo normal ----------
NOR = {k: SUP[k] for k in ("cape", "capeu", "cin", "cinu", "li", "agua")}
def un_dia(d):
    """Las 8 horas de un día: 00, 06, 12 y 18 UTC con el pronóstico a 6 horas, y las intermedias con el de 3."""
    o = {}
    for hv in range(0, 24, 3):
        t = dt.datetime.combine(d, dt.time(hv), UTC); h = 6 if hv % 6 == 0 else 3
        try: a = campos(t - h * H, h, NOR)
        except Exception as e: print(t, repr(e)[:120], flush=True); a = None  # noqa: BLE001
        if a: o[hv] = np.stack([a[k] for k in NOR]).astype("f4")
    return d, o


def normal(cada=2):
    D = []; d = dt.date(2021, 4, 1); fin = dt.date.today() - dt.timedelta(1)
    while d <= fin: D.append(d); d += dt.timedelta(cada)
    Q = {}; n = 0
    with ProcessPoolExecutor(12) as ex:
        for d, o in ex.map(un_dia, D):
            for h, a in o.items(): Q.setdefault((d.month, h), []).append((d.year, a))
            n += 1; n % 50 or print(n, len(D), flush=True)
    np.savez_compressed("/tmp/sondeo-normal.npz", **{f"{m}-{h}": np.stack([a for _, a in x]) for (m, h), x in Q.items()}, **{f"y{m}-{h}": np.array([y for y, _ in x]) for (m, h), x in Q.items()})
    J = {"desde": D[0].isoformat(), "hasta": D[-1].isoformat(), "percentiles": [10, 25, 50, 75, 90], "orden": "variable: mes 1-12 × hora UTC 0,3…21 × fila × columna × percentil", "n": [[len(Q.get((m, h), [])) for h in range(0, 24, 3)] for m in range(1, 13)]}
    for k, v in enumerate(NOR):
        q = np.stack([np.stack([np.moveaxis(np.nanquantile(np.stack([a[k] for _, a in Q[m, h]]), REC, 0), 0, -1) for h in range(0, 24, 3)]) for m in range(1, 13)]); d = 1 if v in ("li", "agua") else 0
        J[v] = [round(float(x), d) if d else int(round(float(x))) for x in q.ravel()]
    NORMAL.write_bytes(gzip.compress(json.dumps(J, separators=(",", ":")).encode(), 9, mtime=0)); return 0


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "hacer": sys.exit(hacer(*sys.argv[2:4]))
    if len(sys.argv) > 1 and sys.argv[1] == "normal": sys.exit(normal(*map(int, sys.argv[2:3])))
    sys.exit(__doc__)
