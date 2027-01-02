/* 🌡️ El Niño por municipio (el-nino.html): mapa, barra de meses, listas y detalle.
   El cálculo está en el-nino-calculo.js (ENino) y el agua de Cortolima en era-agua.js (EraAgua). */
"use strict";
(async () => {
const $ = s => document.querySelector(s), nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const sg = (v, d = 0) => v == null ? "—" : (+v.toFixed(d) > 0 ? "+" : +v.toFixed(d) < 0 ? "−" : "") + nf(Math.abs(v), d);   // con signo
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const MES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"], MESL = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const E = ENino, mesL = i => `${MESL[i % 12]} de ${E.anio(i)}`, mesC = i => `${MES[i % 12]} ${E.anio(i)}`;
const trae = f => fetch(f, {cache:"no-cache"}).then(r => { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); });

let ung, par, W = null, TC = null;
try {
  const [l, c, a, g, u, d, f] = await Promise.all([trae("data/historico-lluvia.json"), trae("data/el-nino/clima.json"), trae("data/analisis/abiertos.json"), trae("data/municipios-tolima.json"), trae("data/historico-eventos.json").catch(() => null), trae("data/el-nino/parcial.json").catch(() => null), trae("data/el-nino/fldas.json"), EraAgua.load().then(() => { W = EraAgua; }).catch(e => console.warn("agua", e)), trae("data/el-nino/terraclimate.json").then(q => { TC = q; }).catch(e => console.warn("déficit", e))]);
  E.preparar(l, c, a, g.geo, f, TC); ung = u; par = d; var geo = g.geo, puntos = g.puntos;
} catch (e) { console.error(e); $("#carga").textContent = "No se pudieron cargar los datos. Revise la conexión y vuelva a abrir la página."; return; }
const M = E.M, ACT = E.EV.find(e => e.abierto) || null, PAS = E.EV.filter(e => !e.abierto);
const ultimo = v => { for (let i = E.n - 1; i >= 0; i--) if (E.num(v[i])) return i; return -1; };
const ULT = {lluvia:ultimo(M.Tolima.v), t:ultimo(M.Tolima.med.t), tx:ultimo(M.Tolima.med.tx), hs:ultimo(M.Tolima.med.hs), def:ultimo(M.Tolima.med.def), ndvi:ultimo(M.Tolima.med.ndvi), oni:ultimo(E.oni)};
// lluvia preliminar de los primeros días del mes que sigue al último completo; cuando llega el mes final deja de mostrarse
if (par && (+par.mes.slice(0, 4) - E.INI) * 12 + +par.mes.slice(5) - 1 !== ULT.lluvia + 1) par = null;
const parT = par && `del ${par.del} al ${par.al} de ${MESL[+par.mes.slice(5) - 1]}`, parD = q => { const [a, b] = par.mm[q]; return `${nf(a)} mm; lo normal en esos días son ${nf(b)} mm`; };
const FN = ACT ? "este El Niño" : "el último El Niño", ACTL = ACT || PAS.at(-1);

// ---------- datos que se pueden ver en el mapa ----------
// mes y efe: límites entre clases, de lo más seco o caliente a lo contrario; el gris es «cerca de lo normal». En «Efecto de El Niño»
// casi todo queda del lado seco, así que ese lado tiene cinco clases (colE) y el otro una
const CAFE = ["#7a3b0c", "#b5702c", "#e0b981", "#dfe3e6", "#a9cbe8", "#5a97d0", "#1f5a9e"], CALOR = ["#8f1d14", "#cf4a2b", "#f0a37f", "#dfe3e6", "#a9cbe8", "#5a97d0", "#1f5a9e"], VERDE = ["#7a3b0c", "#b5702c", "#e0b981", "#dfe3e6", "#b5d6a3", "#6fa85a", "#2f6d2a"], CAFE5 = ["#6b320a", "#99581f", "#c58a4c", "#e2bd8b", "#f3e2ca", "#dfe3e6", "#a9cbe8"], CALOR5 = ["#7f170f", "#b93a22", "#de6d48", "#f1a585", "#fadccf", "#dfe3e6", "#a9cbe8"], VERDE5 = [...CAFE5.slice(0, 6), "#a5cc92"], RANK = ["#5e2a0a", "#994e1a", "#cb8545", "#e8bd8c", "#f6e6d3"];
const V = {
  lluvia:{b:"Lluvia", t:"Lluvia frente a lo normal", u:"%", d:0, col:CAFE, mes:[-60, -40, -20, 20, 40, 60], colE:CAFE5, efe:[-25, -15, -10, -6, -2, 2], s:(m, i) => m.x.lluvia[i], f:"CHIRPS, 5,5 km"},
  spi:{b:"SPI", t:"Índice Estandarizado de Precipitación (SPI)", u:"", d:1, col:CAFE, mes:[-2, -1.5, -1, 1, 1.5, 2], colE:CAFE5, efe:[-.8, -.6, -.4, -.25, -.1, .1], s:(m, i) => m.spi[spiK][i], f:"calculado con CHIRPS"},
  t:{b:"Temp. media", t:"Temperatura media frente a lo normal", u:" °C", d:1, col:CALOR, mes:[2, 1, .5, -.5, -1, -2], colE:CALOR5, efe:[1, .8, .6, .4, .2, -.2], inv:true, s:(m, i) => m.x.t[i], f:"FLDAS (NASA), 11 km"},
  tx:{b:"Temp. máxima", t:"Temperatura máxima frente a lo normal", u:" °C", d:1, col:CALOR, mes:[2, 1, .5, -.5, -1, -2], colE:CALOR5, efe:[1, .8, .6, .4, .2, -.2], inv:true, s:(m, i) => m.x.tx[i], f:"ERA5-Land, 9 km"},
  hs:{b:"Humedad del suelo", t:"Humedad del suelo frente a lo normal", u:"%", d:0, col:CAFE, mes:[-20, -12, -5, 5, 12, 20], colE:CAFE5, efe:[-8, -6, -4, -2, -1, 1], s:(m, i) => m.x.hs[i], f:"FLDAS (NASA), 0 a 100 cm, 11 km"},
  def:{b:"Déficit hídrico", t:"Déficit hídrico frente a lo normal", u:" mm", d:0, col:CAFE, mes:[30, 15, 5, -5, -15, -30], colE:CAFE5, efe:[12, 9, 6, 3, 1, -1], inv:true, s:(m, i) => m.x.def[i], f:"TerraClimate, 4 km, mm al mes"},
  ndvi:{b:"NDVI", t:"Verdor de la vegetación (NDVI) frente a lo normal", u:"%", d:0, col:VERDE, mes:[-12, -8, -4, 4, 8, 12], colE:VERDE5, efe:[-8, -6, -4, -2, -1, 1], s:(m, i) => m.x.ndvi[i], f:"NOAA VIIRS, 5,5 km"}};
if (!TC) delete V.def;
const EPT = {todo:"Todo el año", def:"Dic a feb", mam:"Mar a may", jja:"Jun a ago", son:"Sep a nov"};
let agv = "ivh", seco = 1, vista = "rank", vari = "lluvia", epoca = "todo", spiK = 3, t = ULT.lluvia, sel = null, activos = Object.keys(E.CRIT), R = E.puestos(activos), todosR = false, ordA = "lluvia", todosA = false, map = null;
const clase = (v, cortes, inv) => { let k = 0; while (k < cortes.length && (inv ? v < cortes[k] : v >= cortes[k])) k++; return k; };
const delPuesto = q => R.find(r => r.n === q);
function valor(q){ const m = M[q]; return vista === "agua" ? null : vista === "rank" ? delPuesto(q).p : vista === "efecto" ? m.efe[epoca][vari] : V[vari].s(m, t); }
function color(v){ if (v == null) return "#ffffff"; if (vista === "rank") return RANK[Math.min(4, Math.floor((100 - v) / 20))]; const d = V[vari]; return vista === "efecto" ? d.colE[clase(v, d.efe, d.inv)] : d.col[clase(v, d.mes, d.inv)]; }
const texto = v => v == null ? (vari === "ndvi" && vista !== "rank" ? "sin dato por nubes" : "sin dato") : vista === "rank" ? nf(v) : sg(v, V[vari].d) + V[vari].u;

// ---------- mapa ----------
const caja = () => { const b = [180, 90, -180, -90]; for (const f of geo.features) for (const p of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) for (const [x, y] of p[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };
const movil = () => innerWidth <= 820, encuadre = () => ({padding:movil() ? {top:70, bottom:16, left:16, right:16} : {top:16, bottom:16, left:200, right:30}});
const marcas = [];
// Fuera del Tolima no se dibuja nada: esta capa borra el relieve que quedó afuera y deja ver el fondo de la página (los .cielo: calor,
// lluvia o cielo claro según la fase). Las capas del tablero van encima y se siguen viendo completas. Con el estarcido se marca lo de adentro (cada triángulo de abanico
// invierte el bit) y se borra lo demás.
const DEP = window.TOLIMA_DEP.map(p => p[0].map(([la, lo]) => [lo, la]));
function recorte(){ let p, um, a, b, n = 0; return {id:"fuera", type:"custom", renderingMode:"2d",
  onAdd(m, gl){ const sh = (t, x) => { const s = gl.createShader(t); gl.shaderSource(s, x); gl.compileShader(s); return s; }, v = [];
    p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 a;uniform mat4 m;void main(){gl_Position=m*vec4(a,0.,1.);gl_Position.z=0.;}")); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, "void main(){gl_FragColor=vec4(0.);}")); gl.linkProgram(p); um = gl.getUniformLocation(p, "m"); a = gl.getAttribLocation(p, "a");
    for (const r of DEP) { const q = r.map(c => { const z = maplibregl.MercatorCoordinate.fromLngLat(c); return [z.x, z.y]; }); for (let i = 1; i < q.length - 1; i++) v.push(...q[0], ...q[i], ...q[i + 1]); }
    n = v.length / 2; b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...v, -1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); },
  render(gl, {defaultProjectionData:{mainMatrix}}){
    gl.useProgram(p); gl.uniformMatrix4fv(um, false, mainMatrix); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST); gl.stencilMask(255); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false); gl.stencilFunc(gl.ALWAYS, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT); gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.uniformMatrix4fv(um, false, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); gl.drawArrays(gl.TRIANGLE_STRIP, n, 4);
    gl.clear(gl.STENCIL_BUFFER_BIT); gl.disable(gl.STENCIL_TEST); gl.enable(gl.BLEND); }}; }
