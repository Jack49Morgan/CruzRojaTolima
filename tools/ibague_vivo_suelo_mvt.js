// Ibagué Vivo: painted ground and fallen petals of the whole city as vector tiles (Jack 2026-12-22, fast loading like Living DC).
// Before, the page downloaded sueloN.json of every nearby comuna (up to 3.7 MB each) and handed MapLibre all of it again each
// time a comuna came in. Vector tiles are read by MapLibre itself, off the main thread, only for the part on screen.
//
//   npm i --prefix /tmp/mvt geojson-vt@4 vt-pbf@3
//   NODE_PATH=/tmp/mvt/node_modules node tools/ibague_vivo_suelo_mvt.js
//
// Reads data/ibague-vivo/sueloN.json (tools/ibague_vivo_suelo.py), arbolesN.bin + comunaN.json (trees in flower), writes
// data/ibague-vivo/s/{z}/{x}/{y}.pbf, z12-16 (the page over-zooms z16), gzip-compressed (GitHub Pages does not compress .pbf;
// the page unzips them in its ivs:// protocol), layers:
//   suelo   polygons, k = lote | verde | parque | bosque | agua, v = 0-3 (lot shade); lots only from z14
//   petalos (z16 only) points under each tree of a flowering species, g = flowering group (colours and months: FLORES in ivciudad.js)
// The petals are a dozen or more random points inside each crown, as ivciudad.js made them before.
const fs = require("fs"), zlib = require("zlib"), geojsonvt = (m => m.default || m)(require("geojson-vt")), vtpbf = require("vt-pbf");
const DAT = "data/ibague-vivo/", OUT = DAT + "s/", KY = 110574, ZMIN = 12, ZMAX = 16;
const FLORES_C = {1:1, 2:1, 3:1, 4:1, 5:1, 6:1, 7:1, 8:1, 9:1, 10:1, 11:1};
const suelo = [], petalos = [];
for (let n = 1; n <= 13; n++) {
  for (const f of JSON.parse(fs.readFileSync(`${DAT}suelo${n}.json`)).features) suelo.push({type:"Feature", properties:{k:f.properties.k, v:f.properties.v | 0}, geometry:f.geometry});
  const d = JSON.parse(fs.readFileSync(`${DAT}comuna${n}.json`)), KX = 111320 * Math.cos(d.o[1] * Math.PI / 180);
  const b = fs.readFileSync(`${DAT}arboles${n}.bin`), cnt = b.readUInt32LE(28);
  const A = new Float32Array(b.buffer.slice(b.byteOffset + 32, b.byteOffset + 32 + cnt * 28));
  let sd = 1; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < A.length; k += 7) {
    const [x, y, , , , r, cod] = A.subarray(k, k + 7), forma = cod % 10, g = Math.floor(cod / 100);
    if (!FLORES_C[g] || forma === 5 || forma === 6) continue;
    const R = Math.max(1.2, Math.min(r * 1.15, 9)), np = Math.round(12 + R * 5);
    for (let q = 0; q < np; q++) { const a = rnd() * 2 * Math.PI, rr = R * Math.sqrt(rnd()) * (.4 + .6 * rnd());
      petalos.push({type:"Feature", properties:{g}, geometry:{type:"Point", coordinates:[+(d.o[0] + (x + Math.cos(a) * rr) / KX).toFixed(7), +(d.o[1] + (y + Math.sin(a) * rr) / KY).toFixed(7)]}}); }
  }
  console.log(`comuna ${n}: ${suelo.length} suelo, ${petalos.length} pétalos`);
}
const opt = {maxZoom:ZMAX, indexMaxZoom:ZMAX, indexMaxPoints:0, tolerance:2, extent:4096, buffer:64};
const S = geojsonvt({type:"FeatureCollection", features:suelo}, opt), S0 = geojsonvt({type:"FeatureCollection", features:suelo.filter(f => f.properties.k !== "lote")}, opt), P = geojsonvt({type:"FeatureCollection", features:petalos}, {...opt, tolerance:0});
fs.rmSync(OUT, {recursive:true, force:true});
let nt = 0, bytes = 0;
const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
for (let z = ZMIN; z <= ZMAX; z++) {
  for (let x = lon2x(-75.33, z); x <= lon2x(-75.08, z); x++) for (let y = lat2y(4.52, z); y <= lat2y(4.38, z); y++) {
    const ts = (z >= 14 ? S : S0).getTile(z, x, y), tp = z >= 16 ? P.getTile(z, x, y) : null, L = {};
    if (ts && ts.features.length) L.suelo = ts;
    if (tp && tp.features.length) L.petalos = tp;
    if (!Object.keys(L).length) continue;
    const buf = zlib.gzipSync(Buffer.from(vtpbf.fromGeojsonVt(L, {version:2})), {level:9});
    fs.mkdirSync(`${OUT}${z}/${x}`, {recursive:true}); fs.writeFileSync(`${OUT}${z}/${x}/${y}.pbf`, buf); nt++; bytes += buf.length;
  }
}
console.log(`${nt} teselas, ${(bytes / 1e6).toFixed(1)} MB`);
