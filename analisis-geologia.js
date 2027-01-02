// ⛏ Geología en Análisis espacial (Jack 2027-01-01: pasó del Visor de lluvia 3D a esta página): la capa «Mapa geológico» del mapa 2D
// y la vista 3D con el mapa geológico del SGC y el corte que abre el relieve. El mapa, el corte y sus textos son de geologia3d.js;
// esto es lo que les presta la página. Lo de la vista 3D se carga al abrirla. Se carga antes de analisis.js (usa sus funciones después).
// analisis.html#geologia abre la vista de una vez.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const trae = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.append(s); });
const unaVez = f => { let p = null; return () => p ||= f().catch(e => { p = null; throw e; }); };
const geoDatos = unaVez(async () => { geoCss(); if (typeof Geologia === "undefined") await trae("geologia3d.js?v=4"); await Geologia.cargar(); });

// ---------- la capa del mapa 2D ----------
const geoLayers = () => ({geo:{n:"Mapa geológico", d:"SGC · tipo de roca o deslizamientos, fallas y pliegues · toque el mapa para ver cada roca", e:"⛏", on:false, g:L.layerGroup(), dib:drawGeo}});
let geoPol = null, geoLey = innerWidth > 900;
const geoOn = () => map.hasLayer(LAY.geo.g) && !!geoPol;
async function drawGeo(){ await geoDatos(); const g = LAY.geo.g; if (geoPol) return;
  map.createPane("geol").style.zIndex = 350; map.getPane("geol").style.pointerEvents = "none"; const r = L.canvas({pane:"geol", padding:.3}), D = Geologia.datos, de = f => ({renderer:r, interactive:false, stroke:true, weight:.5, color:"#4a4238", opacity:.45, fillOpacity:.65, fillColor:Geologia.colorDe(f.properties.c)});
  geoPol = L.geoJSON(D.mapa, {style:de, interactive:false, attribution:"Geología: SGC"}).addTo(g); geoPol.de = de;
  L.geoJSON(D.lineas, {interactive:false, style:f => ({renderer:r, interactive:false, weight:f.properties.t === "f" ? 1.6 : 1.1, color:f.properties.t === "f" ? "#b00020" : "#224a8a", opacity:.85})}).addTo(g); }
function legendGeo(rows){ if (!geoOn()) return; rows.push(`<details class="geol"${geoLey ? " open" : ""}><summary><b>Mapa geológico</b></summary>${Geologia.leyenda()}<button type="button" class="btn sm navy" data-geo3>⛏ Cortar el relieve en 3D</button></details>`); }
function tapGeo(ll){ if (!geoOn()) return false; const u = Geologia.en(ll[1], ll[0]); if (!u) return false;
  abrirPop(ll, `<div class="pc"><div class="pt">⛏ ${esc(u.n)}</div><div class="geop">${Geologia.ficha(u, true)}</div>${popBtn("⛏ Cortar el relieve aquí, en 3D", () => abrirGeo(ll))}<div class="pf">Fuente: SGC, mapa geológico del Tolima. Deslizamientos: SIMMA</div></div>`); return true; }
document.addEventListener("toggle", e => { if (e.target.matches?.("details.geol")) geoLey = e.target.open; }, true);
document.addEventListener("click", e => { const q = e.target.closest?.("[data-gq]"); if (e.target.closest?.("[data-geo3]")) abrirGeo();
  if (q && !q.closest("#gv")) { Geologia.modo = q.dataset.gq; GV?.herr.pinta(); geoPol?.setStyle(geoPol.de); legend(); } });
const FUENTES_GEO = () => [["⛏ Geología", "Servicio Geológico Colombiano, mapa geológico del departamento del Tolima, con sus fallas, pliegues e inclinaciones medidas. Lo que se ve debajo de la superficie en el corte 3D es una interpretación, no una medición. Deslizamientos: inventario y catálogo SIMMA del SGC. Mapa regional: no es adecuado para decidir sobre un lote o una vivienda."]];

