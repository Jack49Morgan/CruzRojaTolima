// Calor: where it is hot now and in the next 7 days.
//  · Índice de calor (NOAA heat index, Rothfusz) per municipio from the Open-Meteo hourly forecast of temperature and
//    relative humidity (7 days, no key), coloured by the NOAA/NWS danger classes (current NWS chart: 80/90/103/125 °F = 26.7/32.2/39.4/51.7 °C), plus the
//    "sensación térmica" (apparent temperature) that Open-Meteo gives.
//  (The GOES-19 land surface temperature is its own layer under Capas > GOES, goes-productos.js.)
//  · Check against the nearest IDEAM / Davis station that reports temperature and humidity now.
// Used by index.html (Clima actual > Calor).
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

  let FC = null, FC_AT = 0;
  async function forecast(mun){
    if (FC && Date.now() - FC_AT < 55 * 6e4) return FC;
    const names = Object.keys(mun);
    const u = `${OM}?latitude=${names.map(n => mun[n][0]).join(",")}&longitude=${names.map(n => mun[n][1]).join(",")}`
      + "&hourly=temperature_2m,relative_humidity_2m,apparent_temperature&forecast_days=7&timezone=America%2FBogota";
    const j = [].concat(await (await fetch(u)).json());
    if (!j[0]?.hourly) throw new Error("sin pronóstico");
    FC = {}; FC_AT = Date.now();
    j.forEach((o, i) => { const h = o.hourly, days = {};
      h.time.forEach((t, k) => { const d = t.slice(0, 10), hi = heatIndex(h.temperature_2m[k], h.relative_humidity_2m[k]);
        const x = days[d] ||= {hi:-99, t:-99, at:-99}; if (hi > x.hi) Object.assign(x, {hi, hora:t.slice(11, 16), tAt:h.temperature_2m[k], rh:h.relative_humidity_2m[k]});
        x.t = Math.max(x.t, h.temperature_2m[k] ?? -99); x.at = Math.max(x.at, h.apparent_temperature[k] ?? -99); });
      FC[names[i]] = days; });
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

  // opt: box, munFeatures, mun ({name: [lat, lon, people]}), stations() -> [{name, lat, lon, temp, hum, last}], infoBtn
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
        const fc = await forecast(opt.mun), d = days()[st.day], hot = [];
        munL.eachLayer(l => { const n = l.feature.properties.n, x = fc[n]?.[d], nv = x ? nivel(x.hi) : null;
          l.setStyle({fillColor:nv?.[1] || "#ccc", fillOpacity:nv?.[1] ? .5 : .05, color:nv?.[1] || "#555", weight:nv?.[1] ? 1 : .6});
          l.bindPopup(() => popup(n, fc[n], d), {maxWidth:300});
          if (x && x.hi >= NIV[2][0]) hot.push([n, x]); });
        hot.sort((a, b) => b[1].hi - a[1].hi);
        const peligro = hot.filter(([, x]) => x.hi >= NIV[1][0]);
        sum.innerHTML = (peligro.length ? `<b style="color:#d32f2f">⚠ Peligro por calor (índice ≥ ${fmt(NIV[1][0], 1)} °C)</b> en ${peligro.length} municipio(s): ${peligro.map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)} °C`).join(", ")}.<br>` : `Ningún municipio llega a ${fmt(NIV[1][0], 1)} °C de índice de calor (Peligro) ese día.<br>`)
          + (hot.length > peligro.length ? `Precaución extrema (${fmt(NIV[2][0], 1)}–${fmt(NIV[1][0], 1)} °C): ${hot.filter(([, x]) => x.hi < NIV[1][0]).slice(0, 12).map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)}`).join(", ")}${hot.length - peligro.length > 12 ? "…" : ""}.<br>` : "")
          + `<span class="sub">Máximo del día del pronóstico Open-Meteo (${p2(new Date(FC_AT).getHours())}:${p2(new Date(FC_AT).getMinutes())}). Toque un municipio para ver la hora, la sensación térmica y la estación más cercana.</span>`;
      } catch (e) { sum.textContent = "No se pudo cargar el pronóstico de temperatura de Open-Meteo."; }
    }
    function popup(n, days, d){
      const x = days?.[d]; if (!x) return `<b>${esc(n)}</b><br>Sin pronóstico.`;
      const nv = nivel(x.hi), c = opt.mun[n], s = c ? nearestStation(opt.stations?.(), c[0], c[1]) : null;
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
  window.Calor = {heatIndex, nivel, NIV, layer};
})();
