#!/usr/bin/env python3
"""River level normals (1991-2020) for the live level stations -> data/niveles-normales.json

Source: IDEAM's daily mean levels, public bucket datos.ideam.gov.co (observaciones/historicos/csv/NV_MEDIA_D, cm). For each day of the
year: mean, 10th and 90th percentile of the 15 days around it. Many gauges had their zero moved (Purificación reads 4 m less since 2007),
which would make a long mean meaningless, so a station only gets a normal when it passes all three checks:
  1. 15 or more years of 1991-2020 with at least 80 % of their days;
  2. the median level of the periods 1991-98, 1999-05, 2006-13, 2014-20 and 2021-26 differs by at most 30 % of the river's usual yearly
     range (90th minus 10th percentile);
  3. the live readings (datos.gov.co) match the archive on the days both have: median difference up to 5 cm, 15 or more days.
The rest are written with the reason, so the page can say why there is no comparison.
Usage: python3 tools/niveles_normales.py data/niveles-normales.json"""
import collections, csv, datetime as dt, io, json, re, statistics as S, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ARCH = "https://datos.ideam.gov.co/s3-estacionesideam/observaciones/historicos/csv/NV_MEDIA_D/{}-NV_MEDIA_D.csv"
API = "https://www.datos.gov.co/resource/bdmn-sqnh.json?"
TOL = ("21137010 21137050 21167060 21167080 21187030 21197030 21197150 21217180 21227010 21257090 21257100 21257120 "
       "22017020 22057010 22077030 22077050 23017040 2301700089").split()
PER = [(1991, 1998), (1999, 2005), (2006, 2013), (2014, 2020), (2021, 2026)]


def leer(u):
    with urllib.request.urlopen(u, timeout=120) as r:
        return r.read().decode("utf-8-sig")


def pct(a, p):
    a = sorted(a)
    return a[round(p * (len(a) - 1))]


def estacion(c):
    cod = c.zfill(10)
    dia = {}
    for r in csv.DictReader(io.StringIO(leer(ARCH.format(cod)))):
        if r["valorObservado"]:
            dia[r["fechaObservacion"][:10]] = float(r["valorObservado"])
    anio = collections.defaultdict(list)
    for d, v in dia.items():
        anio[int(d[:4])].append(v)
    med = {a: S.median(v) for a, v in anio.items() if a >= 1991 and len(v) >= 292}
    ref = [a for a in med if a <= 2020]
    if len(ref) < 15:
        return c, {"no": "historia", "anios": len(ref)}
    ep = [S.median(m) for a, b in PER if (m := [med[y] for y in med if a <= y <= b])]
    rango = S.median(pct(anio[y], .9) - pct(anio[y], .1) for y in ref)
    deriva = (max(ep) - min(ep)) / rango
    if deriva > .3:
        return c, {"no": "cero", "anios": len(ref), "deriva": round(deriva, 2)}
    fin = dt.date.fromisoformat(max(dia))
    q = {"$select": "date_trunc_ymd(fechaobservacion) as d,avg(valorobservado) as m", "$group": "d", "$limit": 500,
         "$where": f"codigoestacion='{cod}' AND fechaobservacion>='{fin - dt.timedelta(days=60)}T00:00:00' AND fechaobservacion<'{fin + dt.timedelta(days=1)}T00:00:00'"}
    dif = [100 * float(x["m"]) - dia[x["d"][:10]] for x in json.loads(leer(API + urllib.parse.urlencode(q))) if x["d"][:10] in dia]
    if len(dif) < 15 or abs(S.median(dif)) > 5:
        return c, {"no": "vivo", "anios": len(ref), "dias": len(dif), **({"dif": round(S.median(dif), 1)} if dif else {})}
    cal = collections.defaultdict(list)
    for d, v in dia.items():
        if int(d[:4]) in ref:
            cal[min(dt.date.fromisoformat(d).timetuple().tm_yday, 365) - 1].append(v)
    out = {"anios": len(ref), "m": [], "lo": [], "hi": []}
    for k in range(365):
        v = [x for j in range(-7, 8) for x in cal[(k + j) % 365]]
        for n, x in (("m", S.mean(v)), ("lo", pct(v, .1)), ("hi", pct(v, .9))):
            out[n].append(round(x))
    return c, out


def main(out):
    html = (Path(__file__).resolve().parent.parent / "index.html").read_text(encoding="utf-8")
    vec = [k.lstrip("0") for k in re.findall(r'"(\d{8,12})"\s*:', re.search(r"const VEC = \{(.*?)\n\};", html, re.S)[1])]
    def uno(c):
        try:
            return estacion(c)
        except urllib.error.HTTPError as e:
            return c, {"no": "historia", "anios": 0}
    with ThreadPoolExecutor(6) as ex:
        est = dict(ex.map(uno, TOL + vec))
    for c, e in est.items():
        print(c, {k: v for k, v in e.items() if k not in ("m", "lo", "hi")}, "OK" if "m" in e else "")
    json.dump({"fuente": "IDEAM, niveles medios diarios (datos.ideam.gov.co), 1991-2020, 15 días alrededor de la fecha, cm",
               "consultado": dt.date.today().isoformat(), "est": est}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))


main(sys.argv[1])
