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
//   crown, in the shape of its species; drawn as little lit pictures facing the camera (4 corners per tree), also in the far view.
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
  // Download, unzip and decode happen in background workers (Jack 2026-12-24: "the buildings are still way too slow"): the
  // 20-50 ms of decoding per tile no longer freezes the map, and several tiles decode at once on the other CPU cores.
  let OBR = null, obrSig = 0; const PEND = new Map();
  function obreros(){
    if (OBR !== null) return OBR;
    OBR = [];
    try {
      // "const leer =": the published site is minified and renames the function, so call it by a name set here
      const code = `"use strict";const CTL=new Map();const leer=${leer.toString()};
        onmessage=async e=>{const m=e.data;if(m.cancel){CTL.get(m.id)?.abort();return;}
          const ac=new AbortController();CTL.set(m.id,ac);
          try{const r=await fetch(m.url,{signal:ac.signal});if(!r.ok)throw new Error("tesela "+r.status);
            let b=await r.arrayBuffer();const u=new Uint8Array(b,0,2);
            if(u[0]===0x1f&&u[1]===0x8b)b=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
            const d=leer(b);postMessage({id:m.id,d},[d.V,d.I.buffer,d.T.buffer]);}
          catch(err){postMessage({id:m.id,err:err.name==="AbortError"?"AbortError":String(err.message||err)});}
          finally{CTL.delete(m.id);}};`;
      const url = URL.createObjectURL(new Blob([code], {type:"text/javascript"}));
      const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
      for (let i = 0; i < n; i++) { const w = new Worker(url); w.onmessage = e => { const m = e.data, p = PEND.get(m.id); if (!p) return; PEND.delete(m.id);
        if (m.err) { const er = new Error(m.err); if (m.err === "AbortError") er.name = "AbortError"; p.no(er); } else p.si(m.d); }; OBR.push(w); }
    } catch (e) { console.warn("sin workers", e); OBR = []; }
    return OBR;
  }
  async function bajar(z, x, y, signal){
    const url = new URL(`${BASE}${z}/${x}/${y}.bin?v=${VER}`, location.href).href, W = obreros();
    if (W.length) {
      try {
        return await new Promise((si, no) => {
          const id = ++obrSig, w = W[id % W.length]; PEND.set(id, {si, no}); w.postMessage({id, url});
          signal.addEventListener("abort", () => w.postMessage({cancel:true, id}), {once:true});
        });
      } catch (e) {
        // a worker that cannot decode at all (not a missing tile, not a cancel): stop using workers, decode here instead
        if (e.name === "AbortError" || /^tesela /.test(e.message)) throw e;
        console.warn("workers off:", e.message); for (const w of OBR) w.terminate(); OBR = [];
      }
    }
    const r = await fetch(url, {signal}); if (!r.ok) throw new Error("tesela " + r.status);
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
    const esc = dv.getUint32(68, true) || 32;   // units per metre: 32 in z15 tiles, 16 in the 2.4 km far-view tiles (int16 reaches ±1024 m at 32)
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
        if (j) { const p = c0 + j - 1; u += Math.hypot(X[c] - X[p], Y[c] - Y[p]) / esc; }
        const uu = Math.min(65535, Math.round(u * 10));
        for (let t = 0; t < 2; t++) {
          const z = t ? zt : g + ZB[c], w = vi * 8;
          V16[w] = X[c]; V16[w + 1] = Y[c]; V16[w + 2] = z; VU[w + 3] = uu; V16[w + 4] = Math.max(-32768, Math.min(32767, Math.round((z - g) * 100 / esc)));
          const q = vi * 16 + 10; V8[q] = CW[k * 3]; V8[q + 1] = CW[k * 3 + 1]; V8[q + 2] = CW[k * 3 + 2]; V8[q + 3] = CR[k * 3]; V8[q + 4] = CR[k * 3 + 1]; V8[q + 5] = CR[k * 3 + 2];
          vi++;
        }
        if (j) { const a = base + 2 * j, p = a - 2; I[ii++] = p; I[ii++] = a; I[ii++] = a + 1; I[ii++] = p; I[ii++] = a + 1; I[ii++] = p + 1; }
      }
      for (let q = 0, e = (n - 2) * 3; q < e; q++) I[ii++] = base + 2 * R[r++] + 1;
      c0 += n;
    }
    return {lon0, lat0, h0, V, I: I.subarray(0, ii), big, T, por, nt, nb, esc};
  }

  // ---------- shaders ----------
  const VS_E = `#version 300 es
  uniform mat4 u_m; uniform float u_esc; in vec3 a_p; in float a_uu; in float a_vv; in vec3 a_cw; in vec3 a_cr;
  out vec3 v_p; out vec2 v_uv; out vec3 v_cw; out vec3 v_cr; out vec3 v_n; out vec3 v_c; out vec3 v_f; out float v_b; flat out int v_k;
  void main(){ v_p = a_p / u_esc; v_uv = vec2(a_uu / 10., a_vv / 100.); v_cw = a_cw; v_cr = a_cr; v_n = vec3(0., 0., 1.); v_c = a_cw; v_f = vec3(0.); v_b = 0.; v_k = 0; gl_Position = u_m * vec4(v_p, 1.); }`;
  // ☀ cast shadows on the ground (Jack 2026-12-25: "include the sun and shadows like before"): the building mesh drawn a
  // second time with every vertex slid down the sun's ray to its block's ground, so walls and roofs become their shadow on
  // the street; drawn once per pixel (stencil) and multiplied over what is there. Costs one extra pass with a trivial shader.
  const VS_S = `#version 300 es
  uniform mat4 u_m; uniform float u_esc; uniform vec3 u_sun; in vec3 a_p; in float a_vv;
  void main(){ vec3 p = a_p / u_esc; float h = max(a_vv / 100., 0.); vec2 d = u_sun.xy / max(u_sun.z, .2);
    gl_Position = u_m * vec4(p.xy - d * h, p.z - h + 1.8, 1.); }`;
  const FS_S = `#version 300 es
  precision mediump float; uniform float u_k; out vec4 o; void main(){ o = vec4(mix(vec3(1.), vec3(.54, .58, .70), u_k), 1.); }`;
  // 🌳 trees as little pictures (Jack 2026-12-24, like the Bogotá tree map josefmolano.com/arboles-bogota): one quad per tree that
  // always faces the camera, with the shape of its species drawn and lit by the sun in the fragment shader, sized to the
  // census height and crown. 4 vertices per tree instead of 50-90 triangles of a 3D model; one draw per tile.
  const VS_A = `#version 300 es
  uniform mat4 u_m; uniform float u_esc; uniform vec3 u_R; uniform vec3 u_U; uniform float u_flor[12]; uniform vec3 u_florc[12];
  in vec2 a_q; in vec3 i_p; in vec4 i_a; in vec4 i_b; in float i_h;
  out vec2 v_q; out vec3 v_p; flat out vec4 v_s0; flat out vec4 v_s1; flat out vec4 v_s2; flat out int v_fo; flat out vec3 v_c; flat out vec3 v_f; flat out float v_b; flat out float v_hs;
  void main(){
    float alt = max(i_a.z / 5., .8), fus = i_a.w / 10., r = i_b.x / 10.; int fo = int(i_a.x + .5), gr = int(i_a.y + .5);
    float z1 = 0., tw = 0., cz = 0., rx = 0., rz = 0., apl = 1., cr0 = 0., cr1 = 0., cra = 0., fz = 0., rf = 0., rise = 0., droop = 0.;
    // crown depth: the census trunk height ("altura de fuste") is often half the tree, which drew flat discs on sticks;
    // a crown is at least about as deep as it is wide (up to 3/4 of the tree), the trunk carries the rest
    float tk = clamp(alt * .03 + r * .05, .2, .55);
    if (fo == 0) { float ch = clamp(max(alt - fus, r * 1.5), 1.2, alt * .78); z1 = alt - ch * .6; tw = tk; cz = alt - ch / 2.; rx = max(.9, r); rz = ch / 2.; }
    else if (fo == 1) { float ch = clamp(max(alt - fus, r * 1.05), 1.6, alt * .7); z1 = alt - ch * .55; tw = tk; cz = alt - ch * .5; rx = max(1.2, r); rz = ch * .5; apl = .75; }
    else if (fo == 2) { z1 = min(max(fus, .6), alt * .25); tw = tk * .8; cr0 = z1; cr1 = alt; cra = clamp(r, .8, alt * .32); }
    else if (fo == 3) { z1 = alt * .2; tw = tk * .8; cr0 = alt * .12; cr1 = alt; cra = clamp(r * .45, .9, 2.2); }
    else if (fo == 4) { z1 = alt - .4; tw = clamp(tk, .22, .4); fz = alt - .4; rf = clamp(r, 1.4, 4.); rise = .5; droop = -rf * .55; }
    else if (fo == 5) { fz = .1; rf = clamp(r, .8, 3.); rise = alt * .95; droop = alt * .55; }
    else { float h = clamp(alt, .6, 4.); cz = h * .45; rx = clamp(r, .6, 3.); rz = h * .55; apl = .8; }
    float wh = max(max(rx, cra), max(rf * 1.05, tw)) * 1.06 + .1, z0 = -.3;
    float top = max(max(cz + rz, cr1), max(fz + max(rise, 0.) + .35, z1)) + .2;
    float Z = mix(z0, top, a_q.y * .5 + .5), X = a_q.x * wh;
    vec3 base = i_p / u_esc, c = base + vec3(0., 0., (z0 + top) * .5);
    vec4 cc = u_m * vec4(c, 1.), pp = u_m * vec4(base + u_R * X + u_U * Z, 1.);
    gl_Position = vec4(pp.xy, cc.z / cc.w * pp.w, pp.w);   // one depth for the whole picture: it never cuts into the ground
    v_q = vec2(X, Z); v_p = c; v_fo = fo; v_hs = i_h / 255.;
    v_s0 = vec4(rx, rz, cz, apl); v_s1 = vec4(z1, tw, cr0, cr1); v_s2 = vec4(cra, rf, rise, droop);
    v_c = i_b.yzw / 255.; v_f = vec3(0.); v_b = 0.;
    if (gr > 0 && gr < 12) { v_f = u_florc[gr]; float ph = fract(v_hs * 7.31); v_b = clamp((u_flor[gr] - ph * .7) / .45, 0., 1.) * u_flor[gr]; }   // each tree has its own moment: in a weak month only some bloom
  }`;
  const FS_A = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche; uniform vec3 u_cam; uniform vec3 u_R; uniform vec3 u_U; uniform vec3 u_F;
  in vec2 v_q; in vec3 v_p; flat in vec4 v_s0; flat in vec4 v_s1; flat in vec4 v_s2; flat in int v_fo; flat in vec3 v_c; flat in vec3 v_f; flat in float v_b; flat in float v_hs; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    float X = v_q.x, Z = v_q.y; vec3 nl = vec3(0.); int parte = 0;   // 1 crown, 2 trunk
    float rx = v_s0.x, rz = v_s0.y, cz = v_s0.z, apl = v_s0.w, z1 = v_s1.x, tw = v_s1.y, cr0 = v_s1.z, cr1 = v_s1.w, cra = v_s2.x, rf = v_s2.y, rise = v_s2.z, droop = v_s2.w;
    if (v_fo == 0 || v_fo == 1 || v_fo == 6) {               // round, umbrella, shrub: an ellipsoid crown
      float dz = Z - cz, zz = dz < 0. ? dz / (rz * apl) : dz / rz, xx = X / rx;
      // a slightly lumpy outline, so crowns read as foliage
      float lump = 1. + .07 * sin(atan(zz, xx) * 7. + v_hs * 6.283);
      float d = (xx * xx + zz * zz) / (lump * lump);
      if (d < 1.) { parte = 1; nl = vec3(xx, zz, sqrt(1. - d)); }
    } else if (v_fo == 2 || v_fo == 3) {                      // pine, araucaria: a cone
      if (Z > cr0 && Z < cr1) { float w = cra * (1. - (Z - cr0) / (cr1 - cr0)); if (abs(X) < w) { float nx = X / w; parte = 1; nl = vec3(nx * .8, .45, sqrt(max(0., 1. - nx * nx)) * .8); } }
    } else {                                                  // palms: fronds arching out from the top (4) or the ground (5)
      int n = v_fo == 4 ? 8 : 9; float fz = v_fo == 4 ? z1 : .1;
      for (int k = 0; k < 9; k++) { if (k >= n) break;
        float a = (float(k) + v_hs) / float(n) * 6.2831853, ca = cos(a);
        float lf = v_fo == 5 ? .6 + .4 * float((k * 7) % 3) / 2. : 1., L = rf * lf * ca;
        if (abs(L) < .05) continue; float t = X / L; if (t <= 0. || t > 1.) continue;
        float zc = fz + rise * 4. * t * (1. - t) + droop * t * t, hw = max(.25, rf * lf * .2) * sin(3.1416 * t) * .7 + .05;
        if (abs(Z - zc) < hw) { parte = 1; nl = vec3(sign(L) * .35, .55, .75); break; }
      }
    }
    if (parte == 0 && abs(X) < tw && Z > -.3 && Z < z1) { float nx = X / tw; parte = 2; nl = vec3(nx, 0., sqrt(max(0., 1. - nx * nx))); }
    if (parte == 0) discard;
    vec3 n = normalize(u_R * nl.x + u_U * nl.y + u_F * nl.z), s = normalize(u_sun);
    vec3 c = parte == 2 ? vec3(.44, .36, .28) : v_c;
    if (parte == 1) {
      c *= .9 + .2 * hash(floor(vec2(X, Z) * 2.2) + v_hs * 17.);                 // leafy speckle
      if (v_b > .01) { float sp = .55 * hash(floor(vec2(X, Z) * 1.6) + v_hs * 31.) + .45 * hash(floor(vec2(X, Z) * 3.6) + v_hs * 13.); c = mix(c, v_f * (.92 + .16 * sp), step(1. - v_b * .8, sp)); }   // blossom in clusters, leaves still showing
      if (v_fo != 4 && v_fo != 5) c *= mix(.72, 1., smoothstep(-1., .6, nl.y));    // shade under the crown
    }
    float dif = max(dot(n, s), 0.), bajo = 1. - smoothstep(.15, .7, s.z);
    vec3 solc = mix(vec3(1.05, .98, .88), vec3(1.15, .86, .62), bajo), cielo = mix(vec3(.62, .68, .78), vec3(.70, .66, .72), bajo);
    vec3 ambc = mix(vec3(.55, .50, .43), cielo, n.z * .5 + .5) * (.78 + .1 * n.z);
    vec3 dia = c * (ambc * .7 + solc * .7 * dif);
    float lum = dot(dia, vec3(.299, .587, .114)); dia = mix(vec3(lum), dia, 1.15);
    float dist = length(u_cam - v_p), hz = smoothstep(1500., 9000., dist);
    dia = mix(dia, vec3(.937, .910, .863), hz * .55);
    vec3 noc = mix(c * vec3(.10, .10, .16) * (.8 + .4 * n.z), vec3(.10, .094, .22), hz * .5);
    o = vec4(mix(dia, noc, u_noche), 1.);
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
    float sat = max(v_cw.r, max(v_cw.g, v_cw.b)) - min(v_cw.r, min(v_cw.g, v_cw.b));
    bool bandas = k == 1 && sat > .45 && sat < .55;  // Gobernación: white frame, a terracotta band under each row of windows
    if (bandas) { float fv = fract(v_uv.y / 3.); c = fv < .34 && v_uv.y > 3. ? v_cw : vec3(.93, .92, .89); }
    if (k == 1 && sat < .55) {                        // wall: facade details (not on saturated paint: signs, letters)
      float h = v_uv.y, fl = floor(h / 3.), fv = fract(h / 3.), cu = floor(v_uv.x / 3.2), fu = fract(v_uv.x / 3.2);
      float r = hash(vec2(cu, fl) + floor(v_p.xy / 40.)), rb = hash(floor(v_p.xy / 40.) + 3.7);
      // paints the baker uses (tools/ibague_vivo_bloques.py PINTURAS), recognised by colour, with their details from photos
      bool ladrillo = v_cw.r > .55 && v_cw.r - v_cw.b > .3 && v_cw.g < .45;
      bool ocre = v_cw.r > .85 && v_cw.g > .72 && v_cw.b > .4 && v_cw.b < .6;
      bool blanco = min(v_cw.r, min(v_cw.g, v_cw.b)) > .86;
      vec3 marcoC = ocre ? vec3(.58, .20, .15) : blanco && rb < .5 ? vec3(.47, .22, .15) : vec3(1.);   // red frames, wooden shutters
      if (ladrillo) {                                   // bare brick: courses, and the white edge of each concrete slab
        if (length(u_cam - v_p) < 500.) c *= .95 + .07 * step(.5, fract(h * 13.));
        if (fv > .86) c = vec3(.86, .84, .80);
      }
      if (h < .9) c = ocre ? vec3(.50, .56, .64) : blanco ? (rb < .6 ? vec3(.60, .33, .25) : vec3(.48, .49, .50)) : c * .72;   // plinth
      else c *= mix(.80, 1., smoothstep(.9, 2.5, h));       // darker at the foot
      if (h > .9) {
        if (ocre && fv > .87) c = vec3(.95, .94, .90);     // white cornice band on the ochre buildings
        else if (!ladrillo && fv > .9) c *= .8;            // cornice line between floors
        if (fl < 1.) {                                 // ground floor: shopfronts and doors
          if (fu > .12 && fu < .88 && fv < .72) { c = marcoC != vec3(1.) && r > .35 ? marcoC : mix(vec3(.24,.27,.30), c, .25); if (r > .55 && fu > .4 && fu < .6) c = vec3(.38,.26,.18);
            if (r < .5) luz = vec3(1., .78, .45) * .9; }
        } else if (fu > .27 && fu < .73 && fv > .3 && fv < .76 && hash(vec2(cu * 1.7, floor(v_p.x / 40.) + floor(v_p.y / 40.) * 3.1)) > .18) {
          bool marco = fu < .29 || fu > .71 || fv < .33 || fv > .73;
          c = marco ? (marcoC != vec3(1.) ? marcoC : mix(c, vec3(1.), .3)) : blanco && rb < .5 && h < 7. ? marcoC * .85 : mix(v_cw * .5, mix(vec3(.20,.24,.28), vec3(.42,.48,.54), .35 * dif + .15 * r), .7);
          if (!marco && r < .3) luz = r < .1 ? vec3(.9, .92, 1.) : vec3(1., .78, .45);
        } else if (fv > .24 && fv < .28 && fu > .2 && fu < .8) c *= .82;   // sill shadow
      }
    } else if (k == 2 && v_b > .01) {                 // crown in flower: blossom speckles, more of them in full bloom
      float sp = .6 * hash(floor(v_p.xy * 4.) + floor(v_p.z * 4.) * 7.1) + .4 * hash(floor(v_p.xy * 1.3) + floor(v_p.z * 1.3) * 3.3);
      c = mix(c, v_f * (.88 + .24 * sp), smoothstep(1. - v_b * .9, 1.05 - v_b * .9, sp + .1));
    } else if (k == 0) {                              // roof: a touch lighter, with a faint tile pattern
      c = min(c * 1.06, 1.) * (.96 + .04 * hash(floor(v_p.xy * .8)));
      if (c.r > c.g * 1.18 && c.r > .42 && length(u_cam - v_p) < 600.) c *= .9 + .12 * step(.45, fract(v_p.x * 2.2 + v_p.y * 1.3));   // clay tile courses
    }
    // light like Living DC: warm sun (more golden when low), cool sky light from above, warm bounce from the ground below
    vec3 V = normalize(u_cam - v_p); float dist = length(u_cam - v_p);
    float bajo = 1. - smoothstep(.15, .7, s.z);
    vec3 solc = mix(vec3(1.05, .98, .88), vec3(1.15, .86, .62), bajo);
    vec3 cielo = mix(vec3(.62, .68, .78), vec3(.70, .66, .72), bajo), suelo = vec3(.55, .50, .43);
    vec3 ambc = mix(suelo, cielo, n.z * .5 + .5) * (.78 + .1 * n.z);
    vec3 dia = c * (ambc * (k == 1 ? .74 : .66) + solc * .72 * dif);   // walls in shade a little lighter, like the photos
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
  let gl = null, PE = null, PA = null, PS = null, UE = {}, UA = {}, US = {}, QUAD = null, ABORT = new Map();
  const MAXG = 48;                          // tiles kept on the GPU
  const tile = (lon, lat, z) => { const n = 2 ** z, r = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; };
  const centro = (z, x, y) => { const n = 2 ** z; return [(x + .5) / n * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / n))) * 180 / Math.PI]; };
  const hay = (z, x, y) => IDX?.has(`${z}/${x}/${y}`);
  function subirGPU(t){
    const d = t.d, g = {vao:gl.createVertexArray(), bufs:[], arb:[], esc:d.esc};
    const buf = (tipo, datos) => { const b = gl.createBuffer(); g.bufs.push(b); gl.bindBuffer(tipo, b); gl.bufferData(tipo, datos, gl.STATIC_DRAW); return b; };
    gl.bindVertexArray(g.vao); buf(gl.ARRAY_BUFFER, d.V);
    const at = (p, nm, n, tipo, norm, off) => { const l = gl.getAttribLocation(p, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, tipo, norm, 16, off); };
    at(PE, "a_p", 3, gl.SHORT, false, 0); at(PE, "a_uu", 1, gl.UNSIGNED_SHORT, false, 6); at(PE, "a_vv", 1, gl.SHORT, false, 8);
    at(PE, "a_cw", 3, gl.UNSIGNED_BYTE, true, 10); at(PE, "a_cr", 3, gl.UNSIGNED_BYTE, true, 13);
    const vb = g.bufs[0], ixb = buf(gl.ELEMENT_ARRAY_BUFFER, d.I); g.n = d.I.length; g.tipoI = d.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    // the same buffers seen by the shadow program (its attribute slots may differ)
    g.vaoS = gl.createVertexArray(); gl.bindVertexArray(g.vaoS); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    at(PS, "a_p", 3, gl.SHORT, false, 0); at(PS, "a_vv", 1, gl.SHORT, false, 8); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ixb);
    gl.bindVertexArray(null);
    if (d.nt) {   // trees: one quad (4 corners) stamped once per tree
      const ib = buf(gl.ARRAY_BUFFER, d.T), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, QUAD); const lq = gl.getAttribLocation(PA, "a_q"); gl.enableVertexAttribArray(lq); gl.vertexAttribPointer(lq, 2, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(lq, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, ib);
      const b = (nm, n, tipo, off) => { const l = gl.getAttribLocation(PA, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, tipo, false, 16, off); gl.vertexAttribDivisor(l, 1); };
      b("i_p", 3, gl.SHORT, 0); b("i_a", 4, gl.UNSIGNED_BYTE, 6); b("i_b", 4, gl.UNSIGNED_BYTE, 10); b("i_h", 1, gl.UNSIGNED_BYTE, 14);
      gl.bindVertexArray(null); g.arb.push({vao, cnt:d.nt});
    }
    const c = maplibregl.MercatorCoordinate.fromLngLat([d.lon0, d.lat0], d.h0), s = c.meterInMercatorCoordinateUnits();
    g.model = new Float64Array([s,0,0,0, 0,-s,0,0, 0,0,s,0, c.x,c.y,c.z,1]);
    // trees for clicks: x, y, crown centre z, crown radius (metres from the tile origin)
    if (d.nt && t.z === 15) { const P = new Float32Array(d.nt * 4), dv = new DataView(d.T.buffer, d.T.byteOffset, d.T.byteLength);
      for (let i = 0; i < d.nt; i++) { const o = i * 16, f = d.T[o + 6], alt = d.T[o + 8] / 5, r = d.T[o + 10] / 10;
        P[i * 4] = dv.getInt16(o, true) / d.esc; P[i * 4 + 1] = dv.getInt16(o + 2, true) / d.esc;
        P[i * 4 + 2] = dv.getInt16(o + 4, true) / d.esc + (f === 6 || f === 5 ? alt * .5 : Math.max(alt * .7, 1)); P[i * 4 + 3] = Math.max(.8, r); }
      t.P = P; }
    t.g = g;
  }
  function liberar(t){ if (!t.g || !gl) return; for (const b of t.g.bufs) gl.deleteBuffer(b); gl.deleteVertexArray(t.g.vao); if (t.g.vaoS) gl.deleteVertexArray(t.g.vaoS); for (const a of t.g.arb) gl.deleteVertexArray(a.vao); t.g = null; }
  function pedir(z, x, y, prio){
    const k = `${z}/${x}/${y}`; let t = TES.get(k);
    if (t) { t.usado = performance.now(); return t; }
    t = {z, x, y, k, estado:"cola", prio, usado:performance.now()}; TES.set(k, t); COLA.push(t); bombear(); return t;
  }
  const COLA = []; let activos = 0;
  function bombear(){
    COLA.sort((a, b) => a.prio - b.prio);
    while (activos < 6 && COLA.length) {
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
        let t = (zc - a[2]) / (b[2] - a[2]); if (!isFinite(t) || t < 0) continue;   // beyond the far plane too: the whole city can be in view
        const mx = a[0] + (b[0] - a[0]) * t, my = a[1] + (b[1] - a[1]) * t; if (mx < 0 || mx > 1 || my < 0 || my > 1) continue;
        set14.add(Math.floor(mx * 16384) + "," + Math.floor(my * 16384));
      }
    }
    { const [x, y] = tile(cen.lng, cen.lat, 14); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!LASTP || (!a && !b)) set14.add((x + a) + "," + (y + b)); }
    const KX = 111.32 * Math.cos(cen.lat * Math.PI / 180), dist = (lon, lat) => Math.hypot((lon - cen.lng) * KX, (lat - cen.lat) * 110.574);
    for (const k of [...set14]) { const [x, y] = k.split(",").map(Number); if (dist(...centro(14, x, y)) > 14) set14.delete(k); }   // the whole city fits in 14 km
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
  let LASTP = null, sombras = true;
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
      const prog = (vs, U, us, fs = FS) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); for (const u of us) U[u] = gl.getUniformLocation(p, u); return p; };
      PE = prog(VS_E, UE, ["u_m", "u_sun", "u_noche", "u_tipo", "u_cam", "u_esc"]);
      PS = prog(VS_S, US, ["u_m", "u_esc", "u_sun", "u_k"], FS_S);
      PA = prog(VS_A, UA, ["u_m", "u_sun", "u_noche", "u_cam", "u_R", "u_U", "u_F", "u_flor", "u_florc", "u_esc"], FS_A);
      QUAD = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, QUAD); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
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
      // shadows first: tested against the terrain only, then the buildings drawn over them hide what falls under them, so
      // the shadow can float a little over the ground (the block's ground and MapLibre's terrain mesh differ by a metre or so)
      const ks = (1 - noche) * Math.min(1, Math.max(0, (sun[2] - .03) / .12));   // fade out as the sun sets
      if (ks > .02 && PS && sombras) {
        gl.useProgram(PS); gl.uniform3fv(US.u_sun, sun); gl.uniform1f(US.u_k, ks);
        gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
        gl.enable(gl.STENCIL_TEST); gl.stencilMask(0xff); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT);   // mask first: MapLibre leaves it at 0, and clear() obeys it
        gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);
        for (const t of DIBUJAR) { if (!t.g) continue; t.M = mult(P, t.g.model);
          gl.uniformMatrix4fv(US.u_m, false, new Float32Array(t.M)); gl.uniform1f(US.u_esc, t.g.esc);
          gl.bindVertexArray(t.g.vaoS); gl.drawElements(gl.TRIANGLES, t.g.n, t.g.tipoI, 0); }
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
      }
      gl.useProgram(PE); gl.uniform3fv(UE.u_sun, sun); gl.uniform1f(UE.u_noche, noche); gl.uniform1i(UE.u_tipo, 0);
      for (const t of DIBUJAR) { if (!t.g) continue; t.M = mult(P, t.g.model);
        gl.uniformMatrix4fv(UE.u_m, false, new Float32Array(t.M)); gl.uniform3fv(UE.u_cam, camLocal(t.g.model)); gl.uniform1f(UE.u_esc, t.g.esc);
        gl.bindVertexArray(t.g.vao); gl.drawElements(gl.TRIANGLES, t.g.n, t.g.tipoI, 0); }
      gl.useProgram(PA); gl.uniform3fv(UA.u_sun, sun); gl.uniform1f(UA.u_noche, noche);
      gl.uniform1fv(UA.u_flor, floresMes(mesAct)); gl.uniform3fv(UA.u_florc, FLORC);
      for (const t of DIBUJAR) { if (!t.g || !t.g.arb.length) continue;
        const M = t.M || mult(P, t.g.model), iv = invertir(M), pt = (x, y) => { const q = [0, 1, 2, 3].map(r => iv[r] * x + iv[4 + r] * y + iv[8 + r] * .5 + iv[12 + r]); return [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; };
        const o0 = pt(0, 0), nrm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
        const R = nrm(pt(.01, 0).map((v, i) => v - o0[i])), U = nrm(pt(0, .01).map((v, i) => v - o0[i])), F = [R[1] * U[2] - R[2] * U[1], R[2] * U[0] - R[0] * U[2], R[0] * U[1] - R[1] * U[0]];
        gl.uniformMatrix4fv(UA.u_m, false, new Float32Array(M)); gl.uniform3fv(UA.u_cam, camLocal(t.g.model)); gl.uniform1f(UA.u_esc, t.g.esc);
        gl.uniform3fv(UA.u_R, R); gl.uniform3fv(UA.u_U, U); gl.uniform3fv(UA.u_F, F);
        for (const A of t.g.arb) { gl.bindVertexArray(A.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, A.cnt); } }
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
    // where the sky starts on screen (0 = top, 1 = bottom), from the last frame: rays that pass over a plane above the
    // highest mountains around reach the sky; the stars stay above that line
    horizonte(){ if (!LASTP) return .3; const inv = invertir(LASTP), mc = maplibregl.MercatorCoordinate.fromLngLat(mapa.getCenter(), 0), u = mc.meterInMercatorCoordinateUnits();
      const pt = (ny, nz) => { const q = [0, 1, 2, 3].map(r => inv[4 + r] * ny + inv[8 + r] * nz + inv[12 + r]); return [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; };
      // sky = rays that climb above the line to the mountain tops around the city (~3,200 m, ~6 km away)
      const cam = pt(0, -1)[2] / u, lim = Math.atan2(3200 - cam, 6000);
      for (let k = 0; k <= 60; k++) { const ny = 1 - k / 30, a = pt(ny, -1), b = pt(ny, 1), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        if (Math.atan2(dz, Math.hypot(dx, dy)) < lim) return k / 60; }
      return 1; },
    // tiles ready / still downloading / drawn now
    estado(){ const v = [...TES.values()]; return {listas:v.filter(t => t.estado === "lista").length, bajando:v.filter(t => t.estado === "bajando" || t.estado === "cola").length, dibujadas:DIBUJAR.length, teselas:DIBUJAR.map(t => t.k), tri:DIBUJAR.reduce((a, t) => a + (t.g ? t.g.n / 3 : 0), 0), arb:DIBUJAR.reduce((a, t) => a + (t.g ? t.g.arb.reduce((b, A) => b + A.cnt, 0) : 0), 0)}; },
    sol(dir, n){ sun = dir; noche = n; mapa?.triggerRepaint(); },
    mes(m){ mesAct = m; mapa?.triggerRepaint(); },
    sombras(on){ sombras = !!on; mapa?.triggerRepaint(); },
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
