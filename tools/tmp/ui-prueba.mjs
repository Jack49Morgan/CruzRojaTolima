import {chromium} from "playwright";
import fs from "fs";
const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:1500, height:900}, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"});
const LIVE = "https://jack49morgan.github.io/CruzRojaTolima/";
const FID = "mxrv68u4ji6nw4";
// 1) read-only link of San Antonio on the published site: take the plan data
const r = await ctx.newPage();
r.on("pageerror", e => console.log("[ro pageerror]", e.message));
await r.goto(LIVE + "incendio.html?c=bo7Jl96RaJPANwl8GwYijwJn&f=" + FID); await r.waitForTimeout(12000);
const datos = await r.evaluate(() => JSON.stringify(D()));
const fin = await r.evaluate(id => { const f = D().monitoreo.incendios.find(x => x.id === id); const e = D().elementos.find(x => x.id === f.el);
  return {n:f.n, est:f.est, perim:f.perim, el:f.el, elx:f.elx, p:f.p, ini:f.ini, ext:f.ext, hist:(f.hist || []).map(h => [h.perim, h.c?.length]), quema:f.quema ? {ha:f.quema.ha, c:f.quema.c?.length, t:f.quema.t} : null, perimPts:e?.g?.c?.length, ups:(f.ups || []).slice(0, 12).map(u => u.t.slice(0, 16) + " " + u.txt.slice(0, 110))}; }, FID);
console.log("## SAN ANTONIO", JSON.stringify(fin));
await r.screenshot({path:"sa-0-solo-lectura.png"}); await r.close();
fs.writeFileSync("datos.json", datos);
const stub = `
;(() => { const chain = new Proxy(function(){}, {get:(t, k) => k === "then" ? (ok => ok({data:null, error:{message:"prueba sin nube"}})) : () => chain, apply:() => chain});
  const fake = {from:() => chain, rpc:async () => ({data:true, error:null}), storage:{from:() => ({createSignedUrls:async () => ({data:[], error:null}), upload:async () => ({error:null}), remove:async () => ({})})},
    channel:() => ({on(){return this;}, subscribe(){return this;}}), removeChannel(){}, auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};}}};
  Object.assign(IncStore, {remote:true, client:fake, ready:async () => {}, user:() => "prueba@cruzroja", handle:() => "Prueba", esJack:async () => true, esAdmin:() => true, onChange:() => {}, list:async () => [], get:async () => null}); })();`;
