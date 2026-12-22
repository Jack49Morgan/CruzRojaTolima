/* 🌋 Mapa de Amenaza Volcán Machín (mapa-machin.html): mapa + historia. Al bajar por la historia el mapa va a la zona de la que se habla.
   Todo lo que se dice del volcán sale de data/machin/memoria.json (citas textuales del SGC con su página); aquí no se escribe nada sobre él. */
"use strict";
(async () => {
const $ = s => document.querySelector(s), D = "data/machin/";
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const num = n => Math.round(n).toLocaleString("es-CO");
const leer = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
const celular = matchMedia("(max-width:860px)"), quieto = matchMedia("(prefers-reduced-motion:reduce)");

let M, Z, RIOS, LIM, POB;
try { [M, Z, RIOS, LIM, POB] = await Promise.all([leer(D + "memoria.json"), leer(D + "zonas.json"), leer(D + "rios.json"), leer("data/analisis/limites.json"), leer(D + "ghsl.json")]); }
catch (e) { console.error(e); const p = $("#err"); p.hidden = false; p.textContent = "No se pudieron cargar los datos del mapa. Revise la conexión y vuelva a abrir la página."; return; }

// ---------- símbolos: los mismos del mapa del SGC (memoria, p. 48 a 51) ----------
const SIM = {
  4: {col:"#ff0000", borde:"#000", op:.62},
  5: {col:"#ff8080", raya:"#e0202c", borde:"#5a5a5a"},
  6: {col:"#ff3347", punto:"#1a0005", borde:"#000"},
  3: {col:"#ff8080", raya:"#ff0000", borde:"#ff0000"},
  2: {col:"#ffd280", raya:"#ff9d00", borde:"#f08c00"},
  1: {col:"#ffffb3", raya:"#f2e600", borde:"#d8c800"}};
const COLOR_AME = {"Amenaza alta":"#ff0000", "Amenaza media":"#f08c00", "Amenaza baja":"#d8c800"};
$("#tramas").innerHTML = Object.entries(SIM).filter(([, s]) => s.raya || s.punto).map(([k, s]) =>
  `<pattern id="tr${k}" width="${s.punto ? 9 : 11}" height="${s.punto ? 9 : 11}" patternUnits="userSpaceOnUse"${s.raya ? ' patternTransform="rotate(45)"' : ""}><rect width="11" height="11" fill="${s.col}" fill-opacity=".5"/>` +
  (s.raya ? `<path d="M0 0V11" stroke="${s.raya}" stroke-width="2.6"/>` : `<circle cx="2" cy="2.4" r="1.1" fill="${s.punto}"/><circle cx="6.4" cy="6.6" r="1.1" fill="${s.punto}"/>`) + `</pattern>`).join("");
const relleno = k => SIM[k].raya || SIM[k].punto ? `url(#tr${k})` : SIM[k].col;
const sw = k => `<svg class="sw" width="26" height="17" aria-hidden="true"><rect x="1" y="1" width="24" height="15" fill="${relleno(k)}" fill-opacity="${SIM[k].op || 1}" stroke="${SIM[k].borde}" stroke-width="1.5" stroke-dasharray="4 2"/></svg>`;
const swCirc = `<svg class="sw" width="26" height="17" aria-hidden="true"><circle cx="13" cy="8.5" r="7" fill="none" stroke="#ff0000" stroke-width="1.8" stroke-dasharray="4 2.4"/></svg>`;
const swLin = (c, w, d) => `<svg class="sw" width="26" height="17" aria-hidden="true"><path d="M1 8.5H25" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ""}/></svg>`;

// ---------- historia ----------
const pg = p => `<a class="pg" href="${M.pdf}#page=${p}" target="_blank" rel="noopener" aria-label="Memoria del SGC, página ${p}">SGC, p. ${p}</a>`;
// una cita que empieza o termina a mitad de frase lleva puntos suspensivos
const cita = t => (/^[a-záéíóúñ]/.test(t) ? "… " : "") + esc(t) + (/[.:)]$/.test(t) ? "" : " …");
const NOTAS = {   // lo único que no es del SGC: cómo leer esta página
  alerta:`La memoria es de abril de 2026. El nivel de alerta de hoy está en la <a href="https://www2.sgc.gov.co/sgc/volcanes/VolcanCerroMachin/Paginas/generalidades-volcan-cerro-machin.aspx" target="_blank" rel="noopener">página del SGC</a>.`,
  balisticos:"En la capa del SGC esta zona viene unida con la de las corrientes de densidad piroclástica. Por eso el mapa las muestra juntas.",
  ghsl:"Las cifras de habitantes son del SGC. Los puntos de color son de otra fuente: GHSL (GHS-POP 2025, Comisión Europea), habitantes en cada celda de 100 m, solo dentro del Tolima. Toque el mapa para ver la población GHSL de un municipio o una vereda."};
function bloque(b){
  if (b.fig) return `<figure><img src="${D}fig/${b.fig}" alt="${esc(b.t)}" loading="lazy" ${{"fig3.jpg":'width="940" height="704"', "fig6.jpg":'width="918" height="547"', "fig11.jpg":'width="650" height="455"', "fig13.jpg":'width="719" height="536"'}[b.fig]}><figcaption>${esc(b.t)}. ${b.cred ? esc(b.cred.t) : ""} ${pg(b.p)}</figcaption></figure>`;
  if (b.mas) return `<details class="mas"><summary>${esc(b.mas)}</summary><div>${b.b.map(bloque).join("")}</div></details>`;
  if (b.li) return `<ul>${b.li.map(x => `<li>${esc(x)}</li>`).join("")}</ul><p>${pg(b.p)}</p>`;
  if (b.nota) return `<div class="nota"><b>Nota de esta página</b>${NOTAS[b.nota]}</div>`;
  if (b.sub) return `<h3>${sw(3)}${esc(b.sub.t)}</h3>`;
  if (b.cifras) return `<div class="cifras">${b.cifras.map(([a, t]) => `<div><strong>${esc(a)}</strong><span>${esc(t)}</span></div>`).join("")}</div>`;
  if (b.tabla) { const t = b.tabla; return `<div class="tabla" tabindex="0" role="region" aria-label="${esc(t.t)}"><table><thead><tr>${t.cols.map(c => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${
    t.filas.map(f => `<tr>${f.map(c => `<td>${Array.isArray(c) ? c.map(x => `<div>${esc(x)}</div>`).join("") : esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p>${pg(t.p)}</p>`; }
  return `<p>${cita(b.t)} ${pg(b.p)}</p>`; }
$("#caps").innerHTML = M.caps.map(c => `<section class="cap" id="${c.id}" tabindex="-1"><h2>${c.z ? sw(c.z[0]) : c.id === "viento" ? swCirc : ""}<span>${esc(c.h.t)}</span></h2>${c.b.map(bloque).join("")}</section>`).join("");
const mayus = s => s[0].toUpperCase() + s.slice(1);
$("#ir").innerHTML = `<option value="portada">Inicio</option>` + M.caps.map(c => `<option value="${c.id}">${esc(mayus(c.h.t))}</option>`).join("");
$("#fuentes div").innerHTML = `<p><b>Amenaza y textos.</b> ${esc(M.cita.t)} ${pg(M.cita.p)} ${esc(M.licencia.t)}. <a href="${M.pdf}" target="_blank" rel="noopener">Abrir la memoria (PDF)</a>.</p>
  <p><b>Zonas y círculos.</b> Capas del SGC que acompañan el mapa (VCM_AmenazaVolcanica_2daVersion2026 y CaidaPiroclastosCenizaLapilli_omni_L). Los bordes se simplificaron 8 m para que la página abra rápido.</p>
  <p><b>Ríos.</b> ${esc(RIOS.fuente)}.</p>
  <p><b>Límites.</b> Departamento y municipios: DANE. Veredas: CRVeredas 2024. Solo el Tolima; fuera de él, los límites son los del mapa base.</p>
  <p><b>Población.</b> ${esc(POB.fuente)}. En la historia, los habitantes por zona son los que publica el SGC con el censo DANE 2018.</p>
  <p><b>Relieve del mapa 3D.</b> ${Relieve.creditoLargo()}. Altura real, sin exagerar.</p>`;
$("#bFuentes").onclick = () => $("#fuentes").showModal();

// ---------- mapa ----------
const map = L.map("map", {zoomControl:false, maxZoom:18, minZoom:6, zoomSnap:.25, preferCanvas:false}).setView(Z.centro, 9);
L.control.zoom({position:"bottomright", zoomInTitle:"Acercar", zoomOutTitle:"Alejar"}).addTo(map); L.control.scale({imperial:false, position:"bottomright"}).addTo(map);
map.attributionControl.setPrefix("").addAttribution("Amenaza: SGC 2026");
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const BASES = {
  osm:["OpenStreetMap", () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:19, attribution:'© colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'})],
  topo:["Topográfico (Esri)", () => L.tileLayer(ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {maxZoom:18, attribution:"Mapa © Esri y colaboradores"})],
  sat:["Imagen satelital (Esri)", () => L.layerGroup([L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", {maxZoom:19, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics"}),
    L.tileLayer(ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {maxZoom:19})])]};
