// 📍 Reportes de voluntarios en el tablero (Jack 2026-12-27): lo que se envía desde reportar.html, durante su vigencia (6 horas).
//  · Capa "Reportes de voluntarios" y panel con la lista; el interruptor del panel y la casilla de Capas son el mismo, y se recuerda.
//  · La base de datos decide qué ve cada quien (reportes_ver, supabase/reportar.sql). Son públicos, con nombre y foto (Jack 2026-12-27).
//  · Con sesión: 🗄️ Archivo con los vencidos. Un administrador puede archivar uno antes de tiempo; solo el administrador principal (🔑 Permisos) puede eliminarlo del todo.
// Mientras no se ejecute supabase/reportar.sql no aparece nada (ni el botón Reportar).
"use strict";
window.initReportes = (map, ctrl, {municipio}) => {
  const sb = typeof IncStore !== "undefined" && IncStore.client, pane = document.getElementById("reportes"); if (!sb || !pane) return;
  const esc = IncUtil.esc, OFF = "satTolima.reportesOff", CADA = 30e3, NOMBRE = "Reportes de voluntarios";
  const layer = L.layerGroup(), $ = q => pane.querySelector(q);
  let filas = [], marcas = {}, urls = {}, admin = false, jack = false, activo = false, abierto = null;
  const apagada = () => { try { return localStorage.getItem(OFF) === "1"; } catch { return false; } };
  map.createPane("rep").style.zIndex = 620;   // over the stations (600), below live positions (640)

  const css = document.createElement("style");
  css.textContent = `.repmk{width:34px;height:34px;border-radius:10px 10px 10px 2px;background:#fff;border:2.5px solid var(--c);box-shadow:0 2px 6px #0006;display:grid;place-items:center;font-size:19px;line-height:1}
.repmk.grave{border-color:#c8102e;box-shadow:0 0 0 3px #c8102e55,0 2px 6px #0006}
#reportes .replist{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.repf{display:grid;grid-template-columns:auto 1fr auto;gap:2px 10px;align-items:start;text-align:left;font:inherit;color:inherit;background:var(--bg,#f4f6f5);border:1px solid var(--line);border-radius:8px;padding:9px 11px;cursor:pointer;width:100%}
.repf:hover{border-color:var(--c)}.repf>i{font-style:normal;font-size:24px;line-height:1.1}.repf b{font-weight:600}.repf .sub{font-size:13px}.repf img{width:52px;height:52px;object-fit:cover;border-radius:6px}
.repf.grave b::after{content:"urgente";margin-left:7px;font-size:12px;font-weight:600;color:#fff;background:#c8102e;border-radius:5px;padding:1px 6px}
.repsw{display:inline-flex;gap:7px;align-items:center;font-size:14px;cursor:pointer;min-height:34px}.repsw input{width:18px;height:18px;accent-color:#0b2a5b;margin:0}
.reppop{min-width:190px;max-width:250px;font-size:13.5px;line-height:1.4}.reppop b{font-size:15px}.reppop img{display:block;width:100%;height:150px;object-fit:cover;border-radius:6px;margin:6px 0}@media (max-width:600px){.reppop img{height:100px}}.reppop button{margin-top:6px}
#reparch{border:0;border-radius:12px;padding:0;width:min(720px,calc(100vw - 24px));max-height:85dvh;background:var(--panel,#fff);color:var(--fg)}#reparch::backdrop{background:#0b1f3a99}
#reparch .cab{position:sticky;top:0;background:inherit;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}#reparch h2{margin:0;font-size:18px}#reparch .cu{padding:12px 16px;display:grid;gap:8px}`;
  document.head.append(css);

  const lugar = r => municipio(r.lon, r.lat) || "Fuera del Tolima";
  async function firmar(rs){   // private photos: signed links, reused for 5 hours
    const need = rs.map(r => r.foto).filter(f => f && !(urls[f]?.hasta > Date.now())); if (!need.length) return;
    try { const {data} = await sb.storage.from("reportes").createSignedUrls(need, 6 * 3600);
      for (const x of data || []) if (x.signedUrl) urls[x.path] = {u:x.signedUrl, hasta:Date.now() + 5 * 3600e3}; } catch {} }
  const urlDe = r => r.foto && urls[r.foto]?.u;

  function popHtml(r){ const t = ReporteUtil.tipo(r.tipo), u = urlDe(r), tx = ReporteUtil.textos(r), vig = new Date(r.vence) > Date.now() && !r.retirado;
    return `<div class="reppop"><b>${t.e} ${esc(t.n)}</b>${tx.length ? `<div>${esc(tx.join(" · "))}</div>` : ""}${r.nota && !(typeof SinLogos !== "undefined" && SinLogos.on && SinLogos.NOMBRA.test(r.nota)) ? `<div>«${esc(r.nota)}»</div>` : ""}`
      + (u ? `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Foto del reporte"></a>` : "")
      + `<div>${r.nombre ? `Reportó <b style="font-size:inherit">${esc(r.nombre)}</b>` : (typeof SinLogos !== "undefined" && SinLogos.on ? "Reportó un voluntario" : "Reportó un voluntario de la Cruz Roja")}</div>`
      + `<div class="sub">${esc(lugar(r))} · ${IncUtil.dma(r.creado)}${vig ? "" : " · archivado"}</div>`
      + (admin && vig ? `<button type="button" class="btn" data-reparch="${esc(r.id)}">Archivar</button> ` : "") + (jack ? `<button type="button" class="btn" data-repdel="${esc(r.id)}">Eliminar</button>` : "") + `</div>`; }
  const icono = r => { const t = ReporteUtil.tipo(r.tipo), v = Math.max(.6, 1 - (Date.now() - new Date(r.creado)) / 864e5 * 1.6);   // older = paler
    return L.divIcon({className:"", iconSize:[34, 34], iconAnchor:[3, 34], popupAnchor:[14, -32], html:`<div class="repmk${ReporteUtil.grave(r) ? " grave" : ""}" style="--c:${t.c};opacity:${v}">${t.e}</div>`}); };
  const fila = r => { const t = ReporteUtil.tipo(r.tipo), u = urlDe(r);
    return `<button type="button" class="repf${ReporteUtil.grave(r) ? " grave" : ""}" style="--c:${t.c}" data-rep="${esc(r.id)}"><i aria-hidden="true">${t.e}</i><span><b>${esc(t.n)}</b><br>${esc(ReporteUtil.textos(r).join(" · ") || r.nota || "")}`
      + `<br><span class="sub">${esc(lugar(r))} · ${IncUtil.ago(r.creado)}${r.nombre ? " · " + esc(r.nombre) : ""}</span></span>${u ? `<img src="${esc(u)}" alt="Foto" loading="lazy">` : ""}</button>`; };

  function pintar(){
    const equipo = !!IncStore.user(); pane.hidden = !activo || !filas.length && !equipo;
    $("#repcount").textContent = filas.length ? `(${filas.length})` : ""; $("#reparchbtn").hidden = !equipo;
    $(".replist").innerHTML = filas.length ? filas.map(fila).join("") : `<p class="sub" style="margin:0">No hay reportes en este momento.</p>`;
    // markers are updated in place, so an open popup stays open
    const ids = new Set(filas.map(r => r.id));
    for (const id in marcas) if (!ids.has(id)) { layer.removeLayer(marcas[id]); delete marcas[id]; }
    for (const r of filas) { const m = marcas[r.id] ??= L.marker([r.lat, r.lon], {pane:"rep", icon:icono(r), title:ReporteUtil.tipo(r.tipo).n}).bindPopup("", {maxWidth:270}).addTo(layer);
      m.setIcon(icono(r)); const h = popHtml(r); if (m._rep !== h) { m._rep = h; m.setPopupContent(h); } }
  }
  function verEnMapa(r){
    window.TableroUI?.ir("map"); map.setView([r.lat, r.lon], Math.max(map.getZoom(), 14));
    if (marcas[r.id]) { if (!map.hasLayer(layer)) layer.addTo(map); marcas[r.id].openPopup(); }
    else { abierto?.remove(); abierto = L.marker([r.lat, r.lon], {pane:"rep", icon:icono(r)}).addTo(map).bindPopup(popHtml(r), {maxWidth:270}).openPopup(); abierto.on("popupclose", () => { abierto?.remove(); abierto = null; }); }
  }
  let turno = 0;
  async function cargar(){
    const n = ++turno; let data, error;
    try { ({data, error} = await sb.rpc("reportes_ver")); } catch (e) { error = e; }
    if (n !== turno) return;
    if (error) { if (!activo) return; filas = filas.filter(r => new Date(r.vence) > Date.now()); return pintar(); }   // no network: keep what was there until it expires
    if (!activo) { activo = true; document.getElementById("repbtn").hidden = false; ctrl.addOverlay(layer, NOMBRE); if (!apagada()) layer.addTo(map); }
    if (data.some(r => r.foto)) await firmar(data);
    if (n !== turno) return;
    // a photo may still be on its way up when the report arrives: it is asked for again in the next round
    filas = data; [admin, jack] = await Promise.all([IncStore.esAdmin().catch(() => false), IncStore.esJack().catch(() => false)]); if (n === turno) pintar();
  }

  const sw = $("#repsw"); sw.checked = !apagada();
  sw.onchange = () => sw.checked ? layer.addTo(map) : layer.remove();
  const recordar = off => { sw.checked = !off; try { off ? localStorage.setItem(OFF, "1") : localStorage.removeItem(OFF); } catch {} };
  layer.on("add", () => recordar(false)); layer.on("remove", () => recordar(true));
  $(".replist").onclick = e => { const b = e.target.closest("[data-rep]"), r = b && filas.find(x => x.id === b.dataset.rep); if (r) verEnMapa(r); };
  map.getContainer().addEventListener("click", async e => { const b = e.target.closest("[data-reparch]"); if (!b) return;
    if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "¿Seguro? Toque otra vez"; return; }
    b.disabled = true; const {error} = await sb.rpc("reportes_archivar", {p_id:b.dataset.reparch}); if (error) { b.disabled = false; b.textContent = "No se pudo: " + error.message; } else cargar(); });
  // Eliminar: first the photo, then the report, so no photo is left behind without its report
  map.getContainer().addEventListener("click", async e => { const b = e.target.closest("[data-repdel]"); if (!b) return;
    if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "¿Eliminar para siempre? Toque otra vez"; return; }
    const id = b.dataset.repdel, r = filas.find(x => x.id === id) || arch.find(x => x.id === id); b.disabled = true;
    try { if (r?.foto) { const {error} = await sb.storage.from("reportes").remove([r.foto]); if (error) throw error; }
      const {error} = await sb.rpc("reportes_eliminar", {p_id:id}); if (error) throw error; abierto?.remove(); cargar(); }
    catch (err) { b.disabled = false; b.textContent = err.code === "PGRST202" ? "Falta ejecutar reportar.sql" : "No se pudo: " + err.message; } });

  // ---------- 🗄️ archivo (equipo) ----------
  const dlg = document.createElement("dialog"); dlg.id = "reparch"; dlg.setAttribute("aria-labelledby", "reparcht");
  dlg.innerHTML = `<div class="cab"><h2 id="reparcht">Archivo de reportes</h2><button type="button" class="btn" data-x>Cerrar</button></div><div class="cu"></div>`; document.body.append(dlg);
  let arch = [];
  async function mas(){ const cu = dlg.querySelector(".cu"); cu.querySelector("[data-mas]")?.remove(); const p = document.createElement("p"); p.className = "sub"; p.textContent = "Cargando…"; cu.append(p);
    const {data, error} = await sb.rpc("reportes_ver", {p_archivo:true, p_antes:arch.at(-1)?.creado || null});
    if (error) { p.textContent = "No se pudo cargar: " + error.message; return; }
    await firmar(data); arch.push(...data); p.remove();
    cu.insertAdjacentHTML("beforeend", data.map(r => fila(r).replace(IncUtil.ago(r.creado), IncUtil.dma(r.creado) + (r.retirado ? ` · quitado (${esc(r.retirado_por || "")})` : ""))).join("")
      + (data.length === 100 ? `<button type="button" class="btn" data-mas>Ver más</button>` : "") || `<p class="sub">Todavía no hay reportes archivados.</p>`); }
  $("#reparchbtn").onclick = () => { arch = []; dlg.querySelector(".cu").innerHTML = ""; dlg.showModal(); mas(); };
  dlg.onclick = e => { if (e.target === dlg || e.target.closest("[data-x]")) return dlg.close(); if (e.target.closest("[data-mas]")) return mas();
    const b = e.target.closest("[data-rep]"), r = b && arch.find(x => x.id === b.dataset.rep); if (r) { dlg.close(); verEnMapa(r); } };

  IncStore.ready().then(cargar, cargar);
  IncStore.onAuth(() => { filas = []; pintar(); cargar(); });   // signing out must not leave names on the screen
  setInterval(() => { if (document.visibilityState === "visible") cargar(); }, CADA);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") cargar(); });
};
