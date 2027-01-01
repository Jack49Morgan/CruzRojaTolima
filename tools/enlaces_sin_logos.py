#!/usr/bin/env python3
"""Páginas para enviar sin los logos de la Cruz Roja: mapas/<nombre>/ver/ (título, imagen y descripción para la vista previa de WhatsApp).

  python3 tools/enlaces_sin_logos.py

- Simulaciones: copia mapas/<evento>/index.html con ?neutro=1 (sinlogos.js) y su portada sin el emblema. Si se cambia la portada o
  la página de un evento, o se agrega uno, se vuelve a correr.
- Tablero, Visor de lluvia 3D y Sismos en 3D: se escriben enteras aquí; su portada.jpg (sin emblema) se hace a mano.
Necesita Pillow y numpy."""
import re
from pathlib import Path
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
SITIO = "https://jack49morgan.github.io/CruzRojaTolima/"
SIMULACIONES = ["combeima-2021", "mocoa-2017", "monteria-2026", "natagaima-2024", "quetame-2023", "rosas-2023", "tolima-2026"]
SIN_EMBLEMA = {"mocoa-2017", "rosas-2023"}      # sus portadas nunca lo tuvieron
CAJA = (34, 30, 184, 182)                       # dónde está el emblema en las demás, con su sombra (x0, y0, x1, y1)


def portada(ev):
    """Tapa el emblema con el fondo de alrededor (interpolación suave desde los bordes de la caja)."""
    im = Image.open(RAIZ / "mapas" / ev / "portada.jpg").convert("RGB")
    if ev not in SIN_EMBLEMA:
        a = np.asarray(im).astype(float)
        x0, y0, x1, y1 = CAJA
        z = a[y0:y1, x0:x1]
        n, m = z.shape[:2]
        v, u = np.mgrid[0:n, 0:m]
        d = [(v + 1.0), (n - v + 0.0), (u + 1.0), (m - u + 0.0)]
        # cada borde como el promedio de 8 px, alisado a lo largo
        k = np.ones(25) / 25
        liso = lambda b: np.stack([np.convolve(np.pad(b[:, c], 12, "edge"), k, "valid") for c in range(3)], 1)
        ar, ab = liso(a[y0 - 8:y0, x0:x1].mean(0)), liso(a[y1:y1 + 8, x0:x1].mean(0))
        iz, de = liso(a[y0:y1, x0 - 8:x0].mean(1)), liso(a[y0:y1, x1:x1 + 8].mean(1))
        w = [1 / q ** 1.5 for q in d]
        s = sum(w)
        fill = (w[0][..., None] * ar[None] + w[1][..., None] * ab[None] + w[2][..., None] * iz[:, None] + w[3][..., None] * de[:, None]) / s[..., None]
        a[y0:y1, x0:x1] = fill + np.random.default_rng(1).normal(0, .8, (n, m, 1))
        im = Image.fromarray(a.clip(0, 255).astype("uint8"))
    sal = RAIZ / "mapas" / ev / "ver"
    sal.mkdir(exist_ok=True)
    im.save(sal / "portada.jpg", quality=88, optimize=True)


def simulacion(ev):
    t = (RAIZ / "mapas" / ev / "index.html").read_text("utf8")
    n = t.count("solo=1")
    t = t.replace("solo=1", "solo=1&neutro=1").replace("../../", "../../../").replace("icon-192.png", "icono-sin-logo.png")
    t = t.replace(f"mapas/{ev}/portada.jpg", f"mapas/{ev}/ver/portada.jpg").replace(f'mapas/{ev}/">', f'mapas/{ev}/ver/">')
    t = re.sub(r"<!--.*?-->\n?", "<!-- Enlace sin logos: lo escribe tools/enlaces_sin_logos.py -->\n", t, count=1, flags=re.S)
    assert n >= 2 and t.count("/ver/") == 2, ev
    (RAIZ / "mapas" / ev / "ver" / "index.html").write_text(t, "utf8")


def pagina(carpeta, destino, titulo, texto, icono, foto):
    sube = "../" * (carpeta.count("/") + 1)
    url = f"{SITIO}{carpeta}/"
    d = RAIZ / carpeta
    d.mkdir(parents=True, exist_ok=True)
    (d / "index.html").write_text(f"""<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{titulo}</title>
<meta name="description" content="{texto}">
<meta name="robots" content="noindex">
<!-- Página para enviar: la escribe tools/enlaces_sin_logos.py -->
<meta property="og:type" content="website">
<meta property="og:title" content="{titulo}">
<meta property="og:description" content="{texto}">
<meta property="og:image" content="{SITIO}{foto}">
<meta property="og:url" content="{url}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="{sube}{icono}" type="image/png">
<style>html,body{{margin:0;height:100%;background:#eef2f7}}iframe{{display:block;border:0;width:100%;height:100vh;height:100dvh}}</style>
</head><body><iframe src="{sube}{destino}" title="{titulo}" allow="fullscreen; clipboard-write; geolocation; web-share"></iframe></body></html>
""", "utf8")


for ev in SIMULACIONES:
    portada(ev)
    simulacion(ev)
VISOR = ("Visor de lluvia 3D del Tolima", "Lluvia de las últimas 24 horas y pronóstico, en 2D y 3D, con datos de NOAA y del IDEAM.")
FOTO = "mapas/visor-lluvia/ver/portada.jpg"
pagina("mapas/visor-lluvia", "visor-lluvia.html?solo=1", *VISOR, "icon-192.png", FOTO)
pagina("mapas/visor-lluvia/ver", "visor-lluvia.html?solo=1&neutro=1", *VISOR, "icono-sin-logo.png", FOTO)
pagina("mapas/tablero/ver", "index.html?neutro=1", "Sistema de Monitoreo del Tolima", "Lluvia, ríos, temperatura, viento y emergencias en el Tolima, casi en tiempo real.", "icono-sin-logo.png", "mapas/tablero/ver/portada.jpg")
SISMOS = ("Sismos bajo el Tolima, en 3D", "Los sismos ubicados por el Servicio Geológico Colombiano desde 1993, a la profundidad donde empezaron.")
pagina("mapas/sismos-3d", "sismos3d.html?solo=1", *SISMOS, "icon-192.png", "mapas/sismos-3d/portada.jpg")
pagina("mapas/sismos-3d/ver", "sismos3d.html?solo=1&neutro=1", *SISMOS, "icono-sin-logo.png", "mapas/sismos-3d/ver/portada.jpg")
