// 🔥 Análisis de incendio en la Planificación de operativo: viento en el terreno (WindNinja), pendiente, orientación al
// sol, combustible (cobertura) y riesgo de propagación, cada capa por separado.
// El cálculo lo hace el GitHub Action "Viento en el terreno (WindNinja)" (tools/viento_terreno.py) para el centro del
// mapa y queda en la tabla public.viento_terreno de Supabase (supabase/viento-terreno.sql), una fila por plan
// (clave "op-<id del plan>"). Este archivo lo dibuja en el mapa Leaflet con un selector de hora y una ventana al tocar
// un punto. Necesita Leaflet e IncStore (incstore.js). Lo usa operativo.html.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

window.VientoTerreno = (() => {
  const RIESGO = [  // clase -> nombre, color (0 = sin combustible: no se pinta)
    ["Sin combustible", null], ["Bajo", "#2e9b4f"], ["Moderado", "#e3b505"], ["Alto", "#ec7a1c"], ["Muy alto", "#d0312d"], ["Extremo", "#6a0d2b"]];
  const VEL = [[5, "#3b7dd8"], [10, "#2bb0a5"], [15, "#7cc242"], [20, "#f2c230"], [30, "#ef7d22"], [Infinity, "#c8102e"]];   // km/h
  const velColor = v => VEL.find(([m]) => v < m)[1];
  const PUNTOS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const card = d => PUNTOS[Math.round(((d % 360) + 360) % 360 / 45) % 8];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"})[c]);
  const horaTxt = t => { const [d, h] = t.split("T"); const [y, m, dd] = d.split("-"); return `${dd}/${m} ${h}`; };

  // capas que se pueden prender una por una
  const CAPAS = [
    {k:"flechas", n:"🌬 Viento (flechas)"}, {k:"riesgo", n:"🔥 Riesgo de propagación"}, {k:"pend", n:"⛰️ Pendiente"},
    {k:"sol", n:"☀️ Orientación al sol"}, {k:"cob", n:"🌳 Combustible (cobertura)"},
    {k:"dc", n:"🏜️ Sequía profunda (DC)", gw:true}, {k:"bui", n:"🪵 Combustible disponible (BUI)", gw:true}];
  // CFFDRS (sistema canadiense) de Copernicus GWIS / ECMWF, ~9 km, un valor por día: DC = sequedad de troncos gruesos (1000 h) y suelo orgánico,
  // BUI = combustible leñoso/arbustivo disponible para arder. Clases de GWIS; mismos colores que su mapa.
  const GWIS = "https://maps.effis.emergency.copernicus.eu/gwis";
  const CL_N = ["Bajo", "Moderado", "Alto", "Muy alto", "Extremo", "Muy extremo"], CL_C = ["#9cffc0", "#cde24e", "#e6ac00", "#d97010", "#ad060e", "#3a0015"];
  // GWIS paints DC, BUI and FWI with the same 6 colours, so two layers on at once could not be told apart (Jack 2026-12-20).
  // Same GWIS classes and values; each layer recoloured in the browser to its own ramp: DC = browns (drought), BUI = purples (fuel).
  // FWI (🌡️ Clima de incendio) keeps GWIS's own green-to-red colours.
  const PAL = {dc:["#f3e6c8", "#dcc48e", "#bf9152", "#97622b", "#6b3d14", "#3b1f07"], bui:["#e6e9f7", "#b7bfe6", "#8a8fd2", "#6a5cba", "#4b2f93", "#26085a"]};
  const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), CL_RGB = CL_C.map(hexRgb), PAL_RGB = {dc:PAL.dc.map(hexRgb), bui:PAL.bui.map(hexRgb)};
  // every visible pixel → nearest GWIS class colour → the same class in the layer's ramp
  function recolorear(px, k){
    const to = PAL_RGB[k]; if (!to) return;
    for (let i = 0; i < px.length; i += 4) { if (px[i + 3] < 8) continue;
      let b = 0, bd = 1e9; for (let c = 0; c < 6; c++) { const q = CL_RGB[c], d = (q[0] - px[i]) ** 2 + (q[1] - px[i + 1]) ** 2 + (q[2] - px[i + 2]) ** 2; if (d < bd) { bd = d; b = c; } }
      if (bd > 4000) { px[i + 3] = 0; continue; }   // not a class colour (edges, no data)
      px[i] = to[b][0]; px[i + 1] = to[b][1]; px[i + 2] = to[b][2]; }
  }
  // Leaflet WMS layer whose tiles are recoloured (GWIS is CORS-open)
  const WmsRecolor = L.TileLayer.WMS.extend({
    createTile(coords, done){
      const cv = document.createElement("canvas"), sz = this.getTileSize(); cv.width = sz.x; cv.height = sz.y;
      const img = new Image(); img.crossOrigin = "anonymous";
      img.onload = () => { try { const cx = cv.getContext("2d", {willReadFrequently:true}); cx.drawImage(img, 0, 0, sz.x, sz.y);
        const d = cx.getImageData(0, 0, sz.x, sz.y); recolorear(d.data, this.options.recolor); cx.putImageData(d, 0, 0); } catch {} done(null, cv); };
      img.onerror = e => done(e, cv); img.src = this.getTileUrl(coords); return cv; }});
  // the same in the 3D view (MapLibre): URLs "gwisrecol://…&_pal=dc" are fetched and recoloured
  let protocolo = false;
  function protocolo3D(){
    if (protocolo || !window.maplibregl?.addProtocol) return; protocolo = true;
    maplibregl.addProtocol("gwisrecol", async (params, abort) => {
      const u = params.url.replace(/^gwisrecol:\/\//, "https://"), k = new URL(u).searchParams.get("_pal");
      const r = await fetch(u, {signal:abort?.signal}); if (!r.ok) throw new Error("GWIS " + r.status);
      const bm = await createImageBitmap(await r.blob()), cv = new OffscreenCanvas(bm.width, bm.height), cx = cv.getContext("2d");
      cx.drawImage(bm, 0, 0); const d = cx.getImageData(0, 0, bm.width, bm.height); recolorear(d.data, k); cx.putImageData(d, 0, 0);
      return {data:await (await cv.convertToBlob({type:"image/png"})).arrayBuffer()};
    });
  }
  const CORTES = {dc:[256.1, 334.1, 450.6, 600, 749.4], bui:[24.2, 40.7, 73.3, 133.1, 193.1]};
  const clase = (k, v) => CORTES[k].findIndex(c => v < c) < 0 ? 5 : CORTES[k].findIndex(c => v < c);
  const diaBog = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const gwLyr = {}, gwVal = {};
  // valores del día en un punto (GetFeatureInfo); se guardan para no repetir la consulta
  async function gwisPunto(lat, lon, dia){
    const key = `${dia}|${lat.toFixed(2)}|${lon.toFixed(2)}`; if (key in gwVal) return gwVal[key];
    const d = 0.01, u = `${GWIS}?` + new URLSearchParams({service:"WMS", version:"1.3.0", request:"GetFeatureInfo", layers:"ecmwf.query", query_layers:"ecmwf.query",
      styles:"", crs:"EPSG:4326", bbox:`${lat - d},${lon - d},${lat + d},${lon + d}`, width:3, height:3, i:1, j:1, info_format:"text/html", feature_count:1, time:dia});
    try { const t = await (await fetch(u)).text(), v = k => { const m = t.match(new RegExp("\\(" + k + "\\)</td><td>([^<]*)")); return m && m[1].trim() !== "" ? +m[1] : null; };
      return gwVal[key] = {dc:v("DC"), bui:v("BUI")}; } catch { return gwVal[key] = null; }
  }
  const valTxt = (k, v) => v == null || isNaN(v) ? "sin dato" : `<b>${Math.round(v)}</b> <i class="vtcl" style="background:${(PAL[k] || CL_C)[clase(k, v)]}"></i>${CL_N[clase(k, v)].toLowerCase()}`;
  function gwisCapas(){
    const R = actual?.r?.resultado, H = R?.horas?.[Math.min(hora, R.horas.length - 1)], dia = H ? H.t.slice(0, 10) : diaBog();
    for (const k of ["dc", "bui"]) {
      if (actual && ver[k]) {
        if (!gwLyr[k]) gwLyr[k] = new WmsRecolor(GWIS, {layers:"ecmwf." + k, styles:"", format:"image/png", transparent:true, version:"1.3.0", pane:"viento",
          opacity:opac, className:"vtpix", time:dia, recolor:k, attribution:"DC/BUI: Copernicus GWIS / ECMWF (colores propios de SAT por capa)"});
        else if (gwLyr[k].wmsParams.time !== dia) gwLyr[k].setParams({time:dia});
        if (!map.hasLayer(gwLyr[k])) gwLyr[k].addTo(map);
      } else if (gwLyr[k] && map.hasLayer(gwLyr[k])) map.removeLayer(gwLyr[k]);
    }
  }
  const PEND = [[5, "#f7f4e9"], [15, "#f2d59a"], [25, "#e9a45f"], [35, "#d3633c"], [45, "#a8322d"], [Infinity, "#6d1a26"]];   // grados
  const COB_COLOR = {Bosque:"#2f7d32", Arbustal:"#a3a33a", "Pastizal / potrero":"#e8d26a", Cultivos:"#f0a35e", "Zona construida":"#c0392b",
    "Suelo desnudo":"#b8a58b", "Nieve / hielo":"#eef4f7", Agua:"#2e86c1", Humedal:"#48a999", Manglar:"#1f6f5c", "Musgo / líquenes":"#cfc59a"};
  let map = null, actual = null, capa = null, ctl = null, hora = 0, sondeo = null, opac = 0.55, mini = innerWidth < 600, pos = "topright";   // en celulares el panel empieza pequeño
  const ver = {flechas:true, riesgo:true, pend:false, sol:false, cob:false, dc:false, bui:false};

  function init(m, opciones = {}){
    map = m; pos = opciones.posicion || pos;
    let zPrev = null;
    map.on("zoomend", () => { const z = map.getZoom() >= 14; if (actual?.r?.resultado && z !== zPrev) dibujar(); zPrev = z; });
    if (!map.getPane("viento")) { map.createPane("viento").style.zIndex = 420; map.createPane("vientoflechas").style.zIndex = 425; }
  }

  async function leer(id, conResultado = true){
    const sb = IncStore.client;
    const {data, error} = await sb.from("viento_terreno").select(conResultado ? "*" : "incidente_id,estado,pedido,corrido,mensaje").eq("incidente_id", id).maybeSingle();
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Falta ejecutar supabase/viento-terreno.sql en Supabase" : error.message);
    return data;
  }

  async function pedir(inc, ll, radio){
    const sb = IncStore.client;
    // incidente_id = clave: el evento vinculado al plan o, si no tiene, "op-<plan>"
    const fila = {incidente_id:inc.id, lat:+ll[0], lon:+ll[1], radio_km:radio || 5, estado:"pendiente", pedido:new Date().toISOString(),
      pedido_por:IncStore.handle?.() || IncStore.user?.() || null};
    const {error} = await sb.from("viento_terreno").upsert(fila, {onConflict:"incidente_id"});
    if (error) throw new Error(/foreign key/i.test(error.message)
      ? "Este plan no tiene un evento vinculado. Vincule el evento (🚨) o ejecute otra vez supabase/viento-terreno.sql en Supabase para calcular sin evento."
      : error.message);
    // arranque inmediato del Action (si la función y el token están); si no, la revisión de cada 10 min lo toma
    let aviso = "";
    try { const {data} = await sb.functions.invoke("viento-terreno", {body:{incidente_id:inc.id}}); if (data && !data.iniciado) aviso = data.motivo || ""; }
    catch { aviso = "el cálculo empieza en la próxima revisión (≤ 10 min)"; }
    return aviso;
  }

  // abre el panel del evento: lee el resultado (si hay) y lo dibuja
  async function abrir(inc, ll, opc = {}){
    if (!map) return;
    cerrar();
    actual = {inc, ll, opc, r:null, aviso:"", centro:ll ? [+ll[0], +ll[1]] : null};
    panel(); setMsg("Cargando…");
    if (ll) map.setView(ll, Math.max(map.getZoom(), 13));
    try { actual.r = await leer(inc.id); } catch (e) { setMsg(e.message, true); return; }
    hora = horaInicial(actual.r);
    dibujar(); panel();
    vigilar();
  }

  function horaInicial(r){
    const hs = r?.resultado?.horas || [];
    const ahora = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 13);   // hora de Colombia
    const i = hs.findIndex(h => h.t.slice(0, 13) >= ahora);
    return i < 0 ? Math.max(0, hs.length - 1) : i;
  }

  // mientras el cálculo está pendiente o corriendo, revisa cada 20 s
  function vigilar(){
    clearInterval(sondeo);
    if (!actual?.r || !["pendiente", "corriendo"].includes(actual.r.estado)) return;
    sondeo = setInterval(async () => {
      if (!actual) return clearInterval(sondeo);
      try { const f = await leer(actual.inc.id, false);
        if (f && f.estado !== actual.r.estado) {
          if (f.estado === "listo") { window.FuegoSimula?.cerrar(); actual.r = await leer(actual.inc.id); hora = horaInicial(actual.r); dibujar(); }
          else actual.r = {...actual.r, ...f};
          panel(); vigilar(); }
      } catch {}
    }, 20000);
  }

  function cerrar(){
    window.FuegoSimula?.cerrar(); clearInterval(sondeo); if (actual?.mk) map.removeLayer(actual.mk);
    if (capa) { map.removeLayer(capa); capa = null; }
    if (ctl) { ctl.remove(); ctl = null; }
    actual = null; gwisCapas();
  }

  // ---------- sol: qué tanto le pega el sol a cada ladera a esa hora (elevación y azimut aproximados) ----------
  function solDe(H){
    const t = new Date(H.t + ":00-05:00"), R = actual.r.resultado;
    const doy = Math.floor((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 0))) / 864e5), rad = Math.PI / 180;
    const decl = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10)) * rad;
    const hUTC = t.getUTCHours() + t.getUTCMinutes() / 60, ha = (hUTC + R.lon / 15 - 12) * 15 * rad, la = R.lat * rad;
    const sinEl = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha);
    const el = Math.asin(sinEl), az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la)) + Math.PI;
    return {el, az, nubes:H.nubes};
  }
  // amarillo/naranja = laderas de frente al sol a esa hora; azul = de espaldas al sol; de noche no hay
  function solColor(so, orient, pend){
    if (so.el <= 0) return "#3d4b6b";
    const z = Math.PI / 2 - so.el, p = pend * Math.PI / 180, o = orient * Math.PI / 180;
    const cosi = Math.cos(z) * Math.cos(p) + Math.sin(z) * Math.sin(p) * Math.cos(so.az - o), d = cosi - Math.cos(z);
    return d > .25 ? "#e8590c" : d > .08 ? "#f59f00" : d > -.08 ? "#ffe8a3" : d > -.25 ? "#9ec5e8" : "#4a78b5";
  }

  // ---------- dibujo ----------
  function dibujar(){
    if (capa) { map.removeLayer(capa); capa = null; }
    gwisCapas();
    const R = actual?.r?.resultado; if (!R || !R.horas?.length) return;
    const H = R.horas[Math.min(hora, R.horas.length - 1)];
    capa = L.layerGroup();
    const g = R.grilla;
    // una imagen por capa de colores (un píxel por celda de 100 m)
    const raster = colorDe => {
      const cv = document.createElement("canvas"); cv.width = g.nx; cv.height = g.ny;
      const cx = cv.getContext("2d"), img = cx.createImageData(g.nx, g.ny);
      for (let i = 0; i < g.nx * g.ny; i++) {
        const c = colorDe(i); if (!c) continue;
        img.data[i * 4] = parseInt(c.slice(1, 3), 16); img.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16); img.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        img.data[i * 4 + 3] = 255; }
      cx.putImageData(img, 0, 0);
      L.imageOverlay(cv.toDataURL(), [[g.s, g.w], [g.n, g.e]], {pane:"viento", opacity:opac, interactive:false, className:"vtpix"}).addTo(capa);
    };
    if (ver.cob) raster(i => COB_COLOR[R.cob_leyenda[R.cob[i]]?.[0]]);
    if (ver.pend) raster(i => PEND.find(([m]) => R.pend[i] < m)[1]);
    if (ver.sol) { const so = solDe(H); raster(i => R.pend[i] < 3 ? null : solColor(so, R.orient[i], R.pend[i])); }
    if (ver.riesgo) raster(i => RIESGO[+H.riesgo[i]]?.[1]);
    // el área calculada recibe los toques (así no se abren a la vez las ventanas de municipio/vereda de abajo)
    L.rectangle([[g.s, g.w], [g.n, g.e]], {pane:"vientoflechas", color:"#0b2a5b", weight:1.5, dashArray:"5 4", fill:true, fillOpacity:0,
      bubblingMouseEvents:false}).on("click", e => { L.DomEvent.stop(e); puntoInfo(e.latlng); }).addTo(capa);
    if (ver.flechas) {
      const f = R.flechas, dx = (f.e - f.w) / f.nx, dy = (f.n - f.s) / f.ny, porColor = {};
      const kx = 1 / Math.cos(R.lat * Math.PI / 180);
      const paso = map.getZoom() >= 15 ? 1 : map.getZoom() >= 14 ? 1 : 2;     // menos flechas cuando el área se ve pequeña
      for (let j = paso >> 1; j < f.ny; j += paso) for (let i = paso >> 1; i < f.nx; i += paso) {
        const k = j * f.nx + i, v = H.fv[k], d = H.fd[k];
        if (v < 0.5) continue;
        const lat = f.n - (j + 0.5) * dy, lon = f.w + (i + 0.5) * dx;
        const L0 = dy * paso * (0.45 + 0.5 * Math.min(1, v / 25));          // largo según la velocidad
        const a = (d + 180) * Math.PI / 180;                           // hacia dónde va el viento
        const ex = Math.sin(a), ey = Math.cos(a);
        const p0 = [lat - ey * L0 / 2, lon - ex * L0 / 2 * kx], p1 = [lat + ey * L0 / 2, lon + ex * L0 / 2 * kx];
        const h = Math.max(L0 * 0.4, dy * 0.3), b1 = a + 2.55, b2 = a - 2.55;
        const c = velColor(v);
        (porColor[c] ||= []).push([p0, p1], [[p1[0] + Math.cos(b1) * h, p1[1] + Math.sin(b1) * h * kx], p1, [p1[0] + Math.cos(b2) * h, p1[1] + Math.sin(b2) * h * kx]]);
      }
      const rend = L.svg({pane:"vientoflechas"});
      for (const [c, lines] of Object.entries(porColor)) {
        L.polyline(lines, {pane:"vientoflechas", renderer:rend, color:"#fff", weight:4.6, opacity:0.8, interactive:false, lineCap:"round", lineJoin:"round"}).addTo(capa);
        L.polyline(lines, {pane:"vientoflechas", renderer:rend, color:c, weight:2.4, opacity:1, interactive:false, lineCap:"round", lineJoin:"round"}).addTo(capa);
      }
    }
    capa.addTo(map);
  }

  // ventana al tocar un punto del área calculada
  function puntoInfo(ll){
    const R = actual.r.resultado, g = R.grilla, f = R.flechas, H = R.horas[hora];
    if (ll.lat < g.s || ll.lat > g.n || ll.lng < g.w || ll.lng > g.e) return;
    const i = Math.min(g.nx - 1, Math.floor((ll.lng - g.w) / (g.e - g.w) * g.nx)), j = Math.min(g.ny - 1, Math.floor((g.n - ll.lat) / (g.n - g.s) * g.ny));
    const k = j * g.nx + i;
    const fi = Math.max(0, Math.min(f.nx - 1, Math.floor((ll.lng - f.w) / (f.e - f.w) * f.nx))), fj = Math.max(0, Math.min(f.ny - 1, Math.floor((f.n - ll.lat) / (f.n - f.s) * f.ny)));
    const fk = fj * f.nx + fi, cl = +H.riesgo[k], cob = R.cob_leyenda[R.cob[k]];
    const or = R.orient[k], pend = R.pend[k];
    L.popup({maxWidth:260}).setLatLng(ll).setContent(`<div class="vtpop"><b>🌬 ${esc(horaTxt(H.t))}</b>
      <div>Viento: <b>${H.fv[fk]} km/h</b> desde el ${card(H.fd[fk])} (${H.fd[fk]}°)</div>
      <div>Riesgo de propagación: <b style="color:${RIESGO[cl][1] || "#666"}">${RIESGO[cl][0]}</b></div>
      <div class="sub">Pendiente ${pend}° · ladera orientada al ${pend < 3 ? "— (plano)" : card(or)} · ${R.elev[k]} m<br>Cobertura: ${esc(cob ? cob[0] : "sin dato")}</div>
      ${(() => { const ix = R.cffdrs?.[H.t.slice(0, 10)]; return ix ? `<div class="sub">Sequía profunda (DC): ${valTxt("dc", ix.dc)}<br>Combustible disponible (BUI): ${valTxt("bui", ix.bui)}</div>` : ""; })()}</div>`).openOn(map);
  }

  // ▶ fire spread from this analysis (fuego-simula.js). Its colours take the place of the risk colours, and the wind arrows follow its hour
  function simular(){
    const R = actual?.r?.resultado; if (!R || !window.FuegoSimula) return; const antes = {riesgo:ver.riesgo, mini}; ver.riesgo = false; mini = true; dibujar(); panel();
    if (map.getZoom() < 12) map.fitBounds([[R.grilla.s, R.grilla.w], [R.grilla.n, R.grilla.e]]);
    FuegoSimula.abrir(map, {R, titulo:actual.inc.titulo, perim:actual.opc.perim?.() || null,
      onHora:i => { if (actual && i !== hora && R.horas[i]) { hora = i; dibujar(); panel(); } },
      onCerrar:() => { ver.riesgo = antes.riesgo; mini = antes.mini; if (actual) { dibujar(); panel(); } }}); panel();
  }

  // ---------- panel ----------
  function setMsg(t, bad){ const m = ctl?.getContainer().querySelector(".vtmsg"); if (m) { m.textContent = t; m.classList.toggle("bad", !!bad); } }
  function panel(){
    if (!actual) return;
    if (!ctl) {
      ctl = L.control({position:pos});
      ctl.onAdd = () => { const d = L.DomUtil.create("div", "vtpanel"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
      ctl.addTo(map);
      const el = ctl.getContainer();
      el.addEventListener("input", e => {
        if (e.target.name === "h") { hora = +e.target.value; dibujar(); panel(); }
        if (e.target.name === "op") { opac = +e.target.value; map.getPane("viento").querySelectorAll(".vtpix").forEach(x => x.style.opacity = opac); }
      });
      el.addEventListener("change", e => { if (e.target.name in ver) { ver[e.target.name] = e.target.checked; dibujar(); panel(); } });
      el.addEventListener("click", async e => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.vt === "x") { cerrar(); return; }
        if (b.dataset.vt === "min") { mini = !mini; panel(); return; }
        if (b.dataset.vt === "sim") return simular();
        if (b.dataset.vt === "centro") {   // elegir el centro del área tocando el mapa
          map.getContainer().style.cursor = "crosshair"; setMsg("Toque en el mapa el centro del área a analizar.");
          map.once("click", ev => { map.getContainer().style.cursor = ""; actual.centro = [+ev.latlng.lat.toFixed(5), +ev.latlng.lng.toFixed(5)];
            if (actual.mk) map.removeLayer(actual.mk);
            actual.mk = L.circleMarker(ev.latlng, {radius:9, color:"#111", weight:3, fillColor:"#ffd400", fillOpacity:1}).bindTooltip("Centro del análisis").addTo(map);
            panel(); setMsg(`Centro elegido: ${actual.centro.join(", ")}. Pulse «${actual.r?.resultado ? "↻ Volver a calcular" : "Calcular ahora"}».`); });
          return; }
        if (b.dataset.vt === "calc") {
          const c = map.getCenter(); actual.ll = actual.centro || [c.lat, c.lng];        // el centro elegido (📍) o el centro del mapa
          b.disabled = true; setMsg("Enviando la solicitud…");
          try { actual.aviso = await pedir(actual.inc, actual.ll, +(el.querySelector("[name=rad]")?.value || 5));
            actual.r = {...(actual.r || {}), estado:"pendiente", pedido:new Date().toISOString(), mensaje:null}; panel(); vigilar(); }
          catch (err) { setMsg("No se pudo pedir: " + err.message, true); b.disabled = false; }
        }
      });
    }
    const r = actual.r, R = r?.resultado, puede = IncStore.remote && IncStore.user();
    const H = R?.horas?.[hora];
    const est = !r ? "Aún no se ha calculado para este evento."
      : r.estado === "pendiente" ? `⏳ En cola desde las ${new Date(r.pedido).toLocaleTimeString("es-CO", {hour:"2-digit", minute:"2-digit"})}. Tarda 2 a 5 minutos${actual.aviso ? ` (${actual.aviso})` : ""}.`
      : r.estado === "corriendo" ? "⚙️ WindNinja está calculando…"
      : r.estado === "error" ? `⚠️ El último cálculo falló: ${r.mensaje || ""}` : "";
    ctl.getContainer().classList.toggle("min", mini && !!R);
    const dia = H ? H.t.slice(0, 10) : diaBog(), c0 = actual.ll || [map.getCenter().lat, map.getCenter().lng];
    const ix = R?.cffdrs?.[dia] || gwVal[`${dia}|${c0[0].toFixed(2)}|${c0[1].toFixed(2)}`];
    if (ix === undefined && (ver.dc || ver.bui)) gwisPunto(c0[0], c0[1], dia).then(v => { if (v && actual) panel(); });
    const CAPAS_HTML = `<div class="vtcapas">${CAPAS.map(c => `<label${!R && !c.gw ? ' class="off" title="Primero calcule el análisis"' : ""}><input type="checkbox" name="${c.k}"${ver[c.k] ? " checked" : ""}${!R && !c.gw ? " disabled" : ""}> ${c.n}</label>`).join("")}
      <label title="Transparencia de los colores">◐ Transparencia <input type="range" name="op" min="0.15" max="0.9" step="0.05" value="${opac}"></label></div>`;
    const GW_HTML = ver.dc || ver.bui ? ["dc", "bui"].filter(k => ver[k]).map(k => `<div class="vtleg"><b>${k === "dc" ? "🏜️ Sequía profunda (DC)" : "🪵 Combustible disponible (BUI)"}</b> ${CL_N.map((n, i) => `<span><i style="background:${PAL[k][i]}"></i>${n}</span>`).join("")}</div>`).join("") + `
      <div class="sub">${ver.dc ? `DC ${valTxt("dc", ix?.dc)}: sequedad de troncos y ramas gruesas (1000 h) y del suelo orgánico. ` : ""}${ver.bui ? `BUI ${valTxt("bui", ix?.bui)}: biomasa leñosa y arbustiva disponible para arder. ` : ""}
        ${ix === undefined ? "Consultando…" : `En el ${R ? "punto calculado" : "centro del mapa"}, ${esc(dia.slice(8))}/${esc(dia.slice(5, 7))}.`} Copernicus GWIS (CFFDRS, ECMWF, ~9 km).</div>` : "";
    ctl.getContainer().innerHTML = `
      <div class="vthd"><b>🔥 Análisis de incendio</b><span>${R ? `<button type="button" class="vtx" data-vt="min" aria-label="${mini ? "Mostrar más" : "Mostrar menos"}" title="${mini ? "Mostrar leyenda y datos" : "Achicar el panel"}">${mini ? "▴" : "▾"}</button> ` : ""}<button type="button" class="vtcerrar" data-vt="x" title="Cerrar este análisis (para hacer otro)">✕ Cerrar</button></span></div>
      <div class="sub">${esc(actual.inc.titulo || "")}</div>
      ${est ? `<div class="vtest">${esc(est)}</div>` : ""}
      ${R ? `
        <label class="vth">Hora: <b>${esc(horaTxt(H.t))}</b><input type="range" name="h" min="0" max="${R.horas.length - 1}" value="${hora}" step="1"></label>
        <div class="vtclima">Viento general ${Math.round(H.vel0)} km/h del ${card(H.dir0)} · en el terreno hasta <b>${Math.round(H.vmax)} km/h</b><br>
          ${H.temp} °C · humedad ${H.hr} % · nubes ${H.nubes} % · ${R.sin_lluvia} día(s) sin llover · ${R.lluvia7} mm en 7 días
          <br><span class="sub">Fuente del tiempo (temperatura, humedad, nubes, lluvia y viento general): pronóstico Open-Meteo (${esc(R.fuente_viento || "modelos meteorológicos")}); viento en el terreno: ${esc(R.modelo || "WindNinja")}.</span></div>
        ${window.FuegoSimula && !FuegoSimula.abierto() ? `<div class="vtbtns fsabre"><button type="button" class="btn sm red redbtn" data-vt="sim">▶ Simular propagación</button></div>` : ""}
        ${CAPAS_HTML}
        ${ver.flechas ? `<div class="vtleg"><b>Viento</b> ${VEL.map(([m, c], i) => `<span><i style="background:${c}"></i>${i ? VEL[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}</span>`).join("")} <span class="sub">km/h</span></div>` : ""}
        ${ver.riesgo ? `<div class="vtleg"><b>Riesgo</b> ${RIESGO.slice(1).map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>` : ""}
        ${ver.pend ? `<div class="vtleg"><b>Pendiente</b> ${PEND.map(([m, c], i) => `<span><i style="background:${c}"></i>${i ? PEND[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}°</span>`).join("")}</div>` : ""}
        ${ver.sol ? `<div class="vtleg"><b>Sol a esta hora</b> <span><i style="background:#e8590c"></i>De frente</span><span><i style="background:#ffe8a3"></i>De lado</span><span><i style="background:#4a78b5"></i>De espaldas</span><span><i style="background:#3d4b6b"></i>Noche</span></div>` : ""}
        ${ver.cob ? `<div class="vtleg"><b>Cobertura</b> ${Object.entries(COB_COLOR).filter(([n]) => R.cob && Object.values(R.cob_leyenda).some(v => v[0] === n)).map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>` : ""}
        ${GW_HTML}
        <div class="sub vtfuente">Toque el área para ver un punto. Riesgo orientativo (pendiente, sol en cada ladera, combustible, sequedad y viento): no reemplaza la evaluación en campo.</div>
        <details class="sub vtfuente" open><summary>Fuentes y hora del cálculo</summary>Calculado ${new Date(R.calculado).toLocaleString("es-CO", {day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"})} · ${esc(R.modelo)} · DEM ${esc(R.dem)} · viento inicial ${esc(R.fuente_viento)} · combustible ${esc(R.combustible)}</details>` : ""}
      ${R ? "" : CAPAS_HTML + GW_HTML}
      ${puede ? `<div class="sub">Se calcula para ${actual.centro ? "el <b>centro elegido</b> (📍)" : "el <b>centro del mapa</b>, o toque 📍 Elegir centro"}.</div>
        <div class="vtbtns"><button type="button" class="btn sm" data-vt="centro" title="Tocar en el mapa el centro del área a analizar">📍 ${actual.centro ? "Centro elegido" : "Elegir centro"}</button><button type="button" class="btn sm red redbtn" data-vt="calc"${r && ["pendiente", "corriendo"].includes(r.estado) ? " disabled" : ""}>${R ? "↻ Volver a calcular" : "Calcular ahora"}</button>
        <label class="sub">Área <select name="rad">${[3, 5, 8].map(k => `<option value="${k}"${(r?.radio_km || 5) == k ? " selected" : ""}>${2 * k}×${2 * k} km</option>`).join("")}</select></label></div>
        ${r && r.estado === "listo" ? `<div class="sub">Durante las 24 h siguientes a la solicitud se recalcula automáticamente cada 3 h con el pronóstico nuevo.</div>` : ""}`
        : !R ? `<div class="sub">Inicie sesión (equipo) para solicitar el cálculo.</div>` : ""}
      <div class="vtmsg sub" role="status"></div>`;
  }

  // what the fire analysis has on the map, as legend lines for the 3D view and the image (sym = small SVG with the colours)
  const chips = cs => { const c = cs.filter(Boolean), w = 30 / Math.ceil(c.length / 2);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="22" viewBox="0 0 30 22">${c.map((x, i) => `<rect x="${(i >> 1) * w}" y="${(i & 1) * 11}" width="${w}" height="11" fill="${x}"/>`).join("")}</svg>`; };
  function leyenda(){
    if (!actual) return [];
    const R = actual.r?.resultado, out = [], f = "Análisis de incendio · ";
    if (R) {
      if (ver.flechas) out.push({sym:chips(VEL.map(v => v[1])), n:f + "Viento en el terreno (WindNinja), km/h: " + VEL.map(([m], i) => `${i ? VEL[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}`).join(", ") + ` (de azul a rojo); ${R.horas[hora].t.replace(/^\d+-(\d+)-(\d+)T/, "$2/$1 ")}`});
      if (ver.riesgo) out.push({sym:chips(RIESGO.slice(1).map(r => r[1])), n:f + "Riesgo de propagación: " + RIESGO.slice(1).map(r => r[0]).join(", ") + " (de verde a vino)"});
      if (ver.pend) out.push({sym:chips(PEND.map(p => p[1])), n:f + "Pendiente: " + PEND.map(([m], i) => `${i ? PEND[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}°`).join(", ")});
      if (ver.sol) out.push({sym:chips(["#e8590c", "#f59f00", "#ffe8a3", "#9ec5e8", "#4a78b5", "#3d4b6b"]), n:f + "Sol en cada ladera: de frente (naranja), de lado (amarillo claro), de espaldas (azul), noche (gris azul)"});
      if (ver.cob) { const usados = Object.entries(COB_COLOR).filter(([n]) => R.cob && Object.values(R.cob_leyenda).some(v => v[0] === n));
        out.push({sym:chips(usados.map(u => u[1]).slice(0, 6)), n:f + "Combustible (cobertura ESA WorldCover): " + usados.map(u => u[0]).join(", ")}); }
    }
    if (ver.dc) out.push({sym:chips(PAL.dc), n:"Sequía profunda (DC, Copernicus GWIS), en cafés: " + CL_N.join(", ")});
    if (ver.bui) out.push({sym:chips(PAL.bui), n:"Combustible disponible (BUI, Copernicus GWIS), en morados: " + CL_N.join(", ")});
    out.push(...(window.FuegoSimula?.leyenda() || []));
    return out;
  }
  // the GWIS DC/BUI layers for the 3D view: MapLibre raster tile URLs (recoloured through the gwisrecol protocol)
  function tiles3D(){
    const out = [];
    for (const k of ["dc", "bui"]) { const l = gwLyr[k]; if (!l || !map?.hasLayer(l)) continue; protocolo3D();
      const q = new URLSearchParams({service:"WMS", version:"1.3.0", request:"GetMap", layers:"ecmwf." + k, styles:"", crs:"EPSG:3857", width:256, height:256,
        format:"image/png", transparent:"true", time:l.wmsParams.time, _pal:k});
      out.push({url:GWIS.replace(/^https:\/\//, "gwisrecol://") + "?" + q + "&bbox={bbox-epsg-3857}", op:opac}); }
    return out;
  }

  return {init, abrir, cerrar, abierto:() => !!actual, leyenda, tiles3D, protocolo3D, PAL};
})();
