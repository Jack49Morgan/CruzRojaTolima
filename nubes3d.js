/* ☁️ Nubes en 3D (Jack 2026-12-24): the top of the clouds as a surface over the relief, at the height NOAA measures.
   Used by lluvia3d.js (the tablero's 3D view); follows the same GOES time bar.
   Only NOAA's own data, on the 0.02° grid of tools/goes_productos.py:
     · height  ABI-L2-ACHA2KMF, 2 km pixel ("ht2"); images copied before it was added fall back to ABI-L2-ACHAF, 10 km ("ht")
     · colour  temperature of the top, band 13 (ABI-L2-CMIPF, "tb"), or the height classes of the 2D layer
   What is drawn is only the measured top, as soft puffs (Jack 2026-12-24: "smooth them and make them look more like clouds"):
   the top of each puff is the NOAA height averaged with the cells around it of a similar height (closer than SALTO), so a high cloud
   and the low one beside it stay apart. A cell with few similar cells around is drawn fainter. The fluffy texture, the soft edges
   and the thickness of the puffs are only drawing: the panel says so, and tapping a cloud gives the NOAA value of that cell as is.
   No parallax correction is needed: GOES-19 stands almost overhead (75.2° W, 0°), so a 15 km top is displaced about 1 km.
   Between two images of a replay the surface blends for a moment (no flashing); once it stops it is one NOAA image.
   opt.reloj (lluvia-video3d.js): a function with the time in ms that the blend follows instead of the real clock.
   Usage: const n = Nubes3D.crear(map); n.ver(idx, frame, ms); n.exag(1..5); n.color("ir"|"ht"); n.opacidad(0..1); n.toca(point); n.quitar() */
