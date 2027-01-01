/* 🧠 Memoria de las vistas 3D en tabletas y teléfonos (Jack 2026-12-31: el iPad cerraba la vista 3D y volvía al tablero).
   iPadOS cierra la página que gasta demasiada memoria, y Safari la abre otra vez por el principio. En un computador esto no cambia nada; en una tableta o un teléfono:
     Memoria3D.crear(opciones) → new maplibregl.Map(opciones) con menos puntos por pulgada, sin suavizado de bordes, 40 cuadros guardados por fuente (con más se acumulan
       al moverse) y los cuadros del relieve a 768 px en vez de 1024: cada uno pasa de 8 MB a 4,5 MB. opciones.calidad3d cambia ese factor (2 = lo normal, 1 = lo mínimo)
     Memoria3D.cerrar(m) / abrir(m) → una vista que se esconde sin borrarse suelta el relieve, los cuadros guardados y casi todo el lienzo, y los recupera al abrirse
     Memoria3D.vigilar(clave, dato) → mientras la vista está abierta deja una marca cada 4 s con dato(); Memoria3D.soltar(clave) la quita al cerrarla
     Memoria3D.caida(clave) → si el equipo cerró la página con la vista abierta: {q: último dato, n: cuántas veces en 30 minutos}; si no, null. Se llama una vez, al empezar */
window.Memoria3D = (() => {
"use strict";
const ligero = navigator.maxTouchPoints > 0 && (matchMedia("(hover: none)").matches || /iPad|iPhone|Macintosh/.test(navigator.userAgent)), G = new WeakMap(), K = "satTolima.3d.", relojes = {};
const lee = k => { try { return JSON.parse(localStorage.getItem(K + k)); } catch { return null; } }, pon = (k, v) => { try { v == null ? localStorage.removeItem(K + k) : localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* sin memoria */ } };
function crear({calidad3d = 1.5, ...o}){
  if (!ligero) return new maplibregl.Map(o);
  const m = new maplibregl.Map({...o, pixelRatio:Math.min(devicePixelRatio || 1, 1.5, o.pixelRatio || 9), maxTileCacheSize:Math.min(40, o.maxTileCacheSize || 40), canvasContextAttributes:{...o.canvasContextAttributes, antialias:false}});
  // MapLibre no borra las imágenes de los cuadros que quita: las guarda para usarlas otra vez, sin límite útil. Aquí, 12 por tamaño
  const p = m.painter, guarda = p.saveTileTexture.bind(p); p.saveTileTexture = t => (p._tileTextures[t.size[0]]?.length || 0) < (G.has(m) ? 0 : 12) ? guarda(t) : t.destroy();
  m.on("terrain", () => { const r = p.renderToTexture; if (!m.terrain || !r || m.terrain.qualityFactor === calidad3d) return; m.terrain.qualityFactor = calidad3d; r.destruct(); p.renderToTexture = new r.constructor(p, m.terrain); });
  return m; }
function cerrar(m){ if (!ligero || !m?.style?._loaded || G.has(m)) return; G.set(m, {t:m.getTerrain(), p:m.getPixelRatio()}); m.stop(); if (m.getTerrain()) m.setTerrain(null); for (const s of Object.values(m.style.tileManagers)) s._outOfViewCache?.reset(); const T = m.painter._tileTextures; for (const k in T) { T[k].forEach(t => t.destroy()); delete T[k]; } m.setPixelRatio(.1); m.triggerRepaint(); }
function abrir(m){ const g = m && G.get(m); if (!g) return; G.delete(m); m.setPixelRatio(g.p); if (g.t) m.setTerrain(g.t); }
function vigilar(k, dato){ if (!ligero) return; soltar(k); const marca = () => document.hidden ? pon(k, null) : pon(k, {ms:Date.now(), q:dato()}); marca(); relojes[k] = setInterval(marca, 4000); }
function soltar(k){ clearInterval(relojes[k]); delete relojes[k]; pon(k, null); }
function caida(k){ const v = lee(k); if (!v) return null; pon(k, null); if (!ligero || Date.now() - v.ms > 45e3) return null; const C = [...(lee(k + ".caidas") || []).filter(t => Date.now() - t < 18e5), Date.now()]; pon(k + ".caidas", C); return {q:v.q, n:C.length}; }
// salir de la página a propósito no es una caída
addEventListener("pagehide", () => Object.keys(relojes).forEach(soltar));
document.addEventListener("visibilitychange", () => { if (document.hidden) for (const k in relojes) pon(k, null); });
return {ligero, crear, cerrar, abrir, vigilar, soltar, caida};
})();
