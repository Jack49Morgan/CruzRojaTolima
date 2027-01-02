// 📊 Análisis espacial (analisis.html): pick an area (drawn, municipio/vereda, around an event or a point, a file) and
// see what is inside: buildings (Google Open Buildings, gaps filled with Microsoft and OSM via Overture Maps), estimated population (GHS-POP 2025 spread over roofs),
// places from OpenStreetMap, roads, historical landslides (SGC SIMMA) and SAT events.
// Data: data/analisis/ (tools/analisis_datos.py). When supabase/analisis.sql is installed and loaded, building counts
// come from PostGIS (rpc analisis_area); otherwise they are computed here in the browser from the same tiles.
// Access: only accounts in public.analistas (puede_analizar()); for now, only Jack.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const fmt = n => Math.round(n).toLocaleString("es-CO");
const fmt1 = n => (Math.round(n * 10) / 10).toLocaleString("es-CO");
const D = "data/analisis/";

const CAT = {
  educacion:["Escuelas y colegios", "🏫", "#1565c0"], salud:["Hospitales y centros de salud", "🏥", "#c8102e"],
  farmacia:["Farmacias", "💊", "#ad1457"], policia:["Policía", "👮", "#283593"], bomberos:["Bomberos", "🚒", "#d84315"],
  helipuerto:["Helipuertos", "🚁", "#00695c"], aerodromo:["Aeródromos", "✈️", "#00838f"],
  alcaldia:["Alcaldías y entidades", "🏛️", "#4e342e"], comunitario:["Salones comunales y refugios", "🏘️", "#6a1b9a"],
  culto:["Iglesias", "⛪", "#795548"], mercado:["Plazas de mercado", "🧺", "#f57f17"], combustible:["Estaciones de combustible", "⛽", "#e65100"],
  agua:["Acueducto y agua", "💧", "#0277bd"], telecom:["Antenas", "📡", "#546e7a"], industria:["Pozos, tanques e industria", "🏭", "#616161"],
  alojamiento:["Hoteles", "🛏️", "#5d4037"], banco:["Bancos", "🏦", "#2e7d32"], transporte:["Terminales", "🚌", "#37474f"],
  carcel:["Cárceles", "🔒", "#424242"], poblado:["Centros poblados", "📍", "#0b2a5b"],
};
const CAT_ON = new Set(["educacion", "salud", "policia", "bomberos", "helipuerto"]);
const VIA_N = ["Primaria", "Secundaria", "Terciaria o veredal", "Camino o trocha"];
const VIA_C = ["#d50000", "#ff8f00", "#7b4a2a", "#a1887f"];
const MM_COL = {"Deslizamiento":"#8d5524", "Caida":"#e0a100", "Flujo":"#00897b", "Reptación":"#7cb342"};
const EST_COL = {activo:"#c8102e", controlado:"#f39c12", cerrado:"#8a8f94"};

const S = {lim:null, res:null, osm:null, vias:null, tiles:new Map(), tileSet:null, eventos:[], motor:"navegador",
  zona:null, result:null, tool:null, draw:null, catOn:new Set(CAT_ON)};

// ---------- geometry ----------
// A zone is {polys:[[outer, ...holes]], label}; rings are [[lat, lon], …] (Leaflet order).
function decPoly(s){ const out = []; let i = 0, x = 0, y = 0;
  const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { y += nx(); x += nx(); out.push([y / 1e4, x / 1e4]); } return out; }
const gjToPolys = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p.map(r => r.map(([x, y]) => [y, x])));
const polysToGj = ps => ({type:"MultiPolygon", coordinates:ps.map(p => p.map(r => { const c = r.map(([a, b]) => [b, a]); if (c.length && (c[0][0] !== c.at(-1)[0] || c[0][1] !== c.at(-1)[1])) c.push(c[0]); return c; }))});
function inRing(lat, lon, r){ let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [yi, xi] = r[i], [yj, xj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins; }
  return ins; }
const inPoly = (lat, lon, p) => inRing(lat, lon, p[0]) && !p.slice(1).some(h => inRing(lat, lon, h));
function zoneBox(z){ let s = 90, w = 180, n = -90, e = -180;
  for (const p of z.polys) for (const [la, lo] of p[0]) { if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > e) e = lo; }
  return {s, w, n, e}; }
function makeTest(z){ const b = zoneBox(z), boxes = z.polys.map(p => { const q = zoneBox({polys:[p]}); return q; });
  const f = (lat, lon) => { if (lat < b.s || lat > b.n || lon < b.w || lon > b.e) return false;
    for (let k = 0; k < z.polys.length; k++) { const q = boxes[k]; if (lat < q.s || lat > q.n || lon < q.w || lon > q.e) continue; if (inPoly(lat, lon, z.polys[k])) return true; }
    return false; };
  f.box = b; return f; }
function ringArea(r){ // m², local equirectangular
  if (r.length < 3) return 0; const la0 = r[0][0] * Math.PI / 180, kx = 111320 * Math.cos(la0), ky = 110574; let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][1] * kx) * (r[i][0] * ky) - (r[i][1] * kx) * (r[j][0] * ky);
  return Math.abs(a / 2); }
const zoneArea = z => z.polys.reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);
function dist(a, b){ const R = 6371000, r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function circle(c, m, n = 72){ const r = [], ky = 110574, kx = 111320 * Math.cos(c[0] * Math.PI / 180);
  for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; r.push([c[0] + m * Math.sin(a) / ky, c[1] + m * Math.cos(a) / kx]); } return r; }
function centroid(z){ let A = 0, y = 0, x = 0; const r = z.polys[0][0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const f = r[j][1] * r[i][0] - r[i][1] * r[j][0]; A += f; x += (r[j][1] + r[i][1]) * f; y += (r[j][0] + r[i][0]) * f; }
  return A ? [y / (3 * A), x / (3 * A)] : r[0]; }
const fmtDist = m => m < 1000 ? `${Math.round(m)} m` : `${fmt1(m / 1000)} km`;
const fmtArea = m2 => m2 < 1e6 ? `${fmt(m2 / 1e4 < 10 ? m2 : m2 / 1e4)} ${m2 / 1e4 < 10 ? "m²" : "ha"}` : `${fmt1(m2 / 1e6)} km²`;

// ---------- data ----------
const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ": " + r.status); return r.json(); };
const TILE_OK = new Map();   // tiles already loaded, for finding the building under a tap
async function tile(key){
  if (S.tiles.has(key)) return S.tiles.get(key);
  const p = getJSON(`${D}edif/${key}.json`).then(d => { const [i, j] = key.split("_").map(Number);
    const bs = d.b.map(b => ({lat:(i * 50000 + b[0]) / 1e6, lon:(j * 50000 + b[1]) / 1e6, a:b[2], p:b[3] / 10, m:b[4], v:b[5], r:b[6], f:b[7] || 0})); TILE_OK.set(key, bs); return bs; })
    .catch(e => { S.tiles.delete(key); throw e; });
  S.tiles.set(key, p); return p; }
function ringOf(b){ const out = []; let x = Math.round(b.lon * 1e6), y = Math.round(b.lat * 1e6);
  for (let k = 0; k < b.r.length; k += 2) { x += b.r[k]; y += b.r[k + 1]; out.push([y / 1e6, x / 1e6]); } return out; }
const tileKeys = b => { const out = []; for (let i = Math.floor(b.s * 20); i <= Math.floor(b.n * 20); i++) for (let j = Math.floor(b.w * 20); j <= Math.floor(b.e * 20); j++) { const k = `${i}_${j}`; if (S.tileSet.has(k)) out.push(k); } return out; };
let VIAS_P = null;
const vias = () => VIAS_P ||= getJSON("data/vias-tolima.json").then(d => (S.vias = d.v.map(r => { const a = r[6], pts = []; let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; pts.push([y / 1e5, x / 1e5]); } return {c:r[0], n:r[1], pts}; }))).catch(() => (S.vias = []));
const munName = i => S.lim.mun[i]?.[0] || "";
const verName = i => i >= 0 ? S.lim.v[i][1] : "";

