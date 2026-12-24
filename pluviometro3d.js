/* 🌧️ Rain gauges in 3D (Jack 2026-12-24): each station of the tablero's 3D view as a glass rain gauge on a post, drawn with
   WebGL 2 inside MapLibre (custom layer). Used by lluvia3d.js.
     · the water rises to the rain of the station at one scale for all the gauges (PX_MM pixels per mm, up to TOPE mm) and has the
       colour of the tablero's rain scale; an empty gauge is a station with no rain
     · the glass ends at the next multiple of MARCA mm; it has a line every MARCA mm and, seen close, a short one every 5 mm
     · the size follows the zoom, so a gauge reads the same over all Tolima and over one municipio; the post stands on the relief
   Usage: const p = Pluvio3D.crear(map, id); p.datos([{id, lat, lon, mm, c:"#rrggbb", p:{…}}]); p.toca(point) → p | null; p.quitar() */
const Pluvio3D = (() => {
"use strict";
const TOPE = 150, MARCA = 25, PX_MM = .7, RADIO = 6.5, POSTE = 7, CIRC = 40075016.68, LADOS = 40;
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a_p;   // cos and sin of the angle, radius (px), material
layout(location=1) in vec3 a_h;   // height = x px + y × water + z × glass
layout(location=2) in vec2 a_n;   // normal: outwards, up
layout(location=3) in vec4 i_p;   // place (mercator, from the origin) and water height in px
layout(location=4) in vec4 i_c;   // colour and glass height in px
uniform mat4 u_m; uniform float u_s;
out vec3 v_n, v_c; out float v_h; flat out float v_w; flat out int v_k;
void main(){
  float h = a_h.x + a_h.y * i_p.w + a_h.z * i_c.w;
  v_n = vec3(a_p.xy * a_n.x, a_n.y); v_c = i_c.rgb; v_h = h - ${POSTE + 3}.; v_w = i_p.w; v_k = int(a_p.w);
  if ((v_k == 1 || v_k == 2) && i_p.w <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }   // no water in an empty gauge
  gl_Position = u_m * vec4(i_p.xyz + vec3(a_p.x * a_p.z, -a_p.y * a_p.z, h) * u_s, 1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 v_n, v_c; in float v_h; flat in float v_w; flat in int v_k; out vec4 o;
uniform vec3 u_v, u_l, u_d;   // towards the camera, towards the light, right of the screen
void main(){
  vec3 n = normalize(v_n); if (v_k != 2 && dot(n, u_v) < 0.) n = -n;
  float luz = max(dot(n, u_l), 0.), br = pow(max(dot(n, normalize(u_l + u_v)), 0.), 40.), can = 1. - abs(dot(n, u_v));
  if (v_k == 0) { o = vec4(vec3(.93, .95, .97) * (.5 + .55 * luz) + .35 * br, 1.); return; }        // white body, post and funnel
  if (v_k == 1) { o = vec4(v_c * (.72 + .5 * luz) + .3 * br + vec3(.10, .14, .18) * (pow(can, 2.) + smoothstep(.5, 0., abs(dot(n, u_d) + .4))), 1.); return; }    // water
  if (v_k == 2) { o = vec4(mix(v_c, vec3(1.), .42), 1.); return; }                                   // its surface
  if (v_k == 5) { o = vec4(.23, .28, .33, 1.); return; }                                             // floor of the glass
  // glass: clear in front, whiter at the edges, a reflection on the light's side, and the scale
  float a = .13 + .55 * pow(can, 2.5), refl = smoothstep(.10, .0, abs(dot(n, u_d) + .55)) * .5; vec3 c = vec3(.90, .96, 1.);
  a = clamp(a + refl + br * .5, 0., .9);
  float mm = v_h / ${PX_MM.toFixed(2)}, w = fwidth(mm), lado = dot(n, u_d);
  float g = abs(mod(mm + ${(MARCA / 2).toFixed(2)}, ${MARCA.toFixed(1)}) - ${(MARCA / 2).toFixed(2)}), f = abs(mod(mm + 2.5, 5.) - 2.5);
  float r = (1. - smoothstep(w * .5, w * 1.3, g)) * step(3., mm) * step(-.35, lado);
  r = max(r, (1. - smoothstep(w * .4, w * 1.1, f)) * step(3., mm) * step(.45, lado) * smoothstep(1.1, .7, w));
  if (v_k == 3) r = 0.;                                                                              // far side of the glass: no scale
  bool osc = v_h < v_w && dot(v_c, vec3(.3, .59, .11)) < .5;
  c = mix(c, osc ? vec3(1.) : vec3(.04, .16, .36), r); a = mix(a, .85, r);
  o = vec4(c * a, a);
}`;
// one gauge: turned profiles [radius, [px, water, glass]] → rings of triangles
function malla(){
  const v = [], K = POSTE + 3, R = RADIO;
  const banda = (k, r0, h0, r1, h1, nr, nz) => { const l = Math.hypot(nr, nz);
    for (let i = 0; i < LADOS; i++) { const q = j => { const a = j / LADOS * 2 * Math.PI; return [Math.cos(a), Math.sin(a)]; }, a = q(i), b = q(i + 1);
      const p = (c, r, h) => v.push(...c, r, k, ...h, nr / l, nz / l);
      p(a, r0, h0); p(b, r0, h0); p(b, r1, h1); p(a, r0, h0); p(b, r1, h1); p(a, r1, h1); } };
  const solido = () => {
    banda(0, 1.1, [-40, 0, 0], 1.1, [POSTE, 0, 0], 1, 0);                                  // post, down into the relief
    banda(0, 1.1, [POSTE - 1.5, 0, 0], R + .6, [POSTE, 0, 0], .3, -1);                     // body under the glass
    banda(0, R + .6, [POSTE, 0, 0], R + .6, [K, 0, 0], 1, 0);
    banda(0, R + .6, [K, 0, 0], R - .5, [K, 0, 0], 0, 1); banda(5, R - .5, [K, 0, 0], 0, [K, 0, 0], 0, 1);   // dark floor: an empty gauge looks empty
    banda(1, R - .9, [K, 0, 0], R - .9, [K, 1, 0], 1, 0);                                  // water
    banda(2, R - .9, [K, 1, 0], 0, [K, 1, 0], 0, 1);
    banda(0, R + .1, [K - .6, 0, 1], R + 2.3, [K + 1.8, 0, 1], .8, -.6);                   // funnel
    banda(0, R + 2.3, [K + 1.8, 0, 1], R + 2.3, [K + 3.2, 0, 1], 1, 0);
    banda(0, R + 2.3, [K + 3.2, 0, 1], R + 1.4, [K + 3.2, 0, 1], 0, 1);
    banda(0, R + 1.4, [K + 3.2, 0, 1], R - .8, [K + .4, 0, 1], -.7, .7); };
  solido(); const n = v.length / 9;
  banda(3, R, [K, 0, 0], R, [K, 0, 1], 1, 0);
  const n2 = v.length / 9; banda(4, R, [K, 0, 0], R, [K, 0, 1], 1, 0);
  return {v:new Float32Array(v), n, n2, t:v.length / 9};
}
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
const altoAgua = mm => mm > 0 ? Math.max(1.5, Math.min(mm, TOPE) * PX_MM) : 0;
const altoVidrio = mm => Math.max(1, Math.ceil(Math.min(mm, TOPE) / MARCA)) * MARCA * PX_MM;

function crear(m, id){
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let gl = null, prog, vao, vb, ib, U = {}, G, st = [], fin = 0, P = null;
  const esc = () => Math.max(.9, Math.min(2.2, 1 + (m.getZoom() - 8) * .2)) / (512 * 2 ** m.getZoom());   // mercator units per px of the drawing
  const nivel = (s, t) => { const f = Math.min(1, Math.max(0, (t - s.t0) / s.ms)); return s.de + (s.a - s.de) * (1 - (1 - f) ** 3); };
  const capa = {id, type:"custom", renderingMode:"3d",
    onAdd(map, g){
      if (!(g instanceof WebGL2RenderingContext)) throw new Error("sin WebGL 2");
      gl = g; const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      for (const u of ["u_m", "u_s", "u_v", "u_l", "u_d"]) U[u] = gl.getUniformLocation(prog, u);
      G = malla(); vao = gl.createVertexArray(); vb = gl.createBuffer(); ib = gl.createBuffer(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, G.v, gl.STATIC_DRAW);
      [[0, 4, 0], [1, 3, 16], [2, 2, 28]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 36, o); });
      gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      [[3, 0], [4, 16]].forEach(([l, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, o); gl.vertexAttribDivisor(l, 1); });
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); map.painter?.context.setDirty();   // MapLibre keeps its own record of the GL state
    },
    render(g, o){
      if (!gl || !st.length) return;
      P = Array.from(o?.defaultProjectionData?.mainMatrix || o?.modelViewProjectionMatrix || o);
      const O = [st[0].x, st[0].y], R = new Float32Array(P), t = performance.now();
      for (let r = 0; r < 4; r++) R[12 + r] = P[r] * O[0] + P[4 + r] * O[1] + P[12 + r];
      for (const s of st) { s.z = (m.queryTerrainElevation([s.lon, s.lat]) || 0) * s.e; s.w = P[3] * s.x + P[7] * s.y + P[11] * s.z + P[15]; }
      const orden = [...st].sort((a, b) => b.w - a.w), D = new Float32Array(orden.length * 8);   // far to near: the glass is see-through
      orden.forEach((s, i) => D.set([s.x - O[0], s.y - O[1], s.z, nivel(s, t), ...s.rgb, s.v], i * 8));
      const b = m.getBearing() * Math.PI / 180, p = m.getPitch() * Math.PI / 180, V = [-Math.sin(b) * Math.sin(p), -Math.cos(b) * Math.sin(p), Math.cos(p)], d = [Math.cos(b), -Math.sin(b), 0];
      const l = V.map((v, i) => v * .55 - d[i] * .65 + (i === 2 ? .6 : 0)), ln = Math.hypot(...l);
      gl.useProgram(prog); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, D, gl.DYNAMIC_DRAW);
      gl.uniformMatrix4fv(U.u_m, false, R); gl.uniform1f(U.u_s, esc()); gl.uniform3fv(U.u_v, V); gl.uniform3fv(U.u_d, d); gl.uniform3fv(U.u_l, l.map(x => x / ln));
      gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, G.n, orden.length);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT); gl.drawArraysInstanced(gl.TRIANGLES, G.n, G.n2 - G.n, orden.length);
      gl.cullFace(gl.BACK); gl.drawArraysInstanced(gl.TRIANGLES, G.n2, G.t - G.n2, orden.length);
      gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (t < fin) m.triggerRepaint();
    },
    onRemove(){ if (gl) { gl.deleteBuffer(vb); gl.deleteBuffer(ib); gl.deleteVertexArray(vao); gl.deleteProgram(prog); } gl = null; }};
  m.addLayer(capa);

  function datos(xs){
    const t = performance.now(), antes = new Map(st.map(s => [s.id, nivel(s, t)])), ms = quieto ? 1 : antes.size ? 350 : 1100;
    st = xs.map(s => { const la = s.lat * Math.PI / 180;
      return {id:s.id, lat:s.lat, lon:s.lon, p:s.p, x:(s.lon + 180) / 360, y:.5 - Math.asinh(Math.tan(la)) / (2 * Math.PI), z:0, e:1 / (CIRC * Math.cos(la)),
        rgb:rgb(s.c), a:altoAgua(s.mm), v:altoVidrio(s.mm), de:antes.get(s.id) || 0, t0:t, ms}; });
    fin = t + ms + 50; m.triggerRepaint();
  }
  // the gauge under a point of the screen (the nearest to the camera), a few pixels wider than drawn so a finger finds it
  function toca(pt){
    if (!P || !st.length) return null;
    const cv = m.getCanvas(), W = cv.clientWidth, H = cv.clientHeight, s1 = esc(); let r = null;
    const q = (s, h) => { const z = s.z + h * s1, c = i => P[i] * s.x + P[4 + i] * s.y + P[8 + i] * z + P[12 + i], w = c(3); return w > 0 ? [(c(0) / w + 1) / 2 * W, (1 - c(1) / w) / 2 * H] : null; };
    for (const s of st) { const a = q(s, 0), b = q(s, POSTE + 6 + s.v), h = POSTE + 6 + s.v; if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, f = Math.max(0, Math.min(1, ((pt.x - a[0]) * dx + (pt.y - a[1]) * dy) / l2));
      const px = s1 * Math.hypot(P[0], P[4]) / s.w * W / 2;   // screen pixels per px of the drawing, at this station
      if (Math.hypot(pt.x - a[0] - f * dx, pt.y - a[1] - f * dy) <= (RADIO + 2.3) * px + 3 && (!r || s.w < r.w)) r = s; }
    return r && r.p;
  }
  return {datos, toca, quitar(){ if (m.getLayer(id)) m.removeLayer(id); st = []; }};
}
return {crear, TOPE, MARCA};
})();
window.Pluvio3D = Pluvio3D;
