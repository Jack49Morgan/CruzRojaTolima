// 🏙️ Ibagué en Análisis espacial: capas y cifras de la Alcaldía de Ibagué (MIVUC, ArcGIS Online, en vivo; mivuc.js).
// Capas: comunas, barrios, amenaza urbana y riesgo por predio del POT, estudios de detalle, lahares, mejoras e informalidad,
// ronda hídrica, equipamientos (salud, colegios, CAI, acueducto, energía). Resultados: cuando el área toca Ibagué, se suman
// construcciones y pisos del catastro, predios por nivel de riesgo, zonas de amenaza, informalidad, comunas y barrios.
// Se carga después de analisis-abiertos.js y antes de analisis.js (usa sus funciones cuando ya existen).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const MV_TRA = "Mapa_de_Tramites_MIVUC_WFL1", MV_INF = "Mapa_Informativo_MIVUC", MV_CAT = "Observatorio_Catastral_MIVUC_WFL1",
  MV_TEM = "Mapa_Temático_de_la_Ciudad_de_Ibagué_WFL1", MV_SP = "U8_Servicios_Publicos_WFL1";
const MV_SRC = "Fuente: Alcaldía de Ibagué, MIVUC";
const tit = s => String(s ?? "").trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
// amenaza urbana (POT): símbolo → [nombre, color]
const MV_AME = {ARM:["Alta por remoción en masa", "#c62828"], A:["Alta por remoción en masa", "#c62828"], MRM:["Media por remoción en masa", "#ef6c00"],
  BRM:["Baja por remoción en masa", "#fbc02d"], Ai:["Alta por inundación", "#1565c0"], "Mi-BRM":["Media por inundación", "#64b5f6"]};
const MV_RIE = {"RIESGO ALTO RM":["Riesgo alto: remoción en masa", "#b71c1c"], "RIESGO ALTO AV.TORRENCIAL":["Riesgo alto: avenida torrencial", "#6a1b9a"],
  "RIESGO MEDIO RM":["Riesgo medio: remoción en masa", "#f57c00"], "RIESGO MEDIO AV.TORRENCIAL":["Riesgo medio: avenida torrencial", "#ba68c8"],
  "LOTE SIN CONSTRUCCION - ZONA ARM":["Lote sin construir en amenaza alta (remoción)", "#8d6e63"], "LOTE SIN CONSTRUCCION - ZONA Ai":["Lote sin construir en amenaza alta (inundación)", "#90a4ae"],
  "RIESGO BAJO RM":["Riesgo bajo: remoción en masa", "#c5e1a5"], "SC":["Sin construcción", "#e0e0e0"]};