let base = null, T3 = null; const BASE = {2:"osm", 3:"sat"};   // T3: el mapa 3D cuando está abierto; el 3D recuerda su propio mapa base
const ponerBase = k => { base?.remove(); base = BASES[k][1]().addTo(map); };
[["zCeniza", 410], ["zLahar", 415], ["zCdp", 420], ["pob", 425], ["rios", 430], ["lim", 435], ["circ", 440]].forEach(([n, z]) => { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = "none"; });

const CAPA = {}, zona = Object.fromEntries(Z.zonas.map(z => [z.id, z]));
for (const z of Z.zonas) { const s = SIM[z.id], pane = z.id < 4 ? "zCeniza" : z.id === 4 ? "zCdp" : "zLahar";
  CAPA["z" + z.id] = L.geoJSON(z.g, {pane, renderer:L.svg({pane, padding:.4}), interactive:false,
    style:{color:s.borde, weight:1.4, dashArray:"6 4", fillColor:relleno(z.id), fillOpacity:s.op || .8}}); }
CAPA.circ = L.layerGroup(Z.circulos.map(c => L.geoJSON(c.g, {pane:"circ", interactive:false, style:{color:COLOR_AME[c.ame], weight:2.6, dashArray:"10 7"}})));

const lienzo = p => L.canvas({pane:p, padding:.3});
const gj = (g, st, pane, r) => L.geoJSON(g, {pane, renderer:r, interactive:false, style:st});
const letreros = [];
{ const r = lienzo("rios"), nombrado = n => /^r[ií]o /i.test(n);
  const rios = L.featureGroup([gj(RIOS.cuenca, {color:"#0b4f8a", weight:1.6, dashArray:"7 5", fill:false}, "rios", r),
    ...RIOS.doble.map(x => gj(x.g, {color:"#1f7ac0", weight:.8, fillColor:"#6db3e3", fillOpacity:.9}, "rios", r))]);
  const peq = L.layerGroup(RIOS.rios.filter(x => !nombrado(x.n)).map(x => gj(x.g, {color:"#2f86c8", weight:.9, opacity:.85}, "rios", r)));
  L.layerGroup(RIOS.rios.filter(x => nombrado(x.n)).map(x => gj(x.g, {color:"#0f64ad", weight:2.4}, "rios", r))).addTo(rios);
  // un nombre por río, en la mitad de su tramo más largo (no en los que solo asoman en el borde de la cuenca)
  const largo = l => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0), rot = L.layerGroup();
  for (const x of RIOS.rios.filter(x => nombrado(x.n))) { const ls = x.g.type === "LineString" ? [x.g.coordinates] : x.g.coordinates, m = ls.reduce((a, b) => largo(b) > largo(a) ? b : a);
    if (ls.reduce((s, l) => s + largo(l), 0) < .05) continue;
    let r = largo(m) / 2, i = 1; for (; i < m.length - 1; i++) { r -= Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]); if (r <= 0) break; }
    letreros.push({n:x.n, largo:ls.reduce((s, l) => s + largo(l), 0), ll:[m[i][1], m[i][0]]}); }
  letreros.sort((a, b) => b.largo - a.largo);
  // si dos nombres se montan, queda el del río más largo
  const ponerLetreros = () => { rot.clearLayers(); const ya = [];
    for (const x of letreros) { const q = map.project(x.ll); if (ya.some(p => Math.abs(p.x - q.x) < 95 && Math.abs(p.y - q.y) < 16)) continue; ya.push(q);
      L.marker(x.ll, {interactive:false, keyboard:false, icon:L.divIcon({className:"rio", iconSize:[0, 0], html:`<span>${esc(x.n)}</span>`})}).addTo(rot); } };
  CAPA.rios = L.layerGroup([rios]); CAPA.rios.porZoom = z => { ponerLetreros(); for (const [l, ok] of [[peq, z >= 10], [rot, z >= 10]]) ok ? CAPA.rios.addLayer(l) : CAPA.rios.removeLayer(l); }; }

