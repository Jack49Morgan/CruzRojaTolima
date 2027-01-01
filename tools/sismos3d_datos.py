"""Data for sismos3d.html (3D earthquakes beneath Tolima), from official sources only. Writes data/sismos3d/:

  sismos.json  earthquakes of M 2.5+ in the box located by the Servicio Geologico Colombiano, and only those (Jack, 2027-01-01), one row each:
               [id, lon, lat, depth km, magnitude, unix time, magnitude type, place]
               From 1993 they come from the Bulletin of the International Seismological Centre, to which SGC sends its catalogue (network
               code RSNC). In the days covered by catalogo-sgc.json that file is used instead.
  catalogo-sgc.json  what the team exported by hand from https://www.sgc.gov.co/catalogo. The monthly Action reads it and never writes it;
               only the command "catalogo" does.
  placa.json   USGS Slab2 South America: top of the Nazca plate and its lower face (km below sea level)
  fallas.json  SGC "Mapa de fallas y estructuras geologicas asociadas de Colombia 2026" (their public ArcGIS layer)

SGC's own site refuses requests from servers and from other pages, so nothing here reads it.
  pip install rasterio numpy shapely
  python3 tools/sismos3d_datos.py sismos|tablero|placa|fallas [folder with the Slab2 .grd files]
Slab2 grids: Slab2Distribute_Mar2018.tar.gz, https://www.sciencebase.gov/catalog/item/5aa1b00ee4b0b1c392e86467
"""
import concurrent.futures as cf, datetime as dt, glob, json, math, os, re, sys, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "sismos3d")
W, S, E, N = json.load(open(os.path.join(OUT, "base.json")))["caja"]
MMIN, Y0 = 2.5, 1993                                            # SGC has nothing in the ISC before 1993
UTC = dt.timezone.utc

def get(url, params, tries=3):
    u = url + "?" + urllib.parse.urlencode(params)
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "sismos3d-builder/1.0"}), timeout=90) as r: return r.read()
        except Exception:
            if k == tries - 1: raise

BOX = dict(minlatitude=S, maxlatitude=N, minlongitude=W, maxlongitude=E)
strip = lambda e: [setattr(x, "tag", x.tag.split("}")[-1]) for x in e.iter()]
def isc_year(y, caja=None, mmin=MMIN):
    raw = get("https://www.isc.ac.uk/fdsnws/event/1/query", dict(format="xml", starttime=f"{y}-01-01", endtime=f"{y+1}-01-01", minmagnitude=mmin,
              includeallorigins="true", includeallmagnitudes="true", **(caja or BOX)))
    if not raw.strip(): return []
    raw = re.sub(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]", b"", raw)       # the ISC file carries stray control characters
    root = ET.fromstring(raw); strip(root); out = []
    for ev in root.iter("event"):
        if ev.findtext("type") not in (None, "earthquake"): continue
        who = lambda e: e.findtext("creationInfo/agencyID") or e.findtext("creationInfo/author")
        o = next((o for o in ev.findall("origin") if who(o) == "RSNC"), None)
        if o is None or o.findtext("depth/value") is None: continue
        ms = {m.findtext("type"): float(m.findtext("mag/value")) for m in ev.findall("magnitude") if who(m) == "RSNC"}
        k = next((k for k in ("Mw", "MW", "Mwr", "ML", "MLv", "MLh", "mb", "mB", "M", "Mc") if k in ms), None)
        if k is None: continue
        t = dt.datetime.fromisoformat(o.findtext("time/value").replace("Z", "+00:00")).timestamp()
        out.append(dict(id="isc" + ev.get("publicID").split("=")[-1], lon=float(o.findtext("longitude/value")), lat=float(o.findtext("latitude/value")),
                        d=float(o.findtext("depth/value")) / 1000, m=ms[k], t=t, k=k, place="", src="S"))
    return out

