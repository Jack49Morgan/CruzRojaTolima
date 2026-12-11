#!/usr/bin/env python3
"""Collect convocatorias (funding calls, tenders, news about calls) for the 📰 Convocatorias page.

Runs on a schedule in GitHub Actions (government sites often refuse cloud browsers but answer GitHub's runners) and writes
data/convocatorias.json, which convocatorias.html reads. Sources and keywords come from Supabase (supabase/convocatorias.sql,
editable on the page by signed-in users); when those tables are missing, data/convocatorias-fuentes.json is used.

Source types:
  secop   SECOP II processes on datos.gov.co (Socrata), searched with the keywords (last DIAS_SECOP days)
  rss     any RSS/Atom feed: every recent entry is kept, the page shows the ones that match a keyword
  pagina  any web page: its links (text of 20+ characters; "filtro" = text the link address must contain) are kept
  gnews   Google News search "<filtro> <keyword> Colombia" for each keyword (Spanish, last 60 days)
Items keep the date they were first seen ("visto"), so the page can show what is new even when a page gives no date.
The keyword matching itself happens in the page (same rule as coincide() here), so a new keyword works at once on what is
already collected; only SECOP and Google News search by keyword and pick up a new one on the next run.
Also writes data/convocatorias.xml (RSS of the matching items) for anyone who wants it in a feed reader."""
import json, re, sys, html, hashlib, pathlib, unicodedata, urllib.request, urllib.parse, datetime as dt
import email.utils
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "convocatorias.json"
RSS_OUT = ROOT / "data" / "convocatorias.xml"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
      "Accept-Language": "es-CO,es;q=0.9"}
DIAS_SECOP = 120          # SECOP processes published in the last N days
GUARDAR_DIAS = 200        # items not seen again are dropped after N days
MAX_POR_FUENTE = 80
PAGES_URL = "https://jack49morgan.github.io/CruzRojaTolima/"
STOP = {"de", "del", "la", "las", "el", "los", "y", "e", "en", "para", "a", "al", "por", "con", "o", "u"}


def norm(s):
    return unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()


def raiz(w):
    """Word stem used for matching: plural endings off, so "desastres" finds "desastre" and "alerta" finds "alertas"."""
    if len(w) > 5 and w.endswith("es"):
        return w[:-2]
    if len(w) > 4 and w.endswith("s"):
        return w[:-1]
    return w


def patron(palabra):
    """Keyword -> regex on normalised text: its words in order, each may grow (plural), up to 3 other words between them.
    "Conocimiento de riesgo" finds "conocimiento del riesgo"; "Sistema de Alerta Temprana" finds "sistema de alertas tempranas"."""
    ws = [raiz(w) for w in re.findall(r"[a-z0-9]+", norm(palabra)) if w not in STOP]
    if not ws:
        return None
    return re.compile(r"\b" + r"\w*(?:\W+\w+){0,3}?\W+".join(re.escape(w) for w in ws) + r"\w*")


def coincide(texto, pats):
    t = norm(texto)
    return [p for p, rx in pats if rx and rx.search(t)]


def get(url, timeout=45, data=None):
    req = urllib.request.Request(url, headers=UA, data=data)
    for intento in (1, 2):  # government sites are often slow: one more try
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                cs = r.headers.get_content_charset()
            break
        except Exception:
            if intento == 2:
                raise
    for enc in [cs, "utf-8", "latin-1"]:
        if not enc:
            continue
        try:
            return raw.decode(enc)
        except (UnicodeDecodeError, LookupError):
            pass
    return raw.decode("utf-8", "replace")


def limpio(s, n=None):
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = re.sub(r"\s+", " ", html.unescape(s)).strip()
    return (s[:n].rsplit(" ", 1)[0] + "…") if n and len(s) > n else s


