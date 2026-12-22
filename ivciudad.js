// 🧸 Ibagué Vivo: the toy city drawn in one MapLibre custom WebGL layer (Jack 2026-12-18).
// · Buildings: catastro blocks of comuna1.json (tools/ibague_vivo.py), roof colour from the Alcaldía 3D model and ground height
//   per block ("c", "g": tools/ibague_vivo_colores.py). Walls get facade details in the shader: windows on every 3 m floor with
//   frames and sills, cornice lines, shopfronts and doors on the ground floor, darker at the foot (toy "ambient occlusion"),
//   and at night some windows lit.
// · Trees: Censo de Arbolado urbano de Ibagué (datos.gov.co am4p-tz7w, tools/ibague_vivo_arboles.py): real place, height,
//   trunk and crown of each tree, drawn with the shape of its species (round, umbrella, cone, araucaria, tall palm, clump palm,
//   shrub), all in greens like Living DC. arboles.bin (IVA2).
// · Ground: every wall foot and tree stands on the SAME terrain tiles the map drapes (relieve.js z13, read here and
//   sampled bilinearly like MapLibre), so nothing floats (Jack 2026-12-18 "the trees and buildings are floating").
// Local metres east/north/up from the origin in comuna1.json ("o", "h0").
"use strict";
const IVCiudad = (() => {
  let sun = [0, 0, 1], noche = 0, mesAct = new Date().getMonth(), mapa = null;
  const CAPAS = new Map();   // one layer per comuna (whole city, Jack 2026-12-22): id -> {PICK, M (last matrix), d}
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
  // fallen petals under flowering trees, as GeoJSON points for a layer draped on the terrain (it can never float):
  // a dozen or more random petals per tree inside its crown; properties g (group) and c (colour)
  function petalos(d, FL){ const KX = 111320 * Math.cos(d.o[1] * Math.PI / 180), F = []; let sd = 1;
    const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < FL.length; k += 4) { const [x, y, R, g] = FL.slice(k, k + 4), c = "rgb(" + FLORES[g].c.join(",") + ")", n = Math.round(12 + R * 5);
      for (let q = 0; q < n; q++) { const a = rnd() * 2 * Math.PI, rr = R * Math.sqrt(rnd()) * (.4 + .6 * rnd());
        F.push({type:"Feature", properties:{g, c}, geometry:{type:"Point", coordinates:[d.o[0] + (x + Math.cos(a) * rr) / KX, d.o[1] + (y + Math.sin(a) * rr) / KY]}}); } }
    return {type:"FeatureCollection", features:F}; }
  const floresMes = mes => { const f = new Float32Array(12); for (const k in FLORES) f[k] = FLORES[k].m[mes]; return f; };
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
  // ---- terrain: the relieve.js tiles the map uses as raster-dem (maxzoom 13) ----
  const DEMZ = 13;
  async function suelo(lon0, lat0, x0, y0, x1, y1){
    const KX = 111320 * Math.cos(lat0 * Math.PI / 180), n = 2 ** DEMZ;
    const tx = lon => (lon + 180) / 360 * n, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
    const ax = Math.floor(tx(lon0 + x0 / KX)), bx = Math.floor(tx(lon0 + x1 / KX)), ay = Math.floor(ty(lat0 + y1 / KY)), by = Math.floor(ty(lat0 + y0 / KY));
    const W = (bx - ax + 1) * 256, H = (by - ay + 1) * 256, E = new Float32Array(W * H);
    for (let X = ax; X <= bx; X++) for (let Y = ay; Y <= by; Y++) {
      const h = await Relieve.tile(DEMZ, X, Y); if (!h) throw new Error("No se pudo leer el relieve");
      for (let j = 0; j < 256; j++) E.set(h.subarray(j * 256, j * 256 + 256), ((Y - ay) * 256 + j) * W + (X - ax) * 256);
    }
    return (x, y) => {   // metres east/north of lon0/lat0 -> metres above sea level
      let u = (tx(lon0 + x / KX) - ax) * 256, w = (ty(lat0 + y / KY) - ay) * 256;
      u = Math.min(Math.max(u, 0), W - 1.001); w = Math.min(Math.max(w, 0), H - 1.001);
      const i = Math.floor(u), j = Math.floor(w), fu = u - i, fw = w - j, e = (a, b) => E[b * W + a];
      return (e(i, j) * (1 - fu) + e(i + 1, j) * fu) * (1 - fw) + (e(i, j + 1) * (1 - fu) + e(i + 1, j + 1) * fu) * fw;
    };
  }
  const hex = h => [0, 2, 4].map(k => parseInt(h.slice(k, k + 2), 16) || 200);
  // ---- geometry: float32 [x,y,z, nx,ny,nz, u,v] + u8 [r,g,b,kind] (kind 0 roof, 1 wall, 2 tree) ----
  function construir(d, colores, arb, dem){
    const [lon0, lat0] = d.o, KX = 111320 * Math.cos(lat0 * Math.PI / 180), h0 = d.h0, gz = (x, y) => dem(x, y) - h0;
    const F = [], C = [], I = []; let nv = 0;
    const Fl = []; let FL = [0, 0, 0, 0];   // per vertex: flower colour + flowering group (0 = none)
    const v = (x, y, z, nx, ny, nz, u, w, c, k) => { F.push(x, y, z, nx, ny, nz, u, w); C.push(c[0], c[1], c[2], k); Fl.push(FL[0], FL[1], FL[2], FL[3]); return nv++; };
    const P = [];   // for clicks: x, y, crown centre z, crown radius, tree index
    d.p.forEach(([b, t, rings], i) => {
      const e = rings[0]; let pts = [], x = 0, y = 0;
      for (let k = 0; k < e.length; k += 2) { x += e[k]; y += e[k + 1]; pts.push([(x / 1e6 - lon0) * KX, (y / 1e6 - lat0) * KY]); }
      if (pts.length < 3) return;
      let A = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
      if (A < 0) pts.reverse();
      // ground of the block = mean terrain under its corners; ground-floor walls reach down to the terrain at each corner
      const gs = pts.map(p => gz(p[0], p[1])), g = gs.reduce((a, c) => a + c, 0) / gs.length, z1 = g + t * 3, {cr, cw} = colores[i];
      const pie = k => b ? g + b * 3 : Math.min(gs[k], g) - 2.5;
      let u = 0;
      for (let k = 0; k < pts.length; k++) {
        const k2 = (k + 1) % pts.length, p = pts[k], q = pts[k2], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); if (L < .05) continue;
        const nx = dy / L, ny = -dx / L, za = pie(k), zb = pie(k2);
        const a = v(p[0], p[1], za, nx, ny, 0, u, za - g, cw, 1), b2 = v(q[0], q[1], zb, nx, ny, 0, u + L, zb - g, cw, 1),
              c = v(q[0], q[1], z1, nx, ny, 0, u + L, z1 - g, cw, 1), dd = v(p[0], p[1], z1, nx, ny, 0, u, z1 - g, cw, 1);
        I.push(a, b2, c, a, c, dd); u += L;
      }
      const r0 = nv; for (const p of pts) v(p[0], p[1], z1, 0, 0, 1, p[0], p[1], cr, 0);
      for (const k of ear(pts)) I.push(r0 + k);
    });
    // trees, by species shape (tools/ibague_vivo_arboles.py): 0 round, 1 umbrella, 2 cone, 3 araucaria, 4 tall palm, 5 clump palm, 6 shrub
    const ICO = icosfera(), TRONCO = [112, 92, 72], TONOS = [[64, 96, 50], [84, 116, 58], [112, 138, 70], [56, 88, 66]];
    let tronco = (x, y, z0, z1, w) => { const t0 = nv;
      for (const [dx, dy] of [[-w,-w],[w,-w],[w,w],[-w,w]]) { v(x + dx, y + dy, z0, dx / w, dy / w, 0, 0, 0, TRONCO, 2); v(x + dx, y + dy, z1, dx / w, dy / w, 0, 0, 0, TRONCO, 2); }
      for (let q = 0; q < 4; q++) { const a = t0 + q * 2, b = t0 + ((q + 1) % 4) * 2; I.push(a, b, a + 1, b, b + 1, a + 1); } };
    const bola = (x, y, cz, rx, rz, col, apl) => { const c0 = nv;   // ellipsoid crown; apl flattens the underside (umbrella)
      for (const [vx, vy, vz] of ICO.v) { const z = vz < 0 ? vz * apl : vz; v(x + vx * rx, y + vy * rx, cz + z * rz, vx, vy, vz, 0, 0, col, 2); }
      for (const f of ICO.f) I.push(c0 + f[0], c0 + f[1], c0 + f[2]); };
    const cono = (x, y, z0, z1, r, col) => { const c0 = nv, N = 8;
      for (let k = 0; k < N; k++) { const a = k / N * 2 * Math.PI, cx = Math.cos(a), cy = Math.sin(a); v(x + cx * r, y + cy * r, z0, cx, cy, .45, 0, 0, col, 2); }
      const tip = v(x, y, z1, 0, 0, 1, 0, 0, col, 2);
      for (let k = 0; k < N; k++) I.push(c0 + k, c0 + (k + 1) % N, tip); };
    // a frond: a narrow leaf from (x,y,z) arching out to radius r in direction a, rising rise then drooping to droop
    const fronda = (x, y, z, a, r, rise, droop, col) => { const ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca, W = Math.max(.25, r * .2), c0 = nv;
      const P = [[0, 0, 0], [.5, W, rise], [1, 0, droop]];
      for (const [t, w, dz] of P) { v(x + ca * r * t + px * w, y + sa * r * t + py * w, z + dz, 0, 0, 1, 0, 0, col, 2); v(x + ca * r * t - px * w, y + sa * r * t - py * w, z + dz, 0, 0, 1, 0, 0, col, 2); }
      I.push(c0, c0 + 1, c0 + 2, c0 + 1, c0 + 3, c0 + 2, c0 + 2, c0 + 3, c0 + 4, c0 + 3, c0 + 5, c0 + 4); };
    const FLOR = [];   // flowering trees (x, y, radius, group): the page drapes their fallen petals on the ground
    for (let k = 0; k < arb.length; k += 7) {
      const [x, y, , alt, fus, r, cod] = arb.subarray(k, k + 7), g = gz(x, y), forma = cod % 10, hs = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const grupo = Math.floor(cod / 100), base = TONOS[Math.floor(cod / 10) % 10] || TONOS[1], sh = .9 + .2 * hs, col = base.map(c => Math.min(255, c * sh));
      const fc = FLORES[grupo]?.c; FL = [0, 0, 0, 0];
      if (fc) FL = [...fc, grupo];
      if (fc && forma !== 6 && forma !== 5) FLOR.push(x, y, Math.max(1.2, Math.min(r * 1.15, 9)), grupo);
      P.push(x, y, g + (forma === 6 || forma === 5 ? alt * .5 : Math.max(alt * .7, 1)), Math.max(.8, r), k / 7);
      // trunks never flower; the crown takes the group colour
      const tronco0 = tronco; tronco = (...a) => { const f = FL; FL = [0, 0, 0, 0]; tronco0(...a); FL = f; };
      if (forma === 4) {            // tall palm: thin trunk and a star of drooping fronds
        tronco(x, y, g - 1, g + alt - .4, .16);
        const n = 8, rf = Math.max(1.4, Math.min(r, 4));
        for (let q = 0; q < n; q++) fronda(x, y, g + alt - .4, (q + hs) / n * 2 * Math.PI, rf, .5, -rf * .55, col);
      } else if (forma === 5) {     // clump palm / yucca: fronds from the ground, fanning up and out
        const n = 9, rf = Math.max(.8, Math.min(r, 3));
        for (let q = 0; q < n; q++) { const a = (q + hs) / n * 2 * Math.PI; fronda(x, y, g + .1, a, rf * (.6 + .4 * ((q * 7) % 3) / 2), alt * .95, alt * .55, col); }
      } else if (forma === 2) {     // pine / cypress
        tronco(x, y, g - 1, g + Math.max(fus, .6), .15); cono(x, y, g + Math.max(fus, .6), g + alt, Math.max(.8, Math.min(r, 4)), col);
      } else if (forma === 3) {     // araucaria: tall, very narrow
        tronco(x, y, g - 1, g + alt * .2, .18); cono(x, y, g + alt * .12, g + alt, Math.max(.9, Math.min(r * .45, 2.2)), col);
      } else if (forma === 6) {     // shrub: a low mound from the ground
        const h = Math.max(.6, Math.min(alt, 4)); bola(x, y, g + h * .45, Math.max(.6, Math.min(r, 3)), h * .55, col, .8);
      } else if (forma === 1) {     // umbrella crown (samán, ocobo, almendro…): wide and flat
        const ch = Math.max(1.2, (alt - fus) * .6); tronco(x, y, g - 1, g + alt - ch * .6, Math.max(.14, Math.min(.38, r * .07)));
        bola(x, y, g + alt - ch * .5, Math.max(1.2, r), ch * .5, col, .35);
      } else {                      // round crown (mango, caucho, cítricos…)
        const ch = Math.max(1.2, alt - fus); tronco(x, y, g - 1, g + fus + .3, Math.max(.12, Math.min(.35, r * .08)));
        bola(x, y, g + fus + ch / 2, Math.max(.9, r), ch / 2, col, 1);
      }
      tronco = tronco0;
    }
    FL = [0, 0, 0, 0];
    return {F:new Float32Array(F), C:new Uint8Array(C), Fl:new Uint8Array(Fl), I:new Uint32Array(I), lon0, lat0, P:new Float32Array(P), FLOR};
  }
  function icosfera(){ const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
    let f = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
    const mid = {}, m = (a, b) => { const k = a < b ? a + "," + b : b + "," + a; if (mid[k] == null) { const p = v[a].map((x, i) => x + v[b][i]), l = Math.hypot(...p); mid[k] = v.push(p.map(x => x / l)) - 1; } return mid[k]; };
    f = f.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    return {v, f}; }
  const VS = `#version 300 es
  uniform mat4 u_m; uniform float u_flor[12]; in vec3 a_p; in vec3 a_n; in vec2 a_uv; in vec4 a_c; in vec4 a_f; out vec3 v_f; out float v_b;
  out vec3 v_p; out vec3 v_n; out vec2 v_uv; out vec3 v_c; flat out int v_k;
  void main(){ v_p = a_p; v_n = a_n; v_uv = a_uv; v_c = a_c.rgb; v_k = int(a_c.a * 255. + .5);
    int gr = int(a_f.a * 255. + .5); v_f = a_f.rgb; v_b = gr > 0 && gr < 12 ? u_flor[gr] : 0.;
    gl_Position = u_m * vec4(a_p, 1.);
  }`;
  const FS = `#version 300 es
  precision highp float; uniform vec3 u_sun; uniform float u_noche;
  in vec3 v_p; in vec3 v_n; in vec2 v_uv; in vec3 v_c; flat in int v_k; in vec3 v_f; in float v_b; out vec4 o;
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
        } else if (fu > .27 && fu < .73 && fv > .3 && fv < .76 && hash(vec2(cu * 1.7, floor(v_p.x / 40.) + floor(v_p.y / 40.) * 3.1)) > .18) {
          bool marco = fu < .29 || fu > .71 || fv < .33 || fv > .73;
          c = marco ? mix(c, vec3(1.), .3) : mix(v_c * .5, mix(vec3(.20,.24,.28), vec3(.42,.48,.54), .35 * dif + .15 * r), .7);
          if (!marco && r < .3) luz = r < .1 ? vec3(.9, .92, 1.) : vec3(1., .78, .45);
        } else if (fv > .24 && fv < .28 && fu > .2 && fu < .8) c *= .82;   // sill shadow
      }
    } else if (v_k == 2 && v_b > .01) {               // crown in flower: blossom speckles, more of them in full bloom
      float sp = .6 * hash(floor(v_p.xy * 4.) + floor(v_p.z * 4.) * 7.1) + .4 * hash(floor(v_p.xy * 1.3) + floor(v_p.z * 1.3) * 3.3);
      c = mix(c, v_f * (.88 + .24 * sp), smoothstep(1. - v_b * .9, 1.05 - v_b * .9, sp + .1));
    } else if (v_k == 0) {                              // roof: a touch lighter, with a faint edge tile pattern
      c = min(c * 1.06, 1.) * (.96 + .04 * hash(floor(v_uv * .8)));
    }
    vec3 dia = c * (amb + .55 * dif);
    vec3 noc = c * vec3(.10, .10, .16) * (.8 + .4 * n.z) + luz * (v_k == 1 ? 1. : 0.);
    o = vec4(mix(dia, noc, u_noche), 1.);
  }`;
  function mult(a, b){ const r = new Float64Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; }
  function capa(G, h0, L){
    let prog, vao, model, gl, U = {}, bufs = [];
    return {id:L.id, type:"custom", renderingMode:"3d",
      onAdd(map, g){ gl = g;
        const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
        prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const fb = gl.createBuffer(); bufs.push(fb); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, G.F, gl.STATIC_DRAW);
        const at = (nm, n, off) => { const l = gl.getAttribLocation(prog, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, off); };
        at("a_p", 3, 0); at("a_n", 3, 12); at("a_uv", 2, 24);
        const cb = gl.createBuffer(); bufs.push(cb); gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, G.C, gl.STATIC_DRAW);
        const lc = gl.getAttribLocation(prog, "a_c"); gl.enableVertexAttribArray(lc); gl.vertexAttribPointer(lc, 4, gl.UNSIGNED_BYTE, true, 0, 0);
        const fb2 = gl.createBuffer(); bufs.push(fb2); gl.bindBuffer(gl.ARRAY_BUFFER, fb2); gl.bufferData(gl.ARRAY_BUFFER, G.Fl, gl.STATIC_DRAW);
        const lf = gl.getAttribLocation(prog, "a_f"); if (lf >= 0) { gl.enableVertexAttribArray(lf); gl.vertexAttribPointer(lf, 4, gl.UNSIGNED_BYTE, true, 0, 0); }
        const ib = gl.createBuffer(); bufs.push(ib); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, G.I, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        for (const u of ["u_m", "u_sun", "u_noche", "u_flor"]) U[u] = gl.getUniformLocation(prog, u);
        const c = maplibregl.MercatorCoordinate.fromLngLat([G.lon0, G.lat0], h0), s = c.meterInMercatorCoordinateUnits();
        model = new Float64Array([s,0,0,0, 0,-s,0,0, 0,0,s,0, c.x,c.y,c.z,1]);
      },
      onRemove(){ for (const b of bufs) gl.deleteBuffer(b); gl.deleteVertexArray(vao); gl.deleteProgram(prog); CAPAS.delete(L.id); },
      render(g, a){
        const P = a?.defaultProjectionData?.mainMatrix || a?.modelViewProjectionMatrix || a;
        L.M = mult(P, model);
        gl.useProgram(prog); gl.uniformMatrix4fv(U.u_m, false, new Float32Array(L.M));
        gl.uniform3fv(U.u_sun, sun); gl.uniform1f(U.u_noche, noche); gl.uniform1fv(U.u_flor, floresMes(mesAct));
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
        gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, G.I.length, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null);
      }};
  }
  async function arboles(url){
    const b = await (await fetch(url)).arrayBuffer(), dv = new DataView(b);
    if (String.fromCharCode(...new Uint8Array(b, 0, 4)) !== "IVA2") throw new Error("árboles: formato");
    return new Float32Array(b.slice(32, 32 + dv.getUint32(28, true) * 28));
  }
  return {
    // adds one comuna as its own layer (id "ciudad" + suffix); returns counts, the terrain sampler and its fallen petals
    async poner(map, d, colores, urlArb, suf = "", antes){ const arb = await arboles(urlArb).catch(() => new Float32Array(0));
      const [lon0, lat0] = d.o, KX = 111320 * Math.cos(lat0 * Math.PI / 180); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const [, , rings] of d.p) { let x = 0, y = 0; const e = rings[0]; for (let k = 0; k < e.length; k += 2) { x += e[k]; y += e[k + 1];
        const X = (x / 1e6 - lon0) * KX, Y = (y / 1e6 - lat0) * KY; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; } }
      const dem = await suelo(lon0, lat0, x0 - 200, y0 - 200, x1 + 200, y1 + 200);
      const G = construir(d, colores.map(({cr, cw}) => ({cr:hex(cr.replace("#", "")), cw:hex(cw.replace("#", ""))})), arb, dem);
      const L = {id:"ciudad" + suf, PICK:G.P, M:null, d}; CAPAS.set(L.id, L); mapa = map;
      map.addLayer(capa(G, d.h0, L), antes && map.getLayer(antes) ? antes : undefined);
      return {id:L.id, vertices:G.F.length / 8, arboles:arb.length / 7, dem, petalos:petalos(d, G.FLOR)}; },
    sol(dir, n){ sun = dir; noche = n; },
    // month 0-11 for the flowering
    mes(m){ mesAct = m; mapa?.triggerRepaint(); },
    capas(){ return [...CAPAS.keys()]; },
    floracion(grupo, m = mesAct){ return FLORES[grupo] ? {nombre:FLORES[grupo].n, nivel:FLORES[grupo].m[m]} : null; },
    // the tree under a screen point (CSS px): nearest crown on screen within its own size, front-most wins
    arbolEn(px, py){
      if (!mapa) return null;
      const cv = mapa.getCanvas(), W = cv.clientWidth, H = cv.clientHeight; let best = null, bd = 1e9;
      for (const L of CAPAS.values()) { const M = L.M, PICK = L.PICK; if (!M) continue;
        for (let k = 0; k < PICK.length; k += 5) {
          const x = PICK[k], y = PICK[k + 1], z = PICK[k + 2];
          const w = M[3] * x + M[7] * y + M[11] * z + M[15]; if (w <= 0) continue;
          const sx = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) / 2 * W, sy = (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) / 2 * H;
          if (Math.abs(sx - px) > 200 || Math.abs(sy - py) > 200) continue;
          const x2 = x + PICK[k + 3], w2 = M[3] * x2 + M[7] * y + M[11] * z + M[15], sx2 = ((M[0] * x2 + M[4] * y + M[8] * z + M[12]) / w2 + 1) / 2 * W;
          const rad = Math.max(10, Math.abs(sx2 - sx) * 1.1), dd = Math.hypot(sx - px, sy - py);
          if (dd < rad && dd / rad + w * 1e-3 < bd) { bd = dd / rad + w * 1e-3; best = {capa:L.id, i:PICK[k + 4]}; }
        } }
      return best;
    },
    arbolPos(capa, i){ const L = CAPAS.get(capa), P = L.PICK, d = L.d, k = P.findIndex((_, j) => j % 5 === 4 && P[j] === i) - 4, KX = 111320 * Math.cos(d.o[1] * Math.PI / 180);
      return [d.o[0] + P[k] / KX, d.o[1] + P[k + 1] / KY]; }
  };
})();