function etiquetas(){   // los nombres que se chocan se ocultan: primero caben los de mayor puesto
  const oc = []; for (const k of marcas) { const p = map.project(k.getLngLat()), el = k.getElement(), w = el.dataset.w * 1, r = [p.x - w / 2 - 2, p.y - 15, p.x + w / 2 + 2, p.y + 15], ch = k.n !== sel && oc.some(o => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]); el.style.visibility = ch ? "hidden" : ""; if (!ch) oc.push(r); } }
function iniciarMapa(){
  try { map = new maplibregl.Map({container:"map", attributionControl:{compact:true}, bounds:caja(), fitBoundsOptions:encuadre(), minZoom:6.5, maxZoom:12, dragRotate:false, pitchWithRotate:false, touchPitch:false,
    style:{version:8, sources:{dem:Relieve.fuente(11), dep:{type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"MultiLineString", coordinates:DEP}}}, mun:{type:"geojson", data:geo, promoteId:"n"}, ...(W ? {era:{type:"geojson", data:W.geojson()}} : {}),}, layers:[{id:"fondo", type:"background", paint:{"background-color":"#ffffff"}},
      {id:"mun", type:"fill", source:"mun", paint:{"fill-color":["coalesce", ["feature-state", "c"], "#fff"], "fill-opacity":1}},
      ...(W ? [{id:"era", type:"fill", source:"era", layout:{visibility:"none"}, paint:{"fill-color":["coalesce", ["feature-state", "c"], "#fff"]}}, {id:"eral", type:"line", source:"era", layout:{visibility:"none"}, paint:{"line-color":"#7d6a58", "line-width":.7, "line-opacity":.7}}] : []),
      {id:"rel", type:"hillshade", source:"dem", paint:{"hillshade-exaggeration":.32, "hillshade-shadow-color":"#2b3340", "hillshade-highlight-color":"#ffffff", "hillshade-accent-color":"#5b6574"}},
      {id:"bor", type:"line", source:"mun", paint:{"line-color":"#ffffff", "line-width":1.1}},
      {id:"dep", type:"line", source:"dep", layout:{"line-join":"round"}, paint:{"line-color":"#8a5a34", "line-width":1.8}},
      {id:"sel", type:"line", source:"mun", filter:["==", ["get", "n"], ""], paint:{"line-color":"#10151f", "line-width":3}}]}}); }
  catch (e) { console.warn(e); $("#carga").textContent = "Este navegador no puede dibujar el mapa. Las listas y tablas sí funcionan."; $("#carga").style.position = "relative"; return; }
  window.elNinoMapa = map;   // pruebas
  map.touchZoomRotate.disableRotation(); map.addControl(new maplibregl.NavigationControl({showCompass:false}), "top-right");
  const pop = new maplibregl.Popup({closeButton:false, closeOnClick:false, offset:10});
  map.on("mousemove", "mun", e => { map.getCanvas().style.cursor = "pointer"; const q = e.features[0].properties.n; pop.setLngLat(e.lngLat).setHTML(vista === "agua" ? globoAgua(q, e.lngLat) : `<b>${esc(q)}</b><br>${globo(q)}`).addTo(map); });
  map.on("mouseleave", "mun", () => { map.getCanvas().style.cursor = ""; pop.remove(); });
  map.on("click", "mun", e => { const q = e.features[0].properties.n; if (vista === "agua") { pop.setLngLat(e.lngLat).setHTML(globoAgua(q, e.lngLat)).addTo(map); if (q !== sel) elegir(q, movil()); } else elegir(q); }); map.on("moveend", etiquetas);
  // si cambia el alto o el ancho (los botones ocupan una o dos filas) se vuelve a encuadrar, salvo que usted ya haya movido el mapa
  let movido = false; map.on("movestart", e => { if (e.originalEvent) movido = true; }); $(".maplibregl-ctrl-top-right").addEventListener("click", () => { movido = true; });
  new ResizeObserver(() => { map.resize(); if (!movido) map.fitBounds(caja(), {...encuadre(), duration:0}); }).observe($(".mapwrap"));
  for (const r of R) { const el = document.createElement("div"); el.className = "lug"; const [la, lo] = puntos[r.n], k = new maplibregl.Marker({element:el}).setLngLat([lo, la]).addTo(map); k.n = r.n; marcas.push(k); }
  const fin = () => $("#carga").classList.add("fin"); map.once("load", () => { map.addLayer(recorte(), "bor"); $(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"); pintarMapa(); fin();
    if (!SOLO) CapasTablero.ml(map, $(".mapwrap"), {clave:"elnino", sin:["mun"], estilo:movil() ? "left:10px;top:64px" : "right:50px;top:10px", tocar:false}); }); }
// en «ERA (Cortolima)» el dato es de la cuenca que se toca, no del municipio
function globoAgua(q, ll){ const u = W.en(ll.lat, ll.lng); if (!u) return `<b>${esc(q)}</b><br>Esta parte no está en las fases I y II.`; const d = W.VAR[agv];
  return `<b>${esc(u.n)}</b><br>${esc(W.cuenca(u))} · ${esc(q)}<br>${d.t}${d.anio ? `, año ${seco ? "seco" : "medio"}` : ""}: <b>${W.nivel(agv, u, seco)}</b>${agv === "ivh" ? `<br>Uso del agua: ${W.nivel("iua", u, seco).toLowerCase()}. Regulación: ${W.nivel("irh", u).toLowerCase()}` : ""}<br>Demanda: ${W.txDemanda(u)}`; }
const globo = q => { const v = valor(q), r = delPuesto(q); return vista === "rank" ? `Puesto ${r.i} de 47 (${nf(v)} puntos)` : `${vari === "spi" ? (k => `SPI de ${k} ${k === 1 ? "mes" : "meses"}`)(vista === "efecto" ? 3 : spiK) : V[vari].t}: <b>${texto(v)}</b>${vista === "mes" ? `<br>${mesL(t)}${vari === "lluvia" && E.num(M[q].v[t]) ? `: ${nf(M[q].v[t])} mm; normal ${nf(M[q].clim[t % 12])} mm` : ""}` : ""}`; };
function pintarMapa(){
  if (!map?.getSource("mun")) return;
  for (const q of E.nombres) map.setFeatureState({source:"mun", id:q}, {c:color(valor(q))});
  if (W) { for (const l of ["era", "eral"]) map.setLayoutProperty(l, "visibility", vista === "agua" ? "visible" : "none"); if (vista === "agua") for (const u of W.D.u) map.setFeatureState({source:"era", id:u.i}, {c:W.color(agv, u, seco)}); map.setPaintProperty("bor", "line-color", vista === "agua" ? "#10151f" : "#ffffff"); }
  map.setFilter("sel", ["==", ["get", "n"], sel || ""]);
  for (const k of marcas) { const el = k.getElement(), v = valor(k.n), c = color(v), l = [1, 3, 5].reduce((s, i, j) => s + parseInt(c.slice(i, i + 2), 16) * [.3, .59, .11][j], 0); el.innerHTML = `${esc(k.n)}<b>${v == null ? "" : vista === "rank" ? delPuesto(k.n).i : texto(v)}</b>`; el.classList.toggle("osc", l < 135); el.dataset.w = el.offsetWidth; }
  etiquetas(); }
