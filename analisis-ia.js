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
    // WALDO 3.0 (YOLOv8m, drone and aerial imagery), only its light vehicles, trucks and buses (the
    // "car-detection" model of geoai.js found almost nothing on the 7 cm orthophoto or on Esri, tested at zoom 17 to 21)
    car:{id:"object-detection", n:"Vehículos", e:"🚗", kind:"det", z:{orto:19, esri:19}, pz:2, max:{orto:.6, esri:.6}, col:"#ff2d55", what:"vehículos"},
    // 🏠 Techos: geobase "building-detection" (boxes) was very poor (Jack 2026-12-14: "really bad"; it missed most roofs that touch
    // each other in town centres). The land-cover model, which works well, already paints every roof pixel ("buildings" class):
    // its roof polygons are used instead. Touching roofs come out as one block, so it gives roof AREA reliably and blocks, not houses.
    bld:{id:"land-cover-classification", dtype:"fp32", n:"Techos", e:"🏠", kind:"lc", techos:true, z:{orto:18, esri:18}, pz:4, max:{orto:1.5, esri:1.5}, col:"#ff9100", what:"techos"},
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
  OBJ.UPole = OBJ["Utility Pole"];
  const esVeh = l => /vehicle|^car|truck|bus|van/i.test(String(l || ""));
  const objOf = l => OBJ[l] || (esVeh(l) ? ["Vehículos", "#ff2d55", 1] : [String(l || "Objeto"), "#9e9e9e", 0]);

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
  const lib = () => libP ||= import("geoai").then(m => m.geoai).catch(e => { libP = null; throw new Error("No se pudo cargar la biblioteca de IA (" + (e.message || e) + ")."); });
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
  // roofs from the land-cover result: every "buildings" polygon of at least 12 m² whose centre is inside the area
  const esTecho = c => c === "buildings" || lcOf(c)[0] === "Edificaciones";
  function techos(idx, polys){ const objs = [];
    for (const x of idx) if (esTecho(x.c)) for (const p of (x.g?.type === "Polygon" ? [x.g.coordinates] : x.g?.type === "MultiPolygon" ? x.g.coordinates : [])) {
      const rr = p.map(r => r.map(([lo, la]) => [la, lo])), a = ringM2(rr[0]) - rr.slice(1).reduce((s2, h) => s2 + ringM2(h), 0); if (a < 12) continue;
      const c = rr[0].reduce((m, q) => [m[0] + q[0] / rr[0].length, m[1] + q[1] / rr[0].length], [0, 0]);
      if (inZona(polys, c[0], c[1])) objs.push({g:{type:"Polygon", coordinates:p}, a}); }
    return {objs, m2:objs.reduce((s2, o) => s2 + o.a, 0), fc:{type:"FeatureCollection", features:objs.map(o => ({type:"Feature", properties:{tipo:"Techo", area_m2:Math.round(o.a)}, geometry:o.g}))}}; }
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
      // only vehicles: motos and people are not reliable (Jack, 2026-12-13); buildings are done better by the other tools
      out.objs = unir(dets.filter(d => clave !== "car" || esVeh(d.label))).filter(o => inZona(polys, (o.b.s + o.b.n) / 2, (o.b.w + o.b.e) / 2));
      out.fc = {type:"FeatureCollection", features:out.objs.map(o => boxGj(o.b, {tipo:o.label ? objOf(o.label)[0] : t.n, confianza:o.score != null ? Math.round(o.score * 100) / 100 : null}))};
      if (clave === "car") { out.por = {}; for (const o of out.objs) out.por[o.label] = (out.por[o.label] || 0) + 1;
        out.veh = out.objs.length; }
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
      out.idx = idx;
      if (t.techos) Object.assign(out, techos(idx, polys));
    }
    out.secs = (performance.now() - t0) / 1000;
    return out; }

  // ---------- ✂️ SAM (Segment Anything, SlimSAM): cut out the object under a tap (or inside a box) ----------
  // The image is a 4×4-tile square (1024 px) around the tap at the zoom being looked at; SAM's image embedding of that
  // square is kept, so more taps in the same square answer in about a second.
  const SAM_T = {id:"mask-generation", n:"Recortar con SAM"};
  async function sam(la, lo, zoom, prog = () => {}, caja = null){
    const f = ORTO && lo > ORTO.b[0] && lo < ORTO.b[2] && la > ORTO.b[1] && la < ORTO.b[3] ? "orto" : "esri";
    const z = Math.max(16, Math.min(f === "orto" ? 21 : 19, Math.round(zoom))), pz = 4;
    const x = Math.floor(lon2x(lo, z) / pz) * pz, y = Math.floor(lat2y(la, z) / pz) * pz;
    // the tap near the edge of the square: centre the square on it instead (still tile aligned)
    const fx = lon2x(lo, z) - x, fy = lat2y(la, z) - y, x0 = fx < 1 ? x - 2 : fx > 3 ? x + 2 : x, y0 = fy < 1 ? y - 2 : fy > 3 ? y + 2 : y;
    const w = x2lon(x0, z), e = x2lon(x0 + pz, z), n = y2lat(y0, z), so = y2lat(y0 + pz, z), d = (e - w) * 1e-4;
    const gj = {type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[[[w + d, so + d], [e - d, so + d], [e - d, n - d], [w + d, n - d], [w + d, so + d]]]}};
    const p = await pipe(SAM_T, f, prog); prog("SAM está analizando la imagen…");
    const input = caja ? {type:"boxes", coordinates:[caja[0][1], caja[0][0], caja[1][1], caja[1][0]]} : {type:"points", coordinates:[lo, la]};
    const t0 = performance.now(), r = await p.inference({inputs:{polygon:gj, input}, postProcessingParams:{maxMasks:1}, mapSourceParams:{zoomLevel:z}});
    // keep the piece(s) that hold the tap (a mask can have stray islands), or all for a box
    let fs = (r.masks?.features || []).filter(ft => polysOfG(ft.geometry).length);
    if (!caja) { const hit = fs.filter(ft => polysOfG(ft.geometry).some(pp => inRing(la, lo, pp[0].map(([a, b]) => [b, a])))); if (hit.length) fs = hit; }
    return {fs, fuente:f, z, secs:(performance.now() - t0) / 1000}; }
  const polysOfG = g => g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];

  return {esVeh, sam, techos, TAREAS, LC, lcOf, OBJ, objOf, FUENTES, fuenteDe, zonaM2, piezas, correr, lib, webgpu:!!navigator.gpu};
})();

