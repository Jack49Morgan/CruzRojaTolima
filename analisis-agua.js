// 💧 Agua and 🌡️ El Niño for Análisis (loaded before analisis.js, uses its helpers): Cortolima's Evaluación Regional del Agua,
// phases I and II (era-agua.js, data/era-cortolima.json), and the figures of the El Niño page (el-nino-calculo.js: CHIRPS rain and
// SPI, FLDAS soil and mean temperature, ERA5-Land maximum temperature, NDVI, UNGRD). Water is worked out for the chosen area; El Niño figures exist only per municipio.
// If these files fail to load, the rest of the analysis goes on without them.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const AG = {ok:false, R:null, ung:null, por:new Map(), p:null,
  load(){ return this.p ||= AB.load().then(() => Promise.all([EraAgua.load(), getJSON("data/historico-lluvia.json"), getJSON("data/el-nino/clima.json"), getJSON("data/el-nino/fldas.json"), getJSON("data/municipios-tolima.json"), getJSON("data/historico-eventos.json").catch(() => null)]))
    .then(([, l, c, f, g, u]) => { ENino.preparar(l, c, AB.ab, g.geo, f); this.R = new Map(ENino.puestos(Object.keys(ENino.CRIT)).map(r => [r.n, r])); this.ung = u;
      this.por = new Map(ENino.nombres.map(q => [normMun(q), q])); this.ok = true; })
    .catch(e => { this.p = null; throw e; }); },
  // the El Niño page's name for a municipio of limites.json
  nom(mi){ return this.por.get(normMun(munName(mi))); },
};
const AG_MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"], agMes = i => `${AG_MES[i % 12]} de ${ENino.anio(i)}`;
const agSg = (v, d = 0, u = "") => v == null ? "—" : (+v.toFixed(d) > 0 ? "+" : +v.toFixed(d) < 0 ? "−" : "") + EraAgua.nf(Math.abs(v), d) + u;
const agUlt = v => { for (let i = v.length - 1; i >= 0; i--) if (ENino.num(v[i])) return i; return -1; };
const AG_ICA = {"Aceptable":"#5a97d0", "Regular":"#e0a030", "Malo":"#c8501e", "Muy malo":"#7a1208"};
const AG_RANK = ["#5e2a0a", "#994e1a", "#cb8545", "#e8bd8c", "#f6e6d3"], agRank = i => AG_RANK[Math.min(4, Math.floor((i - 1) / 10))];
const agFecha = s => s ? `${AG_MES[+s.slice(5) - 1]} de ${s.slice(0, 4)}` : "sin fecha";
const AG_PDF = ["https://cortolima.gov.co/images/ERA/PRODUCTO-19-INFORME-FINAL2-2.pdf", "https://cortolima.gov.co/images/ERA/Informe_final_ERA_F2_v2.pdf"];

function agLayers(){ return {
  ivh:{n:"Riesgo de desabastecimiento de agua", d:"Cortolima, ERA fases I y II · por cuenca, año seco", e:"💧", on:false, g:L.layerGroup()},
  iua:{n:"Uso del agua", d:"Cortolima, ERA fases I y II · por cuenca, año seco", e:"🚰", on:false, g:L.layerGroup()},
  ica:{n:"Calidad del agua medida", d:"Cortolima, ERA · puntos con la fecha de la muestra", e:"🧪", on:false, g:L.layerGroup()},
  nino:{n:"Vulnerabilidad a El Niño", d:"Cálculo propio, por municipio", e:"🌡️", on:false, g:L.layerGroup()}}; }