function leyenda(){
  const d = V[vari], c = vista === "efecto" ? d.efe : d.mes, z = x => (x < 0 ? "−" : x > 0 && vari !== "spi" ? "+" : "") + nf(Math.abs(x), Number.isInteger(x) ? 0 : Number.isInteger(+(x * 10).toFixed(6)) ? 1 : 2) + d.u;
  if (vista === "agua") { const a = W.VAR[agv], T = W.niveles(agv); $("#leyc").innerHTML = `<b>${a.t}</b><ul>${T.map((x, i) => `<li><i style="background:${a.col[i]}"></i>${x}</li>`).join("")}<li><i style="background:#fff"></i>Sin evaluar en las fases I y II</li></ul><span style="color:#c5ccd8">Cortolima, ERA 2022 y 2023</span>`; return; }
  if (vista === "rank") { $("#leyc").innerHTML = `<b>Puntos de vulnerabilidad</b> (cálculo propio)<ul>${["80 a 100", "60 a 80", "40 a 60", "20 a 40", "0 a 20"].map((x, i) => `<li><i style="background:${RANK[i]}"></i>${["Muy alta", "Alta", "Media", "Baja", "Muy baja"][i]}<em>${x}</em></li>`).join("")}</ul>`; return; }
  const ef = vista === "efecto", CAL = ["Más caliente", "", "", "Cerca de lo normal", "", "", "Más fresco"], P = {spi:["Muy seco", "", "", "Cerca de lo normal", "", "", "Muy húmedo"], t:CAL, tx:CAL, ndvi:["Menos verde", "", "", "Cerca de lo normal", "", "", "Más verde"]}[vari] || ["Más seco", "", "", "Cerca de lo normal", "", "", "Más húmedo"], Q = ef ? [P[0], "", "", "", "", P[3], P[6]] : P;
  const rango = i => i === 0 ? (d.inv ? "más de " : "menos de ") + z(c[0]) : i === 6 ? (d.inv ? "menos de " : "más de ") + z(c[5]) : `${z(d.inv ? c[i] : c[i - 1])} a ${z(d.inv ? c[i - 1] : c[i])}`;
  $("#leyc").innerHTML = `<b>${d.t}</b><ul>${(ef ? d.colE : d.col).map((x, i) => `<li><i style="background:${x}"></i>${Q[i]}<em>${rango(i)}</em></li>`).join("")}<li><i style="background:#fff"></i>${vari === "ndvi" ? "Sin dato: muchas nubes" : "Sin dato"}</li></ul><span style="color:#c5ccd8">${d.f}</span>`; }

// ---------- barra de meses: arriba el ONI, abajo el dato elegido (dos franjas, cada una con su escala) ----------
const cv = $("#cg"), g = cv.getContext("2d");
function serieAbajo(){ const m = M[sel || "Tolima"], d = V[vari]; return Array.from({length:E.n}, (_, i) => d.s(m, i)); }
function barra(){
  const W = cv.clientWidth, H = cv.clientHeight, k = devicePixelRatio || 1; if (!W) return; if (cv.width !== Math.round(W * k)) cv.width = Math.round(W * k); if (cv.height !== Math.round(H * k)) cv.height = Math.round(H * k);
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); const x = i => i / E.n * W, a = Math.max(1, W / E.n), h1 = 50, y0 = 27, s = serieAbajo(), h2 = H - h1 - 18, m0 = h1 + h2 / 2, tope = Math.abs(V[vari].mes[0]) * 1.35;
  for (const e of E.EV) { g.fillStyle = "#e8833a26"; g.fillRect(x(e.i), 0, x(e.j + 1) - x(e.i), H - 16); }
  E.oni.forEach((v, i) => { if (!E.num(v)) return; g.fillStyle = E.fase[i] === "N" ? "#e8833a" : E.fase[i] === "L" ? "#5aa2e6" : "#6b7688"; const z = v / 2.8 * 24; g.fillRect(x(i), Math.min(y0, y0 - z), a, Math.max(1, Math.abs(z))); });
  const d = V[vari]; s.forEach((v, i) => { if (v == null) return; const z = Math.max(-1, Math.min(1, v / tope)) * h2 / 2; g.fillStyle = d.col[clase(v, d.mes, d.inv)]; g.fillRect(x(i), Math.min(m0, m0 - z), a, Math.max(1, Math.abs(z))); });
  g.fillStyle = "#3a4456"; g.fillRect(0, y0, W, 1); g.fillRect(0, m0, W, 1); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; g.fillStyle = "#b9c1ce"; g.textAlign = "center";
  const paso = W < 520 ? 10 : 5; for (let y = 1985; y <= E.anio(E.n - 1); y += paso) { const X = x((y - E.INI) * 12); g.fillRect(X, H - 16, 1, 3); g.fillText(y, X, H - 3); }
  g.textAlign = "left"; const rot = (tx, y) => { g.fillStyle = "#10151fc9"; g.fillRect(0, y - 10, g.measureText(tx).width + 6, 13); g.fillStyle = "#dbe3ee"; g.fillText(tx, 3, y); }; rot("Índice ONI", 11); rot(`${vari === "spi" ? `SPI de ${spiK} ${spiK === 1 ? "mes" : "meses"}` : d.t}, ${sel || "Tolima"}`, h1 + 11);
  g.fillStyle = "#fff"; g.fillRect(x(t) + a / 2 - 1, 0, 2, H - 16); g.beginPath(); g.arc(x(t) + a / 2, H - 16, 4, 0, 7); g.fill(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", mesL(t)); }
let toca = null; const ira = i => { t = Math.max(0, Math.min(E.n - 1, i)); if (vista !== "mes") { vista = "mes"; todo(); } else { explica(); cielo(); pintarMapa(); reloj(); barra(); } };
$("#graf").addEventListener("pointerdown", e => { parar(); const f = e => { const b = cv.getBoundingClientRect(); ira(Math.floor((e.clientX - b.left) / b.width * E.n)); }; f(e); $("#graf").setPointerCapture(e.pointerId); $("#graf").onpointermove = f; });
for (const e of ["pointerup", "pointercancel"]) $("#graf").addEventListener(e, () => { $("#graf").onpointermove = null; });
$("#rango").max = E.n - 1; $("#rango").addEventListener("input", e => { parar(); ira(+e.target.value); });
function parar(){ clearInterval(toca); toca = null; $("#play").textContent = "▶ Reproducir"; }
$("#play").onclick = () => { if (toca) return parar(); if (vista !== "mes" || t >= E.n - 1) ira(ACTL.i - 12); $("#play").textContent = "⏸ Pausa"; toca = setInterval(() => { if (t >= ultMes()) return parar(); ira(t + 1); }, CALMA ? 1200 : 450); };
const ultMes = () => vari === "lluvia" || vari === "spi" ? ULT.lluvia : ULT[vari];
$("#ant").onclick = () => { parar(); ira(t - 1); }; $("#sig").onclick = () => { parar(); ira(t + 1); }; $("#ult").onclick = () => { parar(); ira(ultMes()); };
addEventListener("resize", barra);

function reloj(){
  const o = E.oni[t], fa = {N:"El Niño", L:"La Niña", ".":"Fase neutral"}[E.fase[t]];
  if (vista === "agua") { const a = W.VAR[agv]; $("#rh").textContent = a.b; $("#rd").textContent = `${a.anio ? `Año ${seco ? "seco (2015-2016)" : "medio (1990-2021)"}. ` : ""}Cortolima, ERA 2022 y 2023`; }
  else if (vista === "rank") { $("#rh").textContent = "Municipios más vulnerables"; $("#rd").textContent = movil() ? "El número es el puesto: 1 es el más vulnerable" : "a condiciones secas durante El Niño. El número es el puesto: 1 es el más vulnerable"; }
  else if (vista === "efecto") { $("#rh").textContent = movil() ? V[vari].b : `${V[vari].b}: efecto de El Niño`; $("#rd").textContent = `Promedio de ${E.meses(epoca).length} meses con El Niño, ${E.anio(PAS[0].i)} a ${E.anio(PAS.at(-1).j)}${epoca === "todo" ? "" : `, solo ${EPT[epoca].toLowerCase()}`}`; }
  else { $("#rh").textContent = mesL(t).replace(/^./, c => c.toUpperCase()); const v = V[vari].s(M.Tolima, t); $("#rd").textContent = `${E.num(o) ? `${fa}, ONI ${sg(o, 1)}` : "Fase por confirmar: falta el ONI de NOAA"} · Tolima: ${v == null ? "sin dato" : sg(v, V[vari].d) + V[vari].u}`; if (vari === "tx" && E.anio(t) === 2026) $("#rd").innerHTML += `<br><b style="color:#ffd08a">Para 2026 este modelo da temperaturas más bajas que las medidas por el IDEAM. Use la temperatura media.</b>`; if (vari === "def") $("#rd").innerHTML += `<br><b style="color:#ffd08a">Este cálculo puede ser impreciso en un mes aislado. ${t > ULT.def ? "Llega" : "Los datos llegan"} hasta ${mesL(ULT.def)}.</b>`; } }
function botones(){
  const p = (id, L, on, attr) => $(id).innerHTML = L.map(([k, n]) => `<button type="button" data-${attr}="${k}" class="${k === on ? "on" : ""}" aria-pressed="${k === on}">${n}</button>`).join("");
  for (const b of $("#vista").children) { b.classList.toggle("on", b.dataset.v === vista); b.setAttribute("aria-pressed", b.dataset.v === vista); }
  if (vista === "agua") { p("#vari", Object.entries(W.VAR).map(([k, d]) => [k, d.b]), agv, "a"); p("#epoca", [[1, "Año seco"], [0, "Año medio"]], seco, "y"); } else p("#vari", Object.entries(V).map(([k, d]) => [k, d.b]), vari, "k"), p("#epoca", Object.entries(EPT), epoca, "e"); p("#escala", [[1, "1 mes"], [3, "3 meses"], [6, "6 meses"], [12, "12 meses"]], spiK, "s");
  $("#vari").hidden = vista === "rank"; $("#epoca").hidden = vista === "agua" ? !W.VAR[agv].anio : vista !== "efecto"; $("#escala").hidden = vista !== "mes" || vari !== "spi"; $("#legv").textContent = ""; }
$(".barra").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset; if (d.v) { if (d.v !== "mes") parar(); vista = d.v; if (vista === "mes" && V[vari].s(M.Tolima, t) == null) t = ultMes(); } else if (d.k) { vari = d.k; if (vista === "mes" && V[vari].s(M.Tolima, t) == null) t = Math.min(t, ultMes()); } else if (d.a) agv = d.a; else if (d.y) seco = +d.y; else if (d.e) epoca = d.e; else if (d.s) spiK = +d.s; todo(); });
// El fondo sigue la fase del mes que se ve, según el ONI publicado; si ese mes aún no tiene ONI no se supone una fase y queda liso.
// En la ERA el año seco es El Niño de 2015-2016 y lo demás va neutral. Las otras dos vistas son sobre El Niño y llevan su fondo.
function cielo(){ const f = vista === "agua" ? (W.VAR[agv].anio && seco ? "N" : "O") : vista !== "mes" ? "N" : !E.num(E.oni[t]) ? "" : {N:"N", L:"L"}[E.fase[t]] || "O"; for (const c of document.querySelectorAll(".cielo")) c.classList.toggle("on", !!f && c.classList.contains(f)); }
// explicación de lo que se ve, encima del mapa
const SPIQ = {1:"Muestra déficits de lluvia cortos, de unas semanas", 3:"Muestra la sequía de una temporada, que afecta los pastos y los cultivos", 6:"Muestra la sequía de medio año, que ya puede reducir el caudal de las quebradas y los ríos", 12:"Muestra la sequía prolongada, que afecta ríos, embalses y agua subterránea"};
const lapso = (i, k) => k === 1 ? `la lluvia de ${mesL(i)}` : `la lluvia acumulada de ${k} meses, de ${mesL(i - k + 1)} a ${mesL(i)}`;
let expH = "", expO = !matchMedia("(max-width:760px)").matches;   // en el celular empieza plegada, para que se vea el mapa; la explicación se pliega y así se queda al cambiar de dato o de mes
function explica(){
  const X = $("#exp"); let h = "";
  if (vista === "rank") h = `<p><b>Cómo se calcula la vulnerabilidad.</b> Es un cálculo propio, no un índice oficial. Es el promedio de ${activos.length === 1 ? "este criterio" : `estos ${activos.length} criterios`}, y en cada uno los 47 municipios van de 0 (el menos expuesto) a 100 (el más expuesto):</p><ol>${activos.map(k => `<li><b>${E.CRIT[k].n}:</b> ${E.CRIT[k].d}.</li>`).join("")}</ol>`;
  else if (vista === "agua") h = `<p><b>ERA: Evaluación Regional del Agua</b>, de Cortolima y la Universidad del Tolima: <a href="https://cortolima.gov.co/images/ERA/PRODUCTO-19-INFORME-FINAL2-2.pdf" target="_blank" rel="noopener">fase I, de 2022</a> (cuencas del norte y del Coello) y <a href="https://cortolima.gov.co/images/ERA/Informe_final_ERA_F2_v2.pdf" target="_blank" rel="noopener">fase II, de 2023</a> (sur). El agua disponible se calculó con datos de 1990 a 2021.</p><p>${W.VAR[agv].anio ? (seco ? "<b>Año seco:</b> el de 2015 a 2016, el evento de El Niño más fuerte de los registros del estudio." : "<b>Año medio:</b> el promedio de 1990 a 2021.") : "<b>Regulación:</b> un solo valor por cuenca, sin año seco ni medio."}</p>`;
  else if (vari === "spi") { const k = vista === "efecto" ? 3 : spiK;
    h = `<p><b>SPI: Índice Estandarizado de Precipitación.</b> Indica qué tan inusual es la lluvia de un período frente a la de esos mismos meses entre 1991 y 2020. 0 es lo normal; −1 o menos es sequía moderada, −1,5 severa y −2 extrema. Los valores positivos indican más lluvia de lo normal.</p>
      <p><b>${k === 1 ? "1 mes" : k + " meses"}:</b> ${vista === "efecto" ? "cada valor compara la lluvia acumulada de 3 meses seguidos" : `compara ${lapso(t, k)}`}. ${SPIQ[k]}.</p>`; }
  else if (vari === "ndvi") h = `<p><b>NDVI: Índice de Vegetación de Diferencia Normalizada.</b> Mide desde el satélite el verdor y la densidad de la vegetación, comparando la luz roja que absorben con la infrarroja que reflejan. Cerca de 0 es suelo sin vegetación; cerca de 1, vegetación densa y sana.</p><p>El mapa muestra cuánto cambió ese verdor frente a lo normal del mismo mes (2014 a 2025): −10 % es un 10 % menos verde.</p>`;
  else if (vari === "def") h = `<p><b>Déficit hídrico:</b> el agua que las plantas necesitaban y no encontraron en el suelo. Junta la lluvia, el calor y la capacidad del suelo para retener agua. Un milímetro es un litro por metro cuadrado.</p><p>${vista === "efecto" ? "El mapa muestra cuántos milímetros más les faltan cada mes con El Niño. El orden de los municipios es consistente: cambia muy poco si se repite el cálculo con la lluvia de CHIRPS" : `Sirve para consultar años anteriores. No muestra la sequía actual: los datos van hasta ${mesL(ULT.def)}`}.</p>`;
  if (expH !== h) { expH = h; X.innerHTML = h && `<details${expO ? " open" : ""}><summary>Qué muestra el mapa</summary>${h}</details>`; const d = X.querySelector("details"); if (d) d.ontoggle = () => { expO = d.open; }; } X.hidden = !h; }