def fecha_iso(s):
    """RSS/Atom/Socrata date text -> ISO 'YYYY-MM-DDTHH:MM:SS' (Bogotá time for Socrata, which has no zone) or None."""
    if not s:
        return None
    s = s.strip()
    try:
        d = email.utils.parsedate_to_datetime(s)
        if d.tzinfo:
            d = d.astimezone(dt.timezone(dt.timedelta(hours=-5)))
        return d.strftime("%Y-%m-%dT%H:%M:%S")
    except (TypeError, ValueError):
        pass
    m = re.match(r"(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?))?", s)
    if m:
        return m.group(1) + "T" + ((m.group(2) or "00:00") + ":00")[:8]
    return None


# ---------------------------------------------------------------- configuration
def supa_cfg():
    txt = (ROOT / "incstore.js").read_text(encoding="utf-8")
    url = re.search(r'url:\s*"([^"]+)"', txt).group(1)
    key = re.search(r'key:\s*"([^"]+)"', txt).group(1)
    return url, key


def cargar_config():
    base = json.loads((ROOT / "data" / "convocatorias-fuentes.json").read_text(encoding="utf-8"))
    try:
        url, key = supa_cfg()
        h = {"apikey": key, "Authorization": "Bearer " + key}
        def rest(q):
            req = urllib.request.Request(f"{url}/rest/v1/{q}", headers=h)
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        fu = rest("convocatorias_fuentes?select=id,nombre,tipo,url,filtro,activo&order=creado")
        pa = rest("convocatorias_palabras?select=palabra,activo&order=creado")
        fuentes = [f for f in fu if f.get("activo", True)]
        palabras = [p["palabra"] for p in pa if p.get("activo", True)]
        print(f"configuración de Supabase: {len(fuentes)} fuentes, {len(palabras)} palabras")
        return fuentes, palabras, "supabase"
    except Exception as e:  # table not created yet (or Supabase paused): use the file in the repository
        print("Supabase no disponible, uso data/convocatorias-fuentes.json:", e)
        # stable id from the address, so items keep their source when the list changes
        fuentes = [dict(f, id="u" + hashlib.sha1((f["tipo"] + "|" + f["url"]).encode()).hexdigest()[:10]) for f in base["fuentes"]]
        return fuentes, base["palabras"], "archivo"


# ---------------------------------------------------------------- sources
def secop(f, palabras):
    """SECOP II processes whose name/description have a keyword (words in order, any accent), excluding contratación directa."""
    desde = (dt.date.today() - dt.timedelta(days=DIAS_SECOP)).isoformat()
    txt = "upper(nombre_del_procedimiento||' '||descripci_n_del_procedimiento)"
    conds = []
    for p in palabras:
        ws = [raiz(w) for w in re.findall(r"[a-z0-9]+", norm(p)) if w not in STOP]
        if ws:
            # accented letters may be stored either way: every vowel becomes a one-character wildcard
            like = "%" + "%".join(re.sub(r"[aeiou]", "_", w).upper() for w in ws) + "%"
            conds.append(f"{txt} like '{like}'")
    if not conds:
        return []
    where = (f"fecha_de_publicacion_del > '{desde}' AND modalidad_de_contratacion != 'Contratación directa' "
             f"AND ({' OR '.join(conds)})")
    q = urllib.parse.urlencode({
        "$where": where, "$order": "fecha_de_publicacion_del DESC", "$limit": "1500",
        "$select": "id_del_proceso,referencia_del_proceso,entidad,nombre_del_procedimiento,descripci_n_del_procedimiento,"
                   "fecha_de_publicacion_del,fecha_de_recepcion_de,estado_del_procedimiento,modalidad_de_contratacion,"
                   "precio_base,departamento_entidad,ciudad_entidad,urlproceso"})
    rows = json.loads(get(f"{f['url']}?{q}", timeout=120))
    out = []
    for r in rows:
        nombre = (r.get("nombre_del_procedimiento") or "").strip()
        desc = (r.get("descripci_n_del_procedimiento") or "").strip()
        # many processes are named only by their reference number: the description is the useful title then
        titulo = desc if (len(nombre) < 25 or not re.search(r"[a-zA-Z]{4}", nombre)) and desc else nombre
        url = (r.get("urlproceso") or {}).get("url") or ""
        if "Login" in url:  # some rows only carry the SECOP login page
            url = "https://community.secop.gov.co/Public/Tendering/ContractNoticeManagement/Index"
        lugar = ", ".join(x for x in [r.get("ciudad_entidad"), r.get("departamento_entidad")] if x and x != "No Definido")
        try:
            valor = float(r.get("precio_base") or 0)
        except ValueError:
            valor = 0
        out.append({
            "id": "secop:" + r.get("id_del_proceso", url),
            "titulo": limpio(titulo, 260), "entidad": (r.get("entidad") or "").strip(), "url": url,
            "fecha": fecha_iso(r.get("fecha_de_publicacion_del")), "cierre": fecha_iso(r.get("fecha_de_recepcion_de")),
            "estado": r.get("estado_del_procedimiento"), "modalidad": r.get("modalidad_de_contratacion"),
            "valor": valor or None, "lugar": lugar,
            "depto": r.get("departamento_entidad") if r.get("departamento_entidad") not in (None, "", "No Definido") else "",
            "ref": r.get("referencia_del_proceso"),
            "resumen": limpio(desc, 400) if titulo != desc else "",
        })
    return out


