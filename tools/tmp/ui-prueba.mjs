import {chromium} from "playwright";
const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:1500, height:900}});
const r = await ctx.newPage();
r.on("pageerror", e => console.log("[pageerror]", e.message));
await r.goto("https://jack49morgan.github.io/CruzRojaTolima/incendio.html?c=bo7Jl96RaJPANwl8GwYijwJn&f=mxrv68u4ji6nw4"); await r.waitForTimeout(15000);
const out = await r.evaluate(() => {
  let d; try { d = D(); } catch (e) { return {err:e.message}; } if (!d) return {err:"sin datos"};
  const F = d.monitoreo.incendios, v = focosL?.ventana;
  const lista = F.map(f => [f.id, f.n, f.est, f.ini, f.ext, f.perim, f.p, f.det ? [f.det.v.length, f.det.v.filter(x => x[4] === "M").length, f.det.g.length] : null]);
  const sr = F.filter(f => /santa\s*rosa/i.test(f.n));
  const all = v?.all || [], desde = all.reduce((a, p) => Math.min(a, p.ms), Infinity);
  const det = sr.map(f => { const g = incGrupo(f) || [], c = incCentro(f), s = incStats(f);
    const near = all.filter(p => p.fam !== "GOES" && incM(p, {lat:c[0], lon:c[1]}) < 15000).map(p => ({fam:p.fam, sat:p.sat, t:new Date(p.ms).toISOString().slice(0, 16), lat:p.lat, lon:p.lon, frp:p.frp, enGrupo:g.includes(p),
      dCentro:Math.round(incM(p, {lat:c[0], lon:c[1]})), dGrupo:Math.round(Math.min(...g.filter(q => q !== p && q.fam !== "GOES").map(q => incM(p, q)), 1e9))}));
    return {id:f.id, n:f.n, est:f.est, ini:f.ini, ext:f.ext, perim:f.perim, p:f.p, centro:c, anillos:incAnillos(f).map(a => a.length), det:f.det, by:s?.by, grupo:g.filter(p => p.fam !== "GOES").map(p => [p.fam, p.sat, new Date(p.ms).toISOString().slice(0, 16), p.lat, p.lon]), near}; });
  return {desde:new Date(desde).toISOString(), win:v ? [new Date(v.from).toISOString(), new Date(v.to).toISOString()] : null, nAll:all.length, modisTotal:all.filter(p => p.fam === "MODIS").length, lista, det};
});
console.log("##", JSON.stringify(out, null, 1));
await b.close();
