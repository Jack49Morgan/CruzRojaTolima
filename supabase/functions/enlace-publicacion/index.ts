// Supabase Edge Function "enlace-publicacion" (🔗 Pegar enlace, Monitoreo de incendios): reads a public post or news page on
// the server (X/Twitter, Facebook, Instagram, news sites) and returns its text, author, date and photos, without ads.
// The photos are copied to the PUBLIC bucket "enlaces" (supabase/enlaces.sql), so the card keeps them even if the post is
// deleted; the page shows them credited with the source and a link to the original post.
// X/Twitter: api.fxtwitter.com (public JSON). Others: the page's Open Graph / JSON-LD tags, read as a link-preview bot.
// Only signed-in team accounts. Deploy: supabase functions deploy enlace-publicacion (supabase/LEEME.md).
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {status, headers: {...CORS, "Content-Type": "application/json"}});
const env = (k: string) => Deno.env.get(k) ?? "";
const BOT = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
const ent = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

type Post = {url: string, fuente: string, autor: string, fecha: string | null, titulo: string, texto: string, fotos: string[]};

async function deX(u: URL): Promise<Post | null> {
  const id = u.pathname.match(/status(?:es)?\/(\d+)/)?.[1]; if (!id) return null;
  const r = await fetch(`https://api.fxtwitter.com/status/${id}`, {headers: {"User-Agent": "sat-tolima"}});
  if (!r.ok) return null;
  const t = (await r.json())?.tweet; if (!t) return null;
  return {url: t.url || u.href, fuente: "X (Twitter)", autor: `${t.author?.name || ""} (@${t.author?.screen_name || ""})`, fecha: t.created_timestamp ? new Date(t.created_timestamp * 1000).toISOString() : null,
    titulo: "", texto: t.text || "", fotos: (t.media?.photos || []).map((p: {url: string}) => p.url).concat((t.media?.videos || []).map((v: {thumbnail_url: string}) => v.thumbnail_url).filter(Boolean))};
}
async function dePagina(u: URL): Promise<Post> {
  const r = await fetch(u.href, {headers: {"User-Agent": BOT, "Accept-Language": "es-CO,es;q=0.9"}, redirect: "follow"});
  if (!r.ok) throw new Error(`la página respondió ${r.status}`);
  const html = (await r.text()).slice(0, 2_000_000);
  const metas: Record<string, string[]> = {};
  for (const m of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const k = m[0].match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase(), c = m[0].match(/content\s*=\s*["']([^"']*)["']/i)?.[1];
    if (k && c != null) (metas[k] ||= []).push(ent(c));
  }
  const g = (...ks: string[]) => { for (const k of ks) if (metas[k]?.[0]) return metas[k][0]; return ""; };
  // JSON-LD (news): datePublished, author, articleBody
  let ld: Record<string, unknown> = {};
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1].trim()), arr = Array.isArray(j) ? j : j["@graph"] || [j];
      const a = arr.find((x: Record<string, unknown>) => /Article|Posting|SocialMedia/i.test(String(x["@type"]))); if (a) { ld = a; break; } } catch { /* */ }
  }
  const autorLd = (() => { const a = ld.author as unknown; const one = Array.isArray(a) ? a[0] : a; return typeof one === "string" ? one : (one as {name?: string})?.name || ""; })();
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const fuente = /facebook|fb\.watch/.test(host) ? "Facebook" : /instagram/.test(host) ? "Instagram" : g("og:site_name") || host;
  const fotos = [...new Set([...(metas["og:image"] || []), ...(metas["twitter:image"] || [])])].filter(x => /^https?:/.test(x));
  return {url: g("og:url") || u.href, fuente, autor: autorLd || g("author", "article:author", "og:title").slice(0, 120),
    fecha: (ld.datePublished as string) || g("article:published_time", "og:updated_time", "date", "pubdate") || null,
    titulo: g("og:title", "twitter:title") || ent(html.match(/<title[^>]*>([^<]*)/i)?.[1] || "").trim(),
    texto: ((ld.articleBody as string) || g("og:description", "description", "twitter:description")).slice(0, 4000), fotos};
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", {headers: CORS});
  if (req.method !== "POST") return json({error: "Use POST"}, 405);
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {auth: {persistSession: false}});
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const who = jwt ? (await admin.auth.getUser(jwt)).data.user : null;
  if (!who) return json({error: "Inicie sesión"}, 401);
  let u: URL;
  try { u = new URL(String((await req.json())?.url || "").trim()); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { return json({error: "Enlace no válido"}, 400); }
  try {
    const p = (/(^|\.)(x|twitter)\.com$/.test(u.hostname) && await deX(u)) || await dePagina(u);
    // copy up to 4 photos to the public bucket (credited on the page with the source and the link)
    const copias: string[] = [];
    for (const f of p.fotos.slice(0, 4)) {
      try { const r = await fetch(f, {headers: {"User-Agent": BOT}}); if (!r.ok) continue;
        const tipo = r.headers.get("content-type") || "image/jpeg"; if (!/^image\//.test(tipo)) continue;
        const buf = new Uint8Array(await r.arrayBuffer()); if (buf.length > 8_000_000) continue;
        const ruta = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${/png/.test(tipo) ? "png" : /webp/.test(tipo) ? "webp" : "jpg"}`;
        const {error} = await admin.storage.from("enlaces").upload(ruta, buf, {contentType: tipo, upsert: false});
        if (!error) copias.push(admin.storage.from("enlaces").getPublicUrl(ruta).data.publicUrl); } catch { /* skip this photo */ }
    }
    return json({...p, fotos: copias, fotos_originales: p.fotos.slice(0, 4)});
  } catch (e) { return json({error: "No se pudo leer el enlace: " + (e as Error).message}, 502); }
});
