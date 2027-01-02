/* 🏞️ Cuencas (POMCA) del Tolima: límites de los POMCA adoptados, microcuencas 1:25.000 (2022) y drenajes 1:25.000 de CORTOLIMA,
   en el tablero (index.html, capa de Leaflet) y en la vista 3D compartida (edif3d.js: Planificación y Análisis, botón 🏞️ Cuencas).
   Datos: data/cuencas/indice.json (límites POMCA + corriente principal de cada microcuenca, todo el Tolima) y
   data/cuencas/szh/<subzona>.json (microcuencas y todos los afluentes de una subzona hidrográfica, solo al acercarse).
   Se reconstruyen con tools/cuencas_tolima.py. (tools/cuencas_osm.py puede agregar ríos de OpenStreetMap, pero Jack
   pidió solo datos oficiales: no se usa por ahora.) Mismas fuentes que el simulacro del Combeima (simulacro3d.js).
   Uso: Cuencas.leaflet() → L.LayerGroup · Cuencas.ml(mapLibreMap, host) → {toggle(v), on, refresh()} */
(() => {
"use strict";
const D = "data/cuencas/";
const FUENTE = 'Cuencas: <a href="https://sia.cortolima.gov.co" target="_blank" rel="noopener">CORTOLIMA</a> (límites de POMCA, drenajes 1:25.000, zonificación ambiental de los POMCA, áreas protegidas RUNAP y ecosistemas)';
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString("es-CO", {maximumFractionDigits:d});
const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ": " + r.status); return r.json(); };
let idxP = null; const szhP = new Map();
const indice = () => idxP ||= getJSON(D + "indice.json").catch(e => { idxP = null; throw e; });
const szh = cod => { if (!szhP.has(cod)) szhP.set(cod, Promise.all([getJSON(D + "szh/" + cod + ".json"), pomcas()]).then(([d, I]) => prep(d, I)).catch(e => { szhP.delete(cod); throw e; })); return szhP.get(cod); };

// ---- geometry helpers ([lon, lat]) ----
const polys = g => g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2) * 111.32 * 110.57 * Math.cos(4.2 * Math.PI / 180); };
const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
  if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const inPoly = (x, y, g) => polys(g).some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
const bbox = g => { let w = 180, e = -180, s = 90, n = -90; const walk = c => { if (typeof c[0] === "number") { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(walk); }; walk(g.coordinates); return [w, s, e, n]; };
const cruza = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
// label point: vertex centroid of the largest ring, or the middle of the widest inside stretch of a scanline through it
function etiquetaPt(g){
  let best = null, ba = -1; for (const p of polys(g)) { const a = ringArea(p[0]); if (a > ba) { ba = a; best = p[0]; } }
  if (!best) return null;
  let sx = 0, sy = 0; for (const [x, y] of best) { sx += x; sy += y; } sx /= best.length; sy /= best.length;
  if (inRing(sx, sy, best)) return [sx, sy];
  const xs = []; for (let i = 0, j = best.length - 1; i < best.length; j = i++) { const [x1, y1] = best[i], [x2, y2] = best[j];
    if ((y1 > sy) !== (y2 > sy)) xs.push(x1 + (sy - y1) * (x2 - x1) / (y2 - y1)); }
  xs.sort((a, b) => a - b); let w = 0, px = sx;
  for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > w) { w = xs[k + 1] - xs[k]; px = (xs[k] + xs[k + 1]) / 2; }
  return [px, sy];
}
// colour per stretch of a subcuenca (first three parts of the Cortolima code, e.g. 2121.10.1 = cuenca alta del Combeima): fixed palette by hash
const PAL = ["#7e57c2", "#26a69a", "#ffa726", "#8d6e63", "#42a5f5", "#ec407a", "#9ccc65", "#ffca28", "#5c6bc0", "#26c6da", "#ef5350", "#ab47bc", "#66bb6a", "#d4e157", "#ff7043", "#8d6e63"];
const subc = cod => String(cod || "").split(".").slice(0, 3).join(".");
const colorDe = cod => { const s = subc(cod); let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PAL[h % PAL.length]; };
const nombrePomca = n => String(n || "").replace(/\s*-\s*(SZH|NSS)\s*$/i, "").replace(/\s+/g, " ").trim()
  .replace(/\bRio\b/g, "Río").replace(/\brio\b/g, "río").replace(/\bRios\b/g, "Ríos").replace(/\brios\b/g, "ríos").replace(/\btetuan\b/i, "Tetuán")
  .replace(/Guarino\b/, "Guarinó").replace(/Guali\b/, "Gualí").replace(/Amoya\b/, "Amoyá").replace(/Anamichu\b/, "Anamichú").replace(/Cambrin\b/, "Cambrín").replace(/Saldaña/, "Saldaña");
const estado = e => /sin adop/i.test(e || "") ? "Sin adoptar todavía" : e ? String(e).replace(/adopcion/i, "adopción").replace(/metodologia/i, "metodología") : "";
// every microcuenca and stream gets the POMCA it lies in (p.pom), so each POMCA can be switched on and off
function prep(d, I){
  const dePom = {};
  for (const f of d.mc.features) { const p = f.properties; p.c = colorDe(p.cod); p.km2 = polys(f.geometry).reduce((s, q) => s + ringArea(q[0]), 0); f._b = bbox(f.geometry);
    f._lab = etiquetaPt(f.geometry); const pm = f._lab && pomcaEn(I, f._lab[0], f._lab[1]); p.pom = pm ? pm.properties.nom : ""; dePom[p.cod] = p.pom; }
  for (const f of d.dr.features) { f._b = bbox(f.geometry); const p = f.properties, c = p.cod;
    p.pom = p.pcod ? (pomPorCod(I, p.pcod) || "") : dePom[c] ?? dePom[String(c).split(".").slice(0, 3).join(".")] ?? "";
    if (!p.pom) { const v = mitad(f.geometry), pm = pomcaEn(I, v[0], v[1]); p.pom = pm ? pm.properties.nom : ""; } }
  return d;
}
const pomPorCod = (I, cod) => I.pomca.features.find(f => f.properties.cod === cod)?.properties.nom;
// main rivers and tributaries (quebradas) can be switched off too, everywhere (remembered on this device)
const VER = {rios:true, afl:true, zon:false}; try { Object.assign(VER, JSON.parse(localStorage.getItem("satTolima.cuencas.ver") || "{}")); } catch (e) {}
function ponerVer(k, v){ VER[k] = v; try { localStorage.setItem("satTolima.cuencas.ver", JSON.stringify(VER)); } catch (e) {} oyentes.forEach(f => f()); }
// ---- zonificación ambiental of the POMCA we have the official files for (data/cuencas/zonif, tools/pomca_zonificacion.py)
let zlP = null; const zonP = new Map(), ZONLEY = new Map();   // cod → {nom, ley}
const zonLista = () => zlP ||= getJSON(D + "zonif/indice.json").catch(() => []);
const zonif = cod => { if (!zonP.has(cod)) zonP.set(cod, Promise.all([getJSON(D + "zonif/" + cod + ".json"), pomcas()]).then(([z, I]) => {
    const nom = pomPorCod(I, cod) || cod;
    for (const f of z.fc.features) { const l = z.leyenda[f.properties.l]; Object.assign(f.properties, {c:l.c, n:l.n, zona:l.zona, cat:l.cat, pom:nom, plan:z.plan || ""}); f._b = bbox(f.geometry); }
    ZONLEY.set(cod, {nom, ley:z.leyenda}); oyentes.forEach(f => f()); return z; }).catch(e => { zonP.delete(cod); throw e; }));
  return zonP.get(cod); };