def sismos():
    from shapely.geometry import shape, Point
    from shapely.strtree import STRtree
    now = dt.datetime.now(UTC)
    with cf.ThreadPoolExecutor(3) as ex: Sg = [e for p in ex.map(isc_year, range(Y0, now.year + 1)) for e in p]
    if len(Sg) < 3000: sys.exit(f"only {len(Sg)} earthquakes from the ISC: the saved copy stays")
    f = os.path.join(OUT, "catalogo-sgc.json"); cat = json.load(open(f, encoding="utf8")) if os.path.exists(f) else None
    if cat:          # inside its days the exported catalogue is complete and newer than what the ISC has
        Sg = [e for e in Sg if not cat["desde"] <= e["t"] <= cat["hasta"]]
        Sg += [dict(zip(("id", "lon", "lat", "d", "m", "t", "k", "place"), q)) for q in cat["q"]]
    # municipality names: Tolima from index.html, the rest of the country from the map of Situacion Colombia
    geo = json.loads(re.search(r"const TOLIMA_GEO = (\{.*?\});\n", open(os.path.join(ROOT, "index.html"), encoding="utf8").read()).group(1))
    F = geo["mun"]["features"]; G = [shape(f["geometry"]) for f in F]; tree = STRtree(G)
    name = lambda f: next(v for k, v in f["properties"].items() if isinstance(v, str) and not v.isdigit())
    DEP = {"05": "Antioquia", "11": "", "15": "Boyacá", "17": "Caldas", "18": "Caquetá", "19": "Cauca", "25": "Cundinamarca", "27": "Chocó", "41": "Huila", "50": "Meta", "63": "Quindío", "66": "Risaralda", "73": "Tolima", "76": "Valle del Cauca"}
    col = [f for f in json.load(open(os.path.join(ROOT, "data", "colombia-municipios.json"), encoding="utf8"))["features"] if W - 1 < f["properties"]["lo"] < E + 1 and S - 1 < f["properties"]["la"] < N + 1]
    CG = [shape(f["geometry"]) for f in col]; ct = STRtree(CG)
    def vecino(p):                                       # the closest outline: that map is simplified and leaves small gaps; never Tolima, whose own outline is exact
        q = [j for j in ct.query(p.buffer(.2)) if col[j]["properties"]["c"][:2] != "73"]
        if not q: return ""
        f = col[min(q, key=lambda j: CG[j].distance(p))]["properties"]; d = DEP.get(f["c"][:2], ""); return f["n"] + (f", {d}" if d else "")
    seen, rows = set(), []
    for e in sorted(Sg, key=lambda e: e["t"]):
        k = (round(e["t"]), round(e["lon"], 2), round(e["lat"], 2))
        if k in seen or round(e["m"], 1) < MMIN or not (W <= e["lon"] <= E and S <= e["lat"] <= N): continue
        seen.add(k); p = Point(e["lon"], e["lat"]); i = [j for j in tree.query(p) if G[j].contains(p)]
        rows.append([e["id"], round(e["lon"], 4), round(e["lat"], 4), round(e["d"], 1), round(e["m"], 1), round(e["t"]), e["k"], name(F[i[0]]) if i else vecino(p)])
    # the record ends where SGC's data ends; midnight in Colombia is 05:00 UTC
    last = max(rows[-1][5], cat["hasta"] if cat else 0)
    json.dump(dict(desde=int(dt.datetime(Y0, 1, 1, 5, tzinfo=UTC).timestamp()), hasta=int(last), mmin=MMIN, catalogo=[cat["desde"], cat["hasta"]] if cat else None, q=rows),
              open(os.path.join(OUT, "sismos.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(f"saved {len(rows)}, {sum(bool(cat) and cat['desde'] <= r[5] <= cat['hasta'] for r in rows)} from the exported catalogue; last {dt.datetime.fromtimestamp(last, UTC)}")

def tablero():
    """SGC earthquakes for the map of the tablero: Tolima and about 150 km around, M 3+ (the map shows 4+; the rest tells which USGS events SGC already has)."""
    caja, mmin = dict(minlatitude=2, maxlatitude=6.5, minlongitude=-77, maxlongitude=-73), 3.0
    with cf.ThreadPoolExecutor(3) as ex: evs = [e for p in ex.map(lambda y: isc_year(y, caja, mmin), range(1993, dt.datetime.now(UTC).year + 1)) for e in p]
    seen, rows = set(), []
    for e in sorted(evs, key=lambda e: e["t"]):
        k = (round(e["t"]), round(e["lon"], 2), round(e["lat"], 2))
        if k in seen or e["m"] < mmin: continue
        seen.add(k); rows.append([round(e["t"]), round(e["lon"], 3), round(e["lat"], 3), round(e["d"]), round(e["m"], 1), e["k"]])
    json.dump(dict(hasta=rows[-1][0], q=rows), open(os.path.join(ROOT, "data", "sismos-sgc.json"), "w"), separators=(",", ":"))
    print(len(rows), "SGC earthquakes, M4+:", sum(r[4] >= 4 for r in rows))

def placa(folder):
    import numpy as np, rasterio
    from rasterio.windows import from_bounds
    pad = 0.25; g = {}
    for k in ("dep", "dip", "thk", "unc"):
        with rasterio.open(glob.glob(os.path.join(folder, f"**/sam_slab2_{k}_*.grd"), recursive=True)[0]) as d:
            L, B, R, T = 360 + W - pad, S - pad, 360 + E + pad, N + pad
            win = from_bounds(L, B, R, T, d.transform).round_offsets().round_lengths()
            a = d.read(1, window=win).astype(float); tr = d.window_transform(win)
        g[k] = a[::-1]                                       # rows from the south
    lon0, lat0 = tr.c + 0.025 - 360, tr.f - 0.025 - 0.05 * (a.shape[0] - 1)
    top = np.abs(g["dep"]); assert not np.isnan(top).any(), np.isnan(top).sum()
    low = top + g["thk"] / np.cos(np.radians(g["dip"]))      # thickness is measured across the plate; this is straight down
    json.dump(dict(lon0=round(lon0, 3), lat0=round(lat0, 3), d=0.05, nx=top.shape[1], ny=top.shape[0], techo=[round(float(v), 1) for v in top.ravel()],
                   piso=[round(float(v), 1) for v in low.ravel()], error=round(float(np.nanmedian(g["unc"])), 1)), open(os.path.join(OUT, "placa.json"), "w"), separators=(",", ":"))
    print(top.shape, "top", top.min(), top.max(), "dip", g["dip"].min(), g["dip"].max(), "thickness", g["thk"].min(), g["thk"].max(), "uncertainty", np.nanmedian(g["unc"]))

def fallas():
    from shapely.geometry import LineString, Polygon
    from shapely.ops import unary_union
    dep = unary_union([Polygon(r) for r in json.load(open(os.path.join(OUT, "base.json")))["borde"]]).buffer(0)
    u = "https://services1.arcgis.com/Og2nrTKe5bptW02d/arcgis/rest/services/MFNEAC_ON_gdb/FeatureServer/"
    out = []
    for layer in (11, 10):
        j = json.loads(get(u + f"{layer}/query", dict(f="json", where="1=1", geometry=f"{W},{S},{E},{N}", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, outFields="Nombre,Cinematica", geometryPrecision=4)))
        assert not j.get("exceededTransferLimit")
        for f in j["features"]:
            for p in f["geometry"]["paths"]:
                c = LineString(p).intersection(dep)
                for g in getattr(c, "geoms", [c]):
                    if g.geom_type != "LineString" or g.length < 0.01: continue
                    g = g.simplify(0.001).segmentize(0.006)      # points close enough to follow the relief
                    out.append(dict(n=(f["attributes"]["Nombre"] or "").strip(), c=(f["attributes"]["Cinematica"] or "").strip(), l=[[round(x, 4), round(y, 4)] for x, y in g.coords]))
    json.dump(dict(f=out), open(os.path.join(OUT, "fallas.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(len(out), sorted({f["n"] for f in out}))

{"sismos": sismos, "tablero": tablero, "fallas": fallas, "placa": lambda: placa(sys.argv[2])}[sys.argv[1]]()
