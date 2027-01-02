/* "🚑 Mi vehículo" on the dashboard: the driver's controls for the vehicle this phone reports as.
   A vehicle's QR opens index.html#veh=1&n=<name>&k=<key>&t=<number> (old QRs open owntracks.html, which forwards here).
   The phone remembers that vehicle (localStorage "crt-mi-vehiculo" = {n, k, t, c, e, f, h}) and the main page shows a
   panel with Conectar a OwnTracks (red, green once connected), Pausar / Reiniciar and Terminar recorrido.
   The panel always shows while a vehicle is remembered: "Ocultar" only lasts until the page or app is opened again.
   An installed home-screen app keeps its own storage (iPhone): a QR scanned with the camera opens Safari, not the app.
   So inside the app "🚑 Mi vehículo" is always on the header and offers "📷 Escanear el código QR" (camera, read here with
   BarcodeDetector or vendor/jsqr): scanned once, the app remembers the vehicle and opens straight on this panel.
   Signed in, 🚑 Vehículos > Código QR > "Usar este celular" (MiVehiculo.usar) does the same.
   The key travels after "#", which the browser never sends to any server. Works signed in or not.
   📋 Predeberes (supabase/predeberes.sql): the daily pre-operational check, inside this same box. Everything that can be
   automatic is: the driver comes from 👤 Mi perfil, the vehicle, placa and kilometraje from the dashboard; every point starts
   as "Bien" and the driver only taps what is wrong. Saved with the vehicle's key (mi_vehiculo / guardar_predeber). */
