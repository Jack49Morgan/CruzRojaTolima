#!/usr/bin/env python3
"""data/colombia-municipios.json: the 1.122 municipios of Colombia, simplified, for the page Situación Colombia (situacion.html) and for
tools/horas_ideam.py. Outlines: DANE, Marco Geoestadístico Nacional 2018 (npm package @john-guerra/geo-colombia, MIT), simplified with
    mapshaper municipalities.geo.json -simplify 25% keep-shapes -filter-fields MPIO_CDPMP -o precision=0.001 format=geojson mun.json
Names and town centres: DANE, Divipola (datos.gov.co gdxc-w37w).

    python3 tools/colombia_municipios.py mun.json divipola.json"""
import json, os, re, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MENOR = {"de", "del", "la", "las", "los", "el", "y"}


def nombre(s):
    p = re.sub(r"\s+", " ", s.strip()).lower().split(" ")
    return " ".join(w if i and w in MENOR else re.sub(r"(^|[(\-.])(\w)", lambda m: m[1] + m[2].upper(), w) for i, w in enumerate(p))


def main(mun, divi):
    D = {r["cod_mpio"]: r for r in json.load(open(divi, encoding="utf8"))}
    fs = []
    for f in json.load(open(mun, encoding="utf8"))["features"]:
        c = f["properties"]["MPIO_CDPMP"]; r = D.get(c)
        if not r: print("sin Divipola:", f["properties"]); continue
        num = lambda k: round(float(r[k].replace(",", ".")), 4)
        fs.append({"type": "Feature", "properties": {"c": c, "n": nombre(r["nom_mpio"]), "la": num("latitud"), "lo": num("longitud")}, "geometry": f["geometry"]})
    print(len(fs), "municipios; en Divipola y sin contorno:", [D[c]["nom_mpio"] for c in D if c not in {f["properties"]["c"] for f in fs}])
    json.dump({"type": "FeatureCollection", "features": fs}, open(os.path.join(RAIZ, "data/colombia-municipios.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))


main(*sys.argv[1:])
