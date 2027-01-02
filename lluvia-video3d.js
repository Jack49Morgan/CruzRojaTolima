/* 🧊 El video de la lluvia en 3D (Visor de lluvia 3D, Jack 2027-01-01): las mismas escenas, paneles y fuentes de lluvia-compartir.js, con el mapa en relieve.
   Lo carga lluvia-compartir.js solo cuando se pide. Usa el mapa que ya está abierto, detrás de la ventana: uno segundo gastaría el doble de memoria en un iPad.
     En el suelo · el relieve propio del SAT a escala real (1×), con la lluvia acumulada en los colores de la leyenda
     En el aire  · las gotas (gotas3d.js) donde NOAA estima lluvia a esa hora y, si se piden, las nubes (nubes3d.js). La nota «Real / Dibujo» va siempre con ellas (regla de Jack)
   🎥 La cámara sigue la lluvia, como la cámara automática de las simulaciones: busca dónde llueve más fuerte en cada momento (promedio de unos 13 km a la redonda), se queda con
   esa tormenta mientras siga y solo cambia si otra es bastante más fuerte o si esta se acaba. Entre una y otra se aleja, para que no maree. Si no llueve, muestra toda la zona.
   Uso: LluviaVideo3D.montar(X) → {c, listo(t) (antes de cada cuadro), pinta(g), nombres(g, …), nota(g), ahora(s), fin()} */
