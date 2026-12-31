#!/usr/bin/env python3
"""Collect open vacancies for the 💼 Empleo tab of the Convocatorias page (empleo.js).

Reads whole public listings, never a personal search: what each person looks for is private (Supabase empleo_busqueda) and is
matched in the browser. Do not add anybody's skills or profile here: this repository is public.

  python3 tools/empleos.py salida.json [anterior.json]

Sources (mode "tolima", "remoto" or "colombia"):
  spe         Servicio Público de Empleo: every vacancy in Tolima + every telework vacancy in Colombia (open JSON of its search page)
  reliefweb   ReliefWeb API, only when RELIEFWEB_APPNAME is set: posts in Colombia and posts described as remote
  th          TrabajoHumanitario.org RSS: posts about Colombia
  himalayas, remotive, remoteok, jobicy   remote job boards with an open API. Their terms: link to their own page, name them as
              the source, do not pass the listings to other job boards; Remotive asks for at most 4 readings a day.
Items: id, fuente, modo, titulo, entidad, url, fecha, cierre, lugar, region (who may apply, as the source says), contrato, salario,
texto (start of the description), categoria, visto (first time seen)."""
import datetime as dt, json, os, pathlib, re, ssl, subprocess, sys, tempfile, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from convocatorias import UA, fecha_iso, limpio, norm  # noqa: E402

TEXTO = 1100              # characters of description kept
GUARDAR_DIAS = 60         # of the sources that only list their newest posts
HOY = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5)))
SPE = "https://www.buscadordeempleo.gov.co"
TOLIMA = re.compile(r"\b(tolima|ibague)\b")


def get(url, ctx=None, intentos=4):
    for i in range(intentos):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40, context=ctx) as r:
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code < 500 or i == intentos - 1:
                raise
        except (OSError, ssl.SSLError):   # the SPE server drops one connection in several
            if i == intentos - 1:
                raise
        time.sleep(2 * (i + 1))


def contexto(host):
    """TLS context for a server that does not send its intermediate certificate (www.buscadordeempleo.gov.co): the missing one
    is taken from the address written in the server's own certificate and used only if it chains to a system root.
    Verification stays on."""
    base = os.environ.get("SSL_CERT_FILE") or ssl.get_default_verify_paths().cafile or "/etc/ssl/certs/ca-certificates.crt"
    ctx = ssl.create_default_context()
    if os.environ.get("EMPLEOS_CA"):  # a machine behind a proxy: the intermediate as a PEM file
        ctx.load_verify_locations(os.environ["EMPLEOS_CA"])
        return ctx
    hoja = ssl.get_server_certificate((host, 443), timeout=30)
    aia = subprocess.run(["openssl", "x509", "-noout", "-ext", "authorityInfoAccess"], input=hoja, text=True, capture_output=True).stdout
    m = re.search(r"CA Issuers - URI:(http\S+)", aia)
    if not m:
        return ctx
    der = urllib.request.urlopen(m.group(1), timeout=30).read()
    pem = der.decode() if der.startswith(b"-----") else ssl.DER_cert_to_PEM_cert(der)
    with tempfile.NamedTemporaryFile("w", suffix=".pem") as f:
        f.write(pem)
        f.flush()
        if subprocess.run(["openssl", "verify", "-CAfile", base, f.name], capture_output=True).returncode:
            raise RuntimeError("el certificado intermedio no es de una autoridad reconocida")
    ctx.load_verify_locations(cadata=pem)
    return ctx


def arreglar(s):
    """Undo UTF-8 read as Latin-1 or Windows-1252 in the SPE texts ("Â¡", "Ã±", "Ã“")."""
    def uno(m):
        for cod in ("latin-1", "cp1252"):
            try:
                return m.group().encode(cod).decode("utf-8")
            except UnicodeError:
                pass
        return m.group()
    return re.sub(r"[\u00c2\u00c3][^\x00-\x7f]", uno, s or "").replace("$hNo Codigo vacante$", "")


def epoca(s):
    return dt.datetime.fromtimestamp(int(s), HOY.tzinfo).strftime("%Y-%m-%dT%H:%M:%S") if s else None


