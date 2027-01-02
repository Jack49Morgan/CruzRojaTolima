// 🔎 Buscar un lugar por su nombre, solo dentro del Tolima: primero en los nombres geográficos oficiales del IGAC
// (data/cem/nombres.json, 23.906 nombres, tools/colombia_en_mapas.py; Jack 2026-12-24) y después en OpenStreetMap (Nominatim).
// Los del IGAC funcionan aunque OpenStreetMap no responda.
// LugarOSM.adjuntar(input, alElegir) pone un botón 🔎 junto al campo; al pulsarlo (o Enter) muestra hasta 8 resultados
// y alElegir({nombre, municipio, lat, lon, texto}) recibe el que se toque.
// Nominatim pide máximo una consulta por segundo: solo se busca al pulsar, nunca mientras se escribe.
"use strict";
const LugarOSM = (() => {
  const VIEWBOX = "-76.15,5.35,-74.40,2.85";   // Tolima (oeste, norte, este, sur)
  let ultima = 0;
  function css(){
    if (document.getElementById("losm-css")) return;
    const s = document.createElement("style"); s.id = "losm-css";
    s.textContent = `.losm{position:relative;display:flex;gap:6px;align-items:stretch}.losm>input{flex:1;min-width:0}
.losm>button{flex:none;white-space:nowrap}
.losm-r{position:absolute;left:0;right:0;top:100%;z-index:60;margin-top:2px;background:#eef1f6;border:2px solid #0b2a5b;border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,.25);max-height:320px;overflow:auto}
.losm-r button{display:block;width:100%;text-align:left;border:0;background:none;padding:10px 12px;font:inherit;color:#0b1f3a;cursor:pointer;border-bottom:1px solid #c9d1de}
.losm-r button:last-child{border-bottom:0}.losm-r button:hover,.losm-r button:focus{background:#0b2a5b;color:#fff}
.losm-r b{font-weight:700}.losm-r small{display:block;opacity:.75;font-size:12px}.losm-r .nada{padding:10px 12px;font-size:13px;color:#0b1f3a}
.losm-c{position:relative}.losm-c>button{width:34px;height:34px;border:0;border-radius:4px;background:#fff;font-size:16px;cursor:pointer;padding:0}.losm-c>div{position:absolute;left:42px;top:0;width:min(300px,calc(100vw - 90px));background:#fff;border-radius:10px;padding:8px;box-shadow:0 3px 16px #0005;z-index:5}
.losm-g{padding:6px 12px 4px;font-size:11.5px;font-weight:700;color:#0b2a5b;background:#dde3ee}
.losm-cr{font-size:11px;color:var(--muted,#667);margin-top:2px}`;
    document.head.append(s);
  }
  const enTolima = x => /tolima/i.test((x.address || {}).state || "") || (!(x.address || {}).state && /tolima/i.test(x.display_name || ""));
  const muni = a => a.city || a.town || a.village || a.municipality || a.county || "";
  async function buscar(q){
    const espera = 1100 - (Date.now() - ultima); if (espera > 0) await new Promise(r => setTimeout(r, espera));
    ultima = Date.now();
    // the box also covers parts of Huila, Cundinamarca, Caldas…: ask for more and keep only what OSM puts in the Tolima
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=25&countrycodes=co&bounded=1&viewbox=${VIEWBOX}&accept-language=es&q=${encodeURIComponent(q)}`;
    const r = await fetch(u, {headers:{Accept:"application/json"}});
    if (!r.ok) throw new Error("OpenStreetMap respondió " + r.status);
    return (await r.json()).filter(enTolima).slice(0, 8).map(x => {
      const a = x.address || {}, m = muni(a), nombre = x.name || String(x.display_name || "").split(",")[0];
      const extra = [a.hamlet || a.neighbourhood || a.suburb, m].filter(v => v && v !== nombre);
      return {nombre, municipio:m, lat:+(+x.lat).toFixed(6), lon:+(+x.lon).toFixed(6), texto:[nombre, ...extra].join(", "), detalle:x.display_name};
    });
  }
  // ---------- official names (IGAC) ----------
  let igacP = null;
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ]+/g, " ").trim();
  const nombres = () => igacP ||= fetch("data/cem/nombres.json").then(r => { if (!r.ok) throw new Error("IGAC " + r.status); return r.json(); })
    .then(d => { d.k = d.n.map(x => norm(x[0] + (x[5] ? " " + x[5] : ""))); d.mk = d.mun.map(norm); d.tk = d.tipos.map(norm); return d; }).catch(e => { igacP = null; throw e; });
  // kinds that answer "where is it?" best go first when the name is the same
  const PRIMERO = ["cabecera municipal", "centro poblado", "vereda", "barrio", "sector", "rio", "quebrada"];
  const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "en", "y"]);
  function cerca(d, x){
    let mejor = null, km = 1e9; const c = Math.cos(x[4] / 1e5 * Math.PI / 180);
    for (const y of d.n) { const t = d.tk[y[1]]; if (t !== "cabecera municipal" && t !== "centro poblado" || y[0] === x[0]) continue;
      const q = Math.hypot((y[3] - x[3]) * c, y[4] - x[4]) * 1.1132e-3; if (q < km) { km = q; mejor = y; } }
    if (!mejor) return ""; const a = (Math.atan2((x[3] - mejor[3]) * c, x[4] - mejor[4]) * 180 / Math.PI + 360) % 360;
    return `a ${km.toLocaleString("es-CO", {maximumFractionDigits:1})} km al ${["norte", "nororiente", "oriente", "suroriente", "sur", "suroccidente", "occidente", "noroccidente"][Math.round(a / 45) % 8]} de ${mejor[0].replace(/^(Cabecera Municipal|Centro Poblado)( de)? /i, "")}`; }
  // every word must be in the name; the municipio or the kind ("vereda", "quebrada") may be written too
  async function buscarIGAC(q, tope = 12){
    const d = await nombres(), frase = norm(q), ws = frase.split(" ").filter(w => w && !VACIAS.has(w)); if (!ws.length) return [];
    const sin = s => s.split(" ").filter(w => !VACIAS.has(w)).join(" "), out = [];
    d.n.forEach((x, i) => { const k = d.k[i], pal = " " + k; let enNombre = 0, extra = 0;
      for (const w of ws) { if (pal.includes(" " + w)) enNombre += w.length; else if ((" " + d.mk[x[2]]).includes(" " + w) || (" " + d.tk[x[1]]).includes(" " + w)) extra++; else return; }
      if (!enNombre) return;
      const resto = ws.filter(w => pal.includes(" " + w)).join(" "), n = sin(k);
      const pr = PRIMERO.indexOf(d.tk[x[1]]);
      out.push([(n === resto ? 0 : n.startsWith(resto) ? 10 : 20) + (pr < 0 ? PRIMERO.length : pr) * .5 + Math.min(4, (n.length - enNombre) / 10), i]); });
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, tope).map(([, i], _, L_) => { const x = d.n[i], m = d.mun[x[2]], t = d.tipos[x[1]];
      const tipo = t[0] + t.slice(1).toLowerCase();
      // the IGAC repeats a name at several points: those say which town they are near
      const igual = L_.some(([, j]) => j !== i && d.n[j][0] === x[0] && d.n[j][1] === x[1] && d.n[j][2] === x[2]);
      return {nombre:x[0], municipio:m, lat:x[4] / 1e5, lon:x[3] / 1e5, texto:x[0] === m ? m : `${x[0]}, ${m}`, detalle:`${tipo} · ${m}${igual ? " · " + cerca(d, x) : ""}${x[5] ? ` · también «${x[5]}»` : ""}`, fuente:"IGAC"}; }); }
  // enMapa: optional function; adds "📍 Elegir en el mapa" to the results (always, and as the way out when nothing is found)
  function adjuntar(inp, alElegir, {boton = "🔎 Buscar", enMapa = null} = {}){
    css();
    const caja = document.createElement("div"); caja.className = "losm";
    inp.replaceWith(caja); caja.append(inp);
    const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = boton; b.title = "Buscar el lugar: nombres oficiales del IGAC y OpenStreetMap";
    const res = document.createElement("div"); res.className = "losm-r"; res.hidden = true;
    caja.append(b, res);
    const cr = document.createElement("div"); cr.className = "losm-cr"; cr.textContent = "Escriba el nombre del sitio y pulse 🔎 (nombres oficiales del IGAC y © OpenStreetMap).";
    caja.after(cr);
    let lista = [], turno = 0;
    const filas = (t, xs, base) => xs.length ? `<div class="losm-g">${t}</div>` + xs.map((x, i) => `<button type="button" data-i="${base + i}"><b>${esc(x.nombre)}</b><small>${esc(x.detalle)}</small></button>`).join("") : "";
    const ir = async () => {
      const q = inp.value.trim(), yo = ++turno; if (q.length < 3) { res.hidden = false; res.innerHTML = `<div class="nada">Escriba al menos 3 letras.</div>`; return; }
      b.disabled = true; b.textContent = "⏳";
      let ig = [], os = [], esperando = true, eI = null, eO = null;
      const pinta = () => { if (yo !== turno) return; lista = [...ig, ...os];
        res.innerHTML = filas("Nombres oficiales (IGAC)", ig, 0) + filas("OpenStreetMap", os, ig.length)
          + (esperando ? `<div class="nada">Buscando también en OpenStreetMap…</div>`
            : eO && eI ? `<div class="nada">No se pudo buscar: ${esc(eO.message)}</div>`
            : !lista.length ? `<div class="nada">No se encontró «${esc(q)}» en el Tolima. Intente con otro nombre o agregue el municipio${enMapa ? ", o márquelo en el mapa" : ""}.</div>`
            : eO ? `<div class="nada">OpenStreetMap no respondió; estos son los nombres del IGAC.</div>` : "")
          + (enMapa ? `<button type="button" data-mapa><b>📍 Elegir el punto en el mapa</b><small>Si el sitio no aparece en la lista</small></button>` : "");
        res.hidden = false; };
      const pO = buscar(q).then(x => { os = x; }, e => { eO = e; });
      try { ig = await buscarIGAC(q); } catch (e) { eI = e; }
      if (ig.length) pinta();   // the official names show at once, OpenStreetMap is added when it answers
      await pO; esperando = false; const y = res.scrollTop; if (yo === turno && (!ig.length || !res.hidden)) { pinta(); res.scrollTop = y; }
      if (yo === turno) { b.disabled = false; b.textContent = boton; }
    };
    b.onclick = ir;
    inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ir(); } if (e.key === "Escape") res.hidden = true; });
    res.addEventListener("click", e => { if (e.target.closest("[data-mapa]")) { res.hidden = true; return enMapa?.(); }
      const t = e.target.closest("[data-i]"); if (!t) return; res.hidden = true; alElegir(lista[+t.dataset.i]); });
    document.addEventListener("click", e => { if (!caja.contains(e.target)) res.hidden = true; });
    return caja;
  }
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  // name of the place at a point (for "Ubicar en mapa" when the Lugar box is empty)
  async function reverso(lat, lon){
    const espera = 1100 - (Date.now() - ultima); if (espera > 0) await new Promise(r => setTimeout(r, espera));
    ultima = Date.now();
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=17&accept-language=es&lat=${lat}&lon=${lon}`, {headers:{Accept:"application/json"}});
    if (!r.ok) throw new Error("OpenStreetMap respondió " + r.status);
    const x = await r.json(), a = x.address || {}, m = muni(a);
    const nombre = x.name || a.road || a.hamlet || a.neighbourhood || a.suburb || "";
    return [nombre, a.hamlet || a.neighbourhood || a.suburb, m].filter((v, i, l) => v && l.indexOf(v) === i).join(", ");
  }
  // 🔎 button on a Leaflet map: the place found gets a pin and a card. extra(r) → {html, listo(el)} adds buttons to that card
  function control(map, {posicion = "topleft", extra = null} = {}){
    css(); const c = L.control({position:posicion}); let pin = null;
    c.onAdd = () => { const d = L.DomUtil.create("div", "leaflet-bar losm-c");
      d.innerHTML = `<button type="button" title="Buscar un lugar por su nombre" aria-label="Buscar un lugar" aria-expanded="false">🔎</button><div hidden><input type="search" placeholder="Vereda, barrio, quebrada, escuela…" autocomplete="off" enterkeyhint="search"></div>`;
      const b = d.firstChild, p = d.lastChild, inp = p.querySelector("input");
      b.onclick = () => { p.hidden = !p.hidden; b.setAttribute("aria-expanded", !p.hidden); if (!p.hidden) inp.focus(); };
      adjuntar(inp, r => { p.hidden = true; b.setAttribute("aria-expanded", false); pin?.remove(); const x = extra?.(r);
        pin = L.marker([r.lat, r.lon], {icon:L.divIcon({className:"", iconSize:[30, 30], iconAnchor:[15, 28], html:`<div style="font-size:26px;line-height:30px;text-align:center">📍</div>`})}).addTo(map);
        pin.bindPopup(`<b>${esc(r.nombre)}</b><br>${esc(r.detalle || r.texto)}<br><span style="font-size:11px;opacity:.75">${r.fuente === "IGAC" ? "Nombre oficial: IGAC" : "Datos © OpenStreetMap"}</span><br><button type="button" class="btn sm" data-quitar style="margin-top:6px">Quitar</button> ${x?.html || ""}`, {maxWidth:280})
          .on("popupopen", e => { const el = e.popup.getElement(); el.querySelector("[data-quitar]").onclick = () => { pin?.remove(); pin = null; }; x?.listo?.(el, () => { pin?.remove(); pin = null; }); });
        map.setView([r.lat, r.lon], Math.max(map.getZoom(), 14)); pin.openPopup(); });
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d); return d; };
    return c.addTo(map); }
  return {adjuntar, buscar, buscarIGAC, reverso, control};
})();
