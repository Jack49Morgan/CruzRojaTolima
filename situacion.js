/* 🇨🇴 Situación Colombia (situacion.html, Jack 2026-12-27): everything published about one place and some dates, in any departamento of
   Colombia. For what is still developing (the rains of Nariño, December 2026) and for what already happened.
   A situation = {id, titulo, dep, mun, desde, hasta (null = still going on), notas}. Those of the SAT, with their reports and links:
   data/situaciones.json. Those of each person: table public.situaciones (supabase/situaciones.sql) or, without it, this browser.
     Lluvia medida, ríos  IDEAM stations, datos.gov.co: 57sv-p2fu (the last hours), s54a-sgyg and bdmn-sqnh (history), hp9r-jxuu (which river)
     Lluvia por satélite  NASA IMERG every 30 minutes (GIBS): the page adds up the images; missing ones are counted and said
     Pronóstico           IDEAM's WRF by municipio (tools/horas_ideam.py, branch datos-pronosticos)
     Alertas, Copernicus  data/situacion-externo.json (tools/situacion_externo.py)
     Imágenes             NASA GIBS: GOES-19 clouds, VIIRS photo of the day and VIIRS flood detection
     Sismos USGS · Emergencias anteriores UNGRD (datos.gov.co wwkg-r6te 2019-2022, rgre-6ak4 2023-2024)
   Only published data (Jack's rule): the page adds, sorts and draws, it estimates nothing. */
(() => {
"use strict";
const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d}), mm = v => v == null ? "sin dato" : `${num(v, v > 0 && v < 9.95 ? 1 : 0)} mm`;
const llano = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(), sid = id => String(id).replace(/^0+/, "");
const H = 36e5, D = 864e5, MEDIA = 18e5, p2 = n => String(n).padStart(2, "0"), SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
// Colombia time, day first
const bo = ms => new Date(ms - 5 * H), iso = ms => bo(ms).toISOString().slice(0, 10), t0 = d => Date.parse(d + "T00:00:00-05:00"), dma = d => d.split("-").reverse().join("/"), dm = d => dma(d).slice(0, 5);
const hora = ms => bo(ms).toISOString().slice(11, 16), dia = ms => `${SEM[bo(ms).getUTCDay()]} ${dm(iso(ms))}`, momento = ms => `${dm(iso(ms))} ${hora(ms)}`;
const enlace = (u, t) => `<a href="${esc(/^https:\/\//.test(u) ? u : "#")}" target="_blank" rel="noopener">${esc(t)}</a>`;
const RAMA = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/", GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/", CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const VACIO = {type:"FeatureCollection", features:[]}, PIX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const pide = async (u, op) => { const r = await fetch(u, op); if (!r.ok) throw new Error(`${new URL(u, location.href).host} ${r.status}`); return r.json(); };
const soc = (id, q) => pide(`https://www.datos.gov.co/resource/${id}.json?` + new URLSearchParams({$limit:"50000", ...q}));

// departamentos by DANE code. s = how other datasets write them, when it is not just the name without accents
const DEP = {"05":"Antioquia", "08":"Atlántico", "11":"Bogotá", "13":"Bolívar", "15":"Boyacá", "17":"Caldas", "18":"Caquetá", "19":"Cauca", "20":"Cesar", "23":"Córdoba", "25":"Cundinamarca", "27":"Chocó", "41":"Huila", "44":"La Guajira", "47":"Magdalena", "50":"Meta", "52":"Nariño", "54":"Norte de Santander", "63":"Quindío", "66":"Risaralda", "68":"Santander", "70":"Sucre", "73":"Tolima", "76":"Valle del Cauca", "81":"Arauca", "85":"Casanare", "86":"Putumayo", "88":"San Andrés", "91":"Amazonas", "94":"Guainía", "95":"Guaviare", "97":"Vaupés", "99":"Vichada"};
const OTROS = {"11":["Bogotá D.C.", "BOGOTA, D.C.", "Bogota D.C.", "BOGOTÁ D.C."], "88":["Archipielago De San Andres, Providencia Y Santa Catalina", "ARCHIPIELAGO DE SAN ANDRES, PROVIDENCIA Y SANTA CATALINA"]};
const enDep = c => { const n = DEP[c], sin = n.normalize("NFD").replace(/[\u0300\u0301]/g, "").normalize("NFC"), may = t => t.replace(/(^| )(\p{L})/gu, (_, a, b) => a + b.toUpperCase());   // the ñ stays
  return `departamento in(${[...new Set([n, sin].flatMap(x => [x, may(x), x.toUpperCase()]).concat(OTROS[c] || []))].map(x => `'${x}'`).join(",")})`; };

// ---------- colours ----------
const ESC = [[1, "#d5e6f5", "1 a 10"], [10, "#93c0e6", "10 a 25"], [25, "#5a9bd6", "25 a 50"], [50, "#2f74bb", "50 a 100"], [100, "#1b4f96", "100 a 150"], [150, "#55409c", "150 a 250"], [250, "#8a3a9e", "250 a 400"], [400, "#b73c95", "400 o más"]];
const color = v => { let c = null; for (const [m, h] of ESC) if (v >= m) c = h; return c; }, ley = cl => `<div class="ley">${cl.map(c => `<span><i style="background:${c[1]}"></i>${c[2]}</span>`).join("")}</div>`;
const NIV = {roja:"#c62828", naranja:"#e07b00", amarilla:"#e8c100"}, ORD = {roja:3, naranja:2, amarilla:1};

// ---------- state ----------
let GEO = null, EXT = {}, SITIOS = [], MIAS = [], S = null, T = 0, INI = 0, FIN = 0, vez = 0, tab = "res", m = null, listo = null, abierta = null;
let R = {};   // what was read for this situation: est, rio, sat, pro, ale, sis, ant, err{}
const V = {pinta:"sat", foto:"", est:true, rio:true, zon:true, sis:false, cop:true}, vivo = () => !S.hasta || t0(S.hasta) + D > Date.now();
const muns = () => GEO.features.filter(f => f.properties.c.startsWith(S.dep)), mun = c => GEO.features.find(f => f.properties.c === c)?.properties, polis = f => f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
const caja = fs => { let w = 180, s = 90, e = -180, n = -90; for (const f of fs) for (const p of polis(f)) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); } return [w, s, e, n]; };
const enAnillo = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const dentro = (x, y, f) => polis(f).some(p => enAnillo(x, y, p[0]) && !p.slice(1).some(h => enAnillo(x, y, h)));
const nomEst = n => n.replace(/\s*\[\d+\]\s*$/, "").replace(/[\s-]*\bAUT$/, "").replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s.(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/ (De|Del|La|Las|El|Los|Y)(?= )/g, x => x.toLowerCase()).replace(/\bRio\b/g, "Río").replace(/\bCccp\b/, "CCCP").replace(/\bNarino\b/, "Nariño");
const nomMun = n => n && n === n.toUpperCase() ? nomEst(n) : n || "";   // the older sets write them in capitals

// ---------- IDEAM stations ----------
const ventanas = () => { const o = []; for (let a = INI; a < FIN; a += 8 * D) o.push([a, Math.min(FIN, a + 8 * D)]); return o; }, sq = ms => bo(ms).toISOString().slice(0, 19);
async function enFila(tareas, n = 4){ const o = []; let i = 0; await Promise.all(Array.from({length:n}, async () => { while (i < tareas.length) { const k = i++; o[k] = await tareas[k](); } })); return o; }
// rain by station and hour: {id, n, mun, la, lo, h: Map(start of the hour → [mm, readings])}
async function leerLluvia(){
  const g = "codigoestacion,nombreestacion,municipio,latitud,longitud,d,h", sel = "codigoestacion,nombreestacion,municipio,latitud,longitud,date_trunc_ymd(fechaobservacion) as d,date_extract_hh(fechaobservacion) as h,sum(valorobservado) as v,count(*) as n";
  const q = (id, a, b, x = "") => soc(id, {$select:sel, $group:g, $where:`${enDep(S.dep)} and fechaobservacion>='${sq(a)}' and fechaobservacion<'${sq(b)}' and valorobservado>=0${x}`});
  const filas = await enFila([...ventanas().map(([a, b]) => () => q("s54a-sgyg", a, b)), ...(vivo() ? [() => q("57sv-p2fu", INI, FIN + H, " and codigosensor='0240'")] : [])]), o = {};
  for (const x of filas.flat()) { const k = sid(x.codigoestacion), t = t0(x.d.slice(0, 10)) + x.h * H, e = o[k] ||= {id:k, n:nomEst(x.nombreestacion), mun:nomMun(x.municipio), la:+x.latitud, lo:+x.longitud, h:new Map()};
    // the two sets can hold the same hour: the one with more readings stays, they are never added together
    const ya = e.h.get(t); if (!ya || +x.n > ya[1]) e.h.set(t, [+x.v, +x.n]); }
  return Object.values(o).filter(e => e.la && e.lo).map(e => ({...e, h:new Map([...e.h].sort((a, b) => a[0] - b[0])), rara:raraLl(e)}));
}
// river (and tide) levels by hour, in metres
async function leerRios(){
  const sel = "codigoestacion,nombreestacion,municipio,latitud,longitud,fechaobservacion,valorobservado", q = (id, a, b, x = "") => soc(id, {$select:sel, $where:`${enDep(S.dep)} and fechaobservacion>='${sq(a)}' and fechaobservacion<'${sq(b)}'${x}`});
  const [filas, cat] = await Promise.all([enFila([...ventanas().map(([a, b]) => () => q("bdmn-sqnh", a, b)), ...(vivo() ? [() => q("57sv-p2fu", INI, FIN + H, " and codigosensor='0230'")] : [])]),
    soc("hp9r-jxuu", {$select:"codigo,corriente", $where:enDep(S.dep)}).catch(() => [])]), rio = new Map(cat.map(c => [sid(c.codigo), c.corriente])), o = {};
  for (const x of filas.flat()) { const k = sid(x.codigoestacion), v = +x.valorobservado; if (!(v > -5 && v < 60)) continue;
    (o[k] ||= {id:k, n:nomEst(x.nombreestacion), mun:nomMun(x.municipio), la:+x.latitud, lo:+x.longitud, rio:rio.get(k) || "", s:new Map()}).s.set(Date.parse(x.fechaobservacion.slice(0, 16) + "-05:00"), v); }
  return Object.values(o).filter(e => e.la && e.lo).map(e => { const s = [...e.s].sort((a, b) => a[0] - b[0]), mar = /pac[ií]fico|caribe|atl[aá]ntico|oc[eé]ano|mar /i.test(e.rio); return {...e, s, mar, rara:raraRio(s), rn:e.rio ? (mar ? "Nivel del mar" : "Río " + nomEst(e.rio)) : e.n}; });
}
// readings that look like a fault of the sensor. They are shown and marked, never corrected, and they stay out of the summary:
// more than 150 mm in one hour or 500 mm in one day, or a river that moves more than 4 m between two readings an hour apart at most
const raraLl = e => { let h = 0; const d = {}; for (const [t, x] of e.h) { h = Math.max(h, x[0]); const k = iso(t); d[k] = (d[k] || 0) + x[0]; } const q = Math.max(0, ...Object.values(d)); return h > 150 ? `marca ${num(h)} mm en una hora` : q > 500 ? `marca ${num(q)} mm en un día` : ""; };
const raraRio = s => { let j = 0; for (let i = 1; i < s.length; i++) if (s[i][0] - s[i - 1][0] <= H) j = Math.max(j, Math.abs(s[i][1] - s[i - 1][1])); return j > 4 ? `cambia ${num(j, 1)} m en una hora` : ""; }, ERR = "puede ser un error del sensor";
const suma = (e, a, b) => { let v = 0, n = 0; for (const [t, x] of e.h) if (t >= a && t < b) { v += x[0]; n++; } return {v, n}; };
const nivelEn = (e, t, max = 6 * H) => { let r = null; for (const p of e.s) { if (p[0] > t) break; r = p; } return r && t - r[0] <= max ? r : null; };

