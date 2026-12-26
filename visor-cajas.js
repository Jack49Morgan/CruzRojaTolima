/* ⛶ Pantalla completa y cajas plegables del Visor de lluvia 3D (Jack 2026-12-26).
   Pantalla completa: the map and its time bar alone. The browser's own full screen where there is one; an iPhone has none, so there the page
   only hides the rest. Folding: the two side panels, the layer groups (details[data-g], written by visor-lluvia.js), each h3 section of the right
   panel, the buttons over the map, the weather box, the "Real / Dibujo" note (folded it still says so) and the time bar. What is folded is remembered.
   A new layer group or a new h3 written in #punto folds without doing anything else.
   Usage: Cajas.grupo(name, default) → open?; Cajas.cerrada("der") → is that side panel out of sight?; Cajas.abrir("der"); Cajas.salir() → true if it left full screen;
   Cajas.cambio(f): f(zoom steps the map gained, or lost on leaving), so the map fills the room it has */
window.Cajas = (() => {
"use strict";
const $ = s => document.querySelector(s), K = "satTolima.visor.cajas", B = document.body, ancha = () => innerWidth > 900;
let P = {}; try { P = JSON.parse(localStorage.getItem(K)) || {}; } catch {}
const guardar = () => { try { localStorage.setItem(K, JSON.stringify(P)); } catch {} };
let llena = false, alCambiar = null, alto = 0; const sesion = {};   // in full screen the panels and the bar start folded, without changing what is remembered
const plegada = k => llena && k in sesion ? sesion[k] : k in P ? !!P[k] : !ancha() && (k === "bot" || k === "cli");   // on a phone the buttons would cover the map: they start folded
const CAJA = {izq:["#izq", "el panel de capas"], der:["#der", "el panel de lluvia"], bot:[".flota", "los botones del mapa"], cli:["#clima", "el estado del tiempo"], avi:["#aviso", "la nota"], bar:[".barra", "la barra de tiempo"]};
function pintar(){ for (const [k, [q, n]] of Object.entries(CAJA)) { const v = plegada(k); $(q).classList.toggle("pleg", v); document.querySelectorAll(`[data-pl="${k}"]`).forEach(b => { b.setAttribute("aria-expanded", !v); b.title = `${v ? "Mostrar" : "Plegar"} ${n}`; b.setAttribute("aria-label", b.title); }); }
  B.classList.toggle("sin-izq", plegada("izq")); B.classList.toggle("sin-der", plegada("der")); B.classList.toggle("llena", llena);
  const b = $("#llena"); b.setAttribute("aria-pressed", llena); b.firstChild.data = llena ? "✕" : "⛶"; b.lastChild.textContent = llena ? " Salir de pantalla completa" : " Pantalla completa"; b.title = b.lastChild.textContent.trim(); b.setAttribute("aria-label", b.title); }
function plegar(k, v){ if (llena && k in sesion) sesion[k] = v; else { P[k] = v ? 1 : 0; guardar(); } pintar(); }
function pantalla(v){ if (v === llena) return; const map = $(".mapwrap"), h0 = map.clientHeight; llena = v; for (const k in sesion) delete sesion[k]; if (v) Object.assign(sesion, {izq:true, der:true, bar:true}); document.querySelectorAll("aside.ver .cerrar").forEach(b => b.click()); pintar();
  const e = document.documentElement; if (v) (e.requestFullscreen?.({navigationUI:"hide"}) || e.webkitRequestFullscreen?.())?.catch?.(() => {}); else if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  setTimeout(() => { const f = v ? Math.log2(map.clientHeight / h0) : -alto; alto = v ? f : 0; alCambiar?.(f); }, 350); }
for (const q of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(q, () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) pantalla(false); });

// ---------- the sections of the right panel: from each h3 to the next heading ----------
const clave = h => "h:" + (h.dataset.pk ||= [...h.childNodes].filter(n => !n.classList?.contains("plh")).map(n => n.textContent).join("").replace(/[\d.,:/]+/g, "").trim().slice(0, 40));
function seccion(h){ const v = !!P[clave(h)]; h.classList.toggle("pleg", v); h.querySelector(".plh").setAttribute("aria-expanded", !v); for (let e = h.nextElementSibling; e && !/^H[23]$/.test(e.tagName) && !e.querySelector("h3"); e = e.nextElementSibling) e.classList.toggle("plo", v); }
function secciones(){ for (const h of document.querySelectorAll("#punto h3")) { if (!h.querySelector(".plh")) { const k = clave(h), b = document.createElement("button"); b.type = "button"; b.className = "plh"; b.setAttribute("aria-label", "Mostrar o plegar: " + k.slice(2)); h.append(b); } seccion(h); } }
new MutationObserver(secciones).observe($("#punto"), {childList:true, subtree:true});
$("#punto").addEventListener("click", e => { const h = e.target.closest("h3"), b = e.target.closest("button"); if (!h || b && !b.classList.contains("plh")) return; P[clave(h)] = P[clave(h)] ? 0 : 1; guardar(); secciones(); });

// ---------- the layer groups ----------
$("#capas").addEventListener("click", e => { const s = e.target.closest("summary"), d = s?.parentElement; if (!d?.dataset.g) return; P["g:" + d.dataset.g] = d.open ? 0 : 1; guardar(); });

document.addEventListener("click", e => { const b = e.target.closest("[data-pl]"); if (b) plegar(b.dataset.pl, !plegada(b.dataset.pl)); });
$("#llena").onclick = () => pantalla(!llena);
pintar();
return {grupo:(n, defecto = true) => { const v = P["g:" + n]; return v === undefined ? defecto : !!v; }, cerrada:k => !ancha() || plegada(k), abrir:k => { if (ancha() && plegada(k)) plegar(k, false); }, cambio:f => { alCambiar = f; }, salir:() => llena ? (pantalla(false), true) : false};
})();
