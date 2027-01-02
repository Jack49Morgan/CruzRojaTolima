/* 💧 Evaluación Regional del Agua (ERA) de Cortolima, fases I y II: lectura, escalas y textos para el-nino.html y analisis.html.
   Datos: data/era-cortolima.json (tools/era_cortolima.py). Las categorías son las que publica Cortolima; aquí solo se suma el área. */
"use strict";
const EraAgua = (() => {
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const R5 = ["#f6e6d3", "#e8bd8c", "#cb8545", "#994e1a", "#5e2a0a"], AZ = ["#8c4a16", "#d9a566", "#cfe3f2", "#7fb2dc", "#2f6fb0"];
// v(u, s) da la posición en la escala (s = 0 año medio, 1 año seco); rh se parte en clases por litros por segundo de cada km²
const RH = [5, 15, 25, 40], cl = v => v == null ? null : RH.filter(c => v >= c).length;
const VAR = {
  ivh:{b:"Riesgo de desabastecimiento", t:"Riesgo de desabastecimiento de agua (IVH)", col:R5, v:(u, s) => u.ivh[s], anio:true},
  iua:{b:"Uso del agua", t:"Presión por el uso del agua (IUA)", col:["#faf1e6", ...R5.slice(1), "#2e1204"], v:(u, s) => u.iua[s], anio:true},
  irh:{b:"Regulación", t:"Capacidad de guardar y regular el agua (IRH)", col:AZ, v:u => u.irh, anio:false},
  rh:{b:"Agua que produce", t:"Agua que produce la cuenca (rendimiento)", col:AZ, v:(u, s) => cl(u.rh[s]), anio:true}};
const RH_T = ["menos de 5 L/s por km²", "5 a 15", "15 a 25", "25 a 40", "más de 40"];
let D = null, p = null;
const load = () => p ||= fetch("data/era-cortolima.json", {cache:"no-cache"}).then(r => { if (!r.ok) throw new Error("era " + r.status); return r.json(); }).then(d => { D = d; d.u.forEach((u, i) => { u.i = i; const b = u.b = [180, 90, -180, -90]; for (const q of u.g) for (const [x, y] of q[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } }); return d; }).catch(e => { p = null; throw e; });
const niveles = k => k === "rh" ? RH_T : D.niveles[k];
const nivel = (k, u, s) => { const v = VAR[k].v(u, s); return v == null ? "sin dato" : k === "rh" ? `${nf(u.rh[s], 1)} L/s por km²` : D.niveles[k][v]; };
const color = (k, u, s) => { const v = VAR[k].v(u, s); return v == null ? "#ffffff" : VAR[k].col[v]; };
const dentro = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const en = (lat, lon) => D.u.find(u => lon >= u.b[0] && lon <= u.b[2] && lat >= u.b[1] && lat <= u.b[3] && u.g.some(q => dentro(q[0], lon, lat) && !q.slice(1).some(h => dentro(h, lon, lat)))) || null;
const cuenca = u => `Cuenca ${D.cuencas[u.c] || u.c}, fase ${u.f === 1 ? "I" : "II"}`;
// a qué se va el agua: los usos más grandes de la unidad
function demanda(u){ if (!u.dh) return null; const t = u.dh.reduce((a, b) => a + b, 0), m = u.dh.map((v, i) => [D.demanda[i], v]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); return {t, m}; }
const txDemanda = u => { const d = demanda(u); return !d ? "sin dato" : !d.t ? "ninguna registrada" : `${nf(d.t, d.t < 10 ? 1 : 0)} L/s; la mayor, ${d.m[0][0].toLowerCase()} (${nf(100 * d.m[0][1] / d.t)} %)`; };
const filas = u => [["Riesgo de desabastecimiento, año medio", nivel("ivh", u, 0)], ["Riesgo de desabastecimiento, año seco", nivel("ivh", u, 1)], ["Uso del agua, año medio", nivel("iua", u, 0)], ["Uso del agua, año seco", nivel("iua", u, 1)],
  ["Regulación", nivel("irh", u)], ["Agua que produce, año medio", nivel("rh", u, 0)], ["Agua que produce, año seco", nivel("rh", u, 1)], ["Demanda", txDemanda(u)]];
// municipio: % de su área evaluada, y qué parte de la evaluada está en riesgo alto o muy alto (IVH) y con uso alto, muy alto o crítico (IUA)
function resumen(lista){ const ev = lista.reduce((a, x) => a + x[1], 0), f = (k, m, s) => ev ? 100 * lista.filter(([i]) => VAR[k].v(D.u[i], s) >= m).reduce((a, x) => a + x[1], 0) / ev : null; return {ev, ivh:[f("ivh", 3, 0), f("ivh", 3, 1)], iua:[f("iua", 3, 0), f("iua", 3, 1)]}; }
const municipio = q => { const l = D.mun[q] || [], r = resumen(l); return {...r, ev:Math.min(100, r.ev / 10), l:l.map(([i, m]) => ({u:D.u[i], p:m / 10}))}; };
const geojson = () => ({type:"FeatureCollection", features:D.u.map(u => ({type:"Feature", id:u.i, properties:{i:u.i}, geometry:{type:"MultiPolygon", coordinates:u.g}}))});
const QUE = {ivh:"qué tan frágil es la cuenca para sostener el agua que usa la población, sobre todo en sequías largas o con El Niño. Sale de cruzar el uso y la regulación", iua:"qué parte del agua disponible se usa. Más de 20 % es alto, más de 50 % muy alto y más de 100 % crítico: se pide más agua de la que hay", irh:"cuánto guarda la cuenca de las lluvias para soltarlo en verano", rh:"litros por segundo que da cada km² de la cuenca"};
return {load, VAR, QUE, nivel, niveles, color, en, cuenca, demanda, txDemanda, filas, resumen, municipio, geojson, nf, esc, get D(){ return D; }};
})();
