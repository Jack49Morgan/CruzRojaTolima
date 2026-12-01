// Imágenes satelitales de emergencia: draws open disaster imagery (Vantor Open Data, Planet Disaster Data) on the
// Leaflet map straight from the cloud-optimized GeoTIFFs where they are published, without a tile server.
// Each map tile reads only the window it needs, from the overview that fits the zoom, and reprojects it
// (the images come in latitude/longitude, UTM or Web Mercator) to the map's Web Mercator with a grid of control points.
// Needs Leaflet; loads geotiff.js and proj4 from vendor/ the first time an image is shown. Used by index.html.
// © 2026 Cruz Roja Colombiana, Seccional Tolima.
"use strict";

window.ImgSat = (() => {
  let libs = null;
  const loadJs = src => new Promise((ok, bad) => { const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => bad(new Error("No cargó " + src)); document.head.appendChild(s); });
  const ready = () => libs ||= Promise.all([window.GeoTIFF || loadJs("vendor/geotiff-2.1.3/geotiff.js"),
    window.proj4 || loadJs("vendor/proj4-2.15.0/proj4.js")]).catch(e => { libs = null; throw e; });

  // ---------- one COG: its levels and how to turn lon/lat into its pixels ----------
  const cogs = new Map();
  function projOf(epsg){
    if (epsg === 4326 || epsg === 4269 || epsg === 4686) return null;   // already lon/lat
    if (epsg === 3857 || epsg === 900913) return "EPSG:3857";
    if (epsg >= 32601 && epsg <= 32660) return `+proj=utm +zone=${epsg - 32600} +datum=WGS84 +units=m +no_defs`;
    if (epsg >= 32701 && epsg <= 32760) return `+proj=utm +zone=${epsg - 32700} +south +datum=WGS84 +units=m +no_defs`;
    throw new Error(`Proyección EPSG:${epsg} no soportada`);
  }
  function openCog(url){
    if (cogs.has(url)) return cogs.get(url);
    const p = (async () => {
      const tiff = await GeoTIFF.fromUrl(url, {allowFullFile:false, cacheSize:200});
      const n = await tiff.getImageCount(), levels = [];
      for (let i = 0; i < n; i++) levels.push(await tiff.getImage(i));
      const im = levels[0], gk = im.getGeoKeys() || {};
      const epsg = gk.ProjectedCSTypeGeoKey || gk.GeographicTypeGeoKey || 4326;
      const def = projOf(epsg), fwd = def ? proj4("EPSG:4326", def).forward : p => p;
      const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
      const nd = im.getGDALNoData(), spp = im.getSamplesPerPixel(), ycc = im.fileDirectory.PhotometricInterpretation === 6;
      // masks and overviews with fewer bands are skipped
      const lv = levels.filter(l => l.getSamplesPerPixel() === spp && !(l.fileDirectory.NewSubfileType & 4))
        .map(l => ({im:l, f:im.getWidth() / l.getWidth(), w:l.getWidth(), h:l.getHeight()}));
      // JPEG in YCbCr (some Vantor images) is read through readRGB, which converts it; its black edges are only near-black
      return {W:im.getWidth(), H:im.getHeight(), lv, spp: ycc ? 3 : spp, ycc, nd: nd == null ? 0 : nd, tol: ycc || im.fileDirectory.Compression === 7 ? 6 : 0,
        // lon/lat -> full-resolution pixel (col, row)
        px: (lon, lat) => { const [x, y] = fwd([lon, lat]); return [(x - ox) / rx, (y - oy) / ry]; }};
    })();
    p.catch(() => cogs.delete(url));
    cogs.set(url, p);
    return p;
  }

  // ---------- the map layer ----------
  const G = 8;          // control points per tile side (G+1 x G+1); enough for UTM and lat/lon inside 256 px
  function layer(items, opts = {}){
    const L_ = L.GridLayer.extend({
      createTile(coords, done){
        const c = document.createElement("canvas"); c.width = c.height = 256;
        draw(this, c, coords).then(() => done(null, c), e => { opts.onError?.(e); done(null, c); });
        return c;
      }
    });
    const gl = new L_({tileSize:256, pane:opts.pane, opacity:opts.opacity ?? 1, maxNativeZoom:22, maxZoom:22,
      updateWhenZooming:false, keepBuffer:1, attribution:opts.attribution});
    gl._items = items;
    return gl;
  }

  async function draw(gl, canvas, coords){
    await ready();
    const map = gl._map; if (!map) return;
    const z = coords.z, nw = coords.scaleBy({x:256, y:256});
    const ll = (x, y) => map.unproject(L.point(nw.x + x, nw.y + y), z);
    const a = ll(0, 0), b = ll(256, 256);
    const tb = [a.lng, b.lat, b.lng, a.lat];
    const hits = gl._items.filter(it => !(it.bbox[2] < tb[0] || it.bbox[0] > tb[2] || it.bbox[3] < tb[1] || it.bbox[1] > tb[3]));
    if (!hits.length) return;
    // lon/lat of the control grid (shared by all images on this tile)
    const grid = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const p = ll(i * 256 / G, j * 256 / G); grid.push([p.lng, p.lat]); }
    const ctx = canvas.getContext("2d"), out = ctx.createImageData(256, 256), od = out.data;
    let any = false;
    for (const it of hits) {
      let cog; try { cog = await openCog(it.cog); } catch (e) { gl.fire("cogerror", {item:it, error:e}); continue; }
      if (gl._map !== map) return;
      const pg = grid.map(([lon, lat]) => cog.px(lon, lat));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pg) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0 || y1 < 0 || x0 > cog.W || y0 > cog.H) continue;
      // overview: the coarsest one that still has at least one source pixel per screen pixel
      const need = Math.max(x1 - x0, y1 - y0) / 256;
      let lev = cog.lv[0];
      for (const l of cog.lv) if (l.f <= need * 1.01 && l.f > lev.f) lev = l;
      const f = lev.f;
      const wx0 = Math.max(0, Math.floor(x0 / f) - 1), wy0 = Math.max(0, Math.floor(y0 / f) - 1);
      const wx1 = Math.min(lev.w, Math.ceil(x1 / f) + 1), wy1 = Math.min(lev.h, Math.ceil(y1 / f) + 1);
      if (wx1 <= wx0 || wy1 <= wy0) continue;
      let r;
      try { const o = {window:[wx0, wy0, wx1, wy1], interleave:true}; r = await (cog.ycc ? lev.im.readRGB(o) : lev.im.readRasters(o)); }
      catch (e) { gl.fire("cogerror", {item:it, error:e}); continue; }
      if (gl._map !== map) return;
      const ww = wx1 - wx0, wh = wy1 - wy0, spp = cog.spp, nd = cog.nd, tl = cog.tol, alpha = spp >= 4;
      for (let py = 0; py < 256; py++) {
        const gy = py / 256 * G, j = Math.min(G - 1, Math.floor(gy)), ty = gy - j;
        for (let qx = 0; qx < 256; qx++) {
          const gx = qx / 256 * G, i = Math.min(G - 1, Math.floor(gx)), tx = gx - i;
          const p00 = pg[j * (G + 1) + i], p10 = pg[j * (G + 1) + i + 1], p01 = pg[(j + 1) * (G + 1) + i], p11 = pg[(j + 1) * (G + 1) + i + 1];
          const sx = (p00[0] * (1 - tx) + p10[0] * tx) * (1 - ty) + (p01[0] * (1 - tx) + p11[0] * tx) * ty;
          const sy = (p00[1] * (1 - tx) + p10[1] * tx) * (1 - ty) + (p01[1] * (1 - tx) + p11[1] * tx) * ty;
          const cx = Math.floor(sx / f) - wx0, cy = Math.floor(sy / f) - wy0;
          if (cx < 0 || cy < 0 || cx >= ww || cy >= wh) continue;
          const k = (cy * ww + cx) * spp, R = r[k], Gg = r[k + 1], B = r[k + 2];
          if (alpha ? r[k + 3] === 0 : (Math.abs(R - nd) <= tl && Math.abs(Gg - nd) <= tl && Math.abs(B - nd) <= tl)) continue;
          const o = (py * 256 + qx) * 4;
          od[o] = R; od[o + 1] = Gg; od[o + 2] = B; od[o + 3] = 255; any = true;
        }
      }
    }
    if (any) ctx.putImageData(out, 0, 0);
  }

  return {layer, ready};
})();
