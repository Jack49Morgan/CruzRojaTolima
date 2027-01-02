/* 🪣 «¿Cuánta agua es?» del Visor de lluvia 3D (Jack 2027-01-02), after "How much rain is that?" of rainsimulator.com: what a rain in mm means, in litres, with a
   drawing that rains at that strength. It takes over the right panel, as «¿A dónde va el agua?» does, and follows the time bar.
     Escribir · mm/h × time, or a total and its time, typed by the person
     Punto    · the marked point: NOAA's satellite sum (Últimas 24 horas) or IDEAM's model (Pronóstico), the same figures as the normal panel
     Cuenca   · the satellite rain of lluvia-cuencas.js over the whole cuenca
   Arithmetic only: 1 mm = 1 litre on each m². The words weak to torrential are AEMET's scale (Manual de uso de términos meteorológicos, 2015); IDEAM publishes none in
   mm/h. The normal of the month is IDEAM's 1991-2020 (data/normales-ideam.json), of the nearest station that has one. The sizes used to compare are written next to them.
   DRAWN: the drops and the sound only grow with the mm/h; the glass is to the scale of its own marks.
   Usage: const A = CuantaAgua.crear(V) (V: what the viewer lends, see visor-lluvia.js) → {abierto, abrir(source), cerrar(), cuenca(k), lado(el)}; any button with data-ag="p" or "c12" opens it */
