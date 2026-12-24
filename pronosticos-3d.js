/* 🏔️ 3D view of the 🔮 Pronósticos map (pronosticos.html, button «3D»): the same rain cells or probabilities, over the relief.
   MapLibre (vendor) and relieve.js load on first use. The relief is always at true height (Jack 2026-12-20: no exaggeration).
   The rain is draped on the ground as a picture, with each model's own cells: it has no height of its own.
   Pron3D.abrir({el, geo, bases, caja, al}) → Promise of {pintar(estado), base(k), opacidad(op, cel), mostrar(), cerrarGlobo(), mapa}.
   estado: {img: canvas or null, op: 0–1, est: name → {fill, line, w, a: share of op}} */
"use strict";
const Pron3D = (() => {
const ML = "vendor/maplibre-gl-5.24.1/maplibre-gl", DEM_Z = 11;   // ~75 m, enough for a view of the whole Tolima
const guion = src => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); ko(new Error("No se pudo cargar " + src)); }; document.head.appendChild(s); });
let libs = null;
const cargar = () => libs ||= (async () => {
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = ML + ".css"; document.head.appendChild(l);
  if (!window.maplibregl) await guion(ML + ".js");
  if (typeof Relieve === "undefined") await guion("relieve.js?v=3"); })().catch(e => { libs = null; throw e; });
const VACIO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function abrir({el, geo, bases, caja:[s, w, n, e], al}){
  await cargar();
  const fuentes = {dem:Relieve.fuente(DEM_Z), hs:Relieve.fuente(DEM_Z), llu:{type:"image", url:VACIO, coordinates:[[w, n], [e, n], [e, s], [w, s]]}, mun:{type:"geojson", data:geo, promoteId:"n"}}, abajo = [], arriba = [];
  for (const [k, b] of Object.entries(bases)) { if (!b.t) continue;
    fuentes["b-" + k] = {type:"raster", tiles:[b.t], tileSize:256, maxzoom:b.z, attribution:b.a}; abajo.push({id:"b-" + k, type:"raster", source:"b-" + k, layout:{visibility:"none"}});
    if (b.r) { fuentes["r-" + k] = {type:"raster", tiles:[b.r], tileSize:256, maxzoom:b.z}; arriba.push({id:"r-" + k, type:"raster", source:"r-" + k, layout:{visibility:"none"}}); } }
  const de = (k, si) => ["coalesce", ["feature-state", k], si];
  const velo = op => ["*", op, de("a", 1)];      // always an expression: changing from a fixed number to one fails while states are being set
  const m = new maplibregl.Map({container:el, center:[-75.25, 4.05], zoom:7, pitch:0, maxPitch:75, minZoom:6, maxZoom:16, maxBounds:[[-78.5, 1], [-72, 7.5]], attributionControl:false, pixelRatio:Math.min(devicePixelRatio, 2), scrollZoom:false,
    locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Arrastre para girar; toque para ver el norte arriba", "Popup.Close":"Cerrar", "AttributionControl.ToggleAttribution":"Fuentes"},
    // no transitions: over terrain MapLibre keeps the drape drawn in the first frame of a transition
    style:{version:8, transition:{duration:0, delay:0}, sources:fuentes, terrain:{source:"dem", exaggeration:1},
      sky:{"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.75},
      layers:[{id:"fondo", type:"background", paint:{"background-color":"#dfe4e2"}}, ...abajo,
        {id:"hs", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.4, "hillshade-shadow-color":"#1d2430"}},
        {id:"llu", type:"raster", source:"llu", paint:{"raster-resampling":"nearest", "raster-fade-duration":0}},
        {id:"mun", type:"fill", source:"mun", paint:{"fill-color":de("fill", "#fff"), "fill-opacity":velo(0)}},
        {id:"lin", type:"line", source:"mun", paint:{"line-color":de("line", "#33424d"), "line-width":de("w", 1)}}, ...arriba]}});
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-left");
  m.addControl(new maplibregl.AttributionControl({compact:true}), "bottom-right");
  await new Promise((ok, ko) => { m.once("style.load", ok); m.once("error", x => m.isStyleLoaded() || ko(x.error)); });
  // credits folded into the ⓘ once they have loaded, so they do not cover the map
  m.once("idle", () => { const c = el.querySelector(".maplibregl-ctrl-attrib"); c.classList.remove("maplibregl-compact-show"); c.removeAttribute("open"); });
  // the wheel zooms only after a click on the map, so the page can still be scrolled over it
  m.on("click", x => { m.scrollZoom.enable(); const f = m.queryRenderedFeatures(x.point, {layers:["mun"]})[0]; if (!f) return;
    const html = al(x.lngLat, f.properties.n); globo?.remove(); if (html) globo = new maplibregl.Popup({maxWidth:"270px"}).setLngLat(x.lngLat).setHTML(html).addTo(m); });
  if (typeof CapasTablero !== "undefined") CapasTablero.ml(m, el, {clave:"pronosticos3d", sin:["mun"], estilo:"left:50px;top:10px", tocar:false});
  m.on("mouseenter", "mun", () => m.getCanvas().style.cursor = "pointer"); m.on("mouseleave", "mun", () => m.getCanvas().style.cursor = "");
  el.addEventListener("mouseleave", () => m.scrollZoom.disable());
  let globo = null, visto = false;
  return {
    pintar({img, op, est}){
      if (img) m.getSource("llu").updateImage({url:img.toDataURL()});
      m.setPaintProperty("llu", "raster-opacity", img ? op : 0); m.setPaintProperty("mun", "fill-opacity", velo(img ? 0 : op));
      for (const [n, x] of Object.entries(est)) m.setFeatureState({source:"mun", id:n}, x); },
    opacidad(op, cel){ m.setPaintProperty(cel ? "llu" : "mun", cel ? "raster-opacity" : "fill-opacity", cel ? op : velo(op)); },
    base(k){ for (const l of [...abajo, ...arriba]) m.setLayoutProperty(l.id, "visibility", l.id.slice(2) === k ? "visible" : "none"); },
    cerrarGlobo(){ globo?.remove(); globo = null; },
    // the first time it opens on the whole Tolima, tilted; later it keeps the view it had
    mostrar(){ m.resize(); if (!visto) { visto = true; m.fitBounds([[-76.12, 2.87], [-74.47, 5.33]], {padding:10, duration:0}); m.easeTo({pitch:52, zoom:m.getZoom() + .1, duration:1200}); } },
    mapa:m};
}
return {abrir};
})();
