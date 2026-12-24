/* 🏔️ Mapa de Amenaza Volcán Machín en 3D (mapa-machin.html, botón «Ver en 3D»): las mismas capas del mapa 2D sobre el relieve.
   MapLibre (vendor, se carga al abrir) + relieve.js, siempre a altura real, 1× (regla de Jack del 2026-12-20).
   Las zonas del SGC van pegadas al terreno, nunca levantadas ni animadas: el SGC publica áreas, no espesores ni recorridos en el tiempo.
   Uso: Machin3D.abrir(ctx) → Promise de {pintar(on), base(k), ir(v, anim, der), adelantar(vistas, der), vista(), cerrar()}, ya con la primera vista
   cargada. ctx viene de mapa-machin.js. Machin3D.preparar() baja antes MapLibre y el relieve. */
"use strict";
const Machin3D = (() => {
const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl", ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const FINO = devicePixelRatio >= 1.5;   // pantallas de alta densidad: la foto se pide un nivel más nítida
const BASES = {
  osm:["https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, '© colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'],
  topo:[ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", 18, "Mapa © Esri y colaboradores"],
  sat:[ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", 18, "Imágenes © Esri, Vantor, Earthstar Geographics"],
  // IGAC's own (mapas-igac.js); its other two maps are not images up to this zoom, so they are only in 2D
  ...(typeof MapasIGAC === "undefined" ? {} : Object.fromEntries(["igach", "igacs"].map(k => [k, [MapasIGAC.de(k).t, MapasIGAC.de(k).z, MapasIGAC.ATTR]])))};
const FOTOS = ["sat", "igach", "igacs"];
let mlP = null;
const cargar = () => mlP ||= new Promise((ok, ko) => {
  if (window.maplibregl) return ok();
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
  const s = document.createElement("script"); s.src = ML + ".js"; s.onload = ok; s.onerror = () => { mlP = null; s.remove(); ko(new Error("No se pudo cargar MapLibre")); }; document.head.appendChild(s); });

// la trama del SGC como imagen que se repite: rayas a 45° o puntos
function trama(s){
  const n = 32, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d", {willReadFrequently:true});
  g.globalAlpha = .5; g.fillStyle = s.col; g.fillRect(0, 0, n, n); g.globalAlpha = 1;
  if (s.raya) { g.strokeStyle = s.raya; g.lineWidth = 5; g.beginPath(); for (let i = -n; i <= 2 * n; i += n) { g.moveTo(i - 8, -8); g.lineTo(i + n + 8, n + 8); } g.stroke(); }
  else { g.fillStyle = s.punto; for (const [x, y] of [[8, 8], [24, 24]]) { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); } }
  return g.getImageData(0, 0, n, n); }
// el relieve de las vistas de la historia viene en un solo archivo (tools/machin_relieve3d.py), para que el terreno no aparezca por pedazos;
// fuera de él, los cuadros de siempre de relieve.js
const VER = "1"; let relP = null, registrado = false;
const oyen = new Set(); let R = null;   // R: {idx, b: bytes que ya llegaron, n: cuántos, prim: hasta dónde va lo que usa la primera vista}
// el archivo va de lo general a lo fino y se usa mientras baja: cada cuadro espera solo a que lleguen sus propios bytes
const relieve = () => relP ||= new Promise(ok => (async () => {
  const r = await fetch("data/machin/relieve3d.bin?v=" + VER); if (!r.ok) throw new Error("relieve3d " + r.status);
  const lector = r.body.getReader(); let cab = new Uint8Array(0);
  for (;;) { const {done, value} = await lector.read(); if (done) break;
    if (R) { R.b.set(value, R.n); R.n += value.length; }
    else { const c = new Uint8Array(cab.length + value.length); c.set(cab); c.set(value, cab.length); cab = c; const k = c.length > 4 ? new DataView(c.buffer).getUint32(0, true) : Infinity; if (c.length < 4 + k) continue;
      const idx = JSON.parse(new TextDecoder().decode(c.subarray(4, 4 + k))), fin = f => Object.entries(idx).reduce((s, [q, [i, n]]) => f(+q.split("/")[0]) ? Math.max(s, i + n) : s, 0);
      R = {idx, b:new Uint8Array(fin(() => true)), n:0, prim:fin(z => z < 9)}; const resto = c.subarray(4 + k); R.b.set(resto); R.n = resto.length; ok(); }
    for (const f of oyen) f(); }
  if (!R || R.n < R.b.length) throw new Error("relieve3d incompleto"); })().catch(e => { console.warn(e); relP = null; R = null; ok(); for (const f of oyen) f(); }));   // sin el archivo sigue con relieve.js
async function cuadro(k, signal){ await relieve(); const q = R?.idx[k];
  if (q) { const hasta = q[0] + q[1]; if (R.n < hasta) await new Promise(ok => { const f = () => { if (!R || R.n >= hasta) { oyen.delete(f); ok(); } }; oyen.add(f); }); if (R) return R.b.slice(q[0], hasta).buffer; }
  return Relieve.cuadro(...k.split("/").map(Number), signal); }
function registrar(){ if (registrado) return; registrado = true; maplibregl.addProtocol("machin3d", async (p, ab) => { const [z, x, y, corte] = p.url.slice(11).split("/"), k = `${z}/${x}/${y}`; return {data:corte ? await cortado(k, corte, ab.signal) : await cuadro(k, ab.signal)}; }); }
// ---------- «Solo el relieve»: el terreno recortado, sin alrededores ----------
// Fuera del corte la altura es 0 (nivel del mar), así el bloque queda en pie con sus paredes, a altura real.
const CORTES = {};   // nombre → polígonos [[ [lon, lat]… ]…]
const trazar = (g, polis, px) => { g.beginPath(); for (const p of polis) for (const r of p) { r.forEach((c, i) => { const [a, b] = px(c); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); } };
// cada polígono se pinta aparte: si se montan, la suma es la unión
const pintarPolis = (g, polis, px) => { for (const p of polis) { trazar(g, [p], px); g.fill("evenodd"); } };
async function cortado(k, corte, signal){ const [z, x, y] = k.split("/").map(Number), im = await createImageBitmap(new Blob([await cuadro(k, signal)]), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
  const lz = () => { const c = document.createElement("canvas"); c.width = c.height = 256; return [c, c.getContext("2d", {willReadFrequently:true})]; }, [c, g] = lz(), [, h] = lz(); g.drawImage(im, 0, 0); im.close();
  pintarPolis(h, CORTES[corte], ([lo, la]) => [(enX(lo, z) - x) * 256, (enY(la, z) - y) * 256]);
  const d = g.getImageData(0, 0, 256, 256), q = h.getImageData(0, 0, 256, 256).data; for (let i = 0; i < q.length; i += 4) if (q[i + 3] < 128) { d.data[i] = 128; d.data[i + 1] = d.data[i + 2] = 0; }
  g.putImageData(d, 0, 0); return (await new Promise(ok => c.toBlob(ok, "image/png"))).arrayBuffer(); }
// lo de afuera como imagen oscura, con una franja de color tierra pegada al borde, que es la pared del bloque
const OSCURO = "#0d141f", TIERRA = "#6b5442";
async function tapa(corte){ const ps = CORTES[corte], xs = ps.flatMap(p => p[0].map(c => c[0])), ys = ps.flatMap(p => p[0].map(c => c[1])), O = Math.min(...xs) - .06, E = Math.max(...xs) + .06, S = Math.min(...ys) - .06, N = Math.max(...ys) + .06;
  const W = 3072, x0 = enX(O, 0), e = W / (enX(E, 0) - x0), y0 = enY(N, 0), c = document.createElement("canvas"); c.width = W; c.height = Math.round((enY(S, 0) - y0) * e);
  const g = c.getContext("2d"), px = ([lo, la]) => [(enX(lo, 0) - x0) * e, (enY(la, 0) - y0) * e]; g.fillStyle = OSCURO; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = TIERRA; g.lineJoin = "round"; g.lineWidth = W / (E - O) / 111 * 1.4; for (const p of ps) { trazar(g, [p], px); g.stroke(); }
  g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000"; pintarPolis(g, ps, px);
  return {url:URL.createObjectURL(await new Promise(ok => c.toBlob(ok, "image/webp", .95))), coordinates:[[O, N], [E, N], [E, S], [O, S]], caja:[O + .01, S + .01, E - .01, N - .01]}; }
// altura del terreno en un punto, del mismo archivo o de relieve.js
async function altura([x, y], z){ await relieve(); const s = Math.sin(y * Math.PI / 180);
  for (z = Math.min(13, Math.round(z)); R && z > 3; z--) { const n = 2 ** z * 256, i = Math.floor((x + 180) / 360 * n), j = Math.floor((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n), k = `${z}/${i >> 8}/${j >> 8}`; if (!R.idx[k]) continue;
    const im = await createImageBitmap(new Blob([await cuadro(k)]), i & 255, j & 255, 1, 1, {colorSpaceConversion:"none", premultiplyAlpha:"none"}), c = document.createElement("canvas"); c.width = c.height = 1;
    const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close(); const d = g.getImageData(0, 0, 1, 1).data; return d[0] * 256 + d[1] + d[2] / 256 - 32768; }
  return await Relieve.altura(y, x, 12) || 0; }
// ---------- fondo fijo: el mapa base ya armado en memoria, para que nunca se vea un cuadro vacío ----------
// Los cuadros de MapLibre llegan de a poco y se descartan al alejarse. Debajo de ellos van estas imágenes completas, de lo general a lo fino hacia
// el volcán, que están listas antes de mostrar el 3D y no se descartan. Se arman en el navegador con el mismo mapa base y no se guardan en el sitio.
const COLOR = {sat:"#26351f", topo:"#e6ebe0", osm:"#f2efe9", igach:"#26351f", igacs:"#26351f"};
const NIVELES = [[4, -105, -30, -45, 35], [6, -82, -3, -69, 12], [8, -78.8, 1.5, -72.3, 7.8], [10, -76, 3.75, -74.55, 5], [12, -75.56, 4.3, -75.2, 4.66], [14, -75.44, 4.44, -75.34, 4.53]];   // zoom, oeste, sur, este, norte
const enX = (lon, z) => (lon + 180) / 360 * 2 ** z, enY = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
const lonDe = (x, z) => x / 2 ** z * 360 - 180, latDe = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const direc = (k, z, x, y) => BASES[k][0].replace("{z}", z).replace("{x}", x).replace("{y}", y);
async function cuadroBase(u){ for (let i = 0; i < 2; i++) { const a = new AbortController(), t = setTimeout(() => a.abort(), 7000);
  try { const r = await fetch(u, {signal:a.signal}); if (r.ok) return await createImageBitmap(await r.blob()); } catch {} finally { clearTimeout(t); } } return null; }
const fondos = {}, cuenta = {n:0, de:0};   // cuántos cuadros del fondo han llegado, para el porcentaje del botón
const fondo = k => fondos[k] ||= (async () => {
  const ns = (k === "osm" ? NIVELES.slice(0, 4) : NIVELES).map(([z, o, s, e, n]) => { const x0 = Math.floor(enX(o, z)), x1 = Math.floor(enX(e, z)), y0 = Math.floor(enY(n, z)), y1 = Math.floor(enY(s, z)), ims = [];   // OpenStreetMap pide no bajar de más
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { cuenta.de++; ims.push(cuadroBase(direc(k, z, x, y)).then(im => { cuenta.n++; for (const f of oyen) f(); return {im, x, y}; })); } return {z, x0, y0, nx:x1 - x0 + 1, ny:y1 - y0 + 1, ims}; });
  let previo = null, faltan = 0; const out = [];
  for (const {z, x0, y0, nx, ny, ims} of ns) { const c = document.createElement("canvas"); c.width = nx * 256; c.height = ny * 256; const g = c.getContext("2d", {alpha:false}); g.fillStyle = COLOR[k]; g.fillRect(0, 0, c.width, c.height);
    // primero el nivel anterior ampliado: si un cuadro no llega se ve menos nítido, nunca vacío
    if (previo) { const q = 2 ** (z - previo.z); g.imageSmoothingQuality = "high"; g.drawImage(previo.c, (previo.x0 * q - x0) * 256, (previo.y0 * q - y0) * 256, previo.c.width * q, previo.c.height * q); }
    for (const {im, x, y} of await Promise.all(ims)) if (im) { g.drawImage(im, (x - x0) * 256, (y - y0) * 256, 256, 256); im.close(); } else faltan++;
    previo = {c, z, x0, y0}; const O = lonDe(x0, z), E = lonDe(x0 + nx, z), N = latDe(y0, z), S = latDe(y0 + ny, z);
    out.push({url:URL.createObjectURL(await new Promise(ok => c.toBlob(ok, "image/jpeg", .93))), coordinates:[[O, N], [E, N], [E, S], [O, S]]}); }
  out.faltan = faltan; if (faltan) delete fondos[k];   // la próxima vez lo intenta de nuevo
  return out; })();
// deja listo lo pesado mientras se lee el mapa 2D
const preparar = (k = "sat") => { if (!navigator.connection?.saveData) { relieve(); cargar().catch(() => {}); fondo(k); } };

// un letrero como imagen: así lo dibuja la tarjeta gráfica con el mapa y se tapa detrás de las montañas sin frenar el movimiento
const PX = 3, DURA = 1800;
function letrero(t, {font, col, halo, volcan}){
  const c = document.createElement("canvas"), g = c.getContext("2d", {willReadFrequently:true}), x0 = volcan ? 28 : 5; g.font = font;
  const w = Math.ceil(g.measureText(t).width) + x0 + 5, h = 24; c.width = w * PX; c.height = h * PX; g.scale(PX, PX);
  g.font = font; g.textBaseline = "middle"; g.lineJoin = "round"; g.strokeStyle = halo; g.fillStyle = col; g.lineWidth = 3.5; g.globalAlpha = .85; g.strokeText(t, x0, h / 2 + .5); g.globalAlpha = 1; g.fillText(t, x0, h / 2 + .5);
  if (volcan) { g.beginPath(); g.moveTo(12, 3); g.lineTo(22, 20); g.lineTo(2, 20); g.closePath(); g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke(); g.fillStyle = "#111"; g.fill(); }
  return g.getImageData(0, 0, c.width, c.height); }
// ---------- datos que usan el mapa 2D y el 3D: veredas, municipios y un nombre por río ----------
const aPolis = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p.map(r => r.map(([x, y]) => [y, x])));   // a [lat, lon]
function datos(RIOS, LIM){
  const decPoly = s => { const out = []; let i = 0, x = 0, y = 0; const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { y += nx(); x += nx(); out.push([y / 1e4, x / 1e4]); } return out; };
  const letreros = [], largo = l => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
  // en la mitad de su tramo más largo (no los ríos que solo asoman en el borde de la cuenca)
  for (const x of RIOS.rios.filter(x => /^r[ií]o /i.test(x.n))) { const ls = x.g.type === "LineString" ? [x.g.coordinates] : x.g.coordinates, m = ls.reduce((a, b) => largo(b) > largo(a) ? b : a), todo = ls.reduce((s, l) => s + largo(l), 0);
    if (todo < .05) continue; let r = largo(m) / 2, i = 1; for (; i < m.length - 1; i++) { r -= Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]); if (r <= 0) break; }
    letreros.push({n:x.n, largo:todo, ll:[m[i][1], m[i][0]]}); }
  letreros.sort((a, b) => b.largo - a.largo);
  return {letreros, VER:LIM.v.map(([m, n, ps], i) => ({n:n.trim(), m:LIM.vm[m], pob:LIM.vp[i], polis:ps.map(p => p.map(decPoly))})), MUN:LIM.mun.map(([n, pob, g]) => ({n, pob, polis:aPolis(g)}))}; }
const fc = fs => ({type:"FeatureCollection", features:fs});
const ft = (geometry, properties = {}) => ({type:"Feature", properties, geometry});

async function abrir({el, on, base, Z, RIOS, LIM, MUN, VER, POB, SIM, COLOR_AME, ghsl, letreros, popup, vista, der = 0, avance}){
  const dice = () => { if (R) avance?.((Math.min(1, R.n / R.prim) + (cuenta.de ? cuenta.n / cuenta.de : 0)) / 2); }; oyen.add(dice); relieve(); const [F0] = await Promise.all([fondo(base), cargar()]); registrar(); await document.fonts?.ready;
  const poli = ps => ({type:"MultiPolygon", coordinates:ps.map(p => p.map(r => r.map(([y, x]) => [x, y])))});   // de [lat, lon] a [lon, lat]
  const fuenteBase = (k, lado = 256) => ({type:"raster", tiles:[BASES[k][0]], tileSize:lado, maxzoom:BASES[k][1], attribution:BASES[k][2]});
  // MapLibre 5.24 no actualiza la altura del centro durante flyTo sobre relieve (la vista cae corrida): se la damos cuadro a cuadro
  let vuelo = null; const suelo = () => { if (!vuelo) return {}; const t = Math.min(1, (performance.now() - vuelo.t0) / DURA), k = t * t * (3 - 2 * t); return {elevation:vuelo.de + (vuelo.a - vuelo.de) * k}; };
  const m = new maplibregl.Map({container:el, transformCameraUpdate:suelo, center:[Z.centro[1], Z.centro[0]], zoom:8, pitch:50, minZoom:5, maxBounds:[[-81.5, -2.5], [-69.5, 11.5]], maxZoom:16, maxPitch:75, attributionControl:false, pixelRatio:Math.min(devicePixelRatio, 2), canvasContextAttributes:{antialias:!FINO},
    locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Arrastre para girar; toque para ver el norte arriba", "Popup.Close":"Cerrar"},
    style:{version:8, sources:{dem:{type:"raster-dem", tiles:["machin3d://{z}/{x}/{y}"], encoding:"terrarium", tileSize:256, maxzoom:13, attribution:Relieve.credito()}},
      layers:[{id:"fondo", type:"background", paint:{"background-color":COLOR[base]}}], terrain:{source:"dem", exaggeration:1},
      sky:{"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.75}}});
  // sin barra de escala: en perspectiva no vale para todo el mapa, y MapLibre la calcula leyendo la pantalla en cada movimiento
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-left"); m.addControl(new maplibregl.AttributionControl({compact:true, customAttribution:"Amenaza: SGC 2026"}), "bottom-right");
  // "style.load" y no "load": no hay que esperar a que bajen todas las imágenes
  await new Promise(ok => m.once("style.load", ok));

  // los créditos empiezan recogidos en la ⓘ, para que no tapen los botones
  const cred = el.querySelector(".maplibregl-ctrl-attrib"); cred.classList.remove("maplibregl-compact-show"); cred.removeAttribute("open");

  // ---------- mapa base ----------
  // de abajo hacia arriba se alternan las imágenes fijas y los cuadros de zoom parecido: MapLibre estira un cuadro viejo mientras llega el nuevo,
  // y así ese cuadro borroso nunca tapa una imagen fija más nítida
  let baseK = null, pedida = base, cerrado = false, aislado = "";
  const TRAMOS = [[0, 8], [9, 10], [11, 12], [13, 19]], lado = k => FINO && k !== "osm" ? 128 : 256, puestas = [];
  // el mapa base anterior se quita cuando el nuevo ya se ve; y si faltaron cuadros por falta de señal, se vuelven a pedir
  let tanda = 0, reintento = 0; function ponerBase(k, fijas, van = 0){ const viejas = puestas.splice(0), n = ++tanda; baseK = k;
    const antes = m.getLayer("z1") ? "z1" : undefined, sat = FOTOS.includes(k), paint = {"raster-fade-duration":150, ...(sat && {"raster-brightness-min":.07, "raster-contrast":.12, "raster-saturation":.12})};
    const pon = (id, src, l) => { id += "-" + n; m.addSource(id, src); m.addLayer({id, source:id, type:"raster", paint, ...l}, antes); puestas.push(id); };
    if (!aislado) m.setPaintProperty("fondo", "background-color", COLOR[k]);
    // las finas solo se usan de cerca: de lejos se notaría el recuadro
    const fija = i => fijas[i] && pon("fijo" + i, {type:"image", ...fijas[i]}, {minzoom:[0, 0, 6, 8.2, 10.2, 12.2][i], paint:{...paint, "raster-fade-duration":0}});
    const tramo = i => { const [a, b] = TRAMOS[i]; pon("base" + i, {...fuenteBase(k, lado(k)), minzoom:a, maxzoom:Math.min(b, BASES[k][1])}); };
    fija(0); fija(1); tramo(0); fija(2); tramo(1); fija(3); tramo(2); fija(4); fija(5); tramo(3);
    // la foto ya trae sus propias sombras
    if (!sat) pon("sombra", {type:"raster-dem", tiles:["machin3d://{z}/{x}/{y}"], encoding:"terrarium", tileSize:256, maxzoom:13}, {type:"hillshade", paint:{"hillshade-exaggeration":.4, "hillshade-shadow-color":"#1d2430"}});
    if (viejas.length) { const t0 = performance.now(), nuevas = [...puestas], mira = () => { if (cerrado) return; if (performance.now() - t0 < 6000 && !nuevas.every(id => !m.getSource(id) || m.isSourceLoaded(id))) return void setTimeout(mira, 120); for (const id of viejas) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); } }; setTimeout(mira, 120); }
    clearTimeout(reintento); if (fijas.faltan && van < 6) reintento = setTimeout(async () => { const f = await fondo(k); if (!cerrado && baseK === k && pedida === k) ponerBase(k, f, van + 1); }, 3000 * 2 ** van); }
  ponerBase(base, F0);

  const IDS = {}, capa = (k, l) => { m.addLayer(l); (IDS[k] ||= []).push(l.id); };
  // ---------- zonas del SGC, en el mismo orden del mapa 2D ----------
  for (const i of [1, 2, 3, 5, 6, 4]) { const z = Z.zonas.find(z => z.id === i), s = SIM[i], id = "z" + i; m.addSource(id, {type:"geojson", data:ft(z.g)});
    if (s.raya || s.punto) m.addImage("t" + i, trama(s), {pixelRatio:2});
    capa(id, {id, type:"fill", source:id, paint:s.raya || s.punto ? {"fill-pattern":"t" + i, "fill-opacity":.8} : {"fill-color":s.col, "fill-opacity":s.op}});
    capa(id, {id:id + "b", type:"line", source:id, paint:{"line-color":s.borde, "line-width":1.6, "line-dasharray":[4, 2.6]}}); }
  const b = POB.bounds; m.addSource("pob", {type:"image", url:ghsl, coordinates:[[b[0][1], b[1][0]], [b[1][1], b[1][0]], [b[1][1], b[0][0]], [b[0][1], b[0][0]]]});
  capa("pob", {id:"pob", type:"raster", source:"pob", paint:{"raster-opacity":.95, "raster-resampling":"nearest", "raster-fade-duration":0}});
  // ---------- ríos y límites (los zooms de MapLibre son uno menos que los de Leaflet) ----------
  const nombrado = n => /^r[ií]o /i.test(n), red = {"line-cap":"round", "line-join":"round"};
  m.addSource("cuenca", {type:"geojson", data:ft(RIOS.cuenca)}); m.addSource("doble", {type:"geojson", data:fc(RIOS.doble.map(x => ft(x.g)))});
  m.addSource("rios", {type:"geojson", data:fc(RIOS.rios.map(x => ft(x.g, {r:nombrado(x.n)})))});
  capa("rios", {id:"cuenca", type:"line", source:"cuenca", paint:{"line-color":"#0b4f8a", "line-width":1.8, "line-dasharray":[4, 3]}});
  capa("rios", {id:"peq", type:"line", source:"rios", minzoom:9, filter:["!", ["get", "r"]], layout:red, paint:{"line-color":"#2f86c8", "line-width":["interpolate", ["linear"], ["zoom"], 9, 0.35, 10.5, 0.8, 12.5, 1.5], "line-opacity":["interpolate", ["linear"], ["zoom"], 9, 0.5, 11, 0.9]}});
  capa("rios", {id:"doble", type:"fill", source:"doble", paint:{"fill-color":"#6db3e3", "fill-opacity":.9}});
  capa("rios", {id:"grandes", type:"line", source:"rios", filter:["get", "r"], layout:red, paint:{"line-color":"#0f64ad", "line-width":["interpolate", ["linear"], ["zoom"], 7, 1, 9, 2, 11, 3]}});
  m.addSource("ver", {type:"geojson", data:fc(VER.map(v => ft(poli(v.polis))))}); m.addSource("mun", {type:"geojson", data:fc(MUN.map(v => ft(poli(v.polis))))}); m.addSource("dep", {type:"geojson", data:ft(LIM.dep)});
  capa("ver", {id:"ver", type:"line", source:"ver", minzoom:9.7, paint:{"line-color":"#5b3f8c", "line-width":.9, "line-opacity":.6}});
  capa("mun", {id:"mun", type:"line", source:"mun", paint:{"line-color":"#0b2a5b", "line-width":["interpolate", ["linear"], ["zoom"], 5, 0.4, 7, 0.8, 9, 1.6], "line-opacity":.9}});
  capa("mun", {id:"dep", type:"line", source:"dep", paint:{"line-color":"#0b2a5b", "line-width":["interpolate", ["linear"], ["zoom"], 5, 1, 7, 1.8, 9, 3]}});
  m.addSource("circ", {type:"geojson", data:fc(Z.circulos.map(c => ft(c.g, {c:COLOR_AME[c.ame]})))});
  capa("circ", {id:"circ", type:"line", source:"circ", paint:{"line-color":["get", "c"], "line-width":3, "line-dasharray":[3.4, 2.2]}});
  // sobre la foto satelital los límites y los ríos oscuros no se ven: ahí van claros
  const tono = k => { const s = FOTOS.includes(k); for (const id of ["nrios", "nmun", "nvol"]) m.setLayoutProperty(id, "icon-image", ["concat", ["get", "i"], s ? "s" : "c"]); m.setPaintProperty("mun", "line-color", s ? "#fff" : "#0b2a5b"); m.setPaintProperty("dep", "line-color", s ? "#fff" : "#0b2a5b");
    m.setPaintProperty("ver", "line-color", s ? "#e3d4ff" : "#5b3f8c"); m.setPaintProperty("grandes", "line-color", s ? "#39a7ff" : "#0f64ad"); m.setPaintProperty("cuenca", "line-color", s ? "#8fd0ff" : "#0b4f8a");
    m.setPaintProperty("peq", "line-color", s ? "#6cc0ff" : "#2f86c8"); };

  // ---------- nombres ----------
  const SANS = getComputedStyle(el).fontFamily, centro = ps => { const r = ps.map(p => p[0]).reduce((a, b) => b.length > a.length ? b : a), ys = r.map(p => p[0]), y = (Math.min(...ys) + Math.max(...ys)) / 2, xs = [];
    r.forEach(([y1, x1], i) => { const [y2, x2] = r[(i || r.length) - 1]; if ((y1 > y) !== (y2 > y)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1)); }); xs.sort((a, b) => a - b);
    let k = 0; for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > xs[k + 1] - xs[k]) k = i; return [y, (xs[k] + xs[k + 1]) / 2]; };
  // cada nombre lleva dos imágenes: oscura para los mapas (c) y clara para la foto (s)
  const nombre = (id, t, font, col, colSat, volcan) => { m.addImage(id + "c", letrero(t, {font, col, halo:"#fff", volcan}), {pixelRatio:PX}); m.addImage(id + "s", letrero(t, {font, col:colSat, halo:"#0b1420", volcan}), {pixelRatio:PX}); };
  const punto = (id, [y, x], o) => ft({type:"Point", coordinates:[x, y]}, {i:id, o});
  letreros.forEach((x, i) => nombre("r" + i, x.n, `italic 500 13px ${SANS}`, "#0b4f8a", "#d3ecff")); MUN.forEach((x, i) => nombre("m" + i, x.n, `600 13.5px ${SANS}`, "#17221f", "#fff")); nombre("v", "Volcán Cerro Machín", `600 14px ${SANS}`, "#17221f", "#fff", true);
  const letra = (id, k, fs, o = {}, minzoom = 0) => { m.addSource(id, {type:"geojson", data:fc(fs)}); const l = {id, type:"symbol", source:id, minzoom, layout:{"icon-image":["concat", ["get", "i"], "s"], "symbol-sort-key":["get", "o"], "icon-padding":5, ...o}}; k ? capa(k, l) : m.addLayer(l); };
  // si dos nombres se montan queda el primero: volcán, municipios, ríos del más largo al más corto
  letra("nrios", "rios", letreros.map((x, i) => punto("r" + i, x.ll, i)), {}, 9); letra("nmun", "mun", MUN.map((x, i) => punto("m" + i, centro(x.polis), i)), {}, 8);
  letra("nvol", null, [punto("v", Z.centro, 0)], {"icon-allow-overlap":true, "icon-anchor":"left", "icon-offset":[-12, 0]});
  tono(base);

  let pop = null; if (popup) m.on("click", e => { pop?.remove(); pop = new maplibregl.Popup({maxWidth:"300px", focusAfterOpen:false}).setLngLat(e.lngLat).setHTML(popup(e.lngLat.lat, e.lngLat.lng)).addTo(m); });
  const tam = new ResizeObserver(() => m.resize()); tam.observe(el);
  // ---------- «Solo el relieve» ----------
  const CIELO = {"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.75}, NOCHE = {...CIELO, "sky-color":OSCURO, "horizon-color":OSCURO, "fog-color":OSCURO};
  const geo = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates, MUNDO = [[-180, 80], [180, 80], [180, -80], [-180, -80], [-180, 80]];
  let solo = false, ultimo = on;
  // el corte es el Tolima más las zonas del SGC que se están mostrando, para que ninguna zona quede cortada
  async function recortar(){ const q = !solo ? "" : sim ? "c3" : ultimo.z1 ? "c1" : ultimo.z2 ? "c2" : "c3"; if (q === aislado) return; aislado = q;
    if (q) CORTES[q] ||= [...geo(LIM.dep), ...Z.zonas.filter(z => z.id >= +q[1]).flatMap(z => geo(z.g))];
    const t = q && await tapa(q); if (cerrado || aislado !== q) return;
    m.setSky(q ? NOCHE : CIELO); m.setPaintProperty("fondo", "background-color", q ? OSCURO : COLOR[baseK]); m.getSource("dem").setTiles(["machin3d://{z}/{x}/{y}" + (q && "/" + q)]);
    for (const id of ["tapa", "afuera"]) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); }
    if (!q) return; const [O, S, E, N] = t.caja;
    m.addSource("afuera", {type:"geojson", data:ft({type:"Polygon", coordinates:[MUNDO, [[O, N], [O, S], [E, S], [E, N], [O, N]]]})}); m.addLayer({id:"afuera", type:"fill", source:"afuera", paint:{"fill-color":OSCURO, "fill-antialias":false}}, "circ");
    m.addSource("tapa", {type:"image", url:t.url, coordinates:t.coordinates}); m.addLayer({id:"tapa", type:"raster", source:"tapa", paint:{"raster-fade-duration":0}}, "circ"); }
  function pintar(q){ ultimo = q; recortar(); for (const k in IDS) for (const id of IDS[k]) m.setLayoutProperty(id, "visibility", q[k] ? "visible" : "none");
    for (let i = 1; i <= 6; i++) m.setPaintProperty("z" + i, "fill-opacity", (SIM[i].op ?? .8) * (q.pob ? .6 : 1)); }
  pintar(on);
  // v: {caja:[[O, S], [E, N]]} o {c:[lat, lon], zoom3}, con giro e inclinación. En pantallas angostas la vista del volcán se aleja un poco.
  function camara(v, der){ const giro = {bearing:v.giro ?? -20, pitch:v.incl ?? 52}, lejos = .2;
    if (v.c) { const zoom = v.zoom3 - Math.max(0, Math.log2(700 / el.clientWidth)) * .7, m1 = der / 2 * 78271.5 / 2 ** zoom, r = (giro.bearing + 90) * Math.PI / 180;   // corrido a la izquierda del panel de capas
      return {center:[v.c[1] + m1 * Math.sin(r) / 111320, v.c[0] + m1 * Math.cos(r) / 110570], zoom, ...giro}; }
    const c = m.cameraForBounds(v.caja, {bearing:giro.bearing, padding:{top:20, left:20, bottom:30, right:20 + der}});
    return c && {center:c.center, zoom:c.zoom - lejos, ...giro}; }
  let viaje = 0; async function ir(v, anim, der){ const yo = ++viaje; pop?.remove(); const f = camara(v, der); if (!f) return; if (!anim) return void m.jumpTo(f);
    const c = maplibregl.LngLat.convert(f.center), a = await altura([c.lng, c.lat], f.zoom).catch(() => 0); if (yo !== viaje || cerrado) return;
    m.stop(); vuelo = {t0:performance.now(), de:m.transform.elevation, a}; m.once("moveend", () => { vuelo = null; }); m.flyTo({...f, duration:DURA, essential:true, freezeElevation:true}); }
  // baja de una vez la foto de las próximas vistas, para que al llegar ya esté
  const vistos = new Set(); let turno = 0;
  async function adelantar(vs, der){ if (navigator.connection?.saveData || baseK === "osm") return; const yo = ++turno, us = [];
    for (const v of vs) { const f = camara(v, der); if (!f) continue; const real = m.transform, t = real.clone();
      t.setZoom(f.zoom); t.setCenter(maplibregl.LngLat.convert(f.center)); t.setBearing(f.bearing); t.setPitch(f.pitch);
      try { m.transform = t; TRAMOS.forEach(([a, b]) => { for (const {canonical:{z, x, y}} of m.coveringTiles({tileSize:lado(baseK), minzoom:a, maxzoom:Math.min(b, BASES[baseK][1]), roundZoom:true})) us.push(direc(baseK, z, x, y)); }); }
      finally { m.transform = real; } }
    const cola = [...new Set(us)].filter(u => !vistos.has(u)), uno = async () => { for (let u; yo === turno && (u = cola.shift());) { vistos.add(u); await fetch(u, {priority:"low"}).then(r => r.blob()).catch(() => vistos.delete(u)); } };
    await Promise.all(Array.from({length:6}, uno)); }

  // se muestra cuando ya están el relieve y la foto de la primera vista (o a los 8 s, si la conexión es lenta)
  ir(vista, false, der);
  await new Promise(ok => { const fin = () => { clearTimeout(t); m.off("render", mira); oyen.delete(dice); ok(); }, t = setTimeout(fin, 8000);
    const mira = () => { if (m.isSourceLoaded("dem") && puestas.every(id => m.isSourceLoaded(id))) fin(); }; m.on("render", mira); m.triggerRepaint(); });
  // ---------- simulacro (simulacro-machin.html): lo mismo que se pinta en 2D en cada momento ----------
  let sim = null, pend = null; const VACIO = fc([]);
  function simulacro(e){ const [[S, O], [N, E]] = e.bounds;
    if (!sim) { sim = {n:0}; m.addSource("simc", {type:"geojson", data:VACIO}); m.addSource("sims", {type:"geojson", data:VACIO});
      const bajo = m.getLayer("cuenca") ? "cuenca" : undefined; m.addLayer({id:"simc", type:"fill", source:"simc", filter:["has", "o"], paint:{"fill-color":["get", "c"], "fill-opacity":["get", "o"]}}, bajo);
      m.addSource("simr", {type:"image", url:e.lienzo.toDataURL(), coordinates:[[O, N], [E, N], [E, S], [O, S]]}); m.addLayer({id:"simr", type:"raster", source:"simr", paint:{"raster-opacity":.8, "raster-fade-duration":0}}, bajo);
      m.addLayer({id:"simb", type:"line", source:"simc", paint:{"line-color":["get", "c"], "line-width":2}}); m.addLayer({id:"sims", type:"circle", source:"sims", paint:{"circle-color":["get", "c"], "circle-radius":["get", "r"], "circle-stroke-color":"#fff", "circle-stroke-width":.8}}); }
    const anillo = (pts, p) => ft({type:"Polygon", coordinates:[[...pts, pts[0]].map(([y, x]) => [x, y])]}, p), [la, lo] = e.centro;
    m.getSource("simc").setData(fc([...e.ceniza.map(x => anillo(x.pts, {c:x.c, o:[0, .22, .3, .36][x.z]})), ...(e.balistico ? [anillo(Array.from({length:72}, (_, i) => [la + e.balistico * Math.cos(i * Math.PI / 36) / 110.57, lo + e.balistico * Math.sin(i * Math.PI / 36) / (111.32 * Math.cos(la * Math.PI / 180))]), {c:"#c77dff"})] : [])]));
    m.getSource("sims").setData(e.ver.sis ? fc(e.sismos.map(s => ft({type:"Point", coordinates:[s.ll[1], s.ll[0]]}, {c:s.c, r:s.r}))) : VACIO);
    for (let i = 1; i <= 6; i++) m.setLayoutProperty("z" + i + "b", "visibility", e.ver.max ? "visible" : "none");
    // el nombre del volcán lleva la altura de la columna
    const km = Math.round(e.columna), id = km ? "vk" + km : "v"; if (km && !m.hasImage(id + "s")) nombre(id, `Columna de ${km} km`, `600 14px ${SANS}`, "#17221f", "#fff", true); m.getSource("nvol").setData(fc([punto(id, Z.centro, 0)]));
    // la imagen de la zona alcanzada se cambia de a una: si el tiempo va más rápido, se salta a la última
    const pon = () => { const u = pend; pend = null; if (!u || cerrado) return; sim.n = 1; u.toBlob(b => { if (cerrado || !b) return; const url = URL.createObjectURL(b), s = m.getSource("simr"), im = new Image(); im.onload = () => { let hecho = false;
        // MapLibre guarda el relieve ya pintado y no se entera de que la imagen cambió: un cambio mínimo de opacidad lo obliga a repintar
        const listo = () => { if (hecho) return; hecho = true; s.off("data", listo); URL.revokeObjectURL(url); if (cerrado) return; sim.op = sim.op === .8 ? .801 : .8; m.setPaintProperty("simr", "raster-opacity", sim.op); sim.n = 0; pon(); };
        s.on("data", listo); s.updateImage({url}); setTimeout(listo, 2000); }; im.src = url; }); };
    pend = e.lienzo; if (!sim.n) pon(); }
  if (typeof CapasTablero !== "undefined") CapasTablero.ml(m, el, {clave:"machin3d", sin:["mun", "ver", ...(el.closest("#mapa") ? [] : CapasTablero.DE_AHORA)], estilo:"left:50px;top:" + (el.closest("#mapa") ? "10px" : "44px"), tocar:false});
  return {map:m, pintar, ir, adelantar, simulacro, aislar(q){ solo = q; return recortar(); },
    async base(k){ pedida = k; const f = await fondo(k); if (cerrado || pedida !== k) return; ponerBase(k, f); tono(k); },   // el mapa base anterior sigue a la vista hasta que el nuevo está listo
    vista:() => { const c = m.getCenter(); return {c:[c.lat, c.lng], zoom:m.getZoom() + 1}; },
    cerrar(){ cerrado = true; clearTimeout(reintento); turno++; tam.disconnect(); m.remove(); el.innerHTML = ""; }};
}
return {abrir, preparar, datos, aPolis, bases:Object.keys(BASES)};
})();