// ---------- analysis: called from analizar(z, test, out), after analizarAbiertos (needs out.muns) ----------
async function analizarAgua(z, test, out){
  out.agua = null; out.ninos = []; out.ica = [];
  try { await AG.load(); } catch (e) { console.warn("agua y El Niño", e); return; }
  const q = z.unidad?.t === "m" ? AG.nom(z.unidad.i) : null;
  if (q) out.agua = EraAgua.municipio(q);        // whole municipio: the same figures as the El Niño page
  else {                                         // any other area: share of each river unit, from a grid of about 2,500 points
    const b = zoneBox(z), n = 50, c = new Map(); let tot = 0;
    const punto = (la, lo) => { tot++; const u = EraAgua.en(la, lo); if (u) c.set(u.i, (c.get(u.i) || 0) + 1); };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const la = b.s + (i + .5) * (b.n - b.s) / n, lo = b.w + (j + .5) * (b.e - b.w) / n; if (test(la, lo)) punto(la, lo); }
    if (!tot) punto(...centroid(z));
    const l = [...c].map(([i, k]) => [i, 1000 * k / tot]).sort((a, b) => b[1] - a[1]), r = EraAgua.resumen(l);
    out.agua = {...r, ev:Math.min(100, r.ev / 10), l:l.map(([i, m]) => ({u:EraAgua.D.u[i], p:m / 10}))}; }
  out.ica = EraAgua.D.ica.filter(p => test(p[0], p[1]));
  out.ninos = out.muns.map(mi => AG.nom(mi)).filter(Boolean); }

// UNGRD reports of a municipio: [forest fires, drought or water shortage]
function agUng(q){ const u = AG.ung; if (!u) return null; const l = u.mun[q] || []; return [l.filter(x => u.tipos[x[1]] === "Incendio forestal").length, l.filter(x => /^Sequía/.test(u.tipos[x[1]])).length]; }
// everything shown of one municipio, once for the panel, the text and the Excel
function agNino(q){ const m = ENino.M[q], e = m.efe.todo, act = ENino.EV.find(x => x.abierto) || null, ev = act || ENino.EV.at(-1), i = agUlt(m.v);
  return {q, m, e, r:AG.R.get(q), act, ev, x:ENino.evento(m, ev), i, spi:m.spi[3][i], jja:m.clim[5] + m.clim[6] + m.clim[7], anual:m.clim.reduce((s, v) => s + v, 0), ung:agUng(q)}; }

