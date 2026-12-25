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
const FUENTE = 'Cuencas: <a href="https://sia.cortolima.gov.co" target="_blank" rel="noopener">CORTOLIMA</a> (límites de POMCA, drenajes 1:25.000 y zonificación ambiental de los POMCA)';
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
// list of POMCA with a checkbox each (and Todas / Ninguna), drawn into el; keeps itself in step with the other views
async function panelPomcas(el){
  const I = await pomcas();
  const fs = [...I.pomca.features].sort((a, b) => a.properties.nom.localeCompare(b.properties.nom, "es"));
  const zl = await zonLista(), zonNom = zl.length ? zl.length + " POMCA" : "";
  const pintar = () => { el.innerHTML = `<div class="cup-v"><label><input type="checkbox" data-v="rios"${VER.rios ? " checked" : ""}> Ríos principales</label><label><input type="checkbox" data-v="afl"${VER.afl ? " checked" : ""}> Quebradas (afluentes)</label>${zonNom ? `<label><input type="checkbox" data-v="zon"${VER.zon ? " checked" : ""}> Zonificación ambiental (${esc(zonNom)})</label>${VER.zon ? leyendaZon() : ""}` : ""}</div><div class="cup-h"><b>POMCA</b><span><button type="button" data-t="1">Todas</button><button type="button" data-t="0">Ninguna</button></span></div>`
    + fs.map(f => `<label><input type="checkbox" data-n="${esc(f.properties.nom)}"${apagada(f.properties.nom) ? "" : " checked"}> ${esc(f.properties.nom)}</label>`).join(""); };
  pintar();
  el.onclick = e => { const b = e.target.closest("button[data-t]"); if (b) todas(b.dataset.t === "1", I); };
  el.onchange = e => { const v = e.target.closest("input[data-v]"); if (v) return ponerVer(v.dataset.v, v.checked);
    const i = e.target.closest("input[data-n]"); if (i) ponerPomca(i.dataset.n, i.checked); };
  const f = () => { if (!el.isConnected) { oyentes.delete(f); return; } pintar(); }; oyentes.add(f);
}
let pomP = null;
const pomcas = () => pomP ||= indice().then(I => { for (const f of I.pomca.features) { f._b = bbox(f.geometry); f._lab = etiquetaPt(f.geometry); f.properties.nom = f.properties.pom = nombrePomca(f.properties.n); }
    for (const f of I.rios.features) { const c = f.geometry.coordinates, v = f.geometry.type === "LineString" ? c[Math.floor(c.length / 2)] : c[0][Math.floor(c[0].length / 2)];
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
function leaflet(){
  const g = L.layerGroup(); let map = null, I = null, rend = null, labs = L.layerGroup(), mcLabs = L.layerGroup(), carg = new Set();
  let pomL = null, riosL = null; const det = new Map(), mkP = new Map(), zonL = new Map();   // (markers kept apart: the features also go to MapLibre's workers)   // subzona → {mc, dr}
  const SAT = () => typeof SATBASE !== "undefined" && SATBASE;
  const NO = {opacity:0, fillOpacity:0};
  const sty = {
    pom: f => apagada(f.properties.pom) ? NO : {color:SAT() ? "#e3f2fd" : "#0d3b8c", weight:3.2, opacity:.95, fill:false, dashArray:null},
    rio: f => !lineaVisible(f.properties) ? NO : {color:SAT() ? "#7fd3ff" : "#1565c0", weight:2, opacity:.9},
    mc: f => apagada(f.properties.pom) ? NO : {color:f.properties.c, weight:1, opacity:.75, fillColor:f.properties.c, fillOpacity:SAT() ? .16 : .12},
    zon: f => apagada(f.properties.pom) ? NO : {color:f.properties.c, weight:.6, opacity:.9, fillColor:f.properties.c, fillOpacity:.45},
    dr: f => !lineaVisible(f.properties) ? NO : f.properties.o === 1 ? {color:SAT() ? "#7fd3ff" : "#1565c0", weight:2.2, opacity:.95} : {color:SAT() ? "#b3e5fc" : "#4f8fd6", weight:1, opacity:.8}};
  const zDet = 10, zAfl = 11;
  function dibujarPomca(){
    if (pomL) return;
    pomL = L.geoJSON(I.pomca, {renderer:rend, interactive:false, style:sty.pom}).addTo(g);
    riosL = L.geoJSON(I.rios, {renderer:rend, interactive:false, style:sty.rio});
    for (const f of I.pomca.features) if (f._lab) mkP.set(f, L.marker([f._lab[1], f._lab[0]], {interactive:false, keyboard:false,
      icon:L.divIcon({className:"cu-lab", html:`<span>Cuenca ${esc(f.properties.nom)}</span>`, iconSize:null})}).addTo(labs));
    labs.addTo(g);
  }
  async function actualizar(){
    if (!map || !map.hasLayer(g) || !I) return;
    const z = map.getZoom(), b = map.getBounds(), B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    for (const f of I.pomca.features) { const e = mkP.get(f)?.getElement(); if (e) e.style.display = z >= 9 && z < 12 && !apagada(f.properties.nom) ? "" : "none"; }
    const quiero = z >= zDet ? new Set(subzonasEn(I, B)) : new Set();
    // zonificación ambiental (when switched on), below the streams and outlines
    const zq = VER.zon && z >= 9 ? new Set(await zonEn(I, B)) : new Set();
    verZonVistas(g, zq);
    for (const [cod, l] of zonL) { const v = zq.has(cod); if (v !== g.hasLayer(l)) v ? g.addLayer(l) : g.removeLayer(l); }
    for (const cod of zq) if (!zonL.has(cod) && !carg.has("z" + cod)) { carg.add("z" + cod);
      zonif(cod).then(zd => { carg.delete("z" + cod); zonL.set(cod, L.geoJSON(zd.fc, {renderer:rend, interactive:false, style:sty.zon})); actualizar(); }).catch(() => carg.delete("z" + cod)); }
    // general view: main stream of each microcuenca for the whole department
    if (z < zDet) { if (!g.hasLayer(riosL)) g.addLayer(riosL); } else if (g.hasLayer(riosL)) g.removeLayer(riosL);
    for (const [cod, d] of det) { const on = quiero.has(cod);
      // (microcuencas are not drawn: Jack 2026-12-20, only the POMCA outline and its streams)
      const af = on && z >= zAfl; if (af !== g.hasLayer(d.afl)) af ? g.addLayer(d.afl) : g.removeLayer(d.afl);
      if (on !== g.hasLayer(d.pri)) on ? g.addLayer(d.pri) : g.removeLayer(d.pri); }
    for (const cod of quiero) if (!det.has(cod) && !carg.has(cod)) { carg.add(cod);
      szh(cod).then(d => { carg.delete(cod);
        det.set(cod, {d, mc:L.geoJSON(d.mc, {renderer:rend, interactive:false, style:sty.mc}),
          pri:L.geoJSON({type:"FeatureCollection", features:d.dr.features.filter(f => f.properties.o === 1)}, {renderer:rend, interactive:false, style:sty.dr}),
          afl:L.geoJSON({type:"FeatureCollection", features:d.dr.features.filter(f => f.properties.o !== 1)}, {renderer:rend, interactive:false, style:sty.dr})});
        actualizar(); }).catch(() => carg.delete(cod)); }
    for (const [, x] of det) { if (g.hasLayer(x.pri)) x.pri.bringToFront(); if (g.hasLayer(x.afl)) x.afl.bringToFront(); }
    if (riosL && g.hasLayer(riosL)) riosL.bringToFront();
    pomL?.bringToFront();
    etiquetasMc(z, B);
  }
  // river names along the main rivers in view (italic blue, so they read as rivers and not as basins)
  function etiquetasMc(z, B){
    mcLabs.clearLayers(); if (!VER.rios || z < 10) return;
    const vistos = new Set(); let n = 0;
    const fuentes = [...[...det.values()].filter(x => g.hasLayer(x.pri)).flatMap(x => x.d.dr.features.filter(f => f.properties.o === 1))];
    const pts = [];
    for (const f of fuentes) { const p = f.properties; if (n > 40 || !esRio(p) || apagada(p.pom) || vistos.has(p.n) || !cruza(f._b, B)) continue;
      const v = mitad(f.geometry); if (v[0] < B[0] || v[0] > B[2] || v[1] < B[1] || v[1] > B[3]) continue;
      const c = map.latLngToContainerPoint([v[1], v[0]]); if (!lejos(pts, c.x, c.y)) continue; pts.push([c.x, c.y]); vistos.add(p.n); n++;
      L.marker([v[1], v[0]], {interactive:false, keyboard:false, icon:L.divIcon({className:"cu-lab cu-rio", html:`<span>${esc(etqRio(p.n))}</span>`, iconSize:null})}).addTo(mcLabs); }
  }
  // ☰ POMCA list (switch each one on or off) while the layer is on
  const ctl = L.control({position:"topright"});
  ctl.onAdd = () => { const d = L.DomUtil.create("div", "irleg cu-ctl" + (map.getSize().x < 600 || document.body.classList.contains("smode") ? " min" : ""));
    const ln = (c, w, t) => `<div class="r"><svg viewBox="0 0 22 8" width="22" height="8"><path d="M1 4H21" stroke="${c}" stroke-width="${w}"/></svg><span>${t}</span></div>`;
    d.innerHTML = `<button type="button" class="iropen" title="Mostrar la leyenda y prender o apagar cada POMCA">🏞️ Cuencas POMCA</button><button type="button" class="irx" aria-label="Cerrar" title="Cerrar">✕</button><div class="hd">Cuencas POMCA</div>${ln("#0d3b8c", 3.2, "Límite de la cuenca (POMCA)")}${ln("#1565c0", 2.2, "Río principal")}${ln("#4f8fd6", 1, "Quebrada (al acercar)")}<div class="cup"></div>`;
    d.querySelector(".iropen").onclick = () => d.classList.remove("min"); d.querySelector(".irx").onclick = () => d.classList.add("min");
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); panelPomcas(d.querySelector(".cup")); return d; };
  const alCambio = () => { restyle(); if (map) { etiquetasMc(map.getZoom(), (b => [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])(map.getBounds())); actualizar(); } };
  function restyle(){ pomL?.setStyle(sty.pom); riosL?.setStyle(sty.rio); for (const [, x] of det) { x.mc.setStyle(sty.mc); x.pri.setStyle(sty.dr); x.afl.setStyle(sty.dr); } for (const [, l] of zonL) l.setStyle(sty.zon); }
  // taps (capture phase, like Vías): a stream within a few pixels, else the microcuenca, else the POMCA; otherwise the map below gets the tap
  function onClick(ev){
    if (!I || !map.hasLayer(g) || map.getContainer().classList.contains("measuring") || ev.target.closest(".leaflet-control, .leaflet-popup, .leaflet-marker-icon, .leaflet-marker-pane")) return;
    if (map.dragging && map.dragging.moved()) return;
    const ll = map.mouseEventToLatLng(ev), p = map.latLngToLayerPoint(ll), x = ll.lng, y = ll.lat, z = map.getZoom();
    let html = null;
    for (const lay of [riosL, ...[...det.values()].flatMap(x2 => [x2.pri, x2.afl])]) { if (html || !lay || !g.hasLayer(lay)) continue;
      lay.eachLayer(l => { if (html || !l._pxBounds) return; const b = l._pxBounds;
        if (p.x < b.min.x - 6 || p.x > b.max.x + 6 || p.y < b.min.y - 6 || p.y > b.max.y + 6) return;
        if (lineaVisible(l.feature.properties) && l._containsPoint(p)) html = htmlRio(l.feature); }); }
    let pom = pomcaEn(I, x, y); if (pom && apagada(pom.properties.nom)) pom = null;
    if (!html && VER.zon) for (const [, l] of zonL) { if (html || !g.hasLayer(l)) continue;
      // smallest polygon under the tap (they can overlap: e.g. a threat zone inside a protected area)
      let best = null; for (const k of l.getLayers()) { const f = k.feature, pp = f.properties;
        if (apagada(pp.pom) || x < f._b[0] || x > f._b[2] || y < f._b[1] || y > f._b[3] || !inPoly(x, y, f.geometry)) continue;
        if (!best || pp.ha < best.properties.ha) best = f; }
      if (best) html = htmlZon(best.properties); }
    if (!html && pom) html = htmlPomca(pom);
    if (!html) return;
    ev.stopPropagation(); L.popup({maxWidth:300}).setLatLng(ll).setContent(html + nota).openOn(map);
  }
  g.on("add", async () => {
    map = g._map;
    if (!map.getPane("cuencas")) { const pn = map.createPane("cuencas"); pn.style.zIndex = 405; pn.style.pointerEvents = "none"; }
    rend ||= L.canvas({padding:.3, tolerance:6, pane:"cuencas"});
    if (!document.getElementById("cu-css")) { const s = document.createElement("style"); s.id = "cu-css";
      s.textContent = `.cu-lab{pointer-events:none;white-space:nowrap}.cu-lab span{display:inline-block;transform:translate(-50%,-50%);font:700 12px system-ui,sans-serif;color:#0d3b8c;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff;letter-spacing:.2px}
.cu-lab.cu-rio span{font:italic 700 12px system-ui,sans-serif;color:#0b5ea8;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 3px #fff}
.cup-v{border-bottom:1px solid #dde3e8;margin-bottom:4px;padding-bottom:3px}
.cuz{margin:3px 0 4px 20px;font-size:11px;line-height:1.25;max-height:min(220px,35vh);overflow:auto}.cuz-z{font-weight:700;margin:4px 0 1px;color:#24323d}
.cuz-r{display:flex;gap:5px;align-items:center;padding:1px 0}.cuz-r i{flex:0 0 14px;height:10px;border:1px solid #0003;border-radius:2px}
.cu-ctl .cup{max-height:min(320px,50vh);overflow:auto;min-width:190px}.cu-ctl.min .cup,.cu-ctl.min .irx{display:none}.cu-ctl:not(.min) .iropen{display:none}
.cup-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:2px 0 4px}.cup-h button{font:600 11px system-ui,sans-serif;border:1px solid #c9d1d8;background:#fff;border-radius:6px;padding:1px 6px;margin-left:3px;cursor:pointer}
.cup label{display:flex;gap:6px;align-items:center;font-size:12px;line-height:1.3;padding:2px 0;cursor:pointer}`; document.head.appendChild(s); }
    map.getContainer().addEventListener("click", onClick, true);
    map.on("moveend", actualizar); map.on("baselayerchange", restyle); oyentes.add(alCambio); ctl.addTo(map);
    mcLabs.addTo(g);
    try { I = await pomcas(); dibujarPomca(); actualizar(); } catch (e) { console.warn("Cuencas:", e); }
  });
  g.on("remove", () => { if (!map) return; oyentes.delete(alCambio); ctl.remove(); map.getContainer().removeEventListener("click", onClick, true); map.off("moveend", actualizar); map.off("baselayerchange", restyle); });
  g.getAttribution = () => FUENTE;
  return g;
}

// ================= MapLibre (vista 3D compartida, edif3d.js) =================
function ml(m, host, opts = {}){
  let on = false; try { on = localStorage.getItem("satTolima.cuencas3d") === "1"; } catch (e) {}
  let I = null, labs = [], pop = null, t = 0;
  const cargadas = new Set(), MC = {type:"FeatureCollection", features:[]}, DR = {type:"FeatureCollection", features:[]};
  const ZON = {type:"FeatureCollection", features:[]}, zcarg = new Set();
  const LAYERS = ["cu-zon-f", "cu-zon-l", "cu-dr2", "cu-dr1-h", "cu-dr1", "cu-rios", "cu-pom-h", "cu-pom"];
  const antes = () => opts.antes?.() ?? (m.getLayer("edif") ? "edif" : undefined);
  // POMCA switched off are left out of every layer
  const filtro = (base, id) => { const off = ["!", ["in", ["get", "pom"], ["literal", [...OFF]]]];
    const linea = id.startsWith("cu-zon") ? VER.zon : id === "cu-dr2" ? VER.afl : id === "cu-dr1" || id === "cu-dr1-h" || id === "cu-rios" ? VER.rios : true;
    return linea ? (base ? ["all", base, off] : off) : ["literal", false]; };   // not ["==", 1, 0]: MapLibre reads that as an old-style filter and rejects it, so the layer stayed on
  const BASEF = {"cu-dr2":["!=", ["get", "o"], 1], "cu-dr1-h":["==", ["get", "o"], 1], "cu-dr1":["==", ["get", "o"], 1]};
  const filtrar = () => { for (const id of LAYERS) if (m.getLayer(id)) m.setFilter(id, filtro(BASEF[id], id)); };
  // floating ☰ list of POMCA (on/off each) while the cuencas show
  const caja = document.createElement("div"); caja.className = innerWidth < 700 ? "cu3-box min" : "cu3-box"; caja.hidden = true;
  caja.innerHTML = `<button type="button" class="cu3-t" title="Prender o apagar cada POMCA, los ríos y las quebradas">🏞️ POMCA y quebradas <span>${innerWidth < 700 ? "▸" : "▾"}</span></button><div class="cup"></div>`;
  caja.querySelector(".cu3-t").onclick = () => { caja.classList.toggle("min"); caja.querySelector(".cu3-t span").textContent = caja.classList.contains("min") ? "▸" : "▾"; };
  host.appendChild(caja); panelPomcas(caja.querySelector(".cup")).catch(() => {});
  const alCambio = () => { if (!caja.isConnected) { oyentes.delete(alCambio); return; } filtrar(); etiquetas(); pop?.remove(); if (on && VER.zon) cargarZon(); }; oyentes.add(alCambio);
  function capas(){
    if (!m.style?._loaded) { m.once("styledata", () => api.refresh()); return; }   // (isStyleLoaded() is false while tiles load)
    if (!m.getSource("cu-pom")) {
      m.addSource("cu-pom", {type:"geojson", data:I ? I.pomca : MC, attribution:FUENTE});
      m.addSource("cu-rios", {type:"geojson", data:I ? I.rios : MC});
      m.addSource("cu-mc", {type:"geojson", data:MC}); m.addSource("cu-dr", {type:"geojson", data:DR}); m.addSource("cu-zon", {type:"geojson", data:ZON});
      const b = antes(), vis = {visibility:on ? "visible" : "none"};
      m.addLayer({id:"cu-zon-f", type:"fill", source:"cu-zon", layout:vis, paint:{"fill-color":["get", "c"], "fill-opacity":.42}}, b);
      m.addLayer({id:"cu-zon-l", type:"line", source:"cu-zon", minzoom:10, layout:vis, paint:{"line-color":["get", "c"], "line-width":.7, "line-opacity":.9}}, b);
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
  const setData = () => { m.getSource("cu-mc")?.setData(MC); m.getSource("cu-dr")?.setData(DR); m.getSource("cu-zon")?.setData(ZON); };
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
    cargarZon();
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
  function vis(){ for (const id of LAYERS) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none"); etiquetas(); caja.hidden = !on; }
  function clic(e){
    if (!on || !I) return;
    const q = [[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]];   // thin lines: a few pixels around the tap
    const fs = m.queryRenderedFeatures(q, {layers:["cu-dr1", "cu-dr2", "cu-rios"].filter(id => m.getLayer(id))}).filter(Boolean)
      .sort((a, b) => (a.properties.n ? 0 : 1) - (b.properties.n ? 0 : 1));
    const {lng:x, lat:y} = e.lngLat; let pom = pomcaEn(I, x, y); if (pom && apagada(pom.properties.nom)) pom = null;
    let html = null;
    if (fs.length) html = htmlRio({properties:fs[0].properties});
    else if (VER.zon && m.getLayer("cu-zon-f")) {
      const zs = m.queryRenderedFeatures(e.point, {layers:["cu-zon-f"]}).sort((a, b) => a.properties.ha - b.properties.ha);
      if (zs.length) html = htmlZon(zs[0].properties); }
    if (!html) html = pom ? htmlPomca(pom) : null;
    if (!html || (opts.ocupado && opts.ocupado(e))) return;
    pop?.remove(); pop = new maplibregl.Popup({maxWidth:"300px"}).setLngLat(e.lngLat).setHTML(html + nota).addTo(m);
  }
  if (!document.getElementById("cu3-css")) { const s = document.createElement("style"); s.id = "cu3-css";
    s.textContent = `.cu3-box{position:absolute;right:10px;top:160px;z-index:3;background:#fffffff2;color:#17221f;border-radius:10px;box-shadow:0 2px 10px #0003;padding:6px 9px;font:12px system-ui,sans-serif;max-width:240px}
.cu3-box .cu3-t{border:0;background:none;font:700 12px system-ui,sans-serif;color:#0b2a5b;cursor:pointer;padding:2px 0;width:100%;text-align:left;display:flex;justify-content:space-between}
.cu3-box.min .cup{display:none}.cu3-box .cup{max-height:min(300px,45vh);overflow:auto;margin-top:4px}
.cu3-box .cup-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:2px 0 4px}.cu3-box .cup-h button{font:600 11px system-ui,sans-serif;border:1px solid #c9d1d8;background:#fff;border-radius:6px;padding:1px 6px;margin-left:3px;cursor:pointer;color:#17221f}
#lluvia3d .cu3-box button,#edif3d .cu3-box button{color:#0b2a5b;background:#fff;border:1px solid #c9d1d8;padding:1px 6px;border-radius:6px;font:600 11px system-ui,sans-serif}
#lluvia3d .cu3-box .cu3-t,#edif3d .cu3-box .cu3-t{border:0;background:none;font:700 12px system-ui,sans-serif;padding:2px 0}
.cu3-box .cup label{display:flex;gap:6px;align-items:center;line-height:1.3;padding:2px 0;cursor:pointer}
@media (max-width:600px){.cu3-box{top:auto;bottom:70px}}
.cu3-rio{pointer-events:none;font:italic 700 12.5px system-ui,sans-serif;color:#e1f5ff;text-shadow:0 0 3px #01294f,0 0 3px #01294f,0 1px 2px #000;white-space:nowrap}
.cu3-box .cuz{margin:3px 0 4px 20px;font-size:11px;line-height:1.25;max-height:min(200px,30vh);overflow:auto}.cu3-box .cuz-z{font-weight:700;margin:4px 0 1px}
.cu3-box .cuz-r{display:flex;gap:5px;align-items:center;padding:1px 0}.cu3-box .cuz-r i{flex:0 0 14px;height:10px;border:1px solid #0003;border-radius:2px}
.cu3-box .cup-v{border-bottom:1px solid #dde3e8;margin-bottom:4px;padding-bottom:3px}
.cu3-lab{pointer-events:none;font:700 12.5px system-ui,sans-serif;color:#fff;background:#0d3b8ccc;padding:2px 7px;border-radius:10px;white-space:nowrap;box-shadow:0 1px 4px #0005}`; document.head.appendChild(s); }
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
      ...(VER.rios ? [{n:"Ríos principales", line:true, c:"#3fb6ff", w:3}] : []), ...(VER.afl ? [{n:"Quebradas (al acercarse)", line:true, c:"#9fdcff", w:1.5}] : [])] : []
  };
  opts.onToggle?.(on); caja.hidden = !on; if (on) { capas(); cargar(); }
  return api;
}

window.Cuencas = {leaflet, ml, indice, szh, zonif, FUENTE, panelPomcas};
})();