// POMCA with a zonificación file that are switched on and touch the view box B
// POMCA whose zoning is drawn now, per view (tablero, each 3D view), for the legend: the union of all views
const zonPorVista = new Map(), zonVistas = new Set();
const verZonVistas = (vista, cods) => { zonPorVista.set(vista, [...cods]);
  const u = new Set([...zonPorVista.values()].flat()), a = [...zonVistas].sort().join(), b = [...u].sort().join();
  if (a === b) return; zonVistas.clear(); u.forEach(c => zonVistas.add(c)); oyentes.forEach(f => f()); };
const zonEn = async (I, B) => (await zonLista()).filter(cod => { const f = I.pomca.features.find(x => x.properties.cod === cod); return f && !apagada(f.properties.nom) && cruza(f._b, B); });
function htmlZon(p){ return `<b>${esc(p.n)}</b>${p.det ? `<br>${esc(p.det)}` : ""}<br>${esc(p.zona)}${p.cat ? ` · ${esc(p.cat)}` : ""}<br>Este polígono: ${fmt(p.ha, p.ha < 10 ? 1 : 0)} ha<br>Zonificación ambiental del POMCA ${esc(p.pom)}${p.plan ? ` (plan ${esc(p.plan)})` : ""}`; }
function leyendaZon(){
  if (![...ZONLEY.keys()].some(c => zonVistas.has(c))) return `<div class="cuz"><i>Acérquese a un POMCA con zonificación para verla.</i></div>`;
  // one row per category name (case aside), grouped by zone of use, only the POMCA loaded around the view
  const vistos = new Map(); for (const [cod, {ley}] of ZONLEY) { if (!zonVistas.has(cod)) continue; for (const l of ley) { const k = l.n.toLowerCase(); if (!vistos.has(k)) vistos.set(k, l); } }
  const ORD = ["Áreas protegidas", "Áreas de protección", "Áreas de restauración", "Áreas para la producción agrícola, ganadera y de uso sostenible", "Áreas urbanas"];
  const filas = [...vistos.values()].sort((a, b) => (ORD.indexOf(a.zona) + 9) % 9 - (ORD.indexOf(b.zona) + 9) % 9);
  let h = "", zona = null;
  for (const l of filas) { if (l.zona !== zona) { zona = l.zona; h += `<div class="cuz-z">${esc(zona)}</div>`; }
    h += `<div class="cuz-r"><i style="background:${l.c}"></i>${esc(l.n)}</div>`; }
  return `<div class="cuz">${h}</div>`;
}
const lineaVisible = p => !apagada(p.pom) && (p.o === 1 ? VER.rios : VER.afl);
// river label point: middle vertex of the longest part
const mitad = g => { const ps = g.type === "LineString" ? [g.coordinates] : g.coordinates; let b = ps[0]; for (const q of ps) if (q.length > b.length) b = q; return b[Math.floor(b.length / 2)]; };
const esQda = n => /^(quebrada|ca[ñn]o|ca[ñn]ada|zanjas?|zanj[oó]n|arroyo|chorro|brazo|canal|drenaje)\b/i.test(n || "");
const etqRio = n => /^r[ií]o\b/i.test(n) || esQda(n) ? n : "Río " + n;
// map labels only for rivers (names "Río …"), never closer than ~140 px to another label
const esRio = p => p.o === 1 && /^r[ií]o\s+\S/i.test(p.n || "");
const lejos = (pts, x, y) => pts.every(([a, b]) => (a - x) ** 2 + (b - y) ** 2 > 140 * 140);
// ---- POMCA on/off, shared by the tablero and the 3D views and remembered on this device (names of the ones switched off)
const OFF = new Set(); try { for (const n of JSON.parse(localStorage.getItem("satTolima.cuencas.off") || "[]")) OFF.add(n); } catch (e) {}
const oyentes = new Set();
const apagada = nom => !!nom && OFF.has(nom);
function ponerPomca(nom, on){ on ? OFF.delete(nom) : OFF.add(nom); try { localStorage.setItem("satTolima.cuencas.off", JSON.stringify([...OFF])); } catch (e) {} oyentes.forEach(f => f()); }
function todas(on, I){ OFF.clear(); if (!on) for (const f of I.pomca.features) OFF.add(f.properties.nom); try { localStorage.setItem("satTolima.cuencas.off", JSON.stringify([...OFF])); } catch (e) {} oyentes.forEach(f => f()); }
// ---- áreas protegidas (RUNAP) y ecosistemas de Cortolima (data/cuencas/areas.json, tools/cortolima_areas.py): groups switched on, remembered
const AREAS = new Set(); try { for (const k of JSON.parse(localStorage.getItem("satTolima.cuencas.areas") || "[]")) AREAS.add(k); } catch (e) {}
function ponerArea(k, on){ on ? AREAS.add(k) : AREAS.delete(k); try { localStorage.setItem("satTolima.cuencas.areas", JSON.stringify([...AREAS])); } catch (e) {} oyentes.forEach(f => f()); }
let agP = null, arP = null, GRUPOS = [];
const areasGrupos = () => agP ||= getJSON(D + "areas-grupos.json").then(a => { GRUPOS = a.grupos || []; return a; }).catch(() => { agP = null; return {grupos:[]}; });
const areas = () => arP ||= getJSON(D + "areas.json").then(a => {
    for (const f of a.fc.features) { const g = a.grupos[f.properties.g]; f._b = bbox(f.geometry); Object.assign(f.properties, {k:g.k, c:g.c, gn:g.n}); }
    return a; }).catch(e => { arP = null; throw e; });
