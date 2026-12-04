#!/usr/bin/env python3
"""Stations of CORTOLIMA's Centro de Monitoreo del Agua (www.cma-tolima.com) as one small JSON for the map.

Usage: cortolima.py PREVIOUS.json OUTPUT.json

cma-tolima.com publishes each station as a static JSON file with its whole history (10-15 min data, up to 45 MB each)
under /hidromet_estaciones/, listed in /hidromet_estaciones/index.json, and the station sheet (name, municipio, vereda,
estado) in /capas_estaciones/est_met.geojson and est_hid.geojson. The files are uploaded by hand from time to time
(the copy of 8 Nov 2026 ends on 27 Oct 2026), so this is NOT real time. The site sends no CORS header, so the browser
cannot read it directly; this job runs in GitHub Actions and keeps, per station: the sheet, the last reading of each
variable, and hourly values for the last 7 days that have data (rain summed, the rest averaged).
A file is downloaded again only when its Last-Modified date changed since the previous run."""
import json, sys, time, urllib.request, urllib.parse, urllib.error, datetime, email.utils

BASE = "https://www.cma-tolima.com/"
UA = {"User-Agent": "sat-tolima-dashboard (GitHub Actions)"}
VARS = {  # file field -> (short key, label, unit, how to group per hour)
    "precipitacion": ("lluvia", "Precipitación", "mm", "sum"),
    "temperatura": ("t", "Temperatura", "°C", "mean"),
    "humedad": ("hr", "Humedad relativa", "%", "mean"),
    "viento": ("v", "Velocidad del viento", "m/s", "mean"),
    "direccion_viento": ("dir", "Dirección del viento", "°", "last"),
    "radiacion": ("rad", "Radiación solar", "W/m²", "mean"),
    "pbar": ("p", "Presión", "hPa", "mean"),
    "nivel": ("nivel", "Nivel del río", "m", "mean"),
    "caudal": ("q", "Caudal", "m³/s", "mean"),
}
DAYS = 7
SERIE = {"lluvia", "t", "nivel", "q"}  # hourly series kept for the popup charts (the rest only as last reading)


def req(path, method="GET"):
    url = BASE + urllib.parse.quote(path)
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA, method=method), timeout=180)
        except (urllib.error.URLError, TimeoutError) as e:
            if i == 2 or isinstance(e, urllib.error.HTTPError) and e.code < 500: raise
            time.sleep(10 * (i + 1))


def get_json(path):
    with req(path) as r:
        return json.load(r)


def num(v, d=2):
    try:
        return None if v is None else round(float(v), d)
    except (TypeError, ValueError):
        return None


def summarize(data):
    rows = [d for d in data.get("datos") or [] if isinstance(d, dict) and d.get("fecha")]
    rows.sort(key=lambda d: d["fecha"])
    fields = [f for f in VARS if any(d.get(f) is not None for d in rows)]
    ult = {}
    for f in fields:
        for d in reversed(rows):
            if d.get(f) is not None:
                ult[VARS[f][0]] = [d["fecha"][:16], num(d[f])]
                break
    last = max((v[0] for v in ult.values()), default=None)
    serie = {}
    if last:
        t_end = datetime.datetime.fromisoformat(last)
        t0 = (t_end - datetime.timedelta(days=DAYS)).strftime("%Y-%m-%d %H:%M")
        for f in fields:
            k, _, _, how = VARS[f]
            if k not in SERIE: continue
            hours = {}
            for d in rows:
                if d["fecha"] < t0 or d.get(f) is None: continue
                hours.setdefault(d["fecha"][:13], []).append(float(d[f]))
            if not hours: continue
            agg = {"sum": sum, "mean": lambda a: sum(a) / len(a), "last": lambda a: a[-1]}[how]
            serie[k] = [[h, num(agg(v))] for h, v in sorted(hours.items())]
    return {"ult": ult, "fin": last, "ini": rows[0]["fecha"][:10] if rows else None, "serie": serie, "vars": [VARS[f][0] for f in fields]}


def main(prev_path, out_path):
    try:
        prev = {s["id"]: s for s in json.load(open(prev_path)).get("est", [])}
    except Exception:
        prev = {}
    index = get_json("hidromet_estaciones/index.json")
    sheet = {}
    for name in ("est_met", "est_hidro"):
        try:
            for f in get_json(f"capas_estaciones/{name}.geojson").get("features", []):
                p = f.get("properties") or {}
                c = (f.get("geometry") or {}).get("coordinates") or [None, None]
                sheet[p.get("OBJECTID_1")] = {**p, "_lon": c[0], "_lat": c[1]}
        except Exception as e:
            print("No se pudo leer", name, e)
    out = []
    for sid, p in sheet.items():
        if not sid: continue
        st = {"id": sid, "n": (p.get("Nombre_estación") or sid).strip(), "tipo": p.get("Tipo"), "mun": p.get("Municipio"),
              "vereda": p.get("Vereda"), "corriente": p.get("Corriente_hídrica"), "estado": p.get("Estado"),
              "lat": num(p.get("Latitud") or p.get("_lat"), 6), "lon": num(p.get("Longitud") or p.get("_lon"), 6)}
        fname = index.get(sid)
        if fname:
            try:
                with req("hidromet_estaciones/" + fname, "HEAD") as r:
                    lm = r.headers.get("Last-Modified")
            except Exception:
                lm = None
            old = prev.get(sid)
            if old and lm and old.get("lm") == lm and "fin" in old:
                st.update({k: old[k] for k in ("ult", "fin", "ini", "serie", "vars") if k in old}); st["lm"] = lm
            else:
                try:
                    with req("hidromet_estaciones/" + fname) as r:
                        data = json.load(r); lm = r.headers.get("Last-Modified") or lm
                    st.update(summarize(data)); st["lm"] = lm
                    if data.get("unidades"): st["unidades"] = data["unidades"]
                    print("Descargado", sid, fname, st.get("fin"))
                except Exception as e:
                    print("Error", sid, fname, e)
                    if old: st.update({k: old[k] for k in ("ult", "fin", "ini", "serie", "vars", "lm") if k in old})
            if st.get("lm"):
                st["publicado"] = email.utils.parsedate_to_datetime(st["lm"]).strftime("%Y-%m-%d")
        out.append(st)
    out.sort(key=lambda s: (s["tipo"] or "", int("".join(ch for ch in s["id"] if ch.isdigit()) or 0)))
    res = {"generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "fuente": BASE,
           "variables": {v[0]: [v[1], v[2]] for v in VARS.values()}, "est": out}
    import os
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    json.dump(res, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(out), "estaciones;", sum(1 for s in out if s.get("fin")), "con datos")


if __name__ == "__main__":
    main(*sys.argv[1:3])
