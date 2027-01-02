/* ⛈️ Tormentas pasadas del Tolima in the Visor de lluvia 3D (Jack 2027-01-02, after the «Storms have a shape» part of rainsimulator.com).
   A gallery with one card per storm: its shape (rain of every 10 minutes), its peak and its total. Opening one puts that storm in the viewer in place of
   the last 24 hours: NOAA's clouds and rain and IDEAM's gauges of those hours, with the shape over the time bar, until «Volver a hoy».
   Real records, not profiles drawn by hand: MEASURED by IDEAM (the bars, the totals, the gauges), ESTIMATED by NOAA (rain of the satellite),
   REGISTERED by UNGRD (what happened). The page only adds up readings; «mm por hora» = the mm of 10 minutes × 6.
   Data: data/tormentas/ (tools/tormentas.py; the list is in tools/tormentas.json). All times in Colombia time.
   Usage: const T = Tormentas.crear({S, esc, num, mmT, hora, km, enGeo…, poner, idx, periodo, ir}); T.abrir() gallery; T.entrar(id); T.salir();
     T.medida(station, t), T.lado(panel), T.hora(ms), T.globo(station, t): what visor-lluvia.js asks for while S.tor is on */
const Tormentas = (() => {
"use strict";
const DIR = "data/tormentas/", VER = "?v=1", MIN10 = 6e5, H = 36e5;
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const llano = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), bo = ms => new Date(ms - 5 * H);
const fecha = ms => { const d = bo(ms); return `${d.getUTCDate()} de ${MES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`; };
const dura = ms => { const m = Math.round(ms / 6e4), h = Math.floor(m / 60); return [h && `${h} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(" "); };
const CSS = `#tord{width:min(1040px,calc(100vw - 24px));max-height:min(88dvh,860px);padding:0}#tord .cab{position:sticky;top:0;z-index:1;background:#fff;padding:18px 20px 12px;border-bottom:1px solid var(--line)}#tord .cab p{margin:2px 40px 10px 0;color:var(--muted);font-size:13.5px}
.tor-f{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.tor-f input{flex:1 1 190px;min-width:0;border:1px solid #b9c2bf;border-radius:8px;padding:8px 10px}.tor-f select{padding:8px;border-radius:8px}#tord .cab .seg button{padding:6px 11px}
.tor-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px;padding:14px 20px 22px}.tor-c{display:flex;flex-direction:column;text-align:left;border:1px solid var(--line);border-radius:10px;background:#fff;padding:12px 14px;gap:2px}.tor-c:hover{border-color:var(--navy);background:#f8fafc}.tor-c:focus-visible{outline:3px solid #2a63b0;outline-offset:2px}
.tor-c h3{font-size:16px;line-height:1.25;margin:0;color:var(--fg)}.tor-c small{color:var(--muted);font-size:13px;line-height:1.35}.tor-c svg{display:block;width:100%;height:84px;margin:8px 0 2px}.tor-c .n{display:flex;gap:14px;font-size:13px;color:var(--muted);margin-top:6px}.tor-c .n b{display:block;font:600 19px/1.1 var(--cond);color:var(--navy);font-variant-numeric:tabular-nums}
.tor-c .e{font-size:13px;line-height:1.35;color:#7a2e00;margin-top:7px}.tor-c .v{margin-top:auto;padding-top:9px;font-weight:600;color:var(--navy)}.tor-svg text{font:11px var(--sans);fill:var(--muted);font-variant-numeric:tabular-nums}
[data-ic=rayo]{--ic:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 15a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.500 1A3.500 3.500 0 0 1 17.500 15M13 11l-3 5h4l-3 5'/%3E%3C/svg%3E")}
#tort{display:none;flex:none;align-items:center;gap:8px;background:var(--navy);color:#fff;padding:6px 12px;font-size:14px;line-height:1.25}#tort span{flex:1;min-width:0}#tort button{border:1px solid #ffffff80;background:none;color:#fff;border-radius:8px;padding:6px 10px;font-weight:600;white-space:nowrap}#tort button.p{background:#fff;color:var(--navy)}
.tor-on #tort{display:flex}.tor-on :is(#btor,#act,#ya,#aldia,#bsond,#bagua,#breg,#rio,#lcomp,#limg,#lenl),.tor-on #izq>.seg,.tor-on .f2{display:none!important}
#torb{display:none;margin:4px 8px 0}.tor-on #torb{display:block}.tor-on .barra.pleg #torb{display:none}#torb svg{display:block;width:100%;height:58px}#torb rect{fill:#b9cde6}#torb rect.ya{fill:#2a63b0}#torb rect.va{fill:#0b2a5b}#torb p{margin:0 0 2px;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}#torb p b{color:var(--navy);font:600 17px/1.2 var(--cond)}
.tor-l{margin:6px 0;padding:0 0 0 18px}.tor-l li{margin:3px 0}
@media (max-width:900px){#tord .cab{padding:14px 14px 10px}.tor-g{padding:12px 14px 20px;grid-template-columns:1fr}#torb svg{height:44px}#tort{padding:6px 10px;font-size:13px}}`;

function crear(o){
  const {S, esc, num, mmT, hora, tabla, poner, ir} = o; let I = null, pI = null, A = null, turno = 0, filtro = "", solo = "t", orden = "pico";
  document.head.append(Object.assign(document.createElement("style"), {textContent:CSS}));
  const d = Object.assign(document.createElement("dialog"), {id:"tord"}); d.setAttribute("aria-labelledby", "tordt"); document.body.append(d);
  const tira = Object.assign(document.createElement("div"), {id:"tort"}); tira.innerHTML = `<span></span><button type="button" data-tor="lista">Otras</button><button type="button" class="p" data-tor="hoy">Volver a hoy</button>`; document.querySelector(".mapcol").prepend(tira);
  const graf = Object.assign(document.createElement("div"), {id:"torb"}); document.querySelector(".tl").before(graf);
  const J = async u => { const r = await fetch(DIR + u + VER); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
  const lista = () => pI ||= J("indice.json").then(x => I = x.t).catch(e => { pI = null; throw e; });
  const efecto = x => { const n = (v, a, b) => v ? `${num(v)} ${v === 1 ? a : b}` : "", q = [n(x[5], "persona fallecida", "personas fallecidas"), n(x[3], "persona afectada", "personas afectadas"), n(x[4], "vivienda dañada", "viviendas dañadas")].filter(Boolean).join(", "); return `${esc(x[2])} en ${esc(x[0])}${q ? `: ${q}` : ""}`; };

  // ---------- the shape of a storm: the same height scale on every card, so they can be compared ----------
  const TOPE = () => Math.ceil(Math.max(...I.map(t => t.pico)) / 50) * 50;
  function forma(t){ const W = 300, A_ = 64, mx = TOPE(), i0 = Math.max(0, (t.de - t.t0) / MIN10), i1 = (t.a - t.t0) / MIN10, v = t.v.slice(i0, i1), a = (W - 26) / v.length, y = q => 6 + (A_ - 6) * (1 - q / mx); let s = "";
    for (let q = 0; q <= mx; q += 100) s += `<path d="M26 ${y(q)}H${W}" stroke="#dfe5e3"/><text x="21" y="${y(q) + 4}" text-anchor="end">${q}</text>`;
    v.forEach((q, i) => { if (q > 0) s += `<rect x="${(26 + i * a + a * .08).toFixed(1)}" y="${y(q * 6).toFixed(1)}" width="${(a * .84).toFixed(1)}" height="${(A_ - y(q * 6)).toFixed(1)}" fill="#2a63b0"/>`; });
    return `<svg class="tor-svg" viewBox="0 0 ${W} 82" role="img" aria-label="Fuerza de la lluvia cada 10 minutos, pico de ${t.pico} mm por hora">${s}<text x="26" y="78">${hora(t.de)}</text><text x="${W}" y="78" text-anchor="end">${hora(t.a)}</text></svg>`; }
  function tarjetas(){ const q = llano(filtro.trim()), v = I.filter(t => (solo === "t" || t.efectos.length) && (!q || llano(`${t.lugar} ${t.mun} ${t.est} ${fecha(t.de)}`).includes(q))).sort((a, b) => orden === "fecha" ? b.t0 - a.t0 : b[orden] - a[orden]);
    d.querySelector(".tor-g").innerHTML = v.map(t => `<button type="button" class="tor-c" data-tor="${t.id}"><h3>${esc(t.lugar)}</h3><small>${fecha(t.de)}. Estación ${esc(t.est)}</small>${forma(t)}<span class="n"><span><b>${num(t.pico)}</b>mm/h en el pico</span><span><b>${num(t.mm)}</b>mm en total</span><span><b>${dura(t.a - t.de)}</b>duró</span></span>${t.efectos.length ? `<span class="e">${efecto(t.efectos[0])}${t.efectos.length > 1 ? `. Hay ${t.efectos.length - 1} ${t.efectos.length === 2 ? "registro" : "registros"} más` : ""}</span>` : ""}<span class="v">Ver la tormenta ▸</span></button>`).join("") || `<p>Ninguna tormenta coincide con esa búsqueda.</p>`;
    d.querySelectorAll("[data-tf]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tf === solo)); }
  async function abrir(){ try { await lista(); } catch (e) { console.warn(e); return o.dice("No se pudo leer la lista de tormentas. Revise la conexión e intente de nuevo."); }
    d.innerHTML = `<div class="cab"><button type="button" class="x" data-tor="cerrar" aria-label="Cerrar">✕</button><h2 id="tordt">Tormentas pasadas en el Tolima</h2><p>La intensidad de la lluvia cada 10 minutos, en mm por hora, como la midió el IDEAM. Todas están a la misma escala. Abra una para verla en el mapa con las nubes y la lluvia de NOAA.</p>
      <div class="tor-f"><input type="search" placeholder="Buscar municipio, estación o fecha" aria-label="Buscar una tormenta"><div class="seg" role="group" aria-label="Cuáles"><button type="button" data-tf="t">Todas (${I.length})</button><button type="button" data-tf="e">Con emergencia (${I.filter(t => t.efectos.length).length})</button></div>
      <select aria-label="Ordenar"><option value="pico">Mayor intensidad</option><option value="mm">Mayor acumulado</option><option value="fecha">Más recientes</option></select><button type="button" class="info" data-tor="info" aria-label="Origen de los datos">i</button></div><div class="tor-i" hidden>${INFO}</div></div><div class="tor-g"></div>`;
    d.querySelector("input").value = filtro; d.querySelector("input").oninput = e => { filtro = e.target.value; tarjetas(); }; d.querySelector("select").value = orden; d.querySelector("select").onchange = e => { orden = e.target.value; tarjetas(); }; tarjetas(); if (!d.open) d.showModal(); d.scrollTop = 0; }
  const INFO = `<p style="margin:10px 0 0">No son todas las tormentas: son ${"{n}"} de las más fuertes que midieron las estaciones automáticas del IDEAM desde 2020, seleccionadas en distintos municipios. Antes de 2020, NOAA no tiene en su archivo abierto la lluvia ni la altura de las nubes.</p><p style="margin:6px 0 0"><b>Medido:</b> las barras y los totales, IDEAM (datos.gov.co). <b>Estimado:</b> la lluvia del satélite, NOAA. <b>Registrado:</b> las emergencias de ese día o el siguiente en los municipios donde llovió, UNGRD. Que coincidan en la fecha no demuestra que esa lluvia las haya causado.</p>`;

  // ---------- one storm, in the form the viewer reads ----------
  async function traer(id){
    const [x, im] = await Promise.all([J(id + ".json"), fetch(DIR + id + ".webp" + VER).then(r => { if (!r.ok) throw new Error(id + " " + r.status); return r.blob(); }).then(b => createImageBitmap(b, {colorSpaceConversion:"none", premultiplyAlpha:"none"}))]);
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); im.close();
    const {nx, ny, cols, enc} = x, alt = x.det === 2 ? "ht2" : "ht", por = new Map(x.f.map((t, i) => [t, i])), C = new Map();
    const campo = (t, p) => { const k = p === "ht2" ? "ht" : p, e = enc[k], j = ["ht", "tb", "rr2"].indexOf(k), i = por.get(t); if (i === undefined || j < 0) return null; const a = g.getImageData(i % cols * nx, Math.floor(i / cols) * ny, nx, ny).data, q = new Float32Array(nx * ny); for (let n = 0; n < q.length; n++) { const v = a[4 * n + j]; q[n] = v ? e.b + (v - 1) * e.a : NaN; } return q; };
    const cache = {size:0, has:() => true, set(){}, get:async k => { if (!C.has(k)) { const [t, p] = k.split("/"); C.set(k, campo(t, p)); } return C.get(k); }};
    const frames = x.f.map(t => ({t, ms:Date.UTC(+t.slice(0, 4), t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13)), p:[alt, "tb", "rr2"]}));
    return {x, idx:{sat:x.sat, nx, ny, step:x.step, bbox:x.bbox, enc, frames, cache}, est:Object.assign(x.est.map(e => ({...e, id:e.k, ms:0})), {ult:x.t0 + (x.n - 1) * MIN10})}; }
  async function entrar(id){ const yo = ++turno; try { const t = (await lista()).find(q => q.id === id); if (!t) return false; d.close(); o.dice("Cargando la tormenta…", true); const q = await traer(id); if (yo !== turno) return false;
      A = {...q, t, p:q.est.find(e => e.k === t.k)}; document.body.classList.add("tor-on"); tira.querySelector("span").innerHTML = `<b>Tormenta pasada.</b> ${esc(t.lugar)}, ${fecha(t.de)}`; dibujar(); rotulo("La tormenta"); const f = document.querySelector(".flota"); if (innerWidth <= 900 && !f.classList.contains("pleg")) f.querySelector(".plb").click();   // on a phone the buttons go out of the way
      await poner({id, idx:q.idx, est:q.est, en:[A.p.lon, A.p.lat]}); return true; }
    catch (e) { console.warn("Tormenta", e); o.dice("No se pudo cargar esa tormenta. Revise la conexión e intente de nuevo."); return false; } }
  function salir(){ turno++; document.body.classList.remove("tor-on"); rotulo("Punto o cuenca"); const p = poner(null); A = null; return p; }

  const rotulo = t => { document.querySelector("[data-h=der]").textContent = t; };

  // ---------- measured since the start of the storm up to t ----------
  const hasta = t => Math.max(0, Math.min(A.x.n - 1, Math.floor((t - A.x.t0) / MIN10 + .01)));
  function medida(s, t){ const n = hasta(t); let mm = 0, k = 0; for (let i = 0; i < n; i++) if (s.v[i] != null) { mm += s.v[i]; k++; } return {mm, h:n / 6, n:k, pide:n, fin:A.x.t0 + n * MIN10}; }
  // the shape over the time bar: each bar ends at the moment of the bar where its 10 minutes end
  function dibujar(){ const v = A.p.v, mx = Math.max(...v.map(q => q || 0)) * 6, n = v.length; graf.innerHTML = `<p></p><svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" aria-hidden="true">${v.map((q, i) => q == null ? `<rect x="${i}" y="0" width="1" height="100" style="fill:#e9edec"/>` : `<rect data-i="${i}" x="${i + .07}" y="${100 - q * 600 / mx}" width=".86" height="${q * 600 / mx}"/>`).join("")}</svg>`; }
  function hora_(ms){ if (!A) return; const n = hasta(ms), v = A.p.v[n - 1], q = medida(A.p, ms); graf.querySelectorAll("[data-i]").forEach(r => { r.classList.toggle("ya", +r.dataset.i < n - 1); r.classList.toggle("va", +r.dataset.i === n - 1); });
    graf.querySelector("p").innerHTML = `${esc(A.p.n)}: <b>${n ? v == null ? "sin lectura" : `${num(v * 6)} mm/h` : "0 mm/h"}</b> ahora, <b>${mmT(q.mm)}</b> desde el comienzo`; }

  // ---------- right panel ----------
  function lado(e){ const t = A.t, ms = o.ahora(), I_ = o.idx(), P = o.periodo(24), sat = (la, lo) => { const c = GoesProd.cellOf(I_, la, lo); return c < 0 || !P ? "–" : mmT(P.c(c)); }; let h = "", L = A.est;
    if (S.pt) { const {la, lo, n} = S.pt; h = `<button type="button" class="b" id="soltar">✕ Quitar punto</button><h2>${esc(n)}</h2><div class="gran"><b>${sat(la, lo)}</b><span>estimó el satélite de NOAA desde las ${hora(A.x.t0)} hasta las ${hora(ms)}</span></div>`; L = [...L].sort((a, b) => o.km(la, lo, a.lat, a.lon) - o.km(la, lo, b.lat, b.lon)).slice(0, 4); }
    else { h = `<h2>${esc(t.lugar)}</h2><p class="sub">${fecha(t.de)}, ${hora(t.de)} a ${hora(t.a)}. Medido por el IDEAM en la estación ${esc(t.est)}, ${esc(t.mun)}.</p><div class="tot"><div><small>Pico</small><b>${num(t.pico)}</b><small>mm/h</small></div><div><small>En 1 hora</small><b>${num(t.h1)}</b><small>mm</small></div><div><small>Total</small><b>${num(t.mm)}</b><small>mm</small></div></div><p class="sub">El pico corresponde a los 10 minutos más intensos, expresados en mm por hora. Duró ${dura(t.a - t.de)}.</p>`;
      h += `<h3>Emergencias registradas</h3>` + (t.efectos.length ? `<ul class="tor-l">${t.efectos.map(x => `<li>${efecto(x)}.</li>`).join("")}</ul><p class="sub">UNGRD, ese día o el siguiente, donde llovió. La coincidencia de fecha no demuestra la causa.</p>` : `<p class="sub">${t.de > Date.UTC(2025, 11, 29) ? "Los registros abiertos de la UNGRD llegan hasta diciembre de 2025." : "La UNGRD no tiene una por lluvia ese día ni el siguiente donde llovió."}</p>`) + (t.pag && !SimMapa.solo ? `<p><a href="${t.pag}">Ver la simulación de la avenida torrencial</a></p>` : "");
      L = [...L].map(s => [s, medida(s, ms).mm]).sort((a, b) => (b[0] === A.p) - (a[0] === A.p) || b[1] - a[1]).slice(0, 7).map(x => x[0]); }
    h += `<h3>Estaciones y satélite hasta las ${hora(ms)}</h3>` + tabla(["IDEAM", "Medido", "Satélite allí"], L.map(s => { const q = medida(s, ms); return [`<button type="button" data-est="${s.k}">${esc(s.n)}</button><small>${esc(s.mun)}${S.pt ? `, a ${num(o.km(S.pt.la, S.pt.lo, s.lat, s.lon))} km` : ""}</small>`, mmT(q.mm) + (q.n < q.pide * .9 ? "<small>faltan lecturas</small>" : ""), sat(s.lat, s.lon)]; })) + `<p class="sub">Suman desde las ${hora(A.x.t0)}. Si no coinciden, dé prioridad al valor medido: el satélite (${A.x.sat}) estima la lluvia a partir de las nubes y puede desplazarse algunos kilómetros.</p>`;
    if (!S.pt) h += `<p><button type="button" class="b" data-tor="enviar">Compartir esta tormenta</button></p>`;
    e.innerHTML = h; }
  const globo = (s, t) => { const q = medida(s, t), v = s.v, i = v.reduce((m, x, k) => (x || 0) > (v[m] || 0) ? k : m, 0), to = v.reduce((a, b) => a + (b || 0), 0); return `<h2>${esc(s.n)}</h2><p class="sub">${esc(s.mun)}. Estación del IDEAM, lluvia medida</p><div class="gran"><b>${mmT(q.mm)}</b><span>desde las ${hora(A.x.t0)} hasta las ${hora(q.fin)}</span></div>${o.barras(v.map((x, k) => { const a = A.x.t0 + k * MIN10; return {t:a, v:x, l:k % Math.ceil(v.length / 5) ? "" : hora(a), tip:`${hora(a)} a ${hora(a + MIN10)}: ${x == null ? "sin lectura" : mmT(x)}`}; }), "Lluvia medida cada 10 minutos, en mm", 1)}<p class="sub">En toda la tormenta: ${mmT(to)}.${v[i] ? ` Máximo: ${mmT(v[i])} en 10 minutos, a las ${hora(A.x.t0 + (i + 1) * MIN10)}.` : ""}</p>`; };
  document.addEventListener("click", e => { const b = e.target.closest("[data-tor],[data-tf]"); if (e.target === d) return d.close(); if (!b) return; if (b.dataset.tf) { solo = b.dataset.tf; return tarjetas(); } const k = b.dataset.tor;
    if (k === "cerrar") d.close(); else if (k === "lista") { o.parar(); abrir(); } else if (k === "hoy") salir(); else if (k === "info") { const q = d.querySelector(".tor-i"); q.innerHTML = INFO.replace("{n}", I.length); q.hidden = !q.hidden; }
    else if (k === "enviar") { o.parar(); const u = `visor-lluvia.html?solo=1&tormenta=${A.t.id}`; SinLogos.compartir({titulo:"Compartir esta tormenta", texto:"Quien abra el enlace ve esta tormenta en el visor, sin el tablero. No requiere cuenta.", con:u, sin:u + "&neutro=1"}); }
    else entrar(k); });
  return {abrir, entrar, salir, medida, lado, hora:hora_, globo, get que(){ return A?.t; }, get ini(){ return A?.x.t0; }};
}
return {crear, pide:new URLSearchParams(location.search).get("tormenta")};
})();
window.Tormentas = Tormentas;