async function run(base, tag, full){
  const p = await ctx.newPage();
  p.on("console", m => { const t = m.text(); if (/error|Error/.test(t) && !/tile|404|Failed to load/i.test(t)) console.log(tag, "[page]", t.slice(0, 300)); });
  p.on("pageerror", e => console.log(tag, "[pageerror]", e.message));
  await p.route(/incstore\.js/, async rr => { const resp = await rr.fetch(); rr.fulfill({response:resp, body:(await resp.text()) + stub}); });
  const W = ms => p.waitForTimeout(ms), ev = (fn, a) => p.evaluate(fn, a);
  const log = async (t, fn, a) => { try { console.log("##", tag, t, JSON.stringify(await p.evaluate(fn, a))); } catch (e) { console.log("##", tag, t, "ERROR", e.message.slice(0, 300)); } };
  const clic = async k => ev(([id, k]) => { const x = [...document.querySelectorAll(`#evbox [data-inc="${id}"] [data-i="${k}"]`)].at(-1); if (!x) throw new Error("no hay " + k); x.scrollIntoView({block:"center"}); x.click(); }, [FID, k]);
  try {
    await p.goto(base + "operativo.html?modo=incendios"); await W(6000);
    await ev(d => { const x = JSON.parse(d); plan.datos.elementos = x.elementos; plan.datos.monitoreo = x.monitoreo; save(true); drawElems(); incDraw(); }, datos);
    await W(3000);
    await ev(id => { const f = incFuego(id); incIr(f); const b0 = incBounds(f); if (b0) map.fitBounds(b0.pad(.6)); }, FID); await W(2500);
    const est = () => ev(id => { const f = incFuego(id), s = incStats(f); return {perim:f.perim, area:Math.round(incAreaTot ? incAreaTot(f) / 1e4 : OpUtil.area(incGeom(f)?.g.c || []) / 1e4), partes:1 + (f.elx?.length || 0), by:s?.by, todos:s?.todos?.length, det:f.det ? [f.det.v.length, f.det.g.length] : null,
      card:document.querySelector(`#evbox [data-inc="${id}"]`)?.innerText.slice(0, 500), toast:[...document.querySelectorAll(".toast,#toast,.aviso,#aviso")].map(x => x.innerText).join(" | ").slice(0, 400), dlg:document.querySelector("#dlg[open], #ask[open]")?.innerText.slice(0, 300)}; }, FID);
    console.log("##", tag, "inicio", JSON.stringify(await est()));
    await p.screenshot({path:tag + "-1-tarjeta.png"});
    await clic("auto"); await W(2500);
    console.log("##", tag, "recalcular", JSON.stringify(await est()));
    await p.screenshot({path:tag + "-2-recalcular.png"});
    if (!full) return;
    // stored detections survive when the loaded days no longer have them
    await ev(() => { const v = focosL.ventana; v.all = v.all.filter(p => p.ms > Date.now() - 864e5); incGrCache = new WeakMap(); });
    await log("sin datos cargados (det guardadas)", id => { const s = incStats(incFuego(id)); return {by:s?.by, todos:s?.todos?.length}; }, FID);
    await clic("auto"); await W(1500);
    console.log("##", tag, "recalcular con focos guardados", JSON.stringify(await est()));
  } catch (e) { console.log(tag, "ERROR", e.message.slice(0, 500)); await p.screenshot({path:tag + "-error.png"}); }
  return p;
}
await run(LIVE, "publicado", false);
const p = await run("http://localhost:8000/", "rama", true);
// burned area on San Antonio, all parts as perimeter, the new hectare options
if (p) { const W = ms => p.waitForTimeout(ms), ev = (fn, a) => p.evaluate(fn, a), tag = "rama";
  const clic = async k => ev(([id, k]) => { const x = [...document.querySelectorAll(`#evbox [data-inc="${id}"] [data-i="${k}"]`)].at(-1); if (!x) throw new Error("no hay " + k); x.scrollIntoView({block:"center"}); x.click(); }, [FID, k]);
  const log = async (t, fn, a) => { try { console.log("##", tag, t, JSON.stringify(await p.evaluate(fn, a))); } catch (e) { console.log("##", tag, t, "ERROR", e.message.slice(0, 300)); } };
  try {
    await p.reload(); await W(6000);
    await ev(d => { const x = JSON.parse(d); plan.datos.elementos = x.elementos; plan.datos.monitoreo = x.monitoreo; save(true); drawElems(); incDraw(); }, fs.readFileSync("datos.json", "utf8"));
    await W(3000);
    await log("quema antes", id => { const q = incQ(incFuego(id)); return q && {ha:q.ha, c:q.c?.length}; }, FID);
    if (!(await ev(id => !!incQ(incFuego(id)), FID))) { await clic("qm"); await W(800); await p.click('#dlgf [data-v=ok]');
      for (let i = 0; i < 150; i++) { await W(1000); if (!(await ev(() => incQmEst.size))) break; } await W(1500); }
    await log("quema", id => { const q = incQ(incFuego(id)); return q && {ha:q.ha, c:q.c?.length, visto:q.visto}; }, FID);
    await ev(id => incIr(incFuego(id)), FID); await W(500);
    await clic("qmper"); await W(600); await p.screenshot({path:"sa-3-confirmar.png"}); await p.click("#asksi"); await W(1500);
    await log("usar como perimetro", id => { const f = incFuego(id); return {perim:f.perim, partes:1 + (f.elx?.length || 0), area:Math.round(incAreaTot(f) / 1e4), elems:D().elementos.filter(e => e.cat === "perincendio").length}; }, FID);
    await ev(id => { const b0 = incBounds(incFuego(id)); map.fitBounds(b0.pad(.3)); }, FID); await W(1500); await p.screenshot({path:"sa-4-perimetro-todas-partes.png"});
    await clic("auto"); await W(1500);
    await log("recalcular desde focos (desde quema)", id => { const f = incFuego(id); return {perim:f.perim, partes:1 + (f.elx?.length || 0), area:Math.round(incAreaTot(f) / 1e4), ups:f.ups[0].txt}; }, FID);
    await clic("undo"); await W(1000);
    await log("deshacer", id => { const f = incFuego(id); return {perim:f.perim, partes:1 + (f.elx?.length || 0), area:Math.round(incAreaTot(f) / 1e4)}; }, FID);
    // hectares by hand
    await clic("qmha"); await W(500); await ev(() => { document.querySelector("#aski").value = "45,5"; }); await p.click("#asksi"); await W(800);
    await log("a mano", id => ({he:incHaEst(incFuego(id)), txt:document.querySelector(`#evbox [data-inc="${id}"] .incqm`).innerText.slice(0, 200)}), FID);
    await ev(id => document.querySelector(`#evbox [data-inc="${id}"] .incqm`).scrollIntoView({block:"start"}), FID); await W(400); await p.screenshot({path:"sa-5-a-mano.png"});
    await clic("qmsi"); await W(600);
    await log("sin suficiente", id => ({he:incHaEst(incFuego(id)), txt:document.querySelector(`#evbox [data-inc="${id}"] .incqm`).innerText.slice(0, 160)}), FID);
    await clic("qmsi"); await W(400);
    await clic("qmoff"); await W(500); await p.click("#asksi"); await W(1000);
    await log("no usar S2", id => { const f = incFuego(id); return {quema:f.quema, incQ:!!incQ(f), perim:f.perim, he:incHaEst(f), txt:document.querySelector(`#evbox [data-inc="${id}"] .incqm`)?.innerText.slice(0, 200)}; }, FID);
    await clic("qmnada"); await W(500); await p.click("#asksi"); await W(1000);
    await log("quitar perimetros", id => { const f = incFuego(id); return {el:f.el, perim:f.perim, he:incHaEst(f), area:incStats(f)?.area, txt:document.querySelector(`#evbox [data-inc="${id}"] .incqm`)?.innerText.slice(0, 200)}; }, FID);
    await ev(id => document.querySelector(`#evbox [data-inc="${id}"]`).scrollIntoView({block:"start"}), FID); await W(400); await p.screenshot({path:"sa-6-sin-perimetros.png"});
    // back to Activo: perimeter from focos again on Recalcular
    await ev(id => { const f = incFuego(id); f.est = "activo"; delete f.ext; incDraw(); }, FID); await W(500);
    await clic("auto"); await W(1200);
    await log("activo + recalcular", id => { const f = incFuego(id); return {est:f.est, perim:f.perim, area:Math.round(incAreaTot(f) / 1e4), by:incStats(f)?.by}; }, FID);
  } catch (e) { console.log("rama2 ERROR", e.message.slice(0, 500)); await p.screenshot({path:"sa-error.png"}); }
}
await b.close();