window.LluviaVideo3D = (() => {
"use strict";
const AN = 480, AL = 580, ALTO = 1300, H = 36e5, RUMBO = 20;   // size of the map in CSS pixels; fixed height the camera looks at, so it does not jump with the ground
const suave = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, mez = (a, b, f) => a + (b - a) * f, lim01 = v => Math.max(0, Math.min(1, v));
const giro = t => 7 * Math.sin(t * .17);   // the slow turn of the camera

async function montar(X){
  const {V, D, E, RT, NORMAL, PASO, W, H:A, K, dice, sigueVivo} = X, m = V.m, el = m.getContainer(), sigue = D.v.cam === "sigue", nub = !!D.v.nubes;
  const antes = {css:el.getAttribute("style") || "", pr:m.getPixelRatio(), cam:{center:m.getCenter(), zoom:m.getZoom(), pitch:m.getPitch(), bearing:m.getBearing()}, vis:new Map()}, capas = [], fuentes = [];
  let n3 = null, g3 = null, ms = 0, cerrado = false;
  function fin(){ if (cerrado) return; cerrado = true; n3?.quitar(); g3?.quitar(); for (const k of capas) if (m.getLayer(k)) m.removeLayer(k); for (const k of fuentes) { const q = m.getSource(k); if (!q) continue; const t = q.texture, l = q.canvas; m.removeSource(k); t?.destroy(); q.texture = null; if (l && l !== X.pic) l.width = l.height = 1; }   // MapLibre does not give this memory back by itself
    for (const [k, v] of antes.vis) if (m.getLayer(k)) m.setLayoutProperty(k, "visibility", v); el.setAttribute("style", antes.css); m.setCenterClampedToGround(true); m.setPixelRatio(antes.pr); m.resize(); V.grabar(false); m.jumpTo(antes.cam); }
  try {
    V.grabar(true);
    for (const id of m.style._order.slice()) { if (/^(corte|corte-l|paredes)$/.test(id)) continue; const v = m.getLayoutProperty(id, "visibility") || "visible"; if (v !== "none") { antes.vis.set(id, v); m.setLayoutProperty(id, "visibility", "none"); } }
    for (const [a, b] of Object.entries({position:"absolute", inset:"0 auto auto 0", width:AN + "px", height:AL + "px"})) el.style.setProperty(a, b, "important"); m.setPixelRatio(W / AN); m.resize(); m.setCenterClampedToGround(false);

    // ---------- the ground ----------
    const lamina = (id, c, [w, s, e, n], op = 1) => { m.addSource(id, {type:"canvas", canvas:c, coordinates:[[w, n], [e, n], [e, s], [w, s]], animate:false}); fuentes.push(id); m.addLayer({id, type:"raster", source:id, paint:{"raster-fade-duration":0, "raster-opacity":op, "raster-resampling":/suelo/.test(id) ? "linear" : "nearest"}}, "corte-l"); capas.push(id); };
    const suelo = async (id, b, alto, k, borroso) => { const [x0, x1, y0, y1] = [X.mx(b[0]), X.mx(b[2]), X.my(b[1]), X.my(b[3])], mpp = (y1 - y0) / alto, c = {cx:(x0 + x1) / 2, cy:(y0 + y1) / 2, mpp, w:Math.round((x1 - x0) / mpp), h:alto}, s = await X.fondo(c, D, k, V.ligero ? 1.5 : 1), g = s.getContext("2d");
      if (borroso) { g.globalCompositeOperation = "destination-in"; for (const [a, d] of [[c.w, 0], [0, c.h]]) { const q = g.createLinearGradient(0, 0, a, d); for (const [p, col] of [[0, "#0000"], [.08, "#000"], [.92, "#000"], [1, "#0000"]]) q.addColorStop(p, col); g.fillStyle = q; g.fillRect(0, 0, c.w, c.h); } } lamina(id, s, X.cajaDe(c)); };
    dice("Dibujando el relieve…"); const T = X.TOL, z = D.z.b, kmZ = Math.max((z[3] - z[1]) * 111, (z[2] - z[0]) * 111);
    await suelo("v3-suelo", [T[0] - .03, T[1] - .03, T[2] + .03, T[3] + .03], V.ligero ? 2048 : 3584, V.ligero ? 2 : 3.2);
    if (kmZ < 90 && D.z.k !== "tol") { const r = Math.max(kmZ, 22) / 111 * .95, x = (z[0] + z[2]) / 2, y = (z[1] + z[3]) / 2; await suelo("v3-sueloz", [x - r, y - r, x + r, y + r], V.ligero ? 1280 : 2048, V.ligero ? 2.4 : 3.6, true); }
    const I = V.idx(), R = V.recorte(), rl = X.lienzoDe(I.nx, I.ny), rg = rl.getContext("2d"), OP = .78; lamina("v3-lluvia", rl, I.bbox, 0); if (D.pro) lamina("v3-pro", X.cuadrosW(D), X.cajaW(), 0);
    if (D.z.k !== "tol") { m.addSource("v3-zona", {type:"geojson", data:{type:"Feature", properties:{}, geometry:D.z.g}}); fuentes.push("v3-zona"); for (const [id, col, w] of [["v3-zona-b", "#fff", 4.6], ["v3-zona-r", "#c8102e", 2.3]]) { m.addLayer({id, type:"line", source:"v3-zona", layout:{"line-join":"round"}, paint:{"line-color":col, "line-width":w}}, "corte-l"); capas.push(id); } }
    const sube = id => { const q = m.getSource(id); q.play(); q.pause(); m.terrain.tileManager.freeRtt(); }, opa = {}, opaco = (id, v) => { v = Math.round(v * 50) / 50; if (opa[id] === v || !m.getLayer(id)) return; opa[id] = v; m.setPaintProperty(id, "raster-opacity", v); };
    let puesta = ""; const ponLluvia = (clave, f) => { if (clave === puesta) return; puesta = clave; const q = f(); rg.clearRect(0, 0, rl.width, rl.height); rg.drawImage(q, 0, 0); sube("v3-lluvia"); };

    // ---------- clouds and drops: only NOAA's images of each step ----------
    const cae = E.find(e => e.k === "cae"), pasos = cae ? D.pasos : [], cua = pasos.map(p => R.frames.find(f => f.t === p.f + "r")), NADA = {t:"nada", p:[], ms:0}, J = {...R, cache:{size:0, has:() => true, set(){}, get:async k => k.startsWith("nada") ? null : R.cache.get(k)}}, campo = [];
    if (cae) { const cola = pasos.map((_, i) => i), reloj = () => ms; let q = 0;
      await Promise.all(Array.from({length:V.ligero ? 3 : 6}, async () => { for (let i; (i = cola.shift()) !== undefined && sigueVivo();) { const f = cua[i]; if (f) { campo[i] = await GoesProd.field(R, f.t, "rr2"); if (nub) await Promise.all([GoesProd.field(R, f.t, f.p.includes("ht2") ? "ht2" : "ht"), GoesProd.field(R, f.t, "tb")]); } dice(`Reuniendo las imágenes de NOAA… ${Math.round(++q / pasos.length * 100)} %`, q / pasos.length); } }));
      if (nub) { n3 = Nubes3D.crear(m, {id:"v3-nubes", reloj}); if (n3.error()) throw new Error(n3.error()); n3.opacidad(0); } g3 = Gotas3D.crear(m, {id:"v3-gotas", antes:"v3-nubes", ritmo:true, color:false, ralo:.3, tono:"#1b6bff", reloj}); if (g3.error()) throw new Error(g3.error()); await g3.ver(J, NADA, 0); }

    // ---------- where it rains hardest in each step ----------
    const KX = 111.32 * Math.cos(4.2 * Math.PI / 180), KY = 110.57, km = (a, b) => Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY), cen = c => [I.bbox[0] + (c % I.nx + .5) * I.step, I.bbox[3] - (Math.floor(c / I.nx) + .5) * I.step];
    const foco = []; if (cae) { const RA = 6, W_ = []; for (let y = -RA; y <= RA; y++) for (let x = -RA; x <= RA; x++) if (x * x + y * y <= RA * RA) W_.push(y * I.nx + x); const a = new Float32Array(I.nx * I.ny), MIN = .35, quieto = Math.ceil(2.6 / PASO); let va = null, desde = -99, sin = 0, nom = "", nomI = -99;
      pasos.forEach((p, i) => { const h = (p.t - p.de) / H || 1 / 6, ant = pasos[i - 1]; a.fill(0); for (const c of D.C) { const v = (p.ac(c) - (ant ? ant.ac(c) : 0)) / h; if (v > 0) a[c] = v; }
        const pro = D.C.filter(c => a[c] > 0).map(c => { let s = 0; for (const o of W_) s += a[c + o] || 0; return [c, s / W_.length]; }).sort((x, y) => y[1] - x[1]), mejor = pro[0]?.[1] >= MIN ? pro[0] : null, cerca = va && pro.find(q => km(cen(q[0]), va) < 32), vive = cerca?.[1] >= MIN * .6;
        let el_ = null; if (vive && !(mejor && mejor[1] > cerca[1] * 1.6 && i - desde >= quieto)) el_ = cerca; else if (mejor && (!va || km(cen(mejor[0]), va) < 32 || i - desde >= quieto)) { el_ = mejor; if (!va || km(cen(mejor[0]), va) > 32) desde = i; }   // never from one end to the other right after arriving
        if (el_) { const o = cen(el_[0]); let x = 0, y = 0, w = 0; for (const c of D.C) if (a[c] > 0) { const q = cen(c); if (km(q, o) < 20) { x += q[0] * a[c]; y += q[1] * a[c]; w += a[c]; } } va = [x / w, y / w]; sin = 0; } else if (++sin > 2) va = null;
        // the nearest town is kept for a moment, so the name does not change with every image
        const f = campo[i]; let mx = 0; if (va && f) for (const c of D.C) if (f[c] > mx && km(cen(c), va) < 25) mx = f[c];
        if (va) { const T_ = Object.entries(V.lim.cab).map(([n, [la, lo]]) => [n, km([lo, la], va)]).sort((x, y) => x[1] - y[1]), ya = T_.find(x => x[0] === nom); if (!ya || ya[1] > T_[0][1] + 4 && i - nomI >= quieto || ya[1] > 30) { nom = T_[0][0]; nomI = i; } }
        foco.push(va && {p:va, mmh:mx, n:nom}); }); }

    // ---------- the camera ----------
    const LL = maplibregl.LngLat;
    // the place from which some points fill a part of the picture [x0, y0, x1, y1], from 0 to 1
    function encaja(pts, {b = RUMBO, p = 52, r = [.06, .13, .94, .88]}){ m.jumpTo({elevation:ALTO}); const t = m.transform.clone(), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), [x0, y0, x1, y1] = [r[0] * AN, r[1] * AL, r[2] * AN, r[3] * AL]; t.setMaxPitch?.(80); t.setBearing(b); t.setPitch(p); t.setCenter(new LL((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)); t.setZoom(8);
      for (let i = 0; i < 9; i++) { const P = pts.map(q => t.locationToScreenPoint(LL.convert(q))), a = Math.min(...P.map(q => q.x)), d = Math.max(...P.map(q => q.x)), c = Math.min(...P.map(q => q.y)), e = Math.max(...P.map(q => q.y));
        t.setCenter(t.screenPointToLocation(new maplibregl.Point((a + d) / 2 - ((x0 + x1) / 2 - AN / 2), (c + e) / 2 - ((y0 + y1) / 2 - AL / 2)))); t.setZoom(t.zoom + Math.log2(Math.min((x1 - x0) / (d - a), (y1 - y0) / (e - c)))); }
      return {lo:t.center.lng, la:t.center.lat, z:Math.min(t.zoom, 11.5), b, p}; }
    const raro = (v, n) => { const k = Math.max(1, Math.floor(v.length / n)); return v.filter((_, i) => i % k === 0); }, polis = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates, orilla = g => raro(polis(g).flatMap(p => p[0]), 160), abre_ = (b, k) => { const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, dx = Math.max((b[2] - b[0]) / 2, k / 2 / KX), dy = Math.max((b[3] - b[1]) / 2, k / 2 / KY); return [[x - dx, y - dy], [x + dx, y - dy], [x + dx, y + dy], [x - dx, y + dy]]; };
    const tol = orilla(V.lim.dep), zona = D.z.k === "tol" ? tol : kmZ < 22 ? abre_(z, 22) : orilla(D.z.g), cP = D.rutas.length ? [...zona, ...raro(D.rutas.flatMap(r => r.pts), 200).map(q => [q[0], q[1]])] : zona;
    const pT = encaja(tol, {}), pZ = D.z.k === "tol" ? pT : encaja(zona, {p:54}), pR = encaja(cP, {p:48}), pF = encaja(zona, {p:50, r:[.08, .04, .92, .46]}), zF = encaja(abre_([-75.3, 4, -75.3, 4], 62), {p:56}).z;
    const mezP = (a, b, f) => { const e = suave(f), z0 = 2 ** -a.z, z1 = 2 ** -b.z, z_ = mez(a.z, b.z, e), w = Math.abs(a.z - b.z) < 1e-4 ? e : (z0 - 2 ** -z_) / (z0 - z1); return {lo:mez(a.lo, b.lo, w), la:mez(a.la, b.la, w), z:z_, b:mez(a.b, b.b, e), p:mez(a.p, b.p, e)}; };
    // the way of the camera while it rains: a spring that goes after the storm, seen a little before, so it arrives in time. One pose every 1/24 s
    const destino = s => { const i = Math.min(pasos.length - 1, Math.floor((s + .7) / PASO)), f = foco[i]; return s > pasos.length * PASO || !f ? pZ : {lo:f.p[0], la:f.p[1], z:Math.max(zF, pZ.z), p:56, b:RUMBO}; }, via = [], CERCA = 2 ** -zF;
    if (cae && sigue) { const q = {...destino(0)}, v = {lo:0, la:0, z:0, p:0}, w = 1.9, dt = 1 / 24; for (let s = 0; s <= cae.d + dt; s += dt) { via.push({...q}); const d = destino(s), lejos = km([q.lo, q.la], [d.lo, d.la]); for (const k in v) { const o = k === "z" ? d.z - Math.max(0, Math.min(1.1, Math.log2(Math.max(lejos, 1) / 38))) : d[k]; v[k] += (w * w * (o - q[k]) - 2 * w * v[k]) * dt; q[k] += v[k] * dt; } } }
    const llega = {ini:via[0] || pZ, cae:via.at(-1) || pZ, rio:pR, pro:pZ, fin:pF}, sale = {}; E.forEach((e, i) => { sale[e.k] = i ? llega[E[i - 1].k] : pT; });
    const pose = (k, s) => k === "cae" ? via[Math.min(via.length - 1, Math.round(s * 24))] || pZ : mezP(sale[k], llega[k], k === "ini" ? (s - 1.2) / 2.3 : (s - .2) / (k === "rio" ? 2.4 : 1.8));
    const donde = t => { const e = E.find(q => t < q.b) || E.at(-1), k = e.k; return {k, s:(t - e.a) * (k === "cae" ? 1 : NORMAL[k] / RT[k])}; };

    // ---------- one frame ----------
    const bf = X.lienzoDe(W, A), bg = bf.getContext("2d"), cielo = bg.createLinearGradient(0, 0, 0, A); cielo.addColorStop(0, "#b9d0e4"); cielo.addColorStop(.55, "#e3ecf2"); cielo.addColorStop(1, "#cfd9df");
    const copia = () => { bg.fillStyle = cielo; bg.fillRect(0, 0, W, A); bg.drawImage(m.getCanvas(), 0, 0, W, A); }, espera = x => new Promise(ok => setTimeout(ok, x));
    let ip = -1, aire = 0, prim = true, tu = -9;
    async function listo(t){ const {k, s} = donde(t); ms = t * 1000;
      if (k === "cae") { const u = s / PASO, i = Math.min(pasos.length - 1, Math.floor(u)), cola = s - pasos.length * PASO; ponLluvia(`${i}|${u >= pasos.length ? 1 : Math.round(suave((u - i) / .8) * 6)}`, () => u >= pasos.length ? X.pic : X.mezclada(i, suave((u - i) / .8))); opaco("v3-lluvia", OP);
        aire = lim01(s / .6) * (1 - suave(cola / .9)); n3?.opacidad(.12 * aire);
        const j = cola > 0 ? -2 : i; if (j !== ip) { ip = j; const f = j < 0 ? NADA : cua[j] || NADA, x = PASO * 800; await Promise.all([j >= 0 && cua[j] && n3?.ver(J, cua[j], x), g3.ver(J, f, x)]); } }
      else { if (ip !== -1) { ip = -1; await g3?.ver(J, NADA, 0); } aire = 0; n3?.opacidad(0); if (X.LL) ponLluvia("todo", () => X.pic);
        const f = k === "pro" ? suave((s - .3) / 1.1) : k === "fin" && D.pro ? X.LL ? 1 - suave(s / 1.2) : 1 : 0; opaco("v3-pro", OP * f); opaco("v3-lluvia", !X.LL ? 0 : k === "ini" ? OP * (1 - suave((s - 3) / .6)) : OP * (k === "rio" ? .8 : 1) * (1 - f)); }
      const q = pose(k, s); m.jumpTo({center:[q.lo, q.la], zoom:q.z, bearing:q.b + giro(t), pitch:q.p, elevation:ALTO}); m.redraw();
      if (prim || !m.areTilesLoaded()) { const a = performance.now(), tope = prim ? 12e3 : 2500; do { await espera(25); m.redraw(); } while ((!m.areTilesLoaded() || prim && performance.now() - a < 500) && performance.now() - a < tope && sigueVivo()); prim = false; if (X.LL || D.pro) m.terrain.tileManager.freeRtt(); m.redraw(); }
      copia(); }

    // ---------- over the picture ----------
    const c = {w:W, h:A, caja:[-180, -85, 180, 85], p(lo, la){ const q = m.project([lo, la]); return [q.x * W / AN, q.y * W / AN]; }}, ve = new Map();
    // names of towns over their dot. The ones already there go first, and each comes and goes softly
    function nombres(g, t, lista, libre){ const dt = Math.abs(t - tu) > .3 ? 9 : t - tu; tu = t; const ya = libre.slice(), hoy = new Map(); for (const q of lista) hoy.set(q.n, q); for (const [n, v] of ve) if (!hoy.has(n)) hoy.set(n, {...v.q, fuera:true});
      const L = [...hoy.values()].sort((a, b) => !!b.ya - !!a.ya || (ve.get(b.n)?.v ? 1 : 0) - (ve.get(a.n)?.v ? 1 : 0) || (a.o || 0) - (b.o || 0)); for (const q of L) { const e = ve.get(q.n) || {a:0}, [x, y] = c.p(q.lo, q.la); X.letra(g, 12 * K, 700); const w = g.measureText(q.n).width; let ws = 0; if (q.sub) { X.letra(g, 10.5 * K, 600); ws = g.measureText(q.sub).width; } const an = Math.max(w, ws), al = (q.sub ? 27 : 15) * K, b = [x - an / 2 - 6, y - 7 * K - al, x + an / 2 + 6, y + 5 * K];
        e.v = !q.fuera && b[0] > 4 && b[2] < W - 4 && b[1] > 4 && b[3] < A - 60 && !ya.some(r => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]); if (e.v) ya.push(b); e.q = q; e.a = lim01(e.a + (e.v ? dt : -dt) * 3.5); ve.set(q.n, e); if (!e.a) { if (q.fuera) ve.delete(q.n); continue; }
        g.globalAlpha = e.a; X.pueblo(g, x, y, K); X.letra(g, 12 * K, 700); X.halo(g, q.n, x - w / 2, y - (q.sub ? 19 : 7.5) * K, "#1c2830", 3.4 * K); if (q.sub) { X.letra(g, 10.5 * K, 600); X.halo(g, q.sub, x - ws / 2, y - 7.5 * K, "#44505a", 3.2 * K); } g.globalAlpha = 1; } }
    // a ring on the storm the camera is following. It slides from one image to the next, and fades when the camera goes to another storm
    const anillo = s => { const u = s / PASO, i = Math.floor(u), a = foco[i], b = foco[i + 1], f = suave(u - i); if (!sigue || !a || a.mmh < .5 || u >= pasos.length) return null; const junto = b && b.mmh >= .5 && km(a.p, b.p) < 32, z_ = foco[i - 1], viene = z_ && z_.mmh >= .5 && km(a.p, z_.p) < 32; return {p:junto ? [mez(a.p[0], b.p[0], f), mez(a.p[1], b.p[1], f)] : a.p, al:Math.min(viene ? 1 : suave((u - i) * 2), junto ? 1 : suave((1 - u + i) * 2))}; };
    let arriba = false; const ladoFoco = (s, y) => { const n = foco[Math.floor(s / PASO)]?.n, k = V.lim.cab[n]; if (k) { const d = c.p(k[1], k[0])[1] - y; if (d > 12) arriba = true; else if (d < -12) arriba = false; } return arriba; };   // away from the name of the town
    function foco_(g, s){ const q = anillo(s); if (!q || q.al <= .01) return; const [x, y] = c.p(...q.p), t = "Llueve más fuerte"; g.globalAlpha = q.al; for (const [col, w] of [["#fff", 5], ["#0b2a5b", 2.6]]) { g.strokeStyle = col; g.lineWidth = w * K; g.beginPath(); g.ellipse(x, y, 25 * K, 17 * K, 0, 0, 7); g.stroke(); } X.letra(g, 11 * K, 700); X.halo(g, t, x - g.measureText(t).width / 2, ladoFoco(s, y) ? y - 21 * K : y + 30 * K, "#0b2a5b", 3.4 * K); g.globalAlpha = 1; }
    const cajaFoco = s => { const q = anillo(s); if (!q) return []; const [x, y] = c.p(...q.p); return [ladoFoco(s, y) ? [x - 56 * K, y - 33 * K, x + 56 * K, y - 18 * K] : [x - 56 * K, y + 19 * K, x + 56 * K, y + 34 * K]]; };
    // what is measured and what is only drawn, while there is something drawn in the air
    const LN = [`Suelo: lluvia acumulada. Gotas: donde llueve a esa hora.`, `Real (NOAA): dónde y cuánto llueve${nub ? ", cima de las nubes" : ""}.`, `Dibujo: las gotas${nub ? ", textura y espesor de las nubes" : ""}.`], NY = A - 158;
    function nota(g){ if (aire <= .02) return; g.globalAlpha = aire; X.letra(g, 19, 500); const w = Math.max(...LN.map(t => g.measureText(t).width)) + 24; X.redondo(g, 10, NY, w, 74, 8); g.fillStyle = "rgba(255,255,255,.88)"; g.fill(); g.fillStyle = "#222"; LN.forEach((t, i) => g.fillText(t, 22, NY + 22 + i * 22)); g.globalAlpha = 1; }
    return {c, listo, pinta:g => g.drawImage(bf, 0, 0), nombres, foco:foco_, cajaFoco, nota, sigue, fin, donde, cajaNota:() => aire > .02 ? [0, NY - 6, 520, A] : [0, A - 84, W, A], ahora:s => { const f = foco[Math.min(pasos.length - 1, Math.floor(s / PASO))]; return f?.mmh >= .5 ? f : null; }, focos:foco, via};   // focos: tests
  } catch (e) { fin(); throw e; }
}
return {montar};
})();