const Nubes3D = (() => {
"use strict";
const SALTO = 2;        // km: cells farther apart than this in height are different clouds
const CAPAS = 2, GUARDA = 8;   // texture layers per image; images kept on the graphics card
const LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent));
const K = LIGERO ? 1 : 2;      // puffs per cell side
const CIRC = 40075016.68;
const VS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray u_a, u_b; uniform mat4 u_m; uniform float u_t, u_ex, u_ox; uniform ivec2 u_n; uniform vec4 u_g;  // u_g: west, north, step
uniform vec4 u_v;   // sin and cos of the bearing, sin and cos of the pitch
out vec2 v_q; out vec2 v_r; out float v_tb, v_al, v_luz; flat out float v_h;
float az(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main(){
  // the puffs are drawn from the far side of the view to the near one, so the near ones cover the far ones
  ivec2 n = u_n * ${K}, c; vec2 ade = vec2(u_v.x, -u_v.y);
  if (abs(ade.x) > abs(ade.y)) c = ivec2(gl_InstanceID / n.y, gl_InstanceID % n.y); else c = ivec2(gl_InstanceID % n.x, gl_InstanceID / n.x);
  if (ade.x > 0.) c.x = n.x - 1 - c.x; if (ade.y > 0.) c.y = n.y - 1 - c.y;
  vec2 id = vec2(c), z = vec2(az(id), az(id + 71.)), p = (id + .5 + (z - .5) * .9) / float(${K}), uv = p / vec2(u_n);
  ivec2 q = clamp(ivec2(p), ivec2(0), u_n - 1);
  vec4 a = texelFetch(u_a, ivec3(q, 0), 0), b = texelFetch(u_b, ivec3(q, 0), 0);   // height, cover (0 to 1), temperature, height as measured
  gl_Position = vec4(2., 2., 2., 1.);
  if (a.y + b.y < .02) return;
  float t = a.y < .01 ? 1. : b.y < .01 ? 0. : u_t;     // cloud in only one of the two images: it keeps that height and fades
  float cub = mix(a.y, b.y, u_t), h = mix(a.x, b.x, t), hl = mix(texture(u_a, vec3(uv, 0.)).x, texture(u_b, vec3(uv, 0.)).x, t);
  if (abs(hl - h) < .6) h = hl;                         // not across the jump between two clouds
  v_tb = mix(a.z, b.z, t); v_h = t < .5 ? a.w : b.w;
  vec2 g = mix(texelFetch(u_a, ivec3(q, 1), 0).xy, texelFetch(u_b, ivec3(q, 1), 0).xy, t) * u_ex;
  v_luz = clamp(dot(normalize(vec3(-g, 1.)), normalize(vec3(-.5, -.5, .8))) / .75, .35, 1.25);   // light from the north-west, as the relief shading
  // a flattened puff: R wide, V high, its top at the height of the cloud
  float R = (${K === 1 ? "2.9" : "2.2"} + 1.5 * z.x) * (.6 + .4 * cub), V = (.45 + .45 * z.y) * sqrt(u_ex);
  float lon = u_g.x + p.x * u_g.z, lat = radians(u_g.y - p.y * u_g.z), e = 1000. / (${CIRC.toFixed(2)} * cos(lat));
  vec3 top = vec3((lon - u_ox) / 360., -asinh(tan(lat)) / 6.283185307, h * u_ex * e), cen = top - vec3(0., 0., V * e);
  v_q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float d = sqrt(R * R * u_v.w * u_v.w + V * V * u_v.z * u_v.z);
  vec3 der = vec3(u_v.y, u_v.x, 0.) * R, arr = vec3(ade * R * R * u_v.w, V * V * u_v.z) / d;     // outline of that puff seen from the camera
  vec4 P = u_m * vec4(cen + (der * v_q.x + arr * v_q.y) * e, 1.), T = u_m * vec4(top, 1.);
  P.z = T.z / T.w * P.w; gl_Position = P;               // hidden by the relief only when its top is
  float an = z.x * 6.2832; v_r = mat2(cos(an), sin(an), -sin(an), cos(an)) * v_q * .21 + z * 7.;
  v_al = smoothstep(0., .75, cub);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 v_q; in vec2 v_r; in float v_tb, v_al, v_luz; flat in float v_h; out vec4 o;
uniform sampler2D u_ru; uniform float u_op; uniform int u_modo, u_nb; uniform float u_bm[8]; uniform vec3 u_bc[8];
void main(){
  float r = dot(v_q, v_q); if (r > 1.) discard;
  float ru = texture(u_ru, v_r).r, d = smoothstep(.0, .75, (1. - r) * 1.25 - ru * .85);   // ragged, soft edge
  float al = d * v_al * u_op * .62; if (al < .004) discard;
  vec3 c;
  if (u_modo == 1) { c = u_bc[0]; for (int i = 0; i < u_nb; i++) if (v_h >= u_bm[i]) c = u_bc[i]; }
  else { float f = clamp((295. - v_tb) / 95., 0., 1.); c = mix(vec3(.70, .74, .80), vec3(1.), pow(f, .7)); }
  float l = .62 + .30 * v_luz + .13 * v_q.y - .16 * (ru - .5);         // lit on top, darker below
  c = min(c * mix(vec3(.80, .87, 1.), vec3(1.), clamp(l, 0., 1.)) * l * 1.06, 1.);
  o = vec4(c * al, al);
}`;
// soft noise that repeats without a seam, for the texture of the puffs
function ruido(n = 128){
  const d = new Float32Array(n * n); let s = 7; const az = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (const [f, a] of [[4, .5], [8, .27], [16, .15], [32, .08]]) { const g = Array.from({length:f * f}, az), k = n / f, su = x => x * x * (3 - 2 * x);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const X = x / k, Y = y / k, i = X | 0, j = Y | 0, u = su(X - i), v = su(Y - j), i1 = (i + 1) % f, j1 = (j + 1) % f;
      d[y * n + x] += a * ((g[j * f + i] * (1 - u) + g[j * f + i1] * u) * (1 - v) + (g[j1 * f + i] * (1 - u) + g[j1 * f + i1] * u) * v); } }
  return Uint8Array.from(d, v => Math.max(0, Math.min(255, (v - .2) / .6 * 255)));
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

// one NOAA image → 2 layers of nx×ny RGBA: 0 smoothed height (km), cover (share of the cells around that belong to the same cloud),
// temperature (K), height as measured · 1 slope (km per km), for the light only
function preparar(nx, ny, h, tb, kmCelda, det){
  const N = nx * ny * 4, d = new Float32Array(N * CAPAS), r0 = det === 10 ? 5 : 2, sg = det === 10 ? 2.6 : 1.3, W = [];
  for (let y = -r0; y <= r0; y++) for (let x = -r0; x <= r0; x++) W.push([x, y, Math.exp(-(x * x + y * y) / (2 * sg * sg))]);
  const nW = W.length, WX = Int8Array.from(W, w => w[0]), WY = Int8Array.from(W, w => w[1]), WK = Float64Array.from(W, w => w[2]);
  let u = h;
  for (let paso = 0; paso < 2; paso++) { const s = new Float32Array(nx * ny).fill(NaN);
    for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const i = r * nx + c, v = u[i]; if (!(v > 0)) continue;
      let a = 0, w = 0, t = 0, tot = 0;
      for (let n = 0; n < nW; n++) { const cc = c + WX[n], rr = r + WY[n], k = WK[n]; if (cc < 0 || rr < 0 || cc >= nx || rr >= ny) continue; tot += k;
        const j = rr * nx + cc, q = u[j]; if (!(q > 0) || Math.abs(q - v) >= SALTO) continue; a += q * k; w += k; t += (tb?.[j] > 0 ? tb[j] : 260) * k; }
      s[i] = a / w; if (!paso) { const bo = Math.min(1, (Math.min(c, r, nx - 1 - c, ny - 1 - r) + .5) / 5);   // fades at the border of the Tolima crop, not a straight cut
        d[i * 4 + 1] = bo * Math.max(.3, Math.min(1, w / tot * 1.35)); d[i * 4 + 2] = t / w; d[i * 4 + 3] = v; } }
    u = s; }
  const at = (c, r, v) => { const q = c < 0 || r < 0 || c >= nx || r >= ny ? NaN : u[r * nx + c]; return Math.abs(q - v) < SALTO ? q : v; };
  // empty cells take the height of a neighbour, so the interpolation at the edge of a cloud does not fall to the ground
  for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const i = r * nx + c, v = u[i], k = i * 4;
    if (v > 0) { d[k] = v; d[N + k] = (at(c + 1, r, v) - at(c - 1, r, v)) / 2 / kmCelda; d[N + k + 1] = (at(c, r + 1, v) - at(c, r - 1, v)) / 2 / kmCelda; continue; }
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const cc = c + x, rr = r + y; if (cc < 0 || rr < 0 || cc >= nx || rr >= ny) continue;
      const q = u[rr * nx + cc]; if (q > 0) { d[k] = q; break; } } }
  return d;
}

function crear(m, opt = {}){
  const ahora = opt.reloj || (() => performance.now()), id = opt.id || "nubes3d", S = {ex:1, op:.9, modo:"ir", t:1, a:null, b:null, sig:null}, tex = new Map();
  let gl = null, prog, vao, tru, U = {}, raf = 0, pide = 0, M = null, fallo = "";
  const bins = window.GoesProd?.P.ht.bins || [];
  function textura(idx, k, h, tb, det){
    if (tex.has(k)) { const x = tex.get(k); tex.delete(k); tex.set(k, x); return x; }
    const x = {t:gl.createTexture(), h, idx}, kc = idx.step * CIRC / 360 / 1000;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, x.t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA16F, idx.nx, idx.ny, CAPAS, 0, gl.RGBA, gl.FLOAT, preparar(idx.nx, idx.ny, h, tb, kc, det));
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v);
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
      for (const u of ["u_a", "u_b", "u_m", "u_t", "u_ex", "u_ox", "u_n", "u_g", "u_op", "u_modo", "u_nb", "u_bm", "u_bc", "u_v", "u_ru"]) U[u] = gl.getUniformLocation(prog, u);
      vao = gl.createVertexArray();
      tru = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tru); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 128, 0, gl.RED, gl.UNSIGNED_BYTE, ruido()); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null); map.painter?.context.setDirty();
    },
    render(g, o){
      if (!gl || !S.b || S.op <= 0) return; if (opt.reloj) S.t = S.a ? Math.min(1, (ahora() - S.t0) / S.ms) : 1;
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
      const be = m.getBearing() * Math.PI / 180, pi = m.getPitch() * Math.PI / 180; gl.uniform4f(U.u_v, Math.sin(be), Math.cos(be), Math.sin(pi), Math.cos(pi));
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tru); gl.uniform1i(U.u_ru, 2);
      gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, idx.nx * idx.ny * K * K);
      gl.depthMask(true); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    },
    onRemove(){ cancelAnimationFrame(raf); if (gl) { for (const x of tex.values()) gl.deleteTexture(x.t); gl.deleteProgram(prog); gl.deleteTexture(tru); gl.deleteVertexArray(vao); } tex.clear(); S.a = S.b = null; gl = null; }};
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
    const x = textura(idx, fr.t + p, h, tb, sig.det);
    S.a = S.b && ms ? S.b : null; S.b = x; S.sig = sig; S.t = 0; cancelAnimationFrame(raf); if (opt.reloj) { S.t0 = ahora(); S.ms = ms || 1; m.triggerRepaint(); return sig; }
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
