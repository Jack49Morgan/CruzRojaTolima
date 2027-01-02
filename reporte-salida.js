// Reporte de Salida a Misión (formato GR-DSN-FO(003), Cruz Roja Colombiana) for the Calendario.
// ReporteSalida.abrir({actividad, guardar(rep), enviar({pdf, nombre, asunto, texto}), correo})
// opens a guided form (sections, autofill from the activity, remembered coordinator and people),
// and builds a PDF laid out like the paper form (html2canvas + jsPDF, loaded only when needed).
"use strict";
(() => {
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const PERFIL = "sat-reporte-perfil", GENTE = "sat-reporte-personas";
const leer = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const fmtF = s => { if (!s) return ""; const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; };
const fmtH = t => { if (!t) return ""; let [h, m] = t.split(":").map(Number); const ap = h < 12 ? "am" : "pm"; h = h % 12 || 12; return `${h}:${String(m).padStart(2, "0")} ${ap}`; };
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const fechaTexto = s => { if (!s) return ""; const [y, m, d] = s.split("-").map(Number); return `${d} de ${MESES[m - 1]} ${y}`; };
const horas = (f1, h1, f2, h2) => { if (!f1 || !h1 || !f2 || !h2) return ""; const ms = new Date(`${f2}T${h2}`) - new Date(`${f1}T${h1}`); return ms > 0 ? `${Math.round(ms / 36e5)} horas` : ""; };

let lib = null;
const cargarLib = () => lib ||= Promise.all(["vendor/html2canvas-1.4.1/html2canvas.min.js", "vendor/jspdf-2.5.1/jspdf.umd.min.js"].map(src => new Promise((ok, mal) => {
  const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src)); document.head.appendChild(s); })));

// ---------- default report from the activity ----------
// the municipio goes in its own box: "Vereda La Cima, Ibagué" -> lugar "Vereda La Cima", municipio "Ibagué"
const MUNIS = ["Alpujarra", "Alvarado", "Ambalema", "Anzoátegui", "Armero", "Ataco", "Cajamarca", "Carmen de Apicalá", "Casabianca", "Chaparral", "Coello", "Coyaima", "Cunday", "Dolores", "Espinal", "Falan", "Flandes", "Fresno", "Guamo", "Guayabal", "Herveo", "Honda", "Ibagué", "Icononzo", "Lérida", "Líbano", "Mariquita", "Melgar", "Murillo", "Natagaima", "Ortega", "Palocabildo", "Piedras", "Planadas", "Prado", "Purificación", "Rioblanco", "Roncesvalles", "Rovira", "Saldaña", "San Antonio", "San Luis", "Santa Isabel", "Suárez", "Valle de San Juan", "Venadillo", "Villahermosa", "Villarrica"];
const sinTilde = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function lugarMuni(l){
  l = (l || "").trim(); const n = sinTilde(l);
  // a whole comma part that is a municipio wins, the last one first ("Estadio Manuel Murillo Toro, Ibagué" is Ibagué, not Murillo)
  const partes = l.split(/\s*[,;]\s*/).reverse().map(sinTilde);
  const m = partes.map(p => MUNIS.find(x => sinTilde(x) === p.replace(/^(municipio de|mpio\.?)\s+/, ""))).find(Boolean)
    || MUNIS.filter(x => new RegExp(`(^|[^a-z])${sinTilde(x)}([^a-z]|$)`).test(n)).sort((a, b) => b.length - a.length)[0];
  if (!m) return {lugar:l, municipio:""};
  const resto = l.split(/\s*[,;-]\s*/).filter(p => sinTilde(p) !== sinTilde(m)).join(", ");
  return {lugar:resto, municipio:m === "Armero" || m === "Guayabal" ? "Armero (Guayabal)" : m};
}
// "Yo (Mi perfil) soy el coordinador y firmo": on = the profile person; off = the activity's Coordinador
function ponerCoordinador(yo){
  const p = {...(leer(PERFIL) || {}), ...Object.fromEntries(Object.entries(ctx.perfil || {}).filter(([, v]) => v))};
  const lista = ctx.personas || [], gente = leer(GENTE) || {};
  const rc = (ctx.actividad.roles || []).find(r => /^coordinador/i.test(r.rol || "") && r.nombre);
  let c;
  if (yo) c = {nombre:p.nombre || "", rh:p.rh || "", tel:p.tel || "", cel:p.cel || "", radio:p.radio || "", carne:p.carne || "", doctipo:p.doctipo || "C.C.", docnum:p.docnum || ""};
  else { const n = rc?.nombre || "", q = lista.find(x => sinTilde(x.nombre) === sinTilde(n)) || {}, g = gente[n] || {};
    c = {nombre:n, rh:q.rh || g.rh || "", tel:"", cel:q.cel || "", radio:"", carne:q.carne || g.carne || "", doctipo:q.doctipo || "C.C.", docnum:q.docnum || g.doc || ""}; }
  R.yoCoord = yo; R.coord = c;
  // the coordinator heads the Personal Cruz Roja list; when it is not me, my own row (added by default) goes away unless I am assigned
  const asignado = n => (ctx.actividad.roles || []).some(r => r.nombre && sinTilde(r.nombre) === sinTilde(n));
  let l = R.personal.filter(x => x.nombre && sinTilde(x.nombre) !== sinTilde(c.nombre));
  if (!yo && p.nombre) l = l.filter(x => sinTilde(x.nombre) !== sinTilde(p.nombre) || asignado(p.nombre));
  if (c.nombre) l.unshift({nombre:c.nombre, doc:c.docnum, carne:c.carne, rh:c.rh});
  R.personal = l.length ? l : [{nombre:"", doc:"", carne:"", rh:""}];
  // the name at the foot of the PDF always comes from a Mi perfil: mine when I coordinate, else the coordinator signs from their own account
  if (yo) firmante(); else { R.firma = ""; R.firmaPor = ""; R.firmaNombre = c.nombre || ""; R.firmaCargo = CARGO; }
}
// signer = the signed-in person's 👤 Mi perfil (nombre + cargo, and the signature image when "Firmar" is pressed)
const CARGO = "Cruz Roja Colombiana Seccional Tolima";
const miNombre = () => (ctx.perfil?.nombre || "").trim();
function firmante(conFirma){
  R.firmaNombre = miNombre(); R.firmaCargo = (ctx.perfil?.cargo || "").trim() || CARGO;
  if (conFirma) { R.firma = ctx.perfil?.firma || ""; R.firmaPor = ctx.correo || miNombre(); }
}
function nuevo(a, perfil){
  const p = {...(leer(PERFIL) || {}), ...Object.fromEntries(Object.entries(perfil || {}).filter(([, v]) => v))};
  const gente = leer(GENTE) || {};
  const nombres = (a.roles || []).filter(r => !r.veh && r.nombre).sort((x, y) => (/^coordinador/i.test(y.rol || "") ? 1 : 0) - (/^coordinador/i.test(x.rol || "") ? 1 : 0)).map(r => r.nombre);
  const vehs = (a.roles || []).filter(r => r.veh).map(r => r.nombre);
  const movil = (String(vehs[0] || "").match(/\d+/) || [""])[0];
  const lista = ctx?.personas || [];
  const deLista = n => lista.find(x => (x.nombre || "").trim().toLowerCase() === n.trim().toLowerCase());
  const personal = [p.nombre, ...nombres].filter((n, i, l) => n && l.indexOf(n) === i).map(n => { const q = deLista(n) || {};
    return {nombre:n, doc:gente[n]?.doc || q.docnum || (n === p.nombre ? p.docnum : "") || "", carne:gente[n]?.carne || q.carne || (n === p.nombre ? p.carne : "") || "", rh:gente[n]?.rh || q.rh || (n === p.nombre ? p.rh : "") || ""}; });
  const veh = vehs[0] || "";
  return {
    seccional:p.seccional || "CRUZ ROJA COLOMBIANA SECCIONAL TOLIMA",
    coord:{nombre:p.nombre || "", rh:p.rh || "", tel:p.tel || "", cel:p.cel || "", radio:p.radio || "", carne:p.carne || "", doctipo:p.doctipo || "C.C.", docnum:p.docnum || ""},
    lugarfecha:`Ibagué, ${fechaTexto(new Date().toISOString().slice(0, 10))}`,
    programa:"", acciones:a.titulo || "", fsal:a.fecha || "", fret:a.fecha_regreso || a.fecha || "",
    com:{hf:false, vhf:false, celular:true, satelital:false, fijo:false},
    destino:"", origen:"Ibagué", intermedios:a.descripcion || "",
    ...lugarMuni(a.lugar), correg:"", depto:"Tolima", zona:"urbano", veredas:"", barrios:"",
    t:{...clase(veh, vehs[1]), externo:"", estatal:"", comercial:"", seccional:"", proyecto:"", particular:"", cicr:"",
       movil, vehiculo:veh, placa:placaDe(a, veh), vehiculo2:vehs[1] || "", placa2:placaDe(a, vehs[1]), movil2:num(vehs[1]), tprop:"X", gases:"X", seguros:"X", emblema:"si",
       amovil:"", motores:"", atprop:"", autcap:"", aseguros:"", aemblema:"",
       aerotipo:"", empresa:"", particularA:"", estatalA:"", helicoptero:"", avion:"", aeremblema:"",
       sal:fmtH(a.hora_salida), sallleg:"", ret:fmtH(a.hora_regreso), retlleg:"", horas:"",
       asal:"", alleg:"", aret:"", arlleg:"", ahoras:"", vsal:"", vlleg:"", vret:"", vrlleg:"", vhoras:"", vuelo1:"", vuelo2:""},
    npers:"", directivo:"", empleado:"", voluntario:"",
    alojamiento:"", telefonos:"",
    personal:personal.length ? personal : [{nombre:"", doc:"", carne:"", rh:""}],
    oficio:"", externos:[],
    firma:"", firmaPor:"", firmaNombre:p.nombre || "", firmaCargo:p.cargo || CARGO, vobo:"",
  };
}

