"""Search sources. Each returns Hits. A source that fails says so and the others carry on: a thin result must never look like an empty world."""
import base64, concurrent.futures as cf, html as htmllib, json, os, re, time, urllib.parse, xml.etree.ElementTree as ET
from dataclasses import dataclass, asdict
from pathlib import Path
from . import net
from .extract import canonical, domain_of, fold, parse_date, parse_html, tidy

@dataclass
class Hit:
    url: str
    title: str = ""
    snippet: str = ""
    date: str = ""
    source: str = ""
    def dict(self): return asdict(self)

q_ = urllib.parse.quote_plus
BASES = {}   # the tests point a source at a fake server


def base(name, default): return BASES.get(name, default)


class SourceError(Exception): pass


def _get(url, **k):
    r = net.get(url, **k)
    if r.error: raise SourceError(r.error)
    if r.status != 200: raise SourceError(f"HTTP {r.status}")
    return r


def _strip(s): return tidy(parse_html(s or "")["text"]).replace("\n", " ")


def _rss(body, src, n):
    try: root = ET.fromstring(body)
    except ET.ParseError as e: raise SourceError(f"bad feed: {e}")
    out = []
    for it in root.iter("item"):
        src_el = it.find("source")
        title = (it.findtext("title") or "").strip()
        out.append(Hit(url=_feed_target((it.findtext("link") or "").strip()), title=title, snippet=_strip(it.findtext("description")) + (f" [{src_el.text}]" if src_el is not None and src_el.text else ""), date=parse_date(it.findtext("pubDate") or "") or _rfc822(it.findtext("pubDate")), source=src))
    return out[:n]


def _feed_target(u):
    """Bing's news feed links to its own click counter, bing.com/news/apiclick.aspx?url=<the page>. Kept wrapped, every hit sits on bing.com: a site: filter drops it and two engines' copies of one page never meet."""
    if "bing.com/news/apiclick" not in u: return u
    t = urllib.parse.parse_qs(urllib.parse.urlsplit(u).query).get("url", [""])[0]
    return t if t.startswith("http") else u


def _rfc822(s):
    import email.utils
    try: return email.utils.parsedate_to_datetime(s).date().isoformat() if s else ""
    except (TypeError, ValueError): return ""


def _feed_or_fail(hits):
    """An empty feed can mean nothing matched or that the engine is limiting us, and it doesn't say which. Calling it a failure keeps it out of the cache and in the report."""
    if not hits: raise SourceError("empty feed: nothing matched, or the engine is limiting us")
    return hits


def bing(q, n): return _feed_or_fail(_rss(_get(base("bing", "https://www.bing.com") + f"/search?q={q_(q)}&format=rss&count={min(n, 50)}").body, "bing", n))
def bing_news(q, n): return _feed_or_fail(_rss(_get(base("bing", "https://www.bing.com") + f"/news/search?q={q_(q)}&format=rss&count={min(n, 50)}").body, "bing_news", n))
def google_news(q, n): return _rss(_get(base("google_news", "https://news.google.com") + f"/rss/search?q={q_(q)}&hl=en-US&gl=US&ceid=US:en").body, "google_news", n)


def _parse_ddg(html, n):
    """lite.duckduckgo.com: a table with a result-link row per answer and its result-snippet row under it. A snippet belongs to the link it follows: an ad has two links and one snippet, and an answer may have none, so counting the two lists apart gave every answer below an ad its neighbour's words."""
    links = list(re.finditer(r"""<a[^>]*href=["']([^"']+)["'][^>]*class=['"]result-link['"][^>]*>(.*?)</a>|<a[^>]*class=['"]result-link['"][^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>""", html, re.S))
    out = []
    for m, after in zip(links, [*links[1:], None]):
        u, t = (m[1], m[2]) if m[1] else (m[3], m[4])
        u = htmllib.unescape(u)
        if "uddg=" in u: u = urllib.parse.parse_qs(urllib.parse.urlsplit(u).query).get("uddg", [u])[0]
        elif re.match(r"(?:https?:)?//duckduckgo\.com/", u): continue   # an answer's link goes through /l/?uddg=; a bare one to ddg itself is an ad or its "more info"
        if u.startswith("//"): u = "https:" + u
        if "duckduckgo.com/y.js" in u: continue   # an ad
        sn = re.search(r"""class=['"]result-snippet['"][^>]*>(.*?)</td>""", html[m.end():after.start() if after else len(html)], re.S)
        out.append(Hit(url=u, title=_strip(t), snippet=_strip(sn.group(1)) if sn else "", source="ddg"))
    return out[:n]


