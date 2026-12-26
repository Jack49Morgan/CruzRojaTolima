#!/usr/bin/env python3
"""Lluvia por satélite, hora por hora, en la parte alta, media y baja de cada cuenca POMCA y en cada municipio (Visor de lluvia 3D).

Fuente: NOAA Enterprise Rainfall Rate de GOES-19 (ABI-L2-FLDK-RRQPE-AWIPS), cada 10 minutos, celdas de 2 km, mm/h, cubo abierto
noaa-enterprise-rainrate-pds: el mismo producto "rr2" del visor (tools/goes_productos.py), aquí con sus celdas y valores originales.
Lluvia de una parte en 10 minutos = promedio de las celdas que la cubren, según el área de cada una dentro de la parte, × 10 min.
Las imágenes que faltan se cuentan (n) y no se rellenan.

Salida, un archivo por mes (UTC): AAAA-MM.json
  {"ini": primer instante, "h": horas, "n": imágenes por hora (0 a 6), "mm": base64 uint16 de h × 72, en 0,002 mm,   72 = 24 cuencas × (alta, media, baja)
   "mu": lo mismo de h × 47, los municipios en el orden de data/analisis/limites.json; está desde diciembre de 2026}
Los meses cerrados están en data/lluvia-cuencas (main). El mes en curso lo mantiene goes-productos.yml en la rama goes-datos, carpeta cuencas/.
Uso: python3 tools/lluvia_cuencas.py <carpeta> [--mes AAAA-MM]
     sin --mes: el mes actual y los dos anteriores si no están completos      Necesita numpy, h5py, pillow, urllib3.
"""
import base64, calendar, concurrent.futures as cf, io, json, math, os, re, sys, time, xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
import numpy as np
import urllib3

CUBO, CARP = "https://noaa-enterprise-rainrate-pds.s3.amazonaws.com", "G19/ABI-L2-FLDK-RRQPE-AWIPS"
DATOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "lluvia-cuencas")
ESC, PARTES, MUN = .002, 72, 47
MAX_S = float(os.environ.get("CUENCAS_MAX_S", "150"))   # a pass inside the GOES loop never takes longer: the rest waits for the next one
REINTENTO = timedelta(hours=6)                          # an image missing after this long is not asked for again
_P = _M = None


def red():
    global _P
    if _P is None:
        px, kw = os.environ.get("HTTPS_PROXY"), {"timeout": 30, "retries": urllib3.Retry(4, backoff_factor=.5, status_forcelist=[500, 502, 503, 504]), "maxsize": 8}
        ca = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
        if ca:
            kw["ca_certs"] = ca
        _P = urllib3.ProxyManager(px, **kw) if px else urllib3.PoolManager(**kw)
    return _P


class Trozos(io.RawIOBase):
    """Remote file read in 64 KB blocks: about 0.4 MB of each 1.9 MB full disk."""
    def __init__(self, url, b=65536):
        self.url, self.b, self.c, self.p = url, b, {}, 0
        self.bloque(0)

    def bloque(self, i):
        if i not in self.c:
            r = red().request("GET", self.url, headers={"Range": f"bytes={i * self.b}-{(i + 1) * self.b - 1}"})
            if r.status != 206:
                raise OSError(f"HTTP {r.status}")
            self.n, self.c[i] = int(r.headers["Content-Range"].split("/")[1]), r.data
        return self.c[i]

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.p

    def seek(self, o, w=0):
        self.p = o if w == 0 else self.p + o if w == 1 else self.n + o
        return self.p

    def readinto(self, m):
        k = 0
        while k < len(m) and self.p < self.n:
            i, o = divmod(self.p, self.b)
            d = self.bloque(i)[o:o + len(m) - k]
            m[k:k + len(d)] = d
            k += len(d)
            self.p += len(d)
        return k