// ---------- results ----------
function htmlAgua(r){ if (!r.agua) return `<h3>💧 Agua y 🌡️ El Niño</h3><div class="hint">No se pudieron cargar estos datos. Vuelva a analizar el área.</div>`;
  const E = EraAgua, w = r.agua, h = [], N = v => E.nf(v, v > 0 && v < 1 ? 1 : 0);
  h.push(`<h3>💧 Agua disponible <span class="src2">· Fuente: Cortolima, Evaluación Regional del Agua</span></h3>`);
  if (w.ev < .5) h.push(`<div class="hint">Esta área no está en las fases I y II de la evaluación de Cortolima.</div>`);
  else { const cnt = E.niveles("ivh").map((t, k) => [t, E.VAR.ivh.col[k], w.l.filter(x => x.u.ivh[1] === k).reduce((s, x) => s + x.p, 0)]), tot = cnt.reduce((s, c) => s + c[2], 0) || 1;
    h.push(`<div class="kpis k3 k4">
        <div class="kpi"><div class="v">${N(w.ivh[1])} %</div><div class="l">del área en riesgo alto o muy alto de desabastecimiento, en un año seco</div></div>
        <div class="kpi"><div class="v">${N(w.ivh[0])} %</div><div class="l">en ese riesgo, en un año medio</div></div>
        <div class="kpi"><div class="v">${N(w.iua[1])} %</div><div class="l">con uso del agua alto, muy alto o crítico, en un año seco</div></div>
        <div class="kpi"><div class="v">${N(w.ev)} %</div><div class="l">del área está evaluada${w.ev < 95 ? "; los otros porcentajes son de esa parte" : ""}</div></div></div>
      <div class="stack">${cnt.map(([t, c, p]) => p ? `<i style="width:${100 * p / tot}%;background:${c}" title="${esc(t)} ${N(100 * p / tot)} %"></i>` : "").join("")}</div>
      <div class="mini">Riesgo en un año seco: ${cnt.filter(c => c[2]).map(([t, c, p]) => `<span class="dot" style="background:${c};outline:1px solid #0003"></span>${esc(t)} <b>${N(100 * p / tot)} %</b>`).join(" · ")}</div>
      <div class="hint">Cuencas del área: riesgo en un año seco y qué parte del área ocupan</div>
      <div class="list">${w.l.slice(0, 30).map((x, i) => `<div class="li" data-era="${i}"><span class="dot" style="background:${E.color("ivh", x.u, 1)};outline:1px solid #0003"></span><span class="n" title="${esc(E.cuenca(x.u))}">${esc(x.u.n)}</span><span class="s">${E.nivel("ivh", x.u, 1).toLowerCase()} · ${N(x.p)} %</span></div>`).join("")}</div>
      ${w.l.length > 30 ? `<div class="hint">…y ${w.l.length - 30} más (todas en el Excel)</div>` : ""}
      <div class="fu2">Evaluación Regional del Agua de Cortolima, <a href="${AG_PDF[0]}" target="_blank" rel="noopener">fase I</a> y <a href="${AG_PDF[1]}" target="_blank" rel="noopener">fase II</a>, por cuenca. Toque una cuenca para ver sus datos. El riesgo (IVH) indica ${E.QUE.ivh}. Un acueducto puede tomar el agua de otra cuenca, fuera del área.</div>`); }
  if (r.ica.length) h.push(`<div class="mini">🧪 <b>${E.nf(r.ica.length)}</b> puntos donde Cortolima midió la calidad del agua: ${Object.keys(AG_ICA).map(k => [k, r.ica.filter(p => p[3] === k).length]).filter(x => x[1]).map(([k, n]) => `<span class="dot" style="background:${AG_ICA[k]}"></span>${k.toLowerCase()} <b>${n}</b>`).join(" · ")}</div>
      <div class="list">${r.ica.slice(0, 40).map((p, i) => `<div class="li" data-ica="${i}"><span class="dot" style="background:${AG_ICA[p[3]]}"></span><span class="n" title="${esc(p[2])}">${esc(p[2])}</span><span class="s">${agFecha(p[5])} · 📍</span></div>`).join("")}</div>
      <div class="fu2">Índice de calidad del agua (ICA) de la muestra de esa fecha, no de hoy. Mide el agua del río, del pozo o del vertimiento; no indica si el agua del acueducto es potable.</div>`);
  const L1 = r.ninos.length === 1;
  if (r.ninos.length) h.push(`<h3>🌡️ El Niño <span class="src2">· datos del municipio${L1 ? "" : " (de cada municipio del área)"}, no solo del área</span></h3>`);
  for (const q of r.ninos) { const o = agNino(q), {m, e, x} = o;
    h.push(`<div class="agro"><div class="ah"><b>${esc(q)}</b> · puesto <b>${o.r.i} de ${ENino.nombres.length}</b> en vulnerabilidad <span class="hint">(cálculo propio)</span></div>
      <div class="kpis k3">
        <div class="kpi"><div class="v">${agSg(e.lluvia, 0, " %")}</div><div class="l">lluvia con El Niño, en promedio</div><div class="fu">CHIRPS</div></div>
        <div class="kpi"><div class="v">${E.nf(e.seco)} %</div><div class="l">de los meses de El Niño en sequía; sin El Niño, ${E.nf(e.secoNo)} %</div><div class="fu">SPI-3 con CHIRPS</div></div>
        <div class="kpi"><div class="v">${agSg(e.tx, 1, " °C")}</div><div class="l">temperatura máxima con El Niño</div><div class="fu">ERA5-Land</div></div>
        <div class="kpi"><div class="v">${agSg(e.hs, 1, " %")}</div><div class="l">humedad del suelo con El Niño</div><div class="fu">FLDAS, NASA</div></div>
        <div class="kpi"><div class="v">${E.nf(o.jja)} mm</div><div class="l">lluvia normal de junio a agosto; en el año, ${E.nf(o.anual)} mm</div><div class="fu">CHIRPS 1991-2020</div></div>
        ${e.ndvi != null ? `<div class="kpi"><div class="v">${agSg(e.ndvi, 1, " %")}</div><div class="l">verdor de la vegetación (NDVI) con El Niño, desde 2014</div><div class="fu">NOAA VIIRS</div></div>` : `<div class="kpi"><div class="v">—</div><div class="l">NDVI: la nubosidad impide medirlo con precisión</div><div class="fu">NOAA VIIRS</div></div>`}
      </div>
      <div class="mini">${o.act ? `En el evento actual de El Niño, desde ${agMes(o.ev.i)}` : `En el último evento de El Niño, de ${agMes(o.ev.i)} a ${agMes(o.ev.j)}`}: lluvia <b>${agSg(x.lluvia, 0, " %")}</b> frente a lo normal, humedad del suelo <b>${agSg(x.hs, 0, " %")}</b>. Índice de sequía SPI-3 en ${agMes(o.i)}: <b>${agSg(o.spi, 1)}</b>${o.spi <= -1 ? " (sequía)" : o.spi >= 1 ? " (más húmedo de lo normal)" : " (cerca de lo normal)"}.</div>
      ${o.ung ? `<div class="mini">Reportes a la UNGRD de ${AG.ung.desde.slice(0, 4)} a ${AG.ung.hasta.slice(0, 4)}: <b>${E.nf(o.ung[0])}</b> por incendio forestal y <b>${E.nf(o.ung[1])}</b> por sequía o desabastecimiento de agua.</div>` : ""}
      <div class="mini"><a href="el-nino.html?m=${encodeURIComponent(q)}" target="_blank" rel="noopener">Ver ${esc(q)} en la página de El Niño ↗</a></div></div>`); }
  if (r.ninos.length) h.push(`<div class="fu2">Promedio de los ${ENino.EV.filter(e => !e.abierto).length} eventos de El Niño ya terminados desde 1981, frente a lo normal. El puesto lo calcula este sitio según el grado de sequía del municipio, su temporada seca y su agricultura; no es oficial. El agua de Cortolima no entra en el puesto porque no cubre todo el Tolima.</div>`);
  return h.join(""); }
