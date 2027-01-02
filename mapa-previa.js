// Vista previa en vivo del creador de mapas (Jack 2027-01-02): a la izquierda del formulario de «Mapa para compartir» y de «Mapa del SITREP»
// se ve el mapa mientras se hace. No es una copia: el mismo mapa del tablero pasa a la ventana con solo las capas elegidas y, al cerrar,
// vuelve a su sitio con las capas, el mapa base y el encuadre que tenía.
//  · MapaPrevia.crear(ctx) → {html(botones), poner(caja, S), pinta(S), dibujar(sí), quitar(), vista(), puesta}
//  · S = lo que se guardaría en el enlace (las mismas claves de shareDecode en index.html): t, p, a, n, g, L, hg, lb, b, z, x, eq
//  · ctx = {map(), ctrl(), base(), ponBase(id), resaltado(S), propios(), ajusta(S, hl, adds), convenciones(S), luces(), rango(), ponRango(r), emblema(), esc, movido(), sinMarca}
"use strict";
const MapaPrevia = (() => {
  const css = document.createElement("style");
  css.textContent = `
#mapdlg[open]{display:grid;grid-template:auto minmax(0,1fr)/minmax(0,1.25fr) minmax(370px,1fr);gap:0 16px;overflow:hidden;width:min(1420px,calc(100vw - 24px));max-width:none;height:min(960px,calc(100dvh - 24px));max-height:none;box-sizing:border-box;padding:12px 16px}
#mapdlg>.dlghd{grid-column:1/-1;padding-bottom:10px}#mapdlg>.dlghd h3{flex:1}
#mapdlg>form{min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain;padding-right:6px}
#mapdlg .mprev{min-width:0;min-height:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--panel)}
#mapdlg .mpcab{display:flex;gap:10px;align-items:center;padding:8px 12px;border-top:4px solid var(--red);border-bottom:1px solid var(--line)}#mapdlg .mpcab[hidden]{display:none}
#mapdlg .mpcab img{width:38px;height:38px;object-fit:contain;background:#fff;border-radius:6px;flex:none}#mapdlg .mpcab div{min-width:0}
#mapdlg .mpcab b{display:block;font-size:16px;line-height:1.25;color:var(--navy);overflow-wrap:anywhere}#mapdlg .mpcab b.vacio{color:var(--muted);font-weight:400}#mapdlg .mpcab span{font-size:12px;color:var(--muted)}
#mapdlg .mpher{display:flex;gap:6px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--line);font-size:13px;font-weight:600;overflow-x:auto;flex:none}#mapdlg .mpher .btn{padding:4px 10px;font-size:13px;white-space:nowrap}
#mapdlg.mdib>form,#mapdlg.mdib .mpher{opacity:.45}#mapdlg .mdraw input{width:200px;max-width:100%}
#mapdlg .mpmapa{flex:1;min-height:0;position:relative}
#mapdlg #map{position:absolute!important;inset:0!important;width:auto!important;height:auto!important;min-height:0!important;max-height:none!important;border-radius:0;z-index:0}
#mapdlg #map .leaflet-top.leaflet-left>:not(.leaflet-control-zoom),#mapdlg #map .leaflet-top.leaflet-right>:not(.leydock),#mapdlg #map:not(.mpest) .leybase,#mapdlg.sitr #map .leaflet-right.leaflet-top,#mapdlg.sitr #map .leybase{display:none!important}
#mapdlg #map path:focus{outline:none}
#mapdlg .mppie{border-top:1px solid var(--line);font-size:12.5px;max-height:34%;overflow:auto;padding:0 12px;flex:none}#mapdlg .mppie summary{cursor:pointer;font-weight:600;color:var(--navy);padding:7px 0}
#mapdlg .mpley{display:flex;flex-wrap:wrap;gap:4px 16px;padding-bottom:8px}#mapdlg .mpley>div{display:flex;align-items:center;gap:6px}#mapdlg .mpley>.shlg-eq{display:block}#mapdlg .mpnot{white-space:pre-wrap;padding-bottom:8px;overflow-wrap:anywhere}
#mapdlg .mpavi{font-size:12px;color:var(--muted);padding:5px 12px;border-top:1px solid var(--line);margin:0}
#mapdlg.sinprev[open]{grid-template-columns:minmax(0,1fr);width:min(760px,calc(100vw - 24px))}#mapdlg.sinprev .mprev{display:none}
#mapdlg.msolo[open]{grid-template-columns:minmax(0,1fr)}#mapdlg.msolo>form,#mapdlg.msolo>.dlghd,#mapdlg.msolo :is(.mpcab,.mppie,.mpavi,.mpher){display:none}#mapdlg.msolo .mprev{display:flex;grid-row:1/-1}
@media (max-width:860px){#mapdlg[open]{grid-template:auto minmax(0,40dvh) minmax(0,1fr)/minmax(0,1fr);gap:0;padding:10px}#mapdlg.sinprev[open],#mapdlg.msolo[open]{grid-template:auto minmax(0,1fr)/minmax(0,1fr)}
#mapdlg>form{padding:8px 2px 0}#mapdlg .mpcab{padding:4px 10px;border-top-width:3px}#mapdlg .mpcab img{width:26px;height:26px}#mapdlg .mpcab b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#mapdlg .mpcab span,#mapdlg .mpavi,#mapdlg .mpher>span{display:none}#mapdlg .mpher{padding:4px 6px}#mapdlg .mpher .btn>span{display:none}#mapdlg>.dlghd h3{font-size:15px}}`;
  document.head.append(css);

  function crear(X){
    let A = null, hl = [], firma = {}, S = null, ultima = null, mano = 0, ro = null;      // A = cómo estaba el tablero
    const {esc} = X, $ = s => A.caja.querySelector(s), m = () => X.map(), capas = () => X.ctrl()._layers.filter(q => q.overlay).map(q => q.layer);
    const html = dib => `<section class="mprev" aria-label="Vista previa del mapa"><div class="mpcab"><img alt="" hidden><div><b></b><span></span></div></div><div class="mpher" role="group" aria-label="Anotar en el mapa"><span>Anotar:</span>${dib}</div><div class="mpmapa"></div>
      <details class="mppie"${matchMedia("(max-width:860px)").matches ? "" : " open"}><summary>Convenciones y notas</summary><div class="mpley"></div><div class="mpnot"></div></details>
      <p class="mpavi">Vista previa: cambia a medida que usted edita. Acerque o mueva el mapa para elegir la zona: el mapa final conserva esa vista y sus anotaciones.</p></section>`;
    const quieto = f => { const t = mano; f(); mano = t; };
    const medible = () => { const e = m().getContainer(); return e.clientWidth > 40 && e.clientHeight > 40; };      // getSize() es la última medida, no la de ahora
    // el encuadre se guarda como área (vb) además del centro: así cabe lo mismo en una pantalla de otro tamaño
    const anota = () => { if (!A || !medible()) return; const c = m().getCenter(), b = m().getBounds().pad(-.01), r = x => +x.toFixed(4);
      ultima = {c, z:m().getZoom(), s:m().getSize(), v:[r(c.lat), r(c.lng), +m().getZoom().toFixed(2)], vb:[r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())]}; };
    const encuadra = () => { if (!A || !medible()) return; m().stop(); if (S.z !== "vista") X.ajusta({...S, v:null, vb:null}, hl, X.propios()); anota(); };
    const aVista = o => { const n = m().getSize(); if (o?.s && Math.abs(n.x / o.s.x - 1) < .2 && Math.abs(n.y / o.s.y - 1) < .2) m().setView(o.c, o.z, {animate:false}); else if (o?.vb) m().fitBounds([[o.vb[0], o.vb[1]], [o.vb[2], o.vb[3]]], {animate:false}); else if (o?.v) m().setView([o.v[0], o.v[1]], o.v[2], {animate:false}); };
    const gesto = () => { mano = Date.now(); };
    const porMano = e => { if (!A) return; if (A.dibujando) { if (e.type === "dragend" || Date.now() - mano < 1200) { anota(); A.movio = ultima; } return; } if (e.type === "zoomend" && Date.now() - mano > 1200) return; mano = 0; anota(); S.z = "vista"; X.movido(); };
    const GES = ["wheel", "pointerdown", "touchstart", "dblclick", "keydown"];

    function poner(caja, s, desde){
      const map = m(), el = map.getContainer(); map.stop(); map.closePopup();
      const c = X.ctrl(); c.collapse?.(); if (typeof Swipe !== "undefined" && Swipe.activo(map) && !(X.luces() && map.hasLayer(X.luces()))) Swipe.cerrar(map);
      A = {caja, el, hueco:document.createElement("div"), capas:new Set(capas().filter(l => map.hasLayer(l))), base:X.base(), c:map.getCenter(), z:map.getZoom(), snap:map.options.zoomSnap, rueda:map.scrollWheelZoom.enabled(), rango:X.rango(), luz:X.luces()?.estado(), dibujando:false};
      A.hueco.style.height = el.offsetHeight + "px"; el.replaceWith(A.hueco); $(".mpmapa").append(el); map.scrollWheelZoom.enable();
      if (s.luz && X.luces()) { map.removeLayer(X.luces()); X.luces().poner(s.luz); }
      firma = {}; S = s; map.invalidateSize({pan:false, animate:false}); aVista(desde || {v:[A.c.lat, A.c.lng, A.z]}); anota();
      map.on("dragend zoomend", porMano); map.on("moveend", anota); for (const g of GES) el.addEventListener(g, gesto, {capture:true, passive:true});
      ro = new ResizeObserver(() => { if (!A || !medible()) return; const u = ultima; map.invalidateSize({pan:false, animate:false}); if (A.dibujando) return; S.z === "vista" || !hl.length && !X.propios().length && S.z !== "dep" ? aVista(u) : encuadra(); ultima = S.z === "vista" ? u : ultima; }); ro.observe($(".mpmapa"));
      pinta(s); }

    function pinta(s){
      if (!A) return; S = s; const map = m(), cambia = (k, v) => { const f = JSON.stringify(v ?? null), si = firma[k] !== f; firma[k] = f; return si; };
      if (cambia("b", s.b)) { const ex = s.b === "blanco" ? 0 : A.snap; map.options.zoomSnap = ex; X.ponBase(s.b); A.el.style.background = s.b === "blanco" ? "#fff" : ""; firma.hg = null; }
      if (s.eq && cambia("eq", s.eq)) X.ponRango(s.eq);
      if (cambia("L", s.L)) { const si = new Set(s.L); for (const l of capas()) { const q = si.has(l._shId); if (q !== map.hasLayer(l)) q ? l.addTo(map) : map.removeLayer(l); } A.el.classList.toggle("mpest", si.has("est")); }
      let mueve = cambia("z", s.z);
      if (cambia("hg", [s.hg, s.lb, s.b])) { for (const [, l] of hl) l.remove(); hl = X.resaltado(s).filter(([, l]) => l.getLayers().length); for (const [, l] of hl) l.addTo(map); mueve ||= cambia("lug", s.hg.map(g => g.h)); }
      if (cambia("x", s.x.map(g => [g.f.length, g.lb && g.f.some(f => f.n)]))) mueve = true;
      if (mueve) quieto(encuadra);
      const t = $(".mpcab b"), im = $(".mpcab img"), logo = s.g && !X.sinMarca(); t.textContent = s.t || "Escriba un título para el mapa"; t.classList.toggle("vacio", !s.t);
      $(".mpcab span").textContent = [s.p && `Para: ${s.p}`, logo && "Cruz Roja Colombiana · Seccional Tolima", s.a].filter(Boolean).join(" · ");
      im.hidden = !logo; if (logo && !im.src) im.src = X.emblema();
      const ley = X.convenciones(s); if (cambia("ley", ley)) $(".mpley").innerHTML = ley; $(".mpnot").textContent = s.n || ""; $(".mppie").hidden = !ley && !s.n; }

    // para señalar en el mapa (dibujar, elegir veredas): el formulario espera y, en el celular, el mapa ocupa toda la ventana
    function dibujar(si){ if (!A) return; mano = 0; if (si) { A.antes = ultima; A.oculta = A.caja.classList.contains("sinprev"); A.caja.classList.remove("sinprev"); } A.dibujando = si; A.caja.classList.toggle("msolo", si && matchMedia("(max-width:860px)").matches); A.caja.classList.toggle("mdib", si); for (const q of A.caja.querySelectorAll("form,.mpher")) q.inert = si; const map = m();
      if (!si && A.oculta) A.caja.classList.add("sinprev");
      if (si) { const u = ultima; map.invalidateSize({pan:false, animate:false}); aVista(u); return; }
      map.invalidateSize({pan:false, animate:false}); if (!medible()) { ultima = A.antes; return; } aVista(S.z === "vista" && A.movio ? A.movio : A.antes); A.movio = null; anota(); encuadra(); }

    function quitar(conserva){
      if (!A) return; const map = m(), a = A, v = ultima; ro?.disconnect(); map.off("dragend zoomend", porMano); map.off("moveend", anota); for (const g of GES) a.el.removeEventListener(g, gesto, {capture:true});
      map.stop(); map.closePopup(); for (const [, l] of hl) l.remove(); hl = []; A = null; a.caja.classList.remove("msolo", "mdib");
      a.hueco.replaceWith(a.el); a.el.classList.remove("mpest"); map.options.zoomSnap = a.snap; if (!a.rueda) map.scrollWheelZoom.disable();
      X.ponBase(a.base); a.el.style.background = a.base === "blanco" ? "#fff" : "";
      const luz = X.luces(); if (luz && a.luz && JSON.stringify(luz.estado()) !== JSON.stringify(a.luz)) { map.removeLayer(luz); luz.poner(a.luz); }
      if (JSON.stringify(X.rango()) !== JSON.stringify(a.rango)) X.ponRango(a.rango);
      for (const l of capas()) { const q = a.capas.has(l); if (q !== map.hasLayer(l)) q ? l.addTo(map) : map.removeLayer(l); }
      map.invalidateSize({pan:false, animate:false}); if (conserva && v) aVista({v:[v.v[0], v.v[1], Math.round(v.v[2])]}); else map.setView(a.c, a.z, {animate:false}); }

    return {html, poner, pinta, dibujar, quitar, encuadra:() => quieto(encuadra), vista:() => ultima && {v:ultima.v, vb:ultima.vb}, get puesta(){ return !!A; }};
  }
  return {crear};
})();
