// Planificación de operativo: guardar planes (Supabase, o este navegador si aún no se corrió supabase/operativos.sql),
// preparar ortomosaicos GeoTIFF en el navegador (reproyectados a la malla del mapa y cortados en mosaicos livianos),
// leer la posición GPS de las fotos (EXIF / XMP de DJI) y el catálogo de símbolos de la planificación.
// Página: operativo.html. Necesita incstore.js (IncStore) para la sesión.
const OP_BUCKET = "operativos";

// ---------- catálogo: qué se puede dibujar ----------
// g: polygon | line | point | circle | rings | free ; c: color ; d: dash ; e: emoji del punto
// Símbolos según el Sistema de Comando de Incidentes (SCI): las instalaciones van como en los formularios y mapas
// del curso SCI (manual SCI: Puesto de Comando = cuadro naranja; demás instalaciones = círculo amarillo con su letra).
// s: "pc" | "sci" (círculo con letra t) | omitido = círculo de color con emoji e
const OP_CATS = [
  {grupo:"Instalaciones SCI", items:[
    {k:"pc",       n:"Puesto de Comando (PC)", g:"point", c:"#ff7f27", s:"pc", t:"PC", desc:"Lugar desde donde se ejerce la función de mando"},
    {k:"acv",      n:"Área de Concentración de Víctimas (ACV)", g:"point", c:"#fff200", s:"sci", t:"ACV", desc:"Donde se reúne a las víctimas para estabilizarlas, clasificarlas y transportarlas"},
    {k:"espera",   n:"Área de Espera (E)", g:"point", c:"#fff200", s:"sci", t:"E", desc:"Donde se concentran los recursos disponibles mientras esperan asignación"},
    {k:"base",     n:"Base (B)", g:"point", c:"#fff200", s:"sci", t:"B", desc:"Donde se coordinan y administran las funciones logísticas"},
    {k:"campamento",n:"Campamento (C)", g:"point", c:"#fff200", s:"sci", t:"C", desc:"Donde el personal descansa, se alimenta y tiene servicios sanitarios"},
    {k:"helibase", n:"Helibase (H)", g:"point", c:"#fff200", s:"sci", t:"H", desc:"Donde se estacionan, abastecen y mantienen los helicópteros"},
    {k:"helipunto",n:"Helipunto (H1, H2…)", g:"point", c:"#fff200", s:"sci", t:"H1", auto:"H", num:true, desc:"Donde los helicópteros aterrizan, despegan, cargan y descargan"},
  ]},
  {grupo:"Perímetros y zonas", items:[
    {k:"perint",   n:"Perímetro interno (zona de impacto)", g:"polygon", c:"#d62828", f:.06, d:"10 6", w:3},
    {k:"perimetro",n:"Perímetro externo (de seguridad)", g:"polygon", c:"#111111", f:0, d:"10 6", w:3},
    {k:"caliente", n:"Zona caliente (peligro)", g:"polygon", c:"#d62828", f:.32, desc:"Solo personal con EPP y autorización"},
    {k:"tibia",    n:"Zona tibia (soporte)", g:"polygon", c:"#f4a300", f:.28},
    {k:"fria",     n:"Zona fría (apoyo)", g:"polygon", c:"#2a9d4b", f:.22},
    {k:"perincendio", n:"Perímetro de incendio", g:"polygon", c:"#d400ff", f:.1, w:4, desc:"Contorno de un incendio (manual o automático a partir de los focos VIIRS en Monitoreo de incendios)"},
    {k:"afectada", n:"Área afectada", g:"polygon", c:"#8d5524", f:.3},
    {k:"sector",   n:"Sector / división de trabajo", g:"polygon", c:"#1f6fb2", f:.12, d:"6 4", auto:"Sector "},
    {k:"anillos",  n:"Anillos de seguridad", g:"rings", c:"#d62828", desc:"Toque el centro: se crean las zonas caliente, tibia y fría a la vez"},
    {k:"resaltar", n:"Resaltar a mano alzada", g:"free", c:"#ffd60a", w:16, o:.55},
  ]},
  {grupo:"Rutas", items:[
    {k:"acceso",   n:"Ruta de ingreso", g:"line", c:"#2a9d4b", w:5, arrow:true},
    {k:"salida",   n:"Ruta de egreso", g:"line", c:"#1f6fb2", w:5, arrow:true},
    {k:"evacuacion",n:"Ruta de evacuación", g:"line", c:"#d62828", w:5, arrow:true, d:"12 6"},
    {k:"cordon",   n:"Línea de cordón / aislamiento", g:"line", c:"#111111", w:3, d:"4 6"},
  ]},
  {grupo:"Otros puntos", items:[
    {k:"encuentro",n:"Punto de reunión / encuentro", g:"point", c:"#2a9d4b", e:"🧍"},
    {k:"ambulancia",n:"Ambulancias", g:"point", c:"#c8102e", e:"🚑"},
    {k:"albergue", n:"Refugio / alojamiento temporal", g:"point", c:"#e4002b", s:"tent", desc:"Carpa o refugio para personas evacuadas"},
    {k:"peligro",  n:"Peligro puntual", g:"point", c:"#f4a300", e:"⚠️"},
    {k:"hallazgo", n:"Víctima / hallazgo", g:"point", c:"#d62828", e:"🔎"},
    {k:"lesionado",n:"Persona lesionada", g:"point", c:"#f77f00", e:"🤕"},
    {k:"cierre",   n:"Cierre vial", g:"point", c:"#d62828", e:"⛔"},
    {k:"agua",     n:"Agua / hidrante", g:"point", c:"#1f6fb2", e:"💧"},
    {k:"texto",    n:"Texto en el mapa", g:"point", c:"#111111", e:"🏷️", label:true},
  ]},
  {grupo:"Recursos · Cruz Roja", items:[
    {k:"cr_amb",  n:"Ambulancia · Cruz Roja", g:"point", c:"#c8102e", s:"rec", inst:"cr", v:"ambulancia", rn:"Ambulancia"},
    {k:"cr_veh",  n:"Camioneta · Cruz Roja", g:"point", c:"#c8102e", s:"rec", inst:"cr", v:"camioneta", rn:"Camioneta"},
    {k:"cr_pick", n:"Pickup · Cruz Roja", g:"point", c:"#c8102e", s:"rec", inst:"cr", v:"pickup", rn:"Pickup"},
    {k:"cr_cam",  n:"Camión · Cruz Roja", g:"point", c:"#c8102e", s:"rec", inst:"cr", v:"camion", rn:"Camión"},
    {k:"cr_per",  n:"Voluntarios · Cruz Roja", g:"point", c:"#c8102e", s:"rec", inst:"cr", e:"⛑️", ico:"vol", rn:"Equipo de voluntarios"},
  ]},
  {grupo:"Recursos · Defensa Civil", items:[
    {k:"dc_veh",  n:"Vehículo · Defensa Civil", g:"point", c:"#f47b20", s:"rec", inst:"dc", e:"🚙", rn:"Vehículo"},
    {k:"dc_per",  n:"Voluntarios · Defensa Civil", g:"point", c:"#f47b20", s:"rec", inst:"dc", e:"🦺", rn:"Equipo de voluntarios"},
  ]},
  {grupo:"Recursos · Bomberos", items:[
    {k:"bom_maq", n:"Máquina de bomberos", g:"point", c:"#b71c1c", s:"rec", inst:"bom", e:"🚒", rn:"Máquina de bomberos"},
    {k:"bom_per", n:"Bomberos (personal)", g:"point", c:"#b71c1c", s:"rec", inst:"bom", e:"🧑‍🚒", rn:"Equipo de bomberos"},
    {k:"bom_veh", n:"Vehículo de rescate · Bomberos", g:"point", c:"#b71c1c", s:"rec", inst:"bom", e:"🚑", rn:"Vehículo de rescate"},
  ]},
  {grupo:"Medición", items:[
    {k:"volumen",  n:"Volumen (corte y relleno)", g:"polygon", c:"#7b2cbf", f:.06, d:"5 4", w:2.5, desc:"Dibuje el contorno sobre un modelo de elevación (DSM/DTM) para medir el volumen de escombro, derrumbe o hundimiento"},
  ]},
];
// instituciones de los recursos: color del borde y sello en la esquina del símbolo
const OP_INST = {cr:{n:"Cruz Roja", c:"#c8102e"}, dc:{n:"Defensa Civil", c:"#f47b20"}, bom:{n:"Bomberos", c:"#b71c1c"}};
// vehículos de la Cruz Roja Tolima: los mismos dibujos de los móviles en el mapa en vivo (ubicaciones.js), viewBox 0 0 48 30
const OP_VEH = {
  camioneta:`<path d="M3 9.5Q3 6 6.5 6H30.5L35.5 12.2H42.5Q45.5 12.6 45.5 16V21.5Q45.5 23 44 23H4.5Q3 23 3 21.5Z" fill="#fff" stroke="#0b2a5b" stroke-width="1.4" stroke-linejoin="round"/> <path d="M5.6 8.2H11.4V12.6H5.6ZM13.2 8.2H20.6V12.6H13.2ZM22.4 8.2H29.6L33.4 12.6H22.4Z" fill="#5b7fa6"/> <path d="M33.2 12.4V8.6Q33.2 7.4 34.4 7.4" fill="none" stroke="#0b2a5b" stroke-width="1.3" stroke-linecap="round"/> <rect x="43" y="19.2" width="3.4" height="2.4" rx=".6" fill="#8a97a8"/><rect x="43.4" y="14" width="2" height="2" rx=".5" fill="#f2b13a"/> <path d="M18.4 15.2H21V12.6H23.6V15.2H26.2V17.8H23.6V20.4H21V17.8H18.4Z" fill="#c8102e"/> <circle cx="11.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="11.5" cy="23" r="1.9" fill="#c9cfd8"/> <circle cx="36.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="36.5" cy="23" r="1.9" fill="#c9cfd8"/>`,
  pickup:`<path d="M3 12.6H15.6V8.2Q15.6 6 17.8 6H31L36.2 12.6H42.5Q45.5 13 45.5 16V21.5Q45.5 23 44 23H4.5Q3 23 3 21.5Z" fill="#fff" stroke="#0b2a5b" stroke-width="1.4" stroke-linejoin="round"/> <path d="M17.6 7.8H24.6V12.4H17.6ZM26.2 7.8H30.4L34 12.4H26.2Z" fill="#5b7fa6"/> <path d="M4 14.6H14.8" stroke="#0b2a5b" stroke-width="1.1" stroke-linecap="round"/> <path d="M15.6 12.6V21M25.4 12.6V20.6" stroke="#0b2a5b" stroke-width="1" stroke-linecap="round"/> <rect x="43" y="19.2" width="3.4" height="2.4" rx=".6" fill="#8a97a8"/><rect x="43.4" y="14.4" width="2" height="2" rx=".5" fill="#f2b13a"/> <path d="M16.8 16H19.3V13.5H21.9V16H24.4V18.6H21.9V21.1H19.3V18.6H16.8Z" fill="#c8102e"/> <circle cx="11.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="11.5" cy="23" r="1.9" fill="#c9cfd8"/> <circle cx="37.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="37.5" cy="23" r="1.9" fill="#c9cfd8"/>`,
  ambulancia:`<rect x="25.5" y=".6" width="6.4" height="2.6" rx="1" fill="#c8102e" stroke="#0b2a5b" stroke-width=".8"/><rect x="27.2" y="1.2" width="1.4" height="1.4" rx=".4" fill="#ffb3bd"/> <path d="M3 5.2Q3 3 5.2 3H31.4Q33 3 33.8 4.6L38.8 12.4H42.5Q45.5 12.8 45.5 16V21.5Q45.5 23 44 23H4.5Q3 23 3 21.5Z" fill="#fff" stroke="#0b2a5b" stroke-width="1.4" stroke-linejoin="round"/> <path d="M33.6 6.8L37.2 12.4H33.6Z" fill="#5b7fa6"/> <path d="M3.7 16.4H44.8V18.2H3.7Z" fill="#c8102e"/> <path d="M12.6 8H16V4.6H19.4V8H22.8V11.4H19.4V14.8H16V11.4H12.6Z" fill="#c8102e"/> <path d="M32.6 5V20.6" stroke="#0b2a5b" stroke-width="1" stroke-linecap="round"/> <rect x="43" y="19.4" width="3.4" height="2.2" rx=".6" fill="#8a97a8"/><rect x="43.4" y="13.8" width="2" height="2" rx=".5" fill="#f2b13a"/> <circle cx="11.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="11.5" cy="23" r="1.9" fill="#c9cfd8"/> <circle cx="37.5" cy="23" r="4.6" fill="#1d2430"/><circle cx="37.5" cy="23" r="1.9" fill="#c9cfd8"/>`,
  camion:`<rect x="2.5" y="3" width="29" height="18.6" rx="1.4" fill="#fff" stroke="#0b2a5b" stroke-width="1.4"/> <path d="M31.6 8.4H38.6L43.2 14.2H44.4Q45.8 14.6 45.8 16.2V21.4Q45.8 22.8 44.4 22.8H31.6Z" fill="#fff" stroke="#0b2a5b" stroke-width="1.4" stroke-linejoin="round"/> <path d="M33.6 10.2H38L41.4 14.2H33.6Z" fill="#5b7fa6"/> <path d="M12.6 8.6H16V5.2H19.4V8.6H22.8V12H19.4V15.4H16V12H12.6Z" fill="#c8102e"/> <path d="M2.6 17H31.4" stroke="#c8102e" stroke-width="1.6"/> <rect x="43.2" y="19.4" width="3" height="2.2" rx=".6" fill="#8a97a8"/><rect x="43.6" y="15.6" width="1.8" height="1.8" rx=".5" fill="#f2b13a"/> <circle cx="9" cy="23.4" r="4.4" fill="#1d2430"/><circle cx="9" cy="23.4" r="1.8" fill="#c9cfd8"/> <circle cx="17.4" cy="23.4" r="4.4" fill="#1d2430"/><circle cx="17.4" cy="23.4" r="1.8" fill="#c9cfd8"/> <circle cx="38.4" cy="23.4" r="4.4" fill="#1d2430"/><circle cx="38.4" cy="23.4" r="1.8" fill="#c9cfd8"/>`,
};
// a point symbol as SVG (the map, the legend and the GeoPDF all draw the same picture). txt: the helipunto number
function opSymbol(cat, size = 30, txt){
  const S = size, t = txt || cat.t || "", fs = t.length > 2 ? 9.6 : t.length > 1 ? 12.5 : 15.5;
  const T = (y, f, col = "#000") => `<text x="15" y="${y}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="${f}" fill="${col}">${t}</text>`;
  let body;
  // colores y formas tomados del manual SCI: PC = rectángulo naranja #FF7F27 con borde negro grueso;
  // E, B, C, H, H1, ACV = círculo amarillo #FFF200 con borde negro delgado y letra negra
  if (cat.s === "pc") body = `<rect x="1.8" y="6.3" width="26.4" height="17.4" fill="#ff7f27" stroke="#000" stroke-width="1.9"/>${T(19, 10.5)}`;
  else if (cat.s === "sci") body = `<circle cx="15" cy="15" r="13.6" fill="#fff200" stroke="#000" stroke-width="1.1"/>${T(15 + fs * .36, fs)}`;
  else if (cat.s === "tent") body = `<circle cx="15" cy="15" r="13.6" fill="#fff" stroke="#333" stroke-width="1.1"/>
    <path d="M15 5.4 L24.4 22.4 H5.6 Z" fill="#f4efe4" stroke="#333" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M15 18.4 L12.9 22.4 H17.1 Z" fill="#333"/>
    <path d="M13.7 10.4h2.6v2.5h2.5v2.6h-2.5v2.5h-2.6v-2.5h-2.5v-2.6h2.5z" fill="#e4002b"/>`;
  else if (cat.s === "rec") { const I = OP_INST[cat.inst] || {c:cat.c};
    const sello = cat.inst === "cr" ? `<circle cx="24.2" cy="24.2" r="5.4" fill="#fff" stroke="#c8102e" stroke-width="1"/><path d="M23.1 21.1h2.2v2h2v2.2h-2v2h-2.2v-2h-2v-2.2h2z" fill="#c8102e"/>`
      : cat.inst === "dc" ? `<circle cx="24.2" cy="24.2" r="5.4" fill="#f47b20" stroke="#fff" stroke-width=".8"/><path d="M24.2 20.6 L27.5 26.4 H20.9 Z" fill="#1d4f9c"/>`
      : `<circle cx="24.2" cy="24.2" r="5.4" fill="#b71c1c" stroke="#fff" stroke-width=".8"/><text x="24.2" y="26.9" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="7.4" fill="#fff">B</text>`;
    body = cat.v ? `<svg x="0" y="5.6" width="30" height="18.75" viewBox="0 0 48 30">${OP_VEH[cat.v]}</svg>`
      : `<rect x="1.6" y="1.6" width="26.8" height="26.8" rx="6" fill="#fff" stroke="${I.c}" stroke-width="2.8"/>${cat.ico === "vol" && typeof volSvg === "function" ? volSvg(3.4, 3, 21) : `<text x="13.6" y="19.6" text-anchor="middle" font-size="15.5">${cat.e}</text>`}${sello}`; }
  else body = `<circle cx="15" cy="15" r="13" fill="${cat.c}" stroke="#fff" stroke-width="2"/><text x="15" y="20.2" text-anchor="middle" font-size="14">${cat.e || ""}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 30 30">${body}</svg>`;
}
// aportes de campo (desde el enlace compartido): fotos, persona fallecida, daño de edificación y ubicación del equipo
const OP_CAMPO = {
  fallecido:   {n:"Persona fallecida", c:"#111111"},
  lesionado:   {n:"Persona(s) lesionada(s)", c:"#f77f00"},
  dano_parcial:{n:"Daño parcial de edificación", c:"#f4a300"},
  dano_total:  {n:"Daño total de edificación", c:"#d62828"},
  foto:        {n:"Foto de campo", c:"#0e7c86"},
  waypoint:    {n:"Waypoint (dónde estaba a esa hora)", c:"#7b2cbf"},
  ubicacion:   {n:"Ubicación de integrante", c:"#1a73e8"},
};
// waypoint: color y emoji a escoger (opciones limitadas); se guarda en el aporte como "color|emoji"
const OP_WP = {colores:["#7b2cbf", "#d62828", "#f77f00", "#f4c300", "#2a9d4b", "#1f6fb2", "#111111"],
  emojis:["", "🚩", "🔎", "⚠️", "🏁", "🏠", "🚑", "💧", "🧍"]};
