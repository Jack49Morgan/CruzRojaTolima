#!/usr/bin/env python3
"""Tree cover loss by year and aboveground biomass per Tolima municipio, into data/historico-bosque.json for the
"Histórico climático" panel.

- Tree cover in 2000 and the year of loss (2001 to the latest year): Hansen / UMD Global Forest Change, 30 m
  (storage.googleapis.com/earthenginepartners-hansen). "Forest" is tree cover of 30 % or more in 2000, the Global Forest
  Watch default, and loss is counted only there.
- Aboveground live woody biomass in 2000 (Mg/ha): WHRC / Zarin et al. 2016, the map Global Forest Watch uses, on the
  same 30 m grid (gfw2-data on S3).
Per municipio: forest extent in 2000 (ha), biomass stock in 2000 (Mg), and for each year the loss (ha) and the biomass
on the lost pixels (Mg); CO2 is estimated in the page as biomass x 0.47 (carbon fraction) x 44/12.

Hansen publishes one new year each spring; the script tries the newest versions first and exits without changes when
the file is already on that version. Reads only the Tolima rows of each 10x10 degree tile (one tile, 10N_080W).
Usage: python3 tools/bosque_tolima.py [index.html] [data/historico-bosque.json]   (needs numpy, rasterio)"""
import datetime as dt, json, math, os, pathlib, re, sys
import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.windows import Window

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_CHUNK_SIZE", str(8 * 1024 * 1024))
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "5")
HANSEN = "/vsicurl/https://storage.googleapis.com/earthenginepartners-hansen/GFC-{y}-v1.{v}/Hansen_GFC-{y}-v1.{v}_{layer}_10N_080W.tif"
AGB = "/vsicurl/https://gfw2-data.s3.amazonaws.com/climate/WHRC_biomass/WHRC_V4/Processed/10N_080W_t_aboveground_biomass_ha_2000.tif"
BOX = (-76.15, -74.35, 2.80, 5.40)
TC = 30


def municipios(index_html):
    s = pathlib.Path(index_html).read_text(encoding="utf8")
    g = json.loads(re.search(r"const TOLIMA_GEO = (\{.*?\});\n", s).group(1))
    return [(f["properties"]["n"], f["geometry"]) for f in g["mun"]["features"]]


def latest_version():
    """(year, version) of the newest Hansen release: v1.12 covers to 2024, v1.13 to 2025, ..."""
    for v in range(20, 11, -1):
        y = 2012 + v
        try:
            with rasterio.open(HANSEN.format(y=y, v=v, layer="lossyear")): return y, v
        except rasterio.errors.RasterioIOError: continue
    raise SystemExit("no Hansen GFC release found")


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else "index.html"
    dst = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "data/historico-bosque.json")
    y, v = latest_version()
    ver = f"GFC-{y}-v1.{v}"
    if dst.exists() and json.loads(dst.read_text(encoding="utf8")).get("version") == ver and "--force" not in sys.argv:
        print(f"{dst} is already on {ver}"); return
    muns = municipios(src)
    names = [n for n, _ in muns]
    ds_loss = rasterio.open(HANSEN.format(y=y, v=v, layer="lossyear"))
    ds_tc = rasterio.open(HANSEN.format(y=y, v=v, layer="treecover2000"))
    ds_agb = rasterio.open(AGB)
    T = ds_loss.transform
    c0, r0 = map(int, ~T * (BOX[0], BOX[3])); c1, r1 = map(int, ~T * (BOX[1], BOX[2]))
    ny = y - 2000
    ext = np.zeros(len(muns)); agb0 = np.zeros(len(muns))
    loss = np.zeros((len(muns), ny + 1)); agbl = np.zeros((len(muns), ny + 1))
    step = 500
    for r in range(r0, r1, step):
        h = min(step, r1 - r)
        win = Window(c0, r, c1 - c0, h)
        bt = rasterio.windows.transform(win, T)
        lab = rasterize(((g, i + 1) for i, (_, g) in enumerate(muns)), out_shape=(h, c1 - c0), transform=bt, fill=0, dtype="int16")
        if not lab.any(): continue
        tc = ds_tc.read(1, window=win); ly = ds_loss.read(1, window=win); ab = ds_agb.read(1, window=win).astype(float)
        lat = T.f + T.e * (np.arange(r, r + h) + 0.5)
        # pixel area in ha (WGS84 sphere approximation, good to 0.5 %)
        area = (abs(T.a) * 111320 * np.cos(np.radians(lat))) * (abs(T.e) * 110574) / 1e4
        A = np.broadcast_to(area[:, None], lab.shape)
        forest = (tc >= TC) & (lab > 0)
        li = lab[forest] - 1; a = A[forest]; b = ab[forest]; yr = ly[forest]
        ext += np.bincount(li, a, len(muns)); agb0 += np.bincount(li, a * b, len(muns))
        lost = yr > 0
        idx = li[lost] * (ny + 1) + yr[lost]
        loss += np.bincount(idx, a[lost], len(muns) * (ny + 1)).reshape(len(muns), ny + 1)
        agbl += np.bincount(idx, a[lost] * b[lost], len(muns) * (ny + 1)).reshape(len(muns), ny + 1)
        print(f"rows {r - r0 + h}/{r1 - r0}", file=sys.stderr, flush=True)
    out = {}
    for i, n in enumerate(names):
        out[n] = {"bosque2000_ha": round(ext[i]), "biomasa2000_Mg": round(agb0[i]),
                  "perdida_ha": [round(x, 1) for x in loss[i, 1:]], "biomasa_perdida_Mg": [round(x) for x in agbl[i, 1:]]}
    tot = {"bosque2000_ha": round(ext.sum()), "biomasa2000_Mg": round(agb0.sum()),
           "perdida_ha": [round(x, 1) for x in loss[:, 1:].sum(0)], "biomasa_perdida_Mg": [round(x) for x in agbl[:, 1:].sum(0)]}
    res = {"fuente": f"Hansen/UMD/Google/USGS/NASA Global Forest Change {ver} (cobertura arbórea 2000 y año de pérdida, 30 m); "
                     "biomasa aérea 2000: WHRC (Zarin y otros 2016), vía Global Forest Watch",
           "version": ver, "actualizado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "umbral_cobertura": TC, "desde": 2001, "hasta": y, "mun": {**out, "Tolima": tot}}
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"{dst}: {ver}, Tolima forest 2000 {ext.sum():,.0f} ha, loss 2001-{y} {loss.sum():,.0f} ha, {dst.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
