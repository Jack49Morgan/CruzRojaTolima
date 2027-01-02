// 🌃 Luces de la noche: NASA Black Marble (Jack 2027-01-02), capa del tablero. Sin cuenta ni llave: teselas de NASA GIBS.
//  · "Limpia" = VJ146A2 (NOAA-20, sin luz de luna ni nubes). Lo nublado se RELLENA con noches anteriores, así que un apagón bajo
//    nubes no se ve: por eso la capa tapa con un velo azul lo que el satélite no vio (confianza de cielo despejado de VIIRS).
//  · "Como se vio" = la señal directa del satélite: con nubes, luna y resplandor. Llega uno o dos días antes que la limpia.
//  · Comparar dos noches usa swipe.js. Al tocar un pueblo se lee el valor de la NASA en un cuadro de unos 3 km, y se dice si esa noche
//    se midió o es luz de antes. Nunca se afirma que hubo un apagón (regla de Jack: solo lo que dice la fuente).
// The date of a picture is the UTC day; over Tolima the satellite passes about 1:30 a.m., so it is the small hours of that same date.
// NORMAL: change between clear nights, 47 cabeceras, December 2026 (90th percentile): 23 % where the mean is 8 or more, 57 % below.
"use strict";
function buildLucesLayer({esc, infoBtn, fmtFecha, oscuro, inicial, alCambiar}){
  const G = "https://gibs.earthdata.nasa.gov/", W = G + "wmts/epsg3857/best/", Z = 8, DIA = 864e5, CLARO = .95, VELO = [92, 128, 178, 120];
  const CAPA = {limpia:["VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance", 8, "2018-07-31"], real:["VIIRS_NOAA20_DayNightBand_At_Sensor_Radiance", 8, "2024-03-25"],
    cielo:["VIIRS_NOAA20_Clear_Sky_Confidence_Night", 7, "2018-03-14"]};
  const url = (c, d, z, x, y) => `${W}${CAPA[c][0]}/default/${d}/GoogleMapsCompatible_Level${CAPA[c][1]}/${z}/${y}/${x}.png`;
  const ymd = t => new Date(t).toISOString().slice(0, 10), mas = (d, n) => ymd(Date.parse(d) + n * DIA);
  const g = L.layerGroup(), E = {modo:"limpia", noche:null, antes:null, comparar:false, velo:true, opac:1};
  // the nights of a shared map come inside its link: only real dates and known options are taken
  const poner = o => { for (const k of ["noche", "antes"]) if (/^\d{4}-\d\d-\d\d$/.test(o[k])) E[k] = o[k]; E.modo = o.modo === "real" ? "real" : "limpia"; E.comparar = !!o.comparar; E.velo = o.velo !== false; };
  if (inicial) poner(inicial);
  let map = null, ult = null, err = "", faltan = new Set(), pueblos = null, pop = null, cerrando = false, turno = 0;

  // ---- reading the pictures back to numbers, with NASA's own colour tables
  const memo = new Map();
  const unaVez = (k, f) => { if (!memo.has(k)) { if (memo.size > 150) memo.delete(memo.keys().next().value); const p = f(); memo.set(k, p); p.catch(() => memo.delete(k)); } return memo.get(k); };
  const tabla = n => unaVez("t" + n, async () => { const r = await fetch(`${G}colormaps/v1.3/${n}.xml`); if (!r.ok) throw new Error("tabla " + r.status); const m = new Map();
    for (const e of (await r.text()).matchAll(/<ColorMapEntry rgb="(\d+),(\d+),(\d+)" transparent="false"[^>]*?value="\[([\d.]+)/g)) m.set(+e[1] << 16 | +e[2] << 8 | +e[3], +e[4]); return m; });
  // null = NASA has no picture there for that night
  const pixeles = (c, d, z, x, y) => unaVez([c, d, z, x, y].join(), async () => { const r = await fetch(url(c, d, z, x, y)); if (r.status === 404 || r.status === 400) return null; if (!r.ok) throw new Error("GIBS " + r.status);
    const im = await createImageBitmap(await r.blob()), cv = document.createElement("canvas"); cv.width = cv.height = 256; const q = cv.getContext("2d", {willReadFrequently:true}); q.drawImage(im, 0, 0); return q.getImageData(0, 0, 256, 256).data; });
  async function cuadro(c, d, lat, lng){   // the 5 × 5 squares (z8, about 610 m each) around a point
    const T = await tabla(c === "cielo" ? "VIIRS_Clear_Sky_Confidence" : "VIIRS_DayNightBand_At_Sensor_Radiance"), n = 256 * 2 ** Z, s = 2 ** (Z - CAPA[c][1]);
    const X = Math.floor((lng + 180) / 360 * n), Y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n), v = [];
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const x = Math.floor((X + i) / s), y = Math.floor((Y + j) / s), a = await pixeles(c, d, CAPA[c][1], x >> 8, y >> 8);
      if (!a) return null; const k = ((y & 255) * 256 + (x & 255)) * 4; v.push(a[k + 3] ? T.get(a[k] << 16 | a[k + 1] << 8 | a[k + 2]) ?? NaN : NaN); }
    return v; }
  // vieja: NASA repeated the value of the night before (clouds) · medida: clear sky · parcial: in between
  async function leer(d, lat, lng){
    const [v, p, c] = await Promise.all([cuadro("limpia", d, lat, lng), cuadro("limpia", mas(d, -1), lat, lng), cuadro("cielo", d, lat, lng)]); if (!v) return null;
    const ok = v.filter(x => !isNaN(x)); if (!ok.length) return null;
    const br = v.map((x, i) => i).filter(i => v[i] >= 1), ig = p && br.length ? br.filter(i => v[i] === p[i]).length / br.length : null, cl = c ? c.filter(x => x >= CLARO).length / 25 : null;
    const e = br.length >= 3 && ig === 1 || (cl == null || cl < .8) && ig >= .8 ? "vieja" : cl >= .8 ? "medida" : "parcial";
    return {m:ok.reduce((a, b) => a + b, 0) / ok.length, tope:ok.some(x => x >= 38.2), e}; }
  const DICE = {medida:["#1d7a46", "cielo despejado, medida esa noche"], parcial:["#b26a00", "nublado en parte: puede tener luz de noches anteriores"], vieja:["#b71c1c", "nublado: es luz de una noche anterior"]};
  const n1 = x => x.toLocaleString("es-CO", {minimumFractionDigits:1, maximumFractionDigits:1});
  const linea = (d, r) => `<div class="luzl"><b>${fmtFecha(d)}</b>: ${r ? `<b>${n1(r.m)}</b>${r.tope ? " o más" : ""}<br><span style="color:${DICE[r.e][0]}">${DICE[r.e][1]}</span>` : "la NASA aún no tiene lectura de esa noche"}</div>`;
  async function lectura(lat, lng){
    const ds = E.comparar ? [E.antes, E.noche] : [E.noche], R = await Promise.all(ds.map(d => leer(d, lat, lng))), [a, b] = R;
    let fin = "";
    if (E.comparar) {
      if (!a || !b || a.e !== "medida" || b.e !== "medida") fin = `<div class="luzl"><b>No se pueden comparar estas dos noches aquí.</b></div><div class="luzl" data-busca>Buscando noches despejadas…</div>`;
      else if (a.m < 1) fin = `<div class="luzl">Hay muy poca luz aquí para comparar.</div>`;
      else { const c = Math.round((b.m / a.m - 1) * 100), t = a.m >= 8 ? 25 : 60;
        fin = `<div class="luzl">Cambio: <b>${c > 0 ? "+" : c < 0 ? "−" : ""}${Math.abs(c)} %</b>${a.tope || b.tope ? " (aproximado: hay celdas tan brillantes que superan la escala)" : ""}<br><span class="sub">Con esta cantidad de luz es común que cambie hasta un ${t} % sin que haya ocurrido un evento.</span></div>`; } }
    else if (a && a.e !== "medida") fin = `<div class="luzl" data-busca>Buscando una noche despejada…</div>`;
    return `<div class="luzt">Luz nocturna en unos 3 km alrededor</div>${ds.map((d, i) => linea(d, R[i])).join("")}${fin}<span class="sub">Promedio en nW/cm²·sr, NASA Black Marble. Una disminución no prueba un corte de energía.</span>`; }
  // clouds are the rule here (in December 2026 a town was measured one night in four): look for the nearest clear nights at this point
  async function despejada(d, paso, lat, lng){
    for (let i = 0; i < 20; i += 5) { const ds = [0, 1, 2, 3, 4].map(k => mas(d, (i + k) * paso)).filter(x => x <= ult.limpia && x >= CAPA.limpia[2]); if (!ds.length) return null;
      const R = await Promise.all(ds.map(x => leer(x, lat, lng))), k = R.findIndex(r => r?.e === "medida"); if (k >= 0) return ds[k]; }
    return null; }
  async function sugerir(e, lat, lng, fin){
    const q = e.querySelector("[data-busca]"); if (!q) return; const [a, b] = E.comparar ? await Promise.all([despejada(E.antes, -1, lat, lng), despejada(E.noche, 1, lat, lng)]) : [null, await despejada(E.noche, -1, lat, lng)];
    if (!q.isConnected) return;
    q.innerHTML = !b ? (E.comparar ? `Desde el ${fmtFecha(E.noche)} no ha habido aquí una noche despejada.` : "No hubo una noche despejada aquí en los 20 días anteriores.")
      : E.comparar && !a ? `No hubo una noche despejada aquí en los 20 días antes del ${fmtFecha(E.antes)}.`
      : `<button type="button" class="luzb">${E.comparar ? `Comparar ${fmtFecha(a)} y ${fmtFecha(b)}` : `Ver ${fmtFecha(b)}`}</button><br><span class="sub">${E.comparar ? "Las noches despejadas más cercanas aquí" : "La última noche despejada aquí"}</span>`;
    q.querySelector("button")?.addEventListener("click", ev => { ev.stopPropagation(); if (a) E.antes = a; E.noche = b; const suyo = pop?._luz; pintar(); dibujar(); if (!suyo) { e.dataset.luz = `${lat},${lng}`; llenar(e.parentElement); } });
    fin(); }
  const hueco = (lat, lng) => `<div class="luzpop" data-luz="${lat.toFixed(5)},${lng.toFixed(5)}"><span class="sub">Leyendo la luz de noche…</span></div>`;
  function llenar(raiz){ for (const e of raiz?.querySelectorAll("[data-luz]") || []) { const [la, lo] = e.dataset.luz.split(",").map(Number); delete e.dataset.luz;
    const fin = () => { if (pop?.isOpen() && raiz.contains(e)) { pop._updateLayout(); pop._updatePosition(); pop._adjustPan(); } };   // not update(): it would write the first text again
    (E.noche ? lectura(la, lo) : Promise.reject(new Error("sin fecha"))).then(h => { e.innerHTML = h; fin(); return sugerir(e, la, lo, fin); }).catch(x => { console.warn("Luces", x); e.innerHTML = `<span class="sub">La NASA no respondió con la luz de este punto. Intente de nuevo.</span>`; }); } }

  // ---- what is drawn
  const Velo = L.GridLayer.extend({createTile(co, listo){ const cv = L.DomUtil.create("canvas"); cv.width = cv.height = 256;
    Promise.all([tabla("VIIRS_Clear_Sky_Confidence"), pixeles("cielo", this.options.dia, co.z, co.x, co.y)]).then(([T, a]) => { if (a) { const q = cv.getContext("2d"), im = q.createImageData(256, 256);
      for (let k = 0; k < a.length; k += 4) { const v = a[k + 3] ? T.get(a[k] << 16 | a[k + 1] << 8 | a[k + 2]) : 0; if (!(v >= CLARO)) im.data.set(VELO, k); } q.putImageData(im, 0, 0); } listo(null, cv); }, e => listo(e, cv));
    return cv; }});
  function imagen(d){
    const t = L.tileLayer(url(E.modo, d, "{z}", "{x}", "{y}"), {pane:"luces", maxNativeZoom:Z, maxZoom:22, opacity:E.opac, zIndex:1, attribution:'Luces: <a href="https://www.earthdata.nasa.gov/data/projects/black-marble" target="_blank" rel="noopener">NASA Black Marble</a> / GIBS'});
    t.on("tileerror", () => { if (!faltan.has(d)) { faltan.add(d); pintar(); } }); t.on("tileload", () => { if (faltan.delete(d)) pintar(); });
    return L.layerGroup(E.modo === "limpia" && E.velo ? [t, new Velo({pane:"luces", maxNativeZoom:7, maxZoom:22, opacity:E.opac, zIndex:2, dia:d})] : [t]); }
  let izq = null; const corta = d => map.getSize().x < 600 ? fmtFecha(d).replace(/ \d{4}$/, "") : fmtFecha(d);   // the labels of the bar have little room on a phone
  const cerrarSwipe = () => { if (!mia) return; cerrando = true; Swipe.cerrar(map); cerrando = false; mia = false; }; let mia = false;
  function dibujar(){
    if (!map || !E.noche) return; faltan.clear(); if (izq) g.removeLayer(izq);
    izq = imagen(E.comparar ? E.antes : E.noche); g.addLayer(izq); cerrarSwipe();
    if (E.comparar) { Swipe.abrir(map, {opciones:[{id:"luz", name:corta(E.noche), make:() => imagen(E.noche)}], rotulo:"↔️ Luces: antes y después", izquierda:corta(E.antes),
      alCerrar:() => { mia = false; if (cerrando) return; E.comparar = false; if (map.hasLayer(g)) { dibujar(); pintar(); } }}); mia = true; }
    if (pop?.isOpen() && pop._luz) { pop.setContent(pop._luz()); llenar(pop.getElement()); }
    alCambiar?.(); }

  // ---- names of the towns: on a black map nothing else says where each light is. A tap reads that town
  const nombres = L.layerGroup();
  function ponerNombres(){ nombres.clearLayers(); if (!map || !pueblos || map.getZoom() < 9) return;
    for (const [n, [la, lo]] of Object.entries(pueblos)) L.marker([la, lo], {pane:"lucesN", title:"Leer la luz de " + n, icon:L.divIcon({className:"luzn", html:`<span>${esc(n.replace(/ \(.*/, ""))}</span>`, iconSize:[0, 0]})})
      .on("click", e => { L.DomEvent.stop(e); const c = () => `<div class="flpop"><b>${esc(n)}</b>${hueco(la, lo)}</div>`; pop = L.popup({maxWidth:250, minWidth:190, autoPanPaddingTopLeft:[map.getSize().x < 600 ? 10 : 60, 60], autoPanPaddingBottomRight:[map.getSize().x < 600 ? 10 : 250, 10]}).setLatLng([la, lo]).setContent(c()); pop._luz = c; pop.openOn(map); }).addTo(nombres); }

  // ---- legend with the controls
  const leg = L.control({position:"topright"}); let el = null;
  const fecha = (k, t) => `<div class="luzf"><span>${t}</span><span class="luzd"><button type="button" class="isv" data-p="${k},-1" aria-label="${t}: noche anterior">‹</button><input type="date" data-f="${k}" aria-label="${t}" value="${E[k] || ""}" min="${CAPA[E.modo][2]}" max="${ult?.[E.modo] || ""}"><button type="button" class="isv" data-p="${k},1" aria-label="${t}: noche siguiente"${E[k] >= ult?.[E.modo] ? " disabled" : ""}>›</button></span></div>`;
  const contenido = () => `<button type="button" class="irx" aria-label="Cerrar leyenda" title="Cerrar leyenda">✕</button><button type="button" class="iropen" title="Mostrar leyenda">Luces de la noche</button>`
    + `<div class="hd">Luces de la noche ${infoBtn("luces", "luces de la noche")}</div>`
    + (err ? `<div class="ft luzm">${err} <button type="button" class="isv" data-r>Reintentar</button></div>` : !ult ? `<div class="ft">Cargando…</div>`
      : `<div class="cup">${E.comparar ? fecha("antes", "Antes") + fecha("noche", "Después") : fecha("noche", "Noche")}
          <label class="luzc"><input type="checkbox" data-c="comparar"${E.comparar ? " checked" : ""}> Comparar dos noches</label>
          <label class="luzc"><input type="checkbox" data-c="real"${E.modo === "real" ? " checked" : ""}> Ver con nubes y luna</label>
          ${E.modo === "limpia" ? `<label class="luzc"><input type="checkbox" data-c="velo"${E.velo ? " checked" : ""}> Marcar lo nublado</label>` : ""}</div>`
        + `<div class="r"><span class="sw" style="background:linear-gradient(90deg,#070707,#808080,#ffffff)"></span><span>Menos a más luz</span></div>`
        + (E.modo === "limpia" ? (E.velo ? `<div class="r"><span class="sw" style="background:#3a506f"></span><span>Nublado: luz de noches anteriores</span></div>` : "") : `<div class="r">Las nubes se ven grises y ocultan o difuminan las luces.</div>`)
        + (faltan.size ? `<div class="ft luzm">La NASA no entregó la imagen del ${[...faltan].map(fmtFecha).join(" ni la del ")}. Elija otra noche.</div>` : "")
        + `<div class="ft">Madrugada de cada fecha, hacia la 1:30 a. m. ${map?.getZoom() < 9 ? "Acérquese para ver los nombres de las poblaciones." : "Toque una población para consultar su luz nocturna."}</div>`);
  const pintar = () => { if (el) el.innerHTML = contenido(); };
  const fijar = (k, d) => { const min = CAPA[E.modo][2], max = ult[E.modo]; if (!/^\d{4}-\d\d-\d\d$/.test(d || "")) return pintar(); E[k] = d < min ? min : d > max ? max : d; };
  leg.onAdd = () => { el = L.DomUtil.create("div", "irleg isleg luzleg"); el.dataset.capa = "luces"; pintar();
    el.addEventListener("click", e => { const p = e.target.closest("[data-p]")?.dataset.p.split(",");
      if (p) { fijar(p[0], mas(E[p[0]], +p[1])); pintar(); dibujar(); el.querySelector(`[data-p="${p}"]`)?.focus({preventScroll:true}); } else if (e.target.closest("[data-r]")) cargar();
      else if (e.target.closest(".irx")) el.classList.add("min"); else if (e.target.closest(".iropen")) el.classList.remove("min"); });
    el.addEventListener("change", e => { const {f, c} = e.target.dataset, v = e.target.checked; if (f) fijar(f, e.target.value); else if (c === "real") { E.modo = v ? "real" : "limpia"; fijar("noche", E.noche); fijar("antes", E.antes); }
      else if (c) E[c] = v; else return; pintar(); dibujar(); });
    L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; };
  leg.onRemove = () => { el = null; };

  // newest night of each picture (GIBS DescribeDomains)
  const ultima = async c => { const r = await fetch(`${W}1.0.0/${CAPA[c][0]}/default/GoogleMapsCompatible_Level${CAPA[c][1]}/all/${ymd(Date.now() - 45 * DIA)}--${ymd(Date.now() + DIA)}.xml`), m = /<Domain>([^<]*)</.exec(await r.text()), d = m?.[1].split(",").pop().split("/");
    const f = d && (d[1] || d[0]); if (!/^\d{4}-\d\d-\d\d$/.test(f || "")) throw new Error("sin fechas"); return f; };
  async function cargar(){
    const yo = ++turno; err = ""; pintar();
    try { const [limpia, real] = await Promise.all([ultima("limpia"), ultima("real")]); if (yo !== turno) return; ult = {limpia, real}; }
    catch (e) { console.warn("Luces", e); if (yo === turno) { err = "No se pudo leer la lista de noches de la NASA."; pintar(); } return; }
    fijar("noche", E.noche || ult[E.modo]); fijar("antes", E.antes || mas(E.noche, -7)); pintar(); if (map?.hasLayer(g)) dibujar(); }
  const zoom = () => { ponerNombres(); pintar(); };
  g.on("add", () => { map = g._map; for (const [k, z] of [["luces", 256], ["lucesN", 590]]) if (!map.getPane(k)) { const p = map.createPane(k); p.style.zIndex = z; if (z < 300) p.style.pointerEvents = "none"; }   // over the base map, under the other layers
    map._luces = g.cuando; leg.addTo(map); nombres.addTo(map); oscuro(true); map.on("zoomend", zoom); map.on("popupopen", abrio); map.on("popupclose", cerro); if (ult) dibujar(); else cargar();
    if (pueblos) ponerNombres(); else fetch("data/horas-ideam-lugares.json").then(r => r.json()).then(d => { pueblos = d; if (map.hasLayer(g)) ponerNombres(); }).catch(e => console.warn("Luces: pueblos", e)); });
  const cerro = () => map.getContainer().classList.remove("luzp");
  const abrio = e => { map.getContainer().classList.add("luzp"); if (e.popup !== pop) pop = e.popup; llenar(e.popup.getElement()); };
  g.on("remove", () => { cerrarSwipe(); leg.remove(); nombres.remove(); map.off("zoomend", zoom); map.off("popupopen", abrio); map.off("popupclose", cerro); cerro(); if (pop?._luz) map.closePopup(pop); oscuro(false); });
  // for the municipality pop-ups of the tablero (a tap anywhere reads that point) and for shared maps
  g.hueco = p => map?.hasLayer(g) && p ? hueco(p.lat, p.lng) : "";
  g.poner = poner;
  g.estado = () => E.noche ? {modo:E.modo, noche:E.noche, antes:E.antes, comparar:E.comparar, velo:E.velo} : undefined;
  g.cuando = () => E.comparar ? `madrugadas del ${fmtFecha(E.antes)} y del ${fmtFecha(E.noche)}` : E.noche ? `madrugada del ${fmtFecha(E.noche)}` : "";
  const css = document.createElement("style");
  css.textContent = `.luzleg{width:216px}.luzf{display:flex;justify-content:space-between;align-items:center;gap:6px;margin:4px 0;font-weight:600}.luzd{display:flex;gap:3px;align-items:center}
.luzleg input[type=date]{font:12px var(--sans);width:104px;height:26px;padding:2px 4px;border:1px solid #b9c6d6;border-radius:6px;background:#fff;color:#17221f;box-sizing:border-box}
.luzleg .isv:disabled{opacity:.35;cursor:default}.luzc{display:flex;gap:6px;align-items:center;margin:4px 0;cursor:pointer}.luzc input{margin:0;flex:none}.luzm{color:#b71c1c!important}
.luzn span{position:absolute;transform:translate(-50%,6px);white-space:nowrap;font:600 11.5px/1.2 var(--sans);color:#fff;text-shadow:0 0 3px #000,0 0 3px #000,0 1px 2px #000;padding:3px 5px;cursor:pointer}
.luzp .swbar{z-index:399}
.luzb{font:600 12px var(--sans);padding:6px 10px;border:1px solid #0b2a5b;border-radius:6px;background:#0b2a5b;color:#fff;cursor:pointer}
.luzpop{margin-top:5px}.luzt{font-weight:600}.luzl{margin:4px 0}
@media (max-width:600px){.irleg.luzleg{width:194px;max-width:194px;font-size:11px}.irleg.luzleg.min{width:auto}.luzleg .ft:not(.luzm){display:none}}
@media (pointer:coarse){.luzleg .isv{min-width:32px;min-height:34px}.luzleg input[type=date]{height:34px;width:100px;font-size:16px}.luzleg fdmy-t{font-size:12px!important}.luzc{min-height:28px;margin:1px 0}.luzf{flex-wrap:wrap}}`;
  document.head.append(css);
  return g;
}
