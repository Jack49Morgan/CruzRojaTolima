#!/usr/bin/env python3
"""Months ahead (Visor de lluvia 3D, Pronóstico > Largo plazo): IDEAM's climate prediction of the rain, cut to the Tolima. Run by
.github/workflows/pronosticos.yml; writes clima-ideam.json on the branch datos-pronosticos, which visor-lluvia.js reads.

IDEAM publishes a national grid of 0,05° (about 5,5 km) for each of the coming months and for four quarters, usually once a month:
    https://bart.ideam.gov.co/wrfideam/new_modelo/CPT/netcdf/PREC/ENSAMBLE_PREC_MENSUAL_<mm>_<yyyy>.nc
    https://bart.ideam.gov.co/wrfideam/new_modelo/CPT/netcdf/PREC_TRIM/ENSAMBLE_PREC_TRIMESTRAL_<mm>_<yyyy>.nc     (mm = first month)
The values are IDEAM's, only rounded. "cond" keeps their sign: negative = most likely below normal, positive = above, 0 = near normal.

    python3 tools/clima_ideam.py DIR      (needs netCDF4; downloads nothing when IDEAM has not published anything new)
"""
import base64, datetime as dt, email.utils, os, re, struct, sys, tempfile, urllib.request
import pronosticos as P

RAIZ = "https://bart.ideam.gov.co/wrfideam/new_modelo/CPT/netcdf/"
CAJA = (-76.3, 2.7, -73.8, 5.5)                   # west, south, east, north: centres of the cells kept
MES = {"mm": "Prediccion(mm)", "normal": "Climatologia(mm)", "cambio": "Cambio(%)", "cond": "Cond_mas_prob(%)"}
TRIM = {"cambio": "Cambio(%)", "cond": "ConProb(%)"}      # followed by the initials of the quarter
NADA = -32768


def pedir(url, metodo="GET"):
    return urllib.request.urlopen(urllib.request.Request(url, method=metodo, headers={"User-Agent": "Mozilla/5.0"}), timeout=180)


def lista(carpeta, tipo, hoy):
    """[(first month, address, published)] of the files that still have something to come, soonest first"""
    with pedir(RAIZ + carpeta) as r:
        html = r.read().decode("utf8", "replace")
    dura, out = (3 if tipo == "TRIMESTRAL" else 1), []
    for f, mm, aa in sorted(set(re.findall(rf'href="(ENSAMBLE_PREC_{tipo}_(\d\d)_(\d{{4}})\.nc)"', html))):
        if int(aa) * 12 + int(mm) - 1 + dura > hoy.year * 12 + hoy.month - 1:
            with pedir(RAIZ + carpeta + f, "HEAD") as r:
                out.append((f"{aa}-{mm}", RAIZ + carpeta + f, email.utils.parsedate_to_datetime(r.headers["Last-Modified"]).astimezone(P.CO).isoformat(timespec="minutes")))
    return sorted(out)


def recortar(url, campos):
    import netCDF4, numpy as np
    with tempfile.NamedTemporaryFile(suffix=".nc") as t:
        with pedir(url) as r:
            t.write(r.read())
        t.flush()
        with netCDF4.Dataset(t.name) as d:
            la, lo, o = d["latitude"][:].filled(np.nan), d["longitude"][:].filled(np.nan), {}
            i, j = np.where((la > CAJA[1]) & (la < CAJA[3]))[0], np.where((lo > CAJA[0]) & (lo < CAJA[2]))[0]
            if la[1] > la[0]:
                i = i[::-1]                       # rows from the north
            malla = {"nx": len(j), "ny": len(i), "paso": round(float(lo[1] - lo[0]), 4), "oeste": round(float(lo[j[0]]), 4), "norte": round(float(la[i[0]]), 4)}
            for k, n in campos.items():
                v = [x for x in d.variables if x == n or x.startswith(n) and len(x) == len(n) + 3]
                if len(v) != 1:
                    raise RuntimeError(f"{url}: no está {n}")
                a = np.ma.filled(d[v[0]][:].astype(float), np.nan)[np.ix_(i, j)]
                a = np.where(np.isfinite(a), np.clip(np.round(a), -32000, 32000), NADA).astype(int).ravel().tolist()
                o[k] = base64.b64encode(struct.pack(f"<{len(a)}h", *a)).decode()
    return malla, o


def main(carpeta):
    ruta, hoy = os.path.join(carpeta, "clima-ideam.json"), dt.datetime.now(P.CO).date()
    hay = [(q, t, u, p) for q, c, n in (("mes", "PREC/", "MENSUAL"), ("trim", "PREC_TRIM/", "TRIMESTRAL")) for t, u, p in lista(c, n, hoy)]
    viejo = P.leer(ruta, {})
    if not hay:
        print("::warning::Predicción climática: el IDEAM no tiene meses por venir"); return 0
    if [(x["tipo"], x["desde"], x["publicado"]) for x in viejo.get("periodos", [])] == [(q, t, p) for q, t, _, p in hay]:
        print("Predicción climática: nada nuevo"); return 0
    malla, ps = None, []
    for q, t, u, p in hay:
        g, o = recortar(u, MES if q == "mes" else TRIM)
        if malla not in (None, g):
            raise RuntimeError("las mallas del IDEAM no son iguales")
        malla = g; ps.append({"tipo": q, "desde": t, "publicado": p, **o})
    P.escribir(ruta, {**malla, "nada": NADA, "periodos": ps})
    print(f"Predicción climática: {len(ps)} periodos, de {ps[0]['desde']} en adelante"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
