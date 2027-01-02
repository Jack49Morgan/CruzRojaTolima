// ⛰️ Deslizamientos por lluvia en la Planificación de operativo: factor de seguridad y probabilidad de falla de TRIGRS
// (USGS), pendiente, profundidad y tipo de suelo, cada capa por separado, para 72 h antes, ahora, +24, +48 y +72 h.
// El cálculo lo hace el GitHub Action "Deslizamientos por lluvia (TRIGRS)" (tools/trigrs_deslizamientos.py) para el
// centro del mapa y queda en la tabla public.deslizamiento_trigrs de Supabase (supabase/deslizamiento-trigrs.sql), una
// fila por plan (clave = evento vinculado o "op-<id del plan>"). Necesita Leaflet e IncStore (incstore.js). Lo usa operativo.html.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

window.DeslizaTrigrs = (() => {
  const FS = [  // clase -> nombre, color (0 = agua, sin dato o casi plano: no se pinta)
    ["Plano o sin dato", null], ["Inestable (FS < 1)", "#b2182b"], ["Crítico (1 a 1,2)", "#ef6548"], ["Marginal (1,2 a 1,5)", "#fdbb84"],
    ["Estable (1,5 a 2)", "#c7e9c0"], ["Muy estable (> 2)", "#edf8e9"]];
  const PROB = [["Menos de 5 %", null], ["5 a 20 %", "#fee391"], ["20 a 40 %", "#fec44f"], ["40 a 60 %", "#fe9929"], ["60 a 80 %", "#d95f0e"], ["Más de 80 %", "#8c2d04"]];
  const PEND = [[10, "#f7f4e9"], [20, "#f2d59a"], [30, "#e9a45f"], [40, "#d3633c"], [50, "#a8322d"], [Infinity, "#6d1a26"]];   // grados
  const PROF = [[1, "#fff7bc"], [1.5, "#fec44f"], [2, "#d95f0e"], [2.5, "#8c510a"], [Infinity, "#543005"]];                      // m
  const ZONA_C = ["#e6c27a", "#a6761d", "#7b3294", "#c2a5cf", "#1b9e77", "#66a61e", "#e7298a", "#d95f02", "#7570b3", "#e6ab02", "#666666", "#1f78b4"];
  const CAPAS = [{k:"fs", n:"🟥 Factor de seguridad (FS)"}, {k:"prob", n:"🎲 Probabilidad de falla"}, {k:"pend", n:"⛰️ Pendiente"},
    {k:"prof", n:"📏 Profundidad del suelo"}, {k:"zona", n:"🟫 Tipo de suelo y cobertura"}];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"})[c]);
  const horaTxt = t => { const [d, h] = t.split("T"); const [, m, dd] = d.split("-"); return `${dd}/${m} ${h}`; };
  const cod = (s, i) => s.charCodeAt(i) - 40;
  const momento = h => h < 0 ? `${h} h (antes de la lluvia reciente)` : h ? `+${h} h` : "Ahora";           // pendiente (°) y profundidad (dm) vienen como un carácter por celda
  let map = null, actual = null, capa = null, ctl = null, idx = 0, sondeo = null, opac = 0.6, mini = innerWidth < 600, pos = "topright";
  const ver = {fs:true, prob:false, pend:false, prof:false, zona:false};

  function init(m, opciones = {}){
    map = m; pos = opciones.posicion || pos;
    if (!map.getPane("trigrs")) { map.createPane("trigrs").style.zIndex = 418; map.createPane("trigrsborde").style.zIndex = 424; }
  }

  async function leer(id, conResultado = true){
    const {data, error} = await IncStore.client.from("deslizamiento_trigrs")
      .select(conResultado ? "*" : "incidente_id,estado,pedido,corrido,mensaje").eq("incidente_id", id).maybeSingle();
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Falta ejecutar supabase/deslizamiento-trigrs.sql en Supabase" : error.message);
    return data;
  }

  async function pedir(inc, ll, radio){
    const sb = IncStore.client;
    const fila = {incidente_id:inc.id, lat:+ll[0], lon:+ll[1], radio_km:radio || 3, estado:"pendiente", pedido:new Date().toISOString(),
      pedido_por:IncStore.handle?.() || IncStore.user?.() || null};
    const {error} = await sb.from("deslizamiento_trigrs").upsert(fila, {onConflict:"incidente_id"});
    if (error) throw new Error(error.message);
    // arranque inmediato del Action con la misma función del análisis de incendio; si no está, la revisión de cada 10 min lo toma
    let aviso = "";
    try { const {data} = await sb.functions.invoke("viento-terreno", {body:{incidente_id:inc.id, workflow:"trigrs.yml"}}); if (data && !data.iniciado) aviso = data.motivo || ""; }
    catch { aviso = "el cálculo empieza en la próxima revisión (≤ 10 min)"; }
    return aviso;
  }

  async function abrir(inc){
    if (!map) return;
    cerrar();
    actual = {inc, r:null, aviso:""};
    panel(); setMsg("Cargando…");
    try { actual.r = await leer(inc.id); } catch (e) { setMsg(e.message, true); return; }
    idx = idxInicial(actual.r);
    if (actual.r?.resultado) { const g = actual.r.resultado.grilla; map.fitBounds([[g.s, g.w], [g.n, g.e]], {maxZoom:15}); }
    dibujar(); panel(); vigilar();
  }

  // la salida más cercana a la hora actual (el cálculo puede tener unas horas)
  function idxInicial(r){
    const hs = r?.resultado?.horas || [];
    const ahora = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 13);
    let best = 0;
    hs.forEach((h, i) => { if (h.t.slice(0, 13) <= ahora) best = i; });
    return best;
  }

  function vigilar(){
    clearInterval(sondeo);
    if (!actual?.r || !["pendiente", "corriendo"].includes(actual.r.estado)) return;
    sondeo = setInterval(async () => {
      if (!actual) return clearInterval(sondeo);
      try { const f = await leer(actual.inc.id, false);
        if (f && f.estado !== actual.r.estado) {
          if (f.estado === "listo") { actual.r = await leer(actual.inc.id); idx = idxInicial(actual.r); dibujar(); }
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
    const H = R.horas[Math.min(idx, R.horas.length - 1)], g = R.grilla, n = g.nx * g.ny;
    capa = L.layerGroup();
    const raster = colorDe => {
      const cv = document.createElement("canvas"); cv.width = g.nx; cv.height = g.ny;
      const cx = cv.getContext("2d"), img = cx.createImageData(g.nx, g.ny);
      for (let i = 0; i < n; i++) {
        const c = colorDe(i); if (!c) continue;
        img.data[i * 4] = parseInt(c.slice(1, 3), 16); img.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16); img.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
        img.data[i * 4 + 3] = 255; }
      cx.putImageData(img, 0, 0);
      L.imageOverlay(cv.toDataURL(), [[g.s, g.w], [g.n, g.e]], {pane:"trigrs", opacity:opac, interactive:false, className:"trpix"}).addTo(capa);
    };
    const agua = i => R.zona[i] === "-";
    if (ver.zona) raster(i => agua(i) ? null : ZONA_C[(R.zona.charCodeAt(i) - 97) % ZONA_C.length]);
    if (ver.prof) raster(i => agua(i) ? null : PROF.find(([m]) => cod(R.prof, i) / 10 < m)[1]);
    if (ver.pend) raster(i => agua(i) ? null : PEND.find(([m]) => cod(R.pend, i) < m)[1]);
    if (ver.fs) raster(i => FS[+H.fs[i]]?.[1]);
    if (ver.prob) raster(i => PROB[+H.prob[i]]?.[1]);
    L.rectangle([[g.s, g.w], [g.n, g.e]], {pane:"trigrsborde", color:"#5b3a0b", weight:1.5, dashArray:"5 4", fill:true, fillOpacity:0,
      bubblingMouseEvents:false}).on("click", e => { L.DomEvent.stop(e); puntoInfo(e.latlng); }).addTo(capa);
    capa.addTo(map);
  }

  function puntoInfo(ll){
    const R = actual.r.resultado, g = R.grilla, H = R.horas[idx];
    if (ll.lat < g.s || ll.lat > g.n || ll.lng < g.w || ll.lng > g.e) return;
    const i = Math.min(g.nx - 1, Math.floor((ll.lng - g.w) / (g.e - g.w) * g.nx)), j = Math.min(g.ny - 1, Math.floor((g.n - ll.lat) / (g.n - g.s) * g.ny));
    const k = j * g.nx + i;
    if (R.zona[k] === "-") { L.popup().setLatLng(ll).setContent("<b>Agua o sin dato</b>").openOn(map); return; }
    const z = R.zonas[R.zona.charCodeAt(k) - 97], f = +H.fs[k], p = +H.prob[k];
    const filas = R.horas.map((h, n) => `<span${n === idx ? ' style="font-weight:700"' : ""}>${h.h < 0 ? h.h + " h" : h.h ? "+" + h.h + " h" : "Ahora"}: <i class="trcl" style="background:${FS[+h.fs[k]][1] || "#ddd"}"></i>${esc(FS[+h.fs[k]][0].split(" (")[0])}</span>`).join("<br>");
    L.popup({maxWidth:270}).setLatLng(ll).setContent(`<div class="vtpop"><b>⛰️ ${esc(horaTxt(H.t))}</b>
      <div>Factor de seguridad: <b style="color:${f === 1 ? "#b2182b" : f === 2 ? "#d7301f" : "#333"}">${esc(FS[f][0])}</b></div>
      <div>Probabilidad de falla: <b>${esc(PROB[p][0].toLowerCase())}</b> <span class="sub">(${R.corridas} corridas)</span></div>
      <div class="sub">Pendiente ${cod(R.pend, k)}° · suelo de ${(cod(R.prof, k) / 10).toFixed(1).replace(".", ",")} m · ${esc(z?.n || "")}<br>
        Cohesión ${String(z?.c ?? "").replace(".", ",")} kPa · fricción ${z?.phi}° · Ks ${z ? z.ks.toExponential(0) : ""} m/s</div>
      <div class="sub" style="margin-top:4px">${filas}</div></div>`).openOn(map);
  }

  // barras de lluvia cada 6 h (72 h antes y 72 h después de "ahora"), con la hora elegida marcada
  function lluviaSvg(R){
    const ll = R.lluvia || [], W = 270, H = 54, bw = W / ll.length, mx = Math.max(10, ...ll);
    const ahoraI = 72 / R.bloque_h, selI = (72 + R.horas[idx].h) / R.bloque_h;
    const bars = ll.map((v, i) => `<rect x="${(i * bw + 0.5).toFixed(1)}" y="${(H - 12 - v / mx * (H - 16)).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${(v / mx * (H - 16)).toFixed(1)}" fill="${i < ahoraI ? "#4a78b5" : "#9ec5e8"}"><title>${v} mm</title></rect>`).join("");
    return `<svg class="trlluvia" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Lluvia cada 6 horas">
      ${bars}<line x1="${ahoraI * bw}" x2="${ahoraI * bw}" y1="0" y2="${H - 10}" stroke="#333" stroke-dasharray="3 2"/>
      <line x1="${selI * bw}" x2="${selI * bw}" y1="0" y2="${H - 10}" stroke="#b2182b" stroke-width="2"/>
      <text x="2" y="${H - 1}" font-size="9" fill="#666">−72 h</text><text x="${ahoraI * bw - 12}" y="${H - 1}" font-size="9" fill="#333">ahora</text>
      <text x="${W - 26}" y="${H - 1}" font-size="9" fill="#666">+72 h</text><text x="${W - 2}" y="9" font-size="9" fill="#666" text-anchor="end">máx ${Math.round(mx)} mm/6 h</text></svg>`;
  }

  // ---------- panel ----------
  function setMsg(t, bad){ const m = ctl?.getContainer().querySelector(".vtmsg"); if (m) { m.textContent = t; m.classList.toggle("bad", !!bad); } }
  function panel(){
    if (!actual) return;
    if (!ctl) {
      ctl = L.control({position:pos});
      ctl.onAdd = () => { const d = L.DomUtil.create("div", "vtpanel trpanel"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
      ctl.addTo(map);
      const el = ctl.getContainer();
      el.addEventListener("input", e => {
        if (e.target.name === "h") { idx = +e.target.value; dibujar(); panel(); }
        if (e.target.name === "op") { opac = +e.target.value; map.getPane("trigrs").querySelectorAll(".trpix").forEach(x => x.style.opacity = opac); }
      });
      el.addEventListener("change", e => { if (e.target.name in ver) { ver[e.target.name] = e.target.checked; dibujar(); panel(); } });
      el.addEventListener("click", async e => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.tr === "x") { cerrar(); return; }
        if (b.dataset.tr === "min") { mini = !mini; panel(); return; }
        if (b.dataset.tr === "cancel") {
          b.disabled = true; setMsg("Cancelando…");
          const {error} = await IncStore.client.from("deslizamiento_trigrs").update({estado:"cancelado"}).eq("incidente_id", actual.inc.id);
          if (error) { setMsg(/row-level|policy|check/i.test(error.message) ? "Para cancelar falta ejecutar otra vez supabase/deslizamiento-trigrs.sql. Mientras tanto puede pulsar “Calcular aquí” para reemplazar la solicitud." : "No se pudo cancelar: " + error.message, true); b.disabled = false; return; }
          clearInterval(sondeo); actual.r = {...actual.r, estado:"cancelado"}; panel(); setMsg("Cancelado. Mueva el mapa a la otra área y pulse Calcular ahora.");
          return;
        }
        if (b.dataset.tr === "calc") {
          const c = map.getCenter();
          b.disabled = true; setMsg("Enviando la solicitud…");
          try { actual.aviso = await pedir(actual.inc, [c.lat, c.lng], +(el.querySelector("[name=rad]")?.value || 3));
            actual.r = {...(actual.r || {}), estado:"pendiente", pedido:new Date().toISOString(), mensaje:null}; panel(); vigilar(); }
          catch (err) { setMsg("No se pudo pedir: " + err.message, true); b.disabled = false; }
        }
      });
    }
    const r = actual.r, R = r?.resultado, puede = IncStore.remote && IncStore.user();
    const H = R?.horas?.[idx];
    const est = !r ? "Aún no se ha calculado para este plan."
      : r.estado === "pendiente" ? `⏳ En cola desde las ${new Date(r.pedido).toLocaleTimeString("es-CO", {hour:"2-digit", minute:"2-digit"})}. Tarda 3 a 10 minutos${actual.aviso ? ` (${actual.aviso})` : ""}.`
      : r.estado === "corriendo" ? "⚙️ TRIGRS está calculando…"
      : r.estado === "error" ? `⚠️ El último cálculo falló: ${r.mensaje || ""}`
      : r.estado === "cancelado" ? `✕ Cálculo cancelado.${R ? " Se ve el resultado anterior." : ""}` : "";
    ctl.getContainer().classList.toggle("min", mini && !!R);
    const capasHtml = `<div class="vtcapas">${CAPAS.map(c => `<label${!R ? ' class="off"' : ""}><input type="checkbox" name="${c.k}"${ver[c.k] ? " checked" : ""}${!R ? " disabled" : ""}> ${c.n}</label>`).join("")}
      <label title="Transparencia de los colores">◐ Transparencia <input type="range" name="op" min="0.15" max="0.95" step="0.05" value="${opac}"></label></div>`;
    const leg = (t, arr) => `<div class="vtleg"><b>${t}</b> ${arr.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join("")}</div>`;
    ctl.getContainer().innerHTML = `
      <div class="vthd"><b>⛰️ Deslizamientos por lluvia</b><span>${R ? `<button type="button" class="vtx" data-tr="min" aria-label="${mini ? "Mostrar más" : "Mostrar menos"}">${mini ? "▴" : "▾"}</button> ` : ""}<button type="button" class="vtx" data-tr="x" aria-label="Cerrar">✕</button></span></div>
      <div class="sub">${esc(actual.inc.titulo || "")}</div>
      ${est ? `<div class="vtest">${esc(est)}</div>` : ""}
      ${R ? `
        <label class="vth">Momento: <b>${esc(momento(H.h))} · ${esc(horaTxt(H.t))}</b><input type="range" name="h" min="0" max="${R.horas.length - 1}" value="${idx}" step="1"></label>
        <div class="vtclima">FS &lt; 1 en <b>${String(H.pct_inestable).replace(".", ",")} %</b> de las laderas (≥ 5°) · probabilidad ≥ 40 % en <b>${String(H.pct_prob).replace(".", ",")} %</b><br>
          Lluvia: ${String(R.lluvia72_antes).replace(".", ",")} mm en las 72 h anteriores · ${String(R.lluvia72_despues).replace(".", ",")} mm pronosticados en las 72 h siguientes · humedad del suelo al inicio ${Math.round(R.humedad * 100)} % de su máximo de 92 días</div>
        ${lluviaSvg(R)}
        ${capasHtml}
        ${ver.fs ? leg("Factor de seguridad", FS.slice(1).map(([n, c]) => [n, c])) : ""}
        ${ver.prob ? leg("Probabilidad de falla", PROB.slice(1)) : ""}
        ${ver.pend ? leg("Pendiente", PEND.map(([m, c], i) => [`${i ? PEND[i - 1][0] : 0}${m === Infinity ? "+" : "–" + m}°`, c])) : ""}
        ${ver.prof ? leg("Suelo", PROF.map(([m, c], i) => [`${i ? String(PROF[i - 1][0]).replace(".", ",") : "0,6"}${m === Infinity ? "+" : "–" + String(m).replace(".", ",")} m`, c])) : ""}
        ${ver.zona ? leg("Suelo y cobertura", R.zonas.map((z, i) => [z.n, ZONA_C[i % ZONA_C.length]])) : ""}
        <div class="sub vtfuente">Toque el área para ver un punto. <b>Orientativo:</b> el suelo (cohesión, fricción, permeabilidad, profundidad) no está medido en campo y TRIGRS solo calcula deslizamientos superficiales; no reemplaza la evaluación geotécnica ni las alertas oficiales.</div>
        <details class="sub vtfuente"><summary>Cómo se calcula y fuentes</summary>FS = resistencia del suelo ÷ fuerza que lo empuja ladera abajo; con FS &lt; 1 la ladera puede fallar. La lluvia que se infiltra aumenta la presión del agua en el suelo y reduce el FS.
          La probabilidad es la fracción de ${R.corridas} corridas, con valores de resistencia del suelo variados al azar, en que FS &lt; 1.<br>
          Calculado ${new Date(R.calculado).toLocaleString("es-CO", {day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"})} en ${R.segundos} s · ${esc(R.modelo)} · DEM ${esc(R.dem)} · suelo ${esc(R.suelo)} · ${esc(R.cobertura)} · ${esc(R.clima)}</details>` : capasHtml}
      ${puede ? `<div class="sub">Se calcula para el <b>centro del mapa</b>: ubique la zona en el centro antes de pulsar.</div>
        <div class="vtbtns">${r && ["pendiente", "corriendo"].includes(r.estado)
          ? `<button type="button" class="btn sm" data-tr="cancel">✕ Cancelar</button><button type="button" class="btn sm red redbtn" data-tr="calc" title="Cancela el cálculo en curso y calcula para el centro del mapa">Calcular aquí</button>`
          : `<button type="button" class="btn sm red redbtn" data-tr="calc">${R ? "↻ Volver a calcular" : "Calcular ahora"}</button>`}
        <label class="sub">Área <select name="rad">${[1, 2, 3, 5].map(k => `<option value="${k}"${(r?.radio_km || 3) == k ? " selected" : ""}>${2 * k}×${2 * k} km</option>`).join("")}</select></label></div>
        ${r && r.estado === "listo" ? `<div class="sub">Durante las 24 h siguientes a la solicitud se recalcula automáticamente cada 6 h con el pronóstico nuevo.</div>` : ""}`
        : !R ? `<div class="sub">Inicie sesión (equipo) para solicitar el cálculo.</div>` : ""}
      <div class="vtmsg sub" role="status"></div>`;
  }

  return {init, abrir, cerrar, abierto:() => !!actual};
})();
