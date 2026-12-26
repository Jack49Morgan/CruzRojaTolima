/* ⛏ Geología del Tolima en el Visor de lluvia 3D (Jack 2026-12-26): el mapa geológico del SGC sobre el relieve y un corte que abre el terreno.
   Datos: data/geologia (tools/geologia.py). Todo lo que se ve en la superficie es del SGC. Lo de abajo NO está medido en el Tolima con el detalle
   de este mapa: se dibuja como interpretación, con rayas, y donde no hay con qué deducirlo queda gris con «?».
     franja de arriba   la unidad que dibujó el SGC en la superficie
     cubierta           con el espesor promedio publicado, si existe; debajo, la roca que sale a los dos lados del depósito, si es la misma
     rocas en capas     se prolongan hacia abajo con la inclinación medida más cercana (≤ 8 km, sin una falla ni el eje de un pliegue en
                        medio, misma clase de roca). Si así una roca más joven quedara debajo de una más vieja, se deja «?»
     rocas macizas      se suponen iguales hacia abajo
     fallas             con la inclinación de la base de fallas activas del SGC, o verticales y a trazos si no la publica
   Geologia.cargar() · Geologia.en(lo, la) → unidad en un punto · Geologia.crear(V) → la herramienta del visor (V: lo que presta visor-lluvia.js) */
"use strict";
const Geologia = (() => {
const RAD = Math.PI / 180, DIR = "data/geologia/", VER = "1", KY = 110574, LEJOS = 8000, EXT = 8000;
let D = null, P = null;
const J = n => fetch(`${DIR}${n}.json?v=${VER}`).then(r => { if (!r.ok) throw new Error(`geología ${n}: ${r.status}`); return r.json(); });
const enAnillo = (x, y, r) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; };
function cargar(){ return P ||= Promise.all(["mapa", "lineas", "medidas", "unidades"].map(J)).then(([mapa, lineas, med, uni]) => {
  const polis = mapa.features.flatMap(f => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).map(p => { let a = 999, b = 999, c = -999, d = -999; for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return {k:f.properties.c, p, a, b, c, d}; }));
  const fallas = lineas.features.filter(f => f.properties.t === "f").flatMap(f => (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates).map(l => ({l, p:f.properties})));
  const pliegues = lineas.features.filter(f => f.properties.t !== "f").flatMap(f => f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates);
  return D = {pliegues, mapa, lineas, med, uni, polis, fallas}; }).catch(e => { P = null; throw e; }); }
const cod = (lo, la) => { for (const q of D.polis) if (lo >= q.a && lo <= q.c && la >= q.b && la <= q.d && enAnillo(lo, la, q.p[0]) && !q.p.slice(1).some(h => enAnillo(lo, la, h))) return q.k; return null; };
function en(lo, la){ const k = D && cod(lo, la); if (k == null || !D.uni.u[k]) return null; const u = D.uni.u[k], g = D.uni.grupos[u.g]; return {...u, k, color:u.c, grupo:g?.n || "", c:g?.c || "", m:g?.m || "", media:D.uni.media}; }

// ---------- el corte: qué hay en cada punto (s metros a lo largo, z altura) ----------
const FAM = {sed:"c", vsd:"c", met:"f"}, ORDEN = Object.fromEntries("Ngm Ngh Pgg KPgg K1 K2 Jsv Trp Trl Di Pza".split(" ").map((k, i) => [k, i])), cruza = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
const metros = (a, b) => { const kx = 111320 * Math.cos((a[1] + b[1]) / 2 * RAD), x = (b[0] - a[0]) * kx, y = (b[1] - a[1]) * KY; return {x, y, l:Math.hypot(x, y), az:Math.atan2(x, y) / RAD}; };
// inclinación que se ve en el corte: positiva si la capa baja hacia el final de la línea
const aparente = (grados, hacia, az) => Math.atan(Math.tan(Math.min(grados, 89) * RAD) * Math.cos((hacia - az) * RAD)) / RAD;
async function seccion(a, b, alto){
  const v = metros(a, b), n = Math.min(900, Math.max(240, Math.round((v.l + 2 * EXT) / 40))), paso = (v.l + 2 * EXT) / n, en_ = s => [a[0] + (b[0] - a[0]) * s / v.l, a[1] + (b[1] - a[1]) * s / v.l];
  const S = {a, b, L:v.l, az:v.az, n:n + 1, paso, s0:-EXT, u:[], h:new Float32Array(n + 1), inc:[], fallas:[]}, pts = Array.from({length:n + 1}, (_, i) => en_(-EXT + i * paso));
  const alt = await Promise.all(pts.map(p => alto(p[1], p[0])));
  for (let i = 0; i <= n; i++) { S.h[i] = alt[i] ?? (i ? S.h[i - 1] : 0); S.u[i] = cod(...pts[i]); }
  // roca debajo de cada depósito: solo si a los dos lados, sobre la línea, sale la misma
  const cub = k => ["dep", "vol", "nada"].includes(D.uni.u[k]?.g); S.r = S.u.slice(); for (let i = 0; i <= n; i++) if (cub(S.u[i])) { let j = i; while (j <= n && cub(S.u[j])) j++; const x = i ? S.r[i - 1] : null, y = j <= n ? S.u[j] : null, v = x && x === y ? x : null; for (; i < j; i++) S.r[i] = v; i--; }
  // fallas que cruza la línea
  const A = pts[0], B = pts[n], caja = [Math.min(A[0], B[0]) - .06, Math.min(A[1], B[1]) - .06, Math.max(A[0], B[0]) + .06, Math.max(A[1], B[1]) + .06], cerca = [];
  for (const f of D.fallas) for (let i = 1; i < f.l.length; i++) { const p = f.l[i - 1], q = f.l[i]; if (Math.max(p[0], q[0]) < caja[0] || Math.min(p[0], q[0]) > caja[2] || Math.max(p[1], q[1]) < caja[1] || Math.min(p[1], q[1]) > caja[3]) continue; cerca.push([p, q]);
    if (!cruza(A, B, p, q)) continue; const dx = B[0] - A[0], dy = B[1] - A[1], ex = q[0] - p[0], ey = q[1] - p[1], t = ((p[0] - A[0]) * ey - (p[1] - A[1]) * ex) / (dx * ey - dy * ex), s = -EXT + t * (v.l + 2 * EXT);
    let m = 0, nota = ""; if (f.p.b) { const g = (f.p.b[0] + f.p.b[1]) / 2, ap = aparente(g, f.p.h, v.az); if (Math.abs(ap) >= 20) { m = 1 / Math.tan(ap * RAD); nota = "sgc"; } }
    S.fallas.push({s, m, nota, p:f.p, h:S.h[Math.round((s + EXT) / paso)] || 0}); }
  S.fallas.sort((x, y) => x.s - y.s); S.ejes = [];   // y los ejes de los pliegues: a cada lado las capas bajan hacia otra parte
  for (const l of D.pliegues) for (let i = 1; i < l.length; i++) { const p = l[i - 1], q = l[i]; if (Math.max(p[0], q[0]) < caja[0] || Math.min(p[0], q[0]) > caja[2] || Math.max(p[1], q[1]) < caja[1] || Math.min(p[1], q[1]) > caja[3]) continue; cerca.push([p, q]);
    if (cruza(A, B, p, q)) { const dx = B[0] - A[0], dy = B[1] - A[1], ex = q[0] - p[0], ey = q[1] - p[1]; S.ejes.push(-EXT + ((p[0] - A[0]) * ey - (p[1] - A[1]) * ex) / (dx * ey - dy * ex) * (v.l + 2 * EXT)); } }
  // inclinación medida más cercana a cada tramo
  const cada = Math.max(1, Math.round(150 / paso)); for (let i = 0; i <= n; i++) { if (i % cada) { S.inc[i] = S.inc[i - 1] && S.r[i] === S.r[i - 1] ? S.inc[i - 1] : medida(i); } else S.inc[i] = medida(i); }
  function medida(i){ const fa = FAM[D.uni.u[S.r[i]]?.g]; if (!fa) return null; const c = [];
    for (const q of D.med) { if ((q[4] === "f") !== (fa === "f")) continue; const d = metros(pts[i], q).l; if (d < LEJOS) c.push([d, q]); } c.sort((x, y) => x[0] - y[0]);
    for (const [d, q] of c.slice(0, 4)) if (!cerca.some(([p, r]) => cruza(pts[i], q, p, r))) return {d, q, ap:aparente(q[3], q[2], v.az)}; return null; }
  S.i = s => Math.max(0, Math.min(n, Math.round((s + EXT) / paso))); S.alt = s => { const f = Math.max(0, Math.min(n - 1e-6, (s + EXT) / paso)), k = Math.floor(f); return S.h[k] + (S.h[k + 1] - S.h[k]) * (f - k); };
  return S; }
