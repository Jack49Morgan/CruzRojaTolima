/* ☁️🌧️ Clouds and satellite rain of the event in the Simulación pages (Jack 2026-12-24), following the page's time bar, each one a layer:
     nubes   NOAA's cloud tops in 3D             ir      GOES infrared image on the ground
     gotas   GOES rain (RRQPE), drops in 3D      cmorph  NOAA CMORPH rain, 8 km cells on the ground
   Used by simulacion-monteria.js (GOES-19), simulacion-quetame.js, simulacion-rosas.js and simulacro3d.js (Combeima 2021), all GOES-16. simulacion-mocoa.js
   only takes the switches: in March 2017 GOES-16 published neither cloud height nor rain.
   Data: nubes.json + nubes/<day>.webp (tools/simulacion_nubes.py) and cmorph.json + .webp (tools/simulacion_cmorph.py) of the event; only
   what NOAA published, nothing calculated. The 3D drawing is the tablero's (nubes3d.js and gotas3d.js, with goes-productos.js to read
   the values). Load it after those three and simulacion-mapa.js.
   The two rain layers are switched by SimNubes.controles(), the same block on every page; the pages switch the other two.
   While playing, the image changes at most every 0.35 s and blends into the next one: no flashing (Jack's rule).
   Seen from close the clouds would hide the ground, so they fade as the map comes nearer, until they are gone (N.cerca).
   N.opacidad(15..100): how dense they look (nubD in the pages); only drawing.
   Usage: const N = await SimNubes.cargar(dir); N.poner(map, {ir:"id of an image source"}); N.ver({nubes, ir, oculta}); N.hora(ms, playing); N.cuadro(ms) */
const SimNubes = (() => {
"use strict";
const VER = "?v=2", RITMO = 350, HUECO = 100 * 6e4;   // HUECO: an image is used up to 100 min after its hour
const LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent));
// colours of the infrared image, the same as tools/simulacro_goes.py: grey = low or thin cloud, from −23 °C in colour
const PAL = [[160, 255, 255, 255], [180, 200, 40, 200], [195, 220, 20, 30], [205, 245, 120, 20], [215, 250, 230, 40], [225, 40, 200, 80], [235, 40, 90, 230], [250, 120, 200, 255]];
function color(k){
  if (!(k < 290)) return null; if (k >= 250) { const f = (290 - k) / 40, v = 140 + 100 * f; return [v, v, v, f * 190]; }
  let i = 1; while (i < PAL.length - 1 && k > PAL[i][0]) i++; const [a, b] = [PAL[i - 1], PAL[i]], f = Math.max(0, (k - a[0]) / (b[0] - a[0])); return [1, 2, 3].map(j => a[j] + (b[j] - a[j]) * f).concat(215);
}
const ALTURAS = () => (window.GoesProd?.P.ht.bins || []).map(b => `<span style="white-space:nowrap;display:inline-flex;align-items:center;gap:4px;margin:0 10px 2px 0;font-size:12px"><i style="width:11px;height:11px;border-radius:3px;background:${b.color}"></i>${b.t}</span>`).join("") + `<span style="font-size:12px">km sobre el nivel del mar</span>`;
const LEYENDA = `<div style="height:9px;border-radius:4px;margin-top:5px;background:linear-gradient(90deg,#fff,#c828c8 22%,#dc141e 38%,#f57814 47%,#fae628 56%,#28c850 65%,#285ae6 75%,#78c8ff 88%,#bbb)"></div><div style="display:flex;justify-content:space-between;font-size:12px"><span>−110 °C</span><span>−65</span><span>−40</span><span>−23</span></div>`;

