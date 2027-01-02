/* 🌎 Sismos bajo el Tolima (sismos3d.html): earthquakes at their true depth under a true-scale Tolima, with the USGS Slab2 plate,
   the land, sea floor and plate boundaries around it, and the SGC active faults with their published dip and depth.
   1 unit = 1 km; x east, y up, z south; flat grid centred on 4.1° N, 75.3° W. Nothing is exaggerated (Jack: relief always 1×).
   Draws only when something changes, so an idle page costs nothing. */
import * as T from "three";
import {OrbitControls} from "./vendor/three-0.170.0/addons/controls/OrbitControls.js";

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const KM = 111.195, LAT0 = 4.1, LON0 = -75.3, KX = KM * Math.cos(LAT0 * Math.PI / 180);
const X = lon => (lon - LON0) * KX, Z = lat => (LAT0 - lat) * KM;
const FONDO = 215, BASE = "data/sismos3d/";
const chico = matchMedia("(max-width:860px)"), quieto = matchMedia("(prefers-reduced-motion:reduce)");
const CLASES = [[0, 15, "#ffd166"], [15, 30, "#f78c4b"], [30, 70, "#ee5480"], [70, 130, "#b46cf0"], [130, 1e4, "#6f97ff"]];
const claseDe = d => CLASES.findIndex(c => d < c[1]);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const nf = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits: d, maximumFractionDigits: d});
// Colombia has no daylight saving time: UTC-5 all year
const local = t => new Date(t * 1000 - 5 * 3600e3);
const fecha = t => { const d = local(t); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const hora = t => { const d = local(t); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const el = (t, p = {}, ...h) => { const n = Object.assign(document.createElement(t), p); n.append(...h); return n; };

const traer = async (u, tipo = "json") => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r[tipo](); };
const opcional = p => p.catch(e => (console.warn(e), null));

async function cargar() {
  const [base, alt, sis, placa, fallas, volc, img] = await Promise.all([
    traer(BASE + "base.json"), traer(BASE + "alt.bin", "arrayBuffer"), traer(BASE + "sismos.json"), traer(BASE + "placa.json"),
    opcional(traer(BASE + "fallas.json")), opcional(traer("data/volcanes-sgc.json")),
    new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("relieve")); i.src = BASE + "relieve.webp"; })]);
  return {base, alt: new Int16Array(alt), sis, placa, fallas, volc, img};
}

const D = await cargar().catch(e => { $("#carga").textContent = "No se pudieron cargar los datos. Recargue la página."; throw e; });
const [W, S, E, N] = D.base.caja, {cols, filas, paso, borde} = D.base;
const BX = [X(W), Z(N), X(E), Z(S)];                        // west, north, east, south in km

// ---------------------------------------------------------------- lookups
const bilineal = (g, nc, nf_, fx, fy) => {
  const i = Math.min(Math.max(Math.floor(fx), 0), nc - 2), j = Math.min(Math.max(Math.floor(fy), 0), nf_ - 2), a = fx - i, b = fy - j, k = j * nc + i;
  return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + nc] * (1 - a) + g[k + nc + 1] * a) * b;
};
const altura = (lon, lat) => bilineal(D.alt, cols, filas, (lon - W) / paso, (N - lat) / paso) / 1000;
const P = D.placa;                                           // rows from the south
const placaEn = (lon, lat, campo = "techo") => bilineal(P[campo], P.nx, P.ny, (lon - P.lon0) / P.d, (lat - P.lat0) / P.d);
const dentro = (lon, lat) => borde.some(r => { let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c; }
  return c; });

// ---------------------------------------------------------------- earthquakes: saved copy + the latest from SGC (sgc-sismos.js) and USGS
const fila = q => ({id: q[0], lon: q[1], lat: q[2], prof: q[3], mag: q[4], t: q[5], tipo: q[6], lugar: q[7], sgc: q[8] === "S",
  us: q[8] === "S" ? q[9] : q[0], usMag: q[10], usTipo: q[11], dentro: dentro(q[1], q[2])});
let Q = D.sis.q.map(fila).sort((a, b) => a.t - b.t);
const T0 = D.sis.desde + 5 * 3600, ahora = () => Math.floor(Date.now() / 1000);
let T1 = Math.max(ahora(), Q.at(-1)?.t || 0), enVivo = false, cargado = null;
// what the team loaded from SGC's own feed: SGC's current solution replaces the saved row of the same earthquake, which keeps its USGS data
async function delSgc() {
  const [v, c] = await Promise.all([SgcSismos.vivos(D.sis.desde, ahora() + 3600), SgcSismos.cargado()]);
  const n = v.filter(q => q.mag >= D.sis.mmin && q.dep != null && q.lon >= W && q.lon <= E && q.lat >= S && q.lat <= N);
  const viejo = SgcSismos.buscador(Q), usados = new Set();
  const filas_ = n.map(q => { const o = viejo(q), us = o && !usados.has(o) ? o : null; if (o) usados.add(o);
    return fila([q.id, q.lon, q.lat, q.dep, q.mag, q.t, q.mt, us?.dentro && us.lugar || q.place, "S", us?.us, us && (us.sgc ? us.usMag : us.mag), us && (us.sgc ? us.usTipo : us.tipo)]); });
  Q = [...Q.filter(q => !usados.has(q)), ...filas_].sort((a, b) => a.t - b.t); cargado = c; T1 = ahora();
}
async function recientes() {
  const ini = D.sis.hasta - 45 * 86400, u = "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventtype=earthquake"
    + `&minmagnitude=${D.sis.mmin}&minlatitude=${S}&maxlatitude=${N}&minlongitude=${W}&maxlongitude=${E}&starttime=${new Date(ini * 1000).toISOString().slice(0, 19)}`;
  const g = await traer(u);
  const lugares = new Map(Q.filter(q => q.dentro).map(q => [q.id, q.lugar]));     // municipality already worked out in the saved copy
  const n = g.features.filter(f => f.properties.mag != null && f.geometry.coordinates[2] != null).map(f => { const p = f.properties, c = f.geometry.coordinates;
    return fila([f.id, c[0], c[1], c[2], p.mag, Math.floor(p.time / 1000), p.magType, p.place, "U"]); });
  // keep every SGC location; a USGS event enters only when SGC does not have that earthquake (same test as tools/sismos3d_datos.py)
  const S_ = Q.filter(q => q.sgc && q.t > ini - 60), doble = u => S_.some(q => Math.abs(q.t - u.t) < 25 && Math.hypot((q.lon - u.lon) * KX, (q.lat - u.lat) * KM) < 130);
  Q = [...Q.filter(q => q.sgc || q.t < ini), ...n.filter(u => !doble(u))].sort((a, b) => a.t - b.t);
  for (const q of n) q.lugar = lugares.get(q.id) || q.lugar;
  T1 = ahora(); enVivo = true;
}

// ---------------------------------------------------------------- scene
const lienzo = $("#escena canvas");
const rend = new T.WebGLRenderer({canvas: lienzo, antialias: true, alpha: true, powerPreference: "high-performance"});
const PXMAX = Math.min(2, devicePixelRatio || 1); let px = PXMAX;
rend.setPixelRatio(px); rend.setClearColor(0, 0); rend.sortObjects = true;
const esc = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 5, 7000);
const ctl = new OrbitControls(cam, lienzo);
Object.assign(ctl, {enableDamping: true, dampingFactor: 0.09, minDistance: 40, maxDistance: 2600, maxPolarAngle: Math.PI * 0.62, zoomToCursor: true, rotateSpeed: 0.7});

const tex = (arr, nc, nfil, formato) => { const t = new T.DataTexture(arr, nc, nfil, formato, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t; };
const half = T.DataUtils.toHalfFloat;
const altTex = tex(Uint16Array.from(D.alt, v => half(v / 1000)), cols, filas, T.RedFormat);
const pt = new Uint16Array(P.nx * P.ny * 4);
for (let i = 0; i < P.nx * P.ny; i++) { pt[i * 4] = half(P.techo[i]); pt[i * 4 + 1] = half(P.piso[i]); pt[i * 4 + 3] = half(1); }
const placaTex = tex(pt, P.nx, P.ny, T.RGBAFormat);
const foto = new T.Texture(D.img); foto.flipY = false; foto.colorSpace = T.NoColorSpace; foto.premultiplyAlpha = false;
foto.anisotropy = Math.min(8, rend.capabilities.getMaxAnisotropy()); foto.minFilter = T.LinearMipmapLinearFilter; foto.needsUpdate = true;

const U = {uFoto: {value: foto}, uAlt: {value: altTex}, uPlaca: {value: placaTex}, uBox: {value: new T.Vector4(...BX)},
  uPBox: {value: new T.Vector4(X(P.lon0), Z(P.lat0), X(P.lon0 + P.d * (P.nx - 1)), Z(P.lat0 + P.d * (P.ny - 1)))},
  uPN: {value: new T.Vector2(P.nx, P.ny)}, uAN: {value: new T.Vector2(cols, filas)},
  uCorte: {value: new T.Vector4(0, 1, 0, 0)}, uSube: {value: 0}, uTodo: {value: 0}, uTodoL: {value: 0}, uConPl: {value: 1}, uReg: {value: new T.Vector4(0, 1, 30, 1)}, uFondo: {value: FONDO}};
// uCorte: xy = direction to the side that is taken away, z = position, w = on; uReg is the same for the surroundings of Tolima
// uTodo: show what is outside Tolima (earthquakes, fault planes); uTodoL: same for the plate and the face of the cut inside the small box
const COMUN = `
precision highp float; precision highp sampler2D;
uniform sampler2D uFoto, uAlt, uPlaca; uniform vec4 uBox, uPBox, uCorte; uniform vec2 uPN, uAN; uniform vec4 uReg; uniform float uConPl, uSube, uTodo, uTodoL, uFondo;
vec2 uvC(vec2 p){ return (p - uBox.xy) / (uBox.zw - uBox.xy); }
bool quitado(vec2 p){ return uCorte.w > .5 && dot(p, uCorte.xy) > uCorte.z; }
bool fuera(vec2 p){ return uReg.w > .5 && dot(p, uReg.xy) > uReg.z; }
float suelo(vec2 p){ return texture2D(uAlt, (uvC(p) * (uAN - 1.) + .5) / uAN).r; }
vec2 placa(vec2 p){ vec2 u = (p - uPBox.xy) / (uPBox.zw - uPBox.xy); return texture2D(uPlaca, (u * (uPN - 1.) + .5) / uPN).rg; }
`;
// "adentro" (inside Tolima) uses the alpha of the relief picture; its mip level is fixed so that it does not blur at a distance
const FRAG = `float adentro(vec2 p){ return texture2D(uFoto, uvC(p), -1.).a; }\n`;
const mat = (v, f, u = {}, o = {}) => new T.ShaderMaterial({vertexShader: COMUN + v, fragmentShader: COMUN + FRAG + f, uniforms: {...U, ...u}, ...o});
const velo = {transparent: true, depthWrite: false};
const poner = (o, orden) => { o.renderOrder = orden; o.frustumCulled = false; esc.add(o); return o; };
const geo = (at, idx) => { const g = new T.BufferGeometry(); for (const [k, [a, n]] of Object.entries(at)) g.setAttribute(k, new T.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), n)); if (idx) g.setIndex(idx); return g; };

