#!/usr/bin/env python3
"""hive asks: the register of what the person asked for, so nothing is dropped.

The person's posts are the hive's goals. Each ask they make becomes an entry in ~/asks.jsonl (append-only; later records
with the same id update the earlier one), and every entry stays open until someone marks it done with evidence, or the
person says it's done or withdrawn. Standing guidance ("keep it simple", "don't ration work for pace") is filed as a
direction: never done, listed by `hive asks directions`, and written to ~/kb/direction.md for every agent to read.

  hive asks list [--open|--all|--json]      what is owed (default: open and owned entries, oldest first)
  hive asks check [--json]                  no model: open entries nobody is moving (no agent post in the thread for 6 h,
                                          owner not running). The keeper starts someone on each; the watchdog trips after 3 h.
  hive asks add --post ID --ask "..." [--kind ask|direction] [--thread T]
  hive asks own ID [--owner NAME] [--after DATE]   you (or NAME) are on it; --after: it can't start before DATE, so nothing chases it until then
                                          --thread T: the work is in thread T, not where it was asked, so the hourly read and the idle check look there
  hive asks done ID --evidence POSTID [--why ...] [--left STEP]   finished, and the thread says so; --left gives a step still owed by the person its own row
  hive asks hold ID --why ... [--ends FORM]  FORM is what ends it (holdends.py); when that happens it comes back by itself: hive asks due
  hive asks hold|person|drop ID --why ...   held by kb/priorities.md | waits on the person | withdrawn or merged
  hive asks reopen ID [--owner NAME] --why  the hold or wait is over: open again, for someone to own (owned at once with --owner) (check lists set-aside asks whose reason may have lapsed)
  hive asks show ID
  hive asks about WORDS [--all] [--json]    what the person has asked for about one thing, finished or not: read it before you make a new version of it
                                          or a second one like it. Every word has to be in the ask; `chats` finds threads and conversations too
  hive asks directions [--write]            standing guidance; --write refreshes ~/kb/direction.md
  hive asks reconcile [IDS] [--all]         a model reads the thread of each open ask that agents have posted in since the last run and
                                          marks what they delivered (done, with the post as evidence), who owns it, or that it waits on
                                          the person. Runs every 2 h after extract; --all re-reads every open ask. What an agent set itself
                                          stands until somebody posts in that thread again; name the ID to have it read anyway.
  hive asks extract [--all] [--quick] [--model sonnet] [--dry]   a model reads the person's posts since the last run (or all of
                                          them) against the register and adds new asks and directions, and marks what the
                                          person's own words closed. Runs hourly from hive-asks.timer. --quick is for a timer every few
                                          minutes: it leaves what got no usable reply to the hourly run. No new post, no model call.

Entry: {id "kNNNN", at, by, post, when (the post's time), thread, ask, kind, status, owner, evidence, why, done_at}.
Statuses: open, owned, done, held, person, dropped; directions are "standing".
"""
import argparse, datetime as dt, fcntl, functools, importlib, json, os, re, shutil, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # the timer runs this with -I, which leaves its own folder off the path
import zone

HOME = Path.home()
CORE, STATE = HOME / "core", HOME / ".hive"
LEDGER, BOARD, RUN = HOME / "asks.jsonl", HOME / "board.jsonl", HOME / "run"
CURSOR, DIRECTION = STATE / "asks-cursor.json", HOME / "kb" / "direction.md"
Hive = next((CORE / n for n in ("hive", "hive") if (CORE / n).exists()), CORE / "hive")
MOVING_S = 6 * 3600       # an agent post in the ask's thread this recently means someone is on it
OWN_GRACE_S = 3600        # a fresh `own` counts as moving even before the owner has posted
CLOSED = ("done", "dropped", "standing")
WAITING = ("held", "person")
NOT_AGENTS = ("person", "hives", "box", "starter", "watchdog", "progress", "asks", "keeper-timer", "postland", "leftover-router", "file-check")
ACK = re.compile(r"^(?:@\S+\s+)*(?:\(from [^)\n]*\)\s+)?((?:perf|perfect|excellent|great|nice|cool|good|awesome|amazing|thanks|thank you|thx|ty|ok|okay|got it|sounds good|yes|no|yep|nope)[\s.!,]*)+$", re.I)
FROM = re.compile(r"^\s*(?:@\S+\s+)*\(from [^)\n]*\)\s*")

def now(): return dt.datetime.now(dt.timezone.utc)
def iso(t=None): return (t or now()).isoformat(timespec="seconds")
def me(): return os.environ.get("HIVE_NAME", "asks")

def jsonl(path):
    out = []
    try:
        for line in Path(path).read_text().splitlines():
            try: out.append(json.loads(line))
            except ValueError: pass
    except OSError: pass
    return out

