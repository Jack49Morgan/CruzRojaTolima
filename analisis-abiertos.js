// Datos abiertos for Análisis (loaded after analisis.js, uses its helpers): sedes educativas (MinEducación),
// prestadores de salud (REPS, Minsalud), cobertura del suelo (ESA WorldCover 10 m), agropecuario per municipio
// (EVA cultivos, ICA bovinos, UPRA frontera agrícola) and UPRA's Zonas de Protección para la Producción de Alimentos.
// Data: data/analisis/abiertos.json, zppa.json (tools/analisis_abiertos.py), cobertura.json (tools/analisis_cobertura.py),
// data/salud-reps.json (the dashboard's Salud layer).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const AB = {ab:null, cob:null, cobIdx:null, zppa:null, reps:null, munTests:null, p:null,
  load(){ return this.p ||= Promise.all([getJSON(D + "abiertos.json"), getJSON(D + "cobertura.json"), getJSON(D + "zppa.json"), getJSON("data/salud-reps.json")])
    .then(([ab, cob, zppa, reps]) => {
      this.ab = ab; this.cob = cob; this.cobIdx = new Map(cob.c.map(c => [c[0] + "_" + c[1], c]));
      for (const z of zppa.z) { let y = 0, x = 0, n = 0; for (const [lo, la] of z[2][0]) { x += lo; y += la; n++; } z.c = [y / n, x / n]; }
      this.zppa = zppa;
      const byName = new Map(S.lim.mun.map(([n], i) => [normMun(n), i]));
      this.reps = reps.r.map(r => ({...r, mi:byName.get(normMun(reps.cab[r.m]?.[0] || "")) ?? -1}));
      this.repsFuente = reps.fuente; this.repsCorte = reps.corte;
      this.munTests = S.lim.mun.map(([, , gj]) => makeTest({polys:gjToPolys(gj)}));
    }); },
  munAt(c){ return this.munTests.findIndex(t => t(c[0], c[1])); },
};
const COL_C = {O:"#1565c0", N:"#7e57c2"};
const SAL_C = {pub:["Hospital o centro de salud público", "#c8102e"], ips:["IPS privada", "#1565c0"], tep:["Transporte de pacientes (ambulancias)", "#ef6c00"], osd:["Otro prestador", "#6d7b8d"]};
const salKind = r => r.c === "ips" ? (r.n === "Priv" ? "ips" : "pub") : r.c;
const SAL_UB = ["ubicación según OpenStreetMap", "ubicación aproximada: centro de la vereda", "ubicación aproximada: cabecera municipal"];
const COL_UB = ["ubicación según OpenStreetMap", "sin ubicación exacta (MinEducación redondea a ±600 m)", "sin coordenada"];
// Only sites with an exact position go on the map (Jack 2026-12-05); the rest are listed by name in the results.
const colExacta = c => c[8] === 0, salExacta = s => !!(s.u && s.u[2] === 0);
const popCol = c => popCard(`🏫 ${esc(c[2])}`, esc(c[3]), [popRow("Sector", c[4] === "O" ? "Oficial" : "Privado"), popRow("Zona", c[5] === "U" ? "Urbana" : "Rural"),
  popRow("Matrícula 2019", fmt(c[6]) + " estudiantes"), popRow("Barrio o vereda", esc(c[9])), popRow("Municipio", esc(munName(c[7])))], "Fuente: MinEducación · ubicación: OpenStreetMap");
const popSal = s => { const tel = s.t ? String(s.t).split(/\s*[-\/,;]\s*(?=\d{7})/).map(n => `<a href="tel:${esc(n.replace(/[^\d+]/g, ""))}">${esc(n)}</a>`).join(" · ") : "";
  return popCard(`🏥 ${esc(s.s)}`, esc(SAL_C[salKind(s)][0]), [popRow("Prestador", esc(s.p)), popRow("Dirección", esc(s.a)), popRow("Teléfono", tel), popRow("Código REPS", esc(s.k))], "Fuente: REPS, Minsalud · ubicación: OpenStreetMap"); };

