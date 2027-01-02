// 🏛️ Colombia en Mapas en Análisis espacial (Jack 2026-12-24): qué edificios públicos hay en el área y cuál es la ayuda más
// cercana (DANE 2025), qué edificaciones podrían servir para albergar personas (sin decir que estén aprobadas), cuántas
// construcciones hay por número de pisos fuera de Ibagué (catastro del IGAC) y qué parte del área se ha inundado en La Niña.
// Los datos los lee capas-tablero.js (data/cem) e igac-catastro.js (en vivo). Se carga después de analisis-mivuc.js y antes de
// analisis.js (usa sus funciones cuando ya existen).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
// nearest help: [emoji, name, which buildings]
const CEM_AYUDA = [["🏥", "Salud: hospital, clínica o puesto", q => ["Hospital", "Clínica", "Centro y/o puesto de salud", "Unidad básica de atención - UBA"].includes(q.tipo)],
  ["🚒", "Bomberos", q => q.tipo === "Estación de bomberos"], ["👮", "Policía", q => q.cat === "seg" && q.tipo !== "Estación de bomberos"], ["🏛️", "Alcaldía", q => q.tipo === "Alcaldía municipal"]];
// roofed buildings that are used as shelters; only a list to go and check
const CEM_REFUGIO = ["Coliseo", "Cancha cubierta", "Escuela o colegio", "Casa de la cultura", "Centro de cultura", "Centro de congregación", "Hogar de paso", "Unidad deportiva"];
const CEM_NOTA = "Lista de edificaciones por verificar en el sitio: ninguna está aprobada como albergue. Eso lo decide el Consejo Municipal de Gestión del Riesgo.";
const CEM_CERCA = 3000;   // metres around the area where shelter buildings are also looked for

