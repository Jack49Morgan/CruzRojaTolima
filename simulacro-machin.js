/* 🌋 Simulacro del volcán Cerro Machín, dentro de Planificación de operativo (operativo.html?simulacro=machin, botón en mapa-machin.html).
   Un plan con datos.simulacro = {volcan, semilla, tam, viento} muestra una erupción inventada para el ejercicio: barra de tiempo, parámetros
   de monitoreo (sismos, energía sísmica, SO2, deformación) y los fenómenos sobre el mapa. La misma semilla da siempre el mismo escenario,
   así que todos los que abren el plan ven lo mismo.
   Reglas (Jack 2026-12-22): el escenario usa los parámetros de la memoria del SGC (2026) pero no es igual al mapa de amenaza, que es siempre
   el máximo. Por eso nada pasa de las zonas del SGC: data/machin/sim-*.png (tools/machin_simulacro.py) está vacío fuera de ellas, y la ceniza
   es la zona del SGC reducida y girada con el viento, dentro de los círculos del SGC. Lo que no sale del SGC se marca como supuesto (tabla()).
   El orden de las señales antes de la erupción sigue el del Pinatubo en 1991, volcán de referencia de la memoria (p. 47); cifras de
   referencia: Harlow et al. y Wolfe y Hoblitt, en «Fire and Mud» (pubs.usgs.gov/pinatubo).
   Uso: SimMachin.nuevo() → datos.simulacro;  SimMachin.abrir({map, sim, editar, guardar, elementos, nombre, jugar, enlace, alPintar}).
   enlace: muestra el botón del mapa web de solo lectura (simulacro-machin.html). alPintar(estado): se llama en cada momento, para la vista 3D. */
