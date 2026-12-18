// 📅 Aviso de cambios en el calendario, solo para quien inició sesión (tablero y calendario).
// Lee public.actividades con actualizado > la última vez que esta persona vio el aviso (localStorage),
// deja fuera lo que guardó ella misma (detalles.ultimo.correo) y muestra una franja con lo nuevo.
// No necesita SQL: calendario.html guarda en detalles.ultimo quién creó / actualizó y cuándo.
(() => {
  const KEY = "satTolima.calVisto", CSS_ID = "calaviso-css";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const visto = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const marcar = t => { try { localStorage.setItem(KEY, t || new Date().toISOString()); } catch {} };
  const fmtF = iso => { const d = new Date(iso); if (isNaN(d)) return "";
    return d.toLocaleString("es-CO", {day:"2-digit", month:"2-digit", hour:"numeric", minute:"2-digit", timeZone:"America/Bogota"}); };
  const fmtDia = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ""); return m ? `${m[3]}/${m[2]}` : ""; };
  function css(){
    if (document.getElementById(CSS_ID)) return;
    const s = document.createElement("style"); s.id = CSS_ID;
    s.textContent = `.calaviso{position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:4000;width:min(560px,calc(100vw - 20px));
      background:#fff;color:#14213d;border:1px solid #c8102e;border-left:6px solid #c8102e;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.28);font:14px/1.35 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
      .calaviso .h{display:flex;align-items:center;gap:8px;padding:9px 10px 9px 12px;cursor:pointer}
      .calaviso .h b{flex:1}
      .calaviso button{font:inherit;border:1px solid #cfd6e4;background:#f4f6fa;border-radius:7px;padding:4px 10px;cursor:pointer;color:inherit}
      .calaviso button.p{background:#c8102e;border-color:#c8102e;color:#fff}
      .calaviso ul{list-style:none;margin:0;padding:0 12px 6px;max-height:min(40vh,260px);overflow:auto}
      .calaviso li{padding:5px 0;border-top:1px solid #eef1f6}
      .calaviso li a{color:#0b2a5b;font-weight:600;text-decoration:none}
      .calaviso .m{color:#5b6475;font-size:12.5px}
      .calaviso .f{display:flex;gap:8px;justify-content:flex-end;padding:0 12px 10px}
      .calaviso.cerr ul,.calaviso.cerr .f{display:none}`;
    document.head.append(s);
  }
  async function revisar({enCalendario = false, abrir} = {}){
    if (typeof IncStore === "undefined" || !IncStore.remote || !IncStore.client) return;
    try { await IncStore.ready(); } catch { return; }
    const yo = IncStore.user(); if (!yo) return;
    const v = visto();
    if (!v) { marcar(); return; }   // first time in this browser: start counting from now
    let r; try { r = await IncStore.client.from("actividades").select("id,titulo,fecha,actualizado,creado,autor,detalles").gt("actualizado", v).order("actualizado", {ascending:false}).limit(30); } catch { return; }
    if (r.error || !r.data) return;
    const lista = r.data.filter(a => (a.detalles?.ultimo?.correo || "").toLowerCase() !== yo.toLowerCase());
    document.querySelector(".calaviso")?.remove();
    if (!lista.length) return;
    css();
    const ult = r.data[0].actualizado;
    const nuevo = a => a.detalles?.ultimo ? a.detalles.ultimo.nuevo : Math.abs(new Date(a.actualizado) - new Date(a.creado)) < 5000;
    const quien = a => a.detalles?.ultimo?.por || a.autor || "alguien";
    const box = document.createElement("div"); box.className = "calaviso" + (lista.length > 3 && innerWidth < 560 ? " cerr" : ""); box.setAttribute("role", "status");
    box.innerHTML = `<div class="h" title="Mostrar u ocultar"><span aria-hidden="true">📅</span><b>${lista.length === 1 ? "Hay un cambio en el calendario" : `Hay ${lista.length} cambios en el calendario`}</b><button type="button" data-x aria-label="Cerrar">✕</button></div>
      <ul>${lista.map(a => `<li><a href="calendario.html?act=${encodeURIComponent(a.id)}" data-id="${esc(a.id)}">${esc(a.titulo || "Actividad")}</a> <span class="m">· ${fmtDia(a.fecha)}</span><br>
        <span class="m">${nuevo(a) ? "🆕 Creada" : "✏️ Actualizada"} por ${esc(quien(a))} · ${fmtF(a.actualizado)}</span></li>`).join("")}</ul>
      <div class="f">${enCalendario ? "" : `<a href="calendario.html"><button type="button" class="p" data-ver>Ver calendario</button></a>`}<button type="button" data-ok>Entendido</button></div>`;
    box.querySelector(".h").onclick = ev => { if (ev.target.closest("button")) return; box.classList.toggle("cerr"); };
    const listo = () => { marcar(ult); box.remove(); };
    box.querySelector("[data-x]").onclick = listo;
    box.querySelector("[data-ok]").onclick = listo;
    box.querySelector("[data-ver]")?.addEventListener("click", () => marcar(ult));
    box.querySelectorAll("li a").forEach(a => a.addEventListener("click", ev => { marcar(ult);
      if (enCalendario && abrir) { ev.preventDefault(); abrir(a.dataset.id); box.remove(); } }));
    document.body.append(box);
  }
  let timer = null;
  window.CalAviso = {
    revisar,
    marcar,
    // check now, when the session changes and every 5 minutes while the page stays open
    iniciar(op = {}){
      revisar(op);
      if (typeof IncStore !== "undefined") IncStore.onAuth?.(() => revisar(op));
      clearInterval(timer); timer = setInterval(() => { if (!document.hidden) revisar(op); }, 5 * 60e3);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(op); });
    },
  };
})();
