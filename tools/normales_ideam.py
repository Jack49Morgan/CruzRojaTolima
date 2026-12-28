#!/usr/bin/env python3
"""Official IDEAM 1991-2020 monthly rain normals for the Tolima stations that report live -> data/normales-ideam.json

Source: "Normales Climatológicas de Colombia" (datos.gov.co, nsz2-kzcq), IDEAM's own means under the WMO-1203 guidelines.
A live station gets the normal published under its own code. Where IDEAM renumbered the site (automatic station with a new code),
the normal of the station of the same name less than 1 km away is used and the page says so. Nothing is computed or interpolated:
stations without either simply have no normal.
Usage: python3 tools/normales_ideam.py data/normales-ideam.json"""
import json, math, re, sys, unicodedata, urllib.parse, urllib.request, datetime as dt

API = "https://www.datos.gov.co/resource/"
DEP = "departamento in('Tolima','TOLIMA')"
MES = "ene feb mar abr may jun jul ago sep oct nov dic".split()


def soql(ds, **p):
    u = API + ds + ".json?" + urllib.parse.urlencode({"$" + k: v for k, v in p.items()})
    with urllib.request.urlopen(u, timeout=120) as r:
        return json.load(r)


def clave(n):
    n = unicodedata.normalize("NFD", re.sub(r"\[\d+\]", "", n)).encode("ascii", "ignore").decode().upper()
    return " ".join(w for w in re.sub(r"[^A-Z ]", " ", n).split() if w not in ("AUT", "TOLIMA"))


def km(a, b):
    return 111.2 * math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(math.radians(a[0])))


def main(out):
    desde = (dt.date.today() - dt.timedelta(days=20)).isoformat()
    vivas = soql("s54a-sgyg", select="codigoestacion,nombreestacion,latitud,longitud", where=f"{DEP} AND fechaobservacion>='{desde}T00:00:00'",
                 group="codigoestacion,nombreestacion,latitud,longitud", limit=1000)
    nor = {r["c_digo"].lstrip("0"): r for r in soql("nsz2-kzcq", where="periodo='1991-2020' AND par_metro='PRECIPITACIÓN' AND upper(departamento)='TOLIMA'", limit=5000)}
    est = {}
    for v in vivas:
        c, p = v["codigoestacion"].lstrip("0"), (float(v["latitud"]), float(v["longitud"]))
        n, d = nor.get(c), None
        if not n:
            cerca = [(km(p, (float(x["latitud"]), float(x["longitud"]))), x) for x in nor.values() if clave(x["estaci_n"]) == clave(v["nombreestacion"])]
            d, n = min(cerca, key=lambda t: t[0], default=(None, None))
            if n is None or d >= 1:
                continue
        m = [float(n[k]) for k in MES]
        est[c] = {"n": n["estaci_n"], "mm": m, **({"de": n["c_digo"], "km": round(d, 1)} if d is not None else {})}
    if len(est) < 10:
        sys.exit(f"solo {len(est)} estaciones con normal: no se escribe")
    json.dump({"fuente": "IDEAM, Normales Climatológicas de Colombia 1991-2020 (datos.gov.co nsz2-kzcq)", "consultado": dt.date.today().isoformat(),
               "lluvia": dict(sorted(est.items()))}, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(vivas), "filas de estaciones activas,", len(est), "con normal:", ", ".join(f"{e['n']}{' (' + str(e['km']) + ' km)' if 'km' in e else ''}" for e in est.values()))


main(sys.argv[1])
