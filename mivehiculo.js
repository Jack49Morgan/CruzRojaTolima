/* "🚑 Mi vehículo" on the dashboard: the driver's controls for the vehicle this phone reports as.
   A vehicle's QR opens index.html#veh=1&n=<name>&k=<key>&t=<number> (old QRs open owntracks.html, which forwards here).
   The phone remembers that vehicle (localStorage "crt-mi-vehiculo" = {n, k, t, c, e, f, h}) and the main page shows a
   panel with Conectar a OwnTracks (red, green once connected), Pausar / Reiniciar and Terminar recorrido.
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
      st.set(prev?.k === k ? {...prev, n:p.get("n") || prev.n, t:p.get("t") || prev.t || "", h:0}
        : {n:p.get("n") || "Vehículo", k, t:p.get("t") || "", c:0, e:"", h:0}); }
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
      deviceId:m.n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 30) || "vehiculo",
      monitoring:2, pubExtendedData:true, locatorInterval:30, moveModeLocatorInterval:30, locatorDisplacement:30};
    const enlace = c => "owntracks:///config?inline=" + encodeURIComponent(btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(c)))));
    return {url, tid, link:enlace(cfg), quiet:enlace({...cfg, monitoring:-1})};
  };

  function pintar(msg = ""){
    const m = st.get();
    if (!m?.k) { host.hidden = true; if (btn) btn.hidden = true;
      if (aviso) { host.hidden = false; host.innerHTML = `<div class="mvhd"><b>🚑 Mi vehículo</b><button type="button" class="btn" data-mv="cerrar">✕</button></div><p class="mverr">${esc(aviso)}</p>`; }
      return; }
    if (btn) { btn.hidden = false; btn.textContent = "🚑 Mi vehículo: " + m.n; }
    host.hidden = !!m.h;
    const {url, tid, link} = config(m), on = !!m.c;
    const estado = !on ? (m.e === "fin" ? `<span class="mvs fin">Recorrido terminado${m.f ? " " + hora(m.f) : ""}</span>` : `<span class="mvs">Sin conectar</span>`)
      : m.e === "pausa" ? `<span class="mvs pa">⏸ En pausa</span>` : `<span class="mvs ok">● En servicio</span>`;
    host.innerHTML = `
      <div class="mvhd"><img src="mi-vehiculo-180.png" alt="" width="44" height="44">
        <div class="mvt"><span class="mvk">Mi vehículo</span><b>${esc(m.n)}</b>${estado}</div>
        <button type="button" class="btn" data-mv="ocultar" title="Ocultar (vuelve con 🚑 Mi vehículo arriba)">▾ Ocultar</button></div>
      <a class="mvbig go${on ? " ok" : ""}" href="${link}" data-mv="conectar">${on ? "✓ Conectado a OwnTracks" : "Conectar a OwnTracks"}</a>
      <div class="mvrow">
        <button type="button" class="mvbig pause" data-mv="pausa"${on && m.e !== "pausa" ? "" : " disabled"}>⏸ Pausar</button>
        <button type="button" class="mvbig run" data-mv="reiniciar"${on && m.e === "pausa" ? "" : " disabled"}>▶ Reiniciar</button></div>
      <button type="button" class="mvbig end" data-mv="fin"${on ? "" : " disabled"}>🅿 Terminar recorrido</button>
      <p class="mvmsg" aria-live="polite">${msg || (on ? (m.e === "pausa" ? "El vehículo queda fijo en el mapa. Toque <b>Reiniciar</b> al seguir."
        : `Este celular envía la ubicación como <b>${esc(m.n)}</b>. <b>Pausar</b> para una parada (almuerzo, atención); <b>Terminar recorrido</b> al dejar el vehículo.`)
        : `Toque <b>Conectar a OwnTracks</b> para que este celular envíe la ubicación como <b>${esc(m.n)}</b>.`)}</p>
      <details class="mvd"${on ? "" : " open"}><summary>Primera vez en este celular</summary><ol>
        <li>Instale OwnTracks: <a href="https://apps.apple.com/app/owntracks/id692424691">iPhone</a> · <a href="https://play.google.com/store/apps/details?id=org.owntracks.android">Android</a>.</li>
        <li>En OwnTracks abra ${ios ? "⚙️ <b>Settings</b>" : "☰ <b>Preferences</b>"} → <b>Remote Control</b> y active <b>Allow external configuration</b> (confirme el aviso).</li>
        <li>Vuelva aquí, toque <b>Conectar a OwnTracks</b> y elija <b>Abrir</b>. Si pregunta, acepte la configuración (<b>Import</b>).</li>
        <li>Dé permiso de ubicación <b>${ios ? "Siempre" : "Permitir todo el tiempo"}</b>${ios ? " con Ubicación exacta" : " y desactive el ahorro de batería para OwnTracks"}.</li>
        <li>En OwnTracks toque la flecha de publicar (⇧) una vez. En el mapa aparece ${esc(m.n)}.</li></ol></details>
      <details class="mvd"><summary>Cambiar de vehículo</summary><p>Escanee el código QR del otro vehículo y toque <b>Conectar a OwnTracks</b>.
        <button type="button" class="btn" data-mv="olvidar">Quitar ${esc(m.n)} de este celular</button></p></details>
      <details class="mvd"><summary>Configurar a mano</summary><p>Modo <b>HTTP</b>, URL:<br><code>${esc(url)}</code><br>
        <button type="button" class="btn" data-mv="copiar">Copiar URL</button><br>TrackerID: <b>${esc(tid)}</b>, seguimiento en <b>Move</b>.</p></details>`;
  }

  const post = async q => { const r = await fetch(`${BASE}?clave=${st.get().k}` + q, {method:"POST"});
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "error " + r.status); };
  // where the phone is right now = where the vehicle stays parked (up to 10 s to get a fix)
  const aqui = () => new Promise(ok => { if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(p => ok(p.coords), () => ok(null), {enableHighAccuracy:true, timeout:10000, maximumAge:30000}); });
  const pos = c => c ? `&lat=${c.latitude.toFixed(6)}&lon=${c.longitude.toFixed(6)}&accuracy=${Math.round(c.accuracy)}` : "";
  const msg = h => { const p = host.querySelector(".mvmsg"); if (p) p.innerHTML = h; };
  const err = (txt, e) => `<span class="mverr">${txt}: ${esc(e.message)}</span>`;
  let ocupado = false;

  host.addEventListener("click", async e => {
    const el = e.target.closest("[data-mv]"); if (!el || ocupado) return;
    const acc = el.dataset.mv, m = st.get();
    if (acc === "cerrar") { aviso = ""; return pintar(); }
    if (acc === "ocultar") { st.set({...m, h:1}); return pintar(); }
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
        st.set({...m, c:1, e:"", f:0}); pintar();
        location.href = config(m).link;
      } else if (acc === "pausa") {
        el.disabled = true; msg("Pausando…");
        try { await post("&pausa=1" + pos(await aqui())); st.set({...m, e:"pausa"});
          pintar("<b>⏸ En pausa.</b> El vehículo queda fijo en el mapa y el día no se cierra. Toque <b>Reiniciar</b> al seguir."); }
        catch (x) { pintar(err("No se pudo pausar", x)); }
      } else if (acc === "reiniciar") {
        el.disabled = true; msg("Reiniciando…");
        try { await post("&reanudar=1"); st.set({...m, e:""}); pintar("<b>▶ En marcha.</b> El mapa vuelve a seguir al vehículo."); }
        catch (x) { pintar(err("No se pudo reiniciar", x)); }
      } else if (acc === "fin") {
        el.disabled = true; msg("Tomando la ubicación del vehículo…");
        let txt = "<b>Listo, recorrido terminado.</b> Si OwnTracks pregunta, acepte la configuración. Para salir otra vez toque <b>Conectar a OwnTracks</b>.";
        try { const c = await aqui(); msg("Terminando…"); await post("&fin=1" + pos(c)); }
        catch (x) { txt = err("No se pudo avisar al tablero", x) + " Igual se detiene el envío."; }
        st.set({...m, c:0, e:"fin", f:Date.now()}); pintar(txt);
        location.href = config(m).quiet;   // OwnTracks opens and switches to Quiet
      }
    } finally { ocupado = false; }
  });
  btn?.addEventListener("click", () => { const m = st.get(); if (!m) return;
    st.set({...m, h:0}); pintar(); host.scrollIntoView({behavior:"smooth", block:"start"}); });
  addEventListener("storage", e => { if (e.key === KEY) pintar(); });
  pintar();
})();