// ---------- satellite rain: NASA IMERG, half an hour per image, added up here ----------
const Z = 6, NP = 256 * 2 ** Z, pxX = lo => (lo + 180) / 360 * NP, pxY = la => { const s = Math.sin(la * Math.PI / 180); return (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * NP; }, lonP = x => x / NP * 360 - 180, latP = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / NP))) * 180 / Math.PI;
const Tz = ms => new Date(ms).toISOString().slice(0, 19) + "Z";
let TABLA = null;
async function tabla(){   // the colour of the picture → mm per hour (middle of its class)
  if (TABLA) return TABLA; const t = await (await fetch("https://gibs.earthdata.nasa.gov/colormaps/v1.3/GPM_Precipitation_Rate.xml")).text(), q = new Map(), v = [0];
  for (const e of t.matchAll(/<ColorMapEntry([^>]*)\/>/g)) { const c = /rgb="(\d+),(\d+),(\d+)"/.exec(e[1]), r = /\svalue="\[([^,]+),([^)]+)\)"/.exec(e[1]); if (!c || !r) continue; const a = parseFloat(r[1]), b = parseFloat(r[2]); if (!isFinite(a)) continue;
    q.set((+c[1] << 16) | (+c[2] << 8) | +c[3], v.length); v.push(isFinite(b) ? Math.sqrt(a * b) : a); }
  if (v.length < 100) throw new Error("tabla de colores de la NASA incompleta"); return TABLA = {q, v}; }
// first and last image of a GIBS layer between two moments, or null if it has none
async function dominio(capa, tms, a, b){ const x = await (await fetch(`${GIBS}1.0.0/${capa}/default/${tms}/all/${iso(a - D)}--${iso(b + D)}.xml`)).text(), d = (/<Domain>([^<]+)<\/Domain>/.exec(x) || [])[1]; if (!d) return null;
  const tr = d.split(",").map(r => r.split("/")).map(([i, f]) => [Date.parse(i), Date.parse(f || i)]); return {tr, ini:tr[0][0], fin:tr.at(-1)[1]}; }
async function leerSat(yo){
  const dom = await dominio("IMERG_Precipitation_Rate_30min", "GoogleMapsCompatible_Level6", INI, FIN); if (!dom) throw new Error("la NASA no tiene imágenes de estas fechas");
  const {q} = await tabla(), fs = muns(), b = caja(fs), x0 = Math.floor(pxX(b[0])) - 6, x1 = Math.ceil(pxX(b[2])) + 6, y0 = Math.floor(pxY(b[3])) - 6, y1 = Math.ceil(pxY(b[1])) + 6, W = x1 - x0, A = y1 - y0, ts = [];
  for (let t = INI; t < Math.min(FIN, dom.fin + MEDIA); t += MEDIA) ts.push(t);
  const tej = []; for (let x = x0 >> 8; x <= (x1 - 1) >> 8; x++) for (let y = y0 >> 8; y <= (y1 - 1) >> 8; y++) tej.push([x, y]);
  // each municipio: its pixels, or the one of the town when it is smaller than a pixel
  const zona = new Map(fs.map(f => { const [w, s, e, n] = caja([f]), l = []; for (let y = Math.floor(pxY(n)); y <= pxY(s); y++) for (let x = Math.floor(pxX(w)); x <= pxX(e); x++) if (dentro(lonP(x + .5), latP(y + .5), f)) l.push((y - y0) * W + x - x0);
    const p = f.properties; return [p.c, l.length ? l : [(Math.floor(pxY(p.la)) - y0) * W + Math.floor(pxX(p.lo)) - x0]]; }));
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently:true}), im = new Array(ts.length).fill(null); let hechas = 0, i = 0;
  await Promise.all(Array.from({length:14}, async () => { while (i < ts.length && yo === vez) { const k = i++, o = new Uint8Array(W * A);
    try { const bs = await Promise.all(tej.map(async ([x, y]) => { const r = await fetch(`${GIBS}IMERG_Precipitation_Rate_30min/default/${Tz(ts[k])}/GoogleMapsCompatible_Level6/${Z}/${y}/${x}.png`); if (!r.ok) throw 0; return createImageBitmap(await r.blob()); }));
      bs.forEach((bm, j) => { g.clearRect(0, 0, 256, 256); g.drawImage(bm, 0, 0); bm.close(); const d = g.getImageData(0, 0, 256, 256).data, X = tej[j][0] * 256, Y = tej[j][1] * 256;
        for (let y = Math.max(y0, Y); y < Math.min(y1, Y + 256); y++) for (let x = Math.max(x0, X); x < Math.min(x1, X + 256); x++) { const p = ((y - Y) * 256 + x - X) * 4; if (d[p + 3]) o[(y - y0) * W + x - x0] = q.get((d[p] << 16) | (d[p + 1] << 8) | d[p + 2]) || 0; } });
      im[k] = o; } catch { /* missing image: counted below */ }
    if (++hechas % 24 === 0 && yo === vez) cargando(`Sumando la lluvia del satélite: ${Math.round(hechas / ts.length * 100)} %`); } }));
  if (!im.some(Boolean)) throw new Error("la NASA no respondió");
  return {ts, im, zona, den:new Set([...zona.values()].flat()), W, A, fin:ts.at(-1) + MEDIA, esq:[[lonP(x0), latP(y0)], [lonP(x1), latP(y0)], [lonP(x1), latP(y1)], [lonP(x0), latP(y1)]], pix:(lo, la) => { const x = Math.floor(pxX(lo)) - x0, y = Math.floor(pxY(la)) - y0; return x < 0 || y < 0 || x >= W || y >= A ? -1 : y * W + x; }}; }
// total up to a moment (kept until the moment changes)
function satHasta(t){ const s = R.sat; if (!s) return null; if (s.t === t) return s; const v = TABLA.v, o = new Float32Array(s.W * s.A); let n = 0, faltan = 0; s.ts.forEach((x, k) => { if (x + MEDIA > t) return; n++; const f = s.im[k]; if (!f) { faltan++; return; } for (let p = 0; p < f.length; p++) if (f[p]) o[p] += v[f[p]] * .5; });
  s.t = t; s.sum = o; s.n = n; s.faltan = faltan; s.mun = new Map([...s.zona].map(([c, l]) => { let a = 0, x = 0; for (const p of l) { a += o[p]; x = Math.max(x, o[p]); } return [c, {med:a / l.length, max:x}]; })); return s; }

// ---------- the rest ----------
async function leerPro(){ if (!vivo()) return null; const d = await pide(RAMA + "datos-pronosticos/lluvia-ideam-municipios.json?t=" + Math.floor(Date.now() / 6e5)); if (Date.now() - t0(d.dia0) > 3 * D) throw new Error(`la última corrida es del ${dma(d.dia0)}`); return d; }
// rain days of the forecast (07:00 to 07:00) that have not finished: [{k, a (start)}]
const diasPro = () => R.pro ? Array.from({length:R.pro.dias}, (_, k) => ({k, a:t0(R.pro.dia0) + 7 * H + k * D})).filter(d => d.a + D > Date.now()) : [];
const proDe = (c, k) => { const f = R.pro?.mun[c]; return f && f[2 * k] != null ? {med:f[2 * k], max:f[2 * k + 1]} : null; };
const pro3 = c => { const l = diasPro().slice(0, 3).map(d => proDe(c, d.k)); return l.length && l.every(Boolean) ? l.reduce((s, x) => s + x.med, 0) : null; };
function leerAle(){   // IDEAM alerts that name a municipio of the departamento, or whose zone touches it
  if (!vivo()) return []; const fs = muns(), b = caja(fs), cs = new Set(fs.map(f => f.properties.c));
  const toca = (p, tipo) => { const xs = p.map(q => q[0]), ys = p.map(q => q[1]); if (Math.max(...xs) < b[0] || Math.min(...xs) > b[2] || Math.max(...ys) < b[1] || Math.min(...ys) > b[3]) return false;
    // sea and weather regions are drawn off the coast: it is enough that they overlap the box of the departamento
    return ["mar", "tiempo", "viento", "otro"].includes(tipo) || p.some(([x, y]) => fs.some(f => dentro(x, y, f))) || fs.some(f => enAnillo(f.properties.lo, f.properties.la, p)); };
  return (EXT.alertas?.items || []).map(a => ({...a, mun:a.mun.filter(c => cs.has(c)), zonas:a.zonas.filter(z => toca(z.p, a.tipo))})).filter(a => a.mun.length || a.zonas.length).map(a => ({...a, vence:Date.parse(a.hasta), vigente:Date.parse(a.hasta) > Date.now()})).sort((a, b) => b.vigente - a.vigente || ORD[b.nivel] - ORD[a.nivel]); }
