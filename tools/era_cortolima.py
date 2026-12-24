#!/usr/bin/env python3
"""Evaluación Regional del Agua (ERA) de Cortolima, fases I y II, a data/era-cortolima.json (páginas El Niño y Análisis).

Fuente: servicios de mapas de Cortolima (sia.cortolima.gov.co, carpeta ERA): los resultados de cada fase llevados a los límites
de cuencas de 2022. Son 93 unidades en la fase I y 140 en la II. De cada unidad se guarda, para el año medio y el año seco:
IVH (vulnerabilidad al desabastecimiento), IUA (uso del agua), IRH (regulación), rendimiento, oferta y demanda.
Del IUA solo se guarda la categoría: el número de la fase I trae errores donde la oferta disponible queda en cero o negativa.
Los puntos de calidad del agua (ICA) también se guardan.

Nada se calcula aquí salvo qué parte de cada municipio cae en cada unidad (área). La fase III no está en esos servicios.
Uso: python3 tools/era_cortolima.py      Necesita shapely 2.1 (simplificar sin abrir huecos entre unidades vecinas)."""
import datetime as dt, json, pathlib, re, time, urllib.parse as q, urllib.request as u
import shapely
from shapely.geometry import mapping, shape

RAIZ = pathlib.Path(__file__).resolve().parent.parent
URL = "https://sia.cortolima.gov.co/arcgis/rest/services/ERA/"
F1, F2 = "ERA_F1_APLICACION", "ERA_F2_APLICACION"
CAPAS = {1: dict(ivh=(F1, 12), rh=(F1, 5), oh=(F1, 10), ius=(F1, 13), ium=(F1, 14), irh=(F1, 15), dh=(F1, 25), ica=("ERA_F1_APLICACION_ICA_IACAL", 0)),
         2: dict(ivh=(F2, 13), rh=(F2, 6), oh=(F2, 11), ius=(F2, 14), ium=(F2, 15), irh=(F2, 16), dh=(F2, 26), ica=(F2, 27))}
NIVEL = ["Muy baja", "Baja", "Media", "Alta", "Muy alta"]                              # IVH
USO = ["Muy bajo", "Bajo", "Moderado", "Alto", "Muy alto", "Crítico"]                  # IUA
REG = ["Muy baja", "Baja", "Moderada", "Alta", "Muy alta"]                             # IRH
DEM = [("Agrícola", "DH_Agricola_l_s"), ("Consumo humano y doméstico", "DH_Consumo_Humano_Domestico_l_s"), ("Pecuaria", "DH_Pecuario_l_s"),
       ("Piscícola", "DH_Piscicola_l_s"), ("Generación de energía", "DH_Generacion_de_Energia_l_s"), ("Industrial", "DH_Industrial_l_s"),
       ("Minería", "DH_Mineria_l_s"), ("Recreativa", "DH_Recreativo_l_s"), ("Fauna y flora", "DH_Fauna_Flora_l_s")]
TILDES = {"Rio": "Río", "Frio": "Frío", "Saldana": "Saldaña", "Guali": "Gualí", "Guarino": "Guarinó", "Amoya": "Amoyá", "Anamichu": "Anamichú", "Pata": "Patá", "Ata": "Atá",
          "Bermellon": "Bermellón", "Cambrin": "Cambrín", "Ilusion": "Ilusión", "Jose": "José", "Guanabano": "Guanábano", "Tamara": "Támara", "Quebradon": "Quebradón"}


def lee(servicio, capa, geom=False):
    r, i = [], 0
    while True:
        p = dict(where="1=1", outFields="*", returnGeometry=str(geom).lower(), outSR=4326, f="geojson" if geom else "json", resultOffset=i, resultRecordCount=200, geometryPrecision=6)
        for k in range(4):
            try: d = json.load(u.urlopen(f"{URL}{servicio}/MapServer/{capa}/query?{q.urlencode(p)}", timeout=150)); break
            except OSError as e:
                if k == 3: raise
                print("reintento", servicio, capa, e); time.sleep(5 * (k + 1))
        if "features" not in d: raise SystemExit(f"{servicio}/{capa}: {str(d)[:200]}")
        r += [(x["properties"], x["geometry"]) if geom else x["attributes"] for x in d["features"]]
        if len(d["features"]) < 200: return r
        i += 200


def nivel(lista, v):
    """Posición en la escala, sin fijarse en mayúsculas ni tildes («Critico», «Muy Bajo»)."""
    s = (v or "").strip().lower().replace("í", "i"); n = [x.lower().replace("í", "i") for x in lista]
    if s not in n: raise SystemExit(f"categoría desconocida: {v!r}")
    return n.index(s)


