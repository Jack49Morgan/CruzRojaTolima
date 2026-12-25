/* 🌧️ Visor de lluvia 3D (visor-lluvia.html, Jack 2026-12-25): the rain of the last 24 hours and the forecast over the Tolima, in 2D and 3D.
   One MapLibre map for both: 2D = flat and north up; 3D = relief at true height, opened without its surroundings (simulacion-mapa.js).
     Últimas 24 horas · NOAA's GOES-19 products every 10 minutes (goes-productos.js, branch goes-datos), the IDEAM stations (branch datos-estaciones)
     Pronóstico       · IDEAM's WRF model hour by hour, cell by cell (lluvia-ideam.json, tools/horas_ideam.py, branch datos-pronosticos), IDEAM's
                        official 24 h map, and Open-Meteo at the chosen point
   Only published data (Jack's rule). The one thing calculated is a sum: rain of a period = Σ (mm/h of each image) × 10 minutes. Missing images are
   counted and said, never filled in. Against NOAA's own files (25-12-2026, 144 images) the sum of these saved copies differs by at most 0,23 mm. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const mmT = v => v == null || !isFinite(v) ? "sin dato" : v < .05 ? "0 mm" : v < 1 && v < .95 ? `${num(v, 1)} mm` : `${num(v, v < 9.95 ? 1 : 0)} mm`;
const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem("satTolima.visor." + k); localStorage.setItem("satTolima.visor." + k, v); } catch { return null; } };
const RAMA = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/", MIN10 = 6e5, H = 36e5;
const LIGERO = navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const VACIO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
// Colombia time, day first
const p2 = n => String(n).padStart(2, "0"), SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], bo = ms => new Date(ms - 5 * H);
const hora = ms => { const d = bo(ms); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; }, dia = ms => { const d = bo(ms); return `${SEM[d.getUTCDay()]} ${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}`; };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// ---------- colour scales ----------
const ACUM = [[.5, "#c9e0f4", "0,5 a 2"], [2, "#93c0e6", "2 a 5"], [5, "#5a9bd6", "5 a 10"], [10, "#2f74bb", "10 a 20"], [20, "#1b4f96", "20 a 40"], [40, "#55409c", "40 a 70"], [70, "#8a3a9e", "70 a 100"], [100, "#b73c95", "100 o más"]];
const HORA_ = [[.1, "#a9cdf5", "0,1 a 0,5"], ...GoesProd.P.tasa.bins.map(b => [b.min, b.color, b.t])];
const EST = [[0, "#ffffff", "0"], [.1, "#bcd7f0", "hasta 10"], [10, "#6fa8dc", "10 a 30"], [30, "#2a63b0", "30 a 50"], [50, "#0b2a5b", "más de 50"]];   // the tablero's station colours
const colorEst = v => EST.filter(c => v >= c[0]).at(-1)[1];
const IDEAM = [[.1, "#00ffff", "0,1 a 1"], [1, "#00dbff", "1 a 2"], [2, "#0092ff", "2 a 4"], [4, "#0000ff", "4 a 6"], [6, "#00ff00", "6 a 8"], [8, "#00db00", "8 a 10"], [10, "#009200", "10 a 15"], [15, "#ffff00", "15 a 20"], [20, "#ff9200", "20 a 30"], [30, "#ff6d00", "30 a 40"], [40, "#ff0000", "40 a 60"], [60, "#ff2400", "60 a 80"], [80, "#b60000", "80 a 100"], [100, "#6d49db", "más de 100"]];
// band 13, the tablero's colours; warmer than 0 °C (ground, low cloud) is left unpainted
const IR = [[-95, "#cc4cad"], [-85, "#e6e6e6"], [-78, "#666666"], [-70.01, "#1a0000"], [-70, "#990000"], [-64, "#ff1a00"], [-57, "#ff8000"], [-50.01, "#ffe600"], [-50, "#e6ff00"], [-41, "#1aff00"], [-32.01, "#00803a"], [-32, "#000073"], [-26, "#0073b2"], [-20.01, "#00f2f8"], [-20, "#bbbbbb"], [0, "#8a8a8a"]].map(([t, c]) => [t, rgb(c)]);
const colorIR = k => { const t = k - 273.15; if (!(t < 0)) return null; if (t <= IR[0][0]) return [...IR[0][1], 255];
  for (let i = 1; i < IR.length; i++) if (t <= IR[i][0]) { const [a, x] = IR[i - 1], [b, y] = IR[i], f = (t - a) / (b - a); return [...x.map((v, j) => Math.round(v + (y[j] - v) * f)), t > -20 ? Math.round(230 * Math.min(1, -t / 20)) : 255]; } return null; };
const porClases = cl => { const c = cl.map(([m, h]) => [m, [...rgb(h), 255]]); return v => { let o = null; for (const [m, q] of c) if (v >= m) o = q; return o; }; };
const ley = cl => `<div class="ley">${cl.map(c => `<span><i style="background:${c[1]}"></i>${c[2]}</span>`).join("")}</div>`;
const leyProd = k => { const d = GoesProd.P[k]; return d.wv ? `<div class="ley"><span><i style="background:#003c82"></i><i style="background:#f5f5f5"></i>húmedo o nubes altas</span><span><i style="background:#d77828"></i>aire seco</span></div>`
  : ley((d.bins || d.cats.map(([, c, t]) => ({color:c, t}))).map(b => [0, b.color, b.t])); };

// ---------- layers. g group · s "pas" or "pro" (only in that period) · d3 only in 3D · i text of the ⓘ ----------
const F_GOES = `<a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA GOES-19 en AWS</a>`, F_RR = `<a href="https://registry.opendata.aws/noaa-ghe/" target="_blank" rel="noopener">NOAA Enterprise Rain Rate en AWS</a>`;
const DUDA = `<p>El satélite no mide la lluvia: NOAA la estima, sobre todo por lo fría que está la cima de las nubes. Puede fallar o correrse unos kilómetros, sobre todo en la montaña y con nubes bajas. Compárela con las estaciones. Sola no sirve para dar una alerta.</p>`;
const deNoaa = (k, extra = "") => `<p>${GoesProd.P[k].txt}</p>${extra}<p>Se muestra como la publica NOAA, pasada a una cuadrícula de 2 km. Llega unos 15 a 25 minutos después.</p><p>Fuente: ${F_GOES}, producto ${GoesProd.P[k].prod}.</p>`;
const CAPAS = [
  {k:"acum", g:"Lluvia", s:"pas", on:1, n:"Lluvia acumulada por satélite", ley:() => ley(ACUM) + `<div>mm en el periodo</div>`,
    i:`<p>Cuánta lluvia suma el satélite en cada punto durante las horas que usted elija, hasta la hora de la barra.</p><p><b>Cómo se calcula.</b> NOAA publica cada 10 minutos qué tan fuerte llueve, en mm por hora. El SAT toma cada imagen, la multiplica por los 10 minutos que representa y suma todas las del periodo. En 24 horas son 144 imágenes. NOAA no publica esta suma: la hace el SAT con sus datos.</p><p>Si faltan imágenes no se rellenan: se dice cuántas faltan, y el total real puede ser mayor.</p>${DUDA}<p>Fuente: ${F_RR}, producto ABI-L2-FLDK-RRQPE-AWIPS, píxel de 2 km.</p>`},
  {k:"tasa", g:"Lluvia", s:"pas", n:"Lluvia por satélite cada 10 minutos", ley:() => leyProd("tasa") + `<div>mm por hora</div>`,
    i:`<p>Qué tan fuerte llueve en cada punto a la hora de la barra, en mm por hora. Sin color: menos de 0,5 mm/h.</p>${DUDA}<p>Fuente: ${F_RR}, producto ABI-L2-FLDK-RRQPE-AWIPS, píxel de 2 km, cada 10 minutos.</p>`},
  {k:"est", g:"Lluvia", s:"pas", on:1, n:"Estaciones del IDEAM, 24 horas", ley:() => ley(EST) + `<div>mm medidos</div>`,
    i:`<p>Lluvia <b>medida</b> en el suelo por las estaciones automáticas del IDEAM en sus últimas 24 horas. Es el dato para comprobar lo que estima el satélite.</p><p>Siempre muestra las 24 horas más recientes, aunque mueva la barra de tiempo. El IDEAM publica con una o varias horas de retraso; las estaciones con más de 6 horas sin datos no se dibujan.</p><p>En 3D cada estación es un pluviómetro: el agua sube a la misma escala en todos, con una raya cada 25 mm. Vacío quiere decir sin lluvia.</p><p>Fuente: IDEAM, datos.gov.co, con copia del SAT cada 10 minutos.</p>`},
  {k:"imerg", g:"Lluvia", s:"pas", tes:["IMERG_Precipitation_Rate_30min", "GoogleMapsCompatible_Level6", 6], n:"Lluvia de varios satélites, NASA IMERG", ley:() => `<div>mm por hora, colores de la NASA: azul y verde poca, amarillo y rojo mucha</div>`,
    i:`<p>Estimación de lluvia de la NASA que combina todos los satélites de la misión GPM, cada 30 minutos y con píxel de unos 10 km. Es la versión temprana y llega 5 o 6 horas tarde: para las horas más recientes se deja la última imagen que haya, y se dice de qué hora es.</p><p>Fuente: <a href="https://gpm.nasa.gov/data/imerg" target="_blank" rel="noopener">NASA IMERG</a>, imágenes de NASA GIBS.</p>`},
  {k:"nubes", g:"Nubes y tormentas", s:"pas", on:1, d3:1, n:"☁️ Nubes en 3D",
    i:`<p>La cima de las nubes a la altura que mide NOAA, sobre el relieve.</p><p><b>Real:</b> dónde hay nubes, la altura de su cima (producto ACHA, píxel de 2 km) y su temperatura (banda 13), cada 10 minutos.</p><p><b>Dibujo:</b> la textura, los bordes y el espesor. El satélite no mide la base ni el interior, y las nubes altas tapan las bajas.</p><p>Con «Altura» puede exagerarlas para verlas mejor. El relieve siempre está a escala real.</p><p>Fuente: ${F_GOES}, productos ABI-L2-ACHA2KMF y ABI-L2-CMIPF.</p>`},
  {k:"gotas", g:"Nubes y tormentas", s:"pas", on:1, d3:1, n:"🌧️ Lluvia bajo las nubes", ley:() => ley(Gotas3D.CLASES) + `<div>mm por hora. Más gotas, más lluvia</div>`,
    i:`<p>Gotas que caen donde NOAA estima lluvia de 0,5 mm/h o más. Se prende y se apaga aparte de las nubes.</p><p><b>Real:</b> dónde llueve, qué tan fuerte y a qué hora, según la estimación de NOAA.</p><p><b>Dibujo:</b> las gotas, su velocidad, su inclinación y el tramo desde la nube hasta el suelo.</p>${DUDA}<p>Fuente: ${F_RR}, píxel de 2 km.</p>`},
  {k:"ir", g:"Nubes y tormentas", s:"pas", n:"Infrarrojo, temperatura de las nubes", ley:() => `<div class="ley"><span><i style="background:linear-gradient(90deg,#8a8a8a00,#bbb)"></i>0 a −20 °C</span><span><i style="background:linear-gradient(90deg,#00f2f8,#000073)"></i>−20 a −32</span><span><i style="background:linear-gradient(90deg,#00803a,#e6ff00)"></i>−32 a −50</span><span><i style="background:linear-gradient(90deg,#ffe600,#900)"></i>−50 a −70</span><span><i style="background:linear-gradient(90deg,#1a0000,#e6e6e6)"></i>menos de −70</span></div>`,
    i:`<p>Temperatura de lo que ve el satélite desde arriba (banda 13, 10,3 µm). Lo que está a más de 0 °C, que suele ser el suelo o nubes bajas, no se pinta.</p><p><b>¿Puede llover?</b> Los topes más fríos que unos −50 °C (amarillo, naranja y rojo) suelen ser nubes de tormenta, que pueden dar aguaceros fuertes, rayos y granizo. Los más tibios rara vez dan lluvia fuerte. El satélite mide la temperatura del tope, no la lluvia.</p><p>Fuente: ${F_GOES}, producto ABI-L2-CMIPF banda 13, píxel de 2 km.</p>`},
  {k:"rayos", g:"Nubes y tormentas", s:"pas", n:"⚡ Rayos, 30 minutos", ley:() => `<div class="ley"><span><i style="background:#ffd21f"></i>rayo; más tenue, más antiguo</span></div>`, i:deNoaa("rayos", "<p>Incluye rayos dentro de las nubes y rayos a tierra, sin distinguirlos.</p>").replace("pasada a una cuadrícula de 2 km", "cada destello en su punto")},
  {k:"geo", g:"Nubes y tormentas", s:"pas", tes:["GOES-East_ABI_GeoColor", "GoogleMapsCompatible_Level7", 7], n:"GeoColor, como se ve desde el espacio",
    i:`<p>De día, las nubes casi como se ven a simple vista. De noche, infrarrojo: nubes altas en blanco y las luces de las ciudades, que son una imagen fija de otros años.</p><p>Fuente: NOAA GOES-19, imágenes de <a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noopener">NASA GIBS</a>, cada 10 minutos.</p>`},
  ...["ht", "ph", "tpw", "w8", "w9", "w10", "cape", "li", "lst"].map(k => ({k, g:"Estado del aire", s:"pas", prod:k, n:GoesProd.P[k].n, ley:() => leyProd(k) + (GoesProd.P[k].u ? `<div>${GoesProd.P[k].u}</div>` : ""), i:deNoaa(k)})),
  {k:"wrf", g:"Lluvia pronosticada", s:"pro", on:1, n:"Hora por hora, modelo del IDEAM", ley:() => ley(HORA_) + `<div>mm en esa hora</div>`,
    i:`<p>Lluvia que pronostica el modelo WRF del IDEAM para la hora de la barra, en cuadros de unos 10 km. Se muestra cada cuadro como sale del modelo, sin suavizar.</p><p>Es la salida de un modelo, no el pronóstico oficial ni una alerta. Acierta más en si va a llover en la zona que en el sitio y la hora exactos, y más en las primeras 24 horas que en el tercer día.</p><p>Fuente: <a href="https://bart.ideam.gov.co/wrfideam/new_modelo/WRF00COLOMBIA/tif/" target="_blank" rel="noopener">IDEAM, WRF 10 km</a>, una corrida al día.</p>`},
  {k:"wrfac", g:"Lluvia pronosticada", s:"pro", n:"Total de las próximas horas, modelo del IDEAM", ley:() => ley(ACUM) + `<div>mm desde ahora</div>`,
    i:`<p>Suma de las horas del modelo WRF del IDEAM desde ahora hasta el plazo que elija. No cambia con la barra de tiempo.</p><p>Es la salida de un modelo, no el pronóstico oficial ni una alerta.</p><p>Fuente: <a href="https://bart.ideam.gov.co/wrfideam/new_modelo/WRF00COLOMBIA/tif/" target="_blank" rel="noopener">IDEAM, WRF 10 km</a>.</p>`},
  {k:"idf", g:"Lluvia pronosticada", s:"pro", n:"Mapa oficial del IDEAM, 24 horas", ley:() => ley(IDEAM) + `<div>mm de 07:00 a 06:00</div>`,
    i:`<p>El mapa de lluvia de 24 horas que edita cada día el meteorólogo de turno del IDEAM. Vale de las 07:00 del día en que se publica a las 06:00 del siguiente, y suele salir hacia el mediodía.</p><p>No cambia con la barra de tiempo.</p><p>Fuente: <a href="https://www.ideam.gov.co/nuestra-entidad/servicio-de-pronosticos-y-alertas" target="_blank" rel="noopener">IDEAM, Oficina de Pronósticos y Alertas</a>.</p>`},
  {k:"dep", g:"Fronteras administrativas", on:1, n:"Departamento", i:`<p>Límite del departamento del Tolima.</p><p>Fuente: DANE.</p>`},
  {k:"mun", g:"Fronteras administrativas", on:1, n:"Municipios", i:`<p>Los 47 municipios del Tolima. Sobre el satélite también se escriben sus nombres.</p><p>Fuente: DANE.</p>`},
  {k:"ver", g:"Fronteras administrativas", n:"Veredas", i:`<p>Las 1.975 veredas del Tolima. Se dibujan al acercarse. Al tocar el mapa sale el nombre de la vereda.</p><p>Fuente: DANE, CRVeredas 2024.</p>`},
  {k:"cuencas", g:"Agua", n:"Cuencas, ríos y quebradas", i:`<p>Cuencas con plan de manejo (POMCA), sus ríos y sus quebradas. Al acercarse salen más quebradas; tóquelas para ver el nombre. El botón que aparece en el mapa prende y apaga cada cuenca.</p><p>Fuente: Cortolima.</p>`}];
const CP = Object.fromEntries(CAPAS.map(c => [c.k, c]));

// ---------- state ----------
let on = {}; try { on = JSON.parse(LS("capas") || "{}"); } catch {}
for (const c of CAPAS) on[c.k] ??= !!c.on;
const S = {modo:"pas", d3:LS("vista") !== "2", cut:true, base:["igact", "igach", "igacs", "osm"].includes(LS("base")) ? LS("base") : "igact", hAc:24, hPr:24, op:.75, ex:1, nop:.35, ncol:"ir", vel:+LS("vel") || 4, t:null, vivo:true, hp:0, pt:null};
const act = k => on[k] && (!CP[k].s || CP[k].s === S.modo) && (!CP[k].d3 || S.d3);
let m = null, lim = null, idx = null, W = null, est = null, sumas = null, play = 0, turno = 0, n3 = null, g3 = null, pluv = null, cuen = null, pin = null, marcas = [], celMun = null, fueraM = null, igac = false;

// ---------- geometry ----------
const enAnillo = (x, y, r) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; };
const polis = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates, enGeo = (x, y, g) => polis(g).some(p => enAnillo(x, y, p[0]) && !p.slice(1).some(h => enAnillo(x, y, h)));
const enTol = (x, y) => enGeo(x, y, lim.dep), munEn = (x, y) => lim.mun.findIndex(q => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && enGeo(x, y, q.g));
const linea = s => { const o = []; let i = 0, x = 0, y = 0; const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += nx(); x += nx(); o.push([x / 1e4, y / 1e4]); } return o; };
let VER = null; const veredas = () => VER ||= lim.v.map(v => ({m:{"San Sebastián de Mariquita":"Mariquita", "Armero":"Armero (Guayabal)"}[lim.vm[v[0]]] || lim.vm[v[0]], n:v[1], g:{type:"MultiPolygon", coordinates:v[2].map(p => p.map(linea))}}));
function simple(r, e){ if (r.length < 4) return r; let k = 0, mx = 0; const [a, b] = [r[0], r.at(-1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); for (let i = 1; i < r.length - 1; i++) { const d = l ? Math.abs((r[i][0] - a[0]) * dy - (r[i][1] - a[1]) * dx) / l : Math.hypot(r[i][0] - a[0], r[i][1] - a[1]); if (d > mx) { mx = d; k = i; } } return mx > e ? [...simple(r.slice(0, k + 1), e).slice(0, -1), ...simple(r.slice(k), e)] : [a, b]; }

// ---------- rain sums of the GOES images ----------
const cuadros = () => idx?.frames || [], cual = () => { const f = cuadros(); if (!f.length) return -1; if (!S.vivo) { const i = f.findIndex(x => x.t === S.t); if (i >= 0) return i; } let i = f.length - 1; while (i > 0 && f.length - i < 7 && !f[i].p.includes("rr2")) i--; return i; };
// running totals: s[i] = mm up to image i, v[i] = images with a value in each cell. Any period is the difference of two of them
async function sumar(I, dice){
  const fs = I.frames, n = I.nx * I.ny, s = [], v = [], hay = []; let q = 0; const cola = fs.map((_, i) => i);
  await Promise.all(Array.from({length:LIGERO ? 6 : 12}, async () => { for (let i; (i = cola.shift()) !== undefined;) { await GoesProd.field(I, fs[i].t, "rr2"); dice?.(++q / fs.length); } }));
  for (let i = 0; i < fs.length; i++) { const f = await GoesProd.field(I, fs[i].t, "rr2"), a = new Float32Array(n), b = new Uint16Array(n); if (i) { a.set(s[i - 1]); b.set(v[i - 1]); } if (f) for (let c = 0; c < n; c++) if (f[c] >= 0) { a[c] += f[c] / 6; b[c]++; } s.push(a); v.push(b); hay.push(!!f); }
  return {fs, s, v, hay}; }
// rain of the h hours up to image i → {c: cell → mm, hay, faltan (images), desde}; the copy keeps 24 h, so earlier moments have less behind them
function periodo(h, i = cual()){
  if (!sumas || i < 0) return null; const {fs, s, v, hay} = sumas, fin = fs[i].ms; let j = i; while (j >= 0 && fs[j].ms > fin - h * H + 1) j--;
  const pide = h * 6; let n = 0; for (let k = j + 1; k <= i; k++) n += hay[k];
  const antes = Math.max(0, Math.round((fs[0].ms - (fin - h * H + MIN10)) / MIN10)), tot = pide - antes;   // images before the first of the copy are not missing: the period is shorter
  return {c:k => { const q = v[i][k] - (j >= 0 ? v[j][k] : 0); return q * 2 < tot ? NaN : s[i][k] - (j >= 0 ? s[j][k] : 0); }, hay:n, faltan:Math.max(0, tot - n), horas:tot / 6, corto:antes > 0, desde:Math.max(fin - h * H, fs[0].ms - MIN10), hasta:fin}; }

// ---------- IDEAM's hourly model ----------
async function leerWrf(){ const r = await fetch(RAMA + "datos-pronosticos/lluvia-ideam.json", {cache:"no-cache"}); if (!r.ok) throw new Error("" + r.status);
  const d = await r.json(), b = Uint8Array.from(atob(d.d), c => c.charCodeAt(0)); W = {...d, d:new Uint16Array(b.buffer), t0:d.t0 * 1000}; return W; }
const wrfH = () => Math.max(0, Math.floor((Date.now() - W.t0) / H)), wrfN = () => W ? Math.max(0, Math.min(72, W.horas - wrfH())) : 0;   // first hour shown: the one under way
const wrfCel = (la, lo) => { const j = W.lon.findIndex((x, i) => lo >= x && lo < W.lon[i + 1]), i = W.lat.findIndex((y, q) => la <= y && la > W.lat[q + 1]); return i < 0 || j < 0 ? -1 : i * W.nx + j; };
const wrfV = (h, c) => { const v = W.d[h * W.nx * W.ny + c]; return v === 65535 || v === undefined ? NaN : v / 10; };
const wrfS = (c, n) => { let s = 0; const a = wrfH(); if (a + n > W.horas) return NaN; for (let h = a; h < a + n; h++) s += wrfV(h, c); return s; };

// ---------- pictures ----------
function lienzo(nx, ny, val, color){ const c = document.createElement("canvas"); c.width = nx; c.height = ny; const g = c.getContext("2d"), q = g.createImageData(nx, ny); for (let i = 0; i < nx * ny; i++) { const o = color(val(i)); if (o) q.data.set(o, i * 4); } g.putImageData(q, 0, 0); return c; }
const blob = c => new Promise(ok => c.toBlob(b => ok(URL.createObjectURL(b))));
const HECHAS = new Map(), MAXH = LIGERO ? 60 : 320;   // painted pictures, so a replay does not paint them again
async function pintada(k, haz){ if (HECHAS.has(k)) return HECHAS.get(k); const c = await haz(); if (!c) return null; const u = await blob(c); HECHAS.set(k, u); while (HECHAS.size > MAXH) { const [a, b] = HECHAS.entries().next().value; HECHAS.delete(a); setTimeout(() => URL.revokeObjectURL(b), 4000); } return u; }
const caja = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];
const PONE = {};
function poner(k, url, co){ const id = "i-" + k; if (!m.getLayer(id)) return; if (!url) { m.setLayoutProperty(id, "visibility", "none"); PONE[k] = null; return; }
  if (PONE[k] !== url) { PONE[k] = url; m.getSource(id).updateImage({url, coordinates:co}); } m.setPaintProperty(id, "raster-opacity", S.op); m.setLayoutProperty(id, "visibility", "visible"); }

// NASA pictures: the new one is laid over the old one, which goes when the new has arrived
const TES = {}, TOPE = {};
const tope = c => TOPE[c.k] ||= fetch(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${c.tes[0]}/default/${c.tes[1]}/all/${new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10)}--${new Date(Date.now() + 864e5).toISOString().slice(0, 10)}.xml`).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(x => { const u = ((x.match(/<Domain>([^<]*)<\/Domain>/) || [])[1] || "").split(",").pop().split("/"), t = Date.parse(u[1] || u[0]); if (!t) throw new Error("sin fechas"); setTimeout(() => delete TOPE[c.k], 3e5); return t; }).catch(e => { setTimeout(() => delete TOPE[c.k], 3e4); throw e; });
async function teselas(c, ms, yo){
  const st = TES[c.k] ||= {n:0, id:null, t:null}, fuera = id => { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); };
  if (!act(c.k) || ms == null) { if (st.id) fuera(st.id); if (st.va) fuera(st.va); st.id = st.va = st.t = null; return; }
  const paso = c.k === "imerg" ? 18e5 : MIN10; let t; try { t = Math.floor(Math.min(ms, await tope(c)) / paso) * paso; } catch { notas[c.k] = `<span class="mal">La NASA no respondió. Se intenta de nuevo en un momento.</span>`; return; }
  if (yo !== turno) return; notas[c.k] = `Imagen de las ${hora(t)} del ${dia(t)}.`;
  if (st.t === t) { m.setPaintProperty(st.va || st.id, "raster-opacity", S.op); return; }
  if (st.va) fuera(st.va); st.t = t; const id = st.va = `t-${c.k}-${++st.n}`;
  m.addSource(id, {type:"raster", tiles:[`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${c.tes[0]}/default/${new Date(t).toISOString().slice(0, 19)}Z/${c.tes[1]}/{z}/{y}/{x}.png`], tileSize:256, maxzoom:c.tes[2], attribution:"NASA GIBS"});
  m.addLayer({id, type:"raster", source:id, paint:{"raster-opacity":S.op, "raster-fade-duration":0}}, "i-ir");
  await Promise.race([new Promise(ok => { const f = e => { if (e.sourceId === id && m.getSource(id) && m.isSourceLoaded(id)) { m.off("sourcedata", f); ok(); } }; m.on("sourcedata", f); }), new Promise(ok => setTimeout(ok, 5000))]);
  if (st.va === id) { if (st.id) fuera(st.id); st.id = id; st.va = null; }
}
// IDEAM's official map of the day
let OFI = null; const IDF = "https://visualizador.ideam.gov.co/gisserver/rest/services/StoryMaps_IDA/Pronostico_24_horas/MapServer";
const oficial = () => OFI ||= (async () => {
  const j = await (await fetch("https://visualizador.ideam.gov.co/portal/sharing/rest/search?f=json&num=20&q=Pronostico_24_horas")).json(), it = (j.results || []).filter(x => (x.url || "").toLowerCase() === IDF.toLowerCase()).sort((a, b) => b.modified - a.modified)[0];
  if (!it) throw new Error("sin fecha"); const B = [-76.35, 2.65, -74.25, 5.55], mx = l => l * 20037508.34 / 180, my = l => Math.log(Math.tan((90 + l) * Math.PI / 360)) * 20037508.34 / Math.PI, b = [mx(B[0]), my(B[1]), mx(B[2]), my(B[3])];
  const r = await fetch(`${IDF}/export?` + new URLSearchParams({bbox:b.join(","), bboxSR:"3857", imageSR:"3857", size:`560,${Math.round(560 * (b[3] - b[1]) / (b[2] - b[0]))}`, format:"png32", transparent:"true", layers:"show:6", dpi:"96", f:"image", _:String(it.modified)})); if (!r.ok) throw new Error(r.status);
  const d = bo(it.modified), de = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12); setTimeout(() => OFI = null, 18e5); return {url:URL.createObjectURL(await r.blob()), co:caja(B), de, a:de + 23 * H}; })().catch(e => { setTimeout(() => OFI = null, 6e4); throw e; });
const oficialPunto = async (la, lo) => { const j = await (await fetch(`${IDF}/identify?` + new URLSearchParams({f:"json", geometry:`${lo},${la}`, geometryType:"esriGeometryPoint", sr:"4326", layers:"all:6", tolerance:"0", mapExtent:`${lo - .05},${la - .05},${lo + .05},${la + .05}`, imageDisplay:"100,100,96", returnGeometry:"false"}))).json();
  const a = j.results?.[0]?.attributes, v = a ? parseFloat(String(a["Classify.Pixel Value"] ?? a["Pixel Value"]).replace(",", ".")) : NaN; if (!isFinite(v)) throw new Error("sin dato"); return v; };

// ---------- drawing everything for the chosen moment ----------
const notas = {}, aviso = (t, exa) => { const a = $("#aviso"); a.hidden = !t; a.innerHTML = t || ""; a.classList.toggle("exa", !!exa); };
// the same images with nothing outside the Tolima, for the clouds and the drops when the surroundings are off
let REC = null;
function indice(){ if (!S.cut) return idx; if (REC?.de === idx) return REC;
  fueraM ||= Uint8Array.from({length:idx.nx * idx.ny}, (_, i) => +!enTol(idx.bbox[0] + (i % idx.nx + .5) * idx.step, idx.bbox[3] - (Math.floor(i / idx.nx) + .5) * idx.step));
  const de = idx; return REC = {...idx, de, frames:idx.frames.map(f => ({...f, t:f.t + "r"})), cache:{size:0, has:() => true, set(){}, get:async k => { const [t, p] = k.split("/"), f = await GoesProd.field(de, t.slice(0, -1), p); return f && f.map((v, i) => fueraM[i] ? NaN : v); }}}; }
async function pintar(){
  if (!m || !idx && S.modo === "pas") { relojes(); return; }
  const yo = ++turno, i = cual(), f = cuadros()[i], pas = S.modo === "pas", tr = [];
  relojes(); const val = f && idx, B = idx && caja(idx.bbox);
  const goes = (k, campo, haz) => tr.push((async () => { if (!act(k) || !val) return poner(k);
    const d = await campo(); if (yo !== turno) return; if (!d) { notas[k] = `<span class="mal">NOAA no tiene este dato en esta imagen${/^(tpw|cape|li|lst)$/.test(k) ? ": solo lo calcula sin nubes" : ""}.</span>`; return poner(k); }
    delete notas[k]; const u = await pintada(k + f.t, () => haz(d)); if (yo === turno) poner(k, u, B); })());
  goes("tasa", () => GoesProd.field(idx, f.t, "rr2"), d => GoesProd.lienzo(idx, "tasa", d, true));
  goes("ir", () => GoesProd.field(idx, f.t, "tb"), d => lienzo(idx.nx, idx.ny, c => d[c], colorIR));
  for (const c of CAPAS) if (c.prod) goes(c.k, () => GoesProd.productField(idx, f.t, c.prod), d => GoesProd.lienzo(idx, c.prod, d, true));
  tr.push((async () => { const p = act("acum") && periodo(S.hAc, i); if (!p) return poner("acum");
    const u = await pintada(`acum${S.hAc}|${f.t}|${p.hay}`, () => lienzo(idx.nx, idx.ny, p.c, porClases(ACUM))); if (yo === turno) poner("acum", u, B); })());
  for (const c of CAPAS) if (c.tes) tr.push(teselas(c, pas && f ? f.ms : null, yo));
  m.getSource("rayos").setData({type:"FeatureCollection", features:act("rayos") && f ? idx.frames.filter(q => q.ms <= f.ms && q.ms > f.ms - 18e5 && q.r).flatMap(q => q.r.filter(([a, b]) => !S.cut || enTol(b, a)).map(([a, b]) => ({type:"Feature", properties:{o:1 - .6 * (f.ms - q.ms) / 18e5}, geometry:{type:"Point", coordinates:[b, a]}}))) : []});
  tr.push(nubes3(yo, i));
  // forecast
  const cw = W && caja([W.lon[0], W.lat.at(-1), W.lon.at(-1), W.lat[0]]), h = W && wrfH() + S.hp;
  tr.push((async () => { if (!act("wrf") || !W || h >= W.horas) return poner("wrf"); const u = await pintada(`wrf${W.corrida}|${h}`, () => lienzo(W.nx, W.ny, c => wrfV(h, c), porClases(HORA_))); if (yo === turno) poner("wrf", u, cw); })());
  tr.push((async () => { if (!act("wrfac") || !W) return poner("wrfac"); const u = await pintada(`wac${W.corrida}|${wrfH()}|${S.hPr}`, () => lienzo(W.nx, W.ny, c => wrfS(c, S.hPr), porClases(ACUM))); if (yo === turno) poner("wrfac", u, cw); })());
  tr.push((async () => { if (!act("idf")) return poner("idf"); try { const o = await oficial(); if (yo !== turno) return; notas.idf = Date.now() > o.a ? `<span class="mal">Ya venció (${dia(o.de)}, 07:00 a 06:00). El IDEAM suele publicar el nuevo hacia el mediodía.</span>` : `Vale del ${dia(o.de)} a las 07:00 al ${dia(o.a)} a las 06:00.`; poner("idf", o.url, o.co); } catch { notas.idf = `<span class="mal">El IDEAM no respondió. Se intenta de nuevo en un minuto.</span>`; poner("idf"); } })());
  await Promise.all(tr.map(p => Promise.resolve(p).catch(e => console.warn("Visor de lluvia", e)))); if (yo !== turno) return; escribirNotas(); }
// Jack's rule: what is measured and what is only drawn stays in sight while the clouds or the drops are on
const avisoNubes = () => { const ve = act("nubes"), vg = act("gotas"), x = ve && S.ex > 1; aviso([x && `Nubes dibujadas ${num(S.ex, S.ex % 1 ? 1 : 0)} veces más altas de lo real. El relieve está a escala real.`,
  (ve || vg) && `<b>Real</b> (NOAA): ${[ve && "cima de las nubes", vg && "dónde y cuánto llueve"].filter(Boolean).join(", ")}. <b>Dibujo:</b> ${[vg && "gotas", ve && "textura y espesor de las nubes"].filter(Boolean).join(", ")}.`].filter(Boolean).join("<br>"), x); };
async function nubes3(yo, i){
  const ve = act("nubes"), vg = act("gotas"); if (!ve && n3) { n3.quitar(); n3 = null; } if (!vg && g3) { g3.quitar(); g3 = null; }
  avisoNubes(); if (i < 0 || !(ve || vg)) return;
  const I = indice(), f = I.frames[i], ms = play ? Math.min(300, S.vel * 1000 / 6 * .8) : 300;
  if (ve && !n3) { try { n3 = Nubes3D.crear(m); if (n3.error()) throw new Error(n3.error()); n3.exag(S.ex); n3.opacidad(S.nop); n3.color(S.ncol); } catch (e) { console.warn(e); n3 = null; notas.nubes = `<span class="mal">Este equipo no puede dibujar las nubes en 3D.</span>`; } }
  if (vg && !g3) { try { g3 = Gotas3D.crear(m, {antes:"nubes3d"}); if (g3.error()) throw new Error(g3.error()); g3.exag(S.ex); } catch (e) { console.warn(e); g3 = null; notas.gotas = `<span class="mal">Este equipo no puede dibujar la lluvia en 3D.</span>`; } }
  const [a, b] = await Promise.all([ve && n3?.ver(I, f, ms), vg && g3?.ver(I, f, ms)]); if (yo !== turno) return;
  if (a) notas.nubes = a.error || (a.nada ? "NOAA no tiene la altura de las nubes en esta imagen." : a.igual ? `NOAA aún no publica la altura de esta imagen: se dejan las nubes de las ${hora(a.ms)}.` : "");
  if (b) notas.gotas = b.error || (b.nada ? "NOAA aún no publica la lluvia de esta imagen. No quiere decir que no llueva." : b.max < Gotas3D.MIN ? "A esta hora NOAA no estima lluvia de 0,5 mm/h o más." : `Lo más fuerte a esta hora: unos ${num(b.max, b.max < 10 ? 1 : 0)} mm/h.`); }

// ---------- stations ----------
async function leerEst(){ const r = await fetch(RAMA + "datos-estaciones/estaciones.json?t=" + Math.floor(Date.now() / 6e4), {cache:"no-store"}); if (!r.ok) throw new Error(r.status); const d = await r.json(), u = Date.parse(d.latest);
  est = d.stations.filter(s => s.lat != null && s.has?.rain && s.last && u - Date.parse(s.last) < 6 * H && s.rain != null).map(s => ({id:s.id, n:s.name, mun:s.mun, lat:+s.lat, lon:+s.lon, mm:+s.rain, ms:Date.parse(s.last)})); est.ult = u; }
function estaciones(){
  if (!m) return; marcas.forEach(x => x.remove()); marcas = []; const v = act("est") && est ? est.filter(s => !S.cut || enTol(s.lon, s.lat)) : [];
  if (S.d3 && v.length && !pluv) { try { pluv = Pluvio3D.crear(m, "pluv"); } catch (e) { console.warn(e); if (m.getLayer("pluv")) m.removeLayer("pluv"); } }
  if ((!S.d3 || !v.length) && pluv) { pluv.quitar(); pluv = null; }
  pluv?.datos(v.map(s => ({id:s.id, lat:s.lat, lon:s.lon, mm:s.mm, c:colorEst(s.mm), p:s})));
  m.getSource("est").setData({type:"FeatureCollection", features:pluv ? [] : v.map(s => ({type:"Feature", properties:{c:colorEst(s.mm)}, geometry:{type:"Point", coordinates:[s.lon, s.lat]}}))});
  for (const s of [...v].sort((a, b) => a.mm - b.mm)) if (s.mm >= 1) { const d = document.createElement("div"); d.className = "mm"; d.style.setProperty("--k", colorEst(s.mm)); d.textContent = num(s.mm, s.mm < 10 ? 1 : 0); marcas.push(new maplibregl.Marker({element:d, anchor:"top", offset:[0, S.d3 ? 0 : 7], opacityWhenCovered:"1"}).setLngLat([s.lon, s.lat]).addTo(m)); }
  notas.est = est ? `Último dato: ${hora(est.ult)} del ${dia(est.ult)}.` : ""; escribirNotas(); }

// ---------- time ----------
function relojes(){
  const pas = S.modo === "pas", r = $("#tiempo"), q = $("#cuando"), ms = $(".tl .ms"), marcasDe = (a, b, cada) => { const o = []; for (let t = Math.ceil((a - 5 * H) / (cada * H)) * cada * H + 5 * H; t <= b; t += cada * H) o.push(`<span style="left:${((t - a) / (b - a) * 100).toFixed(2)}%">${hora(t) === "00:00" ? dia(t) : hora(t)}</span>`); return o.join(""); }, cada = innerWidth < 600 ? 6 : pas ? 3 : 12;
  $("#men").textContent = pas ? "−10 min" : "−1 h"; $("#mas").textContent = pas ? "+10 min" : "+1 h"; $("#vel").hidden = !pas;
  if (pas) { const f = cuadros(), i = cual(); r.disabled = i < 0; r.max = Math.max(0, f.length - 1); r.value = i; if (i < 0) { q.innerHTML = "…"; ms.innerHTML = ""; return; }
    const viejo = Date.now() - f.at(-1).ms > 9e5 * 4; q.innerHTML = `${dia(f[i].ms)} · ${hora(f[i].ms)}<small${viejo ? ' class="mal"' : ""}>${i === cual() && S.vivo ? viejo ? `La copia de NOAA lleva ${num((Date.now() - f.at(-1).ms) / H, 1)} h sin imágenes nuevas` : "La imagen más reciente" : `Imagen ${i + 1} de ${f.length}`}</small>`;
    r.setAttribute("aria-valuetext", `${dia(f[i].ms)}, ${hora(f[i].ms)}`); ms.innerHTML = f.length > 2 ? marcasDe(f[0].ms, f.at(-1).ms, cada) : ""; }
  else { const n = wrfN(); r.disabled = !n; r.max = Math.max(0, n - 1); S.hp = Math.min(S.hp, Math.max(0, n - 1)); r.value = S.hp; if (!n) { q.innerHTML = `Sin pronóstico<small>${W ? "La última corrida del IDEAM ya no tiene horas por venir" : "El mapa por horas del IDEAM no está disponible"}</small>`; ms.innerHTML = ""; return; }
    const a = W.t0 + wrfH() * H, t = a + S.hp * H; q.innerHTML = `${dia(t)} · ${hora(t)} a ${hora(t + H)}<small>${S.hp ? `Dentro de ${S.hp} h` : "La hora en curso"}</small>`; r.setAttribute("aria-valuetext", `${dia(t)}, ${hora(t)}`); ms.innerHTML = n > 2 ? marcasDe(a, a + (n - 1) * H, cada) : ""; } }
const irA = i => { if (S.modo === "pas") { const f = cuadros(); i = Math.max(0, Math.min(f.length - 1, i)); S.t = f[i]?.t; S.vivo = i === f.length - 1; if (S.vivo && cual() < i) S.vivo = false; } else S.hp = Math.max(0, Math.min(wrfN() - 1, i)); const p = pintar(); lado(); return p; };
const pos = () => S.modo === "pas" ? cual() : S.hp;
// at most 3 images a second (Jack: the replay must not flash); everything is loaded before it starts
let corrida = 0;
async function reproducir(v){ const yo = ++corrida, b = $("#play"); clearTimeout(play); play = 0; b.textContent = "▶ Reproducir"; if (!v) return;
  const n = S.modo === "pas" ? cuadros().length : wrfN(); if (!n) return;
  if (S.modo === "pas") { const ks = [act("ir") && "tb", ...CAPAS.filter(c => c.prod && c.k !== "lst" && act(c.k)).map(c => GoesProd.P[c.prod].src[0]), act("nubes") && "tb", (act("nubes") || act("gotas")) && "ht2"].filter(Boolean), tr = cuadros().flatMap(f => [...new Set(ks)].map(k => [f.t, k])); let q = 0; const tot = tr.length;
    b.textContent = "⏳ 0 %"; await Promise.all(Array.from({length:8}, async () => { for (let x; yo === corrida && (x = tr.shift());) { await GoesProd.field(idx, ...x); q++; if (yo === corrida) b.textContent = `⏳ ${Math.round(q / tot * 100)} %`; } })); if (yo !== corrida) return; }
  b.textContent = "⏸ Pausa"; let i = pos() >= n - 1 ? -1 : pos();
  const paso = async () => { if (yo !== corrida) return; i = (i + 1) % n; const a = performance.now(); await irA(i); if (yo !== corrida) return; const dura = i === n - 1 ? 1500 : S.modo === "pas" ? Math.max(334, S.vel * 1000 / 6) : 800; play = setTimeout(paso, Math.max(0, dura - (performance.now() - a))); };
  play = setTimeout(paso, 30); }

// ---------- layers panel ----------
function panel(){
  let h = ""; const gs = [...new Set(CAPAS.filter(c => !c.s || c.s === S.modo).map(c => c.g))];
  for (const g of gs) { const cs = CAPAS.filter(c => c.g === g && (!c.s || c.s === S.modo)), cierra = g === "Estado del aire", T = cierra ? "summary" : "h2";
    h += `<${cierra ? `details${cs.some(c => on[c.k]) ? " open" : ""}` : "div"} class="g"><${T}>${g}</${T}>` + cs.map(c => { const no = c.d3 && !S.d3;
      return `<div class="c${no ? " no" : ""}"><div class="f"><label><input type="checkbox" data-c="${c.k}"${on[c.k] && !no ? " checked" : ""}${no ? " disabled" : ""}><span>${c.n}${no ? " (solo en 3D)" : ""}</span></label><button type="button" class="info" data-i="${c.k}" aria-label="Qué es: ${esc(c.n.replace(/^\W+/, ""))}">i</button></div>${on[c.k] && !no ? `<div class="m">${extra(c.k)}${c.ley?.() || ""}<div data-n="${c.k}"></div></div>` : ""}</div>`; }).join("") + (cierra ? "</details>" : "</div>"); }
  h += `<div class="g"><h2>Dibujo</h2><label class="op"><span>Opacidad</span><input type="range" min="30" max="100" step="5" value="${S.op * 100}" data-o="op"></label></div>`;
  const e = $("#capas"), y = $("#izq").scrollTop, ab = e.querySelector("details")?.open; e.innerHTML = h; if (ab) e.querySelector("details")?.setAttribute("open", ""); $("#izq").scrollTop = y;
  document.querySelectorAll("[data-m]").forEach(b => b.setAttribute("aria-pressed", b.dataset.m === S.modo)); document.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", (b.dataset.v === "3") === S.d3)); escribirNotas(); }
const sel = (o, v, ops) => `<select data-o="${o}">${ops.map(([a, t]) => `<option value="${a}"${a === v ? " selected" : ""}>${t}</option>`).join("")}</select>`;
const HORAS = [1, 3, 6, 12, 24];
const extra = k => k === "acum" ? `<label class="op"><span>Periodo</span>${sel("hAc", S.hAc, HORAS.map(h => [h, h === 1 ? "última hora" : `últimas ${h} h`]))}</label>` : k === "wrfac" ? `<label class="op"><span>Plazo</span>${sel("hPr", S.hPr, [6, 24, 48, 72].map(h => [h, `próximas ${h} h`]))}</label>`
  : k === "nubes" ? `<label class="op"><span>Altura</span><input type="range" min="1" max="5" step="0.5" value="${S.ex}" data-o="ex"></label><label class="op"><span>Opacidad</span><input type="range" min="15" max="100" step="5" value="${S.nop * 100}" data-o="nop"></label><label class="op"><span>Color</span>${sel("ncol", S.ncol, [["ir", "Temperatura"], ["ht", "Altura"]])}</label>${S.ncol === "ht" ? leyProd("ht") + "<div>km</div>" : `<div class="ley"><span><i style="background:linear-gradient(90deg,#fff,#b3bdcc)"></i>de −73 °C (blanco) a 22 °C</span></div>`}` : "";
function escribirNotas(){ const p = act("acum") && periodo(S.hAc); if (p) { let mx = 0; for (let i = 0; i < idx.nx * idx.ny; i++) { const v = p.c(i); if (v > mx && munCel()[i] >= 0) mx = v; }
    notas.acum = `Hasta las ${hora(p.hasta)}. Lo más alto en el Tolima: unos ${mmT(mx)}.` + (p.corto ? ` <span class="mal">La copia solo guarda 24 h: aquí se suman ${num(p.horas, p.horas % 1 ? 1 : 0)} h, desde las ${hora(p.desde)}.</span>` : "") + (p.faltan ? ` <span class="mal">Faltan ${p.faltan} imágenes: el total real puede ser mayor.</span>` : ""); }
  else if (act("acum")) notas.acum = "Sumando las imágenes…";
  notas.ver = m && m.getZoom() < 9 ? "Acérquese en el mapa para verlas." : "";
  notas.wrf = notas.wrfac = W ? `Corrida del ${dia(W.t0)}.${Date.now() - W.t0 > 36 * H ? ' <span class="mal">El IDEAM no ha publicado una más reciente.</span>' : ""}` : W === false ? `<span class="mal">El mapa por horas del IDEAM no está disponible ahora.</span>` : "Cargando…";
  document.querySelectorAll("[data-n]").forEach(e => { const t = notas[e.dataset.n] || ""; if (e.innerHTML !== t) e.innerHTML = t; }); }

// ---------- point ----------
const munCel = () => celMun ||= Int16Array.from({length:idx.nx * idx.ny}, (_, i) => munEn(idx.bbox[0] + (i % idx.nx + .5) * idx.step, idx.bbox[3] - (Math.floor(i / idx.nx) + .5) * idx.step));
// one bar per hour: [{t, v, tip}]
function barras(d, uni, cada){
  const Wd = 320, A = 104, top = 16, x = i => 26 + i * (Wd - 26) / d.length, an = (Wd - 26) / d.length, mx = Math.max(2, ...d.map(q => q.v || 0)), paso = [1, 2, 5, 10, 20, 50, 100].find(p => mx / p <= 3) || 200, lim_ = Math.ceil(mx / paso) * paso, y = v => top + (A - top) * (1 - v / lim_), g = Math.min(2, an * .25);
  let s = `<svg viewBox="0 0 ${Wd} ${A + 20}" role="group" aria-label="${uni}">`; for (let v = 0; v <= lim_; v += paso) s += `<path d="M26 ${y(v)}H${Wd}" stroke="#dfe5e3"/><text x="21" y="${y(v) + 4}" text-anchor="end">${v}</text>`; s += `<text x="0" y="9">mm</text>`;
  d.forEach((q, i) => { if (q.v > 0) { const h = Math.max(1.5, A - y(q.v)), r = Math.min(3, h, (an - g) / 2); s += `<path class="bar" d="M${x(i) + g / 2} ${A}v${-(h - r)}q0 ${-r} ${r} ${-r}h${an - g - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; }
    const hh = bo(q.t).getUTCHours(); if (hh % cada === 0 && x(i) < Wd - 16) s += `<text x="${x(i)}" y="${A + 15}" text-anchor="middle">${hh === 0 && cada > 5 ? dia(q.t).slice(0, 6) : p2(hh) + ":00"}</text>`; });
  d.forEach((q, i) => s += `<rect class="z" x="${x(i)}" y="${top}" width="${an}" height="${A - top}" data-t="${esc(q.tip)}" data-x="${(x(i) + an / 2) / Wd * 100}"/>`);
  return `<div class="graf">${s}</svg><div class="tip" hidden></div></div>`; }
const tabla = (t, f) => `<table><thead><tr>${t.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${f.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const km = (a, b, c, d) => Math.hypot((a - c) * 110.6, (b - d) * 111.3 * Math.cos(a * Math.PI / 180));
let ladoT = 0, ladoY = 0;
function lado(ya){ clearTimeout(ladoT); const f = () => { ladoY = performance.now(); escribirLado().catch(e => console.warn(e)); }; ya ? f() : ladoT = setTimeout(f, Math.max(40, 400 - (performance.now() - ladoY))); }
async function escribirLado(){
  const e = $("#punto"), pas = S.modo === "pas"; if (pas ? !sumas : W === null) { e.innerHTML = `<p class="sub">Cargando los datos…</p>`; return; } if (!pas && !W) { e.innerHTML = `<h2>Pronóstico</h2><p>El mapa por horas del IDEAM no está disponible ahora. El mapa oficial de 24 horas sí se puede prender en las capas.</p>`; if (!S.pt) return; }
  if (!S.pt) return ranking(e, pas);
  const {la, lo} = S.pt; let h = `<h2>${esc(S.pt.n)}</h2><p class="sub">${num(Math.abs(la), 3)}° N, ${num(Math.abs(lo), 3)}° O<span id="alt">${S.pt.alt != null ? ` · ${num(S.pt.alt)} m de altitud` : ""}</span></p>`;
  if (pas) { const i = GoesProd.cellOf(idx, la, lo), hT = act("acum") ? S.hAc : 24, P = periodo(hT); if (i < 0) { e.innerHTML = h + `<p>Este punto queda por fuera de las imágenes guardadas.</p>`; return; }
    const v = P.c(i), c0 = i % idx.nx, r0 = Math.floor(i / idx.nx), ve = []; for (let r = Math.max(0, r0 - 1); r <= Math.min(idx.ny - 1, r0 + 1); r++) for (let c = Math.max(0, c0 - 1); c <= Math.min(idx.nx - 1, c0 + 1); c++) { const q = P.c(r * idx.nx + c); if (isFinite(q)) ve.push(q); }
    h += `<div class="gran"><b>${mmT(v)}</b><span>estima el satélite en ${P.corto ? `${num(P.horas, P.horas % 1 ? 1 : 0)} h` : hT === 1 ? "la última hora" : `las ${hT} h`} hasta las ${hora(P.hasta)}</span></div>`;
    if (P.corto) h += `<p class="mal">No son ${hT} h completas: la copia guarda solo 24 h y empieza a las ${hora(P.desde)} del ${dia(P.desde)}.</p>`; if (P.faltan) h += `<p class="mal">Faltan ${P.faltan} de ${Math.round(P.horas * 6)} imágenes. El total real puede ser mayor.</p>`;
    if (ve.length > 1) h += Math.max(...ve) < .05 ? `<p class="sub">A unos 2 km a la redonda tampoco estima lluvia.</p>` : `<p class="sub">A unos 2 km a la redonda va de ${mmT(Math.min(...ve))} a ${mmT(Math.max(...ve))}: el satélite puede correrse unos kilómetros.</p>`;
    h += `<div class="tot">${HORAS.map(k => { const p = periodo(k); return `<div><small>${k} h</small><b>${p.corto && k > 1 ? "–" : isFinite(p.c(i)) ? num(p.c(i), p.c(i) < 9.95 && p.c(i) >= .05 ? 1 : 0) : "–"}</b></div>`; }).join("")}</div>`;
    // clock hours of the last 24 h, from the running totals
    const fs = sumas.fs, D = []; let mxv = 0, mxt = 0; for (let t = Math.floor(fs[0].ms / H) * H; t <= fs.at(-1).ms; t += H) { let s = 0, n = 0; fs.forEach((f, k) => { if (f.ms < t || f.ms >= t + H) return; const q = sumas.v[k][i] - (k ? sumas.v[k - 1][i] : 0); if (!q) return; const mm = sumas.s[k][i] - (k ? sumas.s[k - 1][i] : 0); n++; s += mm; if (mm * 6 > mxv) { mxv = mm * 6; mxt = f.ms; } }); D.push({t, v:s, tip:`${hora(t)} a ${hora(t + H)}: ${n ? mmT(s) : "sin dato"}${n && n < 6 ? ` (${n} de 6 imágenes)` : ""}`}); }
    h += `<h3>Lluvia en cada hora</h3>${barras(D, "Lluvia estimada en cada hora, en mm", 6)}<p class="sub">${mxv >= .5 ? `Lo más fuerte: unos ${num(mxv, mxv < 10 ? 1 : 0)} mm/h a las ${hora(mxt)} del ${dia(mxt)}.` : "En ningún momento pasó de 0,5 mm/h."}</p>`;
    const ce = (est || []).map(s => ({...s, d:km(la, lo, s.lat, s.lon)})).sort((a, b) => a.d - b.d).slice(0, 3), P24 = periodo(24, cuadros().length - 1);
    h += `<h3>Estaciones más cercanas, 24 h</h3>` + (ce.length ? tabla(["IDEAM", "Medido", "Satélite allí"], ce.map(s => { const q = GoesProd.cellOf(idx, s.lat, s.lon); return [`${esc(s.n.replace(/ - AUT$| \[\d+\]$/, ""))}<small>a ${num(s.d, s.d < 10 ? 1 : 0)} km, hasta las ${hora(s.ms)}</small>`, mmT(s.mm), q < 0 ? "–" : mmT(P24.c(q))]; })) + `<p class="sub">Si no coinciden, crea primero en lo medido. El satélite suma hasta las ${hora(P24.hasta)}.</p>`.replace("crea primero en", "tenga más en cuenta") : `<p class="sub">No se pudieron leer las estaciones.</p>`);
    e.innerHTML = h; return; }
  const c = W ? wrfCel(la, lo) : -1, n = wrfN();
  if (c >= 0 && n) { const a = wrfH(), D = Array.from({length:n}, (_, k) => { const t = W.t0 + (a + k) * H, v = wrfV(a + k, c); return {t, v, tip:`${dia(t)}, ${hora(t)} a ${hora(t + H)}: ${mmT(v)}`}; }), hs = [6, 24, 48, 72].filter(q => q <= n), H1 = act("wrfac") && S.hPr <= n ? S.hPr : Math.min(24, n);
    h += `<div class="gran"><b>${mmT(wrfS(c, H1))}</b><span>pronostica el modelo del IDEAM en las próximas ${H1} h</span></div><div class="tot">${hs.map(q => `<div><small>${q} h</small><b>${num(wrfS(c, q), wrfS(c, q) < 9.95 && wrfS(c, q) >= .05 ? 1 : 0)}</b></div>`).join("")}</div><h3>Lluvia pronosticada en cada hora</h3>${barras(D, "Lluvia pronosticada en cada hora, en mm", 24)}`; const q = D.reduce((x, y) => y.v > x.v ? y : x);
    h += `<p class="sub">${q.v >= .1 ? `La hora con más lluvia: ${dia(q.t)}, ${hora(q.t)} a ${hora(q.t + H)}, ${mmT(q.v)}.` : "El modelo no pronostica lluvia en estas horas."}</p>`; }
  else if (W) h += `<p>El modelo del IDEAM no tiene datos para este punto.</p>`;
  h += `<h3>Qué dicen las tres fuentes</h3><div id="tres"></div><p class="sub">Cada pronóstico cubre un área, no el punto exacto. Si difieren mucho, la lluvia es incierta.</p>`; e.innerHTML = h;
  const pt = S.pt, f = {w:c >= 0 && n >= 24 ? mmT(wrfS(c, 24)) : "sin dato", i:"…", o:"…"}, esc3 = () => { const q = $("#tres"); if (q && S.pt === pt) q.innerHTML = tabla(["Fuente", "Lluvia 24 h"], [[`IDEAM, modelo WRF<small>próximas 24 h, cuadro de 10 km</small>`, f.w], [`IDEAM, mapa oficial<small>${f.iv || "de 07:00 a 06:00"}</small>`, f.i], [`Open-Meteo, varios modelos<small>próximas 24 h${f.op || ""}</small>`, f.o]]); }; esc3();
  pt.ofi ||= Promise.all([oficialPunto(la, lo), oficial().catch(() => null)]); pt.ofi.then(([v, o]) => { f.i = mmT(v); if (o) f.iv = `${Date.now() > o.a ? "ya venció: " : ""}del ${dia(o.de)}, 07:00, al ${dia(o.a)}, 06:00`; esc3(); }, () => { pt.ofi = null; f.i = "no respondió"; esc3(); });
  pt.om ||= fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(4)}&longitude=${lo.toFixed(4)}&hourly=precipitation,precipitation_probability&forecast_days=3&timeformat=unixtime`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  pt.om.then(j => { const a = Math.floor(Date.now() / H) * 3600, ks = j.hourly.time.map((t, k) => t >= a && t < a + 86400 ? k : -1).filter(k => k >= 0); f.o = mmT(ks.reduce((s, k) => s + (j.hourly.precipitation[k] || 0), 0)); f.op = `, probabilidad máxima ${Math.max(...ks.map(k => j.hourly.precipitation_probability[k] || 0))} %`; esc3(); }, () => { pt.om = null; f.o = "no respondió"; esc3(); }); }
// no point chosen: where it rained, or will rain, the most
function ranking(e, pas){
  const T = munCel(), n = lim.mun.length, s = new Float64Array(n), q = new Uint16Array(n), mx = new Float64Array(n), do_ = [], P = pas && periodo(act("acum") ? S.hAc : 24), hP = Math.min(act("wrfac") ? S.hPr : 24, wrfN()), wc = !pas && (CEW?.w === W ? CEW.c : (CEW = {w:W, c:Int32Array.from(T, (_, i) => wrfCel(idx.bbox[3] - (Math.floor(i / idx.nx) + .5) * idx.step, idx.bbox[0] + (i % idx.nx + .5) * idx.step))}).c), wv = !pas && Float32Array.from({length:W.nx * W.ny}, (_, c) => wrfS(c, hP));
  for (let i = 0; i < T.length; i++) { const k = T[i]; if (k < 0) continue; const v = pas ? P.c(i) : wv[wc[i]]; if (!(v >= 0)) continue; s[k] += v; q[k]++; if (do_[k] === undefined || v > mx[k]) { mx[k] = v; do_[k] = i; } }
  const f = lim.mun.map((x, k) => ({n:x.n, v:q[k] ? s[k] / q[k] : 0, mx:mx[k], i:do_[k]})).sort((a, b) => b.mx - a.mx).slice(0, 10).filter(x => x.mx >= .5), en = i => [idx.bbox[3] - (Math.floor(i / idx.nx) + .5) * idx.step, idx.bbox[0] + (i % idx.nx + .5) * idx.step];
  e.innerHTML = `<h2>Toque el mapa para ver la lluvia en un punto</h2><p>${pas ? "Sale cuánta lluvia ha estimado el satélite allí, hora por hora, y lo que midieron las estaciones más cercanas." : "Sale el pronóstico hora por hora para los próximos tres días y lo que dicen otras fuentes."}</p><h3>${pas ? `Dónde ha llovido más, ${P.corto ? `${num(P.horas, P.horas % 1 ? 1 : 0)} h` : P.hasta - P.desde <= H ? "última hora" : `${Math.round((P.hasta - P.desde) / H)} h`} hasta las ${hora(P.hasta)}` : `Dónde llovería más, próximas ${hP} h`}</h3>`
    + (f.length ? tabla(["Municipio", "Punto más alto", "Promedio"], f.map(x => [`<button type="button" data-p="${en(x.i)}">${esc(x.n)}</button>`, mmT(x.mx), mmT(x.v)])) + `<p class="sub">${pas ? "Estimado por satélite. Toque un municipio para ir a su punto más alto." : "Modelo del IDEAM. Toque un municipio para ir a su punto más alto."}</p>` : `<p>${pas ? "El satélite no estima 0,5 mm o más en ningún municipio." : "El modelo no pronostica 0,5 mm o más en ningún municipio."}</p>`); }
let CEW = null;
function elegir(la, lo, volar){
  const k = munEn(lo, la), v = k >= 0 ? veredas().find(x => x.m === lim.mun[k].n && enGeo(lo, la, x.g)) : null; S.pt = {la, lo, n:k < 0 ? "Punto fuera del Tolima" : `${lim.mun[k].n}${v ? `, vereda ${v.n}` : ""}`};
  if (!pin) { const d = document.createElement("div"), x = document.createElement("div"); x.className = "pin"; d.append(x); pin = new maplibregl.Marker({element:d, anchor:"bottom", offset:[0, -4], opacityWhenCovered:"1"}); } pin.setLngLat([lo, la]).addTo(m); lado(true); $("#der").scrollTop = 0; hoja("der", true);
  const pt = S.pt; Relieve.altura(la, lo).then(a => { if (a != null && S.pt === pt) { pt.alt = Math.round(a); const q = $("#alt"); if (q) q.textContent = ` · ${num(pt.alt)} m de altitud`; } }, () => {});
  if (volar) m.easeTo({center:[lo, la], zoom:Math.max(m.getZoom(), 9.6), duration:CALMA ? 0 : 1200}); }
const soltar = () => { S.pt = null; pin?.remove(); lado(true); };

// ---------- map ----------
const OSM = {t:"https://tile.openstreetmap.org/{z}/{x}/{y}.png", a:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>', z:19};
async function mapa(){
  const ig = await MapasIGAC.enRelieve().catch(e => { console.warn(e); return null; }); igac = !!ig; if (!ig && S.base === "igact") S.base = "osm";
  const ras = [["igach", MapasIGAC.de("igach").t, MapasIGAC.ATTR, 15], ["igacs", MapasIGAC.de("igacs").t, MapasIGAC.ATTR, 15], ["osm", OSM.t, OSM.a, OSM.z]], FC = {type:"FeatureCollection", features:[]}, nada = {visibility:"none"};
  const src = {dem:Relieve.fuente(LIGERO ? 11 : 12), hs:Relieve.fuente(LIGERO ? 11 : 12), ...(ig?.fuentes || {}), rayos:{type:"geojson", data:FC}, est:{type:"geojson", data:FC},
    dep:{type:"geojson", data:{type:"Feature", properties:{}, geometry:lim.dep}, attribution:"Límites: DANE"}, mun:{type:"geojson", data:{type:"FeatureCollection", features:lim.mun.map(q => ({type:"Feature", properties:{n:q.n}, geometry:q.g}))}}, munp:{type:"geojson", data:{type:"FeatureCollection", features:lim.mun.map(q => ({type:"Feature", properties:{n:q.n}, geometry:{type:"Point", coordinates:q.c}}))}}, ver:{type:"geojson", data:FC},
    mas:{type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[[[-100, -30], [-50, -30], [-50, 40], [-100, 40], [-100, -30]], ...polis(lim.dep).map(p => p[0])]}}}};
  for (const [k, t, a, z] of ras) src["b-" + k] = {type:"raster", tiles:[t], tileSize:256, maxzoom:z, attribution:a};
  const imgs = [...CAPAS.filter(c => c.prod).map(c => c.k), "ir", "tasa", "acum", "wrf", "wrfac", "idf"]; for (const k of imgs) src["i-" + k] = {type:"image", url:VACIO, coordinates:caja([-76.3, 2.7, -73.8, 5.5])};
  const ln = (id, s, w, extra = {}) => ({id, type:"line", source:s, layout:{"line-join":"round", ...nada}, paint:{"line-color":"#33424d", "line-width":w}, ...extra});
  m = new maplibregl.Map({container:"map", center:[-75.25, 4.1], zoom:7.2, maxPitch:80, maxZoom:17, minZoom:5.5, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, LIGERO ? 1.5 : 2), canvasContextAttributes:{antialias:!LIGERO && (devicePixelRatio || 1) < 2}, maxTileCacheSize:LIGERO ? 200 : 1000,
    locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Arrastre para girar; toque para poner el norte arriba", "AttributionControl.ToggleAttribution":"Fuentes", "Popup.Close":"Cerrar"},
    // it opens with relief also in 2D: simulacion-mapa.js needs it, and vista() takes it off
    // no transitions: over terrain MapLibre keeps the first frame of a transition
    style:{version:8, transition:{duration:0, delay:0}, ...(ig ? {sprite:ig.sprite, glyphs:ig.glyphs} : {}), sources:src, terrain:{source:"dem", exaggeration:1}, layers:[
      {id:"fondo", type:"background", paint:{"background-color":"#dfe5e2"}}, ...(ig?.abajo || []), ...ras.map(([k]) => ({id:"b-" + k, type:"raster", source:"b-" + k, layout:nada, paint:{"raster-fade-duration":200}})),
      {id:"hs", type:"hillshade", source:"hs", layout:nada, paint:{"hillshade-exaggeration":.4, "hillshade-shadow-color":"#1d2430"}},
      ...imgs.map(k => ({id:"i-" + k, type:"raster", source:"i-" + k, layout:nada, paint:{"raster-opacity":S.op, "raster-fade-duration":0, "raster-resampling":"nearest"}})),
      ln("ver", "ver", .7, {minzoom:9}), ln("mun-b", "mun", 3), ln("mun", "mun", 1.1), ln("dep-b", "dep", 5), ln("dep", "dep", 2.4), {id:"marca", type:"line", source:"dep", layout:nada},
      {id:"mas", type:"fill", source:"mas", layout:nada, paint:{"fill-color":"#e3eaee", "fill-antialias":false}}, ...(ig?.arriba || []),
      ...(ig ? [{id:"mun-n", type:"symbol", source:"munp", layout:{...nada, "text-field":["get", "n"], "text-font":["Arial Regular"], "text-size":["interpolate", ["linear"], ["zoom"], 7, 10, 10, 14], "text-padding":4}, paint:{"text-color":"#fff", "text-halo-color":"#0b1a2c", "text-halo-width":1.4}}] : []),
      {id:"est", type:"circle", source:"est", paint:{"circle-color":["get", "c"], "circle-radius":6.5, "circle-stroke-color":"#0b2a5b", "circle-stroke-width":1.6}}, {id:"rayos-h", type:"circle", source:"rayos", paint:{"circle-radius":11, "circle-color":"#ffd21f", "circle-opacity":["*", .25, ["get", "o"]], "circle-blur":.6}}, {id:"rayos", type:"circle", source:"rayos", paint:{"circle-radius":4.5, "circle-color":"#ffd21f", "circle-opacity":["get", "o"], "circle-stroke-color":"#3a2a00", "circle-stroke-width":1}}]}});
  window.visorMapa = m;   // tests
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  const anillos = polis(lim.dep).map(p => p[0]); SimMapa.noche(0); await SimMapa.vestir(m, {c:SimMapa.corte({p:anillos}), antes:"marca"}); arreglarFalda();
  SimMapa.cielo({"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.6});
  // labels only inside the Tolima when the surroundings are off. The outline is simplified: it is tested for every label
  const dentro = ["within", {type:"Polygon", coordinates:anillos.map(r => { const k = Math.floor(r.length / 2); return [...simple(r.slice(0, k + 1), .008).slice(0, -1), ...simple(r.slice(k), .008)]; }).slice(0, 1)}];
  const nuevo = f => ["all", "any"].includes(f[0]) ? [f[0], ...f.slice(1).map(nuevo)] : typeof f[1] === "string" ? [f[0], ["get", f[1]], f[2]] : f;   // old-style filters cannot be mixed with "within"
  LETRAS = (ig?.arriba || []).map(l => [l.id, l.filter || null, l.filter ? ["all", nuevo(l.filter), dentro] : dentro]);
  m.on("click", e => { const s = pluv?.toca(e.point); elegir(s ? s.lat : e.lngLat.lat, s ? s.lon : e.lngLat.lng); }); m.getCanvas().style.cursor = "crosshair";
  m.on("zoomend", () => { if (on.ver) escribirNotas(); });
  m.once("idle", () => { const c = $(".maplibregl-ctrl-attrib"); c?.classList.remove("maplibregl-compact-show"); c?.removeAttribute("open"); });
  bases(); vista(true); }
let LETRAS = [];
// the skirt MapLibre hangs from each tile would show under the block (as in simulacion-mapa.js, which only does it for the first terrain)
function arreglarFalda(){ const t = m.terrain; if (!t || t.falda) return; t.falda = 1; const f = t.getMeshFrameDelta.bind(t); t.getMeshFrameDelta = z => f(z) * (SimMapa.suelto ? .06 : 1); }
const vis = (id, v) => { if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", v ? "visible" : "none"); };
function bases(){
  const topo = S.base === "igact"; for (const l of m.getStyle().layers) { if (l.id.startsWith("ig-")) { const v = topo ? "visible" : "none"; if ((l.layout?.visibility || "visible") !== v) m.setLayoutProperty(l.id, "visibility", v); } } for (const k of ["igach", "igacs", "osm"]) vis("b-" + k, S.base === k); fronteras(); }
function fronteras(){
  const foto = S.base === "igach" || S.base === "igacs"; for (const k of ["dep", "mun", "ver"]) { vis(k, on[k]); m.setPaintProperty(k, "line-color", foto ? "#fff" : "#2b3a45"); } for (const k of ["dep", "mun"]) { vis(k + "-b", on[k]); m.setPaintProperty(k + "-b", "line-color", foto ? "#0b1a2c" : "#fff"); m.setPaintProperty(k + "-b", "line-opacity", .55); } if (m.getLayer("mun-n")) { vis("mun-n", on.mun && (foto || S.base === "igact")); m.setLayerZoomRange("mun-n", 0, S.base === "igacs" ? 24 : 10); m.setPaintProperty("mun-n", "text-color", foto ? "#fff" : "#1c2830"); m.setPaintProperty("mun-n", "text-halo-color", foto ? "#0b1a2c" : "#fff"); }
  if (on.ver && !m.verOk) { m.verOk = 1; m.getSource("ver").setData({type:"FeatureCollection", features:veredas().map(v => ({type:"Feature", properties:{n:v.n}, geometry:v.g}))}); } }
let letrasCut = null;
function vista(inicio){
  const d3 = S.d3; if (d3 && !m.terrain) m.setTerrain({source:"dem", exaggeration:1}); if (!d3) { m.setTerrain(null); } arreglarFalda();
  for (const k of ["dragRotate", "touchPitch"]) m[k][d3 ? "enable" : "disable"](); m.touchZoomRotate[d3 ? "enableRotation" : "disableRotation"](); m.setMaxPitch(d3 ? 80 : 0); vis("hs", d3); vis("mas", !d3 && S.cut); $("#norte").hidden = !d3;
  $("#cut").setAttribute("aria-pressed", S.cut); if (letrasCut !== S.cut) { letrasCut = S.cut; for (const [id, a, b] of LETRAS) m.setFilter(id, S.cut ? b : a, {validate:false}); }
  SimMapa.poner(d3 && S.cut, d3 && S.cut && inicio); if (inicio && !(d3 && S.cut)) { const b = [[-76.12, 2.87], [-74.47, 5.33]]; m.fitBounds(b, {padding:{top:58, bottom:20, left:16, right:16}, pitch:d3 ? 50 : 0, bearing:0, duration:CALMA ? 0 : 900}); }
  document.querySelector(".mapwrap").style.background = !d3 && S.cut ? "#e3eaee" : ""; if (cuen || on.cuencas) cuencas(); estaciones(); pintar(); panel(); }
function cuencas(){ cuen ||= Cuencas.ml(m, $(".mapwrap"), {antes:() => "corte-l"}); if (cuen.on !== !!on.cuencas) cuen.toggle(!!on.cuencas); }

// ---------- controls ----------
const hoja = (id, v) => { if (innerWidth > 900) return; for (const k of ["izq", "der"]) { const q = k === id && v; $("#" + k).classList.toggle("ver", q); $(`[data-h=${k}]`).setAttribute("aria-expanded", q); } };
function controles(){
  $("#base").innerHTML = [["igact", "Topográfico IGAC"], ["igach", "Satélite con vías"], ["igacs", "Satélite"], ["osm", "Calles"]].filter(b => igac || b[0] !== "igact").map(([k, n]) => `<option value="${k}"${k === S.base ? " selected" : ""}>${n}</option>`).join(""); $("#base").onchange = e => { S.base = e.target.value; LS("base", S.base); bases(); };
  $("#cut").onclick = () => { S.cut = !S.cut; vista(false); }; $("#norte").onclick = () => m.easeTo({bearing:0, duration:CALMA ? 0 : 700});
  $("#play").onclick = () => reproducir($("#play").textContent.startsWith("▶")); $("#men").onclick = () => { reproducir(false); irA(pos() - 1); }; $("#mas").onclick = () => { reproducir(false); irA(pos() + 1); }; $("#ya").onclick = () => { reproducir(false); if (S.modo === "pas") { S.vivo = true; pintar(); lado(); } else irA(0); };
  $("#tiempo").oninput = e => { reproducir(false); irA(+e.target.value); }; $("#vel").value = S.vel; $("#vel").onchange = e => { S.vel = +e.target.value; LS("vel", S.vel); };
  document.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.v) { if ((d.v === "3") === S.d3) return; S.d3 = d.v === "3"; LS("vista", d.v); vista(true); } else if (d.m) { if (d.m === S.modo) return; reproducir(false); S.modo = d.m; estaciones(); pintar(); panel(); lado(true); }
    else if (d.i) { $("#dlgt").textContent = CP[d.i].n; $("#dlgb").innerHTML = CP[d.i].i; $("#dlg").showModal(); } else if (d.h) hoja(d.h, !$("#" + d.h).classList.contains("ver")); else if (b.classList.contains("cerrar")) hoja("", false); else if (d.p) elegir(...d.p.split(",").map(Number), true); else if (b.id === "soltar") soltar(); });
  $("#dlg").onclick = e => { if (e.target === $("#dlg") || e.target.closest(".x")) $("#dlg").close(); };
  $("#capas").onchange = e => { const c = e.target.dataset.c, o = e.target.dataset.o; if (c) { on[c] = e.target.checked; LS("capas", JSON.stringify(on)); reproducir(false); if (CP[c].g === "Fronteras administrativas") fronteras(); else if (c === "cuencas") cuencas(); else if (c === "est") estaciones(); else pintar(); panel(); $(`[data-c=${c}]`)?.focus({preventScroll:true}); lado(); }
    else if (e.target.tagName === "SELECT") { S[o] = o === "ncol" ? e.target.value : +e.target.value; if (o === "ncol") n3?.color(S.ncol); pintar(); panel(); lado(); } };
  $("#capas").oninput = e => { const o = e.target.dataset.o; if (e.target.type !== "range") return; const v = +e.target.value; if (o === "op") { S.op = v / 100; for (const l of m.getStyle().layers) if (/^(i|t)-/.test(l.id)) m.setPaintProperty(l.id, "raster-opacity", S.op); } if (o === "nop") { S.nop = v / 100; n3?.opacidad(S.nop); } if (o === "ex") { S.ex = v; n3?.exag(v); g3?.exag(v); avisoNubes(); } };
  $("#mun").insertAdjacentHTML("beforeend", lim.mun.map(q => q.n).sort((a, b) => a.localeCompare(b, "es")).map(n => `<option>${esc(n)}</option>`).join("")); $("#mun").onchange = e => { const c = lim.cab[e.target.value] || lim.mun.find(q => q.n === e.target.value)?.c.slice().reverse(); e.target.value = ""; if (c) elegir(c[0], c[1], true); };
  $("#aqui").onclick = () => { const b = $("#aqui"); b.disabled = true; navigator.geolocation?.getCurrentPosition(p => { b.disabled = false; elegir(p.coords.latitude, p.coords.longitude, true); }, () => { b.disabled = false; aviso("No se pudo leer la ubicación de este equipo."); setTimeout(() => aviso(""), 4000); }, {enableHighAccuracy:true, timeout:15000}); };
  $("#der").addEventListener("pointermove", e => { const g = e.target.closest(".graf"), z = e.target.closest(".z"); document.querySelectorAll(".tip").forEach(t => { if (!z || t.parentElement !== g) t.hidden = true; }); if (!z) return; const t = g.querySelector(".tip"); t.hidden = false; t.textContent = z.dataset.t; const w = t.offsetWidth / 2, W_ = g.clientWidth; t.style.left = Math.max(w, Math.min(W_ - w, z.dataset.x / 100 * W_)) + "px"; t.style.top = "10px"; }); $("#der").addEventListener("pointerleave", () => document.querySelectorAll(".tip").forEach(t => t.hidden = true));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#dlg").open && S.pt) soltar(); }); addEventListener("resize", () => relojes()); }
// new images every 5 minutes; the moment being looked at does not change
async function renovar(){ if (document.hidden) return; try { const n = await GoesProd.loadIndex(GoesProd.LIVE, true); if (idx) n.cache = idx.cache; if (idx && n.frames.at(-1).t === idx.frames.at(-1).t && n.frames.at(-1).p.length === idx.frames.at(-1).p.length) return; const s = await sumar(n); const corre = play; idx = n; REC = null; sumas = s; if (!S.vivo && !n.frames.some(f => f.t === S.t)) S.vivo = true; if (!corre) pintar(); lado(); } catch (e) { console.warn("GOES", e); }
  leerEst().then(estaciones).catch(() => {}); if (!W || Date.now() - W.t0 > 29 * H) leerWrf().catch(() => {}); }

(async () => {
  const J = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }, dice = t => { const c = $("#carga"); if (c) c.innerHTML = t; };
  const pG = GoesProd.loadIndex(GoesProd.LIVE, true), pW = leerWrf().catch(e => { console.warn("Pronóstico", e); W = false; }), pE = leerEst().catch(e => { console.warn("Estaciones", e); }), pC = J("data/horas-ideam-lugares.json").catch(() => ({})); pG.catch(() => {});
  lim = await J("data/analisis/limites.json"); lim.cab = await pC; lim.mun = lim.mun.map(([n, , g]) => { const xs = polis(g).flatMap(p => p[0].map(c => c[0])), ys = polis(g).flatMap(p => p[0].map(c => c[1])), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; return {n, g, b, c:lim.cab[n] ? [lim.cab[n][1], lim.cab[n][0]] : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]}; });
  try { await mapa(); } catch (e) { console.error(e); dice("No se pudo dibujar el mapa en este equipo.<br>Hace falta un navegador con WebGL."); return; }
  controles(); m.once("idle", () => $("#carga").classList.add("ya")); setTimeout(() => $("#carga").classList.add("ya"), 9000);
  try { idx = await pG; } catch { aviso("No se pudieron leer las imágenes de NOAA. Se intenta de nuevo en unos minutos."); }
  pintar(); pE.then(estaciones); pW.then(() => { if (S.modo === "pro") { pintar(); lado(); } escribirNotas(); });
  if (idx) { sumas = await sumar(idx); pintar(); lado(true); } setInterval(renovar, 3e5); })().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar el visor. Recargue la página."; });
})();
