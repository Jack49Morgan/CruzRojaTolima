// "¿Cada cuánto llueve así?" (index.html): the last 24 h of a station against IDEAM's own maps of the 24 h rain expected on average once
// every 10, 20, 30, 40, 50 and 100 years (1981-2010; data/lluvia-retorno.json, tools/lluvia_retorno.py). index.html calls LluviaRetorno({…}) once.
// IDEAM gives classes of 50 mm ("100 - 150"), not exact figures. So a period is "reached" only from the top of its class, "not reached"
// only below its bottom, and in between the page says that it cannot tell. No figure of our own, and nothing beyond 100 years.
function LluviaRetorno({fmt, dudosa = () => false, periodo = () => "Últimas 24 h"}){
const RET = {ok:false, d:null};
const RET_AVISO = 50;         // mm: from here the pop-up says something; below it the block is only in the station panel
async function cargarRetorno(){
  if (RET.ok) return;
  try { RET.d = await fetch("data/lluvia-retorno.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }); RET.ok = true; } catch (e) { console.warn("lluvia retorno:", e.message); }
}
// point in the rings of a zone (even-odd, so holes count), in thousandths of a degree
function dentro(rs, x, y){
  let c = false;
  for (const r of rs) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
}
const memo = {};
// [{t, a, b}]: IDEAM's class at the point for each period (b null = "> 200"); null outside the map
function retLugar(lat, lon){
  if (!RET.d || !isFinite(lat) || !isFinite(lon)) return null;
  const k = lat + "," + lon; if (k in memo) return memo[k];
  const out = RET.d.mapas.map(m => { const z = m.zonas.find(z => dentro(z[2], 1000 * lon, 1000 * lat)); return z && {t:m.t, a:z[0], b:z[1]}; });
  return memo[k] = out.every(Boolean) ? out : null;
}
// si: longest period surely reached; no: shortest one surely not reached (null = none)
function retCompara(mm, L){
  return {si:L.filter(x => x.b != null && mm >= x.b).at(-1)?.t ?? null, no:L.find(x => mm < x.a)?.t ?? null};
}
function retFrase(mm, L){
  const {si, no} = retCompara(mm, L), p = L[0].t;
  if (no === p) return [`Más frecuente que 1 vez cada ${p} años`, "--nr3"];
  if (si && no) return [`Entre 1 vez cada ${si} y cada ${no} años`, "--nr4"];
  if (si) return [`Menos frecuente que 1 vez cada ${si} años`, "--nr5"];
  if (no) return [`Fuerte, pero no llega a 1 vez cada ${no} años`, "--nr4"];
  return ["Fuerte: los rangos del IDEAM no precisan cada cuánto", "--nr4"];
}
const clase = x => x.b == null ? `más de ${x.a} mm` : `${x.a} a ${x.b} mm`;
let abierto = false;          // stays as the person left it when the panel is drawn again
function retornoHtml(s, corto){
  const mm = s.today; if (mm == null || s.davis || dudosa(s)) return "";
  if (corto && mm < RET_AVISO) return "";
  const L = retLugar(s.lat, s.lon); if (!L) return "";
  const [t, c] = retFrase(mm, L), chip = `<span class="nrm" style="--c:var(${c})">${t}</span>`;
  if (corto) return `<div class="nrmb"><b>¿Cada cuánto se presenta una lluvia así?</b><br>${chip}</div>`;
  const fila = x => `<tr><td>1 vez cada ${x.t} años</td><td>${Math.round(100 / x.t * 10) / 10} %</td><td><b>${clase(x)}</b></td></tr>`;
  return `<div class="nrmb"><b>¿Cada cuánto se presenta una lluvia así?</b> ${mm < 10 ? "" : chip}<div>${periodo()}: <b>${fmt(mm)} mm</b></div>`
    + `<details class="retd"${abierto ? " open" : ""}><summary>Lluvia máxima en 24 h según el IDEAM (periodos de retorno)</summary>`
    + `<table><tr><th>En promedio</th><th>Probabilidad cada año</th><th>Lluvia en 24 h</th></tr>${L.map(fila).join("")}</table>`
    + `<p>«1 vez cada 100 años» no significa que ocurra cada 100 años exactos: es una probabilidad de 1 % cada año, y puede presentarse en dos años seguidos.</p>`
    + `<p><b>Margen:</b> el IDEAM publica rangos de 50 mm, no un valor exacto. Son mapas nacionales con 30 años de datos (1981–2010): 50 y 100 años son una proyección, y el límite entre zonas es aproximado. No mide aguaceros cortos: 60 mm en una hora pueden causar una emergencia aunque 60 mm en 24 h sean comunes. No es un umbral de alerta.</p>`
    + `<small>Fuente: IDEAM, lluvias máximas absolutas en 24 horas por periodo de retorno.</small></details></div>`;
}
if (typeof document !== "undefined") document.addEventListener("toggle", e => { if (e.target.classList?.contains("retd")) abierto = e.target.open; }, true);
return {RET, cargarRetorno, retLugar, retCompara, retFrase, retornoHtml};
}
if (typeof module !== "undefined") module.exports = LluviaRetorno;
