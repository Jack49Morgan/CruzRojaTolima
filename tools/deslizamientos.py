#!/usr/bin/env python3
"""⛰️ Lluvia que puede soltar las laderas, cada hora, para el Visor de lluvia 3D (deslizamientos-lluvia.js).

Método publicado: LHASA 1.1 de la NASA (Kirschbaum y Stanley 2018, https://pmc.ncbi.nlm.nih.gov/articles/PMC6839699). Índice de lluvia
antecedente ARI = Σ p_t·(t+1)^-2 / Σ (t+1)^-2, con p_t = lluvia de cada uno de los últimos 7 días. LHASA compara el ARI de cada celda con
el percentil 95 de su propia historia y lo cruza con un mapa de susceptibilidad; aquí el mapa es el de amenaza del SGC (lo pone la página).
Cambios del SAT, dichos en la página: también se muestran los percentiles 80 y 90, y la historia es la de esta misma lluvia (NOAA GOES-19,
celdas de 2 km) desde mayo de 2025, que es cuando empieza el archivo abierto.

Lo que falta por llover sale del WRF del IDEAM (lluvia-ideam.json). El modelo da cerca del doble de lluvia que el satélite, así que el total de
cada día se lleva a la escala del satélite por cuantiles, como hace la NASA con sus pronósticos (LHASA-F).

Uso: python3 tools/deslizamientos.py <carpeta de goes-datos>        lee <carpeta>/lluvia-dias (tools/lluvia_diaria.py), escribe deslizamientos.json
     python3 tools/deslizamientos.py --umbrales <archivo de días> <carpeta con corridas del WRF, AAAA-MM-DD.npy>   rehace data/deslizamientos/umbrales.json
"""
import base64, json, os, sys, urllib.request
from datetime import datetime, timedelta, timezone
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goes_productos as gp

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
UMB = os.path.join(RAIZ, "data", "deslizamientos", "umbrales.json")
WRF = os.environ.get("WRF_JSON", "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/datos-pronosticos/lluvia-ideam.json")
DATOS = os.environ.get("GOES_DATOS", "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/goes-datos")
DIAS, PASADO, FUTURO, CADA = 7, 24, 72, 3            # days of the index; hours back; hours ahead and their step
PCT, MIN95 = (80, 90, 95), 6.6                       # LHASA: the 95th percentile, never under 6,6 mm
PESO = (np.arange(DIAS) + 1.) ** -2
FI, FJ = slice(8, 132), slice(8, 93)                 # rows and columns of the 2 km grid that cover the Tolima
b64 = lambda a: base64.b64encode(a.tobytes()).decode()


def serie(carpeta, fin_h, horas):
    """hourly mm (horas × ny × nx) of the hours before fin_h, and images read in each."""
    mm, n = np.zeros((horas, gp.NY, gp.NX), np.float32), np.zeros(horas, int)
    z = {}
    for k in range(horas):
        h = fin_h - timedelta(hours=horas - k)
        d = f"{h:%Y-%m-%d}"
        if d not in z:
            p = os.path.join(carpeta, d + ".npz")
            z[d] = {x: np.load(p)[x] for x in ("mm", "n")} if os.path.exists(p) else None
        if z[d]:
            mm[k], n[k] = z[d]["mm"][h.hour] / 100, z[d]["n"][h.hour]
    return mm, n


def ari(acum, k):
    """index at the end of hour k of the running total acum (acum[k] = mm of the first k hours)."""
    return sum(PESO[t] * (acum[k - 24 * t] - acum[k - 24 * (t + 1)]) for t in range(DIAS)) / PESO.sum()


def celdas_wrf(la, lo):
    la, lo = np.array(la), np.array(lo)
    return (np.clip(np.searchsorted(-la, -gp.GRID_LAT) - 1, 0, len(la) - 2), np.clip(np.searchsorted(lo, gp.GRID_LON) - 1, 0, len(lo) - 2))


def a_satelite(v, q):
    """rain of a day in the WRF → the satellite's rain with the same rank."""
    w, s = np.array(q["wrf"]), np.array(q["sat"])
    return np.where(v > w[-1], v * s[-1] / w[-1], np.interp(v, w, s))


