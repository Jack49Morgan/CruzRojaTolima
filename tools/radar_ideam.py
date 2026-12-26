#!/usr/bin/env python3
"""Radar meteorológico del IDEAM y la Aerocivil sobre el Tolima (Visor de lluvia 3D).

Fuente: https://bart.ideam.gov.co/ospa/radarcol/basemap/, las imágenes públicas del IDEAM, una cada 5 minutos más o menos, con la hora en el nombre:
  · Tablazo/<fecha>/       todo el alcance de El Tablazo, 1 píxel = 570 m;
  · Tablazo/CAR_CUND/…     el mismo barrido dibujado más grande, 1 píxel = 270 m: se ven los haces del radar. Llega al oeste hasta 75,25° O y al sur
                           hasta 3,6° N (Ibagué y el oriente del Tolima). A veces falta o sale unos minutos después;
  · Munchique/<fecha>/     Cerro Munchique, 1 píxel = 430 m.
Si esas carpetas no abren, se usan los GIF de la página de radares (ospa/gifs/Radar/<radar>_Basemap.gif, la última hora y media).
Traen la lluvia dibujada encima de un mapa; aquí se separa sin cambiarla:
  · hora: la del nombre; en los GIF se lee del título de cada cuadro ("... 2026/12/25 17:10 HLC", hora de Colombia), comparando con la forma de cada número;
  · posición: la imagen es una cuadrícula regular de grados; las constantes salen de sus propias líneas de latitud y longitud;
  · valor: cada píxel se compara con la barra de colores del mismo cuadro (0 a 70 dBZ). Si es igual al mapa de fondo, no hay eco;
  · los límites, ríos y letreros dibujados encima de un eco dejan una línea vacía de pocos píxeles: se llena con el promedio de sus vecinos.
El Tablazo se guarda en la cuadrícula fina: primero la imagen completa y encima, donde alcanza, la ampliada.
Comprobado con el archivo original de Munchique del 25/12/2026 16:01 (AWS s3-radaresideam): sin corrimiento, diferencia mediana de 0,5 dBZ.
Un cuadro que no se pueda leer con seguridad (otro tamaño, otra fecha, otro fondo) se descarta.

Salida en <carpeta>/radar: index.json {"tab": {"n", "caja", "centro", "radio" (grados), "nx", "ny", "t": [AAAAMMDDTHHMM en UTC], "z": [las de "t" que ya tienen la imagen ampliada]}, "mun": …, "colores": [71]}
  y <radar>/<hora>.png en grises: 0 = sin eco, 1 + dBZ. Guarda 24 horas .
Uso: python3 tools/radar_ideam.py <carpeta>          Necesita numpy, pillow.
     python3 tools/radar_ideam.py --fondo <imágenes...>   rehace tools/radar/<radar>-fondo.png (si el IDEAM cambia el mapa de fondo)
"""
import io, json, os, re, sys, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import numpy as np
from PIL import Image

URL = "https://bart.ideam.gov.co/ospa/gifs/Radar/"
CARPETAS = "https://bart.ideam.gov.co/ospa/radarcol/basemap/"
AQUI = os.path.join(os.path.dirname(os.path.abspath(__file__)), "radar")
CAJA = (-76.3, 2.7, -73.8, 5.5)
# picture size, pixels per degree, a known crossing of the grid (lon, lat, x, y), the label over the Tolima (x0, y0, x1, y1), the inside of the
# frame (rows, columns), the columns of the colour bar and the folder and start of the name of its files
RADARES = {
    "tab": {"f": "Tablazo", "n": "El Tablazo", "tam": (1312, 1137), "k": 192.75, "o": (-76, 7, 236.1, 191.1), "letrero": (376, 660, 450, 694), "centro": [-74.21, 5.01], "radio": 2.69,
            "marco": (60, 1089, 67, 1096), "barra": (1196, 1210), "c": "Tablazo/", "a": "TAB"},
    "mun": {"f": "Munchique", "n": "Cerro Munchique", "tam": (1309, 1137), "k": 256.4, "o": (-78, 4, 313.3, 194.2), "letrero": None, "centro": [-76.96, 2.52], "radio": 2.02,
            "marco": (60, 1089, 67, 1096), "barra": (1196, 1210), "c": "Munchique/", "a": "MUN"},
}
# the enlarged picture of El Tablazo; "logo": Aerocivil's emblem, drawn over the echoes: there the whole picture stays
AMPLIA = {"f": "CAR_CUND", "n": "El Tablazo ampliado", "tam": (1333, 1137), "k": 413.84, "o": (-75, 6, 192.03, 99.27), "letrero": None,
          "marco": (61, 1089, 92, 1120), "barra": (1218, 1232), "c": "Tablazo/CAR_CUND/", "a": "CAR_CUND_TAB", "logo": (105, 925, 260, 1068)}
