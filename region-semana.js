/* 🌎 Región, 7 días: animation of the rain and the clouds of the last week from Central America to the Amazon, inside the Visor de lluvia 3D
   (Jack 2027-01-01, after NASA's global rain page). To see the systems come towards the Tolima.
   Data: branch "region-datos", tools/region_semana.py. Rain = PARDIG (Google DeepMind), clouds = GOES-19 band 13 (NOAA); one image every 30 minutes, the same
   minute for both. They arrive as sheets of 6 hours (12 images each), which go straight to the graphics card: at most 4 sheets there, so a tablet can hold it.
   Real: where and how strongly it rains, temperature of the cloud tops. Drawn: the step between two images (one fades into the next), the height of the
   clouds (colder = higher, up to five times taller; near the Tolima at their real height, so the rain is seen where it falls) and their shading. Both are said on screen.
   It opens over the page with its own map, without relief; while it is open the map of the Visor stops drawing (and frees its memory on tablets: memoria3d.js).
   Usage: RegionSemana.abrir({m: map of the Visor, dep: geometry of the Tolima, clases: [[from mm/h, colour, text]…], alCerrar}) */
window.RegionSemana = (() => {
"use strict";
const RAMA = "https://raw.githubusercontent.com/Jack49Morgan/CruzRojaTolima/region-datos/", H = 36e5, PASO = 18e5, ALTO = 5, MAXH = 4, HUECO = 4;   // HUECO: images are joined only if they are 2 h apart or less
const CAJA = [-88, -6, -64, 16], VISTA = [[-83.5, -3.5], [-66.5, 13]], CALMA = matchMedia("(prefers-reduced-motion:reduce)").matches;
const VEL = [[10, "1 día en 10 s"], [16, "1 día en 16 s"], [30, "1 día en 30 s"]];
const fecha = (ms, o) => new Date(ms).toLocaleString("es-CO", {timeZone:"America/Bogota", ...o});
const dia = ms => fecha(ms, {weekday:"short"}).replace(".", "") + " " + fecha(ms, {day:"2-digit", month:"2-digit"}), hora = ms => fecha(ms, {hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
let el = null, m = null, D = null, O = null, B = [], pos = 0, play = false, vel = 16, raf = 0, antes = 0, capa = null, aviso = "", ver = {n:true, l:true}, pinta0 = null, viva = 0;

const CSS = `#regs{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;background:#071226;color:var(--fg)}#regs{outline:0}#regs[hidden]{display:none}
#regs .top{flex:none;display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:max(8px,env(safe-area-inset-top)) 12px 8px;background:var(--panel);border-bottom:1px solid var(--line)}#regs h2{font-size:16px;font-weight:600;margin:0;color:var(--navy);flex:1;min-width:0}
#regs .mw{position:relative;flex:1;min-height:0}#regs .mp{position:absolute;inset:0}
#regs .cj{position:absolute;z-index:3;left:12px;top:12px;width:270px;max-width:calc(100% - 76px);background:#fff;border-radius:8px;box-shadow:0 1px 4px #0006;padding:8px 12px;font-size:13px;line-height:1.35}#regs .cj summary{cursor:pointer;font-weight:600;color:var(--navy);list-style:none;display:flex}#regs .cj summary::-webkit-details-marker{display:none}#regs .cj summary::after{content:"▴";margin-left:auto;font-size:12px;color:var(--muted)}#regs .cj:not([open]) summary::after{content:"▾"}
#regs .cj label{display:flex;gap:8px;align-items:center;padding:5px 0 3px;font-weight:600}#regs .cj input{width:17px;height:17px;margin:0;accent-color:var(--navy)}#regs .cj p{margin:5px 0 0;color:var(--muted)}#regs .ley span{font-variant-numeric:tabular-nums}
#regs .gr{height:10px;border-radius:5px;border:1px solid #0003;background:linear-gradient(90deg,#4d5a6e,#aab4c2 45%,#fff)}#regs .gn{display:flex;justify-content:space-between;color:var(--muted);font-size:12px}
#regs .es{position:absolute;z-index:3;left:12px;bottom:12px;max-width:calc(100% - 70px);background:#fff;border-radius:8px;box-shadow:0 1px 4px #0006;padding:6px 12px;font-size:13px}#regs .es:empty{display:none}
#regs .cu{font:600 21px/1.15 var(--cond);font-variant-numeric:tabular-nums;color:var(--navy);margin-right:auto;min-width:150px}#regs .cu small{display:block;font:13px/1.3 var(--sans);color:var(--muted)}#regs .tl span.d{pointer-events:none}
#regs .tlm{font:600 13px/1 var(--sans);color:#fff;text-shadow:0 0 3px #000,0 0 6px #000;pointer-events:none}
@media (max-width:900px){#regs h2{font-size:15px}#regs .cj{left:10px;top:10px;font-size:12px}#regs .cu{font-size:18px;flex:1 1 100%}}`;

function armar(){
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  el = document.createElement("div"); el.id = "regs"; el.tabIndex = -1; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Lluvia y nubes de la región, 7 días");
  el.innerHTML = `<div class="top"><button type="button" class="b volver">← Volver al visor</button><h2>Lluvia y nubes de la región, últimos 7 días</h2></div>
<div class="mw"><div class="mp"></div><details class="cj"><summary>Qué muestra</summary>
<label><input type="checkbox" data-r="l" checked>Lluvia, Google PARDIG (mm por hora)</label><div class="ley">${O.clases.map(c => `<span><i style="background:${c[1]}"></i>${c[2]}</span>`).join("")}</div>
<label><input type="checkbox" data-r="n" checked>Nubes, satélite GOES-19 (NOAA)</label><div class="gr"></div><div class="gn"><span>10 °C o más bajas</span><span>−70 °C, muy altas</span></div>
<p><b>Real:</b> dónde y con qué intensidad llueve, y la temperatura de las nubes, cada 30 minutos.</p><p><b>Dibujo:</b> el paso de una imagen a la otra y la altura de las nubes, calculada con su temperatura y hasta 5 veces más alta que la real. Por esa altura, la lluvia se aprecia ligeramente desplazada; «Acercar al Tolima» la muestra desde arriba, en su posición.</p>
<p>No es en vivo: Google publica la lluvia cada 6 horas y la animación termina en su última imagen. PARDIG suele subestimar los aguaceros fuertes. La sombra marca la noche.</p></details><div class="es" role="status"></div></div>
<div class="barra"><div class="f1"><div class="cu">…</div><button type="button" class="b p pl">▶ Reproducir</button><select class="ve" aria-label="Velocidad">${VEL.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select>
<button type="button" class="b tol">Acercar al Tolima</button></div><div class="tl"><input type="range" min="0" max="0" step="0.5" value="0" aria-label="Fecha y hora"><div class="ms"></div></div></div>`;
  document.body.append(el); const q = s => el.querySelector(s);
  q(".volver").onclick = cerrar; q(".pl").onclick = () => tocar(!play); q(".ve").value = vel; q(".ve").onchange = e => { vel = +e.target.value; };
  q(".tl input").oninput = e => { tocar(false); pos = +e.target.value; cuadro(); };
  q(".tol").onclick = e => { const cerca = e.currentTarget.dataset.z !== "1"; e.currentTarget.dataset.z = cerca ? 1 : 0; e.currentTarget.textContent = cerca ? "Ver la región" : "Acercar al Tolima";
    m?.[CALMA ? "jumpTo" : "easeTo"]({...(cerca ? {center:[-75.2, 4.1], zoom:6.7, pitch:0, bearing:0} : {...m.cameraForBounds(VISTA, {padding:10}), pitch:INCL(), bearing:0}), duration:900}); };
  el.querySelectorAll("[data-r]").forEach(c => c.onchange = () => { ver[c.dataset.r] = c.checked; m?.triggerRepaint(); });
  document.addEventListener("keydown", e => { if (!el.hidden && e.key === "Escape") cerrar(); });
}
const INCL = () => innerWidth > 700 ? 38 : 28;
const dice = t => { if (t !== aviso) el.querySelector(".es").textContent = aviso = t; };

// ---------- the sheets ----------
const bloqueDe = i => { const t = D.ini * 1e3 + i * PASO, k = Math.floor(t / (6 * H)) * 6 * H; return [D.de.get(k), Math.round((t - k) / PASO)]; };   // image number → [sheet, tile]
const hay = (c, i) => { if (i < 0 || i > D.N) return false; const [b, j] = bloqueDe(i); return !!b && b[c].includes(j); };
// the image before and the one after the moment p in one layer, and how far it is between them; null = nothing near
function par(c, p){ let a = Math.floor(p), b = Math.ceil(p); while (a >= 0 && p - a <= HUECO && !hay(c, a)) a--; while (b <= D.N && b - p <= HUECO && !hay(c, b)) b++;
  const ha = p - a <= HUECO && hay(c, a), hb = b - p <= HUECO && hay(c, b); if (a === b && ha) return [a, a, 0]; if (ha && hb && b - a <= HUECO) return [a, b, (p - a) / (b - a)]; return ha && p - a <= 1 ? [a, a, 0] : hb && b - p <= 1 ? [b, b, 0] : null; }
function bajar(b, c){ return b["p" + c] ||= (async () => { const ext = c === "n" ? "webp" : "png"; let r; for (let i = 0; i < 3; i++) { r = await fetch(`${RegionSemana.rama}${c}-${b.k}.${ext}?v=${b.v}`).catch(() => null); if (r?.ok) break; await new Promise(ok => setTimeout(ok, 800 * (i + 1))); }
  if (!r?.ok) throw new Error(`${c}-${b.k}`); return b["b" + c] = await r.blob(); })().catch(e => { b["p" + c] = null; throw e; }); }
async function leer(){
  const r = await fetch(RegionSemana.rama + "region.json?t=" + Math.floor(Date.now() / 3e5)); if (!r.ok) throw new Error("region.json " + r.status); const d = await r.json();
  const de = new Map(); for (const b of d.b) { b.ms = Date.UTC(+b.k.slice(0, 4), +b.k.slice(4, 6) - 1, +b.k.slice(6, 8), +b.k.slice(9, 11)); de.set(b.ms, b); }
  d.de = de; d.N = Math.round((d.fin - d.ini) / 1800); return d; }

// ---------- drawing: one mesh over the whole region, clouds and rain on it ----------
const VS = `#version 300 es
precision highp float;precision highp sampler2D;in vec2 a;uniform mat4 M;uniform vec4 C;uniform sampler2D nA,nB;uniform vec4 tn;uniform float fn,vn,sol,alto;uniform vec2 dn;out vec2 uv;out vec3 nor;out float luz;
vec2 T(vec2 u,float i){vec2 o=vec2(mod(i,4.),floor(i/4.));return(o+clamp(u,vec2(.0012),vec2(.9988)))/vec2(4.,3.);}
float K(vec2 u){return 164.+255.*mix(textureLod(nA,T(u,tn.x),0.).r,textureLod(nB,T(u,tn.y),0.).r,fn);}
float h(vec2 u){return clamp((286.-K(u))/6.5,0.,17.)*vn;}
void main(){uv=a;vec2 lo=vec2(mix(C.x,C.z,a.x),mix(C.w,C.y,a.y));float la=radians(lo.y),z=h(a),e=.006;
nor=normalize(vec3(h(a-vec2(e,0))-h(a+vec2(e,0)),h(a+vec2(0,e))-h(a-vec2(0,e)),5.));
float y=.5-log(tan(.7853981634+la*.5))/6.2831853072;luz=smoothstep(-.18,.2,cos(la)*cos(radians(lo.x)-sol)*cos(dn.x)+sin(la)*sin(dn.x));
gl_Position=M*vec4((lo.x+180.)/360.,y,z*alto*1e3/(40075016.7*cos(la)),1.);}`;
const FS = n => `#version 300 es
precision highp float;precision highp sampler2D;in vec2 uv;in vec3 nor;in float luz;uniform vec4 C,CL;uniform sampler2D nA,nB,lA,lB;uniform vec4 tn;uniform float fn,fl,vn,vl;uniform vec3 col[${n}];uniform float lim[${n}];out vec4 o;
vec2 T(vec2 u,float i){vec2 g=vec2(mod(i,4.),floor(i/4.));return(g+clamp(u,vec2(.0012),vec2(.9988)))/vec2(4.,3.);}
float R(sampler2D s,vec2 u,float i){vec2 N=vec2(240.,220.),p=u*N-.5,b=floor(p),f=p-b;float q=0.,w=0.;ivec2 O=ivec2(int(mod(i,4.))*240,int(floor(i/4.))*220);
for(int k=0;k<4;k++){vec2 d=vec2(float(k&1),float(k>>1)),c=clamp(b+d,vec2(0),N-1.);float v=texelFetch(s,O+ivec2(c),0).r*255.;if(v>254.5)continue;float g=mix(1.-f.x,f.x,d.x)*mix(1.-f.y,f.y,d.y);q+=g*(exp2(v/29.)-1.)*.25;w+=g;}return w>.01?q/w:0.;}
void main(){float k=164.+255.*mix(texture(nA,T(uv,tn.x)).r,texture(nB,T(uv,tn.y)).r,fn);
float orilla=smoothstep(0.,.03,min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
float a=vn*smoothstep(281.,232.,k);a=a*.94;float s=dot(normalize(nor),normalize(vec3(-.5,.6,.9)));
vec3 c=mix(vec3(.52,.58,.67),vec3(1.),smoothstep(275.,215.,k))*(.62+.48*clamp(s,0.,1.))*mix(.66,1.,luz);
float noche=(1.-luz)*.42;vec4 r=vec4(c*a,a+(1.-a)*noche);
vec2 lo=vec2(mix(C.x,C.z,uv.x),mix(C.w,C.y,uv.y)),ul=vec2((lo.x-CL.x)/(CL.z-CL.x),(CL.w-lo.y)/(CL.w-CL.y));
float mm=vl*mix(R(lA,ul,tn.z),R(lB,ul,tn.w),fl);
if(mm>=lim[0]*.6){vec3 t=col[0];for(int i=1;i<${n};i++)if(mm>=lim[i])t=col[i];float q=smoothstep(lim[0]*.6,lim[0]*1.6,mm)*.93;t*=.8+.25*clamp(s,0.,1.);r=vec4(t*q+r.rgb*(1.-q),q+r.a*(1.-q));}
o=r*orilla;}`;
function crearCapa(){
  const NX = 240, NY = 220, hojas = new Map(), n = O.clases.length; let gl, P, U = {}, vb, ib, va, tot, uso = 0;
  const compila = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q)); return q; };
  // a sheet on the graphics card; null while it is still on its way
  function hoja(c, i){ const [b] = bloqueDe(i), k = c + b.k, h = hojas.get(k); if (h) { h.uso = ++uso; return h.t; }
    const nueva = {t:null, uso:++uso, c}; hojas.set(k, nueva);
    bajar(b, c).then(q => createImageBitmap(q, {premultiplyAlpha:"none", colorSpaceConversion:"none"})).then(img => { if (hojas.get(k) !== nueva || !m) return img.close();
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img); const f = c === "n" ? gl.LINEAR : gl.NEAREST;
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
      img.close(); nueva.t = t; cuadro(); }).catch(e => { console.warn("región", e.message); if (hojas.get(k) === nueva) { hojas.delete(k); nueva.mal = true; fallos++; } });
    const de = [...hojas].filter(([, h]) => h.c === c).sort((x, y) => x[1].uso - y[1].uso); while (de.length > MAXH) { const [k2, h2] = de.shift(); if (h2.t) gl.deleteTexture(h2.t); hojas.delete(k2); }
    return null; }
  let fallos = 0;
  return {id:"region", type:"custom", renderingMode:"3d", lista:false,
    onAdd(mapa, g){ gl = g; P = gl.createProgram(); gl.attachShader(P, compila(gl.VERTEX_SHADER, VS)); gl.attachShader(P, compila(gl.FRAGMENT_SHADER, FS(n))); gl.bindAttribLocation(P, 0, "a"); gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(P));
      for (const u of ["M", "C", "CL", "nA", "nB", "lA", "lB", "tn", "fn", "fl", "vn", "vl", "alto", "sol", "dn", "col", "lim"]) U[u] = gl.getUniformLocation(P, u);
      const v = new Float32Array((NX + 1) * (NY + 1) * 2), ix = new Uint32Array(NX * NY * 6); let k = 0; for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) { v[k++] = x / NX; v[k++] = y / NY; }
      k = 0; for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const a = y * (NX + 1) + x, b = a + NX + 1; ix[k++] = a; ix[k++] = b; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = b; ix[k++] = b + 1; } tot = k;
      va = gl.createVertexArray(); gl.bindVertexArray(va); vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null); },
    onRemove(){ for (const h of hojas.values()) if (h.t) gl.deleteTexture(h.t); hojas.clear(); gl.deleteBuffer(vb); gl.deleteBuffer(ib); gl.deleteVertexArray(va); gl.deleteProgram(P); },
    get fallos(){ return fallos; }, tarjeta:() => [...hojas.values()].filter(h => h.t).length,
    // everything the moment p needs is on the card; asks for it, and for what comes next
    pide(p){ let ok = true; for (const c of ["n", "l"]) { const q = par(c, p); if (q) for (const i of [q[0], q[1]]) if (!hoja(c, i)) ok = false; } return ok; },
    adelante(p){ const i = Math.min(D.N, Math.ceil(p) + 7); for (const c of ["n", "l"]) if (hay(c, i)) hoja(c, i); },
    render(g, o){
      const N = par("n", pos), L = par("l", pos), tx = N && [hoja("n", N[0]), hoja("n", N[1])], tl = L && [hoja("l", L[0]), hoja("l", L[1])], sn = !!(tx && tx[0] && tx[1]), sl = !!(tl && tl[0] && tl[1]); if (!sn && !sl) return;
      const P0 = o?.defaultProjectionData?.mainMatrix || o?.modelViewProjectionMatrix || o; gl.useProgram(P); gl.uniformMatrix4fv(U.M, false, P0); gl.uniform4f(U.C, ...D.caja_n); gl.uniform4f(U.CL, ...D.caja_l);
      const un = (u, k, t) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(U[u], k); }, otra = sn ? tx[0] : tl[0]; un("nA", 0, sn ? tx[0] : otra); un("nB", 1, sn ? tx[1] : otra); un("lA", 2, sl ? tl[0] : otra); un("lB", 3, sl ? tl[1] : otra);
      const j = i => bloqueDe(i)[1]; gl.uniform4f(U.tn, N ? j(N[0]) : 0, N ? j(N[1]) : 0, L ? j(L[0]) : 0, L ? j(L[1]) : 0); gl.uniform1f(U.fn, N ? N[2] : 0); gl.uniform1f(U.fl, L ? L[2] : 0); gl.uniform1f(U.vn, sn && ver.n ? 1 : 0); gl.uniform1f(U.alto, Math.max(1, Math.min(ALTO, ALTO - (m.getZoom() - 5) * 2.5))); gl.uniform1f(U.vl, sl && ver.l ? 1 : 0);
      const t = D.ini * 1e3 + pos * PASO, dd = new Date(t), ano = (t - Date.UTC(dd.getUTCFullYear(), 0, 1)) / 864e5; gl.uniform1f(U.sol, (180 - (t % 864e5) / 864e5 * 360) * Math.PI / 180); gl.uniform2f(U.dn, -23.44 * Math.PI / 180 * Math.cos(2 * Math.PI * (ano + 10) / 365.25), 0);
      gl.uniform3fv(U.col, O.clases.flatMap(c => [1, 3, 5].map(i => parseInt(c[1].slice(i, i + 2), 16) / 255))); gl.uniform1fv(U.lim, O.clases.map(c => c[0]));
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(va); gl.drawElements(gl.TRIANGLES, tot, gl.UNSIGNED_INT, 0); gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0); this.lista = true; }};
}