// ---------- analysis: called from analizar(z, test, out) ----------
async function analizarAbiertos(z, test, out){
  await AB.load(); const X = AB.ab, mun = z.unidad?.t === "m" ? z.unidad.i : -1;
  out.col = mun >= 0 ? X.col.filter(c => c[7] === mun) : X.col.filter(c => c[0] != null && test(c[0], c[1]));
  out.sal = mun >= 0 ? AB.reps.filter(r => r.mi === mun) : AB.reps.filter(r => r.u && test(r.u[0], r.u[1]));
  // land cover: 1 km cells whose centre is inside; a small area takes the cell it is in
  const K = AB.cob.clases.length, cob = new Array(K).fill(0); let nc = 0;
  for (const c of AB.cob.c) if (test((c[0] + .5) / 100, (c[1] + .5) / 100)) { for (let k = 0; k < K; k++) cob[k] += c[2 + k]; nc++; }
  out.cobUna = false;
  if (!nc) { const ce = centroid(z), c = AB.cobIdx.get(Math.floor(ce[0] * 100) + "_" + Math.floor(ce[1] * 100));
    if (c) { for (let k = 0; k < K; k++) cob[k] = c[2 + k]; nc = 1; out.cobUna = true; } }
  out.cob = nc ? cob.map(x => x / nc / 10) : null; out.cobN = nc;
  out.zppa = AB.zppa.z.filter(p => test(p.c[0], p.c[1]));
  // municipios for the agricultural figures (these are per municipio, not per area)
  const ms = new Set();
  if (mun >= 0) ms.add(mun);
  else if (z.unidad?.t === "v") ms.add(S.lim.mun.findIndex(([n]) => normMun(n) === normMun(S.lim.vm[S.lim.v[z.unidad.i][0]])));
  else { const m0 = AB.munAt(centroid(z)); if (m0 >= 0) ms.add(m0);
    for (const u of out.unid.values()) { const i = S.lim.mun.findIndex(([n]) => normMun(n) === normMun(u.m)); if (i >= 0) ms.add(i); } }
  out.muns = [...ms].filter(i => i >= 0).slice(0, 6);
}

