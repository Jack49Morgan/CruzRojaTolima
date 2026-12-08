// Focos de calor: NASA FIRMS (VIIRS, MODIS) + GOES-19 (geoestacionario), with a time control.
// Data: focos.json, built every 10 minutes by .github/workflows/focos-firms.yml (tools/firms_focos.py) on the branch focos-datos.
// Row: [lat, lon, t (minutes since 1970 UTC), sat, conf, frp (MW) | null, dn ("D"/"N"/"")]
// Used by index.html (Clima actual > Focos de calor) and operativo.html (Planificación de operativo, Capas).
(function(){
  "use strict";
  const URL = "https://raw.githubusercontent.com/jack49morgan/cruzrojatolima/focos-datos/focos.json";
  const SAT = {
    N20:{n:"VIIRS · NOAA-20", s:"VIIRS", res:"375 m"}, N21:{n:"VIIRS · NOAA-21", s:"VIIRS", res:"375 m"}, SNPP:{n:"VIIRS · Suomi NPP", s:"VIIRS", res:"375 m"},
    "MODIS-A":{n:"MODIS · Aqua", s:"MODIS", res:"1 km"}, "MODIS-T":{n:"MODIS · Terra", s:"MODIS", res:"1 km"},
    G19:{n:"GOES-19 (GOES Este) · ABI", s:"GOES", res:"2 km"}};
  const FAM = [["VIIRS", "VIIRS (375 m)"], ["MODIS", "MODIS (1 km)"], ["GOES", "GOES-19 geoestacionario (2 km, cada 10 min)"]];
  const GOES_CONF = {10:"alta (fuego bien caracterizado)", 11:"alta (píxel saturado)", 12:"media (con nubes)", 13:"alta probabilidad", 14:"probabilidad media"};
  const WIN = [[3, "3 h"], [6, "6 h"], [12, "12 h"], [24, "24 h"], [48, "48 h"], [168, "7 días"]];
  const AGE = [[1, "#7a0010", "última hora"], [6, "#e3001b", "1 a 6 h"], [24, "#ff7a00", "6 a 24 h"], [1e9, "#f2c200", "más de 24 h"]];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const p2 = n => String(n).padStart(2, "0");
  // Colombia is UTC-5 all year
  const bog = ms => { const d = new Date(ms - 5 * 36e5); return {d:p2(d.getUTCDate()), m:p2(d.getUTCMonth() + 1), y:d.getUTCFullYear(), h:p2(d.getUTCHours()), mi:p2(d.getUTCMinutes())}; };
  const fmt = ms => { const b = bog(ms); return `${b.d}/${b.m}/${b.y} ${b.h}:${b.mi}`; };
  const fmtS = ms => { const b = bog(ms); return `${b.d}/${b.m} ${b.h}:${b.mi}`; };
  const ago = h => h < 1 ? `hace ${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `hace ${Math.round(h)} h` : `hace ${Math.round(h / 24)} días`;
  const confTxt = r => r[3] === "G19" ? (GOES_CONF[r[4] >= 30 ? r[4] - 20 : r[4]] || String(r[4])) + (r[4] >= 30 ? " · confirmado en imágenes anteriores" : "")
    : typeof r[4] === "number" ? `${r[4]} %` : ({l:"baja", n:"nominal", h:"alta"}[r[4]] || r[4]);
  const frpTxt = f => f == null ? "sin dato" : `${String(f).replace(".", ",")} MW`;
  const fam = s => SAT[s]?.s || s;

  const CSS = `.firms{flex-basis:100%;display:flex;flex-direction:column;gap:4px;font-size:12px}.firms .frow{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.firms .fbtn{border:1px solid #c9ced6;background:#fff;color:#222;border-radius:999px;padding:2px 9px;font:inherit;font-size:12px;cursor:pointer}
.firms .fbtn[aria-pressed=true]{background:#c8102e;color:#fff;border-color:#c8102e}.firms .frange{flex:1;min-width:140px;accent-color:#c8102e}
.firms .fwhen{font-weight:600}.firms .fchk{display:inline-flex;gap:3px;align-items:center}.firms .sub{opacity:.75}
.firms .fkey i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-left:4px}.firms .fsq{display:inline-block;width:8px;height:8px;border:2px dashed #e3001b;vertical-align:middle}
.fcnt span{display:inline-block;min-width:20px;padding:0 5px;border-radius:10px;color:#fff;font:700 13px/20px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 3px rgba(0,0,0,.4);text-shadow:0 0 2px rgba(0,0,0,.6)}
.fdet{border-collapse:collapse;font-size:11px;width:100%}.fdet th,.fdet td{border-bottom:1px solid #ddd;padding:1px 4px;text-align:left;white-space:nowrap;vertical-align:top}.fdet td:last-child{white-space:normal}
.firms .fx{margin-left:auto;border:0;background:none;font-size:18px;line-height:1;cursor:pointer;color:inherit}
.firmsctl{background:#fff;color:#222;padding:8px 10px;max-width:min(440px,calc(100vw - 30px));max-height:45vh;overflow:auto;box-shadow:0 1px 6px rgba(0,0,0,.3)}
.firmsctl.fmin .fbody{display:none}
@media (prefers-color-scheme:dark){.legend .firms .fbtn{background:#1f2630;color:#e8eaed;border-color:#3a4350}}`;
  if (!document.getElementById("firms-css")) { const st = document.createElement("style"); st.id = "firms-css"; st.textContent = CSS; document.head.appendChild(st); }
  let cache = null, cacheAt = 0;
  async function load(force){
    if (cache && !force && Date.now() - cacheAt < 5 * 6e4) return cache;
    const r = await fetch(URL + "?t=" + Math.floor(Date.now() / 3e5), {cache:"no-store"});
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    j.f = (j.f || []).map(x => { const ms = x[2] * 6e4; return {r:x, lat:x[0], lon:x[1], ms, sat:x[3], fam:fam(x[3]), frp:x[5], dn:x[6]}; });
    cache = j; cacheAt = Date.now(); return j;
  }

  // every detection (any satellite) inside the clicked spot: the GOES 2 km pixel, or about 1 km around a VIIRS/MODIS point
  function detList(p, sel){
    const d = p.sat === "G19" ? .0095 : .006;
    const near = sel.filter(q => Math.abs(q.lat - p.lat) <= d && Math.abs(q.lon - p.lon) <= d).sort((a, b) => b.ms - a.ms);
    if (near.length < 2) return "";
    const rows = near.slice(0, 60).map(q => `<tr><td>${fmtS(q.ms)}</td><td>${esc(SAT[q.sat]?.s === "GOES" ? "GOES-19" : SAT[q.sat]?.n || q.sat)}</td><td>${frpTxt(q.frp)}</td><td>${esc(confTxt(q.r))}</td></tr>`).join("");
    return `<div style="margin-top:4px"><b>${near.length} detecciones en este punto</b> (ventana elegida, la más reciente arriba):</div>
      <div style="max-height:180px;overflow:auto"><table class="fdet"><tr><th>Hora</th><th>Satélite</th><th>FRP</th><th>Confianza</th></tr>${rows}</table></div>${near.length > 60 ? `<div class="sub">Se muestran las 60 más recientes.</div>` : ""}`;
  }
  function popupHtml(p, opt, ref, sel){
    const s = SAT[p.sat] || {n:p.sat, res:""}, mun = opt.munName ? opt.munName(p.lon, p.lat) : null;
    const rep = p.n > 1 ? `<div><b>Visto ${p.n} veces</b> entre ${fmt(p.first)} y ${fmt(p.ms)} · FRP máximo ${frpTxt(p.frpMax)}</div>` : "", lst = sel ? detList(p, sel) : "";
    return `<div class="flpop"><b>🔥 Foco de calor</b>${mun ? ` · ${esc(mun)}` : ""}
      <div><b>Satélite:</b> ${esc(s.n)} (píxel de ${s.res})</div>
      <div><b>${p.n > 1 ? "Última detección" : "Detectado"}:</b> ${fmt(p.ms)} hora Colombia (${ago((ref - p.ms) / 36e5)})</div>${rep}
      <div><b>FRP (potencia radiativa):</b> ${frpTxt(p.frp)}</div>
      <div><b>Confianza:</b> ${esc(confTxt(p.r))}</div>
      ${p.dn ? `<div><b>Pasada:</b> ${p.dn === "D" ? "de día" : "de noche"}</div>` : ""}${lst}
      <div class="sub">${p.lat.toFixed(4)}, ${p.lon.toFixed(4)} · <a href="https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${p.lon.toFixed(3)},${p.lat.toFixed(3)},12.0z" target="_blank" rel="noopener">Ver en NASA FIRMS</a></div></div>`;
  }

  // layer(map, opt): opt.box = element for the controls (else a Leaflet control is added), opt.munName(lon, lat) -> name,
  // opt.onlyIn(lat, lon) -> bool (keep only these points in the summary), opt.renderer, opt.title, opt.infoBtn (html)
  function layer(map, opt = {}){
    if (!map.getPane("focos")) { map.createPane("focos"); map.getPane("focos").style.zIndex = 460; }   // above borders and other overlays
    const g = L.layerGroup(), rend = opt.renderer || L.canvas({padding:.3, pane:"focos"});
    let box = opt.box, ctl = null, data = null, timer = null, play = null;
    const st = {win:24, to:null, fams:{VIIRS:true, MODIS:true, GOES:true}, live:true};
    if (!box) {
      ctl = L.control({position:opt.position || "bottomleft"});
      ctl.onAdd = () => { const d = L.DomUtil.create("div", "firmsctl leaflet-bar"); L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
    }
    function ui(){
      const lo = data ? data.f.reduce((a, p) => Math.min(a, p.ms), Date.now()) : Date.now() - 7 * 864e5;
      const min = Math.floor(Math.min(lo, Date.now() - 864e5) / 6e5) * 6e5, max = Math.ceil(Date.now() / 6e5) * 6e5;
      box.innerHTML = `<div class="firms">
        <div class="frow"><b>${opt.title || "🔥 Focos de calor · NASA FIRMS + GOES-19"}</b>${opt.infoBtn || ""}<button type="button" class="fx" data-a="x" title="Ocultar controles" ${ctl ? "" : "hidden"}>–</button></div>
        <div class="fbody">
        <div class="frow"><span>Ventana:</span>${WIN.map(([h, t]) => `<button type="button" class="fbtn" data-w="${h}" aria-pressed="${h === st.win}">${t}</button>`).join("")}</div>
        <div class="frow"><span>Hasta:</span><input type="range" class="frange" min="${min}" max="${max}" step="600000" value="${st.to ?? max}" aria-label="Hora final de la ventana">
          <button type="button" class="fbtn" data-a="play" title="Animar la ventana hacia adelante">▶</button><button type="button" class="fbtn" data-a="now" title="Volver a ahora">Ahora</button></div>
        <div class="frow fwhen"></div>
        <div class="frow">${FAM.map(([k, t]) => `<label class="fchk"><input type="checkbox" data-f="${k}" ${st.fams[k] ? "checked" : ""}>${t}</label>`).join("")}</div>
        <div class="frow fkey">${AGE.map(([, c, l]) => `<i style="background:${c}"></i>${l}`).join(" ")} · <span>tamaño según la FRP</span> · <span class="fsq"></span> GOES</div>
        <div class="fsum"></div></div></div>`;
      box.querySelector("[data-a=x]").onclick = () => box.classList.toggle("fmin");
      box.querySelectorAll("[data-w]").forEach(b => b.onclick = () => { st.win = +b.dataset.w; box.querySelectorAll("[data-w]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); draw(); });
      const rg = box.querySelector(".frange");
      rg.oninput = () => { st.to = +rg.value; st.live = st.to >= +rg.max; if (st.live) st.to = null; draw(); };
      box.querySelector("[data-a=now]").onclick = () => { stop(); st.to = null; st.live = true; rg.value = rg.max; draw(); };
      box.querySelector("[data-a=play]").onclick = ev => {
        if (play) { stop(); return; }
        if (st.live || (st.to ?? +rg.max) >= +rg.max) { st.to = +rg.min + st.win * 36e5; rg.value = st.to; st.live = false; }
        ev.target.textContent = "⏸";
        play = setInterval(() => { st.to = Math.min(+rg.max, (st.to ?? +rg.max) + Math.max(6e5, st.win * 36e5 / 8)); rg.value = st.to;
          if (st.to >= +rg.max) { stop(); st.to = null; st.live = true; } draw(); }, 700); };
      box.querySelectorAll("[data-f]").forEach(c => c.onchange = () => { st.fams[c.dataset.f] = c.checked; draw(); });
    }
    function stop(){ clearInterval(play); play = null; const b = box?.querySelector("[data-a=play]"); if (b) b.textContent = "▶"; }
    function draw(){
      if (!box) return;
      g.clearLayers();
      const when = box.querySelector(".fwhen"), sum = box.querySelector(".fsum");
      if (!data) return;
      const to = st.to ?? Date.now(), from = to - st.win * 36e5;
      when.textContent = `Del ${fmt(from)} al ${fmt(to)} (hora Colombia)${st.live ? " · en vivo" : ""}`;
      const sel = data.f.filter(p => p.ms > from && p.ms <= to && st.fams[p.fam]);
      // GOES sees the same 2 km pixel every 10 minutes: one marker per pixel, with how many times and the strongest FRP
      const goes = new Map(), pts = [];
      for (const p of sel) {
        if (p.sat !== "G19") { pts.push({...p, n:1}); continue; }
        const k = p.lat + "," + p.lon, q = goes.get(k);
        if (!q) goes.set(k, {...p, n:1, first:p.ms, frpMax:p.frp});
        else { q.n++; q.first = Math.min(q.first, p.ms); q.frpMax = Math.max(q.frpMax ?? -1, p.frp ?? -1); if (p.ms > q.ms) Object.assign(q, {ms:p.ms, frp:p.frp, r:p.r}); if (q.frpMax < 0) q.frpMax = null; }
      }
      const all = [...goes.values(), ...pts].sort((a, b) => a.ms - b.ms);
      for (const p of all) {
        const h = (to - p.ms) / 36e5, [, col] = AGE.find(a => h < a[0]), f = p.frpMax ?? p.frp ?? 1, rad = Math.min(16, 4 + Math.sqrt(Math.max(0, f)) * 1.1);
        const m = p.sat === "G19"
          ? L.rectangle([[p.lat - .009, p.lon - .009], [p.lat + .009, p.lon + .009]], {renderer:rend, color:col, weight:2, fillColor:col, fillOpacity:.25, dashArray:"3 2"})
          : L.circleMarker([p.lat, p.lon], {renderer:rend, radius:rad, color:"#fff", weight:1.2, fillColor:col, fillOpacity:.95});
        m.bindTooltip(`${esc(SAT[p.sat]?.n || p.sat)} · ${fmtS(p.ms)} · FRP ${frpTxt(p.frp)}`, {direction:"top"})
          .bindPopup(() => popupHtml(p, opt, Date.now(), sel), {maxWidth:Math.min(340, innerWidth - 50)}).addTo(g);
        // several detections at the same spot: number on top (GOES pixel seen again, or several satellites)
        const nAt = p.sat === "G19" ? sel.filter(q => Math.abs(q.lat - p.lat) <= .0095 && Math.abs(q.lon - p.lon) <= .0095).length : 0;
        if (nAt > 1) L.marker([p.lat + .009, p.lon + .009], {pane:"focos", interactive:false, keyboard:false,
          icon:L.divIcon({className:"fcnt", iconSize:[26, 20], iconAnchor:[13, 10], html:`<span style="background:${col}">${nAt}</span>`})}).addTo(g);
      }
      const inside = opt.onlyIn ? all.filter(p => opt.onlyIn(p.lat, p.lon)) : all, by = {};
      inside.forEach(p => by[p.fam] = (by[p.fam] || 0) + 1);
      const gDet = inside.filter(p => p.sat === "G19").reduce((a, p) => a + p.n, 0);
      const frpMax = inside.reduce((a, p) => Math.max(a, p.frpMax ?? p.frp ?? 0), 0);
      let top = "";
      if (opt.munName && inside.length) { const bm = {}; inside.forEach(p => { const n = opt.munName(p.lon, p.lat); if (n) bm[n] = (bm[n] || 0) + 1; });
        top = Object.entries(bm).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, k]) => `${esc(n)} (${k})`).join(", "); }
      sum.innerHTML = inside.length
        ? `<b>${inside.length}</b> ${inside.length === 1 ? "foco" : "focos"}${opt.onlyIn ? " en la zona" : ""}${frpMax ? ` · FRP máx. ${frpTxt(frpMax)}` : ""}${top ? `. Más focos: ${top}` : ""}.`
        : `Ningún foco${opt.onlyIn ? " en la zona" : ""} en esta ventana.`;
      // always show every sensor, also with 0, so "no GOES detections" is not mistaken for "GOES missing"
      const gh = data.fuentes?.goes_hasta ? Date.parse(data.fuentes.goes_hasta) : null;
      sum.innerHTML += `<br>${FAM.filter(([k]) => st.fams[k]).map(([k]) => `${k}: <b>${by[k] || 0}</b>${k === "GOES" && gDet > (by.GOES || 0) ? ` ${by.GOES === 1 ? "píxel" : "píxeles"} (${gDet} detecciones)` : ""}`).join(" · ")}`
        + ` <span class="sub">· FIRMS leído a las ${fmtS(Date.parse(data.gen))}${gh ? ` · última imagen GOES ${fmtS(gh)}` : ""}.</span>`
        + (st.fams.GOES && !by.GOES ? `<br><span class="sub">GOES-19 revisa cada 10 minutos, pero solo ve fuegos grandes o muy calientes (píxel de 2 km); con lluvia y quemas pequeñas es normal que no marque nada.</span>` : "");
    }
    async function refresh(force){
      try { data = await load(force); if (box && !box.querySelector(".firms")) ui(); else if (box) { const rg = box.querySelector(".frange"); rg.max = Math.ceil(Date.now() / 6e5) * 6e5; if (st.live) rg.value = rg.max; } draw(); }
      catch (e) { if (box) { if (!box.querySelector(".firms")) ui(); box.querySelector(".fsum").textContent = "No se pudieron cargar los focos de calor (FIRMS / GOES). Se intentará de nuevo en unos minutos."; } }
      if (box && opt.box) box.hidden = false;
    }
    g.on("add", () => {
      if (ctl) { ctl.addTo(map); box = ctl.getContainer(); }
      ui(); refresh(); timer = setInterval(() => refresh(true), 10 * 6e4); });
    g.on("remove", () => { clearInterval(timer); stop(); if (ctl) { ctl.remove(); box = null; } else if (box) box.hidden = true; });
    g.points = async (bounds) => { const d = await load(); return d.f.filter(p => !bounds || bounds.contains([p.lat, p.lon])); };
    return g;
  }
  window.FocosFirms = {URL, SAT, load, layer, fmt, confTxt, frpTxt};
})();
