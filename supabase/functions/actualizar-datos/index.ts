// Supabase Edge Function "actualizar-datos": the ↻ Actualizar datos button of 🎨 Visualización de datos starts the GitHub Action
// that reads CHIRPS, ERA5-Land and the IDEAM stations again. Signed-in users only; nothing starts if a run is already going or one
// finished well less than an hour ago.
// Secret (Edge Functions > Secrets): GITHUB_TOKEN_VIENTO, the same token of "viento-terreno" (this repository, "Actions: Read and write").
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const FLUJO = "https://api.github.com/repos/Jack49Morgan/CruzRojaTolima/actions/workflows/visualizacion.yml";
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
  if (!env("GITHUB_TOKEN_VIENTO")) return json({estado: "sin-token"});
  const headers = {Authorization: "Bearer " + env("GITHUB_TOKEN_VIENTO"), Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sat-tolima"};
  const l = await fetch(`${FLUJO}/runs?per_page=1`, {headers}); if (!l.ok) return json({estado: "error", motivo: `GitHub respondió ${l.status}`});
  const u = (await l.json()).workflow_runs?.[0];
  if (u && u.status !== "completed") return json({estado: "corriendo"});
  if (u && u.conclusion === "success" && Date.now() - Date.parse(u.updated_at) < 36e5) return json({estado: "reciente"});
  const r = await fetch(`${FLUJO}/dispatches`, {method: "POST", headers, body: JSON.stringify({ref: "main"})});
  return r.status === 204 ? json({estado: "iniciado"}) : json({estado: "error", motivo: `GitHub respondió ${r.status}`});
});
