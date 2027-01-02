/* 💼 Empleo: personal job finder, a tab of convocatorias.html (only for accounts that can open that page).
   Vacancies: data/empleo collected by tools/empleos.py (Action "Actualizar empleos"), branch datos-empleos. The collector reads
   whole listings (Tolima, Colombia, remote) and knows nothing about the person: what to look for lives in Supabase,
   public.empleo_busqueda (supabase/empleo.sql), which each account reads and changes only for itself. The matching happens here,
   in the browser. Never write anybody's profile in this file, the collector or the data: the repository is public. */
"use strict";
const Empleo = (() => {
  const DATOS = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/datos-empleos/empleos.json";
  const NUEVA = () => ({v:1, habilidades:[], modos:{tolima:true, remoto:true, colombia:false},
    regiones:["Worldwide", "Anywhere", "Latin America", "LATAM", "Americas", "South America", "Colombia"], soloregion:true,
    excluir:[], dias:60, minimo:2, orden:"afinidad", guardadas:{}, ocultas:{}});
  const PESOS = {3:"Alta", 2:"Media", 1:"Baja"};
  const MODOS = {tolima:"📍 Tolima", remoto:"🌐 Remoto", colombia:"🇨🇴 Resto de Colombia (ONG)"};
  let P = NUEVA(), D = {items:[], fuentes:[]}, HAY_DB = false, HAY_FILA = false, abierto = false, limite = 40, vista = "todas", tGuardar = 0;
  const R = () => $("#p-emp");

  // ---- matching: accents and capitals ignored, plurals accepted, up to 3 words in between. Unlike the convocatorias rule a
  // word may not grow into another one ("GIS" is not "gist", "SAT" is not "satisfacción"); end it with * to allow that
  const cache = new Map();
  function patron(t){
    if (cache.has(t)) return cache.get(t);
    const ws = (norm(t).match(/[a-z0-9]+\*?/g) || []).filter(w => !STOP.has(w));
    const uno = w => w.endsWith("*") ? w.slice(0, -1) + "\\w*" : w.length > 3 ? raiz(w) + "(?:e?s)?" : w;
    const rx = ws.length ? new RegExp("\\b" + ws.map(uno).join("(?:\\W+\\w+){0,3}?\\W+") + "\\b", "g") : null;
    cache.set(t, rx); return rx;
  }
  const esta = (t, n) => { const rx = patron(t); if (!rx) return false; rx.lastIndex = 0; return rx.test(n); };
  const terminos = h => [h.t, ...(h.sin || [])];
  const lista = s => String(s || "").split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
  // points of a vacancy: priority of each skill found (3/2/1), double when it is in the title
  function evaluar(it){
    const nt = it._nt ??= norm(it.titulo), nx = it._nx ??= norm([it.texto, it.categoria].filter(Boolean).join(" "));
    const hits = []; let pts = 0;
    for (const h of P.habilidades){
      if (h.activo === false) continue;
      const ts = terminos(h), enT = ts.some(t => esta(t, nt)), en = enT || ts.some(t => esta(t, nx));
      if (en){ const p = (h.peso || 2) * (enT ? 2 : 1); pts += p; hits.push({t:h.t, enT}); }
    }
    return {pts, hits};
  }
  const regionOk = it => it.modo !== "remoto" || !P.soloregion || !it.region || !P.regiones.length || P.regiones.some(r => esta(r, norm(it.region)));

  // ---- data
  async function cargar(){
    const [d, r] = await Promise.all([
      fetch(DATOS + "?t=" + Math.floor(Date.now() / 6e5)).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => null),
      sb().from("empleo_busqueda").select("datos").eq("user_id", IncStore.user().id).maybeSingle()]);
    D = d || {items:[], fuentes:[], falta:true};
    HAY_DB = !r.error; HAY_FILA = !!r.data;
    if (r.data){ const n = NUEVA(), g = r.data.datos || {}; P = {...n, ...g, modos:{...n.modos, ...g.modos}}; }
  }
  async function guardarYa(){
    tGuardar = 0;
    const r = await sb().from("empleo_busqueda").upsert({user_id:IncStore.user().id, datos:P, actualizado:new Date().toISOString()}).select("user_id");
    if (r.error || !(r.data || []).length) return toast("No se guardó el cambio: " + (r.error ? r.error.message : "sin permiso"), true);
    HAY_FILA = true; const e = $("#e-est"); if (e) e.textContent = "Guardado ✓";
  }
  function guardar(){
    const e = $("#e-est");
    if (!HAY_DB){ if (e) e.textContent = "Sin guardar"; return; }
    if (e) e.textContent = "Guardando…";
    clearTimeout(tGuardar); tGuardar = setTimeout(guardarYa, 700);
  }

  // ---- list
  const venc = it => it.cierre && it.cierre.slice(0, 10) < hoyIso().slice(0, 10);
  function resultados(){
    const q = norm($("#e-q").value.trim()), ff = $("#e-f").value;
    const desde = P.dias ? new Date(Date.now() - 5 * 3600e3 - P.dias * 864e5).toISOString().slice(0, 10) : "";
    // a saved vacancy keeps its own copy: it stays here after the site takes it down
    const vivas = new Map(D.items.map(it => [it.id, it]));
    const base = vista === "guardadas" ? Object.entries(P.guardadas).map(([id, c]) => vivas.get(id) || {...c, id, retirada:true})
      : vista === "ocultas" ? D.items.filter(it => P.ocultas[it.id])
      : D.items.filter(it => !P.ocultas[it.id] && P.modos[it.modo] && regionOk(it) && !venc(it) && (!desde || (it.fecha || it.visto || "") >= desde)
          && !P.excluir.some(x => esta(x, it._nt ??= norm(it.titulo))));
    const activas = P.habilidades.some(h => h.activo !== false);
    return base.filter(it => (!ff || it.fuente === ff) && (!q || norm([it.titulo, it.entidad, it.lugar, it.texto].join(" ")).includes(q)))
      .map(it => ({it, ...evaluar(it)}))
      .filter(x => vista !== "todas" || !activas || x.pts >= P.minimo)
      .sort((a, b) => (P.orden === "afinidad" ? b.pts - a.pts : P.orden === "cierre" ? (a.it.cierre || "9").localeCompare(b.it.cierre || "9") : 0)
        || (b.it.fecha || b.it.visto || "").localeCompare(a.it.fecha || a.it.visto || ""));
  }
  function pintarLista(){
    const l = resultados(), hace3 = new Date(Date.now() - 77 * 3600e3).toISOString().slice(0, 19), nom = new Map(D.fuentes.map(f => [f.id, f.nombre]));
    const pats = P.habilidades.filter(h => h.activo !== false).flatMap(terminos).map(t => [t, patron(t)]).filter(x => x[1]);
    $("#e-n").textContent = `${l.length} vacante${l.length === 1 ? "" : "s"}`;
    $("#e-vista").innerHTML = [["todas", "Para mí"], ["guardadas", "⭐ Guardadas"], ["ocultas", "Ocultas"]].map(([k, t]) =>
      `<button class="chip${vista === k ? " on" : ""}" data-v="${k}">${t}${k === "todas" ? "" : `<span class="n">${Object.keys(P[k]).length}</span>`}</button>`).join("");
    $("#e-feed").innerHTML = l.slice(0, limite).map(({it, pts, hits}) => `<article class="it${pts ? " m" : ""}" data-id="${esc(it.id)}">
      <div class="top"><span class="fu">${esc(MODOS[it.modo] || "")}</span><span>${esc(it.fuentenom || nom.get(it.fuente) || "")}</span>${(it.fecha || it.visto) >= hace3 ? `<span class="nuevo">Nuevo</span>` : ""}
        ${it.fecha ? `<span>Publicada ${dia(it.fecha)}</span>` : it.visto ? `<span>Vista ${dia(it.visto)}</span>` : ""}${it.retirada ? `<span>· ya no aparece en la fuente</span>` : ""}</div>
      <h3><a href="${esc(/^https?:\/\//.test(it.url) ? it.url : "#")}" target="_blank" rel="noopener">${resaltar(it.titulo, pats)}</a></h3>
      <div class="ent">${esc(it.entidad || "")}${it.entidad && (it.lugar || it.region) ? " · " : ""}<span class="muted">${esc(it.lugar || "")}${it.region ? (it.lugar ? " · " : "") + "Abierta a: " + esc(it.region) : it.modo === "remoto" ? " (la fuente no indica desde qué países)" : ""}</span></div>
      <div class="meta">${it.cierre ? `<span><b>Cierre:</b> ${dia(it.cierre)}</span>` : ""}${it.salario ? `<span><b>Salario:</b> ${esc(it.salario)}</span>` : ""}${it.contrato ? `<span>${esc(it.contrato)}</span>` : ""}</div>
      ${hits.length ? `<div>${hits.map(h => `<span class="kw">${esc(h.t)}${h.enT ? " · en el título" : ""}</span>`).join("")}</div>` : ""}
      ${it.texto ? `<details class="e-tx"><summary>Descripción</summary><div class="res">${resaltar(it.texto, pats)}</div></details>` : ""}
      <div class="e-ac"><button class="tg${P.guardadas[it.id] ? " on" : ""}" data-a="g">${P.guardadas[it.id] ? "⭐ Guardada" : "☆ Guardar"}</button>
        <button class="tg" data-a="o">${P.ocultas[it.id] ? "Volver a mostrar" : "No me interesa"}</button></div></article>`).join("")
      || `<div class="muted">${D.falta ? "Todavía no hay vacantes: aparecen después de la primera ejecución de la Action «Actualizar empleos»."
        : vista !== "todas" ? "Nada por aquí todavía." : "Ninguna vacante cumple estos parámetros. Intente reducir la afinidad mínima, ampliar los días o agregar palabras."}</div>`;
    $("#e-mas").hidden = l.length <= limite;
  }

  // ---- search parameters
  function pintarHab(){
    const fila = (h, i) => `<details class="e-h${h.activo === false ? " off" : ""}" data-i="${i}"><summary><span class="e-ht">${esc(h.t)}</span>
        <span class="muted small">${PESOS[h.peso || 2]}</span><button class="tg${h.activo === false ? "" : " on"}" data-a="act">${h.activo === false ? "No se usa" : "Se usa"}</button></summary>
        <div class="e-hb">${h.nota ? `<p class="muted small">${esc(h.nota)}</p>` : ""}
        <label>Nombre <input data-k="t" value="${esc(h.t)}"></label>
        <label>También buscar (separe con comas; en inglés y en español) <textarea data-k="sin" rows="3">${esc((h.sin || []).join(", "))}</textarea></label>
        <label>Importancia <select data-k="peso">${[3, 2, 1].map(p => `<option value="${p}"${(h.peso || 2) === p ? " selected" : ""}>${PESOS[p]}</option>`).join("")}</select></label>
        <button class="del" data-a="del">Borrar</button></div></details>`;
    const grupos = [["cv", "De la hoja de vida"], ["sat", "Del trabajo en SAT Tolima (deducidas: corrija las que no apliquen)"], ["", "Agregadas aquí"]];
    $("#e-hab").innerHTML = grupos.map(([g, t]) => { const f = P.habilidades.map((h, i) => (h.origen || "") === g ? fila(h, i) : "").join("");
      return f ? `<h4>${t}</h4>${f}` : ""; }).join("") || `<p class="muted small">Sin habilidades todavía. Agregue la primera abajo.</p>`;
    pintarPortales();
  }
  function pintarParams(){
    $("#e-modos").innerHTML = Object.entries(MODOS).map(([k, t]) => `<label class="ck"><input type="checkbox" data-m="${k}"${P.modos[k] ? " checked" : ""}> ${t}</label>`).join("");
    $("#e-reg").value = P.regiones.join(", "); $("#e-sreg").checked = P.soloregion; $("#e-exc").value = P.excluir.join(", ");
    $("#e-dias").value = P.dias; $("#e-min").value = P.minimo; $("#e-ord").value = P.orden;
  }
  // Sites with no open feed: a link that opens their own search with one term. Only that term travels in the address
  const slug = t => norm(t).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const PORTALES = [
    ["LinkedIn · Tolima", t => `https://www.linkedin.com/jobs/search/?keywords=${t}&location=${encodeURIComponent("Tolima, Colombia")}`],
    ["LinkedIn · remoto", t => `https://www.linkedin.com/jobs/search/?keywords=${t}&location=Colombia&f_WT=2`],
    ["Indeed · Tolima", t => `https://co.indeed.com/jobs?q=${t}&l=Tolima`],
    ["Computrabajo · Tolima", (t, s) => `https://co.computrabajo.com/trabajo-de-${slug(s)}-en-tolima`],
    ["Google · Tolima", t => `https://www.google.com/search?q=${t}+empleo+Tolima`],
    ["ReliefWeb", t => `https://reliefweb.int/jobs?search=${t}`],
    ["Idealist", t => `https://www.idealist.org/en/jobs?q=${t}`]];
  function pintarPortales(){
    const s = $("#e-pt"), v = s.value, ts = P.habilidades.filter(h => h.activo !== false).flatMap(terminos).map(t => t.replace(/\*/g, ""));
    s.innerHTML = [...new Set(ts)].map(t => `<option>${esc(t)}</option>`).join(""); if (ts.includes(v)) s.value = v;
    enlaces();
  }
  function enlaces(){
    const t = $("#e-po").value.trim() || $("#e-pt").value;
    $("#e-pl").innerHTML = t ? PORTALES.map(([n, f]) => `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(f(encodeURIComponent(t), t))}">${n} ↗</a>`).join("") : `<span class="muted small">Escriba qué buscar.</span>`;
  }
  const cambio = () => { limite = 40; guardar(); pintarLista(); };

  function armar(){
    R().innerHTML = `<div id="e-av" class="note" hidden></div>
      <details class="box e-c" id="e-par"><summary>⚙️ Parámetros de búsqueda <span class="muted small" id="e-est"></span></summary>
        <div class="e-g"><div><b>Dónde</b><div class="tools" id="e-modos"></div></div>
        <label>Publicadas en los últimos <select id="e-dias"><option value="7">7 días</option><option value="15">15 días</option><option value="30">30 días</option><option value="60">60 días</option><option value="0">Sin límite</option></select></label>
        <label>Afinidad mínima <select id="e-min"><option value="1">1 · muchas, poco precisas</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="6">6 · pocas, muy precisas</option></select></label>
        <label>Trabajo remoto: países o regiones aceptados <input id="e-reg"></label>
        <label class="ck"><input type="checkbox" id="e-sreg"> Ocultar remotos limitados a otros países</label>
        <label>No mostrar si el título contiene <input id="e-exc" placeholder="p. ej. enfermero, call center"></label></div>
        <details class="e-c" open><summary>Habilidades y temas</summary>
          <p class="muted small">Cada habilidad suma según su importancia (alta 3, media 2, baja 1) y vale el doble si está en el título de la vacante. Toque una para cambiarla.</p>
          <div id="e-hab"></div>
          <form class="add2" id="e-nueva"><input id="e-nt" placeholder="Nueva habilidad o palabra" required><button class="btn pri">＋ Agregar</button></form></details>
      </details>
      <details class="box e-c"><summary>🔎 Buscar también en otros portales</summary>
        <p class="muted small">Estos sitios no permiten consultar sus vacantes desde esta página. El enlace abre su buscador con la palabra elegida.</p>
        <div class="tools"><select id="e-pt"></select><input id="e-po" placeholder="u otra palabra"></div><div class="tools" id="e-pl"></div></details>
      <div class="chips" id="e-vista"></div>
      <div class="tools"><input type="search" id="e-q" placeholder="Buscar en las vacantes"><select id="e-f"></select>
        <select id="e-ord"><option value="afinidad">Más afines</option><option value="fecha">Más recientes</option><option value="cierre">Cierre más próximo</option></select><span class="count" id="e-n"></span></div>
      <div class="feed" id="e-feed"></div><button class="btn mas" id="e-mas" hidden>Ver más</button><p class="muted small" id="e-pie"></p>`;
    const al = (s, ev, f) => $(s).addEventListener(ev, f);
    al("#e-modos", "change", e => { P.modos[e.target.dataset.m] = e.target.checked; cambio(); });
    al("#e-dias", "change", e => { P.dias = +e.target.value; cambio(); });
    al("#e-min", "change", e => { P.minimo = +e.target.value; cambio(); });
    al("#e-ord", "change", e => { P.orden = e.target.value; cambio(); });
    al("#e-reg", "change", e => { P.regiones = lista(e.target.value); cambio(); });
    al("#e-exc", "change", e => { P.excluir = lista(e.target.value); cambio(); });
    al("#e-sreg", "change", e => { P.soloregion = e.target.checked; cambio(); });
    al("#e-q", "input", () => { limite = 40; pintarLista(); });
    al("#e-f", "change", () => { limite = 40; pintarLista(); });
    al("#e-mas", "click", () => { limite += 40; pintarLista(); });
    al("#e-pt", "change", () => { $("#e-po").value = ""; enlaces(); }); al("#e-po", "input", enlaces);
    al("#e-vista", "click", e => { const b = e.target.closest("[data-v]"); if (b){ vista = b.dataset.v; limite = 40; pintarLista(); } });
    al("#e-nueva", "submit", e => { e.preventDefault(); const t = $("#e-nt").value.trim();
      if (!patron(t)) return toast("Escriba al menos una palabra con contenido.", true);
      if (P.habilidades.some(h => norm(h.t) === norm(t))) return toast("Esa habilidad ya está.", true);
      P.habilidades.push({t, sin:[], peso:2, origen:"", activo:true}); $("#e-nt").value = ""; pintarHab(); cambio(); });
    al("#e-hab", "change", e => { const k = e.target.dataset.k; if (!k) return; const d = e.target.closest(".e-h"), h = P.habilidades[d.dataset.i], v = e.target.value;
      if (k === "t"){ if (!patron(v)) { e.target.value = h.t; return toast("El nombre no puede quedar vacío.", true); } h.t = v.trim(); d.querySelector(".e-ht").textContent = h.t; }
      else if (k === "sin") h.sin = lista(v);
      else { h.peso = +v; d.querySelector("summary .muted").textContent = PESOS[h.peso]; }
      pintarPortales(); cambio(); });
    al("#e-hab", "click", e => { const b = e.target.closest("button[data-a]"); if (!b) return; e.preventDefault();
      const d = b.closest(".e-h"), i = +d.dataset.i, h = P.habilidades[i];
      if (b.dataset.a === "act"){ h.activo = h.activo === false; b.classList.toggle("on", h.activo); b.textContent = h.activo ? "Se usa" : "No se usa"; d.classList.toggle("off", !h.activo); pintarPortales(); return cambio(); }
      if (!b.classList.contains("seguro")){ b.classList.add("seguro"); b.textContent = "Toque otra vez para borrar";
        setTimeout(() => { if (b.isConnected){ b.classList.remove("seguro"); b.textContent = "Borrar"; } }, 5000); return; }
      P.habilidades.splice(i, 1); pintarHab(); cambio(); });
    al("#e-feed", "click", e => { const b = e.target.closest("button[data-a]"); if (!b) return; const id = b.closest(".it").dataset.id;
      if (b.dataset.a === "g"){
        if (P.guardadas[id]) delete P.guardadas[id];
        else { const it = D.items.find(x => x.id === id); if (!it) return; const {titulo, entidad, url, fecha, cierre, lugar, modo, region, visto, salario, contrato, fuente} = it;
          P.guardadas[id] = {titulo, entidad, url, fecha, cierre, lugar, modo, region, visto, salario, contrato, fuente, fuentenom:D.fuentes.find(f => f.id === fuente)?.nombre}; }
      } else if (P.ocultas[id]) delete P.ocultas[id]; else P.ocultas[id] = hoyIso().slice(0, 10);
      guardar(); pintarLista(); });
  }
  async function abrir(){
    if (abierto) return; abierto = true;
    armar(); $("#e-feed").innerHTML = `<div class="muted">Cargando vacantes…</div>`;
    await cargar();
    // hidden vacancies that the sites already removed are forgotten, so the list does not grow for ever
    if (D.items.length){ const viv = new Set(D.items.map(i => i.id)), lim = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
      for (const [id, f] of Object.entries(P.ocultas)) if (!viv.has(id) && f < lim) delete P.ocultas[id]; }
    const av = $("#e-av");
    if (!HAY_DB){ av.hidden = false; av.innerHTML = "⚠️ Falta ejecutar <b>supabase/empleo.sql</b> en Supabase (SQL Editor). Puede probar los parámetros, pero no se guardan."; }
    else if (!HAY_FILA){ av.hidden = false; av.textContent = "Su búsqueda está vacía: abra «Parámetros de búsqueda» y agregue sus habilidades. Solo su cuenta las puede ver."; }
    if (!P.habilidades.length) $("#e-par").open = true;
    $("#e-f").innerHTML = `<option value="">Todas las fuentes</option>` + D.fuentes.map(f => `<option value="${esc(f.id)}">${esc(f.nombre)} (${D.items.filter(i => i.fuente === f.id).length})</option>`).join("");
    $("#e-pie").innerHTML = D.generado ? `Actualizado el ${dia(D.generado)} a las ${D.generado.slice(11, 16)} (cada 6 horas). Fuentes: ` +
      D.fuentes.map(f => `<a href="${esc(f.web)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>${f.ok ? "" : " ⚠️ no respondió"}`).join(" · ") : "";
    pintarParams(); pintarHab(); pintarLista();
  }
  return {abrir};
})();