GUARDA_H = 24
NUEVAS = 14    # pictures of each kind read in one run, the newest first; the rest wait for the next run


def recorte(r):
    """Rows and columns of the box over the Tolima that are inside the picture, and its real corners."""
    lo, la, x, y = r["o"]
    c0, c1 = round(x + (CAJA[0] - lo) * r["k"]), round(x + (CAJA[2] - lo) * r["k"])
    f0, f1 = round(y + (la - CAJA[3]) * r["k"]), round(y + (la - CAJA[1]) * r["k"])
    M = r["marco"]
    f0, f1, c0, c1 = max(f0, M[0]), min(f1, M[1]), max(c0, M[2]), min(c1, M[3])
    gx, gy = lambda c: round(lo + (c - .5 - x) / r["k"], 5), lambda f: round(la - (f - .5 - y) / r["k"], 5)
    return slice(f0, f1), slice(c0, c1), [gx(c0), gy(f1), gx(c1), gy(f0)]


def barra(a, r):
    """Colours of 0 to 70 dBZ, from the colour bar of the picture (70 at row 83, 0 at row 1072)."""
    return np.array([np.median(a[round(y) - 1:round(y) + 2, slice(*r["barra"])].reshape(-1, 3), axis=0) for y in np.clip(np.linspace(1072, 83, 71), 88, 1068)])


def cerca(p, b):
    """dBZ of the nearest colour of the bar, and how far it is."""
    c, i = np.unique(p.reshape(-1, 3), axis=0, return_inverse=True)
    d = np.sqrt(((c[:, None] - b[None]) ** 2).sum(-1))
    return d.argmin(1)[i].reshape(p.shape[:2]), d.min(1)[i].reshape(p.shape[:2])


_NUM = None


def hora(a, ahora):
    """Time in the title, UTC: the minute of the last 3 hours whose numbers look most like it. The letters are 23.94 pixels apart, the
    text ends in " HLC"."""
    global _NUM
    if _NUM is None:
        t = np.asarray(Image.open(os.path.join(AQUI, "numeros.png")).convert("L")) < 128
        _NUM = [t[:, 24 * k:24 * k + 24] for k in range(10)]
    o = a[8:46].mean(2) < 128
    fin = np.nonzero(o.any(0))[0].max()
    E = {}
    for k in range(20, 4, -1):       # "2026/12/25 17:10" before " HLC"
        if k not in (16, 13, 10, 7):
            x = round(fin - 23.94 * k + 1)
            E[20 - k] = [min(np.mean(o[2 + v:36 + v, x + d:x + d + 24] != n[2:36]) for d in (-2, -1, 0, 1, 2) for v in (-1, 0, 1)) for n in _NUM]
    m0 = ahora.replace(second=0, microsecond=0) + timedelta(minutes=10)
    c = sorted((sum(e[int(s[i])] for i, e in E.items()), s) for s in (f"{m0 - timedelta(hours=5, minutes=j):%Y/%m/%d %H:%M}" for j in range(190)))
    if c[0][0] > .1 * len(E) or c[1][0] - c[0][0] < .025:
        raise ValueError(f"no se lee la hora ({c[0][1]} o {c[1][1]})")
    return datetime.strptime(c[0][1], "%Y/%m/%d %H:%M").replace(tzinfo=timezone.utc) + timedelta(hours=5)


