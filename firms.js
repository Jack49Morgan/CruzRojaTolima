// Focos de calor: NASA FIRMS (VIIRS, MODIS) + GOES-19 (geoestacionario), with a time control.
// Data: focos.json, built every 5 minutes by .github/workflows/focos-firms.yml (tools/firms_focos.py) on the branch focos-datos,
// plus a direct reading of NASA FIRMS for the last 2 days (loadDirect) so new fires show as soon as FIRMS has them.
// Row: [lat, lon, t (minutes since 1970 UTC), sat, conf, frp (MW) | null, dn ("D"/"N"/"")]
// Used by index.html (Clima actual > Focos de calor) and operativo.html (Planificación de operativo, Capas).
(function(){
  "use strict";
  const URL = "https://raw.githubusercontent.com/jack49morgan/cruzrojatolima/focos-datos/focos.json";
  const SAT = {
    N20:{n:"VIIRS · NOAA-20", s:"VIIRS", res:"375 m"}, N21:{n:"VIIRS · NOAA-21", s:"VIIRS", res:"375 m"}, SNPP:{n:"VIIRS · Suomi NPP", s:"VIIRS", res:"375 m"},
    "MODIS-A":{n:"MODIS · Aqua", s:"MODIS", res:"1 km"}, "MODIS-T":{n:"MODIS · Terra", s:"MODIS", res:"1 km"},
    G19:{n:"GOES-19 (GOES Este) · ABI", s:"GOES", res:"2 km"}, G18:{n:"GOES-18 (GOES Oeste) · ABI", s:"GOES", res:"2 km"},
    G19FRP:{n:"GOES-19 (GOES Este) · ABI, algoritmo FRP-PIXEL (KCL/IPMA)", s:"GOES", res:"2 km"}, G18FRP:{n:"GOES-18 (GOES Oeste) · ABI, algoritmo FRP-PIXEL (KCL/IPMA)", s:"GOES", res:"2 km"}};
  // both geostationary satellites see Colombia (FIRMS shows both): all relevant GOES points are kept (Jack 2026-12-15)
  const isG = s => /^G1[89](FRP)?$/.test(s), isFRP = s => /^G1[89]FRP$/.test(s);
  const gName = s => (s.startsWith("G18") ? "GOES-18" : "GOES-19") + (isFRP(s) ? " (KCL/IPMA)" : " (NOAA FDC)");
  const FAM = [["VIIRS", "VIIRS (375 m)"], ["MODIS", "MODIS (1 km)"], ["GOES", "GOES-19 y GOES-18 geoestacionarios (2 km, cada 10 min; algoritmos NOAA FDC y KCL/IPMA)"]];
  const GOES_CONF = {10:"alta (fuego bien caracterizado)", 11:"alta (píxel saturado)", 12:"media (con nubes)", 13:"alta probabilidad", 14:"probabilidad media"};
  const WIN = [[1, "1 h"], [3, "3 h"], [6, "6 h"], [12, "12 h"], [24, "24 h"], [48, "48 h"], [168, "7 días"]];
  const AGE = [[1, "#7a0010", "última hora"], [6, "#e3001b", "1 a 6 h"], [24, "#ff7a00", "6 a 24 h"], [1e9, "#f2c200", "más de 24 h"]];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const p2 = n => String(n).padStart(2, "0");
  // Colombia is UTC-5 all year
  const bog = ms => { const d = new Date(ms - 5 * 36e5); return {d:p2(d.getUTCDate()), m:p2(d.getUTCMonth() + 1), y:d.getUTCFullYear(), h:p2(d.getUTCHours()), mi:p2(d.getUTCMinutes())}; };
  const fmt = ms => { const b = bog(ms); return `${b.d}/${b.m}/${b.y} ${b.h}:${b.mi}`; };
  const fmtS = ms => { const b = bog(ms); return `${b.d}/${b.m} ${b.h}:${b.mi}`; };
  const ago = h => h < 1 ? `hace ${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `hace ${Math.round(h)} h` : `hace ${Math.round(h / 24)} días`;
  const confTxt = r => isFRP(r[3]) ? (r[4] != null ? r[4] + " %" : "—") : isG(r[3]) ? (GOES_CONF[r[4] >= 30 ? r[4] - 20 : r[4]] || String(r[4])) + (r[4] >= 30 ? " · confirmado en imágenes anteriores" : "")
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
  // Direct reading from NASA FIRMS in the browser (the same keyless service the FIRMS viewer uses when you click the map;
  // it allows other sites), for the last 2 days, so a new fire shows within minutes of FIRMS having it even if the GitHub
  // Action that builds focos.json is late. 4 circles of 1° radius cover Tolima. If FIRMS does not answer, focos.json alone is used.
  const FIRMS_API = "https://firms.modaps.eosdis.nasa.gov/api/identify/csv/";
  const DIRECT = [["VIIRS_NOAA20_NRT/N20", "N20"], ["VIIRS_NOAA21_NRT/N21", "N21"], ["MODIS_NRT/A", "MODIS-A"], ["MODIS_NRT/T", "MODIS-T"], ["GOES_NRT/G19", "G19"], ["GOES_NRT/G19FRP", "G19"], ["GOES_NRT/G18FRP", "G19"]];   // G19/G18 = NOAA FDC; G19FRP/G18FRP = KCL/IPMA FRP-PIXEL
  const CIRC = [[-75.75, 3.45], [-74.85, 3.45], [-75.75, 4.75], [-74.85, 4.75]];
  let direct = null, directAt = 0, directBusy = null;
  async function loadDirect(){
    const ymd = ms => new Date(ms).toISOString().slice(0, 10), rng = ymd(Date.now() - 864e5) + ".." + ymd(Date.now());
    const jobs = [];
    // GOES (every 10 min, many rows) asks one day at a time: a 2-day answer can come cut, losing the newest detections
    for (const [path, sat] of DIRECT) for (const [lon, lat] of CIRC) for (const rg of sat === "G19" ? [ymd(Date.now() - 864e5) + ".." + ymd(Date.now() - 864e5), ymd(Date.now()) + ".." + ymd(Date.now())] : [rng]) jobs.push((async () => {
      const r = await fetch(`${FIRMS_API}${path}/${rg}/${lon},${lat},1`, {cache:"no-store"});
      if (!r.ok) throw new Error("HTTP " + r.status);
      const lines = (await r.text()).trim().split("\n"), h = lines.shift().split(","), ix = k => h.indexOf(k), out = [];
      for (const l of lines) {
        const c = l.split(","), satRow = c[ix("satellite")];
        if (sat === "G19" && !isG(satRow)) continue;   // the GOES service gives GOES-19 (East) and GOES-18 (West), each with two algorithms: all kept
        const lat = +c[ix("latitude")], lon = +c[ix("longitude")], t = Date.parse(c[ix("acquire_time")].replace(" ", "T") + "Z");
        if (!isFinite(lat) || !isFinite(lon) || !isFinite(t)) continue;
        const cf = c[ix("confidence")], fr = parseFloat(c[ix("frp")]);
        out.push([+lat.toFixed(4), +lon.toFixed(4), Math.floor(t / 6e4), sat === "G19" ? satRow : sat,
          sat === "G19" || sat.startsWith("MODIS") ? Math.round(parseFloat(cf)) : (cf || "n").slice(0, 1).toLowerCase(),
          isFinite(fr) && fr >= 0 ? Math.round(fr * 10) / 10 : null, sat === "G19" ? "" : (c[ix("daynight")] || "").slice(0, 1)]);
      }
      return out;
    })());
    const res = await Promise.allSettled(jobs), rows = res.filter(x => x.status === "fulfilled").flatMap(x => x.value);
    if (!res.some(x => x.status === "fulfilled")) throw new Error("FIRMS no respondió");
    return {rows, ok:res.filter(x => x.status === "fulfilled").length, n:res.length};
  }
  async function getDirect(force){
    if (direct && (!force || Date.now() - directAt < 4 * 6e4) && Date.now() - directAt < 10 * 6e4) return direct;
    if (!directBusy) directBusy = loadDirect().then(d => { direct = d; directAt = Date.now(); return d; }).finally(() => { directBusy = null; });
    try { return await directBusy; } catch (e) { return direct; }   // keep the last good reading
  }
  // adds the direct rows that focos.json does not have yet; a GOES pixel takes the position already used for that pixel
  function merge(base, extra){
    const key = r => `${r[3]}|${r[2]}|${Math.round(r[0] * 500)}|${Math.round(r[1] * 500)}`, seen = new Set(base.map(key));
    const gpx = base.filter(r => isG(r[3])), out = base.slice();
    let added = 0;
    for (const r0 of extra) {
      let r = r0;
      if (isG(r[3])) {
        const q = gpx.find(g => g[3] === r[3] && Math.abs(g[0] - r[0]) < .012 && Math.abs(g[1] - r[1]) < .012);
        if (q) r = [q[0], q[1], ...r.slice(2)];
        if (gpx.some(g => g[3] === r[3] && g[2] === r[2] && g[0] === r[0] && g[1] === r[1])) continue;
        gpx.push(r);
      } else if (base.some(b => b[3] === r[3] && Math.abs(b[2] - r[2]) <= 1 && Math.abs(b[0] - r[0]) < .003 && Math.abs(b[1] - r[1]) < .003)) continue;
      if (seen.has(key(r))) continue;
      seen.add(key(r)); out.push(r); added++;
    }
    return {rows:out, added};
  }

  let cache = null, cacheAt = 0;
  async function load(force){
    if (cache && !force && Date.now() - cacheAt < 4 * 6e4) return cache;
    const [js, dr] = await Promise.allSettled([
      fetch(URL + "?t=" + Math.floor(Date.now() / 6e4), {cache:"no-store"}).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }),
      getDirect(force)]);
    if (js.status !== "fulfilled" && !(dr.status === "fulfilled" && dr.value)) throw (js.reason || new Error("sin datos"));
    const j = js.status === "fulfilled" ? js.value : {f:[], sinJson:true}, d = dr.status === "fulfilled" ? dr.value : null;
    const m = d ? merge(j.f || [], d.rows) : {rows:j.f || [], added:0};
    j.directo = d ? {at:directAt, added:m.added, ok:d.ok, n:d.n} : null;
    j.f = m.rows.map(x => { const ms = x[2] * 6e4; return {r:x, lat:x[0], lon:x[1], ms, sat:x[3], fam:fam(x[3]), frp:x[5], dn:x[6]}; });
    cache = j; cacheAt = Date.now(); return j;
  }

  // every detection (any satellite) inside the clicked spot: the GOES 2 km pixel, or about 1 km around a VIIRS/MODIS point
  function detList(p, sel){
    const d = isG(p.sat) ? .0095 : .006;
    const near = sel.filter(q => Math.abs(q.lat - p.lat) <= d && Math.abs(q.lon - p.lon) <= d).sort((a, b) => b.ms - a.ms);
    if (near.length < 2) return "";
    const rows = near.slice(0, 60).map(q => `<tr><td>${fmtS(q.ms)}</td><td>${esc(SAT[q.sat]?.s === "GOES" ? gName(q.sat) : SAT[q.sat]?.n || q.sat)}</td><td>${frpTxt(q.frp)}</td><td>${esc(confTxt(q.r))}</td></tr>`).join("");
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

  // a canvas renderer that lets taps through where it has no hotspot: the click goes on to whatever is under it
  // (a municipio, a vereda, an event pin…), so the hotspots layer never blocks the rest of the map
  function pasante(rend){
    const orig = rend._onClick;
    rend._onClick = function(e){
      if (!this._map || e.type !== "click") return orig.call(this, e);
      const pt = this._map.mouseEventToLayerPoint(e); let hit = false;
      for (let o = this._drawFirst; o; o = o.next) { const l = o.layer; if (l.options.interactive && l._containsPoint(pt) && !this._map._draggableMoved(l)) { hit = true; break; } }
      if (hit) return orig.call(this, e);
      const c = this._container; c.style.pointerEvents = "none";
      const under = document.elementFromPoint(e.clientX, e.clientY); c.style.pointerEvents = "";
      if (!under || under === c || !this._map.getContainer().contains(under) || under === this._map.getContainer()) return orig.call(this, e);
      L.DomEvent.stop(e);
      under.dispatchEvent(new MouseEvent("click", {bubbles:true, cancelable:true, view:window, clientX:e.clientX, clientY:e.clientY, screenX:e.screenX, screenY:e.screenY}));
    };
    return rend;
  }
  // layer(map, opt): opt.box = element for the controls (else a Leaflet control is added), opt.munName(lon, lat) -> name,
  // opt.onlyIn(lat, lon) -> bool (keep only these points in the summary), opt.renderer, opt.title, opt.infoBtn (html)
  function layer(map, opt = {}){
    if (!map.getPane("focos")) { map.createPane("focos"); map.getPane("focos").style.zIndex = 460; }   // above borders and other overlays
    const g = L.layerGroup(), rend = opt.renderer || pasante(L.canvas({padding:.3, pane:"focos"}));
    // Leaflet leaves a renderer on the map after its layers go: the empty canvas would keep covering the map and
    // swallow every tap on the shapes below (municipios, veredas…), leaving only the hand cursor
    if (!opt.renderer) g.on("remove", () => { if (map.hasLayer(rend)) map.removeLayer(rend); });
    let box = opt.box, ctl = null, data = null, timer = null, play = null;
    const st = {gop:.25, win:opt.win || 24, to:null, fams:{VIIRS:true, MODIS:true, GOES:true}, live:true};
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
        ${opt.separar ? `<div class="frow"><span>Opacidad GOES:</span><input type="range" class="fgop" min="0" max="100" value="${Math.round(st.gop * 100)}" style="flex:1;min-width:100px;accent-color:#c8102e" aria-label="Opacidad de los píxeles GOES"></div>` : ""}
        <div class="frow fkey">${AGE.map(([, c, l]) => `<i style="background:${c}"></i>${l}`).join(" ")} · <span>tamaño según la FRP</span> · <span class="fsq"></span> GOES</div>
        <div class="fsum"></div></div></div>`;
      box.querySelector("[data-a=x]").onclick = () => box.classList.toggle("fmin");
      box.querySelectorAll("[data-w]").forEach(b => b.onclick = () => { st.win = +b.dataset.w; box.querySelectorAll("[data-w]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); draw(); });
      const go = box.querySelector(".fgop"); if (go) go.oninput = () => { st.gop = +go.value / 100; draw(); };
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
      g.ventana = {leido:cacheAt, gop:st.gop, from, to, live:st.live, fams:{...st.fams}, sel, all:data.f, tle:data.tle}; opt.onDraw?.(g.ventana);
      // GOES sees the same 2 km pixel every 10 minutes: one marker per pixel, with how many times and the strongest FRP
      const goes = new Map(), pts = [];
      for (const p of sel) {
        if (!isG(p.sat) || opt.separar) { pts.push({...p, n:1}); continue; }
        const k = p.lat + "," + p.lon, q = goes.get(k);
        if (!q) goes.set(k, {...p, n:1, first:p.ms, frpMax:p.frp});
        else { q.n++; q.first = Math.min(q.first, p.ms); q.frpMax = Math.max(q.frpMax ?? -1, p.frp ?? -1); if (p.ms > q.ms) Object.assign(q, {ms:p.ms, frp:p.frp, r:p.r}); if (q.frpMax < 0) q.frpMax = null; }
      }
      const all = [...goes.values(), ...pts].sort((a, b) => a.ms - b.ms);
      for (const p of all) {
        const h = (to - p.ms) / 36e5, [, col] = AGE.find(a => h < a[0]), f = p.frpMax ?? p.frp ?? 1, rad = Math.min(16, 4 + Math.sqrt(Math.max(0, f)) * 1.1);
        // opt.separar (Monitoreo de incendios): every detection on its own; far out GOES is a fixed-size dashed square
        // (its real 2 km pixel would look like a VIIRS dot) and MODIS has a dark rim
        const lejos = opt.separar && map.getZoom() < 11;
        const m = isG(p.sat) && lejos
          ? L.marker([p.lat, p.lon], {pane:"focos", icon:L.divIcon({className:"", iconSize:[14, 14], iconAnchor:[7, 7], html:`<div style="width:14px;height:14px;box-sizing:border-box;border:2.5px ${isFRP(p.sat) ? "dotted" : "dashed"} ${col};background:${col}${Math.round(st.gop * 255).toString(16).padStart(2, "0")};outline:1px solid #fff;opacity:${Math.min(1, st.gop * 3)}"></div>`})})
          : isG(p.sat)
          ? L.rectangle([[p.lat - .009, p.lon - .009], [p.lat + .009, p.lon + .009]], {renderer:rend, color:col, weight:2, opacity:opt.separar ? Math.min(1, st.gop * 3) : 1, fillColor:col, fillOpacity:opt.separar ? st.gop : .25, dashArray:isFRP(p.sat) ? "1 4" : "3 2"})
          : L.circleMarker([p.lat, p.lon], {renderer:rend, radius:rad, color:opt.separar && p.fam === "MODIS" ? "#222" : "#fff", weight:opt.separar && p.fam === "MODIS" ? 2 : 1.2, fillColor:col, fillOpacity:.95});
        m.bindTooltip(`${esc(SAT[p.sat]?.n || p.sat)} · ${fmtS(p.ms)} · FRP ${frpTxt(p.frp)}`, {direction:"top"})
          .bindPopup(() => popupHtml(p, opt, Date.now(), sel), {maxWidth:Math.min(340, innerWidth - 50)}).addTo(g);
        // several detections at the same spot: number on top (GOES pixel seen again, or several satellites)
        const nAt = opt.separar ? 0 : isG(p.sat) ? sel.filter(q => Math.abs(q.lat - p.lat) <= .0095 && Math.abs(q.lon - p.lon) <= .0095).length : 0;
        if (nAt > 1) L.marker([p.lat + .009, p.lon + .009], {pane:"focos", interactive:false, keyboard:false,
          icon:L.divIcon({className:"fcnt", iconSize:[26, 20], iconAnchor:[13, 10], html:`<span style="background:${col}">${nAt}</span>`})}).addTo(g);
      }
      const inside = opt.onlyIn ? all.filter(p => opt.onlyIn(p.lat, p.lon)) : all, by = {};
      inside.forEach(p => by[p.fam] = (by[p.fam] || 0) + 1);
      const gDet = inside.filter(p => isG(p.sat)).reduce((a, p) => a + p.n, 0);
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
        + estado(data, gh)
        + (st.fams.GOES && !by.GOES ? `<br><span class="sub">GOES-19 revisa cada 10 minutos, pero solo detecta fuegos grandes o muy calientes (píxel de 2 km); con lluvia o quemas pequeñas es normal que no registre focos.</span>` : "");
    }
    // how fresh the data is: copy made by the GitHub Action (focos.json) and the direct reading from FIRMS
    function estado(d, gh){
      const now = Date.now(), gen = d.gen ? Date.parse(d.gen) : null, lag = gen ? (now - gen) / 6e4 : 1e9, dir = d.directo;
      const ageTxt = ms => `${fmtS(ms)} (${ago((now - ms) / 36e5)})`;
      let t = `<br><span class="sub">Actualizado: ${dir ? `<b>NASA FIRMS consultado directamente ${ageTxt(dir.at)}</b>${dir.ok < dir.n ? ` (${dir.n - dir.ok} de ${dir.n} consultas sin respuesta)` : ""}${dir.added ? ` · ${dir.added} ${dir.added === 1 ? "detección nueva" : "detecciones nuevas"} que aún no estaban en la copia` : ""} · ` : ""}`
        + `copia de 7 días ${gen ? ageTxt(gen) : "no disponible"}${gh ? ` · última imagen GOES leída ${fmtS(gh)}` : ""}.</span>`;
      if (!dir && lag > 30) t += `<br><span style="color:#b35900;font-weight:600">⚠ Los datos tienen ${ago(lag / 60).replace("hace ", "")} de retraso y no se pudo consultar NASA FIRMS directamente. Revise también el <a href="https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@-75.2,4.0,9.0z" target="_blank" rel="noopener">visor de NASA FIRMS</a>.</span>`;
      return t + `<br><span class="sub">Los satélites VIIRS/MODIS pasan unas 4 veces al día y NASA publica sus focos 1 a 3 horas después de la pasada; GOES-19 llega a los 10-20 minutos.</span>`;
    }
    async function refresh(force){
      try { data = await load(force); if (box && !box.querySelector(".firms")) ui(); else if (box) { const rg = box.querySelector(".frange"); rg.max = Math.ceil(Date.now() / 6e5) * 6e5; if (st.live) rg.value = rg.max; } draw(); }
      catch (e) { if (box) { if (!box.querySelector(".firms")) ui(); box.querySelector(".fsum").textContent = "No se pudieron cargar los focos de calor (FIRMS / GOES). Se intentará de nuevo en unos minutos."; } }
      if (box && opt.box) box.hidden = false;
    }
    // back on the tab after a while (phone in the pocket, other tab): read again at once
    const onVis = () => { if (!document.hidden && Date.now() - cacheAt > 3 * 6e4) refresh(true); };
    const zr = () => { const l = map.getZoom() < 11; if (l !== g._lejos) { g._lejos = l; draw(); } };
    g.on("add", () => {
      if (opt.separar) { g._lejos = map.getZoom() < 11; map.on("zoomend", zr); }
      if (ctl) { ctl.addTo(map); box = ctl.getContainer(); }
      ui(); refresh(); timer = setInterval(() => { if (!document.hidden) refresh(true); }, 5 * 6e4); document.addEventListener("visibilitychange", onVis); });
    g.on("remove", () => { map.off("zoomend", zr); clearInterval(timer); document.removeEventListener("visibilitychange", onVis); stop(); if (ctl) { ctl.remove(); box = null; } else if (box) box.hidden = true; });
    g.points = async (bounds) => { const d = await load(); return d.f.filter(p => !bounds || bounds.contains([p.lat, p.lon])); };
    return g;
  }
  window.FocosFirms = {URL, SAT, FAM, AGE, load, layer, fmt, confTxt, frpTxt};
})();
