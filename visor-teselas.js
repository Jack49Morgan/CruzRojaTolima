/* ⚡ Map tiles of the Visor de lluvia 3D and of the IGAC map of the tablero (Jack 2026-12-25: "I don't want to see tiles loading").
   Everything the map asks for goes through here: it is kept in memory and in the browser (Cache API, DIAS days), and with the
   surroundings off nothing outside the Tolima is asked for. adelantar() brings the whole Tolima ahead, from far to near, while the
   page is idle, so a tile is already here when the map moves or zooms.
     Teselas.region(rings) · .url(template) → template for a MapLibre source (.entera: never cut; the tablero, mapas-igac.js) · .relieve(maxzoom) → raster-dem source
     .cortar(map, on) · .adelantar(list, {hasta, tope}) · .traer(url) → ArrayBuffer · .guardada(url) → Response, for goes-productos.js */
const Teselas = (() => {
"use strict";
const REL = "2" /* VER of relieve.js */, CAJON = "visor-teselas-1", CAJON_G = "visor-goes-1", DIAS = 14, LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent)), TOPE = LIGERO ? 500 : 2500;
const abre = n => typeof caches === "undefined" ? Promise.resolve(null) : caches.open(n).catch(() => null), cajon = abre(CAJON);
const MEM = new Map(), VAN = new Map(); let anillos = [], corte = true;
const lonT = (x, z) => x / 2 ** z * 360 - 180, latT = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const enAnillo = (x, y, r) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; };
const TOCA = new Map();
function toca(z, x, y){ const k = `${z}/${x}/${y}`; if (TOCA.has(k)) return TOCA.get(k);
  const w = lonT(x, z), e = lonT(x + 1, z), n = latT(y, z), s = latT(y + 1, z); let v = anillos.some(r => r.some(([a, b]) => a >= w && a <= e && b >= s && b <= n));
  if (!v) { const a = (w + e) / 2, b = (s + n) / 2; v = anillos.some(r => enAnillo(a, b, r)); } TOCA.set(k, v); return v; }

// one thing: memory, then the browser's store, then the network. Several requests for the same thing share one download
function tener(k, baja){
  if (MEM.has(k)) { const b = MEM.get(k); MEM.delete(k); MEM.set(k, b); return Promise.resolve(b); }
  if (VAN.has(k)) return VAN.get(k);
  const p = (async () => { const c = await cajon, u = "https://teselas.visor/" + encodeURIComponent(k); let b = null;
    const g = await c?.match(u).catch(() => null); if (g && Date.now() - +g.headers.get("x-ms") < DIAS * 864e5) b = await g.arrayBuffer();
    if (!b) { b = await baja(); c?.put(u, new Response(b.slice(0), {headers:{"x-ms":String(Date.now())}})).catch(() => {}); }
    MEM.set(k, b); while (MEM.size > TOPE) MEM.delete(MEM.keys().next().value); return b; })().finally(() => VAN.delete(k));
  VAN.set(k, p); return p; }
const red = async u => { for (let i = 0; ; i++) try { const r = await fetch(u); if (r.status === 404 || r.status === 204) return new ArrayBuffer(0); if (!r.ok) throw new Error(r.status); return await r.arrayBuffer(); } catch (e) { if (i > 1) throw e; await new Promise(ok => setTimeout(ok, 400 * (i + 1))); } };
const traer = u => tener(u, () => red(u));

