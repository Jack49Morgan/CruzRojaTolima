// Icono propio de Voluntarios Cruz Roja (casco blanco con gafas, overol azul con reflectivos, chaleco blanco con cruz roja).
// Reemplaza a ⛑️ donde se muestran voluntarios; en texto plano (WhatsApp, Excel, listas desplegables) sigue ⛑️.
// El mismo dibujo está en voluntario-cr.svg; la versión de voluntaria (cabello largo, pestañas, labios) en voluntaria-cr.svg.
const VOL_CR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 7 52 57"><path d="M6 64c0-14 9-22 24-22s24 8 24 22z" fill="#1f5fbf"/><path d="M8 64c0-9 4-15 10-18l3 18zM56 64c0-9-4-15-10-18l-3 18z" fill="#1f5fbf"/><path d="M12 58h7M45 58h7" stroke="#dfe6ee" stroke-width="2"/><path d="M19 45q13-4 26 0l2 19H17z" fill="#fff" stroke="#c9d2dc" stroke-width="1"/><path d="M29 49h6v4h4v6h-4v4h-6v-4h-4v-6h4z" fill="#e1251b"/><ellipse cx="32" cy="29" rx="12" ry="13" fill="#f2c39b"/><circle cx="27.5" cy="31" r="1.6" fill="#3b2a20"/><circle cx="36.5" cy="31" r="1.6" fill="#3b2a20"/><path d="M27.5 36q4.5 3.5 9 0" stroke="#3b2a20" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M17 24q0-15 15-15t15 15z" fill="#fff" stroke="#c9d2dc" stroke-width="1.2"/><path d="M15 25h34" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M15 25h34" stroke="#c9d2dc" stroke-width="1" stroke-linecap="round" transform="translate(0 2)"/><rect x="21" y="18" width="22" height="6" rx="3" fill="#f5b400" stroke="#333" stroke-width="1"/><rect x="23" y="19.3" width="8" height="3.4" rx="1.5" fill="#8fd3ff"/><rect x="33" y="19.3" width="8" height="3.4" rx="1.5" fill="#8fd3ff"/><path d="M31 11h2v2h2v2h-2v2h-2v-2h-2v-2h2z" fill="#e1251b"/></svg>`;
// voluntaria: the same drawing with long hair falling on the shoulders (behind the face), eyelashes and pink lips
const VOL_CR_SVG_F = VOL_CR_SVG
  .replace(`<ellipse cx="32" cy="29"`, `<path d="M18.5 24c-2.5 9-2 18 1.5 25 2 1.5 5 1.5 6.5 0l-1-9h13l-1 9c1.5 1.5 4.5 1.5 6.5 0 3.5-7 4-16 1.5-25z" fill="#6b3f24"/><ellipse cx="32" cy="29"`)
  .replace(`<path d="M27.5 36q4.5 3.5 9 0" stroke="#3b2a20"`, `<path d="M25.4 29.4l-1.2-1.1M38.6 29.4l1.2-1.1M26.4 28.7l-.6-1.3M37.6 28.7l.6-1.3" stroke="#3b2a20" stroke-width=".9" stroke-linecap="round"/><path d="M28.2 36q3.8 3 7.6 0" stroke="#d2455f"`)
  .replace(`stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M17 24`, `stroke-width="2" fill="none" stroke-linecap="round"/><path d="M17 24`);
const VOL_CR_URI = "data:image/svg+xml," + encodeURIComponent(VOL_CR_SVG);
const VOL_CR_URI_F = "data:image/svg+xml," + encodeURIComponent(VOL_CR_SVG_F);

// female first name? (Colombian names): first word of the name; "María José" is female, "José María" male.
// Names ending in -a are female except a few; a list covers the common female names that do not end in -a.
const VOL_M_A = new Set("luca nicola joshua josua jhoshua elias isaias jeremias matias tobias garcia bautista sasha".split(" "));
const VOL_F = new Set(("isabel raquel maribel mabel marisol sol luz beatriz ines carmen ruth esther ester mercedes dolores pilar rocio consuelo soledad " +
  "nelly nely lizeth lisseth liseth yiseth yuliet juliet yuleidy leidy leydi lady nancy sandy cindy sindy heidy yudy yuri yury yully deisy daisy " +
  "karen katherin katherine katerin kathrin kelly sharon jazmin yasmin jasmin yeraldin geraldin yurani yuranis ingrid astrid miriam myriam " +
  "noemi abigail belen iris flor amparo socorro rosario concepcion asuncion trinidad caridad libertad milagros lourdes dulce jenny jenifer " +
  "jennifer yenifer yenny yeny greis grace evelyn evelin madeleine magaly magali nataly natali stefany stephany estefany tatiana " +
  "yesenia yamile yamileth yaneth yanet janeth janet lisbeth elizabeth isabeth anyi angie angy ximena jimena zuly zully mary nury doris " +
  "gladis gladys yolima").split(/\s+/));
function esFemenino(nombre){
  const p = String(nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-zñ\s]/g, " ").trim().split(/\s+/)[0] || "";
  if (!p) return false;
  if (VOL_F.has(p)) return true;
  if (VOL_M_A.has(p)) return false;
  return /a$/.test(p) || /(dys|lys|nys|eth|ith)$/.test(p);
}
// <img> del tamaño de una letra (o px dado); con nombre, la versión de voluntaria si el nombre es femenino
function volIco(px, nombre){ const f = esFemenino(nombre);
  return `<img class="volico" src="${f ? VOL_CR_URI_F : VOL_CR_URI}" alt="⛑️" title="${f ? "Voluntaria" : "Voluntario"} Cruz Roja" style="width:${px ? px + "px" : "1.25em"};height:${px ? px + "px" : "1.25em"};vertical-align:-.28em">`; }
// el mismo dibujo dentro de otro SVG (símbolos del mapa de operativo y su exportación)
function volSvg(x, y, s, nombre){ return (esFemenino(nombre) ? VOL_CR_SVG_F : VOL_CR_SVG).replace("<svg ", `<svg x="${x}" y="${y}" width="${s}" height="${s}" `); }
