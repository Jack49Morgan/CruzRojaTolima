// 🔥 Área quemada después de un incendio (Análisis espacial): Sentinel-2 L2A (ESA Copernicus, 10–20 m, cada ~5 días) antes y
// después de la fecha del incendio. Índice NBR = (NIR − SWIR2) / (NIR + SWIR2) con B08 y B12; dNBR = NBR antes − NBR después,
// clasificado con los umbrales de severidad del USGS (Key & Benson 2006). Nubes, sombras y agua se quitan con la capa SCL.
// Data, keyless, read in the browser: STAC search at Earth Search (Element 84) and Cloud-Optimized GeoTIFFs on AWS Open Data
// (sentinel-cogs, CORS *), only the window of the area (geotiff.js reads byte ranges). Needs vendor/geotiff + vendor/proj4 (lazy).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const QUEMA = (() => {
  const STAC = "https://earth-search.aws.element84.com/v1/search";
  let COL = "sentinel-2-c1-l2a";   // Earth Search: Sentinel-2 Collection 1 (reprocessed, consistent values); "sentinel-2-l2a" is the older one
  const MAXKM2 = 150;   // 20 m pixels: 150 km² ≈ 375 000 pixels per band
  // USGS dNBR severity classes (the two "regrowth" classes are joined in "sin quemar")
  const CL = [
    {n:"Sin quemar o rebrote", min:-Infinity, c:null},
    {n:"Severidad baja", min:.1, c:"#fff35c"},
    {n:"Moderada baja", min:.27, c:"#ffae3b"},
    {n:"Moderada alta", min:.44, c:"#f2552c"},
    {n:"Severidad alta", min:.66, c:"#8b1a8b"},
  ];
  const clase = d => { let k = 0; for (let i = 1; i < CL.length; i++) if (d >= CL[i].min) k = i; return k; };
  // SCL: 4 vegetation, 5 bare soil, 7 unclassified are usable; 6 water and the rest (clouds, shadows, snow, no data) are not
  const SCL_OK = new Set([4, 5, 7]);

  let libP = null;
  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar " + src)); document.head.append(s); });
  const libs = () => libP ||= Promise.all([window.GeoTIFF || script("vendor/geotiff-2.1.3/geotiff.js"), window.proj4 || script("vendor/proj4-2.15.0/proj4.js")]).catch(e => { libP = null; throw e; });

  const box = polys => { let s = 90, w = 180, n = -90, e = -180;
    for (const p of polys) for (const [la, lo] of p[0]) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); } return {s, w, n, e}; };
  const inRing = (la, lo, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [yi, xi] = r[i], [yj, xj] = r[j];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; };
  const inZona = (polys, la, lo) => polys.some(p => inRing(la, lo, p[0]) && !p.slice(1).some(h => inRing(la, lo, h)));
  const dia = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const hoy = () => new Date().toISOString().slice(0, 10);

  async function buscar(b, desde, hasta){
    const r = await fetch(STAC, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({collections:[COL],
      bbox:[b.w, b.s, b.e, b.n], datetime:`${desde}T00:00:00Z/${hasta}T23:59:59Z`, limit:100, query:{"eo:cloud_cover":{lt:80}}})});
    if (!r.ok) throw new Error("La búsqueda de imágenes Sentinel-2 falló (" + r.status + ").");
    const j = await r.json();
    // the area must be fully inside the scene footprint (scenes at the edge of a swath are cut)
    return (j.features || []).filter(f => { const bb = f.bbox; return util(f) && bb && bb[0] <= b.w && bb[1] <= b.s && bb[2] >= b.e && bb[3] >= b.n; }); }

  // the Cloud-Optimized GeoTIFF of a band (some catalogue entries point to JPEG 2000 on s3://, which a browser can't read)
  const activo = (item, key) => { const a = item.assets[key]; if (a && /^https:.*\.tif$/i.test(a.href)) return a;
    return Object.entries(item.assets).find(([k, v]) => k.split("-")[0] === key && /^https:.*\.tif$/i.test(v.href))?.[1] || null; };
  const util = it => ["nir", "swir22", "scl"].every(k => activo(it, k));
  // read one band over the area's projected window, resampled to the 20 m grid g
  async function banda(item, key, g){
    const a = activo(item, key); if (!a) throw new Error("La imagen no tiene la banda " + key + " en COG.");
    const tif = await GeoTIFF.fromUrl(a.href, {allowFullFile:false}), img = await tif.getImage();
    const [ox, , , oy] = img.getBoundingBox(), [rx, ry] = img.getResolution();   // ry < 0
    const win = [Math.round((g.x0 - ox) / rx), Math.round((g.y1 - oy) / ry), Math.round((g.x1 - ox) / rx), Math.round((g.y0 - oy) / ry)];
    const d = await img.readRasters({window:win, width:g.w, height:g.h, samples:key === "visual" ? [0, 1, 2] : [0], interleave:key === "visual", resampleMethod:"nearest"});
    const rb = a["raster:bands"]?.[0] || {};
    return {d:key === "visual" ? d : d[0], scale:rb.scale ?? 1, offset:rb.offset ?? 0}; }

  // a scene over the area: its bands and the share of usable (cloud-free) pixels inside the area
  async function escena(item, g, dentro){
    const [nir, sw, scl] = await Promise.all([banda(item, "nir", g), banda(item, "swir22", g), banda(item, "scl", g)]);
    const nbr = new Float32Array(g.w * g.h).fill(NaN); let ok = 0, tot = 0;
    for (let i = 0; i < nbr.length; i++) { if (!dentro[i]) continue; tot++;
      if (!SCL_OK.has(scl.d[i])) continue;
      const n = nir.d[i] * nir.scale + nir.offset, s = sw.d[i] * sw.scale + sw.offset;
      if (n + s > 0) { nbr[i] = (n - s) / (n + s); ok++; } }
    return {item, nbr, libre:tot ? ok / tot : 0, fecha:item.properties.datetime.slice(0, 10), nubes:item.properties["eo:cloud_cover"]}; }

  // the clearest of the candidate scenes (looks at up to 5, nearest to the fire first, stops at ≥ 90 % clear)
  async function mejor(items, g, dentro, prog, txt){
    let best = null;
    for (const [k, it] of items.slice(0, 5).entries()) { prog(`${txt}: revisando nubes en la imagen ${k + 1} de ${Math.min(5, items.length)}…`);
      const e = await escena(it, g, dentro); if (!best || e.libre > best.libre + .03) best = e; if (best.libre >= .9) break; }
    return best; }

  async function calcular(polys, fecha, prog = () => {}, opt = {}){
    await libs(); if (opt.col) COL = opt.col;
    const b = box(polys), km2 = (b.n - b.s) * 110.574 * (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180);
    if (km2 > MAXKM2) throw new Error(`El área es muy grande (${Math.round(km2)} km² de rectángulo). Máximo ${MAXKM2} km².`);
    const antesD = opt.antes || 90, despuesD = opt.despues || 60, fin = [dia(fecha, despuesD), hoy()].sort()[0];
    prog("Buscando imágenes Sentinel-2 antes y después del incendio…");
    let [pre, post] = await Promise.all([buscar(b, dia(fecha, -antesD), dia(fecha, -1)), buscar(b, fecha, fin)]);
    if ((!pre.length || !post.length) && COL !== "sentinel-2-l2a") {   // the newest scenes can reach the older collection first
      const c = COL; COL = "sentinel-2-l2a"; try { const [p2, d2] = await Promise.all([buscar(b, dia(fecha, -antesD), dia(fecha, -1)), buscar(b, fecha, fin)]);
        if (!pre.length) pre = p2; if (!post.length) post = d2; } finally { COL = c; } }
    if (!pre.length) throw new Error(`No hay imágenes Sentinel-2 en los ${antesD} días antes del ${fecha} con pocas nubes.`);
    if (!post.length) throw new Error(`Todavía no hay imágenes Sentinel-2 después del ${fecha} con pocas nubes. El satélite pasa cada ~5 días: intente más tarde.`);
    const epsg = pre[0].properties["proj:epsg"] || pre[0].properties["proj:code"]?.split(":")[1];
    const utm = `+proj=utm +zone=${String(epsg).slice(-2)} ${String(epsg).startsWith("327") ? "+south " : ""}+datum=WGS84 +units=m +no_defs`;
    const P = proj4("EPSG:4326", utm), corners = [[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n]].map(c => P.forward(c));
    const R = 20, g = {x0:Math.floor(Math.min(...corners.map(c => c[0])) / R) * R, x1:Math.ceil(Math.max(...corners.map(c => c[0])) / R) * R,
      y0:Math.floor(Math.min(...corners.map(c => c[1])) / R) * R, y1:Math.ceil(Math.max(...corners.map(c => c[1])) / R) * R};
    g.w = (g.x1 - g.x0) / R; g.h = (g.y1 - g.y0) / R;
    // pixels inside the area (pixel centres)
    const dentro = new Uint8Array(g.w * g.h), ll = new Float64Array(g.w * g.h * 2);
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) { const [lo, la] = P.inverse([g.x0 + (c + .5) * R, g.y1 - (r + .5) * R]), i = r * g.w + c;
      ll[2 * i] = la; ll[2 * i + 1] = lo; dentro[i] = inZona(polys, la, lo) ? 1 : 0; }
    if (!dentro.some(Boolean)) throw new Error("El área es más pequeña que un píxel de 20 m.");
    // same orbit/tile first; nearest to the fire date first
    const ord = (a, desc) => a.filter(f => (f.properties["proj:epsg"] || f.properties["proj:code"]?.split(":")[1]) == epsg)
      .sort((x, y) => (desc ? -1 : 1) * (x.properties.datetime < y.properties.datetime ? -1 : 1));
    const A = await mejor(ord(pre, true), g, dentro, prog, "Antes"), D = await mejor(ord(post, false), g, dentro, prog, "Después");
    prog("Calculando la severidad…");
    const cnt = new Array(CL.length).fill(0), px = new Uint8Array(g.w * g.h); let validos = 0, total = 0;
    for (let i = 0; i < px.length; i++) { if (!dentro[i]) continue; total++;
      const a = A.nbr[i], d = D.nbr[i]; if (Number.isNaN(a) || Number.isNaN(d)) { px[i] = 255; continue; }
      const k = clase(a - d); px[i] = k; cnt[k]++; validos++; }
    const ha = cnt.map(n => n * R * R / 1e4), quemadas = ha.slice(1).reduce((s, x) => s + x, 0);
    // map images: severity, and true colour before/after (TCI, read only when shown)
    const sev = document.createElement("canvas"); sev.width = g.w; sev.height = g.h; const cx = sev.getContext("2d"), im = cx.createImageData(g.w, g.h);
    for (let i = 0; i < px.length; i++) { const k = px[i]; if (!dentro[i]) continue;
      if (k === 255) { im.data.set([120, 120, 120, 90], 4 * i); continue; }
      const c = CL[k].c; if (!c) continue; im.data.set([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 215], 4 * i); }
    cx.putImageData(im, 0, 0);
    // geographic bounds of the UTM grid (small areas: the grid is almost north-up here, near the central meridian)
    const gc = [[g.x0, g.y0], [g.x1, g.y0], [g.x1, g.y1], [g.x0, g.y1]].map(c => P.inverse(c));
    const bounds = [[Math.min(...gc.map(c => c[1])), Math.min(...gc.map(c => c[0]))], [Math.max(...gc.map(c => c[1])), Math.max(...gc.map(c => c[0]))]];
    const color = async e => { const v = await banda(e.item, "visual", g), cv = document.createElement("canvas"); cv.width = g.w; cv.height = g.h;
      const x = cv.getContext("2d"), id = x.createImageData(g.w, g.h); for (let i = 0; i < g.w * g.h; i++) id.data.set([v.d[3 * i], v.d[3 * i + 1], v.d[3 * i + 2], 255], 4 * i);
      x.putImageData(id, 0, 0); return cv.toDataURL(); };
    // GeoJSON of burned pixels (one square per pixel, merged per row run) for QGIS / the planner
    const feats = [];
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w;) { const k = px[r * g.w + c];
      if (!dentro[r * g.w + c] || k === 0 || k === 255) { c++; continue; }
      let c2 = c; while (c2 + 1 < g.w && px[r * g.w + c2 + 1] === k && dentro[r * g.w + c2 + 1]) c2++;
      const q = [[g.x0 + c * R, g.y1 - r * R], [g.x0 + (c2 + 1) * R, g.y1 - r * R], [g.x0 + (c2 + 1) * R, g.y1 - (r + 1) * R], [g.x0 + c * R, g.y1 - (r + 1) * R]].map(p => P.inverse(p).map(v => +v.toFixed(6)));
      feats.push({type:"Feature", properties:{severidad:CL[k].n, clase:k}, geometry:{type:"Polygon", coordinates:[[...q, q[0]]]}}); c = c2 + 1; }
    return {fecha, antes:A, despues:D, ha, quemadas, validos, total, cubierto:total ? validos / total : 0, sev:sev.toDataURL(), bounds, color,
      fc:{type:"FeatureCollection", features:feats}, CL}; }

  return {calcular, CL, MAXKM2};
})();

