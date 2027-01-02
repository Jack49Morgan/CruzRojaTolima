// 📷 Fotos de dron y avión de OpenAerialMap sobre el Tolima (Jack 2026-12-24), capa del tablero.
// The list comes from data/oam-tolima.json (tools/oam_tolima.py, daily Action: OpenAerialMap's API refuses other sites);
// the pictures are read live from tiles.openaerialmap.org, only when the map is close enough.
//  · Far away each photo is a purple dot, close up its box. A tap lists every photo at that point: date, detail, author, licence.
//  · Where photos overlap only the newest one starts on (Villarrica has eight, from 1999 to 2020); those before 2010 start off.
// The helpers of index.html (its script keeps them private) come as arguments.
"use strict";
function buildOamLayer({esc, infoBtn, fmtFecha}){
  const COL = "#8e24aa", ZMIN = 12, g = L.layerGroup();
  let D = null, loading = false, map = null, err = "", fallo = false, opac = 1, pop = null;
  const on = new Map();          // photo id -> its tile layer, for the photos switched on
  const items = () => D?.items || [];
  const area = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const cruce = (a, b) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1] ? 0 : area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  const caja = b => L.latLngBounds([b[1], b[0]], [b[3], b[2]]);
  const detalle = it => (it.gsd < 1 ? `${Math.round(it.gsd * 100)} cm` : `${it.gsd} m`) + " por píxel";
  const tipo = it => /aerofotograf/i.test(it.autor) || it.tipo === "aircraft" ? "Avión" : it.tipo === "uav" ? "Dron" : it.tipo === "satellite" ? "Satélite" : "Foto aérea";
  const lugar = it => it.mun.join(", ") + (it.borde ? " (límite del Tolima)" : "");
  // the finest zoom with real detail: beyond it the tiles are enlarged instead of asked for
  const zNat = it => Math.min(22, Math.max(ZMIN, Math.ceil(Math.log2(156543 / it.gsd))));
  function prender(it){
    if (on.has(it.id)) return;
    const l = L.tileLayer(`https://tiles.openaerialmap.org/${it.k}/{z}/{x}/{y}`, {pane:"oam", bounds:caja(it.bbox), minZoom:ZMIN, maxNativeZoom:zNat(it), maxZoom:22,
      opacity:opac, zIndex:1000 - items().indexOf(it), attribution:'Fotos: colaboradores de <a href="https://openaerialmap.org/" target="_blank" rel="noopener">OpenAerialMap</a>'});
    l.on("tileerror", () => { if (!fallo) { fallo = true; leyenda(); } });
    l.on("tileload", () => { if (fallo) { fallo = false; leyenda(); } });
    on.set(it.id, l); g.addLayer(l);
  }
  const apagar = it => { const l = on.get(it.id); if (l) { g.removeLayer(l); on.delete(it.id); } };
  const acercar = it => { prender(it); map.closePopup(); plegar(); 
    // never farther than the zoom where photos are drawn (the big flights do not fit whole on a phone)
    const b = caja(it.bbox); map.setView(b.getCenter(), Math.max(ZMIN, Math.min(19, map.getBoundsZoom(b, false, [40, 40])))); };

  // ---- dots and boxes
  const marcas = L.layerGroup().addTo(g);
  const chica = it => { const b = caja(it.bbox), a = map.latLngToLayerPoint(b.getNorthWest()), c = map.latLngToLayerPoint(b.getSouthEast()); return Math.max(c.x - a.x, c.y - a.y) < 24; };
  const centro = it => caja(it.bbox).getCenter();
  function dibujar(){
    if (!map) return; marcas.clearLayers();
    // big boxes first, so the small ones stay on top and can be tapped
    for (const it of items().slice().sort((a, b) => area(b.bbox) - area(a.bbox)))
      (chica(it) ? L.circleMarker(centro(it), {radius:8, color:"#fff", weight:2, fillColor:COL, fillOpacity:.95})
        : L.rectangle(caja(it.bbox), {color:COL, weight:2, opacity:.9, fillColor:COL, fillOpacity:0}))
        .on("click", e => { L.DomEvent.stop(e); abrir(e.latlng); }).addTo(marcas);
  }
  const en = ll => { const p = map.latLngToContainerPoint(ll);
    return items().filter(it => chica(it) ? map.latLngToContainerPoint(centro(it)).distanceTo(p) < 16 : caja(it.bbox).contains(ll)); };
  function fila(it){
    const v = on.has(it.id), lic = it.lic.replace(/^CC-/, "CC ");
    const autor = it.autor.length > 90 ? `<details><summary>Autor y crédito completo</summary>${esc(it.autor)}</details>` : `Autor: ${esc(it.autor || "sin dato")}`;
    return `<div class="isrow"><span class="ist"><b>${fmtFecha(it.fecha)}</b> · ${tipo(it)}<br><span class="sub">${esc(lugar(it))}<br>${detalle(it)} · ${esc(lic)}</span><div class="sub">${autor}</div></span>`
      + `<span class="oambt"><button type="button" class="isv" data-oz="${esc(it.id)}">Acercar</button><button type="button" class="isv" data-ov="${esc(it.id)}" aria-pressed="${v}">${v ? "Quitar" : "Ver"}</button></span></div>`;
  }
  function abrir(ll){
    const hits = en(ll); if (!hits.length) return;
    const pinta = () => `<div class="ispop"><b>${hits.length === 1 ? "1 foto" : hits.length + " fotos"} en este punto</b><div class="isrows">${hits.map(fila).join("")}</div>`
      + (map.getZoom() < ZMIN ? `<span class="sub">Las fotos se dibujan al acercarse.</span>` : "") + `</div>`;
    const d = document.createElement("div"); d.innerHTML = pinta();
    d.addEventListener("click", e => { const b = e.target.closest("[data-oz],[data-ov]"); if (!b) return;
      const it = hits.find(x => x.id === (b.dataset.oz || b.dataset.ov));
      if (b.dataset.oz) { acercar(it); return; }
      on.has(it.id) ? apagar(it) : prender(it); d.innerHTML = pinta(); });
    plegar();
    const cel = map.getSize().x < 600;   // on a phone the map buttons and legends hide while the list is open (.oampop); on a computer it keeps clear of the legend at the right
    pop = L.popup({maxWidth:cel ? 270 : 300, minWidth:cel ? 230 : 250, maxHeight:Math.max(180, map.getSize().y - 150), autoPanPaddingTopLeft:[cel ? 10 : 60, 10], autoPanPaddingBottomRight:[cel ? 10 : 270, 10]}).setLatLng(ll).setContent(d);
    pop.on("add", () => map.getContainer().classList.add("oampop")).on("remove", () => map.getContainer().classList.remove("oampop"));
    pop.openOn(map);
  }

  // ---- legend: what the marks mean and the list of places, newest first
  const leg = L.control({position:"topright"}); let el = null;
  const contenido = () => {
    const por = new Map(); for (const it of items()) { const k = it.mun[0]; if (!por.has(k)) por.set(k, []); por.get(k).push(it); }
    return `<button type="button" class="irx" aria-label="Cerrar leyenda" title="Cerrar leyenda">✕</button><button type="button" class="iropen" title="Mostrar leyenda">Fotos de dron y avión</button>`
      + `<div class="hd">Fotos de dron y avión ${infoBtn("oam", "fotos de OpenAerialMap")}</div>`
      + (err ? `<div class="ft">${err}</div>` : !D ? `<div class="ft">Cargando…</div>`
        : `<div class="r"><span class="oamp"></span><span>Hay fotos: toque el marcador o elija un lugar</span></div>`
          + `<div class="isbody">` + [...por].map(([m, l]) => `<div class="isr"><span>${esc(m)}<br><span class="t">${l.length === 1 ? fmtFecha(l[0].fecha) : `${l.length} fotos, ${l[l.length - 1].fecha.slice(0, 4)} a ${l[0].fecha.slice(0, 4)}`}</span></span>`
            + `<button type="button" class="isv" data-om="${esc((l.find(x => !x.borde) || l[0]).id)}" aria-label="Ir a la foto más reciente de ${esc(m)}">Ir</button></div>`).join("") + `</div>`
          + `<label class="ft">Transparencia de las fotos<input type="range" min="20" max="100" value="${opac * 100}" class="isop"></label>`)
      + (fallo ? `<div class="ft" style="color:#b71c1c">OpenAerialMap no entregó algunas partes de las fotos. Intente de nuevo en unos minutos.</div>` : "")
      + (D && !err ? `<div class="ft">© colaboradores de OpenAerialMap. Toque una foto para ver su autor y licencia.</div>` : "");
  };
  leg.onAdd = () => { el = L.DomUtil.create("div", "irleg isleg oamleg"); el.innerHTML = contenido();
    el.addEventListener("click", e => { const b = e.target.closest("[data-om]"), it = b && items().find(x => x.id === b.dataset.om);
      if (it) acercar(it); else if (e.target.closest(".irx")) el.classList.add("min"); else if (e.target.closest(".iropen")) el.classList.remove("min"); });
    el.addEventListener("input", e => { if (!e.target.matches(".isop")) return; opac = e.target.value / 100; for (const l of on.values()) l.setOpacity(opac); });
    L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; };
  leg.onRemove = () => { el = null; };
  // on a phone the open legend would cover the photo and its details
  const plegar = () => { if (map.getSize().x < 600) el?.classList.add("min"); };
  const leyenda = () => { if (el) el.innerHTML = contenido(); };

  async function cargar(){
    loading = true;
    try { const r = await fetch("data/oam-tolima.json", {cache:"no-cache"}); if (!r.ok) throw new Error(r.status); D = await r.json(); err = ""; }
    catch (e) { loading = false; err = "No se pudo leer la lista de fotos. Desactive y vuelva a activar la capa para intentar de nuevo."; leyenda(); return; }
    loading = false;
    for (const it of items()) { const b = it.bbox;
      if (it.fecha < "2010") continue;   // the 1999 and 2009 flights are history: drawn only when asked for
      if (!items().some(o => on.has(o.id) && cruce(o.bbox, b) > area(b) / 2)) prender(it); }
    dibujar(); leyenda();
  }
  g.on("add", () => { map = g._map; if (!map.getPane("oam")) { const p = map.createPane("oam"); p.style.zIndex = 255; p.style.pointerEvents = "none"; }   // over the base map, under every other layer
    leg.addTo(map); map.on("zoomend", dibujar); if (D) dibujar(); else if (!loading) cargar(); });
  g.on("remove", () => { leg.remove(); const m = g._map || g._mapToAdd || map; m.off("zoomend", dibujar); if (pop) m.closePopup(pop); });
  return g;
}