const nivelMun = c => { let n = null; for (const a of R.ale || []) if (a.vigente && a.mun.includes(c) && (!n || ORD[a.nivel] > ORD[n.nivel])) n = a; return n; };
async function leerSis(){ const b = caja(muns()); return (await pide("https://earthquake.usgs.gov/fdsnws/event/1/query?" + new URLSearchParams({format:"geojson", minmagnitude:"4", starttime:Tz(INI), endtime:Tz(FIN), minlongitude:b[0] - 1, maxlongitude:b[2] + 1, minlatitude:b[1] - 1, maxlatitude:b[3] + 1}))).features; }
async function leerAnt(){   // UNGRD: how many of each kind since 2019, and the ones of these dates
  const w = enDep(S.dep), sets = ["wwkg-r6te", "rgre-6ak4"], cu = (await Promise.all(sets.map(i => soc(i, {$select:"evento,count(*) as n", $where:w, $group:"evento"})))).flat(), n = {};
  for (const x of cu) { const k = /COBERTURA VEGETAL|INCENDIO FORESTAL/.test(x.evento) ? "Incendio forestal" : nomEst(x.evento || "Sin tipo").replace(/^(.)(.*)$/, (_, a, r) => a + r.toLowerCase()).replace(/cion\b/, "ción").replace(/subita/, "súbita").replace(/maritimo/, "marítimo"); n[k] = (n[k] || 0) + +x.n; }
  let lista = null; if (S.desde < "2025-01-01") lista = (await soc(S.desde < "2023-01-01" ? "wwkg-r6te" : "rgre-6ak4", {$where:`${w} and fecha>='${S.desde}' and fecha<='${iso(FIN - 1)}T23:59:59'`, $order:"fecha", $limit:"300"}));
  return {n:Object.entries(n).sort((a, b) => b[1] - a[1]), lista}; }
const TIPO = {Flood:"Inundación", Earthquake:"Sismo", Wildfire:"Incendio", "Mass movement":"Deslizamiento", Storm:"Tormenta"}, nomCop = c => `${TIPO[c.tipo] || "Emergencia"} en ${[...new Set(c.zonas.map(z => z.n))].slice(0, 3).join(", ") || c.pais[0]}, ${c.pais.join(", ")}`;
const copCerca = () => { const b = caja(muns()); return (EXT.copernicus?.items || []).filter(c => { const f = Date.parse(c.fecha + "Z"); return c.lo > b[0] - 1.5 && c.lo < b[2] + 1.5 && c.la > b[1] - 1.5 && c.la < b[3] + 1.5 && f > INI - 20 * D && f < FIN + 5 * D; }); };

// ---------- opening a situation ----------
const cargando = t => { const c = $("#carga"); c.hidden = !t; if (t) c.textContent = t; };
async function abrir(s){
  const yo = ++vez; S = s; abierta = null; R = {err:{}}; INI = t0(s.desde); FIN = s.hasta ? Math.min(t0(s.hasta) + D, Math.ceil(Date.now() / H) * H) : Math.ceil(Date.now() / H) * H; T = FIN;
  history.replaceState(null, "", "#" + (SITIOS.includes(s) ? "s=" + s.id : new URLSearchParams({d:s.dep, ...(s.mun ? {m:s.mun} : {}), de:s.desde, ...(s.hasta ? {a:s.hasta} : {}), ...(s.titulo ? {t:s.titulo} : {})})));
  llenarCual(); reloj(); R.ale = leerAle(); R.cop = copCerca(); pintar(); await listo; if (yo !== vez) return; if (m) { encuadrar(); mapa(); }
  cargando("Leyendo las estaciones del IDEAM…");
  const lee = async (k, f) => { try { const v = await f(); if (yo !== vez) return; R[k] = v; } catch (e) { if (yo !== vez) return; console.warn(k, e); R.err[k] = e.message || "sin conexión"; } mapa(); pintar(); };
  await Promise.all([lee("est", leerLluvia), lee("rio", leerRios), lee("pro", leerPro), lee("sis", leerSis), lee("ant", leerAnt), lee("sat", () => leerSat(yo))]);
  if (yo === vez) { cargando(""); $("#leido").textContent = `Leído hoy a las ${hora(Date.now())}`; window.situacionLista = true; } }

// ---------- time bar ----------
function reloj(){ const r = $("#reloj"), n = Math.round((FIN - INI) / H), ds = Math.ceil(n / 24), paso = Math.ceil(ds / (innerWidth < 900 ? 5 : 8)); r.max = n; r.value = Math.round((T - INI) / H);
  $("#dias").innerHTML = Array.from({length:ds}, (_, k) => k % paso ? "" : `<span style="left:${k * 24 / n * 100}%">${dm(iso(INI + k * D))}</span>`).join(""); hora_(); }
function hora_(){ const fin = T >= FIN; $("#cuando").innerHTML = `${dia(Math.min(T, Date.now()))} · ${hora(Math.min(T, Date.now()))}<small>${fin && vivo() ? "Ahora" : `Suma desde el ${dm(S.desde)}`}</small>`; $("#men").disabled = T <= INI; $("#mas").disabled = fin; }
let espera = 0; const mover = t => { T = Math.max(INI, Math.min(FIN, t)); $("#reloj").value = Math.round((T - INI) / H); hora_(); clearTimeout(espera); espera = setTimeout(() => { mapa(); pintar(); }, 120); };

// ---------- map ----------
const pop = () => pop.x ||= new maplibregl.Popup({maxWidth:"300px", closeButton:true});
let marcas = [];
async function crearMapa(){
  const ig = await MapasIGAC.enRelieve().catch(() => null), nada = {visibility:"none"}, hib = MapasIGAC.de("igach");
  m = new maplibregl.Map({container:"map", center:[-73.5, 4.3], zoom:4.6, maxZoom:15, maxPitch:75, attributionControl:{compact:true}, fadeDuration:0, canvasContextAttributes:{preserveDrawingBuffer:true},
    locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Poner el norte arriba", "AttributionControl.ToggleAttribution":"Fuentes", "Popup.Close":"Cerrar"},
    style:{version:8, ...(ig ? {sprite:ig.sprite, glyphs:ig.glyphs} : {}), sources:{...(ig?.fuentes || {base:{type:"raster", tiles:[hib.t], tileSize:256, maxzoom:hib.z, attribution:MapasIGAC.ATTR}}), dem:Relieve.fuente(12), mun:{type:"geojson", data:VACIO, promoteId:"c"}, sat:{type:"image", url:PIX, coordinates:[[-79, 2], [-78, 2], [-78, 1], [-79, 1]]}, zon:{type:"geojson", data:VACIO}, sis:{type:"geojson", data:VACIO}, cop:{type:"geojson", data:VACIO}},
      layers:[{id:"fondo", type:"background", paint:{"background-color":"#dfe5e2"}}, ...(ig?.abajo || [{id:"base", type:"raster", source:"base"}]),
        {id:"foto", type:"background", layout:nada, paint:{"background-opacity":0}},
        {id:"mun-c", type:"fill", source:"mun", paint:{"fill-color":["coalesce", ["feature-state", "c"], "#ffffff"], "fill-opacity":["case", ["to-boolean", ["feature-state", "c"]], .62, 0]}},
        {id:"sat", type:"raster", source:"sat", layout:nada, paint:{"raster-opacity":.68, "raster-resampling":"nearest", "raster-fade-duration":0}},
        {id:"zon", type:"fill", source:"zon", paint:{"fill-color":["get", "c"], "fill-opacity":.07}}, {id:"zon-l", type:"line", source:"zon", filter:["get", "v"], paint:{"line-color":["get", "c"], "line-width":2.8}}, {id:"zon-v", type:"line", source:"zon", filter:["!", ["get", "v"]], paint:{"line-color":["get", "c"], "line-width":2.2, "line-dasharray":[2.5, 2]}},
        {id:"mun-l", type:"line", source:"mun", paint:{"line-color":"#33424d", "line-width":["interpolate", ["linear"], ["zoom"], 6, .5, 10, 1.4], "line-opacity":.75}}, {id:"mun-s", type:"line", source:"mun", filter:["==", ["get", "c"], ""], paint:{"line-color":"#0b2a5b", "line-width":3.5}},
        ...(ig?.arriba || []),
        {id:"cop", type:"fill", source:"cop", paint:{"fill-color":"#7a1fa2", "fill-opacity":.25}}, {id:"cop-l", type:"line", source:"cop", paint:{"line-color":"#7a1fa2", "line-width":2.5}},
        {id:"sis", type:"circle", source:"sis", layout:nada, paint:{"circle-color":"#7a4a12", "circle-opacity":.75, "circle-stroke-color":"#fff", "circle-stroke-width":1.5, "circle-radius":["interpolate", ["linear"], ["get", "mag"], 4, 6, 7, 22]}}]}});
  window.situacionMapa = m;   // tests
  m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
  m.on("click", e => { const q = m.queryRenderedFeatures(e.point, {layers:["sis", "cop", "mun-c"]}); if (!q.length) return; const f = q[0], p = f.properties;
    if (f.layer.id === "sis") pop().setLngLat(e.lngLat).setHTML(`<h4>Sismo de magnitud ${num(p.mag, 1)}</h4>${momento(p.time)} · a ${num(p.prof)} km de profundidad<p>${enlace(p.url, "Ver en el USGS")}</p>`).addTo(m);
    else if (f.layer.id === "cop") pop().setLngLat(e.lngLat).setHTML(`<h4>${esc(p.n)}</h4>${enlace("https://rapidmapping.emergency.copernicus.eu/" + p.cod, "Mapas de Copernicus " + p.cod)}`).addTo(m); else globoMun(p.c, e.lngLat); });
  m.on("mousemove", e => { m.getCanvas().style.cursor = m.queryRenderedFeatures(e.point, {layers:["sis", "cop", "mun-c"]}).length ? "pointer" : ""; });
  await new Promise(ok => m.isStyleLoaded() ? ok() : m.once("load", ok));
  const at = $(".maplibregl-ctrl-attrib"); at?.classList.remove("maplibregl-compact-show"); at?.removeAttribute("open"); }
