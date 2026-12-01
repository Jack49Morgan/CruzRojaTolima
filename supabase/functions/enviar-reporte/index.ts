// Supabase Edge Function "enviar-reporte": e-mails the "Reporte de salida a misión" PDF (made in the browser by
// calendario.html) to the e-mail address of the person who is signed in. Only calendar editors may send.
// Secrets (Edge Functions > Secrets): SMTP_USER (e.g. a Gmail address), SMTP_PASS (a Gmail "contraseña de aplicación"),
// optional SMTP_HOST (default smtp.gmail.com) and SMTP_FROM_NAME. Port 465 (SSL) is used: Supabase blocks 25 and 587.
// Deploy with JWT verification ON. Steps: supabase/LEEME.md ("Reporte de salida").
import nodemailer from "npm:nodemailer@6.9.16";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), {status, headers: {...CORS, "Content-Type": "application/json"}});
const env = (k: string) => Deno.env.get(k) ?? "";

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", {headers: CORS});
  if (req.method !== "POST") return json({error: "Use POST"}, 405);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  // the caller's own client: puede_calendario() runs as them
  const user = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {global: {headers: {Authorization: `Bearer ${jwt}`}}, auth: {persistSession: false}});
  const who = jwt ? (await user.auth.getUser(jwt)).data.user : null;
  if (!who?.email) return json({error: "Inicie sesión para enviar el reporte"}, 401);
  const {data: puede} = await user.rpc("puede_calendario");
  if (!puede) return json({error: "Su cuenta no puede enviar reportes del calendario"}, 403);
  if (!env("SMTP_USER") || !env("SMTP_PASS")) return json({error: "Falta configurar el correo (secretos SMTP_USER y SMTP_PASS)"}, 500);

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* empty */ }
  const pdf = String(b.pdf ?? "");
  if (!pdf || pdf.length > 14_000_000) return json({error: "Falta el PDF o es demasiado grande"}, 400);
  const nombre = (String(b.nombre ?? "reporte-de-salida").replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, "").slice(0, 80) || "reporte-de-salida") + ".pdf";
  const asunto = String(b.asunto ?? "Reporte de salida a misión").slice(0, 160);
  const texto = String(b.texto ?? "").slice(0, 4000);

  const t = nodemailer.createTransport({host: env("SMTP_HOST") || "smtp.gmail.com", port: 465, secure: true,
    auth: {user: env("SMTP_USER"), pass: env("SMTP_PASS")}});
  try {
    await t.sendMail({from: `"${env("SMTP_FROM_NAME") || "SAT Cruz Roja Tolima"}" <${env("SMTP_USER")}>`, to: who.email, subject: asunto,
      text: texto || "Adjunto el Reporte de salida a misión (GR-DSN-FO(003)).",
      attachments: [{filename: nombre, content: pdf, encoding: "base64", contentType: "application/pdf"}]});
  } catch (e) { return json({error: "No se pudo enviar el correo: " + (e as Error).message}, 502); }
  return json({ok: true, para: who.email});
});
