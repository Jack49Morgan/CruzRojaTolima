// 🇨🇴 Mapas base del IGAC (Jack 2026-12-24): los del propio Instituto Geográfico Agustín Codazzi, servidos en teselas desde su
// cuenta de ArcGIS Online (tiles.arcgis.com/tiles/RVvWzU3lgJISqdke, con CORS y sin llave). Se leen en vivo, no se guardan aquí.
//   igact  Topográfico: teselas vectoriales (vías, quebradas, curvas, nombres, manzanas), nítido hasta el zoom más cercano.
//          En Leaflet se dibuja con MapLibre dentro del mapa (vendor/maplibre-gl-leaflet), que se carga solo al elegirlo.
//   igach  Híbrido: imagen de satélite con vías y ríos (hasta zoom 15)   ·   igacs  Satelital: solo la imagen (hasta zoom 15)
//   igacf  Físico: alturas en colores y relieve (hasta zoom 10; más cerca se amplía)
// MapasIGAC.leaflet(id, {max}) → capa de Leaflet · MapasIGAC.MAPAS → lista, con "t" (plantilla de teselas) en las de imagen.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const MapasIGAC = (() => {
  const B = "https://tiles.arcgis.com/tiles/RVvWzU3lgJISqdke/arcgis/rest/services/";
  const ATTR = 'Mapa base © <a href="https://www.igac.gov.co/" target="_blank" rel="noopener">IGAC</a>';
  const img = s => B + s + "/MapServer/tile/{z}/{y}/{x}";
  const MAPAS = [
    {id:"igact", n:"Topográfico (IGAC)", corto:"Topográfico IGAC", vector:"Mapa_base_topografico"},
    {id:"igach", n:"Híbrido (IGAC)", corto:"Híbrido IGAC", t:img("Mapa_Hibrido"), z:15, dark:true},
    {id:"igacs", n:"Satelital (IGAC)", corto:"Satelital IGAC", t:img("Mapa_Satelital"), z:15, dark:true},
    {id:"igacf", n:"Físico, alturas (IGAC)", corto:"Físico IGAC", t:img("Mapa_Fisico_Relieve"), z:10},
  ];
  const guion = src => new Promise((ok, mal) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src)); document.head.append(s); });
  let libP = null; const estilos = {};
  const libs = () => libP ||= (async () => {
    const V = "vendor/maplibre-gl-5.24.1/maplibre-gl";
    if (!window.maplibregl) await guion(V + ".js");
    if (!document.querySelector('link[href*="maplibre-gl.css"]')) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = V + ".css"; document.head.append(l); }
    if (!L.maplibreGL) await guion("vendor/maplibre-gl-leaflet-0.1.4/leaflet-maplibre-gl.js");
  })().catch(e => { libP = null; throw e; });
  // the published style uses addresses relative to itself: they are made absolute here
  const estilo = s => estilos[s] ||= fetch(`${B}${s}/VectorTileServer/resources/styles/root.json`).then(r => { if (!r.ok) throw new Error("IGAC " + r.status); return r.json(); }).then(d => {
    const R = `${B}${s}/VectorTileServer/`, src = Object.keys(d.sources)[0];
    d.sources = {[src]:{type:"vector", tiles:[R + "tile/{z}/{y}/{x}.pbf"], minzoom:0, maxzoom:17, attribution:ATTR}};
    d.sprite = R + "resources/sprites/sprite"; d.glyphs = R + "resources/fonts/{fontstack}/{range}.pbf"; return d; }).catch(e => { delete estilos[s]; throw e; });
  function vector(q, max){
    const g = L.layerGroup([], {attribution:ATTR, maxZoom:max}); let gl = null, espera = null;
    g.getAttribution = () => ATTR;
    // while it loads, or if this device cannot draw it (no WebGL, IGAC down), OpenStreetMap shows instead
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxNativeZoom:19, maxZoom:23, attribution:"© OpenStreetMap"});
    // a layer group does not limit the zoom by itself, as tile layers do
    g.on("add", () => g._map._addZoomLimit(g)); g.on("remove", e => (g._map || g._mapToAdd)?._removeZoomLimit(g));
    g.on("add", () => { if (gl || espera) return; const aviso = setTimeout(() => { if (!gl) osm.addTo(g); }, 2500);
      espera = Promise.all([libs(), estilo(q.vector)]).then(([, st]) => { gl = L.maplibreGL({style:st, pane:"tilePane", attributionControl:false, canvasContextAttributes:{preserveDrawingBuffer:true}, fadeDuration:0});
          clearTimeout(aviso); g.addLayer(gl); g.removeLayer(osm); })
        .catch(e => { console.warn("Topográfico IGAC:", e); clearTimeout(aviso); osm.addTo(g); }).finally(() => { espera = null; }); });
    return g; }
  const de = id => MAPAS.find(m => m.id === id);
  function leaflet(id, {max = 19} = {}){ const q = de(id);
    return q.vector ? vector(q, max) : L.tileLayer(q.t, {maxNativeZoom:q.z, maxZoom:max, attribution:ATTR}); }
  // {nombre: capa} for pages that use L.control.layers
  const paraControl = o => Object.fromEntries(MAPAS.map(m => [m.n, leaflet(m.id, o)]));
  return {MAPAS, ATTR, de, leaflet, paraControl};
})();