function todo(){ botones(); explica(); cielo(); leyenda(); reloj(); pintarMapa(); barra(); }

// ---------- panel ----------
const mun = q => `<button type="button" class="enl" data-mun="${esc(q)}">${esc(q)}</button>`, rangoEv = e => `${mesC(e.i)} a ${e.abierto ? "hoy" : mesC(e.j)}`;
// Cortolima, 3 jun 2026 (El Nuevo Día): municipios con más incendios, sequías y falta de lluvia en sus registros desde 2014
const CORT = ["Alpujarra", "Alvarado", "Ambalema", "Armero (Guayabal)", "Ataco", "Chaparral", "Coello", "Coyaima", "Cunday", "Espinal", "Flandes", "Guamo", "Honda", "Lérida", "Líbano", "Mariquita", "Melgar", "Murillo", "Natagaima", "Ortega", "Piedras", "Planadas", "Prado", "Purificación", "Rovira", "Saldaña", "San Luis", "Suárez", "Venadillo"];
const URLC = "https://www.elnuevodia.com.co/tolima/municipios-del-tolima-que-mas-podrian-sufrir-por-el-fenomeno-del-nino-537103";
function intro(){
  const T = M.Tolima.efe.todo, S = [...E.nombres].sort((a, b) => M[a].efe.todo.lluvia - M[b].efe.todo.lluvia), a = S.slice(0, 4), z = S.slice(-4).reverse(), x = ACT && E.evento(M.Tolima, ACT);
  $("#intro").innerHTML = `<h2>Municipios más afectados por la sequía con El Niño</h2>
    <p>En los ${PAS.length} El Niño entre ${E.anio(PAS[0].i)} y ${E.anio(PAS.at(-1).j)}, el Tolima recibió en promedio <b>${nf(-T.lluvia)} % menos lluvia</b> de lo normal. La mayor reducción fue en ${a.map(mun).join(", ")} (entre ${nf(-M[a[3]].efe.todo.lluvia)} y ${nf(-M[a[0]].efe.todo.lluvia)} % menos). Donde menos, en ${z.map(mun).join(", ")} (entre ${nf(-M[z[0]].efe.todo.lluvia)} y ${nf(-M[z[3]].efe.todo.lluvia)} % menos).</p>
    <p>Sin El Niño, un mes de cada ${nf(100 / T.secoNo)} está en sequía. Con El Niño, uno de cada ${nf(100 / T.seco)}.</p>
    ${ACT ? `<div class="av"><p><b>Hay un evento de El Niño en curso</b> desde ${mesL(ACT.i)}, con el ONI en ${sg(E.oni[ULT.oni], 1)} en ${mesL(ULT.oni)}. De ${MESL[ACT.i % 12]} a ${mesL(ULT.lluvia)} el Tolima recibió ${nf(-x.lluvia)} % menos lluvia de lo normal, y el suelo tuvo ${nf(-x.hs)} % menos humedad. La lluvia de los últimos meses: ${[2, 1, 0].map(k => ULT.lluvia - k).filter(i => i >= ACT.i).map(i => `${MESL[i % 12]} ${sg(M.Tolima.x.lluvia[i])} %`).join(", ")}.</p>${par ? `<p><b>Dato preliminar, ${parT}:</b> en el Tolima cayeron ${parD("Tolima")}. Puede cambiar cuando se publique el dato final.</p>` : ""}
      <p>NOAA, 10 de diciembre de 2026: lo más probable es que llegue a su máximo entre diciembre y enero y que haya terminado entre abril y junio de 2027 (58 %). <a href="https://watchers.news/2026/12/10/noaa-lowers-chance-of-historic-strength-el-nino-to-25-but-very-strong-event-remains-likely/" target="_blank" rel="noopener">Resumen del boletín</a></p></div>` : ""}
    <p class="hint">Toque un municipio en el mapa para ver su detalle.</p>`; }
