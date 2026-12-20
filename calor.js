// Calor: where it is hot now and in the next 7 days.
//  · Índice de calor (NOAA heat index, Rothfusz) per municipio from the Open-Meteo hourly forecast of temperature and
//    relative humidity (7 days, no key), coloured by the NOAA/NWS danger classes (41 °C or more = Peligro), plus the
//    "sensación térmica" (apparent temperature) that Open-Meteo gives.
//  · Temperatura de la superficie (LST) from GOES-19 ABI-L2-LSTF, hourly, last 24 h (goes-productos.js / goes-datos branch).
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
  const NIV = [[54, "#7b1fa2", "Peligro extremo", "golpe de calor muy probable"], [41, "#d32f2f", "Peligro", "calambres y agotamiento probables; golpe de calor posible con actividad prolongada"],
    [32, "#f57c00", "Precaución extrema", "calambres y agotamiento posibles con actividad prolongada"], [27, "#fbc02d", "Precaución", "fatiga con exposición y actividad prolongadas"], [-99, null, "Normal", ""]];
  const nivel = hi => NIV.find(n => hi >= n[0]);
  const LST = [[20, "#2c7bb6"], [25, "#abd9e9"], [30, "#ffffbf"], [35, "#fdae61"], [40, "#f46d43"], [45, "#d73027"], [50, "#a50026"], [55, "#67001f"]];
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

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
    const st = {day:0, lst:false, lt:null};
    let idx = null, img = null, timer = null;
    const days = () => dayKeys();
    function ui(){
      box.innerHTML = `<div class="gp">
        <div class="gprow"><b>🌡️ Calor · índice de calor por municipio (7 días) y temperatura de la superficie GOES-19</b>${opt.infoBtn || ""}</div>
        <div class="gprow"><span>Día:</span>${days().map((d, k) => `<button type="button" class="gpb" data-d="${k}" aria-pressed="${k === st.day}">${dayLabel(d, k)}</button>`).join("")}</div>
        <div class="gprow gpleg">${NIV.slice(0, 4).reverse().map(([v, c, t]) => `<span class="gpk"><i style="background:${c}"></i>${t} (${v}${v === 54 ? "+" : "–" + NIV[NIV.findIndex(n => n[0] === v) - 1][0]} °C)</span>`).join("")}</div>
        <div class="gprow"><label><input type="checkbox" data-a="lst" ${st.lst ? "checked" : ""}> 🛰️ Temperatura de la superficie (GOES-19, cada hora)</label>
          <input type="range" class="gprange" data-a="lt" min="0" max="0" value="0" hidden aria-label="Hora de la imagen LST"></div>
        <div class="gprow gplst sub" hidden></div>
        <div class="gprow gpsum"></div></div>`;
      box.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { st.day = +b.dataset.d; box.querySelectorAll("[data-d]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); paintMun(); });
      box.querySelector("[data-a=lst]").onchange = e => { st.lst = e.target.checked; st.lt = null; paintLst(); };
      box.querySelector("[data-a=lt]").oninput = e => { st.lt = idx?.lst[+e.target.value]?.t; paintLst(); };
    }
    async function paintMun(){
      const sum = box.querySelector(".gpsum");
      try {
        const fc = await forecast(opt.mun), d = days()[st.day], hot = [];
        munL.eachLayer(l => { const n = l.feature.properties.n, x = fc[n]?.[d], nv = x ? nivel(x.hi) : null;
          l.setStyle({fillColor:nv?.[1] || "#ccc", fillOpacity:nv?.[1] ? .5 : .05, color:nv?.[1] || "#555", weight:nv?.[1] ? 1 : .6});
          l.bindPopup(() => popup(n, fc[n], d), {maxWidth:300});
          if (x && x.hi >= 32) hot.push([n, x]); });
        hot.sort((a, b) => b[1].hi - a[1].hi);
        const peligro = hot.filter(([, x]) => x.hi >= 41);
        sum.innerHTML = (peligro.length ? `<b style="color:#d32f2f">⚠ Peligro por calor (índice ≥ 41 °C)</b> en ${peligro.length} municipio(s): ${peligro.map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)} °C`).join(", ")}.<br>` : "Ningún municipio llega a 41 °C de índice de calor ese día.<br>")
          + (hot.length > peligro.length ? `Precaución extrema (32–41 °C): ${hot.filter(([, x]) => x.hi < 41).slice(0, 12).map(([n, x]) => `${esc(n)} ${fmt(x.hi, 0)}`).join(", ")}${hot.length - peligro.length > 12 ? "…" : ""}.<br>` : "")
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
    async function paintLst(){
      const rg = box.querySelector("[data-a=lt]"), info = box.querySelector(".gplst");
      rg.hidden = info.hidden = !st.lst;
      if (!st.lst) { if (img) g.removeLayer(img); return; }
      try {
        if (!idx || Date.now() - idx._at > 10 * 6e4) { idx = await GoesProd.loadIndex(GoesProd.LIVE, true); idx._at = Date.now(); }
        const L1 = idx.lst || []; if (!L1.length) throw new Error("sin LST");
        rg.max = L1.length - 1;
        // newest image with enough clear sky (LST is only measured without clouds); daytime is the useful one
        let k = st.lt ? L1.findIndex(f => f.t === st.lt) : -1;
        if (k < 0) { k = L1.length - 1; for (let j = L1.length - 1; j >= 0; j--) { const h = (+L1[j].t.slice(9, 11) + 19) % 24; if (h >= 10 && h <= 15) { k = j; break; } } }
        rg.value = k;
        const fr = L1[k], f = await GoesProd.field(idx, fr.t, "lst");
        if (!f) throw new Error("imagen");
        const cv = document.createElement("canvas"); cv.width = idx.nx; cv.height = idx.ny;
        const cx = cv.getContext("2d"), im = cx.createImageData(idx.nx, idx.ny), cols = LST.map(([v, c]) => [v, hex(c)]);
        let mx = -99, n = 0;
        for (let i = 0; i < f.length; i++) { const v = f[i] - 273.15; if (!isFinite(v)) continue; n++; if (v > mx) mx = v;
          let rgb = cols[0][1]; for (const [t, c] of cols) if (v >= t) rgb = c; im.data.set([...rgb, 190], i * 4); }
        cx.putImageData(im, 0, 0);
        if (!img) img = L.imageOverlay(cv.toDataURL(), GoesProd.bounds(idx), {pane:"calor", opacity:.85, interactive:false}); else img.setUrl(cv.toDataURL());
        img.addTo(g);
        const ms = GoesProd.keyMs(fr.t), lh = new Date(ms - 5 * 36e5);
        info.innerHTML = `Superficie a las ${p2(lh.getUTCHours())}:00 del ${p2(lh.getUTCDate())}/${p2(lh.getUTCMonth() + 1)} (hora Colombia): ${n ? `máximo ${fmt(mx, 0)} °C` : "todo cubierto de nubes"}. `
          + LST.map(([v, c]) => `<span class="gpk"><i style="background:${c}"></i>${v}</span>`).join("") + ` °C<br>Es la temperatura del suelo, los techos y la vegetación, no la del aire: al sol puede pasar de 50 °C. Solo se mide sin nubes (huecos = nubes).`;
      } catch (e) { info.textContent = "La temperatura de la superficie GOES aún no está disponible."; if (img) g.removeLayer(img); }
    }
    g.on("add", () => { ui(); paintMun(); paintLst(); box.hidden = false; timer = setInterval(() => { if (!document.hidden) { paintMun(); if (st.lst) paintLst(); } }, 30 * 6e4); });
    g.on("remove", () => { clearInterval(timer); box.hidden = true; });
    return g;
  }
  window.Calor = {heatIndex, nivel, NIV, layer};
})();
