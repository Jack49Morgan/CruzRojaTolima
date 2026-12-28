/* 🌤️ The weather behind the map of the Visor de lluvia 3D (Jack 2026-12-25: a background that shows the current weather).
   Only draws: what the weather is comes from visor-lluvia.js, which takes it from NOAA or from IDEAM and says so on the screen.
   Nothing flashes: a storm is a darker sky with more rain and a still bolt that fades in and out slowly.
     const c = Cielo.crear(element); c.poner({nubes:0..100, lluvia:0..3, tormenta:bool, sol:degrees above the horizon, rojo:0..1} | null)
   rojo: a red sundown (Jack 2026-12-26), estimated from NOAA's cloud heights by tools/cielo_rojo.py; the colours are only drawing. */
const Cielo = (() => {
"use strict";
const CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches, LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent));
const CSS = `.cielo{position:absolute;inset:0;overflow:hidden;background:#dbe5ec;contain:strict}.cielo>*{position:absolute;inset:0;transition:opacity 1.6s}
.ci-dia{background:linear-gradient(180deg,#3f8fd6 0%,#7db9ea 42%,#cfe6f6 78%,#e9f3f8 100%)}.ci-tarde{background:linear-gradient(180deg,#46659c 0%,#9a93b8 42%,#eeb48c 74%,#f7d9b0 100%)}
.ci-rojo{background:linear-gradient(180deg,#3a3563 0%,#7d3f72 26%,#c9485a 50%,#f2703f 72%,#ffb35c 92%,#ffd08a 100%)}
.ci-noche{background:radial-gradient(1.2px 1.2px at 12% 18%,#fff,#0000),radial-gradient(1px 1px at 27% 9%,#fffc,#0000),radial-gradient(1.3px 1.3px at 41% 24%,#fff,#0000),radial-gradient(1px 1px at 58% 12%,#fffb,#0000),radial-gradient(1.4px 1.4px at 73% 21%,#fff,#0000),radial-gradient(1px 1px at 88% 8%,#fffc,#0000),radial-gradient(1px 1px at 94% 31%,#fffa,#0000),radial-gradient(1px 1px at 6% 38%,#fffa,#0000),linear-gradient(180deg,#0c1a33 0%,#1c3153 55%,#3a5273 100%)}
.ci-gris{background:linear-gradient(180deg,#7f8d9b 0%,#a9b4be 50%,#cfd6db 100%)}.ci-osc{background:linear-gradient(180deg,#2c3644 0%,#4b5767 50%,#7b8794 100%)}
.ci-sol{inset:auto!important;right:9%;top:9%;width:150px;height:150px;border-radius:50%;background:radial-gradient(circle,#fffdf0 0 22%,#ffeeb0aa 30%,#ffe08a33 52%,#ffe08a00 70%)}
.ci-luna{inset:auto!important;right:12%;top:11%;width:46px;height:46px;border-radius:50%;background:radial-gradient(circle at 38% 40%,#f7f4e6,#d6d6cf);box-shadow:0 0 34px #dfe8ff66}
.ci-nub{inset:0 auto auto 0!important;width:200%;height:78%;background-size:50% 100%;will-change:transform;animation:ci-va 150s linear infinite;-webkit-mask:linear-gradient(#000 45%,#0000);mask:linear-gradient(#000 45%,#0000)}.ci-n2{animation-duration:95s;height:62%}
.cielo.no .ci-nub{animation:none}.cielo.li .ci-nub{animation:none;will-change:auto;width:100%;background-size:100% 100%}.cielo.li>*{transition:none}.cielo>.va{display:none}@keyframes ci-va{to{transform:translateX(-50%)}}.cielo canvas{width:100%;height:100%}`;
// smooth noise that repeats sideways → a strip of clouds. corte: how much of the sky stays blue
function tira(corte, claro, rojo){
  const W = 512, H = 192, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), im = g.createImageData(W, H), S = new Float32Array(W * H), s = t => t * t * (3 - 2 * t);
  for (const [px, a] of [[128, .48], [64, .27], [32, .15], [16, .1]]) { const nx = W / px, ny = Math.ceil(H / px * 2) + 2, R = Array.from({length:nx * ny}, Math.random);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const fx = x / px, fy = y / px * 2, i = fx | 0, j = fy | 0, u = s(fx - i), v = s(fy - j), q = (a_, b) => R[b * nx + a_ % nx]; S[y * W + x] += a * ((q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v); } }
  for (let i = 0; i < S.length; i++) { const d = Math.max(0, Math.min(1, (S[i] - corte) * 4.2)), l = claro - 55 * Math.max(0, S[i] - corte - .1) * 2; const y = (i / W | 0) / H; im.data.set(rojo ? [l - 8, 84 + 74 * y + (l - 200) * .5, 92 - 34 * y, s(d) * 225] : [l, l + 2, l + 6, s(d) * 240], i * 4); } g.putImageData(im, 0, 0); return `url(${c.toDataURL()})`; }
