/* 🌡️ Clima de la simulación de incendios (simulacion-incendio.html), en dos formas:
   1. una capa sobre el terreno que cambia con la fecha: temperatura, lluvia del día o índice FWI;
   2. por municipio: el mapa coloreado por municipio y una tabla con el detalle del que se elija.
   Datos de data/simulacion/<evento>/ (tools/simulacion_clima.py): temp.webp (ERA5-Land, cada hora y 9 km), lluvia-dias.webp y
   lluvia-mun.json (CHIRPS, cada día y 5,5 km), fwi.webp (ECMWF en GWIS, cada día y 8 km, con sus colores), municipios.json.
   Lo que un evento no tenga no se ofrece. Va después de simulacion-mapa.js. */
"use strict";
const SimClima = (() => {
const $ = s => document.querySelector(s), nf = (v, d = 0) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mez = (a, b, k) => a + (b - a) * k;
// escalas: [valor, color, opacidad]. Lluvia: por debajo de 1 mm no se pinta
const ESC = {temp:[[2, "#3b4f9c", .72], [10, "#5f9bd0", .7], [16, "#a9d3dc", .66], [22, "#f7ecb0", .66], [27, "#f6b75f", .7], [32, "#e0672f", .74], [37, "#a01c1f", .8]],
  lluvia:[[0, "#cfe6fb", 0], [0.5, "#bcdcf7", .35], [2.5, "#7db8ea", .62], [7.5, "#3a83cf", .74], [15, "#2351a3", .8], [30, "#3b1f78", .86]],
  // lluvia sumada de los 90 días antes: no cambia con la fecha
  antes:[[50, "#dcecfb", .72], [100, "#9cc9f0", .74], [150, "#4f97da", .78], [225, "#2351a3", .82], [300, "#3b1f78", .86]]};
const FWI = [["#9cffc0", "Bajo", "menos de 11"], ["#cde24e", "Moderado", "11 a 21"], ["#e6ac00", "Alto", "21 a 38"], ["#d97010", "Muy alto", "38 a 50"], ["#ad060e", "Extremo", "50 a 70"], ["#3a0015", "Muy extremo", "más de 70"]];
const rgb = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)), TAB = {};
for (const k in ESC) { const E = ESC[k], a = E[0][0], b = E.at(-1)[0], T = new Uint8ClampedArray(256 * 4); for (let i = 0; i < 256; i++) { const v = a + (b - a) * i / 255, j = clamp(E.findIndex(q => q[0] >= v), 1, E.length - 1), [p, q] = [E[j - 1], E[j]], f = clamp((v - p[0]) / (q[0] - p[0]), 0, 1), c = rgb(p[1]).map((x, n) => mez(x, rgb(q[1])[n], f)); T.set([...c, 255 * mez(p[2], q[2], f)], i * 4); } TAB[k] = {T, a, b}; }
const color = (k, v) => { const {T, a, b} = TAB[k], i = Math.round(clamp((v - a) / (b - a), 0, 1) * 255) * 4; return [T[i], T[i + 1], T[i + 2], T[i + 3]]; };

let o, m, D = {}, capa = "", forma = "mapa", mun = null, orden = "temp", todos = false, ultK = "", ultT = "", src = null, lienzo, g;   // o: lo que da la página
const existe = f => fetch(o.dir + f + "?v=2").then(r => r.ok ? r.json() : null).catch(() => null);
// ---------- datos ----------
async function cargar(op){ o = op;
  const [t, r, f, M, H] = await Promise.all(["temp.json", "lluvia-mun.json", "fwi.json", "municipios.json", "humo.json"].map(f => o.completo || f === "fwi.json" ? existe(f) : null));
  if (t) { const q = await o.png(o.dir + "temp.webp"); D.temp = {...t, h:t.la.length, w:t.lo.length, d:q.d, W:q.w}; }
  if (r) { const q = await o.png(o.dir + "lluvia-dias.webp"); D.lluvia = {...r, d:q.d}; const a = await o.png(o.dir + "lluvia-antes.webp").catch(() => null); if (a) D.antes = {...r, n:1, d:a.d}; }
  if (f) { D.fwi = f; D.fwi.im = new Image(); D.fwi.im.src = o.dir + "fwi.webp"; D.fwi.im.decode().catch(() => { delete D.fwi; }); }
  if (M && D.temp) D.mun = Object.entries(M).map(([n, p]) => { const u = p.flat(2), xs = u.map(q => q[0]), ys = u.map(q => q[1]); return {n, p, b:[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]}; }).sort((a, b) => a.n.localeCompare(b.n, "es"));
  if (H && D.mun) D.humo = H;
  if (D.mun) for (const q of D.mun) { q.w = pesos(q); q.r = D.lluvia?.mun[q.n]; }
}
const enPoli = (x, y, p) => p.some(q => { let d = false; for (const r of q) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; });
function pesos(q){   // parte de cada celda de 0,1° que cae en el municipio (5 × 5 puntos por celda)
  const {lo, la, w} = D.temp, v = []; let s = 0;
  for (let j = 0; j < la.length; j++) for (let i = 0; i < lo.length; i++) { if (lo[i] + .05 < q.b[0] || lo[i] - .05 > q.b[2] || la[j] + .05 < q.b[1] || la[j] - .05 > q.b[3]) continue;
    let n = 0; for (let a = 0; a < 25; a++) if (enPoli(lo[i] - .04 + .02 * (a % 5), la[j] - .04 + .02 * Math.floor(a / 5), q.p)) n++; if (n) { v.push([i, j, n]); s += n; } }
  return v.map(([i, j, n]) => [i, j, n / s]); }
