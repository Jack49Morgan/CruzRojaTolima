// 🏙️ Edificaciones en 3D for the main map (index.html): a MapLibre view of the area the Leaflet map shows, with the
// terrain and every building raised to its height. Opens over the page; "← Volver al mapa" closes it.
// Buildings: footprints of the Análisis tool (data/analisis/edif: Google Open Buildings + Microsoft/OSM via Overture),
// height estimated from the roof area; where OpenStreetMap has the real height or the number of floors
// (data/edif3d/alturas.json, tools/edif3d_alturas.py) that building is drawn with it instead. In Ibagué, the Alcaldía's
// Observatorio Catastral (mivuc.js) gives every floor of every construction: drawn as 3 m slabs (🏛️ Catastro button).
// MapLibre (vendor/) is loaded only the first time the view opens, so the dashboard stays light.
// 🏠 Edificaciones (one button, Jack 2026-12-14): a menu with the two sources, each on or off (🏛️ catastro de Ibagué, and Google,
// Microsoft and OpenStreetMap footprints), and ✂️ the area: everything the 3D map shows (buildings load as the map moves, not only
// the 2D view it opened with) or only one municipio, vereda, barrio of Ibagué or the Análisis area (faster, and its edge is drawn
// with a red tint inside). Used by Planificación and Análisis.
(function(){
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  const OSM_A = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">colaboradores de OpenStreetMap</a>';
  const BASES = [
    {id:"osm", n:"Calles (OSM)", t:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", a:OSM_A, z:19},
    {id:"sat", n:"Satélite", t:ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", a:"Imagen: Esri, Maxar", z:19},
    // 📷 Satélite + ortofoto urbana 2025 de la Alcaldía de Ibagué encima (mivuc.js; la rural no tiene CORS y no puede ir en 3D)
    {id:"ibg", n:"Ortofoto Ibagué", t:ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", a:"Imagen: Esri, Maxar", z:19, orto:true},
    {id:"claro", n:"Claro (póster)", t:ESRI + "Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:16},
    {id:"topo", n:"Topográfico", t:ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", a:"Mapa base: Esri", z:19},
    // the IGAC's own maps that come as images (mapas-igac.js); its vector topographic map is only in 2D
    ...(typeof MapasIGAC === "undefined" ? [] : ["igach", "igacs"].map(k => { const q = MapasIGAC.de(k); return {id:k, n:q.corto, t:q.t, a:MapasIGAC.ATTR, z:q.z}; })),
  ];
  // relief: relieve.js (best DEM available at each place), up to the finest level it has
  const TERRAIN = () => Relieve.fuente(Relieve.zmax());
  const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl";
  const MAX_TILES = 36, MAX_FEATS = matchMedia("(pointer:coarse)").matches ? 45000 : 90000;
  // same estimate as Análisis (Google publishes no heights): 3 to 10 m from the roof area
  const altura = a => a < 40 ? 3 : a < 120 ? 4.5 : a < 400 ? 7 : 10;
  // colour by height, warm "poster" ramp
  const RAMP = [[3, "#f3dcae"], [6, "#eeb48b"], [10, "#e3866a"], [18, "#c85a5e"], [30, "#9b3b63"], [50, "#5e2a5c"]];
  const fmt = n => Math.round(n).toLocaleString("es-CO");
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));

  // relief always at true height, 1× (Jack 2026-12-20: no exaggeration slider)
  const EXAG = 1;
  let mlP = null, dataP = null, m = null, sol3 = null, humo = null, cuen = null, tab = null, el = null, base = "osm", pending = null, verEdif = true, leyCerrada = false, VB = null, carga = 0;
  // sources on/off, remembered on this device: 🏛️ pisos reales del Observatorio Catastral (mivuc.js) and 🏠 Google/Microsoft/OSM
  const SRC = {cat:true, huellas:true};
  try { const g = JSON.parse(localStorage.getItem("satTolima.edif3d.src") || "null"); if (g) Object.assign(SRC, g); else if (localStorage.getItem("satTolima.cat3d") === "0") SRC.cat = false; } catch (e) {}
  const guardarSrc = () => { try { localStorage.setItem("satTolima.edif3d.src", JSON.stringify(SRC)); } catch (e) {} };
  // ✂️ area: null = everything in view; else {polys:[[[lat,lon]…]…], label, test(lat, lon), box, k (an|m|v|b|c)}
  let REC = null, OPTS = {};
  const tiles = new Map();
  const loadML = () => mlP ||= new Promise((ok, ko) => {
    if (window.maplibregl) return ok();
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
    const s = document.createElement("script"); s.src = ML + ".js"; s.onload = ok; s.onerror = () => { mlP = null; ko(new Error("No se pudo cargar MapLibre")); }; document.head.appendChild(s); });
  const getJSON = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ": " + r.status); return r.json(); };
  // known heights: polygons [[lon,lat]…] with their bbox, plus the list of Análisis tiles that exist
  const known = () => dataP ||= getJSON("data/edif3d/alturas.json").then(d => ({fuente:d.fuente, tes:new Set(d.teselas || []),
    b:d.b.map(r => { let x = r[2], y = r[3]; const ring = [[x / 1e6, y / 1e6]];
      for (let k = 4; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; ring.push([x / 1e6, y / 1e6]); }
      let w = 180, e = -180, s = 90, n = -90; for (const [a, o] of ring) { if (a < w) w = a; if (a > e) e = a; if (o < s) s = o; if (o > n) n = o; }
      return {h:r[0] / 10, real:r[1] === 1, ring, w, e, s, n}; })})).catch(e => { dataP = null; throw e; });
  const tile = key => { if (!tiles.has(key)) tiles.set(key, getJSON(`data/analisis/edif/${key}.json`).then(d => { const [i, j] = key.split("_").map(Number);
    return d.b.map(b => ({lat:(i * 50000 + b[0]) / 1e6, lon:(j * 50000 + b[1]) / 1e6, a:b[2], r:b[6]})); }).catch(() => { tiles.delete(key); return []; }));
    return tiles.get(key); };
  const ringOf = b => { const out = []; let x = Math.round(b.lon * 1e6), y = Math.round(b.lat * 1e6);
    for (let k = 0; k < b.r.length; k += 2) { x += b.r[k]; y += b.r[k + 1]; out.push([x / 1e6, y / 1e6]); } out.push(out[0]); return out; };
  const inside = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };

  // base map: while a tile loads, the ground shows a colour close to the map (not white), and tiles appear without the fade
  const FONDO = {osm:"#eae6dd", sat:"#4b5442", ibg:"#4b5442", claro:"#e8e8e6", topo:"#e9e7dc", igach:"#4b5442", igacs:"#4b5442"};
  const baseSrc = st => ({type:"raster", tiles:[st.t], tileSize:256, attribution:st.a, maxzoom:st.z});
  const baseLyr = st => ({id:"base", type:"raster", source:"base", paint:{"raster-fade-duration":0, ...(st.id === "claro" ? {"raster-saturation":-.4, "raster-brightness-min":.08} : {})}});
  const hayOrto = st => st.orto && typeof MIVUC !== "undefined" && !!MIVUC.ortoML;
  const ortoLyr = () => ({id:"orto", type:"raster", source:"orto", paint:{"raster-fade-duration":0}});
  function styleObj(){ const st = BASES.find(x => x.id === base) || BASES[0], o = hayOrto(st);
    return {version:8, sources:{base:baseSrc(st), ...(o ? {orto:MIVUC.ortoML()} : {})},
      layers:[{id:"fondo", type:"background", paint:{"background-color":FONDO[st.id] || "#eae6dd"}}, baseLyr(st), ...(o ? [ortoLyr()] : [])]}; }
  let FC = {type:"FeatureCollection", features:[]};
  // extra (Planificación): what the 2D map has drawn: {titulo, feats: GeoJSON, marks: [{ll, html, cls, w, h, ax, ay, title, z}], imgs: [{url, op, c}], ley: [...]}
  let X = null, mks = [];
  const NOFEATS = {type:"FeatureCollection", features:[]};
  function extras(){
    for (const id of ["ov-pt", "ov-dash", "ov-line", "ov-fill"]) if (m.getLayer(id)) m.removeLayer(id);
    for (let i = 0; m.getLayer("ov-img" + i); i++) { m.removeLayer("ov-img" + i); m.removeSource("ov-img" + i); }
    for (let i = 0; m.getLayer("ov-tl" + i); i++) { m.removeLayer("ov-tl" + i); m.removeSource("ov-tl" + i); }
    if (m.getSource("ov")) m.getSource("ov").setData(X?.feats || NOFEATS); else m.addSource("ov", {type:"geojson", data:X?.feats || NOFEATS});
    if (!X) return;
    const first = m.getLayer("edif") ? "edif" : undefined;
    (X.imgs || []).forEach((g, i) => { m.addSource("ov-img" + i, {type:"image", url:g.url, coordinates:g.c});
      m.addLayer({id:"ov-img" + i, type:"raster", source:"ov-img" + i, paint:{"raster-opacity":g.op, "raster-fade-duration":0}}, first); });
    // tiled layers of the 2D map (Planificación: GWIS FWI / DC / BUI), draped on the relief under the drawn elements
    if (X.tiles?.some(t => t.url.startsWith("gwisrecol:"))) window.VientoTerreno?.protocolo3D?.();
    (X.tiles || []).forEach((t, i) => { m.addSource("ov-tl" + i, {type:"raster", tiles:[t.url], tileSize:256, attribution:t.attr || ""});
      m.addLayer({id:"ov-tl" + i, type:"raster", source:"ov-tl" + i, paint:{"raster-opacity":t.op ?? .6, "raster-fade-duration":0}}, first); });
    m.addLayer({id:"ov-fill", type:"fill", source:"ov", filter:["all", ["==", ["get", "k"], "pg"], [">", ["get", "fo"], 0]],
      paint:{"fill-color":["get", "fill"], "fill-opacity":["get", "fo"]}}, first);
    const lp = {"line-color":["get", "color"], "line-width":["get", "width"], "line-opacity":["get", "opacity"]};
    const lineas = ["any", ["==", ["get", "k"], "ln"], ["==", ["get", "k"], "pg"]];
    m.addLayer({id:"ov-line", type:"line", source:"ov", filter:["all", lineas, ["==", ["get", "dash"], 0]], layout:{"line-cap":"round", "line-join":"round"}, paint:lp});
    m.addLayer({id:"ov-dash", type:"line", source:"ov", filter:["all", lineas, ["==", ["get", "dash"], 1]], paint:{...lp, "line-dasharray":[2, 1.5]}});
    m.addLayer({id:"ov-pt", type:"circle", source:"ov", filter:["==", ["get", "k"], "pt"],
      paint:{"circle-radius":["get", "r"], "circle-color":["get", "fill"], "circle-opacity":["get", "fo"], "circle-stroke-color":["get", "color"], "circle-stroke-width":["get", "width"]}});
  }
  function marcadores(){
    mks.forEach(k => k.remove()); mks = [];
    if (!X) return;
    for (const k of [...X.marks].sort((a, b) => a.z - b.z)) {
      const d = document.createElement("div"); d.className = "e3mk " + k.cls; d.style.cssText = `width:${k.w}px;height:${k.h}px`; d.innerHTML = k.html;
      if (k.title) d.title = String(k.title).replace(/<[^>]+>/g, "");
      mks.push(new maplibregl.Marker({element:d, anchor:"top-left", offset:[-k.ax, -k.ay]}).setLngLat([k.ll[1], k.ll[0]]).addTo(m)); }
    // the relief arrives after the markers: put them back on the ground once it has loaded
    const reubicar = () => mks.forEach(k => k.setLngLat(k.getLngLat()));
    m.once("idle", reubicar); setTimeout(reubicar, 4000);
  }
  function leyenda(){
    const box = el.querySelector(".e3p"); box.hidden = !X || !X.ley?.length; if (box.hidden) return;
    const sw = it => it.sym ? `<span class="e3s">${it.sym}</span>`
      : it.line ? `<span class="e3s"><i style="display:block;width:26px;border-top:${Math.max(2, Math.min(it.w || 3, 6))}px ${it.d ? "dashed" : "solid"} ${it.c}"></i></span>`
      : `<span class="e3s"><i style="display:block;width:22px;height:14px;border:2px ${it.d ? "dashed" : "solid"} ${it.c};background:${it.c}${Math.round((it.f ?? .25) * 255).toString(16).padStart(2, "0")}"></i></span>`;
    box.innerHTML = `<b class="e3pt">Convenciones <span>▾</span></b><div class="e3pl">${X.ley.map(it => `<div class="e3r">${sw(it)}<span>${esc(it.n)}</span></div>`).join("")}</div>`;
    box.querySelector(".e3pt").onclick = () => { box.classList.toggle("min"); box.querySelector(".e3pt span").textContent = box.classList.contains("min") ? "▸" : "▾"; };
    if (innerWidth < 600) box.classList.add("min"), box.querySelector(".e3pt span").textContent = "▸";
  }
  function layers(){ if (!m.isStyleLoaded()) return m.once("idle", layers);
    if (!m.getSource("dem")) { m.addSource("dem", TERRAIN()); m.setTerrain({source:"dem", exaggeration:(typeof Modelo3D !== "undefined" && m && Modelo3D.activo(m)) ? 1 : EXAG}); }
    if (!m.getSource("hs")) { m.addSource("hs", TERRAIN()); m.addLayer({id:"hs", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.3, "hillshade-shadow-color":"#3a2f26"}}); }
    if (!m.getSource("edif")) m.addSource("edif", {type:"geojson", data:FC});
    if (!m.getLayer("edif")) m.addLayer({id:"edif", type:"fill-extrusion", source:"edif", paint:{
      "fill-extrusion-color":["interpolate", ["linear"], ["get", "h"], ...RAMP.flat()],
      "fill-extrusion-height":["get", "h"], "fill-extrusion-base":["coalesce", ["get", "base"], 0], "fill-extrusion-opacity":.95, "fill-extrusion-vertical-gradient":true}});
    m.setLayoutProperty("edif", "visibility", verEdif && !modelo() ? "visible" : "none");
    recorteCapas(); extras(); cuen?.refresh(); tab?.refresh(); }
  // 🏠 buildings on/off, their legend box closed/open, ⬆ back to north
  function pintarEdif(){
    verEdif = SRC.cat || SRC.huellas;
    el.querySelector(".e3ed").classList.toggle("on", verEdif);
    el.querySelector(".e3l").hidden = !verEdif || leyCerrada;
    el.querySelector(".e3lo").hidden = !verEdif || !leyCerrada;
    if (m?.getLayer("edif")) m.setLayoutProperty("edif", "visibility", verEdif && !modelo() ? "visible" : "none"); sol3?.refresh(); }
  // 🛩️ the Alcaldía's photographic 3D model of Ibagué (modelo3d.js) inside this view; the estimated/catastro blocks hide while it shows
  const modelo = () => typeof Modelo3D !== "undefined" && !!m && Modelo3D.activo(m);
  function relModelo(on){ if (!on && m?.getTerrain()) m.setTerrain({...m.getTerrain(), exaggeration:EXAG}); }
  async function toggleModelo(){
    const b = el.querySelector(".e3m3d"), note = el.querySelector(".e3n");
    if (modelo()) { Modelo3D.apagar(m); b.classList.remove("on"); pintarEdif(); relModelo(false); return; }
    b.disabled = true; b.classList.add("on");
    try { await Modelo3D.encender(m, {onEstado:t => { note.textContent = t; }}); pintarEdif(); relModelo(true); }
    catch (e) { b.classList.remove("on"); note.textContent = "🛩️ No se pudo cargar el modelo 3D: " + e.message; }
    b.disabled = false; }
  // change only the base tiles: relief, buildings and the plan's layers stay loaded
  function setBase(id){ base = id; try { localStorage.setItem("satTolima.base3d", id); } catch (e) {}
    el.querySelectorAll(".e3b button").forEach(b => b.classList.toggle("on", b.dataset.b === id));
    const st = BASES.find(x => x.id === id) || BASES[0];
    if (!m.isStyleLoaded() || !m.getLayer("fondo")) { m.setStyle(styleObj()); m.once("styledata", layers); return; }
    if (m.getLayer("orto")) { m.removeLayer("orto"); m.removeSource("orto"); }
    m.removeLayer("base"); m.removeSource("base"); m.addSource("base", baseSrc(st));
    m.addLayer(baseLyr(st), m.getStyle().layers[1]?.id);
    if (hayOrto(st)) { m.addSource("orto", MIVUC.ortoML()); m.addLayer(ortoLyr(), m.getStyle().layers[2]?.id); }
    m.setPaintProperty("fondo", "background-color", FONDO[st.id] || "#eae6dd"); }

  function build(){
    el = document.createElement("div"); el.id = "edif3d"; el.hidden = true;
    el.innerHTML = `<style>
#edif3d{position:fixed;inset:0;z-index:3000;background:#e9e4da;display:flex;flex-direction:column;font:14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#edif3d .e3t{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;padding-top:max(8px,env(safe-area-inset-top));background:#0b2a5b;color:#fff}
#edif3d .e3t b{font-size:15px;margin-right:auto}
#edif3d button{font:600 13px inherit;border-radius:8px;border:1px solid #ffffff55;background:#ffffff18;color:#fff;padding:6px 10px;cursor:pointer}
#edif3d .e3o button.e3m3d.on{background:#9fe3ff;color:#06263f;border-color:#9fe3ff}
#edif3d .e3x{background:#fff;color:#0b2a5b;border-color:#fff}
#edif3d .e3b{display:flex;gap:4px;flex-wrap:wrap}#edif3d .e3b button.on{background:#fff;color:#0b2a5b}
#edif3d .e3m{flex:1;min-height:0;position:relative}
#edif3d .e3l{position:absolute;left:10px;bottom:28px;z-index:2;background:#fffffff0;border-radius:10px;padding:8px 10px;box-shadow:0 2px 10px #0003;max-width:min(330px,calc(100% - 20px));color:#17221f;font-size:12px}
#edif3d .e3g{height:10px;border-radius:5px;margin:4px 0 2px;background:linear-gradient(90deg,${RAMP.map(r => r[1]).join(",")})}
#edif3d .e3k{display:flex;justify-content:space-between;color:#555}#edif3d .e3n{color:#555;margin-top:4px;line-height:1.35}
#edif3d .e3p{position:absolute;left:10px;top:10px;z-index:2;background:#fffffff0;border-radius:10px;padding:8px 10px;box-shadow:0 2px 10px #0003;max-width:min(300px,calc(100% - 70px));max-height:calc(100% - 190px);overflow:auto;color:#17221f;font-size:12px}
#edif3d .e3pt{display:flex;justify-content:space-between;gap:10px;cursor:pointer}#edif3d .e3p.min .e3pl{display:none}
#edif3d .e3r{display:flex;align-items:center;gap:7px;margin-top:5px;line-height:1.2}#edif3d .e3s{flex:0 0 30px;display:grid;place-items:center;min-height:22px}
#edif3d .e3s svg{max-width:30px;max-height:30px}
#edif3d .e3o{display:flex;gap:4px}#edif3d .e3o button.on{background:#fff;color:#0b2a5b}
#edif3d .e3l{padding-right:28px}#edif3d .e3lx{position:absolute;right:6px;top:4px;border:0;background:none;color:#555;font-size:16px;padding:2px 6px}
#edif3d .e3lo{position:absolute;left:10px;bottom:28px;z-index:2;background:#fffffff0;color:#17221f;border:0;box-shadow:0 2px 10px #0003}
#edif3d .e3h{position:absolute;right:10px;bottom:28px;z-index:2;background:#0b2a5bdd;color:#fff;border-radius:8px;padding:5px 8px;font-size:12px}
#edif3d .e3ep{position:absolute;right:52px;top:10px;z-index:4;width:min(320px,calc(100% - 20px));max-height:calc(100% - 60px);overflow:auto;background:#fffffff5;color:#17221f;border-radius:12px;padding:10px 12px;box-shadow:0 4px 18px #0004;font-size:13px;display:grid;gap:8px}
#edif3d .e3ep label{display:grid;grid-template-columns:auto 1fr;gap:1px 8px;align-items:start;cursor:pointer;line-height:1.25}
#edif3d .e3ep label small{grid-column:2;color:#5f6c78;font-size:11.5px}#edif3d .e3ep input[type=checkbox]{width:18px;height:18px;margin:1px 0 0}
#edif3d .e3ep label.off{opacity:.5}#edif3d .e3ep select{font:inherit;padding:6px;border-radius:8px;border:1px solid #c9d1d8;background:#fff;color:#17221f;width:100%}
#edif3d .e3ep .e3eh{display:flex;justify-content:space-between;align-items:center}#edif3d .e3ep .e3eh button{background:none;border:0;color:#555;font-size:18px;padding:0 4px}
#edif3d .e3ep .e3es{font-size:11.5px;color:#5f6c78;line-height:1.35}
#edif3d .e3o button.e3hum.on{background:#ffb27a;color:#3b1600;border-color:#ffb27a}#edif3d .e3o button.e3hum.hay:not(.on){border-color:#ff9a4d;box-shadow:0 0 0 1px #ff9a4d}
#edif3d .humo-on .e3h{display:none}@media (max-width:600px){#edif3d .humo-on .e3p,#edif3d .humo-on .e3l,#edif3d .humo-on .e3lo{display:none}}
#edif3d .e3o button.e3cu.on{background:#9fdcff;color:#062a52;border-color:#9fdcff}
#edif3d .e3o button.e3sol.on{background:#ffd27a;color:#3b2500;border-color:#ffd27a}
#edif3d .sol-on .e3h{display:none}
@media (max-width:1000px){#edif3d .sol-on .e3l,#edif3d .sol-on .e3lo{display:none}}
@media (max-width:600px){#edif3d .e3ep{right:10px;left:10px;width:auto;top:8px;max-height:62%}#edif3d .e3ep .e3es{display:none}#edif3d .e3h{display:none}#edif3d .e3b{flex-wrap:nowrap;overflow-x:auto;width:100%;scrollbar-width:none}#edif3d .e3b button{white-space:nowrap}#edif3d .e3l{font-size:11px;padding:6px 8px}}
</style>
<div class="e3t"><button type="button" class="e3x">← Volver al mapa</button><b>🏙️ Edificaciones en 3D</b><span class="e3o"><button type="button" class="e3ed on" title="Edificaciones: catastro de Ibagué y Google/OpenStreetMap (prender o apagar cada una) y el área a cargar">🏠 Edificaciones ▾</button><button type="button" class="e3m3d" hidden title="Modelo 3D fotográfico de Ibagué 2025 de la Alcaldía (MIVUC, Falcon Precision) en esta misma vista, en lugar de los bloques de edificaciones">🛩️ Modelo 3D</button><button type="button" class="e3hum" title="Humo de un incendio forestal: hacia dónde y a qué altura va con el viento pronosticado, y dónde llega al suelo (orientativo)">💨 Humo</button><button type="button" class="e3cu" title="Cuencas oficiales de Cortolima: límites de los POMCA, microcuencas y quebradas (1:25.000)">🏞️ Cuencas</button><button type="button" class="e3sol" title="Luz del sol a cualquier fecha y hora: sombras de edificaciones y montañas, amanecer y atardecer">☀️ Sol</button><button type="button" class="e3no" title="Girar el mapa para que el norte quede arriba">⬆ Norte</button><button type="button" class="e3cap" title="Guardar una imagen de esta vista con el emblema de la Cruz Roja Seccional Tolima">📷 Imagen</button><button type="button" class="e3gif" title="GIF animado: la cámara da una vuelta completa alrededor del centro de la vista (para enviar por WhatsApp)">🎞️ GIF</button></span><span class="e3b">${BASES.map(b => `<button type="button" data-b="${b.id}">${esc(b.n)}</button>`).join("")}</span></div>
<div class="e3m"><div id="edif3dmap" style="position:absolute;inset:0"></div><div class="e3p" hidden></div><div class="e3ep" hidden></div>
<button type="button" class="e3lo" hidden>🏠 Altura de las edificaciones</button><div class="e3l"><button type="button" class="e3lx" title="Cerrar">✕</button><b>Altura de las edificaciones</b><div class="e3g"></div><div class="e3k">${RAMP.map(r => `<span>${r[0]}${r === RAMP[RAMP.length - 1] ? "+" : ""} m</span>`).join("")}</div><div class="e3n">Cargando…</div></div>
<div class="e3h">Girar e inclinar: clic derecho y arrastrar · en celular, dos dedos</div></div>`;
    document.body.appendChild(el);
    el.querySelector(".e3x").onclick = close;
    el.querySelector(".e3ed").onclick = () => { const p = el.querySelector(".e3ep"); p.hidden = !p.hidden; if (!p.hidden) menuEdif(); };
    el.querySelector(".e3m3d").onclick = toggleModelo;
    el.querySelector(".e3lx").onclick = () => { leyCerrada = true; pintarEdif(); };
    el.querySelector(".e3lo").onclick = () => { leyCerrada = false; pintarEdif(); };
    el.querySelector(".e3sol").onclick = () => { if (!m || !window.Sol3D) return; sol3 ||= Sol3D.attach(m, el.querySelector(".e3m"), {edif:() => verEdif ? FC : null,
      onToggle:v => el.querySelector(".e3sol").classList.toggle("on", v)}); if (sol3.toggle() && innerWidth <= 600 && humo?.on) humo.toggle(false); };
    // 💨 humo del incendio (humo3d.js): fuegos = eventos de incendio forestal del plan (extra.fuegos), focos FIRMS o un punto tocado
    el.querySelector(".e3hum").onclick = () => { if (!m || !window.Humo3D) return; humo ||= Humo3D.attach(m, el.querySelector(".e3m"), {fuentes:() => X?.fuegos || [],
      onToggle:v => el.querySelector(".e3hum").classList.toggle("on", v)}); if (humo.toggle() && innerWidth <= 600 && sol3?.on) sol3.toggle(false); };
    // 🏞️ cuencas POMCA (cuencas.js): límites, microcuencas y quebradas sobre el relieve; se recuerda prendido o apagado en el equipo
    el.querySelector(".e3cu").onclick = () => { cuencas3d()?.toggle(); };
    el.querySelector(".e3no").onclick = () => m?.easeTo({bearing:0, duration:800});
    el.querySelector(".e3gif").onclick = async ev => { const b = ev.currentTarget, t = b.textContent; b.disabled = true;
      try { await gif(n => b.textContent = `⏳ ${n}%`); } catch (e) { alert("No se pudo crear el GIF: " + e.message); } b.disabled = false; b.textContent = t; };
    el.querySelector(".e3cap").onclick = async ev => { const b = ev.currentTarget, t = b.textContent; b.disabled = true; b.textContent = "⏳ Imagen…";
      try { await previa(); } catch (e) { alert("No se pudo crear la imagen: " + e.message); } b.disabled = false; b.textContent = t; };
    el.querySelectorAll(".e3b button").forEach(b => b.onclick = () => setBase(b.dataset.b));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !el.hidden && !document.querySelector("dialog[open]")) close(); });
  }
  function cuencas3d(){ if (!m || !window.Cuencas) return null;
    return cuen ||= Cuencas.ml(m, el.querySelector(".e3m"), {onToggle:v => el.querySelector(".e3cu").classList.toggle("on", v),
      onEstado:t => { el.querySelector(".e3n").textContent = t; }, ocupado:e => m.queryRenderedFeatures(e.point, {layers:["edif"].filter(id => m.getLayer(id))}).length > 0}); }
  function close(){ sol3?.pause(); humo?.pause(); if (modelo()) { Modelo3D.apagar(m); el.querySelector(".e3m3d").classList.remove("on"); relModelo(false); } if (el) el.hidden = true; document.documentElement.style.overflow = pending || ""; pending = null; }

  async function open(lmap, baseId, extra, opts){
    if (!el) build();
    X = extra || null; txt = null; OPTS = opts || {}; pintarEdif();
    el.querySelector(".e3x").textContent = OPTS.cerrar || "← Volver al mapa";
    el.querySelector(".e3ep").hidden = true;
    // ✂️ the area handed over (Análisis: the analysed area) is the starting cut; otherwise everything in view
    REC = OPTS.recorte?.polys?.length ? hacerRec(OPTS.recorte.polys, OPTS.recorte.label, "an") : null;
    el.querySelector(".e3t b").textContent = X ? `🧭 ${X.titulo} en 3D` : "🏙️ Edificaciones en 3D";
    try { base = localStorage.getItem("satTolima.base3d") || ({sat:"sat", topo:"topo", ibg:"ibg", igact:"topo", igach:"igach", igacs:"igacs"}[baseId] || "osm"); } catch (e) { base = "osm"; }
    // 📷 the Alcaldía orthophoto is still in trial: only Jack sees it (IncStore.esJack(), Jack 2026-12-13); others get the satellite
    const jack = typeof IncStore !== "undefined" && IncStore.esJack ? await IncStore.esJack().catch(() => false) : false;
    el.querySelector('.e3b button[data-b="ibg"]').hidden = !jack;
    if (!jack && base === "ibg") base = "sat";
    el.querySelectorAll(".e3b button").forEach(b => b.classList.toggle("on", b.dataset.b === base));
    pending = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden";
    el.hidden = false; const note = el.querySelector(".e3n"); note.textContent = "Cargando…";
    const c = lmap.getCenter(), z = lmap.getZoom(), v = lmap.getBounds();
    try { await loadML(); } catch (e) { note.textContent = e.message; return; }
    const view = {center:[c.lng, c.lat], zoom:Math.max(z - .4, X ? 11 : 13), pitch:55, bearing:-18};   // a bit less tilt: fewer far tiles at the horizon
    if (!m) { m = new maplibregl.Map({container:"edif3dmap", style:styleObj(), ...view, maxPitch:80, attributionControl:{compact:true},
        fadeDuration:0, maxTileCacheSize:1500, pixelRatio:Math.min(devicePixelRatio || 1, 2), refreshExpiredTiles:false});
      m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right");
      m.on("load", layers);
      // cuencas were on last time on this device: switch them on again with the map
      try { if (localStorage.getItem("satTolima.cuencas3d") === "1") m.once("load", cuencas3d); } catch (e) {}
      // out of graphics memory (too many buildings for the device): say so and draw again with less
      m.on("webglcontextlost", () => { el.querySelector(".e3n").innerHTML = "<b>El equipo se quedó sin memoria gráfica para tantas edificaciones.</b> Acérquese o recorte un área (✂️); se vuelven a dibujar."; });
      m.on("webglcontextrestored", () => { layers(); armarPronto(); });
      m.on("click", "edif", e => { const p = e.features[0]?.properties; if (!p) return; popupEdif(FC.features[p.i], e.lngLat); });
      m.on("mouseenter", "edif", () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", "edif", () => m.getCanvas().style.cursor = "");
      // buildings follow the map: what comes into view is loaded (with a cut, only inside it)
      let mt = 0; m.on("moveend", () => { clearTimeout(mt); mt = setTimeout(() => { if (!el.hidden) actualizar(); }, 350); });
    } else { m.resize(); m.jumpTo(view);   // same map again: keep the tiles already loaded, only redraw the plan's layers
      { const st = BASES.find(x => x.id === base) || BASES[0]; if (m.getSource("base")?.tiles?.[0] !== st.t || !!m.getSource("orto") !== hayOrto(st)) setBase(base); }
      if (m.isStyleLoaded()) extras(); else m.once("idle", layers); }
    if (!tab && window.L && typeof CapasTablero !== "undefined") tab = CapasTablero.ml(m, el.querySelector(".e3m"), {clave:"edif3d", sin:["pomca"]});   // 🗺️ layers of the tablero on the relief
    marcadores(); leyenda();
    el.querySelector(".e3cu").hidden = !window.Cuencas;
    el.querySelector(".e3hum").classList.toggle("hay", !!X?.fuegos?.length); el.querySelector(".e3hum").hidden = !window.Humo3D;
    humo?.refresh(); humo?.resume();
    // first load: the area the 2D map shows (a margin around it so tilting does not show an empty edge), or the cut
    const dy = (v.getNorth() - v.getSouth()) * .25, dx = (v.getEast() - v.getWest()) * .25;
    VB = {s:v.getSouth() - dy, n:v.getNorth() + dy, w:v.getWest() - dx, e:v.getEast() + dx};
    if (REC) verRec(0);
    recorteCapas();
    await actualizar(true);
  }
  // ---------- loading ----------
  const CELL = 200;                       // catastro cells of 0.005° (~550 m; up to ~4,000 floor polygons in the centre of Ibagué)
  const TACTIL = matchMedia("(pointer:coarse)").matches;
  const CAT_MAX = TACTIL ? 70000 : 160000;  // floor polygons kept in memory at most
  const CAT_DRAW = TACTIL ? 30000 : 70000;  // … and drawn at once (graphics memory)
  const cats = new Map();                 // cell key → {st:"cargando"|"ok"|"err", fs, idx, b}
  const huellas = new Map();              // tile key → array (once loaded)
  const cellKey = (lon, lat) => `${Math.floor(lat * CELL)}_${Math.floor(lon * CELL)}`;
  // cells of the IGAC's catastro (igac-catastro.js: every municipio but Ibagué) have their key with a "g" in front
  const HAY_IGAC = typeof CatIGAC !== "undefined";
  const cellIJ = k => k.replace("g", "").split("_").map(Number);
  const cellBox = k => { const [i, j] = cellIJ(k); return {s:i / CELL, n:(i + 1) / CELL, w:j / CELL, e:(j + 1) / CELL}; };
  const cruza = (a, b) => a.w < b.e && a.e > b.w && a.s < b.n && a.n > b.s;
  const inter = (a, b) => ({w:Math.max(a.w, b.w), e:Math.min(a.e, b.e), s:Math.max(a.s, b.s), n:Math.min(a.n, b.n)});
  const ampliar = (b, f) => { const dx = (b.e - b.w) * f, dy = (b.n - b.s) * f; return {w:b.w - dx, e:b.e + dx, s:b.s - dy, n:b.n + dy}; };
  // what to load: about what the 3D map shows around its centre (the horizon of a tilted view is left out), within the cut
  function region(){
    let r = VB;
    if (m && m.loaded?.() !== false && m.getCanvas().clientWidth) {
      const c = m.getCenter(), dpp = 360 / (512 * 2 ** m.getZoom()), k = 1 / Math.cos(c.lat * Math.PI / 180);
      const hw = Math.max(m.getCanvas().clientWidth, 500) * dpp * .75, hh = Math.max(m.getCanvas().clientHeight, 500) * dpp * .75 * (1 + m.getPitch() / 90);
      const bb = m.getBounds(), vb = {w:bb.getWest(), e:bb.getEast(), s:bb.getSouth(), n:bb.getNorth()};
      r = inter({w:c.lng - hw, e:c.lng + hw, s:c.lat - hh / k, n:c.lat + hh / k}, ampliar(vb, .1));
      if (r.w >= r.e || r.s >= r.n) r = VB; }
    if (REC) { const rb = REC.box; r = (rb.e - rb.w) * (rb.n - rb.s) < .004 ? rb : inter(ampliar(r, .2), rb); }   // a small cut (≤ ~45 km²): all of it
    return r; }
  const recTest = REC_ => REC_ ? REC_.test : null;
  async function actualizar(primera){
    const id = ++carga, r = region(), note = el.querySelector(".e3n");
    const hayCat = SRC.cat && typeof MIVUC !== "undefined" && MIVUC.cubre(r);
    const hayIg = SRC.cat && HAY_IGAC && await CatIGAC.indice().then(() => true, () => false); if (id !== carga) return;
    const hay3d = typeof Modelo3D !== "undefined" && Modelo3D.cubre(r), m3 = el.querySelector(".e3m3d"); m3.hidden = !hay3d;
    if (!hay3d && modelo()) { Modelo3D.apagar(m); m3.classList.remove("on"); relModelo(false); }
    let K; try { K = await known(); } catch (e) { K = {tes:null, b:[]}; }
    if (id !== carga) return;
    const cx = (r.w + r.e) / 2, cy = (r.s + r.n) / 2, d2 = ([i, j], f) => ((i + .5) / f - cy) ** 2 + ((j + .5) / f - cx) ** 2;
    // 🏠 footprint tiles (0.05°) that touch the region, nearest first
    const tk = [];
    if (SRC.huellas) for (let i = Math.floor(r.s * 20); i <= Math.floor(r.n * 20); i++) for (let j = Math.floor(r.w * 20); j <= Math.floor(r.e * 20); j++) { const k = `${i}_${j}`; if (!K.tes || K.tes.has(k)) tk.push(k); }
    tk.sort((p, q) => d2(p.split("_").map(Number), 20) - d2(q.split("_").map(Number), 20));
    // 🏛️ catastro cells that touch the region (inside the cut), nearest first; far ones are dropped when memory fills up
    const ck = [];
    if (hayCat || hayIg) for (let i = Math.floor(r.s * CELL); i <= Math.floor(r.n * CELL); i++) for (let j = Math.floor(r.w * CELL); j <= Math.floor(r.e * CELL); j++) {
      const k = `${i}_${j}`, b = cellBox(k), ib = hayCat && MIVUC.cubre(b), ig = hayIg && CatIGAC.nCelda(k) > 0; if (!ib && !ig) continue;
      if (REC && !celdaEnRec(b)) continue; if (ib) ck.push(k); if (ig) ck.push("g" + k); }
    ck.sort((p, q) => d2(cellIJ(p), CELL) - d2(cellIJ(q), CELL));
    const NCEL = TACTIL ? 30 : 64, muchas = ck.length > NCEL, cks = ck.slice(0, NCEL);
    let pend = 0; const listo = () => { pend--; armarPronto(); };
    for (const k of tk.slice(0, MAX_TILES)) if (!huellas.has(k)) { pend++; tile(k).then(bs => { huellas.set(k, bs); }).finally(listo); }
    const falta = cks.filter(k => !cats.has(k));
    for (const k of falta) cats.set(k, {st:"cargando", b:cellBox(k)});
    // 4 cells at a time (each one or a few requests)
    (async () => { for (let q = 0; q < falta.length; q += 4) await Promise.all(falta.slice(q, q + 4).map(async k => { pend++;
      try { const res = k[0] === "g" ? await CatIGAC.construcciones(cellBox(k)) : await MIVUC.pisos(cellBox(k), {max:20000}); cats.set(k, {st:"ok", fs:res.f, idx:MIVUC.indice(res.f), ig:k[0] === "g", b:cellBox(k)}); }
      catch (e) { cats.set(k, {st:"err", err:e.message, ig:k[0] === "g", b:cellBox(k)}); }
      listo(); })); purgar(cx, cy); })();
    ESTADO.muchas = muchas; ESTADO.region = r;
    armar(); if (primera && REC) verRec(0);
  }
  const ESTADO = {muchas:false, region:null, tope:false};
  function celdaEnRec(b){ const t = REC.test; if (!cruza(b, REC.box)) return false;
    for (let a = 0; a <= 4; a++) for (let c = 0; c <= 4; c++) if (t(b.s + (b.n - b.s) * a / 4, b.w + (b.e - b.w) * c / 4)) return true;
    return REC.polys.some(p => p[0].some(([la, lo]) => la >= b.s && la <= b.n && lo >= b.w && lo <= b.e)); }
  function purgar(cx, cy){ let n = 0; const ks = [...cats.entries()].filter(([, c]) => c.st === "ok");
    for (const [, c] of ks) n += c.fs.length; if (n <= CAT_MAX) return;
    ks.sort((a, b) => ((b[1].b.s + b[1].b.n) / 2 - cy) ** 2 + ((b[1].b.w + b[1].b.e) / 2 - cx) ** 2 - (((a[1].b.s + a[1].b.n) / 2 - cy) ** 2 + ((a[1].b.w + a[1].b.e) / 2 - cx) ** 2));
    for (const [k, c] of ks) { if (n <= CAT_MAX * .8) break; n -= c.fs.length; cats.delete(k); } }
  let armT = 0; const armarPronto = () => { clearTimeout(armT); armT = setTimeout(armar, 250); };
  // OSM real heights: small grid index (≈ 1,100 in the Tolima)
  let realIdx = null;
  const realEn = (K, x, y) => { if (!realIdx || realIdx.K !== K) { const G = new Map(); K.b.forEach((r, n) => { for (let i = Math.floor(r.s * 500); i <= Math.floor(r.n * 500); i++) for (let j = Math.floor(r.w * 500); j <= Math.floor(r.e * 500); j++) { const k = i * 1e6 + j; (G.get(k) || G.set(k, []).get(k)).push(n); } }); realIdx = {K, G}; }
    for (const n of realIdx.G.get(Math.floor(y * 500) * 1e6 + Math.floor(x * 500)) || []) { const r = K.b[n]; if (x > r.w && x < r.e && y > r.s && y < r.n && inside(x, y, r.ring)) return r; } return null; };
  let corrKey = "", corrP = null;
  async function armar(){
    const r = ESTADO.region || VB; if (!r || !m) return;
    const ab = ampliar(r, .35), test = recTest(REC), note = el.querySelector(".e3n");
    let K; try { K = await known(); } catch (e) { K = {tes:null, b:[]}; }
    const feats = [], seen = new Set(); let nCat = 0, nIg = 0, catErr = "", cargando = 0;
    // catastro floors are one polygon each: past a budget the browser (above all iPad / phones) runs out of graphics memory
    // and the whole 3D layer vanishes after loading. Nearest cells first, up to the budget; the rest of the area keeps its
    // Google/Microsoft/OSM blocks (Jack 2026-12-17: "the edificaciones load then disappear")
    const rcx = (r.w + r.e) / 2, rcy = (r.s + r.n) / 2, dC = c => ((c.b.s + c.b.n) / 2 - rcy) ** 2 + (((c.b.w + c.b.e) / 2 - rcx) * Math.cos(rcy * Math.PI / 180)) ** 2;
    const catLista = SRC.cat ? [...cats.values()].filter(c => cruza(c.b, ab)).sort((a, b) => dC(a) - dC(b)) : [];
    const usadas = new Set(); ESTADO.tope = false;
    for (const c of catLista) {
      if (c.st === "cargando") { cargando++; continue; } if (c.st === "err") { catErr = c.err; continue; }
      if (nCat + c.fs.length > CAT_DRAW) { ESTADO.tope = true; continue; }
      usadas.add(c);
      for (const f of c.fs) { if (seen.has(f.id)) continue; seen.add(f.id);
        if (test && !test(f.ring[0][1], f.ring[0][0])) continue;
        // Ibagué has one polygon per floor; the IGAC one per building with its number of floors
        feats.push({type:"Feature", properties:c.ig ? {h:f.p * CatIGAC.PISO, base:0, cat:1, ig:1, piso:f.p, cod:f.cod, letra:f.letra} : {h:f.p * MIVUC.PISO, base:(f.p - 1) * MIVUC.PISO, cat:1, piso:f.p}, geometry:{type:"Polygon", coordinates:[f.ring]}}); nCat++; if (c.ig) nIg++; } }
    let est = 0, nReal = 0; const reales = new Set();
    if (SRC.huellas) for (const [k, bs] of huellas) { const [i, j] = k.split("_").map(Number); if (!cruza({s:i / 20, n:(i + 1) / 20, w:j / 20, e:(j + 1) / 20}, ab)) continue;
      for (const x of bs) {
        if (feats.length >= MAX_FEATS) break;
        if (x.lat < ab.s || x.lat > ab.n || x.lon < ab.w || x.lon > ab.e) continue;
        if (test && !test(x.lat, x.lon)) continue;
        if (SRC.cat) {   // the catastro has its floors
          const q = cellKey(x.lon, x.lat), cs = [cats.get(q), cats.get("g" + q)];
          if (cs.some(c => c && (c.st === "cargando" || c.st === "ok" && usadas.has(c) && c.idx(x.lon, x.lat)))) continue; }
        const rr = realEn(K, x.lon, x.lat);
        if (rr) { if (!reales.has(rr)) { reales.add(rr); feats.push({type:"Feature", properties:{h:rr.h, real:true, k:rr.real}, geometry:{type:"Polygon", coordinates:[[...rr.ring, rr.ring[0]]]}}); nReal++; } continue; }   // OSM has its height
        feats.push({type:"Feature", properties:{h:altura(x.a), real:false}, geometry:{type:"Polygon", coordinates:[ringOf(x)]}}); est++; } }
    feats.forEach((f, i) => f.properties.i = i);
    // ✏️ team corrections of the area (one request per area)
    const key = [ab.s, ab.w, ab.n, ab.e].map(v => v.toFixed(2)).join(",");
    if (key !== corrKey) { corrKey = key; corrP = correcciones(ab).catch(() => []); }
    let corr = 0; try { corr = aplicarCorrecciones(feats, await corrP); } catch (e) {}
    FC = {type:"FeatureCollection", features:feats};
    if (m.getSource("edif")) m.getSource("edif").setData(FC); else if (m.isStyleLoaded()) layers();
    pintarEdif(); sol3?.refresh();
    const otras = feats.length - nCat, partes = [];
    if (REC) partes.push(`✂️ <b>${esc(REC.label)}</b>: solo sus edificaciones.`);
    else partes.push("Edificaciones de lo que muestra el mapa: al moverlo se cargan las demás.");
    if (SRC.cat && (nCat || cargando || catErr)) partes.push(nCat ? `🏛️ Pisos reales del catastro (${[nCat > nIg && "Ibagué: Alcaldía, MIVUC", nIg && "otros municipios: IGAC, octubre de 2026"].filter(Boolean).join("; ")}), 3 m cada piso.` : "");   // no total of floors (Jack 2026-12-17)
    if (cargando) partes.push(`Cargando el catastro… (${cargando} ${cargando === 1 ? "parte" : "partes"})`);
    if (catErr) partes.push(`🏛️ No se pudo leer parte del catastro (${esc(catErr)}).`);
    if ((ESTADO.muchas || ESTADO.tope) && SRC.cat) partes.push("🏛️ Catastro: solo cerca del centro (alrededor, los bloques de Google/Microsoft/OSM); acérquese o recorte un área para verlo todo.");
    if (otras) partes.push(`${fmt(otras)} de Google, Microsoft u OpenStreetMap${nReal ? ` (<b>${fmt(nReal)}</b> con altura de OpenStreetMap${corr ? `, <b>${fmt(corr)}</b> corregidas por el equipo` : ""})` : corr ? ` (<b>${fmt(corr)}</b> corregidas por el equipo)` : ""}; altura estimada por el techo (3 a 10 m) en ${fmt(est)}.`);
    if (feats.length >= MAX_FEATS) partes.push("<b>Muchas edificaciones:</b> acérquese o recorte un área.");
    if (!SRC.cat && !SRC.huellas) partes.push("Las dos fuentes están apagadas (menú 🏠 Edificaciones).");
    else if (!feats.length && !cargando) partes.push("No hay edificaciones en esta zona.");
    note.innerHTML = partes.filter(Boolean).join(" ") + `<br>Fuentes: ${SRC.cat ? "Observatorio Catastral MIVUC (Alcaldía de Ibagué), " + (HAY_IGAC ? CatIGAC.FUENTE + ", " : "") : ""}${SRC.huellas ? "Google Open Buildings, Microsoft y OpenStreetMap (Overture Maps) · " : ""}${Relieve.corto()}, a su altura real`;
    if (!el.querySelector(".e3ep").hidden) estadoMenu();
  }

  // ---------- ✂️ area (cut) ----------
  const decPoly = str => { const out = []; let i = 0, x = 0, y = 0;
    const nx = () => { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < str.length) { y += nx(); x += nx(); out.push([y / 1e4, x / 1e4]); } return out; };
  const gjPolys = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p.map(r => r.map(([x, y]) => [y, x])));
  function hacerRec(polys, label, k){
    let s = 90, w = 180, n = -90, e = -180; const boxes = polys.map(p => { let a = 90, b = 180, c = -90, d = -180; for (const [la, lo] of p[0]) { a = Math.min(a, la); c = Math.max(c, la); b = Math.min(b, lo); d = Math.max(d, lo); } s = Math.min(s, a); n = Math.max(n, c); w = Math.min(w, b); e = Math.max(e, d); return {s:a, w:b, n:c, e:d}; });
    const enAnillo = (la, lo, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [yi, xi] = r[i], [yj, xj] = r[j]; if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; };
    const test = (la, lo) => { if (la < s || la > n || lo < w || lo > e) return false;
      for (let q = 0; q < polys.length; q++) { const b = boxes[q]; if (la < b.s || la > b.n || lo < b.w || lo > b.e) continue; const p = polys[q]; if (enAnillo(la, lo, p[0]) && !p.slice(1).some(h => enAnillo(la, lo, h))) return true; }
      return false; };
    return {polys, label, k, test, box:{s, w, n, e}}; }
  // the cut on the 3D map: a strong red edge (with a white halo) and a light red tint inside, so the area is clear from any angle
  function recorteCapas(){ if (!m || !m.style?._loaded) return;   // (isStyleLoaded() is false while tiles load: not used here)
    const gj = REC ? {type:"FeatureCollection", features:[
      ...REC.polys.map(p => ({type:"Feature", properties:{f:0}, geometry:{type:"Polygon", coordinates:p.map(r => r.map(([la, lo]) => [lo, la]))}}))]} : {type:"FeatureCollection", features:[]};
    if (m.getSource("recorte")) m.getSource("recorte").setData(gj);
    else { m.addSource("recorte", {type:"geojson", data:gj});
      const antes = m.getLayer("edif") ? "edif" : undefined;
      m.addLayer({id:"rec-dentro", type:"fill", source:"recorte", filter:["==", ["get", "f"], 0], paint:{"fill-color":"#c8102e", "fill-opacity":.14}}, antes);
      m.addLayer({id:"rec-halo", type:"line", source:"recorte", filter:["==", ["get", "f"], 0], paint:{"line-color":"#ffffff", "line-width":7, "line-opacity":.9}});
      m.addLayer({id:"rec-borde", type:"line", source:"recorte", filter:["==", ["get", "f"], 0], paint:{"line-color":"#c8102e", "line-width":3.5}}); } }
  function verRec(dur = 900){ if (!REC || !m) return; const b = REC.box;
    m.fitBounds([[b.w, b.s], [b.e, b.n]], {padding:{top:60, bottom:90, left:40, right:40}, pitch:55, bearing:m.getBearing(), duration:dur, maxZoom:17.5}); }
  function ponerRec(rec){ REC = rec; recorteCapas(); if (REC) verRec(); actualizar(); menuEdif(); }
  // municipios and veredas (DANE 2024, same file as Análisis); barrios and comunas of Ibagué from the Alcaldía (MIVUC)
  let limP = null; const limites = () => limP ||= getJSON("data/analisis/limites.json").catch(e => { limP = null; throw e; });
  const ibgP = {}; const ibg = k => ibgP[k] ||= MIVUC.geojson("Mapa_Informativo_MIVUC", k === "b" ? 5 : 3, {outFields:k === "b" ? "barrios,comuna" : "COMUNAS", maxAllowableOffset:.00002})
    .then(fc => fc.features.filter(f => f.geometry).map(f => ({n:titulo(k === "b" ? f.properties.barrios : f.properties.COMUNAS), com:f.properties.comuna, g:f.geometry})).filter(x => x.n)
      .sort((a, b) => a.n.localeCompare(b.n, "es", {numeric:true}))).catch(e => { delete ibgP[k]; throw e; });
  const titulo = t => String(t ?? "").trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
  const norm = t => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function estadoMenu(){ const st = el.querySelector(".e3es"); if (!st) return; st.innerHTML = el.querySelector(".e3n").innerHTML; }
  function menuEdif(){
    const p = el.querySelector(".e3ep"); if (p.hidden) return;
    const hayIbg = typeof MIVUC !== "undefined";
    const tipo = REC?.k || "";
    p.innerHTML = `<div class="e3eh"><b>🏠 Edificaciones</b><button type="button" data-x title="Cerrar">✕</button></div>
      <label${hayIbg ? "" : ' class="off"'}><input type="checkbox" data-s="cat"${SRC.cat ? " checked" : ""}${hayIbg ? "" : " disabled"}> 🏛️ Catastro <small>pisos reales de cada construcción: Ibagué (Alcaldía, MIVUC) y los demás municipios (IGAC). En lo rural falta en varios municipios</small></label>
      <label><input type="checkbox" data-s="huellas"${SRC.huellas ? " checked" : ""}> 🛰️ Google, Microsoft y OpenStreetMap <small>techos vistos desde el satélite; altura de OpenStreetMap o estimada</small></label>
      <b>✂️ Área</b>
      <select data-t><option value="">Todo lo que muestra el mapa</option>${OPTS.recorte ? `<option value="an">${esc(OPTS.recorte.label || "Área analizada")} (área elegida)</option>` : ""}
        <option value="m">Un municipio…</option><option value="v">Una vereda…</option>${hayIbg ? `<option value="c">Una comuna de Ibagué…</option><option value="b">Un barrio de Ibagué…</option>` : ""}</select>
      <select data-m hidden></select><select data-i hidden></select>
      <div class="e3es"></div>`;
    p.querySelector("[data-x]").onclick = () => { p.hidden = true; };
    p.querySelectorAll("[data-s]").forEach(i => i.onchange = () => { SRC[i.dataset.s] = i.checked; guardarSrc(); pintarEdif(); actualizar(); });
    const selT = p.querySelector("[data-t]"), selM = p.querySelector("[data-m]"), selI = p.querySelector("[data-i]");
    selT.value = tipo;
    const items = async t => { selI.hidden = true; selM.hidden = true;
      if (t === "m" || t === "v") { const L = await limites();
        const ms = L.mun.map((x, i) => [x[0], i]).sort((a, b) => a[0].localeCompare(b[0], "es"));
        if (t === "m") { selI.innerHTML = `<option value="">Elija el municipio…</option>` + ms.map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join(""); selI.hidden = false;
          selI.onchange = () => { if (selI.value === "") return; const x = L.mun[+selI.value]; ponerRec(hacerRec(gjPolys(x[2]), x[0], "m")); }; }
        else { selM.innerHTML = `<option value="">Municipio de la vereda…</option>` + ms.map(([n, i]) => `<option value="${i}">${esc(n)}</option>`).join(""); selM.hidden = false;
          selM.onchange = () => { const mn = norm(L.mun[+selM.value]?.[0] || "").replace("san sebastian de ", "");
            const vs = L.v.map((f, vi) => [f, vi]).filter(([f]) => { const n = norm(L.vm[f[0]]); return n === mn || n.startsWith(mn) || mn.startsWith(n); }).sort((a, b) => a[0][1].localeCompare(b[0][1], "es"));
            selI.innerHTML = `<option value="">Elija la vereda…</option>` + vs.map(([f, vi]) => `<option value="${vi}">${esc(f[1])}</option>`).join(""); selI.hidden = false; };
          selI.onchange = () => { if (selI.value === "") return; const f = L.v[+selI.value]; ponerRec(hacerRec(f[2].map(decPoly).map(r => [r]), `Vereda ${f[1]}`, "v")); }; } }
      else if (t === "b" || t === "c") { selI.innerHTML = `<option value="">Cargando…</option>`; selI.hidden = false;
        try { const xs = await ibg(t);
          selI.innerHTML = `<option value="">${t === "b" ? "Elija el barrio…" : "Elija la comuna…"}</option>` + xs.map((x, i) => `<option value="${i}">${esc(x.n)}${t === "b" && x.com ? ` · comuna ${esc(x.com)}` : ""}</option>`).join("");
          selI.onchange = () => { if (selI.value === "") return; const x = xs[+selI.value]; ponerRec(hacerRec(gjPolys(x.g), t === "b" ? `Barrio ${x.n}` : x.n, t)); }; }
        catch (e) { selI.innerHTML = `<option value="">No se pudieron leer (${esc(e.message)})</option>`; } } };
    selT.onchange = () => { const t = selT.value;
      if (!t) { if (REC) ponerRec(null); return; }
      if (t === "an") { ponerRec(hacerRec(OPTS.recorte.polys, OPTS.recorte.label, "an")); return; }
      items(t); };
    estadoMenu(); }

  // ✏️ heights corrected by the team (supabase/edif-alturas.sql): a point inside the building + its real height; the newest wins
  const IS = () => typeof IncStore !== "undefined" ? IncStore : null;   // incstore.js declares it with const (not on window)
  const sb = () => IS()?.client || null;
  async function correcciones(b){
    if (!sb()) return [];
    const {data, error} = await sb().from("edif_alturas").select("id,lat,lon,altura,pisos,autor,creado")
      .gte("lat", b.s).lte("lat", b.n).gte("lon", b.w).lte("lon", b.e).order("creado").limit(5000);
    if (error) return []; return data || [];
  }
  const bboxOf = ring => { let w = 180, e = -180, s = 90, n = -90; for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; } return {w, e, s, n}; };
  function aplicarCorrecciones(feats, cs){
    if (!cs.length) return 0; const hechas = new Set();
    for (const f of feats) { if (f.properties.cat) continue; const r = f.geometry.coordinates[0], bb = bboxOf(r);
      for (const c of cs) if (c.lon > bb.w && c.lon < bb.e && c.lat > bb.s && c.lat < bb.n && inside(c.lon, c.lat, r)) {
        Object.assign(f.properties, {h:c.altura, corr:1, quien:c.autor || "", cuando:c.creado, pisos:c.pisos || 0}); hechas.add(f.properties.i); } }
    return hechas.size;
  }
  const centro = ring => { const r = ring.slice(0, -1); return [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]; };
  function popupEdif(f, ll){
    if (!f) return; const p = f.properties;
    if (p.ig) { new maplibregl.Popup({closeButton:true, maxWidth:"280px"}).setLngLat(ll).setHTML(`<b>🏛️ Construcción (catastro)</b><br><b>${p.piso}</b> ${p.piso === 1 ? "piso" : "pisos"} · unos ${fmt(p.h)} m (3 m cada piso)${p.cod ? `<br><span style="font-size:11px;color:#666">Código predial ${esc(p.cod)}${p.letra ? ` · construcción ${esc(p.letra)}` : ""}</span>` : ""}<br><span style="color:#666">${esc(CatIGAC.FUENTE)}</span>`).addTo(m); return; }
    if (p.cat) { const pc = new maplibregl.Popup({closeButton:true, maxWidth:"280px"}).setLngLat(ll).setHTML(`<b>🏛️ Construcción (catastro)</b><div data-tot></div>Piso tocado: <b>${p.piso}</b> (de ${fmt(p.base)} a ${fmt(p.h)} m)<br><span style="color:#666">Observatorio Catastral MIVUC, Alcaldía de Ibagué; aquí cada piso mide 3 m.</span>`).addTo(m);
      // its number of floors and predial code, read when tapped
      MIVUC.enPunto(ll.lng, ll.lat).then(c => { const d = pc.getElement()?.querySelector("[data-tot]"); if (d && c) d.innerHTML = `<b>${c.pisos}</b> ${c.pisos === 1 ? "piso" : "pisos"}${c.ph ? " · propiedad horizontal" : ""}<br><span style="font-size:11px;color:#666">Código predial ${esc(c.codigo || "")} · construcción ${esc(c.letra || "")}</span>`; }).catch(() => {});
      return; }
    const puede = !!IS()?.user?.() && !!sb();
    const fuente = p.corr ? `Corregida por el equipo${p.quien ? " (" + esc(p.quien.split("@")[0]) + ")" : ""}${p.cuando ? " el " + new Date(p.cuando).toLocaleDateString("es-CO") : ""}${p.pisos ? ` · ${p.pisos} pisos` : ""}`
      : p.real ? (p.k ? "Altura real de OpenStreetMap" : "Según el número de pisos en OpenStreetMap (3 m por piso)") : "Altura estimada por el tamaño del techo: puede estar lejos de la real";
    const pop = new maplibregl.Popup({closeButton:true, maxWidth:"280px"}).setLngLat(ll).setHTML(`<b>🏠 Edificación</b><br>Altura: <b>${(+p.h).toLocaleString("es-CO", {maximumFractionDigits:1})} m</b><br><span style="color:#666">${fuente}</span>
      ${puede ? `<div class="e3c" style="margin-top:8px;border-top:1px solid #ddd;padding-top:6px"><b style="font-size:12px">✏️ Corregir la altura</b>
        <div style="display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap"><input type="number" min="1" max="90" step="1" placeholder="Pisos" data-pisos style="width:64px"> o
        <input type="number" min="1" max="300" step="0.5" placeholder="Metros" data-m style="width:72px"> m
        <button type="button" data-ok style="background:#c8102e;color:#fff;border:0;border-radius:6px;padding:5px 9px;font-weight:600">Guardar</button></div>
        <div data-msg style="font-size:11px;color:#666;margin-top:3px">Pisos × 3 m si no sabe los metros. Todo el equipo verá la corrección.</div></div>` : `<div style="font-size:11px;color:#666;margin-top:4px">Inicie sesión para corregir la altura.</div>`}`).addTo(m);
    const el2 = pop.getElement(); if (!puede) return;
    el2.querySelector("[data-ok]").onclick = async () => {
      const pisos = Math.round(+el2.querySelector("[data-pisos]").value) || null, metros = +el2.querySelector("[data-m]").value || (pisos ? pisos * 3 : 0), msg = el2.querySelector("[data-msg]");
      if (!(metros >= 1 && metros <= 300)) { msg.textContent = "Escriba los pisos o los metros."; msg.style.color = "#c8102e"; return; }
      const [lon, lat] = centro(f.geometry.coordinates[0]);
      msg.textContent = "Guardando…";
      const {error} = await sb().from("edif_alturas").insert({lat:+lat.toFixed(7), lon:+lon.toFixed(7), altura:metros, pisos});
      if (error) { msg.style.color = "#c8102e"; msg.textContent = /relation|does not exist|schema cache/i.test(error.message) ? "Falta correr supabase/edif-alturas.sql en Supabase." : "No se pudo guardar: " + error.message; return; }
      Object.assign(p, {h:metros, corr:1, quien:IS()?.user?.() || "", cuando:new Date().toISOString(), pisos:pisos || 0});
      m.getSource("edif")?.setData(FC); pop.remove();
    };
  }
  // 📷 image of the 3D view: header with the Cruz Roja Seccional Tolima emblem, the map (WebGL canvas + the HTML markers),
  // north arrow, Convenciones and building-height ramp; downloaded as JPG
  const cargarImg = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("imagen")); i.src = src; });
  const svgImg = svg => cargarImg("data:image/svg+xml;charset=utf-8," + encodeURIComponent(/xmlns=/.test(svg) ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')));
  const fotoMapa = () => new Promise(ok => { m.once("render", () => { const c = m.getCanvas(), cv = document.createElement("canvas");
    cv.width = c.width; cv.height = c.height; cv.getContext("2d").drawImage(c, 0, 0); ok(cv); }); m.triggerRepaint(); });
  function envolver(ctx, t, w){ const out = []; let l = ""; for (const p of String(t).split(/\s+/)) { const x = l ? l + " " + p : p; if (ctx.measureText(x).width > w && l) { out.push(l); l = p; } else l = x; } if (l) out.push(l); return out; }
  // preview before saving: title, subtitle and a caption (when / source) can be changed; then download or share
  let txt = null;
  async function previa(){
    // Monitoreo de incendios (X.hoja): the picture goes on the fire's map sheet (mapa-incendio.js)
    txt ||= X?.hoja ? await X.hoja.textos(limitesVista()) : {titulo:X ? X.titulo : "Edificaciones en 3D", sub:"Vista 3D · SAT Tolima", pie:""};
    const ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:#000c;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:10px;font:14px system-ui,sans-serif;color:#fff";
    ov.innerHTML = `<img alt="" style="max-width:100%;max-height:58vh;background:#fff;border-radius:4px">
      <div style="display:grid;grid-template-columns:auto 1fr;gap:5px 8px;align-items:center;width:min(640px,100%)">
        <label>Título</label><input data-k="titulo"><label>Subtítulo</label><input data-k="sub"><label>Pie (fecha y fuente)</label><input data-k="pie" placeholder="Ej.: Tomada el 15/12/2026 10:30 · Fuente: NASA FIRMS, Cruz Roja">
        ${X?.hoja ? `<span></span><span style="display:flex;gap:14px;flex-wrap:wrap"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-k="colombia"> Ubicación en Colombia</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-k="regional"> Mapa regional</label></span>` : ""}</div>
      <div style="display:flex;gap:8px"><button type="button" data-a="ok" style="padding:7px 14px;background:#c8102e;color:#fff;border:0;border-radius:8px;font-weight:700">⬇ Guardar imagen</button>
        <button type="button" data-a="up" style="padding:7px 14px;border-radius:8px;border:0">↻ Actualizar vista previa</button><button type="button" data-a="x" style="padding:7px 14px;border-radius:8px;border:0">Cerrar</button></div>`;
    document.body.appendChild(ov);
    ov.querySelectorAll("[data-k]").forEach(i => { if (i.type === "checkbox") i.checked = !!txt[i.dataset.k]; else i.value = txt[i.dataset.k] || ""; });
    const leer = () => ov.querySelectorAll("[data-k]").forEach(i => txt[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value.trim());
    let r = null, hecho = ""; const ver = async () => { leer(); hecho = JSON.stringify(txt); ov.querySelector("img").style.opacity = .4; r = await captura(txt); ov.querySelector("img").src = r.cv.toDataURL("image/jpeg", .8); ov.querySelector("img").style.opacity = 1; };
    await ver();
    ov.querySelector("[data-a=up]").onclick = ver;
    ov.querySelector("[data-a=x]").onclick = () => ov.remove();
    ov.querySelector("[data-a=ok]").onclick = async () => { leer(); if (JSON.stringify(txt) !== hecho) await ver(); ov.remove(); await guardar(r); };
  }
  async function guardar(r){ return guardar_(r); }
  // 🎞️ orbit GIF: 30 frames turning 360° around the centre of the view, 540 px wide, with the title bar (gifenc, MIT)
  async function gif(prog){
    if (!window.gifenc) await new Promise((ok, ko) => { const sc = document.createElement("script"); sc.src = "vendor/gifenc-1.0.3.js"; sc.onload = ok; sc.onerror = () => ko(new Error("no cargó gifenc")); document.head.append(sc); });
    const {GIFEncoder, quantize, applyPalette} = window.gifenc, b0 = m.getBearing(), N = 30, W = 540;   // ~3-4 MB: fits WhatsApp
    const titulo = txt?.titulo || (X ? X.titulo : "Vista 3D"), enc = GIFEncoder();
    if (m.getPitch() < 40) m.setPitch(60);
    let cv = null, ctx = null;
    for (let i = 0; i < N; i++) {
      m.jumpTo({bearing:b0 + i * 360 / N});
      await new Promise(ok => m.once("idle", ok));
      const f = await fotoMapa(), H = Math.round(f.height * W / f.width), HEAD = 34;
      if (!cv) { cv = document.createElement("canvas"); cv.width = W; cv.height = H + HEAD; ctx = cv.getContext("2d", {willReadFrequently:true}); }
      ctx.fillStyle = "#9cc3e6"; ctx.fillRect(0, HEAD, W, H); ctx.drawImage(f, 0, HEAD, W, H);
      ctx.fillStyle = "#c8102e"; ctx.fillRect(0, 0, W, HEAD); ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
      ctx.font = "700 15px Arial,Helvetica,sans-serif"; ctx.textAlign = "left"; ctx.fillText(titulo, 10, HEAD / 2, W - 230);
      ctx.font = "11px Arial,Helvetica,sans-serif"; ctx.textAlign = "right"; ctx.fillText("Cruz Roja Colombiana · Seccional Tolima", W - 10, HEAD / 2);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data, pal = quantize(data, 256), idx = applyPalette(data, pal);
      enc.writeFrame(idx, cv.width, cv.height, {palette:pal, delay:120});
      prog?.(Math.round((i + 1) / N * 100));
    }
    enc.finish(); m.jumpTo({bearing:b0});
    const blob = new Blob([enc.bytes()], {type:"image/gif"}), nombre = `3D ${titulo} giro.gif`.replace(/[\\/:*?"<>|]/g, "-");
    const file = new File([blob], nombre, {type:"image/gif"});
    if (navigator.canShare?.({files:[file]}) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { try { await navigator.share({files:[file], title:titulo}); return; } catch (e) { if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // what the tilted view really covers, without the far horizon
  function limitesVista(){ const c = m.getCenter(), b = m.getBounds(), dpp = 360 / (512 * 2 ** m.getZoom()), hw = 700 * dpp, hh = hw * Math.cos(c.lat * Math.PI / 180);
    return L.latLngBounds([Math.max(b.getSouth(), c.lat - hh), Math.max(b.getWest(), c.lng - hw)], [Math.min(b.getNorth(), c.lat + hh), Math.min(b.getEast(), c.lng + hw)]); }
  // the sheet needs the view in its own shape and sharp: the 3D map takes that size for a moment (behind the preview)
  async function capturaHoja(T){
    const d = m.getContainer(), css = d.style.cssText, w = 1240, pr = m.getPixelRatio();
    d.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${Math.round(w / await X.hoja.aspecto())}px`;
    let foto; try { m.setPixelRatio(1.45); m.resize(); await new Promise(ok => { const t = setTimeout(ok, 15000); m.once("idle", () => { clearTimeout(t); ok(); }); m.triggerRepaint(); }); foto = await vista(0); }
    finally { d.style.cssText = css; m.setPixelRatio(pr); m.resize(); }
    const hay = verEdif && !modelo() && FC.features.length;
    const edif = hay ? {n:"Edificaciones: color según la altura (3 a 50 m o más)", sym:`<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">${RAMP.map((c, i) => `<rect x="${i * 5}" y="${22 - i * 3.5}" width="5" height="${8 + i * 3.5}" fill="${c[1]}"/>`).join("")}</svg>`} : null;
    const cv = await X.hoja.hacer(foto.cv, {b:limitesVista(), giro:m.getBearing(), base:(BASES.find(x => x.id === base)?.a || "").replace(/<[^>]+>/g, ""), edif}, T);
    return {cv, titulo:T.titulo || X.titulo};
  }
  // the 3D view with its sky and markers, leaving "head" CSS pixels free above it
  async function vista(head){
    const mapa = await fotoMapa(), r = m.getContainer().getBoundingClientRect(), k = mapa.width / r.width;
    const HEAD = Math.round(head * k), cv = document.createElement("canvas"); cv.width = mapa.width; cv.height = mapa.height + HEAD;
    const ctx = cv.getContext("2d");
    const cielo = ctx.createLinearGradient(0, HEAD, 0, HEAD + mapa.height * .5); cielo.addColorStop(0, "#9cc3e6"); cielo.addColorStop(1, "#e4eef6");
    ctx.fillStyle = cielo; ctx.fillRect(0, HEAD, cv.width, mapa.height);   // the WebGL sky is transparent (would turn black in the JPG)
    ctx.drawImage(mapa, 0, HEAD);
    // markers (symbols as SVG; emoji and labels as text)
    for (const mk of mks) { const e = mk.getElement(), q = e.getBoundingClientRect(); if (q.right < r.left || q.left > r.right || q.bottom < r.top || q.top > r.bottom) continue;
      if (e.querySelector(".incmk")) continue;   // the bell of the page is not part of the picture
      const lb = e.querySelector(".inclbl");
      if (lb) { const lr = lb.getBoundingClientRect(), x = (lr.left - r.left) * k, y = HEAD + (lr.top - r.top) * k; ctx.font = `700 ${13 * k}px Arial,Helvetica,sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
        const t = lb.lastChild.textContent.trim(), w = ctx.measureText(t).width + 16 * k, h = 24 * k; ctx.fillStyle = "#fff"; ctx.fillRect(x, y, w, h); ctx.strokeStyle = getComputedStyle(lb).getPropertyValue("--k").trim() || "#c8102e"; ctx.lineWidth = 2 * k; ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = "#111"; ctx.fillText(t, x + 8 * k, y + h / 2); continue; }
      const svg = e.querySelector("svg");
      if (svg) { try { const sr = svg.getBoundingClientRect(); ctx.drawImage(await svgImg(svg.outerHTML), (sr.left - r.left) * k, HEAD + (sr.top - r.top) * k, sr.width * k, sr.height * k); } catch {} }
      const txt = [...e.querySelectorAll("*")].filter(x => !x.closest("svg") && x.children.length === 0 && x.textContent.trim()).concat(e.children.length ? [] : [e]).filter(x => x.textContent.trim());
      for (const x of txt) { const xr = x.getBoundingClientRect(), cs = getComputedStyle(x), emo = /^\p{Extended_Pictographic}/u.test(x.textContent.trim());
        const cx = (xr.left + xr.width / 2 - r.left) * k, cy = HEAD + (xr.top + xr.height / 2 - r.top) * k;
        if (emo && !svg) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, Math.max(xr.width, xr.height) / 2 * k, 0, 7); ctx.fill(); ctx.strokeStyle = cs.borderColor || "#c8102e"; ctx.lineWidth = 2 * k; ctx.stroke(); }
        ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px Arial,Helvetica,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        if (!emo) { ctx.lineWidth = 3 * k; ctx.strokeStyle = "#fff"; ctx.lineJoin = "round"; ctx.strokeText(x.textContent.trim(), cx, cy); }
        ctx.fillStyle = cs.color || "#111"; ctx.fillText(x.textContent.trim(), cx, cy); } }
    return {cv, ctx, k, HEAD};
  }
  async function captura(T = {}){
    if (X?.hoja) return capturaHoja(T);
    const {cv, ctx, k, HEAD} = await vista(58), F = (px, w = 400) => `${w} ${px * k}px Arial,Helvetica,sans-serif`;
    // header
    ctx.fillStyle = "#c8102e"; ctx.fillRect(0, 0, cv.width, HEAD); ctx.fillStyle = "#0b2a5b"; ctx.fillRect(0, HEAD - 3 * k, cv.width, 3 * k);
    try { const lg = await cargarImg("emblema-cr-tolima.jpg"); ctx.fillStyle = "#fff"; ctx.fillRect(8 * k, 6 * k, 43 * k, 43 * k); ctx.drawImage(lg, 9 * k, 7 * k, 41 * k, 41 * k); } catch {}
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = "#fff";
    const titulo = T.titulo || (X ? X.titulo : "Edificaciones en 3D");
    ctx.font = F(17, 700); ctx.fillText(titulo, 60 * k, 26 * k, cv.width - 330 * k);
    ctx.font = F(11.5); ctx.fillText(T.sub || "Vista 3D · SAT Tolima", 60 * k, 44 * k, cv.width - 330 * k);
    ctx.textAlign = "right"; ctx.font = F(12, 700); ctx.fillText("Cruz Roja Colombiana · Seccional Tolima", cv.width - 12 * k, 26 * k);
    ctx.font = F(11); ctx.fillText(new Date().toLocaleString("es-CO", {day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit"}), cv.width - 12 * k, 44 * k);
    // north arrow, turned with the map
    const nx = cv.width - 34 * k, ny = HEAD + 34 * k; ctx.fillStyle = "#ffffffe6"; ctx.beginPath(); ctx.arc(nx, ny, 22 * k, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(nx, ny); ctx.rotate(-m.getBearing() * Math.PI / 180);
    ctx.fillStyle = "#c8102e"; ctx.beginPath(); ctx.moveTo(0, -16 * k); ctx.lineTo(-7 * k, 4 * k); ctx.lineTo(0, 0); ctx.lineTo(7 * k, 4 * k); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#111"; ctx.font = F(10, 700); ctx.textAlign = "center"; ctx.fillText("N", 0, 15 * k); ctx.restore();
    // Convenciones (+ building heights)
    const ley = [...(X?.ley || [])], sw = 16 * k, lw = Math.min(260 * k, cv.width * .45);
    ctx.font = F(11); const filas = ley.map(it => envolver(ctx, it.n, lw - sw - 30 * k));
    const hE = verEdif ? 40 * k : 0, alto = 30 * k + filas.reduce((a, f) => a + Math.max(sw + 4 * k, f.length * 13 * k + 4 * k), 0) + hE;
    if (ley.length || verEdif) {
      let y = cv.height - alto - (T.pie ? 38 : 10) * k; const x = 10 * k;
      ctx.fillStyle = "#fffffff0"; ctx.fillRect(x, y, lw, alto); ctx.strokeStyle = "#0b2a5b55"; ctx.lineWidth = 1 * k; ctx.strokeRect(x, y, lw, alto);
      ctx.fillStyle = "#c8102e"; ctx.font = F(11, 700); ctx.textAlign = "left"; ctx.fillText(ley.length ? "CONVENCIONES" : "ALTURA DE LAS EDIFICACIONES", x + 10 * k, y + 18 * k); y += 26 * k;
      for (let i = 0; i < ley.length; i++) { const it = ley[i], lx = x + 10 * k;
        if (it.sym) { try { ctx.drawImage(await svgImg(it.sym.includes("<svg") ? it.sym : `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><circle cx="15" cy="15" r="13" fill="#fff" stroke="#c8102e" stroke-width="2"/><text x="15" y="20" text-anchor="middle" font-size="15">${esc(it.sym.replace(/<[^>]+>/g, "").trim().slice(0, 4))}</text></svg>`), lx, y, sw, sw); } catch {} }
        else if (it.line) { ctx.strokeStyle = it.c; ctx.lineWidth = Math.min(5, it.w || 3) * k * .8; ctx.setLineDash(it.d ? [5 * k, 3 * k] : []); ctx.beginPath(); ctx.moveTo(lx, y + sw / 2); ctx.lineTo(lx + sw, y + sw / 2); ctx.stroke(); ctx.setLineDash([]); }
        else { ctx.globalAlpha = Math.max(.15, it.f ?? .25); ctx.fillStyle = it.c; ctx.fillRect(lx, y, sw, sw); ctx.globalAlpha = 1; ctx.strokeStyle = it.c; ctx.lineWidth = 1.5 * k; ctx.setLineDash(it.d ? [3 * k, 2 * k] : []); ctx.strokeRect(lx, y, sw, sw); ctx.setLineDash([]); }
        ctx.fillStyle = "#111"; ctx.font = F(11); ctx.textBaseline = "middle"; filas[i].forEach((t, j) => ctx.fillText(t, lx + sw + 7 * k, y + sw / 2 + j * 13 * k)); ctx.textBaseline = "alphabetic";
        y += Math.max(sw + 4 * k, filas[i].length * 13 * k + 4 * k); }
      if (verEdif) { const gx = x + 10 * k, gw = lw - 20 * k;
        if (ley.length) { ctx.fillStyle = "#111"; ctx.font = F(10.5, 700); ctx.fillText("Altura de las edificaciones", gx, y + 10 * k); }
        const g = ctx.createLinearGradient(gx, 0, gx + gw, 0); RAMP.forEach((c, i) => g.addColorStop(i / (RAMP.length - 1), c[1]));
        ctx.fillStyle = g; ctx.fillRect(gx, y + 15 * k, gw, 8 * k); ctx.fillStyle = "#555"; ctx.font = F(9.5);
        RAMP.forEach((c, i) => { ctx.textAlign = i ? i === RAMP.length - 1 ? "right" : "center" : "left"; ctx.fillText(c[0] + (i === RAMP.length - 1 ? "+" : "") + " m", gx + gw * i / (RAMP.length - 1), y + 34 * k); }); ctx.textAlign = "left"; }
    }
    // caption: when it was taken and the source (written by the user in the preview)
    if (T.pie) { ctx.font = F(10.5, 600); ctx.textAlign = "left"; const pw = Math.min(ctx.measureText(T.pie).width, cv.width * .6);
      ctx.fillStyle = "#ffffffe6"; ctx.fillRect(0, cv.height - 34 * k, pw + 20 * k, 17 * k); ctx.fillStyle = "#111"; ctx.fillText(T.pie, 10 * k, cv.height - 21.5 * k, cv.width * .6); }
    ctx.fillStyle = "#ffffffd0"; ctx.font = F(9); ctx.textAlign = "right"; const src = Relieve.corto() + " · Edificaciones: Google, Microsoft, OpenStreetMap · Mapa base: " + (BASES.find(x => x.id === base)?.a || "").replace(/<[^>]+>/g, "");
    const tw = ctx.measureText(src).width; ctx.fillRect(cv.width - tw - 16 * k, cv.height - 16 * k, tw + 16 * k, 16 * k); ctx.fillStyle = "#333"; ctx.fillText(src, cv.width - 8 * k, cv.height - 5 * k);
    return {cv, titulo};
  }
  async function guardar_({cv, titulo}){
    const blob = await new Promise(ok => cv.toBlob(ok, "image/jpeg", .9));
    const nombre = `3D ${titulo} ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "h")}.jpg`.replace(/[\\/:*?"<>|]/g, "-");
    const file = new File([blob], nombre, {type:"image/jpeg"});
    if (navigator.canShare?.({files:[file]}) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { try { await navigator.share({files:[file], title:titulo}); return; } catch (e) { if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  window.Edif3D = {open};
})();
