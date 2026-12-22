import {chromium} from "playwright";
const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:1500, height:900}});
const r = await ctx.newPage();
await r.goto("https://jack49morgan.github.io/CruzRojaTolima/incendio.html?c=bo7Jl96RaJPANwl8GwYijwJn&f=mxrv68u4ji6nw4"); await r.waitForTimeout(12000);
const datos = await r.evaluate(() => JSON.stringify(D())); await r.close();
const stub = `
;(() => { const chain = new Proxy(function(){}, {get:(t, k) => k === "then" ? (ok => ok({data:null, error:{message:"prueba sin nube"}})) : () => chain, apply:() => chain});
  const fake = {from:() => chain, rpc:async () => ({data:true, error:null}), storage:{from:() => ({createSignedUrls:async () => ({data:[], error:null}), upload:async () => ({error:null}), remove:async () => ({})})},
    channel:() => ({on(){return this;}, subscribe(){return this;}}), removeChannel(){}, auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};}}};
  Object.assign(IncStore, {remote:true, client:fake, ready:async () => {}, user:() => "prueba@cruzroja", handle:() => "Prueba", esJack:async () => true, esAdmin:() => true, onChange:() => {}, list:async () => [], get:async () => null}); })();`;
const p = await ctx.newPage();
p.on("pageerror", e => console.log("[pageerror]", e.message));
p.on("console", m => { const t = m.text(); if (/archivo de focos|error/i.test(t) && !/tile|404|Failed to load/i.test(t)) console.log("[page]", t.slice(0, 300)); });
await p.route(/incstore\.js/, async rr => { const resp = await rr.fetch(); rr.fulfill({response:resp, body:(await resp.text()) + stub}); });
await p.goto("http://localhost:8000/operativo.html?modo=incendios"); await p.waitForTimeout(6000);
const res = () => p.evaluate(() => D().monitoreo.incendios.map(f => { const s = incStats(f); return [f.n, s?.by, f.det ? [f.det.v.length, f.det.gw ? new Date(f.det.gw).toISOString().slice(0, 10) : null] : null, f.ini, (f.ups || [])[0]?.txt.slice(0, 120)]; }));
await p.evaluate(d => { const x = JSON.parse(d); plan.datos.elementos = x.elementos; plan.datos.monitoreo = x.monitoreo; save(true); drawElems(); incDraw(); }, datos);
console.log("## antes", JSON.stringify(await res()));
await p.waitForTimeout(15000);
console.log("## despues", JSON.stringify(await res(), null, 0).replaceAll("],[", "]\n["));
console.log("## santa rosa", JSON.stringify(await p.evaluate(() => { const f = D().monitoreo.incendios.find(x => /Santa Rosa/.test(x.n)); return f.det.v.map(x => [new Date(x[2] * 6e4).toISOString().slice(0, 16), x[3], x[5]]); })));
// second pass must not duplicate
await p.evaluate(() => { incDraw(); }); await p.waitForTimeout(3000);
console.log("## repetir", JSON.stringify(await p.evaluate(() => D().monitoreo.incendios.map(f => f.det?.v.length))));
await p.evaluate(() => { const f = D().monitoreo.incendios.find(x => /Santa Rosa/.test(x.n)); incIr(f); const bb = incBounds(f); if (bb) map.fitBounds(bb.pad(.6)); document.querySelector(`#evbox [data-inc="${f.id}"]`)?.scrollIntoView({block:"start"}); });
await p.waitForTimeout(2500); await p.screenshot({path:"santa-rosa.png"});
await b.close();
