/* 🌊 Motor del río de Aguas rápidas (aguas-rapidas.html). Se ejecuta en un Web Worker para que la animación no se trabe.
   Resuelve las ecuaciones de aguas someras (Saint-Venant 2D: conservación de masa y de cantidad de movimiento promediadas en la profundidad)
   sobre una malla cuadrada: MUSCL con limitador + reconstrucción hidrostática (Audusse et al., 2004) + flujos HLLC, fricción de Manning
   y mezcla turbulenta proporcional a la velocidad de corte. Remansos, cojines, V y resaltos salen del cálculo; aquí nada está dibujado a mano.
   Unidades: m, s. x crece río abajo; y crece hacia la orilla izquierda (mirando río abajo).
   Mensajes que recibe: {t:"rio", nx, ny, dx, S, n, perfil, arrastre, Q, hn, limpiar} · {t:"lecho", …} · {t:"caudal", …} · {t:"ritmo", r}
   Mensaje que envía: {t:"cuadro", h, u, v, seg} (Float32Array por celda). */
"use strict";
(function(){
const G = 9.81, SECO = 0.01, HMIN = 1e-4;

function crear({nx, ny, dx}){
  const NX = nx + 4, NY = ny + 4, N = NX * NY;            // dos celdas fantasma por lado
  const F = () => new Float64Array(N);
  let h = F(), hu = F(), hv = F(); const h0 = F(), hu0 = F(), hv0 = F(), z = F(), cd = F();
  const u = F(), v = F(), vel = F(), dh = F(), dhu = F(), dhv = F();
  const sEx = F(), sHx = F(), sUx = F(), sVx = F(), sEy = F(), sHy = F(), sUy = F(), sVy = F();
  let Q = 10, S = .005, n = .035, hn = new Float64Array(NY), seg = 0, zBase = null;
  const id = (i, j) => (j + 2) * NX + i + 2;

  const lim = (a, b) => a * b <= 0 ? 0 : (a > 0 ? Math.min(2 * a, 2 * b, (a + b) / 2) : Math.max(2 * a, 2 * b, (a + b) / 2));   // MC

  function bordes(){
    // entrada: el caudal pedido, repartido según la profundidad (h^5/3); el nivel lo decide el río si el flujo es subcrítico
    let pes = 0; const s53 = 5 / 3;
    for (let j = 0; j < ny; j++) { const k = id(0, j); pes += Math.pow(Math.max(0, h[k]), s53); }
    const qf = pes > 1e-9 ? Q / (pes * dx) : 0;
    for (let j = 0; j < ny; j++) { const k = id(0, j), hi = h[k], q = qf * Math.pow(Math.max(0, hi), s53);
      const hb = Math.max(hi, 0);
      for (let g = 1; g <= 2; g++) { const kg = k - g; z[kg] = z[k] + S * dx * g; h[kg] = hb; hu[kg] = q; hv[kg] = 0; } }
    // salida: nivel normal del tramo (o salida libre si va supercrítico)
    for (let j = 0; j < ny; j++) { const k = id(nx - 1, j), un = h[k] > SECO ? hu[k] / h[k] : 0, sup = un > Math.sqrt(G * Math.max(h[k], 0));
      const hs = sup ? h[k] : hn[j];
      for (let g = 1; g <= 2; g++) { const kg = k + g; z[kg] = z[k] - S * dx * g; h[kg] = hs; hu[kg] = hs * Math.max(0, un); hv[kg] = 0; } }
    for (let i = -2; i < nx + 2; i++) for (let g = 1; g <= 2; g++) {   // orillas: pared
      const a = id(i, 0), b = id(i, ny - 1), ka = a - g * NX, kb = b + g * NX, ra = a + (g - 1) * NX, rb = b - (g - 1) * NX;
      z[ka] = z[ra]; h[ka] = h[ra]; hu[ka] = hu[ra]; hv[ka] = -hv[ra];
      z[kb] = z[rb]; h[kb] = h[rb]; hu[kb] = hu[rb]; hv[kb] = -hv[rb]; }
  }

  // pendientes limitadas en una dirección (o = 1: x; o = NX: y)
  function pendientes(sE, sH, sU, sV, o){
    for (let j = -1; j < ny + 1; j++) for (let k = id(-1, j), fin = k + nx + 2; k < fin; k++) { const a = k - o, b = k + o, hk = h[k], ha = h[a], hb = h[b];
      if (ha < SECO || hk < SECO || hb < SECO) { sE[k] = sH[k] = sU[k] = sV[k] = 0; continue; }
      const e = hk + z[k];
      sE[k] = lim(e - ha - z[a], hb + z[b] - e); sH[k] = lim(hk - ha, hb - hk); sU[k] = lim(u[k] - u[a], u[b] - u[k]); sV[k] = lim(v[k] - v[a], v[b] - v[k]); }
  }
  // flujos HLL + contacto (HLLC) por las caras de una dirección; un = velocidad normal a la cara, ut = tangencial
  function flujos(sE, sH, sN, sT, o, un, ut, dn, dt, i0, j0){
    for (let j = j0; j < ny; j++) for (let L = id(i0, j), fin = id(nx, j); L < fin; L++) {
      const R = L + o, h1 = h[L], h2 = h[R]; if (h1 < HMIN && h2 < HMIN) continue;
      let hL = h1 + sH[L] / 2, hR = h2 - sH[R] / 2; if (hL < 0) hL = 0; if (hR < 0) hR = 0;
      const eL = h1 + z[L] + sE[L] / 2, eR = h2 + z[R] - sE[R] / 2, zL = eL - hL, zR = eR - hR, zf = zL > zR ? zL : zR;
      let hl = eL - zf, hr = eR - zf; if (hl < 0) hl = 0; if (hr < 0) hr = 0;      // reconstrucción hidrostática
      let f0 = 0, fn = 0, ft = 0;
      if (hl > HMIN || hr > HMIN) {
        const ul = un[L] + sN[L] / 2, ur = un[R] - sN[R] / 2, cl = Math.sqrt(G * hl), cr = Math.sqrt(G * hr); let sl, sr;
        if (hl < HMIN) { sl = ur - 2 * cr; sr = ur + cr; } else if (hr < HMIN) { sl = ul - cl; sr = ul + 2 * cl; }
        else { const us = (ul + ur) / 2 + cl - cr, cs = Math.max(0, (cl + cr) / 2 + (ul - ur) / 4); sl = Math.min(ul - cl, us - cs); sr = Math.max(ur + cr, us + cs); }
        const ql = hl * ul, qr = hr * ur, pl = ql * ul + G * hl * hl / 2, pr = qr * ur + G * hr * hr / 2;
        if (sl >= 0) { f0 = ql; fn = pl; } else if (sr <= 0) { f0 = qr; fn = pr; }
        else { const d = 1 / (sr - sl); f0 = (sr * ql - sl * qr + sl * sr * (hr - hl)) * d; fn = (sr * pl - sl * pr + sl * sr * (qr - ql)) * d; }
        ft = f0 * (f0 >= 0 ? ut[L] + sT[L] / 2 : ut[R] - sT[R] / 2);
      }
      const hm = h1 < h2 ? h1 : h2;
      if (hm > SECO) { const mu = .0075 * (vel[L] + vel[R]) * hm * hm / dx;          // mezcla turbulenta: ν = 0,15·u*·h, u* ≈ 0,1·U
        ft -= mu * (ut[R] - ut[L]); fn -= 2 * mu * (un[R] - un[L]); }
      dh[L] -= f0; dh[R] += f0; dt[L] -= ft; dt[R] += ft;
      dn[L] -= fn + G / 2 * (hL * hL - hl * hl); dn[R] += fn + G / 2 * (hR * hR - hr * hr);
    }
    for (let j = 0; j < ny; j++) for (let k = id(0, j), fin = k + nx; k < fin; k++) {       // término centrado del fondo
      let a = h[k] - sH[k] / 2, b = h[k] + sH[k] / 2; if (a < 0) a = 0; if (b < 0) b = 0;
      dn[k] += G / 2 * (a + b) * (b - a - sE[k]); }
  }
  function tasas(){
    bordes();
    for (let k = 0; k < N; k++) { const hk = h[k]; if (hk > SECO) { const a = hu[k] / hk, b = hv[k] / hk; u[k] = a; v[k] = b; vel[k] = Math.sqrt(a * a + b * b); } else u[k] = v[k] = vel[k] = 0; }
    dh.fill(0); dhu.fill(0); dhv.fill(0);
    pendientes(sEx, sHx, sUx, sVx, 1); flujos(sEx, sHx, sUx, sVx, 1, u, v, dhu, dhv, -1, 0);
    pendientes(sEy, sHy, sUy, sVy, NX); flujos(sEy, sHy, sVy, sUy, NX, v, u, dhv, dhu, 0, -1);
  }

  function dtMax(){
    let m = .1; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = id(i, j); if (h[k] < SECO) continue;
      const c = Math.sqrt(G * h[k]) + Math.max(Math.abs(hu[k]), Math.abs(hv[k])) / h[k]; if (c > m) m = c; }
    return Math.min(.05, .42 * dx / m);
  }
  function avanza(dt){
    h0.set(h); hu0.set(hu); hv0.set(hv);
    for (let e = 0; e < 2; e++) { tasas(); const r = dt / dx;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = id(i, j);
        h[k] = Math.max(0, h[k] + r * dh[k]); hu[k] += r * dhu[k]; hv[k] += r * dhv[k];
        if (h[k] < SECO) { hu[k] = 0; hv[k] = 0; continue; }
        const hk = h[k], U = Math.sqrt(hu[k] * hu[k] + hv[k] * hv[k]) / hk, fr = 1 + dt * U * (G * n * n / (hk * Math.cbrt(hk)) + cd[k] / 2);   // Manning + arrastre (ramas)
        hu[k] /= fr; hv[k] /= fr; } }
    for (let k = 0; k < N; k++) { h[k] = (h0[k] + h[k]) / 2; hu[k] = (hu0[k] + hu[k]) / 2; hv[k] = (hv0[k] + hv[k]) / 2; }
    seg += dt;
  }
  return {
    lecho(zN, cdN){   // nuevo fondo; el agua que ya está conserva su nivel
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = id(i, j), kk = j * nx + i, nivel = h[k] + z[k], mojada = h[k] > SECO;
        z[k] = zN[kk]; cd[k] = cdN ? cdN[kk] : 0;
        if (zBase) { const hh = mojada ? Math.max(0, nivel - z[k]) : (z[k] < zBase[kk] - .05 ? Math.max(0, hn[j]) : 0); const fz = h[k] > SECO ? Math.min(1, hh / h[k]) : 0; h[k] = hh; hu[k] *= fz; hv[k] *= fz; } }
      zBase = Float64Array.from(zN); },
    caudal(q, s, man, prof){ Q = q; S = s; n = man; hn.fill(0); for (let j = 0; j < ny; j++) hn[j] = prof[j]; },
    llenar(hI, uI){ for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = id(i, j), kk = j * nx + i; h[k] = hI[kk]; hu[k] = hI[kk] * uI[kk]; hv[k] = 0; } seg = 0; },
    avanzar(t, tope){ const fin = seg + t, ini = Date.now(); let p = 0; while (seg < fin - 1e-6) { avanza(Math.min(dtMax(), fin - seg)); p++; if (tope && Date.now() - ini > tope) break; } return p; },
    cuadro(){ const H = new Float32Array(nx * ny), U = new Float32Array(nx * ny), V = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = id(i, j), kk = j * nx + i, hh = h[k]; H[kk] = hh; if (hh > SECO * 2) { U[kk] = hu[k] / hh; V[kk] = hv[k] / hh; } }
      return {h:H, u:U, v:V, seg}; },
    get seg(){ return seg; }
  };
}

