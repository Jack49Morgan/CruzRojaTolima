// Runs Python in a Web Worker, so a slow or endless program never freezes the page (taller.js ends the worker to stop it).
// Python is Pyodide (CPython compiled to WebAssembly), downloaded from jsDelivr the first time something is run and kept by the browser.
// Messages in: {id, code, extras, base} runs code; {id, add, extras, base} adds a library. Out: {id, status} while working, then {id, done:{...}}.
const VERSION = "314.0.8", CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
const FILES = ["rain-montezuma.csv", "rain-tolima.csv", "temp-tolima.csv", "rain-grid.nc", "tree-cover.nc", "rivers-tolima.geojson", "municipios.geojson"];
// libraries that are not part of Pyodide but install from PyPI; the key is the name used in "import"
const FROM_PYPI = {seaborn:"seaborn", plotly:"plotly", folium:"folium", metpy:"metpy", h5netcdf:"h5netcdf"};

const RUNNER = `
import sys, io, time, traceback, ast, base64, warnings

def _short(e, code):
    "The last line of the error and the line of the user's code where it happened."
    line = None
    if isinstance(e, SyntaxError): line = e.lineno
    else:
        for f in traceback.extract_tb(e.__traceback__):
            if f.filename == "<your code>": line = f.lineno
    return {"kind": type(e).__name__, "text": "".join(traceback.format_exception_only(e)).strip().splitlines()[-1], "line": line}

warnings.filterwarnings("ignore", module="threadpoolctl")

def _html(v):
    if hasattr(v, "to_plotly_json") and hasattr(v, "to_html"): 
        import plotly.offline as po
        return v.to_html(include_plotlyjs=f"https://cdn.jsdelivr.net/npm/plotly.js-dist-min@{po.get_plotlyjs_version()}/plotly.min.js")
    if type(v).__module__.startswith("folium"): return v.get_root().render()
    if type(v).__module__.startswith("altair") and hasattr(v, "to_html"): return v.to_html()

def _run(code):
    out, old, t = io.StringIO(), (sys.stdout, sys.stderr), time.time()
    r = {"out": "", "imgs": [], "html": None, "err": None}
    ns = {"__name__": "__main__"}
    plt = sys.modules.get("matplotlib.pyplot")
    if plt: plt.close("all"); plt.rcdefaults(); plt.switch_backend("agg")
    sys.stdout = sys.stderr = out
    try:
        tree = ast.parse(code, "<your code>"); last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr): last = ast.Expression(tree.body.pop().value)
        exec(compile(tree, "<your code>", "exec"), ns)
        if last is not None:
            v = eval(compile(last, "<your code>", "eval"), ns)
            r["html"] = _html(v)
            plain = type(v).__module__.split(".")[0] not in ("matplotlib", "cartopy") and not (isinstance(v, (list, tuple)) and v and type(v[0]).__module__.startswith("matplotlib"))
            if v is not None and r["html"] is None and plain: print(v)
    except BaseException as e: r["err"] = _short(e, code)
    finally: sys.stdout, sys.stderr = old
    plt = sys.modules.get("matplotlib.pyplot")
    if plt:
        for n in plt.get_fignums()[:4]:
            b = io.BytesIO()
            try: plt.figure(n).savefig(b, dpi=150, format="png")
            except Exception as e: r["err"] = r["err"] or _short(e, code); continue
            r["imgs"].append(base64.b64encode(b.getvalue()).decode())
        plt.close("all")
    s = out.getvalue().rstrip(); r["out"] = s if len(s) < 20000 else s[:20000] + "\\n… (cut here)"; r["s"] = time.time() - t
    return r
`;

let py = null; const have = new Set();
const say = (id, status) => postMessage({id, status});
async function start(id){
  if (py) return py;
  say(id, "Downloading Python, about 23 MB, only the first time…");
  const {loadPyodide} = await import(CDN + "pyodide.mjs"), p = await loadPyodide({indexURL:CDN, env:{MPLBACKEND:"agg", HOME:"/home/pyodide"}});
  p.runPython(RUNNER); py = p; return p; }
// adds a library: first from Pyodide's own collection, then from PyPI
async function add(id, name){
  if (have.has(name)) return; say(id, `Getting ${name}…`);
  await py.loadPackage("micropip", {messageCallback:() => {}}); const mp = py.pyimport("micropip");
  try { await mp.install(name); } finally { mp.destroy(); } have.add(name); }
async function prepare(id, code){
  let names = []; try { const f = py.pyimport("pyodide.code").find_imports(code); names = f.toJs(); f.destroy(); } catch { /* a syntax error is reported when it runs */ }
  for (const n of names) if (FROM_PYPI[n]) await add(id, FROM_PYPI[n]);
  if (/\.nc\b/.test(code)) names.push("scipy");     // xarray reads this file with scipy
  await py.loadPackagesFromImports(names.map(n => "import " + n).join("\n"), {messageCallback:m => { const q = /^Loading (.+)/.exec(m); if (q) say(id, "Getting " + q[1].replace(/, /g, ", ") + "…"); }, errorCallback:() => {}}); }

self.onmessage = async ({data}) => {
  const {id, code, add:lib, extras = [], base} = data;
  try {
    await start(id); for (const x of extras) if (x !== lib) await add(id, x).catch(() => {});
    if (lib) { await add(id, lib); const v = py.runPython(`import importlib.metadata as _m\n_m.version(${JSON.stringify(lib.split(/[<>=\[ ]/)[0])})`); postMessage({id, done:{version:v}}); return; }
    for (const f of FILES) if (code.includes(f) && !have.has(f)) { say(id, `Reading ${f}…`); const r = await fetch(base + f); if (!r.ok) throw new Error(`${f} could not be read (${r.status})`); py.FS.writeFile(f, new Uint8Array(await r.arrayBuffer())); have.add(f); }
    await prepare(id, code); say(id, "Running…");
    const f = py.globals.get("_run"), p = f(code), r = p.toJs({dict_converter:Object.fromEntries}); p.destroy(); f.destroy(); postMessage({id, done:r});
  } catch (e) { postMessage({id, done:{fail:String(e?.message || e).trim().split("\n").at(-1), offline:!py}}); }
};
