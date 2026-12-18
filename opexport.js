// Planificación de operativo: exportar el mapa como GeoPDF (PDF georreferenciado, estándar ISO 32000 / OGC "GeoPDF"
// que leen QGIS, QField, GDAL y otras apps de mapas) y como GeoTIFF (para QField y cualquier SIG).
// El mapa se dibuja aquí mismo en un canvas (mapa base, ortomosaicos, zonas, símbolos SCI, fotos), así que no depende
// de capturas de pantalla. Necesita operativo.js (OP_CAT, opSymbol, OpUtil).
const OpExport = (() => {
  const R = 6378137, rad = Math.PI / 180;
  const mx = lon => lon * rad * R, my = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * rad / 2));
  const lonOf = x => x / R / rad, latOf = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad;
  const img = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const svgImg = svg => img("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  // a picture from any URL without "tainting" the canvas: fetched as a blob (the server must allow CORS)
  const bitmap = async url => { const r = await fetch(url, {mode:"cors", credentials:"omit"}); if (!r.ok) throw new Error(r.status); return createImageBitmap(await r.blob()); };

  // Draws the plan into ctx inside the box (x, y, w, h), for the area centred on (cx, cy) Web Mercator metres at mpp
  // metres per pixel. k scales lines and symbols (1 = screen size). Returns the box's corners in lat/lon.
  // lim (Monitoreo de incendios): {data:{dep, mun, ver}, on:{dep, mun, ver}, sat} = Tolima borders (limites-tolima.js, veredas.js),
  // drawn soft (thin light or dark lines, names with a halo) so they read on paper without hiding the map; ciudades = main towns
  async function drawMap(ctx, {x, y, w, h, cx, cy, mpp, k = 1, plan, urls, base, onStep, tileEsc, lim, ciudades}){
    const X0 = cx - w / 2 * mpp, Y1 = cy + h / 2 * mpp;
    const px = ll => [x + (mx(ll[1]) - X0) / mpp, y + (Y1 - my(ll[0])) / mpp];
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = "#e8ece9"; ctx.fillRect(x, y, w, h);
    let baseOk = 0, baseFail = 0;
    // base map tiles (Esri / OSM / OpenTopoMap)
    if (base?.tpl) {
      // tileEsc = canvas px per tile px (bigger = lower zoom, base map labels readable on paper); default: 2 tile px per canvas px... as before
      const z = Math.max(0, Math.min(base.max, Math.round(Math.log2(2 * Math.PI * R / (256 * (tileEsc ? mpp * tileEsc : mpp / Math.min(2, k)))))));
      const ts = 2 * Math.PI * R / 2 ** z, tx0 = Math.floor((X0 + Math.PI * R) / ts), tx1 = Math.floor((X0 + w * mpp + Math.PI * R) / ts);
      const ty0 = Math.floor((Math.PI * R - Y1) / ts), ty1 = Math.floor((Math.PI * R - (Y1 - h * mpp)) / ts);
      const jobs = [];
      for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
        const url = base.tpl.replace("{z}", z).replace("{x}", tx).replace("{y}", ty).replace("{s}", "abc"[(tx + ty) % 3]);
        jobs.push(bitmap(url).then(b => { const gx = x + (tx * ts - Math.PI * R - X0) / mpp, gy = y + (Y1 - (Math.PI * R - ty * ts)) / mpp;
          ctx.drawImage(b, gx, gy, ts / mpp + .5, ts / mpp + .5); b.close?.(); baseOk++; }, () => baseFail++));
      }
      onStep?.("Descargando el mapa base…");
      await Promise.all(jobs);
    }
    // orthomosaics
    for (const c of plan.datos.capas || []) { if (c.visible === false) continue;
      ctx.globalAlpha = c.opacidad ?? 1;
      for (const t of c.tiles) { const u = urls[t.ruta]; if (!u) continue;
        try { const b = await bitmap(u), nw = px([t.b[1][0], t.b[0][1]]), se = px([t.b[0][0], t.b[1][1]]);   // t.b = [[s, w], [n, e]]
          ctx.drawImage(b, nw[0], nw[1], se[0] - nw[0], se[1] - nw[1]); b.close?.(); } catch {} }
      ctx.globalAlpha = 1; }
    if (lim?.data) limites(ctx, {x, y, w, h, X0, Y1, mpp, k, lim});
    if (ciudades) pueblos(ctx, {x, y, w, h, X0, Y1, mpp, k, sat:lim?.sat});
    // zones, routes, rings
    const els = plan.datos.elementos || [], cat = e => OP_CAT[e.cat] || OP_CAT.texto;
    const path = pts => { ctx.beginPath(); pts.forEach((p, i) => { const [a, b] = px(p); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }); };
    const dash = d => ctx.setLineDash(d ? d.split(/\s+/).map(v => v * k) : []);
    const halo = (t, X, Y, size, color = "#111", align = "center") => { ctx.font = `700 ${size}px Arial,Helvetica,sans-serif`; ctx.textAlign = align; ctx.textBaseline = "middle";
      ctx.lineJoin = "round"; ctx.lineWidth = size * .32; ctx.strokeStyle = "#fff"; ctx.strokeText(t, X, Y); ctx.fillStyle = color; ctx.fillText(t, X, Y); };
    const order = e => e.g.t === "pg" ? 0 : e.cat === "anillos" ? 1 : e.g.t === "ln" ? 2 : 3;
    const sorted = [...els].sort((a, b) => order(a) - order(b));
    // capas importadas (KML/SHP), debajo de las zonas del plan
    for (const v of plan.datos.vectores || []) { if (v.visible === false) continue;
      ctx.strokeStyle = v.c; ctx.fillStyle = v.c; ctx.lineWidth = (v.w ?? 2.5) * k; ctx.lineCap = ctx.lineJoin = "round";
      for (const f of v.f) {
        if (f.t === "a") { ctx.beginPath(); f.g.forEach(pg => pg.forEach(r => r.forEach((p, i) => { const [a, b] = px(p); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }))); 
          ctx.globalAlpha = v.o ?? .2; ctx.fill("evenodd"); ctx.globalAlpha = 1; ctx.stroke(); }
        else if (f.t === "l") f.g.forEach(l => { path(l); ctx.stroke(); });
        else { const [a, b] = px(f.g); ctx.beginPath(); ctx.arc(a, b, 5 * k, 0, 2 * Math.PI); ctx.fill(); ctx.lineWidth = 2 * k; ctx.strokeStyle = "#fff"; ctx.stroke(); ctx.strokeStyle = v.c; ctx.lineWidth = (v.w ?? 2.5) * k; }
      }
      if (v.lb) for (const f of v.f) if (f.n) { const pt = f.t === "p" ? f.g : f.t === "l" ? f.g[0][Math.floor(f.g[0].length / 2)] : f.g[0][0].reduce((s, p, i, a) => [s[0] + p[0] / a.length, s[1] + p[1] / a.length], [0, 0]);
        const [a, b] = px(pt); halo(f.n, a + (f.t === "p" ? 8 * k : 0), b, 10 * k, "#111", f.t === "p" ? "left" : "center"); }
    }
    for (const e of sorted) { const c = cat(e);
      if (e.g.t === "pg") { path(e.g.c); ctx.closePath();
        if (c.f) { ctx.globalAlpha = c.f; ctx.fillStyle = c.c; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.lineWidth = (c.w || 2.5) * k; ctx.strokeStyle = c.c; dash(c.d); ctx.stroke(); ctx.setLineDash([]); }
      else if (e.cat === "anillos") { const rs = [...(e.radios || [50, 150, 300])].sort((a, b) => b - a), cols = ["#2a9d4b", "#f4a300", "#d62828"];
        const [ax, ay] = px(e.g.c), s = 1 / Math.cos(e.g.c[0] * rad) / mpp;
        rs.forEach((r, i) => { const col = cols[(i + 3 - rs.length) % 3]; ctx.beginPath(); ctx.arc(ax, ay, r * s, 0, 2 * Math.PI);
          ctx.globalAlpha = .1; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 2.5 * k; ctx.strokeStyle = col; ctx.stroke();
          halo(r + " m", ax, ay - r * s - 8 * k, 11 * k); }); }
      else if (e.g.t === "ln") { const free = e.cat === "resaltar";
        ctx.lineCap = ctx.lineJoin = "round";
        if (!free) { path(e.g.c); ctx.lineWidth = ((c.w || 4) + 4) * k; ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.stroke(); }
        const y = opStyle(e); path(e.g.c); ctx.lineWidth = y.w * k; ctx.strokeStyle = y.c; ctx.globalAlpha = y.o; dash(y.d); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        if (c.arrow) arrows(ctx, e.g.c.map(px), c.c, k); }
    }
    // zone names
    for (const e of els) if (e.g.t === "pg" && e.nombre) { const p = e.g.c.map(px), X = p.reduce((s, q) => s + q[0], 0) / p.length, Y = p.reduce((s, q) => s + q[1], 0) / p.length; halo(e.nombre, X, Y, 12 * k); }
    // photos
    for (const f of plan.datos.fotos || []) { if (f.lat == null) continue; const [a, b] = px([f.lat, f.lon]);
      if (f.dir != null) { ctx.save(); ctx.translate(a, b); ctx.rotate(f.dir * rad); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-11 * k, -22 * k); ctx.lineTo(11 * k, -22 * k); ctx.closePath(); ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.fill(); ctx.restore(); }
      ctx.beginPath(); ctx.arc(a, b, 8 * k, 0, 2 * Math.PI); ctx.fillStyle = "#111"; ctx.fill(); ctx.lineWidth = 2 * k; ctx.strokeStyle = "#fff"; ctx.stroke(); }
    // point symbols on top
    for (const e of els) { if (e.g.t !== "pt" || e.cat === "anillos") continue; const c = cat(e), [a, b] = px(e.g.c);
      if (c.label) { halo(e.nombre || "Texto", a, b, 14 * k); continue; }
      const num = c.num && /^H-?\d+$/.test(e.nombre || "") ? e.nombre.replace("-", "") : c.t, S = 32 * k;
      try { ctx.drawImage(await svgImg(opSymbol(c, Math.round(S), num)), a - S / 2, b - S / 2, S, S); } catch {}
      if (e.nombre && e.nombre !== num) halo(e.nombre, a, b + S / 2 + 8 * k, 12 * k); }
    // recorridos del equipo
    for (const z of plan._trazas || []) { ctx.lineCap = ctx.lineJoin = "round"; path(z.pts); ctx.lineWidth = 6 * k; ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.stroke();
      path(z.pts); ctx.lineWidth = 3.5 * k; ctx.strokeStyle = z.c; ctx.stroke(); }
    // aportes de campo (fotos, fallecidos, daños)
    for (const c of plan._campo || []) { const [a, b] = px([c.lat, c.lon]), S = 26 * k;
      try { ctx.drawImage(await svgImg(campoSymbol(c.tipo, Math.round(S), c.autor)), a - S / 2, b - S / 2, S, S); } catch {} }
    // focos de calor (Monitoreo de incendios): VIIRS/MODIS círculos, GOES-19 píxel de 2 km; color por edad
    for (const f of plan._focos || []) { const [a, b] = px([f.lat, f.lon]);
      if (f.goes) { const [c, d] = px([f.lat + .009, f.lon + .009]), hw = Math.max(Math.abs(c - a), 6 * k);   // far out: still a visible square
        ctx.globalAlpha = .25; ctx.fillStyle = f.c; ctx.fillRect(a - hw, b - hw, hw * 2, hw * 2); ctx.globalAlpha = 1;
        ctx.setLineDash([3 * k, 2 * k]); ctx.strokeStyle = f.c; ctx.lineWidth = 2 * k; ctx.strokeRect(a - hw, b - hw, hw * 2, hw * 2); ctx.setLineDash([]); continue; }
      ctx.beginPath(); ctx.arc(a, b, f.r * k, 0, 2 * Math.PI); ctx.fillStyle = f.c; ctx.fill(); ctx.strokeStyle = f.m ? "#222" : "#fff"; ctx.lineWidth = (f.m ? 2 : 1.2) * k; ctx.stroke(); }
    ctx.restore();
    return {nw:[latOf(Y1), lonOf(X0)], se:[latOf(Y1 - h * mpp), lonOf(X0 + w * mpp)], baseOk, baseFail};
  }
  // names placed only where they do not overlap one already written
  const libre = (usados, r) => !usados.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]);
  function etiqueta(ctx, t, X, Y, size, {sat, peso = 600, usados, mayus} = {}){
    const tx = mayus ? t.toUpperCase() : t; ctx.font = `${peso} ${size}px Arial,Helvetica,sans-serif`;
    const tw = ctx.measureText(tx).width, r = [X - tw / 2 - 3, Y - size * .7, X + tw / 2 + 3, Y + size * .7];
    if (usados && !libre(usados, r)) return false; usados?.push(r);
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.lineWidth = size * .28; ctx.strokeStyle = sat ? "rgba(0,0,0,.72)" : "rgba(255,255,255,.92)"; ctx.strokeText(tx, X, Y);
    ctx.fillStyle = sat ? "#f4f4f4" : "#3a3a3a"; ctx.fillText(tx, X, Y); return true;
  }
  function limites(ctx, {x, y, w, h, X0, Y1, mpp, k, lim}){
    const {data, on = {}, sat} = lim, px = ll => [x + (mx(ll[1]) - X0) / mpp, y + (Y1 - my(ll[0])) / mpp];
    const visto = c => { const [a, b] = px(c); return a > x && a < x + w && b > y && b < y + h; };
    const anillo = r => { r.forEach((p, i) => { const [a, b] = px(p); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }); ctx.closePath(); };
    const trazo = (rings, ancho, color, halo) => { ctx.beginPath(); rings.forEach(anillo); ctx.lineJoin = "round";
      if (halo) { ctx.lineWidth = ancho + 2 * k; ctx.strokeStyle = halo; ctx.stroke(); } ctx.lineWidth = ancho; ctx.strokeStyle = color; ctx.stroke(); };
    ctx.save(); ctx.setLineDash([]);
    if (on.ver && data.ver) for (const v of data.ver) trazo(v.polys.map(p => p[0]), .8 * k, sat ? "rgba(255,255,255,.4)" : "rgba(60,60,60,.35)");
    if (on.mun && data.mun) for (const m of data.mun) trazo(m.rings, 1.1 * k, sat ? "rgba(255,255,255,.75)" : "rgba(90,90,90,.75)", sat ? "rgba(0,0,0,.35)" : null);
    if (on.dep && data.dep) for (const p of data.dep) trazo(p, 2.2 * k, sat ? "rgba(255,255,255,.95)" : "rgba(40,40,40,.85)", sat ? "rgba(0,0,0,.5)" : "rgba(255,255,255,.7)");
    const usados = [];
    // municipio names (veredas when zoomed in), soft white or dark grey with a halo, never on top of each other
    const vpx = 1 / mpp;   // pixels per metre
    if (on.ver && data.ver && vpx * 1000 > 2.2 * k) for (const v of data.ver) { if (visto(v.c)) { const [a, b] = px(v.c); etiqueta(ctx, v.n, a, b, 9 * k, {sat, peso:500, usados}); } }
    else if (on.mun && data.mun && lim.nombres !== false) for (const m of data.mun) { if (visto(m.c)) { const [a, b] = px(m.c); etiqueta(ctx, m.n, a, b, 10.5 * k, {sat, usados}); } }
    ctx.restore();
  }
  // main towns of the region (location map): dot + name
  const PUEBLOS = [["Ibagué", 4.4389, -75.2322, 3], ["Bogotá", 4.711, -74.0721, 3], ["Neiva", 2.9273, -75.2819, 2], ["Manizales", 5.0703, -75.5138, 2], ["Pereira", 4.8133, -75.6961, 2],
    ["Armenia", 4.5339, -75.6811, 2], ["Medellín", 6.2442, -75.5812, 2], ["Cali", 3.4516, -76.532, 2], ["Villavicencio", 4.142, -73.6266, 2], ["Girardot", 4.3047, -74.8039, 1],
    ["Honda", 5.2045, -74.7376, 1], ["Chaparral", 3.7236, -75.4836, 1], ["Líbano", 4.9213, -75.0627, 1], ["Mariquita", 5.1989, -74.8933, 1], ["Espinal", 4.1497, -74.8839, 1],
    ["Melgar", 4.2047, -74.6409, 1], ["Purificación", 3.8586, -74.9316, 1], ["Planadas", 3.1967, -75.6445, 1], ["Natagaima", 3.6236, -75.0939, 1], ["Fresno", 5.1528, -75.0361, 1],
    ["Ataco", 3.5906, -75.3825, 1], ["Rovira", 4.2389, -75.2408, 1], ["Cajamarca", 4.4414, -75.4278, 1], ["Lérida", 4.8619, -74.9097, 1], ["Ortega", 3.9361, -75.2211, 1], ["Rioblanco", 3.5297, -75.6447, 1]];
  function pueblos(ctx, {x, y, w, h, X0, Y1, mpp, k, sat}){
    const usados = [];
    for (const [n, la, lo, r] of PUEBLOS) { const a = x + (mx(lo) - X0) / mpp, b = y + (Y1 - my(la)) / mpp; if (a < x + 6 || a > x + w - 6 || b < y + 6 || b > y + h - 6) continue;
      const sz = (r === 3 ? 12 : r === 2 ? 11 : 9.5) * k;
      if (!etiqueta(ctx, n, a, b - sz * 1.05, sz, {sat, peso:r >= 2 ? 700 : 600, usados})) continue;
      ctx.beginPath(); ctx.arc(a, b, (r === 3 ? 3.6 : 2.6) * k, 0, 7); ctx.fillStyle = "#222"; ctx.fill(); ctx.lineWidth = 1.2 * k; ctx.strokeStyle = "#fff"; ctx.stroke(); }
  }
  // Red Cross emblem: a crisp red cross on a white square (the PNG logo's small text could not be read)
  function emblema(ctx, x, y, s){
    ctx.save(); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, s, s, s * .12) : ctx.rect(x, y, s, s); ctx.fill();
    const a = s * .24, l = s * .72, o = (s - l) / 2; ctx.fillStyle = "#e3001b";
    ctx.fillRect(x + (s - a) / 2, y + o, a, l); ctx.fillRect(x + o, y + (s - a) / 2, l, a); ctx.restore();
  }
  function arrows(ctx, P, color, k){
    if (P.length < 2) return;
    const tri = (a, b, t) => { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(9 * k, 0); ctx.lineTo(-7 * k, -8 * k); ctx.lineTo(-7 * k, 8 * k); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore(); };
    tri(P[P.length - 2], P[P.length - 1], 1);
    const L = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1])), tot = L.reduce((a, b) => a + b, 0);
    if (tot > 120 * k) { let acc = 0; for (let i = 0; i < L.length; i++) { if (acc + L[i] >= tot / 2) { tri(P[i], P[i + 1], (tot / 2 - acc) / L[i]); break; } acc += L[i]; } }
  }
  // the area to print: the current view of the map, fitted into a box of w × h pixels
  function frame(map, w, h){
    const b = map.getBounds(), c = map.getCenter();
    const mpp = Math.max((mx(b.getEast()) - mx(b.getWest())) / w, (my(b.getNorth()) - my(b.getSouth())) / h);
    return {cx:mx(c.lng), cy:my(c.lat), mpp};
  }
  // scale bar of a round length
  function scaleBar(ctx, x, y, mpp, lat, k, maxPx){
    const mPerPx = mpp * Math.cos(lat * rad), maxM = maxPx * mPerPx, p = 10 ** Math.floor(Math.log10(maxM));
    const m = [5, 2, 1].map(f => f * p).find(v => v <= maxM) || p, len = m / mPerPx;
    ctx.fillStyle = "#fff"; ctx.fillRect(x - 4 * k, y - 16 * k, len + 8 * k + 60 * k, 24 * k);
    ctx.fillStyle = "#111"; ctx.fillRect(x, y, len / 2, 4 * k); ctx.strokeStyle = "#111"; ctx.lineWidth = 1.2 * k; ctx.strokeRect(x, y, len, 4 * k);
    ctx.font = `600 ${10 * k}px Arial,Helvetica,sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText("0", x - 2 * k, y - 4 * k); ctx.fillText(m >= 1000 ? m / 1000 + " km" : m + " m", x + len - 6 * k, y - 4 * k);
  }
  function wrap(ctx, text, maxW){
    const out = [];
    for (const par of String(text).split("\n")) { let line = "";
      for (const w of par.split(/\s+/)) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
      out.push(line); }
    return out;
  }

  // ---------- PDF writer (images only, with the GeoPDF "Measure" dictionary on page 1) ----------
  const WKT3857 = 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]';
  const pdfStr = s => "(" + String(s).replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7e]/g, c => { const n = c.charCodeAt(0); return n < 256 ? "\\" + n.toString(8).padStart(3, "0") : "?"; }) + ")";
  async function pdf(pages, title){
    // pages: [{w, h (points), jpeg:Uint8Array, iw, ih, vp?:{box:[x0,y0,x1,y1], nw, se}}]
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0; const put = d => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); len += b.length; };
    put("%PDF-1.7\n"); put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const n0 = 3, objs = [];   // 1 catalog, 2 pages, then 3 per page: page, contents, image
    const obj = (id, body, stream) => { offs[id] = len; put(`${id} 0 obj\n${body}\n`); if (stream) { put("stream\n"); put(stream); put("\nendstream\n"); } put("endobj\n"); };
    obj(1, `<< /Type /Catalog /Pages 2 0 R >>`);
    obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${n0 + i * 3} 0 R`).join(" ")}] /Count ${pages.length} >>`);
    pages.forEach((p, i) => {
      const id = n0 + i * 3;
      let vp = "";
      if (p.vp) { const [x0, y0, x1, y1] = p.vp.box, {nw, se} = p.vp;
        vp = ` /VP [ << /Type /Viewport /BBox [${x0.toFixed(2)} ${y0.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}] /Name (Mapa)
  /Measure << /Type /Measure /Subtype /GEO /Bounds [0 0 0 1 1 1 1 0] /LPTS [0 0 0 1 1 1 1 0]
    /GPTS [${[se[0], nw[1], nw[0], nw[1], nw[0], se[1], se[0], se[1]].map(v => v.toFixed(9)).join(" ")}]
    /GCS << /Type /PROJCS /EPSG 3857 /WKT ${pdfStr(WKT3857)} >> /PDU [/M /SQM /DEG] >> >> ]`; }
      obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R${vp} >>`);
      const cs = enc.encode(`q ${p.w} 0 0 ${p.h} 0 0 cm /Im0 Do Q`);
      obj(id + 1, `<< /Length ${cs.length} >>`, cs);
      obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.iw} /Height ${p.ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
    });
    const infoId = n0 + pages.length * 3;
    obj(infoId, `<< /Title ${pdfStr(title)} /Producer (SAT Tolima - Cruz Roja Colombiana Seccional Tolima) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}) >>`);
    const xref = len, n = infoId + 1;
    put(`xref\n0 ${n}\n0000000000 65535 f \n` + Array.from({length:n - 1}, (_, i) => String(offs[i + 1]).padStart(10, "0") + " 00000 n \n").join(""));
    put(`trailer\n<< /Size ${n} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, {type:"application/pdf"});
  }
  const jpegOf = async (cv, q = .88) => new Uint8Array(await (await new Promise(r => cv.toBlob(r, "image/jpeg", q))).arrayBuffer());

  // ---------- GeoPDF: page 1 = situational map with legend; page 2 = SCI 201 ----------
  const SIZES = {A4:[842, 595], A3:[1191, 842], carta:[792, 612]};
  async function geopdf({map, plan, urls, base, size = "A4", dpi = 200, legend, sci, onStep, soloImagen, textoBase, lim:limBordes}){
    const [PW, PH] = SIZES[size] || SIZES.A4, s = dpi / 72, k = s * .75;   // canvas px per point; symbols a bit smaller than on screen
    const cv = document.createElement("canvas"); cv.width = Math.round(PW * s); cv.height = Math.round(PH * s);
    const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    const M = 16, HEAD = 46, FOOT = 26, SIDE = Math.round(PW * .24);
    // header
    ctx.fillStyle = "#c8102e"; ctx.fillRect(0, 0, cv.width, HEAD * s); ctx.fillStyle = "#0b2a5b"; ctx.fillRect(0, HEAD * s, cv.width, 3 * s);
    emblema(ctx, M * s, 7 * s, 32 * s);
    ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = `700 ${16 * s}px Arial,Helvetica,sans-serif`; ctx.fillText(plan.titulo, (M + 40) * s, 22 * s, (PW - M * 2 - 200) * s);
    ctx.font = `${10 * s}px Arial,Helvetica,sans-serif`; ctx.fillText(sci.cab || `SCI · Mapa situacional · ${sci.subt}`, (M + 40) * s, 37 * s, (PW - M * 2 - 200) * s);
    ctx.textAlign = "right"; ctx.fillText("Cruz Roja Colombiana · Seccional Tolima", (PW - M) * s, 22 * s);
    ctx.fillText("Impreso " + new Date().toLocaleString("es-CO", {day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit"}), (PW - M) * s, 37 * s);
    // map box
    const bx = M, by = HEAD + 3 + 8, bw = PW - M * 2 - SIDE - 10, bh = PH - by - FOOT - 6;
    const f = frame(map, bw * s, bh * s);
    onStep?.("Dibujando el mapa…");
    const r = await drawMap(ctx, {x:bx * s, y:by * s, w:bw * s, h:bh * s, ...f, k, plan, urls, base, onStep, tileEsc:textoBase ? k * textoBase : undefined, lim:limBordes});
    ctx.strokeStyle = "#111"; ctx.lineWidth = 1 * s; ctx.strokeRect(bx * s, by * s, bw * s, bh * s);
    // north arrow + scale
    const nx = (bx + bw - 22) * s, ny = (by + 14) * s;
    ctx.fillStyle = "#fff"; ctx.fillRect(nx - 12 * s, ny - 8 * s, 24 * s, 34 * s); ctx.fillStyle = "#111";
    ctx.beginPath(); ctx.moveTo(nx, ny - 4 * s); ctx.lineTo(nx - 7 * s, ny + 12 * s); ctx.lineTo(nx, ny + 8 * s); ctx.lineTo(nx + 7 * s, ny + 12 * s); ctx.closePath(); ctx.fill();
    ctx.font = `700 ${10 * s}px Arial`; ctx.textAlign = "center"; ctx.fillText("N", nx, ny + 23 * s);
    const lat = (r.nw[0] + r.se[0]) / 2;
    scaleBar(ctx, (bx + 12) * s, (by + bh - 12) * s, f.mpp, lat, s, 130 * s);
    // grid-corner coordinates
    ctx.font = `${7.5 * s}px Arial`; ctx.fillStyle = "#333"; ctx.textAlign = "left";
    ctx.fillText(`${r.nw[0].toFixed(5)}, ${r.nw[1].toFixed(5)}`, bx * s, (by - 2) * s);
    ctx.textAlign = "right"; ctx.fillText(`${r.se[0].toFixed(5)}, ${r.se[1].toFixed(5)}`, (bx + bw) * s, (by + bh + 9) * s);
    // legend column
    let ly = by * s; const lx = (PW - M - SIDE) * s, lw = SIDE * s;
    const head = t => { ctx.font = `700 ${9 * s}px Arial`; ctx.fillStyle = "#c8102e"; ctx.textAlign = "left"; ctx.fillText(t.toUpperCase(), lx, ly + 9 * s); ly += 14 * s; };
    head("Convenciones");
    for (const it of legend) {
      const sw = 13 * s;
      if (it.sym) { try { ctx.drawImage(await svgImg(it.sym), lx, ly, sw, sw); } catch {} }
      else if (it.line) { ctx.strokeStyle = it.c; ctx.lineWidth = Math.min(5, it.w || 3) * s * .8; ctx.setLineDash(it.d ? it.d.split(" ").map(v => v * s * .6) : []); ctx.beginPath(); ctx.moveTo(lx, ly + sw / 2); ctx.lineTo(lx + sw, ly + sw / 2); ctx.stroke(); ctx.setLineDash([]); }
      else { ctx.globalAlpha = Math.max(.15, it.f || 0); ctx.fillStyle = it.c; ctx.fillRect(lx, ly, sw, sw); ctx.globalAlpha = 1; ctx.strokeStyle = it.c; ctx.lineWidth = 1.5 * s; ctx.setLineDash(it.d ? [3 * s, 2 * s] : []); ctx.strokeRect(lx, ly, sw, sw); ctx.setLineDash([]); }
      ctx.font = `${8.5 * s}px Arial`; ctx.fillStyle = "#111"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      const lines = wrap(ctx, it.n, lw - sw - 6 * s); lines.forEach((t, i) => ctx.fillText(t, lx + sw + 5 * s, ly + sw / 2 + i * 10 * s)); ctx.textBaseline = "alphabetic";
      ly += Math.max(sw + 3 * s, lines.length * 10 * s + 3 * s);
      if (ly > (by + bh * (sci.inset ? .44 : sci.titulo ? .55 : .62)) * s) break;
    }
    // optional location map at a larger scale (Monitoreo de incendios): bottom of the legend column, with the main frame in red
    let lim = by + bh;
    if (sci.inset) {
      const iw = SIDE, ih = Math.round(SIDE * .78), ix = PW - M - SIDE, iy = by + bh - ih, c = map.getCenter();
      // at least 3 times the main map's width, so the red frame fits inside
      const anchoKm = (mx(r.se[1]) - mx(r.nw[1])) / 1000 * Math.cos(c.lat * rad), km = Math.max(sci.inset.km, anchoKm * 3);
      const mpp2 = km * 1000 / (iw * s), cx = mx(c.lng), cy = my(c.lat);
      onStep?.("Dibujando el mapa de ubicación…");
      // light grey base without labels + Tolima, municipios and the main towns written by us, so the names read at this size
      await drawMap(ctx, {x:ix * s, y:iy * s, w:iw * s, h:ih * s, cx, cy, mpp:mpp2, k:s * .45, plan:{datos:{capas:[], fotos:[], vectores:[], elementos:sci.inset.elementos || []}, _focos:plan._focos}, urls, base:sci.inset.base,
        lim:sci.inset.lim ? {data:sci.inset.lim, on:{dep:true, mun:mpp2 * iw * s < 260000}, sat:false, nombres:false} : null, ciudades:true});
      if (sci.inset.lim?.dep) { const X0i = cx - iw * s / 2 * mpp2, Y1i = cy + ih * s / 2 * mpp2, Pi = ll => [ix * s + (mx(ll[1]) - X0i) / mpp2, iy * s + (Y1i - my(ll[0])) / mpp2];
        let sx = 0, sy = 0, n = 0; sci.inset.lim.dep.forEach(p => p[0].forEach(q => { sx += q[0]; sy += q[1]; n++; }));
        const [a, b] = Pi([sx / n - .25, sy / n + .15]); ctx.save(); ctx.beginPath(); ctx.rect(ix * s, iy * s, iw * s, ih * s); ctx.clip();
        etiqueta(ctx, "TOLIMA", a, b, 12 * s * .8, {peso:800}); ctx.restore(); }
      const X0 = cx - iw * s / 2 * mpp2, Y1 = cy + ih * s / 2 * mpp2, P = ll => [ix * s + (mx(ll[1]) - X0) / mpp2, iy * s + (Y1 - my(ll[0])) / mpp2];
      const [a1, b1] = P(r.nw), [a2, b2] = P(r.se), w2 = Math.max(a2 - a1, 6 * s), h2 = Math.max(b2 - b1, 6 * s);
      ctx.save(); ctx.beginPath(); ctx.rect(ix * s, iy * s, iw * s, ih * s); ctx.clip();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 4 * s; ctx.strokeRect(a1 - (w2 - (a2 - a1)) / 2, b1 - (h2 - (b2 - b1)) / 2, w2, h2);
      ctx.strokeStyle = "#e3001b"; ctx.lineWidth = 2 * s; ctx.strokeRect(a1 - (w2 - (a2 - a1)) / 2, b1 - (h2 - (b2 - b1)) / 2, w2, h2);
      ctx.restore();
      ctx.strokeStyle = "#111"; ctx.lineWidth = 1 * s; ctx.strokeRect(ix * s, iy * s, iw * s, ih * s);
      scaleBar(ctx, (ix + 8) * s, (iy + ih - 8) * s, mpp2, c.lat, s * .8, 70 * s);
      ctx.font = `700 ${9 * s}px Arial`; ctx.fillStyle = "#c8102e"; ctx.textAlign = "left"; ctx.fillText("UBICACIÓN", ix * s, (iy - 4) * s);
      lim = iy - 14;
    }
    ly += 6 * s; if (sci.key?.length) head(sci.titulo || "Resumen SCI 201");
    ctx.font = `${8 * s}px Arial`; ctx.fillStyle = "#111";
    for (const [a, b] of sci.key) { if (ly > (lim - 10) * s) break;
      ctx.font = `700 ${7.5 * s}px Arial`; ctx.fillStyle = "#555"; ctx.fillText(a.toUpperCase(), lx, ly + 7 * s); ly += 10 * s;
      ctx.font = `${8.5 * s}px Arial`; ctx.fillStyle = "#111";
      for (const t of wrap(ctx, b, lw).slice(0, 6)) { if (ly > (lim - 8) * s) break; ctx.fillText(t, lx, ly + 8 * s); ly += 10.5 * s; }
      ly += 3 * s; }
    // footer
    ctx.font = `${7.5 * s}px Arial`; ctx.fillStyle = "#555"; ctx.textAlign = "left";
    ctx.fillText((sci.pie || "GeoPDF georreferenciado (WGS84 / Web Mercator). Ábralo en QField, QGIS u otra app de mapas para ver su ubicación GPS.") + ` Mapa base: ${base?.attr || "sin mapa base"}${r.baseFail && !r.baseOk ? " (no se pudo descargar)" : ""}.`, M * s, (PH - 10) * s, (bw + 4) * s);
    if (soloImagen) { const blob = await new Promise(ok => cv.toBlob(ok, "image/jpeg", .9)); cv.width = cv.height = 0; return {blob, base:r}; }
    onStep?.("Armando el PDF…");
    const p1 = {w:PW, h:PH, iw:cv.width, ih:cv.height, jpeg:await jpegOf(cv),
      vp:{box:[bx, PH - by - bh, bx + bw, PH - by], nw:r.nw, se:r.se}};
    // page 2: SCI 201 as text
    const pages = [p1, ...await sciPages(PW, PH, s, plan, sci)];
    cv.width = cv.height = 0;
    return {blob:await pdf(pages, plan.titulo), base:r};
  }
  async function sciPages(PW, PH, s, plan, sci){
    const out = [], M = 28;
    let cv, ctx, y;
    const newPage = () => { cv = document.createElement("canvas"); cv.width = Math.round(PW * s); cv.height = Math.round(PH * s); ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.fillStyle = "#c8102e"; ctx.fillRect(0, 0, cv.width, 30 * s);
      ctx.fillStyle = "#fff"; ctx.font = `700 ${13 * s}px Arial`; ctx.textAlign = "left"; ctx.fillText("SCI 201 · Resumen del incidente — " + plan.titulo, M * s, 20 * s, (PW - M * 2) * s); y = 46 * s; };
    const flush = async () => out.push({w:PW, h:PH, iw:cv.width, ih:cv.height, jpeg:await jpegOf(cv, .9)});
    const colW = (PW - M * 2 - 20) / 2; let col = 0;
    const X = () => (M + col * (colW + 20)) * s;
    const room = need => { if (y + need > (PH - 24) * s) { if (col === 0) { col = 1; y = 46 * s; } else return false; } return true; };
    newPage();
    for (const sec of sci.secs) {
      if (!room(30 * s)) { await flush(); newPage(); col = 0; }
      ctx.font = `700 ${9.5 * s}px Arial`; ctx.fillStyle = "#c8102e"; ctx.fillText(sec.t.toUpperCase(), X(), y); y += 13 * s;
      for (const [a, b] of sec.rows) {
        ctx.font = `${9 * s}px Arial`; const lines = wrap(ctx, b, colW * s);
        if (!room((12 + lines.length * 11.5) * s)) { await flush(); newPage(); col = 0; }
        ctx.font = `700 ${7.5 * s}px Arial`; ctx.fillStyle = "#555"; ctx.fillText(a.toUpperCase(), X(), y); y += 10.5 * s;
        ctx.font = `${9 * s}px Arial`; ctx.fillStyle = "#111";
        for (const t of lines) { ctx.fillText(t, X(), y); y += 11.5 * s; }
        y += 4 * s; }
      y += 6 * s; }
    const org = sci.org;
    if (Object.values(org).some(Boolean)) {
      if (!room(150 * s)) { await flush(); newPage(); col = 0; }
      ctx.font = `700 ${9.5 * s}px Arial`; ctx.fillStyle = "#c8102e"; ctx.fillText("ORGANIZACIÓN", X(), y); y += 8 * s;
      const box = (x, w, t, v, red) => { ctx.strokeStyle = red ? "#c8102e" : "#0b2a5b"; ctx.lineWidth = 1.2 * s; ctx.strokeRect(x, y, w, 26 * s);
        ctx.textAlign = "center"; ctx.font = `${6.5 * s}px Arial`; ctx.fillStyle = "#555"; ctx.fillText(t.toUpperCase(), x + w / 2, y + 9 * s, w - 4 * s);
        ctx.font = `700 ${8.5 * s}px Arial`; ctx.fillStyle = "#111"; ctx.fillText(v || "—", x + w / 2, y + 20 * s, w - 4 * s); ctx.textAlign = "left"; };
      const W = colW * s, x0 = X();
      box(x0 + W * .3, W * .4, "Comandante del Incidente", org.ci, true); y += 32 * s;
      [["Oficial de Seguridad", org.of_seguridad], ["Oficial de Información Pública", org.of_info], ["Oficial de Enlace", org.of_enlace]].forEach(([t, v], i) => box(x0 + i * W / 3 + 2 * s, W / 3 - 4 * s, t, v)); y += 32 * s;
      [["Sección de Operaciones", org.operaciones], ["Sección de Planificación", org.planificacion], ["Sección de Logística", org.logistica], ["Sección de Adm. y Finanzas", org.admin]].forEach(([t, v], i) => box(x0 + i * W / 4 + 2 * s, W / 4 - 4 * s, t, v)); y += 40 * s;
    }
    if (sci.recursos.length) {
      if (!room(40 * s)) { await flush(); newPage(); col = 0; }
      ctx.font = `700 ${9.5 * s}px Arial`; ctx.fillStyle = "#c8102e"; ctx.fillText("RECURSOS (SCI 211)", X(), y); y += 12 * s;
      const W = colW * s, cw = [.3, .2, .12, .12, .26].map(f => f * W), hd = ["Recurso", "Institución", "Solic.", "Llegada", "Estado / asignación"];
      const row = (cells, bold) => { let x = X(); ctx.font = `${bold ? 700 : 400} ${8 * s}px Arial`; ctx.fillStyle = "#111";
        cells.forEach((c, i) => { ctx.fillText(String(c || ""), x + 2 * s, y, cw[i] - 4 * s); x += cw[i]; }); y += 4 * s; ctx.strokeStyle = "#ccc"; ctx.lineWidth = .6 * s; ctx.beginPath(); ctx.moveTo(X(), y); ctx.lineTo(X() + W, y); ctx.stroke(); y += 9 * s; };
      row(hd, true);
      for (const r of sci.recursos) { if (!room(14 * s)) { await flush(); newPage(); col = 0; row(hd, true); } row([r.cat ? `${r.r} (${r.cat})` : r.r, r.inst, r.sol, r.arr, [r.est, r.asig].filter(Boolean).join(" · ")]); }
    }
    await flush();
    return out;
  }

  // ---------- GeoTIFF of the map view (QField, QGIS, ArcGIS) ----------
  async function geotiff({map, plan, urls, base, maxPx = 3000, onStep}){
    if (!window.GeoTIFF?.writeArrayBuffer) throw new Error("No cargó el escritor de GeoTIFF.");
    const sz = map.getSize(), q = Math.min(maxPx / sz.x, maxPx / sz.y, 4);
    const w = Math.round(sz.x * q), h = Math.round(sz.y * q), f = frame(map, w, h);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const ctx = cv.getContext("2d");
    const r = await drawMap(ctx, {x:0, y:0, w, h, ...f, k:Math.max(1, q * .8), plan, urls, base, onStep});
    onStep?.("Escribiendo el GeoTIFF…");
    const rgba = ctx.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
    cv.width = cv.height = 0;
    const X0 = f.cx - w / 2 * f.mpp, Y1 = f.cy + h / 2 * f.mpp;
    const ab = await GeoTIFF.writeArrayBuffer(rgb, {width:w, height:h, SamplesPerPixel:3, BitsPerSample:[8, 8, 8], PlanarConfiguration:1, PhotometricInterpretation:2,
      SampleFormat:[1, 1, 1], ModelPixelScale:[f.mpp, f.mpp, 0], ModelTiepoint:[0, 0, 0, X0, Y1, 0], GTModelTypeGeoKey:1, GTRasterTypeGeoKey:1, ProjectedCSTypeGeoKey:3857});
    return {blob:new Blob([ab], {type:"image/tiff"}), base:r};
  }
  return {geopdf, geotiff, drawMap, emblema};
})();
