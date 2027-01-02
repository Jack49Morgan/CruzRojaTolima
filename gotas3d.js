/* 🌧️ Lluvia bajo las nubes en 3D (Jack 2026-12-24): rain falling from the 3D clouds, in the tablero's 3D view (lluvia3d.js).
   MEASURED BY NOAA (the page adds nothing): where it rains, how hard and when. Rain rate of the Enterprise Rainfall Rate product
   for GOES-19 (ABI-L2-FLDK-RRQPE-AWIPS, 2 km pixel, every 10 min), product "rr2" of tools/goes_productos.py, in mm/h. It is
   NOAA's estimate from the satellite, not a gauge on the ground. No cell below MIN gets a drop; an image without the product has none.
   DRAWN: the drops themselves. Their number in a cell only grows with NOAA's mm/h (and all are thinned alike when there are too many);
   their size, slant and exact place in the cell mean nothing.
   opt.ritmo (Visor de lluvia, Jack 2026-12-26): weak rain has few and slow drops, strong rain many and fast ones; the seconds of the fall go by class of mm/h and
   are not a real speed. Without it (simulaciones) all fall alike. They start at the cloud top NOAA measures there (ht2 / ht, or the
   nearest within 4 cells, or 5 km when there is none) because the satellite does not see the base. The panel says all this.
   The drops keep their place from one image to the next: they appear and fade during the blend, they never flash.
   opt.reloj (lluvia-video3d.js): a function with the time in ms. The drops and the blend follow it and not the real clock, and nobody asks for new frames:
   the video draws each of its own. opt.ralo: share of the drops that is drawn; opt.tono: their colour when they all have the same.
   Usage: const g = Gotas3D.crear(map, {antes:"nubes3d"}); g.ver(idx, frame, ms); g.exag(1..5); g.color(false) = all drops in one colour; g.mm(lat, lon); g.quitar() */
