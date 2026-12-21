import {chromium} from "playwright";
const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1300, height:500}, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"});
p.on("console", m => console.log("[page]", m.text().slice(0, 300)));
await p.goto("http://localhost:8000/tools/tmp/quema-prueba.html");
const casos = [["s2", [5.065, -73.875], "2024-01-22", "2024-01-30"], ["landsat", [5.065, -73.875], "2024-01-22", "2024-01-30"], ["auto", [5.065, -73.875], "2024-01-22", "2024-01-30"]];
for (const [k, c] of casos.entries()) {
  try { const r = await p.evaluate(a => window.prueba(...a), c); console.log(c[0], JSON.stringify(r)); await p.screenshot({path:`quema-${k}-${c[0]}.png`}); }
  catch (e) { console.log(c[0], "ERROR", e.message.slice(0, 500)); }
  await p.evaluate(() => document.querySelectorAll("img").forEach(i => i.remove()));
}
await b.close();
