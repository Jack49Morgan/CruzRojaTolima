// Service worker: shows the rain alerts pushed by .github/workflows/alertas-lluvia.yml.
// The dashboard is never cached (it always loads fresh data). Only the Planificación de operativo page keeps a copy
// of itself, its plan files and the map tiles already seen, so a shared plan still opens in the field without signal.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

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
const OP_CACHE = "operativo-v14", OP_TILES = "operativo-mapas-v1", OP_MAX_TILES = 3000;
const isPlannerAsset = u => u.origin === self.location.origin && /\/(operativo\.html|operativo\.js|opexport\.js|opdem\.js|mapadd\.js|incstore\.js|fecha-dmy\.js|voluntario-cr\.js|icon-192\.png|veredas\.js|vendor\/(supabase|leaflet-geoman|proj4|geotiff)[^/]*\/?.*)$/.test(u.pathname);
const isPlanFile = u => /\/storage\/v1\/object\/sign\/operativos\//.test(u.pathname);
const isLib = u => u.host === "cdnjs.cloudflare.com" && /\/leaflet\//.test(u.pathname);
const isTile = u => /(^|\.)(arcgisonline\.com|tile\.openstreetmap\.org|tile\.opentopomap\.org)$/.test(u.host);
async function fromPlanner(e){
  if (e.request.mode === "navigate") return /\/operativo\.html$/.test(new URL(e.request.url).pathname);
  const c = e.clientId && await self.clients.get(e.clientId);
  return !!c && /\/operativo\.html/.test(c.url);
}
async function trimTiles(){ const c = await caches.open(OP_TILES), keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - OP_MAX_TILES))) await c.delete(k); }
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (!(isPlannerAsset(u) || isPlanFile(u) || isLib(u) || isTile(u))) return;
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
    try { const r = await fetch(e.request); if (r.ok) cache.put(e.request, r.clone()); return r; }
    catch (err) { const hit = await cache.match(e.request, {ignoreSearch:e.request.mode === "navigate"}); if (hit) return hit; throw err; }
  })());
});
