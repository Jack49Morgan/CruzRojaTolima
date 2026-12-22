// 🧸 Ibagué Vivo: the toy city drawn in one MapLibre custom WebGL layer (Jack 2026-12-18), streamed in small tiles like Living DC
// (Jack 2026-12-22: "very slow loading, it needs to be perfect like Living DC").
// · Data: data/ibague-vivo/b/ (tools/ibague_vivo_bloques.py). z15 tiles (~1.2 km) carry the catastro blocks and the census
//   trees; z14 tiles a lighter far view (simplified blocks, no trees). Each tile is a small gzip file with only what the
//   browser cannot work out: corners, heights and paint of each block, roof triangles, and 16 bytes per tree. Walls, roofs and
//   facade coordinates are rebuilt here in a few ms and sent to the graphics card.
// · Only the tiles on screen load, nearest to the centre first; far from the centre (or zoomed out) the light z14 tile stands
//   in. A tile stays on screen until whatever replaces it has loaded, so the city never has holes.
// · Buildings: roof colour from the Alcaldía 3D model, painted facades (tools/ibague_vivo_colores.py, juguete()). Walls get facade
//   details in the shader: windows on every 3 m floor, cornices, shopfronts on the ground floor, darker at the foot, some
//   windows lit at night. Walls are flat-shaded from screen derivatives, so neighbouring walls share their corners.
// · Trees: Censo de Arbolado urbano de Ibagué (datos.gov.co am4p-tz7w), each at its own place with its own height, trunk and
//   crown, in the shape of its species; drawn instanced: one small model per shape, stamped once per tree by the GPU.
// · Ground: every wall foot and tree stands on the SAME terrain tiles the map drapes (data/relieve z13, sampled bilinearly
//   when the tiles were baked), so nothing floats (Jack 2026-12-18).
"use strict";
const IVCiudad = (() => {
  let sun = [0, 0, 1], noche = 0, mesAct = new Date().getMonth(), mapa = null, BASE = "", VER = "", IDX = null, alCambiar = () => {};
  // 🌸 flowering by season (Jack 2026-12-18). Ibagué has two dry seasons (Dec-Mar, Jul-Sep), when most trees bloom; months are
  // approximate (0 = not in flower, 1 = full bloom), ene..dic. Group numbers come from tools/ibague_vivo_arboles.py.
  const FLORES = {
    1:{n:"ocobo", c:[234, 118, 188], m:[.6, 1, .8, .2, 0, 0, .3, .9, .6, 0, 0, .2]},            // Tabebuia rosea, pink
    2:{n:"gualanday", c:[156, 108, 206], m:[.3, .7, 1, .5, 0, 0, 0, .5, .8, .3, 0, 0]},          // Jacaranda caucana, lilac
    3:{n:"guayacán", c:[246, 206, 52], m:[.4, 1, .6, 0, 0, 0, .2, .8, .4, 0, 0, 0]},             // Handroanthus, yellow
    4:{n:"vainillo", c:[244, 200, 60], m:[1, .6, .2, 0, 0, 0, .3, .8, .6, .2, .2, .7]},           // Senna, yellow
    5:{n:"tulipán africano", c:[232, 92, 44], m:[.8, .8, .7, .4, .3, .3, .4, .5, .5, .4, .4, .6]},// Spathodea, orange-red
    6:{n:"cámbulo", c:[238, 124, 44], m:[1, .8, .4, 0, 0, 0, 0, 0, 0, 0, .2, .7]},               // Erythrina, orange
    7:{n:"flamboyán", c:[214, 52, 40], m:[0, 0, .3, .7, 1, .7, .3, 0, 0, 0, 0, 0]},              // Delonix / acacio rojo, red
    8:{n:"san joaquín", c:[214, 44, 62], m:Array(12).fill(.6)},                                  // shrubs in flower all year
    9:{n:"veranera", c:[204, 52, 146], m:Array(12).fill(.75)},
    10:{n:"clavellino", c:[242, 152, 40], m:Array(12).fill(.5)},
    11:{n:"chicalá", c:[246, 210, 60], m:[.5, 1, .6, 0, 0, 0, 0, .6, .4, 0, 0, 0]}};
  const floresMes = mes => { const f = new Float32Array(12); for (const k in FLORES) f[k] = FLORES[k].m[mes]; return f; };
  const FLORC = (() => { const f = new Float32Array(36); for (const k in FLORES) FLORES[k].c.forEach((c, i) => f[k * 3 + i] = c / 255); return f; })();

  // ---------- reading a tile (IVT3, see tools/ibague_vivo_bloques.py) ----------
  async function bajar(z, x, y, signal){
    const r = await fetch(`${BASE}${z}/${x}/${y}.bin?v=${VER}`, {signal}); if (!r.ok) throw new Error("tesela " + r.status);
    let b = await r.arrayBuffer(); const u = new Uint8Array(b, 0, 2);
    if (u[0] === 0x1f && u[1] === 0x8b) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    return leer(b);
  }
  function leer(b){
    const dv = new DataView(b);
    if (String.fromCharCode(...new Uint8Array(b, 0, 4)) !== "IVT3") throw new Error("tesela: formato");
    const nb = dv.getUint32(4, true), nc = dv.getUint32(8, true), nr = dv.getUint32(12, true), nt = dv.getUint32(16, true);
    const lon0 = dv.getFloat64(20, true), lat0 = dv.getFloat64(28, true), h0 = dv.getFloat32(36, true), por = [];
    for (let k = 0; k < 7; k++) por.push(dv.getUint32(40 + k * 4, true));
    let o = 72; const al = () => { o += (4 - o % 4) % 4; };
    const N = new Uint16Array(b, o, nb); o += nb * 2; const G = new Int16Array(b, o, nb); o += nb * 2; const ZT = new Int16Array(b, o, nb); o += nb * 2;
    const CW = new Uint8Array(b, o, nb * 3); o += nb * 3; const CR = new Uint8Array(b, o, nb * 3); o += nb * 3; al();
    const X = new Int16Array(b.slice(o, o + nc * 2)); o += nc * 2; const Y = new Int16Array(b.slice(o, o + nc * 2)); o += nc * 2;
    const ZB = new Int16Array(b, o, nc); o += nc * 2; const R = new Uint16Array(b, o, nr); o += nr * 2; al();
    const T = new Uint8Array(b, o, nt * 16);
    for (let k = 1; k < nc; k++) { X[k] += X[k - 1]; Y[k] += Y[k - 1]; }   // corners are stored as differences (Int16 wraps like the baker)
    // vertices: per corner a wall foot and a top, plus the first corner again at the end of each block (facades do not wrap);
    // 16 bytes = i16 x,y,z (1/32 m), u16 u (dm along the wall), i16 v (cm above the block's ground), u8 rgb wall, u8 rgb roof
    const nv = 2 * (nc + nb), V = new ArrayBuffer(nv * 16), V16 = new Int16Array(V), VU = new Uint16Array(V), V8 = new Uint8Array(V);
    const big = nv > 65535, I = big ? new Uint32Array(nc * 6 + nr) : new Uint16Array(nc * 6 + nr);
    let c0 = 0, r = 0, ii = 0, vi = 0;
    for (let k = 0; k < nb; k++) {
      const n = N[k], g = G[k], zt = ZT[k], base = vi; let u = 0;
      for (let j = 0; j <= n; j++) {
        const c = c0 + (j % n);
        if (j) { const p = c0 + j - 1; u += Math.hypot(X[c] - X[p], Y[c] - Y[p]) / 32; }
        const uu = Math.min(65535, Math.round(u * 10));
        for (let t = 0; t < 2; t++) {
          const z = t ? zt : g + ZB[c], w = vi * 8;
          V16[w] = X[c]; V16[w + 1] = Y[c]; V16[w + 2] = z; VU[w + 3] = uu; V16[w + 4] = Math.max(-32768, Math.min(32767, Math.round((z - g) * 100 / 32)));
          const q = vi * 16 + 10; V8[q] = CW[k * 3]; V8[q + 1] = CW[k * 3 + 1]; V8[q + 2] = CW[k * 3 + 2]; V8[q + 3] = CR[k * 3]; V8[q + 4] = CR[k * 3 + 1]; V8[q + 5] = CR[k * 3 + 2];
          vi++;
        }
        if (j) { const a = base + 2 * j, p = a - 2; I[ii++] = p; I[ii++] = a; I[ii++] = a + 1; I[ii++] = p; I[ii++] = a + 1; I[ii++] = p + 1; }
      }
      for (let q = 0, e = (n - 2) * 3; q < e; q++) I[ii++] = base + 2 * R[r++] + 1;
      c0 += n;
    }
    return {lon0, lat0, h0, V, I: I.subarray(0, ii), big, T, por, nt, nb};
  }

  // ---------- tree models: one small mesh per shape, in unit space; the vertex shader sizes it per tree ----------
  // per vertex: a_u (x, y, z), a_k (part: 0 trunk, 1 crown ball, 2 cone, 3 frond), a_e (frond side xy, length factor), a_n normal
  function modelos(){
    const t = (1 + Math.sqrt(5)) / 2;
    let iv = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
    let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    const mid = {}, m = (a, b) => { const k = a < b ? a + "," + b : b + "," + a; if (mid[k] == null) { const p = iv[a].map((x, i) => x + iv[b][i]), l = Math.hypot(...p); mid[k] = iv.push(p.map(x => x / l)) - 1; } return mid[k]; };
    f = f.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    const mk = () => ({A:[], I:[]}), v = (M, u, k, e, n) => { M.A.push(...u, k, ...e, ...n); return M.A.length / 10 - 1; };
    const tronco = M => { const t0 = M.A.length / 10;
      for (const [dx, dy] of [[-1,-1],[1,-1],[1,1],[-1,1]]) { v(M, [dx, dy, 0], 0, [0, 0, 0], [dx, dy, 0]); v(M, [dx, dy, 1], 0, [0, 0, 0], [dx, dy, 0]); }
      for (let q = 0; q < 4; q++) { const a = t0 + q * 2, b = t0 + ((q + 1) % 4) * 2; M.I.push(a, b, a + 1, b, b + 1, a + 1); } };
    const bola = M => { const c0 = M.A.length / 10; for (const p of iv) v(M, p, 1, [0, 0, 0], p); for (const q of f) M.I.push(c0 + q[0], c0 + q[1], c0 + q[2]); };
    const cono = M => { const c0 = M.A.length / 10, N = 8;
      for (let k = 0; k < N; k++) { const a = k / N * 2 * Math.PI, cx = Math.cos(a), cy = Math.sin(a); v(M, [cx, cy, 0], 2, [0, 0, 0], [cx, cy, .45]); }
      const tip = v(M, [0, 0, 1], 2, [0, 0, 0], [0, 0, 1]);
      for (let k = 0; k < N; k++) M.I.push(c0 + k, c0 + (k + 1) % N, tip); };
    // a frond: from the centre arching out in direction a; z of its 3 points = 0, rise, droop (chosen in the shader by a_u.z)
    const frondas = (M, n, mata) => { for (let q = 0; q < n; q++) { const a = q / n * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), lf = mata ? .6 + .4 * ((q * 7) % 3) / 2 : 1, c0 = M.A.length / 10;
      [[0, 0], [.5, 1], [1, 2]].forEach(([tt, sel]) => { for (const s of [1, -1]) v(M, [ca * tt, sa * tt, sel], 3, sel === 1 ? [-sa * s, ca * s, lf] : [0, 0, lf], [0, 0, 1]); });
      M.I.push(c0, c0 + 1, c0 + 2, c0 + 1, c0 + 3, c0 + 2, c0 + 2, c0 + 3, c0 + 4, c0 + 3, c0 + 5, c0 + 4); } };
    const S = [0, 1, 2, 3, 4, 5, 6].map(mk);
    tronco(S[0]); bola(S[0]); tronco(S[1]); bola(S[1]); tronco(S[2]); cono(S[2]); tronco(S[3]); cono(S[3]);
    tronco(S[4]); frondas(S[4], 8, false); frondas(S[5], 9, true); bola(S[6]);
    return S.map(M => ({A:new Float32Array(M.A), I:new Uint16Array(M.I)}));
  }

  // ---------- shaders ----------
  const VS_E = `#version 300 es
  uniform mat4 u_m; in vec3 a_p; in float a_uu; in float a_vv; in vec3 a_cw; in vec3 a_cr;
  out vec3 v_p; out vec2 v_uv; out vec3 v_cw; out vec3 v_cr; out vec3 v_n; out vec3 v_c; out vec3 v_f; out float v_b; flat out int v_k;
  void main(){ v_p = a_p / 32.; v_uv = vec2(a_uu / 10., a_vv / 100.); v_cw = a_cw; v_cr = a_cr; v_n = vec3(0., 0., 1.); v_c = a_cw; v_f = vec3(0.); v_b = 0.; v_k = 0; gl_Position = u_m * vec4(v_p, 1.); }`;
  const VS_A = `#version 300 es
  uniform mat4 u_m; uniform int u_forma; uniform float u_flor[12];
  in vec3 a_u; in float a_k; in vec3 a_e; in vec3 a_n;
  in vec3 i_p; in vec4 i_a; in vec4 i_b; in float i_h;
  out vec3 v_p; out vec3 v_n; out vec3 v_c; out vec3 v_f; out float v_b; flat out int v_k; out vec2 v_uv; out vec3 v_cw; out vec3 v_cr;
  uniform vec3 u_florc[12];
  void main(){
    float alt = i_a.z / 5., fus = i_a.w / 10., r = i_b.x / 10.; int gr = int(i_a.y + .5);
    vec3 p = vec3(0.), n = a_n; bool crown = a_k > .5;
    float z0 = -1., z1 = 1., tw = .15, cz = 0., rx = 1., rz = 1., apl = 1., cr0 = 0., cr1 = 1., cra = 1., fz = 0., rf = 1., rise = 0., droop = 0.;
    if (u_forma == 0) { float ch = max(1.2, alt - fus); z1 = fus + .3; tw = clamp(r * .08, .12, .35); cz = fus + ch / 2.; rx = max(.9, r); rz = ch / 2.; }
    else if (u_forma == 1) { float ch = max(1.2, (alt - fus) * .6); z1 = alt - ch * .6; tw = clamp(r * .07, .14, .38); cz = alt - ch * .5; rx = max(1.2, r); rz = ch * .5; apl = .35; }
    else if (u_forma == 2) { z1 = max(fus, .6); tw = .15; cr0 = z1; cr1 = alt; cra = clamp(r, .8, 4.); }
    else if (u_forma == 3) { z1 = alt * .2; tw = .18; cr0 = alt * .12; cr1 = alt; cra = clamp(r * .45, .9, 2.2); }
    else if (u_forma == 4) { z1 = alt - .4; tw = .16; fz = alt - .4; rf = clamp(r, 1.4, 4.); rise = .5; droop = -rf * .55; }
    else if (u_forma == 5) { fz = .1; rf = clamp(r, .8, 3.) * a_e.z; rise = alt * .95; droop = alt * .55; }
    else { float h = clamp(alt, .6, 4.); cz = h * .45; rx = clamp(r, .6, 3.); rz = h * .55; apl = .8; }
    if (a_k < .5) p = vec3(a_u.xy * tw, mix(z0, z1, a_u.z));
    else if (a_k < 1.5) p = vec3(a_u.xy * rx, cz + (a_u.z < 0. ? a_u.z * apl : a_u.z) * rz);
    else if (a_k < 2.5) p = vec3(a_u.xy * cra, mix(cr0, cr1, a_u.z));
    else { float W = max(.25, rf * .2); vec2 xy = a_u.xy * rf + a_e.xy * W; float tz = a_u.z < .5 ? 0. : a_u.z < 1.5 ? rise : droop;
      float an = i_h / 255. * 6.2831853 / (u_forma == 4 ? 8. : 9.), ca = cos(an), sa = sin(an); p = vec3(ca * xy.x - sa * xy.y, sa * xy.x + ca * xy.y, fz + tz); }
    v_uv = vec2(0.); v_cw = vec3(0.); v_cr = vec3(0.);
    v_k = 2; v_c = crown ? i_b.yzw / 255. : vec3(112., 92., 72.) / 255.;
    v_f = vec3(0.); v_b = 0.;
    if (crown && gr > 0 && gr < 12) { v_f = u_florc[gr]; v_b = u_flor[gr]; }
    v_p = i_p / 32. + p; v_n = n; gl_Position = u_m * vec4(v_p, 1.);
  }`;
  const FS = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche; uniform int u_tipo; uniform vec3 u_cam;
  in vec3 v_p; in vec2 v_uv; in vec3 v_cw; in vec3 v_cr; in vec3 v_n; in vec3 v_c; in vec3 v_f; in float v_b; flat in int v_k; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 n, c, luz = vec3(0.); int k;
    if (u_tipo == 0) { n = normalize(cross(dFdx(v_p), dFdy(v_p))); k = abs(n.z) > .6 ? 0 : 1; if (k == 0) n = vec3(0., 0., 1.); c = k == 0 ? v_cr : v_cw; }
    else { n = normalize(v_n); k = 2; c = v_c; }
    vec3 s = normalize(u_sun);
    float dif = max(dot(n, s), 0.), amb = .52 + .18 * n.z;
    if (k == 1) {                                     // wall: facade details
      float h = v_uv.y, fl = floor(h / 3.), fv = fract(h / 3.), cu = floor(v_uv.x / 3.2), fu = fract(v_uv.x / 3.2);
      float r = hash(vec2(cu, fl) + floor(v_p.xy / 40.));
      c *= mix(.72, 1., smoothstep(0., 2.5, h));       // darker at the foot
      if (h > .2) {
        if (fv > .9) c *= .8;                          // cornice line between floors
        if (fl < 1.) {                                 // ground floor: shopfronts and doors
          if (fu > .12 && fu < .88 && fv < .72) { c = mix(vec3(.24,.27,.30), c, .25); if (r > .55 && fu > .4 && fu < .6) c = vec3(.38,.26,.18);
            if (r < .5) luz = vec3(1., .78, .45) * .9; }
        } else if (fu > .27 && fu < .73 && fv > .3 && fv < .76 && hash(vec2(cu * 1.7, floor(v_p.x / 40.) + floor(v_p.y / 40.) * 3.1)) > .18) {
          bool marco = fu < .29 || fu > .71 || fv < .33 || fv > .73;
          c = marco ? mix(c, vec3(1.), .3) : mix(v_cw * .5, mix(vec3(.20,.24,.28), vec3(.42,.48,.54), .35 * dif + .15 * r), .7);
          if (!marco && r < .3) luz = r < .1 ? vec3(.9, .92, 1.) : vec3(1., .78, .45);
        } else if (fv > .24 && fv < .28 && fu > .2 && fu < .8) c *= .82;   // sill shadow
      }
    } else if (k == 2 && v_b > .01) {                 // crown in flower: blossom speckles, more of them in full bloom
      float sp = .6 * hash(floor(v_p.xy * 4.) + floor(v_p.z * 4.) * 7.1) + .4 * hash(floor(v_p.xy * 1.3) + floor(v_p.z * 1.3) * 3.3);
      c = mix(c, v_f * (.88 + .24 * sp), smoothstep(1. - v_b * .9, 1.05 - v_b * .9, sp + .1));
    } else if (k == 0) {                              // roof: a touch lighter, with a faint tile pattern
      c = min(c * 1.06, 1.) * (.96 + .04 * hash(floor(v_p.xy * .8)));
    }
    // light like Living DC: warm sun (more golden when low), cool sky light from above, warm bounce from the ground below
    vec3 V = normalize(u_cam - v_p); float dist = length(u_cam - v_p);
    float bajo = 1. - smoothstep(.15, .7, s.z);
    vec3 solc = mix(vec3(1.05, .98, .88), vec3(1.15, .86, .62), bajo);
    vec3 cielo = mix(vec3(.62, .68, .78), vec3(.70, .66, .72), bajo), suelo = vec3(.55, .50, .43);
    vec3 ambc = mix(suelo, cielo, n.z * .5 + .5) * (.78 + .1 * n.z);
    vec3 dia = c * (ambc * .66 + solc * .72 * dif);
    if (k == 1 && luz == vec3(0.) && c.b > c.r * .9 && v_uv.y > 3.) {   // window glass: a touch of sky reflected at grazing angles
      float fr = pow(1. - max(dot(n, V), 0.), 3.); dia = mix(dia, cielo * 1.1, .35 * fr); }
    if (k == 0) dia += solc * .05 * pow(max(dot(reflect(-s, n), V), 0.), 24.);   // soft sheen on roofs
    // a little more contrast and colour (toy look), then haze far away like MapLibre's fog on the terrain
    dia = mix(dia, dia * dia * (3. - 2. * dia), .35); float lum = dot(dia, vec3(.299, .587, .114)); dia = mix(vec3(lum), dia, 1.15);
    float hz = smoothstep(1500., 9000., dist) * .55;
    dia = mix(dia, vec3(.937, .910, .863), hz);    vec3 noc = c * vec3(.10, .10, .16) * (.8 + .4 * n.z) + luz * (k == 1 ? 1. : 0.);
    noc = mix(noc, vec3(.10, .094, .22), smoothstep(1500., 9000., dist) * .5 * (k == 1 && luz != vec3(0.) ? .3 : 1.));
    o = vec4(mix(dia, noc, u_noche), 1.);
  }`;

  // ---------- tiles ----------
  const TES = new Map();   // "z/x/y" -> {z, x, y, estado: "bajando" | "lista" | "error", d (data), g (GPU), M (last matrix), usado}
  let gl = null, PE = null, PA = null, UE = {}, UA = {}, MOD = null, ABORT = new Map();
  const MAXG = 48;                          // tiles kept on the GPU
  const tile = (lon, lat, z) => { const n = 2 ** z, r = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; };
  const centro = (z, x, y) => { const n = 2 ** z; return [(x + .5) / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n))) * 180 / Math.PI]; };
  const hay = (z, x, y) => IDX?.has(`${z}/${x}/${y}`);
  function subirGPU(t){
    const d = t.d, g = {vao:gl.createVertexArray(), bufs:[], arb:[]};
    const buf = (tipo, datos) => { const b = gl.createBuffer(); g.bufs.push(b); gl.bindBuffer(tipo, b); gl.bufferData(tipo, datos, gl.STATIC_DRAW); return b; };
    gl.bindVertexArray(g.vao); buf(gl.ARRAY_BUFFER, d.V);
    const at = (p, nm, n, tipo, norm, off) => { const l = gl.getAttribLocation(p, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, tipo, norm, 16, off); };
    at(PE, "a_p", 3, gl.SHORT, false, 0); at(PE, "a_uu", 1, gl.UNSIGNED_SHORT, false, 6); at(PE, "a_vv", 1, gl.SHORT, false, 8);
    at(PE, "a_cw", 3, gl.UNSIGNED_BYTE, true, 10); at(PE, "a_cr", 3, gl.UNSIGNED_BYTE, true, 13);
    buf(gl.ELEMENT_ARRAY_BUFFER, d.I); g.n = d.I.length; g.tipoI = d.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    gl.bindVertexArray(null);
    if (d.nt) {   // trees: one VAO per shape, the instance attributes pointing at that shape's run of trees
      const ib = buf(gl.ARRAY_BUFFER, d.T); let ini = 0;
      for (let f = 0; f < 7; f++) { const cnt = d.por[f]; if (!cnt) { ini += cnt; continue; }
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const M = MOD[f];
        gl.bindBuffer(gl.ARRAY_BUFFER, M.vb);
        const a = (nm, n, off) => { const l = gl.getAttribLocation(PA, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, off); gl.vertexAttribDivisor(l, 0); };
        a("a_u", 3, 0); a("a_k", 1, 12); a("a_e", 3, 16); a("a_n", 3, 28);
        gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        const b = (nm, n, tipo, off) => { const l = gl.getAttribLocation(PA, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, tipo, false, 16, ini * 16 + off); gl.vertexAttribDivisor(l, 1); };
        b("i_p", 3, gl.SHORT, 0); b("i_a", 4, gl.UNSIGNED_BYTE, 6); b("i_b", 4, gl.UNSIGNED_BYTE, 10); b("i_h", 1, gl.UNSIGNED_BYTE, 14);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.ib); gl.bindVertexArray(null);
        g.arb.push({vao, f, cnt}); ini += cnt; }
    }
    const c = maplibregl.MercatorCoordinate.fromLngLat([d.lon0, d.lat0], d.h0), s = c.meterInMercatorCoordinateUnits();
    g.model = new Float64Array([s,0,0,0, 0,-s,0,0, 0,0,s,0, c.x,c.y,c.z,1]);
    // trees for clicks: x, y, crown centre z, crown radius (metres from the tile origin)
    if (d.nt) { const P = new Float32Array(d.nt * 4), dv = new DataView(d.T.buffer, d.T.byteOffset, d.T.byteLength);
      for (let i = 0; i < d.nt; i++) { const o = i * 16, f = d.T[o + 6], alt = d.T[o + 8] / 5, r = d.T[o + 10] / 10;
        P[i * 4] = dv.getInt16(o, true) / 32; P[i * 4 + 1] = dv.getInt16(o + 2, true) / 32;
        P[i * 4 + 2] = dv.getInt16(o + 4, true) / 32 + (f === 6 || f === 5 ? alt * .5 : Math.max(alt * .7, 1)); P[i * 4 + 3] = Math.max(.8, r); }
      t.P = P; }
    t.g = g;
  }
  function liberar(t){ if (!t.g || !gl) return; for (const b of t.g.bufs) gl.deleteBuffer(b); gl.deleteVertexArray(t.g.vao); for (const a of t.g.arb) gl.deleteVertexArray(a.vao); t.g = null; }
  function pedir(z, x, y, prio){
    const k = `${z}/${x}/${y}`; let t = TES.get(k);
    if (t) { t.usado = performance.now(); return t; }
    t = {z, x, y, k, estado:"cola", prio, usado:performance.now()}; TES.set(k, t); COLA.push(t); bombear(); return t;
  }
  const COLA = []; let activos = 0;
  function bombear(){
    COLA.sort((a, b) => a.prio - b.prio);
    while (activos < 4 && COLA.length) {
      const t = COLA.shift(); if (t.estado !== "cola") continue;
      t.estado = "bajando"; activos++; const ac = new AbortController(); ABORT.set(t.k, ac);
      bajar(t.z, t.x, t.y, ac.signal).then(d => { t.d = d; if (gl) subirGPU(t); t.estado = "lista"; alCambiar(); mapa?.triggerRepaint(); })
        .catch(e => { if (e.name !== "AbortError") console.warn(t.k, e); t.estado = e.name === "AbortError" ? "x" : "error"; if (t.estado === "x") TES.delete(t.k); })
        .finally(() => { activos--; ABORT.delete(t.k); bombear(); });
    }
  }
  // which tiles should be drawn now: z15 near the centre of the view (when close enough), z14 elsewhere
  let DIBUJAR = [];
  function revisar(){
    if (!mapa || !IDX) return;
    const cv = mapa.getCanvas(), W = cv.clientWidth, H = cv.clientHeight, z = mapa.getZoom(), cen = mapa.getCenter();
    const set14 = new Set();
    // sample the screen (more rows near the horizon) and keep the z14 tiles under it. The ground point under each sample comes
    // from the last frame's matrix and a plane at the height of the city: map.unproject() reads the terrain back from the GPU,
    // which stalls the graphics card (it cost seconds here).
    if (LASTP) {
      const inv = invertir(LASTP), zc = maplibregl.MercatorCoordinate.fromLngLat(cen, 1250).z;
      const punto = (nx, ny, nz) => { const v = [nx, ny, nz, 1].map((_, r) => inv[r] * nx + inv[4 + r] * ny + inv[8 + r] * nz + inv[12 + r]); return [v[0] / v[3], v[1] / v[3], v[2] / v[3]]; };
      for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) {
        const nx = i / 5 - 1, ny = 1 - 2 * Math.pow(j / 10, 1.6), a = punto(nx, ny, -1), b = punto(nx, ny, 1);
        let t = (zc - a[2]) / (b[2] - a[2]); if (!isFinite(t) || t < 0) continue; t = Math.min(t, 1);
        const mx = a[0] + (b[0] - a[0]) * t, my = a[1] + (b[1] - a[1]) * t; if (mx < 0 || mx > 1 || my < 0 || my > 1) continue;
        set14.add(Math.floor(mx * 16384) + "," + Math.floor(my * 16384));
      }
    }
    { const [x, y] = tile(cen.lng, cen.lat, 14); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!LASTP || (!a && !b)) set14.add((x + a) + "," + (y + b)); }
    const KX = 111.32 * Math.cos(cen.lat * Math.PI / 180), dist = (lon, lat) => Math.hypot((lon - cen.lng) * KX, (lat - cen.lat) * 110.574);
    for (const k of [...set14]) { const [x, y] = k.split(",").map(Number); if (dist(...centro(14, x, y)) > 9) set14.delete(k); }   // the whole city fits in 9 km
    const cerca = z >= 17 ? 1.4 : z >= 16 ? 2.2 : z >= 15 ? 3 : z >= 14.4 ? 2.4 : 0;   // km from the centre where z15 detail is used
    const quiero = [];
    for (const s of set14) { const [x, y] = s.split(",").map(Number);
      const hijos = [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]].filter(([a, b]) => hay(15, a, b));
      const d14 = dist(...centro(14, x, y));
      const det = hijos.filter(([a, b]) => dist(...centro(15, a, b)) < cerca);
      if (det.length && det.length === hijos.length) { for (const [a, b] of hijos) quiero.push([15, a, b, dist(...centro(15, a, b))]); }
      else { if (hay(14, x, y)) quiero.push([14, x, y, d14 + 1]); for (const [a, b] of det) quiero.push([15, a, b, dist(...centro(15, a, b))]); }
    }
    const tiles = quiero.map(([z, x, y, d]) => pedir(z, x, y, d));
    // what to draw: each wanted tile when ready; while a z15 tile is missing, its z14 parent (if ready); while a z14 tile is missing, its ready z15 children
    const D = new Set();
    for (const t of tiles) {
      if (t.estado === "lista") { D.add(t); continue; }
      if (t.z === 15) { const p = TES.get(`14/${t.x >> 1}/${t.y >> 1}`); if (p?.estado === "lista") D.add(p); }
      else for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const h = TES.get(`15/${2 * t.x + a}/${2 * t.y + b}`); if (h?.estado === "lista") D.add(h); }
    }
    // a z14 tile and its own z15 children never both: drop the parent when any ready child of it is drawn
    for (const t of [...D]) if (t.z === 15) { const p = TES.get(`14/${t.x >> 1}/${t.y >> 1}`); if (p && D.has(p) && !tiles.includes(p)) D.delete(p); }
    for (const t of [...D]) if (t.z === 14 && tiles.includes(t)) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const h = TES.get(`15/${2 * t.x + a}/${2 * t.y + b}`); if (h && D.has(h) && !tiles.includes(h)) D.delete(h); }
    DIBUJAR = [...D];
    // cancel downloads no longer wanted; forget the oldest tiles past the budget
    const quieroK = new Set(tiles.map(t => t.k));
    for (const t of COLA) if (!quieroK.has(t.k)) { t.estado = "x"; TES.delete(t.k); }
    for (const [k, ac] of ABORT) if (!quieroK.has(k)) ac.abort();
    const listas = [...TES.values()].filter(t => t.estado === "lista" && !D.has(t) && !quieroK.has(t.k)).sort((a, b) => a.usado - b.usado);
    let n = [...TES.values()].filter(t => t.estado === "lista").length;
    for (const t of listas) { if (n <= MAXG) break; liberar(t); TES.delete(t.k); n--; }
    for (const t of D) t.usado = performance.now();
  }
  let LASTP = null;
  function invertir(m){   // 4×4 inverse (column-major)
    const a = m, r = new Float64Array(16);
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    r[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; r[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; r[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; r[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    r[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; r[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; r[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; r[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    r[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; r[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; r[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; r[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    r[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; r[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; r[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; r[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return r;
  }
  function mult(a, b){ const r = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; }
  const capa = {id:"ciudad", type:"custom", renderingMode:"3d",
    onAdd(map, g){ gl = g;
      const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
      const prog = (vs, U, us) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); for (const u of us) U[u] = gl.getUniformLocation(p, u); return p; };
      PE = prog(VS_E, UE, ["u_m", "u_sun", "u_noche", "u_tipo", "u_cam"]);
      PA = prog(VS_A, UA, ["u_m", "u_sun", "u_noche", "u_tipo", "u_cam", "u_forma", "u_flor", "u_florc"]);
      MOD = modelos().map(M => { const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, M.A, gl.STATIC_DRAW);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.I, gl.STATIC_DRAW); return {vb, ib, n:M.I.length}; });
      for (const t of TES.values()) if (t.estado === "lista" && !t.g) subirGPU(t);
    },
    onRemove(){ for (const t of TES.values()) liberar(t); gl = null; },
    render(g, a){
      const P = a?.defaultProjectionData?.mainMatrix || a?.modelViewProjectionMatrix || a;
      const primera = !LASTP; LASTP = Float64Array.from(P); if (primera) setTimeout(revisar, 0);
      // camera position (mercator) = the centre of the near plane, for the haze and the reflections
      const inv = invertir(LASTP), q = [0, 1, 2, 3].map(r => inv[8 + r] * -1 + inv[12 + r]), cam = [q[0] / q[3], q[1] / q[3], q[2] / q[3]];
      const camLocal = gm => { const s = gm[0]; return new Float32Array([(cam[0] - gm[12]) / s, -(cam[1] - gm[13]) / s, (cam[2] - gm[14]) / s]); };
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.useProgram(PE); gl.uniform3fv(UE.u_sun, sun); gl.uniform1f(UE.u_noche, noche); gl.uniform1i(UE.u_tipo, 0);
      for (const t of DIBUJAR) { if (!t.g) continue; t.M = mult(P, t.g.model);
        gl.uniformMatrix4fv(UE.u_m, false, new Float32Array(t.M)); gl.uniform3fv(UE.u_cam, camLocal(t.g.model));
        gl.bindVertexArray(t.g.vao); gl.drawElements(gl.TRIANGLES, t.g.n, t.g.tipoI, 0); }
      gl.useProgram(PA); gl.uniform3fv(UA.u_sun, sun); gl.uniform1f(UA.u_noche, noche); gl.uniform1i(UA.u_tipo, 1);
      gl.uniform1fv(UA.u_flor, floresMes(mesAct)); gl.uniform3fv(UA.u_florc, FLORC);
      for (const t of DIBUJAR) { if (!t.g || !t.g.arb.length) continue;
        gl.uniformMatrix4fv(UA.u_m, false, new Float32Array(t.M || mult(P, t.g.model))); gl.uniform3fv(UA.u_cam, camLocal(t.g.model));
        for (const A of t.g.arb) { gl.uniform1i(UA.u_forma, A.f); gl.bindVertexArray(A.vao); gl.drawElementsInstanced(gl.TRIANGLES, MOD[A.f].n, gl.UNSIGNED_SHORT, 0, A.cnt); } }
      gl.bindVertexArray(null);
    }};

  const INFO = new Map();
  return {
    // starts the streamed city: base = folder of the tiles (data/ibague-vivo/b/), ver = cache version; cambio() is called
    // whenever tiles arrive (for the loading counter)
    async iniciar(map, base, ver, antes, cambio){
      mapa = map; BASE = base; VER = ver; if (cambio) alCambiar = cambio;
      const I = await fetch(`${BASE}indice.json?v=${VER}`).then(r => r.json());
      IDX = new Set(); for (const z in I.z) for (const [x, y] of I.z[z]) IDX.add(`${z}/${x}/${y}`);
      map.addLayer(capa, antes && map.getLayer(antes) ? antes : undefined);
      const r = () => { revisar(); }; map.on("move", (() => { let t = 0; return () => { const n = performance.now(); if (n - t > 250) { t = n; r(); } }; })()); map.on("moveend", r);
      const _c = alCambiar; alCambiar = () => { revisar(); _c(); };
      revisar();
      return {edificios:I.edificios, arboles:I.arboles};
    },
    // tiles ready / still downloading / drawn now
    estado(){ const v = [...TES.values()]; return {listas:v.filter(t => t.estado === "lista").length, bajando:v.filter(t => t.estado === "bajando" || t.estado === "cola").length, dibujadas:DIBUJAR.length}; },
    sol(dir, n){ sun = dir; noche = n; mapa?.triggerRepaint(); },
    mes(m){ mesAct = m; mapa?.triggerRepaint(); },
    floracion(grupo, m = mesAct){ return FLORES[grupo] ? {nombre:FLORES[grupo].n, nivel:FLORES[grupo].m[m], c:FLORES[grupo].c} : null; },
    // the tree under a screen point (CSS px): nearest crown on screen within its own size, front-most wins
    arbolEn(px, py){
      if (!mapa) return null;
      const cv = mapa.getCanvas(), W = cv.clientWidth, H = cv.clientHeight; let best = null, bd = 1e9;
      for (const t of DIBUJAR) { const M = t.M, P = t.P; if (!M || !P) continue;
        for (let k = 0; k < P.length; k += 4) {
          const x = P[k], y = P[k + 1], z = P[k + 2];
          const w = M[3] * x + M[7] * y + M[11] * z + M[15]; if (w <= 0) continue;
          const sx = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) / 2 * W, sy = (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) / 2 * H;
          if (Math.abs(sx - px) > 200 || Math.abs(sy - py) > 200) continue;
          const x2 = x + P[k + 3], w2 = M[3] * x2 + M[7] * y + M[11] * z + M[15], sx2 = ((M[0] * x2 + M[4] * y + M[8] * z + M[12]) / w2 + 1) / 2 * W;
          const rad = Math.max(10, Math.abs(sx2 - sx) * 1.1), dd = Math.hypot(sx - px, sy - py);
          if (dd < rad && dd / rad + w * 1e-3 < bd) { bd = dd / rad + w * 1e-3; best = {capa:t.k, i:k / 4}; }
        } }
      return best;
    },
    arbolPos(capa, i){ const t = TES.get(capa); if (!t?.P) return null; const KX = 111320 * Math.cos(t.d.lat0 * Math.PI / 180);
      return [t.d.lon0 + t.P[i * 4] / KX, t.d.lat0 + t.P[i * 4 + 1] / 110574]; },
    // the census card of a tree (species, state…), read only when one is clicked
    async arbolInfo(capa, i){
      if (!INFO.has(capa)) INFO.set(capa, fetch(`${BASE}${capa}-i.json?v=${VER}`).then(r => r.json()).catch(() => []));
      return (await INFO.get(capa))[i];
    }
  };
})();