// ---- relief (only the cells that touch Tolima)
const cerca = new Uint8Array(cols * filas);
{ const c = Object.assign(document.createElement("canvas"), {width: cols, height: filas}), x = c.getContext("2d", {willReadFrequently: true});
  x.beginPath(); for (const r of borde) r.forEach(([lo, la], i) => x[i ? "lineTo" : "moveTo"]((lo - W) / paso, (N - la) / paso));
  x.lineWidth = 4; x.fill(); x.stroke();
  const d = x.getImageData(0, 0, cols, filas).data; for (let i = 0; i < cerca.length; i++) cerca[i] = d[i * 4 + 3] > 0; }
const relieve = (() => {
  const s = chico.matches ? 2 : 1, num = new Int32Array(cols * filas).fill(-1), pos = [], idx = [];
  const v = (i, j) => { const k = j * cols + i; if (num[k] < 0) { num[k] = pos.length / 3; pos.push(X(W + i * paso), D.alt[k] / 1000, Z(N - j * paso)); } return num[k]; };
  for (let j = 0; j + s < filas; j += s) for (let i = 0; i + s < cols; i += s)
    if (cerca[j * cols + i] || cerca[j * cols + i + s] || cerca[(j + s) * cols + i] || cerca[(j + s) * cols + i + s]) {
      const a = v(i, j), b = v(i + s, j), c = v(i, j + s), d = v(i + s, j + s); idx.push(a, c, b, b, c, d); }
  return poner(new T.Mesh(geo({position: [pos, 3]}, idx), mat(`
    varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube, position.z, 1.); }`, `
    varying vec2 vP; uniform float uOp; void main(){ if (quitado(vP)) discard; vec4 c = texture2D(uFoto, uvC(vP)); if (adentro(vP) < .5) discard;
      gl_FragColor = vec4(gl_FrontFacing ? c.rgb : c.rgb * .35 + vec3(.05,.06,.07), 1.); }`, {}, {side: T.DoubleSide})), 0);
})();

// ---- walls of the block: the outline of Tolima from the ground to 215 km down; only the far side is drawn
// the outline without its small bends, so the walls read as clean faces (the line drawn on the ground keeps every bend)
const suave = r => { const n = r.length, m = 9, o = []; for (let i = 0; i < n; i += 4) { let x = 0, y = 0; for (let k = -m; k <= m; k++) { const p = r[(i + k + n) % n]; x += p[0]; y += p[1]; } o.push([x / (2 * m + 1), y / (2 * m + 1)]); } o.push(o[0]); return o; };
const area = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
const anillos = borde.map(r => area(r) > 0 ? r : [...r].reverse());      // counter-clockwise seen from above
{ const pos = [], idx = [];
  for (const r of anillos.map(suave)) for (let i = 0; i < r.length; i++) { const k = pos.length / 3, y = altura(...r[i]);
    pos.push(X(r[i][0]), y, Z(r[i][1]), X(r[i][0]), -FONDO, Z(r[i][1])); if (i + 1 < r.length) idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  poner(new T.Mesh(geo({position: [pos, 3]}, idx), mat(`varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
    varying vec3 vP; void main(){ if (quitado(vP.xz)) discard; float h = -vP.y; vec2 s = placa(vP.xz);
      float w = fwidth(h) * 1.1, g = 1. - smoothstep(0., w, abs(mod(h + 25., 50.) - 25.));
      vec3 c = mix(vec3(.36,.45,.53), vec3(.13,.19,.26), clamp(h / uFondo, 0., 1.)); float a = .34;
      if (uConPl > .5 && h > s.x && h < s.y) { c = vec3(.16,.50,.47); a = .5; }
      gl_FragColor = vec4(c + g * .16, a + g * .22); }`, {}, {...velo, side: T.BackSide})), 1); }
const lineas = (pts, color, op, o = {}) => { const pos = []; for (const r of pts) for (let i = 1; i < r.length; i++) pos.push(...r[i - 1], ...r[i]);
  return new T.LineSegments(geo({position: [pos, 3]}), mat(`uniform float uCon; varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube * uCon, position.z, 1.); gl_Position.z -= .0004 * gl_Position.w; }`,
    `uniform vec3 uCol; uniform float uOpa; varying vec2 vP; void main(){ if (quitado(vP)) discard; gl_FragColor = vec4(uCol, uOpa); }`,
    {uCol: {value: new T.Color(color).convertLinearToSRGB()}, uOpa: {value: op}, uCon: {value: o.con || 0}}, velo)); };
for (const h of [0, FONDO]) poner(lineas(anillos.map(r => (h ? suave(r) : [...r, r[0]]).map(([a, b]) => [X(a), h ? -h : altura(a, b), Z(b)])), "#dfe9f2", h ? .3 : .75), 2);

// ---- the plate (top of the slab), with a line every 20 km of depth
const losa = (() => {
  const pos = [], idx = [], m = 3, nx = (P.nx - 1) * m + 1, ny = (P.ny - 1) * m + 1;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const lo = P.lon0 + i * P.d / m, la = P.lat0 + j * P.d / m; pos.push(X(lo), -placaEn(lo, la), Z(la)); }
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i; idx.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx); }
  const g = geo({position: [pos, 3]}, idx); g.computeVertexNormals();
  return poner(new T.Mesh(g, mat(`varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
    varying vec3 vP, vN; void main(){ if (quitado(vP.xz)) discard; if (uTodoL < .5 && adentro(vP.xz) < .5) discard;
      if (vP.x < uBox.x || vP.x > uBox.z || vP.z < uBox.y || vP.z > uBox.w) discard;
      float h = -vP.y, w = fwidth(h) * 1.2, g = 1. - smoothstep(0., w, abs(mod(h + 10., 20.) - 10.)); if (h > uFondo) discard;
      float l = .62 + .5 * max(0., dot(normalize(vN), normalize(vec3(-.5,.75,-.4))));
      gl_FragColor = vec4(vec3(.18,.62,.58) * l + g * vec3(.35,.45,.43), .40 + g * .35); }`, {}, {...velo, side: T.DoubleSide})), 4);
})();

// ---- the face of the cut
const cara = poner(new T.Mesh(geo({position: [new Float32Array(12), 3]}, [0, 1, 2, 2, 1, 3]), mat(
  `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
  uniform float uPl; varying vec3 vP; void main(){ if (uTodoL < .5 && adentro(vP.xz) < .5) discard; float y = vP.y, h = -y, e = suelo(vP.xz); if (y > e || h > uFondo) discard;
    vec2 s = placa(vP.xz); float w = fwidth(y), g = 1. - smoothstep(0., w * 1.1, abs(mod(h + 25., 50.) - 25.));
    vec3 c = mix(vec3(.42,.37,.33), vec3(.15,.17,.22), clamp(h / uFondo * 1.15, 0., 1.)); float a = .62;
    if (uPl > .5 && h > s.x && h < s.y) { c = vec3(.17,.50,.47); a = .72; }
    if (uPl > .5 && abs(h - s.x) < w * 1.3) { c = vec3(.55,.92,.86); a = 1.; }
    if (e - y < w * 2.2) { c = vec3(.95,.93,.86); a = 1.; }
    gl_FragColor = vec4(c + g * .14, a); }`, {uPl: {value: 1}}, {...velo, side: T.DoubleSide})), 3);
cara.visible = false;

// ---- earthquakes: one sphere-shaded point each
const SISV = `attribute float aMag, aT, aIn, aCl; uniform float uPx, uT0, uT1, uMin, uBrillo, uAtras, uCerca, uEleg; uniform float uOn[5]; uniform vec3 uCols[5]; attribute float aI;
  varying vec3 vC; varying float vA, vN, vR;
  void main(){ vec4 m = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m;
    float r = .85 * pow(1.62, aMag - 2.5), d = -m.z; bool ver = aT <= uT1 && aT >= uT0 && aMag >= uMin - .001 && (aIn > .5 || uTodo > .5) && !quitado(position.xz);
    int k = int(aCl + .5); float on = 1.; vec3 c = uCols[0];
    for (int i = 0; i < 5; i++) if (i == k) { on = uOn[i]; c = uCols[i]; }
    if (on < .5) ver = false;
    vN = uBrillo > 0. ? clamp(1. - (uAtras > .5 ? aT - uT0 : uT1 - aT) / uBrillo, 0., 1.) : 0.;
    float s = max(2. * r * uPx / d, 5. * float(${PXMAX})); s *= 1. + vN * .9; if (abs(aI - uEleg) < .5) s *= 1.25;
    // in the section, what is far behind the cut is dimmed
    vA = uCorte.w > .5 && uCerca > 0. ? mix(1., .22, smoothstep(uCerca, uCerca + 8., uCorte.z - dot(position.xz, uCorte.xy))) : 1.;
    vC = c; vR = s; gl_PointSize = ver ? s : 0.; if (!ver) gl_Position = vec4(2., 2., 2., 1.); }`;
