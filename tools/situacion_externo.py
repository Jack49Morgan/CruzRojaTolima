#!/usr/bin/env python3
"""data/situacion-externo.json for the page Situación Colombia (situacion.html): what a browser cannot read by itself because the source
does not allow other sites to (no CORS).
  alertas     every alert in force in IDEAM's official CAP feed, for the whole country, with the municipios it names
              (tools/ideam_cap.py keeps only those of the Tolima, for the tablero)
  copernicus  activations of Copernicus EMS Rapid Mapping in Colombia and its neighbours: damage and flood maps made by request
Runs with .github/workflows/ideam-cap.yml. If one source fails, what was saved before from it stays, with its own date.

    python3 tools/situacion_externo.py data/situacion-externo.json"""
import datetime as dt, json, pathlib, re, sys, urllib.request
import xml.etree.ElementTree as ET
import ideam_cap as C

COP = "https://rapidmapping.emergency.copernicus.eu/backend/dashboard-api/public-activations"
PAISES = {"Colombia": "Colombia", "Ecuador": "Ecuador", "Peru": "Perú", "Venezuela": "Venezuela", "Panama": "Panamá", "Brazil": "Brasil"}
DEPTOS = {"05": "Antioquia", "08": "Atlántico", "11": "Bogotá", "13": "Bolívar", "15": "Boyacá", "17": "Caldas", "18": "Caquetá", "19": "Cauca", "20": "Cesar",
          "23": "Córdoba", "25": "Cundinamarca", "27": "Chocó", "41": "Huila", "44": "La Guajira", "47": "Magdalena", "50": "Meta", "52": "Nariño",
          "54": "Norte de Santander", "63": "Quindío", "66": "Risaralda", "68": "Santander", "70": "Sucre", "73": "Tolima", "76": "Valle del Cauca",
          "81": "Arauca", "85": "Casanare", "86": "Putumayo", "88": "San Andrés", "91": "Amazonas", "94": "Guainía", "95": "Guaviare", "97": "Vaupés", "99": "Vichada"}
ahora = lambda: dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
limpio = lambda s: re.sub(r"[^a-z ]", "", re.sub(r"\(.*?\)", "", C.norm(s))).strip()


def municipios():
    out = {}
    for f in json.loads((C.ROOT / "data/colombia-municipios.json").read_text(encoding="utf-8"))["features"]:
        p = f["properties"]; out.setdefault(p["c"][:2], {})[limpio(p["n"])] = p["c"]
    return out


def nombrados(texto, mun):
    """codes of the municipios listed as 'Nariño (Cumbal, Cumbitara), Tolima (Prado)', and the names that match none"""
    dep = {limpio(n): c for c, n in DEPTOS.items()}; dep["archipielago de san andres providencia y santa catalina"] = "88"; dep["bogota dc"] = "11"
    cods, sin = [], []
    for d, lista in re.findall(r"([A-ZÁÉÍÓÚÑ][\wáéíóúñ.]*(?: [\wáéíóúñ.]+)*)\s*\(([^)]*)\)", texto):
        # the sentence before the first departamento comes along: "… deslizamientos de tierra en Caquetá"
        k = next((c for n, c in sorted(dep.items(), key=lambda x: -len(x[0])) if limpio(d).endswith(n)), None)
        if not k: continue
        for n in lista.split(","):
            q = limpio(n)
            if not q: continue
            hit = mun[k].get(q) or next((c for m, c in mun[k].items() if m.startswith(q) or q.startswith(m)), None) \
                or next((c for m, c in mun[k].items() if len(q.split()[0]) > 5 and m.split()[0] == q.split()[0]), None)
            if hit: cods.append(hit)
            else: sin.append(f"{DEPTOS[k]}: {n.strip()}")
    return list(dict.fromkeys(cods)), sin


