// 🐍 How the graphs are made (taller.html, in trial): lessons in Python with Tolima data, how a real graph of the site is made, and Python libraries.
// The lessons are written in tools/taller_lecciones.py; tools/taller.py runs them and leaves data/taller/. Python itself runs in taller-python.js.
(async () => {
  "use strict";
  const $ = (s, e = document) => e.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const D = "data/taller/", main = $("#main"), tabs = $("#tabs"), phone = matchMedia("(max-width:860px)");
  // the texts use **bold**, `code` and an empty line between paragraphs
  const rich = t => t.split("\n\n").map(p => `<p>${esc(p).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>").replace(/\n/g, "<br>")}</p>`).join("");
  const WORDS = "and as assert break class continue def del elif else except finally for from global if import in is lambda not or pass raise return try while with yield True False None";
  const KEY = new Set(WORDS.split(" "));
  const paint = c => { let o = "", i = 0; for (const m of c.matchAll(/(#[^\n]*)|([fFrRbB]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?))|(\b\d[\d_.]*\b)|([A-Za-z_]\w*)(?=(\s*\()?)/g)) {
    const k = m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : KEY.has(m[4]) ? "k" : m[5] ? "f" : ""; o += esc(c.slice(i, m.index)) + (k ? `<span class="${k}">${esc(m[0])}</span>` : esc(m[0])); i = m.index + m[0].length; } return o + esc(c.slice(i)); };

  // ---------- Python ----------
  const Py = (() => {
    let w = null, n = 0, wait = null; const extras = [];
    const end = r => { const q = wait; wait = null; q?.ok(r); };
    const open = () => { w = new Worker("taller-python.js?v=2", {type:"module"}); w.onmessage = ({data}) => { if (!wait || data.id !== wait.id) return; data.status ? wait.say(data.status) : end(data.done); }; w.onerror = e => { e.preventDefault?.(); w?.terminate(); w = null; end({fail:"This browser could not start Python.", offline:true}); }; };
    const ask = (m, say) => { if (wait) stop(); if (!w) open(); const id = ++n; say("Starting…"); return new Promise(ok => { wait = {id, ok, say}; w.postMessage({...m, id, extras, base:new URL(D, location.href).href}); }); };
    const stop = () => { w?.terminate(); w = null; end({stopped:true}); };
    return {run:(code, say) => ask({code}, say), add:async (lib, say) => { const r = await ask({add:lib}, say); if (r.version && !extras.includes(lib)) extras.push(lib); return r; }, stop, get busy(){ return !!wait; }};
  })();
  // what the most common errors mean, in plain words
  const MEANS = {NameError:"Python doesn't know that name. Check the spelling and that the line that creates it comes before.", SyntaxError:"Python couldn't read the line. Look for a missing bracket, quote or comma, sometimes on the line before.", IndentationError:"The spaces at the start of the line don't fit. Lines inside a «for» or «if» start with four spaces.",
    KeyError:"That column or row doesn't exist in the table. Capital letters count too.", ModuleNotFoundError:"That library isn't here. You can try to add it under Libraries.", FileNotFoundError:"There is no file with that name. The files you can use are listed under Libraries.", TypeError:"Two things were mixed that don't go together, such as text and a number, or a function got something it doesn't accept.",
    ValueError:"The kind of data is right, but the value isn't. Often two lists have different lengths.", AttributeError:"That object has no tool with that name. Check the word after the dot.", IndexError:"You asked for a position that doesn't exist.", ZeroDivisionError:"Something was divided by zero."};

  // ---------- code editor: a transparent text box over the same text in colours ----------
  function editor(box, code, onchange){
    box.className = "box ed"; box.innerHTML = `<div class="ln" aria-hidden="true"></div><div class="sc"><div class="pila"><pre aria-hidden="true"></pre><textarea aria-label="Python code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div></div>`;
    const t = $("textarea", box), p = $("pre", box), l = $(".ln", box); let bad = 0;
    const draw = () => { p.innerHTML = paint(t.value) + "\n"; l.innerHTML = t.value.split("\n").map((_, i) => `<i${i + 1 === bad ? ` class="bad"` : ""}>${i + 1}</i>`).join(""); };
    t.oninput = () => { bad = 0; draw(); onchange?.(t.value); };
    t.onkeydown = e => { if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); t.setRangeText("    ", t.selectionStart, t.selectionEnd, "end"); t.oninput(); }
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); box.dispatchEvent(new Event("run")); } else if (e.key === "Escape") t.blur(); };
    const set = c => { t.value = c; bad = 0; draw(); }; set(code);
    return {set, get:() => t.value, mark:n => { bad = n || 0; draw(); }}; }

  // ---------- result: picture, printed text and errors ----------
  const pic = im => im ? `<img src="${D}vistas/${im.f}?v=${im.v}" width="${im.w}" height="${im.h}" alt="The graph this code draws">` : "";
  const EMPTY = `<div class="none">Nothing to draw yet.</div>`;
  const right = (nav = "") => `<div class="right"><details class="box" open><summary>The graph</summary>${nav}<div class="shot" aria-live="polite"></div></details><details class="box outbox" open><summary>What Python prints</summary><div class="shot"><pre class="out" tabindex="0"></pre></div></details></div>`;
  function show(root, r){     // r: {img, out, cap} already made, or {imgs, html, out, cap} from Python
    const [g, o] = root.querySelectorAll(".shot"); g.innerHTML = (r.img ? pic(r.img) : (r.imgs || []).map(b => `<img src="data:image/png;base64,${b}" alt="The graph your code draws">`).join("")) || (r.html ? "" : EMPTY);
    if (r.html) { const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); f.title = "Interactive graph"; f.srcdoc = r.html; g.append(f); }
    if (r.cap) g.insertAdjacentHTML("beforeend", `<p class="cap">${esc(r.cap)}</p>`); $(".out", root).textContent = r.out || ""; $(".outbox", root).hidden = !r.out; }

  // an editor with its Run, Stop and Start again buttons
  function bench(box, root, code, {original = code, onedit} = {}){
    box.innerHTML = `<div data-ed></div><div class="run"><button type="button" class="btn pri" data-run>▶ Run</button><button type="button" class="btn" data-stop hidden>■ Stop</button><button type="button" class="btn" data-back>Start again</button><span role="status"></span></div><div class="note err" data-err hidden></div>`;
    const ed = editor($("[data-ed]", box), code, c => { say("You changed the code. Press Run."); onedit?.(c); }), say = t => { $("[role=status]", box).textContent = t; }, err = $("[data-err]", box), go = $("[data-run]", box), stop = $("[data-stop]", box);
    const run = async () => { if (go.disabled) return; const c = ed.get(); go.disabled = true; stop.hidden = false; err.hidden = true; const r = await Py.run(c, say); go.disabled = false; stop.hidden = true; if (!box.isConnected) return;
      if (r.stopped) return say("Stopped."); if (r.fail) { say(""); err.hidden = false; err.innerHTML = r.offline ? `<b>Python could not be downloaded.</b> Check the connection and press Run again.` : `<b>It could not run.</b> ${esc(r.fail)}`; return; }
      if (r.err) { ed.mark(r.err.line); err.hidden = false; err.innerHTML = `<b>${r.err.line ? `Line ${r.err.line}: ` : ""}${esc(r.err.text)}</b><br>${esc(MEANS[r.err.kind] || "Copy the message and ask in the project chat if it isn't clear.")}`; }
      const secs = r.s < 0.1 ? "less than 0.1" : r.s.toFixed(1); say(r.err ? "It stopped at an error." : `Done in ${secs} s.`); show(root, {...r, cap:r.err ? "" : "Made just now by Python, in your browser."});
      if (!r.err && phone.matches) (r.imgs.length || r.html ? $(".lesson") : $(".outbox", root)).scrollIntoView({block:"start"}); };
    go.onclick = run; $("[data-ed]", box).addEventListener("run", run); stop.onclick = () => Py.stop(); $("[data-back]", box).onclick = () => { ed.set(original); err.hidden = true; say(""); onedit?.(original, true); };
    return {set:c => { ed.set(c); err.hidden = true; say(""); }, get:ed.get, say, run}; }

  // ---------- a lesson ----------
  const mem = {};      // where each lesson was left
  function lesson(L){
    const m = mem[L.id] ||= {mode:"steps", i:0, code:null}, all = L.steps.map(s => s.code).join("\n\n");
    main.innerHTML = `<h2>${esc(L.title)}</h2><p>${esc(L.sub)}</p><div class="lesson"><div class="left"><div class="mode" role="group" aria-label="How to work"><button type="button" class="btn" data-m="steps">Step by step</button><button type="button" class="btn" data-m="edit">Change it yourself</button></div><div data-body></div><details class="box"><summary>Where the data comes from</summary><div class="in"><p>${esc(L.data)}</p></div></details></div>${right(`<div class="steps"><button type="button" class="btn" data-d="-1" aria-label="Previous step">←</button><b></b><button type="button" class="btn" data-d="1" aria-label="Next step">→</button></div>`)}</div>`;
    const body = $("[data-body]"), nav = $(".steps"), root = $(".lesson");
    const step = (i, scroll) => { m.i = Math.max(0, Math.min(L.steps.length - 1, i)); const s = L.steps[m.i];
      [...body.querySelectorAll("li")].forEach((li, j) => { li.className = j === m.i ? "now" : j > m.i ? "later" : ""; $("button", li).setAttribute("aria-expanded", j === m.i); $(".why", li).hidden = j !== m.i; });
      $("b", nav).textContent = `Step ${m.i + 1} of ${L.steps.length}`; const [a, b] = nav.querySelectorAll("button"); a.disabled = !m.i; b.disabled = m.i === L.steps.length - 1; show(root, {img:s.img, out:s.out});
      if (scroll) { const li = body.querySelectorAll("li")[m.i], top = phone.matches ? $(".right>.box").offsetHeight + 8 : 12, y = li.getBoundingClientRect(); if (y.top < top || y.bottom > innerHeight) scrollBy({top:y.top - top, behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"}); } };
    const draw = () => { root.querySelectorAll("[data-m]").forEach(b => b.setAttribute("aria-pressed", b.dataset.m === m.mode)); nav.hidden = m.mode !== "steps";
      if (m.mode === "steps") { body.innerHTML = `<ol class="code box">${L.steps.map((s, j) => `<li><button type="button" data-i="${j}"><pre>${paint(s.code)}</pre></button><div class="why"><h3>${esc(s.title)}</h3>${rich(s.text)}</div></li>`).join("")}</ol>`; body.querySelectorAll("[data-i]").forEach(b => b.onclick = () => step(+b.dataset.i)); step(m.i); return; }
      body.innerHTML = `<div class="left"><div><h3>Try a change</h3><p style="margin:2px 0 8px;color:var(--muted)">⚠ marks the ones that make the graph mislead. You can also write in the code.</p><div class="tries">${L.tries.map((t, j) => `<button type="button" class="btn" data-t="${j}" aria-pressed="false">${t.trap ? "⚠ " : ""}${esc(t.label)}</button>`).join("")}</div></div><div class="note" data-note hidden></div><div data-bench class="left"></div>
        <details class="box"><summary>A challenge</summary><div class="in"><p><b>${esc(L.challenge.ask)}</b></p>${rich("Hint: " + L.challenge.hint)}<button type="button" class="btn" data-ans>Show one answer</button></div></details></div>`;
      const note = $("[data-note]", body), marks = j => body.querySelectorAll("[data-t]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.t === j)), last = L.steps.at(-1), base = {img:last.img, out:L.steps.map(s => s.out).filter(Boolean).join("\n"), cap:"This picture was made earlier with the same code."};
      const b = bench($("[data-bench]", body), root, m.code ?? all, {original:all, onedit:(c, back) => { m.code = back ? null : c; marks(-1); note.hidden = true; if (back) show(root, base); }});
      const put = (t, j) => { m.code = t.code; b.set(t.code); marks(j); note.hidden = false; note.className = "note" + (t.trap ? " trap" : ""); note.innerHTML = (t.trap ? "<b>Misleading.</b> " : "") + rich(t.text).replace(/^<p>|<\/p>$/g, ""); show(root, {img:t.img, out:t.out, cap:base.cap}); };
      body.querySelectorAll("[data-t]").forEach(q => q.onclick = () => put(L.tries[+q.dataset.t], +q.dataset.t)); $("[data-ans]", body).onclick = () => { put(L.challenge, -1); note.scrollIntoView({block:"center"}); };
      if (m.code) { b.say("This is the code you left. Press Run to see it."); show(root, {out:"", cap:""}); } else show(root, base); };
    root.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { m.mode = b.dataset.m; draw(); }); nav.querySelectorAll("button").forEach(b => b.onclick = () => step(m.i + +b.dataset.d, true)); draw(); }

  // ---------- how a real graph of the site is made ----------
  const num = (v, d) => (v > 0 ? "+" : "") + v.toFixed(d);
  async function made(){
    main.innerHTML = `<h2>How was this made?</h2><p>The blue and red years of the page <a href="visualizacion.html#estilo=barras&lugar=tolima&var=media" style="color:inherit">Visualización de datos</a>, from the source to your screen.</p><p style="margin-top:8px">The site's graphs are drawn with <b>JavaScript</b>, the language that browsers speak. <b>Python</b> works earlier, preparing the data. So lesson 3 is a copy in Python of a graph that is really made in two languages.</p><div class="made"><p class="note">Reading the data…</p></div>`;
    const box = $(".made"), o = {estilo:"barras", lugar:"tolima", lugares:[], zona:"tolima", var:"media", fuente:"calculado", formato:"vertical", tema:"noche"}; let L, S, A, nor;
    try { L = await Laminas.prepara(o); S = await VD.serie("tolima", "media"); A = VD.porAnio(S, VD.dia(2001, 1, 1), VD.dia(2001, 12, 31)); nor = A.filter(q => q.a >= 1991 && q.a <= 2020).reduce((s, q) => s + q.v, 0) / 30; } catch { if (box.isConnected) box.innerHTML = `<p class="note err"><b>The data could not be read.</b> Check the connection and open this section again.</p>`; return; }
    if (!box.isConnected) return; const lastDays = Array.from(S.v.slice(-5)), sec = (t, h, open = true) => `<details class="box"${open ? " open" : ""}><summary>${t}</summary><div class="in">${h}</div></details>`;
    const duo = (js, pyt) => `<div class="duo"><div><small>What the site does, in JavaScript (shortened)</small><pre>${esc(js)}</pre></div><div><small>The same idea in Python</small><pre>${paint(pyt)}</pre></div></div>`;
    box.innerHTML = sec("1. Python collects the data", `<p>Three times a month, a program in Python wakes up on GitHub's computers. It downloads the temperature of every hour from ERA5-Land, a European calculation that divides the Earth in squares of about 11 km.</p><p>Then it averages the 24 hours of each day and all the squares inside Tolima. These are two of its real lines:</p><pre class="src">${paint(`t = np.where(vacio[1], np.nan, media(T, V[k]))\nguarda(SAL / f"lugar/{llano(k)}.bin.gz", np.concatenate([entero(r, 10), *entero(t, 10)]))`)}</pre><p style="margin-top:10px">The first makes one number per day: the average of the squares, or «no data» if the day is empty. The second saves it in a file. The names are in Spanish because the whole site is: <code>media</code> is «average» and <code>guarda</code> is «save».</p>`)
      + sec("2. The browser reads the numbers", `<p>The file is a long row of whole numbers, with no commas or dates, so it is small and loads fast on a phone. The last five days in it are:</p><pre class="src">${lastDays.map(v => Math.round(v * 10)).join("  ")}</pre><p style="margin-top:10px">JavaScript divides each one by 10 and gets the temperature in °C: ${lastDays.map(v => v.toFixed(1)).join(", ")}. The position in the row says which day it is. The last one is ${VD.corto(S.fin)}.</p>`)
      + sec("3. It compares each year with the normal", `${duo(`nor = N.reduce((s, q) => s + q.v, 0) / N.length\nd = q.v - nor`, `normal = yearly.loc[1991:2020].mean()\ndifference = yearly - normal`)}<p>Different words, same arithmetic. These are the real numbers, calculated right now in your browser. The normal is ${nor.toFixed(1)} °C.</p><table class="nums"><thead><tr><th>Year</th><th>Average</th><th>Difference</th></tr></thead><tbody>${[...new Set([A.reduce((p, q) => q.v < p.v ? q : p), A.reduce((p, q) => q.v > p.v ? q : p), ...A.slice(-3)])].sort((p, q) => p.a - q.a).map(q => `<tr><td>${q.a}</td><td>${q.v.toFixed(2)} °C</td><td>${num(q.v - nor, 2)} °C</td></tr>`).join("")}</tbody></table>`)
      + sec("4. It draws, one stroke at a time", `<p>There is no ready-made «bar chart» here. The program paints on an empty sheet, in order, and each thing covers what is below it. Move the bar to watch the real program work.</p><div class="draw"><canvas role="img" aria-label="The graph, up to the chosen stroke"></canvas><div><input type="range" min="0" aria-label="Strokes drawn"><div class="run" style="margin:6px 0 10px"><button type="button" class="btn" data-less aria-label="One stroke less">←</button><button type="button" class="btn" data-more aria-label="One stroke more">→</button><button type="button" class="btn pri" data-play>▶ Draw it all</button></div><div class="note" data-op role="status"></div>${duo(`P.r(X(q.a) - g / 2, y, g, h,\n    r(q.d > 0 ? .86 : .14), …)`, `ax.bar(years, difference,\n       color=colours)`).replace('class="duo"', 'class="duo" style="grid-template-columns:1fr"')}<p>matplotlib does the same strokes for you. In JavaScript the program decides each position: <code>X</code> turns a year into a place on the sheet, and <code>Y</code> turns degrees into a height.</p></div></div>`)
      + sec("5. It becomes an image to share", `<p>The sheet is drawn again at double size, so it looks sharp, and it is saved as a JPG. Nothing goes to a server: it all happens on your phone or computer.</p>`);
    // the drawing program gets a sheet that counts the strokes and ignores those after the limit
    const cv = $("canvas", box), ctx = cv.getContext("2d"), scale = Math.min(1, Math.max(.6, 440 * devicePixelRatio / 1200)), hex = c => String(c);
    const draw = async lim => { const ops = []; let n = 0; const fake = new Proxy(ctx, {set:(t, k, v) => { t[k] = v; return true; }, get:(t, k) => { const v = t[k]; if (typeof v !== "function") return v; if (k === "strokeText") return (...a) => { if (n < lim) t.strokeText(...a); };
        if (!["fillRect", "fill", "stroke", "fillText", "drawImage"].includes(k)) return v.bind(t); return (...a) => { ops.push({k, a, c:hex(k === "stroke" ? t.strokeStyle : t.fillStyle)}); if (n++ < lim) v.apply(t, a); }; }});
      await Laminas.pinta({getContext:() => fake, set width(v){ cv.width = v; }, set height(v){ cv.height = v; }}, L, o, scale); return ops; };
    const ops = await draw(Infinity), r = $("input[type=range]", box), info = $("[data-op]", box), play = $("[data-play]", box); r.max = ops.length; let raf = 0;
    const DO = {fillRect:"Fills a rectangle", fill:"Fills a shape with rounded corners", stroke:"Draws a line", drawImage:"Places the emblem"};
    const tell = n => { if (!n) return "The sheet is empty."; const q = ops[n - 1], dot = q.k === "drawImage" ? "" : `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:-2px;border:1px solid var(--line);background:${esc(q.c)}"></span> `; return `Stroke ${n} of ${ops.length}. ${dot}${q.k === "fillText" ? `Writes «${esc(q.a[0])}»` : n === 1 ? "Paints the whole sheet dark" : DO[q.k]}.`; };
    let busy = false, next = null; const to = async n => { n = Math.max(0, Math.min(ops.length, n)); r.value = n; info.innerHTML = tell(n); if (busy) { next = n; return; } busy = true; await draw(n); busy = false; if (next != null) { const z = next; next = null; to(z); } };
    const halt = () => { cancelAnimationFrame(raf); raf = 0; play.textContent = "▶ Draw it all"; };
    r.oninput = () => { halt(); to(+r.value); }; $("[data-less]", box).onclick = () => { halt(); to(+r.value - 1); }; $("[data-more]", box).onclick = () => { halt(); to(+r.value + 1); };
    play.onclick = () => { if (raf) return halt(); const from = +r.value >= ops.length ? 0 : +r.value, t0 = performance.now(); play.textContent = "❚❚ Pause"; const f = t => { if (!cv.isConnected) return; const n = Math.floor(from + (t - t0) / 90); if (n !== +r.value) to(n); if (n >= ops.length) halt(); else raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); };
    to(Math.round(ops.length * .55)); }

  // ---------- libraries ----------
  const LIBS = self.TALLER_LIBRERIAS;
  let libCode = null;
  function libraries(){
    main.innerHTML = `<h2>Python libraries</h2><p>A library is a box of tools that somebody else wrote. Python has hundreds of thousands. These are the useful ones for graphs, maps and weather.</p><div class="lesson lib"><div class="left"><details class="box" open><summary>Your workshop</summary><div class="in left"><div data-bench class="left"></div></div></details>
      <details class="box"><summary>Add another library</summary><div class="in"><p>Write its name as it appears on <a href="https://pypi.org" target="_blank" rel="noopener" style="color:inherit">pypi.org</a>, the public list of Python libraries. It stays until you close the page.</p><form class="addlib"><input name="lib" aria-label="Name of the library" placeholder="for example: windrose" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" required pattern="[A-Za-z0-9._\\-]+(==[0-9A-Za-z.]+)?"><button class="btn pri">Add</button></form><p data-add role="status"></p><p>${LIBS.no}</p></div></details>
      <details class="box"><summary>Files you can use</summary><div class="in"><table class="nums"><tbody>${LIBS.files.map(([f, t]) => `<tr><td><code>${f}</code></td><td style="text-align:left">${esc(t)}</td></tr>`).join("")}</tbody></table></div></details>
      <div class="libs">${LIBS.groups.map(([g, L]) => `<h3>${esc(g)}</h3>` + L.map(l => `<details class="box"><summary><span><b style="color:var(--fg)">${l.n}</b> ${esc(l.t)}</span></summary><div class="in">${rich(l.d)}<button type="button" class="btn" data-l="${l.n}">Put an example in the workshop</button></div></details>`).join("")).join("")}</div></div>${right()}</div>`;
    const root = $(".lesson"), first = LIBS.groups[0][1].find(l => l.n === LIBS.first).code, b = bench($("[data-bench]"), root, libCode ?? first, {original:first, onedit:c => { libCode = c; }}); show(root, {}); $(".none").textContent = "Press Run to see the result here.";
    main.querySelectorAll("[data-l]").forEach(q => q.onclick = () => { const l = LIBS.groups.flatMap(g => g[1]).find(l => l.n === q.dataset.l); libCode = l.code; b.set(l.code); b.say(`Example of ${l.n}. Press Run.`); const d = $("[data-bench]").closest("details"); d.open = true; d.scrollIntoView({block:"start"}); });
    $(".addlib").onsubmit = async e => { e.preventDefault(); const f = e.target, n = f.lib.value.trim(), s = $("[data-add]"), k = $("button", f); k.disabled = true; const r = await Py.add(n, t => { s.textContent = t; }); k.disabled = false;
      s.textContent = r.version ? `${n} ${r.version} is ready. Write «import» and its name in the workshop.` : r.stopped ? "Stopped." : r.offline ? "Python could not be downloaded. Check the connection." : /pure Python|wheel/i.test(r.fail) ? `${n} can't be added: it needs parts that only run on a computer, or no library has that name.` : /fetch metadata/i.test(r.fail) ? `No library called ${n} was found. Check the name and the connection.` : `${n} could not be added. ${r.fail}`; }; }

  // ---------- sections ----------
  let LL; try { const r = await fetch(D + "lecciones.json", {cache:"no-cache"}); if (!r.ok) throw 0; LL = await r.json(); } catch { main.innerHTML = `<p class="note err"><b>The lessons could not be read.</b> Check the connection and reload the page.</p>`; return; }
  const SEC = [...LL.map((L, i) => [L.id, `${i + 1}. ${L.title}`, () => lesson(L)]), ["made", "How was this made?", made], ["libraries", "Libraries", libraries]];
  tabs.innerHTML = SEC.map(([k, t]) => `<button type="button" data-s="${k}">${esc(t)}</button>`).join("");
  const go = () => { const k = location.hash.slice(1), s = SEC.find(q => q[0] === k) || SEC[0]; if (Py.busy) Py.stop(); tabs.querySelectorAll("button").forEach(b => { if (b.dataset.s === s[0]) { b.setAttribute("aria-current", "page"); b.scrollIntoView({block:"nearest", inline:"center"}); } else b.removeAttribute("aria-current"); }); scrollTo(0, 0); s[2](); };
  tabs.onclick = e => { const b = e.target.closest("button"); if (b) location.hash = b.dataset.s; }; addEventListener("hashchange", go); go();
})();
