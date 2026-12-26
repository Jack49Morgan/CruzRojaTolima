// 🇨🇴 Mapas base del IGAC (Jack 2026-12-24): los del propio Instituto Geográfico Agustín Codazzi, servidos en teselas desde su
// cuenta de ArcGIS Online (tiles.arcgis.com/tiles/RVvWzU3lgJISqdke, con CORS y sin llave). Se leen en vivo, no se guardan aquí;
// con visor-teselas.js en la página, el navegador de cada quien las conserva y salen de una vez (Jack 2026-12-26).
//   igact  Topográfico: teselas vectoriales (vías, quebradas, curvas, nombres, manzanas), nítido hasta el zoom más cercano.
//          En Leaflet se dibuja con MapLibre dentro del mapa (vendor/maplibre-gl-leaflet), que se carga solo al elegirlo.
//   igach  Híbrido: imagen de satélite con vías y ríos (hasta zoom 15)   ·   igacs  Satelital: solo la imagen (hasta zoom 15)
//   igacf  Físico: alturas en colores y relieve (hasta zoom 10; más cerca se amplía)
// MapasIGAC.enRelieve() → the topographic map for a MapLibre map with relief
// MapasIGAC.leaflet(id, {max}) → capa de Leaflet · MapasIGAC.MAPAS → lista, con "t" (plantilla de teselas) en las de imagen.
// MapasIGAC.preparar() → starts bringing the topographic map while the page is still opening · .adelantar(rings, ocupado) → the rest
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
  // IGAC paints the background blue, as sea, and each square is blue until its land arrives. Here what is empty is the colour of the
  // land, and the sea is a drawing of its own (Natural Earth 1:50m, coarse, a little inland: IGAC's land covers it). From far away,
  // where the drawing ends, the background is IGAC's again
  const TIERRA = "#F9F5ED", MAR = [[[[-68.9,11.4],[-70.1,11.5],[-70.2,11.3],[-71.4,10.9],[-71.4,10.6],[-71,9.8],[-71,9.3],[-71.3,9.1],[-71.6,9],[-71.8,9.1],[-72.2,9.8],[-71.7,10.7],[-72,11.6],[-71.5,11.8],[-71.2,12.1],[-71.3,12.3],[-71.6,12.4],[-72.1,12.1],[-72.2,11.8],[-73.3,11.2],[-74.1,11.3],[-74.4,10.7],[-74.5,10.7],[-74.6,10.9],[-74.8,11],[-75.2,10.7],[-75.5,10.3],[-75.6,9.4],[-76,9.3],[-76.2,8.9],[-76.8,8.6],[-76.7,8],[-76.8,7.9],[-76.9,7.9],[-77,8.2],[-77.9,9],[-78.5,9.3],[-79.1,9.5],[-79.6,9.5],[-80.1,9.1],[-81.1,8.7],[-81.6,8.8],[-81.7,8.9],[-82,8.9],[-82,8.7],[-82.4,8.8],[-83.5,10.2],[-84.1,11.3],[-83.6,15],[-85,15.7],[-88.1,15.5],[-89.1,15.8],[-88.6,16.7],[-88.6,18.4],[-87.9,19],[-87.9,19.7],[-87.1,21.3],[-90.1,20.8],[-90.5,19.2],[-91.4,18.2],[-92.4,18.4],[-94.6,17.9],[-96.1,18.7],[-97.9,21.5],[-98.1,22.6],[-97.7,25],[-50,25],[-50,1.6],[-50.6,1.7],[-51.4,3.9],[-51.8,3.9],[-53,5.2],[-53.8,5.5],[-54.2,5.1],[-54.3,5.6],[-54.9,5.7],[-55.9,5.4],[-56.9,5.7],[-57.3,5.3],[-57.4,6],[-58.1,6.6],[-58.9,6.2],[-58.7,7.3],[-59.4,7.9],[-60.2,8.4],[-61.8,8.4],[-61.2,9.3],[-62.4,9.6],[-63.2,10.5],[-65.2,9.8],[-66,10.2],[-66,10.3],[-66.3,10.6],[-68.2,10.4],[-68.4,10.7],[-68.5,11.1],[-68.9,11.4]],[[-72.5,19.6],[-72.1,18.5],[-71.4,18],[-70.8,18.6],[-68.7,18.6],[-71.5,19.6],[-72.5,19.6]],[[-77,20.2],[-74.8,20.3],[-80.1,22.7],[-81.7,22.9],[-81.5,22.4],[-78.6,21.8],[-78,21],[-77,20.8],[-77,20.2]]],[[[-50.5,-0.4],[-50.5,-0.8],[-50,-1.7],[-50,-2.1],[-50.5,-2.2],[-51.1,-1.4],[-52.1,-1.9],[-52.8,-1.7],[-52.8,-1.4],[-52.2,-1.1],[-51.5,0.1],[-50,1.1],[-50,-0.3],[-50.5,-0.4]]],[[[-91.3,14.2],[-88.8,13.5],[-87.4,13.6],[-87.1,12.8],[-85.5,11.2],[-85.4,10.8],[-85.6,10.3],[-85.5,10.1],[-85.1,10.5],[-82.9,8.5],[-82,8.3],[-82,8.2],[-81.7,8.2],[-81.5,7.8],[-81.3,7.7],[-81.2,7.9],[-81,8],[-80.8,7.3],[-80.1,7.5],[-80.5,8],[-80.5,8.2],[-79.9,8.6],[-79.7,8.9],[-79.5,9.1],[-79.1,9.1],[-78.4,8.6],[-78.1,8.6],[-77.7,8.2],[-77.7,8.1],[-77.9,8.1],[-78.1,8.3],[-78.3,8],[-77.3,6.6],[-77.4,6.2],[-77.2,5.8],[-77.4,5.5],[-77.2,4.7],[-77.4,4.1],[-77.2,4.1],[-77.2,3.9],[-77.1,4],[-77,3.9],[-77.8,2.7],[-78,2.4],[-78.5,2.3],[-78.5,1.7],[-78.8,1.8],[-78.9,1.6],[-78.8,1.3],[-78.8,1.2],[-80,0.8],[-80,0.1],[-80.4,-0.4],[-80.2,-0.6],[-80.4,-0.7],[-80.5,-0.9],[-80.8,-1.1],[-80.7,-1.9],[-80.7,-2.1],[-80.9,-2.2],[-80.3,-2.6],[-80,-2.3],[-80,-2.1],[-79.8,-2],[-79.7,-2.6],[-79.9,-3.2],[-80.7,-3.8],[-81.2,-4.3],[-81.3,-4.7],[-81.1,-5],[-81,-5],[-80.8,-6],[-79.8,-6.6],[-78.5,-8.5],[-75.4,-15],[-100,-15],[-100,16.8],[-96.5,15.9],[-94.8,16.7],[-93.8,16.3],[-91.3,14.2]]]];
  const T = () => typeof Teselas === "undefined" ? null : Teselas;
  let libP = null; const estilos = {};
  const libs = () => libP ||= (async () => {
    const V = "vendor/maplibre-gl-5.24.1/maplibre-gl";
    if (!window.maplibregl) await guion(V + ".js");
    if (!document.querySelector('link[href*="maplibre-gl.css"]')) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = V + ".css"; document.head.append(l); }
    if (!L.maplibreGL) await guion("vendor/maplibre-gl-leaflet-0.1.4/leaflet-maplibre-gl.js");
  })().catch(e => { libP = null; throw e; });
  // the published style uses addresses relative to itself: they are made absolute here
  const baja = u => fetch(u).then(r => { if (!r.ok) throw new Error("IGAC " + r.status); return r.json(); });
  const leer = u => T() ? T().traer(u).then(b => JSON.parse(new TextDecoder().decode(b))).catch(() => baja(u)) : baja(u);
  const estilo = s => estilos[s] ||= leer(`${B}${s}/VectorTileServer/resources/styles/root.json`).then(d => {
    const R = `${B}${s}/VectorTileServer/`, src = Object.keys(d.sources)[0];
    d.sources = {[src]:{type:"vector", tiles:[R + "tile/{z}/{y}/{x}.pbf"], minzoom:0, maxzoom:17, attribution:ATTR}};
    d.sprite = R + "resources/sprites/sprite"; d.glyphs = R + "resources/fonts/{fontstack}/{range}.pbf";
    const i = d.layers.findIndex(l => l.type === "background"), mar = i < 0 ? 0 : d.layers[i].paint?.["background-color"];
    if (typeof mar === "string") { d.layers[i].paint = {...d.layers[i].paint, "background-color":["step", ["zoom"], mar, 4.5, TIERRA]};
      d.sources.mar = {type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"MultiPolygon", coordinates:MAR}}}; d.layers.splice(i + 1, 0, {id:"mar", type:"fill", source:"mar", paint:{"fill-color":mar, "fill-antialias":false}}); }
    return d; }).catch(e => { delete estilos[s]; throw e; });
  // What the first view needs, asked for while the page is still opening: the libraries, the style, the letters and the squares of the
  // Tolima from far away. Without the store of visor-teselas.js only the first two
  const tesela = `${B}${MAPAS[0].vector}/VectorTileServer/tile/{z}/{y}/{x}.pbf`, CERCA = {7:[36, 37, 61, 63], 8:[73, 75, 123, 126]};
  function preparar(){ if (typeof L !== "undefined") libs().catch(() => {}); const e = estilo(MAPAS[0].vector); e.catch(() => {}); if (!T()) return; const va = u => T().traer(u).catch(() => {});
    for (const [z, [a, b, c, d]] of Object.entries(CERCA)) for (let x = a; x <= b; x++) for (let y = c; y <= d; y++) va(tesela.replace("{z}", z).replace("{x}", x).replace("{y}", y));
    e.then(d => { for (const f of new Set(d.layers.map(l => l.layout?.["text-font"]?.join()).filter(Boolean))) va(d.glyphs.replace("{fontstack}", f).replace("{range}", "0-255")); }, () => {}); }
  // The rest of the Tolima, a few at a time while the page is idle, from far to near: moving and zooming then find it here
  const adelantar = (anillos, ocupado) => { if (!T()) return; T().region(anillos); return T().adelantar([{u:tesela, hasta:T().ligero ? 10 : 11}], [7, 8, 9, 10, 11], ocupado, 4); };
  function vector(q, max){
    const g = L.layerGroup([], {attribution:ATTR, maxZoom:max}); let gl = null, espera = null;
    g.getAttribution = () => ATTR;
    // OpenStreetMap shows on top until the IGAC view is whole (after 2.5 s of waiting), and stays if IGAC does not answer or
    // this device cannot draw vector maps (no WebGL)
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxNativeZoom:19, maxZoom:23, attribution:"© OpenStreetMap"});
    // the pane asked for by the map comparison (swipe.js), else the one of the base maps
    const pane = () => g.options.pane === "overlayPane" ? "tilePane" : g.options.pane || "tilePane";
    let aviso = 0, lista = false; const ponOsm = () => { clearTimeout(aviso); if (!g._map || lista) return; osm.options.pane = pane(); g.addLayer(osm); };
    const llego = () => { lista = true; clearTimeout(aviso); g.removeLayer(osm); }, fondo = v => { const c = (g._map || g._mapToAdd)?.getContainer(); if (c) c.style.backgroundColor = v; };
    // a layer group does not limit the zoom by itself, as tile layers do
    g.on("add", () => { g._map._addZoomLimit(g); fondo(TIERRA); }); g.on("remove", e => { clearTimeout(aviso); fondo(""); g.removeLayer(osm); (g._map || g._mapToAdd)?._removeZoomLimit(g); });
    g.on("add", () => { lista = false; clearTimeout(aviso); aviso = setTimeout(ponOsm, 2500); if (gl || espera) return;
      espera = Promise.all([libs(), estilo(q.vector)]).then(([, st]) => {
          const c = document.createElement("canvas"); if (!c.getContext("webgl2") && !c.getContext("webgl")) throw new Error("sin WebGL");
          gl = L.maplibreGL({style:conCajon(st), maxTileCacheSize:T()?.ligero ? 200 : 600, pane:pane(), attributionControl:false, canvasContextAttributes:{preserveDrawingBuffer:true}, fadeDuration:0});
          // each time it goes on the map it is a new MapLibre map
          gl.on("add", () => { const m = gl.getMaplibreMap(); let hay = false; const dato = e => { if (e.tile?.hasData?.()) hay = true; }, ve = () => { if (hay && m.areTilesLoaded()) { m.off("render", ve); m.off("sourcedata", dato); llego(); } }; m.on("sourcedata", dato); m.on("render", ve); });
          g.addLayer(gl); })
        .catch(e => { console.warn("Topográfico IGAC:", e); ponOsm(); }).finally(() => { espera = null; }); });
    return g; }
  // the same style, asking for squares and letters through the store
  const conCajon = d => T() ? {...d, glyphs:T().letras(d.glyphs), sources:Object.fromEntries(Object.entries(d.sources).map(([k, v]) => [k, v.tiles ? {...v, tiles:v.tiles.map(T().entera)} : v]))} : d;
  const de = id => MAPAS.find(m => m.id === id);
  // The topographic map for a MapLibre map with relief (Visor de lluvia 3D, 3D of the tablero) → {sprite, glyphs, fuentes, abajo, arriba}.
  // The labels (arriba) go apart from the rest (abajo): what is laid on the ground goes between them, and MapLibre drapes everything
  // below the first label in one go. cajon: through the store, with MapLibre already here. Copies: the style is shared with the 2D map
  async function enRelieve({cajon = false} = {}){
    const e = await estilo(de("igact").vector), d = structuredClone(cajon ? conCajon(e) : e), src = Object.keys(d.sources)[0];
    const capas = d.layers.map(l => ({...l, id:"ig-" + l.id, ...(l.source ? {source:l.source === src ? "ig" : "ig-" + l.source} : {})}));
    return {sprite:d.sprite, glyphs:d.glyphs, fuentes:Object.fromEntries(Object.entries(d.sources).map(([k, v]) => [k === src ? "ig" : "ig-" + k, v])), abajo:capas.filter(l => l.type !== "symbol"), arriba:capas.filter(l => l.type === "symbol")}; }
  function leaflet(id, {max = 19} = {}){ const q = de(id);
    return q.vector ? vector(q, max) : L.tileLayer(q.t, {maxNativeZoom:q.z, maxZoom:max, attribution:ATTR}); }
  // {nombre: capa} for pages that use L.control.layers
  const paraControl = o => Object.fromEntries(MAPAS.map(m => [m.n, leaflet(m.id, o)]));
  return {MAPAS, ATTR, de, leaflet, paraControl, enRelieve, preparar, adelantar};
})();
