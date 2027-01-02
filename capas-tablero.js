// 🗺️ Capas del tablero en cualquier mapa del SAT (Jack 2026-12-24: "make the option in all the other maps to import something
// from the tablero"). Un solo catálogo (CAPAS) con los mismos datos del tablero, y tres formas de usarlo:
//   CapasTablero.control(map, {clave, posicion, sin, tocar})   botón "🗺️ Tablero" en un mapa de Leaflet: se prenden y apagan capas,
//                                                              se recuerdan por página en este equipo (clave)
//   CapasTablero.ml(m, host, {clave, sin})                     lo mismo en un mapa 3D de MapLibre, sobre el relieve
//   CapasTablero.capa(id, map)                                 una sola capa de Leaflet (el tablero usa así "sgc", "inu" y "equi")
//   CapasTablero.copiar(id, dentro)                            los elementos como capas para guardar (Planificación)
// Los datos de Colombia en Mapas (data/cem) los arma tools/colombia_en_mapas.py: equipamientos del DANE 2025, amenaza por
// movimientos en masa del SGC 1:100.000 y zonas inundadas en La Niña (IDEAM/IGAC).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const CapasTablero = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const num = (n, d = 0) => Number(n).toLocaleString("es-CO", {maximumFractionDigits:d});
  const memo = {}, getJSON = u => memo[u] ||= fetch(u).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }).catch(e => { delete memo[u]; throw e; });
  const FC = fs => ({type:"FeatureCollection", features:fs});
  const punto = (lat, lon, p) => ({type:"Feature", properties:p, geometry:{type:"Point", coordinates:[lon, lat]}});
  // arrays [x, y, dx, dy, …] in 1e-5 degrees → [[lon, lat]…]
  const deltas = a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o.push([x / 1e5, y / 1e5]); } return o; };
  const cerrar = r => [...r, r[0]];
  const decPoly = s => { const out = []; let i = 0, x = 0, y = 0; const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { y += nx(); x += nx(); out.push([x / 1e4, y / 1e4]); } return out; };
  const fechaDMY = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("es-CO", {timeZone:"America/Bogota", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false}); };
  const limites = () => getJSON("data/analisis/limites.json");
  const NM = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ \(guayabal\)$/, "").replace(/^san sebastian de /, "").trim();

  // ---------- public buildings (DANE 2025) ----------
  const EQ = {edu:["🏫", "Educación", "#1565c0"], sal:["🏥", "Salud", "#c2185b"], seg:["🚒", "Bomberos y policía", "#2e7d32"], bie:["🏠", "Bienestar social (ICBF, adulto mayor)", "#6a1b9a"],
    dep:["🏟️", "Coliseos, canchas y deporte", "#ef6c00"], rel:["⛪", "Iglesias y centros de culto", "#795548"], cul:["📚", "Cultura (casas de la cultura, bibliotecas)", "#00838f"],
    adm:["🏛️", "Administración pública", "#37474f"], aba:["🧺", "Plazas de mercado y mataderos", "#9e9d24"], tra:["🚌", "Transporte (terminales, aeropuertos)", "#0277bd"],
    cem:["⚱️", "Cementerios y funerarias", "#607d8b"], par:["🌳", "Parques, plazas y zonas verdes", "#558b2f"]};
  let eqP = null;
  const equipamientos = () => eqP ||= getJSON("data/cem/equipamientos.json").then(d => d.p.map(([x, y, t, m, n]) => ({lon:x / 1e5, lat:y / 1e5, cat:d.tipos[t][0], tipo:d.tipos[t][1], mun:d.mun[m], n:n || d.tipos[t][1]}))).catch(e => { eqP = null; throw e; });
  const EQ_NOTA = "Cabeceras y centros poblados, no lo rural disperso. Figurar en la lista no significa que el lugar esté aprobado como albergue.";

  // ---------- SGC landslide hazard: own tiles, the category under a point is read from the tile's colour ----------
  const SGC_T = () => location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "") + "data/cem/amenaza-mm/{z}/{x}/{y}.png";
  const SGC_COL = [["Muy alta", "#ff0000"], ["Alta", "#ffaa00"], ["Media", "#ffff00"], ["Baja", "#98e600"], ["Muy baja", "#38a800"]];
  const TOL = [-76.12, 2.86, -74.47, 5.33];
  const px = {};
  async function amenaza(lat, lon){
    const n = 4096, fx = (lon + 180) / 360 * n, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n, x = Math.floor(fx), y = Math.floor(fy), k = x + "_" + y;
    const d = await (px[k] ||= (async () => { const r = await fetch(`data/cem/amenaza-mm/12/${x}/${y}.png`); if (!r.ok) return null; const im = await createImageBitmap(await r.blob()), c = document.createElement("canvas");
      c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); return g.getImageData(0, 0, 256, 256).data; })().catch(() => { delete px[k]; return null; }));
    if (!d) return null; const i = (Math.floor((fy - y) * 256) * 256 + Math.floor((fx - x) * 256)) * 4; if (d[i + 3] < 128) return null;
    const hex = "#" + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, "0")).join(""); return SGC_COL.find(c => c[1] === hex)?.[0] || null; }
  const dentro = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  const enPoli = (x, y, g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).some(p => dentro(x, y, p[0]) && !p.slice(1).some(h => dentro(x, y, h)));
  async function munEn(lat, lon){ const d = await limites(); return d.mun.find(m => enPoli(lon, lat, m[2]))?.[0] || ""; }
  async function sgcMun(n){ const d = await getJSON("data/cem/amenaza-mm.json"), k = Object.keys(d.mun).find(q => NM(q) === NM(n)); return k ? d.mun[k] : null; }

  // ---------- past La Niña floods ----------
  const INU = {1988:"#4a148c", 2000:"#00838f", 2011:"#1565c0", 2012:"#ad1457"};
  const inundaciones = async () => { const d = await getJSON("data/cem/inundaciones.json");
    return Object.entries(d.a).flatMap(([y, a]) => a.p.map(p => ({type:"Feature", properties:{sub:y, n:`Inundado en La Niña de ${y}`, c:INU[y], w:1, o:.35}, geometry:{type:"Polygon", coordinates:p.map(r => cerrar(deltas(r)))}}))); };

  const LLUVIA = [[0, "#9aa5b1", "Sin lluvia"], [.1, "#90caf9", "Menos de 10 mm"], [10, "#1e88e5", "10 a 30 mm"], [30, "#ffb300", "30 a 50 mm"], [50, "#e53935", "50 mm o más"]];
  const NIVEL = {roja:"#d32f2f", naranja:"#f57c00", amarilla:"#fbc02d"};

  // Each layer: g group · e emoji · n name · f source · geo() features (properties: n title, a rows, c colour, w line, o fill, r radius,
  // d dashed, sub part it belongs to) or tes (tiles) · subs {id:[emoji, name, colour, on at first]} · ley legend [[colour, text]]
  const CAPAS = {
    mun:{g:"Límites", e:"🗺️", n:"Municipios", f:"DANE", geo:async () => (await limites()).mun.map(([n, p, g]) => ({type:"Feature", properties:{n, c:"#0b2a5b", w:1.6, o:0, d:1}, geometry:g}))},
    ver:{g:"Límites", e:"🌾", n:"Veredas", f:"DANE 2024", geo:async () => { const d = await limites(); return d.v.map(v => ({type:"Feature", properties:{n:"Vereda " + v[1], a:[["Municipio", d.vm[v[0]]]], c:"#2e7d32", w:1, o:0},
      geometry:{type:"MultiPolygon", coordinates:v[2].map(p => p.map(decPoly))}})); }},
    ev:{g:"Emergencias", e:"🚨", n:"Emergencias activas y controladas", f:"SAT Tolima", si:() => typeof IncStore !== "undefined" && !!IncStore.list, geo:async () => (await IncStore.list()).filter(e => e.estado !== "cerrado" && Array.isArray(e.punto))
      .map(e => punto(e.punto[0], e.punto[1], {n:e.titulo || INC_TIPOS[e.tipo]?.[0] || "Emergencia", a:[["Tipo", INC_TIPOS[e.tipo]?.[0]], ["Estado", INC_ESTADOS[e.estado] || e.estado], ["Municipio", e.municipio], ["Fecha", IncUtil.fechaEv(e)]], c:"#c8102e", r:8}))},
    est:{g:"Clima", e:"🌧️", n:"Estaciones: lluvia de las últimas 24 h", f:"IDEAM, copia de cada 10 min", vivo:true, ley:LLUVIA.map(l => [l[1], l[2]]), geo:async () => {
      const r = await fetch("https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/datos-estaciones/estaciones.json?t=" + Math.floor(Date.now() / 6e4), {cache:"no-store"}); if (!r.ok) throw new Error("estaciones " + r.status);
      const d = await r.json(), lat = Date.parse(d.latest);
      return d.stations.filter(s => s.lat != null && s.has?.rain && s.last && lat - Date.parse(s.last) < 6 * 36e5 && s.rain != null).map(s => punto(s.lat, s.lon, {n:s.name, a:[["Lluvia en 24 h", num(s.rain, 1) + " mm"], ["Temperatura", s.temp != null ? num(s.temp, 1) + " °C" : ""], ["Municipio", s.mun], ["Último dato", fechaDMY(s.last)]],
        c:LLUVIA.filter(l => s.rain >= l[0]).at(-1)[1], r:7})); }},
    cap:{g:"Clima", e:"⚠️", n:"Alertas oficiales vigentes del IDEAM", f:"IDEAM (CAP)", vivo:true, ley:[["#d32f2f", "Roja"], ["#f57c00", "Naranja"], ["#fbc02d", "Amarilla"]], area:true, geo:async () => {
      const [d, L_] = await Promise.all([fetch("data/ideam-cap.json", {cache:"no-cache"}).then(r => r.json()), limites()]), por = new Map(), RK = {amarilla:1, naranja:2, roja:3};
      for (const a of d.alerts) { if (Date.parse(a.exp) < Date.now()) continue; for (const m of Array.isArray(a.mun) ? a.mun : []) { const k = NM(m); (por.get(k) || por.set(k, []).get(k)).push(a); } }
      return L_.mun.filter(m => por.has(NM(m[0]))).map(([n, , g]) => { const as = por.get(NM(n)).sort((p, q) => (RK[q.nivel] || 0) - (RK[p.nivel] || 0)), c = NIVEL[as[0].nivel] || "#fbc02d";
        return {type:"Feature", properties:{n:`${n}: alerta ${as[0].nivel}`, a:as.map(a => [a.ev, `${a.nivel}, hasta ${fechaDMY(a.exp)}`]), c, w:1.5, o:.35}, geometry:g}; }); }},
    focos:{g:"Clima", e:"🔥", n:"Focos de calor, últimas 48 h", f:"NASA FIRMS y NOAA GOES", vivo:true, ley:[["#e3001b", "Menos de 6 h"], ["#ff7a00", "6 a 48 h"]], geo:async () => {
      if (!window.FocosFirms) await guion("firms.js?v=11"); const D = await FocosFirms.load(true), ya = Date.now(), por = new Map();
      for (const p of D.f) { if (ya - p.ms > 48 * 36e5) continue; const k = /^G1[89]/.test(p.sat) ? p.lat + "," + p.lon : por.size + "p", q = por.get(k); if (!q || p.ms > q.ms) por.set(k, p); }
      return [...por.values()].map(p => punto(p.lat, p.lon, {n:"Foco de calor", a:[["Detectado", FocosFirms.fmt(p.ms)], ["Satélite", FocosFirms.SAT[p.sat]?.n || p.sat], ["Potencia (FRP)", FocosFirms.frpTxt(p.frp)]], c:ya - p.ms < 6 * 36e5 ? "#e3001b" : "#ff7a00", r:5})); }},
    pomca:{g:"Agua", e:"🏞️", n:"Cuencas POMCA y ríos principales", f:"CORTOLIMA", geo:async () => { const d = await getJSON("data/cuencas/indice.json");
      return [...d.pomca.features.map(f => ({type:"Feature", geometry:f.geometry, properties:{n:"Cuenca " + String(f.properties.n).replace(/\s*-\s*(NSS|SZH)\s*$/, ""), a:[["Área", f.properties.ha ? num(f.properties.ha) + " ha" : ""]], c:"#0d3b8c", w:2.5, o:0}})),
        ...d.rios.features.map(f => ({type:"Feature", geometry:f.geometry, properties:{n:f.properties.n || "Río", c:"#1565c0", w:1.8}}))]; }},
    inu:{g:"Amenaza", e:"🌊", n:"Zonas inundadas en años de La Niña", f:"IDEAM e IGAC, 1:100.000", area:true, copia:y => `Inundado en La Niña ${y}`, geo:inundaciones, subs:Object.fromEntries(Object.entries(INU).map(([y, c]) => [y, ["", y, c, true]]))},
    sgc:{g:"Amenaza", e:"⛰️", n:"Amenaza por movimientos en masa", f:"SGC, 1:100.000", area:true, op:.5, ley:SGC_COL.slice(0, 4).map(c => [c[1], c[0]]), tes:{url:SGC_T, z0:7, z1:12, b:TOL}},
    mm:{g:"Amenaza", e:"🪨", n:"Movimientos en masa registrados", f:"SGC, inventario SIMMA", geo:async () => (await limites()).mm.map(m => punto(m[0], m[1], {n:m[3] || m[2], a:[["Tipo", m[2]], ["Municipio", m[5]], ["Código", m[4]]], c:"#8d5524", r:4.5}))},
    equi:{g:"Servicios", e:"🏛️", n:"Edificios públicos y equipamientos", f:"DANE 2025", nota:EQ_NOTA, copia:t => `${t} (DANE)`, subs:Object.fromEntries(Object.entries(EQ).map(([k, v]) => [k, [v[0], v[1], v[2], ["edu", "sal", "seg", "bie", "dep"].includes(k)]])),
      geo:async () => (await equipamientos()).map(q => punto(q.lat, q.lon, {sub:q.cat, n:q.n, a:[["Tipo", q.tipo], ["Municipio", q.mun]], c:EQ[q.cat][2], r:5}))},
    salud:{g:"Servicios", e:"🏥", n:"Prestadores de salud", f:"REPS, solo con ubicación conocida", geo:async () => { const d = await getJSON("data/salud-reps.json");
      return d.r.filter(r => r.u && r.u[2] < 2).map(r => punto(r.u[0], r.u[1], {n:r.s, a:[["Prestador", r.p], ["Dirección", r.a], ["Teléfono", r.t]], c:r.c === "tep" ? "#ef6c00" : r.n === "Priv" ? "#1565c0" : "#c8102e", r:5.5})); }},
    vias:{g:"Servicios", e:"🛣️", n:"Vías", f:"OpenStreetMap e INVÍAS", ley:[["#d50000", "Primaria"], ["#ff8f00", "Secundaria"], ["#7b4a2a", "Terciaria o veredal"], ["#a1887f", "Camino"]], geo:async () => { const d = await getJSON("data/vias-tolima.json"), C = ["#d50000", "#ff8f00", "#7b4a2a", "#a1887f"], W = [3.4, 2.4, 1.4, 1], N = ["Vía primaria", "Vía secundaria", "Vía terciaria o veredal", "Camino o trocha"];
      return d.v.map(r => ({type:"Feature", properties:{n:r[1] || N[r[0]], a:[["Clase", N[r[0]]], ["Ruta", r[4] >= 0 ? d.rutas[r[4]][0] : ""], ["Municipio", d.mun[r[3]]]], c:C[r[0]], w:W[r[0]]}, geometry:{type:"LineString", coordinates:deltas(r[6])}})); }},
    cierres:{g:"Servicios", e:"🚧", n:"Cierres viales", f:"INVÍAS y Policía", vivo:true, geo:async () => (await (await fetch("data/cierres-viales.json", {cache:"no-cache"})).json()).cierres.filter(c => Array.isArray(c.ll))
      .map(c => punto(c.ll[0], c.ll[1], {n:`${c.cond || "Cierre"}: ${c.via || ""}`, a:[["Kilómetro", c.km], ["Motivo", c.motivo], ["Vía alterna", c.alterna]], c:"#d00000", r:7}))},
  };
  const guion = src => new Promise((ok, mal) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src)); document.head.append(s); });
  // static layers are built once; the live ones (vivo) again when 5 minutes old
  const FEATS = {};
  const datos = id => { const c = CAPAS[id], v = FEATS[id]; if (v && (!c.vivo || Date.now() - v.t < 3e5)) return v.p;
    const p = c.geo().then(fs => fs.filter(f => f.geometry)); FEATS[id] = {t:Date.now(), p}; p.catch(() => { delete FEATS[id]; }); return p; };
  const subsDe = id => Object.fromEntries(Object.entries(CAPAS[id].subs || {}).map(([k, v]) => [k, v[3]]));
  const ficha = (p, id) => `<b>${esc(p.n)}</b>${(p.a || []).filter(([, v]) => v != null && v !== "").map(([k, v]) => `<br>${esc(k)}: ${esc(v)}`).join("")}${CAPAS[id].nota ? `<br><i style="font-size:11px">${esc(CAPAS[id].nota)}</i>` : ""}<br><span style="font-size:11px;opacity:.75">Fuente: ${esc(CAPAS[id].f)}</span>`;
  // what the area layers say at a point (they have no taps of their own)
  async function enPunto(lat, lon, act){
    const h = [];
    if (act.sgc) { const [c, m] = await Promise.all([amenaza(lat, lon), munEn(lat, lon).catch(() => "")]), t = m ? await sgcMun(m).catch(() => null) : null;
      if (c) h.push(`<b>⛰️ Amenaza ${esc(c.toLowerCase())} por movimientos en masa</b>${t ? `<br>${esc(m)}: ${num(t[2] + t[3])} % del municipio en amenaza alta o muy alta` : ""}<br><span style="font-size:11px;opacity:.75">SGC, 1:100.000. Escala regional: no es adecuada para decidir sobre una ladera o una vivienda.</span>`); }
    if (act.inu) { const ys = [...new Set((await datos("inu")).filter(f => act.inu[f.properties.sub] && enPoli(lon, lat, f.geometry)).map(f => f.properties.sub))];
      if (ys.length) h.push(`<b>🌊 Aparece inundado en La Niña de ${esc(ys.join(", ").replace(/, ([^,]*)$/, " y $1"))}</b><br><span style="font-size:11px;opacity:.75">IDEAM e IGAC, 1:100.000, con imágenes de satélite.</span>`); }
    if (act.cap) for (const f of (await datos("cap")).filter(f => enPoli(lon, lat, f.geometry))) h.push(ficha(f.properties, "cap"));
    return h.join("<hr style='border:0;border-top:1px solid #ccc;margin:6px 0'>"); }

  // ================= Leaflet =================
  function capa(id, map){
    const c = CAPAS[id];
    if (!map.getPane("tabarea")) { map.createPane("tabarea").style.zIndex = 390; map.getPane("tabarea").style.pointerEvents = "none"; }
    if (c.tes) { const l = L.tileLayer(c.tes.url(), {pane:"tabarea", minZoom:c.tes.z0, maxNativeZoom:c.tes.z1, maxZoom:23, opacity:c.op, className:"tab-px", bounds:[[c.tes.b[1], c.tes.b[0]], [c.tes.b[3], c.tes.b[2]]], attribution:"Amenaza © SGC"}); css(); return l; }
    const g = L.layerGroup([], {attribution:""}), subs = subsDe(id); let seq = 0, est = "";
    const rend = L.canvas(c.area || ["mun", "ver"].includes(id) ? {pane:"tabarea", padding:.3} : {padding:.3});
    g.subs = subs;
    g.pintar = async () => { const s = ++seq; let fs; try { g.fire("tabcarga"); fs = await datos(id); est = ""; } catch (e) { est = e.message; if (s === seq) g.fire("taberror", {error:e}); return; }
      if (s !== seq || !g._map) return;
      g.clearLayers();
      const gj = L.geoJSON(FC(c.subs ? fs.filter(f => subs[f.properties.sub]) : fs), {renderer:rend, pane:c.area || ["mun", "ver"].includes(id) ? "tabarea" : "overlayPane", interactive:!c.area && !["mun", "ver"].includes(id), bubblingMouseEvents:true,
        style:f => ({color:f.properties.c, weight:f.properties.w ?? 2, opacity:.95, dashArray:f.properties.d ? "6 4" : null, fill:!!f.properties.o, fillColor:f.properties.c, fillOpacity:f.properties.o || 0}),
        pointToLayer:(f, ll) => L.circleMarker(ll, {renderer:rend, radius:f.properties.r || 5, color:"#fff", weight:1.4, fillColor:f.properties.c, fillOpacity:.95}),
        onEachFeature:(f, l) => { if (f.geometry.type !== "Point") { if (l.options.interactive !== false && !c.area && !["mun", "ver"].includes(id)) l.bindPopup(() => ficha(f.properties, id), {maxWidth:280}); return; }
          l.setStyle({color:"#fff", weight:1.4, fill:true, fillColor:f.properties.c, fillOpacity:.95}); l.bindPopup(() => ficha(f.properties, id), {maxWidth:280}); l.bindTooltip(esc(f.properties.n), {direction:"top"}); }});
      g.addLayer(gj); g.fire("tabok", {n:fs.length}); };
    g.on("add", () => g.pintar());
    return g; }

  // ---------- panel shared by the 2D and 3D buttons ----------
  function css(){ if (document.getElementById("tab-css")) return; const s = document.createElement("style"); s.id = "tab-css";
    s.textContent = `.tab-px{image-rendering:pixelated}
.tabctl{font:13px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17221f}
.tabctl>button{background:#fff!important;color:#0b2a5b!important;border:2px solid #0003!important;border-radius:8px;font:700 13px/1 system-ui,sans-serif;padding:8px 10px;cursor:pointer;min-height:34px;white-space:nowrap}
.tabctl>button.on{background:#0b2a5b!important;color:#fff!important}
.tabctl .tabp{background:#fff;border-radius:10px;box-shadow:0 3px 16px #0005;margin-top:4px;padding:8px 10px;width:min(290px,calc(100vw - 40px));max-height:min(60vh,460px);overflow:auto;text-align:left}
.tabctl .tabp[hidden]{display:none}.tabctl .tabh{display:flex;justify-content:space-between;align-items:center;font-weight:700}
.tabctl .tabh button{border:0;background:none;color:#555;font-size:18px;line-height:1;padding:4px 6px;cursor:pointer}
.tabctl .tabg{font-weight:700;color:#0b2a5b;margin:9px 0 2px;border-top:1px solid #e3e7ec;padding-top:7px}
.tabctl label{display:grid;grid-template-columns:18px 1fr;gap:7px;align-items:start;padding:5px 0;cursor:pointer;font-weight:400;margin:0;color:inherit}
.tabctl label input{width:17px;height:17px;margin:0}.tabctl label small{display:block;color:#5f6c78;font-size:11.5px}
.tabctl .tabs{margin:0 0 4px 25px}.tabctl .tabs label{padding:3px 0}.tabctl i.c{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:4px;vertical-align:-1px;border:1px solid #0003}
.tabctl .tabl{margin:0 0 4px 25px;font-size:11.5px;color:#37444f}.tabctl .tabl span{margin-right:8px;white-space:nowrap}.tabctl .taberr{color:#b3261e}`;
    document.head.append(s); }
  // est = {on:Set, subs:{id:{sub:bool}}, msg:{id:text}}; cambiar(id, on) and cambiarSub(id, sub, on) do the drawing
  function panel(caja, sin, est, cambiar, cambiarSub){
    css(); L_stop(caja);
    const ids = Object.keys(CAPAS).filter(id => !sin.includes(id) && (!CAPAS[id].si || CAPAS[id].si()));
    caja.innerHTML = `<button type="button" title="Importar capas del tablero a este mapa" aria-expanded="false">🗺️ Tablero</button><div class="tabp" hidden></div>`;
    const b = caja.firstChild, p = caja.lastChild;
    const pinta = () => { const y = p.scrollTop; let g = "", h = `<div class="tabh"><span>Importar del tablero</span><button type="button" data-x aria-label="Cerrar">✕</button></div>`;
      for (const id of ids) { const c = CAPAS[id], on = est.on.has(id); if (c.g !== g) { g = c.g; h += `<div class="tabg">${esc(g)}</div>`; }
        h += `<label><input type="checkbox" data-c="${id}"${on ? " checked" : ""}><span>${c.e} ${esc(c.n)}<small${est.err?.[id] ? ' class="taberr"' : ""}>${esc(est.msg[id] || c.f)}</small></span></label>`;
        if (on && c.subs) h += `<div class="tabs">${Object.entries(c.subs).map(([k, v]) => `<label><input type="checkbox" data-c="${id}" data-s="${k}"${est.subs[id][k] ? " checked" : ""}><span><i class="c" style="background:${v[2]}"></i>${v[0]} ${esc(v[1])}</span></label>`).join("")}</div>`;
        if (on && c.ley) h += `<div class="tabl">${c.ley.map(([q, t]) => `<span><i class="c" style="background:${q}"></i>${esc(t)}</span>`).join(" ")}</div>`;
        if (on && c.nota) h += `<div class="tabl">${esc(c.nota)}</div>`; }
      p.innerHTML = h; p.scrollTop = y; b.classList.toggle("on", est.on.size > 0); b.textContent = est.on.size ? `🗺️ Tablero (${est.on.size})` : "🗺️ Tablero"; };
    const abrir = v => { p.hidden = !v; const esq = caja.parentElement; if (esq?.classList.contains("leaflet-top")) esq.style.zIndex = v ? 1010 : "";   // over the legends of the other corners
      // as tall as the map leaves it
      if (v) { p.hidden = false; const m = (caja.closest(".leaflet-container") || caja.parentElement).getBoundingClientRect(); p.style.maxHeight = Math.max(130, Math.min(460, m.bottom - (parseFloat(getComputedStyle(caja).getPropertyValue("--simalto")) || 0) - p.getBoundingClientRect().top - 10)) + "px"; }
      b.setAttribute("aria-expanded", v); if (v) pinta(); };
    b.onclick = () => abrir(p.hidden);
    p.onclick = e => { if (e.target.closest("[data-x]")) abrir(false); };
    p.onchange = e => { const i = e.target, id = i.dataset.c; if (!id) return; if (i.dataset.s) { est.subs[id][i.dataset.s] = i.checked; cambiarSub(id); } else { i.checked ? est.on.add(id) : est.on.delete(id); est.msg[id] = ""; cambiar(id, i.checked); } pinta(); est.guardar(); };
    pinta(); return pinta; }
  const L_stop = el => { if (window.L?.DomEvent) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); } };
  function estado(clave){ const est = {on:new Set(), subs:{}, msg:{}, err:{}}, K = "satTolima.tablero." + clave; for (const id in CAPAS) if (CAPAS[id].subs) est.subs[id] = subsDe(id);
    try { const g = JSON.parse(localStorage.getItem(K) || "null"); if (g) { g.on.forEach(id => CAPAS[id] && est.on.add(id)); for (const id in g.subs || {}) if (est.subs[id]) for (const k in g.subs[id]) if (k in est.subs[id]) est.subs[id][k] = !!g.subs[id][k]; } } catch (e) {}
    est.guardar = () => { if (clave) try { localStorage.setItem(K, JSON.stringify({on:[...est.on], subs:est.subs})); } catch (e) {} }; return est; }

  // a tap says what the area layers have there. When something below (a municipio) opens its own card, Leaflet keeps the tap to
  // itself: then the answer is added to that card
  function tocarAreas(map, activas){
    const leer = ll => { const act = activas(); return act.sgc || act.inu || act.cap ? enPunto(ll.lat, ll.lng, act).catch(() => "") : ""; };
    map.on("click", async e => { const h = await leer(e.latlng); if (h && !map._popup?.isOpen()) L.popup({maxWidth:290}).setLatLng(e.latlng).setContent(h).openOn(map); });
    map.on("popupopen", async e => { const p = e.popup; if (!(p._source instanceof L.Polygon)) return;
      const h = await leer(p.getLatLng()), nodo = p._contentNode; if (!h || !p.isOpen()) return;
      const d = document.createElement("div"); d.className = "tab-ex"; d.innerHTML = "<hr style='border:0;border-top:1px solid #ccc;margin:6px 0'>" + h;
      const pon = () => { nodo.querySelectorAll(".tab-ex").forEach(x => x.remove()); nodo.append(d); };   // Leaflet writes the card again when it changes size
      pon(); p.on("contentupdate", pon); p.once("remove", () => { p.off("contentupdate", pon); d.remove(); }); }); }
  // tocar: false on pages where a tap on the map already does something else (sets a point), or a function that says if it is free
  // right now; points keep their own card
  function control(map, {clave = "", posicion = "topleft", sin = [], tocar = true} = {}){
    const est = estado(clave), capas = {}; sin.forEach(id => est.on.delete(id)); let pinta = () => {};
    for (const id of [...est.on]) if (CAPAS[id].si && !CAPAS[id].si()) est.on.delete(id);
    const poner = (id, on) => { if (!on) { if (capas[id]) map.removeLayer(capas[id]); return; }
      if (!capas[id]) { const l = capas[id] = capa(id, map); if (l.subs) l.subs = Object.assign(l.subs, est.subs[id]);
        l.on("tabcarga", () => { est.msg[id] = "Cargando…"; est.err[id] = false; pinta(); }).on("tabok", e => { est.msg[id] = e.n ? "" : "Nada para mostrar ahora"; pinta(); }).on("taberror", () => { est.msg[id] = "No se pudo cargar. Desactívela y vuelva a activarla para intentar de nuevo."; est.err[id] = true; pinta(); }); }
      map.addLayer(capas[id]); };
    const c = L.control({position:posicion});
    c.onAdd = () => { const d = L.DomUtil.create("div", "tabctl leaflet-control"); pinta = panel(d, sin, est, poner, id => { Object.assign(capas[id].subs, est.subs[id]); capas[id].pintar(); }); return d; };
    c.addTo(map); for (const id of est.on) poner(id, true);
    if (tocar) tocarAreas(map, () => typeof tocar === "function" && !tocar() ? {} : ({sgc:est.on.has("sgc"), inu:est.on.has("inu") && est.subs.inu, cap:est.on.has("cap")}));
    return {est, capas}; }

  // ================= MapLibre (3D) =================
  function ml(m, host, {clave = "3d", sin = [], estilo = "left:10px;top:10px", tocar = true} = {}){
    const est = estado(clave); sin.forEach(id => est.on.delete(id)); const S = id => "tab-" + id, puestas = {}; let pinta = () => {};
    const quitar = id => { for (const q of ["-t", "-f", "-l", "-d", "-p"]) if (m.getLayer(S(id) + q)) m.removeLayer(S(id) + q); if (m.getSource(S(id))) m.removeSource(S(id)); delete puestas[id]; };
    const bajo = () => ["edif", "rec-dentro"].find(q => m.getLayer(q));
    async function poner(id){
      const c = CAPAS[id];
      if (c.tes) { if (m.getSource(S(id))) return; m.addSource(S(id), {type:"raster", tiles:[c.tes.url()], tileSize:256, minzoom:c.tes.z0, maxzoom:c.tes.z1, bounds:c.tes.b, attribution:"Amenaza © SGC"});
        m.addLayer({id:S(id) + "-t", type:"raster", source:S(id), paint:{"raster-opacity":c.op, "raster-resampling":"nearest", "raster-fade-duration":0}}, bajo()); return; }
      est.msg[id] = "Cargando…"; pinta(); let fs;
      try { fs = await datos(id); est.msg[id] = fs.length ? "" : "Nada para mostrar ahora"; est.err[id] = false; } catch (e) { est.msg[id] = "No se pudo cargar."; est.err[id] = true; pinta(); return; }
      pinta(); if (!est.on.has(id)) return;
      fs = c.subs ? fs.filter(f => est.subs[id][f.properties.sub]) : fs; puestas[id] = fs;
      // only plain values go to the map's workers; the card is looked up by position
      const d = FC(fs.map((f, i) => ({type:"Feature", geometry:f.geometry, properties:{i, c:f.properties.c, w:f.properties.w ?? 2, o:f.properties.o || 0, r:f.properties.r || 5, d:f.properties.d ? 1 : 0}})));
      if (m.getSource(S(id))) return m.getSource(S(id)).setData(d);
      m.addSource(S(id), {type:"geojson", data:d}); const li = ["!=", ["geometry-type"], "Point"], pt = {"line-color":["get", "c"], "line-width":["get", "w"], "line-opacity":.95};
      m.addLayer({id:S(id) + "-f", type:"fill", source:S(id), filter:["all", ["==", ["geometry-type"], "Polygon"], [">", ["get", "o"], 0]], paint:{"fill-color":["get", "c"], "fill-opacity":["get", "o"]}}, bajo());
      m.addLayer({id:S(id) + "-l", type:"line", source:S(id), filter:["all", li, ["==", ["get", "d"], 0]], layout:{"line-join":"round", "line-cap":"round"}, paint:pt}, bajo());
      m.addLayer({id:S(id) + "-d", type:"line", source:S(id), filter:["all", li, ["==", ["get", "d"], 1]], paint:{...pt, "line-dasharray":[3, 2]}}, bajo());
      m.addLayer({id:S(id) + "-p", type:"circle", source:S(id), filter:["==", ["geometry-type"], "Point"], paint:{"circle-color":["get", "c"], "circle-radius":["get", "r"], "circle-stroke-color":"#fff", "circle-stroke-width":1.4}}); }
    const listo = f => m.isStyleLoaded() || m.style?._loaded ? f() : m.once("load", f);
    const refresh = () => listo(() => { for (const id of est.on) if (!CAPAS[id].si || CAPAS[id].si()) poner(id); });
    const caja = document.createElement("div"); caja.className = "tabctl"; caja.style.cssText = "position:absolute;z-index:5;" + estilo; host.append(caja);
    pinta = panel(caja, sin, est, (id, on) => on ? listo(() => poner(id)) : quitar(id), id => poner(id));
    m.on("click", async e => { const caps = [...est.on].flatMap(id => ["-p", "-l"].map(q => S(id) + q)).filter(q => m.getLayer(q));
      const b = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], f = caps.length ? m.queryRenderedFeatures(b, {layers:caps}).sort((p, q) => (q.layer.type === "circle") - (p.layer.type === "circle")).find(f => !CAPAS[f.source.slice(4)].area) : null;
      let h = ""; if (f) { const id = f.source.slice(4), q = puestas[id]?.[f.properties.i]; if (q) h = ficha(q.properties, id); }
      else if (tocar && (!m.getLayer("edif") || !m.queryRenderedFeatures(e.point, {layers:["edif"]}).length)) h = await enPunto(e.lngLat.lat, e.lngLat.lng, {sgc:est.on.has("sgc"), inu:est.on.has("inu") && est.subs.inu, cap:est.on.has("cap")}).catch(() => "");
      // the page may have opened its own card with the same tap: only one stays
      if (h && f) host.querySelectorAll(".maplibregl-popup-close-button").forEach(x => x.click());
      if (h) new maplibregl.Popup({maxWidth:"290px"}).setLngLat(e.lngLat).setHTML(h).addTo(m); });
    refresh(); return {est, refresh, caja}; }

  // Planificación: elements as saved layers {n, c, w, o, lb, f:[{t:"p"|"l"|"a", n, g, a}], origen}, one per colour group (part of the layer)
  async function copiar(id, dentroDe, subs = null){
    const c = CAPAS[id], fs = await datos(id), por = new Map(), inv = r => r.map(([x, y]) => [+y.toFixed(5), +x.toFixed(5)]);
    for (const f of fs) { const g = f.geometry, p = f.properties; if (subs && p.sub && !subs.includes(p.sub)) continue;
      const it = g.type === "Point" ? {t:"p", g:[g.coordinates[1], g.coordinates[0]]} : /Line/.test(g.type) ? {t:"l", g:(g.type === "LineString" ? [g.coordinates] : g.coordinates).map(inv)} : {t:"a", g:(g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(q => q.map(inv))};
      const pts = it.t === "p" ? [it.g] : it.t === "l" ? it.g.flat() : it.g.flatMap(q => q[0]); if (!pts.some(dentroDe)) continue;
      const k = p.sub || ""; if (!por.has(k)) por.set(k, {n:c.subs ? c.copia(c.subs[k][1]) : c.n, c:p.c, w:p.w ?? 2, o:p.o || (it.t === "a" ? 0 : .2), lb:false, f:[], origen:"Tablero · " + c.f});
      por.get(k).f.push({...it, n:p.n, a:Object.fromEntries((p.a || []).filter(([, v]) => v != null && v !== "").map(([q, v]) => [q, String(v)]))}); }
    const o = [...por.values()]; for (const v of o) v.lb = !c.area && v.f.length <= 25; return o; }

  // the layers of right now: pages about a past or an invented event leave them out
  const DE_AHORA = Object.keys(CAPAS).filter(id => CAPAS[id].vivo || id === "ev");
  return {CAPAS, DE_AHORA, EQ, EQ_NOTA, INU, SGC_COL, equipamientos, amenaza, sgcMun, munEn, enPunto, datos, capa, tocarAreas, control, ml, copiar};
})();
