#!/usr/bin/env node
// Checks the map outlines before publishing (pages.yml) and on every pull request (revisar-scripts.yml), and stops when one
// is wrong. From 24 Dec 2026 to 2 Jan 2027 a text replacement over index.html moved 1,053 veredas and nothing noticed.
//  1. Veredas of veredas.js: compared with control points of the DANE original (tools/limites-referencia.json).
//  2. data/analisis/limites.json has the same outlines as veredas.js, and no page has a copy of its own.
//  3. The other outlines (municipios, department, national veredas and municipios, cuencas, rivers, roads, geology): equal to
//     the version that was approved, by fingerprint, and inside Colombia.
// Usage: node tools/revisar_limites.mjs [folder, for example _site]
//        node tools/revisar_limites.mjs --actualizar     after a change made on purpose: accepts the new fingerprints, and
//                                                        only if the veredas still agree with the original
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url)), REF = path.join(AQUI, "limites-referencia.json");
const act = process.argv.includes("--actualizar"), DIR = path.resolve(process.argv.slice(2).find(a => !a.startsWith("--")) || path.join(AQUI, ".."));
const ref = JSON.parse(fs.readFileSync(REF, "utf8")), leer = f => fs.readFileSync(path.join(DIR, f), "utf8");
const malos = [], mal = t => malos.push(t);
const TOL = 40, KX = Math.cos(4.2 * Math.PI / 180) * 111195, KY = 110600;   // metres; the outlines are at most ~26 m off

// value of a top-level constant of a page or script, minified or not (the literal is found by its brackets)
function constante(src, nombre){
  const m = new RegExp(`\\b${nombre}\\s*=\\s*(?=[\\[{])`).exec(src); if (!m) throw new Error(`no está ${nombre}`);
  let i = m.index + m[0].length, n = 0, q = ""; const a = i;
  for (; i < src.length; i++) { const c = src[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = ""; }
    else if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "[" || c === "{") n++;
    else if ((c === "]" || c === "}") && !--n) break; }
  return JSON.parse(JSON.stringify(vm.runInNewContext("(" + src.slice(a, i + 1) + ")")));
}
function dec(s){
  const out = []; let i = 0, x = 0, y = 0;
  const nx = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; if (!(b >= 0 && b < 64)) throw new Error("caracteres que no son de un contorno"); r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { y += nx(); x += nx(); out.push([x / 1e4, y / 1e4]); } return out;
}
const lejos = ([x, y], rings) => { let d = Infinity;   // metres from a point to the nearest line of the outline
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const ax = (r[i - 1][0] - x) * KX, ay = (r[i - 1][1] - y) * KY, bx = (r[i][0] - x) * KX - ax, by = (r[i][1] - y) * KY - ay;
    const t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / (bx * bx + by * by || 1))); d = Math.min(d, Math.hypot(ax + t * bx, ay + t * by)); }
  return d; };
const area = r => { let a = 0; for (let i = 1; i < r.length; i++) a += (r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1]) * KX * KY; return Math.abs(a / 2) / 1e4; };

// ---- 1. veredas against the original
const V = constante(leer("veredas.js"), "INC_VEREDAS");
if (V.f.length !== ref.veredas.length) mal(`veredas.js tiene ${V.f.length} veredas y el original ${ref.veredas.length}`);
const anillos = [];
V.f.forEach(([m, n, polys], i) => {
  const o = ref.veredas[i], q = `${n} (${V.m[m]})`; if (!o) return;
  if (o[0] !== V.m[m] || o[1] !== n) return mal(`posición ${i}: ${q}; en la referencia es ${o[1]} (${o[0]})`);
  let p; try { p = polys.map(x => x.map(dec)); } catch (e) { return mal(`${q}: ${e.message}`); }
  const rs = p.flat(), pts = rs.flat(); anillos.push(...rs);
  if (rs.some(r => r.length < 4 || r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1])) return mal(`${q}: contorno sin cerrar`);
  const d = Math.max(...o[4].map(c => lejos(c, rs)));
  if (d > TOL) return mal(`${q}: el contorno está a ${Math.round(d)} m del original`);
  const c = [0, 1].flatMap(k => { const v = pts.map(z => z[k]); return [Math.min(...v), Math.max(...v)]; }), b = o[3];
  const e = Math.max(Math.abs(c[0] - b[0]) * KX, Math.abs(c[1] - b[2]) * KX, Math.abs(c[2] - b[1]) * KY, Math.abs(c[3] - b[3]) * KY);
  if (e > TOL) return mal(`${q}: los extremos están a ${Math.round(e)} m de los del original`);
  const ha = p.reduce((s, x) => s + area(x[0]) - x.slice(1).reduce((t, h) => t + area(h), 0), 0);
  if (Math.abs(ha - o[2]) > Math.max(5, o[2] * .1)) mal(`${q}: ${ha.toFixed(0)} ha; en el original, ${o[2]}`);
});
// every point of the municipal lines drawn with the veredas is a point of a vereda
const puntos = new Set(anillos.flat().map(String));
for (const [m, rs] of V.mb) try {
  if (rs.flatMap(dec).some(p => !puntos.has(String(p)))) mal(`límite municipal de ${V.m[m]} (capa de veredas): no coincide con sus veredas`);
} catch (e) { mal(`límite municipal de ${V.m[m]} (capa de veredas): ${e.message}`); }