def pronostico(fin_h, q, horas=FUTURO):
    """hourly mm from fin_h on, at the satellite's scale, and the run; None if IDEAM has none that is recent."""
    if WRF.startswith("http"):
        with urllib.request.urlopen(WRF, timeout=60) as r:
            d = json.load(r)
    else:
        d = json.load(open(WRF))
    a = np.frombuffer(base64.b64decode(d["d"]), "<u2").reshape(d["horas"], d["ny"], d["nx"]).astype(np.float32)
    a = np.where(a == 65535, 0, a / 10)
    for k in range(0, d["horas"], 24):
        t = a[k:k + 24].sum(0)
        a[k:k + 24] *= np.where(t > 0, a_satelite(t, q) / np.maximum(t, .01), 0)
    i, j = celdas_wrf(d["lat"], d["lon"])
    k = round((fin_h.timestamp() - d["t0"]) / 3600)
    n = min(horas, d["horas"] - k)
    if k < 0 or k > 48 or n < CADA:
        return None, d["corrida"]
    return a[k:k + n][:, i][:, :, j], d["corrida"]


def main(carpeta):
    U = json.load(open(UMB))
    u = np.frombuffer(base64.b64decode(U["u"]), "<u2").reshape(3, U["ny"], U["nx"]) / 100
    ahora = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    dias = os.path.join(carpeta, "lluvia-dias")
    # up to the last hour with at least five of its six images
    for atras in range(0, 13):
        fin = ahora - timedelta(hours=atras)
        if serie(dias, fin, 1)[1][0] >= 5:
            break
    else:
        sys.exit("sin lluvia de las últimas 12 horas")
    H = DIAS * 24 + PASADO
    mm, n = serie(dias, fin, H)
    fut, corrida = None, None
    try:
        fut, corrida = pronostico(fin, U["q"])
    except Exception as e:  # the past is published even when the forecast fails
        print(f"pronóstico: {e}", file=sys.stderr)
    todo = np.concatenate([mm, fut]) if fut is not None else mm
    ac = np.concatenate([np.zeros((1, *mm.shape[1:])), np.cumsum(todo, 0, dtype=np.float64)])
    pasos = list(range(-PASADO + 1, 1)) + (list(range(CADA, len(fut) + 1, CADA)) if fut is not None else [])
    A = np.stack([ari(ac, H + p)[FI, FJ] for p in pasos])
    S7 = np.stack([(ac[H + p] - ac[H + p - 24 * DIAS])[FI, FJ] for p in pasos])      # mm of the 7 days, what the page shows first
    niv = (A[:, None] >= u[None]).sum(1)
    blo = np.stack([(ac[H - 24 * t] - ac[H - 24 * (t + 1)])[FI, FJ] for t in range(DIAS)])
    json.dump({"gen": f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ}", "fin": int(fin.timestamp()), "pasos": pasos, "nx": U["nx"], "ny": U["ny"], "caja": U["caja"], "paso": gp.STEP,
               "corrida": corrida if fut is not None else None, "faltan": int(DIAS * 24 * 6 - np.minimum(n[-DIAS * 24:], 6).sum()),
               "niv": b64(niv.astype(np.uint8)), "mm7": b64(np.minimum(255, np.rint(S7)).astype(np.uint8)), "dias": b64(np.minimum(255, np.rint(blo)).astype(np.uint8))},
              open(os.path.join(carpeta, "deslizamientos.json"), "w"), separators=(",", ":"))
    print(f"deslizamientos: hasta {fin:%d/%m %H} UTC, {len(pasos)} horas, celdas con lluvia alta ahora {(niv[PASADO - 1] > 0).mean():.0%}, corrida {corrida}")


