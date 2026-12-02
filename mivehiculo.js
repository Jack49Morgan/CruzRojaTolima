/* "🚑 Mi vehículo" on the dashboard: the driver's controls for the vehicle this phone reports as.
   A vehicle's QR opens index.html#veh=1&n=<name>&k=<key>&t=<number> (old QRs open owntracks.html, which forwards here).
   The phone remembers that vehicle (localStorage "crt-mi-vehiculo" = {n, k, t, c, e, f, h}) and the main page shows a
   panel with Conectar a OwnTracks (red, green once connected), Pausar / Reiniciar and Terminar recorrido.
   The panel always shows while a vehicle is remembered: "Ocultar" only lasts until the page or app is opened again.
   An installed home-screen app keeps its own storage (iPhone): there the vehicle is loaded from 🚑 Vehículos >
   Código QR > "Usar este celular" (MiVehiculo.usar), since a QR scanned with the camera opens Safari instead.
   The key travels after "#", which the browser never sends to any server. Works signed in or not. */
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
    else if (p.get("k")) aviso = "Este código QR no tiene una clave de vehículo válida. Pida un QR nuevo en el tablero (🚑 Vehículos).";
    history.replaceState(null, "", location.pathname + location.search);
  }

  const btn = document.getElementById("mivehbtn");
  const host = document.createElement("section"); host.id = "miveh"; host.className = "miveh"; host.hidden = true;
  document.querySelector("header")?.after(host);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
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

  function pintar(msg = ""){
    const m = st.get();
    if (!m?.k) { host.hidden = true; if (btn) btn.hidden = true;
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
      : esperando ? `<span class="mvs wa">⏳ No llega la ubicación${ult ? " · " + ult.toLowerCase() : ""}</span>`
      : `<span class="mvs">Sin conectar${ult ? " · " + ult.toLowerCase() : ""}</span>`;
    const boton = on ? ["ok", "✓ Conectado a OwnTracks"] : esperando ? ["wa", "⏳ Esperando ubicación… tocar otra vez"] : ["", "Conectar a OwnTracks"];
    const activo = on || tocado;                                    // Pausar / Terminar make sense once connecting started
    const texto = msg || (est === "pausa" ? "El vehículo queda fijo en el mapa. Toque <b>Reiniciar</b> al seguir."
      : on ? `Este celular envía la ubicación como <b>${esc(m.n)}</b>. <b>Pausar</b> para una parada (almuerzo, atención); <b>Terminar recorrido</b> al dejar el vehículo.`
      : esperando ? `<b>OwnTracks todavía no envía la ubicación.</b> Abra OwnTracks y toque la flecha de publicar (⇧).
          Revise que tenga permiso de ubicación <b>${ios ? "Siempre" : "Permitir todo el tiempo"}</b> y que esté en modo <b>Move</b>.
          Si sigue igual, toque el botón de arriba otra vez y acepte la configuración.`
      : `Toque <b>Conectar a OwnTracks</b> para que este celular envíe la ubicación como <b>${esc(m.n)}</b>.`) + (svMsg ? `<br>${svMsg}` : "");
    host.innerHTML = `
      <div class="mvhd"><img src="mi-vehiculo-180.png" alt="" width="44" height="44">
        <div class="mvt"><span class="mvk">Mi vehículo</span><b>${esc(m.n)}</b>${estado}</div>
        <button type="button" class="btn" data-mv="ocultar" title="Ocultar (vuelve con 🚑 Mi vehículo arriba)">▾ Ocultar</button></div>
      <a class="mvbig go ${boton[0]}" href="${link}" data-mv="conectar">${boton[1]}</a>
      <div class="mvrow">
        <button type="button" class="mvbig pause" data-mv="pausa"${activo && est !== "pausa" && est !== "fin" ? "" : " disabled"}>⏸ Pausar</button>
        <button type="button" class="mvbig run" data-mv="reiniciar"${est === "pausa" ? "" : " disabled"}>▶ Reiniciar</button></div>
      <button type="button" class="mvbig end" data-mv="fin"${(activo || est === "pausa") && est !== "fin" ? "" : " disabled"}>🅿 Terminar recorrido</button>
      <p class="mvmsg" aria-live="polite">${texto}</p>
      <details class="mvd"${on || est ? "" : " open"}><summary>Primera vez en este celular</summary><ol>
        <li>Instale OwnTracks: <a href="https://apps.apple.com/app/owntracks/id692424691">iPhone</a> · <a href="https://play.google.com/store/apps/details?id=org.owntracks.android">Android</a>.</li>
        <li>En OwnTracks abra ${ios ? "⚙️ <b>Settings</b>" : "☰ <b>Preferences</b>"} → <b>Remote Control</b> y active <b>Allow external configuration</b> (confirme el aviso).</li>
        <li>Vuelva aquí, toque <b>Conectar a OwnTracks</b> y elija <b>Abrir</b>. Si pregunta, acepte la configuración (<b>Import</b>).</li>
        <li>Dé permiso de ubicación <b>${ios ? "Siempre" : "Permitir todo el tiempo"}</b>${ios ? " con Ubicación exacta" : " y desactive el ahorro de batería para OwnTracks"}.</li>
        <li>En OwnTracks toque la flecha de publicar (⇧) una vez. Aquí el botón se pone verde cuando llega la ubicación.</li></ol></details>
      <details class="mvd"><summary>Cambiar de vehículo</summary><p>Escanee el código QR del otro vehículo y toque <b>Conectar a OwnTracks</b>.
        <button type="button" class="btn" data-mv="olvidar">Quitar ${esc(m.n)} de este celular</button></p></details>
      <details class="mvd"><summary>Configurar a mano</summary><p>Modo <b>HTTP</b>, URL:<br><code>${esc(url)}</code><br>
        <button type="button" class="btn" data-mv="copiar">Copiar URL</button><br>TrackerID: <b>${esc(tid)}</b>, seguimiento en <b>Move</b>.</p></details>`;
  }

  // asks the server; repaints only when nothing is being tapped, keeping any message on screen
  let ocupado = false, ultimoMsg = "";
  async function revisar(){
    const m = st.get(); if (!m?.k || document.hidden) return;
    try {
      const r = await fetch(config(m).url + "&estado=1", {cache:"no-store"});
      const d = await r.json().catch(() => null);
      if (r.status === 403) { sv = null; svMsg = `<span class="mverr">El tablero no reconoce este vehículo (¿lo eliminaron?). Escanee su código QR otra vez.</span>`; }
      else if (d?.ahora) { sv = {ultimo:d.ultimo ? +new Date(d.ultimo) : null, estado:d.estado || null, fin_en:d.fin_en, skew:Date.now() - +new Date(d.ahora)}; svMsg = "";
        // the server's word wins over what was tapped here (e.g. the trip was ended from the map)
        if (sv.estado === "fin" && m.c) st.set({...m, c:0, e:"fin"}); }
    } catch { /* offline: keep what we had */ }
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
  host.addEventListener("click", async e => {
    const el = e.target.closest("[data-mv]"); if (!el || ocupado) return;
    const acc = el.dataset.mv, m = st.get(); ultimoMsg = "";
    if (acc === "cerrar") { aviso = ""; return pintar(); }
    if (acc === "ocultar") { oculto = true; return pintar(); }
    if (acc === "copiar") { const u = config(m).url;
      try { await navigator.clipboard.writeText(u); el.textContent = "✓ Copiada"; }
      catch { const r = document.createRange(); r.selectNodeContents(host.querySelector(".mvd code")); getSelection().removeAllRanges(); getSelection().addRange(r); el.textContent = "Seleccionada: copie con el menú"; }
      return; }
    if (acc === "olvidar") { if (confirm(`¿Quitar ${m.n} de este celular? Para volver a usarlo escanee su código QR.`)) { st.del(); pintar(); } return; }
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
          fijar("<b>⏸ En pausa.</b> El vehículo queda fijo en el mapa y el día no se cierra. Toque <b>Reiniciar</b> al seguir."); }
        catch (x) { fijar(err("No se pudo pausar", x)); }
      } else if (acc === "reiniciar") {
        el.disabled = true; msg("Reiniciando…");
        try { await post("&reanudar=1"); st.set({...m, e:""}); if (sv) sv.estado = null; fijar("<b>▶ En marcha.</b> El mapa vuelve a seguir al vehículo."); revisar(); }
        catch (x) { fijar(err("No se pudo reiniciar", x)); }
      } else if (acc === "fin") {
        el.disabled = true; msg("Tomando la ubicación del vehículo…");
        let txt = "<b>Listo, recorrido terminado.</b> Si OwnTracks pregunta, acepte la configuración. Para salir otra vez toque <b>Conectar a OwnTracks</b>.";
        try { const c = await aqui(); msg("Terminando…"); await post("&fin=1" + pos(c)); }
        catch (x) { txt = err("No se pudo avisar al tablero", x) + " Igual se detiene el envío."; }
        st.set({...m, c:0, e:"fin", f:Date.now()}); if (sv) { sv.estado = "fin"; sv.fin_en = new Date(Date.now() - sv.skew).toISOString(); } fijar(txt);
        location.href = config(m).quiet;   // OwnTracks opens and switches to Quiet
      }
    } finally { ocupado = false; }
  });
  btn?.addEventListener("click", () => { if (!st.get()) return;
    oculto = false; pintar(); host.scrollIntoView({behavior:"smooth", block:"start"}); });
  // 🚑 Vehículos > Código QR > "Usar este celular" (signed in): same as scanning the QR, without leaving the app
  window.MiVehiculo = { usar(n, k, t){ if (!valida(k)) return; const prev = st.get();
    st.set(prev?.k === k ? {...prev, n, t} : {n, k, t:t || "", c:0, e:""}); sv = null; oculto = false; aviso = ""; ultimoMsg = "";
    pintar(); revisar(); host.scrollIntoView({behavior:"smooth", block:"start"}); } };
  addEventListener("storage", e => { if (e.key === KEY) pintar(); });
  pintar(); revisar();
})();