def dinero(a, b, moneda="USD", cada=""):
    if not (a or b):
        return ""
    v = [f"{int(float(x)):,}".replace(",", ".") for x in dict.fromkeys(x for x in (a, b) if x)]
    return " a ".join(v) + f" {moneda or ''}" + (f" / {cada}" if cada else "")


# ---------------------------------------------------------------- sources
def spe():
    ctx = contexto("www.buscadordeempleo.gov.co")
    def pag(q, n):
        return json.loads(get(f"{SPE}/backbue/v1/vacantes/resultados?page={n}&{q}", ctx))
    out = {}
    for q, modo in (("TELETRABAJO=1", "remoto"), ("DEPARTAMENTO=TOLIMA", "tolima")):
        uno = pag(q, 1)
        n = min(int(uno.get("totalPages") or 1), 80)
        with ThreadPoolExecutor(3) as ex:
            pags = [uno, *ex.map(lambda i: pag(q, i), range(2, n + 1))]
        for v in (v for p in pags for v in p["resultados"]):
            pr = (v.get("DETALLES_PRESTADOR") or [{}])[0]
            muni, dep = (v.get("MUNICIPIO") or "").title(), (v.get("DEPARTAMENTO") or "").title()
            m = "tolima" if norm(dep) == "tolima" else modo
            sal = v.get("RANGO_SALARIAL") or ""
            out[v["CODIGO_VACANTE"]] = {
                "id": "spe:" + v["CODIGO_VACANTE"], "modo": m, "titulo": limpio(arreglar(v.get("TITULO_VACANTE")), 200),
                "entidad": "vía " + pr["NOMBRE_PRESTADOR"].strip() if pr.get("NOMBRE_PRESTADOR") else "",
                "url": pr.get("URL_DETALLE_VACANTE") or SPE, "fecha": fecha_iso(v.get("FECHA_PUBLICACION")),
                "cierre": fecha_iso(v.get("FECHA_VENCIMIENTO")), "lugar": ", ".join(dict.fromkeys(x for x in (muni, dep) if x)),
                "region": "Colombia" if m == "remoto" else "",
                "contrato": " · ".join(x for x in (v.get("TIPO_CONTRATO"), "teletrabajo" if v.get("TELETRABAJO") and m == "tolima" else "") if x),
                "salario": sal if "$" in sal else "", "texto": limpio(arreglar(v.get("DESCRIPCION_VACANTE")), TEXTO),
                "categoria": v.get("SECTOR_ECONOMICO") or ""}
    # the same vacancy is often registered several times: one of each, the newest
    unicas = {}
    for it in sorted(out.values(), key=lambda i: i["fecha"] or ""):
        unicas[norm("|".join([it["titulo"], it["lugar"], it["entidad"], it["texto"]]))] = it
    return list(unicas.values())


REMOTO = re.compile(r"\b(home[- ]based|fully remote|100 ?% remot[eo]|remote (position|role|work|job|consultan\w+|contract|within|from|with|based|or)"
                    r"|work(ing)? remotely|teletrabajo|trabajo remoto|modalidad remota|(location|duty station|lugar)\W{1,3}remot[eoa])\b")


def reliefweb():
    """Official API: needs an approved name (free form linked at apidoc.reliefweb.int) in RELIEFWEB_APPNAME. Their RSS works
    without one, but robots.txt closes it to automatic readers, so it is not used."""
    out, desde = [], 0
    cuerpo = {"limit": 500, "sort": ["date.created:desc"],
              "fields": {"include": ["title", "url_alias", "url", "source.name", "country.name", "date.created", "date.closing", "body"]}}
    while desde < 5000:
        req = urllib.request.Request("https://api.reliefweb.int/v2/jobs?appname=" + urllib.parse.quote(os.environ["RELIEFWEB_APPNAME"]),
                                     data=json.dumps({**cuerpo, "offset": desde}).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=90) as r:
            data = json.loads(r.read())["data"]
        for j in data:
            f = j["fields"]
            pais = [c["name"] for c in f.get("country") or []]
            titulo, texto = limpio(f["title"], 200), limpio(f.get("body"))
            en = norm(titulo + " " + texto[:5000])
            if pais == ["Colombia"] and TOLIMA.search(en):
                modo = "tolima"
            elif REMOTO.search(en) or re.search(r"\bremote\b", norm(titulo)):
                modo = "remoto"
            elif "Colombia" in pais:
                modo = "colombia"
            else:
                continue
            donde = limpio(", ".join(pais), 160)
            out.append({"id": f"rw:{j['id']}", "modo": modo, "titulo": titulo, "url": f.get("url_alias") or f["url"],
                        "entidad": ", ".join(x["name"] for x in f.get("source") or []), "fecha": fecha_iso(f["date"].get("created")),
                        "cierre": fecha_iso(f["date"].get("closing")), "lugar": "" if modo == "remoto" else donde,
                        "region": donde if modo == "remoto" else "", "texto": limpio(texto, TEXTO)})
        if len(data) < 500:
            break
        desde += 500
    return out