const MV_RIE_W = "RIESGO LIKE 'RIESGO ALTO%' OR RIESGO LIKE 'RIESGO MEDIO%' OR RIESGO LIKE 'LOTE%'";
const MV_PTS = [
  {k:"sal", svc:MV_TEM, i:2, e:"🏥", c:"#c8102e", n:p => p.name, s:p => `${p.healthcare || "Salud"} · ${tit(p.barrios || "")}`, t:"Centro de salud"},
  {k:"col", svc:MV_TEM, i:12, e:"🏫", c:"#1565c0", n:p => p.name, s:p => tit(p.barrios || p.COMUNAS || ""), t:"Colegio"},
  {k:"cai", svc:MV_TEM, i:37, e:"👮", c:"#2e7d32", n:p => p.Nombre, s:p => tit(p.Barrio || ""), t:"Policía (CAI)"},
  {k:"ptap", svc:MV_SP, i:3, e:"🚰", c:"#0277bd", n:p => tit(p.Planta_Tra), s:() => "Planta de tratamiento de agua potable", t:"Acueducto"},
  {k:"tan", svc:MV_SP, i:7, e:"🛢️", c:"#00838f", n:p => "Tanque " + tit(p.TANQUES), s:() => "Tanque de agua", t:"Acueducto"},
  {k:"sub", svc:MV_SP, i:2, e:"⚡", c:"#f9a825", n:p => "Subestación " + tit(p.NBRE), s:() => "Subestación eléctrica", t:"Energía"},
];
const MV = {
  com:{n:"Comunas de Ibagué", d:"Alcaldía de Ibagué (MIVUC)", e:"🏙️", svc:MV_INF, i:3, out:"COMUNAS,Descripcion", simp:.00004,
    st:() => ({color:"#6a1b9a", weight:2.5, dashArray:"7 5", fillOpacity:0}), lab:p => tit(p.COMUNAS),
    pop:(p, f) => popCard(`🏙️ ${esc(tit(p.COMUNAS))}`, "Comuna de Ibagué", [p.Descripcion ? `<div class="ps" style="margin-top:4px">${esc(p.Descripcion)}</div>` : "",
      f ? popBtn("📊 Analizar esta comuna", () => mvZona("c", f)) : ""], MV_SRC)},
  bar:{n:"Barrios de Ibagué", d:"MIVUC · se ven desde zoom 13", e:"🏘️", svc:MV_INF, i:5, out:"barrios,comuna", simp:.00002, zmin:13,
    st:() => ({color:"#8e24aa", weight:1, fillOpacity:0}), pop:(p, f) => popCard(`🏘️ ${esc(tit(p.barrios) || "Barrio")}`, p.comuna ? `Comuna ${p.comuna} · Ibagué` : "Ibagué",
      [f ? popBtn("📊 Analizar este barrio", () => mvZona("b", f)) : ""], MV_SRC)},
  ame:{n:"Amenaza urbana (POT Ibagué)", d:"MIVUC · remoción en masa e inundación", e:"⚠️", svc:MV_TRA, i:4, out:"Simbolo,Grado", simp:.00002,
    st:p => { const c = (MV_AME[p.Simbolo] || ["", "#9e9e9e"])[1]; return {color:c, weight:1, fillColor:c, fillOpacity:.38}; },
    pop:p => popCard(`⚠️ Amenaza ${esc((MV_AME[p.Simbolo] || [p.Grado || "sin dato"])[0].toLowerCase())}`, "Zona de amenaza urbana, POT de Ibagué", [popRow("Símbolo", esc(p.Simbolo)), popRow("Como la registra la Alcaldía", esc(p.Grado))], MV_SRC)},
  rie:{n:"Riesgo por predio (POT Ibagué)", d:"MIVUC · riesgo alto y medio · desde zoom 15", e:"🟥", svc:MV_TRA, i:22, out:"RIESGO,VULNERABIL,TIPO_AMENA,OBSERVACIO,codigo", where:MV_RIE_W, zmin:15, vista:true,
    st:p => { const c = (MV_RIE[p.RIESGO] || ["", "#9e9e9e"])[1]; return {color:c, weight:.8, fillColor:c, fillOpacity:.55}; },
    pop:p => popCard(`🟥 ${esc((MV_RIE[p.RIESGO] || [tit(p.RIESGO)])[0])}`, "Predio urbano de Ibagué", [popRow("Vulnerabilidad", esc(tit(p.VULNERABIL))), popRow("Amenaza", esc(p.TIPO_AMENA)), popRow("Observación", esc(p.OBSERVACIO?.trim())), popRow("Código catastral", esc(p.codigo))], MV_SRC)},
  est:{n:"Estudios de detalle de riesgo", d:"MIVUC · barrios con estudio aprobado", e:"📑", svc:MV_TRA, i:1, out:"resolucion,Barrio,Poligono", simp:.00002,
    st:() => ({color:"#0b2a5b", weight:2, dashArray:"3 4", fillColor:"#0b2a5b", fillOpacity:.08}),
    pop:p => popCard(`📑 ${esc(tit(p.Barrio))}`, "Estudio de detalle de amenaza, vulnerabilidad y riesgo", [`<div class="ps" style="margin-top:4px">${esc(p.Poligono)}</div>`, popRow("Acto", esc(p.resolucion))], MV_SRC)},
  lah:{n:"Amenaza por lahares (Ibagué)", d:"MIVUC · POT", e:"🌋", svc:"U6_2_Amenaza_de_Lahares_WFL1", i:8, out:"Id", simp:.00004,
    st:() => ({color:"#5d4037", weight:1.5, fillColor:"#8d6e63", fillOpacity:.35}), pop:() => popCard("🌋 Zona de amenaza por lahares", "POT de Ibagué", [], MV_SRC)},
  inf:{n:"Mejoras e informalidad", d:"Observatorio Catastral · desde zoom 15", e:"🏚️", svc:MV_CAT, i:3, out:"codigo,Area_Sh", zmin:15, vista:true,
    st:() => ({color:"#d84315", weight:1, fillColor:"#ff7043", fillOpacity:.5}),
    pop:p => popCard("🏚️ Mejora o construcción informal", "Observatorio Catastral de Ibagué", [popRow("Área", p.Area_Sh ? `${fmt(p.Area_Sh)} m²` : ""), popRow("Predio (código)", esc(p.codigo))], MV_SRC)},
  ron:{n:"Ronda hídrica (Ibagué)", d:"MIVUC", e:"💧", svc:MV_INF, i:4, out:"Id", simp:.00002,
    st:() => ({color:"#0288d1", weight:1, fillColor:"#4fc3f7", fillOpacity:.3}), pop:() => popCard("💧 Ronda hídrica", "Franja de protección de ríos y quebradas", [], MV_SRC)},
  equ:{n:"Equipamientos de Ibagué", d:"MIVUC · salud, colegios, CAI, acueducto, energía", e:"🏛️", puntos:true},
};
function mvLayers(){ const out = {}; for (const [k, c] of Object.entries(MV)) out["mv_" + k] = {n:c.n, d:c.d, e:c.e, on:false, g:L.layerGroup(), mv:k}; return out; }
const MV_ST = {cache:new Map(), seq:{}, timer:0, renderer:null};
// 🏘️ barrios y comunas de Ibagué como unidad de análisis (Alcaldía, MIVUC): se leen una vez y quedan en memoria
const MV_UNI = {};
function mvUnidades(k){ const c = MV[k === "b" ? "bar" : "com"];
  return MV_UNI[k] ||= (async () => { let fc = MV_ST.cache.get(k === "b" ? "bar" : "com");
    if (!fc) { fc = await MIVUC.geojson(c.svc, c.i, {where:"1=1", outFields:c.out, maxAllowableOffset:c.simp || 0}); MV_ST.cache.set(k === "b" ? "bar" : "com", fc); }
    return fc.features.filter(f => f.geometry).map(f => ({f, n:tit(k === "b" ? f.properties.barrios : f.properties.COMUNAS), com:f.properties.comuna}))
      .filter(x => x.n).sort((a, b) => a.n.localeCompare(b.n, "es", {numeric:true})); })().catch(e => { delete MV_UNI[k]; throw e; }); }
