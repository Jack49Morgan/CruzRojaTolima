import requests
B = "https://gis1.servirglobal.net"
for u in ["/data/esi/", "/data/esi/4WK/", "/data/esi/12WK/", "/arcgis/rest/services/Global?f=json", "/arcgis/rest/services/Global/ESI_4WK/MapServer?f=json", "/arcgis/rest/services/Global/ESI_12WK/MapServer?f=json", "/arcgis/rest/services/Global/ESI_4WK/ImageServer?f=json"]:
    try:
        r = requests.get(B + u, timeout=60); t = r.text
        print("==", u, r.status_code, len(t)); print(t[:3500]); print("...", t[-1500:] if len(t) > 3500 else "")
    except Exception as e: print("==", u, repr(e)[:200])
