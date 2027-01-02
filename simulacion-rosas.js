/* ⛰️ Simulación del deslizamiento de Rosas (Cauca), 9 ene 2023 (simulacion-rosas.html).
   MapLibre (vendor) + relief at true height (1×) + Esri imagery. One custom WebGL layer (capaAgua) paints the moving ground on its own
   mesh (relieve.png) from masa.png: R,G = half minutes when the movement starts there, B = 1 channel + 2 bare soil + 4 × stage, and
   ruta.png: R,G = direction downhill. Each stage of the slope appears all at once and its material always moves downhill; only the
   flow in the channel has a front, and it goes downstream. Never draw the slope filling from the foot up: it looks like it climbs.
   Measured or published: the outlines of 10, 13 and 18 January (Servicio Geológico Colombiano), the outline, buildings and roads of
   3 February (ICube-SERTIT for the International Charter), GOES-16 clouds and rain, CMORPH, IDEAM gauges, Sentinel-2.
   Estimated: what happens between those dates (tools/simulacion_rosas.py). The page says so in "Cómo se hizo".
   Time t = minutes since 2023-01-04 00:00 hora Colombia. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k, sua = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const MOVIL = () => innerWidth <= 820, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const DIR = "data/simulacion/rosas-2023/", VER = "?v=3", FIN = 21600, T0 = Date.UTC(2023, 0, 4), CENTRO = [-76.7768, 2.2425];
const utc = x => T0 + (x + 300) * 6e4;   // real UTC of a minute: Colombia is UTC−5

const VISTAS = {
  region:{n:"Región", c:[-76.72, 2.3], z:9, b:0, p:25},
  ladera:{n:"Ladera", c:[-76.7768, 2.2455], z:14.1, b:12, p:60},
  corona:{n:"Corona", c:[-76.7762, 2.2500], z:15.1, b:18, p:56},
  via:{n:"Vía Panamericana", c:[-76.777, 2.2418], z:15.6, b:20, p:58},
  quebrada:{n:"Quebrada Chontaduro", c:[-76.7785, 2.2345], z:14.4, b:8, p:56},
  danos:{n:"Daños", c:[-76.7765, 2.2445], z:14.4, b:0, p:25},
  nubes:{n:"☁️ Nubes", c:[-76.72, 2.3], z:8.6, b:0, p:55}};
const suelto0 = SimMapa.pedido(true);   // it opens as a block, without the surroundings
const BLOQUE = {c:[-76.776, 2.236], z:12.55, b:14, p:54};
const DAN = {1:["#e31a1c", "Edificios destruidos"], 0:["#ffd92f", "Edificios posiblemente dañados"]}, SIN = "#e9e4da";
const LUG = [["Popayán", -76.6063, 2.4419, "g"], ["Rosas", -76.7403, 2.2609, "g"], ["El Bordo", -76.9839, 2.1147, "g"], ["Quebrada Chontaduro", -76.7797, 2.2292, "r"]];
const CONT = {s10:["#2fd3b0", "10 de enero", "10"], s13:["#ffb02e", "13 de enero", "13"], s18:["#ff4b3e", "18 de enero", "18"], feb:["#f5ca7b", "3 de febrero", ""]};

const U = {manual:"https://ideam.gov.co/file-download/download/public/12673", sgc:"https://www2.sgc.gov.co/Noticias/tpaginas/Concepto_Tecnico_SGC_Rosas_Cauca_20220124.pdf", carta:"https://disasterscharter.org/activations/landslide-in-colombia-activation-794-", mapa:"https://disasterscharter.org/cos-api/api/file/public/article-image/28554633",
  esp:"https://www.elespectador.com/colombia/mas-regiones/emergencia-en-cauca-por-deslizamiento-de-tierra/", semana:"https://www.semana.com/nacion/cali/articulo/cierre-total-en-la-via-panamericana-por-derrumbe-en-rosas-cauca-estas-son-las-rutas-alternas/202315/", flood:"https://floodlist.com/america/colombia-landslide-cauca-january-2023",
  goes:"https://registry.opendata.aws/noaa-goes/", cmorph:"https://www.ncei.noaa.gov/products/climate-data-records/precipitation-cmorph"};
const SGC = "Servicio Geológico Colombiano", dia = (d, h = 0, mi = 0) => (d - 4) * 1440 + h * 60 + mi;
// ---------- documented facts (t, text, source, url, label of the time, big) ----------
const BIT = [
  [0, "Aparecen las primeras fisuras, de 20 a 30 cm, cerca del colegio Alfonso Córdoba. La comunidad empieza a vigilarlas.", SGC, U.sgc, "4 ene"],
  [dia(8, 12), "Termina la evacuación de La Soledad, Santa Clara, Párraga Viejo y Chontaduro.", SGC, U.sgc, "8 ene"],
  [dia(9, 4), "Según los testigos, se definen la corona y los flancos y se desplaza toda la ladera, empezando por el borde de la quebrada Chontaduro.", SGC, U.sgc, "", 1],
  [dia(9, 9, 34), "La prensa informa siete viviendas destruidas y la vía Panamericana cerrada en el kilómetro 75.", "El Espectador", U.esp],
  [dia(9, 13, 20), "Una fotografía muestra el lodo que quedó en el cauce, aguas abajo de la escuela de Chontaduro.", SGC, U.sgc],
  [dia(9, 18, 31), "Se publica el video en que colapsan la escuela y cuatro viviendas de La Soledad.", "El Tiempo, en X", "https://x.com/ELTIEMPO/status/1612592955994390529"],
  [dia(9, 23, 30), "El pluviómetro de Párraga registra 94,8 mm en el día. El satélite solo calcula 6,7 mm.", SGC + ", con datos del IDEAM, y NOAA", U.sgc, "9 ene"],
  [dia(10, 8, 11), "Se registran 163 familias evacuadas y ninguna persona fallecida.", "Semana", U.semana],
  [dia(10, 9, 59), "Se publica el video de seis personas rescatadas con grúa desde un helicóptero.", "Ministerio de Defensa, en X", "https://x.com/mindefensa/status/1612826404567015424"],
  [dia(10, 12), "El terreno afectado mide 64,72 hectáreas.", SGC, U.sgc, "10 ene"],
  [dia(11, 18, 30), "El agua de la lluvia provoca otro movimiento importante en el cuerpo del deslizamiento.", SGC, U.sgc],
  [dia(13, 12), "Ya son 87,16 hectáreas. En dos días el flujo avanzó unos 16 m más sobre la vía.", SGC, U.sgc],
  [dia(16, 21, 20), "Se activa la Carta Internacional sobre el Espacio y las Grandes Catástrofes, por solicitud de la UNGRD.", "International Charter, activación 794", U.carta],
  [dia(18, 12), "89,12 hectáreas. El borde superior retrocedió 114 m desde el 10 de enero.", SGC, U.sgc, "18 ene"],
  [FIN - 1, "El satélite Pléiades toma la imagen con la que ICube-SERTIT cuenta los edificios y las vías destruidos.", "ICube-SERTIT", U.mapa, "3 feb"]]
  .map(([t, x, f, u, q, g]) => ({t, x, f, u, q, g}));

let I, DI, PA, S2, K, C, TR, A, RU, NB, m, t = 0, play = false, cine = true, vel = 360, va = 0, seg = 0, EDI, CMH = [];
const capas = {masa:"anim", nub:true, ir:false, danos:true, via:true, ver:true, est:true, vid:true, s2:""};
const DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fecha = x => new Date(T0 + x * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const dm = d => `${d.getUTCDate()} ${MES[d.getUTCMonth()]}`, cuando = x => `${dm(fecha(x))}, ${hh(fecha(x))}`;

// ---------- videos of the FloodList article: they play from the original post, nothing is copied ----------
// Each place was found by comparing the video with Esri's satellite image, the SGC outlines and the figures of its report. fr: scenes [second, place or null, what is seen]
const X_ = (u, id) => ({url:`https://x.com/${u}/status/${id}`, marco:`https://platform.twitter.com/embed/Tweet.html?id=${id}&lang=es&dnt=true&theme=light`, en:"X"});
const LUGV = {
  soledad:{n:"Escuela de La Soledad, en la corona", c:[-76.7762, 2.2516], t:dia(9, 18, 31), z:16.2, b:-10, k:"Probable", p:"El video indica que es la escuela de La Soledad. En la imagen de satélite, el grupo de edificios más grande de la vereda queda justo sobre el borde que el SGC dibujó el 10 de enero."},
  via:{n:"Vía Panamericana, lado occidental de la quebrada", c:[-76.7784, 2.2417], t:dia(9, 13, 20), z:16.3, b:10, k:"Segura", p:"Es la misma escena de la figura 39 del informe del SGC, que da el lugar y la fecha: 9 de enero."},
  chontaduro:{n:"Escuela de Chontaduro", c:[-76.7772, 2.2421], t:dia(10, 12), z:16.4, b:-15, k:"Segura", p:"Coinciden el edificio de techo azul, la cancha y la vía con la imagen de satélite y con la figura 41 del informe del SGC."},
  oriente:{n:"Borde oriental, camino a La Soledad", c:[-76.77305, 2.2484], t:dia(10, 18, 59), z:16.2, b:-22, k:"Probable", p:"Coinciden la vivienda junto al borde, la curva del camino, el potrero superior y la corona al fondo. No hay un texto que lo confirme."}};
const VID = [
  {f:"El Tiempo", q:"Publicado el 9 ene, 6:31 p. m. Imágenes de @juanfotosadn", ...X_("ELTIEMPO", "1612592955994390529"), fr:[["0:00", "soledad", "Colapso de la escuela y las viviendas del borde"]]},
  {f:"Erika Sánchez", q:"Publicado el 10 ene, 1:22 p. m. Une videos de varios lugares", ...X_("ErikaTatianaSn2", "1612877481685487617"), fr:[["0:00", "via", "El lodo cubre la vía"], ["0:18", null, "Lodo y árboles caídos, de cerca"], ["0:40", "soledad", "Colapso de las viviendas del borde, vista lejana"]]},
  {f:"Gobernación del Cauca", q:"Sin fecha visible. Enero de 2023", url:"https://www.facebook.com/GobCauca/videos/977875200014438/", marco:"https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent("https://www.facebook.com/GobCauca/videos/977875200014438/") + "&show_text=false", en:"Facebook", ancho:1, fr:[["0:00", "via", "El lodo cubre la vía, en el centro de la pantalla"], ["0:12", "chontaduro", "La escuela y la vía desde el aire"], ["0:14", null, "Visita del gobernador y albergue"]]},
  {f:"Ministerio de Defensa: Ejército", q:"Publicado el 10 ene, 6:59 p. m.", ...X_("mindefensa", "1612962273328259072"), fr:[["0:00", null, "Borde agrietado, con personas caminando"], ["0:22", "oriente", "El borde oriental y la corona, desde un dron"], ["0:30", null, "Reparto de ayudas en una calle"]]},
  {f:"Ministerio de Defensa: Fuerza Aérea", q:"Publicado el 10 ene, 9:59 a. m.", ...X_("mindefensa", "1612826404567015424"), fr:[["0:00", null, "Rescate con grúa. El deslizamiento se ve a distancia y ninguna fuente indica el lugar"]]}];

// ---------- data access ----------
const lluvia = (c, x, w) => I.est[c].s.reduce((s, [h, v]) => (h + 1) * 60 > x - w && (h + 1) * 60 <= x ? s + v : s, 0);   // gauge: sums of each hour
const sat = (a, b) => CMH.slice(a, b).reduce((s, v) => s + v, 0);   // CMORPH in the cell of the landslide, from hour a to hour b since 4 January
// rain of a whole day of January: the gauge of Párraga (its published data end on the 9th) and the satellite
const enTierra = n => PA.mm[n + 20] ?? null, enSat = n => DI.mm[n + 30], mm = v => v == null ? "sin dato" : nf(v, 1) + " mm";
const cuenta = x => { const n = [0, 0]; for (const e of EDI) if (e.t <= x) n[e.d]++; return n; };
// minute when a place is already inside the moving ground, null outside the outline of 18 January. On the slope there is no hour for each
// point: it is the end of its stage. In the channel, when the flow gets there
function llega(lo, la){ const x = Math.floor((lo * R / 180 - K.esq[0]) / K.res), y = Math.floor((K.esq[1] - Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * R / Math.PI) / K.res); if (x < 0 || y < 0 || x >= K.w || y >= K.h) return null; const o = (y * K.w + x) * 4, a = (A[o] * 256 + A[o + 1]) / 2, k = A[o + 2] >> 2; return a ? k ? K.fin[k] : a : null; }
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
// hectares by minute: the ones the SGC published for each date, in a straight line between them
function hectareas(x){ const p = [[K.ini, 0], [K.ini + K.dur, K.ha_sgc[1][1]], ...K.ha_sgc.slice(1)]; if (x <= K.ini) return 0; for (let i = 1; i < p.length; i++) if (x <= p[i][0]) return mez(p[i - 1][1], p[i][1], (x - p[i - 1][0]) / (p[i][0] - p[i - 1][0])); return p[p.length - 1][1]; }

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const VS = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
void main(){ v_uv = a_uv; vec4 c = u_m * vec4(a_p, 1.), f = u_m * vec4(a_p + (u_cam - a_p) * .02, 1.); gl_Position = vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const FS = `precision highp float; uniform sampler2D u_a, u_r; uniform vec2 u_sz; uniform float u_t, u_seg, u_w; uniform vec4 u_fin; varying vec2 v_uv;
float hs(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
float suelo(vec2 p){ return ns(p * .3) * .5 + ns(p * .75 + 7.) * .32 + ns(p * 1.7 + 3.) * .18; }
void main(){
  vec2 p = v_uv * u_sz - .5, i = floor(p), f = p - i, dir = vec2(0.); float w = 0., d = 0., q1 = 0., viva = 0., fr = 0.;   // d: bare soil, q1: in the channel, fr: front of the flow
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(mod(float(k), 2.), floor(float(k) / 2.)), uv = (i + o + .5) / u_sz; vec4 c = texture2D(u_a, uv);
    float a = (floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5)) / 2., b = floor(c.b * 255. + .5), et = floor(b / 4.), g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y); b -= et * 4.;
    if (a > .05 && a <= u_t) {
      float fin = et < .5 ? a : et < 1.5 ? u_fin.y : et < 2.5 ? u_fin.z : u_fin.w;   // the slope of each stage comes in evenly, the flow at once
      if (et > .5) { float r = 1. - clamp((u_t - a) / (fin - a), 0., 1.); g *= 1. - r * r * r; }
      w += g; dir += g * (texture2D(u_r, uv).rg * 255. - 128.) / 127.; viva += g * exp(-max(u_t - fin, 0.) / max(150., u_w * 14.)); if (et < .5) fr += g * exp(-(u_t - a) / u_w); if (b > 1.5) d += g; if (mod(b, 2.) > .5) q1 += g; }
  }
  if (w < .02) discard; d /= w; q1 /= w; viva /= w; fr /= w; dir /= max(length(dir), .001);
  // the ground slides along the slope: two copies of the same texture take turns, so it never jumps back
  vec2 q = v_uv * u_sz; float f1 = fract(u_seg * .28), f2 = fract(f1 + .5), m = abs(1. - 2. * f1), n = suelo(q), n2 = ns(q * .13 + 5.);
  float corre = mix(suelo(q - dir * f1 * 13.), suelo(q - dir * f2 * 13. + 31.), m);
  vec3 lodo = mix(vec3(.30, .17, .08), vec3(.86, .64, .42), smoothstep(.36, .64, corre));
  vec3 seco = mix(vec3(.55, .39, .25), vec3(.80, .64, .46), n * .6 + n2 * .4), verde = mix(vec3(.36, .37, .20), vec3(.58, .51, .32), n);
  seco = mix(seco, seco * .82, q1);
  vec3 col = mix(mix(verde, seco, smoothstep(.2, .8, d)), lodo, viva * .9); col = mix(col, vec3(1., .88, .66), fr * .7);
  float a = min(1., w * 1.05) * mix(.66, .92, smoothstep(.2, .8, max(d, viva)));
  gl_FragColor = vec4(col * a, a);
}`;
const capaAgua = {id:"agua", type:"custom", renderingMode:"3d",
  onAdd(map, gl){
    const sh = (T, s) => { const o = gl.createShader(T); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = this.p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.u = Object.fromEntries(["u_m", "u_cam", "u_a", "u_sz", "u_t", "u_seg", "u_w", "u_r", "u_fin"].map(n => [n, gl.getUniformLocation(p, n)])); this.a = ["a_p", "a_uv"].map(n => gl.getAttribLocation(p, n));
    this.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, MALLA.pos, gl.STATIC_DRAW);
    this.i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, MALLA.idx, gl.STATIC_DRAW);
    [this.t, this.r] = [A, RU].map(dat => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, K.w, K.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, dat);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return x; });
  },
  render(gl, o){
    if (capas.masa !== "anim" || capas.s2) return;   // the satellite images are shown clean, to compare
    const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i];   // matrix relative to O, in double precision
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const c = maplibregl.MercatorCoordinate.fromLngLat(m.transform.getCameraLngLat());
    gl.useProgram(this.p); gl.uniformMatrix4fv(this.u.u_m, false, W); gl.uniform3f(this.u.u_cam, c.x - O[0], c.y - O[1], m.transform.getCameraAltitude() * UZ);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i);
    gl.enableVertexAttribArray(this.a[0]); gl.vertexAttribPointer(this.a[0], 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(this.a[1]); gl.vertexAttribPointer(this.a[1], 2, gl.FLOAT, false, 20, 12);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.uniform1i(this.u.u_a, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.r); gl.uniform1i(this.u.u_r, 1); gl.uniform4fv(this.u.u_fin, K.fin); gl.activeTexture(gl.TEXTURE0); gl.uniform2f(this.u.u_sz, K.w, K.h);
    gl.uniform1f(this.u.u_t, t); gl.uniform1f(this.u.u_seg, seg % 1000); gl.uniform1f(this.u.u_w, Math.max(.7, va * .12));
    gl.drawElements(gl.TRIANGLES, MALLA.idx.length, gl.UNSIGNED_INT, 0); this.a.forEach(a => gl.disableVertexAttribArray(a)); gl.depthMask(true);
  }};

// ---------- sky ----------
// only the night of the movement is dark: at the normal speed a day lasts four seconds and the sky would blink
function noche(x){ if (x < dia(8, 14) || x > dia(9, 12)) return 0; const h = x / 60 % 24; return h >= 12 ? sua(17.8, 19, h) : 1 - sua(5.4, 6.5, h); }
const mc = (a, b, k) => `rgb(${[1, 3, 5].map(i => Math.round(mez(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), k)))})`;
let cieloK = -1;
function cielo(){
  const n = noche(t), k = Math.round(n * 24); if (k === cieloK) return; cieloK = k; const hor = mc("#d3dbe3", "#1b2338", n);
  SimMapa.cielo({"sky-color":mc("#8fa9c2", "#060913", n), "horizon-color":hor, "fog-color":hor, "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.75}); $(".mapwrap").style.background = hor; SimMapa.noche(n);
}

// ---------- camera ----------
const zv = v => v.z - (MOVIL() ? .9 : 0), pose = v => { if ((v === VISTAS.region || v === VISTAS.nubes) && SimMapa.suelto) v = BLOQUE; return {center:v.c, zoom:zv(v), bearing:v.b, pitch:MOVIL() ? Math.min(v.p, 54) : v.p}; };   // alone, the block is the whole region
// always looking up the slope from below, so that downhill is down on the screen
function objetivo(){
  if (t < dia(5, 12)) return VISTAS.region;
  if (t < K.ini - 1) return VISTAS.ladera;
  if (t < dia(10, 12)) return VISTAS.ladera;
  return t < dia(13, 12) ? VISTAS.quebrada : t < dia(18) ? VISTAS.corona : VISTAS.danos;
}
function camara(dt){
  if (!cine) return;
  const q = pose(objetivo()), c = m.getCenter(), k = 1 - Math.exp(-dt * 1.1), b = m.getBearing(), giro = CALMA ? 0 : 9 * Math.sin(seg * .07), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c.lng, q.center[0], k), mez(c.lat, q.center[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k * .7, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
let marcas = {}, rotV = [];
function tablero(){
  const d = fecha(t), [po, ds] = cuenta(t), q = hectareas(t), n = d.getUTCDate();
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${dm(d)} 2023`; $("#rh").textContent = hh(d);
  $("#rpaD").textContent = $("#rllD").textContent = dm(d); $("#rpa").textContent = mm(enTierra(n)); $("#rllu").textContent = mm(enSat(n)); $("#rha").textContent = nf(q) + " ha"; $("#redi").textContent = nf(ds);
  const v = tramoRoto(t);
  $("#met").innerHTML = [["Terreno en movimiento", nf(q) + " ha", q > 0], ["Edificios destruidos", nf(ds), ds > 0], ["Vía Panamericana", v ? "Cortada" : "Abierta", v],
    [`Pluviómetro, todo el ${dm(d)}`, mm(enTierra(n))], [`Satélite, todo el ${dm(d)}`, mm(enSat(n))], ["Días desde las primeras grietas", nf(Math.floor(t / 1440))]].map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join("");
  for (const [c, k] of Object.entries(marcas)) { const el = k.getElement(); el.style.display = capas.est ? "" : "none"; el.textContent = c === "parraga" ? `🌧️ ${mm(enTierra(n))}` : `🌧️ ${nf(lluvia(c, t, 1440), 1)} mm`; }
}
const tramoRoto = x => x >= C.t_via;
let bitI = -2, subT = 0;
function bitacora(){
  let i = -1; BIT.forEach((b, k) => { if (b.t <= t) i = k; });
  if (i === bitI) return; const adelante = i > bitI; bitI = i;
  document.querySelectorAll("#bit li").forEach((li, k) => { li.classList.toggle("fut", k > i); li.classList.toggle("cur", k === i); });
  const b = BIT[i]; if (!b || !adelante || !play) { $("#sub").classList.remove("on"); return; }
  $("#sub").innerHTML = `${esc(b.x)}<small>${esc(b.q || cuando(b.t))} · ${esc(b.f)}</small>`; $("#sub").classList.toggle("gr", !!b.g); $("#sub").classList.add("on"); subT = b.g ? 9 : 5.5;
}

// ---------- videos ----------
let pines = [];
function verVideo(i){
  const v = VID[i], d = $("#vid"); $("#vidT").textContent = v.f; $("#vidQ").textContent = v.q; $("#vidM").innerHTML = `<iframe src="${esc(v.marco)}" title="Video de ${esc(v.f)}" class="${v.ancho ? "ancho" : ""}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  $("#vidO").href = v.url; $("#vidO").textContent = `Abrir la publicación original en ${v.en} ↗`; reproducir(false); d.showModal();
}
function irLugar(k){ const l = LUGV[k]; reproducir(false); ponCine(false); marcarVista(null); capas.vid = $("#cVid").checked = true; if (capas.s2) $('#s2 [data-s=""]').click(); ir(l.t); verPines(); m.flyTo({...pose({c:l.c, z:l.z, b:l.b, p:60}), duration:CALMA ? 0 : 1800}); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); }
function verPines(){ for (const p of pines) p.getElement().style.display = capas.vid && !capas.s2 && m.getZoom() >= 12.6 ? "" : "none"; }
function videos(){
  $("#vids").innerHTML = VID.map((v, i) => `<li><b>${esc(v.f)}</b><small>${esc(v.q)}</small>${v.fr.map(([s, k, x]) => `<div class="frm"><span>${s}</span><span>${esc(x)}${k ? `<br><button type="button" class="lk" data-l="${k}">📍 ${esc(LUGV[k].n)}</button> <em>${LUGV[k].k.toLowerCase()}</em>` : "<br><em>sin ubicar</em>"}</span></div>`).join("")}<button type="button" class="btn" data-v="${i}">▶ Ver el video</button></li>`).join("");
  $("#vids").onclick = e => { const b = e.target.closest("button"); if (!b) return; b.dataset.l ? irLugar(b.dataset.l) : verVideo(+b.dataset.v); };
  $("#vid").addEventListener("close", () => $("#vidM").innerHTML = ""); $("#vidX").onclick = () => $("#vid").close(); $("#vid").onclick = e => { if (e.target === $("#vid")) $("#vid").close(); };
  pines = Object.entries(LUGV).map(([k, l]) => {
    const el = document.createElement("button"), mk = new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat(l.c).addTo(m), V = VID.flatMap((v, i) => v.fr.filter(f => f[1] === k).map(f => [i, v.f, f[0]])); el.type = "button"; el.className = "pvid"; el.textContent = "🎥"; el.setAttribute("aria-label", "Videos: " + l.n); SimMapa.marca(mk);
    el.onclick = ev => { ev.stopPropagation(); const c = document.createElement("div"); c.innerHTML = `<b>${esc(l.n)}</b><p style="margin:4px 0 6px"><b>Ubicación ${l.k.toLowerCase()}.</b> ${esc(l.p)}</p>${V.map(([i, f, s]) => `<button type="button" class="btn" data-v="${i}" style="display:block;width:100%;margin-top:5px;text-align:left">▶ ${esc(f)}, desde ${s}</button>`).join("")}`; c.onclick = e => { const b = e.target.closest("button"); if (b) verVideo(+b.dataset.v); }; new maplibregl.Popup({maxWidth:"270px", ...(MOVIL() ? {anchor:"top", offset:[0, 4]} : {offset:[0, -30]})}).setLngLat(l.c).setDOMContent(c).addTo(m); };
    return mk; }); m.on("zoom", verPines); verPines();
}

// ---------- charts ----------
let fondo;
function dib(){
  const c = $("#cg"), r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d;
  const g = c.getContext("2d"); g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; const X = x => x / FIN * w, y1 = h - 17, al = y1 - 14;
  // the two rains of each day on the same scale, 0 to 100 mm, like the hectares
  for (let n = 4; n < 19; n++) { const x = X((n - 4) * 1440), a = X(1440) * .4; [[enTierra(n), "#8fe0ff"], [enSat(n), "#4a78c9"]].forEach(([v, k], i) => { if (v) { g.fillStyle = k; g.fillRect(x + X(1440) * .08 + i * a, y1 - v / 100 * al, a - 1, v / 100 * al); } }); }
  g.strokeStyle = "#ffb27a"; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= FIN; x += 30) { const y = y1 - hectareas(x) / 100 * al; x ? g.lineTo(X(x), y) : g.moveTo(X(x), y); } g.stroke();
  g.fillStyle = "#ffb27a"; for (const [x, v] of K.ha_sgc.slice(1)) { g.beginPath(); g.arc(X(x), y1 - v / 100 * al, 3.5, 0, 7); g.fill(); }
  const cada = w < 520 ? 3 : 1; for (let n = 0; n < 15; n += cada) { const x = X(n * 1440); g.fillStyle = "#3a4456"; g.fillRect(x, 0, 1, y1 + 4); g.fillStyle = "#c5ccd8"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(`${n + 4}${n % 3 && w < 900 ? "" : " ene"}`, x + 3, h); }
  g.textAlign = "left"; g.textBaseline = "top"; g.fillStyle = "#9db9ec"; g.fillText("100 mm · 100 ha", 5, 3);
  fondo = document.createElement("canvas"); fondo.width = c.width; fondo.height = c.height; fondo.getContext("2d").drawImage(c, 0, 0); cursor(); diaria();
}
function cursor(){
  if (!fondo) return; const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondo, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / FIN * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}
// rain of each day since 11 December, gauge and satellite on the same scale
function diaria(){
  const c = $("#ca"), w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return; c.width = w * d; c.height = h * d; const g = c.getContext("2d"), N = 39, X = i => 28 + i / N * (w - 32), Y = v => h - 18 - v / 100 * (h - 34), a = (X(1) - X(0)) * .45;
  g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; g.strokeStyle = "#e6e9ee"; g.textBaseline = "middle"; g.textAlign = "right";
  for (const v of [0, 50, 100]) { g.beginPath(); g.moveTo(28, Y(v)); g.lineTo(w - 4, Y(v)); g.stroke(); g.fillStyle = "#5b6574"; g.fillText(v, 24, Y(v)); }
  g.fillStyle = "#f1f3f6"; g.fillRect(X(30), Y(100), X(N) - X(30), Y(0) - Y(100)); g.fillStyle = "#5b6574"; g.textAlign = "center"; g.fillText("Pluviómetro", (X(30) + X(N)) / 2, Y(88)); g.fillText("sin dato", (X(30) + X(N)) / 2, Y(74));
  for (let i = 0; i < N; i++) [[PA.mm[i], "#0b7fab"], [DI.mm[i + 10], "#a9b9d6"]].forEach(([v, k], j) => { if (v) { g.fillStyle = k; g.fillRect(X(i) + j * a, Y(v), Math.max(1, a), Y(0) - Y(v)); } });
  g.textAlign = "right"; g.textBaseline = "bottom"; g.fillStyle = "#0b7fab"; g.font = "600 11px 'IBM Plex Sans',system-ui,sans-serif"; g.fillText("9 ene: 94,8", X(29) + a, Y(95)); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif";
  g.fillStyle = "#5b6574"; g.textAlign = "left"; for (const [i, x] of [[0, "11 dic"], [14, "25 dic"], [29, "9 ene"]]) g.fillText(x, X(i), h);
}

// ---------- static texts ----------
const AYUDA = {anim:() => ["", "Los contornos del 10, 13 y 18 de enero son del Servicio Geológico Colombiano. La ladera se mueve cuesta abajo, hacia la quebrada. Lo que pasa entre una fecha y otra es una estimación."],
  s10:() => ["s10", "64,72 ha, según el Servicio Geológico Colombiano."], s13:() => ["s13", "87,16 ha, según el Servicio Geológico Colombiano."], s18:() => ["s18", "89,12 ha, según el Servicio Geológico Colombiano."],
  feb:() => ["feb", "Más de 90 ha, según ICube-SERTIT, con las zonas aisladas y los dos brazos inferiores. En esos brazos se construyó la variante, así que parte puede ser terreno movido por las obras; el mapa no lo aclara."], "":() => ["", ""]};
function ayudas(){
  const [c, x] = AYUDA[capas.masa](); $("#masaH").textContent = x;
  $("#leyA").innerHTML = capas.masa === "anim" ? '<span class="k"><i style="background:#b58a5e"></i>Suelo removido, sin vegetación</span><span class="k"><i style="background:#7a7444"></i>Terreno desplazado con su vegetación</span>' : c ? `<span class="k"><i style="background:${CONT[c][0]}"></i>Contorno del ${CONT[c][1]}</span>` : "";
}
function textos(){
  const f2 = s => `${+s.slice(6)} ${MES[+s.slice(4, 6) - 1]} ${s.slice(0, 4)}`, S = TR.sertit, a = (u, x) => `<a href="${u}" target="_blank" rel="noopener">${x}</a>`, [AR, BA] = [I.est["26015040"], I.est["52015501"]];
  const suma = i => DI.mm.slice(i + 10, 40).reduce((q, v) => q + v, 0), horas = CMH.length ? ` La diferencia no se debe al horario: de 7 a 7, el satélite da ${nf(sat(103, 127))} mm hasta el 9 y ${nf(sat(127, 151))} mm hasta el 10.` : "";
  $("#par").innerHTML = `<table class="dos"><tr><th></th><th>Pluviómetro<small>medido en tierra</small></th><th>Satélite<small>calculado</small></th></tr>${[["9 de enero", "", 94.8, DI.mm[39]], ["15 días", "25 dic a 9 ene", PA.d15, suma(14)], ["30 días", "11 dic a 9 ene", PA.d30, suma(0)]].map(([x, q, a, b]) => `<tr><td>${x}${q ? `<small>${q}</small>` : ""}</td><td><b>${nf(a, 1)} mm</b></td><td>${nf(b, 1)} mm</td></tr>`).join("")}</table>
    <p><b>Para conocer la lluvia en este lugar, el dato válido es el del pluviómetro.</b> Es la estación Párraga del IDEAM, a 1,6 km del deslizamiento.</p>`;
  $("#llh").innerHTML = `<b>¿Por qué el satélite calcula tan poca lluvia?</b> No mide la lluvia directamente: la estima desde el espacio y calcula el promedio de una celda de unos 27 km de lado. Un aguacero intenso sobre una sola montaña casi no se refleja en ese promedio.${horas}`;
  $("#llq").innerHTML = `<b>¿Cuánto cayó antes de las 4:00 a. m.?</b> No se conoce. El IDEAM cuenta el día de lluvia ${a(U.manual, "de 7:00 a 7:00")} y el informe del SGC no indica qué horas cubren los 94,8 mm. Una parte pudo caer después del deslizamiento. Sin ese día, el pluviómetro ya sumaba ${nf(PA.d15 - 94.8)} mm desde el 25 de diciembre.`;
  $("#s2h").textContent = `Antes: ${S2.antes.map(f2).join(", ")}. Después: ${S2.despues.map(f2).join(", ")}, con algunas nubes. Al mostrarlas se ocultan el deslizamiento y las nubes de GOES.`;
  $("#dan").innerHTML = `<div class="dan"><i style="background:${DAN[1][0]}"></i><b>${S.destruidos.length}</b><span>${DAN[1][1]}</span><i style="background:${DAN[0][0]}"></i><b>${S.posibles.length}</b><span>${DAN[0][1]}</span><i style="background:#ff5a1f"></i><b>${nf(VD / 1000, 1)} km</b><span>Vías destruidas</span></div>
    <p>Son los puntos y las líneas que se logran distinguir en la imagen del mapa. ICube-SERTIT informa de <b>unos 100 edificios destruidos</b> y más de 90 hectáreas.</p>
    <p class="hint">Fuente: ${a(U.mapa, "mapa de impacto de ICube-SERTIT")} para la ${a(U.carta, "Carta Internacional, activación 794")}, con una imagen Pléiades del 3 de febrero de 2023. Es un análisis rápido, sin verificar en terreno. © ICube-SERTIT 2023. Pléiades © CNES 2023, distribución Airbus DS.</p>`;
  $("#res").innerHTML = `<table>${[["Personas muertas", "0"], ["Personas afectadas", "607"], ["Hogares afectados", "219"], ["Viviendas afectadas", "al menos 150"], ["Vía Panamericana destruida", "unos 300 m"], ["Material en movimiento", "más de 20 millones de m³"]].map(([x, y]) => `<tr><td>${x}</td><td>${y}</td></tr>`).join("")}</table>
    <p style="margin-top:12px"><b>Por vereda</b></p><table><tr><th>Vereda</th><th>Hogares</th><th>Personas</th></tr>${[...C.veredas].sort((x, y) => y.hogares - x.hogares).map(v => `<tr><td>${esc(v.n)}</td><td>${v.hogares}</td><td>${v.personas}</td></tr>`).join("")}<tr><td>Sin establecer</td><td>2</td><td>6</td></tr></table>
    <p class="hint">Fuentes: ${a(U.sgc, "informe del SGC")}, con el censo de la UNGRD, y ${a(U.carta, "Carta Internacional")} para las muertes. La Carta habla de 715 personas de 12 veredas.</p>`;
  $("#fte").innerHTML = `<p><b>Datos medidos o publicados</b></p><ul>
    <li><b>Contornos del 10, 13 y 18 de enero</b>, hora del movimiento, velocidad del flujo, lluvia de Párraga y hogares por vereda: ${a(U.sgc, "Servicio Geológico Colombiano")}, informe de la visita de emergencia (CC BY 4.0). Los contornos se calcaron de la figura 45. Miden ${["10", "13", "18"].map(k => nf(TR.sgc[k].ha, 1)).join(", ")} ha; el informe publica 64,72, 87,16 y 89,12.</li>
    <li><b>Contorno, edificios y vías del 3 de febrero</b>: ${a(U.mapa, "ICube-SERTIT")} para la Carta Internacional. Se calcaron de la imagen del mapa: ${nf(S.ha, 1)} ha. UNOSAT no hizo ningún mapa de Rosas.</li>
    <li><b>Nubes y lluvia en 3D</b>: ${a(U.goes, "GOES-16 de NOAA")}, una imagen por hora. Falta la de las 6:00 a. m. del 7 de enero. En esa fecha NOAA publicaba la altura de las nubes en celdas de 10 km.</li>
    <li><b>Pluviómetro de Párraga</b> (IDEAM 52010050): los totales de 15 y 30 días y los 94,8 mm están escritos en el ${a(U.sgc, "informe del SGC")}. La lluvia de los demás días se leyó de sus gráficas, con un error de unos 2 mm. El informe llega hasta el 9 de enero. Todo 2022 sumó cerca de 3.600 mm.</li>
    <li><b>Videos</b>: los cinco que reúne ${a(U.flood, "FloodList")}. Se ven desde la publicación original y son de sus autores; aquí no se guarda ninguna copia. El punto se buscó comparando cada escena con la imagen de satélite, los contornos y las fotos del informe del SGC. "Segura" significa que el informe o varios detalles fijos lo confirman; "probable", que la semejanza es alta, pero ninguna fuente lo confirma. El punto marca lo que se ve, no dónde estaba la cámara.</li>
    <li><b>Lluvia por satélite</b>: ${a(U.cmorph, "NOAA CMORPH")}. En las cifras y las gráficas, el total de cada día, de 7 p. m. a 7 p. m., en una celda de unos 27 km. En el mapa, cada 30 minutos, en celdas de 8 km.</li>
    <li><b>Estaciones automáticas del IDEAM</b> (${a("https://www.datos.gov.co", "datos.gov.co")}): Arrayanales, a ${AR.km} km, con ${nf(lluvia("26015040", FIN, FIN))} mm en los 15 días, y Balboa, a ${BA.km} km, con ${nf(lluvia("52015501", FIN, FIN))} mm. Otras dos más cercanas casi no transmitieron.</li>
    <li><b>Veredas</b>: DANE 2024. <b>Trazado anterior de la vía</b>: © colaboradores de OpenStreetMap. <b>Antes y después</b>: Sentinel-2 (Copernicus). <b>Relieve</b>: Copernicus DEM, 30 m, a altura real y anterior al deslizamiento. <b>Fondo</b>: Esri World Imagery, de otra fecha.</li></ul>
    <p><b>Datos estimados</b></p><ul>
    <li>Lo que tarda la ladera en moverse el 9 de enero. Los testigos indican que empezó a las 4:00 a. m. por el borde de la quebrada; aquí la ladera entera se transforma en ${nf(K.dur)} minutos, porque ningún informe indica la duración.</li>
    <li>La dirección en que desciende el material: es la pendiente del relieve de antes, y en la quebrada, aguas abajo. El SGC midió en terreno un movimiento hacia el suroccidente en el centro, con los dos lados cerrándose hacia la quebrada.</li>
    <li>El primer flujo baja ${nf(K.largo_flujo_10)} m por la quebrada a 7 km/h, la velocidad que el SGC dedujo de un video.</li>
    <li>El crecimiento entre el 10, el 13 y el 18 de enero se reparte por igual en el tiempo. En la realidad ocurrió por pulsos. La ladera se amplió hacia arriba por el desprendimiento sucesivo de partes del borde, que también descendieron.</li>
    <li>El color y el movimiento del suelo son ilustrativos. El relieve no cambia: no se muestra cuánto bajó la ladera ni el espesor del lodo. No es un modelo.</li></ul>
    <p><b>Lo que no se puede afirmar</b></p><ul>
    <li>El día y la hora exactos. Las conclusiones del informe indican el 9 de enero a las 4:00 a. m., y la prensa ya lo informaba esa mañana, pero otra página del mismo informe indica el 10 de enero.</li>
    <li>La hora en que cayó cada edificio: toman color cuando el SGC ya los tiene dentro del terreno movido. Los que quedan fuera del contorno del 18 de enero toman color al final, sin hora.</li>
    <li>Qué parte de las zonas aisladas del 3 de febrero es deslizamiento y qué parte es obra o suelo desnudo.</li></ul>`;
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q || cuando(b.t))}</span><span>${esc(b.x)}</span></button><span class="src"><a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a></span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { ir(BIT[+b.dataset.i].t); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
}

// ---------- damage and road ----------
const GR = 111320, metros = ([x, y], [u, v]) => Math.hypot((u - x) * GR, (v - y) * GR), lineas = g => g.type === "MultiLineString" ? g.coordinates : [g.coordinates];
let danK = "", VD = 0;
function danosMapa(){
  const v = capas.danos && !capas.s2, fin = t >= FIN - 1, k = `${v}/${capas.via}/${capas.s2}/${capas.masa}/${cuenta(t)}/${t < K.ini || t > K.ini + 90 ? Math.floor(t / 60) : Math.floor(t * 4)}/${fin}`; if (k === danK) return; danK = k; const x = fin ? FIN : t;
  for (const id of ["danos", "danosG"]) { m.setLayoutProperty(id, "visibility", v ? "visible" : "none"); m.setPaintProperty(id, "fill-extrusion-color", ["case", ["<=", ["get", "t"], x], ["match", ["get", "d"], 1, DAN[1][0], DAN[0][0]], SIN]); }
  const co = capas.masa !== "anim" || capas.s2 || t < K.ini ? "" : t < K.fin[2] ? "s10" : t < K.fin[3] ? "s13" : "s18"; for (const id of ["s10", "s13", "s18"]) m.setLayoutProperty("cor-" + id, "visibility", id === co ? "visible" : "none");   // the crown and the flanks, as the SGC drew them on each date
  m.setLayoutProperty("vias", "visibility", v ? "visible" : "none"); m.setFilter("vias", ["<=", ["get", "t"], x]); m.setLayoutProperty("viaP", "visibility", capas.via && !capas.s2 ? "visible" : "none");
}
function capasDanos(){
  const fc = l => ({type:"geojson", data:{type:"FeatureCollection", features:l}});
  const cuad = lado => fc(EDI.map(e => { const a = lado / 2 / GR, {x, y} = e; return {type:"Feature", properties:{d:e.d, t:e.t, s:+e.s}, geometry:{type:"Polygon", coordinates:[[[x - a, y - a], [x + a, y - a], [x + a, y + a], [x - a, y + a], [x - a, y - a]]]}}; }));
  const S = []; for (const l of lineas(TR.sertit.vias_destruidas)) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], d = metros(a, b); for (let j = 0, n = Math.max(1, Math.round(d / 15)); j < n; j++) {
    const p = [mez(a[0], b[0], j / n), mez(a[1], b[1], j / n)], q = [mez(a[0], b[0], (j + 1) / n), mez(a[1], b[1], (j + 1) / n)], r = 4 / GR, ux = -(b[1] - a[1]) * GR / d * r, uy = (b[0] - a[0]) * GR / d * r, h = llega((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    S.push({type:"Feature", properties:{t:h ?? FIN}, geometry:{type:"Polygon", coordinates:[[[p[0] + ux, p[1] + uy], [q[0] + ux, q[1] + uy], [q[0] - ux, q[1] - uy], [p[0] - ux, p[1] - uy], [p[0] + ux, p[1] + uy]]]}}); } }
  m.addSource("vias", fc(S)); m.addSource("danos", cuad(9)); m.addSource("danosG", cuad(20));
  // extrusions: a flat layer after the ground would make MapLibre paint it again over it
  m.addLayer({id:"vias", type:"fill-extrusion", source:"vias", minzoom:11.5, paint:{"fill-extrusion-height":1.5, "fill-extrusion-color":"#ff5a1f", "fill-extrusion-opacity":.95}});
  m.addLayer({id:"danosG", type:"fill-extrusion", source:"danosG", minzoom:11.5, maxzoom:14.2, paint:{"fill-extrusion-height":10, "fill-extrusion-color":SIN, "fill-extrusion-opacity":.96}});
  m.addLayer({id:"danos", type:"fill-extrusion", source:"danos", minzoom:14.2, paint:{"fill-extrusion-height":6, "fill-extrusion-color":SIN, "fill-extrusion-opacity":.96}});
  for (const id of ["danos", "danosG"]) { m.on("mouseenter", id, () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", id, () => m.getCanvas().style.cursor = "");
    m.on("click", id, e => { const p = e.features[0].properties; new maplibregl.Popup({maxWidth:"250px"}).setLngLat(e.lngLat).setHTML(`<b>${p.d ? "Edificio destruido" : "Edificio posiblemente dañado"}</b><br>ICube-SERTIT, imagen del 3 de febrero de 2023<br>${p.s ? "Fuera del contorno del 18 de enero: sin hora estimada" : `Dentro del terreno desplazado, a más tardar el ${dm(fecha(p.t))}. La hora exacta no se conoce`}`).addTo(m); }); }
}

// ---------- map ----------
const caja = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]], NADA = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
// pictures assembled before the map appears: the country, the region and the slope
const LAMINAS = () => [[7, [-80.8, -1.5, -72.8, 6]], [10, [-77.5, 1.5, -76, 3], 6], [MOVIL() ? 13 : 14, [-76.8, 2.205, -76.752, 2.272], 10.5]];
const LIM = [-78.6, .5, -74.9, 4.1];
function mapa(laminas, corte){
  const T = SimMapa.fuente(13), gj = d => ({type:"geojson", data:d});
  m = Memoria3D.crear({container:"map", style:{version:8, sources:{sat:{type:"raster", tiles:SimMapa.cuadros(suelto0), tileSize:256, maxzoom:17, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics · Daños © ICube-SERTIT 2023, Carta Internacional"}, dem:T, som:T,
      antes:{type:"image", url:DIR + "antes.webp" + VER, coordinates:caja(S2.o)}, despues:{type:"image", url:DIR + "despues.webp" + VER, coordinates:caja(S2.o)}, ir:{type:"image", url:NADA, coordinates:caja(LIM)},
      s10:gj(TR.sgc[10].g), s13:gj(TR.sgc[13].g), s18:gj(TR.sgc[18].g), feb:gj(TR.sertit.g), ver:gj({type:"FeatureCollection", features:C.veredas.map(v => ({type:"Feature", properties:{n:v.n}, geometry:v.g}))}), viaP:gj({type:"Feature", properties:{}, geometry:{type:"LineString", coordinates:C.via}})},
    layers:[{id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":200, "raster-saturation":-.12}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.24, "hillshade-shadow-color":"#1c2430"}},
      ...["antes", "despues"].map(id => ({id, type:"raster", source:id, layout:{visibility:"none"}, paint:{"raster-fade-duration":0}})),
      ...Object.entries(CONT).flatMap(([id, [c]]) => [{id, type:"fill", source:id, layout:{visibility:"none"}, paint:{"fill-color":c, "fill-opacity":.45}}, {id:id + "-l", type:"line", source:id, layout:{visibility:"none"}, paint:{"line-color":c, "line-width":2.4}}]),
      ...["s10", "s13", "s18"].map(id => ({id:"cor-" + id, type:"line", source:id, layout:{visibility:"none"}, paint:{"line-color":"#fff1dc", "line-width":["interpolate", ["linear"], ["zoom"], 12, 1.5, 16, 5]}})),
      {id:"ver", type:"line", source:"ver", minzoom:11, paint:{"line-color":"#fff", "line-width":1.4, "line-opacity":.75, "line-dasharray":[3, 2]}},
      {id:"viaP", type:"line", source:"viaP", minzoom:10.5, layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":"#ffd257", "line-width":["interpolate", ["linear"], ["zoom"], 11, 2, 16, 6]}},
      {id:"ir", type:"raster", source:"ir", layout:{visibility:"none"}, paint:{"raster-fade-duration":0, "raster-resampling":"linear", "raster-opacity":["interpolate", ["linear"], ["zoom"], 9, .6, 11.5, .4, 13.2, 0]}}], terrain:{source:"dem", exaggeration:1}},
    ...pose(suelto0 ? BLOQUE : VISTAS.region), maxPitch:78, minZoom:7.5, maxZoom:17.5, maxBounds:[[LIM[0], LIM[1]], [LIM[2], LIM[3]]], cancelPendingTileRequestsWhileZooming:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  const vestido = SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", pintura:{"raster-saturation":-.12}});
  window.simQ = {m, ir, get t(){ return t; }, get nb(){ return NB; }, ponCine, pausa:() => reproducir(false), avanza:s => { seg += s; m.triggerRepaint(); }, objetivo, pose};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  const rotulo = (x, lo, la, k) => { const el = document.createElement("div"); el.className = "lug " + (k || ""); el.textContent = x; SimMapa.marca(new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat([lo, la]).addTo(m)); return el; };
  for (const [x, lo, la, k] of LUG) { const el = rotulo(x, lo, la, k); if (k === "r") { const z = () => el.style.display = m.getZoom() >= 12.8 ? "" : "none"; m.on("zoom", z); z(); } }
  rotV = C.veredas.filter(v => v.hogares > 2).map(v => { const el = rotulo("Vereda " + v.n, ...(ROT[v.n] || v.c), "v"); el.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"250px"}).setLngLat(ROT[v.n] || v.c).setHTML(`<b>Vereda ${esc(v.n)}</b><br>${v.hogares} hogares y ${v.personas} personas afectadas<br>Censo de la UNGRD, en el informe del SGC`).addTo(m); }; return el; }); verVeredas(); m.on("zoom", verVeredas);
  for (const c of ["26015040", "52015501"]) { const e = I.est[c], el = document.createElement("div"); el.className = "est"; marcas[c] = new maplibregl.Marker({element:el, anchor:"top", offset:[0, 2], opacityWhenCovered:.9}).setLngLat([e.lon, e.lat]).addTo(m); SimMapa.marca(marcas[c]);
    el.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"250px"}).setLngLat([e.lon, e.lat]).setHTML(`<b>${esc(e.n)}</b><br>IDEAM ${esc(c)}, a ${e.km} km del deslizamiento · ${cuando(t)}<br>Lluvia: ${nf(lluvia(c, t, 180), 1)} mm en 3 horas, ${nf(lluvia(c, t, 1440), 1)} en 24 horas y ${nf(lluvia(c, t, FIN), 1)} desde el 4 de enero`).addTo(m); }; }
  { const el = document.createElement("div"); el.className = "est par"; marcas.parraga = new maplibregl.Marker({element:el, anchor:"top", offset:[0, 2], opacityWhenCovered:.9}).setLngLat([PA.lon, PA.lat]).addTo(m); SimMapa.marca(marcas.parraga);
    el.onclick = ev => { ev.stopPropagation(); const d = fecha(t), n = d.getUTCDate(); new maplibregl.Popup({maxWidth:"250px"}).setLngLat([PA.lon, PA.lat]).setHTML(`<b>Pluviómetro de Párraga</b><br>IDEAM 52010050, a 1,6 km del deslizamiento<br>Lluvia de todo el ${dm(d)}: ${mm(enTierra(n))}${n > 9 ? ". El informe del SGC llega hasta el 9 de enero" : ""}`).addTo(m); }; }
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  return vestido.then(() => { m.addLayer(capaAgua); capasDanos(); nubes3(); SimMapa.poner(suelto0); verCapas(); SimMapa.quieto(6000).then(() => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
// where the names of the veredas are written, so they don't cover the landslide
const ROT = {"La Soledad":[-76.7755, 2.2565], "Santa Clara":[-76.7842, 2.2565], "Párraga Viejo":[-76.7868, 2.2448], "Chontaduro":[-76.7735, 2.2345]};
const verVeredas = () => { const z = m.getZoom(); for (const el of rotV) el.style.display = capas.ver && z >= 13 ? "" : "none"; };
function verCapas(){ verPines(); const v = (id, s) => m.setLayoutProperty(id, "visibility", s ? "visible" : "none");   // nothing covers the before/after images
  for (const k of Object.keys(CONT)) for (const id of [k, k + "-l"]) v(id, capas.masa === k && !capas.s2); v("ver", capas.ver); for (const k of ["antes", "despues"]) v(k, capas.s2 === k);
  NB?.ver({nubes:capas.nub && !capas.s2, ir:capas.ir && !capas.s2 && !SimMapa.suelto, oculta:!!capas.s2}); ayudas(); verVeredas(); }
// ☁️🌧️ clouds in 3D, GOES rain, infrared and CMORPH (simulacion-nubes.js)
function nubes3(){
  if (!NB) { for (const id of ["cNub", "cIr", "cGot", "cCmo"]) { $("#" + id).checked = false; $("#" + id).disabled = true; } capas.nub = capas.ir = false; return; }
  NB.poner(m, {ir:"ir", lejos:10, cerca:12.2, falla:() => { capas.nub = $("#cNub").checked = false; $("#cNub").disabled = true; }}); $("#nubD").oninput = e => NB.opacidad(+e.target.value); NB.opacidad(+$("#nubD").value);
  m.on("click", e => { if (m.queryRenderedFeatures(e.point, {layers:["danos", "danosG"]}).length) return; const q = NB.toca(e.point), p = q ? [q.lon, q.lat] : e.lngLat.toArray(), l = NB.texto(p[1], p[0]), f = NB.cuadro(utc(t));
    if (q || l) new maplibregl.Popup({maxWidth:"260px"}).setLngLat(p).setHTML((q ? `<b>☁️ Tope de la nube: ${nf(q.km, 1)} km</b><br>sobre el nivel del mar` : "<b>Satélites de NOAA</b>") + l + (f ? `<br>GOES-16, ${cuando((f.ms - utc(0)) / 6e4)}` : "")).addTo(m); });
}

// ---------- time ----------
let ult = 0, hud = 0;
function pintar(todo){
  cielo(); cursor(); bitacora(); NB?.hora(utc(t), play); danosMapa(); const a = performance.now();
  if (todo || a - hud > 160) { hud = a; tablero(); $("#rango").value = t; $("#rango").setAttribute("aria-valuetext", cuando(t)); }
  m.triggerRepaint();
}
function ir(x){ t = clamp(x, 0, FIN); if (cine && !play) m.jumpTo(pose(objetivo())); pintar(true); }
function reproducir(v){ if (v && t >= FIN - 1) ir(0); play = v; ult = 0; va = v ? va : 0; $("#play").textContent = v ? "⏸ Pausa" : "▶ Reproducir"; if (!v) $("#sub").classList.remove("on"); if (v) requestAnimationFrame(paso); }
// minutes per second: it brakes before 4:00 a. m. of 9 January, goes slowly while the slope moves and speeds up again
function ritmo(){ const k = vel / 360, x = K.ini - 3 - t; return x > 0 ? Math.min(vel, Math.max(3 * k, x * 1.5)) : t < K.ini + 6 ? 1.6 * k : t < K.ini + K.dur + 3 ? 4.5 * k : vel; }
function paso(a){
  if (!play) return; requestAnimationFrame(paso);
  if (ult && a - ult < (MOVIL() ? 30 : 12)) return;   // phones: about 30 frames per second
  const dt = Math.min(.1, ult ? (a - ult) / 1000 : .016), q = ritmo(); ult = a; seg += dt; va = q < va ? q : mez(va, q, 1 - Math.exp(-dt * .9));
  t = Math.min(FIN, t + dt * va); if (subT > 0 && (subT -= dt) <= 0) $("#sub").classList.remove("on");
  camara(dt); pintar(false); if (t >= FIN) { reproducir(false); pintar(true); }
}
function controles(){
  $("#vel").innerHTML = [[180, "3 h / s"], [360, "6 h / s"], [720, "12 h / s"]].map(([v, n]) => `<option value="${v}"${v === vel ? " selected" : ""}>${n}</option>`).join("");
  $("#vel").onchange = e => vel = +e.target.value; $("#play").onclick = () => reproducir(!play); $("#cine").onclick = () => { ponCine(!cine); if (cine && !play) m.flyTo({...pose(objetivo()), duration:CALMA ? 0 : 1500}); };
  $("#rango").max = FIN; $("#rango").step = 10; $("#rango").oninput = e => ir(+e.target.value);
  const g = $("#graf"), mv = e => { const r = g.getBoundingClientRect(); ir((e.clientX - r.left) / r.width * FIN); };
  g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); mv(e); g.onpointermove = mv; }); for (const k of ["pointerup", "pointercancel"]) g.addEventListener(k, () => g.onpointermove = null);
  addEventListener("keydown", e => { if (e.code === "Space" && !/INPUT|SELECT|BUTTON|SUMMARY|A/.test(e.target.tagName)) { e.preventDefault(); reproducir(!play); } });
  $("#vistas").innerHTML = Object.entries(VISTAS).map(([k, v]) => `<button type="button" data-v="${k}">${esc(v.n)}</button>`).join("");
  const volar = (k, ms = 1800) => { ponCine(false); marcarVista(k); m.flyTo({...pose(VISTAS[k]), duration:CALMA ? 0 : ms}); };
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (!b) return; const k = b.dataset.v; if (k === "nubes" && SimMapa.suelto) SimMapa.poner(false); SimNubes.vista(k === "nubes"); volar(k); };
  SimNubes.controles($("#lluvias"), {sat:"GOES-16", al:() => { if (SimNubes.quiere.cmorph && SimMapa.suelto) SimMapa.poner(false); if (SimNubes.quiere.cmorph && m.getZoom() > 11.5) volar("region", 1500); pintar(true); }});
  for (const [id, k] of [["cNub", "nub"], ["cIr", "ir"], ["cDanos", "danos"], ["cVia", "via"], ["cVer", "ver"], ["cEst", "est"], ["cVid", "vid"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; if (k === "ir" && c.checked) { if (SimMapa.suelto) SimMapa.poner(false); if (m.getZoom() > 11.5) volar("region", 1500); } verCapas(); pintar(true); }; }
  const elige = (id, f) => $("#" + id).onclick = e => { const b = e.target.closest("button"); if (!b) return; $("#" + id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); f(b.dataset.s); verCapas(); pintar(true); };
  elige("masa", s => { capas.masa = s; if (capas.s2) $('#s2 [data-s=""]').click(); if (CONT[s]) { reproducir(false); volar("ladera", 1500); } });
  elige("s2", s => { capas.s2 = s; if (s && (m.getZoom() < 12.5 || m.getZoom() > 14.6)) volar("ladera", 1500); });
  $("#verDan").onclick = () => { reproducir(false); capas.danos = $("#cDanos").checked = true; if (capas.s2) $('#s2 [data-s=""]').click(); ir(FIN); volar("danos"); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(dib, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; });
}

(async () => {
  const js = n => fetch(DIR + n + ".json" + VER).then(r => { if (!r.ok) throw new Error(n + " " + r.status); return r.json(); });
  SimMapa.carga($("#carga")); SimMapa.relieve(DIR); const [laminas, corte] = [SimMapa.foto(LAMINAS()), js("corte")];
  const nub = SimNubes.cargar(DIR).then(n => NB = n).catch(e => console.warn("Nubes", e));
  let Z; [I, DI, PA, S2, K, C, TR, A, RU, Z] = await Promise.all([js("ideam"), js("diaria"), js("parraga"), js("s2"), js("masa"), js("contexto"), js("trazo"), png(DIR + "masa.png" + VER), png(DIR + "ruta.png" + VER), png(DIR + "relieve.png" + VER)]); await nub;
  const o = maplibregl.MercatorCoordinate.fromLngLat(CENTRO); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits(); armarMalla(Z);
  EDI = [["destruidos", 1], ["posibles", 0]].flatMap(([k, d]) => TR.sertit[k].map(([x, y]) => { const h = llega(x, y); return {x, y, d, t:h ?? FIN, s:h == null}; }));
  if (NB?.cm) for (let h = 0; h < FIN / 60; h++) CMH.push([0, 30].reduce((s, q) => s + (NB.cm.mm(NB.cm.cual(utc(h * 60 + q)), CENTRO[1], CENTRO[0]) || 0) / 2, 0));
  for (const l of lineas(TR.sertit.vias_destruidas)) for (let i = 1; i < l.length; i++) VD += metros(l[i - 1], l[i]);
  textos(); controles(); await mapa(await laminas, SimMapa.corte(await corte)); videos(); dib(); const p = new URLSearchParams(location.search); ir(clamp(+p.get("t") || 0, 0, FIN));
  SimMapa.alCambiar(() => { verCapas(); pintar(true); });
  SimMapa.botones({ev:"rosas-2023", titulo:"Deslizamiento de Rosas, Cauca, enero de 2023", en:$("#tl .row"), estado:() => ({t}), alQuitar:() => { ponCine(false); marcarVista(null); }});
  await SimMapa.quieto(); $("#carga").classList.add("fin"); SimMapa.adelantar([VISTAS.ladera, VISTAS.quebrada, VISTAS.corona].map(pose));
  if (!p.has("t") && !CALMA && !play && t === 0) reproducir(true);
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