// → [símbolo, por qué]: s superficie · e espesor publicado · p prolongada · m maciza · x no se sabe
function que(S, s, z, franja){ const i = S.i(s), k0 = S.u[i], u0 = D.uni.u[k0], d = S.alt(s) - z; if (!u0) return [null, "x"]; if (d < 0) return [k0, "s"]; if (d <= franja) return [k0, u0.cap && d > u0.cap ? "x" : "s"];
  if (u0.cap && d <= u0.cap) return [k0, "e"]; const k = S.r[i], u = D.uni.u[k]; if (!u) return [k0, "x"];
  for (const f of S.fallas) if (f.m && (s - f.s) * (s - f.s - f.m * (f.h - z)) < 0) return [k0, "x"];   // una falla inclinada pasó: es el otro bloque
  if (u.g === "ign") return [k, "m"];
  const q = S.inc[i]; if (!q || Math.abs(q.ap) < 1) return [k0, "x"]; const t = Math.tan(Math.abs(q.ap) * RAD), sg = -Math.sign(q.ap), ps = S.paso;   // se sube por la capa hasta que sale a la superficie
  let x = s, y = z, f0 = d; for (let j = 0; j < EXT / ps; j++) { const x1 = x + sg * ps, y1 = y + t * ps; if (x1 < -EXT || x1 > S.L + EXT) break; const f1 = S.alt(x1) - y1, c = f1 <= 0 ? f0 / (f0 - f1) : 1, xs = x + sg * ps * c, ys = y + t * ps * c;
    for (const f of S.fallas) if ((x - f.s - f.m * (f.h - y)) * (xs - f.s - f.m * (f.h - ys)) < 0) return [k0, "x"];
    for (const e of S.ejes) if ((x - e) * (xs - e) < 0) return [k0, "x"];
    if (f1 <= 0) { const v = S.r[S.i(xs)], w = D.uni.u[v]; return w && FAM[w.g] === FAM[u.g] && !(ORDEN[v] < ORDEN[k]) ? [v, "p"] : [k0, "x"]; } x = x1; y = y1; f0 = f1; }
  return [k0, "x"]; }

// ---------- dibujo del corte en un lienzo: el mismo para la pared en 3D y para el panel ----------
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function pinta(S, W, H, z0, z1, franja, letra){
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), q = W > 800 ? 3 : 1, nx = Math.ceil(W / q), nz = Math.ceil(H / q), im = g.createImageData(W, H), d = im.data, R = new Array(nx * nz), col = {};
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) R[j * nx + i] = que(S, (i + .5) * q / W * S.L, z1 - (j + .5) * q / H * (z1 - z0), franja);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [k, w] = R[(y / q | 0) * nx + (x / q | 0)], o = (y * W + x) * 4; let v = col[k] ||= rgb(D.uni.u[k]?.c || "#cccccc").map(e => Math.round(e * .93)), f = 0;
    if (w === "x") v = [203, 208, 211]; else if (w === "p" || w === "m") f = (x + y) % 9 < 2 ? .32 : 0;
    d[o] = v[0] + (255 - v[0]) * f; d[o + 1] = v[1] + (255 - v[1]) * f; d[o + 2] = v[2] + (255 - v[2]) * f; d[o + 3] = 255; }
  // contactos entre unidades
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = R[j * nx + i], b = i + 1 < nx && R[j * nx + i + 1], e = j + 1 < nz && R[(j + 1) * nx + i], X = r => r[1] === "x" ? "?" : r[0];
    if ((b && X(a) !== X(b)) || (e && X(a) !== X(e))) for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) if ((b && X(a) !== X(b) && x === q - 1) || (e && X(a) !== X(e) && y === q - 1)) { const o = ((j * q + y) * W + i * q + x) * 4; if (j * q + y < H && i * q + x < W) { d[o] = 60; d[o + 1] = 55; d[o + 2] = 50; } } }
  g.putImageData(im, 0, 0); const X = s => s / S.L * W, Y = z => (z1 - z) / (z1 - z0) * H;
  g.textAlign = "center"; g.textBaseline = "middle"; g.font = `600 ${letra}px "IBM Plex Sans",system-ui,sans-serif`; g.fillStyle = "#8b9499"; const sep = letra * 7;
  for (let y = sep / 2, r = 0; y < H; y += sep * .6, r++) for (let x = sep / 2 + (r % 2) * sep / 2; x < W; x += sep) { const e = R[Math.min(nz - 1, y / q | 0) * nx + Math.min(nx - 1, x / q | 0)]; if (e[1] === "x" && S.alt(x / W * S.L) - (z1 - y / H * (z1 - z0)) > franja * 1.6) g.fillText("?", x, y); }
  for (const f of S.fallas) { if (f.s < 0 || f.s > S.L) continue; const y0 = Y(f.h); g.setLineDash(f.nota ? [] : [letra * .7, letra * .45]); for (const [w, k] of [[letra / 3.2, "#fff"], [letra / 6, "#b00020"]]) { g.lineWidth = w; g.strokeStyle = k; g.beginPath(); g.moveTo(X(f.s), y0); g.lineTo(X(f.s + f.m * (f.h - z0)), H); g.stroke(); } } g.setLineDash([]);
  return {c, R, nx, nz, q, X, Y}; }
