// ▶ Simular propagación: where a fire would go in the next hours, over the 🔥 fire analysis (vientoterreno.js).
// It uses what that analysis already has for the place: WindNinja wind of each hour, temperature, humidity, clouds and rain
// (Open-Meteo), land cover (ESA WorldCover) and the relief (relieve.js: IGAC / GEM-15 / Copernicus). The arithmetic is fuego-modelo.js
// (Rothermel, Scott & Burgan, minimum travel time) in a Web Worker. Here: the panel, the player, the map in 2D and in 3D.
// Colours as in 🎬 Simulación: the ground by the hours since the fire arrived; no smoke, sparks or glow (Jack).
// Needs Leaflet, relieve.js and vientoterreno.js. Used by operativo.html (Planificación and Monitoreo de incendios).
"use strict";

window.FuegoSimula = (() => {
  const V = "1", BASE = document.currentScript?.src || location.href, ESC = 3;   // ESC: canvas pixels per cell
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"})[c]);
  const nf = (v, d = 0) => Number(v).toLocaleString("es-CO", {maximumFractionDigits:d, minimumFractionDigits:d});
  const haT = v => nf(v, v < 10 ? 1 : 0) + " ha";
  // cover of the analysis → fuel model at the start (Scott & Burgan 2005) and the ones that can be chosen
  const COMB = {Bosque:["TL6", ["TL2", "TL6", "TL9", "TU1", "TU5"]], Arbustal:["GS2", ["GS1", "GS2", "SH2", "SH5", "SH7"]], "Pastizal / potrero":["GR2", ["GR1", "GR2", "GR4", "GR7", "GS1"]],
    Cultivos:["GR1", ["", "GR1", "GR2", "GR4"]], Humedal:["", ["", "GR1", "GR2", "GR4"]], Manglar:["", ["", "TL6"]], "Musgo / líquenes":["GR1", ["", "GR1", "GR2"]]};
  const ARBOLES = {h:12, c:.5};   // tree height (m) and cover used to lower the wind inside the forest
  const PASTO = {seco:"Seco (amarillo)", semiseco:"Medio seco", semiverde:"Casi verde", verde:"Verde"};
  // flame length: what crews can do in front of it (NWCG, Hauling Chart)
  const LLAMA = [[1.2, "#f6c453", "Menos de 1,2 m", "permite ataque directo con herramienta manual"], [2.4, "#ee8434", "1,2 a 2,4 m", "demasiado intenso para herramienta manual; se necesitan máquinas, carrotanques o aeronaves"],
    [3.4, "#c9352b", "2,4 a 3,4 m", "difícil de controlar; el ataque directo es poco efectivo"], [Infinity, "#5d1130", "Más de 3,4 m", "no permite ataque directo"]];
  const EDAD = [[0, [247, 148, 40]], [2, [222, 92, 32]], [6, [176, 48, 28]], [12, [104, 24, 34]]];   // hours since the fire arrived

  let map, S = null;   // S: the open simulation

  // ---------- open / close ----------
  /* q: {R: result of the analysis, titulo, perim: [[[lat, lon]…]…] or null, onHora(i), onCerrar()} */
  function abrir(m, q){
    cerrar(); map = m; const R = q.R, g = R.grilla, n = R.cobfina?.n || 3, nx = g.nx * n, ny = g.ny * n;
    const kx = Math.cos((g.n + g.s) / 2 * Math.PI / 180);
    S = {q, R, g, n, nx, ny, dx:(g.e - g.w) / nx * 111320 * kx, dy:(g.n - g.s) / ny * 110574, puntos:[], lineas:[], usaPerim:!!q.perim?.length, desde:horaYa(R), dur:12, pasto:"semiseco", fv:100, giro:0,
      comb:Object.fromEntries(Object.entries(COMB).map(([k, v]) => [k, v[0]])), ver:"edad", min:0, play:false, vel:30, res:null, antes:null, modo:null, det:new Set(), capa:L.layerGroup().addTo(map), id:Math.random()};
    S.dem = alturas(S).then(z => { if (S) S.z = z; return z; });
    S.ctl = L.control({position:"topright"});
    S.ctl.onAdd = () => { const d = L.DomUtil.create("div", "vtpanel fspanel"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      d.addEventListener("click", clic); d.addEventListener("change", cambia); d.addEventListener("input", e => { const o = d.querySelector(`[data-de="${e.target.name}"]`); if (o) o.textContent = rotulo(e.target.name, +e.target.value); });
      d.addEventListener("toggle", e => { const k = e.target.dataset?.k; if (k && S) e.target.open ? S.det.add(k) : S.det.delete(k); }, true); return d; };
    S.focos = map.getContainer().querySelector(".firmsctl:not(.fmin)"); S.focos?.classList.add("fmin"); map.getContainer().classList.add("fsabierta");   // the hotspots panel would cover the fire
    S.ctl.addTo(map); marcas(); if (!S.usaPerim) modo("punto"); panel();
  }
  function cerrar(){
    if (!S) return; const q = S.q; modo(null); parar(); S.w?.terminate(); S.capa.remove(); S.ctl.remove(); S.bar?.remove(); map.getContainer().classList.remove("fson", "fsabierta"); S.focos?.classList.remove("fmin"); S.img?.remove(); tres?.quitar(); S = null; q.onCerrar?.();
  }
  const horaYa = R => { const a = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 13), i = R.horas.findIndex(h => h.t.slice(0, 13) >= a); return i < 0 ? 0 : i; };   // Colombia
  const chica = () => map.getSize().x <= 620;   // phone: the panel folds while the map is in use
  const max = () => (S.R.horas.length - S.desde) * 60;
  const dura = () => Math.min(S.dur * 60, max());

  // ---------- data for the model ----------
  // heights of the cells, from the tiles of relieve.js (zoom 13, ~19 m); if they do not arrive, the 100 m heights of the analysis
  async function alturas(s){
    const {nx, ny, g, R, n} = s, z = new Float32Array(nx * ny), Z = 13, N = 2 ** Z * 256, r = Math.PI / 180;
    try {
      const X = i => ((g.w + (i + .5) / nx * (g.e - g.w)) + 180) / 360 * N - .5, Y = j => { const q = Math.sin((g.n - (j + .5) / ny * (g.n - g.s)) * r); return (.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * N - .5; };
      const T = new Map(), P = []; for (let a = Math.floor(X(0)) >> 8; a <= (Math.floor(X(nx - 1)) + 1) >> 8; a++) for (let b = Math.floor(Y(0)) >> 8; b <= (Math.floor(Y(ny - 1)) + 1) >> 8; b++) P.push(Relieve.tile(Z, a, b).then(h => { if (!h) throw new Error("relieve"); T.set(a + "," + b, h); }));
      await Promise.all(P); const at = (x, y) => T.get((x >> 8) + "," + (y >> 8))[(y & 255) * 256 + (x & 255)];
      for (let j = 0; j < ny; j++) { const v = Y(j), y = Math.floor(v), fy = v - y; for (let i = 0; i < nx; i++) { const u = X(i), x = Math.floor(u), fx = u - x;
        z[j * nx + i] = (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy; } }
      s.demTxt = "relieve " + Relieve.corto().replace("Relieve: ", "");
    } catch { const C = (a, b) => R.elev[Math.max(0, Math.min(g.ny - 1, b)) * g.nx + Math.max(0, Math.min(g.nx - 1, a))];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const u = (i + .5) / n - .5, v = (j + .5) / n - .5, x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y;
        z[j * nx + i] = (C(x, y) * (1 - fx) + C(x + 1, y) * fx) * (1 - fy) + (C(x, y + 1) * (1 - fx) + C(x + 1, y + 1) * fx) * fy; }
      s.demTxt = "alturas del análisis (100 m)"; }
    return z;
  }
  // land cover by cell: the fine one (33 m) when the analysis has it, else the 100 m one
  function cobertura(s){
    const {R, nx, ny, n, g} = s; if (s.cob) return s.cob; const c = new Array(nx * ny);
    if (R.cobfina?.c) { let k = 0; for (const [, l, q] of R.cobfina.c.matchAll(/([a-z])(\d*)/g)) for (let e = +(q || 1); e--;) c[k++] = l; if (k !== nx * ny) R.cobfina = null; }
    if (!R.cobfina?.c) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) c[j * nx + i] = R.cob[Math.floor(j / n) * g.nx + Math.floor(i / n)];
    return s.cob = c;
  }
  const celda = (la, lo) => { const i = Math.floor((lo - S.g.w) / (S.g.e - S.g.w) * S.nx), j = Math.floor((S.g.n - la) / (S.g.n - S.g.s) * S.ny); return i < 0 || j < 0 || i >= S.nx || j >= S.ny ? -1 : j * S.nx + i; };
  const enAnillo = (la, lo, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > la) !== (r[j][0] > la) && lo < (r[j][1] - r[i][1]) * (la - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
  // cells a line goes over, without gaps at the corners (the fire does not slip through)
  function linea(ps, f){ for (let a = 1; a < ps.length; a++) { const P = ps[a - 1], Q = ps[a], m = Math.ceil(Math.max(Math.abs(P[1] - Q[1]) / (S.g.e - S.g.w) * S.nx, Math.abs(P[0] - Q[0]) / (S.g.n - S.g.s) * S.ny) * 8) + 1; let u = -1;
    for (let e = 0; e <= m; e++) { const k = celda(P[0] + (Q[0] - P[0]) * e / m, P[1] + (Q[1] - P[1]) * e / m); if (k < 0 || k === u) continue; f(k); const di = k % S.nx - u % S.nx, dj = Math.floor(k / S.nx) - Math.floor(u / S.nx); if (u >= 0 && Math.abs(di) === 1 && Math.abs(dj) === 1) f(u + di); u = k; } } }
  function entrada(){
    const {R, nx, ny, g} = S, cob = cobertura(S), mods = [null], por = {};
    for (const [l, [n]] of Object.entries(R.cob_leyenda)) { const c = S.comb[n]; if (c) { por[l] = mods.length; mods.push({cod:c, arb:n === "Bosque" || n === "Manglar" ? ARBOLES : null}); } }
    const comb = new Uint8Array(nx * ny); for (let k = 0; k < comb.length; k++) comb[k] = por[cob[k]] || 0;
    for (const l of S.lineas) linea(l, k => { comb[k] = 0; });
    const ini = new Set();
    if (S.usaPerim) for (const r of S.q.perim) {   // the edge burns; inside it already burned
      for (let j = 0; j < ny; j++) { const la = g.n - (j + .5) / ny * (g.n - g.s); for (let i = 0; i < nx; i++) if (enAnillo(la, g.w + (i + .5) / nx * (g.e - g.w), r)) ini.add(j * nx + i); }
      linea([...r, r[0]], k => ini.add(k)); }
    for (const p of S.puntos) { const k = celda(...p); if (k >= 0) ini.add(k); }
    const lista = [...ini].filter(k => comb[k]); S.ini0 = ini.size;
    // wind: from the arrows of the analysis (km/h, where it comes from) to u, v in m/s on a grid with the size of the whole area
    const f = R.flechas, W = {nx:f.nx, ny:f.ny}, C = (a, m) => Math.max(0, Math.min(m, a));
    const horas = R.horas.map(h => { const u = new Float32Array(f.nx * f.ny), v = new Float32Array(f.nx * f.ny);
      for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) { const lo = g.w + (i + .5) / f.nx * (g.e - g.w), la = g.n - (j + .5) / f.ny * (g.n - g.s), x = C((lo - f.w) / (f.e - f.w) * f.nx - .5, f.nx - 1.001), y = C((f.n - la) / (f.n - f.s) * f.ny - .5, f.ny - 1.001), a = Math.floor(x), b = Math.floor(y);
        for (const [p, q, w] of [[a, b, (1 - x + a) * (1 - y + b)], [a + 1, b, (x - a) * (1 - y + b)], [a, b + 1, (1 - x + a) * (y - b)], [a + 1, b + 1, (x - a) * (y - b)]]) { const k = q * f.nx + p, V = h.fv[k] / 3.6 * w, d = h.fd[k] * Math.PI / 180; u[j * f.nx + i] -= V * Math.sin(d); v[j * f.nx + i] -= V * Math.cos(d); } }
      return {ms:Date.parse(h.t + ":00-05:00"), temp:h.temp, hr:h.hr, nubes:h.nubes, lluvia:h.lluvia || 0, u, v}; });
    return {nx, ny, dx:S.dx, dy:S.dy, lat:R.lat, lon:R.lon, z:S.z, comb, modelos:mods, horas, w:W, desde:S.desde, hasta:dura(), ini:Uint32Array.from(lista), verdor:FuegoModelo.VERDOR[S.pasto], fv:S.fv / 100, giro:S.giro};
  }

  // ---------- run ----------
  async function correr(){
    if (S.calc) return; const s = S; if (!s.usaPerim && !s.puntos.length) return msg("Primero marque dónde está el fuego.", true);
    modo(null); parar(); s.calc = true; panel(); msg("Calculando…"); await s.dem; if (S !== s) return;
    try {
      const p = entrada(); if (!p.ini.length) throw new Error(s.ini0 ? "En ese lugar no hay vegetación que propague el fuego (agua, construcciones, suelo desnudo o una cobertura sin combustible)." : "El fuego quedó fuera del área calculada.");
      const r = await trabajar(p, a => { if (S === s) msg(`Calculando… ${Math.round(a * 100)} %`); }); if (S !== s) return;
      s.res = preparar(r, p); s.min = 0; s.calc = false; barra(); S.mini = chica(); capaImg(); panel(); encuadrar(); edificios(s.res); jugar();
    } catch (e) { if (S !== s) return; s.calc = false; panel(); msg(e.message, true); }
  }
  // the whole fire in sight, beside the panel (under it on a phone)
  function encuadrar(){
    const {res:r, g, nx, ny} = S; let a = nx, b = 0, c = ny, d = 0; for (const k of r.orden) { const i = k % nx, j = Math.floor(k / nx); if (i < a) a = i; if (i > b) b = i; if (j < c) c = j; if (j > d) d = j; }
    const X = i => g.w + i / nx * (g.e - g.w), Y = j => g.n - j / ny * (g.n - g.s), t = map.getSize(), el = S.ctl.getContainer(), lado = t.x > 620, alto = el.offsetTop + el.offsetHeight + 12;
    map.fitBounds([[Y(d + 1), X(a)], [Y(c), X(b + 1)]], {maxZoom:16, paddingTopLeft:[lado ? 60 : 30, lado ? 60 : Math.min(alto, t.y - 220)], paddingBottomRight:[lado ? el.offsetWidth + 30 : 30, 96]});
  }
  function trabajar(p, avance){ return new Promise((ok, ko) => { let w; S.w?.terminate();
    try { w = S.w = new Worker(new URL("fuego-modelo.js?v=" + V, BASE)); } catch { return ok(FuegoModelo.simular(p)); }
    w.onmessage = e => { if (e.data.avance != null) return avance(e.data.avance); w.terminate(); e.data.r ? ok(e.data.r) : ko(new Error(e.data.error)); };
    w.onerror = () => { w.terminate(); try { ok(FuegoModelo.simular(p)); } catch (x) { ko(x); } }; w.postMessage(p); }); }
  // totals by minute, colours and the edge of the fire at each hour
  function preparar(r, p){
    const {nx, ny} = S, ha = S.dx * S.dy / 1e4, N = nx * ny, orden = []; for (let k = 0; k < N; k++) if (isFinite(r.t[k])) orden.push(k); orden.sort((a, b) => r.t[a] - r.t[b]);
    let borde = false, ll = []; for (const k of orden) { const i = k % nx, j = Math.floor(k / nx); if (!i || !j || i === nx - 1 || j === ny - 1) borde = true; if (r.t[k] > 0) ll.push(r.llama[k]); } ll.sort((a, b) => a - b);
    const lim = []; for (let h = 60; h <= r.min; h += 60) lim.push([h, contorno(r.t, h)]);
    return {...r, orden, ha, ini:p.ini.length, borde, llama95:ll.length ? ll[Math.floor(ll.length * .95)] : 0, clases:LLAMA.map((c, i) => ll.filter(v => v < c[0] && v >= (LLAMA[i - 1]?.[0] ?? 0)).length / (ll.length || 1)), lim,
      desde:S.desde, dur:r.min, txt:`${S.pasto === "semiseco" ? "pasto medio seco" : "pasto " + PASTO[S.pasto].toLowerCase().replace(/ \(.*/, "")}${S.fv !== 100 ? `, viento ×${nf(S.fv / 100, 1)}` : ""}${S.giro ? `, viento girado ${S.giro}°` : ""}${S.lineas.length ? `, ${S.lineas.length} línea(s) de control` : ""}`};
  }
  const cuantas = (r, m) => { let a = 0, b = r.orden.length; while (a < b) { const q = (a + b) >> 1; if (r.t[r.orden[q]] <= m) a = q + 1; else b = q; } return a; };
  const area = (r, m) => cuantas(r, m) * r.ha;
  // edge of the area reached before minute m: segments in cells (marching squares between cell centres)
  function contorno(t, m){
    const {nx, ny} = S, o = [], at = (i, j) => i < 0 || j < 0 || i >= nx || j >= ny ? Infinity : t[j * nx + i], c = (a, b) => isFinite(a) && isFinite(b) && a !== b ? Math.min(.95, Math.max(.05, (m - a) / (b - a))) : .5;
    for (let j = -1; j < ny; j++) for (let i = -1; i < nx; i++) { const a = at(i, j), b = at(i + 1, j), d = at(i, j + 1), e = at(i + 1, j + 1), k = (a <= m) | (b <= m) << 1 | (e <= m) << 2 | (d <= m) << 3; if (!k || k === 15) continue;
      const x = i + .5, y = j + .5, A = [x + c(a, b), y], B = [x + 1, y + c(b, e)], C = [x + c(d, e), y + 1], D = [x, y + c(a, d)];
      const L1 = {1:[D, A], 2:[A, B], 3:[D, B], 4:[B, C], 5:[D, A, B, C], 6:[A, C], 7:[D, C], 8:[C, D], 9:[C, A], 10:[A, B, C, D], 11:[C, B], 12:[B, D], 13:[B, A], 14:[A, D]}[k]; for (let q = 0; q < L1.length; q++) o.push(L1[q][0], L1[q][1]); }
    return o; }

  // ---------- drawing (one canvas, the same in 2D and in 3D) ----------
  const color = h => { for (let i = 1; i < EDAD.length; i++) if (h <= EDAD[i][0]) { const [a, p] = EDAD[i - 1], [b, q] = EDAD[i], f = (h - a) / (b - a); return p.map((v, k) => v + (q[k] - v) * f); } return EDAD.at(-1)[1]; };
  const TINTA = Array.from({length:14 * 6}, (_, i) => color(i / 6)), LRGB = LLAMA.map(c => [1, 3, 5].map(k => parseInt(c[1].slice(k, k + 2), 16)));
  function capaImg(){
    const r = S.res; if (!S.cv) { S.cv = document.createElement("canvas"); S.cv.width = S.nx * ESC; S.cv.height = S.ny * ESC; S.chico = document.createElement("canvas"); S.chico.width = S.nx; S.chico.height = S.ny; }
    r.im = S.chico.getContext("2d").createImageData(S.nx, S.ny);
    if (!map.getPane("fuegosim")) { const p = map.createPane("fuegosim"); p.style.zIndex = 430; p.style.pointerEvents = "none"; }
    if (!S.img) S.img = L.svgOverlay(S.cv, [[S.g.s, S.g.w], [S.g.n, S.g.e]], {pane:"fuegosim", interactive:false}).addTo(map);
    pintar();
  }
  const trazo = (g, o) => { g.beginPath(); for (let i = 0; i < o.length; i += 4) { g.moveTo(o[i] * ESC, o[i + 1] * ESC); g.lineTo(o[i + 2] * ESC, o[i + 3] * ESC); } g.stroke(); };
  function pintar(){
    const r = S?.res; if (!r?.im) return; const m = S.min, d = r.im.data, n = cuantas(r, m); d.fill(0);
    for (let q = 0; q < n; q++) { const k = r.orden[q], t = r.t[k]; let c; if (S.ver === "llama") { if (!(t > 0)) c = [90, 90, 90]; else { let i = 0; while (r.llama[k] >= LLAMA[i][0]) i++; c = LRGB[i]; } } else c = TINTA[Math.min(TINTA.length - 1, Math.floor((m - t) / 10))];
      const i = k * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 178; }
    S.chico.getContext("2d").putImageData(r.im, 0, 0);
    const g = S.cv.getContext("2d"); g.clearRect(0, 0, S.cv.width, S.cv.height); g.imageSmoothingEnabled = true; g.drawImage(S.chico, 0, 0, S.cv.width, S.cv.height);
    g.lineCap = "round"; g.lineWidth = 1; g.strokeStyle = "rgba(255,240,215,.62)"; for (const [h, o] of r.lim) if (h < m) trazo(g, o);
    if (S.antes) { const o = contorno(S.antes.t, Math.min(m, S.antes.min)); g.lineWidth = 3; g.setLineDash([7, 6]); g.strokeStyle = "#0b3fa8"; trazo(g, o); g.setLineDash([]); }
    const f = contorno(r.t, m); g.lineWidth = 4.2; g.strokeStyle = "rgba(70,12,8,.85)"; trazo(g, f); g.lineWidth = 2; g.strokeStyle = "#ffd34d"; trazo(g, f);
    tres?.pintar(); cifras();
  }
  function marcas(){
    S.capa.clearLayers();
    if (S.usaPerim) for (const r of S.q.perim) L.polygon(r, {color:"#ffd34d", weight:3, fill:false, dashArray:"2 5", interactive:false}).addTo(S.capa);
    for (const p of S.puntos) L.circleMarker(p, {radius:7, color:"#3a0d06", weight:2.5, fillColor:"#ffd34d", fillOpacity:1, interactive:false}).addTo(S.capa);
    for (const l of [...S.lineas, ...(S.trazo ? [S.trazo] : [])]) { L.polyline(l, {color:"#fff", weight:7, interactive:false}).addTo(S.capa); L.polyline(l, {color:"#1d4ed8", weight:4, interactive:false}).addTo(S.capa); if (l.length === 1) L.circleMarker(l[0], {radius:5, color:"#1d4ed8", fillOpacity:1, interactive:false}).addTo(S.capa); }
  }

  // ---------- player ----------
  function barra(){
    if (!S.bar) { S.bar = L.DomUtil.create("div", "fsbar", map.getContainer()); map.getContainer().classList.add("fson"); L.DomEvent.disableClickPropagation(S.bar); L.DomEvent.disableScrollPropagation(S.bar); montarBarra(S.bar); }
    S.bar.querySelector("[name=t]").max = S.res.dur; }
  function montarBarra(b){
    b.innerHTML = `<button type="button" data-fs="play" aria-label="Reproducir o pausar">▶</button><div class="fsr"><div class="fstx"><b class="fshora"></b><span class="fsha"></span></div><input type="range" name="t" min="0" max="${S.res.dur}" step="1" value="0" aria-label="Minuto de la simulación"></div>`;
    b.querySelector("button").onclick = () => S.play ? parar() : jugar();
    b.querySelector("input").oninput = e => { const v = +e.target.value; parar(); S.min = v; pintar(); }; }
  const barras = () => [S.bar, tres?.bar].filter(Boolean);
  function jugar(){ if (!S?.res) return; if (S.min >= S.res.dur) S.min = 0; S.play = true; let a = performance.now(), u = 0; const s = S;
    const paso = t => { if (S !== s || !s.play) return; if (t - u > 60) { s.min = Math.min(s.res.dur, s.min + (t - a) / 1000 * s.vel); a = t; u = t; pintar(); if (s.min >= s.res.dur) return parar(); } requestAnimationFrame(paso); };
    requestAnimationFrame(t => { a = t; paso(t); }); cifras(); }
  function parar(){ if (S) { S.play = false; if (S.res) cifras(); } }
  function cifras(){
    const r = S.res, m = S.min, d = new Date(r.ms0 + m * 6e4 - 5 * 36e5), h = d.getUTCHours(), i = Math.min(S.R.horas.length - 1, r.desde + Math.floor(m / 60));
    const hora = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${String(h).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`, ed = r.edif ? r.edif.filter(t => t <= m).length : 0;
    for (const b of barras()) { b.querySelector("button").textContent = S.play ? "❚❚" : "▶"; b.querySelector(".fshora").textContent = `${hora} (+${Math.floor(m / 60)} h ${String(Math.floor(m % 60)).padStart(2, "0")})`;
      b.querySelector(".fsha").textContent = haT(area(r, m)) + (ed ? ` · ${nf(ed)} edificaciones` : ""); b.querySelector("input").value = m; }
    if (S.horaMapa !== i) { S.horaMapa = i; S.q.onHora?.(i); }
  }

  // ---------- buildings the fire would reach (footprints of 📊 Análisis: Google, Microsoft, OpenStreetMap) ----------
  async function edificios(r){
    const s = S, {g} = s, P = []; let fallo = false; const idx = await fetch("data/edif3d/alturas.json").then(q => q.json()).then(d => new Set(d.teselas || [])).catch(() => null);
    for (let i = Math.floor(g.s * 20); i <= Math.floor(g.n * 20); i++) for (let j = Math.floor(g.w * 20); j <= Math.floor(g.e * 20); j++) if (!idx || idx.has(`${i}_${j}`)) P.push(fetch(`data/analisis/edif/${i}_${j}.json`).then(q => { if (q.status === 404) return []; if (!q.ok) throw 0; return q.json().then(d => d.b.map(b => [(i * 50000 + b[0]) / 1e6, (j * 50000 + b[1]) / 1e6])); }).catch(() => { fallo = true; return []; }));
    const T = (await Promise.all(P)).flat(); if (S !== s || s.res !== r) return; if (fallo) { r.edifErr = true; return panel(); }
    // a footprint lies on "built-up" ground, which does not burn: it counts when the fire reaches its cell or one next to it (~33 m)
    r.edif = []; for (const [la, lo] of T) { const k = celda(la, lo); if (k < 0) continue; const x = k % s.nx, y = Math.floor(k / s.nx); let t = Infinity;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && y + b >= 0 && x + a < s.nx && y + b < s.ny) t = Math.min(t, r.t[(y + b) * s.nx + x + a]); if (isFinite(t)) r.edif.push(t); }
    r.edif.sort((a, b) => a - b); panel(); cifras();
  }

  // ---------- taps on the map ----------
  function modo(k){
    if (S.quita) { S.quita(); S.quita = null; } S.modo = k; if (S.trazo && k !== "linea") { if (S.trazo.length > 1) S.lineas.push(S.trazo); S.trazo = null; marcas(); }
    if (!k) return; const c = map.getContainer(); c.style.cursor = "crosshair"; if (k === "linea") S.trazo = [];
    // a transparent sheet takes the taps, so that no window of the layers below opens
    if (!map.getPane("fuegotoque")) map.createPane("fuegotoque").style.zIndex = 640;
    const caja = [[S.g.s, S.g.w], [S.g.n, S.g.e]], borde = L.rectangle(caja, {pane:"fuegotoque", color:"#ffd34d", weight:2, fill:false, interactive:false}).addTo(map), hoja = L.rectangle([[-80, -179], [80, 179]], {pane:"fuegotoque", stroke:false, fillOpacity:0, fill:true, bubblingMouseEvents:false}).addTo(map);
    hoja.on("click", e => { L.DomEvent.stop(e); const p = [e.latlng.lat, e.latlng.lng]; if (celda(...p) < 0) return msg("Ese punto está fuera del área calculada (recuadro amarillo).", true); if (S.modo === "punto") { S.puntos.push(p); if (chica()) modo(null); } else S.trazo.push(p); marcas(); panel(); });
    S.quita = () => { hoja.remove(); borde.remove(); c.style.cursor = ""; };
  }

  // ---------- panel ----------
  const rotulo = (n, v) => n === "fv" ? `×${nf(v / 100, 1)}` : v ? `${v > 0 ? "+" : ""}${v}°` : "sin girar";
  function msg(t, mal){ const m = S?.ctl.getContainer().querySelector(".vtmsg"); if (m) { m.textContent = t; m.classList.toggle("bad", !!mal); } }
  function clic(e){
    const b = e.target.closest("button[data-fs]"); if (!b) return; const a = b.dataset.fs;
    if (a === "x") return cerrar();
    if (a === "punto") { modo(S.modo === "punto" ? null : "punto"); return panel(); }
    if (a === "perim") { S.usaPerim = !S.usaPerim; marcas(); return panel(); }
    if (a === "borra") { S.puntos = []; marcas(); return panel(); }
    if (a === "linea") { modo(S.modo === "linea" ? null : "linea"); return panel(); }
    if (a === "borral") { modo(null); S.lineas = []; marcas(); return panel(); }
    if (a === "ya") return correr();
    if (a === "guarda") { S.antes = S.res; panel(); return pintar(); }
    if (a === "suelta") { S.antes = null; panel(); return pintar(); }
    if (a === "ver") { S.ver = b.dataset.v; panel(); return pintar(); }
    if (a === "min") { S.mini = !S.mini; return panel(); }
  }
  function cambia(e){ const {name:n, value:v, dataset:d} = e.target; if (n === "comb") S.comb[d.c] = v; else if (["desde", "dur", "fv", "giro", "vel"].includes(n)) S[n] = +v; else if (n === "pasto") S.pasto = v; if (n !== "vel") panel(); }
  function panel(){
    const el = S.ctl.getContainer(), R = S.R, r = S.res, s = (a, b, t) => `<option value="${a}"${String(a) === String(b) ? " selected" : ""}>${t}</option>`, bt = (a, t, on, x = "") => `<button type="button" class="btn sm${on ? " red redbtn" : ""}" data-fs="${a}"${x}>${t}</button>`;
    const hT = h => { const [d, x] = h.t.split("T"); return `${d.slice(8)}/${d.slice(5, 7)} ${x}`; }, det = (k, t, h) => `<details data-k="${k}"${S.det.has(k) ? " open" : ""}><summary>${t}</summary>${h}</details>`;
    const cobs = [...new Set(Object.values(R.cob_leyenda).map(v => v[0]))].filter(n => COMB[n] && Object.entries(R.cob_leyenda).some(([l, v]) => v[0] === n && R.cob.includes(l)));
    const viejo = Date.now() - 5 * 3600e3 > Date.parse(R.horas.at(-1).t + ":00Z"), sc = el.scrollTop; el.classList.toggle("min", !!S.mini);
    let res = ""; if (r) {
      const hs = [1, 3, 6, 12].filter(h => h * 60 <= r.dur), F = LLAMA.findIndex(c => r.llama95 < c[0]);
      res = `<div class="fsres"><b>Sin labores de control</b> <span class="sub">(${esc(r.txt)})</span>
        <table><tr><th></th>${hs.map(h => `<th>${h} h</th>`).join("")}</tr><tr><td>Área</td>${hs.map(h => `<td>${haT(area(r, h * 60))}</td>`).join("")}</tr>
        ${S.antes && S.antes !== r ? `<tr class="fsa"><td>Anterior</td>${hs.map(h => `<td>${h * 60 <= S.antes.dur ? haT(area(S.antes, h * 60)) : "—"}</td>`).join("")}</tr>` : ""}
        <tr><td>Edificaciones</td>${hs.map(h => `<td>${r.edif ? nf(r.edif.filter(t => t <= h * 60).length) : r.edifErr ? "sin dato" : "…"}</td>`).join("")}</tr></table>
        ${r.orden.length <= r.ini ? `<div>Con esta humedad el fuego no avanza.</div>` : `<div>Llama de hasta <b>${nf(r.llama95, 1)} m</b> en casi toda el área: ${LLAMA[F][3]}.</div>`}
        ${r.borde ? `<div class="bad">El fuego llega al borde del área calculada: el tamaño real sería mayor. Solicite el análisis con un área más grande.</div>` : ""}
        ${S.antes === r ? `<div class="sub">Guardado. Cambie las condiciones y vuelva a simular: este resultado quedará en línea azul punteada.</div>` : ""}
        <div class="vtbtns">${S.antes ? bt("suelta", "Quitar comparación") : bt("guarda", "📌 Guardar para comparar")}</div>
        <div class="vtbtns"><span class="sub">Colores:</span>${bt("ver", "Horas", S.ver === "edad", ' data-v="edad"')}${bt("ver", "Llama", S.ver === "llama", ' data-v="llama"')}
          <label class="sub">Velocidad <select name="vel">${[[10, "lenta"], [30, "normal"], [90, "rápida"]].map(([v, t]) => s(v, S.vel, t)).join("")}</select></label></div>
        <div class="vtleg">${S.ver === "llama" ? LLAMA.map((c, i) => `<span><i style="background:${c[1]}"></i>${c[2]} (${nf(r.clases[i] * 100)} %)</span>`).join("") : `<span><i style="background:#ffd34d"></i>Borde del fuego</span>${[[0, "recién llegó"], [2, "2 h"], [6, "6 h"], [12, "12 h"]].map(([h, t]) => `<span><i style="background:rgb(${color(h).map(Math.round)})"></i>${t}</span>`).join("")}<span>Líneas claras: cada hora</span>`}</div></div>`; }
    if (S.modo && chica()) { el.classList.remove("min"); el.innerHTML = `<div class="sub">${S.modo === "punto" ? "Toque el mapa donde empieza o arde el fuego." : "Toque el mapa punto por punto para trazar la línea."}</div><div class="vtbtns">${bt(S.modo, "✓ Listo", true)}</div><div class="vtmsg sub" role="status"></div>`; return; }
    el.innerHTML = `<div class="vthd"><b>▶ Simular propagación</b><span><button type="button" class="vtx" data-fs="min" aria-label="${S.mini ? "Mostrar más" : "Mostrar menos"}">${S.mini ? "▴" : "▾"}</button> <button type="button" class="vtcerrar" data-fs="x">✕ Cerrar</button></span></div>
      <div class="fscue">${viejo ? `<div class="vtest">⚠️ El análisis es de ${esc(hT(R.horas[0]))}: vuelva a calcularlo para usar el pronóstico actual.</div>` : ""}
      ${res}
      <div class="fsp"><b>1. ¿Dónde está el fuego?</b><div class="vtbtns">${S.q.perim?.length ? bt("perim", "⬠ Perímetro del incendio", S.usaPerim) : ""}${bt("punto", S.modo === "punto" ? "✓ Listo" : "📍 Tocar en el mapa", S.modo === "punto")}${S.puntos.length ? bt("borra", "🗑️ Borrar puntos") : ""}</div>
        <div class="sub">${S.modo === "punto" ? "Toque el mapa, dentro del recuadro amarillo, donde empieza o arde el fuego." : [S.usaPerim ? "el borde del perímetro" : "", S.puntos.length ? `${S.puntos.length} punto(s)` : ""].filter(Boolean).join(" y ") || "Aún no hay fuego marcado."}</div></div>
      <div class="fsp"><b>2. Condiciones</b><div class="fsg"><label>Empieza <select name="desde">${R.horas.map((h, i) => i < R.horas.length - 1 || !i ? s(i, S.desde, hT(h)) : "").join("")}</select></label>
        <label>Duración <select name="dur">${[3, 6, 12].map(h => s(h, S.dur, `${h} h`)).join("")}</select></label>
        <label>Pasto <select name="pasto">${Object.entries(PASTO).map(([k, t]) => s(k, S.pasto, t)).join("")}</select></label></div>
        <div class="sub">Verifique el estado del pasto en el sitio: es lo que más influye en el resultado. Llovieron ${nf(R.lluvia7, 1)} mm en 7 días; ${R.sin_lluvia} día(s) sin llover.${dura() < S.dur * 60 ? ` El pronóstico alcanza para ${Math.floor(dura() / 60)} h.` : ""}</div></div>
      ${det("w", "¿Y si cambia el viento?", `<label class="fsl">Fuerza <b data-de="fv">${rotulo("fv", S.fv)}</b><input type="range" name="fv" min="50" max="250" step="10" value="${S.fv}"></label><label class="fsl">Dirección <b data-de="giro">${rotulo("giro", S.giro)}</b><input type="range" name="giro" min="-90" max="90" step="15" value="${S.giro}"></label>`)}
      ${det("l", `🚧 Líneas de control${S.lineas.length ? ` (${S.lineas.length})` : ""}`, `<div class="vtbtns">${bt("linea", S.modo === "linea" ? "✓ Terminar línea" : "✏️ Dibujar línea", S.modo === "linea")}${S.lineas.length ? bt("borral", "🗑️ Borrar líneas") : ""}</div><div class="sub">El fuego no la cruza. Sirve también para ríos, quebradas y vías angostas, que el mapa de cobertura no incluye.</div>`)}
      ${det("c", "🌿 Combustible de cada cobertura", `<div class="fsc">${cobs.map(n => `<label>${esc(n)} <select name="comb" data-c="${esc(n)}">${COMB[n][1].map(c => s(c, S.comb[n], c ? `${c} · ${FuegoModelo.MOD[c][0]}` : "No propaga")).join("")}</select></label>`).join("")}</div>`)}
      <div class="vtbtns"><button type="button" class="btn red redbtn fsya" data-fs="ya"${S.calc ? " disabled" : ""}>${S.calc ? "Calculando…" : r ? "↻ Simular otra vez" : "▶ Simular"}</button></div>
      <div class="vtmsg sub" role="status"></div>
      ${det("f", "Confiabilidad y fuentes", `<div class="sub">
        <p><b>Es una orientación, no un pronóstico oficial.</b> No reemplaza la evaluación en campo ni debe usarse para decidir una evacuación. En ${PRUEBA.n} tramos de 12 h de incendios reales del Tolima (Natagaima 2024 y agosto-septiembre de 2026) la mitad de las veces calculó más de ${nf(PRUEBA.veces, 1)} veces el área que se quemó, y ${PRUEBA.x2} de cada 100 quedaron entre la mitad y el doble. Suele sobrestimar, en parte porque esos incendios sí se combatieron. Los combustibles de partida se eligieron con base en esos mismos incendios.</p>
        <p><b>No incluye:</b> pavesas transportadas por el viento, fuego de copas, el viento que crea el propio incendio ni el trabajo de los bomberos.</p>
        <p><b>Modelos:</b> Rothermel (1972) con la guía de Andrews (2018, RMRS-GTR-371); combustibles de Scott y Burgan (2005); viento a la altura de la llama de Andrews (2012); elipse de Anderson (1983); tiempo mínimo de viaje de Finney (2002); humedad del combustible muerto de Simard (1968) y NFDRS; llama de Byram (1959) e interpretación del NWCG.</p>
        <p><b>Datos:</b> viento WindNinja, tiempo de Open-Meteo y cobertura ESA WorldCover 2021${R.cobfina ? " (33 m)" : " (100 m; vuelva a calcular el análisis para usarla a 33 m)"} del análisis; ${esc(S.demTxt || "relieve")}; edificaciones de Google, Microsoft y OpenStreetMap.</p></div>`)}</div>`;
    el.style.maxHeight = Math.max(200, map.getSize().y - el.offsetTop - (S.res ? 86 : 30)) + "px"; el.scrollTop = sc;
  }
  const PRUEBA = {n:68, veces:2, x2:40};   // tools/fuego_prueba.mjs, with the fuels and grass of the start

  // ---------- 3D (edif3d.js): the same canvas on the relief and a second player ----------
  let tres = null;
  function ml(m, cont){
    tres?.quitar(); if (!S?.res) return; const g = S.g, id = "fuegosim", b = document.createElement("div"); b.className = "fsbar"; cont.appendChild(b); montarBarra(b);
    const poner = () => { if (!S?.cv || m.getSource(id)) return; m.addSource(id, {type:"canvas", canvas:S.cv, animate:false, coordinates:[[g.w, g.n], [g.e, g.n], [g.e, g.s], [g.w, g.s]]});
      m.addLayer({id, type:"raster", source:id, paint:{"raster-fade-duration":0, "raster-opacity":.92}}, m.getLayer("edif") ? "edif" : undefined); };
    tres = {bar:b, poner, pintar(){ poner(); const s = m.getSource(id); if (!s) return; m.terrain?.tileManager?.freeRtt?.(); s.play(); m.once("render", () => s.pause()); m.triggerRepaint(); },
      quitar(){ b.remove(); try { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); } catch {} tres = null; }};
    if (m.isStyleLoaded()) pintar(); else m.once("idle", () => { if (tres && S) pintar(); }); cifras();
  }
  // line for the legend of the 3D view and of the image
  const leyenda = () => S?.res ? [{sym:`<svg xmlns="http://www.w3.org/2000/svg" width="30" height="22" viewBox="0 0 30 22">${(S.ver === "llama" ? LLAMA.map(c => c[1]) : [0, 2, 6, 12].map(h => `rgb(${color(h).map(Math.round)})`)).map((c, i) => `<rect x="${(i >> 1) * 15}" y="${(i & 1) * 11}" width="15" height="11" fill="${c}"/>`).join("")}</svg>`,
    n:"Simulación de propagación, sin labores de control (Rothermel, orientativa): " + (S.ver === "llama" ? "largo de la llama, " + LLAMA.map(c => c[2]).join(", ") : "horas desde que llega el fuego, de 0 (naranja) a 12 (vino)")}] : [];

  return {abrir, cerrar, abierto:() => !!S, hay:() => !!S?.res, ml, soltar3D:() => tres?.quitar(), leyenda, _s:() => S};
})();
