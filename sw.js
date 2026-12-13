// Service worker: shows the rain alerts pushed by .github/workflows/alertas-lluvia.yml.
// The dashboard is never cached (it always loads fresh data). Only the Planificación de operativo page keeps a copy
// of itself, its plan files and the map tiles already seen, so a shared plan still opens in the field without signal.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  // pieces of the 3D model of Ibagué that were saved by mistake with the map tiles (large): out
  try { const c = await caches.open("operativo-mapas-v1");
    for (const k of await c.keys()) if (/\/\/3d-[^/]*falconprecision\.co\//.test(k.url)) await c.delete(k); } catch {}
  await self.clients.claim();
})()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || "Cruz Roja Tolima", {
    body: d.body || "", tag: d.tag, renotify: !!d.tag, icon: "icon-192.png", badge: "icon-192.png",
    data: {url: new URL(d.url || "./", self.registration.scope).href},
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    for (const w of wins) if (w.url.startsWith(self.registration.scope) && "navigate" in w) {
      await w.focus(); return w.navigate(url);
    }
    return self.clients.openWindow(url);
  })());
});

// ---- Planificación de operativo without signal ----
const OP_CACHE = "operativo-v17", OP_TILES = "operativo-mapas-v1", OP_MAX_TILES = 3000;
// everything of this site that the planner page loads (its code, icons, layers): fresh with signal, the saved copy without
const isPlannerAsset = u => u.origin === self.location.origin && (/\/operativo\.html$/.test(u.pathname) || /\.(js|mjs|css|png|svg|jpg|webp|json|geojson|wasm|woff2?)$/.test(u.pathname));
const isPlanFile = u => /\/storage\/v1\/object\/sign\/operativos\//.test(u.pathname);
const isLib = u => (u.host === "cdnjs.cloudflare.com" && /\/leaflet\//.test(u.pathname)) || u.host === "fonts.googleapis.com" || u.host === "fonts.gstatic.com" || (u.host === "cdn.jsdelivr.net" && /\/npm\/[^/]+@\d/.test(u.pathname));
// map tiles (falconprecision: only the 2D orthophoto tiles of Ibagué, never the 3D model of 3d-ibague-col, which is large and changes)
const isTile = u => /(^|\.)(arcgisonline\.com|tile\.openstreetmap\.org|tile\.opentopomap\.org)$/.test(u.host)
  || (/^xyz[^.]*\.falconprecision\.co$/.test(u.host) && /\.png$/.test(u.pathname));
// Only the planner's own tabs go through this worker. Every other page of the site (tablero, Análisis, calendario…) is left
// alone: before, each of their requests (thousands of map tiles) passed through here, and in Firefox, with several tabs
// open, that could leave a page white while it waited. The planner tabs are known without waiting: the navigation gives the
// new tab's id (resultingClientId), and the page also says "planner" when it starts (after this worker restarts it forgets).
const plannerIds = new Set(); let navSinId = 0;
const isPlannerNav = e => e.request.mode === "navigate" && /\/operativo\.html$/.test(new URL(e.request.url).pathname);
self.addEventListener("message", e => { if (e.data === "planner" && e.source && e.source.id) plannerIds.add(e.source.id); });
async function fromPlanner(e){
  if (isPlannerNav(e)) return true;
  if (plannerIds.has(e.clientId)) return true;
  // a browser without resultingClientId: just after opening the planner, ask which tab it is
  const c = e.clientId && await self.clients.get(e.clientId);
  const si = !!c && /\/operativo\.html/.test(c.url); if (si) plannerIds.add(e.clientId); return si;
}
// should this request be answered here at all? decided at once, without waiting
const forPlanner = e => isPlannerNav(e) || plannerIds.has(e.clientId) || (navSinId && Date.now() - navSinId < 20000 && !!e.clientId);
async function trimTiles(){ const c = await caches.open(OP_TILES), keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - OP_MAX_TILES))) await c.delete(k); }
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (!(isPlannerAsset(u) || isPlanFile(u) || isLib(u) || isTile(u))) return;
  if (isPlannerNav(e)) { if (e.resultingClientId) plannerIds.add(e.resultingClientId); else navSinId = Date.now(); }
  if (!forPlanner(e)) return;   // not the planner: the browser fetches it as if there were no worker
  e.respondWith((async () => {
    if (!(await fromPlanner(e))) return fetch(e.request);
    if (isPlanFile(u) || isLib(u) || isTile(u)) {
      // plan files never change at the same path (the signature in ?token= does), tiles and libraries hardly do: cache first
      const cache = await caches.open(isTile(u) ? OP_TILES : OP_CACHE), key = isPlanFile(u) ? u.origin + u.pathname : e.request;
      const hit = await cache.match(key); if (hit) return hit;
      const r = await fetch(e.request);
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