// ---------- Análisis page: card in the results + layer on the map ----------
const IA_UI = {capa:null, samCapa:null, res:{}, rec:[], sam:null, caja:null, busy:false, samBusy:false, stop:false};
// what is being cut out with SAM
const SAM_CL = {arbol:["🌳", "Árbol", "#2e7d32"], vehiculo:["🚗", "Vehículo", "#ff2d55"], techo:["🏠", "Techo", "#ff9100"], agua:["💧", "Agua", "#1e88e5"],
  suelo:["🟫", "Suelo o deslizamiento", "#8d5524"], otro:["✏️", "Otro", "#7e57c2"]};
function iaCapa(){ if (!IA_UI.capa) IA_UI.capa = L.layerGroup().addTo(map); return IA_UI.capa; }
function samCapa(){ if (!IA_UI.samCapa) IA_UI.samCapa = L.layerGroup().addTo(map); return IA_UI.samCapa; }
function iaLimpiar(){ IA_UI.capa?.clearLayers(); IA_UI.res = {}; IA_UI.stop = true; samModo(null); }
function htmlIA(r){
  const polys = r.zona.polys, f = IA.fuenteDe(polys), km2 = r.area / 1e6;
  const btn = k => { const t = IA.TAREAS[k], ok = km2 <= t.max[f];
    return `<button type="button" class="btn${ok ? "" : " off"}" data-ia="${k}" ${ok ? "" : `title="Área muy grande: máximo ${t.max[f]} km²"`}>${t.e} ${esc(t.n)}</button>`; };
  return `<h3>🤖 Detección con IA <span class="src2">· sobre la imagen, en este dispositivo</span></h3>
    <div class="mini">Imagen: <b>${esc(IA.FUENTES[f].n)}</b>.${f === "esri" && typeof MIVUC !== "undefined" ? " En esta imagen los vehículos casi no se distinguen. En la zona urbana de Ibagué se usa la ortofoto de la Alcaldía, que sí permite detectarlos." : ""}</div>
    <div class="row">${btn("car")}${btn("lc")}${btn("bld")}</div>
    <div id="iastat" class="hint" hidden></div>
    <div id="iares"></div>
    <div class="mini" style="margin-top:10px"><b>✂️ Recortar con SAM</b> (Segment Anything): elija qué va a marcar y toque el objeto en el mapa; la IA dibuja su contorno. Sirve para árboles, vehículos, techos, agua o un deslizamiento. Con <b>📍 Marcar a mano</b> agrega lo que la IA no detectó (un punto por toque; se suma a los conteos), y en cada detección de la IA puede tocar <b>✕ Quitar</b> si se equivocó. Acerque bien el mapa (con Satélite u Ortofoto Ibagué de base).</div>
    <div class="row"><select id="samc" style="width:auto">${Object.entries(SAM_CL).map(([k, c]) => `<option value="${k}">${c[0]} ${c[1]}</option>`).join("")}</select>
      <button type="button" class="btn" id="samp">👆 Tocar objetos</button><button type="button" class="btn" id="samb">▭ Encerrar</button><button type="button" class="btn" id="samm" title="Sin IA: un punto donde toque">📍 Marcar a mano</button></div>
    <div id="samst" class="hint" hidden></div><div id="samres"></div>
    <div class="fu2">Modelos de IA abiertos (geoai.js, Decision Labs, MIT) que corren en este navegador: no se envía nada a un servidor. La primera vez se descarga cada modelo (de 10 a 100 MB) y queda guardado. Áreas máximas: vehículos ${IA.TAREAS.car.max[f]} km², techos ${IA.TAREAS.bld.max[f]} km², cobertura ${IA.TAREAS.lc.max[f]} km². Son conteos automáticos: revíselos sobre la imagen (active el mapa base Satélite u Ortofoto Ibagué).</div>`; }
