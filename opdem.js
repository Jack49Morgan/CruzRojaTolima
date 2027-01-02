// Modelos de elevación (DSM / DTM / DEM en GeoTIFF) para la Planificación de operativo, y volumen de corte y relleno
// dentro de un polígono. Escrito para este tablero a partir del método usual (diferencia de superficies por celda).
// Necesita volumen-base.js, proj4, geotiff.js y OpUtil.tiffInfo (operativo.js). Página: operativo.html.
//
// El modelo se remuestrea en el navegador a la malla del mapa (Web Mercator) y se guarda como:
//  · mosaicos de color con sombreado (para verlo), igual que un ortomosaico;
//  · una malla de alturas comprimida (.dem): cabecera JSON + alturas en Uint16 (paso de 1 mm a 1 cm), con gzip.
const OpDem = (() => {
  const R = 6378137, rad = Math.PI / 180, NOD = 65535;
  const mercX = lon => lon * rad * R, mercY = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * rad / 2));
  const lonOf = x => x / R / rad, latOf = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad;
  const tick = () => new Promise(r => setTimeout(r));
  const valid = (v, nd) => v === v && v !== nd && v > -1000 && v < 9000;   // m.s.n.m.; fuera de eso es "sin dato"

  // ---------- leer el GeoTIFF y llevarlo a la malla del mapa ----------
  // info: OpUtil.tiffInfo(file). clip: [[s, w], [n, e]] para usar solo una parte (un DEM de todo el Tolima, p. ej.)
  async function prepare(info, {maxPx = 2048, clip = null, onStep} = {}){
    if (info.bands > 2 && info.bits === 8) throw new Error("Este GeoTIFF parece una imagen (ortomosaico en color), no un modelo de elevación. Use el DSM o DTM (odm_dsm.tif / odm_dtm.tif).");
    let [s, w, n, e] = info.ll;
    if (clip) { s = Math.max(s, clip[0][0]); w = Math.max(w, clip[0][1]); n = Math.min(n, clip[1][0]); e = Math.min(e, clip[1][1]);
      if (s >= n || w >= e) throw new Error("La zona visible en el mapa no coincide con este modelo de elevación."); }
    const lat = (s + n) / 2, cosl = Math.cos(lat * rad);
    const X0 = mercX(w), X1 = mercX(e), Y0 = mercY(s), Y1 = mercY(n);
    const nat = info.gsd / cosl;   // metros del mapa por píxel original
    let mpp = nat; const big = Math.max(X1 - X0, Y1 - Y0) / mpp; if (big > maxPx) mpp *= big / maxPx;
    const OW = Math.max(2, Math.round((X1 - X0) / mpp)), OH = Math.max(2, Math.round((Y1 - Y0) / mpp));
    const toSrc = proj4("EPSG:3857", info.def);
    const [bx0, by0, bx1, by1] = info.bbox, sx = (bx1 - bx0) / info.W, sy = (by1 - by0) / info.H;
    const srcPx = (X, Y) => { const [x, y] = toSrc.forward([X, Y]); return [(x - bx0) / sx, (by1 - y) / sy]; };
    // control grid: source pixel of each output position (bilinear in between)
    const G = 32, grid = new Float64Array((G + 1) * (G + 1) * 2);
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const [x, y] = srcPx(X0 + (X1 - X0) * i / G, Y1 - (Y1 - Y0) * j / G), k = (j * (G + 1) + i) * 2;
      grid[k] = x; grid[k + 1] = y; mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mny = Math.min(mny, y); mxy = Math.max(mxy, y); }
    const wx0 = Math.max(0, Math.floor(mnx) - 2), wy0 = Math.max(0, Math.floor(mny) - 2), wx1 = Math.min(info.W, Math.ceil(mxx) + 2), wy1 = Math.min(info.H, Math.ceil(mxy) + 2);
    if (wx1 <= wx0 || wy1 <= wy0) throw new Error("El modelo quedó vacío.");
    // read ~1.5 source pixels per output pixel (all of them when the model is small), from the closest overview
    const f = Math.min(1, 1.5 * mpp / nat);
    let ov = info.ovs[0]; for (const o of info.ovs) if (info.W / o.w <= 1 / f * 1.05) ov = o;
    const kx = ov.w / info.W, ky = ov.h / info.H;
    const ox0 = Math.floor(wx0 * kx), oy0 = Math.floor(wy0 * ky), ox1 = Math.max(ox0 + 1, Math.ceil(wx1 * kx)), oy1 = Math.max(oy0 + 1, Math.ceil(wy1 * ky));
    const fx = Math.min(1, f / kx), fy = Math.min(1, f / ky);                 // overview px -> buffer px
    const RW = Math.max(2, Math.round((ox1 - ox0) * fx)), RH = Math.max(2, Math.round((oy1 - oy0) * fy));
    const buf = new Float32Array(RW * RH), nd = info.nodata;
    // piece by piece (a whole-department DEM does not need to be in memory at once)
    const rowsPer = Math.max(1, Math.floor(3e6 / (ox1 - ox0)));
    for (let r0 = oy0, done = 0; r0 < oy1; r0 += rowsPer) {
      const r1 = Math.min(oy1, r0 + rowsPer), b0 = Math.round((r0 - oy0) * fy), b1 = Math.max(b0 + 1, Math.round((r1 - oy0) * fy));
      const e1 = Math.min(RH, b1);
      if (e1 > b0) { const r = await ov.im.readRasters({window:[ox0, r0, ox1, r1], width:RW, height:e1 - b0, samples:[0], resampleMethod:"nearest"});
        buf.set(r[0].subarray(0, (e1 - b0) * RW), b0 * RW); }
      onStep?.(`Leyendo las alturas… ${Math.round(++done * rowsPer / (oy1 - oy0) * 100)} %`, .6 * Math.min(1, done * rowsPer / (oy1 - oy0)));
      await tick();
    }
    for (let i = 0; i < buf.length; i++) if (!valid(buf[i], nd)) buf[i] = NaN;
    // full-res source px -> buffer px
    const bxk = kx * fx, byk = ky * fy, bxo = ox0 / kx, byo = oy0 / ky;
    const Z = new Float32Array(OW * OH).fill(NaN);
    for (let j = 0; j < OH; j++) {
      const gy = (j + .5) / OH * G, j0 = Math.min(G - 1, Math.floor(gy)), ty = gy - j0;
      for (let i = 0; i < OW; i++) {
        const gx = (i + .5) / OW * G, i0 = Math.min(G - 1, Math.floor(gx)), tx = gx - i0;
        const a = (j0 * (G + 1) + i0) * 2, b = a + 2, c = a + (G + 1) * 2, d = c + 2;
        const px = (grid[a] * (1 - tx) + grid[b] * tx) * (1 - ty) + (grid[c] * (1 - tx) + grid[d] * tx) * ty;
        const py = (grid[a + 1] * (1 - tx) + grid[b + 1] * tx) * (1 - ty) + (grid[c + 1] * (1 - tx) + grid[d + 1] * tx) * ty;
        if (px < 0 || py < 0 || px >= info.W || py >= info.H) continue;
        Z[j * OW + i] = bilinear(buf, RW, RH, (px - bxo) * bxk - .5, (py - byo) * byk - .5);
      }
      if (j % 256 === 0) { onStep?.("Ajustando el modelo al mapa…", .6 + .2 * j / OH); await tick(); }
    }
    const g = {w:OW, h:OH, X0, Y1, mpp, z:Z};
    stats(g);
    if (!isFinite(g.zmin)) throw new Error("El modelo no tiene alturas válidas en esta zona.");
    onStep?.("Pintando el relieve…", .85);
    const tiles = await renderTiles(g);
    return {grid:g, tiles, bounds:[[latOf(Y1 - OH * mpp), lonOf(X0)], [latOf(Y1), lonOf(X0 + OW * mpp)]], ancho:OW, alto:OH, gsd:mpp * cosl};
  }
  function bilinear(z, W, H, x, y){
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= H) ? NaN : z[j * W + i];
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    if (a === a && b === b && c === c && d === d) return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    const n = at(Math.round(x), Math.round(y));   // at an edge or a hole: the nearest pixel, if it has data
    return n;
  }
  function stats(g){
    let mn = Infinity, mx = -Infinity; const smp = [];
    const step = Math.max(1, Math.floor(g.z.length / 200000));
    for (let i = 0; i < g.z.length; i++) { const v = g.z[i]; if (v !== v) continue; if (v < mn) mn = v; if (v > mx) mx = v; if (i % step === 0) smp.push(v); }
    smp.sort((a, b) => a - b);
    g.zmin = mn; g.zmax = mx; g.p2 = smp[Math.floor(smp.length * .02)] ?? mn; g.p98 = smp[Math.floor(smp.length * .98)] ?? mx;
  }

  // ---------- picture: colour by height + hillshade ----------
  const RAMP = [[0, [43, 131, 186]], [.25, [171, 221, 164]], [.5, [255, 255, 191]], [.75, [253, 174, 97]], [1, [215, 25, 28]]];
  const rampAt = t => { t = Math.max(0, Math.min(1, t)); let i = 1; while (i < RAMP.length - 1 && RAMP[i][0] < t) i++;
    const [t0, c0] = RAMP[i - 1], [t1, c1] = RAMP[i], k = (t - t0) / (t1 - t0 || 1); return c0.map((v, j) => v + (c1[j] - v) * k); };
  const rampCss = () => `linear-gradient(90deg,${RAMP.map(([t, c]) => `rgb(${c.join(",")}) ${t * 100}%`).join(",")})`;
  const canWebp = (() => { let r; return () => r ??= (() => { const c = document.createElement("canvas"); c.width = c.height = 1;
    return c.toDataURL("image/webp").startsWith("data:image/webp"); })(); })();
  async function renderTiles(g, TILE = 1024){
    const {w, h, z} = g, lo = g.p2, hi = g.p98 > g.p2 ? g.p98 : g.p2 + 1;
    const cell = g.mpp * Math.cos(latOf(g.Y1 - h * g.mpp / 2) * rad);
    // light from the north-west, 45° high; the relief is exaggerated a little on flat ground so it still reads
    const zf = Math.max(1, Math.min(4, 30 / Math.max(1, hi - lo)));
    const az = 315 * rad, alt = 45 * rad, lx = Math.sin(az) * Math.cos(alt), ly = Math.cos(az) * Math.cos(alt), lz = Math.sin(alt);
    const Z = (i, j) => { i = Math.max(0, Math.min(w - 1, i)); j = Math.max(0, Math.min(h - 1, j)); return z[j * w + i]; };
    const tiles = [], webp = canWebp();
    for (let ty = 0; ty < h; ty += TILE) for (let tx = 0; tx < w; tx += TILE) {
      const tw = Math.min(TILE, w - tx), th = Math.min(TILE, h - ty), px = new Uint8ClampedArray(tw * th * 4);
      let any = false;
      for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
        const gi = tx + i, gj = ty + j, v = z[gj * w + gi]; if (v !== v) continue;
        let l = Z(gi - 1, gj), r = Z(gi + 1, gj), u = Z(gi, gj - 1), d = Z(gi, gj + 1);
        if (l !== l) l = v; if (r !== r) r = v; if (u !== u) u = v; if (d !== d) d = v;
        const dx = (r - l) / (2 * cell) * zf, dy = (u - d) / (2 * cell) * zf;   // east and north slopes
        const hs = Math.max(0, (-dx * lx - dy * ly + lz) / Math.sqrt(dx * dx + dy * dy + 1));
        const c = rampAt((v - lo) / (hi - lo)), k = .45 + .65 * hs, o = (j * tw + i) * 4;
        px[o] = c[0] * k; px[o + 1] = c[1] * k; px[o + 2] = c[2] * k; px[o + 3] = 255; any = true;
      }
      if (!any) continue;
      const cv = document.createElement("canvas"); cv.width = tw; cv.height = th;
      cv.getContext("2d").putImageData(new ImageData(px, tw, th), 0, 0);
      const blob = await new Promise(r => cv.toBlob(r, webp ? "image/webp" : "image/png", .85)); cv.width = cv.height = 0;
      tiles.push({blob, bounds:[[latOf(g.Y1 - (ty + th) * g.mpp), lonOf(g.X0 + tx * g.mpp)], [latOf(g.Y1 - ty * g.mpp), lonOf(g.X0 + (tx + tw) * g.mpp)]]});
      await tick();
    }
    return tiles;
  }

  // ---------- storing the grid ----------
  async function encode(g){
    const step = Math.max(.001, Math.ceil((g.zmax - g.zmin) / 65000 * 1000) / 1000);
    const q = new Uint16Array(g.w * g.h);
    for (let i = 0; i < q.length; i++) { const v = g.z[i]; q[i] = v === v ? Math.min(65534, Math.round((v - g.zmin) / step)) : NOD; }
    const head = new TextEncoder().encode(JSON.stringify({v:1, w:g.w, h:g.h, X0:g.X0, Y1:g.Y1, mpp:g.mpp, z0:g.zmin, step, p2:g.p2, p98:g.p98, zmax:g.zmax}));
    const pad = (4 - (head.length + 4) % 4) % 4, len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, head.length + pad, true);
    const raw = new Blob([len, head, new Uint8Array(pad).fill(32), q.buffer]);
    if (typeof CompressionStream === "undefined") return raw;
    return new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob().then(b => new Blob([b], {type:"application/octet-stream"}));
  }
  async function decode(blob){
    let buf = await blob.arrayBuffer(), u8 = new Uint8Array(buf, 0, 2);
    if (u8[0] === 0x1f && u8[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const n = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    const q = new Uint16Array(buf, 4 + n, H.w * H.h), z = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) z[i] = q[i] === NOD ? NaN : H.z0 + q[i] * H.step;
    return {w:H.w, h:H.h, X0:H.X0, Y1:H.Y1, mpp:H.mpp, z, zmin:H.z0, zmax:H.zmax, p2:H.p2, p98:H.p98};
  }

  // ---------- height at a place ----------
  const toPx = (g, lat, lon) => [(mercX(lon) - g.X0) / g.mpp, (g.Y1 - mercY(lat)) / g.mpp];
  const at = (g, lat, lon) => { const [x, y] = toPx(g, lat, lon); return bilinear(g.z, g.w, g.h, x - .5, y - .5); };

  // ---------- volume ----------
  // The six WebODM bases (VolBase.METODOS, volumen-base.js) use only the points the person marked. Two more are ours:
  // suelo and capa. The rest are from measurements saved before December 2026; they are only kept to draw those again:
  //  plano      plane fitted (least squares) to the heights along the whole border
  //  triangulo  surface made of triangles between the corners that were clicked
  //  suelo      flat, at the ground just outside the border (low percentile of a ring around it)
  //  promedio   flat, at the mean height of the border
  //  bajo / alto  flat, at the lowest / highest point of the border
  //  cota       flat, at an altitude written by hand (m.s.n.m.)
  //  capa       another elevation model (before/after flights, or DSM over DTM)
  const BASES = {
    ...VolBase.METODOS,
    plano:{n:"Plano ajustado al borde", d:"Recomendado para acumulaciones de material y derrumbes sobre una ladera: sigue la inclinación del terreno del borde."},
    triangulo:{n:"Triangulado entre las esquinas", d:"Une con triángulos las alturas de las esquinas que marcó. Útil si el terreno del borde es irregular."},
    suelo:{n:"Suelo exterior (automático)", d:"Horizontal, a la altura del suelo justo fuera del borde. Igual que en el visor 3D; adecuado para edificios en terreno plano."},
    promedio:{n:"Promedio del borde", d:"Horizontal, a la altura media del borde."},
    bajo:{n:"Punto más bajo del borde", d:"Horizontal, en el punto más bajo del borde."},
    alto:{n:"Punto más alto del borde", d:"Horizontal, en el punto más alto del borde (útil para hundimientos y excavaciones)."},
    cota:{n:"Altura fija ingresada manualmente", d:"Horizontal, a la altitud (m s. n. m.) que usted escriba."},
    capa:{n:"Otro modelo de elevación", d:"Compara con otro vuelo (antes y después) o con el terreno (DTM) para medir el material desplazado."},
  };
  // g: grid, pts: [[lat, lon], …], opt: {base, cota, otra (another grid)}
  function volume(g, pts, {base = "triangulate", cota = null, otra = null} = {}){
    if (pts.length < 3) throw new Error("El polígono necesita al menos 3 puntos.");
    const P = pts.map(([la, lo]) => toPx(g, la, lo));   // pixel coords (pixel i covers [i, i+1))
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const ring = base === "suelo" ? ringPx(g) : 0;
    const bx0 = Math.max(0, Math.floor(x0) - ring), by0 = Math.max(0, Math.floor(y0) - ring), bx1 = Math.min(g.w, Math.ceil(x1) + ring), by1 = Math.min(g.h, Math.ceil(y1) + ring);
    if (bx1 <= bx0 || by1 <= by0) throw new Error("El polígono está fuera del modelo de elevación.");
    const BW = bx1 - bx0, BH = by1 - by0;
    if (BW * BH > 40e6) throw new Error("El polígono es demasiado grande para este modelo; dibuje uno más pequeño.");
    const inside = insideMask(P, bx0, by0, BW, BH);
    const zAt = (x, y) => bilinear(g.z, g.w, g.h, x - .5, y - .5);
    // heights along the border, every half pixel
    const B = [];
    for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [cx, cy] = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(cx - ax, cy - ay) * 2));
      for (let k = 0; k < n; k++) { const t = k / n, x = ax + (cx - ax) * t, y = ay + (cy - ay) * t, z = zAt(x, y); if (z === z) B.push([x, y, z]); } }
    if (!VolBase.METODOS[base] && base !== "capa" && base !== "cota" && B.length < 3) throw new Error("El borde del polígono queda fuera del modelo (sin alturas). Dibújelo sobre el modelo.");
    let baseFn, nivel = null, usada = base;
    const flat = v => { nivel = v; return () => v; };
    const zs = () => B.map(b => b[2]);
    if (VolBase.METODOS[base]) { const s = VolBase.superficie(base, P.map(([x, y]) => [x, y, zAt(x, y)]), cota); baseFn = s.fn; nivel = s.nivel; }
    else if (base === "plano") baseFn = planeFit(B) || flat(mean(zs()));
    else if (base === "triangulo") { baseFn = tin(P, zAt, B); if (!baseFn) { usada = "plano"; baseFn = planeFit(B) || flat(mean(zs())); } }
    else if (base === "suelo") { const v = groundRing(g, P, inside, bx0, by0, BW, BH, ring); baseFn = flat(v ?? Math.min(...zs())); if (v == null) usada = "bajo"; }
    else if (base === "promedio") baseFn = flat(mean(zs()));
    else if (base === "bajo") baseFn = flat(Math.min(...zs()));
    else if (base === "alto") baseFn = flat(Math.max(...zs()));
    else if (base === "cota") { if (cota == null || !isFinite(cota)) throw new Error("Escriba la altura de la base."); baseFn = flat(+cota); }
    else if (base === "capa") { if (!otra) throw new Error("Seleccione el otro modelo de elevación.");
      baseFn = (x, y) => { const X = g.X0 + x * g.mpp, Y = g.Y1 - y * g.mpp, ox = (X - otra.X0) / otra.mpp, oy = (otra.Y1 - Y) / otra.mpp; return bilinear(otra.z, otra.w, otra.h, ox - .5, oy - .5); }; }
    else throw new Error("Base desconocida: " + base);
    // cell by cell: height minus base, times the cell's ground area (cells shrink with latitude in the map grid)
    let corte = 0, relleno = 0, alto = 0, hondo = 0, n = 0, ok = 0;
    const D = new Float32Array(BW * BH).fill(NaN);
    for (let j = 0; j < BH; j++) {
      const gy = by0 + j, la = latOf(g.Y1 - (gy + .5) * g.mpp), ca = (g.mpp * Math.cos(la * rad)) ** 2 * ellK(la);
      for (let i = 0; i < BW; i++) { if (!inside[j * BW + i]) continue;
        const gx = bx0 + i; n++;
        const z = g.z[gy * g.w + gx], b = baseFn(gx + .5, gy + .5);
        if (z !== z || b !== b) continue;
        const d = z - b; ok++; D[j * BW + i] = d;
        if (d > 0) { corte += d * ca; if (d > alto) alto = d; } else { relleno -= d * ca; if (-d > hondo) hondo = -d; } }
    }
    if (!n) throw new Error("El polígono es más pequeño que un píxel del modelo.");
    if (!ok) throw new Error("No hay alturas dentro del polígono.");
    // holes in the model are not counted (cob says how much of the area has heights)
    const {area, perimetro} = medidas(pts);
    const r3 = v => Math.round(v * 1000) / 1000;
    return {base:usada, nivel:nivel == null ? null : r3(nivel), corte:r3(corte), relleno:r3(relleno), neto:r3(corte - relleno), area:r3(area), perimetro:r3(perimetro), v:2, cob:+(ok / n).toFixed(3),
      alto:r3(alto), hondo:r3(hondo), celda:+(g.mpp * Math.cos(latOf(g.Y1 - (by0 + BH / 2) * g.mpp) * rad)).toFixed(3),
      _d:{D, bx0, by0, BW, BH, baseFn}};
  }
  // area and perimeter of the outline itself, in metres on the ground (WGS84 ellipsoid)
  function medidas(pts){
    const la = pts.reduce((s, p) => s + p[0], 0) / pts.length, e2 = .00669437999014, w2 = 1 - e2 * Math.sin(la * rad) ** 2;
    const kE = R * Math.cos(la * rad) / Math.sqrt(w2) * rad, kN = R * (1 - e2) / w2 ** 1.5 * rad, P = pts.map(([a, o]) => [(o - pts[0][1]) * kE, (a - pts[0][0]) * kN]);
    let area = 0, perimetro = 0;
    P.forEach((a, i) => { const b = P[(i + 1) % P.length]; area += a[0] * b[1] - b[0] * a[1]; perimetro += Math.hypot(b[0] - a[0], b[1] - a[1]); });
    return {area:Math.abs(area) / 2, perimetro};
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  // the map grid treats the Earth as a sphere; on the real (WGS84) ellipsoid a cell is ~0.7 % smaller north–south in Colombia
  const ellK = la => { const e2 = .00669437999014, s2 = Math.sin(la * rad) ** 2, w = 1 - e2 * s2; return (1 - e2) / (w * w); };   // M·N / a²
  function insideMask(P, bx0, by0, BW, BH){
    const m = new Uint8Array(BW * BH);
    for (let j = 0; j < BH; j++) { const y = by0 + j + .5, xs = [];
      for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const [ax, ay] = P[k], [cx, cy] = P[i];
        if ((ay > y) !== (cy > y)) xs.push(ax + (y - ay) / (cy - ay) * (cx - ax)); }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) { const a = Math.max(0, Math.ceil(xs[q] - .5 - bx0)), b = Math.min(BW - 1, Math.floor(xs[q + 1] - .5 - bx0));
        for (let i = a; i <= b; i++) m[j * BW + i] = 1; } }
    return m;
  }
  // least-squares plane z = a + b·(x−mx) + c·(y−my) through the border heights
  function planeFit(B){
    const mx = mean(B.map(b => b[0])), my = mean(B.map(b => b[1]));
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0, sz = 0;
    for (const [x, y, z] of B) { const u = x - mx, v = y - my; sxx += u * u; sxy += u * v; syy += v * v; sxz += u * z; syz += v * z; sz += z; }
    const det = sxx * syy - sxy * sxy; if (Math.abs(det) < 1e-9) return null;
    const b = (sxz * syy - syz * sxy) / det, c = (syz * sxx - sxz * sxy) / det, a = sz / B.length;
    return (x, y) => a + b * (x - mx) + c * (y - my);
  }
  // triangles between the clicked corners (ear clipping), height of each corner from the model
  function tin(P, zAt, B){
    const near = (x, y) => { let best = null, d = Infinity; for (const b of B) { const e = (b[0] - x) ** 2 + (b[1] - y) ** 2; if (e < d) { d = e; best = b[2]; } } return best; };
    const V = P.map(([x, y]) => { const z = zAt(x, y); return [x, y, z === z ? z : near(x, y)]; });
    if (V.some(v => v[2] == null)) return null;
    let idx = V.map((_, i) => i); const ar = idx.reduce((s, i) => { const [ax, ay] = V[i], [bx, by] = V[(i + 1) % V.length]; return s + ax * by - bx * ay; }, 0);
    if (ar < 0) idx.reverse();   // counter-clockwise in pixel space (y down → this is clockwise on the map; only consistency matters)
    const cross = (a, b, c) => (V[b][0] - V[a][0]) * (V[c][1] - V[a][1]) - (V[b][1] - V[a][1]) * (V[c][0] - V[a][0]);
    const inTri = (p, a, b, c) => { const d1 = cross(p, a, b), d2 = cross(p, b, c), d3 = cross(p, c, a); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
    const T = []; let guard = 0;
    while (idx.length > 3 && guard++ < 5000) { let cut = false;
      for (let i = 0; i < idx.length; i++) { const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
        if (cross(a, b, c) <= 0) continue;
        if (idx.some(p => p !== a && p !== b && p !== c && inTri(p, a, b, c))) continue;
        T.push([a, b, c]); idx.splice(i, 1); cut = true; break; }
      if (!cut) return null; }   // self-crossing polygon
    T.push(idx);
    const fit = planeFit(B);
    return (x, y) => { for (const [a, b, c] of T) { const A = V[a], Bv = V[b], C = V[c];
        const den = (Bv[1] - C[1]) * (A[0] - C[0]) + (C[0] - Bv[0]) * (A[1] - C[1]); if (!den) continue;
        const l1 = ((Bv[1] - C[1]) * (x - C[0]) + (C[0] - Bv[0]) * (y - C[1])) / den, l2 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / den, l3 = 1 - l1 - l2;
        if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) return l1 * A[2] + l2 * Bv[2] + l3 * C[2]; }
      return fit ? fit(x, y) : NaN; };
  }
  // the ring just outside the border: 2 m wide (at least 3 pixels, at most 40)
  const ringPx = g => Math.max(3, Math.min(40, Math.round(2 / (g.mpp * Math.cos(latOf(g.Y1 - g.h * g.mpp / 2) * rad)))));
  function groundRing(g, P, inside, bx0, by0, BW, BH, r){
    const seen = new Uint8Array(BW * BH), v = [];
    for (let e = 0; e < P.length; e++) { const [ax, ay] = P[e], [cx, cy] = P[(e + 1) % P.length], L2 = (cx - ax) ** 2 + (cy - ay) ** 2;
      const i0 = Math.max(0, Math.floor(Math.min(ax, cx) - r - bx0)), i1 = Math.min(BW - 1, Math.ceil(Math.max(ax, cx) + r - bx0));
      const j0 = Math.max(0, Math.floor(Math.min(ay, cy) - r - by0)), j1 = Math.min(BH - 1, Math.ceil(Math.max(ay, cy) + r - by0));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = j * BW + i; if (seen[q] || inside[q]) continue;
        const x = bx0 + i + .5, y = by0 + j + .5, t = L2 ? Math.max(0, Math.min(1, ((x - ax) * (cx - ax) + (y - ay) * (cy - ay)) / L2)) : 0;
        if ((x - ax - t * (cx - ax)) ** 2 + (y - ay - t * (cy - ay)) ** 2 > r * r) continue;
        seen[q] = 1; const z = g.z[(by0 + j) * g.w + bx0 + i]; if (z === z) v.push(z); } }
    if (v.length < 5) return null;
    v.sort((a, b) => a - b); return v[Math.floor(v.length * .1)];
  }
  // picture of the result: red where it is above the base (cut), blue where it is below (fill)
  function picture(g, res){
    const {D, bx0, by0, BW, BH} = res._d, cv = document.createElement("canvas"); cv.width = BW; cv.height = BH;
    const img = new ImageData(BW, BH), top = Math.max(.05, res.alto, res.hondo);
    for (let i = 0; i < D.length; i++) { const d = D[i]; if (d !== d) continue; const t = Math.min(1, Math.abs(d) / top), o = i * 4;
      if (d >= 0) { img.data[o] = 214; img.data[o + 1] = 40; img.data[o + 2] = 40; } else { img.data[o] = 31; img.data[o + 1] = 111; img.data[o + 2] = 210; }
      img.data[o + 3] = Math.abs(d) < .02 ? 0 : 60 + 170 * Math.sqrt(t); }
    cv.getContext("2d").putImageData(img, 0, 0);
    return {url:cv.toDataURL("image/png"), bounds:[[latOf(g.Y1 - (by0 + BH) * g.mpp), lonOf(g.X0 + bx0 * g.mpp)], [latOf(g.Y1 - by0 * g.mpp), lonOf(g.X0 + (bx0 + BW) * g.mpp)]]};
  }
  // numbers the way people read them here: 1.234,5 m³
  const fmtZ = v => v.toLocaleString("es-CO", {maximumFractionDigits:1, minimumFractionDigits:1}) + " m";
  return {prepare, encode, decode, at, volume, medidas, picture, BASES, rampCss, fmtZ};
})();
