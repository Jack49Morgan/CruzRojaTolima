import {chromium} from "playwright";
const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:1500, height:900}, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"});
const p = await ctx.newPage();
p.on("console", m => { const t = m.text(); if (!/tile|404|Failed to load/i.test(t)) console.log("[page]", t.slice(0, 300)); });
p.on("pageerror", e => console.log("[pageerror]", e.message));
const stub = `
;(() => { const chain = new Proxy(function(){}, {get:(t, k) => k === "then" ? (ok => ok({data:null, error:{message:"prueba sin nube"}})) : () => chain, apply:() => chain});
  const fake = {from:() => chain, rpc:async () => ({data:true, error:null}), storage:{from:() => ({createSignedUrls:async () => ({data:[], error:null}), upload:async () => ({error:null}), remove:async () => ({})})},
    channel:() => ({on(){return this;}, subscribe(){return this;}}), removeChannel(){}, auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};}}};
  Object.assign(IncStore, {remote:true, client:fake, ready:async () => {}, user:() => "prueba@cruzroja", handle:() => "Prueba", esJack:async () => true, esAdmin:() => true, onChange:() => {}, list:async () => [], get:async () => null}); })();`;
await p.route(/incstore\.js/, async r => { const resp = await r.fetch(); r.fulfill({response:resp, body:(await resp.text()) + stub}); });
await p.goto("http://localhost:8000/operativo.html?modo=incendios");
await p.waitForTimeout(4000);
console.log("url", p.url());
// put a fake extinguished fire on the Tolima scar of 15-16/12/2026 (VIIRS points from focos.json)
const pts = JSON.parse((await import("fs")).readFileSync(process.env.GITHUB_WORKSPACE + "/tools/tmp/casos.json", "utf8"))[1][1];
await p.evaluate(pts => { const d = D(); const ring = [];
  pts.forEach(q => { for (let a = 0; a < 12; a++) { const t = a * Math.PI / 6; ring.push([q[0] + 260 * Math.sin(t) / 110540, q[1] + 260 * Math.cos(t) / 111000]); } });
  const c = incHull(ring); const e = {id:"el1", cat:"perincendio", g:{t:"pg", c}, nombre:"Incendio de prueba"}; d.elementos.push(e);
  d.monitoreo.incendios.push({id:"f1", n:"Incendio de prueba", est:"extinguido", el:"el1", perim:"focos", creado:"2026-12-15T17:51:00Z", ext:"2026-12-16T23:00:00Z", p:pts[0], ups:[]});
  save(true); drawElems(); incDraw(); map.fitBounds(L.latLngBounds(c).pad(1.5)); }, pts);
await p.waitForTimeout(3000);
await p.screenshot({path:"ui-0-antes.png"});
await p.click('#evbox [data-inc="f1"] [data-i="qm"]');
await p.waitForTimeout(600); await p.screenshot({path:"ui-0b-dialogo-inicio.png"}); await p.click('#dlgf [data-v=ok]');
for (let i = 0; i < 90; i++) { await p.waitForTimeout(1000); const st = await p.evaluate(() => incQmEst.size); if (!st) break; if (i === 3) await p.screenshot({path:"ui-1-calculando.png"}); }
await p.waitForTimeout(2500);
console.log("quema", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema; return q && {...q, img:q.img?.length, c:q.c?.map(r => r.length)}; })));
await p.screenshot({path:"ui-2-resultado.png"});
await p.evaluate(() => document.querySelector('#evbox [data-inc="f1"] .incqm').scrollIntoView()); await p.waitForTimeout(500); await p.screenshot({path:"ui-3-tarjeta.png"});
await p.click('#evbox [data-inc="f1"] [data-i="qmfoto"]'); await p.waitForTimeout(2500); await p.screenshot({path:"ui-4-foto-mapa.png"});
await p.click('#evbox [data-inc="f1"] [data-i="qmfotos"]'); await p.waitForTimeout(800); await p.screenshot({path:"ui-5-antes-despues.png"});
await p.keyboard.press("Escape"); await p.waitForTimeout(400);
await p.click('#evbox [data-inc="f1"] [data-i="qmper"]'); await p.waitForTimeout(500); await p.screenshot({path:"ui-6-usar.png"});
await p.click('#asksi'); await p.waitForTimeout(1500); await p.screenshot({path:"ui-7-perimetro.png"});
console.log("perim", await p.evaluate(() => { const f = incFuego("f1"); return [f.perim, incGeom(f)?.g.c.length, incStats(f)?.area]; }));
await b.close();