const celda = (h, j, i, c) => D.temp.d[((Math.floor(h / D.temp.cols) * D.temp.h + j) * D.temp.W + (h % D.temp.cols) * D.temp.w + i) * 4 + c];
const hora = t => { const x = clamp(t / 60, 0, D.temp.n - 1), a = Math.floor(x); return [a, Math.min(D.temp.n - 1, a + 1), x - a]; };
// temperatura (°C) y humedad (%) en un punto: entre celdas y entre horas se interpola
function en(lo, la, t){ const T = D.temp; if (!T) return null; const u = clamp((lo - T.lo[0]) / .1, 0, T.w - 1.001), v = clamp((T.la[0] - la) / .1, 0, T.h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, [p, q, k] = hora(t);
  return [0, 1].map(c => { const f = h => mez(mez(celda(h, j, i, c), celda(h, j, i + 1, c), a), mez(celda(h, j + 1, i, c), celda(h, j + 1, i + 1, c), a), b), x = mez(f(p), f(q), k); return c ? x : x / 5 - 10; }); }
const media = (q, h, c = 0) => { let s = 0; for (const [i, j, w] of q.w) s += w * celda(h, j, i, c); return c ? s : s / 5 - 10; };
const tempMun = (q, t) => { const [a, b, k] = hora(t); return mez(media(q, a), media(q, b), k); };
const indDia = t => { const f = o.fecha(t); return Math.round((Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()) - o.dia0) / 864e5); };
const mm = (k, j, i) => { const L = D.lluvia, z = ((k * L.h + j) * L.w + i) * 4; return (L.d[z] * 256 + L.d[z + 1]) / 10; };
function mmEn(lo, la, t){ const L = D.lluvia; if (!L) return null; const i = Math.floor((lo - L.caja[0]) / L.g), j = Math.floor((L.caja[1] - la) / L.g), k = indDia(t); return i < 0 || j < 0 || i >= L.w || j >= L.h || k < 0 || k >= L.n ? null : mm(k, j, i); }
function serie(q){ return q.s ||= Array.from({length:D.temp.n}, (_, h) => media(q, h)); }
function maxDia(q, t){ const s = serie(q), a = indDia(t) * 24 - o.desfase, v = s.slice(Math.max(0, a), a + 24); return v.length ? Math.max(...v) : null; }

// ---------- humo: fotos de GOES-19 ----------
// Un archivo por día con sus fotos en cuadrícula; se baja solo con la capa puesta, y se guardan dos días. Entre una foto y la siguiente se funden.
const DIAS = new Map();
function hojaDe(f){ if (!D.humo.dias[f]?.length) return null; let q = DIAS.get(f);
  if (!q) { q = {im:null}; DIAS.set(f, q); fetch(`${o.dir}humo/${f}.webp?v=1`).then(r => { if (!r.ok) throw r.status; return r.blob(); }).then(createImageBitmap).then(im => { q.im = im; if (capa === "humo") pintar(o.t()); }).catch(() => DIAS.delete(f)); }
  return q; }
