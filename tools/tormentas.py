#!/usr/bin/env python3
"""Past storms of the Tolima for the Visor de lluvia 3D (⛈ Tormentas pasadas, tormentas-lluvia.js). Only what IDEAM, NOAA and UNGRD published.

Each storm = one station of IDEAM that measured hard rain, and everything else around it at the same hours:
  measured  rain of IDEAM's stations, added up every 10 minutes (datos.gov.co s54a-sgyg); «peak» = the wettest 10 minutes × 6, in mm/h
  satellite height and temperature of the cloud tops and rain rate of NOAA GOES-16 / GOES-19, every 10 minutes (read by tools/simulacion_nubes.py)
  effects   emergencies that UNGRD registered that day or the next one where the storm rained (data/historico-eventos.json)
How they were chosen (tools/tormentas.py --buscar 2020 2026): 50 mm or more in one storm, or 35 mm or more in one hour, no 10 minutes above 40 mm
(no such reading was kept: it is a fault more often than rain); then by hand, different places and years, always with cold cloud
over the station at that hour in NOAA's image, and with other stations wet or an emergency on record. NOAA's open archive has full disks with cloud height
and rain only from 2020 on, so there is nothing older. NOAA's rain is an estimate: at the gauge it can read far less or more than what was measured. It is shown as it is.
IDEAM's clock on datos.gov.co is in UTC from 29-10-2024 to 24-07-2026 and in Colombia time the rest: put right here.

Output data/tormentas/: indice.json (cards) and, for each storm, <id>.json (stations) + <id>.webp (images: grid of `cols` pictures of nx × ny;
  red = ht, green = tb, blue = rr2; value = b + (byte - 1) × a, 0 = no data).
Usage: python3 tools/tormentas.py /tmp/tormentas [id …]      Needs numpy, pillow, h5py, s3fs. About a minute for each storm.
       python3 tools/tormentas.py --buscar 2024 2024          lists candidates; asks datos.gov.co for 5 days at a time
"""
import datetime as dt, json, math, re, sys, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent)); import simulacion_nubes as N

RAIZ = Path(__file__).resolve().parent.parent / "data"; SAL = RAIZ / "tormentas"; D = dt.datetime; M10 = dt.timedelta(minutes=10); H = dt.timedelta(hours=1)
CAJA = (-76.3, 2.7, -73.8, 5.5); COLS = 6   # the grid of the Visor (tools/goes_productos.py)
# id: (place on the card, main station, first hour in which to look for the rain, hours to look, page of the same event if there is one)
TORMENTAS = json.load(open(Path(__file__).with_name("tormentas.json")))
UTC = (D(2024, 10, 29), D(2026, 7, 25))


def soda(ds, **q):
    for i in range(5):
        try: return json.load(urllib.request.urlopen(f"https://www.datos.gov.co/resource/{ds}.json?" + urllib.parse.urlencode(q), timeout=120))
        except Exception as e:
            if i == 4: raise
            time.sleep(4)


def lluvia(a, b):
    """Readings of all the stations between two moments of Colombia → {code: {end of the 10 minutes: mm}}"""
    o, vistas = {}, set()
    for x in soda("s54a-sgyg", **{"$select": "codigoestacion,fechaobservacion,valorobservado", "$limit": "200000",
                                  "$where": f"departamento in('Tolima','TOLIMA') AND fechaobservacion between '{a:%Y-%m-%dT%H:%M:%S}' and '{b + 5 * H:%Y-%m-%dT%H:%M:%S}'"}):
        u = x["codigoestacion"], x["fechaobservacion"]
        if x.get("valorobservado") is None or u in vistas: continue   # some readings are published twice
        vistas.add(u)
        t = D.fromisoformat(x["fechaobservacion"][:19]); t -= 5 * H if UTC[0] <= t < UTC[1] else 0 * H; v = float(x["valorobservado"])
        if not a <= t <= b or v < 0: continue
        r = (t - D(2000, 1, 1)) % M10; t += M10 - r if r else 0 * H   # some send every one or two minutes
        q = o.setdefault(x["codigoestacion"].lstrip("0"), {}); q[t] = q.get(t, 0) + v
    return o


