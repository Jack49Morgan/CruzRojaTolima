// 🛰️ Ortoimágenes del IGAC para el Tolima (Colombia en Mapas, CC BY 4.0), servidas directo de sus ArcGIS ImageServer
// (mapas2.igac.gov.co) con exportImage: no hay teselas en caché, cada tesela tarda unos 3-7 s.
// - Departamento: mosaico PlanetScope de 3 m (toma del 23 ene 2025), 8 bandas de 16 bits → función "Truecolor".
// - Municipios / cabeceras / centros poblados: 10 a 50 cm, 3-4 bandas de 8 bits (RGB [+ NIR]) → bandIds 0,1,2.
//   Lista tomada del catálogo de Colombia en Mapas (servicioscem.igac.gov.co/Geovisor/servicios?cmd=query), dic 2026.
//   Cada servicio agrupa varias tomas: [nombre, resolución, fecha de toma, caja lon/lat]. Las cajas son rectángulos,
//   no la huella real: dentro de una caja puede no haber foto (se ve la de 3 m debajo, el PNG es transparente).
//   Rioblanco 30 cm (2019): the catalogue points to the old server mapas.igac.gov.co (down), but the image2 service has it too.
//   Each photo can be turned on and off: exportImage gets a mosaicRule "where" that keeps only the raster items of the
//   photos switched on (item names carry the capture date, e.g. Orto10_73067000_20200825, and lowps = pixel size in m),
//   one request per service, resolution and tile, sharpest on top.
const IgacOrto = (() => {
  const DATA = [["image|orto73555planadas",[["Planadas (cabecera)","10 cm","2020-08-26",[-75.6634,3.1876,-75.6235,3.2098]],["Planadas","50 cm","2020-11-03",[-76.3248,2.9107,-75.6972,3.2624]],["Planadas","50 cm","2019-08-21",[-76.0783,2.9595,-75.439,3.3202]],["Planadas. Centro Poblado de Sur De Ata","10 cm","2023-07-10",[-75.6475,3.1693,-75.644,3.1742]],["Planadas. Centro Poblado de Bilbao","10 cm","2023-07-11",[-75.749,3.2723,-75.7432,3.2786]],["Planadas. Centro Poblado de Gaitania","10 cm","2023-07-07",[-75.6751,3.0882,-75.6677,3.0952]],["Planadas Bloque 1","50 cm","2024-08-30",[-75.9001,2.921,-75.5915,3.1286]]]],["image|orto73067ataco",[["Ataco (cabecera)","10 cm","2020-08-25",[-75.4024,3.5788,-75.3621,3.6014]],["Ataco","30 cm","2019-08-01",[-75.7821,3.2601,-75.1511,3.6192]],["Ataco. Centro Poblado de Polecito","10 cm","2023-06-15",[-75.5803,3.3414,-75.5759,3.35]],["Ataco. Centro Poblado de Santiago Pérez","10 cm","2023-06-14",[-75.6114,3.3941,-75.6029,3.4015]],["Ataco. Centro Poblado de Monteloro","10 cm","2023-06-14",[-75.6262,3.3224,-75.623,3.3259]],["Ataco. Centro Poblado de Cóndor","10 cm","2023-06-14",[-75.6143,3.3223,-75.6114,3.3289]],["Ataco. Centro Poblado de El Balso","10 cm","2023-06-15",[-75.5877,3.3573,-75.5832,3.3608]],["Ataco. Centro Poblado de Casa De Zinc","10 cm","2023-06-15",[-75.5901,3.2848,-75.5856,3.2888]],["Ataco. Centro Poblado de Mesa De Pole","10 cm","2023-06-14",[-75.5423,3.4552,-75.5337,3.4601]],["Ataco","50 cm","2023-09-11",[-75.7409,3.2065,-75.2353,3.6664]]]],["image|orto73168chaparral",[["Chaparral (cabecera)","10 cm","2020-10-22",[-75.5034,3.714,-75.4666,3.7337]],["Chaparral","30 cm","2020-10-27",[-76.228,3.3353,-74.7696,4.1301]],["Chaparral. Centro Poblado de San José De Las Hermosas","10 cm","2024-06-01",[-75.6991,3.9025,-75.6941,3.9066]],["Chaparral. Centro Poblado de El Limón","10 cm","2024-06-24",[-75.5877,3.6475,-75.5823,3.6519]]]],["image2|orto73616rioblanco",[["Rioblanco (cabecera)","10 cm","2020-11-08",[-75.6532,3.5255,-75.6326,3.5361]],["Rioblanco","30 cm","2019-08-31",[-76.0654,3.2478,-75.4227,3.609]]]],["image|orto73873villarrica",[["Villarrica (cabecera)","10 cm","2021-11-19",[-74.6124,3.9313,-74.5894,3.9439]],["Villarrica. Centro Poblado de Los Alpes","10 cm","2024-09-06",[-74.6261,3.9554,-74.6183,3.9598]],["Villarrica. Centro Poblado de Puerto Lleras","10 cm","2024-09-06",[-74.6906,3.8363,-74.6863,3.8417]],["Villarrica Bloque 1","20 cm","2025-04-03",[-74.7352,3.623,-74.5153,4.0596]],["Villarrica","20 cm","2025-04-03",[-74.7261,3.6894,-74.5068,3.9991]],["Villarrica. Centro Poblado de La Colonia","10 cm","2025-04-03",[-74.5795,3.8666,-74.5497,3.8947]]]],["image|orto73217coyaima",[["Coyaima","50 cm","2022-06-27",[-75.3355,3.5877,-74.9593,3.9133]],["Coyaima. Centro Poblado de Guayaquil","10 cm","2025-08-14",[-75.0246,3.6891,-75.0175,3.695]],["Coyaima. Centro Poblado de San Miguel","10 cm","2025-08-20",[-75.0759,3.7599,-75.0657,3.7751]]]],["image|orto73449melgar",[["Melgar (cabecera)","10 cm","2024-09-06",[-74.6842,4.1714,-74.6122,4.2361]],["Melgar. Centro Poblado de Cualamaná","10 cm","2024-03-15",[-74.5856,4.1869,-74.5785,4.1907]],["Melgar. Centro Poblado de Águila","10 cm","2024-03-15",[-74.5917,4.1617,-74.5868,4.1652]],["Melgar. Centro Poblado de Balcones Del Sumapaz","10 cm","2024-09-06",[-74.6213,4.2418,-74.6095,4.2554]],["Melgar. Centro Poblado de La Estancia","10 cm","2024-09-06",[-74.6937,4.1829,-74.682,4.1971]],["Melgar. Centro Poblado de El Ruby","10 cm","2024-09-06",[-74.6984,4.1709,-74.6901,4.179]],["Melgar. Centro Poblado de Quebraditas 1","10 cm","2024-09-06",[-74.6049,4.2088,-74.5984,4.2136]],["Melgar. Centro Poblado de El Palmar","10 cm","2024-09-06",[-74.6135,4.2444,-74.6064,4.2532]],["Melgar. Centro Poblado de Pedro Gomez","10 cm","2024-09-06",[-74.6964,4.197,-74.6911,4.2051]]]],["image|orto73504ortega",[["Ortega","50 cm","2023-09-11",[-75.4467,3.6614,-75.0691,4.2043]]]],["image|orto73483natagaima",[["Natagaima Bloque 1","30 cm","2023-08-16",[-75.3049,3.3638,-74.9276,3.6983]]]],["image|orto73671saldana",[["Saldaña","30 cm","2023-08-16",[-75.1061,3.8166,-74.9058,4.0069]]]],["image|orto73030ambalema",[["Ambalema","50 cm","2023-09-13",[-74.8912,4.7088,-74.7276,4.9543]]]],["image|orto73268espinal",[["Espinal","50 cm","2023-05-03",[-75.0104,4.0847,-74.8005,4.2521]],["Espinal. Centro Poblado de Chicoral","10 cm","2025-08-04",[-74.9904,4.2025,-74.9707,4.2229]]]],["image2|orto73624rovira",[["Rovira (cabecera)","10 cm","2025-08-16",[-75.2484,4.2301,-75.2308,4.2479]]]],["image2|orto73319guamo",[["Guamo. Centro Poblado de La Chamba","10 cm","2025-12-08",[-74.875,4.0142,-74.8588,4.0344]],["Guamo. Centro Poblado de Cañada El Rodeo","10 cm","2025-08-20",[-75.0081,4.1184,-74.9796,4.1249]],["Guamo. Centro Poblado de Rincón Santo Centro","10 cm","2025-08-09",[-74.9131,3.9943,-74.8893,4.0113]],["Guamo. Centro Poblado de La Troja","10 cm","2025-08-11",[-74.8967,3.9956,-74.8825,4.0117]],["Guamo. Centro Poblado de Loma De Luisa","10 cm","2025-08-16",[-75.0168,4.0848,-75.005,4.0938]]]],["image2|orto73226cunday",[["Cunday. Centro Poblado de La Aurora","10 cm","2025-08-09",[-74.5865,4.0114,-74.579,4.0173]],["Cunday. Centro Poblado de San Pablo","10 cm","2025-08-26",[-74.6736,3.9283,-74.6684,3.9336]],["Cunday. Centro Poblado de Tres Esquinas","10 cm","2025-08-27",[-74.714,3.8573,-74.702,3.8724]],["Cunday. Centro Poblado de Valencia","10 cm","2025-08-28",[-74.7473,3.9176,-74.7372,3.9258]],["Cunday. Centro Poblado de El Revés","10 cm","2025-01-13",[-74.7277,4.0226,-74.7238,4.0264]]]],["image2|orto73275flandes",[["Flandes. Centro Poblado de Paradero I","10 cm","2025-08-08",[-74.835,4.2199,-74.8242,4.2267]],["Flandes. Centro Poblado de Condominio Santa Ana Y Palma Real","10 cm","2025-08-19",[-74.8617,4.2072,-74.8523,4.2145]],["Flandes","50 cm","2023-05-03",[-74.915,4.1857,-74.7747,4.2949]]]],["image2|orto73352icononzo",[["Icononzo. Centro Poblado de Patecuinde","10 cm","2025-08-30",[-74.5894,4.0917,-74.5853,4.0957]]]],["image2|orto73270falan",[["Falan","50 cm","2023-07-23",[-75.0722,4.9994,-74.8772,5.1823]]]],["image|orto73349honda",[["Honda","50 cm","2023-05-03",[-74.8931,5.028,-74.7066,5.33]]]],["image2|orto73443sansebastiandemariquita",[["San Sebastián De Mariquita","50 cm","2023-07-01",[-75.0151,5.1372,-74.7902,5.317]]]],["image2|orto73520palocabildo",[["Palocabildo","50 cm","2023-07-23",[-75.0699,5.0418,-74.9787,5.1519]]]],["image2|orto73055armero",[["Armero","50 cm","2023-01-28",[-75.0225,4.8826,-74.705,5.1487]]]]];
  // sensors named in the catalog summaries (the rest do not say it in the summary; see each record's metadata in Colombia en Mapas)
  const SENSOR = {"Planadas (cabecera)|2020-08-26":"Dron (UAV) cámara Soda", "Ataco (cabecera)|2020-08-25":"Dron (UAV) cámara Soda",
    "Planadas|2020-11-03":"Vexcel UltraCam (avión)", "Planadas|2019-08-21":"Vexcel UltraCam (avión)", "Ataco|2019-08-01":"Vexcel UltraCam D (avión)",
    "Chaparral (cabecera)|2020-10-22":"Vexcel UltraCam D (avión)", "Rioblanco (cabecera)|2020-11-08":"Vexcel UltraCam D (avión)",
    "Chaparral|2020-10-27":"Vexcel UltraCam D y Sony RX1R II", "Villarrica (cabecera)|2021-11-19":"Cámara Sony",
    "Ataco. Centro Poblado de Polecito|2023-06-15":"Vexcel Eagle Mark 3 (avión)", "Ataco. Centro Poblado de Santiago Pérez|2023-06-14":"Vexcel Eagle Mark 3 (avión)",
    "Ataco. Centro Poblado de Monteloro|2023-06-14":"Vexcel Eagle Mark 3 (avión)"};
  const CATALOGO = "https://www.colombiaenmapas.gov.co/";
  const R = 20037508.342789244, HOST = "https://mapas2.igac.gov.co/";
  const DEP = {url:HOST + "image2/rest/services/orto/orto73tolima8b2025/ImageServer",
    b:[-76.128, 2.856, -74.379, 5.346], n:"Ortoimagen IGAC del Tolima", fecha:"2025-01-23", res:"3 m", sensor:"PlanetScope"};
  const MUN = DATA.map(([p, rs]) => { const [srv, name] = p.split("|");
    const b = rs.reduce((a, r) => [Math.min(a[0], r[3][0]), Math.min(a[1], r[3][1]), Math.max(a[2], r[3][2]), Math.max(a[3], r[3][3])], [180, 90, -180, -90]);
    const url = `${HOST}${srv}/rest/services/orto/${name}/ImageServer`;
    return {url, b, tomas:rs.map(r => { const n = r[0], mun = n.replace(/ \(cabecera\)$/, "").replace(/\. Centro Poblado de .*$/, "").replace(/ Bloque \d+$/, "");
      const tipo = / \(cabecera\)$/.test(n) ? "Cabecera" : /Centro Poblado/.test(n) ? "Centro poblado" : / Bloque /.test(n) ? "Parte del municipio" : "Municipio";
      const lugar = tipo === "Centro poblado" ? n.replace(/^.*Centro Poblado de /, "") : tipo === "Cabecera" ? "Cabecera municipal" : tipo === "Parte del municipio" ? n.replace(mun, "").trim() + " (parte del municipio)" : "Municipio";
      const c = parseFloat(r[1]), [lo, hi] = c <= 10 ? [0.05, 0.15] : c <= 20 ? [0.15, 0.25] : c <= 30 ? [0.25, 0.4] : [0.4, 0.8];
      const where = `name LIKE '%${r[2].replace(/-/g, "")}%' AND lowps >= ${lo} AND lowps < ${hi}`
        + (tipo === "Parte del municipio" ? " AND name LIKE '%BL%'" : tipo === "Municipio" ? " AND name NOT LIKE '%BL%'" : "");
      return {id:`${name}|${r[2]}|${r[1]}|${n}`, n, mun, tipo, lugar, res:r[1], fecha:r[2], b:r[3], sensor:SENSOR[n + "|" + r[2]] || "", url, where}; })}; });
  const cm = t => parseFloat(t.res) * (/cm/.test(t.res) ? 1 : 100);
  // Leaflet tile layer over an ImageServer: the Web Mercator box of each 512-px tile goes to exportImage
  const capa = (Lf, url, extra, opts) => { const T = Lf.TileLayer.extend({getTileUrl(c){
      const s = 2 * R / 2 ** this._getZoomForUrl(), x0 = -R + c.x * s, y1 = R - c.y * s;
      return `${url}/exportImage?bbox=${x0},${y1 - s},${x0 + s},${y1}&bboxSR=3857&imageSR=3857&size=512,512&${this._igacExtra || extra}&f=image`; }});
    const b = opts.b; return new T("", {tileSize:512, zoomOffset:-1, keepBuffer:4, updateWhenZooming:false,
      bounds:Lf.latLngBounds([b[1], b[0]], [b[3], b[2]]), ...opts.o}); };
  const ATTR = "Ortoimágenes © IGAC (CC BY 4.0)";
  const tomas = () => MUN.flatMap(m => m.tomas);
  // which photos the user turned off (📋 list), remembered on this device
  const OFF_KEY = "satTolima.ortoIgacOff";
  let off = new Set(); try { off = new Set(JSON.parse(localStorage.getItem(OFF_KEY) || "[]")); } catch (e) {}
  const guardar = () => { try { localStorage.setItem(OFF_KEY, JSON.stringify([...off])); } catch (e) {} };
  let grupo = null, LL = null; const capas = new Map();
  // the 📷 label asks how the photo under the map centre is doing; it is told when tiles arrive or fail
  let alCambiar = null, tAviso = 0;
  const aviso = () => { clearTimeout(tAviso); tAviso = setTimeout(() => alCambiar && alCambiar(), 300); };
  // Drawing: one layer per service AND resolution (10 / 20 / 30 / 50 cm), coarse below and fine on top. Each tile is one
  // request whose mosaicRule keeps only the photos of that resolution that are switched on (OR of their filters).
  // Photos of different resolutions must not share a request: IGAC's servers ignore the sort order we ask for and drew
  // the 50 cm photo over the 10 cm one (checked on Chicoral). And one layer per photo sent up to 10 heavy requests per
  // tile to the same service, which saturated it ("503 Wait timeout") and left the 10 cm photos undrawn.
  const regla = ts => encodeURIComponent(JSON.stringify({where:ts.map(t => `(${t.where})`).join(" OR ")}));
  const extra = ts => `format=png32&transparent=true&bandIds=0,1,2&mosaicRule=${regla(ts)}`;
  const caja = ts => ts.reduce((a, t) => [Math.min(a[0], t.b[0]), Math.min(a[1], t.b[1]), Math.max(a[2], t.b[2]), Math.max(a[3], t.b[3])], [180, 90, -180, -90]);
  // IGAC answers 503 when busy: try a failed tile again up to 3 times (after 3, 8 and 20 s)
  const reintentar = l => l.on("tileload tileerror", aviso).on("tileerror", e => { const img = e.tile, n = (img._igacN || 0) + 1;
    img._igacN = n; if (n > 3) return; const src = img.src.replace(/&_r=\d+$/, "");
    setTimeout(() => { if (img.isConnected) img.src = `${src}&_r=${n}`; }, [3000, 8000, 20000][n - 1]); });
  // groups of photos drawn together: same service, same resolution
  const GRUPOS = MUN.flatMap(m => [...new Set(m.tomas.map(cm))].map(c => ({k:`${m.url}|${c}`, url:m.url, c, tomas:m.tomas.filter(t => cm(t) === c)})))
    .sort((a, b) => b.c - a.c);
  const NADA = [0, 0, 1e-6, 1e-6];   // box with no photo switched on: no tiles are asked for
  // a toggle only changes the filter of its own group and redraws that layer in place (order and labels stay)
  const ponerGrupo = g => { const l = capas.get(g.k); if (!l) return;
    const ts = g.tomas.filter(visible), b = ts.length ? caja(ts) : NADA;
    l.options.bounds = LL.latLngBounds([b[1], b[0]], [b[3], b[2]]); l._igacExtra = extra(ts.length ? ts : g.tomas);
    if (l._map) l.redraw(); };
  const leaflet = Lf => { LL = Lf; grupo = Lf.layerGroup([reintentar(
      capa(Lf, DEP.url, "format=jpg&renderingRule=" + encodeURIComponent(JSON.stringify({rasterFunction:"Truecolor"})),
        {b:DEP.b, o:{minZoom:7, maxNativeZoom:16, maxZoom:22, attribution:ATTR}}))]);
    for (const g of GRUPOS) { const b = caja(g.tomas);
      const l = reintentar(capa(Lf, g.url, "", {b, o:{minZoom:12, maxNativeZoom:21, maxZoom:22}}));
      capas.set(g.k, l); ponerGrupo(g); grupo.addLayer(l); }
    return grupo; };
  const visible = t => !off.has(t.id);
  // turn one photo (or a list) on or off: only the services involved are redrawn
  const mostrar = (ts, on) => { ts = [].concat(ts); for (const t of ts) on ? off.delete(t.id) : off.add(t.id); guardar();
    for (const g of GRUPOS) if (ts.some(t => g.tomas.includes(t))) ponerGrupo(g); };
  // state of a photo on screen: "ok" (some tile arrived), "cargando" (IGAC still working on it) or "error" (IGAC did not
  // answer, even after 3 retries); the label then says so instead of claiming 10 cm while the 3 m mosaic shows
  const estado = t => { const g = GRUPOS.find(g => g.tomas.includes(t)), l = g && capas.get(g.k);
    if (!l || !l._map) return "ok";
    const ts = Object.values(l._tiles || {}).filter(x => x.current).map(x => x.el);
    if (!ts.length || ts.some(el => el.complete && el.naturalWidth > 0)) return "ok";
    return ts.every(el => (el._igacN || 0) > 3) ? "error" : "cargando"; };
  const dentro = (b, lon, lat) => lon > b[0] && lon < b[2] && lat > b[1] && lat < b[3];
  // the photos whose box holds a point, finest first (then newest)
  const tomasEn = (lon, lat) => tomas().filter(t => visible(t) && dentro(t.b, lon, lat))
    .sort((a, b) => cm(a) - cm(b) || b.fecha.localeCompare(a.fecha));
  const COLOR = t => ({10:"#e0322b", 20:"#f08c00", 30:"#9b4dca", 50:"#2f7bd8"})[cm(t)] || "#888";
  return {DEP, MUN, CATALOGO, leaflet, dentro, tomasEn, tomas, cm, COLOR, visible, mostrar, estado, set alCambiar(f) { alCambiar = f; }};
})();
