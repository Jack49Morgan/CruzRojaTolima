#!/usr/bin/env python3
"""Air quality of the Tolima stations in IDEAM's SISAIRE, as one small JSON for the map.

Usage: sisaire.py PREVIOUS.json OUTPUT.json      (needs: pip install playwright; python -m playwright install chromium)

SISAIRE has no API or open-data export: its public "Consulta de mediciones disponibles" page
(https://sisaire.ideam.gov.co/ideam-sisaire-web/consultas.xhtml) is a JSF/PrimeFaces form behind a bot check. This job
fills that form in a headless browser, exactly as a visitor would: Departamento = TOLIMA, one station at a time, each
parameter it measures, daily averages ("Día (promedio)") for the last 365 days that have data, and reads the result table.
SISAIRE holds validated data, published months late (Dec 2026: Tolima PM10 up to 31 Aug 2026), so it is not real time.
Stations and parameters whose last data are older than KEEP_YEARS are listed without a series."""
import json, sys, os, re, datetime, time

U = "https://sisaire.ideam.gov.co/ideam-sisaire-web/consultas.xhtml"
KEEP_YEARS = 2
DAYS = 365
# SISAIRE does not publish station coordinates on the public pages. Known positions (approximate where noted).
COORDS = {
    "P_CORTOLIMA": (4.43329, -75.21119, "Sede principal de Cortolima, Ibagué", False),   # same site as the CMA weather station 2121500199
    "POLICÍA DE CARRETERAS": (4.4300, -75.2050, "Sede de la Policía de Carreteras, Ibagué (ubicación aproximada)", True),
    "EDIFICIO CEMEX": (4.4440, -75.2390, "Ibagué (ubicación aproximada)", True),
    "LÍBANO": (4.9220, -75.0620, "Líbano (ubicación aproximada)", True),
    "PAYANDÉ": (4.3080, -75.0950, "Payandé, San Luis (ubicación aproximada)", True),
    "CLÍNICA TOLIMA": (4.4400, -75.2280, "Ibagué (ubicación aproximada)", True),
}


def settle(page, ms=1500):
    page.wait_for_timeout(ms)
    page.wait_for_load_state("networkidle")


def pick(page, wid, label):
    """Choose an option of a PrimeFaces SelectOneMenu by its text or value; fires the same AJAX as a click."""
    page.evaluate("""([wid, l]) => { const s = document.getElementById('filtroForm:' + wid + '_input');
        const o = [...s.options].find(o => o.textContent.trim() == l || o.value == l); PF('widget_filtroForm_' + wid).selectValue(o.value); }""", [wid, label])
    settle(page, 2500)


def set_date(page, wid, d):
    page.evaluate("""([wid, d]) => { const el = document.getElementById('filtroForm:' + wid + '_input');
        try { PF('widget_filtroForm_' + wid).setDate(new Date(d + 'T12:00:00')); } catch (e) {}
        el.value = d; el.dispatchEvent(new Event('change', {bubbles:true})); }""", [wid, d])


def read_table(page):
    """All rows of the result table (it is paged 10 rows at a time)."""
    rows, seen = [], set()
    for _ in range(200):
        for tr in page.query_selector_all("[id$=':tablaCons'] tbody tr"):
            tds = [td.inner_text().strip() for td in tr.query_selector_all("td")]
            if len(tds) >= 2 and re.match(r"\d{4}-\d{2}-\d{2}", tds[1]):
                key = tuple(tds)
                if key not in seen:
                    seen.add(key); rows.append(tds)
        nxt = page.query_selector("[id$=':tablaCons'] .ui-paginator-next")
        if not nxt or "ui-state-disabled" in (nxt.get_attribute("class") or ""): break
        nxt.click(); page.wait_for_timeout(700)
    return rows


def num(s):
    try:
        return round(float(s.replace(",", ".")), 2)
    except (ValueError, AttributeError):
        return None


def main(prev_path, out_path):
    from playwright.sync_api import sync_playwright
    try:
        prev = {s["n"]: s for s in json.load(open(prev_path)).get("est", [])}
    except Exception:
        prev = {}
    today = datetime.date.today()
    out = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1400, "height": 1000})
        page.goto(U, wait_until="networkidle", timeout=120000)
        pick(page, "departamentoSel", "TOLIMA")
        n = len(page.query_selector_all("[id='filtroForm:estacionesSel_panel'] li .ui-chkbox-box"))
        prev_i = None
        for i in range(n):
            page.click("[id='filtroForm:estacionesSel']"); page.wait_for_timeout(600)
            lis = page.query_selector_all("[id='filtroForm:estacionesSel_panel'] li")
            name = lis[i].inner_text().strip()
            if prev_i is not None:
                lis[prev_i].query_selector(".ui-chkbox-box").click(); page.wait_for_timeout(300)
            lis[i].query_selector(".ui-chkbox-box").click(); page.wait_for_timeout(300)
            page.mouse.click(5, 5); settle(page, 2500); prev_i = i
            params = [o for o in page.eval_on_selector_all("[id='filtroForm:contaminanteSel_input'] option", "e => e.map(o => o.value)") if o]
            st = {"n": name, "params": {}}
            if name in COORDS:
                st["lat"], st["lon"], st["sitio"], st["aprox"] = COORDS[name]
            for c in params:
                try:
                    pick(page, "contaminanteSel", c)
                    lo = page.inner_text("[id='filtroForm:labelFIniLimite']").split()[-1]
                    hi = page.inner_text("[id='filtroForm:labelFFinLimite']").split()[-1]
                except Exception as e:
                    print("Error leyendo", name, c, e); continue
                info = {"desde": lo, "hasta": hi}
                fin = datetime.date.fromisoformat(hi)
                if (today - fin).days <= KEEP_YEARS * 366:
                    old = prev.get(name, {}).get("params", {}).get(c)
                    if old and old.get("hasta") == hi and old.get("serie"):
                        info["serie"] = old["serie"]   # nothing new published since the last run
                    else:
                        ini = max(datetime.date.fromisoformat(lo), fin - datetime.timedelta(days=DAYS))
                        page.click("[id='filtroForm:labelFFinLimite']"); settle(page)
                        set_date(page, "fechaIni", ini.isoformat()); page.wait_for_timeout(400)
                        pick(page, "tipoSel", "Día (promedio)")
                        page.click("[id='filtroForm:btnConsultar']"); settle(page, 12000)
                        rows = read_table(page)
                        info["serie"] = sorted([r[1][:10], num(r[-1])] for r in rows if num(r[-1]) is not None)
                        print("Consultado", name, c, ini, hi, len(info["serie"]), "días", flush=True)
                st["params"][c] = info
            print("Estación", name, {k: v["hasta"] for k, v in st["params"].items()}, flush=True)
            out.append(st)
        b.close()
    if not out:
        sys.exit("SISAIRE no devolvió estaciones del Tolima; no se publica nada.")
    res = {"generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "fuente": U, "est": out}
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    json.dump(res, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main(*sys.argv[1:3])
