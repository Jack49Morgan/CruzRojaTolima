# Cuts Google Open Buildings v3 s2 tiles (csv.gz) to the box around Tolima (2.8–5.4 N, 76.2–74.3 W).
# Usage: python3 tools/analisis_gob_bbox.py out.csv 8e3_buildings.csv.gz 8e5_buildings.csv.gz
# Output columns: latitude,longitude,area_in_meters,confidence,geometry (no header); input for analisis_datos.py
import gzip, csv, sys
csv.field_size_limit(10**8)
w = csv.writer(open(sys.argv[1], "w", newline="")); n = k = 0
for f in sys.argv[2:]:
    r = csv.reader(gzip.open(f, "rt")); next(r)
    for row in r:
        n += 1
        la, lo = float(row[0]), float(row[1])
        if 2.8 <= la <= 5.4 and -76.2 <= lo <= -74.3: w.writerow(row[:5]); k += 1
print(n, "edificios leídos,", k, "en el recuadro del Tolima")
