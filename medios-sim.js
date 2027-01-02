/* 📷 Photos and videos of the event, each at its place and hour, for a simulation (simulacion.html, 2D and 3D; simulacro3d.js places the 3D pins).
   Data: <folder>/medios.json → {"medios":[{id, tipo:"video"|"foto", archivo, mini, n (place), txt, lat, lon, hora:"2021-09-23 06:30" (Colombia), aprox:true if
   the hour is an estimate, fuente, cr:true if the emblem of the Cruz Roja is seen (not shown in the version without logos)}]}. Files in <folder>/medios/, already reduced and without metadata (tools/medios_sim.sh): this site is public, so no faces close up, plates or names.
   A pin appears at its hour. While the replay runs, the box shows each one with its sound (silent, with a button
   to turn it on, if the browser does not allow sound before the first tap), the clock waits for it (ESPERA at most) and the
   automatic camera goes there; with the box folded nothing waits and it stays as a chip with the latest one. 🔊/🔇 on the video is kept for the next ones.
   Usage: await Medios.cargar(dir, aMinuto); Medios.montar({caja, lista, ir, pausar, fecha}); Medios.hora(t, andando) on each render;
   Medios.espera() on each frame; Medios.foco() → the one being shown; el = Medios.icono(x); Medios.abrir(x). */