// ---------- results ----------
function htmlAbiertos(r){
  const X = AB.ab, F = X.fuentes, h = [];
  // schools
  const mat = r.col.reduce((s, c) => s + c[6], 0), of = r.col.filter(c => c[4] === "O").length;
  const cs = [...r.col].sort((a, b) => b[6] - a[6]);
  h.push(`<h3>🏫 Sedes educativas <span class="src2">(${fmt(r.col.length)}) · Fuente: MinEducación</span></h3>`);
  h.push(r.col.length ? `<div class="mini"><b>${fmt(mat)}</b> estudiantes matriculados · ${fmt(of)} sedes oficiales, ${fmt(r.col.length - of)} privadas · ${fmt(r.col.filter(c => c[5] === "R").length)} rurales</div>
    <div class="list">${cs.slice(0, 40).map((c, i) => `<div class="li${colExacta(c) ? "" : " nx"}"${colExacta(c) ? ` data-col="${i}"` : ""}><span class="pin" style="width:18px;height:18px;background:${COL_C[c[4]]};font-size:9px">🏫</span><span class="n" title="${esc(c[3])}">${esc(c[2])}</span><span class="s">${fmt(c[6])} est.${colExacta(c) ? " · 📍" : ""}</span></div>`).join("")}</div>
    ${cs.length > 40 ? `<div class="hint">…y ${cs.length - 40} más (todas en el Excel)</div>` : ""}
    <div class="fu2">${esc(F.col)}. Matrícula 2019. 📍 = en el mapa (ubicación exacta de OpenStreetMap; tóquela para verla). Las demás no tienen coordenada exacta (MinEducación las publica redondeadas a ±600 m), así que solo se listan aquí${r.zona.unidad?.t === "m" ? "" : "; se cuentan en el área por esa ubicación aproximada"}.</div>`
    : `<div class="hint">No hay sedes educativas registradas en el área.</div>`);
  // health
  const sk = {}; for (const s of r.sal) (sk[salKind(s)] ||= []).push(s);
  const ss = [...r.sal].sort((a, b) => (salKind(a) === "pub" ? 0 : 1) - (salKind(b) === "pub" ? 0 : 1) || a.s.localeCompare(b.s));
  h.push(`<h3>🏥 Prestadores de salud <span class="src2">(${fmt(r.sal.length)}) · Fuente: REPS, Minsalud</span></h3>`);
  h.push(r.sal.length ? `<div class="mini">${Object.keys(SAL_C).filter(k => sk[k]).map(k => `<span class="dot" style="background:${SAL_C[k][1]}"></span>${esc(SAL_C[k][0])}: <b>${sk[k].length}</b>`).join(" · ")}</div>
    <div class="list">${ss.slice(0, 40).map((s, i) => `<div class="li${salExacta(s) ? "" : " nx"}"${salExacta(s) ? ` data-sal="${i}"` : ""}><span class="pin" style="width:18px;height:18px;background:${SAL_C[salKind(s)][1]};font-size:10px">✚</span><span class="n" title="${esc(s.p)}">${esc(s.s)}</span><span class="s">${salExacta(s) ? "📍" : ""}</span></div>`).join("")}</div>
    ${ss.length > 40 ? `<div class="hint">…y ${ss.length - 40} más (todos en el Excel)</div>` : ""}
    <div class="fu2">REPS (Minsalud) en datos.gov.co, corte ${esc(AB.repsCorte)}. 📍 = en el mapa (ubicación exacta de OpenStreetMap). Los demás solo tienen dirección, así que no se dibujan y solo se listan aquí${r.zona.unidad?.t === "m" ? "" : "; en un área dibujada se cuentan por su vereda o cabecera, y pueden faltar algunos"}.</div>`
    : `<div class="hint">Ningún prestador de salud registrado tiene su ubicación en el área.</div>`);
  // land cover
  if (r.cob) { const cl = AB.cob.clases, ord = cl.map((c, k) => [k, r.cob[k]]).filter(x => x[1] >= .5).sort((a, b) => b[1] - a[1]);
    // grouped: urbano (construido) vs rural, and inside rural bosque / cultivos y pastos / otros
    const gs = k => k.reduce((s, i) => s + (r.cob[i] || 0), 0), urb = gs([4]), bos = gs([0, 1]), agr = gs([2, 3]), tot = r.cob.reduce((s, x) => s + x, 0) || 100;
    h.push(`<h3>🌳 Cobertura del suelo <span class="src2">· Fuente: ESA WorldCover 10 m</span></h3>
      <div class="kpis k3 k4">
        <div class="kpi"><div class="v">${fmt(100 * urb / tot)} %</div><div class="l">🏙️ urbano (construido)</div></div>
        <div class="kpi"><div class="v">${fmt(100 * (tot - urb) / tot)} %</div><div class="l">🌄 rural (todo lo demás)</div></div>
        <div class="kpi"><div class="v">${fmt(100 * bos / tot)} %</div><div class="l">🌲 bosque y arbustos</div></div>
        <div class="kpi"><div class="v">${fmt(100 * agr / tot)} %</div><div class="l">🌾 cultivos y pastos</div></div></div>
      <div class="stack">${ord.map(([k, p]) => `<i style="width:${p}%;background:${cl[k][2]}" title="${esc(cl[k][1])} ${fmt1(p)} %"></i>`).join("")}</div>
      ${ord.map(([k, p]) => `<div class="bar"><span class="nm"><span class="dot" style="background:${cl[k][2]}"></span>${esc(cl[k][1])}</span><span class="nb">${fmt1(p)} %${r.area ? ` · ${fmtArea(r.area * p / 100)}` : ""}</span></div>`).join("")}
      <div class="fu2">ESA WorldCover 2021 (10 m, CC BY 4.0), sumado en celdas de 1 km²${r.cobUna ? "; el área es pequeña, así que se muestra la celda de 1 km² donde está" : r.cobN > 1 ? ` (${fmt(r.cobN)} celdas)` : ""}. Cultivos = tierras cultivadas detectadas por satélite; los pastos incluyen potreros.</div>`); }
  // agriculture
  if (r.muns.length) {
    const one = r.muns.length === 1;
    h.push(`<h3>🌾 Agropecuario <span class="src2">· datos del municipio${one ? "" : " (de cada municipio del área)"}, no solo del área</span></h3>`);
    for (const mi of r.muns) { const a = X.agro[mi], tot = a.eva.reduce((s, c) => s + c[2], 0), mx = a.eva[0]?.[2] || 1;
      h.push(`<div class="agro"><div class="ah"><b>${esc(munName(mi))}</b></div>
        <div class="kpis k3">
          <div class="kpi"><span class="e">🌱</span><div class="v">${fmt(tot)} ha</div><div class="l">sembradas en ${esc(X.año_eva)}</div><div class="fu">EVA · MinAgricultura, UPRA</div></div>
          <div class="kpi"><span class="e">🐄</span><div class="v">${a.bov ? fmt(a.bov[0] + a.bov[1]) : "—"}</div><div class="l">bovinos y búfalos${a.bov ? ` en ${fmt(a.bov[2])} predios` : ""}</div><div class="fu">ICA · vacunación 2026</div></div>
          <div class="kpi"><span class="e">🚜</span><div class="v">${fmt(a.fr[0] + a.fr[1])} ha</div><div class="l">frontera agrícola${a.fr[1] ? ` (${fmt(a.fr[1])} ha condicionada)` : ""}</div><div class="fu">UPRA 1:100.000</div></div>
        </div>
        ${a.eva.slice(0, one ? 8 : 4).map(c => `<div class="bar"><span class="nm">${esc(c[0])} <span class="hint">· ${esc(c[1])}</span></span><span class="nb">${fmt(c[2])} ha · ${fmt(c[4])} t</span><div class="tr"><i style="width:${Math.max(2, 100 * c[2] / mx)}%;background:linear-gradient(90deg,#2e7d32,#8bc34a)"></i></div></div>`).join("")}
      </div>`); }
    const zha = r.zppa.reduce((s, z) => s + z[1], 0);
    h.push(`<div class="mini">🛡️ <b>${fmt(r.zppa.length)}</b> zonas de protección para la producción de alimentos (ZPPA) en el área${r.zppa.length ? `, ${fmt(zha)} ha` : ""}.</div>
      <div class="fu2">Cultivos: ${esc(F.eva)} (hectáreas sembradas y toneladas del año; los transitorios suman los dos semestres). Bovinos: ${esc(F.bov)}. Frontera agrícola: ${esc(F.fr)}. ZPPA: ${esc(F.zppa)}.</div>`); }
  return h.join(""); }
