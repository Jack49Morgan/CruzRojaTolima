/* fecha-dmy.js — los campos de fecha siempre se ven día/mes/año.
   Los <input type="date"> y "datetime-local" nativos se dibujan con el idioma del teléfono o del navegador
   (en uno en inglés de EE. UU. salen mes/día/año). Aquí el campo nativo se deja igual (su .value sigue siendo
   AAAA-MM-DD, el calendario del sistema se sigue abriendo al tocarlo), pero su texto se oculta y encima se
   muestra la fecha como dd/mm/aaaa (y hh:mm en 24 h para fecha y hora). Vale también para campos creados después. */
(() => {
  if (window.FechaDMY) return;
  const SEL = 'input[type="date"], input[type="datetime-local"]';
  const p2 = n => String(n).padStart(2, "0");
  const texto = el => {
    const v = el.value || "";
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v);
    if (!m) return "";
    return `${m[3]}/${m[2]}/${m[1]}` + (m[4] ? ` ${m[4]}:${m[5]}` : "");
  };
  const css = document.createElement("style");
  css.textContent = `
    input.fdmy{color:transparent!important;-webkit-text-fill-color:transparent!important}
    input.fdmy::-webkit-datetime-edit{opacity:0}
    input.fdmy::-webkit-date-and-time-value{opacity:0}
    fdmy-t.fdmy-t{position:absolute;margin:0;border:0;background:none;pointer-events:none;display:flex;align-items:center;overflow:hidden;white-space:nowrap;z-index:1;box-sizing:border-box}
    fdmy-t.vacio{opacity:.55}
    @media print{input.fdmy{color:inherit!important;-webkit-text-fill-color:currentColor!important}input.fdmy::-webkit-datetime-edit{opacity:1}fdmy-t{display:none}}`;
  (document.head || document.documentElement).appendChild(css);

  const vistos = new WeakSet();
  const ro = "ResizeObserver" in window ? new ResizeObserver(es => es.forEach(e => e.target._fdmy?.pos())) : null;

  function mejorar(el) {
    if (vistos.has(el) || el.dataset.fdmy === "no") return;
    const par = el.parentNode; if (!par || par.nodeType !== 1) return;
    vistos.add(el);
    const color0 = getComputedStyle(el).color;
    const ov = document.createElement("fdmy-t"); ov.className = "fdmy-t"; ov.setAttribute("aria-hidden", "true");
    el.classList.add("fdmy");
    if (getComputedStyle(par).position === "static") par.style.position = "relative";
    el.after(ov);
    const dt = el.type === "datetime-local";
    const pos = () => {
      if (!el.isConnected) return;
      if (el.offsetParent === null && !el.getClientRects().length) { ov.style.display = "none"; return; }
      const cs = getComputedStyle(el);
      ov.style.display = "";
      ov.style.left = el.offsetLeft + "px"; ov.style.top = el.offsetTop + "px";
      ov.style.height = el.offsetHeight + "px";
      ov.style.width = Math.max(0, el.offsetWidth - (dt || el.offsetWidth > 120 ? 26 : 0)) + "px";
      ov.style.paddingLeft = (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth)) + "px";
      ov.style.font = cs.font; ov.style.color = color0;
      if (el.offsetParent && el.offsetParent !== par && el.offsetParent !== ov.offsetParent) {
        // por si el contenedor no quedó como referencia: medir contra él
        const a = el.getBoundingClientRect(), b = ov.offsetParent?.getBoundingClientRect();
        if (b) { ov.style.left = (a.left - b.left) + "px"; ov.style.top = (a.top - b.top) + "px"; }
      }
    };
    const pintar = () => {
      const t = texto(el);
      ov.textContent = t || (dt ? "dd/mm/aaaa --:--" : "dd/mm/aaaa");
      ov.classList.toggle("vacio", !t);
      ov.style.opacity = el.disabled ? ".5" : "";
    };
    el._fdmy = {pos, pintar};
    // Cuando el código cambia .value, volver a pintar.
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    try {
      Object.defineProperty(el, "value", {configurable:true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); pintar(); }});
    } catch (e) {}
    el.addEventListener("input", pintar); el.addEventListener("change", pintar);
    el.addEventListener("focus", pos);
    // Al tocar o hacer clic se abre el calendario (en vez de escribir a ciegas mes/día).
    el.addEventListener("click", () => { try { el.showPicker?.(); } catch (e) {} });
    el.addEventListener("keydown", ev => {
      const k = ev.key;
      if (k === "Tab" || k === "Escape" || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      ev.preventDefault();
      if (k === "Backspace" || k === "Delete") {
        if (!el.required) { el.value = ""; el.dispatchEvent(new Event("input", {bubbles:true})); el.dispatchEvent(new Event("change", {bubbles:true})); }
        return;
      }
      try { el.showPicker?.(); } catch (e) {}
    });
    if (!el.title) el.title = "Fecha (día/mes/año)";
    ro?.observe(el); ro?.observe(par);
    pintar(); requestAnimationFrame(pos);
  }

  const todo = (raiz = document) => {
    if (raiz.matches?.(SEL)) mejorar(raiz);
    raiz.querySelectorAll?.(SEL).forEach(mejorar);
  };
  const ini = () => {
    todo();
    new MutationObserver(ms => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n.nodeType === 1) todo(n);
        if (m.type === "attributes" && m.target.matches?.(SEL)) mejorar(m.target);
      }
    }).observe(document.body, {childList:true, subtree:true, attributes:true, attributeFilter:["type"]});
    addEventListener("resize", () => document.querySelectorAll("input.fdmy").forEach(el => el._fdmy?.pos()));
  };
  if (document.body) ini(); else document.addEventListener("DOMContentLoaded", ini);
  window.FechaDMY = {texto, mejorar, todo};
})();