const SISF = `uniform float uPase; varying vec3 vC; varying float vA, vN, vR;
  void main(){ vec2 p = gl_PointCoord * 2. - 1.; float r2 = dot(p, p); if (r2 > 1.) discard; vec3 n = vec3(p.x, -p.y, sqrt(1. - r2));
    float l = .5 + .6 * max(0., dot(n, normalize(vec3(-.45,.6,.65)))), sp = pow(max(0., dot(n, normalize(vec3(-.3,.45,.85)))), 26.) * .35;
    vec3 c = vC * l + sp + vN * .28; float b = 1. - smoothstep(1. - 3. / vR, 1., sqrt(r2));
    gl_FragColor = vec4(c, vA * b * uPase); }`;
const uS = {uPx: {value: 1}, uT0: {value: 0}, uT1: {value: 1}, uMin: {value: 0}, uBrillo: {value: 0}, uAtras: {value: 1}, uCerca: {value: 0}, uEleg: {value: -1},
  uOn: {value: [1, 1, 1, 1, 1]}, uCols: {value: CLASES.map(c => { const k = parseInt(c[2].slice(1), 16); return new T.Vector3((k >> 16) / 255, (k >> 8 & 255) / 255, (k & 255) / 255); })}};
let bolas = [];
function hacerBolas() {
  for (const b of bolas) esc.remove(b); bolas[0]?.geometry.dispose();
  const g = geo({position: [Q.flatMap(q => [X(q.lon), -q.prof, Z(q.lat)]), 3], aMag: [Q.map(q => q.mag), 1], aT: [Q.map(q => (q.t - T0) / 86400), 1],
    aIn: [Q.map(q => +q.dentro), 1], aCl: [Q.map(q => claseDe(q.prof)), 1], aI: [Q.map((q, i) => i), 1]});
  // solid pass, then a light pass over the plate so the depth colours stay true to the legend behind it
  bolas = [poner(new T.Points(g, mat(SISV, SISF, {...uS, uPase: {value: 1}}, {transparent: true, depthWrite: true})), 3.5),
    poner(new T.Points(g, mat(SISV, SISF, {...uS, uPase: {value: .55}}, velo)), 5)];
}

// ---- volcanoes and faults (SGC)
const NIV = {"Alerta amarilla": "#ffd23f", "Alerta naranja": "#ff8c1a", "Alerta roja": "#ff3b30", "Alerta verde": "#59c36a"};
const volcanes = (D.volc?.volc || []).map(v => ({n: v.n.replace(/^Volcán /, ""), lat: v.ll[0], lon: v.ll[1], t: v.t}))
  .filter(v => v.lon > W && v.lon < E && v.lat > S && v.lat < N && borde.some(r => r.some(([a, b]) => Math.hypot((a - v.lon) * KX, (b - v.lat) * KM) < 3) || dentro(v.lon, v.lat)));
const conos = new T.Group(); esc.add(conos);
for (const v of volcanes) { const c = new T.Mesh(new T.ConeGeometry(1.9, 3.2, 20), new T.MeshBasicMaterial({color: NIV[v.t] || "#cccccc"}));
  v.y = altura(v.lon, v.lat); v.o = c; c.position.set(X(v.lon), v.y + 1.7, Z(v.lat)); c.renderOrder = 1; conos.add(c); }
let fallas = null;
if (D.fallas) { fallas = poner(lineas(D.fallas.f.map(f => f.l.map(([a, b]) => [X(a), altura(a, b) + .15, Z(b)])), "#ff5a4d", .7, {con: 1}), 2.5); fallas.visible = false; }
else $('[data-c="fallas"]').hidden = true;

// ---- active faults: planes that go down with the dip and the depth published by SGC. SGC gives ranges, so each plane uses the middle dip and fades between the two depths
let planos = null, trazas = null, FA = [], SOLO = [], carasFalla = [];
const uF = {uFalla: {value: -1}};
const mitad = f => (f.buz[0] + f.buz[1]) / 2;
function hacerPlanos(lista) {
  FA = lista.filter(f => f.az != null); const pos = [], dep = [], lim = [], num = [], idx = []; carasFalla = [];
  FA.forEach((f, k) => { const az = f.az * Math.PI / 180, ct = 1 / Math.tan(mitad(f) * Math.PI / 180), dx = Math.sin(az) * ct, dz = -Math.cos(az) * ct;
    for (const l of f.l) { const base = pos.length / 3; l.forEach(([lo, la], i) => { const y = altura(lo, la);
        for (const h of [-y, f.prof[0], f.prof[1] + .01]) { pos.push(X(lo) + dx * (h + y), -h, Z(la) + dz * (h + y)); dep.push(h); lim.push(...f.prof); num.push(k); }
        if (i) for (const j of [0, 1]) { const b = base + i * 3 + j, a = b - 3; idx.push(a, a + 1, b, b, a + 1, b + 1); carasFalla.push(k, k); } }); } });
  planos = poner(new T.Mesh(geo({position: [pos, 3], aDep: [dep, 1], aLim: [lim, 2], aNum: [num, 1]}, idx), mat(`attribute float aDep, aNum; attribute vec2 aLim; varying vec3 vP; varying float vD, vK; varying vec2 vL;
    void main(){ vP = position; vD = aDep; vL = aLim; vK = aNum; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
    uniform float uFalla; varying vec3 vP; varying float vD, vK; varying vec2 vL;
    void main(){ if (quitado(vP.xz) || (uTodo < .5 && adentro(vP.xz) < .5)) discard; float e = abs(vK - uFalla) < .5 ? 1. : 0., w = fwidth(vD) * 1.1;
      float g = 1. - smoothstep(0., w, abs(mod(vD + 5., 10.) - 5.)), f = vL.y - vL.x < .2 ? 1. : 1. - .8 * smoothstep(vL.x, vL.y, vD);
      gl_FragColor = vec4(mix(vec3(.93,.30,.26), vec3(1.,.62,.45), e) + g * .22, (.36 + .30 * e + g * .26) * f); }`, uF, {...velo, side: T.DoubleSide})), 4.5);
  // one name per fault, at the middle of what crosses Tolima
  for (const n of new Set(FA.map(f => f.n))) { const c = FA.filter(f => f.n === n).flatMap(f => f.l).flat().filter(p => dentro(...p)); if (!c.length) continue; const [lo, la] = c[c.length >> 1], x = X(lo), z = Z(la), y = altura(lo, la);
    etq.unshift(etiqueta("fal act", n, () => st.capas.nombres && st.capas.fallas && !cortado(x, z) && [x, y + .3, z])); etq.pop(); }
  trazas = poner(new T.LineSegments(geo({position: [FA.flatMap(f => f.l.flatMap(l => l.slice(1).flatMap((p, i) => [l[i], p].flatMap(([a, b]) => [X(a), altura(a, b) + .3, Z(b)])))), 3]}), mat(
    `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube, position.z, 1.); gl_Position.z -= .0005 * gl_Position.w; }`,
    `varying vec2 vP; void main(){ if (quitado(vP) || (uTodo < .5 && adentro(vP) < .5)) discard; gl_FragColor = vec4(1., .72, .62, 1.); }`, {}, velo)), 2.6);
}

// ---- the surroundings: land, sea floor, plate boundaries and the plate as far as the trench (loaded after the first picture)
let R = null; const reg = new T.Group(); esc.add(reg);
const alturaR = (lon, lat) => bilineal(R.alt, R.cols, R.filas, (lon - R.lon0) / R.paso, (R.lat1 - lat) / R.paso) / 1000;
const placaR = (lon, lat, campo = "techo") => { const p = R.placa, i = Math.floor((lon - p.lon0) / p.d), j = Math.floor((lat - p.lat0) / p.d); if (i < 0 || j < 0 || i + 1 >= p.nx || j + 1 >= p.ny) return NaN;
  const g = p[campo], k = j * p.nx + i; return [g[k], g[k + 1], g[k + p.nx], g[k + p.nx + 1]].includes(null) ? NaN : bilineal(g, p.nx, p.ny, (lon - p.lon0) / p.d, (lat - p.lat0) / p.d); };
