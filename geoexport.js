// Export map features to GeoJSON, KML (Google Earth), shapefile (.zip for QGIS/ArcGIS) and Excel, all in the browser.
// Used by Análisis espacial (results of the AI tools, SAM cut-outs, burned area). Input: a list of layers
// [{n:"Vehículos", fc:FeatureCollection, col:"#ff2d55"}]; polygons and points (Polygon, MultiPolygon, Point) in WGS84.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const GeoExport = (() => {
  const xml = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const polysOf = g => g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
  // area (m²) and centre of a geometry, for tables
  function ringM2(r){ if (r.length < 3) return 0; const k = Math.cos(r[0][1] * Math.PI / 180) * 111320, ky = 110574; let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * k * r[i][1] * ky - r[i][0] * k * r[j][1] * ky; return a / 2; }
  const areaM2 = g => polysOf(g).reduce((s, p) => s + Math.abs(ringM2(p[0])) - p.slice(1).reduce((h, r) => h + Math.abs(ringM2(r)), 0), 0);
  function centro(g){ if (g?.type === "Point") return g.coordinates; const r = polysOf(g)[0]?.[0] || []; if (!r.length) return [0, 0];
    let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
  const rows = l => l.fc.features.map((f, i) => ({i:i + 1, p:f.properties || {}, a:areaM2(f.geometry), c:centro(f.geometry), g:f.geometry}));
  const campos = l => [...new Set(l.fc.features.flatMap(f => Object.keys(f.properties || {})))].filter(k => typeof (l.fc.features.find(f => f.properties?.[k] != null)?.properties[k]) !== "object");

  // ---------- GeoJSON ----------
  const geojson = layers => JSON.stringify({type:"FeatureCollection", features:layers.flatMap(l => l.fc.features.map(f => ({type:"Feature", geometry:f.geometry,
    properties:{capa:l.n, ...f.properties, area_m2:Math.round(areaM2(f.geometry) * 10) / 10}})))});

  // ---------- KML ----------
  const kcol = (hex, a) => { const h = (hex || "#ff0000").replace("#", ""); return a + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); };
  const kRing = r => `<LinearRing><coordinates>${r.map(p => `${p[0].toFixed(7)},${p[1].toFixed(7)},0`).join(" ")}</coordinates></LinearRing>`;
  const kGeom = g => g.type === "Point" ? `<Point><coordinates>${g.coordinates[0]},${g.coordinates[1]},0</coordinates></Point>` :
    `<MultiGeometry>${polysOf(g).map(p => `<Polygon><outerBoundaryIs>${kRing(p[0])}</outerBoundaryIs>${p.slice(1).map(h => `<innerBoundaryIs>${kRing(h)}</innerBoundaryIs>`).join("")}</Polygon>`).join("")}</MultiGeometry>`;
  function kml(layers, titulo){
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(titulo)}</name>` +
      layers.map((l, k) => `<Style id="s${k}"><LineStyle><color>${kcol(l.col, "ff")}</color><width>2</width></LineStyle><PolyStyle><color>${kcol(l.col, "66")}</color></PolyStyle></Style>` +
        `<Folder><name>${xml(l.n)} (${l.fc.features.length})</name>` + rows(l).map(r => `<Placemark><name>${xml(r.p.tipo || r.p.clase || r.p.severidad || l.n)} ${r.i}</name><styleUrl>#s${k}</styleUrl>` +
          `<ExtendedData>${Object.entries({...r.p, area_m2:Math.round(r.a * 10) / 10}).filter(([, v]) => v != null && typeof v !== "object").map(([a, v]) => `<Data name="${xml(a)}"><value>${xml(v)}</value></Data>`).join("")}</ExtendedData>${kGeom(r.g)}</Placemark>`).join("") + `</Folder>`).join("") +
      `</Document></kml>`; }

  // ---------- shapefile (one per layer, polygons; points become a point shapefile) in a .zip ----------
  function shp(l){
    const pts = l.fc.features.every(f => f.geometry?.type === "Point"), fs = l.fc.features.filter(f => pts ? f.geometry?.type === "Point" : polysOf(f.geometry).length);
    const recs = fs.map(f => { if (pts) return {len:20, bb:[...f.geometry.coordinates, ...f.geometry.coordinates]};
      // shapefile rings: outer clockwise, holes counter-clockwise
      const parts = polysOf(f.geometry).flatMap(p => p.map((r, i) => { const cw = ringM2(r) < 0; return (i === 0) === cw ? r : [...r].reverse(); }));
      const n = parts.reduce((s, r) => s + r.length, 0), xs = parts.flat().map(p => p[0]), ys = parts.flat().map(p => p[1]);
      return {parts, n, len:44 + 4 * parts.length + 16 * n, bb:[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]}; });
    const bb = recs.length ? [Math.min(...recs.map(r => r.bb[0])), Math.min(...recs.map(r => r.bb[1])), Math.max(...recs.map(r => r.bb[2])), Math.max(...recs.map(r => r.bb[3]))] : [0, 0, 0, 0];
    const total = 100 + recs.reduce((s, r) => s + 8 + r.len, 0), S = new DataView(new ArrayBuffer(total)), X = new DataView(new ArrayBuffer(100 + 8 * recs.length));
    const hdr = (v, len) => { v.setInt32(0, 9994); v.setInt32(24, len / 2); v.setInt32(28, 1000, true); v.setInt32(32, pts ? 1 : 5, true); bb.forEach((b, i) => v.setFloat64(36 + 8 * i, b, true)); };
    hdr(S, total); hdr(X, 100 + 8 * recs.length);
    let o = 100;
    recs.forEach((r, k) => { X.setInt32(100 + 8 * k, o / 2); X.setInt32(104 + 8 * k, r.len / 2); S.setInt32(o, k + 1); S.setInt32(o + 4, r.len / 2); o += 8;
      if (pts) { S.setInt32(o, 1, true); S.setFloat64(o + 4, r.bb[0], true); S.setFloat64(o + 12, r.bb[1], true); o += 20; return; }
      S.setInt32(o, 5, true); r.bb.forEach((b, i) => S.setFloat64(o + 4 + 8 * i, b, true)); S.setInt32(o + 36, r.parts.length, true); S.setInt32(o + 40, r.n, true); o += 44;
      let idx = 0; for (const p of r.parts) { S.setInt32(o, idx, true); o += 4; idx += p.length; }
      for (const p of r.parts) for (const [x, y] of p) { S.setFloat64(o, x, true); S.setFloat64(o + 8, y, true); o += 16; } });
    // dbf: id, the layer's text/number fields (10-char names), area_m2
    const enc = new TextEncoder(), ks = campos({fc:{features:fs}}).slice(0, 20), nombres = new Set();
    const fld = [{n:"id", t:"N", w:9, d:0, v:(f, i) => i + 1}, ...ks.map(k => { let n = k.normalize("NFD").replace(/[^\w]/g, "").slice(0, 10) || "campo"; while (nombres.has(n)) n = n.slice(0, 8) + nombres.size; nombres.add(n);
      const num = fs.every(f => f.properties?.[k] == null || typeof f.properties[k] === "number");
      return {n, t:num ? "N" : "C", w:num ? 18 : 120, d:num ? 4 : 0, v:f => f.properties?.[k]}; }), {n:"area_m2", t:"N", w:14, d:1, v:f => areaM2(f.geometry)}];
    const rl = 1 + fld.reduce((s, f) => s + f.w, 0), hl = 33 + 32 * fld.length, D = new Uint8Array(hl + rl * fs.length + 1), dv = new DataView(D.buffer);
    D[0] = 3; const d = new Date(); D[1] = d.getFullYear() - 1900; D[2] = d.getMonth() + 1; D[3] = d.getDate(); dv.setInt32(4, fs.length, true); dv.setInt16(8, hl, true); dv.setInt16(10, rl, true); D[29] = 0x57;
    fld.forEach((f, i) => { D.set(enc.encode(f.n), 32 + 32 * i); D[43 + 32 * i] = f.t.charCodeAt(0); D[48 + 32 * i] = f.w; D[49 + 32 * i] = f.d; }); D[hl - 1] = 13;
    fs.forEach((f, i) => { let p = hl + i * rl; D[p++] = 32;
      for (const c of fld) { let v = c.v(f, i); v = v == null ? "" : c.t === "N" ? (+v).toFixed(c.d) : String(v);
        let b = enc.encode(v); if (b.length > c.w) b = b.slice(0, c.w); const pad = new Uint8Array(c.w).fill(32);
        if (c.t === "N") pad.set(b, c.w - b.length); else pad.set(b); D.set(pad, p); p += c.w; } });
    D[D.length - 1] = 26;
    const prj = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
    return {shp:new Uint8Array(S.buffer), shx:new Uint8Array(X.buffer), dbf:D, prj:enc.encode(prj), cpg:enc.encode("UTF-8")}; }
  // a stored (uncompressed) zip
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files){ const enc = new TextEncoder(), loc = [], cen = []; let off = 0;
    for (const [name, data] of files) { const nm = enc.encode(name), c = crc32(data), h = new DataView(new ArrayBuffer(30)), ch = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true); ch.setUint32(16, c, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      loc.push(new Uint8Array(h.buffer), nm, data); cen.push(new Uint8Array(ch.buffer), nm); off += 30 + nm.length + data.length; }
    const cs = cen.reduce((s, b) => s + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob([...loc, ...cen, new Uint8Array(e.buffer)], {type:"application/zip"}); }
  const limpio = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").toLowerCase().slice(0, 40) || "capa";
  function shpZip(layers){ const files = [];
    for (const l of layers) { if (!l.fc.features.length) continue; const s = shp(l), b = limpio(l.n);
      for (const ext of ["shp", "shx", "dbf", "prj", "cpg"]) files.push([`${b}.${ext}`, s[ext]]); }
    return zip(files); }

  // ---------- Excel: a summary sheet and one sheet per layer ----------
  async function excel(layers, titulo, fuente){
    const wb = new ExcelJS.Workbook(), head = (ws, cols) => { ws.columns = cols; const h = ws.getRow(1); h.font = {bold:true, color:{argb:"FFFFFFFF"}}; h.fill = {type:"pattern", pattern:"solid", fgColor:{argb:"FFC8102E"}}; ws.views = [{state:"frozen", ySplit:1}]; };
    const r0 = wb.addWorksheet("Resumen"); head(r0, [{header:"Capa", width:34}, {header:"Elementos", width:12}, {header:"Área total (m²)", width:16}, {header:"Área total (ha)", width:14}]);
    for (const l of layers) { const a = l.fc.features.reduce((s, f) => s + areaM2(f.geometry), 0); r0.addRow([l.n, l.fc.features.length, Math.round(a), Math.round(a / 100) / 100]); }
    r0.addRow([]); r0.addRow([titulo]).font = {bold:true}; if (fuente) r0.addRow([fuente]).font = {italic:true, size:9};
    for (const l of layers) { const ks = campos(l), ws = wb.addWorksheet(limpio(l.n).slice(0, 31));
      head(ws, [{header:"N°", width:6}, ...ks.map(k => ({header:k, width:22})), {header:"Área (m²)", width:12}, {header:"Latitud", width:12}, {header:"Longitud", width:12}]);
      for (const r of rows(l)) ws.addRow([r.i, ...ks.map(k => r.p[k] ?? ""), Math.round(r.a * 10) / 10, +r.c[1].toFixed(6), +r.c[0].toFixed(6)]); }
    return new Blob([await wb.xlsx.writeBuffer()], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}); }

  return {geojson, kml, shpZip, excel, areaM2, zip};
})();
