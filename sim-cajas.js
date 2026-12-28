/* ⛶ Pantalla completa y cajas plegables de las simulaciones (Jack 2026-12-27: every box on the map has to be collapsible, on the phone they hid the view).
   Used by simulacion.html and simulacion-*.html; goes after the page's own scripts. On a phone every box starts folded to a small chip (with the phone on its side, the time bar too); on a computer they start open.
   What is folded is remembered on this device, apart for phone and computer. In full screen all of them start folded, without changing what is remembered.
   · A box that only shows something (clock, wind, legend, subtitle, alert): a tap anywhere on it folds or opens it. List: CAJAS.
   · A box with buttons inside: <div data-caja="key"><button type="button" class="cjt">Title</button>…</div> (simulacro3d.js), also if it is added later.
   · 👁 hides all of them at once; ⛶ leaves only the map and the time bar. The iPhone has no full screen of its own: there the page only hides the rest. */
(() => {
"use strict";
const wrap = document.querySelector(".mapwrap"), tl = document.querySelector("#tl"), raiz = document.documentElement; if (!wrap || !tl) return;
const movil = matchMedia("(max-width:820px),(max-height:500px)"), bajo = matchMedia("(max-height:500px)"), K = "satTolima.sim.cajas";
let P = {}; try { P = JSON.parse(localStorage.getItem(K)) || {}; } catch {}
let llena = false, limpio = false, sesion = {};
const clave = k => (movil.matches ? "m." : "c.") + k;
const plegada = k => llena ? sesion[k] ?? true : k === "bar" ? !!(P[clave(k)] ?? bajo.matches) : k === "sub" || k === "alerta" ? !!P[clave(k)] : clave(k) in P ? !!P[clave(k)] : movil.matches;
// key: [selector, name]. The subtitle and the alert are the story of the simulation: they start open, also in full screen
const CAJAS = {reloj:[".reloj", "la hora y los datos"], emb:[".emb", "el emblema"], rosa:[".rosa", "el viento"], leyv:[".leyv", "la leyenda del viento"], leyc:[".leyc", "la leyenda"], s2m:[".s2m", "la fecha de la foto"], inset:["#inset", "el mapa del sismo"], sub:["#sub", "el texto"], alerta:["#alerta", "la alerta"]};

const css = document.createElement("style"); css.textContent = `
.cjb{position:absolute;z-index:3;right:10px;top:108px;display:flex;flex-direction:column;gap:6px}.cjb.enc{z-index:999}.mapwrap:has(#map3d:not([hidden])) .cjb.enc{z-index:1002}
.cjb button{width:36px;height:36px;padding:0;border:0;border-radius:8px;background:#fff;color:#1d2430;font:600 18px/1 system-ui,sans-serif;box-shadow:0 1px 5px #0005;cursor:pointer}.cjb button[aria-pressed=true]{background:#1d2430;color:#fff}
.cja{cursor:pointer;pointer-events:auto!important;-webkit-tap-highlight-color:transparent}.cja.sub{visibility:hidden;transition:opacity .5s,visibility .5s}.cja.sub.on{visibility:visible}
.reloj.cja::after,.rosa.cja::after,.leyv.cja::after,.leyc.cja::after,#inset.cja::after,.sub.cja::after,.alerta.cja::after{content:"▴";font-size:11px;line-height:1;opacity:.75}
.reloj.cja::after,.rosa.cja::after,.leyv.cja::after,.leyc.cja::after,#inset.cja::after{position:absolute;right:8px;top:8px}.sub.cja::after,.alerta.cja::after{margin-left:6px}
.cja.pleg::after{content:"▾"!important;position:static!important}
.reloj.pleg{display:flex;align-items:baseline;gap:7px;min-width:0;padding:6px 10px;border-radius:9px}.reloj.pleg .d{font-size:12px}.reloj.pleg .h{font-size:16px}.reloj.pleg :is(.m,.o){display:none}
.emb.pleg{width:34px;height:34px;border-radius:8px}
.rosa.pleg{display:flex;align-items:center;gap:5px;width:auto;padding:3px 9px 3px 5px;border-radius:9px}.rosa.pleg svg{width:26px;height:26px;margin:0}.rosa.pleg :is(br,span){display:none}
:is(.leyv,.leyc,#inset).pleg{width:auto;font-size:0;padding:7px 10px;border-radius:9px}:is(.leyv,.leyc,#inset).pleg>*{display:none!important}:is(.leyv,.leyc).pleg::before{content:"Leyenda ";font-size:12px;font-weight:600}#inset.pleg::before{content:"Sismo ";font-size:12px;font-weight:600}:is(.leyv,.leyc,#inset).pleg::after{font-size:11px}
.s2m.pleg{font-size:0;padding:7px 10px}.s2m.pleg::before{content:"🛰️ ▾";font-size:12px}
.sub.pleg{font-size:0;padding:7px 11px}.sub.pleg>*{display:none}.sub.pleg::before{content:"💬 Texto";font-size:12px;font-weight:600}.sub.pleg::after{font-size:11px}
.alerta.pleg{font-size:0!important;padding:6px 10px!important}.alerta.pleg::before{content:"🔔";font-size:14px}.alerta.pleg::after{font-size:11px}
.cjt{display:inline-flex;align-items:center;gap:5px;border:0!important;background:none!important;color:inherit!important;padding:2px 3px!important;font:700 12px/1.3 system-ui,sans-serif!important;cursor:pointer}.cjt::after{content:"▴";font-size:10px;opacity:.7}.pleg>.cjt::after{content:"▾"}[data-caja].pleg>:not(.cjt){display:none!important}
.vistas .cjv{order:-1;position:sticky;left:0;z-index:1;background:#1d2430;color:#fff}.vistas .cjv::after{content:" ▴";font-size:10px}.vistas.pleg .cjv::after{content:" ▾"}.vistas.pleg>:not(.cjv){display:none}
.limpio :is(.reloj,.emb,.rosa,.leyv,.leyc,.s2m,.sub,.alerta,.vistas,#inset,.vtog,.s3ui,.tabctl,.lgd){display:none!important}
#tl{position:relative}#tl .cjf{position:absolute;right:8px;top:9px;width:32px;height:34px;padding:0;border:1px solid #3a4456;border-radius:8px;background:#242c3a;color:#fff;cursor:pointer;font:600 13px/1 system-ui,sans-serif}#tl>.row{padding-right:36px}
#tl.pleg{display:flex;flex-direction:row;align-items:center;gap:10px;padding:6px 48px max(6px,env(safe-area-inset-bottom)) 10px}#tl.pleg .cjf{top:7px}
#tl.pleg>.row{flex:none;flex-wrap:nowrap;padding:0}#tl.pleg>.row>:not(#play,.now),#tl.pleg>#ticks{display:none!important}#tl.pleg #play{width:38px;min-width:0;height:34px;padding:0;font-size:0}#tl.pleg #play::before{content:attr(data-ic);font-size:15px}
#tl.pleg .now{font-size:13px;min-width:0;white-space:nowrap}#tl.pleg #slider{flex:1;width:0;min-width:0}#tl.pleg .graf{flex:1;height:46px;margin:0;min-width:0}
.llena body{height:100vh;height:100dvh;overflow:hidden}.llena body>header,.llena #side{display:none!important}.llena .main{overflow:hidden}.llena .mapcol{flex:1!important;padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);background:#10151f}.llena .mapwrap{flex:1!important;height:auto!important}.llena #tl{padding-bottom:max(8px,env(safe-area-inset-bottom))}
@media (pointer:coarse){.cjb button{width:40px;height:40px}.cjt{min-height:30px;padding:2px 6px!important}}
@media (max-width:820px),(max-height:500px){
  .emb.pleg~.reloj{left:50px}.emb.pleg~.reloj.pleg~.rosa{top:50px}.reloj.pleg{top:8px}
  #inset{right:58px}#play{min-width:112px}
  .mapwrap:has(#map3d:not([hidden])) .vtog{left:8px}.s3ui{flex-flow:row wrap;align-items:flex-start;left:8px;max-width:calc(100% - 66px);max-height:calc(100% - 56px);overflow:auto}.s3ui>.pleg{padding:2px 5px}.s3ui>:not(.pleg){flex:1 0 100%}
  .maplibregl-popup-content,.leaflet-popup-content{max-height:42vh;overflow:auto}
}
@media (max-height:500px){.cjb{flex-direction:row}.vistas:not(.pleg){z-index:5}.maplibregl-ctrl-scale{display:none}}`; document.head.append(css);

// ---------- what each box looks like now ----------
function pintar(){
  for (const [k, [q, n]] of Object.entries(CAJAS)) { const e = wrap.querySelector(q); if (e) poner(e, e, k, n); }
  for (const e of wrap.querySelectorAll("[data-caja]")) { const b = e.querySelector(".cjt"); poner(e, b, e.dataset.caja, b.textContent.toLowerCase()); }
  const v = wrap.querySelector("#vistas"), cv = v?.querySelector(".cjv"); if (cv) poner(v, cv, "vistas", "las vistas");
  poner(tl, bar, "bar", "la barra de tiempo"); bar.textContent = plegada("bar") ? "▴" : "▾";
  wrap.classList.toggle("limpio", limpio); raiz.classList.toggle("llena", llena);
  boton(ojo, limpio, "👁", "👁", limpio ? "Mostrar las cajas" : "Ocultar todas las cajas"); boton(pant, llena, "⛶", "✕", llena ? "Salir de pantalla completa" : "Pantalla completa");
}
function poner(e, b, k, n){ const v = plegada(k), t = `${v ? "Mostrar" : "Plegar"} ${n}`; e.classList.toggle("pleg", v); b.setAttribute("aria-expanded", !v); if (b.title !== t) b.title = t; }
function boton(b, v, no, si, t){ b.textContent = v ? si : no; b.setAttribute("aria-pressed", v); b.title = t; b.setAttribute("aria-label", t); }
const mide = () => dispatchEvent(new Event("resize"));   // the pages redraw their charts, and Leaflet measures again
function plegar(k, v){
  const pon = (q, x) => { if (llena) sesion[q] = x; else P[clave(q)] = x ? 1 : 0; };
  pon(k, v); const e = wrap.querySelector(`[data-caja="${k}"]`);
  if (!v && e && movil.matches) for (const o of e.parentElement.querySelectorAll("[data-caja]")) if (o !== e) pon(o.dataset.caja, true);   // on a phone one at a time
  if (!llena) try { localStorage.setItem(K, JSON.stringify(P)); } catch {}
  pintar(); if (k === "bar") mide();
}

// ---------- the buttons ----------
const nuevo = (c, en) => { const b = document.createElement("button"); b.type = "button"; b.className = c; en.append(b); return b; };
const caja = document.createElement("div"); caja.className = "cjb" + (document.querySelector("#map3d") ? " enc" : ""); wrap.append(caja);
const pant = nuevo("", caja), ojo = nuevo("", caja), bar = nuevo("cjf", tl);
ojo.onclick = () => { limpio = !limpio; pintar(); }; bar.onclick = () => plegar("bar", !plegada("bar")); pant.onclick = () => pantalla(!llena);
function pantalla(v){ if (v === llena) return; llena = v; limpio = false; sesion = {sub:plegadaSiempre("sub"), alerta:plegadaSiempre("alerta")}; pintar();
  if (v) (raiz.requestFullscreen?.({navigationUI:"hide"}) || raiz.webkitRequestFullscreen?.())?.catch?.(() => {}); else if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  mide(); setTimeout(mide, 350); }
const plegadaSiempre = k => !!P[clave(k)];
for (const q of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(q, () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) pantalla(false); });
addEventListener("keydown", e => { if (e.key === "Escape" && llena && !document.querySelector("dialog[open]")) pantalla(false); });

for (const [k, [q]] of Object.entries(CAJAS)) { const e = wrap.querySelector(q); if (!e) continue; e.classList.add("cja"); e.tabIndex = 0; if (k !== "sub") e.setAttribute("role", "button");
  e.addEventListener("click", () => plegar(k, !plegada(k))); e.addEventListener("keydown", x => { if (x.key !== "Enter" && x.code !== "Space") return; x.preventDefault(); x.stopPropagation(); plegar(k, !plegada(k)); }); }
wrap.addEventListener("click", e => { const b = e.target.closest(".cjt"), k = b?.closest("[data-caja]")?.dataset.caja; if (k) plegar(k, !plegada(k)); });

// the pages write these later: the views, the panel of the 3D view, and the alert (which gets its class again on every step)
const vistas = wrap.querySelector("#vistas"), conVistas = () => { if (!vistas.children.length || vistas.querySelector(".cjv")) return; const b = nuevo("cjv", vistas); b.textContent = "Vistas"; b.onclick = e => { e.stopPropagation(); plegar("vistas", !plegada("vistas")); }; pintar(); };   // last in the row: the pages look for the first button
if (vistas) { new MutationObserver(conVistas).observe(vistas, {childList:true}); conVistas(); }
const m3 = document.querySelector("#map3d"); if (m3) new MutationObserver(pintar).observe(m3, {childList:true});
const al = wrap.querySelector("#alerta"); if (al) new MutationObserver(() => { if (!al.classList.contains("cja") || al.classList.contains("pleg") !== plegada("alerta")) { al.classList.add("cja"); al.classList.toggle("pleg", plegada("alerta")); } }).observe(al, {attributes:true, attributeFilter:["class"]});
const play = tl.querySelector("#play"), icono = () => { play.dataset.ic = [...play.textContent.trim()][0]; play.setAttribute("aria-label", play.textContent.trim().slice(2)); }; new MutationObserver(icono).observe(play, {childList:true, characterData:true, subtree:true}); icono();
for (const q of [movil, bajo]) q.addEventListener("change", pintar); pintar();
})();
