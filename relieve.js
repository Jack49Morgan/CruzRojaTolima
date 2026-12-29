// Relief (elevation) for every tool of the site, always from the best DEM available at each place:
//   1. IGAC terrain model (MDT, 5–10 m, bare ground) where a municipio has one;
//   2. GEM-15 of Google (15 m, bare ground) for the rest of Tolima and ~15 km around;
//   3. Copernicus DEM GLO-30 (30 m) only where GEM-15 has no data (cloudy high mountain, some forest, water);
//   4. Mapzen/AWS Terrain Tiles (SRTM, ~30 m) farther out.
// 1 to 3 are our own tiles in data/relieve/ (tools/relieve_tiles.py); indice.json says which exist. Where a zoom has no tile of
// its own, the next coarser one is interpolated, so heights stay continuous.
// For MapLibre: sources: {dem: Relieve.fuente(13)} (registers the relieve:// protocol). For calculations: Relieve.tile(z, x, y)
// → Float32Array(256×256) in metres, Relieve.altura(lat, lon), Relieve.origen(lat, lon) → which DEM that point uses.
const Relieve = (() => {
  const BASE = new URL("data/relieve/", document.currentScript?.src || location.href).href, VER = "3";
  const MAPZEN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/";
  const A_COP = '<a href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM" target="_blank" rel="noopener">Copernicus DEM GLO-30</a> © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, suministrado por la Unión Europea y la ESA';
  const A_GEM = '<a href="https://developers.google.com/earth-engine/datasets/catalog/projects_climate-and-sustainability_assets_gem-15_v1_1" target="_blank" rel="noopener">GEM-15</a> (Google)';
  const A_IGAC = '<a href="https://www.colombiaenmapas.gov.co/" target="_blank" rel="noopener">IGAC</a> (MDT)';
  const A_MZ = '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen/AWS Terrain Tiles</a>';
  const rad = Math.PI / 180;
  const IGAC = true;    // data/relieve/ holds IGAC tiles (tools/relieve_tiles.py --igac)
  let idx = null, idxP = null;
  const indice = () => idxP ||= fetch(BASE + "indice.json?v=" + VER).then(r => { if (!r.ok) throw new Error("indice " + r.status); return r.json(); })
    .catch(() => { idxP = null; return {z:{}, igac:[]}; }).then(d => idx = d);
  const hay = (I, z, x, y) => (I.z[z]?.[x] || []).some(([a, b]) => y >= a && y <= b);
  const url = (z, x, y) => `${BASE}${z}/${x}/${y}.webp?v=${VER}`;
  // address of the picture of a tile (after indice()), to read it ahead into the browser cache
  const direccion = (z, x, y) => idx && hay(idx, z, x, y) ? url(z, x, y) : mapzen(z, x, y);
  const mapzen = (z, x, y) => `${MAPZEN}${z}/${x}/${y}.png`;

  // ---------- picture ↔ heights ----------
  async function decodifica(blob){
    const im = await createImageBitmap(blob, {colorSpaceConversion:"none", premultiplyAlpha:"none"});
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close?.();
    const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) h[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768;
    return h;
  }
  async function codifica(h){
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), im = g.createImageData(256, 256), d = im.data;
    for (let i = 0; i < 65536; i++) { const v = h[i] + 32768, e = Math.floor(v); d[4 * i] = e >> 8; d[4 * i + 1] = e & 255; d[4 * i + 2] = Math.floor((v - e) * 256); d[4 * i + 3] = 255; }
    g.putImageData(im, 0, 0);
    return (await new Promise(ok => c.toBlob(ok, "image/png"))).arrayBuffer();
  }
  const baja = async (u, signal) => { const r = await fetch(u, {signal}); if (!r.ok) throw new Error("Relieve " + r.status); return r; };

  // ---------- heights of one tile ----------
  const cache = new Map();
  // coarser zoom that has this place, or 0 when it is outside our tiles
  function padre(I, z, x, y){ for (let d = 1; z - d >= 7; d++) if (hay(I, z - d, x >> d, y >> d)) return z - d; return 0; }
  function tile(z, x, y){
    const k = `${z}/${x}/${y}`; let p = cache.get(k);
    if (p) { cache.delete(k); cache.set(k, p); return p; }
    p = (async () => { const I = idx || await indice();
      if (hay(I, z, x, y)) return decodifica(await (await baja(url(z, x, y))).blob());
      const q = padre(I, z, x, y); if (q) return deriva(z, x, y, q);
      if (z > 15) return deriva(z, x, y, 15);
      return decodifica(await (await baja(mapzen(z, x, y))).blob()); })().catch(() => { cache.delete(k); return null; });
    cache.set(k, p); if (cache.size > 240) cache.delete(cache.keys().next().value);
    return p;
  }
  // bilinear zoom-in from level q, reading the neighbour tiles at the edges
  async function deriva(z, x, y, q, lee = tile){
    const s = 2 ** (z - q), X0 = x * 256 / s, Y0 = y * 256 / s, n = 256 / s;
    const a0 = Math.floor((X0 - .5) / 256), a1 = Math.floor((X0 + n + .5) / 256), b0 = Math.floor((Y0 - .5) / 256), b1 = Math.floor((Y0 + n + .5) / 256);
    const T = new Map(), P = [];
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) P.push(Promise.resolve(lee(q, a, b)).then(h => T.set(a + "," + b, h)));
    await Promise.all(P);
    const cx = x >> (z - q), cy = y >> (z - q), C = T.get(cx + "," + cy); if (!C) throw new Error("sin relieve");
    const at = (i, j) => { const t = T.get((i >> 8) + "," + (j >> 8)); if (t) return t[(j & 255) * 256 + (i & 255)];
      return C[Math.min(255, Math.max(0, j - cy * 256)) * 256 + Math.min(255, Math.max(0, i - cx * 256))]; };
    const h = new Float32Array(65536);
    for (let j = 0; j < 256; j++) { const v = Y0 + (j + .5) / s - .5, j0 = Math.floor(v), fy = v - j0;
      for (let i = 0; i < 256; i++) { const u = X0 + (i + .5) / s - .5, i0 = Math.floor(u), fx = u - i0;
        h[j * 256 + i] = (at(i0, j0) * (1 - fx) + at(i0 + 1, j0) * fx) * (1 - fy) + (at(i0, j0 + 1) * (1 - fx) + at(i0 + 1, j0 + 1) * fx) * fy; } }
    return h;
  }

  // ---------- one point ----------
  const ZP = () => IGAC ? 14 : 13;
  async function altura(lat, lon, z){
    await indice(); z ||= ZP();
    const n = 2 ** z * 256, s = Math.sin(lat * rad), X = (lon + 180) / 360 * n - .5, Y = (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - .5;
    const x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0; let sum = 0, w = 0;
    for (const [dx, dy, p] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const a = x0 + dx, b = y0 + dy, t = await tile(z, a >> 8, b >> 8); if (t) { sum += t[(b & 255) * 256 + (a & 255)] * p; w += p; } }
    return w > .25 ? sum / w : null;
  }
  const dentro = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  // data/relieve/gem.png: white where the heights are GEM-15 (over the box I.gem.caja)
  let mascP = null;
  const mascara = () => mascP ||= fetch(BASE + "gem.png?v=" + VER).then(r => { if (!r.ok) throw new Error("gem " + r.status); return r.blob(); }).then(b => createImageBitmap(b)).then(im => {
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, b = new Uint8Array(c.width * c.height); for (let i = 0; i < b.length; i++) b[i] = d[4 * i] > 127 ? 1 : 0;
    return {w:c.width, h:c.height, b}; }).catch(() => { mascP = null; return null; });
  async function esGem(I, lat, lon){
    const c = I.gem?.caja; if (!c || lon < c[0] || lat < c[1] || lon >= c[2] || lat > c[3]) return false;
    const m = await mascara(); if (!m) return false;
    return !!m.b[Math.min(m.h - 1, Math.floor((c[3] - lat) / (c[3] - c[1]) * m.h)) * m.w + Math.floor((lon - c[0]) / (c[2] - c[0]) * m.w)];
  }
  // which DEM a point comes from: {n: name, celda: metres as used here (our tiles are ~10 m at the finest), modelo: original cell, tipo}
  async function origen(lat, lon){
    const I = await indice();
    for (const h of I.igac || []) for (const P of h.g.type === "Polygon" ? [h.g.coordinates] : h.g.coordinates)
      if (P.reduce((c, r) => c !== dentro(lon, lat, r), false)) return {n:"MDT del IGAC" + (h.mun ? `, ${h.mun}` : ""), celda:Math.max(10, h.celda), modelo:h.celda, tipo:"igac", fecha:h.fecha};
    if (await esGem(I, lat, lon)) return {n:"GEM-15 (Google)", celda:19, modelo:15, tipo:"gem"};
    const c = I.copernicus?.caja; if (c && lon >= c[0] && lat >= c[1] && lon <= c[2] && lat <= c[3]) return {n:"Copernicus GLO-30", celda:30, tipo:"copernicus"};
    return {n:"Mapzen/AWS (SRTM)", celda:30, tipo:"mapzen"};
  }

  // ---------- MapLibre ----------
  let registrado = false;
  function registrar(){
    if (registrado || !window.maplibregl) return; registrado = true;
    maplibregl.addProtocol("relieve", async (p, ab) => ({data:await cuadro(...p.url.replace("relieve://", "").split("/").map(Number), ab.signal)}));
  }
  // finest zoom of our own tiles that has this place (z itself, or the one it is interpolated from); 0 = only Mapzen has it
  const propio = async (z, x, y) => { const I = idx || await indice(); return hay(I, z, x, y) ? z : padre(I, z, x, y); };
  // one terrarium picture as an ArrayBuffer, for a raster-dem source
  async function cuadro(z, x, y, signal){
    const I = idx || await indice();
    if (hay(I, z, x, y)) return (await baja(url(z, x, y), signal)).arrayBuffer();
    if (!padre(I, z, x, y)) return (await baja(mapzen(z, x, y), signal)).arrayBuffer();
    const h = await tile(z, x, y); if (!h) throw new Error("Relieve sin datos"); return codifica(h);
  }
  // short credit for the map corner; the full Copernicus notice (creditoLargo) is in ℹ️ Altitud y relieve
  const credito = () => "Relieve: " + (IGAC ? A_IGAC + ", " : "") + A_GEM + ", " + A_COP.replace(/<\/a>.*/, "</a> (© DLR, Airbus; UE, ESA), ") + A_MZ.replace("/AWS Terrain Tiles", "");
  const creditoLargo = () => "Relieve: " + (IGAC ? A_IGAC + ", CC BY 4.0; " : "") + A_GEM + " v1.1, CC BY 4.0: «This dataset is produced by Google», adaptado por el SAT; " + A_COP + "; fuera del Tolima " + A_MZ;
  const corto = () => "Relieve: " + (IGAC ? "IGAC, " : "") + "GEM-15 (Google), Copernicus GLO-30";
  // a raster-dem source; maxzoom 13 ≈ 19 m per pixel
  // finest level with tiles of our own (14 where IGAC data exist)
  const zmax = () => ZP();
  const fuente = (maxzoom = 13) => { registrar(); return {type:"raster-dem", tiles:["relieve://{z}/{x}/{y}"], encoding:"terrarium", tileSize:256, maxzoom, attribution:credito()}; };
  indice();
  return {tile, cuadro, propio, deriva, codifica, decodifica, zmax, altura, origen, fuente, direccion, credito, creditoLargo, corto, indice, A_COP, A_GEM, A_IGAC, A_MZ};
})();
