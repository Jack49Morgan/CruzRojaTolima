// 🛩️ Ibagué Vivo: buildings from the Alcaldía 3D model (Falcon Precision 2025), baked to shapes only (no photo texture) by
// tools/ibague_vivo_modelo.py: one ~0.5 MB file (data/ibague-vivo/modelo-centro.bin) drawn by a MapLibre custom WebGL layer.
// Flat shading from screen derivatives (no normals stored); colour by height above ground; sun direction and night windows
// come from ibague-vivo.html (IVModelo.sol(dir, noche)). Small example: ~250 m around Plaza de Bolívar (Jack 2026-12-17).
"use strict";
const IVModelo = (() => {
  let L = null, sun = [0, 0, 1], noche = 0;
  async function cargar(url){
    const b = await (await fetch(url)).arrayBuffer(), dv = new DataView(b);
    if (String.fromCharCode(...new Uint8Array(b, 0, 4)) !== "IVM1") throw new Error("modelo: formato");
    const lon0 = dv.getFloat64(4, true), lat0 = dv.getFloat64(12, true), h0 = dv.getFloat64(20, true), nV = dv.getUint32(28, true), nT = dv.getUint32(32, true);
    let o = 36; const pos = new Int16Array(b.slice(o, o + nV * 6)); o += nV * 6;
    const hag = new Uint8Array(b, o, nV); o += nV + (nV % 2);
    const idx = nV < 65536 ? new Uint16Array(b, o, nT * 3) : new Uint32Array(b.slice(o + ((4 - o % 4) % 4)), 0, nT * 3);
    return {lon0, lat0, h0, nV, nT, pos, hag, idx};
  }
  const VS = `#version 300 es
  uniform mat4 u_m; in vec3 a_p; in float a_h; out vec3 v_w; out float v_h;
  void main(){ v_w = a_p * .1; v_h = a_h; gl_Position = u_m * vec4(v_w, 1.); }`;
  const FS = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche; in vec3 v_w; in float v_h; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 n = normalize(cross(dFdx(v_w), dFdy(v_w)));
    float t = clamp(v_h / 30., 0., 1.);
    vec3 dia = mix(vec3(.94,.90,.83), vec3(.80,.70,.58), t);
    if (n.z > .7) dia = mix(dia, vec3(.97,.95,.90), .5);                  // roofs a bit lighter
    float l = .58 + .52 * max(dot(n, normalize(u_sun)), 0.);
    vec3 c = dia * l;
    // night: dark blue, and lit windows on the walls (one cell per floor, 3 m wide)
    vec3 nc = mix(vec3(.18,.21,.33), vec3(.27,.29,.45), t) * (.7 + .3 * max(n.z, 0.));
    if (abs(n.z) < .35 && v_h > 1.5) {
      vec2 cell = vec2(floor((v_w.x + v_w.y) / 3.), floor(v_h / 3.));
      vec2 f = vec2(fract((v_w.x + v_w.y) / 3.), fract(v_h / 3.));
      if (hash(cell) < .45 && f.x > .2 && f.x < .8 && f.y > .3 && f.y < .8) nc = vec3(1., .82, .45);
    }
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