function wpEstilo(est){
  const [c, e] = String(est || "").split("|");
  return {c:OP_WP.colores.includes(c) ? c : OP_WP.colores[0], e:OP_WP.emojis.includes(e) ? e : ""};
}
// 📡 Seguir en campo: institución de quien comparte su ubicación; va como emoji al inicio de su nombre (sin emoji = Cruz Roja)
const OP_SEGUIR = [{k:"cr", n:"Cruz Roja", e:"⛑️", c:"#1a73e8"}, {k:"bom", n:"Bomberos", e:"🧑‍🚒", c:"#b71c1c"},
  {k:"dc", n:"Defensa Civil", e:"🦺", c:"#f47b20"}, {k:"otro", n:"Otro", e:"🧑", c:"#5c6b73"}];
const seguirInst = nombre => OP_SEGUIR.slice(1).find(i => String(nombre || "").startsWith(i.e)) || OP_SEGUIR[0];
function campoSymbol(tipo, size = 30, nombre, estilo){
  const si = tipo === "ubicacion" ? seguirInst(nombre) : null;
  if (si && si.k !== "cr") return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13.6" fill="#fff" stroke="${si.c}" stroke-width="2.4"/><text x="15" y="20.2" text-anchor="middle" font-size="15">${si.e}</text></svg>`;
  const house = (fill, extra) => `<path d="M15 4.5 L26 13.5 H23 V25.5 H7 V13.5 H4 Z" fill="${fill}" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/>${extra}`;
  const b = tipo === "fallecido" ? `<circle cx="15" cy="15" r="13.4" fill="#111" stroke="#fff" stroke-width="1.6"/><path d="M13.4 6.5h3.2v5h5v3.2h-5v9.8h-3.2v-9.8h-5v-3.2h5z" fill="#fff"/>`
    : tipo === "dano_parcial" ? house("#f4a300", `<path d="M15.5 13 L13 17 L16 19 L13.5 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/>`)
    : tipo === "dano_total" ? house("#d62828", `<path d="M10.5 14.5 L19.5 23.5 M19.5 14.5 L10.5 23.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`)
    : tipo === "foto" ? `<circle cx="15" cy="15" r="13" fill="#0e7c86" stroke="#fff" stroke-width="2"/><rect x="7.5" y="10.5" width="15" height="10.5" rx="2" fill="#fff"/><rect x="11.5" y="8.5" width="7" height="3" rx="1" fill="#fff"/><circle cx="15" cy="15.8" r="3.2" fill="#0e7c86"/><circle cx="15" cy="15.8" r="1.6" fill="#fff"/>`
    : tipo === "lesionado" ? `<circle cx="15" cy="15" r="13.4" fill="#f77f00" stroke="#fff" stroke-width="1.6"/><text x="15" y="20.4" text-anchor="middle" font-size="15">🤕</text>`
    : tipo === "waypoint" ? (() => { const w = wpEstilo(estilo);
      return `<path d="M9 27 V4.5" stroke="#000" stroke-width="2" stroke-linecap="round"/><path d="M9.6 4.6 H24.5 L21 9.2 L24.5 13.8 H9.6 Z" fill="${w.c}" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/><circle cx="9" cy="27" r="2.2" fill="${w.c}" stroke="#fff" stroke-width="1"/>`
        + (w.e ? `<circle cx="22" cy="21" r="7" fill="#fff" stroke="${w.c}" stroke-width="1.6"/><text x="22" y="24.6" text-anchor="middle" font-size="9.5">${w.e}</text>` : ""); })()
    : tipo === "ubicacion" && typeof volSvg === "function"   // ubicación en vivo de un integrante: el icono de voluntario Cruz Roja
      ? `<circle cx="15" cy="15" r="13.6" fill="#fff" stroke="#1a73e8" stroke-width="2.4"/>${volSvg(4.6, 4, 21, nombre)}`
    : `<circle cx="15" cy="15" r="9" fill="#1a73e8" stroke="#fff" stroke-width="3"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 30 30">${b}</svg>`;
}
// resaltador: color, grosor, transparencia y trazo propios de cada trazo (e.st); el resto usa los de su tipo
const OP_RES = {colores:["#ffd60a", "#ff7f27", "#d62828", "#e83e8c", "#9b5de5", "#1f6fb2", "#2a9d4b", "#ffffff", "#111111"],
  trazos:[["solid", "Continuo"], ["dash", "Guiones"], ["dot", "Puntos"]]};
