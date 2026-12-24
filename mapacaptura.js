// 📷 Captura del mapa del tablero (solo con sesión iniciada): una imagen con título, el emblema de la Cruz Roja Colombiana
// Seccional Tolima, la flecha del norte, la escala y solo las convenciones que están abiertas en el mapa (sin botones).
// Usa MapExport.render (mapexport.js) para dibujar el mapa y cada convención; el resto se compone en un canvas.
// MapaCaptura.iniciar(map) agrega el botón 📷 (arriba a la izquierda); se ve solo con sesión iniciada.
"use strict";
const MapaCaptura = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const FONT = "IBM Plex Sans,system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
  const loadImg = src => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
  // in-map boxes that are conventions (legends), not tools
  const LEG = ".maplegend, .irleg, .firmsleg, .leyenda, [data-leyenda]";
  const NO_LEG = ".fechaimg, .snorth, .glogo";
  function leyendas(map){
    return [...map.getContainer().querySelectorAll(".leaflet-control-container " + LEG.split(", ").join(", .leaflet-control-container "))]
      .filter(el => !el.matches(NO_LEG) && !el.matches(".min") && el.getClientRects().length && getComputedStyle(el).display !== "none" && !el.parentElement.closest(LEG));
  }
  function css(){
    if (document.getElementById("mcap-css")) return;
    const s = document.createElement("style"); s.id = "mcap-css";
    s.textContent = `#mcapdlg{border:0;border-radius:14px;padding:0;width:min(560px,calc(100vw - 20px));max-height:calc(100dvh - 20px);box-shadow:0 10px 40px rgba(0,0,0,.35);font:14px/1.4 ${FONT};color:#17221f}
#mcapdlg::backdrop{background:rgba(10,20,40,.45)}
#mcapdlg .in{padding:14px 16px;display:flex;flex-direction:column;gap:10px}
#mcapdlg h3{margin:0;font-size:17px}
#mcapdlg label{display:flex;flex-direction:column;gap:3px;font-size:13px;color:#4b5563}
#mcapdlg input[type=text]{font:inherit;font-size:15px;padding:8px 10px;border:1px solid #c6cfdd;border-radius:8px;color:#17221f}
#mcapdlg .op{flex-direction:row;align-items:center;gap:8px;color:#17221f}
#mcapdlg .row{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
#mcapdlg button{font:inherit;border:1px solid #c6cfdd;background:#f4f6fa;border-radius:8px;padding:7px 12px;cursor:pointer;color:#17221f}
#mcapdlg button.p{background:#c8102e;border-color:#c8102e;color:#fff}
#mcapdlg button:disabled{opacity:.55;cursor:default}
#mcapdlg img.pv{max-width:100%;max-height:45dvh;object-fit:contain;border:1px solid #d6dce6;border-radius:8px;align-self:center}
#mcapdlg .msg{font-size:12.5px;color:#5b6475;min-height:1em}
.mcapbtn a{font-size:16px;line-height:30px;text-align:center;text-decoration:none}
@media (pointer:coarse){#mcapdlg input[type=text]{font-size:16px}}`;
    document.head.append(s);
  }
  function escalaBonita(m){ const p = Math.pow(10, Math.floor(Math.log10(m))), d = m / p; return (d >= 5 ? 5 : d >= 2 ? 2 : 1) * p; }
  function norte(ctx, x, y, s){
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,255,255,.88)"; ctx.beginPath(); ctx.arc(0, 0, s * .95, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = "#17221f"; ctx.lineWidth = s * .06; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -s * .3); ctx.lineTo(s * .26, s * .72); ctx.lineTo(0, s * .52); ctx.closePath(); ctx.fillStyle = "#17221f"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -s * .3); ctx.lineTo(-s * .26, s * .72); ctx.lineTo(0, s * .52); ctx.closePath(); ctx.fillStyle = "#fff"; ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#17221f"; ctx.font = `700 ${s * .4}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillText("N", 0, -s * .38); ctx.restore();
  }
  function escala(ctx, map, x, y, k, maxW){
    const c = map.getSize(), p = [c.x / 2, c.y / 2];
    const mpp = map.distance(map.containerPointToLatLng(p), map.containerPointToLatLng([p[0] + 100, p[1]])) / 100;   // metres per screen px
    const m = escalaBonita(mpp * maxW / k), w = m / mpp * k, txt = m >= 1000 ? `${m / 1000} km` : `${m} m`;
    ctx.save(); ctx.fillStyle = "rgba(255,255,255,.88)"; ctx.fillRect(x - 8 * k, y - 22 * k, w + 16 * k, 32 * k);
    const h = 6 * k; ctx.strokeStyle = "#17221f"; ctx.lineWidth = 1.2 * k;
    for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? "#fff" : "#17221f"; ctx.fillRect(x + w * i / 4, y, w / 4, h); }
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#17221f"; ctx.font = `600 ${11 * k}px ${FONT}`; ctx.textBaseline = "bottom";
    ctx.textAlign = "left"; ctx.fillText("0", x - 2 * k, y - 2 * k); ctx.textAlign = "right"; ctx.fillText(txt, x + w + 4 * k, y - 2 * k);
    ctx.restore();
  }
  function lineas(ctx, txt, maxW){ const out = []; let l = "";
    for (const w of String(txt).split(/\s+/)) { const t = l ? l + " " + w : w; if (ctx.measureText(t).width > maxW && l) { out.push(l); l = w; } else l = t; }
    if (l) out.push(l); return out; }
  async function componer(map, {titulo, conLeyenda}){
    if (typeof MapExport === "undefined") throw new Error("falta mapexport.js");
    const el = map.getContainer(), k = 2, size = map.getSize();
    map.closePopup();
    const skip = e => e.classList?.contains("leaflet-control-container") || e.classList?.contains("swtop") || e.classList?.contains("swlab");
    const mapa = await MapExport.render(el, k, skip);
    const legs = [];
    if (conLeyenda) for (const lg of leyendas(map)) { try { legs.push(await MapExport.render(lg, k, e => e.tagName === "BUTTON" || e.classList?.contains("lgx"))); } catch {} }
    let emb = null; try { emb = await loadImg("emblema-seccional.jpg"); } catch {}
    const W = mapa.width, pad = 16 * k;
    const legW = legs.length ? Math.min(Math.max(...legs.map(c => c.width)), 300 * k) : 0;
    const totW = W + (legW ? legW + pad * 2 : 0);
    const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
    // header: emblem + organisation + title
    ctx.font = `700 ${22 * k}px ${FONT}`;
    const tLines = titulo ? lineas(ctx, titulo, totW - pad * 2 - 80 * k) : [];
    const headH = Math.max(70 * k, 34 * k + tLines.length * 28 * k + 10 * k);
    const footH = 26 * k;
    let legH = 0; const legScaled = legs.map(c => { const s = Math.min(1, legW / c.width); legH += c.height * s + 10 * k; return [c, s]; });
    const H = headH + Math.max(mapa.height, legH + pad) + footH;
    cv.width = totW; cv.height = H;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, totW, H);
    ctx.fillStyle = "#c8102e"; ctx.fillRect(0, headH - 4 * k, totW, 4 * k);
    let tx = pad;
    if (emb) { const eh = headH - 22 * k, ew = emb.width / emb.height * eh; ctx.drawImage(emb, pad, 9 * k, ew, eh); tx = pad + ew + 12 * k; }
    ctx.fillStyle = "#c8102e"; ctx.font = `700 ${13 * k}px ${FONT}`; ctx.textBaseline = "top"; ctx.textAlign = "left";
    ctx.fillText("Cruz Roja Colombiana · Seccional Tolima", tx, 12 * k);
    ctx.fillStyle = "#17221f"; ctx.font = `700 ${22 * k}px ${FONT}`;
    const tl = lineas(ctx, titulo || "", totW - tx - pad); tl.forEach((l, i) => ctx.fillText(l, tx, 32 * k + i * 28 * k));
    // map, north arrow, scale
    ctx.drawImage(mapa, 0, headH);
    ctx.strokeStyle = "#17221f"; ctx.lineWidth = 1 * k; ctx.strokeRect(.5 * k, headH, W - k, mapa.height);
    norte(ctx, W - 36 * k, headH + 42 * k, 26 * k);
    escala(ctx, map, 20 * k, headH + mapa.height - 20 * k, k, Math.min(180, size.x * .3));
    // legends column
    let ly = headH + pad / 2;
    if (legW) { ctx.fillStyle = "#17221f"; ctx.font = `700 ${14 * k}px ${FONT}`; ctx.textBaseline = "top"; ctx.fillText("Convenciones", W + pad, ly); ly += 24 * k;
      for (const [c, s] of legScaled) { ctx.drawImage(c, W + pad, ly, c.width * s, c.height * s); ly += c.height * s + 10 * k; } }
    // footer
    const f = new Date().toLocaleString("es-CO", {day:"2-digit", month:"2-digit", year:"numeric", hour:"numeric", minute:"2-digit", timeZone:"America/Bogota"});
    ctx.fillStyle = "#5b6475"; ctx.font = `${11 * k}px ${FONT}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    const attr = (el.querySelector(".leaflet-control-attribution")?.textContent || "").replace(/^\s*Leaflet\s*\|\s*/, "").replace(/\s+/g, " ").trim();
    ctx.fillText(`SAT Tolima · ${f}${attr ? " · Mapa base: " + attr : ""}`.slice(0, 220), pad, H - footH / 2);
    return {cv, faltan:mapa._stats?.tilesMissing || 0};
  }
  let dlg = null, ultimo = null;
  function abrir(map){
    css();
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "mcapdlg"; document.body.append(dlg); }
    dlg.innerHTML = `<div class="in"><h3>📷 Imagen del mapa</h3>
      <label>Título<input type="text" id="mcapt" maxlength="140" placeholder="Ej. Lluvias de las últimas 24 h en el Tolima"></label>
      <label class="op"><input type="checkbox" id="mcapl" checked> Incluir las convenciones abiertas en el mapa</label>
      <div class="msg" id="mcapm">Sale el mapa como se ve ahora, con el título, el emblema de la Seccional, el norte y la escala; sin botones.</div>
      <img class="pv" id="mcappv" hidden alt="Vista previa">
      <div class="row"><button type="button" id="mcapx">Cerrar</button><button type="button" id="mcapgo" class="p">Crear imagen</button>
        <button type="button" id="mcapjpg" hidden>⬇ JPG</button><button type="button" id="mcappng" hidden>⬇ PNG</button></div></div>`;
    const $ = id => dlg.querySelector("#" + id);
    try { $("mcapt").value = localStorage.getItem("satTolima.capTitulo") || ""; } catch {}
    $("mcapx").onclick = () => dlg.close();
    $("mcapgo").onclick = async () => {
      const b = $("mcapgo"); b.disabled = true; b.textContent = "Creando…"; $("mcapm").textContent = "Dibujando el mapa…";
      try { localStorage.setItem("satTolima.capTitulo", $("mcapt").value.trim()); } catch {}
      try { const r = await componer(map, {titulo:$("mcapt").value.trim(), conLeyenda:$("mcapl").checked}); ultimo = r.cv;
        $("mcappv").src = r.cv.toDataURL("image/jpeg", .8); $("mcappv").hidden = false; $("mcapjpg").hidden = $("mcappng").hidden = false;
        $("mcapm").textContent = `Lista: ${r.cv.width} × ${r.cv.height} px.` + (r.faltan ? ` ${r.faltan} partes del mapa base no se pudieron incluir (el servidor no lo permite).` : "");
      } catch (e) { $("mcapm").textContent = "No se pudo crear la imagen: " + e.message; }
      b.disabled = false; b.textContent = "Crear de nuevo"; };
    const nombre = ext => (($("mcapt").value.trim() || "mapa-sat-tolima").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "mapa") + "." + ext;
    const bajar = (tipo, ext) => ultimo && ultimo.toBlob(async bl => { const n = nombre(ext), f = new File([bl], n, {type:tipo});
      if (/iP(hone|ad)|Macintosh.*Mobile|Android/.test(navigator.userAgent) && navigator.canShare?.({files:[f]})) { try { await navigator.share({files:[f], title:n}); return; } catch {} }
      const a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = n; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); }, tipo, .92);
    $("mcapjpg").onclick = () => bajar("image/jpeg", "jpg");
    $("mcappng").onclick = () => bajar("image/png", "png");
    dlg.showModal(); setTimeout(() => $("mcapt").focus(), 50);
  }
  function iniciar(map){
    const ctl = L.control({position:"topleft"}); let d;
    ctl.onAdd = () => { d = L.DomUtil.create("div", "leaflet-bar mcapbtn"); const a = L.DomUtil.create("a", "", d);
      a.href = "#"; a.setAttribute("role", "button"); a.title = "📷 Imagen del mapa con título, convenciones, norte y escala"; a.setAttribute("aria-label", a.title); a.textContent = "📷";
      L.DomEvent.disableClickPropagation(d); L.DomEvent.on(a, "click", e => { L.DomEvent.preventDefault(e); abrir(map); });
      d.style.display = "none"; return d; };
    ctl.addTo(map);
    const ver = () => { if (d) d.style.display = typeof IncStore !== "undefined" && IncStore.user() ? "" : "none"; };
    if (typeof IncStore !== "undefined") { IncStore.ready?.().then(ver, () => {}); IncStore.onAuth?.(ver); }
  }
  return {iniciar, abrir, componer};
})();
