#!/usr/bin/env python3
"""Humedad del suelo y temperatura del aire de FLDAS, por mes y municipio, a data/el-nino/fldas.json (página 🌡️ El Niño).

FLDAS Global (NASA y FEWS NET): el modelo Noah 3.6 a 0,1° (11 km), alimentado con la lluvia de CHIRPS v2 y el clima de MERRA-2, desde
enero de 1982. NASA lo distribuye con cuenta; esta es la copia abierta del Climate Hazards Center (UCSB), que lo publica hacia el
día 20 del mes siguiente. NASA anunció que deja de producir esta versión el 1 de enero de 2027.
  hs  humedad del suelo de 0 a 100 cm, en % del volumen (capas 0-10, 10-40 y 40-100 cm, según su grosor)
  t   temperatura media del aire, °C

Se leen las anomalías de cada mes y el promedio de 1982 a 2011 (sumados dan el valor del mes). Cada archivo pesa 577 MB sin comprimir, así
que solo se piden los pedazos que cubren el Tolima, varios en una petición. El servidor responde 429 si se le pide seguido:
por eso el paso lento. La primera lectura tarda unas 3 horas; se guarda cada 5 meses y otra corrida sigue donde quedó. Después
solo se leen los meses que falten. Un mes que no está publicado queda vacío (null).

Uso: python3 tools/fldas.py [minutos máximos]      Necesita numpy, h5py, requests y rasterio (por chirps_historico)."""
import datetime as dt, io, json, re, struct, sys, time
from pathlib import Path
import h5py, numpy as np, requests
sys.path.insert(0, str(Path(__file__).resolve().parent))
from chirps_historico import municipios, weights

RAIZ = Path(__file__).resolve().parent.parent
SAL = RAIZ / "data/el-nino/fldas.json"
BASE = "https://data.chc.ucsb.edu/products/FEWSNET_NASA/GLOBAL/version1/"
ANOM, MES, NORM = "MONTHLY_ANOM/FLDAS_NOAH01_C_GL_MA.ANOM{}.001.nc", "MONTHLY/FLDAS_NOAH01_C_GL_M.A{}.001.nc", "MONTHLY_CLIM_1982_2011/FLDAS_NOAH01_C_GL_MC.CLIM{}.001.nc"
VARS = ["SoilMoi00_10cm_tavg", "SoilMoi10_40cm_tavg", "SoilMoi40_100cm_tavg", "Tair_f_tavg"]
INI = 1982
F0, F1, C0, C1, FILA = 627, 655, 1035, 1070, 3600 * 4        # filas y columnas de la caja del Tolima; bytes de una fila del mundo
LAT, LON = -59.95 + .1 * np.arange(F0, F1), -179.95 + .1 * np.arange(C0, C1)
PASO, MARGEN = 20, 600                                       # segundos entre peticiones; bytes de más a cada lado (ver «leer»)
ses, ultima, mar = requests.Session(), [0.], None


def pedir(url, rango=None):
    espera = PASO
    for i in range(40):
        time.sleep(max(0, ultima[0] + espera - time.time())); ultima[0] = time.time()
        try:
            r = ses.get(BASE + url, headers={"Range": "bytes=" + rango} if rango else {}, timeout=120)
            if r.status_code == 404: return None
            if r.status_code == (206 if rango else 200): return r
            print("respuesta", r.status_code, url[-28:], flush=True)
        except requests.RequestException as e: print("otra vez", url[-28:], repr(e)[:90], flush=True)
        espera = min(120, 20 + 10 * i)
    raise SystemExit(f"el servidor no respondió: {url}")


class Remoto(io.RawIOBase):
    """Archivo remoto por bloques, para que h5py lea solo el índice."""
    B = 2 ** 18
    def __init__(s, url):
        s.url, s.p, s.filas = url, 0, []; r = pedir(url, f"0-{s.B - 1}"); s.n = int(r.headers["Content-Range"].split("/")[1]); s.c = {0: r.content}
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.p
    def seek(s, o, w=0): s.p = o + (0, s.p, s.n)[w]; return s.p
    def readinto(s, b):
        n, o = max(0, min(len(b), s.n - s.p)), b""
        if n == FILA: s.filas.append(s.p)
        while len(o) < n:
            q = s.p + len(o); k = q // s.B
            if k not in s.c: s.c[k] = pedir(s.url, f"{k * s.B}-{min((k + 1) * s.B, s.n) - 1}").content
            o += s.c[k][q - k * s.B:][:n - len(o)]
        b[:n] = o; s.p += n; return n


