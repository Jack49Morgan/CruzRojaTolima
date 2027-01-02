// ⬇ Bajar imagen (tablero, con sesión iniciada; Jack 2026-12-29): una lámina sencilla del mapa, con el mismo aspecto de
// «Visualización de datos», en la que la persona elige título, textos, capas, leyendas, cifras, tamaño y fondo. Reemplaza a 📷.
//  · LaminaTablero.iniciar(map, ctx) pone los botones; ctx = lo que la página sabe (estaciones, capas, límites, fuentes…, ver index.html).
//  · captura(): el mapa del tablero se acomoda por un momento, detrás de la ventana, al tamaño y encuadre de la lámina; MapExport.render dibuja
//    sus capas y luego vuelve a como estaba. Los límites, las estaciones de lluvia, los nombres y las leyendas se dibujan aquí, nítidos.
//  · El Visor de lluvia 3D usa este mismo editor (Jack 2026-12-31): LaminaTablero.preparar(map, ctx) con ctx.propio; ver lamina-visor.js. Allí cada capa trae
//    su título, fecha, fuente y leyenda, y ctx.captura toma la foto del mapa (MapLibre), en 2D o en 3D. Sin ctx.propio todo es como en el tablero.
//  · Una capa nueva sale sola con su leyenda. CAPAS le da un título mejor y dice de qué fecha son sus datos.
"use strict";
const LaminaTablero = (() => {
  const F = `"IBM Plex Sans",system-ui,sans-serif`, FC = `"IBM Plex Sans Condensed","IBM Plex Sans",sans-serif`, TAU = Math.PI * 2, M = 64;
  const FORMATOS = {vertical:[1200, 1500, "Vertical 4:5"], cuadrado:[1200, 1200, "Cuadrado"], historia:[1200, 2133, "Historia 9:16"], horizontal:[1800, 1200, "Horizontal 3:2"]};
  // lluvia: un color por clase de la escala del tablero (0, 0–10, 10–30, 30–50, más de 50 mm)
  const TEMAS = {
    noche:{n:"Noche", bg:"#0a0f1b", fg:"#f8f9fc", mut:"#a3adbf", tenue:"#8590a5", linea:"#3a4660", borde:"#8fa0c0", acento:"#7fe0f2", tierra:"#172034", ficha:"#e9edf5", lluvia:["#172034", "#2f57cf", "#5b9bff", "#a6ecf2", "#ffffff"]},
    papel:{n:"Papel", bg:"#ffffff", fg:"#142033", mut:"#55627a", tenue:"#66728a", linea:"#b9c3d2", borde:"#5c6b84", acento:"#c8102e", tierra:"#eef1f5", ficha:"#ffffff", lluvia:["#ffffff", "#bcd7f0", "#6fa8dc", "#2a63b0", "#0b2a5b"]}};
  const PRINCIPALES = ["Ibagué", "Honda", "Líbano", "Espinal", "El Espinal", "Melgar", "Chaparral", "Planadas", "Natagaima", "Cajamarca", "Purificación", "Rioblanco"];
  const $$ = (s, r = document) => [...r.querySelectorAll(s)], esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
  const limpio = e => (e?.innerText || e?.textContent || "").replace(/\s+/g, " ").trim();
  const HORA = {hour:"2-digit", minute:"2-digit", hourCycle:"h23"}, DIA = {day:"numeric", month:"long", year:"numeric"};
  const fecha = (d, o) => new Date(d).toLocaleString("es-CO", {timeZone:"America/Bogota", ...o});
  const conHora = d => `${fecha(d, DIA)}, ${fecha(d, HORA)}`;
  let map = null, X = null;
  // Mercator con el mundo de 256 unidades: lo mismo que map.project(…, 0) de Leaflet
  const pr = (la, lo) => ({x:(lo + 180) / 360 * 256, y:(1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) * 128}), despr = (x, y) => ({lat:Math.atan(Math.sinh(Math.PI * (1 - y / 128))) * 180 / Math.PI, lng:x / 256 * 360 - 180});

  // ---------- qué dice cada capa: t = título, c = de cuándo son los datos (se lee de lo que el tablero muestra en ese momento) ----------
  const caja = (id, re, f = m => m[1]) => () => { const m = limpio(document.getElementById(id)).match(re); return m ? f(m) : ""; };
  const diaDe = id => () => { const b = $$(`#${id} button[aria-pressed]`).filter(b => /^(Hoy|Mañana|(lun|mar|mié|jue|vie|sáb|dom)\.? \d+)$/i.test(limpio(b))), i = b.findIndex(x => x.getAttribute("aria-pressed") === "true");
    return i < 0 ? "" : `pronóstico para el ${fecha(Date.now() + i * 864e5, DIA)}`; };
  const goes = () => { const t = X.goes?.(); return t ? `imagen del ${conHora(t)}` : ""; };
  const CAPAS = {
    est:{t:"Lluvia de las últimas 24 horas", c:() => `24 horas hasta el ${conHora(X.hasta())}`}, davis:{t:"Estaciones Davis"}, alert:{t:"Nivel de los ríos frente al umbral del IDEAM"},
    cap:{t:"Alertas oficiales del IDEAM", f:"Alertas: IDEAM (CAP)"}, "sat-ir":{f:"Nubes: GOES-19 (NOAA), banda 13, NASA GIBS", t:"Temperatura del tope de las nubes", c:caja("satinfo", /infrarrojo.*?imagen de (\d\d:\d\d)/, m => `imagen de las ${m[1]}, hora de Colombia`)},
    "goes-tasa":{t:"Lluvia estimada por satélite", c:goes}, "goes-dsr":{t:"Radiación solar en el suelo", c:goes},
    "sat-acum":{f:"Lluvia: GPM IMERG (NASA)", t:"Lluvia acumulada estimada por satélite", c:() => { const m = limpio(document.querySelector(".acleg .acwhen")).match(/Del (.+? \d\d:\d\d) al (.+? \d\d:\d\d)/); return m ? `del ${m[1]} al ${m[2]}` : ""; }},
    emb:{t:"Volumen útil de los embalses"}, calor:{t:"Índice de calor máximo por municipio", c:diaDe("calorinfo")}, bulbo:{t:"Bulbo húmedo máximo por municipio", c:diaDe("bulboinfo")}, uv:{t:"Índice UV máximo por municipio", c:diaDe("uvinfo")},
    focos:{t:"Focos de calor detectados por satélite", c:caja("hsinfo", /Del (\d\d\/\d\d\/\d{4} \d\d:\d\d) al (\d\d\/\d\d\/\d{4} \d\d:\d\d)/, m => `del ${m[1]} al ${m[2]}`)}, cam:{t:"Cámaras de los volcanes"},
    idf:{f:"Pronóstico: IDEAM", t:"Lluvia pronosticada por el IDEAM", c:caja("idfinfo", /válido del (.+?) al (.+?) \(/, m => `del ${m[1]} al ${m[2]}`)}, fc:{t:"Lluvia pronosticada por municipio", c:() => "próximas 24 horas"}, suelo:{t:"Humedad del suelo por municipio"},
    slide:{t:"Riesgo orientativo de deslizamiento por municipio", c:() => "próximas 72 horas"}, glofas:{t:"Caudal pronosticado del río Magdalena"}, fwi:{t:"Peligro meteorológico de incendio", c:diaDe("fwinfo")},
    salud:{t:"Hospitales y prestadores de salud"}, vias:{t:"Vías"}, cierres:{t:"Cierres viales"}, equi:{t:"Edificios públicos y equipamientos"}, relieve:{t:"Relieve"}, sgc:{t:"Amenaza por movimientos en masa"}, inu:{t:"Zonas inundadas en años de La Niña"}, cuencas:{f:"Cuencas y ríos: CORTOLIMA (POMCA)", t:"Cuencas y ríos"},
    eq:{t:"Sismos de magnitud 4 o más", c:caja("eqinfo", /entre el (\S+) y el (\S+):/, m => `del ${m[1]} al ${m[2]}`)}, movmasa:{t:"Movimientos en masa registrados"}, volc:{t:"Alerta volcánica"}, ver:{t:"Veredas"},
    spi:{t:"Sequía o exceso de lluvia en tres meses (SPI)", c:caja("spiinfo", /CHIRPS, ([^)]+)\)/)}, luces:{f:"Luces: NASA Black Marble", t:"Luces de la noche", c:() => map._luces?.() || ""}, bosque:{f:"Bosque: Global Forest Change (Universidad de Maryland); biomasa: WHRC", t:() => { const m = limpio(document.querySelector("#bosqueinfo [data-bmodo][aria-pressed=true]")); return /^%/.test(m) ? "Porcentaje de bosque perdido por municipio" : /^Hect/.test(m) ? "Hectáreas de bosque perdidas por municipio" : "Bosque y biomasa por municipio"; }, c:caja("bosqueinfo", /(2001–2025)/)}, inc:{t:"Emergencias registradas"}};
  const FONDO = new Set(["est", "davis", "alert", "inc", "rep", "ubic"]);      // vienen encendidas: solo son el tema si no hay otra capa
  const dato = c => X.propio ? c : CAPAS[c.id] || {}, deFondo = c => X.propio ? !!c.fondo : FONDO.has(c.id);
  const nombreDe = c => X.propio ? (typeof c.t === "function" ? c.t(visibles()) : c.t) : (t => typeof t === "function" ? t() : t)(CAPAS[c.id]?.t) || (/^seg/.test(c.id) ? "Alertas tempranas de la Defensoría" : c.nombre.replace(/\([^)]*\)/g, "").replace(/^[^\p{L}\d]+/u, "").trim());

  // ---------- leyendas: se leen de las que el tablero tiene sobre el mapa (abiertas o plegadas) ----------
  const DE_TITULO = [["Alertas IDEAM", "cap"], ["nubes", "sat-ir"], ["Lluvia acumulada", "sat-acum"], ["Pronóstico IDEAM", "idf"], ["Peligro meteorológico", "fwi"], ["Seguridad", "seg"], ["Vías", "vias"], ["Cierres", "cierres"], ["Edificios públicos", "equi"],
    ["movimientos en masa", "sgc"], ["inundado", "inu"], ["Cuencas", "cuencas"], ["Fotos de dron", "oam"]];
  const DE_BASE = [["Estaciones Davis", "davis"], ["Nivel del río", "alert"], ["Emergencias", "inc"], ["Reportes", "rep"], ["Equipo", "ubic"]];
  const MUESTRA = ".sw,.csw,.ico,svg,.gpk>i,.oamp,.shdot,img";
  const color = s => { const m = String(s).match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi); return m || []; };
  async function muestra(e){
    if (!e) return null; const cs = getComputedStyle(e);
    if (e.matches(".sw,.csw,.gpk>i,.shdot") && !e.matches("svg")) { const g = color(cs.backgroundImage), b = +cs.borderTopWidth.replace("px", "") > 0 && cs.borderTopStyle !== "none" ? cs.borderTopColor : null; return {g:g.length ? g : [cs.backgroundColor], borde:b, raya:cs.borderTopStyle === "dashed", punto:e.matches(".dot,.shdot,.gpk>i")}; }
    const r = e.getBoundingClientRect(); if (!r.width) return null; try { return {im:await MapExport.render(e, 4, undefined, "transparent"), w:r.width, h:r.height}; } catch { return null; } }
  async function filasDe(raiz){
    const filas = [], notas = [];
    const fk = raiz.querySelector(".fkey"); if (fk) { let u = null; for (const n of fk.childNodes) { const t = n.textContent.replace(/·/g, "").trim();
      if (n.nodeType === 1 && n.matches("i,.fsq")) { u = {m:await muestraFoco(n), t:""}; filas.push(u); } else if (t && n.nodeType === 3 && u) { u.t = (u.t + " " + t).trim(); } else if (t) notas.push(t[0].toUpperCase() + t.slice(1)); } return {filas:filas.filter(f => f.t), notas}; }
    const R = $$(".r", raiz); for (const d of R.length ? R : [...raiz.children].filter(d => d.tagName === "DIV" && !d.matches(".hd,.sub,.ft"))) {
      if (d.closest(".cup,.isbody,.cuz-w")) continue; const s = d.querySelector(MUESTRA), k = d.cloneNode(true), q = k.querySelector(MUESTRA); q?.remove(); k.querySelectorAll("button,input").forEach(b => b.remove()); k.querySelectorAll("br").forEach(b => b.replaceWith(": "));
      const t = k.textContent.replace(/\s+/g, " ").replace(/ ?desde zoom \d+| \((?:al acercar)\)/g, "").replace(/: tóquelo.*$/, "").trim(); if (t) s ? filas.push({m:await muestra(s), t}) : notas.push(t); }
    for (const n of $$(".ft", raiz)) { const t = limpio(n).replace(/Toque [^.]*\.\s*/, "").replace(/©.*$/, "").trim(); if (t && t.length < 200) notas.push(t); }
    return {filas, notas}; }
  const muestraFoco = async n => n.matches("i") ? muestraColor(n) : {im:await MapExport.render(n, 4, undefined, "transparent"), w:n.getBoundingClientRect().width || 10, h:n.getBoundingClientRect().height || 10};
  const muestraColor = n => ({g:[getComputedStyle(n).backgroundColor], punto:true});
  async function leerLeyendas(ids){
    const L = {}, con = map.getContainer(), tocados = [], abre = e => { if (e.classList.contains("min")) { e.classList.remove("min"); tocados.push(e); } };
    const dock = con.querySelector(".leydock"), oculto = dock?.hidden; if (dock) dock.hidden = false;
    try {
      for (const d of dock ? [...dock.children] : []) { const t = limpio(d.querySelector(".iropen")) || d.querySelector(".iropen")?.textContent || "", cid = d.dataset.capa || DE_TITULO.find(([k]) => t.includes(k))?.[1]; if (!cid) continue;
        const id = cid === "seg" ? ids.find(i => /^seg/.test(i)) : cid; if (!id || !ids.includes(id)) continue; abre(d); const h = d.querySelector(".hd")?.cloneNode(true); h?.querySelectorAll("button").forEach(b => b.remove()); if (d.matches(".maplegend")) h?.querySelectorAll("span").forEach(e => e.prepend(", "));
        L[id] = {t:(h?.textContent || t).replace(/\s+/g, " ").replace(/ ,/g, ",").replace(/^[^\p{L}\d]+/u, "").trim(), ...await filasDe(d.querySelector(".leyc") || d)}; }
      const b = con.querySelector(".leybase"); if (b) { const mas = b.querySelector(".lbmas"), a0 = mas.open, h0 = b.hidden, m0 = mas.hidden; b.hidden = mas.hidden = false; abre(b); mas.open = true;
        for (const p of $$(".lbp>[data-p]", b)) { const t = p.querySelector("b").textContent, id = DE_BASE.find(([k]) => t.startsWith(k))?.[1]; if (id && ids.includes(id)) { const h = p.hidden; p.hidden = false; L[id] = {t, ...await filasDe(p)}; p.hidden = h; } }
        mas.open = a0; b.hidden = h0; mas.hidden = m0; }
    } finally { tocados.forEach(e => e.classList.add("min")); if (dock) dock.hidden = oculto; }
    for (const k in L) if (!L[k].filas.length) delete L[k];
    return L; }

  // ---------- lo elegido ----------
  const INFO = [["fecha", "De cuándo son los datos"], ["fuente", "Fuente"], ["mun", "Límites de los municipios"], ["norte", "Flecha del norte"], ["escala", "Escala"], ["emblema", "Emblema y nombre de la Cruz Roja Seccional Tolima"]].filter(q => q[0] !== "emblema" || !SinLogos.on);
  const CIFRAS = {lluviaMax:"Mayor lluvia en 24 horas", conLluvia:"Estaciones con lluvia", rios:"Ríos sobre el umbral de alerta", tempMax:"Temperatura más alta", tempMin:"Temperatura más baja", emerg:"Emergencias abiertas"};
  let GUARDA = "satTolima.lamina"; const o = {formato:"vertical", tema:"noche", fondo:"sencillo", zona:"tolima", nombres:"principales", est:"numero", secas:true, estNombres:"altas", alertas:true, ley:"lado",
    info:{fecha:true, fuente:true, mun:true, norte:false, escala:false, emblema:true}, lejos:"1", cifras:{}, capas:{}, leyendas:{}, leyT:{}, titulo:null, sub:null, que:null, fuente:null};
  const FIJOS = ["formato", "tema", "fondo", "nombres", "est", "secas", "estNombres", "alertas", "ley", "info"];   // se recuerdan de una vez a otra; los textos y capas no
  const recuerda = () => { try { const g = JSON.parse(localStorage.getItem(GUARDA) || "{}"); for (const k of FIJOS) if (typeof g[k] === typeof o[k]) o[k] = k === "info" ? {...o.info, ...g.info} : g[k]; if (!FORMATOS[o.formato]) o.formato = "vertical"; if (!TEMAS[o.tema]) o.tema = "noche"; } catch { /* sin memoria */ } };
  const guarda = () => { try { localStorage.setItem(GUARDA, JSON.stringify(Object.fromEntries(FIJOS.map(k => [k, o[k]])))); } catch { /* sin memoria */ } };
  let CA = [], LE = {}, vista0 = null, donde = null;      // capas encendidas, sus leyendas y lo que se veía al abrir
  const visibles = () => CA.filter(c => o.capas[c.id]), tema = () => visibles().filter(c => !deFondo(c));
  const sitioDe = s => X.nombre(s).replace(/ - (AUT|CON)\b.*$/i, "");
  // capas que llenan zonas: los límites van encima. Si solo hay puntos, los límites van debajo y los puntos salen más grandes
  const llenan = () => o.fondo === "mapa" || X.propio && visibles().some(c => c.llena) || !X.propio && visibles().some(c => /^(goes|sat|seg)|^(cap|calor|bulbo|uv|idf|fc|suelo|slide|fwi|spi|bosque|relieve|sgc|inu|cuencas|ver|vias|oam|imgsat)$/.test(c.id));
  // en Noche, una capa que llena zonas va sobre el Tolima en claro: así sus colores son los de la leyenda
  const enZona = s => { if (s.vec || !isFinite(s.lat) || !isFinite(s.lon)) return false; return o.zona === "tolima" ? true : o.zona === "vista" ? (X.enVista ? X.enVista(s.lat, s.lon) : s.lon >= vista0[0] && s.lat >= vista0[1] && s.lon <= vista0[2] && s.lat <= vista0[3]) : X.mun(s) === o.zona; };
  const hE = () => { const h = X.horas?.() ?? 24; return h === 1 ? "la última hora" : `${h} horas`; }, hC = () => `${X.horas?.() ?? 24} h`;
  const lluvias = () => X.estaciones().filter(enZona).filter(s => !X.dudosa(s) && s.status !== "off" && s.today != null);
  const lugarT = () => o.zona === "tolima" ? " en el Tolima" : o.zona === "vista" ? "" : ` en ${o.zona}`;
  const uno = L => { const t = L.map(nombreDe).filter((x, i, a) => a.indexOf(x) === i); return t.length < 2 ? t[0] || "" : (m => t[0] + t.slice(1, -1).map(q => ", " + m(q)).join("") + " y " + m(t.at(-1)))(q => q.replace(/^\p{Lu}(?=\p{Ll})/u, x => x.toLowerCase())); };
  function automaticos(){
    const T = tema(), P = T.length ? T : X.propio && visibles().some(c => c.prim) ? visibles().filter(c => c.prim).slice(0, 1) : visibles().filter(c => c.id === "est").concat(visibles().filter(c => c.id !== "est")).slice(0, 1), t = uno(P);
    const cu = P.map(c => [c, dato(c).c?.() || ""]).filter(q => q[1]), dis = [...new Set(cu.map(q => q[1]))];
    const que = !P.length ? fecha(Date.now(), DIA) : !cu.length ? P.some(c => dato(c).c) ? "" : `Consultado el ${conHora(Date.now())}` : dis.length === 1 && cu.length === P.length ? dis[0][0].toUpperCase() + dis[0].slice(1) : cu.map(([c, q]) => `${nombreDe(c)}: ${q}`).join(" · ");
    let sub = ""; if (P.length === 1 && P[0].id === "est" && !o.cifras.conLluvia || visibles().some(c => c.id === "est") && T.length) { const L = lluvias(), n = L.filter(s => s.today >= 1).length;
      sub = !L.length ? "Ninguna estación tiene dato de lluvia en esta zona." : `${T.length ? "Estaciones del IDEAM: " : ""}${n ? `${n} de ${L.length} ${L.length === 1 ? "estación midió" : "estaciones midieron"} 1 mm o más` : L.length === 1 ? "la estación midió menos de 1 mm" : `ninguna de las ${L.length} estaciones midió 1 mm o más`}${T.length ? ` en ${hE()}` : ""}.`; sub = sub[0].toUpperCase() + sub.slice(1); }
    const fu = [...new Set([...visibles().map(c => X.propio ? c.f || "" : X.fuente(c.id, o.info.emblema && !SinLogos.on) || CAPAS[c.id]?.f || ""), o.fondo === "mapa" || X.en3d?.() ? "Mapa base: " + X.base().src : "", X.propio ? X.dibujo(visibles().map(c => c.id)) : ""].filter(Boolean))].join(". ");
    return {titulo:t ? t + (/Tolima/.test(t) ? "" : lugarT()) : "Tolima", sub, que, fuente:fu ? `Fuente · ${fu}.` : ""}; }
  const textos = () => { const a = automaticos(); return Object.fromEntries(["titulo", "sub", "que", "fuente"].map(k => [k, o[k] ?? a[k]])); };
  function cifras(){
    const L = lluvias(), S = X.estaciones().filter(enZona), C = {}, mx = L.reduce((a, b) => !a || b.today > a.today ? b : a, null), t = S.filter(s => s.temp != null && s.status !== "odd" && s.status !== "off"), sitio = s => `${sitioDe(s)}, ${X.mun(s)}`;
    if (mx?.today > 0) C.lluviaMax = [num(mx.today, 1), "mm", `Mayor lluvia en ${hC()}`, sitio(mx)];
    if (L.length) C.conLluvia = [String(L.filter(s => s.today >= 1).length), `de ${L.length}`, "Estaciones con lluvia", `1 mm o más en ${hC()}`];
    if (o.zona === "tolima") { const r = X.rios(); if (r?.total) C.rios = [String(r.alerta.length), `de ${r.total}`, "Ríos sobre el umbral", r.alerta.slice(0, 2).join(", ") || "ninguno en alerta"]; const e = X.emergencias?.(); if (e != null) C.emerg = [String(e), "", "Emergencias abiertas", fecha(Date.now(), DIA)]; }
    if (t.length) { const a = t.reduce((p, q) => q.temp > p.temp ? q : p), b = t.reduce((p, q) => q.temp < p.temp ? q : p); C.tempMax = [num(a.temp, 1), "°C", "Más alta, último dato", sitio(a)]; C.tempMin = [num(b.temp, 1), "°C", "Más baja, último dato", sitio(b)]; }
    return X.masCifras ? {...C, ...X.masCifras(o.zona)} : C; }
  const LISTA = () => X.cifras || CIFRAS;
  function leyendas(){
    const L = []; for (const c of visibles()) { if (o.leyendas[c.id] === false) continue; let l = LE[c.id];
      if (c.id === "est") { const T = TEMAS[o.tema], hay = new Set(lluvias().map(s => clase(s.today))); l = {t:`${X.propio ? "Estaciones: lluvia" : "Lluvia"} en ${hE()}, mm`, filas:X.clases.map((b, i) => ({m:{g:[T.lluvia[i]], borde:i ? null : T.borde, punto:true}, t:i ? b.short : "0", i})).filter(f => f.i || (o.secas && (hay.has(0) || o.zona !== "tolima"))), notas:[]};
        if (o.secas && X.estaciones().some(s => enZona(s) && !X.dudosa(s) && (s.status === "off" || s.today == null) && !s.soloRio)) l.filas.push({m:{g:["transparent"], borde:T.tenue, raya:true, punto:true}, t:"Sin dato"}); }
      if (l) L.push({id:c.id, ...l, t:o.leyT[c.id] ?? l.t}); } return L; }
  // Alertas del IDEAM: el tipo va escrito junto a cada municipio (Jack 2026-12-30). Las que vienen por zonas (cuencas) lo llevan en la zona
  const TIPO = {inc:"Incendios"}, ORDEN = {roja:0, naranja:1, amarilla:2}, tipoDe = a => TIPO[a.tipo] || a.ev, conTipo = () => o.alertas && !!o.capas.cap;
  function alertasMapa(){
    const al = conTipo() && CA.find(c => c.id === "cap")?.layer.alertas?.() || [], por = new Map(), Z = [];
    for (const a of al) { if (a.zona) { if (a.poly?.length) Z.push(a); } else for (const m of a.mun) (por.get(m) || por.set(m, []).get(m)).push(a); }
    const M_ = X.geo().mun.features.filter(f => por.has(f.properties.n)).map(f => { const as = por.get(f.properties.n), var_ = new Set(as.map(a => a.nivel)).size > 1;
      return {n:f.properties.n, g:f.geometry, rk:Math.min(...as.map(a => ORDEN[a.nivel] ?? 3)), L:[...new Set(as.map(a => tipoDe(a) + (var_ ? ` (${a.nivel})` : "")))]}; });
    return M_.concat(Z.map(a => ({n:"", poly:a.poly, rk:ORDEN[a.nivel] ?? 3, L:[tipoDe(a)]}))); }
  // el punto de adentro más lejos del borde: ahí se lee mejor de qué municipio es el texto
  const enAnillos = (x, y, A) => { let d = false; for (const r of A) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [p, q] = r[j]; if ((b > y) !== (q > y) && x < (p - a) * (y - b) / (q - b) + a) d = !d; } return d; };
  function centro(A, D){      // D: además, dentro del Tolima (las zonas siguen en otros departamentos)
    const V = A.flat(), xs = V.map(v => v[0]), ys = V.map(v => v[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0; let m = [x0 + w / 2, y0 + h / 2], md = -1;
    for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) { const x = x0 + w * i / 16, y = y0 + h * j / 16; if (!enAnillos(x, y, A) || D && !enAnillos(x, y, D)) continue; let d = 1e9; for (const [a, b] of V) d = Math.min(d, (a - x) ** 2 + ((b - y) * 1.6) ** 2); if (d > md) { md = d; m = [x, y]; } }
    return D && md < 0 ? null : m; }
  const clase = v => X.clases.findIndex(b => v <= b.max);

  // ---------- pincel ----------
  function pincel(c, W, H, T){ const P = {c, W, H, T};
    P.t = (s, x, y, q = {}) => { c.font = `${q.w || 400} ${q.s || 20}px ${q.f || F}`; c.textAlign = q.a || "left"; c.textBaseline = "alphabetic"; if (q.halo) { c.lineJoin = "round"; c.lineWidth = q.halo; c.strokeStyle = q.hc || T.bg; c.strokeText(s, x, y); } c.fillStyle = q.c || T.fg; c.fillText(s, x, y); };
    P.an = (s, q = {}) => { c.font = `${q.w || 400} ${q.s || 20}px ${q.f || F}`; return c.measureText(s).width; };
    P.r = (x, y, w, h, col, r = 0) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
    P.parte = (s, ancho, q) => { const L = []; for (const p of String(s).split("\n")) { let l = ""; for (const w of p.split(/ +/)) { if (l && P.an(l + " " + w, q) > ancho) { L.push(l); l = w; } else l = l ? l + " " + w : w; } L.push(l); } return L; };
    return P; }
  function pintaMuestra(P, m, x, y, f){ const {c, T} = P, w = 28 * f, h = 18 * f; if (!m) return;
    if (m.im) { const e = Math.min(w / m.w, 24 * f / m.h, 1.5 * f), iw = m.w * e, ih = m.h * e; if (T.bg !== "#ffffff") P.r(x - 2 * f, y - 13 * f, w + 4 * f, 26 * f, T.ficha, 5 * f); c.drawImage(m.im, x + (w - iw) / 2, y - ih / 2, iw, ih); return; }
    c.save(); c.beginPath(); m.punto ? c.arc(x + w / 2, y, 9.5 * f, 0, TAU) : c.roundRect(x, y - h / 2, w, h, 3 * f); if (m.g.length > 1) { const g = c.createLinearGradient(x, 0, x + w, 0); m.g.forEach((q, i) => g.addColorStop(i / (m.g.length - 1), q)); c.fillStyle = g; } else c.fillStyle = m.g[0]; c.fill();
    if (m.borde || !m.punto) { if (m.raya) c.setLineDash([4 * f, 3 * f]); c.lineWidth = 1.6 * f; c.strokeStyle = m.borde || (T.bg === "#ffffff" ? "#0002" : "#fff3"); c.stroke(); } c.restore(); }
  // leyendas una debajo de otra (ancho w); con pinta = false solo mide
  function columna(P, L, x, y, w, f, pinta){ const {T} = P, y0 = y; for (const l of L) {
      if (l.t) for (const q of P.parte(l.t, w, {s:21 * f, w:600})) { if (pinta) P.t(q, x, y + 20 * f, {s:21 * f, w:600}); y += 27 * f; } y += 7 * f;
      for (const r of l.filas) { const q = P.parte(r.t, w - 40 * f, {s:19 * f}); if (pinta) { pintaMuestra(P, r.m, x, y + 14 * f, f); q.forEach((s, i) => P.t(s, x + 40 * f, y + 20.5 * f + i * 24 * f, {s:19 * f, c:T.mut})); } y += Math.max(1, q.length) * 24 * f + 7 * f; }
      for (const n of l.notas) for (const s of P.parte(n, w, {s:16 * f})) { if (pinta) P.t(s, x, y + 15 * f, {s:16 * f, c:T.tenue}); y += 21 * f; } y += 24 * f; } return y - y0 - (L.length ? 24 * f : 0); }
  // leyendas a lo ancho, debajo del mapa
  function renglones(P, L, x, y, w, f, pinta){ const {T} = P, y0 = y; for (const l of L) { if (l.t) { if (pinta) P.t(l.t, x, y + 20 * f, {s:21 * f, w:600}); y += 33 * f; } let cx = x;
      for (const r of l.filas) { const a = Math.min(w, 38 * f + P.an(r.t, {s:19 * f})); if (cx > x && cx + a > x + w) { cx = x; y += 32 * f; } if (pinta) { pintaMuestra(P, r.m, cx, y + 14 * f, f); P.t(P.parte(r.t, w - 38 * f, {s:19 * f})[0], cx + 38 * f, y + 20.5 * f, {s:19 * f, c:T.mut}); } cx += a + 26 * f; } y += 34 * f;
      for (const n of l.notas) for (const s of P.parte(n, w, {s:16 * f})) { if (pinta) P.t(s, x, y + 14 * f, {s:16 * f, c:T.tenue}); y += 21 * f; } y += 14 * f; } return y - y0 - (L.length ? 14 * f : 0); }

  // ---------- diseño: dónde va cada parte; no dibuja el mapa ----------
  function diseno(P, lg, pinta){
    const {c, W, H, T} = P, hz = W > H, an = hz ? 800 : W - 2 * M, X_ = textos(), junto = s => s.replace(/(\d) (?=(°C|mm|%|m|h)(?![\p{L}\d]))/gu, "$1\u00a0"); let y = M;
    if (pinta) { c.fillStyle = T.bg; c.fillRect(0, 0, W, H); }
    if (o.info.fecha && X_.que) { let q = P.parte(X_.que, an, {s:23, w:600}); for (const l of q.slice(0, 2)) { if (pinta) P.t(l, M, y + 18, {s:23, w:600, c:T.acento}); y += 31; } y += 6; }
    if (X_.titulo) { let s = 58, q = P.parte(junto(X_.titulo), an, {s, w:700}); while ((q.length > (hz ? 4 : 3) || q.some(l => P.an(l, {s, w:700}) > an)) && s > 32) { s -= 3; q = P.parte(junto(X_.titulo), an, {s, w:700}); } if (q.length > 1) for (let z = s - 2; z >= 44; z -= 2) { const p = P.parte(junto(X_.titulo), an, {s:z, w:700}); if (p.length < q.length) { s = z; q = p; break; } } for (const l of q) { if (pinta) P.t(l, M, y + s * .82, {s, w:700}); y += s * 1.15; } y += 6; }
    if (X_.sub) { for (const l of P.parte(junto(X_.sub), an, {s:25})) { if (pinta) P.t(l, M, y + 23, {s:25, c:T.mut}); y += 33; } y += 4; }
    const D = cifras(), K = Object.keys(LISTA()).filter(k => o.cifras[k] && D[k]);
    if (K.length) { y += 14; const n = Math.min(K.length, 3), cw = (an + 24) / n, z = K.length > n ? 2 : 1; for (let i = 0; i < K.length; i++) { const [v, u, t, d] = D[K[i]], cx = M + (i % n) * cw, cy = y + Math.floor(i / n) * 146; if (!pinta) continue;
        c.fillStyle = T.linea; c.fillRect(cx, cy, cw - 24, 2); P.t(t, cx, cy + 30, {s:19, c:T.mut}); P.t(v, cx, cy + 86, {s:56, w:600, f:FC}); P.t(u, cx + P.an(v, {s:56, w:600, f:FC}) + 8, cy + 86, {s:24, c:T.mut}); P.parte(d, cw - 34, {s:18}).slice(0, 1).forEach(s => P.t(s, cx, cy + 114, {s:18, c:T.mut})); } y += 146 * z - 12; }
    // pie: fuente a la izquierda, emblema a la derecha
    const eh = 118, ew = lg ? eh * lg.width / lg.height : 0, con = o.info.emblema && !SinLogos.on && lg, osc = T.bg !== "#ffffff", ex = hz ? M : W - M - ew - (osc ? 24 : 0), ey = H - 46 - eh - (osc ? 20 : 0); if (con && pinta) { if (osc) P.r(ex, ey, ew + 24, eh + 20, "#fff", 10); c.drawImage(lg, ex + (osc ? 12 : 0), ey + (osc ? 10 : 0), ew, eh); }
    const fl = o.info.fuente && X_.fuente ? P.parte(junto(X_.fuente), hz ? an - (con ? ew + 60 : 0) : (con ? ex - 36 : W - M) - M, {s:17}) : [], fx = hz && con ? M + ew + 60 : M, f0 = H - 50 - (fl.length - 1) * 23; if (pinta) fl.forEach((l, i) => P.t(l, fx, f0 + i * 23, {s:17, c:T.tenue}));
    const b = {x0:M, y0:y + 20, x1:W - M, y1:Math.min(con ? ey : H - 40, fl.length ? f0 - 18 : H - 40) - 22}, L = leyendas(), reg = o.info.norte || o.info.escala; let falta = false;
    if (hz) { const alto = b.y1 - b.y0; let f = 1.15; while (renglones(P, L, M, 0, an, f, false) > alto && f > .6) f -= .04; if (renglones(P, L, M, 0, an, f, false) > alto) falta = true; if (pinta) { c.save(); c.beginPath(); c.rect(0, b.y0, M + an, alto + 10); c.clip(); renglones(P, L, M, b.y0 + 4, an, f, true); c.restore(); } return {x0:M + an + 50, y0:M, x1:W - M, y1:H - M, falta}; }
    if (o.ley === "abajo" && L.length) { let f = 1.05, h; while ((h = renglones(P, L, M, 0, an, f, false)) > (b.y1 - b.y0) * .36 && f > .7) f -= .05; if (h > (b.y1 - b.y0) * .6) falta = true; b.y1 -= h + 20; if (pinta) renglones(P, L, M, b.y1 + 20, an, f, true); }
    if (o.ley === "lado" && (L.length || reg)) { const cw = 290, alto = b.y1 - b.y0 - (reg ? 90 : 0); let f = 1.05; while (columna(P, L, M, 0, cw, f, false) > alto && f > .6) f -= .04; if (columna(P, L, M, 0, cw, f, false) > alto) falta = true; if (pinta) { c.save(); c.beginPath(); c.rect(0, b.y0 - 10, W, alto + 14); c.clip(); columna(P, L, M, b.y0 + 4, cw, f, true); c.restore(); } b.x0 += cw + 30; b.reg = [M, b.y1 - 14]; }
    b.falta = falta; return b; }

  // ---------- encuadre: qué pedazo de mapa llena la caja b ----------
  const caja0 = g => { let a = [180, 90, -180, -90]; for (const p of g.type === "Polygon" ? [g.coordinates] : g.coordinates) for (const [x, y] of p[0]) a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; return a; };
  function lugar(b){
    const geo = X.geo(), w = b.x1 - b.x0, h = b.y1 - b.y0; if (X.en3d?.()) return {d3:true, z:0, s:1, c:{lat:0, lng:0}, w, h};      // en 3D el encuadre lo hace la captura
    let B; if (o.zona === "vista") B = vista0; else { const fs = o.zona === "tolima" ? geo.dep.features || [geo.dep] : geo.mun.features.filter(f => f.properties.n === o.zona), q = fs.map(f => caja0(f.geometry || f)); B = [0, 1].map(i => Math.min(...q.map(a => a[i]))).concat([2, 3].map(i => Math.max(...q.map(a => a[i])))); }
    const a = pr(B[3], B[0]), z = pr(B[1], B[2]), ho = o.zona === "tolima" ? .985 : o.zona === "vista" ? 1 : .88, e0 = Math.min(w / (z.x - a.x), h / (z.y - a.y)) * ho, zo = Math.max(5, Math.min(18, Math.floor(Math.log2(e0)))), s = e0 / 2 ** zo;
    return {z:zo, s, c:despr((a.x + z.x) / 2, (a.y + z.y) / 2), w, h}; }      // s = unidades de la lámina por píxel del mapa, entre 1 y 2

  // ---------- captura de las capas ----------
  const hojas = (l, S = new Set()) => { if (!l || S.has(l)) return S; S.add(l); l.eachLayer?.(q => hojas(q, S)); return S; };
  const elementos = l => [l._container, l._image, l._icon, l._shadow, l._path, l._renderer instanceof L.Canvas ? l._renderer._container : null, l._tooltip?._container].filter(e => e && e.style && e !== map.getContainer());
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  async function quieto(seguir){ const t0 = performance.now(); let ult = t0; const mo = new MutationObserver(() => { ult = performance.now(); }); mo.observe(map.getPane("mapPane"), {childList:true, subtree:true});
    try { await pausa(250); while (seguir() && performance.now() - t0 < 9000) { const carga = Object.values(map._layers).some(l => l instanceof L.GridLayer && l.isLoading?.()); if (!carga && performance.now() - ult > 450) break; await pausa(80); } } finally { mo.disconnect(); } }
  let cap = null, turno = 0, cola = Promise.resolve();
  const claveCap = (G) => JSON.stringify([G.z, G.s.toFixed(3), G.c.lat.toFixed(4), G.c.lng.toFixed(4), Math.round(G.w), Math.round(G.h), o.fondo, G.d3 ? [o.zona, o.lejos, o.info.mun] : 0, X.propio ? o.nombres !== "no" : 0, visibles().map(c => c.id)]);
  async function captura(G){
    if (X.captura) { const yo = ++turno; return X.captura(G, {zona:o.zona, fondo:o.fondo, lejos:+o.lejos, mun:o.info.mun, nombres:o.nombres !== "no", si:new Set(visibles().map(c => c.id)), seguir:() => yo === turno}); }
    const el = map.getContainer(), caja = el.parentElement, css0 = el.getAttribute("style") || "", cmin = caja.style.minHeight, [cen, zo] = donde, sx = scrollX, sy = scrollY, yo = ++turno, seguir = () => yo === turno, R = {falta:0};
    const pon = (k, v) => el.style.setProperty(k, v, "important"), ocultos = [];
    map.stop(); map.closePopup(); caja.style.minHeight = caja.offsetHeight + "px";
    const coloca = async (z, s) => { for (const [k, v] of Object.entries({position:"fixed", left:"0", top:"0", right:"auto", bottom:"auto", width:Math.ceil(G.w / s) + "px", height:Math.ceil(G.h / s) + "px", margin:"0", border:"0", "max-width":"none", "max-height":"none", "min-height":"0", "border-radius":"0", background:"transparent", "z-index":"0"})) pon(k, v);
      map.invalidateSize({pan:false, animate:false}); map.setView(G.c, z, {animate:false}); await quieto(seguir); };
    const esconde = () => { const no = new Set(); for (const l of X.limites()) hojas(l, no); for (const c of CA) if (!o.capas[c.id] || c.id === "est") hojas(c.layer, no); if (o.fondo !== "mapa") hojas(X.base().layer, no);
      const si = new Set(); for (const c of visibles()) if (c.id !== "est") for (const l of hojas(c.layer)) for (const e of elementos(l)) si.add(e);
      for (const l of no) for (const e of elementos(l)) if (!si.has(e)) { ocultos.push([e, e.style.display]); e.style.display = "none"; } };
    const muestraTodo = () => { for (const [e, d] of ocultos.splice(0).reverse()) e.style.display = d; };
    const ALTAS = ".leaflet-marker-pane,.leaflet-shadow-pane,.leaflet-tooltip-pane", mp = map.getPane("mapPane");
    const foto = async (s, altas) => { esconde(); if (altas) { const f = el.getBoundingClientRect(); for (const q of $$(".leaflet-marker-pane>*", mp)) { const a = q.getBoundingClientRect(); if (a.width && (a.left < f.left || a.top < f.top || a.right > f.right || a.bottom > f.bottom)) { ocultos.push([q, q.style.display]); q.style.display = "none"; } } }      // sin símbolos cortados en el borde
      try { const im = await MapExport.render(el, 2 * s, e => e.parentElement === el ? e !== mp : e.parentElement === mp ? e.matches(".leaflet-popup-pane,.leaflet-miubi-pane") || e.matches(ALTAS) !== altas : false, "transparent"); R.falta += im._stats.tilesMissing;
        if (altas) R.cajas = $$(".leaflet-marker-pane>*", mp).map(q => q.getBoundingClientRect()).filter(q => q.width).map(q => { const f = el.getBoundingClientRect(); return [q.left - f.left, q.top - f.top, q.width, q.height]; });
        const z = map.getZoom(), p0 = map.project(map.containerPointToLatLng([0, 0]), 0); return {im, x:p0.x, y:p0.y, e:s * 2 ** z, pp:s, w:im.width / 2, h:im.height / 2}; } finally { muestraTodo(); } };
    try {
      const lejos = G.s < 1.5 && visibles().some(c => c.id !== "est") && G.z > 5, d = lejos && !llenan() ? 1 : 0; await coloca(G.z - d, G.s * 2 ** d); if (!seguir()) return null; R.a = await foto(G.s * 2 ** d, false);
      // los símbolos salen más grandes si se toman un nivel más atrás
      if (lejos) { if (!d) await coloca(G.z - 1, G.s * 2); if (!seguir()) return null; R.b = await foto(G.s * 2, true); } else R.b = await foto(G.s, true);
      if (!LE._lista) { LE = {_lista:1, ...await leerLeyendas(CA.map(c => c.id))}; R.ley = true; }
      R.vacia = [R.a, R.b].every(f => { const q = document.createElement("canvas"), x = q.getContext("2d"); q.width = q.height = 240; x.drawImage(f.im, 0, 0, 240, 240); const d = x.getImageData(0, 0, 240, 240).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return false; return true; });
      return R;
    } finally { muestraTodo(); el.setAttribute("style", css0); caja.style.minHeight = cmin; map.invalidateSize({pan:false, animate:false}); map.setView(cen, zo, {animate:false}); scrollTo(sx, sy); } }

  // ---------- la lámina ----------
  let emblema; const logo = () => emblema ||= new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { emblema = null; ok(null); }; i.src = "emblema-seccional-hd.png"; });
  function norte(P, x, y, s, g = 0){ const {c, T} = P; c.save(); c.translate(x, y); c.rotate(-(g || 0) * Math.PI / 180); c.lineJoin = "round"; c.beginPath(); c.moveTo(0, -s * .5); c.lineTo(s * .36, s * .55); c.lineTo(0, s * .3); c.closePath(); c.fillStyle = T.fg; c.fill(); c.beginPath(); c.moveTo(0, -s * .5); c.lineTo(-s * .36, s * .55); c.lineTo(0, s * .3); c.closePath(); c.strokeStyle = T.fg; c.lineWidth = 1.6; c.stroke(); P.t("N", 0, -s * .62, {s:s * .5, w:600, a:"center"}); c.restore(); }
  // Visor de lluvia: niveles de los ríos (rombo con su valor), el punto marcado y los rótulos que la página tiene sobre el mapa (cuencas y sus partes)
  function puntos(P, C, XY, {b, d3, c0, e, ox, oy, pu, cho, dentro, tint}){
    const {c} = P; for (const q of X.puntos().filter(q => !q.id || o.capas[q.id])) { const [x, y] = XY(q.la, q.lo); if (!dentro(x, y)) continue;
      if (q.pin) { c.beginPath(); c.arc(x, y - 26, 13, .8 * Math.PI, .2 * Math.PI); c.lineTo(x, y); c.closePath(); c.fillStyle = "#c8102e"; c.fill(); c.strokeStyle = "#fff"; c.lineWidth = 3; c.stroke(); pu.push([x - 14, y - 42, 28, 42]); if (q.t) { const w = P.an(q.t, {s:18, w:600}); P.t(q.t, Math.max(b.x0 + 8, Math.min(b.x1 - w - 8, x - w / 2)), y + 20, {s:18, w:600, halo:4, hc:tint.halo, c:tint.fg}); pu.push([x - w / 2, y + 2, w, 24]); } continue; }
      if (cho(x - 8, y - 8, 16, 16)) continue; c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillStyle = q.c; c.fillRect(-7, -7, 14, 14); c.strokeStyle = "#fff"; c.lineWidth = 2; c.strokeRect(-7, -7, 14, 14); c.restore(); pu.push([x - 10, y - 10, 20, 20]);
      const w = P.an(q.t, {s:16, w:600}); if (q.t && !cho(x - w / 2, y + 11, w, 19)) { pu.push([x - w / 2, y + 11, w, 19]); P.t(q.t, x, y + 26, {s:16, w:600, a:"center", halo:4, hc:tint.halo, c:tint.fg}); } }
    for (const r of C?.rotulos || []) { const x = d3 ? b.x0 + r.x : ox + (C.a.x + r.x / C.a.e - c0.x) * e, y = d3 ? b.y0 + r.y : oy + (C.a.y + r.y / C.a.e - c0.y) * e, s = r.caja ? 19 : 17, w = Math.max(...r.L.map(t => P.an(t, {s, w:600}))), h = r.L.length * s * 1.2; if (!dentro(x - w / 2, y - h / 2) || !dentro(x + w / 2, y + h / 2) || !r.caja && cho(x - w / 2, y - h / 2, w, h)) continue; pu.push([x - w / 2 - 8, y - h / 2 - 5, w + 16, h + 10]);
      if (r.caja) { P.r(x - w / 2 - 9, y - h / 2 - 6, w + 18, h + 12, "#ffffff", 8); c.strokeStyle = "#0b2a5b"; c.lineWidth = 2.5; c.beginPath(); c.roundRect(x - w / 2 - 9, y - h / 2 - 6, w + 18, h + 12, 8); c.stroke(); }
      r.L.forEach((t, i) => P.t(t, x, y - h / 2 + s * (.92 + i * 1.2), {s, w:600, a:"center", ...(r.caja ? {c:"#17221f"} : {halo:4, hc:tint.halo, c:tint.fg})})); } }
  function dibuja(cv, esc, lg, G, C, b){
    const [W, H] = FORMATOS[o.formato], T = TEMAS[o.tema], d3 = !!G.d3, claro = !d3 && o.tema === "noche" && o.fondo !== "mapa" && llenan(), c = cv.getContext("2d"); cv.width = Math.round(W * esc); cv.height = Math.round(H * esc); c.scale(esc, esc); c.imageSmoothingQuality = "high"; const P = pincel(c, W, H, T);
    diseno(P, lg, true); const lleno = o.fondo === "mapa", mapa = lleno || d3, suelto = !!X.cortado?.(), marco = d3 ? lleno || !suelto || o.zona !== "tolima" : lleno, geo = X.geo(), osc = mapa && X.base().oscuro, e = G.s * 2 ** G.z, c0 = pr(G.c.lat, G.c.lng), ox = (b.x0 + b.x1) / 2, oy = (b.y0 + b.y1) / 2, XY = (la, lo) => { if (d3) { const q = C?.xy?.get(la + "," + lo); return q ? [b.x0 + q[0], b.y0 + q[1]] : [-1e5, -1e5]; } const p = pr(la, lo); return [ox + (p.x - c0.x) * e, oy + (p.y - c0.y) * e]; };
    const traza = fs => { c.beginPath(); for (const f of fs) { const g = f.geometry || f; for (const p of g.type === "Polygon" ? [g.coordinates] : g.coordinates) for (const r of p) { r.forEach(([x, y], i) => { const q = XY(y, x); i ? c.lineTo(...q) : c.moveTo(...q); }); c.closePath(); } } }, dep = geo.dep.features || [geo.dep];
    const pega = f => f && c.drawImage(f.im, ox + (f.x - c0.x) * e, oy + (f.y - c0.y) * e, f.w * e / f.e, f.h * e / f.e);
    const munis = () => { if (!o.info.mun) return; c.lineJoin = "round"; traza(geo.mun.features); c.strokeStyle = mapa ? osc ? "#ffffff99" : "#17221f88" : claro ? "#17221f66" : T.linea; c.lineWidth = 1.3; c.stroke(); };
    c.save(); c.beginPath(); c.roundRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, marco || !d3 && o.zona !== "tolima" ? 10 : 0); c.clip();
    const cielo = () => { if (lleno && suelto && X.cielo) X.cielo(c, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); };
    if (d3) { cielo(); if (C?.im) c.drawImage(C.im, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); }
    else if (mapa) { c.fillStyle = T.tierra; c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); cielo(); pega(C?.a); } else { traza(dep); c.fillStyle = claro ? "#f1f4f8" : T.tierra; c.fill("evenodd"); if (!llenan()) munis(); c.save(); traza(dep); c.clip("evenodd"); pega(C?.a); c.restore(); }
    if (!d3) { if (llenan()) munis();
    traza(dep); c.strokeStyle = mapa ? osc ? "#fff" : "#17221f" : T.borde; c.lineWidth = mapa ? 3 : 2; c.stroke();
    if (o.zona !== "tolima" && o.zona !== "vista") { traza(geo.mun.features.filter(f => f.properties.n === o.zona)); c.strokeStyle = mapa ? osc ? "#fff" : "#c8102e" : claro ? "#17221f" : T.fg; c.lineWidth = 3.5; c.stroke(); } }
    // estaciones: el número en su círculo; las que se tapan quedan como punto. Van primero las de más lluvia
    const pu = [], cho = (x, y, w, h) => pu.some(q => x < q[0] + q[2] && q[0] < x + w && y < q[1] + q[3] && q[1] < y + h), dentro = (x, y) => x > b.x0 + 6 && x < b.x1 - 6 && y > b.y0 + 6 && y < b.y1 - 6, tint = mapa ? {fg:osc ? "#fff" : "#17221f", halo:osc ? "#000a" : "#fffd"} : claro ? {fg:"#17221f", halo:"#fffd"} : {fg:T.fg, halo:T.tierra}, nom = [];
    if (!d3) pega(C?.b); const cajas = []; if (C?.b) for (const [x, y, w, h] of C.cajas) { const f = e / C.b.e, k = C.b.pp; cajas.push([ox + (C.b.x - c0.x) * e + x * k * f, oy + (C.b.y - c0.y) * e + y * k * f, w * k * f, h * k * f]); }
    if (visibles().some(q => q.id === "est")) { const S = X.estaciones().filter(s => !s.vec && !s.soloRio && isFinite(s.lat) && !X.dudosa(s)).map(s => ({s, v:s.status === "off" ? null : s.today, p:XY(s.lat, s.lon)})).filter(q => dentro(...q.p)).sort((p, q) => (q.v ?? -1) - (p.v ?? -1)), n = o.est === "numero", R = 27;
      for (const q of S) { const [x, y] = q.p; q.gr = n && q.v > 0 && !cho(x - R, y - R, 2 * R, 2 * R); if (q.gr) pu.push([x - R, y - R, 2 * R, 2 * R]); }
      for (const q of [...S].reverse()) { if (q.gr) continue; const seca = !(q.v > 0); if (seca && !o.secas) continue; const [x, y] = q.p, r = seca ? 7 : n ? 9 : 14; c.beginPath(); c.arc(x, y, r, 0, TAU); if (q.v == null) { c.fillStyle = mapa || claro ? "#fffa" : T.bg; c.fill(); c.setLineDash([3, 2.5]); c.strokeStyle = mapa || claro ? "#444" : T.tenue; } else { c.fillStyle = T.lluvia[clase(q.v)]; if (seca && (claro || mapa)) c.fillStyle = "#fff"; c.fill(); c.strokeStyle = seca ? mapa || claro ? "#444" : T.borde : mapa ? "#fff" : T.bg; } c.lineWidth = seca ? 1.8 : 2; c.stroke(); c.setLineDash([]); pu.push([x - r, y - r, 2 * r, 2 * r]); }
      for (const q of [...S].reverse()) if (q.gr) { const [x, y] = q.p, col = T.lluvia[clase(q.v)], g = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16)), os = g[0] * .3 + g[1] * .59 + g[2] * .11 < 140, t = num(q.v, q.v < 99.5 ? 1 : 0); c.beginPath(); c.arc(x, y, R - 1, 0, TAU); c.fillStyle = col; c.fill(); c.strokeStyle = mapa ? "#fff" : T.bg; c.lineWidth = 2.5; c.stroke(); P.t(t, x, y + 7.5, {s:t.length > 3 ? 21 : 24, w:600, f:FC, a:"center", c:os ? "#fff" : "#0d1524"}); }
      pu.push(...cajas.splice(0));      // los nombres esquivan los símbolos; los números de lluvia no se pierden por ellos
      if (o.estNombres !== "no") for (const q of S.filter(q => q.v > 0 || o.estNombres === "todas").slice(0, o.estNombres === "altas" ? 5 : 99)) if (q.gr || q.v != null && (o.secas || q.v > 0)) nom.push({t:sitioDe(q.s), p:q.p, r:q.gr ? R : 9}); }
    pu.push(...cajas); if (X.puntos) puntos(P, C, XY, {b, d3, c0, e, ox, oy, pu, cho, dentro, tint});
    const conAl = new Set((X.puntos?.() || []).filter(q => q.pin).map(q => q.t)), sinSitio = [];
    { const anillos = g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).flatMap(p => p.map(q => q.map(([x, y]) => XY(y, x)))), D = dep.flatMap(f => anillos(f.geometry || f)), marco = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
      const E = alertasMapa().map(q => { const A = q.g ? anillos(q.g) : (Array.isArray(q.poly[0][0]) ? q.poly : [q.poly]).map(r => r.map(([la, lo]) => XY(la, lo))), V = A.flat(), xs = V.map(v => v[0]), ys = V.map(v => v[1]); return {...q, A, p:centro(A, q.g ? null : D), ar:(Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))}; })
        .filter(q => q.p && enAnillos(...q.p, [marco])).sort((p, q) => p.rk - q.rk || p.ar - q.ar);      // primero las más graves y, entre iguales, los municipios pequeños, que tienen menos espacio
      const pasa = (x, y, X2, Y2) => Array.from({length:Math.max(2, Math.ceil(Math.hypot(X2 - x, Y2 - y) / 6))}, (_, i, n = Math.max(2, Math.ceil(Math.hypot(X2 - x, Y2 - y) / 6)) - 1) => [x + (X2 - x) * i / n - 3, y + (Y2 - y) * i / n - 3, 6, 6]);
      // la línea va del borde del texto al punto del municipio
      const linea = (q, cx, cy, w, h) => { const dx = q.p[0] - cx, dy = q.p[1] - cy, k = Math.min(1, (w / 2 + 3) / Math.max(1, Math.abs(dx)), (h / 2 + 2) / Math.max(1, Math.abs(dy))); return [cx + dx * k, cy + dy * k, ...q.p]; };
      const ANG = Array.from({length:24}, (_, k) => k * TAU / 24), pon = (q, s, radios, vale) => { const w = Math.max(...q.R.map(([t, g]) => P.an(t, {s, w:g}))), h = q.R.length * s * 1.14;
        for (const r of radios) for (const an of r ? ANG : [0]) { const cx = q.p[0] + Math.cos(an) * r * 1.3, cy = q.p[1] + Math.sin(an) * r; if (cx - w / 2 < b.x0 + 4 || cx + w / 2 > b.x1 - 4 || cy - h / 2 < b.y0 + 4 || cy + h / 2 > b.y1 - 4 || cho(cx - w / 2 - 3, cy - h / 2 - 1, w + 6, h + 2)) continue;
          const li = vale(cx, cy, w, h); if (!li) continue; pu.push([cx - w / 2 - 2, cy - h / 2, w + 4, h]); if (li !== true) pu.push(...pasa(...li)); return q.v = {cx, cy, s, h, li:li === true ? null : li}; } return null; };
      for (const q of E) q.R = [...(q.n && o.nombres !== "no" ? [[q.n, 600]] : []), ...q.L.map(t => [t, 500])];
      const CERCA = [0, 8, 16, 26, 38, 50, 64, 80], LEJOS = [40, 55, 70, 90, 115, 145, 180, 220, 265, 320];
      // 1) los que caben enteros en su municipio; 2) los que quedan casi enteros o centrados en él; 3) los demás, al lado y con una línea, que no cruza otros textos si se puede
      for (const s of [20, 18, 16, 14]) for (const q of E) if (!q.v) pon(q, s, CERCA, (x, y, w, h) => [-1, 0, 1].every(i => [-1, 1].every(j => enAnillos(x + i * w * .46, y + j * h * .42, q.A))) && (!!q.g || enAnillos(x, y, D)));
      for (const s of [20, 18, 16, 14]) for (const q of E) if (!q.v) pon(q, s, CERCA, (x, y, w, h) => [-1, 0, 1].every(i => [-.7, .7].every(j => enAnillos(x + i * w * .27, y + j * h * .42, q.A))) && (!!q.g || enAnillos(x, y, D)));
      for (const s of [18, 16, 14]) for (const q of E) if (!q.v) pon(q, s, [0, 8, 16], (x, y) => enAnillos(x, y, q.A) && enAnillos(x, y, D));
      for (const libre of [true, false]) for (const q of E) if (!q.v) pon(q, 15, LEJOS, (x, y, w, h) => { const l = linea(q, x, y, w, h); return libre && pasa(...l).some(z => cho(...z)) ? null : l; });
      const tl = claro || mapa ? tint.fg : T.fg; for (const ancho of [4, 1.5]) for (const q of E) if (q.v?.li) { const [x, y, X2, Y2] = q.v.li; c.beginPath(); c.moveTo(x, y); c.lineTo(X2, Y2); c.strokeStyle = ancho > 2 ? tint.halo : tl; c.lineWidth = ancho; c.stroke(); if (ancho < 2) { c.beginPath(); c.arc(X2, Y2, 3.5, 0, TAU); c.fillStyle = tl; c.fill(); } }
      for (const q of E) { if (!q.v) { sinSitio.push(q.n || q.L[0]); continue; } if (q.n) conAl.add(q.n); const {cx, cy, s, h} = q.v, fuera = !mapa && !enAnillos(cx, cy, D);
        q.R.forEach(([t, g], i) => P.t(t, cx, cy - h / 2 + s * (.88 + i * 1.14), {s, w:g, a:"center", halo:4, hc:fuera ? T.bg : tint.halo, c:fuera ? T.fg : tint.fg})); } }
    b.sinSitio = sinSitio;
    for (const q of nom) { const [x, y] = q.p, w = P.an(q.t, {s:18, w:600}), r = q.r, op = [[x - w / 2, y + r + 1], [x + r + 6, y - 11], [x - r - 6 - w, y - 11], [x - w / 2, y - r - 24]].find(p => p[0] > b.x0 + 4 && p[0] + w < b.x1 - 4 && !cho(p[0], p[1], w, 23)); if (!op) continue; pu.push([op[0], op[1], w, 23]); P.t(q.t, op[0], op[1] + 18, {s:18, w:600, halo:4, hc:tint.halo, c:tint.fg}); conAl.add(q.t); }
    if (o.nombres !== "no") { const N = Object.entries(X.pueblos()).map(([n, q]) => ({n, q, pr:PRINCIPALES.includes(n) || n === o.zona})).filter(q => !conAl.has(q.n) && (o.nombres === "todos" || q.pr)).sort((p, q) => q.pr - p.pr);
      for (const {n, q, pr} of N) { const [x, y] = XY(q[0], q[1]), s = pr ? 20 : 17, w = P.an(n, {s, w:500}); for (const dy of [0, 30, -30, 52, -52]) { const yy = y + dy; if (!dentro(x - w / 2, yy) || !dentro(x + w / 2, yy + s) || cho(x - w / 2 - 3, yy - 2, w + 6, s + 5)) continue; pu.push([x - w / 2, yy, w, s + 3]); P.t(n, x, yy + s * .85, {s, w:500, a:"center", halo:4, hc:tint.halo, c:mapa || claro ? tint.fg : T.mut}); break; } } }
    c.restore(); if (marco) { c.beginPath(); c.roundRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 10); c.strokeStyle = T.linea; c.lineWidth = 1.5; c.stroke(); }
    // norte y escala: al pie de la columna de leyendas o en la esquina del mapa
    if (o.info.norte || o.info.escala && !d3) { const mpp = 40075016.686 * Math.cos(G.c.lat * Math.PI / 180) / 256 / e, mx = mpp * 190, p = 10 ** Math.floor(Math.log10(mx)), d = (mx / p >= 5 ? 5 : mx / p >= 2 ? 2 : 1) * p, w = d / mpp, tx = d >= 1000 ? `${num(d / 1000)} km` : `${num(d)} m`; let [x, y] = b.reg || [b.x1 - 16 - (o.info.escala && !d3 ? w : 0) - (o.info.norte ? 44 : 0), b.y1 - 20];
      if (!b.reg && mapa) P.r(x - 12, y - 52, b.x1 - 4 - x + 8, 66, T.bg + "dd", 8); if (o.info.norte) { norte(P, x + 13, y - 14, 30, d3 ? C?.giro : 0); x += 44; } if (o.info.escala && !d3) { c.strokeStyle = T.fg; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w, y - 9); c.stroke(); P.t(tx, x + w / 2, y - 12, {s:18, a:"center", c:T.mut}); } } }

  // ---------- ventana ----------
  const CSS = `#lamdlg{border:0;padding:0;margin:auto;width:min(1240px,calc(100vw - 24px));height:min(920px,calc(100dvh - 24px));max-width:none;max-height:none;border-radius:12px;background:#eef1f4;color:#142033;font:15px/1.4 ${F};overflow:hidden}
#lamdlg::backdrop{background:#0a0f1be6}#lamdlg[open]{display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1fr) 370px}#lamdlg *{box-sizing:border-box}#lamdlg [hidden]{display:none!important}
#lamdlg header{all:unset;grid-column:1/-1;display:flex;align-items:center;gap:10px;padding:10px 10px 10px 16px;background:#fff;border-bottom:1px solid #d5dbe4}#lamdlg h3{margin:0;flex:1;font-size:18px;font-weight:600}
#lamdlg header{background:#fff!important;color:#142033;border-bottom:1px solid #d5dbe4!important}#lamdlg .cuerpo{display:block;flex:none}#lamdlg .g,#lamdlg details{border-top:0}#lamdlg .g{padding:0}#lamdlg .x{position:static}#lamdlg td{text-align:left;vertical-align:middle}#lamdlg button{font:inherit;color:inherit;cursor:pointer}#lamdlg .x{border:0;background:none;font-size:20px;width:44px;height:40px;border-radius:8px}#lamdlg .x:hover{background:#eef1f4}
#lamdlg .hoja{position:relative;display:grid;place-items:center;padding:16px;min-height:0;overflow:hidden;background:#dfe4ea}#lamdlg canvas{display:block;max-width:100%;max-height:100%;min-height:0;border-radius:5px;box-shadow:0 1px 3px #0003,0 8px 26px #0002;cursor:zoom-in;transition:opacity .15s}
#lamdlg .hoja.espera canvas{opacity:.4}#lamdlg .av{position:absolute;inset:auto 16px 16px;margin:auto;width:fit-content;max-width:calc(100% - 32px);background:#142033;color:#fff;border-radius:8px;padding:8px 14px;font-size:14px;text-align:center}
#lamdlg .op1{overflow:auto;overscroll-behavior:contain;background:#fff;border-left:1px solid #d5dbe4;padding:4px 16px 0;display:flex;flex-direction:column}
#lamdlg details{border-bottom:1px solid #e2e7ee;padding:4px 0 12px}#lamdlg details:not([open]){padding-bottom:4px}#lamdlg summary{cursor:pointer;font-weight:600;font-size:15.5px;padding:9px 0;min-height:42px}#lamdlg .g{display:grid;gap:12px}
#lamdlg label.c,#lamdlg fieldset{display:grid;gap:4px;font-size:13.5px;font-weight:600;border:0;margin:0;padding:0;min-width:0}#lamdlg legend{padding:0 0 4px}
#lamdlg textarea,#lamdlg select,#lamdlg input[type=text]{font:inherit;font-size:15px;font-weight:400;color:inherit;background:#f6f8fa;border:1px solid #cdd5df;border-radius:8px;padding:7px 9px;width:100%;resize:vertical}
#lamdlg .bs{display:flex;flex-wrap:wrap;gap:6px}#lamdlg .bs button{font-size:14px;font-weight:400;padding:7px 11px;border-radius:8px;border:1px solid #cdd5df;background:#f6f8fa}#lamdlg .bs button[aria-pressed=true]{background:#0b2a5b;border-color:#0b2a5b;color:#fff}
#lamdlg .ck{display:flex;align-items:center;gap:9px;min-height:34px;font-size:14.5px;cursor:pointer}#lamdlg .ck.no{opacity:.5}#lamdlg input[type=checkbox]{width:18px;height:18px;accent-color:#c8102e;margin:0;flex:none}
#lamdlg table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:14.5px}#lamdlg th{font-size:12.5px;font-weight:400;color:#55627a;text-align:center;padding:0 0 4px}#lamdlg th{width:68px}#lamdlg th:first-child{text-align:left;width:auto}#lamdlg td{border-top:1px solid #edf0f4;padding:7px 0}#lamdlg td,#lamdlg th{white-space:normal;overflow-wrap:break-word;background:none;position:static}#lamdlg td+td{text-align:center}#lamdlg td+td label{display:grid;place-items:center;min-height:28px;cursor:pointer}
#lamdlg .lk{border:0;background:none;padding:4px 0;color:#0b2a5b;text-decoration:underline;font-size:14px;text-align:left;justify-self:start}#lamdlg .nt{font-size:13px;color:#55627a;margin:0}
#lamdlg .fin{position:sticky;bottom:0;margin:auto -16px 0;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));background:#fff;border-top:1px solid #d5dbe4;display:flex;gap:8px}#lamdlg .fin button{border:1px solid #cdd5df;background:#fff;border-radius:8px;padding:11px 14px;font-weight:600}#lamdlg .fin .pri{flex:1;background:#c8102e;border-color:#c8102e;color:#fff}#lamdlg button:disabled{opacity:.5;cursor:default}
#lamdlg :focus-visible{outline:3px solid #2f77d0;outline-offset:1px}
#lamdlg.grande[open]{grid-template-columns:minmax(0,1fr)}#lamdlg.grande .op1{display:none}#lamdlg.grande canvas{cursor:zoom-out}
.lambtn a{font-size:16px;line-height:30px;text-align:center;text-decoration:none}#lamh2{font:600 13.5px ${F};border:1px solid #cdd5df;background:#fff;color:#142033;border-radius:8px;padding:6px 11px;cursor:pointer;float:right;margin-left:10px}#lamh2:hover{background:#eef1f4}
@media (max-width:820px){#lamdlg{width:100vw;height:100dvh;border-radius:0}#lamdlg[open]{grid-template:auto minmax(0,40dvh) minmax(0,1fr)/minmax(0,1fr)}#lamdlg.grande[open]{grid-template:auto minmax(0,1fr)/minmax(0,1fr)}#lamdlg .op1{border-left:0;border-top:1px solid #d5dbe4}#lamdlg .hoja{padding:10px}#lamdlg textarea,#lamdlg select,#lamdlg input[type=text]{font-size:16px}#lamdlg .bs button{min-height:42px}#lamh2{min-height:40px}}`;
  let aviso = "", espera = 0, veces = 0, dlg = null, cv = null, vez = 0, listo = false, hecho = null; const q$ = s => dlg.querySelector(s);
  const dice = (t, ms) => { const a = q$(".av"); a.hidden = !t; a.textContent = t || ""; clearTimeout(dice.t); if (t && ms) dice.t = setTimeout(() => { a.hidden = true; }, ms); };
  const bot = (k, t, L) => `<fieldset><legend>${t}</legend><div class="bs">${L.map(([v, n]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${String(o[k]) === String(v)}">${n}</button>`).join("")}</div></fieldset>`;
  const chk = (g, k, t, on, no) => `<label class="ck${no ? " no" : ""}"><input type="checkbox" data-g="${g}" data-c="${k}"${on ? " checked" : ""}${no ? " disabled" : ""}>${t}</label>`;
  const sitio = () => X.propio ? "el visor" : "el tablero";
  function panel(){
    const ab = Object.fromEntries($$("details", dlg).map(d => [d.dataset.s, d.open])), sec = (s, t, h, d = true) => `<details data-s="${s}"${ab[s] ?? d ? " open" : ""}><summary>${t}</summary><div class="g">${h}</div></details>`, D = cifras(), est = visibles().some(c => c.id === "est"), lista = leyendas(), y0 = q$(".op1").scrollTop;
    const ta = (k, t, n, r) => `<label class="c">${t}<textarea data-t="${k}" rows="${r}" maxlength="${n}"></textarea></label>`;
    q$(".cuerpo").innerHTML = sec("textos", "Textos", ta("titulo", "Título", 160, 2) + ta("sub", "Texto debajo del título", 320, 2) + ta("que", "Fecha de los datos", 200, 2) + ta("fuente", "Fuente", 600, 2) + `<button type="button" class="lk" data-auto>Volver a los textos automáticos</button>`)
      + sec("capas", "Capas y leyendas", (CA.length ? `<table><thead><tr><th scope="col">Activas en ${sitio()}</th><th scope="col">En el mapa</th><th scope="col">Leyenda</th></tr></thead><tbody>${CA.map(c => { const n = nombreDe(c) + (/^seg/.test(c.id) ? ` ${c.nombre.match(/AT \S+/)?.[0] || ""}` : ""), hay = c.id === "est" || !LE._lista || LE[c.id]; return `<tr><td>${esc(n)}</td><td><label><input type="checkbox" data-g="capas" data-c="${esc(c.id)}" aria-label="${esc(n)}: en el mapa"${o.capas[c.id] ? " checked" : ""}></label></td><td>${hay ? `<label><input type="checkbox" data-g="leyendas" data-c="${esc(c.id)}" aria-label="${esc(n)}: leyenda"${o.leyendas[c.id] !== false ? " checked" : ""}${o.capas[c.id] ? "" : " disabled"}></label>` : ""}</td></tr>`; }).join("")}</tbody></table>` : `<p class="nt">No hay capas activas en ${sitio()}.</p>`)
        + `<p class="nt">Para agregar otra capa, cierre esta ventana, actívela en ${X.propio ? "el panel Capas" : "el botón de capas del mapa"} y vuelva a abrir.</p>`
        + (lista.length ? (o.formato === "horizontal" ? "" : bot("ley", "Lugar de las leyendas", [["lado", "Al lado"], ["abajo", "Debajo"]])) + lista.map(l => `<label class="c">Nombre de la leyenda<input type="text" data-l="${esc(l.id)}" maxlength="80" value="${esc(l.t)}"></label>`).join("") : "")
        + (o.capas.cap ? chk("raiz", "alertas", "Escribir el tipo de alerta junto a cada municipio", o.alertas) : "")
        + (est ? bot("est", "Estaciones de lluvia", [["numero", "Con su número"], ["punto", "Solo el color"]]) + bot("estNombres", "Nombres de estaciones", [["altas", "Las 5 de más lluvia"], ["todas", "Todas"], ["no", "Ninguna"]]) + chk("raiz", "secas", "Mostrar estaciones sin lluvia o sin dato", o.secas) : ""))
      + sec("info", "Información", `<div>${INFO.filter(([k]) => k !== "escala" || !X.en3d?.()).map(([k, t]) => chk("info", k, t, o.info[k])).join("")}</div>` + bot("nombres", "Nombres de municipios", [["principales", "Principales"], ["todos", "Todos"], ["no", "Ninguno"]]) + `<fieldset><legend>Cifras destacadas</legend><div>${Object.entries(LISTA()).map(([k, t]) => chk("cifras", k, t, o.cifras[k] && D[k], !D[k])).join("")}</div></fieldset>`)
      + sec("forma", "Zona, tamaño y fondo", `<label class="c">Zona<select data-z><option value="tolima">Todo el Tolima</option><option value="vista">Lo que se ve en ${sitio()}</option><optgroup label="Municipio">${X.geo().mun.features.map(f => f.properties.n).sort((a, b) => a.localeCompare(b, "es")).map(n => `<option>${esc(n)}</option>`).join("")}</optgroup></select></label>` + bot("formato", "Tamaño", Object.entries(FORMATOS).map(([k, f]) => [k, f[2]])) + bot("tema", "Color", Object.entries(TEMAS).map(([k, t]) => [k, t.n])) + bot("fondo", X.en3d?.() ? "Fondo" : "Mapa de fondo", X.en3d?.() ? X.cortado() ? [["sencillo", "Liso"], ["mapa", "El cielo del visor"]] : [] : [["sencillo", "Sencillo"], ["mapa", `El ${X.propio ? "del visor" : "del tablero"}`]]) + (X.en3d?.() ? bot("lejos", "Tamaño del relieve", [["0.8", "Más pequeño"], ["1", "Normal"], ["1.25", "Más grande"]]) + `<p class="nt">Se genera con el mismo giro e inclinación del visor. Para otra vista, cierre esta ventana, mueva el mapa y vuelva a abrir.</p>` : ""));
    q$("[data-z]").value = o.zona; llena(); q$(".op1").scrollTop = y0; }
  const llena = () => { const t = textos(); $$("[data-t]", dlg).forEach(e => { if (e !== document.activeElement) e.value = t[e.dataset.t]; }); };
  async function rehace(){
    const v = ++vez, sig = () => v === vez && dlg.open; guarda(); listo = false; botones(); const lg = await logo(); await Promise.all([400, 500, 600, 700].map(w => document.fonts.load(`${w} 20px "IBM Plex Sans"`).catch(() => {})).concat(document.fonts.load(`600 20px "IBM Plex Sans Condensed"`).catch(() => {})));
    if (!sig()) return; const [W, H] = FORMATOS[o.formato], med = pincel(document.createElement("canvas").getContext("2d"), W, H, TEMAS[o.tema]); let b = diseno(med, lg, false), G = lugar(b), k = claveCap(G);
    const pinta = () => { const cap1 = cap && cap.G0 && cap.k0 === zonaCap() && (!G.d3 || Math.abs(cap.G0.w - G.w) + Math.abs(cap.G0.h - G.h) < 2) ? cap.r : null; hecho = {lg, G, C:cap1, b}; dibuja(cv, Math.min(2, Math.max(.8, (cv.clientWidth || 700) * (devicePixelRatio || 1) / W)), lg, G, cap1, b); cv.setAttribute("aria-label", Object.values(textos()).slice(0, 2).join(". ")); };
    pinta(); const usa = G.d3 || visibles().some(c => c.id !== "est") || o.fondo === "mapa" || !LE._lista;
    if (usa && cap?.k !== k) { q$(".hoja").classList.add("espera"); dice("Preparando el mapa…"); turno++;
      const r = await (cola = cola.catch(() => {}).then(() => sig() ? captura(G) : null)).catch(e => { console.error(e); return "mal"; }); if (!sig()) return; q$(".hoja").classList.remove("espera");
      if (r === "mal" || !r) { dice("No se pudieron dibujar las capas del mapa. Cierre esta ventana e intente de nuevo."); return; } cap = {k, k0:zonaCap(), G0:G, r};
      if (r.ley) { panel(); return rehace(); }
      dice(r.falta ? `Faltan ${r.falta} cuadros del mapa: su servidor no los entregó. Intente de nuevo o use el fondo Sencillo.` : "", 9000); aviso = r.vacia && tema().length ? "No hay nada dibujado de esta capa. Puede que no haya datos hoy o que todavía no hayan cargado." : ""; } else { q$(".hoja").classList.remove("espera"); dice(""); }
    pinta(); if (b.sinSitio?.length) dice(`No hubo espacio para el tipo de alerta de: ${b.sinSitio.join(", ")}. Elija otro tamaño o ponga la leyenda debajo.`); else if (b.falta) dice("No caben todas las leyendas. Quite alguna, o cambie su lugar o el tamaño de la imagen."); else if (faltaFecha().length) dice(`Todavía no han cargado los datos de: ${uno(faltaFecha())}.`); else if (aviso) dice(aviso);
    llena(); listo = true; botones(); clearTimeout(espera); if ((faltaFecha().length || aviso) && veces++ < 4) espera = setTimeout(() => { if (sig()) { cap = null; LE = leeLE(); rehace(); } }, 2500); }
  const faltaFecha = () => tema().filter(c => dato(c).c && !dato(c).c());
  const zonaCap = () => JSON.stringify([o.zona, o.fondo, visibles().map(c => c.id)]);      // la captura sirve de adelanto si solo cambió el tamaño
  const botones = () => $$("[data-baja],[data-comparte],[data-sitrep]", dlg).forEach(b => b.disabled = !listo);
  async function archivo(tipo){ const c = document.createElement("canvas"), {lg, G, C, b} = hecho; dibuja(c, 2, lg, G, C, b); const bl = await new Promise(r => c.toBlob(r, tipo, .93)); c.width = c.height = 1; if (!bl) throw new Error("sin imagen");
    const n = (textos().titulo || "mapa").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60); return new File([bl], `${o.info.emblema && !SinLogos.on ? "cruz-roja-tolima-" : ""}${n || "mapa"}-${new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10)}.${tipo === "image/png" ? "png" : "jpg"}`, {type:tipo}); }
  async function saca(b, tipo, f){ const t = b.textContent; b.disabled = true; b.textContent = "Preparando…"; try { await f(await archivo(tipo)); } catch (e) { if (e.name !== "AbortError") { console.error(e); dice("No se pudo crear la imagen. Intente con otro tamaño o con el fondo Sencillo.", 6000); } } finally { b.textContent = t; b.disabled = !listo; } }
  const baja = f => { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); };
  const enSitrep = () => { try { return parent !== window && !!parent.SitrepMapa; } catch { return false; } };      // dentro de sitreps.html
  function crea(){
    const s = document.createElement("style"); s.textContent = CSS; document.head.append(s); dlg = document.createElement("dialog"); dlg.id = "lamdlg"; dlg.setAttribute("aria-labelledby", "lamtit");
    dlg.innerHTML = `<header><h3 id="lamtit">Descargar imagen</h3><button type="button" class="x" aria-label="Cerrar" title="Cerrar">✕</button></header><div class="hoja"><canvas role="img" title="Ver más grande"></canvas><div class="av" role="status" hidden></div></div><div class="op1"><div class="cuerpo"></div><div class="fin">${enSitrep() ? `<button type="button" class="pri" data-sitrep>Usar en el SITREP</button>` : ""}<button type="button" ${enSitrep() ? "" : `class="pri"`} data-baja="image/jpeg">Descargar JPG</button><button type="button" data-baja="image/png">PNG</button>${navigator.canShare ? `<button type="button" data-comparte>Compartir</button>` : ""}</div></div>`;
    document.body.append(dlg); cv = q$("canvas"); q$(".x").onclick = () => dlg.classList.contains("grande") ? dlg.classList.remove("grande") : dlg.close(); cv.onclick = () => { dlg.classList.toggle("grande"); if (listo) rehace(); };
    dlg.addEventListener("close", () => { vez++; turno++; dlg.classList.remove("grande"); cap = null; hecho = null; });
    for (const t of ["keydown", "click", "change", "input"]) dlg.addEventListener(t, e => e.stopPropagation());      // la página escucha clics con otros data-*
    let esp; const luego = () => { clearTimeout(esp); esp = setTimeout(rehace, 300); };
    dlg.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset; if (d.k) { o[d.k] = d.v; if (d.k === "formato") { o.ley = d.v === "historia" || X.en3d?.() ? "abajo" : "lado"; panel(); q$(`[data-v="${d.v}"]`)?.focus(); } $$(`[data-k]`, dlg).forEach(x => x.setAttribute("aria-pressed", String(o[x.dataset.k]) === x.dataset.v)); llena(); rehace(); }
      if ("auto" in d) { o.titulo = o.sub = o.que = o.fuente = null; llena(); rehace(); } if (d.baja) saca(b, d.baja, baja); if ("sitrep" in d) saca(b, "image/jpeg", f => { dlg.close(); parent.SitrepMapa.imagen(f); }); if ("comparte" in d) saca(b, "image/jpeg", f => navigator.canShare({files:[f]}) ? navigator.share({files:[f]}) : baja(f)); });
    dlg.addEventListener("change", e => { const d = e.target.dataset, v = e.target.checked; if (d.g) { if (d.g === "raiz") o[d.c] = v; else o[d.g][d.c] = v; if (d.g === "capas" || d.g === "leyendas") { panel(); $$(`[data-g="${d.g}"]`, dlg).find(x => x.dataset.c === d.c)?.focus(); } rehace(); } if ("z" in d) { o.zona = e.target.value; o.cifras = {...o.cifras}; panel(); rehace(); } });
    dlg.addEventListener("input", e => { const d = e.target.dataset; if (d.t) { o[d.t] = e.target.value === automaticos()[d.t] ? null : e.target.value; luego(); } if (d.l) { o.leyT[d.l] = e.target.value; luego(); } });
    let an = innerWidth; addEventListener("resize", () => { if (dlg.open && innerWidth !== an && listo) luego(); an = innerWidth; }); }
  const leeLE = () => X.leyendas ? {_lista:1, ...X.leyendas()} : {};
  function abrir(){
    if (!dlg) crea(); if (dlg.open) return; if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    CA = X.capas(); LE = leeLE(); cap = null; aviso = ""; veces = 0; vista0 = (q => [q.getWest(), q.getSouth(), q.getEast(), q.getNorth()])(map.getBounds()); donde = [map.getCenter(), map.getZoom()]; o.capas = {}; o.leyendas = {}; o.leyT = {}; o.zona = X.zona0?.() || "tolima"; if (X.en3d) o.ley = X.en3d() || o.formato === "historia" ? "abajo" : "lado"; o.lejos = "1"; o.titulo = o.sub = o.que = o.fuente = null;
    // con otra capa encendida, esa es el tema: las que vienen siempre encendidas quedan disponibles pero sin marcar. Los vehículos y el equipo, nunca solos
    const T = CA.filter(c => !deFondo(c)); for (const c of CA) { o.capas[c.id] = X.propio ? !!c.si : T.length ? !FONDO.has(c.id) : c.id === "est"; if (c.sinLey) o.leyendas[c.id] = false; } if (!T.length && !o.capas.est && CA.length) { const c = CA.find(c => c.id !== "ubic"); if (c) o.capas[c.id] = true; }
    o.cifras = T.length || X.propio ? {} : {lluviaMax:true, conLluvia:true, rios:true}; dlg.showModal(); panel(); rehace(); }
  function preparar(m, ctx){ map = m; X = ctx; if (ctx.guarda) GUARDA = ctx.guarda; recuerda(); }      // sin botones: los pone la página
  function iniciar(m, ctx){
    preparar(m, ctx); let a = null;
    const ctl = L.control({position:"topleft"}); ctl.onAdd = () => { a = L.DomUtil.create("div", "leaflet-bar lambtn"); a.innerHTML = `<a href="#" role="button" title="Descargar imagen del mapa" aria-label="Descargar imagen del mapa"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" style="vertical-align:-3px" aria-hidden="true"><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z"/><circle cx="12" cy="13.2" r="3.3"/></svg></a>`; L.DomEvent.disableClickPropagation(a); L.DomEvent.on(a.firstChild, "click", e => { L.DomEvent.preventDefault(e); abrir(); }); return a; }; ctl.addTo(map);
    const h = document.getElementById("maptitle")?.parentElement, b = document.createElement("button"); b.type = "button"; b.id = "lamh2"; b.textContent = "Descargar imagen"; b.onclick = abrir; h?.prepend(b);
    const st = document.createElement("style"); st.textContent = CSS.match(/\.lambtn[\s\S]*?(?=\n)/)[0]; document.head.append(st);
    const ver = () => { const si = typeof IncStore !== "undefined" && !!IncStore.user(); a.style.display = b.style.display = si ? "" : "none"; };
    ver(); if (typeof IncStore !== "undefined") { IncStore.ready?.().then(ver, () => {}); IncStore.onAuth?.(ver); } }
  return {iniciar, preparar, abrir};
})();
