# Ibagué Vivo: trees of Comuna 1 from the Censo de Arbolado urbano de Ibagué (Alcaldía, datos.gov.co am4p-tz7w), each at its
# own point with its own height, trunk and crown, drawn with the shape of its species (Jack 2026-12-18).
#   curl "https://www.datos.gov.co/resource/am4p-tz7w.json?comuna=1&\$limit=50000" -o censo.json
#   python3 tools/ibague_vivo_arboles.py censo.json data/ibague-vivo/comuna1.json data/ibague-vivo/arboles.bin
# Coordinates: MAGNA-SIRGAS / Colombia Bogotá zone (EPSG:3116). The export lost its decimal points, so x/y keep 6 integer
# digits ("8828670887" = 882867.0887 m) and heights/diameters >= 13 are tenths ("65" = 6,5 m).
# The ground height is NOT stored: ivciudad.js reads it from the same terrain tiles the map draws, so nothing floats.
import sys, json, struct
from pyproj import Transformer
censo, cj, outb = sys.argv[1:4]
D = json.load(open(cj)); lon0, lat0 = D["o"]; h0 = D["h0"]
import math
KX, KY = 111320 * math.cos(math.radians(lat0)), 110574
tr = Transformer.from_crs(3116, 4326, always_xy=True)
def num(v, cap=13):
    try: f = float(v)
    except Exception: return None
    return f / 10 if f >= cap else f
# shape: 0 round crown, 1 wide umbrella crown, 2 cone (pines, cypress), 3 columnar (araucaria), 4 tall palm (one trunk and a
# star of fronds), 5 clump palm (fronds from the ground), 6 shrub. tone: 0 dark, 1 mid, 2 light, 3 blue-green
SOMBRILLA = ("Saman", "Ocobo", "Vainillo", "Almendro", "Acacio", "Cachimbo", "Cambulo", "Tulipan", "Gualanday", "Caracoli",
             "Guayacan", "Leucaena", "Mata_raton", "Igua", "Chicala", "Pisquin", "Guacimo", "Cedro", "Ceiba", "Payande", "Clavellino",
             "Flamboyan", "Orejero", "Nauno", "Dinde", "Totumo", "Acacia")
CONO = ("Pino", "Cipres", "Pino_cipres", "Pino_libro", "Pino_romeron", "Pino_patula", "Ciprés")
MATA = ("Palma_areca", "Palma_robelina", "Palma_bayoneta", "Arbol_de_la_felicidad", "Palma_abanico", "Palma_sagu", "Palma_cica")
OSCURO = ("Mango", "Caucho", "Naranjo", "Mandarino", "Limon", "Guanabano", "Aguacate", "Chirimoyo", "Laurel", "Mamoncillo", "Ficus")
CLARO = ("Vainillo", "Almendro", "Acacio", "Leucaena", "Guayabo", "Papaya", "Yarumo", "Gualanday", "Ocobo", "Tulipan", "Nacedero")
def forma(nom, hab, alt):
    if nom.startswith("Araucaria"): return 3
    if nom.startswith(CONO): return 2
    if nom.startswith(MATA): return 5
    if hab == "Palma" or nom.startswith("Palma"): return 4 if alt >= 3.5 else 5
    if hab == "Arbusto": return 6
    if nom.startswith(SOMBRILLA): return 1
    return 0
ARB = []
for t in json.load(open(censo)):
    try: X = float(t["x"][:6] + "." + t["x"][6:]); Y = float(t["y"][:6] + "." + t["y"][6:])
    except Exception: continue
    lo, la = tr.transform(X, Y); ex, ny = (lo - lon0) * KX, (la - lat0) * KY
    alt = num(t.get("altura_total")) or 5; fus = num(t.get("altura_fuste")) or min(2, alt / 3); cop = num(t.get("diametro_copa")) or 3
    alt = min(max(alt, .8), 32); fus = min(max(fus, .2), alt * .8); cop = min(max(cop, .8), 22)
    nom = t.get("nom_comun") or ""; f = forma(nom, t.get("habito_creciemiento") or "", alt)
    tono = 3 if f in (2, 3) else 0 if nom.startswith(OSCURO) else 2 if nom.startswith(CLARO) else 1
    if t.get("densidad_follaje") == "Ralo": cop *= .85
    ARB.append((ex, ny, 0, alt, fus, cop / 2, f + 10 * tono))
with open(outb, "wb") as fo:
    # IVA2: f64 lon0, lat0, h0, u32 n, then f32[n*7]: x, y (m east/north of lon0/lat0), 0 (ground: read at run time),
    # total height, trunk height, crown radius, shape + 10*tone
    fo.write(b"IVA2" + struct.pack("<3dI", lon0, lat0, h0, len(ARB)))
    for a in ARB: fo.write(struct.pack("<7f", *a))
import collections; print(len(ARB), collections.Counter(a[6] % 10 for a in ARB), file=sys.stderr)