if (typeof module !== "undefined" && module.exports) { module.exports = {crear}; return; }

let m = null, ritmo = 1, id = 0, antes = 0, prisa = 0;
self.onmessage = ({data:d}) => {
  if (d.t === "rio") { m = crear(d); id = d.id; m.caudal(d.Q, d.S, d.n, d.hn); m.lecho(d.z, d.cd); m.llenar(d.h, d.u); prisa = d.prisa ?? 25; antes = performance.now(); }
  else if (!m) return;
  else if (d.t === "lecho") { m.lecho(d.z, d.cd); if (d.S !== undefined) m.caudal(d.Q, d.S, d.n, d.hn); prisa = Math.max(prisa, d.prisa ?? 8); }
  else if (d.t === "ritmo") ritmo = d.r;
};
const TIC = 33;
(function tic(){
  const t0 = performance.now();
  if (m && ritmo > 0) {
    // recién cambiado, el río se acomoda más rápido que en la realidad; después va a tiempo real
    const real = Math.min(.12, (t0 - antes) / 1000) * ritmo, pide = prisa > 0 ? .5 : real, s0 = m.seg;
    m.avanzar(pide, 45); if (prisa > 0) prisa -= m.seg - s0;
    const c = m.cuadro(); self.postMessage({t:"cuadro", id, ...c, acomodando:Math.max(0, prisa)}, [c.h.buffer, c.u.buffer, c.v.buffer]);
  }
  antes = t0; setTimeout(tic, Math.max(4, TIC - (performance.now() - t0)));
})();
})();