def _rss_items(xml_text, fuente_id):
    xml_text = re.sub(r"^[^<]+", "", xml_text)
    root = ET.fromstring(xml_text.encode("utf-8"))
    out = []
    atom = "{http://www.w3.org/2005/Atom}"
    for it in root.iter():
        tag = it.tag.split("}")[-1]
        if tag not in ("item", "entry"):
            continue
        def t(name):
            for c in it:
                if c.tag.split("}")[-1] == name:
                    return c
            return None
        title = t("title")
        link = t("link")
        href = ""
        if link is not None:
            href = (link.get("href") or link.text or "").strip()
        fecha = None
        for n in ("pubDate", "published", "updated", "date"):
            e = t(n)
            if e is not None and e.text:
                fecha = fecha_iso(e.text)
                break
        desc = t("description") or t("summary") or t("content")
        src = t("source")
        titulo = limpio(title.text if title is not None else "", 260)
        entidad = limpio(src.text) if src is not None and src.text else ""
        if entidad and titulo.endswith(" - " + entidad):
            titulo = titulo[: -len(entidad) - 3]
        if not titulo or not href:
            continue
        out.append({"id": f"{fuente_id}:{href}", "titulo": titulo, "url": href, "fecha": fecha, "entidad": entidad,
                    "resumen": limpio(desc.text if desc is not None else "", 400)})
    return out


def rss(f, palabras):
    return _rss_items(get(f["url"]), f["id"])[:MAX_POR_FUENTE]


def gnews(f, palabras):
    out, vistos, fallos = [], set(), 0
    pre = (f.get("filtro") or "").strip()
    for p in palabras:
        q = f'{pre} "{p}" Colombia'.strip()   # without "Colombia" Google returns Spain, Mexico… too
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
            {"q": q + " when:60d", "hl": "es-419", "gl": "CO", "ceid": "CO:es-419"})
        try:
            for it in _rss_items(get(url), f["id"])[:25]:
                if it["url"] not in vistos:
                    vistos.add(it["url"])
                    out.append(it)
        except Exception as e:
            fallos += 1
            print("  gnews", p, e)
    if fallos and fallos == len(palabras):
        raise RuntimeError("Google Noticias no respondió")
    return out


A_RX = re.compile(r"<a\b[^>]*?href\s*=\s*[\"']([^\"'#]+)[\"'][^>]*>(.*?)</a>", re.S | re.I)
FECHA_TXT = re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b")


TR_RX = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.S | re.I)