// all our vehicles are passenger vehicles except the ambulance, and all use the emblem
const PLACAS = "sat-rs-placas";
// one or two vehicles: "pasajeros" if any is not the ambulance, "ambulancia" if one is
function clase(v, v2){ const l = [v, v2].filter(Boolean), amb = x => /ambulan/i.test(x); return {pasajeros:l.some(x => !amb(x)) ? "X" : "", carga:"", ambulancia:l.some(amb) ? "X" : ""}; }
const num = v => (String(v || "").match(/\d+/) || [""])[0];
const placaDe = (a, v) => v ? (a.roles || []).find(r => r.veh && r.nombre === v)?.placa || ctx?.placas?.[v] || (leer(PLACAS) || {})[v] || "" : "";
// PDF boxes: "42 / 20" when there are two vehicles
const dos = (x, y) => [x, y].filter(Boolean).join(" / ");

// ---------- guided form ----------
const SECC = [["coord", "👤 Coordinador"], ["mision", "🎯 Misión"], ["ruta", "🗺️ Ruta"], ["lugar", "📍 Lugar"], ["trans", "🚑 Transporte"],
  ["pers", "👥 Personal"], ["firma", "✍️ Firma y envío"]];
let dlg, R, ctx;

function css(){
  if (document.getElementById("rs-css")) return;
  const s = document.createElement("style"); s.id = "rs-css";
  s.textContent = `
#rsdlg{width:min(860px,100vw);max-width:100vw;height:min(100dvh,1000px);max-height:100dvh;padding:0;border-radius:14px}
#rsdlg .rs{display:flex;flex-direction:column;height:100%}
#rsdlg .rsh{display:flex;align-items:center;gap:8px;padding:10px 14px;background:var(--red);color:#fff;flex:none}
#rsdlg .rsh h2{flex:1;margin:0;font-size:16px}
#rsdlg .rsh .btn{background:rgba(255,255,255,.15);border-color:rgba(255,255,255,.55);color:#fff}
#rsdlg nav{display:flex;gap:4px;overflow-x:auto;padding:8px 10px;border-bottom:1px solid var(--line);flex:none;-webkit-overflow-scrolling:touch}
#rsdlg nav button{font:inherit;font-size:13px;white-space:nowrap;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:99px;padding:5px 10px;cursor:pointer}
#rsdlg nav button.on{background:var(--navy);border-color:var(--navy);color:#fff}
#rsdlg .rsb{flex:1;overflow:auto;padding:14px;-webkit-overflow-scrolling:touch}
#rsdlg section h3{margin:0 0 10px;font-size:15px;color:var(--red)}
#rsdlg .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px 10px;margin-bottom:10px}
#rsdlg .g.w{grid-template-columns:1fr}
#rsdlg .chk{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
#rsdlg .chk label{display:flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:99px;padding:4px 10px;font-size:13.5px;cursor:pointer}
#rsdlg .chk input{width:auto}
#rsdlg .sub{font-size:12.5px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.03em;margin:12px 0 6px}
#rsdlg .prow{display:grid;grid-template-columns:2fr 1.2fr 1.2fr .6fr auto;gap:6px;margin-bottom:6px}
@media (max-width:560px){ #rsdlg .prow{grid-template-columns:1fr 1fr} #rsdlg .prow>:first-child{grid-column:1/-1} }
#rsdlg .rsf{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;padding:10px 14px;border-top:1px solid var(--line);flex:none}
#rsdlg .rsf .l{margin-right:auto}
#rsdlg .firmab{display:flex;gap:12px;align-items:center;flex-wrap:wrap;border:1px solid var(--line);border-radius:10px;padding:10px;background:#fff;color:#111}
#rsdlg .firmab img,#rsdlg .firmab .sinf{width:180px;height:60px;object-fit:contain;border-bottom:1px solid #999}
#rsdlg .firmab .sinf{display:flex;align-items:flex-end;justify-content:center;color:#999;font-size:12px}
#rsdlg .firmab .pre{white-space:pre-wrap;font-size:13px}
#rsdlg .msg{font-size:13.5px;padding:0 14px 8px;color:var(--muted)}
#rsdlg .msg.bad{color:#b83a3a}
#rsdlg .hint{font-size:12.5px;color:var(--muted);margin:-4px 0 10px}
`;
  document.head.appendChild(s);
}

