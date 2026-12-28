import requests, re
U = {"User-Agent": "sat-tolima-dashboard (GitHub Actions)"}
def t(u, **k):
    try:
        r = requests.get(u, headers={**U, **k}, timeout=60); print(r.status_code, len(r.content), {a: r.headers.get(a) for a in ("content-range", "last-modified", "content-type")}, u, flush=True); return r
    except Exception as e: print("FALLA", repr(e)[:150], u, flush=True)
B = "https://climate.northwestknowledge.net/TERRACLIMATE-DATA/"
for v in ("def", "PDSI", "pdsi", "ppt", "pet"):
    for a in (1950, 1958, 2025, 2026): t(f"{B}TerraClimate_{v}_{a}.nc", Range="bytes=0-99")
for h in ("http://thredds.northwestknowledge.net:8080", "https://tds-proxy.nkn.uidaho.edu"):
    r = t(h + "/thredds/catalog/TERRACLIMATE_ALL/data/catalog.html")
    if r is not None: print(sorted(set(re.findall(r"TerraClimate_\w+_\d{4}\.nc", r.text)))[-30:], len(r.text)); print(sorted(set(re.findall(r"TerraClimate_def_(\d{4})", r.text)))[:3])
    for n in ("agg_terraclimate_def_1950_CurrentYear_GLOBE.nc", "agg_terraclimate_def_1958_CurrentYear_GLOBE.nc"):
        r = t(f"{h}/thredds/dodsC/{n}.das");
        if r is not None and r.ok: print(r.text[:5000])
        r = t(f"{h}/thredds/dodsC/{n}.dds"); print(r.text[:900] if r is not None else "")
