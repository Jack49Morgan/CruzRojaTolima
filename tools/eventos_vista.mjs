// Link previews (WhatsApp, Telegram, Facebook…) of the emergencias. WhatsApp does not run scripts: it only reads the Open Graph
// tags of the address it gets, so each emergencia needs its own small page with its title, details and picture:
//   e/<id>/                     one per public event: title, type, place, date, status, affected + a map card (<hash>.jpg)
//   e/<tipo>/<municipio>/?id=…  always there, with a picture naming and marking the municipio: used in the first minutes, until the event's own page is published
//   e/practica/?id=…            practice events (they are not public, so they never get their own page)
// All of them open incidente.html?id=… . build_site.mjs calls vistasEventos(); focos-firms.yml starts pages.yml when an event changes.
// Only what the public can already read is used (publishable key, supabase/publico.sql): no photos, no e-mails, no practice events.
//
// Pictures per type (tarjetas/<tipo>.jpg, in the repository): node tools/eventos_vista.mjs tarjetas
// Needs puppeteer-core and a Chrome (CHROME_PATH, default /usr/bin/google-chrome). Without them the pages use the picture of the type.
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";

const SRC = process.cwd(), VER = 1;   // raise VER when the design of the card changes, so every card is drawn again
const W = 1200, H = 630, MAPA_W = 540, Z = 13;
const x = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
const corta = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s; };

// labels, emojis and date format come from incstore.js, so the preview always says the same as the site
async function store(){
  const src = await fs.readFile(path.join(SRC, "incstore.js"), "utf8"), nada = () => {};
  return vm.runInNewContext(src + "\n;({INC_CONFIG, INC_TIPOS, INC_ESTADOS, IncUtil})", {self:{}, window:{}, console, URL, setTimeout, setInterval:nada, clearTimeout,
    localStorage:{getItem:() => null, setItem:nada}, document:{addEventListener:nada}, addEventListener:nada, location:{href:"https://x/", hash:"", search:""}, navigator:{}});
}

