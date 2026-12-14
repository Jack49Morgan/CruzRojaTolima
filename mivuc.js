// 🏙️ Datos de la Alcaldía de Ibagué: MIVUC (Modelo Integral de Información y Validación Urbana Construcción), publicados
// en ArcGIS Online (organización dky8sxmuaUSlXW9a, servicios públicos y abiertos con CORS, sin llave). Se consultan en vivo.
// · Observatorio Catastral: "Numero_de_Pisos" = un polígono por cada piso de cada construcción (planta PS-01, PS-02…, N_PISOS = el piso),
//   374.000 polígonos en el municipio. En 3D cada piso es una losa de 3 m: base (N-1)·3, techo N·3 (edif3d.js y Análisis).
// · Capas y cifras para Análisis espacial (comunas, barrios, amenaza y riesgo del POT, informalidad, equipamientos…).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const MIVUC = (() => {
  const R = "https://services7.arcgis.com/dky8sxmuaUSlXW9a/arcgis/rest/services/";
  const EXT = {w:-75.41, e:-75.046, s:4.298, n:4.56};          // municipio de Ibagué (extensión del catastro)
  const PISO = 3;                                               // metros por piso
  const cubre = b => b.e > EXT.w && b.w < EXT.e && b.n > EXT.s && b.s < EXT.n;
  const url = (svc, i) => R + encodeURIComponent(svc) + "/FeatureServer/" + i + "/query";
  // POST: zonas grandes no caben en la URL (form-urlencoded es una petición "simple": sin preflight CORS)
  async function q(svc, i, p){
    const body = new URLSearchParams(Object.entries(p).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]));
    const r = await fetch(url(svc, i), {method:"POST", body}); if (!r.ok) throw new Error("MIVUC " + r.status);
    const d = await r.json(); if (d.error) throw new Error("MIVUC: " + (d.error.message || d.error.code)); return d; }
  const env = b => ({geometry:{xmin:b.w, ymin:b.s, xmax:b.e, ymax:b.n, spatialReference:{wkid:4326}}, geometryType:"esriGeometryEnvelope", inSR:4326, spatialRel:"esriSpatialRelIntersects"});
  // zona de Análisis (polys = [[ [lat,lon]… ]…]) como polígono Esri: anillos exteriores en sentido horario
  function zonaEsri(polys){
    const area = r => { let a = 0; for (let k = 0, j = r.length - 1; k < r.length; j = k++) a += (r[j][0] - r[k][0]) * (r[j][1] + r[k][1]); return a; };   // >0 = horario (x=lon, y=lat)
    const rings = [];
    for (const p of polys) p.forEach((ring, n) => { let c = ring.map(([la, lo]) => [+lo.toFixed(6), +la.toFixed(6)]);
      if (c.length && (c[0][0] !== c.at(-1)[0] || c[0][1] !== c.at(-1)[1])) c.push(c[0]);
      if ((area(c) > 0) !== (n === 0)) c = c.reverse(); rings.push(c); });
    return {geometry:{rings, spatialReference:{wkid:4326}}, geometryType:"esriGeometryPolygon", inSR:4326, spatialRel:"esriSpatialRelIntersects"}; }
  const stat = (campo, tipo = "count", nombre = "n") => ({statisticType:tipo, onStatisticField:campo, outStatisticFieldName:nombre});
  async function contar(svc, i, geo, where = "1=1"){ return (await q(svc, i, {...geo, where, returnCountOnly:true, f:"json"})).count || 0; }
  async function porGrupo(svc, i, geo, campo, where = "1=1"){
    const d = await q(svc, i, {...geo, where, groupByFieldsForStatistics:campo, outStatistics:[stat("OBJECTID")], f:"json"});
    return (d.features || []).map(f => [f.attributes[campo], f.attributes.n]); }
  // GeoJSON (lat/lon) de una capa, por páginas de 2000 (4 a la vez), hasta max
  async function geojson(svc, i, p, max = 20000){
    const base = {where:"1=1", outFields:"*", outSR:4326, geometryPrecision:6, f:"geojson", ...p};
    const n = Math.min(await contar(svc, i, base, base.where), max), out = [];
    const pags = []; for (let o = 0; o < n; o += 2000) pags.push(o);
    for (let k = 0; k < pags.length; k += 4) for (const d of await Promise.all(pags.slice(k, k + 4).map(o =>
      q(svc, i, {...base, orderByFields:"OBJECTID", resultOffset:o, resultRecordCount:Math.min(2000, n - o)})))) out.push(...(d.features || []));
    return {type:"FeatureCollection", features:out}; }

  // ---------- pisos del Observatorio Catastral, para 3D ----------
  const SVC_P = "Observatorio_Catastral_MIVUC_WFL1", LY_P = 1, WHERE_P = "N_PISOS >= 1 AND N_PISOS <= 60";
  const RM = 6378137, D = 180 / Math.PI;
  const merc = (x, y) => [x / RM * D, (2 * Math.atan(Math.exp(y / RM)) - Math.PI / 2) * D];
  const aMerc = (lon, lat) => [lon / D * RM, Math.log(Math.tan(Math.PI / 4 + lat / D / 2)) * RM];
  // geometría cuantizada (enteros de 0,25 m con deltas): unas 4 veces menos bytes que GeoJSON
  async function pisos(b, {max = 60000, onProg} = {}){
    const c = [(b.w + b.e) / 2, (b.s + b.n) / 2]; let bb = {...b}, n = await contar(SVC_P, LY_P, env(bb), WHERE_P), parcial = false;
    for (let k = 0; k < 3 && n > max; k++) { const f = Math.sqrt(max / n) * .95, hw = (bb.e - bb.w) / 2 * f, hh = (bb.n - bb.s) / 2 * f;   // muchos: solo el centro
      bb = {w:c[0] - hw, e:c[0] + hw, s:c[1] - hh, n:c[1] + hh}; n = await contar(SVC_P, LY_P, env(bb), WHERE_P); parcial = true; }
    n = Math.min(n, max); if (!n) return {f:[], b:bb, parcial};
    const [x0, y1] = aMerc(bb.w - .001, bb.n + .001), [x1, y0] = aMerc(bb.e + .001, bb.s - .001);
    const quant = {mode:"view", originPosition:"upperLeft", tolerance:.25, extent:{xmin:x0, ymin:y0, xmax:x1, ymax:y1, spatialReference:{wkid:3857}}};
    const p = {...env(bb), where:WHERE_P, outFields:"N_PISOS,OBJECTID", outSR:3857, quantizationParameters:quant, orderByFields:"OBJECTID", f:"json"};
    const pags = []; for (let o = 0; o < n; o += 2000) pags.push(o);
    const out = []; let hechas = 0;
    const pag = async o => { const d = await q(SVC_P, LY_P, {...p, resultOffset:o, resultRecordCount:Math.min(2000, n - o)});
      const [sx, sy] = d.transform.scale, [tx, ty] = d.transform.translate;
      for (const f of d.features || []) { const rs = f.geometry?.rings; if (!rs?.length) continue;
        const ring = []; let qx = 0, qy = 0;
        for (const [dx, dy] of rs[0]) { qx += dx; qy += dy; ring.push(merc(tx + qx * sx, ty - qy * sy)); }
        if (ring.length < 4) continue;
        out.push({ring, p:f.attributes.N_PISOS, id:f.attributes.OBJECTID}); }
      onProg?.(++hechas, pags.length); };
    for (let k = 0; k < pags.length; k += 6) await Promise.all(pags.slice(k, k + 6).map(pag));
    return {f:out, b:bb, parcial}; }
  // ---------- construcciones (no polígonos) ----------
  // El catastro parte cada piso en varios polígonos y los apartamentos de un edificio (propiedad horizontal) repiten la planta
  // de cada piso: contar polígonos del piso 1 daba unas 3 veces más que Google. Una construcción = predio + letra de la
  // construcción (A, B, C… casa, anexo, bodega); en propiedad horizontal (posición 22 = 9) el predio matriz + edificio (torre).
  // Agrupado en el servidor (MAX de N_PISOS por construcción): así se sabe cuántas construcciones tienen 1, 2, 3… pisos.
  const CONS_G = "CASE WHEN SUBSTRING(codigo,22,1)='9' THEN SUBSTRING(codigo,1,24) ELSE codigo END,identifica";
  async function construcciones(geo, {max = 80000} = {}){
    const p = {...geo, where:WHERE_P, groupByFieldsForStatistics:CONS_G, orderByFields:CONS_G, outStatistics:[stat("N_PISOS", "max", "p")], f:"json"};
    const hist = {}, lotes = new Set(); let n = 0, parcial = false;
    for (let o = 0; ; o += 8000) {
      const ds = await Promise.all([0, 2000, 4000, 6000].map(k => q(SVC_P, LY_P, {...p, resultOffset:o + k, resultRecordCount:2000})));
      let fin = false;
      for (const d of ds) { const fs = d.features || [];
        for (const f of fs) { const a = f.attributes, k = String(a.EXPR_1 ?? Object.entries(a).find(([c]) => /^expr/i.test(c))?.[1] ?? "");
          n++; hist[a.p] = (hist[a.p] || 0) + 1; lotes.add(k.slice(0, 21)); }
        if (fs.length < 2000) fin = true; }
      if (fin) break; if (n >= max) { parcial = true; break; } }
    return {n, lotes:lotes.size, hist, parcial}; }
  // la construcción del catastro bajo un punto: sus pisos (el más alto), código y área de la planta baja
  async function enPunto(lon, lat){
    const d = await q(SVC_P, LY_P, {geometry:{x:lon, y:lat, spatialReference:{wkid:4326}}, geometryType:"esriGeometryPoint", inSR:4326, spatialRel:"esriSpatialRelIntersects",
      where:WHERE_P, outFields:"codigo,identifica,N_PISOS,Area_Sh", returnGeometry:false, f:"json"});
    const fs = (d.features || []).map(f => f.attributes); if (!fs.length) return null;
    const top = fs.reduce((a, b) => b.N_PISOS > a.N_PISOS ? b : a), uno = fs.find(f => f.N_PISOS === 1) || top;
    return {pisos:top.N_PISOS, codigo:uno.codigo, letra:uno.identifica, area:uno.Area_Sh, ph:String(uno.codigo || "")[21] === "9"}; }
  // ¿un punto (lon, lat) cae dentro de alguna construcción del catastro? (rejilla de ~55 m para no recorrer todo)
  function indice(fs){
    const G = new Map(), K = 2000, key = (i, j) => i * 1e6 + j;
    fs.forEach((f, n) => { let w = 180, e = -180, s = 90, nn = -90; for (const [x, y] of f.ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > nn) nn = y; }
      f.bb = [w, s, e, nn];
      for (let i = Math.floor(s * K); i <= Math.floor(nn * K); i++) for (let j = Math.floor(w * K); j <= Math.floor(e * K); j++) { const k = key(i, j); (G.get(k) || G.set(k, []).get(k)).push(n); } });
    const dentro = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    return (x, y) => { for (const n of G.get(key(Math.floor(y * K), Math.floor(x * K))) || []) { const f = fs[n], b = f.bb;
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && dentro(x, y, f.ring)) return true; } return false; }; }
  // GeoJSON para MapLibre: cada piso es una losa (base, h); props extra opcionales
  const losas = (fs, extra) => fs.map(f => ({type:"Feature", properties:{h:f.p * PISO, base:(f.p - 1) * PISO, cat:1, piso:f.p, ...(extra ? extra(f) : {})},
    geometry:{type:"Polygon", coordinates:[f.ring]}}));
  const FUENTE = "Observatorio Catastral MIVUC, Alcaldía de Ibagué (un polígono por piso; 3 m por piso)";

  // 📷 Ortofotos de la Alcaldía (visores "Ortofoto urbana/rural" de MIVUC), teselas XYZ de Falcon Precision; ¡ojo: la ruta es Z{z}/{y}/{x}!
  // Urbana: vuelo 2025 (teselas generadas el 2 jun 2025), hasta zoom 21 (~7 cm), con CORS (sirve también en 3D y en imágenes).
  // Rural: todo el municipio hasta zoom 18 (~60 cm), SIN CORS: solo en mapas Leaflet (2D), no en MapLibre ni en capturas.
  const ORTO = {
    u:{t:"https://xyz-ibague-col.falconprecision.co/Z{z}/{y}/{x}.png", z:21, b:[-75.278, 4.372, -75.102, 4.480], cors:true,
       n:"Ortofoto urbana de Ibagué", fecha:"2025 (procesada el 2 jun 2025)"},
    r:{t:"https://xyz1.falconprecision.co/ibague-rural-v1/Z{z}/{y}/{x}.png", z:18, b:[-75.59, 4.19, -74.88, 4.75], cors:false,
       n:"Ortofoto rural de Ibagué", fecha:"sin fecha publicada"},
    a:"Ortofoto © Alcaldía de Ibagué (MIVUC) · Falcon Precision",
    m3d:"https://3d-ibague-col.falconprecision.co/", v360:"https://360-ibague.kasay.com.co/"};
  const enOrto = (k, lon, lat) => { const b = ORTO[k].b; return lon > b[0] && lon < b[2] && lat > b[1] && lat < b[3]; };
  // Leaflet: imagen de Esri debajo (fuera de las ortofotos), rural encima y urbana arriba
  // more fluid: keep a wider ring of tiles loaded (panning shows them at once), do not fetch tiles in the middle of a
  // zoom animation (the scaled-up lower zoom shows until it ends), and the photo layers never ask for tiles outside their area
  const FLUIDO = {keepBuffer:6, updateWhenZooming:false, updateInterval:150};
  const ortoLeaflet = (Lf, sat, max = 22) => { Lf.Util.setOptions(sat, FLUIDO); return Lf.layerGroup([sat,
    // urbana en 2D hasta zoom 20 (~15 cm): el servidor es HTTP/1.1 (6 teselas a la vez) y a zoom 21 hacen falta 4 veces más
    ...["r", "u"].map(k => Lf.tileLayer(ORTO[k].t, {...FLUIDO, maxNativeZoom:k === "u" ? 20 : ORTO[k].z, maxZoom:max, minZoom:k === "u" ? 12 : 10,
      bounds:Lf.latLngBounds([ORTO[k].b[1], ORTO[k].b[0]], [ORTO[k].b[3], ORTO[k].b[2]]), attribution:k === "u" ? ORTO.a : ""}))]); };
  // MapLibre: solo la urbana (la rural no tiene CORS)
  const ortoML = () => ({type:"raster", tiles:[ORTO.u.t], tileSize:256, minzoom:12, maxzoom:ORTO.u.z, bounds:ORTO.u.b, attribution:ORTO.a});

  return {ORTO, enOrto, ortoLeaflet, ortoML, R, EXT, PISO, cubre, q, env, zonaEsri, contar, porGrupo, geojson, pisos, indice, losas, FUENTE, stat, construcciones, enPunto};
})();
