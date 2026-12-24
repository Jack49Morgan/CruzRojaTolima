/* 🧊 Lluvia en 3D (tablero, index.html): every rain layer of the tablero over the 3D relief, with the cuencas (Jack 2026-12-20).
   A MapLibre view (vendor, loaded on first use, same build as edif3d.js) opens over the page on the area the 2D map shows.
   Layers come from the tablero itself, so the 3D view always shows what the 2D map has computed:
     · est   rain per IDEAM/Davis station in the tablero's window → glass rain gauges (pluviometro3d.js; water height and
             colour by mm), or plain columns (columnas) if they cannot be drawn
     · img   a picture the tablero paints (lluvia acumulada IMERG, pronóstico IDEAM 24 h) → draped image
     · tiles a tile layer (GOES infrarrojo, GeoColor, IMERG 30 min) → draped raster
     · glm   GOES GLM lightning markers → yellow points
     · nube  top of the clouds as a 3D surface (nubes3d.js), NOAA height; only exists here, so its on/off is kept here (nubeOn)
             with it, the rain falling under the clouds (gotas3d.js, lluOn): NOAA's rain rate, drawn as drops
     · cuencas  Cuencas.ml (cuencas.js): POMCA outlines, microcuencas and streams, each POMCA on/off
   GOES layers (capas with goes:true) follow one time bar over the last 3 to 24 h: it drives the tablero's GOES controller
   (goes-productos.js GoesProd.grupo, passed as opts.goes), so 2D and 3D show the same GOES time; NASA GIBS tiles (GeoColor,
   infrared) use c.urlAt(ms) for that time.
   Ticking a layer here switches the same layer on in the tablero (which loads its data); the view checks every 1.5 s for new
   pictures or readings. Usage: Lluvia3D.open({map, capas:[{k, n, tipo, layer, ley?, goes?, urlAt?}], goes, estaciones:() => [...], colorMm, mun}) */