(() => {
  const KEY = "crt-mi-vehiculo";
  const st = { get(){ try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } },
    set(v){ try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} },
    del(){ try { localStorage.removeItem(KEY); } catch {} } };
  const esc = s => String(s).replace(/[&<>"]/g, x => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[x]);
  const BASE = "https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/ubicacion";   // same project as INC_CONFIG
  const valida = k => /^[0-9a-f]{20,}$/i.test(k || "");

  // arrived from a QR: remember this vehicle, then take the key out of the address bar
  let aviso = "";
  if (/(?:^#|&)veh=/.test(location.hash)) {
    const p = new URLSearchParams(location.hash.slice(1)), k = p.get("k") || "";
    if (valida(k)) { const prev = st.get();
      st.set(prev?.k === k ? {...prev, n:p.get("n") || prev.n, t:p.get("t") || prev.t || ""}
        : {n:p.get("n") || "Vehículo", k, t:p.get("t") || "", c:0, e:""}); }
    else if (p.get("k")) aviso = "Este código QR no tiene una clave de vehículo válida. Solicite un QR nuevo en el tablero (🚑 Vehículos).";
    history.replaceState(null, "", location.pathname + location.search);
  }

  const btn = document.getElementById("mivehbtn");
  const host = document.createElement("section"); host.id = "miveh"; host.className = "miveh"; host.hidden = true;
  document.querySelector("header")?.after(host);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;   // opened from the home screen
  let pidiendo = false, cam = null;   // the app has no vehicle yet and 🚑 Mi vehículo was tapped: show the scanner box
  const hora = d => new Date(d).toLocaleTimeString("es-CO", {hour:"2-digit", minute:"2-digit", hour12:false});

  // OwnTracks configuration (same keys on iPhone and Android): mode 3 = HTTP, monitoring 2 = Move, -1 = Quiet
  const config = m => {
    const url = `${BASE}?clave=${m.k}`, tid = (m.t || "").slice(-2) || "CR";
    const cfg = {_type:"configuration", mode:3, url, auth:false, usePassword:false, tid,
      deviceId:m.n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 30) || "vehiculo",
      monitoring:2, pubExtendedData:true, locatorInterval:30, moveModeLocatorInterval:30, locatorDisplacement:30};
    const enlace = c => "owntracks:///config?inline=" + encodeURIComponent(btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(c)))));
    return {url, tid, link:enlace(cfg), quiet:enlace({...cfg, monitoring:-1})};
  };

  // what the server says (?estado=1): when the last position arrived, and whether the vehicle is paused or parked.
  // "Conectado" is shown only when OwnTracks really sent a position lately, not just because the button was tapped.
  // sv = null until the first answer (or when the server function is an older version without ?estado).
  let sv = null, svMsg = "", oculto = false;
  const RECIENTE = 15 * 60e3;   // OwnTracks in Move mode sends every 30 s or 30 m; a parked phone can be quiet a while
  const hace = ms => { const min = Math.round(ms / 60e3);
    return min < 1 ? "hace menos de 1 min" : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.floor(min / 60)} h ${min % 60} min` : `hace ${Math.floor(min / 1440)} d`; };

  // ---- 📋 Predeberes: the questions of the "Formato de inspección pre operacional vehicular" used until now (Google Forms),
  // in its order, so the download has the same columns. [id, label as in the form, short text on the phone]
  const ITEMS = [["luces", "LUCES Y DIRECCIONALES", "Luces y direccionales"], ["frenos", "SISTEMA DE FRENOS", "Sistema de frenos"],
    ["llantas", "SUSPENSIÓN Y LLANTAS", "Suspensión y llantas"], ["niveles", "NIVELES DE LIQUIDOS", "Niveles de líquidos"],
    ["bateria", "ESTADO DE BATERIA", "Estado de batería"], ["cabina", "CABINA Y TABLERO", "Cabina y tablero"],
    ["cinturones", "CINTURONES DE SEGURIDAD", "Cinturones de seguridad"], ["comunicaciones", "EQUIPO DE COMUNICACIONES", "Equipo de comunicaciones"],
    ["herramientas", "KIT DE HERRAMIENTAS", "Kit de herramientas"], ["carretera", "KIT DE CARRETERA", "Kit de carretera"],
    ["extintor", "EXTINTOR VIGENTE", "Extintor vigente"], ["botiquin", "BOTIQUÍN", "Botiquín"],
    ["documentos", "SOAT-TECNOMECANICA-TARJETA PROPIEDAD", "SOAT, tecnomecánica y tarjeta de propiedad"]];
  const BICI = ["luces", "frenos", "llantas", "comunicaciones", "herramientas", "botiquin"];
  const items = clase => clase === "bicicleta" ? ITEMS.filter(([id]) => BICI.includes(id)) : ITEMS;
  const sb = () => typeof IncStore !== "undefined" && IncStore.remote ? IncStore.client : null;   // a global const, not on window
  const PKEY = "sat-reporte-perfil";   // 👤 Mi perfil (calendario.html) on this phone
  const perfilLocal = () => { try { return JSON.parse(localStorage.getItem(PKEY) || "{}") || {}; } catch { return {}; } };
  const nf = v => Number(v).toLocaleString("es-CO", {maximumFractionDigits:0});
  const fecha = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("es-CO", {day:"numeric", month:"short", timeZone:"UTC"});
  // info = what the dashboard knows of this vehicle (mi_vehiculo); null before the answer or before the SQL is run
  let info = null, infoDe = "", pre = {abierto:false, resp:{}, perfil:null, msg:"", fugas:false, apto:true};
  async function cargarInfo(){
    const m = st.get(), c = sb(); if (!m?.k || !c) return;
    const {data, error} = await c.rpc("mi_vehiculo", {clave:m.k});
    if (!error) { info = data; infoDe = m.k; } else if (/no válida|eliminado/.test(error.message)) { info = null; infoDe = m.k; }
  }
  async function cargarPerfil(){
    let p = perfilLocal(); const c = sb();
    if (c) { try { await IncStore.ready(); } catch {} }   // the session may still be loading when the page has just opened
    if (c && IncStore.user()) { try { const {data} = await c.from("perfiles").select("nombre,doctipo,docnum,cel").maybeSingle(); if (data) p = {...p, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v))}; } catch {} }
    return p;
  }
  const avisosHtml = () => (info?.avisos || []).map(a => `<p class="mvav${a.dias < 0 ? " mal" : ""}">⚠ ${esc(a.que)} ${a.dias < 0 ? `vencido desde el ${fecha(a.hasta)}` : a.dias === 0 ? "vence hoy" : `vence en ${a.dias} día${a.dias === 1 ? "" : "s"} (${fecha(a.hasta)})`}</p>`).join("");
  const MAXFOTOS = 10;
  const fotosN = () => Object.values(pre.fotos || {}).reduce((n, l) => n + l.length, 0);
  const fotoThumbs = key => (pre.fotos?.[key] || []).map((q, i) => `<span class="mvth"><img src="${q.url}" alt=""><button type="button" data-mvfx="${key}:${i}" aria-label="Quitar foto">✕</button></span>`).join("");
  const fotoBar = (key, oculto, txt = "📷 Tomar foto") => `<div class="mvfb" data-mvfb="${key}"${oculto ? " hidden" : ""}>
      <label class="btn">${txt}<input type="file" accept="image/*" capture="environment" hidden></label><span class="mvths">${fotoThumbs(key)}</span></div>`;
  const pintarFotos = key => { const el = host.querySelector(`[data-mvfb="${key}"] .mvths`); if (el) el.innerHTML = fotoThumbs(key); };
  // JPEG of at most 1600 px: a phone photo goes from ~4 MB to ~300 KB (mobile data in the field)
  async function achicar(f){
    try { const bm = await createImageBitmap(f, {imageOrientation:"from-image"}), k = Math.min(1, 1600 / Math.max(bm.width, bm.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
      cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height); bm.close?.();
      return await new Promise(ok => cv.toBlob(ok, "image/jpeg", .8)); }
    catch { return /jpe?g/i.test(f.type) && f.size < 5e6 ? f : null; }
  }
  // after guardar_predeber: the photos go to the private "predeberes" storage (supabase/predeberes-fotos.sql)
  async function subirFotos(c, clave, id){
    const lista = Object.entries(pre.fotos || {}).flatMap(([key, l]) => l.map(q => [key, q])); if (!lista.length) return "";
    const {data:fk, error} = await c.rpc("predeber_foto_clave", {clave, id});
    if (error) return /predeber_foto_clave|function|schema cache/i.test(error.message) ? "Las fotos no se subieron: falta ejecutar supabase/predeberes-fotos.sql." : "Las fotos no se subieron: " + error.message;
    let mal = 0;
    for (const [i, [key, q]] of lista.entries()) {
      const {error:e} = await c.storage.from("predeberes").upload(`${id}/${fk}/${key}-${i + 1}.jpg`, q.blob, {contentType:"image/jpeg", upsert:false});
      if (e) mal++; else URL.revokeObjectURL(q.url); }
    return mal ? `${mal} de ${lista.length} fotos no se pudieron subir.` : "";
  }

  function predHtml(){
    const m = st.get(); if (!info || infoDe !== m.k) return "";
    if (info.hoy && !pre.abierto) return `<p class="mvpre ok">📋 Predeberes de hoy hechos a las ${hora(info.hoy.hora)} por ${esc(info.hoy.conductor)}${info.hoy.apto === false ? " · <b>⛔ No apto para operar</b>" : ""}${info.hoy.malos ? ` · <b>⚠ ${info.hoy.malos} no cumple${info.hoy.malos === 1 ? "" : "n"}</b>` : " · todo cumple"}
      <button type="button" class="btn" data-mv="preabrir">Hacer otros</button></p>${pre.msg ? `<p class="mvmsg">${pre.msg}</p>` : ""}`;
    if (!pre.abierto) return `<button type="button" class="mvbig pre" data-mv="preabrir">📋 Hacer los predeberes de hoy</button>`;
    const p = pre.perfil || {}, tiene = !!(p.nombre && p.docnum);
    return `<form class="mvform" data-mvform>
      <h3>📋 Predeberes · ${esc(info.nombre)}</h3>
      <p class="mvauto">${info.placa ? `Placa <b>${esc(info.placa)}</b> · ` : ""}${info.km != null ? `Kilometraje <b>${nf(info.km)} km</b>` : "Kilometraje: aún sin datos"}</p>
      ${tiene ? `<p class="mvauto">Conductor <b>${esc(p.nombre)}</b> · ${esc(p.doctipo || "C.C.")} ${esc(p.docnum)}${p.cel ? ` · ${esc(p.cel)}` : ""}
          <button type="button" class="mvlink" data-mv="precambiar">cambiar</button></p>`
        : `<div class="mvcond"><input name="nombre" placeholder="Nombre del conductor" value="${esc(p.nombre || "")}" required autocomplete="name">
          <input name="docnum" placeholder="Cédula" inputmode="numeric" value="${esc(p.docnum || "")}" required>
          <input name="cel" placeholder="Celular" inputmode="tel" value="${esc(p.cel || "")}" autocomplete="tel"></div>
          ${sb() && !IncStore.user() ? `<p class="mvhint">¿Tiene cuenta del equipo? <button type="button" class="mvlink" data-mv="prelogin">Inicie sesión</button> y el nombre y la cédula se completan automáticamente desde su 👤 Mi perfil.</p><div class="mvlogin"></div>`
            : sb() ? `<p class="mvhint">Para no escribirlos cada vez, complete su nombre y cédula en 👤 Mi perfil (Calendario).</p>`
            : `<p class="mvhint">Se guarda en este celular.</p>`}`}
      <p class="mvauto"><label>Municipio <input name="municipio" class="mvmun" value="${esc(pre.municipio || "")}" required></label></p>
      <p class="mvhint"><b>Todos los ítems inician en ✓ Cumple.</b> Toque solo lo que no cumpla.</p>
      <div class="mvits">${items(info.clase).map(([id, , t]) => { const mal = pre.resp[id] === "mal";
        return `<button type="button" class="mvit${mal ? " mal" : ""}" data-mvit="${id}" aria-pressed="${mal}"><span>${esc(t)}</span><b>${mal ? "✗ No cumple" : "✓ Cumple"}</b></button>${fotoBar(id, !mal)}`; }).join("")}</div>
      <h4>¿Fugas o fallas mecánicas?</h4>
      <div class="mvseg"><button type="button" data-mvsi="fugas" data-v="0" aria-pressed="${!pre.fugas}">No</button><button type="button" data-mvsi="fugas" data-v="1" aria-pressed="${pre.fugas}">Sí</button></div>
      <textarea name="fdesc" rows="2" maxlength="1000" placeholder="Describa la situación"${pre.fugas ? "" : " hidden"}></textarea>
      <h4>Concepto operacional</h4>
      <div class="mvseg"><button type="button" data-mvsi="apto" data-v="1" aria-pressed="${pre.apto}">Apto para operar</button><button type="button" data-mvsi="apto" data-v="0" aria-pressed="${!pre.apto}">No apto</button></div>
      <textarea name="obs" rows="2" maxlength="1000" placeholder="Novedades identificadas (opcional)"></textarea>
      ${fotoBar("novedad", false, "📷 Foto de la novedad")}
      <p class="mvmsg">${pre.msg}</p>
      <div class="mvrow"><button type="button" class="mvbig cancel" data-mv="precerrar">Cancelar</button><button class="mvbig run">Guardar predeberes</button></div>
    </form>`;
  }

  function pintar(msg = ""){
    if (cam && host.querySelector(".mvscan video")) return;   // don't repaint under the open camera
    const m = st.get();
    if (!m?.k) { host.hidden = true; if (btn) { btn.hidden = !app; btn.textContent = "🚑 Mi vehículo"; }
      if (pidiendo && !aviso) { host.hidden = false; if (!host.querySelector(".mvscan")) host.innerHTML = `<div class="mvhd"><b>🚑 Mi vehículo</b><button type="button" class="btn" data-mv="cerrar">✕</button></div>
        <p class="mvmsg">Escanee <b>una vez</b> el código QR del vehículo con este botón. La aplicación lo recuerda y, al abrirla desde la pantalla de inicio, muestra directamente este panel.</p>
        <button type="button" class="mvbig go" data-mv="escanear">📷 Escanear el código QR</button><div class="mvscan"></div>`; return; }
      if (aviso) { host.hidden = false; host.innerHTML = `<div class="mvhd"><b>🚑 Mi vehículo</b><button type="button" class="btn" data-mv="cerrar">✕</button></div><p class="mverr">${esc(aviso)}</p>`; }
      return; }
    if (btn) { btn.hidden = false; btn.textContent = "🚑 Mi vehículo: " + m.n; }
    host.hidden = oculto;
    const {url, tid, link} = config(m);
    // the state: from the server when it answered, else from what was tapped on this phone
    const est = sv ? sv.estado : m.e === "pausa" || m.e === "fin" ? m.e : null;
    const edad = sv?.ultimo ? Date.now() - sv.skew - sv.ultimo : null;
    const reciente = edad !== null && edad < RECIENTE;
    const tocado = !!m.c;                                          // Conectar was tapped and the trip not ended since
    const on = est === "pausa" ? tocado || reciente : est === "fin" ? false : sv ? reciente : tocado;
    const esperando = !on && tocado && est !== "fin" && !!sv;      // tapped, but no position has reached the dashboard
    const ult = edad !== null ? `Último punto ${hace(edad)}` : "";
    const estado = est === "fin" ? `<span class="mvs fin">Recorrido terminado${sv?.fin_en || m.f ? " " + hora(sv?.fin_en || m.f) : ""}</span>`
      : est === "pausa" ? `<span class="mvs pa">⏸ En pausa</span>`
      : on ? `<span class="mvs ok">● Enviando ubicación${sv ? " · " + ult.toLowerCase().replace("último punto ", "") : ""}</span>`
      : esperando ? `<span class="mvs wa">⏳ No se recibe la ubicación${ult ? " · " + ult.toLowerCase() : ""}</span>`
      : `<span class="mvs">Sin conectar${ult ? " · " + ult.toLowerCase() : ""}</span>`;
    const boton = on ? ["ok", "✓ Conectado a OwnTracks"] : esperando ? ["wa", "⏳ Esperando ubicación… tocar otra vez"] : ["", "Conectar a OwnTracks"];
    const activo = on || tocado;                                    // Pausar / Terminar make sense once connecting started
    const texto = msg || (est === "pausa" ? "El vehículo queda fijo en el mapa. Toque <b>Reiniciar</b> al continuar."
      : on ? `Este celular envía la ubicación como <b>${esc(m.n)}</b>. <b>Pausar</b> para una parada (almuerzo, atención); <b>Terminar recorrido</b> al dejar el vehículo; <b>Desvincular</b> si este celular ya no se usará para el vehículo.`
      : esperando ? `<b>OwnTracks todavía no envía la ubicación.</b> Abra OwnTracks y toque la flecha de publicar (⇧).
          Revise que tenga permiso de ubicación <b>${ios ? "Siempre" : "Permitir todo el tiempo"}</b> y que esté en modo <b>Move</b>.
          Si el problema continúa, toque de nuevo el botón superior y acepte la configuración.`
      : `Toque <b>Conectar a OwnTracks</b> para que este celular envíe la ubicación como <b>${esc(m.n)}</b>.`) + (svMsg ? `<br>${svMsg}` : "");
    const abierto = pre.abierto ? host.querySelector("[data-mvform]") : null;
    host.innerHTML = `
      <div class="mvhd"><img src="mi-vehiculo-180.png" alt="" width="44" height="44">
        <div class="mvt"><span class="mvk">Mi vehículo${info && infoDe === m.k && info.placa ? " · " + esc(info.placa) : ""}</span><b>${esc(m.n)}</b>${estado}</div>
        <button type="button" class="btn" data-mv="ocultar" title="Ocultar (vuelve con 🚑 Mi vehículo arriba)">▾ Ocultar</button></div>
      ${info && infoDe === m.k ? avisosHtml() : ""}
      <div id="mvpre"></div>
      <a class="mvbig go ${boton[0]}" href="${link}" data-mv="conectar">${boton[1]}</a>
      <div class="mvrow">
        <button type="button" class="mvbig pause" data-mv="pausa"${activo && est !== "pausa" && est !== "fin" ? "" : " disabled"}>⏸ Pausar</button>
        <button type="button" class="mvbig run" data-mv="reiniciar"${est === "pausa" ? "" : " disabled"}>▶ Reiniciar</button></div>
      <button type="button" class="mvbig end" data-mv="fin"${(activo || est === "pausa") && est !== "fin" ? "" : " disabled"}>🅿 Terminar recorrido</button>
      <button type="button" class="mvbig unlink" data-mv="desvincular" title="Este celular deja de ser ${esc(m.n)}">🔓 Desvincular de ${esc(m.n)}</button>
      <p class="mvmsg" aria-live="polite">${texto}</p>
      <details class="mvd"${on || est ? "" : " open"}><summary>Primera vez en este celular</summary><ol>
        <li>Instale OwnTracks: <a href="https://apps.apple.com/app/owntracks/id692424691">iPhone</a> · <a href="https://play.google.com/store/apps/details?id=org.owntracks.android">Android</a>.</li>
        <li>En OwnTracks abra ${ios ? "⚙️ <b>Settings</b>" : "☰ <b>Preferences</b>"} → <b>Remote Control</b> y active <b>Allow external configuration</b> (confirme el aviso).</li>
        <li>Vuelva aquí, toque <b>Conectar a OwnTracks</b> y elija <b>Abrir</b>. Si pregunta, acepte la configuración (<b>Import</b>).</li>
        <li>Dé permiso de ubicación <b>${ios ? "Siempre" : "Permitir todo el tiempo"}</b>${ios ? " con Ubicación exacta" : " y desactive el ahorro de batería para OwnTracks"}.</li>
        <li>En OwnTracks toque la flecha de publicar (⇧) una vez. El botón de esta página cambia a verde cuando se recibe la ubicación.</li></ol></details>
      ${!app && ios ? `<details class="mvd"><summary>¿Tiene la aplicación en la pantalla de inicio?</summary><p>El iPhone abre los QR en Safari, no en la aplicación.
        Abra la aplicación, toque <b>🚑 Mi vehículo</b> arriba y <b>📷 Escanear el código QR</b> de ${esc(m.n)}: así la aplicación lo recuerda y abre directamente en este panel.</p></details>` : ""}
      <details class="mvd"><summary>Cambiar de vehículo</summary><p>${app ? `<button type="button" class="btn" data-mv="escanear">📷 Escanear el código QR</button> del otro vehículo` : "Escanee el código QR del otro vehículo"} y toque <b>Conectar a OwnTracks</b>.
        <button type="button" class="btn" data-mv="olvidar">Quitar ${esc(m.n)} de este celular</button></p></details>
      <details class="mvd"><summary>Configuración manual</summary><p>Modo <b>HTTP</b>, URL:<br><code>${esc(url)}</code><br>
        <button type="button" class="btn" data-mv="copiar">Copiar URL</button><br>TrackerID: <b>${esc(tid)}</b>, seguimiento en <b>Move</b>.</p></details>`;
    const box = host.querySelector("#mvpre");
    if (abierto) box.append(abierto); else box.innerHTML = predHtml();
  }

  // asks the server; repaints only when nothing is being tapped, keeping any message on screen
  let ocupado = false, ultimoMsg = "";
  async function revisar(){
    const m = st.get(); if (!m?.k || document.hidden) return;
    try {
      const r = await fetch(config(m).url + "&estado=1", {cache:"no-store"});
      const d = await r.json().catch(() => null);
      if (r.status === 403) { sv = null; svMsg = `<span class="mverr">El tablero no reconoce este vehículo (es posible que se haya eliminado). Escanee su código QR otra vez.</span>`; }
      else if (d?.ahora) { sv = {ultimo:d.ultimo ? +new Date(d.ultimo) : null, estado:d.estado || null, fin_en:d.fin_en, skew:Date.now() - +new Date(d.ahora)}; svMsg = "";
        // the server's word wins over what was tapped here (e.g. the trip was ended from the map)
        if (sv.estado === "fin" && m.c) st.set({...m, c:0, e:"fin"}); }
    } catch { /* offline: keep what we had */ }
    await cargarInfo().catch(() => {});
    if (!ocupado) pintar(ultimoMsg);
  }
  setInterval(revisar, 30e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });   // back from OwnTracks

  const post = async q => { const r = await fetch(`${BASE}?clave=${st.get().k}` + q, {method:"POST"});
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "error " + r.status); };
  // where the phone is right now = where the vehicle stays parked (up to 10 s to get a fix)
  const aqui = () => new Promise(ok => { if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(p => ok(p.coords), () => ok(null), {enableHighAccuracy:true, timeout:10000, maximumAge:30000}); });
  const pos = c => c ? `&lat=${c.latitude.toFixed(6)}&lon=${c.longitude.toFixed(6)}&accuracy=${Math.round(c.accuracy)}` : "";
  const msg = h => { const p = host.querySelector(".mvmsg"); if (p) p.innerHTML = h; };
  const fijar = h => { ultimoMsg = h; pintar(h); };
  const err = (txt, e) => `<span class="mverr">${txt}: ${esc(e.message)}</span>`;
  // a point of the checklist: ✓ Bien <-> ✗ Mal
  host.addEventListener("click", e => { const it = e.target.closest("[data-mvit]"); if (!it) return;
    const mal = pre.resp[it.dataset.mvit] !== "mal"; pre.resp[it.dataset.mvit] = mal ? "mal" : "ok";
    it.classList.toggle("mal", mal); it.setAttribute("aria-pressed", mal); it.querySelector("b").textContent = mal ? "✗ No cumple" : "✓ Cumple";
    const fb = host.querySelector(`[data-mvfb="${it.dataset.mvit}"]`); if (fb) fb.hidden = !mal; });
  // 📷 photos of a novedad: the phone's camera (capture), made smaller here, sent after the predeberes are saved
  host.addEventListener("change", async e => { const inp = e.target.closest?.("[data-mvfb] input[type=file]"); if (!inp) return;
    const key = inp.closest("[data-mvfb]").dataset.mvfb, files = [...inp.files]; inp.value = "";
    for (const f of files) { if (fotosN() >= MAXFOTOS) break; const blob = await achicar(f); if (blob) (pre.fotos[key] ||= []).push({blob, url:URL.createObjectURL(blob)}); }
    pintarFotos(key); });
  host.addEventListener("click", e => { const x = e.target.closest("[data-mvfx]"); if (!x) return; const [key, i] = x.dataset.mvfx.split(":");
    const [q] = pre.fotos[key]?.splice(+i, 1) || []; if (q) URL.revokeObjectURL(q.url); pintarFotos(key); });
  // Sí / No and Apto / No apto
  host.addEventListener("click", e => { const b = e.target.closest("[data-mvsi]"); if (!b) return; const k = b.dataset.mvsi, v = b.dataset.v === "1";
    pre[k] = v; for (const x of b.parentNode.children) x.setAttribute("aria-pressed", x === b);
    if (k === "fugas") { const t = host.querySelector("[name=fdesc]"); t.hidden = !v; if (v) t.focus(); } });
  // Enter in the sign-in fields signs in instead of sending the predeberes
  host.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.closest?.(".mvlogin")) { e.preventDefault(); host.querySelector("[data-mv=preentrar]")?.click(); } });
  host.addEventListener("submit", async e => { const f = e.target.closest("[data-mvform]"); if (!f) return; e.preventDefault();
    const m = st.get(), c = sb(), bt = f.querySelector("button:not([type])"), out = f.querySelector(".mvmsg");
    if (!c || bt.disabled) return;
    const p = {...pre.perfil}; for (const k of ["nombre", "docnum", "cel"]) if (f[k]) p[k] = f[k].value.trim();
    const resp = Object.fromEntries(items(info.clase).map(([id]) => [id, pre.resp[id] === "mal" ? "mal" : "ok"]));
    const obs = f.obs.value.trim(), fdesc = f.fdesc.value.trim(), mun = f.municipio.value.trim();
    if (pre.fugas && !fdesc) { out.innerHTML = `<span class="mverr">Describa las fugas o fallas mecánicas.</span>`; f.fdesc.focus(); return; }
    bt.disabled = true; out.textContent = "Guardando…";
    const {data, error} = await c.rpc("guardar_predeber", {clave:m.k, respuestas:resp, observaciones:obs || null,
      conductor:p.nombre || null, doctipo:p.doctipo || "C.C.", docnum:p.docnum || null, cel:p.cel || null,
      municipio:mun || null, fugas:pre.fugas, fugas_desc:pre.fugas ? fdesc : null, apto:pre.apto});
    if (error) { bt.disabled = false; out.innerHTML = `<span class="mverr">No se pudo guardar: ${esc(/guardar_predeber|function|schema cache/i.test(error.message) ? "falta ejecutar supabase/predeberes.sql" : error.message)}</span>`; return; }
    if (fotosN()) out.textContent = "Subiendo fotos…";
    const fotoErr = await subirFotos(c, m.k, data.id).catch(x => "Las fotos no se subieron: " + x.message);
    try { localStorage.setItem("crt-municipio", mun); localStorage.setItem(PKEY, JSON.stringify({...perfilLocal(), ...Object.fromEntries(Object.entries(p).filter(([k, v]) => v && ["nombre", "doctipo", "docnum", "cel"].includes(k)))})); } catch {}
    pre = {abierto:false, resp:{}, perfil:null, fugas:false, apto:true, msg:!pre.apto ? `<span class="mverr">Quedó registrado: <b>no apto para operar</b>. Avise al coordinador.</span>`
      : data.malos || pre.fugas ? `<span class="mverr">Quedó registrado con novedades. Avise al coordinador antes de salir.</span>` : "✓ Predeberes guardados. Buen viaje."};
    if (fotoErr) pre.msg += `<br><span class="mverr">${esc(fotoErr)}</span>`;
    await cargarInfo(); pintar(ultimoMsg); });
  host.addEventListener("click", async e => {
    const el = e.target.closest("[data-mv]"); if (!el || ocupado) return;
    let acc = el.dataset.mv; const m = st.get(); ultimoMsg = "";
    if (acc === "cerrar") { aviso = ""; pidiendo = false; parar(); return pintar(); }
    if (acc === "escanear") return escanear(el);
    if (acc === "cerrarscan") { parar(); el.closest(".mvscan")?.remove(); if (!st.get()) { pidiendo = false; pintar(); } return; }
    if (acc === "ocultar") { oculto = true; return pintar(); }
    if (acc === "copiar") { const u = config(m).url;
      try { await navigator.clipboard.writeText(u); el.textContent = "✓ Copiada"; }
      catch { const r = document.createRange(); r.selectNodeContents(host.querySelector(".mvd code")); getSelection().removeAllRanges(); getSelection().addRange(r); el.textContent = "Seleccionada: copie con el menú"; }
      return; }
    if (acc === "preabrir") { let mun = "Ibagué"; try { mun = localStorage.getItem("crt-municipio") || mun; } catch {}
      pre = {abierto:true, resp:{}, perfil:await cargarPerfil(), msg:"", fugas:false, apto:true, municipio:mun, fotos:{}}; pintar(ultimoMsg);
      host.querySelector("[data-mvform]")?.scrollIntoView({behavior:"smooth", block:"start"}); return; }
    if (acc === "precerrar") { pre = {...pre, abierto:false, msg:"", resp:{}, fugas:false, apto:true}; return pintar(ultimoMsg); }
    if (acc === "prelogin") { const box = host.querySelector(".mvlogin"); if (!box || box.firstChild) return;
      box.innerHTML = `<input type="email" name="lgemail" autocomplete="username" placeholder="Correo">
        <input type="password" name="lgpw" autocomplete="current-password" placeholder="Contraseña">
        <button type="button" class="btn new" data-mv="preentrar">Entrar</button><span class="mvlmsg" role="status"></span>`;
      box.querySelector("input").focus(); return; }
    if (acc === "preentrar") { const box = host.querySelector(".mvlogin"), msg = box.querySelector(".mvlmsg");
      const email = box.querySelector("[name=lgemail]").value.trim(), pw = box.querySelector("[name=lgpw]").value;
      if (!email || !pw) { msg.textContent = "Escriba correo y contraseña."; return; }
      msg.textContent = "Entrando…"; el.disabled = true;
      try { await IncStore.signIn(email, pw); }
      catch (err) { el.disabled = false; msg.textContent = /invalid/i.test(err.message) ? "Correo o contraseña incorrectos." : "No se pudo entrar: " + err.message; return; }
      pre.perfil = await cargarPerfil(); host.querySelector("[data-mvform]")?.remove(); pintar(ultimoMsg); return; }
    if (acc === "precambiar") { pre.perfil = {...pre.perfil, docnum:""}; const f = host.querySelector("[data-mvform]"); f?.remove(); pintar(ultimoMsg); return; }
    if (acc === "olvidar") acc = "desvincular";
    if (acc === "desvincular") {
      // two taps (no browser confirm box): the first one arms the button for 4 s
      if (el.dataset.armado !== "1") { el.dataset.armado = "1"; el.textContent = "Toque otra vez para desvincular"; el.classList.add("armed");
        setTimeout(() => { if (el.isConnected) { el.dataset.armado = ""; el.classList.remove("armed"); el.textContent = `🔓 Desvincular de ${m.n}`; } }, 4000); return; }
      // the trip still running: end it first (the vehicle parks on the map) and put OwnTracks to sleep
      const viaje = !!m.c && (sv ? sv.estado !== "fin" : m.e !== "fin");
      el.disabled = true; msg(viaje ? "Terminando el recorrido…" : "Desvinculando…");
      if (viaje) try { const c = await aqui(); await post("&fin=1" + pos(c)); } catch {}
      st.del(); sv = null; pre = {...pre, abierto:false}; oculto = false;
      if (btn) btn.textContent = "🚑 Mi vehículo";
      host.hidden = false;
      host.innerHTML = `<div class="mvhd"><b>🚑 Mi vehículo</b><button type="button" class="btn" data-mv="cerrar">✕</button></div>
        <p class="mvmsg"><b>Listo: este celular ya no está vinculado a ${esc(m.n)}.</b>${viaje ? " El recorrido quedó terminado." : ""} Para usar un vehículo otra vez, escanee su código QR.</p>`;
      if (viaje) location.href = config(m).quiet;   // OwnTracks opens and stops sending
      return; }
    ocupado = true;
    try {
      if (acc === "conectar") {
        // tell the server the vehicle is out again (so its positions count), then hand over to OwnTracks
        e.preventDefault();
        msg("Conectando…");
        await Promise.race([fetch(config(m).url + "&inicio=1", {method:"POST"}).catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
        st.set({...m, c:1, e:"", f:0}); if (sv) sv.estado = null; pintar();
        location.href = config(m).link;
        setTimeout(revisar, 15e3);
      } else if (acc === "pausa") {
        el.disabled = true; msg("Pausando…");
        try { await post("&pausa=1" + pos(await aqui())); st.set({...m, e:"pausa"}); if (sv) sv.estado = "pausa";
          fijar("<b>⏸ En pausa.</b> El vehículo queda fijo en el mapa y la jornada no se cierra. Toque <b>Reiniciar</b> al continuar."); }
        catch (x) { fijar(err("No se pudo pausar", x)); }
      } else if (acc === "reiniciar") {
        el.disabled = true; msg("Reiniciando…");
        try { await post("&reanudar=1"); st.set({...m, e:""}); if (sv) sv.estado = null; fijar("<b>▶ En marcha.</b> El mapa vuelve a seguir al vehículo."); revisar(); }
        catch (x) { fijar(err("No se pudo reiniciar", x)); }
      } else if (acc === "fin") {
        el.disabled = true; msg("Obteniendo la ubicación del vehículo…");
        let txt = "<b>Listo, recorrido terminado.</b> Si OwnTracks pregunta, acepte la configuración. Para salir otra vez toque <b>Conectar a OwnTracks</b>.";
        try { const c = await aqui(); msg("Terminando…"); await post("&fin=1" + pos(c)); }
        catch (x) { txt = err("No se pudo notificar al tablero", x) + " El envío se detiene de todos modos."; }
        st.set({...m, c:0, e:"fin", f:Date.now()}); if (sv) { sv.estado = "fin"; sv.fin_en = new Date(Date.now() - sv.skew).toISOString(); } fijar(txt);
        location.href = config(m).quiet;   // OwnTracks opens and switches to Quiet
      }
    } finally { ocupado = false; }
  });
  btn?.addEventListener("click", () => { if (!st.get()) { if (app) { pidiendo = true; pintar(); host.scrollIntoView({behavior:"smooth", block:"start"}); } return; }
    oculto = false; pintar(); host.scrollIntoView({behavior:"smooth", block:"start"}); });
  // 📷 the vehicle's QR read with the camera, inside the page (for the home-screen app, which camera scans can't reach)
  const parar = () => { cam?.getTracks().forEach(t => t.stop()); cam = null; };
  const cargarJsqr = () => window.jsQR ? Promise.resolve() : new Promise((ok, no) => {
    const sc = document.createElement("script"); sc.src = "vendor/jsqr-1.4.0/jsQR.js"; sc.onload = ok; sc.onerror = no; document.head.append(sc); });
  const leerQr = txt => { try { const u = new URL(txt, location.href), p = new URLSearchParams(u.hash.slice(1));
    return valida(p.get("k")) ? {n:p.get("n") || "Vehículo", k:p.get("k"), t:p.get("t") || ""} : null; } catch { return null; } };
  async function escanear(el){
    parar();
    let box = host.querySelector(".mvscan");
    if (!box) { box = document.createElement("div"); box.className = "mvscan"; el.closest("p, .mvd, section")?.after(box); }
    box.innerHTML = `<video playsinline muted></video><p class="mvhint">Apunte al código QR del vehículo.</p><button type="button" class="btn" data-mv="cerrarscan">Cancelar</button>`;
    const vid = box.querySelector("video"), out = box.querySelector("p");
    try { cam = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}, audio:false}); }
    catch { out.textContent = "No se pudo abrir la cámara. Permita el acceso a la cámara para esta aplicación (Ajustes) e intente de nuevo."; return; }
    vid.srcObject = cam; await vid.play().catch(() => {});
    let det = null;
    try { if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) det = new BarcodeDetector({formats:["qr_code"]}); } catch {}
    if (!det) { try { await cargarJsqr(); } catch { out.textContent = "No se pudo cargar el lector de QR. Revise la conexión."; parar(); return; } }
    const cv = document.createElement("canvas"), cx = cv.getContext("2d", {willReadFrequently:true});
    const paso = async () => {
      if (!cam || !vid.isConnected) return parar();
      let txt = null;
      if (vid.videoWidth) {
        if (det) { try { txt = (await det.detect(vid))[0]?.rawValue || null; } catch {} }
        else { const w = Math.min(640, vid.videoWidth), h = Math.round(vid.videoHeight * w / vid.videoWidth); cv.width = w; cv.height = h;
          cx.drawImage(vid, 0, 0, w, h); txt = jsQR(cx.getImageData(0, 0, w, h).data, w, h, {inversionAttempts:"dontInvert"})?.data || null; }
      }
      if (txt) { const v = leerQr(txt);
        if (v) { parar(); pidiendo = false; box.remove(); window.MiVehiculo.usar(v.n, v.k, v.t); return; }
        out.textContent = "Ese código no es el QR de un vehículo del tablero (🚑 Vehículos > Código QR)."; }
      setTimeout(paso, 150);
    };
    paso();
  }
  addEventListener("pagehide", parar);
  // 🚑 Vehículos > Código QR > "Usar este celular" (signed in): same as scanning the QR, without leaving the app
  window.MiVehiculo = { ITEMS, usar(n, k, t){ if (!valida(k)) return; const prev = st.get();
    st.set(prev?.k === k ? {...prev, n, t} : {n, k, t:t || "", c:0, e:""}); sv = null; info = null; pre = {abierto:false, resp:{}, perfil:null, msg:"", fugas:false, apto:true}; oculto = false; aviso = ""; ultimoMsg = "";
    pintar(); revisar(); host.scrollIntoView({behavior:"smooth", block:"start"}); } };
  addEventListener("storage", e => { if (e.key === KEY) pintar(); });
  pintar(); revisar();
})();
