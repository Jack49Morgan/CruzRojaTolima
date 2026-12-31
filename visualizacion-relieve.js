// 🎨 Visualización de datos: el relieve pintado con un dato (estilo «Sobre las montañas»). WebGL directo, a escala real: la altura no se
// exagera (regla del sitio); solo el sombreado se refuerza un poco para que se lean las laderas. Alturas: relieve.js (IGAC, GEM-15 y Copernicus).
const RelieveGL = (() => {
  const anillos = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates), RAD = Math.PI / 180, cache = new Map();
  const dentro = (f, x, y) => anillos(f.geometry).some(p => p.reduce((c, r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }, false));
  const traza = (c, fs, X, Y) => { c.beginPath(); for (const f of fs) for (const p of anillos(f.geometry)) for (const r of p) { r.forEach(([x, y], i) => i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))); c.closePath(); } };

  // alturas en una cuadrícula regular de la caja [O, S, E, N], de norte a sur
  function alturas(B, z, fs){
    const k = B.join() + z; if (!cache.has(k)) cache.set(k, (async () => {
      const n = 256 * 2 ** z, px = l => (l + 180) / 360 * n, py = l => (1 - Math.asinh(Math.tan(l * RAD)) / Math.PI) / 2 * n, paso = Math.max(360 / n, (B[3] - B[1]) / 620, (B[2] - B[0]) / 620), nx = Math.ceil((B[2] - B[0]) / paso) + 1, ny = Math.ceil((B[3] - B[1]) / paso) + 1;
      const x0 = Math.floor(px(B[0]) / 256), x1 = Math.floor(px(B[2]) / 256), y0 = Math.floor(py(B[3]) / 256), y1 = Math.floor(py(B[1]) / 256), T = {}; const pide = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) pide.push(Relieve.tile(z, x, y).then(t => T[x + "," + y] = t)); await Promise.all(pide);
      if (!Object.values(T).some(Boolean)) throw new Error("No se pudo leer el relieve");
      const m = document.createElement("canvas"); m.width = nx; m.height = ny; const mc = m.getContext("2d", {willReadFrequently:true}); traza(mc, fs, x => (x - B[0]) / (B[2] - B[0]) * (nx - 1), y => (B[3] - y) / (B[3] - B[1]) * (ny - 1)); mc.fill("evenodd"); const dn = mc.getImageData(0, 0, nx, ny).data;
      const h = new Float32Array(nx * ny); let min = Infinity, max = -Infinity; for (let j = 0; j < ny; j++) { const Y = Math.floor(py(B[3] - j * (B[3] - B[1]) / (ny - 1))); for (let i = 0; i < nx; i++) { const X = Math.floor(px(B[0] + i * (B[2] - B[0]) / (nx - 1))), t = T[(X >> 8) + "," + (Y >> 8)], v = t ? t[(Y & 255) * 256 + (X & 255)] : NaN; h[j * nx + i] = isNaN(v) ? 0 : v; if (dn[(j * nx + i) * 4 + 3] > 200 && !isNaN(v)) { min = Math.min(min, v); max = Math.max(max, v); } } }
      return {nx, ny, h, min, max}; })().catch(e => { cache.delete(k); throw e; })); return cache.get(k); }

  let g = null, prog, cv; const mallas = new WeakMap();
  function arranca(){
    if (g && !g.isContextLost()) return; cv = document.createElement("canvas"); g = cv.getContext("webgl2", {antialias:true, preserveDrawingBuffer:true, alpha:true, premultipliedAlpha:true}); if (!g) { const e = new Error("Este navegador no permite dibujar en 3D. Elija otro estilo."); e.suave = true; throw e; }
    const S = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); return x; };
    prog = g.createProgram(); g.attachShader(prog, S(g.VERTEX_SHADER, `#version 300 es
      in vec3 p; in vec2 uv; in float s; uniform vec4 r; uniform vec4 f; uniform float D; out vec2 q; out float luz;
      void main(){ float x = p.x*r.x - p.y*r.y, y = p.x*r.y + p.y*r.x, w = D + y*r.w - p.z*r.z; vec2 a = vec2(x, y*r.z + p.z*r.w); q = uv; luz = s; gl_Position = vec4(a*f.xy + f.zw*w, (w - D)/D*.5*w, w); }`));
    g.attachShader(prog, S(g.FRAGMENT_SHADER, `#version 300 es
      precision highp float; in vec2 q; in float luz; uniform sampler2D t; uniform vec3 pared; out vec4 o;
      void main(){ if (luz < 0.) { o = vec4(pared*(1.+luz*.25), 1.); return; } vec4 c = texture(t, q); if (c.a < .5) discard; vec3 k = c.rgb/c.a; k = luz < 1. ? k*luz : mix(k, vec3(1.), (luz-1.)*.55); o = vec4(k, 1.); }`));
    g.linkProgram(prog); if (!g.getProgramParameter(prog, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(prog)); }

  // vértices en km alrededor del centro; el mismo relieve se reutiliza al girar
  function malla(B, R, fs){
    if (mallas.get(R)?.g === g) return mallas.get(R); const {nx, ny, h} = R, la = (B[1] + B[3]) / 2, kx = 111.32 * Math.cos(la * RAD), ky = 110.6, cx = (B[0] + B[2]) / 2, an = (B[2] - B[0]) * kx, al = (B[3] - B[1]) * ky, dx = an / (nx - 1), dy = al / (ny - 1), ref = an > 100 ? 3.2 : 1.5, V = [], P = new Float32Array(nx * ny * 6), zm = (R.min + R.max) / 2e3, base = R.min / 1e3 - Math.max(an, al) * .02 - zm;
    const L = [-.5, .5, .72], ln = Math.hypot(...L); for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o += 6) { const at = (a, b) => h[Math.max(0, Math.min(ny - 1, b)) * nx + Math.max(0, Math.min(nx - 1, a))], gx = (at(i + 1, j) - at(i - 1, j)) / 2e3 / dx * ref, gy = (at(i, j - 1) - at(i, j + 1)) / 2e3 / dy * ref, n = Math.hypot(gx, gy, 1); P[o] = (i / (nx - 1) - .5) * an; P[o + 1] = (.5 - j / (ny - 1)) * al; P[o + 2] = h[j * nx + i] / 1e3 - zm; P[o + 3] = i / (nx - 1); P[o + 4] = j / (ny - 1); const s = (-gx * L[0] - gy * L[1] + L[2]) / n / ln; P[o + 5] = Math.max(.3, .42 + .86 * s); }
    const I = new Uint32Array((nx - 1) * (ny - 1) * 6); for (let j = 0, o = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; I[o++] = a; I[o++] = a + nx; I[o++] = a + 1; I[o++] = a + 1; I[o++] = a + nx; I[o++] = a + nx + 1; }
    const alt = (x, y) => { const u = Math.max(0, Math.min(nx - 1.001, (x - B[0]) / (B[2] - B[0]) * (nx - 1))), v = Math.max(0, Math.min(ny - 1.001, (B[3] - y) / (B[3] - B[1]) * (ny - 1))), i = u | 0, j = v | 0, a = u - i, b = v - j, q = j * nx + i; return (h[q] * (1 - a) + h[q + 1] * a) * (1 - b) + (h[q + nx] * (1 - a) + h[q + nx + 1] * a) * b; };
    const xyz = (x, y) => [(x - cx) * kx, (y - la) * ky, alt(x, y) / 1e3 - zm], borde = [];
    // paredes por los límites: las de adentro quedan tapadas por el relieve
    for (const f of fs) for (const p of anillos(f.geometry)) for (const r of p) for (let i = 1; i < r.length; i++) { const m = Math.max(1, Math.ceil(Math.hypot((r[i][0] - r[i - 1][0]) * kx, (r[i][1] - r[i - 1][1]) * ky) / dx / 1.5)); for (let q = 0; q < m; q++) { const a = xyz(r[i - 1][0] + (r[i][0] - r[i - 1][0]) * q / m, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * q / m), b = xyz(r[i - 1][0] + (r[i][0] - r[i - 1][0]) * (q + 1) / m, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * (q + 1) / m); borde.push(a, [a[0], a[1], base]); const s = -1 - Math.abs((b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1)); a[2] -= .012; b[2] -= .012; V.push(...a, 0, 0, s, a[0], a[1], base, 0, 0, s, ...b, 0, 0, s, ...b, 0, 0, s, a[0], a[1], base, 0, 0, s, b[0], b[1], base, 0, 0, s); } }
    const sube = (d, t = g.ARRAY_BUFFER) => { const b = g.createBuffer(); g.bindBuffer(t, b); g.bufferData(t, d, g.STATIC_DRAW); return b; }; for (let j = 0; j < ny; j += 12) for (let i = 0; i < nx; i += 12) { const x = B[0] + i / (nx - 1) * (B[2] - B[0]), y = B[3] - j / (ny - 1) * (B[3] - B[1]); if (fs.some(f => dentro(f, x, y))) borde.push(xyz(x, y)); }
    g.bindVertexArray(null); const m = {g, vb:sube(P), ib:sube(I, g.ELEMENT_ARRAY_BUFFER), n:I.length, wb:sube(new Float32Array(V)), nw:V.length / 6, xyz, borde, D:Math.hypot(an, al) * 2.6}; mallas.set(R, m); return m; }

  // el color se pinta en una imagen plana (con los límites) que cubre el relieve
  function pinta({w, h, B, R, fs, color, az = 0, el = 45, papel}){
    arranca(); const m = malla(B, R, fs), lim = g.getParameter(g.MAX_RENDERBUFFER_SIZE), e = Math.min(1, lim / w, lim / h); cv.width = Math.round(w * e); cv.height = Math.round(h * e);
    const tw = 1600, th = Math.min(3200, Math.round(tw * R.ny / R.nx)), sw = 240, sh = Math.round(sw * R.ny / R.nx), a = document.createElement("canvas"), t = document.createElement("canvas"); a.width = sw; a.height = sh; t.width = tw; t.height = th; const im = new ImageData(sw, sh); for (let j = 0, p = 0; j < sh; j++) for (let i = 0; i < sw; i++, p += 4) { const c = color(B[0] + (i + .5) / sw * (B[2] - B[0]), B[3] - (j + .5) / sh * (B[3] - B[1])); im.data[p] = c[0]; im.data[p + 1] = c[1]; im.data[p + 2] = c[2]; im.data[p + 3] = 255; }
    a.getContext("2d").putImageData(im, 0, 0); const c = t.getContext("2d"); c.save(); traza(c, fs, x => (x - B[0]) / (B[2] - B[0]) * tw, y => (B[3] - y) / (B[3] - B[1]) * th); c.clip("evenodd"); c.imageSmoothingQuality = "high"; c.drawImage(a, 0, 0, tw, th); c.strokeStyle = "rgba(5,10,25,.32)"; c.lineWidth = 2.5; c.stroke(); c.restore();
    const A = az * RAD, E = el * RAD, r = [Math.cos(A), Math.sin(A), Math.sin(E), Math.cos(E)], proy = ([x, y, z]) => { const X = x * r[0] - y * r[1], Y = x * r[1] + y * r[0], W = m.D + Y * r[3] - z * r[2]; return [X / W, (Y * r[2] + z * r[3]) / W]; };
    let q = [9, 9, -9, -9]; for (const p of m.borde) { const [x, y] = proy(p); q = [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)]; } const arriba = .82, s = Math.min(w * .96 / (q[2] - q[0]), h * arriba / (q[3] - q[1])), F = [2 * s / w, 2 * s / h], ox = -(q[0] + q[2]) / 2 * F[0], oy = -1 + h * .05 / h * 2 - q[1] * F[1] + (h * arriba - (q[3] - q[1]) * s) / h * .8;
    g.viewport(0, 0, cv.width, cv.height); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.useProgram(prog); const U = n => g.getUniformLocation(prog, n); g.uniform4f(U("r"), ...r); g.uniform4f(U("f"), F[0], F[1], ox, oy); g.uniform1f(U("D"), m.D); g.uniform3f(U("pared"), ...(papel ? [.8, .83, .88] : [.17, .21, .31]));
    const tx = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tx); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, t); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    const atr = b => { g.bindBuffer(g.ARRAY_BUFFER, b); for (const [n, k, o] of [["p", 3, 0], ["uv", 2, 12], ["s", 1, 20]]) { const l = g.getAttribLocation(prog, n); g.enableVertexAttribArray(l); g.vertexAttribPointer(l, k, g.FLOAT, false, 24, o); } }; atr(m.wb); g.drawArrays(g.TRIANGLES, 0, m.nw); atr(m.vb); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, m.ib); g.drawElements(g.TRIANGLES, m.n, g.UNSIGNED_INT, 0); g.deleteTexture(tx);
    return {canvas:cv, proyecta:(x, y) => { const p = proy(m.xyz(x, y)); return [(p[0] * F[0] + ox + 1) / 2 * w, (1 - (p[1] * F[1] + oy)) / 2 * h]; }}; }
  return {alturas, pinta, dentro};
})();
