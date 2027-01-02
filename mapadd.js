// "Elementos propios" of the shared map: reading KML / KMZ / shapefile (.zip or .shp + .dbf + .prj) / GeoJSON files, in the
// browser, into simple features; and packing those features small enough to travel inside the map's link.
// A feature is {t:"p"|"l"|"a", n:name, g:geometry, c?:colour, w?:line width, o?:fill opacity}, with geometry in [lat, lon]:
//   p: [lat, lon] · l: [[[lat, lon], …], …] (one or more lines) · a: [[[[lat, lon], …] outer ring, …holes], …] (one or more polygons).
// Shapefiles in MAGNA-SIRGAS Transverse Mercator (Origen Único EPSG:9377 and the old zones 3114–3118) are converted to
// latitude/longitude here, from the parameters in the .prj file.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const MapAdd = (() => {
  // ---------- ZIP reading (KMZ, zipped shapefiles): stored or deflated entries ----------
  async function inflate(bytes){
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  async function unzip(buf){
    const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
    let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("El archivo .zip está dañado.");
    let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true),
        xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), data = b.subarray(start, start + csize);
      if (!name.endsWith("/")) out[name] = method === 0 ? data : method === 8 ? await inflate(data) : null;
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  // ---------- KML ----------
  const llList = s => String(s || "").trim().split(/\s+/).map(t => t.split(",").map(Number)).filter(v => v.length >= 2 && isFinite(v[0]) && isFinite(v[1])).map(([x, y]) => [y, x]);
  function parseKML(text){
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("El KML no se pudo leer (XML inválido).");
    const by = (el, tag) => [...el.getElementsByTagNameNS("*", tag)];
    const out = [];
    for (const pm of by(doc, "Placemark")) {
      const name = (by(pm, "name")[0]?.textContent || "").trim();
      const pts = by(pm, "Point").map(p => llList(by(p, "coordinates")[0]?.textContent)[0]).filter(Boolean);
      const lines = by(pm, "LineString").map(l => llList(by(l, "coordinates")[0]?.textContent)).filter(l => l.length > 1);
      const polys = by(pm, "Polygon").map(pg => {
        const outer = by(pg, "outerBoundaryIs").map(o => llList(by(o, "coordinates")[0]?.textContent))[0];
        const holes = by(pg, "innerBoundaryIs").map(o => llList(by(o, "coordinates")[0]?.textContent));
        return outer && outer.length > 2 ? [outer, ...holes.filter(h => h.length > 2)] : null; }).filter(Boolean);
      for (const p of pts) out.push({t:"p", n:name, g:p});
      if (lines.length) out.push({t:"l", n:name, g:lines});
      if (polys.length) out.push({t:"a", n:name, g:polys});
    }
    return {features:out, fields:null};
  }

  // ---------- GeoJSON ----------
  function parseGeoJSON(text){
    const j = JSON.parse(text), fs = j.type === "FeatureCollection" ? j.features : j.type === "Feature" ? [j] : [{type:"Feature", geometry:j, properties:{}}];
    const sw = c => [c[1], c[0]], out = [], props = [];
    for (const f of fs) { const g = f.geometry; if (!g) continue; const pr = f.properties || {};
      const add = (t, geom) => { out.push({t, n:"", g:geom}); props.push(pr); };
      if (g.type === "Point") add("p", sw(g.coordinates));
      else if (g.type === "MultiPoint") g.coordinates.forEach(c => add("p", sw(c)));
      else if (g.type === "LineString") add("l", [g.coordinates.map(sw)]);
      else if (g.type === "MultiLineString") add("l", g.coordinates.map(l => l.map(sw)));
      else if (g.type === "Polygon") add("a", [g.coordinates.map(r => r.map(sw))]);
      else if (g.type === "MultiPolygon") add("a", g.coordinates.map(p => p.map(r => r.map(sw)))); }
    return {features:out, ...fieldsOf(props)};
  }

  // ---------- Shapefile ----------
  function parsePrj(wkt){
    if (!wkt || !/^\s*PROJCS/i.test(wkt)) return null;                       // geographic (or no .prj): already lat/lon
    if (!/Transverse_Mercator/i.test(wkt)) throw new Error("La proyección del shapefile no es Transversa de Mercator (MAGNA-SIRGAS). Expórtelo en WGS84 o MAGNA-SIRGAS.");
    const par = k => { const m = new RegExp(`PARAMETER\\[\\s*"${k}"\\s*,\\s*(-?[\\d.eE+-]+)`, "i").exec(wkt); return m ? +m[1] : 0; };
    const sph = /SPHEROID\[\s*"[^"]*"\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(wkt);
    const units = [...wkt.matchAll(/UNIT\[\s*"[^"]*"\s*,\s*([\d.eE+-]+)/gi)], unit = units[units.length - 1];   // the last UNIT is the projected one
    return {a:sph ? +sph[1] : 6378137, f:sph && +sph[2] ? 1 / +sph[2] : 1 / 298.257222101,
      lat0:par("latitude_of_origin") * Math.PI / 180, lon0:par("central_meridian") * Math.PI / 180,
      k0:par("scale_factor") || 1, fe:par("false_easting"), fn:par("false_northing"), u:unit ? +unit[1] : 1};
  }
  // Transverse Mercator, inverse (Snyder, USGS Professional Paper 1395, p. 63)
  function tmInverse(P){
    const e2 = P.f * (2 - P.f), e4 = e2 * e2, e6 = e4 * e2, ep2 = e2 / (1 - e2), a = P.a;
    const Mf = phi => a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * phi)
      + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * phi) - (35 * e6 / 3072) * Math.sin(6 * phi));
    const M0 = Mf(P.lat0), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    return (x, y) => {
      x *= P.u; y *= P.u;
      const M = M0 + (y - P.fn) / P.k0, mu = M / (a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256));
      const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
        + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
      const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1), C1 = ep2 * c * c, T1 = t * t, w = 1 - e2 * s * s;
      const N1 = a / Math.sqrt(w), R1 = a * (1 - e2) / w ** 1.5, D = (x - P.fe) / (N1 * P.k0);
      const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
        + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
      const lon = P.lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c;
      return [lat * 180 / Math.PI, lon * 180 / Math.PI];
    };
  }
  function parseDBF(buf, cpg){
    if (!buf) return [];
    const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true), fields = [];
    for (let p = 32; p < hl - 1 && b[p] !== 0x0d; p += 32) fields.push({name:new TextDecoder("latin1").decode(b.subarray(p, p + 11)).replace(/\0.*$/, "").trim(), type:String.fromCharCode(b[p + 11]), len:b[p + 16]});
    let dec; const utf = /utf-?8/i.test(cpg || "");
    try { dec = new TextDecoder(utf ? "utf-8" : "utf-8", {fatal:!utf}); dec.decode(b.subarray(hl, Math.min(b.length, hl + rl * Math.min(n, 200)))); }
    catch { dec = new TextDecoder("windows-1252"); }
    const rows = [];
    for (let i = 0, p = hl; i < n; i++, p += rl) { const r = {}; let q = p + 1;
      for (const f of fields) { let v = dec.decode(b.subarray(q, q + f.len)).trim(); q += f.len; if (f.type === "N" || f.type === "F") v = v === "" ? null : +v; r[f.name] = v; }
      rows.push(r); }
    return rows;
  }
  const ringArea = r => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][1] - r[i][1]) * (r[j][0] + r[i][0]); return s / 2; };
  function parseSHP(buf, dbf, prj, cpg){
    const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
    if (dv.getInt32(0) !== 9994) throw new Error("El archivo .shp no es un shapefile válido.");
    const P = parsePrj(prj), inv = P ? tmInverse(P) : (x, y) => [y, x];
    const rows = parseDBF(dbf, cpg), out = [], props = [];
    let p = 100, idx = 0, projected = false;
    while (p + 8 <= dv.byteLength) {
      const len = dv.getInt32(p + 4) * 2, s = p + 8; p = s + len;
      if (s + 4 > dv.byteLength) break;
      const type = dv.getInt32(s, true) % 10, pr = rows[idx++] || {};   // 1/11/21 point, 3/13/23 line, 5/15/25 polygon, 8/18/28 multipoint
      const pt = o => { const x = dv.getFloat64(o, true), y = dv.getFloat64(o + 8, true); if (Math.abs(x) > 400 || Math.abs(y) > 400) projected = true; return inv(x, y); };
      if (type === 1) { out.push({t:"p", n:"", g:pt(s + 4)}); props.push(pr); }
      else if (type === 8) { const np = dv.getInt32(s + 36, true); for (let i = 0; i < np; i++) { out.push({t:"p", n:"", g:pt(s + 40 + i * 16)}); props.push(pr); } }
      else if (type === 3 || type === 5) {
        const nparts = dv.getInt32(s + 36, true), np = dv.getInt32(s + 40, true), parts = [];
        for (let i = 0; i < nparts; i++) parts.push(dv.getInt32(s + 44 + i * 4, true));
        const base = s + 44 + nparts * 4, paths = parts.map((st, i) => { const en = i + 1 < nparts ? parts[i + 1] : np, r = [];
          for (let k = st; k < en; k++) r.push(pt(base + k * 16)); return r; });
        if (type === 3) out.push({t:"l", n:"", g:paths.filter(l => l.length > 1)});
        else { // outer rings run clockwise in a shapefile; counter-clockwise ones are holes of the polygon before them
          const polys = []; for (const r of paths) { if (r.length < 3) continue; if (ringArea(r) <= 0 || !polys.length) polys.push([r]); else polys[polys.length - 1].push(r); }
          out.push({t:"a", n:"", g:polys}); }
        props.push(pr);
      }
    }
    if (projected && !P) throw new Error("El shapefile tiene coordenadas proyectadas pero falta el archivo .prj. Inclúyalo en el .zip.");
    return {features:out, ...fieldsOf(props)};
  }
  // which attribute names the features: a field called like a name, else the first text field
  function fieldsOf(props){
    const keys = [...new Set(props.flatMap(p => Object.keys(p)))];
    const txt = keys.filter(k => props.some(p => typeof p[k] === "string" && p[k]));
    const pick = txt.find(k => /^(nombre|nom_?ver|nombre_?ver|vereda|name|nom|label|etiqueta|titulo)$/i.test(k)) || txt.find(k => /nomb|name/i.test(k)) || txt[0] || null;
    return {fields:keys, props, nameField:pick};
  }
  const setNames = (r, field) => { r.features.forEach((f, i) => { const v = field ? r.props?.[i]?.[field] : null; f.n = v == null ? f.n : String(v).trim(); }); return r; };

  // one or several chosen files → {name, features, fields, props, nameField}
  async function readFiles(files){
    files = [...files]; const by = ext => files.find(f => f.name.toLowerCase().endsWith(ext));
    const txt = f => f.text(), bin = f => f.arrayBuffer();
    const one = files[0], base = one.name.replace(/\.[^.]+$/, "");
    if (by(".kml")) { const f = by(".kml"); return {name:f.name.replace(/\.kml$/i, ""), ...parseKML(await txt(f))}; }
    if (by(".geojson") || by(".json")) { const f = by(".geojson") || by(".json"); const r = parseGeoJSON(await txt(f)); return setNames({name:f.name.replace(/\.(geo)?json$/i, ""), ...r}, r.nameField); }
    if (by(".kmz")) { const f = by(".kmz"), z = await unzip(await bin(f)); const k = Object.keys(z).find(n => /\.kml$/i.test(n));
      if (!k) throw new Error("El KMZ no contiene un archivo .kml."); return {name:f.name.replace(/\.kmz$/i, ""), ...parseKML(new TextDecoder().decode(z[k]))}; }
    if (by(".zip")) { const f = by(".zip"), z = await unzip(await bin(f)); const shp = Object.keys(z).find(n => /\.shp$/i.test(n) && !n.startsWith("__MACOSX"));
      if (!shp) { const k = Object.keys(z).find(n => /\.km[lz]$/i.test(n)); if (k && /\.kml$/i.test(k)) return {name:f.name.replace(/\.zip$/i, ""), ...parseKML(new TextDecoder().decode(z[k]))};
        throw new Error("El .zip no contiene un shapefile (.shp)."); }
      const stem = shp.replace(/\.shp$/i, ""), get = ext => z[Object.keys(z).find(n => n.toLowerCase() === (stem + ext).toLowerCase())];
      const r = parseSHP(get(".shp"), get(".dbf"), get(".prj") && new TextDecoder().decode(get(".prj")), get(".cpg") && new TextDecoder().decode(get(".cpg")));
      return setNames({name:stem.split("/").pop(), ...r}, r.nameField); }
    if (by(".shp")) { const r = parseSHP(await bin(by(".shp")), by(".dbf") && await bin(by(".dbf")), by(".prj") && await txt(by(".prj")), by(".cpg") && await txt(by(".cpg")));
      return setNames({name:by(".shp").name.replace(/\.shp$/i, ""), ...r}, r.nameField); }
    throw new Error(`No se reconoce «${one.name}». Use KML, KMZ, GeoJSON o un shapefile (.zip con .shp, .dbf y .prj).`);
  }

  // ---------- simplify (Douglas–Peucker, in degrees) and pack for the link ----------
  function dp(pts, tol){
    if (pts.length < 3 || !tol) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]], t2 = tol * tol;
    while (st.length) { const [i, j] = st.pop(); const [ay, ax] = pts[i], [by_, bx] = pts[j], dx = bx - ax, dy = by_ - ay, L2 = dx * dx + dy * dy; let m = -1, md = t2;
      for (let k = i + 1; k < j; k++) { const [py, px] = pts[k]; let u = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; u = Math.max(0, Math.min(1, u));
        const ex = ax + u * dx - px, ey = ay + u * dy - py, d = ex * ex + ey * ey; if (d > md) { md = d; m = k; } }
      if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); } }
    return pts.filter((_, k) => keep[k]);
  }
  const Q = 1e5, q = v => Math.round(v * Q);
  const packPath = (pts, tol) => { const s = dp(pts, tol), o = []; let y = 0, x = 0; for (const [la, lo] of s) { const Y = q(la), X = q(lo); if (o.length && Y === y && X === x) continue; o.push(Y - y, X - x); y = Y; x = X; } return o; };
  const unpackPath = a => { const o = []; let y = 0, x = 0; for (let i = 0; i + 1 < a.length; i += 2) { y += a[i]; x += a[i + 1]; o.push([y / Q, x / Q]); } return o; };
  // k: a point that is only a text ("t") or a line that ends in an arrow ("f"); older readers show them as a point and a line
  const T = {p:0, l:1, a:2}, TI = ["p", "l", "a"];
  function packFeature(f, tol){
    const g = f.t === "p" ? [q(f.g[0]), q(f.g[1])] : f.t === "l" ? f.g.map(l => packPath(l, tol)).filter(l => l.length > 2)
      : f.g.map(p => p.map(r => packPath(r, tol)).filter(r => r.length > 4)).filter(p => p.length);
    const o = [T[f.t], f.n || "", g]; if (f.c || f.w != null || f.o != null || f.k) o.push(f.c || "", f.w ?? "", f.o ?? ""); if (f.k) o.push(f.k); return o;
  }
  function unpackFeature(a){
    const t = TI[a[0]], g = t === "p" ? [a[2][0] / Q, a[2][1] / Q] : t === "l" ? a[2].map(unpackPath) : a[2].map(p => p.map(unpackPath));
    const f = {t, n:a[1] || "", g}; if (a[3]) f.c = a[3]; if (a[4] !== "" && a[4] != null) f.w = +a[4]; if (a[5] !== "" && a[5] != null) f.o = +a[5]; if (a[6] === "t" && t === "p" || a[6] === "f" && t === "l") f.k = a[6]; return f;
  }
  // groups: [{n, s:{c, w, o}, lb, f:[features]}] → compact arrays; tol in degrees (imports are simplified, drawn shapes are not)
  const pack = (groups, tol = 0) => groups.map(gr => [gr.n, [gr.s.c, gr.s.w, gr.s.o], gr.lb ? 1 : 0, gr.f.map(f => packFeature(f, gr.drawn ? 0 : tol)), gr.drawn ? 1 : 0]);
  const unpack = arr => (arr || []).map(([n, s, lb, f, drawn]) => ({n, s:{c:s[0], w:+s[1], o:+s[2]}, lb:!!lb, drawn:!!drawn, f:f.map(unpackFeature).filter(x => x.t === "p" || x.g.length)}));
  return {readFiles, unzip, setNames, pack, unpack, tmInverse, parsePrj};
})();
