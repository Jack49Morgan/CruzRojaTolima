// 🎨 Visualización de datos: lectura de data/visualizacion/ (la arma tools/visualizacion_datos.py) y las cuentas.
// Los días se numeran desde el 1 de enero de 1970 (UTC, sin horas). Un día sin dato es NaN y nunca se rellena.
const VD = (() => {
  const B = "data/visualizacion/", DIA = 864e5, NADA = -32768;
  const dia = (a, m, d) => Date.UTC(a, m - 1, d) / DIA, deISO = s => Date.parse(s + "T00:00:00Z") / DIA;
  const partes = n => { const f = new Date(n * DIA); return {a:f.getUTCFullYear(), m:f.getUTCMonth() + 1, d:f.getUTCDate()}; };
  const iso = n => new Date(n * DIA).toISOString().slice(0, 10);
  const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"], MES3 = MES.map(m => m.slice(0, 3));
  const largo = n => { const p = partes(n); return `${p.d} de ${MES[p.m - 1]} de ${p.a}`; };
  const corto = n => iso(n).split("-").reverse().join("/");
  const diasMes = (a, m) => dia(m === 12 ? a + 1 : a, m === 12 ? 1 : m + 1, 1) - dia(a, m, 1);
  // puesto del día en un año de 366 días: el 1 de marzo es siempre el mismo
  const ACUM = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], md = n => { const p = partes(n); return ACUM[p.m - 1] + p.d - 1; };
  const num = (v, d = 0) => (Object.is(+v.toFixed(d), -0) ? 0 : v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
  const VARS = {
    lluvia:{n:"Lluvia", u:"mm", suma:true, d:0, mas:"más lluvioso", menos:"más seco", capa:0},
    media:{n:"Temperatura media", u:"°C", d:1, mas:"más cálido", menos:"más frío", capa:0},
    max:{n:"Temperatura máxima", u:"°C", d:1, mas:"más caluroso", menos:"con la máxima más baja", capa:1},
    min:{n:"Temperatura mínima", u:"°C", d:1, mas:"con la mínima más alta", menos:"con la mínima más fría", capa:2},
    humedad:{n:"Humedad mínima", u:"%", d:0, mas:"más húmedo", menos:"más seco"},     // solo en los pronósticos de los Mapas del clima
    // TerraClimate: un total por mes, solo de zonas y solo en los estilos que comparan años (deficit:true en visualizacion-dibujos.js)
    deficit:{n:"Déficit hídrico", u:"mm", suma:true, d:0, mas:"con más déficit hídrico", menos:"con menos déficit hídrico"}};
  const con = (v, k, signo) => `${signo && v > 0 ? "+" : ""}${num(v, k === "lluvia" && Math.abs(v) < 10 ? 1 : VARS[k].d)} ${VARS[k].u}`;

  let I = null; const cache = new Map();
  const una = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch(e => { cache.delete(k); throw e; })); return cache.get(k); };
  const json = u => una(u, async () => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
  const abre = p => una(p, async () => {
    const r = await fetch(`${B}${p}.bin.gz?v=${encodeURIComponent(I.actualizado)}`); if (!r.ok) throw new Error(`No se pudo leer ${p} (${r.status})`);
    return new Int16Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); });
  const indice = async () => I ||= await una("indice", async () => { const r = await fetch(B + "indice.json", {cache:"no-cache"}); if (!r.ok) throw new Error("No se pudo leer el índice de los datos"); return r.json(); });
  const reales = (q, i, n, e = 10) => { const s = new Float32Array(n); for (let k = 0; k < n; k++) { const v = q[i + k]; s[k] = v === NADA ? NaN : v / e; } return s; };

  // ---------- una serie de días: {ini, v} ----------
  // un lugar es una zona calculada (el Tolima o un municipio) o un sitio medido (estación del IDEAM «e…» o el aeropuerto Perales)
  const medido = c => c === "perales" || /^e\d/.test(c), est = c => I.estaciones?.find(e => e.c === c);
  const zonas = () => I.lugares.map(([n, c]) => ({c, n}));
  const sitios = () => [...(I.estaciones || []).map(e => ({...e, mun:e.municipio.replace(/ \(.*/, "")})), {c:"perales", n:"Aeropuerto Perales", mun:"Ibagué", alt:949, inicio:I.perales.inicio, n_dias:I.perales.n, t:I.perales.t, r:I.perales.r}].sort((a, b) => a.mun.localeCompare(b.mun, "es") || a.n.localeCompare(b.n, "es"));
  const lugares = () => [...zonas(), ...sitios()];
  const nombre = c => c === "perales" ? "aeropuerto Perales" : est(c)?.n || I.lugares.find(l => l[1] === c)?.[0] || c;
  const en = c => c === "tolima" ? "el Tolima" : c === "perales" ? "el aeropuerto Perales" : est(c) ? `la estación ${est(c).n} (${est(c).municipio.replace(/ \(.*/, "")})` : nombre(c);
  // la zona calculada donde queda un sitio medido
  const zonaDe = c => c === "perales" ? "ibague" : est(c) ? I.lugares.find(l => l[0] === est(c).municipio)?.[1] || "tolima" : c;
  // el total del mes se reparte por igual entre sus días para usar las mismas cuentas; solo se muestran años completos
  const deficit = c => una(`s/${c}/deficit`, async () => { const q = await json("data/el-nino/terraclimate.json"), m = q.mun[nombre(c)].def, a0 = +q.inicio.slice(0, 4), v = []; m.forEach((x, i) => { const n = diasMes(a0 + Math.floor(i / 12), i % 12 + 1); for (let d = 0; d < n; d++) v.push(x === null ? NaN : x / n); }); const ini = dia(a0, 1, 1); return {ini, fin:ini + v.length - 1, v:new Float32Array(v), hay:v.filter(x => !isNaN(x)).length, c, k:"deficit"}; });
  async function serie(c, k){
    await indice(); if (k === "deficit") return deficit(zonaDe(c)); const e = c === "perales" ? I.perales : est(c), ini = deISO(e ? e.inicio : I.inicio), n = c === "perales" ? e.n : e ? e.n_dias : I.n;
    return una(`s/${c}/${k}`, async () => { const q = await abre(c === "perales" ? "perales" : e ? "estacion/" + c.slice(1) : "lugar/" + c); let v = reales(q, ["lluvia", "media", "max", "min"].indexOf(k) * n, n), z = n; while (z && isNaN(v[z - 1])) z--; let a = 0; while (a < z && isNaN(v[a])) a++;
      v = v.slice(a, z); let hay = 0; for (const x of v) if (!isNaN(x)) hay++; if (!hay) { const x = new Error(`${en(c)[0].toUpperCase() + en(c).slice(1)} no mide ${k === "lluvia" ? "lluvia" : "temperatura"}.`); x.suave = true; throw x; } return {ini:ini + a, fin:ini + z - 1, v, hay, c, k}; }); }
  const val = (S, n) => n < S.ini || n > S.fin ? NaN : S.v[n - S.ini];
  // suma (lluvia) o promedio (temperatura) de un período; NaN si faltan más días de los que se aceptan (3 % en lluvia, 15 % en temperatura)
  function junta(S, a, b){ let s = 0, n = 0; for (let i = a; i <= b; i++) { const x = val(S, i); if (!isNaN(x)) { s += x; n++; } }
    const T = b - a + 1, suma = VARS[S.k].suma; return n < T * (suma ? .97 : .85) ? NaN : suma ? s : s / n; }
  // contra qué años se compara: 1991-2020 si el sitio tiene por lo menos 15 años de esos; si no, contra todos los suyos, y la lámina lo dice
  function base(S){ return S.base ||= (() => { const n = {}; for (let i = 0; i < S.v.length; i++) if (!isNaN(S.v[i])) { const a = partes(S.ini + i).a; n[a] = (n[a] || 0) + 1; } const A = Object.keys(n).map(Number).filter(a => n[a] >= 200);
    if (A.filter(a => a >= 1991 && a <= 2020).length >= 15) return {a:1991, b:2020, t:"1991-2020", nor:"Lo normal (1991-2020)", esta:a => a >= 1991 && a <= 2020}; const a = partes(S.ini).a, b = partes(S.fin).a; return {a, b, t:`${a}-${b}`, nor:`Su promedio (${a}-${b})`, propia:true, esta:() => true}; })(); }
  // de cada día del año, con los 15 días antes y después (1991-2020): promedio y percentiles 10 y 90
  function normal(S, anios = [base(S).a, base(S).b]){
    return S["n" + anios] ||= (() => { const G = Array.from({length:366}, () => []); for (let i = 0; i < S.v.length; i++) { const n = S.ini + i, a = partes(n).a; if (a >= anios[0] && a <= anios[1] && !isNaN(S.v[i])) G[md(n)].push(S.v[i]); }
      const m = new Float32Array(366), p10 = new Float32Array(366), p90 = new Float32Array(366);
      for (let q = 0; q < 366; q++) { const t = []; for (let w = -15; w <= 15; w++) t.push(...G[(q + w + 366) % 366]); t.sort((x, y) => x - y); m[q] = t.length ? t.reduce((x, y) => x + y, 0) / t.length : NaN; p10[q] = t[Math.floor(t.length * .1)] ?? NaN; p90[q] = t[Math.floor(t.length * .9)] ?? NaN; }
      return {m, p10, p90}; })(); }
  // el mismo período (mes-día a mes-día) de cada año con datos
  function porAnio(S, a, b){ const p = partes(a), q = partes(b), cruza = q.a - p.a, o = [];
    for (let y = partes(S.ini).a; y <= partes(S.fin).a; y++) { const dd = (Y, m, d) => dia(Y, m, Math.min(d, diasMes(Y, m))); if (p.m === 2 && p.d === 29 && a === b && diasMes(y, 2) < 29) continue; const x = dd(y, p.m, p.d), z = dd(y + cruza, q.m, q.d === diasMes(q.a, q.m) ? 31 : q.d); if (z > S.fin) continue; const v = junta(S, x, z); if (!isNaN(v)) o.push({a:y, v}); } return o; }

  // ---------- cuadrículas ----------
  const reja = k => k === "lluvia" ? I.lluvia : I.temp;
  async function malla(k, a, b, dif){
    await indice(); const G = reja(k), N = G.nx * G.ny, s = new Float64Array(N), c = new Uint16Array(N), suma = VARS[k].suma, pa = partes(a).a, pb = partes(b).a; let dias = 0;
    for (let y = pa; y <= pb; y++) { const q = await abre(`${k === "lluvia" ? "lluvia" : "temp"}/${y}`), D = q.length / N / (k === "lluvia" ? 1 : 3), y0 = dia(y, 1, 1), z = VARS[k].capa * D * N;
      for (let n = Math.max(a, y0); n <= Math.min(b, y0 + D - 1); n++) { let hay = false; const o = z + (n - y0) * N; for (let i = 0; i < N; i++) { const v = q[o + i]; if (v !== NADA) { s[i] += v / 10; c[i]++; hay = true; } } if (hay) dias++; } }
    const v = new Float32Array(N), T = b - a + 1, nor = new Float32Array(N), Q = await abre("normal"), z = k === "lluvia" ? 0 : 366 * (I.lluvia.nx * I.lluvia.ny + VARS[k].capa * N);
    for (let i = 0; i < N; i++) { v[i] = c[i] ? suma ? s[i] : s[i] / c[i] : NaN; let t = 0; for (let n = a; n <= b; n++) t += Q[z + md(n) * N + i]; nor[i] = suma ? t / 100 : t / 100 / T; }
    return {...G, k, v:dif ? v.map((x, i) => suma ? (x / nor[i] - 1) * 100 : x - nor[i]) : v, val:v, nor, falta:T - dias}; }
  // capas de los «Mapas del clima» (tools/mapa_clima.py): cada seis horas quedan en la rama datos-mapa; la copia del sitio es el respaldo
  const RAMA = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/datos-mapa/";
  async function capas(nombre){ const lee = async (u, v) => { const r = await fetch(`${u}${nombre}.json${v}`, {cache:"no-cache", signal:AbortSignal.timeout(12e3)}); if (!r.ok) throw new Error(`${nombre}: ${r.status}`); const J = await r.json(), f = await fetch(`${u}${nombre}.bin.gz${v}`, {signal:AbortSignal.timeout(90e3)}); if (!f.ok) throw new Error(`${nombre}: ${f.status}`);
      const q = new Int16Array(await new Response(f.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()), ult = Object.values(J.capas).at(-1); if (q.length !== ult.o + ult.d.reduce((a, b) => a * b, 1) + 1 || q.at(-1) !== J.sello) throw new Error(`${nombre}: incompleto`); return {J, q}; };
    const v = "?t=" + Math.floor(Date.now() / 6e5); return lee(RAMA, v).catch(() => lee(B, v)); }
  // un plano de una capa; ij = posición en las dimensiones que van antes de filas y columnas
  const plano = ({J, q}, c, ...ij) => { const C = J.capas[c], d = C.d, N = d.at(-1) * d.at(-2); let k = 0; ij.forEach((i, n) => k = k * d[n] + i); return reales(q, C.o + k * N, N, C.e); };
  const pronostico = () => una("pronostico", async () => { const D = await capas("mapa"), J = D.J; return {...J, D, ini:deISO(J.inicio), hoy:deISO(J.hoy), fin:deISO(J.inicio) + J.n - 1}; });
  // los meses completos desde 1981, por celda
  const mensual = () => una("mensual", async () => { await indice(); const D = await capas("mensual"); return {n:{temp:D.J.capas.temp.d[1], lluvia:D.J.capas.lluvia.d[0]}, mes:(k, i) => k === "lluvia" ? plano(D, "lluvia", i) : plano(D, "temp", VARS[k].capa, i)}; });
  // promedio de cada lugar sobre una cuadrícula cualquiera que contenga a la de los pesos
  function porLugar(k, G, v){ const t = reja(k), dx = Math.round((t.lon0 - G.lon0) / G.paso), dy = Math.round((t.lat0 - G.lat0) / G.paso); return I.lugares.map(([n, c], i) => { let s = 0, w = 0; for (const [q, p] of t.pesos[i]) { const x = v[(Math.floor(q / t.nx) + dy) * G.nx + q % t.nx + dx]; if (!isNaN(x)) { s += x * p; w += p; } } return {n, c, v:w ? s / w : NaN}; }); }
  // promedio de cada municipio, con el peso de cada celda
  const deMun = (M, arr) => I.lugares.map(([n, c], i) => { let s = 0, w = 0; for (const [q, p] of reja(M.k).pesos[i]) if (!isNaN(arr[q])) { s += arr[q] * p; w += p; } return {n, c, v:w ? s / w : NaN}; });
  // valor suave entre los centros de las celdas (Catmull-Rom sin pasarse de las cuatro celdas vecinas)
  function suave(M, arr = M.v){ const {nx, ny, lon0, lat0, paso} = M, at = (i, j) => arr[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))];
    const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    return (lon, lat) => { const x = (lon - lon0) / paso, y = (lat - lat0) / paso, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j; const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      const r = q => { const p = at(i, j + q); return cr(at(i - 1, j + q), p, at(i + 1, j + q), at(i + 2, j + q), fx); }, v = cr(r(-1), r(0), r(1), r(2), fy);
      if (isNaN(v)) { let s = 0, w = 0; for (const [e, p] of [[a, (1 - fx) * (1 - fy)], [b, fx * (1 - fy)], [c, (1 - fx) * fy], [d, fx * fy]]) if (!isNaN(e)) { s += e * p; w += p; } return w ? s / w : NaN; }
      return Math.max(Math.min(a, b, c, d), Math.min(Math.max(a, b, c, d), v)); }; }

  // ---------- estaciones del IDEAM, un día completo cada 10 minutos ----------
  const EST0 = dia(2026, 11, 1);     // antes, la hora de varias estaciones venía corrida 5 horas en datos.gov.co
  const titulo = s => s.toLowerCase().replace(/(^|[\s(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|El|Los|Y)\b/g, (x, _, i) => i ? x.toLowerCase() : x);
  const estaciones = n => una(`e/${n}`, async () => {
    const hoy = Math.floor((Date.now() - 5 * 36e5) / DIA), f = iso(n), base = `departamento in('Tolima','TOLIMA') AND fechaobservacion >= '${f}T00:00:00' AND fechaobservacion <= '${f}T23:59:59'`;
    const pide = async (ds, w) => { const r = await fetch(`https://www.datos.gov.co/resource/${ds}.json?` + new URLSearchParams({$select:"codigoestacion,nombreestacion,municipio,fechaobservacion,valorobservado", $where:w, $order:"fechaobservacion", $limit:"50000"}), {signal:AbortSignal.timeout(60e3)}); if (!r.ok) throw new Error("datos.gov.co no respondió (" + r.status + ")"); return r.json(); };
    let q = await pide("s54a-sgyg", base); if (!q.length && n >= hoy - 1) q = await pide("57sv-p2fu", base + " AND codigosensor='0240'");
    const E = {}; for (const r of q) { const v = +r.valorobservado, h = r.fechaobservacion; if (!(v >= 0)) continue; const e = E[r.codigoestacion] ||= {n:titulo(r.nombreestacion.replace(/\s*-?\s*AUT\b.*|\s*\[.*/i, "").trim()), mun:titulo(r.municipio || ""), t:new Map()}; e.t.set(+h.slice(11, 13) * 60 + +h.slice(14, 16), v); }
    return Object.values(E).map(e => { let s = 0; const p = [...e.t].sort((a, b) => a[0] - b[0]).map(([t, v]) => [t, s += v]); return {n:e.n, mun:e.mun, p, s, lect:p.length, ult:p.at(-1)[0]}; }).sort((a, b) => b.s - a.s); });

  const geo = async () => { const d = await json("data/municipios-tolima.json"); return {puntos:d.puntos, features:d.geo.features}; }, eventos = () => json("data/historico-eventos.json"), oni = () => json("data/historico-lluvia.json");
  return {dia, deISO, iso, partes, largo, corto, diasMes, md, num, con, MES, MES3, VARS, EST0, indice, lugares, zonas, sitios, medido, est, zonaDe, base, nombre, en, serie, val, junta, normal, porAnio, reja, malla, pronostico, mensual, plano, porLugar, deMun, suave, estaciones, geo, eventos, oni, get I(){ return I; }};
})();
