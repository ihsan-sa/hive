#!/usr/bin/env python3
"""What last went live from a goal, and when: one line in the brief of a round that has no rung to take and has to write the next ones (goals.brief()).

12-26 panel, R7-2: rounds were graded on work that stayed on this machine, and nothing said when something from a goal last reached anyone.
A round with a rung doesn't get it, for its work is already chosen and the line could only push it to publish. The judge (judge.py) doesn't show it
either: it has been off since 12-06, and what it is shown it grades by.
Each source is written by the act itself, or by the post that reports it:
  - land-pr's and rootwarden's merge posts, and an agent's own "PR 279 is merged"
  - an agent's own "The new map is live" or "boards.example.org is updated", for the addresses in config.json "close_sites" (closeproof.py reads the same
    ones; absent, none): the only sign of a change made in a module's folder, or of an upload the record missed. Shown in its words
  - patches to the app and to our own modules: land-pr's "is live since 15:10Z", and the log of projects/hive-meta/land_page.py
  - commits to this core, by the thread of the post in their `Post:` trailer
  - orders placed and arrived (~/.hive/orders.jsonl), mail and messages sent with the person's yes (~/.hive/outward/log.jsonl)
  - ~/.hive/shipped.jsonl: one line for each site upload, from modules/cf/h2cf
A fact to plan by, never a target: the line says so itself, and nothing reads it to start, rank or grade anyone.

  python3 shipped.py              every goal with a ladder, and its line
  python3 shipped.py --note WHAT  write a line to ~/.hive/shipped.jsonl for the thread this run is in, for an act no other record shows
"""
import datetime as dt, json, os, re, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
CORE, ORDERS, OUTWARD = HOME / "core", HOME / ".hive" / "orders.jsonl", HOME / ".hive" / "outward" / "log.jsonl"
FILE, LANDED = Path(os.environ.get("HIVE_SHIPPED") or HOME / ".hive" / "shipped.jsonl"), HOME / "projects" / "hive-meta" / "landed" / "log.jsonl"
DAYS = 30
FROM = "2026-12-30"   # site uploads and changes to the app or to Hive carry their thread since this day; of the older ones only some could be placed (FILE's "backfill" rows)
TTL_S = 300   # the starter writes briefs inside its own loop: the records are read at most this often
SCRIPTS = {"starter", "person", "watchdog", "hive-remind", "remind", "keeper-timer", "land-pr", "land-pr-fork", "rootwarden"}   # not an agent's own words; the last three have patterns of their own

LAND = re.compile(r"^(?:@\S+ )?\[PR (\d+)\]\(https://github\.com/[\w.-]+/([\w.-]+)/pull/\d+\) \((.*)\) is merged\b")
LIVE = re.compile(r"^(?:@\S+ )?Your (?:dash|app) patch `([^`]+)`.*? is live since \d\d:\d\dZ")
LOCAL = re.compile(r'^"(.*)" is live in `(?!core`)([\w./-]+)` since \d\d:\d\dZ')   # projects/hive-meta/land_local.py; its changes to core are read from git
# An agent's own words: one sentence that says "merged" and names the pull request. Held against GitHub's list on 12-30: 289 of 319 such sentences since
# 12-16 named a request merged in the 36 h before, and some of the other 30 are in repos that list leaves out.
SENT = re.compile(r"(?<=[.!?:;])(?<!erged:)\s+|\n+")   # "Merged: PR 41" is one sentence
MERGED = re.compile(r"\b(?:squash-)?merged\b", re.I)
# still to come, told as history, or merged into a branch of its own
NOT = re.compile(r"\b(?:not|never|\w+n['’]t|before|once|when|until|if|after|unless|wait\w*|will|to be|gets?|cannot|without|open|unmerged|yet|still|nothing|neither|none"
                 r"|was|were|had been|yesterday|last night|earlier|days? ago|(?:since|already) merged|on (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b"
                 r"|\bmerged (?:in\b|with\b|from\b|`?main\b|code\b|by\b|into (?!`?main\b))|\bmerged\b.{1,60} into (?!`?main\b)"
                 r"|\bwhat (?:is|are) (?:now )?live\b|(?<!and)(?<!of)(?<!for) (?:that|which) (?:is|are|went) (?:now |both |all |also )?live\b", re.I)   # "the files that are live now"
# Read by hand on 12-30: 56 of 60 such sentences, drawn from the 1282 since 12-16, told of something that had just gone live.
ISLIVE = re.compile(r"\b(?:is|are|(?:it|that|everything)['’]s|they['’]re) (?:now |both |all |also )?live\b(?! (?:view|chat|page|site|copy|board|data|run|test|preview|link))"
                    r"|(?<!since it )\bwent live\b(?! (?:on )?\d)", re.I)
NONE = re.compile(r"(?!)")
def putup(sites):
    """"boards.example.org is updated", "I published fab.example.org": what matches it for these addresses and the ones under them."""
    if not sites: return NONE
    at = rf"(?<![\w-])(?:https?://)?(?:[\w-]+\.)*(?:{'|'.join(re.escape(s) for s in sites)})\b[^\s,;)]*(?:\]\([^)]*\))?"
    return re.compile(rf"{at} (?:is|are) (?:now )?(?:updated|rebuilt|deployed|published|up)\b|\bI(?:'ve|’ve| have)?(?: also| now| just| already)? (?:re)?(?:published|deployed|uploaded|built) \[?{at}", re.I)
