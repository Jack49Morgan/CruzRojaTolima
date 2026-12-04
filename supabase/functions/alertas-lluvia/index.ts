// Supabase Edge Function "alertas-lluvia": the rain check of tools/alertas_lluvia.mjs, run inside Supabase every 10 minutes
// by supabase/cron-lluvia-supabase.sql (GitHub runs its scheduled actions many hours late, so the GitHub action is only a backup).
// Sums each Tolima IDEAM station's rain (and each Davis station's) over the windows in data/umbrales-lluvia.json, read from GitHub
// so thresholds are still edited there, and sends a push to every subscribed phone when a station passes its threshold.
// Alerts once per crossing; re-arms below 90 % of the threshold (state in alertas_lluvia_estado, shared with the GitHub action).
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (already set for enviar-alerta). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY come from Supabase.
import webpush from "npm:web-push@3.6.7";

const SITE = "https://jack49morgan.github.io/cruzrojatolima/";
const RAW = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/";
const API = "https://www.datos.gov.co/resource/";
const HIST = "s54a-sgyg", TODAY = "57sv-p2fu", RAIN = "0240";
const DEP = "departamento in('Tolima','TOLIMA')";
const RESET = 0.9;
const env = (k: string) => Deno.env.get(k) ?? "";
const SB = env("SUPABASE_URL"), KEY = env("SUPABASE_SERVICE_ROLE_KEY");
type Station = {id: string, name: string, mun: string, mm: Record<number, number>, davis?: boolean};

