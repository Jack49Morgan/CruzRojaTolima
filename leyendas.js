// Leyendas del mapa del tablero (Jack 2026-12-24): cada capa encendida tiene su leyenda sobre el mapa, con ✕ para cerrarla
// y un botón con su nombre para volver a abrirla. Nunca desaparece mientras la capa esté encendida.
//  · Las leyendas (.irleg o .maplegend) que una capa agrega como control de Leaflet pasan solas a una columna a la derecha
//    ("dock"); si no traen ✕ y botón, se les ponen. La más nueva queda arriba y, si no caben todas, se pliegan las más viejas.
//  · Las capas sin leyenda propia reciben una tarjeta con lo que diga defs[id] (id = _shId de la capa). Una capa nueva puede
//    traer la suya en layer.leyenda = {t:"Título", html:"…" o () => "…"}.
//  · def = {t, html} · html puede ser función · box: id de la caja bajo el mapa que cambia de colores (se vuelve a leer sola).
//  · base: la leyenda de abajo a la izquierda (lluvia en estaciones y símbolos de las capas que vienen encendidas).
"use strict";
const Leyendas = (() => {
  const LEG = ".irleg, .maplegend:not(.leybase)";
  let map = null, dock = null, mo = null;
  const cerradas = new Set();   // names of the legends the person closed, while their layer is on
  const val = x => typeof x === "function" ? x() : x;
  const nombre = d => d.querySelector(".iropen")?.textContent.trim() || "";
  const fila = (color, texto) => `<div class="r"><span class="sw" style="background:${color}"></span><span>${texto}</span></div>`;
  const icono = (svg, texto) => `<div class="r"><span class="ico">${svg}</span><span>${texto}</span></div>`;

  // ✕ and "open again" button for a legend that has none (also after its content is written again)
  function vestir(d, titulo){
    if (!d.querySelector(".iropen")) {
      const hd = d.querySelector(".hd"), t = titulo || d.dataset.titulo || [...(hd?.childNodes || [])].filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim() || "Leyenda";
      const o = document.createElement("button"); o.type = "button"; o.className = "iropen"; o.textContent = t; d.prepend(o); }
    const o = d.querySelector(".iropen"); if (!o.title) o.title = "Mostrar leyenda: " + o.textContent;
    if (!d.querySelector(".irx")) { const x = document.createElement("button"); x.type = "button"; x.className = "irx"; x.textContent = "✕";
      x.title = "Cerrar leyenda"; x.setAttribute("aria-label", "Cerrar leyenda: " + o.textContent); d.prepend(x); }
  }
  // the open legends must fit in the map: fold the oldest ones (the bottom of the column) first
  function ajustar(fija){
    if (!dock) return;
    // on a phone only one legend stays open and the column ends above the bottom-left legend, so the map can still be seen
    const cel = map.getSize().x < 600, b = cel && map.getContainer().querySelector(".leybase");
    dock.style.maxHeight = Math.max(120, map.getSize().y - 100 - (b ? b.offsetHeight : 0)) + "px";
    const abiertas = [...dock.children].filter(d => !d.classList.contains("min") && d !== fija);
    if (cel) for (const d of abiertas.splice(fija ? 0 : 1)) d.classList.add("min");
    while (dock.scrollHeight > dock.clientHeight + 1 && (fija ? abiertas.length : abiertas.length > 1)) abiertas.pop().classList.add("min");
  }
  function recibir(d){
    vestir(d); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    if (cerradas.has(nombre(d))) d.classList.add("min");
    dock.prepend(d); ajustar(d.classList.contains("min") ? null : d);
  }
  function iniciar(m){
    map = m;
    const ctl = L.control({position:"topright"});
    ctl.onAdd = () => { dock = L.DomUtil.create("div", "leydock"); return dock; };
    ctl.addTo(map);
    // capture: runs before the legend's own ✕ handler, so what was closed is remembered
    dock.addEventListener("click", e => {
      const x = e.target.closest(".irx"), o = e.target.closest(".iropen"), d = (x || o)?.closest(LEG); if (!d) return;
      e.stopPropagation();
      if (x) { d.classList.add("min"); cerradas.add(nombre(d)); d.querySelector(".iropen").focus({preventScroll:true}); }
      else { d.classList.remove("min"); cerradas.delete(nombre(d)); ajustar(d); d.scrollIntoView?.({block:"nearest"}); d.querySelector(".irx").focus({preventScroll:true}); }
    }, true);
    const esq = map.getContainer().querySelector(".leaflet-control-container");
    const revisar = () => {
      for (const d of esq.querySelectorAll(LEG)) if (d.parentElement !== dock) recibir(d);
      // a layer turned off forgets that its legend was closed: turned on again, it opens
      const hay = new Set([...dock.children].map(nombre)); for (const n of cerradas) if (!hay.has(n)) cerradas.delete(n);
    };
    mo = new MutationObserver(revisar);
    for (const c of esq.children) mo.observe(c, {childList:true});
    mo.observe(dock, {childList:true});
    revisar();
    map.on("resize", () => ajustar());
    // on a phone the column would cover the text of an open popup (and its ✕): it steps aside until the popup is closed
    map.on("popupopen popupclose", e => { dock.hidden = e.type === "popupopen" && map.getSize().x < 600; });
  }

  // cards for the layers without a legend of their own; capas = [[id, layer], ...]
  function capas(lista, defs){
    for (const [id, layer] of lista) {
      const def = defs[id] || layer.leyenda; if (!def) continue;
      const ctl = L.control({position:"topright"}); let el = null, ob = null;
      const pintar = () => { if (!el) return; const min = el.classList.contains("min"), t = val(def.t);
        el.innerHTML = `<div class="hd">${t} ${def.info || ""}</div><div class="leyc">${val(def.html) || `<span class="sub">Cargando…</span>`}</div>`;
        vestir(el, def.corto || t); el.classList.toggle("min", min); if (!min && el.parentElement === dock) ajustar(el); };
      ctl.onAdd = () => { el = L.DomUtil.create("div", "irleg leycapa"); el.dataset.capa = id; pintar(); return el; };
      ctl.onRemove = () => { el = null; };
      const poner = () => { ctl.addTo(map); const b = def.box && document.getElementById(def.box);
        if (b) { ob = new MutationObserver(pintar); ob.observe(b, {childList:true}); } };
      const quitar = () => { ob?.disconnect(); ob = null; ctl.remove(); };
      layer.on("add", poner); layer.on("remove", quitar);
      if (map.hasLayer(layer)) poner();
    }
  }

  // bottom-left legend: rain at the stations plus the symbols of the layers that come turned on.
  // partes = [{capa, titulo, html}]; each part shows while its layer is on. principal = the layer of the rain scale
  function base({principal, escala, titulo, partes}){
    const ctl = L.control({position:"bottomleft"}); let d = null;
    ctl.onAdd = () => { d = L.DomUtil.create("div", "maplegend leybase");
      d.innerHTML = `<button type="button" class="iropen" title="Mostrar la leyenda">Leyenda</button>
        <div class="hd"><button type="button" class="lgx" title="Cerrar" aria-label="Cerrar la leyenda">✕</button><span class="lbt"></span></div>
        <div class="lbe">${escala}</div><details class="lbmas"><summary>Más símbolos del mapa</summary><div class="lbp">${partes.map((p, i) => `<div data-p="${i}"><b>${p.titulo}</b>${p.html}</div>`).join("")}</div></details>`;
      d.querySelector(".lgx").onclick = () => { d.classList.add("min"); d.querySelector(".iropen").focus({preventScroll:true}); };
      d.querySelector(".iropen").onclick = () => { d.classList.remove("min"); d.querySelector(".lgx").focus({preventScroll:true}); };
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
    ctl.addTo(map);
    const ver = () => { const pr = map.hasLayer(principal); let n = 0;
      d.querySelector(".lbt").innerHTML = pr ? titulo : "Símbolos del mapa"; d.querySelector(".lbe").hidden = !pr;
      partes.forEach((p, i) => { const on = !!p.capa() && map.hasLayer(p.capa()); d.querySelector(`[data-p="${i}"]`).hidden = !on; n += on; });
      const mas = d.querySelector(".lbmas"); mas.hidden = !n; if (!pr && n) mas.open = true; d.hidden = !pr && !n; };
    let pend = 0; map.on("layeradd layerremove", () => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; ver(); }); });
    ver(); return ctl;
  }

  const css = document.createElement("style");
  css.textContent = `.leydock{display:flex;flex-direction:column;align-items:flex-end;gap:6px;overflow-y:auto;overflow-x:hidden;pointer-events:none!important;scrollbar-width:thin;padding:1px 1px 6px 6px}
.leydock:empty,.leydock[hidden]{display:none}
.leydock>*{float:none!important;clear:none!important;margin:0!important;flex:none;pointer-events:auto}
.leydock .maplegend{position:relative}.leydock .maplegend .hd{padding-right:20px}
.leydock .maplegend.min,.leybase.min{padding:5px 9px}
.maplegend .iropen{display:none;border:0;background:none;font:600 12px var(--sans);color:#0b2a5b;cursor:pointer;padding:2px 0}
.maplegend.min>*:not(.iropen){display:none!important}.maplegend.min .iropen{display:block}
.leydock .maplegend .irx{position:absolute;top:4px;right:5px;border:0;background:none;color:#5c6b80;font-size:14px;line-height:1;padding:3px 4px;cursor:pointer;border-radius:4px}
.leydock .irx:hover{background:#0001;color:#17221f}
.leycapa .ico{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:24px}
.leycapa .leyc img{display:block;max-width:200px;height:auto;background:#fff}
.leycapa .fkey i{margin-right:3px}
.leycapa .leyc .sub{color:#5c6b80;font-size:10.5px}
.leybase{position:relative;max-width:min(330px,calc(100vw - 60px))}.leybase .hd{padding-right:22px}.leybase .lgx{position:absolute;z-index:1;top:4px;right:5px;float:none;margin:0}.leybase[hidden]{display:none}
.leybase .hd .lbt{display:inline;margin:0;font:inherit;color:inherit}.leybase .hd .lbt span{display:inline}
.lbmas{margin-top:6px;border-top:1px solid #dde3e0;padding-top:4px}.lbmas summary{cursor:pointer;font-size:11.5px;font-weight:600;padding:2px 0}
.lbp{max-height:min(210px,30vh);overflow:auto;font-size:11px;color:#17221f}
.lbp>div{margin:5px 0 7px}.lbp>div>b{display:block;margin-bottom:2px;color:#0b2a5b}
.lbp .r{display:flex;gap:7px;align-items:center;margin:3px 0}.lbp .ico{flex:none;width:22px;display:inline-flex;justify-content:center}.lbp .xmark{margin:0}
.lbp .dia{width:10px;height:10px}
@media (pointer:coarse){.leydock .irx,.leybase .lgx{font-size:17px!important;padding:7px 9px!important;top:0!important;right:0!important}.leydock .hd{padding-right:28px!important}
.leydock .min,.leybase.min{padding:0!important}.leydock .min .iropen,.leybase.min .iropen{padding:9px 12px}.lbmas summary{padding:6px 0}}`;
  document.head.append(css);
  return {iniciar, capas, base, vestir, fila, icono};
})();