function bindAgua(r){ if (!r.agua) return;
  $$("#res [data-era]").forEach(x => x.onclick = () => { const u = r.agua.l[x.dataset.era].u; G.sel.clearLayers();
    const p = L.polygon(agPolys(u.g), {pane:"unid", weight:3, color:"#1565c0", fill:false, interactive:false}).addTo(G.sel); map.fitBounds(p.getBounds(), {padding:[30, 30]});
    const c = centroid({polys:[agPolys(u.g).sort((a, b) => b[0].length - a[0].length)[0]]}); abrirPop(c, popEra(u)); });
  $$("#res [data-ica]").forEach(x => x.onclick = () => { const p = r.ica[x.dataset.ica]; G.sel.clearLayers(); L.circleMarker([p[0], p[1]], {radius:10, weight:3, color:"#1565c0", fill:false, interactive:false}).addTo(G.sel); map.setView([p[0], p[1]], Math.max(map.getZoom(), 15)); abrirPop([p[0], p[1]], popIca(p)); }); }
function textoAgua(r){ if (!r.agua) return []; const w = r.agua, N = EraAgua.nf, l = [];
  if (w.ev >= .5) l.push(`💧 Agua (Cortolima): ${N(w.ivh[1])} % del área${w.ev < 95 ? " evaluada" : ""} en riesgo alto o muy alto de desabastecimiento en un año seco`);
  if (r.ica.length) l.push(`🧪 Puntos de calidad del agua: ${r.ica.length}, con ${r.ica.filter(p => /alo$/.test(p[3])).length} en malo o muy malo`);
  for (const q of r.ninos) { const o = agNino(q); l.push(`🌡️ El Niño en ${q}: puesto ${o.r.i} de ${ENino.nombres.length} en vulnerabilidad (cálculo propio), lluvia ${agSg(o.e.lluvia, 0, " %")} en promedio${o.act ? `; en este El Niño ${agSg(o.x.lluvia, 0, " %")}` : ""}`); }
  return l; }
