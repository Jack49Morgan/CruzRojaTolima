import {chromium} from "playwright";
const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1640, height:440}, userAgent:"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"});
p.on("console", m => console.log("[page]", m.text().slice(0, 300)));
await p.goto("http://localhost:8000/tools/tmp/quema-prueba.html");
import fs from "fs"; const casos = JSON.parse(fs.readFileSync(process.env.GITHUB_WORKSPACE + "/tools/tmp/casos.json", "utf8"));
for (const [k, c] of casos.entries()) {
  try { const r = await p.evaluate(a => window.prueba(...a), c); console.log(c[0], JSON.stringify(r)); await p.screenshot({path:`quema-${k}-${c[0]}.png`}); }
  catch (e) { console.log(c[0], "ERROR", e.message.slice(0, 500)); }
  await p.evaluate(() => document.querySelectorAll("img").forEach(i => i.remove()));
}
await b.close();
