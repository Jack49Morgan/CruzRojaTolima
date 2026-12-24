/* 🕐 "Hora por hora" (tablero, index.html): weather, temperature, rain and wind of the next days in the chosen municipio, only from
   IDEAM's own model (WRF, 10 km). tools/horas_ideam.py saves one run a day in horas-ideam.json, branch datos-pronosticos; the browser
   reads it when the panel comes into view. The run of the day before stays until the new one arrives. The place is the town
   (cabecera), not the centre of the municipio. Usage: HoraAHora.crear(element) */
"use strict";
const HoraAHora = (() => {
const DATOS = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/datos-pronosticos/horas-ideam.json", CARPETA = "https://bart.ideam.gov.co/wrfideam/new_modelo/WRF00COLOMBIA/tif/";
const HORA = 3600, LLUEVE = .1, FUERTE = 2.5, VIEJA = 36 * HORA;      // seconds; mm in one hour that count as rain, and as more than light rain; age of the run that gets a warning
const AN = 50, ALTO = 262, Y = {dia:14, hora:36, ico:68, t0:98, t1:150, mm0:206, viento:226, vel:250};      // column width and rows of the strip, px
const SEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], RUMBO = ["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"];
const num = (v, d = 0) => v.toLocaleString("es-CO", {minimumFractionDigits:d, maximumFractionDigits:d});
const local = s => new Date((s - 5 * HORA) * 1000);      // Colombia time, read with the getUTC… functions
const fecha = s => dia(s).slice(4);
const h12 = h => `${h % 12 || 12} ${h < 12 ? "a. m." : "p. m."}`, corta = h => h === 12 ? "12 m" : `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const dia = s => { const f = local(s); return `${SEM[f.getUTCDay()]} ${String(f.getUTCDate()).padStart(2, "0")}/${String(f.getUTCMonth() + 1).padStart(2, "0")}`; };

let guardado = null;                                    // {en, r}: the file, asked again every half hour
async function pedir(){
  if (guardado && Date.now() - guardado.en < HORA * 500) return guardado.r;
  const a = new AbortController(), t = setTimeout(() => a.abort(), 25000);
  try {
    const x = await fetch(DATOS, {signal:a.signal, cache:"no-cache"}); if (!x.ok) throw new Error(x.status);
    const r = await x.json(); guardado = {en:Date.now(), r}; return r;
  } finally { clearTimeout(t); }
}
function punto(R, mun, i){
  const o = R.mun[mun], s = R.t0 + i * HORA, h = local(s).getUTCHours(), noche = h < 6 || h >= 18, mm = o.mm[i], c = o.c[i]; if (o.t[i] == null) return null;
  const [e, n] = mm >= LLUEVE ? (mm >= FUERTE ? ["🌧️", "lluvia"] : [noche ? "🌧️" : "🌦️", "lluvia ligera"]) : c == null ? ["", ""]
    : noche ? (c < 60 ? ["🌙", c < 35 ? "despejado" : "algunas nubes"] : ["☁️", "nublado"]) : c < 35 ? ["☀️", "soleado"] : c < 70 ? ["⛅", "parcialmente nublado"] : ["☁️", "nublado"];
  return {s, h, e, n, t:o.t[i], mm, c, v:o.v[i], d:o.d[i], hu:o.h[i]};
}

function crear(el){
  el.innerHTML = `<style>
    .ph-cab{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center} .ph-cab h2{margin:0;flex:1 1 150px} .ph-cab select{font:inherit;color:var(--fg);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px 8px} .ph-cab .btn{padding:6px 10px}
    .ph-tira{overflow-x:auto;margin:8px 0;border-block:1px solid var(--line);outline-offset:2px;scrollbar-width:thin} .ph-tira svg{display:block;cursor:pointer;user-select:none;-webkit-user-select:none}
    .ph-tira text{font:12.5px var(--sans);fill:var(--fg);text-anchor:middle;font-variant-numeric:tabular-nums} .ph-tira .g{fill:var(--muted)} .ph-tira .f{font-weight:700} .ph-tira .e{font-size:20px} .ph-tira .i{text-anchor:start}
    .ph-tira .azul{fill:var(--rain);font-size:11.5px}
    .ph-sub{margin:4px 0 0} .ph-fte{margin:6px 0 0} .ph-res{margin:0;min-height:2.8em}
  </style>
  <div class="ph-cab"><h2>Hora por hora <button type="button" class="info" data-info="horas" aria-label="De dónde sale este pronóstico">i</button></h2><select aria-label="Municipio"></select><span><button class="btn" data-p="-1" aria-label="Horas anteriores">‹ Antes</button> <button class="btn" data-p="1" aria-label="Horas siguientes">Después ›</button></span></div>
  <p class="sub ph-sub"></p><div class="ph-tira" tabindex="0" role="group" aria-label="Pronóstico hora por hora. Use las flechas para cambiar de hora."></div><p class="ph-res" aria-live="polite"></p><p class="sub ph-fte"></p>`;
  const q = s => el.querySelector(s), tira = q(".ph-tira"), sel = q("select"); let R = null, P = [], S = 0, MUN = "", turno = 0;

  function pintar(){
    const ya = Math.floor(Date.now() / 1000 / HORA) * HORA, sela = P[S]?.s;
    P = R.mun[MUN].t.map((_, i) => R.t0 + i * HORA >= ya ? punto(R, MUN, i) : null).filter(Boolean);
    if (!P.length) { tira.innerHTML = ""; q(".ph-sub").textContent = ""; q(".ph-res").textContent = `La última corrida del modelo del IDEAM es del ${fecha(R.t0)} y ya no tiene horas por venir.`; return; }
    S = Math.max(0, P.findIndex(p => p.s === sela));
    const W = P.length * AN, ts = P.map(p => p.t), a = Math.min(...ts), b = Math.max(...ts, a + 4), yt = t => Y.t1 - (t - a) / (b - a) * (Y.t1 - Y.t0 - 8), x = i => i * AN + AN / 2;
    const mx = Math.max(5, ...P.map(p => p.mm || 0)), alto = v => Math.max(2, 34 * v / mx);
    tira.innerHTML = `<svg width="${W}" height="${ALTO}" aria-hidden="true"><rect class="marca" y="20" width="${AN - 4}" height="${ALTO - 22}" rx="7" fill="var(--rain)" fill-opacity=".16" stroke="var(--rain)" stroke-opacity=".6"/>
      <path d="M0 ${Y.mm0 + .5}H${W}" stroke="var(--line)"/>`
      + P.map((p, i) => { const nuevo = !i || p.h === 0;
        return (nuevo ? `${i ? `<path d="M${i * AN + .5} 2V${ALTO}" stroke="var(--muted)" stroke-dasharray="2 3"/>` : ""}<text class="f i ph-dia" data-x="${i * AN + 6}" x="${i * AN + 6}" y="${Y.dia}">${dia(p.s)}</text>` : "")
        + `<text class="${p.s === ya ? "f" : "g"}" x="${x(i)}" y="${Y.hora}">${p.s === ya ? "ahora" : corta(p.h)}</text><text class="e" x="${x(i)}" y="${Y.ico}">${p.e}</text>`
        + (p.mm >= LLUEVE ? `<rect x="${x(i) - 11}" y="${Y.mm0 - alto(p.mm)}" width="22" height="${alto(p.mm)}" rx="3" fill="var(--rain)"/><text class="azul" x="${x(i)}" y="${Y.mm0 - alto(p.mm) - 4}">${num(p.mm, 1)}</text>` : "")
        + (p.d == null ? "" : `<path transform="translate(${x(i)} ${Y.viento}) rotate(${Math.round(p.d)})" d="M0-7V7M-4 3L0 7L4 3" fill="none" stroke="var(--fg)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`)
        + `<text x="${x(i)}" y="${Y.vel}">${p.v == null ? "–" : num(p.v)}</text>`; }).join("")
      + `<polyline points="${P.map((p, i) => `${x(i)},${yt(p.t).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--fg)" stroke-width="2" stroke-linejoin="round"/>`
      + P.map((p, i) => `<circle cx="${x(i)}" cy="${yt(p.t).toFixed(1)}" r="${i ? 2.5 : 4}" fill="var(--fg)"/><text class="f" x="${x(i)}" y="${(yt(p.t) - 9).toFixed(1)}">${num(p.t)}°</text>`).join("") + "</svg>";
    q(".ph-sub").textContent = "Temperatura en °C, lluvia en mm (barras), viento en km/h. Toque una hora para ver el detalle.";
    const vieja = Date.now() / 1000 - R.t0 > VIEJA;
    q(".ph-fte").innerHTML = `${vieja ? "⚠️ El IDEAM no ha publicado una corrida más reciente. " : ""}Fuente: <a href="${CARPETA}" target="_blank" rel="noopener">IDEAM, modelo WRF</a>, corrida del ${fecha(R.t0)} (00 UTC). Temperatura ajustada por el SAT a la altura de la cabecera. Es la salida de un modelo, no un pronóstico oficial para el municipio.`;
    elegir(S);
  }
  function elegir(i, ver){
    S = Math.max(0, Math.min(P.length - 1, i)); const p = P[S]; if (!p) return;
    tira.querySelector(".marca").setAttribute("x", S * AN + 2);
    if (ver) { const x = S * AN; if (x < tira.scrollLeft) tira.scrollLeft = x; else if (x + AN > tira.scrollLeft + tira.clientWidth) tira.scrollLeft = x + AN - tira.clientWidth; }
    const partes = [p.n, `${num(p.t)} °C`, p.mm == null ? "" : p.mm >= LLUEVE ? `${num(p.mm, 1)} mm de lluvia` : "sin lluvia",
      p.v == null ? "" : `viento ${p.v < 1 || p.d == null ? "en calma" : `del ${RUMBO[Math.round(p.d / 45) % 8]} a ${num(p.v)} km/h`}`, p.c == null ? "" : `nubes ${num(p.c)} %`, p.hu == null ? "" : `humedad ${num(p.hu)} %`];
    const r = q(".ph-res"), b = document.createElement("b"); b.textContent = `${S || P[0].s > Date.now() / 1000 ? "" : "Ahora, "}${dia(p.s)}, ${h12(p.h)}: `; r.replaceChildren(b, partes.filter(Boolean).join(" · "));
  }
  // the day of the first hours in view stays written at the left edge
  function fijarDia(){ const ds = [...tira.querySelectorAll(".ph-dia")]; ds.forEach((d, i) => { const x = +d.dataset.x, fin = ds[i + 1] ? +ds[i + 1].dataset.x - 72 : Infinity; d.setAttribute("x", Math.max(x, Math.min(tira.scrollLeft + 6, fin))); }); }
  tira.addEventListener("scroll", fijarDia, {passive:true});
  async function mostrar(mun){
    const n = ++turno; MUN = mun; R = null; P = []; q(".ph-sub").textContent = "Cargando…"; q(".ph-res").textContent = q(".ph-fte").textContent = ""; tira.innerHTML = `<svg width="1" height="${ALTO}"></svg>`;
    try { const r = await pedir(); if (n !== turno) return; R = r;
      if (sel.options.length < 2) { sel.innerHTML = Object.keys(r.mun).map(n => `<option>${n}</option>`).join(""); sel.value = MUN = r.mun[mun] ? mun : "Ibagué"; }
      S = 0; pintar(); tira.scrollLeft = 0; }
    catch (e) { if (n !== turno) return; console.warn(e); tira.innerHTML = ""; q(".ph-sub").textContent = e.message === "404" ? "Todavía no hay una corrida guardada del modelo del IDEAM. Intente en unos minutos." : "No se pudo cargar el pronóstico por horas.";
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Volver a intentar"; b.onclick = () => mostrar(MUN); q(".ph-res").replaceChildren(b); }
  }
  const LS = "satTolima.horasMun"; let guardada = null; try { guardada = localStorage.getItem(LS); } catch {}
  sel.add(new Option(guardada || "Ibagué"));      // the full list comes with the data
  sel.onchange = () => { try { localStorage.setItem(LS, sel.value); } catch {} mostrar(sel.value); };
  // nothing is downloaded until the panel is near the screen; a page left open moves on with the clock
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); mostrar(sel.value); } }, {rootMargin:"300px"}); io.observe(el);
  setInterval(async () => { if (!R || document.hidden || P[0]?.s === Math.floor(Date.now() / 1000 / HORA) * HORA) return;
    const n = turno; try { const r = await pedir(); if (n === turno) R = r; } catch {} if (n === turno && R) { const x = tira.scrollLeft; pintar(); tira.scrollLeft = x; } }, 60000);
  el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => tira.scrollBy({left:b.dataset.p * Math.floor(tira.clientWidth * .8 / AN) * AN, behavior:"smooth"}));
  const enX = e => Math.floor((e.clientX - tira.getBoundingClientRect().left + tira.scrollLeft) / AN);
  tira.addEventListener("click", e => { if (R && e.target !== tira) elegir(enX(e)); });
  tira.addEventListener("pointermove", e => { if (R && e.pointerType === "mouse" && e.buttons === 1 && e.target !== tira) elegir(enX(e)); });      // a finger scrolls the strip instead
  tira.addEventListener("keydown", e => { const k = {ArrowLeft:-1, ArrowRight:1}[e.key]; if (k && R) { e.preventDefault(); elegir(S + k, true); } });
}
return {crear};
})();
