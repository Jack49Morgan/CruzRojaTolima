// 🌆 Islas de calor de Ibagué (calor-urbano.html, solo Jack por ahora). Los datos los arma tools/calor_urbano.py:
//   data/calor-urbano/resumen.json   cifras, pruebas del modelo, efectos, hora por hora
//   data/calor-urbano/malla.bin.gz   planos de 1 byte en Web Mercator (0 = sin dato; valor = lo + (b-1)/254·(hi-lo))
//   data/calor-urbano/sol.bin.gz     horas de sol en la calle, celdas de 10 m
//   data/calor-urbano/barrios.json   [{d:[nombre, comuna, exceso, suelo, árboles %, edificado %, sol h, altura, personas, ha], g}]
// Todo es temperatura de la SUPERFICIE (techos, vías, copas) a media mañana; no es la temperatura del aire.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const $ = s => document.querySelector(s), esc = IncUtil.esc, D = "data/calor-urbano/", V = "?v=1";
const num = (n, d = 1) => (+Number(n).toFixed(d) || 0).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d}).replace("-", "−");
const mas = (n, d = 1) => (n > 0 ? "+" : "") + num(n, d), ddmm = t => t.split("-").reverse().join("/");
let R, B, MA, P = {}, SOL = null, map, capa, act = "exceso", limites, marca, elegido = null, orden = [2, -1];

// ---------- colours: excess = blue / grey / red around "same as the countryside"; the rest one hue, light to dark ----------
const CALOR = [[-6, "#2b6cb0"], [-3, "#8db8de"], [0, "#e4e6e4"], [3, "#f6c89a"], [6, "#ee8a56"], [9, "#d14a35"], [12, "#8f1d2c"], [14, "#5a0f24"]];
const CAPAS = {
  exceso:{n:"Isla de calor", u:"°C", e:CALOR, t:"Más caliente que el campo a la misma altura", i:() => `Medido por Landsat 8 y 9: lo típico de ${R.pasadas} pasadas de media mañana (${ddmm(R.desde)} a ${ddmm(R.hasta)}). Gris = igual que el campo a la misma altura.`},
  fino:{n:"Detalle del modelo", u:"°C", e:CALOR, t:"Más caliente que el campo a la misma altura, según el modelo", i:() => "Calculado, no medido: el modelo reparte lo que ve el satélite (unos 100 m) en celdas de 30 m, según edificios, árboles, reflectividad y relieve."},
  suelo:{n:"Temperatura del suelo", u:"°C", e:[[22, "#fff3dc"], [28, "#fbd39b"], [34, "#f19a5b"], [40, "#d0492f"], [46, "#6f1322"]], t:"Temperatura de la superficie en una mañana despejada", i:() => "Temperatura de techos, vías y copas de los árboles hacia las 10:15 a. m. en un día despejado típico. No es la temperatura del aire."},
  sol:{n:"Sol en la calle", u:"h", e:[[0, "#26344f"], [3, "#5d6f8f"], [6, "#c3b178"], [9, "#f6d254"], [11, "#fff0a3"]], t:"Horas de sol directo al día, a nivel del suelo", i:() => "Calculado con la altura de los edificios (catastro), los árboles y las montañas, cada media hora, promedio de marzo, junio, septiembre y diciembre, con cielo despejado. Los techos no tienen color."},
  arb:{n:"Árboles", u:"%", e:[[0, "#f1f3ea"], [25, "#b7d59c"], [50, "#6ba862"], [75, "#2f7a45"], [100, "#0f4a2b"]], t:"Suelo cubierto por copas de árboles", i:() => "Altura de copas a 1 m de Meta y World Resources Institute, sin contar lo que cae sobre techos. Las imágenes son de años distintos: un árbol nuevo o talado puede no estar."},
  edif:{n:"Edificado", u:"%", e:[[0, "#f2f2f4"], [25, "#c3cad8"], [50, "#8593ad"], [75, "#4c5c7c"], [100, "#1f2b47"]], t:"Suelo cubierto por edificaciones", i:() => "Catastro de la Alcaldía de Ibagué (MIVUC) en las comunas; Google, Microsoft y OpenStreetMap afuera."}};
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function color(esc_, v){ let k = 1; while (k < esc_.length - 1 && v > esc_[k][0]) k++; const [a, ca] = esc_[k - 1], [b, cb] = esc_[k], f = Math.min(1, Math.max(0, (v - a) / (b - a))), x = hex(ca), y = hex(cb); return x.map((c, i) => Math.round(c + (y[i] - c) * f)); }

