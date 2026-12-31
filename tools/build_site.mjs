// Builds the published copy of the site in _site/: HTML (with its inline scripts and styles) and our own
// .js files are minified; data, images and vendored libraries are copied as they are. The readable
// source stays in the repository; .github/workflows/pages.yml runs this and publishes _site/.
// Local run:  npm i --no-save html-minifier-terser@7.2.0 terser@5.31.0 && node tools/build_site.mjs
import {minify as minHtml} from "html-minifier-terser";
import {minify as minJs} from "terser";
import fs from "node:fs/promises";
import path from "node:path";
import {vistasEventos} from "./eventos_vista.mjs";

const SRC = process.cwd(), OUT = path.join(SRC, "_site");
const SKIP = new Set([".git", ".github", "_site", "node_modules", "tools", "supabase"]);
const NOTICE = "© Cruz Roja Colombiana, Seccional Tolima. Todos los derechos reservados.";

async function* walk(dir){
  for (const e of await fs.readdir(dir, {withFileTypes:true})) {
    if (SKIP.has(e.name) || e.name.endsWith(".md")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

await fs.rm(OUT, {recursive:true, force:true});
let n = 0, before = 0, after = 0;
for await (const file of walk(SRC)) {
  const rel = path.relative(SRC, file), dest = path.join(OUT, rel);
  await fs.mkdir(path.dirname(dest), {recursive:true});
  const vendored = rel.startsWith("vendor" + path.sep) || rel.endsWith(".min.js");
  if (rel.endsWith(".html")) {
    const src = await fs.readFile(file, "utf8");
    const out = await minHtml(src, {collapseWhitespace:true, conservativeCollapse:true, removeComments:true,
      minifyCSS:true, minifyJS:{format:{comments:false, preamble:`/* ${NOTICE} */`}}, keepClosingSlash:true});
    await fs.writeFile(dest, out); before += src.length; after += out.length; n++;
  } else if (rel.endsWith(".js") && !vendored) {
    // files that start with import are ES modules (top-level await is only valid there)
    const src = await fs.readFile(file, "utf8");
    const out = (await minJs(src, {module:/^import\s.*from\s*["']/m.test(src), compress:true, mangle:true, format:{comments:false, preamble:`/* ${NOTICE} */`}})).code;
    await fs.writeFile(dest, out); before += src.length; after += out.length; n++;
  } else await fs.copyFile(file, dest);
}

// ---- preview pages of the saved maps (…/m/<id>/index.html): the 404 page plus the map's title and thumbnail in
// Open Graph tags, which WhatsApp and others read for the link preview. Needs the SUPABASE_SERVICE_ROLE_KEY secret
// (the archive is not public); without it the short links still open, through 404.html, but without a preview.
// the site's address as Pages serves it (the repository's exact name), so og:url does not point at another path
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || "Jack49Morgan/CruzRojaTolima").split("/");
const SB = "https://hxwntvubhxahzsfhxgav.supabase.co", SITE = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;
// ---- preview pages of the emergencias (…/e/<id>/): details and map card for WhatsApp
let eventosNuevos = 0;
try { eventosNuevos = await vistasEventos({OUT, SITE}); } catch (e) { console.log(`::warning::emergencias preview pages: ${e.message}`); }   // the site still publishes
let recent = false;
const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (svc) try {
  const r = await fetch(`${SB}/rest/v1/mapas?select=id,titulo,para,miniatura,actualizado`, {headers:{apikey:svc, Authorization:`Bearer ${svc}`}});
  if (!r.ok) throw new Error(`archivo de mapas: ${r.status} ${await r.text()}`);
  const maps = await r.json(), page = await fs.readFile(path.join(OUT, "404.html"), "utf8");
  const x = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  for (const mp of maps) {
    const url = `${SITE}m/${mp.id}/`, img = mp.miniatura ? `${SB}/storage/v1/object/public/mapas/${mp.miniatura}` : `${SITE}mapas/tablero/ver/portada.jpg`;   // no emblem: the map may have been made without it
    const desc = `${mp.para ? `Para: ${mp.para} · ` : ""}Mapa del Sistema de Monitoreo SAT Tolima. Tóquelo para abrirlo.`;
    const og = `<meta property="og:type" content="website"><meta property="og:title" content="${x(mp.titulo)}"><meta property="og:description" content="${x(desc)}">`
      + `<meta property="og:url" content="${url}"><meta property="og:image" content="${x(img)}">`
      + (mp.miniatura ? `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">` : "")
      + `<meta name="twitter:card" content="${mp.miniatura ? "summary_large_image" : "summary"}"><meta name="description" content="${x(desc)}">`;
    const html = page.replace(/<title>[^<]*<\/title>/, () => `<title>${x(mp.titulo)}</title>`).replace(/<!--og-->|(<\/title>)/, (m0, t) => t ? t + og : og);
    await fs.mkdir(path.join(OUT, "m", mp.id), {recursive:true});
    await fs.writeFile(path.join(OUT, "m", mp.id, "index.html"), html);
  }
  // scheduled runs only publish when an emergencia or a map changed since the last run (about 15 minutes)
  recent = maps.some(mp => Date.now() - new Date(mp.actualizado) < 20 * 60e3);
  // one line per map, without its title (the log is public): whether its picture is there and small enough for WhatsApp
  for (const mp of maps) { let st = "sin miniatura";
    if (mp.miniatura) try { const h = await fetch(`${SB}/storage/v1/object/public/mapas/${mp.miniatura}`, {method:"HEAD"});
      st = `miniatura ${h.status} ${h.headers.get("content-type")} ${Math.round((+h.headers.get("content-length") || 0) / 1024)} KB`; } catch (e) { st = "miniatura: " + e.message; }
    console.log(`  m/${mp.id.slice(0, 8)}…: ${st}`); }
  console.log(`preview pages: ${maps.length} maps at ${SITE}m/`);
} catch (e) { console.log(`::warning::preview pages skipped: ${e.message}`); }   // the site still publishes
else console.log("preview pages: skipped (no SUPABASE_SERVICE_ROLE_KEY)");
if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `mapas_recientes=${recent || eventosNuevos > 0}\n`);
console.log(`minified ${n} files: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