function encuadrar(){ const f = S.mun ? GEO.features.filter(x => x.properties.c === S.mun) : muns(), b = caja(S.dep === "88" ? f : f); $("#map").dataset.dep = S.dep;
  m.getSource("mun").setData({type:"FeatureCollection", features:muns()}); m.setFilter("mun-s", ["==", ["get", "c"], S.mun || ""]);
  m.fitBounds(b, {padding:innerWidth > 900 ? {left:300, right:50, top:30, bottom:40} : 24, duration:0, maxZoom:S.mun ? 10.5 : 12}); }
// pictures of NASA by day or by 10 minutes. ti: what to show at the moment of the bar
const FOTOS = {ir:{n:"Nubes, satélite GOES", id:"GOES-East_ABI_Band13_Clean_Infrared", tms:"GoogleMapsCompatible_Level6", z:6, paso:6e5, ext:"png", op:.8, ley:"Temperatura de la cima de las nubes. Los colores vivos son las nubes más altas y frías, donde puede haber aguaceros. No mide la lluvia."},
  dia:{n:"Foto del día (VIIRS)", id:"VIIRS_NOAA20_CorrectedReflectance_TrueColor", tms:"GoogleMapsCompatible_Level9", z:9, paso:D, ext:"jpg", op:1, ley:"Una foto por día, cerca de la 1:30 p. m. Las nubes tapan el suelo."},
  agua:{n:"Agua e inundación (VIIRS, 3 días)", id:"VIIRS_Combined_Flood_3-Day", tms:"GoogleMapsCompatible_Level9", z:9, paso:D, ext:"png", op:.85, ley:`<div class="ley"><span><i style="background:#fa1e24"></i>inundación</span><span><i style="background:#ff0"></i>inundación que se repite</span><span><i style="background:#32d2f5"></i>agua normal</span><span><i style="background:#afafaf"></i>sin ver, por nubes</span></div>Detección automática de la NASA con lo visto en 3 días, cada punto de 250 m o más. Lo gris no se pudo ver: no quiere decir que no haya inundación.`}};
let fotoVez = 0;
async function foto(){ const k = V.foto, yo = ++fotoVez, q = FOTOS[k], quita = () => { if (m.getLayer("nasa")) m.removeLayer("nasa"); if (m.getSource("nasa")) m.removeSource("nasa"); }; if (!q) { R.foto = ""; return quita(); }
  try { const d = (R.dom ||= {})[k] ||= await dominio(q.id, q.tms, INI, FIN); if (yo !== fotoVez) return; if (!d) throw new Error("La NASA no tiene esta imagen para estas fechas.");
    const ahora = Math.min(T, Date.now()); let t; if (q.paso === D) { t = Math.min(Date.parse(iso(ahora - 1) + "T00:00Z"), d.fin); } else t = Math.floor(Math.min(ahora, d.fin) / q.paso) * q.paso;
    // the newest image at or before that moment, among the ones that exist
    let b = null; for (const [i, f] of d.tr) if (i <= t) b = Math.min(t, f); if (b == null || t - b > 2 * D) throw new Error("La NASA no tiene esta imagen a esa hora.");
    const u = `${GIBS}${q.id}/default/${q.paso === D ? new Date(b).toISOString().slice(0, 10) : Tz(b)}/${q.tms}/{z}/{y}/{x}.${q.ext}`; R.foto = q.paso === D ? `Imagen del ${dma(new Date(b).toISOString().slice(0, 10))}` : `Imagen de las ${hora(b)} del ${dm(iso(b))}`;
    if (m.getSource("nasa")?.tiles?.[0] !== u) { quita(); m.addSource("nasa", {type:"raster", tiles:[u], tileSize:256, maxzoom:q.z, attribution:"Imágenes: NASA GIBS"}); m.addLayer({id:"nasa", type:"raster", source:"nasa", paint:{"raster-opacity":q.op, "raster-fade-duration":0}}, "foto"); } }
  catch (e) { if (yo !== fotoVez) return; quita(); R.foto = `<span class="mal">${esc(e.message)}</span>`; } capas(); }
function mapa(){
  if (!m?.getSource("mun")) return; const s = R.sat && satHasta(T), ver = (id, si) => m.setLayoutProperty(id, "visibility", si ? "visible" : "none"), gris = V.pinta;
  ver("sat", gris === "sat" && !!s); if (s && gris === "sat") { const c = document.createElement("canvas"); c.width = s.W; c.height = s.A; const g = c.getContext("2d"), im = g.createImageData(s.W, s.A);
    for (let p = 0; p < s.sum.length; p++) { const h = color(s.sum[p]); if (h) { const n = parseInt(h.slice(1), 16); im.data.set([n >> 16, n >> 8 & 255, n & 255, s.den.has(p) ? 255 : 110], p * 4); } } g.putImageData(im, 0, 0); m.getSource("sat").updateImage({url:c.toDataURL(), coordinates:s.esq}); }
  const d0 = diasPro()[V.dp || 0]; for (const f of muns()) { const c = f.properties.c; let h = null; if (gris === "ale") h = NIV[nivelMun(c)?.nivel] || null; else if (gris === "pro" && d0) h = color(proDe(c, d0.k)?.max ?? 0); m.setFeatureState({source:"mun", id:c}, {c:h}); }
  const zs = (R.ale || []).filter(a => a.vigente || Date.now() - a.vence < 6 * H).slice().sort((a, b) => ORD[a.nivel] - ORD[b.nivel]);
  m.getSource("zon").setData({type:"FeatureCollection", features:V.zon ? zs.filter(a => a.tipo === "crec" || a.tipo === "inund").flatMap(a => a.zonas.map(z => ({type:"Feature", properties:{c:NIV[a.nivel], v:a.vigente}, geometry:{type:"Polygon", coordinates:[z.p]}}))) : []});
  m.getSource("cop").setData({type:"FeatureCollection", features:V.cop ? (R.cop || []).flatMap(c => c.zonas.map(z => ({type:"Feature", properties:{n:nomCop(c), cod:c.cod}, geometry:{type:"Polygon", coordinates:[z.p]}}))) : []});
  ver("sis", V.sis); m.getSource("sis").setData({type:"FeatureCollection", features:(R.sis || []).filter(q => q.properties.time <= T).map(q => ({...q, properties:{mag:q.properties.mag, time:q.properties.time, url:q.properties.url, prof:q.geometry.coordinates[2]}}))});
  marcas.forEach(x => x.remove()); marcas = []; const pon = (cl, k, tx, e, f, off) => { const d = document.createElement("button"); d.type = "button"; d.className = cl; d.style.setProperty("--k", k); d.textContent = tx; d.setAttribute("aria-label", `${e.n}: ${tx}`); d.onclick = ev => { ev.stopPropagation(); f(e); }; marcas.push(new maplibregl.Marker({element:d, offset:off}).setLngLat([e.lo, e.la]).addTo(m)); };
  if (V.est) for (const e of (R.est || []).map(e => ({...e, x:suma(e, INI, T)})).filter(e => e.x.n).sort((a, b) => a.x.v - b.x.v)) pon("mm", !e.rara && color(e.x.v) || "#c4ccc9", num(e.x.v, e.x.v > 0 && e.x.v < 9.95 ? 1 : 0) + (e.rara ? " ?" : ""), e, globoEst, [0, 0]);
  if (V.rio) for (const e of R.rio || []) { const v = nivelEn(e, T); if (v) pon("rio", umb(e) && v[1] >= umb(e).v ? NIV.roja : e.rara ? "#6b7673" : "#1f6f78", `${num(v[1], 2)} m ${e.rara ? "?" : flecha(e, v)}`, e, globoRio, [0, 21]); }
  if (V.foto) foto(); else { fotoVez++; if (m.getLayer("nasa")) foto(); } capas(); }