// ---------- la vista 3D ----------
const GEO_CSS = `#gv{--navy:#0b2a5b;--fg:#17221f;--muted:#56645f;--line:#d6dcda;--panel:#fff;--soft:#f0f3f6;color-scheme:light;position:fixed;inset:0;z-index:1500;background:#fff;color:var(--fg);display:flex;flex-direction:column;font:14px/1.42 var(--sans)}
#gv .gcab{display:flex;gap:10px;align-items:center;background:#c8102e;color:#fff;border-bottom:4px solid #0b2a5b;padding:max(8px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left))}#gv .gcab h2{margin:0;font-size:16px;flex:1;min-width:0}#gv .gcab .b{background:#ffffff26;border-color:#ffffff8c;color:#fff}
#gv .gcu{flex:1;min-height:0;display:flex;position:relative}#gv .mapwrap{position:relative;flex:1;min-width:0;height:auto;order:0;overflow:hidden;background:#dde5ea;--sim-fa:#f1f5f7;--sim-fb:#c3d0d9}#gmap{position:absolute;inset:0;background:none}
#glado{width:370px;flex:none;overflow:auto;overscroll-behavior:contain;border-left:1px solid var(--line);padding:0 14px 30px;background:#fff}
#gv .b{font:inherit;font-weight:600;border:1px solid #b9c2bf;background:#fff;color:inherit;border-radius:8px;padding:7px 10px;white-space:nowrap;cursor:pointer}#gv .b:disabled{opacity:.5}
#gv .flota{position:absolute;z-index:4;left:10px;right:54px;top:10px;display:flex;flex-wrap:wrap;gap:6px}#gv .flota .b,#gv .flota select{box-shadow:0 1px 5px #0003;font-size:13px}#gv .flota .b[aria-pressed=true]{background:#0b2a5b;border-color:#0b2a5b;color:#fff}#gv .flota #geocorte:not([aria-pressed=true]){background:#c8102e;border-color:#c8102e;color:#fff}
#gv select{font:inherit;width:auto;border:1px solid #b9c2bf;border-radius:8px;background:#fff;color:inherit;padding:7px 8px}#gv .geo-ej select{width:100%}
#gv .gbar{display:block;width:calc(100% + 28px);margin:0 -14px;position:sticky;top:0;z-index:2;border:0;border-bottom:1px solid var(--line);border-radius:0;text-align:left;padding:10px 14px;background:#f4f6f5}#gv .gbar::after{content:"Plegar »";float:right;font-weight:500;color:var(--muted)}
#gabre{position:absolute;right:0;top:50%;z-index:4;writing-mode:vertical-rl;border-radius:9px 0 0 9px!important;border-right:0!important;box-shadow:0 1px 5px #0003;display:none}#gv.pleg #glado{display:none}#gv.pleg #gabre{display:block}
#gv h2{font-size:16px;margin:0 0 2px;line-height:1.25}#gv h3{font-size:13.5px;margin:16px 0 4px;color:var(--navy)}#gv p{margin:6px 0}#gv .sub{color:var(--muted);font-size:12.5px;opacity:1}#gv .mal{color:#9a3d00;font-weight:600}#gv a:not(.b){color:var(--navy)}
#gv .ojo{background:#fff4d6;border-left:4px solid #d99a00;border-radius:6px;padding:8px 10px;margin:6px 0 10px;font-size:13px}
#gcapas{border-bottom:1px solid var(--line);padding:10px 0}#gcapas label{display:flex;gap:8px;align-items:center;font-weight:600;cursor:pointer;padding:3px 0}#gcapas input{width:17px;height:17px;accent-color:#0b2a5b}#gcapas .m{margin:0 0 6px 25px;font-size:12.5px;color:var(--muted)}#gcapas details>summary{cursor:pointer;color:var(--navy);font-weight:600;padding:5px 0}#gcapas summary.t{font-size:13px;font-weight:700;padding:0 0 4px}
#gpunto{padding-top:12px}#gavi{position:absolute;z-index:5;left:10px;bottom:10px;max-width:calc(100% - 130px);background:#fffffff2;box-shadow:0 1px 6px #0004;border-radius:9px;padding:7px 11px;font-size:13px}#gcarga{position:absolute;inset:0;z-index:6;display:grid;place-content:center;text-align:center;background:#e8edf0;color:#0b2a5b;font-weight:600;padding:20px}
.geol summary{cursor:pointer}.geo-m{display:inline-flex;border-radius:9px;padding:2px;background:#e6ebe9;border:0}.geo-m button{font:600 12px var(--sans);border:0!important;background:none!important;color:#33424d!important;border-radius:7px;padding:5px 9px!important;cursor:pointer}.geo-m button[aria-pressed=true]{background:#fff!important;color:#0b2a5b!important;box-shadow:0 1px 3px #0003}
.geol .ley,#gv .ley{display:flex;flex-wrap:wrap;gap:2px 9px;color:var(--fg)}.geol{max-width:250px}.geol .ley span,#gv .ley span{display:inline-flex;align-items:center;gap:4px}.geol .ley i,#gv .ley i{width:16px;height:11px;border-radius:3px;border:1px solid #0003;flex:none}.geol .ley i.geo-fl,#gv .ley i.geo-fl{height:3px;border:0;background:#b00020}.geol .btn{margin-top:6px}
.geop p{margin:5px 0;font-size:12.5px}.geop .sub{color:var(--muted);font-size:12px}.geop .geo-pt{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px}
#gv .gglobo .maplibregl-popup-content{padding:12px 14px;border-radius:12px;font:13.5px/1.4 var(--sans);width:300px;max-height:min(420px,52vh);overflow:auto}#gv .gglobo h2{font-size:15.5px;margin-right:22px}#gv .gglobo .maplibregl-popup-close-button{width:32px;height:32px;font-size:19px}
@media (max-width:900px){#gv .gcu{flex-direction:column}#glado{width:auto;max-height:46%;border-left:0;border-top:1px solid var(--line);padding-bottom:max(20px,env(safe-area-inset-bottom))}#gv .gbar::after{content:"Plegar ▾"}#gabre{writing-mode:horizontal-tb;right:10px;top:auto;bottom:38px;border-radius:9px!important;border-right:1px solid #b9c2bf!important}#gv .flota .b,#gv .flota select{font-size:12.5px;padding:8px}#gavi{font-size:12px;max-width:calc(100% - 24px)}#gv .maplibregl-ctrl-scale,#gv:has(.gglobo) #gabre{display:none}}
@media (pointer:coarse){#gcapas label{min-height:38px}#gcapas summary{padding:9px 0!important}#gv .b{min-height:38px}}`;
const geoCss = () => { if (document.querySelector("#gcss")) return; const e = document.createElement("style"); e.id = "gcss"; e.textContent = GEO_CSS; document.head.append(e); };
let GV = null;   // {el, m, herr}: se arma una vez y se esconde al cerrarla
const GEO_BASES = [["igact", "Topográfico IGAC"], ["igach", "Satélite con vías"], ["igacs", "Satélite"], ["osm", "Calles"]];