def leer_cap(xml, link, mun):
    r = ET.fromstring(xml); t = C.txt
    if t(r, "c:status") not in ("Actual", "") or t(r, "c:msgType") == "Cancel": return None
    infos = r.findall("c:info", C.NS)
    if not infos: return None
    i = next((x for x in infos if t(x, "c:language").lower().startswith("es")), infos[0])
    tipo, ev = C.event_name(t(i, "c:event")); desc = t(i, "c:description")
    areas = i.findall("c:area", C.NS); nivel = C.level(desc, t(i, "c:headline")) or {"Extreme": "roja", "Severe": "naranja"}.get(t(i, "c:severity"), "amarilla")
    cods, sin = nombrados(desc, mun)
    if not cods: cods, sin = nombrados(" ".join(t(a, "c:areaDesc") for a in areas), mun)
    if sin: print("  sin municipio:", sin)
    zonas = []
    if not cods:      # alerts by zone: the polygons
        for a in areas:
            for p in a.findall("c:polygon", C.NS):
                q = [[float(v) for v in x.split(",")[:2]] for x in (p.text or "").split() if "," in x]
                if len(q) > 3: zonas.append({"n": t(a, "c:areaDesc")[:300], "p": [[round(x, 3), round(y, 3)] for y, x in C.simplify(q, .008)]})
    return {"id": t(r, "c:identifier"), "tipo": tipo, "ev": ev, "nivel": nivel, "desde": t(i, "c:onset") or t(i, "c:effective"), "hasta": t(i, "c:expires"),
            "desc": desc, "que": t(i, "c:instruction")[:900], "mun": cods, "zonas": zonas, "link": link}


def alertas():
    mun, feed, out = municipios(), ET.fromstring(C.get(C.FEED)), []
    for e in feed.findall("a:entry", C.NS):
        link = next((x.get("href") for x in e.findall("a:link", C.NS) if x.get("href")), None)
        if not link: continue
        try: a = leer_cap(C.get(link), link, mun)
        except Exception as x: print("  salta", link, x); continue
        if a and a["id"] not in {o["id"] for o in out}:
            out.append(a); print(f"  {a['nivel']:9} {a['ev']}: {len(a['mun'])} municipios, {len(a['zonas'])} zonas")
    if not out and feed.findall("a:entry", C.NS): raise RuntimeError("ninguna alerta se pudo leer")
    return {"leido": ahora(), "items": sorted(out, key=lambda a: ({"roja": 0, "naranja": 1}.get(a["nivel"], 2), a["ev"]))}


def anillo(wkt):
    m = re.match(r"POLYGON \(\(([^)]*)\)", wkt or "")
    return [[round(float(v), 4) for v in p.split()] for p in m[1].split(",")] if m else None


def copernicus(viejo):
    lista, url = [], COP + "-info/?limit=300"
    while url:
        d = json.loads(C.get(url)); lista += d["results"]; url = d.get("next")
    prev, out = {x["cod"]: x for x in viejo}, []
    for r in lista:
        if not set(r["countries"]) & set(PAISES): continue
        p = prev.get(r["code"])
        if p and p["act"] == r["lastUpdate"]: out.append(p); continue
        q = json.loads(C.get(f"{COP}/?code={r['code']}"))["results"][0]
        x, y = re.findall(r"-?[\d.]+", r["centroid"])
        out.append({"cod": r["code"], "act": r["lastUpdate"], "n": r["name"], "pais": [PAISES[c] for c in r["countries"] if c in PAISES], "tipo": q.get("category"),
                    "fecha": r["eventTime"][:16], "pedido": r["activationTime"][:16], "cerrado": r["closed"], "mapas": r["n_products"],
                    "lo": round(float(x), 3), "la": round(float(y), 3), "razon": (q.get("reason") or "")[:900],
                    "zonas": [{"n": a["name"], "p": anillo(a.get("extent"))} for a in q.get("aois") or [] if anillo(a.get("extent"))]})
        print("  Copernicus", r["code"], r["name"])
    if not out: raise RuntimeError("lista vacía")
    return {"leido": ahora(), "items": sorted(out, key=lambda a: a["fecha"], reverse=True)}


def main(ruta):
    p = pathlib.Path(ruta); old = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}; d = dict(old); mal = 0
    for k, f in (("alertas", alertas), ("copernicus", lambda: copernicus(old.get("copernicus", {}).get("items", [])))):
        try: d[k] = f()
        except Exception as e: mal += 1; print(f"::warning::{k}: {e}")
    vence = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)).strftime("%Y-%m-%dT%H:%MZ")
    # no commit every half hour: only when something changed, or every 3 hours to refresh the date
    if old and all(old.get(k, {}).get("items") == d.get(k, {}).get("items") and old.get(k, {}).get("leido", "") > vence for k in ("alertas", "copernicus")):
        print("sin cambios"); return
    if d != old: p.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if mal == 2: sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(C.ROOT / "data/situacion-externo.json"))