def cuadros(datos):
    im = Image.open(io.BytesIO(datos))
    for k in range(im.n_frames):
        im.seek(k)
        yield np.asarray(im.convert("RGB")).astype(float)


def vecinos(v, sabe):
    """Mean of the known pixels in a 7 × 7 window, and which share of them has an echo."""
    def suma(m):
        q = np.pad(m, ((4, 3), (4, 3))).cumsum(0).cumsum(1)
        return q[7:, 7:] - q[:-7, 7:] - q[7:, :-7] + q[:-7, :-7]
    n, e, t = suma(sabe.astype(float)), suma((sabe & (v > 0)).astype(float)), suma(np.where(sabe, v, 0).astype(float))
    return np.where(e > 0, t / np.maximum(e, 1), 0), np.where(n > 0, e / np.maximum(n, 1), 0)


def eco(a, r, fondo):
    f, c, _ = recorte(r)
    p = a[f, c]
    v, d = cerca(p, barra(a, r))
    encima = fondo[..., 3] > 128                      # lines and letters that IDEAM draws over the echoes
    igual = np.sqrt(((p - fondo[..., :3]) ** 2).sum(-1)) < np.where(encima, 90, 45)
    # the bar is grey or black above 65 dBZ, like the edge of the letters: those pixels take the value of the echo around them
    si = ~igual & (d < 40) & (p.max(-1) - p.min(-1) > 60)
    raro = (~igual & ~si & ~encima).mean()
    if raro > .06:
        raise ValueError(f"el mapa de fondo cambió ({raro:.0%})")
    z = np.where(si, v + 1, 0)
    m, q = vecinos(z, ~(encima & igual | ~igual & ~si))
    hueco = encima & igual | ~igual & ~si
    return np.where(hueco & (q >= .5), np.rint(m), np.where(hueco, 0, z)).astype(np.uint8)


def fondo(clave):
    return np.asarray(Image.open(os.path.join(AQUI, clave + "-fondo.png")).convert("RGBA")).astype(float)


def hacer_fondo(gifs):
    for k, r in [*RADARES.items(), ("amp", AMPLIA)]:
        P, D = [], []
        for g in gifs:
            if os.path.basename(g).startswith((r["a"], r["f"] + "_Base")):
                for a in cuadros(open(g, "rb").read()):
                    f, c, _ = recorte(r)
                    P.append(a[f, c]); D.append(cerca(a[f, c], barra(a, r))[1])
        if not P:
            continue
        P, D = np.array(P), np.array(D)
        eco_ = (D < 40) & (P.max(-1) - P.min(-1) > 60)
        # the usual colour without the moments with an echo; where it is always "an echo", it is a river or a sign of the map
        siempre = eco_.all(0)
        q = np.where(eco_[..., None] & ~siempre[None, ..., None], np.nan, P)
        b = np.nanmedian(q, axis=0)
        gris, sat = b.mean(-1), b.max(-1) - b.min(-1)
        linea = (gris < 95) | (sat > 90)
        if r["letrero"]:
            x0, y0, x1, y1 = r["letrero"]
            f, c, _ = recorte(r)
            linea[max(0, y0 - f.start):y1 - f.start, max(0, x0 - c.start):x1 - c.start] |= (gris > 253)[max(0, y0 - f.start):y1 - f.start, max(0, x0 - c.start):x1 - c.start]
        Image.fromarray(np.dstack([b, linea * 255]).round().astype(np.uint8), "RGBA").save(os.path.join(AQUI, k + "-fondo.png"), optimize=True)
        print(k, b.shape, f"{siempre.mean():.2%} siempre de color de eco, {linea.mean():.1%} líneas y letreros, {len(P)} cuadros")


