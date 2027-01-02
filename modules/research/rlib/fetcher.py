"""Read a page by whichever honest route works: plain request, then a real browser, then the Internet Archive's copy.
It goes no further than that: no proxies or challenge solving. A page it can't read comes back as blocked, never as content."""
import datetime as dt, html.parser, json, os, pathlib, re, shlex, shutil, subprocess, sys, tempfile, threading, time, unicodedata, urllib.parse
from . import net, pdfboxes
from .extract import domain_of, parse_date, parse_html
from .store import now

CHALLENGE = re.compile(r"just a moment\.\.\.|attention required|verify you are (a )?human|checking your browser|enable javascript and cookies|access denied|request unsuccessful|are you a robot|captcha|pardon our interruption|you have been blocked|unusual traffic|prove your humanity|complete the challenge below", re.I)
GONE = ("HTTP 404", "HTTP 410", "the page says it isn't there")   # the site answered: a browser would only render its error page as if it were the page
# Wordings not in CHALLENGE: a short page whose title is a verification step, or that says several of these things, is a gate and not a page.
MISSING = "the page says it isn't there"
MISSING_TITLE = re.compile(r"\b(?:sub)?page\b[^.|]{0,25}\b(?:not|n['\u2019]t|cannot) (?:be |been )?found\b|\b(?:sub)?page (?:does not|doesn['\u2019]t|no longer) exists?\b|^\W*(?:error )?404\b(?! \w+ \w+ \w+)|\b(?:error 404|404 error|404 not found)\b|^\W*not found\W*$", re.I)
GATE_TITLE = re.compile(r"verif|security check|human|robot|bot\b|one more step|just a (moment|second)|please wait|checking|are you|access (denied|check)|blocked|challenge|confirm you|not a (robot|bot)", re.I)
GATE_SOFT = [re.compile(p, re.I) for p in (r"\bbots?\b|\brobots?\b|automated (traffic|access|requests?)", r"\bhuman\b|real person", r"\bbrowser\b", r"\bverif(y|ication|ying)\b|\bconfirm\b", r"security (check|service|measure)|ray id|cloudflare|incident id|reference (id|number)", r"\bjavascript\b|\bcookies\b", r"suspicious|unusual|\bblocked\b|denied|not allowed", r"\bcomplete the\b|\bsolve\b|\bclick (the )?(box|button)\b|\bwait while\b|\bredirect")]
THIN = 200
ARCHIVE = "https://archive.org"   # the tests replace this


def links_in(cell):
    """The web addresses in a cell. A comma can be part of one (.../wiki/Denison,_Texas); it ends one only before a space, the end or the next address."""
    return [u.rstrip(",") for u in re.findall(r"https?://(?:(?!,+https?://)[^\s;|])+", cell or "")]


def _looks_blocked(parsed):
    """A challenge page is short and says so. A long page mentioning captcha is just a page."""
    text, title = parsed["text"], parsed["title"]
    if len(text) >= 1500: return False
    if CHALLENGE.search(title + " " + text): return True
    if len(text) < 600 and GATE_TITLE.search(title): return True
    return len(text) < 800 and sum(1 for g in GATE_SOFT if g.search(text)) >= 3


def _says_missing(parsed):
    """A "page not found" page sent as if it were the page. It is short and its title says so; an article about 404 errors is long."""
    return len(parsed["text"]) < 2500 and bool(MISSING_TITLE.search(parsed["title"]))


