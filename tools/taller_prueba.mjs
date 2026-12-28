// Opens taller.html in Chromium and runs, with the real Python of the browser, every lesson, suggested change, challenge and library example.
// Use, from the repository, with the site served on a port:  node tools/taller_prueba.mjs http://localhost:8123 [folder for the pictures]
import {createRequire} from "node:module"; import fs from "node:fs";
const {chromium} = createRequire(import.meta.url)("playwright"), [base, sal] = process.argv.slice(2);
const b = await chromium.launch(), p = await (await b.newContext({viewport:{width:1300, height:900}})).newPage(); let bad = 0, bytes = 0, reqs = [];
p.on("pageerror", e => { bad++; console.log("page error:", e.message); });
p.on("requestfinished", async r => { if (/jsdelivr|pythonhosted/.test(r.url())) { const s = await r.sizes().catch(() => null); if (s) { bytes += s.responseBodySize; reqs.push(r.url().split("/").pop()); } } });
// PyPI is asked from Node, which trusts the certificates of a company or cloud proxy when NODE_EXTRA_CA_CERTS says so
await p.context().route(/https:\/\/(pypi\.org|files\.pythonhosted\.org)\//, async r => { try { const q = await fetch(r.request().url(), {headers:{accept:r.request().headers().accept || "*/*"}}), body = Buffer.from(await q.arrayBuffer()); await r.fulfill({status:q.status, headers:{"content-type":q.headers.get("content-type") || "", "access-control-allow-origin":"*"}, body}); } catch { await r.abort(); } });
await p.goto(base + "/taller.html?solo=1"); await p.waitForSelector(".code");
const run = async (name, code) => { const t = Date.now(), b0 = bytes; if (code != null) await p.fill("[data-ed] textarea", code); await p.click("[data-run]"); await p.waitForFunction(() => !document.querySelector("[data-run]").disabled, null, {timeout:240000});
  const r = await p.evaluate(() => ({err:document.querySelector("[data-err]").hidden ? "" : document.querySelector("[data-err]").innerText, say:document.querySelector(".run [role=status]").textContent, imgs:document.querySelectorAll(".shot img[src^=data]").length, frame:!!document.querySelector(".shot iframe"), out:document.querySelector(".out").textContent}));
  if (r.err) bad++; console.log(r.err ? "FAIL" : "ok  ", name.padEnd(46), `${((Date.now() - t) / 1000).toFixed(1)} s, ${((bytes - b0) / 1e6).toFixed(1)} MB`, `${r.imgs} img${r.frame ? " + interactive" : ""}`, r.err.replace(/\n/g, " ")); if (sal) { fs.mkdirSync(sal, {recursive:true}); await p.waitForTimeout(r.frame ? 4000 : 50); await p.locator(".right").screenshot({path:`${sal}/${name.replace(/\W+/g, "-")}.png`}); } return r; };
const LL = await p.evaluate(() => fetch("data/taller/lecciones.json").then(r => r.json()));
for (const L of LL) { await p.evaluate(h => { location.hash = h; }, L.id); await p.waitForSelector("[data-m=edit]"); await p.waitForFunction(t => document.querySelector("h2").textContent === t, L.title); await p.click("[data-m=edit]"); const r = await run(L.id);
  const want = L.steps.map(s => s.out).filter(Boolean).join("\n"); if (r.out !== want) { bad++; console.log("   prints something different:", r.out.slice(0, 300)); }
  for (const t of [...L.tries, {...L.challenge, label:"challenge"}]) { const q = await run(`${L.id} ${t.label}`, t.code); if (q.out !== t.out) { bad++; console.log("   prints something different"); } } }
await p.evaluate(() => { location.hash = "libraries"; }); await p.waitForSelector(".libs");
for (const l of await p.evaluate(() => TALLER_LIBRERIAS.groups.flatMap(g => g[1]))) { const r = await run("library " + l.n, l.code); if (r.out) console.log(r.out.split("\n").slice(0, 6).map(x => "        " + x).join("\n")); }
for (const n of ["windrose", "torch", "tensorflow", "pygmt", "cfgrib", "no-existe-esta-libreria"]) { await p.evaluate(() => { document.querySelector(".addlib").closest("details").open = true; }); await p.fill(".addlib input", n); await p.click(".addlib button"); await p.waitForFunction(() => !document.querySelector(".addlib button").disabled, null, {timeout:120000}); console.log("add", n, "→", await p.textContent("[data-add]")); }
console.log(`${(bytes / 1e6).toFixed(1)} MB downloaded in all; ${bad} problems`); await b.close(); process.exit(bad ? 1 : 0);
