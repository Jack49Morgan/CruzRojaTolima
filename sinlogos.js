/* 🏷️ Compartir sin logos (Jack 2026-12-31): la misma página, sin el emblema ni el nombre de la Cruz Roja Seccional Tolima, con ?neutro=1.
   Va en el <head>, después de <title> y de los íconos. Lo usan el tablero, el Visor de lluvia 3D y las simulaciones; sus enlaces para enviar son
   mapas/<nombre>/ver/ (con su propio título, imagen e ícono; los escribe tools/enlaces_sin_logos.py).
   · on: esta página está sin logos · limpiar(t): quita de un texto escrito por el equipo las frases que nombran a la Cruz Roja
   · propio(t): lo mismo para los textos de la página, sin perder la frase · evento(i), avance(u): una emergencia o su actualización, sin esos datos
   · compartir({...}): la ventana «Compartir» con la casilla para quitar los logos.
   Los créditos de los datos (IDEAM, NOAA, UNGRD, y la Cruz Roja Colombiana como autora del mapa de daños de Quetame) no se quitan: son la fuente. */
const SinLogos = (() => {
"use strict";
const on = new URLSearchParams(location.search).get("neutro") === "1", raiz = document.documentElement, ICONO = "icono-sin-logo.png";
const NOMBRA = /cruz\s*-?\s*roja|cruzroja|seccional\s+tolima/i;
const limpiar = t => { t = String(t ?? ""); return NOMBRA.test(t) ? t.replace(/([.!?…])\s+/g, "$1\n").split(/\n+/).filter(f => !NOMBRA.test(f)).join(" ").trim() : t; };
const propio = t => String(t ?? "").replace(/\s+(?:de la|de|del)\s+Cruz Roja(?: Colombiana)?(?:,? Seccional)?(?: Tolima)?/g, "");
const evento = i => { const {respcr, respcrdesc, voluntarios_cr, personal_cr, vehiculos_cr, ...q} = i; for (const k of ["descripcion", "lugar", "registra", "autor"]) if (q[k]) q[k] = limpiar(q[k]);
  if (Array.isArray(q.situaciones)) q.situaciones = q.situaciones.map(s => ({...s, lugar:limpiar(s.lugar), detalle:limpiar(s.detalle), registra:limpiar(s.registra)}));
  if (NOMBRA.test(q.titulo || "")) q.titulo = q.municipio ? `Emergencia en ${q.municipio}` : "Emergencia"; if (Array.isArray(q.noticias)) q.noticias = q.noticias.filter(u => !NOMBRA.test(typeof u === "string" ? u : JSON.stringify(u))); return q; };
const avance = u => ({...u, texto:limpiar(u.texto), autor:limpiar(u.autor)});
// pestaña, ícono y datos de la página; también la usan los mapas compartidos sin logo (index.html)
function cabeza(titulo){
  document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]').forEach(l => { l.href = ICONO; }); document.querySelectorAll('link[rel="manifest"],meta[name="copyright"],meta[name="author"],meta[name="apple-mobile-web-app-title"]').forEach(e => e.remove());
  document.querySelectorAll('meta[name="theme-color"]').forEach(e => { e.content = "#0b2a5b"; }); if (titulo) document.title = titulo; }
if (on) { raiz.classList.add("neutro"); cabeza(NOMBRA.test(document.title) ? "Sistema de Monitoreo del Tolima" : ""); }

let d = null;
function compartir({titulo, texto, con, sin, extra = ""}){   // con, sin: direcciones con y sin logos
  if (!d) { const s = document.createElement("style"); s.textContent = `#sl{border:0;border-radius:14px;padding:18px 20px;width:min(460px,calc(100vw - 24px));background:#fff;color:#1d2430;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}#sl::backdrop{background:#0009}#sl h2{font-size:17px;margin:0 0 6px;color:inherit}#sl p{margin:0 0 10px}#sl label{display:flex;gap:8px;align-items:center;padding:3px 0;cursor:pointer}#sl .n{color:#5b6574;font-size:12.5px;margin:4px 0 0}
#sl input[type=text]{width:100%;box-sizing:border-box;font:13px ui-monospace,monospace;padding:9px;border:1px solid #c9ced6;border-radius:8px;margin:10px 0;background:#fff;color:#1d2430}#sl .fila{display:flex;gap:8px;flex-wrap:wrap}#sl button,#sl a{border:1px solid #c9ced6;background:#fff;color:#1d2430;border-radius:8px;padding:8px 12px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}#sl .p{background:#c8102e;border-color:#c8102e;color:#fff}`;
    document.head.append(s); d = document.createElement("dialog"); d.id = "sl"; d.setAttribute("aria-labelledby", "slT"); document.body.append(d); }
  d.innerHTML = `<h2 id="slT"></h2><p></p><label><input type="checkbox"> ${CASILLA}</label><p class="n" hidden>${AVISO}</p><input type="text" readonly aria-label="Enlace"><div class="fila"><button type="button" class="p" data-a="copiar">Copiar enlace</button><button type="button" data-a="enviar">Enviar…</button><a target="_blank" rel="noopener">Abrir</a><button type="button" data-a="cerrar">Cerrar</button></div>${extra}`;
  d.querySelector("h2").textContent = titulo; d.querySelector("p").textContent = texto;
  const c = d.querySelector("[type=checkbox]"), u = d.querySelector("[type=text]"), arma = () => { u.value = d.querySelector("a").href = new URL(c.checked ? sin : con, location.href).href; d.querySelector(".n").hidden = !c.checked; }; c.onchange = arma; arma();
  d.querySelector("[data-a=enviar]").hidden = !navigator.share;
  d.onclick = async e => { const b = e.target.closest("[data-a]"), a = b?.dataset.a; if (e.target === d || a === "cerrar") return d.close(); if (a === "enviar") return navigator.share({url:u.value}).catch(() => {});
    if (a === "copiar") { try { await navigator.clipboard.writeText(u.value); } catch { u.select(); document.execCommand("copy"); } b.textContent = "Copiado"; setTimeout(() => { b.textContent = "Copiar enlace"; }, 1500); } };
  d.showModal(); }
const CASILLA = "Sin logos ni nombre de la Cruz Roja Seccional Tolima", AVISO = "Se retiran de la página, de la vista previa y de los archivos que se descarguen allí. La dirección del enlace conserva «CruzRojaTolima», porque es la del sitio.";
return {on, NOMBRA, limpiar, propio, evento, avance, cabeza, compartir, CASILLA, AVISO};
})();
