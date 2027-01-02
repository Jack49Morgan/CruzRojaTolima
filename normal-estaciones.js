// "Frente a lo normal" + pluviómetros dudosos (index.html). index.html calls NormalEstaciones({both, DEP, …}) once.
// - Normal: IDEAM's own 1991-2020 monthly means per station (data/normales-ideam.json, tools/normales_ideam.py). The rain of the
//   last 30 complete days is compared with the normal of those same days (each month's normal spread evenly over its days).
// - Doubtful gauge: it reports, but its total is under 10 % of what the nearest gauges measured on the same days. High values
//   are never questioned: in an emergency a real downpour must not disappear.
function NormalEstaciones({both, DEP, estaciones, ultimo, soqlTime, tolSt, fmt, esc, stName}){
const NORMAL = {ok:false, at:0, ref:null, est:{}, dias:[], err:""};
const NRM_KEY = "sat-tolima-normal-v1";
const NRM = {dias:30, minDias:24, reg:72, regMio:36, regComp:115, frac:.1, fracTramo:.05, minVec:20, vecinas:5};   // 115 of 144 records = 80 %
// IDEAM's classes for rain as % of normal (Nota Técnica IDEAM 001 de 2018)
const NRM_CL = [[0, "Muy por debajo de lo normal", "--nr1"], [40, "Por debajo de lo normal", "--nr2"], [80, "Normal", "--nr3"], [120, "Por encima de lo normal", "--nr4"], [160, "Muy por encima de lo normal", "--nr5"]];
const nrmClase = p => NRM_CL.filter(c => p >= c[0]).at(-1) || NRM_CL[0];
const nrmDM = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const nrmDiaMes = d => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
const nrmKm = (a, b) => 111.2 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180));
const nrmMediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// total of a gauge and of its nearest gauges over the same days; null when there is not enough to compare
function nrmVecinas(id, dias, D, pos){
  const mio = dias.filter(d => D[id][d]?.n >= NRM.regMio);
  if (mio.length < 7 || !pos[id]) return null;
  const v = [];
  for (const o of Object.keys(D).filter(o => o !== id && pos[o]).sort((a, b) => nrmKm(pos[id], pos[a]) - nrmKm(pos[id], pos[b]))) {
    const com = mio.filter(d => D[o][d]?.n >= NRM.reg);
    if (com.length >= .8 * mio.length) v.push({id:o, mm:com.reduce((a, d) => a + D[o][d].s, 0)});
    if (v.length === NRM.vecinas) break;
  }
  return v.length < 3 ? null : {mm:mio.reduce((a, d) => a + D[id][d].s, 0), med:nrmMediana(v.map(x => x.mm)), dias:mio.length, vec:v.map(x => x.id)};
}
// rows: daily sums {codigoestacion, d, s, n}; pos: {id:{lat,lon}}; ref: data/normales-ideam.json
function nrmCalcular(rows, pos, ref, hoy){
  const D = {};
  for (const r of rows) { const d = r.d.slice(0, 10), e = (D[r.codigoestacion] ||= {}), x = (e[d] ||= {s:0, n:0}); x.s += +r.s; x.n += +r.n; }
  // the last day most stations have complete: IDEAM may publish yesterday only in the morning
  const ids = Object.keys(D), todos = [...new Set(ids.flatMap(i => Object.keys(D[i])))].filter(d => d < hoy).sort();
  const fin = todos.filter(d => ids.filter(i => D[i][d]?.n >= NRM.reg).length >= ids.length / 2).at(-1);
  if (!fin) return null;
  const dias = Array.from({length:NRM.dias}, (_, i) => new Date(Date.parse(fin) - (NRM.dias - 1 - i) * 864e5).toISOString().slice(0, 10)), est = {};
  for (const id of ids) {
    const v = nrmVecinas(id, dias, D, pos), e = est[id] = {};
    if (v && v.med >= NRM.minVec && v.mm < NRM.frac * v.med) e.duda = v;
    // a gauge that was stuck part of the month and works again: its 30-day total is short, so no comparison
    else e.parcial = [0, 10, 20].some(k => { const t = nrmVecinas(id, dias.slice(k, k + 10), D, pos); return t && t.med >= NRM.minVec && t.mm < NRM.fracTramo * t.med; });
    const n = ref?.lluvia?.[id.replace(/^0+/, "")]; if (!n) continue;
    const con = dias.filter(d => D[id][d]?.n >= NRM.regComp);
    e.ref = n; e.dias = con.length;
    if (e.duda || e.parcial || con.length < NRM.minDias) continue;
    e.mm = con.reduce((a, d) => a + D[id][d].s, 0);
    e.nor = con.reduce((a, d) => a + n.mm[+d.slice(5, 7) - 1] / nrmDiaMes(d), 0);
    e.pct = e.nor > 0 ? 100 * e.mm / e.nor : null;
  }
  return {est, dias:[dias[0], fin]};
}
async function cargarNormal(){
  if (NORMAL.ok && Date.now() - NORMAL.at < 3600e3) return;
  try {
    if (!NORMAL.ok) { const c = JSON.parse(localStorage.getItem(NRM_KEY) || "null"); if (c && Date.now() - c.at < 6 * 3600e3) { Object.assign(NORMAL, c, {ok:true}); if (Date.now() - c.at < 3600e3) return; } }
  } catch (e) {}
  try {
    NORMAL.ref ||= await fetch("data/normales-ideam.json").then(r => { if (!r.ok) throw new Error("normales"); return r.json(); });
    const DIA = 864e5, fin = Date.parse(soqlTime(ultimo()).slice(0, 10)), ini = fin - 32 * DIA, iso = t => new Date(t).toISOString().slice(0, 10);
    // three short periods at once: one long query is slow at datos.gov.co
    const tr = [0, 11, 22].map(k => [iso(ini + k * DIA), iso(k === 22 ? fin + DIA : ini + (k + 11) * DIA)]);
    const rows = (await Promise.all(tr.map(([a, b]) => both("rain", {select:"codigoestacion,date_trunc_ymd(fechaobservacion) as d,sum(valorobservado) as s,count(*) as n", group:"codigoestacion,d", limit:"5000"},
      `${DEP} AND fechaobservacion>='${a}T00:00:00' AND fechaobservacion<'${b}T00:00:00'`)))).flat();
    const pos = {}; for (const s of tolSt()) if (isFinite(s.lat) && isFinite(s.lon)) pos[s.id] = {lat:s.lat, lon:s.lon};
    const r = nrmCalcular(rows, pos, NORMAL.ref, iso(fin)); if (!r) throw new Error("sin días completos");
    Object.assign(NORMAL, r, {ok:true, at:Date.now(), err:""});
    try { localStorage.setItem(NRM_KEY, JSON.stringify({at:NORMAL.at, est:NORMAL.est, dias:NORMAL.dias, ref:NORMAL.ref})); } catch (e) {}
  } catch (e) { NORMAL.err = "no se pudo calcular"; console.warn("normal:", e.message); }
}
// River level against the 1991-2020 levels of the same time of year (data/niveles-normales.json, tools/niveles_normales.py). Only the
// few stations whose gauge kept its zero have one: in the others an old average says nothing about today's reading.
const NIV = {est:null};
async function cargarNiveles(){ try { NIV.est ||= (await fetch("data/niveles-normales.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })).est; } catch (e) { console.warn("niveles normales:", e.message); } }
const NIV_NO = {cero:"La referencia de medida de este río cambió con los años (se trasladó la mira o cambió el cauce), por lo que su promedio histórico no permite comparar.",
  vivo:"El archivo histórico del IDEAM no coincide con la lectura en vivo, o no hay una lectura reciente para comprobarlo.", historia:"No hay 15 años de historia entre 1991 y 2020."};
function nivelHtml(s, corto){
  const e = NIV.est?.[String(s.id).replace(/^0+/, "")]; if (!e || s.level == null) return "";
  if (!e.m) return corto ? "" : `<div class="nrmb"><b>Nivel frente a lo normal</b> Sin comparación. ${NIV_NO[e.no]}</div>`;
  const t = s.levelT || s.last; if (!t || Date.now() - t > 864e5) return "";
  const f = soqlTime(t), k = Math.min(364, Math.round((Date.parse(f.slice(0, 10)) - Date.UTC(+f.slice(0, 4), 0, 1)) / 864e5)), [m, lo, hi] = [e.m[k] / 100, e.lo[k] / 100, e.hi[k] / 100];
  const c = s.level < lo ? ["Más bajo de lo usual", "--nr2"] : s.level > hi ? ["Más alto de lo usual", "--nr4"] : ["Dentro de lo usual", "--nr3"], chip = `<span class="nrm" style="--c:var(${c[1]})">${c[0]}</span>`;
  if (corto) return `<div class="nrmb"><b>Río:</b> ${fmt(s.level, 2)} m; lo normal en esta fecha es ${fmt(m, 2)} m<br>${chip}</div>`;
  return `<div class="nrmb"><b>Nivel frente a lo normal</b> ${chip}<div>${fmt(s.level, 2)} m; el promedio en esta fecha es ${fmt(m, 2)} m y lo usual va de ${fmt(lo, 2)} a ${fmt(hi, 2)} m</div>`
    + `<small>IDEAM 1991–2020, ${e.anios} años, los 15 días alrededor de la fecha. No es un umbral de alerta.</small></div>`;
}
const nrmDe = s => NORMAL.ok && !s.davis && !s.vec ? NORMAL.est[s.id] : null;
const lluviaDudosa = s => !!nrmDe(s)?.duda;
const nrmNombre = id => { const s = estaciones().find(x => x.id === id); return s ? stName(s.name) : id.replace(/^0+/, ""); };
const nrmChip = p => { const c = nrmClase(p); return `<span class="nrm" style="--c:var(${c[2]})">${c[1]}</span>`; };
const nrmPeriodo = () => `${nrmDM(NORMAL.dias[0])} al ${nrmDM(NORMAL.dias[1])}`;
// why a gauge is doubtful, in words
function dudaTexto(s){ const d = nrmDe(s)?.duda; return d ? `Marcó ${fmt(d.mm)} mm en ${d.dias} días (${nrmPeriodo()}), mientras las ${d.vec.length} estaciones más cercanas midieron ${fmt(d.med, 0)} mm en esos mismos días (mediana). Puede estar obstruido o dañado: su lluvia no se incluye.` : ""; }
// the block shown in the station popup and in its detail panel
function normalHtml(s, corto){
  if (s.vec || s.davis || !s.has?.rain && !nrmDe(s)) return "";
  if (!NORMAL.ok) return NORMAL.err ? "" : `<div class="nrmb"><b>Frente a lo normal</b> calculando…</div>`;
  const e = nrmDe(s); if (!e) return "";
  if (e.duda && corto) return `<div class="nrmb duda"><b>Pluviómetro con datos dudosos:</b> marcó ${fmt(e.duda.mm)} mm en 30 días y sus vecinas, ${fmt(e.duda.med, 0)} mm. No se incluye.</div>`;
  if (e.duda) return `<div class="nrmb duda"><b>Pluviómetro con datos dudosos</b> ${esc(dudaTexto(s))}</div>`;
  if (corto && e.pct == null) return "";
  if (!e.ref) return `<div class="nrmb"><b>Frente a lo normal</b> El IDEAM no publica un promedio 1991–2020 para esta estación.</div>`;
  if (e.pct == null) return `<div class="nrmb"><b>Frente a lo normal</b> ${e.parcial ? "Sin comparación: el pluviómetro dejó de registrar durante parte de los últimos 30 días." : `Sin comparación: solo ${e.dias} de ${NRM.dias} días tienen datos completos.`}</div>`;
  if (corto) return `<div class="nrmb"><b>30 días:</b> ${fmt(e.mm, 0)} mm de ${fmt(e.nor, 0)} normales <b>(${fmt(e.pct, 0)} %)</b><br>${nrmChip(e.pct)}</div>`;
  const mx = Math.max(e.mm, e.nor) * 1.05, w = v => (100 * v / mx).toFixed(1);
  return `<div class="nrmb"><b>Lluvia frente a lo normal</b> ${nrmChip(e.pct)}`
    + `<div class="nrmbar" role="img" aria-label="${fmt(e.mm, 0)} mm, lo normal es ${fmt(e.nor, 0)} mm"><i style="width:${w(e.mm)}%"></i><u style="left:${w(e.nor)}%"></u></div>`
    + `<div>${fmt(e.mm, 0)} mm en ${e.dias} días; lo normal es ${fmt(e.nor, 0)} mm <b>(${fmt(e.pct, 0)} %)</b></div>`
    + `<small>${nrmPeriodo()} · promedio IDEAM 1991–2020${e.ref.de ? ` de la estación ${esc(e.ref.n)} (${esc(e.ref.de)}), a ${String(e.ref.km).replace(".", ",")} km` : ""}</small></div>`;
}
return {NORMAL, cargarNormal, nrmCalcular, nrmClase, nrmDe, lluviaDudosa, dudaTexto, normalHtml, nivelHtml, cargarNiveles};
}
if (typeof module !== "undefined") module.exports = NormalEstaciones;
