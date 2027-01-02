/* Mapa web de solo lectura de un simulacro del volcán Cerro Machín (simulacro-machin.html?s=semilla&tam=&viento=).
   La erupción la calcula simulacro-machin.js a partir de la semilla; el 3D es el de mapa-machin-3d.js. No usa cuenta ni base de datos. */
"use strict";
(async () => {
const $ = s => document.querySelector(s), D = "data/machin/", q = new URLSearchParams(location.search);
const leer = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
const tam = ["3", "4", "5"].includes(q.get("tam")) ? q.get("tam") : "azar", v = q.get("viento"), viento = v !== null && v !== "" && +v >= 0 && +v < 360 ? +v : "azar";
if (!/^\d{1,10}$/.test(q.get("s") || "")) { $("#carga").textContent = "Este enlace está incompleto. Solicite de nuevo el enlace."; return; }
const sim = {volcan:"machin", semilla:+q.get("s"), tam, viento};
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/", estrecho = matchMedia("(max-width:900px) and (orientation:portrait),(max-width:560px)");
const map = L.map("map", {minZoom:6, maxZoom:17, zoomSnap:.25}); map.attributionControl.setPrefix("");
const BASES = {sat:() => L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", {attribution:"Imágenes © Esri, Vantor, Earthstar Geographics"}), topo:() => L.tileLayer(ESRI + "World_Topo_Map/MapServer/tile/{z}/{y}/{x}", {attribution:"Mapa © Esri y colaboradores"}), igach:() => MapasIGAC.leaflet("igach"), igacs:() => MapasIGAC.leaflet("igacs")};
CapasTablero.control(map, {clave:"simmachin", sin:["mun", "ver", ...CapasTablero.DE_AHORA], tocar:false});
let base = null, T3 = null, S = null, estado = null, abriendo = false;
const ponerBase = k => { base?.remove(); base = BASES[k]().addTo(map); };
map.setView([4.4866, -75.3863], 9); ponerBase("sat");
try { S = await SimMachin.abrir({map, sim, editar:false, alPintar:e => { estado = e; T3?.simulacro(e); }}); }
catch (e) { console.error(e); $("#carga").textContent = "No se pudo cargar el simulacro. Revise la conexión y vuelva a abrir el enlace."; return; }
map.invalidateSize({animate:false}); map.fitBounds(S.encuadre, {paddingTopLeft:[10, 40], paddingBottomRight:[10, 110], animate:false});

// ---------- 3D ----------
let datos = null; const linea = c => ({col:c, borde:c, op:0});
async function tresD(on){ if (abriendo || on === !!T3) return; const el = $("#map3"), b = $("#b3d");
  if (!on) { T3.cerrar(); T3 = null; el.hidden = true; el.classList.remove("listo"); map.invalidateSize({animate:false}); }
  else { abriendo = true; $("#carga").hidden = false; el.hidden = false;
    try { datos ||= Promise.all([leer(D + "zonas.json"), leer(D + "rios.json"), leer("data/analisis/limites.json"), leer(D + "ghsl.json")]).catch(e => { datos = null; throw e; }); const [Z, RIOS, LIM, POB] = await datos;
      // las zonas del SGC solo como contorno: es el máximo; lo pintado es el simulacro
      const SIM = {4:linea("#fff"), 5:linea("#fff"), 6:linea("#fff"), 3:linea("#ff5a4d"), 2:linea("#ffb13b"), 1:linea("#f2e600")}, capas = {z1:true, z2:true, z3:true, z4:true, z5:true, z6:true, mun:true, rios:true, ver:false, pob:false, circ:false};
      const t = await Machin3D.abrir({el, on:capas, base:$("#base").value, Z, RIOS, LIM, POB, SIM, COLOR_AME:{}, ...Machin3D.datos(RIOS, LIM), ghsl:D + "ghsl.png",
        vista:{caja:[[-75.65, 3.98], [-74.8, 4.6]], giro:-20, incl:estrecho.matches ? 45 : 55}, avance:p => { $("#carga").textContent = `Cargando 3D… ${Math.round(p * 100)} %`; }});
      T3 = t; t.simulacro(estado); if ($("#bsolo").getAttribute("aria-pressed") === "true") await t.aislar(true); el.classList.add("listo"); }
    catch (e) { console.error(e); el.hidden = true; el.innerHTML = ""; $("#carga").textContent = "Este dispositivo no pudo abrir la vista 3D. Se muestra el mapa 2D."; setTimeout(() => { $("#carga").hidden = true; }, 5000); }
    abriendo = false; if (T3) $("#carga").hidden = true; }
  b.setAttribute("aria-pressed", !!T3); $("#bsolo").hidden = !T3; }
$("#b3d").onclick = () => tresD(!T3);
$("#bsolo").onclick = e => { const p = e.currentTarget.getAttribute("aria-pressed") !== "true"; e.currentTarget.setAttribute("aria-pressed", p); T3?.aislar(p); };
$("#base").onchange = e => { ponerBase(e.target.value); T3?.base(e.target.value); };
window.SIMVER = {map, S, get t3(){ return T3; }};   // para pruebas
await tresD(true); S.tocar();
})();