let fosa = () => NaN, caraR = null;
function hacerRegion(d) {
  R = d; const poR = (o, n) => { o.renderOrder = n; o.frustumCulled = false; reg.add(o); return o; }, [w, s, e, n] = R.caja;
  const t = new T.Texture(R.img); t.flipY = false; t.colorSpace = T.NoColorSpace; t.anisotropy = foto.anisotropy; t.minFilter = T.LinearMipmapLinearFilter; t.needsUpdate = true;
  { const m = 2, nc = Math.floor((R.cols - 1) / m) + 1, nl = Math.floor((R.filas - 1) / m) + 1, pos = new Float32Array(nc * nl * 3), idx = new Uint32Array((nc - 1) * (nl - 1) * 6); let k = 0, q = 0;
    for (let j = 0; j < nl; j++) for (let i = 0; i < nc; i++) { pos[k++] = X(R.lon0 + i * m * R.paso); pos[k++] = R.alt[j * m * R.cols + i * m] / 1000; pos[k++] = Z(R.lat1 - j * m * R.paso); }
    for (let j = 0; j + 1 < nl; j++) for (let i = 0; i + 1 < nc; i++) { const a = j * nc + i; idx[q++] = a; idx[q++] = a + nc; idx[q++] = a + 1; idx[q++] = a + 1; idx[q++] = a + nc; idx[q++] = a + nc + 1; }
    const g = geo({position: [pos, 3]}); g.setIndex(new T.BufferAttribute(idx, 1));
    poR(new T.Mesh(g, mat(`varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube, position.z, 1.); }`, `
      uniform sampler2D uFotoR; uniform vec4 uRBox; varying vec2 vP; void main(){ if (fuera(vP) || adentro(vP) > .5) discard; vec3 c = texture2D(uFotoR, (vP - uRBox.xy) / (uRBox.zw - uRBox.xy)).rgb;
        gl_FragColor = vec4(gl_FrontFacing ? c * .86 : c * .3 + vec3(.04,.05,.06), 1.); }`, {uFotoR: {value: t}, uRBox: {value: new T.Vector4(X(w), Z(n), X(e), Z(s))}}, {side: T.DoubleSide})), 0.1); }
  // Slab2 beyond Tolima, down to the bottom of the block
  { const p = R.placa, pos = [], idx = []; p.techo.forEach((v, k) => pos.push(X(p.lon0 + k % p.nx * p.d), -(v ?? 0), Z(p.lat0 + Math.floor(k / p.nx) * p.d)));
    for (let j = 0; j + 1 < p.ny; j++) for (let i = 0; i + 1 < p.nx; i++) { const a = j * p.nx + i, c = [a, a + 1, a + p.nx, a + p.nx + 1]; if (c.some(k => p.techo[k] == null) || c.every(k => p.techo[k] > FONDO)) continue; idx.push(a, a + 1, a + p.nx, a + 1, a + p.nx + 1, a + p.nx); }
    const g = geo({position: [pos, 3]}, idx); g.computeVertexNormals();
    reg.losa = poR(new T.Mesh(g, mat(`varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
      varying vec3 vP, vN; void main(){ float h = -vP.y; if (h > uFondo || fuera(vP.xz) || adentro(vP.xz) > .5) discard; float w = fwidth(h) * 1.2, g = 1. - smoothstep(0., w, abs(mod(h + 10., 20.) - 10.));
        float l = .62 + .5 * max(0., dot(normalize(vN), normalize(vec3(-.5,.75,-.4)))); gl_FragColor = vec4(vec3(.15,.50,.47) * l + g * vec3(.22,.30,.28), .25 + g * .18); }`, {}, {...velo, side: T.DoubleSide})), 3.9); }
  // plate boundaries: a band 5.6 km wide on the ground; dashed where USGS gives no type
  { const pos = [], lar = [], idx = [];
    for (const l of R.limites) { let d_ = 0; const q = l.l.map(([a, b]) => [X(a), Z(b), a, b]); q.forEach((c, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * 2.8, nz = (b[0] - a[0]) / L * 2.8, k = pos.length / 3, y = alturaR(c[2], c[3]) + .4;
        if (i) { d_ += Math.hypot(c[0] - q[i - 1][0], c[1] - q[i - 1][1]); idx.push(k - 2, k - 1, k, k, k - 1, k + 1); } pos.push(c[0] + nx, y, c[1] + nz, c[0] - nx, y, c[1] - nz); lar.push(l.t === "o" ? d_ : -1, l.t === "o" ? d_ : -1); }); }
    reg.lim = poR(new T.Mesh(geo({position: [pos, 3], aLar: [lar, 1]}, idx), mat(`attribute float aLar; varying float vL; varying vec2 vP; void main(){ vP = position.xz; vL = aLar; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube, position.z, 1.); gl_Position.z -= .0012 * gl_Position.w; }`,
      `varying float vL; varying vec2 vP; void main(){ if (fuera(vP) || adentro(vP) > .5 || (vL >= 0. && mod(vL, 34.) > 20.)) discard; gl_FragColor = vec4(1., .97, .90, .95); }`, {}, {...velo, side: T.DoubleSide})), 2.7); }
  // motion of Malpelo island measured by SGC, as an arrow (3 km of drawing for each mm per year)
  { const {p, este, norte} = R.mov, x = X(p[0]), z = Z(p[1]), L = Math.hypot(este, norte) * 3, a = Math.atan2(-norte, este), pt = [[0, -4], [L - 26, -4], [L - 26, -13], [L, 0], [L - 26, 13], [L - 26, 4], [0, 4]].map(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), 2, z + u * Math.sin(a) + v * Math.cos(a)]);
    R.punta = [x + L / 2, 3, z]; reg.fle = poR(new T.Mesh(geo({position: [pt.flat(), 3]}, [0, 1, 6, 6, 1, 5, 2, 3, 4]), mat(`varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position.x, position.y + uSube, position.z, 1.); }`,
      `varying vec2 vP; void main(){ if (fuera(vP)) discard; gl_FragColor = vec4(.56, .96, .87, .95); }`, {}, {...velo, side: T.DoubleSide})), 2.8); }
  const nz = R.limites.find(l => l.n === "South American:Nazca").l; fosa = lat => { for (let i = 1; i < nz.length; i++) { const [a, b] = [nz[i - 1], nz[i]]; if ((a[1] - lat) * (b[1] - lat) <= 0 && a[1] !== b[1]) return a[0] + (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]); } return NaN; };
  caraR = poR(new T.Mesh(new T.BufferGeometry(), mat(`attribute float aTipo; varying float vT; varying vec3 vP; void main(){ vP = position; vT = aTipo; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `
    varying float vT; varying vec3 vP; void main(){ if (adentro(vP.xz) > .5) discard; float h = -vP.y, w = fwidth(h) * 1.1, g = 1. - smoothstep(0., w, abs(mod(h + 25., 50.) - 25.));
      vec3 c = mix(vec3(.33,.30,.28), vec3(.10,.13,.17), clamp(h / uFondo * 1.15, 0., 1.)); float a = .55; if (vT > .5) { c = vec3(.14,.44,.41); a = .8; } if (vT > 1.5) { c = vec3(.50,.86,.79); a = 1.; } if (vT > 2.5) { c = vec3(.72,.71,.66); a = 1.; }
      gl_FragColor = vec4(c + (vT < 1.5 ? g * .1 : 0.), a); }`, {}, {...velo, side: T.DoubleSide})), 2.2);
  // plate names: the first place that has not been cut away
  const NOM = [["Placa de Nazca", [[-79.6, 4.5], [-80, 2.2]]], ["Placa Suramericana", [[-71.9, 4.6], [-72.6, 2.4]]], ["Bloque Norandino", [[-73.3, 7.2], [-77, 1.7]]], ["Placa del Caribe", [[-76.3, 11.1]]], ["Bloque de Panamá", [[-79.6, 9.1]]], ["Fosa: Nazca entra bajo Suramérica", [[-78.02, 4.95], [-79.3, 2.6]]]];
  for (const [n_, ps] of NOM) etiqueta(n_[0] === "F" ? "fos" : "pla", n_, () => { if (!st.capas.nombres || !reg.visible || st.corte < 164.5) return null; const p = ps.find(([a, b]) => !fueraR(X(a), Z(b))); return p && [X(p[0]), Math.max(0, alturaR(...p)) + 3 + st.sube, Z(p[1])]; });
  etiqueta("pla", `${nf(Math.hypot(R.mov.este, R.mov.norte) / 10, 1)} cm por año`, () => st.capas.nombres && reg.visible && !fueraR(R.punta[0], R.punta[2]) && [R.punta[0], R.punta[1] + 6 + st.sube, R.punta[2]]);
}
const fueraR = (x, z) => { const c = U.uReg.value; return c.w > .5 && x * c.x + z * c.y > c.z; };
// the side of the surroundings that faces the camera is taken away, so that they never hide the block of Tolima
let caraDe = "";
function cortarRegion() {
  if (!R || !reg.visible) return; const v = U.uReg.value, dz = cam.position.z - ctl.target.z, dy = cam.position.y - ctl.target.y;
  if (U.uCorte.value.w > .5) v.copy(U.uCorte.value); else if (st.vista === "mapa" || dy > cam.position.distanceTo(ctl.target) * .8) v.set(0, 1, 30, 0); else dz >= 0 ? v.set(0, 1, 30, 1) : v.set(0, -1, 30, 1);
  caraR.visible = v.w > .5; const id = v.toArray().map(a => a.toFixed(3)).join(); if (id === caraDe || !caraR.visible) return; caraDe = id;
  const [w, s, e, n] = R.caja, pos = [], tip = [], idx = [], cinta = (a, b, y0, y1, u0, u1, t) => { const k = pos.length / 3; pos.push(a[0], y0, a[1], a[0], u0, a[1], b[0], y1, b[1], b[0], u1, b[1]); tip.push(t, t, t, t); idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); };
  const m = []; for (let L = -1100; L <= 1100; L += 4) { const x = v.x * v.z - v.y * L, z = v.y * v.z + v.x * L, lo = LON0 + x / KX, la = LAT0 - z / KM; if (lo < w || lo > e || la < s || la > n) continue; const h = placaR(lo, la); m.push({p: [x, z], y: alturaR(lo, la), h, b: placaR(lo, la, "piso"), mar: isNaN(h) && lo < fosa(la)}); }
  const F = -FONDO, tope = y => Math.max(F, y);
  for (const capa of [0, 1, 2]) for (let i = 1; i < m.length; i++) { const a = m[i - 1], b = m[i]; if (Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > 6) continue; const hay = a.h < FONDO && b.h < FONDO;
    if (!capa) cinta(a.p, b.p, a.y, b.y, F, F, 0); else if (capa === 1 && hay && st.capas.placa) { cinta(a.p, b.p, -a.h, -b.h, tope(-a.b), tope(-b.b), 1); cinta(a.p, b.p, -a.h + 1, -b.h + 1, -a.h - 1, -b.h - 1, 2); }
    else if (capa === 2) cinta(a.p, b.p, a.y + .3, b.y + .3, a.y - 1.6, b.y - 1.6, a.mar && st.capas.placa ? 2 : 3); }
  caraR.geometry.dispose(); caraR.geometry = geo({position: [pos, 3], aTipo: [tip, 1]}, idx);
}

// ---------------------------------------------------------------- state
const E0 = {vista: "3d", capas: {relieve: true, placa: true, volcanes: true, fallas: false, nombres: true, vecinos: false, region: true}, t: 1, atras: true, sube: 70, corte: 165, rumbo: 110, min: D.sis.mmin};
const st = structuredClone(E0); let eleg = -1, sucio = true, anim = null, tocando = null, paso_ = 0;
const pedir = () => { sucio = true; };
const visible = q => (q.dentro || st.capas.vecinos) && q.mag >= st.min - 1e-3 && uS.uOn.value[claseDe(q.prof)] && enTiempo(q);
// st.t: part of the record already shown, 0 to 1. The playback starts today and goes back in time (Jack, 2026-12-22); st.atras = false plays it from the oldest
const tAct = () => st.atras ? T1 - (T1 - T0) * st.t : T0 + (T1 - T0) * st.t;
const enTiempo = q => st.atras ? q.t >= tAct() : q.t <= tAct();
const ventana = () => { const d = (tAct() - T0) / 86400; uS.uAtras.value = +st.atras; uS.uT0.value = st.atras ? d - .01 : 0; uS.uT1.value = st.atras ? (T1 - T0) / 86400 + .01 : d + .01; };

function aplicarCorte() {
  const on = st.corte < 164.5, a = st.rumbo * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a);   // direction of the section line
  const nx = -dz, nz = dx;                                                                          // towards the side taken away (its right hand)
  U.uCorte.value.set(nx, nz, st.corte, on ? 1 : 0); cara.visible = on;
  const L = 260, c = [nx * st.corte, nz * st.corte], p = cara.geometry.attributes.position; let A = [c[0] - dx * L, c[1] - dz * L], B = [c[0] + dx * L, c[1] + dz * L];
  p.setXYZ(0, A[0], 6, A[1]); p.setXYZ(1, A[0], -FONDO, A[1]); p.setXYZ(2, B[0], 6, B[1]); p.setXYZ(3, B[0], -FONDO, B[1]); p.needsUpdate = true;
  uS.uCerca.value = 30;
  $("#oCorte").textContent = on ? "activo" : "sin corte"; const r = ["norte–sur", "noreste–suroeste", "este–oeste", "sureste–noroeste"][Math.round(st.rumbo / 45) % 4]; $("#oRumbo").textContent = `${st.rumbo}° (${r})`;
}
function aplicar() {
  U.uSube.value = st.sube; U.uTodo.value = +st.capas.vecinos; reg.visible = !!R && st.capas.region; U.uTodoL.value = +(st.capas.vecinos && !reg.visible);
  if (R) { reg.losa.visible = st.capas.placa; caraDe = ""; }
  relieve.visible = st.capas.relieve; losa.visible = st.capas.placa; U.uConPl.value = +st.capas.placa; cara.material.uniforms.uPl.value = +st.capas.placa;
  // from above the ground would hide them all, so the map draws the earthquakes over it
  for (const b of bolas) b.material.depthTest = st.vista !== "mapa"; bolas[1].visible = st.vista !== "mapa"; bolas[0].renderOrder = st.vista === "mapa" ? 6 : 3.5;
  conos.visible = st.capas.volcanes; for (const v of volcanes) { v.o.position.y = v.y + 1.7 + st.sube; }
  if (fallas) fallas.visible = st.capas.fallas; if (planos) planos.visible = trazas.visible = st.capas.fallas;
  uS.uMin.value = st.min; ventana(); aplicarCorte();
  for (const v of volcanes) { const c = U.uCorte.value; v.oculto = c.w > .5 && X(v.lon) * c.x + Z(v.lat) * c.y > c.z; v.o.visible = !v.oculto; }
  $("#oSube").textContent = st.sube ? `${st.sube} km` : "en su sitio"; $("#sub1").value = st.sube; $("#corte").value = st.corte; $("#rumbo").value = st.rumbo; $("#tiempo").value = Math.round(st.t * 1000); $("#tiempo").dir = st.atras ? "rtl" : "ltr"; $("#orden").textContent = st.atras ? "De reciente a antiguo" : "De antiguo a reciente";
  $$("[data-c]").forEach(b => b.setAttribute("aria-pressed", String(st.capas[b.dataset.c]))); $$("[data-v]").forEach(b => b.setAttribute("aria-pressed", String(st.vista === b.dataset.v)));
  $$("#lMag button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.m === st.min)));
  contar(); pedir();
}
function contar() {
  const v = Q.filter(visible), n = v.length; $("#cuenta").textContent = `${nf(n)} ${n === 1 ? "sismo" : "sismos"} ${st.atras ? `desde ${st.t >= 1 ? local(T0).getUTCFullYear() : `el ${fecha(tAct())}`} hasta hoy` : `hasta ${st.t >= 1 ? "hoy" : `el ${fecha(tAct())}`}`}`;
  $$("#lProf button").forEach((b, k) => { b.setAttribute("aria-pressed", String(!!uS.uOn.value[k])); b.lastChild.textContent = nf(Q.filter(q => claseDe(q.prof) === k && (q.dentro || st.capas.vecinos) && q.mag >= st.min - 1e-3 && enTiempo(q)).length); });
}

// ---------------------------------------------------------------- camera
// a shot: direction the camera looks from (degrees clockwise from north), height angle, distance, target
const tiro = {az: 140, alt: 21, dist: 790, m: [0, -72, 4]};
const encuadre = () => { const a = innerWidth / innerHeight; return a < 1 ? Math.min(1.9, 1.05 / a) : innerWidth < 1250 ? 1.14 : 1; };
const posDe = t => { const a = t.az * Math.PI / 180, h = t.alt * Math.PI / 180, d = t.dist * encuadre(); return new T.Vector3(t.m[0] + Math.sin(a) * Math.cos(h) * d, t.m[1] + Math.sin(h) * d, t.m[2] - Math.cos(a) * Math.cos(h) * d); };
function ir(t, cambio = {}, ms = 1500) {
  const de = {p: new T.Spherical().setFromVector3(cam.position.clone().sub(ctl.target)), m: ctl.target.clone(), sube: st.sube, corte: st.corte, rumbo: st.rumbo};
  const m = new T.Vector3(...t.m), p = new T.Spherical().setFromVector3(posDe(t).sub(m));
  let dth = p.theta - de.p.theta; dth -= Math.round(dth / (2 * Math.PI)) * 2 * Math.PI;
  const sin = quieto.matches || !ms; anim = {t0: performance.now(), ms: sin ? 1 : ms, de, m, p, dth, a: {sube: cambio.sube ?? st.sube, corte: cambio.corte ?? st.corte}};
  if (cambio.rumbo != null) { st.rumbo = cambio.rumbo; if (de.corte >= 164.5) de.corte = 160; } pedir();
}
function avanzar(ahoraMs) {
  if (!anim) return; const k = Math.min(1, (ahoraMs - anim.t0) / anim.ms), e = k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, mz = (a, b) => a + (b - a) * e;
  const s = new T.Spherical(mz(anim.de.p.radius, anim.p.radius), mz(anim.de.p.phi, anim.p.phi), anim.de.p.theta + anim.dth * e);
  ctl.target.lerpVectors(anim.de.m, anim.m, e); cam.position.setFromSpherical(s).add(ctl.target); cam.lookAt(ctl.target);
  if (anim.a.sube !== st.sube || anim.a.corte !== st.corte || k === 1) { st.sube = Math.round(mz(anim.de.sube, anim.a.sube)); st.corte = mz(anim.de.corte, anim.a.corte); if (k === 1) Object.assign(st, anim.a); aplicar(); }
  if (k === 1) anim = null; pedir();
}
function vista(v) {
  const k = {"3d": 0, placas: 3, corte: 5}[v]; if (k != null) return paso_a(k); prestar();
  if (jugando) parar(); st.vista = v; uS.uOn.value = [1, 1, 1, 1, 1]; $("#cap h2").textContent = "Vista desde arriba"; $("#cap p").textContent = "El norte está arriba. Cada esfera está sobre el punto donde empezó el sismo (epicentro) y su color muestra la profundidad."; $(".pasos span").textContent = "Recorrido";
  ir({az: 180, alt: 89.5, dist: 640, m: [0, 0, 5]}, {corte: 165, sube: 0}); aplicar();
}
// layers that a step of the tour turns on for itself go back to how they were when it ends
let prestado = null;
function prestar(c) { if (prestado) Object.assign(st.capas, prestado); prestado = null; if (c) { prestado = Object.fromEntries(Object.keys(c).map(k => [k, st.capas[k]])); Object.assign(st.capas, c); } }
// looking straight at the face of the cut, from the side that is taken away
const tiroCorte = (c, r) => { const a = r * Math.PI / 180; return {az: r + 90, alt: 4, dist: 545, m: [Math.cos(a) * c, -104, Math.sin(a) * c]}; };

// ---------------------------------------------------------------- labels
const rot = $("#rot"), etq = [];
const etiqueta = (cls, txt, f) => { const n = el("span", {className: cls, textContent: txt}); rot.append(n); const e = {n, f, w: 0}; etq.push(e); return e; };
const cortado = (x, z) => { const c = U.uCorte.value; return c.w > .5 && x * c.x + z * c.y > c.z; };
const PUEBLOS = [["Ibagué", 4.4389, -75.2322], ["Honda", 5.2043, -74.7419], ["Chaparral", 3.7235, -75.4843], ["Espinal", 4.1492, -74.8843], ["Planadas", 3.1964, -75.6442], ["Melgar", 4.2048, -74.6407], ["Líbano", 4.9211, -75.0622], ["Purificación", 3.859, -74.9323]];
for (const [n, la, lo] of PUEBLOS) { const y = altura(lo, la), x = X(lo), z = Z(la); etiqueta("pue", n, () => st.capas.nombres && st.capas.relieve && !cortado(x, z) && [x, y + .6 + st.sube, z]); }
for (const v of volcanes) etiqueta("vol", v.n, () => st.capas.nombres && st.capas.volcanes && !v.oculto && [X(v.lon), v.y + 5.5 + st.sube, Z(v.lat)]);
const fNom = new Set();
for (const f of [...(D.fallas?.f || [])].sort((a, b) => b.l.length - a.l.length)) { if (!f.n || fNom.has(f.n) || fNom.size > 9) continue; fNom.add(f.n); const [lo, la] = f.l[f.l.length >> 1], x = X(lo), z = Z(la), y = altura(lo, la);
  etiqueta("fal", f.n, () => st.capas.nombres && st.capas.fallas && !cortado(x, z) && [x, y + st.sube, z]); }
// depth marks stand on the corner of the block that is furthest left on the screen
const vtx = anillos[0].filter((_, i) => i % 4 === 0).map(([a, b]) => [X(a), Z(b)]); let esq = vtx[0];
for (const h of [0, 50, 100, 150, 200]) etiqueta("pro", `${h} km`, () => st.vista !== "mapa" && [esq[0], -h, esq[1], "izq"]);
const v3 = new T.Vector3();
function pintarEtiquetas(w, h) {
  let mn = 1e9; for (const p of vtx) { if (cortado(...p)) continue; v3.set(p[0], -60, p[1]).project(cam); if (v3.x < mn) { mn = v3.x; esq = p; } }
  const caj = []; for (const e of etq) { const p = e.f(); let ok = !!p;
    if (ok) { v3.set(p[0], p[1], p[2]).project(cam); ok = v3.z < 1 && Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; }
    if (ok) { e.w ||= e.n.offsetWidth; const izq = p[3] === "izq", x = (v3.x + 1) / 2 * w - (izq ? e.w + 8 : e.w / 2), y = (1 - v3.y) / 2 * h - (izq ? 9 : 22);
      const b = [x, y, x + e.w, y + 17]; ok = !caj.some(c => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]); if (ok) { caj.push(b); e.n.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; } }
    if (e.v !== ok) { e.n.style.visibility = ok ? "visible" : "hidden"; e.v = ok; } }
  const q = Q[eleg]; $("#pin").hidden = !(q && visible(q) && !cortado(X(q.lon), Z(q.lat)));
  if (q) { v3.set(X(q.lon), -q.prof, Z(q.lat)).project(cam); $("#pin").style.transform = `translate(${(v3.x + 1) / 2 * w}px,${(1 - v3.y) / 2 * h}px)`; }
}

// ---------------------------------------------------------------- drawing
let an = 0, al = 0, lento = 0, ult = 0;
function medida() { const w = innerWidth, h = innerHeight; if (w === an && h === al) return; an = w; al = h; rend.setSize(w, h, false); cam.aspect = w / h;
  // the panels cover part of the screen: move the picture to the free area
  if (w > 860) cam.setViewOffset(w, h, -28, 44, w, h); else cam.setViewOffset(w, h, h > w ? 0 : -w * .22, h > w ? h * .17 : h * .11, w, h);
  cam.updateProjectionMatrix(); pedir(); }
function dibujar() { cortarRegion(); uS.uPx.value = al * px / (2 * Math.tan(cam.fov * Math.PI / 360)); rend.render(esc, cam); pintarEtiquetas(an, al); }
function cuadro(t) {
  requestAnimationFrame(cuadro); medida(); avanzar(t); if (jugando) jugar(t); if (!anim) ctl.update();
  if (!sucio) { ult = 0; return; } sucio = false; dibujar();
  // if the device cannot keep up, lower the resolution instead of losing fluidity
  if (ult && t - ult < 400) { lento = lento * .9 + (t - ult) * .1; if (lento > 26 && px > 1) { px = Math.max(1, px - .25); rend.setPixelRatio(px); an = 0; lento = 0; } } ult = t;
}
ctl.addEventListener("change", pedir); ctl.addEventListener("start", () => { anim = null; });

// ---------------------------------------------------------------- choosing an earthquake
const pantalla = q => { v3.set(X(q.lon), -q.prof, Z(q.lat)); const d = v3.distanceTo(cam.position); v3.project(cam); return [(v3.x + 1) / 2 * an, (1 - v3.y) / 2 * al, d]; };
function buscar(x, y, tactil) { let m = -1, mejor = 1e9; Q.forEach((q, i) => { if (!visible(q) || cortado(X(q.lon), Z(q.lat))) return; const [a, b, d] = pantalla(q), r = Math.max(.85 * 1.62 ** (q.mag - 2.5) * uS.uPx.value / px / d, tactil ? 16 : 7), k = Math.hypot(a - x, b - y);
  if (k < r && k / r + d / 4000 < mejor) { mejor = k / r + d / 4000; m = i; } }); return m; }
lienzo.addEventListener("pointerdown", e => { tocando = e.isPrimary ? [e.clientX, e.clientY] : null; });
lienzo.addEventListener("pointerup", e => { if (!tocando || Math.hypot(e.clientX - tocando[0], e.clientY - tocando[1]) > 7) return; const i = buscar(e.clientX, e.clientY, e.pointerType !== "mouse"), f = i < 0 ? buscarFalla(e.clientX, e.clientY) : -1; f < 0 ? elegir(i) : elegirFalla(f); });
lienzo.addEventListener("pointermove", e => { if (e.pointerType === "mouse" && !e.buttons) lienzo.style.cursor = buscar(e.clientX, e.clientY) >= 0 || buscarFalla(e.clientX, e.clientY) >= 0 ? "pointer" : "grab"; });
const rayo = new T.Raycaster();
function buscarFalla(x, y) { if (!planos?.visible || st.vista === "mapa") return -1; rayo.setFromCamera(new T.Vector2(x / an * 2 - 1, 1 - y / al * 2), cam);
  const g = rayo.intersectObject(planos).find(h => !cortado(h.point.x, h.point.z) && (st.capas.vecinos || dentro(LON0 + h.point.x / KX, LAT0 - h.point.z / KM))); return g ? carasFalla[g.faceIndex] : -1; }
const RUM = {N: "norte", NNE: "nor-noreste", NE: "noreste", ENE: "este-noreste", E: "este", ESE: "este-sureste", SE: "sureste", SSE: "sur-sureste", S: "sur", SSW: "sur-suroeste", SW: "suroeste", WSW: "oeste-suroeste", W: "oeste", WNW: "oeste-noroeste", NW: "noroeste", NNW: "nor-noroeste"};
function elegirFalla(k) {
  elegir(-1); const q = FA[k], f = $("#ficha"), [a, b] = q.prof, l = f.querySelector("a"); uF.uFalla.value = k; f.hidden = false; f.classList.add("fa"); document.body.classList.add("sel");
  f.querySelector("time").textContent = "Falla activa, SGC"; f.querySelector("h3").textContent = `Falla ${q.n}`;
  f.querySelector("p").textContent = `Baja hacia el ${RUM[q.hacia]} con una inclinación de ${q.buz[1] === 90 ? `más de ${nf(q.buz[0])}°` : `${nf(q.buz[0])} a ${nf(q.buz[1])}°`} y llega hasta ${a === b ? `unos ${nf(a, a % 1 ? 1 : 0)}` : `entre ${nf(a, a % 1 ? 1 : 0)} y ${nf(b, b % 1 ? 1 : 0)}`} km de profundidad.${q.cin ? ` Movimiento: ${q.cin.toLowerCase()}.` : ""}${q.cer ? ` Certeza: ${q.cer.toLowerCase()}.` : ""} Se dibuja con el valor medio, ${nf(mitad(q), mitad(q) % 1 ? 1 : 0)}°.`;
  l.hidden = false; l.href = SGC_FA; l.textContent = "Ver la fuente"; if (chico.matches) f.scrollIntoView({block: "nearest"}); pedir();
}
const SGC_FA = "https://www.arcgis.com/home/item.html?id=118aaa15eb6b4a4c9ec4cac92d3c572e";
const enLugar = s => (/^\d/.test(lugarEs(s)) ? "a " : "en ") + lugarEs(s);
const lugarEs = s => { if (!s) return "Tolima"; const m = s.match(/^(\d+)\s*km\s+([NSEW]+)\s+of\s+(.+)$/i); const r = {N: "norte", S: "sur", E: "este", W: "oeste", NE: "noreste", NW: "noroeste", SE: "sureste", SW: "suroeste", NNE: "nor-noreste", ENE: "este-noreste", ESE: "este-sureste", SSE: "sur-sureste", SSW: "sur-suroeste", WSW: "oeste-suroeste", WNW: "oeste-noroeste", NNW: "nor-noroeste"};
  return m ? `${m[1]} km al ${r[m[2].toUpperCase()] || m[2]} de ${m[3].replace(/, Colombia$/, "")}` : s.replace(/^near the /i, "").replace(/, Colombia$/, ""); };
function elegir(i) {
  eleg = i; uS.uEleg.value = i; uF.uFalla.value = -1; const f = $("#ficha"), q = Q[i]; f.classList.remove("fa"); f.querySelector("a").textContent = "Ver en el USGS"; f.hidden = !q; document.body.classList.toggle("sel", !!q); pedir(); if (!q) return;
  f.querySelector("time").textContent = `${fecha(q.t)}, ${hora(q.t)}`; f.querySelector("h3").textContent = `Magnitud ${nf(q.mag, 1)} · ${lugarEs(q.lugar)}`;
  const s = placaEn(q.lon, q.lat), dif = q.prof - s, cerca_ = Math.round(Math.abs(dif) / 5) * 5; let t = `Empezó a ${nf(q.prof)} km de profundidad, según el ${q.sgc ? "SGC" : "USGS"}.`;
  if (q.sgc && q.prof < .05) t += " Un valor de 0 km suele indicar un sismo muy superficial cuya profundidad no se pudo precisar.";
  else if (!q.sgc && [10, 33].includes(q.prof)) t += " El USGS suele poner ese valor cuando no puede calcular la profundidad.";
  else if (q.prof >= 60) t += cerca_ < 10 ? " Está junto al techo de la placa de Nazca (modelo Slab2)." : ` Está unos ${nf(cerca_)} km por ${dif < 0 ? "encima" : "debajo"} del techo de la placa de Nazca (modelo Slab2).`;
  if (q.sgc && q.usMag != null) t += ` El USGS le dio magnitud ${nf(q.usMag, 1)}.`;
  f.querySelector("p").textContent = t; const l = f.querySelector("a"); l.hidden = !q.us; if (q.us) l.href = `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(q.us)}`;
  if (chico.matches) f.scrollIntoView({block: "nearest"});
}
function saltar(d) { const g = Q.map((q, i) => i).filter(i => visible(Q[i])).sort((a, b) => Q[b].mag - Q[a].mag).slice(0, 20).sort((a, b) => a - b); if (!g.length) return;
  const k = g.indexOf(eleg); elegir(g[(k < 0 ? (d > 0 ? 0 : g.length - 1) : k + d + g.length) % g.length]); }

// ---------------------------------------------------------------- time
let jugando = null;
function jugar(t) { const dt = Math.min(100, t - (jugando.u || t)); jugando.u = t; st.t = Math.min(1, st.t + dt / 24000); uS.uBrillo.value = (T1 - T0) / 86400 * .035; ventana(); $("#tiempo").value = Math.round(st.t * 1000);
  if (t - (jugando.c || 0) > 120) { jugando.c = t; contar(); barras(); } if (st.t >= 1) parar(); pedir(); }
function parar() { jugando = null; uS.uBrillo.value = 0; $("#play").textContent = "▶ Ver en el tiempo"; barras(); aplicar(); }
$("#play").onclick = () => { if (jugando) return parar(); if (st.t >= .999) st.t = 0; jugando = {}; $("#play").textContent = "⏸ Pausa"; };
// the other order starts again from its own beginning if it was playing
$("#orden").onclick = () => { st.atras = !st.atras; if (jugando) st.t = 0; else st.t = 1; aplicar(); barras(); };
$("#tiempo").oninput = e => { if (jugando) parar(); st.t = e.target.value / 1000; aplicar(); barras(); };
function barras() {
  const c = $("#barras"), w = c.clientWidth, h = c.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const x = c.getContext("2d"); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h);
  const a0 = local(T0).getUTCFullYear(), a1 = local(T1).getUTCFullYear(), n = Array(a1 - a0 + 1).fill(0); for (const q of Q) if ((q.dentro || st.capas.vecinos) && q.mag >= st.min - 1e-3 && q.t <= T1) n[local(q.t).getUTCFullYear() - a0]++;
  const mx = Math.max(1, ...n), pos = a => (Date.UTC(a, 0, 1) / 1000 - T0) / (T1 - T0) * (w - 16) + 8, ya = local(tAct()).getUTCFullYear();
  n.forEach((v, i) => { const x0 = Math.max(8, pos(a0 + i)), x1 = Math.min(w - 8, pos(a0 + i + 1)); if (!v) return; x.fillStyle = (st.atras ? a0 + i >= ya : a0 + i <= ya) ? "#e9b04c" : "#3b4d5f"; const b = Math.max(2, v / mx * (h - 14)); x.fillRect(x0, h - b, Math.max(1, x1 - x0 - 1.5), b); });
  x.fillStyle = "#a3b1bf"; x.font = "11px 'IBM Plex Sans',system-ui"; x.fillText(`Sismos registrados por año (máximo ${mx})`, 8, 10);
  $("#anos").replaceChildren(...[0, .25, .5, .75, 1].map(k => el("span", {textContent: local(T0 + (T1 - T0) * k).getUTCFullYear()})));
}

// ---------------------------------------------------------------- guided tour: every number comes from the loaded data
function pasos() {
  const v = Q.filter(q => q.dentro), sg = v.filter(q => q.sgc).length, sup = v.filter(q => q.prof < 30), hon = v.filter(q => q.prof >= 70), may = [...v].sort((a, b) => b.mag - a.mag)[0], ult = v.at(-1);
  const igual = v.filter(q => q !== may && Math.abs(q.mag - may.mag) < .05);
  const pct = Math.round(sup.length / v.length * 100), a0 = local(T0).getUTCFullYear(), b = borde[0].map(([a, c]) => placaEn(a, c)), todo = () => { uS.uOn.value = [1, 1, 1, 1, 1]; };
  return [["Un bloque del Tolima", `Cada esfera es un sismo de magnitud ${nf(D.sis.mmin, 1)} o más, a la profundidad donde empezó. Hay ${nf(v.length)} dentro del departamento desde ${a0}; ${nf(sg)} los ubicó el Servicio Geológico Colombiano. El relieve está levantado para ver debajo, sin exagerar su altura.`, () => [tiro, {corte: 165, sube: 70}]],
    ["La mayoría son superficiales", `${nf(sup.length)} de ${nf(v.length)} (${pct} %) empezaron a menos de 30 km, dentro de la corteza. A igual magnitud, un sismo superficial se siente más fuerte cerca del epicentro.`, () => [{az: 150, alt: 30, dist: 640, m: [0, -8, 0]}, {corte: 165, sube: 70}, () => { uS.uOn.value = [1, 1, 0, 0, 0]; }]],
    ["La placa que se hunde", `La superficie verde es el techo de la placa de Nazca. Se hunde desde el Pacífico y desciende hacia el oriente: bajo el Tolima va de unos ${nf(Math.round(Math.min(...b) / 10) * 10)} a ${nf(Math.round(Math.max(...b) / 10) * 10)} km de profundidad. ${nf(hon.length)} sismos del departamento empezaron a 70 km o más.`, () => [{az: 170, alt: 12, dist: 700, m: [0, -98, 0]}, {corte: 165, sube: 40}, () => { uS.uOn.value = [0, 0, 0, 1, 1]; }]],
    ["Donde se encuentran las placas", R ? `La línea blanca bajo el Pacífico es la fosa donde la placa de Nazca entra bajo Suramérica, a unos ${nf(Math.round((-75.2322 - fosa(4.4389)) * KX / 10) * 10)} km al occidente de Ibagué. Vista desde el Tolima, la isla Malpelo, que va sobre esa placa, se acerca ${nf(R.mov.este / 10, 1)} cm por año según el GPS del SGC. Al norte están la placa del Caribe y el bloque de Panamá.` : "Cargando el relieve y los límites de las placas…", () => [{az: 172, alt: 17, dist: 1620, m: [-190, -75, 0]}, {corte: 165, sube: 0}, () => prestar({region: true, placa: true, nombres: true})], "placas"],
    ["Las fallas en profundidad", FA.length ? `Una falla no es solo la línea del mapa: es una superficie que baja inclinada por la corteza. El SGC publica la inclinación y la profundidad de sus fallas activas; aquí llegan a entre ${nf(Math.min(...FA.map(f => f.prof[1])))} y ${nf(Math.max(...FA.map(f => f.prof[1])))} km. Toque una para ver sus datos. Las demás solo tienen línea, porque el SGC no da su profundidad.` : "Cargando las fallas…", () => [{az: 160, alt: 17, dist: 560, m: [0, -6, 0]}, {corte: 165, sube: 50}, () => { uS.uOn.value = [1, 1, 0, 0, 0]; prestar({fallas: true, placa: false, region: false}); }]],
    ["El bloque cortado", "El corte cruza el centro del departamento, de occidente a oriente. Se ven con todo su color los sismos que están a menos de 30 km detrás del corte. Mueva los controles para cortar por otro lado.", () => [tiroCorte(0, 110), {corte: 0, rumbo: 110, sube: 0}, todo]],
    ["El mayor dentro del Tolima", `Magnitud ${nf(may.mag, 1)}, el ${fecha(may.t)}, ${enLugar(may.lugar)}.${igual.length ? ` Tuvo la misma magnitud el del ${igual.map(q => fecha(q.t)).join(" y el del ")}.` : ""}`, () => [{az: 200, alt: 12, dist: 620, m: [X(may.lon) * .6, -20, Z(may.lat) * .6]}, {corte: 165, sube: 60}, () => elegir(Q.indexOf(may))]],
    ["El más reciente", `Magnitud ${nf(ult.mag, 1)}, el ${fecha(ult.t)} a las ${hora(ult.t)}, ${enLugar(ult.lugar)}.`, () => [{az: 200, alt: 12, dist: 620, m: [X(ult.lon) * .6, -20, Z(ult.lat) * .6]}, {corte: 165, sube: 60}, () => elegir(Q.indexOf(ult))]]];
}
let REC = pasos();
function paso_a(k, mover = true) { paso_ = k; const [h, p, f, v_] = REC[k]; $("#cap h2").textContent = h; $("#cap p").textContent = p; $(".pasos span").textContent = `${k + 1} de ${REC.length}`; $("#cAnt").disabled = !k; $("#cSig").disabled = k === REC.length - 1;
  if (!mover) return; if (jugando) parar(); st.t = 1; uS.uOn.value = [1, 1, 1, 1, 1]; elegir(-1); prestar(); const [t, c, x] = f(); x?.(); st.vista = v_ || (c.corte < 164 ? "corte" : "3d"); ir(t, c); aplicar(); barras(); }

// ---------------------------------------------------------------- controls
CLASES.forEach(([a, b, c], k) => { const bt = el("button", {type: "button"}, Object.assign(el("i"), {style: `background:${c}`}), el("span", {textContent: b > 1000 ? `${a} km o más` : `${a} a ${b} km`}), el("span"));
  bt.onclick = () => { uS.uOn.value[k] = +!uS.uOn.value[k]; aplicar(); }; $("#lProf").append(bt); });
for (const m of [D.sis.mmin, 3, 4, 5]) { const b = el("button", {type: "button", className: "bt", textContent: `${nf(m, m % 1 ? 1 : 0)}+`}); b.dataset.m = m; b.onclick = () => { st.min = m; aplicar(); barras(); }; $("#lMag").append(b); }
$$("[data-v]").forEach(b => b.onclick = () => vista(b.dataset.v));
$$("[data-c]").forEach(b => b.onclick = () => { st.capas[b.dataset.c] = !st.capas[b.dataset.c]; if (prestado) delete prestado[b.dataset.c]; aplicar(); barras(); });
$("#sub1").oninput = e => { anim = null; st.sube = +e.target.value; aplicar(); };
$("#corte").oninput = e => { anim = null; st.corte = +e.target.value; aplicar(); };
$("#rumbo").oninput = e => { anim = null; st.rumbo = +e.target.value; if (st.corte > 164) st.corte = 0; aplicar(); };
$("#cAnt").onclick = () => paso_ && paso_a(paso_ - 1); $("#cSig").onclick = () => paso_ < REC.length - 1 && paso_a(paso_ + 1);
$("#qAnt").onclick = () => saltar(-1); $("#qSig").onclick = () => saltar(1);
$("#bInicio").onclick = () => { prestado = null; Object.assign(st, structuredClone(E0), {sube: st.sube, corte: st.corte}); paso_a(0); barras(); };
$("#bPleg").onclick = e => { const v = $("#izq").classList.toggle("pleg"); e.target.textContent = v ? "▾" : "▴"; e.target.setAttribute("aria-expanded", String(!v)); };
$("#bNotas").onclick = () => $("#notas").showModal(); $("#bPanel").onclick = e => { const a = $("#der").classList.toggle("ab"); e.target.setAttribute("aria-expanded", String(a)); };
lienzo.addEventListener("keydown", e => { const s = new T.Spherical().setFromVector3(cam.position.clone().sub(ctl.target)), g = .09;
  if (e.key === "ArrowLeft") s.theta -= g; else if (e.key === "ArrowRight") s.theta += g; else if (e.key === "ArrowUp") s.phi -= g; else if (e.key === "ArrowDown") s.phi += g; else if (e.key === "+" || e.key === "=") s.radius *= .9; else if (e.key === "-") s.radius *= 1.1; else if (e.key === "Home") return $("#bInicio").click(); else return;
  e.preventDefault(); anim = null; s.phi = Math.min(Math.max(s.phi, .02), ctl.maxPolarAngle); s.radius = Math.min(Math.max(s.radius, ctl.minDistance), ctl.maxDistance); cam.position.setFromSpherical(s).add(ctl.target); pedir(); });
addEventListener("resize", () => { barras(); pedir(); });
rend.domElement.addEventListener("webglcontextlost", e => { e.preventDefault(); $("#carga").hidden = false; $("#carga").textContent = "El dispositivo cerró la vista 3D. Recargue la página."; });

function textos() {
  $("#sub").textContent = `Magnitud ${nf(D.sis.mmin, 1)} o más, ${local(T0).getUTCFullYear()} a hoy. Datos del SGC y del USGS${enVivo ? "" : ` (copia del ${fecha(D.sis.hasta)})`}.`;
  const sg = Q.filter(q => q.sgc).length;
  $("#notasTxt").innerHTML = `<p>Todo está a escala real: el relieve y la profundidad usan la misma escala. Las esferas no: su tamaño muestra la magnitud.</p>
  <h3>Sismos</h3><p>Dentro y alrededor del Tolima hay ${nf(Q.length)} sismos de magnitud ${nf(D.sis.mmin, 1)} o más. ${nf(sg)} tienen la ubicación, la profundidad y la magnitud del <b>Servicio Geológico Colombiano</b> (red RSNC), tomadas del <a href="https://doi.org/10.31905/D808B830" target="_blank" rel="noopener">Boletín del International Seismological Centre</a>, que recibe el catálogo del SGC. El último de ese boletín es del ${fecha(D.sis.sgc_hasta)}, y los meses más recientes llegan incompletos. ${cargado ? `Los recientes vienen además del archivo público de sismos del SGC, que el equipo cargó por última vez el ${fecha(cargado / 1000)}.` : ""}</p>
  <p>Los otros ${nf(Q.length - sg)} vienen del <a href="https://earthquake.usgs.gov/earthquakes/search/" target="_blank" rel="noopener">catálogo del USGS</a>: los anteriores a 1993, los que faltan en los datos del SGC y los más recientes, que la página consulta al abrirse. Si un sismo está en los dos, se usa la ubicación del SGC.</p>
  <p>La cantidad por año no mide si hay más o menos actividad. Depende de cuántas estaciones había y de qué sismos se reportaron: el USGS casi solo registra aquí los de magnitud 4 o más. Las magnitudes mezclan escalas (ML, Mw, mb). Las fechas están en hora de Colombia.</p>
  <h3>Placa de Nazca</h3><p><a href="https://www.sciencebase.gov/catalog/item/5aa1b00ee4b0b1c392e86467" target="_blank" rel="noopener">Slab2, USGS</a> (Hayes y otros, 2018). Es un modelo, no una medición: aquí su profundidad puede variar unos ${nf(D.placa.error)} km. Las líneas van cada 20 km de profundidad.</p>
  <h3>Otras placas</h3><p>Límites: <a href="https://earthquake.usgs.gov/learn/plate-boundaries.kmz" target="_blank" rel="noopener">USGS, límites de placas</a>. La línea punteada es la falla del oriente andino, que separa el bloque Norandino, donde está el Tolima, del resto de Suramérica. Los colores suaves del terreno distinguen cada placa. Bajo Colombia, Slab2 solo tiene la placa de Nazca: la del Caribe se muestra solo en la superficie, porque no hay un modelo de su profundidad.</p>
  <p>Movimiento: <a href="https://www.arcgis.com/home/item.html?id=500d7b7424374a94810f09b8e272818b" target="_blank" rel="noopener">velocidades GPS GeoRED 2.1</a>, SGC. La flecha es la velocidad de Malpelo menos la de la estación VPIJ, en el Tolima.</p>
  <h3>Fallas y volcanes</h3><p>Fallas: <a href="https://www.arcgis.com/home/item.html?id=c0d2ef692cee48e6a4d80aff1f2befd9" target="_blank" rel="noopener">Mapa de fallas y estructuras geológicas asociadas de Colombia 2026</a>, SGC. Ese mapa no da la profundidad, así que se dibujan como líneas.</p><p>Fallas activas: <a href="${SGC_FA}" target="_blank" rel="noopener">base de datos de fallas activas 2026</a>, SGC. De esa base provienen la inclinación y la profundidad máxima de ${nf(FA.length)} trazos en el Tolima y sus alrededores. El SGC las da como rangos (por ejemplo, 45 a 60°, o más de 60°). Cada plano usa el valor medio, supone que la falla desciende en línea recta y se desvanece entre la profundidad menor y la mayor. En la realidad las fallas se curvan.${SOLO.length ? ` ${SOLO.join(", ")} se excluye porque sus datos no coinciden entre sí.` : ""}</p><p>Volcanes: SGC. El color del cono es el nivel de alerta copiado el ${D.volc ? fecha(Date.parse(D.volc.updated) / 1000) : "—"}; consulte el nivel actual en <a href="https://www.sgc.gov.co/volcanes" target="_blank" rel="noopener">sgc.gov.co/volcanes</a>.</p>
  <h3>Relieve y límite</h3><p>Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, suministrado por la Unión Europea y la ESA). Límite del departamento: DANE. Alrededores y fondo del mar: NOAA ETOPO1 y NASA SRTM, de Terrain Tiles en AWS.</p>
  <p>Esta página muestra sismos ya ocurridos. No permite predecir sismos ni es un sistema de alerta. La fuente oficial en Colombia es <a href="https://www.sgc.gov.co/sismos" target="_blank" rel="noopener">sgc.gov.co/sismos</a>.</p>`; }
hacerBolas(); textos(); medida(); cam.position.copy(posDe({...tiro, az: 180, dist: 900})); ctl.target.set(...tiro.m); aplicar(); barras(); paso_a(0); $("#carga").hidden = true; requestAnimationFrame(cuadro);
// surroundings and active faults come after the first picture; without them the block of Tolima still works
const refrescar = () => { REC = pasos(); paso_a(Math.min(paso_, REC.length - 1), false); textos(); aplicar(); };
opcional(traer(BASE + "activas.json").then(d => { hacerPlanos(d.f); SOLO = [...new Set(d.f.filter(f => f.az == null).map(f => f.n))]; refrescar(); }));
opcional(Promise.all([traer(BASE + "region.json"), traer(BASE + "region_alt.bin", "arrayBuffer"), new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("region")); i.src = BASE + "region.webp"; })])
  .then(([j, a, img]) => { hacerRegion({...j, alt: new Int16Array(a), img}); refrescar(); }));
// the latest earthquakes: SGC first, then USGS for what SGC does not have yet; without connection the saved copy stays
const alDia = () => { const id = Q[eleg]?.id; hacerBolas(); REC = pasos(); if (eleg >= 0) elegir(Q.findIndex(q => q.id === id)); paso_a(Math.min(paso_, REC.length - 1), false); textos(); aplicar(); barras(); };
delSgc().catch(e => console.warn("SGC:", e)).then(recientes).catch(e => console.warn("USGS en vivo:", e)).then(alDia);
window.Sismos3D = {st, elegirFalla, buscarFalla, get FA() { return FA; }, get R() { return R; }, rend, cam, buscar, pantalla, paso_a, vista, elegir, dibujar, get Q() { return Q; }, fin: () => { if (anim) avanzar(anim.t0 + anim.ms); }};
