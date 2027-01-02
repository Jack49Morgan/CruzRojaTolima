// Incident store shared by the dashboard (index.html) and the incident form (incidente.html).
//
// With INC_CONFIG filled in, incidents, their timeline of updates and their photos/videos live in
// Supabase, so every phone and computer that signs in sees and updates the same incidents.
// With INC_CONFIG empty, everything stays in this browser (IndexedDB), as before.
//
// Setup steps: supabase/LEEME.md. The anon key is meant to be public; access is controlled by
// sign-in plus the row-level security rules in supabase/schema.sql.
const INC_CONFIG = {
  url: "https://hxwntvubhxahzsfhxgav.supabase.co",
  key: "sb_publishable_2pHCd189amDjitNxYtalsw_1bnILR_Y",   // publishable (public) key
};

const INC_TIPOS = {
  inundacion:   ["Inundación", "#1f6fb2"],
  avenida:      ["Avenida torrencial", "#0b2a5b"],
  deslizamiento:["Deslizamiento / movimiento en masa", "#8d5524"],
  vendaval:     ["Vendaval", "#6b5ca5"],
  incendio:     ["Incendio forestal", "#e65100"],
  incendio_estructural:["Incendio estructural", "#bf360c"],
  colapso:      ["Estructura colapsada", "#6d4c41"],
  volcan:       ["Actividad volcánica", "#5d4037"],
  sismo:        ["Sismo", "#455a64"],
  accidente:    ["Accidente vial", "#c8102e"],        // key kept so earlier "Accidente / emergencia" events show as Accidente vial
  desaparecido: ["Persona(s) desaparecida(s)", "#ad1457"],
  conflicto:    ["Conflicto armado", "#556b2f"],
  otro:         ["Otro", "#616161"],
};
const INC_ESTADOS = {activo:"Activo", controlado:"Controlado", cerrado:"Cerrado"};
// "En atención" is no longer offered; kept hidden (not enumerable) so events saved with it still show a label
Object.defineProperty(INC_ESTADOS, "atencion", {value:"En atención", enumerable:false});
const INC_AFECT_KEYS = ["fallecidos", "heridos", "personas", "viviendas"];   // "familias" dropped 2026-11-23   // counts kept on each incident
const INC_MAX_MB = 50;
// Pages and layers still in trial, each with its own switch in 🔑 Permisos (public.acceso_paginas, supabase/permisos.sql): only the main
// administrator has them until they are turned on for an account (Jack 2026-12-24). A new trial page = one key here, one in permisos.sql
// (permisos_cambiar), one line in permisos.html, its menu button (index.html, EN_PRUEBA) and acceso.js in the page.
const INC_EN_PRUEBA = new Set(["simulacion", "aguas", "nino", "machin", "sismos", "ubicar", "pronosticos", "calor", "vivo", "ortofotos", "lluvia", "situacion", "datos", "taller", "empleo", "sitreps"]);
const INC_VERSION = 45;   // bump with each change to the incident pages, so phones load the new page instead of a cached copy   // Supabase free plan: 50 MB per file

// Common interface (both stores):
//   remote, ready(), user(), handle(), setHandle(name), signIn(email, pw), signOut(), onAuth(fn), sendAlert({title, body, url, tag}), smsInfo(), sendSms({texto, prueba}), smsStatus(jobId)
//   list(), get(id), save(inc, add, drop), remove(id)
//   media(incId) -> [{id,name,type,url,updId}]
//   updates(incId) -> oldest first; allUpdates() -> every update, newest first
//   addUpdate(incId, {texto, estado, afectados}, files) ; removeUpdate(upd)
//   cambiarSituaciones(incId, fn) : fn(list) -> new list, applied to the newest copy of the event (datos.situaciones)
//   onChange(fn)
// "add" items are {id,name,type,blob}; "drop" is a list of media ids.
// one emoji per afectación (counts from "afectados", flags from the event); used in the WhatsApp alert, map popup, event page and legend
const INC_AFECT_ICONOS = [
  {k:"fallecidos", e:"⚫", t:"Fallecidos"},   // black = fallecido in triage colours
  {k:"heridos",    e:"🤕", t:"Heridos"},
  {k:"personas",   e:"👥", t:"Personas afectadas"},
  {k:"viviendas",  e:"🏠", t:"Viviendas afectadas"},
  {k:"via",        e:"🛣️", t:"Vías afectadas", ev:true},     // counts kept on the event itself (datos.via / datos.puente)
  {k:"puente",     e:"🌉", t:"Puentes afectados", ev:true},
  {k:"ha",         e:"🔥", t:"Hectáreas quemadas", ev:true, dec:true},   // incendio forestal only
];
// general time of day for an event whose exact time is not known (datos.franja); h = the time stored in "fecha" for sorting
const INC_FRANJAS = {manana:{t:"Mañana (AM)", h:"09:00"}, tarde:{t:"Tarde (PM)", h:"15:00"}, noche:{t:"Noche", h:"21:00"}, sd:{t:"Hora sin precisar", h:"12:00"}};
const INC_TIPO_EMOJI = {inundacion:"🌊", avenida:"🌊", deslizamiento:"⛰️", vendaval:"🌪️", incendio:"🔥", incendio_estructural:"🏚️", colapso:"🏚️", volcan:"🌋",
  sismo:"🫨", accidente:"🚗", desaparecido:"🔎", conflicto:"⚠️", otro:"❗"};
