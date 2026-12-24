// 🧊 Vista 3D de un volumen medido en Planificación: el corte en rojo, el relleno en azul y la superficie base en gris,
// con un poco del terreno de alrededor. Sirve para revisar que el contorno y la base quedaron bien. Carga three.js solo al abrirse.
const Vol3D = (() => {
  // g: malla de alturas (opdem.js) · res: resultado de OpDem.volume (con _d) · dlg: elemento donde se dibuja. Devuelve una función para cerrar
  async function dibujar(caja, g, res){
    const T = await import("./vendor/three-0.170.0/three.module.min.js");
    if (!caja.isConnected) return () => {};
    const {D, bx0, by0, BW, BH, baseFn} = res._d, m = Math.max(2, Math.round(Math.max(BW, BH) * .15)), c = res.celda;
    const x0 = Math.max(0, bx0 - m), y0 = Math.max(0, by0 - m), x1 = Math.min(g.w - 1, bx0 + BW + m), y1 = Math.min(g.h - 1, by0 + BH + m);
    const paso = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 260)), nx = Math.floor((x1 - x0) / paso) + 1, ny = Math.floor((y1 - y0) / paso) + 1;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; let lo = Infinity, hi = -Infinity;
    const celda = (i, j) => { const x = x0 + i * paso, y = y0 + j * paso, z = g.z[y * g.w + x], u = x - bx0, v = y - by0, d = u >= 0 && v >= 0 && u < BW && v < BH ? D[v * BW + u] : NaN; return {x, y, z, d}; };
    const C = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = celda(i, j); C.push(q); if (q.z === q.z) { lo = Math.min(lo, q.z); hi = Math.max(hi, q.z); } if (q.d === q.d) { lo = Math.min(lo, q.z - q.d); hi = Math.max(hi, q.z - q.d); } }
    const zm = (lo + hi) / 2, top = Math.max(.05, res.alto, res.hondo);
    const malla = (alt, color, mat, ok) => { const pos = [], col = [], ix = [];
      C.forEach(q => { const z = alt(q); pos.push((q.x - cx) * c, (z === z ? z : zm) - zm, (q.y - cy) * c); col.push(...color(q)); });
      for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + 1, e = a + nx, f = e + 1; if (ok(C[a]) && ok(C[b]) && ok(C[e]) && ok(C[f])) ix.push(a, e, b, b, e, f); }
      const G = new T.BufferGeometry(); G.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); G.setAttribute("color", new T.Float32BufferAttribute(col, 3)); G.setIndex(ix); G.computeVertexNormals();
      return new T.Mesh(G, new T.MeshLambertMaterial({vertexColors:true, side:T.DoubleSide, ...mat})); };
    const gris = [.62, .6, .55], mez = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
    const esc = new T.Scene(); esc.add(new T.HemisphereLight(0xffffff, 0x777777, 2)); const sol = new T.DirectionalLight(0xffffff, 1.6); sol.position.set(-1, 1.5, -1); esc.add(sol);
    esc.add(malla(q => q.z, q => q.d !== q.d ? gris : mez([.93, .9, .86], q.d > 0 ? [.8, .1, .1] : [.08, .36, .8], Math.min(1, .25 + Math.sqrt(Math.abs(q.d) / top))), {}, q => q.z === q.z));
    esc.add(malla(q => q.z - q.d, () => [.35, .42, .5], {transparent:true, opacity:.45, depthWrite:false}, q => q.d === q.d));
    const r = new T.WebGLRenderer({antialias:true, alpha:true}); r.setPixelRatio(Math.min(devicePixelRatio, 2)); caja.replaceChildren(r.domElement); r.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none;cursor:grab";
    const cam = new T.PerspectiveCamera(45, 1, .01, 1e6), tam = Math.hypot((x1 - x0) * c, (y1 - y0) * c, hi - lo);
    let az = .6, el = .7, dist = tam * .9;
    const pinta = () => { const w = caja.clientWidth, h = caja.clientHeight; if (!w || !h) return; r.setSize(w, h, false); cam.aspect = w / h; cam.near = dist / 500; cam.far = dist + tam * 3; cam.updateProjectionMatrix();
      const k = dist / Math.min(1, cam.aspect); cam.position.set(Math.sin(az) * Math.cos(el) * k, Math.sin(el) * k, Math.cos(az) * Math.cos(el) * k); cam.lookAt(0, 0, 0); r.render(esc, cam); };
    // un dedo o el ratón gira; dos dedos o la rueda acercan
    const P = new Map(); let sep = 0; const e = r.domElement, zoom = f => { dist = Math.max(tam * .15, Math.min(tam * 5, dist * f)); pinta(); };
    e.onpointerdown = ev => { e.setPointerCapture(ev.pointerId); P.set(ev.pointerId, [ev.clientX, ev.clientY]); sep = 0; };
    e.onpointermove = ev => { const a = P.get(ev.pointerId); if (!a) return; const b = [ev.clientX, ev.clientY]; P.set(ev.pointerId, b);
      if (P.size === 1) { az -= (b[0] - a[0]) * .008; el = Math.max(.03, Math.min(1.55, el + (b[1] - a[1]) * .008)); pinta(); }
      else { const [p, q] = [...P.values()], s = Math.hypot(p[0] - q[0], p[1] - q[1]); if (sep && s) zoom(sep / s); sep = s; } };
    e.onpointerup = e.onpointercancel = ev => { P.delete(ev.pointerId); sep = 0; };
    e.onwheel = ev => { ev.preventDefault(); zoom(Math.exp(ev.deltaY * .001)); };
    const ro = new ResizeObserver(pinta); ro.observe(caja); pinta();
    return () => { ro.disconnect(); esc.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); r.dispose(); r.forceContextLoss(); };
  }
  return {dibujar};
})();