const FUENTES_AGUA_TXT = "Cortolima, Evaluación Regional del Agua fases I y II (agua), CHIRPS (lluvia y sequía), FLDAS de la NASA (humedad del suelo y temperatura media), ERA5-Land (temperatura máxima), NOAA (NDVI, ONI), UNGRD (emergencias)";
function excelAgua(wb, head, r){ if (!r.agua) return [];
  const E = EraAgua, w = r.agua, f1 = (v, d = 1) => v == null ? "" : +v.toFixed(d), pie = (s, t) => { s.addRow([]); s.addRow([t]).font = {italic:true, size:9}; };
  if (w.l.length) { const s = wb.addWorksheet("Agua (Cortolima)"); head(s, [{header:"Cuenca o tramo", width:34}, {header:"Cuenca mayor", width:34}, {header:"% del área analizada", width:14}, {header:"Riesgo de desabastecimiento, año medio", width:20}, {header:"Riesgo, año seco", width:14}, {header:"Uso del agua, año medio", width:16}, {header:"Uso, año seco", width:14}, {header:"Regulación", width:14}, {header:"Rendimiento, año medio (L/s por km²)", width:18}, {header:"Rendimiento, año seco", width:14}, ...E.D.demanda.map(d => ({header:`Demanda: ${d} (L/s)`, width:16}))]);
    for (const {u, p} of w.l) s.addRow([u.n, E.cuenca(u), f1(p), E.nivel("ivh", u, 0), E.nivel("ivh", u, 1), E.nivel("iua", u, 0), E.nivel("iua", u, 1), E.nivel("irh", u), u.rh[0], u.rh[1], ...(u.dh || E.D.demanda.map(() => ""))]);
    pie(s, `Fuente: Cortolima, Evaluación Regional del Agua, fases I y II. Evaluado: ${f1(w.ev, 0)} % del área.`); }
  if (r.ica.length) { const s = wb.addWorksheet("Calidad del agua"); head(s, [{header:"Punto", width:44}, {header:"Calidad (ICA)", width:14}, {header:"Fecha de la muestra", width:18}, {header:"Fase", width:8}, {header:"Latitud", width:11}, {header:"Longitud", width:11}]);
    for (const p of r.ica) s.addRow([p[2], p[3], agFecha(p[5]), p[4] === 1 ? "I" : "II", p[0], p[1]]); pie(s, "Fuente: Cortolima, Evaluación Regional del Agua. Calidad de esa fecha, no de hoy."); }
  if (r.ninos.length) { const s = wb.addWorksheet("El Niño"); head(s, [{header:"Municipio", width:20}, {header:"Puesto de vulnerabilidad (cálculo propio)", width:18}, {header:"Puntos (0 a 100)", width:12}, {header:"Lluvia con El Niño (%)", width:14}, {header:"Meses en sequía con El Niño (%)", width:16}, {header:"Meses en sequía sin El Niño (%)", width:16}, {header:"Temperatura máxima con El Niño (°C)", width:18}, {header:"Humedad del suelo con El Niño (%)", width:18}, {header:"NDVI con El Niño (%)", width:14}, {header:"Lluvia normal jun a ago (mm)", width:16}, {header:"Lluvia normal del año (mm)", width:16}, {header:"Evento de El Niño más reciente, desde", width:18}, {header:"Lluvia en ese evento (%)", width:16}, {header:"Humedad del suelo en ese evento (%)", width:18}, {header:"SPI-3 del último mes", width:12}, {header:"Último mes", width:14}, {header:"Incendios forestales (UNGRD)", width:16}, {header:"Sequía o desabastecimiento (UNGRD)", width:18}]);
    for (const q of r.ninos) { const o = agNino(q), e = o.e; s.addRow([q, o.r.i, f1(o.r.p, 0), f1(e.lluvia), f1(e.seco, 0), f1(e.secoNo, 0), f1(e.tx, 2), f1(e.hs), f1(e.ndvi), f1(o.jja, 0), f1(o.anual, 0), agMes(o.ev.i), f1(o.x.lluvia), f1(o.x.hs), f1(o.spi, 2), agMes(o.i), o.ung?.[0] ?? "", o.ung?.[1] ?? ""]); }
    pie(s, "Lluvia y SPI: CHIRPS v3.0. Humedad del suelo: FLDAS, NASA. Temperatura máxima: ERA5-Land. NDVI: NOAA VIIRS, desde 2014. Emergencias: UNGRD, 2019 a 2025. Los efectos son el promedio de los eventos de El Niño ya terminados desde 1981, frente a lo normal (1991-2020). El puesto no es oficial.");
    const c = wb.addWorksheet("Clima mes a mes"); head(c, [{header:"Municipio", width:20}, {header:"Año", width:8}, {header:"Mes", width:7}, {header:"Lluvia (mm)", width:12}, {header:"Lluvia normal (mm)", width:14}, {header:"SPI-3", width:9}, {header:"Temperatura media (°C)", width:16}, {header:"Humedad del suelo, 0 a 100 cm (% del volumen)", width:16}, {header:"NDVI", width:9}, {header:"ONI", width:8}, {header:"Fase", width:10}]);
    for (const q of r.ninos) { const m = ENino.M[q]; for (let i = 0; i < ENino.n; i++) if (ENino.num(m.v[i])) c.addRow([q, ENino.anio(i), i % 12 + 1, f1(m.v[i], 0), f1(m.clim[i % 12], 0), f1(m.spi[3][i], 2), m.med.t[i] ?? "", m.med.hs[i] ?? "", m.med.ndvi[i] ?? "", ENino.oni[i] ?? "", {N:"El Niño", L:"La Niña"}[ENino.fase[i]] || "Neutral"]); }
    pie(c, "Lluvia: CHIRPS v3.0. Temperatura y suelo: FLDAS (NASA), un modelo, no una medida en el terreno. NDVI: NOAA VIIRS. ONI: NOAA."); }
  return [["Área en riesgo alto o muy alto de desabastecimiento de agua, año seco (%, Cortolima)", w.ev >= .5 ? Math.round(w.ivh[1]) : "Sin evaluar"], ["Puntos de calidad del agua (Cortolima)", r.ica.length]]; }

