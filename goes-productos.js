// GOES ABI L2 products over Tolima: estimated rain, cloud-top height and phase, water vapour, precipitable water,
// CAPE / lifted index, GLM lightning, land surface temperature, and a storm-severity indicator per municipio.
// Data: grayscale PNGs on a 0.02° lat/lon grid + index.json, made by tools/goes_productos.py:
//   live (GOES-19): .github/workflows/goes-productos.yml every 5 min on the branch goes-datos (last 6 h; LST 24 h)
//   Simulacro Combeima 2021 (GOES-16): data/simulacro/combeima-2021/goes-productos/
// Pixel byte -> value = b + (byte - 1) * a (index.json "enc"), byte 0 = no data.
// Used by index.html (Clima actual > Nubes, lluvia y tormentas GOES-19; calor.js for the LST) and simulacro.html.
(function(){
  "use strict";
  const LIVE = "https://raw.githubusercontent.com/jack49morgan/cruzrojatolima/goes-datos/";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const fmt = (v, d = 0) => v == null || !isFinite(v) ? "—" : v.toFixed(d).replace(".", ",");
  const p2 = n => String(n).padStart(2, "0");
  const keyMs = k => Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8), +k.slice(9, 11), +k.slice(11, 13));
  const bog = ms => { const d = new Date(ms - 5 * 36e5); return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
  const ago = ms => { const m = Math.round((Date.now() - ms) / 6e4); return m < 90 ? `hace ${m} min` : `hace ${(m / 60).toFixed(1).replace(".0", "").replace(".", ",")} h`; };

  // GOES auto-estimator (Vicente, Scofield y Menzel 1998, NOAA/NESDIS): rain rate from the band 13 cloud-top temperature.
  // NOAA retired the open RRQPE product on 2 Nov 2026, so the live map estimates rain this way (warmer than −23 °C = 0).
  const autoEst = tb => tb == null || !isFinite(tb) || tb > 250 ? 0 : Math.min(72, 1.1183e11 * Math.exp(-3.6382e-2 * Math.pow(tb, 1.2)));

  // ---- products shown on the map
  const bins = (list, unit) => list.map(([min, color, t]) => ({min, color, t: t || ""}));
  const P = {
    lluvia:{n:"🌧️ Lluvia por satélite", u:"mm/h", src:["rr", "tb"], bins:bins([[0.5, "#bfe3ff", "0,5–2"], [2, "#6fb6f2", "2–5"], [5, "#2f7fd0", "5–10"], [10, "#1b3fa0", "10–20"], [20, "#7a2aa8", "20–40"], [40, "#d01c8b", "> 40"]]),
      txt:"Cuánta lluvia cae por hora según el satélite. Con GOES-19 se estima por lo fría que está la cima de la nube (algoritmo auto-estimador de NOAA); en 2021 es el producto RRQPE de NOAA. Es orientativo: puede exagerar bajo nubes altas que no llueven y no ver lluvias débiles de nubes bajas."},
    ht:{n:"☁️ Altura de las nubes", u:"km", src:["ht"], bins:bins([[0.1, "#c9c9c9", "< 3 bajas"], [3, "#9ecae1", "3–6 medias"], [6, "#4292c6", "6–9"], [9, "#fdd835", "9–12 altas"], [12, "#fb8c00", "12–15"], [15, "#d81b60", "> 15 tormenta muy alta"]]),
      txt:"Altura de la cima de las nubes sobre el nivel del mar (producto ACHA de NOAA, píxel de 10 km). Una nube que sube a más de 12 km sobre el Tolima es una tormenta profunda; si crece rápido de una imagen a la siguiente, la tormenta se está fortaleciendo."},
    ph:{n:"❄️ Fase de la cima", u:"", src:["ph"], cats:[[1, "#4fc3f7", "Agua líquida"], [2, "#26a69a", "Agua superenfriada"], [3, "#ffca28", "Mixta (agua y hielo)"], [4, "#e040fb", "Hielo"], [5, "#9e9e9e", "Sin clasificar"]],
      txt:"Si la cima de la nube es agua o hielo (producto ACTP de NOAA). Las tormentas fuertes tienen la cima de hielo; las nubes de agua líquida dan, a lo sumo, lloviznas."},
    wv:{n:"💨 Vapor de agua", u:"°C", src:["w8"], wv:true,
      txt:"Imagen en las bandas de vapor de agua: no muestra el suelo sino la humedad del aire en capas altas (banda 8, unos 6 a 10 km), medias (banda 9) o bajas-medias (banda 10, unos 3 a 6 km). Blanco y azul = aire húmedo o nubes altas; naranja y café = aire seco. Sirve para ver de dónde llega la humedad y los remolinos que organizan las lluvias, también donde no hay nubes."},
    tpw:{n:"💧 Agua precipitable", u:"mm", src:["tpw"], bins:bins([[0.1, "#d7b98e", "< 20 seco"], [20, "#f0e3b0", "20–30"], [30, "#b6e3a8", "30–40"], [40, "#5ab4ac", "40–50"], [50, "#2166ac", "50–60 muy húmedo"], [60, "#542788", "> 60"]]),
      txt:"Toda el agua en forma de vapor que hay en la columna de aire sobre un punto, expresada en mm (producto TPW de NOAA, píxel de 10 km). Solo se mide donde no hay nubes. Más de 50 mm en el Tolima es aire muy cargado: si se forma una tormenta, puede dejar aguaceros intensos."},
    cape:{n:"⚡ Inestabilidad (CAPE)", u:"J/kg", src:["cape"], bins:bins([[0.1, "#e8f5e9", "< 250"], [250, "#c5e1a5", "250–500"], [500, "#fff176", "500–1000"], [1000, "#ffb74d", "1000–1500"], [1500, "#f4511e", "1500–2500"], [2500, "#b71c1c", "> 2500 muy inestable"]]),
      txt:"Energía disponible para que el aire suba y forme tormentas (CAPE, producto DSI de NOAA, píxel de 10 km; solo donde no hay nubes). Más de 1000 J/kg favorece tormentas fuertes por la tarde; con índice de elevación (LI) negativo, aún más."},
    tormenta:{n:"⛈️ Indicador de tormenta", u:"", src:["tb", "rr"],
      txt:"Indicador propio, orientativo, por municipio. Suma puntos por: topes de nube muy fríos (menos de −52 °C: 1 punto; menos de −65 °C: 2), rayos GLM en los últimos 30 minutos (1 o más: 1; 10 o más: 2), lluvia estimada (más de 8 mm/h: 1; más de 20 mm/h: 2), agua precipitable de más de 50 mm (1) y CAPE de más de 1500 J/kg (1) en la última hora. 2–3 puntos = tormenta posible, 4–5 = tormenta fuerte, 6 o más = tormenta severa. No reemplaza las alertas del IDEAM."},
  };
  const ORDER = ["lluvia", "ht", "ph", "wv", "tpw", "cape", "tormenta"];
  const STORM = [[6, "#c62828", "Tormenta severa"], [4, "#ef6c00", "Tormenta fuerte"], [2, "#f9a825", "Tormenta posible"], [0, null, "Sin tormenta"]];
  const stormLevel = s => STORM.find(x => s >= x[0]);
  const WV_STOPS = [[195, [0, 60, 130]], [215, [30, 140, 200]], [228, [120, 200, 230]], [238, [245, 245, 245]], [246, [170, 170, 170]], [252, [140, 100, 60]], [262, [215, 120, 40]], [275, [120, 50, 0]]];
  function wvColor(tb){ if (tb <= WV_STOPS[0][0]) return WV_STOPS[0][1];
    for (let i = 1; i < WV_STOPS.length; i++) if (tb <= WV_STOPS[i][0]) { const [t0, c0] = WV_STOPS[i - 1], [t1, c1] = WV_STOPS[i], f = (tb - t0) / (t1 - t0); return c0.map((c, k) => Math.round(c + (c1[k] - c) * f)); }
    return WV_STOPS.at(-1)[1]; }
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  // ---- data
  async function loadIndex(base, live){
    const r = await fetch(base + "index.json" + (live ? "?t=" + Math.floor(Date.now() / 6e4) : ""), {cache:"no-store"});
    if (!r.ok) throw new Error("index " + r.status);
    const idx = await r.json();
    idx.base = base; idx.live = !!live;
    idx.path = (t, p) => p === "lst" ? `${base}lst/${t}.png` : live ? `${base}f/${t}/${p}.png` : `${base}${t}/${p}.png`;
    idx.frames.forEach(f => f.ms = keyMs(f.t));
    (idx.lst || []).forEach(f => f.ms = keyMs(f.t));
    idx.cache = new Map();
    return idx;
  }
  async function field(idx, t, p){
    if (p !== "lst" && !idx.frames.find(f => f.t === t)?.p.includes(p)) return null;
    const k = t + "/" + p;
    if (idx.cache.has(k)) return idx.cache.get(k);
    const job = (async () => {
      const r = await fetch(idx.path(t, p)); if (!r.ok) return null;
      const bm = await createImageBitmap(await r.blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
      const cv = document.createElement("canvas"); cv.width = idx.nx; cv.height = idx.ny;
      const cx = cv.getContext("2d", {willReadFrequently:true}); cx.drawImage(bm, 0, 0);
      const a = cx.getImageData(0, 0, idx.nx, idx.ny).data, e = idx.enc[p], out = new Float32Array(idx.nx * idx.ny);
      for (let i = 0; i < out.length; i++) out[i] = a[i * 4] ? e.b + (a[i * 4] - 1) * e.a : NaN;
      return out;
    })().catch(() => null);
    idx.cache.set(k, job);
    if (idx.cache.size > 400) idx.cache.delete(idx.cache.keys().next().value);
    return job;
  }
  const cellOf = (idx, lat, lon) => { const [W, , , N] = idx.bbox, c = Math.floor((lon - W) / idx.step), r = Math.floor((N - lat) / idx.step);
    return c < 0 || r < 0 || c >= idx.nx || r >= idx.ny ? -1 : r * idx.nx + c; };
  const cellLL = (idx, i) => [idx.bbox[3] - (Math.floor(i / idx.nx) + .5) * idx.step, idx.bbox[0] + (i % idx.nx + .5) * idx.step];
  // rain: RRQPE where the frame has it, else the auto-estimator from band 13
  async function rainField(idx, t){
    const rr = await field(idx, t, "rr"); if (rr) return {f:rr, est:false};
    const tb = await field(idx, t, "tb"); if (!tb) return null;
    return {f:tb.map(autoEst), est:true};
  }
  async function productField(idx, t, prod, band = "w8"){
    if (prod === "lluvia") return (await rainField(idx, t))?.f || null;
    if (prod === "wv") return field(idx, t, band);
    return field(idx, t, P[prod].src[0]);
  }
  function paint(idx, prod, f){
    const cv = document.createElement("canvas"); cv.width = idx.nx; cv.height = idx.ny;
    const cx = cv.getContext("2d"), img = cx.createImageData(idx.nx, idx.ny), d = P[prod];
    const binsRgb = d.bins?.map(b => ({min:b.min, rgb:hex(b.color)})), cats = d.cats && Object.fromEntries(d.cats.map(([v, c]) => [v, hex(c)]));
    for (let i = 0; i < f.length; i++) { const v = f[i]; if (!isFinite(v)) continue;
      let rgb = null, al = 200;
      if (d.wv) { rgb = wvColor(v); al = 215; }
      else if (cats) { rgb = cats[Math.round(v)]; }
      else if (binsRgb) { for (const b of binsRgb) if (v >= b.min) rgb = b.rgb; }
      if (!rgb) continue;
      img.data.set([rgb[0], rgb[1], rgb[2], al], i * 4); }
    cx.putImageData(img, 0, 0);
    return cv.toDataURL();
  }
  const bounds = idx => [[idx.bbox[1], idx.bbox[0]], [idx.bbox[3], idx.bbox[2]]];

  function legendHtml(prod, band){
    const d = P[prod];
    let sw = "";
    if (d.bins) sw = d.bins.map(b => `<span class="gpk"><i style="background:${b.color}"></i>${esc(b.t)}</span>`).join("");
    else if (d.cats) sw = d.cats.map(([, c, t]) => `<span class="gpk"><i style="background:${c}"></i>${esc(t)}</span>`).join("");
    else if (d.wv) sw = `<span class="gpk"><i style="background:linear-gradient(90deg,#003c82,#1e8cc8,#f5f5f5)"></i>húmedo / nubes altas</span><span class="gpk"><i style="background:linear-gradient(90deg,#aaa,#d77828,#783200)"></i>aire seco</span>`;
    else if (prod === "tormenta") sw = STORM.slice(0, 3).map(([, c, t]) => `<span class="gpk"><i style="background:${c}"></i>${t}</span>`).join("");
    return `<div class="gprow gpleg"><b>${esc(d.n)}${d.u ? ` (${d.u})` : ""}</b> ${sw}</div><div class="gprow sub">${esc(d.txt)}</div>`;
  }

  // ---- storm indicator per municipio (cells assigned once)
  function munIndex(idx, feats){
    if (idx._mun && idx._munF === feats) return idx._mun;
    const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    const fs = feats.map(f => { const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      let w = 180, e = -180, s = 90, n = -90; for (const p of polys) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      return {polys, w, e, s, n}; });
    const m = new Int16Array(idx.nx * idx.ny).fill(-1);
    for (let i = 0; i < m.length; i++) { const [lat, lon] = cellLL(idx, i);
      for (let k = 0; k < fs.length; k++) { const f = fs[k]; if (lon < f.w || lon > f.e || lat < f.s || lat > f.n) continue;
        if (f.polys.some(p => inRing(lon, lat, p[0]) && !p.slice(1).some(h => inRing(lon, lat, h)))) { m[i] = k; break; } } }
    idx._mun = m; idx._munF = feats; return m;
  }
  const flashesUpTo = (idx, ms, mins = 30) => idx.frames.filter(f => f.ms <= ms && f.ms > ms - mins * 6e4 && f.r).flatMap(f => f.r.map(([la, lo]) => [la, lo, f.ms]));
  async function storm(idx, t, feats){
    const fr = idx.frames.find(f => f.t === t); if (!fr) return null;
    const m = munIndex(idx, feats), K = feats.length;
    const S = Array.from({length:K}, () => ({tb:Infinity, rain:0, ht:0, rayos:0, tpw:null, cape:null}));
    const [tb, rain, ht] = await Promise.all([field(idx, t, "tb"), rainField(idx, t), field(idx, t, "ht")]);
    for (let i = 0; i < m.length; i++) { const k = m[i]; if (k < 0) continue; const s = S[k];
      if (tb && isFinite(tb[i]) && tb[i] < s.tb) s.tb = tb[i];
      if (rain && rain.f[i] > s.rain) s.rain = rain.f[i];
      if (ht && ht[i] > s.ht) s.ht = ht[i]; }
    // clear-sky products: the highest value in the last hour
    const recent = idx.frames.filter(f => f.ms <= fr.ms && f.ms > fr.ms - 65 * 6e4);
    for (const f of recent) { const [tp, cp] = await Promise.all([field(idx, f.t, "tpw"), field(idx, f.t, "cape")]);
      for (let i = 0; i < m.length; i++) { const k = m[i]; if (k < 0) continue; const s = S[k];
        if (tp && isFinite(tp[i])) s.tpw = Math.max(s.tpw ?? 0, tp[i]); if (cp && isFinite(cp[i])) s.cape = Math.max(s.cape ?? 0, cp[i]); } }
    const fl = flashesUpTo(idx, fr.ms);
    for (const [la, lo] of fl) { const i = cellOf(idx, la, lo); if (i >= 0 && m[i] >= 0) S[m[i]].rayos++; }
    const noGlm = !recent.some(f => f.r);
    for (const s of S) {
      s.pts = (s.tb < 208 ? 2 : s.tb < 221 ? 1 : 0) + (s.rayos >= 10 ? 2 : s.rayos >= 1 ? 1 : 0) + (s.rain >= 20 ? 2 : s.rain >= 8 ? 1 : 0)
        + (s.tpw >= 50 ? 1 : 0) + (s.cape >= 1500 ? 1 : 0);
      s.level = stormLevel(s.pts);
    }
    return {S, est:rain?.est, noGlm};
  }

  // values at a point, for popups
  async function valuesAt(idx, t, lat, lon){
    const i = cellOf(idx, lat, lon); if (i < 0) return null;
    const fr = idx.frames.find(f => f.t === t); if (!fr) return null;
    const near = async p => { const f = await field(idx, t, p); if (!f) return null;   // 3×3 cells: the strongest nearby value
      let best = NaN; for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) { const j = i + dr * idx.nx + dc; if (j >= 0 && j < f.length && isFinite(f[j])) best = isFinite(best) ? (p === "tb" || p.startsWith("w") ? Math.min(best, f[j]) : Math.max(best, f[j])) : f[j]; }
      return isFinite(best) ? best : null; };
    const o = {}; for (const p of ["tb", "rr", "ht", "ph", "tpw", "cape", "li", "w8", "w10"]) o[p] = await near(p);
    o.rain = o.rr ?? (o.tb != null ? autoEst(o.tb) : null); o.est = o.rr == null;
    o.rayos = flashesUpTo(idx, fr.ms).filter(([la, lo]) => Math.abs(la - lat) < .09 && Math.abs(lo - lon) < .09).length;
    return o;
  }
  const PH = {0:"despejado", 1:"agua líquida", 2:"agua superenfriada", 3:"mixta", 4:"hielo", 5:"sin clasificar"};
  function valuesHtml(o, sat){
    if (!o) return "";
    const C = k => k == null ? "—" : fmt(k - 273.15, 0) + " °C";
    return `<div class="gppop"><b>🛰️ ${esc(sat)} en este punto</b><br>`
      + `Lluvia ${o.est ? "estimada" : "(RRQPE)"}: <b>${fmt(o.rain, o.rain < 10 ? 1 : 0)} mm/h</b><br>`
      + (o.tb != null || o.ht != null || o.ph != null ? `Cima de la nube: ${[o.tb != null ? C(o.tb) : "", o.ht != null ? `${fmt(o.ht, 1)} km de altura` : "", o.ph != null ? PH[Math.round(o.ph)] || "" : ""].filter(Boolean).join(" · ")}<br>` : "Sin nubes medidas<br>")
      + (o.w8 != null ? `Vapor de agua: alto ${C(o.w8)} · bajo ${C(o.w10)}<br>` : "")
      + `Agua precipitable: ${o.tpw != null ? fmt(o.tpw, 0) + " mm" : "— (solo sin nubes)"} · CAPE: ${o.cape != null ? fmt(o.cape, 0) + " J/kg" : "—"}${o.li != null ? ` · LI ${fmt(o.li, 1)}` : ""}<br>`
      + `Rayos a menos de 10 km (30 min): <b>${o.rayos}</b></div>`;
  }

  const CSS = `.gp{flex-basis:100%;display:flex;flex-direction:column;gap:4px;font-size:12px}.gp .gprow{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.gp .gpb{border:1px solid #c9ced6;background:#fff;color:#222;border-radius:999px;padding:2px 9px;font:inherit;font-size:12px;cursor:pointer}
.gp .gpb[aria-pressed=true]{background:#0b2a5b;color:#fff;border-color:#0b2a5b}.gp .gprange{flex:1;min-width:140px;accent-color:#0b2a5b}
.gp .sub{opacity:.8}.gpk{display:inline-flex;align-items:center;gap:3px;margin-right:6px;white-space:nowrap}.gpk i{display:inline-block;width:14px;height:10px;border-radius:2px;border:1px solid rgba(0,0,0,.25)}
.gp .gpwhen{font-weight:600}.gppop{font-size:12px;line-height:1.35}.gpbolt{background:#ffd21f;border:1px solid #3a2a00;border-radius:50%}`;
  let cssDone = false;
  const css = () => { if (cssDone) return; cssDone = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s); };

  // ---- tablero layer: product buttons, time slider over the last 6 h, play, lightning, storm indicator per municipio
  // opt: box (element), munFeatures (GeoJSON features with properties.n), infoBtn (html), pane
  function layer(map, opt = {}){
    css();
    if (!map.getPane("goesp")) { map.createPane("goesp"); map.getPane("goesp").style.zIndex = 395; map.getPane("goesp").style.pointerEvents = "none"; }
    const g = L.layerGroup(), box = opt.box, rend = L.canvas({pane:"goesp", padding:.3});
    const st = {prod:"lluvia", band:"w8", t:null, live:true, rayos:true};
    let idx = null, img = null, munL = null, timer = null, play = null, run = 0;
    function ui(){
      const fr = idx?.frames || [];
      box.innerHTML = `<div class="gp">
        <div class="gprow"><b>🛰️ Nubes, lluvia y tormentas · GOES-19</b>${opt.infoBtn || ""}</div>
        <div class="gprow">${ORDER.map(k => `<button type="button" class="gpb" data-p="${k}" aria-pressed="${k === st.prod}">${P[k].n}</button>`).join("")}</div>
        <div class="gprow gpwv" ${st.prod === "wv" ? "" : "hidden"}><span>Capa:</span>${[["w8", "Alta (banda 8)"], ["w9", "Media (banda 9)"], ["w10", "Baja (banda 10)"]].map(([b, t]) => `<button type="button" class="gpb" data-b="${b}" aria-pressed="${b === st.band}">${t}</button>`).join("")}</div>
        <div class="gprow"><span>Hora:</span><input type="range" class="gprange" min="0" max="${Math.max(0, fr.length - 1)}" step="1" value="${fr.length - 1}" aria-label="Imagen GOES">
          <button type="button" class="gpb" data-a="play" title="Ver el movimiento">▶</button><button type="button" class="gpb" data-a="now">Ahora</button>
          <label><input type="checkbox" data-a="rayos" ${st.rayos ? "checked" : ""}> ⚡ Rayos (30 min)</label></div>
        <div class="gprow gpwhen"></div><div class="gpleyenda"></div><div class="gprow gpsum"></div></div>`;
      box.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { st.prod = b.dataset.p; box.querySelectorAll("[data-p]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
        box.querySelector(".gpwv").hidden = st.prod !== "wv"; draw(); });
      box.querySelectorAll("[data-b]").forEach(b => b.onclick = () => { st.band = b.dataset.b; box.querySelectorAll("[data-b]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); draw(); });
      const rg = box.querySelector(".gprange");
      rg.oninput = () => { stop(); st.t = idx.frames[+rg.value]?.t; st.live = +rg.value >= idx.frames.length - 1; draw(); };
      box.querySelector("[data-a=now]").onclick = () => { stop(); st.live = true; draw(); };
      box.querySelector("[data-a=rayos]").onchange = e => { st.rayos = e.target.checked; draw(); };
      box.querySelector("[data-a=play]").onclick = ev => {
        if (play) { stop(); return; }
        ev.target.textContent = "⏸"; let i = st.live ? 0 : +rg.value;
        play = setInterval(() => { i = (i + 1) % idx.frames.length; st.t = idx.frames[i].t; st.live = false; draw(); }, 900); };
    }
    function stop(){ clearInterval(play); play = null; const b = box.querySelector("[data-a=play]"); if (b) b.textContent = "▶"; }
    async function draw(){
      if (!idx || !idx.frames.length) return;
      const my = ++run;
      let fr = st.live ? idx.frames.at(-1) : idx.frames.find(f => f.t === st.t) || idx.frames.at(-1);
      // live: the newest image that already has this product (height and stability come out a few minutes after band 13)
      const need = st.prod === "lluvia" || st.prod === "tormenta" ? "tb" : st.prod === "wv" ? st.band : P[st.prod].src[0];
      if (st.live && !fr.p.includes(need) && !fr.p.includes("rr")) fr = [...idx.frames].reverse().find(f => f.p.includes(need)) || fr;
      st.t = fr.t;
      const rg = box.querySelector(".gprange"); rg.max = idx.frames.length - 1; rg.value = idx.frames.indexOf(fr);
      box.querySelector(".gpwhen").textContent = `Imagen de las ${bog(fr.ms)} hora Colombia (${ago(fr.ms)})${st.live ? " · la más reciente" : ""} · ${idx.frames.indexOf(fr) + 1}/${idx.frames.length}`;
      box.querySelector(".gpleyenda").innerHTML = legendHtml(st.prod, st.band);
      // preload the next frame while playing
      const nx = idx.frames[(idx.frames.indexOf(fr) + 1) % idx.frames.length]; if (play && nx) productField(idx, nx.t, st.prod, st.band);
      let url = null, sum = "";
      if (st.prod === "tormenta") {
        const r = opt.munFeatures ? await storm(idx, fr.t, opt.munFeatures) : null; if (my !== run) return;
        if (r) {
          if (!munL) munL = L.geoJSON({type:"FeatureCollection", features:opt.munFeatures}, {pane:"goesp", interactive:false, renderer:rend});
          let k = 0; munL.eachLayer(l => { const s = r.S[k++]; l.setStyle({color:s.level[1] || "#666", weight:s.level[1] ? 2 : .5, opacity:s.level[1] ? .9 : .3, fillColor:s.level[1] || "#000", fillOpacity:s.level[1] ? .45 : 0}); });
          const hits = r.S.map((s, k) => [opt.munFeatures[k].properties.n, s]).filter(([, s]) => s.pts >= 2).sort((a, b) => b[1].pts - a[1].pts);
          sum = hits.length ? hits.slice(0, 8).map(([n, s]) => `<span><b style="color:${s.level[1]}">${esc(s.level[2])}</b> ${esc(n)} (${s.pts} pts: tope ${isFinite(s.tb) ? fmt(s.tb - 273.15, 0) + " °C" : "—"}, ${s.rayos} rayos, ${fmt(s.rain, 0)} mm/h${s.tpw != null ? `, ${fmt(s.tpw, 0)} mm agua` : ""})</span>`).join("<br>")
            : "Ningún municipio con señales de tormenta en esta imagen.";
          if (r.noGlm) sum += `<br><span class="sub">Rayos GLM aún sin leer para esta hora.</span>`;
        }
      } else {
        const f = await productField(idx, fr.t, st.prod, st.band); if (my !== run) return;
        url = f ? paint(idx, st.prod, f) : null;
        if (!f) sum = st.prod === "tpw" || st.prod === "cape" ? "Sin dato en esta imagen (solo se mide donde no hay nubes)." : "Esta imagen aún no tiene este producto; pruebe la anterior.";
        else if (st.prod === "lluvia") { let mx = 0, n = 0; for (let i = 0; i < f.length; i++) { if (f[i] > mx) mx = f[i]; if (f[i] >= 10) n++; }
          sum = mx >= .5 ? `Máximo ${fmt(mx, 0)} mm/h en la zona; ${n ? `${Math.round(n * 4)} km² con más de 10 mm/h` : "sin aguaceros fuertes"}.` : "Sin lluvia apreciable en la zona."; }
      }
      if (url) { if (!img) img = L.imageOverlay(url, bounds(idx), {pane:"goesp", opacity:.8, interactive:false}).addTo(g); else { img.setUrl(url); if (!g.hasLayer(img)) img.addTo(g); } }
      else if (img) g.removeLayer(img);
      if (munL) { if (st.prod === "tormenta") munL.addTo(g); else g.removeLayer(munL); }
      // lightning of the last 30 min up to this image
      g.eachLayer(l => { if (l._gpBolt) g.removeLayer(l); });
      if (st.rayos) { const fl = flashesUpTo(idx, fr.ms);
        for (const [la, lo, ms] of fl) { const a = (fr.ms - ms) / 18e5;
          const m = L.circleMarker([la, lo], {renderer:rend, radius:3.2, color:"#3a2a00", weight:1, fillColor:"#ffd21f", fillOpacity:1 - .6 * a, opacity:1 - .5 * a, interactive:false}); m._gpBolt = true; m.addTo(g); }
        sum += `${sum ? "<br>" : ""}⚡ ${fl.length} rayos GLM en los 30 min hasta esta imagen.`; }
      const gen = idx.gen ? Date.parse(idx.gen) : null;
      sum += `<br><span class="sub">Copia GOES-19 actualizada ${gen ? ago(gen) : "—"}. Toque el mapa para ver los valores en un punto.</span>`
        + (gen && Date.now() - gen > 40 * 6e4 ? `<br><span style="color:#b35900;font-weight:600">⚠ Los datos GOES llevan ${ago(gen).replace("hace ", "")} sin actualizarse.</span>` : "");
      box.querySelector(".gpsum").innerHTML = sum;
    }
    async function refresh(){
      try { const n = await loadIndex(window.GoesProd.LIVE, true); if (idx) n.cache = idx.cache, n._mun = idx._mun, n._munF = idx._munF; idx = n;
        if (!box.querySelector(".gp")) ui(); draw(); }
      catch (e) { if (!box.querySelector(".gp")) box.innerHTML = `<div class="gp"><div class="gprow"><b>🛰️ Nubes, lluvia y tormentas · GOES-19</b>${opt.infoBtn || ""}</div><div class="gprow gpsum"></div></div>`;
        box.querySelector(".gpsum").textContent = "Todavía no hay datos GOES (la copia se crea cada 5 minutos). Se intentará de nuevo."; }
      box.hidden = false;
    }
    const click = async e => {
      if (!idx || !st.t) return;
      const o = await valuesAt(idx, st.t, e.latlng.lat, e.latlng.lng); if (!o) return;
      L.popup({maxWidth:300}).setLatLng(e.latlng).setContent(valuesHtml(o, `GOES-19 · ${bog(keyMs(st.t))}`)).openOn(map);
    };
    g.on("add", () => { box.innerHTML = "Cargando productos GOES…"; box.hidden = false; refresh(); timer = setInterval(() => { if (!document.hidden) refresh(); }, 5 * 6e4); map.on("contextmenu", click); map.on("click", click); });
    g.on("remove", () => { clearInterval(timer); stop(); map.off("click", click); map.off("contextmenu", click); box.hidden = true; if (map.hasLayer(rend)) map.removeLayer(rend); });
    return g;
  }

  window.GoesProd = {LIVE, P, layer, ORDER, STORM, autoEst, keyMs, loadIndex, field, productField, rainField, paint, bounds, legendHtml, storm, valuesAt, valuesHtml, cellOf, css};
})();