const umb = e => S.umbral?.[e.id], flecha = (e, v) => { const a = nivelEn(e, v[0] - 3 * H, H); return !a ? "" : v[1] - a[1] >= .1 ? "▲" : v[1] - a[1] <= -.1 ? "▼" : ""; };
function capas(){ const s = R.sat && satHasta(T), er = R.err || {}, rad = (g, v, n, no) => `<label class="${no ? "no" : ""}"><input type="radio" name="${g}" value="${v}"${V[g] === v ? " checked" : ""}${no ? " disabled" : ""}> ${n}</label>`, chk = (k, n) => `<label><input type="checkbox" name="${k}"${V[k] ? " checked" : ""}> ${n}</label>`, nota = t => `<div class="n">${t}</div>`, dp = diasPro();
  const h = `<fieldset><legend>Colores del mapa</legend>${rad("pinta", "sat", "Lluvia total, satélite")}${V.pinta === "sat" ? nota(er.sat ? `<span class="mal">No se pudo leer: ${esc(er.sat)}</span>` : !s ? "Cargando…" : `${ley(ESC)}mm del ${dm(S.desde)} al ${momento(Math.min(T, s.fin))}. NASA IMERG, cuadros de unos 11 km.${s.faltan ? ` Faltan ${s.faltan} de ${s.n} imágenes.` : ""}`) : ""}
    ${vivo() ? rad("pinta", "pro", "Lluvia que viene, IDEAM") + (V.pinta === "pro" ? nota(er.pro ? `<span class="mal">No se pudo leer: ${esc(er.pro)}</span>` : !dp.length ? "Cargando…" : `<select name="dp" aria-label="Día del pronóstico" style="padding:4px 6px;margin-bottom:4px">${dp.map((d, i) => `<option value="${i}"${i === (V.dp || 0) ? " selected" : ""}>${dia(d.a)} 7:00 a ${dia(d.a + D)} 7:00</option>`).join("")}</select>${ley(ESC)}mm en 24 horas en el punto más lluvioso de cada municipio, modelo WRF del IDEAM.`) : "") + rad("pinta", "ale", "Alertas del IDEAM por municipio") + (V.pinta === "ale" ? nota(`<div class="ley">${Object.entries(NIV).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join("")}</div>Color más alto entre deslizamientos e incendios.`) : "") : ""}${rad("pinta", "", "Sin color")}</fieldset>
    <fieldset><legend>Estaciones y zonas</legend>${chk("est", "Lluvia medida (mm)")}${chk("rio", "Nivel de ríos y mar (m)")}${V.rio ? nota("▲ sube, ▼ baja: 10 cm o más en 3 horas. Con «?»: el dato puede ser un error del sensor.") : ""}${vivo() ? chk("zon", "Zonas con alerta de creciente") + (V.zon ? nota("Línea roja, naranja o amarilla según el nivel. Punteada: la alerta ya venció.") : "") : ""}${(R.cop || []).length ? chk("cop", "Zonas con mapas de Copernicus") : ""}${chk("sis", "Sismos, magnitud 4 o más")}${V.sis ? nota(er.sis ? `<span class="mal">El USGS no respondió.</span>` : `${(R.sis || []).length || "Ninguno"} en estas fechas (USGS).`) : ""}</fieldset>
    <fieldset><legend>Satélite</legend>${rad("foto", "", "Ninguno")}${Object.entries(FOTOS).map(([k, q]) => rad("foto", k, q.n) + (V.foto === k ? nota(`${R.foto ? `<b>${R.foto}.</b> `.replace("..", ".") : ""}${q.ley}`) : "")).join("")}</fieldset>`;
  if (capas.h !== h) { const act = document.activeElement?.closest?.("#lista") && [document.activeElement.name, document.activeElement.value]; $("#lista").innerHTML = capas.h = h; if (act) $("#lista").querySelector(`[name="${act[0]}"]${act[0] === "pinta" || act[0] === "foto" ? `[value="${act[1]}"]` : ""}`)?.focus({preventScroll:true}); } }

// ---------- pop-ups ----------
const ir = e => m?.easeTo({center:[e.lo, e.la], zoom:Math.max(m.getZoom(), 8.5), duration:CALMA ? 0 : 500});
function globoEst(e){ const x = suma(e, INI, T), y = suma(e, T - D, T); pop().setLngLat([e.lo, e.la]).setHTML(`<h4>${esc(e.n)}</h4><div class="sub">${esc(e.mun)} · estación del IDEAM</div>${e.rara ? `<p class="mal">${e.rara}: ${ERR}.</p>` : ""}<p><b>${mm(x.v)}</b> desde el ${dm(S.desde)}<br><b>${mm(y.v)}</b> en las 24 horas hasta las ${hora(Math.min(T, Date.now()))}</p>${barras(e, 250)}`).addTo(m); }
function globoRio(e){ const v = nivelEn(e, T), x = maxRio(e, T); pop().setLngLat([e.lo, e.la]).setHTML(`<h4>${esc(e.rn)}</h4><div class="sub">Estación ${esc(e.n)}, ${esc(e.mun)}</div>${e.rara ? `<p class="mal">${e.rara}: ${ERR}.</p>` : ""}<p><b>${num(v[1], 2)} m</b> a las ${hora(v[0])} del ${dm(iso(v[0]))}<br>Máximo: <b>${num(x[1], 2)} m</b>, ${momento(x[0])}</p>${linea(e, 250)}`).addTo(m); }
function globoMun(c, ll){ const p = mun(c), s = R.sat && satHasta(T)?.mun.get(c), a = (R.ale || []).filter(x => x.vigente && x.mun.includes(c)), d = diasPro().slice(0, 3);
  m.setFilter("mun-s", ["==", ["get", "c"], c]); pop().setLngLat(ll || [p.lo, p.la]).setHTML(`<h4>${esc(p.n)}</h4>${a.map(x => `<div class="al" style="--k:${NIV[x.nivel]}">Alerta ${x.nivel}: ${esc(x.ev.toLowerCase())}</div>`).join("")}${s ? `<p>Satélite, desde el ${dm(S.desde)}: <b>${mm(s.med)}</b> en promedio, hasta ${mm(s.max)}</p>` : ""}${d.length && proDe(c, d[0].k) ? `<p>Pronóstico del IDEAM (promedio, y el punto más lluvioso):</p>${d.map(x => { const q = proDe(c, x.k); return q ? `${dia(x.a)}: <b>${mm(q.med)}</b>, hasta ${mm(q.max)}<br>` : ""; }).join("")}` : ""}`).addTo(m); }

// ---------- charts ----------
const maxRio = (e, t = FIN) => e.s.filter(p => p[0] <= t).reduce((a, p) => !a || p[1] > a[1] ? p : a, null);
function barras(e, W = 390){ const ds = []; for (let a = INI; a < FIN; a += D) ds.push([a, suma(e, a, Math.min(a + D, FIN))]); const A = 96, mx = Math.max(10, ...ds.map(d => d[1].v)), w = W / ds.length, cada = Math.ceil(ds.length / (W / 44));
  return `<div class="graf"><svg viewBox="0 0 ${W} ${A + 32}" role="img" aria-label="Lluvia por día en ${esc(e.n)}">${ds.map(([a, x], i) => { const h = x.v / mx * A, c = i * w + w / 2; return `<rect x="${i * w + w * .12}" y="${16 + A - h}" width="${w * .76}" height="${Math.max(h, .6)}" rx="2" fill="${a >= T ? "#c9d3da" : "#2a63b0"}"><title>${dia(a)}: ${x.n ? mm(x.v) : "sin datos"}${x.n < 24 && x.n ? ` (${x.n} de 24 horas)` : ""}</title></rect>${w > 22 && (x.v >= 1 || !x.n) ? `<text x="${c}" y="${12 + A - h}" text-anchor="middle">${x.n ? num(x.v) : "s/d"}</text>` : ""}${i % cada ? "" : `<text x="${c}" y="${A + 30}" text-anchor="middle">${dm(iso(a))}</text>`}`; }).join("")}</svg></div>`; }
function linea(e, W = 390){ const A = 120, u = umb(e), vs = e.s.map(p => p[1]).concat(u ? [u.v] : []), a = Math.min(...vs), b = Math.max(...vs, a + .5), x = t => 30 + (t - INI) / (FIN - INI) * (W - 34), y = v => 12 + (b - v) / (b - a) * A; let d = "", ant = 0;
  // a gap of more than 3 hours is left open
  for (const [t, v] of e.s) { d += `${!ant || t - ant > 3 * H ? "M" : "L"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`; ant = t; } const n = Math.round((FIN - INI) / D), cada = Math.ceil(n / (W / 60)), mx = maxRio(e);
  return `<div class="graf"><svg viewBox="0 0 ${W} ${A + 34}" role="img" aria-label="Nivel de ${esc(e.rn)}">${[a, (a + b) / 2, b].map(v => `<path d="M30 ${y(v)}H${W - 4}" stroke="#e3e8e6"/><text x="26" y="${y(v) + 4}" text-anchor="end">${num(v, 1)}</text>`).join("")}${u ? `<path d="M30 ${y(u.v)}H${W - 4}" stroke="${NIV.roja}" stroke-dasharray="5 4"/><text x="36" y="${y(u.v) - 5}" style="fill:${NIV.roja}">${esc(u.t)}: ${num(u.v, 2)} m</text>` : ""}<path d="M${x(Math.min(T, Date.now()))} 12V${12 + A}" stroke="#0b2a5b" stroke-opacity=".35"/><path d="${d}" fill="none" stroke="#1f6f78" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${x(mx[0])}" cy="${y(mx[1])}" r="3.5" fill="#1f6f78"/>${Array.from({length:n}, (_, i) => i % cada ? "" : `<text x="${x(INI + i * D)}" y="${A + 30}" text-anchor="${i ? "middle" : "start"}">${dm(iso(INI + i * D))}</text>`).join("")}</svg></div>`; }

// ---------- panel ----------
const TABS = [["res", "Resumen"], ["llu", "Lluvia"], ["rio", "Ríos"], ["mun", "Municipios"], ["fue", "Fuentes"], ["not", "Notas"]];
const lugar = () => (S.mun ? mun(S.mun).n + ", " : "") + DEP[S.dep], titulo = () => S.titulo || lugar(), fechas = () => S.hasta ? `del ${dma(S.desde)} al ${dma(S.hasta)}` : `desde el ${dma(S.desde)}`;
const orden = () => (R.est || []).map(e => ({...e, x:suma(e, INI, T), u:suma(e, T - D, T)})).filter(e => e.x.n).sort((a, b) => !!a.rara - !!b.rara || b.x.v - a.x.v), fiables = () => orden().filter(e => !e.rara);
// a gauge at zero where the satellite adds a lot: worth a warning, not a correction
const duda = e => { const s = R.sat && satHasta(T), p = s ? s.pix(e.lo, e.la) : -1; return e.x.v === 0 && e.x.n >= 24 && p >= 0 && s.sum[p] >= 60 ? s.sum[p] : 0; };
// hours of the period in which no station of the departamento has a reading yet (IDEAM publishes the early morning of the current day later)
function hueco(){ if (!R.est?.length || !vivo() || T < FIN) return ""; const h = new Set(R.est.flatMap(e => [...e.h.keys()])), ult = Math.max(...h), a = t0(iso(ult)); let n = 0; while (a + n * H < ult && !h.has(a + n * H)) n++; return n ? `El IDEAM aún no publica la lluvia de hoy entre las 00:00 y las ${p2(n)}:00: el total real puede ser mayor.` : ""; }
// checked for 2025 and 2026 against NOAA's satellite rain: the old IDEAM platform stamped UTC. Said, not corrected
const viejo = () => S.desde < "2026-08-12" ? `<div class="ojo">Las horas del IDEAM anteriores al 12/08/2026 pueden aparecer 5 horas más tarde que la hora real. La página las muestra como el IDEAM las publicó.</div>` : "";
const cita = h => `<div class="hecho"><time>${dm(h.f)}</time> ${esc(h.t)} ${h.u ? enlace(h.u, h.n) : ""}</div>`;
function cifras(){ const o = [], e = fiables()[0], er = R.err; if (e) o.push({b:num(e.x.v), u:"mm", t:`<b style="all:unset;font-weight:600">${esc(e.n)}</b>, ${esc(e.mun)}: la estación ${S.mun ? `de ${DEP[S.dep]} ` : ""}que más ${vivo() ? "ha medido" : "midió"} ${T < FIN || S.hasta ? `hasta el ${momento(Math.min(T, Date.now()))}` : `desde el ${dm(S.desde)}`}. ${e.u.v >= .05 ? `${mm(e.u.v)} en las últimas 24 horas.` : ""}`, k:"llu", id:e.id});
  const sm = S.mun && R.sat && satHasta(T).mun.get(S.mun); if (sm) o.unshift({b:num(sm.med), u:"mm", t:`<b style="all:unset;font-weight:600">${esc(mun(S.mun).n)}</b>: lluvia que estima el satélite, promedio del municipio, del ${dm(S.desde)} al ${momento(Math.min(T, R.sat.fin))}.`, k:"mun"});
  const r = (R.rio || []).filter(x => !x.mar && !x.rara && x.s.length).map(x => { const s = x.s.filter(p => p[0] <= T), mx = maxRio(x, T), mn = Math.min(...s.map(p => p[1])); return {...x, mx, sube:mx ? mx[1] - mn : 0}; }).sort((a, b) => b.sube - a.sube)[0];
  if (r?.mx) { const v = nivelEn(r, T, 12 * H), u = umb(r); o.push({b:num(r.mx[1], 2), u:"m", t:`<b style="all:unset;font-weight:600">${esc(r.rn)}</b> en ${esc(r.n)}: nivel más alto, el ${momento(r.mx[0])}${u && r.mx[1] >= u.v ? `, ${num(r.mx[1] - u.v, 2)} m por encima del desbordamiento` : ""}. ${v ? `A las ${hora(v[0])} del ${dm(iso(v[0]))}: ${num(v[1], 2)} m.` : ""}`, k:"rio", id:r.id}); }
  if (R.pro && T >= FIN) { const q = muns().map(f => [f.properties, pro3(f.properties.c)]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]); if (q.length) o.push({b:num(q[0][1]), u:"mm", t:`<b style="all:unset;font-weight:600">${esc(q[0][0].n)}</b>: el municipio con más lluvia en el pronóstico del IDEAM, en promedio y sumando ${diasPro().slice(0, 3).length} días. Siguen ${q.slice(1, 3).map(x => `${esc(x[0].n)} (${num(x[1])})`).join(" y ")}.`, k:"mun"}); }
  return {o, falta:[["est", "la lluvia medida"], ["rio", "los ríos"], ["pro", "el pronóstico"]].filter(x => er?.[x[0]]).map(x => `${x[1]} (${er[x[0]]})`)}; }
