// 🤖 Detección con IA en Análisis espacial: small AI models that run in this browser (geoai.js 1.0.8, MIT, Decision Labs, on
// Transformers.js / ONNX Runtime with WebGPU or WASM) look at the imagery of the analysed area and find vehicles, buildings and
// land cover (trees, roads, built-up, crops, water…). Nothing is sent to a server: the models are downloaded once from Hugging
// Face (geobase/*) and cached by the browser; the imagery is read tile by tile.
// Imagery: the Alcaldía de Ibagué 2025 orthophoto (~7 cm, MIVUC / Falcon Precision, CORS ok) when the whole area is inside it,
// otherwise Esri World Imagery (~50 cm). Detections are made on small pieces of the area at full resolution (a whole area
// squeezed into one image makes cars too small to see) and pieces are joined again (objects cut by a piece edge are merged).
// Needs the importmap in analisis.html ("geoai", "@huggingface/transformers").
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const IA = (() => {
  const ESRI_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  const ORTO = typeof MIVUC !== "undefined" ? MIVUC.ORTO.u : null;
  // z: zoom of the imagery per source; pz: piece size in tiles (256 px each); max: largest area in km² per source
  const TAREAS = {
    // WALDO 3.0 (YOLOv8m, drone and aerial imagery): light vehicles, trucks, buses, bikes/motorbikes, people, boats… (the
    // "car-detection" model of geoai.js found almost nothing on the 7 cm orthophoto or on Esri, tested at zoom 17 to 21)
    car:{id:"object-detection", n:"Vehículos y personas", e:"🚗", kind:"det", z:{orto:20, esri:19}, pz:2, max:{orto:.25, esri:.6}, col:"#ff2d55", what:"vehículos"},
    bld:{id:"building-detection", dtype:"q8", n:"Edificaciones", e:"🏠", kind:"det", z:{orto:19, esri:18}, pz:3, max:{orto:1, esri:3}, col:"#ff9100", what:"edificaciones"},
    lc:{id:"land-cover-classification", dtype:"fp32", n:"Cobertura del suelo", e:"🌳", kind:"lc", z:{orto:18, esri:18}, pz:4, max:{orto:1.5, esri:1.5}},
  };
  // land-cover classes of the model (OpenEarthMap): Spanish name, colour, group for "urbano / rural"
  const LC = {
    "tree":["Árboles", "#1b7f3b", "verde"], "rangeland":["Pastos y rastrojo", "#c9d76b", "verde"], "agriculture land":["Cultivos", "#f096ff", "verde"],
    "bareland":["Suelo desnudo", "#b08b5a", "otro"], "water":["Agua", "#1e88e5", "otro"],
    "developed space":["Espacio construido (patios, andenes, plazas)", "#9e9e9e", "urb"], "road":["Vías", "#455a64", "urb"], "buildings":["Edificaciones", "#c8102e", "urb"],
  };
  const lcOf = c => LC[c] || [String(c), "#7e57c2", "otro"];
  // WALDO classes: Spanish name, colour, counted as vehicle
  const OBJ = {LightVehicle:["Carros y camionetas", "#ff2d55", 1], Truck:["Camiones", "#ff6d00", 1], Bus:["Buses", "#ffab00", 1], Bike:["Motos y bicicletas", "#d500f9", 1],
    Person:["Personas", "#00e5ff", 0], Boat:["Embarcaciones", "#2979ff", 1], Digger:["Maquinaria", "#a1887f", 1], Container:["Contenedores", "#8d6e63", 0],
    Gastank:["Tanques", "#78909c", 0], "Utility Pole":["Postes", "#b0bec5", 0], SolarPanels:["Paneles solares", "#1de9b6", 0], Building:["Edificaciones", "#ff9100", 0]};
  const objOf = l => OBJ[l] || [String(l || "Objeto"), "#ff2d55", 0];

  // ---------- area helpers (zone = {polys:[[outer, ...holes]]}, rings in [lat, lon]) ----------
  const R = 6378137, lon2x = (lo, z) => (lo + 180) / 360 * 2 ** z,
    lat2y = (la, z) => (1 - Math.log(Math.tan(la * Math.PI / 180) + 1 / Math.cos(la * Math.PI / 180)) / Math.PI) / 2 * 2 ** z,
    x2lon = (x, z) => x / 2 ** z * 360 - 180, y2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  function box(polys){ let s = 90, w = 180, n = -90, e = -180;
    for (const p of polys) for (const [la, lo] of p[0]) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); } return {s, w, n, e}; }
  function inRing(la, lo, r){ let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [yi, xi] = r[i], [yj, xj] = r[j];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; }
  const inZona = (polys, la, lo) => polys.some(p => inRing(la, lo, p[0]) && !p.slice(1).some(h => inRing(la, lo, h)));
  function ringM2(r){ if (r.length < 3) return 0; const k = Math.cos(r[0][0] * Math.PI / 180) * 111320, ky = 110574; let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][1] * k * r[i][0] * ky - r[i][1] * k * r[j][0] * ky; return Math.abs(a / 2); }
  const zonaM2 = polys => polys.reduce((s, p) => s + ringM2(p[0]) - p.slice(1).reduce((h, r) => h + ringM2(r), 0), 0);
  const fuenteDe = polys => { const b = box(polys); return ORTO && b.w > ORTO.b[0] && b.e < ORTO.b[2] && b.s > ORTO.b[1] && b.n < ORTO.b[3] ? "orto" : "esri"; };
  const FUENTES = {orto:{n:"Ortofoto de la Alcaldía de Ibagué 2025 (~7 cm)", c:"Ortofoto © Alcaldía de Ibagué (MIVUC) · Falcon Precision"},
    esri:{n:"Imagen satelital Esri (~50 cm, puede tener varios años)", c:"Imagen © Esri, Maxar, Earthstar Geographics"}};

  // the area cut in square pieces aligned to the imagery tiles; only pieces that touch the area
  function piezas(polys, z, pz){ const b = box(polys), out = [];
    const x0 = Math.floor(lon2x(b.w, z) / pz) * pz, x1 = Math.ceil(lon2x(b.e, z) / pz) * pz, y0 = Math.floor(lat2y(b.n, z) / pz) * pz, y1 = Math.ceil(lat2y(b.s, z) / pz) * pz;
    for (let y = y0; y < y1; y += pz) for (let x = x0; x < x1; x += pz) {
      const w = x2lon(x, z), e = x2lon(x + pz, z), n = y2lat(y, z), s = y2lat(y + pz, z);
      // touches the area: any of 5×5 sample points inside, or an area vertex inside the piece
      let toca = false;
      for (let i = 0; i <= 4 && !toca; i++) for (let j = 0; j <= 4 && !toca; j++) toca = inZona(polys, s + (n - s) * i / 4, w + (e - w) * j / 4);
      if (!toca) toca = polys.some(p => p[0].some(([la, lo]) => la > s && la < n && lo > w && lo < e));
      if (toca) { const d = (e - w) * 1e-4;   // a hair inside, so the neighbouring tiles are not fetched
        out.push({w, e, n, s, gj:{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[[[w + d, s + d], [e - d, s + d], [e - d, n - d], [w + d, n - d], [w + d, s + d]]]}}}); } }
    return out; }

  // ---------- models ----------
  let libP = null; const pipes = {};
  const lib = () => libP ||= import("geoai").then(m => m.geoai).catch(e => { libP = null; throw new Error("No se pudo cargar la librería de IA (" + (e.message || e) + ")."); });
  const proveedor = f => f === "orto" ? {provider:"tms", baseUrl:ORTO.t, attribution:FUENTES.orto.c} : {provider:"esri"};
  async function pipe(t, f, prog){ const k = t.id + "|" + f; if (pipes[k]) return pipes[k];
    const geoai = await lib(), files = {};
    const progress_callback = p => { if (p.status !== "progress" || !p.total) return; files[p.file] = [p.loaded, p.total];
      const v = Object.values(files), lo = v.reduce((a, x) => a + x[0], 0), to = v.reduce((a, x) => a + x[1], 0);
      prog(`Descargando el modelo (solo la primera vez): ${(lo / 1e6).toFixed(0)} de ${(to / 1e6).toFixed(0)} MB…`, lo / to); };
    // geoai.js replaces the task's default precision when modelParams is given, so it is set per task
    pipes[k] = geoai.pipeline([{task:t.id, modelParams:{progress_callback, ...(t.dtype ? {dtype:t.dtype} : {})}}], proveedor(f)).catch(e => { delete pipes[k]; throw e; });
    return pipes[k]; }

  // ---------- results ----------
  const coords = g => g?.type === "Polygon" ? g.coordinates[0] : g?.type === "MultiPolygon" ? g.coordinates.flatMap(p => p[0]) : [];
  function bboxF(f){ const c = coords(f.geometry); if (!c.length) return null; let w = 180, e = -180, s = 90, n = -90;
    for (const [x, y] of c) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); } return {w, e, s, n}; }
  // objects cut by a piece edge show up twice: join boxes of different pieces that touch (≤ 40 cm apart)
  function unir(dets){ const tol = .4 / 111320;
    const toca = (a, b) => a.w <= b.e + tol && b.w <= a.e + tol && a.s <= b.n + tol && b.s <= a.n + tol;
    const out = [];
    for (const d of dets) { const m = out.find(o => o.pz !== d.pz && o.label === d.label && toca(o.b, d.b));
      if (m) { m.b = {w:Math.min(m.b.w, d.b.w), e:Math.max(m.b.e, d.b.e), s:Math.min(m.b.s, d.b.s), n:Math.max(m.b.n, d.b.n)}; m.score = Math.max(m.score ?? 0, d.score ?? 0); m.n++; }
      else out.push({...d, n:1}); }
    return out; }
  const boxGj = (b, props) => ({type:"Feature", properties:props, geometry:{type:"Polygon", coordinates:[[[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n], [b.w, b.s]]]}});

  // run one task over the area. prog(text, fraction|null)
  async function correr(clave, polys, prog = () => {}, opts = {}){
    const t = TAREAS[clave], f = opts.fuente || fuenteDe(polys), z = opts.z || t.z[f], km2 = zonaM2(polys) / 1e6;
    if (!opts.sinLimite && km2 > t.max[f]) throw new Error(`El área (${km2.toFixed(2)} km²) es muy grande para ${t.n.toLowerCase()}: máximo ${t.max[f]} km² con esta imagen. Dibuje un área más pequeña.`);
    const t0 = performance.now(), p = await pipe(t, f, prog), ps = piezas(polys, z, opts.pz || t.pz);
    const dets = [], lc = [];
    for (let i = 0; i < ps.length; i++) {
      if (opts.cancelado?.()) throw new Error("Cancelado.");
      prog(`Analizando la imagen: parte ${i + 1} de ${ps.length}…`, i / ps.length);
      const r = await p.inference({inputs:{polygon:ps[i].gj}, postProcessingParams:t.id === "object-detection" ? {confidence:opts.conf || .5} : {}, mapSourceParams:{zoomLevel:z}});
      if (t.kind === "det") for (const ft of r.detections?.features || []) { const b = bboxF(ft); if (b) dets.push({b, pz:i, score:ft.properties?.score ?? ft.properties?.confidence, label:ft.properties?.label}); }
      else { let fc = r.detections || r.masks; if (Array.isArray(fc)) fc = fc.flatMap((c, k) => (c.features || []).map(ft => ({...ft, clase:ft.properties?.class ?? k})));
        else fc = (fc?.features || []).map(ft => ({...ft, clase:ft.properties?.class})); lc.push({pieza:ps[i], fs:fc}); }
    }
    const out = {clave, t, fuente:f, z, km2, partes:ps.length, secs:(performance.now() - t0) / 1000};
    if (t.kind === "det") {
      // whole objects whose centre falls inside the area
      // (WALDO also boxes whole buildings: left out, the building tools do that better)
      out.objs = unir(dets.filter(d => !(clave === "car" && /^(Building|Utility Pole)$/.test(d.label)))).filter(o => inZona(polys, (o.b.s + o.b.n) / 2, (o.b.w + o.b.e) / 2));
      out.fc = {type:"FeatureCollection", features:out.objs.map(o => boxGj(o.b, {tipo:o.label ? objOf(o.label)[0] : t.n, confianza:o.score != null ? Math.round(o.score * 100) / 100 : null}))};
      if (clave === "car") { out.por = {}; for (const o of out.objs) out.por[o.label] = (out.por[o.label] || 0) + 1;
        out.veh = out.objs.filter(o => objOf(o.label)[2]).length; out.per = out.por.Person || 0; }
    } else {
      // % per class: sample points every ~2 m (at most ~40 000) inside the area, each counted in the class polygon that holds it
      const b = box(polys), m2 = zonaM2(polys), paso = Math.max(Math.sqrt(m2 / 40000), 2) / 111320, cnt = {}; let tot = 0;
      const idx = lc.flatMap(x => x.fs.map(ft => ({c:ft.clase, b:bboxF(ft), g:ft.geometry, pz:x.pieza})));
      const dentro = (g, la, lo) => { const ps2 = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        return ps2.some(pp => { const rr = pp.map(r => r.map(([x, y]) => [y, x])); return inRing(la, lo, rr[0]) && !rr.slice(1).some(h => inRing(la, lo, h)); }); };
      for (let la = b.s + paso / 2; la < b.n; la += paso) for (let lo = b.w + paso / 2; lo < b.e; lo += paso / Math.cos(la * Math.PI / 180)) {
        if (!inZona(polys, la, lo)) continue; tot++;
        const hit = idx.find(x => x.b && la >= x.b.s && la <= x.b.n && lo >= x.b.w && lo <= x.b.e && dentro(x.g, la, lo));
        const c = hit ? hit.c : "_"; cnt[c] = (cnt[c] || 0) + 1; }
      const clasif = tot - (cnt._ || 0);
      out.pct = Object.entries(cnt).filter(([c]) => c !== "_").map(([c, n]) => [c, 100 * n / Math.max(1, clasif)]).sort((a, b2) => b2[1] - a[1]);
      out.sinClase = tot ? 100 * (cnt._ || 0) / tot : 0;
      const g = {urb:0, verde:0, otro:0}; for (const [c, p2] of out.pct) g[lcOf(c)[2]] += p2; out.grupos = g;
      out.fc = {type:"FeatureCollection", features:idx.map(x => ({type:"Feature", properties:{clase:lcOf(x.c)[0]}, geometry:x.g}))};
    }
    out.secs = (performance.now() - t0) / 1000;
    return out; }

  return {TAREAS, LC, lcOf, OBJ, objOf, FUENTES, fuenteDe, zonaM2, piezas, correr, lib, webgpu:!!navigator.gpu};
})();