function decPoly(s){ const out = []; let i = 0, x = 0, y = 0; const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { y += nx(); x += nx(); out.push([y / 1e4, x / 1e4]); } return out; }
const aPolis = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p.map(r => r.map(([x, y]) => [y, x])));
const VER = LIM.v.map(([m, n, ps], i) => ({n:n.trim(), m:LIM.vm[m], pob:LIM.vp[i], polis:ps.map(p => p.map(decPoly))})), MUN = LIM.mun.map(([n, pob, g]) => ({n, pob, polis:aPolis(g)}));
const rLim = lienzo("lim");
CAPA.mun = L.layerGroup([gj(LIM.dep, {color:"#0b2a5b", weight:3, fill:false}, "lim", rLim), ...MUN.map(m => L.polygon(m.polis, {pane:"lim", renderer:rLim, interactive:false, color:"#0b2a5b", weight:1.3, opacity:.85, fill:false}))]);
const lineasVer = L.layerGroup(VER.map(v => L.polygon(v.polis, {pane:"lim", renderer:rLim, interactive:false, color:"#5b3f8c", weight:.9, opacity:.8, fill:false})));
CAPA.ver = L.layerGroup(); CAPA.ver.porZoom = z => z >= 10.7 ? CAPA.ver.addLayer(lineasVer) : CAPA.ver.removeLayer(lineasVer);
CAPA.pob = L.imageOverlay(D + "ghsl.png", POB.bounds, {pane:"pob", opacity:.95, className:"ghsl", attribution:"Población: GHSL"});
L.marker(Z.centro, {interactive:false, keyboard:false, zIndexOffset:500, icon:L.divIcon({className:"volc", iconSize:[22, 20], iconAnchor:[11, 12],
  html:'<svg width="22" height="20" aria-hidden="true"><path d="M11 1.5 21 18.5H1Z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg><span>Volcán Cerro Machín</span>'})}).addTo(map);