function bindIA(r){
  iaLimpiar(); IA_UI.stop = false;
  $("#samp").onclick = () => samModo(IA_UI.sam === "p" ? null : "p");
  $("#samb").onclick = () => samModo(IA_UI.sam === "b" ? null : "b");
  $("#samm").onclick = () => samModo(IA_UI.sam === "m" ? null : "m");
  samPintar();
  $$("#res [data-ia]").forEach(b => b.onclick = async () => {
    if (IA_UI.busy || b.classList.contains("off")) { if (b.classList.contains("off")) toast(b.title); return; }
    const k = b.dataset.ia, t = IA.TAREAS[k], st = $("#iastat"), zona = r.zona;
    IA_UI.busy = true; IA_UI.stop = false; $$("#res [data-ia]").forEach(x => x.disabled = true); st.hidden = false;
    const prog = (txt, fr) => { if (S.result === r) st.innerHTML = `<span class="spin"></span> ${esc(txt)}${fr != null ? ` (${Math.round(fr * 100)} %)` : ""}`; };
    // 🏠 techos after 🌳 cobertura: the same model already ran on this area, its roof pixels are reused (instant)
    if (k === "bld" && IA_UI.res.lc?.idx) { IA_UI.res.bld = {...IA_UI.res.lc, t, clave:"bld", ...IA.techos(IA_UI.res.lc.idx, zona.polys)}; r.ia = IA_UI.res;
      IA_UI.busy = false; $$("#res [data-ia]").forEach(x => x.disabled = false); st.hidden = true; iaPintar(); return; }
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
        [popRow("Confianza", ft.properties.confianza != null ? `${fmt(ft.properties.confianza * 100)} %` : ""), popRow("Área del techo", ft.properties.area_m2 ? `${fmt(ft.properties.area_m2)} m²` : "")], esc(IA.FUENTES[d.fuente].c) + `<br><a href="#" data-iadel="${k}|${d.fc.features.indexOf(ft)}">✕ Quitar: la IA se equivocó</a>`), {className:"an"})}).addTo(g);
    if (k === "car") {
      const filas = Object.entries(d.por).sort((a, b) => b[1] - a[1]);
      const man = IA_UI.rec.filter(f => f.properties.clase === "vehiculo").length;
      h.push(`<div class="kpis"><div class="kpi red" style="grid-column:1/-1"><span class="e">🚗</span><div class="v">${fmt(d.veh + man)}</div><div class="l">vehículos (automóviles, camionetas, camiones y buses)${man ? `: ${fmt(d.veh)} de la IA + ${fmt(man)} marcados por usted` : ""}${d.quitados ? ` · ${fmt(d.quitados)} quitados` : ""}</div></div></div>
        ${filas.map(([l, n]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${IA.objOf(l)[1]}"></span>${esc(IA.objOf(l)[0])}</span><span class="nb">${fmt(n)}</span></div>`).join("")}
        <div class="fu2">Modelo WALDO 3.0 (YOLOv8, imágenes de dron y aéreas) sobre ${esc(IA.FUENTES[d.fuente].n)}, zoom ${d.z} · ${fmt1(d.km2 * 100)} ha en ${d.partes} partes · ${fmtS(d.secs)}. Corresponde al día de la imagen, no al momento actual. No cuenta motos ni personas (el modelo no las detecta con precisión). No detecta vehículos bajo árboles o techos.</div>`);
    } else { const rr = S.result, pct = d.km2 ? 100 * d.m2 / (d.km2 * 1e6) : 0;
      h.push(`<div class="kpis k3"><div class="kpi"><span class="e">${t.e}</span><div class="v">${fmtArea(d.m2)}</div><div class="l">de techos detectados por la IA (${fmt1(pct)} % del área)</div></div>
        <div class="kpi"><span class="e">🧱</span><div class="v">${fmt(d.objs.length)}</div><div class="l">techos o bloques de techos contiguos</div></div>
        ${rr?.edif ? `<div class="kpi"><span class="e">🛰️</span><div class="v">${fmtArea(rr.edif.a)}</div><div class="l">de techos según Google, Microsoft y OSM (${fmt(rr.edif.n)} edificaciones)</div></div>` : ""}</div>
        <div class="fu2">La IA clasifica cada píxel de techo (modelo de cobertura del suelo, OpenEarthMap) sobre ${esc(IA.FUENTES[d.fuente].n)}, zoom ${d.z}. Mide con precisión el área de techos e incluye lo construido después de los datos de Google, pero los techos contiguos aparecen como un solo bloque: para contar viviendas use el conteo de arriba${rr?.mv?.cons ? " o el catastro de Ibagué" : ""}. ${fmt1(d.km2 * 100)} ha en ${d.partes} partes · ${fmtS(d.secs)}.</div>`); } }
  if (Object.keys(o).length) h.push(`<div class="row" style="margin-top:6px"><button type="button" class="btn sm" id="iaclr">Quitar resultados IA del mapa</button></div>`);
  $("#iares").innerHTML = h.join("");
  if ($("#iaclr")) $("#iaclr").onclick = () => { IA_UI.res = {}; if (S.result) S.result.ia = null; iaPintar(); };
  expPintar();
}
function textoIA(r){ const o = r.ia, l = []; if (!o && !r.sam?.length) return l;
  if (r.sam?.length) l.push(`✂️ Marcados (SAM y a mano): ${Object.entries(SAM_CL).map(([k, c]) => [c[1], r.sam.filter(f => f.properties.clase === k).length]).filter(x => x[1]).map(([n, c]) => `${n} ${c}`).join(", ")}`);
  if (o?.car) l.push(`🚗 Vehículos detectados con IA: ${fmt(o.car.veh + (r.sam || []).filter(f => f.properties.clase === "vehiculo").length)} (imagen del ${o.car.fuente === "orto" ? "vuelo 2025 de la Alcaldía" : "satélite Esri"})`);
  if (o?.bld) l.push(`🏠 Techos detectados con IA: ${fmtArea(o.bld.m2)} en ${fmt(o.bld.objs.length)} techos o bloques`);
  if (o?.lc) l.push(`🌳 Cobertura con IA: urbano ${fmt(o.lc.grupos.urb)} %, verde ${fmt(o.lc.grupos.verde)} % (árboles ${fmt((o.lc.pct.find(x => x[0] === "tree") || [0, 0])[1])} %)`);
  return l; }

// ---------- ✂️ SAM on the map ----------
function samModo(m){ IA_UI.sam = m; IA_UI.caja = null; G.draw?.clearLayers();
  $("#samp")?.classList.toggle("on", m === "p"); $("#samb")?.classList.toggle("on", m === "b"); $("#samm")?.classList.toggle("on", m === "m");
  map.getContainer().style.cursor = m ? "crosshair" : ""; if (m) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  // a bar on the map while marking, so undo / delete are at hand (Jack, 2026-12-13)
  $(".maphint.ia")?.remove();
  if (m) { const h = document.createElement("div"); h.className = "maphint ia";
    h.innerHTML = `${m === "m" ? "📍 Marcando a mano" : "✂️ SAM"} <button class="btn" data-h="un">↶ Deshacer</button> <button class="btn" data-h="all">🗑 Borrar todo</button> <button class="btn" data-h="fin">Terminar</button>`;
    h.querySelector('[data-h="un"]').onclick = () => { IA_UI.rec.pop(); samPintar(); if (IA_UI.res.car) iaPintar(); };
    h.querySelector('[data-h="all"]').onclick = e => { const b = e.currentTarget; if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "¿Seguro? Toque otra vez"; setTimeout(() => { b.dataset.ok = ""; b.textContent = "🗑 Borrar todo"; }, 3000); return; }
      IA_UI.rec = []; samPintar(); if (IA_UI.res.car) iaPintar(); b.dataset.ok = ""; b.textContent = "🗑 Borrar todo"; };
    h.querySelector('[data-h="fin"]').onclick = () => samModo(null);
    L.DomEvent.disableClickPropagation(h); $(".mapwrap").append(h); }
  const st = $("#samst"); if (st && !IA_UI.samBusy) { st.hidden = !m; st.textContent = m === "p" ? "Toque un objeto en el mapa (puede tocar varios). Toque el botón otra vez para terminar." : m === "b" ? "Toque dos esquinas opuestas del rectángulo que encierra el objeto." : m === "m" ? "Toque cada elemento que falte (uno por toque). Toque el botón otra vez para terminar." : ""; } }
// map tap while SAM is on: returns true when it used the tap
function iaTap(e){ const m = IA_UI.sam; if (!m || S.draw) return false;
  const ll = [e.latlng.lat, e.latlng.lng];
  if (m === "m") { const cl = $("#samc").value; IA_UI.rec.push({type:"Feature", geometry:{type:"Point", coordinates:[+ll[1].toFixed(7), +ll[0].toFixed(7)]},
      properties:{tipo:SAM_CL[cl][1], clase:cl, metodo:"a mano", fecha:new Date().toISOString().slice(0, 10)}}); samPintar(); if (IA_UI.res.car) iaPintar(); return true; }
  if (IA_UI.samBusy) { toast("SAM todavía está procesando el objeto anterior."); return true; }
  if (m === "b") { if (!IA_UI.caja) { IA_UI.caja = ll; L.circleMarker(ll, {radius:5, color:"#ffd400", weight:2}).addTo(G.draw); $("#samst").textContent = "Ahora la esquina opuesta."; return true; }
    const a = IA_UI.caja; IA_UI.caja = null; G.draw.clearLayers();
    samCorrer([(a[0] + ll[0]) / 2, (a[1] + ll[1]) / 2], [[Math.max(a[0], ll[0]), Math.min(a[1], ll[1])], [Math.min(a[0], ll[0]), Math.max(a[1], ll[1])]]); return true; }
  samCorrer(ll, null); return true; }
async function samCorrer(ll, caja){
  const st = $("#samst"), cl = $("#samc").value, mk = L.circleMarker(ll, {radius:6, color:"#ffd400", weight:3, fill:false}).addTo(samCapa());
  if (caja) L.rectangle([caja[0], caja[1]], {color:"#ffd400", weight:1.5, fill:false, dashArray:"4 4"}).addTo(G.draw);
  IA_UI.samBusy = true; st.hidden = false;
  const prog = (t, f) => { st.innerHTML = `<span class="spin"></span> ${esc(t)}${f != null ? ` (${Math.round(f * 100)} %)` : ""}`; };
  prog("Cargando SAM…");
  try { const r = await IA.sam(ll[0], ll[1], map.getZoom(), prog, caja);
    if (!r.fs.length) { toast("SAM no encontró un objeto ahí. Acerque más el mapa o use ▭ Encerrar."); }
    for (const f of r.fs) { const a = GeoExport.areaM2(f.geometry); if (a < .3) continue;
      IA_UI.rec.push({type:"Feature", geometry:f.geometry, properties:{tipo:SAM_CL[cl][1], clase:cl, metodo:"SAM", imagen:IA.FUENTES[r.fuente].n, zoom:r.z, fecha:new Date().toISOString().slice(0, 10)}}); }
    st.textContent = IA_UI.sam === "p" ? `Listo (${r.secs < 2 ? "rápido" : Math.round(r.secs) + " s"}). Toque otro objeto, o el botón para terminar.` : "Listo. Puede encerrar otro objeto.";
    if (IA_UI.sam === "b") st.textContent = "Listo. Toque dos esquinas para encerrar otro objeto."; }
  catch (e) { console.error(e); st.innerHTML = `⚠️ ${esc(e.message || e)}`; }
  finally { IA_UI.samBusy = false; mk.remove(); G.draw.clearLayers(); samPintar(); if (IA_UI.res.car && cl === "vehiculo") iaPintar(); } }
function samPintar(){ const g = samCapa(); g.clearLayers();
  IA_UI.rec.forEach((f, i) => { const c = SAM_CL[f.properties.clase] || SAM_CL.otro;
    L.geoJSON(f, {pointToLayer:(ft, ll) => L.marker(ll, {icon:L.divIcon({className:"", html:`<span class="pin" style="width:22px;height:22px;background:${c[2]};font-size:11px">${c[0]}</span>`, iconSize:[22, 22], iconAnchor:[11, 11]})}),
      style:{color:c[2], weight:2, fillColor:c[2], fillOpacity:.3}, onEachFeature:(ft, l) => l.bindPopup(popCard(`${c[0]} ${esc(c[1])}`, ft.properties.metodo === "a mano" ? "Marcado a mano" : "Recortado con IA (SAM)",
      [ft.geometry.type === "Point" ? "" : popRow("Área", `${fmt1(GeoExport.areaM2(ft.geometry))} m²`), popRow("Imagen", esc(ft.properties.imagen || ""))], `<a href="#" data-samdel="${i}">✕ Borrar</a>`), {className:"an"})}).addTo(g); });
  const el = $("#samres"); if (!el) return;
  const por = {}; for (const f of IA_UI.rec) { const k = f.properties.clase; (por[k] ||= [0, 0]); por[k][0]++; por[k][1] += GeoExport.areaM2(f.geometry); }
  el.innerHTML = IA_UI.rec.length ? Object.entries(por).map(([k, [n, a]]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${SAM_CL[k][2]}"></span>${SAM_CL[k][0]} ${esc(SAM_CL[k][1])}</span><span class="nb">${fmt(n)}${a ? ` · ${fmtArea(a)}` : ""}</span></div>`).join("")
    + `<div class="row" style="margin-top:4px"><button type="button" class="btn sm" id="samun">↶ Deshacer el último</button><button type="button" class="btn sm" id="samcl">Borrar todo lo marcado</button></div>` : "";
  if ($("#samun")) $("#samun").onclick = () => { IA_UI.rec.pop(); samPintar(); if (IA_UI.res.car) iaPintar(); };
  if ($("#samcl")) $("#samcl").onclick = e => { const b = e.currentTarget; if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "¿Seguro? Toque otra vez"; return; } IA_UI.rec = []; samPintar(); if (IA_UI.res.car) iaPintar(); };
  if (S.result) S.result.sam = IA_UI.rec;
  expPintar(); }