const SECCION = {runap:"Áreas protegidas (RUNAP)", eco:"Ecosistemas estratégicos", ley2:"Reserva Forestal Central (Ley 2ª de 1959)"};
const nomCorto = g => g.sec === "ley2" ? (s => s[0].toUpperCase() + s.slice(1))(g.n.replace(/^Reserva Forestal Central Ley 2ª,\s*/, "")) : g.n;
function htmlArea(p){ return `<b>${esc(p.n)}</b>${p.gn !== p.n ? `<br>${esc(p.gn)}` : ""}${p.d ? `<br>${esc(p.d)}` : ""}<br>Este polígono: ${fmt(p.ha, p.ha < 10 ? 1 : 0)} ha`; }
// "Solo el límite": the POMCA outlines and nothing else (no rivers, streams, zoning or areas)
const soloLimite = () => !VER.rios && !VER.afl && !VER.zon && !AREAS.size;
function ponerSolo(on){
  if (on) { VER.rios = VER.afl = VER.zon = false; AREAS.clear(); } else { VER.rios = VER.afl = true; }
  try { localStorage.setItem("satTolima.cuencas.ver", JSON.stringify(VER)); localStorage.setItem("satTolima.cuencas.areas", "[]"); } catch (e) {}
  oyentes.forEach(f => f()); }
// the options box (tablero and every 3D view): drawn once, then only the ticks and the zoning legend change, so it stays quick
let areasAbiertas = null;
async function panelPomcas(el){
  const [I, zl, AG] = await Promise.all([pomcas(), zonLista(), areasGrupos()]);
  const fs = [...I.pomca.features].sort((a, b) => a.properties.nom.localeCompare(b.properties.nom, "es"));
  const chk = (attr, txt, extra = "") => `<label${extra}><input type="checkbox" ${attr}> ${txt}</label>`;
  let secs = "", sec = null;
  for (const g of AG.grupos) { if (g.sec !== sec) { sec = g.sec; secs += `<div class="cuz-z">${esc(SECCION[sec] || sec)}</div>`; }
    secs += `<label title="${esc(g.n)} (${g.cuantos} polígonos)"><input type="checkbox" data-a="${esc(g.k)}"><i class="cua-sw" style="background:${g.c}"></i> ${esc(nomCorto(g))}</label>`; }
  if (areasAbiertas === null) areasAbiertas = AREAS.size > 0;
  el.innerHTML = `<div class="cup-v">${chk('data-s', "<b>Solo el límite de los POMCA</b>", ' class="cup-solo"')}${chk('data-v="rios"', "Ríos principales")}${chk('data-v="afl"', "Quebradas (afluentes)")}`
    + (zl.length ? chk('data-v="zon"', `Zonificación ambiental (${zl.length} POMCA)`) : "") + `</div>` + (zl.length ? `<div class="cuz-w"></div>` : "")
    + (AG.grupos.length ? `<details class="cup-a"${areasAbiertas ? " open" : ""}><summary>Áreas protegidas y ecosistemas <span class="cua-n"></span></summary><div class="cup-al">${secs}<div class="cua-f">Fuente: Cortolima (RUNAP, humedales, bosque seco IAvH, páramos MADS, Ley 2ª MADS)</div></div></details>` : "")
    + `<div class="cup-h"><b>POMCA</b><span><button type="button" data-t="1">Todas</button><button type="button" data-t="0">Ninguna</button></span></div>`
    + `<div class="cup-l">${fs.map(f => chk(`data-n="${esc(f.properties.nom)}"`, esc(f.properties.nom))).join("")}</div>`;
  const ley = el.querySelector(".cuz-w"), cuenta = el.querySelector(".cua-n"); let leyH = null;
  const det = el.querySelector("details"); if (det) det.ontoggle = () => { areasAbiertas = det.open; };
  const sync = () => {
    for (const i of el.querySelectorAll("input")) { const d = i.dataset;
      i.checked = "s" in d ? soloLimite() : d.v ? !!VER[d.v] : d.a ? AREAS.has(d.a) : d.n ? !apagada(d.n) : i.checked; }
    if (ley) { const h = VER.zon ? leyendaZon() : ""; if (h !== leyH) { ley.innerHTML = leyH = h; } }
    if (cuenta) cuenta.textContent = AREAS.size ? `(${AREAS.size})` : "";
  };
  sync();
  el.onclick = e => { const b = e.target.closest("button[data-t]"); if (b) todas(b.dataset.t === "1", I); };
  el.onchange = e => { const i = e.target.closest("input"); if (!i) return; const d = i.dataset;
    if ("s" in d) ponerSolo(i.checked); else if (d.v) ponerVer(d.v, i.checked); else if (d.a) ponerArea(d.a, i.checked); else if (d.n) ponerPomca(d.n, i.checked); };
  const f = () => { if (!el.isConnected) { oyentes.delete(f); return; } sync(); }; oyentes.add(f);
}
let pomP = null;
const pomcas = () => pomP ||= indice().then(I => { for (const f of I.pomca.features) { f._b = bbox(f.geometry); f._lab = etiquetaPt(f.geometry); f.properties.nom = f.properties.pom = nombrePomca(f.properties.n); }
    for (const f of I.rios.features) { f._b = bbox(f.geometry); const c = f.geometry.coordinates, v = f.geometry.type === "LineString" ? c[Math.floor(c.length / 2)] : c[0][Math.floor(c[0].length / 2)];
      const pm = f.properties.pcod ? null : pomcaEn(I, v[0], v[1]); f.properties.pom = f.properties.pcod ? pomPorCod(I, f.properties.pcod) || "" : pm ? pm.properties.nom : ""; }
    return I; })
  .catch(e => { pomP = null; throw e; });
const pomcaEn = (I, x, y) => I.pomca.features.find(f => x >= f._b[0] && x <= f._b[2] && y >= f._b[1] && y <= f._b[3] && inPoly(x, y, f.geometry));
const subzonasEn = (I, b) => I.szh.filter(s => cruza(s.b, b)).map(s => s.cod);

function htmlPomca(f){ const p = f.properties;
  return `<b>POMCA ${esc(p.nom)}</b>${p.cod ? ` <span style="color:#333">(${esc(p.cod)})</span>` : ""}${p.est ? `<br>${esc(estado(p.est))}` : ""}${p.ha ? `<br>Área: ${fmt(p.ha)} ha (${fmt(p.ha / 100)} km²)` : ""}`; }
function htmlMc(f, pom){ const p = f.properties;
  return `<b>Microcuenca ${esc(p.n || "sin nombre")}</b>`
    + (p.n1 ? `<br>Subcuenca: ${esc(p.n1)}` : "") + (p.n2 && p.n2 !== p.n ? `<br>Cuenca de: ${esc(p.n2)}` : "")
    + `<br>Código: ${esc(p.cod)} · ${fmt(p.km2, p.km2 < 10 ? 1 : 0)} km²` + (pom ? `<br>POMCA ${esc(pom.properties.nom)}` : ""); }
function htmlRio(f){ const p = f.properties;
  const tipo = p.o === 1 && p.n && !esQda(p.n) ? "Río" : p.o === 1 ? "Corriente principal de su microcuenca" : "Quebrada (afluente)";
  return `<b>${esc(p.n ? etqRio(p.n) : "Corriente sin nombre")}</b><br>${tipo}${p.cod ? ` · código ${esc(p.cod)}` : ""}${p.pom ? `<br>Cuenca (POMCA): ${esc(p.pom)}` : ""}`; }
