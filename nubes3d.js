/* ☁️ Nubes en 3D (Jack 2026-12-24): the top of the clouds as a surface over the relief, at the height NOAA measures.
   Used by lluvia3d.js (the tablero's 3D view); follows the same GOES time bar.
   Only NOAA's own data, on the 0.02° grid of tools/goes_productos.py:
     · height  ABI-L2-ACHA2KMF, 2 km pixel ("ht2"); images copied before it was added fall back to ABI-L2-ACHAF, 10 km ("ht")
     · colour  temperature of the top, band 13 (ABI-L2-CMIPF, "tb"), or the height classes of the 2D layer
   What is drawn is only the measured top: no base, no inside, no walls. Each NOAA cell is a small sheet whose centre is exactly the
   measured height; it is joined to the cells next to it when their heights differ by less than SALTO, and otherwise the two stay
   apart, because the satellite does not see what is between a high cloud and the low one beside it. Shading only shows the shape.
   No parallax correction is needed: GOES-19 stands almost overhead (75.2° W, 0°), so a 15 km top is displaced about 1 km.
   Between two images of a replay the surface blends for a moment (no flashing); once it stops it is exactly one NOAA image.
   Usage: const n = Nubes3D.crear(map); n.ver(idx, frame, ms); n.exag(1..5); n.color("ir"|"ht"); n.opacidad(0..1); n.toca(point); n.quitar() */