document.addEventListener("click", e => {
  const a = e.target.closest?.("[data-samdel]"); if (a) { e.preventDefault(); IA_UI.rec.splice(+a.dataset.samdel, 1); map.closePopup(); samPintar(); if (IA_UI.res.car) iaPintar(); return; }
  const b = e.target.closest?.("[data-iadel]"); if (b) { e.preventDefault(); const [k, i] = b.dataset.iadel.split("|"), d = IA_UI.res[k]; if (!d) return;
    d.fc.features.splice(+i, 1); d.objs.splice(+i, 1); d.quitados = (d.quitados || 0) + 1; if (k === "car") d.veh = d.objs.length; map.closePopup(); iaPintar(); } });

// ---------- ⬇ export everything analysed (AI results, SAM cut-outs, burned area, the area itself) ----------
function expCapas(){ const r = S.result; if (!r) return []; const o = IA_UI.res, out = [];
  if (o.car?.fc.features.length) out.push({n:"Vehículos (IA)", fc:o.car.fc, col:"#ff2d55"});
  if (o.lc?.fc.features.length) out.push({n:"Cobertura del suelo (IA)", fc:o.lc.fc, col:"#2e7d32"});
  if (o.bld?.fc.features.length) out.push({n:"Techos (IA)", fc:o.bld.fc, col:"#ff9100"});
  for (const [k, c] of Object.entries(SAM_CL)) { const fs = IA_UI.rec.filter(f => f.properties.clase === k), pol = fs.filter(f => f.geometry.type !== "Point"), pt = fs.filter(f => f.geometry.type === "Point");
    if (pol.length) out.push({n:`${c[1]} (SAM)`, fc:{type:"FeatureCollection", features:pol}, col:c[2]});
    if (pt.length) out.push({n:`${c[1]} (a mano)`, fc:{type:"FeatureCollection", features:pt}, col:c[2]}); }
  if (r.quema?.fc.features.length) out.push({n:"Área quemada (Sentinel-2)", fc:r.quema.fc, col:"#f2552c"});
  return out; }