async function armarGeo(){
  geoCss();
  const el = document.createElement("div"); el.id = "gv"; el.classList.toggle("pleg", innerWidth <= 900); el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Geología del Tolima en 3D");
  el.innerHTML = `<div class="gcab"><button type="button" class="b" data-g="volver">← Volver a Análisis</button><h2>⛏ Geología del Tolima</h2></div><div class="gcu"><div class="mapwrap"><div id="gmap"></div>
    <div class="flota"><select id="gbase" aria-label="Mapa base"></select><button type="button" class="b" data-g="cut" aria-pressed="true">🧊 Quitar alrededores</button><button type="button" class="b" data-g="norte">⬆ Norte</button></div>
    <button type="button" class="b" id="gabre" data-g="pleg">◂ Geología</button><div id="gavi" role="status" hidden></div><div id="gcarga">Cargando el mapa…</div></div>
    <aside id="glado" aria-label="Geología"><button type="button" class="b gbar" data-g="pleg">Geología</button><div id="gcapas"></div><div id="gpunto"></div></aside></div>`;
  document.body.append(el); const q = s => el.querySelector(s); let listo = false;
  el.addEventListener("click", e => { const k = e.target.closest("[data-g]")?.dataset.g; if (k === "volver") cerrarGeo(); else if (k === "pleg") { el.classList.toggle("pleg"); GV?.m.resize(); } else if (listo) GV.boton(k); });
  try {
    if (typeof SinLogos === "undefined") await trae("sinlogos.js?v=1"); if (typeof SimMapa === "undefined") await trae("simulacion-mapa.js?v=10"); if (typeof Teselas === "undefined") await trae("visor-teselas.js?v=4");
    await geoDatos(); const cab = await getJSON("data/horas-ideam-lugares.json").catch(() => ({})); const CH = Memoria3D.ligero, CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches, lim = S.lim, dep = lim.dep, polis = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates, anillos = polis(dep).map(p => p[0]);
    Teselas.region(anillos); const ig = await MapasIGAC.enRelieve().catch(e => { console.warn(e); return null; }), nada = {visibility:"none"}, FC = {type:"FeatureCollection", features:[]}, V = {d3:true, cut:true, base:ig ? "igact" : "osm"}, on = {geol:true, borde:true};
    const ras = [["igach", MapasIGAC.de("igach").t, MapasIGAC.ATTR, 15], ["igacs", MapasIGAC.de("igacs").t, MapasIGAC.ATTR, 15], ["osm", "https://tile.openstreetmap.org/{z}/{x}/{y}.png", "© OpenStreetMap", 19]], src = {dem:Teselas.relieve(CH ? 11 : 12), hs:Teselas.relieve(CH ? 11 : 12), ...(ig ? {...ig.fuentes, ig:{...ig.fuentes.ig, tiles:ig.fuentes.ig.tiles.map(Teselas.url)}} : {}),
      dep:{type:"geojson", data:{type:"Feature", properties:{}, geometry:dep}, attribution:"Límites: DANE"}, mun:{type:"geojson", data:{type:"FeatureCollection", features:lim.mun.map(([n, , g]) => ({type:"Feature", properties:{n}, geometry:g}))}}, zona:{type:"geojson", data:FC}, munp:{type:"geojson", data:{type:"FeatureCollection", features:lim.mun.filter(([n]) => cab[n]).map(([n]) => ({type:"Feature", properties:{n}, geometry:{type:"Point", coordinates:[cab[n][1], cab[n][0]]}}))}}};
    for (const [k, t, a, z] of ras) src["b-" + k] = {type:"raster", tiles:[Teselas.url(t)], tileSize:256, maxzoom:z, attribution:a};
    const ln = (id, s, c, w, o = 1, layout = {}) => ({id, type:"line", source:s, layout:{"line-join":"round", ...layout}, paint:{"line-color":c, "line-width":w, "line-opacity":o}});
    const m = Memoria3D.crear({container:q("#gmap"), center:[-75.25, 4.1], zoom:7.2, maxPitch:80, maxZoom:17, minZoom:5.5, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, CH ? 1.5 : 2), canvasContextAttributes:{antialias:!CH && (devicePixelRatio || 1) < 2},
      locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "NavigationControl.ResetBearing":"Arrastre para girar; toque para poner el norte arriba", "AttributionControl.ToggleAttribution":"Fuentes", "Popup.Close":"Cerrar"},
      style:{version:8, transition:{duration:0, delay:0}, ...(ig ? {sprite:ig.sprite, glyphs:Teselas.letras(ig.glyphs)} : {}), sources:src, terrain:{source:"dem", exaggeration:1}, layers:[{id:"fondo", type:"background", paint:{"background-color":"#dfe5e2"}}, ...(ig?.abajo || []), ...ras.map(([k]) => ({id:"b-" + k, type:"raster", source:"b-" + k, layout:nada, paint:{"raster-fade-duration":0}})),
        {id:"hs", type:"hillshade", source:"hs", paint:{"hillshade-exaggeration":.4, "hillshade-shadow-color":"#1d2430"}}, ln("mun-b", "mun", "#fff", 3, .55), ln("mun", "mun", "#2b3a45", 1.1), ln("dep-b", "dep", "#fff", 5, .55), ln("dep", "dep", "#2b3a45", 2.4), ln("zona-b", "zona", "#fff", 6, .9), ln("zona", "zona", "#c8102e", 3), ln("marca", "dep", "#000", 1, 0, nada), ...(ig?.arriba || []),
        ...(ig ? [{id:"mun-n", type:"symbol", source:"munp", maxzoom:10, layout:{"text-field":["get", "n"], "text-font":["Arial Regular"], "text-size":["interpolate", ["linear"], ["zoom"], 7, 10.5, 10, 14], "text-padding":4}, paint:{"text-color":"#1c2830", "text-halo-color":"#fff", "text-halo-width":1.4}}] : [])]}});
    window.geoMapa = m;   // pruebas
    m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right"); m.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-right");
    m.once("idle", () => { const c = q(".maplibregl-ctrl-attrib"); c?.classList.remove("maplibregl-compact-show"); c?.removeAttribute("open"); });
    SimMapa.noche(0); await SimMapa.vestir(m, {c:SimMapa.corte({p:anillos}), antes:"marca", fondo:Geologia.FONDO, tramos:900});
    SimMapa.cielo({"sky-color":"#9ec5e8", "horizon-color":"#e8eef5", "fog-color":"#e8eef5", "sky-horizon-blend":.6, "horizon-fog-blend":.6, "fog-ground-blend":.6});
    // los nombres del mapa topográfico, solo dentro del Tolima cuando no hay alrededores
    const simple = (r, e) => { if (r.length < 4) return r; let k = 0, mx = 0; const a = r[0], b = r.at(-1), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); for (let i = 1; i < r.length - 1; i++) { const d = l ? Math.abs((r[i][0] - a[0]) * dy - (r[i][1] - a[1]) * dx) / l : Math.hypot(r[i][0] - a[0], r[i][1] - a[1]); if (d > mx) { mx = d; k = i; } } return mx > e ? [...simple(r.slice(0, k + 1), e).slice(0, -1), ...simple(r.slice(k), e)] : [a, b]; };
    const r0 = anillos[0], mitad = r0.length >> 1, dentro = ["within", {type:"Polygon", coordinates:[[...simple(r0.slice(0, mitad + 1), .008).slice(0, -1), ...simple(r0.slice(mitad), .008)]]}], nuevo = f => ["all", "any"].includes(f[0]) ? [f[0], ...f.slice(1).map(nuevo)] : typeof f[1] === "string" ? [f[0], ["get", f[1]], f[2]] : f;
    const LETRAS = (ig?.arriba || []).map(l => [l.id, l.filter || null, l.filter ? ["all", nuevo(l.filter), dentro] : dentro]);
    let avT = 0, pop = null; const dice = t => { const a = q("#gavi"); a.textContent = t; a.hidden = !t; clearTimeout(avT); if (t) avT = setTimeout(() => { a.hidden = true; }, 6000); }, cierra = () => { pop?.remove(); pop = null; };
    const globo = (lo, la, html) => { cierra(); pop = new maplibregl.Popup({maxWidth:"316px", className:"gglobo", focusAfterOpen:false}).setLngLat([lo, la]).setHTML(html).addTo(m); };
    const panel = () => { const ab = q("#gcapas .mas")?.open, pl = q("#gcapas .cp"); q("#gcapas").innerHTML = `<details class="cp"${!pl || pl.open ? " open" : ""}><summary class="t">Capas</summary><label><input type="checkbox" data-c="geol"${on.geol ? " checked" : ""}> Mapa geológico del SGC</label>${on.geol ? `<div class="m">${Geologia.leyenda()}</div>` : ""}<label><input type="checkbox" data-c="borde"${on.borde ? " checked" : ""}> Geología en los bordes del bloque</label>${on.borde ? `<div class="m">${Geologia.leyendaB()}</div>` : ""}<details class="mas"${ab ? " open" : ""}><summary>Fuente y grado de certeza</summary>${Geologia.INFO}<h3>Los bordes</h3>${Geologia.INFOB}</details></details>`; };
    const lado = () => { const e = q("#gpunto"), h = GV?.herr; if (h?.abierto) return h.lado(e); const z = S.zona; e.innerHTML = `<h2>Corte del relieve</h2><p>Toque el mapa para ver el tipo de roca y su comportamiento.</p><p><b>⛏ Cortar el relieve</b> abre el terreno en el lugar que usted toque y muestra la geología del subsuelo.</p>${z ? `<p><button type="button" class="b" data-g="zona">⛏ Cortar por el centro de ${esc(z.label)}</button></p>` : ""}`; };
    const hoja = (id, v) => { if (innerWidth <= 900 || v) { el.classList.toggle("pleg", !v); m.resize(); } };
    const bases = () => { for (const l of m.getStyle().layers) if (l.id.startsWith("ig-")) { const v = V.base === "igact" ? "visible" : "none"; if ((l.layout?.visibility || "visible") !== v) m.setLayoutProperty(l.id, "visibility", v); } for (const [k] of ras) m.setLayoutProperty("b-" + k, "visibility", V.base === k ? "visible" : "none"); };
    const vista = () => { q("[data-g=cut]").setAttribute("aria-pressed", V.cut); for (const [id, a, b] of LETRAS) m.setFilter(id, V.cut ? b : a, {validate:false}); Teselas.cortar(m, V.cut); SimMapa.poner(V.cut, false); GV?.herr.refresca(); };
    q("#gbase").innerHTML = GEO_BASES.filter(b => ig || b[0] !== "igact").map(([k, n]) => `<option value="${k}"${k === V.base ? " selected" : ""}>${n}</option>`).join(""); q("#gbase").onchange = e => { V.base = e.target.value; bases(); };
    q("#gcapas").addEventListener("change", e => { const k = e.target.dataset.c; if (k) { on[k] = e.target.checked; cierra(); setTimeout(panel); } });
    panel(); bases(); vista();
    const herr = Geologia.crear({m, S:V, on, esc, num:(v, d = 0) => v.toLocaleString("es-CO", {maximumFractionDigits:d}), panel:() => { panel(); geoPol?.setStyle(geoPol.de); legend(); }, lado, hoja, globo, flota:q(".flota"), capas:q("#gcapas"), antes:"mun-b", letras:() => LETRAS, alAbrir:() => { cierra(); const c = q("#gcapas .cp"); if (c) c.open = false; }, dice});
    m.on("click", e => { if (!herr.toca(e)) cierra(); });
    const centro = z => { const [la, lo] = centroid(z); herr.abrir(); return herr.corta({lngLat:{lng:lo, lat:la}}); };
    GV = {el, m, herr, lado, V, cierra, panel, boton(k){ if (k === "cut") { V.cut = !V.cut; vista(); } else if (k === "norte") m.easeTo({bearing:0, duration:CALMA ? 0 : 700}); else if (k === "zona" && S.zona) centro(S.zona); },
      zona(){ const z = S.zona; m.getSource("zona").setData(z ? {type:"Feature", properties:{}, geometry:polysToGj(z.polys)} : FC); if (z) { const b = zoneBox(z); m.fitBounds([[b.w, b.s], [b.e, b.n]], {padding:80, maxZoom:13.5, pitch:55, bearing:0, duration:0}); } else m.jumpTo(SimMapa.vistaBloque()); }};
    listo = true; lado(); return GV;
  } catch (e) { el.remove(); throw e; } }