// ---------- capas: la historia prende las zonas; los demás interruptores los maneja quien mira ----------
const FILAS = [["Amenaza volcánica (SGC)", [["z4", sw(4), "Corrientes de densidad piroclástica y proyectiles balísticos"], ["z5", sw(5), "Lahares, Abanico de El Espinal"], ["z6", sw(6), "Lahares, Abanico de El Guamo"],
    ["z3", sw(3), "Ceniza y lapilli: amenaza alta"], ["z2", sw(2), "Ceniza y lapilli: amenaza media"], ["z1", sw(1), "Ceniza y lapilli: amenaza baja"], ["circ", swCirc, "Ceniza y lapilli: todas las direcciones del viento"]]],
  ["Territorio", [["mun", swLin("#0b2a5b", 2), "Municipios"], ["ver", swLin("#5b3f8c", 1.4), "Veredas (al acercarse)"], ["rios", swLin("#0f64ad", 2.6), "Ríos de la cuenca del Coello"], ["pob", `<svg class="sw" width="26" height="17" aria-hidden="true">${POB.clases.slice(1, 5).map(([, c], i) => `<rect x="${1 + i * 6}" y="3" width="6" height="11" fill="rgb(${c})"/>`).join("")}</svg>`, "Población (GHSL 2025)"]]]];
