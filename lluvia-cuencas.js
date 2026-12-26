/* 🌧️ Lluvia por cuenca, parte alta, media y baja (Jack 2026-12-25), para el Visor de lluvia 3D.
   Datos: data/lluvia-cuencas/partes.png + partes.json (qué píxel es de qué parte, tools/cuencas_partes.py) y un archivo por mes con los mm de cada
   hora en cada parte (tools/lluvia_cuencas.py, imágenes de NOAA cada 10 minutos). Los meses cerrados están en el sitio; el mes en curso, en la rama
   goes-datos, carpeta cuencas/. Lo único que se calcula aquí es la suma de las horas del periodo. Las imágenes que faltan se cuentan, no se rellenan.
   Uso: await LluviaCuencas.abrir() → {cuencas, …} · await LluviaCuencas.suma(desde, hasta) (ms, horas en punto) → {mm[72], n, pide}
        LluviaCuencas.sumaMun(desde, hasta) → {mm[47], n, pide}, municipios
        LluviaCuencas.series(desde, hasta, paso) → mm de cada paso · LluviaCuencas.en(lon, lat) → parte (0 a 71) o -1 · parte = 3 × cuenca + (0 alta, 1 media, 2 baja) */
window.LluviaCuencas = (() => {
"use strict";
const H = 36e5, N = 72, NM = 47, ESC = .002, SITIO = "data/lluvia-cuencas/", RAMA = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/goes-datos/cuencas/", INICIO = Date.UTC(2026, 0, 1);
let J = null, Z = null, pJ = null, fin = null; const MES = new Map();
const abrir = () => pJ ||= (async () => {
  const j = await (await fetch(SITIO + "partes.json?v=1")).json(), im = await createImageBitmap(await (await fetch(SITIO + "partes.png?v=1")).blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"}), c = document.createElement("canvas"); c.width = j.nx; c.height = j.ny;
  const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, j.nx, j.ny).data; Z = Uint8Array.from({length:j.nx * j.ny}, (_, i) => d[4 * i]); await reciente(); return J = j; })().catch(e => { pJ = null; throw e; });
const horasMes = a => (Date.UTC(new Date(a).getUTCFullYear(), new Date(a).getUTCMonth() + 1) - a) / H, iniMes = t => Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth());
const bajar = async u => { const r = await fetch(u, {cache:"no-cache"}); if (!r.ok) throw new Error(u + ": " + r.status); const j = await r.json(), b = atob(j.mm), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return {a:Date.parse(j.ini), h:j.h, n:j.n, v:new Uint16Array(a.buffer), u:j.mu ? new Uint16Array(Uint8Array.from(atob(j.mu), c => c.charCodeAt(0)).buffer) : null}; };
// a closed month comes with the site; the one in course, and any the site only has in part, from the branch
function mes(a){ if (!MES.has(a)) MES.set(a, (async () => { const f = new Date(a).toISOString().slice(0, 7) + ".json", r = () => bajar(RAMA + f + "?t=" + Math.floor(Date.now() / 3e5)); let s = null;
  if (a === iniMes(Date.now())) return r().catch(() => bajar(SITIO + f)); try { s = await bajar(SITIO + f); } catch { return r(); } return s.h >= horasMes(a) ? s : r().catch(() => s); })().catch(e => { MES.delete(a); throw e; })); return MES.get(a); }
// the end of the last whole hour that has all its images (or that has images after it)
async function reciente(){ for (const a of [iniMes(Date.now()), iniMes(iniMes(Date.now()) - 1)]) { const d = await mes(a).catch(() => null); if (!d) continue; let k = d.h - 1; while (k >= 0 && !d.n[k]) k--; if (k >= 0 && d.n[k] < 6 && Date.now() - (d.a + (k + 1) * H) < 2 * H) k--; if (k >= 0) return fin = d.a + (k + 1) * H; } throw new Error("sin datos"); }
async function meses(de, a){ const o = []; for (let t = iniMes(de); t < a; t = t + horasMes(t) * H) o.push(mes(t)); return Promise.all(o); }
async function series(de, a, paso){ const M = await meses(de, a), n = Math.ceil((a - de) / paso), mm = Array.from({length:n}, () => new Float64Array(N)), hay = new Uint16Array(n);
  for (const d of M) for (let k = Math.max(0, (de - d.a) / H), z = Math.min(d.h, (a - d.a) / H); k < z; k++) { const q = Math.floor((d.a + k * H - de) / paso), s = mm[q]; hay[q] += d.n[k]; for (let i = 0; i < N; i++) s[i] += d.v[k * N + i] * ESC; }
  return {mm, hay, de, a, paso}; }
async function suma(de, a){ const s = await series(de, a, a - de); return {mm:s.mm[0], n:s.hay[0], pide:Math.round((a - de) / H) * 6, de, a}; }
// the same sum for each municipio, in the order of data/analisis/limites.json; null if a month does not have them (only since December 2026)
async function sumaMun(de, a){ const mm = new Float64Array(NM); let n = 0; for (const d of await meses(de, a)) { if (!d.u) return null; for (let k = Math.max(0, (de - d.a) / H), z = Math.min(d.h, (a - d.a) / H); k < z; k++) { n += d.n[k]; for (let i = 0; i < NM; i++) mm[i] += d.u[k * NM + i] * ESC; } } return {mm, n, pide:Math.round((a - de) / H) * 6}; }
const en = (lo, la) => { if (!J) return -1; const x = Math.floor((lo - J.caja[0]) / J.paso), y = Math.floor((J.caja[3] - la) / J.paso); return x < 0 || y < 0 || x >= J.nx || y >= J.ny ? -1 : Z[y * J.nx + x] - 1; };
// the whole cuenca: its three parts by their area
const toda = (mm, c) => { const k = J.cuencas[c].km2p; return (mm[3 * c] * k[0] + mm[3 * c + 1] * k[1] + mm[3 * c + 2] * k[2]) / (k[0] + k[1] + k[2]); };
// one flat colour per part, thin line between parts, dark line between cuencas; sel = a cuenca to bring out
function lienzo(mm, color){ const {nx, ny} = J, c = document.createElement("canvas"); c.width = nx; c.height = ny; const g = c.getContext("2d"), q = g.createImageData(nx, ny), d = q.data, C = Array.from({length:N}, (_, i) => color(mm[i]) || [255, 255, 255, 150]);
  for (let i = 0; i < nx * ny; i++) { const z = Z[i]; if (!z) continue; const e = Z[i + 1], s = Z[i + nx], k = Math.floor((z - 1) / 3), o = x => x && Math.floor((x - 1) / 3) !== k, p = o(e) || o(s) ? [11, 42, 91, 255] : e && e !== z || s && s !== z ? [255, 255, 255, 235] : C[z - 1]; d.set(p, i * 4); } g.putImageData(q, 0, 0); return c; }
const renovar = () => { MES.delete(iniMes(Date.now())); return J ? reciente().catch(() => fin) : null; };
return {abrir, suma, sumaMun, series, en, toda, lienzo, renovar, INICIO, get fin(){ return fin; }, get info(){ return J; }};
})();
