// "Exportar a Excel": writes the team's eventos for a date range to an .xlsx file, all in the browser.
// The workbook is plain SpreadsheetML in an uncompressed ZIP, so no spreadsheet library is needed.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

const IncExport = (() => {
  // ---- minimal ZIP (stored, no compression) ----
  const CRC = (() => { const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files){   // files: [[name, string]]
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    for (const [name, text] of files) {
      const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);   // UTF-8 names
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

  // ---- one-sheet workbook; cells are numbers or inline strings, first row bold and frozen ----
  const x = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  const col = i => { let s = ""; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  function xlsx(rows, widths, sheet = "Eventos"){
    const sd = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => { const ref = col(ci) + (ri + 1), st = ri ? "" : ' s="1"';
      if (v == null || v === "") return "";
      return typeof v === "number" ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(v)}</t></is></c>`; }).join("")}</row>`).join("");
    const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
    return zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC8102E"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ["xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${sd}</sheetData><autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/></worksheet>`],
    ]);
  }

  // ---- eventos -> rows ----
  const bog = iso => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return String(iso).replace("T", " ");
    return IncUtil.dma(iso); };   // dd/mm/aaaa hh:mm
  const num = v => v == null || v === "" ? "" : +v;
  const COLS = [
    ["Título", 34, i => i.titulo],
    ["Práctica (simulacro)", 10, i => i.practica ? "Sí" : "No"],
    ["Tipo", 22, i => (INC_TIPOS[i.tipo] || INC_TIPOS.otro)[0]],
    ["Municipio", 16, i => i.municipio],
    ["Lugar / vereda", 22, i => i.lugar],
    ["Latitud", 11, i => i.punto ? +(+i.punto[0]).toFixed(6) : ""],
    ["Longitud", 11, i => i.punto ? +(+i.punto[1]).toFixed(6) : ""],
    ["Estado", 12, i => INC_ESTADOS[i.estado] || i.estado],
    ["Fecha del evento", 12, i => { const f = String(i.fecha || "").slice(0, 10); return f ? f.split("-").reverse().join("/") : ""; }],
    ["Hora del evento", 16, i => INC_FRANJAS[i.franja] ? INC_FRANJAS[i.franja].t : String(i.fecha || "").slice(11, 16)],
    ["Registrado (hora Colombia)", 18, i => bog(i.creado)],
    ["Última actualización", 18, i => bog(i.actualizado)],
    ["Fallecidos", 10, i => num(i.afectados?.fallecidos)],
    ["Heridos", 9, i => num(i.afectados?.heridos)],
    ["Personas afectadas", 11, i => num(i.afectados?.personas)],
    ["Viviendas afectadas", 11, i => num(i.afectados?.viviendas)],
    ["Vías afectadas", 9, i => IncUtil.cuenta(i.via)],
    ["Puentes afectados", 9, i => IncUtil.cuenta(i.puente)],
    ["Hectáreas quemadas", 10, i => +i.ha || ""],
    ["Respuesta Cruz Roja", 10, i => i.respcr === "si" ? "Sí" : i.respcr === "no" ? "No" : ""],
    ["Descripción Respuesta Cruz Roja", 40, i => i.respcr === "si" ? i.respcrdesc : ""],
    ["Descripción", 50, i => i.descripcion],
    ["Acciones de otras entidades", 40, i => i.acciones],
    ["Situaciones asociadas", 50, i => IncUtil.situaciones(i).map(s => IncUtil.sitTexto(s)).join("\n")],
    ["Fuente / noticia", 40, i => IncUtil.noticias(i).join(" ")],
    ["Registrado por", 18, i => IncUtil.registra(i)],
    ["Enlace de seguimiento", 50, i => new URL("incidente.html?id=" + encodeURIComponent(i.id), location.href).href],
  ];
  const day = d => d.toLocaleDateString("en-CA", {timeZone:"America/Bogota"});   // YYYY-MM-DD in Colombia
  const minus = months => { const d = new Date(); d.setMonth(d.getMonth() - months); return day(d); };
  const RANGOS = {mes:["Último mes", () => minus(1)], seis:["Últimos 6 meses", () => minus(6)], anio:["Último año", () => minus(12)], fechas:["Entre fechas", null]};

  // filter by the event's start date (inclusive), newest first, and download
  async function exportar(desde, hasta){
    const incs = (await IncStore.list()).filter(i => { const f = String(i.fecha || i.creado || "").slice(0, 10); return f >= desde && f <= hasta; })
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    const blob = xlsx([COLS.map(c => c[0]), ...incs.map(i => COLS.map(c => { const v = c[2](i); return v ?? ""; }))], COLS.map(c => c[1]));
    const a = Object.assign(document.createElement("a"), {href:URL.createObjectURL(blob), download:`eventos-cruz-roja-tolima_${desde.split("-").reverse().join("-")}_a_${hasta.split("-").reverse().join("-")}.xlsx`});
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return incs.length;
  }

  // the small form: range choice, optional dates, download button and a result line
  function mount(box){
    const hoy = day(new Date());
    box.innerHTML = `<b>Exportar a Excel:</b>
      <select aria-label="Periodo">${Object.entries(RANGOS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join("")}</select>
      <span class="xfechas" hidden><label>desde <input type="date" name="desde" value="${minus(1)}" max="${hoy}"></label> <label>hasta <input type="date" name="hasta" value="${hoy}" max="${hoy}"></label></span>
      <button type="button" class="btn">⬇ Descargar .xlsx</button> <span class="xmsg sub" role="status"></span>`;
    const sel = box.querySelector("select"), fechas = box.querySelector(".xfechas"), msg = box.querySelector(".xmsg");
    sel.onchange = () => { fechas.hidden = sel.value !== "fechas"; msg.textContent = ""; };
    box.querySelector("button").onclick = async () => {
      let desde, hasta = day(new Date());
      if (sel.value === "fechas") { desde = box.querySelector("[name=desde]").value; hasta = box.querySelector("[name=hasta]").value;
        if (!desde || !hasta || desde > hasta) { msg.textContent = "Revise las fechas: “desde” debe ser anterior a “hasta”."; return; } }
      else desde = RANGOS[sel.value][1]();
      msg.textContent = "Preparando…";
      const dm = f => f.split("-").reverse().join("/");   // day first
      try { const n = await exportar(desde, hasta); msg.textContent = n ? `${n} evento(s) exportados (${dm(desde)} a ${dm(hasta)}).` : `No hay eventos entre ${dm(desde)} y ${dm(hasta)}; el archivo solo contiene los encabezados.`; }
      catch (e) { msg.textContent = "No se pudo exportar: " + (e.message || e); }
    };
  }
  // ---- one event, all its details, for informes oficiales (ExcelJS, vendor/exceljs-4.4.0): Ficha, Actualizaciones,
  // Personal y vehículos, Para el mapa (lat/lon + WKT for QGIS/ArcGIS/Google Earth) and Fotos (embedded pictures)
  let cargando = null;
  const cargarLib = () => window.ExcelJS ? Promise.resolve() : cargando ||= new Promise((ok, no) => {
    const sc = document.createElement("script"); sc.src = "vendor/exceljs-4.4.0/exceljs.min.js"; sc.onload = ok;
    sc.onerror = () => { cargando = null; no(new Error("No se pudo cargar el generador de Excel. Revise la conexión.")); }; document.head.append(sc); });
  async function imagen(src, max = 700){
    const blob = await (await fetch(src)).blob(), bm = await createImageBitmap(blob), k = Math.min(1, max / Math.max(bm.width, bm.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bm, 0, 0, cv.width, cv.height); bm.close?.();
    return {base64:cv.toDataURL("image/jpeg", .8), w:cv.width, h:cv.height};
  }
  const dms = (v, pos, neg) => { const a = Math.abs(v), g = Math.floor(a), m = Math.floor((a - g) * 60), s = ((a - g) * 60 - m) * 60;
    return `${g}° ${m}' ${s.toFixed(1)}" ${v >= 0 ? pos : neg}`; };
  const wkt = g => { if (!g) return ""; const c = p => `${(+p[0]).toFixed(6)} ${(+p[1]).toFixed(6)}`, r = l => `(${l.map(c).join(", ")})`;
    const t = g.type, k = g.coordinates;
    return t === "Point" ? `POINT (${c(k)})` : t === "LineString" ? `LINESTRING ${r(k)}` : t === "Polygon" ? `POLYGON (${k.map(r).join(", ")})`
      : t === "MultiPolygon" ? `MULTIPOLYGON (${k.map(pg => `(${pg.map(r).join(", ")})`).join(", ")})` : ""; };
  const geoms = g => !g ? [] : g.type === "FeatureCollection" ? g.features.map(f => f.geometry).filter(Boolean) : g.type === "Feature" ? [g.geometry] : [g];
  const ROJO = "FFC8102E", NAVY = "FF0B2A5B";
  // shared look: red title row, grey subtitle, navy frozen header
  function titulo(ws, t, sub, cols){ ws.mergeCells(1, 1, 1, cols); const c = ws.getCell(1, 1); c.value = t;
    c.font = {bold:true, size:14, color:{argb:"FFFFFFFF"}}; c.fill = {type:"pattern", pattern:"solid", fgColor:{argb:ROJO}}; c.alignment = {vertical:"middle"}; ws.getRow(1).height = 28;
    ws.mergeCells(2, 1, 2, cols); ws.getCell(2, 1).value = `${sub} · Cruz Roja Colombiana, Seccional Tolima · generado el ${IncUtil.dma(new Date().toISOString())}`;
    ws.getCell(2, 1).font = {italic:true, color:{argb:"FF555555"}}; }
  function encab(ws, r, l){ l.forEach((t, i) => { const c = ws.getCell(r, i + 1); c.value = t; c.font = {bold:true, color:{argb:"FFFFFFFF"}};
    c.fill = {type:"pattern", pattern:"solid", fgColor:{argb:NAVY}}; c.alignment = {wrapText:true, vertical:"middle"}; }); ws.views = [{state:"frozen", ySplit:r}]; }
  // a sheet with title, header and rows; wrap = column numbers (1-based) whose text wraps
  function tabla(wb, nombre, tit, sub, headers, rows, widths, wrap = []){
    const ws = wb.addWorksheet(nombre.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31)); ws.columns = widths.map(w => ({width:w}));
    titulo(ws, tit, sub, headers.length); encab(ws, 3, headers);
    rows.forEach((f, k) => { const r = ws.getRow(4 + k); r.values = f.map(v => typeof v === "number" && !Number.isFinite(v) ? "" : v);
      for (const c of wrap) r.getCell(c).alignment = {wrapText:true, vertical:"top"};
      f.forEach((v, c) => { if (v?.hyperlink) r.getCell(c + 1).font = {color:{argb:"FF1A5FB4"}, underline:true}; }); });
    if (!rows.length) ws.getRow(4).values = ["(sin datos)"];
    return ws; }
  const enlace = (t, u) => ({text:t, hyperlink:u});
  // all sheets of one event, names prefixed (pre = "" for the event alone, "E1 " inside a plan)
  async function hojasEvento(wb, inc, pre = "", msg = () => {}){
    const [ups, med] = await Promise.all([IncStore.updates(inc.id).catch(() => inc.ups || []), IncStore.media(inc.id).catch(() => [])]);
    const sub = inc.titulo || "Evento";
    const link = new URL("incidente.html?id=" + encodeURIComponent(inc.id), location.href).href;
    const p = inc.punto ? [+inc.punto[0], +inc.punto[1]] : null;

    const filas = COLS.filter(c => !["Latitud", "Longitud", "Enlace de seguimiento"].includes(c[0])).map(c => [c[0], c[2](inc) ?? ""]);
    if (p) filas.push(["Latitud (WGS84)", +p[0].toFixed(6)], ["Longitud (WGS84)", +p[1].toFixed(6)], ["Coordenadas (grados, minutos, segundos)", `${dms(p[0], "N", "S")}, ${dms(p[1], "E", "O")}`],
      ["Ver en el mapa (OpenStreetMap)", enlace("Abrir mapa", `https://www.openstreetmap.org/?mlat=${p[0]}&mlon=${p[1]}#map=16/${p[0]}/${p[1]}`)],
      ["Ver en Google Maps", enlace("Abrir en Google Maps", `https://www.google.com/maps?q=${p[0]},${p[1]}`)]);
    const P = inc.personal_cr || (inc.voluntarios_cr || []).map(nombre => ({rol:"Voluntario", nombre}));
    if (P.length) filas.push(["Personal Cruz Roja", P.map(r => `${r.rol}: ${r.nombre}`).join("; ")]);
    if ((inc.vehiculos_cr || []).length) filas.push(["Vehículos Cruz Roja", inc.vehiculos_cr.map(v => v.nombre).join(", ")]);
    filas.push(["Número de actualizaciones", ups.length], ["Fotos y videos", med.length], ["Seguimiento en línea", enlace(link, link)]);
    const F = tabla(wb, pre + "Ficha del evento", `${inc.estado === "cerrado" ? "Informe final" : "Informe"} del evento`, sub, ["Campo", "Valor"], filas, [32, 90], [2]);
    for (let k = 0; k < filas.length; k++) F.getRow(4 + k).getCell(1).font = {bold:true};

    const porUpd = {}; for (const m of med) if (m.updId) porUpd[m.updId] = (porUpd[m.updId] || 0) + 1;
    tabla(wb, pre + "Actualizaciones", "Línea de tiempo del evento", sub, ["Fecha y hora", "Autor", "Estado", "Novedad", "Fallecidos", "Heridos", "Personas afectadas", "Viviendas afectadas", "Fotos / videos"],
      ups.map(u => { const a = u.afectados || {}; return [IncUtil.dma(u.creado), IncUtil.autor(u.autor), INC_ESTADOS[u.estado] || u.estado || "", u.texto || "", num(a.fallecidos), num(a.heridos), num(a.personas), num(a.viviendas), porUpd[u.id] || ""]; }),
      [18, 18, 13, 70, 10, 9, 11, 11, 10], [4]);

    tabla(wb, pre + "Personal y vehículos", "Respuesta Cruz Roja", sub, ["Tipo", "Rol", "Nombre"],
      [...P.map(r => ["Personal", r.rol, r.nombre]), ...(inc.vehiculos_cr || []).map(v => ["Vehículo", v.clase || "", v.nombre])], [16, 26, 40]);

    const sits = IncUtil.situaciones(inc);
    if (sits.length) tabla(wb, pre + "Situaciones", "Situaciones asociadas al evento", sub, ["Situación", "Estado", "Lugar", "Descripción", "Registrada", "Cambio de estado", "Registrada por", "Latitud", "Longitud"],
      sits.map(s => [(INC_SITUACIONES[s.tipo] || INC_SITUACIONES.otro)[0], (INC_SIT_ESTADOS[s.estado] || INC_SIT_ESTADOS.pendiente)[0], s.lugar || "", s.detalle || "", IncUtil.dma(s.creado), IncUtil.dma(s.cambio), s.registra || "",
        s.punto ? s.punto[0] : "", s.punto ? s.punto[1] : ""]), [30, 14, 34, 60, 18, 18, 18, 12, 12], [3, 4]);

    const geo = [...(p ? [[inc.titulo, "Punto del evento", +p[0].toFixed(6), +p[1].toFixed(6), `POINT (${p[1].toFixed(6)} ${p[0].toFixed(6)})`]] : []),
      ...sits.filter(s => s.punto).map(s => [(INC_SITUACIONES[s.tipo] || INC_SITUACIONES.otro)[0] + (s.lugar ? " · " + s.lugar : ""), "Situación", s.punto[0], s.punto[1], `POINT (${s.punto[1].toFixed(6)} ${s.punto[0].toFixed(6)})`]),
      ...geoms(inc.geo).map(g => [inc.titulo, "Área afectada", "", "", wkt(g)])];
    const M = tabla(wb, pre + "Para el mapa", "Ubicación (WGS84, EPSG:4326) para el mapa del informe", sub, ["Nombre", "Elemento", "Latitud", "Longitud", "WKT"], geo, [34, 16, 12, 12, 80]);
    M.getRow(5 + geo.length).values = ["En QGIS: Capa › Añadir capa › Texto delimitado, geometría WKT (columna E) o X = Longitud, Y = Latitud."];

    const fotos = med.filter(m => /^image\//.test(m.type || "") || /\.(jpe?g|png|webp)$/i.test(m.name || "")).slice(0, 30);
    if (fotos.length) {
      const W = tabla(wb, pre + "Fotos", "Registro fotográfico", sub, ["Fecha y hora", "Novedad", "Foto"], [], [20, 40, 62]); W.getRow(4).values = [];
      const upd = Object.fromEntries(ups.map(u => [u.id, u]));
      let r = 4;
      for (const [k, m] of fotos.entries()) { msg(`${pre}fotos ${k + 1} de ${fotos.length}…`);
        try { const im = await imagen(m.url), kk = Math.min(1, 420 / im.w, 300 / im.h), h = Math.round(im.h * kk), u = upd[m.updId];
          W.getRow(r).values = [IncUtil.dma(u?.creado || inc.creado), u ? (u.texto || "").slice(0, 300) : "Evento registrado"]; W.getRow(r).height = h * .76 + 6;
          W.getRow(r).getCell(2).alignment = {wrapText:true, vertical:"top"};
          W.addImage(wb.addImage({base64:im.base64, extension:"jpeg"}), {tl:{col:2.05, row:r - 1 + .05}, ext:{width:Math.round(im.w * kk), height:h}, editAs:"oneCell"}); r++; }
        catch { W.getRow(r++).values = ["", "", "(no se pudo cargar: " + (m.name || "foto") + ")"]; } }
    }
  }
  const nombreArchivo = (pre, t, f) => `${pre}_${(t || "plan").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}${f ? "_" + f : ""}.xlsx`;
  async function libro(){ await cargarLib(); const wb = new ExcelJS.Workbook(); wb.creator = "Cruz Roja Colombiana · Seccional Tolima"; wb.created = new Date(); return wb; }
  async function guardarLibro(wb, nombre, msg = () => {}){
    msg("Guardando…");
    const blob = new Blob([await wb.xlsx.writeBuffer()], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const file = new File([blob], nombre, {type:blob.type});
    if (/iP(hone|ad)|Macintosh.*Mobile/.test(navigator.userAgent) && navigator.canShare?.({files:[file]})) { try { await navigator.share({files:[file], title:nombre}); msg(""); return; } catch {} }
    const a = Object.assign(document.createElement("a"), {href:URL.createObjectURL(blob), download:nombre}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    msg(`✓ Listo: ${nombre}`);
  }
  async function informeEvento(inc, msg = () => {}){
    msg("Preparando el Excel…");
    const wb = await libro();
    await hojasEvento(wb, inc, "", msg);
    await guardarLibro(wb, nombreArchivo("informe-evento", inc.titulo, String(inc.fecha || "").slice(0, 10).split("-").reverse().join("-")), msg);
  }
  return {mount, exportar, xlsx, informeEvento, libro, tabla, hojasEvento, guardarLibro, nombreArchivo, wkt, dms};
})();