LINK = re.compile(r"github\.com/[\w.-]+/([\w.-]+)/pull/(\d{1,5})")
PRS = re.compile(r"\b(?:PRs?|pull requests?) \[?#?(\d{1,5})\b((?:\]\([^)]*\))?(?:(?:,| and|, and| &|\+) \[?#?\d{2,5}\b(?:\]\([^)]*\))?)*)", re.I)
# "The change is merged", with no number
THE = re.compile(r"^\W*(?:The|This|My|Your|Both|All|It(?:['’]s)?)\b.{0,70}?(?:\b(?:is|are)|(?<=['’]s)) (?:now |both |all )?(?:squash-)?merged\b")
WARDEN = re.compile(r"\bI(?:'ve|’ve| have)? (?:squash-|now )?merged\b", re.I)

def now(): return dt.datetime.now(dt.timezone.utc)
def utc(at): return dt.datetime.fromisoformat(str(at).replace("Z", "+00:00")).astimezone(dt.timezone.utc)
def _iso(at): return utc(at).strftime("%Y-%m-%dT%H:%M:%S")
def _short(s, n=90):
    s = re.sub(r"\s+", " ", str(s).replace("`", "")).strip()
    return s if len(s) <= n else s[:n - 1].rstrip() + "…"

def _rows(path):
    out = []
    try: lines = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError: return out
    for ln in lines:
        try: r = json.loads(ln)
        except ValueError: continue
        if isinstance(r, dict): out.append(r)
    return out

def _sites():
    try: return [str(s) for s in json.loads((CORE / "config.json").read_text(encoding="utf-8")).get("close_sites") or []]
    except (OSError, ValueError): return []

def _said(who, text, put=NONE):
    """[(PR number or None, repo or None, what)] a post says went live. `put`: putup() of this Hive's addresses."""
    head = text.split("\n", 1)[0]
    if who in ("land-pr", "land-pr-fork"):
        if m := LAND.match(head): return [(m[1], m[2], f'PR {m[1]} in {m[2]} ("{_short(m[3])}")')]
        if m := LIVE.match(head): return [(None, None, f"a change to the app ({_short(m[1].rsplit('/', 1)[-1], 60)})")]
        if m := LOCAL.match(head): return [(None, None, f'a change to {m[2]} ("{_short(m[1])}")')]
        return []
    if who in SCRIPTS and who != "rootwarden": return []
    out = []
    for s in SENT.split(text.replace("**", "")):   # "**The map is live.** When you" is two sentences
        live, merged = who != "rootwarden" and (ISLIVE.search(s) or put.search(s)), MERGED.search(s)
        if not (live or merged) or NOT.search(s): continue
        if live: out.append((None, None, f'"{_short(s.strip(" *_#>-:|"))}" (a post by {who})'))
        if not merged: continue
        of = {}
        for m in PRS.finditer(s):
            for n in [m[1], *re.findall(r"(?:^|[ \[#])(\d{2,5})\b", re.sub(r"\]\([^)]*\)", "", m[2]))]: of[n] = None
        for m in LINK.finditer(s): of[m[2]] = m[1]
        out += [(n, repo, f"PR {n}" + (f" in {repo}" if repo else "")) for n, repo in of.items()]
        if not of and (THE.match(s) or (who == "rootwarden" and WARDEN.search(s))): out.append((None, None, "a pull request"))
    return out

def _posts(board, since):
    out, sites = {}, _sites(); put = putup(sites)
    for p in board:   # in time order, so the first post that names a merge dates it, and a later retelling doesn't move it
        text = p.get("text") or ""
        if (p.get("at") or "") < since or not ("erged" in text or " live" in text or any(s in text for s in sites)): continue
        for n, repo, what in _said(p.get("from"), text, put):
            e = out.setdefault((p.get("thread"), n or p.get("id")), {"at": p["at"], "thread": p.get("thread"), "what": what, "repo": repo})
            if repo and not e["repo"]: e.update(what=what, repo=repo)
    return [{k: e[k] for k in ("at", "thread", "what")} for e in out.values()]

def _core(board, since):
    r = subprocess.run(["git", "-C", str(CORE), "log", "refs/heads/hive", f"--since={since}Z", "--format=%cI%x1f%s%x1f%(trailers:key=Post,valueonly,separator=%x2C)"],
                       capture_output=True, text=True, timeout=10)
    thread, out = {p.get("id"): p.get("thread") for p in board}, []
    for ln in r.stdout.splitlines():
        at, subject, ids = (ln.split("\x1f") + ["", ""])[:3]
        for th in {thread[i] for i in re.findall(r"\b[0-9a-f]{12}\b", ids) if thread.get(i)}:   # a commit can answer posts in several threads
            out.append({"at": at, "thread": th, "what": f'a change to Hive itself ("{_short(subject)}")'})
    return out

