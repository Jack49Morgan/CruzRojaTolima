/* 🌊 Simulación de la avenida torrencial de Quetame, 17 jul 2023 (simulacion-quetame.html).
   MapLibre (vendor) + relief (relieve.js) at true height (1×) + Esri imagery. One custom WebGL layer (capaAgua) draws the flooded
   zone on its own mesh (relieve.png) from crecida.png: R,G = tenth of a minute when the flow of the quebrada gets there,
   B = río Negro, from the middle of the bed (1) to the edge of the polygon (255).
   Measured: rain, level, clouds, lightning, images, damage. The extent is the «Flood extent» polygon given to the project.
   Estimated: the minute the flow reaches each point (5 m/s, tied to the 11:15 p. m. reported by the firefighters) and how the
   river widens (follows the IDEAM level 7 km downstream). The page says so in "Cómo se hizo".
   Time t = minutes since 2023-07-17 12:00 hora Colombia. Images on the ground are not darkened at night, only the sky. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k, sua = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const MOVIL = () => innerWidth <= 820, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const DIR = "data/simulacion/quetame-2023/", FIN = 1080, T0 = Date.UTC(2023, 6, 17, 12), T_PEAJE = 675, RIO = "3502700147", MUDA = "3502500135";
const PEAJE = [-73.83428, 4.27908], NIV_MIN = .6;   // m: the bed is drawn at its narrowest at this level or below

const VISTAS = {
  region:{n:"Región", c:[-73.86, 4.31], z:9.7, b:0, p:38},
  canon:{n:"Cañón", c:[-73.838, 4.287], z:12.9, b:18, p:62},
  quebrada:{n:"Quebrada Naranjal", c:[-73.829, 4.292], z:14.1, b:22, p:62},
  peaje:{n:"Peaje Naranjal", c:[-73.8335, 4.2805], z:15.1, b:30, p:60},
  danos:{n:"Daños", c:[-73.8326, 4.2794], z:15.8, b:14, p:50},
  nubes:{n:"☁️ Nubes", c:[-73.86, 4.25], z:8.9, b:-20, p:64}};
// damage classes of the Cruz Roja map: colour, label
const DAN = {total:["#e31a1c", "Viviendas dentro de la zona inundada"], parcial:["#ffe83b", "Viviendas con una parte dentro"], edificio:["#ff7f00", "Otros edificios dentro (peaje)"], no:["#4daf4a", "Edificios fuera de la zona"]}, SIN = "#e9e4da";
const FOTOS = [["mapa-cruz-roja.webp", "Mapa de daños, Cruz Roja Colombiana. Base: Google; edificios: OpenStreetMap; inundación: Sentinel-2.", "Mapa de la Cruz Roja Colombiana con los edificios afectados por la creciente súbita de Quetame"],
  ["foto-naranjal-1.webp", "Vereda Naranjal después del flujo. Foto: Noticias Caracol.", "Rescatistas entre viviendas destruidas y lodo en la vereda Naranjal, vista desde el aire"],
  ["foto-naranjal-2.webp", "La quebrada y las casas que quedaron en pie. Autor de la foto por confirmar.", "Cauce de la quebrada Naranjal lleno de rocas y lodo junto a varias casas en pie"]].slice(SinLogos.on ? 1 : 0);   // the first picture carries the emblem; its numbers and credit stay
const BLOQUE = {c:[-73.84, 4.28], z:11.3, b:-18, p:52};
const LUG = [["Quetame", -73.8642, 4.3306, "g"], ["Guayabetal", -73.8150, 4.2153, "g"], ["Cáqueza", -73.9469, 4.4053], ["Bogotá", -74.0836, 4.6097, "g"], ["Villavicencio", -73.6266, 4.1420, "g"],
  ["Peaje Naranjal", ...PEAJE, "f"], ["Quebrada Naranjal", null, null, "r"], ["Río Negro", -73.8438, 4.2894, "r"]];

// ---------- documented facts (t, text, source, url, label of the time, big) ----------
const BIT = [
  [0, "Unas 12 horas antes, el IDEAM advierte de crecientes súbitas en los ríos Negro y Guayuriba y pide atención especial en Guayabetal.", "El Colombiano", "https://www.elcolombiano.com/colombia/idem-alerto-riesgo-de-avalancha-en-cundinamarca-quetame-meta-muertos-FM21963024", "17 jul, hacia el mediodía"],
  [380, "Primer pulso de lluvia intensa en Gutiérrez, a 19 km: 6,0 mm en 10 minutos.", "IDEAM"],
  [510, "Segundo pulso en Gutiérrez: 6,6 mm en 10 minutos.", "IDEAM"],
  [660, "El río Negro llega a 2,59 m en Guayabetal, la lectura más alta de la noche.", "IDEAM"],
  [675, "Un flujo torrencial llega a la vereda Naranjal, según los bomberos de Cundinamarca.", "Noticias RCN", "https://www.noticiasrcn.com/colombia/video-avalancha-de-tragedia-en-quetame-el-naranjal-450091", "", 1],
  [709, "Empiezan los reportes de desaparecidos. Los vecinos avisan que la avalancha entró al peaje y dañó el puente.", "El Tiempo", "https://www.eltiempo.com/bogota/avalancha-en-quetame-y-el-naranjal-en-cundinamarca-hablan-las-victimas-787405"],
  [1041, "Primer reporte oficial de los bomberos de Cundinamarca.", "El Tiempo", "https://www.eltiempo.com/bogota/avalancha-en-quetame-y-el-naranjal-en-cundinamarca-hablan-las-victimas-787405"],
  [1075, "La concesión informa el cierre total de la vía Bogotá-Villavicencio.", "Semana", "https://www.semana.com/nacion/bogota/articulo/tragedia-en-quetame-cundinamarca-los-videos-de-las-multiples-avalanchas-que-acabaron-con-todo-a-su-paso/202330/"],
  [1080, "El 28 de julio encuentran a la última persona desaparecida. El balance final es de 29 fallecidos.", "El Tiempo", "https://www.eltiempo.com/bogota/tragedia-en-quetame-encuentran-el-ultimo-cuerpo-sin-vida-murieron-29-personas-790905", "28 jul"]]
  .map(([t, x, f, u, q, g]) => ({t, x, f, u, q, g}));

let NB = null, I, G, Y, S2, K, A, DN, RG, m, t = 0, play = false, cine = true, vel = 20, seg = 0;
const capas = {agua:true, nub:true, nubes:false, rayos:true, est:true, danos:true, s2:""};
const DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const fecha = x => new Date(T0 + x * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const utc = x => T0 + 5 * 36e5 + x * 6e4, cuando = x => { const d = fecha(x); return `${d.getUTCDate()} jul, ${hh(d)}`; };

// ---------- data access ----------
const lluvia = (c, x, w) => I.est[c].s.reduce((s, [a, v]) => a > x - w && a <= x ? s + v : s, 0);
const nivel = x => { let r = null; for (const p of I.est[RIO].s) { if (p[0] > x) break; r = p; } return r; };   // last hourly reading at that moment
function nivelSuave(x){ const s = I.est[RIO].s; for (let i = 0; i + 1 < s.length; i++) if (s[i + 1][0] > x) return s[i][0] > x ? s[i][1] : mez(s[i][1], s[i + 1][1], (x - s[i][0]) / (s[i + 1][0] - s[i][0])); return s[s.length - 1][1]; }
const cuadro = x => { let r = G.f[0]; for (const g of G.f) { if (g.m > x) break; r = g; } return r; };
let maxNiv = 2.59;
const ancho = x => clamp((nivelSuave(x) - NIV_MIN) / (maxNiv - NIV_MIN), .02, 1);

async function png(u){
  const im = new Image(); im.src = u; await im.decode();
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
  const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0);
  return new Uint8Array(g.getImageData(0, 0, im.width, im.height).data.buffer);
}
const R = 20037508.342789244, merX = x => (x + R) / (2 * R), merY = y => (R - y) / (2 * R);
let O, UZ, MALLA;
function armarMalla(Z){
  const [mw, mh, paso] = K.malla, [X0, Y1] = K.esq, pos = new Float32Array(mw * mh * 5), idx = [], q = paso / K.res;
  for (let j = 0, k = 0; j < mh; j++) for (let i = 0; i < mw; i++) { const o = (j * mw + i) * 4;
    pos[k++] = merX(X0 + i * paso) - O[0]; pos[k++] = merY(Y1 - j * paso) - O[1]; pos[k++] = (Z[o] * 256 + Z[o + 1]) / 8 * UZ; pos[k++] = i * paso / K.res / K.w; pos[k++] = j * paso / K.res / K.h; }
  for (let j = 0; j < mh - 1; j++) for (let i = 0; i < mw - 1; i++) {   // only the cells the flood touches
    let hay = false;
    for (let y = Math.max(0, j * q - 1); y < Math.min(K.h, j * q + q + 1) && !hay; y++) for (let x = Math.max(0, i * q - 1); x < Math.min(K.w, i * q + q + 1); x++) { const o = (y * K.w + x) * 4; if (A[o] || A[o + 1] || A[o + 2]) { hay = true; break; } }
    if (hay) { const a = j * mw + i; idx.push(a, a + 1, a + mw, a + 1, a + mw + 1, a + mw); } }
  MALLA = {pos, idx:new Uint32Array(idx)};
}
// hectares of the quebrada flow by minute (sorted arrival times)
let LLEG;
function haQuebrada(x){ let a = 0, b = LLEG.length; while (a < b) { const q = (a + b) >> 1; if (LLEG[q] <= x * 10) a = q + 1; else b = q; } return a * K.ha / K.ha_raster * K.res * K.res * Math.cos(4.29 * Math.PI / 180) ** 2 / 1e4; }

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const VS = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
void main(){ v_uv = a_uv; vec4 c = u_m * vec4(a_p, 1.), f = u_m * vec4(a_p + (u_cam - a_p) * .02, 1.); gl_Position = vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const FS = `precision highp float; uniform sampler2D u_a; uniform vec2 u_sz; uniform float u_t, u_seg, u_n; varying vec2 v_uv;
float hs(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 p = v_uv * u_sz - .5, i = floor(p), f = p - i; float wq = 0., wr = 0., s = 0.;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(mod(float(k), 2.), floor(float(k) / 2.)); vec4 c = texture2D(u_a, (i + o + .5) / u_sz);
    float a = (floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5)) / 10., b = floor(c.b * 255. + .5), g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y);
    if (a > .05 && a <= u_t) { wq += g; s += g * a; }
    if (b > .5 && (b - 1.) / 254. <= u_n) wr += g;
  }
  float w = max(wq, wr); if (w < .05) discard;
  vec2 q = v_uv * u_sz; float n = ns(q * .5), n2 = ns(q * .16 + 5.);
  float r = ns(vec2((q.x + q.y) * .16 - u_seg * 1.5, (q.x - q.y) * .5)) * .6 + n * .4;
  vec3 col = mix(vec3(.10, .40, .60), vec3(.36, .72, .88), smoothstep(.45, .85, r));
  if (wq > .05) {
    float ll = s / wq, e = u_t - ll, viva = exp(-max(e - 6., 0.) / 45.);
    float c1 = ns(vec2(ll * 14. - u_seg * 2.6, (q.x * .6 - q.y * .3) * .55)), c2 = ns(q * .8 + vec2(0., u_seg * 1.3));
    vec3 lodo = mix(vec3(.30, .17, .08), vec3(.70, .47, .27), smoothstep(.25, .85, c1 * .65 + c2 * .35));
    vec3 seco = mix(vec3(.47, .35, .24), vec3(.64, .52, .39), n * .6 + n2 * .4);
    float frente = exp(-e / .7); lodo = mix(lodo, vec3(1., .90, .74), frente * (.55 + .45 * c2));
    col = mix(col, mix(seco, lodo, viva), smoothstep(.05, .5, wq));
  }
  float a = smoothstep(.05, .6, w + (n - .5) * .25) * .93;
  gl_FragColor = vec4(col * a, a);
}`;
const capaAgua = {id:"agua", type:"custom", renderingMode:"3d",
  onAdd(map, gl){
    const sh = (T, s) => { const o = gl.createShader(T); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = this.p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.u = Object.fromEntries(["u_m", "u_cam", "u_a", "u_sz", "u_t", "u_seg", "u_n"].map(n => [n, gl.getUniformLocation(p, n)])); this.a = ["a_p", "a_uv"].map(n => gl.getAttribLocation(p, n));
    this.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, MALLA.pos, gl.STATIC_DRAW);
    this.i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, MALLA.idx, gl.STATIC_DRAW);
    this.t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, K.w, K.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  },
  render(gl, o){
    if (!capas.agua || capas.s2) return;   // the satellite images are shown clean, to compare
    const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i];   // matrix relative to O, in double precision
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const c = maplibregl.MercatorCoordinate.fromLngLat(m.transform.getCameraLngLat());
    gl.useProgram(this.p); gl.uniformMatrix4fv(this.u.u_m, false, W); gl.uniform3f(this.u.u_cam, c.x - O[0], c.y - O[1], m.transform.getCameraAltitude() * UZ);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i);
    gl.enableVertexAttribArray(this.a[0]); gl.vertexAttribPointer(this.a[0], 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(this.a[1]); gl.vertexAttribPointer(this.a[1], 2, gl.FLOAT, false, 20, 12);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.uniform1i(this.u.u_a, 0); gl.uniform2f(this.u.u_sz, K.w, K.h);
    gl.uniform1f(this.u.u_t, t); gl.uniform1f(this.u.u_seg, seg % 1000); gl.uniform1f(this.u.u_n, ancho(t));
    gl.drawElements(gl.TRIANGLES, MALLA.idx.length, gl.UNSIGNED_INT, 0); this.a.forEach(a => gl.disableVertexAttribArray(a)); gl.depthMask(true);
  }};

// ---------- sky ----------
function noche(x){ const h = (12 + x / 60) % 24; return h >= 12 ? sua(17.7, 19, h) : 1 - sua(5, 6.1, h); }   // sunset ~18:10, sunrise ~05:50
const mc = (a, b, k) => `rgb(${[1, 3, 5].map(i => Math.round(mez(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), k)))})`;
let cieloK = -1;
function cielo(){
  const n = noche(t), k = Math.round(n * 24); if (k === cieloK) return; cieloK = k; const hor = mc("#d3dbe3", "#1b2338", n);
  SimMapa.cielo({"sky-color":mc("#8fa9c2", "#060913", n), "horizon-color":hor, "fog-color":hor, "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.75}); $(".mapwrap").style.background = hor; SimMapa.noche(n);
}

// ---------- camera ----------
const zv = v => v.z - (MOVIL() ? .9 : 0), pose = v => { if (v === VISTAS.region && SimMapa.suelto) v = BLOQUE; return {center:v.c, zoom:zv(v), bearing:v.b, pitch:MOVIL() ? Math.min(v.p, 54) : v.p}; };   // alone, the block is the whole region
function frenteCam(x){ const c = K.cam; if (x <= c[0][0]) return c[0]; if (x >= c[c.length - 1][0]) return c[c.length - 1]; let i = 0; while (c[i + 1][0] < x) i++; const k = (x - c[i][0]) / (c[i + 1][0] - c[i][0]); return c[i].map((v, j) => mez(v, c[i + 1][j], k)); }
function objetivo(){
  if (t < 560) return VISTAS.region;
  if (t < K.ini - 4) return VISTAS.canon;
  if (t < T_PEAJE + 2) { const f = frenteCam(t + .6); return {c:[f[2], f[1]], z:14.7, b:24, p:60}; }
  return t < 740 ? VISTAS.peaje : VISTAS.canon;
}
function camara(dt){
  if (!cine) return;
  const q = pose(objetivo()), c = m.getCenter(), k = 1 - Math.exp(-dt * 1.1), b = m.getBearing(), giro = CALMA ? 0 : 9 * Math.sin(seg * .07), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c.lng, q.center[0], k), mez(c.lat, q.center[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k * .7, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
let marcas = {};
function tablero(){
  const d = fecha(t), n = nivel(t);
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${d.getUTCDate()} jul 2023`; $("#rh").textContent = hh(d);
  $("#rniv").textContent = nf(n?.[1], 2) + " m"; $("#rllu").textContent = nf(lluvia("35020300", t, 60), 1) + " mm";
  const prev = nivel(t - 180), dif = n && prev ? n[1] - prev[1] : null, ray = Y.f.reduce((s, r) => s + (r[0] <= t && r[0] > t - 30), 0), q = haQuebrada(t);
  $("#met").innerHTML = [["Río Negro, última lectura", nf(n?.[1], 2) + " m"], ["Cambio en 3 horas", (dif > 0 ? "+" : "") + nf(dif, 2) + " m", dif > .5], ["Lluvia en Gutiérrez, 3 h", nf(lluvia("35020300", t, 180), 1) + " mm"],
    ["Lluvia en Cáqueza, 3 h", nf(lluvia("35027001", t, 180), 1) + " mm"], ["Rayos en el mapa, 30 min", nf(ray)], ["Terreno que cubre el flujo", nf(q) + " ha", q > 0]].map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join("");
  $("#meth").textContent = `El nivel se lee una vez por hora en Guayabetal, 7 km aguas abajo del peaje (lectura de las ${hh(fecha(n[0]))}). La quebrada Naranjal no tenía sensor.`;
  const nc = NB?.cuadro(utc(t)); $("#nubH").innerHTML = !NB ? "No se pudieron cargar las nubes en 3D." : capas.s2 ? "Se ocultan mientras se ve la imagen Sentinel-2." : nc ? `Hora de la imagen de NOAA: ${cuando((nc.ms - utc(0)) / 6e4)} ${!capas.nub ? "" : NB.cerca ? "<b>Aleje el mapa para ver las nubes en 3D.</b>" : "Toque una nube para ver su altura."}` : "NOAA no tiene imagen de esta hora.";
  for (const [c, mk] of Object.entries(marcas)) { const e = I.est[c], el = mk.getElement(); el.style.display = capas.est ? "" : "none";
    el.textContent = c === RIO ? `🌊 ${nf(n?.[1], 2)} m` : c === MUDA ? "🌧️ 0 mm" : `🌧️ ${nf(lluvia(c, t, 180), 1)} mm`; }
}
let bitI = -2, subT = 0;
function bitacora(){
  let i = -1; BIT.forEach((b, k) => { if (b.t <= t) i = k; });
  if (i === bitI) return; const adelante = i > bitI; bitI = i;
  document.querySelectorAll("#bit li").forEach((li, k) => { li.classList.toggle("fut", k > i); li.classList.toggle("cur", k === i); });
  const b = BIT[i]; if (!b || !adelante || !play) { $("#sub").classList.remove("on"); return; }
  $("#sub").innerHTML = `${esc(b.x)}<small>${esc(b.q || cuando(b.t))} · ${esc(b.f)}</small>`; $("#sub").classList.toggle("gr", !!b.g); $("#sub").classList.add("on"); subT = b.g ? 9 : 6.5;
}

// ---------- chart of the time bar ----------
let fondo;
function dib(){
  const c = $("#cg"), r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d;
  const g = c.getContext("2d"); g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; const X = x => x / FIN * w, y1 = h - 17, al = y1 - 14;
  for (let x = 0; x < FIN; x += 10) { const n = noche(x); if (n > .02) { g.fillStyle = `rgba(4,6,14,${.6 * n})`; g.fillRect(X(x), 0, X(10) + .6, y1); } }
  const L = I.est["35020300"].s.filter(p => p[0] >= 0 && p[0] <= FIN), mx = Math.max(...L.map(p => p[1]), 1); g.fillStyle = "#4a78c9"; for (const [x, v] of L) { const q = v / mx * al * .8; g.fillRect(X(x - 10), y1 - q, Math.max(1, X(10) - .8), q); }
  const yn = v => y1 - (v - 1) / (maxNiv - 1) * al; g.strokeStyle = "#7fd1ff"; g.lineWidth = 2; g.beginPath(); let ini = true;
  for (let x = 0; x <= FIN; x += 5) { const y = yn(nivelSuave(x)); ini ? g.moveTo(X(x), y) : g.lineTo(X(x), y); ini = false; } g.stroke();
  g.fillStyle = "#7fd1ff"; for (const [x, v] of I.est[RIO].s) if (x >= 0 && x <= FIN) { g.beginPath(); g.arc(X(x), yn(v), 2.6, 0, 7); g.fill(); }
  g.fillStyle = "#ffb27a"; g.fillRect(X(T_PEAJE) - 1, 0, 2, y1);
  const cada = w < 520 ? 180 : 120; for (let x = 0; x < FIN; x += cada) { g.fillStyle = "#3a4456"; g.fillRect(X(x), 0, 1, y1 + 4); g.fillStyle = "#c5ccd8"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(hh(fecha(x)).replace(":00", ""), X(x) + 3, h); }
  if (h > 60) { g.textAlign = "right"; g.textBaseline = "top"; g.fillStyle = "rgba(16,21,31,.75)"; g.fillRect(w - 96, 2, 96, 30); g.fillStyle = "#9fdcff"; g.fillText(`máx. ${nf(maxNiv, 2)} m`, w - 4, 4); g.fillStyle = "#9db9ec"; g.fillText(`máx. ${nf(mx, 1)} mm`, w - 4, 18); }   // not in the folded time bar (sim-cajas.js)
  fondo = document.createElement("canvas"); fondo.width = c.width; fondo.height = c.height; fondo.getContext("2d").drawImage(c, 0, 0); cursor();
}
function cursor(){
  const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondo, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / FIN * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}

// ---------- static texts ----------
function textos(){
  const acum = G.f.reduce((s, f) => s + (f.r || 0), 0) / 6, f2 = s => `${+s.slice(6)} ${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][+s.slice(4, 6) - 1]} ${s.slice(0, 4)}`;
  $("#exth").textContent = `El polígono completo mide ${nf(K.ha, 1)} ha, contando el cauce normal. El flujo de la quebrada cubre ${nf(haQuebrada(FIN))} ha, con el tramo del río Negro que sigue después de la desembocadura; el resto es río Negro aguas arriba. El recorrido de la quebrada mide ${nf(K.largo_quebrada_m / 1000, 1)} km hasta el peaje.`;
  $("#s2h").textContent = `Antes: ${S2.antes.map(f2).join(", ")}. Después: ${S2.despues.map(f2).join(", ")}. Se usa la primera fecha sin nubes en cada punto. Al mostrarlas se oculta la zona inundada.`;
  $("#res").innerHTML = `<table>${[["Personas fallecidas", "29"], ["Personas heridas", "6"], ["Personas afectadas", "137 (47 familias)"], ["Viviendas destruidas", "15"], ["Viviendas averiadas", "4"], ["Puentes vehiculares afectados", "4"], ["Vías afectadas", "17"]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>
    <p class="hint">Fuente: consolidado de emergencias de la <a href="https://www.datos.gov.co/d/rgre-6ak4" target="_blank" rel="noopener">UNGRD</a>. Los reportes de los primeros días presentaban otras cifras, por ejemplo 22 viviendas destruidas.</p>
    <p style="margin-top:12px"><b>Respuesta.</b> El registro de la UNGRD cuenta 168 personas en terreno en el primer reporte detallado, 14 de ellas de la Cruz Roja, y 313 en uno posterior.</p>`;
  const D = DN.mapa, ic = (e, n, x) => `<i class="ic">${e}</i><b>${n}</b><span>${x}</span>`, mt = f => nf(DN.vias.filter(f).reduce((a, v) => a + v.m, 0));
  $("#dan").innerHTML = `<div class="dan">${Object.entries(DAN).map(([k, [c, x]]) => `<i style="background:${c}"></i><b>${D[k]}</b><span>${x}</span>`).join("")}${ic("🌉", D.puentes, "Puentes de la vía Bogotá-Villavicencio")}${ic("🚧", D.vias, "Puntos de vía afectada")}</div>
    <p>La zona inundada cubre ${mt(v => v.tipo === "trunk" && v.puente)} m de puentes y ${mt(v => v.tipo === "trunk" && !v.puente)} m de calzada de la vía principal, y ${mt(v => v.tipo !== "trunk")} m de vías locales, dentro del área del mapa.</p>
    <p class="hint">Conteo del mapa de la Cruz Roja Colombiana. Indica qué edificios quedaron dentro de la zona, no cuáles colapsaron: en las fotos hay viviendas en pie dentro de ella. La UNGRD registró 15 viviendas destruidas y 4 averiadas.</p>`;
  $("#fotos").innerHTML = FOTOS.map(([f, x, a], i) => `<figure><button type="button" data-i="${i}" aria-label="Ampliar: ${esc(a)}"><img src="${DIR + f}" alt="${esc(a)}" loading="lazy"></button><figcaption>${esc(x)}</figcaption></figure>`).join("");
  const dg = $("#foto"); $("#fotos").onclick = e => { const b = e.target.closest("button"); if (!b) return; const [f, x, a] = FOTOS[+b.dataset.i]; dg.querySelector("img").src = DIR + f; dg.querySelector("img").alt = a; dg.querySelector("p").textContent = x; dg.showModal(); };
  dg.onclick = e => { if (e.target === dg || e.target.closest(".btn")) dg.close(); };
  $("#fte").innerHTML = `<p><b>Datos medidos</b></p><ul>
    <li><b>Lluvia y nivel</b>: estaciones del IDEAM (<a href="https://www.datos.gov.co" target="_blank" rel="noopener">datos.gov.co</a>). Las de lluvia que funcionaban están a 18 y 19 km. La de Pollo Olímpico, a 6 km, registró 0 toda la noche y no se tiene en cuenta.</li>
    <li><b>Nubes y rayos</b>: GOES-16 de <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA</a>. En 3D, la altura del tope (producto ACHA2KM, 2 km); la textura, los bordes y el espesor son una representación gráfica, y al acercar el mapa se ocultan. En el suelo, la temperatura de la banda 13, el infrarrojo.</li>
    <li><b>Lluvia por satélite</b>: son dos estimaciones de NOAA. GOES-16 (producto RRQPE, 2 km, cada 10 minutos) calcula solo ${nf(acum, 1)} mm sobre la cuenca en las 18 horas. <a href="https://www.ncei.noaa.gov/products/climate-data-records/precipitation-cmorph" target="_blank" rel="noopener">CMORPH</a> (celdas de 8 km, promedio de cada media hora) suma 27 mm en Gutiérrez, donde la estación del IDEAM midió 51. Permiten identificar la trayectoria de la tormenta, no la cantidad de lluvia.</li>
    <li><b>Imágenes de antes y después</b>: Sentinel-2 (Copernicus). <b>Relieve</b>: Copernicus DEM GLO-30, a altura real. <b>Fondo</b>: Esri World Imagery.</li></ul>
    <p><b>Zona inundada</b></p><ul>
    <li>Es el polígono «Flood extent» entregado al proyecto, sin cambios en su forma. Coincide con el del mapa de daños de la Cruz Roja Colombiana, que lo obtuvo de una imagen Sentinel-2.</li></ul>
    <p><b>Análisis de daños</b></p><ul>
    <li>Las cifras y los colores son los del mapa «Creciente Súbita Quetame (Cundinamarca) 18/07/23» de la Cruz Roja Colombiana. Los edificios se calcaron de ese mapa y de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (© colaboradores, ODbL).</li>
    <li>En el mapa se dibujan ${DN.calcados.total} de las ${DN.mapa.total} viviendas dentro de la zona, ${DN.calcados.parcial} de las ${DN.mapa.parcial} con una parte dentro y ${DN.calcados.no} de los ${DN.mapa.no} edificios de afuera: los demás no se distinguen en la imagen del mapa o quedan fuera de su marco.</li>
    <li>La altura con que se dibujan los edificios es ilustrativa. Los metros de vía se obtienen al cruzar OpenStreetMap con la zona inundada. En las vías que suben la ladera, el polígono pudo confundir el pavimento con lodo.</li></ul>
    <p><b>Datos estimados</b></p><ul>
    <li>La hora en que el flujo llega a cada punto. Se supone que baja a ${nf(K.vel)} metros por segundo y se ajusta para que llegue al peaje a las 11:15 p. m., la hora que informaron los bomberos. No es un modelo hidráulico.</li>
    <li>El ancho del río Negro sigue el nivel medido en Guayabetal y llena el polígono en la lectura más alta.</li>
    <li>El movimiento y los colores del agua y el lodo son ilustrativos.</li></ul>
    <p><b>Lo que no se puede afirmar</b></p><ul>
    <li>Cuánto llovió en la quebrada: ninguna estación ni el satélite lo registró bien.</li>
    <li>Que un sensor habría dado tiempo de evacuar: la quebrada no tenía medición, y el río ya había estado en 2,29 m ese mediodía.</li>
    <li>La otra avenida torrencial de esa noche, en la quebrada Contador, cerca de Quetame, no está en el polígono y por eso no se dibuja. El <a href="https://www2.sgc.gov.co/Noticias/Paginas/SGC-advierte-que-en-Quetame-y-sus-alrededores-las-condiciones-continuan-inestables.aspx" target="_blank" rel="noopener">Servicio Geológico Colombiano</a> describe las causas.</li></ul>`;
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q || cuando(b.t))}</span><span>${esc(b.x)}</span></button><span class="src">${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a>` : `<span class="hint">${esc(b.f)}</span>`}</span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { ir(BIT[+b.dataset.i].t); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
}

// ---------- tiles ----------
// Only Bogotá D. C., Cundinamarca and Meta are shown. Tiles that do not touch them are never requested, and the images of the
// valley are fetched ahead (precargar), so the camera arrives at places that are already loaded.
const lonT = (x, z) => x / 2 ** z * 360 - 180, latT = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const xT = (lo, z) => Math.floor((lo + 180) / 360 * 2 ** z), yT = (la, z) => { const s = Math.sin(la * Math.PI / 180); return Math.floor((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z); };
function dentro(lo, la){ let r = false; const P = RG.p; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > la) !== (P[j][1] > la) && lo < (P[j][0] - P[i][0]) * (la - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; }
function toca(z, x, y){
  const w = lonT(x, z), e = lonT(x + 1, z), n = latT(y, z), s = latT(y + 1, z); if (RG.p.some(([a, b]) => a >= w && a <= e && b >= s && b <= n)) return true;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (dentro(mez(w, e, i / 4), mez(s, n, j / 4))) return true; return false;
}
let VACIA;
async function protocolo(){
  const c = document.createElement("canvas"); c.width = c.height = 1; VACIA = await (await new Promise(ok => c.toBlob(ok))).arrayBuffer();
  maplibregl.addProtocol("esri", async q => { const [z, y, x] = q.url.slice(7).split("/").map(Number); return {data:toca(z, x, y) ? await SimMapa.paraMapa(`${z}/${y}/${x}`) : VACIA.slice(0)}; });
}
async function precargar(){
  const L = [], caj = {12:[-73.92, 4.22, -73.76, 4.36], 13:[-73.88, 4.25, -73.79, 4.33], 14:[-73.86, 4.265, -73.805, 4.315], 15:[-73.845, 4.272, -73.815, 4.308], 16:[-73.8395, 4.274, -73.8265, 4.286]};
  for (const [z, [w, s, e, n]] of Object.entries(caj)) for (let y = yT(n, +z); y <= yT(s, +z); y++) for (let x = xT(w, +z); x <= xT(e, +z); x++) L.push(`${z}/${y}/${x}`);
  await Promise.all(Array.from({length:MOVIL() ? 4 : 6}, async () => { while (L.length) await SimMapa.tesela(L.shift()).catch(() => {}); }));
}

// ---------- damage ----------
let danK = "", iconos = [];
function danosMapa(){
  const v = capas.danos && !capas.s2, n = DN.edificios.reduce((s, e) => s + (e.t != null && e.t <= t), 0), fin = t >= K.fin, k = `${v}/${n}/${fin}`; if (k === danK) return; danK = k;
  for (const id of ["danos", "vias"]) m.setLayoutProperty(id, "visibility", v ? "visible" : "none");
  m.setPaintProperty("danos", "fill-extrusion-color", ["case", ["<=", ["get", "t"], fin ? 9999 : t], ["match", ["get", "c"], ...Object.entries(DAN).flatMap(([c, [q]]) => [c, q]), SIN], SIN]);
  m.setFilter("vias", ["<=", ["get", "t"], t]); verIconos();
}
function verIconos(){ const v = capas.danos && !capas.s2 && t >= T_PEAJE && m.getZoom() >= 14; iconos.forEach(e => e.style.display = v ? "" : "none"); }
function capasDanos(){
  const f = (g, p) => ({type:"Feature", properties:p, geometry:g}), fc = l => ({type:"geojson", data:{type:"FeatureCollection", features:l}});
  m.addSource("danos", fc(DN.edificios.map(e => f({type:"Polygon", coordinates:[e.p]}, {c:e.c, t:e.t ?? 9999, m2:e.m2})))); m.addSource("vias", fc(DN.vias.map(e => f({type:"Polygon", coordinates:[e.p]}, {t:e.t ?? 9999}))));
  // both are extrusions: a flat layer after the water would make MapLibre paint the ground again over it
  m.addLayer({id:"vias", type:"fill-extrusion", source:"vias", minzoom:12.5, paint:{"fill-extrusion-height":1.5, "fill-extrusion-color":"#ff7f00", "fill-extrusion-opacity":.9}});
  m.addLayer({id:"danos", type:"fill-extrusion", source:"danos", minzoom:12.5, paint:{"fill-extrusion-height":6, "fill-extrusion-color":SIN, "fill-extrusion-opacity":.96}});
  for (const [l, e, x] of [[DN.puentes, "🌉", "Puente afectado"], [DN.cortes, "🚧", "Vía afectada"]]) for (const c of l) { const el = document.createElement("div"); el.className = "dm"; el.textContent = e; el.title = x; iconos.push(el); new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat(c).addTo(m); }
  m.on("zoom", verIconos); m.on("mouseenter", "danos", () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", "danos", () => m.getCanvas().style.cursor = "");
  m.on("click", "danos", e => { const p = e.features[0].properties; new maplibregl.Popup({maxWidth:"250px"}).setLngLat(e.lngLat).setHTML(`<b>${{total:"Vivienda dentro de la zona inundada", parcial:"Vivienda con una parte dentro de la zona", edificio:"Edificio del peaje, dentro de la zona", no:"Edificio fuera de la zona inundada"}[p.c]}</b><br>Área: ${nf(p.m2)} m²${p.t < 9999 ? `<br>Llegada del flujo: cerca de las ${hh(fecha(p.t))} (estimada)` : ""}`).addTo(m); });
}

// ---------- map ----------
const caja = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];
// pictures assembled before the map appears: the country, the region and the canyon
const LAMINAS = () => [[7, [-78, 0, -70, 8]], [10, [-74.6, 3.7, -73.1, 4.9], 6], [MOVIL() ? 13 : 14, MOVIL() ? [-73.93, 4.19, -73.75, 4.37] : [-73.9, 4.24, -73.78, 4.35], 10.5]];
function mapa(laminas, corte){
  const xs = RG.p.map(p => p[0]), ys = RG.p.map(p => p[1]), lim = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], sat = (z, a) => ({type:"raster", tiles:["esri://{z}/{y}/{x}"], tileSize:256, maxzoom:z, bounds:lim, attribution:a});
  const T = SimMapa.fuente(13);
  m = Memoria3D.crear({container:"map", style:{version:8, sources:{sat:sat(17, "Imágenes © Esri, Vantor, Earthstar Geographics"), fuera:{type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[[[-100, -30], [-40, -30], [-40, 30], [-100, 30], [-100, -30]], RG.p]}}}, dem:T, som:T,
      antes:{type:"image", url:DIR + "antes.webp", coordinates:caja(S2.o)}, despues:{type:"image", url:DIR + "despues.webp", coordinates:caja(S2.o)},
      nubes:{type:"image", url:DIR + "goes/" + G.f[0].t + ".png", coordinates:caja(G.bounds)}, rayos:{type:"geojson", data:{type:"FeatureCollection", features:[]}}},
    layers:[{id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":200, "raster-saturation":-.12}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.24, "hillshade-shadow-color":"#1c2430"}},
      ...["antes", "despues"].map(id => ({id, type:"raster", source:id, layout:{visibility:"none"}, paint:{"raster-fade-duration":0}})),
      {id:"nubes", type:"raster", source:"nubes", layout:{visibility:"none"}, paint:{"raster-fade-duration":0, "raster-resampling":"linear", "raster-opacity":["interpolate", ["linear"], ["zoom"], 9, .55, 11, .52, 13, .5]}},
      {id:"fuera", type:"fill", source:"fuera", paint:{"fill-color":"#26303f", "fill-antialias":false}}, {id:"borde", type:"line", source:"fuera", paint:{"line-color":"#fff", "line-opacity":.55, "line-width":1.2}},
      {id:"rayos-g", type:"circle", source:"rayos", paint:{"circle-radius":11, "circle-color":"#fff59d", "circle-blur":1, "circle-opacity":["get", "op"]}},
      {id:"rayos", type:"circle", source:"rayos", paint:{"circle-radius":3, "circle-color":"#ffeb3b", "circle-stroke-color":"#5d4037", "circle-stroke-width":.8, "circle-opacity":["get", "op"], "circle-stroke-opacity":["get", "op"]}}], terrain:{source:"dem", exaggeration:1}},
    ...pose(VISTAS.region), maxPitch:78, minZoom:7.5, maxZoom:17.5, maxBounds:[[lim[0] - .3, lim[1] - .3], [lim[2] + .3, lim[3] + .3]], cancelPendingTileRequestsWhileZooming:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  const vestido = SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", antes:"rayos-g", pintura:{"raster-saturation":-.12}});
  window.simQ = {m, ir, get t(){ return t; }, ponCine, pausa:() => reproducir(false), objetivo, pose};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  const med = K.cam[Math.floor(K.cam.length * .3)];   // the name of the quebrada goes on the flow itself
  for (const [x, lo, la, k] of LUG) { const el = document.createElement("div"); el.className = "lug " + (k || ""); el.textContent = x; SimMapa.marca(new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat(lo == null ? [med[2], med[1]] : [lo, la]).addTo(m));
    if (k === "r" || k === "f") { const z = () => el.style.display = m.getZoom() >= (k === "f" ? 10.5 : 12) ? "" : "none"; m.on("zoom", z); z(); } }
  for (const [c, e] of Object.entries(I.est)) { const el = document.createElement("div"); el.className = "est" + (c === RIO ? " gr" : c === MUDA ? " no" : "");
    marcas[c] = new maplibregl.Marker({element:el, anchor:c === MUDA ? "right" : "top", offset:c === MUDA ? [-34, -8] : [0, 2], opacityWhenCovered:.9}).setLngLat([e.lon, e.lat]).addTo(m); SimMapa.marca(marcas[c]);
    el.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"250px"}).setLngLat([e.lon, e.lat]).setHTML(`<b>${esc(e.n)}</b><br>IDEAM ${esc(c)} · ${cuando(t)}<br>` + (c === RIO ? `Nivel: ${nf(nivel(t)?.[1], 2)} m, una lectura por hora` : c === MUDA ? "Registró 0 toda la noche mientras el río crecía: sensor sin datos confiables" : `Lluvia: ${nf(lluvia(c, t, 60), 1)} mm en 1 hora, ${nf(lluvia(c, t, 180), 1)} en 3 horas, ${nf(lluvia(c, t, 1440), 1)} en 24 horas`)).addTo(m); }; }
  m.on("zoomend", () => { if (!play) tablero(); });
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  return vestido.then(() => { m.addLayer(capaAgua); capasDanos(); nubes3(); SimMapa.poner(SimMapa.pedido(false)); SimMapa.quieto(6000).then(() => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
let nubeT = "", rayoK = "";
const verNubes = () => { m.setLayoutProperty("nubes", "visibility", capas.nubes && !capas.s2 ? "visible" : "none"); NB?.ver({nubes:capas.nub && !capas.s2, oculta:!!capas.s2}); };   // not over the before/after images
// ☁️🌧️ clouds in 3D, GOES rain and CMORPH (simulacion-nubes.js)
function nubes3(){
  if (!NB) { for (const id of ["cNub", "cGot", "cCmo"]) { $("#" + id).checked = false; $("#" + id).disabled = true; } return; }
  NB.poner(m, {antes:"fuera", lejos:9.8, cerca:12, falla:() => { capas.nub = $("#cNub").checked = false; $("#cNub").disabled = true; }}); verNubes(); $("#nubD").oninput = e => NB.opacidad(+e.target.value); NB.opacidad(+$("#nubD").value);
  m.on("click", e => { if (m.queryRenderedFeatures(e.point, {layers:["danos"]}).length) return; const q = NB.toca(e.point), p = q ? [q.lon, q.lat] : e.lngLat.toArray(), l = NB.texto(p[1], p[0]), f = NB.cuadro(utc(t));
    if (q || l) new maplibregl.Popup({maxWidth:"260px"}).setLngLat(p).setHTML((q ? `<b>☁️ Tope de la nube: ${nf(q.km, 1)} km</b><br>sobre el nivel del mar` : "<b>Satélites de NOAA</b>") + l + (f ? `<br>GOES-16, ${cuando((f.ms - utc(0)) / 6e4)}` : "")).addTo(m); });
}
const pre = new Map();
function capasMapa(){
  const g = cuadro(t); for (const f of G.f) if (f.m > t && f.m < t + 90 && !pre.has(f.t)) { const im = new Image(); im.src = DIR + "goes/" + f.t + ".png"; pre.set(f.t, im); }
  if (capas.nubes && g.t !== nubeT) { nubeT = g.t; m.getSource("nubes").updateImage({url:DIR + "goes/" + g.t + ".png"}); }
  NB?.hora(utc(t), play);
  const k = capas.rayos ? String(Math.floor(t / 2)) : "no"; if (k === rayoK) return; rayoK = k;
  m.getSource("rayos").setData({type:"FeatureCollection", features:capas.rayos ? Y.f.filter(r => r[0] <= t && r[0] > t - 30 && SimMapa.visible(r[2], r[1])).map(r => ({type:"Feature", properties:{op:1 - (t - r[0]) / 36}, geometry:{type:"Point", coordinates:[r[2], r[1]]}})) : []});
}

// ---------- time ----------
let ult = 0, hud = 0, ref = 1, quieto = 0;
function pintar(todo){
  cielo(); cursor(); bitacora(); capasMapa(); danosMapa(); const a = performance.now();
  if (todo || a - hud > 160) { hud = a; tablero(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", cuando(t)); }
  m.triggerRepaint();
}
function ir(x){ t = clamp(x, 0, FIN); if (cine && !play) m.jumpTo(pose(objetivo())); pintar(true); }
function reproducir(v){ if (v && t >= FIN - 1) ir(0); play = v; ult = 0; $("#play").textContent = v ? "⏸ Pausa" : "▶ Reproducir"; if (!v) $("#sub").classList.remove("on"); if (v) requestAnimationFrame(paso); }
function paso(a){
  if (!play) return; requestAnimationFrame(paso);
  if (ult && a - ult < (MOVIL() ? 30 : 12)) return;   // phones: about 30 frames per second
  const dt = Math.min(.1, ult ? (a - ult) / 1000 : .016); ult = a; seg += dt;
  // the half hour of the flow goes slowly: about 1 real minute per second at the normal speed
  ref = mez(ref, t > K.ini - 12 && t < K.fin + 4 ? .055 : 1, 1 - Math.exp(-dt * 3));
  t = Math.min(FIN, t + dt * vel * ref); if (subT > 0 && (subT -= dt) <= 0) $("#sub").classList.remove("on");
  camara(dt); pintar(false); if (t >= FIN) { reproducir(false); pintar(true); }
}
function controles(){
  $("#vel").innerHTML = [[10, "10 min / s"], [20, "20 min / s"], [40, "40 min / s"]].map(([v, n]) => `<option value="${v}"${v === vel ? " selected" : ""}>${n}</option>`).join("");
  $("#vel").onchange = e => vel = +e.target.value; $("#play").onclick = () => reproducir(!play); $("#cine").onclick = () => { ponCine(!cine); if (cine && !play) m.flyTo({...pose(objetivo()), duration:CALMA ? 0 : 1500}); };
  $("#rango").max = FIN; $("#rango").oninput = e => ir(+e.target.value);
  const g = $("#graf"), mv = e => { const r = g.getBoundingClientRect(); ir((e.clientX - r.left) / r.width * FIN); };
  g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); mv(e); g.onpointermove = mv; }); for (const k of ["pointerup", "pointercancel"]) g.addEventListener(k, () => g.onpointermove = null);
  addEventListener("keydown", e => { if (e.code === "Space" && !/INPUT|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName)) { e.preventDefault(); reproducir(!play); } });
  $("#vistas").innerHTML = Object.entries(VISTAS).map(([k, v]) => `<button type="button" data-v="${k}">${esc(v.n)}</button>`).join("");
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (!b) return; ponCine(false); marcarVista(b.dataset.v); SimNubes.vista(b.dataset.v === "nubes"); m.flyTo({...pose(VISTAS[b.dataset.v]), duration:CALMA ? 0 : 1800}); };
  SimNubes.controles($("#lluvias"), {sat:"GOES-16"});
  for (const [id, k] of [["cAgua", "agua"], ["cNub", "nub"], ["cNubes", "nubes"], ["cRayos", "rayos"], ["cEst", "est"], ["cDanos", "danos"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; verNubes(); pintar(true); }; }
  $("#s2").onclick = e => { const b = e.target.closest("button"); if (!b) return; capas.s2 = b.dataset.s; $("#s2").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); for (const k of ["antes", "despues"]) m.setLayoutProperty(k, "visibility", capas.s2 === k ? "visible" : "none"); verNubes(); danosMapa();
    if (capas.s2 && (m.getZoom() < 12 || m.getZoom() > 14.3)) { ponCine(false); m.flyTo({...pose(VISTAS.canon), duration:CALMA ? 0 : 1500}); } m.triggerRepaint(); };
  $("#verDan").onclick = () => { reproducir(false); ponCine(false); capas.danos = $("#cDanos").checked = true; if (capas.s2) $('#s2 [data-s=""]').click(); if (t < K.fin) ir(720); marcarVista("danos"); pintar(true); m.flyTo({...pose(VISTAS.danos), duration:CALMA ? 0 : 1800}); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(dib, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; });
}

(async () => {
  const js = n => fetch(DIR + n + ".json").then(r => { if (!r.ok) throw new Error(n + " " + r.status); return r.json(); });
  SimMapa.carga($("#carga")); SimMapa.relieve(DIR); const [laminas, corte] = [SimMapa.foto(LAMINAS()), js("corte")];
  const nub = SimNubes.cargar(DIR).then(n => NB = n).catch(e => console.warn("Nubes", e));
  let Z; [I, G, Y, S2, K, DN, RG, A, Z] = await Promise.all([js("ideam"), js("goes"), js("rayos"), js("s2"), js("crecida"), js("danos"), js("region"), png(DIR + "crecida.png"), png(DIR + "relieve.png")]);
  await nub; Y.f = Y.f.filter(r => dentro(r[2], r[1]));   // only what the map shows
  maxNiv = Math.max(...I.est[RIO].s.filter(p => p[0] >= 0 && p[0] <= FIN).map(p => p[1]));
  const o = maplibregl.MercatorCoordinate.fromLngLat(PEAJE); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits(); armarMalla(Z);
  const l = []; for (let i = 0; i < A.length; i += 4) { const v = A[i] * 256 + A[i + 1]; if (v) l.push(v); } LLEG = Uint16Array.from(l).sort();
  // satellite and estimate facts come from the data itself
  BIT.push({t:K.ini, x:"El flujo entra por la parte alta de la zona inundada.", f:"Estimado en esta página", q:`17 jul, cerca de las ${hh(fecha(K.ini))}`}); BIT.sort((a, b) => a.t - b.t);
  textos(); controles(); await protocolo(); await mapa(await laminas, SimMapa.corte(await corte)); dib(); const p = new URLSearchParams(location.search); ir(clamp(+p.get("t") || 0, 0, FIN)); 
  // the map appears once its first view is complete (or after 8 s on a slow connection)
  SimMapa.alCambiar(() => { rayoK = ""; pintar(true); });
  SimMapa.botones({ev:"quetame-2023", titulo:"Avenida torrencial de Quetame, julio de 2023", en:$("#tl .row"), estado:() => ({t}), alQuitar:() => { ponCine(false); marcarVista(null); }});
  await SimMapa.quieto(); $("#carga").classList.add("fin"); precargar();
  if (!p.has("t") && !CALMA && !play && t === 0) reproducir(true);
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
