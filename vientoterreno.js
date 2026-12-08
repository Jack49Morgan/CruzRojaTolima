// 🌬 Viento en el terreno (WindNinja) y riesgo de propagación para Eventos "Incendio forestal".
// El cálculo lo hace el GitHub Action "Viento en el terreno (WindNinja)" (tools/viento_terreno.py) y queda en la tabla
// public.viento_terreno de Supabase (supabase/viento-terreno.sql). Este archivo lo dibuja en el mapa Leaflet:
// flechas de viento coloreadas por velocidad, colores de riesgo de propagación, un selector de hora y una ventana al
// tocar un punto. Necesita Leaflet e IncStore (incstore.js). Lo usa index.html.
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

  let map = null, actual = null, capa = null, ctl = null, hora = 0, verFlechas = true, verRiesgo = true, sondeo = null, opac = 0.55, mini = innerWidth < 600;   // en celulares el panel empieza pequeño

  function init(m){
    map = m;
    let zPrev = null;
    map.on("zoomend", () => { const z = map.getZoom() >= 14; if (actual?.r?.resultado && z !== zPrev) dibujar(); zPrev = z; });
    if (!map.getPane("viento")) { map.createPane("viento").style.zIndex = 420; map.createPane("vientoflechas").style.zIndex = 425; }
  }

  // botón para la tarjeta de un evento (solo Incendio forestal)
  const boton = inc => inc && inc.tipo === "incendio"
    ? `<button type="button" class="btn sm" data-viento="${esc(inc.id)}" title="Viento en el terreno (WindNinja) y riesgo de propagación del fuego">🌬 Viento</button>` : "";

  async function leer(id, conResultado = true){
    const sb = IncStore.client;
    const {data, error} = await sb.from("viento_terreno").select(conResultado ? "*" : "incidente_id,estado,pedido,corrido,mensaje").eq("incidente_id", id).maybeSingle();
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Falta correr supabase/viento-terreno.sql en Supabase" : error.message);
    return data;
  }

  async function pedir(inc, ll, radio){
    const sb = IncStore.client;
    const fila = {incidente_id:inc.id, lat:+ll[0], lon:+ll[1], radio_km:radio || 5, estado:"pendiente", pedido:new Date().toISOString(),
      pedido_por:IncStore.handle?.() || IncStore.user?.() || null};
    const {error} = await sb.from("viento_terreno").upsert(fila, {onConflict:"incidente_id"});
    if (error) throw new Error(error.message);
    // arranque inmediato del Action (si la función y el token están); si no, la revisión de cada 10 min lo toma
    let aviso = "";
    try { const {data} = await sb.functions.invoke("viento-terreno", {body:{incidente_id:inc.id}}); if (data && !data.iniciado) aviso = data.motivo || ""; }
    catch { aviso = "el cálculo empieza en la próxima revisión (≤ 10 min)"; }
    return aviso;
  }

  // abre el panel del evento: lee el resultado (si hay) y lo dibuja
  async function abrir(inc, ll){
    if (!map) return;
    cerrar();
    actual = {inc, ll, r:null, aviso:""};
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
          if (f.estado === "listo") { actual.r = await leer(actual.inc.id); hora = horaInicial(actual.r); dibujar(); }
          else actual.r = {...actual.r, ...f};
          panel(); vigilar(); }
      } catch {}
    }, 20000);
  }

  function cerrar(){
    clearInterval(sondeo);
    if (capa) { map.removeLayer(capa); capa = null; }
    if (ctl) { ctl.remove(); ctl = null; }
    actual = null;
  }

  // ---------- dibujo ----------
  function dibujar(){
    if (capa) { map.removeLayer(capa); capa = null; }
    const R = actual?.r?.resultado; if (!R || !R.horas?.length) return;
    const H = R.horas[Math.min(hora, R.horas.length - 1)];
    capa = L.layerGroup();
    const g = R.grilla;
    if (verRiesgo) {
      const cv = document.createElement("canvas"); cv.width = g.nx; cv.height = g.ny;
      const cx = cv.getContext("2d"), img = cx.createImageData(g.nx, g.ny);
      for (let i = 0; i < g.nx * g.ny; i++) {
        const c = RIESGO[+H.riesgo[i]]?.[1]; if (!c) continue;
        img.data[i * 4] = parseInt(c.slice(1, 3), 16); img.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16); img.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        img.data[i * 4 + 3] = 255; }
      cx.putImageData(img, 0, 0);
      L.imageOverlay(cv.toDataURL(), [[g.s, g.w], [g.n, g.e]], {pane:"viento", opacity:opac, interactive:false, className:"vtpix"}).addTo(capa);
    }
    // el área calculada recibe los toques (así no se abren a la vez las ventanas de municipio/vereda de abajo)
    L.rectangle([[g.s, g.w], [g.n, g.e]], {pane:"vientoflechas", color:"#0b2a5b", weight:1.5, dashArray:"5 4", fill:true, fillOpacity:0,
      bubblingMouseEvents:false}).on("click", e => { L.DomEvent.stop(e); puntoInfo(e.latlng); }).addTo(capa);
    if (verFlechas) {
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
      <div class="sub">Pendiente ${pend}° · ladera mirando al ${pend < 3 ? "— (plano)" : card(or)} · ${R.elev[k]} m<br>Cobertura: ${esc(cob ? cob[0] : "sin dato")}</div></div>`).openOn(map);
  }

  // ---------- panel ----------
  function setMsg(t, bad){ const m = ctl?.getContainer().querySelector(".vtmsg"); if (m) { m.textContent = t; m.classList.toggle("bad", !!bad); } }
  function panel(){
    if (!actual) return;
    if (!ctl) {
      ctl = L.control({position:"bottomleft"});
      ctl.onAdd = () => { const d = L.DomUtil.create("div", "vtpanel"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
      ctl.addTo(map);
      const el = ctl.getContainer();
      el.addEventListener("input", e => {
        if (e.target.name === "h") { hora = +e.target.value; dibujar(); panel(); }
        if (e.target.name === "op") { opac = +e.target.value; map.getPane("viento").querySelectorAll(".vtpix").forEach(x => x.style.opacity = opac); }
      });
      el.addEventListener("change", e => { if (e.target.name === "fl") { verFlechas = e.target.checked; dibujar(); } if (e.target.name === "ri") { verRiesgo = e.target.checked; dibujar(); } });
      el.addEventListener("click", async e => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.vt === "x") { cerrar(); return; }
        if (b.dataset.vt === "min") { mini = !mini; panel(); return; }
        if (b.dataset.vt === "calc") {
          if (!actual.ll) { setMsg("El evento no tiene ubicación.", true); return; }
          b.disabled = true; setMsg("Enviando el pedido…");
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
    ctl.getContainer().innerHTML = `
      <div class="vthd"><b>🌬 Viento en el terreno</b><span>${R ? `<button type="button" class="vtx" data-vt="min" aria-label="${mini ? "Mostrar más" : "Mostrar menos"}" title="${mini ? "Mostrar leyenda y datos" : "Achicar el panel"}">${mini ? "▴" : "▾"}</button> ` : ""}<button type="button" class="vtx" data-vt="x" aria-label="Cerrar">✕</button></span></div>
      <div class="sub">${esc(actual.inc.titulo || "")}</div>
      ${est ? `<div class="vtest">${esc(est)}</div>` : ""}
      ${R ? `
        <label class="vth">Hora: <b>${esc(horaTxt(H.t))}</b><input type="range" name="h" min="0" max="${R.horas.length - 1}" value="${hora}" step="1"></label>
        <div class="vtclima">Viento general ${Math.round(H.vel0)} km/h del ${card(H.dir0)} · en el terreno hasta <b>${Math.round(H.vmax)} km/h</b><br>
          ${H.temp} °C · humedad ${H.hr} % · nubes ${H.nubes} % · ${R.sin_lluvia} día(s) sin llover · ${R.lluvia7} mm en 7 días</div>
        <div class="vtchk"><label><input type="checkbox" name="fl"${verFlechas ? " checked" : ""}> Flechas</label>
          <label><input type="checkbox" name="ri"${verRiesgo ? " checked" : ""}> Riesgo de propagación</label>
          <label title="Transparencia de los colores de riesgo">◐<input type="range" name="op" min="0.15" max="0.9" step="0.05" value="${opac}"></label></div>
        <div class="vtleg">${VEL.map(([m, c], i) => `<span><i style="background:${c}"></i>${i ? VEL[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}</span>`).join("")} <span class="sub">km/h</span></div>
        <div class="vtleg">${RIESGO.slice(1).map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>
        <div class="sub vtfuente">Toque el área para ver un punto. Riesgo orientativo (pendiente, sol en cada ladera, combustible, sequedad y viento): no reemplaza la evaluación en campo.</div>
        <details class="sub vtfuente"><summary>Fuentes y hora del cálculo</summary>Calculado ${new Date(R.calculado).toLocaleString("es-CO", {day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"})} · ${esc(R.modelo)} · DEM ${esc(R.dem)} · viento inicial ${esc(R.fuente_viento)} · combustible ${esc(R.combustible)}</details>` : ""}
      ${puede ? `<div class="vtbtns"><button type="button" class="btn sm redbtn" data-vt="calc"${r && ["pendiente", "corriendo"].includes(r.estado) ? " disabled" : ""}>${R ? "↻ Volver a calcular" : "Calcular ahora"}</button>
        <label class="sub">Área <select name="rad">${[3, 5, 8].map(k => `<option value="${k}"${(r?.radio_km || 5) == k ? " selected" : ""}>${2 * k}×${2 * k} km</option>`).join("")}</select></label></div>
        ${r && r.estado === "listo" ? `<div class="sub">Mientras el evento siga Activo se recalcula solo cada 3 h.</div>` : ""}`
        : !R ? `<div class="sub">Inicie sesión (equipo) para pedir el cálculo.</div>` : ""}
      <div class="vtmsg sub" role="status"></div>`;
  }

  return {init, boton, abrir, cerrar};
})();