// ---------- Análisis page: card in the results + layer on the map ----------
const IA_UI = {capa:null, res:{}, busy:false, stop:false};
function iaCapa(){ if (!IA_UI.capa) IA_UI.capa = L.layerGroup().addTo(map); return IA_UI.capa; }
function iaLimpiar(){ IA_UI.capa?.clearLayers(); IA_UI.res = {}; IA_UI.stop = true; }
function htmlIA(r){
  const polys = r.zona.polys, f = IA.fuenteDe(polys), km2 = r.area / 1e6;
  const btn = k => { const t = IA.TAREAS[k], ok = km2 <= t.max[f];
    return `<button type="button" class="btn${ok ? "" : " off"}" data-ia="${k}" ${ok ? "" : `title="Área muy grande: máximo ${t.max[f]} km²"`}>${t.e} ${esc(t.n)}</button>`; };
  return `<h3>🤖 Detección con IA <span class="src2">· sobre la imagen, en este equipo</span></h3>
    <div class="mini">Imagen: <b>${esc(IA.FUENTES[f].n)}</b>.${f === "esri" && typeof MIVUC !== "undefined" ? " Con esta imagen los vehículos casi no se ven: en Ibagué urbana se usa la ortofoto de la Alcaldía, donde sí funcionan." : ""}</div>
    <div class="row">${btn("car")}${btn("lc")}${btn("bld")}</div>
    <div id="iastat" class="hint" hidden></div>
    <div id="iares"></div>
    <div class="fu2">Modelos de IA abiertos (geoai.js, Decision Labs, MIT) que corren en este navegador: no se envía nada a un servidor. La primera vez se descarga cada modelo (de 10 a 100 MB) y queda guardado. Áreas máximas: vehículos y personas ${IA.TAREAS.car.max[f]} km², edificaciones ${IA.TAREAS.bld.max[f]} km², cobertura ${IA.TAREAS.lc.max[f]} km². Son conteos automáticos: revíselos sobre la imagen (prenda el mapa base Satélite u Ortofoto Ibagué).</div>`; }