// área de análisis desde un barrio ("b") o comuna ("c") de Ibagué
function mvZona(k, f, opts){ const p = f.properties || {};
  const n = tit(k === "b" ? p.barrios : p.COMUNAS) || (k === "b" ? "Barrio" : "Comuna");
  setZona({polys:gjToPolys(f.geometry), label:k === "b" ? `Barrio ${n}` : n, sub:k === "b" ? `${p.comuna ? `Comuna ${p.comuna} · ` : ""}Ibagué · límite de la Alcaldía (MIVUC)` : "Comuna de Ibagué · límite de la Alcaldía (MIVUC)",
    unidad:{t:k}}, opts); }
async function mvDraw(k){
  const c = MV[k], g = LAY["mv_" + k].g; if (!map.hasLayer(g)) return;
  MV_ST.renderer ||= L.canvas({pane:"unid", padding:.3});
  if (c.puntos) { if (g.getLayers().length) return;
    for (const s of MV_PTS) { let fc; try { fc = await MIVUC.geojson(s.svc, s.i, {}); } catch (e) { continue; }
      for (const f of fc.features) { const p = f.properties, [lo, la] = f.geometry?.coordinates || []; if (la == null) continue;
        pop(L.marker([la, lo], {icon:pin(s.e, s.c, 22), title:s.n(p)}), () => popCard(`${s.e} ${esc(s.n(p))}`, esc(s.s(p)), [popRow("Tipo", s.t)], MV_SRC)).addTo(g); } }
    return; }
  if (c.zmin && map.getZoom() < c.zmin) { g.clearLayers(); return; }
  const id = MV_ST.seq[k] = (MV_ST.seq[k] || 0) + 1;
  let fc;
  if (c.vista) { const b = map.getBounds().pad(.15); if (!MIVUC.cubre({w:b.getWest(), e:b.getEast(), s:b.getSouth(), n:b.getNorth()})) { g.clearLayers(); return; }
    try { fc = await MIVUC.geojson(c.svc, c.i, {...MIVUC.env({w:b.getWest(), e:b.getEast(), s:b.getSouth(), n:b.getNorth()}), where:c.where || "1=1", outFields:c.out}, 8000); }
    catch (e) { toast("Ibagué (MIVUC): " + e.message); return; } }
  else { if (g.getLayers().length) return;
    fc = MV_ST.cache.get(k);
    if (!fc) try { fc = await MIVUC.geojson(c.svc, c.i, {where:c.where || "1=1", outFields:c.out, maxAllowableOffset:c.simp || 0}); MV_ST.cache.set(k, fc); }
    catch (e) { toast("Ibagué (MIVUC): " + e.message); return; } }
  if (id !== MV_ST.seq[k] || !map.hasLayer(g)) return;
  g.clearLayers();
  const gl = L.geoJSON(fc, {renderer:MV_ST.renderer, pane:"unid", style:f => c.st(f.properties || {}),
    onEachFeature:(f, l) => { if (c.pop) l.on("click", e => { if (S.draw) return; L.DomEvent.stopPropagation(e); abrirPop(e.latlng, c.pop(f.properties || {}, f)); });
      if (c.lab) l.bindTooltip(esc(c.lab(f.properties || {})), {permanent:true, direction:"center", className:"mvlab"}); }});
  gl.addTo(g); }
