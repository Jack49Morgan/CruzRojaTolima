// 🚁 Drone flight planner, part 3 of 3: the flight in 3D and through the drone's camera (operativo.html, 🧊 3D in the «Vuelo» tab).
// MapLibre + deck.gl (vendor/) are loaded the first time it opens. Relief from relieve.js at true scale (1×); buildings from the
// footprints of the Análisis tool with a height estimated from the roof area, only as a reference.
// Vuelo3D.abrir(v, R, {aviso}): v = the flight, R = {T: C.tiempos, P: C.perfil} as calculated by vuelo-dron.js
const Vuelo3D = (() => {
  const C = VueloCalc, $ = s => document.querySelector(s), ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  // Mini 4 Pro photo: 82.1° across the diagonal of a 4:3 frame → 55.2° from top to bottom
  const FOVV = 2 * Math.atan(Math.tan(C.DRON.fov / 2 * Math.PI / 180) * .6) * 180 / Math.PI;
  let libs = null, M = null, ov = null, st = null, box = null;
  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar la vista 3D (sin conexión).")); document.head.append(s); });
  const cargar = () => libs ||= (async () => { if (!window.maplibregl) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "vendor/maplibre-gl-5.24.1/maplibre-gl.css"; document.head.append(l); await script("vendor/maplibre-gl-5.24.1/maplibre-gl.js"); }
    if (!window.deck?.MapboxOverlay) await script("vendor/deck.gl-9.4.2/dist.min.js"); })().catch(e => { libs = null; throw e; });
  const ft = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  function caja(){
    if (box) return; box = document.createElement("div"); box.id = "v3box"; box.hidden = true;
    box.innerHTML = `<div id="v3cab"><b id="v3tit"></b><span id="v3modos"><button type="button" class="btn sm" data-m="cam">🎥 Cámara del dron</button><button type="button" class="btn sm" data-m="seg">🚁 Seguir</button><button type="button" class="btn sm" data-m="gen">🗺️ General</button></span><button type="button" class="btn sm" id="v3cer">✕ Cerrar</button></div>
      <div id="v3marco"><div id="v3mapa"></div><div id="v3est"></div></div>
      <div id="v3pie"><button type="button" class="btn red" id="v3play" aria-label="Reproducir">▶</button><input type="range" id="v3sl" min="0" step="0.1" aria-label="Momento del vuelo"><select id="v3x" aria-label="Velocidad">${[1, 2, 4, 8].map(k => `<option value="${k}" ${k === 2 ? "selected" : ""}>${k}×</option>`).join("")}</select><div id="v3leer"></div></div>`;
    document.body.append(box); $("#v3cer").onclick = cerrar;
    box.querySelectorAll("[data-m]").forEach(b => b.onclick = () => modo(b.dataset.m));
    $("#v3play").onclick = () => andar(!st.on); $("#v3sl").oninput = e => { andar(false); st.t = +e.target.value; pinta(); }; $("#v3x").onchange = e => st.x = +e.target.value;
    addEventListener("resize", () => { if (!box.hidden) medida(); });
    document.addEventListener("keydown", e => { if (box.hidden) return; if (e.key === "Escape") cerrar(); if (e.key === " " && !/BUTTON|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); andar(!st.on); } });
  }
  function cerrar(){ andar(false); box.hidden = true; }
  // the camera view keeps the 4:3 shape of the photo
  function medida(){ const m = $("#v3marco"), d = $("#v3mapa"), W = m.clientWidth, H = m.clientHeight; if (st?.modo === "cam") { const w = Math.min(W, H * 4 / 3); d.style.cssText = `width:${w}px;height:${w * 3 / 4}px`; } else d.style.cssText = "width:100%;height:100%"; M?.resize(); }
  async function mapa(c){
    const ML = window.maplibregl;
    M = Memoria3D.crear({container:"v3mapa", center:[c[1], c[0]], zoom:16, pitch:60, maxPitch:150, maxZoom:22, centerClampedToGround:false, attributionControl:{compact:true}, pixelRatio:Math.min(devicePixelRatio || 1, 1.5), fadeDuration:0,
      style:{version:8, sources:{sat:{type:"raster", tiles:[ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize:256, maxzoom:18, attribution:"Imágenes © Esri, Vantor (Maxar)"}, dem:Relieve.fuente(Relieve.zmax()), ed:{type:"geojson", data:{type:"FeatureCollection", features:[]}}},
        layers:[{id:"fondo", type:"background", paint:{"background-color":"#dfeaf5"}}, {id:"sat", type:"raster", source:"sat"},
          {id:"ed", type:"fill-extrusion", source:"ed", minzoom:14, paint:{"fill-extrusion-height":["get", "h"], "fill-extrusion-color":"#e9dcc6", "fill-extrusion-opacity":.9}}],
        sky:{"sky-color":"#7fb6e8", "horizon-color":"#dfeaf5", "fog-color":"#dfeaf5", "sky-horizon-blend":.5, "horizon-fog-blend":.35, "fog-ground-blend":.9}}});
    M.addControl(new ML.NavigationControl({visualizePitch:true}), "top-right"); await new Promise(ok => M.once("load", ok)); M.setTerrain({source:"dem", exaggeration:1}); document.querySelector("#v3mapa .maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    ov = new window.deck.MapboxOverlay({interleaved:true, layers:[]}); M.addControl(ov);
  }
  // buildings near the route (0.05° files of data/analisis/edif)
  async function edificios(v){
    const P = v.wps.map(w => w.p), g = .004, s = Math.min(...P.map(p => p[0])) - g, n = Math.max(...P.map(p => p[0])) + g, w = Math.min(...P.map(p => p[1])) - g, e = Math.max(...P.map(p => p[1])) + g, F = [], ks = [];
    for (let i = Math.floor(s / .05); i <= Math.floor(n / .05); i++) for (let j = Math.floor(w / .05); j <= Math.floor(e / .05); j++) ks.push([i, j]);
    if (ks.length <= 6) for (const [i, j] of ks) try { const d = await (await fetch(`data/analisis/edif/${i}_${j}.json`)).json();
      for (const b of d.b) { let y = i * 50000 + b[0], x = j * 50000 + b[1]; if (y / 1e6 < s || y / 1e6 > n || x / 1e6 < w || x / 1e6 > e) continue; const r = b[6], a = b[2], c = []; for (let k = 0; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; c.push([x / 1e6, y / 1e6]); } c.push(c[0]); F.push({type:"Feature", properties:{h:a < 40 ? 3 : a < 120 ? 4.5 : a < 400 ? 7 : 10}, geometry:{type:"Polygon", coordinates:[c]}}); } } catch {}
    M?.getSource("ed")?.setData({type:"FeatureCollection", features:F}); return F.length;
  }
  async function abrir(v, R, X){
    caja(); box.hidden = false; $("#v3tit").textContent = "🚁 " + v.n; $("#v3est").textContent = "Cargando la vista 3D…"; $("#v3est").hidden = false;
    const base = v.desp ? await Relieve.altura(...v.desp).catch(() => null) : null;
    st = {v, R, t:0, x:+$("#v3x").value, on:false, modo:"seg", z0:base ?? v.dz ?? v.wps[0].z ?? 0, raf:0}; $("#v3sl").max = R.T.mision; $("#v3sl").value = 0; $("#v3play").textContent = "▶";
    try { await cargar(); if (!M) await mapa(v.wps[0].p); } catch (e) { cerrar(); return X.aviso(e.message); }
    $("#v3est").hidden = true; ruta(); modo("seg"); edificios(v);
  }
  const pos = q => [q.p[1], q.p[0], q.h + st.z0];
  function capas(){
    const {v, R} = st, D = window.deck, e = C.estado(v, R.P.C, R.T, st.t), L = [], T = st.v.wps.length;
    if (st.modo !== "cam") { L.push(new D.PathLayer({id:"ruta", data:[{path:st.path}], getPath:d => d.path, getColor:[255, 140, 0], getWidth:3, widthUnits:"pixels", widthMinPixels:3}),
      new D.LineLayer({id:"palos", data:T < 160 ? st.palos : [], getSourcePosition:d => d[0], getTargetPosition:d => d[1], getColor:[255, 255, 255, 150], getWidth:1.2}),
      new D.ScatterplotLayer({id:"pts", data:st.pts, getPosition:d => d, getFillColor:[11, 42, 91], getLineColor:[255, 255, 255], stroked:true, lineWidthUnits:"pixels", getLineWidth:1.5, radiusUnits:"pixels", getRadius:T < 160 ? 5 : 3, billboard:true}),
      new D.ScatterplotLayer({id:"dron", data:[e], getPosition:pos, getFillColor:[227, 0, 27], getLineColor:[255, 255, 255], stroked:true, lineWidthUnits:"pixels", getLineWidth:2.5, radiusUnits:"pixels", getRadius:9, billboard:true, updateTriggers:{getPosition:st.t}}),
      new D.LineLayer({id:"mira", data:[mira(e)], getSourcePosition:d => d[0], getTargetPosition:d => d[1], getColor:[31, 111, 178], getWidth:3, updateTriggers:{getSourcePosition:st.t, getTargetPosition:st.t}})); }
    ov.setProps({layers:L});
  }
  // height above the ground, from the profile already calculated
  function suelo(t){ const {R} = st, T = R.T, Q = R.P.Q; let i = 0, d = 0; while (i + 1 < T.lleg.length && t >= T.lleg[i + 1]) d += T.lens[i++] || 0; if (i + 1 < T.lleg.length && t > T.sal[i]) d += T.lens[i] * (t - T.sal[i]) / Math.max(.01, T.lleg[i + 1] - T.sal[i]);
    return Q[Math.max(0, Math.min(Q.length - 1, Math.round(d / (T.largo || 1) * (Q.length - 1))))]?.agl ?? null; }
  const mira = e => { const a = e.g * Math.PI / 180, l = 25, q = C.mover(e.p, e.r, l * Math.cos(a)); return [pos(e), [q[1], q[0], e.h + st.z0 + l * Math.sin(a)]]; };
  function ruta(){ const {v, R} = st; st.path = R.P.C.map(pos); st.pts = v.wps.map(w => [w.p[1], w.p[0], C.rel(v, w) + st.z0]); st.palos = v.wps.map((w, i) => [st.pts[i], [w.p[1], w.p[0], w.z ?? st.z0]]); }
  function modo(m){ st.modo = m; box.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("on", b.dataset.m === m)); box.classList.toggle("cam", m === "cam"); medida();
    M.setVerticalFieldOfView(m === "cam" ? FOVV : 36.87);
    if (m === "gen") { const b = new window.maplibregl.LngLatBounds(); for (const w of st.v.wps) b.extend([w.p[1], w.p[0]]); if (st.v.desp) b.extend([st.v.desp[1], st.v.desp[0]]); const o = M.cameraForBounds(b, {padding:60, bearing:20}); M.jumpTo({...o, zoom:Math.min(18, o.zoom - .6), pitch:58, bearing:20, elevation:st.z0}); }
    pinta(); }
  function pinta(){
    const {v, R} = st, e = C.estado(v, R.P.C, R.T, st.t), ML = window.maplibregl, alt = e.h + st.z0;
    // the camera at the drone, looking at a point about where its axis meets the ground (straight down needs a small step so the top of the frame is still the heading)
    if (st.modo === "cam") { const g = Math.max(-89.9, Math.min(60, e.g)), a = g * Math.PI / 180, d = g < -4 ? Math.max(20, Math.min(2000, (suelo(st.t) ?? 60) / Math.sin(-a))) : 400, q = C.mover(e.p, e.r, d * Math.cos(a));
      M.jumpTo({...M.calculateCameraOptionsFromTo(new ML.LngLat(e.p[1], e.p[0]), alt, new ML.LngLat(q[1], q[0]), alt + d * Math.sin(a)), bearing:e.r}); }
    if (st.modo === "seg") { const q = C.mover(e.p, e.r + 180, 70); M.jumpTo(M.calculateCameraOptionsFromTo(new ML.LngLat(q[1], q[0]), alt + 38, new ML.LngLat(e.p[1], e.p[0]), alt)); }
    capas(); const z = suelo(st.t); $("#v3sl").value = st.t; $("#v3leer").textContent = `${ft(st.t)} de ${ft(R.T.mision)} · punto ${e.i + 1} · ${Math.round(e.h)} m sobre el despegue${z != null ? ` · ${Math.round(z)} m sobre el suelo` : ""} · cámara ${Math.round(e.g)}°`;
  }
  function andar(on){ if (!st) return; st.on = on; if (box) $("#v3play").textContent = on ? "⏸" : "▶"; cancelAnimationFrame(st.raf); if (!on) return; if (st.t >= st.R.T.mision - .05) st.t = 0; let u = performance.now();
    const paso = n => { if (!st.on) return; st.t = Math.min(st.R.T.mision, st.t + Math.min(.2, (n - u) / 1000) * st.x); u = n; pinta(); if (st.t >= st.R.T.mision) return andar(false); st.raf = requestAnimationFrame(paso); }; st.raf = requestAnimationFrame(paso); }
  return {abrir, _prueba:() => ({M, st})};
})();
