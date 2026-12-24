/* 🕐 "Hora por hora" (tablero, index.html): weather, temperature, rain and wind of the next 7 days in the chosen municipio.
   Asked to Open-Meteo by the visitor's browser when the panel comes into view: one request per municipio, kept 1 h.
   Middle value of four models (wind direction: mean of the wind vectors). The point is the town (cabecera, DANE Divipola), not the
   centre of the municipio, which in the mountains can be 1000 m higher or lower. Usage: HoraAHora.crear(element) */
"use strict";
const HoraAHora = (() => {
const MODS = ["ecmwf_ifs", "ukmo_global_deterministic_10km", "icon_global", "gfs_global"];
const VARS = {t:"temperature_2m", mm:"precipitation", c:"cloud_cover", w:"weather_code", v:"wind_speed_10m", d:"wind_direction_10m", r:"wind_gusts_10m", h:"relative_humidity_2m"};
const HORA = 3600, LLUEVE = .1, FUERTE = 2.5;      // seconds; mm in one hour that count as rain, and as more than light rain
const AN = 50, ALTO = 262, Y = {dia:14, hora:36, ico:68, t0:98, t1:150, mm0:206, viento:226, vel:250};      // column width and rows of the strip, px
const SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], RUMBO = ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"];
const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const med = v => { v = v.filter(x => x != null).sort((a, b) => a - b); return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null; };
const local = s => new Date((s - 5 * HORA) * 1000);      // Colombia time, read with the getUTC… functions
const h12 = h => `${h % 12 || 12} ${h < 12 ? "a. m." : "p. m."}`, corta = h => h === 12 ? "12 m" : `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const dia = s => { const f = local(s); return `${SEM[f.getUTCDay()]} ${String(f.getUTCDate()).padStart(2, "0")}/${String(f.getUTCMonth() + 1).padStart(2, "0")}`; };

// cabeceras municipales: DANE, Divipola (datos.gov.co gdxc-w37w, December 2024)
const CAB = {"Alpujarra":[3.3915,-74.9329],"Alvarado":[4.5674,-74.9534],"Ambalema":[4.7827,-74.7644],"Anzoátegui":[4.6318,-75.0938],"Armero (Guayabal)":[5.0307,-74.8844],"Ataco":[3.5906,-75.3825],"Cajamarca":[4.4388,-75.432],"Carmen de Apicalá":[4.1523,-74.7176],"Casabianca":[5.0785,-75.121],"Chaparral":[3.7229,-75.4808],"Coello":[4.2873,-74.8985],"Coyaima":[3.798,-75.1939],"Cunday":[4.0593,-74.6922],"Dolores":[3.5391,-74.8968],"Espinal":[4.1513,-74.8854],"Falan":[5.1231,-74.953],"Flandes":[4.2764,-74.8188],"Fresno":[5.1536,-75.0357],"Guamo":[4.031,-74.9681],"Herveo":[5.0802,-75.1772],"Honda":[5.2118,-74.757],"Ibagué":[4.4322,-75.1942],"Icononzo":[4.1765,-74.532],"Lérida":[4.862,-74.9107],"Líbano":[4.9204,-75.062],"Mariquita":[5.1997,-74.8893],"Melgar":[4.2037,-74.6413],"Murillo":[4.8743,-75.171],"Natagaima":[3.6243,-75.0932],"Ortega":[3.9349,-75.2226],"Palocabildo":[5.1209,-75.0222],"Piedras":[4.544,-74.8781],"Planadas":[3.1979,-75.6442],"Prado":[3.7509,-74.9274],"Purificación":[3.8572,-74.9356],"Rioblanco":[3.5299,-75.6441],"Roncesvalles":[4.0116,-75.606],"Rovira":[4.239,-75.2406],"Saldaña":[3.9298,-75.0169],"San Antonio":[3.9141,-75.4801],"San Luis":[4.1337,-75.0958],"Santa Isabel":[4.7136,-75.0979],"Suárez":[4.0489,-74.8319],"Valle de San Juan":[4.1975,-75.1157],"Venadillo":[4.7179,-74.9293],"Villahermosa":[5.0305,-75.1177],"Villarrica":[3.9369,-74.6003]};
const guardado = new Map();
async function pedir([la, lo]){
  const k = la + "," + lo, g = guardado.get(k); if (g && Date.now() - g.en < HORA * 1000) return g.r;
  const q = new URLSearchParams({latitude:la, longitude:lo, hourly:Object.values(VARS).join(","), models:MODS.join(","), forecast_days:8, timezone:"GMT", timeformat:"unixtime", cell_selection:"nearest"});
  const a = new AbortController(), t = setTimeout(() => a.abort(), 25000);
  try {
    const x = await fetch("https://api.open-meteo.com/v1/forecast?" + q, {signal:a.signal}); if (!x.ok) throw new Error(x.status === 429 ? "limite" : x.status);
    const j = await x.json(), r = {t:j.hourly.time, m:{}};
    for (const m of MODS) { const o = {}; for (const [c, n] of Object.entries(VARS)) o[c] = j.hourly[n + "_" + m] || []; if (o.t.some(v => v != null)) r.m[m] = o; }
    if (!Object.keys(r.m).length) throw new Error("vacío");
    guardado.set(k, {en:Date.now(), r}); return r;
  } finally { clearTimeout(t); }
}
// the middle of what the models say for hour i
function punto(R, i){
  const ms = Object.values(R.m).filter(o => o && o.t[i] != null); if (!ms.length) return null;
  const de = c => med(ms.map(o => o[c][i])), ll = ms.filter(o => o.mm[i] >= LLUEVE), tor = ms.filter(o => o.w[i] >= 95).length;
  let x = 0, y = 0; for (const o of ms) if (o.v[i] != null && o.d[i] != null) { const a = o.d[i] * Math.PI / 180; x += o.v[i] * Math.sin(a); y += o.v[i] * Math.cos(a); }
  const h = local(R.t[i]).getUTCHours(), noche = h < 6 || h >= 18, c = de("c"), mll = med(ll.map(o => o.mm[i])), llueve = ll.length * 2 >= ms.length;
  const [e, n] = tor && tor >= Math.min(2, ms.length) ? ["⛈️", "tormenta"] : llueve ? (mll >= FUERTE ? ["🌧️", "lluvia"] : [noche ? "🌧️" : "🌦️", "lluvia ligera"]) : c == null ? ["", ""]
    : noche ? (c < 60 ? ["🌙", c < 35 ? "despejado" : "algunas nubes"] : ["☁️", "nublado"]) : c < 35 ? ["☀️", "soleado"] : c < 70 ? ["⛅", "parcialmente nublado"] : ["☁️", "nublado"];
  const ts = ms.map(o => o.t[i]);
  return {s:R.t[i], h, e, n, t:de("t"), min:Math.min(...ts), max:Math.max(...ts), mm:de("mm"), nm:ms.length, nll:ll.length, c, v:de("v"), r:de("r"), hu:de("h"), d:x || y ? (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : null};
}

function crear(el){
  el.innerHTML = `<style>
    .ph-cab{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center} .ph-cab h2{margin:0;flex:1 1 150px} .ph-cab select{font:inherit;color:var(--fg);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px 8px} .ph-cab .btn{padding:6px 10px}
    .ph-tira{overflow-x:auto;margin:8px 0;border-block:1px solid var(--line);outline-offset:2px;scrollbar-width:thin} .ph-tira svg{display:block;cursor:pointer;user-select:none;-webkit-user-select:none}
    .ph-tira text{font:12.5px var(--sans);fill:var(--fg);text-anchor:middle;font-variant-numeric:tabular-nums} .ph-tira .g{fill:var(--muted)} .ph-tira .f{font-weight:700} .ph-tira .e{font-size:20px} .ph-tira .i{text-anchor:start}
    .ph-tira .azul{fill:var(--rain);font-size:11.5px}
    .ph-sub{margin:4px 0 0} .ph-res{margin:0;min-height:2.8em}
  </style>
  <div class="ph-cab"><h2>Hora por hora <button type="button" class="info" data-info="horas" aria-label="De dónde sale este pronóstico">i</button></h2><select aria-label="Municipio"></select><span><button class="btn" data-p="-1" aria-label="Horas anteriores">‹ Antes</button> <button class="btn" data-p="1" aria-label="Horas siguientes">Después ›</button></span></div>
  <p class="sub ph-sub"></p><div class="ph-tira" tabindex="0" role="group" aria-label="Pronóstico hora por hora. Use las flechas para cambiar de hora."></div><p class="ph-res" aria-live="polite"></p>`;
  const q = s => el.querySelector(s), tira = q(".ph-tira"), sel = q("select"); let R = null, P = [], S = 0, MUN = "", turno = 0;
  sel.innerHTML = Object.keys(CAB).map(n => `<option>${n}</option>`).join("");

  function pintar(){
    const ya = Math.floor(Date.now() / 1000 / HORA) * HORA, sela = P[S]?.s;
    P = R.t.map((s, i) => s >= ya ? punto(R, i) : null).filter(Boolean);
    if (!P.length) { tira.innerHTML = ""; q(".ph-res").textContent = "No hay horas por mostrar."; return; }
    S = Math.max(0, P.findIndex(p => p.s === sela));
    const W = P.length * AN, ts = P.map(p => p.t), a = Math.min(...ts), b = Math.max(...ts, a + 4), yt = t => Y.t1 - (t - a) / (b - a) * (Y.t1 - Y.t0 - 8), x = i => i * AN + AN / 2;
    const mx = Math.max(5, ...P.map(p => p.mm || 0)), alto = v => Math.max(2, 34 * v / mx);
    tira.innerHTML = `<svg width="${W}" height="${ALTO}" aria-hidden="true"><rect class="marca" y="20" width="${AN - 4}" height="${ALTO - 22}" rx="7" fill="var(--rain)" fill-opacity=".16" stroke="var(--rain)" stroke-opacity=".6"/>
      <path d="M0 ${Y.mm0 + .5}H${W}" stroke="var(--line)"/>`
      + P.map((p, i) => { const nuevo = !i || p.h === 0;
        return (nuevo ? `${i ? `<path d="M${i * AN + .5} 2V${ALTO}" stroke="var(--muted)" stroke-dasharray="2 3"/>` : ""}<text class="f i dia" data-x="${i * AN + 6}" x="${i * AN + 6}" y="${Y.dia}">${dia(p.s)}</text>` : "")
        + `<text class="${p.s === ya ? "f" : "g"}" x="${x(i)}" y="${Y.hora}">${p.s === ya ? "ahora" : corta(p.h)}</text><text class="e" x="${x(i)}" y="${Y.ico}">${p.e}</text>`
        + (p.mm >= LLUEVE ? `<rect x="${x(i) - 11}" y="${Y.mm0 - alto(p.mm)}" width="22" height="${alto(p.mm)}" rx="3" fill="var(--rain)"/><text class="azul" x="${x(i)}" y="${Y.mm0 - alto(p.mm) - 4}">${num(p.mm, 1)}</text>` : "")
        + (p.d == null ? "" : `<path transform="translate(${x(i)} ${Y.viento}) rotate(${Math.round(p.d)})" d="M0-7V7M-4 3L0 7L4 3" fill="none" stroke="var(--fg)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`)
        + `<text x="${x(i)}" y="${Y.vel}">${p.v == null ? "–" : num(p.v)}</text>`; }).join("")
      + `<polyline points="${P.map((p, i) => `${x(i)},${yt(p.t).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"/>`
      + P.map((p, i) => `<circle cx="${x(i)}" cy="${yt(p.t).toFixed(1)}" r="${i ? 2.5 : 4}" fill="var(--fg)"/><text class="f" x="${x(i)}" y="${(yt(p.t) - 9).toFixed(1)}">${num(p.t)}°</text>`).join("") + "</svg>";
    const nm = Object.keys(R.m).length;
    q(".ph-sub").textContent = `Temperatura en °C, lluvia en mm (barras), viento en km/h. ${nm < 4 ? `Hoy responden ${nm} de los 4 modelos. ` : ""}Toque una hora para ver el detalle.`;
    elegir(S);
  }
  function elegir(i, ver){
    S = Math.max(0, Math.min(P.length - 1, i)); const p = P[S]; if (!p) return;
    tira.querySelector(".marca").setAttribute("x", S * AN + 2);
    if (ver) { const x = S * AN; if (x < tira.scrollLeft) tira.scrollLeft = x; else if (x + AN > tira.scrollLeft + tira.clientWidth) tira.scrollLeft = x + AN - tira.clientWidth; }
    const varios = p.nm > 1, partes = [p.n, `${num(p.t)} °C${varios && num(p.min) !== num(p.max) ? ` (los modelos van de ${num(p.min)} a ${num(p.max)})` : ""}`,
      varios ? `${p.nll} de ${p.nm} modelos con lluvia${p.mm >= LLUEVE ? `, ${num(p.mm, 1)} mm` : ""}` : p.mm >= LLUEVE ? `${num(p.mm, 1)} mm de lluvia` : "sin lluvia",
      p.v == null ? "" : `viento ${p.v < 1 || p.d == null ? "en calma" : `del ${RUMBO[Math.round(p.d / 45) % 8]} a ${num(p.v)} km/h`}${p.r == null ? "" : `, ráfagas de ${num(p.r)}`}`, p.c == null ? "" : `nubes ${num(p.c)} %`, p.hu == null ? "" : `humedad ${num(p.hu)} %`];
    const r = q(".ph-res"), b = document.createElement("b"); b.textContent = `${S || P[0].s > Date.now() / 1000 ? "" : "Ahora, "}${dia(p.s)}, ${h12(p.h)}: `; r.replaceChildren(b, partes.filter(Boolean).join(" · "));
  }
  // the day of the first hours in view stays written at the left edge
  function fijarDia(){ const ds = [...tira.querySelectorAll(".dia")]; ds.forEach((d, i) => { const x = +d.dataset.x, fin = ds[i + 1] ? +ds[i + 1].dataset.x - 72 : Infinity; d.setAttribute("x", Math.max(x, Math.min(tira.scrollLeft + 6, fin))); }); }
  tira.addEventListener("scroll", fijarDia, {passive:true});
  async function mostrar(mun){
    const n = ++turno; MUN = mun; R = null; P = []; q(".ph-sub").textContent = "Cargando…"; q(".ph-res").textContent = ""; tira.innerHTML = `<svg width="1" height="${ALTO}"></svg>`;
    try { const r = await pedir(CAB[mun]); if (n !== turno) return; R = r; S = 0; pintar(); tira.scrollLeft = 0; }
    catch (e) { if (n !== turno) return; console.warn(e); tira.innerHTML = ""; q(".ph-sub").textContent = e.message === "limite" ? "Open-Meteo no recibe más consultas desde esta conexión por ahora. Intente más tarde." : "No se pudo cargar el pronóstico por horas. ";
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Volver a intentar"; b.onclick = () => mostrar(MUN); q(".ph-res").replaceChildren(b); }
  }
  const LS = "satTolima.horasMun"; let guardada = null; try { guardada = localStorage.getItem(LS); } catch {}
  sel.value = CAB[guardada] ? guardada : "Ibagué";
  sel.onchange = () => { try { localStorage.setItem(LS, sel.value); } catch {} mostrar(sel.value); };
  // nothing is downloaded until the panel is near the screen; a page left open moves on with the clock
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); mostrar(sel.value); } }, {rootMargin:"300px"}); io.observe(el);
  setInterval(async () => { if (!R || document.hidden || P[0]?.s === Math.floor(Date.now() / 1000 / HORA) * HORA) return;
    const n = turno; try { const r = await pedir(CAB[MUN]); if (n === turno) R = r; } catch {} if (n === turno && R) { const x = tira.scrollLeft; pintar(); tira.scrollLeft = x; } }, 60000);
  el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => tira.scrollBy({left:b.dataset.p * Math.floor(tira.clientWidth * .8 / AN) * AN, behavior:"smooth"}));
  const enX = e => Math.floor((e.clientX - tira.getBoundingClientRect().left + tira.scrollLeft) / AN);
  tira.addEventListener("click", e => { if (R && e.target !== tira) elegir(enX(e)); });
  tira.addEventListener("pointermove", e => { if (R && e.pointerType === "mouse" && e.buttons === 1 && e.target !== tira) elegir(enX(e)); });      // a finger scrolls the strip instead
  tira.addEventListener("keydown", e => { const k = {ArrowLeft:-1, ArrowRight:1}[e.key]; if (k && R) { e.preventDefault(); elegir(S + k, true); } });
}
return {crear};
})();