const alertas = () => { const l = R.ale || []; if (!vivo()) return ""; const le = EXT.alertas ? Date.parse(EXT.alertas.leido) : 0, vieja = Date.now() - le > 4 * H;
  return `<h3>Alertas del IDEAM</h3>${l.length ? l.map(a => `<div class="al" style="--k:${NIV[a.nivel]}"><b>${a.nivel[0].toUpperCase() + a.nivel.slice(1)}: ${esc(a.ev.toLowerCase())}</b>${a.mun.length ? esc(a.mun.map(c => mun(c).n).sort((x, y) => x.localeCompare(y, "es")).join(", ")) : esc(a.desc.replace(/\s*Para mayor información.*$/s, ""))}<div class="sub">${a.vigente ? `Vale hasta las ${hora(a.vence)} del ${dm(iso(a.vence))}` : `<span class="mal">Venció a las ${hora(a.vence)} del ${dm(iso(a.vence))}</span>. Revise si hay una nueva.`}</div></div>`).join("") : `<p>${EXT.alertas ? "Ninguna para este departamento." : "No se pudieron leer."}</p>`}
    ${le ? `<p class="sub${vieja ? " mal" : ""}">Copia de las ${hora(le)} del ${dm(iso(le))}. ${enlace("https://www.ideam.gov.co/", "Ver las alertas al día en el IDEAM")}</p>` : ""}`; };