function opStyle(e){
  const c = OP_CAT[e.cat] || {}, s = e.st || {}, w = s.w || c.w || 4;
  const d = !s.ds ? c.d : s.ds === "dash" ? `${w * 1.2} ${w * 2}` : s.ds === "dot" ? `0.1 ${w * 1.8}` : null;
  return {c:s.c || c.c, w, o:s.o ?? c.o ?? .95, d, f:c.f};
}
const OP_CAT = Object.fromEntries(OP_CATS.flatMap(g => g.items).map(i => [i.k, i]));
const OP_RINGS = [[50, "caliente"], [150, "tibia"], [300, "fria"]];   // metros por defecto

const OpUtil = (() => {
  const R = 6378137, rad = Math.PI / 180;
  // ---------- medidas ----------
  const dist = (a, b) => { const p1 = a[0] * rad, p2 = b[0] * rad, dp = p2 - p1, dl = (b[1] - a[1]) * rad;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const length = pts => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0);
  const area = pts => { if (pts.length < 3) return 0; const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length * rad;
    let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length];
      s += (a[1] * rad * Math.cos(lat0) * R) * (b[0] * rad * R) - (b[1] * rad * Math.cos(lat0) * R) * (a[0] * rad * R); }
    return Math.abs(s / 2); };
  const fmtM = m => m >= 1000 ? (m / 1000).toFixed(2).replace(".", ",") + " km" : Math.round(m) + " m";
  const fmtA = a => a >= 1e6 ? (a / 1e6).toFixed(2).replace(".", ",") + " km²" : a >= 1e4 ? (a / 1e4).toFixed(2).replace(".", ",") + " ha (" + Math.round(a).toLocaleString("es-CO") + " m²)" : Math.round(a).toLocaleString("es-CO") + " m²";
  const fmtMB = b => (b / 1048576).toFixed(b > 1e7 ? 0 : 1).replace(".", ",") + " MB";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // simplify a freehand stroke (Douglas-Peucker on screen-ish units)
  const simplify = (pts, tol) => { if (pts.length < 3) return pts;
    const sq = (p, a, b) => { let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
      if (dx || dy) { const t = Math.max(0, Math.min(1, ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy))); x += dx * t; y += dy * t; }
      return (p[0] - x) ** 2 + (p[1] - y) ** 2; };
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) { const [f, l] = st.pop(); let m = 0, idx = 0;
      for (let i = f + 1; i < l; i++) { const d = sq(pts[i], pts[f], pts[l]); if (d > m) { m = d; idx = i; } }
      if (m > tol * tol) { keep[idx] = 1; st.push([f, idx], [idx, l]); } }
    return pts.filter((_, i) => keep[i]); };

  // ---------- EXIF / XMP de las fotos (DJI, celulares) ----------
  // -> {lat, lon, alt, dir, fecha} (lo que traiga) o {}
  const exif = async file => {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer(), u8 = new Uint8Array(buf), dv = new DataView(buf), out = {};
    if (dv.getUint16(0) !== 0xFFD8) return out;
    let p = 2;
    while (p + 4 < u8.length) {
      if (u8[p] !== 0xFF) break;
      const mk = u8[p + 1], len = dv.getUint16(p + 2);
      if (mk === 0xE1 && dv.getUint32(p + 4) === 0x45786966) {   // "Exif"
        try { Object.assign(out, tiffTags(dv, p + 10)); } catch {}
      }
      if (mk === 0xDA) break;
      p += 2 + len;
    }
    // DJI escribe en XMP hacia dónde miraba la cámara y la altura sobre el despegue
    const txt = new TextDecoder("latin1").decode(u8);
    const x = k => { const m = txt.match(new RegExp(k + `\\s*=\\s*"([+-]?[\\d.]+)"`)) || txt.match(new RegExp(`<${k}>([+-]?[\\d.]+)<`)); return m ? +m[1] : null; };
    const yaw = x("drone-dji:GimbalYawDegree") ?? x("drone-dji:FlightYawDegree");
    if (out.dir == null && yaw != null) out.dir = (yaw + 360) % 360;
    const rel = x("drone-dji:RelativeAltitude"); if (rel != null) out.rel = rel;
    const pitch = x("drone-dji:GimbalPitchDegree"); if (pitch != null) out.pitch = pitch;
    if (out.lat == null) { const la = x("drone-dji:GpsLatitude") ?? x("drone-dji:GPSLatitude"), lo = x("drone-dji:GpsLongitude") ?? x("drone-dji:GPSLongitude") ?? x("drone-dji:GpsLongtitude");
      if (la && lo) { out.lat = la; out.lon = lo; } }
    return out;
  };
  function tiffTags(dv, t0){
    const le = dv.getUint16(t0) === 0x4949, u16 = o => dv.getUint16(t0 + o, le), u32 = o => dv.getUint32(t0 + o, le);
    const rat = o => u32(o) / (u32(o + 4) || 1);
    const ifd = o => { const n = u16(o), tags = {};
      for (let i = 0; i < n; i++) { const e = o + 2 + i * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), vo = cnt * ({1:1, 2:1, 3:2, 4:4, 5:8, 7:1, 10:8}[type] || 1) > 4 ? u32(e + 8) : e + 8;
        tags[tag] = {type, cnt, vo}; }
      return tags; };
    const str = t => { let s = ""; for (let i = 0; i < t.cnt - 1; i++) s += String.fromCharCode(dv.getUint8(t0 + t.vo + i)); return s; };
    const out = {}, i0 = ifd(u32(4));
    if (i0[0x8769]) { const ex = ifd(u32(i0[0x8769].vo)); const d = ex[0x9003] || ex[0x9004];
      if (d) { const m = str(d).match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/); if (m) out.fecha = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`; } }
    if (i0[0x8825]) { const g = ifd(u32(i0[0x8825].vo)), dms = t => rat(t.vo) + rat(t.vo + 8) / 60 + rat(t.vo + 16) / 3600;
      if (g[2] && g[4]) { out.lat = dms(g[2]) * (String.fromCharCode(dv.getUint8(t0 + g[1].vo)) === "S" ? -1 : 1);
        out.lon = dms(g[4]) * (String.fromCharCode(dv.getUint8(t0 + g[3].vo)) === "W" ? -1 : 1);
        if (!isFinite(out.lat) || !isFinite(out.lon) || (!out.lat && !out.lon)) { delete out.lat; delete out.lon; } }
      if (g[6]) out.alt = rat(g[6].vo) * (g[5] && dv.getUint8(t0 + g[5].vo) === 1 ? -1 : 1);
      if (g[17]) out.dir = rat(g[17].vo); }
    return out;
  }
  // a photo, smaller: JPEG at most `max` px (the browser applies the EXIF rotation)
  const shrink = async (file, max = 1600, q = .82) => {
    const bmp = await createImageBitmap(file, {imageOrientation:"from-image"}).catch(() => null);
    if (!bmp) throw new Error("No se pudo leer la imagen (use JPG o PNG).");
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d").drawImage(bmp, 0, 0, w, h); bmp.close?.();
    const b = await new Promise(r => cv.toBlob(r, "image/jpeg", q)); cv.width = cv.height = 0; return {blob:b, w, h};
  };

  // ---------- ortomosaicos GeoTIFF ----------
  // Proyecciones habituales en Colombia (ODM / WebODM / DJI Terra / Pix4D / IGAC)
  const DEFS = {
    4326:"+proj=longlat +datum=WGS84 +no_defs", 4686:"+proj=longlat +ellps=GRS80 +towgs84=0,0,0 +no_defs",
    3857:"+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs",
    9377:"+proj=tmerc +lat_0=4 +lon_0=-73 +k=0.9992 +x_0=5000000 +y_0=2000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
    3114:"+proj=tmerc +lat_0=4.596200416666666 +lon_0=-80.07750791666666 +k=1 +x_0=1000000 +y_0=1000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
    3115:"+proj=tmerc +lat_0=4.596200416666666 +lon_0=-77.07750791666666 +k=1 +x_0=1000000 +y_0=1000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
    3116:"+proj=tmerc +lat_0=4.596200416666666 +lon_0=-74.07750791666666 +k=1 +x_0=1000000 +y_0=1000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
    3117:"+proj=tmerc +lat_0=4.596200416666666 +lon_0=-71.07750791666666 +k=1 +x_0=1000000 +y_0=1000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
    3118:"+proj=tmerc +lat_0=4.596200416666666 +lon_0=-68.07750791666666 +k=1 +x_0=1000000 +y_0=1000000 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs",
  };
  const projDef = epsg => {
    if (DEFS[epsg]) return DEFS[epsg];
    if (epsg > 32600 && epsg <= 32660) return `+proj=utm +zone=${epsg - 32600} +datum=WGS84 +units=m +no_defs`;
    if (epsg > 32700 && epsg <= 32760) return `+proj=utm +zone=${epsg - 32700} +south +datum=WGS84 +units=m +no_defs`;
    return null;
  };
  const NOMBRE_EPSG = e => ({4326:"WGS84 (grados)", 4686:"MAGNA-SIRGAS (grados)", 3857:"Web Mercator", 9377:"MAGNA-SIRGAS Origen Nacional (CTM12)", 3116:"MAGNA Colombia Bogotá"}[e]
    || (e > 32600 && e < 32661 ? `UTM ${e - 32600} N (WGS84)` : e > 32700 && e < 32761 ? `UTM ${e - 32700} S (WGS84)` : `EPSG:${e}`));
  const mercX = lon => lon * rad * R, mercY = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * rad / 2));
  const lonOf = x => x / R / rad, latOf = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / rad;

  // Looks at a GeoTIFF without reading the picture: size, projection, where it is.
  const tiffInfo = async file => {
    if (!window.GeoTIFF) throw new Error("No se pudo cargar el lector de GeoTIFF.");
    const tiff = await GeoTIFF.fromBlob(file), img = await tiff.getImage();
    const gk = img.getGeoKeys() || {};
    let epsg = gk.ProjectedCSTypeGeoKey || gk.GeographicTypeGeoKey;
    if (epsg === 32767 || !epsg) epsg = null;
    let def = epsg && projDef(epsg), custom = null;
    // projection written out by hand (no EPSG number), as ArcGIS saves MAGNA-SIRGAS Origen Nacional: Transverse Mercator only
    if (!def && gk.ProjCoordTransGeoKey === 1 && gk.ProjNatOriginLongGeoKey != null) {
      const g = gk.GeographicTypeGeoKey, ell = g === 4326 ? "+datum=WGS84" : g === 4686 || /MAGNA|GRS.?80/i.test(gk.GeogCitationGeoKey || "") ? "+ellps=GRS80 +towgs84=0,0,0"
        : gk.GeogSemiMajorAxisGeoKey ? `+a=${gk.GeogSemiMajorAxisGeoKey} +rf=${gk.GeogInvFlatteningGeoKey || 298.257222101}` : "+ellps=GRS80 +towgs84=0,0,0";
      def = `+proj=tmerc +lat_0=${gk.ProjNatOriginLatGeoKey || 0} +lon_0=${gk.ProjNatOriginLongGeoKey} +k=${gk.ProjScaleAtNatOriginGeoKey || 1} +x_0=${gk.ProjFalseEastingGeoKey || 0} +y_0=${gk.ProjFalseNorthingGeoKey || 0} ${ell} +units=m +no_defs`;
      custom = (gk.GTCitationGeoKey || "Transversa de Mercator").replace(/_/g, " ").replace(/\bCMT12\b/, "CTM12");
    }
    if (!def) throw new Error(epsg ? `La proyección EPSG:${epsg} no está en la lista. Exporte el ortomosaico en UTM, WGS84 o MAGNA-SIRGAS.`
      : "El archivo no indica su proyección (falta la georreferencia). Exporte el GeoTIFF desde ODM/DJI Terra con su sistema de coordenadas.");
    const fd = img.getFileDirectory();
    if (fd.ModelTransformation && (fd.ModelTransformation[1] || fd.ModelTransformation[4]))
      throw new Error("Este GeoTIFF está rotado; expórtelo con el norte hacia arriba (sin rotación).");
    const W = img.getWidth(), H = img.getHeight(), [x0, y0, x1, y1] = img.getBoundingBox(), [rx] = img.getResolution();
    const P = proj4(def, "EPSG:4326");
    // edges sampled so the box in lat/lon holds the whole picture even when the projection curves it
    let s = 90, n = -90, w = 180, e = -180;
    for (let i = 0; i <= 20; i++) { const t = i / 20;
      for (const [x, y] of [[x0 + (x1 - x0) * t, y0], [x0 + (x1 - x0) * t, y1], [x0, y0 + (y1 - y0) * t], [x1, y0 + (y1 - y0) * t]]) {
        const [lo, la] = P.forward([x, y]); s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); } }
    const lat = (s + n) / 2, gsd = def.includes("longlat") ? Math.abs(rx) * 111320 * Math.cos(lat * rad) : Math.abs(rx);
    const count = await tiff.getImageCount(), ovs = [];
    for (let i = 0; i < count; i++) { const im = i ? await tiff.getImage(i) : img;
      const sub = im.getFileDirectory().NewSubfileType || 0; if (i && (sub & 4)) continue;   // máscaras
      ovs.push({im, w:im.getWidth(), h:im.getHeight()}); }
    ovs.sort((a, b) => b.w - a.w);
    return {tiff, img, ovs, W, H, epsg, def, gsd, bbox:[x0, y0, x1, y1], ll:[s, w, n, e], bands:img.getSamplesPerPixel(),
      bits:fd.BitsPerSample?.[0] || 8, photometric:fd.PhotometricInterpretation, nodata:img.getGDALNoData(),
      alpha:!!fd.ExtraSamples?.length || (img.getSamplesPerPixel() === 4 && fd.PhotometricInterpretation === 2), proj:custom || nombre(epsg)};
    function nombre(e){ return NOMBRE_EPSG(e); }
  };

  // Warps the GeoTIFF into the map's grid (Web Mercator) at about `maxPx` pixels on its long side and returns
  // tiles of at most 1024 px as images: [{blob, bounds:[[s,w],[n,e]]}]. Reads the file piece by piece (and from its
  // overviews when it has them), so big orthomosaics fit in a phone's memory.
  const TILE = 1024;
  const canWebp = (() => { let r; return () => r ??= (() => { const c = document.createElement("canvas"); c.width = c.height = 1;
    return c.toDataURL("image/webp").startsWith("data:image/webp"); })(); })();
  const prepareOrtho = async (info, {maxPx = 4096, quality = .82, onStep} = {}) => {
    const [s, w, n, e] = info.ll, lat = (s + n) / 2;
    const X0 = mercX(w), X1 = mercX(e), Y0 = mercY(s), Y1 = mercY(n);
    // map metres per pixel at the native ground resolution, then lowered to maxPx
    let mpp = info.gsd / Math.cos(lat * rad);
    const big = Math.max(X1 - X0, Y1 - Y0) / mpp;
    if (big > maxPx) mpp *= big / maxPx;
    const OW = Math.max(1, Math.round((X1 - X0) / mpp)), OH = Math.max(1, Math.round((Y1 - Y0) / mpp));
    const toSrc = proj4("EPSG:3857", info.def);
    const [bx0, by0, bx1, by1] = info.bbox, sx = (bx1 - bx0) / info.W, sy = (by1 - by0) / info.H;
    // map metres -> full-resolution source pixel
    const srcPx = (X, Y) => { const [x, y] = toSrc.forward([X, Y]); return [(x - bx0) / sx, (by1 - y) / sy]; };
    const stretch = info.bits !== 8 ? await bandStretch(info) : null;
    const tiles = [], nx = Math.ceil(OW / TILE), ny = Math.ceil(OH / TILE), webp = canWebp();
    let done = 0;
    for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
      onStep?.(`Preparando el ortomosaico: parte ${++done} de ${nx * ny}…`, done / (nx * ny));
      const ox = tx * TILE, oy = ty * TILE, tw = Math.min(TILE, OW - ox), th = Math.min(TILE, OH - oy);
      const rgba = new Uint8ClampedArray(tw * th * 4);
      // sub-blocks keep each read under ~2500 × 2500 source pixels
      const ratio = mpp / (info.gsd / Math.cos(lat * rad));   // source px per output px (≥ 1 unless upsampling)
      const blk = Math.max(64, Math.min(tw, th, Math.floor(2500 / Math.max(1, ratio))));
      for (let by = 0; by < th; by += blk) for (let bxx = 0; bxx < tw; bxx += blk) {
        const bw = Math.min(blk, tw - bxx), bh = Math.min(blk, th - by);
        await warpBlock(info, rgba, tw, ox + bxx, oy + by, bxx, by, bw, bh, X0, Y1, mpp, srcPx, ratio, stretch);
        await new Promise(r => setTimeout(r));
      }
      let opaque = true, any = false;
      for (let i = 3; i < rgba.length; i += 4) { if (rgba[i] < 255) opaque = false; if (rgba[i]) any = true; }
      if (!any) continue;   // nothing of the picture here
      const cv = document.createElement("canvas"); cv.width = tw; cv.height = th;
      cv.getContext("2d").putImageData(new ImageData(rgba, tw, th), 0, 0);
      const type = webp ? "image/webp" : opaque ? "image/jpeg" : "image/png";
      const blob = await new Promise(r => cv.toBlob(r, type, quality)); cv.width = cv.height = 0;
      const bw_ = lonOf(X0 + ox * mpp), be = lonOf(X0 + (ox + tw) * mpp), bn = latOf(Y1 - oy * mpp), bs = latOf(Y1 - (oy + th) * mpp);
      tiles.push({blob, bounds:[[bs, bw_], [bn, be]], w:tw, h:th});
    }
    return {tiles, bounds:[[s, w], [n, e]], ancho:OW, alto:OH, gsd:mpp * Math.cos(lat * rad)};
  };
  async function warpBlock(info, out, outW, ox, oy, lx, ly, bw, bh, X0, Y1, mpp, srcPx, ratio, stretch){
    // control grid of source pixel positions (bilinear in between: projections are smooth at this scale)
    const G = 8, grid = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) grid.push(srcPx(X0 + (ox + bw * i / G) * mpp, Y1 - (oy + bh * j / G) * mpp));
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    for (const [x, y] of grid) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mny = Math.min(mny, y); mxy = Math.max(mxy, y); }
    const x0 = Math.max(0, Math.floor(mnx) - 1), y0 = Math.max(0, Math.floor(mny) - 1), x1 = Math.min(info.W, Math.ceil(mxx) + 1), y1 = Math.min(info.H, Math.ceil(mxy) + 1);
    if (x1 <= x0 || y1 <= y0) return;
    // the overview whose pixels are closest to (but not coarser than) what we need
    const want = Math.max(1, ratio);
    let ov = info.ovs[0]; for (const o of info.ovs) if (info.W / o.w <= want * 1.05) ov = o;
    const k = ov.w / info.W, kh = ov.h / info.H;
    const wx0 = Math.floor(x0 * k), wy0 = Math.floor(y0 * kh), wx1 = Math.max(wx0 + 1, Math.ceil(x1 * k)), wy1 = Math.max(wy0 + 1, Math.ceil(y1 * kh));
    // read at most ~2× the output size of this block
    const rw = Math.min(wx1 - wx0, Math.ceil(bw * 2 * (x1 - x0) / Math.max(1, mxx - mnx))), rh = Math.min(wy1 - wy0, Math.ceil(bh * 2 * (y1 - y0) / Math.max(1, mxy - mny)));
    const {data, ch} = await readPix(info, ov.im, [wx0, wy0, wx1, wy1], Math.max(1, rw), Math.max(1, rh), stretch);
    const fx = rw * k / (wx1 - wx0), fy = rh * kh / (wy1 - wy0), fx0 = wx0 / k, fy0 = wy0 / kh;   // full-res source px -> read buffer px
    const nd = info.nodata;
    for (let j = 0; j < bh; j++) { const gy = j / bh * G, j0 = Math.min(G - 1, Math.floor(gy)), ty = gy - j0;
      for (let i = 0; i < bw; i++) { const gx = i / bw * G, i0 = Math.min(G - 1, Math.floor(gx)), tx = gx - i0;
        const a = grid[j0 * (G + 1) + i0], b = grid[j0 * (G + 1) + i0 + 1], c = grid[(j0 + 1) * (G + 1) + i0], d = grid[(j0 + 1) * (G + 1) + i0 + 1];
        const sxp = (a[0] * (1 - tx) + b[0] * tx) * (1 - ty) + (c[0] * (1 - tx) + d[0] * tx) * ty;
        const syp = (a[1] * (1 - tx) + b[1] * tx) * (1 - ty) + (c[1] * (1 - tx) + d[1] * tx) * ty;
        if (sxp < 0 || syp < 0 || sxp >= info.W || syp >= info.H) continue;
        const px = Math.min(rw - 1, Math.max(0, Math.floor((sxp - fx0) * fx))), py = Math.min(rh - 1, Math.max(0, Math.floor((syp - fy0) * fy)));
        const si = (py * rw + px) * ch, oi = ((ly + j) * outW + lx + i) * 4;
        const r = data[si], g = ch > 2 ? data[si + 1] : r, bb = ch > 2 ? data[si + 2] : r, al = ch === 4 || ch === 2 ? data[si + ch - 1] : 255;
        if (!al || (nd != null && r === nd && g === nd && bb === nd) || (ch < 4 && nd == null && !r && !g && !bb)) continue;
        out[oi] = r; out[oi + 1] = g; out[oi + 2] = bb; out[oi + 3] = al;
      } }
  }
  // pixels of a window as 8-bit interleaved channels (1 gray, 2 gray+alpha, 3 RGB, 4 RGBA)
  async function readPix(info, im, win, width, height, stretch){
    const ph = info.photometric;
    if (!stretch && (ph === 6 || ph === 2 || ph === 3) ) {
      const alpha = info.alpha && ph === 2;
      const data = await im.readRGB({window:win, width, height, interleave:true, enableAlpha:alpha, resampleMethod:"nearest"});
      return {data, ch:alpha ? 4 : 3};
    }
    const nb = Math.min(info.bands, 4), samples = [...Array(nb).keys()];
    const r = await im.readRasters({window:win, width, height, interleave:true, samples, resampleMethod:"nearest"});
    if (!stretch) return {data:r, ch:nb};
    const out = new Uint8ClampedArray(r.length);
    for (let i = 0; i < r.length; i++) { const b = i % nb, [lo, hi] = stretch[Math.min(b, stretch.length - 1)];
      out[i] = (info.alpha && b === nb - 1) ? (r[i] ? 255 : 0) : (r[i] - lo) / (hi - lo || 1) * 255; }
    return {data:out, ch:nb};
  }
  // 16-bit or float pictures (DEM, multispectral): 2 % – 98 % of each band from the smallest overview
  async function bandStretch(info){
    const o = info.ovs[info.ovs.length - 1], w = Math.min(o.w, 512), h = Math.min(o.h, 512);
    const nb = Math.min(info.bands, 4), r = await o.im.readRasters({width:w, height:h, samples:[...Array(nb).keys()]});
    return r.map(band => { const v = Array.from(band).filter(x => isFinite(x) && x !== info.nodata && x > -1e30).sort((a, b) => a - b);
      return v.length ? [v[Math.floor(v.length * .02)], v[Math.floor(v.length * .98)]] : [0, 1]; });
  }
  return {dist, length, area, fmtM, fmtA, fmtMB, esc, uid, simplify, exif, shrink, tiffInfo, prepareOrtho, NOMBRE_EPSG};
})();

// ---------- dónde se guardan los planes ----------
// Supabase cuando supabase/operativos.sql ya se corrió; si no, en este navegador (IndexedDB), para poder probar.
const OpStore = (() => {
  const sb = () => IncStore.client;
  const ok = ({data, error}) => { if (error) throw Object.assign(new Error(error.message || String(error)), {code:error.code}); return data; };
  const who = () => (typeof IncStore !== "undefined" && (IncStore.handle() || IncStore.user())) || "";
  // ---- IndexedDB (modo local) ----
  let dbp = null;
  const db = () => dbp ??= new Promise((res, rej) => { const r = indexedDB.open("sat-operativos", 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("planes", {keyPath:"id"}); d.createObjectStore("archivos"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (st, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(st, mode);
    let out; Promise.resolve(fn(t)).then(v => out = v); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); }); };
  const rq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const local = {
    list: () => tx(["planes"], "readonly", t => rq(t.objectStore("planes").getAll())).then(a => a.sort((x, y) => (y.actualizado || "").localeCompare(x.actualizado || ""))),
    get: id => tx(["planes"], "readonly", t => rq(t.objectStore("planes").get(id))),
    save: p => tx(["planes"], "readwrite", t => { t.objectStore("planes").put(p); }),
    remove: async p => { const rutas = filesOf(p); await tx(["planes", "archivos"], "readwrite", t => { t.objectStore("planes").delete(p.id); rutas.forEach(r => t.objectStore("archivos").delete(r)); }); },
    put: (ruta, blob) => tx(["archivos"], "readwrite", t => { t.objectStore("archivos").put(blob, ruta); }),
    del: rutas => tx(["archivos"], "readwrite", t => { rutas.forEach(r => t.objectStore("archivos").delete(r)); }),
    blob: ruta => tx(["archivos"], "readonly", t => rq(t.objectStore("archivos").get(ruta))),
  };
  const filesOf = p => [...(p.datos?.capas || []).flatMap(c => [...(c.tiles || []).map(t => t.ruta), c.dem?.ruta]), ...(p.datos?.fotos || []).flatMap(f => [f.ruta, f.mini]),
    ...(p.datos?.monitoreo?.incendios || []).flatMap(f => (f.media || []).flatMap(m => [m.ruta, m.mini]))].filter(Boolean);
  let modo = null;   // "nube" | "local"
  const S = {
    filesOf,
    // which storage this browser uses: the cloud once the table exists and this account may plan
    modo: async () => {
      if (modo) return modo;
      if (!IncStore.remote || !IncStore.user()) return modo = "local";
      const {error} = await sb().from("operativos").select("id").limit(1);
      return modo = error ? "local" : "nube";
    },
    puede: async () => {   // may this account plan? (for now: administrators only)
      if (!IncStore.remote) return false;
      if (!IncStore.user()) return false;
      const {data, error} = await sb().rpc("puede_planificar");
      if (!error) return !!data;
      return IncStore.esAdmin();   // the SQL has not been run yet
    },
    list: async () => (await S.modo()) === "nube" ? ok(await sb().from("operativos").select("id,titulo,incidente_id,creado,actualizado,datos->info,datos->capas,datos->monitoreo,datos->simulacro").order("actualizado", {ascending:false})) : local.list(),
    // drone flights of every plan (to bring one into another plan): [{id, titulo, vuelos}]
    vuelos: async () => (await S.modo()) === "nube" ? ok(await sb().from("operativos").select("id,titulo,datos->vuelos").not("datos->vuelos", "is", null).order("actualizado", {ascending:false})) : (await local.list()).map(p => ({id:p.id, titulo:p.titulo, vuelos:p.datos?.vuelos})),
    // when the saved copy last changed (to notice changes made in another tab or device before saving over them)
    actualizado: async id => (await S.modo()) === "nube" ? ok(await sb().from("operativos").select("actualizado").eq("id", id).maybeSingle())?.actualizado || null : null,
    get: async id => (await S.modo()) === "nube" ? ok(await sb().from("operativos").select("*").eq("id", id).maybeSingle()) : local.get(id),
    save: async p => { p.actualizado = new Date().toISOString();
      if ((await S.modo()) === "nube") { const r = ok(await sb().from("operativos").upsert({id:p.id, titulo:p.titulo, incidente_id:p.incidente_id || null, datos:p.datos, autor:p.autor || who(), actualizado:p.actualizado}).select("actualizado").maybeSingle()); if (r?.actualizado) p.actualizado = r.actualizado; }
      else await local.save(p);
      return p; },
    remove: async p => {
      if ((await S.modo()) === "nube") { const r = filesOf(p); for (let i = 0; i < r.length; i += 100) ok(await sb().storage.from(OP_BUCKET).remove(r.slice(i, i + 100)));
        ok(await sb().from("operativos").delete().eq("id", p.id)); }
      else await local.remove(p); },
    put: async (ruta, blob) => {
      if ((await S.modo()) === "nube") ok(await sb().storage.from(OP_BUCKET).upload(ruta, blob, {contentType:blob.type || "application/octet-stream", upsert:true}));
      else await local.put(ruta, blob); },
    del: async rutas => { rutas = rutas.filter(Boolean); if (!rutas.length) return;
      if ((await S.modo()) === "nube") ok(await sb().storage.from(OP_BUCKET).remove(rutas)); else await local.del(rutas); },
    // ruta -> URL to show it (signed links last 6 h; shared links ask the same way, allowed by the link's policy)
    urls: async rutas => {
      rutas = [...new Set(rutas.filter(Boolean))]; const out = {};
      if (!rutas.length) return out;
      if (modo === "local") { for (const r of rutas) { const b = await local.blob(r); if (b) out[r] = URL.createObjectURL(b); } return out; }
      for (let i = 0; i < rutas.length; i += 200) {
        const a = ok(await sb().storage.from(OP_BUCKET).createSignedUrls(rutas.slice(i, i + 200), 6 * 3600));
        for (const x of a) if (x.signedUrl) out[x.path] = x.signedUrl; }
      return out; },
    blob: async (ruta, url) => modo === "local" ? local.blob(ruta) : (await fetch(url)).blob(),
    // links that open a plan without an account (read-only)
    shared: async token => { modo = "nube"; return ok(await sb().rpc("operativo_compartido", {t:token})); },
    links: async id => ok(await sb().from("operativo_enlaces").select("*").eq("operativo_id", id).order("creado", {ascending:false})),
    addLink: async (id, dias, aportes, coordinador) => {
      const b = crypto.getRandomValues(new Uint8Array(18)), token = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_");
      const row = {token, operativo_id:id, autor:who(), vence:dias ? new Date(Date.now() + dias * 864e5).toISOString() : null};
      if (aportes || coordinador) row.aportes = true;
      if (coordinador) row.coordinador = true;
      ok(await sb().from("operativo_enlaces").insert(row)); return row; },
    setCoordinador: async (token, on) => ok(await sb().from("operativo_enlaces").update(on ? {coordinador:true, aportes:true} : {coordinador:false}).eq("token", token)),
    // enlace del coordinador (supabase/operativos-coordinador.sql): actualización en un evento vinculado al plan, sin cuenta
    eventoActualizar: async (token, incId, u, autor) => ok(await sb().rpc("operativo_evento_actualizar", {t:token, p_incidente:incId, p_texto:u.texto || "",
      p_autor:autor || null, p_estado:u.estado || null, p_afectados:u.afectados || null})),
    setAportes: async (token, on) => ok(await sb().from("operativo_enlaces").update({aportes:!!on}).eq("token", token)),
    // aportes de campo (supabase/operativos-campo.sql): con el enlace, o el equipo directo en la tabla
    aportar: async (token, a) => {
      const args = {t:token, p_tipo:a.tipo, p_lat:a.lat, p_lon:a.lon, p_precision:a.precision_m ?? null,
        p_rumbo:a.rumbo ?? null, p_nota:a.nota || null, p_autor:a.autor || null, p_foto:a.foto || null, p_dispositivo:a.dispositivo};
      if (!a.estilo) return ok(await sb().rpc("operativo_aportar", args));
      const r = await sb().rpc("operativo_aportar", {...args, p_estilo:a.estilo});
      // sin operativos-campo-2.sql todavía: el waypoint va sin color/emoji
      if (r.error && /p_estilo|operativo_aportar|schema cache|function/i.test(r.error.message || "")) return ok(await sb().rpc("operativo_aportar", args));
      return ok(r); },
    aportes: async (planId, token, desde) => {
      if (token) return ok(await sb().rpc("operativo_aportes_de", {t:token, desde:desde || null})) || [];
      let q = sb().from("operativo_aportes").select("*").eq("operativo_id", planId).order("actualizado");
      if (desde) q = q.gt("actualizado", desde);
      return ok(await q) || []; },
    // recorridos: puntos [[lat, lon, precisión, epoch ms], …] que el celular guardó (con o sin señal)
    trazar: async (token, dispositivo, autor, puntos) => ok(await sb().rpc("operativo_trazar", {t:token, p_dispositivo:dispositivo, p_autor:autor || null, p_puntos:puntos})),
    trazas: async (planId, token, desde) => {
      if (token) return ok(await sb().rpc("operativo_trazas_de", {t:token, desde:desde || null})) || [];
      let q = sb().from("operativo_trazas").select("id,persona,lat,lon,precision_m,momento,recibido").eq("operativo_id", planId).order("recibido").limit(20000);
      if (desde) q = q.gt("recibido", desde);
      return ok(await q) || []; },
    subirCampo: async (ruta, blob) => ok(await sb().storage.from(OP_BUCKET).upload(ruta, blob, {contentType:"image/jpeg", upsert:false})),
    borrarAporte: async a => { ok(await sb().from("operativo_aportes").delete().eq("id", a.id)); if (a.foto) await sb().storage.from(OP_BUCKET).remove([a.foto]).catch(() => {}); },
    removeLink: async token => ok(await sb().from("operativo_enlaces").delete().eq("token", token)),
    shareUrl: token => new URL("operativo.html?c=" + encodeURIComponent(token), location.href).href,
    who,
  };
  return S;
})();