const soql = (d: Date) => new Date(d.getTime() - 5 * 3600e3).toISOString().slice(0, 19);   // IDEAM times are Colombia time (UTC-5)
const norm = (s: unknown) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const clean = (s: unknown) => String(s || "").replace(/\s*\[\d+\]\s*$/, "").replace(/\s+/g, " ").trim();
const title = (s: unknown) => clean(s).toLowerCase().replace(/(^|[\s(-])\p{L}/gu, m => m.toUpperCase());

// datos.gov.co sometimes hangs: 30 s per try, 2 tries (the function has about 150 s in all)
async function q(id: string, params: Record<string, string>) {
  const u = API + id + ".json?" + Object.entries(params).map(([k, v]) => "$" + k + "=" + encodeURIComponent(v)).join("&");
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(u, {signal: AbortSignal.timeout(30000)});
      if (r.ok) return await r.json();
      if (i >= 1) throw new Error(`${id} respondió ${r.status}`);
    } catch (e) { if (i >= 1) throw e; }
    await new Promise(ok => setTimeout(ok, 5000));
  }
}
async function sb(path: string, opts: RequestInit = {}) {
  const r = await fetch(SB + "/rest/v1/" + path, {...opts, headers: {apikey: KEY, Authorization: "Bearer " + KEY,
    "Content-Type": "application/json", ...(opts.headers || {})}});
  if (!r.ok) throw new Error(`Supabase ${path} respondió ${r.status}: ${await r.text()}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}

Deno.serve(async () => {
  const log: string[] = [], say = (s: string) => { log.push(s); console.log(s); };
  try {
    const cfg = await (await fetch(RAW + "main/data/umbrales-lluvia.json?t=" + Date.now(), {signal: AbortSignal.timeout(20000)})).json();
    const now = new Date(), st: Record<string, Station> = {};

    // IDEAM: historical dataset before `cut`, today's feed from `cut` (as the dashboard does)
    try {
      const [t] = await q(TODAY, {select: "min(fechaobservacion) as mn,max(fechaobservacion) as mx", where: `${DEP} AND codigosensor='${RAIN}'`});
      const cut = t?.mn ? new Date(t.mn.slice(0, 19) + "-05:00") : null;
      const sel = {select: "codigoestacion,nombreestacion,municipio,sum(valorobservado) as s", group: "codigoestacion,nombreestacion,municipio", limit: "5000"};
      await Promise.all(cfg.ventanas.map(async (h: number) => {
        const where = `${DEP} AND fechaobservacion>'${soql(new Date(now.getTime() - h * 3600e3))}'`;
        const rows = (await Promise.all([
          q(HIST, {...sel, where: where + (cut ? ` AND fechaobservacion<'${soql(cut)}'` : "")}),
          cut ? q(TODAY, {...sel, where: `${where} AND codigosensor='${RAIN}' AND fechaobservacion>='${soql(cut)}'`}) : [],
        ])).flat();
        for (const r of rows) {
          const s = st[r.codigoestacion] ||= {id: r.codigoestacion, name: title(r.nombreestacion), mun: title(r.municipio), mm: {}};
          s.mm[h] = (s.mm[h] || 0) + (+r.s || 0);
        }
      }));
      say(`IDEAM: datos hasta ${t?.mx || "?"} (hora Colombia), ${Object.keys(st).length} estaciones con lluvia.`);
    } catch (e) { say(`Sin datos del IDEAM (${(e as Error).message}).`); }

    // Davis (WeatherLink) stations, written by .github/workflows/davis.yml on the branch davis-datos; only those reporting in the last 2 h
    try {
      const r = await fetch(RAW + "davis-datos/davis.json?t=" + Date.now(), {signal: AbortSignal.timeout(20000)});
      const est = r.ok ? (await r.json()).est || [] : [];
      const nowS = now.getTime() / 1000; let n = 0;
      for (const d of est) {
        if (!d.ts || nowS - d.ts > 2 * 3600) continue;
        const s: Station = {id: "davis-" + d.id, name: `${d.n} (Davis)`, mun: d.ciudad || "", mm: {}, davis: true};
        for (const h of cfg.ventanas) {
          const covered = (d.h || []).some(([ts]: number[]) => ts <= nowS - (h - 1) * 3600);
          if (h === 24 && d.r24 != null) s.mm[h] = d.r24;
          else if (covered) s.mm[h] = (d.h || []).reduce((a: number, [ts, mm]: number[]) => ts > nowS - h * 3600 ? a + mm : a, 0);
        }
        if (Object.keys(s.mm).length) { st[s.id] = s; n++; }
      }
      say(`Davis: ${n} de ${est.length} estaciones con datos recientes.`);
    } catch (e) { say(`Sin datos Davis (${(e as Error).message}).`); }

    const munCfg = Object.fromEntries(Object.entries(cfg.municipios || {}).map(([k, v]) => [norm(k), v]));
    const stCfg = Object.fromEntries(Object.entries(cfg.estaciones || {}).map(([k, v]) => [k.replace(/^0+/, ""), v]));
    const umbral = (s: Station, h: number) => {
      for (const o of [stCfg[s.id.replace(/^0+/, "")], munCfg[norm(s.mun)], cfg.defecto] as Record<string, number | null>[])
        if (o && String(h) in o) return o[String(h)];
      return null;
    };

    const state = await sb("alertas_lluvia_estado?select=clave,activa");
    const active = new Set(state.filter((x: {activa: boolean}) => x.activa).map((x: {clave: string}) => x.clave));
    const alerts: (Station & {h: number, mm: number, u: number})[] = [], changes: Record<string, unknown>[] = [];
    for (const s of Object.values(st)) for (const h of cfg.ventanas) {
      const u = umbral(s, h); if (u == null) continue;
      if (s.davis && s.mm[h] == null) continue;
      const mm = s.mm[h] || 0, key = `${s.id}|${h}`, was = active.has(key);
      if (mm >= u && !was) { alerts.push({...s, h, mm, u} as never); changes.push({clave: key, activa: true, valor: +mm.toFixed(1), umbral: u}); }
      else if (was && mm < u * RESET) changes.push({clave: key, activa: false, valor: +mm.toFixed(1), umbral: u});
    }
    // one message per station, for the shorter window
    const seen = new Set(), msgs: typeof alerts = [];
    for (const a of alerts.sort((x, y) => x.h - y.h)) if (!seen.has(a.id)) { seen.add(a.id); msgs.push(a); }
    msgs.sort((x, y) => y.mm / y.u - x.mm / x.u);
    for (const a of msgs) say(`ALERTA ${a.name} (${a.mun}): ${a.mm.toFixed(0)} mm en ${a.h} h (umbral ${a.u} mm)`);
    const notes = msgs.length <= 3
      ? msgs.map(a => ({title: `⚠ Lluvia fuerte: ${a.name}`,
          body: `Estación ${a.name}${a.mun ? ` (${a.mun})` : ""}: ${a.mm.toFixed(0)} mm en ${a.h} h (umbral ${a.u} mm)`,
          url: a.davis ? "./" : `./?estacion=${encodeURIComponent(a.id)}`, tag: `lluvia-${a.id}`}))
      : [{title: `⚠ Lluvia fuerte en ${msgs.length} estaciones`,
          body: msgs.slice(0, 6).map(a => `${a.name} ${a.mm.toFixed(0)} mm/${a.h} h`).join(" · ") + (msgs.length > 6 ? " · …" : ""),
          url: "./", tag: "lluvia-varias"}];

    if (notes.length) {
      webpush.setVapidDetails(SITE, env("VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
      const subs = await sb("push_suscripciones?select=endpoint,p256dh,auth");
      const per = notes.map(() => ({ok: 0, fail: 0}));
      await Promise.all(subs.map(async (s: {endpoint: string, p256dh: string, auth: string}) => {
        for (const [i, n] of notes.entries()) {
          try {
            await webpush.sendNotification({endpoint: s.endpoint, keys: {p256dh: s.p256dh, auth: s.auth}}, JSON.stringify(n),
              {TTL: 6 * 3600, urgency: "high"});   // no "topic": Apple rejects it (BadWebPushTopic)
            per[i].ok++;
          } catch (e) {
            const code = (e as {statusCode?: number}).statusCode;
            if (code === 404 || code === 410) { await sb("push_suscripciones?endpoint=eq." + encodeURIComponent(s.endpoint), {method: "DELETE"}); return; }
            per[i].fail++; console.log("push error", code, (e as {body?: string}).body ?? String(e));
          }
        }
      }));
      say(`${subs.length} celulares: ${per.map(p => p.ok).join("+")} enviadas, ${per.reduce((a, p) => a + p.fail, 0)} errores.`);
      await sb("alertas_enviadas", {method: "POST", body: JSON.stringify(notes.map((n, i) => ({tipo: "lluvia", titulo: n.title, texto: n.body,
        enlace: n.url, autor: "Alerta automática de lluvia", enviadas: per[i].ok, errores: per[i].fail})))})
        .catch(e => say("No se pudo guardar en el historial: " + e.message));
    }
    if (changes.length) await sb("alertas_lluvia_estado", {method: "POST", headers: {Prefer: "resolution=merge-duplicates"},
      body: JSON.stringify(changes.map(c => ({...c, actualizado: now.toISOString()})))});
    return new Response(JSON.stringify({ok: true, alertas: msgs.length, log}), {headers: {"Content-Type": "application/json"}});
  } catch (e) {
    say("Error: " + (e as Error).message);
    return new Response(JSON.stringify({ok: false, log}), {status: 500, headers: {"Content-Type": "application/json"}});
  }
});