def pesos(f):
    """(rows, columns, matrix 119 × cells): share of each GOES cell in each part and in each municipio."""
    from PIL import Image
    J = json.load(open(os.path.join(DATOS, "partes.json")))
    z, zm = (np.asarray(Image.open(os.path.join(DATOS, f"{k}.png"))) for k in ("partes", "mun"))
    W, S, E, N = J["caja"]
    iy, ix = np.nonzero(z | zm)
    lat, lon = np.radians(N - J["paso"] * (iy + .5)), np.radians(W + J["paso"] * (ix + .5))
    p = {k: float(np.ravel(f["goes_imager_projection"].attrs[k])[0]) for k in ("semi_major_axis", "semi_minor_axis", "perspective_point_height", "longitude_of_projection_origin")}
    a, b, H = p["semi_major_axis"], p["semi_minor_axis"], p["perspective_point_height"] + p["semi_major_axis"]
    phi = np.arctan(b * b / a / a * np.tan(lat))
    rc = b / np.sqrt(1 - (a * a - b * b) / a / a * np.cos(phi) ** 2)
    dl = lon - math.radians(p["longitude_of_projection_origin"])
    sx, sy, sz = H - rc * np.cos(phi) * np.cos(dl), -rc * np.cos(phi) * np.sin(dl), rc * np.sin(phi)
    ang = {"x": np.arcsin(-sy / np.sqrt(sx * sx + sy * sy + sz * sz)), "y": np.arctan(sz / sx)}
    q = {}
    for e in "xy":
        o, s = float(np.ravel(f[e].attrs["add_offset"])[0]), float(np.ravel(f[e].attrs["scale_factor"])[0])
        q[e] = np.rint(((ang[e] - o) / s - int(f[e][0])) / (int(f[e][1]) - int(f[e][0]))).astype(int)
    r0, c0 = q["y"].min(), q["x"].min()
    nr, nc = q["y"].max() - r0 + 1, q["x"].max() - c0 + 1
    M = np.zeros((PARTES + MUN, nr * nc))
    for a, s in ((z, 0), (zm, PARTES)):
        k = a[iy, ix].astype(int)
        np.add.at(M, (s + k[k > 0] - 1, ((q["y"] - r0) * nc + q["x"] - c0)[k > 0]), np.cos(lat[k > 0]))
    return slice(r0, r0 + nr), slice(c0, c0 + nc), M / M.sum(1, keepdims=True)


def leer(clave):
    """mm of the 10 minutes of one image in every part and municipio, or None if the image has a gap over one of them."""
    global _M
    import h5py
    for k in range(3):
        try:
            with h5py.File(Trozos(f"{CUBO}/{clave}"), "r") as f:
                if _M is None:
                    _M = pesos(f)
                r, c, M = _M
                v, q = f["RRQPE"][r, c].ravel(), f["DQF"][r, c].ravel()
                e = float(np.ravel(f["RRQPE"].attrs["scale_factor"])[0])
            bien = (v >= 0) & (q == 0)
            w = M[:, bien].sum(1)
            if (w < .8).any():
                return None
            return M[:, bien] @ (v[bien] * e) / w / 6
        except Exception as e:  # noqa: BLE001
            if k == 2:
                print(f"{clave[-60:]}: {e}", file=sys.stderr)
                return False
            time.sleep(1 + k)


def claves(h):
    """{index of the 10 minutes: key} of one UTC hour."""
    r = red().request("GET", f"{CUBO}/?list-type=2&prefix={CARP}/{h:%Y/%m/%d/%H}/")
    if r.status != 200:
        raise OSError(f"HTTP {r.status}")
    ks = [e.text for e in ET.fromstring(r.data).iter("{http://s3.amazonaws.com/doc/2006-03-01/}Key")]
    return {int(re.search(r"_s\d{10}(\d)", k).group(1)): k for k in sorted(ks) if k.endswith(".nc")}


def hora(h, ya):
    """New images of one UTC hour (those not in the 6-bit mask ya): (their mask, sum of their mm)."""
    si, s = 0, np.zeros(PARTES + MUN)
    for i, k in claves(h).items():
        if ya >> i & 1:
            continue
        v = leer(k)
        if v is not None and v is not False:
            si |= 1 << i
            s += v
    return si, s


