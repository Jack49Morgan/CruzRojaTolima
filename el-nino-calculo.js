/* 🌡️ El Niño por municipio: cálculo (ENino), para el-nino.html y analisis.html.
   Normales 1991-2020, SPI, fases de El Niño y La Niña, efecto promedio de los El Niño pasados y puesto de cada
      municipio. No toca la página, así que también corre en Node para revisarlo: require("./el-nino-calculo.js").
   Reglas: los datos medidos van aparte del «puesto», que es un cálculo propio y se dice; un dato que falta se muestra como «—»;
   el efecto de El Niño se saca solo de los eventos ya terminados, para comparar con ellos el que está en curso. */
"use strict";
const ENino = (() => {
const BASE = [1991, 2020], INI = 1981, BASE_NDVI = [2014, 2025], DIAS_NDVI = 4.5;
const EPOCAS = {todo:null, def:[11, 0, 1], mam:[2, 3, 4], jja:[5, 6, 7], son:[8, 9, 10]};
const num = v => v != null && isFinite(v), prom = a => { const b = a.filter(num); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; };
let L = null, C = null, A = null, n = 0, fase = "", oni = [], EV = [], M = {}, nombres = [], verdes = [];

// --- distribución gamma y normal inversa: las mismas fórmulas del panel Histórico climático (index.html)
function lnGamma(x){ const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const k of c) s += k / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
function gammaP(a, x){
  if (x <= 0) return 0;
  const gl = lnGamma(a);
  if (x < a + 1) { let ap = a, sum = 1 / a, del = sum; for (let i = 0; i < 200; i++) { del *= x / ++ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-10) break; } return sum * Math.exp(-x + a * Math.log(x) - gl); }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 200; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-10) break; }
  return 1 - Math.exp(-x + a * Math.log(x) - gl) * h; }
