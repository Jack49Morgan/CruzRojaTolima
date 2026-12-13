// 🏙️ Edificaciones en 3D for the main map (index.html): a MapLibre view of the area the Leaflet map shows, with the
// terrain and every building raised to its height. Opens over the page; "← Volver al mapa" closes it.
// Buildings: footprints of the Análisis tool (data/analisis/edif: Google Open Buildings + Microsoft/OSM via Overture),
// height estimated from the roof area; where OpenStreetMap has the real height or the number of floors
// (data/edif3d/alturas.json, tools/edif3d_alturas.py) that building is drawn with it instead. In Ibagué, the Alcaldía's
// Observatorio Catastral (mivuc.js) gives every floor of every construction: drawn as 3 m slabs (🏛️ Catastro button).
// MapLibre (vendor/) is loaded only the first time the view opens, so the dashboard stays light.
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
  ];
  const TERRAIN = {type:"raster-dem", tiles:["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding:"terrarium", tileSize:256, maxzoom:13,   // 13 (~19 m) is plenty for 1.3× relief and halves the tiles to fetch
    attribution:'Relieve: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen/AWS Terrain Tiles</a>'};
  const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl";
  const MAX_TILES = 36, MAX_FEATS = 80000;
  // same estimate as Análisis (Google publishes no heights): 3 to 10 m from the roof area
  const altura = a => a < 40 ? 3 : a < 120 ? 4.5 : a < 400 ? 7 : 10;
  // colour by height, warm "poster" ramp
  const RAMP = [[3, "#f3dcae"], [6, "#eeb48b"], [10, "#e3866a"], [18, "#c85a5e"], [30, "#9b3b63"], [50, "#5e2a5c"]];
  const fmt = n => Math.round(n).toLocaleString("es-CO");
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));

  let mlP = null, dataP = null, m = null, sol3 = null, el = null, base = "osm", pending = null, verEdif = true, leyCerrada = false, VB = null, carga = 0;
  // 🏛️ Ibagué: pisos reales del Observatorio Catastral (mivuc.js) en lugar de la altura estimada; se recuerda en este equipo
  let usarCat = true; try { usarCat = localStorage.getItem("satTolima.cat3d") !== "0"; } catch (e) {}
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
  const FONDO = {osm:"#eae6dd", sat:"#4b5442", ibg:"#4b5442", claro:"#e8e8e6", topo:"#e9e7dc"};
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
    if (m.getSource("ov")) m.getSource("ov").setData(X?.feats || NOFEATS); else m.addSource("ov", {type:"geojson", data:X?.feats || NOFEATS});
    if (!X) return;
    const first = m.getLayer("edif") ? "edif" : undefined;
    (X.imgs || []).forEach((g, i) => { m.addSource("ov-img" + i, {type:"image", url:g.url, coordinates:g.c});
      m.addLayer({id:"ov-img" + i, type:"raster", source:"ov-img" + i, paint:{"raster-opacity":g.op, "raster-fade-duration":0}}, first); });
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
    if (!m.getSource("dem")) { m.addSource("dem", TERRAIN); m.setTerrain({source:"dem", exaggeration:(typeof Modelo3D !== "undefined" && m && Modelo3D.activo(m)) ? 1 : 1.3}); }
    if (!m.getSource("hs")) { m.addSource("hs", TERRAIN); m.addLayer({id:"hs", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.3, "hillshade-shadow-color":"#3a2f26"}}); }
    if (!m.getSource("edif")) m.addSource("edif", {type:"geojson", data:FC});
    if (!m.getLayer("edif")) m.addLayer({id:"edif", type:"fill-extrusion", source:"edif", paint:{
      "fill-extrusion-color":["interpolate", ["linear"], ["get", "h"], ...RAMP.flat()],
      "fill-extrusion-height":["get", "h"], "fill-extrusion-base":["coalesce", ["get", "base"], 0], "fill-extrusion-opacity":.95, "fill-extrusion-vertical-gradient":true}});
    m.setLayoutProperty("edif", "visibility", verEdif && !modelo() ? "visible" : "none");
    extras(); }
  // 🏠 buildings on/off, their legend box closed/open, ⬆ back to north
  function pintarEdif(){
    el.querySelector(".e3ed").classList.toggle("on", verEdif);
    el.querySelector(".e3l").hidden = !verEdif || leyCerrada;
    el.querySelector(".e3lo").hidden = !verEdif || !leyCerrada;
    if (m?.getLayer("edif")) m.setLayoutProperty("edif", "visibility", verEdif && !modelo() ? "visible" : "none"); sol3?.refresh(); }
  // 🛩️ the Alcaldía's photographic 3D model of Ibagué (modelo3d.js) inside this view; the estimated/catastro blocks hide while it shows
  const modelo = () => typeof Modelo3D !== "undefined" && !!m && Modelo3D.activo(m);
  async function toggleModelo(){
    const b = el.querySelector(".e3m3d"), note = el.querySelector(".e3n");
    if (modelo()) { Modelo3D.apagar(m); b.classList.remove("on"); pintarEdif(); return; }
    b.disabled = true; b.classList.add("on");
    try { await Modelo3D.encender(m, {onEstado:t => { note.textContent = t; }}); pintarEdif(); }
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
#edif3d .e3o button.e3sol.on{background:#ffd27a;color:#3b2500;border-color:#ffd27a}
#edif3d .sol-on .e3h{display:none}
@media (max-width:1000px){#edif3d .sol-on .e3l,#edif3d .sol-on .e3lo{display:none}}
@media (max-width:600px){#edif3d .e3h{display:none}#edif3d .e3b{flex-wrap:nowrap;overflow-x:auto;width:100%;scrollbar-width:none}#edif3d .e3b button{white-space:nowrap}#edif3d .e3l{font-size:11px;padding:6px 8px}}
</style>
<div class="e3t"><button type="button" class="e3x">← Volver al mapa</button><b>🏙️ Edificaciones en 3D</b><span class="e3o"><button type="button" class="e3ed on" title="Mostrar u ocultar las edificaciones">🏠 Edificaciones</button><button type="button" class="e3cat" hidden title="Ibagué: usar los pisos reales del Observatorio Catastral de la Alcaldía (MIVUC) en lugar de la altura estimada">🏛️ Catastro</button><button type="button" class="e3m3d" hidden title="Modelo 3D fotográfico de Ibagué 2025 de la Alcaldía (MIVUC, Falcon Precision) en esta misma vista, en lugar de los bloques de edificaciones">🛩️ Modelo 3D</button><button type="button" class="e3sol" title="Luz del sol a cualquier fecha y hora: sombras de edificaciones y montañas, amanecer y atardecer">☀️ Sol</button><button type="button" class="e3no" title="Girar el mapa para que el norte quede arriba">⬆ Norte</button><button type="button" class="e3cap" title="Guardar una imagen de esta vista con el emblema de la Cruz Roja Seccional Tolima">📷 Imagen</button></span><span class="e3b">${BASES.map(b => `<button type="button" data-b="${b.id}">${esc(b.n)}</button>`).join("")}</span></div>
<div class="e3m"><div id="edif3dmap" style="position:absolute;inset:0"></div><div class="e3p" hidden></div>
<button type="button" class="e3lo" hidden>🏠 Altura de las edificaciones</button><div class="e3l"><button type="button" class="e3lx" title="Cerrar">✕</button><b>Altura de las edificaciones</b><div class="e3g"></div><div class="e3k">${RAMP.map(r => `<span>${r[0]}${r === RAMP[RAMP.length - 1] ? "+" : ""} m</span>`).join("")}</div><div class="e3n">Cargando…</div></div>
<div class="e3h">Girar e inclinar: clic derecho y arrastrar · en celular, dos dedos</div></div>`;
    document.body.appendChild(el);
    el.querySelector(".e3x").onclick = close;
    el.querySelector(".e3ed").onclick = () => { verEdif = !verEdif; pintarEdif(); };
    el.querySelector(".e3m3d").onclick = toggleModelo;
    el.querySelector(".e3cat").onclick = () => { usarCat = !usarCat; try { localStorage.setItem("satTolima.cat3d", usarCat ? "1" : "0"); } catch (e) {}
      if (usarCat && !verEdif) { verEdif = true; pintarEdif(); }   // 🏛️ on with 🏠 off showed nothing: turning the catastro on shows the buildings too
      if (VB) edificaciones(); };
    el.querySelector(".e3lx").onclick = () => { leyCerrada = true; pintarEdif(); };
    el.querySelector(".e3lo").onclick = () => { leyCerrada = false; pintarEdif(); };
    el.querySelector(".e3sol").onclick = () => { if (!m || !window.Sol3D) return; sol3 ||= Sol3D.attach(m, el.querySelector(".e3m"), {edif:() => verEdif ? FC : null,
      onToggle:v => el.querySelector(".e3sol").classList.toggle("on", v)}); sol3.toggle(); };
    el.querySelector(".e3no").onclick = () => m?.easeTo({bearing:0, duration:800});
    el.querySelector(".e3cap").onclick = async ev => { const b = ev.currentTarget, t = b.textContent; b.disabled = true; b.textContent = "⏳ Imagen…";
      try { await captura(); } catch (e) { alert("No se pudo crear la imagen: " + e.message); } b.disabled = false; b.textContent = t; };
    el.querySelectorAll(".e3b button").forEach(b => b.onclick = () => setBase(b.dataset.b));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !el.hidden && !document.querySelector("dialog[open]")) close(); });
  }
  function close(){ sol3?.pause(); if (modelo()) { Modelo3D.apagar(m); el.querySelector(".e3m3d").classList.remove("on"); } if (el) el.hidden = true; document.documentElement.style.overflow = pending || ""; pending = null; }

  async function open(lmap, baseId, extra){
    if (!el) build();
    X = extra || null; pintarEdif();
    el.querySelector(".e3t b").textContent = X ? `🧭 ${X.titulo} en 3D` : "🏙️ Edificaciones en 3D";
    try { base = localStorage.getItem("satTolima.base3d") || ({sat:"sat", topo:"topo", ibg:"ibg"}[baseId] || "osm"); } catch (e) { base = "osm"; }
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
      m.on("click", "edif", e => { const p = e.features[0]?.properties; if (!p) return; popupEdif(FC.features[p.i], e.lngLat); });
      m.on("mouseenter", "edif", () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", "edif", () => m.getCanvas().style.cursor = "");
    } else { m.resize(); m.jumpTo(view);   // same map again: keep the tiles already loaded, only redraw the plan's layers
      { const st = BASES.find(x => x.id === base) || BASES[0]; if (m.getSource("base")?.tiles?.[0] !== st.t || !!m.getSource("orto") !== hayOrto(st)) setBase(base); }
      if (m.isStyleLoaded()) extras(); else m.once("idle", layers); }
    marcadores(); leyenda();
    // buildings of the area the 2D map shows (a margin around it so tilting does not show an empty edge)
    const dy = (v.getNorth() - v.getSouth()) * .25, dx = (v.getEast() - v.getWest()) * .25;
    VB = {s:v.getSouth() - dy, n:v.getNorth() + dy, w:v.getWest() - dx, e:v.getEast() + dx};
    await edificaciones();
  }
  async function edificaciones(){
    const b = VB, id = ++carga, note = el.querySelector(".e3n");
    const hayCat = typeof MIVUC !== "undefined" && MIVUC.cubre(b), bc = el.querySelector(".e3cat");
    bc.hidden = !hayCat; bc.classList.toggle("on", usarCat);
    const hay3d = typeof Modelo3D !== "undefined" && Modelo3D.cubre(b), m3 = el.querySelector(".e3m3d"); m3.hidden = !hay3d;
    if (!hay3d && modelo()) { Modelo3D.apagar(m); m3.classList.remove("on"); }
    let K; try { K = await known(); } catch (e) { K = {tes:null, b:[]}; }
    // 🏛️ catastro de Ibagué: un polígono por piso → losas de 3 m; las huellas estimadas o de OSM que caen dentro se quitan
    let cat = null, catErr = "";
    if (hayCat && usarCat) { note.textContent = "Cargando los pisos del catastro de Ibagué…";
      try { cat = await MIVUC.pisos(b, {max:60000, onProg:(k, n) => { if (id === carga) note.textContent = `Cargando los pisos del catastro de Ibagué… ${Math.round(100 * k / n)} %`; }}); }
      catch (e) { catErr = e.message; } }
    if (id !== carga) return;
    const enCat = cat?.f.length ? MIVUC.indice(cat.f) : null;
    const keys = [];
    for (let i = Math.floor(b.s * 20); i <= Math.floor(b.n * 20); i++) for (let j = Math.floor(b.w * 20); j <= Math.floor(b.e * 20); j++) { const k = `${i}_${j}`; if (!K.tes || K.tes.has(k)) keys.push(k); }
    const cx = (b.w + b.e) / 2, cy = (b.s + b.n) / 2;
    keys.sort((p, q) => { const d = k => { const [i, j] = k.split("_").map(Number); return ((i + .5) / 20 - cy) ** 2 + ((j + .5) / 20 - cx) ** 2; }; return d(p) - d(q); });
    const feats = cat ? MIVUC.losas(cat.f) : [], nCat = feats.length;
    const real = K.b.filter(r => r.e > b.w && r.w < b.e && r.n > b.s && r.s < b.n && !(enCat && enCat((r.w + r.e) / 2, (r.s + r.n) / 2)));
    for (const r of real) feats.push({type:"Feature", properties:{h:r.h, real:true, k:r.real}, geometry:{type:"Polygon", coordinates:[[...r.ring, r.ring[0]]]}});
    let est = 0;
    for (const bs of await Promise.all(keys.slice(0, MAX_TILES).map(tile))) for (const x of bs) {
      if (x.lat < b.s || x.lat > b.n || x.lon < b.w || x.lon > b.e || feats.length >= MAX_FEATS) continue;
      if (enCat && enCat(x.lon, x.lat)) continue;   // the catastro has its floors
      if (real.some(r => x.lon > r.w && x.lon < r.e && x.lat > r.s && x.lat < r.n && inside(x.lon, x.lat, r.ring))) continue;   // OSM has its height
      feats.push({type:"Feature", properties:{h:altura(x.a), real:false}, geometry:{type:"Polygon", coordinates:[ringOf(x)]}}); est++; }
    feats.forEach((f, i) => f.properties.i = i);
    let corr = 0; try { corr = aplicarCorrecciones(feats, await correcciones(b)); } catch (e) {}
    if (id !== carga) return;
    FC = {type:"FeatureCollection", features:feats};
    if (m.getSource("edif")) m.getSource("edif").setData(FC); else layers();
    sol3?.refresh();
    const big = keys.length > MAX_TILES || feats.length >= MAX_FEATS;
    const catTxt = cat ? (nCat ? `🏛️ <b>${fmt(nCat)}</b> pisos de construcciones del catastro de Ibagué (Observatorio Catastral MIVUC, Alcaldía), cada piso de 3 m${cat.parcial ? " (solo el centro: acérquese para ver todas)" : ""}. ` : "🏛️ El catastro de Ibagué no tiene construcciones en esta zona. ")
      : catErr ? `🏛️ No se pudo leer el catastro de Ibagué (${esc(catErr)}). ` : "";
    const otras = feats.length - nCat;
    note.innerHTML = feats.length ? `${catTxt}${otras ? `${fmt(otras)} edificaciones${cat ? " fuera del catastro" : ""}${real.length ? ` · <b>${fmt(real.length)}</b> con altura de OpenStreetMap` : ""}${corr ? ` · <b>${fmt(corr)}</b> corregidas por el equipo` : ""}; las demás (${fmt(est)}) con altura estimada por el tamaño del techo (3 a 10 m).` : ""}${big ? " <b>Área grande:</b> se muestran las del centro; acérquese para ver todas." : ""}<br>Fuentes: ${cat ? "Observatorio Catastral MIVUC (Alcaldía de Ibagué), " : ""}Google Open Buildings, Microsoft y OpenStreetMap (Overture Maps) · relieve exagerado 1,3×`
      : "No hay edificaciones detectadas en esta zona. Acérquese a un casco urbano o vereda poblada.";
  }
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
    if (p.cat) { new maplibregl.Popup({closeButton:true, maxWidth:"280px"}).setLngLat(ll).setHTML(`<b>🏛️ Construcción (catastro)</b><br>Piso <b>${p.piso}</b>: de ${fmt(p.base)} a ${fmt(p.h)} m<br><span style="color:#666">Observatorio Catastral MIVUC, Alcaldía de Ibagué: un polígono por piso; aquí cada piso mide 3 m.</span>`).addTo(m); return; }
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
  async function captura(){
    const mapa = await fotoMapa(), r = m.getContainer().getBoundingClientRect(), k = mapa.width / r.width;
    const HEAD = Math.round(58 * k), cv = document.createElement("canvas"); cv.width = mapa.width; cv.height = mapa.height + HEAD;
    const ctx = cv.getContext("2d"), F = (px, w = 400) => `${w} ${px * k}px Arial,Helvetica,sans-serif`;
    const cielo = ctx.createLinearGradient(0, HEAD, 0, HEAD + mapa.height * .5); cielo.addColorStop(0, "#9cc3e6"); cielo.addColorStop(1, "#e4eef6");
    ctx.fillStyle = cielo; ctx.fillRect(0, HEAD, cv.width, mapa.height);   // the WebGL sky is transparent (would turn black in the JPG)
    ctx.drawImage(mapa, 0, HEAD);
    // markers (symbols as SVG; emoji and labels as text)
    for (const mk of mks) { const e = mk.getElement(), q = e.getBoundingClientRect(); if (q.right < r.left || q.left > r.right || q.bottom < r.top || q.top > r.bottom) continue;
      const svg = e.querySelector("svg");
      if (svg) { try { const sr = svg.getBoundingClientRect(); ctx.drawImage(await svgImg(svg.outerHTML), (sr.left - r.left) * k, HEAD + (sr.top - r.top) * k, sr.width * k, sr.height * k); } catch {} }
      const txt = [...e.querySelectorAll("*")].filter(x => !x.closest("svg") && x.children.length === 0 && x.textContent.trim()).concat(e.children.length ? [] : [e]).filter(x => x.textContent.trim());
      for (const x of txt) { const xr = x.getBoundingClientRect(), cs = getComputedStyle(x), emo = /^\p{Extended_Pictographic}/u.test(x.textContent.trim());
        const cx = (xr.left + xr.width / 2 - r.left) * k, cy = HEAD + (xr.top + xr.height / 2 - r.top) * k;
        if (emo && !svg) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, Math.max(xr.width, xr.height) / 2 * k, 0, 7); ctx.fill(); ctx.strokeStyle = cs.borderColor || "#c8102e"; ctx.lineWidth = 2 * k; ctx.stroke(); }
        ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px Arial,Helvetica,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        if (!emo) { ctx.lineWidth = 3 * k; ctx.strokeStyle = "#fff"; ctx.lineJoin = "round"; ctx.strokeText(x.textContent.trim(), cx, cy); }
        ctx.fillStyle = cs.color || "#111"; ctx.fillText(x.textContent.trim(), cx, cy); } }
    // header
    ctx.fillStyle = "#c8102e"; ctx.fillRect(0, 0, cv.width, HEAD); ctx.fillStyle = "#0b2a5b"; ctx.fillRect(0, HEAD - 3 * k, cv.width, 3 * k);
    try { const lg = await cargarImg("emblema-cr-tolima.jpg"); ctx.fillStyle = "#fff"; ctx.fillRect(8 * k, 6 * k, 43 * k, 43 * k); ctx.drawImage(lg, 9 * k, 7 * k, 41 * k, 41 * k); } catch {}
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = "#fff";
    const titulo = X ? X.titulo : "Edificaciones en 3D";
    ctx.font = F(17, 700); ctx.fillText(titulo, 60 * k, 26 * k, cv.width - 330 * k);
    ctx.font = F(11.5); ctx.fillText("Vista 3D · SAT Tolima", 60 * k, 44 * k, cv.width - 330 * k);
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
      let y = cv.height - alto - 10 * k; const x = 10 * k;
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
    ctx.fillStyle = "#ffffffd0"; ctx.font = F(9); ctx.textAlign = "right"; const src = "Relieve: Mapzen/AWS · Edificaciones: Google, Microsoft, OpenStreetMap · Mapa base: " + (BASES.find(x => x.id === base)?.a || "").replace(/<[^>]+>/g, "");
    const tw = ctx.measureText(src).width; ctx.fillRect(cv.width - tw - 16 * k, cv.height - 16 * k, tw + 16 * k, 16 * k); ctx.fillStyle = "#333"; ctx.fillText(src, cv.width - 8 * k, cv.height - 5 * k);
    const blob = await new Promise(ok => cv.toBlob(ok, "image/jpeg", .9));
    const nombre = `3D ${titulo} ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "h")}.jpg`.replace(/[\\/:*?"<>|]/g, "-");
    const file = new File([blob], nombre, {type:"image/jpeg"});
    if (navigator.canShare?.({files:[file]}) && /Android|iPhone|iPad/i.test(navigator.userAgent)) { try { await navigator.share({files:[file], title:titulo}); return; } catch (e) { if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  window.Edif3D = {open};
})();