const on = {mun:true, ver:true, rios:true, pob:false}; let pobMano = false;
const ACT = {}, C = {};
$("#capas .in").innerHTML = FILAS.map(([t, fs]) => `<h4>${t}</h4>` + fs.map(([k, s, n]) => `<label class="f"><input type="checkbox" data-k="${k}">${s}<span>${n}</span></label>`).join("")).join("") +
  `<div id="esc"><div id="escala">${POB.clases.map(([n, c]) => `<span><i style="background:rgb(${c})"></i>${n ? "&gt;" + n : "&gt;0"}</span>`).join("")}</div><small>Habitantes por celda de 100 m</small></div>
  <h4><label for="base">Mapa base</label></h4><select id="base">${Object.entries(BASES).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join("")}</select>
  <p id="n3d" class="nota" hidden><b>Nota de esta página</b>En 3D la altura es la del terreno, a escala real. Las zonas del SGC van pegadas al relieve; no muestran espesor.</p>`;
document.querySelectorAll("#capas input").forEach(i => { C[i.dataset.k] = i; i.onchange = () => { if (i.dataset.k === "pob") pobMano = true; on[i.dataset.k] = i.checked; pintar(); }; });
$("#base").onchange = e => { const k = e.target.value; BASE[T3 ? 3 : 2] = k; T3 ? T3.base(k) : ponerBase(k); };
function pintar(){
  const z = map.getZoom();
  for (const k in CAPA) { const q = !!on[k]; C[k].checked = q; if (T3) continue;   // con el 3D abierto el mapa 2D no se ve: se pone al día al volver
    if (q !== !!ACT[k]) { q ? CAPA[k].addTo(map) : CAPA[k].remove(); ACT[k] = q; }
    if (q) CAPA[k].porZoom?.(z); }
  $("#esc").hidden = !on.pob;
  // con la población prendida las zonas se aclaran, para que se vean las celdas
  for (const p of ["zCeniza", "zLahar", "zCdp"]) map.getPane(p).style.opacity = on.pob ? .6 : 1;
  T3?.pintar(on); }
map.on("zoomend", pintar);

// ---------- vistas de la historia ----------
const caja = (...ids) => ids.reduce((b, i) => b.extend(L.geoJSON(zona[i].g).getBounds()), L.latLngBounds([]));
const VISTA = {
  inicio:{z:[3, 4, 5, 6], b:caja(3, 5)}, volcan:{z:[], c:Z.centro, zoom:12.5, zoom3:13.2, giro:225, incl:62}, todo:{z:[1, 2, 3, 4, 5, 6], b:caja(2, 5)},
  cdp:{z:[4], b:caja(4)}, lahares1:{z:[5], b:caja(5)}, lahares2:{z:[5, 6], b:caja(6)},
  cenizaalta:{z:[3], b:caja(3)}, cenizamedia:{z:[2, 3], b:caja(2)}, cenizabaja:{z:[1, 2, 3], b:caja(1)},
  viento:{z:[1, 2, 3], circ:true, b:L.geoJSON(Z.circulos.at(-1).g).getBounds()}, poblacion:{z:[3, 4, 5, 6], pob:true, b:caja(4, 5)}};
let actual = null;
function mostrar(id){
  if (id === actual) return; actual = id;
  document.querySelectorAll(".cap").forEach(s => s.classList.toggle("on", s.id === id));
  $("#ir").value = id; const v = vistaDe(id);
  for (let i = 1; i <= 6; i++) on["z" + i] = v.z.includes(i);
  on.circ = !!v.circ; if (!pobMano) on.pob = !!v.pob;
  map.closePopup(); pintar(); encuadrar(v); }