// ---------- engine ----------
async function analizar(z){
  const t0 = performance.now(), test = makeTest(z), area = zoneArea(z);
  const out = {zona:z, area, edif:{n:0, a:0, p:0}, fu:null, unid:new Map(), lug:[], ev:[], mm:[], vias:[0, 0, 0, 0], lista:null, aprox:false, motor:"navegador"};
  const keys = tileKeys(test.box);
  const big = keys.length > 140;
  // buildings: PostGIS when it is there and loaded, else the tiles here
  let pg = null;
  if (S.motor === "postgis") try {
    const {data, error} = await IncStore.client.rpc("analisis_area", {zona:polysToGj(z.polys)}); if (error) throw error;
    if (data?.edificios?.n || !keys.length) pg = data;
  } catch (e) { console.warn("PostGIS", e); }
  if (pg) {
    out.motor = "postgis"; out.edif = {n:pg.edificios.n, a:pg.edificios.area, p:pg.edificios.pob};
    for (const u of pg.unidades) out.unid.set((u.vereda || "Cabecera y centros poblados") + "|" + u.mun, {v:u.vereda || "Cabecera y centros poblados", m:u.mun, n:u.n, p:u.pob});
  } else if (z.unidad && (z.unidad.t === "m" || z.unidad.t === "v") && big) {           // a whole big municipio: its exact totals, no per-building pass
    const t = z.unidad.t === "m" ? S.res.tm[z.unidad.i] : S.res.tv[z.unidad.i];
    out.edif = {n:t[0], a:t[1], p:t[2]};
    if (z.unidad.t === "m") S.lim.v.forEach((f, vi) => { const mn = S.lim.vm[f[0]]; if (normMun(mn) === normMun(munName(z.unidad.i)) && S.res.tv[vi][0]) out.unid.set(vi, {v:f[1], m:munName(z.unidad.i), n:S.res.tv[vi][0], p:S.res.tv[vi][2]}); });
    const tv = [...out.unid.values()].reduce((s, u) => [s[0] + u.n, s[1] + u.p], [0, 0]);
    if (t[0] - tv[0] > 0) out.unid.set(-1, {v:"Cabecera y centros poblados", m:munName(z.unidad.i), n:t[0] - tv[0], p:t[2] - tv[1]});
  } else if (big) {                       // a very large drawn area: 1 km grid of the summary (approximate)
    out.aprox = true;
    for (const [i, j, n, a, p] of S.res.c) if (test((i + .5) / 100, (j + .5) / 100)) { out.edif.n += n; out.edif.a += a; out.edif.p += p; }
  } else {
    out.lista = []; out.fu = [0, 0, 0, 0];
    for (const bs of await Promise.all(keys.map(tile))) for (const b of bs) if (test(b.lat, b.lon)) {
      out.edif.n++; out.fu[b.f]++; out.edif.a += b.a; out.edif.p += b.p; out.lista.push(b);
      const k = b.v >= 0 ? b.v : -1 - b.m, u = out.unid.get(k);
      if (u) { u.n++; u.p += b.p; } else out.unid.set(k, {v:b.v >= 0 ? verName(b.v) : "Cabecera y centros poblados", m:munName(b.m), n:1, p:b.p});
    }
  }
  out.lug = S.osm.p.filter(p => test(p[0], p[1]));
  out.mm = S.lim.mm.filter(p => test(p[0], p[1]));
  out.ev = S.eventos.filter(e => Array.isArray(e.punto) && test(e.punto[0], e.punto[1]));
  await vias();
  for (const v of S.vias) for (let k = 1; k < v.pts.length; k++) { const a = v.pts[k - 1], b = v.pts[k];
    if (test((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) out.vias[v.c] += dist(a, b); }
  await Promise.all([analizarAbiertos(z, test, out), analizarMivuc(z, test, out), analizarCEM(z, test, out)]);
  await analizarAgua(z, test, out);
  const c = centroid(z);
  out.ms = Math.round(performance.now() - t0);
  return out; }
const FU_N = ["Google", "Microsoft", "OpenStreetMap", "Esri"];
const fuEdif = r => r.fu && (r.fu[1] + r.fu[2] + r.fu[3]) ? `Google ${fmt(r.fu[0])} · Microsoft ${fmt(r.fu[1])} · OSM ${fmt(r.fu[2])}` : "Google · Microsoft · OpenStreetMap";
const fechaEv = e => e.fecha ? IncUtil.fechaEv(e) : String(e.creado || "").slice(0, 10).split("-").reverse().join("/");
const normMun = s => ({"san sebastián de mariquita":"mariquita", "armero":"armero (guayabal)"}[String(s).toLowerCase()] || String(s).toLowerCase());

// ---------- map ----------
const map = L.map("map", {zoomControl:true, preferCanvas:true, zoomSnap:1}).setView([4.05, -75.25], 8);
// Base maps (same as before: Esri and OpenStreetMap), shared by the 2D map and the 3D view (as raster tiles).
const OSM_A = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const STYLES = [
  {n:"Topográfico", t:ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:19},
  {n:"Satélite", t:ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", a:"Imagen: Esri, Maxar", z:19},
  {n:"Calles (OSM)", t:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", a:OSM_A, z:19},
  {n:"Claro", t:ESRI + "Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:16},
  // 📷 ortofotos de la Alcaldía de Ibagué (mivuc.js): en 2D urbana + rural sobre la imagen de Esri; en 3D solo la urbana (la rural no tiene CORS)
  {n:"Ortofoto Ibagué", t:ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", a:"Imagen: Esri, Maxar", z:19, orto:true},
  // the IGAC's own maps (mapas-igac.js)
  ...MapasIGAC.MAPAS.map(q => ({n:q.n, igac:q.id})),
];
const BASES = Object.fromEntries(STYLES.map(st => { if (st.igac) return [st.n, MapasIGAC.leaflet(st.igac, {max:19})]; const t = L.tileLayer(st.t, {maxZoom:st.orto ? 21 : 19, maxNativeZoom:st.z, attribution:st.a});
  return [st.n, st.orto && typeof MIVUC !== "undefined" ? MIVUC.ortoLeaflet(L, t, 21) : t]; }));
let styleN = "Calles (OSM)";
// the orthophoto base is still in trial: only accounts with "Ortofotos" in 🔑 Permisos see it, even among the analistas
let JACK = false;
const stylesVis = () => STYLES.filter(st => !st.orto || JACK);
let base = BASES[styleN].addTo(map);
map.attributionControl.setPrefix(false);
map.createPane("unid").style.zIndex = 380; map.createPane("edif").style.zIndex = 390; map.createPane("zona").style.zIndex = 420;
const rEdif = L.canvas({pane:"edif", padding:.3}), rPts = L.canvas({padding:.3});
const G = {zona:L.layerGroup().addTo(map), sel:L.layerGroup().addTo(map), draw:L.layerGroup().addTo(map)};
const LAY = {
  edif:{n:"Edificaciones", d:"Google, Microsoft y OpenStreetMap · desde zoom 15 (o dentro del área recortada desde zoom 13)", e:"🏠", on:true, g:L.layerGroup()},
  cat:{n:"Construcciones del catastro", d:"Ibagué: Alcaldía (MIVUC); otros municipios: IGAC · color según los pisos · desde zoom 16 (o dentro del área recortada)", e:"🏛️", on:false, g:L.layerGroup()},
  lug:{n:"Lugares", d:"OpenStreetMap · desde zoom 12", e:"🏫", on:true, g:L.layerGroup()},
  ev:{n:"Eventos", d:"Base de datos del SAT (Postgres)", e:"🚨", on:true, g:L.layerGroup()},
  mun:{n:"Municipios", d:"DANE", e:"🗺️", on:true, g:L.layerGroup()},
  ver:{n:"Veredas", d:"DANE 2024 · se ven desde zoom 11", e:"🌾", on:false, g:L.layerGroup()},
  mm:{n:"Movimientos en masa", d:"SGC · inventario SIMMA", e:"⛰️", on:false, g:L.layerGroup()},
  via:{n:"Vías", d:"OpenStreetMap · desde zoom 10", e:"🛣️", on:false, g:L.layerGroup()},
  col:{n:"Sedes educativas", d:"MinEducación · solo las de ubicación exacta", e:"🏫", on:false, g:L.layerGroup()},
  sal:{n:"Salud", d:"REPS · Minsalud · solo los de ubicación exacta", e:"🏥", on:false, g:L.layerGroup()},
  cob:{n:"Cobertura del suelo", d:"ESA WorldCover 10 m · celdas de 1 km²", e:"🌳", on:false, g:L.layerGroup()},
  zppa:{n:"Protección producción de alimentos", d:"UPRA · ZPPA", e:"🛡️", on:false, g:L.layerGroup()},
};
Object.assign(LAY, agLayers());   // 💧 Agua (Cortolima) and 🌡️ El Niño: analisis-agua.js
Object.assign(LAY, geoLayers());  // ⛏ Mapa geológico and the cut of the relief in 3D: analisis-geologia.js
Object.assign(LAY, mvLayers());   // 🏙️ Ibagué (Alcaldía, MIVUC): analisis-mivuc.js
for (const k in LAY) if (LAY[k].on) LAY[k].g.addTo(map);
const b3 = L.control({position:"topleft"});
b3.onAdd = () => { const d = L.DomUtil.create("button", "btn3d"); d.type = "button"; d.textContent = "3D"; d.title = "Ver en 3D (relieve y edificaciones)"; L.DomEvent.disableClickPropagation(d); d.onclick = abrir3D; return d; };
b3.addTo(map);
const bg = L.control({position:"topleft"});
bg.onAdd = () => { const d = L.DomUtil.create("button", "btn3d"); d.type = "button"; d.textContent = "⛏"; d.title = "Geología en 3D: el mapa geológico y el corte del relieve"; d.setAttribute("aria-label", d.title); L.DomEvent.disableClickPropagation(d); d.onclick = () => abrirGeo(); return d; };
bg.addTo(map);
CapasTablero.control(map, {clave:"analisis", sin:["mun", "ver", "mm", "ev"], tocar:() => !S.draw});   // (those four are already layers of this page)
const leg = L.control({position:"bottomright"});
leg.onAdd = () => { const d = L.DomUtil.create("div", "legend"); d.id = "leg"; return d; };
leg.addTo(map);

// buildings: outlines from zoom 15 (inside the analysed area in red); nothing further out.
// ✂️ Recorte (🏠 menu): with an area chosen, only the buildings inside it are drawn, and from zoom 13 (fewer to draw, faster).
const EDIF = {recorte:false};
const recorteOn = () => EDIF.recorte && !!S.zona;
const shown = new Map(); let edifTimer = 0;
async function drawEdif(){
  const g = LAY.edif.g; if (!map.hasLayer(g) || !S.res) return;
  const rec = recorteOn();
  if (map.getZoom() < (rec ? 13 : 15)) { for (const [, l] of shown) g.removeLayer(l); shown.clear(); legend(); return; }
  const b = map.getBounds(), vb = {s:b.getSouth(), n:b.getNorth(), w:b.getWest(), e:b.getEast()};
  const test = S.zona ? makeTest(S.zona) : null;
  // with the cut: the tiles of the area that are in view (all of them when the area is small)
  const keys = rec ? tileKeys(zoneBox(S.zona)).filter(k => { const [i, j] = k.split("_").map(Number); return (i + 1) / 20 > vb.s && i / 20 < vb.n && (j + 1) / 20 > vb.w && j / 20 < vb.e; }).slice(0, 60)
    : tileKeys(vb).slice(0, 30);
  for (const [k, l] of shown) if (!keys.includes(k)) { g.removeLayer(l); shown.delete(k); }
  for (const k of keys) { if (shown.has(k)) continue; const lg = L.layerGroup(); shown.set(k, lg); g.addLayer(lg);
    tile(k).then(bs => { if (shown.get(k) !== lg) return;
      for (const b of bs) { const ins = test && test(b.lat, b.lon); if (rec && !ins) continue;
        L.polygon(ringOf(b), {renderer:rEdif, weight:ins ? 1 : .6, dashArray:b.f ? "3 2" : null, color:ins ? "#8a0b20" : "#0b2a5b", fillColor:ins ? "#e53950" : "#3a6db5", fillOpacity:ins ? .75 : .45, interactive:false}).addTo(lg); } })
      .catch(() => {}); }
  legend(); }
// 🏛️ Ibagué: constructions of the Alcaldía's catastro in 2D, coloured by floors (every floor polygon is drawn from the ground floor up,
// so what shows on top is the highest floor at that spot). Tap: its floors and predial code.
const PISO_COL = [[1, "#ffe0b2"], [2, "#ffb74d"], [3, "#fb8c00"], [4, "#e64a19"], [6, "#c2185b"], [10, "#6a1b9a"]];
const pisoCol = p => { let c = PISO_COL[0][1]; for (const [k, v] of PISO_COL) if (p >= k) c = v; return c; };
const CAT2D = {fs:[], key:"", seq:0, timer:0, msg:"",
  redraw(){ clearTimeout(this.timer); this.timer = setTimeout(() => this.draw(), 300); },
  async draw(){ const g = LAY.cat.g;
    if (!map.hasLayer(g) || typeof MIVUC === "undefined") { g.clearLayers(); this.fs = []; this.key = ""; return; }
    const rec = recorteOn(); let bx;
    if (rec) bx = zoneBox(S.zona);
    else { if (map.getZoom() < 16) { g.clearLayers(); this.fs = []; this.key = ""; this.msg = "Acérquese (zoom 16) o recorte un área para ver el catastro"; legend(); return; }
      const v = map.getBounds().pad(.15); bx = {s:v.getSouth(), n:v.getNorth(), w:v.getWest(), e:v.getEast()}; }
    const hayI = await CatIGAC.indice().then(() => CatIGAC.cubre(bx), () => false), hayM = MIVUC.cubre(bx);
    if (!hayI && !hayM) { g.clearLayers(); this.fs = []; this.key = ""; this.msg = "El catastro no tiene construcciones aquí"; legend(); return; }
    const key = [bx.s, bx.w, bx.n, bx.e].map(x => x.toFixed(4)).join(",") + (rec ? "r" : "");
    if (key === this.key) return; this.key = key;
    const id = ++this.seq; this.msg = "Cargando el catastro…"; legend();
    let r; const caja = {w:bx.w, e:bx.e, s:bx.s, n:bx.n};
    try { const [a, b] = await Promise.all([hayM ? MIVUC.pisos(caja, {max:rec ? 80000 : 40000}) : null, hayI ? CatIGAC.construcciones(caja, {max:rec ? 40000 : 20000}) : null]);
      for (const f of b?.f || []) f.ig = 1; r = {f:[...(a?.f || []), ...(b?.f || [])], parcial:!!(a?.parcial || b?.parcial)}; } catch (e) { if (id === this.seq) { this.msg = "No se pudo leer el catastro: " + e.message; this.key = ""; legend(); } return; }
    if (id !== this.seq) return;
    const test = rec ? makeTest(S.zona) : null;
    this.fs = r.f.filter(f => !test || test(f.ring[0][1], f.ring[0][0])).sort((a, b) => a.p - b.p);
    g.clearLayers();
    const rc = this.rc ||= L.canvas({pane:"edif", padding:.3});
    for (const f of this.fs) L.polygon(f.ring.map(([x, y]) => [y, x]), {renderer:rc, weight:.5, color:"#5d4037", fillColor:pisoCol(f.p), fillOpacity:.85, interactive:false}).addTo(g);
    this.msg = r.parcial ? "Área grande: solo el centro (acérquese o recorte un área más pequeña)" : ""; legend(); },
  tap(ll){ if (!map.hasLayer(LAY.cat.g) || !this.fs.length) return false;
    const [la, lo] = ll, ins = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    const hit = this.fs.filter(f => ins(lo, la, f.ring)); if (!hit.length) return false;
    const top = Math.max(...hit.map(f => f.p)), ig = hit.find(f => f.ig && f.p === top);
    if (ig) { abrirPop(ll, popCard("🏛️ Construcción (catastro)", "IGAC, Base Catastral Pública", [popRow("Pisos", fmt(top)), popRow("Construcción", esc(ig.letra || "")), popRow("Código predial", `<span style="font-size:10px">${esc(ig.cod || "")}</span>`)], "Fuente: " + CatIGAC.FUENTE)); return true; }
    abrirPop(ll, popCard("🏛️ Construcción (catastro)", "Observatorio Catastral de Ibagué", [popRow("Pisos", fmt(top)), `<div class="pc-cod"></div>`], "Fuente: Alcaldía de Ibagué, MIVUC"));
    MIVUC.enPunto(lo, la).then(c => { const el = document.querySelector(".leaflet-popup .pc-cod"); if (el && c) el.outerHTML = popRow("Construcción", esc(c.letra || "")) + popRow("Código predial", `<span style="font-size:10px">${esc(c.codigo || "")}</span>`) + (c.ph ? popRow("Tipo", "Propiedad horizontal (edificio)") : ""); }).catch(() => {});
    return true; } };
// 🏠 Edificaciones: one button on the map for the building layers (Google/Microsoft/OSM and the catastro) and the ✂️ cut
const be = L.control({position:"topleft"});
be.onAdd = () => { const d = L.DomUtil.create("div", "edifctl"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
  d.innerHTML = `<button type="button" class="btn3d" title="Edificaciones: fuentes y recorte">🏠</button><div class="edifp" hidden></div>`;
  d.firstChild.onclick = () => { const p = d.querySelector(".edifp"); p.hidden = !p.hidden; if (!p.hidden) edifPanel(); }; return d; };
be.addTo(map);
function edifPanel(){ const p = $(".edifp"); if (!p || p.hidden) return;
  const z = S.zona;
  p.innerHTML = `<b>🏠 Edificaciones</b>
    <label><input type="checkbox" data-ef="edif"${map.hasLayer(LAY.edif.g) ? " checked" : ""}> Google, Microsoft y OpenStreetMap <small>techos vistos desde el satélite</small></label>
    <label><input type="checkbox" data-ef="cat"${map.hasLayer(LAY.cat.g) ? " checked" : ""}> 🏛️ Catastro <small>construcciones con sus pisos: Ibagué (Alcaldía) y otros municipios (IGAC)</small></label>
    <label${z ? "" : ' class="off"'}><input type="checkbox" data-ef="rec"${EDIF.recorte ? " checked" : ""}${z ? "" : " disabled"}> ✂️ Solo dentro del área <small>${z ? esc(z.label) + ": menos edificaciones, más rápido" : "elija primero un área (municipio, vereda, barrio, dibujo…)"}</small></label>
    <button type="button" class="btn sm navy" data-ef3>🧊 Ver en 3D</button>`;
  p.querySelectorAll("[data-ef]").forEach(i => i.onchange = () => { const k = i.dataset.ef;
    if (k === "rec") { EDIF.recorte = i.checked; redrawEdif(); CAT2D.key = ""; CAT2D.redraw(); return; }
    if (i.checked) LAY[k].g.addTo(map); else map.removeLayer(LAY[k].g);
    const cb = $(`#layers input[data-l="${k}"]`); if (cb) cb.checked = i.checked;
    if (k === "edif") redrawEdif(); else { CAT2D.key = ""; CAT2D.draw(); } legend(); });
  p.querySelector("[data-ef3]").onclick = abrir3D; }
const popEdif = (b, ins) => popCard("🏠 Edificación", ins ? "Dentro del área analizada" : "", [popRow("Área del techo", `${fmt(b.a)} m²`),
  popRow("Altura estimada (3D)", `${fmt1(altura(b.a))} m`), popRow("Personas estimadas", fmt1(b.p)), popRow("Municipio", esc(munName(b.m))),
  popRow("Vereda", esc(b.v >= 0 ? verName(b.v) : "Cabecera o centro poblado")), popRow("Coordenadas", `${b.lat.toFixed(6)}, ${b.lon.toFixed(6)}`)],
  `Fuente: ${["Google Open Buildings", "Microsoft (vía Overture Maps)", "OpenStreetMap (vía Overture Maps)", "Esri (vía Overture Maps)"][b.f || 0]} · personas: GHS-POP 2025, repartidas por área de techo`);
const redrawEdif = () => { for (const [, l] of shown) LAY.edif.g.removeLayer(l); shown.clear(); drawEdif(); };
let lugZ = null;
map.on("moveend zoomend", mvRedibujar);
map.on("moveend zoomend", () => CAT2D.redraw());
map.on("moveend zoomend", () => { clearTimeout(edifTimer); edifTimer = setTimeout(() => { drawEdif(); drawVer(); drawVias(); const z = map.getZoom() >= 12; if (z !== lugZ) { lugZ = z; drawLug(); } }, 120); });
function legend(){ const d = $("#leg"); if (!d) return; const rows = [];
  if (map.hasLayer(LAY.edif.g)) if (map.getZoom() >= 15) rows.push(`<b>Edificaciones</b><div class="r"><i style="background:#3a6db5"></i>Techo (Google)</div><div class="r"><i style="background:#6b8fc9;outline:1px dashed #0b2a5b"></i>Techo (Microsoft u OSM)</div>${S.zona ? `<div class="r"><i style="background:#e53950"></i>Dentro del área</div>` : ""}`);
  if (map.hasLayer(LAY.cat.g)) rows.push(`<b>Catastro: pisos</b>` + PISO_COL.map(([k, c], i) => `<div class="r"><i style="background:${c}"></i>${k}${PISO_COL[i + 1] ? (PISO_COL[i + 1][0] - 1 > k ? `–${PISO_COL[i + 1][0] - 1}` : "") : "+"} ${k === 1 && PISO_COL[1][0] === 2 ? "piso" : "pisos"}</div>`).join("") + (CAT2D.msg ? `<div class="r">${esc(CAT2D.msg)}</div>` : ""));
  if (recorteOn()) rows.push(`<div class="r">✂️ Solo dentro del área</div>`);
  legendAbiertos(rows); legendAgua(rows); legendMivuc(rows); legendGeo(rows);
  d.innerHTML = rows.join(""); d.hidden = !rows.length; }

// places, events, landslides
// Popups: every feature opens a small card when tapped (not while drawing an area); built when tapped.
const popRow = (k, v) => v === "" || v == null ? "" : `<div class="pr"><span>${k}</span><b>${v}</b></div>`;
const popCard = (t, sub, rows, src) => `<div class="pc"><div class="pt">${t}</div>${sub ? `<div class="ps">${sub}</div>` : ""}${rows.join("")}${src ? `<div class="pf">${src}</div>` : ""}</div>`;
// a button inside a popup that runs fn (registered by id; the popup HTML is a string)
const POP_ACC = new Map(); let popAccN = 0;
function popBtn(txt, fn){ const id = "pa" + (++popAccN); POP_ACC.set(id, fn); if (POP_ACC.size > 200) POP_ACC.delete(POP_ACC.keys().next().value);
  return `<button type="button" class="btn sm red pa" data-pa="${id}" style="margin-top:8px;width:100%">${txt}</button>`; }
document.addEventListener("click", e => { const b = e.target.closest?.("[data-pa]"); if (!b) return; const fn = POP_ACC.get(b.dataset.pa); if (!fn) return;
  e.preventDefault(); map.closePopup(); fn(); });
function abrirPop(ll, html){ L.popup({className:"an", maxWidth:300, autoPanPadding:[24, 24]}).setLatLng(ll).setContent(typeof html === "function" ? html() : html).openOn(map); }
function pop(layer, html){ layer.on("click", e => { if (S.draw) return; L.DomEvent.stopPropagation(e); abrirPop(layer.getLatLng ? layer.getLatLng() : e.latlng, html); }); return layer; }
const pin = (e, c, s = 22) => L.divIcon({className:"", html:`<div class="pin" style="width:${s}px;height:${s}px;background:${c};font-size:${s * .52}px">${e}</div>`, iconSize:[s, s], iconAnchor:[s / 2, s / 2]});
function drawLug(){ const g = LAY.lug.g; g.clearLayers(); if (map.getZoom() < 12 || !S.osm) return;
  for (const p of S.osm.p) { if (!S.catOn.has(p[2])) continue; const c = CAT[p[2]];
    pop(L.circleMarker([p[0], p[1]], {renderer:rPts, radius:5.5, weight:1.5, color:"#fff", fillColor:c[2], fillOpacity:.95}), () => popLug(p)).addTo(g); } }
const popLug = p => { const c = CAT[p[2]]; return popCard(`${c[1]} ${esc(p[3] || c[0])}`, esc(c[0]), [popRow("Etiqueta", esc(p[4])), popRow("Coordenadas", `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`)],
  `Fuente: <a href="https://www.openstreetmap.org/${esc(p[5])}" target="_blank" rel="noopener">OpenStreetMap</a>`); };
function drawEv(){ const g = LAY.ev.g; g.clearLayers();
  for (const e of S.eventos) if (Array.isArray(e.punto)) pop(L.marker(e.punto, {icon:pin("🚨", EST_COL[e.estado] || "#c8102e", 24)}), () => popEv(e)).addTo(g); }
const popEv = e => popCard(`🚨 ${esc(e.titulo || "Evento")}`, esc(INC_TIPOS[e.tipo]?.[0] || e.tipo || ""), [popRow("Estado", esc(INC_ESTADOS[e.estado] || e.estado || "")),
  popRow("Municipio", esc(e.municipio || "")), popRow("Fecha", esc(fechaEv(e))), `<a class="pl" href="incidente.html?id=${encodeURIComponent(e.id)}" target="_blank" rel="noopener">Abrir el evento ↗</a>`], "Fuente: base de datos del SAT");
function drawMM(){ const g = LAY.mm.g; g.clearLayers();
  for (const m of S.lim.mm) pop(L.circleMarker([m[0], m[1]], {renderer:rPts, radius:4.5, weight:1, color:"#fff", fillColor:MM_COL[m[2]] || "#8d5524", fillOpacity:.9}),
    () => popCard(`⛰️ ${esc(m[3])}`, esc(m[2] || "Movimiento en masa"), [popRow("Municipio", esc(m[5])), popRow("Código SIMMA", esc(m[4]))], "Fuente: SGC · inventario SIMMA")).addTo(g); }
function drawMun(){ const g = LAY.mun.g; g.clearLayers();
  S.lim.mun.forEach(([n, , gj], i) => L.polygon(gjToPolys(gj), {pane:"unid", weight:1.2, color:"#0b2a5b", opacity:.55, fill:false, dashArray:"4 3", interactive:false})
    .addTo(g)); }
const verLayers = []; let verBuilt = false;
function drawVer(){ const g = LAY.ver.g; if (!map.hasLayer(g) || !S.lim) return;
  if (map.getZoom() < 11) { g.clearLayers(); verBuilt = false; return; }
  if (verBuilt) return; verBuilt = true;
  S.lim.v.forEach((f, vi) => L.polygon(f[2].map(p => p.map(decPoly)), {pane:"unid", weight:.8, color:"#2e7d32", opacity:.7, fill:false, interactive:false}).addTo(g)); }
// A tap that no point or road took opens a card for what is under it (Jack 2026-12-14: before, a tap analysed the municipio or
// vereda right away and the map zoomed out): the building (zoom 15+; in Ibagué with its floors from the catastro), a UPRA zone or
// land-cover cell (when those layers are on), the vereda (layer on, zoom 11+) and the municipio, each with "📊 Analizar".
let VER_T = null;
function tapMapa(ll){
  const [la, lo] = ll;
  if (map.hasLayer(LAY.edif.g) && map.getZoom() >= 15) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const bs = TILE_OK.get(`${Math.floor(la * 20) + di}_${Math.floor(lo * 20) + dj}`); if (!bs) continue;
    for (const b of bs) if (Math.abs(b.lat - la) < .0006 && Math.abs(b.lon - lo) < .0006 && inRing(la, lo, ringOf(b))) return popEdifAbrir(ll, b); }
  if (CAT2D.tap(ll)) return;
  if (tapAbiertos(ll) || tapAgua(ll) || tapGeo(ll)) return;
  const filas = [];
  let vi = -1; if (map.getZoom() >= 11) { VER_T ||= S.lim.v.map(f => makeTest({polys:f[2].map(p => p.map(decPoly))})); vi = VER_T.findIndex(t => t(la, lo)); }
  const mi = AB.munTests ? AB.munAt(ll) : -1;
  if (vi < 0 && mi < 0) return;
  if (vi >= 0) { const t = S.res.tv[vi] || [];
    filas.push(popRow("Municipio", esc(S.lim.vm[S.lim.v[vi][0]])), popRow("Personas (GHS-POP)", fmt(S.lim.vp[vi] || 0)), popRow("Edificaciones", t[0] != null ? fmt(t[0]) : ""), popBtn("📊 Analizar esta vereda", () => pickUnidad("v", vi))); }
  if (mi >= 0) { const t = S.res.tm[mi] || [];
    if (vi >= 0) filas.push(`<div class="ps" style="margin-top:8px"><b>🗺️ ${esc(munName(mi))}</b> (municipio)</div>`);
    else filas.push(popRow("Personas (GHS-POP)", fmt(S.lim.mun[mi][1] || 0)), popRow("Edificaciones", t[0] != null ? fmt(t[0]) : ""));
    filas.push(popBtn("📊 Analizar el municipio", () => pickUnidad("m", mi))); }
  abrirPop(ll, popCard(vi >= 0 ? `🌾 Vereda ${esc(S.lim.v[vi][1])}` : `🗺️ ${esc(munName(mi))}`, vi >= 0 ? "Vereda (DANE 2024)" : "Municipio (DANE)", filas,
    "Fuentes: límites DANE · personas GHS-POP 2025 · edificaciones Google, Microsoft y OSM")); }
// building card; in Ibagué the catastro adds its floors (read when tapped)
function popEdifAbrir(ll, b){
  const ins = !!(S.zona && makeTest(S.zona)(b.lat, b.lon));
  abrirPop(ll, popEdif(b, ins));
  if (typeof MIVUC === "undefined" || !MIVUC.cubre({w:b.lon, e:b.lon, s:b.lat, n:b.lat})) return;
  MIVUC.enPunto(ll[1], ll[0]).then(c => { const el = document.querySelector(".leaflet-popup .pc"); if (!el || !c) return;
    el.querySelector(".pf")?.insertAdjacentHTML("beforebegin", `<div class="ps" style="margin-top:6px"><b>🏛️ Catastro de Ibagué</b></div>${popRow("Pisos", fmt(c.pisos))}${popRow("Construcción", esc(c.letra || ""))}${popRow("Código predial", `<span style="font-size:10px">${esc(c.codigo || "")}</span>`)}`); }).catch(() => {}); }
let viasBuilt = false;
async function drawVias(){ const g = LAY.via.g; if (!map.hasLayer(g)) return;
  if (map.getZoom() < 10) { g.clearLayers(); viasBuilt = false; return; }
  if (viasBuilt) return; viasBuilt = true; await vias();
  for (const v of S.vias) if (v.c < 3 || map.getZoom() >= 12) { const l = L.polyline(v.pts, {renderer:rPts, color:VIA_C[v.c], weight:[3, 2.4, 1.4, 1][v.c], opacity:.9});
    l.on("click", e => { if (S.draw) return; L.DomEvent.stopPropagation(e); abrirPop(e.latlng, popCard(`🛣️ ${esc(v.n || VIA_N[v.c])}`, `Vía ${esc(VIA_N[v.c].toLowerCase())}`, [], "Fuente: OpenStreetMap · INVÍAS")); }); l.addTo(g); } }
function hace(t){ const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} días`; }

// ---------- zone + results ----------
// opts.ajustar: move the map to the area only when it was picked from a list (municipio, vereda, barrio, evento, archivo) and is not
// fully in view; an area drawn or tapped on the map never moves the map (it kept zooming out, Jack 2026-12-14)
function setZona(z, opts = {}){
  S.zona = z; G.zona.clearLayers(); G.sel.clearLayers(); iaLimpiar(); qmLimpiar(); edifPanel(); if (recorteOn() || !z) { CAT2D.key = ""; CAT2D.redraw(); }
  if (!z) { redrawEdif(); return; }
  L.polygon(z.polys, {pane:"zona", color:"#c8102e", weight:2.5, fillColor:"#c8102e", fillOpacity:.08, dashArray:null, interactive:false}).addTo(G.zona);
  // move the map only when the area is not already fully in view (a drawn area stays as it was drawn, no zooming out)
  map.closePopup();
  if (opts.ajustar) { const zb = L.polygon(z.polys).getBounds(), vb = map.getBounds();
    // not fully in view, or very small in it (a barrio picked after its municipio): fit it
    const frac = (zb.getNorth() - zb.getSouth()) * (zb.getEast() - zb.getWest()) / ((vb.getNorth() - vb.getSouth()) * (vb.getEast() - vb.getWest()));
    if (!vb.contains(zb) || frac < .04) map.fitBounds(zb, {padding:[30, 30], maxZoom:17}); }
  redrawEdif(); run(z); }
let runId = 0;
async function run(z){
  const id = ++runId; $("#res").innerHTML = `<div class="empty"><div class="spin"></div><div>Analizando <b>${esc(z.label)}</b>…</div></div>`;
  try { const r = await analizar(z); if (id !== runId) return; S.result = r; render(r); $("#res").scrollIntoView({behavior:"smooth", block:"start"}); }
  catch (e) { if (id === runId) $("#res").innerHTML = `<div class="empty"><div class="big">⚠️</div><div>No se pudo analizar: ${esc(e.message)}</div></div>`; } }

function render(r){
  const z = r.zona, cats = {};
  for (const p of r.lug) (cats[p[2]] ||= []).push(p);
  const order = Object.keys(CAT).filter(k => cats[k]);
  const unid = [...r.unid.values()].sort((a, b) => b.n - a.n), maxU = unid[0]?.n || 1;
  const viaKm = r.vias.reduce((s, x) => s + x, 0) / 1000;
  const ppl = r.edif.n ? r.edif.p / r.edif.n : 0;
  $("#res").innerHTML = `
    <div class="res-h"><div class="tt"><h2 title="${esc(z.label)}">${esc(z.label)}</h2>
      <div class="hint">${z.sub ? esc(z.sub) + " · " : ""}${r.motor === "postgis" ? "calculado en PostGIS" : "calculado en el navegador"}${r.aprox ? " (aproximado, área muy grande)" : ""}</div></div>
      <button type="button" class="btn sm" id="clr" title="Quitar el área">✕</button></div>
    <div class="kpis">
      <div class="kpi big"><span class="e">👥</span><div class="v">${fmt(r.edif.p)}</div><div class="l">personas estimadas en el área${r.edif.n ? ` · ${fmt1(ppl)} personas por edificación` : ""}</div><div class="fu">GHS-POP 2025 (JRC, Comisión Europea)</div></div>
      <div class="kpi red"><span class="e">🏠</span><div class="v">${fmt(r.edif.n)}</div><div class="l">edificaciones (techos detectados)</div><div class="fu">${fuEdif(r)}</div></div>
      <div class="kpi"><span class="e">🗺️</span><div class="v">${fmtArea(r.area)}</div><div class="l">tamaño del área analizada</div><div class="fu">${z.unidad ? "Límite DANE" : "Área elegida"}</div></div>
      <div class="kpi"><span class="e">📐</span><div class="v">${fmtArea(r.edif.a)}</div><div class="l">área construida: suma de todos los techos${r.area ? ` (${fmt1(100 * r.edif.a / r.area)} % del área)` : ""}</div><div class="fu">Google · Microsoft · OpenStreetMap</div></div>
      <div class="kpi"><span class="e">🛣️</span><div class="v">${fmt1(viaKm)} km</div><div class="l">de vías${r.vias[0] + r.vias[1] ? `, de ellos ${fmt1((r.vias[0] + r.vias[1]) / 1000)} km primarias y secundarias` : ""}</div><div class="fu">OpenStreetMap · INVÍAS</div></div>
      <div class="kpi"><span class="e">⛰️</span><div class="v">${fmt(r.mm.length)}</div><div class="l">movimientos en masa ya registrados en el área</div><div class="fu">SGC · inventario SIMMA</div></div>
    </div>
    <h3>Lugares importantes <span class="src2">(${fmt(r.lug.length)}) · Fuente: OpenStreetMap</span></h3>
    ${order.length ? `<div class="chips" id="rchips">${order.map(k => `<button type="button" class="chip" data-c="${k}"><span class="d" style="background:${CAT[k][2]}">${CAT[k][1]}</span>${esc(CAT[k][0])} <b>${cats[k].length}</b></button>`).join("")}</div><div class="list" id="rlist" hidden></div>`
      : `<div class="hint">OpenStreetMap no tiene lugares marcados en esta área.</div>`}
    <h3>Veredas y sectores <span class="src2">· Límites DANE 2024 · personas GHS-POP</span></h3>
    ${unid.length ? unid.slice(0, 12).map(u => `<div class="bar"><span class="nm">${esc(u.v)} <span class="hint">· ${esc(u.m)}</span></span><span class="nb">${fmt(u.n)} edif. · ${fmt(u.p)} p.</span><div class="tr"><i style="width:${Math.max(2, 100 * u.n / maxU)}%"></i></div></div>`).join("")
      + (unid.length > 12 ? `<div class="hint">…y ${unid.length - 12} más (todas en el Excel)</div>` : "") : `<div class="hint">${r.aprox ? "No disponible para áreas tan grandes; use municipio o vereda." : "Sin edificaciones detectadas."}</div>`}
    ${htmlAbiertos(r)}
    ${htmlAgua(r)}
    ${htmlMivuc(r)}
    ${htmlCEM(r)}
    ${htmlIA(r)}
    ${htmlQuema(r)}
    <div class="actions">
      <button type="button" class="btn red" id="xls">⬇ Excel (EDAN)</button>
      <button type="button" class="btn" id="cpy">📋 Copiar resumen</button>
      <button type="button" class="btn navy" id="v3b">🧊 Ver en 3D</button>
      <button type="button" class="btn" id="gjs">🗺️ Área (GeoJSON)</button>
    </div>
    <div class="note"><b>Fuentes:</b> edificaciones: Google Open Buildings v3 (CC BY 4.0), techos detectados en imágenes de satélite, más los de Microsoft y OpenStreetMap donde Google no tiene (Overture Maps, ODbL); no indican si son viviendas, y en zonas rurales arboladas faltan algunas. Personas: GHS-POP 2025 (JRC) de cada vereda y cabecera, repartida según el área de techos. Lugares y vías: © colaboradores de OpenStreetMap (ODbL). Límites: DANE. Movimientos en masa: SGC (SIMMA). Datos abiertos: ${FUENTES_TXT}, ${FUENTES_AGUA_TXT}. Son estimaciones para dimensionar la situación, no un censo.</div>`;
  $("#clr").onclick = () => { setZona(null); S.result = null; $("#res").innerHTML = `<div class="empty"><div class="big">🧭</div><div>Elija una herramienta para analizar otra área.</div></div>`; };
  $$("#rchips .chip").forEach(b => b.onclick = () => {
    const on = !b.classList.contains("on"); $$("#rchips .chip").forEach(x => x.classList.remove("on")); const l = $("#rlist");
    if (!on) { l.hidden = true; G.sel.clearLayers(); return; }
    b.classList.add("on"); const ps = cats[b.dataset.c]; l.hidden = false;
    l.innerHTML = ps.map((p, i) => `<div class="li" data-i="${i}"><span class="n">${esc(p[3] || CAT[p[2]][0])}</span><span class="s">${esc(p[4] || "")}</span></div>`).join("");
    G.sel.clearLayers(); ps.forEach(p => L.circleMarker([p[0], p[1]], {radius:9, weight:3, color:CAT[p[2]][2], fill:false}).addTo(G.sel));
    l.querySelectorAll(".li").forEach(x => x.onclick = () => { const p = ps[x.dataset.i]; map.setView([p[0], p[1]], Math.max(map.getZoom(), 17)); abrirPop([p[0], p[1]], popLug(p)); }); });
  $$("#res [data-ev]").forEach(x => x.onclick = () => { const e = r.ev[x.dataset.ev]; map.setView(e.punto, Math.max(map.getZoom(), 16)); abrirPop(e.punto, popEv(e)); });
  $("#xls").onclick = () => exportXlsx(r).catch(e => toast(e.message));
  $("#cpy").onclick = () => navigator.clipboard.writeText(resumenTexto(r)).then(() => toast("Resumen copiado. Péguelo en WhatsApp o en un informe."), () => toast("No se pudo copiar."));
  $("#v3b").onclick = abrir3D;
  bindAbiertos(r); bindAgua(r); bindMivuc(r); bindCEM(r); bindIA(r); bindQuema(r);
  $("#gjs").onclick = () => descargar(new Blob([JSON.stringify({type:"Feature", properties:{nombre:z.label}, geometry:polysToGj(z.polys)})], {type:"application/geo+json"}), archivo(z.label) + ".geojson");
}
function resumenTexto(r){
  const cats = {}; for (const p of r.lug) cats[p[2]] = (cats[p[2]] || 0) + 1;
  return [`📊 *Análisis SAT Tolima: ${r.zona.label}*`,
    `🗺️ Tamaño del área: ${fmtArea(r.area)}`, `🏠 Edificaciones: ${fmt(r.edif.n)}`, `👥 Personas estimadas: ${fmt(r.edif.p)}`,
    `🛣️ Vías: ${fmt1(r.vias.reduce((s, x) => s + x, 0) / 1000)} km`, `⛰️ Movimientos en masa históricos: ${r.mm.length}`,
    ...Object.keys(CAT).filter(k => cats[k]).map(k => `${CAT[k][1]} ${CAT[k][0]}: ${cats[k]}`),
    r.ev.length ? `🚨 Eventos en el área: ${r.ev.length}` : "", ...textoAbiertos(r), ...textoAgua(r), ...textoMivuc(r), ...textoCEM(r), ...textoIA(r), ...textoQuema(r),
    `_Fuentes: Google Open Buildings, Microsoft y OpenStreetMap vía Overture Maps (edificaciones), GHS-POP 2025 (personas), OpenStreetMap (lugares y vías), DANE (límites), SGC SIMMA (movimientos en masa), ${FUENTES_TXT}, ${FUENTES_AGUA_TXT}. Son estimaciones._`].filter(Boolean).join("\n"); }
const archivo = s => "analisis-" + String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60);
function descargar(blob, name){ const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
function toast(t){ const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 3500); }

// ---------- Excel ----------
let xlsP = null;
const loadXls = () => xlsP ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/exceljs-4.4.0/exceljs.min.js"; s.onload = ok; s.onerror = () => { xlsP = null; no(new Error("No se pudo cargar el generador de Excel.")); }; document.head.append(s); });
async function exportXlsx(r){
  toast("Preparando el Excel…"); await loadXls();
  let lista = r.lista;
  if (!lista && S.motor === "postgis") { const {data, error} = await IncStore.client.rpc("analisis_edificios", {zona:polysToGj(r.zona.polys), limite:20000}); if (!error) lista = data.map(b => ({lat:b.lat, lon:b.lon, a:b.area_m2, p:b.pob, mn:b.mun, vn:b.vereda})); }
  if (!lista) { lista = []; const test = makeTest(r.zona); for (const bs of await Promise.all(tileKeys(test.box).map(tile))) for (const b of bs) if (test(b.lat, b.lon)) lista.push(b); }
  const wb = new ExcelJS.Workbook(); wb.creator = "SAT Tolima · Cruz Roja Colombiana";
  const head = (ws, cols) => { ws.columns = cols; const h = ws.getRow(1); h.font = {bold:true, color:{argb:"FFFFFFFF"}}; h.fill = {type:"pattern", pattern:"solid", fgColor:{argb:"FFC8102E"}}; h.height = 20; ws.views = [{state:"frozen", ySplit:1}]; };
  const w0 = wb.addWorksheet("Resumen"); w0.columns = [{width:42}, {width:22}];
  w0.addRow(["Análisis espacial · SAT Tolima"]).font = {bold:true, size:15, color:{argb:"FFC8102E"}};
  w0.addRow([r.zona.label]).font = {bold:true, size:12};
  w0.addRow([`Generado ${new Date().toLocaleString("es-CO")}`]);
  w0.addRow([]);
  for (const [k, v] of [["Área analizada (km²)", +(r.area / 1e6).toFixed(3)], ["Edificaciones (techos)", r.edif.n], ["Personas estimadas", Math.round(r.edif.p)],
    ["Área construida: suma de techos (m²)", Math.round(r.edif.a)], ["Vías (km)", +(r.vias.reduce((s, x) => s + x, 0) / 1000).toFixed(2)],
    ...VIA_N.map((n, i) => ["   " + n + " (km)", +(r.vias[i] / 1000).toFixed(2)]), ["Movimientos en masa históricos (SIMMA)", r.mm.length],
    ["Lugares de OpenStreetMap", r.lug.length], ["Eventos del SAT en el área", r.ev.length]]) { const row = w0.addRow([k, v]); row.getCell(1).font = {bold:!k.startsWith("   ")}; row.getCell(2).numFmt = "#,##0.##"; }
  w0.addRow([]); w0.addRow(["Fuentes: Google Open Buildings v3 (CC BY 4.0), Microsoft y OpenStreetMap vía Overture Maps (ODbL), GHS-POP 2025 (JRC), OpenStreetMap (ODbL), DANE, SGC, " + FUENTES_TXT + ", " + FUENTES_AGUA_TXT + "."]).font = {italic:true, size:9};
  w0.addRow(["Cifras estimadas: techos detectados por satélite; población repartida por área de techos. No es un censo."]).font = {italic:true, size:9};
  const w1 = wb.addWorksheet("Veredas y sectores"); head(w1, [{header:"Vereda o sector", width:36}, {header:"Municipio", width:22}, {header:"Edificaciones", width:14}, {header:"Personas estimadas", width:18}]);
  for (const u of [...r.unid.values()].sort((a, b) => b.n - a.n)) w1.addRow([u.v, u.m, u.n, Math.round(u.p)]);
  const w2 = wb.addWorksheet("Lugares"); head(w2, [{header:"Tipo", width:30}, {header:"Nombre", width:40}, {header:"Etiqueta OSM", width:18}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:"Id OSM", width:20}]);
  for (const p of [...r.lug].sort((a, b) => a[2].localeCompare(b[2]) || a[3].localeCompare(b[3]))) w2.addRow([CAT[p[2]][0], p[3], p[4], p[0], p[1], p[5]]);
  const w3 = wb.addWorksheet("Edificaciones"); head(w3, [{header:"N°", width:8}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:"Área techo (m²)", width:15}, {header:"Personas estimadas", width:18}, {header:"Municipio", width:20}, {header:"Vereda", width:28}, {header:"Fuente", width:12}, {header:"Visitada (EDAN)", width:16}, {header:"Observaciones", width:30}]);
  lista.slice(0, 50000).forEach((b, i) => w3.addRow([i + 1, +b.lat.toFixed(6), +b.lon.toFixed(6), Math.round(b.a), +b.p.toFixed(1), b.mn ?? munName(b.m), b.vn ?? (b.v >= 0 ? verName(b.v) : "Cabecera / centro poblado"), FU_N[b.f || 0], "", ""]));
  const xab = [...excelAbiertos(wb, head, r), ...excelAgua(wb, head, r), ...excelMivuc(wb, head, r), ...excelCEM(wb, head, r)]; for (const [k, v] of xab) { const row = w0.addRow([k, v]); row.getCell(2).numFmt = "#,##0"; }
  if (r.ev.length) { const w4 = wb.addWorksheet("Eventos"); head(w4, [{header:"Evento", width:36}, {header:"Tipo", width:24}, {header:"Estado", width:12}, {header:"Fecha", width:18}, {header:"Municipio", width:20}]);
    for (const e of r.ev) w4.addRow([e.titulo, INC_TIPOS[e.tipo]?.[0] || e.tipo, INC_ESTADOS[e.estado] || e.estado, e.fecha, e.municipio]); }
  descargar(new Blob([await wb.xlsx.writeBuffer()], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}), archivo(r.zona.label) + ".xlsx"); }

// ---------- tools ----------
const RADIOS = [100, 250, 500, 1000, 2000, 5000];
const radSel = (id, v = 500) => `<select id="${id}">${RADIOS.map(m => `<option value="${m}"${m === v ? " selected" : ""}>${fmtDist(m)}</option>`).join("")}</select>`;
function stopDraw(){ S.draw = null; G.draw.clearLayers(); $(".maphint:not(.ia)")?.remove(); map.getContainer().style.cursor = ""; map.doubleClickZoom.enable(); }
function hint(html){ $(".maphint:not(.ia)")?.remove(); const d = document.createElement("div"); d.className = "maphint"; d.innerHTML = html; $(".mapwrap").append(d); return d; }
function pickUnidad(t, i, opts = {}){
  if (t === "m") { const [n, pob, gj] = S.lim.mun[i]; setZona({polys:gjToPolys(gj), label:n, sub:`Municipio · ${fmt(pob)} hab. (GHS-POP)`, unidad:{t, i}}, opts); }
  else { const f = S.lim.v[i]; setZona({polys:f[2].map(p => p.map(decPoly)), label:`Vereda ${f[1]}`, sub:`${S.lim.vm[f[0]]} · ${fmt(S.lim.vp[i])} hab. (GHS-POP)`, unidad:{t, i}}, opts); } }
const TOOLS = {
  dibujar(){ return {html:`<div class="row"><div class="seg" id="dk"><button type="button" class="on" data-k="pol">Polígono</button><button type="button" data-k="rect">Rectángulo</button><button type="button" data-k="cir">Círculo</button></div></div>
      <label id="drl" hidden>Radio del círculo ${radSel("dr", 500)}</label><div class="hint" id="dh"></div>`,
    init(){ let kind = "pol"; const start = () => { stopDraw(); S.draw = {kind, pts:[]}; map.getContainer().style.cursor = "crosshair"; map.doubleClickZoom.disable();
        $("#drl").hidden = kind !== "cir";
        const h = hint(kind === "pol" ? `Toque los vértices; para cerrar toque el primero o <button class="btn" id="fin" disabled>Terminar</button> <button class="btn" id="und">↶ Deshacer</button> <button class="btn" id="rst">🗑 Reiniciar</button>` : kind === "rect" ? "Toque dos esquinas opuestas" : "Toque el centro del círculo");
        h.querySelector("#fin")?.addEventListener("click", finish); h.querySelector("#und")?.addEventListener("click", () => { S.draw?.pts.pop(); paint(); });
        h.querySelector("#rst")?.addEventListener("click", () => { if (S.draw) S.draw.pts = []; paint(); }); L.DomEvent.disableClickPropagation(h); };
      $$("#dk button").forEach(b => b.onclick = () => { $$("#dk button").forEach(x => x.classList.toggle("on", x === b)); kind = b.dataset.k; start(); });
      start(); } }; },
  unidad(){ const ms = S.lim.mun.map(([n], i) => [n, i]).sort((a, b) => a[0].localeCompare(b[0], "es"));
    return {html:`<label>Municipio<select id="um"><option value="">Elija…</option>${ms.map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join("")}</select></label>
      <label>Vereda (opcional)<select id="uv" disabled><option value="">Todo el municipio</option></select></label>
      <div id="uib" hidden><label>Comuna de Ibagué (opcional)<select id="uc"><option value="">Cargando…</option></select></label>
        <label>Barrio de Ibagué (opcional)<select id="ub"><option value="">Cargando…</option></select></label></div>
      <div class="hint">También puede tocar un municipio, una vereda o un barrio en el mapa (capas Veredas y Barrios de Ibagué) y luego «📊 Analizar».</div>`,
    init(){ const ib = () => normMun(munName(+$("#um").value)) === "ibagué";
      const llenarIbague = async () => { $("#uib").hidden = false;
        try { const [bs, cs] = await Promise.all([mvUnidades("b"), mvUnidades("c")]);
          $("#uc").innerHTML = `<option value="">Todas</option>` + cs.map((c, k) => `<option value="${k}">${esc(c.n)}</option>`).join("");
          const pinta = () => { const com = $("#uc").value === "" ? null : cs[+$("#uc").value];
            const num = com ? String(com.n).match(/\d+/)?.[0] : null;
            $("#ub").innerHTML = `<option value="">${com ? "Toda la comuna" : "Elija…"}</option>` + bs.map((x, k) => [x, k]).filter(([x]) => !num || String(x.com ?? "").match(/\d+/)?.[0] === num)
              .map(([x, k]) => `<option value="${k}">${esc(x.n)}</option>`).join(""); };
          pinta();
          $("#uc").onchange = () => { pinta(); if ($("#uc").value !== "") mvZona("c", cs[+$("#uc").value].f, {ajustar:true}); else pickUnidad("m", +$("#um").value, {ajustar:true}); };
          $("#ub").onchange = () => { if ($("#ub").value !== "") mvZona("b", bs[+$("#ub").value].f, {ajustar:true}); else if ($("#uc").value !== "") mvZona("c", cs[+$("#uc").value].f, {ajustar:true}); }; }
        catch (e) { $("#uc").innerHTML = $("#ub").innerHTML = `<option value="">No se pudieron leer (MIVUC)</option>`; } };
      $("#um").onchange = () => { const i = +$("#um").value, v = $("#uv"); if ($("#um").value === "") return;
        const n = normMun(munName(i)); v.disabled = false;
        v.innerHTML = `<option value="">Todo el municipio</option>` + S.lim.v.map((f, vi) => [f, vi]).filter(([f]) => normMun(S.lim.vm[f[0]]) === n).sort((a, b) => a[0][1].localeCompare(b[0][1], "es")).map(([f, vi]) => `<option value="${vi}">${esc(f[1])}</option>`).join("");
        if (ib() && typeof MIVUC !== "undefined") llenarIbague(); else $("#uib").hidden = true;
        pickUnidad("m", i, {ajustar:true}); };
      $("#uv").onchange = () => $("#uv").value === "" ? pickUnidad("m", +$("#um").value, {ajustar:true}) : pickUnidad("v", +$("#uv").value, {ajustar:true}); } }; },
  evento(){ const evs = S.eventos.filter(e => Array.isArray(e.punto));
    return {html:evs.length ? `<label>Evento<select id="ee">${evs.map((e, i) => `<option value="${i}">${fechaEv(e) ? esc(fechaEv(e)) + " · " : ""}${esc(e.titulo || INC_TIPOS[e.tipo]?.[0] || "Evento")}${e.municipio ? " · " + esc(e.municipio) : ""}</option>`).join("")}</select></label>
      <div class="row"><label style="flex:1">Radio ${radSel("er", 500)}</label><label style="flex:1">Área<select id="eg"><option value="r">Círculo con el radio</option><option value="l">Límite dibujado del evento</option></select></label></div>
      <button type="button" class="btn red" id="ego">Analizar</button>` : `<div class="hint">No hay eventos con punto en el mapa.</div>`,
    init(){ if (!evs.length) return; const go = () => { const e = evs[$("#ee").value], m = +$("#er").value;
        const lim = $("#eg").value === "l" && e.geo?.features?.flatMap(f => f.geometry?.type?.includes("Polygon") ? gjToPolys(f.geometry) : []);
        if ($("#eg").value === "l" && !lim?.length) toast("Este evento no tiene límite dibujado; se usa el círculo.");
        setZona(lim?.length ? {polys:lim, label:e.titulo || "Evento", sub:"Límite del evento", evento:e} : {polys:[[circle(e.punto, m)]], label:e.titulo || "Evento", sub:`${fmtDist(m)} alrededor del evento`, evento:e}, {ajustar:true}); };
      $("#ego").onclick = go; } }; },
  punto(){ return {html:`<label>Radio ${radSel("pr", 500)}</label><div class="row"><button type="button" class="btn red" id="pm">📍 Tocar el mapa</button><button type="button" class="btn" id="pg">🛰️ Mi ubicación</button></div>`,
    init(){ const at = ll => { stopDraw(); const m = +$("#pr").value; setZona({polys:[[circle(ll, m)]], label:`Punto ${ll[0].toFixed(5)}, ${ll[1].toFixed(5)}`, sub:`${fmtDist(m)} alrededor`}); };
      $("#pm").onclick = () => { stopDraw(); S.draw = {kind:"pt", cb:at}; map.getContainer().style.cursor = "crosshair"; hint("Toque el punto en el mapa"); };
      $("#pg").onclick = () => navigator.geolocation?.getCurrentPosition(p => at([p.coords.latitude, p.coords.longitude]), () => toast("No se pudo obtener su ubicación."), {enableHighAccuracy:true, timeout:15000});
      $("#pr").onchange = () => { if (S.zona?.label.startsWith("Punto ")) { const [a, b] = S.zona.label.slice(6).split(", ").map(Number); at([a, b]); } }; } }; },
  desliz(){ return {html:`<div class="hint">Cuenta las edificaciones y personas a menos de cierta distancia de cada movimiento en masa del inventario SIMMA (${S.lim.mm.length} en el Tolima). Sirve para priorizar visitas y avisos.</div>
      <label>Distancia ${`<select id="dd">${[100, 200, 300, 500].map(m => `<option value="${m}"${m === 200 ? " selected" : ""}>${m} m</option>`).join("")}</select>`}</label>
      <label>Municipio<select id="dm"><option value="">Todo el Tolima</option>${[...new Set(S.lim.mm.map(m => m[5]))].sort((a, b) => a.localeCompare(b, "es")).map(n => `<option>${esc(n)}</option>`).join("")}</select></label>
      <button type="button" class="btn red" id="dgo">Analizar</button>`,
    init(){ $("#dgo").onclick = () => deslizamientos(+$("#dd").value, $("#dm").value); } }; },
  archivo(){ return {html:`<label>Archivo con un área (KML, KMZ, GeoJSON o shapefile .zip)<input type="file" id="af" accept=".kml,.kmz,.geojson,.json,.zip,.shp,.dbf,.prj" multiple></label><div class="hint">Por ejemplo el límite de una emergencia hecho en Google Earth o QGIS.</div>`,
    init(){ $("#af").onchange = async () => { try { const r = await MapAdd.readFiles($("#af").files); const polys = r.features.filter(f => f.t === "a").flatMap(f => f.g);
        if (!polys.length) throw new Error("El archivo no tiene polígonos (áreas)."); setZona({polys, label:r.name || "Área del archivo", sub:`${polys.length} polígono(s) del archivo`}, {ajustar:true}); }
        catch (e) { toast(e.message); } }; } }; },
};
function paint(){ const d = S.draw; G.draw.clearLayers(); if (!d) return;
  d.pts.forEach(p => L.circleMarker(p, {radius:5, color:"#fff", weight:2, fillColor:"#c8102e", fillOpacity:1}).addTo(G.draw));
  if (d.pts.length > 1) L.polyline(d.kind === "pol" ? [...d.pts, d.pts[0]] : d.pts, {color:"#c8102e", weight:2, dashArray:"5 4"}).addTo(G.draw);
  const f = $("#fin"); if (f) f.disabled = d.pts.length < 3; }
function finish(){ const d = S.draw; if (!d || d.pts.length < 3) return; const pts = d.pts; stopDraw();
  setZona({polys:[[pts]], label:"Área dibujada", sub:`${pts.length} vértices`}); }
map.on("click", e => { if (typeof iaTap === "function" && iaTap(e)) return; const d = S.draw; if (!d) return tapMapa([e.latlng.lat, e.latlng.lng]); const ll = [e.latlng.lat, e.latlng.lng];
  if (d.kind === "pt") return d.cb(ll);
  if (d.kind === "cir") { const m = +$("#dr").value; stopDraw(); setZona({polys:[[circle(ll, m)]], label:"Círculo dibujado", sub:`Radio ${fmtDist(m)}`}); return; }
  if (d.kind === "pol" && d.pts.length) { const px = map.latLngToContainerPoint(ll), near = q => map.latLngToContainerPoint(q).distanceTo(px) < 14;
    if (d.pts.length >= 3 && near(d.pts[0])) return finish();   // tapped the first vertex: close the polygon
    if (near(d.pts.at(-1))) return; }                             // same spot twice: one vertex only
  d.pts.push(ll);
  if (d.kind === "rect" && d.pts.length === 2) { const [a, b] = d.pts; stopDraw(); setZona({polys:[[[a, [a[0], b[1]], b, [b[0], a[1]]]]], label:"Rectángulo dibujado", sub:""}); return; }
  paint(); });
// no finishing on double click: on phones and iPads two quick taps were read as a double click and closed the polygon by
// itself (Jack, 2026-12-13). The polygon ends with "Terminar" or by tapping the first vertex again.
$$("#tools .tool").forEach(b => b.onclick = () => {
  stopDraw(); if (typeof samModo === "function") samModo(null); $$("#tools .tool").forEach(x => x.classList.toggle("on", x === b));
  const t = TOOLS[b.dataset.t](), f = $("#form"); f.hidden = false; f.innerHTML = t.html; t.init(); S.tool = b.dataset.t; });

async function deslizamientos(m, mun){
  const id = ++runId, pts = S.lim.mm.filter(p => !mun || p[5] === mun);
  setZona(null); stopDraw();
  $("#res").innerHTML = `<div class="empty"><div class="spin"></div><div>Revisando ${fmt(pts.length)} puntos…</div></div>`;
  let res = null;
  if (S.motor === "postgis") try { const {data, error} = await IncStore.client.rpc("analisis_cerca", {puntos:pts.map(p => [p[0], p[1]]), metros:m}); if (error) throw error; if (data.length) res = data.map(x => ({n:x.n, p:x.pob})); } catch (e) { console.warn(e); }
  if (!res) { const dy = m / 110574; res = [];
    for (const p of pts) { const dx = m / (111320 * Math.cos(p[0] * Math.PI / 180)), keys = tileKeys({s:p[0] - dy, n:p[0] + dy, w:p[1] - dx, e:p[1] + dx});
      let n = 0, pp = 0; for (const bs of await Promise.all(keys.map(tile))) for (const b of bs) if (Math.abs(b.lat - p[0]) < dy && Math.abs(b.lon - p[1]) < dx && dist(p, [b.lat, b.lon]) <= m) { n++; pp += b.p; }
      res.push({n, p:pp}); } }
  if (id !== runId) return;
  const rows = pts.map((p, i) => ({pt:p, ...res[i]})).filter(r => r.n).sort((a, b) => b.n - a.n);
  const byMun = {}; for (const r of rows) { const x = byMun[r.pt[5]] ||= {n:0, p:0, k:0}; x.n += r.n; x.p += r.p; x.k++; }
  const mu = Object.entries(byMun).sort((a, b) => b[1].n - a[1].n), maxN = mu[0]?.[1].n || 1, tot = rows.reduce((s, r) => [s[0] + r.n, s[1] + r.p], [0, 0]);
  G.zona.clearLayers();
  for (const r of rows) L.circleMarker([r.pt[0], r.pt[1]], {pane:"zona", radius:Math.min(22, 5 + 1.6 * Math.sqrt(r.n)), color:"#fff", weight:1.5, fillColor:"#c8102e", fillOpacity:.75}).on("click", e => { L.DomEvent.stopPropagation(e); abrirPop([r.pt[0], r.pt[1]], popCard(`⛰️ ${esc(r.pt[3])}`, esc(r.pt[5]), [popRow("Edificaciones a menos de " + m + " m", fmt(r.n)), popRow("Personas estimadas", fmt(r.p)), popRow("Código SIMMA", esc(r.pt[4]))], "Fuentes: SGC SIMMA · Google, Microsoft y OSM · GHS-POP")); }).addTo(G.zona);
  if (rows.length) map.fitBounds(L.latLngBounds(rows.map(r => [r.pt[0], r.pt[1]])), {padding:[30, 30], maxZoom:14});
  $("#res").innerHTML = `<div class="res-h"><div class="tt"><h2>Cerca de deslizamientos${mun ? " · " + esc(mun) : ""}</h2><div class="hint">A menos de ${m} m de un movimiento en masa del SIMMA · ${S.motor === "postgis" && res ? "PostGIS" : "navegador"}</div></div></div>
    <div class="kpis"><div class="kpi red"><span class="e">🏠</span><div class="v">${fmt(tot[0])}</div><div class="l">edificaciones cerca</div><div class="fu">Google · Microsoft · OSM</div></div>
      <div class="kpi big" style="grid-column:auto"><span class="e">👥</span><div class="v">${fmt(tot[1])}</div><div class="l">personas estimadas</div><div class="fu">GHS-POP 2025</div></div>
      <div class="kpi" style="grid-column:1/-1"><span class="e">⛰️</span><div class="v">${fmt(rows.length)} <span style="font-size:14px;font-weight:500">de ${fmt(pts.length)}</span></div><div class="l">puntos con edificaciones cerca (círculos rojos: más grandes = más edificaciones)</div><div class="fu">SGC · inventario SIMMA</div></div></div>
    <h3>Por municipio</h3>${mu.map(([n, x]) => `<div class="bar"><span class="nm">${esc(n)} <span class="hint">· ${x.k} puntos</span></span><span class="nb">${fmt(x.n)} edif. · ${fmt(x.p)} p.</span><div class="tr"><i style="width:${Math.max(2, 100 * x.n / maxN)}%"></i></div></div>`).join("") || `<div class="hint">Ninguna edificación cerca.</div>`}
    <h3>Puntos con más edificaciones cerca</h3><div class="list">${rows.slice(0, 40).map((r, i) => `<div class="li" data-i="${i}"><span class="pin" style="width:18px;height:18px;background:${MM_COL[r.pt[2]] || "#8d5524"};font-size:9px">⛰️</span><span class="n">${esc(r.pt[3])} · ${esc(r.pt[5])}</span><span class="s">${fmt(r.n)} edif.</span></div>`).join("")}</div>
    <div class="actions"><button type="button" class="btn red" id="dx">⬇ Excel</button></div>
    <div class="note">Distancia en línea recta desde el punto del inventario; no tiene en cuenta la pendiente ni la dirección del movimiento. Cifras estimadas.</div>`;
  $$("#res .list .li").forEach(x => x.onclick = () => map.setView([rows[x.dataset.i].pt[0], rows[x.dataset.i].pt[1]], 16));
  $("#dx").onclick = async () => { await loadXls(); const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Cerca de deslizamientos");
    ws.columns = [{header:"Código SIMMA", width:14}, {header:"Tipo", width:16}, {header:"Subtipo", width:24}, {header:"Municipio", width:20}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:`Edificaciones a ${m} m`, width:20}, {header:"Personas estimadas", width:18}];
    ws.getRow(1).font = {bold:true, color:{argb:"FFFFFFFF"}}; ws.getRow(1).fill = {type:"pattern", pattern:"solid", fgColor:{argb:"FFC8102E"}};
    for (const r of rows) ws.addRow([r.pt[4], r.pt[2], r.pt[3], r.pt[5], r.pt[0], r.pt[1], r.n, Math.round(r.p)]);
    descargar(new Blob([await wb.xlsx.writeBuffer()]), archivo("deslizamientos-" + (mun || "tolima") + "-" + m + "m") + ".xlsx"); }; }

function setStyle(n){ styleN = n; map.removeLayer(base); base = BASES[n].addTo(map); $$("#bases button").forEach(x => x.classList.toggle("on", x.dataset.s === n)); }

// ---------- 3D view (MapLibre GL): terrain + buildings raised to an estimated height ----------
// Heights are estimates (Google Open Buildings has no height): from roof area, 3 m to 10 m.
const altura = a => a < 40 ? 3 : a < 120 ? 4.5 : a < 400 ? 7 : 10;
// The 3D view is the same one as Planificación (edif3d.js): terrain, buildings (🏠 Edificaciones menu: catastro de Ibagué and/or
// Google, Microsoft and OpenStreetMap, each on or off), ☀️ sun, 🛩️ Alcaldía model, image. With an area analysed, only the buildings
// inside it are loaded and its edge is drawn; without one, buildings load wherever the 3D map moves.
const BASE3D = {"Satélite":"sat", "Topográfico":"topo", "Calles (OSM)":"osm", "Claro":"claro", "Ortofoto Ibagué":"ibg", "Topográfico (IGAC)":"topo", "Híbrido (IGAC)":"igach", "Satelital (IGAC)":"igacs"};
function abrir3D(){
  if (!window.Edif3D) return toast("No se pudo cargar la vista 3D.");
  const z = S.zona, ley = [];
  if (z) ley.push({n:`Área analizada: ${z.label}`, c:"#c8102e", f:.06});
  Edif3D.open(map, BASE3D[styleN] || "osm", {titulo:z ? z.label : "Análisis espacial", feats:null, marks:[], imgs:[], ley},
    {recorte:z ? {polys:z.polys, label:z.label} : null, cerrar:"← Volver a 2D"}); }

// ---------- panels ----------
$$(".tabs button").forEach(b => b.onclick = () => { $$(".tabs button").forEach(x => x.classList.toggle("on", x === b)); $$("[data-pane]").forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab); });
function panels(){
  $("#layers").innerHTML = Object.entries(LAY).map(([k, l]) => `<div class="lay"><span class="sw">${l.e}</span><span class="tx">${l.n}<small>${l.d}</small></span><label class="sw2"><input type="checkbox" data-l="${k}"${map.hasLayer(l.g) ? " checked" : ""}><span></span></label></div>`).join("");
  const DRAW_AB = {col:drawCol, sal:drawSal, zppa:drawZppa, cob:drawCob};
  $$("#layers input").forEach(i => i.onchange = async () => { const k = i.dataset.l, l = LAY[k].g;
    if (i.checked) { l.addTo(map); drawEdif(); drawVer(); drawVias(); if (DRAW_AB[k] && !l.getLayers().length) { await AB.load(); DRAW_AB[k](); }
      if (DRAW_AG[k] && !l.getLayers().length) try { await AG.load(); DRAW_AG[k](); } catch (e) { toast("No se pudieron cargar los datos de esta capa."); }
      if (k === "cat") { CAT2D.key = ""; CAT2D.draw(); }
      if (LAY[k].dib) try { await LAY[k].dib(); } catch (e) { toast("No se pudieron cargar los datos de esta capa."); }
      if (LAY[k].mv) { legend(); await mvDraw(LAY[k].mv); } } else map.removeLayer(l); legend(); edifPanel(); });
  const cnt = {}; for (const p of S.osm.p) cnt[p[2]] = (cnt[p[2]] || 0) + 1;
  $("#catchips").innerHTML = Object.keys(CAT).filter(k => cnt[k]).map(k => `<button type="button" class="chip${S.catOn.has(k) ? " on" : ""}" data-c="${k}"><span class="d" style="background:${CAT[k][2]}">${CAT[k][1]}</span>${esc(CAT[k][0])} <b>${cnt[k]}</b></button>`).join("");
  $$("#catchips .chip").forEach(b => b.onclick = () => { const k = b.dataset.c; S.catOn.has(k) ? S.catOn.delete(k) : S.catOn.add(k); b.classList.toggle("on"); drawLug(); });
  $("#bases").innerHTML = stylesVis().map(st => `<button type="button" class="chip${st.n === styleN ? " on" : ""}" data-s="${esc(st.n)}">${esc(st.n)}</button>`).join("");
  $$("#bases button").forEach(b => b.onclick = () => setStyle(b.dataset.s));
  const t = S.res.total;
  $("#sources").innerHTML = [
    ["🏠 Edificaciones", `${fmt(t[0])} techos en el Tolima. Google Open Buildings v3 (CC BY 4.0 / ODbL): ${fmt(S.res.fuentes?.[0] ?? t[0])} con confianza ≥ ${S.res.conf}, detectados con inteligencia artificial en imágenes de satélite.${S.res.fuentes ? ` Donde Google no tiene techo, se suman ${fmt(S.res.fuentes[1])} de Microsoft (también por satélite) y ${fmt(S.res.fuentes[2])} dibujados a mano en OpenStreetMap, tomados de Overture Maps (ODbL).` : ""}`],
    ["👥 Población", `GHS-POP 2025 (JRC, Comisión Europea), la misma del tablero: ${fmt(t[2])} personas repartidas por vereda y cabecera según el área de techos.`],
    ["🏫 Lugares", `OpenStreetMap (ODbL), capas de HOT Export Tool: ${fmt(S.osm.p.length)} lugares (escuelas, salud, policía, bomberos, helipuertos, iglesias…).`],
    ["🛣️ Vías", "OpenStreetMap (ODbL) e INVÍAS, la misma capa Vías del tablero."],
    ["🗺️ Límites", "Municipios y veredas DANE 2024, los del tablero."],
    ["⛰️ Movimientos en masa", `Inventario SIMMA del Servicio Geológico Colombiano (${S.lim.mm.length} puntos en el Tolima).`],
    ["🚨 Eventos", "Base de datos del SAT (Supabase / PostgreSQL), en vivo."],
    ...(AB.ab ? FUENTES_ABIERTOS() : []), ...FUENTES_AGUA(), ...FUENTES_MIVUC(), ...FUENTES_CEM(), ...FUENTES_GEO(),
  ].map(([a, b]) => `<div class="src"><b>${a}</b>${esc(b)}</div>`).join("");
  $("#motorinfo").innerHTML = S.motor === "postgis"
    ? "✅ <b>PostGIS activo.</b> Las edificaciones se cuentan en la base de datos de Supabase (PostgreSQL + PostGIS), con los mismos datos que se dibujan en el mapa."
    : "Los cálculos se hacen en este navegador con los archivos del sitio. Cuando se ejecute <code>supabase/analisis.sql</code> y se carguen las tablas, se harán en PostGIS (Supabase).";
  const mb = $("#motor"); mb.classList.toggle("pg", S.motor === "postgis"); mb.querySelector("span").textContent = S.motor === "postgis" ? "PostGIS" : "Navegador"; }

// ---------- start ----------
async function start(){
  const gate = $("#gate");
  await IncStore.ready();
  const ok = async () => { if (!IncStore.remote) return true; if (!IncStore.user()) return null;
    const {data, error} = await IncStore.client.rpc("puede_analizar"); if (error) return "sql"; return !!data; };
  const st = await ok().catch(() => "sql");
  if (st !== true) {
    gate.hidden = false;
    if (st === null) { gate.innerHTML = `<h2>📊 Análisis espacial</h2><div id="lb"></div>`; incLoginBox($("#lb"), () => location.reload(), "Inicie sesión para usar Análisis."); }
    else gate.innerHTML = `<h2>📊 Análisis espacial</h2><p>${st === "sql" ? "Falta activar Análisis en la base de datos: ejecute <b>supabase/analisis.sql</b> en Supabase &gt; SQL Editor." : "Por ahora Análisis está disponible solo para algunas cuentas del equipo."}</p><a class="btn" href="index.html">← Volver al tablero</a>`;
    $("#motor").hidden = true; return; }
  try { JACK = await IncStore.puede("ortofotos"); } catch { JACK = false; }
  $("#app").hidden = false; map.invalidateSize();
  // the whole Tolima once, now (before the data loads), never again later: it used to zoom out after loading, over what the user had chosen
  map.fitBounds([[2.85, -76.12], [5.33, -74.46]], {padding:[10, 10], animate:false});
  [S.lim, S.res, S.osm] = await Promise.all(["limites", "resumen", "osm"].map(n => getJSON(`${D}${n}.json`)));
  S.tileSet = new Set(S.res.teselas);
  // PostGIS when its tables are loaded
  if (IncStore.remote) try { const {count, error} = await IncStore.client.from("an_edificios").select("id", {count:"estimated", head:true}); if (!error && count > 0) S.motor = "postgis"; } catch {}
  drawMun(); drawLug(); drawMM(); drawEdif(); panels(); legend();
  if (location.hash === "#geologia") abrirGeo();
  AB.load().then(panels).catch(e => console.warn("datos abiertos", e));
  IncStore.list().then(l => { S.eventos = l; drawEv(); }).catch(() => {});
}
start();
