#!/usr/bin/env python3
"""Comprueba que cada texto de data/machin/memoria.json es cita textual de la memoria del SGC, en la página indicada.
Uso: python3 tools/machin_revisar_textos.py Memoria-MapaAmenVolcCerroMachin2026.pdf   (necesita pdftotext)
Regla del proyecto: la página del Machín solo muestra información del SGC, nunca textos propios sobre el volcán.
Compara sin espacios (el PDF parte renglones) y con km² = km2; una cita puede seguir en la página siguiente."""
import json, os, re, subprocess, sys, unicodedata

aqui = os.path.join(os.path.dirname(__file__), "..", "data", "machin")
def pag(n, modo):
    t = subprocess.run(["pdftotext", *modo, "-f", str(n), "-l", str(n), sys.argv[1], "-"], capture_output=True, text=True, check=True).stdout
    return re.sub(r"Servicio Geológico Colombiano\s+\d+\s*$", "", t.strip()).replace("Memoria explicativa del mapa de amenaza volcánica del volcán Cerro Machín, segunda versión\n", "", 1)
def norm(s):
    s = unicodedata.normalize("NFC", s).replace("²", "2").replace("³", "3")
    return re.sub(r"[\s\u00ad•●]+", "", s.replace("\uf07e", "~"))   # the PDF writes "~" with a symbol font
cache = {}
def texto(n):
    if n not in cache: cache[n] = [norm(pag(n, m)) for m in (["-layout"], [])]
    return cache[n]
total, malos = 0, 0
def ver(t, p):
    global total, malos
    total += 1; q = norm(t)
    if any(q in a + b for a in texto(p) for b in texto(p + 1)): return
    malos += 1; print(f"NO ES TEXTUAL (p. {p}): {t[:140]}")
def andar(o):
    if isinstance(o, list): [andar(x) for x in o]
    elif isinstance(o, dict):
        p = o.get("p")
        if "t" in o: ver(o["t"], p)
        for x in o.get("li", []): ver(x, p)
        for a, b in o.get("cifras", []): ver(f"{a} {b}", p)
        for f in o.get("filas", []):   # table cells: every word group must be on the table's two pages
            for c in f:
                for x in (c if isinstance(c, list) else [c]):
                    palabras = x.split(); global total, malos; total += 1
                    todo = "".join(texto(p) + texto(p + 1))
                    if not all(norm(w) in todo for w in palabras): malos += 1; print("TABLA:", x)
        for k, v in o.items():
            if k not in ("filas", "li", "cifras"): andar(v)
andar(json.load(open(os.path.join(aqui, "memoria.json"), encoding="utf-8")))
print(f"{total} textos revisados, {malos} que no coinciden"); sys.exit(1 if malos else 0)
