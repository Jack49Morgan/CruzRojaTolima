/* 🔄 Reinicio de los gráficos en el Visor de lluvia 3D (2026-12-26).
   When the computer or the phone resets its graphics (after sleep, short of memory, another app), the browser drops everything drawn with WebGL.
   MapLibre brings back its own layers but not ours (3D clouds, drops, rain gauges, the block), nor the relief: the box stayed ticked and nothing was drawn.
   So the page starts again by itself, on the same view, moment, period and point. Only what was open on top is lost (pop-up, relief cut, river traced).
   With MAX resets in 5 minutes it stops and leaves a button, so a computer without enough graphics memory does not restart for ever.
   Usage: Reinicio.vuelta() → {S, camara, pt} once after a restart, or null; Reinicio.vigilar(map, S) */
window.Reinicio = (() => {
"use strict";
const K = "satTolima.visor.reinicio", MAX = 3, leer = () => { try { return JSON.parse(sessionStorage.getItem(K)) || {}; } catch { return {}; } }, poner = v => { try { sessionStorage.setItem(K, JSON.stringify(v)); return true; } catch { return false; } };
function vuelta(){ const {ves = [], q} = leer(); if (!q) return null; poner({ves}); return Date.now() - ves.at(-1) < 6e5 ? q : null; }
function vigilar(m, S){
  let caido = false;
  function empezar(){ if (!caido) return; if (document.hidden) return document.addEventListener("visibilitychange", empezar, {once:true}); caido = false;
    const ves = (leer().ves || []).filter(t => Date.now() - t < 3e5), {pt, marcar, ...s} = S, c = m.getCenter(), q = {S:s, camara:{center:[c.lng, c.lat], zoom:m.getZoom(), pitch:m.getPitch(), bearing:m.getBearing()}, pt:pt && [pt.la, pt.lo]};
    if (poner({ves:[...ves, Date.now()], q}) && ves.length < MAX) return location.reload();
    const e = document.querySelector("#carga"), b = document.createElement("button"); b.type = "button"; b.className = "b"; b.textContent = "Volver a cargar"; b.onclick = () => location.reload(); e.textContent = "Este equipo reinició los gráficos varias veces. Cierre otras ventanas y vuelva a cargar."; e.append(document.createElement("br"), b); }
  m.on("webglcontextlost", () => { caido = true; const e = document.querySelector("#carga"); e.textContent = "El equipo reinició los gráficos. Recuperando el mapa…"; e.classList.remove("ya"); setTimeout(empezar, 4000); });
  m.on("webglcontextrestored", empezar);
}
return {vuelta, vigilar};
})();