function bindAbiertos(r){
  const cs = [...r.col].sort((a, b) => b[6] - a[6]);
  const ss = [...r.sal].sort((a, b) => (salKind(a) === "pub" ? 0 : 1) - (salKind(b) === "pub" ? 0 : 1) || a.s.localeCompare(b.s));
  $$("#res [data-col]").forEach(x => x.onclick = () => { const c = cs[x.dataset.col]; G.sel.clearLayers(); L.circleMarker([c[0], c[1]], {radius:10, weight:3, color:"#1565c0", fill:false, interactive:false}).addTo(G.sel); map.setView([c[0], c[1]], Math.max(map.getZoom(), 16)); abrirPop([c[0], c[1]], popCol(c)); });
  $$("#res [data-sal]").forEach(x => x.onclick = () => { const s = ss[x.dataset.sal]; G.sel.clearLayers(); L.circleMarker([s.u[0], s.u[1]], {radius:10, weight:3, color:"#c8102e", fill:false, interactive:false}).addTo(G.sel); map.setView([s.u[0], s.u[1]], Math.max(map.getZoom(), 16)); abrirPop([s.u[0], s.u[1]], popSal(s)); }); }
function textoAbiertos(r){
  const l = [`🏫 Sedes educativas: ${r.col.length} (${fmt(r.col.reduce((s, c) => s + c[6], 0))} estudiantes)`, `🏥 Prestadores de salud (REPS): ${r.sal.length}`];
  if (r.cob) { const cl = AB.cob.clases; l.push(`🏙️ Urbano ${fmt(r.cob[4] || 0)} % · 🌄 Rural ${fmt(100 - (r.cob[4] || 0))} % (ESA WorldCover)`); l.push("🌳 Cobertura: " + cl.map((c, k) => [c[1], r.cob[k]]).filter(x => x[1] >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, p]) => `${n} ${fmt(p)} %`).join(", ")); }
  for (const mi of r.muns) { const a = AB.ab.agro[mi]; l.push(`🌾 ${munName(mi)}: ${a.eva.slice(0, 3).map(c => `${c[0]} ${fmt(c[2])} ha`).join(", ")}${a.bov ? ` · 🐄 ${fmt(a.bov[0] + a.bov[1])} bovinos` : ""}`); }
  return l; }