const PINTA = {
  res(){ const {o, falta} = cifras(), cop = R.cop || []; return `<span class="vivo${vivo() ? "" : " fin"}">${vivo() ? "En curso" : "Pasada"}</span><h2>${esc(titulo())}</h2><div class="sub">${esc(lugar())}, ${fechas()}</div>${S.resumen ? `<p>${esc(S.resumen)}</p>` : ""}
    <div class="datos">${o.map(x => `<button type="button" data-ir="${x.k}" data-id="${x.id || ""}"><b>${x.b} <small>${x.u}</small></b><span>${x.t}</span></button>`).join("") || `<div class="d"><span></span><span class="sub">${R.est || R.err?.est ? "Sin datos de estaciones en estas fechas." : "Leyendo los datos…"}</span></div>`}</div>
    ${falta.length ? `<p class="mal">No se pudo leer ${esc(falta.join(", "))}.</p>` : ""}${hueco() ? `<p class="sub">${hueco()}</p>` : ""}
    ${S.hechos ? `<h3>Lo que se reporta</h3>${S.hechos.map(cita).join("")}` : ""}${alertas()}
    ${cop.length ? `<h3>Mapas de emergencia de Copernicus cerca</h3>${cop.map(c => `<div class="hecho"><time>${dm(c.fecha.slice(0, 10))}</time> ${enlace("https://rapidmapping.emergency.copernicus.eu/" + c.cod, nomCop(c))}. ${c.mapas ? `${c.mapas} mapas publicados.` : "Pedido; aún sin mapas."}</div>`).join("")}` : ""}`; },
  llu(){ const l = orden(), mx = l.find(e => !e.rara)?.x.v || 1; return `<h2>Lluvia medida</h2><div class="sub">Estaciones del IDEAM, hasta el ${momento(Math.min(T, Date.now()))}. Toque una para ver sus días.</div>${R.err?.est ? `<p class="mal">datos.gov.co no respondió: ${esc(R.err.est)}</p>` : !R.est ? "<p>Leyendo…</p>" : !l.length ? "<p>El IDEAM no tiene datos de lluvia de este departamento en estas fechas.</p>" : `${hueco() ? `<div class="ojo">${hueco()}</div>` : ""}${viejo()}<table><thead><tr><th>Estación</th><th>Desde el ${dm(S.desde)}</th><th>Últimas 24 h</th></tr></thead><tbody>${l.map(e => { const d = !e.rara && duda(e); return `<tr><td><button type="button" data-est="${e.id}">${esc(e.n)}</button><span class="sub">${esc(e.mun)}${d ? ` · <span class="mal">marca 0, pero el satélite estima ${num(d)} mm ahí: puede estar fallando</span>` : ""}${e.rara ? ` · <span class="mal">${e.rara}: ${ERR}</span>` : ""}</span><i class="bar" style="width:${e.rara ? 0 : e.x.v / mx * 100}%"></i></td><td>${mm(e.x.v)}</td><td>${mm(e.u.v)}</td></tr>${abierta === e.id ? `<tr class="g"><td colspan="3">${barras(e)}</td></tr>` : ""}`; }).join("")}</tbody></table>`}`; },
  rio(){ const l = (R.rio || []).map(e => ({...e, v:nivelEn(e, T, 12 * H), x:maxRio(e, T)})).filter(e => e.x).sort((a, b) => a.mar - b.mar || a.rn.localeCompare(b.rn, "es")); return `<h2>Ríos</h2><div class="sub">Nivel en cada estación del IDEAM, en metros. Cada una mide desde su propio cero, así que no se comparan entre sí. Toque una para ver la curva.</div>${R.err?.rio ? `<p class="mal">datos.gov.co no respondió: ${esc(R.err.rio)}</p>` : !R.rio ? "<p>Leyendo…</p>" : !l.length ? "<p>El IDEAM no tiene niveles automáticos de este departamento en estas fechas.</p>" : `${viejo()}<table><thead><tr><th>Río y estación</th><th>${T >= FIN && vivo() ? "Último" : "A esa hora"}</th><th>Máximo</th></tr></thead><tbody>${l.map(e => `<tr><td><button type="button" data-rio="${e.id}">${esc(e.rn)}</button><span class="sub">${esc(e.n)}, ${esc(e.mun)}${e.rara ? ` · <span class="mal">${e.rara}: ${ERR}</span>` : ""}</span></td><td>${e.v ? `${num(e.v[1], 2)} ${flecha(e, e.v)}<span class="sub">${momento(e.v[0])}</span>` : "sin dato"}</td><td>${num(e.x[1], 2)}<span class="sub">${momento(e.x[0])}</span></td></tr>${abierta === e.id ? `<tr class="g"><td colspan="3">${linea(e)}${umb(e) ? `<div class="sub">Línea roja: ${enlace(umb(e).u, umb(e).f)}.</div>` : ""}</td></tr>` : ""}`).join("")}</tbody></table>`}`; },
  mun(){ const s = R.sat && satHasta(T), d = diasPro().slice(0, 3), l = muns().map(f => { const p = f.properties; return {...p, s:s?.mun.get(p.c), q:pro3(p.c), a:nivelMun(p.c)}; }).sort((a, b) => (b.q ?? -1) + (b.s?.med ?? 0) - (a.q ?? -1) - (a.s?.med ?? 0));
    return `<h2>Municipios</h2><div class="sub">Primero los de más lluvia${R.pro ? ", sumando la que cayó y la que viene" : ""}. Promedio de cada municipio, en mm.</div><table><thead><tr><th>Municipio</th><th>Satélite, desde el ${dm(S.desde)}</th>${R.pro ? `<th>Pronóstico, ${d.length} días</th>` : ""}</tr></thead><tbody>${l.map(p => `<tr><td><button type="button" data-mun="${p.c}">${esc(p.n)}</button>${p.a ? `<span class="sub"><i class="pt" style="--k:${NIV[p.a.nivel]}"></i> Alerta ${p.a.nivel}, ${esc(p.a.ev.toLowerCase())}</span>` : ""}</td><td>${p.s ? num(p.s.med) : R.err?.sat ? "sin dato" : "…"}</td>${R.pro ? `<td>${p.q == null ? "sin dato" : num(p.q)}</td>` : ""}</tr>`).join("")}</tbody></table>
    <p class="sub">El satélite estima la lluvia, no la mide, y en la montaña puede fallar. Compárelo con las estaciones. ${R.pro ? `Pronóstico: modelo WRF del IDEAM, corrida del ${dma(R.pro.corrida)}, desde las 7:00 del ${dm(iso(d[0]?.a || INI))}.` : ""}</p>`; },
  fue(){ const a = R.ant, q = encodeURIComponent(`${S.mun ? mun(S.mun).n + " " : ""}${DEP[S.dep]} emergencia after:${S.desde}${S.hasta ? ` before:${iso(FIN + D)}` : ""}`);
    return `<h2>Fuentes</h2>${S.hechos ? `<h3>Reportes de esta situación</h3>${S.hechos.map(cita).join("")}` : ""}<h3>Buscar más</h3><ul style="margin:4px 0;padding-left:20px"><li>${enlace("https://news.google.com/search?hl=es-419&gl=CO&ceid=CO:es-419&q=" + q, "Noticias de este lugar y estas fechas")}</li><li>${enlace("https://portal.gestiondelriesgo.gov.co/", "UNGRD")}, gestión del riesgo nacional</li><li>${enlace("https://www.ideam.gov.co/", "IDEAM")}, boletines y alertas</li><li>${enlace("https://reliefweb.int/country/col", "ReliefWeb")}, informes humanitarios de Colombia</li><li>${enlace("https://rapidmapping.emergency.copernicus.eu/", "Copernicus")}, mapas de daños e inundación</li></ul>
    ${a?.lista ? `<h3>Registro de la UNGRD en estas fechas</h3>${a.lista.length ? a.lista.map(x => `<div class="hecho"><time>${dm(x.fecha.slice(0, 10))}</time> <b>${esc(nomEst(x.municipio || ""))}</b>: ${esc((x.evento || "").toLowerCase())}. ${[["fallecidos", "fallecidos"], ["heridos", "heridos"], ["familias", "familias"], ["viviendas_destruidas", "viviendas destruidas"], ["viviendas_averiadas", "viviendas averiadas"]].filter(k => +x[k[0]] > 0).map(k => `${num(+x[k[0]])} ${k[1]}`).join(", ")}${x.comentarios ? `<details><summary class="sub">Ver el reporte</summary><div class="sub" style="white-space:pre-line">${esc(x.comentarios)}</div></details>` : ""}</div>`).join("") : "<p>Ningún registro.</p>"}` : ""}
    <h3>Emergencias registradas en ${esc(DEP[S.dep])}, 2019 a 2024</h3>${R.err?.ant ? `<p class="mal">datos.gov.co no respondió.</p>` : !a ? "<p>Leyendo…</p>" : `<table><tbody>${a.n.slice(0, 8).map(x => `<tr><td>${esc(x[0])}</td><td>${num(x[1])}</td></tr>`).join("")}</tbody></table><p class="sub">Registro abierto de la UNGRD. No hay uno publicado después de 2024.</p>`}
    <h3>De dónde salen los datos</h3><p class="sub">Lluvia y ríos: ${enlace("https://www.datos.gov.co/d/57sv-p2fu", "IDEAM, datos.gov.co")}. Son datos sin validar y pueden cambiar. Lluvia por satélite: ${enlace("https://gpm.nasa.gov/data/imerg", "NASA IMERG")}, con unas 5 horas de retraso; la página suma las imágenes de cada media hora. Nubes, foto e inundación: ${enlace("https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api", "NASA GIBS")}. Sismos: ${enlace("https://earthquake.usgs.gov/", "USGS")}. Límites: DANE, 2018, simplificados. Relieve: Mapzen y Copernicus.</p>`; },
  not(){ const mia = !SITIOS.includes(S) && MIAS.some(x => x.id === S.id); return `<h2>Notas</h2><div class="sub">Solo las ve usted.</div>${SITIOS.includes(S) ? "" : `<p><label for="ntit" style="font-weight:600">Nombre</label><input type="text" id="ntit" maxlength="90" style="width:100%;margin-top:3px" value="${esc(S.titulo || "")}" placeholder="${esc(lugar())}"></p>`}<p><label for="ntx" style="font-weight:600">Notas</label><textarea id="ntx" maxlength="8000" placeholder="Llamadas, enlaces, decisiones…" style="margin-top:3px">${esc(notaDe(S))}</textarea></p><button type="button" class="b p" id="guardar">${mia || SITIOS.includes(S) ? "Guardar" : "Guardar esta situación"}</button> ${mia ? `<button type="button" class="b" id="borrar">Borrar</button>` : ""}<p class="sub" id="nok" role="status"></p>`; }};
function pintar(){ $("#tabs").innerHTML = TABS.map(([k, n]) => `<button type="button" role="tab" data-t="${k}" aria-selected="${k === tab}">${n}</button>`).join("");
  if (tab === "not" && $("#ntx") && pintar.s === S) return; pintar.s = S; const h = PINTA[tab](), c = $("#hoja"); if (c._h !== h || tab === "not") { const y = c.scrollTop, ab = [...c.querySelectorAll("details[open]")].length; if (ab && c._t === tab && tab === "fue" && c._l === (R.ant?.lista?.length)) return; c.innerHTML = c._h = h; c.scrollTop = c._t === tab ? y : 0; c._t = tab; c._l = R.ant?.lista?.length; } }

// ---------- situations: list and storage ----------
const CLAVE = "satTolima.situaciones"; let nube = false;
const local = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch { return []; } }, notaDe = s => SITIOS.includes(s) ? MIAS.find(x => x.id === "nota:" + s.id)?.notas || "" : s.notas || "";
async function leerMias(){ MIAS = local(); try { const {data, error} = await IncStore.client.from("situaciones").select("id,datos").order("actualizado", {ascending:false}); if (error) throw error; nube = true; const ya = new Set(data.map(x => x.id)); MIAS = [...data.map(x => ({...x.datos, id:x.id})), ...MIAS.filter(x => !ya.has(x.id))]; } catch { nube = false; } }
async function guarda(s){ const i = MIAS.findIndex(x => x.id === s.id); if (i < 0) MIAS.unshift(s); else MIAS[i] = s;
  if (nube) { const {id, ...datos} = s, {error} = await IncStore.client.from("situaciones").upsert({id, datos, actualizado:new Date().toISOString()}); if (error) throw error; try { localStorage.setItem(CLAVE, JSON.stringify(local().filter(x => x.id !== s.id))); } catch {} return "Guardado en su cuenta."; }
  localStorage.setItem(CLAVE, JSON.stringify([s, ...local().filter(x => x.id !== s.id)])); return "Guardado solo en este navegador."; }
async function borra(id){ if (nube) { const {error} = await IncStore.client.from("situaciones").delete().eq("id", id); if (error) throw error; } try { localStorage.setItem(CLAVE, JSON.stringify(local().filter(x => x.id !== id))); } catch {} MIAS = MIAS.filter(x => x.id !== id); }
// Copernicus activations in Colombia, as ready-made situations: the departamento of its centre, 3 days before to 10 after
const DECOP = () => (EXT.copernicus?.items || []).filter(c => c.pais.includes("Colombia")).map(c => { const f = GEO.features.find(x => dentro(c.lo, c.la, x)) || GEO.features.reduce((a, x) => { const q = Math.hypot(x.properties.lo - c.lo, x.properties.la - c.la); return !a || q < a[1] ? [x, q] : a; }, null)[0], a = Date.parse(c.fecha + "Z"), tipo = TIPO[c.tipo] || "Emergencia", hasta = iso(Math.min(a + 10 * D, Date.now()));
  return {id:"cop-" + c.cod, dep:f.properties.c.slice(0, 2), desde:iso(a - 3 * D), hasta, titulo:`${tipo} en ${DEP[f.properties.c.slice(0, 2)]}, ${dma(iso(a))}`, notas:"", deCop:1}; });
let COPS = [];
function llenarCual(){ const op = (l, n) => l.length ? `<optgroup label="${n}">${l.map(s => `<option value="${esc(s.id)}"${s.id === S?.id ? " selected" : ""}>${esc(s.titulo || `${s.mun ? mun(s.mun).n + ", " : ""}${DEP[s.dep]}`)}${s.deCop || s.titulo?.match(/\d{4}$/) ? "" : `, ${dma(s.desde)}`}</option>`).join("")}</optgroup>` : "", mias = MIAS.filter(x => !x.id.startsWith("nota:")), suelta = S && ![...SITIOS, ...mias, ...COPS].some(x => x.id === S.id) ? [S] : [];
  $("#cual").innerHTML = op(suelta, "Sin guardar") + op(SITIOS, "Seguimiento") + op(mias, "Mis situaciones") + op(COPS, "Con mapas de Copernicus"); }
