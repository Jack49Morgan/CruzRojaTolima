#!/usr/bin/env python3
"""Cuencas oficiales para el 3D del simulacro Combeima 2021 (Cortolima, servicios ArcGIS públicos sia.cortolima.gov.co).

· Límite del POMCA del río Coello (POMCAS_adoptados, capa 1 "Limite POMCAS Adoptados", adoptado con metodología MADS 2013).
· Subcuenca del río Combeima (2121.10) y sus microcuencas (SZH/SZH_NSS_MCC_2022, 1:25.000, 2022).
· Drenajes 1:25.000 de la subcuenca (Hidrologia/Drenajes_Tolima, con orden de Strahler y microcuenca).
Salida: data/simulacro/combeima-2021/cuencas.json (GeoJSON en WGS84, coordenadas con 5 decimales).
"""
import json, os, urllib.parse, urllib.request

C = "https://sia.cortolima.gov.co/arcgis/rest/services/"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "simulacro", "combeima-2021", "cuencas.json")

def consulta(svc, where, campos, simp, pagina=1000):
    feats, off = [], 0
    while True:
        q = {"where": where, "outFields": campos, "outSR": 4326, "geometryPrecision": 5, "maxAllowableOffset": simp,
             "resultOffset": off, "resultRecordCount": pagina, "f": "geojson"}
        d = json.load(urllib.request.urlopen(C + svc + "/query?" + urllib.parse.urlencode(q), timeout=180))
        fs = d.get("features", [])
        feats += [f for f in fs if f.get("geometry")]
        if len(fs) < pagina:
            return feats
        off += pagina

def limpiar(fs, props):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {k: f["properties"].get(v) for k, v in props.items()},
                                                       "geometry": f["geometry"]} for f in fs]}

if __name__ == "__main__":
    pomca = consulta("POMCAS_adoptados/MapServer/1", "POMCA_ADOPTADO LIKE 'Rio Coello%'", "POMCA_ADOPTADO,EST_POMCA,AREA_ha", 0.0003)
    mcc = consulta("SZH/SZH_NSS_MCC_2022/MapServer/0", "COD_MICROC = '2121.10' OR COD_MICROC LIKE '2121.10.%'",
                   "MICROC,COD_MICROC,NIVEL_1,NIVEL_2,NIVEL_3", 0.00008)
    dren = consulta("Hidrologia/Drenajes_Tolima/MapServer/0", "COD_MICROC = '2121.10' OR COD_MICROC LIKE '2121.10.%'",
                    "NMG,ORDEN,MICROC,COD_MICROC,COD_CORRIENTE", 0.00005)
    for f in dren:
        try: f["properties"]["ORDEN"] = int(f["properties"]["ORDEN"] or 0)
        except ValueError: f["properties"]["ORDEN"] = 0
    out = {"fuente": "CORTOLIMA (sia.cortolima.gov.co): POMCA río Coello adoptado (MADS 2013); microcuencas SZH_NSS_MCC 1:25.000 (2022); drenajes 1:25.000",
           "pomca": limpiar(pomca, {"n": "POMCA_ADOPTADO", "est": "EST_POMCA", "ha": "AREA_ha"}),
           "microcuencas": limpiar(mcc, {"n": "MICROC", "cod": "COD_MICROC", "n1": "NIVEL_1", "n2": "NIVEL_2", "n3": "NIVEL_3"}),
           "drenajes": limpiar(dren, {"n": "NMG", "o": "ORDEN", "mc": "MICROC", "cod": "COD_MICROC"})}
    json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(pomca), "pomca;", len(mcc), "microcuencas;", len(dren), "drenajes;", os.path.getsize(OUT) // 1024, "KB")