def _browser_page(url):
    html, err = net.chrome_dump(url, budget_ms=4000)
    if err: raise SourceError(err)
    return html


def ddg(q, n):
    """ddg on whichever front end's gate frees sooner, lite or html, and the other one if that one refuses. In one run every plain ddg search (588) went to lite.duckduckgo.com, which set the hunt's pace (2931 s of gate wait over 965 requests) while html.duckduckgo.com waited 107 s over 363; lite refuses more at a shorter gap, so the load is spread instead. A test server set for lite alone (BASES["ddg"] without BASES["ddg_html"]) keeps every ask on it."""
    if "ddg" in BASES and "ddg_html" not in BASES: return ddg_lite(q, n)
    lite = urllib.parse.urlsplit(base("ddg", "https://lite.duckduckgo.com")).hostname
    html = urllib.parse.urlsplit(base("ddg_html", "https://html.duckduckgo.com")).hostname
    order = (ddg_html, ddg_lite) if net.gate_free_at(html) < net.gate_free_at(lite) else (ddg_lite, ddg_html)
    _ddg_cooling()
    try: return order[0](q, n)
    except SourceError as first:
        try: return order[1](q, n)
        except SourceError: _ddg_refused(); raise first


DDG_TIME = {}   # Where ddg_twice's seconds go, part -> [seconds, calls]: "cool-off sleep", then the slower front end's "gate", "plain request", "browser" (lite's fallback after an empty plain answer) and "other" (parse, threads), "one front end" (TWICE_QUEUE asked one only) and "all" (the whole call). In one run a site search took 8.5 s and the ddg gates and cool-offs explained under half of it
_DDG_PARTS, _DDG_LOCK = __import__("threading").local(), __import__("threading").Lock()
def _ddg_part(name, secs):
    d = getattr(_DDG_PARTS, "d", None)
    if d is not None: d[name] = d.get(name, 0.0) + secs
def _ddg_tally(name, secs):
    with _DDG_LOCK: w = DDG_TIME.setdefault(name, [0.0, 0]); w[0] += secs; w[1] += 1
def _ddg_get(url):
    """net.get, its seconds split into the host gate and the request (see DDG_TIME)."""
    t, g = time.monotonic(), getattr(net.WAITED, "secs", 0.0)
    try: return net.get(url)
    finally:
        gate = getattr(net.WAITED, "secs", 0.0) - g
        _ddg_part("gate", gate); _ddg_part("plain request", time.monotonic() - t - gate)

DDG_COOL = 60.0
_ddg_cool = {}   # (lite base, html base) -> time.monotonic() until which ddg isn't asked
def _ddg_key(): return (base("ddg", "https://lite.duckduckgo.com"), base("ddg_html", "https://html.duckduckgo.com"))
def _ddg_cooling():
    """Once both front ends refuse, ddg is left alone for DDG_COOL seconds, and its asks fail at once. In several runs ddg refused every search in one unbroken block from about minute 20 to the run's end (29, 46 and 51 searches), and run A, started 3 min after run B, was refused for its first 2 min (62): each refused lite ask still cost a browser load and a grace wait, while Bing and Google News answered."""
    left = _ddg_cool.get(_ddg_key(), 0) - time.monotonic()
    if left > 0: raise SourceError(f"ddg left alone {left:.0f} s more: both front ends refused (probably blocked)")
DDG_COOL_FIRST, DDG_COOL_AGAIN = 15.0, 60.0   # The first cool-off is DDG_COOL_FIRST seconds, doubled up to DDG_COOL when ddg refuses again within DDG_COOL_AGAIN seconds of one ending. In one run ddg refused 4 times in 23 min, each a lone 202 that it answered right after its 60 s, and those cool-offs held site searches asleep 1114 of their 2236 s; a real block refuses again at once and so still reaches 60 s within three asks
def _ddg_refused():
    k, now = _ddg_key(), time.monotonic()
    with _DDG_LOCK:
        end, last = _ddg_cool.get(k, 0), _ddg_cool.get((k, "len"), 0)
        if now < end: return   # already left alone: the other asks that were out when it began
        secs = min(DDG_COOL, 2 * last) if last and now - end < DDG_COOL_AGAIN else min(DDG_COOL, DDG_COOL_FIRST)
        _ddg_cool[k], _ddg_cool[(k, "len")] = now + secs, secs
def ddg_cool_left():
    """Seconds left of ddg's cool-off (0 when ddg may be asked): a hunt defers a site search rather than hold a worker through it (see work.Hunt.DEFER_COOLED)."""
    return max(0.0, _ddg_cool.get(_ddg_key(), 0) - time.monotonic())