const tramos = S => { const T = []; const a = S.i(0), b = S.i(S.L); for (let i = a, j = a; i <= b + 1; i++) if (i > b || S.u[i] !== S.u[j]) { T.push({k:S.u[j], a:Math.max(0, -EXT + j * S.paso), b:Math.min(S.L, -EXT + i * S.paso)}); j = i; } return T; };
// tramos donde las capas bajan hacia el mismo lado que la ladera y con menos inclinación que ella: pueden resbalar sobre una capa débil
const favor = S => { const T = [], w = Math.max(1, Math.round(120 / S.paso)); let o = null; for (let i = S.i(0); i <= S.i(S.L); i++) { const q = S.inc[i], p = Math.atan((S.h[Math.max(0, i - w)] - S.h[Math.min(S.n - 1, i + w)]) / (S.paso * 2 * w)) / RAD, si = q && q.ap * p > 0 && Math.abs(q.ap) >= 8 && Math.abs(q.ap) < Math.abs(p) && Math.abs(p) > 12;
  if (si) { o ||= [-EXT + i * S.paso, 0]; o[1] = -EXT + i * S.paso; } else if (o) { if (o[1] - o[0] > 60) T.push(o); o = null; } } if (o) T.push(o); return T.map(([a, b]) => [Math.max(0, a), Math.min(S.L, b)]); };

// ---------- textos ----------
const COMP = {mucho:["#a11222", "muchos más que el promedio"], mas:["#d9730d", "más que el promedio"], igual:["#b9a13a", "cerca del promedio"], menos:["#4b8f6b", "menos que el promedio"], "":["#9aa5a8", "muy pocos datos para decirlo"]};
const FUENTE = `<a href="https://srvags.sgc.gov.co/arcgis/rest/services/Geologia/Geologia_Por_Departamentos/MapServer" target="_blank" rel="noopener">Servicio Geológico Colombiano, mapa geológico del departamento del Tolima</a>`;
let modo = "roca";
const uno = v => v.toLocaleString("es-CO", {maximumFractionDigits:1});
const ficha = (u, corta) => `${u.g === "nada" ? `<p>${u.r}</p>` : `<p class="sub">${u.grupo || D.uni.grupos[u.g].n}${u.e ? ` · ${u.e}` : ""} · ${u.k ?? ""}</p><p>${u.r}</p>${corta ? "" : `<p>${D.uni.grupos[u.g].c}</p>`}<p><b>Movimientos en masa.</b> ${D.uni.grupos[u.g].m}</p>
  <p><i class="geo-pt" style="background:${COMP[u.v][0]}"></i><b>${uno(u.d)} deslizamientos por cada 100 km²</b> (${u.mm} registrados): ${COMP[u.v][1]}${u.v ? `, que es ${uno(D.uni.media)}` : ""}.</p>${u.esp ? `<p><b>Espesor publicado:</b> ${u.esp}.</p>` : `<p class="sub">No se encontró un espesor publicado.</p>`}`}`;
const INFO = `<p>Qué roca o depósito hay en la superficie, según el mapa geológico del departamento del Tolima del Servicio Geológico Colombiano (SGC), con sus fallas y pliegues. <b>Toque el mapa</b> para ver qué es y cómo se comporta.</p>
  <p><b>⛏ Cortar el relieve</b> abre el terreno donde usted toque y muestra la geología por dentro. Lo que está abajo es una <b>interpretación</b>, no una medición: el SGC publica el mapa de la superficie, y las capas se prolongan con las inclinaciones medidas en campo que trae ese mapa. Donde no hay datos queda gris con «?».</p>
  <p><b>Deslizamientos.</b> Se cuentan los sitios del inventario y del catálogo SIMMA del SGC que caen en cada unidad. Los registros se concentran en las vías y en las zonas estudiadas: pocos registros no quiere decir que una ladera sea segura.</p>
  <p>Es un mapa regional. No sirve para decidir sobre un lote, una casa o una vía: eso necesita un estudio en el sitio.</p><p>Fuente: ${FUENTE}. Colores del SGC. Espesores: POMCA de Cortolima y memorias del SGC, citados en cada unidad.</p>`;
const leyenda = () => `<div class="seg geo-m"><button type="button" data-gq="roca" aria-pressed="${modo === "roca"}">Tipo de roca</button><button type="button" data-gq="mm" aria-pressed="${modo === "mm"}">Deslizamientos</button></div>` + (modo === "mm" ? `<div class="ley">${["mucho", "mas", "igual", "menos", ""].map(k => `<span><i style="background:${COMP[k][0]}"></i>${COMP[k][1]}</span>`).join("")}</div><div>Deslizamientos registrados por el SGC por cada 100 km² de cada roca</div>`
  : `<div class="ley"><span><i style="background:#c5b2d6"></i>metamórficas</span><span><i style="background:#edc5c2"></i>ígneas</span><span><i style="background:#ffee00"></i>sedimentarias</span><span><i style="background:#d4d4d4"></i>depósitos sueltos</span><span><i style="background:#fce9dc"></i>volcánicas</span><span><i class="geo-fl"></i>falla</span></div><div>Hay más tonos: toque el mapa para ver cada unidad</div>`);