def mes(ini, carpeta, ahora, ex, fin_s):
    p = os.path.join(carpeta, f"{ini:%Y-%m}.json")
    n = calendar.monthrange(ini.year, ini.month)[1] * 24
    H = min(n, int((ahora - ini).total_seconds() // 3600) + 1)
    mm, m = np.zeros((n, PARTES + MUN)), [None] * n
    o = p if os.path.exists(p) else os.path.join(DATOS, os.path.basename(p))   # start from the copy in main, if there is one
    ds = [json.load(open(x)) for x in dict.fromkeys((o, os.path.join(DATOS, os.path.basename(p)))) if os.path.exists(x)]
    d = next((x for x in ds if "mu" in x), None)   # a copy from before the municipios is not enough: main's, or read again
    if d:
        a = np.hstack([np.frombuffer(base64.b64decode(d[k]), "<u2").reshape(-1, w) for k, w in (("mm", PARTES), ("mu", MUN))])
        mm[:len(a)] = a * ESC
        m[:len(a)] = d["m"]
    # hours never read, and the recent ones with images still to come; the newest first
    falta = [k for k in range(H) if m[k] is None or bin(m[k]).count("1") < 6 and ahora - (ini + timedelta(hours=k + 1)) < REINTENTO][::-1]
    fut, mal = {}, 0
    for k in falta:
        fut[ex.submit(hora, ini + timedelta(hours=k), m[k] or 0)] = k
    try:
        for f in cf.as_completed(fut, timeout=max(1, fin_s - time.time())):
            k = fut[f]
            try:
                si, s = f.result()
                m[k] = (m[k] or 0) | si
                mm[k] += s
            except Exception as e:  # noqa: BLE001
                mal += 1
                print(f"{ini + timedelta(hours=k):%d/%m %H}: {e}", file=sys.stderr)
    except cf.TimeoutError:
        for f in fut:
            f.cancel()
    u = np.rint(mm[:H] / ESC)
    assert u.max(initial=0) < 65535
    os.makedirs(carpeta, exist_ok=True)
    json.dump({"ini": f"{ini:%Y-%m-%dT%H:%MZ}", "h": H, "n": [bin(x).count("1") if x is not None else 0 for x in m[:H]], "m": m[:H],
               **{k: base64.b64encode(u[:, a:b].astype("<u2").tobytes()).decode() for k, a, b in (("mm", 0, PARTES), ("mu", PARTES, PARTES + MUN))}}, open(p, "w"), separators=(",", ":"))
    print(f"{ini:%Y-%m}: {H} h, {sum(bin(x).count('1') for x in m[:H] if x)} de {H * 6} imágenes, {sum(x is None for x in m[:H])} h sin leer, {mal} con error")


def cerrado(ini, carpeta):
    for c in (carpeta, DATOS):
        p = os.path.join(c, f"{ini:%Y-%m}.json")
        if os.path.exists(p):
            m = json.load(open(p))["m"]
            if len(m) == calendar.monthrange(ini.year, ini.month)[1] * 24 and None not in m:
                return True
    return False


def main():
    carpeta, ahora = sys.argv[1], datetime.now(timezone.utc)
    m0 = ahora.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if "--mes" in sys.argv:
        ms = [datetime.strptime(sys.argv[sys.argv.index("--mes") + 1], "%Y-%m").replace(tzinfo=timezone.utc)]
    else:
        ms = [m0]
        for _ in range(2):
            m1 = (ms[-1] - timedelta(days=1)).replace(day=1)
            if cerrado(m1, carpeta):
                break
            ms.append(m1)
    fin = time.time() + MAX_S
    with cf.ProcessPoolExecutor(int(os.environ.get("CUENCAS_PROC", "6"))) as ex:   # processes: HDF5 is not thread safe
        for m in ms:
            if time.time() < fin:
                mes(m, carpeta, ahora, ex, fin)


if __name__ == "__main__":
    main()