const inp = (k, label, o = {}) => `<label class="f"><span>${label}</span>${o.area ? `<textarea data-k="${k}" rows="${o.rows || 4}">${esc(get(k))}</textarea>`
  : `<input data-k="${k}" ${o.type ? `type="${o.type}"` : ""} ${o.list ? `list="${o.list}"` : ""} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""} value="${esc(get(k))}">`}</label>`;
const sel = (k, label, ops) => `<label class="f"><span>${label}</span><select data-k="${k}">${ops.map(([v, t]) => `<option value="${esc(v)}" ${get(k) === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const chk = (k, label) => `<label><input type="checkbox" data-k="${k}" ${get(k) ? "checked" : ""}>${label}</label>`;
function get(k){ return k.split(".").reduce((o, x) => o?.[x], R) ?? ""; }
function set(k, v){ const p = k.split("."), last = p.pop(); let o = R; for (const x of p) o = o[x] ||= {}; o[last] = v; }

function html(){
  const gente = leer(GENTE) || {};
  const t = "t.";
  return `
<datalist id="rs-gente">${Object.keys(gente).map(n => `<option value="${esc(n)}">`).join("")}</datalist>
<section data-s="coord"><h3>👤 Coordinador de la misión</h3>
  <div class="chk"><label><input type="checkbox" data-yo ${R.yoCoord !== false ? "checked" : ""}>Yo (👤 Mi perfil) soy el coordinador y firmo el reporte</label></div>
  <p class="hint">${R.yoCoord !== false ? "Sus datos se toman de Mi perfil; usted aparece en primer lugar en el personal y como firmante." : "Se usa el Coordinador asignado en la actividad. Esa persona aparece en primer lugar en el personal y firma."}</p>
  <div class="g">${inp("seccional", "Seccional / Sede")}${inp("coord.nombre", "Nombre del coordinador")}${inp("coord.rh", "RH", {ph:"A+"})}
  ${inp("coord.tel", "Teléfono oficina", {type:"tel"})}${inp("coord.cel", "Celular", {type:"tel"})}${inp("coord.radio", "Indicativo radio")}
  ${inp("coord.carne", "No. carné Cruz Roja")}${sel("coord.doctipo", "Tipo de documento", [["C.C.", "C.C."], ["C.E.", "C.E."], ["Pasaporte", "Pasaporte"]])}${inp("coord.docnum", "No. de documento")}
  ${inp("lugarfecha", "Lugar y fecha del reporte")}</div></section>
<section data-s="mision"><h3>🎯 Datos de la misión</h3>
  <div class="g w">${inp("programa", "Emergencia, programa o proyecto", {ph:"Ej. CONVENIO 9937 UNGRD-CRC-CRST"})}${inp("acciones", "Actividades o acciones a realizar")}</div>
  <div class="g">${inp("fsal", "Fecha de salida", {type:"date"})}${inp("fret", "Fecha de retorno", {type:"date"})}</div>
  <div class="sub">Sistemas de comunicación</div>
  <div class="chk">${chk("com.hf", "HF")}${chk("com.vhf", "VHF")}${chk("com.celular", "Celular")}${chk("com.satelital", "Satelital")}${chk("com.fijo", "Fijo")}</div></section>
<section data-s="ruta"><h3>🗺️ Ruta</h3>
  <div class="g">${inp("origen", "Origen")}${inp("destino", "Destino final")}</div>
  <div class="g w">${inp("intermedios", "Destinos intermedios (un día por línea)", {area:1, rows:7})}</div>
  <button class="btn sm" type="button" data-dias>📅 Agregar una línea por cada día de la misión</button></section>
<section data-s="lugar"><h3>📍 Lugar de actividades</h3>
  <div class="g">${inp("lugar", "Lugar de actividades")}${inp("correg", "Corregimiento")}${inp("municipio", "Municipio")}${inp("depto", "Departamento")}</div>
  ${sel("zona", "Zona", [["urbano", "Casco urbano"], ["rural", "Zona rural"]])}
  <div class="g">${inp("veredas", "Veredas")}${inp("barrios", "Barrios o sectores")}</div></section>
<section data-s="trans"><h3>🚑 Vehículo</h3>
  <p class="hint">Todos los vehículos son de pasajeros (la ambulancia, como ambulancia) y usan el emblema; estos datos se marcan automáticamente en el PDF.</p>
  <datalist id="rs-vehs">${[...new Set([R.t.vehiculo, R.t.vehiculo2, ...((ctx.actividad.roles || []).filter(r => r.veh).map(r => r.nombre))].filter(Boolean))].map(v => `<option value="${esc(v)}">`).join("")}</datalist>
  <div class="g">${inp(t + "vehiculo", "Vehículo 1", {list:"rs-vehs"})}${inp(t + "placa", "Placa 1")}${inp(t + "vehiculo2", "Vehículo 2 (opcional)", {list:"rs-vehs"})}${inp(t + "placa2", "Placa 2")}</div>
  <div class="g">${inp(t + "sal", "Hora de salida", {ph:"11:00 am"})}${inp(t + "sallleg", "Hora de llegada", {ph:"3:00 pm"})}
  ${inp(t + "ret", "Hora de retorno", {ph:"1:00 pm"})}${inp(t + "retlleg", "Llegada del retorno", {ph:"5:00 pm"})}${inp(t + "horas", "No. horas", {ph:"auto"})}</div></section>
<section data-s="pers"><h3>👥 Personal participante</h3>
  <div class="g">${inp("alojamiento", "Lugar donde se alojarán", {area:1, rows:3})}${inp("telefonos", "Teléfonos", {area:1, rows:3})}</div>
  <div class="sub">Personal Cruz Roja</div>
  <p class="hint">El coordinador y las personas asignadas a la salida ya están incluidos. Agregue otras personas de la lista de voluntarios y funcionarios; el documento, el carné y el RH se completan automáticamente.</p>
  <div id="rs-pers"></div>
  <div class="g"><label class="f"><span>＋ Agregar de la lista</span><select id="rs-addlista"><option value="">Elegir voluntario o funcionario…</option>${(ctx.personas || []).filter(x => x.activo !== false).sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "")).map(x => `<option value="${esc(x.nombre)}">${x.tipo === "funcionario" ? "🧑‍💼" : "⛑️"} ${esc(x.nombre)}</option>`).join("")}</select></label></div>
  <button class="btn sm" type="button" data-add="personal">＋ Persona (escribir)</button>
  <div class="sub">Personal externo previamente autorizado (externos)</div>
  <div class="g">${inp("oficio", "Según oficio No.")}</div>
  <div id="rs-ext"></div><button class="btn sm" type="button" data-add="externos">＋ Persona externa</button></section>
<section data-s="firma"><h3>✍️ Firma</h3>${firmaHtml()}
  <div class="g">${inp("vobo", "Vo. Bo. (nombre, opcional)")}</div></section>`;
}

// the signer's name and cargo are not typed: they come from 👤 Mi perfil (Jack 2026-12-14)
function firmaHtml(){
  const yo = miNombre(), firmado = !!R.firma, mio = firmado && R.firmaPor && R.firmaPor === (ctx.correo || yo);
  const otro = R.yoCoord === false && R.coord?.nombre && sinTilde(R.coord.nombre) !== sinTilde(yo);
  return `<div class="firmab">${firmado ? `<img src="${R.firma}" alt="Firma">` : `<div class="sinf">Sin firmar</div>`}
    <div><b>${esc(R.firmaNombre || "—")}</b><div class="pre">${esc(R.firmaCargo || "")}</div>
    <div class="hint">${firmado ? `Firmado${mio ? " por usted" : ""} con 👤 Mi perfil.` : otro ? `Debe firmar ${esc(R.coord.nombre)} desde su propia cuenta: al abrir este reporte y pulsar «Firmar», su nombre, cargo y firma se toman de su 👤 Mi perfil. Si firma usted, aparecerá su nombre.` : "El nombre y el cargo se toman de su 👤 Mi perfil."}</div></div></div>
  ${yo ? "" : `<p class="hint" style="color:#b00">Para firmar, escriba su nombre en 👤 Mi perfil.</p>`}
  ${yo && !ctx.perfil?.firma ? `<p class="hint">Guarde su firma en 👤 Mi perfil y aquí bastará con pulsar «Firmar».</p>` : ""}
  <div style="margin-top:6px">${yo && ctx.perfil?.firma && !mio ? `<button class="btn sm red" type="button" data-firmar>✍️ Firmar${otro ? " yo (con mi perfil)" : ""}</button> ` : ""}${firmado ? `<button class="btn sm" type="button" data-borrarfirma>Quitar firma</button>` : ""}</div>`;
}

function filas(){
  const pr = (k, i, p, ext) => `<div class="prow" data-row="${k}:${i}">
    <input data-p="nombre" placeholder="Nombre completo" ${ext ? "" : `list="rs-gente"`} value="${esc(p.nombre)}">
    <input data-p="doc" placeholder="Documento" value="${esc(p.doc)}">
    <input data-p="${ext ? "entidad" : "carne"}" placeholder="${ext ? "Entidad / institución" : "N° carné CR"}" value="${esc(ext ? p.entidad : p.carne)}">
    <input data-p="rh" placeholder="RH" value="${esc(p.rh)}">
    <button class="btn sm" type="button" data-del="${k}:${i}" aria-label="Quitar">✕</button></div>`;
  dlg.querySelector("#rs-pers").innerHTML = R.personal.map((p, i) => pr("personal", i, p)).join("");
  dlg.querySelector("#rs-ext").innerHTML = R.externos.map((p, i) => pr("externos", i, p, true)).join("");
}

function firmaPad(){
  const box = dlg.querySelector('[data-s="firma"]'), pinta = () => { box.innerHTML = `<h3>✍️ Firma</h3>${firmaHtml()}<div class="g">${inp("vobo", "Vo. Bo. (nombre, opcional)")}</div>`; firmaPad(); };
  const fb = box.querySelector("[data-firmar]");
  if (fb) fb.onclick = () => {
    firmante(true); pinta(); msg("✅ Firmado con su 👤 Mi perfil."); };
  const bb = box.querySelector("[data-borrarfirma]");
  if (bb) bb.onclick = () => { R.firma = ""; R.firmaPor = ""; pinta(); };
}

function msg(t, bad){ const m = dlg.querySelector(".msg"); m.textContent = t || ""; m.classList.toggle("bad", !!bad); }

function recordar(){
  // only my own data goes back to this device's copy of Mi perfil (never another coordinator's, never the cargo: that is edited in Mi perfil)
  if (R.yoCoord !== false) escribir(PERFIL, {...(leer(PERFIL) || {}), ...R.coord, seccional:R.seccional});
  const g = leer(GENTE) || {};
  for (const p of R.personal) if (p.nombre?.trim()) g[p.nombre.trim()] = {doc:p.doc, carne:p.carne, rh:p.rh};
  escribir(GENTE, g);
  if (R.t?.vehiculo && R.t.placa) escribir(PLACAS, {...(leer(PLACAS) || {}), [R.t.vehiculo]:R.t.placa});
  if (R.t?.vehiculo2 && R.t.placa2) escribir(PLACAS, {...(leer(PLACAS) || {}), [R.t.vehiculo2]:R.t.placa2});
}

function abrir(o){
  css(); ctx = o;
  R = structuredClone(o.actividad.reporte || nuevo(o.actividad, o.perfil));
  R.personal ||= []; R.externos ||= []; R.t ||= {}; R.com ||= {}; R.coord ||= {};
  if (R.t.vehiculo && !R.t.placa) R.t.placa = o.placas?.[R.t.vehiculo] || "";   // placa from the vehicle's profile (🚑 Vehículos > Ficha)
  // a saved report keeps its own data; only empty coordinator fields are taken from the profile
  if (o.actividad.reporte && o.perfil) { const n = nuevo(o.actividad, o.perfil).coord; for (const k in n) if (!R.coord[k] && n[k]) R.coord[k] = n[k]; }
  // the signer's name and cargo follow their 👤 Mi perfil: my signature is refreshed from my profile; unsigned, it shows me when I coordinate
  if (o.actividad.reporte && miNombre()) {
    if (R.firma && R.firmaPor && R.firmaPor === (o.correo || miNombre())) firmante(true);
    else if (!R.firma && R.yoCoord !== false) firmante();
  }
  dlg?.remove();
  dlg = document.createElement("dialog"); dlg.id = "rsdlg";
  dlg.innerHTML = `<div class="rs"><div class="rsh"><h2>📝 Reporte de salida a misión</h2><button class="btn sm" type="button" data-cerrar>✕ Cerrar</button></div>
    <nav>${SECC.map(([k, t], i) => `<button type="button" data-ir="${k}" class="${i ? "" : "on"}">${t}</button>`).join("")}</nav>
    <div class="rsb">${html()}</div><div class="msg"></div>
    <div class="rsf"><button class="btn sm l" type="button" data-pdf>👁️ Ver PDF</button>
      <button class="btn sm" type="button" data-share>📤 Compartir PDF</button>
      <button class="btn red" type="button" data-guardar>💾 Guardar</button></div></div>`;
  document.body.appendChild(dlg);
  if (!o.actividad.reporte) ponerCoordinador(true), dlg.querySelector(".rsb").innerHTML = html();
  filas(); firmaPad();
  const body = dlg.querySelector(".rsb");
  dlg.addEventListener("change", e => { if (!("yo" in e.target.dataset)) return;
    ponerCoordinador(e.target.checked); body.innerHTML = html(); filas(); firmaPad(); msg(e.target.checked ? "✅ Usted es el coordinador." : "Coordinador: el asignado en la actividad."); });
  dlg.addEventListener("input", e => {
    const k = e.target.dataset.k;
    if (k) { set(k, e.target.type === "checkbox" ? e.target.checked : e.target.value);
      if (k === "coord.nombre" && R.yoCoord === false && !R.firma) { R.firmaNombre = e.target.value.trim(); const b = dlg.querySelector(".firmab b"); if (b) b.textContent = R.firmaNombre || "—"; }
      return; }
    const row = e.target.closest("[data-row]"); if (!row) return;
    const [lst, i] = row.dataset.row.split(":"), p = R[lst][+i]; p[e.target.dataset.p] = e.target.value;
    if (lst === "personal" && e.target.dataset.p === "nombre") { const g = (leer(GENTE) || {})[e.target.value.trim()];
      if (g) { Object.assign(p, g); row.querySelector('[data-p="doc"]').value = g.doc || ""; row.querySelector('[data-p="carne"]').value = g.carne || ""; row.querySelector('[data-p="rh"]').value = g.rh || ""; } }
  });
  dlg.addEventListener("change", e => {
    if (e.target.id === "rs-addlista") { const n = e.target.value; e.target.value = ""; if (!n || R.personal.some(p => p.nombre === n)) return;
      const q = (ctx.personas || []).find(x => x.nombre === n) || {}, g = (leer(GENTE) || {})[n] || {};
      R.personal = R.personal.filter(p => p.nombre || p.doc);
      R.personal.push({nombre:n, doc:q.docnum || g.doc || "", carne:q.carne || g.carne || "", rh:q.rh || g.rh || ""}); filas(); return; }
    if (e.target.dataset.k) set(e.target.dataset.k, e.target.type === "checkbox" ? e.target.checked : e.target.value);
    if (e.target.dataset.k === "t.vehiculo" || e.target.dataset.k === "t.vehiculo2") { const dosV = e.target.dataset.k === "t.vehiculo2", v = e.target.value, kp = dosV ? "placa2" : "placa";
      Object.assign(R.t, clase(R.t.vehiculo, R.t.vehiculo2), dosV ? {movil2:num(v)} : {movil:num(v)});
      const pl = placaDe(ctx.actividad, v); if (pl && !R.t[kp]) { R.t[kp] = pl; dlg.querySelector(`[data-k="t.${kp}"]`).value = pl; } }
  });
  dlg.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if ("cerrar" in b.dataset) dlg.close();
    else if (b.dataset.ir) body.querySelector(`[data-s="${b.dataset.ir}"]`).scrollIntoView({behavior:"smooth", block:"start"});
    else if (b.dataset.add) { R[b.dataset.add].push({nombre:"", doc:"", carne:"", entidad:"", rh:""}); filas(); }
    else if (b.dataset.del) { const [l, i] = b.dataset.del.split(":"); R[l].splice(+i, 1); filas(); }
    else if ("dias" in b.dataset) {
      if (!R.fsal || !R.fret) return msg("Indique primero las fechas de salida y retorno.", true);
      const DS = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"], out = [];
      for (let d = new Date(R.fsal + "T12:00"); d <= new Date(R.fret + "T12:00") && out.length < 31; d.setDate(d.getDate() + 1))
        out.push(`${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getFullYear()).slice(2)} ${DS[d.getDay()]}: `);
      R.intermedios = (R.intermedios ? R.intermedios.trim() + "\n" : "") + out.join("\n");
      body.querySelector('[data-k="intermedios"]').value = R.intermedios;
    }
    else if ("guardar" in b.dataset) await guardar(b);
    else if ("pdf" in b.dataset) await conPdf(b, async (blob) => { const u = URL.createObjectURL(blob); open(u, "_blank") || (location.href = u); });
    else if ("share" in b.dataset) await conPdf(b, async (blob, nombre) => {
      const f = new File([blob], nombre, {type:"application/pdf"});
      if (navigator.canShare?.({files:[f]})) { try { await navigator.share({files:[f], title:nombre}); } catch {} }
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; a.click(); } });
    else if ("mail" in b.dataset) await conPdf(b, async (blob, nombre) => {
      await guardar(null);
      const pdf = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
      const a = ctx.actividad;
      const res = await ctx.enviar({pdf, nombre:nombre.replace(/\.pdf$/, ""), asunto:`Reporte de salida a misión: ${a.titulo} (${fmtF(a.fecha)})`,
        texto:`Reporte de salida a misión (GR-DSN-FO(003))\n${a.titulo}\nSalida: ${fmtF(R.fsal)}  Retorno: ${fmtF(R.fret)}\nCoordinador: ${R.coord.nombre}`});
      msg(`✅ Enviado a ${res?.para || ctx.correo || "su correo"}.`);
    });
  });
  dlg.showModal();
}