// ---------- time ----------
function cuadro(){ if (!D || !m || !capa) return; const t = D.ini * 1e3 + Math.floor(pos + 1e-6) * PASO, q = el.querySelector(".cu"), s = `${dia(t)} · ${hora(t)}<small>hora de Colombia</small>`; if (q.dataset.s !== s) { q.dataset.s = s; q.innerHTML = s; }
  el.querySelector(".tl input").value = pos; const ok = capa.pide(pos), falta = [["n", "de nubes"], ["l", "de lluvia"]].filter(([c]) => !par(c, pos)).map(x => x[1]);
  dice(capa.fallos > 5 ? "No se pueden leer las imágenes. Revise la conexión y vuelva a abrir." : !ok ? "Cargando imágenes…" : falta.length ? `No hay imagen ${falta.join(" ni ")} a esta hora.` : ""); m.triggerRepaint(); return ok; }
function tocar(v){ play = v; cancelAnimationFrame(raf); el.querySelector(".pl").textContent = v ? "❚❚ Pausa" : "▶ Reproducir"; if (!v || !D) return; if (pos >= D.N) pos = 0; antes = 0;
  const paso = t => { if (!play || !m) return; const dt = antes ? Math.min(100, t - antes) : 0; antes = t; const p = Math.min(D.N, pos + dt / 1000 * 48 / vel);
    if (capa.pide(p)) pos = p; capa.adelante(pos); cuadro(); if (pos >= D.N) return tocar(false); raf = requestAnimationFrame(paso); }; raf = requestAnimationFrame(paso); }

