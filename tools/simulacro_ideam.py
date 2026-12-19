#!/usr/bin/env python3
"""Datos IDEAM (datos.gov.co, SODA, sin llave) para el simulacro Combeima 23 sep 2021.

Lee todas las estaciones del Tolima entre el 20 y el 25 de septiembre de 2021 (hora Colombia):
lluvia 10 min (s54a-sgyg), nivel del río (bdmn-sqnh), temperatura (sbwg-7ju4), humedad (uext-mhny),
viento velocidad (sgfv-3yp8) y dirección (kiw7-v9ta), presión (62tk-nxj5); coordenadas del catálogo (hp9r-jxuu).
Escribe data/simulacro/combeima-2021/ideam.json:
  {"t0": "2021-09-20T00:00", "vars": {var: {codigo: [[minutos desde t0, valor], ...]}}, "est": {codigo: {...}}}
"""
import json, os, urllib.parse, urllib.request

T0, T1 = "2021-09-20T00:00:00", "2021-09-25T00:00:00"
SETS = {"lluvia": "s54a-sgyg", "nivel": "bdmn-sqnh", "temp": "sbwg-7ju4", "hum": "uext-mhny",
        "vvel": "sgfv-3yp8", "vdir": "kiw7-v9ta", "pres": "62tk-nxj5"}
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "ideam.json")

def soda(ds, **q):
    url = f"https://www.datos.gov.co/resource/{ds}.json?" + urllib.parse.urlencode(q)
    return json.load(urllib.request.urlopen(url, timeout=300))

def minutos(f):
    import datetime as dt
    a = dt.datetime.fromisoformat(f[:19]); b = dt.datetime.fromisoformat(T0)
    return int((a - b).total_seconds() // 60)

if __name__ == "__main__":
    vars_, nombres = {}, {}
    for v, ds in SETS.items():
        filas = soda(ds, **{"$select": "codigoestacion,nombreestacion,fechaobservacion,valorobservado",
                            "$where": f"departamento in('Tolima','TOLIMA') AND fechaobservacion between '{T0}' and '{T1}'",
                            "$order": "codigoestacion,fechaobservacion", "$limit": "200000"})
        d = {}
        for r in filas:
            c = r["codigoestacion"].lstrip("0")
            nombres[c] = r["nombreestacion"]
            val = float(r["valorobservado"])
            if v == "lluvia" and val == 0:
                d.setdefault(c, [])
                continue
            d.setdefault(c, []).append([minutos(r["fechaobservacion"]), round(val, 2)])
        vars_[v] = d
        print(v, len(filas), "filas", len(d), "estaciones", flush=True)
    cods = sorted(set(nombres))
    cat = soda("hp9r-jxuu", **{"$where": "departamento in('Tolima','TOLIMA')", "$limit": "5000"})
    est = {}
    for r in cat:
        c = r["codigo"].lstrip("0")
        if c in nombres and c not in est:
            est[c] = {"n": r["nombre"].split("[")[0].strip(), "mun": r.get("municipio", ""), "lat": float(r["latitud"]),
                      "lon": float(r["longitud"]), "alt": float(r.get("altitud") or 0), "cat": r.get("categoria", ""),
                      "corr": r.get("corriente", "")}
    for c in cods:
        est.setdefault(c, {"n": nombres[c], "lat": None, "lon": None})
    json.dump({"fuente": "IDEAM vía datos.gov.co (SODA)", "t0": T0[:16], "hora": "Colombia (UTC-5)", "vars": vars_, "est": est},
              open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
