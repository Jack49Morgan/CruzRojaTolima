#!/usr/bin/env python3
"""Fotos de GOES-19 en color, de día, para ver el humo real en la simulación de incendios del Tolima de 2026.

Fuente: NOAA, bucket abierto noaa-goes19, producto ABI-L2-CMIPF (disco completo cada 10 min): bandas 1 (azul, 1 km), 2 (rojo, 0,5 km)
y 3 (infrarrojo cercano, 1 km). Solo se lee el recorte del Tolima.
Color: rojo = banda 2, azul = banda 1, verde = 0,45 rojo + 0,1 infrarrojo + 0,45 azul (GOES no tiene banda verde; fórmula usual de NOAA/CIMSS).
Se divide por la altura del sol, se resta un velo de aire fijo y se aplica una curva de contraste igual para todas las fotos.
Para que se vea sobre el terreno 3D, el suelo despejado queda transparente: se compara el azul de cada punto con el valor más oscuro usual a
esa misma hora en los 33 días, y mientras más claro que ese valor, más opaco. Lo muy tenue se pinta en gris. No se separa el humo de las nubes
ni se agrega nada que el satélite no haya visto. De noche no hay fotos (el humo solo se ve con luz del sol).
  bajar  las fotos recortadas, a una carpeta temporal (unas 1.300, 15 minutos)
  armar  data/simulacion/san-luis-2026/humo/<AAAA-MM-DD>.webp (un cuadro por foto) y humo.json {caja, w, h, cols, dias:{fecha:[minuto del día]}}
Uso: python3 tools/simulacion_goes.py bajar /tmp/goes && python3 tools/simulacion_goes.py armar /tmp/goes     Necesita numpy, pillow, h5py, s3fs.
"""
import datetime as dt, json, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

EV = Path(__file__).resolve().parent.parent / "data/simulacion/san-luis-2026"; SAL = EV / "humo"
INI, FIN = dt.date(2026, 8, 10), dt.date(2026, 9, 11)
CAJA = (-76.15, 2.80, -74.40, 5.40); RES = .006; W, H = round((CAJA[2] - CAJA[0]) / RES), round((CAJA[3] - CAJA[1]) / RES); COLS = 9
FUERTES = {"2026-08-10", "2026-08-11", "2026-08-12", "2026-08-13", "2026-08-14", "2026-08-20"}   # los días con más energía: cada 10 min; los demás, cada 20
CURVA = ([0, .05, .12, .25, .5, .9], [0, .2, .42, .65, .85, 1])
_fs = None


def malla(): return np.meshgrid(CAJA[0] + (np.arange(W) + .5) * RES, CAJA[3] - (np.arange(H) + .5) * RES)


def angulos(lon, lat, lon0=-75.0):
    """Coordenadas de barrido de GOES-R (manual PUG, vol. 3) para cada punto."""
    a, b = 6378137., 6356752.31414; h = 35786023. + a; e2 = 1 - (b / a) ** 2; l = np.radians(lon - lon0); c = np.arctan((b / a) ** 2 * np.tan(np.radians(lat))); r = b / np.sqrt(1 - e2 * np.cos(c) ** 2)
    x = h - r * np.cos(c) * np.cos(l); y = -r * np.cos(c) * np.sin(l); z = r * np.sin(c); return np.arcsin(-y / np.sqrt(x * x + y * y + z * z)), np.arctan(z / x)


def cos_sol(t, lon, lat):
    n = t.timetuple().tm_yday; d = np.radians(-23.44 * np.cos(2 * np.pi * (n + 10) / 365)); a = np.radians((t.hour + t.minute / 60) * 15 - 180 + lon); f = np.radians(lat)
    return np.sin(f) * np.sin(d) + np.cos(f) * np.cos(d) * np.cos(a)


def banda(ruta):
    import h5py
    lo, la = malla(); X, Y = angulos(lo, la)
    with _fs.open(ruta) as fh, h5py.File(fh) as h:
        eje = lambda n: (float(h[n].attrs["scale_factor"][0]), float(h[n].attrs["add_offset"][0])); (sx, ox), (sy, oy) = eje("x"), eje("y"); u, v = (X - ox) / sx, (Y - oy) / sy
        i0, i1, j0, j1 = int(u.min()) - 2, int(u.max()) + 3, int(v.min()) - 2, int(v.max()) + 3; q = h["CMI"]; z = q[j0:j1, i0:i1].astype(np.uint16)
        f = z * float(q.attrs["scale_factor"][0]) + float(q.attrs["add_offset"][0]); f[z == np.uint16(q.attrs["_FillValue"][0])] = np.nan
    u, v = u - i0, v - j0; i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = u - i, v - j
    return (f[j, i] * (1 - a) + f[j, i + 1] * a) * (1 - b) + (f[j + 1, i] * (1 - a) + f[j + 1, i + 1] * a) * b