def th():
    out = []
    for n in (1, 2):
        root = ET.fromstring(get(f"https://trabajohumanitario.org/feed/?paged={n}"))
        for it in root.iter("item"):
            cats = [c.text or "" for c in it.findall("category")]
            titulo = limpio(it.findtext("title"), 200)
            texto = limpio(it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or it.findtext("description"))
            en = norm(" ".join([titulo, *cats]))
            if "Vacantes" not in cats or "colombia" not in en and not TOLIMA.search(en):
                continue
            url = it.findtext("link")
            out.append({"id": "th:" + url.rstrip("/").rsplit("/", 1)[-1], "modo": "tolima" if TOLIMA.search(en) else "colombia",
                        "titulo": titulo, "entidad": "", "url": url, "fecha": fecha_iso(it.findtext("pubDate")), "cierre": None,
                        "lugar": "Colombia", "texto": limpio(texto, TEXTO)})
    return out


def himalayas():
    out = []
    for n in range(1, 16):   # newest first; what earlier runs read is kept until it expires
        try:
            jobs = json.loads(get(f"https://himalayas.app/jobs/api/search?country=CO&sort=recent&ai_training=hide&page={n}"))["jobs"]
        except urllib.error.HTTPError as e:
            if e.code == 429 and out:   # reading allowance used up: enough for this run
                break
            raise
        if not jobs:
            break
        for j in jobs:
            r = j.get("locationRestrictions") or []
            out.append({"id": "hi:" + j["guid"].split("/companies/")[-1], "modo": "remoto", "titulo": limpio(j["title"], 200),
                        "entidad": j.get("companyName") or "", "url": j["applicationLink"], "fecha": epoca(j.get("pubDate")),
                        "cierre": epoca(j.get("expiryDate")),
                        # every one of these is open to Colombia (that is the query)
                        "region": "Worldwide" if not r else ", ".join(r) if len(r) <= 4 else f"Colombia y {len(r) - 1} países más",
                        "contrato": j.get("employmentType") or "",
                        "salario": dinero(j.get("minSalary"), j.get("maxSalary"), j.get("currency"), j.get("salaryPeriod")),
                        "texto": limpio(j.get("description") or j.get("excerpt"), TEXTO),
                        "categoria": " ".join(c.replace("-", " ") for c in (j.get("categories") or [])[:8])})
        time.sleep(3)
    return out


def remotive():
    return [{"id": f"re:{j['id']}", "modo": "remoto", "titulo": limpio(j["title"], 200), "entidad": j["company_name"], "url": j["url"],
             "fecha": fecha_iso(j["publication_date"]), "cierre": None, "region": j.get("candidate_required_location") or "",
             "contrato": (j.get("job_type") or "").replace("_", " "), "salario": j.get("salary") or "",
             "texto": limpio(j["description"], TEXTO), "categoria": " ".join([j.get("category") or "", *(j.get("tags") or [])])}
            for j in json.loads(get("https://remotive.com/api/remote-jobs"))["jobs"]]


def remoteok():
    return [{"id": f"ro:{j['id']}", "modo": "remoto", "titulo": limpio(arreglar(j["position"]), 200), "entidad": arreglar(j.get("company")),
             "url": j["url"], "fecha": epoca(j.get("epoch")), "cierre": None, "region": arreglar(j.get("location")),
             "salario": dinero(j.get("salary_min"), j.get("salary_max"), "USD", "annual"),
             "texto": limpio(arreglar(j.get("description")), TEXTO), "categoria": " ".join(j.get("tags") or [])}
            for j in json.loads(get("https://remoteok.com/api")) if j.get("position")]


