// 🚁 Drone flight planner, part 1 of 3: the calculations (no map, no page). Used by vuelo-dron.js and vuelo-3d.js (operativo.html).
// Path of the drone, photo grids, orbits, corridors, time and battery, safety checks, and the files:
//   · DJI KMZ (WPML: wpmz/template.kml + wpmz/waylines.wpml), which DJI Fly opens in place of a mission it saved itself;
//   · Litchi CSV and KML, both ways.
// WPML reference: github.com/dji-sdk/Cloud-API-Doc (dji-wpml). DJI does not document the file for DJI Fly: it uses the namespace
// www.uav.com/wpmz/1.0.2, author "fly", heights above the take-off point and droneEnumValue 68 for the Mini 4 Pro.
// Not yet flown with a file from here: see the notes in compat() for what DJI Fly may ignore.
//
// A flight (plan.datos.vuelos[]):
//   {id, n, desp:[lat, lon]|null, dz: ground height at take-off, cfg:{…CFG}, pois:[{id, n, p, h, m, z}],
//    comps:{id:{t, c, par}} (area, orbit…, to regenerate them), wps:[waypoint]}
//   waypoint: {p:[lat, lon], h: height m, m:"s" above the ground | "d" above take-off, z: ground height (m a.s.l.), v: speed|null,
//              r: heading°|null, g: camera tilt°|null, poi: id|null, cs: curve radius m, ac:[{t, v}], k: component id}
const VueloCalc = (() => {
  const rad = Math.PI / 180, R = 6378137;
  // DJI Mini 4 Pro, from dji.com/mini-4-pro/specs: 82.1° diagonal (24 mm), 8064×6048 (4:3), tilt −90…60°, 34 min (45 with Battery Plus), wind 10.7 m/s
  const DRON = {n:"DJI Mini 4 Pro", enum:68, sub:0, px:{12:4032, 48:8064}, velMax:12, viento:10.7, tilt:[-90, 60], bat:{std:{n:"Normal", max:34, util:22}, plus:{n:"Plus", max:45, util:30}},
    inter:{12:2, 48:5}, mm:24, fov:82.1};
  const tanD = Math.tan(82.1 / 2 * rad), FX = 2 * tanD * .8, FY = 2 * tanD * .6;   // ground covered per metre of height: across, along
  const MAXWP = 200;   // DJI Fly refuses more
  // limits for the warnings (RAC 100, open category, as summarised by asuntoslegales.com.co, 27 Jun 2026)
  const LEY = {alto:120, lejos:750, aero:9000};
  // en.wikipedia.org/wiki/List_of_airports_in_Colombia (Tolima and its border); private strips and heliports are not here
  const AERO = [["Perales (Ibagué)", 4.4216, -75.1333], ["Cruz Verde (Ibagué)", 4.3897, -75.1308], ["Santiago Vila (Flandes)", 4.2764, -74.7961], ["Mariquita", 5.2125, -74.8836],
    ["Navas Pardo (Chaparral)", 3.7239, -75.4653], ["Base aérea de Melgar", 4.2164, -74.6350], ["Base aérea de Palanquero", 5.4833, -74.6575]];
  const CFG = {vel:5, giro:"curva", rumbo:"ruta", rfijo:0, gim:"punto", fin:"goHome", rc:"goBack", bat:"std", util:null, min:20, mp:12, dem:"sat", ra:"on"};
  // actions a waypoint can have; dji: what DJI Fly does with it (1 = in its own menu, 0 = in the file format but not confirmed in DJI Fly)
  const ACC = {foto:{n:"Tomar foto", e:"📷", dji:1}, graba:{n:"Empezar a grabar", e:"⏺️", dji:1}, para:{n:"Parar de grabar", e:"⏹️", dji:1}, espera:{n:"Esperar", e:"⏱️", u:"s", d:5, dji:1},
    gira:{n:"Girar el dron", e:"🧭", u:"°", d:0, dji:0}, inclina:{n:"Inclinar la cámara", e:"🎥", u:"°", d:-90, dji:1}, zoom:{n:"Zoom", e:"🔍", u:"×", d:2, dji:0},
    ftiempo:{n:"Fotos cada … segundos (hasta el siguiente punto)", e:"📸", u:"s", d:2, dji:-1}, fdist:{n:"Fotos cada … metros (hasta el siguiente punto)", e:"📸", u:"m", d:10, dji:-1}};

  // ---------- geometry ----------
  const dist = (a, b) => { const y = (b[0] - a[0]) * rad * R, x = (b[1] - a[1]) * rad * R * Math.cos((a[0] + b[0]) / 2 * rad); return Math.hypot(x, y); };
  const rumbo = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * rad), b[0] - a[0]) / rad + 360) % 360;
  const mover = (p, brg, d) => [p[0] + d * Math.cos(brg * rad) / (R * rad), p[1] + d * Math.sin(brg * rad) / (R * rad * Math.cos(p[0] * rad))];
  const n360 = a => ((a % 360) + 360) % 360, n180 = a => { a = n360(a); return a > 180 ? a - 360 : a; };
  const entre = (a, b, t) => n360(a + n180(b - a) * t);   // from heading a to b, the short way
  const r7 = p => [+p[0].toFixed(7), +p[1].toFixed(7)];
  const local = o => { const kx = rad * R * Math.cos(o[0] * rad), ky = rad * R;
    return {a:p => [(p[1] - o[1]) * kx, (p[0] - o[0]) * ky], de:q => [o[0] + q[1] / ky, o[1] + q[0] / kx]}; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- heights ----------
  const rel = (v, w) => w.m === "s" ? w.h + (w.z ?? v.dz ?? 0) - (v.dz ?? w.z ?? 0) : w.h;          // above take-off (what the file carries)
  const agl = (v, w) => w.m === "s" ? w.h : w.h + (v.dz ?? 0) - (w.z ?? v.dz ?? 0);                   // above the ground
  const huella = h => ({w:h * FX, l:h * FY}), gsd = (h, mp = 12) => h * FX / DRON.px[mp] * 100;       // m, cm/px
  const alturaDeGsd = (cm, mp = 12) => cm / 100 * DRON.px[mp] / FX;

  // ---------- camera direction at a waypoint ----------
  const poiDe = (v, w) => { const id = w.poi || (v.cfg.rumbo === "poi" || v.cfg.gim === "poi" ? cercano(v, w)?.id : null); return id ? v.pois.find(p => p.id === id) || null : null; };
  const cercano = (v, w) => v.pois.reduce((m, p) => !m || dist(p.p, w.p) < dist(m.p, w.p) ? p : m, null);
  function rumboEn(v, i){
    const W = v.wps, w = W[i], c = v.cfg, P = poiDe(v, w);
    if ((w.poi || c.rumbo === "poi") && P && dist(w.p, P.p) > .5) return rumbo(w.p, P.p);
    if (w.r != null && c.rumbo !== "fijo") return n360(w.r);
    if (c.rumbo === "fijo") return n360(c.rfijo || 0);
    for (let j = i + 1; j < W.length; j++) if (dist(w.p, W[j].p) > .5) return rumbo(w.p, W[j].p);
    for (let j = i - 1; j >= 0; j--) if (dist(W[j].p, w.p) > .5) return rumbo(W[j].p, w.p);
    return 0;
  }
  function tiltEn(v, i){
    const w = v.wps[i], P = poiDe(v, w);
    if ((w.poi || v.cfg.gim === "poi") && P) { const d = dist(w.p, P.p), dh = rel(v, P) - rel(v, w); return Math.max(-90, Math.min(60, Math.atan2(dh, Math.max(d, .01)) / rad)); }
    if (w.g != null) return w.g;
    for (let j = i - 1; j >= 0; j--) if (v.wps[j].g != null) return v.wps[j].g;
    return 0;
  }
  const sigueRuta = (v, i) => v.cfg.rumbo === "ruta" && v.wps[i].r == null && !(v.wps[i].poi && poiDe(v, v.wps[i]));

  // ---------- the line the drone flies ----------
  // curva: smooth line through every point (DJI Fly's own way: a centripetal Catmull-Rom spline, as mavicpilots.com/threads/144070 worked out;
  // it can rise above or dip below its points). redondo: Litchi's curved turns. para / pasa: straight lines.
  // → [{p, h (above take-off), i: leg, t: 0…1 in the leg, d: metres from the start}]
  function camino(v, paso){
    const W = v.wps; if (!W.length) return [];
    const L = local(W[0].p), Q = W.map(w => [...L.a(w.p), rel(v, w)]), D3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const mix = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t), out = []; let d = 0, prev = null;
    const total = Q.slice(1).reduce((s, q, i) => s + D3(Q[i], q), 0); paso ||= Math.max(2, total / 1500);
    const pon = (q, i, t) => { if (prev) { const x = D3(prev, q); if (x < 1e-6 && t !== 1 && t !== 0) return; d += x; } prev = q; out.push({p:L.de(q), h:q[2], i, t, d}); };
    const corte = i => v.cfg.giro === "redondo" && i > 0 && i < W.length - 1 ? Math.min(W[i].cs || 0, D3(Q[i - 1], Q[i]) / 2, D3(Q[i], Q[i + 1]) / 2) : 0;
    for (let i = 0; i + 1 < Q.length; i++) {
      const a = Q[i], b = Q[i + 1], len = D3(a, b), n = Math.max(1, Math.ceil(len / paso));
      if (v.cfg.giro === "curva" && Q.length > 2 && len > .01) {
        const p0 = i ? Q[i - 1] : mix(b, a, 2), p3 = i + 2 < Q.length ? Q[i + 2] : mix(a, b, 2), k = (x, y) => Math.sqrt(Math.max(D3(x, y), 1e-4));
        const t1 = k(p0, a), t2 = t1 + k(a, b), t3 = t2 + k(b, p3), lerp = (x, y, u0, u1, u) => mix(x, y, (u - u0) / (u1 - u0)), m = Math.max(n, 8);
        for (let s = i ? 1 : 0; s <= m; s++) { const u = t1 + (t2 - t1) * s / m;
          const A1 = lerp(p0, a, 0, t1, u), A2 = lerp(a, b, t1, t2, u), A3 = lerp(b, p3, t2, t3, u);
          pon(lerp(lerp(A1, A2, 0, t2, u), lerp(A2, A3, t1, t3, u), t1, t2, u), i, s / m); }
      } else {
        const ca = corte(i), cb = corte(i + 1), t0 = len ? ca / len : 0, t1 = len ? 1 - cb / len : 1;
        for (let s = 0; s <= n; s++) { const t = t0 + (t1 - t0) * s / n; if (i && !ca && s === 0) continue; pon(mix(a, b, t), i, t); }
        if (cb) { const c = Q[i + 2], e = mix(b, c, cb / D3(b, c)), ini = mix(a, b, t1);
          for (let s = 1; s < 8; s++) { const u = s / 8; pon(mix(mix(ini, b, u), mix(b, e, u), u), u < .5 ? i : i + 1, u < .5 ? 1 : 0); } }
      }
    }
    if (Q.length === 1) pon(Q[0], 0, 0);
    return out;
  }

  // ---------- time ----------
  // seconds of each action at a waypoint (approximate)
  const segAccion = a => a.t === "espera" ? +a.v || 0 : a.t === "foto" ? 2 : a.t === "gira" ? 3 : a.t === "inclina" || a.t === "zoom" ? 1.5 : a.t === "graba" || a.t === "para" ? 1 : 0;
  const seDetiene = (v, i) => v.cfg.giro === "para" || i === 0 || i === v.wps.length - 1 || (v.wps[i].ac || []).some(a => segAccion(a) > 0);
  const AC = 2;   // m/s² to speed up and brake: our assumption
  function tramo(len, v0, v1, vc){   // seconds for a leg: speed up, cruise, brake
    const da = (vc * vc - v0 * v0) / (2 * AC), db = (vc * vc - v1 * v1) / (2 * AC);
    if (da + db <= len) return (vc - v0) / AC + (vc - v1) / AC + (len - da - db) / vc;
    const vp = Math.sqrt(Math.max(v0 * v0, v1 * v1, AC * len + (v0 * v0 + v1 * v1) / 2)); return Math.max(len / Math.max(vp, .1), (2 * vp - v0 - v1) / AC);
  }
  const velDe = (v, i) => Math.max(.5, v.wps[i].v || v.cfg.vel || 5);
  // times: arrival and departure at every waypoint, plus the way from take-off and back
  function tiempos(v, C){
    const W = v.wps, n = W.length, lleg = [], sal = []; C ||= camino(v);
    const lens = new Array(Math.max(0, n - 1)).fill(0); for (let j = 1; j < C.length; j++) lens[C[j].i] = (lens[C[j].i] || 0) + C[j].d - C[j - 1].d;
    let t = 0;
    for (let i = 0; i < n; i++) { lleg[i] = t; t += (W[i].ac || []).reduce((s, a) => s + segAccion(a), 0); sal[i] = t;
      if (i + 1 < n) { const vc = velDe(v, i), v0 = seDetiene(v, i) ? 0 : Math.min(vc, velDe(v, Math.max(0, i - 1))), v1 = seDetiene(v, i + 1) ? 0 : Math.min(vc, velDe(v, i + 1)); t += tramo(lens[i], v0, v1, vc); } }
    // way there and back: climb/descend at 3 m/s and cross at 8 m/s
    const via = i => { if (!v.desp || !W[i]) return 0; return Math.abs(rel(v, W[i])) / 3 + dist(v.desp, W[i].p) / 8; };
    const ida = n ? via(0) + 15 : 0, vuelta = !n ? 0 : v.cfg.fin === "goHome" ? via(n - 1) + 20 : v.cfg.fin === "gotoFirstWaypoint" ? dist(W[n - 1].p, W[0].p) / velDe(v, n - 1) + via(0) + 20 : via(n - 1) + 20;
    return {lleg, sal, mision:t, ida, vuelta, total:t + ida + vuelta, largo:C.at(-1)?.d || 0, lens};
  }
  const utilMin = v => +v.cfg.util || DRON.bat[v.cfg.bat]?.util || 22;
  const nFotos = (v, T) => v.wps.reduce((s, w, i) => s + (w.ac || []).reduce((k, a) => k + (a.t === "foto" ? 1 : a.t === "ftiempo" && T ? Math.floor((T.lleg[i + 1] - T.sal[i] || 0) / a.v) : a.t === "fdist" && T ? Math.floor((T.lens[i] || 0) / a.v) : 0), 0), 0);

  // state of the drone at second t of the mission: {p, h, r, g, i}
  function estado(v, C, T, t){
    const W = v.wps; if (!W.length) return null; let i = 0; while (i + 1 < W.length && t >= T.lleg[i + 1]) i++;
    if (i === W.length - 1 || t <= T.sal[i]) { // standing at the point: its rotate / tilt actions already applied
      let r = rumboEn(v, i), g = tiltEn(v, i); for (const a of W[i].ac || []) { if (a.t === "gira") r = n360(a.v); if (a.t === "inclina") g = +a.v; }
      return {p:W[i].p, h:rel(v, W[i]), r, g, i, quieto:true, v:0}; }
    const f = Math.min(1, (t - T.sal[i]) / Math.max(.01, T.lleg[i + 1] - T.sal[i])), S = C.idx ||= C.reduce((m, q, k) => { (m[q.i] ||= [k, k])[1] = k; return m; }, []);
    const [k0, k1] = S[i] || [0, 0], a0 = Math.max(0, k0 - (i ? 1 : 0)), d = C[a0].d + (C[k1].d - C[a0].d) * f;
    let k = a0; while (k < k1 && C[k + 1].d < d) k++;
    const A = C[k], B = C[Math.min(k + 1, C.length - 1)], u = B.d > A.d ? (d - A.d) / (B.d - A.d) : 0;
    const p = [A.p[0] + (B.p[0] - A.p[0]) * u, A.p[1] + (B.p[1] - A.p[1]) * u];
    const r = sigueRuta(v, i) ? (dist(A.p, B.p) > .01 ? rumbo(A.p, B.p) : rumboEn(v, i)) : entre(rumboEn(v, i), rumboEn(v, i + 1), f);
    return {p, h:A.h + (B.h - A.h) * u, r, g:tiltEn(v, i) + (tiltEn(v, i + 1) - tiltEn(v, i)) * f, i, v:velDe(v, i)};
  }
  // ground seen by the camera (flat ground at height h below): the four corners, or null when it sees the horizon
  function pie(p, h, r, g, lim = 1500){
    if (h <= 0) return null; const out = [], T = g * rad;
    for (const [sx, sy] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const x = sx * FX / 2, y = sy * FY / 2, fw = Math.cos(T) - y * Math.sin(T), up = Math.sin(T) + y * Math.cos(T);
      const k = up < -1e-3 ? Math.min(h / -up, lim / Math.hypot(x, fw)) : lim / Math.hypot(x, fw), dx = x * k, dy = fw * k;
      out.push(mover(mover(p, r, dy), r + 90, dx)); }
    return out;
  }

  // ---------- building missions ----------
  const wp = (p, h, m = "s", o = {}) => ({p:r7(p), h, m, ...o});
  // pieces of the line y = Y inside a polygon (local metres)
  const cruces = (P, Y) => { const xs = []; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > Y) !== (b[1] > Y)) xs.push(a[0] + (Y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); } return xs.sort((a, b) => a - b); };
  const giraP = (P, a) => { const c = Math.cos(a), s = Math.sin(a); return P.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
  // direction with the fewest turns: the one in which the area is narrowest across the lines
  function anguloIdeal(c){ const L = local(c[0]), P = c.map(L.a); let best = 0, m = Infinity;
    for (let a = 0; a < 180; a += 3) { const ys = giraP(P, (a - 90) * rad).map(p => p[1]), w = Math.max(...ys) - Math.min(...ys); if (w < m - .5) { m = w; best = a; } } return best; }
  const separa = par => { const f = huella(par.h); return {linea:Math.max(1, f.w * (1 - par.lat / 100)), foto:Math.max(1, f.l * (1 - par.fro / 100))}; };
  // par: {h, m, fro, lat, ang (null = automatic), tilt, cap:"foto"|"intervalo"|"video", cruz, margen, vel}
  function area(c, par){
    const {linea, foto} = separa(par), L = local(c[0]), out = [], base = par.ang ?? anguloIdeal(c);
    for (const ang of par.cruz ? [base, base + 90] : [base]) {
      const al = (ang - 90) * rad, P = giraP(c.map(L.a), al), ys = P.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), alto = y1 - y0, mg = par.margen || 0;
      const n = Math.max(1, Math.ceil((alto + 2 * mg) / linea)), ini = (y0 + y1) / 2 - (n - 1) * linea / 2; let ida = true;
      const filas = [];
      for (let k = 0; k < n; k++) { const Y = ini + k * linea, xs = cruces(P, Math.max(y0 + .01, Math.min(y1 - .01, Y))), segs = [];
        for (let j = 0; j + 1 < xs.length; j += 2) segs.push([xs[j] - mg, xs[j + 1] + mg]); if (segs.length) filas.push([Y, segs]); }
      // second pass starts at the end nearest to where the first one finished
      if (out.length) { const q = giraP([L.a(out.at(-1).p)], al)[0]; if (filas.length > 1 && Math.abs(q[1] - filas.at(-1)[0]) < Math.abs(q[1] - filas[0][0])) filas.reverse(); const s = filas[0]?.[1]; if (s) ida = Math.abs(q[0] - s[0][0]) <= Math.abs(q[0] - s.at(-1)[1]); }
      for (const [Y, segs] of filas) {
        for (let [a, b] of ida ? segs : [...segs].reverse()) { if (!ida) [a, b] = [b, a];
          const len = Math.abs(b - a), m = par.cap === "foto" ? Math.max(1, Math.ceil(len / foto)) : 1;
          for (let j = 0; j <= m; j++) { const q = L.de(giraP([[a + (b - a) * j / m, Y]], -al)[0]), o = {g:par.tilt, r:n360(ida ? ang : ang + 180), ac:par.cap === "foto" ? [{t:"foto"}] : []};
            if (par.vel) o.v = par.vel; out.push(wp(q, par.h, par.m || "s", o)); } }
        ida = !ida; }
    }
    if (par.cap === "video" && out.length) { out[0].ac = [{t:"graba"}]; out.at(-1).ac = [{t:"para"}]; }
    return out;
  }
  // around a point. par: {r, r2 (end radius), h, h2 (end height), vueltas, n (points per turn), sentido:1|-1, ini°, m, cap:"foto"|"video"|"nada", poi}
  function orbita(c, par){
    const esp = par.r2 != null && (par.r2 !== par.r || par.h2 !== par.h), N = Math.max(3, Math.round(par.n * par.vueltas)), out = [], cierra = Number.isInteger(par.vueltas) && !esp && par.cap === "foto" ? 0 : 1;
    for (let k = 0; k < N + cierra; k++) { const t = k / N, a = n360((par.ini || 0) + (par.sentido || 1) * 360 * par.vueltas * t);
      out.push(wp(mover(c, a, par.r + ((par.r2 ?? par.r) - par.r) * t), +(par.h + ((par.h2 ?? par.h) - par.h) * t).toFixed(1), par.m || "s", {poi:par.poi, ac:par.cap === "foto" ? [{t:"foto"}] : []})); }
    if (par.cap === "video") { out[0].ac = [{t:"graba"}]; out.at(-1).ac = [{t:"para"}]; }
    return out;
  }
  // parallel line at d metres to the right
  function paralela(c, d){ if (!d) return c; return c.map((p, i) => { const a = i ? rumbo(c[i - 1], p) : null, b = i + 1 < c.length ? rumbo(p, c[i + 1]) : null;
    const m = a == null ? b : b == null ? a : entre(a, b, .5), k = a == null || b == null ? 1 : 1 / Math.max(.5, Math.cos(n180(b - a) / 2 * rad)); return mover(p, m + 90, d * k); }); }
  // along a river or a road. par: {h, m, ancho, lat, fro, tilt, cap, vel}
  function corredor(c, par){
    const {linea, foto} = separa(par), n = par.ancho > 0 ? Math.max(1, Math.ceil(par.ancho / linea)) : 1, out = [];
    for (let k = 0; k < n; k++) { let q = paralela(c, (k - (n - 1) / 2) * linea); if (k % 2) q = [...q].reverse();
      q.forEach((p, i) => { const pon = (x, r) => out.push(wp(x, par.h, par.m || "s", {g:par.tilt, r:n360(r), ac:par.cap === "foto" ? [{t:"foto"}] : [], ...(par.vel ? {v:par.vel} : {})}));
        const r = i + 1 < q.length ? rumbo(p, q[i + 1]) : rumbo(q[i - 1], p); pon(p, r);
        if (i + 1 < q.length && par.cap === "foto") { const L = dist(p, q[i + 1]), m = Math.max(1, Math.ceil(L / foto)); for (let j = 1; j < m; j++) pon(mover(p, r, L * j / m), r); } }); }
    if (par.cap === "video" && out.length) { out[0].ac = [{t:"graba"}]; out.at(-1).ac = [{t:"para"}]; }
    return out;
  }
  // 360° photo: a tiny circle (1.5 m) looking outwards, a photo at each point; one ring per tilt, and one straight down
  function panoramica(c, par){
    const out = [], n = par.n || 8, filas = par.filas || [0, -30, -60];
    filas.forEach((g, f) => { for (let k = 0; k < n; k++) { const a = n360(360 * (f % 2 ? n - .5 - k : k) / n); out.push(wp(mover(c, a, 1.5), par.h, par.m || "s", {r:a, g, ac:[{t:"foto"}]})); } });
    if (par.abajo) out.push(wp(c, par.h, par.m || "s", {r:0, g:-90, ac:[{t:"foto"}]}));
    return out;
  }
  function generar(k, c){
    if (c.t === "area") return area(c.c, c.par).map(w => ({...w, k}));
    if (c.t === "orbita" || c.t === "espiral") return orbita(c.c, c.par).map(w => ({...w, k}));
    if (c.t === "corredor") return corredor(c.c, c.par).map(w => ({...w, k}));
    if (c.t === "pano") return panoramica(c.c, c.par).map(w => ({...w, k}));
    return [];
  }

  // ---------- follow the terrain: extra points where the straight line leaves the planned height by more than tol ----------
  // suelo(lat, lon) → metres a.s.l. (async)
  async function seguirTerreno(v, suelo, tol = 5, paso = 15){
    const out = []; let n = 0;
    for (let i = 0; i < v.wps.length; i++) { const a = v.wps[i], b = v.wps[i + 1]; out.push(a); if (!b || a.m !== "s" || b.m !== "s") continue;
      const L = dist(a.p, b.p), m = Math.min(200, Math.floor(L / paso)); if (m < 2) continue;
      const Q = [{t:0, z:a.z, w:a}]; for (let j = 1; j < m; j++) { const t = j / m, p = [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t]; Q.push({t, p, z:await suelo(...p)}); } Q.push({t:1, z:b.z, w:b});
      if (Q.some(q => q.z == null)) continue;
      const keep = new Set(), Hq = q => q.z + a.h + (b.h - a.h) * q.t;
      (function parte(s, e){ let k = -1, d = tol; for (let j = s + 1; j < e; j++) { const u = (Q[j].t - Q[s].t) / (Q[e].t - Q[s].t), x = Math.abs(Hq(Q[s]) + (Hq(Q[e]) - Hq(Q[s])) * u - Hq(Q[j])); if (x > d) { d = x; k = j; } }
        if (k > 0) { keep.add(k); parte(s, k); parte(k, e); } })(0, m);
      for (const j of [...keep].sort((x, y) => x - y)) { const q = Q[j], o = wp(q.p, +(a.h + (b.h - a.h) * q.t).toFixed(1), "s", {z:q.z, ac:[], k:a.k, st:1});
        if (a.v) o.v = a.v; if (a.r != null && b.r != null) o.r = +entre(a.r, b.r, q.t).toFixed(1); if (a.g != null && b.g != null) o.g = +(a.g + (b.g - a.g) * q.t).toFixed(1); if (a.poi && a.poi === b.poi) o.poi = a.poi; out.push(o); n++; } }
    return {wps:out, n};
  }

  // ---------- one battery and 200 points per file ----------
  function partes(v){
    const lim = utilMin(v) * 60, W = v.wps; if (W.length < 2) return [v];
    const T = tiempos(v); if (T.total <= lim && W.length <= MAXWP) return [v];
    const out = []; let i0 = 0;
    const sub = (a, b) => ({...v, wps:W.slice(a, b + 1).map(w => ({...w, ac:[...(w.ac || [])]}))});
    // recording that is on at point i
    const graba = i => { let g = false; for (let j = 0; j < i; j++) for (const a of W[j].ac || []) { if (a.t === "graba") g = true; if (a.t === "para") g = false; } return g; };
    const mapeo = W.every(w => (w.ac || []).some(a => a.t === "foto"));   // photo at every point: the next file starts at the next photo
    while (i0 < W.length - 1 || (mapeo && i0 < W.length)) {
      let lo = Math.min(i0 + 1, W.length - 1), hi = Math.min(i0 + MAXWP - 1, W.length - 1);
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tiempos(sub(i0, m)).total <= lim) lo = m; else hi = m - 1; }
      // never leave a single point for the last file
      if (mapeo && W.length - 1 - lo === 1 && lo - i0 > 2) lo--;
      const s = sub(i0, lo); if (graba(i0) && !s.wps[0].ac.some(a => a.t === "graba")) s.wps[0].ac.unshift({t:"graba"});
      if (lo < W.length - 1 && graba(lo + 1) && !s.wps.at(-1).ac.some(a => a.t === "para")) s.wps.at(-1).ac = [...s.wps.at(-1).ac.filter(a => a.t !== "graba"), {t:"para"}];
      out.push(s); if (lo >= W.length - 1) break; i0 = mapeo ? lo + 1 : lo;
    }
    return out;
  }

  // ---------- profile and checks ----------
  // {C: path with ground z under it, …}. suelo is async
  async function perfil(v, suelo, n = 160){
    const C = camino(v); if (C.length < 2) return {C, Q:[]};
    const tot = C.at(-1).d, Q = []; let k = 0;
    const ds = [...new Set([...Array(n + 1).keys()].map(j => tot * j / n))]; for (const d of ds) { while (k + 1 < C.length && C[k + 1].d < d) k++; const A = C[k], B = C[Math.min(k + 1, C.length - 1)], u = B.d > A.d ? Math.min(1, Math.max(0, (d - A.d) / (B.d - A.d))) : 0;
      Q.push({d, p:[A.p[0] + (B.p[0] - A.p[0]) * u, A.p[1] + (B.p[1] - A.p[1]) * u], h:A.h + (B.h - A.h) * u, i:A.i}); }
    const Z = await Promise.all(Q.map(q => suelo(...q.p))); Q.forEach((q, j) => { q.z = Z[j]; q.agl = Z[j] == null || v.dz == null ? null : q.h + v.dz - Z[j]; });
    // ground on the straight way between take-off and the path (for the return height)
    let ida = null, zmax = Math.max(...Q.map(q => q.z ?? -Infinity)); if (v.desp) { const lejos = Q.reduce((m, q) => dist(q.p, v.desp) > dist(m.p, v.desp) ? q : m, Q[0]), W = [lejos, Q[0], Q.at(-1)];
      for (const q of W) { const r = await Promise.all([.2, .4, .6, .8].map(t => suelo(v.desp[0] + (q.p[0] - v.desp[0]) * t, v.desp[1] + (q.p[1] - v.desp[1]) * t))); zmax = Math.max(zmax, ...r.map(z => z ?? -Infinity)); if (q === Q[0] && r.every(z => z != null)) ida = Math.max(...r); } }
    return {C, Q, ida, zmax:isFinite(zmax) ? zmax : null};
  }
  const m0 = x => Math.round(x).toLocaleString("es-CO") + " m";
  // [{k:"mal"|"ojo"|"ok", t, i?: waypoint to look at}]
  function revisar(v, P, T, viento){
    const A = [], W = v.wps, mal = (t, i) => A.push({k:"mal", t, i}), ojo = (t, i) => A.push({k:"ojo", t, i});
    if (!v.desp) mal("Falta el punto de despegue. Las alturas del archivo se miden desde ese punto.");
    if (W.length < 2) { mal("Una misión necesita al menos 2 puntos."); return A; }
    const Q = P?.Q.filter(q => q.agl != null) || [], hs = W.map(w => rel(v, w)), hmax = Math.max(...hs, ...(P?.Q.map(q => q.h) || [])), hmin = Math.min(...hs);
    if (Q.length) { const lo = Q.reduce((m, q) => q.agl < m.agl ? q : m), hi = Q.reduce((m, q) => q.agl > m.agl ? q : m);
      if (lo.agl < 2) mal(`La ruta choca con el terreno cerca del punto ${lo.i + 1} (pasa a ${m0(lo.agl)} del suelo).`, lo.i);
      else if (lo.agl < v.cfg.min) mal(`Pasa a solo ${m0(lo.agl)} del suelo cerca del punto ${lo.i + 1}. Usted pidió mínimo ${v.cfg.min} m.`, lo.i);
      if (hi.agl > LEY.alto + 3) ojo(`Llega a ${m0(hi.agl)} sobre el suelo cerca del punto ${hi.i + 1}. El límite usual en Colombia es ${LEY.alto} m.`, hi.i); }
    const falta = !P?.Q.length || Q.length < P.Q.length;
    if (falta && v.desp) ojo(`No hay datos del terreno en ${Q.length ? "parte de la ruta" : "la ruta"}: no se pudo verificar la altura sobre el suelo.`);
    if (P?.ida != null && v.dz != null && hs[0] + v.dz - P.ida < Math.min(v.cfg.min, W[0].h)) mal(`Entre el despegue y el punto 1 pasa a ${m0(hs[0] + v.dz - P.ida)} del suelo. Aumente la altura del punto 1 o cambie el despegue.`, 0);
    if (hmin < 0) ojo(`Hay puntos más bajos que el despegue (${m0(hmin)}). No está confirmado que DJI Fly los acepte: es preferible despegar desde un punto más bajo.`, hs.indexOf(hmin));
    if (v.desp) { const ds = W.map(w => dist(v.desp, w.p)), dm = Math.max(...ds); if (dm > LEY.lejos) ojo(`El punto más lejano queda a ${m0(dm)} del despegue. El límite a la vista del piloto es ${LEY.lejos} m.`, ds.indexOf(dm)); }
    const cerca = AERO.map(([n, a, b]) => [n, Math.min(...W.filter((_, i) => i % Math.ceil(W.length / 40) === 0).map(w => dist(w.p, [a, b])))]).filter(x => x[1] < LEY.aero).sort((a, b) => a[1] - b[1])[0];
    if (cerca) mal(`Está a ${(cerca[1] / 1000).toFixed(1).replace(".", ",")} km del aeródromo ${cerca[0]}. A menos de 9 km se necesita permiso de la Aerocivil, o coordinar con el PMU en una emergencia.`);
    const vmax = Math.max(...W.map((_, i) => velDe(v, i))); if (vmax > DRON.velMax) ojo(`Hay tramos a ${vmax} m/s. El Mini 4 Pro llega a ${DRON.velMax} m/s en modo normal.`);
    const junto = W.findIndex((w, i) => i && dist(w.p, W[i - 1].p) < .5 && Math.abs(hs[i] - hs[i - 1]) < .5); if (junto > 0) ojo(`Los puntos ${junto} y ${junto + 1} están superpuestos. Elimine uno.`, junto);
    // the heading turns evenly between points: towards a point of interest it can drift in the middle of a long leg
    for (let i = 0; i + 1 < W.length; i++) { const a = poiDe(v, W[i]), b = poiDe(v, W[i + 1]); if (!a || a !== b || !(W[i].poi || v.cfg.rumbo === "poi")) continue;
      const m = [(W[i].p[0] + W[i + 1].p[0]) / 2, (W[i].p[1] + W[i + 1].p[1]) / 2], e = Math.abs(n180(entre(rumboEn(v, i), rumboEn(v, i + 1), .5) - rumbo(m, a.p))); if (e > 15) { ojo(`Entre los puntos ${i + 1} y ${i + 2} la cámara se desvía ${Math.round(e)}° del punto de interés. Agregue un punto intermedio.`, i); break; } }
    if (viento) { const g = Math.max(viento.r || 0, viento.v || 0); if (g > DRON.viento) mal(`Ráfagas de ${g.toFixed(0)} m/s ahora. El Mini 4 Pro resiste hasta 10,7 m/s.`); else if (g > 7) ojo(`Ráfagas de ${g.toFixed(0)} m/s ahora. Consume más batería; el límite del dron es 10,7 m/s.`); if (viento.l > 0) mal("El pronóstico marca lluvia ahora. El Mini 4 Pro no es resistente al agua."); }
    const lim = utilMin(v) * 60; if (T.total > lim || W.length > MAXWP) { const n = partes(v); ojo(`${T.total > lim ? `Dura ${Math.round(T.total / 60)} min` : `Tiene ${W.length} puntos`}: se reparte en ${n.length} vuelos, uno por batería.`);
      const largo = n.findIndex(s => tiempos(s).total > lim * 1.05); if (largo >= 0) mal(`El vuelo ${largo + 1} supera la duración de una batería: despegue más cerca o acorte los tramos.`); }
    const alto = Math.max(hmax, 0); A.dji = {alto:Math.max(30, Math.ceil((alto + 5) / 10) * 10), rth:P?.zmax != null && v.dz != null ? Math.max(30, Math.ceil((Math.max(P.zmax - v.dz + 30, alto)) / 5) * 5) : Math.max(30, Math.ceil(alto / 5) * 5)};
    A.dji.alto = Math.max(A.dji.alto, Math.ceil(A.dji.rth / 10) * 10);
    if (A.dji.alto > 500) mal(`Necesita subir ${m0(alto)} sobre el despegue, más de lo que permite DJI Fly (500 m).`);
    if (!falta && !A.some(a => a.k === "mal")) A.push({k:"ok", t:"Sin problemas con el terreno según el modelo de elevación."});
    return A;
  }
  // what the DJI Fly file cannot carry, or may be ignored
  function compat(v){
    const A = [], usa = t => v.wps.some(w => (w.ac || []).some(a => a.t === t));
    if (usa("ftiempo") || usa("fdist")) A.push("Las fotos por intervalo no van en el archivo de DJI Fly (en los Mini no funcionan desde el archivo). Encienda <b>Disparo temporizado</b> a mano al llegar al primer punto. En Litchi sí van.");
    if (v.cfg.giro === "redondo") A.push("Los giros redondeados son solo de Litchi. En el archivo de DJI Fly la ruta va como curva suave que pasa por cada punto.");
    if (usa("gira")) A.push("«Girar el dron» va en el archivo, pero no está confirmado que DJI Fly lo haga. Es más seguro asignar al punto su propio rumbo.");
    if (usa("zoom")) A.push("El zoom va en el archivo, pero no está confirmado que el Mini 4 Pro lo haga desde un archivo.");
    if (v.cfg.rumbo === "libre") A.push("Con rumbo libre usted gira el dron con la palanca durante la misión.");
    return A;
  }

  // ---------- files ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files){   // [[name, string | Uint8Array]] → Uint8Array, stored without compression
    const enc = new TextEncoder(), a = [], cd = []; let off = 0;
    for (const [name, txt] of files) { const nm = enc.encode(name), d = typeof txt === "string" ? enc.encode(txt) : txt, crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nm.length, true);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      a.push(new Uint8Array(h.buffer), nm, d); cd.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + d.length; }
    const n = cd.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, n, true); e.setUint32(16, off, true);
    const all = [...a, ...cd, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of all) { out.set(x, p); p += x.length; } return out;
  }
  const x = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;"}[c]));
  // base: what was read from a mission DJI Fly saved (leerBase): its namespace and its drone block are kept
  function wpml(v, base){
    const W = v.wps, c = v.cfg, w_ = (k, y) => `<wpml:${k}>${y}</wpml:${k}>`, T = tiempos(v), ns = base?.ns || "http://www.uav.com/wpmz/1.0.2";
    const conf = w_("missionConfig", w_("flyToWaylineMode", "safely") + w_("finishAction", c.fin) + w_("exitOnRCLost", c.rc === "goContinue" ? "goContinue" : "executeLostAction") + w_("executeRCLostAction", c.rc === "goContinue" ? "goBack" : c.rc)
      + w_("globalTransitionalSpeed", c.vel) + (base?.dron || w_("droneInfo", w_("droneEnumValue", DRON.enum) + w_("droneSubEnumValue", DRON.sub))) + (base?.carga || ""));
    const cab = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="${ns}"><Document>`;
    const recto = c.giro === "para" || c.giro === "pasa"; let gr = 0, ac = 0;
    const accion = (f, p) => w_("action", w_("actionId", ++ac) + w_("actionActuatorFunc", f) + w_("actionActuatorFuncParam", p));
    const cam = w_("payloadPositionIndex", 0);
    const inclina = g => accion("gimbalRotate", w_("gimbalHeadingYawBase", "aircraft") + w_("gimbalRotateMode", "absoluteAngle") + w_("gimbalPitchRotateEnable", 1) + w_("gimbalPitchRotateAngle", (+g).toFixed(1)) + w_("gimbalRollRotateEnable", 0) + w_("gimbalRollRotateAngle", 0)
      + w_("gimbalYawRotateEnable", 0) + w_("gimbalYawRotateAngle", 0) + w_("gimbalRotateTimeEnable", 0) + w_("gimbalRotateTime", 0) + cam);
    const grupo = (a, b, modo, xs) => w_("actionGroup", w_("actionGroupId", ++gr) + w_("actionGroupStartIndex", a) + w_("actionGroupEndIndex", b) + w_("actionGroupMode", modo) + w_("actionTrigger", w_("actionTriggerType", "reachPoint")) + xs);
    const pms = W.map((w, i) => {
      const modo = c.rumbo === "libre" && !w.poi && w.r == null ? "manually" : sigueRuta(v, i) ? "followWayline" : "smoothTransition", r = n180(rumboEn(v, i)), g = tiltEn(v, i), xs = [];
      if (c.gim !== "off" && (i === 0 || (W[i - 1].ac || []).some(a => a.t === "inclina"))) xs.push(inclina(g));
      for (const a of w.ac || []) {
        if (a.t === "foto") xs.push(accion("takePhoto", cam)); if (a.t === "graba") xs.push(accion("startRecord", cam)); if (a.t === "para") xs.push(accion("stopRecord", cam));
        if (a.t === "espera") xs.push(accion("hover", w_("hoverTime", Math.max(1, Math.round(a.v))))); if (a.t === "inclina") xs.push(inclina(a.v));
        if (a.t === "gira") xs.push(accion("rotateYaw", w_("aircraftHeading", n180(a.v).toFixed(1)) + w_("aircraftPathMode", "clockwise"))); if (a.t === "zoom") xs.push(accion("zoom", w_("focalLength", (DRON.mm * a.v).toFixed(1)) + cam)); }
      let gs = xs.length ? grupo(i, i, "sequence", xs.join("")) : "";
      // camera tilt that changes evenly on the way to the next point (only where it changes)
      if (c.gim !== "off" && i + 1 < W.length && Math.abs(tiltEn(v, i + 1) - g) > .5) gs += grupo(i, i + 1, "parallel", accion("gimbalEvenlyRotate", w_("gimbalPitchRotateAngle", tiltEn(v, i + 1).toFixed(1)) + cam));
      return `<Placemark><Point><coordinates>${w.p[1].toFixed(7)},${w.p[0].toFixed(7)}</coordinates></Point>` + w_("index", i) + w_("executeHeight", rel(v, w).toFixed(1)) + w_("waypointSpeed", velDe(v, i))
        + w_("waypointHeadingParam", w_("waypointHeadingMode", modo) + w_("waypointHeadingAngle", modo === "smoothTransition" ? r.toFixed(1) : 0) + w_("waypointPoiPoint", "0.000000,0.000000,0.000000") + w_("waypointHeadingAngleEnable", modo === "smoothTransition" ? 1 : 0) + w_("waypointHeadingPathMode", "followBadArc"))
        + w_("waypointTurnParam", w_("waypointTurnMode", c.giro === "para" ? "toPointAndStopWithDiscontinuityCurvature" : "toPointAndPassWithContinuityCurvature") + w_("waypointTurnDampingDist", 0)) + w_("useStraightLine", recto ? 1 : 0) + gs + "</Placemark>"; }).join("");
    const t = Date.now();
    return {template:cab + w_("author", "fly") + w_("createTime", t) + w_("updateTime", t) + conf + "</Document></kml>",
      waylines:cab + conf + "<Folder>" + w_("templateId", 0) + w_("executeHeightMode", "relativeToStartPoint") + w_("waylineId", 0) + w_("distance", T.largo.toFixed(1)) + w_("duration", T.mision.toFixed(1)) + w_("autoFlightSpeed", c.vel) + pms + "</Folder></Document></kml>"};
  }
  const kmz = (v, base) => { const f = wpml(v, base); return zip([["wpmz/template.kml", f.template], ["wpmz/waylines.wpml", f.waylines]]); };
  // a mission saved by DJI Fly: {ns, dron, carga, enum}
  function leerBase(txt){ const m = k => (txt.match(new RegExp(`<wpml:${k}>[\\s\\S]*?</wpml:${k}>`)) || [])[0] || "", ns = (txt.match(/xmlns:wpml="([^"]+)"/) || [])[1], dron = m("droneInfo");
    if (!ns || !dron) throw new Error("Este archivo no corresponde a una misión guardada por DJI Fly."); return {ns, dron, carga:m("payloadInfo"), enum:+(dron.match(/droneEnumValue>(\d+)/) || [])[1]}; }

  // DJI KMZ → flight pieces {wps, cfg}
  function deWpml(txt){
    const doc = new DOMParser().parseFromString(txt, "application/xml"); if (doc.getElementsByTagName("parsererror").length) throw new Error("El archivo de la misión está dañado.");
    const T = (el, k) => el.getElementsByTagNameNS("*", k), t = (el, k) => T(el, k)[0]?.textContent.trim(), cfg = {}, wps = [], pide = [];
    const fin = t(doc, "finishAction"), rc = t(doc, "exitOnRCLost"); if (["goHome", "noAction", "autoLand", "gotoFirstWaypoint"].includes(fin)) cfg.fin = fin; cfg.rc = rc === "goContinue" ? rc : t(doc, "executeRCLostAction") || "goBack"; cfg.vel = +t(doc, "autoFlightSpeed") || 5;
    const alt = t(doc, "executeHeightMode"); if (alt === "WGS84") throw new Error("Esta misión usa alturas sobre el nivel del mar (drones empresariales). No se puede abrir aquí.");
    for (const pm of T(doc, "Placemark")) { const [lo, la] = (t(pm, "coordinates") || "").split(",").map(Number); if (!isFinite(la) || !isFinite(lo)) continue;
      const w = wp([la, lo], +t(pm, "executeHeight") || 0, "d", {ac:[]}), vel = +t(pm, "waypointSpeed"), i = wps.length; if (vel && Math.abs(vel - cfg.vel) > .01) w.v = vel;
      const hm = t(pm, "waypointHeadingMode"); if (hm === "smoothTransition" || hm === "fixed") w.r = n360(+t(pm, "waypointHeadingAngle") || 0); if (hm === "manually") cfg.rumbo = "libre";
      if (!i) { const tm = t(pm, "waypointTurnMode") || ""; cfg.giro = /Stop/.test(tm) ? "para" : t(pm, "useStraightLine") === "1" ? "pasa" : "curva"; }
      for (const a of T(pm, "action")) { const f = t(a, "actionActuatorFunc");
        if (f === "takePhoto") w.ac.push({t:"foto"}); else if (f === "startRecord") w.ac.push({t:"graba"}); else if (f === "stopRecord") w.ac.push({t:"para"}); else if (f === "hover") w.ac.push({t:"espera", v:+t(a, "hoverTime") || 1});
        else if (f === "rotateYaw") w.ac.push({t:"gira", v:n360(+t(a, "aircraftHeading") || 0)}); else if (f === "zoom") w.ac.push({t:"zoom", v:+((+t(a, "focalLength") || 24) / DRON.mm).toFixed(1)});
        else if (f === "gimbalRotate") { const g = +t(a, "gimbalPitchRotateAngle"); if (w.g == null && !w.ac.length) w.g = g; else w.ac.push({t:"inclina", v:g}); } else if (f === "gimbalEvenlyRotate") pide[i + 1] = +t(a, "gimbalPitchRotateAngle"); }
      if (w.g == null && pide[i] != null) w.g = pide[i]; if (w.g == null && i) w.g = wps[i - 1].g ?? null; wps.push(w); }
    if (!wps.length) throw new Error("La misión no tiene puntos."); return {wps, cfg};
  }

  // ---------- Litchi CSV ----------
  const LA = {espera:0, foto:1, graba:2, para:3, gira:4, inclina:5}, LB = Object.fromEntries(Object.entries(LA).map(([k, n]) => [n, k]));
  function csv(v){
    const f = n => +(+n).toFixed(2), cab = ["latitude", "longitude", "altitude(m)", "heading(deg)", "curvesize(m)", "rotationdir", "gimbalmode", "gimbalpitchangle", ...Array.from({length:15}, (_, i) => [`actiontype${i + 1}`, `actionparam${i + 1}`]).flat(),
      "altitudemode", "speed(m/s)", "poi_latitude", "poi_longitude", "poi_altitude(m)", "poi_altitudemode", "photo_timeinterval", "photo_distinterval"];
    return [cab.join(","), ...v.wps.map((w, i) => { const P = poiDe(v, w), acs = (w.ac || []).filter(a => LA[a.t] != null).slice(0, 15), int = t => (w.ac || []).find(a => a.t === t)?.v ?? -1;
      const cs = v.cfg.giro === "redondo" ? w.cs || 0 : v.cfg.giro === "curva" && i && i < v.wps.length - 1 ? Math.min(dist(w.p, v.wps[i - 1].p), dist(w.p, v.wps[i + 1].p)) * .45 : 0;
      return [w.p[0].toFixed(7), w.p[1].toFixed(7), f(w.h), f(rumboEn(v, i)), f(cs), 0, v.cfg.gim === "off" ? 0 : P && (w.poi || v.cfg.gim === "poi") ? 1 : 2, f(tiltEn(v, i)),
        ...Array.from({length:15}, (_, k) => { const a = acs[k]; return a ? [LA[a.t], a.t === "espera" ? Math.round(a.v * 1000) : a.t === "gira" ? Math.round(n360(a.v)) : a.t === "inclina" ? Math.round(a.v) : 0] : [-1, 0]; }).flat(),
        w.m === "s" ? 1 : 0, w.v || 0, P ? P.p[0].toFixed(7) : 0, P ? P.p[1].toFixed(7) : 0, P ? f(P.h) : 0, P ? (P.m === "s" ? 1 : 0) : 0, int("ftiempo"), int("fdist")].join(","); })].join("\r\n");
  }
  function deCsv(txt){
    const filas = txt.replace(/^\ufeff/, "").trim().split(/\r?\n/).map(l => l.split(",").map(s => s.trim().replace(/^"|"$/g, ""))), cab = filas.shift().map(s => s.toLowerCase()), col = k => cab.findIndex(c => c === k || c.startsWith(k + "("));
    if (col("latitude") < 0 || col("longitude") < 0) throw new Error("No es un CSV de Litchi: faltan las columnas latitude y longitude.");
    const pie_ = k => /\(ft\)/.test(cab[col(k)] || "") ? .3048 : 1, uv = /mph/.test(cab[col("speed")] || "") ? .44704 : /km/.test(cab[col("speed")] || "") ? 1 / 3.6 : 1, pois = [], wps = []; let redondo = false;
    for (const F of filas) { const n = (k, d = 0) => { const i = col(k), x = i < 0 ? NaN : parseFloat(F[i]); return isFinite(x) ? x : d; }, la = n("latitude", NaN), lo = n("longitude", NaN); if (!isFinite(la) || !isFinite(lo)) continue;
      const w = wp([la, lo], +(n("altitude", 30) * pie_("altitude")).toFixed(1), n("altitudemode") === 1 ? "s" : "d", {ac:[]}); if (col("heading") >= 0) w.r = n360(n("heading"));
      const cs = n("curvesize") * pie_("curvesize"); if (cs > .2) { w.cs = +cs.toFixed(1); redondo = true; } if (n("speed") > 0) w.v = +(n("speed") * uv).toFixed(1);
      const gm = n("gimbalmode"); if (gm === 2) w.g = n("gimbalpitchangle");
      const pl = n("poi_latitude"), po = n("poi_longitude"); if (pl || po) { let P = pois.find(q => Math.abs(q.p[0] - pl) < 1e-6 && Math.abs(q.p[1] - po) < 1e-6); if (!P) pois.push(P = {id:uid(), n:"POI " + (pois.length + 1), p:[pl, po], h:+(n("poi_altitude") * pie_("poi_altitude")).toFixed(1), m:n("poi_altitudemode") === 1 ? "s" : "d"}); if (gm === 1) w.poi = P.id; }
      for (let k = 1; k <= 15; k++) { const t = LB[n("actiontype" + k, -1)], p = n("actionparam" + k); if (t) w.ac.push(t === "espera" ? {t, v:p / 1000} : t === "gira" || t === "inclina" ? {t, v:p} : {t}); }
      if (n("photo_timeinterval", -1) > 0) w.ac.push({t:"ftiempo", v:n("photo_timeinterval")}); if (n("photo_distinterval", -1) > 0) w.ac.push({t:"fdist", v:n("photo_distinterval")}); wps.push(w); }
    if (!wps.length) throw new Error("El CSV no tiene puntos."); return {wps, pois, cfg:{giro:redondo ? "redondo" : "pasa"}};
  }

  // ---------- KML for Google Earth: the line at its real height, the points and a tour ----------
  function kml(v){
    const C = camino(v), T = tiempos(v, C), z0 = v.dz ?? 0, abs = v.dz != null, modo = `<altitudeMode>${abs ? "absolute" : "relativeToGround"}</altitudeMode>`, pt = (p, h) => `${p[1].toFixed(7)},${p[0].toFixed(7)},${(h + z0).toFixed(1)}`;
    const n = Math.min(120, Math.max(2, Math.round(T.mision / 4))), vista = [];
    for (let k = 0; k <= n; k++) { const e = estado(v, C, T, T.mision * k / n); if (e) vista.push(`<gx:FlyTo><gx:duration>${(T.mision / n).toFixed(2)}</gx:duration><gx:flyToMode>smooth</gx:flyToMode><Camera><longitude>${e.p[1].toFixed(7)}</longitude><latitude>${e.p[0].toFixed(7)}</latitude><altitude>${(e.h + z0).toFixed(1)}</altitude><heading>${e.r.toFixed(1)}</heading><tilt>${(90 + e.g).toFixed(1)}</tilt>${modo}</Camera></gx:FlyTo>`); }
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>${x(v.n)}</name>`
      + (v.desp ? `<Placemark><name>Despegue</name><Point><coordinates>${v.desp[1]},${v.desp[0]},0</coordinates></Point></Placemark>` : "")
      + `<Placemark><name>Ruta del dron</name><Style><LineStyle><color>ff00a5ff</color><width>4</width></LineStyle><PolyStyle><color>4000a5ff</color></PolyStyle></Style><LineString><extrude>1</extrude>${modo}<coordinates>${C.map(q => pt(q.p, q.h)).join(" ")}</coordinates></LineString></Placemark>`
      + `<Folder><name>Puntos</name>${v.wps.map((w, i) => `<Placemark><name>${i + 1}</name><description>${x(`${Math.round(rel(v, w))} m sobre el despegue, ${Math.round(agl(v, w))} m sobre el suelo`)}</description><Point>${modo}<coordinates>${pt(w.p, rel(v, w))}</coordinates></Point></Placemark>`).join("")}</Folder>`
      + (v.pois.length ? `<Folder><name>Puntos de interés</name>${v.pois.map(p => `<Placemark><name>${x(p.n)}</name><Point><coordinates>${p.p[1]},${p.p[0]},0</coordinates></Point></Placemark>`).join("")}</Folder>` : "")
      + `<gx:Tour><name>Simular el vuelo</name><gx:Playlist>${vista.join("")}</gx:Playlist></gx:Tour></Document></kml>`;
  }

  // ---------- whole mission: move, turn, scale, reverse ----------
  const centro = v => { const P = v.wps.map(w => w.p); return [(Math.min(...P.map(p => p[0])) + Math.max(...P.map(p => p[0]))) / 2, (Math.min(...P.map(p => p[1])) + Math.max(...P.map(p => p[1]))) / 2]; };
  function transformar(v, {dn = 0, de = 0, giro = 0, escala = 1}){
    const c = centro(v), L = local(c), a = -giro * rad, f = p => { const [px, py] = L.a(p), qx = (px * Math.cos(a) - py * Math.sin(a)) * escala + de, qy = (px * Math.sin(a) + py * Math.cos(a)) * escala + dn; return r7(L.de([qx, qy])); };
    for (const w of v.wps) { w.p = f(w.p); if (w.r != null) w.r = +n360(w.r + giro).toFixed(1); if (w.cs) w.cs = +(w.cs * escala).toFixed(1); delete w.z; delete w.k; }
    for (const q of v.pois) { q.p = f(q.p); delete q.z; } v.comps = {};
  }
  function invertir(v){ v.wps.reverse(); for (const w of v.wps) { delete w.k; if (w.r != null && v.cfg.rumbo === "ruta") w.r = n360(w.r + 180); w.ac = (w.ac || []).map(a => a.t === "graba" ? {t:"para"} : a.t === "para" ? {t:"graba"} : a); } v.comps = {}; }

  return {DRON, CFG, ACC, LEY, MAXWP, dist, rumbo, mover, n360, n180, r7, uid, rel, agl, huella, gsd, alturaDeGsd, separa, poiDe, rumboEn, tiltEn, sigueRuta, camino, tiempos, utilMin, nFotos, estado, pie, wp, anguloIdeal, generar,
    seguirTerreno, partes, perfil, revisar, compat, zip, wpml, kmz, leerBase, deWpml, csv, deCsv, kml, centro, transformar, invertir};
})();
