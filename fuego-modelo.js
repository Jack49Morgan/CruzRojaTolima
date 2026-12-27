// 🔥 Fire spread model of «Simular propagación» (fuego-simula.js). Pure arithmetic: no map, no network. It runs in a Web Worker,
// in the page or in Node (tools/fuego_prueba.mjs compares it with Pyretechnics and with real fires of Tolima).
// Every piece is a published model, none is ours:
//   · surface fire: Rothermel (1972) with Albini's (1976) changes, as written in Andrews (2018), RMRS-GTR-371;
//   · fuels: 40 standard models of Scott & Burgan (2005), RMRS-GTR-153, with the transfer of cured grass to dead fuel;
//   · wind from 10 m to the flame: ÷1.15 to 20 ft, then Andrews (2012), RMRS-GTR-266, open or under trees;
//   · shape of the fire: ellipse of Anderson (1983) / Alexander (1985), wind and slope added as vectors (Finney 1998, FARSITE);
//   · growth: minimum travel time (Finney 2002), with the wind and moisture of each hour;
//   · dead fuel moisture: equilibrium of Simard (1968), heating by the sun and wet fuel in rain as in NFDRS (Bradshaw et al. 1984),
//     1 h time lag;
//   · flame: Byram (1959).
// It does not have crown fire, embers carried by the wind (spotting) nor the work of the firefighters.
"use strict";
(function(raiz){
  // number: [name, depth ft, extinction %, heat Btu/lb ÷1000, loads lb/ft² (1 h, 10 h, 100 h, herb, woody), SAV 1/ft (1 h, herb, woody), dynamic]
  const MOD = {
    GR1:["Pasto corto y ralo", .4, 15, 8, .0046, 0, 0, .0138, 0, 2200, 2000, 0, 1],
    GR2:["Pasto bajo, clima seco", 1, 15, 8, .0046, 0, 0, .0459, 0, 2000, 1800, 0, 1],
    GR4:["Pasto medio, clima seco", 2, 15, 8, .0115, 0, 0, .0872, 0, 2000, 1800, 0, 1],
    GR7:["Pasto alto, clima seco", 3, 15, 8, .0459, 0, 0, .2479, 0, 2000, 1800, 0, 1],
    GS1:["Pasto con arbustos, carga baja", .9, 15, 8, .0092, 0, 0, .0230, .0298, 2000, 1800, 1800, 1],
    GS2:["Pasto con arbustos, carga media", 1.5, 15, 8, .0230, .0230, 0, .0275, .0459, 2000, 1800, 1800, 1],
    SH2:["Arbustos, carga media", 1, 15, 8, .0620, .1102, .0344, 0, .1768, 2000, 0, 1600, 0],
    SH5:["Arbustos altos y densos", 6, 15, 8, .1653, .0964, 0, 0, .1331, 750, 0, 1600, 0],
    SH7:["Arbustos muy cargados", 6, 15, 8, .1607, .2433, .1010, 0, .1561, 750, 0, 1600, 0],
    TU1:["Bosque con pasto y arbustos", .6, 20, 8, .0092, .0413, .0689, .0092, .0413, 2000, 1800, 1600, 1],
    TU5:["Bosque con sotobosque denso", 1, 25, 8, .1837, .1837, .1377, 0, .1377, 1500, 0, 750, 0],
    TL2:["Hojarasca, carga baja", .2, 25, 8, .0643, .1056, .1010, 0, 0, 2000, 0, 0, 0],
    TL6:["Hojarasca, carga media", .3, 25, 8, .1102, .0551, .0551, 0, 0, 2000, 0, 0, 0],
    TL9:["Hojarasca, carga muy alta", .6, 35, 8, .3053, .1515, .1905, 0, 0, 1800, 0, 0, 0]};
  // live fuel scenarios of Scott & Burgan (2005): herb % and woody %
  const VERDOR = {seco:[30, 60], semiseco:[60, 90], semiverde:[90, 120], verde:[120, 150]};
  const PIE = .3048, KW = 3.46414;   // ft → m; Btu/ft/s → kW/m

  // ---------- Rothermel for one fuel and one set of moistures (fractions) ----------
  function rothermel(cod, m1, m10, m100, mh, mw){
    const [, depth, mx, heat, w1, w10, w100, wh, ww, s1, sh, sw, din] = MOD[cod], h = heat * 1000;
    // dynamic models: grass below 120 % passes to dead, all of it at 30 %
    const cur = din && wh > 0 ? Math.min(1, Math.max(0, (1.2 - mh) / .9)) : 0;
    const F = [{w:w1, s:s1, m:m1, d:1}, {w:w10, s:109, m:m10, d:1}, {w:w100, s:30, m:m100, d:1}, {w:wh * cur, s:sh, m:m1, d:1}, {w:wh * (1 - cur), s:sh, m:mh, d:0}, {w:ww, s:sw, m:mw, d:0}].filter(q => q.w > 0 && q.s > 0);
    const RHO = 32, ST = .0555, SE = .010;
    const At = [0, 0]; for (const q of F) { q.a = q.w * q.s / RHO; At[q.d] += q.a; }
    const T = At[0] + At[1]; if (!(T > 0)) return null;
    const f = [At[0] / T, At[1] / T]; for (const q of F) q.f = At[q.d] ? q.a / At[q.d] : 0;
    // net load by size class (Albini 1976)
    const cl = s => s >= 1200 ? 1 : s >= 192 ? 2 : s >= 96 ? 3 : s >= 48 ? 4 : s >= 16 ? 5 : 6;
    for (const q of F) q.g = F.filter(r => r.d === q.d && cl(r.s) === cl(q.s)).reduce((a, r) => a + r.f, 0);
    const wn = [0, 0], sg = [0, 0], mf = [0, 0]; for (const q of F) { wn[q.d] += q.g * q.w * (1 - ST); sg[q.d] += q.f * q.s; mf[q.d] += q.f * q.m; }
    const sig = f[0] * sg[0] + f[1] * sg[1], wt = F.reduce((a, q) => a + q.w, 0), rb = wt / depth, beta = rb / RHO, bop = 3.348 * sig ** -.8189;
    // moisture of extinction of the live fuel
    let md = 0, dd = 0, lv = 0; for (const q of F) { if (q.d) { const e = q.w * Math.exp(-138 / q.s); dd += e; md += e * q.m; } else lv += q.w * Math.exp(-500 / q.s); }
    const Mx = mx / 100, mxl = lv > 0 ? Math.max(Mx, 2.9 * dd / lv * (1 - (dd ? md / dd : 0) / Mx) - .226) : 0;
    const am = (m, x) => { if (!(x > 0)) return 0; const r = Math.min(1, m / x); return Math.max(0, 1 - 2.59 * r + 5.11 * r * r - 3.52 * r ** 3); }, as = .174 * SE ** -.19;
    const A = 133 * sig ** -.7913, s15 = sig ** 1.5, c = beta / bop, gam = s15 / (495 + .0594 * s15) * c ** A * Math.exp(A * (1 - c));
    const Ir = gam * h * as * (wn[1] * am(mf[1], Mx) + wn[0] * am(mf[0], mxl));
    const xi = Math.exp((.792 + .681 * Math.sqrt(sig)) * (beta + .1)) / (192 + .2595 * sig);
    let sink = 0; for (const q of F) sink += f[q.d] * q.f * Math.exp(-138 / q.s) * (250 + 1116 * q.m); sink *= rb;
    const B = .02526 * sig ** .54, C = 7.47 * Math.exp(-.133 * sig ** .55), E = .715 * Math.exp(-3.59e-4 * sig);
    const R0 = Ir * xi / sink;
    return {R0:R0 * PIE,                         // m/min without wind or slope
      Ha:Ir * 384 / sig / 60 * KW / PIE,         // kW/m of fireline per m/min of spread
      kw:C * c ** -E, B, ks:5.275 * beta ** -.3, // φw = kw·U^B (U ft/min), φs = ks·tan²
      Umax:96.8 * Math.cbrt(Ir)};                // ft/min, limit of Andrews et al. (2013)
  }
  // wind at mid-flame height ÷ wind at 10 m
  function ajusteViento(cod, arb){   // arb: {h: tree height m, c: cover 0–1} or null
    const H = MOD[cod][1], L = x => Math.log((20 + .36 * x) / (.13 * x));
    if (arb && arb.c / 3 >= .05 && arb.h >= 1.83) { const h = arb.h / PIE; return .555 / (Math.sqrt(arb.c / 3 * h) * L(h)) / 1.15; }
    return 1.83 / L(H) / 1.15;
  }
  // equilibrium moisture (%), Simard 1968; T °C, H %
  function equilibrio(T, H){ const t = T * 1.8 + 32; H = Math.min(100, Math.max(0, H));
    return H < 10 ? .03229 + .281073 * H - .000578 * H * t : H < 50 ? 2.22749 + .160107 * H - .01478 * t : 21.0606 + .005565 * H * H - .00035 * H * t - .483199 * H; }
  // sun over a horizontal place: {el, az} rad
  function sol(ms, lat, lon){ const d = new Date(ms), r = Math.PI / 180, n = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, B = 2 * Math.PI * (n - 81) / 364;
    const dec = 23.44 * r * Math.sin(2 * Math.PI * (n - 80.5) / 365.25), eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const h = ((d.getUTCHours() + d.getUTCMinutes() / 60 + eq / 60 + lon / 15) - 12) * 15 * r, la = lat * r;
    const s = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h);
    return {el:Math.asin(s), az:Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) + Math.PI}; }
  // wind + slope → {R m/min, x, y unit vector of the fastest direction, e eccentricity}; U ft/min
  function cabeza(c, U, wx, wy, tan, sx, sy, o){
    const pw = U > 0 ? c.kw * U ** c.B : 0, ps = c.ks * tan * tan, x = pw * wx + ps * sx, y = pw * wy + ps * sy; let p = Math.hypot(x, y);
    let Ue = p > 0 ? (p / c.kw) ** (1 / c.B) : 0; if (Ue > c.Umax) { Ue = c.Umax; const q = c.kw * Ue ** c.B; o.x = x / p; o.y = y / p; p = q; }
    else if (p > 0) { o.x = x / p; o.y = y / p; } else { o.x = 0; o.y = 1; }
    const v = Ue * .0113636, lb = Math.min(8, Math.max(1, .936 * Math.exp(.1147 * v) + .461 * Math.exp(-.0692 * v) - .397));
    o.R = c.R0 * (1 + p); o.e = Math.sqrt(lb * lb - 1) / lb; return o;
  }

  // directions the fire can take from a cell (every coprime pair up to 4 cells away: 48)
  const DIR = []; { const mcd = (a, b) => b ? mcd(b, a % b) : a; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if ((a || b) && mcd(Math.abs(a), Math.abs(b)) === 1) DIR.push([a, b]); }

  /* p: {nx, ny, dx, dy (m), lat, lon, z: Float32Array heights (row 0 = north), comb: Uint8Array index in p.modelos (0 = does not burn),
     modelos: [null, {cod, arb}…], horas: [{ms, temp, hr, nubes, lluvia mm, u, v: Float32Array m/s at 10 m where it blows to}], w: {nx, ny} grid of u and v,
     desde: first hour, hasta: minutes to simulate, ini: Uint32Array cells burning at the start, iniMin: their minutes (optional),
     verdor: [herb %, woody %], fv: ×wind, giro: degrees added to the wind}
     → {t: minutes of arrival (Infinity = not reached), llama: flame length m, R: spread m/min, celdas} */
  function simular(p, avance){
    const {nx, ny, dx, dy, z, comb, horas, w} = p, N = nx * ny, NH = horas.length, h0 = p.desde || 0, T = Math.min(p.hasta || 1e9, (NH - h0) * 60);
    const ms0 = horas[h0].ms, fv = p.fv ?? 1, gi = (p.giro || 0) * Math.PI / 180, cg = Math.cos(gi), sg = Math.sin(gi), mh = p.verdor[0] / 100, mw = p.verdor[1] / 100;
    // slope of each cell (Horn), uphill vector
    const gx = new Float32Array(N), gy = new Float32Array(N);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = Math.max(0, i - 1), b = Math.min(nx - 1, i + 1), c = Math.max(0, j - 1), d = Math.min(ny - 1, j + 1), Z = (x, y) => z[y * nx + x];
      gx[j * nx + i] = (Z(b, c) + 2 * Z(b, j) + Z(b, d) - Z(a, c) - 2 * Z(a, j) - Z(a, d)) / (4 * Math.max(1, b - a) * dx);
      gy[j * nx + i] = (Z(a, c) + 2 * Z(i, c) + Z(b, c) - Z(a, d) - 2 * Z(i, d) - Z(b, d)) / (4 * Math.max(1, d - c) * dy); }
    // table of each fuel by moisture of the 1 h fuel, 1 to 40 % every 0.5; 10 h = +1.5 and 100 h = +3 points (NWCG PMS 437)
    const TAB = p.modelos.map(q => q && {aj:ajusteViento(q.cod, q.arb), sombra:!!q.arb, f:Array.from({length:79}, (_, k) => { const m = 1 + k / 2; return rothermel(q.cod, m / 100, (m + 1.5) / 100, (m + 3) / 100, mh, mw); })});
    const S = horas.map(h => sol(h.ms + 18e5, p.lat, p.lon));
    // moisture of the 1 h dead fuel by hour and cell
    const M = [], calor = c => c < 10 ? [13.9, .75] : c < 50 ? [10.6, .83] : c < 90 ? [6.7, .92] : [2.8, 1];
    const objetivo = (h, k, sombra) => { const H = horas[h]; if ((H.lluvia || 0) >= .25) return 35; let q = 0; const s = S[h];
      if (!sombra && s.el > 0) { const n = 1 / Math.sqrt(1 + gx[k] * gx[k] + gy[k] * gy[k]), c = Math.cos(s.el); q = Math.max(0, Math.min(1, n * (Math.sin(s.el) - c * Math.sin(s.az) * gx[k] - c * Math.cos(s.az) * gy[k]))); }
      const [dt, fh] = calor(H.nubes ?? 50); return Math.max(1.5, 1.03 * equilibrio(H.temp + dt * q, H.hr * (1 - (1 - fh) * q))); };
    function humedad(h, k){ let a = M[h] ||= new Float32Array(N); if (a[k]) return a[k]; const sombra = TAB[comb[k]].sombra, o = objetivo(h, k, sombra);
      return a[k] = h > 0 ? o + (humedad(h - 1, k) - o) * .3679 : o; }
    // behaviour of the head by hour and cell, worked out only where the fire gets to
    const Rm = [], X = [], Y = [], Ec = [], o = {};
    const cond = (h, k) => { if (!Rm[h]) { Rm[h] = new Float32Array(N).fill(-1); X[h] = new Float32Array(N); Y[h] = new Float32Array(N); Ec[h] = new Float32Array(N); }
      if (Rm[h][k] >= 0) return Rm[h][k]; const t = TAB[comb[k]], c = t.f[Math.max(0, Math.min(78, Math.round((humedad(h, k) - 1) * 2)))];
      if (!c || !(c.R0 > 0)) return Rm[h][k] = 0;
      const H = horas[h], i = k % nx, j = (k - i) / nx, a = Math.max(0, Math.min(w.nx - 1.001, (i + .5) / nx * w.nx - .5)), b = Math.max(0, Math.min(w.ny - 1.001, (j + .5) / ny * w.ny - .5)), i0 = Math.floor(a), j0 = Math.floor(b), fa = a - i0, fb = b - j0, q = j0 * w.nx + i0;
      const bi = A => (A[q] * (1 - fa) + A[q + 1] * fa) * (1 - fb) + (A[q + w.nx] * (1 - fa) + A[q + w.nx + 1] * fa) * fb;
      const u0 = bi(H.u) * fv, v0 = bi(H.v) * fv, u = u0 * cg + v0 * sg, v = v0 * cg - u0 * sg, V = Math.hypot(u, v), g = Math.hypot(gx[k], gy[k]);
      cabeza(c, V * 196.85 * t.aj, V ? u / V : 0, V ? v / V : 0, g, g ? gx[k] / g : 0, g ? gy[k] / g : 0, o);
      X[h][k] = o.x; Y[h][k] = o.y; Ec[h][k] = o.e; return Rm[h][k] = o.R; };
    const haDe = (h, k) => TAB[comb[k]].f[Math.max(0, Math.min(78, Math.round((humedad(h, k) - 1) * 2)))].Ha;

    const t = new Float32Array(N).fill(Infinity), fin = new Uint8Array(N), R = new Float32Array(N), llama = new Float32Array(N);
    // binary heap [time, cell]
    let hT = new Float64Array(4096), hK = new Uint32Array(4096), n = 0;
    const mete = (v, k) => { if (n === hT.length) { const a = new Float64Array(n * 2), b = new Uint32Array(n * 2); a.set(hT); b.set(hK); hT = a; hK = b; }
      let i = n++; while (i) { const q = (i - 1) >> 1; if (hT[q] <= v) break; hT[i] = hT[q]; hK[i] = hK[q]; i = q; } hT[i] = v; hK[i] = k; };
    const saca = () => { const k = hK[0], v = hT[--n], c = hK[n]; let i = 0; for (;;) { let q = 2 * i + 1; if (q >= n) break; if (q + 1 < n && hT[q + 1] < hT[q]) q++; if (hT[q] >= v) break; hT[i] = hT[q]; hK[i] = hK[q]; i = q; } hT[i] = v; hK[i] = c; return k; };
    p.ini.forEach((k, i) => { if (!comb[k]) return; const a = p.iniMin ? p.iniMin[i] : 0; if (a < t[k]) { t[k] = a; mete(a, k); } });
    const lados = DIR.map(([a, b]) => { const pasos = Math.max(Math.abs(a), Math.abs(b)), ex = a * dx, ny_ = -b * dy, d = Math.hypot(ex, ny_); return {a, b, pasos, d, x:ex / d, y:ny_ / d, c:Array.from({length:pasos + 1}, (_, s) => [Math.round(a * s / pasos), Math.round(b * s / pasos)])}; });
    let celdas = 0, ult = 0;
    while (n) {
      const k = saca(); if (fin[k]) continue; fin[k] = 1; celdas++; const tk = t[k], i = k % nx, j = (k - i) / nx;
      if (avance && tk - ult > 20) { ult = tk; avance(Math.min(1, tk / T)); }
      for (const L of lados) {
        const i2 = i + L.a, j2 = j + L.b; if (i2 < 0 || j2 < 0 || i2 >= nx || j2 >= ny) continue; const k2 = j2 * nx + i2; if (fin[k2] || !comb[k2]) continue;
        let pasa = true; for (let s = 1; s < L.pasos; s++) if (!comb[(j + L.c[s][1]) * nx + i + L.c[s][0]]) { pasa = false; break; } if (!pasa) continue;
        const lim = Math.min(T, t[k2]), largo = Math.hypot(L.d, z[k2] - z[k]) / L.pasos; let tt = tk, r = 0, hh = 0, kc = k;
        for (let s = 0; s <= L.pasos && tt < lim; s++) { kc = (j + L.c[s][1]) * nx + i + L.c[s][0]; let falta = s === 0 || s === L.pasos ? largo / 2 : largo;
          while (falta > 0 && tt < lim) { const q = Math.floor(tt / 60); hh = h0 + q; if (hh >= NH) { tt = Infinity; break; }
            const m = cond(hh, kc), sale = (q + 1) * 60 - tt; if (!(m > 0)) { tt += sale + 1e-6; continue; }
            const e = Ec[hh][kc]; r = m * (1 - e) / (1 - e * (L.x * X[hh][kc] + L.y * Y[hh][kc])); const dt = falta / r;
            if (dt <= sale) { tt += dt; falta = 0; } else { tt += sale + 1e-6; falta -= r * sale; } } }
        if (tt < lim) { t[k2] = tt; R[k2] = r; llama[k2] = .0775 * (haDe(hh, kc) * r) ** .46; mete(tt, k2); }
      }
    }
    for (let k = 0; k < N; k++) if (!fin[k]) t[k] = Infinity;
    return {t, R, llama, celdas, min:T, ms0};
  }
  raiz.FuegoModelo = {MOD, VERDOR, rothermel, ajusteViento, equilibrio, cabeza, sol, simular};
  // inside a Web Worker: message = the parameters, answer = the result
  if (typeof WorkerGlobalScope !== "undefined" && raiz instanceof WorkerGlobalScope) raiz.onmessage = e => {
    try { const r = simular(e.data, a => raiz.postMessage({avance:a})); raiz.postMessage({r}, [r.t.buffer, r.R.buffer, r.llama.buffer]); } catch (x) { raiz.postMessage({error:x.message}); } };
})(typeof self !== "undefined" ? self : globalThis);