// ---------- Análisis page ----------
const QM_UI = {capa:null, res:null, ver:"sev", busy:false};
function qmLimpiar(){ QM_UI.capa?.remove(); QM_UI.capa = null; QM_UI.res = null; }
function htmlQuema(r){
  const e = r.zona.evento, f = (e?.fecha || "").slice(0, 10) || new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  return `<h3>🔥 Área quemada <span class="src2">· satélite Sentinel-2, antes y después</span></h3>
    <div class="mini">Para incendios forestales: compara la vegetación antes y después de la fecha y calcula las hectáreas quemadas y qué tan grave fue.</div>
    <div class="row"><label style="font-size:12.5px;font-weight:600;color:var(--muted)">Fecha del incendio <input type="date" id="qmf" value="${esc(f)}" max="${new Date().toISOString().slice(0, 10)}" style="font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--fg)"></label>
      <button type="button" class="btn" id="qmgo">🔥 Calcular área quemada</button></div>
    <div id="qmstat" class="hint" hidden></div><div id="qmres"></div>
    <div class="fu2">Sentinel-2 L2A (ESA Copernicus, píxeles de 20 m, pasa cada ~5 días) desde AWS Open Data, leído en este navegador. Índice dNBR con umbrales del USGS. Quedan fuera nubes, sombras y agua. Sirve para incendios de más de ~1 ha; espere a una imagen sin nubes después del incendio.</div>`; }
