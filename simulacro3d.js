/* 🏔️ Simulación 3D: the Combeima basin in 3D, driven by the simulacion.html timeline.
   MapLibre (vendor, loaded on first use, same build as edif3d.js) + relief at true height (1×) and hillshade. simulacion-mapa.js loads
   the relief and the photo whole before the view appears (no grey tiles) and cuts the block of the basin («Quitar alrededores»).
   🌙 Night: the sky follows the hour of the timeline (stars, storm clouds, a flash with each GLM lightning); the images on the
   ground are not darkened.
   Layers: official POMCA río Coello outline, the 59 Combeima microcuencas (Cortolima SZH 2022, coloured by stretch of the
   canyon), 987 streams at 1:25.000 (Cortolima; río Combeima thickest, then the main stream of each microcuenca, then its
   tributaries), GOES-16 cloud tops draped on the relief and in 3D (simulacion-nubes.js), GLM lightning of the last 30 min, IDEAM rain/level markers and the
   barrios once the river leaves its bed. The río Combeima line takes the colour of the Montezuma alert and widens with the level.
   🎥 Automatic camera (as in the other simulations): follows GUION while the replay runs; any move by hand turns it off.
   Usage (simulacion.html): Sim3D.abrir(ctx) → Promise; Sim3D.render(t); Sim3D.camara(dt) on each frame of the replay;
   Sim3D.encuadrar(ms) when the hour changes by hand; Sim3D.cerrar(). */
(() => {
"use strict";
const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl";
// stretch of the canyon = 3rd level of the Cortolima code (2121.10.N)
const TRAMOS = {
  "2121.10.1": {n:"Cuenca alta (Juntas, El Silencio, Las Perlas)", c:"#7e57c2"},
  "2121.10.2": {n:"Cuenca media (Cay, La Plata, El Secreto, Ramos y Astilleros)", c:"#26a69a"},
  "2121.10.3": {n:"Ibagué (El Tejar, San Agustín)", c:"#ffa726"},
  "2121.10.4": {n:"Cuenca baja, hacia el Coello", c:"#8d6e63"}};
const tramo = cod => String(cod || "").split(".").slice(0, 3).join(".");
const VISTAS = {
  canon:{center:[-75.292, 4.505], zoom:11.55, pitch:66, bearing:-38},        // from Ibagué looking up the canyon (NW)
  arriba:{center:[-75.29, 4.49], zoom:10.3, pitch:0, bearing:0},
  ciudad:{center:[-75.238, 4.452], zoom:12.9, pitch:62, bearing:-30},
  alta:{center:[-75.335, 4.585], zoom:12.1, pitch:64, bearing:-50},
  sirenas:{center:[-75.29, 4.482], zoom:11.25, pitch:50, bearing:-38},
  nubes:{center:[-75.3, 4.5], zoom:8.9, pitch:66, bearing:-25}};

const MOVIL = () => innerWidth <= 760;
// on a phone the buttons cover the top left: the canyon is framed to their right
const SIRENAS_MOVIL = [-75.320, 4.460];
const vista = k => ({...VISTAS[k], ...(k === "sirenas" && MOVIL() && {center:SIRENAS_MOVIL}), zoom:VISTAS[k].zoom - (MOVIL() ? 0.9 : 0)});
// ---------- 🎥 automatic camera ----------
// [minute since 20 sep 00:00, view]: quiet canyon → storm over the upper basin (from 01:10) → river rising → the sirens (04:00) → the city, where it overflowed
const GUION = [[0, "canon"], [4390, "alta"], [4490, "canon"], [4535, "sirenas"], [4680, "ciudad"], [5130, "canon"]];
const CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches, mez = (a, b, f) => a + (b - a) * f;
let cine = true, plano = "canon", planoT = 0, seg = 0;
// the view for this moment; with the sirens switched off there is nothing to look at there
const planoDe = t => { const k = GUION.findLast(g => g[0] <= t)?.[1] || "canon"; return k === "sirenas" && !C.capas().sirenas ? "canon" : k; };
function camara(dt){
  if (!cine || !ready) return;
  seg += dt;
  const k = planoDe(C.t()), x = C.foco?.(); if (k !== plano && performance.now() - planoT > 2500) { plano = k; planoT = performance.now(); }   // at high speed it does not jump from view to view
  const q = x ? {center:[x.lon, x.lat], zoom:MOVIL() ? 13 : 13.6, pitch:58, bearing:-38} : vista(plano), c = m.getCenter(), f = 1 - Math.exp(-dt * 1.1), b = m.getBearing(), giro = CALMA ? 0 : 5 * Math.sin(seg * .07), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c.lng, q.center[0], f), mez(c.lat, q.center[1], f)], zoom:mez(m.getZoom(), q.zoom, f), bearing:b + db * f * .7, pitch:mez(m.getPitch(), q.pitch, f)});
}
function encuadrar(ms = 0){ if (!cine || !ready) return; const k = planoDe(C.t()); if (!ms && k === plano) return; plano = k; planoT = performance.now(); m.flyTo({...vista(k), duration:CALMA ? 0 : ms || 900, essential:true}); }
function ponCine(v){ cine = v; C.alCine?.(v); if (v) { SimNubes.vista(false); C.el.querySelectorAll("[data-v]").forEach(b => b.classList.remove("on")); } }