def _files():
    out, of = [], {}
    for r in _rows(ORDERS):
        o = of.setdefault(r.get("id"), {}); o.update({"thread": r["thread"]} if r.get("thread") else {})
        if r.get("state") in ("ordered", "arrived"):
            out.append({"at": r.get("at"), "thread": o.get("thread"), "what": "an order was placed" if r["state"] == "ordered" else "an order arrived"})
    of = {}
    for r in _rows(OUTWARD):
        if r.get("ev") == "draft": of[r.get("id")] = r.get("thread")
        if r.get("ev") == "sent": out.append({"at": r.get("at"), "thread": of.get(r.get("id")), "what": "a message sent with the person's yes"})
    for r in _rows(LANDED):   # a landing that only touched tests or the README reaches nobody
        if any(f.startswith("web/") and not f.startswith("web/test/") for f in r.get("files") or []):
            out.append({"at": r.get("at"), "thread": r.get("thread"), "what": f"a change to the app ({_short(Path(r.get('patch') or '').name, 60)})"})
    for r in _rows(FILE): out.append({"at": r.get("at"), "thread": r.get("thread"), "what": _short(r.get("what") or "")})
    return out

def note(what, thread=None, by=None, at=None):
    """One line for an act that leaves no post or record of its own. Never raises, for the act has already happened. False: no thread to put it under, or it can't be written."""
    row = {"at": at or now().strftime("%Y-%m-%dT%H:%M:%SZ"), "thread": thread or os.environ.get("HIVE_THREAD"), "by": by or os.environ.get("HIVE_NAME"), "what": what}
    if not row["thread"]: return False
    try:
        with open(FILE, "a", encoding="utf-8") as fh: fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    except OSError: return False
    return True

_EV = {"at": 0.0, "end": None, "rows": None}
def events(end=None):
    """[{at, thread, what}], newest first, of the DAYS days before `end` (now). A source that can't be read is left out."""
    if _EV["rows"] is not None and _EV["end"] == end and time.time() - _EV["at"] < TTL_S: return _EV["rows"]
    import goals
    t = end or now(); since, until, board, rows = _iso((t - dt.timedelta(days=DAYS)).isoformat()), _iso(t.isoformat()), goals.board_posts(), []
    for get in (lambda: _posts(board, since), lambda: _core(board, since), _files):
        try: got = get()
        except Exception: continue
        for e in got:
            try: e["at"] = _iso(e["at"])
            except ValueError: continue
            if e["thread"] and e["what"] and since <= e["at"] <= until: rows.append(e)
    _EV.update(at=time.time(), end=end, rows=sorted(rows, key=lambda e: e["at"], reverse=True))
    return _EV["rows"]

def last(row, end=None):
    """(the newest event, whether the whole focus was looked at): from the goal's own thread, or from anywhere in its focus when the row is the focus's main ladder."""
    import goals
    th = row.get("thread"); focus, st = goals._focus_state(); of = focus.focus_finder(st, goals.board_posts()); fid = of(th)
    own = {f["id"]: f.get("thread") for f in st["foci"]}
    wide = bool(fid and (th in (own.get(fid), fid) or (Path(str(row.get("goals_path") or "")).parent.name == fid and not row.get("section"))))
    return next((e for e in events(end) if e["thread"] == th or (wide and of(e["thread"]) == fid)), None), wide

def fact(row, end=None):
    """"from this thread: PR 279 in hive-pcb-flow, 2026-12-30 07:52 UTC, 3 h ago", or "" when it can't be worked out. `end` is the moment to look from (a replay)."""
    if not row.get("thread"): return ""
    try: e, wide = last(row, end)
    except Exception: return ""
    t = end or now(); where = "from this focus: " if wide else "from this thread: "
    late = f" Before {FROM} only some site uploads and changes to the app or to Hive are on record." if (e["at"] if e else _iso((t - dt.timedelta(days=DAYS)).isoformat())) < FROM else ""
    if not e: return where + f"nothing on record in the last {DAYS} days (merged pull requests, site uploads, changes to the app or to the Hive, orders, sent messages, or a post saying something is live)." + late
    h = (t - utc(e["at"] + "Z")).total_seconds() / 3600
    return where + f"{e['what']}, {e['at'][:10]} {e['at'][11:16]} UTC, " + ("under an hour ago." if h < 1 else f"{h:.0f} h ago." if h < 48 else f"{h / 24:.0f} days ago.") + late

def line(row):
    f = fact(row)
    return f"\n\n**What last went live** {f} This is here to plan by, and a merge no post names isn't in it. It is not a target: don't merge, publish, order or send anything to change it." if f else ""

def main(argv):
    if argv[:1] == ["--note"] and len(argv) == 2 and argv[1].strip(): return 0 if note(argv[1].strip()) else 1
    if argv: print(__doc__); return 2
    import goals
    for r in goals.goals()["rows"]:
        if r.get("rungs_left") is not None: print(f"{r['name'][:44]:44} {r['thread'][:22]:22} {fact(r)[:150]}")

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent)); sys.exit(main(sys.argv[1:]))