def foto(t):
    """t en UTC. None si NOAA no tiene esa foto completa."""
    global _fs
    import s3fs
    if _fs is None: _fs = s3fs.S3FileSystem(anon=True, default_block_size=2 ** 20, default_cache_type="readahead")
    for intento in range(4):
        try:
            L = [x for x in _fs.ls(f"noaa-goes19/ABI-L2-CMIPF/{t:%Y}/{t:%j}/{t:%H}") if f"_s{t:%Y%j%H%M}" in x]; P = [next((x for x in L if f"M6C0{b}_" in x), None) for b in (1, 2, 3)]
            if None in P: return None
            B, R, N = map(banda, P); break
        except Exception as e:
            if intento == 3: print(t, repr(e)[:200], flush=True); return None
            time.sleep(3 * (intento + 1))
    if np.isnan(B + R + N).mean() > .02: print(t, "incompleta", flush=True); return None
    m = np.maximum(cos_sol(t, *malla()), .12); aire = 1 + .5 / m; B, R, N = B / m - .045 * aire, R / m - .012 * aire, N / m
    return np.nan_to_num(np.dstack([R, .45 * R + .1 * N + .45 * B, B])).clip(0, 1.3)


def guarda(t, ruta):
    f = foto(t); np.save(ruta, np.rint(f * 40000).astype(np.uint16)) if f is not None else None; return f is not None


def bajar(tmp):
    with ProcessPoolExecutor(10) as ex:
        T = []
        for d in range((FIN - INI).days + 1):
            dia = (INI + dt.timedelta(d)).isoformat(); t0 = dt.datetime.fromisoformat(dia)
            for k in range(360, 1090, 10 if dia in FUERTES else 20):
                u = t0 + dt.timedelta(minutes=k + 300); r = tmp / f"{dia}_{k:04d}.npy"
                if cos_sol(u, -75.2, 4.1) > .13 and not r.exists(): T.append((u, r))
        n = sum(ex.map(guarda, *zip(*T))) if T else 0; print(n, "de", len(T), "fotos", flush=True)


def lee(ruta): return np.load(ruta).astype(np.float32) / 40000


def armar(tmp):
    from PIL import ImageDraw
    SAL.mkdir(exist_ok=True); curva = lambda x: np.interp(x, *CURVA); horas = {}
    for r in sorted(tmp.glob("*.npy")): dia, k = r.stem.split("_"); horas.setdefault(int(k), {})[dia] = r
    # suelo despejado a cada hora: percentil 12 de esa misma hora en los 33 días (el humo y las nubes aclaran, no oscurecen)
    ref = {k: np.percentile(np.stack([lee(r) for r in d.values()]), 12, axis=0).astype(np.float32) for k, d in horas.items() if len(d) > 20}; K = sorted(ref); print("horas de referencia", K[0], K[-1], len(K), flush=True)
    def suelo(k): a, b = max([x for x in K if x <= k] or K[:1]), min([x for x in K if x >= k] or K[-1:]); w = 0 if a == b else (k - a) / (b - a); return ref[a] * (1 - w) + ref[b] * w
    mun = json.loads((EV / "municipios.json").read_text()); M = Image.new("L", (W, H)); d = ImageDraw.Draw(M)   # solo el Tolima, con 3 km de margen
    for P in mun.values():
        for pol in P: q = [((x - CAJA[0]) / RES, (CAJA[3] - y) / RES) for x, y in pol[0]]; d.polygon(q, fill=255); d.line(q + q[:1], fill=255, width=11)
    M = np.asarray(M) > 0; J = {"caja": list(CAJA), "w": W, "h": H, "cols": COLS, "dias": {}}
    for dia in sorted({x for v in horas.values() for x in v}):
        ks = [k for k in sorted(horas) if dia in horas[k]]; A = np.zeros((-(-len(ks) // COLS) * H, COLS * W, 4), np.uint8)
        for i, k in enumerate(ks):
            f, r = lee(horas[k][dia]), suelo(k); a = np.clip((f[..., 2] - r[..., 2] - .010) / .09, 0, 1) ** .8 * M; a3 = a[..., None]
            v = np.clip((curva(f) - (1 - a3) * curva(r)) / np.maximum(a3, .05), 0, 1); w = np.clip((a3 - .15) / .5, 0, 1); v = np.maximum(v * w + np.array([.74, .77, .80]) * (1 - w), .62)
            A[i // COLS * H:(i // COLS + 1) * H, i % COLS * W:(i % COLS + 1) * W] = np.rint(np.dstack([v, a]) * 255)
        Image.fromarray(A).save(SAL / f"{dia}.webp", quality=58, alpha_quality=70, method=4); J["dias"][dia] = ks; print(dia, len(ks), "fotos", (SAL / f"{dia}.webp").stat().st_size // 1000, "KB", flush=True)
    (EV / "humo.json").write_text(json.dumps(J, separators=(",", ":")))


if __name__ == "__main__":
    tmp = Path(sys.argv[2]); tmp.mkdir(exist_ok=True, parents=True); {"bajar": bajar, "armar": armar}[sys.argv[1]](tmp)