const gz = async u => { const r = await fetch(u + V); if (!r.ok) throw new Error(u + " " + r.status);
  const b = new Uint8Array(await r.arrayBuffer());      // some servers already undo the gzip on the way
  return b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()) : b; };
const plano = k => k === "sol" ? {b:SOL, w:MA.sol.ancho, h:MA.sol.alto, lo:0, hi:MA.sol.max} : {...P[k], w:MA.ancho, h:MA.alto};
const valor = (q, i) => q.b[i] ? q.lo + (q.b[i] - 1) / 254 * (q.hi - q.lo) : null;
const mercY = la => Math.asinh(Math.tan(la * Math.PI / 180));
function en(k, ll){ if (k === "sol" && !SOL) return null; const q = plano(k), [w, s, e, n] = MA.caja, x = Math.floor((ll.lng - w) / (e - w) * q.w), y = Math.floor((mercY(n) - mercY(ll.lat)) / (mercY(n) - mercY(s)) * q.h);
  return x < 0 || y < 0 || x >= q.w || y >= q.h ? null : valor(q, y * q.w + x); }
const pintadas = {};
async function pinta(k){
  if (k === "sol") SOL ||= await gz(D + "sol.bin.gz");
  if (!pintadas[k]) { const q = plano(k), c = document.createElement("canvas"); c.width = q.w; c.height = q.h; const g = c.getContext("2d"), im = g.createImageData(q.w, q.h), T = [];
    for (let b = 1; b < 256; b++) T[b] = color(CAPAS[k].e, q.lo + (b - 1) / 254 * (q.hi - q.lo));
    for (let i = 0; i < q.b.length; i++) if (q.b[i]) { const t = T[q.b[i]]; im.data[4 * i] = t[0]; im.data[4 * i + 1] = t[1]; im.data[4 * i + 2] = t[2]; im.data[4 * i + 3] = 255; }
    g.putImageData(im, 0, 0); pintadas[k] = URL.createObjectURL(await new Promise(ok => c.toBlob(ok))); }
  if (act !== k) return;                                 // another layer was chosen while this one loaded
  const [w, s, e, n] = MA.caja, C = CAPAS[k]; capa ? capa.setUrl(pintadas[k]) : capa = L.imageOverlay(pintadas[k], [[s, w], [n, e]], {opacity:$("#op").value / 100, className:"calor"}).addTo(map);
  const a = C.e[0][0], z = C.e.at(-1)[0], m = C.u === "°C" && C.e === CALOR ? mas : num;
  $("#ley").innerHTML = `<div>${C.t} (${C.u === "h" ? "horas" : C.u})</div><div class="tira" style="background:linear-gradient(90deg,${C.e.map(([v, c]) => `${c} ${(v - a) / (z - a) * 100}%`)})"></div><div class="nums">${C.e.filter((_, i) => C.e.length < 7 || i < 7).map(([v]) => `<span>${m(v, 0)}</span>`).join("")}</div>`;
  $("#capainfo").textContent = C.i();
}
function elige(k){ act = k; for (const b of $("#capas").children) b.setAttribute("aria-pressed", b.dataset.k === k); pinta(k).catch(e => { console.warn(e); $("#capainfo").textContent = "No se pudo cargar esta capa. Revise la conexión y vuelva a tocarla."; }); }