// ---- 2. one single copy
if (JSON.stringify(JSON.parse(leer("data/analisis/limites.json")).v) !== JSON.stringify(V.f)) mal("data/analisis/limites.json no tiene los mismos contornos que veredas.js");
if (/\bVEREDAS\s*=\s*\{\s*"?m"?\s*:\s*\[\s*"/.test(leer("index.html").replace(/INC_VEREDAS/g, ""))) mal("index.html tiene otra vez su propia copia de las veredas: debe usar veredas.js");

// ---- 3. the other outlines
const otros = {"veredas.js": () => V, "index.html TOLIMA_GEO": () => constante(leer("index.html"), "TOLIMA_GEO"), "limites-tolima.js": () => constante(leer("limites-tolima.js"), "TOLIMA_DEP")};
const lista = d => fs.readdirSync(path.join(DIR, d)).filter(f => f.endsWith(".json")).sort().map(f => `${d}/${f}`);
for (const f of ["data/municipios-tolima.json", "data/colombia-municipios.json", "data/vias-tolima.json", "data/invias-red-tolima.json", "data/machin/rios.json", "data/geologia/mapa.json", "data/geologia/lineas.json",
  ...lista("data/colombia"), ...lista("data/cuencas"), ...lista("data/cuencas/red"), ...lista("data/cuencas/szh"), ...lista("data/cuencas/zonif")]) otros[f] = () => JSON.parse(leer(f));
const fuera = o => { let n = 0; const ver = c => { if (typeof c?.[0] === "number") { if (!(c[0] > -82 && c[0] < -66 && c[1] > -4.5 && c[1] < 14)) n++; } else if (Array.isArray(c)) c.forEach(ver); };
  (function rec(x){ if (Array.isArray(x)) x.forEach(rec); else if (x && typeof x === "object") { if (x.coordinates) ver(x.coordinates); else Object.values(x).forEach(rec); } })(o); return n; };
const huellas = {};
for (const [n, f] of Object.entries(otros)) try {
  const o = f(), k = fuera(o); huellas[n] = createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 16);
  if (k) mal(`${n}: ${k} puntos fuera de Colombia`);
  if (!act && huellas[n] !== ref.huellas[n]) mal(`${n}: ${ref.huellas[n] ? "los contornos cambiaron" : "archivo nuevo"}. Si es a propósito, revíselos en el mapa y ejecute node tools/revisar_limites.mjs --actualizar`);
} catch (e) { mal(`${n}: ${e.message}`); }
if (!act) for (const n of Object.keys(ref.huellas)) if (!(n in otros)) mal(`${n}: falta el archivo`);

if (malos.length) {
  console.log(malos.slice(0, 40).map(t => (process.env.GITHUB_ACTIONS ? "::error::" : "ERROR ") + t).join("\n") + (malos.length > 40 ? `\n… y ${malos.length - 40} más` : ""));
  console.log(`${malos.length} problemas en los contornos: no se publica`); process.exit(1);
}
if (act) fs.writeFileSync(REF, fs.readFileSync(REF, "utf8").replace(/"huellas":\{[^}]*\}/, () => `"huellas":${JSON.stringify(huellas)}`));
console.log(`Contornos correctos: ${V.f.length} veredas comparadas con el original del DANE y ${Object.keys(huellas).length} capas sin cambios`);
