/* 🔥 Simulación de incendios forestales (simulacion-incendio.html?ev=natagaima-2024 | san-luis-2026).
   MapLibre (vendor) + relief (relieve.js) at true height (1×) + Esri imagery. One custom WebGL layer (capaFuego) draws, in this
   order: the burned ground and the fire front (llegada-<fuego>.png = minute the fire reached each 20 m pixel, on its own mesh
   from relieve-<fuego>.png), the GOES pixels, the VIIRS detections, and smoke + sparks.
   What is measured and what is illustration: the detections, energy (FRP), burned area, weather, relief and earthquake are
   official data; the advance between satellite passes is an estimate (header of tools/simulacion_incendio.py); smoke, sparks
   and flicker are drawing, driven by the measured energy and the ERA5 wind. The page says so (texto "Cómo se hizo").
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
    titulo:"Incendios de Natagaima, septiembre de 2024", vel:180,
    intro:`<p>Dos incendios forestales en el mismo mes: el del <b>oriente del río Magdalena</b>, el más grande, y el del <b>cerro Pacandé</b>, que empezó ocho días después. La repetición va del 10 al 22 de septiembre de 2024.</p>`,
    fuegos:{oriente:{n:"Oriente del río Magdalena", s:"Bateas, Colopo, Pocharco, Tamirco, Yaví, Los Planes, Tinajas y La Unión", c:[-74.988, 3.578], z:11.75, b:28, et:[-74.915, 3.60]},
      pacande:{n:"Cerro Pacandé", s:"La Molana y Velú", c:[-75.148, 3.526], z:12.75, b:-32, et:[-75.158, 3.536]}},
    todo:{c:[-75.055, 3.565], z:11.1, b:12},
    lugares:[["Natagaima", 3.62417, -75.09306, "g"], ["Río Magdalena", 3.588, -75.072, "r"], ["Velú", 3.53057, -75.10451], ["La Molana", 3.5035, -75.15266], ["Bateas", 3.57035, -75.01837], ["Colopo", 3.55036, -74.9978],
      ["Tamirco", 3.61022, -75.04011], ["Pocharco", 3.60314, -74.99499], ["Yaví", 3.65074, -74.98586], ["Tinajas", 3.54855, -75.04782]],
    bit:[
      ["2024-09-14", "La prensa informa que el fuego lleva cerca de seis días en la margen derecha del Magdalena, con más de 1.000 ha. En la vereda Colopo, 20 personas quedaron atrapadas y fueron rescatadas.", "Radio Nacional de Colombia", "https://radionacional.co/noticias-colombia/incendio-forestal-hoy-natagaima-afectaciones-municipio"],
      ["2024-09-16", "Alerta roja del IDEAM por incendios. Se reportan cerca de 4.000 ha y ocho veredas afectadas; desde el 15 hay apoyo aéreo de la UNGRD.", "El País", "https://www.elpais.com.co/colombia/incendio-forestal-en-natagaima-tolima-ocasiona-la-afectacion-de-miles-hectareas-de-vegetacion-1731.html"],
      ["2024-09-22T23:59", "Balance del 23 de septiembre: más de 7.000 ha según la UNGRD, 600 personas y tres helicópteros con más de 130 descargas, cinco resguardos y nueve veredas.", "CambioIn", "https://www.cambioin.com/region/natagaima-recibe-apoyo-de-cortolima-para-enfrentar-incendio-forestal", 1],
      ["2024-09-22T23:59", "Tras el sobrevuelo del 23, la mayoría de los puntos queda bajo control. La prensa cita más de 10.000 ha y la UNGRD habla de «mega incendio».", "Noticias RCN", "https://www.noticiasrcn.com/colombia/incendios-forestales-en-tolima-en-natagaima-se-esta-dando-la-mayor-emergencia-752428", 1]],
    rep:[["UNGRD, 23 sep", "más de 7.000 ha"], ["Prensa (RCN), 24 sep", "más de 10.000 ha"]]},
  "san-luis-2026":{
    titulo:"Incendios de San Luis, agosto de 2026", vel:60,
    intro:`<p>El 10 de agosto de 2026 se prendieron varios incendios alrededor de San Luis. La repetición empieza ese día a las 6:00 a. m. y llega hasta el 14.</p><p>El <b>sismo de magnitud 7,4</b> de las 7:34 a. m. está como punto de referencia en el tiempo. Ninguna de las fuentes consultadas lo señala como causa de los incendios.</p>`,
    fuegos:{flor:{n:"Vereda La Flor", s:"Entre San Luis y Payandé", c:[-75.081, 4.237], z:13.5, b:-24, et:[-75.081, 4.246]},
      cerrogordo:{n:"Cerro Gordo", s:"Oriente de San Luis, hacia Guamo", c:[-75.06, 4.123], z:12.5, b:24, et:[-75.052, 4.135]},
      puno:{n:"El Puño", s:"Occidente de San Luis, hacia Valle de San Juan", c:[-75.137, 4.137], z:12.9, b:-38, et:[-75.142, 4.146]}},
    todo:{c:[-75.085, 4.168], z:11.7, b:-10},
    lugares:[["San Luis", 4.13414, -75.0947, "g"], ["Payandé", 4.29779, -75.09801], ["Valle de San Juan", 4.20036, -75.11807, "g"], ["Gualanday", 4.28285, -75.03101]],
    bit:[
      ["2026-08-10T07:34", "Sismo de magnitud 7,4 en San José del Palmar (Chocó), a 103 km de profundidad. En San Luis, a 152 km del epicentro, la intensidad estimada por el USGS fue 5,3 (moderada).", "SGC", SISMO.sgc, 0, "sismo"],
      ["2026-08-10T10:25", "Sentinel-2 pasa con cielo despejado, casi tres horas después del sismo: en la vereda La Flor todavía no se ve fuego.", "Copernicus Sentinel-2", "https://browser.dataspace.copernicus.eu/"],
      ["2026-08-10T12:00", "Desde el sismo hasta el mediodía, el SGC registra 18 réplicas en San José del Palmar y Sipí (Chocó), de magnitud 1,4 a 4,8.", "SGC", SISMO.sgc],
      ["2026-08-10T20:00", "En la noche, Ibagué envía 11 bomberos voluntarios. Según la prensa, el fuego de Cerro Gordo ardía desde el 1 de agosto y empeoró el 10.", "El Espectador", "https://www.elespectador.com/colombia/mas-regiones/incendio-forestal-en-tolima-ha-arrasado-mas-de-1500-hectareas/", 1],
      ["2026-08-11T14:45", "El Ejército reporta más de 400 ha, 45 soldados y descargas de agua de la Fuerza Aeroespacial.", "Ejército Nacional", "https://www.ejercito.mil.co/mas-de-400-hectareas-resultan-afectadas-por-incendio-forestal-en-san-luis-tolima"],
      ["2026-08-11T17:00", "En la vereda La Flor se calculan cerca de 50 ha quemadas.", "Canal PYC", "https://canalpyc.com/incendio-forestal-arrasa-cerca-de-50-hectareas-en-san-luis-refuerzan-operaciones-para-contener-las-llamas/", 1],
      ["2026-08-11T23:50", "La gobernadora habla de 36 incendios activos en 20 municipios, más de 2.000 ha en San Luis y al menos 10 viviendas afectadas.", "Ángeles Televisión", "https://angelestelevision.com/noche-critica-en-tolima-san-luis-lucha-contra-incendios-que-ya-arrasaron-mas-de-2-000-hectareas/"],
      ["2026-08-12T12:00", "La Secretaría de Ambiente y Gestión del Riesgo sube el cálculo a 1.555 ha en Cerro Gordo.", "El Espectador", "https://www.elespectador.com/colombia/mas-regiones/incendio-forestal-en-tolima-ha-arrasado-mas-de-1500-hectareas/", 1]],
    rep:[["Ejército, 11 ago", "más de 400 ha"], ["Secretaría de Ambiente, 12 ago", "1.555 ha (Cerro Gordo)"], ["Gobernación, 11 ago en la noche", "más de 2.000 ha (San Luis)"]]}};

const params = new URLSearchParams(location.search), EVID = EVS[params.get("ev")] ? params.get("ev") : "natagaima-2024", C = EVS[EVID], DIR = `data/simulacion/${EVID}/`;
document.querySelectorAll(".evs a").forEach(a => { if (a.href.endsWith("ev=" + EVID)) a.setAttribute("aria-current", "page"); });
document.title = `🔥 ${C.titulo} · Simulación`; $("#tit").textContent = C.titulo; $("#intro").innerHTML = C.intro;

let J, T0, m, F = [], t = 0, play = false, cine = true, vel = C.vel, vista = null, BIT = [], capas = {fuego:true, humo:true, viirs:true, goes:false, est:false, s2:""};
const min = s => (Date.parse((s.length > 10 ? s : s + "T12:00") + ":00Z") - T0) / 6e4;
const fecha = x => new Date(T0 + x * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const dia = d => `${d.getUTCDate()} ${MES[d.getUTCMonth()]}`, cuando = x => { const d = fecha(x); return `${dia(d)}, ${hh(d)}`; };

// ---------- data access ----------
// burned ha at minute x (sup is a compressed step list: linear between its points)
function ha(f, x){ const s = f.sup; let a = 0, b = s.length - 1; if (x >= s[b][0]) return s[b][1];
  while (b - a > 1) { const q = (a + b) >> 1; if (s[q][0] <= x) a = q; else b = q; }
  return mez(s[a][1], s[b][1], clamp((x - s[a][0]) / (s[b][0] - s[a][0]), 0, 1)); }
// GOES reads the fire every 10 min; suave = mean of ±15 min for the drawing, exact = the reading of that image
const frp = (f, x) => f.mw.get(Math.floor(x / 10)) ?? null;
function frpSuave(f, x){ let s = 0; for (let i = -2; i <= 2; i++) s += (f.mw.get(Math.floor(x / 10) + i) || 0) * [1, 2, 3, 2, 1][i + 2]; return s / 9; }
function clima(x){ const H = J.clima.h, i = clamp(Math.floor(x / 60), 0, H.length - 2), k = clamp(x / 60 - i, 0, 1), a = H[i], b = H[i + 1];
  const r = a.map((v, j) => v == null || b[j] == null ? v : mez(v, b[j], k));
  r[3] = (a[3] + (((b[3] - a[3]) % 360 + 540) % 360 - 180) * k + 360) % 360; return r; }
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

async function cargarFuego(f){
  const cfg = C.fuegos[f.id], [A, Z] = await Promise.all([png(`${DIR}llegada-${f.id}.png`), png(`${DIR}relieve-${f.id}.png`)]);
  Object.assign(f, {cfg, A, mw:new Map(f.frp.map(([x, v]) => [Math.floor(x / 10), v])), max:Math.max(...f.frp.map(p => p[1]))});
  const [mw, mh, paso] = f.malla, z = f.z = new Float32Array(mw * mh);
  for (let i = 0; i < z.length; i++) z[i] = (Z.d[i * 4] * 256 + Z.d[i * 4 + 1]) / 8;
  // mesh: only the cells that burned (or touch a burned pixel), so the layer stays light
  const [X0, Y1] = f.esq, pos = new Float32Array(mw * mh * 5), idx = [];
  for (let j = 0, k = 0; j < mh; j++) for (let i = 0; i < mw; i++) { pos[k++] = merX(X0 + i * paso) - O[0]; pos[k++] = merY(Y1 - j * paso) - O[1]; pos[k++] = z[j * mw + i] * UZ; pos[k++] = i * paso / f.res / f.w; pos[k++] = j * paso / f.res / f.h; }
  const q = paso / f.res, orden = [];
  for (let j = 0; j < mh - 1; j++) for (let i = 0; i < mw - 1; i++) {
    let hay = false;
    for (let y = Math.max(0, j * q - 1); y < Math.min(f.h, j * q + q + 1) && !hay; y++) for (let x = Math.max(0, i * q - 1); x < Math.min(f.w, i * q + q + 1); x++) if (A.d[(y * f.w + x) * 4] || A.d[(y * f.w + x) * 4 + 1]) { hay = true; break; }
    if (hay) { const a = j * mw + i; idx.push(a, a + 1, a + mw, a + 1, a + mw + 1, a + mw); }
  }
  f.pos = pos; f.idx = new Uint32Array(idx);
  // burned pixels in order of arrival: the front at any minute is a slice of this list
  for (let i = 0; i < f.w * f.h; i++) { const a = A.d[i * 4] * 256 + A.d[i * 4 + 1]; if (a) orden.push(a * 4194304 + i); }
  orden.sort((a, b) => a - b);
  f.px = new Uint32Array(orden.length); f.pt = new Uint16Array(orden.length);
  orden.forEach((v, i) => { f.px[i] = v % 4194304; f.pt[i] = Math.floor(v / 4194304); });
}
function hasta(f, x){ let a = 0, b = f.pt.length; while (a < b) { const q = (a + b) >> 1; if (f.pt[q] <= x) a = q + 1; else b = q; } return a; }   // how many pixels burned by minute x
function punto(f, i, out){   // pixel → Mercator relative to O, height included
  const p = f.px[i], c = p % f.w, r = Math.floor(p / f.w), [mw, , paso] = f.malla, u = (c + .5) * f.res / paso, v = (r + .5) * f.res / paso, a = Math.floor(u), b = Math.floor(v), k = b * mw + a;
  out[0] = merX(f.esq[0] + (c + .5) * f.res) - O[0]; out[1] = merY(f.esq[1] - (r + .5) * f.res) - O[1];
  out[2] = mez(mez(f.z[k], f.z[k + 1], u - a), mez(f.z[k + mw], f.z[k + mw + 1], u - a), v - b) * UZ; return out; }
// centre of the front (pixels of the last 5 h) for the camera, in lon/lat
function frente(f, x){ const b = hasta(f, x), a = hasta(f, x - 300); if (b - a < 20) return null;
  let sx = 0, sy = 0, n = 0; for (let i = a, s = Math.max(1, (b - a) >> 7); i < b; i += s) { sx += f.px[i] % f.w; sy += Math.floor(f.px[i] / f.w); n++; }
  const q = new maplibregl.MercatorCoordinate(merX(f.esq[0] + sx / n * f.res), merY(f.esq[1] - sy / n * f.res), 0).toLngLat(); return [q.lng, q.lat]; }

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const CERCA = `vec4 cerca(vec3 p, float k){ vec4 c = u_m * vec4(p, 1.0); vec3 d = u_cam - p; vec4 f = u_m * vec4(p + d * k, 1.0); return vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const VS_F = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
${CERCA}
void main(){ v_uv = a_uv; gl_Position = cerca(a_p, 0.02); }`;
const FS_F = `precision highp float; uniform sampler2D u_a; uniform vec2 u_sz; uniform float u_t, u_seg, u_e, u_q; varying vec2 v_uv;
float hs(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 p = v_uv * u_sz - .5, i = floor(p), f = p - i; float w = 0., s = 0., sv = 0., lo = 1e9, hi = -1e9, nw = 0., nt = 0.;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(mod(float(k), 2.), floor(float(k) / 2.)); vec4 c = texture2D(u_a, (i + o + .5) / u_sz);
    float a = floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5), g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y);
    if (a > .5 && a <= u_t) { w += g; s += g * a; sv += g * c.b; lo = min(lo, a); hi = max(hi, a); if (g > nw) { nw = g; nt = a; } }
  }
  if (w < .02) discard;
  float edad = u_t - (hi - lo > 200. ? nt : s / w); sv /= w;
  vec2 q = v_uv * u_sz; float n = ns(q * .55), n2 = ns(q * .19 + 7.), v = ns(q * .4 + vec2(u_seg * 1.7, -u_seg * 1.1));
  float borde = smoothstep(.10, .85, w + (n - .5) * .5), fu = .45 + 1.1 * v * (.55 + .7 * n2);
  float vivo = exp(-edad / 20.) * smoothstep(.15, .75, v * .7 + n * .45), llama = exp(-edad / 95.), brasa = exp(-edad / 420.) * smoothstep(.42, .85, n * .6 + n2 * .55);
  vec3 luz = (vec3(1., .86, .48) * vivo * 1.25 + vec3(1., .40, .05) * llama * 1.05 + vec3(.92, .13, .02) * brasa * .95) * fu * u_e;
  float ac = max(smoothstep(0., 50., edad), .55) * (.50 + .38 * min(1., sv * 1.6)) * (.86 + .14 * n) * u_q;
  vec3 car = mix(vec3(.17, .125, .10), vec3(.045, .036, .034), min(1., sv * 1.7)) * (.8 + .4 * n2);
  float b = clamp(max(luz.r, luz.g) * .85, 0., 1.);
  gl_FragColor = vec4(mix(car * ac, luz, b), max(ac, b)) * borde;
}`;
// sprites: smoke, sparks and glow (rgb already multiplied by alpha; alpha 0 = adds light)
const VS_P = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; uniform vec2 u_vp; uniform float u_max; attribute vec3 a_p; attribute float a_r; attribute vec4 a_c; varying vec4 v_c;
${CERCA}
float px(vec4 c, vec3 d){ vec4 e = u_m * vec4(a_p + d, 1.0); return length((e.xy / e.w - c.xy / c.w) * u_vp * .5); }
void main(){ vec4 c = cerca(a_p, 0.03); v_c = a_c; gl_Position = c; gl_PointSize = c.w > 0. ? clamp(2. * max(px(c, vec3(a_r, 0, 0)), px(c, vec3(0, a_r, 0))), 1.5, u_max) : 0.; }`;
const FS_P = `precision mediump float; varying vec4 v_c; void main(){ vec2 q = gl_PointCoord * 2. - 1.; float d = dot(q, q); if (d > 1.) discard; gl_FragColor = v_c * exp(-2.8 * d) * (1. - d); }`;
// VIIRS detections: appear at the minute of the pass, bright for 3 h, fade within a day
const VS_V = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; uniform float u_t, u_dpr, u_z; attribute vec3 a_p; attribute vec2 a_d; varying float v_e, v_r;
${CERCA}
void main(){ float e = u_t - a_d.x; v_e = e; gl_Position = cerca(a_p, 0.045); float s = min(4.2 + .55 * sqrt(max(a_d.y, 0.)), 10.) * u_z; v_r = 1.;
  if (e < 0. || e > 1440.) { gl_Position = vec4(2., 2., 2., 1.); s = 0.; } gl_PointSize = s * (1. + 1.1 * exp(-e / 22.)) * u_dpr; }`;
const FS_V = `precision mediump float; varying float v_e, v_r; void main(){ float d = length(gl_PointCoord * 2. - 1.); if (d > 1.) discard;
  float n = exp(-v_e / 70.), a = mix(.22, .95, n) * (1. - smoothstep(900., 1440., v_e)); vec3 c = mix(vec3(.86, .10, .08), vec3(1., .90, .55), n);
  float ani = smoothstep(1., .82, d); c = mix(c, vec3(.25, .02, .01), smoothstep(.60, .74, d) * .8); gl_FragColor = vec4(c, 1.) * a * ani; }`;
const VS_G = `precision highp float; uniform mat4 u_m; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv; void main(){ v_uv = a_uv; gl_Position = u_m * vec4(a_p, 1.); }`;
const FS_G = `precision mediump float; varying vec2 v_uv; void main(){ vec2 q = abs(v_uv * 2. - 1.); float b = smoothstep(.93, .96, max(q.x, q.y)); gl_FragColor = vec4(1., .62, .1, 1.) * mix(.16, .9, b); }`;

const MAXP = 2600, hum = [], buf = new Float32Array((MAXP + 900) * 8);
let nb = 0, seg = 0, tocaGoes = -1, nGoes = 0;
const capaFuego = {id:"fuego", type:"custom", renderingMode:"3d",
  onAdd(map, gl){
    const sh = (T, s) => { const o = gl.createShader(T); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, a = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); } return {p, u, a}; };
    this.G = {F:pr(VS_F, FS_F), P:pr(VS_P, FS_P), V:pr(VS_V, FS_V), C:pr(VS_G, FS_G), max:Math.min(512, gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]), bp:gl.createBuffer(), bv:gl.createBuffer(), bg:gl.createBuffer()};
    const V = new Float32Array(J.viirs.length * 5); J.viirs.forEach((r, i) => V.set([...lonlat(r[2], r[1]), (r[5] + 15) * UZ, r[0], r[3] || 0], i * 5));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.G.bv); gl.bufferData(gl.ARRAY_BUFFER, V, gl.STATIC_DRAW); this.nv = J.viirs.length;
    for (const f of F) f.g = null;
  },
  subir(gl, f){   // first draw of each fire: mesh and arrival texture
    f.g = {p:gl.createBuffer(), i:gl.createBuffer(), t:gl.createTexture()};
    gl.bindBuffer(gl.ARRAY_BUFFER, f.g.p); gl.bufferData(gl.ARRAY_BUFFER, f.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, f.g.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, f.idx, gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, f.g.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, f.w, f.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.A.d);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  },
  render(gl, o){
    const G = this.G, M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16);   // matrix relative to O, in double precision
    for (let i = 0; i < 12; i++) W[i] = M[i];
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const cam = [...lonlat(...m.transform.getCameraLngLat().toArray()), m.transform.getCameraAltitude() * UZ];
    const usar = (p, at, paso) => { gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.u_m, false, W); if (p.u.u_cam) gl.uniform3f(p.u.u_cam, ...cam);
      for (const [n, k, de] of at) { gl.enableVertexAttribArray(p.a[n]); gl.vertexAttribPointer(p.a[n], k, gl.FLOAT, false, paso * 4, de * 4); } };
    const soltar = p => Object.values(p.a).forEach(a => gl.disableVertexAttribArray(a));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    if (capas.fuego) for (const f of F) {
      if (t < f.pt[0]) continue;
      if (!f.g) this.subir(gl, f);
      gl.bindBuffer(gl.ARRAY_BUFFER, f.g.p); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, f.g.i);
      usar(G.F, [["a_p", 3, 0], ["a_uv", 2, 3]], 5);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, f.g.t); gl.uniform1i(G.F.u.u_a, 0);
      gl.uniform2f(G.F.u.u_sz, f.w, f.h); gl.uniform1f(G.F.u.u_t, t); gl.uniform1f(G.F.u.u_seg, seg);
      gl.uniform1f(G.F.u.u_e, .62 + .5 * Math.min(1, Math.sqrt(frpSuave(f, t) / 700))); gl.uniform1f(G.F.u.u_q, capas.s2 ? 0 : 1);   // brighter with more measured energy
      gl.drawElements(gl.TRIANGLES, f.idx.length, gl.UNSIGNED_INT, 0); soltar(G.F);
    }
    if (capas.goes) {
      const k = Math.floor(t / 10);
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bg);
      if (k !== tocaGoes) { tocaGoes = k; const v = [], L = 1000 * UZ;   // 2 km squares
        for (const [x, la, lo, , z] of J.goes) if (Math.floor(x / 10) === k) { const [a, b] = lonlat(lo, la), h = (z + 60) * UZ, q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]; for (const [i, j] of q) v.push(a + i * L, b + j * L, h, (i + 1) / 2, (j + 1) / 2); }
        nGoes = v.length / 5; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); }
      if (nGoes) { gl.disable(gl.DEPTH_TEST); usar(G.C, [["a_p", 3, 0], ["a_uv", 2, 3]], 5); gl.drawArrays(gl.TRIANGLES, 0, nGoes); soltar(G.C); gl.enable(gl.DEPTH_TEST); }
    }
    if (capas.viirs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bv); usar(G.V, [["a_p", 3, 0], ["a_d", 2, 3]], 5);
      gl.uniform1f(G.V.u.u_t, t); gl.uniform1f(G.V.u.u_dpr, m.getPixelRatio()); gl.uniform1f(G.V.u.u_z, clamp((m.getZoom() - 9) / 3, .55, 1.5));
      gl.drawArrays(gl.POINTS, 0, this.nv); soltar(G.V);
    }
    if (nb) {
      gl.bindBuffer(gl.ARRAY_BUFFER, G.bp); gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, nb * 8), gl.DYNAMIC_DRAW);
      usar(G.P, [["a_p", 3, 0], ["a_r", 1, 3], ["a_c", 4, 4]], 8);
      gl.uniform2f(G.P.u.u_vp, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.uniform1f(G.P.u.u_max, G.max); gl.drawArrays(gl.POINTS, 0, nb); soltar(G.P);
    }
    gl.depthMask(true);
  }};

// smoke and sparks (illustration): amount from the GOES energy, drift from the ERA5 wind; dt = real seconds
const P3 = [0, 0, 0];
function particulas(dt){
  seg += dt; nb = 0;
  const w = clima(t), rad = w[3] * Math.PI / 180, vx = -Math.sin(rad), vy = Math.cos(rad), vv = 70 + 24 * w[2], mpp = 40075016 / 512 / 2 ** m.getZoom(), esc_ = clamp(mpp / 14, .45, 2.6), n = noche(t);
  if (capas.humo && dt > 0) for (const f of F) {
    const e = frpSuave(f, t); if (e < 1) continue;
    const b = hasta(f, t), a = Math.min(hasta(f, t - 100), Math.max(0, b - 160)); if (b - a < 1) continue;
    const s = Math.sqrt(Math.min(e, 2200) / 1000) * (MOVIL() ? .5 : 1);
    f.debe = (f.debe || 0) + dt * s * 150;
    while (f.debe >= 1) { f.debe--; if (hum.length >= MAXP) break;
      punto(f, a + Math.floor(Math.random() * (b - a)), P3);
      const ch = Math.random() < .42;
      hum.push({x:P3[0], y:P3[1], z:P3[2] + 15 * UZ, ch, v:0, d:ch ? .7 + Math.random() * 1.1 : 4 + Math.random() * 4.5, r:ch ? 11 + Math.random() * 11 : 60 + Math.random() * 60, k:.75 + Math.random() * .5, g:Math.random(), u:(Math.random() - .5) * 50, w:(Math.random() - .5) * 50}); }
  }
  let j = 0;
  for (const p of hum) {
    p.v += dt / p.d; if (p.v >= 1) continue;
    const s = dt * UZ;
    if (p.ch) { p.x += (vx * vv * .8 + p.u * 2.4 * Math.sin(seg * 9 + p.g * 40)) * s; p.y += (vy * vv * .8 + p.w * 2.4) * s; p.z += 260 * p.k * (1 - .5 * p.v) * s; }
    else { p.x += (vx * vv * p.k * (.45 + p.v) + p.u) * s; p.y += (vy * vv * p.k * (.45 + p.v) + p.w) * s; p.z += 185 * p.k * (1 - p.v) ** 1.4 * s; }
    hum[j++] = p;
  }
  hum.length = j;
  const pon = (x, y, z, r, cr, cg, cb, a) => { if (nb * 8 + 8 > buf.length) return; const i = nb++ * 8; buf[i] = x; buf[i + 1] = y; buf[i + 2] = z; buf[i + 3] = r * UZ; buf[i + 4] = cr; buf[i + 5] = cg; buf[i + 6] = cb; buf[i + 7] = a; };
  if (capas.fuego) for (const f of F) {   // glow over the newest pixels of the front
    const b = hasta(f, t), a = hasta(f, t - 75), q = 2 ** Math.max(0, Math.ceil(Math.log2((b - a) / 260 || 1))), e = .5 + .5 * Math.min(1, Math.sqrt(frpSuave(f, t) / 700));
    for (let i = Math.ceil(a / q) * q; i < b; i += q) { punto(f, i, P3); const k = Math.exp(-(t - f.pt[i]) / 45) * e * (.8 + .2 * Math.sin(seg * 7 + i)); pon(P3[0], P3[1], P3[2] + 20 * UZ, 95 * esc_, .42 * k, .15 * k, .02 * k, 0); }
  }
  if (capas.humo) {
    for (const p of hum) if (!p.ch) { const a = .30 * Math.min(1, p.v * 7) * (1 - p.v) ** 1.3, g = mez(.40, .74, Math.min(1, p.v * 1.7 + p.g * .25)) * (1 - .35 * n), ca = Math.max(0, 1 - p.v * 6) * .5; pon(p.x, p.y, p.z, p.r * (1 + 5.2 * p.v) * Math.max(.7, esc_), (g + ca) * a, (g * .96 + ca * .35) * a, g * .92 * a, a); }
    for (const p of hum) if (p.ch) { const a = (1 - p.v) * (.6 + .4 * Math.sin(seg * 30 + p.g * 60)); pon(p.x, p.y, p.z, p.r * esc_, a, a * mez(.7, .25, p.v), .12 * a, 0); }
  }
}

// ---------- sky ----------
function noche(x){   // 0 day … 1 night, from the height of the sun at the fire
  const d = fecha(x), n = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, de = -23.44 * Math.PI / 180 * Math.cos(2 * Math.PI * (n + 10) / 365), la = C.todo.c[1] * Math.PI / 180, H = ((d.getUTCHours() + d.getUTCMinutes() / 60) - 12) * Math.PI / 12;
  const alt = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(H)) * 180 / Math.PI; return clamp((3 - alt) / 11, 0, 1); }
const mc = (a, b, k) => { const q = [1, 3, 5].map(i => Math.round(mez(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), k))); return `rgb(${q})`; };
let cieloK = -1;
function cielo(){
  const n = noche(t), k = Math.round(n * 24); if (k === cieloK) return; cieloK = k;
  const at = 1 - Math.abs(n - .45) / .45, hor = n < .45 ? mc("#dfe7ee", "#f0a35e", clamp(at, 0, 1)) : mc("#f0a35e", "#141a2c", clamp((n - .45) / .55, 0, 1));
  m.setSky({"sky-color":mc("#6fa8dc", "#060913", n), "horizon-color":hor, "fog-color":hor, "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.72});
  $(".mapwrap").style.background = mc("#dfe7ee", "#141a2c", n);
}

// ---------- camera ----------
const meta = {c:null, z:0, b:0, p:0};
const cuadro = v => ({center:v.c, zoom:v.z - (MOVIL() ? 1 : 0), bearing:v.b, pitch:MOVIL() ? 52 : 60});
function director(){   // which place deserves the camera now: the fire that grows the most in the next hours
  const s = J.sismo && t > min(SISMO.t) - 25 && t < min(SISMO.t) + 60; if (s) return null;
  let g = null, mx = 0; for (const f of F) { const d = ha(f, t + vel * 5) - ha(f, t - vel * 2); if (d > mx * (f.id === meta.id ? .55 : 1.25)) { mx = Math.max(mx, d); g = f; } }
  return mx > 4 ? g : null; }
function camara(dt){
  if (!cine) return;
  const f = director(), v = f ? f.cfg : C.todo, c0 = m.getCenter(); meta.id = f?.id;
  const fr = f && frente(f, t), c = fr ? [mez(v.c[0], fr[0], .5), mez(v.c[1], fr[1], .5)] : v.c, q = cuadro(v), k = 1 - Math.exp(-dt * .85), giro = CALMA ? 0 : 13 * Math.sin(seg * .075);
  const b = m.getBearing(), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c0.lng, c[0], k), mez(c0.lat, c[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k * .7, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
const total = x => F.reduce((s, f) => s + ha(f, x), 0), totalMW = x => { let s = null; for (const f of F) { const v = frp(f, x); if (v != null) s = (s || 0) + v; } return s; };
function tablero(){
  const d = fecha(t), w = clima(t), mw = totalMW(t);
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${dia(d)} ${d.getUTCFullYear()}`; $("#rh").textContent = hh(d);
  $("#rha").textContent = nf(total(t)) + " ha"; $("#rmw").textContent = mw == null ? "sin señal" : nf(mw) + " MW";
  $("#flecha").setAttribute("transform", `rotate(${(w[3] + 180).toFixed(0)})`); $("#rv").textContent = nf(w[2]) + " km/h"; $("#rvd").textContent = "desde el " + RUMBO(w[3]);
  $("#fuegos").innerHTML = F.map(f => { const h = ha(f, t), q = frp(f, t), i = f.pt[0], a = t < i ? `Empieza el ${cuando(i)}` : q != null ? `GOES mide ${nf(q)} MW` : t > f.ultima + 60 ? `Último foco VIIRS: ${cuando(f.ultima)}` : "Arde sin señal en GOES (poco fuego o nubes)";
    return `<div class="fu"><b>${esc(f.cfg.n)}</b><b>${nf(h)} ha</b><div class="bar"><i style="width:${(100 * h / f.ha).toFixed(1)}%"></i></div><small>${a}</small></div>`; }).join("");
  const c = [["Temperatura", nf(w[0], 1) + " °C"], ["Humedad relativa", nf(w[1]) + " %", w[1] < 30], ["Viento", nf(w[2]) + " km/h"], ["Ráfaga", nf(w[4]) + " km/h"], ["Déficit de vapor", nf(w[5], 1) + " kPa", w[5] > 3], ["Humedad del suelo", nf(w[7] * 100) + " %"]];
  $("#met").innerHTML = c.map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join("");
  const k = d.toISOString().slice(0, 10), i = J.clima.fwi[k];
  if (i && $("#fwi").dataset.k !== k) { $("#fwi").dataset.k = k; const cl = ["muy bajo", "bajo", "moderado", "alto", "muy alto", "extremo"][[5.2, 11.2, 21.3, 38, 50].filter(x => i[5] >= x).length];
    $("#fwi").innerHTML = [["FWI: " + cl, nf(i[5]), i[5] >= 38], ["Material fino (FFMC)", nf(i[0]), i[0] >= 90], ["Sequía (DC)", nf(i[2])], ["Propagación inicial (ISI)", nf(i[3], 1)], ["Combustible (BUI)", nf(i[4])], ["Lluvia, 30 días antes", nf(J.clima.lluvia30) + " mm"]].map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join(""); }
  estaciones();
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
  $("#clh").innerHTML = "Valores por hora de ERA5 en la celda del incendio (unos 28 km). Estaciones IDEAM en este momento: " + L.map(q => `${esc(nom(q.e.n))}: ${q.x || "sin dato publicado"}`).join("; ") + ".";
  if (capas.est) { if (!marcasE.length) marcasE = L.map(({e}) => { const el = document.createElement("div"); el.className = "est"; return new maplibregl.Marker({element:el, anchor:"bottom"}).setLngLat([e.lon, e.lat]).addTo(m); });
    L.forEach((q, i) => marcasE[i].getElement().textContent = `${nom(q.e.n)}: ${q.x || "sin dato"}`); }
  else if (marcasE.length) { marcasE.forEach(x => x.remove()); marcasE = []; }
}

// ---------- charts ----------
function lienzo(c){ const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d; const g = c.getContext("2d"); g.scale(d, d); g.font = "11px system-ui,sans-serif"; return [g, w, h]; }
let fondoT, fondoC;
const copia = c => { const o = document.createElement("canvas"); o.width = c.width; o.height = c.height; o.getContext("2d").drawImage(c, 0, 0); return o; };
function dibT(){
  const c = $("#cg"), [g, w, h] = lienzo(c), X = x => x / J.fin * w, y1 = h - 17, al = y1 - 15;
  for (let x = 0; x < J.fin; x += 30) { const n = noche(x); if (n > .02) { g.fillStyle = `rgba(4,6,14,${.6 * n})`; g.fillRect(X(x), 0, X(30) + .6, y1); } }
  const mx = Math.max(...J.frpT.map(p => p[1]), 1), ht = F.reduce((s, f) => s + f.ha, 0), bw = Math.max(1, X(10));
  g.fillStyle = "#ff7a1a"; for (const [x, v] of J.frpT) { const q = Math.max(1, v / mx * al); g.fillRect(X(x), y1 - q, bw, q); }
  g.strokeStyle = "#7fd1ff"; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= w; i += 1.5) { const y = y1 - total(i / w * J.fin) / ht * al; i ? g.lineTo(i, y) : g.moveTo(i, y); } g.stroke();
  g.fillStyle = "#ffe08a"; for (const x of new Set(J.pasos)) { g.beginPath(); g.arc(X(x), 6, 2.2, 0, 7); g.fill(); }
  g.fillStyle = "#aeb8c8"; g.textBaseline = "bottom"; const dias = J.fin / 1440, off = ((T0 % 864e5) / 6e4), sal = w / dias < 38 ? 2 : 1;
  for (let x = off ? 1440 - off : 0, i = 0; x < J.fin; x += 1440, i++) { g.fillStyle = "#3a4456"; g.fillRect(X(x), 0, 1, y1 + 4); if (i % sal === 0 && X(x) < w - 34) { g.fillStyle = "#c5ccd8"; g.textAlign = "left"; g.fillText(dia(fecha(x)), X(x) + 3, h); } }
  g.textAlign = "right"; g.textBaseline = "top"; g.fillStyle = "rgba(16,21,31,.72)"; g.fillRect(w - 112, 23, 112, 32); g.fillStyle = "#ffb27a"; g.fillText(`máx. ${nf(mx)} MW`, w - 4, 26); g.fillStyle = "#9fdcff"; g.fillText(`${nf(ht)} ha en total`, w - 4, 39);
  if (J.sismo) { const x = X(min(SISMO.t)); g.fillStyle = "#d9a6ff"; g.fillRect(x - 1, 0, 2, y1); g.textAlign = "left"; g.fillText("Sismo M 7,4", x + 5, 12); }
  fondoT = copia(c); cursor();
}
function cursor(){
  const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondoT, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / J.fin * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}
function dibC(){
  const c = $("#cl"), [g, w, h] = lienzo(c), H = J.clima.h, L = 34, f = [[0, "#d9480f", "°C"], [1, "#1971c2", "%"], [2, "#2b8a3e", "km/h"]], a = h / 3;
  f.forEach(([k, col], i) => { const v = H.map(r => r[k]), lo = Math.min(...v), hi = Math.max(...v), y = q => i * a + a - 7 - (q - lo) / (hi - lo || 1) * (a - 14);
    g.fillStyle = "#eef0f3"; g.fillRect(L, i * a + a - 3, w - L, 1); g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); v.forEach((q, j) => { const x = L + j / (H.length - 1) * (w - L); j ? g.lineTo(x, y(q)) : g.moveTo(x, y(q)); }); g.stroke();
    g.fillStyle = "#5b6574"; g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(nf(hi), L - 6, y(hi) + 2); g.fillText(nf(lo), L - 6, y(lo) - 1); });
  fondoC = copia(c); cursorC(); }
function cursorC(){ const c = $("#cl"), g = c.getContext("2d"), d = c.width / c.clientWidth || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondoC, 0, 0); g.fillStyle = "#1d2430"; g.fillRect((34 + t / J.fin * (c.clientWidth - 34)) * d, 0, 1.5 * d, c.height); }

// ---------- earthquake inset ----------
function insetSismo(){
  const W = 216, Hh = 170, lo = [-76.75, -74.45], la = [3.55, 5.45], X = x => (x - lo[0]) / (lo[1] - lo[0]) * W, Y = y => (la[1] - y) / (la[1] - la[0]) * Hh;
  const p = (window.TOLIMA_DEP || []).flatMap(g => g).map(r => "M" + r.map(([y, x]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join("L") + "Z").join(""), ex = X(SISMO.lon), ey = Y(SISMO.lat), [sx, sy] = [X(-75.0947), Y(4.13414)];
  $("#inset").innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Epicentro del sismo y San Luis"><circle class="onda" cx="${ex}" cy="${ey}" r="2"/><circle class="onda" cx="${ex}" cy="${ey}" r="2"/><circle class="onda" cx="${ex}" cy="${ey}" r="2"/>
    <path d="${p}" fill="#ffffff14" stroke="#ffffff80" stroke-width=".8"/><path d="M${ex},${ey}L${sx},${sy}" stroke="#ffffff90" stroke-dasharray="3 3"/><text x="${(ex + sx) / 2 + 6}" y="${(ey + sy) / 2 - 4}" fill="#fff" font-size="10.5">152 km</text>
    <circle cx="${ex}" cy="${ey}" r="4.5" fill="#d9a6ff"/><text x="${ex - 2}" y="${ey - 9}" fill="#e8ccff" font-size="11" font-weight="600">Epicentro</text><circle cx="${sx}" cy="${sy}" r="3.5" fill="#ff7a1a"/><text x="${sx + 7}" y="${sy + 4}" fill="#fff" font-size="11" font-weight="600">San Luis</text><text x="${X(-75.2)}" y="${Y(4.75)}" fill="#ffffff90" font-size="10">Tolima</text></svg>
    <b>Sismo M 7,4</b>, 7:34 a. m.<br>103 km de profundidad (SGC). Referencia en el tiempo, no causa.`;
  $("#sismo").hidden = false;
  $("#sismo").innerHTML = `<h2>Sismo de referencia</h2><table><tr><td>Magnitud</td><td>7,4</td></tr><tr><td>Hora</td><td>10 ago, 7:34 a. m.</td></tr><tr><td>Epicentro</td><td>San José del Palmar (Chocó)</td></tr><tr><td>Profundidad</td><td>103 km</td></tr><tr><td>Distancia a San Luis</td><td>152 km al epicentro</td></tr><tr><td>Intensidad estimada en San Luis</td><td>5,3 (moderada)</td></tr></table>
    <p class="hint">Magnitud, hora y profundidad: <a href="${SISMO.sgc}" target="_blank" rel="noopener">Servicio Geológico Colombiano</a>. Punto del epicentro, distancia e intensidad: <a href="${SISMO.url}" target="_blank" rel="noopener">USGS</a>. El primer foco VIIRS de La Flor es de las ${hh(fecha(F[0].primera))}, cinco horas después. Los datos no permiten decir que haya relación.</p>`;
}

// ---------- static texts ----------
function textos(){
  const d = J.fuegos.reduce((s, f) => s + f.ha, 0), S = ["Baja", "Moderada baja", "Moderada alta", "Alta"], K = ["#f6d38b", "#f0993e", "#cf4a1f", "#6d1410"];
  $("#res").innerHTML = J.fuegos.map((f, k) => { const s = f.sev.reduce((a, b) => a + b, 0) || 1;
    return `<p style="margin:${k ? 14 : 0}px 0 2px"><b>${esc(C.fuegos[f.id].n)}: ${nf(f.ha)} ha</b><br><span class="hint">${esc(C.fuegos[f.id].s)}</span></p><div class="sev">${f.sev.map((v, i) => `<i style="width:${100 * v / s}%;background:${K[i]}" title="${S[i]}: ${nf(v)} ha"></i>`).join("")}</div>
      <p class="hint">Pendiente típica ${f.pend[0]}° (lo más empinado pasa de ${f.pend[1]}°). Se quemó: ${f.cob.map(([n, v]) => `${n.toLowerCase()} ${nf(100 * v / f.ha)} %`).join(", ")}.</p>`; }).join("") +
    `<div class="ley" style="margin-top:8px">${S.map((n, i) => `<span><i style="background:${K[i]};height:10px;width:10px;vertical-align:-1px"></i>${n}</span>`).join("")}</div>
    <table style="margin-top:12px"><tr><th>Quién lo calcula</th><th>Área</th></tr><tr><td>Esta página, con Sentinel-2</td><td>${nf(d)} ha</td></tr>${C.rep.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table><p class="hint">Las cifras de prensa y autoridades son de cada momento y pueden incluir otros focos del municipio.</p>`;
  const f2 = s => `${+s.slice(6)} ${MES[+s.slice(4, 6) - 1]}`;
  $("#s2h").textContent = `Antes: ${J.s2.antes.map(f2).join(", ")}. Después: ${J.s2.despues.map(f2).join(", ")}. Se usa la primera fecha sin nubes en cada punto.`;
  $("#fwih").innerHTML = `Índice meteorológico de peligro de incendios (sistema canadiense), calculado a mediodía con ERA5 y con las clases europeas de EFFIS. ` + (J.sismo ? "Sale bajo porque ERA5 suma 56 mm de lluvia en los 30 días anteriores en toda la celda; no refleja lo que pasó en cada ladera." : `Antes del incendio hubo ${J.clima.secos} días seguidos con menos de 5 mm.`);
  $("#fte").innerHTML = `<p><b>Qué es medido</b></p><ul>
    <li><b>Focos VIIRS de 375 m</b> (${nf(J.viirs.length)} en la zona): satélites NOAA-20, NOAA-21 y Suomi-NPP, archivo definitivo de <a href="https://firms.modaps.eosdis.nasa.gov/" target="_blank" rel="noopener">NASA FIRMS</a>.</li>
    <li><b>Energía del fuego</b>: ${J.sat === "goes16" ? "GOES-16" : "GOES-19"}, cada 10 minutos (${nf(J.goes_img)} imágenes), producto FDC de <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA</a>. Es la potencia que irradia el fuego en megavatios.</li>
    <li><b>Área y severidad</b>: diferencia del índice NBR entre imágenes Sentinel-2 (Copernicus) de antes y después, con los umbrales del USGS.</li>
    <li><b>Tiempo atmosférico</b>: ERA5 (ECMWF, Copernicus) por hora y estaciones del <a href="https://www.datos.gov.co" target="_blank" rel="noopener">IDEAM</a>. ${J.sismo ? "El IDEAM no tiene publicados datos del Tolima entre el 1 y el 11 de agosto de 2026; por eso el día 10 solo hay ERA5." : "Se usan Mesa de Pole y Valle de San Juan; otras estaciones traen la hora corrida en esos días y se dejaron por fuera."}</li>
    <li><b>Relieve</b>: Copernicus DEM GLO-30 (30 m), a altura real. <b>Cobertura</b>: ESA WorldCover 2021. <b>Fondo</b>: Esri World Imagery. <b>Lugares</b>: OpenStreetMap.</li></ul>
    <p><b>Qué es estimado</b></p><ul>
    <li>La hora en que el fuego llegó a cada punto se calcula con los focos VIIRS más cercanos (método de Parks, 2014). VIIRS pasa pocas veces al día: entre un paso y otro, el avance se reparte según la energía que midió GOES. No es un modelo de propagación.</li>
    <li>Los colores del terreno muestran el tiempo desde que llegó el fuego: amarillo (menos de media hora), naranja (hasta dos horas), rojo (hasta unas ocho) y luego quemado.</li>
    <li>${J.sismo ? "El área es solo la quemada después de las 10:25 a. m. del 10 de agosto, hora de la imagen de antes." : "Los focos bajo nubes o entre pasos no se ven."}</li></ul>
    <p><b>Qué es ilustración</b></p><ul><li>El humo, las chispas y el parpadeo. La cantidad sigue la energía medida y el rumbo sigue el viento, pero la forma no está medida.</li></ul>`;
  // satellite facts for the chronology come from the data itself
  const pk = f => f.frp.reduce((a, b) => b[1] > a[1] ? b : a), sat = J.sat === "goes16" ? "GOES-16" : "GOES-19";
  const A = C.bit.map(([q, x, f, u, soloDia, k]) => { const T = min(q); return {t:T, x, f, u, k, q:q.length <= 10 || soloDia ? dia(fecha(min(q.length <= 10 ? q : q))) : cuando(T)}; });
  for (const b of A) if (b.t >= J.fin - 2) b.q = "23 y 24 sep";
  for (const f of F) { const [x, v] = pk(f);
    A.push({t:f.primera, x:`Primer foco VIIRS en ${f.cfg.n}.`, f:"VIIRS (NASA FIRMS)", q:cuando(f.primera)}, {t:x, x:`Máxima energía en ${f.cfg.n}: ${nf(v)} MW.`, f:sat + " (NOAA)", q:cuando(x)}, {t:f.ultima, x:`Último foco VIIRS en ${f.cfg.n}. Área final: ${nf(f.ha)} ha.`, f:"VIIRS y Sentinel-2", q:cuando(f.ultima)}); }
  BIT = A.sort((a, b) => a.t - b.t);
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q)}</span><span>${b.k === "sismo" ? "〰️ " : ""}${esc(b.x)}</span></button><span class="src">${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a>` : `<span class="hint">${esc(b.f)}</span>`}</span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { ir(BIT[+b.dataset.i].t + 1); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
}

// ---------- map ----------
function mapa(){
  const E = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", T = Relieve.fuente(13);
  const [w, s, e, n] = J.s2.o, q = [[w, n], [e, n], [e, s], [w, s]];
  m = new maplibregl.Map({container:"map", style:{version:8, sources:{sat:{type:"raster", tiles:[E], tileSize:256, maxzoom:17, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics"}, dem:T, som:T,
      antes:{type:"image", url:DIR + "antes.webp", coordinates:q}, despues:{type:"image", url:DIR + "despues.webp", coordinates:q}},
    layers:[{id:"fondo", type:"background", paint:{"background-color":"#3b4a37"}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":200, "raster-saturation":-.08}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.22, "hillshade-shadow-color":"#1c2430"}},
      ...["antes", "despues"].map(id => ({id, type:"raster", source:id, layout:{visibility:"none"}, paint:{"raster-fade-duration":0}}))], terrain:{source:"dem", exaggeration:1}},
    ...cuadro(C.todo), maxPitch:78, minZoom:8.5, maxZoom:16.5, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  window.simInc = {m, ir, get t(){ return t; }, F, J, particulas, pausa:() => reproducir(false)};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  for (const [x, la, lo, k] of C.lugares) if (!MOVIL() || k) etiqueta(x, lo, la, k || "");
  for (const f of F) etiqueta(f.cfg.n, ...f.cfg.et, "f");
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  m.on("click", toque); m.on("rotate", () => $("#brujula").setAttribute("transform", `rotate(${(-m.getBearing()).toFixed(0)})`));
  return new Promise(ok => m.isStyleLoaded() ? ok() : m.once("style.load", ok)).then(() => { m.addLayer(capaFuego); m.once("idle", () => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
function etiqueta(x, lo, la, k){ const el = document.createElement("div"); el.className = "lug " + k; el.textContent = x; new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.92}).setLngLat([lo, la]).addTo(m); }
function toque(e){
  if (!capas.viirs) return; let g = null, d = 16;
  for (const r of J.viirs) { if (r[0] > t || t - r[0] > 1440) continue; const p = m.project([r[2], r[1]]), q = Math.hypot(p.x - e.point.x, p.y - e.point.y); if (q < d) { d = q; g = r; } }
  if (g) new maplibregl.Popup({maxWidth:"240px"}).setLngLat([g[2], g[1]]).setHTML(`<b>Foco VIIRS</b><br>${cuando(g[0])}<br>Satélite ${{N20:"NOAA-20", N21:"NOAA-21", SNPP:"Suomi-NPP"}[g[4]]}<br>Energía: ${nf(g[3], 1)} MW<br>${nf(g[1], 4)}, ${nf(g[2], 4)} · ${nf(g[5])} m s. n. m.`).addTo(m);
}

// ---------- time ----------
let ult = 0, hud = 0, ref = 0;
function pintar(todo){
  cielo(); cursor(); bitacora(); $("#brujula").setAttribute("transform", `rotate(${(-m.getBearing()).toFixed(0)})`); const a = performance.now();
  if (todo || a - hud > 160) { hud = a; tablero(); cursorC(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", cuando(t));
    if (J.sismo) { const s = min(SISMO.t), v = t >= s - 1 && t < s + 300; $("#inset").hidden = !v; $("#inset").classList.toggle("vivo", v && t < s + 90); } }
  m.triggerRepaint();
}
function ir(x){ t = clamp(x, 0, J.fin); hum.length = 0; for (const f of F) f.debe = 0; seg += .001; if (!play) { for (let i = 0; i < 24; i++) particulas(.16); } pintar(true); }
function reproducir(v){ if (v && t >= J.fin - 1) ir(0); play = v; ult = 0; $("#play").textContent = v ? "⏸ Pausa" : "▶ Reproducir"; if (!v) $("#sub").classList.remove("on"); if (v) requestAnimationFrame(paso); }
function paso(a){
  if (!play) return; requestAnimationFrame(paso);
  if (ult && a - ult < (MOVIL() ? 30 : 12)) return;   // phones: about 30 frames per second
  const dt = Math.min(.1, ult ? (a - ult) / 1000 : .016); ult = a;
  // the minutes around the earthquake go slower, so it can be read
  const s = J.sismo ? min(SISMO.t) : -1e9, lento = t > s - 12 && t < s + 26 ? .13 : 1; ref = mez(ref || 1, lento, 1 - Math.exp(-dt * 5));
  t = Math.min(J.fin, t + dt * vel * ref); if (subT > 0 && (subT -= dt) <= 0) $("#sub").classList.remove("on");
  particulas(dt); camara(dt); pintar(false); if (t >= J.fin) { reproducir(false); pintar(true); }
}

function controles(){
  $("#vel").innerHTML = [[20, "20 min / s"], [60, "1 hora / s"], [180, "3 horas / s"], [360, "6 horas / s"]].map(([v, n]) => `<option value="${v}"${v === vel ? " selected" : ""}>${n}</option>`).join("");
  $("#vel").onchange = e => vel = +e.target.value; $("#play").onclick = () => reproducir(!play); $("#cine").onclick = () => ponCine(!cine);
  $("#rango").max = J.fin; $("#rango").oninput = e => ir(+e.target.value);
  const g = $("#graf"), mv = e => { const r = g.getBoundingClientRect(); ir((e.clientX - r.left) / r.width * J.fin); };
  g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); mv(e); g.onpointermove = mv; }); for (const k of ["pointerup", "pointercancel"]) g.addEventListener(k, () => g.onpointermove = null);
  addEventListener("keydown", e => { if (e.code === "Space" && !/INPUT|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName)) { e.preventDefault(); reproducir(!play); } });
  const V = [["todo", "Todo", C.todo], ...F.map(f => [f.id, f.cfg.n, f.cfg])];
  $("#vistas").innerHTML = V.map(([k, n]) => `<button type="button" data-v="${k}">${esc(n)}</button>`).join("");
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (!b) return; ponCine(false); marcarVista(b.dataset.v); m.flyTo({...cuadro(V.find(v => v[0] === b.dataset.v)[2]), duration:CALMA ? 0 : 1800}); };
  for (const [id, k] of [["cFuego", "fuego"], ["cHumo", "humo"], ["cViirs", "viirs"], ["cGoes", "goes"], ["cEst", "est"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; tocaGoes = -1; if (!play) particulas(0); pintar(true); }; }
  $("#s2").onclick = e => { const b = e.target.closest("button"); if (!b) return; capas.s2 = b.dataset.s; $("#s2").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); for (const k of ["antes", "despues"]) m.setLayoutProperty(k, "visibility", capas.s2 === k ? "visible" : "none"); m.triggerRepaint(); };
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { dibT(); dibC(); }, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; });
}

(async () => {
  J = await fetch(DIR + "evento.json").then(r => { if (!r.ok) throw new Error("evento.json " + r.status); return r.json(); });
  T0 = Date.parse(J.t0 + ":00Z");   // local time of Colombia handled as if it were UTC
  J.sismo = EVID === "san-luis-2026"; F = J.fuegos;
  const o = maplibregl.MercatorCoordinate.fromLngLat(C.todo.c); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits();
  await Promise.all([...F.map(cargarFuego), J.sismo && new Promise(ok => { const s = document.createElement("script"); s.src = "limites-tolima.js"; s.onload = s.onerror = ok; document.head.appendChild(s); })]);
  const S = new Map(); for (const f of F) for (const [x, v] of f.frp) S.set(x, (S.get(x) || 0) + v); J.frpT = [...S].sort((a, b) => a[0] - b[0]);
  // VIIRS passes with fire inside the scars, for the dots of the time bar
  J.pasos = J.viirs.filter(r => F.some(f => { const c = maplibregl.MercatorCoordinate.fromLngLat([r[2], r[1]]), x = c.x * 2 * R - R, y = R - c.y * 2 * R; return x > f.esq[0] && x < f.esq[0] + f.w * f.res && y < f.esq[1] && y > f.esq[1] - f.h * f.res; })).map(r => Math.round(r[0] / 15) * 15);
  textos(); controles(); if (J.sismo) insetSismo();
  await mapa(); dibT(); dibC(); ir(clamp(+params.get("t") || 0, 0, J.fin)); $("#carga").classList.add("fin");
  if (!params.has("t") && !CALMA) m.once("idle", () => { if (!play && t === 0) reproducir(true); });
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