def nombre(c):
    """Rio_Coello_3 -> Río Coello, tramo 3; Directos_Magdalena_Opia -> Directos al Magdalena (Opia)."""
    p = [TILDES.get(x, x) for x in c.strip("_ ").split("_")]
    tramo = f", tramo {p.pop()}" if re.fullmatch(r"\d+", p[-1]) else ""
    if p[:2] == ["Directos", "Magdalena"]: return "Directos al Magdalena" + (f" ({' y '.join(p[2:])})" if p[2:] else "") + tramo
    return " ".join(p) + tramo


def cuenca(s):
    s = re.sub(r"\s+", " ", re.sub(r"\s*-\s*(NSS|SZH)\s*$", "", s)).strip()
    s = re.sub(r"\w+", lambda m: TILDES.get(m[0], m[0]), s).replace("tetuan", "Tetuán").replace("Otros", "otros").replace("entre rios", "entre los ríos")
    return {"Río Anchique Río Chenche y otros directos al Magdalena": "Ríos Anchique, Chenche y otros directos al Magdalena",
            "Río Tetuán Río Ortega": "Ríos Tetuán y Ortega", "Río Recio y Río Venadillo": "Ríos Recio y Venadillo"}.get(s, s)


def main():
    cuencas = {p["CODPOMCA"]: cuenca(p["NOM_POMCA"]) for p in lee("FASES_ERA", 1)}
    uni, gs, ica = [], [], []
    for fase, C in CAPAS.items():
        T = {k: {r["COD_ERA_F1"]: r for r in lee(*C[k])} for k in ("rh", "oh", "ius", "ium", "irh", "dh")}
        for p, g in lee(*C["ivh"], geom=True):
            c = p["COD_ERA_F1"]; d = T["dh"].get(c); n2 = lambda x: None if x is None else round(x, 2)
            uni.append({"n": nombre(c), "f": fase, "c": p["CODPOMCA"], "km2": round(p["Shape.STArea()"] / 1e6, 1),
                        "ivh": [nivel(NIVEL, p["IVH_AM"]), nivel(NIVEL, p["IVH_AS"])], "iua": [nivel(USO, T["ium"][c]["CA_IUA_AM"]), nivel(USO, T["ius"][c]["CA_IUA_AS"])],
                        "irh": nivel(REG, T["irh"][c]["IRH_CAT"]), "rh": [n2(T["rh"][c]["RH_M"]), n2(T["rh"][c]["RH_S"])], "oh": [n2(T["oh"][c]["OH_M"]), n2(T["oh"][c]["OH_S"])],
                        "dh": None if d is None else [n2(d[k] or 0) for _, k in DEM], "cod": c})
            gs.append(shape(g).buffer(0))
            if d is None: print("sin demanda:", c)
        for r in lee(*C["ica"]):
            if r["lat"] is None or not r["Descrip"]: continue
            f = r["Fecha"]; ica.append([round(r["lat"], 5), round(r["long_"], 5), r["Nombre"], r["Descrip"].strip().capitalize(), fase, dt.datetime.fromtimestamp(f / 1000, dt.timezone.utc).strftime("%Y-%m") if f else None])
    # municipios: parte del área (‰) en cada unidad, y cuánto de su área está evaluado
    M = json.loads((RAIZ / "data/municipios-tolima.json").read_text(encoding="utf8"))["geo"]["features"]; mun = {}
    for f in M:
        m = shape(f["geometry"]).buffer(0); x = [(i, round(1000 * m.intersection(g).area / m.area)) for i, g in enumerate(gs) if m.intersects(g)]
        mun[f["properties"]["n"]] = sorted([a for a in x if a[1] >= 3], key=lambda a: -a[1])
    sim = shapely.coverage_simplify(gs, .0012) if shapely.coverage_is_valid(gs) else [g.simplify(.0007) for g in gs]
    print("cobertura válida:", shapely.coverage_is_valid(gs))
    for x, g in zip(uni, sim):
        g = shapely.set_precision(g, .0001); ps = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1e-6]
        x["g"] = [[[[round(a, 4), round(b, 4)] for a, b in r] for r in mapping(p)["coordinates"]] for p in ps]
    r = {"fuente": "Cortolima, Evaluación Regional del Agua (ERA), fases I y II, con los límites de cuencas de 2022 (sia.cortolima.gov.co)",
         "leido": dt.date.today().isoformat(), "niveles": {"ivh": NIVEL, "iua": USO, "irh": REG}, "demanda": [n for n, _ in DEM], "cuencas": cuencas, "u": uni, "mun": mun, "ica": ica}
    o = RAIZ / "data/era-cortolima.json"; o.write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(o, o.stat().st_size, "bytes;", len(uni), "unidades;", len(ica), "puntos de calidad")


if __name__ == "__main__":
    main()
