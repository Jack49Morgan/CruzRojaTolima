// 🚁 Drone flight planner, part 2 of 3: the «Vuelo» tab of Planificación de operativo (operativo.html). Needs Leaflet and vuelo-calculo.js.
// Flights are kept in the plan (plan.datos.vuelos), so they travel with it: other devices, shared links and the .html file.
// VueloDron.abrir(ctx): ctx = {map, D(), editar, save(), toast(html), ask(msg), askText(msg, value), aviso(msg), dialog(title, body, buttons), hint(html, buttons),
//   download(blob, name), herramienta(o|null): marks the map as busy, panel(open), dems(): elevation models of the plan, demAltura(capa, lat, lon), ubicacion(): Promise<[lat, lon]>, otros(): Promise<plans>}
const VueloDron = (() => {
  const C = VueloCalc, $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const num = (s, d = null) => { const n = parseFloat(String(s ?? "").replace(",", ".").trim()); return isFinite(n) ? n : d; };
  const f1 = (n, d = 1) => (+n).toLocaleString("es-CO", {maximumFractionDigits:d}), fm = m => m >= 1000 ? f1(m / 1000, 2) + " km" : Math.round(m) + " m";
  const ft = s => { s = Math.round(s); return s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`; };
  const slug = s => (s || "vuelo").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 50) || "vuelo";
  const TIPOS = {area:{e:"▦", n:"Mapear una zona"}, corredor:{e:"〰️", n:"Seguir un río o vía"}, orbita:{e:"⭕", n:"Rodear un punto"}, espiral:{e:"🌀", n:"Espiral"}, pano:{e:"🌐", n:"Panorámica 360°"}};
  const CAP = {foto:"Una foto en cada punto", intervalo:"Fotos por intervalo (se activan manualmente)", video:"Video", nada:"Nada"};
  let X = null, G = null, GP = null, v = null, sel = new Set(), varios = false, draft = null, base = null, R = {}, sim = null, viento = null, abiertos = new Set(), tok = 0, tT = null, pila = [], rehacer = [], herr = null, arrastra = null, mk = null, fp = null;
  const vuelos = () => X.D().vuelos ||= [];
  const wide = () => matchMedia("(min-width:901px)").matches;

  // ---------- ground heights: the SAT relief, or a drone model (DSM/DTM) of this plan ----------
  // One flight uses one source only: a drone model can have another zero (ellipsoid), so mixing them would be off by metres.
  const demDe = q => q.cfg.dem && q.cfg.dem !== "sat" ? X.dems().find(c => c.id === q.cfg.dem) : null;
  const sueloDe = q => { const c = demDe(q); return async (la, lo) => { try { if (c) { const z = await X.demAltura(c, la, lo); return z === z ? z : null; } return typeof Relieve === "undefined" ? null : await Relieve.altura(la, lo); } catch { return null; } }; };
  async function llenar(q){   // ground height of everything that does not have it yet
    const s = sueloDe(q), pon = async (o, p) => { const z = await s(...p); if (z != null && o.p === p) o.z = +z.toFixed(1); };
    await Promise.all([...q.wps, ...q.pois].filter(o => o.z == null).map(o => pon(o, o.p)));
    if (q.desp && q.dz == null) { const p = q.desp, z = await s(...p); if (z != null && q.desp === p) q.dz = +z.toFixed(1); }
  }
  const borraZ = q => { for (const o of [...q.wps, ...q.pois]) delete o.z; delete q.dz; };

  // ---------- changes, undo ----------
  const foto = () => { if (!v) return; pila.push(JSON.stringify(v)); if (pila.length > 60) pila.shift(); rehacer = []; };
  function vuelve(de, a){ if (!v || !de.length) return false; a.push(JSON.stringify(v)); const o = JSON.parse(de.pop()); for (const k of Object.keys(v)) delete v[k]; Object.assign(v, o); sel = new Set([...sel].filter(i => i < v.wps.length)); cambio(); return true; }
  const deshacer = () => activo() && !draft && vuelve(pila, rehacer), otraVez = () => activo() && !draft && vuelve(rehacer, pila);
  const activo = () => !!(X && v && !$("#p-vuelo")?.hidden);
  function cambio({guarda = true, pinta = true} = {}){ if (guarda && X.editar && !draft) X.save(); clearTimeout(tT); tT = setTimeout(calcular, 120); dibujar(); if (pinta) panel(); }
  const actual = () => draft?.v || v;
  async function calcular(){
    const t = ++tok; if (!v) return;
    if (draft) { await construir(); if (t !== tok) return; }
    const q = actual(), antes = JSON.stringify([q.dz, q.wps.map(w => w.z)]); await llenar(q); if (t !== tok) return;
    const T = C.tiempos(q), P = await C.perfil(q, sueloDe(q)); if (t !== tok) return;
    clima(q);
    R = {q, T, P, A:C.revisar(q, P, T, viento?.d), n:C.partes(q).length}; if (sim) { sim.t = Math.min(sim.t, T.mision); }
    if (!draft && X.editar && antes !== JSON.stringify([q.dz, q.wps.map(w => w.z)])) X.save();
    dibujar(); if (draft) numerosDraft(); else resultados();
  }
  // wind now at the take-off point (Open-Meteo forecast)
  async function clima(q){ const p = q.desp || q.wps[0]?.p; if (!p) return; const k = p.map(z => z.toFixed(2)).join(); if (viento?.k === k && Date.now() - viento.t < 6e5) return; viento = {k, t:Date.now()};
    try { const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p[0].toFixed(3)}&longitude=${p[1].toFixed(3)}&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation&wind_speed_unit=ms`), c = (await r.json()).current;
      viento.d = {v:c.wind_speed_10m, r:c.wind_gusts_10m, de:c.wind_direction_10m, l:c.precipitation}; if (v) calcular(); } catch {} }

  // ---------- flights ----------
  const nuevo = (n, o = {}) => ({id:C.uid(), n, creado:new Date().toISOString(), desp:null, cfg:{...C.CFG}, wps:[], pois:[], comps:{}, ...o});
  function abrirVuelo(q, ajusta = true){ cerrarSim(); v = q; v.cfg = {...C.CFG, ...v.cfg}; v.pois ||= []; v.comps ||= {}; sel = new Set(); draft = null; pila = []; rehacer = []; R = {}; cambio({guarda:false}); if (ajusta) encuadre(); }
  function cerrar(){ cerrarSim(); quitaHerr(); v = null; draft = null; sel = new Set(); R = {}; tok++; dibujar(); panel(); }
  function encuadre(){ const q = actual(), P = [...q.wps.map(w => w.p), ...(q.desp ? [q.desp] : [])]; if (P.length > 1) X.map.fitBounds(L.latLngBounds(P), {maxZoom:19, paddingTopLeft:[60, 90], paddingBottomRight:[60, 40]}); else if (P.length) X.map.setView(P[0], Math.max(X.map.getZoom(), 16)); }
  async function crear(){ const n = await X.askText("Nombre del vuelo", "Vuelo " + (vuelos().length + 1)); if (n === null) return; const q = nuevo(n.trim() || "Vuelo " + (vuelos().length + 1)); vuelos().push(q); abrirVuelo(q); X.save(); ponerDespegue(true); }

  // ---------- map tools ----------
  function quitaHerr(){ if (!herr) return; const h = herr; herr = null; if (h.click) X.map.off("click", h.click); h.fuera?.(); X.map.getContainer().style.cursor = ""; X.hint(null); X.herramienta(null); }
  function ponHerr(html, btns, h){ X.stop(); quitaHerr(); herr = h; X.herramienta({vuelo:true, free:() => { if (herr === h) { h.cancela?.(); quitaHerr(); } }}); X.map.closePopup(); X.panel(false); X.map.getContainer().style.cursor = "crosshair"; if (h.click) X.map.on("click", h.click);
    const box = X.hint(html, btns.map(([t, cls], i) => [t, cls, "v" + i])); btns.forEach(([,, fn], i) => box.querySelector(`[data-h=v${i}]`).onclick = fn); }
  const ll = e => C.r7([e.latlng.lat, e.latlng.lng]);
  const fin = () => { quitaHerr(); X.panel(true); panel(); };
  function ponerDespegue(primero){
    const pon = p => { foto(); v.desp = p; delete v.dz; fin(); cambio(); };
    ponHerr("🛫 <b>Despegue</b>: toque el sitio exacto de despegue. Las alturas se miden desde ese punto.", [["📍 Mi ubicación", "", async () => { try { const p = await X.ubicacion(); X.map.setView(p, Math.max(X.map.getZoom(), 17)); pon(C.r7(p)); } catch { X.toast("No se pudo leer el GPS."); } }], [primero ? "Después" : "Cancelar", "", fin]], {click:e => pon(ll(e))}); }
  function ponerPuntos(){
    const agrega = e => { foto(); const u = v.wps.at(-1), w = C.wp(ll(e), u?.h ?? 50, u?.m || "s", {ac:[]}); if (u?.g != null) w.g = u.g; if (u?.v) w.v = u.v; v.wps.push(w); sel = new Set([v.wps.length - 1]); cambio(); };
    ponHerr("✏️ <b>Puntos</b>: toque el mapa para agregar cada punto de la ruta.", [["Listo", "red", fin], ["↶ Quitar último", "", () => { if (!v.wps.length) return; foto(); v.wps.pop(); sel = new Set(); cambio(); }]], {click:agrega}); }
  function ponerPoi(luego){
    ponHerr("🎯 <b>Punto de interés</b>: toque el lugar hacia donde debe apuntar la cámara.", [["Cancelar", "", fin]], {click:e => { foto(); const p = {id:C.uid(), n:"Interés " + (v.pois.length + 1), p:ll(e), h:0, m:"s"}; v.pois.push(p); fin(); cambio(); luego?.(p); X.toast("Listo. Ahora indique qué puntos apuntan hacia él: elija un punto y defina su rumbo."); }}); }
  // draw a line or an area by tapping
  function trazar(forma, html, listo){
    const pts = [], l = forma === "area" ? L.polygon([], {color:"#ff8c00", weight:3, dashArray:"6 5", fillOpacity:.12, interactive:false}) : L.polyline([], {color:"#ff8c00", weight:4, dashArray:"6 5", interactive:false}); l.addTo(GP); const min = forma === "area" ? 3 : 2;
    const pinta = () => { l.setLatLngs(pts); };
    ponHerr(html, [["Terminar", "red", () => { if (pts.length < min) return X.toast(`Toque al menos ${min} puntos.`); const p = pts.slice(); quitaHerr(); X.panel(true); listo(p); }], ["↶", "", () => { pts.pop(); pinta(); }], ["Cancelar", "", fin]],
      {click:e => { pts.push(ll(e)); pinta(); }, fuera:() => GP.removeLayer(l)}); }

  // ---------- components: area, corridor, orbit, spiral, panorama ----------
  const INI = {area:{h:80, m:"s", fro:75, lat:70, ang:null, tilt:-90, cap:"foto", cruz:false, margen:0, vel:5, mp:12}, corredor:{h:60, m:"s", fro:75, lat:70, tilt:-90, cap:"foto", ancho:0, vel:5, mp:12},
    orbita:{r:40, h:40, m:"c", n:12, vueltas:1, sentido:1, ini:0, cap:"video", hp:0}, espiral:{r:50, r2:20, h:30, h2:70, m:"c", n:12, vueltas:2, sentido:1, ini:0, cap:"video", hp:0}, pano:{h:60, m:"s", n:8, filas:[0, -30, -60], abajo:true}};
  // geometry already in the plan that fits this kind of mission
  function delPlan(t){ const D = X.D(), out = [], tipo = t === "area" ? "pg" : t === "corredor" ? "ln" : "pt";
    for (const e of D.elementos || []) if (e.g.t === tipo && e.cat !== "resaltar") out.push([X.nombre(e), e.g.c]);
    for (const c of D.vectores || []) for (const f of c.f) { const n = `${c.n}${f.n ? ": " + f.n : ""}`; if (t === "area" && f.t === "a") f.g.forEach(g => out.push([n, g[0]])); else if (t === "corredor" && f.t === "l") f.g.forEach(g => out.push([n, g])); else if (tipo === "pt" && f.t === "p") out.push([n, f.g]); if (out.length > 80) return out; }
    return out; }
  const limpia = c => { c = c.map(p => C.r7(p)); if (c.length > 3 && C.dist(c[0], c.at(-1)) < .5) c.pop(); return c; };
  function empezar(t){
    const xs = delPlan(t), dibuja = () => t === "area" ? trazar("area", "▦ <b>Zona</b>: toque las esquinas del área por cartografiar.", c => borrador(t, c)) : t === "corredor" ? trazar("linea", "〰️ <b>Río o vía</b>: toque el recorrido, punto por punto.", c => borrador(t, c))
      : ponHerr(`${TIPOS[t].e} <b>${TIPOS[t].n}</b>: toque el centro.`, [["Cancelar", "", fin]], {click:e => { const p = ll(e); quitaHerr(); X.panel(true); borrador(t, p); }});
    if (!xs.length) return dibuja();
    X.dialog(TIPOS[t].e + " " + TIPOS[t].n, `<button type="button" class="btn red" id="vdib" style="width:100%;justify-content:center">✏️ Dibujar en el mapa</button><p class="small muted" style="margin:12px 0 6px">O usar un elemento que ya está en el plan:</p><div class="items">${xs.map(([n], i) => `<div class="it" data-x="${i}"><span class="nm">${esc(n)}</span></div>`).join("")}</div>`, [["Cancelar"]]);
    const d = $("#dlg"); $("#vdib").onclick = () => { d.close(); dibuja(); }; d.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { d.close(); const g = xs[b.dataset.x][1]; borrador(t, Array.isArray(g[0]) ? limpia(g) : C.r7(g)); });
  }
  function borrador(t, c, id){ const k = id || C.uid(), ya = id && v.comps[id]; draft = {id:k, t, c, nuevo:!id, par:{...INI[t], ...(ya ? JSON.parse(JSON.stringify(ya.par)) : {})}, v:JSON.parse(JSON.stringify(v))}; if ((t === "orbita" || t === "espiral") && !draft.par.poi) draft.par.poi = C.uid(); if (ya) draft.giro = v.cfg.giro; sel = new Set(); cerrarSim(); panel(); calcular().then(encuadre); }
  async function construir(){
    const d = draft, q = JSON.parse(JSON.stringify(v)), par = d.par;
    if (par.poi) { let P = q.pois.find(p => p.id === par.poi); if (!P) q.pois.push(P = {id:par.poi, n:"Centro " + (q.pois.length + 1)}); Object.assign(P, {p:d.c, h:par.hp || 0, m:"s"}); delete P.z; }
    const cte = par.m === "c"; let W = C.generar(d.id, cte ? {...d, par:{...par, m:"s"}} : d);
    // «sobre el suelo del centro»: a circle at one level, whatever the ground does around it
    if (cte) { const tmp = {...q, wps:W, pois:[]}, zc = await sueloDe(q)(...d.c); await llenar(tmp); if (zc != null) for (const w of W) if (w.z != null) w.h = +(w.h + zc - w.z).toFixed(1); }
    // camera on by hand or video: fewer points, so extra ones are added where the ground rises or falls
    if ((d.t === "area" || d.t === "corredor") && par.cap !== "foto" && W.length > 1) { const tmp = {...q, wps:W}; await llenar(tmp); W = (await C.seguirTerreno(tmp, sueloDe(q), 5)).wps; }
    const i = q.wps.findIndex(w => w.k === d.id); q.wps = q.wps.filter(w => w.k !== d.id); q.wps.splice(i < 0 ? q.wps.length : i, 0, ...W); q.comps[d.id] = {t:d.t, c:d.c, par};
    // a photo at every point needs the drone still; the others go through without stopping
    if (q.wps.length === W.length && d.giro == null) q.cfg.giro = (d.t === "area" || d.t === "corredor") && par.cap === "foto" || d.t === "pano" ? "para" : d.t === "area" || d.t === "corredor" ? "pasa" : "curva";
    if (draft === d) d.v = q;
  }
  async function aceptar(){ await calcular(); foto(); const q = draft.v; for (const k of Object.keys(v)) delete v[k]; Object.assign(v, q); draft = null; sel = new Set(); cambio(); if (!v.desp) ponerDespegue(true); }
  const inp = (id, l, val, u = "", o = "") => `<label class="f"><span>${l}${u ? ` (${u})` : ""}</span><input data-c="${id}" type="text" inputmode="decimal" value="${val == null ? "" : String(val).replace(".", ",")}" ${o}></label>`;
  const opt = (id, l, xs, val, attr = "data-c") => `<label class="f"><span>${l}</span><select ${attr}="${id}">${xs.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(val) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
  const chk = (id, l, on) => `<label class="small vck"><input type="checkbox" data-c="${id}" ${on ? "checked" : ""}> ${l}</label>`;
  function panelDraft(p){
    const d = draft, q = d.par, map_ = d.t === "area" || d.t === "corredor", m = [["s", "sobre el suelo"], ["d", "sobre el despegue"]];
    let h = `<h3>${TIPOS[d.t].e} ${TIPOS[d.t].n}</h3>`;
    if (d.t === "area") h += `<div class="vpre"><button type="button" class="btn sm" data-pre="orto" title="75 % y 70 % de traslapo, cámara hacia abajo">🗺️ Ortomosaico</button><button type="button" class="btn sm" data-pre="3d" title="80 % y 75 %, cámara a 65° y dos pasadas cruzadas">🧊 Modelo 3D</button><button type="button" class="btn sm" data-pre="rapido" title="Video a 100 m, líneas separadas">⚡ Vistazo rápido</button></div>`;
    if (map_) h += `<div class="vg2">${inp("h", "Altura", q.h, "m")}${inp("gsd", "Detalle", C.gsd(q.h, q.mp).toFixed(1), "cm por píxel")}</div>${opt("m", "Altura medida", m, q.m)}
      <div class="vg2">${inp("fro", "Traslapo adelante", q.fro, "%")}${inp("lat", "Traslapo a los lados", q.lat, "%")}</div>${opt("cap", "Cámara", [["foto", CAP.foto], ["intervalo", CAP.intervalo], ["video", CAP.video]], q.cap)}
      <div class="vg2">${inp("tilt", "Inclinación", q.tilt, "−90 = abajo")}${inp("vel", "Velocidad", q.vel, "m/s")}</div>
      ${d.t === "area" ? `<div class="vg2">${inp("ang", "Dirección de las líneas", q.ang, "°", 'placeholder="automática"')}${inp("margen", "Margen por fuera", q.margen, "m")}</div>${chk("cruz", "Dos pasadas cruzadas (mejor para 3D)", q.cruz)}` : inp("ancho", "Ancho que hay que cubrir", q.ancho, "m; 0 = una pasada")}
      ${opt("mp", "Fotos de", [[12, "12 megapíxeles"], [48, "48 megapíxeles (cada 5 s)"]], q.mp)}`;
    else if (d.t === "pano") h += `<div class="vg2">${inp("h", "Altura", q.h, "m")}${inp("n", "Fotos por vuelta", q.n)}</div>${opt("m", "Altura medida", m, q.m)}${inp("filas", "Inclinaciones", q.filas.join("; "), "°")}${chk("abajo", "Una foto hacia abajo", q.abajo)}<p class="small muted">Las fotos se unen después en el computador (por ejemplo con Hugin). El dron describe un giro muy pequeño, de 1,5 m, para apuntar cada foto.</p>`;
    else { const e = d.t === "espiral"; h += `<div class="vg2">${inp("r", e ? "Radio al empezar" : "Radio", q.r, "m")}${e ? inp("r2", "Radio al final", q.r2, "m") : inp("h", "Altura", q.h, "m")}${e ? inp("h", "Altura al empezar", q.h, "m") + inp("h2", "Altura al final", q.h2, "m") : ""}${inp("vueltas", "Vueltas", q.vueltas)}${inp("n", "Puntos por vuelta", q.n)}</div>
      ${opt("m", "Altura medida", [["c", "sobre el suelo del centro (constante)"], ...m], q.m)}<div class="vg2">${opt("sentido", "Sentido", [[1, "Horario"], [-1, "Antihorario"]], q.sentido)}${inp("ini", "Empieza en", q.ini, "° desde el norte")}</div>${inp("hp", "Altura del objetivo de la cámara", q.hp, "m sobre el suelo")}${opt("cap", "Cámara", [["video", CAP.video], ["foto", CAP.foto], ["nada", CAP.nada]], q.cap)}`; }
    h += `<div id="vnum"></div><div class="vpie"><button type="button" class="btn red" id="vok">${d.nuevo ? "Agregar al vuelo" : "Guardar cambios"}</button><button type="button" class="btn" id="vno">Cancelar</button></div>`;
    p.innerHTML = h;
    const lee = el => { const k = el.dataset.c; if (el.type === "checkbox") q[k] = el.checked; else if (["m", "cap"].includes(k)) q[k] = el.value; else if (k === "ang") q.ang = num(el.value); else if (k === "filas") { const xs = el.value.split(/[;\s]+/).map(s => num(s)).filter(n => n != null && n >= -90 && n <= 60); if (xs.length) q.filas = xs; }
      else if (k === "gsd") { const g = num(el.value); if (g > 0) { q.h = Math.round(C.alturaDeGsd(g, q.mp)); p.querySelector("[data-c=h]").value = q.h; } } else { const n = num(el.value); if (n == null) return; const [a, b] = {h:[2, 500], h2:[2, 500], fro:[0, 95], lat:[0, 95], tilt:[-90, 60], vel:[.5, 12], n:[3, 90], vueltas:[.25, 20], r:[3, 2000], r2:[3, 2000], margen:[0, 300], ancho:[0, 2000], mp:[12, 48], hp:[0, 300]}[k] || [-1e6, 1e6]; q[k] = Math.max(a, Math.min(b, n)); }
      if ((k === "h" || k === "mp") && map_) p.querySelector("[data-c=gsd]").value = C.gsd(q.h, q.mp).toFixed(1).replace(".", ",");
      clearTimeout(tT); tT = setTimeout(calcular, 220); };
    p.querySelectorAll("[data-c]").forEach(el => el.addEventListener(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input", () => lee(el)));
    p.querySelectorAll("[data-pre]").forEach(b => b.onclick = () => { Object.assign(q, {orto:{fro:75, lat:70, tilt:-90, cap:"foto", cruz:false, h:80}, "3d":{fro:80, lat:75, tilt:-65, cap:"foto", cruz:true, h:70}, rapido:{fro:60, lat:30, tilt:-90, cap:"video", cruz:false, h:100, vel:8}}[b.dataset.pre]); panel(); calcular(); });
    $("#vok").onclick = aceptar; $("#vno").onclick = () => { draft = null; cambio({guarda:false}); };
    numerosDraft();
  }
  function numerosDraft(){ const b = $("#vnum"); if (!b || !draft || !R.T || R.q !== draft.v) return; const q = draft.par, s = q.lat != null ? C.separa(q) : null, mapa = draft.t === "area" || draft.t === "corredor", int = C.DRON.inter[q.mp] || 2;
    const vm = s ? s.foto / int : 0, malos = R.A.filter(a => a.k === "mal" && !/despegue\. Las alturas/.test(a.t));
    b.innerHTML = `<div class="vres"><b>${ft(R.T.total)}</b> · ${R.n} ${R.n === 1 ? "batería" : "baterías"} · ${fm(R.T.largo)} · ${R.q.wps.length} puntos${C.nFotos(R.q, R.T) ? ` · ${C.nFotos(R.q, R.T)} fotos` : ""}${draft.t === "area" ? ` · ${f1(X.area(draft.c) / 1e4, 2)} ha` : ""}</div>
      ${mapa && s ? `<div class="small muted">Líneas cada ${f1(s.linea)} m${q.cap !== "video" ? `, fotos cada ${f1(s.foto)} m` : ""}.</div>` : ""}
      ${mapa && q.cap === "intervalo" ? `<div class="vchk ${q.vel > vm ? "mal" : "ojo"}">En DJI Fly configure <b>Disparo temporizado cada ${int} s</b> y actívelo al llegar al primer punto. ${q.vel > vm ? `A ${f1(q.vel)} m/s no alcanza el traslapo: baje a ${f1(vm)} m/s o menos.` : `Hasta ${f1(vm)} m/s alcanza el traslapo.`}</div>` : ""}
      ${mapa && q.cap === "foto" && R.n > 1 ? `<div class="small muted">Detenerse en cada foto toma tiempo. Con «Fotos por intervalo» el dron no se detiene y consume menos baterías, pero usted debe activar el disparo.</div>` : ""}
      ${malos.map(a => `<div class="vchk mal">${a.t}</div>`).join("")}`; }

  // ---------- map drawing ----------
  const NAR = "#ff8c00";
  function dibujar(){
    if (!G) return; G.clearLayers();
    for (const q of vuelos()) { if (q === v || q.oculto || q.wps.length < 2) continue;
      L.polyline(C.camino(q).map(c => c.p), {pane:"lineas", color:NAR, weight:3, opacity:.55, dashArray:"2 6"}).bindTooltip("🚁 " + esc(q.n)).on("click", e => { if (X.ocupado()) return; L.DomEvent.stop(e); abrirVuelo(q, false); X.verTab(); }).addTo(G); }
    const q = actual(); if (!q) { dibujaSim(); return; }
    const ed = X.editar && !draft, W = q.wps, cam = C.camino(q), min = q.cfg.min;
    if (cam.length > 1) {
      L.polyline(cam.map(c => c.p), {pane:"lineas", color:"#fff", weight:6, opacity:.75, interactive:false}).addTo(G);
      L.polyline(cam.map(c => c.p), {pane:"lineas", color:NAR, weight:3.2, interactive:false}).addTo(G);
      // where it flies lower than asked
      if (R.q === q && R.P) { let t = []; const saca = () => { if (t.length > 1) L.polyline(t, {pane:"lineas", color:"#e3001b", weight:5, interactive:false}).addTo(G); t = []; }; for (const c of R.P.Q) if (c.agl != null && c.agl < min) t.push(c.p); else saca(); saca(); }
    }
    if (q.desp) { const m = L.marker(q.desp, {draggable:ed, icon:L.divIcon({className:"", iconSize:[30, 30], iconAnchor:[15, 15], html:`<div class="vdesp">🛫</div>`}), title:"Despegue"}).addTo(G); if (W.length) L.polyline([q.desp, W[0].p], {pane:"lineas", color:"#2a9d4b", weight:2.5, dashArray:"4 6", interactive:false}).addTo(G);
      m.on("dragend", () => { foto(); const p = m.getLatLng(); v.desp = C.r7([p.lat, p.lng]); delete v.dz; cambio(); }); }
    for (const P of q.pois) { const m = L.marker(P.p, {draggable:ed, icon:L.divIcon({className:"", iconSize:[28, 28], iconAnchor:[14, 14], html:`<div class="vpoi">🎯</div>`}), title:P.n}).addTo(G); if (ed) { m.on("click", () => { if (!X.ocupado()) editaPoi(P); }); m.on("dragend", () => { foto(); const p = m.getLatLng(); P.p = C.r7([p.lat, p.lng]); delete P.z;
        const id = Object.keys(v.comps).find(k => v.comps[k].par.poi === P.id); if (id) delete v.comps[id]; cambio(); }); } }
    const muchos = W.length > 140, vis = X.map.getBounds().pad(.2);
    W.forEach((w, i) => { const s = sel.has(i);
      if (muchos && !s) { if (!vis.contains(w.p)) return; const c = L.circleMarker(w.p, {pane:"lineas", radius:4, color:"#fff", weight:1.2, fillColor:w.st ? "#8a949b" : "#0b2a5b", fillOpacity:1, bubblingMouseEvents:false}).addTo(G); c.on("click", e => tocar(i, e)); return; }
      const r = C.rumboEn(q, i), ic = L.divIcon({className:"", iconSize:[24, 24], iconAnchor:[12, 12], html:`<div class="vwp${s ? " on" : ""}${w.st ? " st" : ""}"><i style="transform:rotate(${r}deg)"></i><b>${i + 1}</b></div>`});
      const m = L.marker(w.p, {draggable:ed, icon:ic, zIndexOffset:s ? 500 : 0}).addTo(G); m.on("click", e => tocar(i, e));
      m.on("dragstart", () => { foto(); arrastra = s && sel.size > 1 ? [...sel].map(j => [W[j], W[j].p]) : null; });
      m.on("dragend", () => { const p = m.getLatLng(), o = w.p, n = [p.lat, p.lng]; if (arrastra) for (const [x, p0] of arrastra) { x.p = C.r7([p0[0] + n[0] - o[0], p0[1] + n[1] - o[1]]); delete x.z; delete x.k; } else { w.p = C.r7(n); delete w.z; } if (!sel.has(i)) sel = new Set([i]); cambio(); }); });
    // ＋ between points: insert one there
    if (ed && !muchos && !herr && W.length < 60 && X.map.getZoom() >= 14) for (let i = 0; i + 1 < W.length; i++) { const a = W[i], b = W[i + 1], pa = X.map.latLngToLayerPoint(a.p), pb = X.map.latLngToLayerPoint(b.p); if (pa.distanceTo(pb) < 70) continue;
      const mid = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2]; L.marker(mid, {opacity:.8, icon:L.divIcon({className:"", iconSize:[18, 18], iconAnchor:[9, 9], html:`<div class="vmas">＋</div>`}), title:"Agregar un punto aquí"}).on("click", () => { if (!X.ocupado()) insertar(i); }).addTo(G); }
    // what the camera sees from the chosen point
    if (sel.size === 1 && !sim) { const i = [...sel][0], w = W[i]; if (w) { const f = C.pie(w.p, C.agl(q, w), C.rumboEn(q, i), C.tiltEn(q, i), 400); if (f) L.polygon(f, {pane:"zonas", color:"#1f6fb2", weight:1.5, fillOpacity:.14, interactive:false}).addTo(G); } }
    dibujaSim();
  }
  function tocar(i, e){ if (e) L.DomEvent.stop(e); if (X.ocupado() && !herr) return; if (draft) return;
    const o = e?.originalEvent; if (varios || o?.shiftKey || o?.metaKey || o?.ctrlKey) { sel.has(i) ? sel.delete(i) : sel.add(i); } else sel = new Set([i]); dibujar(); panel(); if (!varios && !herr) { X.panel(true); setTimeout(() => $("#vedit")?.scrollIntoView({block:"nearest"}), 60); } }
  function insertar(i){ const a = v.wps[i], b = v.wps[i + 1]; foto(); const w = b ? C.wp([(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2], +((a.h + (a.m === b.m ? b.h : a.h)) / 2).toFixed(1), a.m, {ac:[]}) : C.wp(C.mover(a.p, C.rumboEn(v, i), 30), a.h, a.m, {ac:[]});
    if (a.v) w.v = a.v; if (a.g != null) w.g = b?.g != null ? (a.g + b.g) / 2 : a.g; if (a.poi && (!b || b.poi === a.poi)) w.poi = a.poi; v.wps.splice(i + 1, 0, w); sel = new Set([i + 1]); cambio(); }
  function editaPoi(P){ X.dialog("🎯 Punto de interés", `<label class="f"><span>Nombre</span><input id="pn" value="${esc(P.n)}"></label><label class="f"><span>Altura del objetivo de la cámara (m sobre el suelo)</span><input id="ph" inputmode="decimal" value="${P.h}"></label>
      <button type="button" class="btn sm" id="pall">🎥 Orientar todos los puntos hacia él</button>`, [["Cancelar"], ["Guardar", "red", "ok"]]); const d = $("#dlg"), g = () => { P.n = $("#pn").value.trim() || P.n; P.h = Math.max(0, num($("#ph").value, P.h)); P.m = "s"; };
    $("#dlgf [data-v=ok]").onclick = () => { foto(); g(); d.close(); cambio(); }; $("#pall").onclick = () => { foto(); g(); for (const w of v.wps) w.poi = P.id; d.close(); cambio(); };
    $("#dlgf").insertAdjacentHTML("beforeend", `<button class="btn" type="button" id="prm">🗑️ Borrar</button>`); $("#prm").onclick = () => { foto(); v.pois = v.pois.filter(x => x !== P); for (const w of v.wps) if (w.poi === P.id) delete w.poi; for (const k of Object.keys(v.comps)) if (v.comps[k].par.poi === P.id) delete v.comps[k]; d.close(); cambio(); }; }

  // ---------- simulation ----------
  function cerrarSim(){ if (sim) { cancelAnimationFrame(sim.raf); sim = null; } GP?.clearLayers(); }
  function simular(t, anda){ const q = actual(); if (!R.T || R.q !== q || q.wps.length < 2) return; sim ||= {t:0, x:sim?.x || 4, raf:0}; if (t != null) sim.t = Math.max(0, Math.min(R.T.mision, t)); if (anda != null) { sim.on = anda; if (anda && sim.t >= R.T.mision - .05) sim.t = 0; cancelAnimationFrame(sim.raf); if (anda) { sim.u = performance.now(); sim.raf = requestAnimationFrame(pasoSim); } } dibujaSim(); }
  function pasoSim(n){ if (!sim?.on) return; sim.t += Math.min(.2, (n - sim.u) / 1000) * sim.x; sim.u = n; if (sim.t >= R.T.mision) { sim.t = R.T.mision; sim.on = false; } dibujaSim(); if (sim.on) sim.raf = requestAnimationFrame(pasoSim); }
    function dibujaSim(){
    const s = $("#vsl"), q = actual(); if (!sim || !R.T || R.q !== q) { if (mk) { GP.removeLayer(mk); mk = null; } if (fp) { GP.removeLayer(fp); fp = null; } return; }
    const e = C.estado(q, R.P.C, R.T, sim.t); if (!e) return; const z = sueloAprox(sim.t), h = q.dz != null && z != null ? e.h + q.dz - z : null, pieza = C.pie(e.p, h ?? e.h, e.r, e.g, 500);
    if (!mk || !GP.hasLayer(mk)) mk = L.marker(e.p, {interactive:false, zIndexOffset:2000, icon:L.divIcon({className:"", iconSize:[34, 34], iconAnchor:[17, 17], html:`<div class="vdron"><svg viewBox="0 0 34 34" width="34" height="34"><path d="M8 8 L26 26 M26 8 L8 26" stroke="#111" stroke-width="3"/><g fill="#fff" stroke="#111" stroke-width="2"><circle cx="8" cy="8" r="5"/><circle cx="26" cy="8" r="5"/><circle cx="8" cy="26" r="5"/><circle cx="26" cy="26" r="5"/></g><path d="M17 3 L22 14 H12 Z" fill="#e3001b" stroke="#fff"/><circle cx="17" cy="17" r="4.5" fill="#111"/></svg></div>`})}).addTo(GP);
    mk.setLatLng(e.p); const el = mk.getElement()?.querySelector("svg"); if (el) el.style.transform = `rotate(${e.r}deg)`;
    if (pieza) { if (!fp || !GP.hasLayer(fp)) fp = L.polygon(pieza, {pane:"zonas", color:"#1f6fb2", weight:1.5, fillOpacity:.2, interactive:false}).addTo(GP); else fp.setLatLngs(pieza); } else if (fp) { GP.removeLayer(fp); fp = null; }
    if (s) { s.value = sim.t; $("#vplay").textContent = sim.on ? "⏸" : "▶"; $("#vread").innerHTML = `Punto ${e.i + 1} · ${ft(sim.t)} · ${h == null ? `${Math.round(e.h)} m sobre el despegue` : `<b>${Math.round(h)} m</b> sobre el suelo`} · ${f1(e.v)} m/s · cámara ${Math.round(e.g)}°`; }
    const l = $("#vpl"); if (l && R.P.Q.length) { const x = 34 + 296 * Math.min(1, dEn(sim.t) / (R.T.largo || 1)); l.setAttribute("x1", x); l.setAttribute("x2", x); }
  }
  const dEn = t => { const T = R.T; let i = 0, d = 0; while (i + 1 < T.lleg.length && t >= T.lleg[i + 1]) d += T.lens[i++] || 0; return i + 1 < T.lleg.length && t > T.sal[i] ? d + T.lens[i] * (t - T.sal[i]) / Math.max(.01, T.lleg[i + 1] - T.sal[i]) : d; };
  const sueloAprox = t => { const Q = R.P?.Q; if (!Q?.length) return null; const k = Math.round(dEn(t) / (R.T.largo || 1) * (Q.length - 1)); return Q[Math.max(0, Math.min(Q.length - 1, k))]?.z ?? null; };

  // ---------- panel ----------
  function panel(){
    const p = $("#p-vuelo"); if (!p) return; const y = p.scrollTop;
    if (draft) panelDraft(p); else if (v) panelVuelo(p); else panelLista(p); p.scrollTop = y;
  }
  function panelLista(p){
    const xs = vuelos();
    p.innerHTML = `<h3>🚁 Vuelos de dron</h3>${X.editar ? `<div class="vpre"><button type="button" class="btn red" id="vnew">＋ Nuevo vuelo</button><label class="btn mfile">📂 Abrir archivo<input type="file" id="vimp" hidden accept=".kmz,.kml,.csv,.zip"></label>${X.otros ? `<button type="button" class="btn" id="votro">📋 De otro plan</button>` : ""}</div>` : ""}
      ${xs.map((q, i) => { const T = C.tiempos({...q, cfg:{...C.CFG, ...q.cfg}, pois:q.pois || []}); return `<div class="lay" data-i="${i}"><div class="hd"><input type="checkbox" ${q.oculto ? "" : "checked"} title="Mostrar en el mapa"><b>${esc(q.n)}</b></div><div class="muted small">${q.wps.length} puntos · ${fm(T.largo)} · ${ft(T.total)}</div>
        <div class="vpre" style="margin:6px 0 0"><button type="button" class="btn sm red" data-a="ab">${X.editar ? "Abrir" : "Ver"}</button>${X.editar ? `<button type="button" class="btn sm" data-a="du">⧉ Duplicar</button><button type="button" class="btn sm" data-a="rm" title="Borrar">🗑️</button>` : ""}</div></div>`; }).join("") || `<p class="muted small">Planee aquí el vuelo y descárguelo para DJI Fly o Litchi. Toque <b>＋ Nuevo vuelo</b> para empezar.</p>`}`;
    $("#vnew")?.addEventListener("click", crear); $("#vimp")?.addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; if (f) importar(f); }); $("#votro")?.addEventListener("click", deOtro);
    p.querySelectorAll("[data-i]").forEach(el => { const q = xs[el.dataset.i]; el.querySelector("input").onchange = e => { q.oculto = !e.target.checked; if (X.editar) X.save(); dibujar(); }; el.querySelector("[data-a=ab]").onclick = () => abrirVuelo(q);
      el.querySelector("[data-a=du]")?.addEventListener("click", () => { const c = JSON.parse(JSON.stringify(q)); c.id = C.uid(); c.n = q.n + " (copia)"; xs.push(c); X.save(); panel(); dibujar(); });
      el.querySelector("[data-a=rm]")?.addEventListener("click", async () => { if (!await X.ask(`¿Borrar el vuelo "${q.n}"?`)) return; X.D().vuelos = xs.filter(x => x !== q); X.save(); panel(); dibujar(); }); });
  }
  const detalle = (k, t, h) => `<details class="vdet" data-d="${k}" ${abiertos.has(k) ? "open" : ""}><summary>${t}</summary><div>${h}</div></details>`;
  function panelVuelo(p){
    const ed = X.editar, c = v.cfg, n = v.wps.length;
    p.innerHTML = `<div class="vcab"><button type="button" class="btn sm" id="vcer" title="Volver a la lista">←</button>${ed ? `<input id="vnom" value="${esc(v.n)}" aria-label="Nombre del vuelo">` : `<b style="flex:1">${esc(v.n)}</b>`}${ed ? `<button type="button" class="btn sm" id="vun" title="Deshacer" ${pila.length ? "" : "disabled"}>↶</button><button type="button" class="btn sm" id="vre" title="Rehacer" ${rehacer.length ? "" : "disabled"}>↷</button>` : ""}<button type="button" class="btn sm" id="vver" title="Ver todo el vuelo">🔍</button></div>
      ${ed ? `<div class="pal vherr"><button type="button" data-t="despegue">🛫 <span>${v.desp ? "Mover despegue" : "<b>Poner despegue</b>"}</span></button><button type="button" data-t="puntos">✏️ <span>Punto por punto</span></button>${Object.entries(TIPOS).map(([k, t]) => `<button type="button" data-t="${k}">${t.e} <span>${t.n}</span></button>`).join("")}<button type="button" data-t="poi">🎯 <span>Punto de interés</span></button></div>` : ""}
      <div id="vresu"></div>
      ${ed && n ? `<div id="vedit"></div>` : ""}
      ${ed && Object.keys(v.comps).some(k => v.wps.some(w => w.k === k)) ? `<h3>Partes del vuelo</h3><div class="items">${Object.entries(v.comps).filter(([k]) => v.wps.some(w => w.k === k)).map(([k, o]) => `<div class="it" data-k="${k}">${TIPOS[o.t].e}<span class="nm">${TIPOS[o.t].n}</span><span class="ms">${v.wps.filter(w => w.k === k).length} puntos</span><button type="button" class="del" data-a="ed" title="Cambiar">✏️</button><button type="button" class="del" data-a="rm" title="Borrar">🗑️</button></div>`).join("")}</div>` : ""}
      ${ed ? detalle("aj", "⚙️ Ajustes del vuelo", `<div class="vg2">${inp("vel", "Velocidad", c.vel, "m/s")}${inp("min", "Altura mínima al suelo", c.min, "m")}</div>
        ${opt("giro", "Al pasar por cada punto", [["curva", "Curva suave que pasa por el punto"], ["pasa", "Línea recta, sin parar"], ["para", "Línea recta, para en el punto"], ["redondo", "Redondea la esquina (solo Litchi)"]], c.giro)}
        ${opt("rumbo", "Hacia dónde mira el dron", [["ruta", "Hacia adelante"], ["poi", "Al punto de interés más cercano"], ["fijo", "Siempre al mismo lado"], ["libre", "Control manual con la palanca"]], c.rumbo)}${c.rumbo === "fijo" ? inp("rfijo", "Rumbo", c.rfijo, "° desde el norte") : ""}
        ${opt("gim", "Inclinación de la cámara", [["punto", "La de cada punto, con cambio gradual"], ["poi", "Al punto de interés más cercano"], ["off", "La muevo yo con la rueda"]], c.gim)}
        ${opt("fin", "Al terminar", [["goHome", "Volver al despegue y aterrizar"], ["noAction", "Mantenerse en vuelo estacionario"], ["autoLand", "Aterrizar en ese punto"], ["gotoFirstWaypoint", "Volver al primer punto"]], c.fin)}
        ${opt("rc", "Si se pierde la señal", [["goBack", "Volver al despegue"], ["goContinue", "Seguir la misión"], ["hover", "Quedarse quieto"], ["landing", "Aterrizar"]], c.rc)}
        <div class="vg2">${opt("bat", "Batería", Object.entries(C.DRON.bat).map(([k, b]) => [k, `${b.n} (máx. ${b.max} min)`]), c.bat)}${inp("util", "Minutos por batería", C.utilMin(v), "min")}</div><p class="small muted">DJI mide el máximo sin viento. Los minutos por batería dejan una reserva; cámbielos según su experiencia.</p>
        ${opt("dem", "Altura del terreno", [["sat", "Relieve del SAT (IGAC, GEM-15, Copernicus)"], ...X.dems().map(d => [d.id, "Modelo del dron: " + d.nombre])], c.dem)}`) : ""}
      ${ed && n > 1 ? detalle("todo", "✥ Toda la misión", `<div class="vpre"><button type="button" class="btn sm" data-m="terr">⛰️ Seguir el terreno</button><button type="button" class="btn sm" data-m="inv">⇄ Invertir</button><button type="button" class="btn sm" data-m="idv">↩ Ida y vuelta</button><button type="button" class="btn sm" data-m="rep">🔁 Repetir</button><button type="button" class="btn sm" data-m="mov">✥ Mover</button></div>
        <div class="vg2">${inp("tgiro", "Girar", 0, "°")}${inp("tesc", "Tamaño", 100, "%")}</div><button type="button" class="btn sm" data-m="tra">Aplicar giro y tamaño</button>`) : ""}
      <div class="vpie"><button type="button" class="btn red" id="vdji" ${n > 1 ? "" : "disabled"}>⬇ Archivo para el dron</button></div>`;
    $("#vcer").onclick = cerrar; $("#vver").onclick = encuadre; $("#vun")?.addEventListener("click", deshacer); $("#vre")?.addEventListener("click", otraVez); $("#vdji").onclick = descargas;
    $("#vnom")?.addEventListener("change", e => { v.n = e.target.value.trim() || v.n; X.save(); });
    p.querySelectorAll("[data-t]").forEach(b => b.onclick = () => ({despegue:() => ponerDespegue(), puntos:ponerPuntos, poi:() => ponerPoi()}[b.dataset.t] || (() => empezar(b.dataset.t)))());
    p.querySelectorAll("details").forEach(d => d.ontoggle = () => d.open ? abiertos.add(d.dataset.d) : abiertos.delete(d.dataset.d));
    p.querySelectorAll("[data-k]").forEach(el => { const k = el.dataset.k, o = v.comps[k]; el.onclick = () => { sel = new Set(v.wps.map((w, i) => w.k === k ? i : -1).filter(i => i >= 0)); dibujar(); panel(); };
      el.querySelector("[data-a=ed]").onclick = e => { e.stopPropagation(); borrador(o.t, o.c, k); }; el.querySelector("[data-a=rm]").onclick = e => { e.stopPropagation(); foto(); v.wps = v.wps.filter(w => w.k !== k); if (o.par.poi) v.pois = v.pois.filter(x => x.id !== o.par.poi); delete v.comps[k]; sel = new Set(); cambio(); }; });
    p.querySelectorAll("[data-d=aj] [data-c]").forEach(el => el.onchange = () => { foto(); const k = el.dataset.c; if (["vel", "min", "rfijo", "util"].includes(k)) { const x = num(el.value); if (x != null) c[k] = k === "vel" ? Math.max(.5, Math.min(16, x)) : k === "rfijo" ? C.n360(x) : Math.max(1, x); } else c[k] = el.value;
      if (k === "bat") c.util = null; if (k === "dem") borraZ(v); if (k === "giro" && c.giro === "redondo") v.wps.forEach((w, i) => { if (w.cs == null && i && i < v.wps.length - 1) w.cs = +Math.min(20, C.dist(w.p, v.wps[i - 1].p) * .4, C.dist(w.p, v.wps[i + 1].p) * .4).toFixed(1); });
      if ((k === "rumbo" || k === "gim") && c[k] === "poi" && !v.pois.length) X.toast("Agregue primero un 🎯 punto de interés."); cambio(); });
    p.querySelectorAll("[data-m]").forEach(b => b.onclick = () => entera(b.dataset.m, p));
    editor(); resultados();
  }
  async function entera(m, p){
    if (m === "terr") { if (v.wps.some(w => w.m !== "s")) return X.aviso("Para seguir el terreno, las alturas deben ir «sobre el suelo». Elija todos los puntos y cámbielo."); await llenar(v); const r = await C.seguirTerreno(v, sueloDe(v), 5); if (!r.n) return X.toast("La ruta ya sigue el terreno (diferencia menor de 5 m)."); foto(); v.wps = r.wps; sel = new Set(); X.toast(`Se agregaron ${r.n} puntos para seguir el terreno.`); }
    if (m === "inv") { foto(); C.invertir(v); sel = new Set(); }
    if (m === "idv") { foto(); const q = JSON.parse(JSON.stringify(v)); C.invertir(q); const g = v.wps.some(w => w.ac?.some(a => a.t === "graba")); if (g) { for (const w of [...v.wps]) w.ac = (w.ac || []).filter(a => a.t !== "para"); for (const w of q.wps) w.ac = (w.ac || []).filter(a => a.t !== "graba"); } v.wps.push(...q.wps.slice(1)); v.comps = {}; for (const w of v.wps) delete w.k; }
    if (m === "rep") { const n = num(await X.askText("¿Cuántas veces en total debe recorrerse la ruta?", "2")); if (!(n > 1)) return; foto(); const una = JSON.stringify(v.wps.map(w => { const {k, ...o} = w; return o; })); v.wps = Array.from({length:Math.min(20, Math.round(n))}, () => JSON.parse(una)).flat(); v.comps = {}; sel = new Set(); }
    if (m === "tra") { const g = num(p.querySelector("[data-c=tgiro]").value, 0), e = num(p.querySelector("[data-c=tesc]").value, 100) / 100; if (!g && e === 1) return; foto(); C.transformar(v, {giro:g, escala:Math.max(.05, Math.min(20, e))}); }
    if (m === "mov") { return ponHerr("✥ <b>Mover</b>: toque dónde debe quedar el centro de la misión.", [["Cancelar", "", fin]], {click:e => { foto(); const c = C.centro(v), a = ll(e), d = C.dist(c, a), b = C.rumbo(c, a) * Math.PI / 180; C.transformar(v, {dn:d * Math.cos(b), de:d * Math.sin(b)}); fin(); cambio(); }}); }
    cambio();
  }
  // edit one point, or many at once
  function editor(){
    const b = $("#vedit"); if (!b) return; const n = v.wps.length; sel = new Set([...sel].filter(i => i < n)); const I = [...sel].sort((x, y) => x - y), W = I.map(i => v.wps[i]);
    const cab = `<h3>${!I.length ? "Puntos" : I.length === 1 ? `Punto ${I[0] + 1} de ${n}` : `${I.length} puntos elegidos`}</h3><div class="vpre"><button type="button" class="btn sm" data-e="ant" title="Anterior">◀</button><button type="button" class="btn sm" data-e="sig" title="Siguiente">▶</button><button type="button" class="btn sm${varios ? " on" : ""}" data-e="var">☑ Varios</button><button type="button" class="btn sm" data-e="todos">Todos</button>${I.length ? `<button type="button" class="btn sm" data-e="nada">Ninguno</button>` : ""}</div>`;
    const igual = f => { const a = f(W[0]); return W.every(w => f(w) === a) ? a : undefined; };
    let h = cab;
    if (!I.length) h += `<p class="small muted">Toque un punto en el mapa para cambiar su altura, cámara o acciones. Con <b>☑ Varios</b> elige muchos a la vez.</p>`;
    else {
      const alt = igual(w => w.h), m = igual(w => w.m), vel = igual(w => w.v || ""), g = igual(w => w.g ?? ""), ru = igual(w => w.poi ? "p:" + w.poi : w.r != null ? "r" : "a"), rv = igual(w => w.r ?? ""), cs = igual(w => w.cs || 0), uno = I.length === 1 ? W[0] : null, ph = 'placeholder="varios"', acs = igual(w => JSON.stringify(w.ac || []));
      h += `<div class="vg2">${inp("h", "Altura", alt, "m", alt == null ? ph : "")}${opt("m", "Medida", [...(m ? [] : [["", "varias"]]), ["s", "sobre el suelo"], ["d", "sobre el despegue"]], m || "")}</div>
        ${uno && uno.z != null && v.dz != null ? `<p class="small muted" style="margin-top:-4px">${Math.round(C.rel(v, uno))} m sobre el despegue · ${Math.round(C.agl(v, uno))} m sobre el suelo · terreno a ${Math.round(uno.z)} m s. n. m.</p>` : ""}
        ${I.length > 1 ? `<p class="small muted" style="margin-top:-4px">Escriba +10 o -10 para subir o bajar todos.</p>` : ""}
        <div class="vg2">${inp("v", "Velocidad", vel, "m/s", `placeholder="${vel == null ? "varias" : "la del vuelo"}"`)}${inp("g", "Cámara", g, "−90 abajo", `placeholder="${g == null ? "varias" : "igual"}"`)}</div>
        <div class="vg2">${opt("ru", "Hacia dónde mira", [...(ru ? [] : [["", "varios"]]), ["a", "Como el vuelo"], ["r", "Rumbo propio"], ...v.pois.map(p => ["p:" + p.id, "🎯 " + p.n])], ru || "")}${ru === "r" ? inp("r", "Rumbo", rv, "° desde el norte", rv == null ? ph : "") : "<span></span>"}</div>
        ${v.cfg.giro === "redondo" ? inp("cs", "Radio de la curva", cs, "m", cs == null ? ph : "") : ""}
        ${uno ? `<div class="vg2"><label class="f"><span>Latitud</span><input data-c="la" value="${uno.p[0]}" inputmode="decimal"></label><label class="f"><span>Longitud</span><input data-c="lo" value="${uno.p[1]}" inputmode="decimal"></label></div>` : ""}
        <div class="small" style="font-weight:600;color:var(--muted)">Acciones al llegar</div>${acs === undefined ? `<p class="small muted" style="margin:2px 0">Los puntos tienen acciones distintas. <button type="button" class="btn sm" data-e="sinac">Quitar todas</button></p>` : (W[0].ac || []).map((a, k) => `<div class="vac"><span>${C.ACC[a.t].e} ${C.ACC[a.t].n}</span>${C.ACC[a.t].u ? `<input data-ac="${k}" inputmode="decimal" value="${String(a.v).replace(".", ",")}"><i>${C.ACC[a.t].u}</i>` : ""}<button type="button" class="del" data-acx="${k}" title="Quitar">✕</button></div>`).join("")}
        <select data-e="mas" style="width:100%;margin:4px 0 8px"><option value="">＋ Agregar una acción…</option>${Object.entries(C.ACC).map(([k, a]) => `<option value="${k}">${a.e} ${a.n}</option>`).join("")}</select>
        <div class="vpre">${uno ? `<button type="button" class="btn sm" data-e="ins">＋ Punto después</button>` : ""}<button type="button" class="btn sm" data-e="rm">🗑️ Borrar${I.length > 1 ? " " + I.length : ""}</button></div>`;
    }
    b.innerHTML = h;
    const va = d => { const i = !I.length ? (d > 0 ? 0 : n - 1) : (I[d > 0 ? I.length - 1 : 0] + d + n) % n; sel = new Set([i]); dibujar(); editor(); X.map.panInside(v.wps[i].p, {padding:[60, 60]}); };
    const E = {ant:() => va(-1), sig:() => va(1), var:() => { varios = !varios; editor(); }, todos:() => { sel = new Set(v.wps.keys()); dibujar(); editor(); }, nada:() => { sel = new Set(); varios = false; dibujar(); editor(); }, ins:() => insertar(I[0]), sinac:() => { foto(); for (const w of W) w.ac = []; cambio(); },
      rm:() => { foto(); v.wps = v.wps.filter((_, i) => !sel.has(i)); sel = new Set(I.length === 1 && v.wps.length ? [Math.min(I[0], v.wps.length - 1)] : []); cambio(); }};
    b.querySelectorAll("button[data-e]").forEach(x => x.onclick = E[x.dataset.e]);
    b.querySelector("[data-e=mas]")?.addEventListener("change", e => { const t = e.target.value; if (!t) return; foto(); for (const w of W) (w.ac ||= []).push({t, ...(C.ACC[t].u ? {v:C.ACC[t].d} : {})}); cambio(); });
    b.querySelectorAll("[data-acx]").forEach(x => x.onclick = () => { foto(); for (const w of W) w.ac.splice(+x.dataset.acx, 1); cambio(); });
    b.querySelectorAll("[data-ac]").forEach(x => x.onchange = () => { const y = num(x.value); if (y == null) return; foto(); for (const w of W) { const a = w.ac[+x.dataset.ac]; a.v = a.t === "gira" ? C.n360(y) : a.t === "inclina" ? Math.max(-90, Math.min(60, y)) : a.t === "zoom" ? Math.max(1, Math.min(4, y)) : Math.max(a.t === "ftiempo" ? 2 : 1, y); } cambio(); });
    b.querySelectorAll("[data-c]").forEach(el => el.onchange = () => { const k = el.dataset.c, s = el.value.trim(), x = num(s), suma = I.length > 1 && /^[+\-−]/.test(s) && k === "h"; if (["h", "r", "cs", "la", "lo"].includes(k) && x == null) return; foto();
      for (const w of W) { if (k === "h") w.h = +Math.max(w.m === "s" ? 1 : -200, Math.min(500, suma ? w.h + num(s.replace("−", "-")) : x)).toFixed(1); if (k === "v") { if (x > 0) w.v = Math.max(.5, Math.min(16, x)); else delete w.v; } if (k === "g") { if (x == null) delete w.g; else w.g = Math.max(-90, Math.min(60, x)); }
        if (k === "m" && s && w.m !== s) { const nh = s === "s" ? C.agl(v, w) : C.rel(v, w); w.m = s; w.h = +nh.toFixed(1); } if (k === "ru" && s) { if (s === "a") { delete w.r; delete w.poi; } else if (s === "r") { const j = v.wps.indexOf(w), r = C.rumboEn(v, j); delete w.poi; w.r = Math.round(r); } else { w.poi = s.slice(2); delete w.r; } }
        if (k === "r") w.r = C.n360(x); if (k === "cs") w.cs = Math.max(0, x); if (k === "la" && Math.abs(x) < 85) { w.p = C.r7([x, w.p[1]]); delete w.z; } if (k === "lo" && Math.abs(x) <= 180) { w.p = C.r7([w.p[0], x]); delete w.z; } } cambio(); });
  }
  const DE = d => ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"][Math.round(d / 45) % 8];
  function resultados(){
    const b = $("#vresu"); if (!b || !v) return; if (v.wps.length < 1) { b.innerHTML = `<p class="small muted" style="margin:10px 0">${v.desp ? "Elija arriba el tipo de vuelo." : "Primero ubique el despegue; después elija el tipo de vuelo."}</p>`; return; }
    if (R.q !== v || !R.T || R.T.lleg.length !== v.wps.length) { b.innerHTML = `<p class="small muted" style="margin:10px 0">Calculando…</p>`; return; }
    const T = R.T, nf = C.nFotos(v, T), w = viento?.d, orden = {mal:0, ojo:1, ok:2}, u = demDe(v);
    b.innerHTML = `<div class="vres"><b>${ft(T.total)}</b> · ${R.n} ${R.n === 1 ? "batería" : "baterías"} · ${fm(T.largo)} · ${v.wps.length} puntos${nf ? ` · ${nf} ${nf === 1 ? "foto" : "fotos"}` : ""}</div>
      ${[...R.A].sort((x, y) => orden[x.k] - orden[y.k]).map(a => `<div class="vchk ${a.k}" ${a.i != null ? `data-w="${a.i}"` : ""}>${a.t}</div>`).join("")}
      ${w ? `<div class="small muted">🌬 Viento ahora: ${f1(w.v)} m/s del ${DE(w.de)}, ráfagas de ${f1(w.r)} m/s (pronóstico Open-Meteo).</div>` : ""}
      ${v.wps.length > 1 ? `${perfilSvg()}<div class="vsim"><button type="button" class="btn sm" id="vplay" title="Simular">▶</button><input type="range" id="vsl" min="0" max="${T.mision.toFixed(1)}" step="0.1" value="${sim?.t || 0}" aria-label="Momento del vuelo"><select id="vx" aria-label="Velocidad de la simulación">${[1, 2, 4, 8, 16].map(k => `<option ${k === (sim?.x || 4) ? "selected" : ""} value="${k}">${k}×</option>`).join("")}</select>${typeof Vuelo3D !== "undefined" && typeof Relieve !== "undefined" ? `<button type="button" class="btn sm" id="v3" title="Ver el vuelo en 3D y desde la cámara">🧊 3D</button>` : ""}</div><div class="small muted" id="vread"></div>
      <div class="small muted">Terreno: ${u ? `modelo del dron «${esc(u.nombre)}»` : "IGAC, GEM-15 y Copernicus, con error de varios metros"}. No incluye cables, torres ni todos los árboles y edificios.</div>` : ""}`;
    b.querySelectorAll("[data-w]").forEach(x => x.onclick = () => { sel = new Set([+x.dataset.w]); X.map.setView(v.wps[+x.dataset.w].p, Math.max(X.map.getZoom(), 17)); dibujar(); if (X.editar) editor(); });
    if ($("#vsl")) { $("#vplay").onclick = () => simular(null, !sim?.on); $("#vsl").oninput = e => simular(+e.target.value, false); $("#vx").onchange = e => { const s = sim || (simular(0), sim); if (s) s.x = +e.target.value; }; $("#v3")?.addEventListener("click", () => { if (sim) sim.on = false; Vuelo3D.abrir(v, R, {editar:X.editar, aviso:X.aviso}); });
      const g = b.querySelector("svg"); if (g) g.onclick = e => { const r = g.getBoundingClientRect(), k = ((e.clientX - r.left) / r.width * 336 - 34) / 296, d = Math.max(0, Math.min(1, k)) * T.largo; let i = 0, a = 0; while (i < T.lens.length - 1 && a + T.lens[i] < d) a += T.lens[i++]; simular(T.sal[i] + (T.lleg[i + 1] - T.sal[i]) * Math.min(1, (d - a) / (T.lens[i] || 1)), false); }; }
    dibujaSim();
  }
  function perfilSvg(){
    const Q = R.P.Q, z0 = v.dz ?? Q[0]?.z ?? 0; if (Q.length < 2) return ""; const y = Q.map(q => q.h + z0), zs = Q.map(q => q.z).filter(z => z != null), mn = Math.min(...zs, ...y, z0), mx = Math.max(...y, ...zs), L0 = R.T.largo || 1, H = 120;
    const X0 = d => 34 + 296 * d / L0, Y = z => 8 + (H - 26) * (1 - (z - mn) / Math.max(10, mx - mn)), pl = f => Q.map((q, i) => `${X0(q.d).toFixed(1)},${Y(f(q, i)).toFixed(1)}`).join(" "), suelo = zs.length === Q.length ? pl(q => q.z) : "", ps = [];
    let acc = 0; R.T.lens.forEach((l, i) => { if (v.wps.length < 40) ps.push(`<circle cx="${X0(acc)}" cy="${Y(C.rel(v, v.wps[i]) + z0)}" r="2.6" fill="#0b2a5b"/>`); acc += l; });
    let malos = ""; for (let i = 1; i < Q.length; i++) if (Q[i].agl != null && Q[i].agl < v.cfg.min) malos += `M${X0(Q[i - 1].d).toFixed(1)} ${Y(y[i - 1]).toFixed(1)}L${X0(Q[i].d).toFixed(1)} ${Y(y[i]).toFixed(1)}`;
    return `<svg class="vperf" viewBox="0 0 336 ${H}" role="img" aria-label="Perfil del vuelo sobre el terreno">${suelo ? `<polygon points="34,${H - 18} ${suelo} 330,${H - 18}" fill="#a58a63" opacity=".75"/>` : ""}<polyline points="${pl((q, i) => y[i])}" fill="none" stroke="${NAR}" stroke-width="2.2"/>${malos ? `<path d="${malos}" stroke="#e3001b" stroke-width="3.4" fill="none"/>` : ""}${ps.join("")}<line id="vpl" x1="-9" x2="-9" y1="4" y2="${H - 18}" stroke="#1f6fb2" stroke-width="1.5"/>
      <g font-size="9.5" fill="currentColor" opacity=".75"><text x="31" y="${Y(mx) + 4}" text-anchor="end">${Math.round(mx)}</text><text x="31" y="${Y(mn) + 2}" text-anchor="end">${Math.round(mn)}</text><text x="34" y="${H - 5}">m s. n. m.</text><text x="330" y="${H - 5}" text-anchor="end">${fm(L0)}</text></g></svg>`; }

  // ---------- files ----------
  const PASOS = {rc:["DJI RC o RC 2 (con pantalla)", ["En el control, abra DJI Fly y guarde una misión cualquiera de 2 puntos. Cierre DJI Fly.", "Conecte el control al computador por USB-C. En Mac hace falta un programa como <b>OpenMTP</b> para ver los archivos.", "Abra <code>Android/data/dji.go.v5/files/waypoint</code> y entre a la carpeta más reciente.", "Reemplace el <code>.kmz</code> que está ahí por este, <b>con el mismo nombre</b>.", "Desconecte, abra DJI Fly y revise la ruta y las alturas."]],
    ios:["RC-N2 o RC-N3 con iPhone", ["En DJI Fly guarde una misión cualquiera de 2 puntos. Cierre DJI Fly del todo.", "Guarde este archivo en Archivos.", "En Archivos, abra <b>En mi iPhone › DJI Fly › wayline_mission</b> y entre a la carpeta más reciente.", "Reemplace el <code>.kmz</code> que está ahí por este, <b>con el mismo nombre</b>.", "Abra DJI Fly y revise la ruta y las alturas."]],
    and:["RC-N2 o RC-N3 con Android", ["En DJI Fly guarde una misión cualquiera de 2 puntos. Cierre DJI Fly del todo.", "Conecte el celular a un computador, o use un administrador de archivos que pueda abrir <code>Android/data</code>.", "Abra <code>Android/data/dji.go.v5/files/waypoint</code> y entre a la carpeta más reciente.", "Reemplace el <code>.kmz</code> que está ahí por este, <b>con el mismo nombre</b>.", "Abra DJI Fly y revise la ruta y las alturas."]]};
  async function descargas(){
    await calcular(); const ps = C.partes(v), A = R.A, malos = A.filter(a => a.k === "mal"), T = ps.map(p => C.tiempos(p)), cm = C.compat(v), sinZ = v.wps.some(w => w.z == null) && v.wps.some(w => w.m === "s"), listo = v.desp && !sinZ; let bs = new Map();
    X.dialog("⬇ Archivo para el dron", `${!listo ? `<div class="vchk mal">${!v.desp ? "Falta el punto de despegue: sin él, las alturas del archivo serían incorrectas." : "Faltan alturas del terreno en algunos puntos. Revise la conexión y vuelva a intentar."}</div>` : malos.map(a => `<div class="vchk mal">${a.t}</div>`).join("")}
      <h4 class="vh4">1. Antes de volar, en DJI Fly</h4><ul class="vul"><li>Altura máxima: <b>${A.dji?.alto} m</b> o más.</li><li>Altura de regreso (RTH): <b>${A.dji?.rth} m</b>.</li><li>Despegue desde el punto 🛫 exacto${v.desp ? ` (${v.desp.map(x => x.toFixed(5)).join(", ")})` : ""}. Si despega más arriba o más abajo, toda la ruta sube o baja igual.</li></ul>
      <h4 class="vh4">2. Archivo para DJI Fly</h4><div id="vpar">${ps.map((p, i) => `<div class="vpt"><span>${ps.length > 1 ? `Vuelo ${i + 1} de ${ps.length}` : "Misión completa"} · ${p.wps.length} puntos · ${ft(T[i].total)}</span><button type="button" class="btn sm red" data-p="${i}" ${listo ? "" : "disabled"}>⬇ KMZ</button><label class="btn sm mfile ${listo ? "" : "off"}" title="Elija el .kmz de la misión de 2 puntos que guardó DJI Fly">🔁 Con el nombre de DJI<input type="file" data-b="${i}" hidden accept=".kmz,.zip" ${listo ? "" : "disabled"}></label></div>`).join("")}</div>
      <p class="small muted"><b>🔁 Con el nombre de DJI</b>: elija el .kmz de la misión de 2 puntos que guardó DJI Fly. El archivo sale con ese mismo nombre y con los datos de su dron, listo para reemplazarlo.</p>
      ${ps.length > 1 ? `<p class="small muted">Guarde en DJI Fly una misión de 2 puntos por cada vuelo.</p>` : ""}
      <h4 class="vh4">3. Pasarlo al control</h4>${Object.values(PASOS).map(([t, xs]) => `<details class="vdet"><summary>${t}</summary><ol class="vul">${xs.map(s => `<li>${s}</li>`).join("")}</ol></details>`).join("")}
      ${cm.length ? `<h4 class="vh4">Diferencias en DJI Fly</h4><ul class="vul">${cm.map(s => `<li>${s}</li>`).join("")}</ul>` : ""}
      <div class="vchk ojo">DJI no documenta este formato para DJI Fly. Haga la primera prueba en un campo abierto y tenga el botón de pausa a su alcance.</div>
      <h4 class="vh4">Otros archivos</h4><div class="vpre"><button type="button" class="btn sm" id="vcsv" ${listo ? "" : "disabled"}>⬇ Litchi (CSV)</button><button type="button" class="btn sm" id="vkml">⬇ Google Earth (KML)</button></div>`, [["Cerrar"]]);
    const nm = i => slug(v.n) + (ps.length > 1 ? `-${i + 1}-de-${ps.length}` : ""), d = $("#dlg"), KM = "application/vnd.google-earth.kmz";
    d.querySelectorAll("[data-p]").forEach(b => b.onclick = () => X.download(new Blob([C.kmz(ps[+b.dataset.p])], {type:KM}), nm(+b.dataset.p) + ".kmz"));
    d.querySelectorAll("[data-b]").forEach(b => b.onchange = async () => { const f = b.files[0]; b.value = ""; if (!f) return; try { const z = await MapAdd.unzip(await f.arrayBuffer()), k = Object.keys(z).find(n => /waylines\.wpml$/i.test(n)); if (!k) throw new Error("Este archivo no es una misión de DJI Fly.");
        const bas = C.leerBase(new TextDecoder().decode(z[k])); if (bas.enum && bas.enum !== C.DRON.enum && !await X.pregunta("Esa misión se guardó con otro modelo de dron. ¿Usarla de todos modos?")) return; X.download(new Blob([C.kmz(ps[+b.dataset.b], bas)], {type:KM}), f.name); } catch (e) { X.aviso(e.message); } });
    $("#vcsv").onclick = () => X.download(new Blob([C.csv(v)], {type:"text/csv"}), slug(v.n) + "-litchi.csv"); $("#vkml").onclick = () => X.download(new Blob([C.kml(v)], {type:"application/vnd.google-earth.kml+xml"}), slug(v.n) + ".kml");
  }
  async function importar(f){
    try { const n = f.name.replace(/\.[^.]+$/, "").slice(0, 60); let r = null;
      if (/\.csv$/i.test(f.name)) r = C.deCsv(await f.text());
      else { let txt = null; if (/\.(kmz|zip)$/i.test(f.name)) { const z = await MapAdd.unzip(await f.arrayBuffer()), w = Object.keys(z).find(k => /waylines\.wpml$/i.test(k)); if (w) r = C.deWpml(new TextDecoder().decode(z[w])); }
        if (!r) { const fs = (await MapAdd.readFiles([f])).features, l = fs.find(x => x.t === "l"), a = fs.find(x => x.t === "a"), pts = fs.filter(x => x.t === "p"); if (!l && !a && pts.length < 2) throw new Error("El archivo no contiene una línea, una zona ni puntos.");
          if (!l && a) { const q = nuevo(n); vuelos().push(q); abrirVuelo(q); return borrador("area", limpia(a.g[0][0])); }
          r = {cfg:{giro:"pasa"}, wps:(l ? limpiaLinea(l.g[0]) : pts.map(p => p.g)).map(p => C.wp(p, 50, "s", {ac:[]}))}; } }
      const q = nuevo(n, {wps:r.wps, pois:r.pois || []}); Object.assign(q.cfg, r.cfg); vuelos().push(q); abrirVuelo(q); X.save(); X.toast(`Se abrió «${esc(n)}» con ${r.wps.length} puntos.`); ponerDespegue(true); }
    catch (e) { X.aviso("No se pudo abrir el archivo: " + e.message); } }
  // a line from a file (a track can have thousands of points): only the points needed to keep its shape within tol metres
  function limpiaLinea(c, tol = 2){
    c = c.filter((p, i) => !i || C.dist(p, c[i - 1]) > .5); if (c.length < 3) return c; const k = Math.cos(c[0][0] * Math.PI / 180), K = 111320, si = new Uint8Array(c.length), st = [[0, c.length - 1]]; si[0] = si[c.length - 1] = 1;
    while (st.length) { const [i, j] = st.pop(), dx = (c[j][1] - c[i][1]) * k * K, dy = (c[j][0] - c[i][0]) * K, L2 = dx * dx + dy * dy; let m = -1, md = tol;
      for (let n = i + 1; n < j; n++) { const px = (c[n][1] - c[i][1]) * k * K, py = (c[n][0] - c[i][0]) * K, u = L2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / L2)) : 0, d = Math.hypot(px - u * dx, py - u * dy); if (d > md) { md = d; m = n; } }
      if (m > 0) { si[m] = 1; st.push([i, m], [m, j]); } }
    return c.filter((_, i) => si[i]); }
  async function deOtro(){ X.dialog("📋 Importar un vuelo de otro plan", `<p class="muted">Buscando…</p>`, [["Cancelar"]]); let xs = []; try { xs = await X.otros(); } catch (e) { $("#dlgb").textContent = "No se pudo leer: " + e.message; return; }
    $("#dlgb").innerHTML = xs.length ? `<div class="items">${xs.map(([t, q], i) => `<div class="it" data-x="${i}"><span class="nm">🚁 ${esc(q.n)}</span><span class="ms">${esc(t)}</span></div>`).join("")}</div>` : `<p class="muted">Los otros planes no tienen vuelos.</p>`;
    document.querySelectorAll("#dlgb [data-x]").forEach(b => b.onclick = () => { const q = JSON.parse(JSON.stringify(xs[b.dataset.x][1])); q.id = C.uid(); vuelos().push(q); $("#dlg").close(); X.save(); abrirVuelo(q); }); }

  function abrir(ctx){ X = ctx; G = L.layerGroup().addTo(X.map); GP = L.layerGroup().addTo(X.map); X.map.on("zoomend moveend", () => { const q = actual(); if (q && !arrastraMapa() && (q.wps.length > 140 || q.wps.length < 60)) dibujar(); }); dibujar(); panel(); }
  const arrastraMapa = () => !!document.querySelector(".leaflet-drag-target");
  return {abrir, deshacer, otraVez, activo, refrescar:() => { if (!X) return; if (v && !vuelos().includes(v)) { const q = vuelos().find(x => x.id === v.id); q ? v = q : cerrar(); } dibujar(); if (!v) panel(); }};
})();