// situations that result from one emergencia (datos.situaciones, situaciones-evento.js): [name, emoji]. Keys already used must stay.
const INC_SITUACIONES = {
  arbol:        ["Árbol caído", "🌳"],
  via:          ["Vía obstruida", "🚧"],
  puente:       ["Puente afectado", "🌉"],
  vivienda:     ["Vivienda afectada", "🏠"],
  colapso:      ["Estructura colapsada", "🏚️"],
  inundacion:   ["Inundación", "🌊"],
  deslizamiento:["Deslizamiento", "⛰️"],
  incendio:     ["Incendio", "🔥"],
  energia:      ["Corte de energía", "⚡"],
  agua:         ["Corte de agua", "🚱"],
  gas:          ["Fuga de gas o sustancia peligrosa", "☣️"],
  heridos:      ["Personas heridas", "🤕"],
  atrapadas:    ["Personas atrapadas o aisladas", "🆘"],
  desaparecidas:["Personas desaparecidas", "🔎"],
  evacuacion:   ["Evacuación", "🚶"],
  albergue:     ["Albergue temporal", "⛺"],
  accidente:    ["Accidente vial", "🚗"],
  otro:         ["Otra situación", "❗"],
};
const INC_SIT_ESTADOS = {pendiente:["Por atender", "#c8102e"], atencion:["En atención", "#b45309"], resuelta:["Atendida", "#4b6b5d"]};
const IncUtil = {
  // the event's situations (datos.situaciones): [{id, tipo, estado, lugar, detalle, punto, creado, registra, cambio}], open ones first
  situaciones: inc => (Array.isArray(inc?.situaciones) ? inc.situaciones : []).filter(s => s && s.id)
    .map(s => ({...s, punto:Array.isArray(s.punto) && s.punto.length === 2 && s.punto.every(Number.isFinite) ? s.punto : null}))
    .sort((a, b) => (a.estado === "resuelta") - (b.estado === "resuelta") || String(a.creado).localeCompare(String(b.creado))),
  // one line of plain text: "🌳 Árbol caído · Vía a Rovira km 4 · Por atender: paso por un carril"
  sitTexto: (s, n = 0) => { const [t, e] = INC_SITUACIONES[s.tipo] || INC_SITUACIONES.otro, d = String(s.detalle || "").replace(/\s+/g, " ").trim();
    return [`${e} ${t}`, s.lugar, (INC_SIT_ESTADOS[s.estado] || INC_SIT_ESTADOS.pendiente)[0]].filter(Boolean).join(" · ") + (d ? ": " + (n && d.length > n ? d.slice(0, n).replace(/\s+\S*$/, "") + "…" : d) : ""); },
  // "Carmen de Apicalá" → "carmen-de-apicala" (addresses of the preview pages, tools/eventos_vista.mjs)
  slug: s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  // emoji for the event type and status (WhatsApp message, ficha)
  tipoEmoji: t => INC_TIPO_EMOJI[t] || "❗",
  estadoEmoji: e => ({activo:"🔴", controlado:"🟠", cerrado:"⚪", atencion:"🟡"})[e] || "🔴",
  // short text of what happened, for the WhatsApp message and its preview: without links, and in pasted radio reports only the account itself
  resumen: (inc, n = 280) => {
    let t = String(inc?.descripcion || ""); const m = /DESARROLLO DE (?:LA )?ATENCI[ÓO]N[^:]*:([\s\S]*)/i.exec(t); if (m && m[1].trim()) t = m[1];
    t = t.replace(/\n\s*(Radio ?Operador|Estado \(Activo)[\s\S]*$/i, "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t; },
  // date of the event, day before month: "07/12/2026 14:30", or "07/12/2026 · Tarde (PM)" when only the part of the day is known.
  // fecha is "YYYY-MM-DDTHH:MM" in Colombia time; anio:false leaves out the year
  fechaEv: (inc, anio = true) => { const f = String(inc?.fecha || ""); if (!f) return "";
    const [y, m, d] = f.slice(0, 10).split("-"), fr = INC_FRANJAS[inc.franja];
    return `${d}/${m}${anio ? "/" + y : ""}` + (fr ? " · " + fr.t : f.length > 10 ? " " + f.slice(11, 16) : ""); },
  // any ISO time as dd/mm/aaaa hh:mm (Colombia)
  dma: iso => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return String(iso);
    return d.toLocaleString("es-CO", {timeZone:"America/Bogota", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false}).replace(",", ""); },
  // news links attached to the event (datos.noticias): only http(s) addresses
  noticias: inc => (Array.isArray(inc?.noticias) ? inc.noticias : []).filter(u => /^https?:\/\/\S+$/i.test(u)),
  // short label for a news link: the site name
  sitio: u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } },
  uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
  // how an author shows on updates: their handle, or for older entries the part of the e-mail before "@"
  autor: a => String(a || "").split("@")[0],
  // who registered an event: the public copy in datos, else (signed-in readers) the autor column
  registra: inc => inc.registra || (inc.autor ? String(inc.autor).split("@")[0] : ""),
  // the event's afectaciones with their emoji: [{e, t, n}] (n = count, null for yes/no flags)
  afectIconos: inc => INC_AFECT_ICONOS.flatMap(x => { const n = x.dec ? +inc?.[x.k] || 0 : x.ev ? IncUtil.cuenta(inc?.[x.k]) : +inc?.afectados?.[x.k] || 0;
    return n > 0 ? [{e:x.e, t:x.t, n}] : []; }),
  // vías / puentes afectados: a number since 2026-11-30 (earlier events stored true = 1)
  cuenta: v => v === true ? 1 : +v > 0 ? Math.round(+v) : 0,
  // as text lines: "⚫ Fallecidos: 2", "🌉 Puentes afectados: 1"
  afectLineas: inc => IncUtil.afectIconos(inc).map(a => `${a.e} ${a.t}${a.n != null ? ": " + a.n.toLocaleString("es-CO") : ""}`),
  // road / bridge impact flags of an event, as labels
  impacto: inc => { const v = IncUtil.cuenta(inc?.via), p = IncUtil.cuenta(inc?.puente);
    return [v && `${v} ${v === 1 ? "vía afectada" : "vías afectadas"}`, p && `${p} ${p === 1 ? "puente afectado" : "puentes afectados"}`].filter(Boolean); },
  // "Respuesta Cruz Roja: Sí — …" line, or "" when not answered
  respCR: inc => inc?.respcr === "si" ? "Respuesta Cruz Roja: Sí" + (inc.respcrdesc ? " — " + inc.respcrdesc : "") : inc?.respcr === "no" ? "Respuesta Cruz Roja: No" : "",
  esc: s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])),
  // escaped text with its web addresses as links
  conEnlaces: s => String(s ?? "").split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/i).map((x, i) => i % 2
    ? `<a href="${IncUtil.esc(x)}" target="_blank" rel="noopener">${IncUtil.esc(x.length > 60 ? IncUtil.sitio(x) + "/…" : x)}</a>` : IncUtil.esc(x)).join(""),
  // "hace 5 min", "hace 3 h", else a Colombian date and time
  ago: iso => { if (!iso) return ""; const d = new Date(iso), s = (Date.now() - d) / 1000;
    if (s < 60) return "hace un momento"; if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
    return d.toLocaleString("es-CO", {timeZone:"America/Bogota", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"}); },
  // time of an update: "10:24" today, "ayer 18:05", else "21 nov 10:24" (Colombia time)
  hora: iso => { if (!iso) return ""; const tz = {timeZone:"America/Bogota"}, d = new Date(iso);
    const day = x => x.toLocaleDateString("en-CA", tz), hm = d.toLocaleTimeString("es-CO", {...tz, hour:"2-digit", minute:"2-digit", hour12:false});
    if (day(d) === day(new Date())) return hm;
    if (day(d) === day(new Date(Date.now() - 864e5))) return "ayer " + hm;
    return d.toLocaleDateString("es-CO", {...tz, day:"numeric", month:"short"}).replace(".", "") + " " + hm; },
  // photo → JPEG at most 1600 px wide/high; videos, GIFs and small images are left as they are
  shrink: async blob => {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(blob.type || "") || blob.size < 500e3) return blob;
    try {
      const bmp = await createImageBitmap(blob, {imageOrientation:"from-image"});
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      const out = await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
      return out && out.size < blob.size ? out : blob;
    } catch { return blob; }
  },
  when: iso => iso ? new Date(iso).toLocaleString("es-CO", {timeZone:"America/Bogota", day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit"}) : "",
  // counts with clear labels: "5 fallecidos · 2 heridos · 30 personas afectadas · 3 viviendas afectadas"
  afect: a => INC_AFECT_KEYS.filter(k => a?.[k] != null).map(k => {
    const n = a[k], w = n === 1 ? k.slice(0, -1) : k;
    return `${n} ${w}${/^(personas|viviendas)$/.test(k) ? (n === 1 ? " afectada" : " afectadas") : ""}`; }).join(" · "),
};

function incLocalStore(){
  const DB = "sat-tolima", V = 2;
  let dbp = null;
  const open = () => dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, V);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains("inc")) d.createObjectStore("inc", {keyPath:"id"});
      if (!d.objectStoreNames.contains("media")) d.createObjectStore("media", {keyPath:"id"}).createIndex("inc", "incId");
      if (!d.objectStoreNames.contains("upd")) d.createObjectStore("upd", {keyPath:"id"}).createIndex("inc", "incId");
    };
    // another tab still running an older copy of the page can block the upgrade forever: give up after 4 s
    const tm = setTimeout(() => { dbp = null; rej(new Error("Cierre las otras pestañas del tablero o del formulario y recargue.")); }, 4000);
    r.onblocked = () => {};
    r.onsuccess = () => { clearTimeout(tm); const d = r.result; d.onversionchange = () => { d.close(); dbp = null; }; res(d); };
    r.onerror = () => { clearTimeout(tm); dbp = null; rej(r.error); };
  });
  const tx = async (stores, mode, fn) => { const d = await open();
    return new Promise((res, rej) => { const t = d.transaction(stores, mode); let out;
      Promise.resolve(fn(t)).then(v => out = v);
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const chan = "BroadcastChannel" in self ? new BroadcastChannel("sat-tolima-inc") : null;
  const ping = () => { chan?.postMessage("changed"); try { localStorage.setItem("sat-tolima-inc", String(Date.now())); } catch {} };
  const urls = new Map();   // media id -> object URL, reused so re-renders don't leak
  const toUrl = m => { if (!urls.has(m.id)) urls.set(m.id, URL.createObjectURL(m.blob));
    return {id:m.id, name:m.name, type:m.type, updId:m.updId || null, url:urls.get(m.id), blob:m.blob}; };
  const S = {
    remote:false,
    ready: async () => null, user: () => null, esAdmin: async () => true, esJack: async () => false, puede: async p => !INC_EN_PRUEBA.has(p), voluntario: async () => null, entrarVoluntario: () => {}, salirVoluntario: () => {}, handle: () => null, setHandle: async () => {}, onAuth: () => {}, signIn: async () => {}, signOut: async () => {},
    sendAlert: async () => { throw new Error("Las alertas necesitan la conexión a Supabase"); },
    smsInfo: async () => { throw new Error("Los SMS necesitan la conexión a Supabase"); }, sendSms: async () => {}, smsStatus: async () => {},
    list: () => tx(["inc"], "readonly", t => req(t.objectStore("inc").getAll()))
      .then(a => a.sort((x, y) => (y.fecha || "").localeCompare(x.fecha || ""))),
    get: id => tx(["inc"], "readonly", t => req(t.objectStore("inc").get(id))),
    save: async (inc, add = [], drop = []) => {
      inc.actualizado = new Date().toISOString(); inc.creado ??= inc.actualizado;
      const ya = await S.get(inc.id); if (ya) inc.situaciones = ya.situaciones || [];   // changed only by cambiarSituaciones
      await tx(["inc", "media"], "readwrite", t => {
        const m = t.objectStore("media");
        for (const f of add) m.put({...f, incId:inc.id});
        for (const id of drop) m.delete(id);
        t.objectStore("inc").put(inc);
      });
      ping(); return inc;
    },
    remove: async id => {
      const [mk, uk] = await tx(["media", "upd"], "readonly", t => Promise.all([
        req(t.objectStore("media").index("inc").getAllKeys(id)), req(t.objectStore("upd").index("inc").getAllKeys(id))]));
      await tx(["inc", "media", "upd"], "readwrite", t => { t.objectStore("inc").delete(id);
        for (const k of mk) t.objectStore("media").delete(k); for (const k of uk) t.objectStore("upd").delete(k); });
      ping();
    },
    cambiarSituaciones: async (incId, fn) => {
      const inc = await S.get(incId); if (!inc) throw new Error("El evento ya no existe.");
      inc.situaciones = fn(inc.situaciones || []); inc.actualizado = new Date().toISOString();
      await tx(["inc"], "readwrite", t => { t.objectStore("inc").put(inc); }); ping();
    },
    media: incId => tx(["media"], "readonly", t => req(t.objectStore("media").index("inc").getAll(incId))).then(a => a.map(toUrl)),
    mediaFor: async ids => Object.fromEntries(await Promise.all(ids.map(async id => [id, await S.media(id)]))),
    updates: incId => tx(["upd"], "readonly", t => req(t.objectStore("upd").index("inc").getAll(incId)))
      .then(a => a.sort((x, y) => x.creado.localeCompare(y.creado))),
    allUpdates: () => tx(["upd"], "readonly", t => req(t.objectStore("upd").getAll()))
      .then(a => a.sort((x, y) => y.creado.localeCompare(x.creado))),
    addUpdate: async (incId, u, files = []) => {
      const inc = await S.get(incId); if (!inc) throw new Error("El evento ya no existe.");
      const upd = {id:IncUtil.uid(), incId, creado:new Date().toISOString(), autor:null,
        texto:u.texto || "", estado:u.estado || null, afectados:u.afectados || null};
      if (upd.estado) inc.estado = upd.estado;
      if (upd.afectados) inc.afectados = {...inc.afectados, ...upd.afectados};
      inc.actualizado = upd.creado;
      await tx(["inc", "media", "upd"], "readwrite", t => {
        t.objectStore("upd").put(upd); t.objectStore("inc").put(inc);
        for (const f of files) t.objectStore("media").put({...f, incId, updId:upd.id});
      });
      ping(); return upd;
    },
    removeUpdate: async upd => {
      const mk = (await S.media(upd.incId)).filter(m => m.updId === upd.id).map(m => m.id);
      await tx(["upd", "media"], "readwrite", t => { t.objectStore("upd").delete(upd.id); for (const k of mk) t.objectStore("media").delete(k); });
      ping();
    },
    onChange: fn => { chan?.addEventListener("message", fn);
      addEventListener("storage", e => { if (e.key === "sat-tolima-inc") fn(); }); },
  };
  return S;
}

// A password-reset or invitation e-mail link that lands on any other page (Supabase sends it to the Site URL,
// i.e. the map) goes on to clave.html, which signs in from it and asks for the new password.
const INC_LINK_A_CLAVE = !/\/clave\.html$/.test(location.pathname) &&
  /[#&?](type=(recovery|invite)|error_code=|token_hash=)/.test(location.search + "#" + location.hash.slice(1));
if (INC_LINK_A_CLAVE) location.replace(new URL("clave.html", location.href).pathname + location.search + location.hash);

// volunteer signed in with their number on this phone (the long random key that reportar_entrar gave it)
const INC_VOL_KEY = "satTolima.reportar";
const incTokenVol = () => { try { return JSON.parse(localStorage.getItem(INC_VOL_KEY))?.t || null; } catch { return null; } };

function incSupabaseStore(cfg){
  const neutro = typeof SinLogos !== "undefined" && SinLogos.on;   // the link without logos is always read as a visitor, also on a team member's device
  const sb = supabase.createClient(cfg.url, cfg.key, {auth:{persistSession:!neutro, autoRefreshToken:!neutro, storageKey:neutro ? "sat-neutro" : "sat-tolima-auth",
    detectSessionInUrl:!INC_LINK_A_CLAVE,
    // supabase-js serialises auth calls across tabs with a browser lock; with the dashboard and the form open
    // at once that lock can stall every request for several seconds. A no-op lock avoids it.
    lock:async (name, timeout, fn) => fn()}});
  const BUCKET = "incidentes";
  let session = null, authFns = [], changeFns = [], channel = null;
  const fire = () => changeFns.forEach(f => { try { f(); } catch {} });
  const listen = () => {
    if (channel || !session) return;
    channel = sb.channel("incidentes-cambios");
    for (const table of ["incidentes", "actualizaciones", "medios"])
      channel.on("postgres_changes", {event:"*", schema:"public", table}, fire);
    channel.subscribe();
  };
  const ready = (async () => { const {data} = await sb.auth.getSession(); session = data.session; listen(); return session; })();
  sb.auth.onAuthStateChange((ev, s) => {
    const was = !!session; session = s;
    if (s) listen(); else if (channel) { sb.removeChannel(channel); channel = null; }
    if (was !== !!s) authFns.forEach(f => f(s));
  });
  const signedCache = {}; let adminOf = {}, jackOf = {}, paginaOf = {}, misDe = {}, volDe = {};
  // signed out = public read-only view: only these columns are readable (no team e-mails), no photos
  const PUB = {incidentes:"id,datos,estado,afectados,fecha,creado,actualizado", actualizaciones:"id,incidente_id,creado,texto,estado,afectados"};
  const cols = t => session ? "*" : PUB[t];
  const ok = ({data, error}) => { if (error) throw new Error(error.message || String(error)); return data; };
  // the handle each team member picks ("Mi nombre") is kept in their account's metadata and written as the author
  const handle = () => { const m = session?.user?.user_metadata || {}; return (m.handle || m.display_name || m.full_name || m.name || "").trim() || null; };
  const who = () => session ? handle() || session.user.email : null;
  const safe = n => (n || "archivo").normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80);
  const fromRow = r => ({...r.datos, id:r.id, estado:r.estado ?? r.datos.estado, afectados:r.afectados ?? r.datos.afectados,
    creado:r.creado, actualizado:r.actualizado, autor:r.autor});
  const upload = async (incId, files, updId = null) => {
    const rows = [];
    // photos are shrunk first (a phone photo of 4 MB becomes ~300 KB), then everything uploads in parallel
    await Promise.all(files.map(async f => {
      const blob = await IncUtil.shrink(f.blob), type = blob === f.blob ? f.type : "image/jpeg";
      const name = blob === f.blob ? f.name : f.name.replace(/\.[^.]*$/, "") + ".jpg";
      const ruta = `${incId}/${f.id}-${safe(name)}`;
      ok(await sb.storage.from(BUCKET).upload(ruta, blob, {contentType:type || "application/octet-stream", upsert:true}));
      rows.push({id:f.id, incidente_id:incId, actualizacion_id:updId, ruta, nombre:name, tipo:type});
    }));
    if (rows.length) ok(await sb.from("medios").insert(rows));
  };
  const dropMedia = async rows => {
    if (!rows.length) return;
    ok(await sb.storage.from(BUCKET).remove(rows.map(r => r.ruta)));
    ok(await sb.from("medios").delete().in("id", rows.map(r => r.id)));
  };
  const fn = async (name, body) => {
    const {data, error} = await sb.functions.invoke(name, {body});
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
    return data;
  };
  const S = {
    remote:true, client:sb,   // client: used by ubicaciones.js (live positions)
    ready: () => ready, user: () => session?.user?.email || null, handle,
    // set the handle, then relabel this person's earlier events and updates (saved under their e-mail or old handle)
    setHandle: async name => {
      name = String(name || "").trim().slice(0, 40); if (!name || !session) return;
      const old = [session.user.email, handle()].filter(Boolean);
      session = {...session, user:ok(await sb.auth.updateUser({data:{handle:name}})).user};
      await Promise.all(["incidentes", "actualizaciones"].map(t => sb.from(t).update({autor:name}).in("autor", old).then(ok)));
    },
    onAuth: fn => authFns.push(fn),
    signIn: async (email, password) => { session = ok(await sb.auth.signInWithPassword({email, password})).session; listen(); authFns.forEach(f => f(session)); },
    signOut: async () => { await sb.auth.signOut(); },
    // push alert to every subscribed phone (Edge Function supabase/functions/enviar-alerta); signed-in only
    sendAlert: async ({title, body, url, tag}) => fn("enviar-alerta", {title, body, url, tag}),
    // SMS through Inalambria (Edge Function supabase/functions/enviar-sms): info -> {inscritos, saldo}; send to all or one test number
    smsInfo: () => fn("enviar-sms", {accion:"info"}),
    sendSms: ({texto, prueba}) => fn("enviar-sms", {accion:"enviar", texto, prueba}),
    smsStatus: jobId => fn("enviar-sms", {accion:"estado", jobId}),
    // alert history for administrators (supabase/historial-alertas.sql): push alerts (manual and rain) and SMS sends, newest first
    alertHistory: async (limit = 200) => {
      const [a, m] = await Promise.all([
        sb.from("alertas_enviadas").select("creado,tipo,titulo,texto,autor,enviadas,errores").order("creado", {ascending:false}).limit(limit),
        sb.from("sms_envios").select("creado,texto,autor,destinatarios,prueba,respuesta").order("creado", {ascending:false}).limit(limit)]);
      const rows = [...ok(a).map(r => ({...r, canal:"push"})),
        ...ok(m).map(r => ({creado:r.creado, canal:"sms", tipo:r.prueba ? "prueba" : "manual", titulo:null, texto:r.texto, autor:r.autor,
          enviadas:r.respuesta?.error ? 0 : r.destinatarios, errores:r.respuesta?.error ? 1 : 0, error:r.respuesta?.error}))];
      return rows.sort((x, y) => x.creado < y.creado ? 1 : -1).slice(0, limit);
    },
    // practice events (datos.practica) are for the team only: the database hides them from the public (supabase/practica.sql),
    // and the public view drops them here too
    list: async () => ok(await sb.from("incidentes").select(cols("incidentes")).order("fecha", {ascending:false})).map(fromRow).filter(i => session || !i.practica),
    get: async id => { const r = ok(await sb.from("incidentes").select(cols("incidentes")).eq("id", id).maybeSingle()); const i = r ? fromRow(r) : null; return i && (session || !i.practica) ? i : null; },
    // administrators (public.admins, see ubicaciones.sql) may create practice events
    esAdmin: async () => { if (!session) return false; const u = session.user.id;
      if (!adminOf.p || adminOf.u !== u) adminOf = {u, p:sb.rpc("es_admin").then(({data, error}) => !error && !!data, () => false)};
      return adminOf.p; },
    // the main administrator only (Jack): public.permisos_admin via puede_permisos() (supabase/permisos.sql). Used for things
    // still in trial that only he sees, e.g. the orthophotos (Jack 2026-12-13); docenciatolima@ and other admins do not.
    esJack: async () => { if (!session) return false; const u = session.user.id;
      if (!jackOf.p || jackOf.u !== u) jackOf = {u, p:sb.rpc("puede_permisos").then(({data, error}) => !error && data === true, () => false)};
      return jackOf.p; },
    // 🔑 Permisos per page: "mapas" (Mapa para compartir + Mapas guardados), "vehiculos" (🚑 Vehículos), "historial"
    // (🕘 Historial de alertas): public.acceso_paginas via puede_pagina() (supabase/permisos.sql). Until that SQL is run,
    // the old rule: mapas/vehículos for the whole team, historial for administrators. The database checks again.
    // Pages in trial (INC_EN_PRUEBA): the main administrator always; others with the switch on.
    // One query brings them all (mis_permisos); what follows it is for a database without the newest permisos.sql: nobody loses a page meanwhile.
    // A volunteer signed in with their number (reportar.html, no account) has the pages given to that volunteer (voluntario_paginas).
    puede: async p => (await S.puedeCuenta(p)) || !!(await S.voluntario())?.paginas.includes(p),
    voluntario: async () => { const t = neutro ? null : incTokenVol(); if (!t) return null;
      if (volDe.t !== t) volDe = {t, p:sb.rpc("voluntario_paginas", {t}).then(({data, error}) => error ? null : data, () => null)};
      return volDe.p; },
    entrarVoluntario: r => { try { localStorage.setItem(INC_VOL_KEY, JSON.stringify(r)); } catch {} volDe = {}; authFns.forEach(f => f(session)); },
    salirVoluntario: () => { const t = incTokenVol(); if (t) sb.rpc("reportar_salir", {t}).then(() => {}, () => {}); try { localStorage.removeItem(INC_VOL_KEY); } catch {} volDe = {}; authFns.forEach(f => f(session)); },
    puedeCuenta: async p => { if (!session) return false; const u = session.user.id, k = u + "|" + p;
      if (misDe.u !== u) misDe = {u, p:sb.rpc("mis_permisos").then(({data, error}) => error ? null : data, () => null)};
      const mis = await misDe.p; if (mis) return mis.paginas.includes(p);
      if (["emergencias", "alertas", "reportar", "internas"].includes(p)) return true;
      if (p === "planificacion" || p === "incendios") return S.esAdmin();
      if (INC_EN_PRUEBA.has(p)) return paginaOf[k] ??= S.esJack().then(j => j || sb.rpc("puede_pagina", {p}).then(({data, error}) => !error && data === true, () => false));
      paginaOf[k] ??= sb.rpc("puede_pagina", {p}).then(({data, error}) => error ? (p === "historial" ? S.esAdmin() : true) : data === true, () => false);
      return paginaOf[k]; },
    save: async (inc, add = [], drop = []) => {
      const {id, estado, afectados, fecha, creado, actualizado, autor, ...datos} = inc;
      const isNew = !creado;
      // the page may hold an older copy of the situations: the server's are kept (they change only through cambiarSituaciones)
      if (!isNew) { const r = ok(await sb.from("incidentes").select("datos").eq("id", id).maybeSingle()); if (r) datos.situaciones = r.datos?.situaciones || []; }
      const row = {id, estado, afectados, fecha, datos:{...datos, fecha}, actualizado:new Date().toISOString()};
      // the creator's name also goes in datos ("registra"), which the public page can read (the autor column stays private)
      if (isNew) { row.autor = who(); row.datos.registra = IncUtil.autor(who()) || null; }
      // the row comes back with its server dates, so no second read is needed
      const saved = ok(await sb.from("incidentes").upsert(row).select().single());   // must exist before its photos
      await Promise.all([drop.length ? sb.from("medios").select("id,ruta").in("id", drop).then(ok).then(dropMedia) : null, upload(id, add)]);
      return {...inc, ...fromRow(saved)};
    },
    // written only if nobody changed the event since it was read; otherwise it is read again, so two people adding at once keep both
    cambiarSituaciones: async (incId, fn) => {
      for (let k = 0; k < 5; k++) {
        const r = ok(await sb.from("incidentes").select("datos,actualizado").eq("id", incId).maybeSingle());
        if (!r) throw new Error("El evento ya no existe.");
        const hecho = ok(await sb.from("incidentes").update({datos:{...r.datos, situaciones:fn(r.datos?.situaciones || [])}, actualizado:new Date().toISOString()})
          .eq("id", incId).eq("actualizado", r.actualizado).select("id"));
        if (hecho.length) return;
      }
      throw new Error("El evento cambió mientras se guardaba; intente de nuevo.");
    },
    remove: async id => {
      await dropMedia(ok(await sb.from("medios").select("id,ruta").eq("incidente_id", id)));
      ok(await sb.from("incidentes").delete().eq("id", id));   // updates go with it (on delete cascade)
    },
    media: async incId => (await S.mediaFor([incId]))[incId] || [],
    // media of several events in two requests; signed links are reused for 5 hours instead of asked for again
    mediaFor: async ids => {
      if (!ids.length) return {};
      // signed out: only videos are public (supabase/videos-publicos.sql); photos stay with the team
      let rows;
      if (session) rows = ok(await sb.from("medios").select("*").in("incidente_id", ids).order("creado"));
      else try { rows = ok(await sb.from("medios").select("id,incidente_id,actualizacion_id,ruta,nombre,tipo,creado").in("incidente_id", ids).like("tipo", "video/%").order("creado")); }
        catch { return {}; }   // the public-video grant has not been applied
      if (!rows.length) return {};
      const need = rows.map(r => r.ruta).filter(p => !(signedCache[p]?.until > Date.now()));
      if (need.length) for (const x of await sb.storage.from(BUCKET).createSignedUrls(need, 6 * 3600).then(ok).catch(e => { if (session) throw e; return []; }))
        if (x.signedUrl) signedCache[x.path] = {url:x.signedUrl, until:Date.now() + 5 * 3600e3};
      const out = {};
      for (const r of rows) (out[r.incidente_id] ??= []).push({id:r.id, name:r.nombre, type:r.tipo || "", updId:r.actualizacion_id, url:signedCache[r.ruta]?.url, ruta:r.ruta});
      return out;
    },
    updates: async incId => ok(await sb.from("actualizaciones").select(cols("actualizaciones")).eq("incidente_id", incId).order("creado"))
      .map(r => ({...r, incId:r.incidente_id})),
    allUpdates: async () => ok(await sb.from("actualizaciones").select(cols("actualizaciones")).order("creado", {ascending:false}).limit(500))
      .map(r => ({...r, incId:r.incidente_id})),
    addUpdate: async (incId, u, files = []) => {
      const upd = {id:IncUtil.uid(), incidente_id:incId, autor:who(), texto:u.texto || "", estado:u.estado || null, afectados:u.afectados || null};
      const patch = {actualizado:new Date().toISOString()};
      if (upd.estado) patch.estado = upd.estado;
      if (upd.afectados) { const cur = await S.get(incId); patch.afectados = {...cur?.afectados, ...upd.afectados}; }
      ok(await sb.from("actualizaciones").insert(upd));   // first, so the photos below can point to it
      await Promise.all([sb.from("incidentes").update(patch).eq("id", incId).then(ok), upload(incId, files, upd.id)]);
      return upd;
    },
    removeUpdate: async upd => {
      await dropMedia(ok(await sb.from("medios").select("id,ruta").eq("actualizacion_id", upd.id)));
      ok(await sb.from("actualizaciones").delete().eq("id", upd.id));
    },
    onChange: fn => changeFns.push(fn),
  };
  // the public view has no live channel; it checks for news every minute instead
  setInterval(() => { if (!session && document.visibilityState === "visible") fire(); }, 60e3);
  return S;
}

const IncStore = INC_CONFIG.url && INC_CONFIG.key && self.supabase ? incSupabaseStore(INC_CONFIG) : incLocalStore();
IncStore.uid = IncUtil.uid;

// Sign-in box drawn into `el`; calls done() once signed in. Accounts are created by the
// administrator in Supabase (Authentication > Users), so there is no sign-up here.
function incLoginBox(el, done, intro = "Inicie sesión para ver y registrar eventos."){
  el.innerHTML = `<form class="inclogin" style="display:grid;gap:8px;max-width:360px">
    <div class="sub">${IncUtil.esc(intro)}</div>
    <input type="email" name="email" autocomplete="username" placeholder="Correo" required style="font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)">
    <input type="password" name="pw" autocomplete="current-password" placeholder="Contraseña" required style="font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn red redbtn" type="submit">Entrar</button><span class="msg" role="status" style="font-size:13px"></span></div>
    <a href="clave.html" style="font-size:13px;color:var(--muted)">¿Olvidó su contraseña?</a>
  </form>`;
  const fm = el.querySelector("form"), msg = fm.querySelector(".msg");
  fm.onsubmit = async e => { e.preventDefault(); msg.textContent = "Entrando…"; msg.style.color = "";
    try { await IncStore.signIn(fm.email.value.trim(), fm.pw.value); done?.(); }
    catch (err) { msg.textContent = /invalid/i.test(err.message) ? "Correo o contraseña incorrectos." : "No se pudo entrar: " + err.message; msg.style.color = "var(--bad, #b83a3a)"; } };
}

// Volunteers without an account: name from the list + volunteer number (the same sign-in as 📍 Reportar, supabase/reportar.sql)
function incVoluntarioBox(el, done){
  const est = "font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);min-width:0;width:100%;box-sizing:border-box";
  el.innerHTML = `<details class="incvol" style="max-width:360px;margin-top:10px"><summary style="cursor:pointer;font-weight:600;padding:6px 0">Soy voluntario: entrar con mi número</summary>
    <form style="display:grid;gap:8px;margin-top:6px"><input type="search" name="busca" autocomplete="off" spellcheck="false" maxlength="60" placeholder="Su nombre (3 letras o más)" aria-label="Su nombre" style="${est}">
    <div data-n role="group" aria-label="Nombres encontrados" style="display:grid;gap:6px"></div>
    <input name="numero" inputmode="numeric" autocomplete="off" maxlength="20" placeholder="Número de voluntario" aria-label="Número de voluntario" hidden style="${est}">
    <div><button class="btn red redbtn" type="submit" hidden>Entrar</button> <span class="msg" role="status" style="font-size:13px"></span></div></form></details>`;
  const fm = el.querySelector("form"), lista = el.querySelector("[data-n]"), msg = el.querySelector(".msg"), env = el.querySelector("[type=submit]"); let quien = null, n = 0, t = 0;
  const di = (x, mal) => { msg.textContent = x; msg.style.color = mal ? "var(--bad, #b83a3a)" : ""; };
  const elige = p => { quien = p; fm.numero.hidden = env.hidden = !p; lista.replaceChildren(); di(""); if (p) { fm.busca.value = p.nombre; fm.numero.focus(); } };
  fm.busca.oninput = () => { clearTimeout(t); const k = ++n, q = fm.busca.value.trim(); elige(null); if (q.length < 3) return;
    t = setTimeout(async () => { const {data, error} = await IncStore.client.rpc("reportar_nombres", {p_texto:q}); if (k !== n) return;
      if (error) return di("No se pudo consultar la lista. Revise la conexión.", true);
      lista.replaceChildren(...data.map(p => { const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = p.nombre; b.onclick = () => elige(p); return b; }));
      if (!data.length) di("No aparece ese nombre. Intente con otro apellido o consulte a su coordinador."); }, 300); };
  fm.onsubmit = async e => { e.preventDefault(); if (!quien || !fm.numero.value.trim()) return; env.disabled = true; di("Entrando…");
    const {data, error} = await IncStore.client.rpc("reportar_entrar", {p_persona:quien.id, p_numero:fm.numero.value}); env.disabled = false;
    if (error || data?.error) return di(data?.error || "No se pudo entrar. Revise la conexión.", true);
    IncStore.entrarVoluntario(data); done?.(); };
}
// Gate of a page with its own switch: account or volunteer number. true = may open; otherwise "el" says why and offers both sign-ins.
async function incPuerta(el, pagina, nombre){
  await IncStore.ready().catch(() => {});
  if (await IncStore.puede(pagina).catch(() => false)) return true;
  const u = IncStore.user(), v = await IncStore.voluntario(), esc = IncUtil.esc; el.replaceChildren();
  const a = document.createElement("div"), b = document.createElement("div"); el.append(a, b);
  const conNumero = INC_EN_PRUEBA.has(pagina) && !["sitreps", "empleo"].includes(pagina);   // those two hold private data: account only
  if (u) a.innerHTML = `<p>${esc(nombre)}: su cuenta (${esc(u)}) no tiene acceso. El administrador principal lo asigna en 🔑 Permisos.</p>`;
  else incLoginBox(a, () => location.reload(), nombre + ": " + (v && conNumero ? `${v.nombre}, su número de voluntario no tiene acceso a esta página. El administrador principal lo asigna en 🔑 Permisos. También puede iniciar sesión con una cuenta.` : "inicie sesión con una cuenta que tenga el permiso."));
  if (v) { b.innerHTML = `<button type="button" class="btn" style="margin-top:10px">Salir (${esc(v.nombre)})</button>`; b.firstChild.onclick = () => { IncStore.salirVoluntario(); location.reload(); }; }
  else if (conNumero) incVoluntarioBox(b, () => location.reload());
  return false;
}

// "Mi nombre": asks for the handle shown on this person's updates instead of their e-mail, then calls done()
async function incAskHandle(done){
  const name = prompt("¿Con qué nombre quiere aparecer en los eventos y actualizaciones? (por ejemplo: Jack - Cruz Roja Ibagué)", IncStore.handle() || "");
  if (name === null || !name.trim()) return;
  try { await IncStore.setHandle(name); done?.(); }
  catch (err) { alert("No se pudo guardar el nombre: " + err.message); }
}
