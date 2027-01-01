/* Cajas plegables y botón Compartir de 🌎 Sismos en 3D (sismos3d.html). Jack's rule: every box folds, on every page.
   What is folded is remembered on this device, apart for phone and computer. Cajas3D.abrir("izq") opens a box for what was just chosen in the picture. */
window.Cajas3D = (() => {
"use strict";
const K = "satTolima.sismos3d.cajas", movil = matchMedia("(max-width:860px)"), CAJAS = {izq: "el recorrido", der: "los controles", abajo: "la barra de tiempo"};
let P = {}; try { P = JSON.parse(localStorage.getItem(K)) || {}; } catch {}
const clave = k => (movil.matches ? "m." : "c.") + k;
function pintar() { for (const [k, n] of Object.entries(CAJAS)) { const e = document.getElementById(k), b = e.querySelector(".plg"), v = !!P[clave(k)], abajo = k === "abajo" || k === "izq" && movil.matches;
  e.classList.toggle("pleg", v); b.textContent = v !== abajo ? "▾" : "▴"; b.title = `${v ? "Mostrar" : "Plegar"} ${n}`; b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(!v)); } }
function plegar(k, v) { P[clave(k)] = v ? 1 : 0; try { localStorage.setItem(K, JSON.stringify(P)); } catch {} pintar(); dispatchEvent(new Event("resize")); }
for (const k of Object.keys(CAJAS)) document.querySelector(`#${k} .plg`).onclick = () => plegar(k, !P[clave(k)]);
movil.addEventListener("change", pintar); pintar();
// on a phone the tour sits right above the time bar, whatever its height
const ab = document.getElementById("abajo"); new ResizeObserver(() => document.documentElement.style.setProperty("--ab", ab.offsetHeight + "px")).observe(ab);

if (new URLSearchParams(location.search).has("solo")) document.documentElement.classList.add("solo");
document.getElementById("bComp").onclick = () => SinLogos.compartir({titulo: "Compartir Sismos en 3D", texto: "Quien abra el enlace ve solo esta página, sin el tablero. No necesita cuenta y no puede cambiar nada.", con: "mapas/sismos-3d/", sin: "mapas/sismos-3d/ver/"});
return {abrir: k => { if (P[clave(k)]) plegar(k, false); }};
})();
