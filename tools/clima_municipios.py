#!/usr/bin/env python3
"""Predicción climática del IDEAM por municipio (meses que vienen), para la tabla del Visor de lluvia 3D. La corre pronosticos.yml.

El IDEAM publica cada mes, en un zip pequeño, los valores de su predicción promediados por municipio y por departamento:
    https://bart.ideam.gov.co/wrfideam/new_modelo/CPT/txt/ideam2cra.zip   (PREC_Pronóstico_Municipios_<mm>_<aaaa>.csv, …_Departamentos_…)
Suele salir más al día que la cuadrícula de 5 km (tools/clima_ideam.py): en diciembre de 2026 la cuadrícula seguía en la de noviembre.
Los valores son los del IDEAM, sin cálculos. El zip solo trae meses por venir: el mes en curso se conserva del archivo anterior.

Salida: clima-ideam-mun.json  {"meses": [{"mes": "AAAA-MM", "pub": día del archivo, "dep": [mm, normal, cambio %],
                                          "mun": {municipio: [mm, normal, cambio %, mm mínimo, mm máximo]}}]}
Uso: python3 tools/clima_municipios.py <carpeta>
"""
import csv, datetime as dt, email.utils, io, json, os, re, sys, unicodedata, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clima_ideam import pedir
from pronosticos import CO

URL = "https://bart.ideam.gov.co/wrfideam/new_modelo/CPT/txt/ideam2cra.zip"
NOMBRES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "analisis", "limites.json")


def llano(t):
    t = "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z]", "", t.split("(")[0])


def main():
    p = os.path.join(sys.argv[1], "clima-ideam-mun.json")
    viejo = json.load(open(p)) if os.path.exists(p) else {"meses": []}
    with pedir(URL) as r:
        pub = email.utils.parsedate_to_datetime(r.headers["Last-Modified"]).astimezone(CO).strftime("%Y-%m-%d")
        z = zipfile.ZipFile(io.BytesIO(r.read()))
    nom, meses = {llano(m[0]): m[0] for m in json.load(open(NOMBRES))["mun"]}, {}
    for f in z.namelist():
        # the accents of the file names depend on how the zip was made: only the plain part is looked at
        m = re.search(r"(?:^|/)PREC_.*_(Departamentos|Municipios)_(\d\d)_(\d{4})\.csv$", f)
        if not m:
            continue
        M = meses.setdefault(f"{m[3]}-{m[2]}", {"mes": f"{m[3]}-{m[2]}", "pub": pub, "dep": None, "mun": {}})
        for q in csv.DictReader(io.StringIO(z.read(f).decode("utf-8-sig")), delimiter=";"):
            if q["NMG"].strip().lower() != "tolima":
                continue
            v = [round(float(q[k]), 1) for k in ("Prediccion_mm", "Climatologia_mm", "Cambio_pct")]
            if m[1] == "Departamentos":
                M["dep"] = v
            else:
                M["mun"][nom[llano(q["nom_mpio"])]] = v + [round(float(q[k]), 1) for k in ("Prediccion_mm_Min", "Prediccion_mm_Max")]
    mal = [k for k, M in meses.items() if M["dep"] is None or len(M["mun"]) != len(nom)]
    if mal or not meses:
        sys.exit(f"El archivo del IDEAM no está completo: {mal}")   # the previous file stays
    ya = f"{dt.datetime.now(CO):%Y-%m}"
    for M in viejo["meses"]:
        if M["mes"] >= ya:
            meses.setdefault(M["mes"], M)
    json.dump({"meses": [meses[k] for k in sorted(meses) if k >= ya]}, open(p, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"Predicción por municipio del {pub}: {', '.join(sorted(meses))}")


if __name__ == "__main__":
    main()