def _td(row, clase):
    m = re.search(r'<td[^>]*class="[^"]*' + clase + r'[^"]*"[^>]*>(.*?)</td>', row, re.S | re.I)
    return m.group(1) if m else ""


def _tabla_drupal(f, doc):
    """Drupal listing tables (Minciencias "Convocatorias · todas"): one row per call with title, summary, amount, opening date."""
    out = []
    for row in TR_RX.findall(doc):
        cel = _td(row, "views-field-title")
        a = A_RX.search(cel)
        if not a:
            continue
        url = urllib.parse.urljoin(f["url"], html.unescape(a.group(1)))
        fm = re.search(r'content="(\d{4}-\d\d-\d\d)', _td(row, "fecha"))
        cuantia = re.sub(r"[^\d,]", "", limpio(_td(row, "cuantia"))).split(",")[0]
        num = limpio(_td(row, "numero"))
        out.append({"id": f"{f['id']}:{url}", "titulo": limpio(a.group(2), 260), "url": url,
                    "fecha": fm.group(1) + "T00:00:00" if fm else None, "entidad": "", "ref": ("N.º " + num) if num else None,
                    "valor": float(cuantia) if cuantia else None, "resumen": limpio(_td(row, "views-field-body"), 400)})
    return out


def _texto_enlace(m):
    """Text of a link; when it is only an image, its title/alt; else the last part of the address written as words."""
    txt = limpio(m.group(2))
    if len(txt) >= 20:
        return txt
    for attr in re.findall(r'\b(?:title|alt)\s*=\s*"([^"]{20,})"', m.group(0)):
        return limpio(attr)
    slug = urllib.parse.unquote(m.group(1).rstrip("/").rsplit("/", 1)[-1])
    slug = re.sub(r"\.(aspx|html?|php)$", "", slug, flags=re.I)
    slug = re.sub(r"^\d+[:-]", "", slug)
    words = [w for w in re.split(r"[-_]+", slug) if w]
    if len(words) >= 4:
        t = " ".join(words)
        return t[0].upper() + t[1:]
    return txt


def pagina(f, palabras):
    """Links of a web page. Keeps links whose text is long enough to be a title and whose address (or text) contains "filtro"."""
    doc = get(f["url"])
    tabla = _tabla_drupal(f, doc)
    if tabla:
        return tabla[:MAX_POR_FUENTE]
    filtro = (f.get("filtro") or "").lower()
    out, vistos = [], set()
    for m in A_RX.finditer(doc):
        href = html.unescape(m.group(1)).strip()
        if href.startswith(("javascript:", "mailto:", "tel:")):
            continue
        txt = _texto_enlace(m)
        if len(txt) < 20:
            continue
        url = urllib.parse.urljoin(f["url"], href)
        if filtro and filtro not in url.lower() and norm(filtro) not in norm(txt):
            continue
        if url.rstrip("/") == f["url"].rstrip("/") or url in vistos:
            continue
        if re.fullmatch(r"(ver m[aá]s|leer m[aá]s|siguiente|anterior|inicio|m[aá]s informaci[oó]n).*", txt, re.I):
            continue
        vistos.add(url)
        # a date written next to the link (dd/mm/aaaa) in the following 300 characters, when there is one
        cerca = limpio(doc[m.end(): m.end() + 300])
        fm = FECHA_TXT.search(cerca)
        fecha = None
        if fm:
            try:
                fecha = dt.date(int(fm.group(3)), int(fm.group(2)), int(fm.group(1))).isoformat() + "T00:00:00"
            except ValueError:
                pass
        out.append({"id": f"{f['id']}:{url}", "titulo": limpio(txt, 260), "url": url, "fecha": fecha, "entidad": "",
                    "resumen": ""})
        if len(out) >= MAX_POR_FUENTE:
            break
    return out


TIPOS = {"secop": secop, "rss": rss, "gnews": gnews, "pagina": pagina}


