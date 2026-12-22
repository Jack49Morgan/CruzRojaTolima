/* 🏔️ Mapa de Amenaza Volcán Machín en 3D (mapa-machin.html, botón «Ver en 3D»): las mismas capas del mapa 2D sobre el relieve.
   MapLibre (vendor, se carga al abrir) + relieve.js, siempre a altura real, 1× (regla de Jack del 2026-12-20).
   Las zonas del SGC van pegadas al terreno, nunca levantadas ni animadas: el SGC publica áreas, no espesores ni recorridos en el tiempo.
   Uso: Machin3D.abrir(ctx) → Promise de {pintar(on), base(k), ir(v, anim), vista(), cerrar()}. ctx viene de mapa-machin.js. */
"use strict";
const Machin3D = (() => {
const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl", ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const LIGERO = navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches;   // celulares y tabletas: relieve menos fino
const BASES = {
  osm:["https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, '© colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'],
  topo:[ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", 18, "Mapa © Esri y colaboradores"],
  sat:[ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", 18, "Imágenes © Esri, Vantor, Earthstar Geographics"]};
let mlP = null;
const cargar = () => mlP ||= new Promise((ok, ko) => {
  if (window.maplibregl) return ok();
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
  const s = document.createElement("script"); s.src = ML + ".js"; s.onload = ok; s.onerror = () => { mlP = null; s.remove(); ko(new Error("No se pudo cargar MapLibre")); }; document.head.appendChild(s); });

// la trama del SGC como imagen que se repite: rayas a 45° o puntos
function trama(s){
  const n = 32, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d", {willReadFrequently:true});
  g.globalAlpha = .5; g.fillStyle = s.col; g.fillRect(0, 0, n, n); g.globalAlpha = 1;
  if (s.raya) { g.strokeStyle = s.raya; g.lineWidth = 5; g.beginPath(); for (let i = -n; i <= 2 * n; i += n) { g.moveTo(i - 8, -8); g.lineTo(i + n + 8, n + 8); } g.stroke(); }
  else { g.fillStyle = s.punto; for (const [x, y] of [[8, 8], [24, 24]]) { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); } }
  return g.getImageData(0, 0, n, n); }
const fc = fs => ({type:"FeatureCollection", features:fs});
const ft = (geometry, properties = {}) => ({type:"Feature", properties, geometry});

async function abrir({el, on, base, Z, RIOS, LIM, MUN, VER, POB, SIM, COLOR_AME, ghsl, letreros, popup, inicio}){
  await cargar();
  const poli = ps => ({type:"MultiPolygon", coordinates:ps.map(p => p.map(r => r.map(([y, x]) => [x, y])))});   // de [lat, lon] a [lon, lat]
  const fuenteBase = k => ({type:"raster", tiles:[BASES[k][0]], tileSize:256, maxzoom:BASES[k][1], attribution:BASES[k][2]});
  const m = new maplibregl.Map({container:el, center:[Z.centro[1], Z.centro[0]], zoom:9, ...inicio, minZoom:5, maxZoom:16, maxPitch:75, attributionControl:false,
    locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Arrastre para girar; toque para ver el norte arriba", "Popup.Close":"Cerrar"},
    style:{version:8, sources:{base:fuenteBase(base), dem:Relieve.fuente(LIGERO ? 12 : 13), hs:Relieve.fuente(LIGERO ? 12 : 13)},
      layers:[{id:"fondo", type:"background", paint:{"background-color":"#cfd6d2"}}, {id:"base", type:"raster", source:"base"},
        {id:"sombra", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.4, "hillshade-shadow-color":"#1d2430"}}],
      terrain:{source:"dem", exaggeration:1},
      sky:{"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.6}}});
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-left"); m.addControl(new maplibregl.AttributionControl({compact:true, customAttribution:"Amenaza: SGC 2026"}), "bottom-right"); m.addControl(new maplibregl.ScaleControl(), "bottom-right");
  // "style.load" y no "load": no hay que esperar a que bajen todas las imágenes
  await new Promise(ok => m.once("style.load", ok));

  // los créditos empiezan recogidos en la ⓘ, para que no tapen los botones
  const cred = el.querySelector(".maplibregl-ctrl-attrib"); cred.classList.remove("maplibregl-compact-show"); cred.removeAttribute("open");

  const IDS = {}, capa = (k, l) => { m.addLayer(l); (IDS[k] ||= []).push(l.id); };
  // ---------- zonas del SGC, en el mismo orden del mapa 2D ----------
  for (const i of [1, 2, 3, 5, 6, 4]) { const z = Z.zonas.find(z => z.id === i), s = SIM[i], id = "z" + i; m.addSource(id, {type:"geojson", data:ft(z.g)});
    if (s.raya || s.punto) m.addImage("t" + i, trama(s), {pixelRatio:2});
    capa(id, {id, type:"fill", source:id, paint:s.raya || s.punto ? {"fill-pattern":"t" + i, "fill-opacity":.8} : {"fill-color":s.col, "fill-opacity":s.op}});
    capa(id, {id:id + "b", type:"line", source:id, paint:{"line-color":s.borde, "line-width":1.6, "line-dasharray":[4, 2.6]}}); }
  const b = POB.bounds; m.addSource("pob", {type:"image", url:ghsl, coordinates:[[b[0][1], b[1][0]], [b[1][1], b[1][0]], [b[1][1], b[0][0]], [b[0][1], b[0][0]]]});
  capa("pob", {id:"pob", type:"raster", source:"pob", paint:{"raster-opacity":.95, "raster-resampling":"nearest", "raster-fade-duration":0}});
  // ---------- ríos y límites (los zooms de MapLibre son uno menos que los de Leaflet) ----------
  const nombrado = n => /^r[ií]o /i.test(n), red = {"line-cap":"round", "line-join":"round"};
  m.addSource("cuenca", {type:"geojson", data:ft(RIOS.cuenca)}); m.addSource("doble", {type:"geojson", data:fc(RIOS.doble.map(x => ft(x.g)))});
  m.addSource("rios", {type:"geojson", data:fc(RIOS.rios.map(x => ft(x.g, {r:nombrado(x.n)})))});
  capa("rios", {id:"cuenca", type:"line", source:"cuenca", paint:{"line-color":"#0b4f8a", "line-width":1.8, "line-dasharray":[4, 3]}});
  capa("rios", {id:"peq", type:"line", source:"rios", minzoom:9, filter:["!", ["get", "r"]], layout:red, paint:{"line-color":"#2f86c8", "line-width":1.2, "line-opacity":.9}});
  capa("rios", {id:"doble", type:"fill", source:"doble", paint:{"fill-color":"#6db3e3", "fill-opacity":.9}});
  capa("rios", {id:"grandes", type:"line", source:"rios", filter:["get", "r"], layout:red, paint:{"line-color":"#0f64ad", "line-width":3}});
  m.addSource("ver", {type:"geojson", data:fc(VER.map(v => ft(poli(v.polis))))}); m.addSource("mun", {type:"geojson", data:fc(MUN.map(v => ft(poli(v.polis))))}); m.addSource("dep", {type:"geojson", data:ft(LIM.dep)});
  capa("ver", {id:"ver", type:"line", source:"ver", minzoom:9.7, paint:{"line-color":"#5b3f8c", "line-width":1, "line-opacity":.85}});
  capa("mun", {id:"mun", type:"line", source:"mun", paint:{"line-color":"#0b2a5b", "line-width":1.5, "line-opacity":.9}});
  capa("mun", {id:"dep", type:"line", source:"dep", paint:{"line-color":"#0b2a5b", "line-width":3.2}});
  m.addSource("circ", {type:"geojson", data:fc(Z.circulos.map(c => ft(c.g, {c:COLOR_AME[c.ame]})))});
  capa("circ", {id:"circ", type:"line", source:"circ", paint:{"line-color":["get", "c"], "line-width":3, "line-dasharray":[3.4, 2.2]}});
  // sobre la foto satelital los límites y los ríos oscuros no se ven: ahí van claros
  const tono = k => { const s = k === "sat"; el.classList.toggle("foto", s); m.setPaintProperty("mun", "line-color", s ? "#fff" : "#0b2a5b"); m.setPaintProperty("dep", "line-color", s ? "#fff" : "#0b2a5b");
    m.setPaintProperty("ver", "line-color", s ? "#e3d4ff" : "#5b3f8c"); m.setPaintProperty("grandes", "line-color", s ? "#39a7ff" : "#0f64ad"); m.setPaintProperty("cuenca", "line-color", s ? "#8fd0ff" : "#0b4f8a");
    m.setPaintProperty("peq", "line-color", s ? "#6cc0ff" : "#2f86c8"); };
  tono(base);

  // ---------- nombres ----------
  const letra = (cls, html, ll, o = {}) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; return new maplibregl.Marker({element:d, opacityWhenCovered:"0", ...o}).setLngLat([ll[1], ll[0]]); };
  const volcan = letra("volc", document.querySelector("#map .volc").innerHTML, Z.centro, {opacityWhenCovered:"1"}).addTo(m);
  const rot = letreros.map(x => ({k:"rios", w:7 * x.n.length, ll:x.ll, mk:letra("rio3", x.n.replace(/</g, "&lt;"), x.ll)}));
  const centro = ps => { const r = ps.map(p => p[0]).reduce((a, b) => b.length > a.length ? b : a), ys = r.map(p => p[0]), y = (Math.min(...ys) + Math.max(...ys)) / 2, xs = [];
    r.forEach(([y1, x1], i) => { const [y2, x2] = r[(i || r.length) - 1]; if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1)); }); xs.sort((a, b) => a - b);
    let k = 0; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > xs[k + 1] - xs[k]) k = i; return [y, (xs[k] + xs[k + 1]) / 2]; };
  const nomMun = MUN.map(x => { const ll = centro(x.polis); return {k:"mun", w:8 * x.n.length, ll, mk:letra("mun3", x.n.replace(/</g, "&lt;"), ll)}; });
  let ver = {...on};
  // si dos nombres se montan queda el primero: volcán, municipios, ríos del más largo al más corto
  function nombres(){ const z = m.getZoom(), v = m.project([Z.centro[1], Z.centro[0]]), ya = [{x:v.x + 65, y:v.y, w:165}], {clientWidth:W, clientHeight:H} = el;
    for (const x of [...nomMun, ...rot]) { const p = m.project([x.ll[1], x.ll[0]]), q = ver[x.k] && z >= (x.k === "mun" ? 8.3 : 9) && p.x > -40 && p.y > 0 && p.x < W + 40 && p.y < H && !ya.some(a => Math.abs(a.x - p.x) < (a.w + x.w) / 2 + 8 && Math.abs(a.y - p.y) < 19);
      if (q) ya.push({x:p.x, y:p.y, w:x.w}); if (q !== !!x.on) { x.on = q; q ? x.mk.addTo(m) : x.mk.remove(); } } }
  m.on("moveend", nombres);
  // MapLibre no vuelve a poner los letreros en su altura cuando llega un relieve más fino con el mapa quieto
  let rep = 0; const reponer = () => { rep = 0; for (const k of [volcan, ...[...nomMun, ...rot].filter(x => x.on).map(x => x.mk)]) k.setLngLat(k.getLngLat()); };
  m.on("sourcedata", e => { if (e.sourceId === "dem") rep ||= setTimeout(reponer, 250); }); m.on("idle", reponer);

  let pop = null; m.on("click", e => { pop?.remove(); pop = new maplibregl.Popup({maxWidth:"300px", focusAfterOpen:false}).setLngLat(e.lngLat).setHTML(popup(e.lngLat.lat, e.lngLat.lng)).addTo(m); });
  const tam = new ResizeObserver(() => m.resize()); tam.observe(el);
  function pintar(q){ ver = {...q}; for (const k in IDS) for (const id of IDS[k]) m.setLayoutProperty(id, "visibility", q[k] ? "visible" : "none");
    for (let i = 1; i <= 6; i++) m.setPaintProperty("z" + i, "fill-opacity", (SIM[i].op || .8) * (q.pob ? .6 : 1)); nombres(); }
  pintar(on);
  return {map:m, pintar,
    base(k){ m.removeLayer("base"); m.removeSource("base"); m.addSource("base", fuenteBase(k)); m.addLayer({id:"base", type:"raster", source:"base"}, "sombra"); tono(k); },
    // v: {caja:[[O, S], [E, N]]} o {c:[lat, lon], zoom3}, con giro e inclinación
    ir(v, anim, der){ pop?.remove(); const giro = {bearing:v.giro ?? -20, pitch:v.incl ?? 52};
      const c = m.cameraForBounds(v.caja || [[v.c[1] - .001, v.c[0] - .001], [v.c[1] + .001, v.c[0] + .001]], {maxZoom:v.c ? v.zoom3 : 16, bearing:giro.bearing, padding:{top:20, left:20, bottom:30, right:20 + der}}); if (!c) return;
      const f = {center:c.center, zoom:c.zoom - (v.c ? 0 : .2), ...giro}; anim ? m.flyTo({...f, duration:1800, essential:true}) : m.jumpTo(f); },
    vista:() => { const c = m.getCenter(); return {c:[c.lat, c.lng], zoom:m.getZoom() + 1}; },
    cerrar(){ clearTimeout(rep); tam.disconnect(); m.remove(); el.innerHTML = ""; }};
}
return {abrir};
})();