const FUENTES_TXT = "MinEducación (sedes), REPS Minsalud (salud), ESA WorldCover (cobertura), EVA MinAgricultura/UPRA (cultivos), ICA (bovinos), UPRA (frontera agrícola, ZPPA)";
function excelAbiertos(wb, head, r){
  const X = AB.ab;
  const w1 = wb.addWorksheet("Sedes educativas"); head(w1, [{header:"Sede", width:36}, {header:"Establecimiento", width:36}, {header:"Sector", width:11}, {header:"Zona", width:9}, {header:"Matrícula 2019", width:14}, {header:"Municipio", width:18}, {header:"Barrio o vereda", width:22}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:"Ubicación", width:40}]);
  for (const c of [...r.col].sort((a, b) => b[6] - a[6])) w1.addRow([c[2], c[3], c[4] === "O" ? "Oficial" : "Privado", c[5] === "U" ? "Urbana" : "Rural", c[6], munName(c[7]), c[9], c[0], c[1], COL_UB[c[8]]]);
  const w2 = wb.addWorksheet("Salud (REPS)"); head(w2, [{header:"Sede", width:36}, {header:"Prestador", width:36}, {header:"Tipo", width:30}, {header:"Código", width:15}, {header:"Dirección", width:34}, {header:"Teléfono", width:16}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:"Ubicación", width:36}]);
  for (const s of r.sal) w2.addRow([s.s, s.p, SAL_C[salKind(s)][0], s.k, s.a, s.t, s.u?.[0], s.u?.[1], SAL_UB[s.u ? s.u[2] : 2]]);
  if (r.cob) { const w3 = wb.addWorksheet("Cobertura del suelo"); head(w3, [{header:"Cobertura (ESA WorldCover 2021)", width:30}, {header:"%", width:8}, {header:"Hectáreas aprox.", width:16}]);
    AB.cob.clases.forEach((c, k) => { if (r.cob[k] > 0) w3.addRow([c[1], +r.cob[k].toFixed(1), Math.round(r.area * r.cob[k] / 100 / 1e4)]); }); }
  if (r.muns.length) { const w4 = wb.addWorksheet("Agropecuario"); head(w4, [{header:"Municipio", width:18}, {header:"Cultivo", width:28}, {header:"Grupo", width:28}, {header:"Ha sembradas " + X.año_eva, width:16}, {header:"Ha cosechadas", width:14}, {header:"Producción (t)", width:14}]);
    for (const mi of r.muns) for (const c of X.agro[mi].eva) w4.addRow([munName(mi), c[0], c[1], c[2], c[3], c[4]]);
    w4.addRow([]); w4.addRow(["Municipio", "Bovinos", "Búfalos", "Predios", "Frontera agrícola (ha)", "Condicionada (ha)"]).font = {bold:true};
    for (const mi of r.muns) { const a = X.agro[mi]; w4.addRow([munName(mi), a.bov?.[0], a.bov?.[1], a.bov?.[2], a.fr[0] + a.fr[1], a.fr[1]]); }
    w4.addRow([]); for (const k of ["eva", "bov", "fr", "zppa"]) w4.addRow(["Fuente: " + X.fuentes[k]]).font = {italic:true, size:9}; }
  return [["Sedes educativas (MinEducación)", r.col.length], ["Estudiantes matriculados 2019", r.col.reduce((s, c) => s + c[6], 0)], ["Prestadores de salud (REPS)", r.sal.length], ["Zonas de protección para la producción de alimentos (UPRA)", r.zppa.length]]; }

// ---------- map layers ----------
function drawCol(){ const g = LAY.col.g; g.clearLayers(); if (!AB.ab) return;
  for (const c of AB.ab.col) if (colExacta(c)) pop(L.circleMarker([c[0], c[1]], {renderer:rPts, radius:c[6] > 500 ? 6.5 : 5, weight:1, color:"#fff", fillColor:COL_C[c[4]], fillOpacity:.9}), () => popCol(c)).addTo(g); }
function drawSal(){ const g = LAY.sal.g; g.clearLayers(); if (!AB.reps) return;
  for (const s of AB.reps) if (salExacta(s)) { const k = salKind(s); pop(L.circleMarker([s.u[0], s.u[1]], {renderer:rPts, radius:k === "pub" ? 6.5 : 5, weight:1, color:"#fff", fillColor:SAL_C[k][1], fillOpacity:.9}), () => popSal(s)).addTo(g); } }
function drawZppa(){ const g = LAY.zppa.g; g.clearLayers(); if (!AB.zppa) return;
  for (const z of AB.zppa.z) L.polygon(z[2].map(r => r.map(([x, y]) => [y, x])), {pane:"unid", weight:1, color:"#2e7d32", fillColor:"#66bb6a", fillOpacity:.35, interactive:false}).addTo(g); }
