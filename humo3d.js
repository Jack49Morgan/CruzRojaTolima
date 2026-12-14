// 💨 Humo del incendio en las vistas 3D (Planificación de operativo y Análisis espacial, edif3d.js).
// Una columna de humo animada sobre el relieve, desde un incendio forestal (evento vinculado, foco de calor de NASA FIRMS
// o un punto que se toca en el mapa), con el viento pronosticado para esa hora, y la zona donde el humo llega al suelo.
// Es ORIENTATIVO: un modelo gaussiano sencillo, no un modelo de dispersión (HYSPLIT, BlueSky). Cómo se calcula:
//  · Viento: Open-Meteo (sin clave, CC BY 4.0), pronóstico por hora en el punto: viento a 10, 80, 120 y 180 m sobre el suelo
//    y a 850 y 700 hPa (≈1.500 y ≈3.100 m s. n. m.), altura de la capa de mezcla, nubosidad y radiación solar.
//  · Estabilidad del aire: clases de Pasquill-Gifford (viento a 10 m + sol de día / nubes de noche).
//  · Altura de la columna: elevación de Briggs con la potencia del fuego (FRP de FIRMS o el tamaño elegido; calor convectivo
//    ≈ 3,5 × FRP), tope en la capa de mezcla.
//  · Trayectoria: el centro de la columna sigue el viento a su altura (puede girar con la altura); sobre las montañas se
//    levanta (la mitad de la subida del terreno, como en los modelos ISC para terreno complejo). Relieve: Terrain Tiles (AWS).
//  · Abertura: coeficientes de Briggs para zona rural (σy, σz) según la clase de estabilidad; el humo rebota en el suelo
//    y en el tope de la capa de mezcla.
//  · Zona en el suelo: PM2.5 a nivel del suelo con la fórmula gaussiana (promedio ≈1 h), emisión = FRP × 0,368 kg/MJ
//    (Wooster et al. 2005) × 8 g de PM2.5 por kg quemado (Andreae 2019), en las categorías del ICA de la Res. 2254 de 2017.
// Partículas: una capa propia de WebGL (puntos con borde suave) dentro de MapLibre, calculadas en el navegador en cada cuadro.
// Uso: const h = Humo3D.attach(mapLibreMap, contenedor, {fuentes: () => [{lat, lon, n, frp?, ha?}], onToggle(on)});
//      h.toggle(), h.refresh() cuando cambien las fuentes, h.pause().
const Humo3D = (() => {
  const rad = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const RUMBOS = ["norte", "nornoreste", "noreste", "estenoreste", "este", "estesureste", "sureste", "sursureste", "sur", "sursuroeste", "suroeste", "oestesuroeste", "oeste", "oestenoroeste", "noroeste", "nornoroeste"];
  const rumbo = az => RUMBOS[Math.round(((az % 360) + 360) % 360 / 22.5) % 16];
  const km = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString("es-CO", {maximumFractionDigits:1})} km`;
  const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/";
  const OM = "https://api.open-meteo.com/v1/forecast";
  const VARS = ["wind_speed_10m", "wind_direction_10m", "wind_speed_80m", "wind_direction_80m", "wind_speed_120m", "wind_direction_120m",
    "wind_speed_180m", "wind_direction_180m", "wind_speed_850hPa", "wind_direction_850hPa", "geopotential_height_850hPa",
    "wind_speed_700hPa", "wind_direction_700hPa", "geopotential_height_700hPa", "boundary_layer_height", "cloud_cover", "shortwave_radiation", "is_day", "temperature_2m"];
  // tamaño del fuego → FRP (MW) típico de un foco de VIIRS/MODIS
  const TAM = [
    {k:"peq", n:"Pequeño (quema, menos de 1 ha)", frp:5},
    {k:"med", n:"Mediano (1 a 10 ha)", frp:30},
    {k:"gra", n:"Grande (10 a 100 ha)", frp:150},
    {k:"mgr", n:"Muy grande (más de 100 ha)", frp:600},
  ];
  const tamDeHa = ha => ha == null || !(ha > 0) ? null : ha < 1 ? "peq" : ha < 10 ? "med" : ha < 100 ? "gra" : "mgr";
  // ICA PM2.5 (Res. 2254 de 2017): desde "Dañina para grupos sensibles"
  const NIV = [
    {c:38, col:"#ff7e00", n:"Dañina para grupos sensibles", r:"38–55 µg/m³"},
    {c:56, col:"#ff0000", n:"Dañina para la salud", r:"56–150 µg/m³"},
    {c:151, col:"#8f3f97", n:"Muy dañina", r:"151–250 µg/m³"},
    {c:251, col:"#7e0023", n:"Peligrosa", r:"más de 250 µg/m³"},
  ];
  const CLASES = ["A", "B", "C", "D", "E", "F"];
  const CLASE_N = ["muy inestable", "inestable", "algo inestable", "neutra", "algo estable", "estable"];
  // Briggs (1973), zona rural: x en metros
  const sigY = (c, x) => [.22, .16, .11, .08, .06, .04][c] * x / Math.sqrt(1 + .0001 * x);
  const sigZ = (c, x) => [.2 * x, .12 * x, .08 * x / Math.sqrt(1 + .0002 * x), .06 * x / Math.sqrt(1 + .0015 * x), .03 * x / (1 + .0003 * x), .016 * x / (1 + .0003 * x)][c];
  function clase(u, sw, dia, nubes){
    // Pasquill: de día por la radiación, de noche por las nubes (A–B → B, etc.: la más inestable de las dos)
    if (dia && sw > 50) { const r = sw > 600 ? 0 : sw > 300 ? 1 : 2;
      const T = [[0, 0, 1], [0, 1, 2], [1, 1, 2], [2, 2, 3], [2, 3, 3]];
      return T[u < 2 ? 0 : u < 3 ? 1 : u < 5 ? 2 : u < 6 ? 3 : 4][r]; }
    if (nubes >= 50) return u < 3 ? 4 : 3;
    return u < 3 ? 5 : u < 5 ? 4 : 3;
  }

  // ---------- relieve (Terrain Tiles, z11 ≈ 75 m) ----------
  const ZD = 11, tiles = new Map();
  function demTile(x, y){
    const k = `${x}/${y}`; if (tiles.has(k)) return tiles.get(k);
    const p = new Promise(ok => { const im = new Image(); im.crossOrigin = "anonymous";
      im.onload = () => { try { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
        for (let i = 0; i < 65536; i++) h[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768; ok(h); } catch (e) { ok(null); } };
      im.onerror = () => { tiles.delete(k); ok(null); }; im.src = `${DEM}${ZD}/${k}.png`; });
    tiles.set(k, p); if (tiles.size > 80) tiles.delete(tiles.keys().next().value); return p;
  }
  const txy = (lon, lat) => [(lon + 180) / 360 * 2 ** ZD * 256, (1 - Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / Math.PI) / 2 * 2 ** ZD * 256];
  async function alturas(pts){   // pts: [[lon, lat]…] → metros s. n. m. (null si no hay mosaico)
    const need = new Set(pts.map(([lo, la]) => { const [x, y] = txy(lo, la); return `${Math.floor(x / 256)}/${Math.floor(y / 256)}`; }));
    const T = new Map(await Promise.all([...need].map(async k => [k, await demTile(...k.split("/").map(Number))])));
    return pts.map(([lo, la]) => { const [x, y] = txy(lo, la), tx = Math.floor(x / 256), ty = Math.floor(y / 256), h = T.get(`${tx}/${ty}`);
      if (!h) return null; const px = clamp(x - tx * 256, 0, 255.99), py = clamp(y - ty * 256, 0, 255.99), i = Math.floor(px), j = Math.floor(py);
      const i2 = Math.min(i + 1, 255), j2 = Math.min(j + 1, 255), fx = px - i, fy = py - j;
      return (h[j * 256 + i] * (1 - fx) + h[j * 256 + i2] * fx) * (1 - fy) + (h[j2 * 256 + i] * (1 - fx) + h[j2 * 256 + i2] * fx) * fy; });
  }

  // ---------- pronóstico (Open-Meteo), una consulta por punto (~5 km) y hora ----------
  const omCache = new Map();
  function clima(lat, lon){
    const k = `${lat.toFixed(2)},${lon.toFixed(2)}`, c = omCache.get(k);
    if (c && Date.now() - c.t < 30 * 6e4) return c.p;
    const p = fetch(`${OM}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${VARS.join(",")}&wind_speed_unit=ms&timeformat=unixtime&past_days=1&forecast_days=2`)
      .then(r => { if (!r.ok) throw new Error("Open-Meteo " + r.status); return r.json(); })
      .catch(e => { omCache.delete(k); throw e; });
    omCache.set(k, {t:Date.now(), p}); return p;
  }
  // perfil de viento de esa hora: [{z (m s. n. m.), u, v}] ordenado por altura
  function perfil(J, i, suelo){
    const H = J.hourly, g = suelo, out = [];   // 10–180 m: sobre el suelo del punto
    const add = (z, s, d) => { if (s == null || d == null || !isFinite(z)) return; out.push({z, u:-s * Math.sin(d * rad), v:-s * Math.cos(d * rad)}); };
    for (const h of [10, 80, 120, 180]) add(g + h, H[`wind_speed_${h}m`]?.[i], H[`wind_direction_${h}m`]?.[i]);
    for (const p of [850, 700]) { const z = H[`geopotential_height_${p}hPa`]?.[i]; if (z > g + 200) add(z, H[`wind_speed_${p}hPa`]?.[i], H[`wind_direction_${p}hPa`]?.[i]); }
    out.sort((a, b) => a.z - b.z); return out;
  }
  function vientoEn(P, z){
    if (!P.length) return {u:0, v:-1};
    if (z <= P[0].z) return P[0]; if (z >= P[P.length - 1].z) return P[P.length - 1];
    for (let k = 1; k < P.length; k++) if (z <= P[k].z) { const a = P[k - 1], b = P[k], f = (z - a.z) / (b.z - a.z); return {u:a.u + (b.u - a.u) * f, v:a.v + (b.v - a.v) * f}; }
    return P[P.length - 1];
  }

  // ---------- el modelo ----------
  const DS = 50;   // paso a lo largo de la trayectoria (m)
  async function modelo(src, J, i, frp){
    const H = J.hourly, [z0] = await alturas([[src.lon, src.lat]]), suelo = z0 ?? J.elevation ?? 0;
    const P = perfil(J, i, suelo);
    const u10 = Math.hypot(...(([w]) => [w.u, w.v])([vientoEn(P, suelo + 10)]));
    const dia = !!H.is_day?.[i], sw = H.shortwave_radiation?.[i] ?? 0, nubes = H.cloud_cover?.[i] ?? 50, T = (H.temperature_2m?.[i] ?? 22) + 273.15;
    const c = clase(u10, sw, dia, nubes);
    let blh = H.boundary_layer_height?.[i]; const blhOk = blh != null; if (!blhOk) blh = dia ? 1200 : 250;
    blh = Math.max(blh, 150);
    // elevación de la columna (Briggs): F = g·Qc / (π·ρ·cp·T), Qc ≈ 3,5 × FRP
    const Qc = 3.5 * frp * 1e6, F = 9.81 * Qc / (Math.PI * 1.15 * 1005 * T);
    const final = u => c >= 4 ? 2.6 * Math.cbrt(F / (u * 9.81 / T * (c === 4 ? .02 : .035)))
      : F < 55 ? 21.425 * F ** .75 / u : 38.71 * F ** .6 / u;
    let us = Math.max(1, u10), dhF = final(us);
    for (let k = 0; k < 2; k++) { const w = vientoEn(P, suelo + Math.min(dhF, blh) / 2); us = Math.max(1, Math.hypot(w.u, w.v)); dhF = final(us); }
    const tope = .9 * blh, penetra = dhF > blh;
    const dh = x => Math.min(dhF, 1.6 * Math.cbrt(F) * Math.max(x, 1) ** (2 / 3) / us, tope);
    // trayectoria del centro de la columna con el viento a su altura
    const uMed = Math.max(1, Math.hypot(...(w => [w.u, w.v])(vientoEn(P, suelo + Math.min(dhF, tope))))), L = clamp(uMed * 3 * 3600, 5000, 40000);
    const n = Math.ceil(L / DS) + 1, E = new Float64Array(n), N = new Float64Array(n), DX = new Float32Array(n), DY = new Float32Array(n), TT = new Float32Array(n), U = new Float32Array(n), HH = new Float32Array(n);
    let x = 0, y = 0, t = 0;
    for (let k = 0; k < n; k++) {
      const h = dh(k * DS), w = vientoEn(P, suelo + h); let s = Math.hypot(w.u, w.v), dx = w.u / (s || 1), dy = w.v / (s || 1);
      if (s < .3) { dx = k ? DX[k - 1] : 0; dy = k ? DY[k - 1] : -1; } s = Math.max(s, .5);
      E[k] = x; N[k] = y; DX[k] = dx; DY[k] = dy; TT[k] = t; U[k] = s; HH[k] = h;
      x += dx * DS; y += dy * DS; t += DS / s; }
    // suelo bajo la trayectoria; sobre las montañas el centro se levanta (la mitad de lo que sube el terreno)
    const mx = 1 / (111320 * Math.cos(src.lat * rad)), my = 1 / 111320;
    const ll = k => [src.lon + E[k] * mx, src.lat + N[k] * my];
    const G = await alturas(Array.from({length:n}, (_, k) => ll(k)));
    const Z = new Float32Array(n), He = new Float32Array(n), GR = new Float32Array(n);
    for (let k = 0; k < n; k++) { const g = G[k] ?? suelo; GR[k] = g; const plano = suelo + HH[k];
      Z[k] = Math.max(plano, g + Math.max(.5 * HH[k], 30)); He[k] = Z[k] - g; }
    // PM2.5 a nivel del suelo sobre el eje (µg/m³): gaussiana con reflexión, y mezcla uniforme cuando σz llega al tope
    const Q = frp * .368 * 8 * 1e6;   // µg/s
    const C0 = new Float32Array(n), SY = new Float32Array(n), SZ = new Float32Array(n);
    for (let k = 0; k < n; k++) { const xx = Math.max(k * DS, 30), sy = sigY(c, xx) + 15, sz = sigZ(c, xx) + 5; SY[k] = sy; SZ[k] = sz;
      const u = Math.max(1, U[k]), mix = Math.max(blh, He[k] + 50);
      const g = Q / (Math.PI * u * sy * sz) * Math.exp(-(He[k] ** 2) / (2 * sz * sz)), w = Q / (Math.sqrt(2 * Math.PI) * u * sy * mix);
      const f = clamp((sz / mix - .8) / .8, 0, 1); C0[k] = g * (1 - f) + Math.max(g, w) * f; }
    return {src, suelo, c, u10, us, blh, blhOk, dia, F, dhF, penetra, tope, L, n, E, N, DX, DY, TT, U, HH, Z, He, GR, C0, SY, SZ, mx, my, ll, frp,
      t0:H.time[i] * 1e3, dir10:(Math.atan2(-vientoEn(P, suelo + 10).u, -vientoEn(P, suelo + 10).v) / rad + 360) % 360, P};
  }
  // zonas de PM2.5 en el suelo: un polígono por tramo donde el eje supera el nivel
  function zonas(M){
    const feats = [], alcance = {};
    NIV.forEach((L, li) => {
      let tramo = null; const cerrar = () => { if (tramo && tramo.length > 1) {
          const izq = tramo.map(p => p[0]), der = tramo.map(p => p[1]).reverse(), ring = [...izq, ...der, izq[0]];
          feats.push({type:"Feature", properties:{n:li, col:L.col}, geometry:{type:"Polygon", coordinates:[ring]}}); } tramo = null; };
      for (let k = 0; k < M.n; k++) {
        const c = k * DS < 150 ? 0 : M.C0[k];
        if (c > L.c) { const y = M.SY[k] * Math.sqrt(2 * Math.log(c / L.c)), px = -M.DY[k], py = M.DX[k];
          const a = [M.src.lon + (M.E[k] + px * y) * M.mx, M.src.lat + (M.N[k] + py * y) * M.my], b = [M.src.lon + (M.E[k] - px * y) * M.mx, M.src.lat + (M.N[k] - py * y) * M.my];
          (tramo ||= []).push([a, b]); alcance[li] = k * DS; }
        else cerrar(); }
      cerrar(); });
    return {fc:{type:"FeatureCollection", features:feats}, alcance};
  }

  // ---------- partículas en WebGL ----------
  const VS = `precision highp float;
uniform mat4 u_m; uniform vec2 u_vp; uniform float u_max; uniform vec3 u_cam;
attribute vec3 a_p; attribute float a_r; attribute vec4 a_c;
varying vec4 v_c;
float px(vec4 c0, vec3 d){ vec4 c1 = u_m * vec4(a_p + d, 1.0); vec2 s = c1.xy / c1.w - c0.xy / c0.w; return length(s * u_vp * 0.5); }
void main(){
  vec4 c = u_m * vec4(a_p, 1.0); v_c = a_c;
  // profundidad de la cara de la bola que mira a la cámara: el borde no se corta en seco contra el relieve
  vec4 f = u_m * vec4(a_p + normalize(u_cam - a_p) * a_r * 0.9, 1.0);
  gl_Position = vec4(c.xy, f.z / f.w * c.w, c.w);
  float s = max(px(c, vec3(a_r, 0.0, 0.0)), max(px(c, vec3(0.0, a_r, 0.0)), px(c, vec3(0.0, 0.0, a_r))));
  gl_PointSize = c.w > 0.0 ? clamp(2.0 * s, 1.0, u_max) : 0.0;
}`;
  const FS = `precision mediump float;
varying vec4 v_c;
void main(){
  vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
  float a = v_c.a * exp(-3.2 * d) * (1.0 - d) * 1.6;
  gl_FragColor = vec4(v_c.rgb * a, a);
}`;
  function capaGL(id, S){
    let prog, buf, loc, maxPt = 256;
    return {id, type:"custom", renderingMode:"3d",
      onAdd(map, gl){
        const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
        prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
        loc = {p:gl.getAttribLocation(prog, "a_p"), r:gl.getAttribLocation(prog, "a_r"), c:gl.getAttribLocation(prog, "a_c"), m:gl.getUniformLocation(prog, "u_m"), vp:gl.getUniformLocation(prog, "u_vp"), mx:gl.getUniformLocation(prog, "u_max"), cam:gl.getUniformLocation(prog, "u_cam")};
        buf = gl.createBuffer(); maxPt = Math.min(1024, gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] || 256);
      },
      render(gl, o){
        const D = S.datos(); if (!D || !D.cnt) return;
        // matriz relativa al origen (en doble precisión) para no perder detalle con float32
        const M = o?.defaultProjectionData?.mainMatrix || o?.modelViewProjectionMatrix || o, O = D.origen, R = new Float32Array(16);
        for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) R[c * 4 + r] = M[c * 4 + r];
        for (let r = 0; r < 4; r++) R[12 + r] = M[r] * O[0] + M[4 + r] * O[1] + M[8 + r] * O[2] + M[12 + r];
        gl.useProgram(prog); gl.uniformMatrix4fv(loc.m, false, R); gl.uniform2f(loc.vp, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.uniform1f(loc.mx, maxPt);
        const cam = S.camara?.(); gl.uniform3f(loc.cam, cam ? cam[0] - O[0] : 0, cam ? cam[1] - O[1] : 0, cam ? cam[2] - O[2] : 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, D.arr.subarray(0, D.cnt * 8), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(loc.p); gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(loc.r); gl.vertexAttribPointer(loc.r, 1, gl.FLOAT, false, 32, 12);
        gl.enableVertexAttribArray(loc.c); gl.vertexAttribPointer(loc.c, 4, gl.FLOAT, false, 32, 16);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.drawArrays(gl.POINTS, 0, D.cnt);
        gl.depthMask(true); gl.disableVertexAttribArray(loc.p); gl.disableVertexAttribArray(loc.r); gl.disableVertexAttribArray(loc.c);
      },
      onRemove(map, gl){ try { gl.deleteBuffer(buf); gl.deleteProgram(prog); } catch (e) {} }};
  }
  // números aleatorios normales (Box-Muller)
  const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };

  // ---------- panel ----------
  const CSS = `
.h3p{position:absolute;z-index:4;right:52px;top:10px;width:min(350px,calc(100% - 70px));max-height:calc(100% - 50px);overflow:auto;background:#1b1512ee;color:#fff;border-radius:12px;box-shadow:0 4px 18px #0006;font:13px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:8px 10px;backdrop-filter:blur(6px)}
.h3p button,.h3p select{font:600 12.5px inherit;border-radius:8px;border:1px solid #ffffff40;background:#ffffff14;color:#fff;padding:5px 9px;cursor:pointer}
.h3p select{max-width:100%;padding:5px 6px}.h3p select option{color:#111;background:#fff}
.h3p button.on{background:#ffb27a;color:#3b1600;border-color:#ffb27a}
.h3h{display:flex;align-items:center;gap:8px}.h3h b{font-size:14px;margin-right:auto}.h3h button{padding:2px 8px}
.h3row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:7px}.h3row label{color:#e9d9cc;font-size:12px}
.h3row .h3hora{font:700 17px ui-monospace,SFMono-Regular,Menlo,monospace;color:#ffb27a;min-width:96px}
.h3sl{width:100%;margin:6px 0 0;accent-color:#ff8a3d}
.h3st{margin-top:7px;color:#f0e4da;line-height:1.45;font-size:12.5px}.h3st b{color:#fff}
.h3ley{margin-top:6px;display:grid;gap:3px;font-size:12px}.h3ley div{display:flex;gap:7px;align-items:center}.h3ley i{flex:0 0 16px;height:12px;border-radius:3px;opacity:.85}
.h3ley span{flex:1}.h3ley small{color:#d9c6b8}
.h3nota{margin-top:7px;color:#cdb9aa;font-size:11.5px;line-height:1.35}.h3nota a{color:#ffc8a0}
.h3err{color:#ffb4a8}
.h3p.min .h3body{display:none}.h3p.min .h3h .h3i{display:block}
@media (max-width:600px){.h3h .tx{display:none}}
.h3elegir{position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:5;background:#c8102e;color:#fff;border-radius:20px;padding:7px 14px;font:600 13px system-ui,sans-serif;box-shadow:0 2px 10px #0005;pointer-events:none}
.h3fuego{font-size:22px;line-height:1;filter:drop-shadow(0 0 6px #ff6a00) drop-shadow(0 0 2px #fff);cursor:default}
.h3h .h3i{display:none;flex:1;min-width:0;color:#ffc8a0;font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:600px){.h3p{left:8px;right:8px;top:auto;bottom:8px;width:auto;max-height:46%;font-size:12px;padding:6px 8px}
  .h3h b{margin-right:0}.h3h .h3i{display:block}.h3p .h3nota{display:none}.h3p.det .h3nota{display:block}
  .h3row{margin-top:5px;gap:5px}.h3row label{display:none}.h3row .h3hora{font-size:14px;min-width:0}.h3row select{flex:1;min-width:0}
  .h3p button,.h3p select{padding:5px 7px;font-size:12px}.h3p .h3ley{font-size:11.5px}
  .h3p:not(.det) .h3st .h3x2{display:none}}`;
  let cssOk = false;

  function attach(m, host, opt = {}){
    if (!cssOk) { const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st); cssOk = true; }
    const movil = matchMedia("(max-width:600px), (pointer:coarse)").matches;
    const NP = movil ? 1100 : 2600;
    let on = false, M = null, src = null, tam = null, horaSel = null, J = null, raf = 0, last = 0, play = true, elegir = false, mk = null, verZona = true, calcN = 0;
    const box = document.createElement("div"); box.className = "h3p"; box.hidden = true;
    box.innerHTML = `<div class="h3h"><b>💨 Humo<span class="tx"> del incendio</span></b><span class="h3i"></span><button type="button" class="h3det" title="Cómo se calcula" hidden>ℹ️</button><button type="button" class="h3min" title="Minimizar">▾</button><button type="button" class="h3x" title="Quitar el humo">✕</button></div>
<div class="h3body">
<div class="h3row"><label for="h3src">Incendio</label><select id="h3src" class="h3src"></select><button type="button" class="h3pick" title="Tocar el mapa para poner el incendio en otro punto">📍 Otro punto</button></div>
<div class="h3row"><label for="h3tam">Tamaño</label><select id="h3tam" class="h3tam">${TAM.map(t => `<option value="${t.k}">${esc(t.n)}</option>`).join("")}</select></div>
<div class="h3row"><span class="h3hora">—</span><button type="button" class="h3now">Ahora</button><button type="button" class="h3play on" title="Pausar o seguir la animación">⏸ Pausa</button><button type="button" class="h3zona on" title="Zona donde el humo llega al suelo (PM2.5 estimado)">🟧 Zona en el suelo</button></div>
<input type="range" class="h3sl" min="0" max="24" step="1" value="0" aria-label="Hora del pronóstico">
<div class="h3st">Cargando el viento…</div>
<div class="h3ley"></div>
<div class="h3nota">⚠️ <b>Orientativo.</b> Modelo gaussiano sencillo con el viento pronosticado (Open-Meteo) y la potencia del fuego; no es un modelo de dispersión como HYSPLIT y no ve el humo real. Úselo para saber hacia dónde y a qué altura va el humo, no para decidir solo con él. La animación va acelerada.</div>
</div>`;
    host.appendChild(box);
    const aviso = document.createElement("div"); aviso.className = "h3elegir"; aviso.hidden = true; aviso.textContent = "Toque el mapa donde está el incendio"; host.appendChild(aviso);
    const $ = s => box.querySelector(s);
    const S = {datos:() => D, camara:() => { try { const p = m.getFreeCameraOptions().position; return [p.x, p.y, p.z]; } catch (e) { return null; } }}; let D = null, parts = null;

    function fuentes(){
      const L = (opt.fuentes?.() || []).filter(f => isFinite(f.lat) && isFinite(f.lon)).map(f => ({...f, tipo:"ev"}));
      // focos de calor de las últimas 24 h dentro de lo que muestra el mapa (si la página tiene firms.js cargado)
      if (window.FocosFirms && FOC) { const b = m.getBounds(), desde = Date.now() - 24 * 36e5;
        const vis = FOC.filter(p => p.ms > desde && b.contains([p.lon, p.lat])).sort((a, b2) => (b2.frp || 0) - (a.frp || 0)).slice(0, 8);
        vis.forEach(p => L.push({lat:p.lat, lon:p.lon, frp:p.frp, tipo:"foco", n:`Foco de calor ${FocosFirms.fmt(p.ms)} (${(p.frp || 0).toFixed(0)} MW)`})); }
      return L;
    }
    let FOC = null;
    const cargarFocos = () => { if (!window.FocosFirms || FOC) return; FocosFirms.load(true).then(j => { FOC = j?.f || []; llenarFuentes(); }).catch(() => {}); };
    function llenarFuentes(){
      const L = fuentes(), sel = $(".h3src"), propio = src && src.tipo === "punto" ? [src] : [];
      const todos = [...L, ...propio]; sel._L = todos;
      sel.innerHTML = todos.length ? todos.map((f, i) => `<option value="${i}">${esc(f.tipo === "ev" ? "🔥 " + f.n : f.tipo === "foco" ? "🛰️ " + f.n : "📍 " + f.n)}</option>`).join("")
        : `<option value="">Centro del mapa (toque 📍 para elegir)</option>`;
      if (src) { const i = todos.findIndex(f => Math.abs(f.lat - src.lat) < 1e-6 && Math.abs(f.lon - src.lon) < 1e-6); if (i >= 0) sel.value = String(i); }
    }
    function elegirFuente(f){
      src = f; tam = f.frp ? null : tamDeHa(f.ha) || tam || "med";
      sincronizarTam(); calcular();
    }
    function sincronizarTam(){
      const sel = $(".h3tam"); const fo = sel.querySelector('option[value="firms"]');
      if (src?.frp) { if (!fo) sel.insertAdjacentHTML("afterbegin", `<option value="firms">Según el satélite (${src.frp.toFixed(0)} MW)</option>`); else fo.textContent = `Según el satélite (${src.frp.toFixed(0)} MW)`; }
      else if (fo) fo.remove();
      sel.value = tam || (src?.frp ? "firms" : "med");
    }
    const frpSel = () => $(".h3tam").value === "firms" && src?.frp ? Math.max(src.frp, 2) : (TAM.find(t => t.k === $(".h3tam").value) || TAM[1]).frp;

    async function calcular(){
      if (!on) return;
      if (!src) { const c = m.getCenter(); src = {lat:c.lat, lon:c.lng, n:"Centro del mapa", tipo:"punto"}; llenarFuentes(); }
      const id = ++calcN; $(".h3st").textContent = "Calculando con el viento pronosticado…";
      marcador();
      try {
        J = await clima(src.lat, src.lon); if (id !== calcN) return;
        const T = J.hourly.time.map(s => s * 1e3), ahora = Date.now(), i0 = Math.max(0, T.findIndex(t => t > ahora - 36e5));
        const sl = $(".h3sl"); sl.max = String(Math.min(24, T.length - 1 - i0)); if (horaSel == null) horaSel = 0; sl.value = String(horaSel);
        const i = Math.min(T.length - 1, i0 + horaSel);
        M = await modelo(src, J, i, frpSel()); if (id !== calcN) return;
        M.DS = DS; const Z = zonas(M); M.zonas = Z;
        textos(); dibujarZona(); iniciar();
      } catch (e) { if (id === calcN) $(".h3st").innerHTML = `<span class="h3err">No se pudo calcular el humo: ${esc(e.message)}</span>`; }
    }
    function textos(){
      const hh = new Date(M.t0 - 5 * 36e5), d = hh.toISOString().slice(0, 13).replace("T", " ");
      const hoy = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
      $(".h3hora").textContent = (d.slice(0, 10) === hoy ? "Hoy " : d.slice(8, 10) + "/" + d.slice(5, 7) + " ") + d.slice(11, 13) + ":00";
      const haciaAz = (Math.atan2(M.DX[Math.min(M.n - 1, 40)], M.DY[Math.min(M.n - 1, 40)]) / rad + 360) % 360;
      const top = Math.round(M.HH[M.n - 1] / 10) * 10, ac = M.zonas.alcance;
      const lejos = Object.keys(ac).length ? km(Math.max(...Object.values(ac))) : null;
      $(".h3st").innerHTML = `Viento del <b>${rumbo(M.dir10)}</b> a <b>${M.u10.toFixed(1)} m/s</b> (${Math.round(M.u10 * 3.6)} km/h) → el humo va hacia el <b>${rumbo(haciaAz)}</b>.<br>
Columna hasta unos <b>${top.toLocaleString("es-CO")} m</b> sobre el fuego${M.penetra ? " (llega al tope de la capa de mezcla)" : ""}.
<span class="h3x2">Aire ${CLASE_N[M.c]} (clase ${CLASES[M.c]}), capa de mezcla ${M.blhOk ? "" : "≈ "}${Math.round(M.blh).toLocaleString("es-CO")} m${M.dia ? "" : ", de noche"}. En ${km(M.L)} el humo tarda ${Math.round(M.TT[M.n - 1] / 60)} min.</span><br>
${lejos ? `Humo dañino en el suelo hasta <b>${lejos}</b> del fuego.` : "Con este viento el humo no baja al suelo en niveles dañinos (PM2.5 menos de 38 µg/m³)."}`;
      $(".h3i").textContent = `→ ${rumbo(haciaAz)} · ${Math.round(M.u10 * 3.6)} km/h · ${top.toLocaleString("es-CO")} m`;
      $(".h3ley").innerHTML = NIV.map((L, i) => ac[i] == null ? "" : `<div><i style="background:${L.col}"></i><span>${esc(L.n)} <small>${L.r}</small></span><small>hasta ${km(ac[i])}</small></div>`).join("");
    }
    function marcador(){
      if (!src) return; if (!mk) { const d = document.createElement("div"); d.className = "h3fuego"; d.textContent = "🔥"; mk = new maplibregl.Marker({element:d}); }
      mk.setLngLat([src.lon, src.lat]).addTo(m);
      // el relieve llega después: volver a ponerlo sobre el suelo
      const re = () => mk?.setLngLat(mk.getLngLat()); m.once("idle", re); setTimeout(re, 3000); setTimeout(re, 8000);
    }

    // ----- capas -----
    const ZID = "humo-zona", PID = "humo-part";
    function capas(){
      try { if (!m.getStyle()) return false; } catch (e) { return false; }
      if (!m.getSource(ZID)) m.addSource(ZID, {type:"geojson", data:M?.zonas?.fc || {type:"FeatureCollection", features:[]}});
      const antes = m.getLayer("edif") ? "edif" : undefined;
      if (!m.getLayer(ZID)) m.addLayer({id:ZID, type:"fill", source:ZID, paint:{"fill-color":["get", "col"], "fill-opacity":.28}}, antes);
      if (!m.getLayer(ZID + "-l")) m.addLayer({id:ZID + "-l", type:"line", source:ZID, paint:{"line-color":["get", "col"], "line-width":1.6, "line-opacity":.9}}, antes);
      if (!m.getLayer(PID)) m.addLayer(capaGL(PID, S));
      return true;
    }
    function quitar(){ for (const id of [PID, ZID + "-l", ZID]) if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(ZID)) m.removeSource(ZID); mk?.remove(); }
    function dibujarZona(){ if (!capas()) return; m.getSource(ZID).setData(verZona && M ? M.zonas.fc : {type:"FeatureCollection", features:[]}); }

    // ----- partículas -----
    function iniciar(){
      const O = maplibregl.MercatorCoordinate.fromLngLat([M.src.lon, M.src.lat], 0), mpm = O.meterInMercatorCoordinateUnits();
      // la vista exagera el relieve: el humo también, para que quede sobre las mismas montañas
      const ex = m.getTerrain?.()?.exaggeration ?? 1;
      D = {arr:new Float32Array(NP * 8), cnt:0, origen:[O.x, O.y, 0], mpm, ex};
      parts = Array.from({length:NP}, () => nueva(Math.random()));
      // aceleración: el recorrido entero en ~22 s
      M.warp = Math.max(30, M.TT[M.n - 1] / 22);
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(paso); }
    }
    // s: distancia a lo largo de la columna (m); ny, nz: posición dentro de la abertura gaussiana; ph: fase del remolino
    const nueva = f => ({s:(f || 0) * M.L, ny:gauss(), nz:gauss(), ph:Math.random() * 6.28, k:.6 + Math.random() * .8, b:Math.random()});
    function paso(now){
      raf = 0; if (!on || !M || !D) return;
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (play) for (const p of parts) { const k = Math.min(M.n - 1, Math.floor(p.s / DS)); p.s += M.U[k] * dt * M.warp * (.85 + .3 * p.k * .5); p.ph += dt * .6;
        if (p.s >= M.L) Object.assign(p, nueva(0), {s:Math.random() * 40}); }
      llenar(now); m.triggerRepaint();
      if (!document.hidden && host.isConnected && host.offsetParent !== null) raf = requestAnimationFrame(paso);
      else setTimeout(() => { if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(paso); } }, 600);
    }
    function llenar(now){
      const A = D.arr, mpm = D.mpm, ex = D.ex; let c = 0;
      for (const p of parts) {
        const fk = p.s / DS, k = Math.min(M.n - 2, Math.floor(fk)), f = fk - k, a = 1 - f;
        const E = M.E[k] * a + M.E[k + 1] * f, N = M.N[k] * a + M.N[k + 1] * f, dx = M.DX[k], dy = M.DY[k];
        const sy = M.SY[k] * a + M.SY[k + 1] * f, sz = M.SZ[k] * a + M.SZ[k + 1] * f, zc = M.Z[k] * a + M.Z[k + 1] * f, g = M.GR[k] * a + M.GR[k + 1] * f;
        const r = clamp(.6 * Math.sqrt(sy * Math.min(sz, M.blh)) + 18, 14, 700) * (.7 + .6 * p.b);
        // remolinos: la posición dentro de la abertura cambia despacio
        const wy = p.ny + .25 * Math.sin(p.ph + p.s / 400), wz = p.nz + .25 * Math.cos(p.ph * 1.3 + p.s / 500);
        const y = wy * sy; let z = zc - g + wz * Math.min(sz, M.blh);
        const tope = Math.max(M.blh, zc - g + 60);
        if (z < 4) z = 8 - z; if (z > tope) z = 2 * tope - z; z = Math.max(z, 4 + .5 * r);
        const e = E - dy * y, n = N + dx * y, alt = (g + z) * ex;
        // tamaño y color: oscuro y denso junto al fuego, claro y ralo lejos
        const t = p.s / M.L, cerca = Math.exp(-p.s / 600);
        let al = (.36 * (1 - t) ** 1.5 + .03) * Math.min(1, p.s / 60 + .25);
        al *= clamp(260 / r, .18, 1) ** .5;
        al = Math.min(.55, al * clamp(4e4 / (sy * Math.min(sz, M.blh)), 1, 4) ** .5);   // columna angosta (noche, aire estable): más densa
        const gris = .32 + .5 * Math.min(1, t * 2.2) + .08 * p.b;
        let R = gris * 1.04, G = gris * .98, B = gris * .92;
        if (cerca > .55 && z < 120) { const q = (cerca - .55) / .45; R = R * (1 - q) + 1 * q; G = G * (1 - q) + .45 * q; B = B * (1 - q) + .1 * q; al = Math.max(al, .5 * q); }
        A[c++] = e * mpm; A[c++] = -n * mpm; A[c++] = alt * mpm; A[c++] = r * mpm;
        A[c++] = R; A[c++] = G; A[c++] = B; A[c++] = al; }
      D.cnt = c / 8;
    }

    // ----- controles -----
    $(".h3x").onclick = () => toggle(false);
    $(".h3min").onclick = () => { box.classList.toggle("min"); $(".h3min").textContent = box.classList.contains("min") ? "▸" : "▾"; };
    $(".h3det").onclick = () => box.classList.toggle("det");
    $(".h3det").hidden = !matchMedia("(max-width:600px)").matches;
    $(".h3src").onchange = e => { const f = e.target._L?.[+e.target.value]; if (f) { tam = null; src = null; elegirFuente(f); } };
    $(".h3tam").onchange = e => { tam = e.target.value === "firms" ? null : e.target.value; calcular(); };
    $(".h3sl").oninput = e => { horaSel = +e.target.value; calcular(); };
    $(".h3now").onclick = () => { horaSel = 0; calcular(); };
    $(".h3play").onclick = e => { play = !play; e.currentTarget.classList.toggle("on", play); e.currentTarget.textContent = play ? "⏸ Pausa" : "▶ Seguir"; };
    $(".h3zona").onclick = e => { verZona = !verZona; e.currentTarget.classList.toggle("on", verZona); dibujarZona(); };
    $(".h3pick").onclick = () => { elegir = !elegir; aviso.hidden = !elegir; $(".h3pick").classList.toggle("on", elegir); m.getCanvas().style.cursor = elegir ? "crosshair" : ""; };
    m.on("click", e => { if (!on || !elegir) return; elegir = false; aviso.hidden = true; $(".h3pick").classList.remove("on"); m.getCanvas().style.cursor = "";
      src = {lat:e.lngLat.lat, lon:e.lngLat.lng, n:`Punto ${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`, tipo:"punto"}; tam ||= "med";
      llenarFuentes(); sincronizarTam(); calcular(); });
    // un estilo nuevo (cambio de mapa base) borra las capas
    m.on("styledata", () => { if (on && M && !m.getLayer(PID)) setTimeout(dibujarZona, 0); });
    let mvT = 0; m.on("moveend", () => { if (!on) return; clearTimeout(mvT); mvT = setTimeout(llenarFuentes, 300); });

    function toggle(v){
      on = v ?? !on; box.hidden = !on; host.classList.toggle("humo-on", on); opt.onToggle?.(on);
      if (on) { cargarFocos(); llenarFuentes(); const L = $(".h3src")._L || [];
        if (!src && L.length) { src = L[0]; tam = src.frp ? null : tamDeHa(src.ha) || "med"; } sincronizarTam();
        if (!M || M.src !== src) calcular(); else { dibujarZona(); iniciar(); marcador(); }
        if (src && (!m.getBounds().contains([src.lon, src.lat]))) m.easeTo({center:[src.lon, src.lat], duration:900}); }
      else { cancelAnimationFrame(raf); raf = 0; elegir = false; aviso.hidden = true; try { quitar(); } catch (e) {} }
      return on;
    }
    return {toggle, get on(){ return on; }, refresh(){ if (!on) return; const antes = src; llenarFuentes();
        const L = $(".h3src")._L || []; if (antes && antes.tipo !== "punto" && !L.some(f => f.lat === antes.lat && f.lon === antes.lon)) { src = L[0] || null; tam = null; calcular(); } },
      pause(){ cancelAnimationFrame(raf); raf = 0; }, resume(){ if (on && M && !raf) { last = performance.now(); raf = requestAnimationFrame(paso); } }};
  }
  return {attach, NIV, TAM, _modelo:modelo, _zonas:zonas};
})();
if (typeof window !== "undefined") window.Humo3D = Humo3D;
