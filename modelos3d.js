// Modelos 3D de dron por evento (Supabase): lista, subida con barra de progreso, enlaces externos,
// y las notas/mediciones guardadas sobre cada modelo. Necesita incstore.js (IncStore.client).
// Tablas y bucket: supabase/modelos3d.sql. Visor: modelo3d.html?id=<modelo>.
const M3D_BUCKET = "modelos3d";
const M3D_MAX_MB = 50;   // plan gratis de Supabase: 50 MB por archivo (en Pro se puede subir)
const M3D_FORMATOS = {   // extensión -> [formato, descripción]
  glb:["glb", "Malla con textura (GLB)"], gltf:["gltf", "Malla glTF"], obj:["obj", "Malla OBJ"], ply:["ply", "Malla o nube PLY"],
  las:["las", "Nube de puntos LAS"], laz:["laz", "Nube de puntos LAZ"], zip:["zip", "Paquete ZIP (OBJ + texturas, glTF…)"],
};
const M3D = (() => {
  const sb = () => IncStore.client;
  const ok = ({data, error}) => { if (error) throw new Error(error.message || String(error)); return data; };
  const ext = n => (String(n).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
  const who = () => IncStore.handle() || IncStore.user();
  const safe = n => (n || "modelo").normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80);
  // turn share links into direct downloads where the host allows it (Dropbox does; Google Drive usually blocks other sites)
  const directUrl = u => {
    let m;
    if (/dropbox\.com/.test(u)) return u.replace(/^https:\/\/(www\.)?dropbox\.com/, "https://dl.dropboxusercontent.com").replace(/[?&]dl=0/, "").replace(/[?&]raw=1/, "");
    if ((m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/.*[?&]id=([\w-]+)/)))
      return `https://drive.usercontent.google.com/download?id=${m[1]}&export=download&confirm=t`;
    return u;
  };
  const linkFormat = u => /sketchfab\.com/.test(u) ? "sketchfab" : (M3D_FORMATOS[ext(u.split(/[?#]/)[0])] || ["enlace"])[0];
  // several files picked at once (an .obj with its .mtl and textures) are packed into one ZIP here
  const pack = async files => {
    const {zipSync} = await import("./vendor/three-0.170.0/addons/libs/fflate.module.js");
    const entries = {};
    for (const f of files) entries[f.name] = [new Uint8Array(await f.arrayBuffer()), {level:/\.(jpe?g|png|webp|zip|laz|glb)$/i.test(f.name) ? 0 : 6}];
    const main = files.find(f => /\.(obj|gltf|glb|ply|las|laz)$/i.test(f.name)) || files[0];
    return new File([zipSync(entries)], main.name.replace(/\.[^.]*$/, "") + ".zip", {type:"application/zip"});
  };
  // GLB from the drone app (DJI Terra, WebODM…): the geometry is usually already compressed (Draco) and the weight is in
  // the photo textures, often one of 12 000 px that phones cannot open. This re-saves every texture at most `max` px as JPEG,
  // keeps the geometry untouched and returns a new, lighter GLB (or the same file if nothing changed).
  const optimizeGlb = async (file, {max = 2048, quality = 0.82, onStep} = {}) => {
    const buf = await file.arrayBuffer(), dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) return file;   // not binary glTF
    const jlen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jlen)));
    const binStart = 20 + jlen + 8;
    const views = json.bufferViews || [], images = json.images || [];
    const chunk = v => new Uint8Array(buf, binStart + (v.byteOffset || 0), v.byteLength);
    const repl = {};
    let changed = false;
    for (let i = 0; i < images.length; i++) {
      const im = images[i]; if (im.bufferView == null) continue;
      onStep?.(`Optimizando textura ${i + 1} de ${images.length}…`);
      const src = new Blob([chunk(views[im.bufferView])], {type:im.mimeType || "image/jpeg"});
      let bmp = await createImageBitmap(src);
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      if (k === 1 && src.size < 4e6) { bmp.close?.(); continue; }   // already small
      const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
      if (k < 1) { bmp.close?.(); bmp = await createImageBitmap(src, {resizeWidth:w, resizeHeight:h, resizeQuality:"high"}); }
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      cv.getContext("2d").drawImage(bmp, 0, 0, w, h); bmp.close?.();
      const out = await new Promise(r => cv.toBlob(r, "image/jpeg", quality));
      cv.width = cv.height = 0;
      if (out && out.size < src.size) { repl[im.bufferView] = new Uint8Array(await out.arrayBuffer()); im.mimeType = "image/jpeg"; changed = true; }
    }
    if (!changed) return file;
    // rebuild the binary chunk with the new images, every view aligned to 4 bytes
    const parts = []; let off = 0;
    views.forEach((v, i) => { const data = repl[i] || chunk(v); const pad = (4 - off % 4) % 4;
      if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
      v.byteOffset = off; v.byteLength = data.byteLength; parts.push(data); off += data.byteLength; });
    const binPad = (4 - off % 4) % 4; if (binPad) parts.push(new Uint8Array(binPad));
    json.buffers[0].byteLength = off;
    let js = new TextEncoder().encode(JSON.stringify(json)); const jpad = (4 - js.length % 4) % 4;
    if (jpad) { const t = new Uint8Array(js.length + jpad).fill(0x20); t.set(js); js = t; }
    const head = new DataView(new ArrayBuffer(20)), total = 12 + 8 + js.length + 8 + off + binPad;
    head.setUint32(0, 0x46546C67, true); head.setUint32(4, 2, true); head.setUint32(8, total, true);
    head.setUint32(12, js.length, true); head.setUint32(16, 0x4E4F534A, true);
    const binHead = new DataView(new ArrayBuffer(8)); binHead.setUint32(0, off + binPad, true); binHead.setUint32(4, 0x004E4942, true);
    return new File([head.buffer, js, binHead.buffer, ...parts], file.name, {type:"model/gltf-binary"});
  };
  // upload with progress (supabase-js has no progress callback, so this posts to the storage API directly)
  const put = async (ruta, file, onProgress) => {
    const {data:{session}} = await sb().auth.getSession();
    if (!session) throw new Error("Inicie sesión para subir modelos.");
    await new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open("POST", `${INC_CONFIG.url}/storage/v1/object/${M3D_BUCKET}/${ruta.split("/").map(encodeURIComponent).join("/")}`);
      x.setRequestHeader("Authorization", "Bearer " + session.access_token);
      x.setRequestHeader("apikey", INC_CONFIG.key);
      x.setRequestHeader("x-upsert", "true");
      x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
      x.onload = () => x.status < 300 ? res() : rej(new Error(x.status === 413 || /size/i.test(x.responseText)
        ? `El archivo supera el límite de ${M3D_MAX_MB} MB del plan gratis.` : (JSON.parse(x.responseText || "{}").message || "Error " + x.status)));
      x.onerror = () => rej(new Error("Se cortó la conexión."));
      x.send(file);
    });
  };
  const S = {
    ext, directUrl, optimizeGlb,
    available: () => !!IncStore.remote,
    list: async incId => ok(await sb().from("modelos3d").select("*").eq("incidente_id", incId).order("creado")),
    get: async id => ok(await sb().from("modelos3d").select("*").eq("id", id).maybeSingle()),
    // total size of every uploaded model (shown against the 1 GB of the free plan)
    usage: async () => (ok(await sb().from("modelos3d").select("tamano").not("ruta", "is", null)) || []).reduce((a, r) => a + (+r.tamano || 0), 0),
    // add a model: files (one or several) or a link. Returns the row.
    add: async (incId, {nombre, files, enlace, optimizar = true}, onProgress, onStep) => {
      const id = IncStore.uid();
      let row = {id, incidente_id:incId, autor:who(), ajustes:{}};
      if (enlace) {
        enlace = enlace.trim();
        if (!/^https:\/\//i.test(enlace)) throw new Error("El enlace debe empezar por https://");
        row = {...row, nombre:nombre || "Modelo 3D (enlace)", formato:linkFormat(enlace), enlace};
      } else {
        let file = files.length > 1 ? await pack(files) : files[0];
        if (optimizar && ext(file.name) === "glb") {
          const lim = M3D_MAX_MB * 1048576 * 0.95;
          let o = await optimizeGlb(file, {onStep});
          if (o.size > lim) o = await optimizeGlb(file, {max:1024, onStep});
          if (o.size < file.size) { onStep?.(`Optimizado: ${(file.size / 1048576).toFixed(1)} MB → ${(o.size / 1048576).toFixed(1)} MB`); file = o; }
        }
        const fmt = M3D_FORMATOS[ext(file.name)];
        if (!fmt) throw new Error("Formato no reconocido. Use GLB, glTF, OBJ, PLY, LAS, LAZ o un ZIP.");
        if (file.size > M3D_MAX_MB * 1024 * 1024) throw new Error(`Pesa ${(file.size / 1048576).toFixed(0)} MB y el plan gratis permite ${M3D_MAX_MB} MB por archivo. Expórtelo con menor tamaño (ver consejos) o pegue un enlace.`);
        const ruta = `${incId}/${id}/${safe(file.name)}`;
        await put(ruta, file, onProgress);
        row = {...row, nombre:nombre || file.name.replace(/\.[^.]*$/, ""), formato:fmt[0], ruta, tamano:file.size};
      }
      ok(await sb().from("modelos3d").insert(row));
      return row;
    },
    remove: async m => {
      if (m.ruta) ok(await sb().storage.from(M3D_BUCKET).remove([m.ruta]));
      ok(await sb().from("modelos3d").delete().eq("id", m.id));
    },
    rename: async (id, nombre) => ok(await sb().from("modelos3d").update({nombre}).eq("id", id)),
    saveAjustes: async (id, ajustes) => ok(await sb().from("modelos3d").update({ajustes}).eq("id", id)),
    // where the viewer downloads the model from: a signed link for our files (private, 2 h), the link otherwise
    fileUrl: async m => m.ruta ? ok(await sb().storage.from(M3D_BUCKET).createSignedUrl(m.ruta, 2 * 3600)).signedUrl : directUrl(m.enlace),
    // links to open one model without an account (read-only); see supabase/modelos3d-compartir.sql
    shared: async token => ok(await sb().rpc("modelo3d_compartido", {t:token})),
    links: async modeloId => ok(await sb().from("modelo3d_enlaces").select("*").eq("modelo_id", modeloId).order("creado", {ascending:false})),
    addLink: async (modeloId, dias) => {
      const b = crypto.getRandomValues(new Uint8Array(18)), token = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_");
      const row = {token, modelo_id:modeloId, autor:who(), vence:dias ? new Date(Date.now() + dias * 864e5).toISOString() : null};
      ok(await sb().from("modelo3d_enlaces").insert(row)); return row;
    },
    removeLink: async token => ok(await sb().from("modelo3d_enlaces").delete().eq("token", token)),
    shareUrl: token => new URL("modelo3d.html?c=" + encodeURIComponent(token), location.href).href,
    notes: async modeloId => ok(await sb().from("modelo3d_notas").select("*").eq("modelo_id", modeloId).order("creado")),
    addNote: async n => { const row = {id:IncStore.uid(), autor:who(), ...n}; ok(await sb().from("modelo3d_notas").insert(row)); return row; },
    updateNote: async (id, patch) => ok(await sb().from("modelo3d_notas").update(patch).eq("id", id)),
    removeNote: async id => ok(await sb().from("modelo3d_notas").delete().eq("id", id)),
    // live: another phone adds or deletes a mark -> fn()
    onNotes: (modeloId, fn) => sb().channel("notas-" + modeloId)
      .on("postgres_changes", {event:"*", schema:"public", table:"modelo3d_notas", filter:`modelo_id=eq.${modeloId}`}, fn).subscribe(),
    onModels: (incId, fn) => sb().channel("modelos-" + incId)
      .on("postgres_changes", {event:"*", schema:"public", table:"modelos3d", filter:`incidente_id=eq.${incId}`}, fn).subscribe(),
  };
  return S;
})();
