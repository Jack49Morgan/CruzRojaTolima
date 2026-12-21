import {chromium} from "playwright";
import fs from "fs";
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
const W = ms => p.waitForTimeout(ms);
const ev = (fn, a) => p.evaluate(fn, a);
const log = async (t, fn, a) => { try { console.log("##", t, JSON.stringify(await p.evaluate(fn, a))); } catch (e) { console.log("##", t, "ERROR", e.message.slice(0, 300)); } };
const clicI = async (fid, k, last) => ev(([fid, k, last]) => { const bs = [...document.querySelectorAll(`#evbox [data-inc="${fid}"] [data-i="${k}"]`)]; const x = last ? bs.at(-1) : bs[0]; if (!x) throw new Error("no hay " + k); x.scrollIntoView({block:"center"}); x.click(); }, [fid, k, last]);
try {
await p.goto("http://localhost:8000/operativo.html?modo=incendios"); await W(5000);
const pts = JSON.parse(fs.readFileSync(process.env.GITHUB_WORKSPACE + "/tools/tmp/casos.json", "utf8"))[1][1];
await ev(pts => { const d = D(); const ring = [];
  pts.forEach(q => { for (let a = 0; a < 12; a++) { const t = a * Math.PI / 6; ring.push([q[0] + 260 * Math.sin(t) / 110540, q[1] + 260 * Math.cos(t) / 111000]); } });
  const c = incHull(ring); d.elementos.push({id:"el1", cat:"perincendio", g:{t:"pg", c}, nombre:"Cerro Pacandé prueba"});
  d.monitoreo.incendios.push({id:"f1", n:"Cerro Pacandé prueba", est:"extinguido", el:"el1", perim:"focos", creado:"2026-12-15T17:51:00Z", ext:"2026-12-16T23:00:00Z", p:pts[0], ups:[]});
  d.monitoreo.incendios.push({id:"f2", n:"Activo prueba", est:"activo", creado:"2026-12-15T17:51:00Z", p:pts[0], ups:[]});
  d.monitoreo.incendios.push({id:"f3", n:"Controlado prueba", est:"controlado", creado:"2026-12-15T17:51:00Z", p:[4.2, -75.0], ups:[]});
  save(true); drawElems(); incDraw(); map.fitBounds(L.latLngBounds(c).pad(1.5)); }, pts);
await W(2500);
// 1 counts + detections by window
await log("conteo", () => document.querySelector("#evbox .incconteo")?.innerText);
const ventana = async t => { await ev(t => { const x = [...document.querySelectorAll(".firms button, .firms .btn, .firms [data-a]")].find(y => y.textContent.trim() === t); if (!x) throw new Error("sin boton " + t); x.click(); }, t); await W(2500); };
for (const t of ["7 días", "1 h"]) { try { await ventana(t); } catch (e) { console.log("ventana", t, e.message); }
  await log("det " + t, () => { const d = document.querySelector('#evbox [data-inc="f1"] details[data-det]'); return {sum:d?.querySelector("summary")?.innerText, txt:d?.innerText.slice(0, 300)}; }); }
await p.screenshot({path:"r-1-ventana-1h.png"});
await ev(() => document.querySelector('#evbox [data-inc="f1"] [data-i="dett"]')?.click()); await W(600);
await log("det todas", () => document.querySelector('#evbox [data-inc="f1"] details[data-det]')?.innerText.slice(0, 200));
await ventana("7 días");
// 2 widen
await ev(() => document.querySelector('#evbox [data-i="ancho"]').click()); await W(800);
await log("ancho", () => ({w:document.querySelector("#evbox").getBoundingClientRect().width, btn:document.querySelector('#evbox [data-i="ancho"]').textContent}));
await ev(() => document.querySelector('#evbox [data-inc="f1"]').scrollIntoView({block:"start"})); await W(400);
await p.screenshot({path:"r-2-ancha.png"});
// drag the edge
const h = await p.$("#evbox .incres"); const bb = await h.boundingBox();
await p.mouse.move(bb.x + 4, bb.y + 300); await p.mouse.down(); await p.mouse.move(bb.x - 150, bb.y + 300, {steps:8}); await p.mouse.up(); await W(800);
await log("arrastre", () => ({w:document.querySelector("#evbox").getBoundingClientRect().width, ls:localStorage.getItem("satInc.ancho")}));
// 3 área quemada
await clicI("f1", "qm", true); await W(800); await p.click('#dlgf [data-v=ok]');
for (let i = 0; i < 120; i++) { await W(1000); if (!(await ev(() => incQmEst.size))) break; }
await W(1500);
await log("quema", () => { const q = incFuego("f1").quema; return q && {ha:q.ha, n:q.c?.length}; });
// compare
await clicI("f1", "qmcomp"); await W(800);
await ev(() => { const r = document.querySelector("#qmcr"); r.value = 35; r.dispatchEvent(new Event("input")); }); await W(400);
await p.screenshot({path:"r-3-comparar.png"});
await log("comparar", () => ({clip:document.querySelector("#dlg .qd")?.style.clipPath, imgs:document.querySelectorAll("#dlg .incqmcomp img").length}));
await ev(() => document.querySelector("#dlg").close()); await W(300);
// usar como perímetro, then quitar
await clicI("f1", "qmper"); await W(600); await p.click("#asksi"); await W(1200);
await log("perim quema", () => ({perim:incFuego("f1").perim, prev:!!incFuego("f1").perimPrev, btn:!!document.querySelector('#evbox [data-inc="f1"] [data-i="qmperq"]'), auto:!!document.querySelector('#evbox [data-inc="f1"] [data-i="auto"]')}));
await clicI("f1", "qmperq"); await W(1200);
await log("quitar", () => ({perim:incFuego("f1").perim, area:Math.round(OpUtil.area(incGeom(incFuego("f1")).g.c) / 1e4), toast:document.querySelector(".toast,#toast")?.innerText, ups:incFuego("f1").ups.slice(0, 2).map(u => u.txt)}));
// again quema → Recalcular desde focos
await clicI("f1", "qmper"); await W(600); await p.click("#asksi"); await W(1000);
await clicI("f1", "auto"); await W(1200);
await log("recalcular desde focos", () => ({perim:incFuego("f1").perim, ups:incFuego("f1").ups[0].txt}));
// with no focos loaded: prev perimeter
await clicI("f1", "qmper"); await W(600); await p.click("#asksi"); await W(1000);
await ev(() => { window._g = incGrupo; incGrupo = () => []; }); await clicI("f1", "auto"); await W(1200); await ev(() => { incGrupo = window._g; });
await log("sin focos → anterior", () => ({perim:incFuego("f1").perim, ups:incFuego("f1").ups[0].txt}));
// 4 sin información
await clicI("f1", "qmsi"); await W(800);
await ev(() => document.querySelector('#evbox [data-inc="f1"] .incqm').scrollIntoView({block:"start"})); await W(400);
await p.screenshot({path:"r-4-sin-informacion.png"});
await log("SI", () => ({si:incFuego("f1").quemaSI, txt:document.querySelector('#evbox [data-inc="f1"] .incqm').innerText.slice(0, 400)}));
await clicI("f1", "qmsi"); await W(500);
await log("SI quitado", () => ({si:incFuego("f1").quemaSI?.si, txt:document.querySelector('#evbox [data-inc="f1"] .incqm').innerText.slice(0, 120)}));
// 5 imágenes (active fire)
await ev(() => { const f = incFuego("f2"); f.el = "el1"; incDraw(); });
await clicI("f2", "serie"); await W(1500); await p.screenshot({path:"r-5-imagenes-cargando.png"});
for (let i = 0; i < 240; i++) { await W(1000); if (!(await ev(() => incSerie.get("f2")?.est))) break; }
await W(1000); await p.screenshot({path:"r-6-imagenes.png"});
await log("serie", () => { const c = incSerie.get("f2"); return {err:c.err, desde:c.desde, hasta:c.hasta, total:c.res?.total, n:c.res?.escenas.length, esc:c.res?.escenas.map(e => [e.fecha, e.hora, e.sat, e.visto, e.tc.length, e.swir.length]), notas:c.res?.notas}; });
await ev(() => { document.querySelector("#dlgb").scrollTop = 600; }); await W(400); await p.screenshot({path:"r-7-imagenes-abajo.png"});
await ev(() => { incLS("ancho", 310); incDraw(); map.invalidateSize(); }); await p.addStyleTag({content:".leaflet-control:has(.firms){display:none!important}"}); await W(500); await ev(() => { const fs = [...document.querySelectorAll('#dlgb [data-sr="swir"]')]; fs[1]?.click(); }); await W(2000); await ev(() => incDraw()); await W(800);
await p.screenshot({path:"r-8-swir-en-mapa.png"});
await log("mapa", () => ({imgs:document.querySelectorAll(".leaflet-incqm-pane img").length, dlg:document.querySelector("#dlg").open}));
} catch (e) { console.log("ERROR", e.message.slice(0, 500)); await p.screenshot({path:"r-error.png"}); }
await b.close();