def _pdf_text(body):
    """(the text or None, why not)."""
    exe = shutil.which("pdftotext")
    if not exe: return None, "a PDF, and pdftotext isn't installed"
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(body); f.flush()
        try: text = subprocess.run([exe, "-layout", f.name, "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
        except (OSError, subprocess.TimeoutExpired) as e: return None, f"a PDF that pdftotext couldn't read ({type(e).__name__})"
        try: boxes = pdfboxes.org_chart_pages(subprocess.run([exe, "-bbox", f.name, "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace"))
        except (OSError, subprocess.TimeoutExpired): boxes = {}
    text = pdf_pages(text, boxes).strip()
    return (text, "") if text else (None, "a PDF with no text in it (scanned?)")


def _pdf_parsed(url, body):
    """(a PDF in the shape parse_html gives a page, why not)."""
    text, why = _pdf_text(body)
    return (dict(title=url.rsplit("/", 1)[-1], text=text, links=[], date="", date_from="", people_ld=[]) if text else None), why


def raw_pdf(page):
    """True for a page saved with a PDF's code as its text, as archive copies were before _archive read PDFs. It has no words in it."""
    return bool(page) and (page.get("text") or "").lstrip("\ufeff\0 \t\r\n").startswith("%PDF")


def pdf_pages(text, boxes):
    """The layout reading, with each org-chart page swapped for its boxes (`pdfboxes`), and ligatures undone: "Ofﬁcer" isn't a role to a regex."""
    pages = text.split("\f")
    for i, t in boxes.items():
        if i < len(pages): pages[i] = t + "\n"
    return unicodedata.normalize("NFKC", "\f".join(pages))


def _ok(url, final, via, http, parsed, **more):
    if parsed.get("cut"): more.setdefault("note", "the page took too long to parse: only part of it was read")
    return dict(url=url, final_url=final, via=via, status="ok", http=http, title=parsed["title"], text=parsed["text"], date=parsed["date"], date_from=parsed["date_from"], published=parsed.get("published") or "", links=parsed["links"], people_ld=parsed["people_ld"], **more)


def _wp_date(parsed, url):
    """A WordPress page dated only by its last edit gets the published date from its own REST record, the <link rel="alternate" type="application/json"> it prints: uConnect's episode page says og:updated_time 2026-05-05, its record "date" 2026-02-03."""
    u = parsed.get("wp_json") or ""
    if parsed.get("date_from") != "modified" or not u or domain_of(u) != domain_of(url): return parsed
    r = net.get(u)
    if r.error or r.status != 200: return parsed
    try: rec = json.loads(r.body)
    except ValueError: return parsed
    d = parse_date(str(rec.get("date") or "")) if isinstance(rec, dict) else ""
    return dict(parsed, date=d, date_from="rest") if d else parsed   # its own source: the episode HTML has no such date, so "its page's metadata" was wrong


def _direct(url):
    """(page or None, why not)."""
    r = net.get(url)
    if r.error: return None, r.error
    if r.status != 200: return None, f"HTTP {r.status}"
    if r.ctype == "application/pdf" or net.is_pdf(r.body):
        parsed, why = _pdf_parsed(url, r.body)
        return (_ok(url, r.url, "direct", 200, parsed), "") if parsed else (None, why)
    if r.ctype and not (r.ctype.startswith("text/") or "html" in r.ctype or "xml" in r.ctype or "json" in r.ctype): return None, f"not a page ({r.ctype})"
    parsed = parse_html(r.text, r.url)
    if _looks_blocked(parsed): return None, "challenge page"
    if _says_missing(parsed): return None, MISSING
    if len(parsed["text"]) < THIN: return None, "almost no text (a JavaScript page?)"
    return _ok(url, r.url, "direct", 200, _wp_date(parsed, r.url)), ""


def is_redirector(url): return (urllib.parse.urlsplit(url or "").hostname or "").lower() in REDIRECTORS


ARROW_PART = re.compile(r"^https?://www\.arrow\.com/(?:[^/?#]+/)?products/([^/?#]+)/[^/?#]+/?(?:[?#]|$)", re.I)   # seen to answer a browser with its menus and "We don't have prices now", and no part


def _browser(url):
    html, err = net.chrome_dump(url, budget_ms=12000, timeout=80) if is_redirector(url) else net.chrome_dump(url, plain_after=25)   # Google's hop to the article and the article itself: 7 s came back empty for a career head's link, 12 s read it
    if err: return None, err
    parsed = parse_html(html, url)
    if _looks_blocked(parsed): return None, "challenge page in a browser"
    if _says_missing(parsed): return None, MISSING
    if len(parsed["text"]) < THIN: return None, "almost no text in a browser"
    squash = lambda t: re.sub(r"[^a-z0-9]", "", urllib.parse.unquote(t or "").lower())
    if (m := ARROW_PART.match(url)) and squash(m[1]) not in squash(f"{parsed['title']} {parsed['text']}"): return None, "the shop's empty page in a browser, without the part"
    # The browser route can't see a status or a redirect, so a page's own word for where it lives is the best there is. http stays 0: nobody saw one. Only within the site asked for: a page can't talk its way onto someone's official domain.
    m = re.search(r"""<link[^>]+rel=["']canonical["'][^>]+href=["'](https?://[^"']+)|<meta[^>]+property=["']og:url["'][^>]+content=["'](https?://[^"']+)""", html[:200000], re.I)
    said = (m.group(1) or m.group(2)) if m else url
    if is_redirector(url) and not is_redirector(said) and domain_of(said) != domain_of(url):
        # A news.google.com link only sends the browser on to the publisher's article, and the article names its own address. That address is read again directly, so the page saved is the publisher's server's word for it and not the page's alone: a career head's quote was kept under an unresolved Google link while the page read was Vegas Inc's.
        try:
            net.check_url(said, resolve=False)
            page, why = _direct(said)
        except net.Refused: page = None
        if page: return dict(page, url=url), ""
    return _ok(url, said if domain_of(said) == domain_of(url) else url, "browser", 0, _wp_date(parsed, url)), ""


def archive_lookup(url):
    """(snapshot URL, YYYY-MM-DD) of the newest copy that loaded, or (None, why)."""
    r = net.get(ARCHIVE + "/wayback/available?url=" + urllib.parse.quote(url, safe=""))
    if r.error or r.status != 200: return None, r.error or f"HTTP {r.status}"
    try: snap = json.loads(r.body)["archived_snapshots"]["closest"]
    except (ValueError, KeyError, TypeError): return None, "no copy"
    if not snap.get("available") or str(snap.get("status")) != "200": return None, "no copy"
    ts = snap["timestamp"]
    return re.sub(r"^http:", "https:", snap["url"]), f"{ts[:4]}-{ts[4:6]}-{ts[6:8]}"


def _archive(url):
    snap, when = archive_lookup(url)
    if not snap: return None, when
    raw = re.sub(r"(/web/\d+)/", r"\1id_/", snap, count=1)   # the page as saved, without the archive's toolbar
    r = net.get(raw)
    if r.error or r.status != 200: return None, r.error or f"HTTP {r.status}"
    parsed, why = _copy_parsed(r, url)
    return (_ok(url, snap, "archive", 200, parsed, snapshot=when), "") if parsed else (None, why)


def _copy_parsed(r, url):
    """(what the archive's reply holds, why not): a PDF through the PDF reader, anything else as a web page."""
    if r.ctype == "application/pdf" or net.is_pdf(r.body): return _pdf_parsed(url, r.body)
    parsed = parse_html(r.text, url)
    if len(parsed["text"]) < THIN or _looks_blocked(parsed): return None, "the copy has no text"
    return parsed, ""


def archive_before(url, day):
    """(text, YYYY-MM-DD) of the Wayback copy of url saved nearest before `day` (an ISO date), or (None, why): the copy a page's last edit is compared with (a career head's Boise State guide, edited 2026-06-01, against its copy of 2026-01-12)."""
    try: before = (dt.date.fromisoformat(str(day)[:10]) - dt.timedelta(days=1)).strftime("%Y%m%d")
    except ValueError: return None, "no day"
    r = net.get(ARCHIVE + "/wayback/available?url=" + urllib.parse.quote(url, safe="") + "&timestamp=" + before)
    if r.error or r.status != 200: return None, r.error or f"HTTP {r.status}"
    try: snap = json.loads(r.body)["archived_snapshots"]["closest"]
    except (ValueError, KeyError, TypeError): return None, "no copy"
    if not snap.get("available") or str(snap.get("status")) != "200": return None, "no copy"
    ts = str(snap["timestamp"])
    when = f"{ts[:4]}-{ts[4:6]}-{ts[6:8]}"
    if when >= str(day)[:10]: return None, f"no copy before {str(day)[:10]} (nearest {when})"   # the API gives the nearest copy either side
    raw = re.sub(r"(/web/\d+)/", r"\1id_/", re.sub(r"^http:", "https:", snap["url"]), count=1)
    g = net.get(raw)
    if g.error or g.status != 200: return None, g.error or f"HTTP {g.status}"
    parsed, why = _copy_parsed(g, url)
    return (parsed["text"], when) if parsed else (None, why)


NEEDS_BROWSER = ("news.google.com",)
REDIRECTORS = ("news.google.com",)   # hosts whose links lead to another site's article: the page is saved under the publisher's address too
GNEWS_DECODE = "https://news.google.com/_/DotsSplashUi/data/batchexecute"


def gnews_target(url):
    """(the publisher's address a news.google.com article link leads to, why not). Two plain requests to Google News, about 2-3 s: its article page carries a signature and a time stamp, and its own decoding call (the one its page makes in a browser) answers the address for them. In one run the browser took 43 s a link to follow the same hop, 7,562 of the run's 9,061 browser-plus-blocked seconds."""
    u = urllib.parse.urlsplit(url)
    if (u.hostname or "").lower() != "news.google.com": return "", "not a Google News link"
    aid = u.path.rstrip("/").rsplit("/", 1)[-1]
    if not re.fullmatch(r"[\w-]{20,}", aid): return "", "no article id"
    r = net.get("https://news.google.com/rss/articles/" + aid)
    if r.error or r.status != 200: return "", r.error or f"article page HTTP {r.status}"
    sg, ts = re.search(r'data-n-a-sg="([^"]+)"', r.text), re.search(r'data-n-a-ts="(\d+)"', r.text)
    if not (sg and ts): return "", "no signature on the article page"
    call = ["garturlreq", [["X", "X", ["X", "X"], None, None, 1, 1, "US:en", None, 1, None, None, None, None, None, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, None, 0, 0, None, 0], aid, int(ts.group(1)), sg.group(1)]
    body = urllib.parse.urlencode({"f.req": json.dumps([[["Fbv4je", json.dumps(call), None, "generic"]]])}).encode()
    r = net.get(GNEWS_DECODE, headers={"Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"}, data=body)
    if r.error or r.status != 200: return "", r.error or f"decoding call HTTP {r.status}"
    try: target = json.loads(json.loads(r.text.split("\n\n", 1)[-1])[0][2])[1]
    except (ValueError, TypeError, IndexError, KeyError): return "", "the decoding call gave no address"
    if not isinstance(target, str) or not re.match(r"https?://", target) or is_redirector(target): return "", "the decoding call gave no address"
    return target, ""


def _decoded(url):
    """A redirector link read as its publisher's page, found without a browser (gnews_target) and read directly, saved under the link and the publisher's address alike, as the browser route does when the article names its own address."""
    target, why = gnews_target(url)
    if not target: return None, why
    net.check_url(target, resolve=False)
    page, why = _direct(target)
    if not page: return None, f"{domain_of(target)}: {why}"
    return dict(page, url=url), ""


def resolve(url, case):
    """The publisher's address a redirector link (news.google.com) leads to, read now and saved under both addresses, or "" when it doesn't resolve. Unlike fetch(refresh=True), a read that fails leaves the saved copy as it was. For a stored row whose link was saved before the browser route followed it."""
    if not is_redirector(url): return ""
    try:
        net.check_url(url, resolve=False)
        page, _ = _decoded(url)
        if not page: page, _ = _browser(url)
    except net.Refused: return ""
    except Exception: return ""   # one bad page never ends a long run
    if not page or is_redirector(page.get("final_url")): return ""
    page = case.save_page(dict(page, note=""))
    case.save_page(dict(page, url=page["final_url"]))
    return page["final_url"]



ROSTER_PATH = re.compile(r"""["'`](/(?:[\w.-]+/)*[\w.-]*(?:staff|people|directory|personnel)[\w.-]*(?:/[\w.-]+)*)["'`?]""", re.I)
ROSTER_NOT = re.compile(r"[\[\]{}:]|inactive|former|alumni|emerit|retire|admin|summary|section|categor|count|/new\b", re.I)
ROSTER_SCRIPTS = 20   # same-site scripts read for a roster path: Purdue CCO's page loads 15 and names /api/staff-management in its layout chunk, the eleventh
NAME_KEYS, TITLE_KEYS = ("name", "full_name", "fullname", "display_name", "displayname"), ("title", "job_title", "jobtitle", "position", "position_title")


def roster_pairs(data):
    """The (name, title) pairs of a JSON staff list: each object with a name and a title string, its active flag not false. A name may be split into first and last."""
    out = []
    def walk(x, depth=0):
        if depth > 6: return
        if isinstance(x, list):
            for y in x: walk(y, depth + 1)
            return
        if not isinstance(x, dict): return
        low = {str(k).lower(): v for k, v in x.items()}
        name = next((low[k] for k in NAME_KEYS if isinstance(low.get(k), str) and low[k].strip()), "")
        if not name and isinstance(low.get("first_name"), str) and isinstance(low.get("last_name"), str): name = f"{low['first_name']} {low['last_name']}"
        title = next((low[k] for k in TITLE_KEYS if isinstance(low.get(k), str) and low[k].strip()), "")
        if name and title:
            if not any(low.get(k) is False for k in ("is_active", "active", "isactive", "published")): out.append((" ".join(name.split()), " ".join(title.split())))
            return
        for v in x.values(): walk(v, depth + 1)
    walk(data)
    return out


def script_roster(url):
    """(JSON address, [(name, title)]) of the staff list a page draws by script, or ("", []). The page's own HTML and its same-site scripts are read for a same-site path with staff, people, directory or personnel in it; the paths are asked shortest first, up to three, and the first JSON with two pairs or more is the roster, with its next pages (up to five) when it says it has more. Purdue CCO's meet-the-staff page prints 1,644 characters and no one: its script reads /api/staff-management, whose JSON lists "Alex Doe", "Senior Director, Career Success"."""
    r = net.get(url)
    if r.error or r.status != 200 or not r.text: return "", []
    base, host = r.url or url, (urllib.parse.urlsplit(r.url or url).hostname or "").lower()
    def paths(text):
        return {m.group(1).rstrip("/") for m in ROSTER_PATH.finditer(text) if not ROSTER_NOT.search(m.group(1)) and ("/api/" in m.group(1).lower() or "json" in m.group(1).lower())}
    found = paths(r.text)
    srcs = [urllib.parse.urljoin(base, m.group(1)) for m in re.finditer(r"""<script[^>]+src=["']([^"']+)["']""", r.text, re.I)]
    for src in [u for u in srcs if (urllib.parse.urlsplit(u).hostname or "").lower() == host][:ROSTER_SCRIPTS]:
        if found: break
        sr = net.get(src)
        if not sr.error and sr.status == 200 and sr.text: found |= paths(sr.text)
    for path in sorted(found, key=lambda x: (len(x), x))[:3]:
        api = urllib.parse.urljoin(base, path)
        if (urllib.parse.urlsplit(api).hostname or "").lower() != host: continue
        jr = net.get(api)
        if jr.error or jr.status != 200: continue
        try: data = json.loads(jr.body)
        except ValueError: continue
        pairs = roster_pairs(data)
        if len(pairs) < 2: continue
        pg = data.get("pagination") if isinstance(data, dict) else None
        total = next((pg.get(k) for k in ("totalPages", "total_pages", "pages", "last_page") if isinstance(pg, dict) and isinstance(pg.get(k), int)), 1)
        for n in range(2, min(total, 5) + 1):
            nr = net.get(api + ("&" if "?" in api else "?") + f"page={n}")
            if nr.error or nr.status != 200: break
            try: pairs += roster_pairs(json.loads(nr.body))
            except ValueError: break
        return api, pairs
    return "", []

class _Forms(html.parser.HTMLParser):
    """The <form>s of a page: [(action, method, [(tag, type, name, value)])]."""
    def __init__(self):
        super().__init__(convert_charrefs=True); self.forms, self.cur = [], None
    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag == "form": self.cur = (a.get("action", ""), (a.get("method") or "get").lower(), []); self.forms.append(self.cur)
        elif self.cur and tag in ("input", "select", "textarea"): self.cur[2].append((tag, (a.get("type") or ("text" if tag == "input" else tag)).lower(), a.get("name", ""), a.get("value", "")))
    def handle_endtag(self, tag):
        if tag == "form": self.cur = None


SITE_SEARCH_PATH = re.compile(r"/search(?:[/._-]|$)", re.I)   # a search page's own box asks the whole site
SITE_SEARCH_FORM_ID = re.compile(r"(?:google_cse\w*|search_(?:block_|api_page_)?form\w*|search_api\w*)$", re.I)   # Drupal's site-search form ids


def directory_form(url):
    """(action URL, the text field's name, [(hidden name, value)]) of the search form a staff directory keeps for itself, or None. The form asks by GET for the page's own address (not the site's /search), and has one text field; its hidden fields go with every query, its drop-downs are left at all. Madison College's directory prints no one until it is asked: `/about/directory?name_title=career` lists its Director, Career & Employment Services, and Houston CC's profile listing wants `?keywords=workforce&showall=1`."""
    r = net.get(url)
    if r.error or r.status != 200 or not r.text: return None
    base = r.url or url
    here = urllib.parse.urlsplit(base)
    p = _Forms()
    try: p.feed(r.text)
    except Exception: return None
    for action, method, fields in p.forms:
        act = urllib.parse.urljoin(base, action or base)
        a = urllib.parse.urlsplit(act)
        if method != "get" or (a.hostname or "").lower() != (here.hostname or "").lower() or a.path.rstrip("/") != here.path.rstrip("/"): continue
        if SITE_SEARCH_PATH.search(a.path) or any(n.lower() in ("cx", "cof") or (n == "form_id" and SITE_SEARCH_FORM_ID.match(v)) for t, ty, n, v in fields): continue   # a site-search box, not a directory: Germanna's /faculty-staff keeps a Google custom search box (hidden cx, google_cse_search_box_form) that asks for the page's own address, and one run's reload asked it for 'career' and 'workforce'
        text = [n for t, ty, n, v in fields if t in ("input", "textarea") and ty in ("text", "search", "textarea") and n]
        if len(text) != 1: continue
        hidden = [(n, v) for t, ty, n, v in fields if t == "input" and ty == "hidden" and n]
        return urllib.parse.urlunsplit((a.scheme, a.netloc, a.path, "", "")), text[0], hidden
    return None


def form_query(form, word):
    """The address a directory form asks for one word."""
    action, field, hidden = form
    return action + "?" + urllib.parse.urlencode([(field, word)] + list(hidden))


LAST = threading.local()   # LAST.route: how this thread's last fetch ended: saved (from the case), direct, decoded (a news.google link read at its publisher without a browser), browser, archive, blocked or refused. A hunt splits its page-read seconds by it


def _step():
    """The function that asked for this read, past fetch and a hunt's read_page: the step a read's seconds are counted under."""
    f = sys._getframe(2)
    while f and (f.f_code.co_name in ("read_page", "fetch") or f.f_code.co_filename == __file__): f = f.f_back
    return getattr(f.f_code, "co_qualname", f.f_code.co_name).replace(".<locals>", "") if f else "?"


def _count_read(case, url, secs, waited=0.0):
    """Add one read's seconds and count to case.reads[(step, host, route)], when the case keeps a tally (a hunt sets one: where the run's log said what each route cost but not which host or which step)."""
    reads = getattr(case, "reads", None)
    if reads is None: return
    host = (urllib.parse.urlsplit(url).hostname or "").lower().removeprefix("www.")
    key = (_step(), host, getattr(LAST, "route", None) or "other")
    with READS_LOCK:
        t = reads.setdefault(key, [0.0, 0, 0.0]); t[0] = round(t[0] + secs, 2); t[1] += 1
        if len(t) < 3: t.append(0.0)
        t[2] = round(t[2] + waited, 2)   # of those seconds, the time spent waiting on net's per-host gap


READS_LOCK = threading.Lock()


PARTS_PAGE = re.compile(r"^https?://(?:www\.)?(?:digikey\.(?:ca|com)/(?:[^?#]*/)?products/(?:detail/|result\b)|phoenixcontact\.com/[^/?#]+/[^/?#]+/(?:[^/?#]*-)?\d{7}(?:/pdf)?/?(?:[?#]|$))", re.I)
PARTS_TOOL = pathlib.Path(__file__).resolve().parents[2] / "shop/digikey.py"


def parts_page(url):
    """A Digi-Key product page, or a Phoenix Contact one by its order number, as Digi-Key's product search tells it, through the key saved for the shop module; None when that can't answer. LAST.parts_limit then says so if the day's calls are used up, else it is "".
    Both sites' pages turn robots away; the search is there for programs. Never saved to a case: its terms bar keeping the data."""
    LAST.parts_limit = ""
    return _parts_tool("--page", url, "read this page") if PARTS_PAGE.match(url or "") else None


OTHER_SHOP = re.compile(r"^https?://(?:www\.jameco\.com/z/|www\.arrow\.com/(?:[^/?#]+/)?products/|(?!community\.)(?:[a-z0-9-]+\.)?(?:element14|farnell|newark)\.com/[^?#]*/dp/)[^\s?#]", re.I)   # part pages with the maker's number in the address, at shops that turn programs away


def same_part(url, note=""):
    """Digi-Key's page for the part another shop's address names, for a page every route here was refused; None when its search isn't sure it is the same part. The note says whose page it is. Not for a page that doesn't exist, and never saved to a case, like parts_page."""
    if not OTHER_SHOP.match(url or "") or re.search(r"HTTP 4(?:04|10)\b", note or ""): return None   # LAST.parts_limit stays as parts_page left it
    return _parts_tool("--same", url, "look up the part this page is for")


def _parts_tool(how, url, can):
    if not PARTS_TOOL.exists(): return None
    try:
        net.check_url(url, resolve=False)
        d = json.loads(subprocess.run([sys.executable, str(PARTS_TOOL), how, url], capture_output=True, text=True, timeout=50).stdout)
    except (net.Refused, OSError, ValueError, subprocess.TimeoutExpired): return None   # fetch says why an address is refused
    if isinstance(d, dict) and d.get("limit"): LAST.parts_limit = f"Digi-Key's product search, which can {can}, is used up" + (f" until {d['until']}" if d.get("until") else "")
    if not isinstance(d, dict) or d.get("status") != "pass" or not d.get("text"): return None
    note = "; ".join(filter(None, [d.get("note"), "from Digi-Key's product search, prices in the currency named: name Digi-Key beside them and don't keep them in a file"]))
    return dict(url=url, final_url=d.get("url") or url, via="Digi-Key's product search", status="ok", http=0, title=d.get("title") or "", text=d["text"], date="", links=[], people_ld=[], note=note, fetched_at=now())


SHOP_TOOL = PARTS_TOOL.with_name("module.json")   # there when the shop module is
SHOP_PAGE = re.compile(r"^https?://(?:www\.)?(?:homedepot\.ca/(?:[a-z]{2}/)?product|sephora\.com/ca/[a-z]{2}/product)/[^\s?#]", re.I)   # shops whose refused pages `shop item` was seen to read; add one only after trying it


def shop_hint(url, note=""):
    """The command that reads this product page when every route here was refused, or "". A page that doesn't exist gets none."""
    if not SHOP_PAGE.match(url or "") or re.search(r"HTTP 4(?:04|10)\b", note or "") or not SHOP_TOOL.exists(): return ""
    return f"shop item {shlex.quote(url)}"


SHOP_LIST = SHOP_TOOL.parents[1] / "web/shops.json"   # the one list of shops, kept by the web module; no list, no line


def shop_closed(url, note=""):
    """What the shop list says about a shop it has as closed, with the way round it, or "". For a refused page, so the agent doesn't ask that shop for four more."""
    if re.search(r"HTTP 4(?:04|10)\b", note or ""): return ""
    u = urllib.parse.urlsplit(url or ""); host = (u.hostname or "").lower()
    try: rows = json.loads(SHOP_LIST.read_text())["shops"]
    except (OSError, ValueError, KeyError): return ""
    for r in rows:
        if r.get("state") != "closed": continue
        for site in [r["site"], *r.get("also", [])]:
            name, _, path = site.partition("/")
            if host != name and not host.endswith("." + name) or path and not u.path.startswith("/" + path): continue
            keys = pathlib.Path(os.environ.get("HIVE_SECRETS_DIR") or pathlib.Path.home() / ".config/hive/secrets")   # only whether the files are there
            keyed = bool(r.get("key")) and all((keys / k).exists() for k in r["key"])
            how = r.get("with_key") if keyed else "what would open it: " + r["opens"] if r.get("opens") else r.get("why")
            return f"{r['name']} is on the shop list as closed (checked {r.get('checked', 'at no known date')}): {how or 'nothing is known to open it'}"
    return ""


def fetch(url, case=None, refresh=False, allow_archive=True, allow_browser=True):
    """The page dict, saved in the case. status is ok, blocked or refused; note says what each route answered. A case whose browser_fallback is False (a hunt's: see Hunt.BROWSER_FALLBACK) tries the browser only for a host that needs it to be read at all (a redirector like news.google.com), not after a plain read failed."""
    t0, w0 = time.monotonic(), getattr(net.WAITED, "secs", 0.0)
    try: return _fetch(url, case, refresh, allow_archive, allow_browser and (getattr(case, "browser_fallback", True) or _needs_browser(url)))
    finally: _count_read(case, url, time.monotonic() - t0, getattr(net.WAITED, "secs", 0.0) - w0)


def _dead_key(url): return (urllib.parse.urlsplit(url).hostname or "").lower().removeprefix("www.")


def _host_dead(case, url):
    """True when a plain read of this host timed out earlier in the run and no plain read of it has had any answer since, for a case that keeps the tally (a hunt sets case.dead_hosts: see Hunt.DEAD_HOSTS). Its next page goes straight to the archive and doesn't wait out the 25 s again: several runs each sent 11 or 12 such reads to hosts already silent (cehd, citweb, cmconnect), all timing out, and only one page of three runs would have been missed."""
    dead = getattr(case, "dead_hosts", None)
    if dead is None: return False
    with READS_LOCK: return dead.get(_dead_key(url)) == "silent"


def _host_answered(case, url, answered):
    """Note a plain read's outcome: any answer (a page, an HTTP error, a short page) marks the host alive for the rest of the run; a time-out marks it silent unless it has answered before."""
    dead = getattr(case, "dead_hosts", None)
    if dead is None: return
    k = _dead_key(url)
    with READS_LOCK:
        if answered: dead[k] = "alive"
        elif dead.get(k) != "alive": dead[k] = "silent"


def _needs_browser(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return host in NEEDS_BROWSER or is_redirector(url)


LCSC_PART = re.compile(r"^https?://(?:www\.|wmsc\.)?lcsc\.com/(?:[^?#]*[/_])?(C\d{2,})(\.pdf|\.html)?/?(?:[?#]|$)", re.I)
JLCPCB = "https://jlcpcb.com"   # the tests replace this


def _jlcpcb(url):
    """(page or None, why not): an LCSC part as JLCPCB's parts library shows it. The two shops share part numbers; LCSC turns programs away and JLCPCB's part page is open to them.
    A link to a datasheet gives the file that page offers for download, or the page itself when the file has no words in it."""
    part, kind = LCSC_PART.match(url).groups(); part = part.upper()
    at = f"{JLCPCB}/partdetail/{part}"
    page, why = _direct(at)
    if not page: return None, why
    if not re.search(rf"\b{part}\b", page["text"]): return None, f"no part {part} there"   # it answers 200 for a number it doesn't have
    page = dict(page, url=url, via="JLCPCB's page for the part")
    say = f"LCSC refused, so this is JLCPCB's {{}} for {part}, the same part number: {at}"
    if (kind or "").lower() != ".pdf": return dict(page, note=say.format("page") + ". Price and stock there are JLCPCB's, not LCSC's"), ""
    link = next((u for u, _ in page["links"] if urllib.parse.urlsplit(u).path.endswith(f"{part}.pdf") and domain_of(u) != "lcsc.com"), "")
    sheet, why = _direct(link) if link else (None, "it offers no datasheet")
    if not sheet: return dict(page, note=say.format("page") + f". The datasheet itself wasn't read: {why}"), ""
    return dict(sheet, url=url, final_url=at, title=f"{page['title']} (datasheet)", via="JLCPCB's copy of the datasheet", note=say.format("copy of the datasheet")), ""   # the file's own address runs out within the hour


def _fetch(url, case, refresh, allow_archive, allow_browser):
    notes, page = [], None
    LAST.route = "blocked"
    LAST.notes, LAST.trying = notes, ""   # for a command stopped part way
    try:
        net.check_url(url, resolve=False)   # a saved page too: the list may have changed since
        if case and not refresh:
            known = case.page(url)
            if known and known["status"] == "ok" and not raw_pdf(known):
                LAST.route = "saved"
                return known
        host = (urllib.parse.urlsplit(url).hostname or "").lower()
        routes = [("direct", _direct), ("browser", _browser), ("archive", _archive)]
        if LCSC_PART.match(url): routes.insert(1, ("jlcpcb", _jlcpcb))
        if host in NEEDS_BROWSER: routes = routes[1:2]
        at, target = url, ""
        if is_redirector(url):   # the publisher's address first; the browser follows the link itself only when Google's own decoding call fails
            try: target, why = gnews_target(url)
            except net.Refused: raise
            except Exception as e: target, why = "", f"{type(e).__name__}: {e}"
            if target:   # a publisher that refuses the plain read is tried in the archive (and the browser only for a case with browser_fallback), not by the browser on the Google link: that took 25 s a link in one run's third pass and gave no row
                net.check_url(target, resolve=False)
                at = target
                routes = [("decoded", _direct)] + ([("browser", _browser)] if allow_browser and getattr(case, "browser_fallback", True) else []) + [("archive", _archive)]
            else: notes.append(f"decoded: {why}")
        gone = False
        for name, route in routes:
            if name == "browser" and (gone or not allow_browser): continue
            if name == "jlcpcb" and gone: continue
            if name == "archive" and not allow_archive: continue
            if name in ("direct", "decoded") and _host_dead(case, at):
                notes.append(f"{name}: {domain_of(at)}: not tried, the host timed out earlier and has not answered since")
                continue
            LAST.trying = name
            try: page, why = route(at)
            except net.Refused: raise
            except Exception as e: page, why = None, f"{type(e).__name__}: {e}"  # one bad page never ends a long run
            if name in ("direct", "decoded"): _host_answered(case, at, page is not None or "timed out" not in why)
            if page:
                LAST.route = name
                if at != url: page = dict(page, url=url)   # saved under the link; the publisher's address is its final_url
                break
            notes.append(f"{name}: {domain_of(at)}: {why}" if at != url else f"{name}: {why}")
            gone = gone or why in GONE
    except net.Refused as e:
        LAST.route = "refused"
        return dict(url=url, status="refused", note=str(e), text="", title="", links=[], people_ld=[], via="", date="", fetched_at=now())
    if not page:
        page = dict(url=url, status="blocked", via="", text="", title="", links=[], people_ld=[], date="", fetched_at=now())
    page["note"] = "; ".join(filter(None, [*notes, page.get("note")]))
    if case and page["status"] == "ok" and is_redirector(url) and not is_redirector(page.get("final_url")): case.save_page(dict(page, url=page["final_url"]))   # a row keeps the publisher's address, and case.page finds the page under it
    if case and page["status"] == "ok" and at != url and page.get("final_url") != at: case.save_page(dict(page, url=at))   # an archive copy's final_url is the snapshot: the publisher's address finds it too
    return case.save_page(page) if case else page


ROBOTS_CACHE = {}


def robots_allows(url):
    """A crawl keeps to robots.txt. One page asked for by name doesn't need it: it's what a person opening a link does."""
    import urllib.robotparser
    u = urllib.parse.urlsplit(url)
    root = f"{u.scheme}://{u.netloc}"
    rp = ROBOTS_CACHE.get(root)
    if rp is None:
        rp = urllib.robotparser.RobotFileParser()
        try: r = net.get(root + "/robots.txt", timeout=15)
        except net.Refused: r = None
        if r is None or r.status in (401, 403): rp.disallow_all = True
        elif r.status != 200 or r.error: rp.allow_all = True
        else: rp.parse(r.text.splitlines())
        ROBOTS_CACHE[root] = rp
    return rp.can_fetch("*", url)