const Medios = (() => {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches, ESPERA = {video:12000, foto:6000}, QUEDA = 120;   // ms of the clock; simulated minutes a box stays after its hour
const CSS = `.mpin{position:relative;width:44px;height:54px;cursor:pointer}
.mpin .f{position:absolute;left:0;top:0;width:44px;height:44px;border-radius:10px;border:2.5px solid #fff;background:#1d2430 center/cover;box-shadow:0 1px 5px #0008}
.mpin::after{content:"";position:absolute;left:15px;top:43px;border:7px solid transparent;border-top:10px solid #fff;border-bottom:0}
.mpin.act .f{border-color:#c8102e}.mpin.act::after{border-top-color:#c8102e}
.mvid::before{content:"";position:absolute;z-index:1;inset:0;margin:auto;width:20px;height:20px;border-radius:50%;background:#000a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M8 6l6 4-6 4z' fill='%23fff'/%3E%3C/svg%3E") center/cover}
.medio{position:absolute;z-index:1003;right:58px;bottom:36px;width:290px;background:#fffffff7;border-radius:10px;padding:5px 8px 8px;font-size:12.5px;line-height:1.35;box-shadow:0 2px 10px #0005}
.medio[hidden]{display:none}.medio.pleg{width:auto;padding:5px 8px}
.medio .mx{position:absolute;right:4px;top:3px;width:30px;height:28px;border:0;background:none;font:600 15px/1 system-ui,sans-serif;color:#5b6574;cursor:pointer}
.medio .mv{position:relative;margin:5px 0 6px;background:#10151f;border-radius:7px;overflow:hidden;display:grid;place-items:center}
.medio :is(video,img){display:block;max-width:100%;max-height:clamp(90px,calc(var(--alto,500px) - var(--resto,220px)),360px)}.medio img{cursor:zoom-in}
.medio .ms{position:absolute;left:6px;top:6px;z-index:1;border:0;border-radius:7px;background:#000b;color:#fff;padding:6px 9px;font:600 12px system-ui,sans-serif;cursor:pointer}.medio .ms.pide{background:#c8102e}
.medio .mh{color:#5b6574}.medio .mp{display:flex;gap:6px;margin-top:6px}.medio .mp button{flex:1;border:1px solid #c9ced6;background:#fff;color:#1d2430;border-radius:7px;padding:5px 6px;font:600 12px system-ui,sans-serif;cursor:pointer}
.limpio .medio,.sin-medios .mpin{display:none!important}
.mlista{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px}
.mlista button{border:0;background:none;padding:0;text-align:left;font:inherit;font-size:12px;line-height:1.3;color:inherit;cursor:pointer}
.mlista .f{position:relative;display:block;aspect-ratio:4/3;border-radius:8px;background:#1d2430 center/cover;margin-bottom:3px}.mlista b{display:block}.mlista small{color:#5b6574}
.mgrande{border:0;padding:0;background:none;max-width:96vw;max-height:96vh}.mgrande::backdrop{background:#000c}.mgrande img{display:block;max-width:96vw;max-height:94vh;border-radius:6px;cursor:zoom-out}
.mmarca{position:absolute;top:-3px;width:7px;height:7px;margin-left:-3.5px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px #c8102e}
@media (max-width:760px),(max-height:500px){.medio{--resto:285px;left:8px;right:auto;bottom:70px;width:min(250px,calc(100% - 66px))}}
@media (max-height:500px){.medio{bottom:8px}}
@media (pointer:coarse){.medio .mx{width:38px;height:36px}.medio :is(.mp button,.ms){min-height:36px}}`;
let dir = "", lista = [], C = null, act = null, tAnt = null, corria = false, hasta = 0, aMano = false, cola = [], callado = false;   // callado = the person turned the sound off
const pines = new Map();   // id → its elements on the two maps
const archivo = a => dir + "medios/" + encodeURIComponent(a);
const cuando = x => `${x.aprox ? "≈ " : ""}${C.fecha(x.m)}${x.aprox ? " (hora estimada)" : ""}`;
const marco = (x, t) => Object.assign(document.createElement("span"), {className:"f" + (x.tipo === "video" ? " mvid" : ""), title:t || "", style:`background-image:url("${archivo(x.mini)}")`});

function icono(x){
  const d = document.createElement("div"); d.className = "mpin"; d.tabIndex = 0; d.setAttribute("role", "button"); d.setAttribute("aria-label", `${x.tipo === "video" ? "Video" : "Foto"}: ${x.n}`);
  d.append(marco(x, x.n)); const ver = e => { e.stopPropagation(); abrir(x); };
  d.addEventListener("click", ver); d.addEventListener("keydown", e => { if (e.key === "Enter" || e.code === "Space") { e.preventDefault(); ver(e); } });
  pines.set(x.id, [...(pines.get(x.id) || []), d]); return d;
}
const plegada = () => C.caja.classList.contains("pleg") || !!C.caja.closest(".limpio");

function mostrar(x, solo){   // solo = by itself, during the replay
  const c = C.caja, i = lista.indexOf(x); act = x; aMano = !solo;
  c.hidden = false; c.style.setProperty("--alto", c.parentElement.clientHeight + "px"); c.querySelector(".mc").innerHTML = `<div class="mv"></div><b>${esc(x.n)}</b>${x.txt ? `<div>${esc(x.txt)}</div>` : ""}<div class="mh">${esc(cuando(x))}${x.fuente ? ` · ${esc(x.fuente)}` : ""}</div>
    ${lista.length > 1 ? `<div class="mp"><button type="button" data-p="-1"${i ? "" : " disabled"}>◂ Anterior</button><button type="button" data-p="1"${i + 1 < lista.length ? "" : " disabled"}>Siguiente ▸</button></div>` : ""}`;
  for (const b of c.querySelectorAll("[data-p]")) b.onclick = () => abrir(lista[i + +b.dataset.p]);
  let e;
  if (x.tipo === "video") { e = document.createElement("video"); Object.assign(e, {controls:true, playsInline:true, preload:"metadata", poster:archivo(x.mini), muted:callado, src:archivo(x.archivo)});
    e.onended = e.onerror = () => { if (act === x) hasta = 0; };
    c.querySelector(".mv").append(sonido(e)); if (!(solo && (CALMA || plegada()))) tocar(e); }
  else { e = document.createElement("img"); e.src = archivo(x.archivo); e.alt = x.txt || x.n; e.onclick = () => grande(e); }
  c.querySelector(".mv").append(e);
  for (const [id, ds] of pines) for (const d of ds) d.classList.toggle("act", id === x.id);
}
// with sound; when the browser refuses it (nobody has tapped the page yet), silent until the button or the first tap anywhere
function tocar(v){
  v.play().catch(e => { if (e.name !== "NotAllowedError" || v.muted || !v.isConnected) return;
    v.pide = true; v.muted = true; v.play().catch(() => {});
    document.addEventListener("click", k => { if (v.pide && v.isConnected && !v.contains(k.target) && !k.target.closest?.(".ms")) { v.pide = false; v.muted = false; } }, {capture:true, once:true}); });
}
function sonido(v){
  const b = document.createElement("button"); b.type = "button"; b.className = "ms";
  const di = () => { b.textContent = v.muted ? "🔇 Activar sonido" : "🔊 Silenciar"; b.classList.toggle("pide", !!v.pide); };
  b.onclick = () => { v.pide = false; callado = !v.muted; v.muted = callado; if (!callado && !v.volume) v.volume = 1; di(); };
  v.addEventListener("volumechange", () => { if (!v.muted) v.pide = false; if (!v.pide) callado = v.muted; di(); }); di(); return b;
}
function grande(im){ const d = document.createElement("dialog"); d.className = "mgrande"; const g = im.cloneNode(); d.append(g); d.onclick = () => d.close(); d.onclose = () => d.remove(); document.body.append(d); d.showModal(); }
function cerrar(){ act = null; hasta = 0; cola = []; C.caja.hidden = true; C.caja.querySelector(".mc").textContent = ""; for (const ds of pines.values()) for (const d of ds) d.classList.remove("act"); }
function abrir(x){
  C.pausar(); C.caja.parentElement.scrollIntoView({block:"nearest"}); cola = []; hasta = 0; act = null; C.ir(x.m); mostrar(x);
  if (C.caja.classList.contains("pleg")) C.caja.querySelector(".cjt").click();   // folded: it was asked for, so it opens
}
return {
  get lista(){ return lista; },
  icono, abrir,
  cargar:(d, aMinuto) => fetch(d + "medios.json?v=2").then(r => { if (!r.ok) throw new Error("medios.json " + r.status); return r.json(); }).then(j => {
    dir = d; lista = j.medios.filter(x => !(x.cr && typeof SinLogos !== "undefined" && SinLogos.on)).map(x => ({...x, m:aMinuto(x.hora)})).sort((a, b) => a.m - b.m); return lista; }),
  montar(c){
    C = c; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s);
    c.caja.querySelector(".mx").onclick = cerrar; c.caja.addEventListener("keydown", e => e.stopPropagation());   // the space bar and the arrows belong to the video here
    c.caja.querySelector(".cjt").addEventListener("click", () => { const v = c.caja.querySelector("video"); hasta = 0;   // before sim-cajas.js folds or opens it
      if (!plegada()) v?.pause(); else if (act && corria) { aMano = true; hasta = performance.now() + ESPERA[act.tipo]; if (v) tocar(v); } });
    for (const x of lista) { const b = document.createElement("button"); b.type = "button"; b.append(marco(x)); b.insertAdjacentHTML("beforeend", `<b>${esc(x.n)}</b><small>${esc((x.aprox ? "≈ " : "") + C.fecha(x.m))}</small>`); b.onclick = () => abrir(x); c.lista.append(b); }
  },
  // what each render needs: which pins are already there, and in the replay which one has just arrived
  hora(t, andando){
    if (!C) return;
    for (const x of lista) for (const d of pines.get(x.id) || []) d.style.display = x.m <= t ? "" : "none";
    if (andando && tAnt != null && t > tAnt) cola.push(...lista.filter(x => (x.m > tAnt || (!corria && x.m === tAnt)) && x.m <= t)); else if (!andando) cola = [];
    tAnt = t; corria = andando; if (act && (act.m > t || (andando && !aMano && !cola.length && !plegada() && t > act.m + QUEDA))) cerrar();
  },
  // true = the clock of the replay waits while one is being shown
  espera(){
    if (performance.now() < hasta && !plegada()) return true;
    const x = cola.shift(); if (!x) { hasta = 0; return false; }
    mostrar(x, true); hasta = plegada() ? 0 : performance.now() + ESPERA[x.tipo]; return hasta > 0;
  },
  foco:() => act && hasta ? act : null,
  marcas:(t0, t1) => lista.map(x => `<i class="mmarca" style="left:${(x.m - t0) / (t1 - t0) * 100}%"></i>`).join("")
};
})();