function rank(){
  const V_ = todosR ? R : R.slice(0, 10), n10 = R.slice(0, 15).filter(r => CORT.includes(r.n)).length;
  $("#rank").innerHTML = `<h2>Puesto de vulnerabilidad</h2>
    <p>Es un <b>cálculo propio de esta página, no un índice oficial</b>. Cada criterio ordena los 47 municipios de 0 (el menos expuesto) a 100 (el más expuesto) y el puntaje es el promedio. Quite un criterio para ver cómo cambia la lista:</p>
    <div class="cri">${Object.entries(E.CRIT).map(([k, c]) => `<label><input type="checkbox" data-c="${k}"${activos.includes(k) ? " checked" : ""}><span>${c.n}<small>${c.d}</small></span></label>`).join("")}</div>
    <ol class="rk">${V_.map(r => `<li class="${r.n === sel ? "sel" : ""}"><button type="button" data-mun="${esc(r.n)}"><span class="n">${r.i}</span><b>${esc(r.n)}${r.firme ? " ●" : ""}</b><span class="p">${nf(r.p)}</span><span class="tr"><i style="width:${r.p}%"></i></span><small>${linea(r.n)}</small></button></li>`).join("")}</ol>
    <p style="margin-top:8px"><button type="button" class="btn" data-ver="r">${todosR ? "Ver solo 10" : "Ver los 47 municipios"}</button> <button type="button" class="btn" data-ver="csv">Descargar tabla (CSV)</button></p>
    <p class="hint">● Sigue entre los 15 primeros aunque se quite cualquiera de los tres criterios, así que su puesto no depende de uno solo.</p>
    <p class="hint">Para comparar: ${n10} de los 15 primeros están entre los 29 municipios que <a href="${URLC}" target="_blank" rel="noopener">Cortolima priorizó en junio de 2026</a> por sus registros de incendios, sequías y falta de lluvia.</p>`; }
const linea = q => { const m = M[q], e = m.efe.todo; return `Con El Niño: ${sg(e.lluvia)} % de lluvia, ${sg(e.hs, 1)} % de humedad del suelo, ${sg(e.tx, 1)} °C en las máximas. ${nf(m.ha)} ha sembradas, ${nf(m.res)} reses`; };
function ahora(){
  const COL = {n:"Municipio", lluvia:"Lluvia", ult:"Lluvia " + mesC(ULT.lluvia), spi:"SPI-3 más bajo", hs:"Suelo", ndvi:"NDVI"}, F = E.nombres.map(q => ({n:q, ...E.evento(M[q], ACTL), ult:M[q].x.lluvia[ULT.lluvia]})), s = 1;
  F.sort((a, b) => ordA === "n" ? a.n.localeCompare(b.n, "es") : s * ((a[ordA] ?? 99) - (b[ordA] ?? 99)));
  $("#ahora").innerHTML = `<h2>Situación de cada municipio en ${FN}</h2><p>Diferencia con lo normal desde ${mesL(ACTL.i)}. Lluvia y SPI llegan hasta ${mesL(Math.min(ULT.lluvia, ACTL.j))}; la humedad del suelo, hasta ${mesL(Math.min(ULT.hs, ACTL.j))}; el NDVI, hasta ${mesL(Math.min(ULT.ndvi, ACTL.j))}. Toque un título para ordenar.</p>
    <div class="ancha"><table><tr>${Object.entries(COL).map(([k, n]) => `<th${k === ordA ? ` aria-sort="ascending"` : ""}><button type="button" data-ord="${k}">${n}${k === ordA ? " ▾" : ""}</button></th>`).join("")}</tr>
    ${(todosA ? F : F.slice(0, 10)).map(f => `<tr class="${f.n === sel ? "sel" : ""}"><td>${mun(f.n)}</td><td>${sg(f.lluvia)} %</td><td>${sg(f.ult)} %</td><td>${sg(f.spi, 1)}</td><td>${sg(f.hs)} %</td><td>${f.ndvi == null ? "nubes" : sg(f.ndvi) + " %"}</td></tr>`).join("")}</table></div>
    <p style="margin-top:8px"><button type="button" class="btn" data-ver="a">${todosA ? "Ver solo 10" : "Ver los 47 municipios"}</button></p>`; }
const tablaEv = m => `<div class="ancha"><table><tr><th>El Niño</th><th>ONI máx.</th><th>Lluvia</th><th>Temp. media</th><th>Suelo</th><th>NDVI</th></tr>${[...E.EV].reverse().map(e => { const z = E.evento(m, e); return `<tr${e.abierto ? ' class="sel"' : ""}><td><button type="button" class="enl" data-t="${e.i}">${rangoEv(e)}</button></td><td>${sg(e.max, 1)}</td><td>${sg(z.lluvia)} %</td><td>${sg(z.t, 1)} °C</td><td>${sg(z.hs)} %</td><td>${z.ndvi == null ? "—" : sg(z.ndvi) + " %"}</td></tr>`; }).join("")}</table></div>`;
function eventos(){ $("#evs").innerHTML = `<h2>Todos los eventos de El Niño desde ${E.INI}, promedio del Tolima</h2>${tablaEv(M.Tolima)}<p class="hint">Diferencia con el promedio de 1991 a 2020 en los meses de cada evento; el NDVI existe desde 2014 y se compara con 2014 a 2025. La temperatura sube también por el calentamiento de fondo: por eso los eventos recientes aparecen más cálidos. Toque uno para verlo en el mapa.</p>`; }
const CULT = m => m.agro.eva.slice(0, 6);
function agro(){
  const S = E.puestos(["seca"]), alto = new Set(S.slice(0, 16).map(r => r.n)), cu = {}; for (const q of E.nombres) for (const c of M[q].agro.eva) { const x = cu[c[0]] ||= [0, 0]; x[0] += c[2]; if (alto.has(q)) x[1] += c[2]; }
  const F = Object.entries(cu).filter(x => x[1][0] >= 1500).sort((a, b) => b[1][1] - a[1][1]).slice(0, 10), rs = E.nombres.reduce((s, q) => s + (M[q].res || 0), 0), ra = [...alto].reduce((s, q) => s + (M[q].res || 0), 0), mx = Math.max(...F.map(x => x[1][1]));
  $("#agro").innerHTML = `<h2>Cultivos y ganado en los municipios más afectados por la sequía</h2><p>En los 16 municipios más afectados por la sequía con El Niño (${S.slice(0, 5).map(r => mun(r.n)).join(", ")} y otros 11) está el <b>${nf(100 * ra / rs)} % del ganado</b> del Tolima, ${nf(ra)} reses, y estas hectáreas sembradas:</p>
    ${F.map(([c, x]) => `<div class="bar"><span>${esc(c)}</span><span>${nf(x[1])} ha <em>· ${nf(100 * x[1] / x[0])} % del Tolima</em></span><span class="tr"><i style="width:${100 * x[1] / mx}%"></i></span></div>`).join("")}
    <p class="hint">${esc(E.A.fuentes.eva)}. ${esc(E.A.fuentes.bov)}. Los datos no indican qué parte tiene riego: el arroz de la zona plana, por ejemplo, depende de los distritos de riego y de los ríos, no solo de la lluvia local.</p>`; }
let todosD = false, defO = true;
function deficit(){ const S = $("#defi"); S.hidden = !TC; if (!TC) return; const an = m => m.clim_def.reduce((a, b) => a + b, 0), F = [...E.nombres].sort((a, b) => M[b].efe.todo.def - M[a].efe.todo.def), z = F.slice(-3).reverse();
  S.innerHTML = `<details${defO ? " open" : ""}><summary><h2>Municipios con mayor déficit de agua en el suelo</h2></summary>
    <p>El déficit hídrico es el agua que las plantas necesitaban y no encontraron en el suelo. Con El Niño aumenta sobre todo en ${F.slice(0, 4).map(mun).join(", ")}: unos ${nf(M[F[3]].efe.todo.def)} a ${nf(M[F[0]].efe.todo.def)} mm más cada mes. En ${z.map(mun).join(", ")} casi no cambia.</p>
    <div class="ancha"><table><tr><th>Municipio</th><th>Con El Niño, cada mes ▾</th><th>Normal, todo el año</th></tr>${(todosD ? F : F.slice(0, 10)).map(q => `<tr class="${q === sel ? "sel" : ""}"><td>${mun(q)}</td><td><b>${sg(M[q].efe.todo.def, 1)} mm</b></td><td>${nf(an(M[q]))} mm</td></tr>`).join("")}</table></div>
    <p style="margin-top:8px"><button type="button" class="btn" data-ver="d">${todosD ? "Ver solo 10" : "Ver los 47 municipios"}</button> <button type="button" class="btn" data-ver="md">Ver en el mapa</button></p>
    <p class="hint">TerraClimate, 1981 a ${E.anio(ULT.def)}. No incluye el riego y no muestra la sequía actual. <b>No entra en el puesto de vulnerabilidad.</b></p></details>`; S.firstChild.ontoggle = e => { defO = e.target.open; }; }
