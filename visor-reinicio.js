/* 🔄 Vuelta del Visor de lluvia 3D cuando el equipo le quita los gráficos o cierra la página (2026-12-26; tabletas, Jack 2026-12-28).
   1. The computer or the tablet resets its graphics (after sleep, short of memory, another app): the browser drops everything drawn with WebGL.
      MapLibre brings back its own layers but not ours (3D clouds, drops, rain gauges, the block), nor the relief. So the page starts again by itself,
      on the same view, moment, period and point. With MAX resets in 5 minutes it stops and leaves a button.
   2. iPadOS closes the whole page (short of memory). Opened from the home screen, the app then starts on its first page, the tablero. While the
      viewer is on screen it leaves a mark every few seconds, and takes it away when the person leaves. A fresh mark found by the tablero (script in
      the <head> of index.html) or by this page means it was closed: the viewer opens again where it was.
   After either of them a phone or tablet opens in light mode for 30 minutes (Reinicio.suave: fewer pixels, less kept), and in 2D from the third time on.
   Only what was open on top is lost (pop-up, relief cut, river traced).
   Usage: Reinicio.vuelta() → {S, camara, pt} once after a restart, or null; Reinicio.vigilar(map, S); .suave 0, 1 or 2 (after vuelta); .cerrada: it was 2 */
window.Reinicio = (() => {
"use strict";
const K = "satTolima.visor.reinicio", V = "satTolima.visor.vivo", C = "satTolima.visor.caidas", MAX = 3, FRESCA = 12e4;
const leer = () => { try { return JSON.parse(sessionStorage.getItem(K)) || {}; } catch { return {}; } }, poner = v => { try { sessionStorage.setItem(K, JSON.stringify(v)); return true; } catch { return false; } };
const lee = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, pon = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const caidas = () => (lee(C) || []).filter(t => Date.now() - t < 18e5), R = {suave:0, cerrada:false};
function vuelta(){
  const {ves = [], q, en = 0} = leer(), v = lee(V); if (q) poner({ves}); pon(V, null); let r = q && Date.now() - en < 6e5 ? q : null;
  if (v && Date.now() - v.ms < FRESCA) { R.cerrada = true; r = v.q; pon(C, [...caidas(), Date.now()]); }
  const n = caidas().length; R.suave = !Teselas.ligero || !n ? 0 : n > 2 ? 2 : 1; if (r && R.suave > 1) r.S.d3 = false; return r; }
function vigilar(m, S){
  let caido = false, fuera = false, quedo = null;
  const estado = () => { const {pt, marcar, ...s} = S, c = m.getCenter(); return {S:s, camara:{center:[c.lng, c.lat], zoom:m.getZoom(), pitch:m.getPitch(), bearing:m.getBearing()}, pt:pt && [pt.la, pt.lo]}; };
  function empezar(){ if (!caido) return; if (document.hidden) return document.addEventListener("visibilitychange", empezar, {once:true}); caido = false;
    const ves = (leer().ves || []).filter(t => Date.now() - t < 3e5); pon(C, [...caidas(), Date.now()]);
    if (poner({ves:[...ves, Date.now()], q:estado(), en:Date.now()}) && ves.length < MAX) return location.reload();
    const e = document.querySelector("#carga"), b = document.createElement("button"); b.type = "button"; b.className = "b"; b.textContent = "Volver a cargar"; b.onclick = () => location.reload(); e.textContent = "Este dispositivo reinició los gráficos varias veces. Cierre otras ventanas y vuelva a cargar."; e.append(document.createElement("br"), b); }
  m.on("webglcontextlost", () => { if (fuera) return; caido = true; const e = document.querySelector("#carga"); e.textContent = "El dispositivo reinició los gráficos. Recuperando el mapa…"; e.classList.remove("ya"); setTimeout(empezar, 4000); });
  m.on("webglcontextrestored", empezar);
  if (!Teselas.ligero) return;
  const marca = () => { if (!document.hidden && !fuera) pon(V, {ms:Date.now(), q:estado()}); }; marca(); setInterval(marca, 4000);
  document.addEventListener("visibilitychange", () => document.hidden ? pon(V, null) : marca());
  // on leaving, the graphics memory is given back at once: the browser may keep the page behind the next one
  addEventListener("pagehide", () => { pon(V, null); quedo = estado(); fuera = true; m.getCanvas().getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); });
  addEventListener("pageshow", e => { if (!e.persisted) return; poner({ves:leer().ves, q:quedo, en:Date.now()}); location.reload(); });
}
return Object.assign(R, {vuelta, vigilar});
})();