(() => {
"use strict";
const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const OSM_A = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores de OpenStreetMap</a>';
const BASES = [
  {id:"sat", n:"Satélite", t:ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", a:"Imagen: Esri, Maxar", z:19, f:"#4b5442"},
  {id:"osc", n:"Oscuro", t:ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:16, f:"#2b2e33"},
  {id:"topo", n:"Topográfico", t:ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:19, f:"#e9e7dc"},
  {id:"osm", n:"Calles", t:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", a:OSM_A, z:19, f:"#eae6dd"}];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const fmt = (n, d = 1) => Number(n).toLocaleString("es-CO", {maximumFractionDigits:d});
const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

let mlP = null, m = null, el = null, O = null, cuen = null, timer = 0, sigs = {}, base = LS("satTolima.lluvia3d.base") || "sat", pop = null, mks = [], pluv = null;
// tablets and phones (touch, no mouse) have far less memory: smaller pictures and fewer kept (Jack 2026-12-22: the iPad page restarted)
const LIGERO = navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches;
const DEM_Z = 11;   // relief detail up to zoom 11 (~75 m): enough for this view, and the terrain stops reshaping once loaded
const EXAG = 1;   // relief always at true height (Jack 2026-12-20: no exaggeration slider)
const loadML = () => mlP ||= new Promise((ok, ko) => {
  if (window.maplibregl) return ok();
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
  const s = document.createElement("script"); s.src = ML + ".js"; s.onload = ok; s.onerror = () => { mlP = null; ko(new Error("No se pudo cargar MapLibre")); }; document.head.appendChild(s); });

function estilo(){
  const b = BASES.find(x => x.id === base) || BASES[0];
  return {version:8, sources:{
      base:{type:"raster", tiles:[b.t], tileSize:256, maxzoom:b.z, attribution:b.a},
      dem:Relieve.fuente(DEM_Z), hs:Relieve.fuente(DEM_Z)},
    layers:[{id:"fondo", type:"background", paint:{"background-color":b.f}},
      {id:"base", type:"raster", source:"base", paint:{"raster-fade-duration":250, ...(b.id === "sat" ? {"raster-saturation":-.2} : {})}},
      {id:"hs", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.35, "hillshade-shadow-color":"#1d2430"}},
      {id:"marca", type:"background", layout:{visibility:"none"}, paint:{"background-opacity":0}}],   // insertion point: draped rain goes below it
    terrain:{source:"dem", exaggeration:EXAG},
    sky:{"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.25}};
}

// ---------- reading the tablero's Leaflet layers ----------
const hojas = (l, out = []) => { if (!l) return out; if (l.eachLayer && !(l instanceof L.TileLayer) && !(l instanceof L.ImageOverlay)) l.eachLayer(x => hojas(x, out)); else out.push(l); return out; };
let nube = null, nubeOn = false, nubeTxt = "", gota = null, lluOn = true, gotaTxt = "", gotaMal = false;
const encendida = c => c.tipo === "nube" ? nubeOn : !!c.layer && O.map.hasLayer(c.layer);
const SAT_OP = {};   // tile opacity before the tablero's own loop (opacity 0 while it plays) took over
function contenido(c){
  if (c.tipo === "tiles") { const t = c.layer instanceof L.TileLayer ? c.layer : hojas(c.layer).find(x => x instanceof L.TileLayer);
    if (!t || !t._url || /\{s\}/.test(t._url)) return null;
    const g = c.urlAt && O.goes && !O.goes.live() && (!c.incl || c.incl()) && O.goes.cur(), url = g ? c.urlAt(g.ms) : t._url;   // GOES time bar
    return {sig:url, url, max:t.options.maxNativeZoom || 8, op:SAT_OP[c.k] ?? t.options.opacity ?? .7}; }
  if (c.tipo === "img") { const i = hojas(c.layer).find(x => x instanceof L.ImageOverlay); if (!i) return null;
    const b = i.getBounds(); return {sig:i._url.length + ":" + i._url.slice(-64), url:i._url, op:i.options.op3d ?? i.options.opacity ?? .8,
      coords:[[b.getWest(), b.getNorth()], [b.getEast(), b.getNorth()], [b.getEast(), b.getSouth()], [b.getWest(), b.getSouth()]]}; }
  if (c.tipo === "glm") { const pts = hojas(c.layer).filter(x => x.getLatLng).map(x => [x.getLatLng().lng, x.getLatLng().lat, x.options.opacity ?? 1]);
    return {sig:pts.length + ":" + (pts[0] || []).join(","), pts}; }
  if (c.tipo === "est") { const st = O.estaciones().filter(s => isFinite(s.lat) && isFinite(s.lon) && s.rain != null);
    return {sig:st.map(s => s.id + ":" + s.rain).join("|"), st}; }
  return null;
}
const propEst = s => ({n:s.name, mun:s.mun, v:s.ventana || "", mm:s.rain});
// the station under a point of the screen → its propEst
const estEn = pt => pluv ? pluv.toca(pt) : m.getLayer("c-est") ? m.queryRenderedFeatures(pt, {layers:["c-est"]})[0]?.properties : null;
// without WebGL 2, a station column: square of ~1 km, height 80 m per mm up to 150 mm (at least 150 m so dry stations still show as a stub)
function columnas(st){
  const h = 0.0045;
  return {type:"FeatureCollection", features:st.map(s => { const k = h / Math.cos(s.lat * Math.PI / 180);
    return {type:"Feature", properties:{...propEst(s), c:O.colorMm(s.rain), h:Math.max(150, Math.min(s.rain, 150) * 80)},
      geometry:{type:"Polygon", coordinates:[[[s.lon - k, s.lat - h], [s.lon + k, s.lat - h], [s.lon + k, s.lat + h], [s.lon - k, s.lat + h], [s.lon - k, s.lat - h]]]}}; })};
}
// tile layers (GeoColor, infrared, IMERG): one MapLibre layer per picture (GOES time), kept loaded and switched by opacity,
// so the replay never shows tiles reloading; the next pictures are loaded ahead
const TL = {};   // capa id -> Map(url -> layer id), oldest first
function quitarTiles(k){ for (const id of (TL[k] || new Map()).values()) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); } delete TL[k]; }
function tileCapa(id, url, max, op, bajo, show){
  const mp = TL[id] ||= new Map();
  if (!mp.has(url)) { const lid = id + "~" + (++tileCapa.n);
    m.addSource(lid, {type:"raster", tiles:[url], tileSize:256, maxzoom:max});
    m.addLayer({id:lid, type:"raster", source:lid, paint:{"raster-opacity":0, "raster-fade-duration":0}}, bajo); mp.set(url, lid);
    while (mp.size > (LIGERO ? 10 : 40)) { const [u0, l0] = mp.entries().next().value; if (u0 === show) break; m.removeLayer(l0); m.removeSource(l0); mp.delete(u0); } }
  if (show !== undefined) for (const [u, lid] of mp) m.setPaintProperty(lid, "raster-opacity", u === show ? op : 0);
}
tileCapa.n = 0;
function quitar(k){ quitarTiles(k); for (const id of [k, k + "-h", k + "-l", k + "-v"]) if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(k + "-v")) m.removeSource(k + "-v"); if (m.getSource(k)) m.removeSource(k);
  if (k === "c-est") { pluv?.quitar(); pluv = null; mks.forEach(x => x.remove()); mks = []; } }
function poner(c, x){
  const id = "c-" + c.k, bajo = m.getLayer("cu-dr2") ? "cu-dr2" : "marca";   // draped rain goes under the cuencas
  if (c.tipo === "tiles") { const op = Math.min(.85, x.op + .1);
    tileCapa(id, x.url, x.max, op, bajo, x.url);
    // load the next GOES pictures ahead (invisible) so the replay runs without gaps
    const G = O.goes, cur = G?.cur();
    if (c.urlAt && cur && !G.live()) { const fs = G.frames(), i = fs.findIndex(f => f.t === cur.t);
      for (const f of fs.slice(i + 1, i + 4)) tileCapa(id, c.urlAt(f.ms), x.max, op, bajo); } }
  // GOES pictures are swapped at once (already decoded, as in the Simulacro): two see-through pictures over each other pulse
  else if (c.tipo === "img") { if (m.getSource(id) && m.getSource(id).updateImage) m.getSource(id).updateImage({url:x.url, coordinates:x.coords});
    else { quitar(id); m.addSource(id, {type:"image", url:x.url, coordinates:x.coords}); m.addLayer({id, type:"raster", source:id, paint:{"raster-opacity":x.op, "raster-fade-duration":0, "raster-resampling":"nearest"}}, bajo); } }
  else if (c.tipo === "glm") { const fc = {type:"FeatureCollection", features:x.pts.map(([a, b, o]) => ({type:"Feature", properties:{o}, geometry:{type:"Point", coordinates:[a, b]}}))};
    if (m.getSource(id)) m.getSource(id).setData(fc); else { m.addSource(id, {type:"geojson", data:fc});
      m.addLayer({id:id + "-h", type:"circle", source:id, paint:{"circle-radius":11, "circle-color":"#ffd21f", "circle-opacity":["*", .25, ["get", "o"]], "circle-blur":.6}});
      m.addLayer({id, type:"circle", source:id, paint:{"circle-radius":4.5, "circle-color":"#ffd21f", "circle-opacity":["get", "o"], "circle-stroke-color":"#3a2a00", "circle-stroke-width":1}}); } }
  else if (c.tipo === "est") {
    if (!pluv && !m.getSource(id) && window.Pluvio3D) { try { pluv = Pluvio3D.crear(m, id); } catch (e) { console.warn("Pluviómetros 3D", e); if (m.getLayer(id)) m.removeLayer(id); } }
    const fc = pluv ? null : columnas(x.st);
    if (pluv) pluv.datos(x.st.map(s => ({id:s.id, lat:s.lat, lon:s.lon, mm:s.rain, c:O.colorMm(s.rain), p:propEst(s)})));
    else if (m.getSource(id)) m.getSource(id).setData(fc); else { m.addSource(id, {type:"geojson", data:fc});
      m.addLayer({id, type:"fill-extrusion", source:id, paint:{"fill-extrusion-color":["get", "c"], "fill-extrusion-height":["get", "h"], "fill-extrusion-base":0, "fill-extrusion-opacity":.92, "fill-extrusion-vertical-gradient":true}}); }
    // mm label at the foot of the gauges with rain; where they overlap, the one with more rain is on top
    mks.forEach(k => k.remove()); mks = [];
    for (const s of [...x.st].sort((a, b) => a.rain - b.rain)) if (s.rain >= 1) { const d = document.createElement("div"); d.className = "l3-mm"; d.style.setProperty("--c", O.colorMm(s.rain)); d.textContent = fmt(s.rain, s.rain < 10 ? 1 : 0);
      mks.push(new maplibregl.Marker({element:d, anchor:"top", opacityWhenCovered:"1"}).setLngLat([s.lon, s.lat]).addTo(m)); } }
}
function sync(){
  if (!m || el.hidden || !m.style?._loaded) return;
  for (const c of O.capas) {
    if (c.tipo === "cuencas") continue;
    if (c.tipo === "nube") { nubes(); continue; }
    const on = encendida(c), id = "c-" + c.k, x = on ? contenido(c) : null;
    if (!x) { if (sigs[c.k]) { quitar(id); delete sigs[c.k]; } continue; }
    if (sigs[c.k] !== x.sig || !(m.getSource(id) || c.tipo === "est" && pluv)) { try { poner(c, x); sigs[c.k] = x.sig; } catch (e) { console.warn("Lluvia 3D", c.k, e); } }
  }
  if (O.mun && !m.getSource("mun")) { m.addSource("mun", {type:"geojson", data:O.mun});
    m.addLayer({id:"mun-f", type:"fill", source:"mun", paint:{"fill-color":"#ffffff", "fill-opacity":0}}, "marca");   // to tap a municipio
    m.addLayer({id:"mun", type:"line", source:"mun", paint:{"line-color":base === "sat" || base === "osc" ? "#ffffff" : "#17221f", "line-width":1, "line-opacity":.55}}); }
  info(); panel(true); goesBar();
}
// ---------- ☁️ clouds in 3D (nubes3d.js): NOAA's cloud-top height at the time of the bar ----------
const PIDE = () => nubeOn ? [["ht2", "ht"], ["tb"], ...(lluOn && window.Gotas3D ? [["rr2"]] : [])] : null;
function ponNubes(on){
  nubeOn = on; if (!on) { gota?.quitar(); gota = null; nube?.quitar(); nube = null; nubeTxt = gotaTxt = ""; }
  O.goes?.pedir(PIDE()); sync(); if (!m) return;
  // seen from the side the heights show; only if the view was nearly from above
  if (on && m.getPitch() < 55) m.easeTo({pitch:62, duration:900});
}
async function nubes(){
  const cx = el.querySelector(".l3nu"), av = el.querySelector(".l3nx"), bt = el.querySelector(".l3nb"); bt.setAttribute("aria-pressed", nubeOn); cx.hidden = !nubeOn;
  av.hidden = !nubeOn || !nube || nube.exag() === 1; if (!nubeOn) return;
  if (!nube) { try { nube = Nubes3D.crear(m); nube.exag(+cx.querySelector(".l3ne").value); nube.opacidad(+cx.querySelector(".l3no2").value / 100); nube.color(cx.querySelector(".l3nc").value); }
    catch (e) { console.warn("Nubes 3D", e); nubeOn = false; av.hidden = false; av.textContent = "No se pudieron dibujar las nubes en 3D en este equipo."; return; } }
  const G = O.goes, fr = G?.cur(), idx = G?.indice();
  gotas(idx, fr);
  let t = "Cargando las nubes…";
  if (fr && idx) { const r = await nube.ver(idx, fr, G.playing() ? Math.min(300, G.vel() * 1000 / 6 * .8) : 300); if (!r) return;
    t = r.error || (r.nada ? "NOAA no tiene altura de nubes en esta imagen." : `Nubes de las <b>${esc(GoesProd.bog(r.ms))}</b>, píxel de ${r.det} km.`
      + (r.igual ? " La imagen elegida aún no tiene altura de NOAA: se deja la anterior." : "")); }
  if (t !== nubeTxt) { nubeTxt = t; cx.querySelector(".l3nt").innerHTML = t; }
}
// ---------- 🌧️ rain under those clouds (gotas3d.js): NOAA's rain rate at the time of the bar ----------
async function gotas(idx, fr){
  const cx = el.querySelector(".l3nu"), ver = lluOn && !!window.Gotas3D; cx.querySelector(".l3llu").checked = lluOn; cx.querySelector(".l3lld").hidden = !ver; el.querySelector(".l3gr").hidden = !ver;
  if (!ver) { gota?.quitar(); gota = null; gotaTxt = ""; return; }
  if (!gota && !gotaMal) { try { gota = Gotas3D.crear(m, {antes:"nubes3d"}); gota.exag(+cx.querySelector(".l3ne").value); } catch (e) { console.warn("Lluvia 3D gotas", e); gotaMal = true; } }
  let t = gotaMal ? "No se pudo dibujar la lluvia en 3D en este equipo." : "Cargando la lluvia…";
  if (gota && fr && idx) { const r = await gota.ver(idx, fr, O.goes.playing() ? Math.min(300, O.goes.vel() * 1000 / 6 * .8) : 300); if (!r || !gota) return;
    t = r.error || (r.nada ? "⚠ NOAA no tiene (o aún no publica) la lluvia de esta imagen: no se dibuja. No quiere decir que no llueva."
      : r.max < Gotas3D.MIN ? `A las <b>${esc(GoesProd.bog(r.ms))}</b> NOAA no estima lluvia de 0,5 mm/h o más en esta zona.`
      : `Lluvia de las <b>${esc(GoesProd.bog(r.ms))}</b>. Lo más fuerte en esta zona: unos <b>${fmt(r.max, r.max < 10 ? 1 : 0)} mm/h</b>. Si las nubes la tapan, incline el mapa o baje su opacidad.`); }
  if (t !== gotaTxt) { gotaTxt = t; cx.querySelector(".l3llt").innerHTML = t; }
}
const lluviaNoaa = (la, lo) => { const v = gota?.mm(la, lo); return v == null ? "" : v < Gotas3D.MIN ? "menos de 0,5 mm/h" : `unos ${fmt(v, v < 10 ? 1 : 0)} mm/h`; };
const LEYIR = `<div class="hd">Temperatura que mide la banda 13</div><div class="r l3nir"><span class="sw"></span><span>de −73 °C o menos (blanco) a 22 °C</span></div><div class="r" style="flex-basis:100%"><span>Una nube alta pero gris suele ser un velo delgado: el satélite mide también el calor de abajo.</span></div>`;
function panelNubes(){
  const cx = el.querySelector(".l3nu"), q = s => cx.querySelector(s);
  const ver = () => { const v = +q(".l3ne").value, r = v === 1, n = fmt(v), av = el.querySelector(".l3nx");
    q(".l3nev").textContent = r ? "real (1×)" : `${n}× exagerada`; q(".l3nev").classList.toggle("mal", !r);
    av.textContent = `⚠ Nubes dibujadas ${n} veces más altas de lo real. El relieve está a escala real.`; av.hidden = r || !nubeOn;
    q(".l3nl").innerHTML = q(".l3nc").value === "ht" ? GoesProd.ley3d("ht") : LEYIR; };
  q(".l3ne").oninput = e => { nube?.exag(+e.target.value); gota?.exag(+e.target.value); ver(); };
  q(".l3llu").onchange = e => { lluOn = e.target.checked; O.goes?.pedir(PIDE()); sync(); };
  if (window.Gotas3D) q(".l3lll").innerHTML = `<div class="hd">Lluvia que estima NOAA (mm/h)</div>` + Gotas3D.CLASES.map(c => `<div class="r"><span class="sw" style="background:${c[1]}"></span><span>${c[2]}</span></div>`).join("");
  else q(".l3llb").hidden = true;
  q(".l3no2").oninput = e => nube?.opacidad(+e.target.value / 100);
  q(".l3nc").onchange = e => { nube?.color(e.target.value); ver(); };
  ver();
}
// ---------- GOES time bar (last 3 to 24 h), shared with the tablero ----------
let gReload = 0;
function goesBar(){
  const bar = el.querySelector(".l3g"), G = O.goes, on = !!G && O.capas.some(c => c.goes && encendida(c));
  bar.hidden = !on; if (!on) return;
  if (!G.cur() || (G.live() && Date.now() - gReload > 5 * 6e4)) { gReload = Date.now(); G.ensure().then(G.draw).catch(() => {}); }
  const fs = G.frames(), cur = G.cur(), i = cur ? fs.findIndex(f => f.t === cur.t) : -1, rg = bar.querySelector("input");
  rg.max = Math.max(0, fs.length - 1); if (document.activeElement !== rg) rg.value = i < 0 ? fs.length - 1 : i;
  const sel = bar.querySelector(".l3gh"); if (+sel.value !== G.horas()) sel.value = G.horas();
  const pb = bar.querySelector(".l3gp"); if (!pb.dataset.pc) pb.textContent = G.playing() ? "⏸ Pausa" : "▶ Reproducir";
  const vs = bar.querySelector(".l3gv"); if (+vs.value !== G.vel()) vs.value = G.vel();
  bar.querySelector(".l3gt").innerHTML = cur ? `<b>${esc(GoesProd.bog(cur.ms))}</b> hora Colombia${G.live() ? " · la más reciente" : ""} · imagen ${i + 1} de ${fs.length}` : "cargando…";
  const cb = bar.querySelector(".l3gc"), ct = G.cobertura(); cb.textContent = ct; cb.hidden = !ct;
}
function info(){
  const t = [O.satinfo?.(), O.idfinfo?.()].filter(Boolean).join(" · ");
  const b = el.querySelector(".l3i"); if (b.title !== t) { b.textContent = t; b.title = t; } b.hidden = !t;
}
// ---------- panel: layers (ticking switches the same layer in the tablero) + legends ----------
function panel(soloEstado){
  const box = el.querySelector(".l3c");
  if (!soloEstado) {
    box.innerHTML = `<b class="l3h">Capas de lluvia y nubes <span>▾</span></b><div class="l3nu" hidden><b>☁️ Nubes en 3D</b><div class="l3nt"></div>
<label>Altura<input type="range" class="l3ne" min="1" max="5" step="0.5" value="${nube?.exag() || 1}" aria-label="Altura de las nubes"><span class="l3nev"></span></label>
<label>Color<select class="l3nc"><option value="ir">Imagen infrarroja</option><option value="ht"${nube?.color() === "ht" ? " selected" : ""}>Por altura</option></select></label>
<label>Opacidad<input type="range" class="l3no2" min="30" max="100" step="5" value="${Math.round((nube?.opacidad() ?? .9) * 100)}"></label>
<div class="l3lg l3nl"></div>
<div class="l3llb"><label class="l3llc"><input type="checkbox" class="l3llu"${lluOn ? " checked" : ""}> <b>🌧️ Lluvia bajo las nubes</b></label><div class="l3lld"><div class="l3llt"></div><div class="l3lg l3lll"></div></div></div>
<div class="l3nn"><b>Qué es real y qué es dibujo</b>
<p><b class="l3re">Real</b> (satélite GOES-19, NOAA, cada 10 min): dónde hay nubes y la altura de su cima; dónde llueve, qué tan fuerte (mm/h) y a qué hora.</p>
<p><b class="l3di">Dibujo</b>: las gotas (tamaño, velocidad, inclinación y lugar exacto), el tramo desde la nube hasta el suelo, y la textura, los bordes y el espesor de las nubes. Más gotas = más mm/h.</p>
<p>La lluvia es una <b>estimación</b> hecha desde el espacio, con píxel de 2 km: puede fallar o correrse unos kilómetros, sobre todo en la montaña. Compárela con las estaciones del IDEAM. Toque una nube para ver los datos.</p></div></div><div class="l3b">` + O.capas.map(c => `<label><input type="checkbox" data-k="${c.k}"> ${c.n}</label>`).join("")
      + `</div><div class="l3ley"></div>`;
    panelNubes(); nubeTxt = gotaTxt = "";
    box.querySelector(".l3h").onclick = () => { box.classList.toggle("min"); box.querySelector(".l3h span").textContent = box.classList.contains("min") ? "▸" : "▾"; };
    box.onchange = e => { const i = e.target.closest("input[data-k]"); if (!i) return; const c = O.capas.find(x => x.k === i.dataset.k);
      if (c.tipo === "nube") return ponNubes(i.checked);
      i.checked ? O.map.addLayer(c.layer) : O.map.removeLayer(c.layer);
      if (c.tipo === "cuencas") cuencas()?.toggle(i.checked);
      setTimeout(sync, 300); };
    if (innerWidth < 600) { box.classList.add("min"); box.querySelector(".l3h span").textContent = "▸"; }
  }
  for (const i of box.querySelectorAll("input[data-k]")) { const c = O.capas.find(x => x.k === i.dataset.k); i.checked = encendida(c); }
  const ley = O.capas.filter(c => c.ley && encendida(c)).map(c => `<div class="l3lg">${c.ley}</div>`).join("");
  const lb = box.querySelector(".l3ley"); if (lb.dataset.h !== ley) { lb.innerHTML = ley; lb.dataset.h = ley; }
}
function cuencas(){ if (!m || !window.Cuencas) return null;
  return cuen ||= Cuencas.ml(m, el.querySelector(".l3m"), {antes:() => m.getLayer("marca") ? "marca" : undefined,
    onEstado:t => { const b = el.querySelector(".l3i"); b.textContent = t; b.hidden = false; },
    ocupado:e => !!estEn(e.point)}); }
function clic(e){
  const nu = nubeOn && nube?.toca(e.point), llu = nu ? lluviaNoaa(nu.lat, nu.lon) : "";
  if (nu) { pop?.remove(); const G = O.goes; pop = new maplibregl.Popup({maxWidth:"260px"}).setLngLat(e.lngLat);
    const pinta = o => pop.setHTML(`<b>☁️ Cima de la nube: ${fmt(nu.km)} km</b> sobre el nivel del mar${o ? `<br>Temperatura que mide la banda 13: <b>${o} °C</b>` : ""}${llu ? `<br>🌧️ Lluvia que estima NOAA debajo: <b>${llu}</b>` : ""}<br><small>${esc(GoesProd.bog(nu.ms))} · NOAA GOES-19, altura (ACHA) con píxel de ${nu.det} km${llu ? " y lluvia (Enterprise Rainfall Rate) de 2 km" : ""}. Lat ${fmt(nu.lat, 2)}, lon ${fmt(nu.lon, 2)}.</small>`);
    pinta(""); pop.addTo(m); const idx = G.indice(), pp = pop;
    GoesProd.field(idx, nu.t, "tb").then(f => { const v = f?.[GoesProd.cellOf(idx, nu.lat, nu.lon)]; if (v > 0 && pop === pp) pinta(fmt(v - 273.15, 0)); });
    return; }
  const p = estEn(e.point);
  if (p) { pop?.remove();
    pop = new maplibregl.Popup({maxWidth:"260px"}).setLngLat(e.lngLat).setHTML(`<b>${esc(p.n)}</b><br>${esc(p.mun)}<br>Lluvia en ${esc(p.v || "la ventana del tablero")}: <b>${fmt(p.mm)} mm</b>`).addTo(m); return; }
  // a quebrada or POMCA has its own popup (cuencas.js); otherwise the municipio that was tapped
  if (m.queryRenderedFeatures(e.point).some(x => x.layer.id.startsWith("cu-"))) return;
  const mu = munEn(e.lngLat); if (!mu) return;
  const n = mu.properties.n, pob = O.pob?.(n); pop?.remove();
  pop = new maplibregl.Popup({maxWidth:"260px"}).setLngLat(e.lngLat).setHTML(`<b>${esc(n)}</b><br>Municipio del Tolima${pob ? `<br>Población: <b>${fmt(pob, 0)}</b> (GHS-POP 2025)` : ""}${gota && lluviaNoaa(e.lngLat.lat, e.lngLat.lng) ? `<br>🌧️ Lluvia que estima NOAA en este punto: <b>${lluviaNoaa(e.lngLat.lat, e.lngLat.lng)}</b>` : ""}`
    + (O.estaciones ? (() => { const st = O.estaciones().filter(s => s.mun === n && s.rain != null); return st.length ? `<br>Lluvia en estaciones IDEAM: ${st.map(s => `${esc(s.name)} <b>${fmt(s.rain)} mm</b>`).join(", ")}` : ""; })() : "")).addTo(m);
}
// municipio under a point, found in the polygons themselves (a point query on the 3D terrain can miss a fill layer)
function dentro(r, x, y){ let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
  if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function munEn(ll){
  for (const f of O.mun?.features || []) { const g = f.geometry, ps = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
    if (ps.some(p => dentro(p[0], ll.lng, ll.lat) && !p.slice(1).some(h => dentro(h, ll.lng, ll.lat)))) return f; }
  return null;
}
// ---------- tiles of all of Tolima loaded ahead into the browser cache (base map + relief), so moving around does not show
// tiles appearing one by one; zoom 7 to 11 (zoom 10 on phones), about 450 small images, done once per base map and session
const precargado = new Set(), MOS = {}, TOL = {W:-76.2, E:-74.3, S:2.75, N:5.45};
const tx = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), ty = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)); };
// relief tiles of all Tolima (zoom 7 to DEM_Z) read ahead into the browser cache, so the terrain does not reshape while moving
async function precarga(){
  if (precargado.has("dem")) return; precargado.add("dem"); await Relieve.indice();
  const urls = [];
  for (let z = 7; z <= DEM_Z; z++) for (let x = tx(TOL.W, z); x <= tx(TOL.E, z); x++) for (let y = ty(TOL.N, z); y <= ty(TOL.S, z); y++)
    urls.push(Relieve.direccion(z, x, y));
  let i = 0; const next = () => { if (i >= urls.length || el.hidden) { if (i < urls.length) precargado.delete("dem"); return; } const u = urls[i++];
    fetch(u, {mode:"cors", priority:"low"}).catch(() => {}).finally(() => setTimeout(next, 10)); };
  for (let k = 0; k < 6; k++) next();
}
// The whole of Tolima as ONE picture of the base map (Jack 2026-12-20: "download all the tiles relevant to Tolima"): the tiles of one
// zoom (11 on computers, 10 on phones) are joined once into a single image laid over the relief, so inside Tolima nothing loads or
// swaps while moving; the normal tiles stay only outside Tolima. Sharper blocks are laid on top (below).
async function mosaico(){
  const b = BASES.find(x => x.id === base) || BASES[0], id = b.id;
  if (MOS[id]?.url) return ponMosaico(id);
  if (MOS[id]) return; MOS[id] = {};
  let z = innerWidth < 700 || LIGERO ? 10 : 11;
  const gl = m.getCanvas().getContext("webgl2") || m.getCanvas().getContext("webgl"), max = gl?.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
  while (z > 8 && Math.max(tx(TOL.E, z) - tx(TOL.W, z) + 1, ty(TOL.S, z) - ty(TOL.N, z) + 1) * 256 > max) z--;
  const x0 = tx(TOL.W, z), x1 = tx(TOL.E, z), y0 = ty(TOL.N, z), y1 = ty(TOL.S, z);
  const cv = document.createElement("canvas"); cv.width = (x1 - x0 + 1) * 256; cv.height = (y1 - y0 + 1) * 256;
  const cx = cv.getContext("2d"); cx.fillStyle = b.f; cx.fillRect(0, 0, cv.width, cv.height);
  const jobs = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  let i = 0, ok = 0;
  const uno = async () => { while (i < jobs.length) { const [x, y] = jobs[i++];
    try { const r = await fetch(b.t.replace("{z}", z).replace("{x}", x).replace("{y}", y), {mode:"cors"}); if (!r.ok) continue;
      const im = await createImageBitmap(await r.blob()); cx.drawImage(im, (x - x0) * 256, (y - y0) * 256); ok++; } catch (e) {} } };
  await Promise.all(Array.from({length:6}, uno));
  if (ok < jobs.length * .9) { delete MOS[id]; return; }   // too many tiles missing: keep the normal tiles, try again next time
  const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", .9)); if (!blob) { delete MOS[id]; return; }
  MOS[id] = {url:URL.createObjectURL(blob), coords:[[lonOf(x0, z), latOf(y0, z)], [lonOf(x1 + 1, z), latOf(y0, z)], [lonOf(x1 + 1, z), latOf(y1 + 1, z)], [lonOf(x0, z), latOf(y1 + 1, z)]], z};
  ponMosaico(id); cacheDetalle();
}
const sobre = () => m.getLayer("fino") ? "fino" : "hs";   // the joined pictures go below the close-up tiles
function ponMosaico(id){
  if (!m || id !== base || !MOS[id]?.url || !m.getLayer("base")) return;
  if (m.getLayer("tolbase")) m.removeLayer("tolbase");
  if (m.getSource("tolbase")) m.removeSource("tolbase");
  const sat = id === "sat" ? {"raster-saturation":-.2} : {};
  m.addSource("tolbase", {type:"image", url:MOS[id].url, coordinates:MOS[id].coords});
  m.addLayer({id:"tolbase", type:"raster", source:"tolbase", paint:{"raster-fade-duration":0, ...sat}}, sobre());
  detalle();
}
// Sharp detail on top (Jack 2026-12-20: "download the high resolution imagery for Tolima and keep it loaded"): Tolima is cut into
// blocks of 8×8 tiles at zoom 13 (~19 m per pixel; zoom 12 on phones), each joined into one picture. The blocks around the view are
// built ahead (from zoom 9) and kept in memory, and each one fades in whole, so zooming in never shows tiles appearing one by one.
// On computers the zoom-13 tiles of all Tolima are also read into the browser cache in the background (not for OpenStreetMap,
// whose rules forbid bulk downloads), so later blocks build at once.
const BLQ = {}, BLQ_N = () => innerWidth < 700 ? 3 : LIGERO ? 5 : 16, BLQ_Z = () => innerWidth < 700 || LIGERO ? 12 : 13;
let blqUso = 0, blqCola = [], blqCorriendo = 0;
function bloquesCerca(){
  if (!m || m.getZoom() < 9) return [];
  const z = BLQ_Z(), c = m.getCenter(), r = Math.min(.9, 80 / 2 ** (m.getZoom() - 3));   // degrees around the centre worth having sharp
  const W = Math.max(TOL.W, c.lng - r), E = Math.min(TOL.E, c.lng + r), N = Math.min(TOL.N, c.lat + r), S = Math.max(TOL.S, c.lat - r);
  if (W > E || S > N) return [];
  const out = [];
  for (let bx = Math.floor(tx(W, z) / 8); bx <= Math.floor(tx(E, z) / 8); bx++) for (let by = Math.floor(ty(N, z) / 8); by <= Math.floor(ty(S, z) / 8); by++) {
    const lo = lonOf(bx * 8 + 4, z), la = latOf(by * 8 + 4, z); out.push({bx, by, z, d:(lo - c.lng) ** 2 + (la - c.lat) ** 2}); }
  return out.sort((a, b) => a.d - b.d).slice(0, BLQ_N());
}
function detalle(){
  if (!m || !MOS[base]?.url) return;
  const want = bloquesCerca();
  for (const w of want) { const id = `blq-${base}-${w.z}-${w.bx}-${w.by}`; const b = BLQ[id];
    if (b) { b.uso = ++blqUso; if (b.url && !m.getLayer(id)) ponBloque(id); continue; }
    BLQ[id] = {uso:++blqUso, ...w, base}; blqCola.push(id); }
  // forget the blocks used longest ago
  const ids = Object.keys(BLQ).filter(id => BLQ[id].url || BLQ[id].hecho); if (ids.length > BLQ_N()) for (const id of ids.sort((a, b) => BLQ[a].uso - BLQ[b].uso).slice(0, ids.length - BLQ_N())) {
    if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); if (BLQ[id].url) URL.revokeObjectURL(BLQ[id].url); delete BLQ[id]; }
  blqCola = blqCola.filter(id => BLQ[id] && !BLQ[id].url).sort((a, b) => BLQ[a].d - BLQ[b].d);
  while (blqCorriendo < 2 && blqCola.length) hacerBloque(blqCola.shift());
}
async function hacerBloque(id){
  const k = BLQ[id]; if (!k || k.hecho) return; k.hecho = true; blqCorriendo++;
  try {
    const b = BASES.find(x => x.id === k.base), cv = document.createElement("canvas"); cv.width = cv.height = 2048;
    const cx = cv.getContext("2d"); let ok = 0;
    await Promise.all(Array.from({length:64}, async (_, n) => { const x = k.bx * 8 + n % 8, y = k.by * 8 + Math.floor(n / 8);
      try { const r = await fetch(b.t.replace("{z}", k.z).replace("{x}", x).replace("{y}", y), {mode:"cors"}); if (!r.ok) return;
        cx.drawImage(await createImageBitmap(await r.blob()), (n % 8) * 256, Math.floor(n / 8) * 256); ok++; } catch (e) {} }));
    if (ok < 60 || !BLQ[id]) return;
    const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", .88)); if (!blob || !BLQ[id]) return;
    k.url = URL.createObjectURL(blob);
    k.coords = [[lonOf(k.bx * 8, k.z), latOf(k.by * 8, k.z)], [lonOf(k.bx * 8 + 8, k.z), latOf(k.by * 8, k.z)], [lonOf(k.bx * 8 + 8, k.z), latOf(k.by * 8 + 8, k.z)], [lonOf(k.bx * 8, k.z), latOf(k.by * 8 + 8, k.z)]];
    ponBloque(id);
  } finally { blqCorriendo--; detalle(); }
}
function ponBloque(id){
  const k = BLQ[id]; if (!m || !k?.url || k.base !== base || m.getLayer(id) || !m.getLayer("tolbase")) return;
  m.addSource(id, {type:"image", url:k.url, coordinates:k.coords});
  m.addLayer({id, type:"raster", source:id, paint:{"raster-opacity":0, "raster-opacity-transition":{duration:700, delay:0}, "raster-fade-duration":0,
    ...(k.base === "sat" ? {"raster-saturation":-.2} : {})}}, sobre());
  requestAnimationFrame(() => m?.getLayer(id) && m.setPaintProperty(id, "raster-opacity", 1));
}
// closer than the blocks can show (about zoom 12.5; 11.5 on phones), the base map's own tiles go over them, up to its full detail.
// The source starts one zoom above the blocks: a tile covers them only when it is sharper, and they stay visible while it loads
function fino(){
  if (m.getLayer("fino")) m.removeLayer("fino"); if (m.getSource("fino")) m.removeSource("fino");
  const b = BASES.find(x => x.id === base) || BASES[0], z = BLQ_Z() + 1; if (b.z < z) return;
  m.addSource("fino", {type:"raster", tiles:[b.t], tileSize:256, minzoom:z, maxzoom:b.z});
  m.addLayer({id:"fino", type:"raster", source:"fino", paint:{"raster-fade-duration":250, ...(b.id === "sat" ? {"raster-saturation":-.2} : {})}}, "hs");
}
function quitarBloques(){ for (const id of Object.keys(BLQ)) { if (m?.getLayer(id)) m.removeLayer(id); if (m?.getSource(id)) m.removeSource(id); if (BLQ[id].url) URL.revokeObjectURL(BLQ[id].url); delete BLQ[id]; } blqCola = []; }
// zoom-13 tiles of all Tolima into the browser cache, slowly, once per base map and session (computers only, not OSM)
function cacheDetalle(){
  const b = BASES.find(x => x.id === base); if (!b || b.id === "osm" || innerWidth < 700 || LIGERO || precargado.has("z13:" + b.id)) return; precargado.add("z13:" + b.id);
  const z = 13, urls = []; for (let x = tx(TOL.W, z); x <= tx(TOL.E, z); x++) for (let y = ty(TOL.N, z); y <= ty(TOL.S, z); y++) urls.push(b.t.replace("{z}", z).replace("{x}", x).replace("{y}", y));
  let i = 0; const next = () => { if (i >= urls.length || el.hidden || base !== b.id) { if (i < urls.length) precargado.delete("z13:" + b.id); return; }
    fetch(urls[i++], {mode:"cors", priority:"low"}).catch(() => {}).finally(() => setTimeout(next, 40)); };
  for (let k = 0; k < 3; k++) next();
}
function setBase(id){ base = id; LS("satTolima.lluvia3d.base", id); el.querySelectorAll(".l3bs button").forEach(b => b.classList.toggle("on", b.dataset.b === id));
  const b = BASES.find(x => x.id === id);
  quitarBloques(); if (m.getLayer("tolbase")) m.removeLayer("tolbase");
  if (m.getSource("tolbase")) m.removeSource("tolbase");
  m.removeLayer("base"); m.removeSource("base"); m.addSource("base", {type:"raster", tiles:[b.t], tileSize:256, maxzoom:b.z, attribution:b.a});
  m.addLayer({id:"base", type:"raster", source:"base", paint:{"raster-fade-duration":250, ...(b.id === "sat" ? {"raster-saturation":-.2} : {})}}, "hs");
  m.setPaintProperty("fondo", "background-color", b.f); fino(); mosaico();
  if (m.getLayer("mun")) m.setPaintProperty("mun", "line-color", id === "sat" || id === "osc" ? "#ffffff" : "#17221f"); }

