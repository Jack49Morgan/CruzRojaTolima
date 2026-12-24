// Tablero: the menu (drop-down groups on a computer, a full sheet on a phone), the phone's bottom bar and going to a panel.
// The buttons keep their ids; who sees each one is decided where it always was (their "hidden"), and a group with
// nothing to show hides itself, or shows its only button directly.
(() => {
  const menu = document.getElementById("menu"), bar = document.getElementById("bnav"), bm = document.getElementById("bmenu");
  if (!menu || !bar) return;
  const PHONE = matchMedia("(max-width:760px)"), groups = [...menu.querySelectorAll(".mg")], root = document.documentElement;
  const seen = g => [...g.querySelectorAll(".mgp > .btn")].filter(b => !b.hidden);
  const fit = () => groups.forEach(g => { const n = seen(g).length; if (g.hidden !== !n) g.hidden = !n;   // writing it again would wake the observer for ever
    g.classList.toggle("solo", n === 1); if (n === 1) shut(g); });

  function shut(g){ g.classList.remove("on"); g.querySelector(".mgt")?.setAttribute("aria-expanded", "false"); }
  const shutAll = but => groups.forEach(g => g !== but && shut(g));
  function open(g){ shutAll(g); g.classList.add("on"); g.querySelector(".mgt").setAttribute("aria-expanded", "true");
    // keep the panel inside the window
    const p = g.querySelector(".mgp"); p.style.left = ""; const over = p.getBoundingClientRect().right - (root.clientWidth - 12);
    if (over > 0) p.style.left = -over + "px"; }

  function sheet(on){
    root.classList.toggle("menuon", on); bm.setAttribute("aria-expanded", String(on)); bm.lastChild.textContent = on ? "Cerrar" : "Menú";
    if (on) menu.scrollTop = 0; else if (menu.contains(document.activeElement)) bm.focus();
  }

  menu.addEventListener("click", e => {
    const t = e.target.closest(".mgt");
    if (t) { const g = t.parentElement; if (!PHONE.matches) g.classList.contains("on") ? shut(g) : open(g); return; }
    if (e.target.closest(".mgp > .btn")) { shutAll(); sheet(false); }
  });
  document.addEventListener("click", e => { if (!e.target.closest(".mg")) shutAll(); });
  addEventListener("keydown", e => {
    if (e.key === "Escape") { const g = groups.find(x => x.classList.contains("on")); if (g) { shut(g); g.querySelector(".mgt").focus(); } if (root.classList.contains("menuon")) { sheet(false); bm.focus(); } return; }
    const g = document.activeElement?.closest?.(".mg"); if (!g || PHONE.matches) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const bs = seen(g), i = bs.indexOf(document.activeElement); if (g.classList.contains("solo")) return;
      e.preventDefault(); if (!g.classList.contains("on")) open(g);
      bs[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + bs.length) % bs.length]?.focus();
    }
  });
  PHONE.addEventListener("change", () => { sheet(false); shutAll(); });
  new MutationObserver(fit).observe(menu, {subtree:true, attributes:true, attributeFilter:["hidden"]});
  fit();

  // on a phone the river gauges start folded; an alert opens them (renderMiras)
  const rios = document.getElementById("rios"); if (rios && PHONE.matches) rios.open = false;

  function ir(id){
    const el = document.getElementById(id); if (!el) return;
    const box = el.closest(".panel") || el;
    if (box.classList.contains("plegado")) box.querySelector(".plg")?.click();
    (id === "map" && PHONE.matches ? el : box)   // on a phone the map itself fills the screen
      .scrollIntoView({behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block:"start"});
  }
  bm.addEventListener("click", () => sheet(!root.classList.contains("menuon")));
  for (const el of [bar, menu]) el.addEventListener("click", e => { const b = e.target.closest("[data-ir]"); if (b) { sheet(false); ir(b.dataset.ir); } });

  // the bottom bar marks the panel on screen
  const marks = [...bar.querySelectorAll("[data-ir]")].map(b => [b, document.getElementById(b.dataset.ir)]);
  let raf = 0;
  const mark = () => { raf = 0; if (!PHONE.matches) return; const mid = innerHeight * .4;
    for (const [b, el] of marks) { const r = el.getBoundingClientRect(); r.top <= mid && r.bottom >= mid ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"); } };
  addEventListener("scroll", () => { raf ||= requestAnimationFrame(mark); }, {passive:true}); mark();
  window.TableroUI = {ir};
})();
