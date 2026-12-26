#!/usr/bin/env python3
"""What is really there of the files and pages a closing post names, for the two looks at a finished ask (closelook.py, closemoment.py).

Both read only what the chat says, so "saved in projects/x/REPORT.md" passed whether or not the file was there. A script can see that for itself: a file that isn't
there or is empty, one last changed before the ask, a page that answers "not found", what was attached. It reads the closing post first, then the person's own post.
Each line has two parts: the fact, which a look may quote (a quote goes in the ledger), and for a text the start of it and the lines that still say TODO, which only the
model sees. Not looked up: files outside ~/projects, kb, modules and core, anything named like a key, memory.md, and the names in config.json "close_skip".
config.json "close_sites": the addresses to try, these and what is under them; absent, none. A page behind a sign-in gives no line, because nobody can tell.
  closeproof.py POST ...   the lines for these posts, as closing posts"""
import datetime as dt, fnmatch, http.client, json, os, re, stat, sys, threading
from pathlib import Path
CORE, HOME = Path(__file__).resolve().parent, Path.home()
if str(CORE) not in sys.path: sys.path.insert(0, str(CORE))
import plainfile
from cloud import SECRET, SECRET_NAME   # the same as offsite_home.py's, which isn't in every copy of core

ROOTS = ("projects", "kb", "modules", "core")
FILES, PAGES, WAIT_S = 6, 3, 6
PATH = re.compile(r"(?<![\w/.~-])(~/|" + re.escape(str(HOME)) + r"/)?((?:" + "|".join(ROOTS) + r")/[\w./@+%-]*\w/?)(?![\w*{<$]|\.\.)")
KEYLIKE = re.compile(r"secret|token|passw|api[_-]?key|credential", re.I)
TEXT = {".md", ".txt", ".csv", ".tex"}
MARK = re.compile(r"\b(TODO|TBD|FIXME|PLACEHOLDER)\b|(?i:lorem ipsum)")

def cfg():
    try: return json.loads((HOME / "core/config.json").read_text())
    except (OSError, ValueError): return {}

def kept_out(rel, skip):
    """Never looked at, whatever a post says."""
    return bool(SECRET_NAME.search(rel) or KEYLIKE.search(rel)) or any(p.startswith(".") or any(fnmatch.fnmatch(p.lower(), s) for s in ("memory.md", *skip)) for p in rel.strip("/").split("/"))

def size(n): return "empty" if not n else f"{n:,} bytes" if n < 1e5 else f"{n / 1e6:,.1f} MB"

def ago(s):
    s = abs(s); return f"{s / 60:.0f} min" if s < 5400 else f"{s / 3600:.0f} h" if s < 129600 else f"{s / 86400:.0f} days"

def a_file(rel, sure, asked, skip=()):
    """(fact, what is inside) for one path from home, or None when it can't be told. SURE: a path that is really meant from home, so its absence counts."""
    rel = rel.rstrip("/")
    if kept_out(rel, skip): return None
    p = next((HOME / r for r in (rel, rel + ".md") if os.path.lexists(HOME / r)), None)
    if not p: return (f"{rel}: nothing there", "") if sure else None
    try: real = Path(os.path.realpath(p)).relative_to(os.path.realpath(HOME)).as_posix()
    except ValueError: return None
    if real.split("/")[0] not in ROOTS or kept_out(real, skip): return None
    rel = p.relative_to(HOME).as_posix()
    if p.is_dir():
        names = sorted(n for n in os.listdir(p) if not kept_out(n, skip))
        return (f"{rel}/: " + (f"a folder with {len(names)} things in it" if names else "a folder with nothing in it"), ", ".join(names[:12]))
    with plainfile.opened(HOME / real, HOME / real.split("/")[0], "rb") as f:
        s = os.fstat(f.fileno()); head = f.read(400_000) if Path(real).suffix.lower() in TEXT else b""
    when = f", last changed {ago(s.st_mtime - asked)} {'after' if s.st_mtime >= asked else 'before'} the ask" if asked else ""
    fact, inside = f"{rel}: {size(s.st_size)}{when}", ""
    if head and not SECRET.search(head):
        ls = [l.strip() for l in head.decode(errors="replace").splitlines() if l.strip()]; open_ = [l for l in ls if MARK.search(l)]
        if open_: fact += f", {len(open_)} line{'s' * (len(open_) > 1)} in it still {'say' if len(open_) > 1 else 'says'} TODO, TBD or placeholder"
        inside = "\n".join([f"  begins: {' / '.join(ls[:3])[:240]}"] + [f"  a line in it: {l[:160]}" for l in open_[:3]])
    return fact, inside

def fetch(host, path):
    """The status the page answers with. Follows nothing and reads nothing."""
    c = http.client.HTTPSConnection(host, timeout=WAIT_S)
    try: c.request("HEAD", path, headers={"User-Agent": "Mozilla/5.0"}); return c.getresponse().status
    finally: c.close()

def pages(got, get=None):
    """{address: fact} for (host, path) pairs. Only "answers" and "not found" are told: a sign-in page or a site that is starting again says neither, and some sites answer any address."""
    out = {}
    def one(h, p):
        try: s = (get or fetch)(h, p)
        except Exception: return
        if s in (200, 404): out[h + p] = f"{h}{p}: " + ("the address answers" if s == 200 else "page not found (404)")
    ts = [threading.Thread(target=one, args=u, daemon=True) for u in got]   # daemon: a name lookup that hangs must not hold the look
    for t in ts: t.start()
    for t in ts: t.join(WAIT_S + 2)
    return dict(out)

def words(p): return "\n".join(str(v) for v in ((p or {}).get("text"), (p or {}).get("reason")) if v)

def found(ev, post=None, asked=0, c=None, get=None):
    """[(fact, inside)] for the closing post EV and the person's POST, asked at ASKED."""
    c = cfg() if c is None else c; skip = [str(s).lower() for s in c.get("close_skip") or []]; out, files, addr = [], {}, {}
    sites = "|".join(re.escape(str(s)) for s in c.get("close_sites") or [])
    for t in (words(ev), words(post)):
        for m in PATH.finditer(t):
            top = m[2].split("/")
            files.setdefault(m[2].rstrip("/"), bool(m[1]) or top[0] in ("projects", "kb") or top[0] == "modules" and (HOME / "modules" / top[1]).is_dir())   # another repo has a core/ too
        for m in re.finditer(rf"(?<![@\w./-])(?:https://)?((?:[a-z0-9-]+\.)*(?:{sites}))(?![\w-]|\.\w)(/[\w./@+%~-]*[\w/])?", t, re.I) if sites else ():
            addr.setdefault((m[1].lower(), m[2] or "/"))
    for rel, sure in list(files.items())[:FILES]:
        try: out.append(a_file(rel, sure, asked, skip))
        except (OSError, ValueError): pass
    for f in (ev.get("files") or [])[:FILES]:
        if isinstance(f, dict) and f.get("name") and not kept_out(str(f["name"]), skip): out.append((f"attached to the closing post: {f['name']}" + (f", {size(f['size'])}" if isinstance(f.get("size"), int) else ""), ""))
    return [x for x in out if x] + [(v, "") for v in pages(list(addr)[:PAGES], get).values()]

def main(a):
    if not a: sys.exit(__doc__)
    import asks as A, nextpiece as N
    posts = {p.get("id"): p for p in A.board()}
    for i in a:
        print(i)
        for fact, inside in found(posts[i], asked=N.when(posts[i].get("at")) - 3600): print("-", fact + ("\n" + inside if inside else ""))
if __name__ == "__main__": main(sys.argv[1:])
