// 🏛️ Catastro del IGAC (Base Catastral Pública, octubre de 2026, CC BY 4.0) para los municipios del Tolima distintos de Ibagué:
// una construcción = un polígono con su número de pisos. Se consulta en vivo (ArcGIS Online, con CORS, sin llave), solo en las
// celdas de 0,005° donde hay construcciones (data/cem/catastro-igac.json, tools/colombia_en_mapas.py).
// Ibagué no está en esta base: allí se usa el Observatorio Catastral de la Alcaldía (mivuc.js), que esta pieza complementa.
// En lo rural solo hay datos buenos en algunos municipios (Chaparral, Planadas, Melgar, Espinal, Ataco, Rioblanco).
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const CatIGAC = (() => {
  const R = "https://services2.arcgis.com/RVvWzU3lgJISqdke/arcgis/rest/services/Base_Catastral_Publica_del_Gestor_IGAC_10_2026/FeatureServer/";
  const CAPAS = [3, 12];                   // urban and rural constructions
  const PISO = 3, CELDA = 200;             // metres per floor · cells per degree
  const W = "codigo_municipio LIKE '73%' AND NUMERO_PISOS >= 1 AND NUMERO_PISOS <= 60";   // (one record says 2024 floors)
  const FUENTE = "IGAC, Base Catastral Pública (octubre de 2026)";
  let idxP = null, IDX = null;
  const indice = () => idxP ||= fetch("data/cem/catastro-igac.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => IDX = d).catch(e => { idxP = null; throw e; });
  const nCelda = k => IDX?.c[k] || 0;      // constructions in a cell "i_j" (0 until indice() has loaded)
  // constructions in a box, about (cells that touch it)
  const cubre = b => { if (!IDX) return false; const i1 = Math.floor(b.n * CELDA), j1 = Math.floor(b.e * CELDA), i0 = Math.floor(b.s * CELDA), j0 = Math.floor(b.w * CELDA);
    if ((i1 - i0) * (j1 - j0) > 8000) return true;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (IDX.c[i + "_" + j]) return true; return false; };
  async function q(capa, p){
    const body = new URLSearchParams(Object.entries({f:"json", where:W, ...p}).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]));
    const r = await fetch(R + capa + "/query", {method:"POST", body}); if (!r.ok) throw new Error("IGAC " + r.status);
    const d = await r.json(); if (d.error) throw new Error("IGAC: " + (d.error.message || d.error.code)); return d; }
  const env = b => ({geometry:{xmin:b.w, ymin:b.s, xmax:b.e, ymax:b.n, spatialReference:{wkid:4326}}, geometryType:"esriGeometryEnvelope", inSR:4326, spatialRel:"esriSpatialRelIntersects"});
  // constructions of a box: [{ring:[[lon,lat]…], p:floors, id, cod, letra}] (same shape as MIVUC.pisos, one item per construction)
  async function construcciones(b, {max = 20000} = {}){
    const out = []; let parcial = false;
    await Promise.all(CAPAS.map(async c => { for (let o = 0; ; o += 2000) {
      const d = await q(c, {...env(b), outFields:"OBJECTID,NUMERO_PISOS,CODIGO,IDENTIFICADOR", outSR:4326, geometryPrecision:6, orderByFields:"OBJECTID", resultOffset:o, resultRecordCount:2000});
      for (const f of d.features || []) { const a = f.attributes, rs = f.geometry?.rings || [];
        // outer rings (clockwise) are parts of the building; holes (patios) are left filled
        rs.forEach((ring, n) => { if (ring.length < 4) return; let ar = 0; for (let k = 0; k < ring.length - 1; k++) ar += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1];
          if (n && ar > 0) return; out.push({ring, p:a.NUMERO_PISOS, id:`i${c}_${a.OBJECTID}_${n}`, cod:a.CODIGO, letra:a.IDENTIFICADOR}); }); }
      if ((d.features || []).length < 2000 && !d.exceededTransferLimit) break; if (o + 2000 >= max) { parcial = true; break; } } }));
    return {f:out, b, parcial}; }
  // how many constructions of each number of floors inside an area (geo = MIVUC.zonaEsri(polys)): counted by the server
  async function porPisos(geo){
    const hist = {}; let n = 0, rural = 0;
    await Promise.all(CAPAS.map(async c => { const d = await q(c, {...geo, groupByFieldsForStatistics:"NUMERO_PISOS", outStatistics:[{statisticType:"count", onStatisticField:"OBJECTID", outStatisticFieldName:"n"}]});
      for (const f of d.features || []) { const a = f.attributes, k = a.n ?? a.N; hist[a.NUMERO_PISOS] = (hist[a.NUMERO_PISOS] || 0) + k; n += k; if (c === 12) rural += k; } }));
    return {n, rural, hist}; }
  async function enPunto(lon, lat){
    if (!nCelda(`${Math.floor(lat * CELDA)}_${Math.floor(lon * CELDA)}`)) return null;
    const ds = await Promise.all(CAPAS.map(c => q(c, {geometry:{x:lon, y:lat, spatialReference:{wkid:4326}}, geometryType:"esriGeometryPoint", inSR:4326, spatialRel:"esriSpatialRelIntersects",
      outFields:"CODIGO,IDENTIFICADOR,NUMERO_PISOS", returnGeometry:false})));
    const fs = ds.flatMap(d => (d.features || []).map(f => f.attributes)); if (!fs.length) return null;
    const a = fs.reduce((x, y) => y.NUMERO_PISOS > x.NUMERO_PISOS ? y : x);
    return {pisos:a.NUMERO_PISOS, codigo:a.CODIGO, letra:a.IDENTIFICADOR}; }
  return {PISO, FUENTE, indice, nCelda, cubre, construcciones, porPisos, enPunto};
})();