def suceso(d, a, b):
    """Rain of a station around its wettest 10 minutes between a and b, cut where it stops for 90 minutes → (first, last)"""
    T = sorted(t for t, v in d.items() if v > 0 and a <= t <= b); i = max(range(len(T)), key=lambda k: d[T[k]]); j = i
    while i and T[i] - T[i - 1] <= 9 * M10: i -= 1
    while j < len(T) - 1 and T[j + 1] - T[j] <= 9 * M10: j += 1
    return T[i], T[j]


def hora_max(v): return max(sum(x or 0 for x in v[i:i + 6]) for i in range(len(v)))
def km(a, b): return math.hypot((a[0] - b[0]) * 110.6, (a[1] - b[1]) * 111)
def llano(t): return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if c.isalpha())


def nombre(n):
    n = re.sub(r"\s*\[\d+\]\s*$", "", n); n = re.sub(r"\s*-?\s*AUT\s*$", "", n).strip(" -"); n = " ".join(p.capitalize() for p in n.split())
    return re.sub(r" (De|Del|La|Las|El|Los|Y)(?= )", lambda m: m[0].lower(), n)


def hacer(k, tmp, CAT, EV):
    lugar, cod, desde, horas, *pag = TORMENTAS[k]; a = D.fromisoformat(desde); b = a + horas * H; L = lluvia(a - 3 * H, b + 14 * H); t1, t2 = suceso(L[cod], a, b)
    ini = t1 - 6 * M10; fin = min(t2 + 4 * M10, ini + 72 * M10); T = [ini + i * M10 for i in range(int((fin - ini) / M10) + 1)]; E = []
    for c, d in L.items():
        x = CAT.get(c); v = [round(d[t], 1) if t in d else None for t in T[1:]]   # v[i] = the 10 minutes that end at T[i + 1]
        if x and sum(q is not None for q in v) >= len(v) * .5: E.append({"k": c, "n": nombre(x["nombre"]), "mun": x["municipio"], "lat": round(float(x["latitud"]), 4), "lon": round(float(x["longitud"]), 4), "v": v})
    P = next(e for e in E if e["k"] == cod); v = [q or 0 for q in P["v"]]; E.sort(key=lambda e: -sum(q or 0 for q in e["v"])); cerca = [e for e in E if sum(q or 0 for q in e["v"]) >= 20]
    # NOAA's images, at the same moments in UTC
    u = ini + 5 * H; N.EVENTOS[k] = dict(cubo="noaa-goes19" if u >= D(2025, 4, 8) else "noaa-goes16", ht="ABI-L2-ACHA2KMF" if u >= D(2023, 6, 1) else "ABI-L2-ACHAF", caja=CAJA)
    dd = Path(tmp) / k; dd.mkdir(parents=True, exist_ok=True); R = [(t + 5 * H, dd / f"{t + 5 * H:%Y%m%dT%H%M}.npy") for t in T]; fa = [r for r in R if not r[1].exists()]
    if fa:
        with ProcessPoolExecutor(12) as ex: list(ex.map(N.cuadro, [k] * len(fa), [r[0] for r in fa], [r[1] for r in fa], [False] * len(fa)))
    F = [(t, np.load(f)) for t, f in R if f.exists()]; nx, ny, *_ = N.malla(CAJA); im = np.zeros((-(-len(F) // COLS) * ny, COLS * nx, 3), np.uint8)
    for i, (_, c) in enumerate(F): y, x = i // COLS * ny, i % COLS * nx; im[y:y + ny, x:x + nx] = c
    Image.fromarray(im).save(SAL / f"{k}.webp", lossless=True, quality=100, method=6)
    i, j = int((CAJA[3] - P["lat"]) / N.STEP), int((P["lon"] - CAJA[0]) / N.STEP); rr = [max(0, (int(c[i, j, 2]) - 1) * N.ENC["rr2"]["a"]) if c[i, j, 2] else None for _, c in F]; tb = [int(c[i, j, 1]) - 1 + 164 - 273 for _, c in F if c[i, j, 1]]
    ms = lambda t: int((t + 5 * H - D(1970, 1, 1)).total_seconds() * 1000)
    json.dump({"t0": ms(ini), "n": len(T), "est": E, "sat": "GOES-19" if "19" in N.EVENTOS[k]["cubo"] else "GOES-16", "det": 2 if "2KM" in N.EVENTOS[k]["ht"] else 10, "bbox": CAJA, "step": N.STEP, "nx": nx, "ny": ny, "cols": COLS, "enc": N.ENC,
               "f": [f"{t:%Y%m%dT%H%M}" for t, _ in F]}, open(SAL / f"{k}.json", "w"), ensure_ascii=False, separators=(",", ":"))
    # what UNGRD registered where it rained
    M = {llano(e["mun"]): e["mun"] for e in cerca}; ef = []; dias = {f"{(t1 + s * dt.timedelta(1)):%Y-%m-%d}" for s in (0, 1)}
    for m, q in EV["mun"].items():
        if llano(m) in M or llano(m) == llano(P["mun"]): ef += [[m, x[0], EV["tipos"][x[1]], *x[2:]] for x in q if x[0] in dias and x[1] < 4]
    ef = [x for i, x in enumerate(ef) if x not in ef[:i]]   # UNGRD has equal rows: one is enough on the card
    r = {"id": k, "lugar": lugar, "mun": P["mun"], "est": P["n"], "k": cod, "t0": ms(ini), "de": ms(t1 - M10), "a": ms(t2), "v": P["v"], "mm": round(sum(v), 1), "pico": round(max(v) * 6), "h1": round(hora_max(v), 1),
         "otras": [[e["n"], e["mun"], round(sum(q or 0 for q in e["v"]))] for e in cerca if e["k"] != cod][:4], "efectos": sorted(ef, key=lambda x: (-x[5], -x[3]))[:4], **({"pag": pag} if pag else {})}
    print(k, f"{t1:%d-%m-%Y %H:%M} a {t2:%H:%M}", P["n"], f"{r['mm']} mm, pico {r['pico']} mm/h, 1 h {r['h1']} mm | otras", r["otras"][:3], "| NOAA", len(F), "de", len(T), "máx.", max((q for q in rr if q is not None), default=0), "mm/h suma", round(sum(q or 0 for q in rr) / 6), "mm, tope más frío", min(tb, default=None), "°C |", len(ef), "emergencias |", round((SAL / f"{k}.webp").stat().st_size / 1e6, 2), "MB", flush=True)
    return r


def buscar(a, b):
    t = D(a, 1, 1); L = []
    while t < min(D(b + 1, 1, 1), D.now()): L.append(t); t += dt.timedelta(5)
    S = {}
    with ThreadPoolExecutor(6) as ex:
        for o in ex.map(lambda t: lluvia(t, t + dt.timedelta(5)), L):
            for c, d in o.items(): S.setdefault(c, {}).update(d)
    for c, d in S.items():
        T = sorted(t for t, v in d.items() if v > 0); i = 0
        while i < len(T):
            j = i
            while j + 1 < len(T) and T[j + 1] - T[j] <= 9 * M10: j += 1
            v = [d.get(T[i] + n * M10) for n in range(int((T[j] - T[i]) / M10) + 1)]; s = sum(q or 0 for q in v); h1 = hora_max(v)
            if (s >= 50 or h1 >= 35) and max(q or 0 for q in v) <= 40: print(f"{T[i]:%Y-%m-%d %H:%M} {c:>12} {s:6.1f} mm, 1 h {h1:5.1f} mm, {(T[j] - T[i]).total_seconds() / 3600:.1f} h")
            i = j + 1


if __name__ == "__main__":
    if sys.argv[1] == "--buscar": buscar(*map(int, sys.argv[2:4])); sys.exit()
    SAL.mkdir(exist_ok=True); CAT = {x["codigo"].lstrip("0"): x for x in soda("hp9r-jxuu", **{"$where": "departamento in('Tolima','TOLIMA')", "$limit": "5000"}) if x.get("latitud")}; EV = json.load(open(RAIZ / "historico-eventos.json"))
    jn = SAL / "indice.json"; ya = {t["id"]: t for t in json.load(open(jn))["t"]} if jn.exists() else {}
    for k in sys.argv[2:] or TORMENTAS: ya[k] = hacer(k, sys.argv[1], CAT, EV)
    json.dump({"hecho": f"{D.now():%Y-%m-%d}", "t": sorted((t for t in ya.values() if t["id"] in TORMENTAS), key=lambda t: -t["t0"])}, open(jn, "w"), ensure_ascii=False, separators=(",", ":"))
