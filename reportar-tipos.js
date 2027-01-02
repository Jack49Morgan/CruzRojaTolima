// Tipos y opciones de 📍 Reportar: los usa la página de los voluntarios (reportar.html) y el tablero (reportes-mapa.js).
// Cada reporte guarda solo los códigos (detalle = {fuerza:"dura", extra:["granizo"]}); los textos salen de aquí.
// Un tipo nuevo también va en la lista "tipo" de supabase/reportar.sql. No borre ni cambie códigos ya usados: el archivo los necesita.
//   q: pregunta · uno: se elige una sola · o: opciones [código, texto, emoji] · grave: borde rojo en el mapa
"use strict";
const REPORTE_TIPOS = {
  lluvia:{n:"Lluvia", e:"🌧️", c:"#1f6fb2", p:[
    {k:"fuerza", q:"¿Con qué intensidad llueve?", uno:true, o:[["poca", "Poca", "🌦️"], ["media", "Media", "🌧️"], ["dura", "Dura", "⛈️"]]},
    {k:"extra", q:"¿Hay algo más?", o:[["granizo", "Granizo", "🧊"], ["rayos", "Rayos", "⚡"], ["viento", "Viento fuerte", "💨"], ["calle", "Calles inundadas", "🌊"]]}]},
  creciente:{n:"Río o quebrada crecida", e:"🌊", c:"#0b5c8a", p:[
    {k:"nivel", q:"¿Cómo está el agua?", uno:true, o:[["subiendo", "Subiendo", "📈"], ["alta", "Muy alta", "🌊"], ["desbordada", "Se desbordó", "🚨"]]},
    {k:"afecta", q:"¿A quién o qué afecta?", o:[["casas", "Casas", "🏠"], ["via", "Vía o puente", "🌉"], ["personas", "Personas en riesgo", "🆘"], ["palizada", "Trae troncos o lodo", "🪵"]]}]},
  incendio:{n:"Incendio", e:"🔥", c:"#e65100", p:[
    {k:"que", q:"¿Qué se quema?", uno:true, o:[["monte", "Monte o pasto", "🌳"], ["casa", "Casa o edificio", "🏠"], ["vehiculo", "Vehículo", "🚗"], ["basura", "Basura", "🗑️"], ["otro", "Otra cosa", "❔"]]},
    {k:"tamano", q:"¿Qué tan grande es?", uno:true, o:[["pequeno", "Pequeño", ""], ["mediano", "Mediano", ""], ["grande", "Grande", ""]]},
    {k:"extra", q:"¿Hay algo más?", o:[["cerca", "Cerca de casas", "🏘️"], ["atrapada", "Persona atrapada", "🆘"], ["heridos", "Heridos", "🤕"], ["bomberos", "Ya hay bomberos", "🚒"]]}]},
  accidente:{n:"Accidente de tránsito", e:"🚗", c:"#a3122a", p:[
    {k:"veh", q:"¿Qué vehículos hay?", o:[["moto", "Moto", "🏍️"], ["carro", "Carro", "🚗"], ["bus", "Bus o buseta", "🚌"], ["camion", "Camión", "🚚"], ["tracto", "Tractomula", "🚛"], ["bici", "Bicicleta", "🚲"], ["peaton", "Peatón", "🚶"]]},
    {k:"personas", q:"¿Cómo están las personas?", o:[["ilesas", "Sin heridos", "✅"], ["heridos", "Heridos", "🤕"], ["atrapada", "Persona atrapada", "🆘"], ["fallecida", "Persona fallecida", "⚫"], ["nose", "No sé", "❔"]]},
    {k:"via", q:"¿Cómo está la vía?", uno:true, o:[["libre", "Libre", ""], ["un", "Pasa un carril", ""], ["cerrada", "Cerrada", "⛔"]]}]},
  deslizamiento:{n:"Derrumbe", e:"⛰️", c:"#8d5524", p:[
    {k:"via", q:"¿Tapó una vía?", uno:true, o:[["no", "No", ""], ["un", "Pasa un carril", ""], ["cerrada", "Vía cerrada", "⛔"]]},
    {k:"afecta", q:"¿A quién o qué afecta?", o:[["casas", "Casas", "🏠"], ["atrapada", "Persona atrapada", "🆘"], ["heridos", "Heridos", "🤕"], ["rio", "Tapó un río o quebrada", "🌊"], ["sigue", "Sigue cayendo", "⚠️"]]}]},
  vendaval:{n:"Vendaval o árbol caído", e:"🌪️", c:"#6b5ca5", p:[
    {k:"que", q:"¿Qué pasó?", o:[["arbol", "Árbol caído", "🌳"], ["techos", "Techos dañados", "🏠"], ["cables", "Cables de luz caídos", "⚡"], ["via", "Vía tapada", "⛔"], ["heridos", "Heridos", "🤕"]]}]},
  otro:{n:"Otra cosa", e:"❗", c:"#4a5568", nota:true, p:[]},
};
const REPORTE_GRAVE = new Set(["atrapada", "fallecida", "personas", "heridos", "desbordada"]);
const ReporteUtil = {
  tipo: t => REPORTE_TIPOS[t] || REPORTE_TIPOS.otro,
  // los textos de lo que se marcó, en el orden de las preguntas; un código desconocido no se muestra
  textos: r => ReporteUtil.tipo(r.tipo).p.flatMap(q => { const v = r.detalle?.[q.k], a = Array.isArray(v) ? v : v ? [v] : [];
    return q.o.filter(([k]) => a.includes(k)).map(([, t, e]) => (e ? e + " " : "") + t); }),
  // no "personas" de la pregunta sino los códigos marcados
  grave: r => Object.values(r.detalle || {}).flat().some(k => REPORTE_GRAVE.has(k)),
};