// taps that reach the map (see tapMapa in analisis.js): UPRA zone, then land-cover cell
function tapAbiertos(ll){ const [la, lo] = ll;
  if (map.hasLayer(LAY.zppa.g) && AB.zppa) for (const z of AB.zppa.z) {
    if (!z.t) z.t = makeTest({polys:z[2].map(r => [r.map(([x, y]) => [y, x])])});
    if (z.t(la, lo)) { abrirPop(ll, popCard("🛡️ Zona de protección para la producción de alimentos", "ZPPA", [popRow("Municipio", esc(munName(z[0]))), popRow("Área", `${fmt1(z[1])} ha`)], "Fuente: UPRA (datos.gov.co enwm-c2z6)")); return true; } }
  if (map.hasLayer(LAY.cob.g) && AB.cob) { const c = AB.cobIdx.get(Math.floor(la * 100) + "_" + Math.floor(lo * 100)); if (c) { const cl = AB.cob.clases;
    abrirPop(ll, popCard("🌳 Cobertura del suelo", "En este km²", cl.map((q, n) => [q, c[2 + n]]).filter(x => x[1] >= 5).sort((a, b) => b[1] - a[1]).map(([q, v]) => popRow(`<span class="dot" style="background:${q[2]}"></span>${esc(q[1])}`, `${fmt1(v / 10)} %`)), "Fuente: ESA WorldCover 2021, 10 m")); return true; } }
  return false; }
function drawCob(){ const g = LAY.cob.g; g.clearLayers(); if (!AB.cob) return; const cl = AB.cob.clases;
  for (const c of AB.cob.c) { let k = 0; for (let q = 1; q < cl.length; q++) if (c[2 + q] > c[2 + k]) k = q;
    L.rectangle([[c[0] / 100, c[1] / 100], [(c[0] + 1) / 100, (c[1] + 1) / 100]], {renderer:rEdif, stroke:false, fillColor:cl[k][2], fillOpacity:.55, interactive:false}).addTo(g); } }
function legendAbiertos(rows){
  if (map.hasLayer(LAY.cob.g) && AB.cob) rows.push(`<b>Cobertura (la mayor en cada km²)</b>` + AB.cob.clases.slice(0, 8).filter((c, k) => k !== 6).map(c => `<div class="r"><i style="background:${c[2]}"></i>${esc(c[1])}</div>`).join(""));
  if (map.hasLayer(LAY.col.g)) rows.push(`<b>Sedes educativas</b><div class="r"><i style="background:${COL_C.O};border-radius:50%"></i>Oficial</div><div class="r"><i style="background:${COL_C.N};border-radius:50%"></i>Privada</div>`);
  if (map.hasLayer(LAY.sal.g)) rows.push(`<b>Salud (REPS)</b>` + Object.values(SAL_C).map(([n, c]) => `<div class="r"><i style="background:${c};border-radius:50%"></i>${esc(n)}</div>`).join(""));
  if (map.hasLayer(LAY.zppa.g)) rows.push(`<b>ZPPA (UPRA)</b><div class="r"><i style="background:#66bb6a"></i>Protección producción de alimentos</div>`); }
const FUENTES_ABIERTOS = () => [
  ["🏫 Sedes educativas", `MinEducación, sedes de preescolar, básica y media con matrícula 2019 (datos.gov.co x5ay-984n): ${fmt(AB.ab.col.length)} sedes en el Tolima. MinEducación publica las coordenadas redondeadas (±600 m); ${fmt(AB.ab.col.filter(c => c[8] === 0).length)} se ubicaron en la escuela de OpenStreetMap con el mismo nombre.`],
  ["🏥 Salud", `REPS de Minsalud (datos.gov.co c36g-9fc2), corte ${AB.repsCorte}: ${fmt(AB.reps.length)} prestadores, la misma capa Salud del tablero. La mayoría no tiene coordenadas y se ubica en la cabecera.`],
  ["🌳 Cobertura del suelo", "ESA WorldCover 2021 v200, 10 m (CC BY 4.0), resumido en celdas de 1 km²."],
  ["🌾 Cultivos", `Evaluaciones Agropecuarias Municipales (EVA) ${AB.ab.año_eva}, MinAgricultura y UPRA (datos.gov.co uejq-wxrr), por municipio.`],
  ["🐄 Bovinos", "ICA, inventario bovino y bufalino del ciclo de vacunación (datos.gov.co cea5-4ctf), por municipio."],
  ["🚜 Frontera agrícola y ZPPA", "UPRA: frontera agrícola 1:100.000 (hectáreas por municipio, fyc7-sbtz) y Zonas de Protección para la Producción de Alimentos (mapa, enwm-c2z6)."],
];
