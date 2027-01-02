/* 🧊 Lo que comparten los mapas en 3D de Simulación (simulacion.html, simulacion-quetame.html, simulacion-monteria.html, simulacion-rosas.html, simulacion-incendio.html):
   1. Sin cuadros grises: el relieve de las vistas viene en un solo archivo (relieve3d.bin, tools/simulacion_relieve.py) y debajo de
      los cuadros finos hay una foto ya armada en memoria. La página se muestra cuando las dos cosas están listas.
   2. «Quitar alrededores»: queda solo el bloque de corte.json, con sus paredes y sobre un fondo liso. El relieve sigue a altura
      real (1×). Las paredes son un corte liso, salvo que la página dé un forro con la geología (SimMapa.forro, geologia3d.js).
   3. «Compartir»: el enlace de solo lectura de mapas/<evento>/, sin tablero ni las otras simulaciones (la página abierta con ?solo=1).
   Uso: SimMapa.relieve(carpeta) · .fuente(z) · .foto([...]) → SimMapa.vestir(mapa, {...}) · .botones({...}). Va después de relieve.js; sinlogos.js, en el <head>. */
"use strict";
const SimMapa = (() => {
const VER = "3", ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile", TIERRA = "#56604a";
const params = new URLSearchParams(location.search), solo = params.has("solo"), CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const movil = () => innerWidth <= 820, espera = ms => new Promise(ok => setTimeout(ok, ms));
const xT = (lo, z) => (lo + 180) / 360 * 2 ** z, yT = (la, z) => { const s = Math.sin(la * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
const lonT = (x, z) => x / 2 ** z * 360 - 180, latT = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;

// ---------- avance de la carga: suma lo que falta de relieve y de foto ----------
let dice = null; const partes = {rel:[0, 1], foto:[0, 1]};
const avance = () => dice?.(Math.min(1, partes.rel[0] / partes.rel[1] * .4 + partes.foto[0] / partes.foto[1] * .6));

// ---------- relieve en un archivo: se usa mientras baja y cada cuadro espera solo sus propios bytes ----------
let R = null, relP = Promise.resolve(), registrado = false; const oyen = new Set();   // R: {idx, b: bytes que ya llegaron, n: cuántos}
function relieve(dir){
  relP = new Promise(ok => (async () => {
    const r = await fetch(dir + "relieve3d.bin?v=" + VER); if (!r.ok) throw new Error("relieve3d " + r.status);
    const lector = r.body.getReader(); let cab = new Uint8Array(0);
    for (;;) { const {done, value} = await lector.read(); if (done) break;
      if (R) { R.b.set(value, R.n); R.n += value.length; }
      else { const c = new Uint8Array(cab.length + value.length); c.set(cab); c.set(value, cab.length); cab = c; const k = c.length > 4 ? new DataView(c.buffer).getUint32(0, true) : Infinity; if (c.length < 4 + k) continue;
        const idx = JSON.parse(new TextDecoder().decode(c.subarray(4, 4 + k))), resto = c.subarray(4 + k);
        R = {idx, b:new Uint8Array(Object.values(idx).reduce((s, [i, n]) => Math.max(s, i + n), 0)), n:resto.length}; R.b.set(resto); ok(); }
      partes.rel = [R.n, R.b.length]; avance(); for (const f of oyen) f(); }
    if (!R || R.n < R.b.length) throw new Error("relieve3d incompleto"); })().catch(e => { console.warn(e); R = null; partes.rel = [1, 1]; avance(); ok(); for (const f of oyen) f(); }));   // sin el archivo sigue con relieve.js
  return relP;
}
async function cuadro(k, signal){ await relP; const q = R?.idx[k];
  if (q) { const hasta = q[0] + q[1]; if (R.n < hasta) await new Promise(ok => { const f = () => { if (!R || R.n >= hasta) { oyen.delete(f); ok(); } }; oyen.add(f); }); if (R) return R.b.slice(q[0], hasta).buffer; }
  // no picture of its own: it is interpolated from the finest one available, the page's file or data/relieve. Mapzen, which has false
  // peaks in Córdoba and Cundinamarca, is only left for places that neither of them has
  const [z, x, y] = k.split("/").map(Number), sitio = await Relieve.propio(z, x, y); let d = 1; while (z - d > 6 && !R?.idx[`${z - d}/${x >> d}/${y >> d}`]) d++;
  if (z - d <= 6 || sitio >= z - d) return Relieve.cuadro(z, x, y, signal);
  const h = await Relieve.deriva(z, x, y, z - d, altos); return Relieve.codifica(h); }
const ALT = new Map();
function altos(z, x, y){ const k = `${z}/${x}/${y}`; if (!R?.idx[k]) return null; let p = ALT.get(k);
  if (!p) { p = cuadro(k).then(b => Relieve.decodifica(new Blob([b]))).catch(() => { ALT.delete(k); return null; }); ALT.set(k, p); if (ALT.size > 60) ALT.delete(ALT.keys().next().value); } return p; }

// ---------- foto satelital: los cuadros se guardan en memoria, así los que se piden antes ya están al llegar ----------
const TES = new Map();
function tesela(k){
  if (!TES.has(k)) { TES.set(k, (async () => { for (let i = 0; ; i++) try { const r = await fetch(`${ESRI}/${k}`); if (!r.ok) throw new Error("Esri " + r.status); return await r.arrayBuffer(); } catch (e) { if (i > 1) { TES.delete(k); throw e; } await espera(600 * (i + 1)); } })()); if (TES.size > (movil() ? 350 : 700)) TES.delete(TES.keys().next().value); }
  return TES.get(k); }
// Esri usa otra foto, más oscura y verde, por debajo del zoom 12 y al acercarse se notaba el cambio. A esos cuadros se les lleva el
// tono medio de la foto de cerca (promedio y contraste por canal, medidos en 30 sitios del Tolima). Lo claro (nubes, nieve, techos) no se toca.
const TONO = [[.85, 23], [.77, 32], [1.15, 26]];
async function imagen(k){ const im = await createImageBitmap(new Blob([await tesela(k)])); if (+k.split("/")[0] > 11) return im;
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close(); const q = g.getImageData(0, 0, c.width, c.height), d = q.data;
  for (let i = 0; i < d.length; i += 4) { const l = Math.min(1, Math.max(0, ((d[i] + d[i + 1] + d[i + 2]) / 3 - 80) / 80)), e = 1 - l * l * (3 - 2 * l); for (let j = 0; j < 3; j++) d[i + j] += (d[i + j] * TONO[j][0] + TONO[j][1] - d[i + j]) * e; }
  g.putImageData(q, 0, 0); return createImageBitmap(c); }
const paraMapa = async k => +k.split("/")[0] > 11 ? (await tesela(k)).slice(0) : imagen(k);
function registrar(){ if (registrado) return; registrado = true;
  maplibregl.addProtocol("simrel", async (p, ab) => ({data:await cuadro(p.url.slice(9), ab.signal)}));
  // «c»: solo los cuadros que tocan el bloque; los demás no se piden
  maplibregl.addProtocol("simfoto", async p => { const k = p.url.slice(12), [z, y, x] = k.split("/").map(Number); return {data:p.url[10] === "c" && !toca(z, x, y) ? await createImageBitmap(VACIO) : await paraMapa(k)}; }); }
const fuente = (maxzoom = 13) => { registrar(); return {type:"raster-dem", tiles:["simrel://{z}/{x}/{y}"], encoding:"terrarium", tileSize:256, maxzoom, attribution:Relieve.credito()}; };
const cuadros = v => [`simfoto://${v ? "c" : "t"}/{z}/{y}/{x}`];
const VACIO = document.createElement("canvas"); VACIO.width = VACIO.height = 1;
function toca(z, x, y){ const w = lonT(x, z), e = lonT(x + 1, z), n = latT(y, z), s = latT(y + 1, z); if (corte.p.some(r => r.some(([a, b]) => a >= w && a <= e && b >= s && b <= n))) return true;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (dentro(w + (e - w) * i / 4, s + (n - s) * j / 4)) return true; return false; }
// láminas: [[zoom, [oeste, sur, este, norte], zoom del mapa desde el que se dibuja], ...], de lo general a lo fino.
// Cada una es un solo lienzo: no llega por pedazos ni se descarga de la memoria al mover el mapa.
async function foto(cajas){
  const L = cajas.map(([z, [w, s, e, n], desde = 0]) => { const x0 = Math.floor(xT(w, z)), x1 = Math.floor(xT(e, z)), y0 = Math.floor(yT(n, z)), y1 = Math.floor(yT(s, z)), c = document.createElement("canvas");
    c.width = (x1 - x0 + 1) * 256; c.height = (y1 - y0 + 1) * 256; const g = c.getContext("2d"); g.fillStyle = TIERRA; g.fillRect(0, 0, c.width, c.height);
    const [W, E, N, S] = [lonT(x0, z), lonT(x1 + 1, z), latT(y0, z), latT(y1 + 1, z)]; return {z, x0, x1, y0, y1, c, g, desde, coordinates:[[W, N], [E, N], [E, S], [W, S]]}; });
  const cola = L.flatMap(l => { const v = []; for (let y = l.y0; y <= l.y1; y++) for (let x = l.x0; x <= l.x1; x++) v.push([l, x, y]); return v; });
  partes.foto = [0, cola.length]; const plazo = performance.now() + 25000;
  await Promise.all(Array.from({length:movil() ? 8 : 12}, async () => { for (let q; performance.now() < plazo && (q = cola.shift());) { const [l, x, y] = q;
    // una lámina general ya cubre el hueco si un cuadro fino falla
    try { const im = await imagen(`${l.z}/${y}/${x}`); l.g.drawImage(im, (x - l.x0) * 256, (y - l.y0) * 256); im.close(); } catch (e) { l.g.clearRect((x - l.x0) * 256, (y - l.y0) * 256, 256, 256); console.warn(e); }
    partes.foto[0]++; avance(); } }));
  return L;
}

// ---------- vestir el mapa ----------
const enAnillo = (x, y, r) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; };
let hueco = null, rehacer = null; const tajo = q => { hueco = q; rehacer?.(); };   // el hueco de un corte (geologia3d.js): ahí no van las paredes del bloque
// forro({armar(gl, q), pinta(gl, W) → false si no hay nada que mostrar}): lo que se dibuja en las paredes en lugar del gris liso
let piel = null; const forro = f => { piel = f; rehacer?.(); };
let m = null, corte = null, suelto = false, cieloP = null; const marcas = new Set(), avisos = new Set();
const dentro = (x, y) => !corte || corte.p.some(r => enAnillo(x, y, r));
const visible = (x, y) => !suelto || dentro(x, y);
const NADA = {"sky-color":"rgba(0,0,0,0)", "horizon-color":"rgba(0,0,0,0)", "fog-color":"rgba(0,0,0,0)", "sky-horizon-blend":0, "horizon-fog-blend":0, "fog-ground-blend":1};
function cielo(o){ cieloP = o; if (m && !suelto) m.setSky(o); }   // las páginas cambian el cielo por aquí: con el bloque suelto no hay cielo
// 0 día … 1 noche: con el bloque suelto lo muestra el fondo. La página que no lo llama se queda con el fondo oscuro
function noche(n){ const c = (a, b) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * n))})`, s = document.documentElement.style; s.setProperty("--sim-fa", c([228, 236, 243], [42, 53, 71])); s.setProperty("--sim-fb", c([158, 178, 196], [11, 17, 28])); }

// MapLibre le pregunta a la tarjeta gráfica, punto por punto, si el relieve tapa cada marcador: con 75 marcadores eran unas 200 lecturas por
// imagen (26 ms en un Mac M1) y el mapa se trababa. Aquí se lee la profundidad de toda la pantalla una sola vez, cada RATO ms como mucho,
// y con ella se resuelven todos los marcadores. La barra de escala también leía la pantalla: ahora mide a la altura del centro del mapa, sin leerla.
const RATO = 300;
function aliviar(mapa){
  const K = maplibregl.Marker.prototype; if (!K._updateOpacity || !mapa.painter?.context.gl.fenceSync) return;   // otra versión de MapLibre o WebGL 1: queda como venía
  if (!K._opacidadUna) { K._opacidadUna = K._updateOpacity; K._updateOpacity = function(f){ this._map?._alivio && this._map.terrain ? this._map._alivio(this) : this._opacidadUna(f); }; }
  // si la tarjeta gráfica aún no termina las dos imágenes anteriores, esta se deja para el siguiente turno: no se acumulan atrasos
  if (mapa._render) { const gl = mapa.painter.context.gl, pinta = mapa._render, van = []; let desde = 0;
    mapa._render = function(...a){ while (van.length && gl.clientWaitSync(van[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(van.shift());
      if (van.length > 1 && performance.now() - desde < 2000 && !gl.isContextLost()) { this.triggerRepaint(); return this; }
      desde = performance.now(); const r = pinta.apply(this, a), s = !this._removed && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); if (s) { van.push(s); gl.flush(); } return r; }; }
  // los marcadores se ubican solo cuando se dibuja el mapa (vestir() repite el «move» en cada dibujo), no antes: así se mueven junto con el terreno
  if (!K._addToUno) { K._addToUno = K.addTo; K.addTo = function(x){ if (!this._ubica) { const u = this._ubica = this._update; this._update = e => { if (this._map?._alivio && e && !e.otraVez && (e.type === "move" || e.type === "moveend")) return; u(e); }; } return this._addToUno(x); }; }
  const esperan = new Set(); let reloj = 0, ult = -1e9, buf = null, pbo = null;
  mapa._alivio = k => { if (k) esperan.add(k); if (!reloj) reloj = setTimeout(todos, Math.max(0, RATO - (performance.now() - ult))); };
  // la copia se pide sin esperarla: se recoge cuando la tarjeta gráfica termina, y mientras tanto el mapa sigue
  function todos(){
    ult = performance.now(); const T = mapa.terrain; if (!esperan.size || mapa._removed) { reloj = 0; return; }
    if (!T) { reloj = 0; for (const k of esperan) if (k._map === mapa) k._opacidadUna(true); esperan.clear(); return; }
    const cx = mapa.painter.context, gl = cx.gl, fb = T.getFramebuffer("depth"), w = Math.floor(fb.width), h = Math.floor(fb.height), n = w * h * 4, alto = mapa.painter.height / devicePixelRatio, ks = [...esperan]; esperan.clear();
    if (buf?.length !== n) { buf = new Uint8Array(n); if (pbo) gl.deleteBuffer(pbo); pbo = null; }
    const lee = () => { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      reloj = 0; if (mapa.terrain === T) reparte(T, ks, w, h, alto); if (esperan.size) mapa._alivio(); };
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo ||= gl.createBuffer()); gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ);
    cx.bindFramebuffer.set(fb.framebuffer); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); cx.bindFramebuffer.set(null); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    const mira = () => { if (mapa._removed || gl.isContextLost()) { reloj = 0; return; } const e = gl.clientWaitSync(s, 0, 0); if (e === gl.TIMEOUT_EXPIRED) { reloj = setTimeout(mira, 16); return; } gl.deleteSync(s); lee(); };
    reloj = setTimeout(mira, 8);
  }
  function reparte(T, ks, w, h, alto){
    T.depthAtPoint = p => { const x = Math.trunc(p.x), y = Math.trunc(alto - p.y - 1); if (x < 0 || y < 0 || x >= w || y >= h) return 0; const i = (y * w + x) * 4; return (buf[i] / 16777216 + buf[i + 1] / 65536 + buf[i + 2] / 256 + buf[i + 3]) / 256; };
    try { for (const k of ks) if (k._map === mapa) { clearTimeout(k._opacityTimeout); k._opacityTimeout = null; k._opacidadUna(true); } } finally { delete T.depthAtPoint; }
  }
}
function escala(mapa){for (const c of mapa._controls || []) if (c._onMove && c.options?.unit) { const mide = c._onMove; let r = 0; mapa.off("move", mide); mapa.on("move", () => { r ||= setTimeout(() => { r = 0; if (!c._map) return; const u = mapa.unproject; mapa.unproject = p => mapa.transform.screenPointToLocation(maplibregl.Point.convert(p)); try { mide(); } finally { mapa.unproject = u; } }, RATO); }); } }

/* Se llama justo después de crear el mapa. MapLibre dibuja el terreno completo; para quitar los alrededores se borra la imagen
   que va pegada al terreno por fuera del contorno (capa «corte», borrador()) y el sombreador del terreno no pinta lo que quedó transparente.
   fondo: altura fija de la base del bloque, en metros; tramos: en cuántos pasos se parte el ancho del bloque para seguir el relieve del borde.
   laminas: lo que devuelve foto(); sobre: la capa que va encima de ellas (los cuadros finos); antes: la primera capa «custom». */
async function vestir(mapa, {c, laminas = [], sobre, antes, pintura = {}, fondo = null, tramos = 260}){
  // MapLibre places the markers while the camera still has the old height of the ground: they are placed again when the frame is drawn
  let mal = false; mapa.on("move", e => { if (!e.otraVez) mal = true; }); mapa.on("render", () => { if (mal) { mal = false; mapa.fire("move", {otraVez:true}); } });
  mapa.on("idle", () => mapa.fire("move", {otraVez:true}));   // and once more when the last piece of relief has arrived
  aliviar(mapa); m = mapa; corte = c; window.simCorte = {poner, get suelto(){ return suelto; }, dentro};   // pruebas
  const gl = m.painter.context.gl, sh = gl.shaderSource.bind(gl), A = "fragColor=surface_color;";
  gl.shaderSource = (s, t) => sh(s, t.includes("u_fog_ground_blend_opacity") && t.includes(A) ? t.replace(A, "{if(surface_color.a<.02)discard;" + A + "}") : t);
  const P = m.painter, pinta = P.renderLayer.bind(P); let borra = null;
  P.renderLayer = (p, f, l, coords, ...r) => { if (l.id !== "corte") return pinta(p, f, l, coords, ...r); if (!suelto) return; P.setCustomLayerDefaults(); (borra ||= borrador(gl, corte.p))(coords[0].canonical); P.context.setDirty(); P.setBaseState(); P.currentStencilSource = undefined; };
  await new Promise(ok => m.isStyleLoaded() ? ok() : m.once("style.load", ok)); escala(m);
  // la falda que MapLibre cuelga de cada cuadro para tapar rendijas asomaría por debajo del bloque: suelto, casi no cuelga
  const falda = m.terrain.getMeshFrameDelta.bind(m.terrain); m.terrain.getMeshFrameDelta = z => falda(z) * (suelto ? .06 : 1);
  laminas.forEach((l, i) => { m.addSource("lam" + i, {type:"canvas", canvas:l.c, coordinates:l.coordinates, animate:false}); m.addLayer({id:"lam" + i, type:"raster", source:"lam" + i, minzoom:l.desde, paint:{"raster-fade-duration":0, ...pintura}}, sobre); });
  const anillos = corte.p.map(r => r.at(-1).join() === r[0].join() ? r : [...r, r[0]]), oculta = {visibility:"none"};
  m.addSource("corte-l", {type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"MultiLineString", coordinates:anillos}}});
  m.addLayer({id:"corte-l", type:"line", source:"corte-l", layout:oculta, paint:{"line-color":"#eef4fa", "line-width":3, "line-opacity":.85}}, antes);
  m.addLayer({id:"corte", type:"background", layout:oculta}, antes);   // se dibuja en todos los cuadros del terreno, sin esperar datos
  m.addLayer(paredes(anillos, fondo, tramos), m.getStyle().layers[0].id);
}

// Borra de un cuadro del terreno lo que queda por fuera del contorno: marca el contorno en la plantilla (paridad) y limpia el resto.
function borrador(gl, anillos){
  const M = p => { const c = maplibregl.MercatorCoordinate.fromLngLat(p); return [c.x, c.y]; }, O = M(anillos[0][0]), v = [];
  for (const r of anillos) { const q = r.map(M); for (let i = 1; i + 1 < q.length; i++) for (const k of [0, i, i + 1]) v.push(q[k][0] - O[0], q[k][1] - O[1]); }
  const n = v.length / 2; v.push(-9, -9, 9, -9, -9, 9, 9, 9);
  const s = (t, x) => { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); return o; }, p = gl.createProgram();
  gl.attachShader(p, s(gl.VERTEX_SHADER, "precision highp float; uniform vec3 u; attribute vec2 a; void main(){ vec2 q = a * u.z + u.xy; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0., 1.); }")); gl.attachShader(p, s(gl.FRAGMENT_SHADER, "void main(){ gl_FragColor = vec4(0.); }")); gl.linkProgram(p);
  const u = gl.getUniformLocation(p, "u"), a = gl.getAttribLocation(p, "a"), b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  return ({z, x, y}) => { const k = 2 ** z; gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.enable(gl.STENCIL_TEST); gl.stencilMask(255); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT);
    if (toca(z, x, y)) { gl.uniform3f(u, O[0] * k - x, O[1] * k - y, k); gl.colorMask(false, false, false, false); gl.stencilFunc(gl.ALWAYS, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT); gl.drawArrays(gl.TRIANGLES, 0, n); }
    gl.uniform3f(u, .5, .5, 1); gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.drawArrays(gl.TRIANGLE_STRIP, n, 4); gl.clear(gl.STENCIL_BUFFER_BIT); gl.disableVertexAttribArray(a); };
}

// ---------- paredes del bloque ----------
const VS = `precision highp float; uniform mat4 u_m; attribute vec4 a; varying vec2 v; void main(){ v = a.zw; gl_Position = u_m * vec4(a.xy, a.z, 1.); }`;
const FS = `precision mediump float; varying vec2 v; uniform vec2 u_h; void main(){ if (!gl_FrontFacing) discard; float k = clamp((v.x - u_h.x) / (u_h.y - u_h.x), 0., 1.); vec3 c = mix(vec3(.13,.17,.22), vec3(.42,.47,.52), k); gl_FragColor = vec4(c * v.y, 1.); }`;
function paredes(anillos, fondo, tramos){
  let O, U, n = 0, sucio = true, ult = -1e9; const T = [], MC = maplibregl.MercatorCoordinate;
  const xs = anillos.flat().map(p => p[0]), ys = anillos.flat().map(p => p[1]), ancho = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), paso = ancho / tramos, grosor = Math.min(5000, Math.max(700, ancho * 111000 * .03));
  for (const r of anillos) { const q = []; for (let i = 0; i + 1 < r.length; i++) { const [a, b] = [r[i], r[i + 1]], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / paso)); for (let j = 0; j < k; j++) q.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); } q.push(r[r.length - 1]);
    const A = r.reduce((s, p, i) => { const o = r[(i + 1) % r.length]; return s + p[0] * o[1] - o[0] * p[1]; }, 0); if (A < 0) q.reverse(); T.push(q); }   // todos en el mismo sentido: así solo se ven las caras de afuera
  let base = fondo; rehacer = () => { sucio = true; m.triggerRepaint(); };
  function armar(gl, L){
    const z = Math.max(6, Math.min(13, Math.round(m.getZoom()))), H = T.map(q => q.map(([x, y]) => m.terrain?.getElevationForLngLatZoom(new maplibregl.LngLat(x, y), z) || 0)), todas = H.flat(), mn = Math.min(...todas);
    if (fondo == null && (base == null || mn > 0)) base = Math.min(base ?? Infinity, mn - grosor); const v = [];
    T.forEach((q, a) => { for (let i = 0; i + 1 < q.length; i++) { if (hueco && enAnillo((q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2, hueco)) continue; const p = [q[i], q[i + 1]].map(([x, y]) => { const c = MC.fromLngLat([x, y]); return [c.x - O[0], c.y - O[1]]; }), l = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1, luz = .78 + .3 * ((p[1][1] - p[0][1]) * -.6 + (p[1][0] - p[0][0]) * -.35) / l;
      const [h0, h1] = [H[a][i], H[a][i + 1]], V = (k, h) => v.push(p[k][0], p[k][1], h, luz); V(0, h0); V(0, base); V(1, h1); V(1, h1); V(0, base); V(1, base); } });
    n = v.length / 4; gl.bindBuffer(gl.ARRAY_BUFFER, L.b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); L.h = [base, Math.max(...todas)]; piel?.armar(gl, {T, H, O, base, hueco, xy:p => { const c = MC.fromLngLat(p); return [c.x - O[0], c.y - O[1]]; }});
  }
  return {id:"paredes", type:"custom", renderingMode:"3d", layout:{visibility:"none"},
    onAdd(_, gl){ const c = MC.fromLngLat(T[0][0]); O = [c.x, c.y]; U = c.meterInMercatorCoordinateUnits();
      const s = (t, x) => { const o = gl.createShader(t); gl.shaderSource(o, x); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; }, p = this.p = gl.createProgram();
      gl.attachShader(p, s(gl.VERTEX_SHADER, VS)); gl.attachShader(p, s(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); this.um = gl.getUniformLocation(p, "u_m"); this.uh = gl.getUniformLocation(p, "u_h"); this.a = gl.getAttribLocation(p, "a"); this.b = gl.createBuffer();
      let zz = -1; m.on("zoom", () => { const z = Math.round(m.getZoom()); if (z !== zz) { zz = z; sucio = true; } }); m.on("sourcedata", e => { if (e.sourceId === "dem") sucio = true; }); },
    render(gl, o){
      if (!suelto) return; const a = performance.now(); if (sucio && a - ult > 250) { sucio = false; ult = a; armar(gl, this); } if (!n) return;
      const M = o.defaultProjectionData.mainMatrix, W = new Float32Array(16); for (let i = 0; i < 12; i++) W[i] = M[i] * (i > 7 ? U : 1);   // altura en metros
      for (let r = 0; r < 4; r++) W[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[12 + r];
      if (piel?.pinta(gl, W)) { if (sucio) m.triggerRepaint(); return; }
      gl.useProgram(this.p); gl.uniformMatrix4fv(this.um, false, W); gl.uniform2f(this.uh, ...this.h); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.enableVertexAttribArray(this.a); gl.vertexAttribPointer(this.a, 4, gl.FLOAT, false, 16, 0); gl.drawArrays(gl.TRIANGLES, 0, n); gl.disableVertexAttribArray(this.a); gl.enable(gl.BLEND);
      if (sucio) m.triggerRepaint();
    }};
}

// ---------- quitar o poner los alrededores ----------
function poner(v, volar){
  suelto = !!v; for (const id of ["corte", "corte-l", "paredes"]) m.setLayoutProperty(id, "visibility", suelto ? "visible" : "none");
  m.setSky(suelto ? NADA : cieloP || {}); m.getContainer().closest(".mapwrap").classList.toggle("suelto", suelto);
  for (const k of marcas) k.getElement().classList.toggle("fuera-corte", suelto && !dentro(...k.getLngLat().toArray()));
  document.querySelectorAll("[data-suelto]").forEach(b => { b.classList.toggle("on", suelto); b.setAttribute("aria-pressed", suelto); });
  const q = m.getSource("sat"); if (q?.tiles?.[0].startsWith("simfoto") && q.tiles[0] !== cuadros(suelto)[0]) q.setTiles(cuadros(suelto));
  for (const f of avisos) f(suelto); if (suelto && volar) m.flyTo({...vistaBloque(), duration:CALMA ? 0 : 1600}); m.triggerRepaint(); }
// vista en la que el bloque completo llena la pantalla: se proyecta el contorno y se corrigen el centro y el acercamiento
function vistaBloque(){ const q = corte.p.flat(), t = m.transform.clone(), W = t.width, H = t.height, xs = q.map(p => p[0]), ys = q.map(p => p[1]), LL = maplibregl.LngLat;
  t.setBearing(-18); t.setPitch(52); t.setCenter(new LL((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)); t.setZoom(8);
  for (let i = 0; i < 8; i++) { const P = q.map(p => t.locationToScreenPoint(LL.convert(p))), a = Math.min(...P.map(p => p.x)), b = Math.max(...P.map(p => p.x)), c = Math.min(...P.map(p => p.y)), d = Math.max(...P.map(p => p.y));
    t.setCenter(t.screenPointToLocation(new maplibregl.Point((a + b) / 2, (c + d) / 2))); t.setZoom(t.zoom + Math.log2(Math.min(W * .84 / (b - a), H * .72 / (d - c)))); }
  return {center:t.center, zoom:Math.min(t.zoom, m.getMaxZoom()), bearing:-18, pitch:52}; }
const marca = k => { marcas.add(k); if (suelto) k.getElement().classList.toggle("fuera-corte", !dentro(...k.getLngLat().toArray())); return k; };
const alCambiar = f => avisos.add(f);

// ---------- esperar la primera vista ----------
// con el viento o el agua en movimiento MapLibre nunca queda en «idle»: se mira que hayan llegado los cuadros
// sin: fuentes que no se esperan (la foto de cerca, cuando debajo ya está la lámina del mismo lugar)
const llegaron = sin => { const t = m.style?.tileManagers; return !sin || !t ? m.areTilesLoaded() : Object.entries(t).every(([k, s]) => sin.includes(k) || s.areTilesLoaded()); };
const quieto = (tope = 8000, sin) => new Promise(ok => { const a = performance.now(), q = setInterval(() => { const d = performance.now() - a; if (d > tope || (d > (sin ? 250 : 500) && llegaron(sin))) { clearInterval(q); ok(); } }, 120); });
// espera a que la tarjeta gráfica termine de dibujar lo pedido, para no mostrar el mapa antes de tiempo en un dispositivo lento
const dibujado = (tope = 8000) => new Promise(ok => { const gl = m.painter.context.gl, a = performance.now(); if (!gl.fenceSync) return ok(); m.once("render", () => { const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  const q = setInterval(() => { if (performance.now() - a > tope || gl.isContextLost() || gl.clientWaitSync(s, 0, 0) !== gl.TIMEOUT_EXPIRED) { clearInterval(q); gl.deleteSync(s); ok(); } }, 30); }); m.triggerRepaint(); setTimeout(ok, tope); });
// baja de una vez la foto de las próximas vistas, para que al llegar ya esté
let turno = 0;
async function adelantar(vistas, id = "sat"){ const s = m.getSource(id); if (navigator.connection?.saveData || !s) return; const yo = ++turno, us = new Set();
  for (const v of vistas) { const real = m.transform, t = real.clone(); t.setZoom(v.zoom); t.setCenter(maplibregl.LngLat.convert(v.center)); t.setBearing(v.bearing); t.setPitch(v.pitch);
    try { m.transform = t; for (const {canonical:{z, x, y}} of m.coveringTiles({tileSize:s.tileSize, minzoom:0, maxzoom:s.maxzoom, roundZoom:true})) if (!s.tileBounds || s.hasTile({canonical:{z, x, y}})) us.add(`${z}/${y}/${x}`); } finally { m.transform = real; } }
  const cola = [...us].slice(0, movil() ? 160 : 400); await Promise.all(Array.from({length:4}, async () => { for (let u; yo === turno && (u = cola.shift());) await tesela(u).catch(() => {}); })); }

// ---------- botones: quitar alrededores y compartir ----------
const EST = `.maplibregl-marker{position:absolute!important;left:0;top:0}   /* un icono con position:relative propio se corría de su punto */
.suelto,.suelto #map3d{background:radial-gradient(75% 75% at 50% 42%,var(--sim-fa,#33424f),var(--sim-fb,#111a24))!important}.suelto .s3cielo{display:none}.fuera-corte{display:none!important}
#carga .pc{display:block;width:220px;height:5px;border-radius:3px;background:#ffffff2e;margin:12px auto 0;overflow:hidden}#carga .pc i{display:block;height:100%;width:0;background:#fff;transition:width .2s}
.solo header h1{font-size:15px}.solo header nav,.solo header>a{display:none!important}
#comp{border:0;border-radius:14px;padding:18px 20px;width:min(460px,calc(100vw - 24px));color:#1d2430;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}#comp::backdrop{background:#0009}
#comp h2{font-size:17px;margin:0 0 6px}#comp p{margin:0 0 10px}#comp label{display:flex;gap:8px;align-items:center;padding:3px 0;cursor:pointer}#comp input[type=text]{width:100%;font:13px ui-monospace,monospace;padding:9px;border:1px solid #c9ced6;border-radius:8px;margin:10px 0}
#comp .fila{display:flex;gap:8px;flex-wrap:wrap}#comp button,#comp a.b{border:1px solid #c9ced6;background:#fff;color:#1d2430;border-radius:8px;padding:8px 12px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}#comp .p{background:#c8102e;border-color:#c8102e;color:#fff}#comp details{margin-top:12px}#comp summary{cursor:pointer;font-weight:600}`;
const est = document.createElement("style"); est.textContent = EST; document.head.append(est); document.documentElement.classList.toggle("solo", solo);
if (SinLogos.on) document.querySelector(".mapwrap .emb")?.remove();   // ?neutro=1: el enlace sin logos (sinlogos.js)
// ev: carpeta en mapas/; titulo; estado() → parámetros del enlace (t, si se pide abrir en el mismo momento); alQuitar(v): lo que la página hace antes de cambiar
function botones({ev, titulo, en, estado, alQuitar}){
  const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.dataset.suelto = ""; b.setAttribute("aria-pressed", suelto); b.classList.toggle("on", suelto); b.title = "Muestra solo el bloque de terreno, sin los alrededores"; b.textContent = "🧊 Quitar alrededores";
  b.onclick = async () => { const v = !suelto; await alQuitar?.(v); poner(v, true); }; en.append(b);
  if (solo) { document.title = titulo; document.querySelector("header h1").textContent = titulo; return; }
  const c = document.createElement("button"); c.type = "button"; c.className = "btn"; c.textContent = "🔗 Compartir"; en.append(c);
  const d = document.createElement("dialog"); d.id = "comp"; d.setAttribute("aria-labelledby", "compT"); document.body.append(d);
  d.innerHTML = `<h2 id="compT">Compartir esta simulación</h2><p>Quien abra el enlace verá solo este mapa, sin el tablero ni las otras simulaciones. No requiere cuenta y no permite modificar nada.</p>
    <label><input type="checkbox" data-o="t"> Abrir en este mismo momento</label><label><input type="checkbox" data-o="bloque"> Mostrar solo el terreno, sin alrededores</label><label><input type="checkbox" data-o="sin"> ${SinLogos.CASILLA}</label><p class="n" hidden style="color:#5b6574;font-size:12.5px;margin:4px 0 0">${SinLogos.AVISO}</p>
    <input type="text" readonly aria-label="Enlace"><div class="fila"><button type="button" class="p" data-a="copiar">Copiar enlace</button><button type="button" data-a="enviar">Enviar…</button><a class="b" target="_blank" rel="noopener">Abrir</a><button type="button" data-a="cerrar">Cerrar</button></div>
    <details><summary>Insertar en otra página web</summary><input type="text" readonly aria-label="Código para otra página"><button type="button" data-a="codigo">Copiar código</button></details>`;
  const [url, cod] = d.querySelectorAll("input[type=text]"), o = k => d.querySelector(`[data-o=${k}]`), copiar = async (i, q) => { try { await navigator.clipboard.writeText(i.value); } catch { i.select(); document.execCommand("copy"); } const x = q.textContent; q.textContent = "Copiado"; setTimeout(() => q.textContent = x, 1500); };
  const arma = () => { const u = new URL(`mapas/${ev}/${o("sin").checked ? "ver/" : ""}`, location.href); u.search = ""; u.hash = ""; const e = estado(); for (const k in e) if (k !== "t" || o("t").checked) u.searchParams.set(k, k === "t" ? Math.round(e.t) : e[k]); u.searchParams.set("bloque", o("bloque").checked ? 1 : 0); d.querySelector(".n").hidden = !o("sin").checked; url.value = u.href; d.querySelector("a.b").href = u.href; cod.value = `<iframe src="${u.href}" title="${titulo}" width="100%" height="640" style="border:0" allow="fullscreen" loading="lazy"></iframe>`; };
  d.onchange = arma; d.querySelector("[data-a=enviar]").hidden = !navigator.share;
  d.onclick = e => { const q = e.target.closest("[data-a]")?.dataset.a; if (e.target === d || q === "cerrar") d.close(); else if (q === "copiar") copiar(url, e.target); else if (q === "codigo") copiar(cod, e.target); else if (q === "enviar") navigator.share({title:titulo, url:url.value}).catch(() => {}); };
  c.onclick = () => { o("bloque").checked = suelto; arma(); d.showModal(); };
}
// barra de la pantalla de carga
function carga(e){ e.insertAdjacentHTML("beforeend", '<span class="pc"><i></i></span>'); const i = e.querySelector(".pc i"); dice = v => i.style.width = Math.round(v * 100) + "%"; }

return {solo, params, tajo, forro, pedido:q => params.has("bloque") ? params.get("bloque") === "1" : q, corte:c => corte = c, relieve, fuente, cuadros, tesela, paraMapa, foto, vestir, cielo, noche, poner, vistaBloque, marca, dentro, visible, alCambiar, quieto, dibujado, adelantar, botones, carga, alAvanzar:f => dice = f, get suelto(){ return suelto; }, TIERRA};
})();