function bindQuema(r){
  qmLimpiar(); const go = $("#qmgo"); if (!go) return;
  go.onclick = async () => {
    if (QM_UI.busy) return; const fecha = $("#qmf").value; if (!fecha) { toast("Ponga la fecha del incendio."); return; }
    QM_UI.busy = true; go.disabled = true; const st = $("#qmstat"); st.hidden = false;
    const prog = t => { if (S.result === r) st.innerHTML = `<span class="spin"></span> ${esc(t)}`; };
    try { const q = await QUEMA.calcular(r.zona.polys, fecha, prog); if (S.result !== r) return;
      QM_UI.res = q; r.quema = q; st.hidden = true; QM_UI.ver = "sev"; qmPintar(); }
    catch (e) { console.error(e); if (S.result === r) st.innerHTML = `⚠️ ${esc(e.message || e)}`; }
    finally { QM_UI.busy = false; go.disabled = false; } }; }
async function qmCapa(){ const q = QM_UI.res; QM_UI.capa?.remove(); QM_UI.capa = null; if (!q || QM_UI.ver === "no") return;
  let url = q.sev;
  if (QM_UI.ver !== "sev") { const e = QM_UI.ver === "antes" ? q.antes : q.despues; try { url = e.png ||= await q.color(e); } catch (err) { toast("No se pudo leer la imagen en color."); return; } }
  if (QM_UI.res !== q) return;
  QM_UI.capa = L.imageOverlay(url, q.bounds, {opacity:QM_UI.ver === "sev" ? .9 : 1, interactive:false, className:"qm-img"}).addTo(map); }