// ---------- la herramienta ----------
const VS = `precision highp float; uniform mat4 u_m; attribute vec3 a; attribute vec2 t; varying vec2 v; void main(){ v = t; gl_Position = u_m * vec4(a, 1.); }`;
const FS = `precision mediump float; varying vec2 v; uniform sampler2D u_t; uniform float u_l; void main(){ if (!gl_FrontFacing) discard; vec4 c = u_l > 0. ? texture2D(u_t, v) : vec4(.36, .39, .42, 1.); gl_FragColor = vec4(c.rgb * abs(u_l), 1.); }`;
function crear(V){
  const {m, S:VS_, esc, num} = V, R = {abierto:false, pide:false, corte:null, prof:1500, sel:null, mal:""}; let K = null, mk = [], turno = 0, sucio = true, capas = false, puesto = false, tex = true;
  const quieto = matchMedia("(prefers-reduced-motion:reduce)").matches, d3 = () => VS_.d3 && !!m.terrain;
  const est = document.createElement("style"); est.textContent = `.geo-ab{width:26px;height:26px;border-radius:50%;background:#b00020;color:#fff;border:2.5px solid #fff;box-shadow:0 2px 6px #0007;font:700 13px/21px var(--sans);text-align:center;cursor:grab}
.geo-pt{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px}.ley i.geo-fl{height:3px;border:0;background:#b00020;align-self:center}#izq .geo-m{margin:4px 0 6px}#izq .geo-m button{padding:5px 4px;font-size:12.5px}
.geo-g{position:relative;margin:8px 0 2px}.geo-g canvas{display:block;width:100%;border:1px solid var(--line);border-radius:6px;cursor:pointer}.geo-g svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}.geo-c{display:grid;grid-template-columns:84px 1fr 58px;gap:7px 8px;align-items:center;margin:10px 0}.geo-c input{width:100%;margin:0;accent-color:var(--navy)}.geo-c output{font-size:12.5px;text-align:right;font-variant-numeric:tabular-nums}
.geo-k{display:flex;flex-wrap:wrap;gap:3px 12px;font-size:12.5px;color:var(--fg)}.geo-k span{display:inline-flex;gap:5px;align-items:center}.geo-k i{width:18px;height:12px;border:1px solid #0003;border-radius:3px;flex:none}.geo-u{border-top:1px solid var(--line)}.geo-u summary{cursor:pointer;padding:8px 0;display:flex;gap:8px;align-items:center;font-weight:600}.geo-u summary i{width:20px;height:14px;border:1px solid #0004;border-radius:3px;flex:none}.geo-u summary small{margin-left:auto;font-weight:400;color:var(--muted);display:inline-flex;align-items:center;white-space:nowrap}.geo-u summary::-webkit-details-marker{display:none}.geo-bt{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.geo-bt .b{padding:7px 10px;font-size:13px}.geo-ej select{width:100%;padding:7px 8px}`;
  document.head.append(est);
  const bt = document.createElement("button"); bt.type = "button"; bt.className = "b"; bt.id = "geocorte"; bt.setAttribute("aria-pressed", "false"); bt.title = "Abrir el terreno y ver la geología por dentro"; bt.textContent = "⛏ Cortar el relieve"; document.querySelector(".flota").append(bt); bt.onclick = () => R.abierto ? cerrar() : abrir();
  const pon = () => { bt.setAttribute("aria-pressed", R.abierto); bt.textContent = R.pide ? "⛏ Toque el mapa…" : R.abierto ? "⛏ Cerrar el corte" : "⛏ Cortar el relieve"; m.getCanvas().style.cursor = R.pide ? "crosshair" : ""; };

  // capas del mapa
  async function mapa(){ await cargar(); if (capas) return; capas = true; const antes = m.getStyle().layers.find(l => l.id.startsWith("i-")).id, nada = {visibility:"none"}, C = D.uni.u;
    m.addSource("geo", {type:"geojson", data:D.mapa, tolerance:.2, attribution:"Geología: SGC"}); m.addSource("geo-l", {type:"geojson", data:D.lineas, tolerance:.2});
    m.addLayer({id:"geo-f", type:"fill", source:"geo", layout:nada, paint:{"fill-color":"#ccc", "fill-opacity":.72, "fill-antialias":false}}, antes); m.addLayer({id:"geo-b", type:"line", source:"geo", minzoom:8.5, layout:nada, paint:{"line-color":"#4a4238", "line-width":.7, "line-opacity":.6}}, antes);
    m.addLayer({id:"geo-p", type:"line", source:"geo-l", filter:["!=", ["get", "t"], "f"], minzoom:9, layout:nada, paint:{"line-color":"#224a8a", "line-width":1.4}}, antes);
    m.addLayer({id:"geo-fa", type:"line", source:"geo-l", filter:["==", ["get", "t"], "f"], layout:{...nada, "line-cap":"round"}, paint:{"line-color":"#b00020", "line-width":["interpolate", ["linear"], ["zoom"], 7, 1, 12, 2.4], "line-opacity":["match", ["get", "k"], "d", 1, "v", 1, .6]}}, antes); color(); }
  function color(){ if (capas) m.setPaintProperty("geo-f", "fill-color", ["match", ["get", "c"], ...Object.entries(D.uni.u).flatMap(([k, u]) => [k, modo === "mm" ? COMP[u.v][0] : u.c]), "#ccc"]); }
  const capa = () => V.on.geol;
  async function ver(){ const v = capa(); if (v) try { await mapa(); } catch (e) { console.warn(e); V.dice("No se pudo leer el mapa geológico. Intente de nuevo."); return; } if (capas) for (const k of ["geo-f", "geo-b", "geo-p", "geo-fa"]) m.setLayoutProperty(k, "visibility", capa() ? "visible" : "none"); }
  const lista = document.querySelector("#capas"); lista.addEventListener("change", e => { if (e.target.dataset.c === "geol") setTimeout(ver); });
  lista.addEventListener("click", e => { const b = e.target.closest("[data-gq]"); if (!b) return; modo = b.dataset.gq; color(); V.panel(); });

  // borra del terreno el hueco del corte, igual que SimMapa quita los alrededores
  const MC = maplibregl.MercatorCoordinate, xy = p => { const c = MC.fromLngLat(p); return [c.x, c.y]; };
  function poner3d(){ if (puesto) return; puesto = true; const Pn = m.painter, pinta0 = Pn.renderLayer.bind(Pn), gl = m.painter.context.gl; let pr = null;
    Pn.renderLayer = (p, f, l, co, ...r) => { if (l.id !== "geo-borra") return pinta0(p, f, l, co, ...r); if (!K || !d3()) return; Pn.setCustomLayerDefaults(); pr ||= borra(gl); pr(co[0].canonical); Pn.context.setDirty(); Pn.setBaseState(); Pn.currentStencilSource = undefined; };
    const L = m.getStyle().layers, k = L.findIndex(l => l.id === "marca"), s = L.slice(k + 1).find(l => l.type === "symbol" || l.type === "circle" || l.type === "custom");
    m.addLayer({id:"geo-borra", type:"background", layout:{visibility:"none"}}, s?.id); m.addLayer(pared, L[0].id); }
  const sh = (gl, v, f) => { const p = gl.createProgram(); for (const [t, x] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); } gl.linkProgram(p); return p; };
  function borra(gl){ const p = sh(gl, "precision highp float; attribute vec2 a; void main(){ gl_Position = vec4(a.x * 2. - 1., 1. - a.y * 2., 0., 1.); }", "void main(){ gl_FragColor = vec4(0.); }"), a = gl.getAttribLocation(p, "a"), b = gl.createBuffer();
    return ({z, x, y}) => { const k = 2 ** z, q = K.q.map(xy).map(([u, v]) => [u * k - x, v * k - y]); if (q.every(e => e[0] < 0) || q.every(e => e[0] > 1) || q.every(e => e[1] < 0) || q.every(e => e[1] > 1)) return;
      gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...q[0], ...q[1], ...q[3], ...q[2]]), gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      for (const e of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(e); gl.colorMask(true, true, true, true); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disableVertexAttribArray(a); }; }
  const pared = {id:"geo-pared", type:"custom", renderingMode:"3d",
    onAdd(_, gl){ const p = this.p = sh(gl, VS, FS); this.u = Object.fromEntries(["u_m", "u_t", "u_l"].map(k => [k, gl.getUniformLocation(p, k)])); this.a = gl.getAttribLocation(p, "a"); this.t = gl.getAttribLocation(p, "t"); this.b = gl.createBuffer(); this.T = []; let zz = -1; m.on("zoom", () => { const z = Math.round(m.getZoom()); if (z !== zz) { zz = z; sucio = true; } }); m.on("sourcedata", e => { if (e.sourceId === "dem") sucio = true; }); },
    render(gl, o){ if (!K || !d3()) return; const O = K.O, U = K.U;
      if (tex) { tex = false; K.w.forEach((w, i) => { this.T[i] ||= gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.T[i]); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, w.c); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }); }
      if (sucio) { sucio = false; const v = [], z = Math.max(6, Math.min(13, Math.round(m.getZoom()))); this.n = K.w.map(w => { const i0 = v.length / 5, N = 200, S = w.S; let a = null;
          for (let i = 0; i <= N; i++) { const f = i / N, lo = S.a[0] + (S.b[0] - S.a[0]) * f, la = S.a[1] + (S.b[1] - S.a[1]) * f, [x, y] = xy([lo, la]), h = m.terrain.getElevationForLngLatZoom(new maplibregl.LngLat(lo, la), z) || S.alt(S.L * f), b = {x:x - O[0], y:y - O[1], h, f, si:S.u[S.i(S.L * f)] != null};
            if (a?.si && b.si) { const P_ = (q, e) => v.push(q.x, q.y, e, q.f, (K.z1 - e) / (K.z1 - K.z0)); P_(a, a.h); P_(a, K.z0); P_(b, b.h); P_(b, b.h); P_(a, K.z0); P_(b, K.z0); } a = b; } return [i0, v.length / 5 - i0]; });
        const i0 = v.length / 5; for (const k of [0, 2, 1, 0, 3, 2]) { const [x, y] = xy(K.q[k]); v.push(x - O[0], y - O[1], K.z0, 0, 0); } this.n.push([i0, 6]); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); }
      const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i] * (i > 7 ? U : 1); for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
      gl.useProgram(this.p); gl.uniformMatrix4fv(this.u.u_m, false, W); gl.uniform1i(this.u.u_t, 0); gl.activeTexture(gl.TEXTURE0); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.enableVertexAttribArray(this.a); gl.enableVertexAttribArray(this.t); gl.vertexAttribPointer(this.a, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(this.t, 2, gl.FLOAT, false, 20, 12);
      this.n.forEach(([i, n], k) => { gl.uniform1f(this.u.u_l, k < 4 ? [1, .84, .92, .84][k] : -1); if (k < 4) gl.bindTexture(gl.TEXTURE_2D, this.T[k]); gl.drawArrays(gl.TRIANGLES, i, n); }); gl.disableVertexAttribArray(this.a); gl.disableVertexAttribArray(this.t); gl.enable(gl.BLEND); }};
  // los nombres del mapa topográfico no flotan sobre el hueco
  let letr = ""; function letras(){ const q = K && d3() && VS_.cut ? K.q : null, k = JSON.stringify(q); if (k === letr) return; letr = k; if (!VS_.cut) return; for (const [id, , b] of V.letras()) m.setFilter(id, q ? ["all", b, ["!", ["within", {type:"Polygon", coordinates:[[...q, q[0]]]}]]] : b, {validate:false}); }
  function refresca(){ sucio = true; letras(); SimMapa.tajo?.(K && d3() ? K.q : null); if (m.getLayer("geo-borra")) m.setLayoutProperty("geo-borra", "visibility", K && d3() ? "visible" : "none"); const t = m.terrain?.tileManager; t?.freeRtt?.(); m.triggerRepaint(); }

  // ---------- armar el corte ----------
  const mueve = (p, dx, dy) => [p[0] + dx / (111320 * Math.cos(p[1] * RAD)), p[1] + dy / KY];
  const linea = () => { const {c, L, az} = R.corte, s = Math.sin(az * RAD) * L / 2, k = Math.cos(az * RAD) * L / 2; return [mueve(c, -s, -k), mueve(c, s, k)]; };
  const franja = () => Math.max(40, R.prof * .09);
  async function armar(vuela){ if (!R.corte) return; const yo = ++turno, {az, L} = R.corte, [a, b] = linea(), ancho = Math.max(L * .3, R.prof * 2), n = (az + 90) * RAD, q = [a, b, mueve(b, Math.sin(n) * ancho, Math.cos(n) * ancho), mueve(a, Math.sin(n) * ancho, Math.cos(n) * ancho)], alto = (la, lo) => Relieve.altura(la, lo, L > 14000 ? 11 : 12).catch(() => null);
    try { await cargar(); const E = await Promise.all([[a, b], [q[1], q[2]], [q[2], q[3]], [q[3], q[0]]].map(e => seccion(...e, alto))); if (yo !== turno || !R.abierto) return;
      let mn = 1e9, mx = -1e9; for (const S of E) for (let i = S.i(0); i <= S.i(S.L); i++) { mn = Math.min(mn, S.h[i]); mx = Math.max(mx, S.h[i]); } const z0 = mn - R.prof, z1 = mx + 60, max = Math.min(2048, m.painter.context.gl.getParameter(3379));
      const w = E.map((S, k) => { const W = k ? 900 : max, H = Math.max(90, Math.round(W * (z1 - z0) / S.L)), p = pinta(S, W, Math.min(1400, H), z0, z1, franja(), k ? 26 : 40); if (!k) rotulos(p, S, 48); return {S, c:p.c}; });
      const O = xy(a); K = {q, w, z0, z1, O, U:MC.fromLngLat(a).meterInMercatorCoordinateUnits(), S:E[0]}; R.mal = E[0].u.slice(E[0].i(0), E[0].i(E[0].L)).some(k => k != null) ? "" : "Este corte queda fuera del Tolima: el mapa es solo del departamento."; tex = true; poner3d(); refresca(); marcas(a, b); if (vuela) volar(); V.lado(true); }
    catch (e) { console.warn("Geología", e); if (yo === turno) { R.mal = "No se pudo armar el corte. Intente de nuevo."; V.lado(true); } } }
  // nombres sobre la pared, debajo de la franja de la superficie
  function rotulos(p, S, letra){ const g = p.c.getContext("2d"); g.font = `600 ${letra}px "IBM Plex Sans",system-ui,sans-serif`; g.textAlign = "center"; g.textBaseline = "top"; g.lineJoin = "round"; for (const t of tramos(S)) { const u = D.uni.u[t.k]; if (!u) continue; const an = p.X(t.b) - p.X(t.a), x = p.X((t.a + t.b) / 2); let n = u.n; if (g.measureText(n).width > an - 10) n = t.k; if (!n || g.measureText(n).width > an - 6) continue;
      const y = p.Y(S.alt((t.a + t.b) / 2) - franja()) + letra * .5; g.lineWidth = letra / 4; g.strokeStyle = "#ffffffe0"; g.strokeText(n, x, y); g.fillStyle = "#1c2430"; g.fillText(n, x, y); } }
  function volar(){ if (!R.corte) return; const {c, L, az} = R.corte, an = Math.min(innerWidth, m.getContainer().clientWidth); if (!VS_.d3) { m.fitBounds(linea().reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), {padding:70, maxZoom:13, duration:quieto ? 0 : 900}); return; }
    const n = (az + 90) * RAD, z = Math.log2(an * .78 * 40075016 * Math.cos(c[1] * RAD) / (512 * L)); m.easeTo({center:mueve(c, Math.sin(n) * L * .1, Math.cos(n) * L * .1), zoom:Math.min(14, z), bearing:az - 90, pitch:64, duration:quieto ? 0 : 1500}); }
  function marcas(a, b){ [a, b].forEach((p, i) => { if (!mk[i]) { const e = document.createElement("div"); e.className = "geo-ab"; e.textContent = "AB"[i]; e.title = "Arrastre para mover esta punta del corte"; mk[i] = new maplibregl.Marker({element:e, draggable:true, opacityWhenCovered:"1"}).setLngLat(p).addTo(m); e.addEventListener("click", x => x.stopPropagation());
        mk[i].on("dragend", () => { const q = mk.map(k => k.getLngLat().toArray()), v = metros(...q); R.corte = {c:[(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], L:Math.max(1500, Math.min(60000, v.l)), az:(v.az + 360) % 360}; R.base = null; armar(); }); } mk[i].setLngLat(p); }); }
  async function corta(e){ try { await cargar(); } catch { V.dice("No se pudo leer el mapa geológico. Intente de nuevo."); return; } if (!R.pide) return; if (cod(e.lngLat.lng, e.lngLat.lat) == null) { V.dice("Toque dentro del Tolima: el mapa geológico es solo del departamento."); return; } R.pide = false; R.base = null; R.sel = null; R.corte = {c:[e.lngLat.lng, e.lngLat.lat], L:R.corte?.L || 8000, az:90}; pon(); R.mal = "Cortando…"; V.lado(true); V.hoja("der", innerWidth > 900); armar(true); }
  function abrir(){ V.alAbrir(); R.abierto = true; R.pide = true; R.mal = ""; pon(); cargar().catch(() => {}); if (!VS_.d3) V.dice("En 2D el corte sale en el panel. Pase a 3D para ver el terreno abierto."); V.lado(true); }
  function cerrar(){ if (!R.abierto) return; turno++; R.abierto = R.pide = false; R.corte = R.sel = null; K = null; mk.forEach(k => k.remove()); mk = []; refresca(); pon(); V.lado(true); V.hoja("der", false); }
  function toca(e){ if (R.pide) { corta(e); return true; } if (!capa() || !D) return false; const u = en(e.lngLat.lng, e.lngLat.lat); if (!u) return false; V.globo(e.lngLat.lng, e.lngLat.lat, `<h2>${esc(u.n)}</h2>${ficha(u, true)}<p class="sub">Fuente: SGC. Conteo con SIMMA.</p>`, {q:"geo"}); return true; }

  // ---------- panel ----------
  const EJ = [["Dolores: capas inclinadas", -74.84, 3.445, 100, 10000], ["Chaparral: cinco formaciones", -75.425, 3.535, 100, 10000], ["Líbano: esquistos y cuarcitas", -75.02, 4.975, 100, 9000], ["Cajamarca: esquistos", -75.43, 4.44, 100, 10000], ["Ibagué: falla, batolito y abanico", -75.22, 4.46, 150, 10000]];
  function lado(e){ if (e.contains(document.activeElement) && document.activeElement.type === "range" && K && e.querySelector(".geo-g")) return dibuja(e);
    const cab = `<button type="button" class="b" id="geox" style="float:right;margin:0 0 6px 8px;padding:6px 10px;font-size:12.5px">✕ Cerrar</button><h2 style="line-height:32px">⛏ Corte de la geología</h2>`, ej = `<p class="geo-ej"><select id="geoej" aria-label="Ver un ejemplo"><option value="">Ver un corte de ejemplo…</option>${EJ.map((x, i) => `<option value="${i}">${x[0]}</option>`).join("")}</select></p>`;
    if (!K) { e.innerHTML = cab + (R.mal ? `<p role="status">${R.mal}</p>` : `<p>Toque el mapa donde quiera abrir el terreno. Después puede moverlo, girarlo y cambiar la profundidad.</p>`) + ej; oye(e); return; }
    const S = K.S, us = new Map(); for (const t of tramos(S)) if (D.uni.u[t.k]) us.set(t.k, (us.get(t.k) || 0) + t.b - t.a); const fa = favor(S), sf = S.fallas.filter(f => f.s >= 0 && f.s <= S.L);
    e.innerHTML = cab + `<div class="ojo" style="clear:both"><b>Arriba es dato, abajo es interpretación.</b> El SGC publica qué roca hay en la superficie. Lo de adentro se deduce con las inclinaciones medidas y no se ha comprobado con perforaciones.</div>${R.mal ? `<p class="mal">${R.mal}</p>` : ""}
      <div class="geo-g"><canvas id="geocv" role="img" aria-label="Perfil geológico de A a B"></canvas><svg aria-hidden="true"></svg></div><p class="sub" id="geoes"></p><div id="geosel" role="status"></div>
      <div class="geo-k"><span><i style="background:#c5b2d6"></i>mapa del SGC o espesor publicado</span><span><i style="background:repeating-linear-gradient(135deg,#c5b2d6 0 4px,#efe7f5 4px 6px)"></i>deducido</span><span><i style="background:#cbd0d3"></i>? no se sabe</span><span><i style="background:#b00020;height:3px;border:0"></i>falla</span>${fa.length ? `<span><i style="background:#ff6a00;height:4px;border:0"></i>capas a favor de la ladera</span>` : ""}</div>
      <div class="geo-c">${[["mov", "Mover", -100, 100, 5, 0], ["gir", "Girar", 0, 355, 5, Math.round(R.corte.az)], ["lar", "Largo", 2, 40, 1, Math.round(R.corte.L / 1000)], ["prof", "Profundidad", 250, 3000, 250, R.prof]].map(([k, n, a, b, c, v]) => `<label for="geo-${k}">${n}</label><input type="range" id="geo-${k}" data-k="${k}" min="${a}" max="${b}" step="${c}" value="${v}"><output id="geoo-${k}"></output>`).join("")}</div>
      <div class="geo-bt"><button type="button" class="b" data-gb="otro">⇄ Ver el otro lado</button><button type="button" class="b" data-gb="ver">🎯 Centrar</button><button type="button" class="b" data-gb="nuevo">⛏ Cortar en otro sitio</button></div>
      ${fa.length ? `<p><i class="geo-pt" style="background:#ff6a00"></i><b>Ojo con la línea naranja:</b> allí las capas bajan hacia el mismo lado que la ladera y con menos pendiente que ella. Es la posición que más facilita que un paquete de roca resbale. Se calcula con la medida más cercana, que puede estar a varios kilómetros.</p>` : ""}
      <h3>Qué rocas cruza y cómo se comportan</h3>${[...us].sort((a, b) => b[1] - a[1]).map(([k]) => { const u = {...D.uni.u[k], k}; return `<details class="geo-u"><summary><i style="background:${u.c}"></i>${esc(u.n)}<small>${u.g === "nada" ? "" : `<i class="geo-pt" style="width:11px;height:11px;border:0;border-radius:50%;background:${COMP[u.v][0]}"></i>${uno(u.d)}`}</small></summary>${ficha(u)}</details>`; }).join("")}
      <p class="sub">El número es la cantidad de deslizamientos registrados por cada 100 km² de esa roca. El promedio del Tolima es ${uno(D.uni.media)}. Se registran más junto a las vías: pocos registros no quiere decir que sea seguro.</p>
      ${sf.length ? `<h3>Fallas que cruza</h3><p>${sf.length === 1 ? "Una falla" : `${sf.length} fallas`}. Cerca de una falla la roca suele estar triturada y deja pasar más agua, por eso las laderas son más débiles.</p>${[...new Map(sf.filter(f => f.p.n).map(f => [f.p.n, f.p])).values()].map(p => `<p><b>Falla de ${esc(p.n)}</b>, activa según el SGC. Movimiento ${esc(p.cin.toLowerCase())}, inclinación entre ${p.b[0]}° y ${p.b[1]}°.</p>`).join("")}${sf.some(f => !f.nota) ? `<p class="sub">Las que van a trazos se dibujan verticales porque no se encontró su inclinación publicada.</p>` : ""}` : ""}${ej}
      <p class="sub">Fuente: ${FUENTE}; base de fallas activas y SIMMA del SGC; relieve del IGAC y Copernicus. No reemplaza un estudio geotécnico.</p>`;
    oye(e); dibuja(e); }
  let vista = null;
  function dibuja(e){ const S = K.S, cv = e.querySelector("#geocv"); if (!cv) return; const W = Math.max(240, cv.parentElement.clientWidth), dp = Math.min(2, devicePixelRatio || 1); let z1 = -1e9, mn = 1e9; for (let i = S.i(0); i <= S.i(S.L); i++) { z1 = Math.max(z1, S.h[i]); mn = Math.min(mn, S.h[i]); }
    const z0 = mn - R.prof, real = W * (z1 - z0) / S.L, x = real >= 130 ? 1 : Math.min(5, Math.ceil(130 / real)), top = 26, H = Math.min(420, Math.round(real * x)), pz = (z1 - z0) * top / H, p = pinta(S, Math.round(W * dp), Math.round((H + top) * dp), z0, z1 + pz, franja(), 11 * dp), g = p.c.getContext("2d");
    // el cielo tapa lo que queda por encima del terreno
    g.fillStyle = "#eef5fb"; g.beginPath(); g.moveTo(0, 0); for (let i = 0; i <= 300; i++) g.lineTo(p.c.width * i / 300, p.Y(S.alt(S.L * i / 300))); g.lineTo(p.c.width, 0); g.fill(); g.strokeStyle = "#2b2a26"; g.lineWidth = 1.6 * dp; g.beginPath(); for (let i = 0; i <= 300; i++) g.lineTo(p.c.width * i / 300, p.Y(S.alt(S.L * i / 300))); g.stroke();
    g.strokeStyle = "#ff6a00"; g.lineWidth = 4 * dp; for (const [a, b] of favor(S)) { g.beginPath(); for (let i = 0; i <= 20; i++) { const s = a + (b - a) * i / 20; g.lineTo(p.X(s), p.Y(S.alt(s)) - 3 * dp); } g.stroke(); }
    cv.width = p.c.width; cv.height = p.c.height; cv.getContext("2d").drawImage(p.c, 0, 0); cv.style.height = H + top + "px"; vista = {z0, z1:z1 + pz};
    const Yc = z => (z1 + pz - z) / (z1 + pz - z0) * (H + top), pasoZ = [100, 250, 500, 1000, 2000].find(q => (z1 - z0) / q <= 5) || 2000; let s = `<text x="5" y="13" font-weight="700">A</text><text x="${W - 5}" y="13" text-anchor="end" font-weight="700">B</text>`;
    for (let z = Math.ceil(z0 / pasoZ) * pasoZ; z < z1; z += pasoZ) if (Yc(z) > 30 && Yc(z) < H + top - 4) s += `<path d="M0 ${Yc(z)}h5" stroke="#17221f"/><text x="8" y="${Yc(z) + 4}">${num(z)} m</text>`;
    const q = R.sel; if (q) s += `<circle cx="${q.f * W}" cy="${Yc(q.z)}" r="5" fill="none" stroke="#17221f" stroke-width="2.5"/>`;
    const sv = e.querySelector(".geo-g svg"); sv.setAttribute("viewBox", `0 0 ${W} ${H + top}`); sv.innerHTML = `<g font-size="11.5" fill="#17221f" stroke="none" style="paint-order:stroke" >${s}</g>`; sv.querySelectorAll("text").forEach(t => { t.style.stroke = "#fff"; t.style.strokeWidth = "3px"; t.style.paintOrder = "stroke"; });
    e.querySelector("#geoes").textContent = `${num(S.L / 1000, 1)} km de A a B. ${x > 1 ? `Aquí las alturas se ven ${x} veces más grandes; en el mapa 3D van a escala real.` : "A escala real."} Toque el dibujo para saber qué hay en un punto.`;
    const D8 = ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"][Math.round(R.corte.az / 45) % 8], o = (k, t) => { const y = e.querySelector("#geoo-" + k); if (y) y.textContent = t; }; o("mov", ""); o("gir", `${Math.round(R.corte.az)}°`); o("lar", `${num(R.corte.L / 1000)} km`); o("prof", `${num(R.prof)} m`); e.querySelector("#geo-gir").setAttribute("aria-valuetext", `de A hacia el ${D8}`);
    e.querySelector("#geosel").innerHTML = q ? porque(q) : ""; }
  function porque(q){ const S = K.S, s = q.f * S.L, d = S.alt(s) - q.z; if (d < 0) return ""; const [k, w] = que(S, s, q.z, franja()), u = D.uni.u[k], i = S.i(s), z = `A unos ${num(Math.round(d / 10) * 10)} m bajo la superficie`; if (!u) return `<p>${z}: fuera del mapa.</p>`;
    const inc = S.inc[i], por = {s:"Es lo que el SGC dibujó en la superficie.", e:`Dentro del espesor promedio publicado: ${u.esp}.`, m:S.u[i] === k ? "Deducido: se supone que esta roca maciza sigue igual hacia abajo." : "Deducido: es la roca que sale a los dos lados del depósito de encima.", p:inc && `Deducido: las capas se prolongan con una inclinación de ${Math.round(inc.q[3])}° medida a ${num(inc.d / 1000, 1)} km.`}[w];
    return w === "x" ? `<p><b>${z}: no se sabe.</b> ${u.g === "dep" || u.g === "vol" ? `En la superficie hay ${esc(u.n.toLowerCase())}, que tapa la roca de abajo, y a los lados salen rocas distintas o no hay medidas.` : FAM[u.g] && !inc ? "No hay una inclinación medida cerca, en el mismo lado de las fallas y los pliegues." : "Las capas quedan tapadas, las corta una falla o un pliegue, o la inclinación medida pondría una roca joven debajo de una más vieja."}</p>` : `<p><b>${z}: ${esc(u.n)}.</b> ${por}</p>`; }
  function oye(e){ const g = id => e.querySelector(id); if (g("#geox")) g("#geox").onclick = cerrar; if (g("#geoej")) g("#geoej").onchange = x => { const q = EJ[x.target.value]; if (!q) return; R.pide = false; pon(); R.sel = null; R.base = null; R.corte = {c:[q[1], q[2]], L:q[4], az:q[3]}; V.hoja("", false); armar(true); };
    e.querySelectorAll("[data-gb]").forEach(b => b.onclick = () => { const k = b.dataset.gb; if (k === "nuevo") { R.pide = true; pon(); V.hoja("", false); V.dice("Toque el mapa donde quiera el corte."); } else { if (k === "otro") { R.corte.az = (R.corte.az + 180) % 360; R.sel = null; } V.hoja("", false); k === "otro" ? armar(true) : volar(); } });
    let t = 0; e.querySelectorAll(".geo-c input").forEach(i => { i.oninput = () => { const v = +i.value, k = i.dataset.k; R.sel = null; if (k === "mov") { R.base ||= R.corte.c; const n = (R.corte.az + 90) * RAD, d = v / 100 * Math.max(6000, R.corte.L / 2); R.corte.c = mueve(R.base, Math.sin(n) * d, Math.cos(n) * d); } else if (k === "gir") R.corte.az = v; else if (k === "lar") R.corte.L = v * 1000; else R.prof = v; clearTimeout(t); t = setTimeout(() => armar(), 120); };
      i.onchange = () => setTimeout(() => { if (R.abierto && K) V.lado(true); }, 700); });
    const cv = g("#geocv"); if (cv) cv.onclick = x => { const b = cv.getBoundingClientRect(), f = (x.clientX - b.left) / b.width, z = vista.z1 - (x.clientY - b.top) / b.height * (vista.z1 - vista.z0); R.sel = {f:Math.max(0, Math.min(1, f)), z}; dibuja(e); }; }
  if (capa()) ver();
  return Object.assign(R, {lado, toca, cerrar, abrir, corta, refresca, armar, ver}); }
return {cargar, en, crear, leyenda, INFO, seccion, que, get datos(){ return D; }};
})();