function build(){
  el = document.createElement("div"); el.id = "lluvia3d"; el.hidden = true;
  el.innerHTML = `<style>
#lluvia3d{position:fixed;inset:0;z-index:3000;background:#20262e;display:flex;flex-direction:column;font:14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#lluvia3d .l3t{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;padding-top:max(8px,env(safe-area-inset-top));background:#0b2a5b;color:#fff}
#lluvia3d .l3t b{font-size:15px;margin-right:auto}
#lluvia3d button{font:600 13px inherit;border-radius:8px;border:1px solid #ffffff55;background:#ffffff18;color:#fff;padding:6px 10px;cursor:pointer}
#lluvia3d .l3x{background:#fff;color:#0b2a5b;border-color:#fff}
#lluvia3d .l3bs{display:flex;gap:4px;flex-wrap:wrap}#lluvia3d .l3bs button.on{background:#fff;color:#0b2a5b}
#lluvia3d .l3nb[aria-pressed=true]{background:#fff;color:#0b2a5b}
#lluvia3d .l3nu{border-bottom:1px solid #0002;margin:6px 0;padding-bottom:7px;line-height:1.35}#lluvia3d .l3c.min .l3nu{display:none}
#lluvia3d .l3nu label{display:grid;grid-template-columns:78px 1fr;gap:3px 8px;align-items:center;margin-top:5px}#lluvia3d .l3nu input{width:100%;margin:0;accent-color:#0b2a5b}#lluvia3d .l3nu select{font:inherit;min-width:0}
#lluvia3d .l3nev{grid-column:2;font-weight:600;color:#0b2a5b}#lluvia3d .l3nev.mal{color:#a13c00}#lluvia3d .l3nn{color:#4a5560;font-size:11.5px;margin-top:5px}#lluvia3d .l3nn p{margin:4px 0 0}#lluvia3d .l3nn{border-top:1px solid #0001;padding-top:5px}#lluvia3d .l3re{color:#1b6e3a}#lluvia3d .l3di{color:#a13c00}
#lluvia3d .l3llb{border-top:1px solid #0001;margin-top:6px}#lluvia3d .l3nu .l3llc{display:flex;gap:6px;cursor:pointer}#lluvia3d .l3nu .l3llu{width:auto;margin:0}
#lluvia3d .l3gr{font-size:11.5px;color:#4a5560}
#lluvia3d .l3nir{flex-basis:100%!important}
#lluvia3d .l3nir .sw{width:70px!important;background:linear-gradient(90deg,#fff,#b3bdcc)!important}
#lluvia3d .l3nx{position:absolute;left:50%;transform:translateX(-50%);top:10px;z-index:2;background:#fff4e5;color:#7a2e00;border:1px solid #e0a060;border-radius:8px;padding:5px 10px;font-size:12.5px;font-weight:600;max-width:calc(100% - 420px);text-align:center}
@media (max-width:900px){#lluvia3d .l3nx{top:52px;box-sizing:border-box;max-width:none;width:min(290px,calc(100% - 70px));left:10px;transform:none;font-size:11.5px;text-align:left}}
#lluvia3d .l3m{flex:1;min-height:0;position:relative}
#lluvia3dmap{background:#e8eef5}  /* = sky horizon colour: at a steep tilt MapLibre leaves a thin unpainted strip between sky and fog, which showed the dark page behind as a black line */
#lluvia3d .l3g{position:absolute;left:50%;transform:translateX(-50%);bottom:58px;z-index:3;display:flex;gap:6px;align-items:center;flex-wrap:wrap;background:#fffffff2;color:#17221f;border-radius:10px;padding:5px 10px;box-shadow:0 2px 10px #0004;font-size:12.5px;width:min(560px,calc(100% - 20px))}
#lluvia3d .l3g input{flex:1;min-width:120px;accent-color:#0b2a5b}#lluvia3d .l3g button{background:#0b2a5b;color:#fff;border:0;padding:4px 9px}#lluvia3d .l3g select{font:inherit}
#lluvia3d .l3gt{flex-basis:100%;text-align:center}#lluvia3d .l3gt b{font-size:14px;color:#0b2a5b}#lluvia3d .l3gc{flex-basis:100%;text-align:center;font-size:11.5px;color:#7a4a00}
#lluvia3d .l3g input{flex-basis:100%}#lluvia3d .l3gp{min-width:110px}
#lluvia3d .l3c{position:absolute;left:10px;top:10px;z-index:3;background:#fffffff2;color:#17221f;border-radius:10px;padding:8px 10px;box-shadow:0 2px 10px #0004;width:min(290px,calc(100% - 70px));max-height:calc(100% - 70px);overflow:auto;font-size:12.5px}
#lluvia3d .l3h{display:flex;justify-content:space-between;cursor:pointer;font-size:13px;color:#0b2a5b}#lluvia3d .l3c.min .l3b,#lluvia3d .l3c.min .l3ley{display:none}
#lluvia3d .l3b label{display:flex;gap:7px;align-items:flex-start;padding:3px 0;cursor:pointer;line-height:1.25}#lluvia3d .l3b input{margin-top:1px}
#lluvia3d .l3b .info{display:none}
#lluvia3d .l3lg{border-top:1px solid #0001;margin-top:6px;padding-top:5px;display:flex;flex-wrap:wrap;gap:1px 8px}#lluvia3d .l3lg .hd{flex-basis:100%}
#lluvia3d .l3lg .r{display:flex;gap:5px;align-items:center;margin:1px 0;flex:0 0 calc(50% - 4px);font-size:11.5px;line-height:1.2}
#lluvia3d .l3lg .sw{flex:none;width:22px;height:11px;border-radius:3px;border:1px solid #0003}#lluvia3d .l3lg .hd{font-weight:700;color:#0b2a5b}
#lluvia3d .l3i{position:absolute;left:310px;bottom:30px;z-index:2;background:#0b2a5bdd;color:#fff;border-radius:8px;padding:5px 9px;font-size:12px;line-height:1.35;max-width:calc(100% - 420px);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;cursor:help}
#lluvia3d .maplibregl-popup-content{color:#17221f}
#lluvia3d .l3-mm{font:700 11px/15px "IBM Plex Sans Condensed",system-ui,sans-serif;color:#0b2a5b;background:#fffffff0;border-bottom:3px solid var(--c);border-radius:5px;padding:0 5px;margin-top:2px;box-shadow:0 1px 4px #0006;pointer-events:none}
@media (min-width:701px) and (max-width:1200px){#lluvia3d .l3g{left:310px;right:10px;width:auto;transform:none}}
@media (max-width:700px){#lluvia3d .l3c:not(.min){z-index:4;background:#fff}}
@media (max-width:900px){#lluvia3d .l3i{left:10px;max-width:calc(100% - 20px);bottom:28px}}
@media (max-width:600px){#lluvia3d .l3bs{flex-wrap:nowrap;overflow-x:auto;width:100%;scrollbar-width:none}#lluvia3d .l3bs button{white-space:nowrap}#lluvia3d .l3i{bottom:28px;font-size:11px}}
</style>
<div class="l3t"><button type="button" class="l3x">← Volver al tablero</button><b>🧊 Lluvia y nubes en 3D</b><button type="button" class="l3nb" aria-pressed="false" title="La cima de las nubes a su altura, medida por el satélite GOES-19 (NOAA)">☁️ Nubes en 3D</button><button type="button" class="l3no" title="Girar el mapa para que el norte quede arriba">⬆ Norte</button><span class="l3bs">${BASES.map(b => `<button type="button" data-b="${b.id}">${b.n}</button>`).join("")}</span></div>
<div class="l3m"><div id="lluvia3dmap" style="position:absolute;inset:0"></div><div class="l3c"></div>
<div class="l3g" hidden><b>🛰️ GOES</b><button type="button" class="l3gp" title="Reproducir las imágenes del periodo">▶ Reproducir</button><button type="button" class="l3gm">−10 min</button><button type="button" class="l3gn">+10 min</button>
<select class="l3gv" aria-label="Velocidad">${(window.GoesProd ? [[2, "1 h en 2 s"], [4, "1 h en 4 s"], [8, "1 h en 8 s"]] : []).map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>
<select class="l3gh" aria-label="Periodo GOES">${(window.GoesProd?.PERIODOS || [3, 6, 12, 24]).map(h => `<option value="${h}">últimas ${h} h</option>`).join("")}</select><button type="button" class="l3ga">Ahora</button>
<input type="range" min="0" max="0" step="1" aria-label="Hora de las imágenes GOES"><span class="l3gt"></span><span class="l3gr" hidden>🌧️ Lluvia: estimación de NOAA. Las gotas son dibujo.</span><span class="l3gc" hidden></span></div>
<div class="l3nx" role="status" hidden></div><div class="l3i" hidden></div></div>`;
  document.body.appendChild(el);
  el.querySelector(".l3x").onclick = cerrar;
  el.querySelector(".l3nb").onclick = () => ponNubes(!nubeOn);
  el.querySelector(".l3no").onclick = () => m?.easeTo({bearing:0, duration:800});
  el.querySelectorAll(".l3bs button").forEach(b => b.onclick = () => setBase(b.dataset.b));
  const gb = el.querySelector(".l3g"), gfs = () => O.goes?.frames() || [];
  gb.querySelector("input").oninput = e => { const f = gfs()[+e.target.value]; if (!f) return; const last = +e.target.value >= gfs().length - 1; O.goes.set(last ? null : f.t); };
  gb.querySelector(".l3gp").onclick = () => { delete gb.querySelector(".l3gp").dataset.pc; O.goes.play(!O.goes.playing()); goesBar(); };
  gb.querySelector(".l3gm").onclick = () => O.goes.paso(-1);
  gb.querySelector(".l3gn").onclick = () => O.goes.paso(1);
  gb.querySelector(".l3ga").onclick = () => O.goes.set(null);
  gb.querySelector(".l3gh").onchange = e => O.goes.setHoras(+e.target.value);
  gb.querySelector(".l3gv").onchange = e => O.goes.setVel(+e.target.value);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !el.hidden && !document.querySelector("dialog[open]")) cerrar(); });
}
let overflow = null;
// the controller says when the picture changes, and how far the loading of a replay has got
const gSub = (k, pc) => { const b = el?.querySelector(".l3gp");
  if (k === "cargando" && b) { b.dataset.pc = pc; b.textContent = `⏳ ${pc} %`; return; }
  if (k === "play" && b) delete b.dataset.pc;
  sync(); };