function expPintar(){ const el = $("#iaexp"); if (!el) return; const cs = expCapas();
  el.innerHTML = cs.length ? `<h3>⬇ Exportar lo analizado</h3>
    <div class="mini">${cs.map(c => `<span class="dot" style="background:${c.col}"></span>${esc(c.n)} <b>${fmt(c.fc.features.length)}</b>`).join(" · ")}</div>
    <div class="row"><button type="button" class="btn sm" data-exp="kml">🌍 KML (Google Earth)</button><button type="button" class="btn sm" data-exp="shp">🗂️ Shapefile (QGIS)</button>
      <button type="button" class="btn sm" data-exp="xlsx">📊 Excel</button><button type="button" class="btn sm" data-exp="gj">GeoJSON</button></div>
    <div class="fu2">Cada capa va por separado (en el KML una carpeta por capa, en el .zip un shapefile por capa) con su tipo, área en m² y, en el Excel, la coordenada de cada elemento. También va el contorno del área analizada.</div>` : "";
  $$("#iaexp [data-exp]").forEach(b => b.onclick = () => exportar(b.dataset.exp).catch(e => toast(e.message || String(e)))); }
async function exportar(fmt0){ const r = S.result, cs = expCapas(); if (!r || !cs.length) return;
  const area = {n:"Área analizada", col:"#c8102e", fc:{type:"FeatureCollection", features:[{type:"Feature", properties:{nombre:r.zona.label}, geometry:polysToGj(r.zona.polys)}]}};
  const capas = [...cs, area], base = archivo(r.zona.label) + "-ia", tit = `Análisis SAT Tolima: ${r.zona.label} (${new Date().toLocaleDateString("es-CO")})`;
  if (fmt0 === "gj") return descargar(new Blob([GeoExport.geojson(capas)], {type:"application/geo+json"}), base + ".geojson");
  if (fmt0 === "kml") return descargar(new Blob([GeoExport.kml(capas, tit)], {type:"application/vnd.google-earth.kml+xml"}), base + ".kml");
  if (fmt0 === "shp") return descargar(GeoExport.shpZip(capas), base + "-shapefile.zip");
  toast("Preparando el Excel…"); await loadXls();
  descargar(await GeoExport.excel(capas, tit, "Fuentes: IA geoai.js (WALDO, OpenEarthMap, SlimSAM) sobre ortofoto Alcaldía de Ibagué / Esri; área quemada: Sentinel-2 (ESA Copernicus)."), base + ".xlsx"); }
