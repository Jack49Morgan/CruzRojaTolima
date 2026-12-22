const G = "https://maps.effis.emergency.copernicus.eu/gwis";
for (const c of ["ms:all.hs.query", "ms:modis.hs.query", "ms:viirs.hs.query"]) {
  const u = G + "?service=WFS&version=2.0.0&request=GetFeature&typeNames=" + c + "&bbox=3.60,-75.42,3.69,-75.33,urn:ogc:def:crs:EPSG::4326&count=2000";
  const t = await (await fetch(u)).text();
  const m = t.split("<wfs:member>").slice(1);
  console.log("##", c, m.length, "first member raw:", m[0]?.slice(0, 1500));
  const rows = m.map(x => x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter(x => /2026-12-1[3-7]/.test(x));
  console.log("## dic", c, rows.length + "\n" + rows.join("\n"));
}
// time filter test: does the service accept a date filter?
const f = G + "?service=WFS&version=2.0.0&request=GetFeature&typeNames=ms:all.hs.query&bbox=2.7,-76.3,5.5,-73.8,urn:ogc:def:crs:EPSG::4326&count=5&outputFormat=geojson";
const r = await fetch(f); console.log("## geojson", r.status, r.headers.get("content-type"), r.headers.get("access-control-allow-origin"), (await r.text()).slice(0, 800));