function cerrar(){ if (!el) return; el.hidden = true; O?.goes?.pedir(null); clearInterval(timer); O?.goes?.off(gSub); document.documentElement.style.overflow = overflow || ""; overflow = null; }

async function open(opts){
  O = opts; if (!el) build();
  el.querySelectorAll(".l3bs button").forEach(b => b.classList.toggle("on", b.dataset.b === base));
  overflow = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; el.hidden = false;
  panel(false);
  const c = O.map.getCenter(), z = O.map.getZoom();
  const view = z < 8.6 ? {center:[-75.15, 3.95], zoom:7.7, pitch:50, bearing:-10} : {center:[c.lng, c.lat], zoom:z - .3, pitch:58, bearing:-15};
  try { await loadML(); } catch (e) { const b = el.querySelector(".l3i"); b.textContent = e.message; b.hidden = false; return; }
  if (!m) { m = new maplibregl.Map({container:"lluvia3dmap", style:estilo(), ...view, maxPitch:80, maxZoom:15, attributionControl:{compact:true}, fadeDuration:0, canvasContextAttributes:{antialias:!LIGERO && (devicePixelRatio || 1) < 2},   // smooth edges for the gauges where pixels are big
      pixelRatio:Math.min(devicePixelRatio || 1, LIGERO ? 1.5 : 2), refreshExpiredTiles:false, maxTileCacheSize:LIGERO ? 600 : 3000, cancelPendingTileRequestsWhileZooming:false});
    precarga();
    m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right");
    m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
    m.on("click", clic);
    m.on("mousemove", e => { const on = estEn(e.point) || munEn(e.lngLat); m.getCanvas().style.cursor = on ? "pointer" : ""; });
    await new Promise(ok => m.style?._loaded ? ok() : m.once("style.load", ok));
    fino(); mosaico(); m.on("moveend", detalle);
    // cuencas follow the tablero layer: on there → on here
    const cu = O.capas.find(x => x.tipo === "cuencas"); if (cu && encendida(cu)) cuencas()?.toggle(true);
  } else { m.resize(); m.jumpTo(view); const cu = O.capas.find(x => x.tipo === "cuencas"); if (cu && cuen && cuen.on !== encendida(cu)) cuen.toggle(encendida(cu)); }
  sigs = {}; for (const k of O.capas.map(x => "c-" + x.k)) quitar(k);
  for (const c of O.capas) if (c.tipo === "tiles" && c.layer?.options) SAT_OP[c.k] = c.layer.options.opacity || .7;
  O.goes?.on(gSub); el.querySelector(".l3nb").hidden = !O.capas.some(c => c.tipo === "nube"); if (nubeOn) O.goes?.pedir(PIDE());
  sync(); clearInterval(timer); timer = setInterval(sync, 1500);
}
window.Lluvia3D = {open, cerrar, mapa:() => m};
})();