// ---------- the two rain layers: switches, legends and the note that says what is measured (the same on every page) ----------
// classes of CMORPH, mm/h: the same as in tools/simulacion_mocoa.py
const CMO = [[.5, [170, 215, 255, 110]], [2, [95, 170, 245, 150]], [5, [45, 110, 225, 175]], [10, [60, 190, 110, 190]], [20, [250, 215, 60, 205]], [30, [240, 120, 40, 215]], [45, [205, 30, 60, 225]]];
const nf = (v, d = v < 10 ? 1 : 0) => Number(v).toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const quiere = {gotas:false, cmorph:false}; let vivo = null;
const pone = (id, x) => { const e = document.getElementById(id); if (e && e.innerHTML !== x) e.innerHTML = x; };
const LEYCMO = `<div style="display:flex;margin-top:5px">${CMO.map(([v, c]) => `<span style="flex:1;border-top:9px solid rgb(${c.slice(0, 3)});font-size:12px;padding-top:2px">${nf(v, v < 1 ? 1 : 0)}</span>`).join("")}</div><div style="font-size:12px">mm por hora, desde</div>`;
// o: {sat, sinGotas: why there is no GOES rain, solo3d: true when the page also has a 2D map, cmorph: hint of the page, al: called after a change}
function controles(el, o){
  quiere.gotas = !o.sinGotas; const CL = window.Gotas3D?.CLASES || [];
  el.innerHTML = `<label><input type="checkbox" id="cGot"${o.sinGotas ? " disabled" : " checked"}><span>🌧️ Lluvia ${o.sat} en 3D${o.solo3d ? " (solo en la vista 3D)" : ""}<small>${o.sinGotas || "NOAA, producto RRQPE, píxel de 2 km. Más gotas = más lluvia"}</small></span></label>
    ${o.sinGotas ? "" : `<div id="gotL" style="padding:0 0 6px 24px">${CL.map(c => `<span style="white-space:nowrap;display:inline-flex;align-items:center;gap:4px;margin:0 10px 2px 0;font-size:12px"><i style="width:11px;height:11px;border-radius:3px;background:${c[1]}"></i>${c[2]}</span>`).join("")}<span style="font-size:12px">mm por hora</span><p class="hint" id="gotT" style="margin:3px 0 0"></p></div>`}
    <label><input type="checkbox" id="cCmo"><span>🌧️ Lluvia NOAA CMORPH<small>En el suelo, cada 30 minutos, celdas de unos 8 km. ${o.solo3d ? "En 3D se" : "Se"} borra al acercar el mapa</small></span></label>
    <div id="cmoL" style="padding:0 0 6px 24px" hidden>${LEYCMO}<p class="hint" id="cmoT" style="margin:3px 0 0"></p></div>
    <p class="hint" style="margin:4px 0 8px"><b>Qué es dato y qué es representación gráfica.</b> Dato: lugar, intensidad y hora de la lluvia, según la NOAA. ${o.sinGotas ? "Es una estimación hecha" : "Representación gráfica: las gotas y su caída. Las dos lluvias son estimaciones hechas"} desde satélites, no mediciones en el suelo: puede haber errores o desplazamientos de algunos kilómetros, sobre todo en la montaña. Compare con las estaciones del IDEAM.</p>`;
  for (const [id, k, l] of [["cGot", "gotas", "gotL"], ["cCmo", "cmorph", "cmoL"]]) { const c = document.getElementById(id); c.onchange = () => { quiere[k] = c.checked; const q = document.getElementById(l); if (q) q.hidden = !c.checked; vivo?.ver({}); o.al?.(); }; }
}
const falla = (id, x) => { const c = document.getElementById(id); if (c) { c.checked = false; c.disabled = true; c.closest("label").querySelector("small").textContent = x; } quiere[id === "cGot" ? "gotas" : "cmorph"] = false; };
const sinDato = (id, p) => pone(id, `NOAA no tiene ${p} de esta hora. Esto no significa que no haya llovido.`);

