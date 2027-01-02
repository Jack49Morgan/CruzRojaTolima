/* 🌊 Simulación de la inundación del río Sinú en Montería, febrero de 2026 (simulacion-monteria.html).
   MapLibre (vendor) + relief at true height (1×) + Esri imagery. One custom WebGL layer (capaAgua) draws the water on its own mesh
   (relieve.png) from agua1.png and agua2.png; their channels are explained in tools/simulacion_monteria.py.
   Measured or published: the three flood states (Copernicus EMSR865), the UNOSAT extents, Urrá by the hour, IDEAM, XM.
   Calculated here: only the transition between two satellite passes, and the page says so while it is on screen.
   Time t = hours since 2026-01-30 00:00 hora Colombia. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k;
const MOVIL = () => innerWidth <= 820, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const DIR = "data/simulacion/monteria-2026/", VER = "?v=2", FIN = 720, T0 = Date.UTC(2026, 0, 30), INICIO = 48;   // INICIO: 1 Feb 00:00, when the inflow to Urrá jumps
const MON = "0013067020", PRESA = [-76.2031, 8.0142];

const VISTAS = {
  region:{n:"Todo el valle", c:[-75.9, 8.62], z:8.8, b:0, p:25},
  presa:{n:"Urrá", c:[-76.17, 8.06], z:11.6, b:20, p:58},
  tierralta:{n:"Tierralta", c:[-76.085, 8.2], z:11.5, b:10, p:52},
  monteria:{n:"Montería", c:[-75.915, 8.735], z:11.3, b:-12, p:52},
  lorica:{n:"Lorica", c:[-75.78, 9.17], z:10.9, b:0, p:48},
  nubes:{n:"☁️ Nubes", c:[-75.95, 8.5], z:8.5, b:-20, p:66}};
const LUG = [["Montería", -75.8814, 8.7514, "g"], ["Tierralta", -76.0594, 8.1719, "g"], ["Santa Cruz de Lorica", -75.8136, 9.2364, "g"], ["Valencia", -76.1467, 8.2583], ["Cereté", -75.7933, 8.8853], ["San Pelayo", -75.8367, 8.9597], ["Cotorra", -75.7864, 9.0401], ["Ciénaga Grande", -75.69, 9.13, "r"]];
// colours by depth: the classes Copernicus publishes
const PROF = [["#8fd0f0", "Menos de 0,5 m"], ["#4ba3dc", "0,5 a 1 m"], ["#1f6fb8", "1 a 2 m"], ["#0c3a78", "Más de 2 m"]];

// official totals of each satellite pass (Copernicus EMSR865, AOI 01)
const CEMS = [{q:"2 feb, 6:14 p. m.", ha:66557.1, viv:35.3, via:521.7}, {q:"8 feb, 6:14 p. m.", ha:68996.4, viv:47.3, via:299.9}, {q:"14 feb, 5:50 a. m.", ha:50383.5, viv:16.5, via:175.6}];
// Montería: readings the mayor published (Campanos gauge, next to the Puente Metálico). [t, metres, source, url]
const ALC = [[106.3, 6.00, "La Lengua Caribe", "https://lalenguacaribe.co/2026/monteria/el-rio-sinu-continua-en-ascenso-y-ya-alcanzo-600-m-en-la-estacion-campanos-ultimo-informe-por-parte-del-alcalde-hugo-kerguelen/"],
  [114.5, 5.52, "Chicanoticias", "https://www.chicanoticias.com/2026/02/04/rio-sinu-alcalde-2/"], [116, 5.54], [120, 5.58], [125, 5.58],
  [164, 5.79, "El Heraldo", "https://www.elheraldo.co/cordoba/2026/02/06/en-monteria-mantienen-el-monitoreo-permanente-al-rio-sinu/"], [174, 5.79, "Chicanoticias", "https://www.chicanoticias.com/2026/02/06/rio-sinu-alcalde-3/"],
  [300, 5.33, "La Razón", "https://larazon.co/rio-sinu-registra-descenso-gradual-tras-alcanzar-pico-de-5-33-metros-reporto-el-alcalde/"], [348, 4.66, "Chicanoticias", "https://www.chicanoticias.com/2026/02/13/nivel-del-rio-sinu-y-urra/"]];

const U_CEMS = "https://rapidmapping.emergency.copernicus.eu/EMSR865/", U_URRA = "https://hidrologia.urra.com.co/", U_UNO = "https://experience.arcgis.com/experience/c0b5805f24f647c58ff5f934a498eabb/page/UNOSAT";
// documented facts: t, text, source, url, label of the time, big. Those built from the Urrá series are added in textos()
const BIT = [
  [90.23, "Primera imagen de radar: 66.557 hectáreas inundadas entre Urrá y Lorica.", "Copernicus EMSR865", U_CEMS, "", 1],
  [106.3, "El Sinú llega a 6,00 m en el puente Metálico de Montería, según el alcalde.", "La Lengua Caribe", ALC[0][3], "3 feb, en la mañana"],
  [164, "El río está en 5,79 m en Montería.", "El Heraldo", ALC[5][3]],
  [180, "El IDEAM calcula que el agua que descarga Urrá tarda unas 11 horas en llegar a Montería.", "IDEAM, boletín 015", "https://ideam.gov.co/sites/default/files/prensa/boletines/2026-02-06/015_ce_seguimiento_y_pronostico_hidrologico_por_creciente_del_rio_sinu.pdf", "6 feb"],
  [222, "La Alcaldía ordena evacuar las carreras 7W a 9W: 13 barrios de la margen izquierda.", "Alcaldía de Montería", "https://www.monteria.gov.co/publicaciones/6053/alcalde-de-monteria-hugo-kerguelen-solicita-evacuacion-inmediata-de-las-carreras-7w-a-9w-de-la-margen-izquierda/", "8 feb", 1],
  [234.23, "Segunda imagen de radar: 68.996 hectáreas, la mayor extensión de las tres.", "Copernicus EMSR865", U_CEMS, "", 1],
  [252, "La ANLA abre un proceso sancionatorio a Urrá por mantener el embalse por encima del nivel máximo permitido.", "ANLA", "https://www.anla.gov.co/noticias-anla/la-evidencia-tecnica-que-tiene-la-anla-sobre-el-sostenido-sobrepaso-del-embalse-de-urra", "9 feb"],
  [276, "El alcalde informa que el 12 % del municipio está inundado y que hay más de 5.300 personas en albergues.", "Infobae", "https://www.infobae.com/colombia/2026/02/10/el-12-de-monteria-permanece-inundado-tras-intensas-lluvias-la-ciudad-resiste-la-peor-emergencia-climatica-en-decadas/", "10 feb"],
  [300, "Nuevo aumento: el río llegó a 5,33 m en Montería y empieza a bajar.", "La Razón", ALC[7][3], "11 feb"],
  [365.83, "Tercera y última imagen de radar: 50.384 hectáreas siguen inundadas.", "Copernicus EMSR865", U_CEMS, "", 1]]
  .map(([t, x, f, u, q, g]) => ({t, x, f, u, q, g}));

let NB = null, D, K, RG, S2, ED, A1, A2, m, t = 0, play = false, cine = true, vel = 6, seg = 0, URRA, MUE;
const capas = {agua:"cems", nubes:true, ir:false, est:true, edif:true, mun:true, s2:""};
const MES = ["ene", "feb"], DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const fecha = x => new Date(T0 + Math.round(x * 60) * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const dm = x => { const d = fecha(x); return `${d.getUTCDate()} ${MES[d.getUTCMonth()] || "mar"}`; }, cuando = x => `${dm(x)}, ${hh(fecha(x))}`;

// ---------- data access ----------
const ult1 = (s, x) => { let r = null; for (const p of s) { if (p[0] > x) break; r = p; } return r; };
const urra = x => ult1(URRA, x) || URRA[0];
const lluvia = (c, x, w) => D.est[c].s.reduce((s, [a, v]) => a > x - w && a <= x ? s + v : s, 0);
const nivelMon = x => { const i = ult1(D.est[MON].s, x); if (i && x - i[0] < 6) return {v:i[1], t:i[0], f:"IDEAM"}; const a = ult1(ALC, x); return a && x - a[0] < 60 ? {v:a[1], t:a[0], f:"Alcaldía"} : null; };
const nivelEst = (c, x) => { const i = ult1(D.est[c].s, x); return i && x - i[0] < 6 ? i[1] : null; };
// state of the water: a → b mixed by k (−1 = dry, before the flood)
function estado(x){ const E = K.estados.map(e => e.t);
  if (x <= INICIO) return {a:-1, b:-1, k:0}; if (x < E[0]) return {a:-1, b:0, k:(x - INICIO) / (E[0] - INICIO)};
  for (let i = 0; i < 2; i++) if (x < E[i + 1]) return {a:i, b:i + 1, k:(x - E[i]) / (E[i + 1] - E[i])}; return {a:2, b:2, k:0, fin:true}; }
function origen(x){ const i = K.estados.findIndex(e => Math.abs(e.t - x) <= .5); if (i >= 0) return `🛰️ Medido el ${CEMS[i].q}`; const e = estado(x);
  return e.fin ? "Última medición: 14 feb" : e.b < 0 ? "Antes de la inundación" : e.a < 0 ? "Calculado hasta la imagen del 2 feb" : `Calculado entre el ${CEMS[e.a].q.split(",")[0]} y el ${CEMS[e.b].q.split(",")[0]}`; }
// Mixing two passes keeps more water than either of them. CORTE raises the wet limit so that the area drawn goes evenly from one official total to the other
const PASOS = 24, CORTE = [];
const cuenta = (a, b, k, u) => { let n = 0; for (let i = 0; i < MUE.length; i += 3) if (MUE[i + a] * (1 - k) + MUE[i + b] * k >= u) n++; return n; };
function calibrar(){ for (let a = 0; a < 2; a++) { const n0 = cuenta(a, a, 0, 64), n1 = cuenta(a + 1, a + 1, 0, 64), L = CORTE[a] = [0];
  for (let j = 1; j < PASOS; j++) { let lo = 34, hi = 124; for (let v = 0; v < 7; v++) { const u = (lo + hi) / 2; cuenta(a, a + 1, j / PASOS, u) > mez(n0, n1, j / PASOS) ? lo = u : hi = u; } L.push((lo + hi) / 2 - 64); } L.push(0); } }
function corteAgua({a, b, k}){ if (a < 0 || a === b) return 0; const x = k * PASOS, i = Math.min(PASOS - 1, x | 0); return mez(CORTE[a][i], CORTE[a][i + 1], x - i); }

async function png(u){
  const im = await createImageBitmap(await (await fetch(DIR + u + VER)).blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close();
  const q = new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer); c.width = c.height = 0; return q;
}
const R = 20037508.342789244, merX = x => (x + R) / (2 * R), merY = y => (R - y) / (2 * R);
let O, UZ, MALLA;
function armarMalla(Z){
  const [mw, mh, paso] = K.malla, [X0, Y1] = K.esq, pos = new Float32Array(mw * mh * 5), idx = [], q = paso / K.res;
  for (let j = 0, k = 0; j < mh; j++) for (let i = 0; i < mw; i++) { const o = (j * mw + i) * 4;
    pos[k++] = merX(X0 + i * paso) - O[0]; pos[k++] = merY(Y1 - j * paso) - O[1]; pos[k++] = (Z[o] * 256 + Z[o + 1]) / 8 * UZ; pos[k++] = i * q / K.w; pos[k++] = j * q / K.h; }
  const moja = new Uint8Array(mw * mh);   // cells with water at some moment, plus their neighbours
  for (let y = 0; y < K.h; y++) for (let x = 0; x < K.w; x++) { const o = (y * K.w + x) * 4; if (A1[o] > 63 || A1[o + 1] > 63 || A1[o + 2] > 63 || A2[o] || A2[o + 2]) moja[(y / q | 0) * mw + (x / q | 0)] = 1; }
  for (let j = 0; j < mh - 1; j++) for (let i = 0; i < mw - 1; i++) { let hay = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) hay |= moja[(j + b) * mw + i + a] || 0;
    if (hay) { const a = j * mw + i; idx.push(a, a + 1, a + mw, a + 1, a + mw + 1, a + mw); } }
  MALLA = {pos, idx:new Uint32Array(idx)};
  const s = []; for (let y = 1; y < K.h; y += 2) for (let x = 1; x < K.w; x += 2) { const o = (y * K.w + x) * 4; if (A1[o] > 63 || A1[o + 1] > 63 || A1[o + 2] > 63) s.push(A1[o], A1[o + 1], A1[o + 2]); } MUE = Uint8Array.from(s); calibrar();
}

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const VS = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
void main(){ v_uv = a_uv; vec4 c = u_m * vec4(a_p, 1.), f = u_m * vec4(a_p + (u_cam - a_p) * .025, 1.); gl_Position = vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const FS = `precision highp float; uniform sampler2D u_a, u_b; uniform vec2 u_sz; uniform vec3 u_pa, u_pb, u_c0, u_c1, u_c2, u_c3; uniform float u_k, u_seg, u_modo, u_bit, u_gris, u_loc, u_corte; varying vec2 v_uv;
float hs(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
float bit(float v, float b){ return step(.5, mod(floor(v / b), 2.)); }
void main(){
  vec2 p = v_uv * u_sz - .5, i = floor(p), f = p - i; float c = 0., ref = 0., vis = 0., ac = 0., lo = 0.;
  for (int n = 0; n < 4; n++) {
    vec2 o = vec2(mod(float(n), 2.), floor(float(n) / 2.)), uv = (i + o + .5) / u_sz; float g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y);
    vec4 a = texture2D(u_a, uv) * 255., b = floor(texture2D(u_b, uv) * 255. + .5);
    c += g * mix(dot(a.rgb, u_pa), dot(a.rgb, u_pb), u_k); ref += g * step(1., b.r); vis += g * bit(b.g, u_bit); ac += g * bit(b.b, 2.);
    lo += g * max(max(bit(b.b, 4.) * step(1., u_loc), bit(b.b, 1.) * step(2., u_loc)), bit(b.b, 8.) * step(3., u_loc));
  }
  vec2 q = v_uv * u_sz; float n = ns(q * .35), r = ns(vec2((q.x + q.y) * .07 - u_seg * .35, (q.x - q.y) * .16 + u_seg * .12)) * .65 + n * .35;
  vec4 s = vec4(0.);
  if (ref > .3) s = vec4(vec3(.22, .36, .42), .82 * smoothstep(.3, .6, ref));
  if (u_modo < 1.5) {
    float w = u_modo < .5 ? smoothstep(62., 67., c - u_corte) : smoothstep(.4, .6, vis);
    if (w > .01) { float d = 5. * pow(max(c - 64., 0.) / 191., 2.);
      vec3 col = u_modo > .5 ? vec3(.12, .45, .78) : mix(mix(mix(u_c0, u_c1, smoothstep(.4, .6, d)), u_c2, smoothstep(.9, 1.1, d)), u_c3, smoothstep(1.8, 2.2, d));
      col *= .92 + .2 * r; col = mix(col, vec3(dot(col, vec3(.3, .5, .2))) * vec3(.93, 1., 1.1), u_gris);
      w *= 1. - .35 * u_gris;
      s = mix(s, vec4(col, .9), w); }
  } else {
    if (ac > .3) s = mix(s, vec4(vec3(.55, .42, .85) * (.92 + .16 * r), .85), smoothstep(.3, .6, ac));
    if (lo > .3) s = mix(s, vec4(vec3(.86, .20, .55) * (.92 + .16 * r), .9), smoothstep(.3, .6, lo));
  }
  if (s.a < .02) discard; gl_FragColor = vec4(s.rgb * s.a, s.a);
}`;
const rgb = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255), eje = i => [0, 1, 2].map(j => +(i === j));
const capaAgua = {id:"agua", type:"custom", renderingMode:"3d",
  onAdd(map, gl){
    const sh = (T, s) => { const o = gl.createShader(T); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = this.p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.u = Object.fromEntries(["u_m", "u_cam", "u_a", "u_b", "u_sz", "u_pa", "u_pb", "u_c0", "u_c1", "u_c2", "u_c3", "u_k", "u_seg", "u_modo", "u_bit", "u_gris", "u_loc", "u_corte"].map(n => [n, gl.getUniformLocation(p, n)])); this.a = ["a_p", "a_uv"].map(n => gl.getAttribLocation(p, n));
    this.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, MALLA.pos, gl.STATIC_DRAW);
    this.i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, MALLA.idx, gl.STATIC_DRAW); this.n = MALLA.idx.length; MALLA = null;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.t = [A1, A2].map(a => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, K.w, K.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, a);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return x; }); A1 = A2 = null;
  },
  render(gl, o){
    if (!capas.agua || capas.s2) return;   // the satellite images are shown clean, to compare
    const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i];   // matrix relative to O, in double precision
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const c = maplibregl.MercatorCoordinate.fromLngLat(m.transform.getCameraLngLat()), U = this.u, e = estado(t);
    gl.useProgram(this.p); gl.uniformMatrix4fv(U.u_m, false, W); gl.uniform3f(U.u_cam, c.x - O[0], c.y - O[1], m.transform.getCameraAltitude() * UZ);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i);
    gl.enableVertexAttribArray(this.a[0]); gl.vertexAttribPointer(this.a[0], 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(this.a[1]); gl.vertexAttribPointer(this.a[1], 2, gl.FLOAT, false, 20, 12);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.t[1]); gl.uniform1i(U.u_b, 1); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t[0]); gl.uniform1i(U.u_a, 0); gl.uniform2f(U.u_sz, K.w, K.h);
    gl.uniform3fv(U.u_pa, eje(e.a)); gl.uniform3fv(U.u_pb, eje(e.b)); gl.uniform1f(U.u_k, e.k); gl.uniform1f(U.u_corte, corteAgua(e)); gl.uniform1f(U.u_seg, seg % 1000); PROF.forEach(([h], i) => gl.uniform3fv(U["u_c" + i], rgb(h)));
    gl.uniform1f(U.u_modo, {cems:0, radar:1, unosat:2}[capas.agua]); gl.uniform1f(U.u_bit, 2 ** (e.a < 0 ? 7 : e.a)); gl.uniform1f(U.u_gris, e.fin && t > K.estados[2].t + 2 ? .75 : 0);
    gl.uniform1f(U.u_loc, t >= 384 ? 3 : t >= 234 ? 2 : t >= 130 ? 1 : 0);
    gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_INT, 0); this.a.forEach(a => gl.disableVertexAttribArray(a)); gl.depthMask(true);
  }};

// ---------- camera ----------
const pose = v => ({center:v.c, zoom:v.z - (MOVIL() ? .7 : 0), bearing:v.b, pitch:MOVIL() ? Math.min(v.p, 50) : v.p});
const GUION = [[0, "region"], [40, "presa"], [78, "region"], [100, "tierralta"], [135, "monteria"], [226, "region"], [250, "monteria"], [352, "region"], [380, "lorica"], [420, "region"], [560, "monteria"], [650, "region"]];
const objetivo = () => VISTAS[ult1(GUION, t)[1]];
function camara(dt){
  if (!cine) return;
  const q = pose(objetivo()), c = m.getCenter(), k = 1 - Math.exp(-dt * .9), b = m.getBearing(), giro = CALMA ? 0 : 4 * Math.sin(seg * .06), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c.lng, q.center[0], k), mez(c.lat, q.center[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k * .7, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
const marcas = {};
function tablero(){
  const d = fecha(Math.min(t, FIN - .01)), u = urra(t), n = nivelMon(t), me = K.estados.filter(e => e.t <= t + .3).length - 1;
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${d.getUTCDate()} ${MES[d.getUTCMonth()]} 2026`; $("#rh").textContent = hh(d);
  $("#rent").textContent = nf(u[2]) + " m³/s"; $("#rsal").textContent = nf(u[3]) + " m³/s"; $("#rniv").textContent = n ? nf(n.v, 2) + " m" : "sin dato";
  $("#rhq").textContent = me < 0 ? "Inundado" : `Inundado, ${CEMS[me].q.split(",")[0]}`; $("#rha").textContent = me < 0 ? "sin medir" : nf(CEMS[me].ha) + " ha"; $("#rori").textContent = capas.s2 ? "Imagen Sentinel-2" : capas.agua === "unosat" ? "Extensión de UNOSAT" : capas.agua === "radar" ? (estado(t).a < 0 ? "Aún sin imagen de radar" : `Radar del ${CEMS[estado(t).a].q}`) : origen(t);
  $("#met").innerHTML = [["Entra al embalse de Urrá", nf(u[2]) + " m³/s", u[2] > 1000], ["Sale hacia el Sinú", nf(u[3]) + " m³/s", u[3] > 1000], ["Altura del embalse sobre el nivel del mar", nf(u[1], 2) + " m", u[1] > 130.5],
    ["Lluvia en Urrá, 24 h", nf(lluvia("0013015040", t, 24)) + " mm"], ["Lluvia en Chimá, 24 h", nf(lluvia("0013075010", t, 24)) + " mm"], [n ? `Sinú en Montería (${n.f})` : "Sinú en Montería", n ? nf(n.v, 2) + " m" : "sin dato"]].map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join("");
  $("#meth").textContent = n ? `Nivel del Sinú: lectura del ${cuando(n.t)}` : "No hay una lectura confiable del nivel en Montería en este momento: el sensor del IDEAM estuvo bloqueado hasta el 20 de febrero.";
  const nc = NB?.cuadro(T0 + (t + 5) * 36e5); $("#nubH").innerHTML = !NB ? "No se pudieron cargar las nubes." : capas.s2 ? "Se ocultan mientras se ve la imagen Sentinel-2." : nc ? `Hora de la imagen de NOAA: ${cuando((nc.ms - T0) / 36e5 - 5)} ${!capas.nubes ? "" : NB.cerca ? "<b>Aleje el mapa para ver las nubes en 3D.</b>" : "Toque una nube para ver su altura."}` : "NOAA no tiene imagen de esta hora.";
  for (const [c, mk] of Object.entries(marcas)) { const el = mk.getElement(); el.style.display = capas.est ? "" : "none";
    if (c === "presa") el.innerHTML = `⚡ Urrá · entra ${nf(u[2])} · sale ${nf(u[3])} m³/s`;
    else { const e = D.est[c], v = c === MON ? n?.v : e.v === "nivel" ? nivelEst(c, t) : null; el.textContent = e.v === "lluvia" ? `🌧️ ${nf(lluvia(c, t, 24))} mm` : v == null ? "🌊 sin dato" : `🌊 ${nf(v, 2)} m`; el.classList.toggle("sd", e.v === "nivel" && v == null); } }
}
let bitI = -2, subT = 0;
function bitacora(){
  let i = -1; BIT.forEach((b, k) => { if (b.t <= t + .01) i = k; });
  if (i === bitI) return; const adelante = i > bitI; bitI = i;
  document.querySelectorAll("#bit li").forEach((li, k) => { li.classList.toggle("fut", k > i); li.classList.toggle("cur", k === i); });
  const b = BIT[i]; if (!b || !adelante || !play) { $("#sub").classList.remove("on"); return; }
  $("#sub").innerHTML = `${esc(b.x)}<small>${esc(b.q || cuando(b.t))} · ${esc(b.f)}</small>`; $("#sub").classList.toggle("gr", !!b.g); $("#sub").classList.add("on"); subT = b.g ? 7 : 5.5;
}

// ---------- charts ----------
function lienzo(c){ const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d; const g = c.getContext("2d"); g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; return [g, w, h]; }
let fondo;
function dib(){
  const c = $("#cg"), [g, w, h] = lienzo(c), X = x => x / FIN * w, y1 = h - 17, mx = 2800, Y = v => y1 - v / mx * (y1 - 4);
  g.fillStyle = "#4a78c9"; for (const [x, v] of D.est["0013015040"].s) { const q = v / 40 * (y1 - 10); g.fillRect(X(x - 1), 0, Math.max(1, X(1)), Math.min(q, y1)); }   // rain hangs from the top
  for (const v of [1000, 2000]) { g.fillStyle = "#ffffff1f"; g.fillRect(0, Y(v), w, 1); g.fillStyle = "#8f99a8"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(nf(v), 3, Y(v) - 1); }
  for (const [i, col] of [[2, "#7fd1ff"], [3, "#ffb27a"]]) { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); URRA.forEach((r, k) => k ? g.lineTo(X(r[0]), Y(r[i])) : g.moveTo(X(r[0]), Y(r[i]))); g.stroke(); }
  g.textAlign = "center"; g.textBaseline = "top"; for (const e of K.estados) { g.fillStyle = "#fff"; for (let y = 20; y < y1; y += 6) g.fillRect(X(e.t) - .5, y, 1, 3); g.fillText("🛰️", X(e.t), 4); }
  const cada = w < 520 ? 120 : w < 900 ? 72 : 48; g.textAlign = "left"; g.textBaseline = "bottom"; for (let x = 0; x < FIN - 20; x += cada) { g.fillStyle = "#3a4456"; g.fillRect(X(x), 0, 1, y1 + 4); g.fillStyle = "#c5ccd8"; g.fillText(dm(x), X(x) + 3, h); }
  fondo = document.createElement("canvas"); fondo.width = c.width; fondo.height = c.height; fondo.getContext("2d").drawImage(c, 0, 0); cursor(); niveles(); embalses();
}
function cursor(){
  const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondo, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / FIN * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}
function ejes(c, lo, hi, marcas, uni){ const [g, w, h] = lienzo(c), x0 = 34, y1 = h - 18, X = x => x0 + x / FIN * (w - x0 - 4), Y = v => y1 - (v - lo) / (hi - lo) * (y1 - 8);
  for (const v of marcas) { g.fillStyle = "#e3e7ec"; g.fillRect(x0, Y(v), w - x0, 1); g.fillStyle = "#5b6574"; g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(v + uni, x0 - 5, Y(v)); }
  g.textAlign = "left"; g.textBaseline = "bottom"; for (const x of [48, 216, 384, 552]) { g.fillStyle = "#5b6574"; g.fillText(dm(x), X(x), h); g.fillStyle = "#e3e7ec"; g.fillRect(X(x), 4, 1, y1 - 4); } return [g, X, Y]; }
function linea(g, X, Y, s, col){ g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); let a = -99; for (const [x, v] of s) { if (x > FIN) break; x - a > 6 && x - a !== 24 ? g.moveTo(X(x), Y(v)) : g.lineTo(X(x), Y(v)); a = x; } g.stroke(); }
function niveles(){ const [g, X, Y] = ejes($("#cn"), 3.5, 6.5, [4, 5, 6], " m"); g.fillStyle = "#f3f5f8"; linea(g, X, Y, D.est["0013057010"].s, "#9aa5b4"); linea(g, X, Y, D.est[MON].s, "#1f6fb8");
  g.fillStyle = "#c8102e"; for (const [x, v] of ALC) { g.beginPath(); g.arc(X(x), Y(v), 3.6, 0, 7); g.fill(); } }
const diario = s => s.map(([f, v]) => [(Date.parse(f + "T12:00:00Z") - T0) / 36e5, v]);
function embalses(){ const [g, X, Y] = ejes($("#ce"), 90, 112, [90, 100, 110], " %"); linea(g, X, Y, diario(D.xm.ituango.vol), "#8a6bbf"); linea(g, X, Y, diario(D.xm.urra.vol), "#e07b2c"); }

// ---------- static texts ----------
function textos(){
  const pico = URRA.reduce((a, r) => r[2] > a[2] ? r : a), sal = URRA.reduce((a, r) => r[3] > a[3] ? r : a), alt = URRA.reduce((a, r) => r[1] > a[1] ? r : a), rg = (a, b) => URRA.filter(r => r[0] > a && r[0] <= b), f1 = rg(48, 72), seg_ = rg(210, 270).reduce((a, r) => r[2] > a[2] ? r : a), ter = rg(590, 640).reduce((a, r) => r[2] > a[2] ? r : a), mon = D.est[MON].s.reduce((a, r) => r[1] > a[1] ? r : a), ll = lluvia("0013015040", 96, 48);
  const add = (t, x, f, u, q, g) => BIT.push({t, x, f, u, q, g});
  add(49, `Lluvia intensa sobre la cuenca alta. El agua que entra a Urrá pasa de ${nf(f1[0][2])} a ${nf(Math.max(...f1.map(r => r[2])))} m³/s en un día.`, "Urrá", U_URRA, "1 feb", 1);
  add(pico[0], `Pico de la creciente: entran ${nf(pico[2])} m³/s al embalse y salen ${nf(pico[3])}.`, "Urrá", U_URRA, "", 1);
  add(sal[0], `Urrá llega a su mayor descarga: ${nf(sal[3])} m³/s hacia el Sinú.`, "Urrá", U_URRA);
  add(seg_[0], `Segunda creciente: vuelven a entrar ${nf(seg_[2])} m³/s a Urrá.`, "Urrá", U_URRA);
  add(ter[0], `Tercera creciente, más corta: entran ${nf(ter[2])} m³/s a Urrá.`, "Urrá", U_URRA);
  add(mon[0], `El sensor del IDEAM en Montería, que volvió a funcionar el 21 de febrero, marca ${nf(mon[1], 2)} m.`, "IDEAM", "https://www.datos.gov.co/d/bdmn-sqnh"); BIT.sort((a, b) => a.t - b.t);
  $("#intro").innerHTML = `<p>A comienzos de febrero de 2026, durante la temporada seca, un <a href="https://www.noticiascaracol.com/colombia/frente-frio-en-colombia-ideam-explica-incremento-anormal-de-lluvias-en-el-pais-para-el-inicio-de-2026-rg10" target="_blank" rel="noopener">frente frío</a>, según el IDEAM, produjo lluvias muy altas en el Caribe. En la represa de Urrá cayeron ${nf(ll)} mm entre el 1 y el 2 de febrero. El Sinú se desbordó desde Tierralta hasta Lorica.</p>
    <p>La repetición va del 30 de enero al 28 de febrero, con la extensión que midieron los satélites y los datos de Urrá y el IDEAM.</p>`;
  $("#leyA").innerHTML = PROF.map(([c, x]) => `<span><i style="background:${c}"></i>${x}</span>`).join("") + '<span><i style="background:#385c6b"></i>Agua presente desde el 27 de enero (UNOSAT)</span>';
  $("#tabF").innerHTML = `<tr><th>Imagen de radar</th>${CEMS.map(c => `<th>${c.q.split(",")[0]}</th>`).join("")}</tr>` + [["Hectáreas inundadas", c => nf(c.ha)], ["Zona residencial, ha", c => nf(c.viv, 1)], ["Vías, km", c => nf(c.via)]].map(([n, f]) => `<tr><td>${n}</td>${CEMS.map(c => `<td>${f(c)}</td>`).join("")}</tr>`).join("");
  $("#tabM").innerHTML = `<tr><th>Municipio, ha</th>${CEMS.map(c => `<th>${c.q.split(",")[0]}</th>`).join("")}</tr>` + K.municipios.slice(0, 11).map(q => `<tr><td>${esc(q.n.replace(/ (De|Del|La) /g, x => x.toLowerCase()).replace(/ (De|Del|La) /g, x => x.toLowerCase()))}</td>${q.ha.map(v => `<td>${nf(v)}</td>`).join("")}</tr>`).join("");
  const mxv = k => Math.max(...D.xm[k].vol.map(q => q[1])), mxa = k => Math.max(...D.xm[k].aporte.map(q => q[1]));
  $("#emb").innerHTML = `<p><b>Hidroituango no está en este río.</b> Está en el Cauca, y su agua sigue hacia La Mojana y el Magdalena: no pasa por Montería. La represa que está aguas arriba de Montería es Urrá.</p>
    <p>Urrá llegó al ${nf(mxv("urra"), 0)} % de su volumen útil y a ${nf(alt[1], 2)} m sobre el nivel del mar el ${dm(alt[0])}; el agua pasa por el rebosadero desde 130,50 m. Hidroituango llegó al ${nf(mxv("ituango"), 0)} % el mismo mes, y al Cauca le entraron hasta ${nf(mxa("ituango"))} m³/s en promedio diario.</p>`;
  $("#res").innerHTML = `<table>${[["Córdoba: familias afectadas", "78.000"], ["Córdoba: personas en 87 albergues", "más de 15.000"], ["Todos los departamentos afectados: personas afectadas", "más de 329.500"], ["Todos los departamentos afectados: viviendas destruidas", "más de 4.000"], ["Todos los departamentos afectados: viviendas averiadas", "cerca de 23.000"]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>
    <p class="hint">Corte del 2 de marzo de 2026. Las viviendas y el total de personas no son solo de Córdoba: el reporte no los separa. Fuente: Comisión Europea (ECHO), en <a href="https://www.gdacs.org/report.aspx?eventid=1103732&episodeid=5&eventtype=FL" target="_blank" rel="noopener">GDACS</a>.</p>`;
  $("#fte").innerHTML = `<p><b>Datos medidos o publicados</b></p><ul>
    <li><b>Inundación</b>: <a href="${U_CEMS}" target="_blank" rel="noopener">Copernicus EMSR865</a>, con radar Sentinel-1 del 2, 8 y 14 de febrero. El radar detectó agua directamente en 26.049, 35.144 y 19.870 ha. El resto de la extensión y toda la profundidad son estimaciones del propio Copernicus, porque el radar no detecta bien el agua bajo la vegetación.</li>
    <li><b>UNOSAT</b> (<a href="${U_UNO}" target="_blank" rel="noopener">FL20260210COL</a>): agua del 27 de enero, inundación acumulada del 1 al 20 de febrero, Montería, Tierralta, Santa Cruz de Lorica y edificios potencialmente afectados. Es un análisis preliminar, sin verificar en terreno.</li>
    <li><b>Embalse de Urrá</b>: datos por hora de <a href="${U_URRA}" target="_blank" rel="noopener">Urrá S.A. E.S.P.</a> <b>Volumen de Urrá e Hidroituango</b>: XM, un dato por día.</li>
    <li><b>Lluvia y nivel</b>: IDEAM (<a href="https://www.datos.gov.co" target="_blank" rel="noopener">datos.gov.co</a>). <b>Nivel en Montería del 3 al 13 de febrero</b>: lecturas que publicó el alcalde. Son de otro medidor, así que no se deben comparar al centímetro con el del IDEAM.</li>
    <li><b>Nubes</b>: satélite GOES-19 de <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA</a>, una imagen por hora. En 3D, la altura del tope (producto ACHA2KM, 2 km). En el suelo, la temperatura que mide la banda 13, el infrarrojo. La textura, los bordes y el espesor de las nubes son una representación gráfica; al acercar el mapa se van borrando para dejar ver el terreno.</li>
    <li><b>Lluvia GOES-19</b>: producto RRQPE de NOAA, 2 km, en la misma imagen de cada hora. Es la lluvia de ese momento, no la de toda la hora. <b>Lluvia CMORPH</b>: <a href="https://www.ncei.noaa.gov/products/climate-data-records/precipitation-cmorph" target="_blank" rel="noopener">NOAA CMORPH</a>, promedio de cada media hora, celdas de 8 km, hecho con satélites de microondas. Las dos son estimaciones. En las cuatro semanas CMORPH suma 323 mm donde queda la represa de Urrá y la estación del IDEAM 504; en Chimá, 143 y 188.</li>
    <li><b>Imágenes de antes y después</b>: Sentinel-2 (Copernicus). <b>Relieve</b>: Copernicus DEM GLO-30, a altura real. <b>Fondo</b>: Esri. <b>Municipios</b>: veredas CRVeredas 2024.</li></ul>
    <p><b>Cálculos propios de esta página</b></p><ul>
    <li>El paso de una imagen de radar a la siguiente. El borde del agua avanza o retrocede de manera uniforme entre las dos, y antes de la primera empieza el 1 de febrero, cuando subió el caudal en Urrá. El reloj indica «Calculado» en esos momentos. No es un modelo hidráulico.</li>
    <li>Las hectáreas por municipio, cruzando la extensión de Copernicus con las veredas.</li>
    <li>El brillo y el movimiento del agua son ilustrativos.</li></ul>
    <p><b>Lo que no se puede afirmar</b></p><ul>
    <li>Hasta dónde llegaba el agua después del 14 de febrero: no hay más imágenes analizadas por Copernicus. Desde ese día se ve la última extensión medida, en gris.</li>
    <li>El máximo exacto de la inundación: pudo pasar entre dos imágenes.</li>
    <li>Cuánta inundación se habría evitado con otra operación de Urrá. La <a href="https://www.anla.gov.co/noticias-anla/la-evidencia-tecnica-que-tiene-la-anla-sobre-el-sostenido-sobrepaso-del-embalse-de-urra" target="_blank" rel="noopener">ANLA</a> y la <a href="https://www.vanguardia.com/colombia/2026/02/20/procuraduria-investiga-manejo-del-embalse-de-urra-tras-inundaciones-en-cordoba/" target="_blank" rel="noopener">Procuraduría</a> abrieron investigaciones.</li>
    <li>La lluvia en Montería: el pluviómetro del IDEAM en la ciudad registró casi cero, y en el aeropuerto Los Garzones los dos sensores difieren hasta casi cinco veces en un mismo día. No se usan.</li></ul>`;
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q || cuando(b.t))}</span><span>${esc(b.x)}</span></button><span class="src">${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a>` : `<span class="hint">${esc(b.f)}</span>`}</span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { reproducir(false); ir(BIT[+b.dataset.i].t); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
  const f2 = ([s]) => `${+s.slice(6)} ${s.slice(4, 6) === "12" ? "dic 2025" : s.slice(4, 6) === "01" ? "ene 2026" : "feb 2026"}`;
  $("#s2h").textContent = `Antes: ${S2.antes.map(f2).join(", ")}. Después: ${S2.despues.map(f2).join(", ")}. En cada punto se usa la primera fecha despejada; donde siempre hubo nubes se mantiene la imagen de fondo. Al mostrarlas se oculta la inundación.`;
}

// ---------- map ----------
const VACIA = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const caja = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];
// pictures assembled before the map appears: the country, Córdoba and the valley
const LAMINAS = () => [[7, [-79, 4, -72, 12]], [10, [-76.6, 7.3, -74.7, 9.6], 6], [MOVIL() ? 11 : 12, [-76.27, 7.95, -75.53, 9.47], 9.8]];
function mapa(laminas, corte){
  const xs = RG.p.map(p => p[0]), ys = RG.p.map(p => p[1]), lim = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], T = SimMapa.fuente(12), foto = u => ({type:"image", url:DIR + u + VER, coordinates:caja(S2.o)});
  m = Memoria3D.crear({container:"map", style:{version:8, sources:{sat:{type:"raster", tiles:SimMapa.cuadros(false), tileSize:256, maxzoom:17, bounds:lim, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics · Inundación: Copernicus EMS © Unión Europea, UNOSAT"},
      fuera:{type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[[[-100, -30], [-40, -30], [-40, 30], [-100, 30], [-100, -30]], RG.p]}}}, dem:T, som:T, goes:{type:"image", url:VACIA, coordinates:caja([-77.2, 7, -74.7, 10])}, antes:foto("antes.webp"), despues:foto("despues.webp"),
      mun:{type:"geojson", data:{type:"FeatureCollection", features:Object.values(RG.mun).map(q => ({type:"Feature", properties:{n:q.n}, geometry:{type:"Polygon", coordinates:[q.p]}}))}}},
    layers:[{id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":200, "raster-saturation":-.2}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.2, "hillshade-shadow-color":"#1c2430"}},
      ...["antes", "despues"].map(id => ({id, type:"raster", source:id, layout:{visibility:"none"}, paint:{"raster-fade-duration":0}})),
      {id:"fuera", type:"fill", source:"fuera", paint:{"fill-color":"#26303f", "fill-opacity":.72, "fill-antialias":false}},
      {id:"goes", type:"raster", source:"goes", layout:{visibility:"none"}, paint:{"raster-opacity":.55, "raster-resampling":"linear", "raster-fade-duration":0}},
      {id:"mun", type:"line", source:"mun", paint:{"line-color":"#fff", "line-opacity":.5, "line-width":1}}], terrain:{source:"dem", exaggeration:1}},
    ...pose(VISTAS.region), maxPitch:75, minZoom:7, maxZoom:16.5, maxBounds:[[lim[0] - 1, lim[1] - .8], [lim[2] + 1, lim[3] + .8]], cancelPendingTileRequestsWhileZooming:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  SimMapa.cielo({"sky-color":"#8fa9c2", "horizon-color":"#d3dbe3", "fog-color":"#d3dbe3", "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.85});
  const vestido = SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", antes:"mun", pintura:{"raster-saturation":-.2}});
  window.simM = {m, ir, get t(){ return t; }, ponCine, get nubes(){ return NB; }, pausa:() => reproducir(false), estado, corteAgua, cuenta, pose};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  for (const [x, lo, la, k] of LUG) { const el = document.createElement("div"); el.className = "lug " + (k || ""); el.textContent = x; SimMapa.marca(new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat([lo, la]).addTo(m));
    if (k !== "g") { const z = () => el.style.display = m.getZoom() >= 9.6 ? "" : "none"; m.on("zoom", z); z(); } }
  const marca = (c, ll, html) => { const el = document.createElement("div"); el.className = "est" + (c === "presa" || c === MON ? " gr" : ""); marcas[c] = SimMapa.marca(new maplibregl.Marker({element:el, anchor:"top", offset:[0, 3], opacityWhenCovered:.9}).setLngLat(ll).addTo(m));
    if (c !== "presa" && c !== MON) { const z = () => el.style.visibility = m.getZoom() >= 9.4 ? "" : "hidden"; m.on("zoom", z); z(); }
    el.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"260px"}).setLngLat(ll).setHTML(html()).addTo(m); }; };
  marca("presa", PRESA, () => { const u = urra(t); return `<b>Embalse de Urrá</b><br>${cuando(u[0])}<br>Entra: ${nf(u[2])} m³/s<br>Sale: ${nf(u[3])} m³/s, ${nf(u[4])} por el rebosadero<br>Altura del embalse: ${nf(u[1], 2)} m`; });
  for (const [c, e] of Object.entries(D.est)) if (c !== "0013015040") marca(c, [e.lon, e.lat], () => { const n = nivelMon(t); return `<b>${esc(e.n)}</b><br>` + (e.v === "lluvia" ? `IDEAM ${c}<br>Lluvia en 24 horas: ${nf(lluvia(c, t, 24), 1)} mm` : c === MON ? (n ? `Nivel del Sinú: ${nf(n.v, 2)} m<br>${n.f}, ${cuando(n.t)}` : "Sin lectura confiable en este momento") : `IDEAM ${c}<br>` + (nivelEst(c, t) == null ? "Sin lecturas antes del 22 de febrero" : `Nivel del Sinú: ${nf(nivelEst(c, t), 2)} m`)); });
  m.on("zoomend", () => { if (!play) tablero(); });
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  return vestido.then(() => { m.addLayer(capaAgua); edificios(); nubes(); SimMapa.poner(SimMapa.pedido(false)); SimMapa.quieto(6000).then(() => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
// buildings: extrusions, because a flat layer after the water would make MapLibre paint the ground again over it
function edificios(){
  const q = ([x, y]) => [[x - 8e-5, y - 8e-5], [x + 8e-5, y - 8e-5], [x + 8e-5, y + 8e-5], [x - 8e-5, y + 8e-5], [x - 8e-5, y - 8e-5]], L = [[ED.tierralta, 130], [ED.santacruz, 384]].flatMap(([l, h]) => l.map(p => ({type:"Feature", properties:{h}, geometry:{type:"Polygon", coordinates:[q(p)]}})));
  m.addSource("edif", {type:"geojson", data:{type:"FeatureCollection", features:L}}); m.addLayer({id:"edif", type:"fill-extrusion", source:"edif", minzoom:11.4, paint:{"fill-extrusion-height":7, "fill-extrusion-color":"#ff7f00", "fill-extrusion-opacity":.95}});
}
// ☁️ GOES-19 clouds of those days (simulacion-nubes.js): in 3D over everything, infrared on the ground under the water
const verNubes = () => NB?.ver({nubes:capas.nubes && !capas.s2, ir:capas.ir && !capas.s2, oculta:!!capas.s2});
function nubes(){
  if (!NB) { for (const id of ["cNub", "cIr", "cGot", "cCmo"]) { $("#" + id).checked = false; $("#" + id).disabled = true; } return; }
  NB.poner(m, {ir:"goes", antes:"mun", falla:() => { capas.nubes = $("#cNub").checked = false; $("#cNub").disabled = true; }}); verNubes(); $("#nubD").oninput = e => NB.opacidad(+e.target.value); NB.opacidad(+$("#nubD").value);
  m.on("click", e => { const q = NB.toca(e.point), p = q ? [q.lon, q.lat] : e.lngLat.toArray(), l = NB.texto(p[1], p[0]), f = NB.cuadro(T0 + (t + 5) * 36e5);
    if (q || l) new maplibregl.Popup({maxWidth:"260px"}).setLngLat(p).setHTML((q ? `<b>☁️ Tope de la nube: ${nf(q.km, 1)} km</b><br>sobre el nivel del mar` : "<b>Satélites de NOAA</b>") + l + (f ? `<br>GOES-19, ${cuando((f.ms - T0) / 36e5 - 5)}` : "")).addTo(m); });
}
let capK = "";
function capasMapa(){ const k = [capas.edif && !capas.s2, t >= 384 ? 2 : t >= 130 ? 1 : 0, capas.mun].join(); if (k === capK) return; capK = k;
  m.setLayoutProperty("edif", "visibility", capas.edif && !capas.s2 ? "visible" : "none"); m.setFilter("edif", ["<=", ["get", "h"], t]); m.setLayoutProperty("mun", "visibility", capas.mun ? "visible" : "none"); }

// ---------- time ----------
let ult = 0, hud = 0;
function pintar(todo){
  cursor(); bitacora(); capasMapa(); NB?.hora(T0 + (t + 5) * 36e5, play); const a = performance.now();
  if (todo || a - hud > 160) { hud = a; tablero(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", cuando(t)); }
  m.triggerRepaint();
}
function ir(x){ t = clamp(x, 0, FIN); if (cine && !play) m.jumpTo(pose(objetivo())); pintar(true); }
function reproducir(v){ if (v && t >= FIN - 1) ir(0); play = v; ult = 0; $("#play").textContent = v ? "⏸ Pausa" : "▶ Reproducir"; if (!v) $("#sub").classList.remove("on"); if (v) requestAnimationFrame(paso); }
function paso(a){
  if (!play) return; requestAnimationFrame(paso);
  if (ult && a - ult < (MOVIL() ? 30 : 12)) return;   // phones: about 30 frames per second
  const dt = Math.min(.1, ult ? (a - ult) / 1000 : .016); ult = a; seg += dt;
  t = Math.min(FIN, t + dt * vel * (t < 40 ? 2 : t > 44 && t < 130 ? .6 : t > 420 ? 1.6 : 1));   // slower while the flood arrives, faster once there are no new images
  if (subT > 0 && (subT -= dt) <= 0) $("#sub").classList.remove("on");
  camara(dt); pintar(false); if (t >= FIN) { reproducir(false); pintar(true); }
}
function controles(){
  $("#vel").innerHTML = [[3, "3 h / s"], [6, "6 h / s"], [12, "12 h / s"]].map(([v, n]) => `<option value="${v}"${v === vel ? " selected" : ""}>${n}</option>`).join("");
  $("#vel").onchange = e => vel = +e.target.value; $("#play").onclick = () => reproducir(!play); $("#cine").onclick = () => { ponCine(!cine); if (cine && !play) m.flyTo({...pose(objetivo()), duration:CALMA ? 0 : 1500}); };
  $("#rango").max = FIN; $("#rango").oninput = e => ir(+e.target.value);
  const g = $("#graf"), mv = e => { const r = g.getBoundingClientRect(); ir((e.clientX - r.left) / r.width * FIN); };
  g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); mv(e); g.onpointermove = mv; }); for (const k of ["pointerup", "pointercancel"]) g.addEventListener(k, () => g.onpointermove = null);
  addEventListener("keydown", e => { if (e.code === "Space" && !/INPUT|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName)) { e.preventDefault(); reproducir(!play); } });
  $("#vistas").innerHTML = Object.entries(VISTAS).map(([k, v]) => `<button type="button" data-v="${k}">${esc(v.n)}</button>`).join("");
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (!b) return; ponCine(false); marcarVista(b.dataset.v); SimNubes.vista(b.dataset.v === "nubes"); m.flyTo({...pose(VISTAS[b.dataset.v]), duration:CALMA ? 0 : 1800}); };
  for (const [id, k] of [["cEst", "est"], ["cEdif", "edif"], ["cMun", "mun"], ["cNub", "nubes"], ["cIr", "ir"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; verNubes(); $("#irL").hidden = !capas.ir; pintar(true); }; }
  SimNubes.controles($("#lluvias"), {sat:"GOES-19"}); $("#irL").innerHTML = SimNubes.LEYENDA; $("#irL").hidden = !capas.ir;
  const elegir = (id, k, f) => $(id).onclick = e => { const b = e.target.closest("button"); if (!b) return; capas[k] = b.dataset.s; $(id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); f?.(); pintar(true); };
  const ayuda = () => { $("#aguaH").textContent = {cems:"Color según la profundidad que estimó Copernicus. Entre dos imágenes de radar, el cambio se calcula aquí.", radar:"Solo el agua que el radar detectó directamente en cada imagen, sin lo estimado bajo la vegetación.", unosat:"Morado: todo lo que se inundó en algún momento entre el 1 y el 20 de febrero. Fucsia: Tierralta (4 feb), Montería (8 feb) y Santa Cruz de Lorica (15 feb), desde la fecha de cada imagen. La zona fucsia termina en el límite del área que analizó UNOSAT."}[capas.agua]; $("#leyA").classList.toggle("no", capas.agua !== "cems"); };
  elegir("#agua", "agua", ayuda); ayuda(); elegir("#s2", "s2", () => { for (const k of ["antes", "despues"]) m.setLayoutProperty(k, "visibility", capas.s2 === k ? "visible" : "none"); verNubes(); });
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(dib, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; });
}

(async () => {
  const js = n => fetch(DIR + n + ".json" + VER).then(r => { if (!r.ok) throw new Error(n + " " + r.status); return r.json(); });
  SimMapa.carga($("#carga")); SimMapa.relieve(DIR); const [laminas, corte] = [SimMapa.foto(LAMINAS()), js("corte")];
  const nub = SimNubes.cargar(DIR).then(n => NB = n).catch(e => console.warn("Nubes", e)); let Z; [D, K, RG, S2, ED, A1, A2, Z] = await Promise.all([js("datos"), js("agua"), js("region"), js("s2"), js("edificios"), png("agua1.png"), png("agua2.png"), png("relieve.png")]); URRA = D.urra;
  const o = maplibregl.MercatorCoordinate.fromLngLat([-75.9, 8.72]); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits(); armarMalla(Z);
  await nub; textos(); controles(); await mapa(await laminas, SimMapa.corte(await corte)); dib(); const p = new URLSearchParams(location.search); ir(clamp(+p.get("t") || 0, 0, FIN));
  SimMapa.alCambiar(() => pintar(true));
  SimMapa.botones({ev:"monteria-2026", titulo:"Inundación del Sinú en Montería, febrero de 2026", en:$("#tl .row"), estado:() => ({t}), alQuitar:() => { ponCine(false); marcarVista(null); }});
  await SimMapa.quieto(); $("#carga").classList.add("fin"); SimMapa.adelantar([VISTAS.presa, VISTAS.monteria, VISTAS.tierralta].map(pose));
  if (!p.has("t") && !CALMA && !play && t === 0) reproducir(true);
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