const vistaDe = id => VISTA[id === "portada" ? "inicio" : M.caps.find(c => c.id === id).ver];
const a3 = v => ({...v, caja:v.b && [[v.b.getWest(), v.b.getSouth()], [v.b.getEast(), v.b.getNorth()]]}), der3 = () => $("#capas").open && !celular.matches ? 276 : 0;
// las cinco vistas distintas que siguen en la historia
let espera3 = 0; function adelantar(){ clearTimeout(espera3); espera3 = setTimeout(() => { if (!T3) return; const ids = partes.map(p => p.id), vs = [vistaDe(actual)];
  for (const id of ids.slice(ids.indexOf(actual) + 1)) { const v = vistaDe(id); if (vs.length < 6 && !vs.includes(v)) vs.push(v); } T3.adelantar(vs.slice(1).map(a3), der3()); }, quieto.matches ? 600 : 2400); }
function encuadrar(v = vistaDe(actual)){
  if (T3) { T3.ir(a3(v), !quieto.matches, der3()); return adelantar(); }
  const anim = !quieto.matches, o = {animate:anim, duration:1.1};
  if (v.c) return anim ? map.flyTo(v.c, v.zoom, o) : map.setView(v.c, v.zoom, {animate:false});
  const der = $("#capas").open && !celular.matches && map.getSize().x > 760 ? 290 : 14;
  const f = {...o, paddingTopLeft:[14, 14], paddingBottomRight:[der, 22]}; anim ? map.flyToBounds(v.b, f) : map.fitBounds(v.b, f); }

// la parte activa es la que cruza una línea a un tercio del espacio de lectura
const partes = [$("#portada"), ...document.querySelectorAll(".cap")];
let pend = 0; function mirar(){ pend = 0; if (document.body.classList.contains("solo")) return;
  const arriba = celular.matches ? $("#mapa").getBoundingClientRect().bottom : $("#cab").offsetHeight, y = arriba + (innerHeight - arriba) * .34;
  let a = partes[0]; if (scrollY > 40) for (const p of partes) if (p.getBoundingClientRect().top <= y) a = p; mostrar(a.id); }
addEventListener("scroll", () => { pend ||= requestAnimationFrame(mirar); }, {passive:true});
const irA = id => { solo(false); const e = document.getElementById(id); id === "portada" ? scrollTo({top:0, behavior:"instant"}) : e.scrollIntoView({behavior:"instant", block:"start"}); mirar(); };
$("#ir").onchange = e => { irA(e.target.value); history.replaceState(null, "", e.target.value === "portada" ? location.pathname + location.search : "#" + e.target.value); };
let lugar = 0; function solo(q){ const b = document.body, era = b.classList.contains("solo"); if (q === era) return;
  if (q) lugar = scrollY; b.classList.toggle("solo", q); $("#solo").textContent = q ? "Volver a la historia" : "Ver solo el mapa"; $("#solo").setAttribute("aria-pressed", q);
  map.invalidateSize({animate:false}); if (!q) scrollTo({top:lugar, behavior:"instant"}); }
$("#solo").onclick = () => { solo(!document.body.classList.contains("solo")); };
new ResizeObserver(() => map.invalidateSize({animate:false})).observe($("#map"));