// ---------- map layers ----------
const agPolys = g => g.map(p => p.map(r => r.map(([x, y]) => [y, x])));
const popEra = u => popCard(`💧 ${esc(u.n)}`, esc(EraAgua.cuenca(u)), EraAgua.filas(u).map(([k, v]) => popRow(k, esc(v))), "Fuente: Cortolima, Evaluación Regional del Agua");
const popIca = p => popCard(`🧪 ${esc(p[2])}`, "Calidad del agua medida", [popRow("Calidad (ICA)", esc(p[3])), popRow("Muestra", agFecha(p[5])), popRow("Coordenadas", `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`)], `Fuente: Cortolima, Evaluación Regional del Agua, fase ${p[4] === 1 ? "I" : "II"}. Es la calidad de esa fecha, no la de hoy.`);
const popNino = (q, mi) => { const o = agNino(q); return popCard(`🌡️ ${esc(q)}`, `Puesto ${o.r.i} de ${ENino.nombres.length} en vulnerabilidad a El Niño`, [popRow("Lluvia con El Niño", agSg(o.e.lluvia, 0, " %")), popRow("Meses en sequía", `${EraAgua.nf(o.e.seco)} % (sin El Niño, ${EraAgua.nf(o.e.secoNo)} %)`), popRow("Lluvia normal, jun a ago", `${EraAgua.nf(o.jja)} mm`), popRow(o.act ? "Lluvia en este El Niño" : "Lluvia en el último evento de El Niño", agSg(o.x.lluvia, 0, " %")),
  popBtn("📊 Analizar el municipio", () => pickUnidad("m", mi))], `Puesto: cálculo propio · lluvia: CHIRPS · <a href="el-nino.html?m=${encodeURIComponent(q)}" target="_blank" rel="noopener">Ver más ↗</a>`); };
