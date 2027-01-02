/* 📷 «Bajar imagen» del Visor de lluvia 3D (Jack 2026-12-31): el mismo editor del tablero (lamina-tablero.js), con las capas del visor, en 2D y en 3D.
   Este archivo solo le cuenta al editor qué hay encendido, de qué hora es y con qué leyenda, y le toma la foto al mapa:
     2D · la lámina dibuja el Tolima, los límites, los nombres y las estaciones; del mapa salen las capas (y el mapa base, si se pide)
     3D · del mapa sale el relieve como se ve en el visor, con el mismo giro e inclinación; la lámina escribe encima nombres, estaciones y niveles
   captura(): el mapa toma por un momento, detrás de la ventana, el tamaño de la lámina; las capas sin marcar se ocultan y al final todo vuelve a como estaba.
   Una capa nueva del visor sale sola con su nombre y su leyenda; T le da un título mejor y CAPA_ML dice cuáles son sus capas del mapa si no es «i-clave».
   Uso: LaminaVisor.crear({...lo que presta visor-lluvia.js}).abrir() */
const LaminaVisor = (() => {
"use strict";
const H = 36e5, HORA = {hour:"2-digit", minute:"2-digit", hourCycle:"h23"}, DIA = {day:"numeric", month:"long", year:"numeric"};
const fecha = (d, o) => new Date(d).toLocaleString("es-CO", {timeZone:"America/Bogota", ...o}), conHora = d => `${fecha(d, DIA)}, ${fecha(d, HORA)}`;
const llano = h => { const e = document.createElement("div"); e.innerHTML = h || ""; return e.textContent.replace(/\s+/g, " ").trim(); }, frase = t => (llano(t).match(/^.*?[.:](?=\s|$)/) || [llano(t)])[0].replace(/[.:]$/, "");
const baja = t => t.replace(/^\p{Lu}(?=\p{Ll})/u, x => x.toLowerCase());
const pausa = ms => new Promise(r => setTimeout(r, ms));
const NOAA = "Satélite: NOAA GOES-19";
// t título · f fuente · fondo: acompaña, solo es el tema si no hay otra capa · no: no viene marcada · llena: pinta zonas
const T = {acum:{t:"Lluvia acumulada estimada por satélite", f:NOAA}, cup:{t:"Lluvia por cuenca estimada por satélite", f:NOAA + ". Cuencas: Cortolima (POMCA)"}, radar:{t:"Lluvia que ve el radar", f:"Radar: IDEAM"}, tasa:{t:"Lluvia estimada por satélite", f:NOAA},
  est:{t:"Lluvia medida por las estaciones", f:"Estaciones: IDEAM", fondo:1, prim:1}, pard:{t:"Lluvia estimada por Google PARDIG", f:"Lluvia: Google DeepMind, PARDIG"}, imerg:{t:"Lluvia estimada por varios satélites", f:"Satélite: GPM IMERG (NASA)"},
  nubes:{t:si => si.some(c => c.id === "gotas") ? "Nubes y lluvia observadas por satélite" : "Nubes observadas por satélite", f:NOAA, fondo:1, prim:1}, gotas:{t:"Lluvia estimada por satélite", f:NOAA, fondo:1, prim:1}, ir:{t:"Temperatura de las nubes", f:NOAA}, rayos:{t:"Rayos detectados por satélite", f:NOAA, llena:0}, geo:{t:"Nubes desde el espacio", f:NOAA + ", NASA GIBS"},
  wrf:{t:"Lluvia pronosticada hora por hora", f:"Pronóstico: modelo WRF del IDEAM"}, wrfac:{t:"Lluvia pronosticada para las próximas horas", f:"Pronóstico: modelo WRF del IDEAM"}, idf:{t:"Lluvia pronosticada por el IDEAM", f:"Pronóstico: IDEAM"}, otro:{t:"Lluvia pronosticada para el día"}, mes:{t:"Predicción climática del IDEAM", f:"Predicción climática: IDEAM"},
  desl:{t:"Lluvia que puede desestabilizar las laderas", f:"Amenaza: SGC. Lluvia: NOAA e IDEAM"}, amen:{t:"Amenaza por movimientos en masa", f:"Amenaza: SGC"}, regi:{t:"Deslizamientos registrados", f:"Deslizamientos: SGC", llena:0}, capd:{t:"Alerta del IDEAM por deslizamientos", f:"Alertas: IDEAM (CAP)"}, trig:{t:"Estabilidad de la ladera, modelo TRIGRS", f:"Modelo: TRIGRS (USGS)"},
  niv:{t:"Nivel de los ríos", f:"Niveles: IDEAM (FEWS)", fondo:1, no:1, llena:0}, cuencas:{t:"Cuencas y ríos", f:"Cuencas y ríos: Cortolima", fondo:1}, ver:{t:"Veredas", f:"Veredas: DANE", fondo:1, llena:0}, geol:{t:"Mapa geológico", f:"Geología: SGC"}, borde:{t:"Geología en los bordes del bloque", f:"Geología: SGC", fondo:1, sinLey:1}};
const CAPA_ML = {ir:/^(i-ir|t-irs-)/, geo:/^t-geo-/, imerg:/^t-imerg-/, nubes:/^nubes3d$/, gotas:/^gotas3d$/, est:/^(est|pluv)$/, rayos:/^rayos(-h)?$/, cuencas:/^cu-/, ver:/^ver$/, geol:/^geo-(f|b|p|fa)$/, regi:/^des-reg/, capd:/^des-cap/, borde:/^$/, niv:/^$/};
const deCapa = (k, id) => CAPA_ML[k] ? CAPA_ML[k].test(id) : id === "i-" + k;

function crear(V){
  const {m, S, on, lim, notas} = V, foto = () => S.base === "igach" || S.base === "igacs";
  // ---------- de cuándo es cada capa ----------
  const img = () => { const f = V.cuadros()[V.cual()]; return f ? `imagen del ${conHora(f.ms)}` : ""; }, mal = k => /class="mal"/.test(notas[k] || ""), deNota = k => { const t = frase(notas[k]); return t && !/^(Cargando|Sumando)/.test(t) ? baja(t) : ""; };
  const lapso = (a, b) => `del ${conHora(a)} al ${conHora(b)}`, falta = n => n > 0 ? `; ${n === 1 ? "falta 1 imagen" : `faltan ${n} imágenes`}` : "";
  const CUANDO = {acum:() => { const p = V.periodo(S.hAc); return p ? lapso(p.desde, p.hasta) + falta(p.faltan) : ""; }, pard:() => { const p = V.pardOn(); return p ? lapso(p.desde, p.hasta) + falta(p.faltan) : deNota("pard"); }, cup:() => { const p = V.cupDe(), q = llano(notas.cup).match(/Faltan? [^:]*imágenes/); return p ? lapso(p.de, p.a) + (q ? `; ${baja(q[0])}` : "") : ""; },
    est:() => `${V.horasEst()} ${V.horasEst() === 1 ? "hora" : "horas"} hasta el ${conHora(V.hastaEst())}`, niv:() => conHora(V.ahora()), nubes:() => { const q = llano(notas.nubes).match(/nubes de las (\d\d:\d\d)/); return q ? `nubes de las ${q[1]}` : img(); },
    rayos:() => { const f = V.cuadros()[V.cual()]; return f ? `30 minutos hasta el ${conHora(f.ms)}` : ""; }, wrf:() => { const w = V.W(); if (!w) return ""; const t = w.t0 + (V.wrfH() + S.hp) * H; return `pronóstico para el ${fecha(t, DIA)}, de ${fecha(t, HORA)} a ${fecha(t + H, HORA)}`; },
    wrfac:() => { const w = V.W(); if (!w) return ""; const t = w.t0 + V.wrfH() * H; return `pronóstico ${lapso(t, t + S.hPr * H)}`; }, mes:() => V.mes(), capd:() => `alertas vigentes el ${conHora(Date.now())}`};
  const DE_NOTA = new Set(["radar", "imerg", "geo", "ir", "idf", "otro", "desl", "trig"]), SIN = new Set(["cuencas", "ver", "geol", "borde", "amen", "regi"]);
  const cuando = k => CUANDO[k] || (SIN.has(k) ? null : DE_NOTA.has(k) ? () => deNota(k) || (mal(k) ? "" : img()) : img);
  // ---------- leyendas: las mismas del panel de capas ----------
  const colores = s => s.replace(/repeating-/g, "").match(/#[0-9a-f]{3,8}\b|rgba?\([^)]+\)/gi) || ["#ccc"];
  const palabra = v => ["ligera", "moderada", "fuerte", "muy fuerte"][Math.min(3, Math.floor(v / 17.5))];      // las de la escala del IDEAM
  function leyenda(c){ if (!c.ley) return null; if (c.k === "radar") { const K = V.radarColores(); return K ? {t:nombre(c), filas:[10, 20, 30, 40, 50, 60].map(v => ({m:{g:[K[v], K[v + 5], K[v + 9]]}, t:`${v} a ${v + 10}, ${palabra(v + 5)}`})), notas:["Intensidad del eco (reflectividad) en dBZ, no milímetros."]} : null; } const d = document.createElement("div"); d.innerHTML = c.ley(); d.querySelectorAll("button,.seg,[data-des-trig]").forEach(e => e.remove()); const filas = [], notas_ = [];
    for (const e of d.children) { if (e.matches(".ley")) { for (const s of e.querySelectorAll(":scope > span")) { const i = [...s.querySelectorAll("i")]; filas.push({m:i.length ? {g:i.length > 1 ? i.map(x => colores(x.getAttribute("style") || "")[0]) : colores(i[0].getAttribute("style") || ""), punto:i[0].matches(".ro") || ["rayos", "regi"].includes(c.k)} : null, t:s.textContent.trim()}); } }
      else { const t = llano(e.innerHTML).split(/(?<=\.) /).filter(x => !/^(Toque|Se ve con|tóquela)|panel|botón/i.test(x)).join(" "); if (t) (filas.length ? notas_ : notas_).push(t.replace(/^\p{Ll}(?!m)/u, x => x.toUpperCase())); } }
    return filas.length || notas_.length ? {t:nombre(c), filas, notas:notas_} : null; }
  const nombre = c => c.n.replace(/^[^\p{L}\d]+/u, "").trim();
  const encendidas = () => V.CAPAS.filter(c => c.k !== "dep" && c.k !== "mun" && V.act(c.k) && !(c.k === "borde" && !(S.d3 && S.cut)));

  // ---------- lo que se ve, los puntos y las cifras ----------
  const enVista = (la, lo) => { const p = m.project([lo, la]), e = m.getContainer(); return p.x >= 0 && p.y >= 0 && p.x <= e.clientWidth && p.y <= e.clientHeight; };
  const est = () => V.act("est") ? V.estaciones() : [];
  const niveles = () => V.act("niv") ? V.niveles() : [];
  const puntos = () => [...niveles().map(q => ({id:"niv", la:q.lat, lo:q.lon, c:q.c, t:q.v == null ? "" : `${V.num(q.v, 2)} m`})), ...(S.pt ? [{pin:1, la:S.pt.la, lo:S.pt.lo, t:S.pt.n}] : [])];
  // el promedio y lo más alto de los cuadros de 2 km del satélite, o del modelo, dentro de la zona
  function masCifras(z){ const C = {}, k = z === "tolima" ? -1 : lim.mun.findIndex(q => q.n === z), I = V.idx(); if (z === "vista" || !I) return C; const M = V.munCel(), resumen = v => { let s = 0, n = 0, mx = -1, en = 0; for (let i = 0; i < M.length; i++) { if (M[i] < 0 || k >= 0 && M[i] !== k) continue; const x = v(i); if (!(x >= 0)) continue; s += x; n++; if (x > mx) { mx = x; en = i; } } return n && {p:s / n, mx, en:lim.mun[M[en]].n}; }, d = v => V.num(v, v < 9.95 ? 1 : 0);
    const p = V.act("acum") && V.periodo(S.hAc), a = p && resumen(p.c); if (a) { C.satMax = [d(a.mx), "mm", "Punto con más lluvia", `${a.en}, satélite`]; C.satProm = [d(a.p), "mm", `Promedio en ${z === "tolima" ? "el Tolima" : z}`, "estimado por satélite"]; }
    if (S.modo === "pro" && V.W()) { const h = Math.min(V.act("wrfac") ? S.hPr : 24, V.wrfN()), c = V.celW(), b = h && resumen(i => V.wrfS(c[i], h)); if (b) { C.proMax = [d(b.mx), "mm", `Más lluvia, próximas ${h} h`, `${b.en}, modelo del IDEAM`]; C.proProm = [d(b.p), "mm", `Promedio, próximas ${h} h`, z === "tolima" ? "Tolima, modelo del IDEAM" : `${z}, modelo del IDEAM`]; } } return C; }

  // ---------- la foto ----------
  async function captura(G, q){
    const el = m.getContainer(), css0 = el.getAttribute("style") || "", cam = {center:m.getCenter(), zoom:m.getZoom(), pitch:m.getPitch(), bearing:m.getBearing()}, w0 = el.clientWidth, h0 = el.clientHeight, pr0 = m.getPixelRatio(), op0 = S.op, borde0 = on.borde, d3 = S.d3, vis = new Map(), quita = [];
    const liso = !d3 && q.fondo !== "mapa", e = G.s * 2 ** G.z, k = d3 ? 1.4 : 1.5, R = {falta:0, b:null, giro:cam.bearing};      // k: unidades de la lámina por píxel del mapa
    const W = Math.round(G.w / k), A = Math.round(G.h / k), pr = V.ligero ? Math.min(1.6, 1500 / Math.max(W, A)) : Math.min(2 * k, 4096 / Math.max(W, A));
    const ver = (id, v) => { if (!m.getLayer(id)) return; const a = m.getLayoutProperty(id, "visibility") || "visible"; if (!vis.has(id)) vis.set(id, a); const n = v ? "visible" : "none"; if (a !== n) m.setLayoutProperty(id, "visibility", n); };
    try {
      m.stop(); for (const [a, b] of Object.entries({position:"absolute", inset:"0 auto auto 0", width:W + "px", height:A + "px"})) el.style.setProperty(a, b, "important"); m.setPixelRatio(pr); m.resize();
      const sinLetras = d3 ? q.zona === "tolima" || cam.zoom < 10 && q.zona === "vista" : Math.log2(e / (2 * k)) < 10, ids = m.style._order.slice(),   // de lejos los nombres los pone la lámina; de cerca ayudan los del mapa
        prendidas = encendidas().map(c => c.k);
      for (const id of ids) { const c = prendidas.find(c => deCapa(c, id)); if (c && (!q.si.has(c) || c === "est")) ver(id, false); if (id === "mun-n" || q.nombres && sinLetras && m.getLayer(id)?.type === "symbol" && id.startsWith("ig-")) ver(id, false); if (/^(dep|mun)(-b)?$/.test(id)) ver(id, d3 && (id.startsWith("dep") || q.mun));
        if (liso && (id === "fondo" || id === "hs" || id === "mas" || /^(ig-|b-)/.test(id))) ver(id, false); }
      if (borde0 && !q.si.has("borde")) on.borde = false;
      if (liso) for (const id of ids) if (/^(i|t)-/.test(id) && m.getLayer(id)) m.setPaintProperty(id, "raster-opacity", 1);      // sobre el fondo claro, los colores de la leyenda
      if (!d3) m.jumpTo({center:[G.c.lng, G.c.lat], zoom:Math.log2(e / (2 * k)), pitch:0, bearing:0});
      else if (q.zona === "vista") m.jumpTo({...cam, zoom:cam.zoom + Math.log2(Math.min(W / w0, A / h0) * q.lejos)});
      else encuadra(q, W, A, cam);
      const t0 = performance.now(); await pausa(350); while (q.seguir() && performance.now() - t0 < (V.ligero ? 14e3 : 11e3) && !(m.areTilesLoaded() && performance.now() - t0 > 700)) await pausa(100);
      if (d3 && q.zona !== "vista" && q.seguir()) { encuadra(q, W, A); await pausa(300); while (q.seguir() && performance.now() - t0 < 16e3 && !m.areTilesLoaded()) await pausa(100); }      // otra vez, ya con las alturas del relieve
      if (!q.seguir()) return null; if (!m.areTilesLoaded()) R.lento = true;
      const im = document.createElement("canvas"), g = im.getContext("2d"); await new Promise((ok, no) => { const f = setTimeout(() => no(new Error("El mapa no dibujó")), 8000); m.once("render", () => { clearTimeout(f); const c = m.getCanvas(); im.width = c.width; im.height = c.height; g.drawImage(c, 0, 0); ok(); }); m.triggerRepaint(); });
      const f = el.getBoundingClientRect(); R.rotulos = [];
      for (const x of el.querySelectorAll(".cupr,.cu3-lab")) { const r = x.getBoundingClientRect(), caja = x.matches(".cupr"); if (!r.width || !q.si.has(caja ? "cup" : "cuencas") || getComputedStyle(x).visibility === "hidden" || +getComputedStyle(x).opacity === 0) continue; const L = caja ? [...x.childNodes].reduce((L, n) => { n.nodeName === "SMALL" ? L.push(n.textContent.trim()) : L[0] += n.textContent; return L; }, [""]) : [x.textContent.trim()]; if (L[0]) R.rotulos.push({L, caja, x:(r.left - f.left + r.width / 2) * k, y:(r.top - f.top + r.height / 2) * k}); }
      if (d3) { R.im = im; R.xy = new Map(); for (const [la, lo] of [...Object.values(lim.cab), ...est().map(s => [s.lat, s.lon]), ...puntos().map(p => [p.la, p.lo])]) { const p = m.project([lo, la]); if (p.x < 0 || p.y < 0 || p.x > W || p.y > A) continue;
          const u = m.unproject(p); if (Math.hypot((u.lng - lo) * Math.cos(la * Math.PI / 180), u.lat - la) > .035) continue;      // detrás de una montaña
          R.xy.set(la + "," + lo, [p.x * k, p.y * k]); } }
      else { const X = 256 / 360, cx = (G.c.lng + 180) * X, cy = (1 - Math.asinh(Math.tan(G.c.lat * Math.PI / 180)) / Math.PI) * 128, w = W * k, h = A * k; R.a = {im, x:cx - w / 2 / e, y:cy - h / 2 / e, e, w, h}; }
      R.vacia = false; return R;
    } finally { on.borde = borde0; S.op = op0; for (const [id, v] of vis) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", v); for (const l of m.style._order) if (/^(i|t)-/.test(l)) m.setPaintProperty(l, "raster-opacity", S.op);
      el.setAttribute("style", css0); m.setPixelRatio(pr0); m.resize(); m.jumpTo(cam); V.pintar(); } }
  // en 3D: todo el Tolima, o un municipio, centrado y tan grande como quepa, con el giro y la inclinación que ya tiene
  function encuadra(q, W, A, cam){ const P = (q.zona === "tolima" ? [lim.dep] : [lim.mun.find(x => x.n === q.zona).g]).flatMap(g => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).flatMap(p => p[0])), paso = Math.max(1, Math.floor(P.length / 220)), B = P.filter((_, i) => i % paso === 0), lleno = q.zona === "tolima" ? .95 : .8;
    if (cam) { const xs = B.map(p => p[0]), ys = B.map(p => p[1]); m.jumpTo({...cam, center:[(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], zoom:q.zona === "tolima" ? 7 : 9}); }
    for (let i = 0; i < 5; i++) { const Q = B.map(p => m.project(p)), xs = Q.map(p => p.x), ys = Q.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), f = Math.min(W / (x1 - x0), A / (y1 - y0)) * lleno * q.lejos; m.panBy([(x0 + x1 - W) / 2, (y0 + y1 - A) / 2], {duration:0}); m.jumpTo({zoom:m.getZoom() + Math.log2(f)}); } }

  // ---------- lo que el editor necesita saber ----------
  LaminaTablero.preparar(m, {propio:true, guarda:"satTolima.laminaVisor", captura, puntos, masCifras, cielo:V.cielo, enVista, en3d:() => S.d3, cortado:() => S.cut, horas:V.horasEst, estaciones:est, dudosa:() => false, nombre:s => s.n.replace(/^(.*) (El|La|Las|Los)$/i, "$2 $1"), mun:s => s.mun,
    clases:[[0, "0"], [10, "hasta 10"], [30, "10 a 30"], [50, "30 a 50"], [Infinity, "más de 50"]].map(([max, short]) => ({max, short})), hasta:V.hastaEst, pueblos:() => lim.cab, rios:() => { const N = niveles().filter(q => q.a !== "n" && q.a !== "s"), A = N.filter(q => q.a !== "v"); return {total:N.length, alerta:A.map(q => q.rio)}; },
    geo:() => GEO, limites:() => [], base:() => ({src:{igact:"IGAC", igach:"imagen satelital, IGAC", igacs:"imagen satelital, IGAC", osm:"© OpenStreetMap"}[S.base], oscuro:foto()}),
    cifras:{lluviaMax:"Mayor lluvia medida", conLluvia:"Estaciones con lluvia", satMax:"Punto con más lluvia, satélite", satProm:"Promedio de la zona, satélite", proMax:"Punto con más lluvia, pronóstico", proProm:"Promedio de la zona, pronóstico", rios:"Ríos sobre el umbral de alerta"},
    // regla de Jack: lo que es dibujo se dice también en la imagen
    dibujo:si => { const n = si.includes("nubes"), g = si.includes("gotas"); return n || g ? `${n && g ? "Las gotas y la textura y el espesor de las nubes son" : n ? "La textura y el espesor de las nubes son" : "Las gotas son"} un dibujo${n && S.ex > 1 ? `; las nubes están ${V.num(S.ex, S.ex % 1 ? 1 : 0)} veces más altas que en la realidad` : ""}` : ""; },
    capas:() => { const E = encendidas(), tema = E.some(c => !T[c.k]?.fondo); return E.map(c => { const t = T[c.k] || {}; return {id:c.k, nombre:nombre(c), t:c.k === "cup" && S.cuc >= 0 ? () => `Lluvia en la cuenca ${V.cuenca(S.cuc)}` : c.k === "otro" ? `Lluvia del día, ${V.modelo()}` : t.t || nombre(c), f:c.k === "otro" ? `Pronóstico: ${V.modelo()}` : t.f || (c.prod ? NOAA : ""), c:cuando(c.k), fondo:t.fondo, prim:t.prim, llena:t.llena !== 0 && c.k !== "est", sinLey:t.sinLey, si:!t.no || !tema && E.length === 1}; }); },
    leyendas:() => Object.fromEntries(encendidas().filter(c => c.k !== "est").map(c => [c.k, leyenda(c)]).filter(x => x[1])),
    // si se ve casi todo el Tolima, la zona es el Tolima; si está cerca de un sitio, lo que se ve
    zona0:() => { const C = Object.values(lim.cab); return C.filter(p => enVista(...p)).length > C.length * .7 ? "tolima" : "vista"; }});
  const GEO = {dep:{type:"Feature", properties:{}, geometry:lim.dep}, mun:{features:lim.mun.map(q => ({properties:{n:q.n}, geometry:q.g}))}};
  return {abrir:() => LaminaTablero.abrir()}; }
return {crear};
})();