const Nubes3D = (() => {
"use strict";
const SALTO = 2;        // km: neighbouring cells farther apart than this are not joined
const CAPAS = 4, GUARDA = 8;   // texture layers per image; images kept on the graphics card
const CIRC = 40075016.68;
const VS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray u_a, u_b; uniform mat4 u_m; uniform float u_t, u_ex, u_ox; uniform ivec2 u_n; uniform vec4 u_g;  // u_g: west, north, step
out vec3 v_n; out float v_tb; flat out float v_h; flat out float v_al;
const ivec2 ESQ[4] = ivec2[4](ivec2(0,0), ivec2(1,0), ivec2(1,1), ivec2(0,1));   // NW NE SE SW
void main(){
  ivec2 c = ivec2(gl_InstanceID % u_n.x, gl_InstanceID / u_n.x);
  vec4 a = texelFetch(u_a, ivec3(c, 0), 0), b = texelFetch(u_b, ivec3(c, 0), 0);   // centre height, valid, temperature
  if (a.y + b.y < .5) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float t = a.y < .5 ? 1. : b.y < .5 ? 0. : u_t;       // a cell with cloud in only one of the two images keeps that height and fades
  v_al = a.y < .5 ? u_t : b.y < .5 ? 1. - u_t : 1.;
  int k = gl_VertexID % 3, s = gl_VertexID / 3; float h; vec2 g = vec2(0.), p;
  if (k == 0) { h = mix(a.x, b.x, t); v_tb = mix(a.z, b.z, t); p = vec2(c) + .5;
    for (int i = 0; i < 4; i++) g += .25 * mix(texelFetch(u_a, ivec3(c + ESQ[i], 3), 0).xy, texelFetch(u_b, ivec3(c + ESQ[i], 3), 0).xy, t); }
  else { int e = (s + k - 1) % 4; ivec2 q = c + ESQ[e]; p = vec2(q);
    h = mix(texelFetch(u_a, ivec3(c, 1), 0)[e], texelFetch(u_b, ivec3(c, 1), 0)[e], t);
    v_tb = mix(texelFetch(u_a, ivec3(c, 2), 0)[e], texelFetch(u_b, ivec3(c, 2), 0)[e], t);
    g = mix(texelFetch(u_a, ivec3(q, 3), 0).xy, texelFetch(u_b, ivec3(q, 3), 0).xy, t); }
  v_h = t < .5 ? a.x : b.x;
  v_n = vec3(-g * u_ex, 1.);
  float lon = u_g.x + p.x * u_g.z, lat = radians(u_g.y - p.y * u_g.z);
  gl_Position = u_m * vec4((lon - u_ox) / 360., -asinh(tan(lat)) / 6.283185307, h * 1000. * u_ex / (${CIRC.toFixed(2)} * cos(lat)), 1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 v_n; in float v_tb; flat in float v_h; flat in float v_al; out vec4 o;
uniform float u_op; uniform int u_modo, u_nb; uniform float u_bm[8]; uniform vec3 u_bc[8];
void main(){
  vec3 c;
  if (u_modo == 1) { c = u_bc[0]; for (int i = 0; i < u_nb; i++) if (v_h >= u_bm[i]) c = u_bc[i]; }
  else { float f = clamp((295. - v_tb) / 95., 0., 1.); c = mix(vec3(.55, .60, .68), vec3(1.), pow(f, .8)); }
  float l = max(0., dot(normalize(v_n), normalize(vec3(-.5, -.5, .8))));   // light from the north-west, as the relief shading
  c *= .62 + .45 * l;
  if (gl_FrontFacing) c *= .62;                       // seen from below
  float al = v_al * u_op; o = vec4(min(c, 1.) * al, al);
}`;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

// one NOAA image → 4 layers of (nx+1)×(ny+1) RGBA: 0 centre (height km, valid, K) · 1 heights of the 4 corners · 2 temperatures of
// the 4 corners · 3 slope at each corner of the grid (km per km), for the shading only
function preparar(nx, ny, h, tb, kmCelda){
  const W = nx + 1, H = ny + 1, N = W * H * 4, d = new Float32Array(N * CAPAS), at = (c, r) => c < 0 || r < 0 || c >= nx || r >= ny ? NaN : h[r * nx + c];
  const T = (c, r) => { const v = tb?.[r * nx + c]; return v > 0 ? v : 260; };
  // corner (c, r) of the grid touches the cells (c-1, r-1), (c, r-1), (c, r), (c-1, r)
  const VEC = [[-1, -1], [0, -1], [0, 0], [-1, 0]], ESQ = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const v = at(c, r); if (!(v > 0)) continue;
    const i = (r * W + c) * 4; d[i] = v; d[i + 1] = 1; d[i + 2] = T(c, r);
    for (let e = 0; e < 4; e++) { let s = 0, st = 0, n = 0;
      for (const [dc, dr] of VEC) { const cc = c + ESQ[e][0] + dc, rr = r + ESQ[e][1] + dr, w = at(cc, rr);
        if (w > 0 && Math.abs(w - v) < SALTO) { s += w; st += T(cc, rr); n++; } }
      d[N + i + e] = s / n; d[2 * N + i + e] = st / n; } }
  for (let r = 1; r < ny; r++) for (let c = 1; c < nx; c++) { const [a, b, e, f] = VEC.map(([dc, dr]) => at(c + dc, r + dr));
    if (!(Math.max(a, b, e, f) - Math.min(a, b, e, f) < SALTO)) continue;    // NaN or a jump: lit as flat
    const i = 3 * N + (r * W + c) * 4; d[i] = (b + e - a - f) / 2 / kmCelda; d[i + 1] = (f + e - a - b) / 2 / kmCelda; }
  return d;
}

function crear(m, opt = {}){
  const id = opt.id || "nubes3d", S = {ex:1, op:.9, modo:"ir", t:1, a:null, b:null, sig:null}, tex = new Map();
  let gl = null, prog, vao, U = {}, raf = 0, pide = 0, M = null, fallo = "";
  const bins = window.GoesProd?.P.ht.bins || [];
  function textura(idx, k, h, tb){
    if (tex.has(k)) { const x = tex.get(k); tex.delete(k); tex.set(k, x); return x; }
    const x = {t:gl.createTexture(), h, idx}, kc = idx.step * CIRC / 360 / 1000;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, x.t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA32F, idx.nx + 1, idx.ny + 1, CAPAS, 0, gl.RGBA, gl.FLOAT, preparar(idx.nx, idx.ny, h, tb, kc));
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); m.painter?.context.setDirty();   // MapLibre keeps its own record of the GL state
    tex.set(k, x);
    for (const [k0, x0] of tex) { if (tex.size <= GUARDA) break; if (x0 === S.a || x0 === S.b || x0 === x) continue; gl.deleteTexture(x0.t); tex.delete(k0); }
    return x;
  }
  const capa = {id, type:"custom", renderingMode:"3d",
    onAdd(map, g){
      if (!(g instanceof WebGL2RenderingContext)) { fallo = "Este navegador no tiene WebGL 2, necesario para las nubes en 3D."; return; }
      gl = g; const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      for (const u of ["u_a", "u_b", "u_m", "u_t", "u_ex", "u_ox", "u_n", "u_g", "u_op", "u_modo", "u_nb", "u_bm", "u_bc"]) U[u] = gl.getUniformLocation(prog, u);
      vao = gl.createVertexArray();
    },
    render(g, o){
      if (!gl || !S.b) return;
      const A = S.a || S.b, B = S.b, idx = B.idx, [W, , , N] = idx.bbox, ox = W + idx.nx * idx.step / 2, O = [(ox + 180) / 360, .5];
      const P = o?.defaultProjectionData?.mainMatrix || o?.modelViewProjectionMatrix || o, R = new Float32Array(16);
      for (let i = 0; i < 12; i++) R[i] = P[i];
      for (let r = 0; r < 4; r++) R[12 + r] = P[r] * O[0] + P[4 + r] * O[1] + P[12 + r];
      M = {P:Array.from(P)};
      gl.useProgram(prog); gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, B.t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, A.t);
      gl.uniform1i(U.u_a, 0); gl.uniform1i(U.u_b, 1); gl.uniformMatrix4fv(U.u_m, false, R); gl.uniform1f(U.u_t, S.a ? S.t : 1); gl.uniform1f(U.u_ex, S.ex); gl.uniform1f(U.u_ox, ox);
      gl.uniform2i(U.u_n, idx.nx, idx.ny); gl.uniform4f(U.u_g, W, N, idx.step, 0); gl.uniform1f(U.u_op, S.op); gl.uniform1i(U.u_modo, S.modo === "ht" ? 1 : 0);
      gl.uniform1i(U.u_nb, bins.length); gl.uniform1fv(U.u_bm, bins.map(b => b.min)); gl.uniform3fv(U.u_bc, bins.flatMap(b => hex(b.color)));
      gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      // first only the depth, then the colour: where clouds overlap only the nearest one is seen, whatever the drawing order
      gl.colorMask(false, false, false, false); gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, idx.nx * idx.ny);
      gl.colorMask(true, true, true, true); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, idx.nx * idx.ny);
      gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    },
    onRemove(){ cancelAnimationFrame(raf); if (gl) { for (const x of tex.values()) gl.deleteTexture(x.t); gl.deleteProgram(prog); gl.deleteVertexArray(vao); } tex.clear(); S.a = S.b = null; gl = null; }};
  m.addLayer(capa);

  // shows the image of a GOES frame; ms = length of the blend from the one before. → {t, det: 2 | 10 (km), igual: true when this
  // frame has no height and the one before stays}
  async function ver(idx, fr, ms = 300){
    if (fallo) return {error:fallo};
    const my = ++pide, p = fr.p.includes("ht2") ? "ht2" : fr.p.includes("ht") ? "ht" : null;
    const [h, tb] = p ? await Promise.all([GoesProd.field(idx, fr.t, p), GoesProd.field(idx, fr.t, "tb")]) : [];
    if (my !== pide || !gl) return null;
    if (!h) return S.sig ? {...S.sig, igual:true} : {nada:true};
    const sig = {t:fr.t, ms:fr.ms, det:p === "ht2" ? 2 : 10, tb:!!tb};
    if (S.sig?.t === fr.t && S.sig.det === sig.det) return S.sig;
    const x = textura(idx, fr.t + p, h, tb);
    S.a = S.b && ms ? S.b : null; S.b = x; S.sig = sig; S.t = 0; cancelAnimationFrame(raf);
    const t0 = performance.now(), paso = () => { S.t = S.a ? Math.min(1, (performance.now() - t0) / ms) : 1; if (S.t >= 1) S.a = null; else raf = requestAnimationFrame(paso); m.triggerRepaint(); };
    paso(); return sig;
  }
  // the cloud under a point of the screen: the line of sight is followed until it crosses the surface that is drawn
  function toca(pt){
    if (!M || !S.b) return null;
    const cv = m.getCanvas(), X = pt.x / cv.clientWidth * 2 - 1, Y = 1 - pt.y / cv.clientHeight * 2, I = inversa(M.P); if (!I) return null;
    const q = z => { const v = [0, 1, 2, 3].map(r => I[r] * X + I[4 + r] * Y + I[8 + r] * z + I[12 + r]); return v.slice(0, 3).map(k => k / v[3]); };
    const A = q(-1), B = q(1), {idx, h} = S.b, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
    // only the stretch of the line between 20 km (as drawn) and the sea
    const zk = 1000 / CIRC / Math.cos((idx.bbox[1] + idx.bbox[3]) / 2 * Math.PI / 180), z1 = 20 * S.ex * zk;
    const u = z => (z - A[2]) / (B[2] - A[2]); let a = u(z1), b = u(0); if (!(isFinite(a) && isFinite(b))) return null; if (a > b) [a, b] = [b, a]; a = Math.max(0, a); b = Math.min(1, b); if (a >= b) return null;
    let ant = null; const n = 3000;
    for (let i = 0; i <= n; i++) { const f = a + (b - a) * i / n, p = A.map((v, k) => v + (B[k] - v) * f), lo = p[0] * 360 - 180, la = lat(p[1]);
      const c = GoesProd.cellOf(idx, la, lo), v = c < 0 ? NaN : h[c]; if (!(v > 0)) { ant = null; continue; }
      const dif = p[2] / zk / S.ex - v;
      if (ant && dif * ant.dif <= 0 && Math.abs(v - ant.v) < SALTO) { const te = m.queryTerrainElevation?.([lo, la]);
        return te != null && te > v * 1000 * S.ex ? null : {lat:la, lon:lo, km:v, ...S.sig}; }
      ant = {dif, v}; }
    return null;
  }
  const pinta = () => m.triggerRepaint();
  return {ver, toca, exag(v){ if (v !== undefined) { S.ex = +v; pinta(); } return S.ex; }, color(v){ if (v) { S.modo = v; pinta(); } return S.modo; },
    opacidad(v){ if (v !== undefined) { S.op = +v; pinta(); } return S.op; }, estado:() => S.sig, error:() => fallo,
    quitar(){ pide++; cancelAnimationFrame(raf); if (m.getLayer(id)) m.removeLayer(id); S.sig = null; }};
}
function inversa(a){   // 4×4, column major
  const n = []; for (let i = 0; i < 4; i++) n.push([0, 1, 2, 3].map(c => a[c * 4 + i]).concat([0, 1, 2, 3].map(c => +(c === i))));
  for (let i = 0; i < 4; i++) { let p = i; for (let k = i + 1; k < 4; k++) if (Math.abs(n[k][i]) > Math.abs(n[p][i])) p = k; if (!n[p][i]) return null; [n[i], n[p]] = [n[p], n[i]];
    const d = n[i][i]; n[i] = n[i].map(v => v / d); for (let k = 0; k < 4; k++) if (k !== i) { const f = n[k][i]; n[k] = n[k].map((v, j) => v - f * n[i][j]); } }
  const o = new Array(16); for (let i = 0; i < 4; i++) for (let c = 0; c < 4; c++) o[c * 4 + i] = n[i][4 + c]; return o;
}
return {crear, SALTO};
})();
window.Nubes3D = Nubes3D;
