/* Before and after, with a slider, in Situación Colombia / América Latina (Jack 2027-01-01): a case with tipo "antes-despues" in
   data/situaciones.json shows two satellite images of the same place instead of the IDEAM map, which only covers Colombia.
     Places, figures, station readings and links   data/antes-despues/<id>.json (typed by hand, each with its source)
     Images                                        data/antes-despues/<id>/imagenes.json and its tiles (tools/antes_despues.py)
     Current rain, Ecuador                         INAMHI, the service behind its own website (not documented), read on opening "Lluvia"
   Two MapLibre maps, one over the other and always at the same view; the one on top is cut at the handle. Base map: OpenStreetMap. */
"use strict";
const AntesDespues = (() => {
  const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const dmy = f => f.slice(0, 10).split("-").reverse().join("/"), corta = f => `${+f.slice(8, 10)} ${MES[+f.slice(5, 7) - 1]}`;
  const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
  const link = (u, t) => `<a href="${esc(/^https:\/\//.test(u) ? u : "#")}" target="_blank" rel="noopener">${esc(t)}</a>`;
  // drawn, not emoji: Windows shows the emoji flags as letters. Ecuador needs its coat of arms, or it reads as Colombia
  const BANDERA = {ec:["Ecuador", '<path fill="#ffdd00" d="M0 0h24v16H0z"/><path fill="#034ea2" d="M0 8h24v4H0z"/><path fill="#ed1c24" d="M0 12h24v4H0z"/><path fill="#4a3728" d="M12 4.6 7.6 3l1 2.3 2 .9h2.8l2-.9 1-2.3z"/><ellipse cx="12" cy="8.6" rx="2.3" ry="3" fill="#9fd3ee" stroke="#4a3728" stroke-width=".8"/><path fill="#3f8f3a" d="M10 9.3h4a2 2.4 0 0 1-4 0z"/>'],
    pe:["Perú", '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#d91023" d="M0 0h8v16H0zM16 0h8v16h-8z"/>']};
  const bandera = l => (l.banderas || []).filter(k => BANDERA[k]).map(k => `<svg class="ad-ban" viewBox="0 0 24 16" role="img" aria-label="${BANDERA[k][0]}">${BANDERA[k][1]}</svg>`).join("");
  const INAMHI = "https://servicios.inamhi.gob.ec/wp-json/inamhi/v1/tiempo-real/", HORA = {timeZone:"America/Guayaquil", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"};
  let caso = null, C = null, IM = null, L = null, des = null, A = null, B = null, x = .5, vez = 0, grafico = null;

  function armar(){ if ($("#ad")) return; const d = document.createElement("div"); d.id = "ad";
    d.innerHTML = `<div class="ad-vista"><div class="ad-barra"><div class="ad-grupo" id="ad-lug" role="group" aria-label="Lugar"></div>
        <div class="ad-grupo" id="ad-fec" role="group" aria-label="Fecha de la imagen posterior"></div><button type="button" class="b" id="ad-full" aria-pressed="false">⛶<span> Pantalla completa</span></button></div>
      <div class="ad-mapa"><div id="ad-b"></div><div id="ad-a"></div>
        <div id="ad-asa" role="slider" tabindex="0" aria-label="Comparar antes y después" aria-valuemin="0" aria-valuemax="100"><span class="ad-t"><b>Antes</b><i id="ad-fa"></i></span><span class="ad-bola" aria-hidden="true">◂ ▸</span><span class="ad-t"><b>Después</b><i id="ad-fd"></i></span></div>
        <div id="ad-aviso" role="status" hidden></div></div></div>
      <section class="ad-datos" aria-label="Datos del lugar"></section>`;
    $(".cuerpo").after(d);
    const asa = $("#ad-asa"), mapa = $(".ad-mapa");
    asa.onpointerdown = e => { e.preventDefault(); asa.focus({preventScroll:true}); asa.setPointerCapture(e.pointerId); asa.onpointermove = q => { const r = mapa.getBoundingClientRect(); corte((q.clientX - r.left) / r.width); }; };
    asa.onpointerup = asa.onpointercancel = () => { asa.onpointermove = null; };
    asa.onkeydown = e => { const p = {ArrowLeft:x - .05, ArrowRight:x + .05, Home:0, End:1}[e.key]; if (p == null) return; e.preventDefault(); corte(p); };
    $("#ad-lug").onclick = e => { const b = e.target.closest("[data-l]"); if (b) lugar(b.dataset.l); };
    $("#ad-fec").onclick = e => { const b = e.target.closest("[data-foto]"); if (b) fecha(b.dataset.foto); };
    $("#ad-full").onclick = () => llena(!d.classList.contains("llena"));
    addEventListener("keydown", e => { if (e.key === "Escape" && d.classList.contains("llena")) llena(false); });
    new ResizeObserver(() => { A?.resize(); B?.resize(); corte(x); }).observe(mapa); }
  // the iPhone has no full screen of its own: the page hides everything else instead, on every device
  function llena(si){ $("#ad").classList.toggle("llena", si); const b = $("#ad-full"); b.setAttribute("aria-pressed", si); b.innerHTML = si ? "✕ Salir" : "⛶<span> Pantalla completa</span>"; b.setAttribute("aria-label", si ? "Salir de la pantalla completa" : "Pantalla completa"); }
  function corte(v){ x = Math.max(0, Math.min(1, v)); const p = (x * 100).toFixed(2) + "%", s = $("#ad-asa"); s.style.left = p; $("#ad-a").style.clipPath = `inset(0 ${(100 - x * 100).toFixed(2)}% 0 0)`;
    s.setAttribute("aria-valuenow", Math.round(x * 100)); s.setAttribute("aria-valuetext", `${Math.round(x * 100)} % de la imagen anterior a la vista`); }

  const estilo = () => ({version:8, sources:{osm:{type:"raster", tiles:["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize:256, maxzoom:19, attribution:"© colaboradores de OpenStreetMap"}}, layers:[{id:"osm", type:"raster", source:"osm"}]});
  async function mapas(){ if (A) return;
    const op = {center:[L.lo, L.la], zoom:12, minZoom:9, maxZoom:18, pitchWithRotate:false, dragRotate:false, touchPitch:false, fadeDuration:0, locale:{"NavigationControl.ZoomIn":"Acercar", "NavigationControl.ZoomOut":"Alejar", "AttributionControl.ToggleAttribution":"Fuentes"}};
    B = new maplibregl.Map({...op, container:"ad-b", style:estilo(), attributionControl:false}); A = new maplibregl.Map({...op, container:"ad-a", style:estilo(), attributionControl:false});
    // the controls are outside the map that is cut, so that the handle never hides them
    B.addControl(new maplibregl.AttributionControl({compact:true})); B.addControl(new maplibregl.ScaleControl({unit:"metric"}), "bottom-left"); B.addControl(new maplibregl.NavigationControl({showCompass:false}), "top-right");
    for (const m of [A, B]) { m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation(); }
    let copia = false; const sigue = (de, a) => de.on("move", () => { if (copia) return; copia = true; a.jumpTo({center:de.getCenter(), zoom:de.getZoom()}); copia = false; }); sigue(A, B); sigue(B, A);
    for (const m of [A, B]) m.on("error", e => { if (e.sourceId === "foto") aviso("Una parte de la imagen no cargó. Revise la conexión y vuelva a elegir el lugar."); });
    window.adMapas = [A, B];   // tests
    await Promise.all([A, B].map(m => new Promise(ok => m.loaded() ? ok() : m.once("load", ok))));
    const at = $("#ad-b .maplibregl-ctrl-attrib"); at?.classList.remove("maplibregl-compact-show"); at?.removeAttribute("open"); }
  const aviso = t => { const a = $("#ad-aviso"); a.hidden = !t; a.textContent = t || ""; };
  const fuente = () => L.fuente || C;   // a place can have images of another source than the rest of the case
  const fotos = () => IM.lugares[L.id] || null, url = i => new URL(`data/antes-despues/${caso.id}/${i.dir}/{z}/{x}/{y}.webp?v=${IM.v}`, location.href).href.replace(/%7B/g, "{").replace(/%7D/g, "}");
  function poner(m, i){ if (m.adFoto === i) return; if (m.getLayer("foto")) m.removeLayer("foto"); if (m.getSource("foto")) m.removeSource("foto"); m.adFoto = i;
    m.addSource("foto", {type:"raster", tiles:[url(i)], tileSize:512, minzoom:i.z[0], maxzoom:i.z[1], bounds:i.caja, attribution:`${esc(fuente().credito)}, ${esc(fuente().licencia)}`}); m.addLayer({id:"foto", type:"raster", source:"foto", paint:{"raster-fade-duration":0}}); }

  async function lugar(id){ const yo = ++vez; L = C.lugares.find(l => l.id === id) || C.lugares[0]; const f = fotos(); aviso("");
    des = f.despues.find(i => i.mejor) || f.despues[0]; corte(.5); botones(); datos();
    try { await mapas(); } catch (e) { console.warn(e); return aviso("Este navegador no puede mostrar las imágenes. Los datos del lugar sí están disponibles."); }
    if (yo !== vez) return; poner(A, f.antes); poner(B, des); A.resize(); B.resize(); const [w, s, e, n] = L.vista || f.antes.caja; A.fitBounds([[w, s], [e, n]], {duration:0, padding:0}); window.adListo = L.id; }
  function fecha(k){ const d = fotos().despues.find(i => i.dir === k); if (!d) return; des = d; botones(); if (B) { aviso(""); poner(B, des); } pintaFotos(); }
  function botones(){ const f = fotos(), b = (k, v, si, t) => `<button type="button" class="b" data-${k}="${esc(v)}" aria-pressed="${si}">${t}</button>`;
    $("#ad-lug").innerHTML = C.lugares.map(l => b("l", l.id, l === L, bandera(l) + esc(l.n) + (l.menorDetalle ? " <small>(menor detalle)</small>" : ""))).join("");
    $("#ad-fec").innerHTML = f.despues.length > 1 ? `<span>Imagen posterior:</span>${f.despues.map(i => b("foto", i.dir, i === des, corta(i.f))).join("")}` : "";
    $("#ad-fa").textContent = corta(f.antes.f); $("#ad-fd").textContent = corta(des.f);
    history.replaceState(null, "", "#" + new URLSearchParams({s:caso.id, l:L.id, ...(des === (f.despues.find(i => i.mejor) || f.despues[0]) ? {} : {f:des.f})})); }

  // ---------- the data of the place ----------
  const ficha = i => `${dmy(i.f)}, satélite ${esc(i.sat)}, detalle de ${num(i.m, i.m < 1 ? 1 : 0)}\u00a0m`;
  // in sight: what happened and what the image shows. The rest opens on a tap (Jack 2027-01-02: less text on the right)
  function pintaFotos(){ const f = fotos(), e = $("#ad-im"); if (!e) return; $("#ad-ve").textContent = des.nota || "";
    e.innerHTML = `<p><b>Antes:</b> ${ficha(f.antes)}.<br><b>Después:</b> ${ficha(des)}.</p>${[f.antes.nota, L.fuente?.nota].filter(Boolean).map(n => `<p>${esc(n)}</p>`).join("")}<p class="sub">${L.fuente ? `${esc(L.fuente.credito)}, ${esc(L.fuente.licencia)}, ${link(L.fuente.catalogo, L.fuente.catalogoN)}` : `${esc(C.credito)}, licencia ${esc(C.licencia)} (uso no comercial), ${link(C.catalogo, "catálogo de Planet")}. Se ajustaron el brillo, el contraste y el color de algunas imágenes`}.</p>`; }
  function datos(){ const l = L, q = l.caudal; grafico?.destroy(); grafico = null;
    $(".ad-datos").innerHTML = `<h2>${esc(l.n)}</h2><p>${esc(l.que)}</p><p id="ad-ve"></p><p class="sub">No toda diferencia es un daño: también cambian la luz y la época del año.</p>
      <details id="ad-est"><summary>Lluvia${q ? " y caudal" : ""}</summary>${q ? `<p><b>${esc(q.rio)}, estación ${esc(q.est)} (SENAMHI)</b></p><div class="ad-graf"><canvas role="img" aria-label="Caudal en ${esc(q.est)}. Los valores están en la tabla que sigue."></canvas></div>
        <p class="sub">Caudal en m³/s, solo las mediciones publicadas en prensa. Umbral rojo: ${num(q.umbral)} m³/s, según ${link(q.umbralFuente.u, q.umbralFuente.n)}.</p>
        <details><summary>Ver las mediciones</summary><table><tr><th>Fecha</th><th>m³/s</th><th>Publicado por</th></tr>${q.d.map(d => `<tr><td>${dmy(d.f)}${d.f.length > 10 ? " " + d.f.slice(11) : ""}</td><td>${num(d.v)}</td><td>${link(d.u, d.n)}</td></tr>`).join("")}</table></details>` : ""}
      ${l.inamhi ? `<div id="ad-vivo"><p class="sub">Leyendo las estaciones del INAMHI…</p></div>` : ""}
      ${l.lluvia ? `<p><b>Lluvia medida (${esc(l.red)})</b></p><table><tr><th>Estación</th><th>mm</th><th>Publicado por</th></tr>${l.lluvia.map(d => `<tr><td>${esc(d.e)}<span class="sub">${esc(d.p)}</span></td><td>${num(d.v, 1)}</td><td>${link(d.u, d.n)}</td></tr>`).join("")}</table>` : ""}
      <p class="sub">Consulta oficial: ${l.red === "SENAMHI" ? link("https://www.senamhi.gob.pe/?p=monitoreo-hidrologico", "SENAMHI") : link("https://www.inamhi.gob.ec/", "INAMHI")}.</p></details>
      <details><summary>Daños reportados</summary>${l.hechos.map(h => `<div class="hecho"><time>${dmy(h.f)}</time> ${esc(h.t)} ${link(h.u, h.n)}</div>`).join("")}</details>
      <details><summary>La emergencia en conjunto</summary><p>${esc(C.resumen)}</p><div class="datos">${C.cifras.map(c => `<div class="d"><b>${esc(c.b)}</b><span>${esc(c.t)}</span></div>`).join("")}</div><p class="sub">${esc(C.cifrasNota)} ${link(C.cifrasFuente.u, C.cifrasFuente.n)}.</p></details>
      <details><summary>Sobre las imágenes</summary><div id="ad-im"></div></details>`;
    // the chart needs a visible box and the live reading is only asked for when somebody looks
    let hecho = false; $("#ad-est").ontoggle = e => { if (hecho || !e.target.open || L !== l) return; hecho = true; if (q) dibuja(q); if (l.inamhi) vivo(l); };
    pintaFotos(); }
  function dibuja(q){ if (!window.Chart) return; const t = f => Date.parse((f.length > 10 ? f : f + "T12:00") + ":00-05:00"), f = fotos(), pts = q.d.map(d => ({x:t(d.f), y:d.v})), x0 = pts[0].x - 2 * 864e5, x1 = Math.max(pts.at(-1).x, ...f.despues.map(i => t(i.f))) + 2 * 864e5;
    grafico = new Chart($(".ad-graf canvas"), {type:"scatter", data:{datasets:[{label:"Caudal", data:pts, backgroundColor:"#2a63b0", pointRadius:5, pointHoverRadius:7}, {label:`Umbral rojo`, data:[{x:x0, y:q.umbral}, {x:x1, y:q.umbral}], type:"line", borderColor:"#c62828", borderWidth:2, borderDash:[6, 4], pointRadius:0},
        {label:"Día de una imagen posterior", data:f.despues.map(i => ({x:t(i.f), y:0})), pointStyle:"triangle", backgroundColor:"#e07b00", pointRadius:8}]},
      options:{animation:false, maintainAspectRatio:false, scales:{x:{type:"linear", min:x0, max:x1, ticks:{maxTicksLimit:5, callback:v => corta(new Date(v - 18e6).toISOString())}, grid:{display:false}}, y:{min:0, suggestedMax:1800, ticks:{callback:v => num(v), maxTicksLimit:5}}},
        plugins:{legend:{position:"bottom", labels:{usePointStyle:true, boxHeight:7, font:{size:12}}}, tooltip:{filter:i => i.datasetIndex !== 1, callbacks:{label:i => `${dmy(new Date(i.parsed.x - 18e6).toISOString())}${i.datasetIndex ? ": imagen de satélite" : `: ${num(i.parsed.y)} m³/s`}`}}}}}); }
  async function vivo(l){ const yo = vez; let h; try {
      const r = await fetch(INAMHI + l.inamhi.join("/"), {signal:AbortSignal.timeout(25000)}); if (!r.ok) throw new Error("INAMHI " + r.status); const d = await r.json(), n = v => v == null || v === "" || !isFinite(v) ? null : +v;
      const e = (d.stations || []).filter(q => n(q.antiguedad_minutos) != null && n(q.antiguedad_minutos) <= 60 && n(q.lluvia_15min_mm) != null).sort((a, b) => n(a.distancia_km) - n(b.distancia_km)).slice(0, 8);
      h = e.length ? `<p><b>Lluvia en este momento (INAMHI)</b></p><table><tr><th>Estación</th><th>mm en 15 min</th><th>Hora</th></tr>${e.map(q => `<tr><td>${esc(q.nombre)}<span class="sub">a ${num(n(q.distancia_km) || 0, 1)} km</span></td><td>${num(n(q.lluvia_15min_mm), 1)}</td><td>${esc(String(q.observado_local || "").slice(11, 16) || "sin hora")}</td></tr>`).join("")}</table><p class="sub">Estaciones automáticas a menos de 15 km, sin validar. Leído a las ${new Date().toLocaleTimeString("es-CO", {...HORA, day:undefined, month:undefined})}.</p>`
        : `<p class="sub">El INAMHI no tiene en este momento estaciones con datos recientes a menos de 15 km.</p>`;
    } catch (e) { console.warn(e); h = `<p class="sub">No se pudo leer la lluvia actual del INAMHI.</p>`; }
    if (yo === vez || L === l) { const v = $("#ad-vivo"); if (v) v.innerHTML = h; } }

  async function abrir(s, h){ armar(); caso = s; aviso("Cargando las imágenes…");
    try { const pide = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); }, t = Math.floor(Date.now() / 6e5), b = `data/antes-despues/${s.id}`; [C, IM] = await Promise.all([pide(`${b}.json?t=${t}`), pide(`${b}/imagenes.json?t=${t}`)]); }
    catch (e) { console.warn(e); return aviso("No se pudieron cargar las imágenes. Revise la conexión y recargue la página."); }
    if (caso !== s) return; C.lugares = C.lugares.filter(l => IM.lugares[l.id]); const f = h?.get("f"); await lugar(h?.get("l")); const d = f && fotos().despues.find(i => i.f === f); if (d) fecha(d.dir); }
  return {abrir, cerrar:() => { caso = null; vez++; if ($("#ad")) llena(false); }};
})();
