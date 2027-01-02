// Calendario: people database (voluntarios + funcionarios, table public.personas, supabase/calendario-personas.sql),
// the "👥 Personas" manager, hours of service per activity and the monthly Excel workbook.
// Before the SQL is run, people are kept in this browser (localStorage).
// voluntario icon: the custom Cruz Roja one where voluntario-cr.js is loaded (Eventos); ⛑️ elsewhere (Calendario, Jack 2026-12-05)
"use strict";
const CP_VI = n => typeof volIco === "function" ? volIco(0, n) : "⛑️";   // voluntaria icon for female names
const CalPersonas = (() => {
  const LKEY = "sat-personas-local";
  const ROLES = ["Coordinador", "Voluntario", "Aux. de enfermería", "Médico", "Conductor"];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const dm = s => s ? s.split("-").reverse().join("/") : "";   // day first: 04/12/2026
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  let lista = [], modo = null, sb = null, uid = null;
  const local = { all: () => { try { return JSON.parse(localStorage.getItem(LKEY) || "[]"); } catch { return []; } },
                  put: l => { try { localStorage.setItem(LKEY, JSON.stringify(l)); } catch {} } };

  async function cargar(client, userId){
    sb = client; uid = userId || null; modo = "local";
    if (sb && uid) { const r = await sb.from("personas").select("*").order("nombre"); if (!r.error) { modo = "nube"; lista = r.data || []; return lista; } }
    lista = local.all().sort((a, b) => a.nombre.localeCompare(b.nombre)); return lista;
  }
  async function guardar(p){
    p = {...p, nombre:p.nombre.trim(), actualizado:new Date().toISOString()};
    if (!p.id) p.id = crypto.randomUUID();
    if (modo === "nube") { const r = await sb.from("personas").upsert(p).select().single(); if (r.error) throw new Error(r.error.message); p = r.data; }
    else { const l = local.all().filter(x => x.id !== p.id); l.push(p); local.put(l); }
    lista = lista.filter(x => x.id !== p.id).concat(p).sort((a, b) => a.nombre.localeCompare(b.nombre));
    return p;
  }
  async function borrar(p){
    if (modo === "nube") { const r = await sb.from("personas").delete().eq("id", p.id); if (r.error) throw new Error(r.error.message); }
    else local.put(local.all().filter(x => x.id !== p.id));
    lista = lista.filter(x => x.id !== p.id);
  }
  // the signed-in funcionario's own row, kept in step with 👤 Mi perfil
  async function guardarMiFicha(perfil, correo, roles){
    if (!perfil.nombre) return;
    const yo = lista.find(x => x.user_id && x.user_id === uid) || lista.find(x => x.tipo === "funcionario" && norm(x.nombre) === norm(perfil.nombre));
    await guardar({...(yo || {}), nombre:perfil.nombre, tipo:"funcionario", doctipo:perfil.doctipo, docnum:perfil.docnum, rh:perfil.rh, carne:perfil.carne,
      cel:perfil.cel, correo, roles:roles || yo?.roles || [], activo:true, ...(modo === "nube" ? {user_id:uid} : {})});
  }
  const buscar = nombre => lista.find(x => norm(x.nombre) === norm(nombre));
  const activos = tipo => lista.filter(x => x.activo !== false && (!tipo || x.tipo === tipo));
  const datalist = id => `<datalist id="${id}">${activos().map(p => `<option value="${esc(p.nombre)}">${p.tipo === "funcionario" ? "Funcionario" : "Voluntario"}${p.roles?.length ? " · " + esc(p.roles.join(", ")) : ""}</option>`).join("")}</datalist>`;

  // ---------- hours ----------
  // an activity lasts from its start (salida de sede, else hora de inicio) to the hora de regreso on its last day
  function duracion(a){
    const ini = a.hora_salida || a.hora_inicio, fin = a.hora_regreso;
    if (!ini || !fin) return {horas:0, nota:"sin hora de " + (!ini ? "inicio" : "regreso")};
    const t0 = new Date(`${a.fecha}T${ini.slice(0, 5)}`), t1 = new Date(`${a.fecha_regreso || a.fecha}T${fin.slice(0, 5)}`);
    const h = (t1 - t0) / 36e5;
    return h > 0 ? {horas:Math.round(h * 100) / 100, inicio:t0, fin:t1} : {horas:0, nota:"regreso antes del inicio"};
  }
  // finished: after the hora de regreso on its last day (without a regreso time, after the end of that day)
  function terminada(a, ahora = new Date()){
    const dia = a.fecha_regreso && a.fecha_regreso > a.fecha ? a.fecha_regreso : a.fecha;
    return new Date(`${dia}T${(a.hora_regreso || "23:59").slice(0, 5)}`) < ahora;
  }
  // everyone who took part: role slots with a name, assigned voluntarios and funcionarios (all stored in roles)
  function participantes(a){
    const out = [], vistos = new Set();
    for (const r of a.roles || []) {
      if (r.veh || !r.nombre) continue;
      const k = norm(r.nombre); if (vistos.has(k)) continue; vistos.add(k);
      const p = buscar(r.nombre);
      out.push({nombre:r.nombre, rol:r.vol ? "Voluntario" : r.func ? "Funcionario" : r.rol, tipo:p?.tipo || (r.func ? "funcionario" : "voluntario"), persona:p});
    }
    return out;
  }

  // ---------- workbook with several sheets ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files){
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    for (const [name, text] of files) {
      const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      parts.push(h.buffer, nm, data); dir.push(c.buffer, nm); off += 30 + nm.length + data.length;
    }
    const dlen = dir.reduce((s, x) => s + (x.byteLength ?? x.length), 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dlen, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...dir, e.buffer], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  const x = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const col = i => (i >= 26 ? col(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);
  function hoja(rows, widths){
    const sd = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => { const ref = col(j) + (i + 1), st = i ? "" : ` s="1"`;
      return typeof v === "number" ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(v)}</t></is></c>`; }).join("")}</row>`).join("");
    const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${sd}</sheetData><autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/></worksheet>`;
  }
  function libro(sheets){   // [{name, rows, widths}]
    const n = sheets.length, ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    return zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ns} xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${ns}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC8102E"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, hoja(s.rows, s.widths)]),
    ]);
  }
  const f2 = d => d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
  // month = "YYYY-MM"; tipoNombre(a) gives the category label
  function excelMes(acts, mes, tipoNombre){
    const delMes = acts.filter(a => a.fecha.slice(0, 7) === mes).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const det = [["Fecha", "Actividad", "Tipo", "Persona", "Voluntario / Funcionario", "Rol", "Estado", "Inicio", "Fin", "Horas", "Nota"]];
    const vol = new Map(), fun = [["Funcionario", "Fecha", "Actividad", "Tipo", "Rol", "Horas"]];
    for (const a of delMes) {
      // hours only count once the activity has finished (Jack, 2026-12-07)
      const fin = terminada(a), d = fin ? duracion(a) : {horas:0, nota:"sin terminar: aún no se contabilizan horas"};
      for (const p of participantes(a)) {
        det.push([dm(a.fecha), a.titulo, tipoNombre(a), p.nombre, p.tipo === "funcionario" ? "Funcionario" : "Voluntario", p.rol || "", fin ? "✅ Terminada" : "⏳ Pendiente", f2(d.inicio), f2(d.fin), d.horas, d.nota || ""]);
        if (p.tipo === "funcionario") fun.push([p.nombre, dm(a.fecha), a.titulo, tipoNombre(a), p.rol || "", d.horas]);
        else if (fin) { const k = norm(p.nombre), v = vol.get(k) || {nombre:p.nombre, doc:p.persona?.docnum || "", n:0, h:0}; v.n++; v.h += d.horas; vol.set(k, v); }
      }
    }
    const resumen = [["Voluntario", "Documento", "Actividades", "Horas de servicio"],
      ...[...vol.values()].sort((a, b) => b.h - a.h).map(v => [v.nombre, v.doc, v.n, Math.round(v.h * 100) / 100])];
    return libro([{name:"Horas voluntarios", rows:resumen, widths:[34, 16, 12, 18]},
                  {name:"Funcionarios", rows:fun, widths:[30, 12, 40, 22, 22, 10]},
                  {name:"Detalle", rows:det, widths:[12, 40, 22, 30, 20, 22, 14, 17, 17, 8, 30]}]);
  }

  // ---------- "👥 Personas" manager ----------
  let dlg;
  // ---------- search box: same search as the ⛑️ Voluntarios list (accents ignored, name or document), shown under the input ----------
  function buscador(inp, {tipo} = {}){
    css(); inp.removeAttribute("list"); inp.setAttribute("autocomplete", "off");
    const box = document.createElement("div"); box.className = "cpsug"; box.hidden = true;
    inp.insertAdjacentElement("afterend", box); inp.parentElement.classList.add("cpwrap");
    const pintar = () => {
      const q = norm(inp.value);
      const l = lista.filter(p => p.activo !== false && (!tipo || p.tipo === tipo) && (!q || norm(p.nombre).includes(q) || String(p.docnum || "").includes(q) || norm(p.carne).includes(q)))
        .sort((a, b) => (norm(a.nombre).startsWith(q) ? 0 : 1) - (norm(b.nombre).startsWith(q) ? 0 : 1) || a.nombre.localeCompare(b.nombre)).slice(0, 8);
      box.innerHTML = l.map(p => `<button type="button" data-n="${esc(p.nombre)}">${p.tipo === "funcionario" ? "🧑‍💼" : CP_VI(p.nombre)} ${esc(p.nombre)}${p.carne ? `<small> · N° ${p.tipo === "funcionario" ? "carné" : "voluntario"} ${esc(p.carne)}</small>` : ""}</button>`).join("")
        || (q ? `<div class="cpnone">No está en la lista de voluntarios</div>` : "");
      box.hidden = !box.innerHTML || document.activeElement !== inp || l.some(p => norm(p.nombre) === q);
    };
    inp.addEventListener("input", pintar); inp.addEventListener("focus", pintar);
    inp.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 150));
    box.addEventListener("pointerdown", e => e.preventDefault());   // keep focus so the tap lands
    box.addEventListener("click", e => { const b = e.target.closest("[data-n]"); if (!b) return;
      inp.value = b.dataset.n; box.hidden = true; inp.dispatchEvent(new Event("input", {bubbles:true})); box.hidden = true; inp.blur(); });
    return inp;
  }

  function css(){
    if (document.getElementById("cp-css")) return;
    const s = document.createElement("style"); s.id = "cp-css";
    s.textContent = `.cpwrap{position:relative}.cpsug{position:relative;z-index:5;background:#eef1f6;border:2px solid #0b2a5b;border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,.25);max-height:300px;overflow:auto;margin-top:2px}
.cpsug button{display:block;width:100%;text-align:left;border:0;background:none;padding:11px 12px;font:inherit;font-weight:600;color:#0b1f3a;cursor:pointer;border-bottom:1px solid #c9d1de}.cpsug button:last-child{border-bottom:0}.cpsug button:hover,.cpsug button:focus{background:#0b2a5b;color:#fff}
.cpsug small{opacity:.75;font-weight:400}.cpnone{padding:10px 12px;font-size:13px;color:#0b1f3a}
#cpdlg{width:min(760px,calc(100vw - 16px))}#cpdlg .cpb{padding:14px;display:flex;flex-direction:column;gap:10px}
#cpdlg .cph{display:flex;gap:6px;flex-wrap:wrap;align-items:center}#cpdlg .cph h2{flex:1;margin:0;font-size:17px}
#cpdlg .cpl{max-height:46vh;overflow:auto;border:1px solid var(--line);border-radius:10px}
#cpdlg .cpr{display:flex;gap:8px;align-items:center;padding:8px 10px;border-top:1px solid var(--line)}#cpdlg .cpr:first-child{border-top:0}
#cpdlg .cpr .n{flex:1;min-width:0}#cpdlg .cpr .n b{display:block}#cpdlg .cpr .n span{font-size:12.5px;color:var(--muted)}
#cpdlg .chk{display:flex;flex-wrap:wrap;gap:6px}#cpdlg .chk label{display:flex;gap:5px;align-items:center;border:1px solid var(--line);border-radius:99px;padding:4px 10px;font-size:13.5px}
#cpdlg .chk input{width:auto}#cpdlg .pill{font-size:11.5px;border-radius:99px;padding:1px 7px;border:1px solid var(--line)}`;
    document.head.appendChild(s);
  }
  function rolesChk(sel){ return `<div class="chk">${ROLES.map(r => `<label><input type="checkbox" value="${esc(r)}" ${sel?.includes(r) ? "checked" : ""}>${esc(r)}</label>`).join("")}</div>`; }
  function abrirGestor(onCambio){
    css(); dlg?.remove(); let filtro = "", ed = null;
    dlg = document.createElement("dialog"); dlg.id = "cpdlg"; document.body.appendChild(dlg);
    const pintar = () => {
      const l = lista.filter(p => !filtro || norm(p.nombre).includes(norm(filtro)));
      dlg.innerHTML = `<div class="cpb"><div class="cph"><h2>${CP_VI()} Voluntarios y funcionarios</h2><button class="btn sm" data-x type="button">✕ Cerrar</button></div>
        <p class="small" style="margin:0;color:var(--muted)">Los voluntarios se agregan aquí. Los funcionarios con cuenta aparecen automáticamente al completar su 👤 Mi perfil. ${modo === "local" ? "<b>Falta ejecutar supabase/calendario-personas.sql:</b> por ahora se guardan solo en este dispositivo." : ""}</p>
        ${ed ? formulario(ed) : `<div class="cph"><input data-q placeholder="Buscar nombre…" value="${esc(filtro)}" style="flex:1"><button class="btn sm red" data-nuevo type="button">＋ Voluntario</button></div>
        <div class="cpl">${l.length ? l.map(p => `<div class="cpr"><div class="n"><b>${esc(p.nombre)} ${p.activo === false ? '<span class="pill">inactivo</span>' : ""}</b>
          <span>${p.tipo === "funcionario" ? "🧑‍💼 Funcionario" : CP_VI(p.nombre) + (typeof esFemenino === "function" && esFemenino(p.nombre) ? " Voluntaria" : " Voluntario")}${p.docnum ? " · " + esc(p.doctipo || "") + " " + esc(p.docnum) : ""}${p.rh ? " · RH " + esc(p.rh) : ""}${p.roles?.length ? " · " + esc(p.roles.join(", ")) : ""}</span></div>
          <button class="btn sm" data-ed="${esc(p.id)}" type="button">✏️</button></div>`).join("") : `<div class="cpr"><span class="small" style="color:var(--muted)">Aún no hay personas.</span></div>`}</div>`}
        <div class="err" data-err></div></div>`;
      const q = dlg.querySelector("[data-q]"); if (q) { q.oninput = () => { filtro = q.value; const p = q.selectionStart; pintar(); const n = dlg.querySelector("[data-q]"); n.focus(); n.setSelectionRange(p, p); }; }
    };
    const formulario = p => `<form data-form class="cpb" style="padding:0">
      <label class="f"><span>Nombre completo *</span><input name="nombre" required maxlength="120" value="${esc(p.nombre)}"></label>
      <div class="three"><label class="f"><span>Tipo de documento</span><select name="doctipo">${["C.C.", "C.E.", "T.I.", "Pasaporte"].map(t => `<option ${p.doctipo === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="f"><span>Número</span><input name="docnum" maxlength="30" value="${esc(p.docnum)}"></label>
        <label class="f"><span>RH</span><select name="rh">${["", "O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map(t => `<option ${p.rh === t ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
      <div class="three"><label class="f"><span>Carné Cruz Roja</span><input name="carne" maxlength="30" value="${esc(p.carne)}"></label>
        <label class="f"><span>Celular</span><input name="cel" type="tel" maxlength="30" value="${esc(p.cel)}"></label>
        <label class="f"><span>Correo</span><input name="correo" type="email" maxlength="120" value="${esc(p.correo)}"></label></div>
      <div><span class="small" style="font-weight:600;color:var(--muted)">Puede participar como</span>${rolesChk(p.roles)}</div>
      <label class="small"><input type="checkbox" name="activo" ${p.activo !== false ? "checked" : ""} style="width:auto"> Activo</label>
      <div class="acts">${p.id ? `<button class="btn sm l" data-del type="button">🗑 Eliminar</button>` : ""}<button class="btn" data-cancel type="button">Volver</button><button class="btn red" type="submit">Guardar</button></div></form>`;
    dlg.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      if ("x" in b.dataset) dlg.close();
      else if ("nuevo" in b.dataset) { ed = {tipo:"voluntario", roles:["Socorrista"], activo:true}; pintar(); }
      else if (b.dataset.ed) { ed = structuredClone(lista.find(p => p.id === b.dataset.ed)); pintar(); }
      else if ("cancel" in b.dataset) { ed = null; pintar(); }
      else if ("del" in b.dataset) { if (!confirmar(b)) return; try { await borrar(ed); ed = null; pintar(); onCambio?.(); } catch (err) { dlg.querySelector("[data-err]").textContent = err.message; } }
    });
    dlg.addEventListener("submit", async e => {
      e.preventDefault(); const f = e.target;
      const p = {...ed, nombre:f.elements.nombre.value, doctipo:f.elements.doctipo.value, docnum:f.elements.docnum.value.trim(), rh:f.elements.rh.value,
        carne:f.elements.carne.value.trim(), cel:f.elements.cel.value.trim(), correo:f.elements.correo.value.trim(), activo:f.elements.activo.checked,
        roles:[...f.querySelectorAll(".chk input:checked")].map(i => i.value)};
      try { await guardar(p); ed = null; pintar(); onCambio?.(); } catch (err) { dlg.querySelector("[data-err]").textContent = "No se pudo guardar: " + err.message; }
    });
    pintar(); dlg.showModal();
  }
  // two taps to delete (native confirm() is blocked in the iOS home-screen app)
  function confirmar(b){ if (b.dataset.seguro) return true; b.dataset.seguro = "1"; b.textContent = "¿Seguro? Toque otra vez"; return false; }

  return {ROLES, cargar, guardar, borrar, guardarMiFicha, buscar, activos, datalist, duracion, participantes, terminada, excelMes, abrirGestor, rolesChk, buscador,
    get lista(){ return lista; }, get modo(){ return modo; }};
})();