def jobicy():
    out, cur = [], ""
    for _ in range(5):
        d = json.loads(get("https://jobicy.com/api/jobs?count=200" + ("&cursor=" + urllib.parse.quote(cur) if cur else "")))
        out += [{"id": f"jo:{j['id']}", "modo": "remoto", "titulo": limpio(j["jobTitle"], 200), "entidad": limpio(j["companyName"]),
                 "url": j["url"], "fecha": fecha_iso(j["pubDate"]), "cierre": fecha_iso(j.get("expiryDate")), "region": limpio(j.get("jobGeo")),
                 "contrato": ", ".join(j.get("jobType") or []),
                 "salario": dinero(j.get("salaryMin"), j.get("salaryMax"), j.get("salaryCurrency"), j.get("salaryPeriod")),
                 "texto": limpio(j.get("jobDescription") or j.get("jobExcerpt"), TEXTO), "categoria": limpio(" ".join(j.get("jobIndustry") or []))}
                for j in d.get("jobs") or []]
        cur = d.get("nextCursor")
        if not (d.get("hasMore") and cur):
            break
        time.sleep(1)
    return out


# id, name, page, reader, "parcial" = the source lists only its newest posts: keep the earlier ones until they close
FUENTES = [("spe", "Servicio Público de Empleo", SPE, spe, False), ("rw", "ReliefWeb", "https://reliefweb.int/jobs", reliefweb, False),
           ("th", "TrabajoHumanitario.org", "https://trabajohumanitario.org", th, True),
           ("hi", "Himalayas", "https://himalayas.app", himalayas, True), ("re", "Remotive", "https://remotive.com", remotive, False),
           ("ro", "Remote OK", "https://remoteok.com", remoteok, False), ("jo", "Jobicy", "https://jobicy.com", jobicy, True)]


if not os.environ.get("RELIEFWEB_APPNAME"):
    FUENTES = [f for f in FUENTES if f[0] != "rw"]


def main():
    salida = pathlib.Path(sys.argv[1])
    antes = {}
    if len(sys.argv) > 2 and pathlib.Path(sys.argv[2]).exists():
        try:
            antes = {i["id"]: i for i in json.loads(pathlib.Path(sys.argv[2]).read_text(encoding="utf-8")).get("items", [])}
        except ValueError:
            print("el archivo anterior no se pudo leer; se empieza de nuevo")
    ahora, hoy = HOY.strftime("%Y-%m-%dT%H:%M:%S"), HOY.strftime("%Y-%m-%d")
    limite = (HOY - dt.timedelta(days=GUARDAR_DIAS)).strftime("%Y-%m-%d")

    def leer(f):
        try:
            return f[3](), ""
        except Exception as e:  # one source down must not lose the others
            return None, f"{type(e).__name__}: {e}"[:200]

    with ThreadPoolExecutor(len(FUENTES)) as ex:
        leidos = list(ex.map(leer, FUENTES))
    items, estado = {}, []
    for (fid, nombre, web, _, parcial), (got, err) in zip(FUENTES, leidos):
        ok = bool(got)   # an empty answer is treated as a failure too: these listings are never empty
        for it in got or []:
            it.update(fuente=fid, visto=antes.get(it["id"], {}).get("visto") or ahora)
            items[it["id"]] = it
        if parcial or not ok:
            for k, it in antes.items():
                if it.get("fuente") == fid and k not in items and (it.get("fecha") or it["visto"]) >= limite \
                        and it.get("region") != "USA":   # most of Jobicy: only the newest ones, to keep the file small
                    items[k] = it
        estado.append({"id": fid, "nombre": nombre, "web": web, "ok": ok, **({"error": err or "sin resultados"} if not ok else {})})
        print(f"{'OK ' if ok else 'ERR'} {nombre}: {len(got or [])} {err}")
    lista = [{k: v for k, v in it.items() if v} for it in items.values() if not it.get("cierre") or it["cierre"][:10] >= hoy]
    lista.sort(key=lambda i: i.get("fecha") or i["visto"], reverse=True)
    if not any(e["ok"] for e in estado):
        sys.exit("ninguna fuente respondió: no se publica nada")
    salida.write_text(json.dumps({"generado": ahora, "fuentes": estado, "items": lista}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(lista)} vacantes, {salida.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
