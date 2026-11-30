// Supabase Edge Function "publicar-mapa": after a team member saves a map in the archive, asks GitHub to republish the
// site right away, so the map's short link (…/m/<id>/) gets its preview page (title and thumbnail for WhatsApp)
// in a minute or two instead of waiting for the scheduled run.
// Secret (Edge Functions > Secrets): GITHUB_TOKEN_MAPAS, a fine-grained GitHub token for this repository only,
// with "Contents: Read and write". SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const REPO = "Jack49Morgan/CruzRojaTolima";
const CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {status, headers: {...CORS, "Content-Type": "application/json"}});
const env = (k: string) => Deno.env.get(k) ?? "";

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", {headers: CORS});
  if (req.method !== "POST") return json({error: "Use POST"}, 405);
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {auth: {persistSession: false}});
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const who = jwt ? (await admin.auth.getUser(jwt)).data.user : null;
  if (!who) return json({error: "Inicie sesión"}, 401);
  if (!env("GITHUB_TOKEN_MAPAS")) return json({error: "Falta el secreto GITHUB_TOKEN_MAPAS"}, 500);
  const r = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {method: "POST",
    headers: {"Authorization": `Bearer ${env("GITHUB_TOKEN_MAPAS")}`, "Accept": "application/vnd.github+json", "User-Agent": "sat-tolima"},
    body: JSON.stringify({event_type: "mapas"})});
  return r.ok ? json({ok: true}) : json({error: `GitHub respondió ${r.status}`}, 502);
});
