/* 📢 Sirens of the Combeima canyon: icon, popup and the soft waves they make while they sound. Used by simulacion.html (2D) and simulacro3d.js (3D);
   any page can use it. Data: data/sirenas.json (positions from Jack's shapefile «SAT Comebeima», 2026-12-27, which came without names: a siren less than
   300 m from a village in OpenStreetMap carries its name, the others their number in the file). Never put contact names or phones here, this site is public.
   Usage: await Sirenas.cargar(); el = Sirenas.icono(s, i); Sirenas.popup(s, sonando, nota); Sirenas.sonar(true|false) for all of them at once. */
const Sirenas = (() => {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CSS = `.sirena{position:relative;width:26px;height:26px;cursor:pointer}
.sirena .ic{position:absolute;inset:0;display:grid;place-items:center;border-radius:50%;background:#fff;border:2px solid #78818f;box-shadow:0 1px 3px #0006;transition:border-color .6s,background .6s}
.sirena .ic svg{width:15px;height:15px;fill:#5b6574;transition:fill .6s}
.sirena .on{position:absolute;inset:0;border-radius:50%;border:2px solid #e53935;opacity:0;pointer-events:none}
.sirena .nm{position:absolute;left:50%;top:28px;transform:translateX(-50%);white-space:nowrap;font:600 11px system-ui,sans-serif;color:#1d2430;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff;pointer-events:none}
.sin-nombres .sirena .nm,.sirena.rotulada .nm{display:none}
.sirenas-suenan .sirena .ic{border-color:#e53935;background:#fff4f3}
.sirenas-suenan .sirena .ic svg{fill:#c8102e}
.sirenas-suenan .sirena .on{animation:sirena-onda 3s ease-out var(--d,0s) infinite}
.sirenas-suenan .sirena .on+.on{animation-delay:calc(var(--d,0s) + 1.5s)}
@keyframes sirena-onda{0%{transform:scale(1);opacity:.6}100%{transform:scale(2.6);opacity:0}}
@media (prefers-reduced-motion:reduce){.sirenas-suenan .sirena .on{animation:none;transform:scale(1.4);opacity:.4}.sirenas-suenan .sirena .on+.on{display:none}}`;
const SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5v5h3.2l1.3 5h2.8l-1.2-5H11l7 4V5.5l-7 4zM20 8.7v6.6a3.6 3.6 0 0 0 0-6.6z"/></svg>`;
const nom = s => /^\d/.test(s.n) ? "Sirena " + s.n : s.n;   // a siren without a place name goes by its number
let P = null, lista = [];
return {
  get lista(){ return lista; },
  cargar:() => P ||= fetch("data/sirenas.json?v=1").then(r => { if (!r.ok) throw new Error("sirenas.json " + r.status); return r.json(); }).then(d => {
    const s = document.createElement("style"); s.textContent = CSS; document.head.append(s); return lista = d.sirenas; }),
  // the waves of each siren start a little apart, so that they do not blink in step
  icono:(s, i = 0) => { const d = document.createElement("div"); d.className = "sirena"; d.title = /^\d/.test(s.n) ? nom(s) : "Sirena " + s.n; d.style.setProperty("--d", (i * .37 % 1.5).toFixed(2) + "s");
    d.innerHTML = `<i class="on"></i><i class="on"></i><span class="ic">${SVG}</span><span class="nm">${esc(nom(s))}</span>`; return d; },
  popup:(s, suena, nota = "") => `<b>📢 Sirena ${esc(s.n)}</b><br>${suena ? '<b style="color:#c8102e">Sonando</b>' : "En silencio"}${nota ? `<div style="color:#666;font-size:12px">${esc(nota)}</div>` : ""}`,
  sonar:v => document.documentElement.classList.toggle("sirenas-suenan", !!v)
};
})();