// ---------- tocar el mapa ----------
const enAnillo = (la, lo, r) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [y, x] = r[i], [v, u] = r[j]; if ((y > la) !== (v > la) && lo < (u - x) * (la - y) / (v - y) + x) s = !s; } return s; };
const dentro = (la, lo, ps) => ps.some(p => enAnillo(la, lo, p[0]) && !p.slice(1).some(h => enAnillo(la, lo, h)));
const zPolis = Object.fromEntries(Z.zonas.map(z => [z.id, aPolis(z.g)])), cPolis = Z.circulos.map(c => ({ame:c.ame, r:(c.g.type === "LineString" ? c.g.coordinates : c.g.coordinates[0]).map(([x, y]) => [y, x])}));
const ficha = (lat, lng) => { const v = VER.find(v => dentro(lat, lng, v.polis)), m = MUN.find(m => dentro(lat, lng, m.polis));
  const zs = [4, 5, 6, 3, 2, 1].filter(i => dentro(lat, lng, zPolis[i])), ci = cPolis.find(c => enAnillo(lat, lng, c.r));
  const nombre = i => i > 3 ? zona[i].desc : mayus(M.ceniza.t);
  return `<div class="pop">
    ${v ? `<b class="t">Vereda ${esc(v.n)}</b><p>${num(v.pob)} habitantes (GHSL 2025)</p>` : ""}
    ${m ? `<p>${v ? "Municipio: " : ""}<b${v ? "" : ' class="t"'}>${esc(m.n)}</b>${v ? ", " : "<br>"}${num(m.pob)} habitantes (GHSL 2025)</p>` : `<b class="t">Fuera del Tolima</b>`}
    ${zs.map(i => `<div class="z">${sw(i)}<div><b>${esc(zona[i].ame)}</b><br>${esc(nombre(i))}<br><small>${cita(M.zonas[i].t)} ${pg(M.zonas[i].p)}</small></div></div>`).join("") || "<p>Este punto queda fuera de las zonas del mapa del SGC.</p>"}
    ${ci ? `<div class="z"><svg class="sw" width="26" height="17" aria-hidden="true"><circle cx="13" cy="8.5" r="7" fill="none" stroke="${COLOR_AME[ci.ame]}" stroke-width="1.8" stroke-dasharray="4 2.4"/></svg><div>Círculo de ${esc(ci.ame.toLowerCase())} por ceniza y lapilli, para todas las direcciones del viento</div></div>` : ""}
    <hr><small>${esc(M.limites.t)} ${pg(M.limites.p)}</small></div>`; };
map.on("click", e => map.openPopup(L.popup({maxWidth:300, minWidth:230}).setLatLng(e.latlng).setContent(ficha(e.latlng.lat, e.latlng.lng))));

// ---------- 3D (mapa-machin-3d.js): el mismo mapa y la misma historia sobre el relieve ----------
let abriendo = false;
async function tresD(q){
  if (abriendo || q === !!T3) return; const b = $("#b3d"), el = $("#map3");
  if (q) { abriendo = true; b.disabled = true; b.textContent = "Cargando 3D…"; el.hidden = false; el.classList.remove("listo");
    try { const id = actual; T3 = await Machin3D.abrir({el, on, base:BASE[3], Z, RIOS, LIM, MUN, VER, POB, SIM, COLOR_AME, letreros, popup:ficha, ghsl:D + "ghsl.png", 
        vista:a3(vistaDe(id)), der:der3(), avance:p => { b.textContent = `Cargando 3D… ${Math.round(p * 100)} %`; }});
      el.classList.add("listo"); if (id !== actual) encuadrar(); else adelantar(); }
    catch (e) { console.error(e); el.hidden = true; el.innerHTML = ""; alertar("No se pudo abrir el mapa en 3D en este equipo."); }
    abriendo = false; b.disabled = false; }
  else { const v = T3.vista(); T3.cerrar(); T3 = null; el.hidden = true; el.classList.remove("listo"); map.setView(v.c, v.zoom, {animate:false}); }
  $("#map").inert = !!T3; map.closePopup(); b.textContent = T3 ? "Ver en 2D" : "Ver en 3D"; $("#base").value = BASE[T3 ? 3 : 2]; $("#n3d").hidden = !T3;
  const u = new URL(location); T3 ? u.searchParams.set("3d", "1") : u.searchParams.delete("3d"); history.replaceState(null, "", u);
  pintar(); if (!T3 && !document.body.classList.contains("solo")) encuadrar(); }
function alertar(t){ const a = $("#aviso"); a.textContent = t; a.hidden = false; setTimeout(() => { a.hidden = true; }, 6000); }
$("#b3d").onclick = () => tresD(!T3);

$("#capas").open = !celular.matches;
ponerBase("osm");
const h = decodeURIComponent(location.hash.slice(1));
if (partes.some(p => p.id === h)) irA(h); else mirar();
if (new URLSearchParams(location.search).has("3d")) tresD(true);
else setTimeout(() => Machin3D.preparar(BASE[3]), 1200);   // el botón «Ver en 3D» abre casi de inmediato
window.MACHIN = {map, on, mostrar, get t3(){ return T3; }};   // para pruebas
})();
