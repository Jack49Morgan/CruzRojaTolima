/* 🌊 Simulación de la avenida torrencial de Mocoa, 31 mar 2017 (simulacion-mocoa.html).
   MapLibre (vendor) + relief at true height (1×) + Esri imagery. One custom WebGL layer (capaAgua) draws the flow on its own mesh
   (relieve.png) from crecida.png: R,G = tenth of a minute when the flow gets there, B = bed of the río Mocoa.
   Measured or published: IDEAM rain, GOES-16 cloud tops, CMORPH satellite rain, the UNOSAT zones and damaged buildings, Sentinel-2.
   Estimated: the minute the flow reaches each point (tools/simulacion_mocoa.py). The page says so in "Cómo se hizo".
   Time t = minutes since 2017-03-31 12:00 hora Colombia. Images on the ground are not darkened at night, only the sky. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k, sua = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const MOVIL = () => innerWidth <= 820, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const DIR = "data/simulacion/mocoa-2017/", VER = "?v=1", FIN = 1080, T0 = Date.UTC(2017, 2, 31, 12), T_SM = 690, ACU = "44015060", PEP = "44015070";
const CENTRO = [-76.6489, 1.1525];

const VISTAS = {
  region:{n:"Región", c:[-76.66, 1.17], z:8.15, b:0, p:20},
  cuencas:{n:"Cuencas", c:[-76.663, 1.166], z:12.7, b:-28, p:60},
  taruca:{n:"Quebrada Taruca", c:[-76.6655, 1.174], z:14.2, b:-30, p:62},
  miguel:{n:"San Miguel", c:[-76.6585, 1.1585], z:15, b:-24, p:58},
  ciudad:{n:"Mocoa", c:[-76.6525, 1.1535], z:13.7, b:-22, p:52},
  danos:{n:"Daños", c:[-76.6565, 1.156], z:14.4, b:0, p:30}};
const suelto0 = SimMapa.pedido(true);   // it opens as a block, without the surroundings
const BLOQUE = {c:[-76.671, 1.16], z:11.45, b:-18, p:52};
const DAN = {1:["#e31a1c", "Edificios destruidos o arrastrados"], 0:["#ffd92f", "Edificios con daño severo"]}, SIN = "#e9e4da";
const LUG = [["Mocoa", ...CENTRO, "g"], ["Pasto", -77.2811, 1.2136, "g"], ["Puerto Asís", -76.4979, .5052], ["Villagarzón", -76.6164, 1.0294], ["Pitalito", -76.0493, 1.8537], ["Quebrada Taruca", -76.6655, 1.1745, "r"], ["Río Sangoyaco", -76.6705, 1.1585, "r"], ["Río Mulato", -76.6674, 1.145, "r"], ["Río Mocoa", -76.6434, 1.1647, "r"]];
// barrios: position of their labels on the UNOSAT map of 4 April
const BARRIOS = [["San Miguel", -76.65894, 1.15648], ["Laureles", -76.6604, 1.16089], ["La Esmeralda", -76.65491, 1.15637], ["El Carmen", -76.64994, 1.16773], ["Los Prados", -76.65544, 1.15312], ["El Progreso", -76.64973, 1.14983], ["La Independencia", -76.64347, 1.14876], ["San Agustín", -76.64396, 1.14515], ["Miraflores", -76.65425, 1.14575]];

const U = {dec:"https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=85235", conpes:"https://colaboracion.dnp.gov.co/cdt/conpes/econ%C3%B3micos/3904.pdf", semana:"https://www.semana.com/nacion/articulo/habitante-de-mocoa-narra-la-tragedia/520750/",
  dan:"https://data.humdata.org/dataset/building-damage-assessment-in-the-city-of-mocoa-colombia", z10:"https://data.humdata.org/dataset/potentially-affected-zones-by-the-mudflow-in-mocoa-colombia-situation-as-of-10-april-2017", z4:"https://unosat.org/static/unosat_filesystem/2486/UNOSAT_A3_Mocoa_Colombia_MudFlow_04April2017.pdf",
  garcia:"https://link.springer.com/article/10.1007/s10346-018-01121-3", prada:"https://www.issmge.org/uploads/publications/105/106/ISL2020-111.pdf", ifrc:"https://reliefweb.int/report/colombia/colombia-mudslide-dref-n-mdrco012-final-report",
  fallo:"https://www.ramajudicial.gov.co/documents/12265768/101388106/11001333603120190007501.pdf/ca0612e0-3e7e-46dc-834c-96371ae56454", goes:"https://registry.opendata.aws/noaa-goes/", cmorph:"https://www.ncei.noaa.gov/products/climate-data-records/precipitation-cmorph"};
// ---------- documented facts (t, text, source, url, label of the time, big) ----------
const BIT = [
  [0, "El boletín del IDEAM de ese día declara alerta naranja por probabilidad moderada de deslizamientos detonados por lluvias.", "Fallo judicial que cita el boletín 090", U.fallo, "31 mar"],
  [510, "Empieza a llover en la estación Acueducto, dentro de Mocoa.", "IDEAM"],
  [675, "Las nubes sobre Mocoa llegan a −79 °C: una tormenta muy alta.", "NOAA, GOES-16", U.goes],
  [690, "El flujo llega a Mocoa. El barrio San Miguel queda destruido casi por completo.", "Decreto 601 de 2017", U.dec, "", 1],
  [710, "En 70 minutos la estación Acueducto suma 72 mm.", "IDEAM"],
  [720, "La avalancha daña la subestación eléctrica y Mocoa queda sin energía.", "Semana", U.semana, "hacia la medianoche"],
  [780, "Disminuye la lluvia. El IDEAM informó después 106 mm entre las 10 p. m. y la 1 a. m.", "Decreto 601 de 2017", U.dec],
  [990, "Amanece y las familias salen a buscar a los desaparecidos.", "Semana", U.semana, "1 abr, hacia las 4:30 a. m."],
  [1079, "UNOSAT compara imágenes de satélite de antes y después y cuenta 1.082 edificios dañados.", "UNITAR-UNOSAT", U.dan, "7 y 10 abr"]]
  .map(([t, x, f, u, q, g]) => ({t, x, f, u, q, g}));

let I, G, L, S2, K, A, DN, ZN, m, t = 0, play = false, cine = true, vel = 20, seg = 0, ACUM, LLEG;
const capas = {agua:"flujo", nubes:true, danos:true, dens:false, est:true, bar:true, s2:""};
const DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fecha = x => new Date(T0 + x * 6e4), hh = d => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`; };
const dm = d => `${d.getUTCDate()} ${MES[d.getUTCMonth()]}`, cuando = x => `${dm(fecha(x))}, ${hh(fecha(x))}`;

// ---------- data access ----------
const lluvia = (c, x, w) => I.est[c].s.reduce((s, [a, v]) => a > x - w && a <= x ? s + v : s, 0);
const sat = x => L.f.reduce((s, f) => s + f.r / 60 * clamp(x - f.m, 0, 30), 0);   // mm since noon in the cell of Mocoa (f.m: start of the half hour, mm/h)
const ultimo = (F, x) => { let r = F[0]; for (const g of F) { if (g.m > x) break; r = g; } return r; };
const alcanzados = x => { const n = [0, 0]; for (const p of DN.p) if ((p[3] ?? K.fin) <= x) n[p[2]]++; return n; };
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
// hectares reached by the flow by minute (sorted arrival times)
function haFlujo(x){ let a = 0, b = LLEG.length; while (a < b) { const q = (a + b) >> 1; if (LLEG[q] <= x * 10) a = q + 1; else b = q; } return a * K.res * K.res * Math.cos(1.16 * Math.PI / 180) ** 2 / 1e4; }

// ---------- WebGL ----------
// depth is taken from a point a little closer to the camera, so the mesh never fights with the relief MapLibre draws
const VS = `precision highp float; uniform mat4 u_m; uniform vec3 u_cam; attribute vec3 a_p; attribute vec2 a_uv; varying vec2 v_uv;
void main(){ v_uv = a_uv; vec4 c = u_m * vec4(a_p, 1.), f = u_m * vec4(a_p + (u_cam - a_p) * .02, 1.); gl_Position = vec4(c.xy, f.z / f.w * c.w, c.w); }`;
const FS = `precision highp float; uniform sampler2D u_a; uniform vec2 u_sz; uniform float u_t, u_seg; varying vec2 v_uv;
float hs(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float ns(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 p = v_uv * u_sz - .5, i = floor(p), f = p - i; float wq = 0., wr = 0., s = 0.;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(mod(float(k), 2.), floor(float(k) / 2.)); vec4 c = texture2D(u_a, (i + o + .5) / u_sz);
    float a = (floor(c.r * 255. + .5) * 256. + floor(c.g * 255. + .5)) / 10., b = floor(c.b * 255. + .5), g = abs(1. - o.x - f.x) * abs(1. - o.y - f.y);
    if (a > .05 && a <= u_t) { wq += g; s += g * a; }
    if (b > .5) wr += g;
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
    this.u = Object.fromEntries(["u_m", "u_cam", "u_a", "u_sz", "u_t", "u_seg"].map(n => [n, gl.getUniformLocation(p, n)])); this.a = ["a_p", "a_uv"].map(n => gl.getAttribLocation(p, n));
    this.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, MALLA.pos, gl.STATIC_DRAW);
    this.i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, MALLA.idx, gl.STATIC_DRAW);
    this.t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, K.w, K.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  },
  render(gl, o){
    if (capas.agua !== "flujo" || capas.s2) return;   // the satellite images are shown clean, to compare
    const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i];   // matrix relative to O, in double precision
    for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
    const c = maplibregl.MercatorCoordinate.fromLngLat(m.transform.getCameraLngLat());
    gl.useProgram(this.p); gl.uniformMatrix4fv(this.u.u_m, false, W); gl.uniform3f(this.u.u_cam, c.x - O[0], c.y - O[1], m.transform.getCameraAltitude() * UZ);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.i);
    gl.enableVertexAttribArray(this.a[0]); gl.vertexAttribPointer(this.a[0], 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(this.a[1]); gl.vertexAttribPointer(this.a[1], 2, gl.FLOAT, false, 20, 12);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.uniform1i(this.u.u_a, 0); gl.uniform2f(this.u.u_sz, K.w, K.h);
    gl.uniform1f(this.u.u_t, t); gl.uniform1f(this.u.u_seg, seg % 1000);
    gl.drawElements(gl.TRIANGLES, MALLA.idx.length, gl.UNSIGNED_INT, 0); this.a.forEach(a => gl.disableVertexAttribArray(a)); gl.depthMask(true);
  }};

// ---------- sky ----------
function noche(x){ const h = (12 + x / 60) % 24; return h >= 12 ? sua(17.8, 19, h) : 1 - sua(5.1, 6.2, h); }   // sunset ~18:10, sunrise ~06:05
const mc = (a, b, k) => `rgb(${[1, 3, 5].map(i => Math.round(mez(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), k)))})`;
let cieloK = -1;
function cielo(){
  const n = noche(t), k = Math.round(n * 24); if (k === cieloK) return; cieloK = k; const hor = mc("#d3dbe3", "#1b2338", n);
  SimMapa.cielo({"sky-color":mc("#8fa9c2", "#060913", n), "horizon-color":hor, "fog-color":hor, "sky-horizon-blend":.65, "horizon-fog-blend":.6, "fog-ground-blend":.75}); $(".mapwrap").style.background = hor;
  SimMapa.noche(n); for (const {id} of m.getStyle().layers) if (id === "sat" || id.startsWith("lam")) m.setPaintProperty(id, "raster-brightness-max", 1 - .38 * n);   // the ground also gets darker, but the flow and the damage stay easy to see
}

// ---------- camera ----------
const zv = v => v.z - (MOVIL() ? .9 : 0), pose = v => { if (v === VISTAS.region && SimMapa.suelto) v = BLOQUE; return {center:v.c, zoom:zv(v), bearing:v.b, pitch:MOVIL() ? Math.min(v.p, 54) : v.p}; };   // alone, the block is the whole region
function frenteCam(x){ const c = K.cam; if (x <= c[0][0]) return c[0]; if (x >= c[c.length - 1][0]) return c[c.length - 1]; let i = 0; while (c[i + 1][0] < x) i++; const k = (x - c[i][0]) / (c[i + 1][0] - c[i][0]); return c[i].map((v, j) => mez(v, c[i + 1][j], k)); }
function objetivo(){
  if (t < 640) return VISTAS.region;
  if (t < K.ini - 3) return VISTAS.cuencas;
  if (t < K.t_rio) { const f = frenteCam(t + .5); return {c:[f[2], f[1]], z:14.5, b:-26, p:60}; }
  return t < 800 ? VISTAS.ciudad : t < 960 ? VISTAS.cuencas : VISTAS.danos;
}
function camara(dt){
  if (!cine) return;
  const q = pose(objetivo()), c = m.getCenter(), k = 1 - Math.exp(-dt * 1.1), b = m.getBearing(), giro = CALMA ? 0 : 9 * Math.sin(seg * .07), db = ((q.bearing + giro - b) % 360 + 540) % 360 - 180;
  m.jumpTo({center:[mez(c.lng, q.center[0], k), mez(c.lat, q.center[1], k)], zoom:mez(m.getZoom(), q.zoom, k), bearing:b + db * k * .7, pitch:mez(m.getPitch(), q.pitch, k)});
}
function ponCine(v){ cine = v; $("#cine").classList.toggle("on", v); $("#cine").setAttribute("aria-pressed", v); if (v) marcarVista(null); }
function marcarVista(k){ document.querySelectorAll("#vistas button").forEach(b => b.classList.toggle("on", b.dataset.v === k)); }

// ---------- panels ----------
let marcas = {}, barrios = [];
function tablero(){
  const d = fecha(t), g = ultimo(G.f, t), [sv, ds] = alcanzados(t), q = haFlujo(t), r1 = lluvia(ACU, t, 60);
  $("#rd").textContent = `${DIA[d.getUTCDay()]} ${dm(d)} 2017`; $("#rh").textContent = hh(d);
  $("#rllu").textContent = nf(r1, 1) + " mm"; $("#rnub").textContent = nf(g.c) + " °C"; $("#redi").textContent = nf(sv + ds);
  $("#met").innerHTML = [["Lluvia en Mocoa, 1 h", nf(r1, 1) + " mm", r1 > 30], ["Desde el mediodía", nf(lluvia(ACU, t, t), 1) + " mm"], ["Nubes más frías", nf(g.c) + " °C", g.c < -60],
    ["Terreno que cubre el flujo", nf(q) + " ha", q > 0], ["Edificios destruidos", nf(ds), ds > 0], ["Con daño severo", nf(sv), sv > 0]].map(([a, b, r]) => `<div${r ? ' class="al"' : ""}><b>${b}</b>${a}</div>`).join("");
  $("#meth").textContent = `Nubes: temperatura más baja a unos 11 km de Mocoa, ${hh(fecha(g.m))} Por debajo de −60 °C son topes de tormenta fuerte. Los ríos no tenían sensor de nivel.`;
  for (const [c, k] of Object.entries(marcas)) { const el = k.getElement(); el.style.display = capas.est ? "" : "none"; el.textContent = `🌧️ ${nf(lluvia(c, t, 180), 1)} mm`; }
  acumulada();
}
let bitI = -2, subT = 0;
function bitacora(){
  let i = -1; BIT.forEach((b, k) => { if (b.t <= t) i = k; });
  if (i === bitI) return; const adelante = i > bitI; bitI = i;
  document.querySelectorAll("#bit li").forEach((li, k) => { li.classList.toggle("fut", k > i); li.classList.toggle("cur", k === i); });
  const b = BIT[i]; if (!b || !adelante || !play) { $("#sub").classList.remove("on"); return; }
  $("#sub").innerHTML = `${esc(b.x)}<small>${esc(b.q || cuando(b.t))} · ${esc(b.f)}</small>`; $("#sub").classList.toggle("gr", !!b.g); $("#sub").classList.add("on"); subT = b.g ? 9 : 6.5;
}

// ---------- charts ----------
let fondo;
const yn = (c, al, y1) => y1 - clamp((20 - c) / 105, 0, 1) * al;   // cloud tops: 20 °C at the bottom, −85 °C at the top
function dib(){
  const c = $("#cg"), r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.max(50, r.width), h = Math.max(30, r.height); c.width = w * d; c.height = h * d;
  const g = c.getContext("2d"); g.scale(d, d); g.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; const X = x => x / FIN * w, y1 = h - 17, al = y1 - 14;
  for (let x = 0; x < FIN; x += 10) { const n = noche(x); if (n > .02) { g.fillStyle = `rgba(4,6,14,${.6 * n})`; g.fillRect(X(x), 0, X(10) + .6, y1); } }
  const P = I.est[ACU].s.filter(p => p[0] >= 0 && p[0] <= FIN), mx = Math.max(...P.map(p => p[1]), 1); g.fillStyle = "#4a78c9"; for (const [x, v] of P) { const q = v / mx * al * .85; g.fillRect(X(x - 10), y1 - q, Math.max(1, X(10) - .8), q); }
  g.strokeStyle = "#d9a6ff"; g.lineWidth = 2; g.beginPath(); G.f.forEach((f, i) => i ? g.lineTo(X(f.m), yn(f.c, al, y1)) : g.moveTo(X(f.m), yn(f.c, al, y1))); g.stroke();
  g.fillStyle = "#ffb27a"; g.fillRect(X(T_SM) - 1, 0, 2, y1);
  const cada = w < 520 ? 180 : 120; for (let x = 0; x < FIN; x += cada) { g.fillStyle = "#3a4456"; g.fillRect(X(x), 0, 1, y1 + 4); g.fillStyle = "#c5ccd8"; g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(hh(fecha(x)).replace(":00", ""), X(x) + 3, h); }
  if (h > 60) { g.textAlign = "right"; g.textBaseline = "top"; g.fillStyle = "rgba(16,21,31,.75)"; g.fillRect(w - 96, 2, 96, 30); g.fillStyle = "#e3bdff"; g.fillText(`mín. ${nf(Math.min(...G.f.map(f => f.c)))} °C`, w - 4, 4); g.fillStyle = "#9db9ec"; g.fillText(`máx. ${nf(mx, 1)} mm`, w - 4, 18); }   // not in the folded time bar (sim-cajas.js)
  fondo = document.createElement("canvas"); fondo.width = c.width; fondo.height = c.height; fondo.getContext("2d").drawImage(c, 0, 0); ACUM = null; cursor(); acumulada();
}
function cursor(){
  const c = $("#cg"), g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(fondo, 0, 0);
  const d = c.width / c.clientWidth || 1, x = t / FIN * c.width; g.fillStyle = "rgba(255,255,255,.10)"; g.fillRect(0, 0, x, c.height - 17 * d); g.fillStyle = "#fff"; g.fillRect(x - d, 0, 2 * d, c.height - 15 * d); g.beginPath(); g.arc(x, c.height - 15 * d, 4.5 * d, 0, 7); g.fill();
}

// rain added up since noon: two gauges and the satellite
function acumulada(){
  const c = $("#ca"), w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return; const X = x => 26 + x / FIN * (w - 32), Y = v => h - 18 - v / 120 * (h - 26), g = c.getContext("2d");
  if (!ACUM) { c.width = w * d; c.height = h * d; ACUM = document.createElement("canvas"); ACUM.width = c.width; ACUM.height = c.height; const q = ACUM.getContext("2d"); q.scale(d, d); q.font = "11px 'IBM Plex Sans',system-ui,sans-serif"; q.fillStyle = "#5b6574"; q.strokeStyle = "#e6e9ee";
    for (const v of [0, 40, 80, 120]) { q.beginPath(); q.moveTo(26, Y(v)); q.lineTo(w - 6, Y(v)); q.stroke(); q.textAlign = "right"; q.textBaseline = "middle"; q.fillText(v, 21, Y(v)); }
    q.textBaseline = "bottom"; for (let x = 0; x <= FIN; x += 360) { q.textAlign = x ? x === FIN ? "right" : "center" : "left"; q.fillText(hh(fecha(x)).replace(":00", ""), X(x), h); }
    for (const [f, k] of [[x => sat(x), "#e07b2c"], [x => lluvia(PEP, x, x), "#9aa5b4"], [x => lluvia(ACU, x, x), "#1f6fb8"]]) { q.strokeStyle = k; q.lineWidth = 2; q.beginPath(); for (let x = 0; x <= FIN; x += 10) x ? q.lineTo(X(x), Y(f(x))) : q.moveTo(X(x), Y(f(x))); q.stroke(); } }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(ACUM, 0, 0); g.fillStyle = "#1d2430"; g.fillRect(X(t) * d, 4 * d, d, (h - 22) * d);
}

// ---------- static texts ----------
const AYUDA = {flujo:() => ["", `La extensión es la de UNOSAT: la zona del 10 de abril más las partes de la del 4 de abril que la tocan, ${nf(K.ha)} ha con el río Mocoa. La hora en que llega a cada punto es una estimación.`],
  abr4:() => ["#3f8fe0", `${nf(K.ha_abr4)} ha con agua o lodo en la imagen Resourcesat-2 del 4 de abril. UNOSAT calcula unos 2.900 edificios y 18 km de vías dentro.`],
  abr10:() => ["#e88a2c", `${nf(K.ha_abr10)} ha en la imagen GeoEye-1 del 10 de abril. UNOSAT calcula unos 1.300 edificios y 22 km de vías dentro: en algunos barrios el agua ya había bajado.`], "":() => ["", ""]};
function ayudas(){
  const [c, x] = AYUDA[capas.agua](); $("#aguaH").textContent = x;
  $("#leyA").innerHTML = capas.agua === "flujo" ? '<span class="k"><i style="background:#9a6236"></i>Flujo de lodo, rocas y árboles</span><span class="k"><i style="background:#2f8fc4"></i>Río Mocoa</span>' : c ? `<span class="k"><i style="background:${c}"></i>Zona que pudo quedar afectada</span>` : "";
}
function textos(){
  const f2 = s => `${+s.slice(6)} ${MES[+s.slice(4, 6) - 1]} ${s.slice(0, 4)}`, a = lluvia(ACU, FIN, FIN), p = lluvia(PEP, FIN, FIN), s = sat(FIN);
  $("#llh").textContent = `Del mediodía a las 6 a. m.: ${nf(a)} mm en Acueducto, ${nf(p)} mm en El Pepino, 8 km al sur, y ${nf(s)} mm según el satélite. El satélite detectó la tormenta, pero calculó muy poca lluvia. No hubo mediciones de lluvia en la parte alta de las quebradas.`;
  $("#s2h").textContent = `Antes: ${S2.antes.map(f2).join(", ")}. Después: ${S2.despues.map(f2).join(", ")}. Se usa la primera fecha sin nubes en cada punto; en la montaña, antes del evento, todas tenían nubes. Al mostrarlas se ocultan el flujo y las nubes de GOES.`;
  $("#dan").innerHTML = `<div class="dan">${[1, 0].map(k => `<i style="background:${DAN[k][0]}"></i><b>${k ? DN.destruidos : DN.severos}</b><span>${DAN[k][1]}</span>`).join("")}</div>
    <p>Son 1.082 edificios. <b>${nf(DN.dentro)} de ellos (${nf(DN.dentro / 10.82)} %) caen dentro</b> de las zonas de lodo que UNOSAT dibujó por separado, y otros ${DN.cerca - DN.dentro} están a menos de 40 m.</p>
    <p class="hint">Fuente: <a href="${U.dan}" target="_blank" rel="noopener">UNITAR-UNOSAT</a>, a partir de imágenes Pléiades y GeoEye-1 del 7 y 10 de abril. UNOSAT aclara que no se verificó en terreno y que el número real pudo ser mayor.</p>`;
  $("#res").innerHTML = `<table>${[["Personas fallecidas", "332"], ["Personas desaparecidas", "77"], ["Personas heridas", "398"], ["Personas damnificadas", "22.310"], ["Viviendas afectadas", "1.462"], ["Barrios afectados", "48"], ["Vías afectadas", "11,6 km"], ["Puentes destruidos", "2"], ["Puentes averiados", "3"]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>
    <p class="hint">Fuente: <a href="${U.conpes}" target="_blank" rel="noopener">CONPES 3904 de 2017</a>, con cifras de la UNGRD. Otros informes presentan cifras ligeramente distintas: el informe final de la Federación Internacional de la Cruz Roja cuenta 336 fallecidos.</p>
    <p style="margin-top:12px"><b>Respuesta.</b> La Cruz Roja Colombiana movilizó 370 personas, con apoyo de otras 22 seccionales (<a href="${U.ifrc}" target="_blank" rel="noopener">Federación Internacional</a>).</p>`;
  $("#fte").innerHTML = `<p><b>Datos medidos o publicados</b></p><ul>
    <li><b>Daños y zonas de lodo</b>: UNITAR-UNOSAT, producto LS20170403COL: <a href="${U.dan}" target="_blank" rel="noopener">edificios</a>, <a href="${U.z4}" target="_blank" rel="noopener">zona del 4 de abril</a> y <a href="${U.z10}" target="_blank" rel="noopener">zona del 10 de abril</a>. Licencia CC BY-SA. Los nombres de los barrios se ubican según el mapa de UNOSAT.</li>
    <li><b>Lluvia en tierra</b>: estaciones Acueducto y El Pepino del IDEAM (<a href="https://www.datos.gov.co" target="_blank" rel="noopener">datos.gov.co</a>). Los datos abiertos suman ${nf(lluvia(ACU, 780, 180))} mm entre las 10 p. m. y la 1 a. m.; el IDEAM informó 106 mm para esas tres horas.</li>
    <li><b>Nubes</b>: <a href="${U.goes}" target="_blank" rel="noopener">GOES-16 de NOAA</a>, banda 13. El satélite estaba en pruebas: NOAA considera esos datos preliminares y no operacionales. Falta la imagen de las 2:00 p. m.</li>
    <li><b>Lluvia por satélite</b>: <a href="${U.cmorph}" target="_blank" rel="noopener">NOAA CMORPH</a>, que combina satélites de microondas con las nubes de satélites como GOES. GOES-16 todavía no publicaba lluvia, altura de nubes ni rayos.</li>
    <li><b>Imágenes de antes y después</b>: Sentinel-2 (Copernicus). <b>Relieve</b>: Copernicus DEM, 30 m, a altura real y anterior al evento. <b>Fondo</b>: Esri World Imagery, más reciente que el evento.</li></ul>
    <p><b>Datos estimados</b></p><ul>
    <li>La hora en que el flujo llega a cada punto. Se ajusta para llegar al barrio San Miguel a las 11:30 p. m., la hora del <a href="${U.dec}" target="_blank" rel="noopener">Decreto 601 de 2017</a>. Baja a ${nf(K.vel[0])} metros por segundo hasta ese barrio, dentro del rango de 8 a 12 que calcularon <a href="${U.garcia}" target="_blank" rel="noopener">García-Delgado y otros</a>, y a ${nf(K.vel[1])} desde ese punto, lo que se dedujo de <a href="${U.prada}" target="_blank" rel="noopener">relatos de testigos</a>. No es un modelo hidráulico.</li>
    <li>El Sangoyaco y el Mulato se ajustan para llegar junto con la Taruca, porque no hay una hora para cada uno.</li>
    <li>El movimiento y los colores del agua y el lodo son ilustrativos. Los edificios se dibujan todos del mismo tamaño: UNOSAT marca el punto, no la forma.</li></ul>
    <p><b>Lo que no se puede afirmar</b></p><ul>
    <li>La hora exacta. El decreto indica las 11:30 p. m., los relatos de prensa mencionan la medianoche y un <a href="${U.prada}" target="_blank" rel="noopener">estudio</a> ubica la llegada a la ciudad hacia la 1 a. m. Pudo haber varios pulsos; aquí se representa uno.</li>
    <li>Lo ocurrido aguas arriba de la zona: la parte de UNOSAT empieza a unos 3 km de San Miguel por la Taruca. Los derrumbes que alimentaron el flujo, más de 600, no se representan; muchos se ven en la imagen «Después».</li>
    <li>El nivel de los ríos: no hay datos de esa noche.</li></ul>`;
  $("#bit").innerHTML = BIT.map((b, i) => `<li><button type="button" data-i="${i}"><span class="q">${esc(b.q || cuando(b.t))}</span><span>${esc(b.x)}</span></button><span class="src">${b.u ? `<a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.f)}</a>` : `<span class="hint">${esc(b.f)}</span>`}</span></li>`).join("");
  $("#bit").onclick = e => { const b = e.target.closest("button"); if (b) { ir(BIT[+b.dataset.i].t); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); } };
}

// ---------- damage ----------
let danK = "";
function danosMapa(){
  const v = capas.danos && !capas.s2, x = Math.floor(t * 5) / 5, k = `${v}/${capas.dens}/${capas.s2}/${t < K.ini ? 0 : t >= K.fin ? 1 : x}`; if (k === danK) return; danK = k;
  for (const id of ["danos", "danosG"]) { m.setLayoutProperty(id, "visibility", v ? "visible" : "none"); m.setPaintProperty(id, "fill-extrusion-color", ["case", ["<=", ["get", "t"], t], ["match", ["get", "d"], 1, DAN[1][0], DAN[0][0]], SIN]); }
  m.setLayoutProperty("dens", "visibility", capas.dens && !capas.s2 ? "visible" : "none"); m.setFilter("dens", ["<=", ["get", "t"], t]);
}
function capasDanos(){
  const fc = l => ({type:"geojson", data:{type:"FeatureCollection", features:l}}), pr = p => ({d:p[2], t:p[3] ?? K.fin, s:p[3] == null ? 1 : 0});
  const cuad = lado => fc(DN.p.map(p => { const a = lado / 2 / 111320, [x, y] = p; return {type:"Feature", properties:pr(p), geometry:{type:"Polygon", coordinates:[[[x - a, y - a], [x + a, y - a], [x + a, y + a], [x - a, y + a], [x - a, y - a]]]}}; }));
  m.addSource("danos", cuad(9)); m.addSource("danosG", cuad(24)); m.addSource("danosP", fc(DN.p.map(p => ({type:"Feature", properties:pr(p), geometry:{type:"Point", coordinates:[p[0], p[1]]}}))));
  // extrusions: a flat layer after the flow would make MapLibre paint the ground again over it
  m.addLayer({id:"danosG", type:"fill-extrusion", source:"danosG", minzoom:11.5, maxzoom:14.2, paint:{"fill-extrusion-height":12, "fill-extrusion-color":SIN, "fill-extrusion-opacity":.96}});
  m.addLayer({id:"danos", type:"fill-extrusion", source:"danos", minzoom:14.2, paint:{"fill-extrusion-height":6, "fill-extrusion-color":SIN, "fill-extrusion-opacity":.96}});
  m.addLayer({id:"dens", type:"heatmap", source:"danosP", layout:{visibility:"none"}, paint:{"heatmap-radius":["interpolate", ["exponential", 2], ["zoom"], 10, 4, 16, 90], "heatmap-intensity":["interpolate", ["linear"], ["zoom"], 10, .35, 16, .5], "heatmap-opacity":.75,
    "heatmap-color":["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(255,237,160,0)", .15, "rgba(255,237,160,.7)", .4, "#feb24c", .7, "#f03b20", 1, "#7a0177"]}});
  for (const id of ["danos", "danosG"]) { m.on("mouseenter", id, () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", id, () => m.getCanvas().style.cursor = "");
    m.on("click", id, e => { const p = e.features[0].properties; new maplibregl.Popup({maxWidth:"250px"}).setLngLat(e.lngLat).setHTML(`<b>${p.d ? "Edificio destruido o arrastrado" : "Edificio con daño severo"}</b><br>UNOSAT, imágenes del 7 y 10 de abril<br>${p.s ? "Lejos de las zonas de lodo de UNOSAT: sin hora estimada" : `Llegada del flujo: cerca de las ${hh(fecha(p.t))} (estimada)`}`).addTo(m); }); }
}

// ---------- map ----------
const caja = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];
// pictures assembled before the map appears: the country, the region and the valley
const LAMINAS = () => [[7, [-81, -3, -72, 5]], [10, [-77.4, .5, -75.9, 1.9], 6], [MOVIL() ? 13 : 14, [-76.73, 1.11, -76.605, 1.225], 10.5]];
const LIM = [-78.5, -.6, -74.8, 2.9];
function mapa(laminas, corte){
  const T = SimMapa.fuente(13), op = ["interpolate", ["linear"], ["zoom"], 9, .62, 11.5, .42, 13.2, 0];
  m = Memoria3D.crear({container:"map", style:{version:8, sources:{sat:{type:"raster", tiles:SimMapa.cuadros(suelto0), tileSize:256, maxzoom:17, attribution:"Imágenes © Esri, Vantor, Earthstar Geographics"}, dem:T, som:T,
      antes:{type:"image", url:DIR + "antes.webp" + VER, coordinates:caja(S2.o)}, despues:{type:"image", url:DIR + "despues.webp" + VER, coordinates:caja(S2.o)},
      nubes:{type:"image", url:urlN(G.f[0]), coordinates:caja(G.bounds)}, lluvia:{type:"image", url:urlL(L.f[0]), coordinates:caja(L.bounds)}, abr4:{type:"geojson", data:ZN.abr4}, abr10:{type:"geojson", data:ZN.abr10}},
    layers:[{id:"fondo", type:"background", paint:{"background-color":SimMapa.TIERRA}}, {id:"sat", type:"raster", source:"sat", paint:{"raster-fade-duration":200, "raster-saturation":-.12}},
      {id:"som", type:"hillshade", source:"som", paint:{"hillshade-exaggeration":.24, "hillshade-shadow-color":"#1c2430"}},
      ...["antes", "despues"].map(id => ({id, type:"raster", source:id, layout:{visibility:"none"}, paint:{"raster-fade-duration":0}})),
      ...[["abr4", "#3f8fe0"], ["abr10", "#e88a2c"]].flatMap(([id, c]) => [{id, type:"fill", source:id, layout:{visibility:"none"}, paint:{"fill-color":c, "fill-opacity":.6}}, {id:id + "-l", type:"line", source:id, layout:{visibility:"none"}, paint:{"line-color":"#fff", "line-width":1.2, "line-opacity":.85}}]),
      {id:"lluvia", type:"raster", source:"lluvia", layout:{visibility:"none"}, paint:{"raster-fade-duration":0, "raster-resampling":"nearest", "raster-opacity":op}},
      {id:"nubes", type:"raster", source:"nubes", paint:{"raster-fade-duration":0, "raster-resampling":"linear", "raster-opacity":op}}], terrain:{source:"dem", exaggeration:1}},
    ...pose(suelto0 ? BLOQUE : VISTAS.region), maxPitch:78, minZoom:7.5, maxZoom:17.5, maxBounds:[[LIM[0], LIM[1]], [LIM[2], LIM[3]]], cancelPendingTileRequestsWhileZooming:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, MOVIL() ? 1.5 : 2)});
  const vestido = SimMapa.vestir(m, {c:corte, laminas, sobre:"sat", pintura:{"raster-saturation":-.12}});
  window.simQ = {m, ir, get t(){ return t; }, ponCine, pausa:() => reproducir(false), objetivo, pose};   // tests / console
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  const rotulo = (x, lo, la, k) => { const el = document.createElement("div"); el.className = "lug " + (k || ""); el.textContent = x; SimMapa.marca(new maplibregl.Marker({element:el, anchor:"bottom", opacityWhenCovered:.9}).setLngLat([lo, la]).addTo(m)); return el; };
  for (const [x, lo, la, k] of LUG) { const el = rotulo(x, lo, la, k); if (k === "r" || x === "Mocoa") { const z = () => el.style.display = (k === "r" ? m.getZoom() >= 12 : m.getZoom() < 14) ? "" : "none"; m.on("zoom", z); z(); } }
  barrios = BARRIOS.map(([x, lo, la], i) => [rotulo(x, lo, la, i ? "" : "f"), i]); verBarrios(); m.on("zoom", verBarrios);
  for (const c of [ACU, PEP]) { const e = I.est[c], el = document.createElement("div"); el.className = "est"; marcas[c] = new maplibregl.Marker({element:el, anchor:"top", offset:[0, 2], opacityWhenCovered:.9}).setLngLat([e.lon, e.lat]).addTo(m); SimMapa.marca(marcas[c]);
    el.onclick = ev => { ev.stopPropagation(); new maplibregl.Popup({maxWidth:"250px"}).setLngLat([e.lon, e.lat]).setHTML(`<b>${esc(e.n)}</b><br>IDEAM ${esc(c)} · ${cuando(t)}<br>Lluvia: ${nf(lluvia(c, t, 60), 1)} mm en 1 hora, ${nf(lluvia(c, t, 180), 1)} en 3 horas, ${nf(lluvia(c, t, 1440), 1)} en 24 horas`).addTo(m); }; }
  for (const ev of ["dragstart", "zoomstart", "rotatestart", "pitchstart"]) m.on(ev, e => { if (e.originalEvent) { ponCine(false); marcarVista(null); } });
  return vestido.then(() => { m.addLayer(capaAgua); capasDanos(); SimMapa.poner(suelto0); verCapas(); SimMapa.quieto(6000).then(() => { const a = $(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }); });
}
const verBarrios = () => { const z = m.getZoom(); for (const [el, i] of barrios) el.style.display = capas.bar && z >= (i ? 14 : 13) ? "" : "none"; };
function verCapas(){ const v = (id, s) => m.setLayoutProperty(id, "visibility", s ? "visible" : "none");   // nothing covers the before/after images or the block alone
  v("nubes", capas.nubes && !capas.s2 && !SimMapa.suelto); v("lluvia", SimNubes.quiere.cmorph && !capas.s2 && !SimMapa.suelto); for (const k of ["abr4", "abr10"]) { v(k, capas.agua === k && !capas.s2); v(k + "-l", capas.agua === k && !capas.s2); } for (const k of ["antes", "despues"]) v(k, capas.s2 === k); ayudas(); verBarrios(); }
const urlN = f => DIR + "goes/" + f.t + ".png" + VER, urlL = f => DIR + "lluvia/" + String(f.m).padStart(4, "0") + ".png" + VER;
const cual = {nubes:"", lluvia:""}, pre = new Map();
function capasMapa(){
  for (const [k, si, F, u] of [["nubes", capas.nubes, G.f, urlN], ["lluvia", SimNubes.quiere.cmorph, L.f, urlL]]) { if (!si) continue; const f0 = ultimo(F, t), g = u(f0);
    for (const f of F) if (f.m > t && f.m < t + 120 && !pre.has(u(f))) { const im = new Image(); im.src = u(f); pre.set(u(f), im); }
    if (k === "lluvia") $("#cmoT").textContent = `Media hora que empieza a las ${hh(fecha(f0.m))} En la celda de Mocoa: ${nf(f0.r, 1)} mm/h.`;
    if (g !== cual[k]) { cual[k] = g; m.getSource(k).updateImage({url:g}); } }
}

// ---------- time ----------
let ult = 0, hud = 0, ref = 1;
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
  // the minutes of the flow go slowly: a bit over half a real minute per second at the normal speed
  ref = mez(ref, t > K.ini - 2 && t < K.t_rio + 2 ? .03 : t > K.ini - 14 && t < K.fin + 4 ? .1 : 1, 1 - Math.exp(-dt * 3));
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
  $("#vistas").onclick = e => { const b = e.target.closest("button"); if (!b) return; ponCine(false); marcarVista(b.dataset.v); m.flyTo({...pose(VISTAS[b.dataset.v]), duration:CALMA ? 0 : 1800}); };
  for (const [id, k] of [["cDanos", "danos"], ["cDens", "dens"], ["cEst", "est"], ["cBar", "bar"], ["cNubes", "nubes"]]) { const c = $("#" + id); capas[k] = c.checked; c.onchange = () => { capas[k] = c.checked; if (k === "nubes") { if (c.checked && SimMapa.suelto) SimMapa.poner(false); verCapas(); } verBarrios(); pintar(true); }; }
  const elige = (id, f) => $("#" + id).onclick = e => { const b = e.target.closest("button"); if (!b) return; $("#" + id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); f(b.dataset.s); verCapas(); pintar(true); };
  SimNubes.controles($("#lluvias"), {sat:"GOES-16", sinGotas:"No hay: NOAA no publicó la lluvia de GOES-16 para esta fecha", al:() => { if (SimNubes.quiere.cmorph && SimMapa.suelto) SimMapa.poner(false); if (SimNubes.quiere.cmorph && m.getZoom() > 11.5) { ponCine(false); marcarVista("region"); m.flyTo({...pose(VISTAS.region), duration:CALMA ? 0 : 1500}); } verCapas(); pintar(true); }});
  elige("agua", s => { capas.agua = s; if (capas.s2) $('#s2 [data-s=""]').click(); if (s.startsWith("abr")) { reproducir(false); ponCine(false); marcarVista("danos"); m.flyTo({...pose(VISTAS.danos), zoom:zv(VISTAS.danos) - .8, duration:CALMA ? 0 : 1500}); } });
  elige("s2", s => { capas.s2 = s; if (s && (m.getZoom() < 12 || m.getZoom() > 14.3)) { ponCine(false); marcarVista("cuencas"); m.flyTo({...pose(VISTAS.cuencas), duration:CALMA ? 0 : 1500}); } });
  $("#verDan").onclick = () => { reproducir(false); ponCine(false); capas.danos = $("#cDanos").checked = true; if (capas.s2) $('#s2 [data-s=""]').click(); if (t < K.fin) ir(720); marcarVista("danos"); pintar(true); m.flyTo({...pose(VISTAS.danos), duration:CALMA ? 0 : 1800}); if (MOVIL()) $(".mapwrap").scrollIntoView({behavior:"smooth"}); };
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(dib, 150); });
  document.addEventListener("visibilitychange", () => { ult = 0; });
}

(async () => {
  const js = n => fetch(DIR + n + ".json" + VER).then(r => { if (!r.ok) throw new Error(n + " " + r.status); return r.json(); });
  SimMapa.carga($("#carga")); SimMapa.relieve(DIR); const [laminas, corte] = [SimMapa.foto(LAMINAS()), js("corte")];
  let Z; [I, G, L, S2, K, DN, ZN, A, Z] = await Promise.all([js("ideam"), js("goes"), js("cmorph"), js("s2"), js("crecida"), js("danos"), js("zonas"), png(DIR + "crecida.png" + VER), png(DIR + "relieve.png" + VER)]);
  const o = maplibregl.MercatorCoordinate.fromLngLat(CENTRO); O = [o.x, o.y]; UZ = o.meterInMercatorCoordinateUnits(); armarMalla(Z);
  const l = []; for (let i = 0; i < A.length; i += 4) { const v = A[i] * 256 + A[i + 1]; if (v) l.push(v); } LLEG = Uint16Array.from(l).sort();
  textos(); controles(); await mapa(await laminas, SimMapa.corte(await corte)); dib(); const p = new URLSearchParams(location.search); ir(clamp(+p.get("t") || 0, 0, FIN));
  SimMapa.alCambiar(() => { verCapas(); pintar(true); });
  SimMapa.botones({ev:"mocoa-2017", titulo:"Avenida torrencial de Mocoa, marzo de 2017", en:$("#tl .row"), estado:() => ({t}), alQuitar:() => { ponCine(false); marcarVista(null); }});
  await SimMapa.quieto(); $("#carga").classList.add("fin"); SimMapa.adelantar([VISTAS.cuencas, VISTAS.miguel, VISTAS.ciudad].map(pose));
  if (!p.has("t") && !CALMA && !play && t === 0) reproducir(true);
})().catch(e => { console.error(e); $("#carga").textContent = "No se pudo cargar la simulación. Revise la conexión y vuelva a cargar la página."; });
})();