function bindIA(r){
  iaLimpiar(); IA_UI.stop = false;
  $$("#res [data-ia]").forEach(b => b.onclick = async () => {
    if (IA_UI.busy || b.classList.contains("off")) { if (b.classList.contains("off")) toast(b.title); return; }
    const k = b.dataset.ia, t = IA.TAREAS[k], st = $("#iastat"), zona = r.zona;
    IA_UI.busy = true; IA_UI.stop = false; $$("#res [data-ia]").forEach(x => x.disabled = true); st.hidden = false;
    const prog = (txt, fr) => { if (S.result === r) st.innerHTML = `<span class="spin"></span> ${esc(txt)}${fr != null ? ` (${Math.round(fr * 100)} %)` : ""}`; };
    prog("Cargando la IA…");
    try { const o = await IA.correr(k, zona.polys, prog, {cancelado:() => IA_UI.stop || S.result !== r});
      if (S.result !== r) return;
      IA_UI.res[k] = o; r.ia = IA_UI.res; iaPintar(); st.hidden = true; }
    catch (e) { console.error(e); if (S.result === r) st.innerHTML = `⚠️ ${esc(e.message || e)}`; }
    finally { IA_UI.busy = false; $$("#res [data-ia]").forEach(x => x.disabled = false); } }); }
