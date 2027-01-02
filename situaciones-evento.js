// Situaciones asociadas a una emergencia: árboles caídos, vías obstruidas, cortes de energía… que resultan del mismo evento, cada una con
// su lugar, su estado y, si se conoce, su punto en el mapa. Las usan la tarjeta del tablero (index.html) y la página del evento (incidente.html).
// Se guardan en datos.situaciones del evento (incstore.js: INC_SITUACIONES, IncUtil.situaciones, IncStore.cambiarSituaciones); no necesita SQL.
//   SitEvento.linea(inc) resumen corto · html(inc, {editar}) lista completa · capa(inc, {pane, pie}) marcadores de Leaflet
//   SitEvento.conectar({evento, listo}) formulario y botones: evento(id) entrega el evento abierto; listo(id) redibuja después de guardar
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const SitEvento = (() => {
  const esc = IncUtil.esc, tipo = s => INC_SITUACIONES[s.tipo] || INC_SITUACIONES.otro, estado = s => INC_SIT_ESTADOS[s.estado] || INC_SIT_ESTADOS.pendiente;
  document.head.append(Object.assign(document.createElement("style"), {textContent:`
.sitbox{border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--fg);min-width:0}
.sitbox>summary{cursor:pointer;font-weight:600;font-size:13px;padding:8px 10px}
.sitbox ul{list-style:none;margin:0;padding:0 10px}
.sitbox li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 8px;padding:8px 0;border-top:1px solid var(--line);font-size:13px;line-height:1.4}
.sitbox li>i{font-style:normal;font-size:20px;line-height:1.1}
.sitbox li.ok{opacity:.72}
.sitbox .sc{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
.sitbox .sx{white-space:pre-wrap;overflow-wrap:anywhere}
.sitbox .sm1{font-size:12px;color:var(--muted)}
.sitest{font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;color:#fff;white-space:nowrap}
.sitacc{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.sitacc button{font:inherit;font-size:12px;min-height:32px;padding:3px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--fg);cursor:pointer}
.sitpie{padding:8px 10px;border-top:1px solid var(--line)}
.sitlin{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:12.5px;line-height:1.35}
.sitpin{background:#fff;border:2px solid var(--se,#c8102e);border-radius:50%;display:grid;place-items:center;font-size:15px;line-height:1;box-shadow:0 1px 4px #0006}
#sitdlg{width:min(560px,calc(100vw - 20px));max-height:calc(100dvh - 20px);overflow:auto;box-sizing:border-box;border:1px solid var(--line);border-top:4px solid #c8102e;border-radius:12px;padding:14px;background:var(--panel);color:var(--fg);font:15px/1.45 var(--sans,system-ui,sans-serif)}
#sitdlg::backdrop{background:#0008}
#sitdlg form{display:grid;gap:10px}
#sitdlg .cab{display:flex;gap:10px;justify-content:space-between;align-items:flex-start}
#sitdlg h3{margin:0;font-size:17px;line-height:1.25}
#sitdlg label{display:grid;gap:4px;font-size:13px;font-weight:500}
#sitdlg .dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px}
#sitdlg :is(input,select,textarea){font:inherit;font-size:16px;width:100%;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}
#sitdlg .nota{font-size:12px;color:var(--muted)}
#sitdlg .mal{color:#c8102e;font-weight:600}
#sitdlg .bot{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#sitdlg summary{cursor:pointer;font-weight:600;font-size:13px}
#sitmapa{height:min(260px,38dvh);border-radius:8px;margin:8px 0;isolation:isolate}
@media print{.sitacc,.sitpie{display:none!important}.sitbox li{break-inside:avoid}.sitest,.sitbox li>i{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`}));

  const chip = s => `<span class="sitest" style="background:${estado(s)[1]}">${estado(s)[0]}</span>`;
  // "🌳 Árbol caído (2) · 🚧 Vía obstruida": tipos de situación, los más numerosos primero
  function linea(inc){
    const g = new Map(); for (const s of IncUtil.situaciones(inc)) g.set(tipo(s), (g.get(tipo(s)) || 0) + 1);
    return g.size ? `<div class="sitlin" aria-label="Situaciones asociadas">${[...g].sort((a, b) => b[1] - a[1]).map(([[n, e], c]) => `<span>${e} ${esc(n)}${c > 1 ? ` <b>(${c})</b>` : ""}</span>`).join("")}</div>` : "";
  }
  const cerradas = new Set();   // listas que la persona contrajo: siguen así cuando la página se redibuja
  document.addEventListener("toggle", e => { const d = e.target; if (d.classList?.contains("sitbox")) d.open ? cerradas.delete(d.dataset.sitbox) : cerradas.add(d.dataset.sitbox); }, true);
  function html(inc, {editar = false} = {}){
    const l = IncUtil.situaciones(inc), pend = l.filter(s => s.estado !== "resuelta").length; if (!l.length && !editar) return "";
    const id = esc(inc.id);
    return `<details class="sitbox" data-sitbox="${id}"${cerradas.has(inc.id) ? "" : " open"}><summary>Situaciones asociadas${l.length ? ` (${l.length})` : ""}${l.length ? ` <span class="sm1">· ${pend ? `${pend} sin resolver` : "todas atendidas"}</span>` : ""}</summary>
      ${l.length ? `<ul>${l.map(s => `<li class="${s.estado === "resuelta" ? "ok" : ""}"><i aria-hidden="true">${tipo(s)[1]}</i><div><div class="sc"><b>${esc(tipo(s)[0])}</b>${chip(s)}</div>
        ${s.lugar ? `<div>📍 ${esc(s.lugar)}</div>` : ""}${s.detalle ? `<div class="sx">${IncUtil.conEnlaces(s.detalle)}</div>` : ""}
        <div class="sm1">Registrada ${esc(IncUtil.hora(s.creado))}${s.registra ? " · " + esc(s.registra) : ""}${s.cambio ? ` · ${esc(estado(s)[0])} desde ${esc(IncUtil.hora(s.cambio))}` : ""}</div>
        ${editar ? `<div class="sitacc">${s.estado !== "resuelta" ? `<button type="button" data-sitok="${esc(s.id)}" data-ev="${id}">✓ Marcar como atendida</button>` : ""}<button type="button" data-sited="${esc(s.id)}" data-ev="${id}">Editar</button></div>` : ""}</div></li>`).join("")}</ul>` : ""}
      ${editar ? `<div class="sitpie">${l.length ? "" : `<div class="sm1" style="margin-bottom:6px">Registre aquí cada situación que resulte de esta emergencia: árbol caído, vía obstruida, corte de energía…</div>`}<button type="button" class="btn" data-sitnueva="${id}">＋ Agregar situación</button> <span class="sm1" role="status" data-sitmsg="${id}"></span></div>` : ""}</details>`;
  }
  const icono = s => L.divIcon({className:"", iconSize:[28, 28], iconAnchor:[14, 14], popupAnchor:[0, -14], html:`<div class="sitpin" style="--se:${estado(s)[1]};width:28px;height:28px;box-sizing:border-box">${tipo(s)[1]}</div>`});
  function capa(inc, {pane, pie = ""} = {}){
    return L.layerGroup(IncUtil.situaciones(inc).filter(s => s.punto).map(s => L.marker(s.punto, {icon:icono(s), title:tipo(s)[0], ...(pane ? {pane} : {})})
      .bindPopup(`<div class="incpop"><b>${tipo(s)[1]} ${esc(tipo(s)[0])}</b> ${chip(s)}${s.lugar ? `<div>📍 ${esc(s.lugar)}</div>` : ""}${s.detalle ? `<div style="white-space:pre-wrap">${esc(s.detalle)}</div>` : ""}<div class="sub">Situación de: ${esc(inc.titulo)}</div>${pie}</div>`, {maxWidth:Math.min(280, innerWidth - 90)})));
  }

  // ---- formulario (diálogo), fuera de las tarjetas para que al redibujarse no se pierda lo escrito
  let con = {evento:() => null, listo:() => {}}, dlg = null, mapa = null;
  function cerrarMapa(){ mapa?.remove(); mapa = null; }
  function abrir(inc, sitId){
    const s = sitId ? IncUtil.situaciones(inc).find(x => x.id === sitId) : null; if (sitId && !s) return;
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "sitdlg"; dlg.setAttribute("aria-labelledby", "sitt"); document.body.append(dlg); dlg.addEventListener("close", cerrarMapa); }
    cerrarMapa();
    const op = (o, v) => Object.entries(o).map(([k, [n, e]]) => `<option value="${k}"${k === v ? " selected" : ""}>${o === INC_SITUACIONES ? e + " " : ""}${esc(n)}</option>`).join("");
    dlg.innerHTML = `<form novalidate><div class="cab"><div><h3 id="sitt">${s ? "Editar situación" : "Agregar situación"}</h3><div class="nota">${esc(inc.titulo)}</div></div><button type="button" class="btn" data-x aria-label="Cerrar">✕ Cerrar</button></div>
      <div class="dos"><label><span>Situación</span><select name="tipo"><option value="">Elija…</option>${op(INC_SITUACIONES, s?.tipo)}</select></label>
      <label><span>Estado</span><select name="estado">${op(INC_SIT_ESTADOS, s?.estado || "pendiente")}</select></label></div>
      <label><span>Lugar</span><input name="lugar" maxlength="160" autocomplete="off" placeholder="Ej.: Vía Ibagué – Rovira, km 4"></label>
      <label><span>Descripción</span><textarea name="detalle" rows="3" maxlength="1000" placeholder="Ej.: Árbol de gran tamaño sobre la vía; paso por un solo carril."></textarea></label>
      <details data-m${s?.punto ? " open" : ""}><summary>📍 Ubicación en el mapa (opcional)</summary><div id="sitmapa"></div>
        <div class="bot"><button type="button" class="btn" data-gps>Mi ubicación</button><button type="button" class="btn" data-sin>Quitar punto</button><span class="nota" data-pt></span></div></details>
      <div class="nota">${inc.practica ? "Evento de práctica: solo lo ve el equipo." : "Esta información aparece en la vista pública del evento. No escriba nombres ni datos personales."}</div>
      <div class="bot"><button type="submit" class="btn red redbtn">${s ? "Guardar cambios" : "Agregar"}</button>${s ? `<button type="button" class="btn" data-del>Eliminar situación</button>` : ""}<span data-msg role="status" class="nota"></span></div></form>`;
    const f = dlg.querySelector("form"), $ = q => f.querySelector(q), msg = (t, mal) => { const m = $("[data-msg]"); m.textContent = t; m.className = mal ? "nota mal" : "nota"; };
    f.lugar.value = s?.lugar || ""; f.detalle.value = s?.detalle || "";
    let punto = s?.punto || null, marca = null;
    const poner = (ll, ver) => { punto = ll; marca?.remove(); marca = null;
      if (ll && mapa) { marca = L.marker(ll, {icon:icono({tipo:f.tipo.value, estado:f.estado.value})}).addTo(mapa); if (ver) mapa.setView(ll, Math.max(mapa.getZoom(), 15)); }
      $("[data-pt]").textContent = ll ? `${ll[0].toFixed(5)}, ${ll[1].toFixed(5)}` : "Toque el mapa para marcar el punto."; };
    const iniciar = () => { if (mapa || !$("[data-m]").open || typeof L === "undefined") return;
      const c = punto || (Array.isArray(inc.punto) ? inc.punto : null);
      mapa = L.map($("#sitmapa"), {zoomSnap:.5}).setView(c || [4.05, -75.25], c ? 14 : 8);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(mapa);
      if (!c && inc.geo) try { mapa.fitBounds(L.geoJSON(inc.geo).getBounds(), {maxZoom:15}); } catch {}
      mapa.on("click", e => poner([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)])); poner(punto); };
    $("[data-m]").addEventListener("toggle", iniciar);
    for (const k of ["tipo", "estado"]) f[k].addEventListener("change", () => mapa && poner(punto));
    $("[data-sin]").onclick = () => poner(null);
    $("[data-gps]").onclick = () => { if (!navigator.geolocation) return msg("Este navegador no permite obtener la ubicación.", true);
      msg("Obteniendo la ubicación…"); navigator.geolocation.getCurrentPosition(p => { if (!f.isConnected) return; msg(""); poner([+p.coords.latitude.toFixed(6), +p.coords.longitude.toFixed(6)], true); },
        e => msg("No se pudo obtener la ubicación: " + e.message, true), {enableHighAccuracy:true, timeout:15000}); };
    $("[data-x]").onclick = () => dlg.close();
    let ocupado = false;
    const guardar = async cambio => { if (ocupado) return; ocupado = true; msg("Guardando…");
      const bs = f.querySelectorAll("button"); bs.forEach(b => b.disabled = true);
      try { await IncStore.cambiarSituaciones(inc.id, cambio); if (f.isConnected) dlg.close(); con.listo(inc.id); }
      catch (e) { bs.forEach(b => b.disabled = false); msg("No se pudo guardar: " + e.message + " Lo escrito sigue aquí.", true); }
      ocupado = false; };
    f.onsubmit = e => { e.preventDefault();
      if (!f.tipo.value) { msg("Elija el tipo de situación.", true); return f.tipo.focus(); }
      if (f.tipo.value === "otro" && !f.detalle.value.trim()) { msg("Describa la situación.", true); return f.detalle.focus(); }
      const d = {tipo:f.tipo.value, estado:f.estado.value, lugar:f.lugar.value.trim(), detalle:f.detalle.value.trim(), punto}, ahora = new Date().toISOString(), id = s?.id || IncUtil.uid();
      guardar(l => { const i = l.findIndex(x => x.id === id), a = l[i];
        if (!a) return [...l, {id, creado:s?.creado || ahora, registra:s?.registra || autor(), ...d}];
        return l.map((x, k) => k === i ? {...a, ...d, ...(a.estado !== d.estado ? {cambio:ahora} : {})} : x); }); };
    const del = $("[data-del]"); let listo = false;
    if (del) del.onclick = () => { if (!listo) { listo = true; del.textContent = "Toque otra vez para eliminar"; setTimeout(() => { listo = false; del.textContent = "Eliminar situación"; }, 4000); return; }
      guardar(l => l.filter(x => x.id !== s.id)); };
    dlg.showModal(); iniciar(); poner(punto);
  }
  const autor = () => IncUtil.autor(IncStore.handle() || IncStore.user()) || null;
  document.addEventListener("click", async e => {
    const b = e.target.closest?.("[data-sitnueva],[data-sited],[data-sitok]"); if (!b) return;
    const inc = con.evento(b.dataset.sitnueva || b.dataset.ev); if (!inc) return;
    if (!b.dataset.sitok) return abrir(inc, b.dataset.sited);
    b.disabled = true; b.textContent = "Guardando…"; const ahora = new Date().toISOString();
    try { await IncStore.cambiarSituaciones(inc.id, l => l.map(s => s.id === b.dataset.sitok ? {...s, estado:"resuelta", cambio:ahora} : s)); con.listo(inc.id); }
    catch (er) { b.disabled = false; b.textContent = "✓ Marcar como atendida"; const m = b.closest(".sitbox").querySelector("[data-sitmsg]"); if (m) m.textContent = "No se pudo guardar: " + er.message; }
  });
  return {linea, html, capa, abrir, conectar:o => { con = {...con, ...o}; }};
})();
