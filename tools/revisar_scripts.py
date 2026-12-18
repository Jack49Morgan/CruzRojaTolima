#!/usr/bin/env python3
"""Syntax-check every JS file and every inline <script> of the HTML pages with `node --check`.
A single syntax error (e.g. a const declared twice) stops a whole page: the tablero stayed on
"Cargando datos…" on 2026-12-17 for that reason. Run: python3 tools/revisar_scripts.py"""
import glob, os, re, subprocess, sys, tempfile

malos = 0
def check(code, nombre):
    global malos
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
        f.write(code); ruta = f.name
    r = subprocess.run(["node", "--check", ruta], capture_output=True, text=True)
    os.unlink(ruta)
    if r.returncode:
        malos += 1
        print(f"ERROR {nombre}:\n" + "\n".join(r.stderr.strip().splitlines()[:5]) + "\n")

for f in sorted(glob.glob("*.js")):
    check(open(f, encoding="utf-8").read(), f)
for f in sorted(glob.glob("*.html")):
    s = open(f, encoding="utf-8").read()
    for m in re.finditer(r"<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>", s, re.S):
        if re.search(r"type=[\"']?(module|importmap|application/(ld\+)?json)", m.group(1)): continue
        check(m.group(2), f"{f} (script en la línea {s[:m.start()].count(chr(10)) + 1})")
print(f"{malos} con errores" if malos else "Todos los scripts sin errores de sintaxis")
sys.exit(1 if malos else 0)