function iaPintar(){
  const g = iaCapa(); g.clearLayers(); const h = [];
  const o = IA_UI.res, fmtS = s => s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`;
  if (o.lc) { const lc = o.lc;
    L.geoJSON(lc.fc, {style:ft => { const c = Object.entries(IA.LC).find(([, v]) => v[0] === ft.properties.clase)?.[1][1] || "#7e57c2";
      return {color:c, weight:.6, fillColor:c, fillOpacity:.38}; }, interactive:false}).addTo(g);
    const gr = lc.grupos;
    h.push(`<div class="mini" style="margin-top:8px"><b>🌳 Cobertura con IA</b> · ${fmt1(lc.km2 * 100)} ha · ${fmtS(lc.secs)}</div>
      <div class="kpis k3"><div class="kpi"><div class="v">${fmt(gr.urb)} %</div><div class="l">urbano: edificaciones, vías y espacio construido</div></div>
        <div class="kpi"><div class="v">${fmt(gr.verde)} %</div><div class="l">verde: árboles, pastos y cultivos</div></div>
        <div class="kpi"><div class="v">${fmt((lc.pct.find(x => x[0] === "tree") || [0, 0])[1])} %</div><div class="l">cubierto por árboles</div></div></div>
      <div class="stack">${lc.pct.map(([c, p]) => `<i style="width:${p}%;background:${IA.lcOf(c)[1]}" title="${esc(IA.lcOf(c)[0])} ${fmt1(p)} %"></i>`).join("")}</div>
      ${lc.pct.filter(x => x[1] >= .5).map(([c, p]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${IA.lcOf(c)[1]}"></span>${esc(IA.lcOf(c)[0])}</span><span class="nb">${fmt1(p)} % · ${fmtArea(lc.km2 * 1e6 * p / 100)}</span></div>`).join("")}
      <div class="fu2">Modelo geobase/land-cover-classification (OpenEarthMap) sobre ${esc(IA.FUENTES[lc.fuente].n)}, zoom ${lc.z}.${lc.sinClase > 5 ? ` ${fmt(lc.sinClase)} % del área quedó sin clasificar.` : ""}</div>`); }
  for (const k of ["car", "bld"]) { const d = o[k]; if (!d) continue; const t = d.t;
    L.geoJSON(d.fc, {style:ft => { const c = k === "car" ? (Object.values(IA.OBJ).find(v => v[0] === ft.properties.tipo) || [0, t.col])[1] : t.col; return {color:c, weight:2, fillOpacity:.12}; },
      onEachFeature:(ft, l) => l.bindPopup(popCard(`${t.e} ${esc(ft.properties.tipo || t.n)} (IA)`, "Detectado por la IA en la imagen",
        [popRow("Confianza", ft.properties.confianza != null ? `${fmt(ft.properties.confianza * 100)} %` : "")], esc(IA.FUENTES[d.fuente].c)), {className:"an"})}).addTo(g);
    if (k === "car") {
      const filas = Object.entries(d.por).sort((a, b) => b[1] - a[1]);
      h.push(`<div class="kpis"><div class="kpi red"><span class="e">🚗</span><div class="v">${fmt(d.veh)}</div><div class="l">vehículos (carros, motos, camiones, buses)</div></div>
        <div class="kpi"><span class="e">🚶</span><div class="v">${fmt(d.per)}</div><div class="l">personas visibles en la imagen</div></div></div>
        ${filas.map(([l, n]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${IA.objOf(l)[1]}"></span>${esc(IA.objOf(l)[0])}</span><span class="nb">${fmt(n)}</span></div>`).join("")}
        <div class="fu2">Modelo WALDO 3.0 (YOLOv8, imágenes de dron y aéreas) sobre ${esc(IA.FUENTES[d.fuente].n)}, zoom ${d.z} · ${fmt1(d.km2 * 100)} ha en ${d.partes} partes · ${fmtS(d.secs)}. Es lo que había el día de la foto, no ahora. Bajo árboles o techos no se ve.</div>`);
    } else h.push(`<div class="kpis" style="grid-template-columns:auto 1fr;align-items:center"><div class="kpi" style="min-width:110px"><span class="e">${t.e}</span><div class="v">${fmt(d.objs.length)}</div><div class="l">${esc(t.what)}</div></div>
      <div class="hint">Techos que la IA ve en la imagen (rectángulos). En zonas densas se le escapan techos pegados: el conteo de arriba (Google, Microsoft, OSM) o la cobertura con IA son más completos. ${fmt1(d.km2 * 100)} ha en ${d.partes} partes · ${fmtS(d.secs)}.</div></div>`); }
  if (Object.keys(o).length) h.push(`<div class="row" style="margin-top:6px"><button type="button" class="btn sm" id="iagj">⬇ Resultados IA (GeoJSON)</button><button type="button" class="btn sm" id="iaclr">Quitar del mapa</button></div>`);
  $("#iares").innerHTML = h.join("");
  if ($("#iagj")) $("#iagj").onclick = () => descargar(new Blob([JSON.stringify({type:"FeatureCollection", features:Object.values(o).flatMap(d => d.fc.features.map(ft => ({...ft, properties:{capa:d.t.n, ...ft.properties}})))})], {type:"application/geo+json"}), archivo(S.result?.zona.label || "area") + "-ia.geojson");
  if ($("#iaclr")) $("#iaclr").onclick = () => { IA_UI.res = {}; if (S.result) S.result.ia = null; iaPintar(); };
}
function textoIA(r){ const o = r.ia; if (!o) return []; const l = [];
  if (o.car) l.push(`🚗 Vehículos detectados con IA: ${fmt(o.car.veh)} · 🚶 personas: ${fmt(o.car.per)} (imagen del ${o.car.fuente === "orto" ? "vuelo 2025 de la Alcaldía" : "satélite Esri"})`);
  if (o.bld) l.push(`🏠 Edificaciones detectadas con IA: ${fmt(o.bld.objs.length)}`);
  if (o.lc) l.push(`🌳 Cobertura con IA: urbano ${fmt(o.lc.grupos.urb)} %, verde ${fmt(o.lc.grupos.verde)} % (árboles ${fmt((o.lc.pct.find(x => x[0] === "tree") || [0, 0])[1])} %)`);
  return l; }
