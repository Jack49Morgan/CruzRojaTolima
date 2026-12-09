// Supabase Edge Function "viento-terreno": arranca al instante el GitHub Action que corre WindNinja
// (o, con {"workflow": "trigrs.yml"}, el de ⛰️ deslizamientos por lluvia con TRIGRS).
// El tablero ya guardó el pedido en public.viento_terreno (estado "pendiente"); esta función solo avisa a GitHub.
// Sin esta función (o sin el secreto) todo sigue funcionando: el Action revisa los pedidos cada 10 minutos.
// Secreto (Edge Functions > Secrets): GITHUB_TOKEN_VIENTO = token "fine-grained" de GitHub con acceso solo al
// repositorio CruzRojaTolima y el permiso "Actions: Read and write". Pasos: supabase/LEEME.md.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const REPO = "Jack49Morgan/CruzRojaTolima", WORKFLOWS = ["viento-terreno.yml", "trigrs.yml"];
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
  if (!env("GITHUB_TOKEN_VIENTO")) return json({iniciado: false, motivo: "sin GITHUB_TOKEN_VIENTO: el cálculo empieza en la próxima revisión (≤ 10 min)"});
  const body = await req.json().catch(() => ({}));
  const WORKFLOW = WORKFLOWS.includes(body?.workflow) ? body.workflow : WORKFLOWS[0];
  // evita lanzar varios Actions seguidos si alguien pulsa muchas veces: el Action procesa todos los pendientes
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST", body: JSON.stringify({ref: "main"}),
    headers: {Authorization: "Bearer " + env("GITHUB_TOKEN_VIENTO"), Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sat-tolima"}});
  if (r.status !== 204) return json({iniciado: false, motivo: `GitHub respondió ${r.status}: ${(await r.text()).slice(0, 200)}`});
  return json({iniciado: true});
});