async function guardar(b){
  if (b) b.disabled = true;
  try { recordar(); R.guardado = new Date().toISOString(); await ctx.guardar(structuredClone(R)); if (b) msg("✅ Reporte guardado en la actividad."); }
  catch (e) { msg("No se pudo guardar: " + e.message, true); throw e; }
  finally { if (b) b.disabled = false; }
}
async function conPdf(b, fn){
  const t = b.textContent; b.disabled = true; b.textContent = "⏳ " + t.replace(/^\S+\s/, "");
  try { const blob = await pdf(R); await fn(blob, `Reporte de salida ${fmtF(R.fsal).replaceAll("/", "-")} ${ctx.actividad.titulo}`.replace(/[\\/:*?"<>|]/g, "").slice(0, 70) + ".pdf"); }
  catch (e) { msg(e.message, true); }
  finally { b.disabled = false; b.textContent = t; }
}

// ---------- the printed form (one letter page) ----------
const X = v => v ? "X" : "";
const HEAD = `<table class="hd"><tr><td class="lg" rowspan="2"><span class="cruz"></span><span class="crn">Cruz Roja Colombiana</span></td>
  <td class="tt" rowspan="2">SOCIEDAD NACIONAL DE LA CRUZ ROJA<br>COLOMBIANA<br>Reporte de Salida a Misión</td><td class="cd">Código:GR-DSN-FO(003)</td></tr><tr><td class="cd">Versión: 1</td></tr></table>`;
const FORM_CSS = `
.rsp{width:816px;height:1056px;background:#fff;color:#000;font-family:Cambria,"Times New Roman",Georgia,serif;font-size:12.6px;line-height:1.18;padding:38px 46px;box-sizing:border-box;position:relative}
.rsp.uno{height:auto;min-height:1056px}
.rsp table{border-collapse:collapse;width:100%;table-layout:fixed}
.rsp td{border:1px solid #000;padding:1px 4px;vertical-align:top;overflow-wrap:anywhere}
.rsp td.c{text-align:center}
.rsp td.n{border:0}
.rsp .hd td{border:1px solid #000;vertical-align:middle;height:30px}
.rsp .hd .lg{width:228px;padding-left:12px;white-space:nowrap}
.rsp .cruz{display:inline-block;width:22px;height:22px;position:relative;vertical-align:middle;margin-right:10px}
.rsp .cruz:before,.rsp .cruz:after{content:"";position:absolute;background:#e1001a}
.rsp .cruz:before{left:7px;top:0;width:8px;height:22px}.rsp .cruz:after{left:0;top:7px;width:22px;height:8px}
.rsp .crn{font-size:12px;font-weight:600;vertical-align:middle}
.rsp .hd .tt{text-align:center;font-weight:700;font-size:14.5px;line-height:1.25}
.rsp .hd .cd{width:216px;font-weight:700;font-size:15px}
.rsp .sm{font-size:9.5px}
.rsp .b{font-weight:700}
.rsp .blk{background:#000;color:#fff}
.rsp .sec{font-weight:700;padding:4px 0 0 70px}
.rsp .pre{white-space:pre-wrap;text-align:left}
.rsp .sig{display:flex;justify-content:space-between;margin-top:28px;padding:0 20px}
.rsp .sig img{height:46px;vertical-align:bottom}
.rsp .ln{display:inline-block;border-bottom:1px solid #000;width:200px;height:46px;vertical-align:bottom;text-align:center}
`;
function paginas(r){
  const t = r.t || {}, c = r.coord || {}, cm = r.com || {};
  const D = s => esc(s);
  const em = (v, x) => `<td class="c ${v === "si" ? "blk" : ""}">si</td><td class="c ${v === "no" ? "blk" : ""}">no</td>`;
  const hrs = t.horas || horas(r.fsal, h24(t.sal), r.fret, h24(t.retlleg));
  const npers = r.npers || "";
  const pers = r.personal.filter(p => p.nombre || p.doc);
  const ext = r.externos.filter(p => p.nombre || p.doc);
  // boxes are small and grow only when the text needs it (about 16 px per line), so the report fits on one page
  const h = (txt, min) => Math.max(min, String(txt || "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 70)), 0) * 16 + 6);
  const p1 = `<div class="rsp uno">${HEAD}<div style="height:20px"></div>
<table>
<colgroup><col style="width:22%"><col style="width:23%"><col style="width:25%"><col style="width:30%"></colgroup>
<tr><td class="c sm">SECCIONAL/ SEDE NACIONAL<br>/SNP/FICR:</td><td class="c" colspan="2">${D(r.seccional)}</td><td class="c">RH</td></tr>
<tr><td>Nombre coordinador misión:</td><td class="c" colspan="2">${D(c.nombre)}</td><td class="c">${D(c.rh)}</td></tr>
<tr><td class="c">Teléfono oficina</td><td class="c">Celular</td><td class="c">Indicativo Radio</td><td class="c">No. Carné Cruz Roja</td></tr>
<tr><td class="c">${D(c.tel)}</td><td class="c">${D(c.cel)}</td><td class="c">${D(c.radio)}</td><td class="c">${D(c.carne)}</td></tr>
</table>
<table><colgroup><col style="width:6.5%"><col style="width:6.5%"><col style="width:9%"><col style="width:23%"><col style="width:25%"><col style="width:30%"></colgroup>
<tr><td class="c ${c.doctipo === "C.C." ? "blk" : ""}">C.C.</td><td class="c ${c.doctipo === "C.E." ? "blk" : ""}">C.E.</td><td class="c ${c.doctipo === "Pasaporte" ? "blk" : ""}">Pasaporte</td><td class="c">${D(c.docnum)}</td><td class="c">Lugar y fecha del reporte:</td><td class="c">${D(r.lugarfecha)}</td></tr></table>
<div class="sec">DATOS DE LA MISIÓN</div>
<table><tr><td>Emergencia, Programa o Proyecto: ${D(r.programa)}</td></tr><tr><td>Actividades o Acciones a Realizar: ${D(r.acciones)}</td></tr></table>
<table><colgroup><col style="width:18.5%"><col style="width:18.5%"><col style="width:6%"><col style="width:4%"><col style="width:6%"><col style="width:4%"><col style="width:7.5%"><col style="width:3%"><col style="width:8.5%"><col style="width:4%"><col style="width:8%"><col style="width:12%"></colgroup>
<tr><td class="c">Fecha Salida</td><td class="c">Fecha Retorno</td><td class="c" colspan="10">Sistemas de Comunicación</td></tr>
<tr><td class="c">${fmtF(r.fsal)}</td><td class="c">${fmtF(r.fret)}</td><td class="c">HF</td><td class="c">${X(cm.hf)}</td><td class="c">VHF</td><td class="c">${X(cm.vhf)}</td><td class="c">Celular</td><td class="c">${X(cm.celular)}</td><td class="c">Satelital</td><td class="c">${X(cm.satelital)}</td><td class="c">Fijo</td><td class="c">${X(cm.fijo)}</td></tr>
<tr><td class="c">Destino final</td><td class="c">Origen</td><td class="c" colspan="10">Destinos Intermedios</td></tr>
<tr><td class="c" style="height:${h(r.intermedios, 70)}px">${D(r.destino)}</td><td class="c">${D(r.origen)}</td><td class="pre" colspan="10" style="font-size:13.5px">${D(r.intermedios)}</td></tr></table>
<table><colgroup><col style="width:13%"><col style="width:13%"><col style="width:19%"><col style="width:13.5%"><col style="width:13.5%"><col style="width:28%"></colgroup>
<tr><td class="c" colspan="3">Lugar de Actividades</td><td>Corregimiento</td><td>Municipio</td><td>Departamento</td></tr>
<tr><td class="c" colspan="3">${D(r.lugar)}</td><td class="c">${D(r.correg)}</td><td class="c">${D(r.municipio)}</td><td class="c">${D(r.depto)}</td></tr>
<tr><td>Zona Rural :</td><td class="c">${r.zona === "rural" ? "X" : ""}</td><td>Veredas:</td><td colspan="3">${D(r.veredas)}</td></tr>
<tr><td>Casco Urbano:</td><td class="c">${r.zona === "urbano" ? "X" : ""}</td><td>Barrios o Sectores:</td><td colspan="3">${D(r.barrios)}</td></tr></table>
<table><colgroup><col style="width:13%"><col style="width:13%"><col style="width:9%"><col style="width:6%"><col style="width:4%"><col style="width:9.5%"><col style="width:4%"><col style="width:4%"><col style="width:7%"><col style="width:8%"><col style="width:12%"><col style="width:4%"><col style="width:6.5%"></colgroup>
<tr><td class="c" colspan="2">Tipo de Transporte</td><td class="c" colspan="3">Terrestre</td><td class="c" colspan="3">Acuático</td><td class="c" colspan="5">Aéreo</td></tr>
<tr><td>De Pasajeros:</td><td>${D(t.pasajeros)}</td><td colspan="3">Móvil No. ${D(dos(t.movil || t.vehiculo, t.movil2 || t.vehiculo2))}</td><td colspan="3">Móvil No. ${D(t.amovil)}</td><td>Tipo</td><td class="c" colspan="4">Empresa / Entidad</td></tr>
<tr><td>De Carga:</td><td>${D(t.carga)}</td><td colspan="3">Placa ${D(dos(t.placa, t.placa2))}</td><td colspan="3">No. Motores ${D(t.motores)}</td><td>${D(t.aerotipo)}</td><td colspan="4">${D(t.empresa)}</td></tr>
<tr><td style="vertical-align:middle">Ambulancia</td><td>${D(t.ambulancia)}</td><td>Tarjeta Propiedad</td><td class="c" colspan="2" style="vertical-align:middle">${X(t.tprop)}</td><td>Tarjeta Propiedad</td><td class="c" colspan="2" style="vertical-align:middle">${X(t.atprop)}</td><td class="c" colspan="3" style="vertical-align:middle">Particular</td><td class="c" colspan="2" style="vertical-align:middle">${X(t.particularA)}</td></tr>
<tr><td style="vertical-align:middle">Externo</td><td class="c" style="vertical-align:middle">${D(t.externo)}</td><td style="vertical-align:middle">C. Gases</td><td class="c" colspan="2" style="vertical-align:middle">${X(t.gases)}</td><td>Aut. Capitanía</td><td class="c" colspan="2">${X(t.autcap)}</td><td class="c" colspan="3" style="vertical-align:middle">Estatal</td><td class="c" colspan="2">${X(t.estatalA)}</td></tr>
<tr><td></td><td></td><td>Seguros</td><td class="c" colspan="2">${X(t.seguros)}</td><td>Seguros</td><td class="c" colspan="2">${X(t.aseguros)}</td><td>Helicóptero</td><td class="c">${X(t.helicoptero)}</td><td class="c">Avión</td><td class="c" colspan="2">${X(t.avion)}</td></tr>
<tr><td class="c" style="vertical-align:middle">Estatal</td><td class="c" style="vertical-align:middle">${D(t.estatal)}</td><td>Uso Emblema</td>${em(t.emblema)}<td style="vertical-align:middle">Uso Emblema</td>${em(t.aemblema)}<td class="c" colspan="3" style="vertical-align:middle">Uso Emblema</td><td class="c ${t.aeremblema === "si" ? "blk" : ""}">si</td><td class="c ${t.aeremblema === "no" ? "blk" : ""}">no</td></tr>
</table>
<table><colgroup><col style="width:10%"><col style="width:9%"><col style="width:8.5%"><col style="width:9%"><col style="width:9.5%"><col style="width:9.5%"><col style="width:9.5%"><col style="width:9.5%"><col style="width:7.5%"><col style="width:18%"></colgroup>
<tr><td></td><td></td><td></td><td>Salida</td><td>${D(t.sal)}</td><td>Salida</td><td>${D(t.asal)}</td><td>Salida</td><td>${D(t.vsal)}</td><td rowspan="2">Vuelo No ${D(t.vuelo1)}</td></tr>
<tr><td>Comercial</td><td>Seccional${t.seccional ? " " + D(t.seccional) : ""}</td><td>Proyecto${t.proyecto ? " " + D(t.proyecto) : ""}</td><td>llegada</td><td>${D(t.sallleg)}</td><td>llegada</td><td>${D(t.alleg)}</td><td>llegada</td><td>${D(t.vlleg)}</td></tr>
<tr><td>${D(t.comercial)}</td><td></td><td></td><td>Retorno</td><td>${D(t.ret)}</td><td>Retorno</td><td>${D(t.aret)}</td><td>Retorno</td><td>${D(t.vret)}</td><td rowspan="2">Vuelo No. ${D(t.vuelo2)}</td></tr>
<tr><td>Particular${t.particular ? " " + D(t.particular) : ""}</td><td class="c" colspan="2">CICR${t.cicr ? " " + D(t.cicr) : ""}</td><td>llegada</td><td>${D(t.retlleg)}</td><td>llegada</td><td>${D(t.arlleg)}</td><td>llegada</td><td>${D(t.vrlleg)}</td></tr>
<tr><td></td><td colspan="2"></td><td>No. Horas</td><td>${D(hrs)}</td><td>No. Horas</td><td>${D(t.ahoras)}</td><td>No. Horas</td><td>${D(t.vhoras)}</td><td></td></tr></table>
<table><colgroup><col style="width:44%"><col style="width:6%"><col style="width:10%"><col style="width:4%"><col style="width:10%"><col style="width:5%"><col style="width:14%"><col style="width:7%"></colgroup>
<tr><td>No. Personas que participarán en la misión:</td><td>${D(npers)}</td><td>Directivo</td><td>${D(r.directivo)}</td><td>Empleado</td><td>${D(r.empleado)}</td><td>Voluntario</td><td>${D(r.voluntario)}</td></tr></table>
<table><colgroup><col style="width:47%"><col style="width:53%"></colgroup>
<tr><td class="c">Lugar donde se alojarán</td><td class="c">Teléfonos</td></tr>
<tr><td class="c pre" style="height:${h(r.alojamiento + "\n" + r.telefonos, 40)}px;text-align:center">${D(r.alojamiento)}</td><td class="c pre" style="text-align:center">${D(r.telefonos)}</td></tr></table>
<div class="sec">DATOS DEL PERSONAL PARTICIPANTE</div>
<table><colgroup><col style="width:44.5%"><col style="width:19.5%"><col style="width:30%"><col style="width:6%"></colgroup>
<tr><td class="c" colspan="4">PERSONAL CRUZ ROJA</td></tr>
<tr><td class="c">Nombre completo</td><td class="c">Documento Identidad</td><td class="c">N° Carnet Cruz Roja</td><td class="c">RH</td></tr>
${(pers.length ? pers : [{}]).map(p => `<tr><td class="c">${D(p.nombre)}&nbsp;</td><td class="c">${D(p.doc)}</td><td class="c">${D(p.carne)}</td><td class="c">${D(p.rh)}</td></tr>`).join("")}
<tr><td colspan="3">PERSONAL EXTERNO O AJENO PREVIAMENTE AUTORIZADO SEGUN OFICIO No. ${D(r.oficio)}</td><td></td></tr>
<tr><td class="c">Nombre completo</td><td class="c">Documento Identidad</td><td class="c">Entidad / Institución / Organismo</td><td class="c">RH</td></tr>
${(ext.length ? ext : [{}]).map(p => `<tr><td class="c">${D(p.nombre)}&nbsp;</td><td class="c">${D(p.doc)}</td><td class="c">${D(p.entidad)}</td><td class="c">${D(p.rh)}</td></tr>`).join("")}
</table>
<div class="sig"><div>Firma: <span class="ln">${r.firma ? `<img src="${r.firma}" alt="">` : ""}</span><br>Nombre: ${D(r.firmaNombre)}<div class="pre">${D(r.firmaCargo)}</div></div>
<div>Vo. Bo. <span class="ln" style="font-style:italic;line-height:60px">${D(r.vobo)}</span></div></div></div>`;
  return [p1];
}
function h24(s){ const m = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m/i.exec(s || ""); if (!m) return /^\d{1,2}:\d{2}$/.test(s || "") ? s : ""; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return `${String(h).padStart(2, "0")}:${m[2] || "00"}`; }

async function pdf(r){
  await cargarLib();
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;";
  host.innerHTML = `<style>${FORM_CSS}</style>` + paginas(r).join("");
  document.body.appendChild(host);
  try {
    await Promise.all([...host.querySelectorAll("img")].map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; })));
    const doc = new jspdf.jsPDF({unit:"pt", format:"letter"});
    const pages = host.querySelectorAll(".rsp");
    for (let i = 0; i < pages.length; i++) {
      const cv = await html2canvas(pages[i], {scale:2, backgroundColor:"#fff", logging:false});
      if (i) doc.addPage("letter");
      // one letter page: if the content is taller than the page, shrink it to fit (centred)
      let w = 612, hh = cv.height * 612 / cv.width; if (hh > 792) { w = w * 792 / hh; hh = 792; }
      doc.addImage(cv.toDataURL("image/jpeg", .9), "JPEG", (612 - w) / 2, 0, w, hh);
    }
    return doc.output("blob");
  } finally { host.remove(); }
}

window.ReporteSalida = {abrir, pdf, paginas, FORM_CSS};
})();
