/* Sismos del SGC para el tablero (index.html) y la página 3D (sismos3d.html).
   SGC's catalogue since 1993 comes through the ISC Bulletin: data/sismos-sgc.json (tools/sismos3d_datos.py tablero, monthly).
   SGC's own feed refuses automated downloads (403), also from Colombia. RECIENTES turns on a second source, the table
   public.sismos_sgc, for recent SGC earthquakes loaded by the team; it stays off until that table exists.
   USGS only fills in earthquakes that SGC's data does not have. Times are Unix seconds. */
window.SgcSismos = (() => {
  const RECIENTES = false;
  const KM = 111.2, TABLA = {minlat:2, maxlat:6.5, minlon:-77, maxlon:-73};
  // same earthquake in two catalogues: less than 25 s and 130 km apart (same test as tools/sismos3d_datos.py)
  const mismo = (a, b) => Math.abs(a.t - b.t) < 25 && Math.hypot((a.lon - b.lon) * KM * Math.cos(a.lat * Math.PI / 180), (a.lat - b.lat) * KM) < 130;
  // index by time, so a 20-year range does not compare every pair
  const buscador = lista => { const m = new Map(); for (const q of lista) { const k = Math.floor(q.t / 30); m.has(k) ? m.get(k).push(q) : m.set(k, [q]); }
    return q => { const k = Math.floor(q.t / 30); for (const i of [k - 1, k, k + 1]) for (const x of m.get(i) || []) if (mismo(q, x)) return x; return null; }; };
  const pedir = async (u, o) => { const r = await fetch(u, o); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };

  // recent SGC earthquakes loaded by the team, M 2.5+
  async function vivos(desde, hasta){
    if (!RECIENTES) return [];
    const out = [], n = 1000;
    for (let i = 0; i < 20; i++) {
      const j = await pedir(`${INC_CONFIG.url}/rest/v1/sismos_sgc?select=id,t,mag,mt,lat,lon,dep,place,estado&order=t.desc,id&limit=${n}&offset=${i * n}`
        + `&t=gte.${new Date(desde * 1000).toISOString()}&t=lt.${new Date(hasta * 1000).toISOString()}`, {headers:{apikey:INC_CONFIG.key}});
      for (const q of j) out.push({id:q.id, t:Math.floor(Date.parse(q.t) / 1000), lat:q.lat, lon:q.lon, dep:q.dep == null ? null : +q.dep, mag:+q.mag, mt:q.mt || "", place:q.place || "", sgc:true, auto:q.estado !== "manual"});
      if (j.length < n) break;
    }
    return out;
  }
  // when they were last loaded
  const cargado = async () => { if (!RECIENTES) return null; const j = await pedir(`${INC_CONFIG.url}/rest/v1/sismos_sgc?select=actualizado&order=actualizado.desc&limit=1`, {headers:{apikey:INC_CONFIG.key}}); return j[0] ? Date.parse(j[0].actualizado) : null; };

  let arch = null;
  const archivo = () => arch ||= pedir("data/sismos-sgc.json").then(d => d.q.map(q => ({id:"isc" + q[0], t:q[0], lon:q[1], lat:q[2], dep:q[3], mag:q[4], mt:q[5] || "", place:"", sgc:true, isc:true}))).catch(e => { arch = null; throw e; });

  async function usgs(desde, hasta, mmin, c = TABLA){
    const iso = t => new Date(t * 1000).toISOString().slice(0, 19);
    const j = await pedir(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventtype=earthquake&minmagnitude=${mmin}&orderby=time&limit=5000`
      + `&minlatitude=${c.minlat}&maxlatitude=${c.maxlat}&minlongitude=${c.minlon}&maxlongitude=${c.maxlon}&starttime=${iso(desde)}&endtime=${iso(hasta)}`);
    return j.features.filter(f => f.properties.mag != null).map(f => { const p = f.properties, [lon, lat, dep] = f.geometry.coordinates;
      return {id:f.id, t:Math.floor(p.time / 1000), lat, lon, dep, mag:p.mag, mt:p.magType || "", place:p.place || "", sgc:false, url:p.url}; });
  }

  // everything between two moments, newest first; one source failing does not hide the others
  async function rango(desde, hasta, mmin){
    const en = q => q.t >= desde && q.t < hasta, m = 60;
    const [v, a, u, c] = await Promise.allSettled([vivos(desde - m, hasta + m), archivo(), usgs(desde, hasta, mmin), cargado()]);
    if (v.status === "rejected" && a.status === "rejected" && u.status === "rejected") throw u.reason;
    const V = v.value || [], enV = buscador(V), S = [...V, ...(a.value || []).filter(q => q.t >= desde - m && q.t < hasta + m && !enV(q))], enS = buscador(S);
    // compared with every SGC magnitude: a USGS 4.1 that SGC gives as 3.8 stays out
    const lista = [...S.filter(q => en(q) && q.mag >= mmin), ...(u.value || []).filter(q => !enS(q))].sort((x, y) => y.t - x.t);
    return {lista, cargado:c.value || null, sinSgc:v.status === "rejected" && a.status === "rejected"};
  }
  return {rango, vivos, archivo, buscador, cargado};
})();