function pagina({titulo, desc, url, img, destino}){
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${x(titulo)}</title><meta name="description" content="${x(desc)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Cruz Roja Colombiana · Seccional Tolima"><meta property="og:locale" content="es_CO">
<meta property="og:title" content="${x(titulo)}"><meta property="og:description" content="${x(desc)}">${url ? `<meta property="og:url" content="${x(url)}">` : ""}
<meta property="og:image" content="${x(img)}"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="${W}"><meta property="og:image:height" content="${H}">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace(${destino})</script></head><body style="font:16px system-ui;padding:24px">Abriendo la emergencia…</body></html>`;
}

// ---- the pictures: an HTML card photographed by Chrome
const CSS = `*{box-sizing:border-box;margin:0}body{width:${W}px;height:${H}px;overflow:hidden;font-family:"IBM Plex Sans","Noto Sans","DejaVu Sans",Arial,sans-serif;background:#fff;color:#17221f}
.izq{position:absolute;left:0;top:0;width:${W - MAPA_W}px;height:${H}px;display:flex;flex-direction:column}
.tipo{color:#fff;padding:24px 32px;display:flex;align-items:center;gap:18px;font-weight:600;font-size:38px;line-height:1.12}.tipo i{font-style:normal;font-size:60px;line-height:1}
.cuerpo{flex:1;min-height:0;padding:24px 32px 0;display:flex;flex-direction:column;gap:14px;overflow:hidden}
h1{font-size:50px;line-height:1.1;font-weight:700;letter-spacing:-.5px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;flex:none}h1.l{font-size:42px}
.d{font-size:31px;line-height:1.25;display:flex;gap:12px}.d i{font-style:normal}
.r{font-size:26px;line-height:1.3;color:#36433f;min-height:0;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--n,4)}
.af{display:flex;flex-wrap:wrap;gap:10px}.af b{background:#f1f3f2;border-radius:10px;padding:6px 14px;font-size:28px;font-weight:600}
.pie{padding:14px 32px 20px;display:flex;align-items:center;gap:14px;font-size:22px;line-height:1.2;color:#44524d}.pie img{height:58px}
.est{margin-left:auto;color:#fff;border-radius:99px;padding:9px 22px;font-size:28px;font-weight:600}
.map{position:absolute;right:0;top:0;width:${MAPA_W}px;height:${H}px;overflow:hidden;background:#e8ece6}.map .t{position:absolute;width:256px;height:256px}
.pin{position:absolute;left:50%;top:50%;transform:translate(-50%,-100%)}.pin b{display:grid;place-items:center;width:112px;height:112px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);border:7px solid #fff;box-shadow:0 5px 16px #0007}
.pin span{transform:rotate(45deg);font-size:54px;line-height:1}.pin{margin-top:-20px}
.osm{position:absolute;right:0;bottom:0;background:#fffd;font-size:15px;padding:3px 8px;color:#333}`;
const COLOR_ESTADO = {activo:"#c8102e", controlado:"#c25e00", cerrado:"#6d7774", atencion:"#a67c00"};
let FUENTE = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600;700&display=swap">`;
const pie = (logo, est) => `<div class="pie"><img src="${logo}"><span>Cruz Roja Colombiana<br>Seccional Tolima</span>${est}</div>`;

function mapa(p, color, emoji){
  const z = Z, n = 256 * 2 ** z, r = p[0] * Math.PI / 180;
  const cx = (p[1] + 180) / 360 * n, cy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n, x0 = Math.round(cx - MAPA_W / 2), y0 = Math.round(cy - H / 2);
  let t = "";
  for (let i = Math.floor(x0 / 256); i * 256 < x0 + MAPA_W; i++) for (let j = Math.floor(y0 / 256); j * 256 < y0 + H; j++)
    t += `<img class="t" src="https://tile.openstreetmap.org/${z}/${i}/${j}.png" style="left:${i * 256 - x0}px;top:${j * 256 - y0}px">`;
  return `<div class="map">${t}<div class="pin"><b style="background:${color}"><span>${emoji}</span></b></div><div class="osm">© OpenStreetMap</div></div>`;
}
// outline of the Tolima; with a point, a dot and the municipio's name (events registered without a point on the map)
async function silueta(){
  const w = {}; vm.runInNewContext(await fs.readFile(path.join(SRC, "limites-tolima.js"), "utf8"), {window:w});
  const anillos = w.TOLIMA_DEP.flat(), pts = anillos.flat(), la = pts.map(p => p[0]), lo = pts.map(p => p[1]);
  const k = 540 / (Math.max(...la) - Math.min(...la)), lo0 = (Math.max(...lo) + Math.min(...lo)) / 2, la1 = Math.max(...la);
  const xy = p => [(MAPA_W / 2 + (p[1] - lo0) * k).toFixed(1), (45 + (la1 - p[0]) * k).toFixed(1)], d = anillos.map(a => "M" + a.map(p => xy(p).join()).join("L") + "Z").join("");
  return (color, p, nombre) => `<svg width="${MAPA_W}" height="${H}"><path d="${d}" fill="${color}" fill-opacity=".16" stroke="${color}" stroke-width="4" stroke-linejoin="round"/>${p ? `<circle cx="${xy(p)[0]}" cy="${xy(p)[1]}" r="17" fill="${color}" stroke="#fff" stroke-width="5"/>
    <text x="${Math.min(MAPA_W - 15 - nombre.length * 10, Math.max(15 + nombre.length * 10, xy(p)[0]))}" y="${+xy(p)[1] - 32}" text-anchor="middle" font-size="36" font-weight="700" fill="#17221f" stroke="#fff" stroke-width="7" paint-order="stroke">${x(nombre)}</text>` : ""}</svg>`;
}
const tarjeta = (c, logo, sil) => `<!doctype html><meta charset="utf-8">${FUENTE}<style>${CSS}</style><div class="izq"><div class="tipo" style="background:${c.color}"><i>${c.emoji}</i><span>${x(c.tipo)}</span></div>
<div class="cuerpo"><h1${c.titulo.length > 42 ? ' class="l"' : ""}>${x(c.titulo)}</h1><div class="d"><i>📍</i><span>${x(c.sitio)}</span></div>${c.fecha ? `<div class="d"><i>📅</i><span>${x(c.fecha)}</span></div>` : ""}
${c.afect.length ? `<div class="af">${c.afect.map(a => `<b>${x(a)}</b>`).join("")}</div>` : ""}${c.resumen ? `<p class="r">${x(c.resumen)}</p>` : ""}</div>${pie(logo, `<span class="est" style="background:${COLOR_ESTADO[c.est] || COLOR_ESTADO.activo}">${x(c.estado)}</span>`)}</div>${c.exacto ? mapa(c.punto, c.color, c.emoji) : `<div class="map" style="background:#eef1ef">${sil(c.color, c.punto, c.municipio)}</div>`}`;

async function navegador(){
  const {default:pp} = await import("puppeteer-core");
  const b = await pp.launch({executablePath:process.env.CHROME_PATH || "/usr/bin/google-chrome", args:["--no-sandbox", "--hide-scrollbars", ...(process.env.HTTPS_PROXY ? ["--proxy-server=" + process.env.HTTPS_PROXY] : [])]});
  const pg = await b.newPage();
  // the site's typeface is a nicety: without Google Fonts the cards use the system one instead of waiting for it
  if (FUENTE) try { if (!(await fetch(FUENTE.match(/https:[^"]+/)[0], {signal:AbortSignal.timeout(6000)})).ok) FUENTE = ""; } catch { FUENTE = ""; }
  await pg.setViewport({width:W, height:H});
  await pg.setUserAgent("sat-tolima-vista-previa/1.0 (+https://github.com/Jack49Morgan/CruzRojaTolima)");   // OSM asks for an identifiable client
  return {foto:async html => { await pg.setContent(html, {waitUntil:"load", timeout:20000}); await pg.evaluate(() => document.fonts.ready.then(() => 0));
    // the account takes only the whole lines left free (none if there is no room)
    await pg.evaluate(() => { const r = document.querySelector(".r"); if (!r) return; const b = r.parentElement.getBoundingClientRect(), n = Math.floor((b.bottom - r.getBoundingClientRect().top) / 33.8);
      if (n < 1) r.remove(); else r.style.setProperty("--n", n); });
    // a map with missing tiles is not kept: the type's picture is used and the next publication tries again
    if (await pg.evaluate(() => [...document.images].some(i => !i.naturalWidth))) throw new Error("faltan imágenes del mapa");
    return Buffer.from(await pg.screenshot({type:"jpeg", quality:82})); }, cerrar:() => b.close()};   // WhatsApp skips pictures over ~300 KB
}
const logoData = async () => "data:image/png;base64," + (await fs.readFile(path.join(SRC, "emblema-seccional-hd.png"))).toString("base64");

// picture of a type; with a municipio (m, p = its point) it says and marks where
const tarjetaTipo = ({n, c, e, practica, m, p}, logo, sil) => `<!doctype html><meta charset="utf-8">${FUENTE}<style>${CSS}
.g{flex:1;color:#fff;padding:40px 40px 0;display:flex;flex-direction:column;justify-content:center;gap:22px}.g i{font-style:normal;font-size:${m ? 104 : 130}px;line-height:1}.g h1{font-size:${n.length > 24 ? 46 : m ? 54 : 66}px}.g p{font-size:30px;line-height:1.3}
.g .m{font-size:${m?.length > 14 ? 58 : 76}px;font-weight:700;line-height:1.05}</style>
<div class="izq"><div class="g" style="background:${c}"><i>${e}</i><h1>${x(n)}</h1>${m ? `<div class="m">${x(m)}</div>` : `<p>${practica ? "No es una emergencia real" : "Alerta y seguimiento en el Tolima"}</p>`}</div>${pie(logo, "")}</div>
<div class="map" style="background:#eef1ef">${sil(c, p, m)}${m ? "" : `<div style="position:absolute;inset:0;display:grid;place-items:center;font-size:44px;font-weight:700;color:${c}">Tolima</div>`}</div>`;

export async function vistasEventos({OUT, SITE}){
  const {INC_CONFIG, INC_TIPOS, INC_ESTADOS, IncUtil} = await store();
  const puntos = JSON.parse(await fs.readFile(path.join(SRC, "data/municipios-tolima.json"), "utf8")).puntos;
  const escribe = async (rel, html) => { await fs.mkdir(path.join(OUT, rel), {recursive:true}); await fs.writeFile(path.join(OUT, rel, "index.html"), html); };
  const general = "Cruz Roja Colombiana · Seccional Tolima. Toque para ver el lugar, los afectados y las actualizaciones.";
  // one picture per type and municipio (about 600): drawn once and kept in TARJETAS_CACHE between publications (pages.yml)
  const cache = process.env.TARJETAS_CACHE || path.join(SRC, "node_modules", ".tarjetas"), logo = await logoData(), sil = await silueta();
  let nav = null, falla = 0, dib = 0;
  await fs.mkdir(cache, {recursive:true});
  const fotoMun = async (d, dir) => {
    const h = createHash("sha1").update(JSON.stringify([VER, d])).digest("hex").slice(0, 12) + ".jpg", f = path.join(cache, h);
    let b = await fs.readFile(f).catch(() => null);
    if (!b && falla < 3) try { nav ??= await navegador(); b = await nav.foto(tarjetaTipo(d, logo, sil)); await fs.writeFile(f, b); dib++; }
      catch (er) { falla++; console.log(`::warning::tarjeta ${dir}: ${er.message}`); }
    if (!b) return null;
    await fs.mkdir(path.join(OUT, dir), {recursive:true}); await fs.writeFile(path.join(OUT, dir, h), b);
    return `${SITE}${dir}/${h}`;
  };
  try { for (const [t, [nombre, color]] of Object.entries(INC_TIPOS)) {
    const e = t === "otro" ? "🚨" : IncUtil.tipoEmoji(t), n = t === "otro" ? "Emergencia" : nombre, img = `${SITE}tarjetas/${t}.jpg`;
    await escribe(`e/${t}`, pagina({titulo:`${e} ${n} · Tolima`, desc:general, img, destino:`"../../incidente.html"+location.search`}));
    for (const [m, p] of Object.entries(puntos)) { const dir = `e/${t}/${IncUtil.slug(m)}`;
      await escribe(dir, pagina({titulo:`${e} ${n} en ${m}`, desc:`📍 ${m}, Tolima · ${general}`, img:await fotoMun({n, c:t === "otro" ? "#c8102e" : color, e, m, p}, dir) || img, destino:`"../../../incidente.html"+location.search`})); }
  } } catch (er) { await nav?.cerrar(); throw er; }
  console.log(`tarjetas por municipio: ${dib} nuevas${falla ? `, ${falla} fallas` : ""}`);
  await escribe("e/practica", pagina({titulo:"🧪 PRÁCTICA / SIMULACRO (no es real)", desc:"Ejercicio de práctica del equipo. Cruz Roja Colombiana · Seccional Tolima.", img:`${SITE}tarjetas/practica.jpg`, destino:`"../../incidente.html"+location.search`}));

  try {
  const r = await fetch(`${INC_CONFIG.url}/rest/v1/incidentes?select=id,datos,estado,afectados,fecha,actualizado&order=actualizado.desc&limit=300`, {headers:{apikey:INC_CONFIG.key}, signal:AbortSignal.timeout(20000)});
  if (!r.ok) throw new Error(`eventos: ${r.status}`);
  const evs = (await r.json()).filter(e => /^[a-z0-9-]{6,40}$/i.test(e.id) && !e.datos?.practica && !INC_TIPOS[e.id]);
  let nuevas = 0, fallas = 0;
    for (const e of evs) {
      const inc = {...e.datos, id:e.id, estado:e.estado, afectados:e.afectados, fecha:e.datos?.fecha || e.fecha}, tipo = INC_TIPOS[inc.tipo] ? inc.tipo : "otro", [nombre, color] = INC_TIPOS[tipo];
      const p = Array.isArray(inc.punto) && inc.punto.length === 2 && inc.punto.every(Number.isFinite) ? inc.punto : null;
      const c = {tipo:nombre, color, emoji:IncUtil.tipoEmoji(tipo), titulo:corta(inc.titulo || nombre, 110), sitio:corta([inc.municipio, inc.lugar].filter(Boolean).join(" · "), 60), fecha:IncUtil.fechaEv(inc),
        est:inc.estado, estado:INC_ESTADOS[inc.estado] || inc.estado || "", afect:IncUtil.afectLineas(inc).slice(0, 4), resumen:IncUtil.resumen(inc, 260), municipio:inc.municipio || "", punto:p || puntos[inc.municipio] || null, exacto:!!p};
      const hash = createHash("sha1").update(JSON.stringify([VER, c])).digest("hex").slice(0, 12), dir = path.join(OUT, "e", e.id);
      let img = `${SITE}e/${e.id}/${hash}.jpg`, jpg = null;
      // the name depends on the content: if the published site already has this card it is copied, not drawn again
      try { const v = await fetch(img, {signal:AbortSignal.timeout(15000)}); if (v.ok && /jpeg/.test(v.headers.get("content-type"))) jpg = Buffer.from(await v.arrayBuffer()); } catch {}
      if (!jpg && fallas < 3) try { nav ??= await navegador(); jpg = await nav.foto(tarjeta(c, logo, sil)); nuevas++; }
        catch (er) { fallas++; console.log(`::warning::tarjeta e/${e.id}: ${er.message}`); }
      await fs.mkdir(dir, {recursive:true});
      if (jpg) await fs.writeFile(path.join(dir, hash + ".jpg"), jpg); else img = `${SITE}tarjetas/${tipo}.jpg`;
      const desc = [`${c.emoji} ${nombre}`, `📍 ${c.sitio}`, c.fecha && `📅 ${c.fecha}`, `${IncUtil.estadoEmoji(inc.estado)} ${c.estado}`, ...c.afect, corta(c.resumen, 160)].filter(Boolean).join(" · ");
      await escribe(`e/${e.id}`, pagina({titulo:`🚨 ${c.titulo}`, desc, url:`${SITE}e/${e.id}/`, img, destino:`"../../incidente.html?id=${encodeURIComponent(e.id)}"`}));
    }
  console.log(`emergencias: ${evs.length} vistas previas, ${nuevas} tarjetas nuevas${fallas ? `, ${fallas} fallas` : ""}`);
  return nuevas;   // more than 0 = something changed since the last publication
  } finally { await nav?.cerrar(); }
}

// node tools/eventos_vista.mjs tarjetas → the pictures per type kept in the repository
if (process.argv[2] === "tarjetas" && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {INC_TIPOS, IncUtil} = await store(), logo = await logoData(), sil = await silueta();
  const nav = await navegador(); await fs.mkdir("tarjetas", {recursive:true});
  const lista = [...Object.entries(INC_TIPOS).map(([t, [n, c]]) => [t, t === "otro" ? "Emergencia" : n, t === "otro" ? "#c8102e" : c, t === "otro" ? "🚨" : IncUtil.tipoEmoji(t)]), ["practica", "Práctica / simulacro", "#0b2a5b", "🧪"]];
  for (const [t, n, c, e] of lista) await fs.writeFile(`tarjetas/${t}.jpg`, await nav.foto(tarjetaTipo({n, c, e, practica:t === "practica"}, logo, sil)));
  await nav.cerrar();
}