def baja(url):
    with urllib.request.urlopen(url, timeout=40) as x:
        return x.read()


def lista(r, ahora):
    """{time in UTC: address} of the pictures of the last 24 hours. The names carry the time of Colombia."""
    L, col = {}, ahora - timedelta(hours=5)
    for d in (col - timedelta(days=1), col):
        try:
            h = baja(f"{CARPETAS}{r['c']}{d:%Y/%m/%d}/").decode("utf8", "replace")
        except urllib.error.HTTPError as e:       # the folder of the day appears with its first picture
            if e.code == 404:
                continue
            raise
        for n, t in re.findall(r'href="(' + r["a"] + r'(\d{10})\d\d_Basemap_[\d.]+\.png)"', h):
            u = datetime.strptime(t, "%y%m%d%H%M").replace(tzinfo=timezone.utc) + timedelta(hours=5)
            u -= timedelta(minutes=u.minute % 5)
            if ahora - timedelta(hours=GUARDA_H) <= u <= ahora + timedelta(minutes=10):
                L[f"{u:%Y%m%dT%H%M}"] = f"{CARPETAS}{r['c']}{d:%Y/%m/%d}/{n}"
    return L


def leer(url, r, F):
    """(echo, colours of the bar) of one picture."""
    a = next(cuadros(baja(url)))
    if (a.shape[1], a.shape[0]) != r["tam"]:
        raise ValueError(f"otro tamaño: {a.shape}")
    return eco(a, r, F), barra(a, r)


def leer_varias(L, faltan, r, F):
    def una(n):
        try:
            return n, *leer(L[n], r, F)
        except Exception as e:  # noqa: BLE001
            return n, None, e
    with ThreadPoolExecutor(4) as ex:
        for n, z, b in ex.map(una, sorted(faltan, reverse=True)[:NUEVAS]):
            if z is None:
                print(f"{r['n']} {n}: {b}", file=sys.stderr)
            else:
                yield n, z, b


class Fina:
    """Grid of the enlarged picture over the whole box, where both pictures of El Tablazo are put together."""
    def __init__(s):
        lo, la, x, y = AMPLIA["o"]
        k = AMPLIA["k"]
        s.c0, s.f0 = round(x + (CAJA[0] - lo) * k), round(y + (la - CAJA[3]) * k)
        s.nx, s.ny = round((CAJA[2] - CAJA[0]) * k), round((CAJA[3] - CAJA[1]) * k)
        lon, lat = lo + (s.c0 + np.arange(s.nx) - x) / k, la - (s.f0 + np.arange(s.ny) - y) / k
        s.caja = [round(v, 5) for v in (lon[0] - .5 / k, lat[-1] - .5 / k, lon[-1] + .5 / k, lat[0] + .5 / k)]
        f, c, (w, _, _, n) = recorte(RADARES["tab"])
        kt = RADARES["tab"]["k"]
        s.tam = f.stop - f.start, c.stop - c.start
        s.fi = np.clip(np.floor((n - lat) * kt).astype(int), 0, s.tam[0] - 1)
        s.co = np.clip(np.floor((lon - w) * kt).astype(int), 0, s.tam[1] - 1)
        f, c, _ = recorte(AMPLIA)
        s.zona = slice(f.start - s.f0, f.stop - s.f0), slice(c.start - s.c0, c.stop - s.c0)
        a, b, e, g = AMPLIA["logo"]
        s.vale = np.ones((f.stop - f.start, c.stop - c.start), bool)
        s.vale[max(0, b - f.start):g - f.start, max(0, a - c.start):e - c.start] = False

    def de_tab(s, z):
        return z[np.ix_(s.fi, s.co)]

    def poner(s, z, amp):
        z = z.copy()
        z[s.zona] = np.where(s.vale, amp, z[s.zona])
        return z