const mvRedibujar = () => { clearTimeout(MV_ST.timer); MV_ST.timer = setTimeout(() => { for (const k in MV) if ((MV[k].vista || MV[k].zmin) && map.hasLayer(LAY["mv_" + k].g)) mvDraw(k); }, 250); };
function legendMivuc(rows){
  if (map.hasLayer(LAY.mv_ame.g)) rows.push(`<b>Amenaza urbana (POT Ibagué)</b>` + ["ARM", "MRM", "BRM", "Ai", "Mi-BRM"].map(s => `<div class="r"><i style="background:${MV_AME[s][1]}"></i>${esc(MV_AME[s][0])}</div>`).join(""));
  if (map.hasLayer(LAY.mv_rie.g)) rows.push(`<b>Riesgo por predio (POT)</b>` + Object.entries(MV_RIE).slice(0, 6).map(([, v]) => `<div class="r"><i style="background:${v[1]}"></i>${esc(v[0])}</div>`).join("") + (map.getZoom() < 15 ? `<div class="r">Acérquese (zoom 15) para verlo</div>` : ""));
  if (map.hasLayer(LAY.mv_inf.g)) rows.push(`<b>Catastro de Ibagué</b><div class="r"><i style="background:#ff7043"></i>Mejora o construcción informal</div>`);
  if (map.hasLayer(LAY.mv_equ.g)) rows.push(`<b>Equipamientos (MIVUC)</b>` + MV_PTS.map(s => `<div class="r"><span style="width:16px;text-align:center">${s.e}</span>${esc(s.k === "tan" ? "Tanque de agua" : s.k === "ptap" ? "Planta de agua" : s.k === "sub" ? "Subestación eléctrica" : s.t)}</div>`).join("")); }

