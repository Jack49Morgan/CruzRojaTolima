#!/usr/bin/env python3
"""⛰️ Simulación Rosas: calca los dos mapas publicados del deslizamiento → data/simulacion/rosas-2023/trazo.json.

  --sgc=informe.pdf   figura 45 del informe del Servicio Geológico Colombiano (CC BY 4.0): contorno el 10, el 13 y el 18 de enero de 2023
                      https://www2.sgc.gov.co/Noticias/tpaginas/Concepto_Tecnico_SGC_Rosas_Cauca_20220124.pdf
  --sertit=mapa.jpg   mapa de impacto de ICube-SERTIT para la Carta Internacional (activación 794), Pléiades del 3 feb 2023: contorno,
                      edificios y vías. https://disasterscharter.org/cos-api/api/file/public/article-image/28554633
  --ver=carpeta       guarda lo calcado sobre cada mapa, para revisarlo

Ninguno publica los polígonos: se siguen los colores de la leyenda en la imagen y se ubican con la cuadrícula de cada mapa. Los huecos que dejan
los rótulos y las vías sobre la línea se cierran. Las hectáreas calcadas se comparan con las publicadas y van en el mismo archivo.
Necesita numpy, scipy, opencv, pillow, pyproj, shapely, scikit-image y pdfimages.
"""
import json, os, subprocess, sys, tempfile
import cv2, numpy as np, shapely
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd
from shapely.geometry import LineString, Polygon, mapping
from shapely.ops import linemerge, unary_union
Image.MAX_IMAGE_PIXELS = None
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "simulacion", "rosas-2023", "trazo.json")
UTM, GEO = Transformer.from_crs(4326, 32618, always_xy=True), Transformer.from_crs(32618, 4326, always_xy=True)
disco = lambda k: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))

def poligonos(m, afin, tol, minimo):
    """Máscara → multipolígono UTM, con sus huecos."""
    c, h = cv2.findContours(m.astype("u1"), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE); P = []
    for i, a in enumerate(c):
        if h[0][i][3] >= 0 or len(a) < 4: continue
        hu, j = [], h[0][i][2]
        while j >= 0:
            if len(c[j]) > 3: hu.append(afin(c[j][:, 0].astype(float)))
            j = h[0][j][0]
        P.append(Polygon(afin(a[:, 0].astype(float)), hu).buffer(0))
    g = unary_union(P).simplify(tol); return unary_union([p for p in getattr(g, "geoms", [g]) if p.area >= minimo])
def a_geo(g):
    return red(mapping(shapely.transform(g, lambda p: np.c_[GEO.transform(p[:, 0], p[:, 1])])))
def red(o):
    if isinstance(o, dict): return {"type": o["type"], "coordinates": red(o["coordinates"])}
    return round(o, 6) if isinstance(o, float) else [red(x) for x in o]

def sgc(pdf, ver):
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["pdfimages", "-png", "-f", "45", "-l", "45", pdf, t + "/f"], check=True); a = np.asarray(Image.open(t + "/f-000.png").convert("RGB")).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # marcas del marco: 76°47'0", 76°46'30", 76°46'0" en x = 248, 522 y 795,5; 2°15'30" a 2°14'0" en y = 148, 422, 696 y 969,5
    lon, la = np.polyfit([248, 522, 795.5], [-76 - 47 / 60, -76 - 46.5 / 60, -76 - 46 / 60], 1), np.polyfit([148, 422, 696, 969.5], [2 + 15.5 / 60, 2.25, 2 + 14.5 / 60, 2 + 14 / 60], 1)
    afin = lambda p: np.c_[UTM.transform(np.polyval(lon, p[:, 0]), np.polyval(la, p[:, 1]))]
    rojo = (r > 170) & (g < 90) & (b < 85) & (r - np.maximum(g, b) > 100); nar = (r > 200) & (g > 120) & (g < 200) & (b < 90); ver_ = (g > 150) & (r < 110) & (b > 110) & (g - r > 80)
    for m in (rojo, nar, ver_): m[1040:, :300] = m[:, :300] = m[1100:, 400:] = False   # leyenda y créditos
    rojo = rojo.astype("u1")
    for p, q in PUENTES: cv2.line(rojo, p, q, 1, 2)
    R = {}
    for k, m in (("18", rojo), ("13", rojo | nar), ("10", rojo | nar | ver_)):
        m = m.astype("u1"); m[:1000] = cv2.morphologyEx(m, cv2.MORPH_CLOSE, disco(3))[:1000]; L, _ = nd.label(m == 0); i = L[500, 470]; assert i and i != L[5, 5], k + " abierto"
        z = (L == i) | ((L > 0) & (L != L[5, 5]) & (np.arange(a.shape[0])[:, None] > 1000) & (k != "10")); z = cv2.dilate(z.astype("u1"), disco(2));   # la cola de abajo es tan angosta que la línea la parte
        R[k] = poligonos(z, afin, 3, 500)
        print("SGC", k, "ene:", round(R[k].area / 1e4, 2), "ha")
        if ver: v = a.astype("u1").copy(); v[z > 0] = v[z > 0] // 2 + np.array([0, 100, 0], "u1"); Image.fromarray(v).save(f"{ver}/sgc{k}.png")
    return R
