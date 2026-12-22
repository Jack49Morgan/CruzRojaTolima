// 🛩️ Modelo 3D fotográfico de Ibagué (Alcaldía, visor "Ibagué en 3D" de MIVUC; Falcon Precision, 2025) DENTRO de las
// vistas 3D de SAT (MapLibre): 3D Tiles (b3dm, texturas JPEG) dibujados con deck.gl Tile3DLayer en modo intercalado,
// así el modelo comparte la cámara, el relieve y las capas del plan. Abierto con CORS; deck.gl y loaders.gl se cargan
// solo al encenderlo (~2,3 MB, vendor/). Las alturas del modelo son reales (sobre el nivel del mar): con el modelo
// encendido el relieve se pone a 1× para que el suelo de MapLibre coincida con el del modelo.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";
const Modelo3D = (() => {
  const TILESET = "https://3d-ibague-col.falconprecision.co/cesium-new.json";
  const LIBS = ["vendor/deck.gl-9.4.2/dist.min.js", "vendor/loaders.gl-3d-tiles-4.4.3/dist.min.js"];
  const EXT = {w:-75.33, e:-75.02, s:4.27, n:4.54};   // casco urbano + 16 zonas rurales del modelo
  const FUENTE = "Modelo 3D de Ibagué 2025: Alcaldía de Ibagué (MIVUC) · Falcon Precision";
  const cubre = b => b.e > EXT.w && b.w < EXT.e && b.n > EXT.s && b.s < EXT.n;
  let libP = null;
  const script = src => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => ko(new Error("No se pudo cargar " + src.split("/")[1])); document.head.appendChild(s); });
  const libs = () => libP ||= (async () => { for (const s of LIBS) if (!(s.includes("deck.gl") && window.deck?.MapboxOverlay)) await script(s); })().catch(e => { libP = null; throw e; });
  const st = new WeakMap();   // map → {ov, exag, carg}
  // onEstado(texto): avance para la nota de la vista
  async function encender(m, {onEstado} = {}){
    if (st.get(m)) return;
    onEstado?.("Cargando el modelo 3D de la Alcaldía…");
    await libs();
    const D = window.deck, LD = window.loaders; if (!D?.Tile3DLayer || !LD?.Tiles3DLoader) throw new Error("deck.gl no está disponible");
    const s = {exag:m.getTerrain()?.exaggeration ?? null, carg:0, list:0};
    const capa = () => new D.Tile3DLayer({id:"modelo-ibague", data:TILESET, loader:LD.Tiles3DLoader, pickable:false,
      // detalle: el visor de la Alcaldía usa 1 px de error en pantalla; aquí 2 en computador y 4 en celular (menos memoria)
      loadOptions:{tileset:{maximumScreenSpaceError:matchMedia("(pointer: coarse)").matches ? 4 : 2, maximumMemoryUsage:matchMedia("(pointer: coarse)").matches ? 300 : 600, throttleRequests:true}},
      onTileLoad:() => { s.list++; aviso(); }, onTileUnload:() => {}, onTileError:() => {}});
    const aviso = () => onEstado?.(`🛩️ Modelo 3D de Ibagué 2025 (Alcaldía, Falcon Precision): ${s.list} partes cargadas. Acérquese para ver más detalle.`);
    const Ov = D.MapboxOverlay || D.MapLibreOverlay;
    s.ov = new Ov({interleaved:true, layers:[capa()]});
    if (s.exag != null) m.setTerrain({...m.getTerrain(), exaggeration:1});
    m.addControl(s.ov); st.set(m, s); aviso();
  }
  function apagar(m){
    const s = st.get(m); if (!s) return;
    try { m.removeControl(s.ov); s.ov.finalize?.(); } catch (e) {}
    if (s.exag != null && m.getTerrain()) m.setTerrain({...m.getTerrain(), exaggeration:s.exag});
    st.delete(m);
  }
  const activo = m => !!st.get(m);
  // only the layer, for a page that already has its own deck.gl overlay (two interleaved overlays on one map draw black)
  async function capa({onEstado} = {}){
    await libs();
    const D = window.deck, LD = window.loaders; if (!D?.Tile3DLayer || !LD?.Tiles3DLoader) throw new Error("deck.gl no está disponible");
    let n = 0; const aviso = () => onEstado?.(`🛩️ Modelo 3D de Ibagué 2025 (Alcaldía, Falcon Precision): ${n} partes cargadas. Acérquese para ver más detalle.`);
    aviso();
    return new D.Tile3DLayer({id:"modelo-ibague", data:TILESET, loader:LD.Tiles3DLoader, pickable:false,
      loadOptions:{tileset:{maximumScreenSpaceError:matchMedia("(pointer: coarse)").matches ? 4 : 2, maximumMemoryUsage:matchMedia("(pointer: coarse)").matches ? 300 : 600, throttleRequests:true}},
      onTileLoad:() => { n++; aviso(); }, onTileUnload:() => {}, onTileError:() => {}}); }
  return {encender, apagar, activo, capa, cubre, FUENTE, TILESET};
})();
