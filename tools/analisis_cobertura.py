# Land cover for the Análisis tool: ESA WorldCover 10 m v200 (2021, CC BY 4.0) summed into the same 0.01° grid
# as resumen.json (i = floor(lat*100), j = floor(lon*100)), only cells that touch Tolima.
# Output data/analisis/cobertura.json: {"fuente", "clases":[[code, name, colour]...], "c":[[i, j, p1, p2, ...]]}
# where p1… are the share of each class in the cell in per mille (‰, sums to ~1000), in the order of "clases".
# Input: folder with the four 3° tiles ESA_WorldCover_10m_2021_v200_{N00,N03}{W078,W075}_Map.tif from
#   https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/
# Usage: python3 tools/analisis_cobertura.py <tiles_dir> data/analisis
import sys, os, json, math
import numpy as np, rasterio, shapely
from shapely.geometry import shape, box

tiles_dir, out = sys.argv[1:3]
lim = json.load(open(os.path.join(out, "limites.json"), encoding="utf8"))
dep = shape(lim["dep"]).buffer(0.01)
CLASES = [(10, "Bosque", "#1b7f3b"), (20, "Arbustos", "#b5a33a"), (30, "Pastos y herbazales", "#e8d36b"),
          (40, "Cultivos", "#f096ff"), (50, "Construido", "#c8102e"), (60, "Suelo desnudo", "#b4b4b4"),
          (70, "Nieve y hielo", "#f0f0f0"), (80, "Agua", "#0064c8"), (90, "Humedal", "#0096a0"),
          (100, "Musgos y líquenes (páramo)", "#fae6a0")]
IDX = np.zeros(256, np.int64) - 1
for k, (c, _, _) in enumerate(CLASES): IDX[c] = k
W, S, E, N = dep.bounds
cells = {}
PX = 120                                     # 0.01° = 120 pixels of 1/12000°
for name in sorted(os.listdir(tiles_dir)):
    if not name.endswith(".tif"): continue
    with rasterio.open(os.path.join(tiles_dir, name)) as r:
        b = r.bounds
        s, w, n, e = max(S, b.bottom), max(W, b.left), min(N, b.top), min(E, b.right)
        if s >= n or w >= e: continue
        i0, i1 = math.floor(s * 100), math.ceil(n * 100)
        j0, j1 = math.floor(w * 100), math.ceil(e * 100)
        # window aligned to whole 0.01° cells (tile edges are on whole degrees, so cells never straddle tiles)
        row0 = round((b.top - i1 / 100) * 12000); col0 = round((j0 / 100 - b.left) * 12000)
        h, wd = (i1 - i0) * PX, (j1 - j0) * PX
        a = r.read(1, window=((row0, row0 + h), (col0, col0 + wd)))
        print(name, a.shape, flush=True)
        k = IDX[a].reshape(i1 - i0, PX, j1 - j0, PX).transpose(0, 2, 1, 3).reshape(i1 - i0, j1 - j0, PX * PX)
        for ii in range(i1 - i0):
            i = i1 - 1 - ii
            for jj in range(j1 - j0):
                j = j0 + jj
                if not dep.intersects(box(j / 100, i / 100, (j + 1) / 100, (i + 1) / 100)): continue
                cnt = np.bincount(k[ii, jj][k[ii, jj] >= 0], minlength=len(CLASES))
                t = cnt.sum()
                if t: cells[(i, j)] = [int(round(1000 * x / t)) for x in cnt]
c = [[i, j, *v] for (i, j), v in sorted(cells.items())]
json.dump({"fuente":"ESA WorldCover 10 m 2021 v200 (Zanaga et al. 2022, doi:10.5281/zenodo.7254221), CC BY 4.0",
           "celda":0.01, "clases":[list(x) for x in CLASES], "c":c},
          open(os.path.join(out, "cobertura.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print(len(c), "cells")
