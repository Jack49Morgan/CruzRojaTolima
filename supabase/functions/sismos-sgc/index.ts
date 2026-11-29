// Supabase Edge Function "sismos-sgc": relay for the Servicio Geológico Colombiano earthquake feed.
// SGC's feed (archive.sgc.gov.co, the one behind www.sgc.gov.co/sismos) can't be read by other websites,
// so this function reads it on a schedule (pg_cron, every 10 minutes: supabase/sismos-sgc.sql) and keeps
// the earthquakes of magnitude 3.5 or more in and around Tolima in the table public.sismos_sgc, which the
// dashboard reads. The feed only covers recent days, so the table builds the history from the first run on.
// SGC answers HTTP 403 to cloud servers (GitHub, Supabase), so a computer in Colombia can read the feed instead and
// send it here: POST the feed JSON as the body, with headers x-feed: <feed name> and x-token: <token in sismos_sgc_config>
// (tools/sismos-sgc-mac.sh does this every 10 minutes). Without a body, the function tries to read SGC itself.
// No secrets needed: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with "Enforce JWT verification" OFF (callers send no user token). Setup: supabase/LEEME.md.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const FEEDS = ["five_days_all", "thirty_days_important", "sixty_days_4"]
  .map(n => `https://archive.sgc.gov.co/feed/v1.0.1/summary/${n}.json`);
const MINMAG = 3.5;
const BOX = {lat: [2, 6.5], lon: [-77, -73]};   // Tolima and ~150 km around (same box as the map layer)
const CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-feed, x-token"};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {status, headers: {...CORS, "Content-Type": "application/json"}});
const num = (x: unknown) => { const n = Number(x); return x === null || x === "" || !Number.isFinite(n) ? null : n; };

// SGC writes coordinates as [lat, lon, depth] (standard GeoJSON is [lon, lat]); tell them apart by range
function norm(f: any) {
  const p = f?.properties ?? {}, c = f?.geometry?.coordinates ?? [];
  let lat = num(c[0]), lon = num(c[1]);
  if (lat !== null && lon !== null && lat < -50 && lon > -20) [lat, lon] = [lon, lat];
  const mag = num(p.mag), dep = num(c[2]);
  const t = String(p.utcTime ?? "").trim();
  if (lat === null || lon === null || mag === null || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(t)) return null;
  return {id: String(f.id ?? p.id ?? t), t: t.replace(" ", "T") + (t.length <= 16 ? ":00Z" : "Z"),
    mag: Math.round(mag * 10) / 10, mt: p.magType ?? null, lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4,
    dep: dep === null ? null : Math.round(dep * 10) / 10, place: String(p.place ?? ""), cerca: String(p.closerTowns ?? ""),
    estado: p.status ?? null, sentido: num(p.felt) ?? 0, actualizado: new Date().toISOString()};
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", {headers: CORS});
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {auth: {persistSession: false}});
  const rows = new Map<string, any>(), errores: string[] = [];
  // feeds sent by the computer in Colombia (one feed per request), or read here
  const texto = req.method === "POST" ? await req.text() : "";
  let enviados: [string, any][] | null = null;
  if (texto.trim().startsWith("{")) {
    const {data: cfg} = await db.from("sismos_sgc_config").select("token").eq("id", 1).maybeSingle();
    if (!cfg?.token || req.headers.get("x-token") !== cfg.token) return json({error: "token inválido"}, 401);
    try { enviados = [[String(req.headers.get("x-feed") ?? "feed"), JSON.parse(texto)]]; }
    catch { return json({error: "JSON inválido"}, 400); }
  }
  const fuentes: [string, () => Promise<any>][] = enviados
    ? enviados.map(([n, j]) => [n, async () => j])
    : FEEDS.map(u => [u.split("/").pop()!, async () => {
        const r = await fetch(u, {headers: {"Accept": "application/json", "User-Agent": "SAT-Tolima (Cruz Roja Colombiana, Seccional Tolima)"}});
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
      }]);
  for (const [nombre, leer] of fuentes) {
    try {
      for (const f of (await leer())?.features ?? []) {
        if ((f?.properties?.agency ?? "SGC") !== "SGC" || f?.properties?.type === "explosion") continue;
        const e = norm(f);
        if (!e || e.mag < MINMAG || e.lat < BOX.lat[0] || e.lat > BOX.lat[1] || e.lon < BOX.lon[0] || e.lon > BOX.lon[1]) continue;
        const old = rows.get(e.id);
        if (!old || (old.estado !== "manual" && e.estado === "manual")) rows.set(e.id, e);   // prefer the reviewed solution
      }
    } catch (err) { errores.push(`${nombre}: ${(err as Error).message}`); }
  }
  const ok = errores.length < fuentes.length;
  if (rows.size) {
    const {error} = await db.from("sismos_sgc").upsert([...rows.values()], {onConflict: "id"});
    if (error) errores.push("tabla: " + error.message);
  }
  // keep a status row: when it last worked, and since when the SGC history is complete (5 days before the first good run)
  const ahora = new Date().toISOString();
  const {data: est} = await db.from("sismos_sgc_estado").select("desde").eq("id", 1).maybeSingle();
  const fila: Record<string, unknown> = {id: 1, revisado: ahora, ok, mensaje: errores.join("; ").slice(0, 500) || null};
  if (ok) { fila.ultimo_ok = ahora; fila.via = enviados ? "computador" : "supabase"; if (!est?.desde) fila.desde = new Date(Date.now() - 5 * 864e5).toISOString(); }
  const {error: eEst} = await db.from("sismos_sgc_estado").upsert(fila, {onConflict: "id"});
  if (eEst) errores.push("estado: " + eEst.message);
  return json({ok, sismos: rows.size, errores}, ok ? 200 : 502);
});
