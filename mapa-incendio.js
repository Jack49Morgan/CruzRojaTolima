// 🗺️ Lámina del mapa de un incendio (Monitoreo de incendios): lo que se descarga con 🖼️ Imagen, en 2D y desde la vista 3D.
// A4 horizontal con lo que piden los mapas de incendio profesionales (NWCG PMS 936 "STANDL-SGD" y Copernicus EMS): título con
// lugar y hora de la situación, emblema de la Seccional, mapa principal con cuadrícula de coordenadas, norte y escala, cifras,
// convenciones, ubicación en Colombia, mapa regional, fuentes, datum y quién lo hizo.
// MapaIncendio.hoja(o) → canvas. Usa opexport.js (dibujo del mapa) y colombia-mapa.js (se carga solo).
"use strict";
const MapaIncendio = (() => {
  const W = 2480, H = 1754, U = W / 1000, HU = H / U;      // A4 a 212 ppp; todo se mide en milésimas del ancho
  const R = 6378137, rad = Math.PI / 180, F = "Arial,Helvetica,sans-serif";
  const ROJO = "#c8102e", NAVY = "#0b2a5b", GRIS = "#5b6470";
  const mx = lon => lon * rad * R, my = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * rad / 2));
  const lonOf = x => x / R / rad, latOf = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad;
  // partes de la hoja, en unidades: mapa principal a la izquierda y columna de información a la derecha
  const M = 14, COL = 250, MAPA = {x:M + 12, y:146, w:1000 - M * 3 - COL - 14, h:HU - 146 - 62}, CX = 1000 - M - COL;
  const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("no cargó " + src)); i.src = src; });
  const svgImg = s => img("data:image/svg+xml;charset=utf-8," + encodeURIComponent(/xmlns=/.test(s) ? s : s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')));
  let colP = null;
  const colombia = () => colP ||= new Promise((ok, no) => { if (window.COLOMBIA_MAPA) return ok(window.COLOMBIA_MAPA);
    const s = document.createElement("script"); s.src = "colombia-mapa.js?v=1"; s.onload = () => ok(window.COLOMBIA_MAPA); s.onerror = () => { colP = null; no(new Error("no cargó el mapa de Colombia")); }; document.head.append(s); });
  const dentro = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  const depDe = (C, lat, lon) => C.dep.find(([, ps]) => ps.some(p => dentro(lon, lat, p[0])))?.[0] || "";

  // ---------- texto ----------
  const fuente = (c, px, peso = 400) => { c.font = `${peso} ${px * U}px ${F}`; };
  function lineas(c, t, w){ const out = []; for (const par of String(t).split("\n")) { let l = "";
    for (const p of par.split(/\s+/)) { const x = l ? l + " " + p : p; if (c.measureText(x).width > w * U && l) { out.push(l); l = p; } else l = x; } if (l) out.push(l); } return out; }
  // hasta max renglones; si sobra texto, termina en "…"
  function parrafo(c, t, x, y, w, alto, max = 99){ let ls = lineas(c, t, w); if (ls.length > max) { ls = ls.slice(0, max); let u = ls[max - 1]; while (u && c.measureText(u + "…").width > w * U) u = u.slice(0, -1); ls[max - 1] = u.trimEnd() + "…"; }
    ls.forEach((l, i) => c.fillText(l, x * U, (y + i * alto) * U)); return y + ls.length * alto; }
  // baja el tamaño de la letra hasta que quepa en un renglón
  function ajustado(c, t, x, y, w, px, peso, min){ let p = px; fuente(c, p, peso); while (p > min && c.measureText(t).width > w * U) fuente(c, p -= .5, peso);
    parrafo(c, t, x, y, w, 0, 1); return p; }
  const halo = (c, t, x, y, color, ancho = 3) => { c.lineJoin = "round"; c.lineWidth = ancho * U; c.strokeStyle = "rgba(255,255,255,.95)"; c.strokeText(t, x, y); c.fillStyle = color; c.fillText(t, x, y); };

  // ---------- cuadrícula de coordenadas ----------
  const PASOS = [1 / 360, 1 / 180, 1 / 120, 1 / 60, 1 / 30, 1 / 12, 1 / 6, 1 / 4, 1 / 2, 1, 2, 5];
  const gms = (v, eje, paso) => { const a = Math.round(Math.abs(v) * 3600), g = Math.floor(a / 3600), m = Math.floor(a % 3600 / 60), s = a % 60;
    return `${g}°${paso < 1 ? String(m).padStart(2, "0") + "′" : ""}${paso < 1 / 60 ? String(s).padStart(2, "0") + "″" : ""} ${eje === "lon" ? (v < 0 ? "O" : "E") : v < 0 ? "S" : "N"}`; };
  function cuadricula(c, q, r){
    const X0 = mx(r.nw[1]), Y1 = my(r.nw[0]), mpp = (mx(r.se[1]) - X0) / (q.w * U), px = lo => q.x * U + (mx(lo) - X0) / mpp, py = la => q.y * U + (Y1 - my(la)) / mpp;
    const ancho = r.se[1] - r.nw[1], paso = PASOS.find(p => ancho / p <= 7) || 5, lon = [], lat = [];
    for (let v = Math.ceil(r.nw[1] / paso) * paso; v < r.se[1]; v += paso) lon.push(v);
    for (let v = Math.ceil(r.se[0] / paso) * paso; v < r.nw[0]; v += paso) lat.push(v);
    c.save(); c.strokeStyle = "rgba(20,30,50,.28)"; c.lineWidth = .5 * U; c.beginPath();
    lon.forEach(v => { c.moveTo(px(v), q.y * U); c.lineTo(px(v), (q.y + q.h) * U); }); lat.forEach(v => { c.moveTo(q.x * U, py(v)); c.lineTo((q.x + q.w) * U, py(v)); }); c.stroke();
    fuente(c, 6.6, 600); c.fillStyle = "#222"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.strokeStyle = "#111"; c.lineWidth = .8 * U;
    for (const v of lon) { const x = px(v); if (x < (q.x + 22) * U || x > (q.x + q.w - 22) * U) continue;
      c.fillText(gms(v, "lon", paso), x, (q.y - 4) * U); c.fillText(gms(v, "lon", paso), x, (q.y + q.h + 9.5) * U); }
    for (const v of lat) { const y = py(v); if (y < (q.y + 24) * U || y > (q.y + q.h - 24) * U) continue;
      for (const [x, g] of [[q.x - 4, -90], [q.x + q.w + 4, 90]]) { c.save(); c.translate(x * U, y); c.rotate(g * rad); c.fillText(gms(v, "lat", paso), 0, 0); c.restore(); } }
    c.restore();
  }
  function marco(c, q){ c.strokeStyle = "#111"; c.lineWidth = 1.4 * U; c.strokeRect(q.x * U, q.y * U, q.w * U, q.h * U); }

  // ---------- norte y escala ----------
  function norte(c, x, y, giro = 0){
    c.save(); c.translate(x * U, y * U); c.fillStyle = "rgba(255,255,255,.93)"; c.beginPath(); c.arc(0, 0, 23 * U, 0, 7); c.fill(); c.strokeStyle = NAVY; c.lineWidth = .8 * U; c.stroke();
    c.rotate(giro * rad); const p = (...a) => { c.beginPath(); a.forEach(([i, j], k) => k ? c.lineTo(i * U, j * U) : c.moveTo(i * U, j * U)); c.closePath(); };
    p([0, -7], [-6, 16], [0, 11]); c.fillStyle = "#111"; c.fill(); p([0, -7], [6, 16], [0, 11]); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = "#111"; c.lineWidth = .9 * U; c.stroke();
    fuente(c, 8.5, 700); c.fillStyle = "#111"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText("N", 0, -10 * U); c.restore();
  }
  function escala(c, x, yBase, mReal, denominador){    // mReal = metros del terreno por unidad de la hoja
    const maxM = mReal * 170, p = 10 ** Math.floor(Math.log10(maxM)), m = [5, 2, 1].map(f => f * p).find(v => v <= maxM), w = m / mReal, y = yBase - 16;
    const u = m >= 2000 ? ["km", 1000] : ["m", 1], n = v => (v / u[1]).toLocaleString("es-CO", {maximumFractionDigits:2});
    c.fillStyle = "rgba(255,255,255,.93)"; c.fillRect((x - 10) * U, (y - 14) * U, (w + 44) * U, (denominador ? 32 : 22) * U);
    for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? "#fff" : "#111"; c.fillRect((x + w * i / 4) * U, y * U, w / 4 * U, 4 * U); }
    c.strokeStyle = "#111"; c.lineWidth = .8 * U; c.strokeRect(x * U, y * U, w * U, 4 * U);
    fuente(c, 7, 600); c.fillStyle = "#111"; c.textBaseline = "alphabetic"; c.textAlign = "center";
    for (const k of [0, .5, 1]) c.fillText(n(m * k), (x + w * k) * U, (y - 3) * U);
    c.textAlign = "left"; c.fillText(u[0], (x + w + 12) * U, (y - 3) * U);
    if (denominador) { fuente(c, 6.6); const r = 10 ** (Math.floor(Math.log10(denominador)) - 1); c.fillText(`Escala aprox. 1:${(Math.round(denominador / r) * r).toLocaleString("es-CO")} impreso en A4`, x * U, (y + 13) * U); }
  }

  // ---------- ubicación en Colombia ----------
  const trazo = (c, polys, P) => { c.beginPath(); for (const p of polys) for (const r of p) { r.forEach((q, i) => { const [a, b] = P(q[0], q[1]); i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath(); } };
  function mapaColombia(c, q, C, lat, lon, lugar){
    const s = -4.6, n = 13, k = (my(n) - my(s)) / (q.h * U), x0 = mx(-79.3) - 34 * U * k, y1 = my(n);      // el país a todo el alto del cuadro
    const P = (lo, la) => [q.x * U + (mx(lo) - x0) / k, q.y * U + (y1 - my(la)) / k], aqui = depDe(C, lat, lon);
    c.save(); c.beginPath(); c.rect(q.x * U, q.y * U, q.w * U, q.h * U); c.clip();
    c.fillStyle = "#d7e6f1"; c.fillRect(q.x * U, q.y * U, q.w * U, q.h * U);
    trazo(c, C.vec.map(r => [r]), P); c.fillStyle = "#ececea"; c.fill(); c.strokeStyle = "#b9bdc2"; c.lineWidth = .6 * U; c.stroke();
    const isla = d => d[0].startsWith("San Andrés");
    for (const d of C.dep) { if (isla(d)) continue; trazo(c, d[1], P); c.fillStyle = d[0] === aqui ? "#f0a3a8" : d[0] === "Tolima" ? "#cfdcf0" : "#fbfaf6"; c.fill("evenodd"); c.strokeStyle = "#a9adb3"; c.lineWidth = .5 * U; c.stroke(); }
    for (const [nom, col] of [["Tolima", NAVY], [aqui, ROJO]]) { const d = C.dep.find(x => x[0] === nom); if (d) { trazo(c, d[1], P); c.strokeStyle = col; c.lineWidth = 1.2 * U; c.stroke(); } }
    c.textAlign = "center"; c.textBaseline = "middle";
    fuente(c, 5.6, 600); c.fillStyle = "#8b9098"; for (const [t, lo, la] of [["VENEZUELA", -66.4, 9.7], ["BRASIL", -66.6, -2], ["PERÚ", -74.2, -3.4], ["ECUADOR", -78.55, -1.4]]) c.fillText(t, ...P(lo, la));
    c.fillStyle = "#6d90ab"; c.font = `italic 600 ${5.4 * U}px ${F}`; c.fillText("Mar Caribe", ...P(-76.6, 12.1)); c.fillText("Océano", ...P(-80.1, 4.6)); c.fillText("Pacífico", ...P(-80.1, 3.8));
    // San Andrés y Providencia, en su recuadro (no están a escala ni en su lugar)
    const si = C.dep.find(isla); if (si) { const bx = q.x + 5, by = q.y + 5, bw = 33, bh = 40; c.fillStyle = "#e6f0f7"; c.fillRect(bx * U, by * U, bw * U, bh * U); c.strokeStyle = "#7f8892"; c.lineWidth = .6 * U; c.strokeRect(bx * U, by * U, bw * U, bh * U);
      const pr = si[1].filter(p => p[0].some(z => z[0] > -82 && z[0] < -81 && z[1] > 12 && z[1] < 13.6)), kk = 1.05 / (bh - 13);
      trazo(c, pr, (lo, la) => [(bx + bw / 2 + (lo + 81.54) / kk) * U, (by + 3 + (13.45 - la) / kk) * U]); c.fillStyle = "#fbfaf6"; c.fill(); c.strokeStyle = "#555"; c.lineWidth = .9 * U; c.stroke();
      fuente(c, 4.3, 600); c.fillStyle = "#555"; c.fillText("San Andrés", (bx + bw / 2) * U, (by + bh - 7.5) * U); c.fillText("y Providencia", (bx + bw / 2) * U, (by + bh - 2.8) * U); }
    const punto = (t, lo, la, dx, al) => { const [a, b] = P(lo, la); c.beginPath(); c.arc(a, b, 1.5 * U, 0, 7); c.fillStyle = "#333"; c.fill(); fuente(c, 5.8, 600); c.textAlign = al; halo(c, t, a + dx * U, b, "#333", 1.6); };
    const [a, b] = P(lon, lat), lejos = (lo, la) => { const [i, j] = P(lo, la); return Math.hypot(i - a, j - b) > 9 * U; };
    if (lejos(-74.07, 4.71)) punto("Bogotá", -74.07, 4.71, 4, "left"); if (lejos(-75.23, 4.44)) punto("Ibagué", -75.23, 4.44, -4, "right");
    if (lejos(-75.57, 6.24)) punto("Medellín", -75.57, 6.24, 4, "left"); if (lejos(-76.53, 3.45)) punto("Cali", -76.53, 3.45, -4, "right");
    // el incendio: punto rojo con aro y su nombre en la parte libre de la derecha
    c.strokeStyle = "#fff"; c.lineWidth = 5 * U; c.beginPath(); c.arc(a, b, 6.5 * U, 0, 7); c.stroke(); c.strokeStyle = ROJO; c.lineWidth = 2 * U; c.stroke();
    c.beginPath(); c.arc(a, b, 3 * U, 0, 7); c.fillStyle = ROJO; c.fill(); c.strokeStyle = "#fff"; c.lineWidth = .8 * U; c.stroke();
    fuente(c, 7.6, 700); const ls = lineas(c, lugar || aqui || "Incendio", 62).slice(0, 3), lw = Math.max(...ls.map(t => c.measureText(t).width)) / U + 10, ex = q.x + q.w - lw - 5, ey = Math.max(q.y + 8, b / U - 44), eh = ls.length * 9.5 + 5;
    c.strokeStyle = ROJO; c.lineWidth = 1.1 * U; c.beginPath(); const an = Math.atan2((ey + eh) * U - b, (ex + lw / 2) * U - a); c.moveTo(a + Math.cos(an) * 7.5 * U, b + Math.sin(an) * 7.5 * U); c.lineTo((ex + lw / 2) * U, (ey + eh) * U); c.stroke();
    c.fillStyle = ROJO; c.fillRect(ex * U, ey * U, lw * U, eh * U); c.fillStyle = "#fff"; c.textAlign = "center"; ls.forEach((t, i) => c.fillText(t, (ex + lw / 2) * U, (ey + 7.6 + i * 9.5) * U));
    c.restore(); c.textBaseline = "alphabetic"; marcoFino(c, q);
  }
  function marcoFino(c, q){ c.strokeStyle = "#333"; c.lineWidth = .9 * U; c.strokeRect(q.x * U, q.y * U, q.w * U, q.h * U); }

  // ---------- mapa regional ----------
  async function mapaRegional(c, q, C, o){
    const rg = o.regional, anchoKm = o.caja ? (mx(o.caja.se[1]) - mx(o.caja.nw[1])) / 1000 * Math.cos(o.centro[0] * rad) : 0;
    const km = Math.max(rg.km, anchoKm * 2.5), mpp = km * 1000 / (q.w * U) / Math.cos(o.centro[0] * rad), cx = mx(o.centro[1]), cy = my(o.centro[0]);
    await OpExport.drawMap(c, {x:q.x * U, y:q.y * U, w:q.w * U, h:q.h * U, cx, cy, mpp, k:U * .62, plan:{datos:{capas:[], fotos:[], vectores:[], elementos:rg.elementos || []}}, urls:{}, base:rg.base,
      lim:rg.lim ? {data:{...rg.lim, dep:null}, on:{mun:km < 260}, sat:false, nombres:false} : null});
    const P = (lo, la) => [(q.x + q.w / 2) * U + (mx(lo) - cx) / mpp, (q.y + q.h / 2) * U - (my(la) - cy) / mpp];
    c.save(); c.beginPath(); c.rect(q.x * U, q.y * U, q.w * U, q.h * U); c.clip();
    for (const d of C.dep) { trazo(c, d[1], P); c.strokeStyle = "rgba(255,255,255,.8)"; c.lineWidth = 2.4 * U; c.stroke(); c.strokeStyle = d[0] === "Tolima" ? NAVY : "#555"; c.lineWidth = (d[0] === "Tolima" ? 1.3 : .8) * U; c.stroke(); }
    OpExport.ciudades(c, {x:q.x * U, y:q.y * U, w:q.w * U, h:q.h * U, X0:cx - q.w * U / 2 * mpp, Y1:cy + q.h * U / 2 * mpp, mpp, k:U * .62});
    let [a1, b1] = P(o.centro[1], o.centro[0]), w = 9 * U, h = 7 * U;
    if (o.caja) { const [i, j] = P(o.caja.nw[1], o.caja.nw[0]), [k, l] = P(o.caja.se[1], o.caja.se[0]); w = Math.max(w, k - i); h = Math.max(h, l - j); a1 = (i + k) / 2; b1 = (j + l) / 2; }
    c.strokeStyle = "#fff"; c.lineWidth = 3.6 * U; c.strokeRect(a1 - w / 2, b1 - h / 2, w, h); c.strokeStyle = ROJO; c.lineWidth = 1.8 * U; c.strokeRect(a1 - w / 2, b1 - h / 2, w, h);
    c.restore(); marcoFino(c, q);
    const mU = km * 1000 / q.w, m = [100e3, 50e3, 20e3, 10e3, 5e3, 2e3].find(v => v / mU < 70) || 1e3, bw = m / mU, x = q.x + 7, y = q.y + q.h - 7;
    c.fillStyle = "rgba(255,255,255,.9)"; c.fillRect((x - 3) * U, (y - 8) * U, (bw + 28) * U, 12 * U); c.fillStyle = "#111"; c.fillRect(x * U, (y - 1.5) * U, bw * U, 2 * U); fuente(c, 6, 600); c.textAlign = "left"; c.fillText(m / 1000 + " km", (x + bw + 4) * U, (y + 1) * U);
  }

  // ---------- la hoja ----------
  // o: {titulo, lugar, sub, estado, colorEstado, corte (hora de la situación), cifras:[[rótulo, valor]…], ley:[{sym|line|c, n, d, f, w}], incendios:[{n, nombre, txt, c}],
  //     centro:[lat, lon], colombia:bool, regional:{km, base, lim, elementos}|null, fuentes, pie, onStep,
  //     pinta: async (ctx, {x, y, w, h}, U) → {nw, se, base, falla} (2D)   ó   vista:{cv, giro} (3D, en perspectiva)}
  async function hoja(o){
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d"), q = MAPA;
    c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.imageSmoothingQuality = "high";
    const C = o.colombia || o.regional ? await colombia().catch(e => { console.warn(e); return null; }) : null;
    // encabezado: emblema, título y lugar, hora de la situación
    const lg = await img("emblema-seccional-hd.png"), eh = 88, ew = eh * lg.width / lg.height; c.drawImage(lg, M * U, 8 * U, ew * U, eh * U);
    const tx = M + ew + 16, dw = 178, tw = CX + COL - dw - 14 - tx; c.textAlign = "left"; c.textBaseline = "alphabetic";
    c.strokeStyle = "#c9ced6"; c.lineWidth = .8 * U; c.beginPath(); c.moveTo((tx - 8) * U, 14 * U); c.lineTo((tx - 8) * U, 92 * U); c.stroke();
    c.fillStyle = "#111"; ajustado(c, o.titulo, tx, 42, tw, 30, 700, 15);
    c.fillStyle = ROJO; ajustado(c, o.lugar || "", tx, 62, tw, 15, 700, 9);
    c.fillStyle = GRIS; fuente(c, 9.4); parrafo(c, o.sub || "", tx, 78, tw, 11.5, 2);
    const dx = CX + COL - dw; c.fillStyle = NAVY; c.fillRect(dx * U, 14 * U, dw * U, 48 * U); c.fillStyle = "#fff"; fuente(c, 7.4, 700); c.fillText("SITUACIÓN AL (HORA COLOMBIA)", (dx + 10) * U, 27 * U);
    ajustado(c, o.corte, dx + 10, 50, dw - 20, 20, 700, 10);
    c.fillStyle = o.colorEstado || GRIS; c.fillRect(dx * U, 65 * U, dw * U, 27 * U); c.fillStyle = "#fff"; c.textBaseline = "middle"; ajustado(c, String(o.estado || "").toUpperCase(), dx + 10, 79, dw - 20, 12, 700, 7); c.textBaseline = "alphabetic";
    c.fillStyle = ROJO; c.fillRect(0, 100 * U, W, 3 * U); c.fillStyle = NAVY; c.fillRect(0, 103 * U, W, 1.2 * U);
    // cifras
    const cf = o.cifras || [], anchoC = (q.x + q.w - M) / Math.max(1, cf.length);
    cf.forEach(([t, v], i) => { const x = M + i * anchoC; c.fillStyle = GRIS; fuente(c, 6.8, 700); c.fillText(t.toUpperCase(), (x + (i ? 8 : 0)) * U, 115 * U); c.fillStyle = "#111"; ajustado(c, v, x + (i ? 8 : 0), 130, anchoC - 14, 13.5, 700, 7);
      if (i) { c.strokeStyle = "#c9ced6"; c.lineWidth = .8 * U; c.beginPath(); c.moveTo(x * U, 109 * U); c.lineTo(x * U, 132 * U); c.stroke(); } });
    // mapa principal
    const caja = {x:q.x * U, y:q.y * U, w:q.w * U, h:q.h * U}; let r = null;
    if (o.vista) { const v = o.vista.cv, e = Math.max(caja.w / v.width, caja.h / v.height), sw = caja.w / e, sh = caja.h / e;
      c.drawImage(v, (v.width - sw) / 2, (v.height - sh) / 2, sw, sh, caja.x, caja.y, caja.w, caja.h); marco(c, q); norte(c, q.x + q.w - 30, q.y + 32, -o.vista.giro);
      fuente(c, 7, 600); const t = "Vista en perspectiva: la escala cambia con la distancia"; const w = c.measureText(t).width / U; c.fillStyle = "rgba(255,255,255,.93)"; c.fillRect((q.x + 8) * U, (q.y + q.h - 22) * U, (w + 12) * U, 14 * U); c.fillStyle = "#222"; c.fillText(t, (q.x + 14) * U, (q.y + q.h - 12.4) * U); }
    else { r = await o.pinta(c, caja, U); cuadricula(c, q, r); marco(c, q); norte(c, q.x + q.w - 30, q.y + 32);
      const mU = (mx(r.se[1]) - mx(r.nw[1])) / q.w * Math.cos(o.centro[0] * rad); escala(c, q.x + 18, q.y + q.h - 6, mU, mU * 1000 / .297); }
    // columna: ubicación, convenciones e incendios
    let y = 114; const fin = q.y + q.h, cab = t => { c.fillStyle = NAVY; c.fillRect(CX * U, (y - 1) * U, COL * U, 11.5 * U); c.fillStyle = "#fff"; fuente(c, 7.4, 700); c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillText(t.toUpperCase(), (CX + 6) * U, (y + 7.4) * U); y += 10.5; };
    if (o.colombia && C) { cab("Ubicación en Colombia"); const b = {x:CX, y, w:COL, h:o.incendios?.length ? 192 : 214}; mapaColombia(c, b, C, o.centro[0], o.centro[1], o.etiqueta); y += b.h + 8; }
    if (o.regional && C && (o.incendios || []).length < 3) { o.onStep?.("Dibujando el mapa regional…"); cab("Mapa regional"); const b = {x:CX, y, w:COL, h:o.colombia && o.incendios?.length ? 112 : 142}; await mapaRegional(c, b, C, {...o, caja:r && {nw:r.nw, se:r.se}}); y += b.h + 8; }
    // convenciones: dos por renglón cuando los textos son cortos
    const inc = o.incendios || [], reserva = inc.length ? Math.min(inc.length, 5) * 21 + 20 : 0;
    if (o.ley?.length) { cab("Convenciones"); y += 6;
      let izq = null;
      for (let i = 0; i < o.ley.length; i++) { const it = o.ley[i], sw = 12, medio = COL / 2; fuente(c, 7.6);
        const corto = t => c.measureText(t).width / U < medio - sw - 12, dx2 = izq != null && corto(it.n) ? medio : 0, par = !dx2 && corto(it.n) && i + 1 < o.ley.length && corto(o.ley[i + 1].n); if (dx2) y = izq; izq = par ? y : null;
        const ls = lineas(c, it.n, COL - sw - 12), alto = Math.max(sw + 1.5, ls.length * 8.8 + 2);
        if (y + alto > fin - reserva) { c.fillStyle = GRIS; c.fillText(`… y ${o.ley.length - i} más`, (CX + 4) * U, (y + 6) * U); y += 10; break; }
        const lx = (CX + 4 + dx2) * U, ly = y * U, s = sw * U;
        if (it.sym) { try { c.drawImage(await svgImg(it.sym.includes("<svg") ? it.sym : `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><text x="15" y="22" text-anchor="middle" font-size="20">${it.sym.replace(/<[^>]+>/g, "").trim().slice(0, 4)}</text></svg>`), lx, ly, s, s); } catch {} }
        else if (it.line) { c.strokeStyle = it.c; c.lineWidth = Math.min(4, it.w || 3) * U * .6; c.setLineDash(it.d ? it.d.split(/\s+/).map(v => v * U * .4) : []); c.beginPath(); c.moveTo(lx, ly + s / 2); c.lineTo(lx + s, ly + s / 2); c.stroke(); c.setLineDash([]); }
        else { c.globalAlpha = Math.max(.12, it.f || 0); c.fillStyle = it.c; c.fillRect(lx, ly + 1.5 * U, s, s - 3 * U); c.globalAlpha = 1; c.strokeStyle = it.c; c.lineWidth = 1.5 * U; c.setLineDash(it.d ? [3 * U, 2 * U] : []); c.strokeRect(lx, ly + 1.5 * U, s, s - 3 * U); c.setLineDash([]); }
        c.fillStyle = "#111"; c.textBaseline = "middle"; ls.forEach((t, j) => c.fillText(t, (CX + 4 + dx2 + sw + 6) * U, (y + sw / 2 + .5 + j * 8.8) * U)); c.textBaseline = "alphabetic"; y += alto + 1.5; } y += 5; }
    if (inc.length && y + 30 < fin) { cab("Incendios en el mapa"); y += 4;
      for (let i = 0; i < inc.length; i++) { if (y + 21 > fin) { c.fillStyle = GRIS; fuente(c, 7); c.fillText(`… y ${inc.length - i} más`, (CX + 4) * U, (y + 4) * U); break; } const f = inc[i];
        c.beginPath(); c.arc((CX + 10) * U, (y + 8) * U, 6 * U, 0, 7); c.fillStyle = f.c; c.fill(); c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; fuente(c, 7.4, 700); c.fillText(f.n, (CX + 10) * U, (y + 8.4) * U);
        c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillStyle = "#111"; fuente(c, 7.8, 700); parrafo(c, f.nombre, CX + 20, y + 7, COL - 22, 0, 1); c.fillStyle = "#333"; fuente(c, 6.8); parrafo(c, f.txt, CX + 20, y + 15.5, COL - 22, 0, 1); y += 21; } }
    // pie: fuentes, coordenadas y advertencia
    const py = q.y + q.h + 15; c.strokeStyle = "#c9ced6"; c.lineWidth = .8 * U; c.beginPath(); c.moveTo(M * U, py * U); c.lineTo((1000 - M) * U, py * U); c.stroke(); c.textAlign = "left";
    const atr = r ? ` Mapa base: ${r.base}.` : "";
    const col = (t, x, w, txt, n) => { c.fillStyle = NAVY; fuente(c, 6.6, 700); c.fillText(t.toUpperCase(), x * U, (py + 9.5) * U); c.fillStyle = "#333"; fuente(c, 6.4); parrafo(c, txt, x, py + 17.5, w, 7.6, n); };
    col("Fuentes", M, 440, (o.pie ? o.pie + ". " : "") + (o.fuentes || "") + atr + (C ? " Departamentos: DANE; países vecinos: Natural Earth." : ""), 4);
    col("Precisión", 466, 254, "Los focos satelitales son aproximados: VIIRS 375 m, MODIS 1 km, GOES 2 km. Las nubes y el humo pueden ocultarlos. Confirme siempre en el terreno.", 4);
    col("Elaboración", CX, COL, `Cruz Roja Colombiana, Seccional Tolima · SAT Tolima. Generado el ${new Date().toLocaleString("es-CO", {timeZone:"America/Bogota", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false}).replace(",", "")}. ${r ? "Datum WGS 84, proyección Web Mercator (EPSG:3857)." : "Datum WGS 84."}`, 4);
    return {cv, r, caja:{x:q.x / 1000, y:q.y / HU, w:q.w / 1000, h:q.h / HU}};
  }
  return {hoja, W, H, U, MAPA, aspecto:MAPA.w / MAPA.h, util:{cuadricula, marco, norte, escala}, gms, depDe:async (lat, lon) => depDe(await colombia(), lat, lon)};
})();
window.MapaIncendio = MapaIncendio;
