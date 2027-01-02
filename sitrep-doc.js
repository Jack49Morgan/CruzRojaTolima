/* 📄 The SITREP as a document: what each module asks for (SitrepDoc.TIPOS, read by the editor in sitreps.js), how it looks on letter
   pages (SitrepDoc.pinta) and the PDF (SitrepDoc.pdf). Design: SITREP 01 «Ataco y Rioblanco», 1 Jan 2027; styles in sitrep-doc.css.
   A module = {id, tipo, titulo, on, pag, rev, d}: on = included, pag = starts a page, rev = marked "por actualizar", d = its fields.
   Texts accept **negrilla** and [texto](https://enlace). Pictures are stored as paths of the private bucket; ctx.url(path) gives their address.
   © 2026 Cruz Roja Colombiana, Seccional Tolima. */
"use strict";
const SitrepDoc = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const tx = s => esc(s).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  const lineas = s => String(s || "").split("\n").map(l => l.replace(/^\s*[-•▪]\s*/, "").trim()).filter(Boolean);
  const parrafos = (s, c = "") => String(s || "").split(/\n\s*\n/).filter(p => p.trim()).map(p => `<p class="sr-t ${c}">${tx(p.trim())}</p>`);
  const de2 = a => a.reduce((r, x, i) => (i % 2 ? r.at(-1).push(x) : r.push([x]), r), []);
  const dos = n => String(n).padStart(2, "0");
  const COLORES = {rojo:"#d9111a", naranja:"#f0a232", azul:"#0a1f4a", celeste:"#2f6fc4", verde:"#2e8b57", gris:"#8a93a6"};

  // ---------- fields: [key, label, kind, extra] ----------
  const TX = (k, n, x) => [k, n, "area", x], T1 = (k, n, x) => [k, n, "txt", x];
  const TIPOS = {
    alerta:{n:"Alerta temprana", q:"Recuadro azul con el número de la alerta y sus puntos principales", t:"Alerta temprana de la Defensoría del Pueblo", sat:"alerta",
      c:[T1("num", "Número", "031-26"), TX("intro", "Resumen"), ["cols", "Columnas", "lista", {n:"Columna", c:[T1("t", "Título"), TX("x", "Texto")]}]]},
    mapa:{n:"Mapa con texto", q:"Un mapa del SAT con texto, una cifra o una tabla", t:"Contexto de la zona",
      c:[["mapa", "Mapa", "mapa"], T1("cifra", "Cifra destacada (opcional)"), T1("cifrat", "Qué indica la cifra"), TX("texto", "Texto"), ["tabla", "Tabla", "tabla"], TX("texto2", "Texto después de la tabla"), TX("nota", "Recuadro gris"), TX("pie", "Nota al pie y fuentes")]},
    hechos:{n:"Hechos por lugar", q:"Una ficha por municipio, vinculada a su emergencia del SAT", t:"Hechos", sat:"emergencia",
      c:[TX("intro", "Introducción"), ["fichas", "Fichas", "lista", {n:"Ficha", c:[T1("t", "Lugar"), ["color", "Color", "color"], ["em", "Emergencia del SAT", "em"],
        ["b", "Contenido", "lista", {n:"Dato", c:[["k", "Clase", "sel", [["dato", "Dato"], ["cifra", "Cifra"], ["sub", "Subtítulo"]]], T1("n", "Nombre o cifra"), TX("x", "Texto")]}]]}], TX("pie", "Nota al pie")]},
    acciones:{n:"Acciones", q:"Filas con título y texto, por institución o municipio", t:"Acciones",
      c:[TX("intro", "Introducción"), ["grupos", "Grupos", "lista", {n:"Grupo", c:[T1("t", "Nombre del grupo (opcional)"), ["filas", "Filas", "lista", {n:"Fila", c:[T1("t", "Título"), TX("x", "Texto")]}]]}], TX("pie", "Texto final")]},
    estado:{n:"Situación de la Seccional", q:"Recuadro azul con un mensaje y las líneas de trabajo", t:"Situación de la Cruz Roja Seccional Tolima",
      c:[TX("gran", "Mensaje principal"), T1("sub", "Texto sobre las líneas"), ["cols", "Líneas", "lista", {n:"Línea", c:[T1("t", "Nombre"), TX("x", "Descripción")]}], TX("pie", "Texto final")]},
    lista:{n:"Lista", q:"Viñetas, en una o dos columnas", t:"Acciones de la Seccional",
      c:[TX("intro", "Introducción"), ["items", "Viñetas, una por línea", "lineas"], ["dos", "En dos columnas", "check"]]},
    texto:{n:"Texto", q:"Subtítulos y párrafos", t:"Necesidades humanitarias potenciales",
      c:[["raya", "Línea roja bajo el título", "check"], ["bloques", "Bloques", "lista", {n:"Bloque", c:[T1("t", "Subtítulo (opcional)"), TX("x", "Texto")]}]]},
    tarjetas:{n:"Tarjetas", q:"Recuadros grises en dos columnas, por ejemplo los riesgos", t:"Riesgos identificados", c:[["items", "Tarjetas, una por línea", "lineas"]]},
    recuadro:{n:"Recomendaciones", q:"Franja azul de todo el ancho con viñetas", t:"Recomendaciones", c:[["items", "Recomendaciones, una por línea", "lineas"]]},
    cifras:{n:"Cifras", q:"Números grandes con su explicación", t:"Cifras principales", sat:"cifras", c:[["items", "Cifras", "lista", {n:"Cifra", c:[T1("n", "Cifra"), TX("t", "Qué indica")]}], TX("pie", "Nota al pie")]},
    tabla:{n:"Tabla de datos", q:"Una tabla; puede llenarse con los datos del SAT", t:"Condiciones en los municipios", sat:"datos", c:[TX("intro", "Introducción"), ["tabla", "Tabla", "tabla"], TX("pie", "Nota al pie y fuentes")]},
    cronologia:{n:"Cronología", q:"Hechos con fecha y hora; puede traer las actualizaciones de las emergencias", t:"Cronología", sat:"crono", c:[["items", "Hechos", "lista", {n:"Hecho", c:[T1("f", "Fecha y hora"), TX("x", "Texto")]}]]},
    fotos:{n:"Registro fotográfico", q:"Fotos con su descripción", t:"Registro fotográfico", sat:"fotos", c:[["fotos", "Fotos", "lista", {n:"Foto", c:[["p", "Foto", "foto"], TX("x", "Descripción")]}], TX("pie", "Nota al pie")]},
    nota:{n:"Próxima actualización", q:"Un texto en recuadro gris", t:"Próxima actualización", c:[TX("x", "Texto")]},
    firmas:{n:"Control del documento", q:"Quién elaboró, revisó y aprobó", t:"Control del documento", c:[["cols", "Personas", "lista", {n:"Persona", c:[T1("r", "Función"), T1("n", "Nombre"), T1("c", "Cargo")]}]]}};
  const COLS = ["rojo", "naranja", "celeste", "verde", "azul", "gris"];

  // ---------- one module → pieces that never split over two pages: {h, k (stays with the next one), azul} ----------
  const PROP = {vertical:420 / 620, cuadrado:1, horizontal:900 / 540};      // the height is known before the picture loads, so the pages never move
  const img = (p, ctx, alt = "", prop) => { const u = p && ctx.url(p); return u ? `<img src="${esc(u)}" alt="${esc(alt)}"${prop ? ` style="aspect-ratio:${prop.toFixed(4)}"` : ""}>` : ""; };
  function mapa(m, ctx){
    const u = img(m?.img, ctx, m?.titulo, m?.prop || PROP[m?.forma || "vertical"]), L = (m?.ley || []).filter(l => l.t);
    return `<div class="m sr-m">${u || `<div class="vac">${m?.img ? "Cargando el mapa…" : "Mapa pendiente: créelo con el mapa del SAT"}</div>`}${L.length ? `<div class="sr-ley">${L.map(l => `<span><i class="${l.p ? "p" : ""}" style="background:${esc(l.c)}"></i>${esc(l.t)}</span>`).join("")}</div>` : ""}</div>`; }
  function tabla(t){ const F = (t || []).filter(f => f.some(c => String(c).trim())); if (!F.length) return "";
    const [c, ...f] = F, otros = f.flatMap(r => r.slice(1)).filter(x => String(x).trim()), numeros = otros.length && otros.filter(x => /^[\s\d.,%+\-–−/°]*(mm|cm|m|km|ha|°C|COP)?\s*$/i.test(x) || /^(sin dato|—|-)$/i.test(x)).length >= otros.length * .6;
    return `<table class="sr-tab ${numeros ? "" : "tx"}"><thead><tr>${c.map(x => `<th>${tx(x)}</th>`).join("")}</tr></thead><tbody>${f.map(r => `<tr>${r.map(x => `<td>${tx(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`; }
  const li = x => `<div class="sr-li">${tx(x)}</div>`, pie = d => d.pie ? [{h:`<p class="sr-pie">${tx(d.pie)}</p>`}] : [];
  const dato = b => b.k === "sub" ? `<h5>${tx(b.n || b.x)}</h5>` : b.k === "cifra" ? `<div class="sr-cif"><b>${esc(b.n)}</b><div>${tx(b.x)}</div></div>` : `<p>${b.n ? `<b>${tx(b.n)}:</b> ` : ""}${tx(b.x)}</p>`;
  const cols = (a, c = "") => a?.length ? `<div class="sr-col ${c}">${a.map(x => `<div><b>${tx(x.t)}</b>${tx(x.x)}</div>`).join("")}</div>` : "";
  const DIB = {
    alerta:d => [{h:`<div class="sr-caja"><div class="sr-alto" style="margin:0">${d.num ? `<b>${esc(d.num)}</b>` : ""}<div>${tx(d.intro)}</div></div>${cols(d.cols)}</div>`}],
    mapa:(d, ctx) => { const con = d.mapa?.img || d.mapa?.enc || !(d.texto || d.tabla?.length), t = `${d.cifra ? `<div class="big"><b>${esc(d.cifra)}</b><div>${tx(d.cifrat)}</div></div>` : ""}${parrafos(d.texto).join("")}${tabla(d.tabla)}${parrafos(d.texto2).join("")}${d.nota ? `<div class="sr-nota">${tx(d.nota)}</div>` : ""}`;
      const hz = d.mapa?.forma === "horizontal"; return hz ? [{h:`<div class="sr-mt ancho">${mapa(d.mapa, ctx)}</div>`}, ...(t ? [{h:`<div class="sr-mt sin"><div class="t">${t}</div></div>`}] : []), ...pie(d)] : [{h:`<div class="sr-mt ${con ? d.cifra ? "gr" : "" : "sin"}">${con ? mapa(d.mapa, ctx) : ""}<div class="t">${t}</div></div>${d.pie ? `<p class="sr-pie">${tx(d.pie)}</p>` : ""}`}]; },
    hechos:d => [...parrafos(d.intro).map(h => ({h, k:1})), ...de2(d.fichas || []).map(f => ({h:`<div class="sr-hechos">${f.map(x => `<div><h4><i style="background:${COLORES[x.color] || COLORES.rojo}"></i>${tx(x.t)}</h4>${(x.b || []).map(dato).join("")}</div>`).join("")}</div>`})), ...(d.pie ? [{h:`<p class="sr-t"><b>${tx(d.pie)}</b></p>`}] : [])],
    acciones:d => [...parrafos(d.intro).map(h => ({h, k:1})), ...(d.grupos || []).flatMap(g => [...(g.t ? [{h:`<div class="sr-h2">${tx(g.t)}</div>`, k:1}] : []), ...(g.filas || []).map(f => ({h:`<div class="sr-fila"><b>${tx(f.t)}</b><div>${tx(f.x)}</div></div>`}))]), ...(d.pie ? [{h:`<div style="height:10px"></div>` + parrafos(d.pie).join("")}] : [])],
    estado:d => [{h:`<div class="sr-caja"><p class="sr-gran">${tx(d.gran)}</p>${d.sub ? `<p>${tx(d.sub)}</p>` : ""}${cols(d.cols, "bl")}</div>`}, ...parrafos(d.pie).map(h => ({h}))],
    lista:d => { const L = lineas(d.items), n = Math.ceil(L.length / 2); return [...parrafos(d.intro).map(h => ({h, k:1})), ...(d.dos ? [{h:`<div class="sr-2"><div>${L.slice(0, n).map(li).join("")}</div><div>${L.slice(n).map(li).join("")}</div></div>`}] : L.map(x => ({h:li(x)})))]; },
    texto:d => [...(d.raya ? [{h:`<div class="sr-raya"></div>`, k:1}] : []), ...(d.bloques || []).flatMap(b => [...(b.t ? [{h:`<div class="sr-h2">${tx(b.t)}</div>`, k:1}] : []), ...parrafos(b.x).map(h => ({h}))])],
    tarjetas:d => de2(lineas(d.items)).map(f => ({h:`<div class="sr-tar"><div>${tx(f[0])}</div><div class="${f[1] ? "" : "no"}">${tx(f[1])}</div></div>`})),
    cifras:d => { const I = d.items || [], F = []; for (let i = 0; i < I.length; i += 4) F.push(I.slice(i, i + 4)); return [...F.map(f => ({h:`<div class="sr-cifs">${f.map(x => `<div><b>${esc(x.n)}</b>${tx(x.t)}</div>`).join("")}</div>`})), ...pie(d)]; },
    tabla:d => [...parrafos(d.intro).map(h => ({h, k:1})), {h:tabla(d.tabla) || `<p class="sr-t">Tabla pendiente.</p>`}, ...pie(d)],
    cronologia:d => (d.items || []).map(x => ({h:`<div class="sr-hito"><b>${tx(x.f)}</b><div>${tx(x.x)}</div></div>`})),
    fotos:(d, ctx) => { let n = 0; return [...de2((d.fotos || []).filter(f => f.p?.p)).map((f, i) => { const u = f.map(x => ctx.url(x.p.p)), an = f.length < 2 ? [1] : i % 2 ? [62, 36] : [36, 62];      // a narrow and a wide one, alternating, as in the model
        return {h:`<div class="sr-fotos ${f.length < 2 ? "g" : ""}">${f.map((x, j) => `<div style="flex:${an[j]} 1 0;min-width:0"><div class="f" style="background-position:${esc(x.p.pos || "50% 50%")};${u[j] ? `background-image:url(${esc(u[j])})` : ""}"></div><p>Foto ${++n}. ${tx(x.x)}</p></div>`).join("")}</div>`}; }), ...(d.pie ? [{h:`<p class="sr-t">${tx(d.pie)}</p>`}] : [])]; },
    nota:d => [{h:`<div class="sr-nota">${tx(d.x)}</div>`}],
    firmas:d => [{h:`<div class="sr-firmas">${(d.cols || []).map(x => `<div>${tx(x.r)}<b>${tx(x.n)}</b>${tx(x.c)}</div>`).join("")}</div>`}]};
  function piezas(m, n, ctx){
    const d = m.d || {}, h = `<h3 class="sr-h">${n}. ${tx(m.titulo)}</h3>`;
    if (m.tipo === "recuadro") return [{h:`<div class="sr-rec">${h}${lineas(d.items).map(li).join("")}</div>`, azul:1}];
    return [{h, k:1}, ...(DIB[m.tipo]?.(d, ctx) || [])]; }

  // ---------- pages ----------
  const SVG = (w, h, vb, x) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${x}</svg>`);      // as a picture: html2canvas misplaces inline SVG
  const cab = (S, n) => `<div class="sr-cab"><b>SITREP ${dos(S.numero)}</b>${esc(S.lugar)}<img src="emblema-seccional-horizontal.png" alt="Cruz Roja Colombiana, Seccional Tolima"></div><div class="sr-c"></div><img class="sr-esq" alt="" src="${SVG(112, 112, "0 0 112 112", '<path d="M112 0V112H0Z" fill="#d9111a"/>')}"><div class="sr-num">${n}</div>`;
  const DIA = f => { const [a, m, d] = String(f || "").split("-"); return d ? `${+d} de ${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][m - 1]} de ${a}` : ""; };
  const HORA = h => { const m = /^(\d\d):(\d\d)/.exec(h || ""); return m ? `${+m[1] % 12 || 12}:${m[2]} ${+m[1] < 12 ? "a. m." : "p. m."}, hora colombiana` : ""; };
  function portada(S, ctx){
    const d = S.datos, u = d.foto?.p && ctx.url(d.foto.p), C = (d.cifras || []).filter(c => c.n || c.t).slice(0, 4);
    const p = document.createElement("div"); p.className = "sr-p sr-por"; p.dataset.m = "portada";
    p.innerHTML = `<div class="foto" style="background-position:${esc(d.foto?.pos || "50% 50%")};${u ? `background-image:url(${esc(u)})` : ""}"></div><img class="diag" alt="" src="${SVG(816, 656, "0 400 816 656", '<path d="M0 404 816 526V1056H0Z" fill="#d9111a"/><path d="M0 418 816 540V1056H0Z" fill="#0a1f4a"/>')}">
      <div class="logo"><img src="emblema-seccional-hd.png" alt="Cruz Roja Colombiana, Seccional Tolima"></div>
      <div class="tx"><p>Reporte de situación</p><h1>SITREP ${dos(S.numero)}</h1><h2>${tx(d.titulo)}</h2>${C.length ? `<div class="sr-cifs">${C.map(c => `<div><b>${esc(c.n)}</b>${tx(c.t)}</div>`).join("")}</div>` : ""}</div>
      <div class="da">${(d.dirigido || []).filter(x => x.n).slice(0, 3).map(x => `<div><span>Dirigido a</span><b>${tx(x.n)}</b>${tx(x.c)}</div>`).join("")}<div><span>Fecha y corte</span><b>${DIA(d.fecha)}</b>${HORA(d.hora)}</div></div>`;
    return p; }
  const FONDO = 1000;      // last usable line of a page, in px (below it only the red corner with the number)
  // draws the whole report inside el, at its real size; returns {paginas, largos: modules with a piece taller than a page}
  function pinta(el, S, ctx){
    el.textContent = ""; const P = [], largos = new Set(); let pg = null, c = null;
    const por = portada(S, ctx); el.append(por); P.push(por);
    // a long title or many figures: the cover text shrinks until it clears the addressees
    { const t = por.querySelector(".tx"), b = por.querySelector(".da"); let z = 27; while (t.offsetTop + t.offsetHeight > b.offsetTop - 14 && z > 17) por.querySelector("h2").style.cssText = `font-size:${--z}px;line-height:${Math.round(z * 1.26)}px;margin-bottom:${Math.max(12, z)}px`; if (t.offsetTop + t.offsetHeight > b.offsetTop) largos.add("portada"); }
    const nueva = () => { pg = document.createElement("div"); pg.className = "sr-p"; pg.innerHTML = cab(S, P.length + 1); el.append(pg); P.push(pg); c = pg.querySelector(".sr-c"); };
    const cabe = azul => c.offsetTop + c.offsetHeight <= (azul ? 1050 : FONDO);      // the blue band may use the page to its end
    let n = 0; for (const m of (S.datos.mods || []).filter(m => m.on !== false)) {
      const Z = piezas(m, ++n, ctx); if (!pg || m.pag && c.childElementCount) nueva();
      for (const z of Z) { const x = document.createElement("div"); x.className = "sr-x" + (z.azul ? " azul" : ""); x.dataset.m = m.id; if (z.k) x.dataset.k = 1; x.innerHTML = z.h; c.append(x);
        if (z.azul && c.childElementCount === 1) x.firstChild.style.marginTop = "-26px";
        if (cabe(z.azul)) continue;
        const van = [x]; let q = x.previousElementSibling; while (q?.dataset.k) { van.unshift(q); q = q.previousElementSibling; }      // headings go along
        if (q) { nueva(); van.forEach(v => c.append(v)); if (z.azul) x.firstChild.style.marginTop = "-26px"; }
        if (!cabe(z.azul)) largos.add(m.id); } }
    // the blue band goes down to the end of the page when nothing follows it
    for (const p of P) { const u = p.querySelector(".sr-c")?.lastElementChild; if (u?.matches(".azul")) { const r = u.firstChild; r.style.minHeight = 1056 - p.querySelector(".sr-c").offsetTop - u.offsetTop - r.offsetTop + u.offsetTop + "px"; } }
    return {paginas:P, largos:[...largos]}; }

  // ---------- PDF: each page as a picture, with invisible text (to search and copy) and live links over it ----------
  let libs = null;
  const trae = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("no se pudo cargar el generador de PDF; revise la conexión")); document.head.append(s); });
  async function pdf(S, ctx, avisa = () => {}){
    await (libs ||= Promise.all([trae("vendor/html2canvas-1.4.1/html2canvas.min.js"), trae("vendor/jspdf-2.5.1/jspdf.umd.min.js")]).catch(e => { libs = null; throw e; }));
    const caja = document.createElement("div"); caja.style.cssText = "position:absolute;left:-10000px;top:0;width:816px"; document.body.append(caja);
    try { const {paginas} = pinta(caja, S, ctx); await document.fonts.ready; await Promise.all([...caja.querySelectorAll("img")].map(i => i.decode().catch(() => {})));
      const doc = new jspdf.jsPDF({unit:"px", format:[816, 1056], hotfixes:["px_scaling"], compress:true}); doc.setProperties({title:`SITREP ${dos(S.numero)} ${S.lugar}`, author:"Cruz Roja Colombiana, Seccional Tolima", subject:S.datos.titulo || ""});
      for (const [i, p] of paginas.entries()) { avisa(`Página ${i + 1} de ${paginas.length}…`); if (i) doc.addPage([816, 1056]); await new Promise(r => setTimeout(r));
        const cv = await html2canvas(p, {scale:2.5, backgroundColor:"#ffffff", logging:false}); doc.addImage(cv.toDataURL("image/jpeg", .9), "JPEG", 0, 0, 816, 1056, undefined, "FAST"); cv.width = cv.height = 1;
        const O = p.getBoundingClientRect(), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), g = document.createRange(); doc.setFont("helvetica", "normal");
        for (let t; (t = w.nextNode());) for (const q of t.data.matchAll(/\S+/g)) { g.setStart(t, q.index); g.setEnd(t, q.index + q[0].length); const r = g.getBoundingClientRect(), s = q[0].replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").replace(/[^\x20-\xff]/g, ""); if (!s || !r.width) continue;
          doc.setFontSize(r.height * .62); doc.text(s + " ", r.left - O.left, r.bottom - O.top - r.height * .26, {renderingMode:"invisible"}); }
        for (const a of p.querySelectorAll("a[href]")) for (const r of a.getClientRects()) doc.link(r.left - O.left, r.top - O.top, r.width, r.height, {url:a.href}); }
      return doc.output("blob"); } finally { caja.remove(); } }

  return {TIPOS, COLORES, COLS, pinta, pdf, esc, tx, lineas, dos, DIA, HORA};
})();