const nota = `<br><span style="color:#26323a;font-size:12px">${FUENTE}</span>`;

// ================= Leaflet (tablero) =================
// [lon, lat] rings → Web Mercator (0..1) once per feature, so redrawing thousands of streams is only multiply and add
const merc = g => { const r1 = r => { const a = new Float64Array(r.length * 2);
    for (let i = 0; i < r.length; i++) { const s = Math.sin(r[i][1] * Math.PI / 180); a[2 * i] = r[i][0] / 360 + .5; a[2 * i + 1] = .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); } return a; };
  const c = g.coordinates; return g.type === "LineString" ? [r1(c)] : g.type === "MultiLineString" || g.type === "Polygon" ? c.map(r1) : g.type === "MultiPolygon" ? c.flat().map(r1) : []; };
const MM = new WeakMap();   // feature → its Mercator rings (kept off the feature: features also go to MapLibre's workers)
const mercDe = f => { let m = MM.get(f); if (!m) MM.set(f, m = merc(f.geometry)); return m; };
function leaflet(){
  const g = L.layerGroup(); let map = null, I = null, rend = null, A = null, labs = L.layerGroup(), mcLabs = L.layerGroup(), carg = new Set();
  let pomL = null; const det = new Map(), mkP = new Map(), zonD = new Map();   // subzona → szh data, POMCA → label marker, POMCA cod → zonificación
  let enVista = new Set(), zonVis = new Set();   // subzonas and zonificaciones drawn now
  const SAT = () => typeof SATBASE !== "undefined" && SATBASE;
  const NO = {opacity:0, fillOpacity:0};
  const styPom = f => apagada(f.properties.pom) ? NO : {color:SAT() ? "#e3f2fd" : "#0d3b8c", weight:3.2, opacity:.95, fill:false, dashArray:null};
  const zDet = 10, zAfl = 11;
  // ---- one canvas below the POMCA outlines for zoning, protected areas and every stream: drawn straight (no Leaflet layer per
  // feature, which made the tablero slow with tens of thousands of quebradas), only what is in view, vertices closer than a pixel skipped
  const Lienzo = L.Layer.extend({
    onAdd(m){ const c = this._c = L.DomUtil.create("canvas", "leaflet-zoom-animated"); c.style.pointerEvents = "none";
      const pn = m.getPane("cuencas"); pn.insertBefore(c, pn.firstChild); m.on("viewreset resize", this.redibujar, this); m.on("zoomanim", this._anim, this); this.redibujar(); },
    onRemove(m){ m.off("viewreset resize", this.redibujar, this); m.off("zoomanim", this._anim, this); this._c.remove(); },
    _anim(e){ if (this._bn) L.DomUtil.setTransform(this._c, this._map._latLngBoundsToNewLayerBounds(this._bn, e.zoom, e.center).min, this._map.getZoomScale(e.zoom)); },
    redibujar(){
      const m = this._map; if (!m) return; const c = this._c, s = m.getSize(), P = .2, dpr = Math.min(devicePixelRatio || 1, 2);
      const tl = L.point(-s.x * P, -s.y * P).round(), w = Math.round(s.x * (1 + 2 * P)), h = Math.round(s.y * (1 + 2 * P));
      L.DomUtil.setPosition(c, m.containerPointToLayerPoint(tl));
      if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; c.style.width = w + "px"; c.style.height = h + "px"; }
      const nw = m.containerPointToLatLng(tl), se = m.containerPointToLatLng(tl.add([w, h])); this._bn = L.latLngBounds(nw, se);
      const z = m.getZoom(), S = 256 * 2 ** z, o = m.project(nw, z), ctx = c.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); ctx.lineJoin = ctx.lineCap = "round";
      pintar(ctx, {S, ox:o.x, oy:o.y, B:[nw.lng, se.lat, se.lng, nw.lat], z});
    }});
  const lienzo = new Lienzo();
  // add a feature's rings to the current path (pixels), dropping vertices under ~0.7 px apart
  function ruta(ctx, f, V, cerrar){ const mm = mercDe(f), {S, ox, oy} = V;
    for (const a of mm) { let px = a[0] * S - ox, py = a[1] * S - oy; ctx.moveTo(px, py); const n = a.length;
      for (let i = 2; i < n; i += 2) { const x = a[i] * S - ox, y = a[i + 1] * S - oy; if (i < n - 2 && Math.abs(x - px) + Math.abs(y - py) < .7) continue; ctx.lineTo(x, y); px = x; py = y; }
      if (cerrar) ctx.closePath(); } }
  const lineas = (ctx, fs, V, color, ancho, alfa) => { ctx.beginPath(); let n = 0;
    for (const f of fs) if (cruza(f._b, V.B) && lineaVisible(f.properties)) { ruta(ctx, f, V, false); n++; }
    if (n) { ctx.strokeStyle = color; ctx.lineWidth = ancho; ctx.globalAlpha = alfa; ctx.stroke(); } };
  // polygons by colour: fill, then a thin edge of the same colour
  function poligonos(ctx, fs, V, relleno, borde, ancho){ const por = new Map();
    for (const f of fs) if (cruza(f._b, V.B)) { const c = f.properties.c; (por.get(c) || por.set(c, []).get(c)).push(f); }
    for (const [c, l] of por) { ctx.beginPath(); for (const f of l) ruta(ctx, f, V, true);
      ctx.fillStyle = c; ctx.globalAlpha = relleno; ctx.fill("evenodd"); if (borde) { ctx.strokeStyle = c; ctx.globalAlpha = borde; ctx.lineWidth = ancho; ctx.stroke(); } } }
  const priDe = cod => det.get(cod)?.pri || [], aflDe = cod => det.get(cod)?.afl || [];
  function pintar(ctx, V){
    if (!I || !map) return; const sat = SAT();
    if (VER.zon) for (const cod of zonVis) { const z = zonD.get(cod); if (z) poligonos(ctx, z.fc.features.filter(f => !apagada(f.properties.pom)), V, .45, V.z >= 10 ? .9 : 0, .6); }
    if (A && AREAS.size) poligonos(ctx, A.fc.features.filter(f => AREAS.has(f.properties.k)), V, sat ? .32 : .26, .95, V.z >= 11 ? 1.6 : 1.1);
    if (V.z < zDet) lineas(ctx, I.rios.features, V, sat ? "#7fd3ff" : "#1565c0", 2, .9);
    else { if (V.z >= zAfl && VER.afl) for (const cod of enVista) lineas(ctx, aflDe(cod), V, sat ? "#b3e5fc" : "#4f8fd6", 1, .8);
      if (VER.rios) for (const cod of enVista) lineas(ctx, priDe(cod), V, sat ? "#7fd3ff" : "#1565c0", 2.2, .95); }
    ctx.globalAlpha = 1;
  }
  function dibujarPomca(){
    if (pomL) return;
    pomL = L.geoJSON(I.pomca, {renderer:rend, interactive:false, style:styPom}).addTo(g);
    for (const f of I.pomca.features) if (f._lab) mkP.set(f, L.marker([f._lab[1], f._lab[0]], {interactive:false, keyboard:false,
      icon:L.divIcon({className:"cu-lab", html:`<span>Cuenca ${esc(f.properties.nom)}</span>`, iconSize:null})}).addTo(labs));
    labs.addTo(g);
  }
  async function actualizar(){
    if (!map || !map.hasLayer(g) || !I) return;
    const z = map.getZoom(), b = map.getBounds(), B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    for (const f of I.pomca.features) { const e = mkP.get(f)?.getElement(); if (e) e.style.display = z >= 9 && z < 12 && !apagada(f.properties.nom) ? "" : "none"; }
    // streams of the subzonas in view (only when rivers or quebradas are on), loaded when first needed
    const quiero = z >= zDet && (VER.rios || VER.afl) ? subzonasEn(I, B) : [];
    enVista = new Set(quiero.filter(c => det.has(c)));
    for (const cod of quiero) if (!det.has(cod) && !carg.has(cod)) { carg.add(cod);
      szh(cod).then(d => { carg.delete(cod); det.set(cod, {d, pri:d.dr.features.filter(f => f.properties.o === 1), afl:d.dr.features.filter(f => f.properties.o !== 1)}); actualizar(); })
        .catch(() => carg.delete(cod)); }
    if (AREAS.size && !A && !carg.has("areas")) { carg.add("areas"); areas().then(a => { A = a; carg.delete("areas"); lienzo.redibujar(); }).catch(() => carg.delete("areas")); }
    // zonificación ambiental (when switched on)
    const zq = VER.zon && z >= 9 ? await zonEn(I, B) : [];
    verZonVistas(g, zq); zonVis = new Set(zq.filter(c => zonD.has(c)));
    for (const cod of zq) if (!zonD.has(cod) && !carg.has("z" + cod)) { carg.add("z" + cod);
      zonif(cod).then(zd => { carg.delete("z" + cod); zonD.set(cod, zd); actualizar(); }).catch(() => carg.delete("z" + cod)); }
    lienzo.redibujar(); pomL?.bringToFront();
    etiquetasMc(z, B);
  }
  // river names along the main rivers in view (italic blue, so they read as rivers and not as basins)
  function etiquetasMc(z, B){
    mcLabs.clearLayers(); if (!VER.rios || z < 10) return;
    const vistos = new Set(), pts = []; let n = 0;
    for (const cod of enVista) for (const f of priDe(cod)) { const p = f.properties; if (n > 40 || !esRio(p) || apagada(p.pom) || vistos.has(p.n) || !cruza(f._b, B)) continue;
      const v = mitad(f.geometry); if (v[0] < B[0] || v[0] > B[2] || v[1] < B[1] || v[1] > B[3]) continue;
      const c = map.latLngToContainerPoint([v[1], v[0]]); if (!lejos(pts, c.x, c.y)) continue; pts.push([c.x, c.y]); vistos.add(p.n); n++;
      L.marker([v[1], v[0]], {interactive:false, keyboard:false, icon:L.divIcon({className:"cu-lab cu-rio", html:`<span>${esc(etqRio(p.n))}</span>`, iconSize:null})}).addTo(mcLabs); }
  }
  // ☰ options box (switch each POMCA, the streams, zoning and areas on or off) while the layer is on
  const ctl = L.control({position:"topright"});
  ctl.onAdd = () => { const d = L.DomUtil.create("div", "irleg cu-ctl" + (map.getSize().x < 600 || document.body.classList.contains("smode") ? " min" : ""));
    const ln = (c, w, t) => `<div class="r"><svg viewBox="0 0 22 8" width="22" height="8"><path d="M1 4H21" stroke="${c}" stroke-width="${w}"/></svg><span>${t}</span></div>`;
    d.innerHTML = `<button type="button" class="iropen" title="Mostrar la leyenda y activar o desactivar cada POMCA">🏞️ Cuencas POMCA</button><button type="button" class="irx" aria-label="Cerrar" title="Cerrar">✕</button><div class="hd">Cuencas POMCA</div>${ln("#0d3b8c", 3.2, "Límite de la cuenca (POMCA)")}${ln("#1565c0", 2.2, "Río principal")}${ln("#4f8fd6", 1, "Quebrada (al acercar)")}<div class="cup"></div>`;
    d.querySelector(".iropen").onclick = () => d.classList.remove("min"); d.querySelector(".irx").onclick = () => d.classList.add("min");
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); panelPomcas(d.querySelector(".cup")); return d; };
  let tCambio = 0;
  const alCambio = () => { pomL?.setStyle(styPom); cancelAnimationFrame(tCambio); tCambio = requestAnimationFrame(() => actualizar()); };
  const restyle = () => { pomL?.setStyle(styPom); lienzo.redibujar(); };
  // nearest drawn stream within 6 px of the tap (pixel distance to each segment)
  function rioCerca(ll){
    const z = map.getZoom(), S = 256 * 2 ** z, P = map.project(ll, z), tol = 6, td = tol * 360 / S;
    const Bx = [ll.lng - td, ll.lat - td, ll.lng + td, ll.lat + td]; let best = null, bd = tol * tol;
    const mira = fs => { for (const f of fs) { if (!cruza(f._b, Bx) || !lineaVisible(f.properties)) continue;
      for (const a of mercDe(f)) for (let i = 2; i < a.length; i += 2) {
        const x1 = a[i - 2] * S - P.x, y1 = a[i - 1] * S - P.y, x2 = a[i] * S - P.x, y2 = a[i + 1] * S - P.y, dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
        const t = L2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / L2)) : 0, ex = x1 + t * dx, ey = y1 + t * dy, d2 = ex * ex + ey * ey;
        if (d2 < bd) { bd = d2; best = f; } } } };
    if (z < zDet) mira(I.rios.features);
    else for (const cod of enVista) { if (VER.rios) mira(priDe(cod)); if (VER.afl && z >= zAfl) mira(aflDe(cod)); }
    return best;
  }
  // smallest polygon under the tap (they can overlap: e.g. a threat zone inside a protected area)
  const menor = (fs, x, y) => { let best = null; for (const f of fs) { const p = f.properties;
    if (x < f._b[0] || x > f._b[2] || y < f._b[1] || y > f._b[3] || !inPoly(x, y, f.geometry)) continue; if (!best || p.ha < best.properties.ha) best = f; } return best; };
  // taps (capture phase, like Vías): a stream within a few pixels, else a protected area, the zoning, the POMCA; otherwise the map below gets the tap
  function onClick(ev){
    if (!I || !map.hasLayer(g) || map.getContainer().classList.contains("measuring") || ev.target.closest(".leaflet-control, .leaflet-popup, .leaflet-marker-icon, .leaflet-marker-pane")) return;
    if (map.dragging && map.dragging.moved()) return;
    const ll = map.mouseEventToLatLng(ev), x = ll.lng, y = ll.lat;
    let html = null; const r = rioCerca(ll); if (r) html = htmlRio(r);
    if (!html && A && AREAS.size) { const f = menor(A.fc.features.filter(f => AREAS.has(f.properties.k)), x, y); if (f) html = htmlArea(f.properties); }
    if (!html && VER.zon) { const f = menor([...zonVis].flatMap(c => zonD.get(c)?.fc.features || []).filter(f => !apagada(f.properties.pom)), x, y); if (f) html = htmlZon(f.properties); }
    let pom = pomcaEn(I, x, y); if (pom && apagada(pom.properties.nom)) pom = null;
    if (!html && pom) html = htmlPomca(pom);
    if (!html) return;
    ev.stopPropagation(); L.popup({maxWidth:300}).setLatLng(ll).setContent(html + nota).openOn(map);
  }
  g.on("add", async () => {
    map = g._map;
    if (!map.getPane("cuencas")) { const pn = map.createPane("cuencas"); pn.style.zIndex = 405; pn.style.pointerEvents = "none"; }
    rend ||= L.canvas({padding:.3, tolerance:6, pane:"cuencas"});
    if (!document.getElementById("cu-css")) { const s = document.createElement("style"); s.id = "cu-css";
      s.textContent = `.cu-lab{pointer-events:none;white-space:nowrap}.cu-lab span{display:inline-block;transform:translate(-50%,-50%);font:700 12px "IBM Plex Sans",system-ui,sans-serif;color:#0d3b8c;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff;letter-spacing:.2px}
.cu-lab.cu-rio span{font:italic 700 12px "IBM Plex Sans",system-ui,sans-serif;color:#0b5ea8;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 3px #fff}
.cu-ctl{max-width:250px}.cu-ctl.min .irx{display:none}.cu-ctl:not(.min) .iropen{display:none}` + CSS_PANEL(".cu-ctl", "min(440px,calc(100vh - 260px))"); document.head.appendChild(s); }
    map.getContainer().addEventListener("click", onClick, true);
    map.on("moveend", actualizar); map.on("baselayerchange", restyle); oyentes.add(alCambio); ctl.addTo(map);
    mcLabs.addTo(g); g.addLayer(lienzo);
    try { I = await pomcas(); dibujarPomca(); actualizar(); } catch (e) { console.warn("Cuencas:", e); }
  });
  g.on("remove", () => { if (!map) return; oyentes.delete(alCambio); ctl.remove(); map.getContainer().removeEventListener("click", onClick, true); map.off("moveend", actualizar); map.off("baselayerchange", restyle); });
  g.getAttribution = () => FUENTE;
  return g;
}
// the options box, same look in the tablero control and the 3D views: the POMCA list scrolls on its own, so Todas / Ninguna always show
const CSS_PANEL = (raiz, alto) => `
${raiz} .cup{display:flex;flex-direction:column;max-height:${alto};min-width:200px;overflow:hidden}
${raiz} .cup label{display:flex;gap:6px;align-items:center;font-size:12px;line-height:1.3;padding:2px 0;cursor:pointer}
${raiz} .cup-v{flex:none}
${raiz} .cuz-w{flex:0 1 auto;min-height:0;overflow:auto;border-bottom:1px solid #dde3e8;margin-bottom:4px;padding-bottom:3px}${raiz} .cuz-w:empty{display:none}
${raiz} .cup-solo{border-bottom:1px dashed #dde3e8;margin-bottom:2px}
${raiz} .cuz{margin:3px 0 4px 20px;font-size:11px;line-height:1.25}
${raiz} .cuz-z{font-weight:700;margin:4px 0 1px;color:#24323d;font-size:11px}
${raiz} .cuz-r{display:flex;gap:5px;align-items:center;padding:1px 0}${raiz} .cuz-r i,${raiz} .cua-sw{flex:0 0 14px;height:10px;border:1px solid #0003;border-radius:2px}
${raiz} .cup-a{border-top:1px solid #dde3e8;border-bottom:1px solid #dde3e8;margin:2px 0 4px;padding:2px 0 3px;flex:0 1 auto;min-height:24px;overflow:auto}
${raiz} .cup-a summary{cursor:pointer;font-weight:700;font-size:12px;color:#0b2a5b;padding:2px 0}
${raiz} .cup-al{padding-left:2px}${raiz} .cup-al label{font-size:11.5px}
${raiz} .cua-f{font-size:10px;color:#4a5a66;margin:4px 0 2px}
${raiz} .cup-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:2px 0 4px;flex:none}
${raiz} .cup-h button{font:600 11px "IBM Plex Sans",system-ui,sans-serif;border:1px solid #c9d1d8;background:#fff;color:#17221f;border-radius:6px;padding:2px 8px;margin-left:3px;cursor:pointer}
${raiz} .cup-l{overflow:auto;min-height:96px;flex:1 1 auto}`;