// CMORPH of an event. cual(ms): index of its half hour or -1; url(i): picture with the classes; mm(i, lat, lon): NOAA's value of the cell
async function cmorph(dir){
  const r = await fetch(dir + "cmorph.json" + VER); if (!r.ok) throw new Error("cmorph " + r.status); const J = await r.json(), {nx, ny, cols, bbox:[W, S, E, N]} = J, t0 = Date.parse(J.t0);
  const q = await fetch(dir + "cmorph.webp" + VER); if (!q.ok) throw new Error("cmorph " + q.status); const im = await createImageBitmap(await q.blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close();
  const campo = i => { const a = g.getImageData(i % cols * nx, Math.floor(i / cols) * ny, nx, ny).data, o = new Float32Array(nx * ny); for (let j = 0; j < o.length; j++) { const v = a[j * 4] * 256 + a[j * 4 + 1]; o[j] = v ? (v - 1) / 100 : NaN; } return o; };
  const cual = ms => { const i = Math.floor((ms - t0) / 18e5); return i >= 0 && i < J.n ? i : -1; };
  return {bbox:J.bbox, puntos:J.puntos, cual, ms:i => t0 + i * 18e5,
    url(i){ const f = campo(i), k = document.createElement("canvas"); k.width = nx; k.height = ny; const h = k.getContext("2d"), d = h.createImageData(nx, ny); f.forEach((v, j) => { let p = null; for (const [x, col] of CMO) if (v >= x) p = col; if (p) d.data.set(p, j * 4); }); h.putImageData(d, 0, 0); return k.toDataURL(); },
    max(i){ let x = 0; for (const v of campo(i)) if (v > x) x = v; return x; },
    mm(i, la, lo){ const x = Math.floor((lo - W) / (E - W) * nx), y = Math.floor((N - la) / (N - S) * ny); if (i < 0 || x < 0 || y < 0 || x >= nx || y >= ny) return null; const v = campo(i)[y * nx + x]; return v >= 0 ? v : null; },
    dice(i){ if (i < 0) return sinDato("cmoT", "CMORPH"); const x = this.max(i); pone("cmoT", x < CMO[0][0] ? "En esta media hora CMORPH no registra lluvia de 0,5 mm/h o más en esta zona." : `Intensidad máxima en esta media hora: <b>${nf(x)} mm/h</b>.`); }};
}

async function cargar(dir){
  const r = await fetch(dir + "nubes.json" + VER); if (!r.ok) throw new Error("nubes " + r.status); const J = await r.json(), {nx, ny, cols} = J, alt = J.det === 2 ? "ht2" : "ht", dias = new Map();
  const cuadros = Object.entries(J.dias).flatMap(([d, hs]) => hs.map((h, i) => ({t:`${d}T${h}`, d, i, ms:Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6), +h.slice(0, 2), +h.slice(2)), p:[alt, "tb", ...(J.enc.rr2 ? ["rr2"] : [])]})));
  const CM = await cmorph(dir).catch(e => { console.warn("CMORPH", e); return null; });
  // one day = one picture; red = height, green = temperature, blue = rain
  function dia(d){
    let p = dias.get(d); if (p) { dias.delete(d); dias.set(d, p); return p; }
    p = (async () => { const q = await fetch(`${dir}nubes/${d}.webp${VER}`); if (!q.ok) throw new Error("nubes " + q.status); const im = await createImageBitmap(await q.blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close(); const a = g.getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(a.length / 4 * 3);
      for (let i = 0, j = 0; i < a.length; i += 4) { o[j++] = a[i]; o[j++] = a[i + 1]; o[j++] = a[i + 2]; } return o; })();
    p.catch(() => dias.delete(d)); dias.set(d, p); if (dias.size > (LIGERO ? 4 : 12)) dias.delete(dias.keys().next().value); return p;
  }
  async function campo(f, k){
    const a = await dia(f.d), W = nx * cols, x0 = f.i % cols * nx, y0 = Math.floor(f.i / cols) * ny, o = new Float32Array(nx * ny), e = J.enc[k === "tb" || k === "rr2" ? k : "ht"], c = k === "tb" ? 1 : k === "rr2" ? 2 : 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const v = a[((y0 + y) * W + x0 + x) * 3 + c]; o[y * nx + x] = v ? e.b + (v - 1) * e.a : NaN; } return o;
  }
  // the same images in the form nubes3d.js reads (GoesProd.field looks in the cache first). «r»: only the clouds over the cut-out block
  const indice = rec => { const fs = rec ? cuadros.map(f => ({...f, t:f.t + "r"})) : cuadros, por = new Map(fs.map(f => [f.t, f])); let fuera = null;
    const cache = {size:0, has:() => true, set(){}, get:async k => { const [t, p] = k.split("/"), o = await campo(por.get(t), p); if (!rec) return o;
      fuera ||= Uint8Array.from(o, (_, i) => +!SimMapa.dentro(J.bbox[0] + (i % nx + .5) * J.step, J.bbox[3] - (Math.floor(i / nx) + .5) * J.step)); for (let i = 0; i < o.length; i++) if (fuera[i]) o[i] = NaN; return o; }};
    return {nx, ny, step:J.step, bbox:J.bbox, frames:fs, cache}; };
  const IDX = [indice(false), indice(true)];
  // index of the image of a moment: the last one before it
  const cual = ms => { let a = 0, b = cuadros.length; while (a < b) { const c = (a + b) >> 1; cuadros[c].ms <= ms ? a = c + 1 : b = c; } return a && ms - cuadros[a - 1].ms <= HUECO ? a - 1 : -1; };

  let m = null, op = {}, n3 = null, g3 = null, on = {nubes:false, ir:false, gotas:false, cmorph:false}, oculta = false, ult = 0, puesta = "", puestaIr = "", puestaG = "", puestaC = "", ocupa = false, ocupaIr = false, ocupaG = false, hora_ = 0, corre = false, reloj = 0, base = .2, cerca = false;
  const transparencia = () => { if (!n3) return; const z = m.getZoom() - (innerWidth <= 820 ? -.7 : 0), k = Math.min(1, Math.max(0, (z - (op.lejos ?? 9.4)) / ((op.cerca ?? 11.4) - (op.lejos ?? 9.4)))); n3.opacidad(base * (1 - k) + (op.minima ?? 0) * k); cerca = k === 1 && !op.minima; };
  // o.ir: id of an image source of the page · o.antes: layer over which nothing of this goes on the ground (CMORPH)
  function poner(mapa, o = {}){ m = mapa; op = o; vivo = N;
    if (!cuadros[0]?.p.includes("rr2") || !window.Gotas3D) falla("cGot", "No se pudo cargar la lluvia de GOES.");
    if (CM) { const [w, s, e, n] = CM.bbox; m.addSource("cmorph", {type:"image", url:CM.url(0), coordinates:[[w, n], [e, n], [e, s], [w, s]]});
      m.addLayer({id:"cmorph", type:"raster", source:"cmorph", layout:{visibility:"none"}, paint:{"raster-fade-duration":0, "raster-resampling":"nearest", "raster-opacity":["interpolate", ["linear"], ["zoom"], 9, .7, 11.5, .45, 13.2, 0]}}, o.antes); }
    else falla("cCmo", "No se pudo cargar CMORPH.");
    const c = document.querySelector("#nubC"), l = document.querySelector("#nubL"); if (c) { l.innerHTML = ALTURAS(); const cambia = () => { l.hidden = !c.checked; pinta(); }; c.onchange = cambia; cambia(); }
    m.on("zoom", transparencia); SimMapa.alCambiar(() => { puesta = puestaG = ""; hora(hora_, false); }); }
  // the rain follows its own switches (controles); q.oculta hides everything, for the before/after images
  function ver(q){ if ("oculta" in q) oculta = q.oculta; for (const k of ["nubes", "ir"]) if (k in q) on[k] = q[k]; on.gotas = quiere.gotas && !oculta; on.cmorph = quiere.cmorph && !oculta && !!CM; if (!m) return;
    if (on.nubes && !n3) { try { n3 = Nubes3D.crear(m); const e = n3.error(); if (e) throw new Error(e); transparencia(); pinta(); } catch (e) { console.warn("Nubes 3D", e); on.nubes = false; op.falla?.(); } }
    if (!on.nubes && n3) { n3.quitar(); n3 = null; } puesta = ""; if (op.ir && !on.ir) m.setLayoutProperty(op.ir, "visibility", "none"); puestaIr = puestaG = puestaC = "";
    if (on.gotas && !g3) try { g3 = Gotas3D.crear(m, {antes:"nubes3d"}); if (g3.error()) throw new Error(g3.error()); } catch (e) { console.warn("Lluvia 3D", e); g3 = null; on.gotas = false; falla("cGot", "Este dispositivo no puede mostrar la lluvia en 3D."); }
    if (!on.gotas && g3) { g3.quitar(); g3 = null; } if (CM && !on.cmorph) m.setLayoutProperty("cmorph", "visibility", "none"); ult = 0; hora(hora_, false); }
  async function ponG(i, ms){
    const s = +SimMapa.suelto, k = s + "|" + i; if (!g3 || ocupaG || k === puestaG) return; puestaG = k; ocupaG = true;
    try { if (i < 0) { g3.quitar(); g3 = Gotas3D.crear(m, {antes:"nubes3d"}); sinDato("gotT", "imagen"); }
      else { const r = await g3.ver(IDX[s], IDX[s].frames[i], ms); if (r) r.nada ? sinDato("gotT", "la lluvia") : pone("gotT", r.max < Gotas3D.MIN ? "A esta hora NOAA no estima lluvia de 0,5 mm/h o más en esta zona." : `Intensidad máxima a esta hora: unos <b>${nf(r.max)} mm/h</b>.${on.nubes && !cerca ? " Si las nubes la cubren, aumente su transparencia." : ""}`); } }
    catch (e) { console.warn(e); } finally { ocupaG = false; } if (!corre) hora(hora_, false); }
  function ponC(){ const i = CM.cual(hora_), k = "" + i; if (k === puestaC) return; puestaC = k; CM.dice(i); if (i >= 0) m.getSource("cmorph").updateImage({url:CM.url(i)}); m.setLayoutProperty("cmorph", "visibility", i < 0 ? "none" : "visible"); }
  async function pon3(i, ms){
    const s = +SimMapa.suelto, k = s + "|" + i; if (!n3 || ocupa || k === puesta) return; puesta = k; ocupa = true;
    try { if (i < 0) { n3.quitar(); n3 = Nubes3D.crear(m); transparencia(); pinta(); } else await n3.ver(IDX[s], IDX[s].frames[i], ms); } catch (e) { console.warn(e); } finally { ocupa = false; } if (!corre) hora(hora_, false); }
  async function ponIr(i){
    const k = "" + i; if (!op.ir || !on.ir || ocupaIr || k === puestaIr) return; puestaIr = k; if (i < 0) return m.setLayoutProperty(op.ir, "visibility", "none"); ocupaIr = true;
    try { const f = await campo(cuadros[i], "tb"), c = document.createElement("canvas"); c.width = nx; c.height = ny; const g = c.getContext("2d"), q = g.createImageData(nx, ny); for (let j = 0; j < f.length; j++) { const v = color(f[j]); if (v) q.data.set(v, j * 4); } g.putImageData(q, 0, 0);
      const [w, s, e, n] = J.bbox; m.getSource(op.ir).updateImage({url:c.toDataURL(), coordinates:[[w, n], [e, n], [e, s], [w, s]]}); if (on.ir) m.setLayoutProperty(op.ir, "visibility", "visible"); }
    catch (e) { console.warn(e); } finally { ocupaIr = false; } if (!corre) hora(hora_, false); }
  function hora(ms, andando){
    hora_ = ms; corre = !!andando; if (!m || !(on.nubes || on.ir || on.gotas || on.cmorph)) return; const a = performance.now();
    if (a - ult < RITMO) { clearTimeout(reloj); reloj = setTimeout(() => hora(hora_, corre), RITMO + 5 - (a - ult)); return; }
    ult = a; const i = cual(ms); pon3(i, RITMO - 30); ponIr(i); ponG(i, RITMO - 30); if (on.cmorph) ponC(); if (i >= 0) { const d = cuadros[Math.min(cuadros.length - 1, i + 12)].d; if (!dias.has(d)) dia(d).catch(() => {}); }   // the next day is read ahead
  }
  const opacidad = v => { if (v !== undefined) { base = .9 * (v / 100) ** 2; if (m) transparencia(); } return base; };
  // white as seen from above, or the height classes of the tablero's 2D layer
  const pinta = () => n3?.color(document.querySelector("#nubC")?.checked ? "ht" : "ir");
  // NOAA's height of the cloud under a point of the screen, km
  const toca = pt => on.nubes && n3 && !cerca ? n3.toca(pt) : null;
  // the values of the rain layers that are on, for the popups of the pages; "" when there is none
  const texto = (la, lo) => { const L = [], a = on.gotas ? g3?.mm(la, lo) : null, b = on.cmorph ? CM.mm(CM.cual(hora_), la, lo) : null, v = (x, u) => x < .5 ? "menos de 0,5 mm/h" : `${u}${nf(x)} mm/h`;
    if (a != null) L.push(`🌧️ Lluvia ${J.sat}: ${v(a, "unos ")}`); if (b != null) L.push(`🌧️ Lluvia CMORPH: ${v(b, "")}`); return L.map(x => "<br>" + x).join(""); };
  const N = {poner, ver, hora, texto, opacidad, toca, cuadro:ms => { const i = cual(ms); return i < 0 ? null : cuadros[i]; }, sat:J.sat, det:J.det, get lista(){ return !ocupa && !ocupaIr && !ocupaG; }, get cerca(){ return cerca; }, get gotas(){ return g3?.gotas() ?? 0; }, cm:CM, on}; return N;
}
// ☁️ Nubes view: switches the layer on and shows the clouds denser; the other views go back to the reader's own setting so the ground is seen
let suya = null;
function vista(si){
  const c = document.querySelector("#cNub"), d = document.querySelector("#nubD"), pone = v => { d.value = v; d.dispatchEvent(new Event("input")); };
  if (si) { if (!c.checked && !c.disabled) c.click(); if (suya === null) { suya = d.value; if (+d.value < 85) pone(85); } }
  else if (suya !== null) { if (+d.value === 85) pone(suya); suya = null; }
}
return {cargar, cmorph, controles, quiere, vista, LEYENDA};
})();