// relief always at true height, 1× (Jack 2026-12-20: "get rid of the relieve and always leave it as 1")
const EXAG = 1;
let NB = null, mlP = null, m = null, C = null, ready = false, marks = {}, lab = [], lastGoes = "", lastT = null, base = "sat";
const loadML = () => mlP ||= new Promise((ok, ko) => {
  if (window.maplibregl) return ok();
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
  const s = document.createElement("script"); s.src = ML + ".js"; s.onload = ok; s.onerror = () => { mlP = null; ko(new Error("No se pudo cargar MapLibre")); }; document.head.appendChild(s); });

// ring area (km²) and label point (centre of the bbox of the largest ring, nudged inside)
const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2) * 111.32 * 110.57 * Math.cos(4.5 * Math.PI / 180); };
const polys = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates;
const inside = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
  if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
function etiquetaPt(g){
  let best = null, ba = -1;
  for (const p of polys(g)) { const a = ringArea(p[0]); if (a > ba) { ba = a; best = p[0]; } }
  // centroid of vertices, then if outside: the vertex-average of the inner half of a horizontal scanline
  let sx = 0, sy = 0; for (const [x, y] of best) { sx += x; sy += y; } sx /= best.length; sy /= best.length;
  if (inside(sx, sy, best)) return [sx, sy];
  const xs = []; for (let i = 0, j = best.length - 1; i < best.length; j = i++) { const [x1, y1] = best[i], [x2, y2] = best[j];
    if ((y1 > sy) !== (y2 > sy)) xs.push(x1 + (sy - y1) * (x2 - x1) / (y2 - y1)); }
  xs.sort((a, b) => a - b); let w = 0, px = sx;
  for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > w) { w = xs[k + 1] - xs[k]; px = (xs[k] + xs[k + 1]) / 2; }
  return [px, sy];
}