// ================= MapLibre (vista 3D compartida, edif3d.js) =================
function ml(m, host, opts = {}){
  let on = false; try { on = localStorage.getItem("satTolima.cuencas3d") === "1"; } catch (e) {}
  let I = null, labs = [], pop = null, t = 0;
  const cargadas = new Set(), MC = {type:"FeatureCollection", features:[]}, DR = {type:"FeatureCollection", features:[]};
  const ZON = {type:"FeatureCollection", features:[]}, zcarg = new Set();
  const AR = {type:"FeatureCollection", features:[]}; let arCarg = false;
  const LAYERS = ["cu-zon-f", "cu-zon-l", "cu-area-f", "cu-area-l", "cu-dr2", "cu-dr1-h", "cu-dr1", "cu-rios", "cu-pom-h", "cu-pom"];
  const antes = () => opts.antes?.() ?? (m.getLayer("edif") ? "edif" : undefined);
  // layers whose group is switched off are hidden (visibility none: a constant false filter still drew them in MapLibre 5.24);
  // POMCA switched off are left out of every layer by the filter
  const mostrar = id => id.startsWith("cu-area") ? AREAS.size > 0 : id.startsWith("cu-zon") ? VER.zon : id === "cu-dr2" ? VER.afl : id === "cu-dr1" || id === "cu-dr1-h" || id === "cu-rios" ? VER.rios : true;
  const filtro = (base, id) => { if (id.startsWith("cu-area")) return ["in", ["get", "k"], ["literal", [...AREAS]]];
    const off = ["!", ["in", ["get", "pom"], ["literal", [...OFF]]]]; return base ? ["all", base, off] : off; };
  const BASEF = {"cu-dr2":["!=", ["get", "o"], 1], "cu-dr1-h":["==", ["get", "o"], 1], "cu-dr1":["==", ["get", "o"], 1]};
  const visibles = () => { for (const id of LAYERS) if (m.getLayer(id)) { const v = on && mostrar(id) ? "visible" : "none"; if (m.getLayoutProperty(id, "visibility") !== v) m.setLayoutProperty(id, "visibility", v); } };
  const filtrar = () => { for (const id of LAYERS) if (m.getLayer(id)) m.setFilter(id, filtro(BASEF[id], id)); visibles(); };
  // floating ☰ list of POMCA (on/off each) while the cuencas show
  const caja = document.createElement("div"); caja.className = innerWidth < 700 ? "cu3-box min" : "cu3-box"; caja.hidden = true;
  caja.innerHTML = `<button type="button" class="cu3-t" title="Activar o desactivar cada POMCA, los ríos y las quebradas">🏞️ POMCA, quebradas y áreas <span>${innerWidth < 700 ? "▸" : "▾"}</span></button><div class="cup"></div>`;
  caja.querySelector(".cu3-t").onclick = () => { caja.classList.toggle("min"); caja.querySelector(".cu3-t span").textContent = caja.classList.contains("min") ? "▸" : "▾"; };
  host.appendChild(caja); panelPomcas(caja.querySelector(".cup")).catch(() => {});
  const alCambio = () => { if (!caja.isConnected) { oyentes.delete(alCambio); return; } filtrar(); etiquetas(); pop?.remove(); if (on && VER.zon) cargarZon(); if (on) cargarAreas(); }; oyentes.add(alCambio);
  function capas(){
    if (!m.style?._loaded) { m.once("styledata", () => api.refresh()); return; }   // (isStyleLoaded() is false while tiles load)
    if (!m.getSource("cu-pom")) {
      m.addSource("cu-pom", {type:"geojson", data:I ? I.pomca : MC, attribution:FUENTE});
      m.addSource("cu-rios", {type:"geojson", data:I ? I.rios : MC});
      m.addSource("cu-mc", {type:"geojson", data:MC}); m.addSource("cu-dr", {type:"geojson", data:DR}); m.addSource("cu-zon", {type:"geojson", data:ZON}); m.addSource("cu-area", {type:"geojson", data:AR});
      const b = antes(), vis = {visibility:on ? "visible" : "none"};
      m.addLayer({id:"cu-zon-f", type:"fill", source:"cu-zon", layout:vis, paint:{"fill-color":["get", "c"], "fill-opacity":.42}}, b);
      m.addLayer({id:"cu-zon-l", type:"line", source:"cu-zon", minzoom:10, layout:vis, paint:{"line-color":["get", "c"], "line-width":.7, "line-opacity":.9}}, b);
      m.addLayer({id:"cu-area-f", type:"fill", source:"cu-area", layout:vis, paint:{"fill-color":["get", "c"], "fill-opacity":.3}}, b);
      m.addLayer({id:"cu-area-l", type:"line", source:"cu-area", layout:vis, paint:{"line-color":["get", "c"], "line-width":["interpolate", ["linear"], ["zoom"], 8, .8, 13, 2], "line-opacity":.95}}, b);
      // (microcuencas are not drawn: Jack 2026-12-20, only the POMCA outline and its streams)
      m.addLayer({id:"cu-dr2", type:"line", source:"cu-dr", filter:["!=", ["get", "o"], 1], minzoom:10.5, layout:{...vis, "line-cap":"round", "line-join":"round"},
        paint:{"line-color":"#9fdcff", "line-width":["interpolate", ["linear"], ["zoom"], 10.5, .6, 14, 1.8], "line-opacity":.9}}, b);
      m.addLayer({id:"cu-dr1-h", type:"line", source:"cu-dr", filter:["==", ["get", "o"], 1], layout:{...vis, "line-cap":"round", "line-join":"round"},
        paint:{"line-color":"#062a52", "line-width":["interpolate", ["linear"], ["zoom"], 9, 2.4, 14, 5.5], "line-opacity":.45}}, b);
      m.addLayer({id:"cu-dr1", type:"line", source:"cu-dr", filter:["==", ["get", "o"], 1], layout:{...vis, "line-cap":"round", "line-join":"round"},
        paint:{"line-color":"#3fb6ff", "line-width":["interpolate", ["linear"], ["zoom"], 9, 1.3, 14, 3.4]}}, b);
      m.addLayer({id:"cu-rios", type:"line", source:"cu-rios", maxzoom:9.5, layout:{...vis, "line-cap":"round", "line-join":"round"},
        paint:{"line-color":"#3fb6ff", "line-width":1.4, "line-opacity":.95}}, b);
      m.addLayer({id:"cu-pom-h", type:"line", source:"cu-pom", layout:{...vis, "line-join":"round"}, paint:{"line-color":"#ffffff", "line-width":5.5, "line-opacity":.55}}, b);
      m.addLayer({id:"cu-pom", type:"line", source:"cu-pom", layout:{...vis, "line-join":"round"}, paint:{"line-color":"#0d3b8c", "line-width":2.6}}, b);
      filtrar();
    }
  }
  const setData = () => { m.getSource("cu-mc")?.setData(MC); m.getSource("cu-dr")?.setData(DR); m.getSource("cu-zon")?.setData(ZON); m.getSource("cu-area")?.setData(AR); };
  // protected areas and ecosystems: one file for the whole Tolima, loaded the first time a group is switched on
  async function cargarAreas(){ if (!AREAS.size || arCarg) return; arCarg = true;
    try { const a = await areas(); AR.features = a.fc.features; setData(); } catch (e) { arCarg = false; } }
  async function cargarZon(){
    if (!I || !VER.zon || m.getZoom() < 8.5) { verZonVistas(m, []); return; }
    const b = m.getBounds(), cods = await zonEn(I, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    verZonVistas(m, cods);
    for (const cod of cods) { if (zcarg.has(cod)) continue; zcarg.add(cod);
      try { const z = await zonif(cod); ZON.features.push(...z.fc.features); setData(); } catch (e) { zcarg.delete(cod); } }
  }
  async function cargar(){
    if (!on) return;
    try { I ||= await pomcas(); } catch (e) { opts.onEstado?.("🏞️ No se pudieron cargar las cuencas: " + e.message); return; }
    capas(); m.getSource("cu-pom")?.setData(I.pomca); m.getSource("cu-rios")?.setData(I.rios); etiquetas();
    cargarZon(); cargarAreas();
    if (m.getZoom() < 8.5) { rioLabs(); return; }
    const b = m.getBounds(), B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const nuevos = subzonasEn(I, B).filter(c => !cargadas.has(c)).slice(0, 4);
    for (const cod of nuevos) { cargadas.add(cod);
      try { const d = await szh(cod); MC.features.push(...d.mc.features); DR.features.push(...d.dr.features); setData(); }
      catch (e) { cargadas.delete(cod); } }
    rioLabs();
  }
  function etiquetas(){
    labs.forEach(k => k.remove()); labs = []; if (!on || !I) return rioLabs();   // off: the river names go too
    for (const f of I.pomca.features) { if (!f._lab || apagada(f.properties.nom)) continue;
      const d = document.createElement("div"); d.className = "cu3-lab"; d.textContent = "Cuenca " + f.properties.nom;
      labs.push(new maplibregl.Marker({element:d}).setLngLat(f._lab).addTo(m)); }
    rioLabs();
    verLabs();
  }
  // names of the main rivers in view, italic blue on the line (only close in, at most 30)
  let rlabs = [];
  function rioLabs(){
    rlabs.forEach(k => k.remove()); rlabs = []; if (!on || !I || !VER.rios || m.getZoom() < 9.5) return;
    const b = m.getBounds(), B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], vistos = new Set();
    const pts = [];
    for (const f of DR.features) { const p = f.properties; if (rlabs.length >= 30 || !esRio(p) || apagada(p.pom) || vistos.has(p.n)) continue;
      const v = mitad(f.geometry); if (v[0] < B[0] || v[0] > B[2] || v[1] < B[1] || v[1] > B[3]) continue;
      const c = m.project(v); if (!lejos(pts, c.x, c.y)) continue; pts.push([c.x, c.y]); vistos.add(p.n);
      const d = document.createElement("div"); d.className = "cu3-rio"; d.textContent = etqRio(p.n);
      rlabs.push(new maplibregl.Marker({element:d}).setLngLat(v).addTo(m)); }
  }
  function vis(){ visibles(); etiquetas(); caja.hidden = !on; }
  function clic(e){
    if (!on || !I) return;
    const q = [[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]];   // thin lines: a few pixels around the tap
    const fs = m.queryRenderedFeatures(q, {layers:["cu-dr1", "cu-dr2", "cu-rios"].filter(id => m.getLayer(id))}).filter(Boolean)
      .sort((a, b) => (a.properties.n ? 0 : 1) - (b.properties.n ? 0 : 1));
    if (opts.rio && (fs.length || opts.enRio?.())) { if (opts.ocupado?.(e)) return; pop?.remove(); opts.rio(e, fs); return; }   // Visor de lluvia: «¿A dónde va esta agua?» (rio-abajo.js)
    const {lng:x, lat:y} = e.lngLat; let pom = pomcaEn(I, x, y); if (pom && apagada(pom.properties.nom)) pom = null;
    let html = null;
    if (fs.length) html = htmlRio({properties:fs[0].properties});
    if (!html && AREAS.size && m.getLayer("cu-area-f")) {
      const as = m.queryRenderedFeatures(e.point, {layers:["cu-area-f"]}).sort((a, b) => a.properties.ha - b.properties.ha);
      if (as.length) html = htmlArea(as[0].properties); }
    if (!html && VER.zon && m.getLayer("cu-zon-f")) {
      const zs = m.queryRenderedFeatures(e.point, {layers:["cu-zon-f"]}).sort((a, b) => a.properties.ha - b.properties.ha);
      if (zs.length) html = htmlZon(zs[0].properties); }
    if (!html) html = pom ? htmlPomca(pom) : null;
    if (!html || (opts.ocupado && opts.ocupado(e))) return;
    pop?.remove(); pop = new maplibregl.Popup({maxWidth:"300px"}).setLngLat(e.lngLat).setHTML(html + nota).addTo(m);
  }
  if (!document.getElementById("cu3-css")) { const s = document.createElement("style"); s.id = "cu3-css";
    s.textContent = `.cu3-box{position:absolute;right:10px;top:160px;z-index:3;background:#fffffff2;color:#17221f;border-radius:10px;box-shadow:0 2px 10px #0003;padding:6px 9px;font:12px "IBM Plex Sans",system-ui,sans-serif;max-width:260px}
.cu3-box .cu3-t{border:0;background:none;font:700 12px "IBM Plex Sans",system-ui,sans-serif;color:#0b2a5b;cursor:pointer;padding:2px 0;width:100%;text-align:left;display:flex;justify-content:space-between}
.cu3-box.min .cup{display:none!important}.cu3-box .cup{margin-top:4px}
#lluvia3d .cu3-box button,#edif3d .cu3-box button{color:#0b2a5b;background:#fff;border:1px solid #c9d1d8;padding:1px 6px;border-radius:6px;font:600 11px "IBM Plex Sans",system-ui,sans-serif}
#lluvia3d .cu3-box .cu3-t,#edif3d .cu3-box .cu3-t{border:0;background:none;font:700 12px "IBM Plex Sans",system-ui,sans-serif;padding:2px 0}
@media (max-width:600px){.cu3-box{top:auto;bottom:70px}}
.cu3-rio{pointer-events:none;font:italic 700 12.5px "IBM Plex Sans",system-ui,sans-serif;color:#e1f5ff;text-shadow:0 0 3px #01294f,0 0 3px #01294f,0 1px 2px #000;white-space:nowrap}
.cu3-lab{pointer-events:none;font:700 12.5px "IBM Plex Sans",system-ui,sans-serif;color:#fff;background:#0d3b8ccc;padding:2px 7px;border-radius:10px;white-space:nowrap;box-shadow:0 1px 4px #0005}` + CSS_PANEL(".cu3-box", "min(420px,calc(100vh - 230px))"); document.head.appendChild(s); }
  // POMCA names only once the view is close enough for them not to pile up
  const verLabs = () => { const z = m.getZoom(); for (const k of labs) k.getElement().style.display = z >= 8.6 ? "" : "none"; };
  m.on("zoom", verLabs);
  m.on("moveend", () => { clearTimeout(t); t = setTimeout(cargar, 300); });
  m.on("click", clic);
  const api = {
    get on(){ return on; },
    toggle(v){ on = v ?? !on; try { localStorage.setItem("satTolima.cuencas3d", on ? "1" : "0"); } catch (e) {} capas(); vis(); opts.onToggle?.(on); if (on) cargar(); else pop?.remove(); return on; },
    // after a style change (base map with setStyle): sources are gone, add them again
    refresh(){ capas(); vis(); if (on) cargar(); },
    leyenda: () => on ? [{n:"Límite de POMCA (Cortolima)", line:true, c:"#0d3b8c", w:3}, 
      ...(VER.rios ? [{n:"Ríos principales", line:true, c:"#3fb6ff", w:3}] : []), ...(VER.afl ? [{n:"Quebradas (al acercarse)", line:true, c:"#9fdcff", w:1.5}] : []),
      ...GRUPOS.filter(g => AREAS.has(g.k)).map(g => ({n:g.n, c:g.c, f:.3}))] : []
  };
  opts.onToggle?.(on); caja.hidden = !on; if (on) { capas(); cargar(); }
  return api;
}

window.Cuencas = {leaflet, ml, indice, szh, zonif, FUENTE, panelPomcas};
})();
