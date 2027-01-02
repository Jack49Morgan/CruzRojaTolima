/* 🔥 Simulación de incendios forestales (simulacion-incendio.html?ev=natagaima-2024 | tolima-2026).
   MapLibre (vendor) + relief at true height (1×) + Esri imagery; simulacion-mapa.js loads them whole, cuts the block and makes the link to share.
   By default only the block of the event is shown and asked for (2026: Tolima); «Quitar alrededores» switches it.
   One custom WebGL layer (capaDatos) draws on the relief, in this order: the burned ground coloured by the hours since the fire
   arrived (llegada.webp = minute of arrival of each 20 m pixel, all fires in one atlas, on their own mesh from relieve.webp), the
   GOES pixels, the VIIRS detections and the wind: streaks that move in the WindNinja field (viento-<malla>-<día>.webp, u and v at
   10 m, hour by hour), faster where the model gives more wind. There is no smoke, spark or flicker: everything drawn is data.
   What is measured and what is estimated: header of tools/simulacion_incendio.py and the text "Cómo se hizo".
   The images on the ground are not darkened at night: only the sky follows the hour. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k;
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"], DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MOVIL = () => innerWidth <= 820, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;

// ---------- the two events: views, places, texts (every fact with its source) ----------
const SISMO = {t:"2026-08-10T07:34", mag:7.4, lat:4.8601, lon:-76.2558, url:"https://earthquake.usgs.gov/earthquakes/eventpage/us6000tjl2",
  sgc:"https://www2.sgc.gov.co/Noticias/Paginas/SGC-actualiza-la-informacion-sobre-el-sismo-ocurrido-en-San-Jose-del-Palmar-Choco.aspx"};   // magnitude, time, depth: SGC; epicentre point and intensity in San Luis: USGS
const EVS = {
  "natagaima-2024":{
    celda:"Natagaima", titulo:"Incendios de Natagaima, septiembre de 2024", vel:120,
    intro:`<p>Dos incendios forestales en el mismo mes: el del <b>oriente del río Magdalena</b>, el más grande, y el del <b>cerro Pacandé</b>, que empezó ocho días después. La repetición va del 10 al 22 de septiembre de 2024.</p>`,
    fuegos:{oriente:{n:"Oriente del río Magdalena", s:"Bateas, Colopo, Pocharco, Tamirco, Yaví, Los Planes, Tinajas y La Unión", c:[-74.988, 3.578], z:11.75, b:28, et:[-74.915, 3.60]},
      pacande:{n:"Cerro Pacandé", s:"La Molana y Velú", c:[-75.148, 3.526], z:12.75, b:-32, et:[-75.158, 3.536]}},
    todo:{c:[-75.045, 3.572], z:10.6, b:-22, p:56}, zona:[-75.21, 3.455, -74.885, 3.715],
    lugares:[["Natagaima", 3.62417, -75.09306, "g"], ["Río Magdalena", 3.588, -75.072, "r"], ["Velú", 3.53057, -75.10451], ["La Molana", 3.5035, -75.15266], ["Bateas", 3.57035, -75.01837], ["Colopo", 3.55036, -74.9978],
      ["Tamirco", 3.61022, -75.04011], ["Pocharco", 3.60314, -74.99499], ["Yaví", 3.65074, -74.98586], ["Tinajas", 3.54855, -75.04782]],
    bit:[
      ["2024-09-14", "La prensa informa que el fuego lleva cerca de seis días en la margen derecha del Magdalena, con más de 1.000 ha. En la vereda Colopo, 20 personas quedaron atrapadas y fueron rescatadas.", "Radio Nacional de Colombia", "https://radionacional.co/noticias-colombia/incendio-forestal-hoy-natagaima-afectaciones-municipio"],
      ["2024-09-16", "Alerta roja del IDEAM por incendios. Se reportan cerca de 4.000 ha y ocho veredas afectadas; desde el 15 hay apoyo aéreo de la UNGRD.", "El País", "https://www.elpais.com.co/colombia/incendio-forestal-en-natagaima-tolima-ocasiona-la-afectacion-de-miles-hectareas-de-vegetacion-1731.html"],
      ["2024-09-22T23:59", "Balance del 23 de septiembre: más de 7.000 ha según la UNGRD, 600 personas y tres helicópteros con más de 130 descargas, cinco resguardos y nueve veredas.", "CambioIn", "https://www.cambioin.com/region/natagaima-recibe-apoyo-de-cortolima-para-enfrentar-incendio-forestal", 1],
      ["2024-09-22T23:59", "Tras el sobrevuelo del 23, la mayoría de los puntos queda bajo control. La prensa cita más de 10.000 ha y la UNGRD habla de «mega incendio».", "Noticias RCN", "https://www.noticiasrcn.com/colombia/incendios-forestales-en-tolima-en-natagaima-se-esta-dando-la-mayor-emergencia-752428", 1]],
    rep:[["UNGRD, 23 sep", "más de 7.000 ha"], ["Prensa (RCN), 24 sep", "más de 10.000 ha"]]},
  "tolima-2026":{   // the data folder keeps its first name
    dir:"san-luis-2026", celda:"San Luis", titulo:"Incendios del Tolima, agosto y septiembre de 2026", vel:180,
    intro:`<p>Entre el 10 de agosto y el 11 de septiembre de 2026 los satélites detectaron <b>101 incendios en el Tolima</b> que dejaron terreno quemado. Los de mayor área quemada están en San Luis, Ortega y Guamo. La repetición empieza el 10 de agosto a las 6:00 a. m. y termina con los últimos focos detectados.</p><p>Ese día, a las 7:34 a. m., hubo un <b>sismo de magnitud 7,4</b> en el Chocó.</p>`,
    todo:{c:[-75.29, 4.1], z:8.15, b:0, p:32, alto:2.95}, zona:[-75.24, 3.98, -74.95, 4.32],
    vistas:[["todo", "Todo el Tolima", {c:[-75.29, 4.1], z:8.15, b:0, p:32, alto:2.95}], ["sanluis", "San Luis", {c:[-75.085, 4.168], z:11.5, b:-10}], ["ortega", "Ortega", {c:[-75.215, 4.035], z:11.6, b:14}], ["guamo", "Guamo", {c:[-75.03, 4.13], z:11.7, b:18}],
      ["cunday", "Cunday", {c:[-74.785, 4.0], z:11.5, b:-16}], ["chaparral", "Chaparral", {c:[-75.462, 3.49], z:12.1, b:-20}], ["lerida", "Lérida", {c:[-74.925, 4.93], z:12, b:12}]],
    guion:[["2026-08-10T06:00", "todo"], ["2026-08-10T15:00", "ortega"], ["2026-08-13T00:00", "sanluis"], ["2026-08-15T12:00", "todo"], ["2026-08-20T00:00", "sanluis"], ["2026-08-22T18:00", "guamo"], ["2026-08-24T18:00", "cunday"], ["2026-08-28T00:00", "todo"], ["2026-09-07T00:00", "sanluis"], ["2026-09-09T12:00", "cunday"], ["2026-09-11T00:00", "todo"]],
    lugares:[["San Luis", 4.13414, -75.0947, "g"], ["Payandé", 4.29779, -75.09801], ["Valle de San Juan", 4.20036, -75.11807], ["Gualanday", 4.28285, -75.03101],
      ["Ibagué", 4.4389, -75.2322, "g"], ["Ortega", 3.9358, -75.2219, "g"], ["Chaparral", 3.7236, -75.4844, "g"], ["Cunday", 4.0606, -74.6925, "g"], ["Lérida", 4.8628, -74.9106, "g"], ["Honda", 5.2075, -74.7414, "g"], ["Natagaima", 3.62417, -75.09306, "g"], ["Planadas", 3.1964, -75.6442, "g"], ["Guamo", 4.0278, -74.9697], ["Rovira", 4.2394, -75.2403]],
    bit:[
      ["2026-08-10T07:34", "Sismo de magnitud 7,4 en San José del Palmar (Chocó), a 103 km de profundidad. En San Luis, a 152 km del epicentro, la intensidad estimada por el USGS fue 5,3 (moderada).", "SGC", SISMO.sgc, 0, "sismo"],
      ["2026-08-10T10:25", "Sentinel-2 pasa con cielo despejado, casi tres horas después del sismo: en la vereda La Flor todavía no se detecta fuego.", "Copernicus Sentinel-2", "https://browser.dataspace.copernicus.eu/"],
      ["2026-08-10T12:00", "Desde el sismo hasta el mediodía, el SGC registra 18 réplicas en San José del Palmar y Sipí (Chocó), de magnitud 1,4 a 4,8.", "SGC", SISMO.sgc],
      ["2026-08-10T20:00", "En la noche, Ibagué envía 11 bomberos voluntarios. Según la prensa, el fuego de Cerro Gordo ardía desde el 1 de agosto y se intensificó el 10.", "El Espectador", "https://www.elespectador.com/colombia/mas-regiones/incendio-forestal-en-tolima-ha-arrasado-mas-de-1500-hectareas/", 1],
      ["2026-08-11T14:45", "El Ejército reporta más de 400 ha, 45 soldados y descargas de agua de la Fuerza Aeroespacial.", "Ejército Nacional", "https://www.ejercito.mil.co/mas-de-400-hectareas-resultan-afectadas-por-incendio-forestal-en-san-luis-tolima"],
      ["2026-08-11T17:00", "En la vereda La Flor se calculan cerca de 50 ha quemadas.", "Canal PYC", "https://canalpyc.com/incendio-forestal-arrasa-cerca-de-50-hectareas-en-san-luis-refuerzan-operaciones-para-contener-las-llamas/", 1],
      ["2026-08-11T23:50", "La gobernadora informa de 36 incendios activos en 20 municipios, más de 2.000 ha en San Luis y al menos 10 viviendas afectadas.", "Ángeles Televisión", "https://angelestelevision.com/noche-critica-en-tolima-san-luis-lucha-contra-incendios-que-ya-arrasaron-mas-de-2-000-hectareas/"],
      ["2026-08-12T12:00", "La Secretaría de Ambiente y Gestión del Riesgo aumenta el cálculo a 1.555 ha en Cerro Gordo.", "El Espectador", "https://www.elespectador.com/colombia/mas-regiones/incendio-forestal-en-tolima-ha-arrasado-mas-de-1500-hectareas/", 1],
      ["2026-08-22T12:39", "La prensa informa de más de 20.000 ha en el Tolima y diez viviendas destruidas. Preocupa Armero Guayabal; también hay operaciones en Coello, San Luis y Suárez.", "Vanguardia", "https://www.vanguardia.com/colombia/2026/08/22/incendios-en-tolima-autoridades-investigan-si-algunas-llamas-fueron-provocadas/"],
      ["2026-08-25T12:00", "Cortolima reporta 22.319 ha afectadas desde principios de agosto en 28 municipios, con 11 incendios activos.", "El Oriente", "https://www.eloriente.com/articulo/incendios-forestales-afectan-mas-de-22000-hectareas-en-tolima/58732", 1],
      ["2026-08-26T12:00", "Nuevo cálculo de Cortolima con imágenes de satélite: 31.046 ha de vegetación afectadas. Ortega es el municipio con más área.", "Ciudad Región", "https://ciudadyregion.com.co/incendios-forestales-dejan-mas-de-31-000-hectareas-afectadas-en-tolima/medio-ambiente/", 1],
      ["2026-09-09T18:52", "En San Luis el fuego completa tres días en las montañas, con Payandé como la zona más sensible y cuatro viviendas rurales quemadas. El alcalde calcula 10.200 ha en el municipio.", "El Tiempo", "https://www.eltiempo.com/colombia/otras-ciudades/emergencia-en-tolima-masivo-operativo-por-aire-y-tierra-para-sofocar-voraz-incendio-forestal-en-las-montanas-de-san-luis-3584929"]],
    // Cortolima, 26 Aug 2026: hectares per municipality since the beginning of August
    cortolima:{"Ortega":6887, "Armero (Guayabal)":5097, "San Luis":4371, "Guamo":4041, "Coyaima":2411, "Chaparral":1579, "Valle de San Juan":998, "Lérida":798, "Alvarado":765},
    rep:[["Cortolima, 26 ago (desde principios de agosto)", "31.046 ha"], ["Prensa (El Tiempo), 9 sep", "más de 50.000 ha"]]}};

const params = new URLSearchParams(location.search), PIDE = params.get("ev") === "san-luis-2026" ? "tolima-2026" : params.get("ev"), EVID = EVS[PIDE] ? PIDE : "natagaima-2024", C = EVS[EVID], DIR = `data/simulacion/${C.dir || EVID}/`;
document.querySelectorAll(".evs a").forEach(a => { if (a.href.endsWith("ev=" + EVID)) { a.setAttribute("aria-current", "page"); a.parentNode.scrollLeft = a.offsetLeft - a.parentNode.offsetLeft - 60; } });
document.title = `🔥 ${C.titulo} · Simulación`; $("#tit").textContent = C.titulo; $("#intro").innerHTML = C.intro;

const suelto0 = SimMapa.pedido(true);   // these events start as a block, without the surroundings
let J, T0, m, F = [], t = 0, play = false, cine = true, vel = C.vel, vista = null, BIT = [], capas = {fuego:true, viento:true, datos:true, viirs:true, goes:false, est:false, s2:""};
const min = s => (Date.parse((s.length > 10 ? s : s + "T12:00") + ":00Z") - T0) / 6e4;
const fecha = x => new Date(T0 + x * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const dia = d => `${d.getUTCDate()} ${MES[d.getUTCMonth()]}`, cuando = x => { const d = fecha(x); return `${dia(d)}, ${hh(d)}`; };

// ---------- data access ----------
// burned ha at minute x (sup is a compressed step list: linear between its points)
function ha(f, x){ const s = f.sup; let a = 0, b = s.length - 1; if (x >= s[b][0]) return s[b][1];
  while (b - a > 1) { const q = (a + b) >> 1; if (s[q][0] <= x) a = q; else b = q; }
  return mez(s[a][1], s[b][1], clamp((x - s[a][0]) / (s[b][0] - s[a][0]), 0, 1)); }
// GOES reads the fire every 10 min; suave = mean of the 3 h around x (a cloud or a missed image does not turn the label off)
const frp = (f, x) => f.mw.get(Math.floor(x / 10)) ?? null;
function frpSuave(f, x){ if (x < f.t0 - 90 || x > f.t1 + 90) return 0; let s = 0; const k = Math.floor(x / 10); for (let i = -9; i <= 9; i++) s += f.mw.get(k + i) || 0; return s / 19; }
const arde = f => t >= f.t0 && (frpSuave(f, t) > 0 || ha(f, t + 30) - ha(f, t - 1440) > .5);   // active: GOES sees it or it advanced in the last 24 h
const claseH = x => { const H = J.clima.h; return H[clamp(Math.floor(x / 60), 0, H.length - 1)]; };   // hour of the event cell: soil, gust, fire danger
// ERA5 at any point: bilinear between the 0,25° nodes, linear between hours → [°C, % RH, wind km/h]
let CL;
function climaEn(lo, la, x){
  const {la:A, lo:L, n} = J.malla, u = clamp((lo - L[0]) / .25, 0, L.length - 1.001), v = clamp((A[0] - la) / .25, 0, A.length - 1.001), h = clamp(x / 60, 0, n - 1.001), i = Math.floor(u), j = Math.floor(v), k = Math.floor(h), o = [0, 0, 0];
  for (const [a, p] of [[0, 1 - u + i], [1, u - i]]) for (const [b, q] of [[0, 1 - v + j], [1, v - j]]) for (const [c, r] of [[0, 1 - h + k], [1, h - k]]) { const z = ((k + c) * CL.w + (j + b) * L.length + i + a) * 4, w = p * q * r; for (let e = 0; e < 3; e++) o[e] += w * CL.d[z + e]; }
  const f = SimClima.en(lo, la, x); return [f ? f[0] : o[0] / 5, f ? f[1] : o[1], o[2] * .36]; }   // ERA5-Land (9 km) for temperature and humidity where the event has it
const dpv = (T, H) => .6108 * Math.exp(17.27 * T / (T + 237.3)) * (1 - H / 100);   // vapour pressure deficit, kPa
// WindNinja: one image per day and mesh, asked for only when it is needed. Wind at a point (Web Mercator metres) → [u, v] m/s
const VI = new Map();
function pedirViento(dom, d){ const k = dom + d, D = J.viento[dom]; if (VI.has(k) || d < 0 || d >= D.dias) return; VI.set(k, null);
  png(`${DIR}viento-${dom}-${d}.webp`).then(q => { VI.set(k, q); if (!play) pintar(true); }).catch(() => {});
  if (VI.size > 24) { const v = [...VI.keys()].find(c => c.startsWith(dom)); if (v !== k) VI.delete(v); } }
let zonaViva = false;
function vientoListo(){   // days needed now
  const d = Math.floor(t / 1440), n = play ? Math.ceil(vel / 360) + 1 : 1, c = m.getCenter(), Z = J.viento.zona, X = c.lng * R / 180, Y = Math.log(Math.tan(Math.PI / 4 + c.lat * Math.PI / 360)) * R / Math.PI, g = 6000;
  zonaViva = m.getZoom() > 9.8 && X > Z.esq[0] - g && X < Z.esq[0] + Z.w * Z.res + g && Y < Z.esq[1] + g && Y > Z.esq[1] - Z.h * Z.res - g;
  for (let i = 0; i < n; i++) { if (zonaViva) pedirViento("zona", d + i); if (J.viento.tolima) pedirViento("tolima", d + i); } }
const uv = [0, 0];
function enMalla(dom, X, Y, x){
  const D = J.viento[dom]; if (!D) return null; const u = (X - D.esq[0]) / D.res - .5, v = (D.esq[1] - Y) / D.res - .5; if (u < 0 || v < 0 || u >= D.w - 1 || v >= D.h - 1) return null;
  const d = clamp(Math.floor(x / 1440), 0, D.dias - 1), q = VI.get(dom + d); if (!q) return null;
  const hs = clamp((x - d * 1440) / D.cada, 0, q.h / D.h - 1.001), k = Math.floor(hs), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, c = hs - k; let U = 0, V = 0;
  for (let n = 0; n < 8; n++) { const p = n & 1, r = n >> 1 & 1, e = n >> 2, w = (p ? a : 1 - a) * (r ? b : 1 - b) * (e ? c : 1 - c), z = (((k + e) * D.h + j + r) * D.w + i + p) * 4; U += w * q.d[z]; V += w * q.d[z + 1]; }
  uv[0] = (U - 128) * D.esc; uv[1] = (V - 128) * D.esc; return uv; }
const vientoEn = (X, Y, x) => (zonaViva && enMalla("zona", X, Y, x)) || enMalla("tolima", X, Y, x) || (!J.viento.tolima && enMalla("zona", X, Y, x)) || null;
const vientoLL = (lo, la, x) => { const w = vientoEn(lo * R / 180, Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * R / Math.PI, x); return w && {v:Math.hypot(w[0], w[1]) * 3.6, a:Math.atan2(w[0], w[1]) * 180 / Math.PI}; };   // a = where it blows to
const RUMBO = d => ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"][Math.round(d / 45) % 8];

async function png(u){
  const im = new Image(); im.src = u; await im.decode();
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
  const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0);
  return {w:im.width, h:im.height, d:new Uint8Array(g.getImageData(0, 0, im.width, im.height).data.buffer)};
}
const R = 20037508.342789244, merX = x => (x + R) / (2 * R), merY = y => (R - y) / (2 * R);
let O, UZ;   // origin (Mercator 0..1) and Mercator units per metre of height, shared by everything drawn in WebGL
const lonlat = (lon, lat) => { const c = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]); return [c.x - O[0], c.y - O[1]]; };

// what is shown, as a small picture (1 = inside: Tolima, or the block when it stands alone): where the wind is drawn and a tap answers
let TM; const ANI = () => window.TOLIMA_DEP.flat().map(r => r.map(([y, x]) => [x, y]));
function mascara(anillos){
  const P = anillos.map(r => r.map(q => { const c = maplibregl.MercatorCoordinate.fromLngLat(q); return [c.x, c.y]; })), xs = P.flat().map(p => p[0]), ys = P.flat().map(p => p[1]), a = Math.min(...xs), b = Math.min(...ys), L = Math.max(Math.max(...xs) - a, Math.max(...ys) - b), n = 900, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d", {willReadFrequently:true}); g.beginPath(); for (const r of P) r.forEach((p, i) => g[i ? "lineTo" : "moveTo"]((p[0] - a) / L * n, (p[1] - b) / L * n)); g.fill("evenodd");
  const d = g.getImageData(0, 0, n, n).data; TM = {a, b, k:n / L, n, d:Uint8Array.from({length:n * n}, (_, i) => d[i * 4 + 3] > 100 ? 1 : 0)}; }
const dentro = (x, y) => { const i = Math.floor((x - TM.a) * TM.k), j = Math.floor((y - TM.b) * TM.k); return i >= 0 && j >= 0 && i < TM.n && j < TM.n && TM.d[j * TM.n + i] === 1; };

let AT, MALLA;   // arrival atlas and one mesh for all the fires
async function cargarFuegos(){
  const [A, Z, c] = await Promise.all(["llegada", "relieve", "clima"].map(n => png(`${DIR}${n}.webp`))); AT = A; CL = c;
  const pos = [], idx = [];
  for (const f of F) {
    f.cfg = C.fuegos?.[f.id] || {n:f.lug[0], s:`Vereda ${f.lug[0]}, ${f.lug[1]}`, mun:f.lug[1], c:[f.cen[1], f.cen[0]], b:0, et:[f.cen[1], f.cen[0]], z:clamp(Math.log2(40075016 / 512 / (Math.max(f.w, f.h) * f.res * 1.7 / 700)), 10.8, 13.6)};
    f.mw = new Map(f.frp.map(([x, v]) => [Math.floor(x / 10), v])); f.t0 = (f.sup.findLast(p => p[1] === 0) || f.sup[0])[0]; f.t1 = Math.max(f.ultima, f.frp.at(-1)?.[0] || 0);
    // mesh: only the cells that burned (or touch a burned pixel)
    const [mw, mh, paso] = f.malla, [ax, ay] = f.at, [zx, zy] = f.zt, q = paso / f.res, V = new Int32Array(mw * mh).fill(-1);
    const vert = (i, j) => { const k = j * mw + i; if (V[k] < 0) { V[k] = pos.length / 5; const z = ((zy + j) * Z.w + zx + i) * 4; pos.push(merX(f.esq[0] + i * paso) - O[0], merY(f.esq[1] - j * paso) - O[1], (Z.d[z] * 256 + Z.d[z + 1]) / 8 * UZ, ax + Math.min(i * q, f.w), ay + Math.min(j * q, f.h)); } return V[k]; };
    for (let j = 0; j < mh - 1; j++) for (let i = 0; i < mw - 1; i++) {
      let hay = false;
      for (let y = Math.max(0, j * q - 1); y < Math.min(f.h, j * q + q + 1) && !hay; y++) for (let x = Math.max(0, i * q - 1); x < Math.min(f.w, i * q + q + 1); x++) { const k = ((ay + y) * A.w + ax + x) * 4; if (A.d[k] || A.d[k + 1]) { hay = true; break; } }
      if (hay) { const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1); idx.push(a, b, c, b, d, c); }
    }
  }
  MALLA = {pos:new Float32Array(pos), idx:new Uint32Array(idx)};
}
function quemado(X, Y){   // burned pixel at a point (Web Mercator metres)
  for (const f of F) { const c = Math.floor((X - f.esq[0]) / f.res), r = Math.floor((f.esq[1] - Y) / f.res); if (c < 0 || r < 0 || c >= f.w || r >= f.h) continue;
    const k = ((f.at[1] + r) * AT.w + f.at[0] + c) * 4, a = AT.d[k] * 256 + AT.d[k + 1]; if (a) return {f, a, d:AT.d[k + 2] / 255}; } return null; }

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const CERCA = `vec4 cerca(vec3 p, float k){ vec4 c = u_m * vec4(p, 1.0); vec3 d = u_cam - p; vec4 f = u_m * vec4(p + d * k, 1.0); return vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const VS_F = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
${CERCA}
void main(){ v_uv = a_uv; gl_Position = cerca(a_p, 0.02); }`;
// colour = hours since the fire arrived: orange (0) → brick red (12 h) → wine red (3 days), more solid where the damage was worse
const FS_F = `precision highp float; uniform sampler2D u_a; uniform vec2 u_sz; uniform float u_t; varying vec2 v_uv;
void main(){
  vec2 p = v_uv - .5, i = floor(p), f = p - i; float w = 0., s = 0., sv = 0., lo = 1e9, hi = -1e9, nw = 0., nt = 0.;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(mod(float(k), 2.), floor(float(k) / 2.)); vec4 c = texture2D(u_a, (i + o + .5) / u_sz);
    float a = floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5), g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y);
    if (a > .5 && a <= u_t) { w += g; s += g * a; sv += g * c.b; lo = min(lo, a); hi = max(hi, a); if (g > nw) { nw = g; nt = a; } }
  }
  if (w < .02) discard;
  float h = (u_t - (hi - lo > 200. ? nt : s / w)) / 60.; sv /= w;
  vec3 c = mix(vec3(.93, .52, .20), vec3(.72, .25, .12), smoothstep(0., 12., h)); c = mix(c, vec3(.40, .17, .12), smoothstep(8., 26., h)); c = mix(c, vec3(.36, .10, .14), smoothstep(22., 72., h));
  float a = mix(.80, .50 + .34 * min(1., sv * 1.7), smoothstep(6., 72., h)) * smoothstep(.12, .75, w);
  gl_FragColor = vec4(c * a, a);
}`;
// VIIRS detections: flat dots that appear at the minute of the pass and fade within a day
const VS_V = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; uniform float u_t, u_dpr, u_z; attribute vec3 a_p; attribute vec2 a_d; varying float v_e;
${CERCA}
void main(){ float e = u_t - a_d.x; v_e = e; gl_Position = cerca(a_p, 0.045); float s = min(4. + .4 * sqrt(max(a_d.y, 0.)), 8.5) * u_z;
  if (e < 0. || e > 1440.) { gl_Position = vec4(2., 2., 2., 1.); s = 0.; } gl_PointSize = s * u_dpr; }`;
const FS_V = `precision mediump float; varying float v_e; void main(){ float d = length(gl_PointCoord * 2. - 1.); if (d > 1.) discard;
  float a = mix(.95, .35, smoothstep(120., 720., v_e)) * (1. - smoothstep(900., 1440., v_e)); vec3 c = mix(vec3(1., .86, .50), vec3(.80, .16, .10), smoothstep(60., 360., v_e));
  c = mix(c, vec3(.22, .05, .03), smoothstep(.62, .76, d) * .85); gl_FragColor = vec4(c, 1.) * a * smoothstep(1., .84, d); }`;
// wind streaks: one instance per piece of the trail, a ribbon of constant width on the screen
const VS_W = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; uniform vec2 u_vp; uniform float u_an; attribute vec2 a_q; attribute vec3 a_a, a_b; attribute vec3 a_d; varying vec4 v_c;
${CERCA}
vec3 color(float v){ vec3 c = mix(vec3(.80, .89, 1.), vec3(.45, .92, 1.), smoothstep(1., 8., v)); c = mix(c, vec3(.98, 1., .55), smoothstep(8., 18., v)); return mix(c, vec3(1., .55, .86), smoothstep(18., 32., v)); }
void main(){ vec4 a = cerca(a_a, .03), b = cerca(a_b, .03), c = mix(a, b, a_q.x); vec2 d = (b.xy / b.w - a.xy / a.w) * u_vp; float l = length(d); vec2 n = l > .001 ? vec2(-d.y, d.x) / l : vec2(0.);
  float k = mix(a_d.y, a_d.z, a_q.x); v_c = vec4(color(a_d.x), 1.) * k; gl_Position = a.w > 0. && b.w > 0. && l < u_vp.y * .3 ? vec4(c.xy + n * a_q.y * u_an * (.45 + .55 * k) / u_vp * c.w, c.zw) : vec4(2., 2., 2., 1.); }`;
const FS_W = `precision mediump float; varying vec4 v_c; void main(){ gl_FragColor = v_c; }`;
const VS_G = `precision highp float; uniform mat4 u_m; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv; void main(){ v_uv = a_uv; gl_Position = u_m * vec4(a_p, 1.); }`;
const FS_G = `precision mediump float; varying vec2 v_uv; void main(){ vec2 q = abs(v_uv * 2. - 1.); float b = smoothstep(.93, .96, max(q.x, q.y)); gl_FragColor = vec4(1., .62, .1, 1.) * mix(.16, .9, b); }`;

let tocaGoes = -1, nGoes = 0;
const capaDatos = {id:"datos", type:"custom", renderingMode:"3d",
  onAdd(map, gl){
    const sh = (T, s) => { const o = gl.createShader(T); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, a = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); } return {p, u, a}; };
    const buf = (d, T = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(T, b); if (d) gl.bufferData(T, d, gl.STATIC_DRAW); return b; };
    gl.bindVertexArray?.(null);
    const D = J.viirs.filter(r => SimMapa.dentro(r[2], r[1])), VV = [...D, ...J.viirs.filter(r => !D.includes(r))];   // the ones of the block first: alone, only those are drawn
    const V = new Float32Array(VV.length * 5); VV.forEach((r, i) => V.set([...lonlat(r[2], r[1]), (r[5] + 15) * UZ, r[0], r[3] || 0], i * 5)); this.nv = VV.length; this.nb = D.length;
    this.G = {F:pr(VS_F, FS_F), V:pr(VS_V, FS_V), C:pr(VS_G, FS_G), W:pr(VS_W, FS_W), bv:buf(V), bg:buf(), bw:buf(), bq:buf(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1])), bp:buf(MALLA.pos), bi:buf(MALLA.idx, gl.ELEMENT_ARRAY_BUFFER), t:gl.createTexture()};
    gl.bindTexture(gl.TEXTURE_2D, this.G.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, AT.w, AT.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, AT.d);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  },
  render(gl, o){
    const G = this.G, M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16);   // matrix relative to O, in double precision
    for (let i = 0; i < 12; i++) W[i] = M[i];
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const cam = [...lonlat(...m.transform.getCameraLngLat().toArray()), m.transform.getCameraAltitude() * UZ];
    const usar = (p, at, paso, div = 0) => { gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.u_m, false, W); if (p.u.u_cam) gl.uniform3f(p.u.u_cam, ...cam);
      for (const [n, k, de] of at) { gl.enableVertexAttribArray(p.a[n]); gl.vertexAttribPointer(p.a[n], k, gl.FLOAT, false, paso * 4, de * 4); gl.vertexAttribDivisor(p.a[n], div); } };
    const soltar = p => Object.values(p.a).forEach(a => { gl.vertexAttribDivisor(a, 0); gl.disableVertexAttribArray(a); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    if (capas.fuego && !capas.s2 && MALLA.idx.length) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bp); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.bi); usar(G.F, [["a_p", 3, 0], ["a_uv", 2, 3]], 5);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.t); gl.uniform1i(G.F.u.u_a, 0); gl.uniform2f(G.F.u.u_sz, AT.w, AT.h); gl.uniform1f(G.F.u.u_t, t);
      gl.drawElements(gl.TRIANGLES, MALLA.idx.length, gl.UNSIGNED_INT, 0); soltar(G.F);
    }
    if (capas.goes) {
      const k = Math.floor(t / 10);
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bg);
      if (k !== tocaGoes) { tocaGoes = k; const v = [], L = 1000 * UZ;   // 2 km squares
        for (const [x, la, lo, , z] of J.goes) if (Math.floor(x / 10) === k && SimMapa.visible(lo, la)) { const [a, b] = lonlat(lo, la), h = (z + 60) * UZ, q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]; for (const [i, j] of q) v.push(a + i * L, b + j * L, h, (i + 1) / 2, (j + 1) / 2); }
        nGoes = v.length / 5; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); }
      if (nGoes) { gl.disable(gl.DEPTH_TEST); usar(G.C, [["a_p", 3, 0], ["a_uv", 2, 3]], 5); gl.drawArrays(gl.TRIANGLES, 0, nGoes); soltar(G.C); gl.enable(gl.DEPTH_TEST); }
    }
    if (capas.viirs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bv); usar(G.V, [["a_p", 3, 0], ["a_d", 2, 3]], 5);
      gl.uniform1f(G.V.u.u_t, t); gl.uniform1f(G.V.u.u_dpr, m.getPixelRatio()); gl.uniform1f(G.V.u.u_z, clamp((m.getZoom() - 8) / 3.5, .5, 1.4));
      gl.drawArrays(gl.POINTS, 0, SimMapa.suelto ? this.nb : this.nv); soltar(G.V);
    }
    if (capas.viento && nT) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bq); usar(G.W, [["a_q", 2, 0]], 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bw); gl.bufferData(gl.ARRAY_BUFFER, tramos.subarray(0, nT * 9), gl.DYNAMIC_DRAW); usar(G.W, [["a_a", 3, 0], ["a_b", 3, 3], ["a_d", 3, 6]], 9, 1);
      gl.uniform2f(G.W.u.u_vp, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.uniform1f(G.W.u.u_an, 2.1 * m.getPixelRatio()); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nT); soltar(G.W);
    }
    gl.depthMask(true);
  }};

// ---------- wind on the ground ----------
// Each streak follows the WindNinja wind of its own place. On the screen it runs 11 px per second for each m/s, at any zoom
// (speeded up to be seen, always in proportion), and its trail is the last second.
const NP = MOVIL() ? 480 : 1400; let NV = NP;   // NV: how many are drawn
const K = 7, PASO = .15, tramos = new Float32Array(NP * K * 9); let par = [], nT = 0;
function altura(x, y){ const c = new maplibregl.MercatorCoordinate(x + O[0], y + O[1], 0).toLngLat(); return ((m.terrain?.getElevationForLngLatZoom(c, clamp(Math.round(m.getZoom()), 7, 12)) || 0) + 25) * UZ; }   // 1 µs; queryTerrainElevation takes 100
function nace(p, vis){   // a random point of the visible ground, inside Tolima
  const d = -.6 + Math.random() * 2.1, a = (Math.random() * 2 - 1) * .62 * vis.asp * (1 + .5 * Math.max(0, d)), e = d * vis.h, w = a * vis.h; p.n = 0; p.v = 0; p.d = 2 + Math.random() * 3; p.s = 0;
  p.x = vis.x + w * vis.co + e * vis.si; p.y = vis.y + w * vis.si - e * vis.co; p.ok = dentro(p.x + O[0], p.y + O[1]); }
function viento(dt){
  nT = 0; if (!capas.viento) return;
  const c = maplibregl.MercatorCoordinate.fromLngLat(m.getCenter()), H = m.getContainer().clientHeight, b = m.getBearing() * Math.PI / 180, mu = 1 / 512 / 2 ** m.getZoom(), vis = {x:c.x - O[0], y:c.y - O[1], h:H * mu, asp:m.getContainer().clientWidth / H, co:Math.cos(b), si:Math.sin(b)};
  while (par.length < NP) { const p = {h:new Float32Array(K * 3), x:0, y:0}; nace(p, vis); p.v = Math.random(); par.push(p); }
  for (let i0 = 0; i0 < NV; i0++) { const p = par[i0];
    p.v += dt / p.d; if (p.v >= 1 || !p.ok) { nace(p, vis); if (!p.ok) continue; }
    const w = vientoEn((p.x + O[0]) * 2 * R - R, R - (p.y + O[1]) * 2 * R, t); if (!w) { p.v = 1; continue; }
    const f = 11 * mu * dt; if (!p.n) { p.h[0] = p.x; p.h[1] = p.y; p.h[2] = altura(p.x, p.y); p.n = 1; }
    p.x += w[0] * f; p.y -= w[1] * f; p.s += dt; const v = Math.hypot(w[0], w[1]) * 3.6;
    if (p.s >= PASO) { p.s = 0; p.h.copyWithin(3, 0, (K - 1) * 3); p.h[0] = p.x; p.h[1] = p.y; p.h[2] = altura(p.x, p.y); p.n = Math.min(K, p.n + 1); if (!dentro(p.x + O[0], p.y + O[1])) { p.v = 1; continue; } }
    const al = .85 * Math.min(1, p.v * 6, (1 - p.v) * 5), z = p.h[2];
    for (let i = -1; i < p.n - 1; i++) { const j = nT++ * 9, a = i < 0 ? null : i * 3, q = (i + 1) * 3;
      tramos[j] = i < 0 ? p.x : p.h[a]; tramos[j + 1] = i < 0 ? p.y : p.h[a + 1]; tramos[j + 2] = i < 0 ? z : p.h[a + 2]; tramos[j + 3] = p.h[q]; tramos[j + 4] = p.h[q + 1]; tramos[j + 5] = p.h[q + 2]; tramos[j + 6] = v; tramos[j + 7] = al * (1 - (i + 1) / K); tramos[j + 8] = al * (1 - (i + 2) / K); }
  }
}

// ---------- numbers over each active fire ----------
const flecha = (a, n = 13) => `<svg viewBox="-8 -8 16 16" width="${n}" height="${n}" style="transform:rotate(${a.toFixed(0)}deg)" aria-hidden="true"><path d="M0,-7 L4.6,6 L0,3 L-4.6,6Z" fill="currentColor"/></svg>`;
const activos = () => F.filter(arde).map(f => ({f, e:frpSuave(f, t)})).sort((a, b) => b.e - a.e || b.f.ha - a.f.ha);
let rotulos = [];
function sobreFuegos(){
  const n = MOVIL() ? 4 : 7, A = capas.datos ? activos().filter(q => q.e >= 1 || F.length < 4) : [], ya = new Set(rotulos.map(r => r.f?.id)), b = m.getBounds(), puestos = [];
  const L = A.filter(q => b.contains(q.f.cfg.et)).map(q => ({...q, k:q.e * (ya.has(q.f.id) ? 1.5 : 1)})).sort((a, c) => c.k - a.k).filter(q => { const p = m.project(q.f.cfg.et); if (p.y < 60 || puestos.some(o => Math.abs(o.x - p.x) < 150 && Math.abs(o.y - p.y) < 42)) return false; puestos.push(p); return true; }).slice(0, n);   // the strongest fire wins the place
  while (rotulos.length < n) { const el = document.createElement("div"); el.className = "dato"; el.hidden = true; rotulos.push({el, mk:new maplibregl.Marker({element:el, anchor:"bottom", offset:[0, -6], opacityWhenCovered:.9}).setLngLat([0, 0]).addTo(m), f:null}); }
  const S = new Set(L.map(q => q.f)); for (const f of F) if (f.el) f.el.hidden = S.has(f); for (const r of rotulos) if (r.f && !S.has(r.f)) { r.f = null; r.el.hidden = true; }
  for (const q of L) { let r = rotulos.find(x => x.f === q.f); if (!r) { r = rotulos.find(x => !x.f); r.f = q.f; r.mk.setLngLat(q.f.cfg.et); r.el.hidden = false; }
    const w = vientoLL(q.f.cen[1], q.f.cen[0], t); r.el.innerHTML = `<b>${esc(q.f.cfg.n)}</b><span>${q.e >= 1 ? nf(q.e) + " MW" : nf(ha(q.f, t)) + " ha"}${w ? ` · ${flecha(w.a - m.getBearing(), 11)} ${nf(w.v)} km/h` : ""}</span>`; }
}

// ---------- sky ----------
function noche(x){   // 0 day … 1 night, from the height of the sun at the fire
  const d = fecha(x), n = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, de = -23.44 * Math.PI / 180 * Math.cos(2 * Math.PI * (n + 10) / 365), la = C.todo.c[1] * Math.PI / 180, H = ((d.getUTCHours() + d.getUTCMinutes() / 60) - 12) * Math.PI / 12;
  const alt = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(H)) * 180 / Math.PI; return clamp((3 - alt) / 11, 0, 1); }
const mc = (a, b, k) => { const q = [1, 3, 5].map(i => Math.round(mez(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), k))); return `rgb(${q})`; };
let cieloK = -1;
function cielo(){
  const n = noche(t) * (play ? Math.min(1, 240 / vel) : 1), k = Math.round(n * 24)   // fast speeds: softer change between day and night
   ; if (k === cieloK) return; cieloK = k;
  const at = 1 - Math.abs(n - .45) / .45, hor = n < .45 ? mc("#dfe7ee", "#f0a35e", clamp(at, 0, 1)) : mc("#f0a35e", "#141a2c", clamp((n - .45) / .55, 0, 1));
  SimMapa.cielo({"sky-color":mc("#6fa8dc", "#060913", n), "horizon-color":hor, "fog-color":hor, "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.72});
  $(".mapwrap").style.background = mc("#dfe7ee", "#141a2c", n); SimMapa.noche(n);
}

// ---------- camera ----------
const meta = {id:null};
// "alto": degrees that must fit in the height of the map, whatever the screen
const cuadro = v => ({center:v.c, zoom:v.alto ? Math.log2($("#map").clientHeight / (512 * v.alto / 360)) : v.z - (MOVIL() ? 1 : 0), bearing:v.b, pitch:Math.min(v.p ?? 60, MOVIL() ? 52 : 60)});
const VISTAS = () => C.vistas || [["todo", "Todo", C.todo], ...F.map(f => [f.id, f.cfg.n, f.cfg])];
function director(){   // San Luis: written script; Natagaima: the fire that grows the most in the next hours
  if (C.guion) { const g = C.guion.findLast(q => min(q[0]) <= t + vel) || C.guion[0]; return VISTAS().find(v => v[0] === g[1])[2]; }
  let g = null, mx = 0; for (const f of F) { const d = ha(f, t + vel * 8) - ha(f, t - vel * 3); if (d > mx * (f.id === meta.id ? .5 : 1.3)) { mx = Math.max(mx, d); g = f; } }
  meta.id = g?.id; return mx > 4 ? g.cfg : C.todo; }
function camara(dt){   // slow approach, no orbit
  if (!cine) return;
  const v = director(), c0 = m.getCenter(), q = cuadro(v), k = 1 - Math.exp(-dt * .55), b = m.getBearing(), db = ((q.bearing - b) % 360 + 540) % 360 - 180;
  if (Math.abs(c0.lng - v.c[0]) + Math.abs(c0.lat - v.c[1]) < 1e-4 && Math.abs(m.getZoom() - q.zoom) < .004 && Math.abs(db) < .05) return;
  m.jumpTo({center:[mez(c0.lng, v.c[0], k), mez(c0.lat, v.c[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
const total = x => F.reduce((s, f) => s + ha(f, x), 0), totalMW = x => { let s = null; for (const f of F) { const v = frp(f, x); if (v != null) s = (s || 0) + v; } return s; };
const pon = (q, h) => { const e = $(q); if (e.h !== h) { e.h = h; e.innerHTML = h; } };   // writes only what changed: lighter while it plays
function tablero(){
  const d = fecha(t), mw = totalMW(t), o = m.getCenter(), [T, H, V] = climaEn(o.lng, o.lat, t), w = vientoLL(o.lng, o.lat, t), e = claseH(t), P = dpv(T, H), muchos = F.length > 4;
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${dia(d)} ${d.getUTCFullYear()}`; $("#rh").textContent = hh(d);
  $("#rha").textContent = nf(total(t)) + " ha"; $("#rmw").textContent = mw == null ? "sin señal" : nf(mw) + " MW";
  $("#flecha").setAttribute("transform", `rotate(${(w ? w.a : 0).toFixed(0)})`); $("#flecha").style.opacity = w ? 1 : 0; $("#rv").textContent = w ? nf(w.v) + " km/h" : "—"; $("#rvd").textContent = w ? "desde el " + RUMBO((w.a + 540) % 360) : "";
  const fila = f => { const h = ha(f, t), q = frp(f, t), a = t < f.t0 ? `Empieza el ${cuando(f.t0)}` : q ? `GOES mide ${nf(q)} MW` : q === 0 ? "GOES detecta fuego, sin potencia calculada" : t > f.ultima + 60 ? `Último foco VIIRS: ${cuando(f.ultima)}` : "Sin señal en GOES (poco fuego o nubes)", v = arde(f) && vientoLL(f.cen[1], f.cen[0], t);
    return `<button type="button" class="fu" data-f="${f.id}"><b>${esc(f.cfg.n)}${f.cfg.mun ? `<i>, ${esc(f.cfg.mun)}</i>` : ""}</b><b>${nf(h)} ha</b><span class="bar"><i style="width:${(100 * h / f.ha).toFixed(1)}%"></i></span><small>${a}${v ? `${a.endsWith(".") ? "" : "."} Viento ${nf(v.v)} km/h desde el ${RUMBO((v.a + 540) % 360)}` : ""}</small></button>`; };
  if (muchos) { const A = activos(), ap = F.filter(f => t > f.t0 && !arde(f)).length;
    pon("#fuegos", `<p class="hint" style="margin:0 0 6px"><b>${A.length}</b> ${A.length === 1 ? "incendio activo" : "incendios activos"} en el Tolima (con avance o señal en las últimas 24 horas); ${ap} ya empezaron y no muestran avance. ${A.length > 8 ? "Los 8 principales:" : ""}</p>` + A.slice(0, 8).map(q => fila(q.f)).join("")); }
  else pon("#fuegos", F.map(fila).join(""));
  SimClima.pintar(t); if (C.dir) { estaciones(); sobreFuegos(); return; }   // all of Tolima: the weather is given per municipality
  const c = [["Temperatura", nf(T, 1) + " °C"], ["Humedad relativa", nf(H) + " %", H < 30], ["Viento en el terreno", w ? nf(w.v) + " km/h" : "—"], ["Viento general (ERA5)", nf(V) + " km/h"], ["Déficit de vapor", nf(P, 1) + " kPa", P > 3], ["Humedad del suelo*", e[7] == null ? "—" : nf(e[7] * 100) + " %"]];
  pon("#met", c.map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join(""));
  estaciones(); sobreFuegos();
}
let bitI = -2, subT = 0;
function bitacora(){
  let i = -1; BIT.forEach((b, k) => { if (b.t <= t) i = k; });
  if (i === bitI) return; const adelante = i > bitI; bitI = i;
  document.querySelectorAll("#bit li").forEach((li, k) => { li.classList.toggle("fut", k > i); li.classList.toggle("cur", k === i); });
  const b = BIT[i]; if (!b || !adelante || !play || t - b.t > vel * 2) { $("#sub").classList.remove("on"); return; }
  $("#sub").innerHTML = `${esc(b.x)}<small>${esc(b.q)} · ${esc(b.f)}</small>`; $("#sub").classList.toggle("sis", b.k === "sismo"); $("#sub").classList.add("on"); subT = b.k === "sismo" ? 11 : 6.5;
  if (b.k === "sismo") { const e = $("#map"); e.classList.remove("tiembla"); void e.offsetWidth; e.classList.add("tiembla"); }
}
const nom = n => n.replace(/ De /g, " de ");
// nearest IDEAM reading within 90 min
const cerca = (s, x) => { let r = null, d = 91; for (const [a, v] of s || []) { const q = Math.abs(a - x); if (q < d) { d = q; r = v; } } return r; };
let marcasE = [];
function estaciones(){
  const L = Object.values(J.ideam).map(e => { const T = cerca(e.temp, t), H = cerca(e.hum, t), V = cerca(e.vvel, t); return {e, x:T == null && V == null ? null : [T == null ? "" : nf(T, 1) + " °C", H == null ? "" : nf(H) + " %", V == null ? "" : nf(V * 3.6) + " km/h"].filter(Boolean).join(" · ")}; });
  if (!C.dir) pon("#clh", "Valores en el centro del mapa (la cruz): mueva el mapa para consultar otro sitio. El viento en el terreno proviene de WindNinja; el resto, de ERA5, que tiene un dato cada 28 km. *En la celda de " + C.celda + ". Estaciones IDEAM en este momento: " + L.map(q => `${esc(nom(q.e.n))}: ${q.x || "sin dato publicado"}`).join("; ") + ".");
  if (capas.est) { if (!marcasE.length) marcasE = L.map(({e}) => { const el = document.createElement("div"); el.className = "est"; return SimMapa.marca(new maplibregl.Marker({element:el, anchor:"bottom"}).setLngLat([e.lon, e.lat]).addTo(m)); });
    L.forEach((q, i) => marcasE[i].getElement().textContent = `${nom(q.e.n)}: ${q.x || "sin dato"}`); }
  else if (marcasE.length) { marcasE.forEach(x => x.remove()); marcasE = []; }
}

// ---------- charts ----------
function lienzo(c){ const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d; const g = c.getContext("2d"); g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; return [g, w, h]; }
let fondoT, fondoC;
const copia = c => { const o = document.createElement("canvas"); o.width = c.width; o.height = c.height; o.getContext("2d").drawImage(c, 0, 0); return o; };
function dibT(){
  const c = $("#cg"), [g, w, h] = lienzo(c), X = x => x / J.fin * w, y1 = h - 17, al = y1 - 15;
  for (let x = 0; x < J.fin; x += 30) { const n = noche(x); if (n > .02) { g.fillStyle = `rgba(4,6,14,${(J.fin > 3e4 ? .35 : .6) * n})`; g.fillRect(X(x), 0, X(30) + .6, y1); } }
  const mx = Math.max(...J.frpT.map(p => p[1]), 1), ht = F.reduce((s, f) => s + f.ha, 0), bw = Math.max(1, X(10));
  g.fillStyle = "#e8833a"; for (const [x, v] of J.frpT) { const q = Math.max(1, v / mx * al); g.fillRect(X(x), y1 - q, bw, q); }
  g.strokeStyle = "#7fd1ff"; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= w; i += 1.5) { const y = y1 - total(i / w * J.fin) / ht * al; i ? g.lineTo(i, y) : g.moveTo(i, y); } g.stroke();
  g.fillStyle = "#ffe08a"; for (const x of new Set(J.pasos)) { g.beginPath(); g.arc(X(x), 6, J.fin > 3e4 ? 1.3 : 2.2, 0, 7); g.fill(); }
  g.fillStyle = "#aeb8c8"; g.textBaseline = "bottom"; const dias = J.fin / 1440, off = ((T0 % 864e5) / 6e4), sal = Math.ceil(46 / (w / dias));
  for (let x = off ? 1440 - off : 0, i = 0; x < J.fin; x += 1440, i++) { g.fillStyle = "#3a4456"; if (dias < 16 || i % sal === 0) g.fillRect(X(x), 0, 1, y1 + 4); if (i % sal === 0 && X(x) < w - 34) { g.fillStyle = "#c5ccd8"; g.textAlign = "left"; g.fillText(dia(fecha(x)), X(x) + 3, h); } }
  if (h > 60) { g.textAlign = "right"; g.textBaseline = "top"; g.fillStyle = "rgba(16,21,31,.72)"; g.fillRect(w - 112, 23, 112, 32); g.fillStyle = "#ffb27a"; g.fillText(`máx. ${nf(mx)} MW`, w - 4, 26); g.fillStyle = "#9fdcff"; g.fillText(`${nf(ht)} ha en total`, w - 4, 39); }   // not in the folded time bar (sim-cajas.js)
  if (J.sismo) { const x = X(min(SISMO.t)); g.fillStyle = "#d9a6ff"; g.fillRect(x - 1, 0, 2, y1); g.textAlign = "left"; g.fillText("Sismo M 7,4", x + 5, 12); }
  fondoT = copia(c); cursor();
}
function cursor(){
  const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondoT, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / J.fin * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}
function dibC(){
  if (C.dir) return;
  const c = $("#cl"), [g, w, h] = lienzo(c), o = m.getCenter(), H = Array.from({length:J.malla.n}, (_, i) => climaEn(o.lng, o.lat, i * 60)), L = 34, f = [[0, "#d9480f", "°C"], [1, "#1971c2", "%"], [2, "#2b8a3e", "km/h"]], a = h / 3;
  f.forEach(([k, col], i) => { const v = H.map(r => r[k]), lo = Math.min(...v), hi = Math.max(...v), y = q => i * a + a - 7 - (q - lo) / (hi - lo || 1) * (a - 14);
    g.fillStyle = "#eef0f3"; g.fillRect(L, i * a + a - 3, w - L, 1); g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); v.forEach((q, j) => { const x = L + j / (H.length - 1) * (w - L); j ? g.lineTo(x, y(q)) : g.moveTo(x, y(q)); }); g.stroke();
    g.fillStyle = "#5b6574"; g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(nf(hi), L - 6, y(hi) + 2); g.fillText(nf(lo), L - 6, y(lo) - 1); });
  fondoC = copia(c); cursorC(); }
function cursorC(){ if (C.dir) return; const c = $("#cl"), g = c.getContext("2d"), d = c.width / c.clientWidth || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondoC, 0, 0); g.fillStyle = "#1d2430"; g.fillRect((34 + t / J.fin * (c.clientWidth - 34)) * d, 0, 1.5 * d, c.height); }

// ---------- earthquake inset ----------
function insetSismo(){
  const W = 216, Hh = 170, lo = [-76.75, -74.45], la = [3.55, 5.45], X = x => (x - lo[0]) / (lo[1] - lo[0]) * W, Y = y => (la[1] - y) / (la[1] - la[0]) * Hh;
  const p = (window.TOLIMA_DEP || []).flatMap(g => g).map(r => "M" + r.map(([y, x]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join("L") + "Z").join(""), ex = X(SISMO.lon), ey = Y(SISMO.lat), [sx, sy] = [X(-75.0947), Y(4.13414)];
  $("#inset").innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Epicentro del sismo y San Luis"><circle class="onda" cx="${ex}" cy="${ey}" r="2"/><circle class="onda" cx="${ex}" cy="${ey}" r="2"/><circle class="onda" cx="${ex}" cy="${ey}" r="2"/>
    <path d="${p}" fill="#ffffff14" stroke="#ffffff80" stroke-width=".8"/><path d="M${ex},${ey}L${sx},${sy}" stroke="#ffffff90" stroke-dasharray="3 3"/><text x="${(ex + sx) / 2 + 6}" y="${(ey + sy) / 2 - 4}" fill="#fff" font-size="10.5">152 km</text>
    <circle cx="${ex}" cy="${ey}" r="4.5" fill="#d9a6ff"/><text x="${ex - 2}" y="${ey - 9}" fill="#e8ccff" font-size="11" font-weight="600">Epicentro</text><circle cx="${sx}" cy="${sy}" r="3.5" fill="#ff7a1a"/><text x="${sx + 7}" y="${sy + 4}" fill="#fff" font-size="11" font-weight="600">San Luis</text><text x="${X(-75.2)}" y="${Y(4.75)}" fill="#ffffff90" font-size="10">Tolima</text></svg>
    <b>Sismo M 7,4</b>, 7:34 a. m.<br>103 km de profundidad (SGC).`;
  $("#sismo").hidden = false;
  $("#sismo").innerHTML = `<h2>Sismo del 10 de agosto</h2><table><tr><td>Magnitud</td><td>7,4</td></tr><tr><td>Hora</td><td>10 ago, 7:34 a. m.</td></tr><tr><td>Epicentro</td><td>San José del Palmar (Chocó)</td></tr><tr><td>Profundidad</td><td>103 km</td></tr><tr><td>Distancia a San Luis</td><td>152 km al epicentro</td></tr><tr><td>Intensidad estimada en San Luis</td><td>5,3 (moderada)</td></tr></table>
    <p class="hint">Magnitud, hora y profundidad: <a href="${SISMO.sgc}" target="_blank" rel="noopener">Servicio Geológico Colombiano</a>. Punto del epicentro, distancia e intensidad: <a href="${SISMO.url}" target="_blank" rel="noopener">USGS</a>.</p>`;
}

// ---------- before the fire: 90 days of rain (CHIRPS) and what burned (WorldCover) ----------
function antes(){
  const S = new Map(); for (const f of F) for (const [n, v] of f.cob) S.set(n, (S.get(n) || 0) + v); const Q = [...S].filter(q => q[1] >= 1).sort((a, b) => b[1] - a[1]), tq = Q.reduce((s, q) => s + q[1], 0);
  $("#cob").innerHTML = `<table class="cob"><tr><th>Cobertura</th><th>Hectáreas</th><th>Parte</th></tr>${Q.map(([n, v]) => `<tr><td>${esc(n)}<i style="width:${(100 * v / Q[0][1]).toFixed(1)}%"></i></td><td>${nf(v)}</td><td>${v / tq < .01 ? "menos de 1" : nf(100 * v / tq)} %</td></tr>`).join("")}</table>
    <p class="hint">Área quemada medida con Sentinel-2, cruzada con el mapa de cobertura ESA WorldCover de 2021 (10 m). Un cultivo o un rastrojo puede aparecer como pasto o bosque en ese mapa.</p>
    <p class="hint"><b>Focos y hectáreas no miden lo mismo.</b> Un foco es un píxel de 375 m donde el satélite detectó calor al pasar; las hectáreas corresponden a la cicatriz del incendio. Un foco no se puede convertir en hectáreas: puede ser un fuego pequeño, y un incendio que ocurre entre dos pasadas no registra ninguno.</p>`;
  const A = J.lluvia; $("#seca").hidden = !A; if (!A) return; const suma = v => v.slice(6).reduce((s, x) => s + x, 0);
  const W = 356, H = 150, y0 = 118, mx = Math.max(...A.mm, ...A.normal) * 1.12, Y = v => y0 - v / mx * 104, an = W / 9, b = 22, d = i => new Date(Date.parse(A.ini) - (90 - i * 10) * 864e5), rango = i => { const u = new Date(+d(i) + 9 * 864e5); return `${dia(d(i))} a ${dia(u)}`; }, menos = A.anios.filter(v => v < A.total).length;
  const mu = SimClima.tiene.antes && SimClima.tiene.mun?.filter(q => q.r).sort((a, b) => a.r.antes - b.r.antes), pct = q => Math.round(100 * q.r.antes / q.r.antes_n), lista = v => v.map((q, i) => `${i ? i === v.length - 1 ? " y " : ", " : ""}${esc(q.n)} (${nf(q.r.antes)} mm)`).join("");
  const Mq = new Set(F.map(f => f.cfg.mun)).size, antesSec = menos <= 6 ? ` De los 30 años entre 1991 y 2020, ${menos === 0 ? "ninguno fue más seco" : menos === 1 ? "solo uno fue más seco" : `solo ${menos} fueron más secos`} en esas fechas.` : ` En ${menos} de los 30 años entre 1991 y 2020 llovió menos en esas mismas fechas.`;
  $("#llu").innerHTML = `${mu ? `<h3 style="margin-top:0">Distribución de la lluvia, del ${SimClima.ventana().replace(" a ", " al ")}</h3>
    <p>${pct(mu.reduce((a, b) => pct(a) > pct(b) ? a : b)) < 100 ? `En los ${mu.length} municipios llovió menos de lo normal. ` : ""}Donde menos llovió fue en ${lista(mu.slice(0, 3))}. Donde más llovió fue en ${lista(mu.slice(-3).reverse())}.</p>
    <button type="button" class="btn" id="verAntes">🗺️ Ver la lluvia en el mapa</button>
    <details style="margin:8px 0 14px"><summary>Ver los ${mu.length} municipios</summary><table><tr><th>Municipio</th><th>Llovió</th><th>Lo normal</th><th>De lo normal</th></tr>${mu.map(q => `<tr><td><button type="button" class="enl" data-antes="${esc(q.n)}">${esc(q.n)}</button></td><td>${nf(q.r.antes)} mm</td><td>${nf(q.r.antes_n)} mm</td><td>${pct(q)} %</td></tr>`).join("")}</table></details>
    <h3>En las zonas que se quemaron</h3>` : ""}<p>${C.dir ? `En los lugares donde después hubo incendios, repartidos en ${Mq} municipios del Tolima,` : `En las dos zonas de Natagaima que después se quemaron (${F.map(f => esc(f.cfg.n)).join(" y ")})`} cayeron en promedio <b>${nf(A.total)} mm</b> en los 90 días antes del fuego. Lo normal en esos mismos lugares y fechas es ${nf(A.normal_total)} mm.${antesSec} En los últimos 30 días cayeron ${nf(suma(A.mm))} mm; lo normal es ${nf(suma(A.normal))} mm.</p>
    <div class="ley"><span><i style="background:#2a78d6;height:10px;width:10px;vertical-align:-1px"></i>Lluvia de cada 10 días (mm)</span><span><i style="background:#1d2430;width:18px"></i>Promedio 1991-2020</span></div>
    <svg class="llu" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lluvia en bloques de 10 días antes del incendio"><path d="M0,${y0}H${W}" stroke="#c9ced6"/>${A.mm.map((v, i) => { const x = i * an + (an - b) / 2, h = Math.max(v > 0 ? 1.5 : 0, y0 - Y(v)), r = Math.min(4, h), yn = Y(A.normal[i]), top = yn < Y(v) + 3 && yn > Y(v) - 19 ? yn : Y(v);   // the number sits on its bar; above the average line only if they would touch
      return `<g><title>${rango(i)}: ${nf(v, 1)} mm. Promedio 1991-2020: ${nf(A.normal[i], 1)} mm</title><rect x="${i * an}" y="0" width="${an}" height="${H}" fill="#fff0"/><path d="M${x},${y0}V${y0 - h + r}q0,${-r} ${r},${-r}h${b - 2 * r}q${r},0 ${r},${r}V${y0}Z" fill="#2a78d6"/><path d="M${x - 4},${Y(A.normal[i])}h${b + 8}" stroke="#fff" stroke-width="4"/><path d="M${x - 4},${Y(A.normal[i])}h${b + 8}" stroke="#1d2430" stroke-width="2"/><text x="${x + b / 2}" y="${top - 5}" text-anchor="middle" fill="#1d2430">${nf(v)}</text>${i % 2 ? "" : `<text x="${x + b / 2}" y="${H - 19}" text-anchor="middle" fill="#5b6574">${dia(d(i))}</text>`}</g>`; }).join("")}<text x="${W}" y="${H - 5}" text-anchor="end" fill="#5b6574">primer foco: ${dia(new Date(A.ini))} →</text></svg>
    <details><summary>Ver las cifras</summary><table><tr><th>Días</th><th>Lluvia</th><th>Promedio</th></tr>${A.mm.map((v, i) => `<tr><td>${rango(i)}</td><td>${nf(v, 1)} mm</td><td>${nf(A.normal[i], 1)} mm</td></tr>`).join("")}</table></details>
    <p class="hint"><a href="https://www.chc.ucsb.edu/data/chirps" target="_blank" rel="noopener">CHIRPS</a> v2.0 (Universidad de California en Santa Bárbara): satélite y estaciones, cada 5,5 km. El promedio de las zonas quemadas no es el de todo ${C.dir ? "el Tolima" : "el municipio"}: tienen más peso los lugares donde se quemó más terreno.${mu ? " El de cada municipio cubre todo su territorio." : ""}</p>`;
  const ver = n => { SimClima.formar("mun"); SimClima.poner("antes"); ponCine(false); if (n) SimClima.elegir(n, true); else $("#vistas button")?.click(); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  $("#llu").onclick = e => { const b = e.target.closest("#verAntes, [data-antes]"); if (b && m) ver(b.dataset.antes); };
}

// ---------- static texts ----------
const SEV = ["Baja", "Moderada baja", "Moderada alta", "Alta"], KS = ["#f6d38b", "#f0993e", "#cf4a1f", "#6d1410"];
const barraSev = v => { const s = v.reduce((a, b) => a + b, 0) || 1; return `<div class="sev">${v.map((x, i) => `<i style="width:${100 * x / s}%;background:${KS[i]}" title="${SEV[i]}: ${nf(x)} ha"></i>`).join("")}</div>`; };
function textos(){
  const d = J.fuegos.reduce((s, f) => s + f.ha, 0), muchos = F.length > 4, leySev = `<div class="ley" style="margin-top:8px">${SEV.map((n, i) => `<span><i style="background:${KS[i]};height:10px;width:10px;vertical-align:-1px"></i>${n}</span>`).join("")}</div>`;
  const quien = `<table style="margin-top:12px"><tr><th>Fuente del cálculo</th><th>Área</th></tr><tr><td>Esta página, con Sentinel-2</td><td>${nf(d)} ha</td></tr>${C.rep.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>`;
  if (muchos) {
    const mu = new Map(); for (const f of F) mu.set(f.cfg.mun, (mu.get(f.cfg.mun) || 0) + f.ha); const M = [...mu].sort((a, b) => b[1] - a[1]), sv = [0, 1, 2, 3].map(i => F.reduce((s, f) => s + f.sev[i], 0)), G = [...F].sort((a, b) => b.ha - a.ha).slice(0, 12);
    $("#res").innerHTML = `<p><b>${nf(d)} ha en ${F.length} incendios</b> con terreno quemado visible, en ${mu.size} municipios.</p>${barraSev(sv)}${leySev}
      <h3>Por municipio</h3><table><tr><th>Municipio</th><th>Esta página</th><th>Cortolima</th></tr>${M.slice(0, 12).map(([n, h]) => `<tr><td>${esc(n)}</td><td>${nf(h)} ha</td><td>${C.cortolima[n] ? nf(C.cortolima[n]) + " ha" : "—"}</td></tr>`).join("")}</table>
      <p class="hint">No miden lo mismo: esta página cuenta del 10 de agosto al 11 de septiembre y suma cada incendio al municipio donde está su centro. Cortolima (26 de agosto) cuenta desde principios de agosto.</p>
      <h3>Los 12 incendios más grandes</h3><table><tr><th>Vereda y municipio</th><th>Focos</th><th>Área</th></tr>${G.map(f => `<tr><td><button type="button" class="enl" data-f="${f.id}">${esc(f.cfg.n)}, ${esc(f.cfg.mun)}</button><br><span class="hint">${dia(fecha(f.primera))}${dia(fecha(f.primera)) === dia(fecha(f.ultima)) ? "" : " a " + dia(fecha(f.ultima))}</span></td><td>${nf(f.n)}</td><td>${nf(f.ha)} ha</td></tr>`).join("")}</table>${quien}
      <p class="hint">Otros ${J.sin} grupos de focos no dejaron una cicatriz de 2 ha o más y solo aparecen como puntos.</p>`;
  } else $("#res").innerHTML = F.map((f, k) => `<p style="margin:${k ? 14 : 0}px 0 2px"><b>${esc(f.cfg.n)}: ${nf(f.ha)} ha</b><br><span class="hint">${esc(f.cfg.s)}</span></p>${barraSev(f.sev)}
      <p class="hint">Pendiente típica ${f.pend[0]}° (la máxima supera los ${f.pend[1]}°). Se quemó: ${f.cob.map(([n, v]) => `${n.toLowerCase()} ${nf(100 * v / f.ha)} %`).join(", ")}.</p>`).join("") + leySev + quien + `<p class="hint">Las cifras de prensa y autoridades son de cada momento y pueden incluir otros focos del municipio.</p>`;
  const f2 = s => `${+s.slice(6)} ${MES[+s.slice(4, 6) - 1]}`;
  C.s2h = J.s2.antes.length ? `Antes: ${J.s2.antes.map(f2).join(", ")}. Después: ${J.s2.despues.map(f2).join(", ")}. Se usa la primera fecha sin nubes en cada punto.` : "Todo el Tolima a 60 m. Antes: la última fecha sin nubes previa al 10 de agosto. Después: la primera sin nubes desde el 12 de septiembre. Donde se mantiene la imagen de fondo, hubo nubes en todas las fechas."; ponS2("");
  const W = Object.values(J.ideam).filter(e => e.wn);
  $("#fte").innerHTML = `<p><b>Datos medidos</b></p><ul>
    <li><b>Focos VIIRS de 375 m</b> (${nf(J.viirs.length)} dentro del Tolima): satélites NOAA-20, NOAA-21 y Suomi-NPP, de <a href="https://firms.modaps.eosdis.nasa.gov/" target="_blank" rel="noopener">NASA FIRMS</a>.</li>
    <li><b>Energía del fuego</b>: ${J.sat === "goes16" ? "GOES-16" : "GOES-19"}, cada 10 minutos (${nf(J.goes_img)} imágenes), producto FDC de <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA</a>. Es la potencia que irradia el fuego, en megavatios. El rótulo de cada incendio muestra el promedio de 3 horas.</li>
    <li><b>Área y severidad</b>: diferencia del índice NBR entre imágenes Sentinel-2 (Copernicus) de antes y después, con los umbrales del USGS.</li>
    <li><b>Estaciones</b> del <a href="https://www.datos.gov.co" target="_blank" rel="noopener">IDEAM</a>. ${J.sismo ? "No hay datos publicados del Tolima entre el 1 y el 11 de agosto de 2026." : "Se usan Mesa de Pole y Valle de San Juan; otras estaciones tienen la hora desfasada en esos días y se excluyeron."}</li>
    <li><b>Relieve</b>: IGAC (5 a 10 m) donde existe, GEM-15 de Google (15 m) en el resto y Copernicus DEM GLO-30 (30 m) donde GEM-15 no tiene datos, a altura real. <b>Cobertura</b>: ESA WorldCover 2021.${J.lluvia ? " <b>Lluvia</b>: CHIRPS v2.0." : ""} <b>Fondo</b>: Esri World Imagery. <b>Veredas</b>: DANE. <b>Lugares</b>: OpenStreetMap.</li></ul>
    <p><b>Datos calculados con un modelo</b></p><ul>
    <li><b>Viento en el terreno</b>: <a href="https://research.fs.usda.gov/firelab/products/dataandtools/windninja" target="_blank" rel="noopener">WindNinja</a> 4.0, del Servicio Forestal de Estados Unidos, el programa que usan las brigadas de incendios. Toma el viento de ERA5 y lo ajusta al relieve, con las brisas de ladera del día y de la noche. ${Object.entries(J.viento).map(([k, v]) => `${k === "zona" ? "Alrededor de " + C.celda : "En todo el Tolima"}, malla de ${nf(v.malla)} m cada ${v.cada === 60 ? "hora" : v.cada / 60 + " horas"}`).join(". ")}. Entre dos cálculos se promedia. Las líneas corren en la dirección del modelo y más rápido donde hay más viento, aceleradas para que sean visibles.</li>
    ${W.length ? `<li><b>Comprobación con las estaciones</b> (velocidad promedio): ${W.map(e => `${esc(nom(e.n))}, medido ${nf(e.wn.med, 1)} km/h y modelo ${nf(e.wn.mod, 1)} km/h, con un error medio de ${nf(e.wn.err, 1)} km/h en ${nf(e.wn.n)} horas`).join("; ")}.</li>` : ""}
    <li>${C.dir ? `<b>Temperatura y humedad</b>: <a href="https://cds.climate.copernicus.eu/" target="_blank" rel="noopener">ERA5-Land</a> (ECMWF, Copernicus), por hora y cada 9 km. En cada celda es la altura promedio del terreno, por lo que una población de ladera puede estar más fría o más caliente. <b>En 2026 este modelo no reflejó la sequía y calculó temperaturas más bajas que las medidas por las estaciones del IDEAM</b>: el calor real pudo ser mayor. <b>Viento general</b>: ERA5, cada 28 km.</li><li><b>Cifras por municipio</b>: promedio de las celdas, cada una según la parte de su área que cae en el municipio.` : `<b>Temperatura, humedad y viento general</b>: <a href="https://cds.climate.copernicus.eu/" target="_blank" rel="noopener">ERA5</a> (ECMWF, Copernicus), por hora y cada 28 km.`}</li>
    ${SimClima.tiene.humo ? `<li><b>Humo</b>: imágenes de <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">GOES-19</a> (NOAA), bandas azul, roja e infrarroja cercana. El verde se calcula con las tres, porque el satélite no lo mide. Todas tienen el mismo ajuste de luz y contraste. El suelo despejado queda transparente: la página compara cada imagen con el valor más oscuro registrado a esa misma hora en los 33 días y conserva solo lo más claro. No separa el humo de las nubes, y lo muestra sobre el terreno, no a su altura real.</li>` : ""}
    ${SimClima.tiene.fwi ? `<li><b>FWI</b>: índice canadiense de peligro meteorológico de incendio, calculado por el ECMWF y publicado por <a href="https://gwis.jrc.ec.europa.eu/" target="_blank" rel="noopener">GWIS</a> (Copernicus), con sus clases y colores.</li>` : ""}</ul>
    <p><b>Datos estimados</b></p><ul>
    <li>La hora en que el fuego llegó a cada punto se calcula con los focos VIIRS más cercanos (método de Parks, 2014). VIIRS pasa pocas veces al día: entre una pasada y otra, el avance se reparte según la energía que midió GOES. No es un modelo de propagación.</li>
    <li>El color del terreno muestra las horas desde que llegó el fuego: naranja (recién), rojo ladrillo (medio día), café (un día) y vino tinto (tres días o más).</li>
    ${muchos ? "<li>Un incendio es un grupo de focos a menos de 1 km uno del otro. Los que están más lejos se cuentan aparte, aunque en las noticias tengan el mismo nombre. Cada uno lleva el nombre de la vereda donde está su centro.</li>" : "<li>Los focos bajo nubes o entre pasadas no se detectan.</li>"}</ul>
    <p>No se representan el humo ni las chispas, porque ninguna fuente oficial publica su forma en cada momento.</p>`;
  // satellite facts for the chronology come from the data itself
  const pk = f => f.frp.reduce((a, b) => b[1] > a[1] ? b : a), sat = J.sat === "goes16" ? "GOES-16" : "GOES-19";
  const A = C.bit.map(([q, x, f, u, soloDia, k]) => { const T = min(q); return {t:T, x, f, u, k, q:q.length <= 10 || soloDia ? dia(fecha(T)) : cuando(T)}; });
  if (!muchos) for (const b of A) if (b.t >= J.fin - 2) b.q = "23 y 24 sep";
  if (muchos) {
    for (const f of [...F].sort((a, b) => b.ha - a.ha).slice(0, 8)) A.push({t:f.primera, x:`Primer foco VIIRS en ${f.cfg.n} (${f.cfg.mun}). Termina con ${nf(f.ha)} ha.`, f:"VIIRS y Sentinel-2", q:cuando(f.primera)});
    const D = new Map(); for (const r of J.viirs) { const k = fecha(r[0]).toISOString().slice(0, 10); D.set(k, (D.get(k) || 0) + 1); }
    const [k, n] = [...D].sort((a, b) => b[1] - a[1])[0]; A.push({t:min(k), x:`El día con más focos del periodo: ${nf(n)} en el Tolima.`, f:"VIIRS (NASA FIRMS)", q:dia(fecha(min(k)))});
  } else for (const f of F) { const [x, v] = pk(f);
    A.push({t:f.primera, x:`Primer foco VIIRS en ${f.cfg.n}.`, f:"VIIRS (NASA FIRMS)", q:cuando(f.primera)}, {t:x, x:`Máxima energía en ${f.cfg.n}: ${nf(v)} MW.`, f:sat + " (NOAA)", q:cuando(x)}, {t:f.ultima, x:`Último foco VIIRS en ${f.cfg.n}. Área final: ${nf(f.ha)} ha.`, f:"VIIRS y Sentinel-2", q:cuando(f.ultima)}); }
  BIT = A.sort((a, b) => a.t - b.t);
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q)}</span><span>${b.k === "sismo" ? "〰️ " : ""}${esc(b.x)}</span></button><span class="src">${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a>` : `<span class="hint">${esc(b.f)}</span>`}</span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { ir(BIT[+b.dataset.i].t + 1); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
}

// ---------- map ----------
// pictures assembled before the map appears: the country, Tolima and the place of the fires
const LAMINAS = () => [[7, [-79, 0, -71, 8]], [10, [-76.2, 2.8, -74.4, 5.4], 6], [MOVIL() ? 12 : 13, C.zona, 9.5]];
function mapa(laminas, corte){
  const xs = ANI().flat().map(p => p[0]), ys = ANI().flat().map(p => p[1]), lim = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], g = .6, T = SimMapa.fuente(12), foto = {"raster-saturation":-.12};
  const [w, s, e, n] = J.s2.o, q = [[w, n], [e, n], [e, s], [w, s]];
  m = Memoria3D.crear({container:"map", style:{version:8, sources:{sat:{type:"raster", tiles:SimMapa.cuadros(suelto0), tileSize:256, maxzoom:17, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics"}, dem:T, som:T, borde:{type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"MultiLineString", coordinates:ANI()}}}},
    layers:[{id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":600, ...foto}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.24, "hillshade-shadow-color":"#1c2430"}},
      {id:"borde", type:"line", source:"borde", paint:{"line-color":"#fff", "line-width":["interpolate", ["linear"], ["zoom"], 7, 1.2, 12, 2.5], "line-opacity":.9}}], terrain:{source:"dem", exaggeration:1}},
    ...cuadro(C.guion ? VISTAS().find(v => v[0] === C.guion[0][1])[2] : C.todo), maxPitch:78, minZoom:6.6, maxZoom:16.5, maxBounds:[lim[0] - g, lim[1] - g, lim[2] + g, lim[3] + g], renderWorldCopies:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  const vestido = SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", pintura:foto});
  J.q = q; window.simInc = {m, ir, get t(){ return t; }, F, J, VI, viento, vientoLL, climaEn, get nT(){ return nT; }, pausa:() => reproducir(false)};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  for (const [x, la, lo, k] of C.lugares) if (!MOVIL() || k) etiqueta(x, lo, la, k || "");
  if (!muchosF()) for (const f of F) f.el = etiqueta(f.cfg.n, ...f.cfg.et, "f");
  const lejos = () => $("#map").classList.toggle("lejos", m.getZoom() < 10.2); m.on("zoom", lejos); lejos();
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  let em; m.on("moveend", () => { if (cine && play) return; clearTimeout(em); em = setTimeout(() => { dibC(); pintar(true); }, 200); });
  m.on("click", toque); m.on("rotate", () => $("#brujula").setAttribute("transform", `rotate(${(-m.getBearing()).toFixed(0)})`));
  return vestido.then(() => { m.addLayer(capaDatos); SimMapa.alCambiar(v => { mascara(v ? corte.p : ANI()); tocaGoes = -1; }); SimMapa.poner(suelto0); SimMapa.quieto(6000).then(() => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
const muchosF = () => F.length > 4;
function etiqueta(x, lo, la, k){ const el = document.createElement("div"); el.className = "lug " + k; el.textContent = x; SimMapa.marca(new maplibregl.Marker({element:el, anchor:k === "f" ? "top" : "bottom", opacityWhenCovered:.92}).setLngLat([lo, la]).addTo(m)); return el; }
// tap on the ground: what the data say there at this moment
function toque(e){
  const {lng, lat} = e.lngLat, c = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]); let g = null, d = 14, h = "";
  if (capas.viirs) for (const r of J.viirs) { if (r[0] > t || t - r[0] > 1440 || !SimMapa.visible(r[2], r[1])) continue; const p = m.project([r[2], r[1]]), q = Math.hypot(p.x - e.point.x, p.y - e.point.y); if (q < d) { d = q; g = r; } }
  if (!dentro(c.x, c.y)) return;
  if (g) h = `<p><b>Foco VIIRS</b>, ${cuando(g[0])}<br>Satélite ${{N20:"NOAA-20", N21:"NOAA-21", SNPP:"Suomi-NPP"}[g[4]]}, energía ${nf(g[3], 1)} MW<br>${nf(g[1], 4)}, ${nf(g[2], 4)}</p>`;
  const Mu = SimClima.munEn(lng, lat); if (Mu && SimClima.porMun) SimClima.elegir(Mu.n);
  const lluv = SimClima.mmEn(lng, lat, t), w = vientoLL(lng, lat, t), [T, H] = climaEn(lng, lat, t), z = m.queryTerrainElevation(e.lngLat), b = quemado(c.x * 2 * R - R, R - c.y * 2 * R), S = b && SEV[[.27, .44, .66].filter(x => b.d >= x).length].toLowerCase();
  h += `<table>${Mu ? `<tr><td>Municipio</td><td>${esc(Mu.n)}</td></tr>` : ""}<tr><td>Altura</td><td>${nf(z)} m</td></tr>${w ? `<tr><td>Viento en el terreno</td><td>${flecha(w.a - m.getBearing(), 12)} ${nf(w.v)} km/h desde el ${RUMBO((w.a + 540) % 360)}</td></tr>` : ""}<tr><td>Temperatura</td><td>${nf(T, 1)} °C</td></tr><tr><td>Humedad relativa</td><td>${nf(H)} %</td></tr>${lluv == null ? "" : `<tr><td>Lluvia del día</td><td>${nf(lluv, 1)} mm</td></tr>`}
    ${b ? `<tr><td>${b.a <= t ? "Se quemó" : "Se quemará"}</td><td>${cuando(b.a)} (estimado)</td></tr><tr><td>Severidad</td><td>${S}</td></tr><tr><td>Incendio</td><td>${esc(b.f.cfg.n)}, ${nf(b.f.ha)} ha</td></tr>` : ""}</table><p class="hint">${cuando(t)} Viento WindNinja; temperatura y humedad ${C.dir ? "ERA5-Land (9 km)" : "ERA5 (28 km)"}${lluv == null ? "" : "; lluvia CHIRPS (5,5 km)"}.</p>`;
  new maplibregl.Popup({maxWidth:"290px"}).setLngLat(g ? [g[2], g[1]] : e.lngLat).setHTML(h).addTo(m);
}

// ---------- time ----------
let ult = 0, hud = 0, ref = 0, bucleV = false;
// a device that cannot keep up draws the map with fewer pixels and fewer wind lines, instead of moving in jumps
let rit = 0, nr = 0, lentas = 0, dtS = 0;
function ritmo(d){ if (d > 400) return; rit += d; if (++nr < 75) return; const p = rit / nr; rit = nr = 0; if (p < (MOVIL() || !play ? 46 : 27)) { lentas = 0; return; } if (++lentas < 2) return; lentas = 0; const r = m.getPixelRatio(); if (r > 1) m.setPixelRatio(Math.max(1, r * .75)); else if (NV > 500) NV = Math.round(NV * .65); }
function pintar(todo){
  cielo(); cursor(); bitacora(); const a = performance.now(); if (capas.viento || todo) vientoListo();
  if (todo || a - hud > (MOVIL() ? 320 : 220)) { hud = a; tablero(); cursorC(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", cuando(t));
    if (J.sismo) { const s = min(SISMO.t), v = t >= s - 1 && t < s + 300; $("#inset").hidden = !v; $("#inset").classList.toggle("vivo", v && t < s + 90); } }
  m.triggerRepaint();
}
function ir(x){ t = clamp(x, 0, J.fin); pintar(true); if (CALMA) for (let i = 0; i < 12; i++) viento(.1); }
function reproducir(v){ if (v && t >= J.fin - 1) ir(0); play = v; ult = 0; $("#play").textContent = v ? "⏸ Pausa" : "▶ Reproducir"; if (!v) { $("#sub").classList.remove("on"); pintar(true); } andar(); }
// one loop for time and wind; the wind keeps moving while the time is paused
function andar(){ if (!bucleV && (play || (capas.viento && !CALMA))) { bucleV = true; requestAnimationFrame(paso); } }
function paso(a){
  if (document.hidden || !(play || (capas.viento && !CALMA))) { bucleV = false; return; } requestAnimationFrame(paso);
  if (ult && a - ult < (MOVIL() || !play ? 30 : 14)) return;   // phones, or only wind: about 30 frames per second
  if (ult) ritmo(a - ult); const dr = Math.min(.1, ult ? (a - ult) / 1000 : .016), dt = dtS = ult ? mez(dtS || dr, dr, .25) : dr; ult = a;   // evens out short and long frames
  if (!play) { viento(dt); m.triggerRepaint(); return; }
  // the minutes around the earthquake go slower, so it can be read
  const s = J.sismo ? min(SISMO.t) : -1e9, lento = t > s - 20 && t < s + 26 ? 18 / vel : 1; ref = mez(ref || 1, Math.min(1, lento), 1 - Math.exp(-dt * 6));
  t = Math.min(J.fin, t + dt * vel * ref); if (subT > 0 && (subT -= dt) <= 0) $("#sub").classList.remove("on");
  camara(dt); if (!CALMA) viento(dt); pintar(false); if (t >= J.fin) reproducir(false);
}

// Sentinel-2 pictures, downloaded only when asked for, and what each one shows
const S2 = {"":["Se muestra la imagen de fondo del mapa, en colores naturales."], antes:["Se muestra el terreno antes de los incendios.", "Antes del fuego"], despues:["Se muestra el terreno después de los incendios. Compare con «Antes»: las zonas que cambiaron de verde a rojizo o café oscuro son las quemadas.", "Después del fuego"]};
function ponS2(k){ capas.s2 = k; if (k && SimClima.capa) SimClima.poner(""); document.querySelectorAll("#s2 button").forEach(x => { x.classList.toggle("on", x.dataset.s === k); x.setAttribute("aria-pressed", x.dataset.s === k); });
  $("#s2x").textContent = S2[k][0]; $("#s2k").hidden = !k; $("#s2m").hidden = !k; if (k) $("#s2m").textContent = `🛰️ ${S2[k][1]} · satélite Sentinel-2`; $("#s2h").textContent = "Fechas de las fotos. " + C.s2h; if (!m) return;
  for (const q of ["antes", "despues"]) { if (k === q && !m.getSource(q)) { m.addSource(q, {type:"image", url:DIR + q + ".webp?v=3", coordinates:J.q}); m.addLayer({id:q, type:"raster", source:q, paint:{"raster-fade-duration":400}}, "som"); }
    if (m.getLayer(q)) m.setLayoutProperty(q, "visibility", k === q ? "visible" : "none"); } m.triggerRepaint(); }

// with the smoke on, the wind lines and the fire labels go off (they cover it) and come back afterwards
let tapan = null;
function despeja(v){ if (!!tapan === v) return; if (v) tapan = ["cViento", "cDatos"].filter(k => $("#" + k).checked); for (const k of tapan) { const c = $("#" + k); if (c.checked === v) { c.checked = !v; c.onchange(); } } if (!v) tapan = null; }

function controles(){
  $("#vel").innerHTML = [[20, "20 min / s"], [60, "1 hora / s"], [120, "2 horas / s"], [180, "3 horas / s"], [360, "6 horas / s"], [720, "12 horas / s"]].map(([v, n]) => `<option value="${v}"${v === vel ? " selected" : ""}>${n}</option>`).join("");
  $("#vel").onchange = e => vel = +e.target.value; $("#play").onclick = () => reproducir(!play); $("#cine").onclick = () => ponCine(!cine);
  $("#rango").max = J.fin; $("#rango").oninput = e => ir(+e.target.value);
  const g = $("#graf"), mv = e => { const r = g.getBoundingClientRect(); ir((e.clientX - r.left) / r.width * J.fin); };
  g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); mv(e); g.onpointermove = mv; }); for (const k of ["pointerup", "pointercancel"]) g.addEventListener(k, () => g.onpointermove = null);
  addEventListener("keydown", e => { if (e.code === "Space" && !/INPUT|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName)) { e.preventDefault(); reproducir(!play); } });
  const V = VISTAS(), vuela = (q, k) => { ponCine(false); marcarVista(k); m.flyTo({...cuadro(q), duration:CALMA ? 0 : 1800}); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  $("#vistas").innerHTML = V.map(([k, n]) => `<button type="button" data-v="${k}">${esc(n)}</button>`).join("");
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (b) vuela(V.find(v => v[0] === b.dataset.v)[2], b.dataset.v); };
  $("#side").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) vuela(F.find(f => f.id === b.dataset.f).cfg, b.dataset.f); });
  for (const [id, k] of [["cFuego", "fuego"], ["cViento", "viento"], ["cDatos", "datos"], ["cViirs", "viirs"], ["cGoes", "goes"], ["cEst", "est"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; tocaGoes = -1; $("#leyv").hidden = !capas.viento; pintar(true); andar(); }; }
  $("#humoP").hidden = !SimClima.tiene.humo; $("#verHumo").onclick = () => { SimClima.poner("humo"); vel = 20; $("#vel").value = "20"; $("#vistas button").click(); ir(min("2026-08-10T13:40")); reproducir(true); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  $("#s2").onclick = e => { const b = e.target.closest("button"); if (!b) return; ponS2(b.dataset.s); if (MOVIL() && capas.s2) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { dibT(); dibC(); }, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; andar(); });
}

(async () => {
  SimMapa.carga($("#carga")); SimMapa.relieve(DIR); const [laminas, corte] = [SimMapa.foto(LAMINAS()), fetch(DIR + "corte.json").then(r => r.json())];
  J = await fetch(DIR + "evento.json?v=3").then(r => { if (!r.ok) throw new Error("evento.json " + r.status); return r.json(); });
  T0 = Date.parse(J.t0 + ":00Z");   // local time of Colombia handled as if it were UTC
  J.lluvia = await fetch(DIR + "lluvia.json?v=2").then(r => r.ok ? r.json() : null).catch(() => null); J.sismo = EVID === "tolima-2026"; F = J.fuegos.sort((a, b) => a.primera - b.primera);
  const o = maplibregl.MercatorCoordinate.fromLngLat(C.todo.c); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits();
  await Promise.all([cargarFuegos(), SimClima.cargar({dir:DIR, completo:!!C.dir, png, fecha, dia, cuando, t:() => t, alPoner:k => { if (k && capas.s2) ponS2(""); despeja(k === "humo"); }, dia0:Date.parse(J.t0.slice(0, 10) + "T00:00Z"), desfase:+J.t0.slice(11, 13), ver:([w, s, e, n]) => { ponCine(false); marcarVista(null); m.fitBounds([[w, s], [e, n]], {padding:60, maxZoom:11.5, pitch:MOVIL() ? 30 : 42, bearing:0, duration:CALMA ? 0 : 1600}); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); }})]); mascara(ANI());
  $("#centro").hidden = !!C.dir;
  const S = new Map(); for (const f of F) for (const [x, v] of f.frp) S.set(x, (S.get(x) || 0) + v); J.frpT = [...S].sort((a, b) => a[0] - b[0]);
  J.pasos = J.viirs.map(r => Math.round(r[0] / 15) * 15);   // VIIRS passes with fire, for the dots of the time bar
  $("#amb").textContent = F.length > 4 ? " en el Tolima" : ""; textos(); antes(); controles(); if (J.sismo) insetSismo();
  await mapa(await laminas, SimMapa.corte(await corte)); SimClima.iniciar(m); dibT(); dibC(); ir(clamp(+params.get("t") || 0, 0, J.fin));
  SimMapa.botones({ev:EVID, titulo:C.titulo, en:$("#tl .row"), estado:() => ({t}), alQuitar:() => { ponCine(false); marcarVista(null); }});
  await SimMapa.quieto(); $("#carga").classList.add("fin"); andar(); SimMapa.adelantar(VISTAS().slice(0, 6).map(v => cuadro(v[2])));
  if (!params.has("t") && !CALMA && !play && t === 0) reproducir(true);
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