def clasico(b):
    """Dónde empieza cada variable de un netCDF clásico, según su encabezado."""
    p = 4
    def ent():
        nonlocal p; p += 4; return struct.unpack(">i", b[p - 4:p])[0]
    def nom():
        nonlocal p; n = ent(); s = b[p:p + n].decode(); p += (n + 3) // 4 * 4; return s
    def atr():
        nonlocal p; ent()
        for _ in range(ent()): nom(); t = ent(); k = ent(); p += (k * {1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8}[t] + 3) // 4 * 4
    ent(); ent()
    for _ in range(ent()): nom(); ent()
    atr(); ent(); d = {}
    for _ in range(ent()):
        v = nom()
        for _ in range(ent()): ent()
        atr(); ent(); ent()
        if b[3] == 2: d[v] = struct.unpack(">q", b[p:p + 8])[0]; p += 8
        else: d[v] = ent() & 0xffffffff
    return d


def plantilla(url):
    """(tamaño del archivo, {variable: posición de cada fila}, tipo de dato). Vale para todos los archivos hechos igual."""
    f = Remoto(url)
    if f.c[0][:3] == b"CDF": d = clasico(f.c[0]); return f.n, {v: [d[v] + r * FILA for r in range(F0, F1)] for v in VARS}, ">f4"
    pos = {}
    with h5py.File(f) as h:
        for v in VARS:
            d = h[v]
            if d.compression or d.shape[-2:] != (1500, 3600): raise SystemExit(f"{url}: {v} cambió de forma")
            if d.chunks and d.chunks[-2] == 1:           # una fila por pedazo: se leen y se anota de dónde salió cada una; pedir su posición recorre todo el índice
                f.filas = []
                for r in range(F0, F1): d[(0,) * (d.ndim - 2) + (r,)]
                pos[v] = f.filas
                if len(pos[v]) != F1 - F0: raise SystemExit(f"{url}: {v}, no se ubicaron las filas")
            else: i = d.id.get_chunk_info(0).byte_offset if d.chunks else d.id.get_offset(); pos[v] = [i + r * FILA for r in range(F0, F1)]
        print("plantilla", url[-28:], f.n, len(f.c), "peticiones", flush=True); return f.n, pos, h[VARS[0]].dtype.str


def leer(url, P):
    """(tamaño, datos) con la plantilla P. Entre un mes y otro el encabezado crece unos bytes y corre todo lo demás: el margen
    permite acomodarlo sin otra petición. Los datos solo se aceptan si el mar queda en su lugar en las 3.600 columnas; si no, None."""
    global mar
    n, pos, tipo = P; r = pedir(url, ",".join(f"{pos[v][0] - MARGEN}-{pos[v][-1] + FILA - 1 + MARGEN}" for v in VARS))
    if r is None: return None, None
    t = {int(m[1]): (m.end(), int(m[2]) - int(m[1]) + 1, int(m[3])) for m in re.finditer(rb"content-range: bytes (\d+)-(\d+)/(\d+)\r\n\r\n", r.content, re.I)}
    corre = next(iter(t.values()))[2] - n
    if abs(corre) >= MARGEN: return n + corre, None
    X = np.stack([[np.frombuffer(r.content, tipo, 3600, t[pos[v][0] - MARGEN][0] + o - pos[v][0] + MARGEN + corre) for o in pos[v]] for v in VARS]).astype("f8")
    m = X < -9000
    if mar is None: mar = m
    return n + corre, X[:, :, C0:C1] if (m == mar).mean() > .9995 else None


def mes(url, plantillas):
    """La caja del Tolima de un archivo; prueba las plantillas conocidas y si ninguna sirve lee el índice del archivo."""
    for i, P in enumerate(plantillas):
        n, X = leer(url, P)
        if n is None: return None
        if X is not None: plantillas.insert(0, plantillas.pop(i)); return X
    P = plantilla(url); plantillas.insert(0, P); X = leer(url, P)[1]
    if X is None: print("no se pudo leer", url, flush=True); plantillas.pop(0)
    return X


def normales():
    """La caja del promedio de 1982 a 2011, mes por mes. Estos 12 archivos vienen en baldosas de 360 x 865 celdas; el Tolima cae en una."""
    def indice(url):
        f = Remoto(url)
        with h5py.File(f) as h:
            fi, co = h[VARS[0]].chunks[-2:]; i0, j0 = F0 // fi, C0 // co
            if (F1 - 1) // fi != i0 or (C1 - 1) // co != j0 or any(h[v].compression for v in VARS): raise SystemExit("el promedio de 1982 a 2011 cambió de forma")
            return f.n, co, C0 - j0 * co, [h[v].id.get_chunk_info_by_coord((0, i0 * fi, j0 * co)).byte_offset + 4 * co * (F0 - i0 * fi) for v in VARS]
    I = None
    for m in range(1, 13):
        url, X = NORM.format(f"{m:02d}"), None
        for otra in (0, 1):                              # con las posiciones del mes anterior y, si no sirven, con las suyas
            if I is None or otra: I = indice(url)
            n, co, c, d = I; largo = 4 * co * (F1 - F0); r = pedir(url, ",".join(f"{i - MARGEN}-{i + largo - 1 + MARGEN}" for i in d))
            t = {int(q[1]): (q.end(), int(q[3])) for q in re.finditer(rb"content-range: bytes (\d+)-(\d+)/(\d+)\r\n\r\n", r.content, re.I)}
            corre = next(iter(t.values()))[1] - n; print("  ", url[-14:], "corre", corre, flush=True)
            if abs(corre) >= MARGEN: continue
            X = np.stack([np.frombuffer(r.content, "<f4", co * (F1 - F0), t[i - MARGEN][0] + MARGEN + corre).reshape(F1 - F0, co)[:, c:c + C1 - C0] for i in d])
            if ((X < -9000) == mar[:, :, C0:C1]).all() and np.abs(X[:3][X[:3] > -9000]).max() < 1: break
            X = None
        if X is None: raise SystemExit(f"el promedio de 1982 a 2011 no se pudo leer (mes {m})")
        yield m, X.astype("f8")