// ---------- analysis ----------
async function analizarMivuc(z, test, out){
  out.mv = null; if (typeof MIVUC === "undefined" || !MIVUC.cubre(test.box)) return;
  const geo = MIVUC.zonaEsri(z.polys), mv = out.mv = {err:[]};
  const intento = async (k, f) => { try { mv[k] = await f(); } catch (e) { mv.err.push(e.message); } };
  await Promise.all([
    intento("com", () => MIVUC.porGrupo(MV_INF, 3, geo, "COMUNAS")),
    intento("bar", () => MIVUC.porGrupo(MV_INF, 5, geo, "barrios")),
    intento("rie", () => MIVUC.porGrupo(MV_TRA, 22, geo, "RIESGO")),
    intento("vul", () => MIVUC.porGrupo(MV_TRA, 22, geo, "VULNERABIL")),
    intento("ame", () => MIVUC.porGrupo(MV_TRA, 4, geo, "Simbolo")),
    intento("inf", () => MIVUC.contar(MV_CAT, 3, geo)),
    intento("lah", () => MIVUC.contar("U6_2_Amenaza_de_Lahares_WFL1", 8, geo)),
    // construcciones (no polígonos: cada piso viene partido y los apartamentos repiten la planta), con su número de pisos
    intento("cons", () => MIVUC.construcciones(geo)),
    intento("estu", () => MIVUC.geojson(MV_TRA, 1, {...geo, outFields:"Barrio,resolucion", returnGeometry:false}).then(d => d.features.map(f => f.properties))),
    intento("pts", async () => { const r = []; for (const s of MV_PTS) { const d = await MIVUC.geojson(s.svc, s.i, {...geo});
      for (const f of d.features) { const [lo, la] = f.geometry?.coordinates || []; r.push({s, p:f.properties, ll:la == null ? null : [la, lo]}); } } return r; }),
  ]);
  const limpio = a => (a || []).filter(([v]) => v != null && String(v).trim()).sort((x, y) => y[1] - x[1]);
  for (const k of ["com", "bar", "rie", "vul", "ame"]) mv[k] = limpio(mv[k]);
}
function htmlMivuc(r){
  const v = r.mv; if (!v) return "";
  const n = k => (v.rie || []).filter(([x]) => x.startsWith(k)).reduce((s, x) => s + x[1], 0);
  const altos = n("RIESGO ALTO"), medios = n("RIESGO MEDIO"), predios = (v.rie || []).reduce((s, x) => s + x[1], 0), maxR = Math.max(1, ...(v.rie || []).map(x => x[1]));
  const ame = (v.ame || []).map(([s, c]) => [MV_AME[s]?.[0] || s, c, MV_AME[s]?.[1] || "#9e9e9e"]);
  const h = [`<h3>🏙️ Ibagué: datos de la Alcaldía <span class="src2">· MIVUC (catastro y POT), en vivo</span></h3>`];
  if (v.err.length && !v.cons && !v.rie) return h.concat(`<div class="hint">No se pudieron leer los datos de la Alcaldía de Ibagué (${esc(v.err[0])}).</div>`).join("");
  const c = v.cons;
  h.push(`<div class="kpis k3">
    <div class="kpi"><span class="e">🏛️</span><div class="v">${c ? fmt(c.n) : "—"}</div><div class="l">construcciones en el catastro${c?.lotes ? ` · en ${fmt(c.lotes)} lotes` : ""}${c?.parcial ? " (área muy grande: solo las primeras)" : ""}</div><div class="fu">Observatorio Catastral</div></div>
    <div class="kpi red"><span class="e">🟥</span><div class="v">${fmt(altos)}</div><div class="l">predios en riesgo alto${medios ? ` · ${fmt(medios)} en riesgo medio` : ""}</div><div class="fu">POT · riesgo urbano</div></div>
    <div class="kpi"><span class="e">🏚️</span><div class="v">${fmt(v.inf || 0)}</div><div class="l">mejoras o construcciones informales</div><div class="fu">Observatorio Catastral</div></div>
  </div>`);
  if (c?.n) { const filas = pisosFilas(c.hist), maxP = Math.max(1, ...filas.map(f => f[1]));
    h.push(`<div class="mini"><b>Construcciones por número de pisos</b></div>` + filas.map(([t, k]) => `<div class="bar"><span class="nm">${t}</span><span class="nb">${fmt(k)}</span><div class="tr"><i style="width:${Math.max(2, 100 * k / maxP)}%;background:#6a1b9a"></i></div></div>`).join("")); }
  if (predios) h.push(`<div class="mini"><b>Riesgo por predio</b> (${fmt(predios)} predios urbanos tocan el área)</div>` + (v.rie || []).map(([k, c]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${(MV_RIE[k] || ["", "#9e9e9e"])[1]}"></span>${esc((MV_RIE[k] || [tit(k)])[0])}</span><span class="nb">${fmt(c)}</span><div class="tr"><i style="width:${Math.max(2, 100 * c / maxR)}%;background:${(MV_RIE[k] || ["", "#9e9e9e"])[1]}"></i></div></div>`).join(""));
  if (v.vul?.length) h.push(`<div class="mini">Vulnerabilidad de los predios: ${v.vul.map(([k, c]) => `${esc(tit(k).replace("Vulnerabilidad ", ""))} <b>${fmt(c)}</b>`).join(" · ")}</div>`);
  if (ame.length) h.push(`<div class="mini"><b>Zonas de amenaza urbana</b> que tocan el área: ${ame.map(([t, c, col]) => `<span class="dot" style="background:${col}"></span>${esc(t)} <b>${c}</b>`).join(" · ")}</div>`);
  if (v.lah) h.push(`<div class="mini">🌋 El área toca la <b>zona de amenaza por lahares</b> del POT.</div>`);
  if (v.estu?.length) h.push(`<div class="mini">📑 Estudios de detalle de riesgo: ${v.estu.map(e => `<b>${esc(tit(e.Barrio))}</b> (${esc(e.resolucion)})`).join(" · ")}</div>`);
  if (v.com?.length) h.push(`<div class="mini">🏙️ ${v.com.length === 1 ? "Comuna" : "Comunas"}: ${v.com.map(([c]) => esc(tit(c))).join(", ")}</div>`);
  if (v.bar?.length) h.push(`<div class="mini">🏘️ ${fmt(v.bar.length)} barrios: ${v.bar.slice(0, 25).map(([b]) => esc(tit(b))).join(", ")}${v.bar.length > 25 ? ` y ${v.bar.length - 25} más (en el Excel)` : ""}</div>`);
  if (v.pts?.length) h.push(`<div class="mini"><b>Equipamientos de la Alcaldía en el área</b> (${v.pts.length})</div><div class="list">${v.pts.slice(0, 40).map((x, i) => `<div class="li"${x.ll ? ` data-mvp="${i}"` : ""}><span class="pin" style="width:18px;height:18px;background:${x.s.c};font-size:10px">${x.s.e}</span><span class="n">${esc(x.s.n(x.p))}</span><span class="s">${esc(x.s.t)}</span></div>`).join("")}</div>`);
  h.push(`<div class="fu2">Alcaldía de Ibagué, MIVUC (ArcGIS Online), consultado ahora. Construcciones: Observatorio Catastral; se cuenta cada construcción una vez (casa, anexo o torre de apartamentos), aunque el catastro parta cada piso en varios polígonos y repita la planta de cada apartamento. La cifra es mayor que la de Google porque el catastro separa viviendas contiguas y anexos que en la imagen de satélite se ven como un solo techo. Riesgo y amenaza: POT de Ibagué (riesgo urbano por predio y zonas de amenaza). Para verlos en el mapa, active las capas de Ibagué.${v.err.length ? ` Algunas consultas fallaron: ${esc(v.err[0])}.` : ""}</div>`);
  return h.join(""); }
// "1 piso: 499", "2 pisos: 242"… hasta 9; de 10 en adelante en una sola fila
function pisosFilas(hist){ const out = [], mas = Object.entries(hist).filter(([p]) => +p >= 10).reduce((a, [, k]) => a + k, 0);
  for (let p = 1; p <= 9; p++) if (hist[p]) out.push([`${p} ${p === 1 ? "piso" : "pisos"}`, hist[p]]);
  if (mas) out.push(["10 pisos o más", mas]); return out; }
function bindMivuc(r){ const v = r.mv; if (!v?.pts) return;
  $$("#res [data-mvp]").forEach(x => x.onclick = () => { const p = v.pts[x.dataset.mvp]; G.sel.clearLayers();
    L.circleMarker(p.ll, {radius:10, weight:3, color:p.s.c, fill:false, interactive:false}).addTo(G.sel); map.setView(p.ll, Math.max(map.getZoom(), 17));
    abrirPop(p.ll, popCard(`${p.s.e} ${esc(p.s.n(p.p))}`, esc(p.s.s(p.p)), [popRow("Tipo", p.s.t)], MV_SRC)); }); }
function textoMivuc(r){ const v = r.mv; if (!v) return [];
  const n = k => (v.rie || []).filter(([x]) => x.startsWith(k)).reduce((s, x) => s + x[1], 0);
  return [`🏛️ Ibagué (catastro): ${fmt(v.cons?.n || 0)} construcciones${v.cons?.n ? ` (${pisosFilas(v.cons.hist).map(([t, k]) => `${t}: ${fmt(k)}`).join(", ")})` : ""}`,
    `🟥 Predios en riesgo alto: ${fmt(n("RIESGO ALTO"))} · medio: ${fmt(n("RIESGO MEDIO"))} (POT Ibagué)`, v.inf ? `🏚️ Mejoras o construcciones informales: ${fmt(v.inf)}` : "",
    v.com?.length ? `🏙️ ${v.com.map(([c]) => tit(c)).join(", ")}` : ""].filter(Boolean); }
function excelMivuc(wb, head, r){ const v = r.mv; if (!v) return [];
  const w = wb.addWorksheet("Ibagué (MIVUC)"); head(w, [{header:"Dato", width:46}, {header:"Valor", width:16}, {header:"Detalle", width:50}]);
  const fila = (a, b, c) => w.addRow([a, b, c ?? ""]);
  fila("Construcciones en el catastro", v.cons?.n || 0, "Cada casa, anexo o torre una vez"); fila("Lotes con construcción", v.cons?.lotes || 0);
  for (const [t, k] of pisosFilas(v.cons?.hist || {})) fila("Construcciones de " + t, k);
  fila("Mejoras o construcciones informales", v.inf || 0);
  for (const [k, c] of v.rie || []) fila("Predios: " + ((MV_RIE[k] || [tit(k)])[0]), c, "POT, riesgo urbano por predio");
  for (const [k, c] of v.vul || []) fila("Predios con " + tit(k).toLowerCase(), c);
  for (const [s, c] of v.ame || []) fila("Zonas de amenaza " + ((MV_AME[s] || [s])[0]).toLowerCase(), c, "POT, amenaza urbana");
  if (v.lah) fila("Toca la zona de amenaza por lahares", "Sí");
  for (const e of v.estu || []) fila("Estudio de detalle de riesgo", tit(e.Barrio), e.resolucion);
  for (const [c] of v.com || []) fila("Comuna", tit(c));
  for (const [b] of v.bar || []) fila("Barrio", tit(b));
  for (const x of v.pts || []) w.addRow([x.s.t, x.s.n(x.p), x.s.s(x.p) + (x.ll ? ` · ${x.ll[0].toFixed(6)}, ${x.ll[1].toFixed(6)}` : "")]);
  w.addRow([]); w.addRow(["Fuente: Alcaldía de Ibagué, MIVUC (Observatorio Catastral y POT), ArcGIS Online, consultado " + new Date().toLocaleString("es-CO")]).font = {italic:true, size:9};
  const n = k => (v.rie || []).filter(([x]) => x.startsWith(k)).reduce((s, x) => s + x[1], 0);
  return [["Construcciones en el catastro de Ibagué", v.cons?.n || 0], ["Predios en riesgo alto (POT Ibagué)", n("RIESGO ALTO")]]; }
const FUENTES_MIVUC = () => [["🏙️ Ibagué (Alcaldía)", "MIVUC de la Alcaldía de Ibagué en ArcGIS Online, leído en vivo: Observatorio Catastral (construcciones, un polígono por piso; mejoras e informalidad), POT (amenaza urbana, riesgo por predio, lahares, estudios de detalle, ronda hídrica), comunas, barrios y equipamientos (salud, colegios, CAI, acueducto, energía). En 3D, cada piso del catastro es una losa de 3 m."]];