PUENTES = [((386, 878), (391, 892)), ((420, 878), (432, 905))]   # la línea roja tapada por los rótulos «Vda. Chontaduro» y «Quebrada Chontaduro»

def sertit(jpg, ver):
    Y, X = 74, 115; rgb = np.asarray(Image.open(jpg).convert("RGB"))[Y:9830, X:5433]; a = rgb.astype("i2"); H, W = a.shape[0] // 2, a.shape[1] // 2
    c = lambda t, s: (np.abs(a - np.array(t, "i2")).max(2) < s).astype("u1")
    linea, rojo, nar, bla, crema = c((245, 202, 123), 14), c((230, 0, 0), 30), c((255, 170, 0), 30) | c((230, 152, 0), 30), c((225, 225, 225), 4), c((255, 255, 190), 25)
    # cuadrícula UTM del mapa: E 301500 y 303000 en x = 840 y 4384; N 249000, 247500 y 246000 en y = 1620, 5163 y 8707
    ex, ny = np.polyfit([840, 4384], [301500, 303000], 1), np.polyfit([1620, 5163, 8707], [249000, 247500, 246000], 1); M = ex[0]
    f1 = lambda p: np.c_[np.polyval(ex, p[:, 0] + X), np.polyval(ny, p[:, 1] + Y)]; f2 = lambda p: f1(p * 2 + .5)
    mitad = lambda m: m[:2 * H, :2 * W].reshape(H, 2, W, 2).max((1, 3))
    l, ro, na, bl = map(mitad, (linea, rojo, nar, bla)); chica = cv2.resize(rgb, (W, H), interpolation=cv2.INTER_AREA).astype(int); tinte = chica[..., 0] - chica[..., 2]
    barrera = cv2.morphologyEx(l | ro | ((bl | na) & cv2.dilate(l, disco(16))), cv2.MORPH_CLOSE, disco(2)); mk = np.zeros((H, W), "i4")
    # semillas: con la línea engrosada los huecos quedan cerrados; cada mancha es de adentro si tiene el relleno anaranjado de la leyenda
    for k in (24, 16, 11, 7, 4, 2):
        L, n = nd.label(cv2.dilate(barrera, disco(k)) == 0); ar = np.bincount(L.ravel(), minlength=n + 1); t = nd.mean(tinte, L, np.arange(n + 1)); ya = np.bincount(L.ravel(), weights=(mk > 0).ravel(), minlength=n + 1) > 0
        q = ~ya & (ar > 60); q[0] = False; s = (np.where(t > 32, 2, 1) * q)[L]; mk = np.where((mk == 0) & (s > 0), s, mk).astype("i4")
    mk = np.ascontiguousarray(mk); cv2.watershed(np.repeat((barrera * 200)[..., None], 3, 2).copy(), mk); z = (mk == 2).astype("u1"); z |= cv2.dilate(z, disco(2)) & (barrera | (mk < 0))
    # retazos sin semilla: con relleno anaranjado y pegados a la línea
    res = cv2.morphologyEx(((cv2.blur(tinte.astype("f4"), (9, 9)) > 45) & (z == 0)).astype("u1"), cv2.MORPH_OPEN, disco(4)); L, n = nd.label(res); ar = np.bincount(L.ravel()); toca = np.bincount(L.ravel(), weights=cv2.dilate(l, disco(12)).ravel()) / ar
    q = (ar * 4 * M * M < 3000) & (toca > .7) & (nd.maximum(cv2.dilate(z, disco(4)), L, np.arange(n + 1)) > 0); q[0] = False; z |= q[L].astype("u1"); z = cv2.morphologyEx(z, cv2.MORPH_CLOSE, disco(3))
    L, n = nd.label(z == 0); ar = np.bincount(L.ravel()); t = nd.mean(tinte, L, np.arange(n + 1)); q = (ar * 4 * M * M < 12000) & (t > 30); q[0] = False; z |= q[L].astype("u1")
    G = poligonos(z, f2, 1.2, 150); print("SERTIT:", round(G.area / 1e4, 1), "ha,", len(G.geoms), "manchas; la mayor", round(max(p.area for p in G.geoms) / 1e4, 1))
    def puntos(m):
        o = cv2.morphologyEx(m, cv2.MORPH_OPEN, disco(7)); d = cv2.distanceTransform(o, cv2.DIST_L2, 5); pk = (d == cv2.dilate(d, disco(7))) & (d > 6); L, n = nd.label(cv2.dilate(pk.astype("u1"), disco(3)))
        return f1(np.array([(x, y) for y, x in nd.center_of_mass(pk, L, range(1, n + 1))])), cv2.dilate(o, disco(3))
    des, quita = puntos(rojo); pos, _ = puntos(crema); print("SERTIT:", len(des), "edificios destruidos,", len(pos), "posiblemente dañados")
    def vias(m, resta):
        from skimage.morphology import skeletonize
        m = mitad(m); m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, disco(4)); L, n = nd.label(m, np.ones((3, 3))); ar = np.bincount(L.ravel()); ex_ = nd.find_objects(L)
        ok = np.array([False] + [max(s.stop - s.start for s in e) > 45 for e in ex_]); sk = skeletonize(ok[L]); P = set(zip(*np.nonzero(sk))); S = []
        for y, x in P:
            for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
                if (y + dy, x + dx) in P and not (dy and dx and ((y + dy, x) in P or (y, x + dx) in P)): S.append(LineString(f2(np.array([(x, y), (x + dx, y + dy)], float))))
        g = linemerge(S); return unary_union([k.simplify(1.5) for k in getattr(g, "geoms", [g]) if k.length > 25])
    vd, va = vias(rojo, quita), vias(nar, None); print("SERTIT: vías destruidas", round(vd.length), "m; dañadas", round(va.length), "m")
    if ver:
        v = chica.astype("u1"); v[z > 0] = v[z > 0] // 2 + np.array([0, 60, 127], "u1"); inv = lambda p: tuple(int(round(k)) for k in (((p[0] - ex[1]) / ex[0] - X) / 2, ((p[1] - ny[1]) / ny[0] - Y) / 2))
        for q, col in ((des, (255, 0, 255)), (pos, (0, 255, 0))): [cv2.circle(v, inv(p), 12, col, 3) for p in q]
        for q, col in ((vd, (255, 0, 0)), (va, (255, 255, 0))): [cv2.polylines(v, [np.array([inv(p) for p in k.coords])], False, col, 5) for k in getattr(q, "geoms", [q])]
        Image.fromarray(v).resize((W // 2, H // 2)).save(ver + "/sertit.png")
    return G, des, pos, vd, va

if __name__ == "__main__":
    arg = lambda k: next((x[len(k) + 3:] for x in sys.argv if x.startswith(f"--{k}=")), None); ver = arg("ver")
    S = sgc(arg("sgc"), ver); G, des, pos, vd, va = sertit(arg("sertit"), ver); pt = lambda q: [[round(float(v), 6) for v in GEO.transform(*p)] for p in q]
    json.dump({"fuente": "Contornos del 10, 13 y 18 de enero: Servicio Geológico Colombiano, figura 45 (CC BY 4.0). Contorno, edificios y vías del 3 de febrero: © ICube-SERTIT 2023, Carta Internacional, activación 794; Pléiades © CNES 2023, distribución Airbus DS. Calcados de las imágenes publicadas",
        "sgc": {k: {"ha": round(g.area / 1e4, 1), "g": a_geo(g)} for k, g in S.items()}, "ha_sgc": {"10": 64.72, "13": 87.16, "18": 89.12},
        "sertit": {"ha": round(G.area / 1e4, 1), "g": a_geo(G), "destruidos": pt(des), "posibles": pt(pos), "vias_destruidas": a_geo(vd), "vias_danadas": a_geo(va)}}, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print(os.path.getsize(OUT) // 1024, "KB")
