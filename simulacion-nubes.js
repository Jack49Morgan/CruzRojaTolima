/* ☁️ Clouds of the event in the Simulación pages (Jack 2026-12-24): NOAA's cloud tops in 3D and the GOES infrared image on the ground,
   both following the page's time bar. Used by simulacion-monteria.js (GOES-19) and simulacro3d.js (Combeima 2021, GOES-16).
   Data: nubes.json + nubes/<day>.webp of the event, made by tools/simulacion_nubes.py; only what NOAA published, nothing calculated.
   The 3D drawing is the tablero's (nubes3d.js, with goes-productos.js to read the values). Load it after those two and simulacion-mapa.js.
   While playing, the image changes at most every 0.35 s and blends into the next one: no flashing (Jack's rule).
   Seen from close the clouds would hide the ground, so they fade as the map comes nearer, until they are gone (N.cerca).
   N.opacidad(15..100): how dense they look (nubD in the pages); only drawing.
   Usage: const N = await SimNubes.cargar(dir); N.poner(map, {ir:"id of an image source"}); N.ver({nubes, ir}); N.hora(ms, playing); N.cuadro(ms) */
const SimNubes = (() => {
"use strict";
const VER = "?v=1", RITMO = 350, HUECO = 100 * 6e4;   // HUECO: an image is used up to 100 min after its hour
const LIGERO = navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches;
// colours of the infrared image, the same as tools/simulacro_goes.py: grey = low or thin cloud, from −23 °C in colour
const PAL = [[160, 255, 255, 255], [180, 200, 40, 200], [195, 220, 20, 30], [205, 245, 120, 20], [215, 250, 230, 40], [225, 40, 200, 80], [235, 40, 90, 230], [250, 120, 200, 255]];
function color(k){
  if (!(k < 290)) return null; if (k >= 250) { const f = (290 - k) / 40, v = 140 + 100 * f; return [v, v, v, f * 190]; }
  let i = 1; while (i < PAL.length - 1 && k > PAL[i][0]) i++; const [a, b] = [PAL[i - 1], PAL[i]], f = Math.max(0, (k - a[0]) / (b[0] - a[0])); return [1, 2, 3].map(j => a[j] + (b[j] - a[j]) * f).concat(215);
}
const ALTURAS = () => (window.GoesProd?.P.ht.bins || []).map(b => `<span style="white-space:nowrap;display:inline-flex;align-items:center;gap:4px;margin:0 10px 2px 0;font-size:12px"><i style="width:11px;height:11px;border-radius:3px;background:${b.color}"></i>${b.t}</span>`).join("") + `<span style="font-size:12px">km sobre el nivel del mar</span>`;
const LEYENDA = `<div style="height:9px;border-radius:4px;margin-top:5px;background:linear-gradient(90deg,#fff,#c828c8 22%,#dc141e 38%,#f57814 47%,#fae628 56%,#28c850 65%,#285ae6 75%,#78c8ff 88%,#bbb)"></div><div style="display:flex;justify-content:space-between;font-size:12px"><span>−110 °C</span><span>−65</span><span>−40</span><span>−23</span></div>`;

async function cargar(dir){
  const r = await fetch(dir + "nubes.json" + VER); if (!r.ok) throw new Error("nubes " + r.status); const J = await r.json(), {nx, ny, cols} = J, alt = J.det === 2 ? "ht2" : "ht", dias = new Map();
  const cuadros = Object.entries(J.dias).flatMap(([d, hs]) => hs.map((h, i) => ({t:`${d}T${h}`, d, i, ms:Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6), +h.slice(0, 2), +h.slice(2)), p:[alt, "tb"]})));
  // one day = one picture; red = height, green = temperature
  function dia(d){
    let p = dias.get(d); if (p) { dias.delete(d); dias.set(d, p); return p; }
    p = (async () => { const q = await fetch(`${dir}nubes/${d}.webp${VER}`); if (!q.ok) throw new Error("nubes " + q.status); const im = await createImageBitmap(await q.blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close(); const a = g.getImageData(0, 0, c.width, c.height).data, o = new Uint8Array(a.length / 2);
      for (let i = 0, j = 0; i < a.length; i += 4) { o[j++] = a[i]; o[j++] = a[i + 1]; } return o; })();
    p.catch(() => dias.delete(d)); dias.set(d, p); if (dias.size > (LIGERO ? 4 : 12)) dias.delete(dias.keys().next().value); return p;
  }
  async function campo(f, k){
    const a = await dia(f.d), W = nx * cols, x0 = f.i % cols * nx, y0 = Math.floor(f.i / cols) * ny, o = new Float32Array(nx * ny), e = J.enc[k === "tb" ? "tb" : "ht"], c = k === "tb" ? 1 : 0;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const v = a[((y0 + y) * W + x0 + x) * 2 + c]; o[y * nx + x] = v ? e.b + (v - 1) * e.a : NaN; } return o;
  }
  // the same images in the form nubes3d.js reads (GoesProd.field looks in the cache first). «r»: only the clouds over the cut-out block
  const indice = rec => { const fs = rec ? cuadros.map(f => ({...f, t:f.t + "r"})) : cuadros, por = new Map(fs.map(f => [f.t, f])); let fuera = null;
    const cache = {size:0, has:() => true, set(){}, get:async k => { const [t, p] = k.split("/"), o = await campo(por.get(t), p); if (!rec) return o;
      fuera ||= Uint8Array.from(o, (_, i) => +!SimMapa.dentro(J.bbox[0] + (i % nx + .5) * J.step, J.bbox[3] - (Math.floor(i / nx) + .5) * J.step)); for (let i = 0; i < o.length; i++) if (fuera[i]) o[i] = NaN; return o; }};
    return {nx, ny, step:J.step, bbox:J.bbox, frames:fs, cache}; };
  const IDX = [indice(false), indice(true)];
  // index of the image of a moment: the last one before it
  const cual = ms => { let a = 0, b = cuadros.length; while (a < b) { const c = (a + b) >> 1; cuadros[c].ms <= ms ? a = c + 1 : b = c; } return a && ms - cuadros[a - 1].ms <= HUECO ? a - 1 : -1; };

  let m = null, op = {}, n3 = null, on = {nubes:false, ir:false}, ult = 0, puesta = "", puestaIr = "", ocupa = false, ocupaIr = false, hora_ = 0, corre = false, reloj = 0, base = .2, cerca = false;
  const transparencia = () => { if (!n3) return; const z = m.getZoom() - (innerWidth <= 820 ? -.7 : 0), k = Math.min(1, Math.max(0, (z - (op.lejos ?? 9.4)) / ((op.cerca ?? 11.4) - (op.lejos ?? 9.4)))); n3.opacidad(base * (1 - k) + (op.minima ?? 0) * k); cerca = k === 1 && !op.minima; };
  function poner(mapa, o = {}){ m = mapa; op = o;
    const c = document.querySelector("#nubC"), l = document.querySelector("#nubL"); if (c) { l.innerHTML = ALTURAS(); const cambia = () => { l.hidden = !c.checked; pinta(); }; c.onchange = cambia; cambia(); }
    m.on("zoom", transparencia); SimMapa.alCambiar(() => { puesta = ""; hora(hora_, false); }); }
  function ver(q){ Object.assign(on, q); if (!m) return;
    if (on.nubes && !n3) { try { n3 = Nubes3D.crear(m); const e = n3.error(); if (e) throw new Error(e); transparencia(); pinta(); } catch (e) { console.warn("Nubes 3D", e); on.nubes = false; op.falla?.(); } }
    if (!on.nubes && n3) { n3.quitar(); n3 = null; } puesta = ""; if (op.ir && !on.ir) m.setLayoutProperty(op.ir, "visibility", "none"); puestaIr = ""; hora(hora_, false); }
  async function pon3(i, ms){
    const s = +SimMapa.suelto, k = s + "|" + i; if (!n3 || ocupa || k === puesta) return; puesta = k; ocupa = true;
    try { if (i < 0) { n3.quitar(); n3 = Nubes3D.crear(m); transparencia(); pinta(); } else await n3.ver(IDX[s], IDX[s].frames[i], ms); } catch (e) { console.warn(e); } finally { ocupa = false; } if (!corre) hora(hora_, false); }
  async function ponIr(i){
    const k = "" + i; if (!op.ir || !on.ir || ocupaIr || k === puestaIr) return; puestaIr = k; if (i < 0) return m.setLayoutProperty(op.ir, "visibility", "none"); ocupaIr = true;
    try { const f = await campo(cuadros[i], "tb"), c = document.createElement("canvas"); c.width = nx; c.height = ny; const g = c.getContext("2d"), q = g.createImageData(nx, ny); for (let j = 0; j < f.length; j++) { const v = color(f[j]); if (v) q.data.set(v, j * 4); } g.putImageData(q, 0, 0);
      const [w, s, e, n] = J.bbox; m.getSource(op.ir).updateImage({url:c.toDataURL(), coordinates:[[w, n], [e, n], [e, s], [w, s]]}); if (on.ir) m.setLayoutProperty(op.ir, "visibility", "visible"); }
    catch (e) { console.warn(e); } finally { ocupaIr = false; } if (!corre) hora(hora_, false); }
  function hora(ms, andando){
    hora_ = ms; corre = !!andando; if (!m || !(on.nubes || on.ir)) return; const a = performance.now();
    if (a - ult < RITMO) { clearTimeout(reloj); reloj = setTimeout(() => hora(hora_, corre), RITMO + 5 - (a - ult)); return; }
    ult = a; const i = cual(ms); pon3(i, RITMO - 30); ponIr(i); if (i >= 0) { const d = cuadros[Math.min(cuadros.length - 1, i + 12)].d; if (!dias.has(d)) dia(d).catch(() => {}); }   // the next day is read ahead
  }
  const opacidad = v => { if (v !== undefined) { base = .9 * (v / 100) ** 2; if (m) transparencia(); } return base; };
  // white as seen from above, or the height classes of the tablero's 2D layer
  const pinta = () => n3?.color(document.querySelector("#nubC")?.checked ? "ht" : "ir");
  // NOAA's height of the cloud under a point of the screen, km
  const toca = pt => on.nubes && n3 && !cerca ? n3.toca(pt) : null;
  return {poner, ver, hora, opacidad, toca, cuadro:ms => { const i = cual(ms); return i < 0 ? null : cuadros[i]; }, sat:J.sat, det:J.det, get lista(){ return !ocupa && !ocupaIr; }, get cerca(){ return cerca; }, on};
}
// ☁️ Nubes view: switches the layer on and shows the clouds denser; the other views go back to the reader's own setting so the ground is seen
let suya = null;
function vista(si){
  const c = document.querySelector("#cNub"), d = document.querySelector("#nubD"), pone = v => { d.value = v; d.dispatchEvent(new Event("input")); };
  if (si) { if (!c.checked && !c.disabled) c.click(); if (suya === null) { suya = d.value; if (+d.value < 85) pone(85); } }
  else if (suya !== null) { if (+d.value === 85) pone(suya); suya = null; }
}
return {cargar, vista, LEYENDA};
})();