def en_punto(lat, lon, ahora, antes, despues):
    """hourly rain at a place for TRIGRS (tools/trigrs_deslizamientos.py): satellite for the past, IDEAM's WRF at the satellite's scale for
    what comes. {"antes": [mm or None], "despues": [mm], "corrida": …}; an hour with fewer than four of its six images is None."""
    import tempfile
    i, j = int((gp.N - lat) / gp.STEP), int((lon - gp.W) / gp.STEP)
    fin = ahora.astimezone(timezone.utc)
    with tempfile.TemporaryDirectory() as t:
        for d in sorted({f"{fin - timedelta(hours=k):%Y-%m-%d}" for k in range(1, antes + 1)}):
            try:
                urllib.request.urlretrieve(f"{DATOS}/lluvia-dias/{d}.npz", os.path.join(t, d + ".npz"))
            except OSError as e:
                print(f"  lluvia por satélite del {d}: {e}", file=sys.stderr)
        mm, n = serie(t, fin, antes)
    fut, corrida = pronostico(fin, json.load(open(UMB))["q"], despues)
    if fut is None or len(fut) < despues:
        raise RuntimeError("el pronóstico del IDEAM no alcanza")
    # images that did not come in a hour with four or five: the hour is taken at the same rate
    return {"antes": [round(float(a[i, j]) * 6 / min(k, 6), 2) if k >= 4 else None for a, k in zip(mm, n)], "despues": [round(float(x), 2) for x in fut[:, i, j]], "corrida": corrida}


def umbrales(diario, corridas):
    z = np.load(diario)
    D, c, ini = z["D"], z["c"], datetime.fromisoformat(str(z["ini"]))
    n = len(D)
    v = [d for d in range(DIAS - 1, n) if (c[d - DIAS + 1:d + 1] >= 100).all()]
    R = np.stack([sum(PESO[t] * D[d - t] for t in range(DIAS)) / PESO.sum() for d in v])
    u = np.percentile(R, PCT, axis=0)
    u[2] = np.maximum(u[2], MIN95)
    lim = json.load(open(os.path.join(RAIZ, "data", "lluvia-cuencas", "partes.json")))
    from PIL import Image
    I = np.asarray(Image.open(os.path.join(RAIZ, "data", "lluvia-cuencas", "mun.png")))
    W, S, E, N = lim["caja"]
    dentro = I[np.clip(((N - gp.GRID_LAT) / lim["paso"]).astype(int), 0, I.shape[0] - 1)][:, np.clip(((gp.GRID_LON - W) / lim["paso"]).astype(int), 0, I.shape[1] - 1)] > 0
    w = json.load(open(os.path.join(corridas, "malla.json")))
    i, j = celdas_wrf(w["lat"], w["lon"])
    a, s = [], []                                    # the days of the file go from midnight to midnight in Colombia, 5:00 UTC
    for f in sorted(os.listdir(corridas)):
        if f.endswith(".npy"):
            k, x = (datetime.fromisoformat(f[:10]) - ini).days, np.load(os.path.join(corridas, f)).astype(float)
            for l in range(3):
                if 0 <= k + l < n and c[k + l] >= 130:
                    a.append(np.nansum(x[24 * l + 5:24 * l + 29], 0)[i][:, j][dentro])
                    s.append(D[k + l][dentro])
    q = [0, *range(30, 95, 5), 95, 96, 97, 98, 99, 99.5, 99.9]
    qs = {"wrf": np.percentile(a, q).round(2).tolist(), "sat": np.percentile(s, q).round(2).tolist()}
    g = u[:, FI, FJ]
    os.makedirs(os.path.dirname(UMB), exist_ok=True)
    json.dump({"desde": f"{ini:%Y-%m-%d}", "hasta": f"{ini + timedelta(days=n - 1):%Y-%m-%d}", "dias": len(v), "pct": PCT, "nx": g.shape[2], "ny": g.shape[1],
               "caja": [round(gp.W + FJ.start * gp.STEP, 4), round(gp.N - FI.stop * gp.STEP, 4), round(gp.W + FJ.stop * gp.STEP, 4), round(gp.N - FI.start * gp.STEP, 4)],
               "u": b64(np.rint(g * 100).astype("<u2")), "q": {**qs, "corridas": len(a) // 3}}, open(UMB, "w"), separators=(",", ":"))
    print(f"{len(v)} días, {len(a)} días de WRF; medianas {np.median(g, (1, 2)).round(1)}; media WRF {np.mean(a):.2f}, satélite {np.mean(s):.2f}, WRF llevado {np.mean(a_satelite(np.array(a), qs)):.2f}")


if __name__ == "__main__":
    umbrales(*sys.argv[2:4]) if sys.argv[1] == "--umbrales" else main(sys.argv[1])
