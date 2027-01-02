/* 🔑 Acceso a las páginas en prueba: solo las abre quien tenga el permiso de esa página en 🔑 Permisos (IncStore.puede; el administrador
   principal siempre). Va en el <head>, así:  <script src="acceso.js?v=4" data-pagina="nino" data-nombre="El Niño"></script>
   (claves: INC_EN_PRUEBA en incstore.js). Las versiones para compartir siguen abriendo sin cuenta: ?solo=1 (mapas/<nombre>/) y, en
   Ubicar a distancia, los enlaces con una línea (#l=, #ls=).
   Es una puerta en la página, no un candado de los datos: el sitio es estático y sus archivos son públicos.
   La página se carga detrás, invisible pero con su tamaño real, para que los mapas midan bien. */
(() => {
  const yo = document.currentScript, pagina = yo.dataset.pagina, nombre = yo.dataset.nombre;
  if (new URLSearchParams(location.search).has("solo")) return;
  if (pagina === "ubicar" && /^#ls?=/.test(location.hash)) return;
  const raiz = document.documentElement, css = document.createElement("style");
  css.textContent = `html.acc-no{overflow:hidden!important}html.acc-no body{visibility:hidden!important}
html.acc-no body *{pointer-events:none!important}
#acceso{--line:#d6dcda;--bg:#fff;--fg:#17221f;--muted:#5c6b66;visibility:visible;position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#f4f6f5;color:var(--fg);font:15px/1.45 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color-scheme:light}
#acceso>div{max-width:420px;margin:0 auto;padding:32px 16px;display:grid;gap:16px}#acceso p{margin:0}#acceso a{color:#0b2a5b}
#acceso>header{display:flex;align-items:center;gap:12px;background:#c8102e;color:#fff;border:0;border-bottom:4px solid #0b2a5b;margin:0;padding:max(10px,env(safe-area-inset-top)) 12px 10px;position:static;min-height:60px}
#acceso h1{font-size:18px;font-weight:600;margin:0;color:#fff}
#acceso header a{display:inline-flex;align-items:center;flex:none;min-height:40px;padding:0 12px;border:1px solid #ffffff8c;border-radius:8px;background:#ffffff26;color:#fff;font-weight:600;text-decoration:none}#acceso button{font:inherit;font-weight:600;background:#c8102e;color:#fff;border:0;border-radius:8px;padding:9px 16px;cursor:pointer}`;
  document.head.append(css); raiz.classList.add("acc-no");
  const caja = document.createElement("div"); caja.id = "acceso";   // outside <body>, so the page behind can stay invisible
  caja.innerHTML = `<header><a href="index.html">← Tablero</a><h1></h1></header><div><div data-c>Verificando su cuenta…</div></div>`;
  caja.querySelector("h1").textContent = nombre; raiz.append(caja);
  const c = caja.querySelector("[data-c]"), trae = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => no(new Error("sin conexión")); document.head.append(s); });
  const abre = () => { caja.remove(); raiz.classList.remove("acc-no"); };
  const lista = document.readyState === "loading" ? new Promise(r => document.addEventListener("DOMContentLoaded", r)) : Promise.resolve();
  const revisa = async () => {
    try {
      await lista;   // some pages load incstore.js themselves
      if (typeof IncStore === "undefined") { if (!self.supabase) await trae("vendor/supabase-2.118.0.min.js"); await trae("incstore.js?v=48"); }
      await IncStore.ready().catch(() => {});
      if (!IncStore.remote) throw new Error("sin conexión");
      if (!IncStore.user()) return incLoginBox(c, () => location.reload(), "Esta página está en prueba. Inicie sesión con una cuenta que tenga el permiso.");
      if (await IncStore.puede(pagina)) return abre();
      c.textContent = "Esta página está en prueba y su cuenta no tiene acceso. El administrador principal lo asigna en 🔑 Permisos.";
    } catch { c.innerHTML = `<p>No se pudo verificar su cuenta. Esta página requiere conexión a internet.</p><p style="margin-top:12px"><button type="button">Intentar de nuevo</button></p>`;
      c.querySelector("button").onclick = () => location.reload(); }
  };
  revisa();
})();