async function analizarCEM(z, test, out){
  const r = out.cem = {eq:[], ayuda:[], ref:[], cat:null, inu:null, sgc:null, err:[]}, b = test.box, c = centroid(z);
  const falla = n => e => { console.warn(n, e); r.err.push(n); };
  await Promise.all([
    CapasTablero.equipamientos().then(E => {
      r.eq = E.filter(q => test(q.lat, q.lon));
      const d = q => dist(c, [q.lat, q.lon]);
      for (const [e, n, si] of CEM_AYUDA) { const q = E.filter(si).map(q => [d(q), q]).sort((p, s) => p[0] - s[0])[0]; if (q) r.ayuda.push({e, n, q:q[1], m:q[0], dentro:test(q[1].lat, q[1].lon)}); }
      // distance to the area: 0 inside, else to its nearest corner or side
      const borde = q => { let m = 1e12; const kx = 111320 * Math.cos(q.lat * Math.PI / 180), ky = 110574;
        for (const p of z.polys) for (const a of p) for (let i = 0; i < a.length; i++) { const [y1, x1] = a[i], [y2, x2] = a[(i + 1) % a.length], ax = (x1 - q.lon) * kx, ay = (y1 - q.lat) * ky, bx = (x2 - x1) * kx, by = (y2 - y1) * ky;
          const t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / (bx * bx + by * by || 1))); m = Math.min(m, Math.hypot(ax + t * bx, ay + t * by)); } return m; };
      const gr = CEM_CERCA / 110000;
      r.ref = E.filter(q => CEM_REFUGIO.includes(q.tipo) && q.lat > b.s - gr && q.lat < b.n + gr && q.lon > b.w - gr && q.lon < b.e + gr)
        .map(q => ({q, m:test(q.lat, q.lon) ? 0 : borde(q)})).filter(x => x.m <= CEM_CERCA).sort((p, s) => p.m - s.m || p.q.n.localeCompare(s.q.n)); }).catch(falla("equipamientos")),
    CatIGAC.indice().then(async () => { if (CatIGAC.cubre(b)) { const p = await CatIGAC.porPisos(MIVUC.zonaEsri(z.polys)); if (p.n) r.cat = p; } }).catch(falla("catastro del IGAC")),
    z.unidad?.t === "m" ? CapasTablero.sgcMun(S.lim.mun[z.unidad.i][0]).then(m => { r.sgc = m; }).catch(falla("amenaza del SGC")) : null,
    CapasTablero.datos("inu").then(F => { r.inu = cemInundado(F, z, test); }).catch(falla("inundaciones")),
  ]);
}
// share of the area flooded each year: a grid of up to 80 × 80 points over it
function cemInundado(F, z, test){
  const b = test.box, N = 80, pts = [], por = {};
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const la = b.s + (b.n - b.s) * (i + .5) / N, lo = b.w + (b.e - b.w) * (j + .5) / N; if (test(la, lo)) pts.push([lo, la]); }
  if (!pts.length) return null;
  const en = (x, y, a) => { let c = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) c = !c; return c; };
  const algun = new Set();
  for (const f of F) { const g = f.geometry.coordinates; let w = 180, e = -180, s = 90, n = -90; for (const [x, y] of g[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
    if (w > b.e || e < b.w || s > b.n || n < b.s) continue; const S_ = por[f.properties.sub] ||= new Set();
    pts.forEach(([x, y], i) => { if (x >= w && x <= e && y >= s && y <= n && en(x, y, g[0]) && !g.slice(1).some(h => en(x, y, h))) { S_.add(i); algun.add(i); } }); }
  const pct = c => 100 * c.size / pts.length;
  return {total:pct(algun), anos:Object.entries(por).map(([y, c]) => [y, pct(c)]).filter(x => x[1] > 0)}; }
const cemPct = v => v > 0 && v < 1 ? "menos del 1 %" : `cerca del ${Math.round(v)} %`;
const cemSgc = (m, a = "", b = "") => ["baja", "media", "alta", "muy alta"].map((n, i) => `${n} ${a}${fmt1(m[i])} %${b}`).reverse().join(", ");
const cemLi = (q, k, i, der) => `<div class="li" data-cem="${k}${i}"><span class="pin" style="width:18px;height:18px;background:${CapasTablero.EQ[q.cat][2]};font-size:10px">${CapasTablero.EQ[q.cat][0]}</span><span class="n" title="${esc(q.tipo)}">${esc(q.n)}</span><span class="s">${der}</span></div>`;

function htmlCEM(r){
  const v = r.cem; if (!v) return ""; const EQ = CapasTablero.EQ, h = [], cats = {};
  for (const q of v.eq) (cats[q.cat] ||= []).push(q);
  const ks = Object.keys(EQ).filter(k => cats[k]);
  h.push(`<h3>🏛️ Edificios públicos <span class="src2">(${fmt(v.eq.length)}) · Fuente: DANE, 2025</span></h3>`);
  h.push(ks.length ? `<div class="chips" id="cemchips">${ks.map(k => `<button type="button" class="chip" data-c="${k}"><span class="d" style="background:${EQ[k][2]}">${EQ[k][0]}</span>${esc(EQ[k][1])} <b>${cats[k].length}</b></button>`).join("")}</div><div class="list" id="cemlist" hidden></div>`
    : `<div class="hint">El DANE no tiene edificios públicos en el área. Solo cubre cabeceras y centros poblados.</div>`);
  if (v.ayuda.length) h.push(`<div class="mini"><b>Servicios de emergencia más cercanos</b> al centro del área, en línea recta</div><div class="list">${v.ayuda.map((a, i) => `<div class="li" data-cem="a${i}"><span class="pin" style="width:18px;height:18px;background:${EQ[a.q.cat][2]};font-size:10px">${a.e}</span><span class="n" title="${esc(a.n)}">${esc(a.q.n)}</span><span class="s">${esc(a.q.mun)} · ${fmtDist(a.m)}</span></div>`).join("")}</div><div class="fu2">Según el DANE, cuyo registro puede estar incompleto. Confirme la sede antes de incluirla en un plan.</div>`);
  if (v.ref.length) { const den = v.ref.filter(x => !x.m).length;
    h.push(`<div class="mini"><b>Edificaciones que podrían servir de albergue</b>: ${fmt(den)} en el área y ${fmt(v.ref.length - den)} a menos de ${fmtDist(CEM_CERCA)}</div>
      <div class="list">${v.ref.slice(0, 30).map((x, i) => cemLi(x.q, "r", i, `${esc(x.q.tipo)} · ${x.m ? fmtDist(x.m) : "en el área"}`)).join("")}</div>${v.ref.length > 30 ? `<div class="hint">…y ${v.ref.length - 30} más (todas en el Excel)</div>` : ""}<div class="fu2">${CEM_NOTA}</div>`); }
  if (v.cat) { const filas = pisosFilas(v.cat.hist), mx = Math.max(1, ...filas.map(f => f[1]));
    h.push(`<h3>🏛️ Construcciones por número de pisos <span class="src2">(${fmt(v.cat.n)}) · Fuente: IGAC, catastro oct. 2026</span></h3>` + filas.map(([t, k]) => `<div class="bar"><span class="nm">${t}</span><span class="nb">${fmt(k)}</span><div class="tr"><i style="width:${Math.max(2, 100 * k / mx)}%;background:#6a1b9a"></i></div></div>`).join("")
      + `<div class="fu2">${fmt(v.cat.n - v.cat.rural)} urbanas y ${fmt(v.cat.rural)} rurales. Municipios distintos de Ibagué. Al catastro del IGAC le faltan manzanas (por ejemplo en el centro de El Espinal) y buena parte de lo rural: la cifra puede ser menor que la de techos vistos por satélite.</div>`); }
  if (v.inu) h.push(`<h3>🌊 Zonas inundadas en años de La Niña <span class="src2">· Fuente: IDEAM e IGAC, 1:100.000</span></h3>` + (v.inu.anos.length
    ? `<div class="mini">En La Niña de ${v.inu.anos.map(([y, p]) => `<b>${y}</b> se inundó ${cemPct(p)} del área`).join("; en la de ")}.</div>` : `<div class="hint">El área no aparece inundada en La Niña de 1988, 2000, 2011 ni 2012. No descarta crecientes de quebradas.</div>`));
  if (v.sgc) h.push(`<h3>⛰️ Amenaza por movimientos en masa <span class="src2">· Fuente: SGC, 1:100.000</span></h3><div class="mini">Del municipio: ${cemSgc(v.sgc, "<b>", "</b>")}.</div><div class="fu2">Escala regional: no es adecuada para decidir sobre una ladera o una vivienda. Véala en el mapa con 🗺️ Tablero.</div>`);
  if (v.err.length) h.push(`<div class="hint">No se pudo leer: ${esc(v.err.join(", "))}.</div>`);
  return h.join(""); }

const popCEM = q => popCard(`${CapasTablero.EQ[q.cat][0]} ${esc(q.n)}`, esc(q.tipo), [popRow("Municipio", esc(q.mun)), popRow("Coordenadas", `${q.lat.toFixed(5)}, ${q.lon.toFixed(5)}`)], "Fuente: DANE, equipamientos 2025");
function bindCEM(r){ const v = r.cem; if (!v) return; let vis = [];
  const ver = q => { const ll = [q.lat, q.lon]; G.sel.clearLayers(); L.circleMarker(ll, {radius:10, weight:3, color:CapasTablero.EQ[q.cat][2], fill:false, interactive:false}).addTo(G.sel); map.setView(ll, Math.max(map.getZoom(), 16)); abrirPop(ll, popCEM(q)); };
  const liga = raiz => raiz.querySelectorAll("[data-cem]").forEach(x => x.onclick = () => { const k = x.dataset.cem[0], i = +x.dataset.cem.slice(1); ver(k === "a" ? v.ayuda[i].q : k === "r" ? v.ref[i].q : vis[i]); });
  liga($("#res"));
  $$("#cemchips .chip").forEach(b => b.onclick = () => { const on = !b.classList.contains("on"), l = $("#cemlist"); $$("#cemchips .chip").forEach(x => x.classList.remove("on")); G.sel.clearLayers();
    if (!on) { l.hidden = true; return; } b.classList.add("on"); l.hidden = false;
    vis = v.eq.filter(q => q.cat === b.dataset.c).sort((p, s) => p.n.localeCompare(s.n)); l.innerHTML = vis.slice(0, 200).map((q, i) => cemLi(q, "v", i, esc(q.tipo))).join("") + (vis.length > 200 ? `<div class="hint">…y ${vis.length - 200} más (todos en el Excel)</div>` : ""); liga(l);
    vis.forEach(q => pop(L.circleMarker([q.lat, q.lon], {radius:7, weight:2, color:"#fff", fillColor:CapasTablero.EQ[q.cat][2], fillOpacity:.95}), () => popCEM(q)).addTo(G.sel)); }); }

function textoCEM(r){ const v = r.cem; if (!v) return []; const c = {}; for (const q of v.eq) c[q.cat] = (c[q.cat] || 0) + 1;
  return [v.eq.length ? `🏛️ Edificios públicos (DANE 2025): ${Object.keys(CapasTablero.EQ).filter(k => c[k]).map(k => `${CapasTablero.EQ[k][1]} ${c[k]}`).join(", ")}` : "",
    ...v.ayuda.map(a => `${a.e} ${a.n}, más cercano: ${a.q.n} (${a.q.mun}), a ${fmtDist(a.m)} en línea recta`),
    v.ref.length ? `🏠 Edificaciones por revisar como posible albergue (ninguna aprobada): ${v.ref.filter(x => !x.m).length} en el área, ${v.ref.filter(x => x.m).length} a menos de ${fmtDist(CEM_CERCA)}` : "",
    v.cat ? `🏛️ Catastro (IGAC): ${fmt(v.cat.n)} construcciones (${pisosFilas(v.cat.hist).map(([t, k]) => `${t}: ${fmt(k)}`).join(", ")})` : "",
    v.sgc ? `⛰️ Amenaza por movimientos en masa en el municipio (SGC, 1:100.000): ${cemSgc(v.sgc)}` : "",
    v.inu?.anos.length ? `🌊 Zona inundada en La Niña de ${v.inu.anos.map(([y, p]) => `${y} (${cemPct(p)} del área)`).join(", ")}` : ""].filter(Boolean); }

function excelCEM(wb, head, r){ const v = r.cem; if (!v) return [];
  const w = wb.addWorksheet("Edificios públicos"); head(w, [{header:"Grupo", width:36}, {header:"Tipo", width:34}, {header:"Nombre", width:44}, {header:"Municipio", width:20}, {header:"Latitud", width:11}, {header:"Longitud", width:11}]);
  for (const q of [...v.eq].sort((a, b) => a.cat.localeCompare(b.cat) || a.n.localeCompare(b.n))) w.addRow([CapasTablero.EQ[q.cat][1], q.tipo, q.n, q.mun, q.lat, q.lon]);
  w.addRow([]); w.addRow(["Fuente: DANE, equipamientos 2025. Cabeceras y centros poblados."]).font = {italic:true, size:9};
  const a = wb.addWorksheet("Ayuda y albergues"); head(a, [{header:"Para qué", width:36}, {header:"Nombre", width:44}, {header:"Tipo", width:30}, {header:"Municipio", width:20}, {header:"Distancia (m)", width:14}, {header:"Latitud", width:11}, {header:"Longitud", width:11}, {header:"Revisada", width:12}]);
  for (const x of v.ayuda) a.addRow([x.n, x.q.n, x.q.tipo, x.q.mun, Math.round(x.m), x.q.lat, x.q.lon, ""]);
  for (const x of v.ref) a.addRow(["Posible albergue (sin aprobar)", x.q.n, x.q.tipo, x.q.mun, Math.round(x.m), x.q.lat, x.q.lon, ""]);
  a.addRow([]); a.addRow(["Ayuda: distancia en línea recta desde el centro del área. Albergues: distancia al borde del área (0 = adentro). " + CEM_NOTA]).font = {italic:true, size:9};
  if (v.cat) { const p = wb.addWorksheet("Pisos (IGAC)"); head(p, [{header:"Pisos", width:18}, {header:"Construcciones", width:16}]); for (const [t, k] of pisosFilas(v.cat.hist)) p.addRow([t, k]);
    p.addRow([]); p.addRow(["Fuente: " + CatIGAC.FUENTE + ". Municipios distintos de Ibagué."]).font = {italic:true, size:9}; }
  return [["Edificios públicos en el área (DANE 2025)", v.eq.length], ["Edificaciones por revisar como posible albergue, en el área", v.ref.filter(x => !x.m).length], ...(v.cat ? [["Construcciones del catastro (IGAC)", v.cat.n]] : []),
    ...(v.inu?.anos || []).map(([y, p]) => [`Área inundada en La Niña de ${y} (%)`, Math.round(p)]), ...(v.sgc ? [["Municipio en amenaza alta o muy alta por movimientos en masa (SGC, %)", +(v.sgc[2] + v.sgc[3]).toFixed(1)]] : [])]; }

const FUENTES_CEM = () => [["🏛️ Edificios públicos", "DANE, equipamientos 2025, por Colombia en Mapas: 4.958 en el Tolima, solo cabeceras y centros poblados. " + CEM_NOTA],
  ["🏛️ Pisos fuera de Ibagué", CatIGAC.FUENTE + ", CC BY 4.0, consultada en vivo: construcciones con su número de pisos. Le faltan manzanas y buena parte de lo rural."],
  ["🌊 Inundaciones pasadas", "IDEAM e IGAC, zonas inundadas en La Niña de 1988, 2000, 2011 y 2012, escala 1:100.000."],
  ["⛰️ Amenaza por movimientos en masa", "Servicio Geológico Colombiano, mapa nacional 1:100.000: porcentaje de cada municipio (sin cifra para Natagaima). Escala regional."]];
