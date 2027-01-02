// 🔥 Área quemada después de un incendio: imágenes antes y después de la fecha del incendio, índice NBR = (NIR − SWIR2) / (NIR + SWIR2),
// dNBR = NBR antes − NBR después, clasificado con los umbrales de severidad del USGS (Key & Benson 2006). Nubes, sombras y agua se
// quitan con la máscara de cada satélite. Used by Análisis espacial (analisis-quema.js) and Monitoreo de incendios (operativo.html).
// Two sensors, both keyless and read in the browser (geotiff.js reads only the byte ranges of the area from Cloud-Optimized GeoTIFFs):
//  · Sentinel-2 L2A (ESA Copernicus, B08/B12 at 20 m, every ~5 days): STAC search at Earth Search (Element 84), COGs on AWS Open
//    Data (sentinel-cogs, CORS *), mask = SCL.
//  · Landsat 8/9 Collection 2 Level-2 (USGS, B5/B7 at 30 m, every ~8 days with both): STAC search at Microsoft Planetary Computer,
//    COGs on Azure blob storage with a free anonymous SAS token, mask = QA_PIXEL bits. The backup when Sentinel-2 is cloudy.
// auto(): Sentinel-2 first; Landsat too when Sentinel-2 has no usable image after the fire or saw less than 80 % of the area;
// the result that saw more of the area wins (Sentinel-2 on a tie, its pixels are finer).
// Needs vendor/geotiff + vendor/proj4 (loaded when needed). MODIS is not used: its 500 m burned-area pixels miss most Tolima fires.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const QUEMA = (() => {
  const MAXKM2 = 150;   // 20 m pixels: 150 km² ≈ 375 000 pixels per band
  // USGS dNBR severity classes (the two "regrowth" classes are joined in "sin quemar")
  const CL = [
    {n:"Sin quemar o rebrote", min:-Infinity, c:null},
    {n:"Severidad baja", min:.1, c:"#fff35c"},
    {n:"Moderada baja", min:.27, c:"#ffae3b"},
    {n:"Moderada alta", min:.44, c:"#f2552c"},
    {n:"Severidad alta", min:.66, c:"#8b1a8b"},
  ];
  const USGS = CL.slice(1).map(c => c.min);   // [0.1, 0.27, 0.44, 0.66]
  // thresholds can be changed per calculation (opt.umbrales: 4 increasing numbers); the first one is also "burned" for the scar
  const umbralesOk = u => Array.isArray(u) && u.length === 4 && u.every((x, i) => isFinite(x) && (!i || x > u[i - 1])) ? u.map(Number) : USGS;
  const numTxt = x => String(x).replace(".", ",");

  // ---- sensors ----
  const SCL_OK = new Set([4, 5, 7]);   // Sentinel-2 SCL: 4 vegetation, 5 bare soil, 7 unclassified; water, clouds, shadows, snow, no data are out
  // Landsat QA_PIXEL: bit 0 fill, 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow, 5 snow, 7 water → any of them set = not usable
  const QA_MALO = 0b10111111;
  const SAS = {};   // Planetary Computer token per collection {token, hasta}
  const SENS = {
    s2:{n:"Sentinel-2", R:20, stac:"https://earth-search.aws.element84.com/v1/search", cols:["sentinel-2-c1-l2a", "sentinel-2-l2a"],
      nir:"nir", sw:"swir22", qa:"scl", ok:v => SCL_OK.has(v), rgb:["visual"], bandas:"B08 (NIR, 842 nm, 10 m) y B12 (SWIR2, 2190 nm, 20 m)", mascara:"SCL (Scene Classification): se usan solo 4 vegetación, 5 suelo desnudo y 7 sin clasificar; fuera 0 sin datos, 1 saturado, 2 sombra topográfica, 3 sombra de nube, 6 agua, 8-9 nubes, 10 cirros, 11 nieve", catalogo:"Earth Search (Element 84), colección sentinel-2-c1-l2a (si no hay, sentinel-2-l2a)", reflect:"reflectancia de superficie L2A con escala y desplazamiento del catálogo (raster:bands)", fuente:"Sentinel-2 L2A (ESA Copernicus) en AWS Open Data", query:{}},
    landsat:{n:"Landsat 8/9", R:30, stac:"https://planetarycomputer.microsoft.com/api/stac/v1/search", cols:["landsat-c2-l2"],
      nir:"nir08", sw:"swir22", qa:"qa_pixel", ok:v => (v & QA_MALO) === 0, rgb:["red", "green", "blue"], bandas:"B5 (NIR, 865 nm, 30 m) y B7 (SWIR2, 2200 nm, 30 m)", mascara:"QA_PIXEL: fuera si está activo el bit 0 relleno, 1 nube dilatada, 2 cirros, 3 nube, 4 sombra de nube, 5 nieve o 7 agua", catalogo:"Microsoft Planetary Computer, colección landsat-c2-l2 (solo Landsat 8 y 9)", reflect:"reflectancia de superficie = ND × 0,0000275 − 0,2", fuente:"Landsat 8/9 Colección 2 nivel 2 (USGS/NASA) en Microsoft Planetary Computer",
      query:{platform:{in:["landsat-8", "landsat-9"]}}, firmar:true, sr:true},
  };

  let libP = null;
  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar " + src)); document.head.append(s); });
  const libs = () => libP ||= Promise.all([window.GeoTIFF || script("vendor/geotiff-2.1.3/geotiff.js"), window.proj4 || script("vendor/proj4-2.15.0/proj4.js")]).catch(e => { libP = null; throw e; });

  const box = polys => { let s = 90, w = 180, n = -90, e = -180;
    for (const p of polys) for (const [la, lo] of p[0]) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); } return {s, w, n, e}; };
  const inRing = (la, lo, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [yi, xi] = r[i], [yj, xj] = r[j];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; };
  const inZona = (polys, la, lo) => polys.some(p => inRing(la, lo, p[0]) && !p.slice(1).some(h => inRing(la, lo, h)));
  const dia = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const hoy = () => new Date().toISOString().slice(0, 10);
  const epsgDe = f => f.properties["proj:epsg"] || f.properties["proj:code"]?.split(":")[1] || f.assets?.[Object.keys(f.assets)[0]]?.["proj:epsg"];

  async function firma(S, col){
    if (!S.firmar) return "";
    const t = SAS[col]; if (t && t.hasta > Date.now() + 6e4) return t.token;
    const r = await fetch("https://planetarycomputer.microsoft.com/api/sas/v1/token/" + col);
    if (!r.ok) throw new Error("No se pudo pedir el permiso de lectura de Landsat (" + r.status + ").");
    const j = await r.json(); SAS[col] = {token:j.token, hasta:Date.parse(j["msft:expiry"]) || Date.now() + 30 * 6e4}; return j.token; }
  // the Cloud-Optimized GeoTIFF of a band (some Earth Search entries point to JPEG 2000 on s3://, which a browser can't read)
  const activo = (item, key) => { const a = item.assets[key]; if (a && /^https:.*\.tif(\?|$)/i.test(a.href)) return a;
    return Object.entries(item.assets).find(([k, v]) => k.split("-")[0] === key && /^https:.*\.tif(\?|$)/i.test(v.href))?.[1] || null; };

  async function buscar(S, b, desde, hasta, nubesMax = 80){
    let todos = [];
    for (const col of S.cols) {
      const r = await fetch(S.stac, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({collections:[col],
        bbox:[b.w, b.s, b.e, b.n], datetime:`${desde}T00:00:00Z/${hasta}T23:59:59Z`, limit:100, query:{"eo:cloud_cover":{lt:nubesMax}, ...S.query}})});
      if (!r.ok) throw new Error(`La búsqueda de imágenes ${S.n} falló (${r.status}).`);
      const j = await r.json();
      // the area must be fully inside the scene footprint (scenes at the edge of a swath are cut)
      const fs = (j.features || []).filter(f => { const bb = f.bbox; return [S.nir, S.sw, S.qa].every(k => activo(f, k)) && bb && bb[0] <= b.w && bb[1] <= b.s && bb[2] >= b.e && bb[3] >= b.n; });
      fs.forEach(f => f._col = col);
      todos = todos.concat(fs);
      if (todos.length) break;   // Sentinel-2: the older collection only when the reprocessed one has nothing (newest scenes reach it first)
    }
    return todos; }

  // read one band over the area's projected window, resampled to the grid g
  async function banda(S, item, key, g){
    const a = activo(item, key); if (!a) throw new Error("La imagen no tiene la banda " + key + " en COG.");
    const tk = await firma(S, item._col), url = tk ? a.href + (a.href.includes("?") ? "&" : "?") + tk : a.href;
    const tif = await GeoTIFF.fromUrl(url, {allowFullFile:false}), img = await tif.getImage();
    const [ox, , , oy] = img.getBoundingBox(), [rx, ry] = img.getResolution();   // ry < 0
    const win = [Math.round((g.x0 - ox) / rx), Math.round((g.y1 - oy) / ry), Math.round((g.x1 - ox) / rx), Math.round((g.y0 - oy) / ry)];
    const multi = key === "visual";
    const d = await img.readRasters({window:win, width:g.w, height:g.h, samples:multi ? [0, 1, 2] : [0], interleave:multi, resampleMethod:"nearest", fillValue:0});
    const rb = a["raster:bands"]?.[0] || {}, sr = S.sr && key !== S.qa && !multi;   // Landsat surface reflectance: DN × 0.0000275 − 0.2
    return {d:multi ? d : d[0], scale:rb.scale ?? (sr ? 2.75e-5 : 1), offset:rb.offset ?? (sr ? -.2 : 0)}; }

  // a scene over the area: NBR and the share of usable (cloud-free) pixels inside the area
  async function escena(S, item, g, dentro){
    const [nir, sw, qa] = await Promise.all([banda(S, item, S.nir, g), banda(S, item, S.sw, g), banda(S, item, S.qa, g)]);
    const nbr = new Float32Array(g.w * g.h).fill(NaN); let ok = 0, tot = 0;
    for (let i = 0; i < nbr.length; i++) { if (!dentro[i]) continue; tot++;
      if (!S.ok(qa.d[i])) continue;
      if (!nir.d[i] || !sw.d[i]) continue;   // no data
      const n = nir.d[i] * nir.scale + nir.offset, s = sw.d[i] * sw.scale + sw.offset;
      if (n + s > 0) { nbr[i] = (n - s) / (n + s); ok++; } }
    return {item, nbr, libre:tot ? ok / tot : 0, fecha:item.properties.datetime.slice(0, 10), nubes:item.properties["eo:cloud_cover"],
      sat:item.properties.platform || S.n}; }

  // cloud-free composite of the candidate scenes (Tolima is cloudy): nearest to the fire first, each pixel takes the first scene that
  // saw it clear; up to 6 scenes, stops at ≥ 95 % of the area seen. The scene that gave most pixels is the one shown in colour.
  async function mejor(S, items, g, dentro, prog, txt){
    let comp = null, tot = 0, ok = 0; const usadas = []; const N = Math.min(6, items.length);
    for (const [k, it] of items.slice(0, N).entries()) { prog(`${S.n} · ${txt}: revisando nubes en la imagen ${k + 1} de ${N}…`);
      let e; try { e = await escena(S, it, g, dentro); } catch (err) { console.warn(err); continue; }
      if (!comp) { comp = e.nbr.slice(); tot = dentro.reduce((a, x) => a + x, 0); }
      let n = 0; for (let i = 0; i < comp.length; i++) if (Number.isNaN(comp[i]) && !Number.isNaN(e.nbr[i])) { comp[i] = e.nbr[i]; n++; }
      if (!usadas.length) n = e.nbr.reduce((a, x) => a + !Number.isNaN(x), 0);
      if (n > tot * .01 || !usadas.length) usadas.push({...e, n}); ok += n;
      if (ok >= tot * .95) break; }
    if (!usadas.length) return null;
    const pri = usadas.slice().sort((a, b) => b.n - a.n)[0], fs = usadas.map(u => u.fecha).sort();
    return {...pri, nbr:comp, libre:tot ? ok / tot : 0, fechas:fs, desde:fs[0], hasta:fs.at(-1), n:usadas.length,
      escenas:usadas.map(u => ({id:u.item.id, fecha:u.fecha, sat:u.sat, nubes:u.nubes, px:u.n, ...(u.item.properties["landsat:scene_id"] ? {ee:u.item.properties["landsat:scene_id"]} : {})}))}; }

  // opt: sensor "s2" | "landsat", fin = last day of the fire (after-images start that day; default the fire date),
  // antes/despues = days searched, semilla(lat, lon) = true where the fire surely was (for the scar outline)
  async function calcular(polys, fecha, prog = () => {}, opt = {}){
    await libs(); const S = SENS[opt.sensor || "s2"], R = S.R;
    const b = box(polys), km2 = (b.n - b.s) * 110.574 * (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180);
    if (km2 > MAXKM2) throw new Error(`El área es muy grande (${Math.round(km2)} km² de rectángulo). Máximo ${MAXKM2} km².`);
    const fin0 = opt.fin && opt.fin > fecha ? opt.fin : fecha;
    const antesD = opt.antes || 90, despuesD = opt.despues || 60, fin = [dia(fin0, despuesD), hoy()].sort()[0];
    prog(`Buscando imágenes ${S.n} antes y después del incendio…`);
    const [pre, post] = await Promise.all([buscar(S, b, dia(fecha, -antesD), dia(fecha, -1)), buscar(S, b, fin0, fin)]);
    const fd = s => s.split("-").reverse().join("/");
    if (!pre.length) throw Object.assign(new Error(`No hay imágenes ${S.n} con pocas nubes en los ${antesD} días antes del ${fd(fecha)}.`), {sinAntes:true});
    if (!post.length) throw Object.assign(new Error(`Todavía no hay imágenes ${S.n} con pocas nubes después del ${fd(fin0)}.`), {sinDespues:true});
    const epsg = epsgDe(pre[0]);
    const utm = `+proj=utm +zone=${String(epsg).slice(-2)} ${String(epsg).startsWith("327") ? "+south " : ""}+datum=WGS84 +units=m +no_defs`;
    const P = proj4("EPSG:4326", utm), corners = [[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n]].map(c => P.forward(c));
    const g = {x0:Math.floor(Math.min(...corners.map(c => c[0])) / R) * R, x1:Math.ceil(Math.max(...corners.map(c => c[0])) / R) * R,
      y0:Math.floor(Math.min(...corners.map(c => c[1])) / R) * R, y1:Math.ceil(Math.max(...corners.map(c => c[1])) / R) * R};
    g.w = (g.x1 - g.x0) / R; g.h = (g.y1 - g.y0) / R;
    // pixels inside the area (pixel centres)
    const dentro = new Uint8Array(g.w * g.h), ll = new Float64Array(g.w * g.h * 2);
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) { const [lo, la] = P.inverse([g.x0 + (c + .5) * R, g.y1 - (r + .5) * R]), i = r * g.w + c;
      ll[2 * i] = la; ll[2 * i + 1] = lo; dentro[i] = inZona(polys, la, lo) ? 1 : 0; }
    if (!dentro.some(Boolean)) throw new Error(`El área es más pequeña que un píxel de ${R} m.`);
    // same UTM zone; nearest to the fire first
    const ord = (a, desc) => a.filter(f => epsgDe(f) == epsg).sort((x, y) => (desc ? -1 : 1) * (x.properties.datetime < y.properties.datetime ? -1 : 1));
    const A = await mejor(S, ord(pre, true), g, dentro, prog, "antes"), D = A && await mejor(S, ord(post, false), g, dentro, prog, "después");
    if (!A || !D) throw Object.assign(new Error(`No se pudieron leer las imágenes ${S.n}.`), {sinDespues:!D});
    prog("Calculando la severidad…");
    const U = umbralesOk(opt.umbrales), CLu = CL.map((c, i) => i ? {...c, min:U[i - 1]} : c), usgs = U.every((x, i) => x === USGS[i]);
    const clase = d => { let k = 0; for (let i = 1; i < CLu.length; i++) if (d >= CLu[i].min) k = i; return k; };
    const cnt = new Array(CL.length).fill(0), px = new Uint8Array(g.w * g.h); let validos = 0, total = 0;
    for (let i = 0; i < px.length; i++) { if (!dentro[i]) continue; total++;
      const a = A.nbr[i], d = D.nbr[i]; if (Number.isNaN(a) || Number.isNaN(d)) { px[i] = 255; continue; }
      const k = clase(a - d); px[i] = k; cnt[k]++; validos++; }
    const pxha = R * R / 1e4, ha = cnt.map(n => n * pxha), quemadas = ha.slice(1).reduce((s, x) => s + x, 0);
    // map images: severity, and true colour before/after (read only when shown)
    const pintar = (sel) => { const cv = document.createElement("canvas"); cv.width = g.w; cv.height = g.h; const cx = cv.getContext("2d"), im = cx.createImageData(g.w, g.h);
      for (let i = 0; i < px.length; i++) { const k = px[i]; if (!dentro[i] || sel && !sel[i]) continue;
        if (k === 255) { if (!sel) im.data.set([120, 120, 120, 90], 4 * i); continue; }
        const c = CL[k].c; if (!c) continue; im.data.set([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 215], 4 * i); }
      cx.putImageData(im, 0, 0); return cv.toDataURL(); };
    const sev = pintar(null);
    // geographic bounds of the UTM grid (small areas: the grid is almost north-up here, near the central meridian)
    const gc = [[g.x0, g.y0], [g.x1, g.y0], [g.x1, g.y1], [g.x0, g.y1]].map(c => P.inverse(c));
    const bounds = [[Math.min(...gc.map(c => c[1])), Math.min(...gc.map(c => c[0]))], [Math.max(...gc.map(c => c[1])), Math.max(...gc.map(c => c[0]))]];
    const color = async e => { const cv = document.createElement("canvas"); cv.width = g.w; cv.height = g.h;
      const x = cv.getContext("2d"), id = x.createImageData(g.w, g.h);
      if (S.rgb.length === 1) { const v = await banda(S, e.item, "visual", g); for (let i = 0; i < g.w * g.h; i++) id.data.set([v.d[3 * i], v.d[3 * i + 1], v.d[3 * i + 2], 255], 4 * i); }
      else { const bs = await Promise.all(S.rgb.map(k => banda(S, e.item, k, g)));   // reflectance 0–0.3 stretched to 0–255, a little gamma
        for (let i = 0; i < g.w * g.h; i++) id.data.set([...bs.map(bd => Math.max(0, Math.min(255, 255 * Math.pow(Math.max(0, bd.d[i] * bd.scale + bd.offset) / .3, .8)))), 255], 4 * i); }
      x.putImageData(id, 0, 0); return cv.toDataURL(); };
    // GeoJSON of burned pixels (one square per pixel, merged per row run) for QGIS / the planner
    const feats = [];
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w;) { const k = px[r * g.w + c];
      if (!dentro[r * g.w + c] || k === 0 || k === 255) { c++; continue; }
      let c2 = c; while (c2 + 1 < g.w && px[r * g.w + c2 + 1] === k && dentro[r * g.w + c2 + 1]) c2++;
      const q = [[g.x0 + c * R, g.y1 - r * R], [g.x0 + (c2 + 1) * R, g.y1 - r * R], [g.x0 + (c2 + 1) * R, g.y1 - (r + 1) * R], [g.x0 + c * R, g.y1 - (r + 1) * R]].map(p => P.inverse(p).map(v => +v.toFixed(6)));
      feats.push({type:"Feature", properties:{severidad:CL[k].n, clase:k}, geometry:{type:"Polygon", coordinates:[[...q, q[0]]]}}); c = c2 + 1; }
    const metodo = {sensor:S.n, catalogo:S.catalogo, bandas:S.bandas, reflect:S.reflect, mascara:S.mascara, pixel:R, utm:"EPSG:" + epsg,
      remuestreo:`vecino más cercano a una grilla de ${R} m`, filtroEscena:"nubosidad de la escena < 80 % y la escena cubre toda la zona",
      ventanaAntes:`${dia(fecha, -antesD)} a ${dia(fecha, -1)} (${antesD} días)`, ventanaDespues:`${fin0} a ${fin} (hasta ${despuesD} días)`,
      composicion:"cada píxel toma la imagen despejada más cercana al incendio (antes: la más reciente; después: la primera); máximo 6 imágenes por lado, se detiene al ver el 95 % de la zona",
      nbr:"NBR = (NIR − SWIR2) / (NIR + SWIR2)", dnbr:"dNBR = NBR antes − NBR después (sin multiplicar por 1000)",
      clases:CLu.slice(1).map(c => `${c.n} ≥ ${numTxt(c.min)}`).join(" · ") + ` · sin quemar < ${numTxt(U[0])}` + (usgs ? " (umbrales USGS, Key y Benson 2006)" : ` (umbrales cambiados a mano; USGS: ${USGS.map(numTxt).join(" / ")})`),
      umbrales:U, usgs,
      fuera:"píxeles sin dato despejado en alguna de las dos fechas no se cuentan (gris)"};
    const res = {metodo, fecha, fin:fin0, sensor:S.n, fuente:S.fuente, R, pxha, antes:A, despues:D, ha, quemadas, validos, total, cubierto:total ? validos / total : 0, sev, bounds, color,
      fc:{type:"FeatureCollection", features:feats}, CL:CLu};
    if (opt.semilla) Object.assign(res, cicatriz(px, dentro, {...g, R}, ll, P, opt.semilla, pxha, pintar, U[0]));
    return res; }

  // ---- the scar of THIS fire: the burned pixels (dNBR ≥ 0.10) connected to where the fire was (its perimeter or hotspots), through
  // gaps of up to 1 pixel (cloud specks, a road, a stream); then closed (1 pixel dilation + erosion) and holes filled so it is one
  // patch, and bits under ~0.3 ha dropped. Area = burned pixels inside that outline. Other burned or harvested patches of the box
  // that don't touch it are left out.
  function cicatriz(px, dentro, g, ll, P, semilla, pxha, pintar, u0 = .1){
    const W = g.w, H = g.h, N = W * H, q = new Uint8Array(N), cola = new Int32Array(N); let a = 0, z = 0;
    const quem = i => dentro[i] && px[i] >= 1 && px[i] !== 255;
    for (let i = 0; i < N; i++) if (quem(i) && semilla(ll[2 * i], ll[2 * i + 1])) { q[i] = 1; cola[z++] = i; }
    while (a < z) { const i = cola[a++], r = (i / W) | 0, c = i % W;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const j = rr * W + cc; if (!q[j] && quem(j)) { q[j] = 1; cola[z++] = j; } } }
    const vec = (m, fn) => { const o = new Uint8Array(N); for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { let k = fn === "max" ? 0 : 1;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc, v = rr < 0 || cc < 0 || rr >= H || cc >= W ? 0 : m[rr * W + cc];
        if (fn === "max" ? v : !v) { k = fn === "max" ? 1 : 0; } } o[r * W + c] = k; } return o; };
    const cerr = vec(vec(q, "max"), "min");
    for (let i = 0; i < N; i++) if (q[i]) cerr[i] = 1;
    // fill holes: whatever pixel can't reach the border through non-scar pixels (4 neighbours)
    const fuera = new Uint8Array(N); a = 0; z = 0;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if ((r === 0 || c === 0 || r === H - 1 || c === W - 1) && !cerr[r * W + c]) { fuera[r * W + c] = 1; cola[z++] = r * W + c; }
    while (a < z) { const i = cola[a++], r = (i / W) | 0, c = i % W;
      for (const [rr, cc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) { if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue; const j = rr * W + cc; if (!fuera[j] && !cerr[j]) { fuera[j] = 1; cola[z++] = j; } } }
    const lleno = new Uint8Array(N); for (let i = 0; i < N; i++) if (!fuera[i]) lleno[i] = 1;
    // drop pieces smaller than ~0.3 ha (8 neighbours)
    const minPx = Math.max(3, Math.round(.3 / pxha)), visto = new Uint8Array(N);
    for (let i0 = 0; i0 < N; i0++) { if (!lleno[i0] || visto[i0]) continue; const comp = [i0]; visto[i0] = 1;
      for (let t = 0; t < comp.length; t++) { const i = comp[t], r = (i / W) | 0, c = i % W;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue; const j = rr * W + cc; if (lleno[j] && !visto[j]) { visto[j] = 1; comp.push(j); } } }
      if (comp.length < minPx) comp.forEach(i => lleno[i] = 0); }
    let nq = 0; const cnt = new Array(CL.length).fill(0), qq = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (lleno[i] && quem(i)) { qq[i] = 1; nq++; cnt[px[i]]++; }
    if (!nq) return {cic:{ha:0, sev:cnt.map(() => 0), anillos:[], img:null}};
    // outline: directed pixel edges with the scar on the left, chained into rings
    const at = (r, c) => r >= 0 && c >= 0 && r < H && c < W && lleno[r * W + c];
    const sig = new Map(), k = (x, y) => y * (W + 1) + x;
    const add = (x1, y1, x2, y2) => { const kk = k(x1, y1); (sig.get(kk) || sig.set(kk, []).get(kk)).push([x2, y2]); };
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { if (!lleno[r * W + c]) continue;
      if (!at(r - 1, c)) add(c, r, c + 1, r); if (!at(r, c + 1)) add(c + 1, r, c + 1, r + 1);
      if (!at(r + 1, c)) add(c + 1, r + 1, c, r + 1); if (!at(r, c - 1)) add(c, r + 1, c, r); }
    const anillos = [];
    for (const [k0, l0] of sig) while (l0.length) { const x0 = k0 % (W + 1), y0 = (k0 / (W + 1)) | 0, ring = [[x0, y0]];
      let [x, y] = l0.pop(), guard = 0;
      while ((x !== x0 || y !== y0) && guard++ < 4 * N) { ring.push([x, y]); const l = sig.get(k(x, y)); if (!l?.length) break; [x, y] = l.pop(); }
      if (ring.length >= 4) anillos.push(ring); }
    const simp = (pts, tol) => { if (pts.length < 5) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
      while (st.length) { const [i, j] = st.pop(); let m = -1, dm = tol; const [ax, ay] = pts[i], [bx, by] = pts[j], L2 = Math.hypot(bx - ax, by - ay) || 1;
        for (let t = i + 1; t < j; t++) { const d = Math.abs((bx - ax) * (ay - pts[t][1]) - (ax - pts[t][0]) * (by - ay)) / L2; if (d > dm) { dm = d; m = t; } }
        if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); } }
      return pts.filter((_, t) => keep[t]); };
    const R = g.R;
    const chaikin = r => r.flatMap((p, i) => { const n = r[(i + 1) % r.length]; return [[.75 * p[0] + .25 * n[0], .75 * p[1] + .25 * n[1]], [.25 * p[0] + .75 * n[0], .25 * p[1] + .75 * n[1]]]; });
    const geo = anillos.map(r => ({n:r.length, c:chaikin(simp(r, .8)).map(([x, y]) => { const [lo, la] = P.inverse([g.x0 + x * R, g.y1 - y * R]); return [+la.toFixed(6), +lo.toFixed(6)]; })}))
      .filter(r => r.c.length >= 3).sort((x, y) => y.n - x.n).map(r => r.c);
    return {cic:{ha:nq * pxha, sev:cnt.map(n => n * pxha), anillos:geo.slice(0, 40), img:pintar(qq),
      metodo:{semilla:"píxeles dentro del perímetro del incendio o a ≤ 400 m de sus detecciones VIIRS/MODIS", crecimiento:`píxeles con dNBR ≥ ${numTxt(u0)} unidos a la semilla, saltando huecos de hasta 1 píxel (vecindad 5×5)`,
        cierre:"cierre morfológico de 1 píxel (dilatar + erosionar, 3×3) y huecos interiores rellenados", minimo:`se quitan partes de menos de ${minPx} píxeles (≈ ${String(Math.round(minPx * pxha * 100) / 100).replace(".", ",")} ha)`,
        area:`área = píxeles quemados (dNBR ≥ ${numTxt(u0)}) dentro del contorno × área del píxel`, contorno:"bordes de píxel, simplificado Douglas-Peucker 0,8 píxel y suavizado Chaikin (1 pasada)"}}}; }

  // Sentinel-2, then Landsat 8/9 when Sentinel-2 has nothing usable after the fire or saw < 80 % of the area; the one that saw more wins
  async function auto(polys, fecha, prog = () => {}, opt = {}){
    const notas = []; let s2 = null, ls = null;
    try { s2 = await calcular(polys, fecha, prog, {...opt, sensor:"s2"}); } catch (e) { notas.push(e.message); if (!e.sinDespues && !e.sinAntes) console.warn(e); }
    if (!s2 || s2.cubierto < .8) {
      try { ls = await calcular(polys, fecha, prog, {...opt, sensor:"landsat"}); } catch (e) { notas.push(e.message); console.warn(e); } }
    const r = !ls ? s2 : !s2 ? ls : ls.cubierto > s2.cubierto + .05 ? ls : s2;
    if (!r) throw new Error(notas.join(" ") + " Los satélites pasan cada 5 a 8 días y las nubes cubren muchas imágenes: intente más tarde.");
    r.notas = notas; r.probados = [s2 && `Sentinel-2 vio ${Math.round(s2.cubierto * 100)} %`, ls && `Landsat 8/9 vio ${Math.round(ls.cubierto * 100)} %`].filter(Boolean);
    return r; }

  // ---- every Sentinel-2 and Landsat 8/9 pass over a fire between two dates (Jack 2026-12-21: "scan the days since the fire has been
  // active for images"): for each scene the share of the area seen clear (mask of each satellite), a true-colour picture and a
  // short-wave infrared one (SWIR2 · NIR · red ×2,5, as Copernicus' "SWIR" view): flames and fresh burns show red/orange through
  // the smoke, green vegetation green. Scenes cloudier than 100 % are not filtered here: the clear share over THIS area decides.
  async function serie(polys, desde, hasta, prog = () => {}, opt = {}){
    await libs(); const b = box(polys), out = [], notas = [];
    const km2 = (b.n - b.s) * 110.574 * (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180);
    if (km2 > MAXKM2) throw new Error(`El área es muy grande (${Math.round(km2)} km² de rectángulo). Máximo ${MAXKM2} km².`);
    const lista = [];
    for (const k of opt.sensores || ["s2", "landsat"]) { const S = SENS[k];
      prog(`Buscando pasadas de ${S.n}…`);
      try { (await buscar(S, b, desde, hasta, 101)).forEach(it => lista.push({S, it})); } catch (e) { notas.push(e.message); } }
    lista.sort((x, y) => x.it.properties.datetime < y.it.properties.datetime ? 1 : -1);
    const N = Math.min(lista.length, opt.max || 30), grids = new Map();
    const grilla = (S, epsg) => { const k = S.R + ":" + epsg; if (grids.has(k)) return grids.get(k);
      const utm = `+proj=utm +zone=${String(epsg).slice(-2)} ${String(epsg).startsWith("327") ? "+south " : ""}+datum=WGS84 +units=m +no_defs`, R = S.R;
      const P = proj4("EPSG:4326", utm), cs = [[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n]].map(c => P.forward(c));
      const g = {x0:Math.floor(Math.min(...cs.map(c => c[0])) / R) * R, x1:Math.ceil(Math.max(...cs.map(c => c[0])) / R) * R,
        y0:Math.floor(Math.min(...cs.map(c => c[1])) / R) * R, y1:Math.ceil(Math.max(...cs.map(c => c[1])) / R) * R};
      g.w = (g.x1 - g.x0) / R; g.h = (g.y1 - g.y0) / R;
      const gc = [[g.x0, g.y0], [g.x1, g.y0], [g.x1, g.y1], [g.x0, g.y1]].map(c => P.inverse(c));
      const r = {g, bounds:[[Math.min(...gc.map(c => c[1])), Math.min(...gc.map(c => c[0]))], [Math.max(...gc.map(c => c[1])), Math.max(...gc.map(c => c[0]))]]};
      grids.set(k, r); return r; };
    const jpg = (g, fill) => { const cv = document.createElement("canvas"); cv.width = g.w; cv.height = g.h; const x = cv.getContext("2d"), id = x.createImageData(g.w, g.h);
      fill(id.data); x.putImageData(id, 0, 0); return cv.toDataURL("image/jpeg", .86); };
    const st = v => Math.max(0, Math.min(255, v));
    for (let i = 0; i < N; i++) { const {S, it} = lista[i], f = it.properties.datetime.slice(0, 10);
      prog(`Leyendo ${S.n} del ${f.split("-").reverse().join("/")} (${i + 1} de ${N})…`);
      try {
        const {g, bounds} = grilla(S, epsgDe(it)), n = g.w * g.h;
        const [qa, sw, ni, re] = await Promise.all([banda(S, it, S.qa, g), banda(S, it, S.sw, g), banda(S, it, S.nir, g), banda(S, it, "red", g)]);
        let ok = 0, dato = 0; for (let p = 0; p < n; p++) { if (qa.d[p] || sw.d[p]) dato++; if (S.ok(qa.d[p]) && sw.d[p]) ok++; }
        if (!dato) continue;
        const rf = (bd, p) => bd.d[p] * bd.scale + bd.offset;
        const swir = jpg(g, d => { for (let p = 0; p < n; p++) d.set([st(255 * 2.5 * rf(sw, p)), st(255 * 2.5 * rf(ni, p)), st(255 * 2.5 * rf(re, p)), 255], 4 * p); });
        let tc;
        if (S.rgb.length === 1) { const v = await banda(S, it, "visual", g); tc = jpg(g, d => { for (let p = 0; p < n; p++) d.set([v.d[3 * p], v.d[3 * p + 1], v.d[3 * p + 2], 255], 4 * p); }); }
        else { const [gr, bl] = await Promise.all([banda(S, it, "green", g), banda(S, it, "blue", g)]);
          tc = jpg(g, d => { for (let p = 0; p < n; p++) d.set([re, gr, bl].map(bd => st(255 * Math.pow(Math.max(0, rf(bd, p)) / .3, .8))).concat(255), 4 * p); }); }
        out.push({id:it.id, fecha:f, hora:it.properties.datetime.slice(11, 16), sat:it.properties.platform || S.n, sensor:S.n, R:S.R, nubes:it.properties["eo:cloud_cover"],
          visto:Math.round(ok / n * 100), tc, swir, bounds, ...(it.properties["landsat:scene_id"] ? {ee:it.properties["landsat:scene_id"]} : {})});
        opt.cada?.(out.at(-1), out, N, lista.length);
      } catch (e) { console.warn(e); notas.push(`${S.n} ${f}: ${e.message}`); } }
    return {escenas:out, total:lista.length, leidas:N, notas, caja:b}; }

  // "18/12/2026" or "18/12/2026 a 28/12/2026 (3 imágenes)" for the before/after composites
  const fechasTxt = e => { const f = d => d.split("-").reverse().join("/"), a = e.desde || e.fecha, b = e.hasta || e.fecha;
    return a === b ? f(a) : `${f(a)} a ${f(b)} (${e.n} imágenes)`; };
  return {calcular, auto, serie, fechasTxt, CL, USGS, MAXKM2, SENS};
})();