function normInv(p){
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
        c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const cola = q => (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  if (p < 0.02425) return cola(Math.sqrt(-2 * Math.log(p))); if (p > 1 - 0.02425) return -cola(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5, r = q * q; return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1); }
const anio = i => INI + Math.floor(i / 12), enBase = (i, b = BASE) => anio(i) >= b[0] && anio(i) <= b[1];
function spi(v, k){
  const ac = v.map((_, i) => { if (i < k - 1) return null; let s = 0; for (let j = i - k + 1; j <= i; j++) { if (!num(v[j])) return null; s += v[j]; } return s; }), o = Array(n).fill(null);
  for (let m = 0; m < 12; m++) { const cal = ac.filter((x, i) => i % 12 === m && num(x) && enBase(i)), pos = cal.filter(x => x > 0); if (pos.length < 20) continue;
    const q = 1 - pos.length / cal.length, med = prom(pos), z = Math.log(med) - prom(pos.map(Math.log)), al = (1 + Math.sqrt(1 + 4 * z / 3)) / (4 * z), be = med / al;
    for (let i = m; i < n; i += 12) if (num(ac[i])) o[i] = Math.max(-3.5, Math.min(3.5, normInv(Math.min(Math.max(q + (1 - q) * gammaP(al, ac[i] / be), 1e-6), 1 - 1e-6)))); }
  return o; }
// fases con la regla de NOAA (ONI ≥ 0,5 o ≤ −0,5 al menos 5 trimestres móviles seguidos); una racha que sigue al final cuenta desde que empezó
function fases(o){ const f = Array(n).fill("."), ult = o.reduce((a, x, i) => num(x) ? i : a, -1);
  for (const [s, c] of [[1, "N"], [-1, "L"]]) for (let i = 0; i <= ult;) { let j = i; while (j <= ult && num(o[j]) && s * o[j] >= .5) j++; if (j - i >= 5 || (j > i && j - 1 === ult)) f.fill(c, i, j); i = Math.max(j, i + 1); }
  for (let k = ult + 1; k < n; k++) f[k] = f[ult] ?? "."; return f.join(""); }
const normal = (v, b) => Array.from({length:12}, (_, m) => prom(v.filter((x, i) => i % 12 === m && enBase(i, b))));
// quita la tendencia de los años (calentamiento de fondo): recta de mínimos cuadrados sobre los meses hasta el último evento terminado
function sinTendencia(v, hasta){ let k = 0, sx = 0, sy = 0, xx = 0, xy = 0; v.forEach((y, x) => { if (num(y) && x <= hasta) { k++; sx += x; sy += y; xx += x * x; xy += x * y; } });
  const b = (k * xy - sx * sy) / (k * xx - sx * sx), a = (sy - b * sx) / k; return v.map((y, x) => num(y) ? y - a - b * x : null); }

// fldas: data/el-nino/fldas.json (suelo y temperatura media, desde fldas.inicio); clima: data/el-nino/clima.json (temperatura máxima y NDVI);
// tc (opcional): data/el-nino/terraclimate.json (déficit hídrico desde 1950; aquí se usa desde INI)
function preparar(lluvia, clima, agro, geo, fldas, tc){
  const antes = Array((+fldas.inicio.slice(0, 4) - INI) * 12).fill(null); L = lluvia; A = agro; C = {mun:Object.fromEntries(Object.entries(clima.mun).map(([q, c]) => [q, {tx:c.tx, ndvi:c.ndvi, dias:c.dias, def:tc?.mun[q]?.def.slice((INI - +tc.inicio.slice(0, 4)) * 12), ...Object.fromEntries(["t", "hs"].map(k => [k, [...antes, ...fldas.mun[q][k]]]))}]))}; nombres = geo.features.map(f => f.properties.n);
  n = Math.max(L.mun.Tolima.length, C.mun.Tolima.t.length); const lleno = v => Array.from({length:n}, (_, i) => num(v?.[i]) ? v[i] : null);
  oni = lleno(L.oni); fase = fases(oni); EV = []; M = {};
  for (let i = 0; i < n;) { let j = i; while (j < n && fase[j] === fase[i]) j++; if (fase[i] === "N") EV.push({i, j:j - 1, max:Math.max(...oni.slice(i, j).filter(num)), abierto:j === n}); i = j; }
  for (const q of ["Tolima", ...nombres]) {
    const c = C.mun[q], v = lleno(L.mun[q]), o = {n:q, v, clim:normal(v), spi:{}, x:{}, med:{lluvia:v}};
    for (const k of [1, 3, 6, 12]) o.spi[k] = spi(v, k);
    o.x.lluvia = v.map((x, i) => num(x) ? 100 * (x / o.clim[i % 12] - 1) : null);
    // temperatura en °C y déficit en mm de diferencia; suelo y NDVI en % de lo normal
    for (const [k, rel, b] of [["t", 0, BASE], ["tx", 0, BASE], ["hs", 1, BASE], ["def", 0, BASE], ["ndvi", 1, BASE_NDVI]]) { const y = lleno(c[k]), z = normal(y, b); o.med[k] = y; o["clim_" + k] = z; o.x[k] = y.map((w, i) => num(w) && num(z[i % 12]) ? rel ? 100 * (w / z[i % 12] - 1) : w - z[i % 12] : null); }
    const fin = finPasados(); o.sin = {t:sinTendencia(o.x.t, fin), tx:sinTendencia(o.x.tx, fin), hs:sinTendencia(o.x.hs, fin), def:sinTendencia(o.x.def, fin), ndvi:sinTendencia(o.x.ndvi, fin)};
    M[q] = o; }
  // NDVI: solo donde el satélite ve el suelo bastantes días al mes; en la montaña las nubes dañan el dato. El del Tolima es el de esa zona
  const dias = q => prom((C.mun[q].dias || []).filter(num)) || 0; verdes = nombres.filter(q => dias(q) >= DIAS_NDVI);
  const media = f => Array.from({length:n}, (_, i) => { let a = 0, b = 0; for (const q of verdes) { const v = f(M[q])[i]; if (num(v)) { const w = area(M[q].geo); a += v * w; b += w; } } return b ? a / b : null; });
  geo.features.forEach(f => { M[f.properties.n].geo = f.geometry; }); for (const q of nombres) if (!verdes.includes(q)) { const v = Array(n).fill(null); M[q].x.ndvi = v; M[q].sin.ndvi = v; M[q].med.ndvi = v; }
  M.Tolima.x.ndvi = media(m => m.x.ndvi); M.Tolima.med.ndvi = media(m => m.med.ndvi); M.Tolima.sin.ndvi = media(m => m.sin.ndvi);
  geo.features.forEach((f, i) => { const m = M[f.properties.n], a = A.agro[i]; m.km2 = area(f.geometry); m.agro = a; m.ha = a.eva.reduce((s, c) => s + c[2], 0); m.res = a.bov ? a.bov[0] + a.bov[1] : null; m.f = f; });
  for (const q of nombres) { M[q].efe = {}; for (const e in EPOCAS) M[q].efe[e] = efecto(M[q], e); } M.Tolima.efe = {}; for (const e in EPOCAS) M.Tolima.efe[e] = efecto(M.Tolima, e);
  return api; }
const finPasados = () => (EV.filter(e => !e.abierto).at(-1) || {j:n - 1}).j;
const meses = (e, f = () => true) => { const s = EPOCAS[e], r = []; for (const q of EV) if (!q.abierto) for (let i = q.i; i <= q.j; i++) if ((!s || s.includes(i % 12)) && f(i)) r.push(i); return r; };
function area(g){ let s = 0; const R = 6371.0088, r = Math.PI / 180; for (const p of g.type === "Polygon" ? [g.coordinates] : g.coordinates) p.forEach((a, h) => { let k = 0; for (let i = 0; i < a.length; i++) { const [x0, y0] = a[i], [x1, y1] = a[(i + 1) % a.length]; k += (x1 - x0) * r * (2 + Math.sin(y0 * r) + Math.sin(y1 * r)); } s += (h ? -1 : 1) * Math.abs(k * R * R / 2); }); return s; }
// porcentaje de la lluvia normal que faltó o sobró en esos meses, sumados
function deficit(m, I){ let a = 0, b = 0; for (const i of I) if (num(m.v[i])) { a += m.v[i]; b += m.clim[i % 12]; } return b ? 100 * (a / b - 1) : null; }
function efecto(m, e){ const I = meses(e), fin = finPasados(), dentro = new Set(meses("todo")), s = EPOCAS[e], fuera = []; for (let i = 0; i <= fin; i++) if (!dentro.has(i) && (!s || s.includes(i % 12))) fuera.push(i);
  const sec = J => { const z = J.map(i => m.spi[3][i]).filter(num); return z.length ? 100 * z.filter(x => x <= -1).length / z.length : null; };
  return {lluvia:deficit(m, I), spi:prom(I.map(i => m.spi[3][i])), seco:sec(I), secoNo:sec(fuera), t:prom(I.map(i => m.sin.t[i])), tx:prom(I.map(i => m.sin.tx[i])), hs:prom(I.map(i => m.sin.hs[i])), def:prom(I.map(i => m.sin.def[i])), ndvi:prom(I.map(i => m.sin.ndvi[i])), meses:I.length}; }
function evento(m, e){ const I = []; for (let i = e.i; i <= e.j; i++) I.push(i); const p = v => prom(I.map(i => v[i])), z = I.map(i => m.spi[3][i]).filter(num);
  return {lluvia:deficit(m, I), spi:z.length ? Math.min(...z) : null, t:p(m.x.t), hs:p(m.x.hs), ndvi:p(m.x.ndvi)}; }

// --- puesto: cada dato se cambia por su posición entre los 47 municipios (0 = el menos expuesto, 100 = el más) y se promedia
const CRIT = {
  seca:{n:"Grado de sequía con El Niño", d:"menos lluvia, menos humedad en el suelo y temperaturas máximas más altas en los eventos anteriores de El Niño", f:[m => -m.efe.todo.lluvia, m => -m.efe.todo.hs, m => m.efe.todo.tx]},
  verano:{n:"Severidad de su temporada seca normal", d:"lluvia normal de junio a agosto: donde llueve menos hay menos reserva de agua", f:[m => -(m.clim[5] + m.clim[6] + m.clim[7])]},
  agro:{n:"Cuánto depende del campo", d:"hectáreas sembradas y cabezas de ganado por cada km² del municipio", f:[m => m.ha / m.km2, m => (m.res || 0) / m.km2]}};
function posicion(f){ const v = nombres.map(q => f(M[q])); return v.map(x => 100 * (v.filter(y => y < x).length + (v.filter(y => y === x).length - 1) / 2) / (v.length - 1)); }
function puestos(activos){ const P = {}; for (const k in CRIT) { const Z = CRIT[k].f.map(posicion); P[k] = nombres.map((_, i) => prom(Z.map(z => z[i]))); }
  const lista = ks => nombres.map((q, i) => ({n:q, p:prom(ks.map(k => P[k][i])), k:Object.fromEntries(Object.keys(CRIT).map(k => [k, P[k][i]]))})).sort((a, b) => b.p - a.p || a.n.localeCompare(b.n, "es")).map((r, i) => ({...r, i:i + 1}));
  const R = lista(activos), todos = Object.keys(CRIT);
  // firme: sigue entre los 15 primeros aunque se quite cualquiera de los criterios
  const S = todos.map(k => new Set(lista(todos.filter(x => x !== k)).slice(0, 15).map(r => r.n))); for (const r of R) r.firme = S.every(s => s.has(r.n)); return R; }
const api = {preparar, puestos, evento, meses, deficit, CRIT, EPOCAS, INI, BASE, BASE_NDVI, anio, num, prom,
  get n(){ return n; }, get oni(){ return oni; }, get fase(){ return fase; }, get EV(){ return EV; }, get M(){ return M; }, get nombres(){ return nombres; }, get verdes(){ return verdes; }, get L(){ return L; }, get C(){ return C; }, get A(){ return A; }};
return api;
})();
if (typeof module !== "undefined") module.exports = ENino;
