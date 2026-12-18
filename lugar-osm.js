// 🔎 Buscar un lugar por su nombre en OpenStreetMap (Nominatim), solo dentro del Tolima.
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
  // enMapa: optional function; adds "📍 Elegir en el mapa" to the results (always, and as the way out when nothing is found)
  function adjuntar(inp, alElegir, {boton = "🔎 Buscar", enMapa = null} = {}){
    css();
    const caja = document.createElement("div"); caja.className = "losm";
    inp.replaceWith(caja); caja.append(inp);
    const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = boton; b.title = "Buscar el lugar en OpenStreetMap";
    const res = document.createElement("div"); res.className = "losm-r"; res.hidden = true;
    caja.append(b, res);
    const cr = document.createElement("div"); cr.className = "losm-cr"; cr.textContent = "Escriba el nombre del sitio y pulse 🔎 (datos © OpenStreetMap).";
    caja.after(cr);
    let lista = [];
    const ir = async () => {
      const q = inp.value.trim(); if (q.length < 3) { res.hidden = false; res.innerHTML = `<div class="nada">Escriba al menos 3 letras.</div>`; return; }
      b.disabled = true; b.textContent = "⏳";
      try { lista = await buscar(q);
        res.innerHTML = lista.map((x, i) => `<button type="button" data-i="${i}"><b>${esc(x.nombre)}</b><small>${esc(x.detalle)}</small></button>`).join("")
          || `<div class="nada">No se encontró «${esc(q)}» en el Tolima. Pruebe con otro nombre o agregue el municipio${enMapa ? ", o márquelo en el mapa" : ""}.</div>`;
        if (enMapa) res.innerHTML += `<button type="button" data-mapa><b>📍 Elegir el punto en el mapa</b><small>Si el sitio no aparece en OpenStreetMap</small></button>`;
      } catch (e) { res.innerHTML = `<div class="nada">No se pudo buscar: ${esc(e.message)}</div>`; }
      res.hidden = false; b.disabled = false; b.textContent = boton;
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
  return {adjuntar, buscar, reverso};
})();
