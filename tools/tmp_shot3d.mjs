import {chromium} from "playwright";
import fs from "node:fs";
fs.mkdirSync("shots3d", {recursive:true});
const b = await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
const log = [];
async function run(name, vp, lat, lon, z, base, mobile){
  const p = await b.newPage({viewport:vp, deviceScaleFactor:mobile ? 2 : 1, isMobile:!!mobile, hasTouch:!!mobile});
  p.on("console", m => log.push(`[${name}] ${m.type()}: ${m.text()}`)); p.on("pageerror", e => log.push(`[${name}] ERR ${e.message}`));
  await p.route("**/index.html", async r => { const res = await r.fetch(); let t = await res.text();
    t = t.replace('chart.umd.min.js"></script>', 'chart.umd.min.js"></script><script>L.Map.addInitHook(function(){ if (this.getContainer().id === "map") window.__m = this; });</script>');
    await r.fulfill({response:res, body:t}); });
  await p.goto("http://localhost:8080/index.html", {waitUntil:"load"});
  await p.waitForFunction(() => window.__m && window.Edif3D, null, {timeout:60000});
  if (base) await p.evaluate(v => localStorage.setItem("satTolima.base3d", v), base);
  await p.evaluate(([a, o, z]) => { document.getElementById("map").scrollIntoView(); __m.setView([a, o], z, {animate:false}); }, [lat, lon, z]);
  await p.waitForTimeout(3000);
  await p.screenshot({path:`shots3d/${name}-2d.png`});
  await p.click(".l3d a");
  await p.waitForTimeout(4000);
  await p.evaluate(() => new Promise(r => { const t = setTimeout(r, 25000); }));
  await p.screenshot({path:`shots3d/${name}-3d.png`});
  await p.close();
}
await run("ibague", {width:1400, height:850}, 4.4405, -75.2380, 16, "osm");
await run("ibague-claro", {width:1400, height:850}, 4.4405, -75.2380, 16, "claro");
await run("cajamarca-sat", {width:1400, height:850}, 4.4410, -75.4270, 16, "sat");
await run("ibague-movil", {width:390, height:844}, 4.4405, -75.2380, 16, "claro", true);
fs.writeFileSync("shots3d/log.txt", log.join("\n"));
await b.close();
