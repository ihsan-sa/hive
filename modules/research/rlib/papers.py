"""research paper: find a legal free copy of a paper (author's PDF, repository, arXiv) and save it.

Sources: OpenAlex (every open location), Semantic Scholar (openAccessPdf), arXiv by title.
Shadow libraries (Sci-Hub, LibGen and the like) are never searched, offered or fetched."""
import json, os, re, urllib.parse
from difflib import SequenceMatcher
from pathlib import Path
from . import net
from .engines import base

SHADOW = ("sci-hub", "scihub", "libgen", "library.lol", "booksc", "z-lib", "zlibrary", "z-library", "1lib", "annas-archive", "anna's archive", "sci.bban", "nexus")
DOI_RE = re.compile(r"\b(10\.\d{4,9}/[^\s\"<>]+)", re.I)
WAYS_IN = ["your university library: sign in through its proxy or library search and open the DOI link",
           "interlibrary loan through your library, for what it doesn't hold",
           "ask an author: most will send their paper if asked (the address is on their own page)",
           "the publisher's page (the DOI link): some papers are free there after a while"]


def is_shadow(url_or_name):
    s = (url_or_name or "").lower()
    return any(k in s for k in SHADOW)


def doi_of(q):
    m = DOI_RE.search(urllib.parse.unquote(q or ""))
    return m.group(1).rstrip(".,;)") if m else ""


def _json(url):
    r = net.get(url, headers={"Accept": "application/json"})
    if r.error or r.status != 200: return None, r.error or f"HTTP {r.status}"
    try: return json.loads(r.body), ""
    except ValueError as e: return None, f"not JSON: {e}"


def norm(t): return " ".join(re.sub(r"[^a-z0-9 ]", " ", (t or "").lower()).split())
def similar(a, b): return SequenceMatcher(None, norm(a), norm(b)).ratio()


def _openalex_work(doi, title, notes):
    oa = base("openalex", "https://api.openalex.org")
    if doi:
        w, e = _json(oa + "/works/doi:" + urllib.parse.quote(doi, safe="/"))
        if e: notes.append(f"openalex: {e}")
        return w
    d, e = _json(oa + "/works?per-page=5&search=" + urllib.parse.quote(title))
    if e: notes.append(f"openalex: {e}"); return None
    best = max(d.get("results") or [], key=lambda x: similar(x.get("display_name"), title), default=None)
    return best if best and similar(best.get("display_name"), title) >= 0.8 else None


def _openalex_copies(w):
    out = []
    for loc in (w or {}).get("locations") or []:
        url = loc.get("pdf_url") or (loc.get("landing_page_url") if loc.get("is_oa") else None)
        if not url or not loc.get("is_oa"): continue
        src = ((loc.get("source") or {}).get("display_name")) or "open location"
        out.append({"url": url, "found_by": "openalex", "host": src, "version": loc.get("version") or "", "license": loc.get("license") or "", "pdf": bool(loc.get("pdf_url"))})
    return out


def _s2(doi, title, notes):
    s2 = base("semanticscholar", "https://api.semanticscholar.org")
    f = "fields=title,openAccessPdf,externalIds"
    if doi:
        d, e = _json(f"{s2}/graph/v1/paper/DOI:{urllib.parse.quote(doi, safe='/')}?{f}")
    else:
        d, e = _json(f"{s2}/graph/v1/paper/search?limit=3&query={urllib.parse.quote(title)}&{f}")
        if d: d = max(d.get("data") or [], key=lambda x: similar(x.get("title"), title), default=None)
        if d and similar(d.get("title"), title) < 0.8: d = None
    if e: notes.append(f"semanticscholar: {e}")
    if not d: return None, []
    out = []
    pdf = (d.get("openAccessPdf") or {}).get("url")
    if pdf: out.append({"url": pdf, "found_by": "semanticscholar", "host": urllib.parse.urlsplit(pdf).hostname or "", "version": (d.get("openAccessPdf") or {}).get("status") or "", "license": (d.get("openAccessPdf") or {}).get("license") or "", "pdf": True})
    ax = (d.get("externalIds") or {}).get("ArXiv")
    if ax: out.append({"url": f"https://arxiv.org/pdf/{ax}", "found_by": "semanticscholar", "host": "arXiv", "version": "preprint", "license": "", "pdf": True})
    return d, out