let todosW = false;
function agua(){ const S = $("#agua"); S.hidden = !W; if (!W) return;
  const F = E.nombres.map(q => ({n:q, ...W.municipio(q)})).filter(f => f.ev >= 50).sort((a, b) => b.ivh[1] - a.ivh[1] || b.iua[1] - a.iua[1]), no = E.nombres.filter(q => W.municipio(q).ev < 5), medias = E.nombres.filter(q => { const v = W.municipio(q).ev; return v >= 5 && v < 50; });
  const alto = F.filter(f => f.ivh[1] >= 15).map(f => f.n), dos = alto.filter(q => delPuesto(q).i <= 15), otros = alto.filter(q => delPuesto(q).i > 15);
  S.innerHTML = `<h2>Dónde hay riesgo de desabastecimiento de agua, según Cortolima</h2>
    <p>La Evaluación Regional del Agua mide, cuenca por cuenca, cuánta agua hay y cuánta se usa. Su índice de riesgo de desabastecimiento (IVH) indica ${W.QUE.ivh}.</p>
    <p>${otros.length ? `Aparecen municipios que no están entre los 15 primeros de la lista de arriba: en ${otros.map(mun).join(", ")}, el 15 % del área o más tiene riesgo alto o muy alto en un año seco, sobre todo porque el uso de agua es alto frente a la disponible. ` : ""}${dos.length ? `En ${dos.map(mun).join(", ")} coinciden las dos cosas: están entre los 15 primeros y tienen ese riesgo.` : ""}</p>
    <div class="ancha"><table><tr><th>Municipio</th><th>En riesgo alto o muy alto, año medio</th><th>Año seco ▾</th><th>Uso alto a crítico, año seco</th></tr>
    ${(todosW ? F : F.slice(0, 10)).map(f => `<tr class="${f.n === sel ? "sel" : ""}"><td>${mun(f.n)}${f.ev < 95 ? "*" : ""}</td><td>${nf(f.ivh[0])} %</td><td><b>${nf(f.ivh[1])} %</b></td><td>${nf(f.iua[1])} %</td></tr>`).join("")}</table></div>
    <p style="margin-top:8px"><button type="button" class="btn" data-ver="w">${todosW ? "Ver solo 10" : `Ver los ${F.length} municipios evaluados`}</button> <button type="button" class="btn" data-ver="mw">Ver en el mapa</button></p>
    <p class="hint">Porcentaje del área evaluada de cada municipio. * Evaluado solo en parte. Las fases I y II no cubren ${no.join(", ")}; y de ${medias.join(", ")} cubren menos de la mitad. Por eso el agua <b>no entra en el puesto de vulnerabilidad</b>: no se podrían comparar los 47.</p>`; }
function aguaDe(q){ if (!W) return ""; const w = W.municipio(q), t = `<h3>Agua, según Cortolima</h3>`; if (w.ev < .5) return t + `<p>Este municipio no está en las fases I y II de la Evaluación Regional del Agua.</p>`;
  return t + `<p>${w.ev < 95 ? `Las fases I y II cubren el ${nf(Math.max(1, w.ev))} % del municipio. De esa parte, el` : "El"} <b>${nf(w.ivh[1])} %</b> está en riesgo alto o muy alto de desabastecimiento en un año seco, y el ${nf(w.ivh[0])} % en un año medio.</p>
    <div class="ancha"><table><tr><th>Cuenca</th><th>Área del municipio</th><th>Riesgo, año seco</th><th>Uso, año seco</th></tr>${w.l.slice(0, 8).map(({u, p}) => `<tr><td>${esc(u.n)}</td><td>${nf(p, p < 1 ? 1 : 0)} %</td><td>${W.nivel("ivh", u, 1)}</td><td>${W.nivel("iua", u, 1)}</td></tr>`).join("")}</table></div>${w.l.length > 8 ? `<p class="hint">Se muestran las 8 cuencas más grandes de ${w.l.length}.</p>` : ""}`; }
function reportes(){
  $("#rep").innerHTML = `<h2>Desabastecimiento de agua reportado en 2026</h2><p>Información publicada, para comparar con los datos. No es una lista completa.</p><table>
    <tr><td><b>23 sep.</b> Cortolima: racionamiento en ${mun("Falan")}, ${mun("Honda")} y ${mun("Anzoátegui")}. El Gualí llevaba 36 % menos agua, el Saldaña 27 % y el Combeima 11 %. <a href="https://www.pulzo.com/nacion/sequia-en-tolima-municipios-afectados-caida-del-caudal-y-recomendaciones-de-cortolima-PP5311440A" target="_blank" rel="noopener">Pulzo</a></td></tr>
    <tr><td><b>29 sep.</b> ${mun("San Luis")}: racionamiento en la vereda La Flor, según sus habitantes. <a href="https://www.noticiasrcn.com/colombia/sequia-por-fenomeno-de-el-nino-ya-provoca-racionamientos-y-desabastecimiento-de-agua-en-tolima-y-boyaca-1066335" target="_blank" rel="noopener">Noticias RCN</a></td></tr>
    <tr><td><b>4 sep.</b> ${mun("Natagaima")}: unas 4.000 personas del acueducto de Belú sin agua suficiente y más de 23.000 reses en riesgo, según la alcaldía. <a href="https://www.elnuevodia.com.co/tolima/alerta-por-fuerte-sequia-que-golpea-familias-y-al-ganado-en-natagaima-539273" target="_blank" rel="noopener">El Nuevo Día</a></td></tr>
    <tr><td><b>21 ago.</b> Empresa departamental de aguas: menos caudal en ${mun("Fresno")}, ${mun("Cajamarca")} e ${mun("Ibagué")}. <a href="https://dontamalio.com/mitad-tolima-registra-disminucion-caudales-aumenta-alerta-posible-desabastecimiento/" target="_blank" rel="noopener">Don Tamalio</a></td></tr></table>
    <p class="hint">Falan, Honda y Anzoátegui no aparecen entre los primeros puestos: el desabastecimiento de un acueducto también depende de su bocatoma, sus tanques y su red, factores que estos datos no incluyen.</p>`; }

