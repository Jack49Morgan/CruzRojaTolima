// Superficies base de la herramienta 📦 Volumen, las mismas seis de WebODM y con su mismo valor inicial (Triangulada).
// Las usan Planificación (opdem.js) y el visor de modelos 3D (modelo3d.html), para que midan igual en los dos sitios.
// Escrito para este tablero a partir de la documentación pública (docs.webodm.net/how-to/calculate-volumes); no lleva código de WebODM (AGPL).
//
// Como en WebODM, la base sale solo de los puntos que marcó la persona, no de todo el borde:
//   corte = lo que está sobre la base · relleno = lo que está debajo (negativo) · volumen = corte + relleno
const VolBase = (() => {
  const METODOS = {
    triangulate:{n:"Triangulada", d:"Une con triángulos los puntos que marcó. Para acumulaciones con el borde visible, sobre terreno relativamente plano."},
    plane:{n:"Plano", d:"El plano que mejor se ajusta a los puntos. Para superficies duras, planas o inclinadas (concreto, vía)."},
    average:{n:"Promedio", d:"Horizontal, a la altura promedio de los puntos. Para terreno casi plano con pequeñas variaciones."},
    custom:{n:"Personalizada", d:"Horizontal, a la altitud que usted escriba."},
    highest:{n:"Más alta", d:"Horizontal, en el punto más alto. Para calcular cuánto falta para llenar una cavidad o una piscina."},
    lowest:{n:"Más baja", d:"Horizontal, en el punto más bajo. Para acumulaciones cuyo borde no se ve, por ejemplo contra un muro."},
  };

  // V: puntos marcados [[x, y, z], …] en metros o en píxeles (x, y) y altura z. Devuelve {fn(x, y) -> altura de la base, nivel}
  function superficie(metodo, V, cota){
    const P = []; for (const v of V) if (v[2] === v[2] && !P.some(q => q[0] === v[0] && q[1] === v[1])) P.push(v);   // sin repetidos ni puntos sin altura
    const z = P.map(v => v[2]), flat = v => ({fn:() => v, nivel:v});
    if (metodo === "custom") { if (cota == null || cota === "" || !isFinite(cota)) throw new Error("Escriba la altitud de la base."); return flat(+cota); }
    if (!P.length) throw new Error("Los puntos marcados quedan fuera del modelo (sin alturas). Márquelos sobre el modelo.");
    if (metodo === "average") return flat(z.reduce((s, v) => s + v, 0) / z.length);
    if (metodo === "highest") return flat(Math.max(...z));
    if (metodo === "lowest") return flat(Math.min(...z));
    if (P.length < 3) throw new Error("Al menos 3 de los puntos marcados deben quedar sobre el modelo.");
    const fn = metodo === "plane" ? plano(P) : metodo === "triangulate" ? triangulada(P) : null;
    if (!METODOS[metodo]) throw new Error("Base desconocida: " + metodo);
    if (!fn) throw new Error("Los puntos marcados están todos en una línea.");
    return {fn, nivel:null};
  }
  // plano de mínimos cuadrados
  function plano(P){
    const n = P.length, m = k => P.reduce((s, v) => s + v[k], 0) / n, mx = m(0), my = m(1), mz = m(2);
    let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
    for (const [x, y, z] of P) { const u = x - mx, v = y - my, w = z - mz; xx += u * u; xy += u * v; yy += v * v; xz += u * w; yz += v * w; }
    const det = xx * yy - xy * xy; if (!(det > 1e-12 * (xx + yy) ** 2)) return null;
    const a = (xz * yy - yz * xy) / det, b = (yz * xx - xz * xy) / det;
    return (x, y) => mz + a * (x - mx) + b * (y - my);
  }
  // triangulación de Delaunay de los puntos e interpolación lineal dentro de cada triángulo
  function triangulada(P){
    const T = delaunay(P); if (!T) return null;
    const planos = T.map(([a, b, c]) => { const A = P[a], B = P[b], C = P[c], den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      return {l1:[(B[1] - C[1]) / den, (C[0] - B[0]) / den], l2:[(C[1] - A[1]) / den, (A[0] - C[0]) / den], x:C[0], y:C[1], z:[A[2], B[2], C[2]]}; });
    let ult = planos[0];   // las celdas vecinas casi siempre caen en el mismo triángulo
    const pesos = (t, x, y) => { const u = x - t.x, v = y - t.y, a = t.l1[0] * u + t.l1[1] * v, b = t.l2[0] * u + t.l2[1] * v; return [a, b, 1 - a - b]; };
    return (x, y) => {
      let w = pesos(ult, x, y);
      if (Math.min(...w) < 0) { let mejor = -Infinity;   // en el borde exacto, el triángulo más cercano
        for (const t of planos) { const q = pesos(t, x, y), m = Math.min(...q); if (m > mejor) { mejor = m; ult = t; w = q; if (m >= 0) break; } } }
      return w[0] * ult.z[0] + w[1] * ult.z[1] + w[2] * ult.z[2];
    };
  }
  // se arma una triangulación barriendo los puntos de izquierda a derecha y se cambian diagonales hasta que sea de Delaunay
  function delaunay(P){
    const o = P.map((_, i) => i).sort((a, b) => P[a][0] - P[b][0] || P[a][1] - P[b][1]);
    let sz = 0; for (const p of P) sz = Math.max(sz, Math.abs(p[0] - P[0][0]), Math.abs(p[1] - P[0][1]));
    const eps = 1e-12 * sz * sz, cr = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
    let k = 2; while (k < o.length && Math.abs(cr(o[0], o[1], o[k])) <= eps) k++;
    if (k >= o.length) return null;
    const T = [], tri = (a, b, c) => T.push(cr(a, b, c) > 0 ? [a, b, c] : [a, c, b]);
    for (let i = 0; i + 1 < k; i++) tri(o[i], o[i + 1], o[k]);
    let H = cr(o[0], o[1], o[k]) > 0 ? [...o.slice(0, k), o[k]] : [...o.slice(0, k).reverse(), o[k]];   // contorno, en sentido antihorario
    for (let i = k + 1; i < o.length; i++) { const p = o[i], n = H.length, ve = H.map((a, j) => cr(a, H[(j + 1) % n], p) < -eps);
      const s = ve.findIndex((v, j) => v && !ve[(j + n - 1) % n]); if (s < 0) continue;
      const R = H.slice(s).concat(H.slice(0, s)); let m = 0;
      while (m < n && ve[(s + m) % n]) { tri(R[m], R[(m + 1) % n], p); m++; }
      H = [R[0], p, ...R.slice(m)]; }
    const dentro = (a, b, c, d) => { const f = i => { const x = (P[i][0] - P[d][0]) / sz, y = (P[i][1] - P[d][1]) / sz; return [x, y, x * x + y * y]; }, [ax, ay, a2] = f(a), [bx, by, b2] = f(b), [cx, cy, c2] = f(c);
      return ax * (by * c2 - b2 * cy) - ay * (bx * c2 - b2 * cx) + a2 * (bx * cy - by * cx) > 1e-12; };
    for (let cambio = true, v = 0; cambio && v < 20000; v++) { cambio = false; const E = new Map();
      for (let t = 0; t < T.length; t++) for (let e = 0; e < 3; e++) { const a = T[t][e], b = T[t][(e + 1) % 3], c = T[t][(e + 2) % 3], q = E.get(b + "_" + a);
        if (!q) { E.set(a + "_" + b, [t, c]); continue; }
        const [u, d] = q; if (!dentro(a, b, c, d)) continue;
        if (!(cr(c, a, d) > eps && cr(d, b, c) > eps)) continue;
        T[t] = [c, a, d]; T[u] = [d, b, c]; cambio = true; t = T.length; break; }
    }
    return T;
  }

  const nf = (v, d) => (+v).toLocaleString("es-CO", {maximumFractionDigits:d, minimumFractionDigits:0});
  const m3 = v => { const a = Math.abs(v); return nf(Math.abs(v) < .005 ? 0 : v, a >= 100 ? 0 : a >= 10 ? 1 : 2) + " m³"; };
  // archivo GeoJSON de una medida: ring = [[lon, lat], …] sin repetir el primero. r: {area, perimetro, corte, relleno (positivo), base, nivel}
  function geojson(ring, r, nombre){
    const n = v => v == null ? undefined : +(+v).toFixed(3);
    return {type:"FeatureCollection", features:[{type:"Feature", geometry:{type:"Polygon", coordinates:[[...ring, ring[0]]]},
      properties:{Nombre:nombre || "Volumen", Area_m2:n(r.area), Perimetro_m:n(r.perimetro), Corte_m3:n(r.corte), Relleno_m3:n(-r.relleno || 0), Volumen_m3:n(r.corte - r.relleno), Superficie_base:METODOS[r.base]?.n || r.base, Altitud_base_m:n(r.nivel)}}]};
  }
  return {METODOS, superficie, geojson, m3};
})();