def _ddg_wait_out():
    """A site search waits out ddg's cool-off and then asks, instead of failing at once. ddg is the only engine a site search asks (work.SITE_SOURCES: bing's feed ignores site:), so in run A the cool-off left 288 site searches with no answer from any source, and the hunt stopped on 290 unanswered; in run B each block of refusals ended when its cool-off did."""
    left = _ddg_cool.get(_ddg_key(), 0) - time.monotonic()
    if left > 0: time.sleep(left)
    return max(0.0, left)


def ddg_lite(q, n):
    """The plain request is quick, but this engine often answers it with a 202 and no results. The browser usually still gets them."""
    url = base("ddg", "https://lite.duckduckgo.com") + f"/lite/?q={q_(q)}"
    r = _ddg_get(url)
    hits = _parse_ddg(r.text, n) if r.status == 200 and not r.error else []
    if hits: return hits
    if r.error and not r.status: raise SourceError(f"ddg can't be reached ({r.error}): down, or it refuses this machine's connections")   # no answer at all, so a browser can't get one either: in one run no connection to ddg opened, and 39 site searches spent 4266 s in the browser (109 s each)
    t = time.monotonic()
    try: page = _browser_page(url)
    finally: _ddg_part("browser", time.monotonic() - t)
    hits = _parse_ddg(page, n)
    # A real empty answer says so. Anything else is a block page or a challenge, and that isn't "no results".
    if not hits and not re.search(r"no\s+(?:more\s+)?results", page, re.I): raise SourceError(f"no results page (plain request gave HTTP {r.status}): probably blocked")
    return hits

def _parse_ddg_html(html, n):
    """html.duckduckgo.com: one div.result block per answer, the link in a.result__a (wrapped in a //duckduckgo.com/l/?uddg= redirect), the snippet in a.result__snippet."""
    out = []
    for block in re.split(r"""<div[^>]*class=["'][^"']*?\bresult\b""", html)[1:]:
        if re.match(r"""[^"']*result--ad""", block): continue   # an ad block
        m = re.search(r"""<a[^>]*class=["']result__a["'][^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>|<a[^>]*href=["']([^"']+)["'][^>]*class=["']result__a["'][^>]*>(.*?)</a>""", block, re.S)
        if not m: continue
        u, t = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
        u = htmllib.unescape(u)
        if "uddg=" in u: u = urllib.parse.parse_qs(urllib.parse.urlsplit(u).query).get("uddg", [u])[0]
        if u.startswith("//"): u = "https:" + u
        if "duckduckgo.com/y.js" in u: continue   # an ad
        sn = re.search(r"""class=["']result__snippet["'][^>]*>(.*?)</a>""", block, re.S)
        out.append(Hit(url=u, title=_strip(t), snippet=_strip(sn.group(1)) if sn else "", source="ddg"))
    return out[:n]


def ddg_html(q, n):
    """The same engine's html front end, on its own host, so the per-host gap in net queues its asks apart from lite's."""
    url = base("ddg_html", "https://html.duckduckgo.com") + f"/html/?q={q_(q)}"
    r = _ddg_get(url)
    hits = _parse_ddg_html(r.text, n) if r.status == 200 and not r.error else []
    if hits: return hits
    if r.status == 200 and not r.error and re.search(r"no\s+(?:more\s+)?results", r.text, re.I): return []
    raise SourceError(f"no results page (HTTP {r.status}{': ' + r.error if r.error else ''}): probably blocked")


