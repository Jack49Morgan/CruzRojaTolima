/* 📊 "Informe de vehículos" as one real Excel file (.xlsx), made in the browser with ExcelJS (vendor/exceljs-4.4.0,
   loaded only when the button is tapped). Called from 🚑 Vehículos (ubicaciones.js) as InformeVehiculos.descargar({...}).
   Sheets:
   - Resumen: one row per vehicle: km in the period, days with predeberes, novedades, no apto, SOAT / tecnomecánica / aceite.
   - Km por semana: km per vehicle per week (per day for short periods), with totals.
   - one sheet per vehicle (its "ficha"): placa, dates, then each predeberes in one line (✓ Cumple or ✗ No cumple and what),
     and below each novedad with its date, time, driver, report and the photos taken with the phone (embedded).
   Predeberes, novedades and photos only for coordinators (public.admins); the others get Resumen + Km por semana. */
window.InformeVehiculos = (() => {
  const C = {red:"FFC8102E", redL:"FFFDE7EA", green:"FF1E8E3E", greenL:"FFE6F4EA", amber:"FF8A5A00", amberL:"FFFFF4D6",
    ink:"FF1F2933", muted:"FF6B7280", line:"FFD9DEE4", band:"FFF3F5F7", white:"FFFFFFFF"};
  const fill = argb => ({type:"pattern", pattern:"solid", fgColor:{argb}});
  const thin = {style:"thin", color:{argb:C.line}};
  const box = {top:thin, left:thin, bottom:thin, right:thin};
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const fecha = iso => { const [y, m, d] = iso.split("-"); return `${+d} ${MESES[m - 1]} ${y}`; };
  const xdate = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const horaCO = ts => new Date(ts).toLocaleTimeString("es-CO", {hour:"2-digit", minute:"2-digit", hour12:false, timeZone:"America/Bogota"});
  const hoyCO = () => new Date().toLocaleDateString("sv-SE", {timeZone:"America/Bogota"});
  const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const hoja = (wb, name) => { let n = name.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31).trim() || "Vehículo", i = 2;
    while (wb.getWorksheet(n)) n = `${name.slice(0, 27)} (${i++})`; return n; };

  let cargando = null;
  const cargarLib = () => window.ExcelJS ? Promise.resolve() : cargando ||= new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "vendor/exceljs-4.4.0/exceljs.min.js"; s.onload = ok; s.onerror = () => { cargando = null; no(new Error("No se pudo cargar el generador de Excel. Revise la conexión.")); };
    document.head.append(s); });

  // a picture for the sheet: base64 + its size (kept small so the file stays light)
  async function imagen(src, max = 900){
    const blob = await (await fetch(src)).blob(), bm = await createImageBitmap(blob), k = Math.min(1, max / Math.max(bm.width, bm.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bm, 0, 0, cv.width, cv.height); bm.close?.();
    return {base64:cv.toDataURL("image/jpeg", .82), w:cv.width, h:cv.height};
  }

  // red band with the emblem and the title, on top of every sheet
  function cabecera(wb, ws, logo, titulo, sub, cols){
    ws.getRow(1).height = 46; ws.getRow(2).height = 20; ws.getRow(3).height = 8;
    ws.mergeCells(1, 2, 1, cols); ws.mergeCells(2, 2, 2, cols);
    for (let c = 1; c <= cols; c++) { ws.getCell(1, c).fill = fill(C.red); ws.getCell(2, c).fill = fill(C.red); }
    Object.assign(ws.getCell(1, 2), {value:titulo, font:{bold:true, size:18, color:{argb:C.white}}, alignment:{vertical:"middle"}});
    Object.assign(ws.getCell(2, 2), {value:sub, font:{size:10, color:{argb:C.white}}, alignment:{vertical:"top"}});
    if (logo) ws.addImage(wb.addImage({base64:logo, extension:"jpeg"}), {tl:{col:0.15, row:0.12}, ext:{width:52, height:52}, editAs:"oneCell"});
  }
  function encabezados(ws, r, titulos){
    const row = ws.getRow(r); row.height = 30;
    titulos.forEach((t, i) => Object.assign(row.getCell(i + 1), {value:t, font:{bold:true, color:{argb:C.white}, size:10},
      fill:fill(C.ink), alignment:{vertical:"middle", horizontal:i ? "center" : "left", wrapText:true}, border:box}));
  }
  function celdas(row, n, zebra){
    for (let c = 1; c <= n; c++) { const x = row.getCell(c); x.border = box; x.alignment = {vertical:"middle", wrapText:true, ...x.alignment};
      if (zebra && !x.fill) x.fill = fill(C.band); }
  }
  const titulo = (ws, r, txt, cols) => { ws.mergeCells(r, 1, r, cols); ws.getRow(r).height = 24;
    Object.assign(ws.getCell(r, 1), {value:txt, font:{bold:true, size:13, color:{argb:C.red}}, alignment:{vertical:"bottom"}}); };

  // o = {sb, desde, hasta, admin, vehs, fichas, items, tablaKm, onProgress}
  async function descargar(o){
    const say = o.onProgress || (() => {}), sb = o.sb;
    say("Preparando el Excel…");
    await cargarLib();
    const km = await sb.rpc("km_por_dia", {desde:o.desde, hasta:o.hasta});
    if (km.error) throw new Error(/km_por_dia|function|schema cache/i.test(km.error.message) ? "Falta ejecutar la última versión de supabase/ubicaciones.sql." : km.error.message);
    let pre = [], fotos = {};
    if (o.admin) {
      const r = await sb.rpc("predeberes_lista", {desde:o.desde, hasta:o.hasta});
      if (!r.error) pre = r.data || [];
      const fr = await sb.rpc("predeberes_fotos", {desde:o.desde, hasta:o.hasta});
      if (!fr.error && fr.data?.length) {
        const rutas = fr.data.flatMap(f => f.rutas).slice(0, 120);   // keep the file reasonable
        const {data:su} = await sb.storage.from("predeberes").createSignedUrls(rutas, 7 * 86400);
        const url = Object.fromEntries((su || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
        for (const f of fr.data) fotos[f.predeber] = f.rutas.filter(r => url[r]).map(r => ({ruta:r, url:url[r]}));
      }
    }
    const logo = document.querySelector("img.emblem")?.src;
    const logoJpg = logo ? await imagen(logo, 120).then(x => x.base64).catch(() => null) : null;
    const nombreItem = Object.fromEntries((o.items || []).map(([id, , t]) => [id, t])); nombreItem.novedad = "Novedad";

    const wb = new ExcelJS.Workbook(); wb.creator = "Cruz Roja Colombiana · Seccional Tolima"; wb.created = new Date();
    const periodo = `${fecha(o.desde)} a ${fecha(o.hasta)}`;
    const gen = `Generado el ${fecha(hoyCO())} a las ${horaCO(Date.now())}`;
    const t = o.tablaKm(km.data || [], o.desde, o.hasta);
    const kmDe = Object.fromEntries((km.data || []).reduce((m, f) => m.set(f.clave, (m.get(f.clave) || 0) + f.km), new Map()));
    // days of the period up to today (to count days without predeberes)
    const dias = []; for (let d = o.desde; d <= o.hasta && d <= hoyCO(); d = addDays(d, 1)) dias.push(d);
    const lista = o.vehs.filter(v => v.activo || kmDe["d:" + v.id] || pre.some(p => p.dispositivo === v.id))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", {numeric:true}));
    const preDe = id => pre.filter(p => p.dispositivo === id).sort((a, b) => a.creado.localeCompare(b.creado));
    const novedad = p => p.malos > 0 || p.fugas || p.apto === false || (p.observaciones || "").trim() || fotos[p.id]?.length;
    const hojaDe = {};
    for (const v of lista) hojaDe[v.id] = o.admin ? hoja(wb, v.nombre) : null;   // reserve the names, sheets are added below in order

    /* ---- Resumen ---- */
    const R = wb.addWorksheet("Resumen", {views:[{state:"frozen", ySplit:5, showGridLines:false}], properties:{tabColor:{argb:C.red}}});
    const RC = o.admin ? ["Vehículo", "Placa", "Km en el periodo", "Días con predeberes", "Días sin predeberes", "Con novedad", "No apto", "SOAT hasta", "Tecnomecánica hasta", "Próximo cambio de aceite", "Avisos"]
      : ["Vehículo", "Placa", "Km en el periodo", "SOAT hasta", "Tecnomecánica hasta", "Próximo cambio de aceite", "Avisos"];
    R.columns = RC.map((_, i) => ({width:[18, 11, 13, 13, 13, 12, 10, 14, 15, 16, 46][o.admin ? i : [0, 1, 2, 7, 8, 9, 10][i]]}));
    cabecera(wb, R, logoJpg, "Informe de vehículos", `Cruz Roja Colombiana · Seccional Tolima   ·   ${periodo}   ·   ${gen}`, RC.length);
    R.getRow(4).height = 6;
    encabezados(R, 5, RC);
    let r = 6;
    for (const v of lista) {
      const f = o.fichas[v.id] || {}, ps = preDe(v.id), conPre = new Set(ps.map(p => p.dia));
      const aceite = f.aceite_fecha ? addDays(f.aceite_fecha, 91) : null;
      const avisos = (f.avisos || []).map(a => `${a.que}: ${a.dias < 0 ? `vencido hace ${-a.dias} d` : a.dias === 0 ? "vence hoy" : `vence en ${a.dias} d`}`).join(" · ");
      const vals = o.admin ? [v.nombre, f.placa || "", kmDe["d:" + v.id] || 0, conPre.size, Math.max(0, dias.length - conPre.size),
          ps.filter(novedad).length, ps.filter(p => p.apto === false).length, f.soat_hasta ? xdate(f.soat_hasta) : "", f.tecno_hasta ? xdate(f.tecno_hasta) : "", aceite ? xdate(aceite) : "", avisos || "✓ Al día"]
        : [v.nombre, f.placa || "", kmDe["d:" + v.id] || 0, f.soat_hasta ? xdate(f.soat_hasta) : "", f.tecno_hasta ? xdate(f.tecno_hasta) : "", aceite ? xdate(aceite) : "", avisos || "✓ Al día"];
      const row = R.getRow(r); row.values = vals; row.height = Math.max(22, 15 * Math.ceil(avisos.length / 50));
      if (hojaDe[v.id]) Object.assign(row.getCell(1), {value:{text:v.nombre, hyperlink:`#'${hojaDe[v.id]}'!A1`}, font:{bold:true, color:{argb:C.red}, underline:true}});
      else row.getCell(1).font = {bold:true};
      row.getCell(3).numFmt = '#,##0.0" km"';
      RC.forEach((h, i) => { const c = row.getCell(i + 1);
        if (/hasta|aceite/i.test(h)) { c.numFmt = "dd/mm/yyyy"; c.alignment = {horizontal:"center"}; }
        else if (i > 1 && h !== "Avisos") c.alignment = {horizontal:"center"}; });
      const av = row.getCell(RC.length);
      av.font = {color:{argb:avisos ? ((f.avisos || []).some(a => a.dias < 0) ? C.red : C.amber) : C.green}, bold:!!avisos};
      if (o.admin) {
        const sin = row.getCell(5), nov = row.getCell(6), na = row.getCell(7);
        if (sin.value > 0) { sin.fill = fill(C.amberL); sin.font = {color:{argb:C.amber}, bold:true}; }
        if (nov.value > 0) { nov.fill = fill(C.redL); nov.font = {color:{argb:C.red}, bold:true}; }
        if (na.value > 0) { na.fill = fill(C.red); na.font = {color:{argb:C.white}, bold:true}; }
      }
      celdas(row, RC.length, (r - 6) % 2 === 1); r++;
    }
    const tot = R.getRow(r); tot.values = ["Total", "", lista.reduce((a, v) => a + (kmDe["d:" + v.id] || 0), 0)]; tot.height = 22;
    tot.getCell(3).numFmt = '#,##0.0" km"'; tot.getCell(3).alignment = {horizontal:"center"};
    for (let c = 1; c <= RC.length; c++) Object.assign(tot.getCell(c), {font:{bold:true}, fill:fill(C.band), border:{top:{style:"medium", color:{argb:C.ink}}}});
    r += 2;
    R.mergeCells(r, 1, r, RC.length);
    Object.assign(R.getCell(r, 1), {value:"Km medidos por el GPS del celular de cada vehículo (hora Colombia). " + (o.admin
      ? "Toque el nombre de un vehículo para ver su ficha: cada predeberes, las novedades con su hora y las fotos." : ""), font:{italic:true, size:9, color:{argb:C.muted}}, alignment:{wrapText:true}});
    R.getRow(r).height = 28;

    /* ---- Km por semana ---- */
    const K = wb.addWorksheet("Km por semana", {views:[{state:"frozen", xSplit:1, ySplit:5, showGridLines:false}], properties:{tabColor:{argb:C.ink}}});
    const KC = ["Vehículo", ...t.cols.map(c => (t.porSemana ? "Semana del " : "") + fecha(c)), "Total"];
    K.columns = KC.map((_, i) => ({width:i ? 13 : 20}));
    cabecera(wb, K, logoJpg, t.porSemana ? "Kilómetros por semana" : "Kilómetros por día", `${periodo}   ·   ${gen}`, Math.max(KC.length, 4));
    encabezados(K, 5, KC);
    r = 6;
    for (const v of t.list) {
      const row = K.getRow(r); row.values = [v.nombre, ...t.cols.map(c => v.km[c] || 0), v.total]; row.height = 20; row.getCell(1).font = {bold:true};
      for (let c = 2; c <= KC.length; c++) { const x = row.getCell(c); x.numFmt = '#,##0.0;-#,##0.0;"–"'; x.alignment = {horizontal:"center"}; }
      row.getCell(KC.length).font = {bold:true};
      celdas(row, KC.length, (r - 6) % 2 === 1); r++;
    }
    if (!t.list.length) { K.getCell(r, 1).value = "No hay kilómetros registrados en esas fechas."; K.getCell(r, 1).font = {italic:true, color:{argb:C.muted}}; r++; }
    else { const tr = K.getRow(r);
      tr.values = ["Total", ...t.cols.map(c => t.list.reduce((a, v) => a + (v.km[c] || 0), 0)), t.list.reduce((a, v) => a + v.total, 0)]; tr.height = 22;
      for (let c = 1; c <= KC.length; c++) Object.assign(tr.getCell(c), {font:{bold:true}, fill:fill(C.band), numFmt:c > 1 ? '#,##0.0' : undefined,
        alignment:{horizontal:c > 1 ? "center" : "left"}, border:{top:{style:"medium", color:{argb:C.ink}}}}); }

    /* ---- one ficha per vehicle (coordinators) ---- */
    let nFotos = 0; const totalFotos = Object.values(fotos).reduce((a, l) => a + l.length, 0);
    for (const v of o.admin ? lista : []) {
      const f = o.fichas[v.id] || {}, ps = preDe(v.id), COLS = 8;
      const W = wb.addWorksheet(hojaDe[v.id], {views:[{showGridLines:false}], pageSetup:{orientation:"landscape", fitToPage:true, fitToWidth:1, fitToHeight:0}});
      W.columns = [12, 8, 24, 13, 11, 30, 14, 40].map(width => ({width}));
      cabecera(wb, W, logoJpg, `${v.nombre}${f.placa ? "  ·  " + f.placa : ""}`, `Ficha del vehículo   ·   ${periodo}`, COLS);
      Object.assign(W.getCell(2, COLS), {value:{text:"← Resumen", hyperlink:"#'Resumen'!A1"}, font:{color:{argb:C.white}, underline:true, size:10}, alignment:{horizontal:"right", vertical:"top"}});
      // ficha: two pairs of label / value per line
      const aceite = f.aceite_fecha ? addDays(f.aceite_fecha, 91) : null;
      const datos = [["Placa", f.placa || "—"], ["Kilometraje actual", f.km != null ? Math.round(f.km) : "—", '#,##0" km"'],
        ["SOAT vigente hasta", f.soat_hasta ? xdate(f.soat_hasta) : "—", "dd/mm/yyyy"], ["Tecnomecánica hasta", f.tecno_hasta ? xdate(f.tecno_hasta) : "—", "dd/mm/yyyy"],
        ["Último cambio de aceite", f.aceite_fecha ? xdate(f.aceite_fecha) : "—", "dd/mm/yyyy"], ["Próximo cambio de aceite", aceite ? xdate(aceite) : "—", "dd/mm/yyyy"],
        ["Km en el periodo", kmDe["d:" + v.id] || 0, '#,##0.0" km"'], ["Predeberes en el periodo", ps.length]];
      r = 5;
      for (let i = 0; i < datos.length; i += 2) {
        const row = W.getRow(r); row.height = 20;
        [[1, 3, datos[i]], [5, 7, datos[i + 1]]].forEach(([a, b, d]) => { if (!d) return;
          W.mergeCells(r, a, r, a + 1); W.mergeCells(r, a + 2, r, b + (b === 7 ? 1 : 0));
          Object.assign(W.getCell(r, a), {value:d[0], font:{color:{argb:C.muted}, size:10}, fill:fill(C.band), border:box, alignment:{vertical:"middle"}});
          Object.assign(W.getCell(r, a + 2), {value:d[1], font:{bold:true}, border:box, alignment:{vertical:"middle", horizontal:"left"}, numFmt:d[2]}); });
        r++;
      }
      for (const a of f.avisos || []) { W.mergeCells(r, 1, r, COLS);
        Object.assign(W.getCell(r, 1), {value:`⚠ ${a.que} ${a.dias < 0 ? `vencido hace ${-a.dias} días` : a.dias === 0 ? "vence hoy" : `vence en ${a.dias} días`}`,
          font:{bold:true, color:{argb:a.dias < 0 ? C.red : C.amber}}, fill:fill(a.dias < 0 ? C.redL : C.amberL)}); r++; }
      // predeberes, one line each
      r++; titulo(W, r++, "📋 Predeberes", COLS);
      encabezados(W, r++, ["Fecha", "Hora", "Conductor", "Cédula", "Km", "Resultado", "Concepto", "Novedad"]);
      if (!ps.length) { W.mergeCells(r, 1, r, COLS); Object.assign(W.getCell(r, 1), {value:"Sin predeberes en estas fechas.", font:{italic:true, color:{argb:C.muted}}}); r++; }
      ps.forEach((p, i) => {
        const malos = Object.entries(p.respuestas || {}).filter(([, x]) => x === "mal").map(([id]) => nombreItem[id] || id);
        const nov = [p.fugas ? `Fugas o fallas: ${p.fugas_desc || "sí"}` : "", (p.observaciones || "").trim(), fotos[p.id]?.length ? `📷 ${fotos[p.id].length} foto${fotos[p.id].length > 1 ? "s" : ""} (abajo)` : ""].filter(Boolean).join(" · ");
        const row = W.getRow(r);
        row.values = [xdate(p.dia), horaCO(p.creado), p.conductor, [p.doctipo, p.docnum].filter(Boolean).join(" "), p.km != null ? Math.round(p.km) : "",
          malos.length ? `✗ No cumple: ${malos.join(", ")}` : "✓ Cumple", p.apto === false ? "No apto" : "Apto", nov];
        row.getCell(1).numFmt = "dd/mm/yyyy"; row.getCell(5).numFmt = '#,##0'; [1, 2, 5, 7].forEach(c => row.getCell(c).alignment = {horizontal:"center"});
        const res = row.getCell(6), con = row.getCell(7);
        Object.assign(res, malos.length ? {fill:fill(C.redL), font:{bold:true, color:{argb:C.red}}} : {fill:fill(C.greenL), font:{bold:true, color:{argb:C.green}}});
        Object.assign(con, p.apto === false ? {fill:fill(C.red), font:{bold:true, color:{argb:C.white}}} : {font:{color:{argb:C.green}}});
        row.height = Math.max(20, 15 * Math.ceil(Math.max(nov.length / 42, res.value.length / 32, 1)));
        celdas(row, COLS, i % 2 === 1); r++;
      });
      // novedades: the report, its time and the photos
      const novs = ps.filter(novedad);
      if (novs.length) { r++; titulo(W, r++, "⚠ Novedades", COLS); }
      for (const p of novs) {
        W.mergeCells(r, 1, r, COLS); W.getRow(r).height = 22;
        Object.assign(W.getCell(r, 1), {value:`${fecha(p.dia)} · ${horaCO(p.creado)} · ${p.conductor}${p.docnum ? ` (${p.doctipo || "C.C."} ${p.docnum})` : ""}${p.km != null ? ` · ${Math.round(p.km).toLocaleString("es-CO")} km` : ""}${p.municipio ? " · " + p.municipio : ""}${p.apto === false ? "   ·   ⛔ NO APTO PARA OPERAR" : ""}`,
          font:{bold:true, color:{argb:C.white}}, fill:fill(p.apto === false ? C.red : C.ink), alignment:{vertical:"middle", indent:1}}); r++;
        const malos = Object.entries(p.respuestas || {}).filter(([, x]) => x === "mal").map(([id]) => nombreItem[id] || id);
        for (const [k, val] of [["No cumple", malos.join(", ")], ["Fugas o fallas mecánicas", p.fugas ? p.fugas_desc || "Sí" : ""], ["Novedades identificadas", (p.observaciones || "").trim()]]) {
          if (!val) continue;
          W.mergeCells(r, 1, r, 2); W.mergeCells(r, 3, r, COLS);
          Object.assign(W.getCell(r, 1), {value:k, font:{size:10, color:{argb:C.muted}}, fill:fill(C.band), border:box, alignment:{vertical:"top", wrapText:true}});
          Object.assign(W.getCell(r, 3), {value:val, border:box, alignment:{vertical:"top", wrapText:true}, font:k === "No cumple" ? {color:{argb:C.red}, bold:true} : {}});
          W.getRow(r).height = Math.max(20, 15 * Math.ceil(val.length / 95)); r++;
        }
        // photos side by side, 3 per line (columns A-C, D-F, G-H), each with its caption (link to the full photo, 7 days)
        const fs = fotos[p.id] || [];
        for (let i = 0; i < fs.length; i += 3) {
          const fila = fs.slice(i, i + 3), alto = 210; W.getRow(r).height = alto * .75; W.getRow(r + 1).height = 18;
          const colX = [0, 3, 6];   // photo j starts at these columns
          for (const [j, q] of fila.entries()) {
            say(`Agregando fotos… ${++nFotos} de ${totalFotos}`);
            try { const im = await imagen(q.url), k = Math.min(300 / im.w, (alto - 10) / im.h);   // fit in 300 × 200 px
              W.addImage(wb.addImage({base64:im.base64, extension:"jpeg"}), {tl:{col:colX[j] + .1, row:r - 1 + .06}, ext:{width:Math.round(im.w * k), height:Math.round(im.h * k)}, editAs:"oneCell"}); }
            catch { W.getCell(r, colX[j] + 1).value = "(no se pudo cargar la foto)"; }
            const key = (q.ruta.split("/").pop() || "").replace(/-\d+\.jpg$/, "");
            Object.assign(W.getCell(r + 1, colX[j] + 1), {value:{text:`📷 ${nombreItem[key] || "Foto"} · ver grande`, hyperlink:q.url}, font:{size:9, color:{argb:C.red}, underline:true}});
          }
          r += 2;
        }
        r++;
      }
    }

    // one font everywhere (Excel, LibreOffice and phones show the same), and each sheet prints one page wide
    wb.eachSheet(ws => { ws.pageSetup = {...ws.pageSetup, orientation:"landscape", fitToPage:true, fitToWidth:1, fitToHeight:0, paperSize:9,
        margins:{left:.4, right:.4, top:.5, bottom:.5, header:.2, footer:.2}};
      ws.headerFooter = {oddFooter:"&L&8Cruz Roja Colombiana · Seccional Tolima&R&8&P / &N"};
      ws.eachRow({includeEmpty:false}, row => row.eachCell({includeEmpty:true}, c => { c.font = {name:"Calibri", size:11, ...(c.font || {})}; })); });
    say("Guardando…");
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
    a.download = `informe-vehiculos-${o.desde.split("-").reverse().join("-")}-a-${o.hasta.split("-").reverse().join("-")}.xlsx`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
    return {vehiculos:lista.length, predeberes:pre.length, fotos:nFotos};
  }
  return {descargar};
})();
