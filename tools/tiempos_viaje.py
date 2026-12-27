#!/usr/bin/env python3
"""⏱ Tiempos de viaje del agua para «¿A dónde va esta agua?» (rio-abajo.js). Se corre después de tools/red_drenajes.py.

Es el tiempo de la CRECIENTE (la subida del nivel). El agua misma, o algo que flote o se disuelva en ella, baja más despacio.

1. Por el cauce: velocidad de la creciente c = 2,67 m/s · (pendiente / 0,01)^0,073. Forma de potencia, como en Jobson (USGS WRIR 00-4187, 2000),
   que mide la velocidad de las crecientes entre dos estaciones. Los dos números salen de los niveles horarios del IDEAM (datos.gov.co bdmn-sqnh,
   2018-2026): desfase de mejor correlación entre dos estaciones del mismo río, en ventanas de 24 a 48 h con r > 0,93:
       Magdalena  Angostura → Purificación     67 km   8,6 h (467 ventanas)     modelo  8,4 h
       Cabrera    Carrasposo → San Alfonso     42 km   4,9 h (79)               modelo  4,6 h
       Lagunilla  Puente Gato Negro → Esmeralda 42 km  4,5 h (5)                modelo  4,3 h
       Saldaña    La Muralla → Piedras de Cobre 87 km  9,7 h (4)                modelo 10,2 h
       Recio      Recio 1 → La Nueva           17 km   1,2 h (46)               modelo  1,7 h
       Gualí      Gualí Alertas → La Esperanza 12 km   1,1 h (147)              modelo  1,2 h
   Quitando cada pareja y calculándola con las demás: error de 6 a 10 % en las de 40 km o más, y de 0,1 a 0,6 h en las dos cortas.
   No usada en el ajuste: Magdalena, Purificación → Puerto Salgar (unos 248 km), 29,8 h medidas y 32,5 h con el modelo.
2. Por la ladera: V = k·√pendiente (SCS; así lo usan Michailidi y otros, Hydrological Sciences Journal, 2018), k = 0,4 m/s y pendiente 0,35,
   desde la mitad del área hasta la línea. Son minutos: en promedio hay menos de 200 m de ladera hasta una línea 1:25.000.
3. De la lluvia al punto: promedio de esos tiempos sobre toda el área que drena al tramo. Comparado con 120 crecientes de 10 estaciones
   (103 a 1.627 km², jun 2025 - dic 2026) y la lluvia de NOAA RRQPE sobre cada cuenca: la mediana de la demora del pico tras el centro de la
   lluvia fue 0,35 h mayor que la calculada. Tormenta por tormenta varía mucho: el 56 % queda a 2 h o menos de T, la mitad cae entre
   T-1 (mínimo T/2) y T+2,5 h, y el 18 % tarda más de T+4 h. Por estación tampoco distingue bien las lentas (Diamante, San Pablo).
   Las horas del IDEAM anteriores al 25 jul 2026 están en UTC (5 h adelantadas); algunas estaciones siguieron así hasta octubre de 2026.

El agua que entra al embalse de Prado queda retenida: ahí se cortan los tiempos (f + 8).
Agrega a cada data/cuencas/red/t<N>.json: "s" segundos de cada tramo, "p" minutos promedio desde su área hasta el final del tramo,
"x" minutos desde lo más lejano. Uso: pip install numpy pillow; python3 tools/tiempos_viaje.py
"""
import glob, json, math, os
import numpy as np
from PIL import Image

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"); RED = RAIZ + "/cuencas/red"
C0, EXP, K, PL = 2.67, .073, .4, .35
LAGO = (343.5, 368.5)      # heights of the lake of Prado in data/relieve; right below the dam the river is at 313 m


def linea(s):
    o, i, x, y = [], 0, 0, 0
    while i < len(s):
        d = []
        for _ in "yx":
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: break
            d.append(~(r >> 1) if r & 1 else r >> 1)
        y += d[0]; x += d[1]; o.append((x / 1e5, y / 1e5))
    return o