// ---------- MapLibre ----------
let listo = false, PLANO = null, VACIO = null;
// una imagen transparente; sin getContext antes, convertToBlob falla en Chrome
const vacio = async () => { if (!VACIO) { const c = new OffscreenCanvas(1, 1); c.getContext("2d"); VACIO = await c.convertToBlob(); } return VACIO.arrayBuffer(); };
function registrar(){ if (listo) return; listo = true;
  // ves://<c or t>/<z>/<x>/<y>/<address>: "c" leaves out what does not touch the Tolima
  maplibregl.addProtocol("ves", async p => { const [, modo, z, x, y, u] = p.url.match(/^ves:\/\/(\w)\/(\d+)\/(\d+)\/(\d+)\/(.*)$/), img = !/\.pbf/.test(u);
    const b = modo === "c" && !toca(+z, +x, +y) ? null : await traer(u); return {data:b?.byteLength ? b.slice(0) : img ? await vacio() : new ArrayBuffer(0)}; });
  maplibregl.addProtocol("vesrel", async p => { const [, modo, k] = p.url.match(/^vesrel:\/\/(\w)\/(.*)$/), [z, x, y] = k.split("/").map(Number);
    if (modo === "c" && !toca(z, x, y)) return {data:(await (PLANO ||= Relieve.codifica(new Float32Array(65536)))).slice(0)}; return {data:(await alto(z, x, y)).slice(0)}; });
  maplibregl.addProtocol("vesletra", async p => ({data:(await traer(p.url.slice(11))).slice(0)})); }
const alto = (z, x, y) => tener(`rel/${REL}/${z}/${x}/${y}`, () => Relieve.cuadro(z, x, y));
const url = t => { registrar(); return `ves://${corte ? "c" : "t"}/{z}/{x}/{y}/${t}`; }, entera = t => { registrar(); return `ves://t/{z}/{x}/{y}/${t}`; }, letras = t => { registrar(); return "vesletra://" + t; };
const relieve = z => { registrar(); return {...Relieve.fuente(z), tiles:[`vesrel://${corte ? "c" : "t"}/{z}/{x}/{y}`]}; };
function cortar(m, v){ if (corte === v) return; corte = v; for (const id of Object.keys(m.getStyle().sources)) { const q = m.getSource(id), t = q?.tiles?.[0]; if (t && /^ves(rel)?:\/\//.test(t)) q.setTiles([t.replace(/^(ves(?:rel)?:\/\/)\w/, "$1" + (v ? "c" : "t"))]); } }

// ---------- ahead ----------
function lista(z){ const o = [], xs = anillos.flat().map(p => p[0]), ys = anillos.flat().map(p => p[1]), n = 2 ** z, X = l => Math.floor((l + 180) / 360 * n), Y = l => { const s = Math.sin(l * Math.PI / 180); return Math.floor((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n); };
  for (let x = X(Math.min(...xs)); x <= X(Math.max(...xs)); x++) for (let y = Y(Math.max(...ys)); y <= Y(Math.min(...ys)); y++) if (toca(z, x, y)) o.push([z, x, y]); return o; }
let turno = 0;
// qs: ["rel" or an address with {z} {x} {y}], zooms: from far to near. Few at a time: what the map asks for goes first
async function adelantar(qs, zooms, ocupado = () => false, a = 6){ const yo = ++turno; if (navigator.connection?.saveData) return;
  const cola = zooms.flatMap(z => qs.flatMap(q => z > (q.hasta || 99) ? [] : lista(z).map(t => [q.u, ...t])));
  await Promise.all(Array.from({length:a}, async () => { for (let t; yo === turno && (t = cola.shift());) { const [u, z, x, y] = t; while (yo === turno && (document.hidden || ocupado())) await new Promise(ok => setTimeout(ok, 250));
    await (u === "rel" ? alto(z, x, y) : traer(u.replace("{z}", z).replace("{x}", x).replace("{y}", y))).catch(() => {}); } })); }

// ---------- NOAA's saved images: they never change once published. The store keeps the last day and a half ----------
const cajonG = abre(CAJON_G);
async function guardada(u){ const c = await cajonG, g = await c?.match(u).catch(() => null); if (g) return g; const r = await fetch(u); if (r.ok) c?.put(u, r.clone()).catch(() => {}); return r; }
async function limpiar(){ const c = await cajonG, ya = Date.now() - 36 * 36e5; for (const q of await c?.keys() || []) { const t = q.url.match(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/); if (!t || Date.UTC(+t[1], t[2] - 1, +t[3], +t[4], +t[5]) < ya) c.delete(q); } }
setTimeout(() => limpiar().catch(() => {}), 2e4);

return {region:r => { anillos = r; TOCA.clear(); }, ligero:LIGERO, url, entera, letras, relieve, cortar, adelantar, traer, guardada, lista};
})();