// ---------- detalle de un municipio ----------
function ciclo(m){   // lluvia de cada mes: normal, promedio de los El Niño pasados y el año en curso
  const a0 = (E.anio(ULT.lluvia) - E.INI) * 12, I = E.meses("todo"), nin = Array.from({length:12}, (_, k) => E.prom(I.filter(i => i % 12 === k).map(i => m.v[i]))), hoy = Array.from({length:12}, (_, k) => m.v[a0 + k] ?? null), W = 396, H = 150, mx = Math.max(...m.clim, ...nin, ...hoy.filter(E.num)) * 1.08, y = v => 122 - v / mx * 112, w = (W - 34) / 12, X = k => 32 + k * w;
  const pas = mx > 400 ? 200 : mx > 200 ? 100 : 50, lin = (s, c) => { const p = s.map((v, k) => v == null ? null : `${(X(k) + w / 2).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean); return `<path d="M${p.join("L")}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>` + s.map((v, k) => v == null ? "" : `<circle cx="${(X(k) + w / 2).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3.4" fill="${c}" stroke="#fff" stroke-width="1.4"/>`).join(""); };
  let gr = ""; for (let v = 0; v < mx; v += pas) gr += `<path d="M30,${y(v)}H${W}" stroke="#e3e7ec"/><text x="26" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const an = E.anio(ULT.lluvia);
  return `<svg class="gr" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lluvia de cada mes en ${esc(m.n)}: normal, con El Niño y ${an}">${gr}${m.clim.map((v, k) => `<g class="c"><title>${MESL[k]}: normal ${nf(v)} mm; con El Niño ${nf(nin[k])} mm; ${an}: ${nf(hoy[k])} mm</title><rect class="h" x="${X(k)}" y="4" width="${w}" height="118" fill="transparent"/><path d="M${X(k) + 3},122V${y(v) + 4}q0,-4 4,-4h${w - 14}q4,0 4,4V122Z" fill="#cfd5dd"/><text x="${X(k) + w / 2}" y="138" text-anchor="middle">${MES[k]}</text></g>`).join("")}<g pointer-events="none">${lin(nin, "#c2410c")}${lin(hoy, "#1f5fbf")}</g></svg>
    <div class="ley"><span><i class="q" style="background:#cfd5dd"></i>Normal 1991-2020 (mm)</span><span><i style="background:#c2410c"></i>Promedio con El Niño</span><span><i style="background:#1f5fbf"></i>${an}</span></div>`; }
function detalle(){
  const D = $("#det"); D.hidden = !sel; if (!sel) return; const m = M[sel], r = delPuesto(sel), e = m.efe.todo, x = E.evento(m, ACTL), mx = m.agro.eva[0]?.[2] || 1, U = ung?.mun[sel] || [], inc = U.filter(u => ung.tipos[u[1]] === "Incendio forestal").length, seq = U.filter(u => /^Sequía/.test(ung.tipos[u[1]])).length;
  const peor = Object.entries(EPT).filter(([k]) => k !== "todo").map(([k, n]) => [n, m.efe[k].lluvia]).sort((a, b) => a[1] - b[1])[0];
  D.innerHTML = `<div class="cab"><h2>${esc(sel)}</h2><button type="button" class="btn" data-ver="x">Cerrar</button></div>
    <p>Puesto <b>${r.i} de 47</b> en vulnerabilidad (${nf(r.p)} puntos): ${Object.entries(r.k).map(([k, v]) => `${{seca:"se seca", verano:"época seca", agro:"campo"}[k]} ${nf(v)}`).join(", ")}.${CORT.includes(sel) ? " Está en la lista de 29 municipios priorizados por Cortolima." : ""}</p>
    <h3>Con El Niño, en promedio</h3>
    <div class="met"><div><b>${sg(e.lluvia)} %</b>lluvia; lo más seco es de ${peor[0].toLowerCase()} (${sg(peor[1])} %)</div><div><b>${nf(e.seco)} %</b>de los meses en sequía; sin El Niño, ${nf(e.secoNo)} %</div><div><b>${sg(e.tx, 1)} °C</b>temperatura máxima</div>
      <div><b>${sg(e.hs, 1)} %</b>humedad del suelo</div><div><b>${e.ndvi == null ? "—" : sg(e.ndvi, 1) + " %"}</b>${e.ndvi == null ? "NDVI: sin dato por nubes" : "NDVI (desde 2014)"}</div><div><b>${nf(m.clim.reduce((a, b) => a + b, 0))} mm</b>lluvia normal de un año</div>${TC ? `<div><b>${sg(e.def, 1)} mm</b>déficit hídrico, cada mes</div>` : ""}</div>
    <h3>En ${FN}, desde ${mesL(ACTL.i)}</h3>
    <div class="met"><div><b>${sg(x.lluvia)} %</b>lluvia</div><div><b>${sg(m.spi[3][ULT.lluvia], 1)}</b>SPI-3 en ${mesC(ULT.lluvia)}</div><div><b>${sg(x.hs)} %</b>humedad del suelo</div><div><b>${sg(x.t, 1)} °C</b>temperatura media</div><div><b>${m.x.ndvi[ULT.ndvi] == null ? "—" : sg(m.x.ndvi[ULT.ndvi]) + " %"}</b>NDVI en ${mesC(ULT.ndvi)}${E.verdes.includes(sel) ? "" : ": sin dato por nubes"}</div></div>${par ? `<p class="hint">Preliminar, ${parT}: ${parD(sel)}.</p>` : ""}
    <h3>Lluvia de cada mes (mm)</h3>${ciclo(m)}
    ${aguaDe(sel)}
    <h3>Campo</h3><p>${nf(m.ha)} ha sembradas y ${nf(m.res)} reses en ${nf(m.km2)} km².</p>
    ${CULT(m).map(c => `<div class="bar"><span>${esc(c[0])}</span><span>${nf(c[2])} ha</span><span class="tr"><i style="width:${100 * c[2] / mx}%"></i></span></div>`).join("")}
    ${ung ? `<h3>Emergencias reportadas a la UNGRD, ${ung.desde.slice(0, 4)} a ${ung.hasta.slice(0, 4)}</h3><p>${nf(inc)} por incendio forestal y ${nf(seq)} por sequía o desabastecimiento de agua.</p>` : ""}
    <h3>Cada El Niño en ${esc(sel)}</h3>${tablaEv(m)}`; }
function elegir(q, quieto){ sel = q === sel ? null : q; panel(); pintarMapa(); barra(); if (sel) { const s = $("#side"); if (quieto) ; else if (movil()) $("#det").scrollIntoView({behavior:CALMA ? "auto" : "smooth"}); else s.scrollTo({top:0, behavior:CALMA ? "auto" : "smooth"}); }
  if (!SOLO) history.replaceState(null, "", sel ? "?m=" + encodeURIComponent(sel) : location.pathname); }
function panel(){ detalle(); intro(); rank(); agua(); deficit(); ahora(); eventos(); agro(); reportes(); }
function csv(){
  const H = ["Puesto", "Municipio", "Puntaje", "Grado de sequía con El Niño (0-100)", "Época seca (0-100)", "Campo (0-100)", "Lluvia con El Niño (%)", "Meses en sequía con El Niño (%)", "Meses en sequía sin El Niño (%)", "Humedad del suelo con El Niño (%)", "Temperatura máxima con El Niño (°C)", "NDVI con El Niño (%)", "Déficit hídrico con El Niño (mm más al mes)", `Lluvia desde ${mesC(ACTL.i)} (%)`, `Humedad del suelo desde ${mesC(ACTL.i)} (%)`, `Temperatura media desde ${mesC(ACTL.i)} (°C)`, `SPI-3 ${mesC(ULT.lluvia)}`, "Lluvia normal del año (mm)", "Lluvia normal jun-ago (mm)", "Área (km²)", "Sembrado (ha)", "Bovinos y búfalos", "Priorizado por Cortolima 2026", "Área evaluada en la ERA, fases I y II (%)", "Del área evaluada, en riesgo alto o muy alto de desabastecimiento, año medio (%)", "Año seco (%)", "Con uso del agua alto a crítico, año seco (%)"];
  const d = (v, k = 1) => v == null ? "" : v.toFixed(k).replace(".", ","), F = R.map(r => { const m = M[r.n], e = m.efe.todo; return [r.i, r.n, d(r.p), d(r.k.seca), d(r.k.verano), d(r.k.agro), d(e.lluvia), d(e.seco), d(e.secoNo), d(e.hs), d(e.tx, 2), d(e.ndvi), d(e.def), ...(x => [d(x.lluvia), d(x.hs), d(x.t, 2)])(E.evento(m, ACTL)), d(m.spi[3][ULT.lluvia], 2), d(m.clim.reduce((a, b) => a + b, 0), 0), d(m.clim[5] + m.clim[6] + m.clim[7], 0), d(m.km2, 0), d(m.ha, 0), m.res ?? "", CORT.includes(r.n) ? "Sí" : "No", ...(W ? (w => [d(w.ev, 0), d(w.ivh[0], 0), d(w.ivh[1], 0), d(w.iua[1], 0)])(W.municipio(r.n)) : ["", "", "", ""])]; });
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + [H, ...F].map(f => f.join(";")).join("\r\n")], {type:"text/csv"})); a.download = "el-nino-tolima-municipios.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
$("#side").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.mun) { if (d.mun !== sel) elegir(d.mun); } else if (d.t) { parar(); ira(+d.t); if (movil()) $(".mapcol").scrollIntoView({behavior:"smooth"}); } else if (d.ord) { ordA = d.ord; ahora(); }
  else if (d.ver === "r") { todosR = !todosR; rank(); } else if (d.ver === "a") { todosA = !todosA; ahora(); } else if (d.ver === "w") { todosW = !todosW; agua(); } else if (d.ver === "mw") { parar(); vista = "agua"; todo(); if (movil()) $(".mapcol").scrollIntoView({behavior:CALMA ? "auto" : "smooth"}); } else if (d.ver === "d") { todosD = !todosD; deficit(); } else if (d.ver === "md") { parar(); vista = "efecto"; vari = "def"; epoca = "todo"; todo(); if (movil()) $(".mapcol").scrollIntoView({behavior:CALMA ? "auto" : "smooth"}); } else if (d.ver === "csv") csv(); else if (d.ver === "x") elegir(sel); });
$("#side").addEventListener("change", e => { const k = e.target.dataset.c; if (!k) return; const s = Object.keys(E.CRIT).filter(c => c === k ? e.target.checked : activos.includes(c)); if (!s.length) { e.target.checked = true; return; } activos = s; R = E.puestos(activos); explica(); rank(); agua(); detalle(); pintarMapa(); $(`[data-c="${k}"]`).focus(); });
$("#fte").innerHTML = `<summary>Cómo se calcula, fuentes y límites</summary><ul>
  <li><b>El Niño</b>: índice ONI de NOAA, con su regla: 0,5 °C o más durante al menos cinco trimestres móviles seguidos. El evento en curso no entra en los promedios.</li>
  <li><b>Lluvia</b>: CHIRPS v3.0 (Universidad de California, Santa Bárbara), satélite y estaciones, 5,5 km, cada mes desde 1981. El 24 de diciembre de 2026 reemplazó aquí a la versión 2.0, que dejará de producirse: la 3.0 usa muchas más estaciones y corrige la lluvia que el pluviómetro no capta por efecto del viento, así que da valores más altos (en el Tolima, 6 % más en un año normal). Lo normal es el promedio de 1991 a 2020. En la única estación del IDEAM que se pudo comparar en 2026 (Nataima, Espinal), de abril a noviembre cayeron 705 mm; CHIRPS da 723 y lo normal son unos 1.100. Las dos muestran la sequía, pero los valores mensuales pueden diferir considerablemente: en octubre la estación midió 76 mm y CHIRPS da 182; en noviembre, 192 (con el 87 % de los datos) y 117.${par ? ` Lo preliminar de diciembre es todavía de la versión 2.0, comparado con lo normal de esa versión. Usa menos estaciones: entre enero de 2024 y noviembre de 2026 se apartó en promedio 22 puntos del dato final en cada municipio, así que no entra en el mapa ni en el SPI. ${esc(par.fuente)}.` : ""}</li>
  <li><b>SPI</b> (Índice Estandarizado de Precipitación): qué tan inusual es la lluvia acumulada de 1, 3, 6 o 12 meses para esa época, frente a 1991-2020. El de 3 meses de septiembre, por ejemplo, compara la lluvia de julio a septiembre. −1 o menos es sequía moderada; −2 o menos, extrema. Un «mes en sequía» es uno con SPI-3 de −1 o menos.</li>
  <li><b>Humedad del suelo y temperatura media</b>: FLDAS (NASA y FEWS NET), un modelo de 11 km que se alimenta con la lluvia de CHIRPS (versión 2.0) y el clima de MERRA-2, cada mes desde 1982. Se lee de la <a href="https://data.chc.ucsb.edu/products/FEWSNET_NASA/GLOBAL/version1/" target="_blank" rel="noopener">copia abierta</a> de la Universidad de California, Santa Bárbara. La humedad es la del primer metro de suelo. Su temperatura de junio a septiembre de 2026 sale más alta que la de 2023, igual que en las estaciones del IDEAM. No son medidas en el terreno, y en municipios de montaña promedian zonas altas y bajas. En el Tolima su humedad del suelo refleja la sequía por falta de lluvia (SPI-3) mejor que la de ERA5-Land, que se usaba aquí hasta el 24 de diciembre de 2026: correlación de 0,86 contra 0,61. La NASA anunció que esta versión deja de producirse el 1 de enero de 2027; después será necesario usar la que la reemplace.</li>
  <li><b>Temperatura máxima</b>: ERA5-Land (ECMWF, Copernicus), un modelo con observaciones, de 9 km. Se usa para el promedio de los eventos anteriores de El Niño y el puntaje. En 2026 calculó una lluvia casi normal, no reflejó la sequía y da temperaturas más bajas que las medidas por el IDEAM: en las estaciones del IDEAM, de junio a septiembre de 2026 las temperaturas fueron más altas que en 2023, y este modelo indica lo contrario. Por eso, para el evento actual se muestra la temperatura media de FLDAS.</li>
  <li><b>NDVI</b> (Índice de Vegetación de Diferencia Normalizada): verdor de la vegetación, NOAA VIIRS, 5,5 km, desde 2014, el valor más alto de cada mes en días sin nube. Solo se muestra en los ${E.verdes.length} municipios donde el satélite ve el suelo 4,5 días o más al mes; en la montaña las nubes afectan el dato. Por eso <b>no entra en el puntaje</b>. El NDVI del Tolima es el promedio de esos municipios.</li>
  ${TC ? `<li><b>Déficit hídrico</b>: <a href="https://www.climatologylab.org/terraclimate.html" target="_blank" rel="noopener">TerraClimate</a> 1.1 (Universidad de California en Merced; Abatzoglou y otros, 2018, licencia CC BY 4.0), celdas de 4 km, cada mes desde 1950; aquí se usa desde ${E.INI}. Se publica más o menos una vez al año. Es la diferencia entre lo que evaporaría un pasto con agua suficiente y lo que realmente pudo evaporar. Sus cambios de mes a mes vienen de ERA5, por lo que se verificó: en 10 estaciones del IDEAM, su lluvia sigue a la medida peor que CHIRPS (correlación mediana de 0,37 contra 0,72). Al repetir el cálculo con la lluvia de CHIRPS, el orden de los municipios con El Niño queda casi igual (correlación de 0,90) y el total de cada año se parece (0,77 en el Tolima), pero un mes o un evento aislado puede ser impreciso: en el de 2019 a 2020 da mucho más déficit que CHIRPS. Por eso se muestra el promedio de todos y no entra en el puntaje.</li>` : ""}
  <li><b>Efecto de El Niño</b>: promedio de los meses con El Niño. A la temperatura, al suelo, al déficit y al NDVI se les quita antes la tendencia de los años, para no confundir El Niño con el calentamiento de fondo.</li>
  <li><b>Puntaje</b>: promedio de los criterios marcados. Mide la exposición al clima seco y la importancia del sector agropecuario. No incluye acueductos, distritos de riego, pobreza ni capacidad de respuesta, que también hacen vulnerable a un municipio.</li>
  ${W ? `<li><b>Agua</b>: Evaluación Regional del Agua (ERA) de Cortolima, <a href="https://cortolima.gov.co/images/ERA/PRODUCTO-19-INFORME-FINAL2-2.pdf" target="_blank" rel="noopener">fase I, de 2022</a> (cuencas del norte y del Coello) y <a href="https://cortolima.gov.co/images/ERA/Informe_final_ERA_F2_v2.pdf" target="_blank" rel="noopener">fase II, de 2023</a> (sur). ${W.D.u.length} cuencas, con los límites de 2022 que publica Cortolima en su servidor de mapas. Las categorías son las de Cortolima; aquí solo se suma qué parte de cada municipio cae en cada una. El agua disponible se calculó con datos de 1990 a 2021. «Año medio» es el promedio de esos años; «año seco», el de 2015 a 2016, el evento de El Niño más fuerte de sus registros. El uso agrícola es de 2021 en la fase I y de 2022 en la II. El IVH es ${W.QUE.ivh}. El uso (IUA) es ${W.QUE.iua}, después de dejar el caudal que necesita el río. La regulación (IRH) es ${W.QUE.irh}. Un municipio puede tomar su agua de una cuenca lejana, por lo que estos datos no indican el estado de su acueducto.</li>` : ""}
  <li><b>Agricultura</b>: ${esc(E.A.fuentes.eva)}; ${esc(E.A.fuentes.bov)}.</li>
  <li><b>Todas las cifras son el promedio de todo el municipio</b>: dentro de uno grande, como Chaparral, Rioblanco o Ibagué, una vereda puede estar muy distinta.</li>
  <li>Datos hasta: lluvia ${mesC(ULT.lluvia)}, ONI ${mesC(ULT.oni)}, temperatura y suelo ${mesC(ULT.hs)}, ${TC ? `déficit hídrico ${mesC(ULT.def)}, ` : ""}NDVI ${mesC(ULT.ndvi)}. Se actualizan cada mes.</li></ul>`;

const QS = new URLSearchParams(location.search), SOLO = QS.has("solo"), q0 = QS.get("m"); if (E.nombres.includes(q0)) sel = q0;
// lo que se está viendo viaja en el enlace de «Compartir» (mapas/el-nino/); un valor que no existe se ignora
{ const p = k => QS.get(k), i = p("mes")?.match(/^(\d{4})-(\d\d)$/), n = i ? (+i[1] - E.INI) * 12 + +i[2] - 1 : -1;
  if (["rank", "efecto", "mes"].includes(p("vista")) || (p("vista") === "agua" && W)) vista = p("vista"); if (Object.hasOwn(V, p("dato") || "")) vari = p("dato"); if (Object.hasOwn(EPT, p("epoca") || "")) epoca = p("epoca"); if ([1, 3, 6, 12].includes(+p("spi"))) spiK = +p("spi");
  if (W && Object.hasOwn(W.VAR, p("era") || "")) agv = p("era"); if (p("seco") === "0") seco = 0; if (n >= 0 && n < E.n) t = n; }
document.documentElement.classList.toggle("solo", SOLO);
function compartir(){
  const d = $("#comp"), url = d.querySelector("input[type=text]"), mismo = d.querySelector("[type=checkbox]"), T = "El Niño en el Tolima, municipio por municipio";
  const arma = () => { const u = new URL("mapas/el-nino/", location.href); u.search = u.hash = ""; const s = (k, v) => u.searchParams.set(k, v);
    if (mismo.checked) { if (sel) s("m", sel); if (vista !== "rank") s("vista", vista); if (vista === "agua") { s("era", agv); s("seco", seco); } else if (vista !== "rank") s("dato", vari); if (vista === "efecto") s("epoca", epoca); if (vista === "mes") { s("mes", `${E.anio(t)}-${String(t % 12 + 1).padStart(2, "0")}`); if (vari === "spi") s("spi", spiK); } }
    url.value = u.href; d.querySelector("a").href = u.href; };
  mismo.onchange = arma; d.querySelector("[data-a=enviar]").hidden = !navigator.share;
  d.onclick = async e => { const b = e.target.closest("[data-a]"), a = b?.dataset.a; if (e.target === d || a === "cerrar") d.close(); else if (a === "enviar") navigator.share({title:T, url:url.value}).catch(() => {});
    else if (a === "copiar") { try { await navigator.clipboard.writeText(url.value); } catch { url.select(); document.execCommand("copy"); } b.textContent = "Copiado"; setTimeout(() => { b.textContent = "Copiar enlace"; }, 1500); } };
  $("#bcomp").onclick = () => { parar(); arma(); d.showModal(); }; }
if (!SOLO) compartir();
if (movil()) $(".mapwrap").after($("#leyc"));   // en el celular la leyenda va debajo del mapa para no taparlo
panel(); iniciarMapa(); todo();
})();