const Gotas3D = (() => {
"use strict";
const CIRC = 40075016.68, MIN = .5, SIN_NUBE = 5;   // mm/h from which rain is drawn; km
const LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent));
const MAX = LIGERO ? 7000 : 22000, FPS = LIGERO ? 30 : 60;   // drops in all
const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
const CLASES = [[.5, "#9bd3ff", "0,5 a 2"], [2, "#58b0ff", "2 a 5"], [5, "#2f84ff", "5 a 10"], [10, "#5a5cff", "10 a 20"], [20, "#a04dff", "20 a 40"], [40, "#e04bd0", "40 o más"]];
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a_p;   // x and y (mercator, from the origin), start of the fall (0 to 1), seconds the fall lasts
layout(location=1) in vec4 a_c;   // height of the cloud (km) and visible (0 or 1), in the image before and in this one
layout(location=2) in vec2 a_k;   // class of mm/h in the two images
uniform mat4 u_m; uniform float u_t, u_s, u_ex, u_e, u_l; uniform vec2 u_px; uniform vec3 u_co[6];
out float v_al, v_v; out float v_x; flat out vec3 v_c;
void main(){
  gl_Position = vec4(2., 2., 2., 1.);
  float al = mix(a_c.y, a_c.w, u_t); if (al < .01) return;
  float H = (a_c.y < .5 ? a_c.z : a_c.w < .5 ? a_c.x : mix(a_c.x, a_c.z, u_t)) * u_ex, f = fract(a_p.z + u_s / a_p.w);
  float z0 = H * (1. - f), z1 = min(z0 + u_l, H);
  vec2 s = vec2(.05, .02);                               // slight slant, the same for all
  vec4 A = u_m * vec4(a_p.xy + s * (H - z0) * u_e, z0 * u_e, 1.), B = u_m * vec4(a_p.xy + s * (H - z1) * u_e, z1 * u_e, 1.);
  if (A.w <= 0. || B.w <= 0.) return;
  vec2 d = (B.xy / B.w - A.xy / A.w) / u_px; float n = length(d); d = n > .01 ? d / n : vec2(0., 1.);
  v_x = float(gl_VertexID & 1) * 2. - 1.; v_v = float(gl_VertexID >> 1);
  vec4 P = v_v > .5 ? B : A; P.xy += vec2(-d.y, d.x) * v_x * u_px * P.w; gl_Position = P;
  v_c = u_co[int(a_c.w > .5 ? a_k.y : a_k.x)];
  v_al = al * smoothstep(0., .08, f) * (1. - smoothstep(.94, 1., f));
}`;
const FS = `#version 300 es
precision highp float;
in float v_al, v_v, v_x; flat in vec3 v_c; out vec4 o;
void main(){ float a = v_al * (1. - v_v * .85) * (1. - v_x * v_x * .6) * .95; if (a < .01) discard; o = vec4(mix(v_c, vec3(1.), .25 * (1. - v_v)) * a, a); }`;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const az = (a, b) => { let h = Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const CAIDA = [7.5, 5.6, 4.2, 3.2, 2.5, 2], UNO = "#58b0ff";   // seconds of the fall in each class
const clase = v => { let k = 0; CLASES.forEach((c, i) => { if (v >= c[0]) k = i; }); return k; };

function crear(m, opt = {}){
  const ahora = opt.reloj || (() => performance.now()), id = opt.id || "gotas3d", S = {ex:1, t:1, a:null, b:null, color:opt.color !== false}, U = {};
  let gl = null, prog, vao, buf, n = 0, raf = 0, rep = 0, pide = 0, fallo = "", nivel = "", quitado = false;
  // top of the cloud over a cell
  function cima(x, c, r){ const {nx, ny} = x.idx, h = x.h; if (!h) return SIN_NUBE;
    for (let q = 0; q <= 4; q++) { let best = 0;
      for (let y = -q; y <= q; y++) for (let k = -q; k <= q; k++) { if (Math.max(Math.abs(y), Math.abs(k)) !== q) continue; const cc = c + k, rr = r + y; if (cc < 0 || rr < 0 || cc >= nx || rr >= ny) continue;
        const v = h[rr * nx + cc]; if (v > best) best = v; }
      if (best) return Math.max(.5, best - .8); }   // from inside the cloud that is drawn, not from above it
    return SIN_NUBE; }
  // near the ground there are more drops around the centre of the view, so the rain does not look empty from close
  const cerca = () => { const z = m.getZoom(); return z < 10 ? [1, 0] : z < 11.5 ? [3, 45] : [8, 18]; };
  function armar(){
    if (!gl || !S.b) return;
    const A = S.a, B = S.b, {nx, ny, step, bbox:[W, , , N]} = B.idx, ox = W + nx * step / 2, [por, km] = cerca(), ce = m.getCenter();
    const cel = []; let tot = 0;
    for (let i = 0; i < nx * ny; i++) { const va = A?.mm?.[i] >= MIN ? A.mm[i] : 0, vb = B.mm?.[i] >= MIN ? B.mm[i] : 0; if (!va && !vb) continue;
      const c = i % nx, r = i / nx | 0, d = por > 1 ? Math.hypot((W + (c + .5) * step - ce.lng), (N - (r + .5) * step - ce.lat)) * 111 : 0;
      const k = (opt.ralo || (LIGERO ? .6 : 1)) * (por > 1 && d < km ? por : 1), num = v => v ? k * (opt.ritmo ? 1.9 * Math.pow(v, .95) : 3 + 3.2 * Math.pow(v, .75)) : 0, na = num(va), nb = num(vb);
      // when its speed changes, the drops of before fade out and the new ones come in: no drop jumps
      if (opt.ritmo && va && vb && clase(va) !== clase(vb)) { cel.push([i, c, r, va, 0, na, 0], [i, c, r, 0, vb, 0, nb]); tot += na + nb; } else { cel.push([i, c, r, va, vb, na, nb]); tot += Math.max(na, nb); } }
    const f = Math.min(1, MAX / (tot || 1)), d = new Float32Array(Math.ceil(tot * f + cel.length) * 10); n = 0;
    for (const [i, c, r, va, vb, na, nb] of cel) { const az0 = az(i, 9999), ea = Math.floor(na * f + az0), eb = Math.floor(nb * f + az0), ha = va ? cima(A, c, r) : 0, hb = vb ? cima(B, c, r) : 0;
      for (let k = 0; k < Math.max(ea, eb); k++) { const lat = (N - (r + az(i, k * 4 + 1)) * step) * Math.PI / 180;
        d.set([(W + (c + az(i, k * 4)) * step - ox) / 360, -Math.asinh(Math.tan(lat)) / 2 / Math.PI, az(i, k * 4 + 2), opt.ritmo ? CAIDA[clase(vb || va)] * (.85 + .3 * az(i, k * 4 + 3)) : 3 + 1.6 * az(i, k * 4 + 3), ha, +(k < ea), hb, +(k < eb), clase(va), clase(vb)], n++ * 10); } }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, n * 10), gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null); m.painter?.context.setDirty();   // without this MapLibre believes its own buffer is still bound, and a layer it prepares next loses its data
    nivel = por + (por > 1 ? "/" + ce.lng.toFixed(2) + "/" + ce.lat.toFixed(2) : ""); andar();
  }
  const movido = () => { const [por] = cerca(), ce = m.getCenter(); if (nivel !== por + (por > 1 ? "/" + ce.lng.toFixed(2) + "/" + ce.lat.toFixed(2) : "")) armar(); };
  // the map is redrawn only while there are drops on the screen
  let ult = 0;
  function andar(){ cancelAnimationFrame(raf); if (quitado || !n || opt.reloj) { m.triggerRepaint(); return; }
    const paso = t => { if (quitado || !n) return; if (t - ult >= 1000 / FPS - 4) { ult = t; m.triggerRepaint(); } if (!QUIETO || S.t < 1) raf = requestAnimationFrame(paso); }; raf = requestAnimationFrame(paso); }
  const capa = {id, type:"custom", renderingMode:"3d",
    onAdd(map, g){
      if (!(g instanceof WebGL2RenderingContext)) { fallo = "Este navegador no tiene WebGL 2, necesario para la lluvia en 3D."; return; }
      gl = g; const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      for (const u of ["u_m", "u_t", "u_s", "u_ex", "u_e", "u_l", "u_px", "u_co"]) U[u] = gl.getUniformLocation(prog, u);
      vao = gl.createVertexArray(); buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      [[4, 0], [4, 16], [2, 32]].forEach(([k, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, 40, o); gl.vertexAttribDivisor(i, 1); });
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); map.painter?.context.setDirty();   // MapLibre keeps its own record of the GL state
    },
    render(g, o){
      if (!gl || !S.b || !n) return; if (opt.reloj) S.t = S.a && S.ms ? Math.min(1, (ahora() - S.t0) / S.ms) : 1;
      const {idx} = S.b, [W, S0, , N] = idx.bbox, ox = W + idx.nx * idx.step / 2, O = [(ox + 180) / 360, .5], cl = Math.cos((S0 + N) / 2 * Math.PI / 180);
      const P = o?.defaultProjectionData?.mainMatrix || o?.modelViewProjectionMatrix || o, R = new Float32Array(16);
      for (let i = 0; i < 12; i++) R[i] = P[i];
      for (let r = 0; r < 4; r++) R[12 + r] = P[r] * O[0] + P[4 + r] * O[1] + P[12 + r];
      const kmpx = CIRC * cl / 512 / 2 ** m.getZoom() / 1000, gr = .8 * (gl.drawingBufferWidth / m.getCanvas().clientWidth || 1);
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(U.u_m, false, R); gl.uniform1f(U.u_t, S.t); gl.uniform1f(U.u_s, QUIETO && !opt.reloj ? 0 : ahora() / 1000 % 3600); gl.uniform1f(U.u_ex, S.ex);
      gl.uniform1f(U.u_e, 1000 / CIRC / cl); gl.uniform1f(U.u_l, Math.min(2.5, 17 * kmpx));   // streak about 17 px long
      gl.uniform2f(U.u_px, gr * 2 / gl.drawingBufferWidth, gr * 2 / gl.drawingBufferHeight); gl.uniform3fv(U.u_co, CLASES.flatMap(c => hex(S.color ? c[1] : opt.tono || UNO)));
      gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.depthMask(true); gl.bindVertexArray(null);
    },
    onRemove(){ if (gl) { gl.deleteProgram(prog); gl.deleteBuffer(buf); gl.deleteVertexArray(vao); } gl = null; n = 0; }};
  m.addLayer(capa, opt.antes && m.getLayer(opt.antes) ? opt.antes : undefined);
  m.on("moveend", movido);

  // shows the rain of a GOES frame. → {t, ms, max (mm/h), nada: true when NOAA has no rain product in this image}
  async function ver(idx, fr, ms = 300){
    if (fallo) return {error:fallo};
    const my = ++pide, ph = fr.p.includes("ht2") ? "ht2" : "ht";
    const [mm, h] = await Promise.all([GoesProd.field(idx, fr.t, "rr2"), GoesProd.field(idx, fr.t, ph)]);
    if (my !== pide || !gl) return null;
    if (S.b?.t === fr.t && !!S.b.mm === !!mm && !!S.b.h === !!h) return S.b.res;
    let max = 0, hay = false; if (mm) for (const v of mm) if (v >= 0) { hay = true; if (v > max) max = v; }
    const res = {t:fr.t, ms:fr.ms, max, nada:!hay}, x = {idx, t:fr.t, mm:hay ? mm : null, h, res};
    S.a = S.b; S.b = x; S.t = S.a && ms ? 0 : 1; cancelAnimationFrame(rep); S.t0 = ahora(); S.ms = ms; armar(); if (opt.reloj) return res;
    const t0 = performance.now(), paso = () => { S.t = Math.min(1, (performance.now() - t0) / ms); m.triggerRepaint(); if (S.t < 1) rep = requestAnimationFrame(paso); else { S.a = null; armar(); } };
    if (S.t < 1) paso(); return res;
  }
  return {ver, error:() => fallo, estado:() => S.b?.res, gotas:() => n,
    exag(v){ if (v !== undefined) { S.ex = +v; m.triggerRepaint(); } return S.ex; },
    color(v){ S.color = !!v; m.triggerRepaint(); },
    mm(lat, lon){ if (!S.b?.mm) return null; const i = GoesProd.cellOf(S.b.idx, lat, lon), v = i < 0 ? NaN : S.b.mm[i]; return v >= 0 ? v : null; },
    quitar(){ quitado = true; pide++; cancelAnimationFrame(raf); cancelAnimationFrame(rep); m.off("moveend", movido); if (m.getLayer(id)) m.removeLayer(id); }};
}
return {crear, MIN, CLASES};
})();
window.Gotas3D = Gotas3D;