function qmPintar(){
  const q = QM_UI.res; if (!q) return; const fd = s => s.split("-").reverse().join("/");
  const pct = n => q.validos ? 100 * n / q.validos : 0, CL = q.CL;
  $("#qmres").innerHTML = `<div class="kpis k3" style="margin-top:8px">
      <div class="kpi red"><div class="v">${fmt1(q.quemadas)} ha</div><div class="l">quemadas (${fmt1(pct(q.ha.slice(1).reduce((s, x) => s + x, 0) / .04))} % del área vista)</div></div>
      <div class="kpi"><div class="v">${fmt1(q.ha[3] + q.ha[4])} ha</div><div class="l">severidad moderada alta o alta</div></div>
      <div class="kpi"><div class="v">${fmt(q.cubierto * 100)} %</div><div class="l">del área se pudo ver (sin nubes)</div></div></div>
    <div class="stack">${CL.map((c, k) => k && q.ha[k] ? `<i style="width:${pct(q.ha[k] / .04)}%;background:${c.c}" title="${esc(c.n)}"></i>` : "").join("")}</div>
    ${CL.map((c, k) => `<div class="bar"><span class="nm"><span class="dot" style="background:${c.c || "#cfd8dc"}"></span>${esc(c.n)}</span><span class="nb">${fmt1(q.ha[k])} ha · ${fmt1(pct(q.ha[k] / .04))} %</span></div>`).join("")}
    <div class="mini">Imagen antes: <b>${fd(q.antes.fecha)}</b> · después: <b>${fd(q.despues.fecha)}</b></div>
    <div class="seg" id="qmver" style="margin:4px 0">${[["sev", "Severidad"], ["antes", "Antes"], ["despues", "Después"], ["no", "Ocultar"]].map(([k, n]) => `<button type="button" data-v="${k}" class="${QM_UI.ver === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="row"><button type="button" class="btn sm" id="qmgj">⬇ Área quemada (GeoJSON)</button></div>
    <div class="fu2">dNBR = NBR antes − NBR después (bandas B08 y B12). Umbrales USGS: baja 0,10 · moderada baja 0,27 · moderada alta 0,44 · alta 0,66. En gris: píxeles con nubes en alguna de las dos imágenes. Cambios por cosechas o quemas agrícolas también pueden aparecer: revise con Antes y Después.</div>`;
  $$("#qmver button").forEach(b => b.onclick = () => { QM_UI.ver = b.dataset.v; $$("#qmver button").forEach(x => x.classList.toggle("on", x === b)); qmCapa(); });
  $("#qmgj").onclick = () => descargar(new Blob([JSON.stringify(q.fc)], {type:"application/geo+json"}), archivo(S.result?.zona.label || "area") + "-area-quemada.geojson");
  qmCapa(); }
function textoQuema(r){ const q = r.quema; if (!q) return [];
  return [`🔥 Área quemada (Sentinel-2, ${q.antes.fecha.split("-").reverse().join("/")} → ${q.despues.fecha.split("-").reverse().join("/")}): ${fmt1(q.quemadas)} ha, ${fmt1(q.ha[3] + q.ha[4])} ha de severidad moderada alta o alta`]; }
