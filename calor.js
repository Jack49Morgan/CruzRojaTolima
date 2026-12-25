// Calor: where it is hot now and in the next 7 days.
//  · Índice de calor (NOAA heat index, Rothfusz) per municipio from the Open-Meteo hourly forecast of temperature and
//    relative humidity (7 days, no key), coloured by the NOAA/NWS danger classes (current NWS chart: 80/90/103/125 °F = 26.7/32.2/39.4/51.7 °C), plus the
//    "sensación térmica" (apparent temperature) that Open-Meteo gives.
//  (The GOES-19 land surface temperature is its own layer under Capas > GOES, goes-productos.js.)
//  · Check against the nearest IDEAM / Davis station that reports temperature and humidity now.
//  · Bulbo húmedo (layer "bulbo", Jack 2026-12-24): daily maximum of Open-Meteo's own hourly wet bulb temperature. It comes in the
//    same request as the heat index, so it adds none. No official danger classes exist for it: the colours are plain temperature bands.
// Used by index.html (Clima actual > Calor / Bulbo húmedo).
(function(){
  "use strict";
  const OM = "https://api.open-meteo.com/v1/forecast";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const fmt = (v, d = 0) => v == null || !isFinite(v) ? "—" : v.toFixed(d).replace(".", ",");
  const p2 = n => String(n).padStart(2, "0");
  const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  // NOAA heat index (°C in, °C out): Steadman's simple formula, Rothfusz regression with its adjustments when ≥ 80 °F
  function heatIndex(tc, rh){
    if (tc == null || rh == null) return null;
    const T = tc * 9 / 5 + 32;
    let hi = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
    if ((hi + T) / 2 >= 80) {
      hi = -42.379 + 2.04901523 * T + 10.14333127 * rh - .22475541 * T * rh - .00683783 * T * T - .05481717 * rh * rh
        + .00122874 * T * T * rh + .00085282 * T * rh * rh - .00000199 * T * T * rh * rh;
      if (rh < 13 && T >= 80 && T <= 112) hi -= (13 - rh) / 4 * Math.sqrt((17 - Math.abs(T - 95)) / 17);
      else if (rh > 85 && T >= 80 && T <= 87) hi += (rh - 85) / 10 * (87 - T) / 5;
    }
    return (hi - 32) * 5 / 9;
  }
  // NOAA/NWS heat index classes
  // NWS heat index chart (weather.gov/ama/heatindex): Caution 80–90 °F, Extreme Caution 90–103, Danger 103–124, Extreme Danger 125+
  const F2C = f => Math.round((f - 32) * 5 / 9 * 10) / 10;
  const NIV = [[F2C(125), "#7b1fa2", "Peligro extremo", "golpe de calor muy probable"], [F2C(103), "#d32f2f", "Peligro", "calambres y agotamiento probables; golpe de calor posible con actividad prolongada"],
    [F2C(90), "#f57c00", "Precaución extrema", "calambres y agotamiento posibles con actividad prolongada"], [F2C(80), "#fbc02d", "Precaución", "fatiga con exposición y actividad prolongadas"], [-99, null, "Normal", ""]];
  const nivel = hi => NIV.find(n => hi >= n[0]);

  // The point of each municipio is its cabecera (DANE, same file as "Hora por hora"), not the centre of its area: in the mountain
  // municipios the centre lies far higher and the forecast there is up to 10 °C cooler than in the town. No file, no layer.
  let SEDES = null;
  const sedes = async () => SEDES ||= await (await fetch("data/horas-ideam-lugares.json")).json();

  let FC = null, FC_AT = 0, FC_P = null;
  // one request shared by both layers
  function forecast(){
    if (FC && Date.now() - FC_AT < 55 * 6e4) return Promise.resolve(FC);
    return FC_P ||= pedir().finally(() => { FC_P = null; });
  }
  async function pedir(){
    const mun = await sedes(), names = Object.keys(mun), WB = "wet_bulb_temperature_2m";
    const u = `${OM}?latitude=${names.map(n => mun[n][0]).join(",")}&longitude=${names.map(n => mun[n][1]).join(",")}`
      + "&forecast_days=7&timezone=America%2FBogota&hourly=temperature_2m,relative_humidity_2m,apparent_temperature";
    let j = [].concat(await (await fetch(`${u},${WB}`)).json());
    // if Open-Meteo ever drops the wet bulb variable, the heat index keeps working
    if (j[0]?.error && /wet_?bulb/i.test(j[0].reason || "")) j = [].concat(await (await fetch(u)).json());
    if (!j[0]?.hourly) throw new Error("sin pronóstico");
    const fc = {};
    j.forEach((o, i) => { const h = o.hourly, days = {};
      h.time.forEach((t, k) => { const d = t.slice(0, 10), hi = heatIndex(h.temperature_2m[k], h.relative_humidity_2m[k]), wb = h[WB]?.[k];
        const x = days[d] ||= {hi:-99, t:-99, at:-99, wb:null}; if (hi > x.hi) Object.assign(x, {hi, hora:t.slice(11, 16), tAt:h.temperature_2m[k], rh:h.relative_humidity_2m[k]});
        if (wb != null && (x.wb == null || wb > x.wb)) Object.assign(x, {wb, wbHora:t.slice(11, 16), wbT:h.temperature_2m[k], wbRh:h.relative_humidity_2m[k]});
        x.t = Math.max(x.t, h.temperature_2m[k] ?? -99); x.at = Math.max(x.at, h.apparent_temperature[k] ?? -99); });
      fc[names[i]] = days; });
    FC = fc; FC_AT = Date.now();
    return FC;
  }
  const dayKeys = () => Array.from({length:7}, (_, k) => { const d = new Date(Date.now() - 5 * 36e5 + k * 864e5); return d.toISOString().slice(0, 10); });
  const dayLabel = (d, k) => k === 0 ? "Hoy" : k === 1 ? "Mañana" : `${DIAS[new Date(d + "T12:00Z").getUTCDay()]} ${d.slice(8)}`;

  function nearestStation(list, lat, lon){
    let best = null, bd = 1e9;
    for (const s of list || []) { if (s.temp == null || s.hum == null || s.hum < 0 || s.hum > 100) continue;
      const d = Math.hypot(s.lat - lat, (s.lon - lon) * Math.cos(lat * Math.PI / 180)) * 111; if (d < bd) { bd = d; best = s; } }
    return best && bd < 40 ? {...best, km:bd} : null;
  }

  // opt: box, munFeatures, stations() -> [{name, lat, lon, temp, hum, last}], infoBtn
  function layer(map, opt = {}){
    GoesProd.css();
    if (!map.getPane("calor")) { map.createPane("calor"); map.getPane("calor").style.zIndex = 390; map.getPane("calor").style.pointerEvents = "none"; }
    const g = L.layerGroup(), box = opt.box;
    const munL = L.geoJSON({type:"FeatureCollection", features:opt.munFeatures}, {style:{color:"#555", weight:.6, opacity:.5, fillOpacity:0}});
    munL.addTo(g);
    const st = {day:0};
    let timer = null;
    const days = () => dayKeys();
    function ui(){
      box.innerHTML = `<div class="gp">
        <div class="gprow"><b>🌡️ Calor · índice de calor por municipio (7 días)</b>${opt.infoBtn || ""}</div>
        <div class="gprow"><span>Día:</span>${days().map((d, k) => `<button type="button" class="gpb" data-d="${k}" aria-pressed="${k === st.day}">${dayLabel(d, k)}</button>`).join("")}</div>
        <div class="gprow gpleg">${NIV.slice(0, 4).reverse().map(([v, c, t]) => `<span class="gpk"><i style="background:${c}"></i>${t} (${fmt(v, 1)}${v === NIV[0][0] ? "+" : "–" + fmt(NIV[NIV.findIndex(n => n[0] === v) - 1][0], 1)} °C)</span>`).join("")}</div>
        <div class="gprow gpsum"></div></div>`;
      box.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { st.day = +b.dataset.d; box.querySelectorAll("[data-d]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); paintMun(); });
    }
    async function paintMun(){
      const sum = box.querySelector(".gpsum");
      try {
        const fc = await forecast(), d = days()[st.day], hot = [];
        munL.eachLayer(l => { const n = l.feature.properties.n, x = fc[n]?.[d], nv = x ? nivel(x.hi) : null;
          l.setStyle({fillColor:nv?.[1] || "#ccc", fillOpacity:nv?.[1] ? .5 : .05, color:nv?.[1] || "#555", weight:nv?.[1] ? 1 : .6});
          l.bindPopup(() => popup(n, fc[n], d), {maxWidth:300});
          if (x && x.hi >= NIV[2][0]) hot.push([n, x]); });
        hot.sort((a, b) => b[1].hi - a[1].hi);
        const peligro = hot.filter(([, x]) => x.hi >= NIV[1][0]);
        sum.innerHTML = (peligro.length ? `<b style="color:#d32f2f">⚠ Peligro por calor (índice ≥ ${fmt(NIV[1][0], 1)} °C)</b> en ${peligro.length} municipio(s): ${peligro.map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)} °C`).join(", ")}.<br>` : `Ningún municipio llega a ${fmt(NIV[1][0], 1)} °C de índice de calor (Peligro) ese día.<br>`)
          + (hot.length > peligro.length ? `Precaución extrema (${fmt(NIV[2][0], 1)}–${fmt(NIV[1][0], 1)} °C): ${hot.filter(([, x]) => x.hi < NIV[1][0]).slice(0, 12).map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)}`).join(", ")}${hot.length - peligro.length > 12 ? "…" : ""}.<br>` : "")
          + `<span class="sub">Máximo del día del pronóstico Open-Meteo en la cabecera de cada municipio (${p2(new Date(FC_AT).getHours())}:${p2(new Date(FC_AT).getMinutes())}). Toque un municipio para ver la hora, la sensación térmica y la estación más cercana.</span>`;
      } catch (e) { sum.textContent = "No se pudo cargar el pronóstico de temperatura de Open-Meteo."; }
    }
    function popup(n, days, d){
      const x = days?.[d]; if (!x) return `<b>${esc(n)}</b><br>Sin pronóstico.`;
      const nv = nivel(x.hi), c = SEDES?.[n], s = c ? nearestStation(opt.stations?.(), c[0], c[1]) : null;
      const shi = s ? heatIndex(s.temp, s.hum) : null, sn = shi != null ? nivel(shi) : null;
      const semana = Object.entries(days).slice(0, 7).map(([k, v]) => `<span style="color:${nivel(v.hi)[1] || "inherit"}">${k.slice(8)}: ${fmt(v.hi, 0)}</span>`).join(" · ");
      return `<div class="gppop"><b>${esc(n)}</b> · ${dayLabel(d, days ? Object.keys(days).indexOf(d) : 0)}<br>`
        + `Índice de calor máximo: <b style="color:${nv[1] || "inherit"}">${fmt(x.hi, 0)} °C · ${nv[2]}</b> hacia las ${x.hora}<br>`
        + `(temperatura ${fmt(x.tAt, 0)} °C con humedad ${fmt(x.rh, 0)} %)${nv[3] ? `<br><span class="sub">${nv[3]}</span>` : ""}<br>`
        + `Temperatura máxima ${fmt(x.t, 0)} °C · sensación térmica máxima ${fmt(x.at, 0)} °C (Open-Meteo)<br>`
        + `<span class="sub">Índice de calor máximo por día: ${semana}</span>`
        + (s ? `<br>Ahora en la estación <b>${esc(s.name)}</b> (${fmt(s.km, 0)} km): ${fmt(s.temp, 1)} °C, ${fmt(s.hum, 0)} % → índice de calor <b style="color:${sn?.[1] || "inherit"}">${fmt(shi, 0)} °C</b>${s.last ? ` <span class="sub">(${p2(new Date(s.last).getHours())}:${p2(new Date(s.last).getMinutes())})</span>` : ""}` : `<br><span class="sub">Sin estación con temperatura y humedad a menos de 40 km.</span>`)
        + `</div>`;
    }
    g.on("add", () => { ui(); paintMun(); box.hidden = false; timer = setInterval(() => { if (!document.hidden) paintMun(); }, 30 * 6e4); });
    g.on("remove", () => { clearInterval(timer); box.hidden = true; });
    return g;
  }

  // ---- Bulbo húmedo. Bands of temperature only (no danger classes: none are official)
  const BANDAS = [[30, "#3f007d"], [28, "#6a2c9c"], [26, "#8c4fb5"], [24, "#2b7bba"], [22, "#4fa3cf"], [20, "#86c5dd"], [16, "#bfe0e8"], [-99, "#e9f4f4"]];
  const banda = v => BANDAS.find(b => v >= b[0]);
  const QUE = `Es la temperatura más baja a la que el aire puede enfriar una superficie mojada, como la piel con sudor. <b>Mientras más alta, menos alivia sudar.</b>`;

  // opt: box, munFeatures, infoBtn
  function bulbo(map, opt = {}){
    GoesProd.css();
    const g = L.layerGroup(), box = opt.box, st = {day:0};
    const munL = L.geoJSON({type:"FeatureCollection", features:opt.munFeatures}, {style:{color:"#555", weight:.6, opacity:.5, fillOpacity:0}}).addTo(g);
    let timer = null;
    const ley = [...BANDAS].reverse().map(([v, c], i, a) => `<span class="gpk"><i style="background:${c}"></i>${i === 0 ? `menos de ${a[1][0]}` : i === a.length - 1 ? `${v} o más` : `${v}–${a[i + 1][0]}`}</span>`).join("");
    function ui(){
      box.innerHTML = `<div class="gp">
        <div class="gprow"><span><b>💧 Temperatura de bulbo húmedo · máximo del día por municipio</b> ${opt.infoBtn || ""}</span></div>
        <div class="gprow"><span>${QUE}</span></div>
        <div class="gprow"><span>Día:</span>${dayKeys().map((d, k) => `<button type="button" class="gpb" data-d="${k}" aria-pressed="${k === st.day}">${dayLabel(d, k)}</button>`).join("")}</div>
        <div class="gprow gpleg"><span>°C:</span>${ley}</div>
        <div class="gprow gpsum">Cargando…</div></div>`;
      box.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { st.day = +b.dataset.d; box.querySelectorAll("[data-d]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); paint(); });
    }
    async function paint(){
      const sum = box.querySelector(".gpsum");
      try {
        const fc = await forecast(), d = dayKeys()[st.day], vs = [];
        munL.eachLayer(l => { const n = l.feature.properties.n, x = fc[n]?.[d], b = x?.wb != null ? banda(x.wb) : null;
          l.setStyle({fillColor:b?.[1] || "#ccc", fillOpacity:b ? .6 : .05, color:"#555", weight:.8});
          l.bindPopup(() => popup(n, fc[n], d), {maxWidth:Math.min(300, map.getSize().x - 120), autoPanPaddingTopLeft:[56, 62]});
          if (b) vs.push([n, x]); });
        if (!vs.length) { sum.textContent = "Open-Meteo no entregó la temperatura de bulbo húmedo para ese día."; return; }
        vs.sort((a, b) => b[1].wb - a[1].wb);
        const alt = vs.filter(([, x]) => x.wb >= 30);
        sum.innerHTML = `<span>Los más altos: ${vs.slice(0, 5).map(([n, x]) => `<b>${esc(n)}</b> ${fmt(x.wb, 1)} °C (${x.wbHora})`).join(", ")}.<br>`
          + (alt.length ? `${alt.length} municipio(s) con 30 °C o más, cerca o por encima del límite medido en jóvenes sanos con calor húmedo (unos 30,5 °C).` : "Ninguno llega a 30 °C. El límite medido en jóvenes sanos con calor húmedo es de unos 30,5 °C.")
          + ` Por debajo también puede haber golpe de calor: el bulbo húmedo no cuenta el sol, el viento ni el esfuerzo.<br>`
          + `<span class="sub">Pronóstico del modelo Open-Meteo en la cabecera de cada municipio, no una medición (${p2(new Date(FC_AT).getHours())}:${p2(new Date(FC_AT).getMinutes())}). Toque un municipio para ver el detalle.</span></span>`;
      } catch (e) { sum.textContent = "No se pudo cargar el pronóstico de bulbo húmedo de Open-Meteo."; }
    }
    function popup(n, days, d){
      const x = days?.[d]; if (x?.wb == null) return `<b>${esc(n)}</b><br>Sin pronóstico de bulbo húmedo.`;
      return `<div class="gppop"><b>${esc(n)}</b> · ${dayLabel(d, Object.keys(days).indexOf(d))}<br>`
        + `Bulbo húmedo máximo: <b>${fmt(x.wb, 1)} °C</b> hacia las ${x.wbHora}<br>`
        + `A esa hora el aire está a ${fmt(x.wbT, 1)} °C con humedad de ${fmt(x.wbRh, 0)} %: evaporar sudor puede enfriar la piel mojada, como mucho, hasta ${fmt(x.wb, 1)} °C.<br>`
        + `Índice de calor máximo del día: <b>${fmt(x.hi, 0)} °C</b> (${nivel(x.hi)[2]})<br>`
        + `<span class="sub">Bulbo húmedo máximo por día: ${Object.entries(days).slice(0, 7).map(([k, v]) => `${k.slice(8)}: ${fmt(v.wb, 1)}`).join(" · ")}<br>Pronóstico Open-Meteo en la cabecera; en las veredas más altas es menor.</span></div>`;
    }
    g.on("add", () => { ui(); paint(); box.hidden = false; timer = setInterval(() => { if (!document.hidden) paint(); }, 30 * 6e4); });
    g.on("remove", () => { clearInterval(timer); box.hidden = true; });
    return g;
  }
  // both paint the municipios: turning one on turns the other off (after the click, so the layer list stays in step)
  function alternar(map, a, b){
    for (const [x, y] of [[a, b], [b, a]]) x.on("add", () => setTimeout(() => { if (map.hasLayer(x) && map.hasLayer(y)) map.removeLayer(y); }, 0));
  }
  window.Calor = {heatIndex, nivel, NIV, layer, bulbo, alternar};
})();