def main():
    fin = time.time() + 60 * float(sys.argv[1]) if len(sys.argv) > 1 else float("inf")
    J = json.loads(SAL.read_text(encoding="utf8")) if SAL.exists() else {"normal": {}, "mun": {}}
    W = {q: weights(LON, LAT, p) for q, p in municipios(RAIZ / "index.html").items()}; W["Tolima"] = np.minimum(sum(W.values()), 1)
    # solo los archivos completos: la anomalía de julio de 2023, por ejemplo, está publicada vacía (628 bytes) y se usa el valor del mes
    hay = {u: set(re.findall(r'(\d{6})\.001\.nc</a></td><td class="size">[\d.]+ MiB', pedir(u.split("/")[0] + "/").text)) for u in (ANOM, MES)}
    todos = sorted(hay[ANOM] | hay[MES]); n = (int(todos[-1][:4]) - INI) * 12 + int(todos[-1][4:])
    clave = lambda i: f"{INI + i // 12}{i % 12 + 1:02d}"
    if n < 539: raise SystemExit(f"la lista de archivos cambió: {n} meses")
    for q in W: J["mun"].setdefault(q, {"hs": [], "t": []}); J["mun"][q] = {v: (x + [None] * n)[:n] for v, x in J["mun"][q].items()}

    def media(X, suma):
        """{municipio: (hs en % del volumen, t)}; suma lleva la temperatura de K a °C cuando no es una anomalía."""
        ok = X[0] > -9000; G = 100 * (.1 * X[0] + .3 * X[1] + .6 * X[2]), X[3] + suma
        return {q: [float((np.where(ok, g, 0) * w).sum() / (ok * w).sum()) for g in G] for q, w in W.items()}

    def guardar():
        J.update({"actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "inicio": f"{INI}-01", "fin": f"{todos[-1][:4]}-{todos[-1][4:]}",
                  "fuente": "FLDAS Global, Noah 3.6 con lluvia CHIRPS v2 y clima MERRA-2 (NASA y FEWS NET), 0,1°, copia abierta del Climate Hazards Center, UCSB",
                  "unidades": {"hs": "% del volumen del suelo, 0 a 100 cm", "t": "°C, media del mes"}})
        SAL.write_text(json.dumps(J, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")

    P, hechos = [], 0
    def poner(i, X, abso):
        for q, (h, t) in media(X, -273.15 if abso else 0).items():
            b = [0, 0] if abso else J["normal"][q][i % 12]; J["mun"][q]["hs"][i] = round(b[0] + h, 2); J["mun"][q]["t"][i] = round(b[1] + t, 2)
    falta = [i for i in range(n) if J["mun"]["Tolima"]["hs"][i] is None]
    if falta: print(len(falta), "meses por leer", flush=True); mes(ANOM.format(max(hay[ANOM])), P)       # deja la máscara del mar
    if falta and len(J["normal"].get("Tolima", [])) != 12:
        J["normal"] = {q: [] for q in W}
        for m, X in normales():
            for q, v in media(X, -273.15).items(): J["normal"][q].append([round(x, 3) for x in v])
            print("normal", m, J["normal"]["Tolima"][-1], flush=True)
    # primero los archivos de una sola pieza (hasta junio de 2020 y desde marzo de 2025); los demás guardan cada fila aparte
    for i in sorted(falta, key=lambda i: ("202007" <= clave(i) <= "202502", -i)):
        if time.time() > fin: print("se acabó el tiempo; otra corrida sigue desde aquí", flush=True); break
        k = clave(i); u = ANOM if k in hay[ANOM] else MES
        if k not in hay[u]: print("no está", k, flush=True); continue
        X = mes(u.format(k), P)
        if X is None: continue
        poner(i, X, u is MES); hechos += 1; print(time.strftime("%T"), k, J["mun"]["Tolima"]["hs"][i], J["mun"]["Tolima"]["t"][i], flush=True)
        if hechos % 5 == 0: guardar()
    if hechos: guardar()
    print(SAL, hechos, "meses nuevos;", sum(x is None for x in J["mun"]["Tolima"]["hs"]), "sin dato")


if __name__ == "__main__": main()