"use strict";
const SimMachin = (() => {
const D = "data/machin/", rad = Math.PI / 180;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const num = (n, d = 0) => Number(n).toLocaleString("es-CO", {maximumFractionDigits:d, minimumFractionDigits:d});
const azar = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const lim = (x, a, b) => Math.min(b, Math.max(a, x)), suave = (a, b, x) => { const t = lim((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const RUMBO = ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"], rumbo = g => RUMBO[Math.round(((g % 360) + 360) % 360 / 45) % 8];
const TAM = {3:"Menor (IEV 3)", 4:"Moderada (IEV 4)", 5:"Mayor (IEV 5)"};
const ALERTA = {   // nombres del esquema del SGC vigente desde el 14 de septiembre de 2023
  amarilla:["#ffd400", "#1d1d1d", "Alerta amarilla", "Volcán activo con cambios en el comportamiento del nivel base de los parámetros monitoreados y otras manifestaciones"],
  naranja:["#ff8a00", "#1d1d1d", "Alerta naranja", "Volcán con cambios importantes en los parámetros monitoreados"],
  roja:["#d50000", "#fff", "Alerta roja", "Volcán en erupción"]};
const COL = {cdp:[190, 12, 24], lahar:[121, 72, 28], c3:"#ff3b30", c2:"#ff9d00", c1:"#f2e600"};
const nuevo = (extra = {}) => ({volcan:"machin", semilla:Math.floor(Math.random() * 1e9), tam:"azar", viento:"azar", ...extra});

// ---------- el escenario. Tiempos en horas; 0 = comienzo de la erupción principal ----------
function escenario(sim){
  const r = azar(sim.semilla), en = (a, b) => a + (b - a) * r(), q = r(), tam = +sim.tam || (q < .25 ? 3 : q < .7 ? 4 : 5), k = {3:0, 4:1, 5:2}[tam];
  const E = {tam, dias:Math.round(en(50, 85)), columna:[en(8, 14), en(16, 24), en(25, 27)][k], vol:[en(.02, .09), en(.15, .8), en(1, 1.4)][k], dura:[en(1.5, 3), en(3, 6), en(6, 9)][k]};
  // viento: hacia el occidente es lo predominante (memoria, p. 43 y 49); a veces cambia
  const desv = r() < .8 ? en(-25, 25) : en(40, 180) * (r() < .5 ? -1 : 1); E.viento = sim.viento !== "azar" && sim.viento != null ? +sim.viento : (270 + desv + 360) % 360; E.kmh = en(30, 60);
  E.fCeniza = Math.sqrt(E.vol / 1.6);   // el área cubierta crece con el volumen; 1,6 km³ = volumen de referencia del SGC (p. 42)
  E.balistico = [en(1.5, 3), en(3, 5), en(4.5, 6.5)][k];
  E.pulsos = []; const pulso = (t, tipo, mu, dir, semi) => E.pulsos.push({t, tipo, mu, dir, semi, kmh:en(70, 130)});
  pulso(en(.02, .2), "domo", en(.33, .42), en(110, 160), en(45, 80));
  if (tam === 4) for (let i = 0, n = 1 + Math.floor(r() * 2); i < n; i++) pulso(en(.6, E.dura), "columna", en(.27, .36), 0, 180);
  if (tam === 5) for (let i = 0, n = 2 + Math.floor(r() * 2); i < n; i++) pulso(en(.5, E.dura), "columna", en(.19, .27), 0, 180);
  E.pulsos.sort((a, b) => a.t - b.t);
  E.lahares = [{t:E.pulsos.at(-1).t + en(.4, 1.5), kmh:en(20, 38), km:[en(18, 38), en(45, 72), en(78, 97)][k], ancho:[en(.4, .55), en(.5, .68), en(.62, .82)][k]}];
  const t2 = 24 * en(4, 18); E.lahares.push({t:t2, kmh:en(15, 28), km:[en(12, 25), en(30, 52), en(50, 75)][k], ancho:[en(.3, .45), en(.4, .55), en(.5, .65)][k], sec:true});
  if (tam === 5 && r() < .4) E.lahares.push({t:24 * en(20, 50), kmh:en(12, 22), km:en(68, 95), ancho:en(.45, .7), sec:true, guamo:true});
  // antes: explosión freática, domo nuevo, y explosiones pequeñas en los últimos días
  E.freatica = -24 * E.dias * en(.45, .7); E.domo = -24 * en(5, 10); E.naranja = Math.max(E.freatica + 24, -24 * en(16, 28)); E.crisis = -24 * en(7, 11);
  E.previas = Array.from({length:2 + Math.floor(r() * 3)}, () => ({t:-en(4, 62), col:en(4, 9) * (tam === 3 ? .7 : 1)})).sort((a, b) => a.t - b.t);
  E.roja = E.previas[0].t; E.baja = 24 * en(30, 50);
  // momentos: cada día, cada hora los dos últimos días, cada 2 y 5 minutos en la erupción, y otra vez más largo
  const F = []; for (let d = -E.dias; d < -3; d++) F.push(24 * d); for (let h = -72; h < 0; h++) F.push(h); for (let m = 0; m < 120; m += 2) F.push(m / 60);
  for (let m = 120; m < 720; m += 5) F.push(m / 60); for (let h = 12; h < 72; h += 2) F.push(h); for (let d = 3; d <= 60; d++) F.push(24 * d); E.F = F;
  // cada lahar secundario se ve hora por hora
  for (const l of E.lahares.slice(1)) for (let h = 0; h <= 8; h += .5) F.push(l.t + h);
  F.sort((a, b) => a - b);
  // ---- parámetros de monitoreo en cada momento
  const golpes = E.previas.map(p => p.t);
  E.S = F.map(t => { const u = .8 + .4 * r(), d = t / 24, antes = t < 0, s1 = suave(-E.dias, E.naranja / 24, d), s2 = suave(E.crisis / 24, -.5, d), post = antes ? 0 : Math.exp(-t / 60);
    const golpe = Math.max(0, ...golpes.map(g => t >= g - 2 && t < g + 1 ? 1 : 0)), er = t >= 0 && t <= E.dura;
    return {vt:u * (antes ? 12 + 90 * s1 + 130 * s2 : 40 + 2600 * post), lp:u * (antes ? 1 + 8 * s1 + 260 * s2 * s2 : 15 + 900 * post),
      en:lim((antes ? 3 + 14 * s1 + 38 * s2 + 22 * golpe : er ? 92 : 6 + 60 * Math.exp(-t / 30)) * (.9 + .2 * r()), 1, 100),
      // SO2: sube, cae cuando el conducto se tapa y vuelve a subir, como en el Pinatubo
      so2:u * (antes ? 150 + 5000 * suave(E.freatica / 24, E.domo / 24 - 3, d) * (1 - .92 * suave(E.domo / 24 - 3, E.domo / 24, d)) + 9000 * suave(-4, -.5, d) : er ? NaN : 1500 + 12000 * Math.exp(-t / 200)),
      def:(antes ? 14 * s1 + 210 * s2 * s2 : 224 - 380 * suave(0, E.dura, t)) + 6 * (r() - .5),
      mag:antes ? 1.2 + 1.3 * s1 + .9 * s2 + .5 * r() : er ? 3.6 + 1.1 * r() : 1.6 + 1.8 * post + .5 * r(), prof:antes ? 6.5 - 1.5 * s1 - 3.2 * s2 : 2 + 3 * (1 - post)}; });
  return E; }

const alerta = (E, t) => t >= E.baja ? "naranja" : t >= E.roja ? "roja" : t >= E.naranja ? "naranja" : "amarilla";
const columna = (E, t) => { if (t >= 0 && t <= E.dura) return E.columna * (.82 + .18 * Math.sin(t * 5) ** 2) * suave(-.05, .25, t); for (const p of E.previas) if (t >= p.t && t < p.t + 1) return p.col;
  if (t >= E.freatica && t < E.freatica + 24) return 1.5; return t > E.dura && t < 24 * 12 ? 3 * Math.exp(-t / 90) + .5 : 0; };

// ---------- pantalla ----------
const CSS = `#simbox{width:330px;flex:none;border-left:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;min-height:0;font-size:13.5px}
#simbox .al{padding:9px 12px;flex:none}#simbox .al b{display:block;font-size:16px}#simbox .al span{display:block;font-size:12px;line-height:1.3}#simbox .al small{display:block;font-size:11px;margin-top:3px;font-weight:600}
#simbox .ul{flex:none;padding:8px 12px;border-bottom:1px solid var(--line);font-size:14px;line-height:1.35}
#simbox .cu{overflow:auto;padding:4px 12px 16px;flex:1;min-height:0}#simbox h4{margin:14px 0 5px;font-size:13.5px;color:var(--red)}
#simbox canvas{display:block;width:100%;height:78px;border:1px solid var(--line);border-radius:6px;background:#fff}
#simbox .pm{display:grid;grid-template-columns:1fr auto;gap:0 8px;align-items:baseline;border-bottom:1px solid var(--line);padding:6px 0 4px}#simbox .pm b{font-size:15px;font-variant-numeric:tabular-nums}
#simbox .pm svg{grid-column:1/-1;display:block;width:100%;height:30px}#simbox ul{list-style:none;margin:0;padding:0}#simbox li{padding:5px 0 5px 9px;border-left:3px solid var(--line);margin-bottom:5px}#simbox li.u{border-color:var(--red)}#simbox li time{display:block;font-size:11.5px;color:var(--muted);font-weight:600}
#simbox .af{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:baseline}#simbox .af b{font-size:16px;text-align:right;font-variant-numeric:tabular-nums}#simbox .ojo{background:#fff1cf;color:#3d2c00;border-radius:7px;padding:7px 9px;margin-top:8px}
#simbox dl{margin:0}#simbox dl div{display:grid;grid-template-columns:1fr auto;gap:0 10px;padding:6px 0;border-bottom:1px solid var(--line)}#simbox dd{margin:0}#simbox dd:nth-child(2){font-weight:600;text-align:right}#simbox dd:last-child{grid-column:1/-1;color:var(--muted);font-size:12px}
#simbox details{border-top:1px solid var(--line);margin-top:12px}#simbox summary{cursor:pointer;font-weight:600;padding:9px 0;color:var(--navy)}#simbox .nt{color:var(--muted);font-size:12px;margin:6px 0}
#simbar{position:absolute;left:10px;right:10px;bottom:10px;z-index:1000;background:#1d2430;color:#fff;border-radius:10px;padding:8px 12px 9px;box-shadow:0 2px 10px #0006;font-size:13.5px}
#simbar .r{display:flex;gap:7px;align-items:center;flex-wrap:wrap}#simbar b.h{font-size:17px;font-variant-numeric:tabular-nums;margin-right:auto;white-space:nowrap}#simbar button,#simbar select{font:inherit;font-weight:600;color:#fff;background:#2f3a4c;border:1px solid #4a576b;border-radius:7px;padding:5px 10px;min-height:34px;cursor:pointer}
#simbar button.p{background:var(--red);border-color:var(--red)}#simbar input[type=range]{width:100%;accent-color:#ff5a6e;margin:7px 0 0;display:block}#simbar :focus-visible{outline:2px solid #fff;outline-offset:1px}
#simav{position:absolute;z-index:950;left:50%;transform:translateX(-50%);top:0;background:repeating-linear-gradient(135deg,#7b1fa2 0 14px,#6a1b8c 14px 28px);color:#fff;font-weight:700;font-size:13px;padding:5px 14px;border-radius:0 0 9px 9px;white-space:nowrap;pointer-events:none}
.consim #quick{top:36px}.consim .leaflet-bottom{bottom:var(--simalto,96px)}.simcol{font:600 12.5px/1.2 system-ui,sans-serif;white-space:nowrap;color:#111;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 5px #fff}.simcol span{position:absolute;left:26px;top:4px}
#simbox .lg{display:flex;gap:7px;align-items:center;padding:2px 0}#simbox .lg i{width:20px;height:13px;border-radius:2px;flex:none}#simbox label{display:flex;gap:7px;align-items:center;padding:3px 0}#simbox label.s{display:block}#simbox label.s select{width:100%;margin-top:2px}
@media (max-width:900px) and (orientation:portrait),(max-width:560px){#simbox{width:auto;border-left:0;border-top:1px solid var(--line);height:35vh;height:35dvh}#simbar{padding:6px 10px;left:6px;right:6px;bottom:6px}#simbar b.h{flex:1 0 60%;font-size:16px;order:-2}#simbar select{order:-1;min-height:36px;padding:3px 6px}#simbar button{padding:5px 11px;min-height:40px;flex:auto}#simbar input[type=range]{margin-top:4px}.consim:has(#side.min) #quick{display:none}#simbox .al{padding:6px 12px}#simav{font-size:12px;padding:4px 10px}}
@media print{#simbar .r button,#simbar .r select{display:none}}`;

let G = null;
async function cargar(){
  if (G) return G;
  const pix = async n => { const im = await createImageBitmap(await (await fetch(D + n)).blob(), {colorSpaceConversion:"none"}), c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const js = async n => { const r = await fetch(D + n); if (!r.ok) throw new Error(n); return r.json(); };
  const [I, Z, a, b, c] = await Promise.all([js("sim.json"), js("zonas.json"), pix("sim-a.png"), pix("sim-b.png"), pix("sim-c.png")]);
  // solo las celdas que están dentro de alguna zona
  const my = la => Math.log(Math.tan(Math.PI / 4 + la * rad / 2)), [[S, W], [N, E]] = I.bounds, cv = (Z.centro[1] - W) / (E - W) * I.w, fv = (my(N) - my(Z.centro[0])) / (my(N) - my(S)) * I.h, idx = [];
  for (let i = 0; i < I.w * I.h; i++) if (a[4 * i + 2]) idx.push(i);
  const n = idx.length, C = {i:Uint32Array.from(idx), km:new Float32Array(n), lej:new Float32Array(n), z:new Uint8Array(n), dom:new Float32Array(n), col:new Float32Array(n), pob:new Float32Array(n), lug:new Uint16Array(n), rv:new Float32Array(n), az:new Float32Array(n)};
  idx.forEach((i, j) => { const o = 4 * i, dx = i % I.w + .5 - cv, dy = Math.floor(i / I.w) + .5 - fv; C.km[j] = a[o] / 2; C.lej[j] = a[o + 1] / 255; C.z[j] = a[o + 2]; C.dom[j] = b[o] / 250; C.col[j] = b[o + 1] / 250; C.pob[j] = (b[o + 2] / 10) ** 2; C.lug[j] = c[o] * 256 + c[o + 1];
    C.rv[j] = Math.hypot(dx, dy) * I.km; C.az[j] = (Math.atan2(dx, -dy) / rad + 360) % 360; });
  // zonas de ceniza del SGC en km desde el volcán: contorno exterior como radio por rumbo
  const kx = 111.32 * Math.cos(Z.centro[0] * rad), ky = 110.57, ceniza = {};
  for (const i of [1, 2, 3]) { const g = Z.zonas.find(z => z.id === i).g, p = (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(p => p[0]).reduce((x, y) => y.length > x.length ? y : x);
    ceniza[i] = p.filter((_, j) => j % Math.ceil(p.length / 240) === 0).map(([x, y]) => { const dx = (x - Z.centro[1]) * kx, dy = (y - Z.centro[0]) * ky; return [Math.hypot(dx, dy), Math.atan2(dx, dy) / rad]; }); }
  const ejes = ceniza[3].reduce((m, p) => p[0] > m[0] ? p : m);
  return G = {I, Z, C, ceniza, eje:(ejes[1] + 360) % 360, a:(km, az) => [Z.centro[0] + km * Math.cos(az * rad) / ky, Z.centro[1] + km * Math.sin(az * rad) / kx]}; }

// ¿llega el fenómeno a la celda j en el momento t? devuelve la hora de llegada, o Infinity
const llegaCdp = (E, C, j) => { if (!(C.z[j] & 1)) return Infinity; let m = Infinity;
  for (const p of E.pulsos) { if (p.tipo === "domo") { let d = Math.abs(C.az[j] - p.dir); if (d > 180) d = 360 - d; if (C.dom[j] < p.mu || C.rv[j] > 5.5 || (d > p.semi && C.rv[j] > .9)) continue; } else if (C.col[j] < p.mu) continue;
    m = Math.min(m, p.t + C.rv[j] / p.kmh); } return m; };
const llegaLahar = (E, C, j) => { if (!C.km[j]) return Infinity; let m = Infinity; const solo6 = !(C.z[j] & 2);
  for (const l of E.lahares) { if (solo6 && !l.guamo) continue; const x = C.km[j] / l.km; if (x > 1 || C.lej[j] > l.ancho * (1 - .55 * x ** 5)) continue; m = Math.min(m, l.t + C.km[j] / l.kmh); } return m; };

// dirección del mapa web de solo lectura: la semilla basta para repetir el mismo escenario, así que no pide cuenta ni base de datos
const direccion = sim => { const u = new URL("simulacro-machin.html", location.href); u.search = new URLSearchParams({s:sim.semilla, ...(sim.tam !== "azar" && {tam:sim.tam}), ...(sim.viento !== "azar" && {viento:sim.viento})}); return u.href; };
async function abrir({map, sim, editar, guardar, elementos, nombre, jugar, enlace, alPintar}){
  if (!document.getElementById("simcss")) { const s = document.createElement("style"); s.id = "simcss"; s.textContent = CSS; document.head.append(s); }
  const {I, Z, C, ceniza, eje, a} = await cargar(), stage = document.getElementById("stage"), wrap = document.getElementById("mapwrap");
  stage.classList.add("consim"); let E, F, tC, tL, nov, i = 0, tocando = 0;
  const box = document.createElement("aside"); box.id = "simbox"; box.setAttribute("aria-label", "Parámetros del simulacro"); wrap.after(box);
  const av = document.createElement("div"); av.id = "simav"; av.textContent = "SIMULACRO: esta erupción no está ocurriendo"; wrap.append(av);
  const bar = document.createElement("div"); bar.id = "simbar"; wrap.append(bar);
  L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar);
  bar.innerHTML = `<div class="r"><b class="h" aria-live="off"></b><button type="button" class="p" data-a="jugar"></button><button type="button" data-a="menos" aria-label="Un paso atrás">◀</button><button type="button" data-a="mas" aria-label="Un paso adelante">▶</button><button type="button" data-a="nov" title="Ir a la próxima novedad del ejercicio">Novedad ⏭</button>
    <select aria-label="Velocidad"><option value="900">Lento</option><option value="350" selected>Normal</option><option value="110">Rápido</option></select></div><input type="range" min="0" step="1" value="0" aria-label="Tiempo del simulacro">`;
  new ResizeObserver(() => stage.style.setProperty("--simalto", bar.offsetHeight + 14 + "px")).observe(bar);
  box.innerHTML = `<div class="al" role="status"></div><div class="ul"></div><div class="cu"><h4>Sismicidad</h4><canvas width="620" height="156" role="img" aria-label="Sismograma simulado de 10 minutos"></canvas><div class="nt">Sismograma simulado, 10 minutos</div><div class="ps"></div>
    <h4>En el mapa</h4><div class="lgs"></div><h4>Alcance hasta este momento</h4><div class="afe"></div><h4>Todas las novedades</h4><ul class="nv"></ul>
    ${enlace ? `<h4>Compartir</h4><p class="nt">Mapa web de solo lectura, en 2D y 3D. Muestra la erupción, no los puntos del plan. No requiere cuenta ni enlaza al tablero.</p><button type="button" class="btn sm red" data-w="copiar">Copiar enlace</button> <a class="btn sm" data-w="abrir" target="_blank" rel="noopener">Abrir</a>` : ""}
    <details><summary>Datos del escenario (para quien dirige)</summary><div class="esc"></div></details></div>`;
  const $ = s => box.querySelector(s), rg = bar.querySelector("input"), sel = bar.querySelector("select");
  box.querySelector(".ul").setAttribute("aria-live", "polite");

  if (enlace) { const a = $("[data-w=abrir]"), b = $("[data-w=copiar]"); a.onpointerdown = a.onfocus = a.onclick = () => { a.href = direccion(sim); }; a.href = direccion(sim);
    b.onclick = async () => { const u = direccion(sim); try { await navigator.clipboard.writeText(u); b.textContent = "Enlace copiado"; setTimeout(() => { b.textContent = "Copiar enlace"; }, 2500); } catch { prompt("Copie el enlace:", u); } }; }

  // ---------- capas ----------
  for (const [n, z] of [["simceniza", 396], ["simrej", 398], ["simsis", 402]]) if (!map.getPane(n)) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = "none"; }
  const lienzo = document.createElement("canvas"); lienzo.width = I.w; lienzo.height = I.h; const g = lienzo.getContext("2d"), px = g.createImageData(I.w, I.h);
  // el lienzo va directo como capa, sin convertirlo en imagen a cada paso; _url solo se pide para la vista 3D
  const Rejilla = L.ImageOverlay.extend({_initImage(){ const c = this._image = lienzo; c.className = "leaflet-image-layer" + (this._zoomAnimated ? " leaflet-zoom-animated" : ""); c.style.imageRendering = "auto"; }});
  const rej = new Rejilla("", I.bounds, {pane:"simrej", opacity:.78}); Object.defineProperty(rej, "_url", {get:() => lienzo.toDataURL(), set(){}});
  const cen = L.layerGroup().addTo(map), sis = L.layerGroup().addTo(map), max = L.layerGroup(); rej.addTo(map);
  const pano = L.svg({pane:"simceniza"}), rSis = L.canvas({pane:"simsis", padding:.2});
  for (const z of Z.zonas) L.geoJSON(z.g, {pane:"simceniza", renderer:pano, interactive:false, style:{fill:false, color:z.id > 3 ? "#111" : z.id === 3 ? "#d50000" : z.id === 2 ? "#e07b00" : "#b3a500", weight:1.4, dashArray:"5 5", opacity:.85}}).addTo(max);
  const ver = {max:true, sis:true}, P3 = {};   // P3: lo último que se pintó, para la vista 3D max.addTo(map);
  const vol = L.marker(Z.centro, {interactive:false, keyboard:false, zIndexOffset:900, icon:L.divIcon({className:"simcol", iconSize:[22, 20], iconAnchor:[11, 12], html:""})}).addTo(map);
  // no se guarda en el plan: cada quien enciende lo suyo
  $(".lgs").innerHTML = `<div class="lg"><i style="background:rgb(${COL.cdp})"></i>Corrientes de densidad piroclástica</div><div class="lg"><i style="background:rgb(${COL.lahar})"></i>Lahares</div>
    <div class="lg"><i style="background:${COL.c3}88"></i>Ceniza y lapilli, más de 10 cm</div><div class="lg"><i style="background:${COL.c2}88"></i>Ceniza y lapilli, 1 a 10 cm</div><div class="lg"><i style="background:${COL.c1}88"></i>Ceniza, 0,5 mm a 1 cm</div>
    <div class="lg"><i style="border:2px solid #7b1fa2;border-radius:50%;width:14px;margin:0 3px"></i>Proyectiles balísticos</div>
    <label><input type="checkbox" data-c="sis" checked> Sismos simulados (color por profundidad)</label><label><input type="checkbox" data-c="max" checked> Zonas del mapa de amenaza del SGC (el máximo)</label>`;
  box.querySelectorAll("[data-c]").forEach(c => c.onchange = () => { ver[c.dataset.c] = c.checked; const l = {sis, max}[c.dataset.c]; c.checked ? l.addTo(map) : l.remove(); avisar(); });
  const avisar = () => alPintar?.({...P3, ver, lienzo, bounds:I.bounds, t:F[i], columna:columna(E, F[i]), centro:Z.centro});

  function preparar(){
    E = escenario(sim); F = E.F; const n = C.i.length; tC = new Float32Array(n); tL = new Float32Array(n); const mC = new Map(), mL = new Map();
    for (let j = 0; j < n; j++) { tC[j] = llegaCdp(E, C, j); tL[j] = llegaLahar(E, C, j); const q = I.lug[C.lug[j] - 1]; if (!q || !C.pob[j]) continue;
      if (tC[j] < (mC.get(q[1]) ?? Infinity)) mC.set(q[1], tC[j]); if (q[2] && tL[j] < (mL.get(q[1]) ?? Infinity)) mL.set(q[1], tL[j]); }
    // ---- novedades: lo que se les va contando a los participantes
    nov = [{t:F[0], x:"Comienza el ejercicio. Aumenta el número de sismos volcano-tectónicos, asociados a fracturamiento de roca."},
      {t:E.freatica, x:"Erupción freática menor: emisión de vapor y de una pequeña cantidad de ceniza cerca del cráter."}, {t:E.naranja, x:"Cambia a alerta naranja."},
      {t:E.domo - 60, x:"La emisión de SO₂ disminuye de forma repentina, mientras los sismos siguen aumentando."}, {t:E.domo, x:"Se observa un domo nuevo creciendo en el cráter."}, {t:E.crisis + 48, x:"Más sismos de largo periodo, menos profundos. La deformación se acelera."},
      ...E.previas.map((p, j) => ({t:p.t, x:`${j ? "Otra explosión" : "Primera explosión magmática"}, con una columna de ${num(p.col)} km.${j ? "" : " Cambia a alerta roja."}`})),
      {t:0, x:`Comienza la erupción principal. La columna sube a ${num(E.columna)} km y el viento la transporta hacia el ${rumbo(E.viento)}.`},
      ...E.pulsos.map(p => ({t:p.t, x:p.tipo === "domo" ? `Explosión y colapso de domos: corriente de densidad piroclástica hacia el ${rumbo(p.dir)}.` : "Colapso de la columna: corrientes de densidad piroclástica por los valles alrededor del volcán."})),
      ...[...mC].map(([m, t]) => ({t, x:`Las corrientes de densidad piroclástica llegan a zonas habitadas de ${m}.`})),
      ...E.lahares.map(l => ({t:l.t, x:l.guamo ? "Lahar secundario: el río Coello se desborda cerca de Payandé hacia el sur." : l.sec ? "Lluvia fuerte sobre los depósitos de ceniza: desciende un lahar secundario." : "Desciende un lahar por los ríos Toche, Bermellón y Coello."})),
      ...[...mL].map(([m, t]) => ({t, x:`El lahar llega a la zona urbana de ${m}.`})),
      {t:E.dura, x:"Termina la fase más intensa de la erupción. Continúan los sismos y la caída de ceniza."}, {t:E.baja, x:"La actividad disminuye. Cambia a alerta naranja."}]
      .filter(x => isFinite(x.t) && x.t >= F[0]).sort((x, y) => x.t - y.t);
    rg.max = F.length - 1;
    const selec = (k, ops) => `<select data-e="${k}" ${editar ? "" : "disabled"}>${ops.map(([v, n]) => `<option value="${v}" ${String(sim[k]) === String(v) ? "selected" : ""}>${n}</option>`).join("")}</select>`;
    $(".esc").innerHTML = `<p class="nt">El mapa del SGC muestra el máximo. Este escenario es menor y se genera al azar en cada simulacro.</p>
      <label class="s">Tamaño ${selec("tam", [["azar", "Al azar"], ...Object.entries(TAM)])}</label><label class="s">El viento transporta la ceniza hacia ${selec("viento", [["azar", "Al azar, casi siempre al occidente"], ...RUMBO.map((n, k) => [k * 45, "El " + n])])}</label>
      ${editar ? `<button type="button" class="btn sm" data-e="otro" style="margin:6px 0 10px">Generar otro escenario</button>` : ""}
      <dl>${tabla(E).map(([a, b, c]) => `<div><dt>${a}</dt><dd>${b}</dd><dd>${c}</dd></div>`).join("")}</dl>
      <p class="nt">SGC: Memoria explicativa del mapa de amenaza volcánica del volcán Cerro Machín, segunda versión (2026). Pinatubo 1991: USGS y PHIVOLCS, «Fire and Mud».</p>`;
    $(".esc").querySelectorAll("select").forEach(s => s.onchange = () => { sim[s.dataset.e] = s.value; guardar?.(); parar(); preparar(); ir(0); });
    const o = $("[data-e=otro]"); if (o) o.onclick = () => { sim.semilla = nuevo().semilla; guardar?.(); parar(); preparar(); ir(0); $(".cu").scrollTop = 0; }; }

  // ---------- un momento ----------
  const relTxt = t => { const m = Math.round((t - F[0]) * 60), d = Math.floor(m / 1440) + 1, h = Math.floor(m % 1440 / 60), mm = m % 60; return `Día ${d}, ${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`; };
  function ir(n){
    i = lim(Math.round(n), 0, F.length - 1); const t = F[i], s = E.S[i], al = ALERTA[alerta(E, t)], col = columna(E, t); rg.value = i; rg.setAttribute("aria-valuetext", relTxt(t)); bar.querySelector(".h").textContent = relTxt(t);
    const ab = $(".al"), k = al[2]; if (ab.dataset.k !== k) { ab.dataset.k = k; ab.style.background = al[0]; ab.style.color = al[1]; ab.innerHTML = `<b>${al[2]}</b><span>${al[3]}</span><small>Simulada. La alerta real la publica el SGC.</small>`; }
    // celdas alcanzadas
    const d = px.data; d.fill(0); let kC = 0, kL = 0, pC = 0, pL = 0; const lug = new Set();
    for (let j = 0; j < C.i.length; j++) { const c = tC[j] <= t, l = tL[j] <= t; if (!c && !l) continue; const o = 4 * C.i[j], q = c ? COL.cdp : COL.lahar; d[o] = q[0]; d[o + 1] = q[1]; d[o + 2] = q[2]; d[o + 3] = 255;
      if (c) { kC++; pC += C.pob[j]; } if (l) { kL++; if (!c) pL += C.pob[j]; } if (C.lug[j] && C.pob[j] > 0) lug.add(C.lug[j]); }
    g.putImageData(px, 0, 0); pintarCeniza(t); pintarSismos(t, s);
    vol.setIcon(L.divIcon({className:"simcol", iconSize:[22, 20], iconAnchor:[11, 12], html:`<svg width="22" height="20" aria-hidden="true"><path d="M11 1.5 21 18.5H1Z" fill="${col ? "#d50000" : "#111"}" stroke="#fff" stroke-width="1.6"/></svg><span>Volcán Cerro Machín${col >= 1 ? `<br>Columna: ${num(col)} km` : ""}</span>`}));
    sismograma(s, i); params(i);
    const km2 = I.km * I.km, por = {}; for (const x of lug) { const [n, m, u] = I.lug[x - 1]; const q = por[m] ||= {v:0, u:0}; u ? q.u = 1 : q.v++; }
    const redondo = n => n < 100 ? num(Math.round(n / 10) * 10) : num(Math.round(n / 100) * 100), dentro = enPeligro(t);
    $(".afe").innerHTML = (kC || kL ? `<div class="af"><b>${num(kC * km2)} km²</b><span>con corrientes de densidad piroclástica, donde viven unas ${redondo(pC)} personas</span><b>${num(kL * km2)} km²</b><span>con lahares, donde viven unas ${redondo(pL)} personas más</span></div>
      <p style="margin:8px 0 0">${Object.entries(por).sort((x, y) => y[1].u - x[1].u || y[1].v - x[1].v).map(([m, q]) => `<b>${esc(m)}</b>: ${[q.u && "zona urbana", q.v && `${q.v} ${q.v === 1 ? "vereda" : "veredas"}`].filter(Boolean).join(" y ")}`).join("; ")}.</p><div class="nt">Población GHSL 2025 en las celdas alcanzadas, sin evacuación. No incluye la caída de ceniza.</div>` : `<div class="nt">Todavía no hay corrientes de densidad piroclástica ni lahares.</div>`)
      + (dentro.length ? `<div class="ojo"><b>Dentro del área alcanzada:</b> ${dentro.map(esc).join(", ")}</div>` : "");
    const hoy = nov.filter(x => x.t <= t + 1e-6); if ($(".nv").dataset.n !== hoy.length + ":" + sim.semilla + sim.tam) { $(".nv").dataset.n = hoy.length + ":" + sim.semilla + sim.tam; $(".nv").innerHTML = hoy.slice().reverse().map((x, j) => `<li class="${j ? "" : "u"}"><time>${relTxt(x.t)}</time>${esc(x.x)}</li>`).join(""); $(".ul").innerHTML = `<b>${relTxt(hoy.at(-1).t)}.</b> ${esc(hoy.at(-1).x)}`; }
    avisar(); }
  // lo que el equipo puso en el plan (puesto de comando, refugios, recursos) y quedó dentro de lo alcanzado
  function enPeligro(t){ const [[S, W], [N, Ee]] = I.bounds, my = la => Math.log(Math.tan(Math.PI / 4 + la * rad / 2)), out = [];
    if (!enPeligro.p) { enPeligro.p = new Int32Array(I.w * I.h).fill(-1); C.i.forEach((c, j) => { enPeligro.p[c] = j; }); }
    for (const e of elementos?.() || []) { if (e.g?.t !== "pt") continue; const x = Math.floor((e.g.c[1] - W) / (Ee - W) * I.w), y = Math.floor((my(N) - my(e.g.c[0])) / (my(N) - my(S)) * I.h); if (x < 0 || y < 0 || x >= I.w || y >= I.h) continue;
      const j = enPeligro.p[y * I.w + x]; if (j >= 0 && (tC[j] <= t || tL[j] <= t)) out.push(nombre(e)); } return out; }
  function pintarCeniza(t){ cen.clearLayers();
    // explosiones pequeñas: ceniza fina cerca del volcán; erupción principal: la zona del SGC reducida, girada y hasta donde alcanzó a llegar el viento
    const capas = []; const chico = Math.max(0, t >= E.freatica ? 3 : 0, ...E.previas.map(p => t >= p.t ? Math.min((t - p.t) * E.kmh, p.col * 3) : 0));
    const f = t <= 0 ? 0 : E.fCeniza * Math.sqrt(lim(t / E.dura, 0, 1)), frente = t * E.kmh;
    for (const z of [1, 2, 3]) { const R = z === 1 ? Math.max(...ceniza[1].map(p => p[0])) : 0, m = Math.max(...ceniza[z].map(p => p[0])), pts = ceniza[z].map(([r, az]) => a(Math.max(Math.min(r * f, frente * (.35 + .65 * r / m)), z === 1 ? chico * r / R : 0), az - eje + E.viento));
      if (f * m > .3 || (z === 1 && chico)) capas.push([z, pts]); }
    P3.ceniza = capas.map(([z, pts]) => ({z, c:COL["c" + z], pts})); P3.balistico = t >= 0 ? E.balistico : 0;
    for (const [z, pts] of capas) L.polygon(pts, {pane:"simceniza", renderer:pano, interactive:false, color:COL["c" + z], weight:1.5, fillColor:COL["c" + z], fillOpacity:[0, .18, .26, .32][z]}).addTo(cen);
    if (t >= 0) L.circle(Z.centro, {radius:E.balistico * 1000, pane:"simceniza", renderer:pano, interactive:false, color:"#7b1fa2", weight:2.5, fill:false}).addTo(cen); }
  const profCol = p => p < 2 ? "#e53935" : p < 4 ? "#fb8c00" : "#1e88e5";
  function pintarSismos(t, s){ sis.clearLayers(); P3.sismos = []; const r = azar(sim.semilla + i * 977), n = Math.round(lim(s.vt / 3, 3, 70)), ab = t < 0 ? 4.5 - 3 * suave(E.crisis, 0, t) : 3;
    for (let k = 0; k < n; k++) { const m = s.mag - 2.4 * r() ** .45, p = Math.max(.2, s.prof + 2.4 * (r() - .5)), ll = a(ab * r() ** .7, 360 * r()); P3.sismos.push({ll, r:Math.max(1.6, 1.8 + 1.9 * m), c:profCol(p)}); L.circleMarker(ll, {pane:"simsis", renderer:rSis, interactive:false, radius:Math.max(1.6, 1.8 + 1.9 * m), color:"#fff", weight:.8, fillColor:profCol(p), fillOpacity:.9}).addTo(sis); } }

  // ---------- sismograma de 10 minutos ----------
  function sismograma(s, semi){ const cv = $("canvas"), c = cv.getContext("2d"), W = cv.width, H = cv.height, r = azar(sim.semilla + semi * 31), y = new Float32Array(W), seg = 600 / W;
    const trem = s.en / 100 * 30; let f = 0; for (let x = 0; x < W; x++) { f += .5 + .3 * r(); y[x] = (r() - .5) * 2 + trem * Math.sin(f) * (.5 + .5 * r()); }
    const pon = (n, amp, dur, per) => { for (let k = 0; k < n; k++) { const x0 = Math.floor(r() * W), A = amp * (.3 + 1.2 * r() ** 2); for (let x = x0; x < Math.min(W, x0 + dur * 5 / seg); x++) { const u = (x - x0) * seg; y[x] += A * Math.exp(-u / dur) * Math.sin(u * 6.283 / per + r() * (per < 2 ? 3 : .4)); } } };
    const cuantos = v => Math.floor(v / 144 + r()); pon(cuantos(s.vt), 12 + 9 * s.mag, 6, 1.7); pon(cuantos(s.lp), 22, 14, 5);
    c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.strokeStyle = "#dfe5ea"; c.lineWidth = 1; c.beginPath(); for (let m = 1; m < 10; m++) { c.moveTo(m * W / 10, 0); c.lineTo(m * W / 10, H); } c.stroke();
    c.strokeStyle = "#0b2a5b"; c.lineWidth = 1.3; c.beginPath(); for (let x = 0; x < W; x++) c.lineTo(x, H / 2 + lim(y[x], -H / 2 + 2, H / 2 - 2)); c.stroke(); }

  // ---------- parámetros con su historia: solo hasta el momento actual, para no contar lo que viene ----------
  const PM = [["vt", "Sismos volcano-tectónicos", " por día", 0], ["lp", "Sismos de largo periodo", " por día", 0], ["mag", "Magnitud máxima del día", "", 1], ["prof", "Profundidad media", " km", 1], ["en", "Energía sísmica, índice de 0 a 100", "", 0], ["so2", "Emisión de SO₂", " t/día", 0], ["def", "Deformación (inclinación)", " µrad", 0]];
  function params(n){ const t = F[n], paso = n ? t - F[n - 1] : 24, win = paso >= 20 ? 720 : paso >= .9 ? 72 : 6, i0 = Math.max(0, F.findIndex(x => x >= t - win)), T = win === 720 ? "30 días" : win === 72 ? "3 días" : "6 horas";
    $(".ps").innerHTML = PM.map(([k, nn, u, d]) => { const ps = []; let mx = -1e9, mn = 1e9; for (let j = i0; j <= n; j++) { const v = E.S[j][k]; if (!isFinite(v)) continue; ps.push([(F[j] - t + win) / win * 300, v]); mx = Math.max(mx, v); mn = Math.min(mn, v); }
      if (k !== "def") mn = 0; const h = mx - mn || 1, v = E.S[n][k], v2 = !isFinite(v) ? "sin medición" : (["vt", "lp"].includes(k) ? num(v) : k === "so2" ? num(Math.round(v / 50) * 50) : num(v, d)) + u;
      return `<div class="pm"><span>${nn}</span><b>${v2}</b><svg viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true"><path d="${ps.map(([x, y], j) => (j ? "L" : "M") + x.toFixed(1) + " " + (28 - (y - mn) / h * 25).toFixed(1)).join("")}" fill="none" stroke="#c8102e" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg></div>`; }).join("") + `<div class="nt">Gráficas de los últimos ${T}. Valores ficticios, generados para el ejercicio.</div>`; }

  // ---------- reproducir ----------
  const bj = bar.querySelector("[data-a=jugar]"), txt = () => { bj.textContent = tocando ? "Pausar" : "Reproducir"; };
  function parar(){ clearTimeout(tocando); tocando = 0; txt(); }
  function tocar(){ if (i >= F.length - 1) ir(0); const paso = () => { if (i >= F.length - 1) return parar(); ir(i + 1); tocando = setTimeout(paso, +sel.value); }; tocando = setTimeout(paso, 300); txt(); }
  bj.onclick = () => tocando ? parar() : tocar(); rg.oninput = () => { parar(); ir(+rg.value); };
  bar.querySelector("[data-a=menos]").onclick = () => { parar(); ir(i - 1); }; bar.querySelector("[data-a=mas]").onclick = () => { parar(); ir(i + 1); };
  bar.querySelector("[data-a=nov]").onclick = () => { parar(); const x = nov.find(x => x.t > F[i] + 1e-6); ir(x ? F.findIndex(f => f >= x.t - 1e-6) : F.length - 1); };
  preparar(); ir(0); txt(); setTimeout(() => map.invalidateSize(), 50); if (jugar) tocar();
  return {ir, parar, tocar, tomar:() => ({E, F, i, nov, tC, tL, C, I}), refrescar:() => ir(i), encuadre:L.latLngBounds(I.bounds), convenciones:[{c:`rgb(${COL.cdp})`, f:.78, n:"Simulacro: corrientes de densidad piroclástica"}, {c:`rgb(${COL.lahar})`, f:.78, n:"Simulacro: lahares"}, {c:COL.c3, f:.3, n:"Simulacro: ceniza y lapilli, más de 10 cm"}, {c:COL.c2, f:.3, n:"Simulacro: ceniza y lapilli, 1 a 10 cm"}, {c:COL.c1, f:.3, n:"Simulacro: ceniza, 0,5 mm a 1 cm"}]};
}

// de dónde sale cada dato del escenario
function tabla(E){ const S = p => `SGC, p. ${p}`, X = "Supuesto del ejercicio", c = E.pulsos.filter(p => p.tipo === "columna"), l = E.lahares[0];
  return [["Tamaño", TAM[E.tam], `Al azar. ${S(9)}: IEV de hasta 5`], ["Altura de la columna", num(E.columna) + " km", `Sorteada. ${S(42)}: hasta 27 km`], ["Volumen de ceniza y lapilli", num(E.vol, 2) + " km³", `Al azar. ${S(42)}: 1,6 km³`],
    ["Viento hacia", rumbo(E.viento) + ", " + num(E.kmh) + " km/h", `${S(43)}: predomina al occidente. Velocidad: supuesto`], ["Zonas de ceniza", num(E.fCeniza * 100) + " % del tamaño del SGC", "Las del SGC, reducidas según el volumen y giradas con el viento"],
    ["Proyectiles balísticos", num(E.balistico, 1) + " km de radio", `Al azar. ${S(45)}: 7 km`], ["Colapso de domos", "H/L " + num(E.pulsos.find(p => p.tipo === "domo").mu, 2), `Cono de energía. ${S(36)}: fricción de 18° (0,32), hasta 5,5 km al sureste`],
    ...(c.length ? [["Colapso de columna", `${c.length} ${c.length === 1 ? "vez" : "veces"}, H/L ${num(Math.min(...c.map(p => p.mu)), 2)}`, `Cono de energía desde 500 m. ${S(37)}: mínimo 0,18 y hasta 700 m`]] : []),
    ["Primer lahar", `${num(l.km)} km, ${num(l.kmh)} km/h`, `Al azar. ${S(31)}: promedio 30 km/h; ${S(48)}: más de 100 km`], ["Lahares secundarios", String(E.lahares.length - 1), `${S(38)}: durante varios años después. Fechas: supuesto`],
    ["Señales antes de la erupción", E.dias + " días", `Las señales: ${S("46 y 47")}. Orden y tiempos: como en el Pinatubo, 1991`], ["Cifras de sismos, SO₂ y deformación", "simuladas", X]]; }
return {nuevo, abrir, escenario, tabla, direccion};
})();