const FOTO = {"raster-saturation":-0.25, "raster-contrast":0.05};
function estilo(){
  return {version:8, sources:{
      sat:{type:"raster", tiles:SimMapa.cuadros(SimMapa.suelto), tileSize:256, maxzoom:18,
        attribution:"Imágenes © Esri — Esri, Vantor (Maxar), Earthstar Geographics"},
      osm:{type:"raster", tiles:["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize:256, maxzoom:19, attribution:"© OpenStreetMap"},
      dem:SimMapa.fuente(13), hs:SimMapa.fuente(13)},
    layers:[
      {id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}},
      {id:"sat", type:"raster", source:"sat", paint:FOTO},
      {id:"osm", type:"raster", source:"osm", layout:{visibility:"none"}, paint:{"raster-saturation":-0.5}},
      {id:"sombra", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":0.35, "hillshade-shadow-color":"#1d2430"}}],
    terrain:{source:"dem", exaggeration:EXAG}, sky:{"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":0.6, "horizon-fog-blend":0.6, "fog-ground-blend":0.3}};
}

// ---------- 🌙 night sky (Jack 2026-12-20): stars and storm clouds behind a transparent sky, ground images untouched ----------
const DIA = {sky:[158, 197, 232], hor:[232, 238, 245], fog:[232, 238, 245]}, NOCHE = {sky:[8, 14, 34], hor:[38, 52, 84], fog:[62, 76, 104]};
// 0 = day, 1 = night, from the hour of the timeline (t = minutes since 20 sep 00:00 hora Colombia; Ibagué: sunset ~17:55, sunrise ~05:45)
const nocheDe = t => { const h = (((t % 1440) + 1440) % 1440) / 60, ss = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  return Math.max(ss(17.6, 18.5, h), 1 - ss(5.3, 6.2, h)); };
const mixc = (a, b, f, al = 1) => `rgba(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(",")},${al})`;
let cieloEl = null, nocheAct = -1, flashT = null;
function estrellas(){
  const cv = document.createElement("canvas"); cv.width = 1600; cv.height = 700; const cx = cv.getContext("2d");
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 520; i++) { const x = rnd() * cv.width, y = Math.pow(rnd(), 1.4) * cv.height, r = rnd() < .93 ? .6 + rnd() * .7 : 1.3 + rnd() * .8;
    cx.globalAlpha = .35 + rnd() * .65; cx.fillStyle = rnd() < .15 ? "#ffe9c4" : "#ffffff"; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); }
  return cv.toDataURL();
}
function cielo(t){
  if (!cieloEl) {
    cieloEl = document.createElement("div"); cieloEl.className = "s3cielo";
    cieloEl.innerHTML = `<style>.s3cielo{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to top,#26344f 0%,#111a36 38%,#060b1a 75%);opacity:0;transition:opacity .6s}
.s3cielo .st{position:absolute;inset:0 0 35% 0;background:url(${estrellas()}) center top/cover;-webkit-mask:linear-gradient(to bottom,#000 55%,transparent);mask:linear-gradient(to bottom,#000 55%,transparent)}
.s3cielo .nb{position:absolute;inset:-10% -10% 30% -10%;background:radial-gradient(38% 22% at 22% 30%,#1a2238f2,transparent 70%),radial-gradient(30% 20% at 62% 18%,#1c2540e6,transparent 70%),radial-gradient(45% 26% at 85% 42%,#171f33f0,transparent 70%),radial-gradient(35% 18% at 45% 48%,#1b2337d9,transparent 70%);animation:s3nb 90s linear infinite alternate}
@keyframes s3nb{from{transform:translateX(-3%)}to{transform:translateX(3%)}}
.s3cielo .fl{position:absolute;inset:0;background:radial-gradient(60% 50% at 40% 30%,#dfe6ffcc,#9fb0e055 45%,transparent 75%);opacity:0}
.s3cielo .fl.on{animation:s3fl .7s ease-out}@keyframes s3fl{0%{opacity:.9}12%{opacity:.15}22%{opacity:.75}100%{opacity:0}}</style><div class="st"></div><div class="nb"></div><div class="fl"></div>`;
    C.el.prepend(cieloEl);
  }
  const n = Math.round(nocheDe(t) * 20) / 20;
  if (n !== nocheAct) { nocheAct = n;
    cieloEl.style.opacity = n; SimMapa.noche(n);
    C.el.style.background = mixc(DIA.hor, NOCHE.hor, n);   // = horizon: no dark strip between sky and terrain at steep tilts
    // the sky turns transparent at night so the stars behind the map show; terrain and its images keep their colours
    SimMapa.cielo({"sky-color":mixc(DIA.sky, NOCHE.sky, n, 1 - n), "horizon-color":mixc(DIA.hor, NOCHE.hor, n, 1 - .7 * n), "fog-color":mixc(DIA.fog, NOCHE.fog, n),
      "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.3 + .4 * n});
  }
  // storm: the colder the GOES-16 cloud tops over the upper basin, the more cloud covers the stars
  const g = C.goesFrame?.(t), frio = g && isFinite(g.c) ? Math.min(1, Math.max(0, (-g.c - 5) / 55)) : .3;
  cieloEl.querySelector(".nb").style.opacity = (.35 + .65 * frio).toFixed(2);
  cieloEl.querySelector(".st").style.opacity = (1 - .75 * frio).toFixed(2);
  // a flash of the night sky for lightning in the last 2 minutes of the timeline (GOES GLM)
  if (n > .3 && lastT != null && C.RAYOS?.f.some(([mm]) => t - mm >= 0 && t - mm < 2)) { const f = cieloEl.querySelector(".fl");
    if (!flashT || Date.now() - flashT > 900) { flashT = Date.now(); f.classList.remove("on"); void f.offsetWidth; f.classList.add("on"); } }
}

const POBLADOS = [["Ibagué", [-75.232, 4.438]], ["Juntas", [-75.3214, 4.556]], ["El Silencio", [-75.3301, 4.6004]], ["Villa Restrepo", [-75.3109, 4.5243]], ["Pastales", [-75.2993, 4.5098]], ["Llanitos", [-75.2865, 4.4903]], ["Cay", [-75.2585, 4.4681]]];
function capas(){
  const CU = C.CU;
  // microcuencas with tramo + area for the popups
  for (const f of CU.microcuencas.features) { f.properties.tr = tramo(f.properties.cod); f.properties.km2 = polys(f.geometry).reduce((s, p) => s + ringArea(p[0]), 0); }
  m.addSource("pomca", {type:"geojson", data:CU.pomca});
  m.addSource("mc", {type:"geojson", data:CU.microcuencas});
  m.addSource("dren", {type:"geojson", data:CU.drenajes});
  m.addSource("barrios", {type:"geojson", data:C.IBG.barrios});
  m.addSource("rayos", {type:"geojson", data:{type:"FeatureCollection", features:[]}});
  const g = C.GOES.bounds;   // [[S, W], [N, E]]
  m.addSource("goes", {type:"image", url:C.D + "goes/" + C.GOES.frames[0].t + ".png", coordinates:[[g[0][1], g[1][0]], [g[1][1], g[1][0]], [g[1][1], g[0][0]], [g[0][1], g[0][0]]]});
  const fill = ["match", ["get", "tr"], ...Object.entries(TRAMOS).flatMap(([k, v]) => [k, v.c]), "#999"];
  m.addLayer({id:"mc-f", type:"fill", source:"mc", paint:{"fill-color":fill, "fill-opacity":0.22}});
  m.addLayer({id:"mc-l", type:"line", source:"mc", paint:{"line-color":"#fff", "line-width":["interpolate", ["linear"], ["zoom"], 10, 0.6, 13, 1.6], "line-opacity":0.85}});
  m.addLayer({id:"barrios", type:"fill", source:"barrios", layout:{visibility:"none"}, paint:{"fill-color":"#ab47bc", "fill-opacity":0.55, "fill-outline-color":"#4a148c"}});
  m.addLayer({id:"goes", type:"raster", source:"goes", paint:{"raster-opacity":0.42, "raster-resampling":"linear", "raster-fade-duration":0}});
  m.addLayer({id:"pomca", type:"line", source:"pomca", paint:{"line-color":"#ffeb3b", "line-width":3, "line-dasharray":[3, 1.5]}});
  m.addLayer({id:"dren-2", type:"line", source:"dren", filter:["==", ["get", "o"], 2], layout:{"line-cap":"round", "line-join":"round"},
    paint:{"line-color":"#4fc3f7", "line-width":["interpolate", ["linear"], ["zoom"], 10, 0.6, 13, 1.6, 15, 2.5]}});
  m.addLayer({id:"dren-1", type:"line", source:"dren", filter:["all", ["==", ["get", "o"], 1], ["!=", ["get", "n"], "Río Combeima"]], layout:{"line-cap":"round", "line-join":"round"},
    paint:{"line-color":"#1e88e5", "line-width":["interpolate", ["linear"], ["zoom"], 10, 1.4, 13, 3, 15, 4.5]}});
  m.addLayer({id:"combeima-halo", type:"line", source:"dren", filter:["==", ["get", "n"], "Río Combeima"], layout:{"line-cap":"round", "line-join":"round"},
    paint:{"line-color":"#fff", "line-width":6, "line-opacity":0.8}});
  m.addLayer({id:"combeima", type:"line", source:"dren", filter:["==", ["get", "n"], "Río Combeima"], layout:{"line-cap":"round", "line-join":"round"},
    paint:{"line-color":"#0d47a1", "line-width":4}});
  m.addLayer({id:"rayos-g", type:"circle", source:"rayos", paint:{"circle-radius":11, "circle-color":"#fff59d", "circle-blur":1, "circle-opacity":["get", "op"], "circle-pitch-alignment":"viewport"}});
  m.addLayer({id:"rayos", type:"circle", source:"rayos", paint:{"circle-radius":3.2, "circle-color":"#ffeb3b", "circle-stroke-color":"#5d4037", "circle-stroke-width":0.8, "circle-opacity":["get", "op"], "circle-stroke-opacity":["get", "op"], "circle-pitch-alignment":"viewport"}});

  // popups
  const pop = (ll, h) => new maplibregl.Popup({closeButton:true, maxWidth:"280px"}).setLngLat(ll).setHTML(h).addTo(m);
  m.on("click", e => {
    const nu = NB?.toca(e.point), ho = NB?.cuadro(C.ms(C.t())), gh = ho ? `<br>GOES-16, ${C.esc(C.horaMs(ho.ms))}` : ""; if (nu) return pop([nu.lon, nu.lat], `<b>☁️ Tope de la nube: ${C.fmt(nu.km, 1)} km</b><br>sobre el nivel del mar${NB.texto(nu.lat, nu.lon)}${gh}`);
    const llu = NB?.texto(e.lngLat.lat, e.lngLat.lng) || "";
    const f = m.queryRenderedFeatures(e.point, {layers:["combeima", "dren-1", "dren-2", "barrios", "mc-f"]})[0]; if (!f) return llu ? pop(e.lngLat, `<b>Satélites de NOAA</b>${llu}${gh}`) : undefined;
    const p = f.properties;
    if (f.layer.id === "mc-f") pop(e.lngLat, `<b>${C.esc(p.n)}</b><br>Microcuenca ${C.esc(p.cod)} · ${C.fmt(p.km2, 1)} km²<br><span style="color:${TRAMOS[p.tr]?.c}">■</span> ${C.esc(TRAMOS[p.tr]?.n || "")}${llu}<div style="color:#666;font-size:12px">Cortolima, microcuencas SZH 1:25.000 (2022)</div>`);
    else if (f.layer.id === "barrios") pop(e.lngLat, `<b>🏘️ ${C.esc(p.n)}</b><br>Barrio nombrado en la prensa como afectado (Noticias RCN).`);
    else pop(e.lngLat, `<b>${C.esc(p.n || "Drenaje sin nombre")}</b><br>${p.n === "Río Combeima" ? "Cauce principal del río Combeima" : +p.o === 1 ? "Cauce principal de su microcuenca" : "Tributario"}${p.mc ? ` · microcuenca ${C.esc(p.mc)}` : ""}<div style="color:#666;font-size:12px">Cortolima, drenajes 1:25.000</div>`);
  });
  for (const id of ["mc-f", "dren-1", "dren-2", "combeima", "barrios"]) { m.on("mouseenter", id, () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", id, () => m.getCanvas().style.cursor = ""); }

  // microcuenca names: one label per name (largest piece), bigger ones always, the rest from zoom 12
  const vistos = new Map();
  for (const f of CU.microcuencas.features) { const n = f.properties.n.replace(/^Rio /, "Río "); if (/^Río Combeima$/.test(n)) continue;
    const a = f.properties.km2; if (!vistos.has(n) || vistos.get(n).a < a) vistos.set(n, {a, f}); }
  for (const [n, {a, f}] of vistos) {
    const d = document.createElement("div"); d.className = "s3lab" + (a >= 8 ? " big" : ""); d.textContent = n.replace(/^Quebrada /, "Q. ");
    lab.push({a, mk:new maplibregl.Marker({element:d, anchor:"center"}).setLngLat(etiquetaPt(f.geometry)).addTo(m)}); SimMapa.marca(lab.at(-1).mk);
  }
  const zl = () => { const z = m.getZoom(); for (const l of lab) l.mk.getElement().style.display = l.a >= 8 || z >= 12.2 ? "" : "none"; };
  m.on("zoomend", zl); zl();
  // places for orientation (OpenStreetMap nodes, data/analisis/osm.json)
  for (const [n, ll] of POBLADOS) {
    const d = document.createElement("div"); d.className = "s3pl"; d.textContent = n; SimMapa.marca(new maplibregl.Marker({element:d, anchor:"bottom", offset:[0, -15]}).setLngLat(ll).addTo(m)); }

  // stations (the Montezuma level goes beside its point: siren 3 is on it)
  for (const c of new Set([...Object.keys(C.IDEAM.vars.lluvia), ...Object.keys(C.IDEAM.vars.nivel)])) {
    const e = C.IDEAM.est[c]; if (!e?.lat || e.lon < -75.6 || e.lon > -74.9 || e.lat < 4.2 || e.lat > 4.75) continue;
    const d = document.createElement("div"); d.className = "s3st"; d.title = C.nombre(c);
    d.onclick = ev => { ev.stopPropagation(); pop([e.lon, e.lat], C.popup(c)); };
    marks[c] = SimMapa.marca(new maplibregl.Marker({element:d, anchor:"center", offset:c === "21217180" ? [58, 0] : [0, 0]}).setLngLat([e.lon, e.lat]).addTo(m));
  }
}

// 📢 sirens (sirenas.js); the page makes them sound, here they are only placed
let sir = [];
function sirenas(){
  sir = Sirenas.lista.map((s, i) => { const d = Sirenas.icono(s, i); d.classList.toggle("rotulada", POBLADOS.some(p => p[0] === s.n));   // the village is already written there
    d.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"260px"}).setLngLat([s.lon, s.lat]).setHTML(C.sirena(s)).addTo(m); };
    return SimMapa.marca(new maplibregl.Marker({element:d, anchor:"center"}).setLngLat([s.lon, s.lat]).addTo(m)); });
  const nm = () => C.el.classList.toggle("sin-nombres", m.getZoom() < 10.8); m.on("zoomend", nm); nm();
}

// 📷 photos and videos (medios-sim.js): which ones are already there is decided by Medios.hora
let med = [];
function medios(){ med = Medios.lista.map(x => SimMapa.marca(new maplibregl.Marker({element:Medios.icono(x), anchor:"bottom"}).setLngLat([x.lon, x.lat]).addTo(m))); Medios.hora(C.t(), false); }

function pintar(t){
  if (!ready) return;
  lastT = t;
  cielo(t);
  const cap = C.capas();
  // GOES
  const g = C.goesFrame(t);
  if (cap.goes && g) { const url = C.D + "goes/" + g.t + ".png"; if (url !== lastGoes) { const b = C.GOES.bounds;
      m.getSource("goes").updateImage({url, coordinates:[[b[0][1], b[1][0]], [b[1][1], b[1][0]], [b[1][1], b[0][0]], [b[0][1], b[0][0]]]}); lastGoes = url; }
    m.setLayoutProperty("goes", "visibility", "visible"); }
  else m.setLayoutProperty("goes", "visibility", "none");
  if (NB) { if (cap.nubes !== NB.on.nubes) NB.ver({nubes:cap.nubes}); NB.hora(C.ms(t), C.andando()); }
  // río Combeima: alert colour + width with the Montezuma level
  const v = C.nivelAt("21217180", t), a = C.nivelAlerta(v, C.UMB["21217180"]);
  const col = {verde:"#0d47a1", amarilla:"#fdd835", naranja:"#fb8c00", roja:"#e53935"}[a];
  m.setPaintProperty("combeima", "line-color", col);
  const w = 3 + Math.max(0, (v ?? 0.5) - 0.4) * 2.5;
  m.setPaintProperty("combeima", "line-width", ["interpolate", ["linear"], ["zoom"], 10, w, 14, w * 2]);
  m.setPaintProperty("combeima-halo", "line-width", ["interpolate", ["linear"], ["zoom"], 10, w + 3, 14, w * 2 + 4]);
  // lightning of the last 30 min (fading)
  const fs = [];
  if (cap.rayos) for (const [mm, la, lo] of C.RAYOS.f) { const age = t - mm; if (age >= 0 && age < 30 && SimMapa.visible(lo, la)) fs.push({type:"Feature", properties:{op:1 - age / 36}, geometry:{type:"Point", coordinates:[lo, la]}}); }
  m.getSource("rayos").setData({type:"FeatureCollection", features:fs});
  // barrios once the river is out of its bed
  m.setLayoutProperty("barrios", "visibility", cap.barrios && t >= 4620 ? "visible" : "none");
  for (const k of sir) k.getElement().style.display = cap.sirenas ? "" : "none";
  C.el.classList.toggle("sin-medios", !cap.medios);
  // stations
  for (const [c, mk] of Object.entries(marks)) {
    const el = mk.getElement(), h = [];
    if (C.IDEAM.vars.lluvia[c] && cap.lluvia) { const mm = C.lluvia(c, t, C.win()), sz = Math.round(Math.min(40, 16 + Math.sqrt(mm) * 3)), muerta = c === "21215180";
      h.push(`<div class="lluv" style="width:${sz}px;height:${sz}px;background:${muerta ? "#bdbdbd" : C.colLluvia(mm)}">${muerta ? "×" : mm >= 0.5 ? C.fmt(mm, mm >= 10 ? 0 : 1) : ""}</div>`); }
    if (C.IDEAM.vars.nivel[c] && cap.nivel) { const nv = C.nivelAt(c, t); h.push(`<span class="niv ${C.UMB[c] ? C.nivelAlerta(nv, C.UMB[c]) : ""}" style="transform:none">🌊 ${nv == null ? "—" : C.fmt(nv, 2) + " m"}</span>`); }
    const x = h.join(""); if (mk.dibujo !== x) { mk.dibujo = x; el.innerHTML = x; el.style.display = x ? "" : "none"; }
  }
}

function panel(el){
  const tr = Object.values(TRAMOS).map(v => `<div><span class="sw" style="background:${v.c}"></span>${v.n}</div>`).join("");
  el.insertAdjacentHTML("beforeend", `<div class="s3ui">
    <div class="s3vis" data-caja="vista"><button type="button" class="cjt">Vista</button><button data-v="canon">Cañón</button><button data-v="alta">Cuenca alta</button><button data-v="ciudad">Ibagué</button><button data-v="arriba">Desde arriba</button><button data-v="nubes">☁️ Nubes</button><button data-v="sirenas">📢 Sirenas</button></div>
    <div class="s3vis" data-caja="fondo"><button type="button" class="cjt">Fondo</button><button data-b="sat" class="on">Satélite</button><button data-b="osm">Mapa</button></div>
    <div class="s3ley" data-caja="conv"><button type="button" class="cjt">Convenciones</button>
      <div><span class="ln" style="border-top:3px dashed #ffeb3b"></span>POMCA río Coello (límite oficial, Cortolima)</div>
      ${tr}
      <div><span class="ln" style="border-top:5px solid #0d47a1"></span>Río Combeima (color = alerta en Montezuma)</div>
      <div><span class="ln" style="border-top:3px solid #1e88e5"></span>Quebrada principal de cada microcuenca</div>
      <div><span class="ln" style="border-top:1.5px solid #4fc3f7"></span>Tributarios (1:25.000)</div>
      <div><span class="sw" style="background:#ffeb3b;border-radius:50%"></span>Rayo (GOES GLM, últimos 30 min)</div>
      <div>📷 Foto o video tomado en ese lugar; aparece a su hora</div>
      <div>📢 Sirenas del cañón. En rojo y con ondas = activadas</div>
      <div>☁️ Nubes en 3D: altura del tope, NOAA GOES-16. Se ocultan al acercar el mapa; use la vista ☁️ Nubes. Toque una nube para ver su altura.</div>
      <div>🌧️ Gotas: lluvia que estima la NOAA con GOES-16. Las gotas son una representación gráfica.</div>
      <div class="s3n">El relieve está a su altura real. Arrastre para mover; clic derecho o dos dedos para girar e inclinar. Toque una quebrada o microcuenca para ver su nombre.</div>
    </div></div>`);
  el.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { ponCine(false); el.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("on", x === b)); SimNubes.vista(b.dataset.v === "nubes"); m.flyTo({...vista(b.dataset.v), duration:2200, essential:true}); });
  el.querySelectorAll("[data-b]").forEach(b => b.onclick = () => { base = b.dataset.b; el.querySelectorAll("[data-b]").forEach(x => x.classList.toggle("on", x === b));
    m.setLayoutProperty("sat", "visibility", base === "sat" ? "visible" : "none"); m.setLayoutProperty("osm", "visibility", base === "osm" ? "visible" : "none"); });
}