# ---------------------------------------------------------------- RSS output
def escribir_rss(items, fuentes):
    nombres = {f["id"]: f["nombre"] for f in fuentes}
    parts = ['<?xml version="1.0" encoding="utf-8"?>', '<rss version="2.0"><channel>',
             "<title>SAT Tolima · Convocatorias</title>", f"<link>{PAGES_URL}convocatorias.html</link>",
             "<description>Convocatorias y procesos relacionados con gestión del riesgo (Cruz Roja Colombiana, Seccional Tolima)"
             "</description>", "<language>es-co</language>"]
    for it in items[:150]:
        d = it.get("fecha") or it["visto"]
        try:
            pub = email.utils.format_datetime(dt.datetime.fromisoformat(d[:19]).replace(tzinfo=dt.timezone(dt.timedelta(hours=-5))))
        except ValueError:
            pub = ""
        desc = " · ".join(x for x in [nombres.get(it["fuente"], ""), it.get("entidad"), ", ".join(it["palabras"]),
                                       it.get("resumen")] if x)
        parts.append("<item><title>%s</title><link>%s</link><guid isPermaLink=\"false\">%s</guid>%s<description>%s</description></item>" % (
            html.escape(it["titulo"]), html.escape(it["url"]), html.escape(it["id"]),
            f"<pubDate>{pub}</pubDate>" if pub else "", html.escape(desc)))
    parts.append("</channel></rss>")
    RSS_OUT.write_text("\n".join(parts), encoding="utf-8")


def main():
    fuentes, palabras, origen = cargar_config()
    pats = [(p, patron(p)) for p in palabras]
    antes = {}
    if OUT.exists():
        try:
            antes = {i["id"]: i for i in json.loads(OUT.read_text(encoding="utf-8")).get("items", [])}
        except ValueError:
            pass
    ahora = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5))).strftime("%Y-%m-%dT%H:%M:%S")
    items, estado = {}, []
    for f in fuentes:
        fn = TIPOS.get(f.get("tipo"))
        e = {"id": f["id"], "nombre": f["nombre"], "tipo": f.get("tipo"), "url": f.get("url"), "ok": False, "n": 0}
        if not fn:
            e["error"] = "tipo desconocido"
            estado.append(e)
            continue
        try:
            got = fn(f, palabras)
            for it in got:
                it["fuente"] = f["id"]
                prev = antes.get(it["id"])
                it["visto"] = prev["visto"] if prev else ahora
                items[it["id"]] = it
            e.update(ok=True, n=len(got))
            print(f"OK  {f['nombre']}: {len(got)}")
        except Exception as ex:
            e["error"] = limpio(str(ex) or type(ex).__name__, 200)
            print(f"ERR {f['nombre']}: {ex}")
            # keep what this source gave before, so one bad run does not empty it
            for k, it in antes.items():
                if it.get("fuente") == f["id"] and k not in items:
                    items[k] = it
        estado.append(e)
    # items from earlier runs that are no longer listed (pages show only their newest links) stay a while
    ids_activas = {f["id"] for f in fuentes}
    limite = (dt.datetime.now() - dt.timedelta(days=GUARDAR_DIAS)).strftime("%Y-%m-%d")
    for k, it in antes.items():
        if k not in items and it.get("fuente") in ids_activas and (it.get("visto") or "") >= limite:
            items[k] = it
    lista = sorted(items.values(), key=lambda i: (i.get("fecha") or i["visto"]), reverse=True)
    for it in lista:
        it["palabras"] = coincide(" ".join([it.get("titulo") or "", it.get("resumen") or "", it.get("entidad") or ""]), pats)
    OUT.write_text(json.dumps({"generado": ahora, "config": origen, "palabras": palabras, "fuentes": estado, "items": lista},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    escribir_rss([i for i in lista if i["palabras"]], fuentes)
    print(f"{len(lista)} elementos, {sum(1 for i in lista if i['palabras'])} con palabra clave")


if __name__ == "__main__":
    main()