def alturas(P, z=12):
    R = f"{RAIZ}/relieve/{z}"; W = 256 * 2 ** z; s = np.sin(np.radians(P[:, 1])); H = np.full(len(P), np.nan)
    fx, fy = ((P[:, 0] / 360 + .5) * W).astype(int), ((.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * W).astype(int); t = fx // 256 * 2 ** z + fy // 256
    for q in np.unique(t):
        k = t == q; f = f"{R}/{q >> z}/{q & 2 ** z - 1}.webp"
        if not os.path.exists(f): f = f[:-4] + "png"
        if os.path.exists(f): a = np.asarray(Image.open(f).convert("RGB")).astype(float)[fy[k] % 256, fx[k] % 256]; H[k] = a[:, 0] * 256 + a[:, 1] + a[:, 2] / 256 - 32768
    return H


def main():
    I = json.load(open(RED + "/indice.json")); B = I["bloque"]; T = [json.load(open(f"{RED}/t{b}.json")) for b in range(math.ceil(I["tramos"] / B))]
    nx = np.array([b * B + i - v if v else -1 for b, t in enumerate(T) for i, v in enumerate(t["nx"])]); n = len(nx)
    m, ha, f, nom = (np.array([v for t in T for v in t[k]]) for k in ("m", "ha", "f", "n")); G = [linea(g) for t in T for g in t["g"]]; f = f & ~8
    h = alturas(np.array([g[0] for g in G])); h = np.where(np.isnan(h), 1e4, h); bajo, alto, km = h.copy(), h.copy(), np.zeros(n)
    # water does not climb: middle between the lowest height upstream and the highest downstream
    for i in range(n - 1, -1, -1):
        if nx[i] >= 0: bajo[nx[i]] = min(bajo[nx[i]], bajo[i])
    for i in range(n):
        if nx[i] >= 0: alto[i] = max(alto[i], alto[nx[i]]); km[i] = km[nx[i]] + m[nx[i]] / 1000
    z = (bajo + alto) / 2; S = np.full(n, np.nan)
    for i in range(n):      # slope over 0.5 to 15 km of river, longer for the large ones
        L, j = min(15, max(.5, .15 * math.sqrt(ha[i] / 100))), i
        while nx[j] >= 0 and km[i] - km[j] < L: j = nx[j]
        S[i] = (z[i] - z[j]) / 1000 / (km[i] - km[j]) if km[i] > km[j] else np.nan
        if not S[i] > 0: S[i] = S[nx[i]] if nx[i] >= 0 else .001
    seg = m / (C0 * (np.clip(S, 3e-4, .6) / .01) ** EXP)
    # the lake of Prado: what is above the dam and as high as the water
    pr = I["nombres"].index("Río Prado") + 1; presa = min(i for i in np.where(nom == pr)[0] if LAGO[0] < h[i] < LAGO[1])      # the last one of the lake; the lake has two arms
    sub = np.array([v for t in T for v in t["sub"]])
    lago = np.zeros(n, bool); lago[presa:presa + sub[presa]] = z[presa:presa + sub[presa]] <= LAGO[1]; f[lago] |= 8
    # own area of each stretch, by its cells in areas.png
    Image.MAX_IMAGE_PIXELS = None; a = np.asarray(Image.open(RED + "/areas.png").convert("RGB")).astype(np.int64); a = (a[..., 0] << 16 | a[..., 1] << 8 | a[..., 2]) - 1; cel = np.bincount(a[a >= 0], minlength=n).astype(float)
    lado = (I["caja"][2] - I["caja"][0]) / I["nx"] * 111320 * math.cos(math.radians(4.2)); lad = np.clip(cel * lado * lado / np.maximum(m, 1) / 2, 20, 600) / (K * math.sqrt(PL))
    A, Q, X = cel.copy(), cel * (seg / 2 + lad), np.where(cel > 0, seg + lad, 0)
    for i in range(n - 1, -1, -1):      # everything upstream has a larger number
        j = nx[i]
        if j < 0 or lago[i]: continue   # what enters the lake stays there
        A[j] += A[i]; Q[j] += Q[i] + A[i] * seg[j]; X[j] = max(X[j], X[i] + seg[j])
    P = Q / np.maximum(A, 1)
    for b, t in enumerate(T):
        k = slice(b * B, b * B + len(t["nx"])); t["f"] = f[k].tolist(); t["s"] = np.rint(seg[k]).astype(int).tolist(); t["p"] = np.rint(P[k] / 60).astype(int).tolist(); t["x"] = np.rint(X[k] / 60).astype(int).tolist()
        json.dump(t, open(f"{RED}/t{b}.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print(n, "tramos;", int(lago.sum()), "en el embalse de Prado; velocidad (m/s) p10/50/90:", np.round(np.percentile(m[m > 50] / seg[m > 50], [10, 50, 90]), 2), "·", round(sum(os.path.getsize(p) for p in glob.glob(RED + "/t*.json")) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
