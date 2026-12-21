import {chromium} from "playwright";
const b = await chromium.launch(); const ctx = await b.newContext({viewport:{width:1500, height:900}, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"});
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p); await cdp.send("Page.enable");
cdp.on("Page.frameRequestedNavigation", e => console.log("NAVREQ", e.reason, e.disposition, e.url));
cdp.on("Page.frameScheduledNavigation", e => console.log("NAVSCHED", e.reason, e.url));
p.on("console", m => { const t = m.text(); if (!/tile|404|Failed to load/i.test(t)) console.log("[page]", t.slice(0, 300)); });
p.on("pageerror", e => console.log("[pageerror]", e.message));
const stub = `
;(() => { const chain = new Proxy(function(){}, {get:(t, k) => k === "then" ? (ok => ok({data:null, error:{message:"prueba sin nube"}})) : () => chain, apply:() => chain});
  const fake = {from:() => chain, rpc:async () => ({data:true, error:null}), storage:{from:() => ({createSignedUrls:async () => ({data:[], error:null}), upload:async () => ({error:null}), remove:async () => ({})})},
    channel:() => ({on(){return this;}, subscribe(){return this;}}), removeChannel(){}, auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};}}};
  Object.assign(IncStore, {remote:true, client:fake, ready:async () => {}, user:() => "prueba@cruzroja", handle:() => "Prueba", esJack:async () => true, esAdmin:() => true, onChange:() => {}, list:async () => [], get:async () => null}); })();`;
await p.route(/incstore\.js/, async r => { const resp = await r.fetch(); r.fulfill({response:resp, body:(await resp.text()) + stub}); });
async function run(base, tag){
await p.goto(base + "operativo.html?modo=incendios");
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
await p.waitForTimeout(800); await p.click('#dlgf [data-v=ok]');
for (let i = 0; i < 90; i++) { await p.waitForTimeout(1000); const st = await p.evaluate(() => incQmEst.size); if (!st) break; if (i === 3) await p.screenshot({path:"ui-1-calculando.png"}); }
await p.waitForTimeout(2500);
console.log("quema", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema; return q && {...q, img:q.img?.length, c:q.c?.map(r => r.length)}; })));

await p.evaluate(() => { const m = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "–" || b.textContent.trim() === "—"); }); await p.addStyleTag({content:".leaflet-control .firms,.leaflet-control:has(.firms){display:none!important}"});
const shot = async (n, sel) => { await p.waitForTimeout(1200); await p.screenshot({path:n}); };
console.log("PARTES", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema, P = incQmPartes(q); return {ha:q.ha, n:q.c.length, haPri:P.haPri, haOtros:P.haOtros}; })));
// severity on + zoom
await p.evaluate(() => { const b = document.querySelector('#evbox [data-inc="f1"] [data-i="qmver"]'); b.click(); }); await p.waitForTimeout(800);
await p.evaluate(() => { const q = incFuego("f1").quema; map.fitBounds(L.latLngBounds(q.b).pad(.05)); }); await shot("p186-1-severidad-antes-perimetro.png");
// usar como perímetro
await p.evaluate(() => document.querySelector('#evbox [data-inc="f1"] [data-i="qmper"]').click()); await p.waitForTimeout(700);
await p.screenshot({path:"p186-2-confirmar.png"}); await p.click('#asksi'); await p.waitForTimeout(1000);
await p.evaluate(() => { const b = document.querySelector('#evbox [data-inc="f1"] [data-i="qmver"]'); if (!incQmVer.has("f1")) b.click(); const q = incFuego("f1").quema; map.fitBounds(L.latLngBounds(q.b).pad(.05)); });
console.log("DESPUES", JSON.stringify(await p.evaluate(() => ({perim:incFuego("f1").perim, paths:document.querySelectorAll(".leaflet-incqm-pane path").length, imgs:document.querySelectorAll(".leaflet-incqm-pane img").length,
  texto:document.querySelector('#evbox [data-inc="f1"] .incqm')?.innerText.slice(0, 900)}))));
await shot("p186-3-mapa-perimetro.png");
await p.evaluate(() => { const d = document.querySelector('#evbox [data-inc="f1"] .incqmmet'); d.open = true; document.querySelector('#evbox [data-inc="f1"] .incqm').scrollIntoView({block:"start"}); }); await shot("p186-4-tarjeta.png");
await p.evaluate(() => document.querySelector('#evbox [data-inc="f1"] .incqmmet').scrollIntoView({block:"start"})); await shot("p186-5-metodologia.png");
console.log("MET", JSON.stringify(await p.evaluate(() => incQmMet(incFuego("f1").quema).filter(([k]) => /Clases incluidas|Partes|Perímetro/.test(k)))));
}
for (const [base, tag] of [["http://localhost:8000/", "nuevo"]]) { try { await run(base, tag); } catch (e) { console.log(tag, "ERROR", e.message.slice(0, 300)); } }
await b.close();