def main():
    if sys.argv[1] == "--fondo":
        return hacer_fondo(sys.argv[2:])
    base, ahora = os.path.join(sys.argv[1], "radar"), datetime.now(timezone.utc)
    ip = os.path.join(base, "index.json")
    os.makedirs(base, exist_ok=True)
    I = json.load(open(ip)) if os.path.exists(ip) else {}
    viejo, G = f"{ahora - timedelta(hours=GUARDA_H, minutes=20):%Y%m%dT%H%M}", Fina()
    for k, r in RADARES.items():
        d, fina = os.path.join(base, k), k == "tab"
        os.makedirs(d, exist_ok=True)
        arch = lambda n: os.path.join(d, n + ".png")    # noqa: E731
        guarda = lambda n, z: Image.fromarray(z.astype(np.uint8), "L").save(arch(n), optimize=True)    # noqa: E731
        ya = {n for n in I.get(k, {}).get("t", []) if n >= viejo and os.path.exists(arch(n))}
        amp, nuevos = set(I.get(k, {}).get("z", [])) & ya, 0
        *_, caja = recorte(r)
        F = fondo(k)
        ny, nx = F.shape[:2]
        if fina:
            caja, nx, ny = G.caja, G.nx, G.ny
            for n in ya:                                 # pictures kept from before, on the grid of 570 m
                z = np.asarray(Image.open(arch(n)))
                if z.shape == G.tam:
                    guarda(n, G.de_tab(z))
        try:
            L = lista(r, ahora)
            for n, z, b in leer_varias(L, set(L) - ya, r, F):
                guarda(n, G.de_tab(z) if fina else z)
                ya.add(n)
                nuevos += 1
                I["colores"] = ["#%02x%02x%02x" % tuple(int(v) for v in c) for c in b.round()]
        except Exception as e:  # noqa: BLE001
            print(f"{r['n']}: {e}; se usa el GIF", file=sys.stderr)
            nuevos += del_gif(r, F, ahora, ya, lambda n, z: guarda(n, G.de_tab(z) if fina else z), I)
        if fina:
            try:
                L = lista(AMPLIA, ahora)
                for n, z, _ in leer_varias(L, set(L) & ya - amp, AMPLIA, fondo("amp")):
                    guarda(n, G.poner(np.asarray(Image.open(arch(n))), z))
                    amp.add(n)
            except Exception as e:  # noqa: BLE001
                print(f"{AMPLIA['n']}: {e}", file=sys.stderr)
        for x in os.listdir(d):
            if x[:-4] not in ya:
                os.remove(os.path.join(d, x))
        ya = sorted(ya)
        I[k] = {"n": r["n"], "caja": caja, "centro": r["centro"], "radio": r["radio"], "nx": nx, "ny": ny, "t": ya}
        if fina:
            I[k] |= {"z": sorted(amp), "cajaz": recorte(AMPLIA)[2]}
        print(f"{r['n']}: {len(ya)} imágenes, {nuevos} nuevas" + (f", {len(amp)} ampliadas" if fina else "") + (f", la última de las {ya[-1]}" if ya else ""))
    json.dump(I, open(ip, "w"), ensure_ascii=False, separators=(",", ":"))


def del_gif(r, F, ahora, ya, guarda, I):
    """The pictures of the GIF that are still missing."""
    q = 0
    try:
        for a in cuadros(baja(URL + r["f"] + "_Basemap.gif")):
            if (a.shape[1], a.shape[0]) != r["tam"]:
                raise ValueError(f"otro tamaño: {a.shape}")
            try:
                n = f"{hora(a, ahora):%Y%m%dT%H%M}"
                if n not in ya:
                    guarda(n, eco(a, r, F))
                    ya.add(n)
                    q += 1
                    I["colores"] = ["#%02x%02x%02x" % tuple(int(v) for v in c) for c in barra(a, r).round()]
            except ValueError as e:
                print(f"{r['n']}: {e}", file=sys.stderr)
    except Exception as e:  # noqa: BLE001
        print(f"{r['n']}: {e}", file=sys.stderr)
    return q


if __name__ == "__main__":
    main()