async function abrir(o){
  O = o; if (!el) armar(); el.hidden = false; const yo = ++viva, q = s => el.querySelector(s); q(".cj").open = innerWidth > 900; aviso = ""; dice("Cargando…"); q(".tol").dataset.z = 0; q(".tol").textContent = "Acercar al Tolima"; el.focus({preventScroll:true});
  // the map behind stops: on tablets it also gives its memory back
  if (!pinta0) { const g = O.m, p = g.triggerRepaint; g.triggerRepaint = () => {}; const t = setTimeout(() => Memoria3D.cerrar(g), 150); pinta0 = () => { clearTimeout(t); g.triggerRepaint = p; }; }   // first no more frames, then the relief goes
  try {
    const [d, li] = await Promise.all([leer(), fetch("data/region/lineas.json").then(r => r.json())]); if (yo !== viva) return; D = d; const g = k => ({type:"Feature", properties:{}, geometry:{type:"MultiLineString", coordinates:li[k]}}), [w, s, e, n] = CAJA;
    m = Memoria3D.crear({container:q(".mp"), bounds:VISTA, fitBoundsOptions:{padding:10}, pitch:INCL(), maxPitch:60, minZoom:3, maxZoom:8, maxBounds:[[w - 9, s - 8], [e + 9, n + 8]], renderWorldCopies:false, attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(devicePixelRatio || 1, 2), refreshExpiredTiles:false,
      style:{version:8, sources:{fondo:{type:"image", url:"data/region/fondo.jpg", coordinates:[[w, n], [e, n], [e, s], [w, s]]}, pais:{type:"geojson", data:g("pais"), attribution:"Fondo: NASA Blue Marble · Límites: Natural Earth, DANE"}, dep:{type:"geojson", data:g("dep")}, costa:{type:"geojson", data:g("costa")},
        tol:{type:"geojson", data:{type:"Feature", properties:{}, geometry:O.dep}, attribution:'Lluvia: <a href="https://deepmind.google/blog/opening-the-datasets-behind-our-ai-weather-models/" target="_blank" rel="noopener">PARDIG, Google DeepMind</a> (CC BY 4.0) · Nubes: NOAA GOES-19'}},
        layers:[{id:"mar", type:"background", paint:{"background-color":"#071226"}}, {id:"fondo", type:"raster", source:"fondo", paint:{"raster-fade-duration":0}}]}});
    const mio = m; if (CALMA) m.dragRotate.disable(); m.addControl(new maplibregl.NavigationControl({visualizePitch:true}), "top-right");
    m.on("webglcontextlost", () => { dice("El dispositivo reinició los gráficos. Vuelva al visor y abra otra vez la región."); tocar(false); });
    await new Promise(ok => mio.once("style.load", ok)); if (yo !== viva) return;
    m.addLayer(capa = crearCapa()); const L = (id, c, w2, op) => m.addLayer({id, type:"line", source:id, paint:{"line-color":c, "line-width":w2, "line-opacity":op}}); L("costa", "#fff", .7, .45); L("dep", "#fff", .6, .4); L("pais", "#fff", 1.3, .85); L("tol", "#ffd84d", 2.2, 1);
    const cr = q(".maplibregl-ctrl-attrib"); if (cr && innerWidth < 900) { cr.classList.remove("maplibregl-compact-show"); cr.removeAttribute("open"); }
    const et = document.createElement("div"); et.className = "tlm"; et.textContent = "Tolima"; new maplibregl.Marker({element:et, anchor:"left", offset:[14, 0]}).setLngLat([-74.6, 3.9]).addTo(m);
    const r = q(".tl input"); r.max = D.N; pos = CALMA ? D.N : 0; const ms = q(".ms"), t0 = D.ini * 1e3, t1 = D.fin * 1e3; let h = ""; for (let t = Math.ceil((t0 - 5 * H) / 864e5) * 864e5 + 5 * H; t <= t1; t += 864e5) { const x = (t - t0) / (t1 - t0) * 100; if (x > 3 && x < 96) h += `<span style="left:${x}%">${innerWidth > 600 ? dia(t) : fecha(t, {day:"2-digit", month:"2-digit"})}</span>`; } ms.innerHTML = h;
    cuadro(); if (!CALMA) tocar(true);
  } catch (e) { console.warn(e); if (yo === viva) dice("No se pudo leer la animación de la región. Intente de nuevo en unos minutos."); }
}
function cerrar(){ viva++; tocar(false); el.hidden = true; if (m) { const x = m; m = null; x.remove(); } D = null; capa = null; pinta0?.(); pinta0 = null; Memoria3D.abrir(O.m); O.m.resize(); O.m.triggerRepaint(); O.alCerrar?.(); }
return {abrir, cerrar, rama:RAMA, estado:() => ({pos, N:D?.N, play, mapa:m, hojas:capa?.tarjeta(), fallos:capa?.fallos, aviso}), ir:p => { tocar(false); pos = p; return cuadro(); }};
})();
