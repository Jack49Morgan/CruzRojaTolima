// ↔️ Comparar con deslizador (split view) para mapas Leaflet: a la izquierda lo que ya muestra el mapa,
// a la derecha otra imagen u ortofoto, recortada en un panel propio que sigue a la barra.
// Swipe.abrir(map, {opciones:[{id, name, make() | layer}], derecha:id, izquierda:"texto", alCerrar})
//   make() crea una capa nueva (se pasa a un panel "swipe" encima del mapa base y debajo de las capas);
//   layer = una capa que ya existe en el mapa: se mueve su panel al recorte mientras dura la comparación.
//   con una sola opción no sale la lista, sino el texto "rotulo"
// Swipe.cerrar(map)  ·  Swipe.activo(map)
"use strict";
const Swipe = (() => {
  const st = new WeakMap();
  function css(){
    if (document.getElementById("swipe-css")) return;
    const s = document.createElement("style"); s.id = "swipe-css";
    s.textContent = `.swbar{position:absolute;top:0;bottom:0;width:0;z-index:650;pointer-events:none}
.swbar::before{content:"";position:absolute;top:0;bottom:0;left:-1.5px;width:3px;background:#fff;box-shadow:0 0 4px rgba(0,0,0,.6)}
.swh{position:absolute;top:50%;left:-21px;width:42px;height:42px;margin-top:-21px;border-radius:50%;background:#fff;border:2px solid #0b2a5b;box-shadow:0 2px 8px rgba(0,0,0,.4);
  display:flex;align-items:center;justify-content:center;font:700 17px/1 system-ui,sans-serif;color:#0b2a5b;cursor:ew-resize;pointer-events:auto;touch-action:none;user-select:none}
.swtop{position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:660;display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;
  background:rgba(255,255,255,.95);border-radius:10px;padding:5px 8px;box-shadow:0 2px 10px rgba(0,0,0,.3);font:13px/1.2 system-ui,sans-serif;color:#14213d;max-width:calc(100% - 110px)}
.swtop select{font:inherit;max-width:190px;padding:3px 4px;border:1px solid #b8c2d6;border-radius:6px}
.swtop button{font:inherit;border:1px solid #b8c2d6;background:#f4f6fa;border-radius:6px;padding:3px 8px;cursor:pointer}
.swlab{position:absolute;top:52px;z-index:655;background:rgba(11,42,91,.85);color:#fff;font:600 12px/1.2 system-ui,sans-serif;padding:4px 8px;border-radius:6px;pointer-events:none;max-width:40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media (max-width:600px){.swtop.uno span{display:none}}
@media (pointer:coarse){.swtop select{font-size:16px}.swh{width:48px;height:48px;left:-24px;margin-top:-24px}}`;
    document.head.append(s);
  }
  const setPane = (lay, pane) => { if (!lay) return; if (lay.options) lay.options.pane = pane; lay.eachLayer?.(l => setPane(l, pane)); };
  function recortar(map){
    const s = st.get(map); if (!s) return;
    const size = map.getSize(), x = Math.round(size.x * s.f);
    s.bar.style.left = x + "px";
    const nw = map.containerPointToLayerPoint([x, 0]), se = map.containerPointToLayerPoint(size);
    const clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${nw.x}px)`;
    s.pane.style.clip = clip;
    if (s.prestada) for (const el of s.prestada) el.style.clip = clip;
    s.labL.style.left = "56px"; s.labL.style.maxWidth = Math.max(40, x - 78) + "px";   // clear of the zoom buttons
    s.labR.style.left = (x + 12) + "px"; s.labR.style.maxWidth = Math.max(40, size.x - x - 30) + "px";
    s.labL.hidden = x < 130; s.labR.hidden = size.x - x < 70;
  }
  function quitarDerecha(map){
    const s = st.get(map); if (!s || !s.capa) return;
    if (s.capa._swNueva) map.removeLayer(s.capa);
    else if (s.prestada) { for (const el of s.prestada) el.style.clip = ""; }
    s.capa = null; s.prestada = null;
  }
  function ponerDerecha(map, id){
    const s = st.get(map); quitarDerecha(map);
    const o = s.op.opciones.find(x => x.id === id); if (!o) return;
    if (o.layer) {
      // an existing layer (e.g. a drone orthomosaic already on the map): clip its own pane / container
      const els = [];
      const junta = l => { if (l.getContainer?.()) els.push(l.getContainer()); else if (l.getPane?.() && l.options?.pane && l.options.pane !== "overlayPane" && l.options.pane !== "tilePane") els.push(l.getPane()); l.eachLayer?.(junta); };
      if (!map.hasLayer(o.layer)) o.layer.addTo(map);
      junta(o.layer); s.prestada = [...new Set(els)]; s.capa = o.layer;
    } else {
      const lay = o.make(); setPane(lay, "swipe"); lay._swNueva = true; lay.addTo(map); s.capa = lay;
    }
    s.labR.textContent = "▶ " + o.name; s.sel.value = id; recortar(map);
  }
  function abrir(map, op){
    css(); cerrar(map);
    if (!map.getPane("swipe")) { const p = map.createPane("swipe"); p.style.zIndex = 260; }
    const pane = map.getPane("swipe"), box = map.getContainer();
    const bar = document.createElement("div"); bar.className = "swbar"; bar.innerHTML = `<div class="swh" role="slider" aria-label="Mover la división" tabindex="0" aria-valuemin="0" aria-valuemax="100">↔</div>`;
    const top = document.createElement("div"); top.className = "swtop";
    top.innerHTML = `<span>↔️ Derecha:</span><select aria-label="Imagen de la derecha">${op.opciones.map(o => `<option value="${o.id}">${o.name.replace(/</g, "&lt;")}</option>`).join("")}</select><button type="button" data-x title="Terminar la comparación">✕ Cerrar</button>`;
    const labL = document.createElement("div"); labL.className = "swlab"; labL.textContent = "◀ " + (op.izquierda || "Mapa actual");
    const labR = document.createElement("div"); labR.className = "swlab";
    box.append(bar, top, labL, labR);
    for (const el of [bar, top]) { L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
    const s = {op, pane, bar, top, labL, labR, sel:top.querySelector("select"), f:.5, capa:null, prestada:null};
    st.set(map, s);
    const h = bar.querySelector(".swh");
    const mover = ev => { const r = box.getBoundingClientRect(); s.f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)); h.setAttribute("aria-valuenow", Math.round(s.f * 100)); recortar(map); };
    h.addEventListener("pointerdown", ev => { ev.preventDefault(); ev.stopPropagation(); h.setPointerCapture(ev.pointerId); map.dragging?.disable();
      const up = () => { h.removeEventListener("pointermove", mover); map.dragging?.enable(); };
      h.addEventListener("pointermove", mover); h.addEventListener("pointerup", up, {once:true}); h.addEventListener("pointercancel", up, {once:true}); });
    h.addEventListener("keydown", ev => { const d = ev.key === "ArrowLeft" ? -.05 : ev.key === "ArrowRight" ? .05 : 0; if (!d) return; ev.preventDefault(); s.f = Math.min(1, Math.max(0, s.f + d)); recortar(map); });
    s.sel.onchange = () => ponerDerecha(map, s.sel.value);
    top.querySelector("[data-x]").onclick = () => cerrar(map);
    s.on = () => recortar(map);
    map.on("move zoom zoomend viewreset resize", s.on);
    if (op.opciones.length === 1) { s.sel.hidden = true; top.classList.add("uno"); top.querySelector("span").textContent = op.rotulo || "↔️ Comparar"; }   // nothing to choose
    ponerDerecha(map, op.derecha || op.opciones[0]?.id);
    setTimeout(() => recortar(map), 0);
  }
  function cerrar(map){
    const s = st.get(map); if (!s) return;
    quitarDerecha(map); map.off("move zoom zoomend viewreset resize", s.on);
    s.pane.style.clip = ""; for (const el of [s.bar, s.top, s.labL, s.labR]) el.remove();
    st.delete(map); s.op.alCerrar?.();
  }
  return {abrir, cerrar, activo:map => st.has(map), izquierda:(map, t) => { const s = st.get(map); if (s) s.labL.textContent = "◀ " + t; }};
})();
