// ☀️ Luz del sol en las vistas 3D (Planificación de operativo con edif3d.js, y Análisis espacial).
// Para una fecha y hora (hora de Colombia, UTC−5) calcula dónde está el sol y lo aplica a la escena de MapLibre:
//  · luz de las edificaciones (setLight) y sombreado del relieve (hillshade) desde la dirección real del sol;
//  · sombras proyectadas por las edificaciones (largo = altura ÷ tan(elevación del sol));
//  · sombras que proyectan las montañas, calculadas con el relieve (relieve.js) en el navegador;
//  · color del cielo y de la luz según la hora (amanecer, día, atardecer, noche) y el sol dibujado en el cielo;
//  · rosa con la trayectoria del sol del día y la dirección de donde viene ahora;
//  · amanecer y atardecer, y a qué hora el sol sale y se oculta detrás de las montañas en el centro del mapa.
//  · índice UV y radiación solar (W/m²) en el centro del mapa a la hora elegida (Jack 2026-12-29): UV = pronóstico por hora de
//    Open-Meteo con las clases de la OMS; W/m² = satélite GOES-19 de NOAA (DSR, rama goes-datos, últimas 24 h, leído con
//    goes-productos.js) o, para las horas que siguen, el pronóstico de Open-Meteo. Siempre se dice cuál de los dos es.
// Posición del sol: fórmulas de SunCalc (V. Agafonkin, BSD-2), basadas en las de Astronomy Answers; error < 0,5°.
// Uso: const s = Sol3D.attach(mapLibreMap, contenedor, {edif: () => FeatureCollection | null, pos: "top" | "bottom"});
//      s.toggle(), s.refresh() cuando cambien las edificaciones, s.pause().
const Sol3D = (() => {
  const rad = Math.PI / 180, OBL = rad * 23.4397, COL = 5 * 3600e3;   // Colombia: UTC−5 todo el año
  const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const RUMBOS = ["Norte", "Nornoreste", "Noreste", "Estenoreste", "Este", "Estesureste", "Sureste", "Sursureste", "Sur", "Sursuroeste", "Suroeste", "Oestesuroeste", "Oeste", "Oestenoroeste", "Noroeste", "Nornoroeste"];
  const rumbo = az => RUMBOS[Math.round(az / 22.5) % 16];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const p2 = n => String(n).padStart(2, "0");

  // ---------- posición del sol ----------
  function sol(ms, lat, lon){
    const d = ms / 864e5 - 10957.5, M = rad * (357.5291 + .98560028 * d);
    const L = M + rad * (1.9148 * Math.sin(M) + .02 * Math.sin(2 * M) + .0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
    const dec = Math.asin(Math.sin(OBL) * Math.sin(L)), ra = Math.atan2(Math.sin(L) * Math.cos(OBL), Math.cos(L));
    const H = rad * (280.16 + 360.9856235 * d) + rad * lon - ra, f = rad * lat;
    const alt = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(f) - Math.tan(dec) * Math.cos(f));
    return {alt:alt / rad, az:((az / rad + 180) % 360 + 360) % 360};
  }
  // hora de Colombia
  const col = ms => { const d = new Date(ms - COL); return {y:d.getUTCFullYear(), m:d.getUTCMonth(), d:d.getUTCDate(), w:d.getUTCDay(), min:d.getUTCHours() * 60 + d.getUTCMinutes()}; };
  const dia0 = ms => { const c = col(ms); return Date.UTC(c.y, c.m, c.d) + COL; };   // 00:00 de ese día en Colombia
  const hhmm = ms => { const c = col(ms); return p2(Math.floor(c.min / 60)) + ":" + p2(c.min % 60); };
  const dur = min => `${Math.floor(min / 60)} h ${p2(Math.round(min % 60))} min`;

  // ---------- colores del cielo y de la luz según la elevación del sol ----------
  // [elevación, cielo, horizonte, luz, intensidad de la luz, tinte del suelo, opacidad del tinte]
  const KEYS = [
    [-14, "#050b1c", "#0e1733", "#7d8fd6", .12, "#060c22", .72],
    [-7, "#101d44", "#2c3566", "#8f98d8", .16, "#0f1638", .6],
    [-2.5, "#283c78", "#d8775a", "#e9a08a", .25, "#3a2550", .3],
    [1.5, "#5272b0", "#ff9b52", "#ffb070", .38, "#ff7b2e", .16],
    [7, "#6f9bd6", "#ffc98c", "#ffd29a", .45, "#ff9a3c", .08],
    [18, "#4f8fdc", "#cfe2f4", "#fff3dc", .5, "#ffffff", 0],
    [60, "#3f82d6", "#d9e9f7", "#ffffff", .55, "#ffffff", 0],
  ];
  const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, t) => "#" + hex(a).map((v, i) => p2(Math.round(v + (hex(b)[i] - v) * t).toString(16))).join("");
  function tono(alt){
    let i = 0; while (i < KEYS.length - 2 && alt > KEYS[i + 1][0]) i++;
    const A = KEYS[i], B = KEYS[i + 1], t = clamp((alt - A[0]) / (B[0] - A[0]), 0, 1);
    return {cielo:mix(A[1], B[1], t), horiz:mix(A[2], B[2], t), luz:mix(A[3], B[3], t), int:A[4] + (B[4] - A[4]) * t, tinte:mix(A[5], B[5], t), tOp:A[6] + (B[6] - A[6]) * t};
  }
  const barColor = alt => alt < -6 ? "#162250" : alt < 0 ? "#6a4a8c" : alt < 8 ? "#ffad5c" : "#ffe08a";

  // ---------- relieve: el mejor DEM de cada sitio (relieve.js) ----------
  const demTile = Relieve.tile;
  const tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const ty = (lat, z) => (1 - Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / Math.PI) / 2 * 2 ** z;
  const lonOf = (x, z) => x / 2 ** z * 360 - 180;
  const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / rad;
  // malla de n×n mosaicos alrededor de (lon, lat): alturas en una sola matriz de W×W
  async function malla(z, lon, lat, n){
    const cx = Math.floor(tx(lon, z)), cy = Math.floor(ty(lat, z)), r = Math.floor(n / 2), x0 = cx - r, y0 = cy - r, W = n * 256;
    const ts = await Promise.all(Array.from({length:n * n}, (_, k) => demTile(z, x0 + k % n, y0 + Math.floor(k / n))));
    const h = new Float32Array(W * W);
    ts.forEach((t, k) => { if (!t) return; const ox = (k % n) * 256, oy = Math.floor(k / n) * 256;
      for (let j = 0; j < 256; j++) h.set(t.subarray(j * 256, j * 256 + 256), (oy + j) * W + ox); });
    const pm = 40075016.686 * Math.cos(lat * rad) / (256 * 2 ** z);   // metros por celda
    return {z, x0, y0, n, W, h, pm, key:`${z}/${x0}/${y0}/${n}`};
  }
  function altura(g, lon, lat){   // bilineal
    const x = (tx(lon, g.z) - g.x0) * 256 - .5, y = (ty(lat, g.z) - g.y0) * 256 - .5;
    if (x < 0 || y < 0 || x >= g.W - 1 || y >= g.W - 1) return null;
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, W = g.W, h = g.h;
    return (h[j * W + i] * (1 - fx) + h[j * W + i + 1] * fx) * (1 - fy) + (h[(j + 1) * W + i] * (1 - fx) + h[(j + 1) * W + i + 1] * fx) * fy;
  }
  // sombras del relieve: barrido en la dirección del sol (cada celda recibe la "altura de sombra" de la celda anterior
  // hacia el sol, menos lo que baja el rayo en ese paso). Devuelve un lienzo RGBA para una capa de imagen.
  function sombraRelieve(g, s, cv){
    const W = g.W, h = g.h, S = new Float32Array(W * W), tA = Math.tan(Math.max(s.alt, .3) * rad);
    const ux = Math.sin(s.az * rad), uy = -Math.cos(s.az * rad);   // hacia el sol, en la malla (y crece hacia el sur)
    cv.width = cv.height = W; const ctx = cv.getContext("2d"), img = ctx.createImageData(W, W), px = img.data;
    const porX = Math.abs(ux) >= Math.abs(uy), sp = porX ? Math.sign(ux) || 1 : Math.sign(uy) || 1, q = porX ? uy / Math.abs(ux) : ux / Math.abs(uy);
    const baja = g.pm * Math.hypot(1, q) * tA, A = 150, borde = Math.max(2, g.pm * .3);
    for (let a = 0; a < W; a++) {
      const i = sp > 0 ? W - 1 - a : a, up = i + sp;   // de la orilla del lado del sol hacia la otra
      for (let b = 0; b < W; b++) {
        const k = porX ? b * W + i : i * W + b, hh = h[k];
        let su = -1e9;
        if (up >= 0 && up < W) { const f = b + q; if (f >= 0 && f <= W - 1) { const f0 = Math.floor(f), t = f - f0, f1 = Math.min(f0 + 1, W - 1);
          su = porX ? S[f0 * W + up] * (1 - t) + S[f1 * W + up] * t : S[up * W + f0] * (1 - t) + S[up * W + f1] * t; } }
        su -= baja; S[k] = su > hh ? su : hh;
        if (su > hh) { const o = 4 * k; px[o] = 14; px[o + 1] = 20; px[o + 2] = 46; px[o + 3] = A * Math.min(1, (su - hh) / borde); }
      }
    }
    ctx.putImageData(img, 0, 0); return cv;
  }
  // horizonte desde un punto: ángulo de las montañas en cada dirección (cada 2°), hasta 60 km
  function horizonte(g, lon, lat, h0){
    const out = new Float32Array(180), kx = 111320 * Math.cos(lat * rad);
    for (let k = 0; k < 180; k++) { const a = k * 2 * rad, sx = Math.sin(a), sy = Math.cos(a); let mx = -90;
      for (let d = 250; d <= 60000; d += d < 5000 ? 250 : 500) { const hh = altura(g, lon + sx * d / kx, lat + sy * d / 111320); if (hh == null) break;
        const an = Math.atan2(hh - h0 - d * d / 14.6e6, d) / rad; if (an > mx) mx = an; }   // curvatura de la Tierra con refracción (k ≈ 0,13)
      out[k] = mx; }
    return out;
  }
  // the same, in one direction only, from where the 3D camera is (its height above the sea): seen from up there the sun
  // stays above the mountains longer than from the ground (Jack 2026-12-17: "the sun disappears before it reaches the horizon")
  function rayo(g, lon, lat, h0, az, ex = 1){
    const kx = 111320 * Math.cos(lat * rad), a = az * rad, sx = Math.sin(a), sy = Math.cos(a); let mx = -90;
    for (let d = 200; d <= 60000; d += d < 4000 ? 200 : d < 15000 ? 500 : 1000) { const hh = altura(g, lon + sx * d / kx, lat + sy * d / 111320); if (hh == null) break;
      const an = Math.atan2(hh * ex - h0 - d * d / 14.6e6, d) / rad; if (an > mx) mx = an; }
    return mx;
  }
  const horiz = (H, az) => { if (!H) return 0; const f = ((az % 360) + 360) % 360 / 2, i = Math.floor(f) % 180, t = f - Math.floor(f); return H[i] * (1 - t) + H[(i + 1) % 180] * t; };

  // ---------- sombras de las edificaciones ----------
  function casco(P){   // envolvente convexa (cadena monótona)
    P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], P[i]) <= 0) hi.pop(); hi.push(p); }
    hi.pop(); lo.pop(); const r = lo.concat(hi); r.push(r[0]); return r;
  }
  function sombrasEdif(FC, s){
    const feats = []; if (!FC?.features?.length || s.alt < 1) return {type:"FeatureCollection", features:feats};
    const t = 1 / Math.tan(s.alt * rad), ex = -Math.sin(s.az * rad), ny = -Math.cos(s.az * rad);
    let lat0 = 0; for (const f of FC.features.slice(0, 50)) lat0 += f.geometry.coordinates[0][0][1]; lat0 /= Math.min(50, FC.features.length);
    const kx = 1 / (111320 * Math.cos(lat0 * rad)), ky = 1 / 111320;
    for (const f of FC.features) { const h = +f.properties.h || 0; if (h <= 0) continue;
      const L = Math.min(h * t, 350), dx = ex * L * kx, dy = ny * L * ky, r = f.geometry.coordinates[0], P = [];
      for (let i = 0; i < r.length - 1; i++) { P.push([r[i][0], r[i][1]], [r[i][0] + dx, r[i][1] + dy]); }
      if (P.length >= 6) feats.push({type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[casco(P)]}}); }
    return {type:"FeatureCollection", features:feats};
  }

  // ---------- índice UV y W/m² ----------
  const UVC = [[11, "#6b49c8", "extremo", "#fff"], [8, "#d8001d", "muy alto", "#fff"], [6, "#f85900", "alto", "#fff"], [3, "#f7e400", "moderado", "#222"], [0, "#289500", "bajo", "#fff"]];   // OMS
  const uvClase = v => UVC.find(c => Math.round(v) >= c[0]);
  const PRON = new Map();   // celda de 0,1° -> {at, p: promesa, d: {hora UTC en ms: [uv, w]}}
  function pronostico(lat, lon){
    const la = lat.toFixed(1), lo = lon.toFixed(1), k = la + "/" + lo, v = PRON.get(k);
    if (v && Date.now() - v.at < (v.mal ? 2 : 55) * 6e4) return v;
    const n = {at:Date.now(), d:v?.d || null};
    n.p = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=uv_index,shortwave_radiation_instant&past_days=1&forecast_days=7&timeformat=unixtime&timezone=GMT`)
      .then(r => r.json()).then(j => { const h = j.hourly; if (!h?.time) throw new Error(j.reason || "sin pronóstico");
        n.d = Object.fromEntries(h.time.map((s, i) => [s * 1000, [h.uv_index[i], h.shortwave_radiation_instant[i]]])); })
      .catch(e => { n.mal = true; console.warn("sol3d pronóstico", e); });
    PRON.set(k, n); return n;
  }
  // el satélite: goes-productos.js se carga solo cuando se usa (la Planificación no lo trae)
  let GO = null, goAt = 0, goP = null;
  function goes(){
    if (goP && Date.now() - goAt < 5 * 6e4) return goP;
    goAt = Date.now();
    return goP = (async () => {
      if (!window.GoesProd) await new Promise((ok, mal) => { const s = document.createElement("script"); s.src = "goes-productos.js?v=15"; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
      const n = await GoesProd.loadIndex(GoesProd.LIVE, true); if (GO) n.cache = GO.cache; GO = n;
    })().catch(e => { console.warn("sol3d satélite", e); });
  }
  // la imagen de NOAA de ese momento: la última antes de la hora elegida, de hasta 20 minutos antes (45 si es la más nueva:
  // NOAA la publica con retraso). El panel dice de qué hora es.
  const cuadro = ms => { const fs = (GO?.frames || []).filter(f => f.p.includes("dsr")), b = fs.filter(f => f.ms <= ms).at(-1);
    return b && ms - b.ms <= (b === fs.at(-1) ? 45 : 20) * 6e4 ? b : null; };

  // ---------- la vista ----------
  const CSS = `
.s3p{position:absolute;left:50%;transform:translateX(-50%);z-index:4;width:min(600px,calc(100% - 20px));background:#0d1a33ee;color:#fff;border-radius:12px;box-shadow:0 4px 18px #0006;font:13px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:8px 10px;backdrop-filter:blur(6px)}
.s3p.bottom{bottom:28px}.s3p.top{top:58px}
@media (min-width:1001px){.s3p.bottom{left:auto;right:10px;transform:none;width:min(560px,calc(100% - 380px))}}
.s3p button{font:600 12.5px inherit;border-radius:8px;border:1px solid #ffffff40;background:#ffffff14;color:#fff;padding:5px 9px;cursor:pointer;white-space:nowrap}
.s3p button.on{background:#ffd27a!important;color:#3b2500!important;border-color:#ffd27a!important}.s3p button:disabled{opacity:.4;cursor:default}
.s3h{display:flex;align-items:center;gap:8px}.s3h b{font-size:14px}.s3h .s3i{flex:1;min-width:0;color:#ffe3a8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.s3h .s3min{padding:2px 8px}
.s3row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:7px}
.s3row .s3hora{font:700 20px ui-monospace,SFMono-Regular,Menlo,monospace;min-width:62px;text-align:center;color:#ffd27a}
.s3row .s3f{position:relative}.s3row input[type=date]{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
.s3sl{position:relative;margin-top:8px;height:30px}
.s3sl .s3bar{position:absolute;left:0;right:0;top:9px;height:12px;border-radius:6px}
.s3sl input{position:absolute;inset:0;width:100%;margin:0;background:transparent;-webkit-appearance:none;appearance:none;cursor:pointer}
.s3sl input::-webkit-slider-runnable-track{height:30px;background:transparent}
.s3sl input::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;margin-top:3px;border-radius:50%;background:radial-gradient(circle,#fff6c8 0,#ffd24a 55%,#ff9d1e 100%);box-shadow:0 0 0 3px #fff,0 0 14px 4px #ffcc55aa}
.s3sl input::-moz-range-track{height:30px;background:transparent}
.s3sl input::-moz-range-thumb{width:24px;height:24px;border-radius:50%;border:0;background:radial-gradient(circle,#fff6c8 0,#ffd24a 55%,#ff9d1e 100%);box-shadow:0 0 0 3px #fff,0 0 14px 4px #ffcc55aa}
.s3marks{display:flex;justify-content:space-between;color:#b9c3dc;font-size:10.5px;margin-top:1px}
.s3st{margin-top:6px;color:#dfe6f5;line-height:1.45;font-size:12.5px}.s3st b{color:#fff}
.s3rad{display:flex;gap:6px 12px;flex-wrap:wrap;align-items:center;margin-top:6px;font-size:12.5px;color:#dfe6f5}.s3rad b{color:#fff}.s3rad small{color:#b9c3dc;font-size:11px}
.s3rad .uv{border-radius:6px;padding:1px 7px;font-weight:700}
.s3p.min .s3body{display:none}
.s3c{position:absolute;right:10px;z-index:3;width:92px;height:92px;pointer-events:none;filter:drop-shadow(0 2px 6px #0005)}
.s3c.bottom{top:118px}.s3c.top{top:118px}
.s3sun{position:absolute;z-index:1;width:150px;height:150px;margin:-75px 0 0 -75px;border-radius:50%;pointer-events:none;
  background:radial-gradient(circle,#fffef2 0,#fff3b0 9%,#ffd76acc 15%,#ffc24a55 32%,#ffb34a22 52%,transparent 70%);mix-blend-mode:screen}
.s3h .s3det{display:none;padding:2px 7px}
@media (max-width:640px){.s3p{padding:6px 8px;font-size:12px;width:calc(100% - 16px)}.s3p.bottom,.s3p.top{top:auto;bottom:8px}
  .s3p .tx,.s3row .s3hora,.s3opt{display:none}.s3h .s3det{display:inline-block}.s3h .s3i{font-size:12.5px;color:#ffd27a;font-weight:600}
  .s3p button{padding:5px 8px}.s3row{margin-top:5px;gap:5px}.s3sl{margin-top:4px}.s3st{display:none}.s3p.det .s3st{display:block}
  .s3c{width:66px;height:66px}.s3c.bottom,.s3c.top{top:auto;bottom:calc(var(--s3h, 170px) + 16px)}}
.s3body .s3opt{color:#b9c3dc;font-size:11.5px}`;
  let cssOk = false;

  function attach(m, host, opt = {}){
    if (!cssOk) { const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st); cssOk = true; }
    const pos = opt.pos || "bottom";
    let on = false, t = Date.now(), play = null, verEdif = true, verRel = true, hsOrig = null, lightOrig = null, skyOrig, grid = null, gridP = null, H = null, gH = null, Hkey = "", h0 = 0, ultimo = null;
    const box = document.createElement("div"); box.className = "s3p " + pos; box.hidden = true;
    box.innerHTML = `<div class="s3h"><b><span class="tx">☀️ Luz del sol</span></b><span class="s3i"></span><button type="button" class="s3det" title="Ver amanecer, atardecer y detalles">ℹ️</button><button type="button" class="s3min" title="Minimizar">▾</button><button type="button" class="s3x" title="Quitar la luz del sol">✕</button></div>
<div class="s3body"><div class="s3row"><button type="button" data-d="-1" title="Día anterior">◀</button><span class="s3f"><button type="button" class="s3fecha"></button><input type="date" data-fdmy="no" aria-label="Fecha"></span><button type="button" data-d="1" title="Día siguiente">▶</button>
<span class="s3hora"></span><button type="button" class="s3play" title="Ver pasar el día, del amanecer al anochecer">▶<span class="tx"> Ver el día</span></button><button type="button" class="s3now">Ahora</button></div>
<div class="s3sl"><div class="s3bar"></div><input type="range" min="0" max="1439" step="1" aria-label="Hora del día"></div><div class="s3marks"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
<div class="s3rad" aria-live="off"></div>
<div class="s3st"></div>
<div class="s3row"><button type="button" class="s3mira" title="Girar la cámara para mirar hacia el sol (contraluz, sombras hacia usted)">🎥<span class="tx"> Mirar al sol</span></button><button type="button" class="s3esp" title="Girar la cámara con el sol a la espalda (todo iluminado)">🌄<span class="tx"> Sol a la espalda</span></button>
<button type="button" class="s3be on" title="Sombras de las edificaciones">🏠<span class="tx"> Sombras</span></button><button type="button" class="s3br on" title="Sombras de las montañas">⛰️<span class="tx"> Relieve</span></button><span class="s3opt">Hora de Colombia</span></div></div>`;
    host.appendChild(box);
    const rosa = document.createElement("canvas"); rosa.className = "s3c " + pos; rosa.hidden = true; host.appendChild(rosa);
    const disco = document.createElement("div"); disco.className = "s3sun"; disco.hidden = true; host.appendChild(disco);
    const $ = s => box.querySelector(s), rng = $("input[type=range]"), fecha = $("input[type=date]"), sh = document.createElement("canvas");
    const centro = () => { const c = m.getCenter(); return {lon:c.lng, lat:c.lat}; };

    // capas: imagen de sombras del relieve, tinte, sombras de edificaciones; justo encima del sombreado (hs)
    function antesDe(){ const L = m.getStyle()?.layers || [], i = L.findIndex(l => l.id === "hs"); return i >= 0 ? L[i + 1]?.id : undefined; }
    function capas(){
      // (no se espera a isStyleLoaded(): es falso mientras cargan mosaicos, y el control debe responder igual)
      try { if (!m.getStyle() || !m.getLayer("hs")) return false; } catch (e) { return false; }
      if (!hsOrig) hsOrig = Object.fromEntries(["hillshade-exaggeration", "hillshade-shadow-color", "hillshade-highlight-color", "hillshade-illumination-direction", "hillshade-illumination-anchor"].map(k => [k, m.getPaintProperty("hs", k)]));
      if (m.getLayer("sol-edif")) return true;
      const b = antesDe(), W = [[-180, 85], [180, 85], [180, -85], [-180, -85], [-180, 85]];
      if (!m.getSource("sol-rel")) m.addSource("sol-rel", {type:"image", url:VACIO, coordinates:[[-75.3, 4.5], [-75.2, 4.5], [-75.2, 4.4], [-75.3, 4.4]]});
      m.addLayer({id:"sol-rel", type:"raster", source:"sol-rel", paint:{"raster-fade-duration":0, "raster-resampling":"linear"}}, b);
      if (!m.getSource("sol-tinte")) m.addSource("sol-tinte", {type:"geojson", data:{type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[W]}}});
      m.addLayer({id:"sol-tinte", type:"fill", source:"sol-tinte", paint:{"fill-color":"#000", "fill-opacity":0}}, b);
      if (!m.getSource("sol-edif")) m.addSource("sol-edif", {type:"geojson", data:{type:"FeatureCollection", features:[]}, tolerance:.2});
      m.addLayer({id:"sol-edif", type:"fill", source:"sol-edif", paint:{"fill-color":"#141a33", "fill-opacity":0, "fill-antialias":true}}, b);
      ultimo = null; relKey = ""; return true;
    }
    function quitarCapas(){
      for (const id of ["sol-edif", "sol-tinte", "sol-rel"]) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); }
      if (hsOrig && m.getLayer("hs")) for (const [k, v] of Object.entries(hsOrig)) m.setPaintProperty("hs", k, v);
      try { m.setLight(lightOrig || {anchor:"viewport", position:[1.15, 210, 30], color:"#ffffff", intensity:.5}); } catch (e) {}
      try { m.setSky(skyOrig || {}); } catch (e) {}
    }
    const VACIO = (() => { const c = document.createElement("canvas"); c.width = c.height = 1; return c.toDataURL("image/png"); })();

    // ---------- aplicar la hora ----------
    let relKey = "", relBusy = false, relOtra = false, relT = 0, relTimer = 0, edifT = 0, edifTimer = 0;
    function aplicar(){
      if (!on) return;
      const c = centro(), s = sol(t, c.lat, c.lon), k = tono(s.alt);
      textos(s); radiacion(); dibujarRosa(s); ubicarSol();
      if (!capas()) return;
      m.setLight({anchor:"map", position:[1.5, s.az, clamp(90 - Math.max(s.alt, 4), 5, 86)], color:k.luz, intensity:k.int});
      m.setPaintProperty("hs", "hillshade-illumination-anchor", "map");
      m.setPaintProperty("hs", "hillshade-illumination-direction", Math.round(s.alt > -6 ? s.az : 180) % 360);
      m.setPaintProperty("hs", "hillshade-exaggeration", s.alt < -4 ? .15 : clamp(.62 - s.alt / 120, .3, .62));
      m.setPaintProperty("hs", "hillshade-shadow-color", mix("#2b1d14", "#141a33", clamp((10 - s.alt) / 14, 0, 1)));
      m.setPaintProperty("hs", "hillshade-highlight-color", s.alt > 0 && s.alt < 12 ? mix("#ffb45c", "#ffffff", s.alt / 12) : "#ffffff");
      m.setPaintProperty("sol-tinte", "fill-color", k.tinte); m.setPaintProperty("sol-tinte", "fill-opacity", k.tOp);
      try { m.setSky({"sky-color":k.cielo, "horizon-color":k.horiz, "fog-color":k.horiz, "sky-horizon-blend":.55, "horizon-fog-blend":.6, "fog-ground-blend":.92, "atmosphere-blend":0}); } catch (e) {}
      m.getContainer().style.background = k.horiz;   // no dark strip between sky and terrain at steep tilts
      const fade = clamp(s.alt / 4, 0, 1);
      m.setPaintProperty("sol-edif", "fill-opacity", verEdif ? .42 * fade : 0);
      m.setPaintProperty("sol-rel", "raster-opacity", verRel ? fade : 0);
      // sombras de edificaciones: como mucho cada 120 ms (son miles de polígonos)
      const ahora = performance.now(); clearTimeout(edifTimer);
      const gap = play ? 350 : 120;   // al reproducir el día, menos seguido: el celular tiene que alcanzar a dibujarlas
      if (ahora - edifT > gap) { edifT = ahora; edif(s); } else edifTimer = setTimeout(() => { edifT = performance.now(); edif(sol(t, centro().lat, centro().lon)); }, gap + 10);
      relieve();
    }
    function edif(s){ const FC = verEdif && opt.edif ? opt.edif() : null; const key = s.alt < 1 || !FC ? "0" : `${Math.round(s.az * 4)}/${Math.round(s.alt * 4)}/${FC.features.length}`;
      if (key === ultimo) return; ultimo = key; m.getSource("sol-edif")?.setData(sombrasEdif(FC, s)); }
    // sombras de montañas: malla de 5×5 mosaicos alrededor del centro, a un zoom menos que el mapa
    async function relieve(){
      if (!verRel) return; if (relBusy) { relOtra = true; return; }
      if (play && performance.now() - relT < 450) { clearTimeout(relTimer); relTimer = setTimeout(relieve, 460); return; }
      relT = performance.now();
      const c = centro(), z = clamp(Math.round(m.getZoom()) - 1, 8, 13), s = sol(t, c.lat, c.lon);
      if (s.alt < .5) return;
      relBusy = true;
      try {
        const want = `${z}/${Math.floor(tx(c.lon, z)) - 2}/${Math.floor(ty(c.lat, z)) - 2}/5`;
        if (!grid || grid.key !== want) { if (!gridP || gridP.key !== want) { gridP = malla(z, c.lon, c.lat, 5); gridP.key = want; } grid = await gridP; }
        const g = grid, key = `${g.key}|${s.az.toFixed(1)}|${s.alt.toFixed(1)}`;
        if (key !== relKey && on && m.getSource("sol-rel")) { relKey = key; sombraRelieve(g, s, sh);
          const coords = [[lonOf(g.x0, g.z), latOf(g.y0, g.z)], [lonOf(g.x0 + g.n, g.z), latOf(g.y0, g.z)], [lonOf(g.x0 + g.n, g.z), latOf(g.y0 + g.n, g.z)], [lonOf(g.x0, g.z), latOf(g.y0 + g.n, g.z)]];
          const url = await new Promise(ok => sh.toBlob(b => ok(URL.createObjectURL(b))));
          const src = m.getSource("sol-rel"); if (src) { const prev = src._solUrl; src.updateImage({url, coordinates:coords}); src._solUrl = url; if (prev) setTimeout(() => URL.revokeObjectURL(prev), 3000); } }
      } catch (e) { console.warn("sol3d relieve", e); }
      relBusy = false; if (relOtra) { relOtra = false; relieve(); }
    }
    // horizonte en el centro del mapa (malla gruesa, ~150 m, ±100 km): sol detrás de la montaña
    async function horizCentro(){
      const c = centro(), k = `${c.lon.toFixed(2)}/${c.lat.toFixed(2)}`; if (k === Hkey) return; Hkey = k;
      try { const g = await malla(10, c.lon, c.lat, 5); if (Hkey !== k) return;
        let hh = null; if (grid) hh = altura(grid, c.lon, c.lat); if (hh == null) hh = altura(g, c.lon, c.lat);
        h0 = (hh ?? 0) + 2; gH = g; H = horizonte(g, c.lon, c.lat, h0); if (on) { textos(sol(t, c.lat, c.lon)); dibujarRosa(sol(t, c.lat, c.lon)); ubicarSol(); } } catch (e) { H = null; }
    }

    // ---------- textos, rosa, barra del día ----------
    function diaInfo(){ const c = centro(), d0 = dia0(t), pts = [];
      for (let i = 0; i <= 1440; i += 2) { const ms = d0 + i * 6e4, s = sol(ms, c.lat, c.lon); pts.push({ms, ...s}); }
      let sale = null, pone = null, ve0 = null, ve1 = null, min = 0;
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i];
        if (a.alt < -.833 && b.alt >= -.833) sale = a.ms + (b.ms - a.ms) * (-.833 - a.alt) / (b.alt - a.alt);
        if (a.alt >= -.833 && b.alt < -.833) pone = a.ms + (b.ms - a.ms) * (a.alt + .833) / (a.alt - b.alt);
        if (H && b.alt > 0 && b.alt > horiz(H, b.az)) { if (ve0 == null) ve0 = b.ms; ve1 = b.ms; min += 2; } }
      return {pts, sale, pone, ve0, ve1, min, d0}; }
    function textos(s){
      const c = col(t), I = diaInfo();
      $(".s3hora").textContent = hhmm(t); rng.value = c.min;
      $(".s3fecha").textContent = `${DIAS[c.w]} ${p2(c.d)}/${p2(c.m + 1)}/${c.y}`;
      fecha.value = `${c.y}-${p2(c.m + 1)}-${p2(c.d)}`;
      const tras = H && s.alt > 0 && s.alt <= horiz(H, s.az);
      $(".s3i").textContent = s.alt <= -6 ? `🌙 ${hhmm(t)} · noche` : s.alt <= 0 ? `🌆 ${hhmm(t)} · crepúsculo` : `${tras ? "⛰️" : "☀️"} ${hhmm(t)} · ${Math.round(s.alt)}° de altura, desde el ${rumbo(s.az)}`;
      const largo = s.alt > 1 ? 1 / Math.tan(s.alt * rad) : null;
      $(".s3st").innerHTML = (s.alt > 0 ? `Sol a <b>${Math.round(s.alt)}°</b> sobre el horizonte, viene del <b>${rumbo(s.az)}</b> (${Math.round(s.az)}°). Sombras de <b>${largo < 10 ? largo.toLocaleString("es-CO", {maximumFractionDigits:1}) : "más de 10"}×</b> la altura, hacia el ${rumbo((s.az + 180) % 360)}.`
          : s.alt > -6 ? "Crepúsculo: el sol está bajo el horizonte; queda luz difusa." : "De noche: sin luz del sol.")
        + (tras ? ` <b>⛰️ En el centro del mapa el sol está detrás de la montaña.</b>` : "")
        + `<br>🌅 Amanecer <b>${I.sale ? hhmm(I.sale) : "—"}</b> · 🌇 Atardecer <b>${I.pone ? hhmm(I.pone) : "—"}</b>${I.sale && I.pone ? ` · ${dur((I.pone - I.sale) / 6e4)} de día` : ""}`
        + (H && I.ve0 ? `<br>⛰️ En el centro del mapa (${Math.round(h0).toLocaleString("es-CO")} m) el sol se asoma sobre las montañas a las <b>${hhmm(I.ve0)}</b> y se oculta tras ellas a las <b>${hhmm(I.ve1)}</b>: ${dur(I.min)} de sol directo.` : H ? "" : "");
      $(".s3bar").style.background = `linear-gradient(90deg,${I.pts.filter((_, i) => i % 15 === 0).map((p, i, a) => `${barColor(p.alt)} ${(100 * i / (a.length - 1)).toFixed(1)}%`).join(",")})`;
      $(".s3mira").disabled = $(".s3esp").disabled = s.alt < -2;
    }
    // índice UV y W/m² a la hora elegida, en el centro del mapa
    const campos = new Map();
    function radiacion(){
      const el = $(".s3rad"), c = centro(), s = sol(t, c.lat, c.lon);
      if (s.alt <= 0) { const h = "🌙 Sin sol: índice UV 0 y 0 W/m²."; if (el._h !== h) el.innerHTML = el._h = h; return; }
      const P = pronostico(c.lat, c.lon), k = Math.round(t / 36e5) * 36e5, de = P.d?.[k];
      if (!P.oye) { P.oye = true; P.p.then(() => { if (on) radiacion(); }); }
      const G = goes(); if (!G.oye) { G.oye = true; G.then(() => { if (on) radiacion(); }); }
      // UV: la hora en punto más cercana. W/m²: primero el satélite; si esa hora aún no ha pasado, el pronóstico
      const uv = de?.[0], u = uv != null && uvClase(uv);
      let w = null, f = t <= Date.now() + 6e4 ? cuadro(t) : null, i = f ? GoesProd.cellOf(GO, c.lat, c.lon) : -1;
      if (f && i >= 0) { const v = campos.get(f.t);
        if (v === undefined) { campos.set(f.t, null); GoesProd.field(GO, f.t, "dsr").then(a => { if (a) campos.set(f.t, a); else campos.delete(f.t); if (a && on) radiacion(); }); }
        else if (v && v[i] >= 0) w = `🛰️ <b>${Math.round(v[i] / 10) * 10} W/m²</b> <small>satélite NOAA, ${hhmm(f.ms)}</small>`; }
      if (!w && de?.[1] != null) w = `🌞 <b>${Math.round(de[1] / 10) * 10} W/m²</b> <small>pronóstico, ${hhmm(k)}</small>`;
      const tras = H && s.alt <= horiz(H, s.az);
      const h = u || w ? (u ? `<span>Índice UV <span class="uv" style="background:${u[1]};color:${u[3]}">${Math.round(uv)} ${u[2]}</span> <small>pronóstico, ${hhmm(k)}</small></span>` : "") + (w ? `<span>${w}</span>` : "")
          + (tras ? `<small>En la sombra de la montaña llega menos.</small>` : "")
        : P.d ? "<small>Índice UV y W/m²: solo desde ayer y hasta 6 días adelante.</small>" : P.mal ? "<small>No se pudo cargar el índice UV ni los W/m².</small>" : "<small>Cargando índice UV y W/m²…</small>";
      if (el._h !== h) { el.innerHTML = el._h = h; altoPanel(); }
    }
    function dibujarRosa(s){
      const dpr = Math.min(devicePixelRatio || 1, 2), w = rosa.clientWidth || 92; rosa.width = rosa.height = w * dpr;
      const x = rosa.getContext("2d"), R = w / 2 - 4, I = diaInfo(), b = m.getBearing() * rad;
      x.setTransform(dpr, 0, 0, dpr, w / 2 * dpr, w / 2 * dpr);
      x.fillStyle = "#0d1a33dd"; x.beginPath(); x.arc(0, 0, R + 2, 0, 7); x.fill();
      x.rotate(-b);
      const P = (az, alt) => { const r = R * clamp((90 - alt) / 90, 0, 1.08); return [r * Math.sin(az * rad), -r * Math.cos(az * rad)]; };
      x.strokeStyle = "#ffffff30"; x.lineWidth = 1; for (const r of [R / 3, 2 * R / 3, R]) { x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); }
      // montañas del horizonte (en el centro del mapa)
      if (H) { x.fillStyle = "#7c5b3c99"; x.beginPath(); for (let k = 0; k <= 180; k++) { const [px, py] = P(k * 2, Math.max(0, H[k % 180])); k ? x.lineTo(px, py) : x.moveTo(px, py); }
        for (let k = 180; k >= 0; k--) { const [px, py] = P(k * 2, 0); x.lineTo(px, py); } x.fill(); }
      // trayectoria del sol de ese día
      x.strokeStyle = "#ffd27a"; x.lineWidth = 2; x.setLineDash([3, 3]); x.beginPath(); let st = false;
      for (const p of I.pts) { if (p.alt < 0) { st = false; continue; } const [px, py] = P(p.az, p.alt); st ? x.lineTo(px, py) : x.moveTo(px, py); st = true; } x.stroke(); x.setLineDash([]);
      // norte
      x.fillStyle = "#ff5a5a"; x.beginPath(); x.moveTo(0, -R - 1); x.lineTo(-5, -R + 9); x.lineTo(5, -R + 9); x.fill();
      x.fillStyle = "#fff"; x.font = "700 10px system-ui,sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("N", 0, -R + 15);
      // sol ahora
      if (s.alt > -6) { const [px, py] = P(s.az, Math.max(s.alt, 0)), g = x.createRadialGradient(px, py, 0, px, py, 11);
        g.addColorStop(0, "#fff6c8"); g.addColorStop(.45, "#ffcf40"); g.addColorStop(1, "#ffb00000"); x.fillStyle = g; x.beginPath(); x.arc(px, py, 11, 0, 7); x.fill();
        x.strokeStyle = "#ffd27a"; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, 0); x.lineTo(px * .8, py * .8); x.stroke(); }
      else { x.fillStyle = "#c9d4ff"; x.beginPath(); x.arc(0, 0, 4, 0, 7); x.fill(); }
    }
    // el sol en el cielo: dirección del sol pasada a la pantalla con la cámara del mapa
    function ubicarSol(){
      if (!on) { disco.hidden = true; return; }
      const c = centro(), s = sol(t, c.lat, c.lon);
      // behind the mountains as the camera sees them (the camera's height, the relief as exaggerated in the view)
      let hz = null;
      try { const p = m.getFreeCameraOptions().position, ll = p.toLngLat(), ex = m.getTerrain?.()?.exaggeration || 1;
        if (gH) hz = rayo(gH, ll.lng, ll.lat, p.toAltitude(), s.az, ex); } catch (e) {}
      if (hz == null && H) hz = horiz(H, s.az);
      if (s.alt < -1.5 || (hz != null && s.alt < hz - .3)) { disco.hidden = true; return; }
      const b = m.getBearing() * rad, p = m.getPitch() * rad, a = s.az * rad, e = Math.max(s.alt, -1.5) * rad;
      const S = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)], F = [Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p)];
      const Rr = [Math.cos(b), -Math.sin(b), 0], U = [Rr[1] * F[2] - Rr[2] * F[1], Rr[2] * F[0] - Rr[0] * F[2], Rr[0] * F[1] - Rr[1] * F[0]];
      const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], z = dot(S, F); if (z <= .05) { disco.hidden = true; return; }
      const cv = m.getCanvas(), Wd = cv.clientWidth, Hd = cv.clientHeight, fov = (m.transform?.fov || 36.87) * rad, f = Hd / 2 / Math.tan(fov / 2);
      const X = Wd / 2 + dot(S, Rr) / z * f, Y = Hd / 2 - dot(S, U) / z * f;
      if (X < -80 || X > Wd + 80 || Y < -80 || Y > Hd + 80) { disco.hidden = true; return; }
      const r0 = cv.getBoundingClientRect(), r1 = host.getBoundingClientRect();
      disco.style.left = (X + r0.left - r1.left) + "px"; disco.style.top = (Y + r0.top - r1.top) + "px";
      disco.style.opacity = clamp((s.alt + 1) / 5, .25, 1); disco.hidden = false;
    }

    // ---------- controles ----------
    const setT = ms => { t = ms; aplicar(); };
    rng.oninput = () => { parar(); setT(dia0(t) + rng.value * 6e4); };
    box.querySelectorAll("[data-d]").forEach(b => b.onclick = () => setT(t + b.dataset.d * 864e5));
    fecha.onchange = () => { const [y, mo, d] = fecha.value.split("-").map(Number); if (y) setT(Date.UTC(y, mo - 1, d) + COL + col(t).min * 6e4); };
    $(".s3fecha").onclick = () => { try { fecha.showPicker(); } catch (e) { fecha.focus(); } };
    $(".s3now").onclick = () => { parar(); setT(Date.now()); };
    $(".s3min").onclick = () => { box.classList.toggle("min"); $(".s3min").textContent = box.classList.contains("min") ? "▸" : "▾"; altoPanel(); };
    $(".s3x").onclick = () => toggle(false);
    $(".s3det").onclick = () => { box.classList.toggle("det"); altoPanel(); };
    const altoPanel = () => host.style.setProperty("--s3h", box.offsetHeight + "px");
    $(".s3be").onclick = e => { verEdif = !verEdif; e.currentTarget.classList.toggle("on", verEdif); ultimo = null; aplicar(); };
    $(".s3br").onclick = e => { verRel = !verRel; e.currentTarget.classList.toggle("on", verRel); relKey = ""; aplicar(); };
    const girar = d => { const c = centro(), s = sol(t, c.lat, c.lon); m.easeTo({bearing:(s.az + d + 540) % 360 - 180,
      // a low sun (sunrise, sunset) only fits in the picture with the camera almost level: tilt up to the maximum
      pitch:d === 0 && s.alt < 14 ? Math.min(m.getMaxPitch?.() || 80, 85) : Math.max(m.getPitch(), 68), duration:1600}); };
    $(".s3mira").onclick = () => girar(0); $(".s3esp").onclick = () => girar(180);
    function parar(){ if (play) { cancelAnimationFrame(play.raf); play = null; $(".s3play").innerHTML = '▶<span class="tx"> Ver el día</span>'; $(".s3play").classList.remove("on"); } }
    $(".s3play").onclick = () => {
      if (play) return parar();
      const I = diaInfo(), a = (I.sale || I.d0 + 6 * 36e5) - 45 * 6e4, z = (I.pone || I.d0 + 18 * 36e5) + 45 * 6e4, D = 26000;
      let t0 = performance.now() - clamp((t - a) / (z - a), 0, .98) * D;
      play = {raf:0}; $(".s3play").innerHTML = '⏸<span class="tx"> Pausa</span>'; $(".s3play").classList.add("on");
      const paso = now => { if (!play) return; let f = (now - t0) / D; if (f >= 1) { t0 = now; f = 0; } setT(a + f * (z - a)); play.raf = requestAnimationFrame(paso); };
      play.raf = requestAnimationFrame(paso);
    };
    // mover el mapa: rosa y sol en el cielo siguen la cámara; al soltar, relieve y horizonte del nuevo centro
    m.on("move", () => { if (on) { ubicarSol(); if (m.getBearing() !== rosa._b) { rosa._b = m.getBearing(); dibujarRosa(sol(t, centro().lat, centro().lon)); } } });
    let mvT = 0; m.on("moveend", () => { if (!on) return; clearTimeout(mvT); mvT = setTimeout(() => { horizCentro(); aplicar(); }, 250); });
    // un estilo nuevo (cambio de mapa base) borra las capas: volver a ponerlas
    m.on("styledata", () => { if (on && !m.getLayer("sol-edif")) setTimeout(aplicar, 0); });
    m.on("idle", () => { if (on && !m.getLayer("sol-edif")) aplicar(); });

    function toggle(v){
      on = v ?? !on; box.hidden = rosa.hidden = !on; host.classList.toggle("sol-on", on); opt.onToggle?.(on);
      if (on) { if (lightOrig === null) { try { lightOrig = m.getLight?.() || null; skyOrig = m.getSky?.() || {}; } catch (e) {} lightOrig ||= undefined; }
        if (Math.abs(t - Date.now()) > 6 * 36e5 && !box._usado) t = Date.now(); box._usado = true;
        Hkey = ""; horizCentro(); aplicar(); requestAnimationFrame(altoPanel); }
      else { parar(); disco.hidden = true; try { quitarCapas(); } catch (e) {} }
      return on;
    }
    return {toggle, get on(){ return on; }, refresh(){ ultimo = null; if (on) aplicar(); }, pause:parar, sol:(ms, lat, lon) => sol(ms, lat, lon)};
  }
  return {attach, sol};
})();
if (typeof window !== "undefined") window.Sol3D = Sol3D;