let geoArma = null, geoZona, geoFoco = null;
async function abrirGeo(ll){
  if (!S.lim) return; if (!window.maplibregl) return toast("No se pudo cargar la vista 3D."); geoFoco ||= document.activeElement;
  if (GV) { GV.el.hidden = false; Memoria3D.abrir(GV.m); GV.m.resize(); GV.herr.refresca(); GV.herr.pinta(); GV.panel(); GV.lado(); }
  try { await (geoArma ||= armarGeo()); } catch (e) { console.warn("Geología", e); geoArma = null; return toast("No se pudo abrir la geología en 3D. Revise la conexión e intente de nuevo."); }
  if (GV.el.hidden) return; if (geoZona !== S.zona || geoZona === undefined) { geoZona = S.zona; GV.zona(); }
  document.querySelector("#gcarga")?.remove(); document.querySelector("#gv [data-g=volver]").focus({preventScroll:true});
  if (Array.isArray(ll)) { GV.herr.abrir(); GV.herr.corta({lngLat:{lng:ll[1], lat:ll[0]}}); } }
function cerrarGeo(){ const el = document.querySelector("#gv"); if (!el) return; if (GV) { GV.cierra(); GV.herr.cerrar(); Memoria3D.cerrar(GV.m); } el.hidden = true; if (location.hash === "#geologia") history.replaceState(null, "", location.pathname + location.search); geoFoco?.focus?.({preventScroll:true}); geoFoco = null; map.invalidateSize(); }
document.addEventListener("keydown", e => { if (e.key !== "Escape" || !GV || GV.el.hidden) return; if (GV.el.querySelector(".gglobo")) GV.cierra(); else if (GV.herr.abierto) GV.herr.cerrar(); else cerrarGeo(); });
