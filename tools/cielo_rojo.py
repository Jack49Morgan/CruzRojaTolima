"""🌇 Red sky at sundown over Tolima, for the background of the Visor de lluvia 3D (Jack 2026-12-26).

A sunset turns red when the sun is just below the horizon and still lights the clouds from underneath: there must be clouds overhead, and the
light must have a free way under and between the clouds to the west, up to 400 km away over the Pacific. That is geometry, worked out here with two
NOAA GOES-19 products: cloud-top height (ABI-L2-ACHA2KMF) and phase (ABI-L2-ACTPF, which cells are clear).

For each cell of Tolima with a cloud top of 4 km or more, a ray goes from the underside of that cloud to the sun (Earth's curve with the usual 7/6
radius for refraction). It is lit if the ray touches neither the ground nor another cloud. This is done for the sun at 0.5° to 4° below the horizon,
and the result is the highest percentage of Tolima whose clouds would be lit, with the clouds of that image:  frame["cr"] = 0 to 100.
An ESTIMATE, not an observation: the satellite does not see the underside (GROSOR is assumed), the mountains to the west, the haze or the colour.
Tried on 5 to 26 December 2026: 30 to 40 % on two evenings, about 10 to 25 % on five, less on the others, and steady from one image to the next.
The page turns the percentage into a drawing and says so. Used by goes_productos.py."""
import math
from datetime import timedelta

import numpy as np

import goes_productos as G

W, S, E, N, PASO = -81.5, -0.5, -73.8, 9.0, .04
LAT, LON = np.arange(N - PASO / 2, S, -PASO), np.arange(W + PASO / 2, E, PASO)
GROSOR, ALTA, RADIO = 1.5, 4, 6371 * 7 / 6   # km
SOLES = np.arange(-.5, -4.1, -.5)            # sun, degrees
C_LAT, C_LON = 4.1, -75.2


def sol(t, la=C_LAT, lo=C_LON):
    """Height and azimuth of the sun, in degrees."""
    n = t.timetuple().tm_yday - 1 + (t.hour + t.minute / 60) / 24
    g = 2 * math.pi * (n - .5) / 365
    de = .006918 - .399912 * math.cos(g) + .070257 * math.sin(g) - .006758 * math.cos(2 * g) + .000907 * math.sin(2 * g) - .002697 * math.cos(3 * g) + .00148 * math.sin(3 * g)
    eq = 229.18 * (.000075 + .001868 * math.cos(g) - .032077 * math.sin(g) - .014615 * math.cos(2 * g) - .040849 * math.sin(2 * g))
    h, la = math.radians((t.hour * 60 + t.minute + eq + 4 * lo) / 4 - 180), math.radians(la)
    alt = math.asin(math.sin(la) * math.sin(de) + math.cos(la) * math.cos(de) * math.cos(h))
    az = math.atan2(-math.sin(h), math.tan(de) * math.cos(la) - math.sin(la) * math.cos(h))
    return math.degrees(alt), math.degrees(az) % 360


def atardece(t):
    """Is the 10-minute image that starts at t around sundown?"""
    alt, az = sol(t + timedelta(minutes=5))
    return az > 180 and -7 < alt < 6


def iluminadas(t, ht, fase):
    """ht (km, NaN = none) and phase on LAT × LON → highest % of Tolima whose clouds the low sun reaches from below."""
    az = math.radians(sol(t + timedelta(minutes=5))[1])
    tope = np.where(np.isfinite(ht), ht, np.where(fase >= 1, 3., 0.))   # cloud without a height: taken as low
    piso = np.maximum(0, tope - GROSOR)
    i, j = np.meshgrid(np.flatnonzero((LAT > 2.87) & (LAT < 5.33))[::3], np.flatnonzero((LON > -76.1) & (LON < -74.5))[::3], indexing="ij")
    alta, s = tope[i, j] >= ALTA, np.arange(4, 460, 4.)
    ii = np.clip(np.rint(i[..., None] - math.cos(az) * s / 110.6 / PASO).astype(int), 0, len(LAT) - 1)
    jj = np.clip(np.rint(j[..., None] + math.sin(az) * s / 111 / PASO).astype(int), 0, len(LON) - 1)
    mejor = 0
    for a in SOLES:
        z = piso[i, j][..., None] + s * math.tan(math.radians(a)) + s ** 2 / (2 * RADIO)   # height of the ray above the ground
        libre = (z > 0) & ~((z < tope[ii, jj] - .05) & (z > piso[ii, jj] + .05))
        mejor = max(mejor, 100 * (alta & libre.all(-1)).mean())
    return round(mejor)


def leer(bucket, t):
    """→ 0 to 100, or None if NOAA does not have both products of that image."""
    k = {p: G.find_key(bucket, p, t) for p in ("ht2", "ph")}
    if not all(k.values()):
        return None
    ht, fase = (G.read_field(G.get(f"{bucket}/{k[p]}"), G.SRC[p][1], LAT, LON) for p in ("ht2", "ph"))
    if np.isfinite(fase).mean() < .8:
        return None
    return iluminadas(t, ht / 1000, fase)
