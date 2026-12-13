// Service worker of the whole site: only shows the rain alerts pushed by .github/workflows/alertas-lluvia.yml.
// It has NO fetch handler on purpose: with one, every request of every page (thousands of map tiles) had to pass
// through the worker, and in Firefox a busy worker left pages white or stuck on "Cargando datos…" (2026-12-13).
// The Planificación de operativo page has its own worker, sw-operativo.js, whose scope is only operativo.html.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => {
  e.waitUntil(self.clients.claim());
  // the planner's old copies lived here (now in sw-operativo.js, with new names): removed without holding anything up
  caches.keys().then(ks => ks.filter(k => /^operativo-(v\d+|mapas-v1)$/.test(k)).forEach(k => caches.delete(k))).catch(() => {});
});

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