const fecha = t => { const q = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(t); if (!q) return null; const d = `${q[3]}-${p2(q[2])}-${p2(q[1])}`, x = new Date(d + "T00:00Z"); return isNaN(x) || x.toISOString().slice(0, 10) !== d ? null : d; };
function dialogo(){ $("#fdep").innerHTML = Object.entries(DEP).sort((a, b) => a[1].localeCompare(b[1], "es")).map(([c, n]) => `<option value="${c}"${c === S?.dep ? " selected" : ""}>${n}</option>`).join(""); const mu = () => $("#fmun").innerHTML = `<option value="">Todo el departamento</option>` + GEO.features.map(f => f.properties).filter(p => p.c.startsWith($("#fdep").value)).sort((a, b) => a.n.localeCompare(b.n, "es")).map(p => `<option value="${p.c}">${esc(p.n)}</option>`).join(""); mu(); $("#fdep").onchange = mu;
  $("#fde").value = dma(iso(Date.now() - 6 * D)); $("#fha").value = $("#ftit").value = ""; $("#ferr").hidden = true; $("#dlg").showModal(); }
const mal = t => { $("#ferr").textContent = t; $("#ferr").hidden = false; };
function nueva(ev){ ev.preventDefault(); const de = fecha($("#fde").value), tx = $("#fha").value.trim(), ha = tx ? fecha(tx) : null, hoy = iso(Date.now()); if (!de || (tx && !ha)) return mal("Escriba las fechas así: 27/12/2026."); if (de > hoy) return mal("La fecha inicial está en el futuro."); if (ha && ha < de) return mal("La fecha final es anterior a la inicial.");
  if ((t0(ha && ha < hoy ? ha : hoy) - t0(de)) / D > 30) return mal("Máximo 31 días a la vez, para que cargue rápido."); if (de < "2017-01-01") return mal("Las estaciones automáticas del IDEAM empiezan hacia 2017: elija una fecha posterior.");
  $("#dlg").close(); tab = "res"; abrir({id:"m" + Date.now().toString(36), dep:$("#fdep").value, mun:$("#fmun").value || null, desde:de, hasta:ha && ha < hoy ? ha : null, titulo:$("#ftit").value.trim(), notas:""}); }

// ---------- one page to print ----------
function unaPagina(){ const {o} = cifras(), l = fiables().slice(0, 6), al = T < FIN ? [] : (R.ale || []).filter(a => a.vigente), n = notaDe(S), r = (R.rio || []).filter(e => !e.mar && !e.rara && e.s.length).map(e => ({...e, x:maxRio(e, T), v:nivelEn(e, T, 12 * H)})).filter(e => e.x).slice(0, 6);
  $("#impreso").innerHTML = `<h1>${esc(titulo())}</h1><div>${esc(lugar())}, ${fechas()}. Datos hasta el ${momento(Math.min(T, Date.now()))}.</div>${S.resumen ? `<p>${esc(S.resumen)}</p>` : ""}${m ? `<img alt="Mapa" src="${m.getCanvas().toDataURL("image/jpeg", .9)}">` : ""}<div class="sub">Mapa: ${V.pinta === "sat" ? "lluvia total por satélite, NASA IMERG" : V.pinta === "pro" ? "pronóstico de lluvia del IDEAM" : V.pinta === "ale" ? "alertas del IDEAM" : "sin capa de color"}. Base IGAC.</div>
    <h2>Lo principal</h2><ul>${o.map(x => `<li><b>${x.b} ${x.u}.</b> ${x.t}</li>`).join("")}</ul>${al.length ? `<h2>Alertas vigentes del IDEAM</h2><ul>${al.map(a => `<li><b>${a.nivel}</b>, ${esc(a.ev.toLowerCase())}, hasta el ${momento(a.vence)}: ${esc(a.mun.length ? a.mun.map(c => mun(c).n).join(", ") : a.desc.slice(0, 220).replace(/\s*Para mayor.*$/s, ""))}</li>`).join("")}</ul>` : ""}
    ${S.hechos ? `<h2>Lo que se reporta</h2><ul>${S.hechos.map(h => `<li>${dm(h.f)}. ${esc(h.t)} (${esc(h.n)})</li>`).join("")}</ul>` : ""}${l.length ? `<h2>Lluvia medida desde el ${dm(S.desde)}</h2><p>${l.map(e => `${esc(e.n)} (${esc(e.mun)}) ${mm(e.x.v)}`).join("; ")}. ${hueco()}</p>` : ""}${r.length ? `<h2>Ríos: último nivel y máximo</h2><p>${r.map(e => `${esc(e.rn)} en ${esc(e.n)}: ${e.v ? num(e.v[1], 2) + " m" : "sin dato"}, máximo ${num(e.x[1], 2)} m el ${momento(e.x[0])}`).join("; ")}.</p>` : ""}${n ? `<h2>Notas</h2><p style="white-space:pre-line">${esc(n)}</p>` : ""}
    <p class="sub">Fuentes: IDEAM (datos.gov.co, sin validar), NASA IMERG, prensa citada. SAT Tolima, Cruz Roja Colombiana Seccional Tolima. Impreso el ${dma(iso(Date.now()))} a las ${hora(Date.now())}.</p>`;
  const im = $("#impreso img"); (im?.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(() => print()); }

// ---------- start ----------
document.addEventListener("click", async e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.t) { tab = d.t; abierta = null; pintar(); } else if (d.ir) { tab = d.ir; abierta = d.id || null; pintar(); if (d.id) (document.querySelector(`[data-est="${d.id}"],[data-rio="${d.id}"]`))?.scrollIntoView({block:"nearest"}); }
  else if (d.est || d.rio) { const id = d.est || d.rio, x = (d.est ? R.est : R.rio).find(q => q.id === id); abierta = abierta === id ? null : id; pintar(); if (abierta) ir(x); } else if (d.mun) { const p = mun(d.mun); ir({la:p.la, lo:p.lo}); globoMun(d.mun); if (innerWidth < 900) scrollTo({top:0, behavior:CALMA ? "auto" : "smooth"}); }
  else if (d.d) { $("#fde").value = dma(iso(Date.now() - (d.d - 1) * D)); $("#fha").value = ""; }
  else if (b.id === "guardar") { const ok = $("#nok"), s = SITIOS.includes(S) ? {id:"nota:" + S.id, notas:$("#ntx").value} : Object.assign(S, {titulo:$("#ntit").value.trim(), notas:$("#ntx").value}); b.disabled = true; try { ok.textContent = await guarda(s); llenarCual(); } catch (x) { ok.innerHTML = `<span class="mal">No se pudo guardar: ${esc(x.message)}</span>`; } b.disabled = false; }
  else if (b.id === "borrar") { if (b.dataset.si) { try { await borra(S.id); abrir(SITIOS[0]); tab = "res"; pintar(); } catch (x) { $("#nok").innerHTML = `<span class="mal">No se pudo borrar: ${esc(x.message)}</span>`; } } else { b.dataset.si = 1; b.textContent = "Toque otra vez para borrar"; } } });
$("#lista").addEventListener("change", e => { const i = e.target; if (i.name === "dp") V.dp = +i.value; else if (i.type === "radio") V[i.name] = i.value; else V[i.name] = i.checked; mapa(); });
$("#cual").onchange = e => { const s = [...SITIOS, ...MIAS, ...COPS].find(x => x.id === e.target.value); if (s) { tab = "res"; abrir(s); } };
$("#nueva").onclick = dialogo; $("#forma").onsubmit = nueva; $("#fno").onclick = () => $("#dlg").close(); $("#resumir").onclick = unaPagina;
$("#reloj").oninput = e => mover(INI + e.target.value * H); $("#men").onclick = () => mover(T - H); $("#mas").onclick = () => mover(T + H);
$("#tres").onclick = e => { const si = e.target.getAttribute("aria-pressed") !== "true"; e.target.setAttribute("aria-pressed", si); e.target.textContent = si ? "Ver en 2D" : "Ver en 3D"; m.setTerrain(si ? {source:"dem", exaggeration:1} : null); m.easeTo({pitch:si ? 58 : 0, bearing:0, duration:CALMA ? 0 : 700}); };
(async () => {
  try { const [g, s, x] = await Promise.all([pide("data/colombia-municipios.json?v=1"), pide("data/situaciones.json?t=" + Math.floor(Date.now() / 6e5)), pide("data/situacion-externo.json?t=" + Math.floor(Date.now() / 6e5)).catch(() => ({}))]); GEO = g; SITIOS = s; EXT = x; }
  catch { return cargando("No se pudo abrir la página. Revise la conexión y recargue."); }
  if (innerWidth < 900) $("#capas").open = false; COPS = DECOP();
  const c = new URLSearchParams(location.hash.slice(1)), pedida = c.get("d"), una = DEP[pedida] && /^\d{4}-\d\d-\d\d$/.test(c.get("de") || "") && c.get("de") <= iso(Date.now()) ? {id:"m" + Date.now().toString(36), dep:pedida, mun:mun(c.get("m")) ? c.get("m") : null, desde:c.get("de"), hasta:/^\d{4}-\d\d-\d\d$/.test(c.get("a") || "") && c.get("a") >= c.get("de") ? c.get("a") : null, titulo:(c.get("t") || "").slice(0, 90), notas:""} : null;
  listo = crearMapa().catch(e => { console.warn(e); m = null; $("#carga").textContent = "Este navegador no puede dibujar el mapa. Los datos del panel sí funcionan."; });
  try { await IncStore.ready(); } catch {} await leerMias();
  abrir(una || SITIOS.find(s => s.id === c.get("s")) || SITIOS[0]);
})();
})();
