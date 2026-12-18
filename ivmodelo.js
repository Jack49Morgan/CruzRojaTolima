// 🛩️ Ibagué Vivo: buildings from the Alcaldía 3D model (Falcon Precision 2025), baked to shapes only (no photo texture) by
// tools/ibague_vivo_modelo.py: one ~0.5 MB file (data/ibague-vivo/modelo-centro.bin) drawn by a MapLibre custom WebGL layer.
// Flat shading from screen derivatives (no normals stored); colours sampled from the model photos (IVM2), trees replaced
// by clean crowns; sun direction and night windows
// come from ibague-vivo.html (IVModelo.sol(dir, noche)). Small example: ~250 m around Plaza de Bolívar (Jack 2026-12-17).
"use strict";
const IVModelo = (() => {
  let L = null, sun = [0, 0, 1], noche = 0;
  async function cargar(url){
    const b = await (await fetch(url)).arrayBuffer(), dv = new DataView(b);
    const ver = String.fromCharCode(...new Uint8Array(b, 0, 4)); if (ver !== "IVM1" && ver !== "IVM2") throw new Error("modelo: formato");
    const lon0 = dv.getFloat64(4, true), lat0 = dv.getFloat64(12, true), h0 = dv.getFloat64(20, true), nV = dv.getUint32(28, true), nT = dv.getUint32(32, true);
    let o = 36; const pos = new Int16Array(b.slice(o, o + nV * 6)); o += nV * 6;
    const hag = new Uint8Array(b, o, nV); o += nV;
    let col; if (ver === "IVM2") { col = new Uint8Array(b, o, nV * 3); o += nV * 3; } else col = new Uint8Array(nV * 3).fill(225);
    o += nV % 2;
    if (nV >= 65536) o += (4 - o % 4) % 4;
    const idx = nV < 65536 ? new Uint16Array(b.slice(o, o + nT * 6)) : new Uint32Array(b.slice(o, o + nT * 12)); o += idx.byteLength;
    const arb = ver === "IVM2" && o + 4 <= b.byteLength ? new Float32Array(b.slice(o + 4, o + 4 + dv.getUint32(o, true) * 20)) : new Float32Array(0);
    return juntar({lon0, lat0, h0, nV, nT, pos, hag, col, idx}, arboles(arb));
  }
  // 🌳 trees: the green, lumpy parts of the photo model are replaced by clean low-poly crowns (+ trunk)
  const ICO = (() => { const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
    let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    const mid = {}, m = (a, b) => { const k = a < b ? a + "," + b : b + "," + a; if (mid[k] == null) { const p = v[a].map((x, i) => x + v[b][i]), l = Math.hypot(...p); mid[k] = v.push(p.map(x => x / l)) - 1; } return mid[k]; };
    f = f.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    return {v, f}; })();
  function arboles(a){
    const P = [], C = [], I = [];
    for (let k = 0; k < a.length; k += 5) {
      const [x, y, g, t, r] = a.subarray(k, k + 5), ch = Math.max(2, Math.min(t - g - 1.5, r * 1.9)), cz = t - ch / 2, n0 = P.length / 3;
      const hs = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const verde = [[96,160,70], [80,145,66], [120,172,80], [70,130,62]][Math.floor(hs * 4)];   // toy greens
      for (const [vx, vy, vz] of ICO.v) { const j = 1 + .05 * (Math.sin(vx * 7 + hs * 9) * Math.cos(vy * 5 + vz * 3));   // a little irregular
        P.push(x + vx * r * j, y + vy * r * j, cz + vz * ch / 2 * j); C.push(...verde); }
      for (const f of ICO.f) I.push(n0 + f[0], n0 + f[1], n0 + f[2]);
      const b0 = P.length / 3, w = Math.max(.18, r * .07), zt = cz - ch * .3;   // trunk: a thin box from the ground into the crown
      for (const [dx, dy] of [[-w,-w],[w,-w],[w,w],[-w,w]]) { P.push(x + dx, y + dy, g); P.push(x + dx, y + dy, zt); C.push(96,72,52, 96,72,52); }
      for (let q = 0; q < 4; q++) { const a0 = b0 + q * 2, a1 = b0 + ((q + 1) % 4) * 2; I.push(a0, a1, a0 + 1, a1, a1 + 1, a0 + 1); }
    }
    return {P, C, I};
  }
  function juntar(M, A){
    const n = A.P.length / 3; if (!n) return M;
    const nV = M.nV + n, pos = new Int16Array(nV * 3), hag = new Uint8Array(nV), col = new Uint8Array(nV * 3);
    pos.set(M.pos); col.set(M.col); hag.set(M.hag);
    for (let i = 0; i < A.P.length; i++) pos[M.nV * 3 + i] = Math.round(A.P[i] * 10);
    col.set(A.C, M.nV * 3);                                                  // hag 0 on trees: no night windows
    const idx = new Uint32Array(M.idx.length + A.I.length); idx.set(M.idx); for (let i = 0; i < A.I.length; i++) idx[M.idx.length + i] = A.I[i] + M.nV;
    return {...M, nV, nT:idx.length / 3, pos, hag, col, idx};
  }
  const VS = `#version 300 es
  uniform mat4 u_m; in vec3 a_p; in float a_h; in vec3 a_c; out vec3 v_w; out float v_h; out vec3 v_c;
  void main(){ v_w = a_p * .1; v_h = a_h; v_c = a_c; gl_Position = u_m * vec4(v_w, 1.); }`;
  const FS = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche; in vec3 v_w; in float v_h; in vec3 v_c; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 n = normalize(cross(dFdx(v_w), dFdy(v_w)));
    float t = clamp(v_h / 30., 0., 1.);
    // the model's own colours (sampled from its photos); the photos already hold some shade, so the sun is gentler
    float l = .78 + .34 * max(dot(n, normalize(u_sun)), 0.);
    vec3 c = min(v_c * 1.08, 1.) * l;
    // night: dark blue, and lit windows on the walls (one cell per floor, 3 m wide)
    vec3 nc = mix(vec3(.18,.21,.33), vec3(.27,.29,.45), t) * (.7 + .3 * max(n.z, 0.));
    if (abs(n.z) < .35 && v_h > 1.5) {
      vec2 cell = vec2(floor((v_w.x + v_w.y) / 3.), floor(v_h / 3.));
      vec2 f = vec2(fract((v_w.x + v_w.y) / 3.), fract(v_h / 3.));
      if (hash(cell) < .45 && f.x > .2 && f.x < .8 && f.y > .3 && f.y < .8) nc = vec3(1., .82, .45);
    }
    if (v_h < .5) nc = v_c * .28 + vec3(.0, .02, .06);                   // trees at night: dark green
    else nc = mix(nc, v_c * .35, .25);
    o = vec4(mix(c, nc, u_noche), 1.);
  }`;
  function mult(a, b){ const r = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; }
  function capa(M){
    let prog, vao, model, gl;
    return {id:"modelo3d", type:"custom", renderingMode:"3d",
      onAdd(map, g){ gl = g;
        const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
        prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
        vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const buf = (data, loc, n, type, norm) => { const bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, norm, 0, 0); };
        buf(M.pos, gl.getAttribLocation(prog, "a_p"), 3, gl.SHORT, false);
        buf(M.hag, gl.getAttribLocation(prog, "a_h"), 1, gl.UNSIGNED_BYTE, false);
        buf(M.col, gl.getAttribLocation(prog, "a_c"), 3, gl.UNSIGNED_BYTE, true);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.idx, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        // local metres (east, north, up) -> mercator; model heights are above sea level like the terrain (~4 m lower fits the DEM)
        const c = maplibregl.MercatorCoordinate.fromLngLat([M.lon0, M.lat0], M.h0 - 4), s = c.meterInMercatorCoordinateUnits();
        model = new Float64Array([s,0,0,0, 0,-s,0,0, 0,0,s,0, c.x,c.y,c.z,1]);
      },
      render(g, a){
        const P = a?.defaultProjectionData?.mainMatrix || a?.modelViewProjectionMatrix || a;
        gl.useProgram(prog); gl.uniformMatrix4fv(gl.getUniformLocation(prog, "u_m"), false, new Float32Array(mult(P, model)));
        gl.uniform3fv(gl.getUniformLocation(prog, "u_sun"), sun); gl.uniform1f(gl.getUniformLocation(prog, "u_noche"), noche);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
        gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, M.nT * 3, M.idx instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, 0);
        gl.bindVertexArray(null);
      }};
  }
  return {
    async poner(map, url){ const M = await cargar(url); L = capa(M); map.addLayer(L); return M; },
    sol(dir, n){ sun = dir; noche = n; }
  };
})();