function rayo(W, H){ const x = W * (.12 + .76 * Math.random()), parte = (a, b, d) => { if (d < 5) return [a, b]; const p = [(a[0] + b[0]) / 2 + (Math.random() - .5) * d, (a[1] + b[1]) / 2 + (Math.random() - .5) * d * .4]; return [...parte(a, p, d * .55), ...parte(p, b, d * .55).slice(1)]; }; return parte([x, 0], [x + (Math.random() - .5) * 120, H * (.3 + .2 * Math.random())], 90); }

function crear(e){
  if (!document.getElementById("ci-css")) document.head.insertAdjacentHTML("beforeend", `<style id="ci-css">${CSS}</style>`);
  e.classList.add("cielo"); e.classList.toggle("no", CALMA); e.classList.toggle("li", LIGERO);   // moving strips cost a tablet several full-screen layers of graphics memory
  e.setAttribute("aria-hidden", "true");
  const c = {}; for (const k of ["noche", "dia", "tarde", "sol", "luna", "gris", "osc", "rojo", "nub n1", "nub n2", "nub r1"]) { const d = document.createElement("div"); d.className = k.split(" ").map(x => "ci-" + x).join(" "); d.style.opacity = 0; e.append(d); c[k.split(" ").at(-1)] = d; }
  c.n1.style.backgroundImage = tira(.5, 252); c.n2.style.backgroundImage = tira(.36, 236); let tr1 = false; const cv = document.createElement("canvas"), g = cv.getContext("2d"); cv.style.opacity = 0; e.append(cv);
  let anim = 0, G = null, t0 = 0, R = null, tr = 0, prox = 0, D = [];
  const paso = t => { anim = 0; if (!G) return; if (!document.hidden && t - t0 > 31) { const dt = Math.min(60, t - t0), W = cv.width, H = cv.height; t0 = t; g.clearRect(0, 0, W, H);
      if (G.tormenta) { if (!R && t > prox) { R = rayo(W, H); tr = t; } const q = R ? CALMA ? .5 : Math.sin(Math.min(1, (t - tr) / 2600) * Math.PI) * .6 : 0;   // 2,6 s in and out, every 9 to 16 s
        if (R) { g.strokeStyle = `rgba(240,244,255,${q})`; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath(); R.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x, y)); g.stroke(); if (!CALMA && t - tr > 2600) { R = null; prox = t + 9000 + 7000 * Math.random(); } } }
      g.strokeStyle = "rgba(235,243,252,.5)"; g.lineWidth = 1; g.beginPath(); for (const d of D) { const l = 9 + 8 * d[2]; g.moveTo(d[0], d[1]); g.lineTo(d[0] - l * .16, d[1] + l); d[1] += dt * (.35 + .3 * d[2]); d[0] -= dt * .07; if (d[1] > H) { d[1] = -20; d[0] = Math.random() * (W + 60); } } g.stroke(); }
    if (!CALMA) anim = requestAnimationFrame(paso); };
  const medir = () => { const w = e.clientWidth, h = e.clientHeight; if (cv.width === w && cv.height === h) return; cv.width = w; cv.height = h; if (G) gotas(); }, gotas = () => { const n = Math.round([0, 90, 190, 320][G.lluvia] * Math.min(1.6, cv.width * cv.height / 7e5) * (LIGERO ? .6 : 1)); D = Array.from({length:n}, () => [Math.random() * (cv.width + 60), Math.random() * cv.height, Math.random()]); };
  new ResizeObserver(medir).observe(e); const op = (k, v) => { v = Math.max(0, Math.min(1, v)).toFixed(2); c[k].style.opacity = v; if (LIGERO) c[k].classList.toggle("va", +v === 0); }; let ult = "";
  function poner(x){ const k = JSON.stringify(x); if (k === ult) return; ult = k; if (!x) { for (const q in c) op(q, 0); G = null; cv.style.opacity = 0; return; }
    const ro = (x.rojo || 0) * (x.tormenta ? .5 : 1); if (ro && !tr1) { tr1 = true; c.r1.style.backgroundImage = tira(.42, 248, true); }   // the red strip is only made if it is needed
    const n = x.nubes / 100, dia = Math.max(0, Math.min(1, (x.sol + 6) / 14)), tarde = Math.max(0, 1 - Math.abs(x.sol - 1) / 9), cub = Math.max(0, (n - .55) / .45), osc = x.tormenta ? .85 : [0, .18, .4, .6][x.lluvia];   // cub: how overcast
    op("noche", 1); op("dia", dia); op("tarde", tarde * .9); op("gris", cub * dia * .95); op("osc", Math.max(osc, cub * (1 - dia) * .55)); op("sol", dia * (1 - cub) * (x.sol > -1 ? 1 : 0) * (x.tormenta ? .2 : 1)); op("luna", (1 - dia * 2) * (1 - cub));
    op("rojo", ro * .95); op("r1", ro * 1.1); op("n1", n < .08 ? 0 : (.35 + n * .65) * (.35 + .65 * dia) * (1 - ro * .85)); op("n2", (n - .35) / .5 * (.3 + .7 * dia) * (1 - ro * .9)); G = x.lluvia ? x : null; cv.style.opacity = G ? 1 : 0; medir(); if (G) { gotas(); if (!anim) anim = requestAnimationFrame(paso); } }
  return {poner}; }
return {crear};
})();