TWICE_QUEUE = 3.0   # When both ddg front ends' gates are this many seconds out, a site search asks the sooner one only (the other if it refuses); None asks both always. In several runs the two ddg hosts' gates held requests 2242 and 1998 s (about 1.4 s a request), against at most 21 and 48 site searches that slept out a cool-off: the doubled asks queue behind each other, and the load is what ddg refuses
def ddg_twice(q, n):
    """ddg asked twice (lite and html front ends), the answers interleaved without repeats, as one ddg list (so merge doesn't count it as two engines agreeing). ddg answers the same query with different pages from call to call: 57% of the URLs repeated across two runs on `site:` queries, against 97% for bing, and one run lost 5 verified leads to pages only an earlier ddg answer had held. A hunt's site searches use it; one answer stands if the other call fails."""
    parts = []   # each ask's DDG_TIME parts, from its own thread
    def one(ask):
        _DDG_PARTS.d = d = {}; t = time.monotonic()
        try: return ask(q, n), None
        except SourceError as e: return None, e
        finally: d["_secs"] = time.monotonic() - t; parts.append(d); _DDG_PARTS.d = None
    t0 = time.monotonic()
    try: return _ddg_twice(q, n, one, parts)
    finally:
        tot = time.monotonic() - t0; _ddg_tally("all", tot)
        slept = parts.pop(0) if parts and "slept" in parts[0] else {}
        if slept: _ddg_tally("cool-off sleep", slept["slept"])
        if len(parts) == 2 and parts[0].get("_seq"): parts = [{k: parts[0].get(k, 0.0) + parts[1].get(k, 0.0) for k in set(parts[0]) | set(parts[1])}]   # asked one after the other: both count
        if parts:
            slow = max(parts, key=lambda d: d["_secs"])
            for k, v in slow.items():
                if not k.startswith("_"): _ddg_tally(k, v)
            _ddg_tally("other", max(0.0, slow["_secs"] - sum(v for k, v in slow.items() if not k.startswith("_"))))
def _ddg_twice(q, n, one, parts):
    # Side by side, and on two hosts: one after the other, one run's site searches waited 338 worker-seconds against 148; both on lite, the per-host gap queued every ddg ask behind the doubled load (3.6 s engine wait a search).
    slept = _ddg_wait_out()
    if slept: parts.append({"slept": slept})
    asks = (ddg_lite, ddg_html)
    if TWICE_QUEUE is not None:   # both front ends' queues long: ask the sooner one only (see TWICE_QUEUE)
        free = {ask: net.gate_free_at(urllib.parse.urlsplit(base(k, d)).hostname) for ask, k, d in ((ddg_lite, "ddg", "https://lite.duckduckgo.com"), (ddg_html, "ddg_html", "https://html.duckduckgo.com"))}
        if min(free.values()) - time.monotonic() >= TWICE_QUEUE:
            asks = tuple(sorted(asks, key=free.get))
            _ddg_tally("one front end", 0.0)
            first = one(asks[0])
            got = [first] if first[0] is not None else [first, one(asks[1])]
            if len(got) == 2: parts[-2]["_seq"] = True
            asks = ()
    if asks:
        with cf.ThreadPoolExecutor(max_workers=2) as ex: got = list(ex.map(one, asks))
    answers = [a for a, _ in got if a is not None]
    if not answers: _ddg_refused(); raise next(e for _, e in got if e)
    out, seen = [], set()
    for i in range(max(len(a) for a in answers)):
        for a in answers:
            if i >= len(a): continue
            try: k = canonical(a[i].url)
            except ValueError: continue
            if k not in seen: seen.add(k); out.append(a[i])
    return out[:2 * n]


def ddg_deep(q, n):
    """ddg twice (see ddg_twice) and then lite's next result pages, up to n hits, as one ddg list. Discovery asks it: the same two discovery queries named 21 to 31 organisations a run over several runs, from a union of 41, because each engine gave its first 10 to 19 hits and those changed from run to run; bing's feed and lite's plain GET give no second page, but lite's next-page form does, with the page's vqd token (15 more hits a page, 2026-11-26). A later page that fails leaves the first page's answer standing."""
    if _ddg_cool.get(_ddg_key(), 0) > time.monotonic(): return bing_pages(q, n)   # in ddg's cool-off discovery asks bing at once rather than wait
    try: out = list(ddg_twice(q, 10))
    except SourceError: return bing_pages(q, n)   # Run A: ddg answered all 4 discovery searches with a 403, and discovery named 32 colleges against run B's 60, losing workforce head A and workforce head B
    seen = set()
    for h in out:
        try: seen.add(canonical(h.url))
        except ValueError: pass
    root = base("ddg", "https://lite.duckduckgo.com") + "/lite/"
    try: r = net.get(root + f"?q={q_(q)}")
    except Exception: return out[:n]
    html, s = (r.text if r.status == 200 and not r.error else ""), 0
    for _ in range(3):
        vqd = re.search(r"""name=["']vqd["']\s+value=["']([^"']+)["']""", html)
        nxt = [int(x) for x in re.findall(r"""name=["']s["']\s+value=["'](\d+)["']""", html) if int(x) > s]
        if len(out) >= n or not vqd or not nxt: break
        s = min(nxt)
        try: r = net.get(root + "?" + urllib.parse.urlencode({"q": q, "s": s, "dc": s + 1, "v": "l", "o": "json", "api": "d.js", "vqd": vqd.group(1), "kl": "wt-wt"}))
        except Exception: break
        html = r.text if r.status == 200 and not r.error else ""
        got = _parse_ddg(html, 50)
        if not got: break
        for h in got:
            try: k = canonical(h.url)
            except ValueError: continue
            if k not in seen: seen.add(k); out.append(h)
    return out[:n]

