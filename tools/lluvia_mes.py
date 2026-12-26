#!/usr/bin/env python3
"""Lluvia medida por cada estación automática del IDEAM en lo que va del mes, para el Visor de lluvia 3D.

Fuente: datos.gov.co, lecturas de 10 minutos: histórico (s54a-sgyg) y día en curso (57sv-p2fu, sensor 0240). Se suman hasta ayer, días
completos. Sumarlas en datos.gov.co tarda cerca de un minuto: por eso se guarda el resultado y no se pide desde la página.
El día 1 queda el mes anterior completo.

Salida: lluvia-mes.json  {"mes": "AAAA-MM", "hasta": último día incluido, "pide": lecturas de un mes sin huecos hasta ese día,
                          "est": [{"k", "n", "lat", "lon", "mm", "l": lecturas}]}
Uso: python3 tools/lluvia_mes.py <carpeta>
"""
import datetime as dt, json, os, sys, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pronosticos import CO, MAX_10MIN, SODA, get_json

CAMPOS = "codigoestacion,nombreestacion,latitud,longitud,date_trunc_ymd(fechaobservacion) as d"


def main():
    hoy = dt.datetime.now(CO).date()
    fin = hoy - dt.timedelta(days=1)
    ini = fin.replace(day=1)
    dias, est = {}, {}
    for conj, extra in (("s54a-sgyg", ""), ("57sv-p2fu", " AND codigosensor='0240'")):
        for f in get_json(SODA + conj + ".json?" + urllib.parse.urlencode({
                "$select": CAMPOS + ",sum(valorobservado) as mm,count(valorobservado) as l", "$group": "codigoestacion,nombreestacion,latitud,longitud,d", "$limit": 20000,
                "$where": f"departamento in('Tolima','TOLIMA') AND fechaobservacion>='{ini}T00:00:00' AND fechaobservacion<'{hoy}T00:00:00' AND valorobservado between 0 and {MAX_10MIN}{extra}"}), espera=20, timeout=300):
            k, l = f["codigoestacion"].lstrip("0"), int(f["l"])
            est[k] = (f["nombreestacion"], round(float(f["latitud"]), 4), round(float(f["longitud"]), 4))
            # the two sets can both have a day: the one with more readings, never the sum of both
            if l > dias.get((k, f["d"]), (0, 0))[0]:
                dias[k, f["d"]] = (l, float(f["mm"]))
    if not est:
        sys.exit("datos.gov.co no devolvió lecturas")
    r = [{"k": k, "n": n, "lat": la, "lon": lo, "mm": round(sum(v[1] for (e, _), v in dias.items() if e == k), 1), "l": sum(v[0] for (e, _), v in dias.items() if e == k)}
         for k, (n, la, lo) in sorted(est.items())]
    json.dump({"mes": f"{ini:%Y-%m}", "hasta": str(fin), "pide": fin.day * 144, "est": r}, open(os.path.join(sys.argv[1], "lluvia-mes.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"{ini} a {fin}: {len(r)} estaciones, promedio {sum(x['mm'] for x in r) / len(r):.1f} mm")


if __name__ == "__main__":
    main()
