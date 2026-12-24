// Service worker of the Planificación de operativo page only (registered with scope "./operativo.html").
// It keeps a copy of the page, its code, its plan files and the map tiles already seen, so a shared plan still
// opens in the field without signal. Every other page of the site is outside its scope and never passes through it.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

const OP_CACHE = "operativo-app-v1", OP_TILES = "operativo-mapas-v2", OP_MAX_TILES = 3000;
// everything of this site that the planner page loads (its code, icons, layers): fresh with signal, the saved copy without
const isPlannerAsset = u => u.origin === self.location.origin && (/\/operativo\.html$/.test(u.pathname) || /\.(js|mjs|css|png|svg|jpg|webp|json|geojson|wasm|woff2?)$/.test(u.pathname));
const isPlanFile = u => /\/storage\/v1\/object\/sign\/operativos\//.test(u.pathname);
const isLib = u => (u.host === "cdnjs.cloudflare.com" && /\/leaflet\//.test(u.pathname)) || u.host === "fonts.googleapis.com" || u.host === "fonts.gstatic.com" || (u.host === "cdn.jsdelivr.net" && /\/npm\/[^/]+@\d/.test(u.pathname));
// map tiles (falconprecision: only the 2D orthophoto tiles of Ibagué, never the 3D model of 3d-ibague-col, which is large and changes)
const isTile = u => /(^|\.)(arcgisonline\.com|tile\.openstreetmap\.org|tile\.opentopomap\.org)$/.test(u.host)
  || (/^xyz[^.]*\.falconprecision\.co$/.test(u.host) && /\.png$/.test(u.pathname));
async function trimTiles(){ const c = await caches.open(OP_TILES), keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - OP_MAX_TILES))) await c.delete(k); }
// A tile asked for by the 2D map (<img>, "no-cors") comes back "opaque": the browser shows it but refuses to hand it to code. Kept
// like that, the 3D view and the image export got an error for every tile already seen in 2D (blurry or blank map). So tiles
// are always asked for with CORS (all these servers allow it), and an opaque copy from before is never given to a CORS request.
const pedirTesela = req => fetch(req.url, {mode:"cors", credentials:"omit", referrer:req.referrer || undefined, signal:req.signal}).catch(err => {
  if (req.signal?.aborted || req.mode === "cors") throw err; return fetch(req); });
const sirve = (hit, req) => hit && !(hit.type === "opaque" && req.mode === "cors");
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (!(isPlannerAsset(u) || isPlanFile(u) || isLib(u) || isTile(u))) return;
  e.respondWith((async () => {
    if (isPlanFile(u) || isLib(u) || isTile(u)) {
      // plan files never change at the same path (the signature in ?token= does), tiles and libraries hardly do: cache first
      const cache = await caches.open(isTile(u) ? OP_TILES : OP_CACHE), key = isPlanFile(u) ? u.origin + u.pathname : e.request;
      const hit = await cache.match(key); if (sirve(hit, e.request)) return hit;
      const r = await (isTile(u) ? pedirTesela(e.request) : fetch(e.request));
      if (r.ok || r.type === "opaque") { cache.put(key, r.clone()); if (isTile(u) && Math.random() < .02) trimTiles(); }
      return r;
    }
    // the page and its code: fresh when there is signal, the saved copy when there is not
    const cache = await caches.open(OP_CACHE);
    // weak signal: if the network takes more than 6 s and there is a saved copy, use the copy
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    const copia = () => cache.match(e.request, {ignoreSearch:e.request.mode === "navigate"});
    try { return await Promise.race([net, new Promise((ok, no) => setTimeout(async () => { const hit = await copia(); hit ? ok(hit) : net.then(ok, no); }, 6000))]); }
    catch (err) { const hit = await copia(); if (hit) return hit; throw err; }
  })());
});