function fotoDe(t){   // la foto de esa hora: {f, i, j, a, min}; null de noche o sin foto cercana
  const u = o.fecha(t), f = u.toISOString().slice(0, 10), M = D.humo.dias[f], x = u.getUTCHours() * 60 + u.getUTCMinutes(); if (!M?.length || x < M[0] - 10 || x > M.at(-1) + 20) return null;
  let i = M.findLastIndex(v => v <= x); if (i < 0) i = 0; const j = Math.min(M.length - 1, i + 1), d = M[j] - M[i]; if (d > 45 && x - M[i] > 25) return null; return {f, i, j, a:d && d <= 45 ? clamp((x - M[i]) / d, 0, 1) : 0, min:M[i]}; }
const reloj = v => `${(Math.floor(v / 60) + 11) % 12 + 1}:${String(v % 60).padStart(2, "0")} ${v < 720 ? "a" : "p"}. m.`;
function humo(t, W, H){
  const h = D.humo, u = o.fecha(t), hoy = u.toISOString().slice(0, 10), man = o.fecha(t + 1440).toISOString().slice(0, 10); hojaDe(hoy); if (u.getUTCHours() >= 14) hojaDe(man); for (const k of DIAS.keys()) if (k !== hoy && k !== man) { DIAS.get(k).im?.close(); DIAS.delete(k); }
  const q = fotoDe(t), im = q && DIAS.get(q.f)?.im; if (!im) return;
  const pon = (i, a) => { g.globalAlpha = a; g.drawImage(im, (i % h.cols) * h.w, Math.floor(i / h.cols) * h.h, h.w, h.h, 0, 0, W, H); }; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; pon(q.i, 1); if (q.a > .02) pon(q.j, q.a); g.globalAlpha = 1;
  if (!humo.m) { humo.m = Object.assign(document.createElement("canvas"), {width:W, height:H}); const c = humo.m.getContext("2d"), [w, s, e, n] = CAJA; c.lineWidth = 2; for (const q of D.mun) { c.beginPath(); for (const p of q.p) for (const r of p) { r.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"]((x - w) / (e - w) * W, (n - y) / (n - s) * H)); c.closePath(); } c.fill("evenodd"); c.stroke(); } }
  g.globalCompositeOperation = "destination-in"; g.drawImage(humo.m, 0, 0); g.globalCompositeOperation = "source-over"; }

// ---------- capa ----------
const CAJA = [-76.15, 2.8, -74.4, 5.4];
function cajaDe(){ return capa === "fwi" ? D.fwi.caja : CAJA; }
function campo(W, H, f){ const im = g.createImageData(W, H), d = im.data, [w, s, e, n] = CAJA; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(w + (e - w) * (x + .5) / W, n - (n - s) * (y + .5) / H); const z = (y * W + x) * 4; d[z] = c[0]; d[z + 1] = c[1]; d[z + 2] = c[2]; d[z + 3] = c[3]; } return im; }
function dibujar(t){
  const k = indDia(t), W = lienzo.width, H = lienzo.height; g.clearRect(0, 0, W, H);
  if (capa === "fwi") { const F = D.fwi, i = clamp(k, 0, F.n - 1); if (F.im.complete && F.im.naturalWidth) { g.globalAlpha = .62; g.imageSmoothingEnabled = false; g.drawImage(F.im, (i % F.cols) * F.w, Math.floor(i / F.cols) * F.h, F.w, F.h, 0, 0, W, H); g.globalAlpha = 1; } return; }
  if (capa === "humo") return humo(t, W, H);
  if (forma === "mun") { const [w, s, e, n] = CAJA; g.lineJoin = "round"; for (const q of D.mun) { g.beginPath(); for (const p of q.p) for (const r of p) { r.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"]((x - w) / (e - w) * W, (n - y) / (n - s) * H)); g.closePath(); }
      const c = color(capa, capa === "temp" ? tempMun(q, t) : capa === "antes" ? q.r.antes : q.r?.dias[k] ?? 0); g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(3)})`; g.fill("evenodd"); g.strokeStyle = q === mun ? "#fff" : "rgba(255,255,255,.55)"; g.lineWidth = (q === mun ? 4 : 1.5) * W / 700; g.stroke(); } 
    return; }
  // entre celdas se suaviza solo para dibujar; la resolución real está en la leyenda
  const w = 175, h = 260, c = dibujar.c ||= Object.assign(document.createElement("canvas"), {width:w, height:h}); let f;
  if (capa === "temp") { const T = D.temp, [p, q, r] = hora(t), G = new Float32Array(T.w * T.h); for (let j = 0; j < T.h; j++) for (let i = 0; i < T.w; i++) G[j * T.w + i] = mez(celda(p, j, i, 0), celda(q, j, i, 0), r) / 5 - 10;   // la hora se mezcla una vez por celda
    f = (x, y) => { const u = clamp((x - T.lo[0]) / .1, 0, T.w - 1.001), v = clamp((T.la[0] - y) / .1, 0, T.h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, z = j * T.w + i; return color("temp", mez(mez(G[z], G[z + 1], a), mez(G[z + T.w], G[z + T.w + 1], a), v - j)); }; }
  else { const L = D[capa], z = clamp(k, 0, L.n - 1), mm = (k, j, i) => { const x = ((k * L.h + j) * L.w + i) * 4; return (L.d[x] * 256 + L.d[x + 1]) / 10; }; f = (x, y) => { const u = clamp((x - L.caja[0]) / L.g - .5, 0, L.w - 1.001), v = clamp((L.caja[1] - y) / L.g - .5, 0, L.h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return color(capa, mez(mez(mm(z, j, i), mm(z, j, i + 1), a), mez(mm(z, j + 1, i), mm(z, j + 1, i + 1), a), b)); }; }
  c.getContext("2d").putImageData(campo(w, h, f), 0, 0); g.imageSmoothingEnabled = true; g.drawImage(c, 0, 0, W, H);
}
const esquinas = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];
function poner(k){
  capa = k; ultK = ""; for (const b of document.querySelectorAll("[data-clima]")) { b.classList.toggle("on", b.dataset.clima === k); b.setAttribute("aria-pressed", b.dataset.clima === k); }
  const con = !!k; if (con && !m.getSource("clima")) { m.addSource("clima", {type:"canvas", canvas:lienzo, coordinates:esquinas(cajaDe()), animate:false}); m.addLayer({id:"clima", type:"raster", source:"clima", paint:{"raster-fade-duration":0, "raster-resampling":"linear"}}, "borde"); src = m.getSource("clima"); }
  if (src) { if (con) src.setCoordinates(esquinas(cajaDe())); m.setLayoutProperty("clima", "visibility", con ? "visible" : "none"); }
  $("#climaF").hidden = !con || k === "fwi" || k === "humo" || !D.mun; leyenda(); pintar(o.t()); o.alPoner?.(k); m.triggerRepaint(); }
function leyenda(){
  const L = $("#leyc"); L.hidden = !capa; if (!capa) return;
  const barra = k => { const {T} = TAB[k], c = []; for (let i = 0; i <= 10; i++) { const q = Math.round(i * 25.5) * 4; c.push(`rgb(${T[q]},${T[q + 1]},${T[q + 2]})`); } return `linear-gradient(90deg,${c})`; };
  if (capa === "humo") { L.innerHTML = `<b>Imagen de GOES-19</b>, <span id="leyd"></span><ul><li><i style="background:#8d9499"></i>Gris, alargado: humo</li><li><i style="background:#fff"></i>Blanco: nubes</li></ul>`; return; }
  L.innerHTML = capa === "fwi" ? `<b>Índice FWI del día</b>, <span id="leyd"></span><ul>${FWI.map(([c, n, r]) => `<li><i style="background:${c}"></i>${n}<em>${r}</em></li>`).join("")}</ul>`
    : `<b>${{temp:"Temperatura del aire (°C)", lluvia:"Lluvia del día (mm)", antes:"Lluvia de los 90 días antes (mm)"}[capa]}</b>, <span id="leyd"></span><i class="bc" style="background:${barra(capa)}"></i><span class="nu">${{temp:[2, 14, 25, 37], lluvia:[0, 10, 20, "30+"], antes:["50", 130, 215, "300+"]}[capa].map(v => `<b>${v}</b>`).join("")}</span>`; }
const fotoTxt = t => { const q = fotoDe(t); return !q ? "no hay foto de noche" : DIAS.get(q.f)?.im ? `${o.dia(o.fecha(t))}, ${reloj(q.min)}` : "cargando…"; };
const ventana = () => `${o.dia(new Date(o.dia0 - 90 * 864e5))} a ${o.dia(new Date(o.dia0 - 864e5))}`;
function pintar(t){   // se llama en cada refresco del reloj: redibuja solo si el dato cambió
  if (!capa) { tabla(t); return; } const d = $("#leyd"), f = o.fecha(t), x = capa === "humo" ? fotoTxt(t) : capa === "antes" ? ventana() : capa === "temp" ? o.cuando(t) : o.dia(f); if (d && d.textContent !== x) d.textContent = x;
  // con relieve, el suelo ya pintado se guarda: sin freeRtt la capa no cambiaría hasta mover el mapa
  const k = capa + forma + (mun?.n || "") + (capa === "humo" ? Math.floor(t / 4) + "|" + !!DIAS.get(f.toISOString().slice(0, 10))?.im : capa === "antes" ? "" : capa === "temp" ? Math.floor(t / 15) : indDia(t)) + (D.fwi?.im.complete || "");
  if (k !== ultK) { ultK = k; dibujar(t); m.terrain?.tileManager.freeRtt(); src.play(); m.once("render", () => src.pause()); m.triggerRepaint(); }
  tabla(t); }

// ---------- tabla y detalle ----------
const COL = {n:"Municipio", temp:"Ahora", max:"Máxima del día", dia:"Lluvia del día", dur:"Lluvia desde el 10 ago"};
function tabla(t){
  if (!D.mun) return; const k = Math.floor(t / 60) + orden + todos + (mun?.n || ""); if (k === ultT) return; ultT = k; const d = indDia(t);
  const F = D.mun.map(q => ({q, n:q.n, temp:tempMun(q, t), max:maxDia(q, t), dia:q.r?.dias[d] ?? null, dur:q.r ? q.r.dias.slice(0, d + 1).reduce((a, b) => a + b, 0) : null}));
  F.sort(orden === "n" ? (a, b) => a.n.localeCompare(b.n, "es") : (a, b) => (b[orden] ?? -1) - (a[orden] ?? -1) || a.n.localeCompare(b.n, "es"));
  const V = todos ? F : F.slice(0, 8), cols = D.lluvia ? ["n", "temp", "max", "dia", "dur"] : ["n", "temp", "max"];
  $("#cmT").innerHTML = `<tr>${cols.map(c => `<th${orden === c ? ` aria-sort="${c === "n" ? "ascending" : "descending"}"` : ""}><button type="button" data-ord="${c}">${COL[c]}${orden === c ? (c === "n" ? " ▴" : " ▾") : ""}</button></th>`).join("")}</tr>`
    + V.map(f => `<tr${f.q === mun ? ' class="sel"' : ""}><td><button type="button" class="enl" data-mun="${esc(f.n)}">${esc(f.n)}</button></td><td>${nf(f.temp)} °C</td><td>${nf(f.max)} °C</td>${D.lluvia ? `<td>${nf(f.dia)} mm</td><td>${nf(f.dur)} mm</td>` : ""}</tr>`).join("");
  $("#cmV").textContent = todos ? "Ver solo 8" : `Ver los ${F.length} municipios`; detalle(t); }
function detalle(t){
  const C = $("#cmD"); C.hidden = !mun; if (!mun) return; const r = mun.r, [a, b, k] = hora(t), hum = mez(media(mun, a, 1), media(mun, b, 1), k), s = serie(mun), W = 356, H = 132, x = h => 26 + h / (s.length - 1) * (W - 28), lo = Math.floor(Math.min(...s)) - 1, hi = Math.ceil(Math.max(...s)) + 1, y = v => 8 + (hi - v) / (hi - lo) * 62, mx = Math.max(10, ...(r?.dias || [])), yl = v => 122 - v / mx * 34;
  C.innerHTML = `<h3>${esc(mun.n)}</h3><div class="met"><div><b>${nf(tempMun(mun, t), 1)} °C</b>Temperatura</div><div><b>${nf(hum)} %</b>Humedad relativa</div>${r ? `<div><b>${nf(r.dias[indDia(t)], 1)} mm</b>Lluvia del día</div>` : ""}</div>
    <svg viewBox="0 0 ${W} ${H}" class="llu" role="img" aria-label="Temperatura por hora y lluvia por día en ${esc(mun.n)}"><path d="M26,${y(lo + 1)}H${W}M26,${y(hi - 1)}H${W}M26,122H${W}" stroke="#e3e7ec"/><text x="22" y="${y(hi - 1) + 4}" text-anchor="end" fill="#5b6574">${hi - 1}°</text><text x="22" y="${y(lo + 1) + 4}" text-anchor="end" fill="#5b6574">${lo + 1}°</text>
      <path d="M${s.map((v, h) => `${x(h).toFixed(1)},${y(v).toFixed(1)}`).join("L")}" fill="none" stroke="#d9480f" stroke-width="1.3"/>${r ? r.dias.map((v, i) => v > 0 ? `<rect x="${x(Math.max(0, i * 24 - o.desfase)).toFixed(1)}" y="${yl(v).toFixed(1)}" width="8" height="${(122 - yl(v)).toFixed(1)}" rx="1.5" fill="#2a78d6"><title>${o.dia(new Date(o.dia0 + i * 864e5))}: ${nf(v, 1)} mm</title></rect>` : "").join("") + `<text x="22" y="${yl(mx) + 6}" text-anchor="end" fill="#5b6574">${nf(mx)}</text>` : ""}<path d="M${x(clamp(t / 60, 0, s.length - 1)).toFixed(1)},4V122" stroke="#1d2430" stroke-width="1.3"/></svg>
    <div class="ley"><span><i style="background:#d9480f"></i>Temperatura, promedio del municipio</span>${r ? '<span><i style="background:#2a78d6;height:10px;width:8px;vertical-align:-1px"></i>Lluvia de cada día (mm)</span>' : ""}</div>
    ${r ? `<table><tr><th>Lluvia</th><th>2026</th><th>Normal 1991-2020</th></tr><tr><td>90 días antes del 10 de agosto</td><td>${nf(r.antes)} mm</td><td>${nf(r.antes_n)} mm</td></tr><tr><td>Del 10 de agosto al 11 de septiembre</td><td>${nf(r.dur)} mm</td><td>${nf(r.dur_n)} mm</td></tr></table><p class="hint">${r.secos === 0 ? "Ningún año entre 1991 y 2020 tuvo" : r.secos === 1 ? "Solo un año entre 1991 y 2020 tuvo" : `${r.secos} de los 30 años entre 1991 y 2020 tuvieron`} menos lluvia en esos 90 días.</p>` : ""}`; }
function elegir(n, volar){ mun = D.mun.find(q => q.n === n) || null; if (mun && volar) o.ver(mun.b); pintar(o.t()); }
const munEn = (x, y) => D.mun?.find(q => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && enPoli(x, y, q.p));

function formar(k){ forma = k; for (const x of $("#climaF").querySelectorAll("button")) { x.classList.toggle("on", x.dataset.forma === k); x.setAttribute("aria-pressed", x.dataset.forma === k); } pintar(o.t()); }

function iniciar(mapa){
  m = mapa; const S = $("#climaS"), ops = [["", "Ninguna"], D.temp && ["temp", "Temperatura"], D.lluvia && ["lluvia", "Lluvia"], D.fwi && ["fwi", "FWI"], D.antes && ["antes", "Lluvia 90 días antes"], D.humo && ["humo", "Humo"]].filter(Boolean); if (ops.length < 2) { S.hidden = true; return; } S.hidden = false;
  lienzo = document.createElement("canvas"); const L = matchMedia("(max-width:900px)").matches ? 700 : 1190; lienzo.width = L; lienzo.height = Math.round(L * 1.486); g = lienzo.getContext("2d");
  const seg = ops.map(([k, n]) => `<button type="button" data-clima="${k}" aria-pressed="${!k}"${k ? "" : ' class="on"'}>${n}</button>`).join(""); $("#climaB").innerHTML = seg;
  $("#climaH").innerHTML = [D.temp && "<b>Temperatura</b>: ERA5-Land, cada hora y cada 9 km.", D.lluvia && "<b>Lluvia</b>: CHIRPS, total de cada día, cada 5,5 km.", D.fwi && "<b>FWI</b>: índice meteorológico de peligro de incendio. Combina calor, sequedad, viento y falta de lluvia; indica la facilidad con que un fuego se inicia y se propaga ese día, no dónde hay uno. Lo calcula el ECMWF cada 8 km y lo publica GWIS (Copernicus).", D.humo && "<b>Humo</b>: imágenes del satélite GOES-19 (NOAA), cada 10 o 20 minutos, solo de día. Cada punto mide cerca de 1 km. Las zonas despejadas son transparentes. Mientras se ve el humo se ocultan el viento y las etiquetas de los incendios."].filter(Boolean).join(" ");
  S.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const q = b.dataset; if (q.clima != null) poner(q.clima); else if (q.forma) formar(q.forma); });
  if (D.mun) { $("#climaM").hidden = false; $("#climaM").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.ord) orden = b.dataset.ord; else if (b.dataset.mun) return elegir(b.dataset.mun, true); else if (b.id === "cmV") todos = !todos; tabla(o.t()); }); }
  tabla(o.t()); }
return {cargar, iniciar, pintar, poner, formar, ventana, elegir, en, mmEn, munEn, get capa(){ return capa; }, get porMun(){ return forma === "mun" && capa && capa !== "fwi" && capa !== "humo"; }, get tiene(){ return D; }};
})();