def _bing_target(u):
    """Bing wraps results in a click link holding the real address in u=a1<base64>."""
    u = htmllib.unescape(u)
    if "bing.com/ck/a" not in u: return u
    enc = urllib.parse.parse_qs(urllib.parse.urlsplit(u).query).get("u", [""])[0]
    if not enc.startswith("a1"): return ""
    try: return base64.urlsafe_b64decode(enc[2:] + "=" * (-len(enc[2:]) % 4)).decode("utf-8", "replace")
    except ValueError: return ""


def _parse_bing(html, n):
    out = []
    for block in re.split(r"""<li[^>]*class=["'][^"']*\bb_algo\b""", html)[1:]:
        m = re.search(r"""<h[1-3][^>]*>.*?<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>""", block, re.S)
        if not m: continue
        u = _bing_target(m.group(1))
        sn = re.search(r"""<p[^>]*>(.*?)</p>""", block, re.S)
        if u.startswith("http"): out.append(Hit(url=u, title=_strip(m.group(2)), snippet=_strip(sn.group(1)) if sn else "", source="bing_web"))
    return out[:n]


def bing_pages(q, n):
    """Bing's result pages one after another (first=1, 11, 21, ...), up to n hits without repeats: what ddg_deep asks when ddg refuses it, so discovery still reads about 40 hits a query."""
    out, seen = [], set()
    for first in range(1, 10 * (n // 10 + 2), 10):
        if len(out) >= n: break
        form = "" if first == 1 else "&FORM=PERE" + (str(first // 10 - 1) if first > 11 else "")   # without the pager's own FORM (PERE, PERE1, PERE2, ...) bing answers a cold browser's first=11 with page 1 again
        try: got = _parse_bing(_browser_page(base("bing", "https://www.bing.com") + f"/search?q={q_(q)}" + (f"&first={first}{form}" if first > 1 else "")), 50)
        except SourceError:
            if out: break
            raise
        new = 0
        for h in got:
            try: k = canonical(h.url)
            except ValueError: continue
            if k not in seen: seen.add(k); out.append(h); new += 1
        if not new: break
    return out[:n]


def bing_web(q, n):
    """Bing's real result page, read in a browser. It reads real pages where the feed is thin, but it can ignore quotes and site:, so merge() holds its results to the query."""
    return _parse_bing(_browser_page(base("bing", "https://www.bing.com") + f"/search?q={q_(q)}&count={min(n, 30)}"), n)


def wikipedia(q, n):
    d = _get(base("wikipedia", "https://en.wikipedia.org") + f"/w/api.php?action=query&list=search&format=json&srlimit={min(n, 50)}&srsearch={q_(q)}").body
    return [Hit(url="https://en.wikipedia.org/wiki/" + urllib.parse.quote(x["title"].replace(" ", "_")), title=x["title"], snippet=_strip(x.get("snippet")), date=parse_date(x.get("timestamp", "")), source="wikipedia") for x in json.loads(d)["query"]["search"]]


def hn(q, n):
    d = _get(base("hn", "https://hn.algolia.com") + f"/api/v1/search?query={q_(q)}&hitsPerPage={min(n, 50)}").body
    return [Hit(url=x.get("url") or f"https://news.ycombinator.com/item?id={x['objectID']}", title=x.get("title") or x.get("story_title") or "", snippet=_strip(x.get("story_text") or x.get("comment_text"))[:300], date=parse_date(x.get("created_at", "")), source="hn") for x in json.loads(d)["hits"]]


def arxiv(q, n):
    root = ET.fromstring(_get(base("arxiv", "https://export.arxiv.org") + f"/api/query?search_query=all:{q_(q)}&max_results={min(n, 50)}").body)
    A = "{http://www.w3.org/2005/Atom}"
    return [Hit(url=e.findtext(A + "id", ""), title=" ".join(e.findtext(A + "title", "").split()), snippet=" ".join(e.findtext(A + "summary", "").split())[:400], date=parse_date(e.findtext(A + "published", "")), source="arxiv") for e in root.iter(A + "entry")]


def openalex(q, n):
    d = json.loads(_get(base("openalex", "https://api.openalex.org") + f"/works?search={q_(q)}&per-page={min(n, 50)}").body)
    out = []
    for x in d.get("results", []):
        who = ", ".join(a.get("author", {}).get("display_name", "") for a in x.get("authorships", [])[:4])
        out.append(Hit(url=(x.get("primary_location") or {}).get("landing_page_url") or x.get("doi") or x.get("id", ""), title=x.get("display_name") or "", snippet=f"{who}; cited {x.get('cited_by_count', 0)}", date=x.get("publication_date") or "", source="openalex"))
    return out


def crossref(q, n):
    d = json.loads(_get(base("crossref", "https://api.crossref.org") + f"/works?query={q_(q)}&rows={min(n, 50)}").body)
    return [Hit(url=x.get("URL", ""), title=" ".join(x.get("title") or [""]), snippet=x.get("container-title", [""])[0] if x.get("container-title") else "", date="-".join(f"{p:02d}" for p in (x.get("issued", {}).get("date-parts") or [[]])[0] if p is not None), source="crossref") for x in d["message"]["items"]]


def github(q, n):
    d = json.loads(_get(base("github", "https://api.github.com") + f"/search/repositories?q={q_(q)}&per_page={min(n, 50)}", headers={"Accept": "application/vnd.github+json"}).body)
    deny = net.denied_orgs()
    return [Hit(url=x["html_url"], title=x["full_name"], snippet=f"{x.get('description') or ''} ({x.get('stargazers_count', 0)} stars)", date=parse_date(x.get("pushed_at", "")), source="github") for x in d.get("items", []) if deny is not None and x["owner"]["login"].lower() not in deny]


def on_site(url, site):
    """Is this address on that site? By host, so x.com doesn't take in netflix.com; site: may carry a path, as in linkedin.com/in."""
    host, _, path = site.lower().partition("/")
    try: parts = urllib.parse.urlsplit(url)
    except ValueError: return False
    h = (parts.hostname or "").lower()
    return (h == host or h.endswith("." + host)) and (not path or parts.path.lower().lstrip("/").startswith(path))


def _site(name, sites):
    """A site's public pages through a general engine. Snippets only say where to look: they prove nothing, and these pages mostly won't open."""
    def run(q, n):
        out, errors = [], []
        for s in sites:
            for engine in (ddg, bing_web):
                try: hits = [h for h in engine(f"{q} site:{s}", n) if on_site(h.url, s)]
                except SourceError as e: errors.append(str(e)); continue
                for h in hits: h.source = name
                out += hits
                if hits: break
        if errors and not out: raise SourceError(errors[0])
        return out[:n]
    return run


x_posts = _site("x", ["x.com"])
linkedin = _site("linkedin", ["linkedin.com/in"])
reddit = _site("reddit", ["reddit.com"])


# Sources that need a key. Each is off until its key is there, and each key's plan is the owner's to choose.
def _key(name):
    v = os.environ.get(f"{name.upper()}_API_KEY", "")
    if v: return v.strip()
    try: return (Path.home() / ".config" / "research" / f"{name}-key").read_text().strip()
    except OSError: return ""


def brave(q, n):
    d = json.loads(_get(base("brave", "https://api.search.brave.com") + f"/res/v1/web/search?q={q_(q)}&count={min(n, 20)}", headers={"X-Subscription-Token": _key("brave"), "Accept": "application/json"}).body)
    return [Hit(url=x["url"], title=x.get("title", ""), snippet=_strip(x.get("description")), date=parse_date(x.get("page_age", "")), source="brave") for x in d.get("web", {}).get("results", [])]


def tavily(q, n):
    d = json.loads(_get(base("tavily", "https://api.tavily.com") + "/search", headers={"Content-Type": "application/json"}, data=json.dumps({"api_key": _key("tavily"), "query": q, "max_results": min(n, 20)}).encode()).body)
    return [Hit(url=x["url"], title=x.get("title", ""), snippet=x.get("content", "")[:400], date=parse_date(x.get("published_date") or ""), source="tavily") for x in d.get("results", [])]


def exa(q, n):
    d = json.loads(_get(base("exa", "https://api.exa.ai") + "/search", headers={"x-api-key": _key("exa"), "Content-Type": "application/json"}, data=json.dumps({"query": q, "numResults": min(n, 20)}).encode()).body)
    return [Hit(url=x["url"], title=x.get("title") or "", snippet=(x.get("text") or "")[:400], date=parse_date(x.get("publishedDate") or ""), source="exa") for x in d.get("results", [])]


SOURCES = {"ddg": ddg, "ddg_twice": ddg_twice, "ddg_deep": ddg_deep, "bing_web": bing_web, "bing": bing, "bing_news": bing_news, "google_news": google_news, "wikipedia": wikipedia, "hn": hn, "arxiv": arxiv, "openalex": openalex, "crossref": crossref, "github": github, "x": x_posts, "linkedin": linkedin, "reddit": reddit, "brave": brave, "tavily": tavily, "exa": exa}
KEYED = {"brave", "tavily", "exa"}
GROUPS = {"web": ["ddg", "bing_web", "bing"], "news": ["bing_news", "google_news"], "papers": ["openalex", "arxiv", "crossref"], "code": ["github", "hn"], "social": ["x", "reddit", "hn"], "people": ["linkedin", "ddg", "bing_web"], "all": ["ddg", "bing_web", "bing", "bing_news", "google_news", "wikipedia", "hn", "openalex", "arxiv", "github"]}


def expand(names):
    """Names and group names to sources. Keyed sources join web when their key is present."""
    out = []
    for n in names or ["web"]:
        for s in GROUPS.get(n, [n]):
            if s not in SOURCES: raise SystemExit(f"research: no source {s}. Sources: {', '.join(SOURCES)}; groups: {', '.join(GROUPS)}")
            if s in KEYED and not _key(s): raise SystemExit(f"research: {s} needs a key in {s.upper()}_API_KEY or ~/.config/research/{s}-key. The plan is the owner's to choose.")
            if s not in out: out.append(s)
    if {"web", "all"} & set(names or ["web"]): out += [s for s in sorted(KEYED) if _key(s) and s not in out]
    return out


STOP = set("a an and are as at be by for from has have in is it of on or that the this to was what when where which who why will with how".split())


def parse_query(q):
    """(phrases, words, sites) in a query, folded for matching."""
    sites = [fold(x) for x in re.findall(r"\bsite:(\S+)", q)]
    rest = re.sub(r"\bsite:\S+", " ", q)
    phrases = [fold(x) for x in re.findall(r'"([^"]+)"', rest)]
    words = [w for w in re.findall(r"[\w'+#.-]+", fold(re.sub(r'"[^"]+"', " ", rest))) if w not in STOP and len(w) > 1]
    return phrases, words, sites


def relevance(q, title, snippet, url):
    """0 to 1: how much of the query this result actually speaks to. One engine here ignores quotes, so the results get held to them."""
    phrases, words, _ = parse_query(q)
    hay = fold(f"{title} {snippet} {urllib.parse.unquote(url).replace('-', ' ').replace('_', ' ')}")
    terms = len(phrases) * 2 + len(words)
    if not terms: return 1.0
    got = sum(2 for p in phrases if p in hay) + sum(1 for w in words if w in hay)
    return got / terms * (1.0 if all(p in hay for p in phrases) else 0.4)


def merge(lists, n=30, rrf=60, q=""):
    """Reciprocal-rank fusion across sources, weighted by how well each result speaks to the query. A page several engines agree on rises; each keeps its sources. A site: filter is enforced here."""
    best = {}
    _, _, sites = parse_query(q)
    for hits in lists:
        for rank, h in enumerate(hits):
            if not h.url.startswith("http"): continue
            if sites and not any(on_site(h.url, st) for st in sites): continue
            if net.denied_url(h.url): continue
            try: k, dom = canonical(h.url), domain_of(h.url)
            except ValueError: continue  # an address a page or engine made up
            e = best.setdefault(k, {"url": h.url, "title": h.title, "snippet": h.snippet, "date": h.date, "sources": [], "score": 0.0, "domain": dom})
            e["score"] += 1 / (rrf + rank + 1)
            if h.source not in e["sources"]: e["sources"].append(h.source)
            if len(h.snippet) > len(e["snippet"]): e["snippet"] = h.snippet
            e["date"] = e["date"] or h.date
    phrases = parse_query(q)[0]
    for e in best.values():
        rel = relevance(q, e["title"], e["snippet"], e["url"])
        e["relevance"] = round(rel, 2)
        # Word overlap only sinks results that barely speak to the query. Above FULL_FIT the engines' own order stands:
        # a canonical page (a repo, a paper's home) has a short title and says fewer of the query's words than a page written to echo them.
        held = phrases and not all(p in fold(f"{e['title']} {e['snippet']} {urllib.parse.unquote(e['url']).replace('-', ' ').replace('_', ' ')}") for p in phrases)
        e["score"] = round(e["score"] * (0.15 + (rel if held else 0.85 * min(1.0, rel / FULL_FIT))), 5)
    return sorted(best.values(), key=lambda e: -e["score"])[:n]


def drop_unrelated(q, hits):
    """(hits, note). Bing's feed sometimes answers with pages about something else entirely (mail help for a microcontroller). When not one page that only it gave has any word of the query, quoted words counted singly, they are left out and the note says so. One such page with a word keeps them all: a college's own staff page may not carry its full quoted name.
    A site: search is left alone, since its hits are on the asked site whatever they say. With nothing else found the pages stay, and the note warns."""
    _, words, sites = parse_query(q.replace('"', " "))
    only = [h for h in hits if h["sources"] == ["bing"]]
    if sites or not words or not only or any(relevance(" ".join(words), h["title"], h["snippet"], h["url"]) for h in only): return hits, ""
    why = f"{len(only)} page{'s' * (len(only) != 1)} that only Bing gave had none of the search's words in the title, snippet or address"
    rest = [h for h in hits if h["sources"] != ["bing"]]
    return (rest, "left out: " + why) if rest else (hits, "likely unrelated, kept because nothing else was found: " + why)


FULL_FIT = 0.25  # the share of the query's words a result needs before its engines' rank alone decides


SECS, _SECS_LOCK = {}, __import__("threading").Lock()   # seconds each source spent answering, cache hits aside: a hunt logs it, to say which engine its searches wait on
LIVE = {}   # source -> searches sent to it, cache hits aside: a hunt's report says when its pass ran from the case's cache


NEWS_SOURCES, NEWS_WAIT = ("google_news", "bing_news"), 3   # a news feed's hits alone start a longer grace, NEWS_WAIT times the grace, while a web engine is still out


def search(q, sources, n=10, case=None, grace=None, late=None, stop=None):
    """Run the sources side by side. (merged, {source: error}). A source that errors stays out of the merge and stays in the report, and isn't cached, so a rerun asks it again.
    With `grace` (seconds), once one source has answered with hits the search waits at most that long for the rest, then returns what it has: the late ones finish on their own and save their answer to the case, so a rerun has it, but this search doesn't wait (33 of 292 searches waited over 6 s, up to 48 s, and took 371 of the 923 engine-seconds). Their names go in `late` (a list) if one is given; they are neither answers nor errors.
    `stop`, a function, is asked every quarter second; once it says True the search returns what it has the same way."""
    errors, lists = {}, []
    def one(s):
        cached = case.cached_search(q, s) if case else None
        if cached is not None: return s, [Hit(**h) for h in cached], ""
        t0 = time.monotonic()
        with _SECS_LOCK: LIVE[s] = LIVE.get(s, 0) + 1
        try:
            hits = SOURCES[s](q, n)
            if case: case.save_search(q, s, [h.dict() for h in hits], "")
            return s, hits, ""
        except net.Refused as e:
            return s, [], f"refused: {e}"
        except Exception as e:  # one engine's bad answer, of any kind, mustn't cost the others' results
            if case: case.save_search(q, s, [], f"{type(e).__name__}: {e}"[:200])
            return s, [], f"{type(e).__name__}: {e}"[:200]
        finally:
            with _SECS_LOCK: SECS[s] = SECS.get(s, 0.0) + time.monotonic() - t0
    ex = cf.ThreadPoolExecutor(max_workers=max(1, len(sources)))
    try:
        pending = {ex.submit(one, s): s for s in sources}
        until, news_until, got = None, None, {}
        while pending:
            end = until if until is not None else news_until
            left = None if end is None else end - time.monotonic()
            if (left is not None and left <= 0) or (stop and stop()): break
            if stop: left = 0.25 if left is None else min(left, 0.25)
            done, _ = cf.wait(pending, timeout=left, return_when=cf.FIRST_COMPLETED)
            for f in done:
                del pending[f]
                s, hits, err = f.result()
                got[s] = hits
                if err: errors[s] = err
            if grace is None or until is not None or not any(got.values()): continue
            if any(h for s, h in got.items() if s not in NEWS_SOURCES) or all(s in NEWS_SOURCES for s in pending.values()): until = time.monotonic() + grace
            elif news_until is None: news_until = time.monotonic() + NEWS_WAIT * grace   # news hits alone, a web engine still out: in one run ddg was refused and Google News's 8 stories answered `"Alabama Community College" vice president workforce continuing education AI` first; Bing's answer, ACCS's staff directory first (a workforce head's page in several runs), came past the grace and was never read
        lists = [got[s] for s in sources if s in got]   # in the sources' order, as before, so merge breaks ties the same way
        if late is not None: late.extend(pending.values())
    finally:
        ex.shutdown(wait=False)
    return merge(lists, n=max(n * len(sources), n), q=q), errors