const CuantaAgua = (() => {
"use strict";
const H = 36e5;
const ESCALA = [[0, "Débil", "hasta 2", "#a9cdf5"], [2, "Moderada", "2 a 15", "#5a9bd6"], [15, "Fuerte", "15 a 30", "#2a63b0"], [30, "Muy fuerte", "30 a 60", "#55409c"], [60, "Torrencial", "más de 60", "#a12a86"]];   // AEMET: the top of each class belongs to it
const clase = r => { let k = 0; ESCALA.forEach((e, i) => { if (i && r > e[0]) k = i; }); return k; };
const AREAS = [[1, "1 m²"], [50, "Techo, 50 m²"], [7140, "Cancha de fútbol"], [10000, "1 hectárea"]], TIEMPOS = [[15, "15 min"], [30, "30 min"], [60, "1 h"], [1440, "24 h"]];
const COSAS = [[2.5e6, "piscina olímpica", "piscinas olímpicas", "2.500 m³ cada una"], [1e4, "carrotanque", "carrotanques", "10.000 litros cada uno"], [1e3, "tanque", "tanques", "1.000 litros cada uno"], [10, "balde", "baldes", "10 litros cada uno"]];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const TOPE = 150, aBarra = r => Math.round(100 * Math.sqrt(Math.min(r, TOPE) / TOPE)), deBarra = b => { const r = TOPE * (b / 100) ** 2; return r < 10 ? Math.round(r * 2) / 2 : Math.round(r); };   // finer where it rains less
const CSS = `[data-ic=vaso]{--ic:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 3v16a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V3M6 13h12M6 8h3'/%3E%3C/svg%3E")}
.ag .seg{display:flex;margin:10px 0}.ag .seg button{flex:1;padding:8px 4px}.ag-esc{position:relative;border-radius:10px;overflow:hidden;margin:10px 0 0;background:#8fa6b8}.ag-esc canvas{display:block;width:100%;height:190px}
.ag-fu{position:absolute;left:10px;top:9px;color:#fff;font:600 20px/1.15 var(--cond);text-shadow:0 1px 3px #0009;max-width:66%}.ag-fu small{display:block;font:500 13px/1.3 var(--sans)}.ag-so{position:absolute;left:10px;bottom:9px;padding:5px 10px;font-size:13px}.ag-so[aria-pressed=true]{background:var(--navy);color:#fff}
.ag .gran{flex-wrap:wrap;gap:2px 9px}.ag-l{display:grid;grid-template-columns:96px 1fr;gap:6px 8px;align-items:center;margin:8px 0}.ag-l input,.ag-l select,.ag>.ag-e>select{width:100%;min-width:0;border:1px solid #b9c2bf;border-radius:7px;background:#fff;padding:7px 8px}.ag-l input[type=range]{padding:0;grid-column:1/-1;accent-color:var(--navy);height:26px;margin:0}.ag-u{display:flex;gap:6px;align-items:center}.ag-u span{flex:none;color:var(--muted)}.ag-u select{width:auto;flex:none}
.ag-ch{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px}.ag-ch .b{padding:5px 9px;font-size:13px;font-weight:500}.ag-ch .b[aria-pressed=true]{background:var(--navy);color:#fff;border-color:var(--navy)}
.ag-k{display:grid;grid-template-columns:repeat(5,1fr);gap:2px;margin:6px 0}.ag-k div{font-size:12px;line-height:1.25;text-align:center;color:var(--muted);border-top:9px solid var(--k);padding-top:4px}.ag-k .si{color:var(--navy);font-weight:600;border-top-width:15px;margin-top:-6px}.ag-k small{display:block;font-size:12px;font-weight:400}
@media (pointer:coarse){.ag-ch .b,.ag-so{min-height:38px}}`;

function crear(V){
  const {S, esc, num, mmT, hora, dia} = V, sf = document.createElement("style"); sf.textContent = CSS; document.head.append(sf);
  let G = {}; try { G = JSON.parse(localStorage.getItem("satTolima.visor.agua")) || {}; } catch {}
  const ok = (v, a, b, d) => v >= a && v <= b ? +v : d;
  const E = {de:"e", como:G.como === "t" ? "t" : "f", r:ok(G.r, 0, 600, 30), mm:ok(G.mm, 0, 2000, 50), min:ok(G.min, 1, 43200, 60), u:G.u === "min" ? "min" : "h", area:ok(G.area, .1, 1e9, 50), hp:24, hf:24, hc:24, c:0};
  const guardar = () => { try { localStorage.setItem("satTolima.visor.agua", JSON.stringify({como:E.como, r:E.r, mm:E.mm, min:E.min, u:E.u, area:E.area})); } catch {} };
  let abierto = false, firma = "", turno = 0, X = null, NOR = null;
  const raiz = document.createElement("div"); raiz.className = "ag";
  raiz.innerHTML = `<button type="button" class="b" data-agx="x">← Volver</button><h2 style="margin-top:10px">¿Cuánta agua es?</h2><p class="sub">Un milímetro de lluvia es un litro de agua en cada metro cuadrado.</p>
    <div class="seg" role="group" aria-label="Qué lluvia">${[["e", "Escribir"], ["p", "Punto"], ["c", "Cuenca"]].map(([k, n]) => `<button type="button" data-agx="d${k}">${n}</button>`).join("")}</div>
    <div class="ag-esc"><canvas aria-hidden="true"></canvas><div class="ag-fu"></div><button type="button" class="b ag-so" data-agx="s" aria-pressed="false">Escuchar la lluvia</button></div><div class="ag-t" aria-live="polite"></div><div class="ag-e"></div><div class="ag-r"></div>`;
  const q = s => raiz.querySelector(s), cv = q("canvas");

  // ---------- what rain it is → {mm, h, pico (mm/h), txt, pie, km2} or {no: why there is none} ----------
  const horasTxt = h => h < 1 ? `${num(h * 60)} min` : `${num(h, h % 1 ? 1 : 0)} h`;
  function escrita(){ const h = E.min / 60, mm = E.como === "f" ? E.r * h : E.mm, r = mm / h; return {mm, h, pico:r, cuando:"", txt:`${num(r, r < 9.95 && r % 1 ? 1 : 0)} mm/h durante ${horasTxt(h)}`, pie:E.como === "f" ? "Si llueve todo el tiempo con la misma intensidad." : "Intensidad promedio. Casi siempre hay momentos de lluvia más intensa."}; }
  function punto(){ if (!S.pt) return {no:"marca"}; const {la, lo} = S.pt;
    if (S.modo === "pas") { const P = V.periodo(E.hp), i = V.celda(la, lo), s = V.sumas(); if (!P || !s) return {no:"Cargando los datos…"}; const mm = i < 0 ? NaN : P.c(i); if (!isFinite(mm)) return {no:"El satélite no tiene datos para este punto en estas horas."};
      let mx = 0, t = 0; s.fs.forEach((f, k) => { if (f.ms <= P.desde || f.ms > P.hasta) return; const r = 6 * (s.s[k][i] - (k ? s.s[k - 1][i] : 0)); if (r > mx) { mx = r; t = f.ms; } });
      return {mm, h:P.horas, pico:mx, hasta:P.hasta, cuando:mx >= .1 ? `máxima intensidad, a las ${hora(t)} del ${dia(t)}` : "", txt:`${esc(S.pt.n)}. Estimado por el satélite de NOAA, del ${dia(P.desde)}, ${hora(P.desde)}, al ${dia(P.hasta)}, ${hora(P.hasta)}.`, mal:P.faltan ? `Faltan ${P.faltan} de ${Math.round(P.horas * 6)} imágenes. El total real puede ser mayor.` : P.corto ? "La copia guarda solo 24 h: el periodo es más corto." : ""}; }
    const w = V.previsto(la, lo, E.hf); if (!w) return {no:"El modelo del IDEAM no tiene datos para este punto en estas horas."}; let mx = 0, t = 0; w.v.forEach((v, k) => { if (v > mx) { mx = v; t = w.t0 + k * H; } });
    return {mm:w.v.reduce((a, b) => a + b, 0), h:E.hf, pico:mx, hasta:w.t0 + E.hf * H, prev:true, cuando:mx >= .1 ? `la hora más lluviosa, desde las ${hora(t)} del ${dia(t)}` : "", txt:`${esc(S.pt.n)}. Pronóstico del modelo del IDEAM para las próximas ${E.hf} h.`}; }
  async function cuenca(){ const L = window.LluviaCuencas; await L.abrir(); const C = L.info.cuencas[E.c], a = V.finCuenca(), s = await L.series(a - E.hc * H, a, H), v = s.mm.map(m => L.toda(m, E.c)), mm = v.reduce((x, y) => x + y, 0); let k = 0; v.forEach((x, i) => { if (x > v[k]) k = i; }); const n = s.hay.reduce((x, y) => x + y, 0), pide = E.hc * 6;
    if (!n) return {no:"No hay imágenes del satélite en estas horas."};
    return {mm, h:E.hc, pico:v[k], hasta:a, km2:C.km2, cuando:v[k] >= .1 ? `la hora más lluviosa, desde las ${hora(s.de + k * H)} del ${dia(s.de + k * H)}` : "", txt:`Cuenca ${esc(C.n)}, ${num(C.km2)} km² en el Tolima. Promedio estimado por satélite, del ${dia(s.de)}, ${hora(s.de)}, al ${dia(a)}, ${hora(a)}.`, mal:n < pide ? `Faltan ${num(pide - n)} de ${num(pide)} imágenes. El total real puede ser mayor.` : ""}; }

  // ---------- what the person chooses ----------
  const chips = (L, k, v) => `<div class="ag-ch">${L.map(([x, n]) => `<button type="button" class="b" data-agx="${k}${x}" aria-pressed="${x === v}">${n}</button>`).join("")}</div>`;
  const ops = (L, v) => L.map(([k, n]) => `<option value="${k}"${String(k) === String(v) ? " selected" : ""}>${n}</option>`).join("");
  const areaHtml = () => `<label for="ag-area">Área</label><div class="ag-u"><input id="ag-area" data-ag-i="area" type="number" inputmode="decimal" min="0.1" step="any" value="${E.area}"><span>m²</span></div>${chips(AREAS, "a", E.area)}`;
  const enU = () => +(E.u === "h" ? E.min / 60 : E.min).toFixed(2);
  function entradas(){ const pas = S.modo === "pas", cu = window.LluviaCuencas?.info?.cuencas; let h = "";
    if (E.de === "e") h = `<select data-ag-i="como" aria-label="Qué sabe de la lluvia">${ops([["f", "Conozco la intensidad"], ["t", "Conozco el total de lluvia"]], E.como)}</select><div class="ag-l">`
      + (E.como === "f" ? `<label for="ag-r">Fuerza</label><div class="ag-u"><input id="ag-r" data-ag-i="r" type="number" inputmode="decimal" min="0" max="600" step="any" value="${E.r}"><span>mm/h</span></div><input type="range" data-ag-i="barra" min="0" max="100" value="${aBarra(E.r)}" aria-label="Fuerza de la lluvia">` : `<label for="ag-mm">Lluvia total</label><div class="ag-u"><input id="ag-mm" data-ag-i="mm" type="number" inputmode="decimal" min="0" max="2000" step="any" value="${E.mm}"><span>mm</span></div>`)
      + `<label for="ag-t">Tiempo</label><div class="ag-u"><input id="ag-t" data-ag-i="t" type="number" inputmode="decimal" min="0" step="any" value="${enU()}"><select data-ag-i="u" aria-label="Unidad de tiempo">${ops([["min", "minutos"], ["h", "horas"]], E.u)}</select></div>${chips(TIEMPOS, "t", E.min)}${areaHtml()}</div>`;
    else if (E.de === "p") h = S.pt ? `<div class="ag-l"><label for="ag-h">Periodo</label><select id="ag-h" data-ag-i="${pas ? "hp" : "hf"}">${ops(pas ? [[1, "Última hora"], [3, "Últimas 3 h"], [6, "Últimas 6 h"], [12, "Últimas 12 h"], [24, "Últimas 24 h"]] : [[6, "Próximas 6 h"], [24, "Próximas 24 h"], [48, "Próximas 48 h"], [72, "Próximas 72 h"], [120, "Próximos 5 días"]], pas ? E.hp : E.hf)}</select>${areaHtml()}</div>` : "";
    else h = `<div class="ag-l"><label for="ag-c">Cuenca</label><select id="ag-c" data-ag-i="c">${cu ? ops(cu.map((x, k) => [k, esc(x.n)]).sort((a, b) => a[1].localeCompare(b[1], "es")), E.c) : "<option>Cargando…</option>"}</select><label for="ag-hc">Periodo</label><select id="ag-hc" data-ag-i="hc">${ops([[6, "Últimas 6 h"], [24, "Últimas 24 h"], [48, "Últimas 48 h"], [72, "Últimas 72 h"], [168, "Última semana"]], E.hc)}</select></div>${pas ? "" : `<p class="sub">Por cuenca solo hay datos de lluvia ya registrada, no pronóstico.</p>`}`;
    q(".ag-e").innerHTML = h; raiz.querySelectorAll("[data-agx^=d]").forEach(b => b.setAttribute("aria-pressed", b.dataset.agx === "d" + E.de)); }

  // ---------- the answer ----------
  const litros = l => l >= 1e6 ? V.m3(l / 1e3) : `${num(l, l < 9.95 && l % 1 > .04 ? 1 : 0)} ${Math.abs(l - 1) < .05 ? "litro" : "litros"}`;
  function comoQue(l){ const c = COSAS.find(x => l >= 2 * x[0]); if (!c) return ""; const n = l / c[0], r = n < 9.5 ? Math.round(n * 2) / 2 : n < 100 ? Math.round(n) : n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100; return `Como ${num(r, r % 1 ? 1 : 0)} ${c[2]} (${c[3]}).`; }
  function normal(x){ if (!x.hasta || !S.pt || E.de !== "p" || x.mm < 1) return ""; if (!NOR) { NOR = {}; fetch("data/normales-ideam.json").then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).then(j => { NOR = j.lluvia; refrescar(); }).catch(e => console.warn("normales", e)); return ""; }
    const s = V.estaciones().filter(s => NOR[s.k]).map(s => ({s, d:V.km(S.pt.la, S.pt.lo, s.lat, s.lon)})).sort((a, b) => a.d - b.d)[0]; if (!s || s.d > 20) return ""; const k = new Date(x.hasta - 5 * H).getUTCMonth(), n = NOR[s.s.k].mm[k], p = 100 * x.mm / n;
    return `<h3>Comparación con un mes normal</h3><p>${x.prev ? "Sería" : "Es"} el <b>${p < 1 ? "1 % o menos" : `${num(p)} %`}</b> de lo que cae en todo un ${MESES[k]} normal en ${esc(s.s.n)}, la estación con ese dato más cercana (a ${num(s.d, s.d < 10 ? 1 : 0)} km): ${num(n)} mm.</p><p class="sub">Normal del IDEAM, 1991 a 2020. En otra altitud puede ser distinta.</p>`; }
  function pintar(x){ X = x; const f = q(".ag-fu"), r = q(".ag-r"); q(".ag-esc").hidden = q(".ag-t").hidden = !!x.no; suena();
    if (x.no) { r.innerHTML = x.no === "marca" ? `<p>Marque en el mapa el punto que quiere consultar.</p><button type="button" class="b p" data-agx="m">Marcar un punto</button>` : `<p class="sub">${x.no}</p>`; return; }
    const k = clase(x.pico), seco = x.mm < .05, m2 = x.km2 ? x.km2 * 1e6 : E.area, l = (E.de === "p" ? +x.mm.toFixed(x.mm < 9.95 ? 1 : 0) : x.mm) * m2, pr = v => num(v, v < 9.95 && v >= .05 && v % 1 > .04 ? 1 : 0);
    f.innerHTML = seco ? "Sin lluvia" : `${ESCALA[k][1]}, ${pr(x.pico)} mm/h${x.cuando ? `<small>${x.cuando}</small>` : ""}`;
    q(".ag-t").innerHTML = `<div class="gran"><b>${E.de === "e" ? `${pr(x.mm)} mm` : mmT(x.mm)}</b><span>${litros(x.mm)} en cada metro cuadrado</span></div><p>${x.km2 ? `En toda la cuenca: <b>${V.m3(l / 1e3)}</b> de agua.` : `En ${num(E.area, E.area % 1 ? 1 : 0)} m²: <b>${litros(l)}</b>.`} ${comoQue(l)}</p>`;
    r.innerHTML = `${x.mal ? `<p class="mal">${x.mal}</p>` : ""}<p class="sub">${x.txt}${x.pie ? `. ${x.pie}` : ""}</p>`
      + (E.de === "e" || x.mm < .05 ? "" : `<button type="button" class="b" data-agx="c">Probar con otros valores</button>`) + normal(x)
      + `<h3>Intensidad de la lluvia</h3><div class="ag-k">${ESCALA.map((e, i) => `<div style="--k:${e[3]}"${i === k && !seco ? ` class="si"` : ""}>${e[1]}<small>${e[2]}</small></div>`).join("")}</div><p class="sub">En mm por hora. Escala de la AEMET, el servicio meteorológico de España; no es un umbral de alerta. No se encontró una escala del IDEAM en mm/h.</p>`
      + `<h3>Qué muestra esta herramienta</h3><p class="sub">Es el agua que cae, antes de escurrir, infiltrarse o evaporarse. La animación y el sonido aumentan con los mm/h: no son una grabación. El vaso está a la escala de sus marcas.</p>`; }
  async function refrescar(){ if (!abierto) return; const yo = ++turno, f = [E.de, E.como, S.modo, !!S.pt, !!window.LluviaCuencas?.info].join(); if (f !== firma) { firma = f; entradas(); }
    if (E.de !== "c") return pintar(E.de === "e" ? escrita() : punto());
    let x; try { x = await cuenca(); } catch (e) { console.warn("cuenca", e); x = {no:"No se pudo leer la lluvia por cuenca. Intente de nuevo en unos minutos."}; } if (yo !== turno || !abierto) return; if (!firma.endsWith("true") && window.LluviaCuencas.info) { firma = ""; return refrescar(); } pintar(x); }

  // ---------- the drawing: drops by mm/h and a glass that fills up to the mm ----------
  const MARCAS = [10, 25, 50, 100, 200, 400, 800, 2000], D = Array.from({length:460}, () => ({x:Math.random(), y:Math.random(), z:.45 + Math.random() * .55})); let cuadro = 0, antes = 0, nivel = 0, fuerza = 0, visible = false;
  function dibujar(t){ cuadro = 0; if (!visible || !X || X.no) return; const w = cv.clientWidth, h = cv.clientHeight, dp = Math.min(devicePixelRatio || 1, 2); if (!w) return; if (cv.width !== Math.round(w * dp) || cv.height !== Math.round(h * dp)) { cv.width = Math.round(w * dp); cv.height = Math.round(h * dp); }
    const g = cv.getContext("2d"), da = Math.min(.3, Math.max(0, (t - antes) / 1000 || 0)), dt = Math.min(.05, da); antes = t; const ir = V.calma ? 1 : Math.min(1, da * 3.5); fuerza += (X.pico - fuerza) * ir; nivel += (X.mm - nivel) * ir; const r = fuerza < .1 ? 0 : fuerza, os = Math.min(1, Math.sqrt(r / 80)), suelo = h - 20;
    g.setTransform(dp, 0, 0, dp, 0, 0); const mez = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * os)).join(), c = g.createLinearGradient(0, 0, 0, h); c.addColorStop(0, `rgb(${mez([104, 138, 166], [38, 52, 70])})`); c.addColorStop(1, `rgb(${mez([176, 198, 212], [98, 116, 132])})`); g.fillStyle = c; g.fillRect(0, 0, w, h);
    g.fillStyle = `rgb(${mez([104, 124, 100], [62, 78, 72])})`; g.fillRect(0, suelo, w, h - suelo);
    const n = r ? Math.min(D.length, Math.round(14 * r ** .75)) : 0, v = 1.1 + 1.1 * os, la = 7 + 17 * os; g.lineCap = "round";
    for (let i = 0; i < n; i++) { const d = D[i]; if (!V.calma) { d.y += dt * v * d.z; if (d.y > 1) { d.y -= 1; d.x = Math.random(); } } const fin = suelo + (h - suelo) * (d.z - .45) * 1.5, y = d.y * fin, x = d.x * w; g.strokeStyle = `rgba(226,238,248,${.25 + .5 * d.z})`; g.lineWidth = .7 + d.z * (.6 + .7 * os); g.beginPath(); g.moveTo(x, y - la * d.z); g.lineTo(x - 1.5 * d.z, y); g.stroke(); if (d.y > .95) { g.lineWidth = .8; g.beginPath(); g.ellipse(x, fin, 2 + 5 * d.z * (d.y - .95) * 20, 1.6, 0, 0, 7); g.stroke(); } }
    // the glass, in front
    const tope = MARCAS.find(m => X.mm <= m * .96) || X.mm * 1.1, gw = 44, x0 = w - gw - 14, y1 = suelo + 8, y0 = 24, al = y1 - y0 - 4, yn = y1 - 3 - al * Math.min(1, nivel / tope);
    g.fillStyle = "#ffffff38"; g.fillRect(x0, y0, gw, y1 - y0); if (nivel > .05) { g.fillStyle = "#1f6fc4d9"; g.fillRect(x0 + 2, yn, gw - 4, y1 - 2 - yn); g.fillStyle = "#9fd0f5"; g.fillRect(x0 + 2, yn, gw - 4, 1.5); }
    g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0 - 4); g.lineTo(x0, y1); g.lineTo(x0 + gw, y1); g.lineTo(x0 + gw, y0 - 4); g.stroke();
    g.font = '600 12px "IBM Plex Sans",system-ui,sans-serif'; g.textAlign = "right"; g.lineWidth = 3; g.strokeStyle = "#1d2b3acc"; g.fillStyle = "#fff"; for (let k = 0; k <= 4; k++) { const y = y1 - 3 - al * k / 4, e = tope * k / 4, s = num(e, e % 1 ? 1 : 0) + (k === 4 ? " mm" : ""); g.fillRect(x0, y - .7, k % 2 ? 7 : 11, 1.4); if (k % 2 === 0) { g.strokeText(s, x0 - 5, y + 4); g.fillText(s, x0 - 5, y + 4); } }
    if (!V.calma) pide(); }
  const pide = () => { if (!cuadro && visible) cuadro = requestAnimationFrame(dibujar); };
  new IntersectionObserver(e => { visible = e.at(-1).isIntersecting; if (visible) { antes = performance.now(); pide(); } else if (!raiz.offsetParent) callar(); }).observe(cv);

  // ---------- the sound: filtered noise, only when asked ----------
  let A = null;
  function suena(){ if (V.calma) pide(); if (!A) return; const r = X && !X.no && X.pico >= .1 ? X.pico : 0, t = A.c.currentTime, k = Math.min(1, Math.sqrt(r / 80)); A.g.gain.setTargetAtTime(r ? .03 + .32 * k : 0, t, .25); A.f.frequency.setTargetAtTime(5200 - 2600 * k, t, .25); A.a.frequency.setTargetAtTime(900 - 750 * k, t, .25); }
  const botonS = () => { const b = q(".ag-so"); b.setAttribute("aria-pressed", !!A); b.textContent = A ? "Quitar el sonido" : "Escuchar la lluvia"; };
  function callar(){ if (!A) return; const a = A; A = null; a.c.close().catch(() => {}); botonS(); }
  function sonar(){ if (A) return callar(); const K = window.AudioContext || window.webkitAudioContext; if (!K) return; const c = new K(), b = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (.55 + (Math.random() < .002 ? 1.2 : 0));
    const s = c.createBufferSource(), a = c.createBiquadFilter(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; a.type = "highpass"; f.type = "lowpass"; g.gain.value = 0; s.connect(a).connect(f).connect(g).connect(c.destination); s.start(); c.resume?.(); A = {c, a, f, g}; botonS(); suena(); }
  document.addEventListener("visibilitychange", () => { if (document.hidden) callar(); });

  // ---------- open, close, touch ----------
  const boton = () => document.getElementById("bagua")?.setAttribute("aria-pressed", abierto);
  function abrir(de){ V.antes(); if (de) { E.de = de[0]; if (de[0] === "c") E.c = +de.slice(1); if (de[0] === "p") { const h = V.horas(); if (S.modo === "pas") E.hp = h; else E.hf = h; } } else E.de = S.pt ? "p" : "e"; abierto = true; firma = ""; nivel = fuerza = 0; boton(); V.hoja("der", true); V.lado(true); document.getElementById("der").scrollTop = 0; }
  function cerrar(){ if (!abierto) return; abierto = false; turno++; callar(); boton(); raiz.remove(); V.lado(true); }
  document.addEventListener("click", e => { const o = e.target.closest("[data-ag]"); if (o) return abrir(o.dataset.ag); const b = e.target.closest("[data-agx]"); if (!b) return; const d = b.dataset.agx, v = d.slice(1);
    if (d === "x") return cerrar(); if (d === "s") return sonar(); if (d === "m") { V.hoja("", false); return V.marcar(true); }
    if (d === "c") { const r = X; E.como = "t"; E.mm = +r.mm.toFixed(1); E.min = Math.round(r.h * 60); E.u = "h"; E.de = "e"; guardar(); }
    else if (d[0] === "d") { E.de = v; if (v === "c" && S.cuc >= 0) E.c = S.cuc; } else if (d[0] === "a") { E.area = +v; guardar(); } else if (d[0] === "t") { E.min = +v; E.u = E.min < 60 ? "min" : "h"; guardar(); }
    firma = ""; refrescar(); raiz.querySelector(`[data-agx="${d}"]`)?.focus({preventScroll:true}); });
  const toca = e => { const k = e.target.dataset?.agI; if (!k) return; const v = e.target.value, n = parseFloat(v), es = e.target.tagName === "SELECT"; if ((e.type === "change") !== es) return;
    if (k === "como") { E.como = v; } else if (k === "u") { E.u = v; firma = ""; } else if (k === "barra") { E.r = deBarra(n); q("#ag-r").value = E.r; } else if (es) E[k] = n;
    else if (k === "t") { const m = E.u === "h" ? n * 60 : n; if (!(m >= 1 && m <= 43200)) return; E.min = m; } else { const L = {r:[0, 600], mm:[0, 2000], area:[.1, 1e9]}[k]; if (!(n >= L[0] && n <= L[1])) return; E[k] = n; if (k === "r") q("[data-ag-i=barra]").value = aBarra(n); }
    raiz.querySelectorAll(".ag-ch .b").forEach(b => { const d = b.dataset.agx; b.setAttribute("aria-pressed", +d.slice(1) === (d[0] === "a" ? E.area : E.min)); }); guardar(); refrescar(); };
  raiz.addEventListener("input", toca); raiz.addEventListener("change", toca);
  document.getElementById("bagua")?.addEventListener("click", () => abierto ? (cerrar(), V.hoja("der", false)) : abrir());
  return {get abierto(){ return abierto; }, get dato(){ return X; }, estado:E, abrir, cerrar, cuenca:k => { E.de = "c"; E.c = k; firma = ""; refrescar(); }, lado(el){ if (raiz.parentNode !== el || el.childNodes.length > 1) el.replaceChildren(raiz); return refrescar(); }}; }
return {crear, clase, ESCALA};
})();