// everything the first view needs from the network, asked for together as soon as the page opens, and not one thing after the other
let PREVIO = null;
const previo = D => PREVIO ||= (SimMapa.relieve(D), Promise.all([SimMapa.foto([[7, [-79, 0, -71, 8]], [11, [-75.7, 4.15, -74.85, 4.85], 7], [MOVIL() ? 12 : 13, [-75.39, 4.38, -75.17, 4.65], 9.5]]), fetch(D + "corte.json").then(r => r.json()), loadML(),
  SimNubes.cargar(D).catch(e => { console.warn("Nubes", e); return null; })]).catch(e => { PREVIO = null; throw e; }));

window.Sim3D = {
  adelantar:D => { previo(D).catch(() => {}); },
  tapa:() => ready && !C.el.hidden && C.el.style.opacity === "1",   // the flat map is fully hidden behind
  get nubes(){ return NB; },
  abierto:() => !!m && !C.el.hidden,
  async abrir(ctx){
    C = ctx; C.el.hidden = false;
    if (m) { m.resize(); pintar(C.t()); return; }
    C.el.style.opacity = 0;   // stays behind the 2D map until its first view is complete
    const [laminas, corte, , nub] = await previo(C.D);
    m = Memoria3D.crear({container:C.el, style:estilo(), ...vista(plano = planoDe(C.t())), maxPitch:80, attributionControl:{compact:true}, fadeDuration:0});
    C.el.style.background = "#e8eef5";   // = horizon colour: at steep tilts MapLibre leaves a thin strip unpainted between sky and fog
    window.sim3d = m;   // tests / console
    m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right");
    m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
    panel(C.el);
    for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent && cine) ponCine(false); });
    if (typeof CapasTablero !== "undefined") CapasTablero.ml(m, C.el, {clave:"combeima3d", sin:CapasTablero.DE_AHORA, estilo:"right:54px;top:10px", tocar:false});
    await SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", pintura:FOTO});
    capas(); sirenas(); medios(); for (const id of ["corte-l", "corte"]) m.moveLayer(id, "rayos-g");   // the cut goes over everything draped on the relief
    if (nub) { NB = nub; NB.poner(m, {antes:"pomca", lejos:9.8, cerca:11.4, falla:C.sinNubes}); NB.opacidad(C.densidad()); NB.ver({nubes:C.capas().nubes}); } else C.sinNubes();
    SimMapa.alCambiar(() => pintar(C.t())); ready = true; pintar(C.t()); SimMapa.poner(SimMapa.pedido(false)); if (SimMapa.suelto) ponCine(false);
    await SimMapa.quieto(8000, ["sat"]); await SimMapa.quieto(1200); await SimMapa.dibujado(); const cr = C.el.querySelector(".maplibregl-ctrl-attrib"); cr?.classList.remove("maplibregl-compact-show"); cr?.removeAttribute("open"); C.el.style.opacity = 1; setTimeout(() => SimMapa.adelantar(Object.keys(VISTAS).map(vista)), 3000);
  },
  render(t){ if (m && !C.el.hidden) pintar(t); },
  camara, encuadrar,
  cine(v){ if (v !== undefined && C) { ponCine(v); if (v && !C.andando()) encuadrar(1500); } return cine; },
  cerrar(){ if (C) C.el.hidden = true; }
};
})();
