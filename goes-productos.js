// GOES-19 (GOES East) products over Tolima from NOAA, shown as NOAA publishes them: cloud-top height (ACHA) and phase
// (ACTP), sunlight at the ground (DSR), water vapour bands 8/9/10 (CMIP), total precipitable water (TPW), CAPE and lifted index (DSI), land surface
// temperature (LST, hourly), rain rate (Enterprise Rainfall Rate) and GLM lightning. Only official products: nothing is estimated or combined here
// (Jack 2026-12-20: "we have to always show official info, we can't make things up or improvise models").
// Data: grayscale PNGs on a 0.02° lat/lon grid + index.json, made by tools/goes_productos.py:
//   live (GOES-19): .github/workflows/goes-productos.yml every 5 min on the branch goes-datos (last 24 h, every 10 min)
//   "ht2" = the same height at 2 km (ACHA2KMF), only for the 3D clouds (nubes3d.js)
//   Simulación Combeima 2021 (GOES-16, also NOAA's RRQPE rain rate): data/simulacro/combeima-2021/goes-productos/
// Pixel byte -> value = b + (byte - 1) * a (index.json "enc"), byte 0 = no data.
// Used by index.html (Capas > GOES, one layer per product, one shared time bar over 24 h; lluvia3d.js follows the same
// time bar) and simulacion.html.
(function(){
  "use strict";
  const LIVE = "https://raw.githubusercontent.com/jack49morgan/cruzrojatolima/goes-datos/";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const fmt = (v, d = 0) => v == null || !isFinite(v) ? "—" : v.toFixed(d).replace(".", ",");
  const p2 = n => String(n).padStart(2, "0");
  const keyMs = k => Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8), +k.slice(9, 11), +k.slice(11, 13));
  const bog = ms => { const d = new Date(ms - 5 * 36e5); return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
  const ago = ms => { const m = Math.round((Date.now() - ms) / 6e4); return m < 90 ? `hace ${m} min` : `hace ${(m / 60).toFixed(1).replace(".0", "").replace(".", ",")} h`; };


  // ---- products: only NOAA's own products, shown as published (just regridded to 0.02°). No estimates or indices of ours.
  const bins = list => list.map(([min, color, t]) => ({min, color, t: t || ""}));
  const WVTXT = " No muestra el suelo sino la humedad del aire: blanco y azul = aire húmedo o nubes altas; naranja y café = aire seco. También es visible donde no hay nubes. Es la imagen de la banda tal como la publica NOAA (producto CMIP), solo con una escala de colores.";
  const P = {
    // Rain rate, live: NOAA's Enterprise Rainfall Rate, official replacement of the RRQPE below. Same classes as the
    // drops of the 3D view (gotas3d.js CLASES), in stronger colours: the light blues there look like rivers on the IGAC base map.
    tasa:{n:"🌧️ Lluvia por satélite cada 10 min", u:"mm/h", src:["rr2"], bins:bins([[0.5, "#3d9bff", "0,5–2"], [2, "#1764e0", "2–5"], [5, "#2b2bb0", "5–10"], [10, "#7a1fc2", "10–20"], [20, "#c2189a", "20–40"], [40, "#e8262a", "40 o más"]]),
      prod:"ABI-L2-FLDK-RRQPE-AWIPS (Enterprise Rainfall Rate)", txt:"Intensidad de la lluvia en cada punto, en mm por hora, según la estimación de NOAA desde el satélite (píxel de 2 km, cada 10 min). Sin color = menos de 0,5 mm/h. No es una medición en el suelo: puede tener errores o desplazarse algunos kilómetros, sobre todo en la montaña y con nubes bajas. Compárela con las estaciones."},
    // Sunlight reaching the ground (Jack 2026-12-29). By day only: at night NOAA has no value and the picture is taken off.
    // The ranges are only colours: there are no official classes for W/m².
    dsr:{n:"🌞 Radiación solar en el suelo", u:"W/m²", src:["dsr"], dia:true, bins:bins([[0, "#5b6b8c", "menos de 100"], [100, "#93a9c9", "100–200"], [200, "#fff0a8", "200–400"], [400, "#ffd23f", "400–600"], [600, "#ffa21f", "600–800"], [800, "#ec5a13", "800–1000"], [1000, "#a8121b", "1000 o más"]]),
      prod:"ABI-L2-DSRF (Downward Shortwave Radiation: Surface)", txt:"Radiación solar que llega al suelo en ese momento, en vatios por metro cuadrado, según NOAA (píxel de 2 km, cada 10 min, solo de día). Las nubes la reducen. Es una estimación desde el satélite, no una medición en el suelo, y no es el índice UV."},
    // RRQPE: NOAA's older rain-rate product, retired on 2 Nov 2026. Only for GOES-16 in 2021 (Simulación).
    lluvia:{n:"🌧️ Tasa de lluvia (RRQPE)", u:"mm/h", src:["rr"], bins:bins([[0.5, "#bfe3ff", "0,5–2"], [2, "#6fb6f2", "2–5"], [5, "#2f7fd0", "5–10"], [10, "#1b3fa0", "10–20"], [20, "#7a2aa8", "20–40"], [40, "#d01c8b", "> 40"]]),
      prod:"ABI-L2-RRQPEF", txt:"Tasa de lluvia por hora del producto RRQPE de NOAA (píxel de 2 km), tal como lo publicó NOAA."},
    ht:{n:"☁️ Altura del tope de las nubes", u:"km", src:["ht"], bins:bins([[0.1, "#c9c9c9", "< 3 bajas"], [3, "#9ecae1", "3–6 medias"], [6, "#4292c6", "6–9"], [9, "#fdd835", "9–12 altas"], [12, "#fb8c00", "12–15"], [15, "#d81b60", "> 15"]]),
      prod:"ABI-L2-ACHAF", txt:"Altura del tope de las nubes sobre el nivel del mar, producto ACHA de NOAA (píxel de 10 km). NOAA la entrega en metros; aquí se muestra en km."},
    ph:{n:"❄️ Fase del tope de las nubes", u:"", src:["ph"], cats:[[1, "#4fc3f7", "Agua líquida"], [2, "#26a69a", "Agua superenfriada"], [3, "#ffca28", "Mixta (agua y hielo)"], [4, "#e040fb", "Hielo"], [5, "#9e9e9e", "Sin clasificar"]],
      prod:"ABI-L2-ACTPF", txt:"Indica si el tope de la nube es de agua líquida, agua sobreenfriada, mixto o de hielo: clases del producto ACTP de NOAA (píxel de 2 km)."},
    w8:{n:"💨 Vapor de agua alto (banda 8)", u:"°C", src:["w8"], wv:true, prod:"ABI-L2-CMIPF banda 8 (6,2 µm)",
      txt:"Banda 8 del ABI (6,2 µm): humedad en capas altas, unos 6 a 10 km." + WVTXT},
    w9:{n:"💨 Vapor de agua medio (banda 9)", u:"°C", src:["w9"], wv:true, prod:"ABI-L2-CMIPF banda 9 (6,9 µm)",
      txt:"Banda 9 del ABI (6,9 µm): humedad en capas medias." + WVTXT},
    w10:{n:"💨 Vapor de agua bajo (banda 10)", u:"°C", src:["w10"], wv:true, prod:"ABI-L2-CMIPF banda 10 (7,3 µm)",
      txt:"Banda 10 del ABI (7,3 µm): humedad en capas bajas y medias, unos 3 a 6 km." + WVTXT},
    tpw:{n:"💧 Agua precipitable total (TPW)", u:"mm", src:["tpw"], bins:bins([[0.1, "#d7b98e", "< 20"], [20, "#f0e3b0", "20–30"], [30, "#b6e3a8", "30–40"], [40, "#5ab4ac", "40–50"], [50, "#2166ac", "50–60"], [60, "#542788", "> 60"]]),
      prod:"ABI-L2-TPWF", txt:"Toda el agua en forma de vapor en la columna de aire, en mm: producto TPW de NOAA (píxel de 10 km). NOAA solo lo calcula donde no hay nubes."},
    cape:{n:"⚡ CAPE (energía para tormentas)", u:"J/kg", src:["cape"], bins:bins([[0.1, "#e8f5e9", "< 250"], [250, "#c5e1a5", "250–500"], [500, "#fff176", "500–1000"], [1000, "#ffb74d", "1000–1500"], [1500, "#f4511e", "1500–2500"], [2500, "#b71c1c", "> 2500"]]),
      prod:"ABI-L2-DSIF", txt:"Energía potencial convectiva disponible (CAPE), producto de estabilidad DSI de NOAA (píxel de 10 km). NOAA solo lo calcula donde no hay nubes."},
    li:{n:"🌡️ Índice de levantamiento (LI)", u:"°C", src:["li"], bins:bins([[-99, "#b71c1c", "< −9"], [-9, "#f4511e", "−9 a −6"], [-6, "#ffb74d", "−6 a −3"], [-3, "#fff176", "−3 a 0"], [0, "#e8f5e9", "> 0"]]),
      prod:"ABI-L2-DSIF", txt:"Índice de levantamiento (Lifted Index), producto de estabilidad DSI de NOAA (píxel de 10 km): cuanto más negativo, más inestable el aire. NOAA solo lo calcula donde no hay nubes."},
    lst:{n:"🔥 Temperatura de la superficie (LST)", u:"°C", src:["lst"], cv:v => v - 273.15, hourly:true, bins:bins([[-99, "#2c7bb6", "< 25"], [25, "#abd9e9", "25–30"], [30, "#ffffbf", "30–35"], [35, "#fdae61", "35–40"], [40, "#f46d43", "40–45"], [45, "#d73027", "45–50"], [50, "#a50026", "50–55"], [55, "#67001f", "> 55"]]),
      prod:"ABI-L2-LSTF", txt:"Temperatura de la superficie terrestre (suelo, techos, vegetación; no la del aire), producto LST de NOAA, una imagen por hora, píxel de 10 km. Solo donde no hay nubes."},
    rayos:{n:"⚡ Rayos GLM", u:"", src:[], glm:true, prod:"GLM-L2-LCFA",
      txt:"Destellos de rayo detectados por el sensor GLM del GOES-19 en los 30 minutos hasta la hora elegida (más tenue = más antiguo)."},
  };
  // the tablero's GOES layers, in this order
  const ORDER = ["tasa", "dsr", "ht", "ph", "w8", "w9", "w10", "tpw", "cape", "li", "lst", "rayos"];
  // can there be sunlight in the Tolima at this moment? Same hours as de_dia() in tools/goes_productos.py
  const deDia = ms => { const d = new Date(ms - 5 * 36e5), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return m >= 330 && m <= 1120; };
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
      const r = await (GoesProd.traer || fetch)(idx.path(t, p)); if (!r.ok) return null;   // traer: the page's own store (visor-teselas.js)
      const bm = await createImageBitmap(await r.blob(), {colorSpaceConversion:"none", premultiplyAlpha:"none"});
      const cv = document.createElement("canvas"); cv.width = idx.nx; cv.height = idx.ny;
      const cx = cv.getContext("2d", {willReadFrequently:true}); cx.drawImage(bm, 0, 0);
      const a = cx.getImageData(0, 0, idx.nx, idx.ny).data, e = idx.enc[p], out = new Float32Array(idx.nx * idx.ny);
      for (let i = 0; i < out.length; i++) out[i] = a[i * 4] ? e.b + (a[i * 4] - 1) * e.a : NaN;
      return out;
    })().catch(() => null);
    idx.cache.set(k, job);
    if (idx.cache.size > 900) idx.cache.delete(idx.cache.keys().next().value);
    return job;
  }
  const cellOf = (idx, lat, lon) => { const [W, , , N] = idx.bbox, c = Math.floor((lon - W) / idx.step), r = Math.floor((N - lat) / idx.step);
    return c < 0 || r < 0 || c >= idx.nx || r >= idx.ny ? -1 : r * idx.nx + c; };
  // hourly LST image for a 10-min frame time: the latest hour at or before it (within 90 min)
  const lstAt = (idx, ms) => { let b = null; for (const f of idx.lst || []) if (f.ms <= ms + 5 * 6e4 && ms - f.ms < 90 * 6e4) b = f; return b; };
  async function productField(idx, t, prod){
    const d = P[prod]; if (!d || !d.src[0]) return null;
    if (d.hourly) { const l = lstAt(idx, keyMs(t)); return l ? field(idx, l.t, "lst") : null; }
    return field(idx, t, d.src[0]);
  }
  // opaco: every painted cell fully opaque (the tablero sets the transparency on the whole layer, so a cross-fade does not pulse)
  function lienzo(idx, prod, f, opaco){
    const cv = document.createElement("canvas"); cv.width = idx.nx; cv.height = idx.ny;
    const cx = cv.getContext("2d"), img = cx.createImageData(idx.nx, idx.ny), d = P[prod];
    const binsRgb = d.bins?.map(b => ({min:b.min, rgb:hex(b.color)})), cats = d.cats && Object.fromEntries(d.cats.map(([v, c]) => [v, hex(c)]));
    for (let i = 0; i < f.length; i++) { let v = f[i]; if (!isFinite(v)) continue; if (d.cv) v = d.cv(v);
      let rgb = null, al = 200;
      if (d.wv) { rgb = wvColor(v); al = 215; }
      else if (cats) { rgb = cats[Math.round(v)]; }
      else if (binsRgb) { for (const b of binsRgb) if (v >= b.min) rgb = b.rgb; }
      if (!rgb) continue;
      img.data.set([rgb[0], rgb[1], rgb[2], opaco ? 255 : al], i * 4); }
    cx.putImageData(img, 0, 0);
    return cv;
  }
  const paint = (idx, prod, f) => lienzo(idx, prod, f).toDataURL();
  // tablets and phones (touch, no mouse) have far less memory: fewer images kept (Jack 2026-12-22: the iPad page restarted)
  const LIGERO = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent));
  const bounds = idx => [[idx.bbox[1], idx.bbox[0]], [idx.bbox[3], idx.bbox[2]]];
  const WVSW = [["linear-gradient(90deg,#003c82,#1e8cc8,#f5f5f5)", "húmedo / nubes altas"], ["linear-gradient(90deg,#aaa,#d77828,#783200)", "aire seco"]];
  const swatches = prod => { const d = P[prod];
    return d.bins ? d.bins.map(b => [b.color, b.t]) : d.cats ? d.cats.map(([, c, t]) => [c, t]) : d.wv ? WVSW : d.glm ? [["#ffd21f", "rayo (30 min)"]] : []; };
  function legendHtml(prod){
    const d = P[prod];
    const sw = swatches(prod).map(([c, t]) => `<span class="gpk"><i style="background:${c}"></i>${esc(t)}</span>`).join("");
    return `<div class="gprow gpleg"><b>${esc(d.n)}${d.u ? ` (${d.u})` : ""}</b> ${sw}</div><div class="gprow sub">${esc(d.txt)} <i>Fuente: NOAA, ${esc(d.prod)}.</i></div>`;
  }
  // legend block for the 3D view (lluvia3d.js .l3lg format)
  const ley3d = prod => { const d = P[prod];
    return `<div class="hd">${esc(d.n)}${d.u ? ` (${d.u})` : ""}</div>` + swatches(prod).map(([c, t]) => `<div class="r"><span class="sw" style="background:${c}"></span><span>${esc(t)}</span></div>`).join(""); };

  const flashesUpTo = (idx, ms, mins = 30) => idx.frames.filter(f => f.ms <= ms && f.ms > ms - mins * 6e4 && f.r).flatMap(f => f.r.map(([la, lo]) => [la, lo, f.ms]));

  // values at a point, for popups: the strongest value in the 3×3 cells around it
  async function valuesAt(idx, t, lat, lon){
    const i = cellOf(idx, lat, lon); if (i < 0) return null;
    const fr = idx.frames.find(f => f.t === t); if (!fr) return null;
    const near = async (p, tt = t) => { const f = await field(idx, tt, p); if (!f) return null;
      let best = NaN; for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) { const j = i + dr * idx.nx + dc; if (j >= 0 && j < f.length && isFinite(f[j])) best = isFinite(best) ? (p === "tb" || p.startsWith("w") ? Math.min(best, f[j]) : Math.max(best, f[j])) : f[j]; }
      return isFinite(best) ? best : null; };
    const o = {}; for (const p of ["tb", "rr", "ht", "ph", "tpw", "cape", "li", "w8", "w9", "w10"]) o[p] = await near(p);
    // rain: NOAA's value of this very cell, not the strongest around it (undefined = this copy does not have the product)
    if (idx.enc.rr2) { const v = (await field(idx, t, "rr2"))?.[i]; o.rr2 = v >= 0 ? v : null; }
    if (idx.enc.dsr) { const v = deDia(fr.ms) ? (await field(idx, t, "dsr"))?.[i] : NaN; o.dsr = v >= 0 ? v : null; o.noche = !deDia(fr.ms); }
    const l = lstAt(idx, fr.ms); o.lst = l ? await near("lst", l.t) : null; o.lstT = l?.ms;
    o.rayos = flashesUpTo(idx, fr.ms).filter(([la, lo]) => Math.abs(la - lat) < .09 && Math.abs(lo - lon) < .09).length;
    o.glm = idx.frames.some(f => f.ms <= fr.ms && f.ms > fr.ms - 30 * 6e4 && f.r);
    return o;
  }
  const PH = {0:"despejado", 1:"agua líquida", 2:"agua superenfriada", 3:"mixta", 4:"hielo", 5:"sin clasificar"};
  // corto: only the rain and the temperature of the cloud tops (the tablero, which has just those two GOES layers)
  function valuesHtml(o, sat, corto){
    if (!o) return "";
    const C = k => k == null ? "—" : fmt(k - 273.15, 0) + " °C", ln = (t, v) => v ? `${t}: <b>${v}</b><br>` : "";
    return `<div class="gppop"><b>🛰️ ${esc(sat)} en este punto</b><br>`
      + (o.rr != null ? ln("Tasa de lluvia (RRQPE)", fmt(o.rr, o.rr < 10 ? 1 : 0) + " mm/h") : "")
      + (o.rr2 !== undefined ? ln("🌧️ Lluvia que estima NOAA", o.rr2 == null ? "sin dato en esta imagen" : o.rr2 < P.tasa.bins[0].min ? "menos de 0,5 mm/h" : `unos ${fmt(o.rr2, o.rr2 < 10 ? 1 : 0)} mm/h`) : "")
      + (o.dsr !== undefined ? ln("🌞 Radiación solar en el suelo", o.noche ? "de noche no hay" : o.dsr == null ? "sin dato en esta imagen" : `unos ${fmt(Math.round(o.dsr / 10) * 10)} W/m²`) : "")
      + ln("Temperatura del tope, banda 13", o.tb != null ? C(o.tb) : "")
      + (corto ? "</div>" : ""
      + ln("Altura del tope de las nubes (ACHA)", o.ht != null ? fmt(o.ht, 1) + " km" : "")
      + ln("Fase del tope de las nubes (ACTP)", o.ph != null ? PH[Math.round(o.ph)] || "" : "")
      + (o.w8 != null ? `Vapor de agua, bandas 8 / 9 / 10: ${C(o.w8)} / ${C(o.w9)} / ${C(o.w10)}<br>` : "")
      + `Agua precipitable (TPW): ${o.tpw != null ? fmt(o.tpw, 0) + " mm" : "—"} · CAPE: ${o.cape != null ? fmt(o.cape, 0) + " J/kg" : "—"} · LI: ${o.li != null ? fmt(o.li, 1) : "—"}<br>`
      + (o.lst != null ? `Temperatura de la superficie (LST, ${bog(o.lstT).slice(6)}): <b>${C(o.lst)}</b><br>` : "")
      + `Rayos GLM a menos de 10 km (30 min): <b>${o.glm ? o.rayos : "aún sin leer"}</b>`
      + `<br><span class="sub">— = NOAA no da valor aquí (TPW, CAPE, LI y LST solo se calculan sin nubes).</span></div>`);
  }

  const CSS = `.gp{flex-basis:100%;display:flex;flex-direction:column;gap:4px;font-size:12px}.gp .gprow{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.gp .gpb{border:1px solid #c9ced6;background:#fff;color:#222;border-radius:999px;padding:2px 9px;font:inherit;font-size:12px;cursor:pointer}
.gp .gpb[aria-pressed=true]{background:#0b2a5b;color:#fff;border-color:#0b2a5b}.gp .gprange{flex:1;min-width:140px;accent-color:#0b2a5b}
.gp .sub{opacity:.8}.gpk{display:inline-flex;align-items:center;gap:3px;margin-right:6px;white-space:nowrap}.gpk i{display:inline-block;width:14px;height:10px;border-radius:2px;border:1px solid rgba(0,0,0,.25)}
.leaflet-goesp-pane img.leaflet-image-layer{image-rendering:pixelated}.gp .gpwhen{font-weight:600}.gp .gpbig{font-size:15px;font-weight:700;color:#0b2a5b}.gp .gpplay{min-width:118px;font-weight:600}
.gp .gptl{position:relative;padding-bottom:16px}.gp .gptl .gprange{width:100%;margin:0}.gp .gpmarcas{position:absolute;left:8px;right:8px;bottom:0;height:14px;font-size:10.5px;color:#555}
.gp .gpmarcas span{position:absolute;transform:translateX(-50%);white-space:nowrap}.gp .gpmarcas span::before{content:"";position:absolute;left:50%;top:-5px;height:4px;border-left:1px solid #999}.gp select{font:inherit;font-size:12px}.gppop{font-size:12px;line-height:1.35}.gp .gpleyenda > .gpleg{margin-top:4px}.gp .gpfold{margin-left:auto}.gp.plegado > :not(:first-child){display:none}`;
  // ▾ button that folds a box under the map to its title (Jack: every box must be collapsible); remembered while the page is open
  const PLEGAR = `<button type="button" class="gpb gpfold" title="Plegar o abrir" aria-label="Plegar o abrir este cuadro">▾</button>`;
  function plegable(box){
    const b = box?.querySelector(".gpfold"), gp = box?.querySelector(".gp"); if (!b) return;
    const pon = () => { gp.classList.toggle("plegado", !!box._plegado); b.textContent = box._plegado ? "▸" : "▾"; b.setAttribute("aria-expanded", String(!box._plegado)); };
    b.onclick = () => { box._plegado = !box._plegado; pon(); }; pon();
  }
  let cssDone = false;
  const css = () => { if (cssDone) return; cssDone = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s); };
  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  const PERIODOS = [3, 6, 12, 24];

  // ---- tablero: one Leaflet layer per product (ORDER) and one shared time bar (up to the last 24 h) in opt.box.
  // Returns the controller: {capas:{k: layerGroup}, ensure, frames, cur, live, set, play, playing, horas, on, off}
  // lluvia3d.js uses the same controller, so the 3D view and the tablero always show the same GOES time.
  function grupo(map, opt = {}){
    css();
    if (!map.getPane("goesp")) { map.createPane("goesp"); map.getPane("goesp").style.zIndex = 396; map.getPane("goesp").style.pointerEvents = "none"; }
    // the product pictures have their own pane, transparent as a whole (65 %): the old picture fades out over the new one without
    // the pulse two see-through pictures make while they overlap (Jack 2026-12-22: still flickering)
    if (!map.getPane("goespimg")) { const pn = map.createPane("goespimg"); pn.style.zIndex = 395; pn.style.pointerEvents = "none"; pn.style.opacity = .65; }
    const box = opt.box, rend = L.canvas({pane:"goesp", padding:.3});
    const st = {t:null, live:true, horas:PERIODOS.includes(+LS("satTolima.goes.horas")) ? +LS("satTolima.goes.horas") : 24};
    // fields another view needs without a layer here (3D clouds, lluvia3d.js): groups of alternatives, e.g. [["ht2", "ht"], ["tb"]]
    let pide = null;
    const falta = f => (pide || []).some(g => !g.some(p => f.p.includes(p)));
    const tiene = (f, p) => f.p.includes(p) || p === "dsr" && !deDia(f.ms);   // at night there is no sunlight to wait for
    const pideDe = f => (pide || []).map(g => g.find(p => f.p.includes(p))).filter(Boolean);
    const act = new Set(), capas = {}, img = {}, subs = new Set();
    const pintadas = new Map(), MAXP = LIGERO ? 48 : 160;   // painted images (blob: addresses) by product and time, so a replay does not paint them again
    let idx = null, loadP = null, loadAt = 0, timer = null, play = null, run = 0, cur = null;
    for (const k of ORDER) { const g = L.layerGroup(); capas[k] = g;
      g.on("add", () => { act.add(k); arrancar(); });
      g.on("remove", () => { act.delete(k); if (!act.size) parar(); else { ui(true); draw(); } }); }
    function setReloj(on){ if (on === reloj) return; reloj = on; if (on) arrancar(); else if (!act.size) parar(); }
    const barra = opt.barra || null, q = s => box?.querySelector(s) || barra?.querySelector(s);   // barra: the time controls, if they live elsewhere
    let reloj = false;   // the time bar runs also without a GOES product on (other layers follow it)
    function ensure(){
      if (!loadP || Date.now() - loadAt > 4 * 6e4) { loadAt = Date.now();
        const prev = loadP;
        loadP = loadIndex(LIVE, true).then(n => { if (idx) n.cache = idx.cache; idx = n; return idx; })
          .catch(e => { loadAt = 0; if (idx) return idx; loadP = prev; throw e; }); }
      return loadP;
    }
    const frames = () => { if (!idx?.frames.length) return []; const t1 = idx.frames.at(-1).ms; return idx.frames.filter(f => f.ms > t1 - st.horas * 36e5 - 6e4); };
    // live: the newest image that already has every product that is on (height and stability come a few minutes after band 13)
    function pick(){
      const fs = frames(); if (!fs.length) return null;
      if (!st.live) { const f = fs.find(x => x.t === st.t); if (f) return f; }
      const need = [...act].map(k => P[k].src[0]).filter(p => p && p !== "lst");
      return [...fs].reverse().find(f => need.every(p => tiene(f, p)) && !falta(f)) || fs.at(-1);
    }
    const pickLive = () => { const fs = frames(); if (!fs.length) return null;
      const need = [...act].map(k => P[k].src[0]).filter(p => p && p !== "lst");
      return [...fs].reverse().find(f => need.every(p => tiene(f, p)) && !falta(f)) || fs.at(-1); };
    // replay like the Simulación: speed (how many seconds one hour of images takes), −10 / +10 min, hour marks under the bar,
    // and every image of the period is loaded before the replay starts, so it runs smoothly
    // at most 3 images a second, each one blended into the next (Jack 2026-12-20: the replay must not flash)
    const VEL = [[2, "1 h en 2 s"], [4, "1 h en 4 s"], [8, "1 h en 8 s"]];
    st.vel = VEL.some(v => v[0] === +LS("satTolima.goes.vel")) ? +LS("satTolima.goes.vel") : 4;
    const dias = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
    const hora = ms => { const d = new Date(ms - 5 * 36e5); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
    const dia = ms => { const d = new Date(ms - 5 * 36e5); return `${dias[d.getUTCDay()]} ${d.getUTCDate()}`; };
    // what the copy really holds for the period (it fills itself up to 24 h after a restart)
    function cobertura(){
      const fs = frames(); if (!fs.length) return "";
      const want = idx.frames.at(-1).ms - st.horas * 36e5, falta = fs[0].ms - want;
      return falta > 25 * 6e4 ? `La copia de NOAA tiene imágenes desde las ${hora(fs[0].ms)} (${dia(fs[0].ms)}); se completa automáticamente hasta ${st.horas} h.` : "";
    }
    function marcas(){
      const el = q(".gpmarcas"), fs = frames(); if (!el || fs.length < 2) { if (el) el.innerHTML = ""; return; }
      const a = fs[0].ms, b = fs.at(-1).ms, cada = st.horas <= 6 ? 1 : st.horas <= 12 ? 2 : 3, out = [];
      for (let t = Math.ceil((a - 5 * 36e5) / (cada * 36e5)) * cada * 36e5 + 5 * 36e5; t <= b; t += cada * 36e5)
        out.push(`<span style="left:${((t - a) / (b - a) * 100).toFixed(2)}%">${hora(t).slice(0, 2) === "00" ? dia(t) : hora(t)}</span>`);
      el.innerHTML = out.join("");
    }
    function ui(soloLeyenda){
      if (!box && !barra) return;
      if (!soloLeyenda || !q(".gprange")) {
        const ctl = `<div class="gprow"><button type="button" class="gpb gpplay" data-a="play" title="Reproducir las imágenes del periodo">▶ Reproducir</button>
            <button type="button" class="gpb" data-a="m10" title="10 minutos antes">−10 min</button><button type="button" class="gpb" data-a="p10" title="10 minutos después">+10 min</button>
            <select data-a="vel" aria-label="Velocidad">${VEL.map(([v, t]) => `<option value="${v}"${v === st.vel ? " selected" : ""}>${t}</option>`).join("")}</select>
            <select data-a="horas" aria-label="Periodo">${PERIODOS.map(h => `<option value="${h}"${h === st.horas ? " selected" : ""}>últimas ${h} h</option>`).join("")}</select>
            <button type="button" class="gpb" data-a="now">Ahora</button></div>
          <div class="gprow gpwhen"></div>
          <div class="gptl"><input type="range" class="gprange" min="0" max="0" step="1" value="0" aria-label="Hora de la imagen GOES"><div class="gpmarcas"></div></div>
          <div class="gprow gpcob sub"></div>`;
        const tit = `<div class="gprow"><b>🛰️ GOES-19 · productos oficiales de NOAA</b>${opt.infoBtn || ""}${PLEGAR}</div>`, resto = `<div class="gpleyenda"></div><div class="gprow gpsum"></div>`;
        if (barra) { barra.innerHTML = `<div class="gp">${opt.titulo || ""}${ctl}<div class="gprow gpincl"></div></div>`; if (box) box.innerHTML = `<div class="gp">${tit}${resto}</div>`; }
        else box.innerHTML = `<div class="gp">${tit}${ctl}${resto}</div>`;
        q("[data-a=horas]").onchange = e => setHoras(+e.target.value);
        q("[data-a=vel]").onchange = e => { st.vel = +e.target.value; LS("satTolima.goes.vel", String(st.vel)); if (play) { setPlay(false); setPlay(true); } };
        const rg = q(".gprange");
        rg.oninput = () => { setPlay(false); const fs = frames(); st.t = fs[+rg.value]?.t; st.live = +rg.value >= fs.length - 1; draw(); };
        q("[data-a=now]").onclick = () => { setPlay(false); st.live = true; draw(); };
        q("[data-a=play]").onclick = () => setPlay(!(play || st.cargando));
        q("[data-a=m10]").onclick = () => paso(-1); q("[data-a=p10]").onclick = () => paso(1);
        plegable(box);
        subs.forEach(f => f("ui"));
      }
      const ley = q(".gpleyenda"); if (ley) ley.innerHTML = ORDER.filter(k => act.has(k)).map(k => legendHtml(k)).join("");
    }
    function setHoras(h){ st.horas = h; LS("satTolima.goes.horas", String(h)); const sel = q("[data-a=horas]"); if (sel) sel.value = h;
      if (!st.live && !frames().some(f => f.t === st.t)) st.live = true; marcas(); return draw(); }
    function paso(d){ setPlay(false); const fs = frames(); if (!fs.length) return; let i = fs.findIndex(f => f.t === (cur?.t ?? st.t)); if (i < 0) i = fs.length - 1;
      i = Math.max(0, Math.min(fs.length - 1, i + d)); st.t = fs[i].t; st.live = i === fs.length - 1; return draw(); }
    // load every image of the period for the products that are on, then play (one 10-min image = vel/6 s)
    let cargando = 0;
    async function setPlay(on){
      clearTimeout(play); play = null; const my = ++cargando; st.cargando = !!(on && idx);
      const btn = () => q("[data-a=play]"), pon = t => { const b = btn(); if (b) b.textContent = t; };
      if (on && idx) {
        const fs = frames(), ks = st.incl === false ? [] : [...act].filter(k => !P[k].glm);
        // what the other layers following the bar need (NASA tiles, station records): opt.precarga lists it as jobs
        const extra = opt.precarga ? await opt.precarga(fs) : [];
        let n = 0; const tot = fs.length * ks.length + fs.reduce((a, f) => a + pideDe(f).length, 0) + extra.length;
        const avance = () => { const pc = tot ? Math.round(n / tot * 100) : 100; pon(`⏳ ${pc} %`); subs.forEach(f => f("cargando", pc)); };
        pon("⏳ 0 %"); subs.forEach(f => f("cargando", 0));
        for (let i = 0; i < fs.length; i += 6) {   // 6 images at a time
          await Promise.all(fs.slice(i, i + 6).flatMap(f => [...ks.map(k => productField(idx, f.t, k)), ...pideDe(f).map(p => field(idx, f.t, p))].map(j => j.then(() => n++))));
          if (my !== cargando) return; avance();
        }
        for (let i = 0; i < extra.length; i += 8) {   // then the rest, 8 at a time
          await Promise.all(extra.slice(i, i + 8).map(j => Promise.race([j(), new Promise(r => setTimeout(r, 15000))]).catch(() => {}).then(() => n++)));
          if (my !== cargando) return; avance();
        }
        st.cargando = false;
        let i = st.live ? -1 : fs.findIndex(f => f.t === st.t); if (i >= fs.length - 1) i = -1;
        // next image only once this one is on screen everywhere (GOES images decoded, NASA tiles loaded: opt.espera), never faster than vel
        const tick = async () => { const fs2 = frames(); if (!fs2.length) return; i = (i + 1) % fs2.length; st.t = fs2[i].t; st.live = false;
          const t0 = Date.now(); await draw(); if (opt.espera) await Promise.race([opt.espera(), new Promise(r => setTimeout(r, 5000))]);
          if (my !== cargando) return;
          play = setTimeout(tick, Math.max(0, (i === fs2.length - 1 ? 1500 : st.vel * 1000 / 6) - (Date.now() - t0))); };   // a short pause on the newest image
        play = setTimeout(tick, 50);
      }
      pon(play ? "⏸ Pausa" : "▶ Reproducir");
      subs.forEach(f => f("play"));
    }
    async function draw(){
      if (!idx) return;
      const my = ++run, fr = pick(); if (!fr) return;
      cur = fr; st.t = fr.t;
      const fs = frames(), i = fs.indexOf(fr), rg = q(".gprange");
      if (rg) { rg.max = Math.max(0, fs.length - 1); rg.value = i; }
      const w = q(".gpwhen"); if (w) w.innerHTML = `<span class="gpbig">${dia(fr.ms)} · ${hora(fr.ms)}</span> hora Colombia <span class="sub">(${ago(fr.ms)})${st.live ? " · la más reciente" : ""} · imagen ${i + 1} de ${fs.length}</span>`;
      const cb = q(".gpcob"); if (cb) { const t = cobertura(); cb.textContent = t; cb.hidden = !t; }
      if (q(".gpmarcas") && q(".gpmarcas").dataset.k !== fs[0].t + st.horas) { q(".gpmarcas").dataset.k = fs[0].t + st.horas; marcas(); }
      { const nx = fs[(i + 1) % fs.length]; if (nx && st.incl !== false) for (const k of act) productField(idx, nx.t, k); if (nx) for (const p of pideDe(nx)) field(idx, nx.t, p); }
      const frP = st.incl === false ? pickLive() || fr : fr;   // products left out of the replay stay on the newest image
      const falta = [];
      await Promise.all([...act].map(async k => {
        const d = P[k], g = capas[k];
        if (d.glm) { const fl = flashesUpTo(idx, frP.ms); if (my !== run) return;
          g.clearLayers();
          for (const [la, lo, ms] of fl) { const a = (frP.ms - ms) / 18e5;
            L.circleMarker([la, lo], {renderer:rend, radius:3.2, color:"#3a2a00", weight:1, fillColor:"#ffd21f", fillOpacity:1 - .6 * a, opacity:1 - .5 * a, interactive:false}).addTo(g); }
          capas[k]._n = fl.length; capas[k]._leido = idx.frames.some(f => f.ms <= frP.ms && f.ms > frP.ms - 30 * 6e4 && f.r);
          return; }
        const f = await productField(idx, frP.t, k); if (my !== run) return;
        if (!f && d.dia && !deDia(frP.ms)) { if (img[k]) g.removeLayer(img[k]); return; }   // the sunlight of the afternoon must not stay on at night
        // no NOAA value in this image: the last image stays (and the note says from when), so the replay does not blink
        if (!f) { falta.push(d.n + (img[k] && g.hasLayer(img[k]) ? ` (se deja la imagen de las ${hora(img[k]._ms)})` : "")); return; }
        const ck = k + "|" + frP.t; let url = pintadas.get(ck);
        if (!url) { const b = await new Promise(r => lienzo(idx, k, f, true).toBlob(r)); if (my !== run || !b) return;
          url = URL.createObjectURL(b); pintadas.set(ck, url);
          while (pintadas.size > MAXP) { const [k0, u0] = pintadas.entries().next().value; if (u0 === img[k]?._url) { pintadas.delete(k0); pintadas.set(k0, u0); continue; } pintadas.delete(k0); setTimeout(() => URL.revokeObjectURL(u0), 5000); } }
        try { const im = new Image(); im.src = url; await im.decode(); } catch (e) {}   // decoded before it is shown: no blank frame
        if (my !== run) return;
        if (!img[k]) img[k] = L.imageOverlay(url, bounds(idx), {pane:"goespimg", opacity:1, op3d:.65, interactive:false});
        else if (img[k]._url !== url) {
          // the previous image fades out over the new one (cross-fade), shorter than the time between images
          if (g.hasLayer(img[k]) && img[k]._url) { const old = L.imageOverlay(img[k]._url, bounds(idx), {pane:"goespimg", opacity:1, interactive:false, className:"gpfade"}).addTo(map);
            const dur = play || st.cargando ? Math.max(200, st.vel * 1000 / 6 * .9) : 300;   // while playing, one image melts into the next
            old.getElement().style.transition = `opacity ${dur}ms linear`;
            requestAnimationFrame(() => requestAnimationFrame(() => old.setOpacity(0))); setTimeout(() => old.remove(), dur + 80); }
          img[k].setUrl(url); }
        img[k]._ms = frP.ms;
        if (!g.hasLayer(img[k])) img[k].addTo(g);
      }));
      if (my !== run) return;
      const sum = q(".gpsum");
      if (sum) {
        let s = "";
        // most images have no rain: say so, or the empty map looks broken
        if (act.has("tasa")) { const f = await productField(idx, frP.t, "tasa"); if (my !== run) return;
          if (f) { let mx = -1; for (const v of f) if (v > mx) mx = v;
            if (mx >= 0) s += mx < P.tasa.bins[0].min ? `🌧️ En esta imagen NOAA no estima lluvia de 0,5 mm/h o más en el Tolima ni alrededor.<br>`
              : `<span>🌧️ Intensidad máxima en el Tolima y alrededores: cerca de <b>${fmt(mx, mx < 10 ? 1 : 0)} mm/h</b>.</span><br>`; } }
        if (act.has("dsr") && !deDia(frP.ms)) s += `<span>🌙 A las ${hora(frP.ms)} es de noche: no hay luz del sol. Mueva la barra de hora para ver el día.</span><br>`;
        if (act.has("rayos")) s += `⚡ ${capas.rayos._leido ? `${capas.rayos._n} rayos GLM` : "Rayos GLM aún sin leer"} en los 30 min hasta esta imagen.<br>`;
        if (act.has("lst")) { const l = lstAt(idx, frP.ms); s += l ? `Temperatura de la superficie: imagen horaria de las ${bog(l.ms).slice(6)}.<br>` : ""; }
        // not in our copy yet (frames kept from before the product was added are filled in little by little) is not the same as "NOAA has none"
        const copiando = act.has("dsr") && deDia(frP.ms) && !frP.p.includes("dsr") && !(frP.rev || []).includes("dsr") && idx.frames.at(-1).ms - frP.ms > 60 * 6e4;
        if (copiando) s += `<span style="color:#b35900">⏳ La radiación solar de las ${hora(frP.ms)} todavía se está copiando de NOAA. Se completa automáticamente.</span><br>`;
        else if (falta.length) s += `<span style="color:#b35900">Sin dato de NOAA en esta imagen: ${falta.map(esc).join(", ")}${falta.some(n => /TPW|CAPE|LI|LST/.test(n)) ? " (TPW, CAPE, LI y LST solo se calculan donde no hay nubes)" : ""}.</span><br>`;
        const gen = idx.gen ? Date.parse(idx.gen) : null;
        s += `<span class="sub">Copia de NOAA actualizada ${gen ? ago(gen) : "—"}. Toque el mapa para ver los valores en un punto.</span>`
          + (gen && Date.now() - gen > 40 * 6e4 ? `<br><span style="color:#b35900;font-weight:600">⚠ Los datos GOES llevan ${ago(gen).replace("hace ", "")} sin actualizarse.</span>` : "");
        sum.innerHTML = s;
      }
      subs.forEach(f => f("t"));
    }
    async function refresh(){
      try { await ensure(); if (!q(".gprange")) ui(); draw(); }
      catch (e) { if (box) { box.innerHTML = `<div class="gp"><div class="gprow"><b>🛰️ GOES-19 · productos oficiales de NOAA</b>${opt.infoBtn || ""}</div><div class="gprow gpsum"></div></div>`;
        q(".gpsum").textContent = "Todavía no hay datos GOES (la copia se crea cada 5 minutos). Se intentará de nuevo."; } }
    }
    const click = async e => {
      if (!idx || !cur || !act.size) return;
      const o = await valuesAt(idx, cur.t, e.latlng.lat, e.latlng.lng); if (!o) return;
      L.popup({maxWidth:320}).setLatLng(e.latlng).setContent(valuesHtml(o, `GOES-19 · ${bog(cur.ms)}`, opt.corto)).openOn(map);
    };
    function arrancar(){
      if (box) box.hidden = !act.size; if (barra) barra.hidden = false;
      if (timer) { ui(true); draw(); return; }
      if (box) box.innerHTML = "Cargando productos GOES…";
      refresh(); timer = setInterval(() => { if (!document.hidden) refresh(); }, 5 * 6e4);
      if (opt.clic !== false) { map.on("click", click); map.on("contextmenu", click); }   // clic:false = the page shows the values itself
    }
    function parar(){ if (reloj || pide) { if (box) box.hidden = true; ui(true); draw(); return; }
      if (barra) barra.hidden = true; clearInterval(timer); timer = null; if (play || st.cargando) setPlay(false); map.off("click", click); map.off("contextmenu", click); if (box) box.hidden = true; subs.forEach(f => f("parar")); }
    return {capas, ensure, frames, draw,
      cur:() => cur, live:() => st.live, horas:() => st.horas, playing:() => !!play || !!st.cargando, play:setPlay,
      set(t){ if (play || st.cargando) setPlay(false); if (t == null) st.live = true; else { st.t = t; st.live = false; } return ensure().then(draw); },
      setHoras:h => ensure().then(() => setHoras(h)), paso, cobertura:() => idx ? cobertura() : "", vel:() => st.vel, VEL,
      setVel(v){ st.vel = v; LS("satTolima.goes.vel", String(v)); const s2 = q("[data-a=vel]"); if (s2) s2.value = v; if (play) { setPlay(false); setPlay(true); } },
      indice:() => idx, pedir(g){ pide = g; if (g) arrancar(); else if (!act.size && !reloj) parar(); },
      on:f => subs.add(f), off:f => subs.delete(f), activos:() => [...act], reloj:setReloj,
      incluir(on){ st.incl = on; draw(); }, incluido:() => st.incl !== false};
  }

  window.GoesProd = {LIVE, P, ORDER, PERIODOS, grupo, lienzo, keyMs, bog, loadIndex, field, productField, paint, bounds, legendHtml, ley3d, valuesAt, valuesHtml, cellOf, css, deDia, PLEGAR, plegable};
})();
