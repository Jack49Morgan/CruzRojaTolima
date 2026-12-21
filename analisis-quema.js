// 🔥 Área quemada en Análisis espacial: interfaz. El cálculo (Sentinel-2 y Landsat 8/9, dNBR) está en quema.js.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

// ---------- Análisis page ----------
const QM_UI = {capa:null, res:null, ver:"sev", busy:false};
function qmLimpiar(){ QM_UI.capa?.remove(); QM_UI.capa = null; QM_UI.res = null; }
function htmlQuema(r){
  const e = r.zona.evento, f = (e?.fecha || "").slice(0, 10) || new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  return `<h3>🔥 Área quemada <span class="src2">· satélites Sentinel-2 y Landsat, antes y después</span></h3>
    <div class="mini">Para incendios forestales: compara la vegetación antes y después de la fecha y calcula las hectáreas quemadas y qué tan grave fue.</div>
    <div class="row"><label style="font-size:12.5px;font-weight:600;color:var(--muted)">Fecha del incendio <input type="date" id="qmf" value="${esc(f)}" max="${new Date().toISOString().slice(0, 10)}" style="font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--fg)"></label>
      <button type="button" class="btn" id="qmgo">🔥 Calcular área quemada</button></div>
    <div id="qmstat" class="hint" hidden></div><div id="qmres"></div>
    <div class="fu2">Sentinel-2 L2A (ESA Copernicus, píxeles de 20 m, pasa cada ~5 días) desde AWS Open Data; si está nublado, también Landsat 8/9 (USGS, 30 m, cada ~8 días) desde Microsoft Planetary Computer. Leído en este navegador. Índice dNBR con umbrales del USGS. Quedan fuera nubes, sombras y agua. Sirve para incendios de más de ~1 ha; espere a una imagen sin nubes después del incendio.</div>
    <div id="iaexp"></div>`; }
function bindQuema(r){
  qmLimpiar(); const go = $("#qmgo"); if (!go) return;
  go.onclick = async () => {
    if (QM_UI.busy) return; const fecha = $("#qmf").value; if (!fecha) { toast("Ponga la fecha del incendio."); return; }
    QM_UI.busy = true; go.disabled = true; const st = $("#qmstat"); st.hidden = false;
    const prog = t => { if (S.result === r) st.innerHTML = `<span class="spin"></span> ${esc(t)}`; };
    try { const q = await QUEMA.auto(r.zona.polys, fecha, prog); if (S.result !== r) return;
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
      <div class="kpi red"><div class="v">${fmt1(q.quemadas)} ha</div><div class="l">quemadas (${fmt1(pct(q.ha.slice(1).reduce((s, x) => s + x, 0) / q.pxha))} % del área vista)</div></div>
      <div class="kpi"><div class="v">${fmt1(q.ha[3] + q.ha[4])} ha</div><div class="l">severidad moderada alta o alta</div></div>
      <div class="kpi"><div class="v">${fmt(q.cubierto * 100)} %</div><div class="l">del área se pudo ver (sin nubes)</div></div></div>
    <div class="stack">${CL.map((c, k) => k && q.ha[k] ? `<i style="width:${pct(q.ha[k] / q.pxha)}%;background:${c.c}" title="${esc(c.n)}"></i>` : "").join("")}</div>
    ${CL.map((c, k) => `<div class="bar"><span class="nm"><span class="dot" style="background:${c.c || "#cfd8dc"}"></span>${esc(c.n)}</span><span class="nb">${fmt1(q.ha[k])} ha · ${fmt1(pct(q.ha[k] / q.pxha))} %</span></div>`).join("")}
    <div class="mini">${esc(q.sensor)} · imagen antes: <b>${fd(q.antes.fecha)}</b> · después: <b>${fd(q.despues.fecha)}</b>${q.probados?.length > 1 ? ` <span class="muted">(${esc(q.probados.join(", "))})</span>` : ""}</div>
    <div class="seg" id="qmver" style="margin:4px 0">${[["sev", "Severidad"], ["antes", "Antes"], ["despues", "Después"], ["no", "Ocultar"]].map(([k, n]) => `<button type="button" data-v="${k}" class="${QM_UI.ver === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="fu2">dNBR = NBR antes − NBR después (infrarrojo cercano y SWIR2: B08/B12 en Sentinel-2, B5/B7 en Landsat). Umbrales USGS: baja 0,10 · moderada baja 0,27 · moderada alta 0,44 · alta 0,66. En gris: píxeles con nubes en alguna de las dos imágenes. Cambios por cosechas o quemas agrícolas también pueden aparecer: revise con Antes y Después.</div>`;
  if (typeof expPintar === "function") expPintar();
  $$("#qmver button").forEach(b => b.onclick = () => { QM_UI.ver = b.dataset.v; $$("#qmver button").forEach(x => x.classList.toggle("on", x === b)); qmCapa(); });
  qmCapa(); }
function textoQuema(r){ const q = r.quema; if (!q) return [];
  return [`🔥 Área quemada (${q.sensor}, ${q.antes.fecha.split("-").reverse().join("/")} → ${q.despues.fecha.split("-").reverse().join("/")}): ${fmt1(q.quemadas)} ha, ${fmt1(q.ha[3] + q.ha[4])} ha de severidad moderada alta o alta`]; }