def append(path, rec):
    with open(path, "a") as f: f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    if rec.get("status") == "done" and path == HOME / "asks.jsonl" and (rec.get("by") == "reconcile" or AGENT_RE.match(str(rec.get("by") or ""))):   # not the person's own close, nor a test's ledger
        try:   # the row is written, and nothing here may undo, fail or hold up the close
            if (d := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.insert(0, d)
            import closemoment; closemoment.start(rec)
        except Exception: pass

AGENT_RE = re.compile(r"[a-z][0-9a-f]{4}$")   # agent names; machine writers (reconcile, extract, nightly...) don't match

def ledger():
    items = {}
    for r in jsonl(LEDGER):
        i = r.get("id")
        if not i: continue
        if i not in items:
            items[i] = dict(r)
            if r.get("status"): items[i]["status_at"] = items[i]["set_at"] = r.get("at"); items[i]["set_by"] = r.get("by")
        else:
            e = items[i]
            # status_at: when the ask moved into the state it is in now. A person ask waits from then, not from when the person
            # first asked: the page timed it from "when", so the person's own follow-up hid 10 open asks (SU-2, 11-16).
            if r.get("status") and r["status"] != e.get("status"): e["status_at"] = r.get("at")
            e.update({k: v for k, v in r.items() if k not in ("id", "at", "by", "post", "when", "ask", "kind")})
            e["updated"] = r.get("at")
            if r.get("status"): e["set_at"], e["set_by"] = r.get("at"), r.get("by")   # when anyone last said where it stands; a machine's note on it is not that
            if AGENT_RE.match(str(r.get("by") or "")): e["noted"], e["noted_by"] = r.get("at"), r.get("by")   # an agent's own row, not reconcile/extract
            if r.get("status") in ("done", "dropped"): e["done_at"] = r.get("at")
    return items

def next_id(items): return f"k{(max((int(i[1:]) for i in items if i[:1] == 'k' and i[1:].isdigit()), default=0) + 1):04d}"

def board(): return jsonl(BOARD)

def read_cursor():
    try: return json.loads(CURSOR.read_text())
    except (OSError, ValueError): return {}

def save_cursor(**kw):
    """Write these keys of the cursor and leave the others as they are now. Extract, leftovers and reconcile share the file and each works for
    minutes: writing back what it read at its start, one put another's place back, and the same posts would be read twice."""
    with open(CURSOR.with_suffix(".lock"), "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX); t = CURSOR.with_suffix(".tmp")
        t.write_text(json.dumps({**read_cursor(), **kw})); t.replace(CURSOR)

def live_names():
    names = set()
    for f in RUN.glob("*.json"):
        try: r = json.loads(f.read_text()); os.kill(r["pid"], 0); names.add(r.get("name"))
        except (OSError, ValueError, KeyError): pass
    return names

def open_items(items): return [e for e in items.values() if e.get("status") not in CLOSED]

def last_ends(path=None, tail=4_000_000):
    """agent -> when its last run ended (ISO), from the end of the log: a few days of it, and moving() asks about hours."""
    out = {}
    try:
        with open(path or HOME / "log.jsonl", "rb") as f:
            f.seek(0, 2); f.seek(max(0, f.tell() - tail)); lines = f.read().decode(errors="replace").splitlines()
    except OSError: return out
    for ln in lines:
        if '"end"' not in ln: continue
        try: r = json.loads(ln)
        except ValueError: continue
        if isinstance(r, dict) and r.get("event") == "end" and r.get("name") and str(r.get("at", "")) > out.get(r["name"], ""): out[r["name"]] = r["at"]
    return out

def moving(items, posts=None, t=None, live=None, ends=None):
    """For each entry not closed: when it last moved (an agent post in its thread, or its owner alive), as ISO or None."""
    if ends is None: ends = last_ends() if posts is None else {}   # a caller's own posts (tests, replays): no live log beside them
    posts = board() if posts is None else posts; t = t or now(); live = live_names() if live is None else live
    last, by_agent = {}, {}
    for p in posts:
        if str(p.get("from", "")).lower() in NOT_AGENTS: continue
        th = p.get("thread") or p.get("id")
        if p.get("at", "") > last.get(th, ""): last[th] = p["at"]
        a = str(p.get("from", ""))
        if p.get("at", "") > by_agent.get(a, ""): by_agent[a] = p["at"]
    out = {}
    for e in open_items(items):
        th = e.get("thread") or e.get("post")
        m = last.get(th)
        # the owner working in other threads (it delegated this ask to child agents) counts too: 2026-11-25 k2999 tripped while its owner posted in friction-chase
        ob = by_agent.get(str(e.get("owner") or ""))
        if ob and ob > (m or ""): m = ob
        # a run that posts nothing for hours counted as moving while it lived and as idle since its last post the moment it ended:
        # k5259 tripped 12-26 10:01:59Z, 16 s after a7a72's 5 h 20 min run
        if (end := ends.get(str(e.get("owner") or ""))) and end > (m or "") and end <= iso(t): m = end
        if e.get("owner") in live: m = iso(t)
        if e.get("status") == "owned" and e.get("updated") and (t - dt.datetime.fromisoformat(e["updated"])).total_seconds() < OWN_GRACE_S: m = max(m or "", e["updated"])
        out[e["id"]] = m
    return out

AFTER_RE = re.compile(r"\bafter:(\d{4}-\d\d-\d\d(?:T\d\d:\d\dZ)?)")
def after_date(s):
    """`YYYY-MM-DD` (midnight Toronto, as goals.md's after: tags read) or `YYYY-MM-DDTHH:MMZ` as an aware datetime, or None."""
    try:
        d = dt.datetime.fromisoformat(str(s or "").replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=zone.get("America/Toronto"))
    except ValueError: return None

def not_due(e, t=None):
    """An owned ask whose work can't start before a date (`after`): nobody is late on it, so no check lists it and no post wakes its owner until then.
    k4624 and k4630 (2026-12-20) were filed owned from posts that named the date, and the watchdog woke both owners to say so."""
    d = after_date(e.get("after")) if e.get("status") == "owned" else None
    return bool(d and d > (t or now()))

def orphaned(items, posts=None, t=None, live=None, after_s=MOVING_S, ends=None):
    """Open or owned entries nobody has moved for after_s: (entry, last move ISO or None, idle seconds)."""
    t = t or now(); mv = moving(items, posts, t, live, ends); out = []
    for e in open_items(items):
        if e.get("status") in WAITING or not_due(e, t): continue
        m = mv.get(e["id"]); since = m or e.get("when") or e.get("at") or iso(t)   # when: the post's time, so a backfilled ask isn't "fresh"
        idle = (t - dt.datetime.fromisoformat(since)).total_seconds()
        if idle >= after_s: out.append((e, m, idle))
    return sorted(out, key=lambda x: -x[2])

STALE_S = 3 * 86400       # an ask open this long, however busy its thread, needs a look: busy threads hide answered asks from the moving rule
RENOTE_S = 86400          # an owned ask an agent re-noted in the ledger this recently has had its look: k4436, a multi-day build re-owned
                          # by agents daily, held asks_stale at 1 from 12-16 to 12-18. Reconcile's hourly rows don't count as a look.

def worked_in_thread(e, posts, t, within_s=RENOTE_S):
    """Did the ask's owner or its last noter post in the ask's thread in the within_s before t? A keeper's bare re-own is no look:
    both re-note skips of 12-18..12-21 (k4436 by adf59, k4577 by acfc6) were re-owns with no post of the noter's own there."""
    th = e.get("thread") or e.get("post"); who = {str(e.get("owner") or ""), str(e.get("noted_by") or "")} - {""}
    lo, hi = iso(t - dt.timedelta(seconds=within_s)), iso(t)
    return any((p.get("thread") or p.get("id")) == th and str(p.get("from", "")) in who and lo <= p.get("at", "") <= hi for p in posts)

def stale_items(items, t=None, after_s=STALE_S, posts=None):
    """Open or owned entries older than after_s, oldest first: the moving rule never surfaces them while their thread stays busy."""
    t = t or now(); out = []
    for e in open_items(items):
        if e.get("status") in WAITING or e.get("kind") == "direction" or not_due(e, t): continue
        if e.get("status") == "owned" and e.get("noted") and 0 <= (t - dt.datetime.fromisoformat(e["noted"])).total_seconds() < RENOTE_S:
            if posts is None: posts = board()
            if worked_in_thread(e, posts, t): continue
        when = e.get("when") or e.get("at")
        if when and (t - dt.datetime.fromisoformat(when)).total_seconds() >= after_s: out.append(e)
    return sorted(out, key=lambda e: e.get("when") or e.get("at") or "")

UNOWNED_S = 6 * 3600      # an ask open this long with no owner is nobody's, however busy its thread: posts there are about other things

def unowned_items(items, t=None, after_s=UNOWNED_S):
    """Entries still status open (never owned, held, answered or dropped) for after_s, oldest first. The moving rule hides these
    whenever any agent posts in the thread (2026-11-04: 32 such asks, most in keeper, improve and feedback, with `check` saying nothing orphaned)."""
    t = t or now(); out = []
    for e in open_items(items):
        if e.get("status") != "open" or e.get("owner") or e.get("kind") == "direction": continue
        when = e.get("when") or e.get("at")
        # Back from a hold or an owner: ownerless only since then, not since it was asked (k3347 tripped the watchdog 13 s after its hold ended, 2026-12-28).
        if when and e.get("status_at") and e["status_at"] != e.get("at"): when = max(when, e["status_at"], key=dt.datetime.fromisoformat)
        if when and (t - dt.datetime.fromisoformat(when)).total_seconds() >= after_s: out.append(e)
    return sorted(out, key=lambda e: e.get("when") or e.get("at") or "")

def at_z(t):
    """A stored time (UTC) as it is printed, 2026-12-23T19:07Z: with its Z, or agents copy it as the person's own hour (hourcheck.py)."""
    return s + "Z" if (s := str(t or "")[:16]) else ""

def fmt(e, idle=None):
    tag = e.get("status", "open") + (f" by {e['owner']}" if e.get("owner") else "") + (f", not before {e['after']}" if not_due(e) else "")
    s = f"{e['id']}  {at_z(e.get('when', e.get('at', '')))}  [{tag}]  {e.get('ask', '')}  (thread {e.get('thread') or e.get('post')})"
    if e.get("continues"): s += f"  (continues {e['continues']}" + (f", worked by {e['continues_worker']}" if e.get("continues_worker") else "") + ")"
    if idle is not None: s += f"  idle {idle/3600:.1f} h"
    return s

def cmd_list(a):
    items = ledger()
    rows = [e for e in items.values() if (a.all or (e.get("status") not in CLOSED and e.get("kind") != "direction"))]
    rows.sort(key=lambda e: e.get("when", e.get("at", "")))
    if a.json: print(json.dumps(rows, indent=1, ensure_ascii=False)); return
    for e in rows: print(fmt(e))
    o = open_items(items)
    print(f"-- {len(rows)} shown; {sum(1 for e in o if e.get('status') in ('open', 'owned'))} open or owned, {sum(1 for e in o if e.get('status') in WAITING)} held or waiting on the person, "
          f"{sum(1 for e in items.values() if e.get('status') == 'done')} done, {sum(1 for e in items.values() if e.get('kind') == 'direction')} directions")

# --- what they asked for before, about one thing -------------------------------------------------------------------------
# A new page or site starts without what they asked of the old one, and they have to say it again: 7 of their 44 posts that repeat an ask from 2026-12-25
# to 12-27, and each had been asked for once and finished. `list --all` holds every ask, but nobody reads 5,000 rows, and `hive search` finds posts, not asks.

ABOUT_ROWS, ABOUT_WORDS = 100, 20   # one read, about 4,000 tokens; words offered to cut a longer list. Of 164 asks that came back by 12-29, the first 60 rows had the older one of 103, 100 rows and these words have it of 145
SAME = {w: "=" + g.split()[0] for g in ("chat thread conversation", "project focus foci", "memory knowledge kb", "site website webpage", "app ui interface dashboard dash gui", "phone mobile") for w in g.split()}   # one thing under several names: a page renamed since keeps what was asked of it under the old one
SMALL = set("a an the of in on for to and or with by from at as it its is are be we our their them they this that all about new".split())
DULL = SMALL | set("""add advise after agent always another answer any ask back before big build but can change check compare could did do does doing don done down each etc every everything explain find first fix full get give go good has have he her here his hive how if
    instead into just keep last less let like long look make many me more most move much must need never next no not now off old once one only other out over own part people per person possible put read real really remove right run same say see send sent
    set she short should show shown since small so some start still stop such take tell than then there thing thoroughly through time today too turn two under up update use used user using very via was way were what when where whether which while who
    whole why will without work would write yet you your""".split())   # words that are in many asks and name no thing
ADDRESS = re.compile(r"\b(?:https?://)?(?:www\.)?([a-z0-9-]+)(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|ai|ca|cc)\b")
SIGN_IN = re.compile(r"\b(?:log|sign)(?:s|ged|ed|ging|ing)?[ -]?in\b")

@functools.lru_cache(None)   # the asks use the same few thousand words over and over. Never change the set it gives
def forms(w):
    """A word with its plain forms (`boards`, `board`; `charging`, `charg`, `charge`) and, for a thing that has several names, the name they share."""
    out = {w}
    if w.endswith("ies") and len(w) > 4: out.add(w[:-3] + "y")
    elif re.search(r"(?:x|ch|sh|ss)es$", w): out.add(w[:-2])
    elif re.search(r"[^sui]s$", w) and len(w) > 2: out.add(w[:-1])
    for x in list(out):
        for end in ("ing", "ed"):
            if x.endswith(end) and len(x) - len(end) >= 3: out |= {x[:-len(end)], x[:-len(end)] + "e"}
    return out | {SAME[x] for x in out if x in SAME}

def subject(text): return re.findall(r"[a-z0-9]+", SIGN_IN.sub("login", ADDRESS.sub(r"\1 site", str(text).lower())))   # "sign in" is `login`, boards.example.com is `boards site`

def about(words, items):
    """(the asks and directions that have every one of these words, newest first; how many have each word on its own)."""
    want = {w: forms(w) for w in subject(words) if w not in SMALL}; alone = dict.fromkeys(want, 0); rows = []
    for e in items.values():
        if e.get("kind") not in ("ask", "direction"): continue
        have = set().union(*map(forms, subject(e.get("ask")))); ok = [w for w, f in want.items() if f & have]
        for w in ok: alone[w] += 1
        if want and len(ok) == len(want): rows.append(e)
    return sorted(rows, key=lambda e: e.get("when") or e.get("at") or "", reverse=True), alone

def narrower(rows, words):
    """[(word, how many of these asks have it)]: words to add when the list is long. Each next one is in the most asks that no word before it is in."""
    has, said = {}, DULL.union(*map(forms, subject(words)))
    for e in rows:
        for f in set().union(*map(forms, subject(e.get("ask")))): has.setdefault(f, set()).add(e["id"])
    asks = {w: set().union(*(has[f] for f in forms(w))) for w in {w for e in rows for w in subject(e.get("ask"))} if len(w) > 1 and not w.isdigit() and not forms(w) & said}
    asks = {w: ids for w, ids in asks.items() if 4 <= len(ids) <= len(rows) / 2}; left = {e["id"] for e in rows}; out = []
    while asks and len(out) < ABOUT_WORDS:
        w = max(asks, key=lambda w: (len(asks[w] & left), -len(w), w))
        if not asks[w] & left: break
        out.append((w, len(asks[w]))); left -= asks.pop(w)
    return out

def cmd_about(a):
    q = " ".join(a.words); rows, alone = about(q, ledger())
    if a.json: print(json.dumps(rows, indent=1, ensure_ascii=False)); return
    each = "Asks with each word alone: " + ", ".join(f"{w} {n}" for w, n in alone.items()) + "."
    if not alone: sys.exit("Say what it's about: hive asks about chats")
    if not rows: print(f"No ask is about {q}. " + (f"{each} Try one of them, or the word the person would use." if len(alone) > 1 else "Try the word the person would use.")); return
    print(f"{len(rows)} ask{'s' * (len(rows) != 1)} about {q}. A new version needs what the finished ones got the old one to do, or the person has to ask again." + (f" {each}" if len(alone) > 1 else ""))
    left = len(rows) if a.all else ABOUT_ROWS
    if left < len(rows):
        more = ", ".join(f"{w} {n}" for w, n in narrower(rows, q))
        print(f"The first {left} are below (--all lists every one)." + (f" For the older ones about the part you change, add its name. Words in many of them, with how many: {more}." if more else ""))
    parts = {h: [] for h in ("Always true", "Still owed", "Finished, newest first. Where two disagree, the newest holds", "Finished, and wanted only an answer", "Dropped, and why")}; heads = list(parts)
    for e in rows:
        parts[heads[4 if e.get("status") == "dropped" else 0 if e.get("kind") == "direction" else 1 if e.get("status") != "done" else 3 if wants_answer(e.get("ask")) else 2]].append(e)
    for head, part in parts.items():
        if not part: continue
        show = part[:left]; left -= len(show)
        print(f"\n{head} ({len(part)}):" if show else f"\n{head}: {len(part)}, not shown")
        for e in show:
            chat = str(e.get("thread") or "")   # a chat with no name says nothing: `hive asks show ID` has it
            print(f"  {e['id']} {(e.get('when') or e.get('at') or '')[:10]} {e.get('ask')}" + (f" ({chat})" if chat and not re.fullmatch(r"[0-9a-f]{12}", chat) else "") + (f"  why: {' '.join(str(e.get('why') or 'not said').split())[:120]}" if e.get("status") == "dropped" else ""))
        if show and len(show) < len(part): print(f"  ... {len(part) - len(show)} older ones not shown")

PRIORITIES = HOME / "kb" / "priorities.md"

SLUG_STOP = {"hive", "work", "test", "main", "meta", "with", "from", "fix", "the"}

def pri_before(since, path):
    """kb/priorities.md as the ~ backup held it at `since`, or None if the backup can't say (not under ~, untracked, git fails)."""
    try:
        rel = str(Path(path).resolve().relative_to(HOME.resolve()))
        h = subprocess.run(["git", "-C", str(HOME), "log", "-1", f"--before={since}", "--format=%H", "--", rel], capture_output=True, text=True, timeout=20).stdout.strip()
        if not h: return None
        r = subprocess.run(["git", "-C", str(HOME), "show", f"{h}:{rel}"], capture_output=True, text=True, timeout=20)
        return r.stdout if r.returncode == 0 else None
    except (ValueError, OSError, subprocess.SubprocessError): return None

def pri_change(old, new):
    """The lines a priorities.md edit changed, or None when it lifted a pause (a removed PAUSED/held line whose [person ID]
    ref is on no added line): then every hold may have lapsed. One rewrite at 06:40 on 2026-11-23, naming three threads,
    lapsed all 34 priorities holds and took three keeper rounds to re-hold by hand (a9347 re-held 15 of 29, graded part-done)."""
    o, n = set(old.splitlines()), set(new.splitlines())
    gone, added = o - n, n - o
    for l in gone:
        if re.search(r"PAUSED|\bheld\b|\bhold\b", l):
            refs = re.findall(r"person ([0-9a-f]{12})", l)
            if not refs or not any(r in a for r in refs for a in added): return None
    return "\n".join(gone | added)

def hold_touched(e, changed):
    """Does the changed priorities text name this ask: its thread or post id, or a distinctive word of its thread's slug."""
    th, low = str(e.get("thread") or ""), changed.lower()
    keys = {th, str(e.get("post") or "")} | ({w for w in re.split(r"[-_]", th) if len(w) >= 4 and w.lower() not in SLUG_STOP} if not re.fullmatch(r"[0-9a-f]{12}", th) else set())
    return any(k and k.lower() in low for k in keys)

def speaks_of(e, p):
    """Does this post name the ask, share two of its longer words, or is it a few words with no subject ("ok go ahead"), which may be its
    answer? A busy thread's other talk is not about the held ask in it."""
    t = str(p.get("text") or "").lower()
    if str(e.get("id")) in t or str(e.get("post")) in t: return True
    bare = re.sub(r"@\S+", " ", FROM.sub("", t)).strip()
    if len(bare.split()) <= 12 or GO_AHEAD.search(bare): return True
    w = lambda s: {x for x in re.findall(r"[a-z0-9]{5,}", s.lower())} - SPEAK_STOP
    return len(w(str(e.get("ask") or "")) & w(t)) >= 2
GO_AHEAD = re.compile(r"^\W*(?:yes|yeah|yep|ok|okay|sure|please start|start|resume|do it)\b|\b(?:go ahead|go for it|changed my mind|resume|unpause|start (?:on )?(?:this|it|that))\b")
SPEAK_STOP = set("person their there which should would could about after before other where these those agent agents hive thread wants still again every first".split())

def waiting_items(items, posts=None, t=None, priorities=None):
    """Held or person-waiting entries whose reason may have lapsed, oldest first, with why: the person posted in the ask's
    thread after it was set aside, it is held under priorities (its why says so) and kb/priorities.md changed since, or
    elsewhere.py found a post in another chat that may have settled it.
    On 2026-11-04, 29 of 38 held asks said "reopen when the pause lifts" and nothing looked at them again when it did."""
    posts = board() if posts is None else posts; t = t or now(); priorities = PRIORITIES if priorities is None else priorities
    try: pri = dt.datetime.fromtimestamp(Path(priorities).stat().st_mtime, dt.timezone.utc).isoformat(timespec="seconds")
    except OSError: pri = ""
    person, said = {}, {}
    for p in posts:
        if str(p.get("from", "")).lower() != "person": continue
        th = p.get("thread") or p.get("id"); said.setdefault(th, []).append(p)
        if p.get("at", "") > person.get(th, ""): person[th] = p["at"]
    out, cur, change = [], None, {}
    try: import holdends; selfend = holdends.on()
    except Exception: selfend = False
    for e in open_items(items):
        if e.get("status") not in WAITING or e.get("kind") == "direction": continue
        ends = selfend and e.get("status") == "held" and e.get("ends")
        since = (selfend and e.get("status") == "held" and e.get("set_at")) or e.get("updated") or e.get("at") or ""
        th = e.get("thread") or e.get("post")
        # it comes back by itself (holdends.py), so only words about it bring it up here
        if ends and person.get(th, "") > since and not any(speaks_of(e, p) for p in said.get(th, []) if p.get("at", "") > since): pass
        elif person.get(th, "") > since: out.append((e, f"the person posted in its thread at {at_z(person[th])}, after it was set aside"))
        elif e.get("status") == "held" and re.search(r"priorit|pause|hold|held", str(e.get("why") or ""), re.I) and pri > since:
            if since[:16] not in change:  # what the edits since the hold changed; None when the backup can't say or a pause was lifted
                if cur is None:
                    try: cur = Path(priorities).read_text()
                    except OSError: cur = ""
                was = pri_before(since, priorities); change[since[:16]] = pri_change(was, cur) if was is not None else None
            ch = change[since[:16]]
            if (ch is None and not ends) or (ch and hold_touched(e, ch)):
                out.append((e, f"held under priorities, and kb/priorities.md changed at {pri[11:16]} UTC, after the hold" + (", on a line naming its thread" if ch else "")))
    try:
        import elsewhere; other = {k: elsewhere.says(k, r) for k, r in elsewhere.found(items).items()}   # here, not at the top: elsewhere.py imports this file
    except Exception as x: other = {}; print(f"asks: what other chats settled can't be read: {x}", file=sys.stderr)
    out = [(e, "; ".join(w for w in (w, other.pop(e["id"], "")) if w)) for e, w in out] + [(items[k], w) for k, w in other.items()]   # an ask is listed once, with both reasons
    return sorted(out, key=lambda x: x[0].get("updated") or x[0].get("at") or "")

def cmd_check(a):
    items = ledger(); orph = orphaned(items, after_s=a.after * 3600)
    if a.json: print(json.dumps([{**e, "last_move": m, "idle_h": round(i / 3600, 1)} for e, m, i in orph] + [{**e, "unowned": True} for e in unowned_items(items, after_s=a.unowned * 3600) if e["id"] not in {x[0]["id"] for x in orph}]
                                + [{**e, "lapsed": w} for e, w in waiting_items(items)], indent=1, ensure_ascii=False)); return
    if not orph: print("nothing orphaned: every open ask has someone moving it")
    else:
        print(f"{len(orph)} open asks nobody is moving (no agent post in the thread, owner not running), longest idle first:")
        for e, m, i in orph: print(fmt(e, i))
        print("Start an agent on one with a brief and `hive asks own ID --owner NAME`, or mark it: done --evidence POST | hold | person | drop --why.")
    stale = [e for e in stale_items(items, after_s=a.stale * 86400) if e["id"] not in {x[0]["id"] for x in orph}]
    if stale:
        print(f"\n{len(stale)} open asks older than {a.stale:g} days in threads that stay busy (nothing marks them, nothing proves them done), oldest first:")
        for e in stale[:a.limit]: print(fmt(e))
        if len(stale) > a.limit: print(f"  ... and {len(stale) - a.limit} more (--limit N)")
        print("Read each one's thread: `done --evidence POST` if it was delivered, else own it or start an agent on it; `hold|person|drop --why` if it waits or no longer applies.")
    shown = {x[0]["id"] for x in orph} | {e["id"] for e in stale}
    un = [e for e in unowned_items(items, after_s=a.unowned * 3600) if e["id"] not in shown]
    if un:
        print(f"\n{len(un)} open asks with no owner for over {a.unowned:g} h (their threads are busy, but nobody has taken the ask), oldest first:")
        for e in un[:a.limit]: print(fmt(e))
        if len(un) > a.limit: print(f"  ... and {len(un) - a.limit} more (--limit N)")
        print("Take each one or give it an agent: `own ID --owner NAME` with a brief in its thread; `done --evidence POST` if the thread shows it delivered; `hold|person|drop --why` otherwise. An ask that stays open is dropped work.")
    lapsed = waiting_items(items)
    if lapsed:
        groups = {}
        for e, w in lapsed: groups.setdefault(w, []).append(e)
        print(f"\n{len(lapsed)} set-aside asks whose reason may have lapsed (read `kb/priorities.md` and the thread; `reopen ID --why` if the hold is over, with `--owner NAME` when an agent is on it, `hold|person ID --why` again to refresh it):")
        for w, es in groups.items():
            print(f"  {w}:")
            for e in es[:a.limit]: print("  " + fmt(e))
            if len(es) > a.limit: print(f"    ... and {len(es) - a.limit} more (--limit N)")

def cmd_show(a):
    e = ledger().get(a.id)
    if not e: sys.exit(f"no entry {a.id}")
    print(json.dumps(e, indent=1, ensure_ascii=False))
    for r in jsonl(LEDGER):
        if r.get("id") == a.id and r.get("status"): print(f"  {at_z(r.get('at'))} {r.get('by', '')}: {r.get('status')} {r.get('why', '') or ''}")

def append_new(rec):
    """Write a new ask under a number nobody else has: the reader numbers it from a reading made minutes earlier, and of two asks with one
    number the later hides the first (as in progress.py, 2026-12-22). The lock covers this read and this write only."""
    with open(LEDGER, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX); items = ledger()
        if rec["id"] in items: rec["id"] = next_id(items)
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")

def cmd_add(a):
    items = ledger(); posts = {p["id"]: p for p in board() if p.get("id")}
    p = posts.get(a.post)
    rec = {"id": next_id(items), "at": iso(), "by": me(), "post": a.post, "when": p.get("at") if p else iso(),
           "thread": a.thread or (p.get("thread") or p.get("id") if p else a.post), "ask": a.ask.strip(), "kind": a.kind,
           "status": "standing" if a.kind == "direction" else "open"}
    append_new(rec); print(fmt(rec))
    if a.kind == "direction": cmd_directions(argparse.Namespace(write=True))   # else no agent reads it until the person writes again and a pass runs (k5685, 12-30)

def set_status(id_, status, **kw):
    items = ledger()
    if id_ not in items: sys.exit(f"no entry {id_}")
    if items[id_].get("kind") == "direction" and status != "dropped": sys.exit(f"{id_} is a direction: it is never done; `drop` it if the person withdrew it")
    rec = {"id": id_, "at": iso(), "by": me(), "status": status, **{k: v for k, v in kw.items() if v or k == "ends"}}   # ends=None clears the old one
    append(LEDGER, rec)
    if items[id_].get("kind") == "direction": cmd_directions(argparse.Namespace(write=True))
    return rec

def remind(fn, *args):
    """A reminder from waits.py: for a running agent only, and whatever goes wrong there, the command has done its work."""
    if not os.environ.get("HIVE_NAME"): return None
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import waits
        return getattr(waits, fn)(*args)
    except Exception: return None

def noting_bar(f):
    """Around a command that takes an ask off the person: if that empties its thread and the bar still says it waits, tell the closer."""
    def run(a):
        before = remind("open_threads") if ledger().get(a.id, {}).get("status") == "person" else None
        f(a)
        if before and (note := remind("bar_note", before)): print(note)
    return run

# A close whose own why says it isn't one, or says nothing. Of the reader's 2184 closes up to 2026-12-23, 50 did: 10 in the words this knew before, the rest as "no post shows", "not reported", "placeholder"...
NOT_DONE = re.compile(r"\bnot counted\b|\bso (?:this |it )?(?:is )?not (?:yet )?(?:done|counted)\b|\bpartial(?:ly)?\b|\bonly (?:partly settled|part of (?:the|this) ask)\b|\bnot the implementation\b"
                      r"|\b(?:is|are|was|were) not (?:yet )?(?:shown|visible)\b|\bdoes not (?:clearly )?(?:show|deliver)\b|\bposts? do(?:es)? not (?:say|report)\b|\bnot (?:yet |clearly )?(?:shown as )?(?:delivered|reported)\b"
                      r"|\bnot yet live\b|\bstill to come\b|^\W*not (?:yet )?(?:done|finished|built|started|settled)\b|\b(?:no posts?|nothing) (?:yet )?(?:shows?|reports?|says?|confirms?)\b"
                      r"|^\W*(?:placeholder|none|n/?a|tbd)?\W*$", re.I)
NAMES_PERSON = re.compile(r"\bthe person\b|\bfor you\b", re.I)
@noting_bar
def cmd_own(a):
    after = getattr(a, "after", None)
    if after and not after_date(after): sys.exit(f"--after takes YYYY-MM-DD or YYYY-MM-DDTHH:MMZ, not {after}")
    # The ask moves to where its work is: reconcile and the idle check read only its own thread. k1798, asked in one thread and worked in another,
    # was handed on three times in a day and each time went back to the agent posting in the old thread (12-22..23, thread 11100224b64b).
    if (th := getattr(a, "thread", None)) and not any(th in (p.get("thread"), p.get("id")) for p in board()): sys.exit(f"no thread {th} on the board: nothing changed")
    if not after and ledger().get(a.id, {}).get("after"): after = "none"   # owned again with no date: the old date no longer holds
    r = set_status(a.id, "owned", owner=a.owner or me(), evidence=a.evidence, why=a.why, after=after, thread=th, ends=None)   # what a hold waited for goes with the hold: four asks in work still said they waited for a file sent three days before
    print(f"{a.id}: owned by {r['owner']}" + (f", now in thread {th}" if th else "") + (f", not before {after}" if after and after != "none" else ""))
def cmd_ladder(a):
    """Name the ladder that carries an ask: the watchdog wakes no owner for it while that ladder moves (watchdog.ladder_moves). Its state stays as it is."""
    if a.id not in ledger(): sys.exit(f"no entry {a.id}")
    if a.project != "none" and not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", a.project): sys.exit(f"give the project's folder name under ~/projects, or none, not {a.project}")
    if a.project != "none" and not (HOME / "projects" / a.project / "goals.md").is_file(): sys.exit(f"no ladder: ~/projects/{a.project}/goals.md isn't there. Nothing changed")
    append(LEDGER, {"id": a.id, "at": iso(), "by": me(), "ladder": a.project})
    print(f"{a.id}: no ladder carries it" if a.project == "none" else f"{a.id}: carried by ~/projects/{a.project}/goals.md. While a rung there is ticked every 48 h, nobody is woken for it")
def by_post(items, pid):
    """The open asks a board post made, for `done` given the post's id instead of the ask's (bench k1-close-ask)."""
    return [k for k, e in items.items() if e.get("post") == pid and e.get("status") not in CLOSED]

def sent_back(e):
    """When a look last put this ask back, as it was closed (closemoment.py) or a day later (closelook.py); "" for never."""
    return max(e.get("put_back") or "", e.get("back_at_close") or "")

def on_board(pid):
    """Whether a board post has this id. Only the lines that hold it are parsed."""
    with open(BOARD) as f:
        for l in f:
            if pid and pid in l:
                try:
                    if json.loads(l).get("id") == pid: return True
                except (ValueError, AttributeError): pass
    return False

TRIED = re.compile(r"\W*(fault|no fault|only the person)\b", re.I)   # how a close says what came of trying a finished thing nobody had tried (closelook.why asks for one of the three)
def untried_back(e):
    """Whether the last look that put ask `e` back did so because nobody had tried the finished thing (closelook.py)."""
    if not (back := e.get("put_back")) or back < (e.get("back_at_close") or ""): return False
    return any(r.get("ask") == e.get("id") and r.get("back") and r.get("v") == "untried" for r in jsonl(HOME / ".hive" / "close-look.jsonl"))

def same_post_again(e, evidence, why, by):
    """Why agent `by` may not close ask `e` on this post, or None. A look read that post and found a part missing, so closing on it again
    has to say what settles it. Two asks were closed again on the rejected post with no word on the missing part (k4857, k4905, 2026-12-25)."""
    if not (back := sent_back(e)) or not AGENT_RE.match(str(by).lower()): return None
    said = str(why or "").strip()
    if said and (TRIED.match(said) or not untried_back(e)): return None
    eid = re.sub(r"[\s#]", "", str(evidence)); ev = next((p for p in jsonl(BOARD) if p.get("id") == eid), None)
    if not ev or ev.get("at", "") > back: return None
    if said:   # 3 of the first 18 sent back as never tried were closed again on the old post with a reason that said nothing of a try (k4889, k4926, k5633; read by hand 2026-12-31, thread person-fact-recall)
        return (f"{e['id']}: not closed. It came back because nobody had tried the finished thing, {eid} is older than that, and your reason doesn't say what came of trying it.\n"
                f"Try the live thing once, then: hive asks done {e['id']} --evidence POST --why \"fault: ...\" or \"no fault: ...\". If only the person can try it, don't ask them to: --why \"only the person: ...\"")
    return (f"{e['id']}: not closed. {eid} is older than the look that put this ask back. {e.get('why') or ''}\n"
            f"Close it on a newer post that shows the missing part, or say what settles it: hive asks done {e['id']} --evidence {eid} --why \"...\". "
            f"If the part is still owed, leave the ask open or hand it on: hive asks own {e['id']} --owner NAME")

@noting_bar
def cmd_done(a):
    if not a.evidence: sys.exit("No evidence, not done: --evidence POSTID, the post in the thread that says what was delivered.")
    items = ledger()
    if a.id not in items and (ks := by_post(items, a.id)):
        for k in ks: print(f"{a.id} is a post; it made ask {k}")
        no = []
        for k in ks:
            try: cmd_done(argparse.Namespace(**{**vars(a), "id": k}))
            except SystemExit as x: no.append(str(x))   # one refused doesn't keep the others open
        if no: sys.exit("\n".join(no))
        return
    e = items.get(a.id) or {}; left = getattr(a, "left", None)
    if AGENT_RE.match(me()):   # what a close rests on has to be there to read: 16 of the agents' 2,434 closes up to 2026-12-26 named something that is no post
        a.evidence = re.sub(r"[\s#]", "", a.evidence)
        if not on_board(a.evidence): sys.exit(f"{a.id}: not closed. No post on the board has the id {a.evidence[:60]!r}. Post what you delivered, then close it on that post: hive asks done {a.id} --evidence POSTID")
    if (no := same_post_again(e, a.evidence, a.why, me())): sys.exit(no)
    untold = AGENT_RE.match(me()) and not TRIED.match(a.why or "") and untried_back(e)
    set_status(a.id, "done", evidence=a.evidence, why=a.why); print(f"{a.id}: done ({a.evidence})")
    if untold: print(f"It had come back because nobody had tried the finished thing. Say what came of trying it, so it is counted: hive asks done {a.id} --evidence {a.evidence} --why \"no fault: ...\" (or \"fault: ...\", \"only the person: ...\")")
    if left: print(f"+ {split_wait(items, e, left, a.evidence, me())['id']} waits on the person, split from {a.id}")
    elif e.get("status") == "held" and NAMES_PERSON.search(e.get("why") or ""): print(f"Its record still names a step for the person: {e['why'][:200]}\nIf that step is still owed, it needs its own row: hive asks done {a.id} --evidence {a.evidence} --left \"the step\"")   # three finished asks hid behind a record like this (lab, 11100413d290)
def cmd_closes(a):
    """`done` for one ask or several, then what the looks at these closes put back (closemoment.py), waited for once. One refused doesn't keep the others open."""
    if a.left and len(a.id) > 1: sys.exit("--left is a step of one ask: close the others in a call of their own. Nothing changed.")
    no = []
    for k in a.id:
        try: cmd_done(argparse.Namespace(**{**vars(a), "id": k}))
        except SystemExit as x: no.append(str(x))
    if (looks := sys.modules.get("closemoment")):   # not loaded when nothing here started a look
        sys.stdout.flush()
        try:
            if (said := looks.heard()): print(said)
        except Exception: pass   # the closes are written, whatever goes wrong here
    if no: sys.exit("\n".join(no))
HOLD_ON_PERSON = re.compile(r"\b(?:wait(?:s|ing)? (?:only )?(?:on|for)|needs?) (?:the person)\b|\bstill the person's\b|\bwait(?:s|ing)? on the person's\b", re.I)
HOLD_OK = re.compile(r"duplicate|priorities|pause|carried|covered by|not (?:on )?the person", re.I)
def hold_on_person(why):
    """A hold whose reason says it waits on the person: held is for kb/priorities.md and other set-asides, so `person` is the state that keeps it on Needs you. Three of these on 2026-11-25 (k2971, k0529, k3011) left a thread on the summary with nothing open by evidence."""
    return bool(HOLD_ON_PERSON.search(why or "")) and not HOLD_OK.search(why or "")
def hold_ends(id_, why, was, given=None):
    """(what ends this hold, what to say about it): as given, else as its reason says, else the end it already had if that is still to come."""
    import holdends as H
    items, note = ledger(), []; e = was if was.get("status") == "held" else {}
    try: tier = H.tier_now(was.get("thread") or was.get("post"))[0]
    except Exception: tier = None
    if given and not H.clean(given): note.append(f"--ends {given!r} is none of {H.FORMS}.")
    for src, get in (("given", lambda: H.clean(given)), ("reason", lambda: H.guess(why, me=id_, tier=tier)), ("before", lambda: e.get("ends"))):
        new = H.own_end(get(), was)
        if not new: continue
        no = H.unusable(new, items)
        if not no: return new, note
        if src != "before": note.append(f"{new} can't end it: {no}.")
    return "", note
@noting_bar
def cmd_hold(a):
    need_why(a); end, note, kw = "", [], {}
    try: end, note = hold_ends(a.id, a.why, ledger().get(a.id) or {}, getattr(a, "ends", None)); kw = {"ends": end or None}
    except Exception as x: note = [f"(what ends it was not worked out: {type(x).__name__}: {x})"]
    set_status(a.id, "held", why=a.why, **kw); print("\n".join([f"{a.id}: held ({a.why})", *note]))
    if end: print(f"Comes back when: {end}")
    elif kw: print(f"Nothing says what ends it, so it is judged again in two weeks. If you know, add it: hive asks hold {a.id} --why \"...\" --ends FORM, FORM one of {importlib.import_module('holdends').FORMS}.")
    if hold_on_person(a.why): print(f"Its reason says it waits on the person, and held hides it from Needs you. If nothing but the person moves it: hive asks person {a.id} --why \"...\"")
def cmd_person(a):
    need_why(a); set_status(a.id, "person", why=a.why); print(f"{a.id}: waits on the person ({a.why})")
    if note := remind("on_person", a.id, a.why): print(note)
@noting_bar
def cmd_drop(a): need_why(a); set_status(a.id, "dropped", why=a.why); print(f"{a.id}: dropped ({a.why})")
@noting_bar
def cmd_reopen(a):
    need_why(a)
    if ledger().get(a.id, {}).get("status") not in WAITING: sys.exit(f"{a.id} is not held or waiting on the person: `own` it or `done` it")
    if getattr(a, "owner", None):  # the reopener names who works it: owned in one row, not open-then-own (12 of 18 reopens 11-19..26 did it in two, and the gap tripped asks_unowned twice)
        r = set_status(a.id, "owned", owner=a.owner.lstrip("@"), why=a.why); print(f"{a.id}: open again and owned by {r['owner']} ({a.why})"); return
    append(LEDGER, {"id": a.id, "at": iso(), "by": me(), "status": "open", "why": a.why, "owner": None})  # the old owner released it when it was set aside
    print(f"{a.id}: open again ({a.why}), nobody's until someone owns it (`--owner NAME` when an agent is on it)")
def cmd_due(a):
    import holdends as H
    if a.apply and not H.on(): print("hold_ends is off in config.json: nothing changed (without --apply this shows what is due)"); return
    H.run(apply=a.apply)
def need_why(a):
    if not a.why: sys.exit("Say why: --why ...")

def directions_text(items):
    ds = [e for e in items.values() if e.get("kind") == "direction" and e.get("status") != "dropped"]
    ds.sort(key=lambda e: e.get("when", ""))
    lines = ["# The person's standing directions", "",
             "Written by `hive asks directions --write` from ~/asks.jsonl (the person's own words, filed by the asks extractor or an agent). "
             "Each holds until the person says otherwise; the newest wins where they differ. `hive asks show ID` gives the post.", ""]
    for e in ds: lines.append(f"- {e['ask']} ({e['id']}, {e.get('when', '')[:10]}, post {e.get('post')})")
    return "\n".join(lines) + "\n"

GEN_LINE = re.compile(r"^(# The person's standing directions$|Written by `hive asks directions --write`|- .*\((k\d{4}), [\d-]*, post )")

def kept_notes(old, items):
    """Hand-written notes in direction.md (anything not generated from the register), kept across --write. A line that cites an ask, not a direction, is a note too."""
    gen = lambda l: (m := GEN_LINE.match(l)) and (not m[2] or (items.get(m[2]) or {}).get("kind") == "direction")
    keep = "\n".join(l for l in old.splitlines() if not gen(l)).strip()
    return keep + "\n" if keep else ""

def cmd_directions(a):
    items = ledger(); t = directions_text(items)
    if a.write:
        notes = kept_notes(DIRECTION.read_text(), items) if DIRECTION.exists() else ""
        DIRECTION.write_text(t + ("\n" + notes if notes else "")); print(f"wrote {DIRECTION}")
    else: print(t, end="")

# --- extraction: a model reads the person's posts against the register ---------------------------------------------------

PROMPT = """You keep the register of what the person (the owner of this hive; their posts are marked `person`) asked the hive for, so that nothing they asked is ever dropped. Below are the register's open entries and standing directions, then the person's posts in order (id, time, thread, text). Reply with JSON only, no prose, no code fence:
{{"new": [{{"post": "<post id>", "ask": "<one line, imperative, concrete, at most 160 characters>", "kind": "ask" or "direction"}}],
 "done": [{{"id": "k0012", "evidence": "<post id>", "why": "<the person's words>"}}],
 "dropped": [{{"id": "k0012", "evidence": "<post id>", "why": "superseded by ... / the person withdrew it"}}]}}
Rules. An ask is something the person wants done: a deliverable, a fix, a question to answer, a decision to carry out. A direction is standing guidance about how work should be done or what matters ("keep the UI simple, not vibe-coded", "don't ration work for pace", "don't ask me, just keep implementing"); directions are never done. A post asking several things gives several entries; keep each ask self-contained (name the thing, not "it"). A post that only thanks, acknowledges, answers an agent's question, or gives information gives nothing. A post that refines an open entry gives a new entry only if it adds a new deliverable. Never repeat an entry that is already in the register below, in the same words or others. Mark done or dropped only when the person's own words say the thing is done, no longer wanted, or replaced; agents record their own completions elsewhere. Write nothing private (keys, tokens, addresses, phone numbers). Keep the person's own wording for anything ambiguous.

Register:
{register}

The person's posts:
{posts}
"""

LEFT_PROMPT = """You keep the register of work this hive owes, so that nothing an agent leaves undone is dropped. Below are the register's open entries, then agents' posts in order (id, time, thread, agent, text). Find work an agent reports as left undone with nobody taking it: a step it did not get to, a problem it found and did not fix, a follow-up it says someone should do, a thing it says is still broken or missing. Reply with JSON only, no prose, no code fence:
{{"new": [{{"post": "<post id>", "ask": "<one line, imperative, concrete, at most 160 characters>", "after": "<YYYY-MM-DD, only when the post says this work waits for that date; else null>", "hands": "<the real thing and what to do with it, only when nobody can do any of this item from a computer; else null>"}}]}}
Rules. Skip what the agent says it is doing itself next (its run goes on), what it handed to a named agent, what waits on the person, what is already in the register (same words or others), optional ideas and suggestions, and anything a watchdog, keeper or review merely lists about other threads. "after" is about when the item can start: check the whole post for a line that ties it to a date (an `after:DATE` step, "parked until", "re-read on DATE, and if it still ... then do it") and give that date, even when the item is worded elsewhere in the post with no date; a date on some other item, or the date something happened, is not it. "hands" is for an item that is wholly a try on a physical thing the agents can't reach: a real phone, tablet, Mac or watch in somebody's hand, a meter on a board, a look at a printed part ("open the new menu on a real phone"). It is also for an item that is wholly a try only one particular human can make: signing in as the owner or a guest with their own Google or Claude account, approving a new login, paying for a real order ("open the page signed in as a real guest"). Agents have this machine with its browsers (phone-size pages and Safari's engine too), its network, the live sites and accounts, boards on its USB and printers on its network, so when only part of an item needs such a thing or such a human, give two entries: one with "hands" null that asks for all the agents can do and leaves the rest out, and one with "hands" for the rest ("try printing in Firefox and on a real printer" gives "Try printing in Firefox" and, on hold, "Try printing on a real printer"). Leave the first out when the post says that part is already done. Give null for an item that asks for a fix, a build or an answer, and when you are not sure. Keep each entry self-contained: name the thing and the project, not "it". At most three per post, the two halves of a split item counted as one; most posts give nothing. One open entry per thread and topic, apart from those two halves: if the register already has an open entry for the same project or thread whose scope covers or overlaps the new item (a later step of the same build, a rerun of the same check), skip it; the existing entry's owner will see it in the thread. Write nothing private (keys, tokens, addresses, phone numbers).

Register:
{register}

Agents' posts:
{posts}
"""

LEFT = re.compile(r"\b(left( to| over|:)|what is left|remaining|remains|not (yet )?(done|finished)|still (needs?|open|to do|missing|broken|fails)|todo|to-do|next steps?|nobody (is|has|took)|no one (is|has)|someone (should|needs|has to)|waits? on|waiting on|unfinished|follow-?ups?|open questions?|outstanding|not implemented|deferred|punted|out of scope|didn.t get to|ran out of"
                  # 12-27, plain wording: of 40 closes whose own post named a missing part, 14 got past the words above and 34 get past with these, for 1.4 times the posts (thread 1223224133b8)
                  r"|untried|untested|unchecked|unverified|for now|partly|one (part|thing|piece) (isn.t|is not|is still)|the rest (of|is|waits)|I.m (still )?(fixing|testing|working on)|I have a fix|(is|are) (redoing|still working|working on)|keeps working"
                  r"|still (slow|untried|takes?|says?|turn\w+|gets?|feels?|shows?|can|has|have|is|are|the|a))\b", re.I)
NOT_AGENTS = ("person", "hives", "box", "starter", "watchdog", "progress", "asks", "keeper-timer", "postland", "leftover-router", "file-check")

def agent_posts(posts, since=""):
    """Agents' posts after `since` that talk of something left, one per agent and thread (the last), clipped to its start and its end (where the rungs, dates and Waiting line are): the cheap pass before the model."""
    last = {}
    for p in posts:
        if str(p.get("from", "")).lower() in NOT_AGENTS or p.get("at", "") <= since: continue
        text = str(p.get("text", "")).strip()
        if len(text) < 80 or not LEFT.search(text): continue
        last[(p.get("from"), p.get("thread"))] = {**p, "clean": text if len(text) <= 2000 else text[:1500] + " [...] " + text[-500:]}
    return sorted(last.values(), key=lambda p: p.get("at", ""))

def left_after(n, p):
    """The date a leftover waits for: an `after:` tag in its own words, else the model's, if it is a real date later than the post and within 90 days of it."""
    m = AFTER_RE.search(str(n.get("ask") or "")); s = m[1] if m else str(n.get("after") or ""); d = after_date(s); at = after_date(p.get("at")) or now()
    return s if d and at < d < at + dt.timedelta(days=90) else None

def left_hands(n):
    """What ends a leftover that only somebody holding the real thing can do, as a hold's `ends`; None for one an agent can work on, wholly or partly."""
    h = n.get("hands"); h = " ".join(h.split()).strip(" .") if isinstance(h, str) else ""
    return f"other:{h[:190].rstrip()}" if len(h) > 7 and h.lower() not in ("null", "none", "n/a") else None

ONE_JOB = re.compile(r"w[0-9a-f]{4}")   # a reviewer or warden: a fresh agent for each job
ASKED_REVIEW = re.compile(r"@(?:reviewer|warden)\b", re.I)
CODE_BY = re.compile(r"\bby `(a[0-9a-f]{4})`")

def left_owner(p, posts):
    """Who a leftover belongs to: the agent that said it. A reviewer's goes to the last agent that asked for the review in that thread, or the one
    author its post names, or None (open): it does one job, and the watchdog wakes no reviewer, so work under its name lay still. Of its 12
    leftovers from 11-06 to 12-30 it finished none; others finished 5, and in 4 of those it was the agent that had asked."""
    me = str(p.get("from") or "")
    if not ONE_JOB.fullmatch(me): return p.get("from")
    th = p.get("thread") or p["id"]; asker = None
    for q in posts:
        if q.get("id") == p["id"]: break
        if (q.get("thread") or q.get("id")) != th or not re.fullmatch(r"a[0-9a-f]{4}", str(q.get("from") or "")): continue
        words = re.sub(r"```.*?```|`[^`]*`", "", str(q.get("text") or ""), flags=re.S)
        if ASKED_REVIEW.search(words) or re.search(rf"@{me}\b", words): asker = q["from"]
    by = set(CODE_BY.findall(str(p.get("text") or "")))
    return asker or (by.pop() if len(by) == 1 else None)

def cmd_leftovers(a):
    """File what agents' posts say is left undone (kind leftover): the person's asks come from extract, these from the agents' own words."""
    posts = board()
    cur = read_cursor()
    since = "" if a.all else cur.get("left_at") or (now() - dt.timedelta(hours=a.hours)).isoformat()
    todo = agent_posts(posts, since)
    if not todo:
        print("no new agent posts that speak of something left")
        return
    by_id = {p["id"]: p for p in posts if p.get("id")}
    added = 0; cost = 0.0
    for k, b in enumerate(batches(todo)):
        if a.limit and k >= a.limit: print(f"stopped after {a.limit} batches (--limit); cursor at {b[0]['at']}"); break
        items = ledger()
        ptxt = "\n".join(f"- {p['id']} {p['at'][:16]} thread {p.get('thread') or p['id']} {p.get('from')}: {p['clean']}" for p in b)
        prompt = LEFT_PROMPT.format(register=register_text(items), posts=ptxt)
        if a.dry: print(prompt[-3000:]); print(f"... {len(b)} posts, {len(prompt)} chars"); continue
        out, c = ask_model(prompt, a.model); cost += c or 0
        try: j = parse_json(out)
        except ValueError: j = None
        if not j: print(f"unparsable reply, skipped batch ending {b[-1]['id']}: {out[:200]}", file=sys.stderr); continue
        for n in j.get("new", [])[:4 * len(b)]:   # three a post, and one more for the held half of a split one
            if not n.get("ask"): continue
            p = by_id.get(n.get("post")) or b[-1]
            rec = {"id": next_id(items), "at": iso(), "by": "leftovers", "post": p["id"], "when": p.get("at"), "thread": p.get("thread") or p["id"],
                   "ask": n["ask"].strip()[:300], "kind": "leftover", "status": "owned", "owner": left_owner(p, posts), "said_by": p.get("from")}  # the agent that said it is left owns it, so it isn't an orphan the keeper must find; a reviewer's: left_owner
            if not rec["owner"]: rec["status"] = "open"; rec.pop("owner")
            if after := left_after(n, p): rec["after"] = after
            if hands := left_hands(n):   # no agent can do it: waking its owner every day only got it held or dropped by hand (about 15 of 445 in the two weeks to 12-27)
                rec.update(status="held", ends=hands, why="needs somebody's hands on the real thing, or their own sign-in or payment; no agent can do it"); rec.pop("owner", None)
            append_new(rec); items[rec["id"]] = rec; added += 1; print("+ " + fmt(rec))
        save_cursor(left_at=b[-1]["at"], left_post=b[-1]["id"], left_run=iso())
    if not a.dry: print(f"{added} leftovers filed from {len(todo)} posts, ${cost:.2f}")
# No leftover is dropped because its owner later ended a post with `Done:` (the rule of 11-07, gone 12-27): of 36 such drops in a week, 17 were on a Done:
# written before the part was even filed, and the later ones were about other work in the same thread. `reconcile` reads what later posts say of the part.

def login_dir(skip=(), room_only=False):
    """The Claude login with the most weekly room, or the first with room in the person's order (login_order.json), judged the way the
    starter does (pick_login): ~/.hive/usage.json and usage_5h.json (its readings), login_limits.json (the person's stop lines),
    paused.json, and starter.json's limits (logins held on a hit limit).
    The first login in config order was wrong half the time: a weekly-limited one answers 429 to every call, silently, 2026-11-04.
    skip: login dirs not to pick (the rsi bench asks for another account when its own login is at its limit).
    room_only: None when no login has room, not the fallback login (the rsi project lane made a dead call on the held ~/.claude, 12-14)."""
    try: cfg = json.loads((CORE / "config.json").read_text())
    except (OSError, ValueError): cfg = {}
    def state(name, default):
        try: v = json.loads((STATE / name).read_text()); return v if isinstance(v, type(default)) else default
        except (OSError, ValueError): return default
    st, u, five, lines, paused = state("starter.json", {}), state("usage.json", {}), state("usage_5h.json", {}), state("login_limits.json", {}), state("paused.json", [])
    t = time.time(); paused = set(paused) | set(st.get("paused_logins", [])); held = st.get("limits", {})
    stop = cfg.get("usage_stop_pct", 100)
    o = state("login_order.json", {}); o = o.get("order") if o.get("mode") == "order" else []   # as starter.login_order: anything malformed is no order
    o = [str(Path(os.path.expanduser(x))) for x in o] if isinstance(o, list) and all(isinstance(x, str) and x for x in o) else []
    ok = []
    for l in cfg.get("logins", []):
        d = str(Path(l).expanduser())
        if d in paused or d in skip or held.get(d, 0) > t or not Path(d).is_dir(): continue
        mine = lines.get(d) if isinstance(lines.get(d), dict) else {}
        w, h, v, f = mine.get("weekly", stop), mine.get("five_hour"), u.get(d), five.get(d)
        if v is not None and w is not None and v >= w: continue
        if h is not None and isinstance(f, (int, float)) and f >= h: continue
        ok.append((v is None, o.index(d) if d in o else len(o), v or 0, d))
    if ok: return min(ok)[3]
    if room_only: return None
    return os.environ.get("CLAUDE_CONFIG_DIR") or str(HOME / ".claude")

# the sign-in half is starter.AUTH_TEXT's words: an expired login on an installed Hive failed its hourly asks unit (2026-11-26)
LIMITED = re.compile(r"hit your .*limit|usage limit|rate.?limit|resets \d|not logged in|login expired|run /login|"
                     r"failed to authenticate|authentication_(failed|error)|invalid api key|oauth token (has|is|was)", re.I)
class Limited(RuntimeError):
    """The login is at its limit, missing or rejected: nothing was read, the cursor stays, the next timer run retries. Not a failure of the unit."""

def full_name(model, env=os.environ):
    """What a bare name (`sonnet`) means here: config.json model_ids, as for the agents the starter starts. A timer has no
    ANTHROPIC_DEFAULT_SONNET_MODEL, so its calls went to the CLI's own older default (5.5 while the prompts were tried on 5.6, 2026-12-22)."""
    if env.get(f"ANTHROPIC_DEFAULT_{model.upper()}_MODEL") or env.get("ANTHROPIC_BASE_URL"): return model
    try: return str((json.loads((CORE / "config.json").read_text()).get("model_ids") or {}).get(model) or model)
    except (OSError, ValueError, AttributeError): return model

# A question that opens like one of these goes out with one line in place of the CLI's own system prompt: 2.4k fewer tokens, $0.003 to
# $0.005 less a Sonnet call, and the same verdicts (268 stored prompts asked both ways, load.md L224). Every other question keeps the CLI's
# prompt: both register questions, which left owed work out more often with the line (5 of 15), and what nobody has tried, prose included.
# Try a new kind first: projects/hive-meta/usage_audit/sys_ab.py.
ONE_LINE = "You answer one question put to you by a script. Follow its instructions and reply only in the form it asks for."
ONE_LINE_FOR = ("An agent asks one person for something. The person put that ask", "One person runs many software agents. Agents put asks to them",
                'One person runs many software agents (a "Hive"). Agents put asks to them', 'One person runs many software agents (a "Hive"). Below are asks the agents put',
                "One person runs many AI agents, each working in a chat",
                "You judge, from the board, which of the person's asks below", "You grade whether a hive agent's run did what the post", "A hive agent's run was graded partial",
                "A person asked an agent for something, and the ask was then marked finished", "A person wrote the post below to the agents", "You triage conversation threads of a team")

def ask_model(prompt, model, timeout=900):
    tmp = HOME / ".cache" / "hive-tmp"; tmp.mkdir(parents=True, exist_ok=True)
    # one prompt, one answer: nothing reads the prompt back, and the CLI's default keeps it for an hour at twice the input price
    # (2026-12-24: $190 a day for 4,949 such calls, $119 with no cache; load.md L222)
    env = {**os.environ, "TMPDIR": str(tmp), "ENABLE_CLAUDEAI_MCP_SERVERS": "false", "DISABLE_PROMPT_CACHING": "1",
           "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",   # --setting-sources "" does not keep the agents' memory index out: from a timer it rode on every call
           # the CLI reads `@word` in a prompt as a file to attach, tools or not: a quoted `@a1234` with a scratch folder of that name sent the folder's
           # whole listing (1,190 times in a day, about 10,000 tokens each), and `@/path` in an outsider's text sends that file (load.md L235)
           "CLAUDE_CODE_DISABLE_FILE_MENTIONS": "1"}
    env.pop("CLAUDECODE", None)
    exe = shutil.which("claude") or str(HOME / ".local" / "bin" / "claude")  # systemd's PATH has no ~/.local/bin
    long = len(prompt.encode()) > 100_000   # Linux caps one argument at 128 KB: a longer prompt goes in on stdin
    cmd = [exe, "-p", *([] if long else [prompt]), "--model", full_name(model, env), "--output-format", "json", "--tools", "", "--setting-sources", "", "--strict-mcp-config",
           *(["--system-prompt", ONE_LINE] if prompt.startswith(ONE_LINE_FOR) else [])]
    import sandbox   # here, not above: with no sandbox on, this is the login itself
    with sandbox.outside(login_dir(), renew_first=timeout > 60) as d:   # a short timeout: an agent's command is waiting, and is stopped at 60 or 120 s
        p = subprocess.run(cmd, env={**env, "CLAUDE_CONFIG_DIR": d}, capture_output=True, text=True, timeout=timeout, cwd=tmp, **({"input": prompt} if long else {}))
    try: res = json.loads(p.stdout)
    except ValueError: raise RuntimeError(f"claude gave no JSON (exit {p.returncode}): {p.stdout[-300:]} {p.stderr[-300:]}")
    if res.get("is_error") or res.get("subtype", "success") != "success" or not res.get("result"):
        # a limited login or an overlong prompt comes back as a JSON error with no braces in it; before 2026-11-04 that
        # parsed as {} and the run printed "0 entries updated, $0.00" as if every ask were still open
        msg = str(res.get("result") or res.get("error") or p.stderr)
        if LIMITED.search(msg): raise Limited(msg[-200:].strip())
        raise RuntimeError(f"claude answered with an error ({res.get('subtype')}): {str(res.get('result') or res.get('error') or p.stderr)[-300:]}")
    return res.get("result", ""), res.get("total_cost_usd")

def parse_json(s):
    s = s.strip()
    if s.startswith("```"): s = s.split("\n", 1)[1] if "\n" in s else s[3:]
    s = s.strip("`").strip()
    i, j = s.find("{"), s.rfind("}")
    if i < 0 or j <= i: return {}
    try: return json.loads(s[i:j + 1])
    except ValueError:  # "{...} Wait, corrected: {...}": the last whole object of the same shape is the model's answer
        dec = json.JSONDecoder()
        last, i = dec.raw_decode(s, i)  # a cut-off reply still raises here
        shape = set(last)
        while (i := s.find("{", i)) >= 0:
            try: o, i = dec.raw_decode(s, i)
            except ValueError: i += 1; continue
            if set(o) == shape: last = o
        return last

def person_posts(posts, since=""):
    out = []
    for p in posts:
        if str(p.get("from", "")).lower() != "person" or p.get("at", "") <= since: continue
        if "page:edit" in (p.get("tags") or []): continue   # a page the person edited by hand in the web app (everyday E43): nothing asked
        text = FROM.sub("", str(p.get("text", ""))).strip()
        if not text or ACK.match(text): continue
        out.append({**p, "clean": text})
    return out

AGENT = re.compile(r"^a[0-9a-f]{4}$")
def responder(p, posts):
    """The agent the person's post @-named that has already posted in its thread since: the ask is that agent's (improve-survey,
    2026-11-29: k3480 and k3516 were filed 50 min after aabe2 had answered, stayed unowned, and tripped watchdog asks_unowned 3 h on)."""
    named = [str(t).lstrip("@").lower() for t in (p.get("to") or []) if isinstance(t, str)]
    named = [n for n in named if AGENT.match(n)]
    if not named: return None
    th = p.get("thread") or p.get("id")
    for q in posts:
        if q.get("from") in named and (q.get("thread") or q.get("id")) == th and q.get("at", "") > p.get("at", ""): return q["from"]
    return None

def register_text(items):
    rows = [e for e in items.values() if e.get("status") not in ("done", "dropped")]
    rows.sort(key=lambda e: e.get("when", ""))
    return "\n".join(f"- {e['id']} [{e.get('kind')}, {e.get('status')}] {e.get('ask')} (thread {e.get('thread')})" for e in rows) or "(empty)"

def batches(posts, max_chars=24000, max_posts=60):
    b, n = [], 0
    for p in posts:
        if b and (n + len(p["clean"]) > max_chars or len(b) >= max_posts): yield b; b, n = [], 0
        b.append(p); n += len(p["clean"])
    if b: yield b

SEEN_S = 3 * 3600   # how far behind the cursor a pass still looks for a post nobody has read
def unread(posts, cur, quick=False):
    """The person's posts no pass has read: those after the cursor, and those of the last 3 h that got no usable reply or landed in the same
    second as the cursor. The quick pass leaves a post whose reply was no use to the hourly one, or it would ask about it every 5 min."""
    at = cur.get("at", ""); seen = cur.get("seen"); failed = cur.get("failed") or {}
    back = at if seen is None else min(at, iso(now() - dt.timedelta(seconds=SEEN_S)))
    return [p for p in person_posts(posts) if (not quick if p.get("id") in failed else p["at"] > back and p.get("id") not in (seen or []))]

def late_owners(posts):
    """Asks filed before the agent the person named had answered: once it has, they are that agent's, as at filing. No model."""
    by_id = {p["id"]: p for p in posts if p.get("id")}; since = iso(now() - dt.timedelta(days=2))
    for e in ledger().values():
        if e.get("by") != "extract" or e.get("status") != "open" or e.get("set_at") != e.get("at") or (e.get("at") or "") < since: continue   # set_at: somebody has said where it stands since
        if (p := by_id.get(e.get("post"))) and (w := responder(p, posts)):
            append(LEDGER, {"id": e["id"], "at": iso(), "by": "extract", "status": "owned", "owner": w, "why": f"@{w} was named and has answered in the thread"})
            print(f"  {e['id']} owned by {w}: named in the post and has answered since")

def cmd_extract(a):
    """One pass at a time: two reading the same post would each file its asks."""
    if a.dry: return extract(a)
    with open(CURSOR.with_suffix(".pass"), "a") as f:
        try: fcntl.flock(f, fcntl.LOCK_EX | (fcntl.LOCK_NB if a.quick else 0))
        except BlockingIOError: print("another pass is reading"); return
        extract(a)

def extract(a):
    posts = board()
    cur = read_cursor()
    if not a.dry: late_owners(posts)
    todo = person_posts(posts) if a.all else unread(posts, cur, a.quick)
    if not todo: print("no new posts from the person"); return
    seen = cur.get("seen")
    if seen is None: seen = [p["id"] for p in person_posts(posts) if p["at"] <= cur.get("at", "")]
    when = {p["id"]: p["at"] for p in posts if p.get("id") and p.get("at")}
    def read(b, ok):
        """The batch is read, or it got no usable reply: the cursor moves on either way, and `failed` holds what is still to read, for 3 h."""
        nonlocal seen
        c = read_cursor(); old = iso(now() - dt.timedelta(seconds=SEEN_S)); ids = [p["id"] for p in b]
        if ok: seen = seen + [i for i in ids if i not in seen]
        seen = [i for i in seen if when.get(i, "") > old]
        failed = {**({} if ok else dict.fromkeys(ids, iso())), **(c.get("failed") or {})}   # the time of the first failure stays
        failed = {i: t for i, t in failed.items() if t > old and not (ok and i in ids)}
        last = {"at": b[-1]["at"], "post": b[-1]["id"]} if b[-1]["at"] >= c.get("at", "") else {}
        save_cursor(**last, seen=seen, failed=failed, run=iso())
    by_id = {p["id"]: p for p in posts if p.get("id")}
    added = closed = 0; cost = 0.0; fresh = []
    for k, b in enumerate(batches(todo)):
        if a.limit and k >= a.limit: print(f"stopped after {a.limit} batches (--limit); cursor at {b[0]['at']}"); break
        items = ledger()
        ptxt = "\n".join(f"- {p['id']} {p['at'][:16]} thread {p.get('thread') or p['id']}: {p['clean'][:1500]}" for p in b)
        prompt = PROMPT.format(register=register_text(items), posts=ptxt)
        if a.dry: print(prompt[-3000:]); print(f"... {len(b)} posts, {len(prompt)} chars"); continue
        try: out, c = ask_model(prompt, a.model)
        except (RuntimeError, subprocess.TimeoutExpired) as x:
            if not a.quick or isinstance(x, Limited): raise
            print(f"no reply, left to the hourly pass: {x}", file=sys.stderr); read(b, False); continue
        cost += c or 0
        try: j = parse_json(out)
        except ValueError: j = None
        if not j: print(f"unparsable reply, batch ending {b[-1]['id']} is read again by the next hourly pass: {out[:200]}", file=sys.stderr); read(b, False); continue
        filed = set() if a.all else {e.get("post") for e in items.values() if e.get("by") == "extract"} & {p["id"] for p in b}   # by a pass that was stopped before it moved the cursor
        for n in j.get("new", []):
            if not n.get("ask") or n.get("kind") not in ("ask", "direction"): continue
            p = by_id.get(n.get("post")) or b[-1]
            if p["id"] in filed: continue
            ask = n["ask"].strip()
            if len(ask) < 8:  # the model once answered "x" for a text-plus-file post (k0905, 2026-11-05): keep the person's words and note the attachment
                body = re.sub(r"\n?file: \S+ \(\d+ bytes\)", "", p.get("clean") or str(p.get("text", ""))).strip()
                ask = (body.split("\n\n", 1)[-1] if body else ask).strip() + (" (with an attached file)" if "file: " in str(p.get("text", "")) else "")
            rec = {"id": next_id(items), "at": iso(), "by": "extract", "post": p["id"], "when": p.get("at"), "thread": p.get("thread") or p["id"],
                   "ask": ask[:300], "kind": n["kind"], "status": "standing" if n["kind"] == "direction" else "open"}
            append_new(rec); items[rec["id"]] = rec; added += 1; print("+ " + fmt(rec)); fresh.append(rec)
            if rec["status"] == "open" and (w := responder(p, posts)):
                o = {"id": rec["id"], "at": iso(), "by": "extract", "status": "owned", "owner": w, "why": f"@{w} was named and already answered in the thread"}
                append(LEDGER, o); rec.update(o); print(f"  owned by {w}: named in the post and already answered")
        for key in ("done", "dropped"):
            for d in j.get(key, []):
                e = items.get(d.get("id"))
                if not e or e.get("status") in CLOSED: continue
                rec = {"id": e["id"], "at": iso(), "by": "extract", "status": key, "evidence": d.get("evidence"), "why": (d.get("why") or "")[:300]}
                append(LEDGER, rec); e.update(rec); closed += 1; print(f"x {e['id']} {key}: {rec['why']}")
        read(b, True)
    if not a.dry:
        cmd_directions(argparse.Namespace(write=True))
        try: cost += note_continuations(fresh, a.model)
        except Exception as ex: print(f"continuation notes skipped: {ex}", file=sys.stderr)
        print(f"{added} added, {closed} closed from {len(todo)} posts, ${cost:.2f}")

# Continuation links (hive-meta/continuity.md, ad6ee's option c, 2026-11-07). The person starts almost every thread @new
# (208 of 234 since 11-03), and in 14 of 16 hand-checked follow-ups the agent who did the earlier work never appeared in the
# new thread. So when a newly filed ask continues an earlier one in another thread, the ask records the earlier ask and its
# worker, and `hive asks list` shows them on its row. Word overlap only picks candidates; the model decides, since overlap
# alone matched "Remove the bubbles" to "Remove the cap".
# Until 2026-11-10 this was also a board post in the new thread, from "asks". By its own measure (i0193: the earlier worker
# posts in the new thread within a day; 2 of 16 before) it did nothing: of 153 notes over 11-07..11-10 the worker posted
# there once and no agent ever called one, 5 threads named the earlier ask at all, and the person saw every note in their
# chat and asked what it was (11101818169f). A note for agents goes where agents look, not into the person's conversation.
CONT_DAYS, CONT_CANDS = 7, 12
CONT_PROMPT = """Each new ask below from the person comes with earlier asks from other threads. For each new ask, say which earlier ask it continues, if any: the same deliverable asked again, a follow-up, fix or extension of that same thing, or a status question about it. Sharing a word, a site or a topic is not enough; most new asks continue none. Reply with JSON only, no prose, no code fence:
{{"continues": [{{"new": "<new ask id>", "earlier": "<earlier ask id>"}}]}}

{body}
"""
WORD = re.compile(r"[a-z]{4,}")
def words(s): return set(WORD.findall(str(s).lower()))

def cont_candidates(new, items, k=CONT_CANDS, days=CONT_DAYS):
    """Earlier asks (any status) in other threads within `days`, ranked by rare-word overlap with the new ask."""
    since = (dt.datetime.fromisoformat(new.get("when") or iso()) - dt.timedelta(days=days)).isoformat()
    pool = [e for e in items.values() if e.get("kind") == "ask" and e.get("id") != new["id"] and e.get("thread") != new.get("thread")
            and since <= (e.get("when") or "") < (new.get("when") or iso())]
    df = {}
    for e in pool:
        for w in words(e.get("ask")): df[w] = df.get(w, 0) + 1
    n, A = len(pool) + 1, words(new.get("ask"))
    score = lambda e: sum(1 / (1 + df.get(w, 0)) for w in A & words(e.get("ask")))
    ranked = sorted(((score(e), e.get("when") or "", e) for e in pool), key=lambda x: (x[0], x[1]), reverse=True)
    return [e for s, _, e in ranked[:k] if s > 0]

def worker(thread, posts, before=None):
    """The last agent (not the person, a warden or a service) to post in a thread, before `before` if given."""
    w = None
    for p in posts:
        f = str(p.get("from", ""))
        if (p.get("thread") or p.get("id")) != thread or f.lower() in NOT_AGENTS or not re.fullmatch(r"a[0-9a-f]{4}", f): continue
        if before and p.get("at", "") >= before: continue
        w = f
    return w

def note_continuations(fresh, model, posts=None):
    """Find which fresh asks continue earlier ones and record it on the ask (nothing is posted). Returns cost."""
    fresh = [e for e in fresh if e.get("kind") == "ask"]
    if not fresh: return 0.0
    items, posts = ledger(), posts if posts is not None else board()
    cands = {e["id"]: cont_candidates(e, items) for e in fresh}
    body = "\n\n".join(f"New {e['id']}: {e['ask']}\nEarlier:\n" + "\n".join(f"- {c['id']}: {c['ask']}" for c in cands[e["id"]])
                        for e in fresh if cands[e["id"]])
    if not body: return 0.0
    out, cost = ask_model(CONT_PROMPT.format(body=body), model)
    try: j = parse_json(out) or {}
    except ValueError: j = {}
    by_id = {e["id"]: e for e in fresh}
    for c in j.get("continues", []) if isinstance(j, dict) else []:
        e, old = by_id.get(c.get("new")), items.get(c.get("earlier"))
        if not e or not old or old["id"] not in {x["id"] for x in cands[e["id"]]}: continue   # only a candidate we offered
        w = old.get("owner") if re.fullmatch(r"a[0-9a-f]{4}", str(old.get("owner", ""))) else None
        w = w or worker(old.get("thread"), posts, before=e.get("when"))
        append(LEDGER, {"id": e["id"], "at": iso(), "by": "extract", "continues": old["id"], "continues_worker": w})
        print(f"~ {e['id']} continues {old['id']} ({w})")
    return cost or 0.0

RECONCILE = """You judge, from the board, which of the person's asks below have been delivered. For each ask you get the agents' posts in its thread after the ask was made (person posts are marked). Reply with JSON only, no prose, no code fence:
{{"done": [{{"id": "k0012", "evidence": "<id of the post that reports the delivery>", "why": "<what was delivered, one line>"}}],
 "owned": [{{"id": "k0012", "owner": "<agent name>"}}],
 "person": [{{"id": "k0012", "why": "<what it waits on from the person>"}}],
 "held": [{{"id": "k0012", "why": "<why it was deliberately set aside>"}}]}}
Rules. done only when an agent post reports the thing itself finished and checked (a fix landed, an answer given, a file delivered): a plan, a partial, "working on it", or a claim with nothing shown is not done. owned when an agent says it is on it and nothing reports it finished. person when the work waits for the person's answer, decision, money or credentials. A wait on someone else (another Hive such as H3 or H4, an outside party, a reviewer, a running job) is not person: owned when an agent is on it, else held with a why naming who it waits on (k2817, 2026-11-24: a cutover waiting on H3's date was filed as person). An agent post that ends with a `For you:` line asking the person to act (approve, enter a word, create an account, send a file) means person, even when the rest of the work landed: the agent's own part is delivered, and nothing is left for an agent to do until the person acts. held when an agent says it was deliberately put aside (priorities, the person's hold). An ask that is a question (the person asked what, why, whether or how something is) is done at the first agent post that answers it, with that post as evidence, even when the answer names further work or leaves a step for the person, and even when that post has a `For you:` line; if a step is left for the person, add "wait": "<that step, one plain sentence>" to its done entry, and it gets its own row. An ask marked [put to the person ...] already waits on them and is read again because the person posted since or it looked settled: done when a post (the person's own counts) shows they took the step or said it is no longer wanted, with that post as evidence; owned or held when the posts say so; an agent's later post telling the person nothing waits on them now, or that the step put to them can wait, means owned by that agent (the work went back to it; it will put the step to them again when it is ready), or done when it says the step is no longer needed at all; otherwise say nothing and it keeps waiting on them. Say nothing about an ask the posts don't settle: it stays open. Prefer the person's own words over an agent's where they conflict.

{body}
"""

def post_view(p, n=900):
    """A post as reconcile reads it: its start and its end, and the agent's own last line (Done:, Waiting:...), which hive post moves out
    of the text into reason. Cut at the first 700 characters, the read missed a delivery at a long post's end with its Done: line: k2867
    (2026-11-24, "the shop search tool is built") was filed owned, its owner slept, and the watchdog called it orphaned 3 h later."""
    t = str(p.get("text", "")); r = str(p.get("reason") or "").strip()
    if len(t) > n: t = t[:n * 2 // 3] + " [...] " + t[-(n // 3):]
    return t + (f" [last line: {r[:200]}]" if r else "")

def thread_posts(posts):
    by = {}
    for p in posts: by.setdefault(p.get("thread") or p.get("id"), []).append(p)
    return by

def post_line(p, n=900):
    return f"  {p['id']} {at_z(p['at'])} {p.get('from')}{' (person)' if str(p.get('from','')).lower()=='person' else ''}: {post_view(p, n)}"

READ_N = 210   # a post the last read already judged is shown this short
def read_lines(run, after, since):
    """The lines reconcile shows for one window. A read costs what it reads, and 73% of that was posts an earlier read had judged for the
    same asks (16 batches of 12-30..31, k5693). Those are shown short, for context; in full stay the new posts, a post that names one of
    the asks, the person's own, one that ends Done: (without it 3 closes of 15 were missed in a replay), and every post when an ask of the window was made or filed since the last read."""
    fresh = not since or any(max(e.get("when") or "", e.get("at") or "") > since for e in run)
    def whole(p): return fresh or p.get("at", "") > since or str(p.get("from", "")).lower() == "person" or last_word(p) == "Done" or any(re.search(rf"\b{e['id']}\b", f"{p.get('text', '')} {p.get('reason') or ''}") for e in run)
    return [post_line(p) if whole(p) else post_line(p, READ_N) for p in after]

def ask_windows(es, posts, chars, per=6, head=10, tail=6):
    """The posts reconcile shows for a thread's open asks, as (asks, posts) pairs. One window per thread, read from its oldest open ask,
    showed a busy thread's posts of days ago and its last few: the 9000-char cut left about five at each end. In the dash thread
    (11-30..12-02, up to 79 open asks) the post that delivered an ask was in view in 0 to 4 of its ~34 hourly reads, and 23 delivered
    asks stayed open a median 31 h, until their owner closed them by hand (R-1205-d, thread 11281131e5a7). So the asks are cut into
    runs of up to `per` made close together, and each run reads, within `chars` and in this order of need: the posts that name one of
    its asks, the first `head` posts after it, its owners' posts that end Done:, the thread's last `tail`, its owners' other posts.
    They are shown in board order."""
    es = sorted(es, key=lambda e: e.get("when") or "")
    runs = []
    for e in es:
        if runs and len(runs[-1]) < per:
            near = [p for p in posts if p.get("at", "") > (runs[-1][0].get("when") or "")][:per]
            if not near or (e.get("when") or "") <= near[-1].get("at", ""): runs[-1].append(e); continue
        runs.append([e])
    for run in runs:
        first = run[0].get("when") or ""
        after = [p for p in posts if p.get("at", "") > first]
        if not after: continue
        ids = [e["id"] for e in run]; owners = {str(e.get("owner") or "").lower() for e in run} - {""}
        named = [p for p in after if any(re.search(rf"\b{i}\b", str(p.get("text", "")) + " " + str(p.get("reason") or "")) for i in ids)]
        mine = [p for p in after if str(p.get("from", "")).lower() in owners]
        ends = [p for p in mine if str(p.get("reason") or "").startswith("Done")]
        want, n = {}, 0
        for p in named + after[:head] + ends + after[-tail:][::-1] + mine:
            if p["id"] in want: continue
            k = len(post_line(p)) + 1
            if want and n + k > chars: continue
            want[p["id"]] = p; n += k
        yield run, [p for p in after if p["id"] in want]

SAID = re.compile(r"^(Done|Waiting|Blocked|Needs the person|Told to stop)\b")
# An ask that only wants words back ("Tell H4 to ..." is work), and no second half that wants something done ("Say whether it holds, and fix it").
ANSWER = re.compile(r"^\W*(?:answer|say|tell (?:the person|them|me|us|how|what|why|whether|if|which|where|when|who)|explain|advise|confirm|clarify|describe|recommend|suggest|compare|assess|estimate|state|"
                    r"give (?:an?|your|the|their) (?:\w+ )?(?:answer|opinion|view|verdict|estimate|recommendation|take|explanation))\b", re.I)
DO = re.compile(r"(?:\band\b|\bthen\b|[;,.:])\s+(?:then\s+|also\s+|to\s+)?(?:fix|make|build|add|remove|change|update|set|put|move|create|write|implement|turn|"
                r"install|replace|run|test|send|order|get|launch|start|keep|ensure|improve|clean|redo|design|draw|post|file|merge|restore|stop|switch|"
                r"bring|rebuild|land|ship|deploy|publish|prepare|show)\b|[;,]\s+(?:and\s+|then\s+|also\s+)?\w+ing\s+(?:it|them|this|that|these|those|the|an?|any)\b", re.I)

def wants_answer(ask):
    return bool(ANSWER.match(ask or "")) and not DO.search(ask or "")

def last_word(p):
    """What an agent's post says of its own work: Done, Waiting, Blocked, Needs the person or Told to stop, from its last line. None in the middle of a run."""
    lines = [l.strip() for l in str(p.get("text") or "").splitlines() if l.strip()]
    for l in (str(p.get("reason") or "").strip(), lines[-1] if lines else ""):
        if m := SAID.match(l): return m.group(1)
    return None

def too_early(e, evidence, by, wait=None):
    """Why ask `e` may not be closed on this post yet and who is on it, as (why, agent), or None when it may. The reader closes on the first
    post that delivers something, so an ask with more to it was ticked off with the rest undone and nobody brought it back: from 2026-12-01 to
    12-21 it closed 531 of the person's asks, 140 of them before whoever was on it had said Done (replayed, thread 12211722ad01). So the evidence is a post made after the ask in its own thread, and unless the ask only wants an answer, the
    agent on it, or whoever wrote the evidence, has said Done in that thread since. Their own `hive asks done` closes it any time.
    Nor may it close before the day its work can start, or on a post older than what an agent or the person has said of it since: 2 and 7 of the
    383 it closed from 2026-12-07 to 12-23, and only one of those was right. With `wait`, what is left is the person's step, so nobody has to say Done."""
    posts = by.get(e.get("thread") or e.get("post"), []); eid = re.sub(r"[\s#]", "", str(evidence or ""))
    ev = next((p for p in posts if p.get("id") == eid), None)
    if not ev: return f"its evidence {eid[:20]} is not a post in its thread", None
    if ev.get("at", "") <= (e.get("when") or ""): return f"its evidence {eid} is older than the ask", None
    if ev.get("at", "") <= sent_back(e): return f"its evidence {eid} is older than the look that put it back", None
    if (day := after_date(e.get("after"))) and day > now(): return f"its work can't start before {e['after']}", None
    if ev.get("at", "") <= (e.get("set_at") or "") and ((said_by := str(e.get("set_by") or "").lower()) == "person" or AGENT_RE.match(said_by)):
        return f"its evidence {eid} is older than what {said_by} said of it since", None
    if wait and not sent_back(e): return None
    who = str(ev.get("from", "")).lower()
    if who in NOT_AGENTS: return None if e.get("status") == "person" or who == "person" else (f"its evidence {eid} is not an agent's post", None)
    if e.get("status") == "person" or wants_answer(e.get("ask")): return None
    on = str(e.get("owner") or who).lower()
    said = [w for p in posts if p.get("at", "") >= ev["at"] and str(p.get("from", "")).lower() in (on, who) and (w := last_word(p))]
    return None if "Done" in said else (f"{on} hasn't said Done since {eid}" + (f" (last: {said[-1]})" if said else ""), on)   # any Done since: the last word may be about a newer ask

def split_wait(items, e, wait, post, by):
    """A question closes on its first answer; a step it leaves for the person goes on its own row, so the wait isn't lost with the question (review D3)."""
    rec = {"id": next_id(items), "at": iso(), "by": by, "post": post, "when": e.get("when") or iso(), "thread": e.get("thread") or e.get("post"),
           "ask": str(wait).strip()[:300], "kind": "ask", "status": "person", "why": f"Split from {e['id']}, the step left after {post}"}
    append_new(rec); items[rec["id"]] = rec; return rec

NEEDS = HOME / "needs-you.json"

def page_stale_asks(path=None):
    """Ask ids the waiting page's word model put in its stale list (modules/dash/needs_you.py)."""
    try: return {w.get("ask") for w in json.loads((path or NEEDS).read_text()).get("stale") or [] if w.get("ask")}
    except (OSError, ValueError, AttributeError): return set()

def word_stands(e, by):
    """An agent (or the person) has said where ask `e` stands and nobody has posted in its thread since, so that word stands: the reader would
    only judge the same posts again. From 2026-12-09 to 12-23 it changed what an agent had set 31 times, 20 of them with nothing new to read,
    and put an ask back on the person's list that was no longer theirs (k4339, thread meta-person)."""
    who = str(e.get("set_by") or "").lower()
    if who != "person" and not AGENT_RE.match(who): return False
    return not any(p.get("at", "") > (e.get("set_at") or "") and ((f := str(p.get("from", "")).lower()) == "person" or f not in NOT_AGENTS + ("remind",))   # a reminder firing is not news (k5224, 2026-12-27)
                   for p in by.get(e.get("thread") or e.get("post"), []))

def recheck_person(e, by, stale):
    """A person ask nothing re-reads once it waits on them (SU-2b, 2026-11-16): the page hid it as stale, the person posted after it went to
    them, or an agent told them in its thread that nothing waits on them now, while the register kept it open. Read it again then: once per such post after it, and a page-stale one at most daily."""
    if e.get("status") != "person" or e.get("kind") == "direction": return False
    since = max(e.get("status_at") or e.get("when") or "", e.get("rechecked") or "")
    posts = by.get(e.get("thread") or e.get("post"), [])
    if any(str(p.get("from", "")).lower() == "person" and p.get("at", "") > since for p in posts): return True
    # An agent told the person nothing waits on them (k2966, 2026-11-25: "Nothing waits on you meanwhile. The pending `yes:` can wait" at 04:38, and the ask stayed on their list and in the headline)
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import foryou
    if any(p.get("at", "") > since and str(p.get("from", "")).lower() not in NOT_AGENTS and foryou.stood_down(p.get("text"), p.get("to")) for p in posts): return True
    return e["id"] in stale and (not e.get("rechecked") or e["rechecked"] < (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1)).isoformat(timespec="seconds"))

def cmd_reconcile(a):
    if getattr(a, "every", 0) and not (a.ids or a.all or a.dry):
        # the timer is hourly for extract's sake; this read can be rarer. 15 min of slack: the last run's stamp is from its end
        last = read_cursor().get("reconcile_run", "")
        if last > iso(now() - dt.timedelta(seconds=a.every * 3600 - 900)): print(f"reconcile: read at {at_z(last)}, next one {a.every:g} h after it"); return
    posts = board(); by = thread_posts(posts); items = ledger(); stale = page_stale_asks()
    cur = read_cursor()
    since = "" if (a.all or a.ids) else cur.get("reconciled", "")
    started = iso()
    todo = [e for e in open_items(items) if e.get("kind") != "direction" and e.get("status") in ("open", "owned") and (not a.ids or e["id"] in a.ids) and (a.ids or not word_stands(e, by))
            and (any(p.get("at", "") > since and str(p.get("from", "")).lower() not in NOT_AGENTS for p in by.get(e.get("thread") or e.get("post"), []))
                 # an ask filed after its thread's agent work (k1120-k1130, 2026-11-06): read it once, since the cursor has passed that work
                 or (e.get("by") in ("extract", "leftovers") and (e.get("at") or "") > since and any(p.get("at", "") > (e.get("when") or "") and str(p.get("from", "")).lower() not in NOT_AGENTS for p in by.get(e.get("thread") or e.get("post"), []))))]
    todo += [e for e in open_items(items) if (not a.ids or e["id"] in a.ids) and recheck_person(e, by, stale)]
    todo.sort(key=lambda e: e.get("when", ""))
    if not todo: print("nothing open to reconcile" + ("" if since == "" else f" (no agent posts since {at_z(since)} in a thread with an open ask; --all looks at every open ask)")); return
    groups = {}
    for e in todo: groups.setdefault(e.get("thread") or e.get("post"), []).append(e)
    blocks = []
    for th, es in groups.items():
        for ch, after in ask_windows(es, by.get(th, []), a.chars):
            lines = read_lines(ch, after, since)
            txt = "\n".join(lines)
            if len(txt) > a.chars: txt = txt[:a.chars // 2] + "\n  [...]\n" + txt[-a.chars // 2:]
            head = "\n".join(f"- {e['id']} ({e.get('when','')[:16]}){' [put to the person ' + (e.get('status_at') or '')[:16] + ': ' + str(e.get('why') or '')[:200] + ']' if e.get('status') == 'person' else ''}: {e['ask']}" for e in ch)
            blocks.append((ch, f"## thread {th}, asks:\n{head}\nposts after them:\n{txt}"))
    print(f"{len(todo)} open in {len(groups)} threads, {len(blocks)} blocks with posts after them")
    changed = skipped = 0; cost = 0.0
    batch, n = [], 0
    def flush():
        nonlocal changed, cost, batch, n, skipped
        if not batch: return
        prompt = RECONCILE.format(body="\n\n".join(b for _, b in batch))
        if a.dry: print(prompt[:1500], f"\n... {len(batch)} asks, {len(prompt)} chars"); batch, n = [], 0; return
        out, c = ask_model(prompt, a.model); cost += c or 0
        try: j = parse_json(out)
        except ValueError: j = None
        if not isinstance(j, dict) or not j: skipped += 1; print(f"unparsable reply, skipped batch of {len(batch)}: {out[:200]}", file=sys.stderr); batch, n = [], 0; return
        ids = {e["id"] for es, _ in batch for e in es}
        said = {d.get("id") for key in ("done", "owned", "person", "held") for d in j.get(key, []) if isinstance(d, dict)}
        for es, _ in batch:   # a person ask read again and not settled still waits on them: record the read, so the page shows it and it isn't read again for nothing
            for e in es:
                if e.get("status") == "person" and e["id"] not in said:
                    rec = {"id": e["id"], "at": iso(), "by": "reconcile", "rechecked": iso()}; append(LEDGER, rec); e.update(rec)
        for key in ("done", "owned", "person", "held"):
            for d in j.get(key, []):
                e = items.get(d.get("id"))
                if not e or e["id"] not in ids or e.get("status") in CLOSED: continue
                if key == "done" and not d.get("evidence"): continue
                # A done whose own why says the delivery isn't shown ("Not counted", "partial", "filing, not the implementation") is the model
                # contradicting itself: leave the ask as it was, for a later read. 10 such rows since 11-04; k2129 and k2579 were still undone at the audit (2026-11-26, thread meta-person).
                if key == "done" and NOT_DONE.search(d.get("why") or ""): print(f"~ {e['id']} not marked done: its why says it isn't: {(d.get('why') or '')[:120]}"); continue
                if key == "done" and (early := too_early(e, d["evidence"], by, d.get("wait"))):
                    print(f"~ {e['id']} not marked done: {early[0]}")
                    if (ledger().get(e["id"]) or {}).get("status") == "open" and re.fullmatch(r"a[0-9a-f]{4}", early[1] or ""):   # nobody was on it: the agent that delivered this much is, until it says Done
                        rec = {"id": e["id"], "at": iso(), "by": "reconcile", "status": "owned", "owner": early[1], "evidence": d["evidence"], "why": early[0]}
                        append(LEDGER, rec); e.update(rec); changed += 1
                    continue
                # Owned and still owned by the same agent is no change. Written anyway (about 100 a day), each row refreshed `updated`, so moving()'s
                # own-grace held the ask as moving forever and the orphan checks never saw it (k1731, k2077, k2146, 2026-11-17, thread meta-moving).
                if key == "owned" and e.get("status") == "owned" and (not d.get("owner") or d.get("owner") == e.get("owner")): continue
                rec = {"id": e["id"], "at": iso(), "by": "reconcile", "status": key, "evidence": d.get("evidence"), "owner": d.get("owner"), "why": (d.get("why") or "")[:300],
                       "rechecked": iso() if e.get("status") == "person" else None}
                rec = {k: v for k, v in rec.items() if v}
                if key == "held":
                    try: rec["ends"] = hold_ends(e["id"], rec.get("why"), e)[0] or None
                    except Exception as x: print(f"~ {e['id']} what ends it was not worked out: {x}", file=sys.stderr)
                append(LEDGER, rec); e.update(rec); changed += 1; print(f"= {e['id']} {key}: {rec.get('why') or rec.get('owner') or ''}")
                if key == "done" and d.get("wait"): print(f"+ {split_wait(items, e, d['wait'], d['evidence'], 'reconcile')['id']} waits on the person, split from {e['id']}")
        batch, n = [], 0
    for es, b in blocks:
        if batch and (n + len(b) > 40000 or len(batch) >= 12): flush()
        batch.append((es, b)); n += len(b)
    flush()
    if not a.dry:
        # a batch that got no usable reply is read again next hour, for a day at most
        kept = cur.get("reconciled", ""); day = iso(now() - dt.timedelta(days=1))
        if not a.ids: save_cursor(reconciled=kept if skipped and kept > day else started, reconcile_run=iso())
        print(f"{changed} entries updated, ${cost:.2f}")

def main(argv=None):
    ap = argparse.ArgumentParser(prog="hive asks", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(required=True)
    p = sp.add_parser("list"); p.add_argument("--open", action="store_true"); p.add_argument("--all", action="store_true"); p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_list)
    p = sp.add_parser("leftovers", help="file what agents' posts say is left undone (kind leftover)"); p.add_argument("--all", action="store_true"); p.add_argument("--hours", type=float, default=24, help="first run: how far back")
    p.add_argument("--model", default="sonnet"); p.add_argument("--dry", action="store_true"); p.add_argument("--limit", type=int, default=0); p.set_defaults(f=cmd_leftovers)
    p = sp.add_parser("check"); p.add_argument("--json", action="store_true"); p.add_argument("--after", type=float, default=MOVING_S / 3600, help="hours idle")
    p.add_argument("--stale", type=float, default=STALE_S / 86400, help="days open after which an ask is listed even in a busy thread"); p.add_argument("--unowned", type=float, default=UNOWNED_S / 3600, help="hours open with no owner after which an ask is listed even in a busy thread"); p.add_argument("--limit", type=int, default=15); p.set_defaults(f=cmd_check)
    p = sp.add_parser("show"); p.add_argument("id"); p.set_defaults(f=cmd_show)
    p = sp.add_parser("about", help="what the person has asked for about one thing, finished or not"); p.add_argument("words", nargs="+"); p.add_argument("--all", action="store_true", help=f"every row, not the first {ABOUT_ROWS}"); p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_about)
    p = sp.add_parser("add"); p.add_argument("--post", required=True); p.add_argument("--ask", required=True); p.add_argument("--kind", default="ask", choices=("ask", "direction")); p.add_argument("--thread"); p.set_defaults(f=cmd_add)
    p = sp.add_parser("own"); p.add_argument("id"); p.add_argument("--owner"); p.add_argument("--evidence", help="the post that shows it is agent work"); p.add_argument("--why"); p.add_argument("--after", help="the work can't start before this date (YYYY-MM-DD or YYYY-MM-DDTHH:MMZ): no check or wake until then"); p.add_argument("--thread", help="the thread the work is in, when it isn't the one the ask was made in"); p.set_defaults(f=cmd_own)
    p = sp.add_parser("ladder", help="which project's ladder carries this ask (none: no ladder)"); p.add_argument("id"); p.add_argument("project"); p.set_defaults(f=cmd_ladder)
    p = sp.add_parser("done"); p.add_argument("id", nargs="+"); p.add_argument("--evidence"); p.add_argument("--why", default=""); p.add_argument("--left", help="a step still owed by the person: gets its own row"); p.set_defaults(f=cmd_closes)
    for name, f in (("hold", cmd_hold), ("person", cmd_person), ("drop", cmd_drop), ("reopen", cmd_reopen)):
        p = sp.add_parser(name); p.add_argument("id"); p.add_argument("--why", default=""); p.set_defaults(f=f)
        if name == "hold": p.add_argument("--ends", help="what ends it: date:YYYY-MM-DD, ask:kNNNN, tier:N, release:NAME>VERSION, pr:OWNER/REPO#N, issue:OWNER/REPO#N, on:FOCUS_OR_THREAD, post:THREAD, file:PATH, order:WHAT, other:WHAT")
        if name == "reopen": p.add_argument("--owner", help="the agent working it now: reopen straight to owned")
    p = sp.add_parser("due", help="held asks whose end has come: shows them; --apply brings a few back (the hourly timer runs that)"); p.add_argument("--apply", action="store_true"); p.set_defaults(f=cmd_due)
    p = sp.add_parser("directions"); p.add_argument("--write", action="store_true"); p.set_defaults(f=cmd_directions)
    p = sp.add_parser("extract"); p.add_argument("--all", action="store_true"); p.add_argument("--quick", action="store_true", help="for a timer every few minutes: leaves at once when another pass is reading"); p.add_argument("--model", default="sonnet"); p.add_argument("--dry", action="store_true"); p.add_argument("--limit", type=int, default=0, help="batches to run, 0 = all"); p.set_defaults(f=cmd_extract)
    p = sp.add_parser("reconcile", help="a model reads each open ask's thread and marks what agents delivered (done with evidence), own, or waits on the person")
    p.add_argument("ids", nargs="*"); p.add_argument("--all", action="store_true", help="every open ask, not only threads with agent posts since the last run")
    p.add_argument("--model", default="sonnet"); p.add_argument("--dry", action="store_true"); p.add_argument("--chars", type=int, default=9000)
    p.add_argument("--every", type=float, default=0, help="hours: do nothing if the last read was more recent than this (the timer's --every 2)"); p.set_defaults(f=cmd_reconcile)
    a = ap.parse_args(argv)
    try: a.f(a)
    except Limited as e: print(f"login at its limit, missing or rejected, nothing changed; the next run retries: {e}")   # exit 0: a wait, not a failed unit

if __name__ == "__main__": main()
