// Shared copy of the tablero's IDEAM station table, for when datos.gov.co is down.
// Opens index.html (served from the checkout) in headless Chromium, waits until the page has loaded the stations from
// datos.gov.co (it then saves them in localStorage "sat-tolima-estaciones-v1", see saveStations() in index.html),
// and writes that JSON to the file given as argument. Exits 1 without writing when datos.gov.co did not answer,
// so the workflow keeps the last good copy. Usage: node tools/estaciones_copia.mjs http://localhost:8000/ out.json
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const [base, out] = process.argv.slice(2);
const t0 = Date.now();
const b = await chromium.launch();
try {
  const p = await b.newPage();
  await p.goto(base + "index.html?copia=1", { waitUntil: "domcontentloaded", timeout: 60e3 });
  const txt = await p.waitForFunction(t0 => {
    const c = localStorage.getItem("sat-tolima-estaciones-v1");
    if (c && JSON.parse(c).at >= t0) return c;
    return /no responde|No se pudieron/.test(document.getElementById("status")?.textContent || "") ? "ERR" : null;
  }, t0, { timeout: 240e3, polling: 2000 });
  const c = await txt.jsonValue();
  if (c === "ERR") { console.log("datos.gov.co no respondió:", await p.$eval("#status", e => e.textContent.slice(0, 200))); process.exit(1); }
  const j = JSON.parse(c);
  writeFileSync(out, c);
  console.log(`${j.stations.length} estaciones, último dato ${j.latest}`);
} finally { await b.close(); }
