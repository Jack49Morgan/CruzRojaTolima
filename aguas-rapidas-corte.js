/* 🌊 Aguas rápidas, vista de lado: el hueco (hidráulico) detrás de una roca y la presa de baja altura.
   Con el caudal por metro de ancho q y la profundidad aguas abajo yt:
   · carga sobre la cresta H = (q/1,705)^(2/3) (vertedero de cresta ancha, flujo crítico); energía → chorro al pie y1, V1;
   · profundidad conjugada y2 = y1/2·(√(1+8·F1²) − 1) (Bélanger). Comparar yt con y2 da los cuatro casos de Leutheusser y Fan (A alejado, B óptimo, C sumergido, D ahogado);
   · velocidad de regreso en la superficie (caso C): ajuste de Leutheusser y Fan (2001) citado en Water 15(6):1032 (2023); cambio a D cuando (H+P)/yt ≤ 1,10 (Leutheusser y Fan, 1995).
   La forma de la superficie, la distancia al borboteo y el reparto de la velocidad con la profundidad son ilustrativos; el agua dibujada conserva la masa (función de corriente). */
"use strict";
const RioCorte = (() => {
const G = 9.81;
function hidraulica(q, yt, P){
  const H = Math.pow(q / 1.705, 2 / 3), E = P + H; let a = 1e-3, b = Math.pow(q * q / G, 1 / 3);
  for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (m + q * q / (2 * G * m * m) > E) a = m; else b = m; }
  const y1 = (a + b) / 2, V1 = q / y1, F = V1 / Math.sqrt(G * y1), y2 = y1 / 2 * (Math.sqrt(1 + 8 * F * F) - 1);
  let caso = yt < y2 * .95 ? "A" : yt <= y2 * 1.05 ? "B" : E / yt <= 1.10 ? "D" : "C", Vs = 0;
  if (caso === "C" || caso === "B") { const w = Math.max(2 * yt / y1, 2 * y2 / y1), al = 39.2 / Math.sqrt(F), dE = y1 / 2 * (2 - w + F * F * (1 - 4 / (w * w)));
    Vs = dE > 0 ? V1 * Math.cbrt(16 * dE / (y1 * al * w * F * F)) : 0; }
  return {H, y1, V1, F, y2, caso, Vs, yt, P, q};
}
const sua = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mez = (a, b, t) => a + (b - a) * t;

function crear(cv){
  const c = cv.getContext("2d"); let W = 0, Hp = 0, dpr = 1, tipo = "presa", d = null, t = 0, parts = [], nad = null, esp = [];
  let xb = 0, x0 = 0, xj = 0, izq = 0, der = 0, abajo = 0;               // borboteo, entrada del chorro al agua, inicio del resalto; márgenes de los paneles
  const X0 = -9, X1 = 32;
  let fondo, sup, B;
  function arma(q, yt, P){
    d = hidraulica(q, yt, P);
    const pie = tipo === "presa" ? P * 1.0 + .35 : 2.1, D = d.caso === "D";
    fondo = tipo === "presa" ? x => x < -.5 ? 0 : x < 0 ? P * sua(-.5, -.05, x) : P * (1 - sua(.15, pie, x)) : x => { const r = Math.abs(x) / 2.1; return r < 1 ? P * Math.sqrt(1 - r ** 3.2) : 0; };
    const yc = Math.pow(q * q / G, 1 / 3), arr = P + d.H;
    const L = d.caso === "A" ? Math.min(9, 1.5 + 14 * (d.y2 - yt) / d.y2) : 0;
    const chorro = x => x < 0 ? mez(arr, P + yc, sua(-1.7, 0, x)) : fondo(x) + mez(yc, d.y1, sua(0, pie, x));          // embalse, cresta y lámina por la cara
    x0 = pie; if (d.caso === "B" || d.caso === "C") { for (let x = .1; x < pie + 2; x += .02) if (chorro(x) < yt * .93) { x0 = x; break; } }
    xj = d.caso === "A" ? pie + L : x0; xb = xj + 3.2 * yt * (d.caso === "A" ? .8 : 1);
    if (D) sup = x => { const hondo = arr - yt, xs = tipo === "presa" ? .8 : 1.2; return mez(arr, yt, sua(-1.5, xs + 1, x)) - hondo * .7 * Math.exp(-(((x - xs) / 1.1) ** 2)) + (x > xs ? hondo * .9 * Math.cos((x - xs - 2.2) * 2 * Math.PI / 4.4) * Math.exp(-(x - xs) / 7) * sua(xs, xs + 1.5, x) : 0) + (tipo === "roca" ? .42 * Math.exp(-(yt - P) / 1.6) * Math.exp(-(((x - 1.4 - (yt - P) * .75) / .95) ** 2)) : 0); };   // la almohada: más lejos y más baja mientras más honda esté la roca
    else sup = x => { if (x < xj - .02) return x > pie ? d.y1 * (1 + .04 * (x - pie) / Math.max(1, L)) : chorro(x);
      const s = (x - xj) / (xb - xj), sube = d.caso === "A" ? mez(d.y1 * 1.05, yt, sua(0, .75, s)) : yt * mez(.9, 1, sua(0, .7, s));
      return sube + yt * .09 * Math.exp(-(((s - 1) / .3) ** 2)); };
    const B0 = D ? -.55 : d.caso === "A" ? 1.35 : 1 + Math.max(.25, d.Vs * yt / q);
    B = D ? x => x < .3 ? -.05 : B0 * sua(.3, 3, x) * Math.exp(-Math.max(0, x - 6) / 9) : x => { if (x < xj) return -.08; const s = (x - xj) / (xb - xj); return s < 1 ? mez(-.08, mez(B0, 1, s ** 1.6), sua(0, .12, s)) : mez(-.12, 1, Math.exp(-(s - 1) * 1.7)); };
  }
  const psi = (x, z) => { const zb = fondo(x), e = sup(x), s = (z - zb) / Math.max(.03, e - zb); return d.q * (s + B(x) * (s - s * s)); };
  const vel = (x, z) => { const e = .015; return [(psi(x, z + e) - psi(x, z - e)) / (2 * e), -(psi(x + e, z) - psi(x - e, z)) / (2 * e)]; };
  const nace = (p, borde) => { p.x = borde ? X0 : X0 + Math.random() * (X1 - X0); const zb = fondo(p.x), e = sup(p.x); p.z = zb + (e - zb) * (.03 + .94 * Math.random()); p.h = []; p.vida = 3 + Math.random() * 9; };
  let esc = 40, ox = 0, oz = 0;
  const px = x => ox + (x - X0) * esc, pz = z => oz - z * esc;
  function medidas(chico){ dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; Hp = innerHeight; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hp * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hp * dpr); }
    const ancho = W - izq - der, xmax = Math.max(9, xb + 3.6), VE = 4.6, tot = xmax - X0 - VE; esc = Math.min(ancho / tot, (Hp - abajo - 90) / 5.4); ox = izq - VE * esc + Math.max(0, (ancho - esc * tot) / 2); oz = 50 + (Hp - abajo - 50) * (chico ? .62 : .52) + esc * 1.75; }
  const texto = (s, x, y, {tam = 15, col = "#fff", fon = "#10202cdd", al = "center", sub} = {}) => { c.font = `650 ${tam}px 'IBM Plex Sans',system-ui,sans-serif`; const w1 = c.measureText(s).width; c.font = `450 ${tam - 2}px 'IBM Plex Sans',system-ui,sans-serif`; const w = Math.max(w1, sub ? c.measureText(sub).width : 0) + 16, h = sub ? tam * 2.5 + 4 : tam * 1.6;
    let X = al === "center" ? x - w / 2 : x; X = Math.max(izq + 4, Math.min(W - der - w - 4, X)); c.fillStyle = fon; c.beginPath(); c.roundRect(X, y, w, h, 6); c.fill(); c.fillStyle = col; c.textBaseline = "top"; c.textAlign = "left"; c.font = `650 ${tam}px 'IBM Plex Sans',system-ui,sans-serif`; c.fillText(s, X + 8, y + tam * .3); if (sub) { c.font = `450 ${tam - 2}px 'IBM Plex Sans',system-ui,sans-serif`; c.globalAlpha *= .85; c.fillText(sub, X + 8, y + tam * 1.45); c.globalAlpha = 1; } return [X, w, h]; };
  function figura(x, z, ang){ const k = esc * 1.0; c.save(); c.translate(px(x), pz(z)); c.rotate(ang); c.lineCap = "round"; c.lineWidth = k * .17; c.strokeStyle = "#f0c419"; c.beginPath(); c.moveTo(k * .15, 0); c.lineTo(k * .85, k * .06); c.stroke(); c.strokeStyle = "#d8182f"; c.lineWidth = k * .34; c.beginPath(); c.moveTo(-k * .32, 0); c.lineTo(k * .1, 0); c.stroke(); c.fillStyle = "#fff"; c.strokeStyle = "#10202c"; c.lineWidth = 1; c.beginPath(); c.arc(-k * .68, -k * .03, k * .17, 0, 7); c.fill(); c.stroke(); c.restore(); }
  return {
    modo(tp){ tipo = tp; nad = null; parts = []; esp = []; }, margenes(a, b, e){ izq = a; der = b; abajo = e; },
    pon(q, yt, P){ arma(q, yt, P); return d; },
    suelta(cx, cy){ const x = (cx - ox) / esc + X0; if (!d || x < X0 + 1 || x > X1 - 1) return; nad = {x, z:sup(x) - .15, a:0, t:0, dentro:0}; },
    get nadador(){ return nad; }, get datos(){ return d; },
    cuadro(dt, chico){
      medidas(chico); t += dt; if (!d) return; const n = chico ? 700 : 1300; while (parts.length < n) { const p = {}; nace(p); parts.push(p); }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cie = c.createLinearGradient(0, 0, 0, oz); cie.addColorStop(0, "#b9d9e6"); cie.addColorStop(1, "#e9f2ec"); c.fillStyle = cie; c.fillRect(0, 0, W, Hp);
      // orilla del fondo
      c.fillStyle = "#7f9a63"; c.beginPath(); c.moveTo(0, pz(4.6)); for (let X = 0; X <= W + 24; X += 24) c.lineTo(X, pz(4.7 + .28 * Math.sin(X * .013) + .16 * Math.sin(X * .041 + 1))); c.lineTo(W + 24, Hp); c.lineTo(0, Hp); c.fill();
      const XX = []; for (let X = 0; X <= W + 3; X += 3) XX.push([X, (X - ox) / esc + X0]);
      const sx = x => sup(Math.min(x, X1 + 8)) + .015 * Math.sin(x * 5 - t * 5) + (d.caso !== "D" && x > xj && x < xb + 2 ? .05 * Math.sin(x * 9 + t * 7) * Math.sin(x * 4 - t * 3) : 0);
      const gr = c.createLinearGradient(0, pz(3.5), 0, pz(0)); gr.addColorStop(0, "#5fb3c4"); gr.addColorStop(1, "#1c6379"); c.fillStyle = gr; c.beginPath(); c.moveTo(0, Hp); for (const [X, x] of XX) c.lineTo(X, pz(sx(x))); c.lineTo(W, Hp); c.fill();
      // corriente
      c.lineCap = "round"; const cub = [[], [], []];
      for (const p of parts) { p.vida -= dt; let [u, w] = vel(p.x, p.z); const s1 = Math.hypot(u, w); if (s1 > 9) { u *= 9 / s1; w *= 9 / s1; } p.x += u * dt; p.z += w * dt; const zb = fondo(p.x), e = sup(p.x); p.z = Math.min(e - .015, Math.max(zb + .015, p.z));
        p.h.push(p.x, p.z); if (p.h.length > 18) p.h.splice(0, 2); if (p.x > X1 + 6 || p.vida < 0) { nace(p, p.x > X1 + 6 || Math.random() < .35); continue; } cub[u < -.08 ? 1 : Math.abs(u) < .25 && p.x > x0 ? 2 : 0].push(p.h); }
      [["#e9f8fcb8", 1.6], ["#ff9d2e", 2.4], ["#ffe45c", 2]].forEach(([col, g], i) => { c.strokeStyle = col; c.lineWidth = g; c.beginPath(); for (const h of cub[i]) { c.moveTo(px(h[0]), pz(h[1])); for (let k = 2; k < h.length; k += 2) c.lineTo(px(h[k]), pz(h[k + 1])); } c.stroke(); });
      // espuma del rodillo
      if (d.caso !== "D") { if (esp.length < (chico ? 160 : 320)) for (let k = 0; k < 5; k++) { const x = xj + Math.random() ** 1.5 * (xb - xj); esp.push({x, z:sup(x) - Math.random() ** 2 * d.yt * .35, r:.015 + Math.random() * .05, v:.6 + Math.random() * 1.6}); }
        c.fillStyle = "#ffffffc9"; c.beginPath(); esp = esp.filter(p => (p.v -= dt) > 0); for (const p of esp) { const [u, w] = vel(p.x, p.z); p.x += u * dt * .8; p.z = Math.min(sup(p.x) - .01, p.z + (w * .6 + .25) * dt); const r = p.r * esc; c.moveTo(px(p.x) + r, pz(p.z)); c.arc(px(p.x), pz(p.z), r, 0, 7); } c.fill(); } else esp = [];
      c.strokeStyle = "#ffffffd0"; c.lineWidth = 2.5; c.beginPath(); XX.forEach(([X, x], i) => i ? c.lineTo(X, pz(sx(x))) : c.moveTo(X, pz(sx(x)))); c.stroke();
      // fondo y obstáculo
      c.fillStyle = "#8a6b4a"; c.fillRect(0, pz(0), W, Hp); c.fillStyle = "#6d5238"; for (let i = 0; i < 90; i++) { const X = (i * 137.5) % W, Y = pz(0) + 8 + (i * 53) % Math.max(20, Hp - pz(0)); c.beginPath(); c.ellipse(X, Y, 7 + i % 5 * 2, 4 + i % 3, 0, 0, 7); c.fill(); }
      c.fillStyle = tipo === "presa" ? "#a9adb0" : "#5b534a"; c.strokeStyle = tipo === "presa" ? "#74797d" : "#3d372f"; c.lineWidth = 2; c.beginPath(); c.moveTo(px(-2.2), pz(-.02)); for (let x = -2.2; x <= 3.6; x += .04) c.lineTo(px(x), pz(fondo(x))); c.lineTo(px(3.6), pz(-.02)); c.fill(); c.stroke();
      // nadador
      if (nad) { nad.t += dt; const [u, w] = vel(nad.x, nad.z), s = sup(nad.x); nad.x += u * dt * .92; nad.z += (w + Math.min(.5, (s - .12 - nad.z) * .5)) * dt; nad.z = Math.min(s - .1, Math.max(fondo(nad.x) + .25, nad.z));
        const obj = nad.z < s - .4 ? Math.atan2(-w, u) : 0; nad.a += (obj - nad.a) * Math.min(1, dt * 3); if (d.caso !== "D" && nad.x > x0 - .2 && nad.x < xb) nad.dentro += dt; figura(nad.x, nad.z, nad.a); if (nad.x > X1 + 3) nad = null; }
      // rótulos
      const tm = chico ? 12 : 15, num = (k, x, z) => { c.fillStyle = "#fff"; c.strokeStyle = "#10202c"; c.lineWidth = 2; c.beginPath(); c.arc(px(x), pz(z), tm * .85, 0, 7); c.fill(); c.stroke(); c.fillStyle = "#10202c"; c.font = `800 ${tm}px 'IBM Plex Sans',system-ui,sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(k, px(x), pz(z) + 1); };
      const arr = P => pz(Math.max(d.P + d.H, d.yt) + P);
      if (d.caso !== "D") { const x1 = (xj + xb) / 2 - .1, z = sup(x1); num("1", x1, z + .55); num("2", xb, sup(xb) + .55); num("3", xb + 3, sup(xb + 3) + .55);
        const yy = arr(.95) - 62; const e1 = {tam:tm}; if (chico) { texto("1 Regresa   2 Borboteo   3 Sale", px(xb), yy, e1); } else { texto("Hueco: el agua regresa", px(x1) - esc * .6, yy, {...e1, sub:d.caso === "C" ? `≈ ${d.Vs.toFixed(1).replace(".", ",")} m/s hacia la ${tipo === "presa" ? "presa" : "roca"}` : "upstream flow"}); texto("Borboteo", px(xb), yy, {...e1, sub:"boil · corriente neutra"}); texto("Sale río abajo", px(xb + 4.6), yy - 50, {...e1, sub:"más lenta que el río"}); }
        c.strokeStyle = "#d8182f"; c.setLineDash([7, 6]); c.lineWidth = 2.5; c.beginPath(); c.moveTo(px(xb), pz(sup(xb) + .35)); c.lineTo(px(xb), pz(0)); c.stroke(); c.setLineDash([]); }
      else texto(tipo === "presa" ? "La corriente ya no regresa en la superficie" : "Almohada: ola redonda río abajo de la roca", px(tipo === "presa" ? 3 : 3.4), arr(.7), {tam:tm, sub:tipo === "presa" ? "presa ahogada por la creciente" : "pillow"});
      if (tipo === "presa" && !chico) { texto("Línea del horizonte", px(-2.7), arr(.35) - 40, {tam:tm, sub:"horizon line"}); }
    }
  };
}
return {crear, hidraulica};
})();