function drawEra(k){ const g = LAY[k].g; g.clearLayers(); if (!AG.ok) return;
  for (const u of EraAgua.D.u) L.polygon(agPolys(u.g), {pane:"unid", weight:.7, color:"#7d6a58", fillColor:EraAgua.color(k, u, 1), fillOpacity:.6, interactive:false}).addTo(g); }
function drawIca(){ const g = LAY.ica.g; g.clearLayers(); if (!AG.ok) return;
  for (const p of EraAgua.D.ica) pop(L.circleMarker([p[0], p[1]], {renderer:rPts, radius:5.5, weight:1, color:"#fff", fillColor:AG_ICA[p[3]], fillOpacity:.95}), () => popIca(p)).addTo(g); }
function drawNino(){ const g = LAY.nino.g; g.clearLayers(); if (!AG.ok) return;
  S.lim.mun.forEach(([, , gj], mi) => { const q = AG.nom(mi); if (q) L.polygon(gjToPolys(gj), {pane:"unid", weight:.8, color:"#fff", fillColor:agRank(AG.R.get(q).i), fillOpacity:.6, interactive:false}).addTo(g); }); }
const DRAW_AG = {ivh:() => drawEra("ivh"), iua:() => drawEra("iua"), ica:drawIca, nino:drawNino};
// taps that reach the map (see tapMapa in analisis.js): river unit, then the municipio's El Niño figures
function tapAgua(ll){ if (!AG.ok) return false;
  if (map.hasLayer(LAY.ivh.g) || map.hasLayer(LAY.iua.g)) { const u = EraAgua.en(ll[0], ll[1]); if (u) { abrirPop(ll, popEra(u)); return true; } }
  if (map.hasLayer(LAY.nino.g)) { const mi = AB.munAt(ll), q = mi >= 0 && AG.nom(mi); if (q) { abrirPop(ll, popNino(q, mi)); return true; } }
  return false; }
function legendAgua(rows){ if (!AG.ok) return; const E = EraAgua;
  for (const k of ["ivh", "iua"]) if (map.hasLayer(LAY[k].g)) rows.push(`<b>${E.VAR[k].t}, año seco</b>` + E.niveles(k).map((t, i) => `<div class="r"><i style="background:${E.VAR[k].col[i]}"></i>${t}</div>`).join("") + `<div class="r">Sin color: no evaluado en las fases I y II</div>`);
  if (map.hasLayer(LAY.ica.g)) rows.push(`<b>Calidad del agua (ICA)</b>` + Object.entries(AG_ICA).map(([t, c]) => `<div class="r"><i style="background:${c};border-radius:50%"></i>${t}</div>`).join(""));
  if (map.hasLayer(LAY.nino.g)) rows.push(`<b>Vulnerabilidad a El Niño</b>` + AG_RANK.map((c, i) => `<div class="r"><i style="background:${c}"></i>Puestos ${i * 10 + 1} a ${i === 4 ? 47 : i * 10 + 10}</div>`).join("")); }
const FUENTES_AGUA = () => [
  ["💧 Agua", "Cortolima, Evaluación Regional del Agua (ERA), fases I y II: riesgo de desabastecimiento (IVH), uso (IUA), regulación (IRH), rendimiento y demanda por cuenca, y puntos de calidad del agua. Límites de 2022. No cubren el oriente del Tolima ni las cuencas del Cucuana y el Luisa."],
  ["🌡️ El Niño", "Los datos de la página El Niño, por municipio: lluvia CHIRPS desde 1981, SPI calculado con ella, FLDAS de la NASA (humedad del suelo y temperatura media), ERA5-Land (temperatura máxima), NDVI de NOAA y emergencias de la UNGRD. El puesto de vulnerabilidad es un cálculo propio."],
];