def _arxiv(title, notes):
    import xml.etree.ElementTree as ET
    ax = base("arxiv", "https://export.arxiv.org")
    r = net.get(f"{ax}/api/query?max_results=3&search_query=ti:{urllib.parse.quote(chr(34) + title + chr(34))}")
    if r.error or r.status != 200: notes.append(f"arxiv: {r.error or 'HTTP %d' % r.status}"); return []
    A = "{http://www.w3.org/2005/Atom}"
    try: root = ET.fromstring(r.body)
    except ET.ParseError as e: notes.append(f"arxiv: {e}"); return []
    out = []
    for e in root.iter(A + "entry"):
        t = " ".join(e.findtext(A + "title", "").split())
        if similar(t, title) < 0.85: continue
        abs_url = e.findtext(A + "id", "")
        out.append({"url": abs_url.replace("/abs/", "/pdf/"), "found_by": "arxiv", "host": "arXiv", "version": "preprint", "license": "", "pdf": True})
    return out


def find(query):
    """Copies of the paper anyone may read for free, best first, with what was matched and what failed."""
    if is_shadow(query): raise ValueError("shadow libraries (Sci-Hub, LibGen and the like) are not used: give a title or DOI")
    notes, doi = [], doi_of(query)
    title = "" if doi else query.strip()
    w = _openalex_work(doi, title, notes)
    if w:
        doi = doi or doi_of(w.get("doi") or "")
        title = w.get("display_name") or title
    s2, s2c = _s2(doi, title, notes)
    if s2 and not title: title = s2.get("title") or ""
    copies = _openalex_copies(w) + s2c + (_arxiv(title, notes) if title else [])
    seen, out = set(), []
    for c in sorted(copies, key=lambda c: (not c["pdf"], c["version"] not in ("publishedVersion", "GREEN", "GOLD", "BRONZE", "HYBRID"))):
        if is_shadow(c["url"]) or is_shadow(c["host"]): continue
        k = c["url"].rstrip("/").lower()
        if k not in seen: seen.add(k); out.append(c)
    res = {"query": query, "matched_title": title, "doi": doi, "doi_link": f"https://doi.org/{doi}" if doi else "", "copies": out}
    if not w and not s2: res["warning"] = "no catalogue matched this; check the title, or give the DOI"
    proxy = os.environ.get("RESEARCH_LIBRARY_PROXY", "")
    if proxy and doi: res["library_link"] = proxy + res["doi_link"]
    if not out: res["ways_in"] = WAYS_IN
    if notes: res["sources_failed"] = notes
    return res


def slug(t): return (re.sub(r"[^a-z0-9]+", "-", norm(t))[:80].strip("-") or "paper")


def save(res, folder):
    """Fetch the copies in order; keep the first that is really a PDF. Returns the path, or None with reasons in res."""
    Path(folder).mkdir(parents=True, exist_ok=True)
    tried = []
    for c in res["copies"]:
        r = net.get(c["url"], headers={"Accept": "application/pdf,*/*;q=0.5"}, timeout=60)
        if r.error or r.status != 200: tried.append(f"{c['url']}: {r.error or 'HTTP %d' % r.status}"); continue
        if is_shadow(r.url): tried.append(f"{c['url']}: redirected to a shadow library, not kept"); continue
        if not r.body.startswith(b"%PDF"): tried.append(f"{c['url']}: not a PDF (a landing page; open it in a browser)"); continue
        p = Path(folder) / (slug(res["matched_title"] or res["doi"]) + ".pdf")
        p.write_bytes(r.body)
        res["saved"] = {"path": str(p), "bytes": len(r.body), "from": c["url"]}
        if len(r.body) >= net.MAX_BYTES: res["saved"]["warning"] = "hit the size cap: the file may be cut short"
        if tried: res["tried"] = tried
        return p
    res["tried"] = tried
    return None