// ---------- card of a barrio or of a tapped point ----------
const frase = x => x >= 1 ? `más caliente que el campo a la misma altura` : x <= -1 ? `más fresco que el campo a la misma altura` : "casi igual que el campo a la misma altura";
function ficha(o){
  const E = R.efectos, maxA = Math.max(0, Math.min(30, Math.floor((60 - o.arb) / 5) * 5)), albe = o.edif / 100 * .4;   // un techo blanco refleja ~0,4 más
  $("#ficha").innerHTML = `<h2>${esc(o.t)}</h2><div class="small muted">${esc(o.s)}</div>
    <div class="dato"><b>${mas(o.x)}&nbsp;°C</b><span>${frase(o.x)}</span></div>
    <dl><dt>Superficie, mañana despejada</dt><dd>${num(o.suelo)} °C</dd><dt>Árboles</dt><dd>${num(o.arb, 0)} %</dd><dt>Edificado</dt><dd>${num(o.edif, 0)} %</dd>
    ${o.sol != null ? `<dt>Sol en la calle</dt><dd>${num(o.sol)} h al día</dd>` : ""}${o.pisos ? `<dt>Pisos (promedio de lo edificado)</dt><dd>${num(o.pisos)}</dd>` : ""}<dt>Altura</dt><dd>${num(o.alt, 0)} m s. n. m.</dd>${o.gente ? `<dt>Personas (estimado)</dt><dd>${num(o.gente, 0)}</dd>` : ""}</dl>
    ${o.edif >= 5 ? `<div class="sup"><b>Escenarios posibles</b>${maxA ? `<label>Más árboles: <span id="va"></span><input type="range" id="sa" min="0" max="${maxA}" step="5" value="${Math.min(10, maxA)}"></label>` : ""}
      <label>Techos pintados de blanco: <span id="vt"></span><input type="range" id="st" min="0" max="50" step="5" value="0"></label><div class="dato"><b id="ve"></b><span id="vr"></span></div>
      <p class="small muted">Superficie a media mañana, según las diferencias entre zonas de Ibagué que ya son así. Es una comparación, no un resultado garantizado: no indica cuánto baja la temperatura del aire.</p></div>` : ""}`;
  const calc = () => { const a = +($("#sa")?.value || 0) / 10, t = +$("#st").value / 100 * albe / .05, f = i => a * E.arb[i] + t * E.albedo[i];
    if ($("#va")) $("#va").textContent = `de ${num(o.arb, 0)} % a ${num(o.arb + a * 10, 0)} %`; $("#vt").textContent = `${$("#st").value} %`;
    $("#ve").textContent = a || t ? `${num(f(0))} °C` : "0 °C"; $("#vr").textContent = a || t ? `(entre ${num(f(1))} y ${num(f(2))})` : "sin cambios"; };
  if (o.edif >= 5) { $("#sa")?.addEventListener("input", calc); $("#st").addEventListener("input", calc); calc(); }
}
function verBarrio(f, vuela){
  const [n, c, x, s, a, e, h, alt, g, ha] = f.d; if (elegido) limites.resetStyle(elegido); elegido = f.capa; elegido.setStyle({color:"#0b2a5b", weight:4, opacity:1}).bringToFront(); marca?.remove();
  ficha({t:titulo(n), s:`Comuna ${c} · ${num(ha)} hectáreas`, x, suelo:s, arb:a, edif:e, sol:h, alt, gente:g});
  if (vuela) { map.fitBounds(elegido.getBounds(), {maxZoom:16, padding:[40, 40]}); $("#mapa").scrollIntoView({block:"center", behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"}); }
}
function verPunto(ll){
  const x = en("exceso", ll); if (elegido) { limites.resetStyle(elegido); elegido = null; } marca?.remove(); marca = L.circleMarker(ll, {radius:8, color:"#fff", weight:3, fillColor:"#0b2a5b", fillOpacity:1, interactive:false}).addTo(map);
  if (x == null) return $("#ficha").innerHTML = "<h2>Sin dato aquí</h2><p>El modelo cubre las 13 comunas y 3 km alrededor.</p>";
  ficha({t:"Punto del mapa", s:`${num(ll.lat, 5)}, ${num(ll.lng, 5)} · lo que mide el satélite en unos 100 m`, x, suelo:en("suelo", ll), arb:en("arb", ll), edif:en("edif", ll), sol:en("sol", ll), alt:en("alt", ll), pisos:en("pisos", ll)});
}
const titulo = s => s.toLowerCase().replace(/(^|[\s.(\-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(Ii+|Iv|Vi*)\b/g, m => m.toUpperCase()).replace(/ (De|Del|La|Las|Los|El|Y) /g, m => m.toLowerCase());

// ---------- table ----------
const COLS = [["Barrio", 0], ["Isla de calor", 2], ["Árboles", 4], ["Edificado", 5], ["Sol en la calle", 6], ["Personas", 8]];
function tabla(){
  const q = $("#q").value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""), [c, s] = orden, F = B.filter(f => !q || f.busca.includes(q)).sort((a, b) => s * (c ? a.d[c] - b.d[c] : a.d[0].localeCompare(b.d[0], "es")));
  $("#tabla").innerHTML = `<thead><tr>${COLS.map(([n, i]) => `<th${i === c ? ` aria-sort="${s > 0 ? "ascending" : "descending"}"` : ""}><button type="button" data-c="${i}">${n}${i === c ? (s > 0 ? " ↑" : " ↓") : ""}</button></th>`).join("")}</tr></thead><tbody>` + (F.map(f => { const d = f.d;
    return `<tr><td><button type="button" data-b="${f.i}">${esc(titulo(d[0]))}</button><small>Comuna ${d[1]}</small></td><td><i style="background:rgb(${color(CALOR, d[2])})"></i>${mas(d[2])} °C</td><td>${d[4]} %</td><td>${d[5]} %</td><td>${num(d[6])} h</td><td>${num(d[8], 0)}</td></tr>`; }).join("") || `<tr><td colspan="6">Ningún barrio con ese nombre.</td></tr>`) + "</tbody>"; }
function csv(){ const c = v => /[";\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : typeof v === "number" ? String(v).replace(".", ",") : v;
  const t = [["Barrio", "Comuna", "Más caliente que el campo a la misma altura (°C)", "Temperatura de la superficie (°C)", "Árboles (%)", "Edificado (%)", "Sol en la calle (h/día)", "Altura (m)", "Personas (estimado)", "Hectáreas"], ...B.map(f => f.d)].map(r => r.map(c).join(";")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + t], {type:"text/csv"})); a.download = "islas-de-calor-ibague.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ---------- hour by hour (GOES) ----------
const hora = h => `${h % 12 || 12} ${h < 12 ? "a. m." : "p. m."}`;
function horas(){
  const G = R.goes, H = G?.h.filter(h => h.length > 2) || []; if (H.length < 6) return $("#horas").remove();
  const W = 560, A = 250, l = 34, r = 62, t = 12, b = 26, ys = H.flatMap(h => [h[2], h[3]]), y0 = Math.floor(Math.min(...ys) / 5) * 5, y1 = Math.ceil(Math.max(...ys) / 5) * 5, X = h => l + h / 23 * (W - l - r), Y = v => t + (y1 - v) / (y1 - y0) * (A - t - b);
  const lin = i => { let s = "", ant = -9; for (const h of H) { s += `${h[0] - ant === 1 ? "L" : "M"}${X(h[0]).toFixed(1)},${Y(h[i]).toFixed(1)}`; ant = h[0]; } return s; };
  const noche = H.filter(h => h[0] >= 19 || h[0] <= 5), medio = a => a.reduce((s, h) => s + h[4], 0) / a.length, pico = H.reduce((a, h) => h[4] > a[4] ? h : a), dn = noche.length ? medio(noche) : null, u = H.at(-1), e2 = Math.abs(Y(u[2]) - Y(u[3])) < 15 ? 8 : 0, sg = u[2] >= u[3] ? 1 : -1;
  $("#horas").innerHTML = `<h2>${dn == null ? "Ciudad y campo, hora por hora" : dn >= 1 ? `De noche la ciudad sigue ${mas(dn)} °C sobre el campo` : `La superficie se calienta más a mediodía; de noche queda ${dn <= -1 ? "más fresca que" : "casi igual que"} el campo`}</h2><p class="small muted">Temperatura de la superficie según el satélite GOES-19 de la NOAA (celdas de 2 km), último año, horas sin nubes. La mayor diferencia es a las ${hora(pico[0])}: ${mas(pico[4])} °C. Estas celdas mezclan ciudad y zonas verdes, por eso la diferencia es menor que en el mapa.${dn != null && Math.abs(dn) < 1 ? ` Entre 7 p. m. y 5 a. m. es de ${mas(dn)} °C en promedio, menos de lo que este satélite distingue con seguridad. El aire de los barrios puede ser distinto.` : ""}</p>
   <div class="graf"><svg viewBox="0 0 ${W} ${A}" role="img" aria-label="Temperatura de la superficie por hora en la ciudad y en el campo">
   ${Array.from({length:(y1 - y0) / 5 + 1}, (_, i) => y0 + i * 5).map(v => `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}°</text>`).join("")}
   ${[0, 6, 12, 18, 23].map(h => `<text x="${X(h)}" y="${A - 6}" text-anchor="middle">${hora(h)}</text>`).join("")}
   <path d="${lin(3)}" fill="none" stroke="var(--cam)" stroke-width="2"/><path d="${lin(2)}" fill="none" stroke="var(--ciu)" stroke-width="2"/>
   <text x="${X(u[0]) + 8}" y="${Y(u[2]) + 4 - sg * e2}" style="fill:var(--fg)">Ciudad</text><text x="${X(u[0]) + 8}" y="${Y(u[3]) + 4 + sg * e2}" style="fill:var(--fg)">Campo</text>
   <line id="cur" y1="${t}" y2="${A - b}" stroke="var(--muted)" visibility="hidden"/></svg><div class="tip" hidden></div></div>
   <div class="small"><span style="color:var(--ciu)">━</span> Ciudad (${G.ciudad} celdas, ${num(G.alt[0], 0)} m) &nbsp; <span style="color:var(--cam)">━</span> Campo (${G.campo} celdas, ${num(G.alt[1], 0)} m)</div>
   <details class="small" style="margin-top:8px"><summary>Ver las cifras</summary><table><thead><tr><th style="padding:6px">Hora</th><th>Ciudad</th><th>Campo</th><th>Diferencia</th><th>Mitad central</th><th>Lecturas</th></tr></thead><tbody>${H.map(h => `<tr><td>${hora(h[0])}</td><td>${num(h[2])}</td><td>${num(h[3])}</td><td>${mas(h[4])}</td><td>${mas(h[5])} a ${mas(h[6])}</td><td>${h[1]}</td></tr>`).join("")}</tbody></table></details>`;
  const g = $("#horas .graf"), s = g.querySelector("svg"), tip = g.querySelector(".tip"), cur = $("#cur"), fuera = () => { tip.hidden = true; cur.setAttribute("visibility", "hidden"); };
  g.addEventListener("pointermove", ev => { const k = s.getBoundingClientRect(), x = (ev.clientX - k.left) / k.width * W, h = H.reduce((a, c) => Math.abs(X(c[0]) - x) < Math.abs(X(a[0]) - x) ? c : a);
    cur.setAttribute("x1", X(h[0])); cur.setAttribute("x2", X(h[0])); cur.setAttribute("visibility", "visible"); tip.hidden = false; tip.innerHTML = `<b>${hora(h[0])}</b><br>Ciudad ${num(h[2])} °C<br>Campo ${num(h[3])} °C<br>Diferencia ${mas(h[4])} °C`;
    tip.style.left = Math.max(0, Math.min(k.width - tip.offsetWidth, X(h[0]) / W * k.width + (X(h[0]) > W / 2 ? -tip.offsetWidth - 10 : 10))) + "px"; tip.style.top = "8px"; });
  g.addEventListener("pointerleave", fuera);
}

// ---------- what goes with more or less heat ----------
const EF = {edif:["Más edificado", "+10 puntos del suelo"], ins:["Ladera hacia el sol", "+10 % de sol a esa hora"], sol:["Más sol en la calle", "+1 hora al día"], svf:["Más cielo abierto", "+10 puntos"], alt:["Más altura", "+100 m"], arb:["Más árboles", "+10 puntos del suelo"], albedo:["Superficies más claras", "+5 puntos de reflejo"], vol:["Edificios más altos", "+1 piso sobre toda la zona"]};
function efectos(){
  const E = Object.keys(EF).map(k => [k, R.efectos[k]]).sort((a, b) => b[1][0] - a[1][0]), m = Math.max(...E.flatMap(([, v]) => v.map(Math.abs))), x = v => 50 + v / m * 49;
  $("#efectos").innerHTML = `<h2>Las construcciones aumentan la temperatura; los árboles y los techos claros la reducen</h2><p class="small muted">Cuánto cambia la superficie a media mañana dentro de la ciudad cuando cambia un solo factor. La línea delgada es el rango del 95 %; si cruza el centro, no se ve un efecto claro.</p>
   <div class="ef">${E.map(([k, [v, a, b]]) => `<div>${EF[k][0]}<small>${EF[k][1]}</small></div><div class="pista" title="${mas(v)} °C (entre ${mas(a)} y ${mas(b)})"><span class="cero" style="left:50%"></span><span class="b" style="left:${Math.min(50, x(v))}%;width:${Math.abs(x(v) - 50)}%"></span><span class="r" style="left:${x(a)}%;width:${x(b) - x(a)}%"></span></div><div class="v">${mas(v)} °C<small>${mas(a)} a ${mas(b)}</small></div>`).join("")}</div>
   <p class="small muted">Los edificios altos aparecen más frescos en la mañana porque dan sombra y tardan más en calentarse. De noche puede ser al revés, y este cálculo no lo mide.</p>`; }

function textos(){
  const c = R.ciudad, p = R.prueba, g = R.campo, a = R.aire;
  $("#lema").textContent = `En una mañana despejada, la superficie de Ibagué está ${num(c.exceso)} °C más caliente que el campo a su misma altura.`;
  $("#lema2").textContent = `La cifra se refiere a techos, vías y copas de árboles medidos por satélite, no a la temperatura del aire. En la ciudad la superficie llega a ${num(c.suelo)} °C hacia las 10:15 a. m.; en el campo, a ${num(c.campo)} °C. Una de cada diez zonas supera los ${mas(c.p90, 0)} °C.`;
  $("#fe").innerHTML = `<h2>El modelo acierta con un error de ${num(p.modelo.ciudad.mae)} °C en zonas no usadas para ajustarlo</h2>
   <p>Se dividió el mapa en cuadros de 1 km. Cada cuadro se calculó con un modelo ajustado sin él y se comparó con lo que midió Landsat.</p>
   <div class="rol"><table><thead><tr><th style="padding:6px">Prueba dentro de la ciudad</th><th>Error promedio</th><th>Variación explicada</th></tr></thead><tbody>
   <tr><td>Modelo completo, zonas nuevas</td><td>${num(p.modelo.ciudad.mae)} °C</td><td>${num(p.modelo.ciudad.r2 * 100, 0)} %</td></tr>
   <tr><td>Solo altura y verdor, zonas nuevas</td><td>${num(p.solo_altura_y_verde.ciudad.mae)} °C</td><td>${num(p.solo_altura_y_verde.ciudad.r2 * 100, 0)} %</td></tr>
   <tr><td>Zonas y años nuevos<small>Ajustado con ${p.anos.ajuste}, probado en ${p.anos.prueba}</small></td><td>${num(p.anos.ciudad.mae)} °C</td><td>${num(p.anos.ciudad.r2 * 100, 0)} %</td></tr>
   <tr><td>Detalle fino: de 270 m a 90 m<small>Sin el modelo el error es de ${num(p.detalle.sin_modelo.mae)} °C</small></td><td>${num(p.detalle.modelo.mae)} °C</td><td>${num(p.detalle.modelo.r2 * 100, 0)} %</td></tr></tbody></table></div>
   <p>El mapa medido también es estable: con una mitad de las pasadas y con la otra se obtiene casi el mismo resultado (diferencia promedio de ${num(R.mitades.dif)} °C).</p>
   <p><b>Falta medir el aire dentro de la ciudad.</b> Las estaciones del IDEAM con temperatura están en los bordes, en zonas con poco construido, así que con esos datos no se puede saber cuánto más caliente es el aire de los barrios.${a ? ` En la del Batallón Rooke, a la hora del satélite, el aire marcó en promedio ${num(a.aire)} °C y el suelo ${num(a.suelo)} °C (${a.n} días).` : ""} Dos sensores a la sombra, uno en un barrio caliente y otro en uno fresco, permitirían resolverlo.</p>`;
  $("#metodo").innerHTML = `<details><summary>Cómo se calculó, límites y fuentes</summary>
   <p><b>Esto es un cálculo propio del SAT, no un dato oficial.</b> Lo oficial es la temperatura de superficie que publica el USGS; la comparación con el campo, el modelo y las horas de sol son nuestras.</p>
   <p><b>Medida:</b> ${R.pasadas} pasadas de Landsat 8 y 9 sin nubes sobre la ciudad. Cada celda muestra el valor típico de todas ellas, descontando si el día fue más cálido o más frío. La resolución del sensor térmico es de unos 100 m: una vivienda aislada no se distingue.</p>
   <p><b>Campo a la misma altura:</b> ${num(g.celdas, 0)} celdas a más de 500 m de las comunas, casi sin edificaciones, entre ${num(g.alt[0], 0)} y ${num(g.alt[1], 0)} m. Incluye bosque, pastos y cultivos. Hacia el oriente hay más pasto y cultivo seco, que también se calienta; por eso allí la diferencia con la ciudad es menor aunque el suelo esté caliente.</p>
   <p><b>Modelo:</b> árboles de decisión combinados (gradient boosting) sobre celdas de 90 m con altura, edificado, pisos, árboles y su altura, cielo visible, horas de sol, reflectividad, verdor y sol sobre la ladera. Los efectos provienen de una regresión lineal aparte (explica ${num(R.r2_lineal * 100, 0)} %), con el rango calculado cambiando los cuadros de 1 km 400 veces. Muestran asociaciones, no prueban la causa.</p>
   <p><b>Límites:</b> Landsat pasa solo a media mañana; la tarde y la noche se ven únicamente con GOES, en celdas de 2 km. Las pasadas útiles son días despejados. Los pisos vienen del catastro y pueden tener errores. Los barrios de menos de media hectárea no se muestran.</p>
   <p class="muted">Fuentes: Landsat 8/9 Collection 2, cortesía del <a href="https://www.usgs.gov/landsat-missions/landsat-collection-2-surface-temperature" target="_blank" rel="noopener">USGS</a> (vía Microsoft Planetary Computer) · Sentinel-2, datos modificados de Copernicus (${R.sentinel.length} imágenes) · <a href="https://registry.opendata.aws/noaa-goes/" target="_blank" rel="noopener">NOAA GOES-19</a> · Altura de copas: <a href="https://registry.opendata.aws/dataforgood-fb-forests/" target="_blank" rel="noopener">Meta y WRI</a> (CC BY 4.0) · Catastro y barrios: Alcaldía de Ibagué (MIVUC) · Edificaciones: Google Open Buildings, Microsoft, OpenStreetMap · Relieve: Copernicus DEM GLO-30 · Población: GHS-POP 2025 (JRC) · Aire: IDEAM (datos.gov.co). Calculado el ${ddmm(R.hecho)}.</p></details>`;
}

async function iniciar(){
  // accounts with this page in 🔑 Permisos (the main administrator always)
  await IncStore.ready().catch(() => {});
  const box = $("#authbox"), no = t => { box.hidden = false; box.innerHTML = `<div class="note">${t}</div>`; };
  if (!IncStore.remote) return no("No hay conexión con el servidor. Esta página necesita internet.");
  if (!IncStore.user()) { box.hidden = false; return incLoginBox(box, () => location.reload(), "Islas de calor: en prueba. Inicie sesión con una cuenta que tenga el permiso."); }
  if (!(await IncStore.puede("calor").catch(() => false))) return no("Esta página está en prueba y su cuenta no tiene acceso. El administrador principal lo da en 🔑 Permisos.");
  let bin; const j = u => fetch(D + u + V).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
  try { [R, B, bin] = await Promise.all([j("resumen.json"), j("barrios.json"), gz(D + "malla.bin.gz")]); } catch (e) { console.warn(e); return no("No se pudieron cargar los datos. Revise la conexión y vuelva a intentar."); }
  MA = R.malla; const N = MA.ancho * MA.alto; MA.planos.forEach(([k, lo, hi], i) => { P[k] = {b:bin.subarray(i * N, (i + 1) * N), lo, hi}; });
  $("#app").hidden = false; textos(); horas(); efectos();
  map = L.map("mapa", {preferCanvas:true, maxBoundsViscosity:.8}).setView([4.435, -75.2], 13); map.setMaxBounds([[4.30, -75.38], [4.56, -75.0]]); map.options.minZoom = 11;
  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:19, attribution:"© OpenStreetMap"}), bases = {...MapasIGAC.paraControl(), OpenStreetMap:osm};
  if (typeof MIVUC !== "undefined") bases["Ortofoto 2025 (Alcaldía)"] = MIVUC.ortoLeaflet(L, MapasIGAC.leaflet("igacs"), 19);
  bases["Topográfico (IGAC)"].addTo(map); L.control.layers(bases).addTo(map); L.control.scale({imperial:false}).addTo(map); CapasTablero.control(map, {clave:"calor"});
  limites = L.geoJSON(B.map((f, i) => ({type:"Feature", properties:{i}, geometry:f.g})), {style:{color:"#17221f", weight:1, opacity:.45, fillOpacity:0}, onEachFeature:(g, l) => { const f = B[g.properties.i]; f.capa = l; f.i = g.properties.i;
    f.busca = f.d[0].toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""); if (matchMedia("(hover:hover)").matches) l.bindTooltip(`${esc(titulo(f.d[0]))}: ${mas(f.d[2])} °C`, {sticky:true}); l.on("click", e => { L.DomEvent.stop(e); verBarrio(f); }); }}).addTo(map);
  map.on("click", e => verPunto(e.latlng));
  $("#capas").innerHTML = Object.entries(CAPAS).map(([k, c]) => `<button type="button" data-k="${k}">${c.n}</button>`).join(""); $("#capas").onclick = e => e.target.dataset.k && elige(e.target.dataset.k); elige("exceso");
  $("#op").oninput = e => capa?.setOpacity(e.target.value / 100); $("#vb").onchange = e => e.target.checked ? limites.addTo(map) : limites.remove();
  $("#q").oninput = tabla; $("#csv").onclick = csv;
  $("#tabla").onclick = e => { const t = e.target.closest("button"); if (!t) return; if (t.dataset.b) return verBarrio(B[t.dataset.b], true); const c = +t.dataset.c; orden = [c, orden[0] === c ? -orden[1] : c ? -1 : 1]; tabla(); };
  tabla(); verBarrio(B.reduce((a, f) => f.d[8] >= 1500 && f.d[2] > a.d[2] ? f : a, {d:[0, 0, -99]}));
}
iniciar();
