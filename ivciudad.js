// 🧸 Ibagué Vivo: the toy city drawn in one MapLibre custom WebGL layer (Jack 2026-12-18).
// · Buildings: catastro blocks of comuna1.json (tools/ibague_vivo.py), roof colour from the Alcaldía 3D model and ground height
//   per block ("c", "g": tools/ibague_vivo_colores.py). Walls get facade details in the shader: windows on every 3 m floor with
//   frames and sills, cornice lines, shopfronts and doors on the ground floor, darker at the foot (toy "ambient occlusion"),
//   and at night some windows lit.
// · Trees: Censo de Arbolado urbano de Ibagué (datos.gov.co am4p-tz7w): real place, height, trunk and crown of each tree; palms
//   and flowering species (ocobo pink, guayacán yellow…) in their colours. arboles.bin (IVA1).
// Local metres east/north/up from the origin in comuna1.json ("o", "h0"); the model heights are ~4 m above the terrain DEM.
"use strict";
const IVCiudad = (() => {
  let sun = [0, 0, 1], noche = 0;
  const KY = 110574;
  // ---- small ear-clipping triangulation for roof polygons (outer ring, CCW) ----
  function ear(pts){
    const n = pts.length, idx = [...Array(n).keys()], out = [];
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
    let guard = 0;
    while (idx.length > 3 && guard++ < 5000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length], a = pts[ia], b = pts[ib], c = pts[ic];
        if (cross(a, b, c) <= 1e-9) continue;
        let ok = true;
        for (const j of idx) if (j !== ia && j !== ib && j !== ic && inside(pts[j], a, b, c)) { ok = false; break; }
        if (!ok) continue;
        out.push(ia, ib, ic); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) break;
    }
    if (idx.length === 3) out.push(...idx);
    else for (let i = 1; i + 1 < idx.length; i++) out.push(idx[0], idx[i], idx[i + 1]);   // fallback: fan
    return out;
  }
  const hex = h => [0, 2, 4].map(k => parseInt(h.slice(k, k + 2), 16) || 200);
  // ---- geometry: float32 [x,y,z, nx,ny,nz, u,v] + u8 [r,g,b,kind] (kind 0 roof, 1 wall, 2 tree) ----
  function construir(d, colores, arb){
    const [lon0, lat0] = d.o, KX = 111320 * Math.cos(lat0 * Math.PI / 180);
    const F = [], C = [], I = []; let nv = 0;
    const v = (x, y, z, nx, ny, nz, u, w, c, k) => { F.push(x, y, z, nx, ny, nz, u, w); C.push(c[0], c[1], c[2], k); return nv++; };
    d.p.forEach(([b, t, rings], i) => {
      const e = rings[0]; let pts = [], x = 0, y = 0;
      for (let k = 0; k < e.length; k += 2) { x += e[k]; y += e[k + 1]; pts.push([(x / 1e6 - lon0) * KX, (y / 1e6 - lat0) * KY]); }
      if (pts.length < 3) return;
      let A = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
      if (A < 0) pts.reverse();
      const g = d.g[i], z0 = g + b * 3 - (b ? 0 : 3), z1 = g + t * 3, base = g + b * 3, {cr, cw} = colores[i];
      let u = 0;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k], q = pts[(k + 1) % pts.length], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); if (L < .05) continue;
        const nx = dy / L, ny = -dx / L;
        const a = v(p[0], p[1], z0, nx, ny, 0, u, z0 - g, cw, 1), b2 = v(q[0], q[1], z0, nx, ny, 0, u + L, z0 - g, cw, 1),
              c = v(q[0], q[1], z1, nx, ny, 0, u + L, z1 - g, cw, 1), dd = v(p[0], p[1], z1, nx, ny, 0, u, z1 - g, cw, 1);
        I.push(a, b2, c, a, c, dd); u += L;
      }
      const r0 = nv; for (const p of pts) v(p[0], p[1], z1, 0, 0, 1, p[0], p[1], cr, 0);
      for (const k of ear(pts)) I.push(r0 + k);
      void base;
    });
    // trees
    const ICO = icosfera();
    const COLS = {0:[[92,158,72], [76,140,64], [112,168,78], [66,126,60]], 1:[[240,150,190]], 2:[[244,206,60]], 3:[[240,138,62]], 4:[[166,124,218]], 9:[[104,166,74]]};
    for (let k = 0; k < arb.length; k += 7) {
      const [x, y, g, alt, fus, r, tipo] = arb.subarray(k, k + 7), hs = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const pal = tipo === 9, col = (COLS[tipo] || COLS[0])[Math.floor(hs * (COLS[tipo] || COLS[0]).length)];
      const tz = pal ? alt - Math.min(1.2, alt * .25) : fus, w = pal ? .22 : Math.max(.12, Math.min(.35, r * .08));
      const t0 = nv;   // trunk: a thin box from 1.5 m under the ground into the crown
      for (const [dx, dy] of [[-w,-w],[w,-w],[w,w],[-w,w]]) { v(x + dx, y + dy, g - 1.5, dx / w, dy / w, 0, 0, 0, [120, 88, 60], 2); v(x + dx, y + dy, g + tz + .3, dx / w, dy / w, 0, 0, 0, [120, 88, 60], 2); }
      for (let q = 0; q < 4; q++) { const a = t0 + q * 2, b = t0 + ((q + 1) % 4) * 2; I.push(a, b, a + 1, b, b + 1, a + 1); }
      const cr = pal ? Math.max(1.2, Math.min(r, 3)) : r, ch = pal ? 1.1 : Math.max(1.2, alt - fus), cz = g + tz + ch / 2 - (pal ? .2 : 0), c0 = nv;
      for (const [vx, vy, vz] of ICO.v) v(x + vx * cr, y + vy * cr, cz + vz * ch / 2, vx, vy, vz, 0, 0, col, 2);
      for (const f of ICO.f) I.push(c0 + f[0], c0 + f[1], c0 + f[2]);
    }
    return {F:new Float32Array(F), C:new Uint8Array(C), I:new Uint32Array(I), lon0, lat0};
  }
  function icosfera(){ const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
    let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    const mid = {}, m = (a, b) => { const k = a < b ? a + "," + b : b + "," + a; if (mid[k] == null) { const p = v[a].map((x, i) => x + v[b][i]), l = Math.hypot(...p); mid[k] = v.push(p.map(x => x / l)) - 1; } return mid[k]; };
    f = f.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    return {v, f}; }
  const VS = `#version 300 es
  uniform mat4 u_m; in vec3 a_p; in vec3 a_n; in vec2 a_uv; in vec4 a_c;
  out vec3 v_p; out vec3 v_n; out vec2 v_uv; out vec3 v_c; flat out int v_k;
  void main(){ v_p = a_p; v_n = a_n; v_uv = a_uv; v_c = a_c.rgb; v_k = int(a_c.a * 255. + .5); gl_Position = u_m * vec4(a_p, 1.); }`;
  const FS = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche;
  in vec3 v_p; in vec3 v_n; in vec2 v_uv; in vec3 v_c; flat in int v_k; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 n = normalize(v_n), s = normalize(u_sun);
    float dif = max(dot(n, s), 0.), amb = .52 + .18 * n.z;
    vec3 c = v_c, luz = vec3(0.);
    if (v_k == 1) {                                   // wall: facade details
      float h = v_uv.y, fl = floor(h / 3.), fv = fract(h / 3.), cu = floor(v_uv.x / 3.2), fu = fract(v_uv.x / 3.2);
      float r = hash(vec2(cu, fl) + floor(v_p.xy / 40.));
      c *= mix(.72, 1., smoothstep(0., 2.5, h));       // darker at the foot
      if (h > .2) {
        if (fv > .9) c *= .8;                          // cornice line between floors
        if (fl < 1.) {                                 // ground floor: shopfronts and doors
          if (fu > .12 && fu < .88 && fv < .72) { c = mix(vec3(.24,.27,.30), c, .25); if (r > .55 && fu > .4 && fu < .6) c = vec3(.38,.26,.18);
            if (r < .5) luz = vec3(1., .78, .45) * .9; }
        } else if (fu > .24 && fu < .76 && fv > .28 && fv < .78) {
          bool marco = fu < .29 || fu > .71 || fv < .33 || fv > .73;
          c = marco ? mix(c, vec3(1.), .55) : mix(vec3(.26,.34,.44), vec3(.62,.74,.86), .35 * dif + .15 * r);
          if (!marco && r < .38) luz = vec3(1., .82, .5);
        } else if (fv > .24 && fv < .28 && fu > .2 && fu < .8) c *= .82;   // sill shadow
      }
    } else if (v_k == 0) {                              // roof: a touch lighter, with a faint edge tile pattern
      c = min(c * 1.06, 1.) * (.96 + .04 * hash(floor(v_uv * .8)));
    }
    vec3 dia = c * (amb + .55 * dif);
    vec3 noc = c * vec3(.16, .18, .30) * (.8 + .4 * n.z) + luz * (v_k == 1 ? 1. : 0.);
    o = vec4(mix(dia, noc, u_noche), 1.);
  }`;
  function mult(a, b){ const r = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; }
  function capa(G, h0){
    let prog, vao, model, gl, U = {};
    return {id:"ciudad", type:"custom", renderingMode:"3d",
      onAdd(map, g){ gl = g;
        const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
        prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const fb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, G.F, gl.STATIC_DRAW);
        const at = (nm, n, off) => { const l = gl.getAttribLocation(prog, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, off); };
        at("a_p", 3, 0); at("a_n", 3, 12); at("a_uv", 2, 24);
        const cb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, G.C, gl.STATIC_DRAW);
        const lc = gl.getAttribLocation(prog, "a_c"); gl.enableVertexAttribArray(lc); gl.vertexAttribPointer(lc, 4, gl.UNSIGNED_BYTE, true, 0, 0);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, G.I, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        for (const u of ["u_m", "u_sun", "u_noche"]) U[u] = gl.getUniformLocation(prog, u);
        const c = maplibregl.MercatorCoordinate.fromLngLat([G.lon0, G.lat0], h0 - 4), s = c.meterInMercatorCoordinateUnits();
        model = new Float64Array([s,0,0,0, 0,-s,0,0, 0,0,s,0, c.x,c.y,c.z,1]);
      },
      render(g, a){
        const P = a?.defaultProjectionData?.mainMatrix || a?.modelViewProjectionMatrix || a;
        gl.useProgram(prog); gl.uniformMatrix4fv(U.u_m, false, new Float32Array(mult(P, model)));
        gl.uniform3fv(U.u_sun, sun); gl.uniform1f(U.u_noche, noche);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
        gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, G.I.length, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
      }};
  }
  async function arboles(url){
    const b = await (await fetch(url)).arrayBuffer(), dv = new DataView(b);
    if (String.fromCharCode(...new Uint8Array(b, 0, 4)) !== "IVA1") throw new Error("árboles: formato");
    return new Float32Array(b.slice(32, 32 + dv.getUint32(28, true) * 28));
  }
  return {
    async poner(map, d, colores, urlArb){ const arb = await arboles(urlArb).catch(() => new Float32Array(0));
      const G = construir(d, colores.map(({cr, cw}) => ({cr:hex(cr.replace("#", "")), cw:hex(cw.replace("#", ""))})), arb); map.addLayer(capa(G, d.h0)); return {vertices:G.F.length / 8, arboles:arb.length / 7}; },
    sol(dir, n){ sun = dir; noche = n; }
  };
})();
