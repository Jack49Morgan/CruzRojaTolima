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
await p.waitForTimeout(800); await p.screenshot({path:"dialogo-umbrales.png"}); await p.click('#dlgf [data-v=ok]');
for (let i = 0; i < 90; i++) { await p.waitForTimeout(1000); const st = await p.evaluate(() => incQmEst.size); if (!st) break; if (i === 3) await p.screenshot({path:"ui-1-calculando.png"}); }
await p.waitForTimeout(2500);
console.log("quema", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema; return q && {...q, img:q.img?.length, c:q.c?.map(r => r.length)}; })));

p.on("framenavigated", fr => { if (fr === p.mainFrame()) console.log(tag, "NAVEGA", fr.url()); });
await p.evaluate(() => { addEventListener("beforeunload", () => console.log("UNLOAD", location.href)); document.addEventListener("click", e => console.log("CLICK en", e.target.outerHTML.slice(0, 160)), true); addEventListener("submit", e => console.log("SUBMIT", e.target.outerHTML.slice(0, 120)), true); });
const clic = async k => { await p.evaluate(k => document.querySelector(`#evbox [data-inc="f1"] [data-i="${k}"]`).scrollIntoView({block:"center"}), k); await p.waitForTimeout(300);
  const el = await p.$(`#evbox [data-inc="f1"] [data-i="${k}"]`); const bb = await el.boundingBox(); console.log(tag, "clic", k, Math.round(bb.x), Math.round(bb.y)); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); };
const estado = async t => console.log(tag, t, JSON.stringify(await p.evaluate(() => ({mapa:incVer.mapa, imgs:document.querySelectorAll(".leaflet-incqm-pane img").length,
  outline:document.querySelectorAll(".leaflet-incqm-pane path").length, perim:incFuego("f1").perim, perimOculto:incElemOculto(D().elementos.find(e => e.id === incFuego("f1").el) || {}), zoom:map.getZoom()}))));

console.log("USGS", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema; return [q.ha, q.sev, q.metodo.umbrales, q.metodo.usgs]; })));
const abrirQm = async () => { await p.evaluate(() => { const b = [...document.querySelectorAll('#evbox [data-inc="f1"] [data-i="qm"]')].at(-1); b.scrollIntoView({block:"center"}); b.click(); }); await p.waitForTimeout(800); };
await abrirQm();
await p.evaluate(() => { document.querySelector("#dlgb details").open = true; const i = document.querySelector("#qmu1"); i.value = "0,15"; i.dispatchEvent(new Event("input")); });
await p.waitForTimeout(300); await p.screenshot({path:"dialogo-umbrales-cambiados.png"});
await p.click('#dlgf [data-v=ok]');
for (let i = 0; i < 90; i++) { await p.waitForTimeout(1000); if (!(await p.evaluate(() => incQmEst.size))) break; }
await p.waitForTimeout(1500);
console.log("CUSTOM", JSON.stringify(await p.evaluate(() => { const q = incFuego("f1").quema; return [q.ha, q.sev, q.metodo.umbrales, q.metodo.usgs, q.metodo.clases, q.metodo.crecimiento]; })));
await p.evaluate(() => { const d = document.querySelector('#evbox [data-inc="f1"] .incqmmet'); d.open = true; document.querySelector('#evbox [data-inc="f1"] .incqm').scrollIntoView({block:"start"}); }); await p.waitForTimeout(600);
await p.screenshot({path:"tarjeta-umbrales.png"});
await abrirQm(); await p.evaluate(() => { document.querySelector("#dlgb details").open = true; }); await p.click("#qmusgs"); await p.waitForTimeout(300);
console.log("RESTAURAR", await p.evaluate(() => [1, 2, 3, 4].map(k => document.querySelector("#qmu" + k).value).join(" ") + " | " + document.querySelector("#qmuok").textContent));
}
for (const [base, tag] of [["http://localhost:8000/", "nuevo"]]) { try { await run(base, tag); } catch (e) { console.log(tag, "ERROR", e.message.slice(0, 300)); } }
await b.close();
