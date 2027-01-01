"""What ends a held ask, and bringing it back when that has happened.

Every hold carries `ends`, one of the forms below. A cheap check each hour (`hive asks due`) reads it; when the thing has happened the ask
goes back to its owner, or to nobody so the keeper gives it one, a few a day. A hold whose end no program can check is judged by a model
against its thread and what came later (heldlook.py), two weeks after it was last judged. Nothing here refuses a hold.
On 2026-12-22 201 asks were held, 146 of them untouched for 15 days, and no hold named what would end it.

  date:YYYY-MM-DD  ask:kNNNN  tier:N  release:NAME>VERSION  pr:OWNER/REPO#N  issue:OWNER/REPO#N (closed)  order:WHAT  other:WHAT
  on:NAME      a focus or thread that is off or paused now runs again
  post:THREAD  the person's next post there; stored with the time it counts from, post:THREAD>2027-01-01T12:00:00Z
  file:PATH    a file or folder exists; a relative path starts at home

The Off tier never runs again: work is moved out of it. So `tier:off` is read as on: and the ask's own thread (own_end). Until 2027-01-01
it was not, and the 12 asks held on it could not have come back when the person switched their project on."""
import contextlib, datetime as dt, fcntl, json, re, subprocess, sys, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
FORM = re.compile(r"(date:\d{4}-\d\d-\d\d|ask:k\d{4,}|tier:[\w-]+|release:[\w./-]+>v?[\d.]+|(?:pr|issue):[\w.-]+/[\w.-]+#\d+|on:[\w.-]+|post:[\w.-]+(?:>\S+)?|file:\S+|(?:order|other):\S.*)", re.S)
FORMS = "date:YYYY-MM-DD, ask:kNNNN, tier:N, release:NAME>VERSION, pr:OWNER/REPO#N, issue:OWNER/REPO#N, on:FOCUS_OR_THREAD, post:THREAD (the person's next post there), file:PATH, order:WHAT or other:WHAT"
LOOK_DAYS = 14        # a hold no program can end is judged again this long after it was last judged; a re-hold is not a judgment
BACK_DAY = 3          # asks brought back in any 24 h, whatever ended them: 34 at once on 2026-11-23 cost three keeper rounds
LOOK_DAY = 5          # asks judged in any 24 h, failed tries counted
WAIT_DAYS = 60        # an end that still hasn't come after this long is judged too: the thing it names may never come
AGAIN_DAYS = 7        # an ask that came back and was held again doesn't come back sooner than this, unless its new end is a date
OWNER_DAYS = 7        # an owner that last posted longer ago than this starts cold anyway: the keeper picks who takes it
JUDGE_S = 1200        # no new judgment starts this many seconds into them: the hourly service waits on this pass
BY = "holdends"

def on():
    try: return json.loads((CORE / "config.json").read_text()).get("hold_ends") is True
    except (OSError, ValueError, AttributeError): return False

def clean(s):
    """A form as given, or None when it is not one."""
    s = " ".join(str(s or "").split()); m = FORM.fullmatch(s)
    if m and s.startswith("date:"):
        try: dt.date.fromisoformat(s[5:])
        except ValueError: return None
    if m and s.startswith("post:") and ">" in s and not when(s.partition(">")[2]): return None
    return s[:200] if m else None

def own_end(ends, e, now=None):
    """An end as it is kept for this ask: `tier:off` is its own thread running again, and a post counts from now."""
    if ends == "tier:off" and (t := e.get("thread") or e.get("post")): return f"on:{t}"
    if str(ends or "").startswith("post:") and ">" not in ends: return f"{ends}>{(now or dt.datetime.now(dt.timezone.utc)).strftime('%Y-%m-%dT%H:%M:%SZ')}"
    return ends

UNTIL = r"\b(?:until|till|after|not before|no earlier than|held to|holds? to|again on|back on|reopens? on|due|once it is|from|waits? on|waiting on)\s+(?:the\s+)?(?:\w+day\s+)?(?:\d{1,2}(?::\d\d)?\s*(?:am|pm)?\s+on\s+)?"
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
def guess(why, me=None, now=None, tier=None):
    """The end a reason names in words, or "". Only a date still to come counts: most dates in a reason say where the hold came from.
    tier: the held tier the ask's thread is under now, if any."""
    why = str(why or ""); now = now or dt.datetime.now(dt.timezone.utc); today = now.date()
    for w in re.findall(r"(?<!\S)(?:date|ask|tier|release|pr|issue|on|post|file):\S+", why):
        if clean(w.rstrip(".,;)")): return clean(w.rstrip(".,;)"))
    best = None
    for m in re.finditer(UNTIL + r"(?:(\d{4})-)?(\d\d)-(\d\d)\b", why, re.I): best = best or _day(m[1], int(m[2]), int(m[3]), today)
    for m in re.finditer(UNTIL + r"(" + "|".join(MONTHS) + r")[a-z]*\.?\s+(\d{1,2})\b(?:,?\s+(\d{4}))?", why, re.I): best = best or _day(m[3], MONTHS.index(m[1].lower()) + 1, int(m[2]), today)
    for m in re.finditer(UNTIL + r"(\d{1,2})\s+(" + "|".join(MONTHS) + r")[a-z]*\b", why, re.I): best = best or _day(None, MONTHS.index(m[2].lower()) + 1, int(m[1]), today)
    if best: return f"date:{best.isoformat()}"
    m = re.search(r"\b(?:waits?|waiting|until|till|after|once|behind|depends|blocked|carried|covered|merged|duplicate|same|tracked|held|part)\b[^.;\n]{0,40}?\b(k\d{4,})\b", why, re.I)
    if m and m[1] != me: return f"ask:{m[1]}"
    m = re.search(r"github\.com/([\w.-]+/[\w.-]+)/issues/(\d+)\b", why)
    if m: return f"issue:{m[1]}#{m[2]}"
    m = re.search(r"([\w.-]+/[\w.-]+)(?:/pull/|#)(\d+)\b", re.sub(r"https?://github\.com/", "", why))
    if m: return f"pr:{m[1]}#{m[2]}"
    if tier and re.search(r"\btier\b|priorit|\bpaused?\b|\bheld by\b", why, re.I): return f"tier:{tier}"
    return ""

def _day(y, m, d, today):
    if (here := str(Path(__file__).resolve().parent)) not in sys.path: sys.path.append(here)   # python3 -I leaves it out
    import zone
    try: x = dt.date(int(y), m, d) if y else zone.near_day(m, d, today)   # "after 01-05" said in December, "until 12-30" read in January
    except ValueError: return None
    return x if x > today else None

_down = []
def _gh(args):
    if _down: return None   # it didn't answer once in this run: don't wait for it again on every hold
    try: r = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError): _down.append(1); return None
    return r.stdout.strip() if r.returncode == 0 else None
def _ver(s):
    """A version to compare: "esp32-v1.2" is 1.2, v2.4.0 equals 2.4, 2026.1-rc1 comes before 2026.1. None when there is no number."""
    m = re.search(r"(?:^|[-_/ ])v?(\d+(?:\.\d+)*)(.*)", str(s).lower())
    if not m: return None
    n = [int(x) for x in m[1].split(".")]
    while len(n) > 1 and not n[-1]: n.pop()
    return n, 0 if re.match(r"[-_.]?(rc|alpha|beta|pre|dev|a\d|b\d)", m[2]) else 1

def tiers_doc():
    """(tiers module, settings), or (None, None) when the file can't be read: then nothing is known, and nothing counts as ended.
    `missing` marks a Hive with no settings file, where the shipped default stands and names no tier of its own."""
    try:
        sys.path.insert(0, str(CORE)); import tiers
        there = (tiers.STATE / tiers.FILE).exists(); d = tiers.load(strict=True)
        return tiers, d if there else {**d, "missing": True}
    except Exception: return None, None

def stopped(T, d, tid):
    """Why a tier is off or paused, else None. Past a usage stop point is not a pause: it passes by itself within hours."""
    why = T.held(d, tid)
    return why if why and "stop point" not in why else None

_foci = {}
def tier_now(thread, posts=None):
    """(tier id, reason) when this thread's work is off or paused by its tier now, else (None, "")."""
    T, d = tiers_doc()
    if not d: return None, ""
    try:
        import focus
        if "st" not in _foci: _foci["st"] = focus.state(posts=[])
        fid = focus.focus_of(_foci["st"], thread, posts)
    except Exception as x: raise RuntimeError(f"its focus can't be read ({type(x).__name__})")   # its tier may be paused: don't guess that it runs
    t = T.tier_of(d, thread, fid); why = stopped(T, d, t)
    return (str(t), why) if why else (None, "")

def met(ends, items, now=None, gh=_gh, tiers=None, posts=None, tier_of=None):
    """(True, what happened) when the end has come, (False, "") when it has not, (None, why) when no program can tell."""
    now = now or dt.datetime.now(dt.timezone.utc); kind, _, v = str(ends or "").partition(":")
    if not clean(ends): return None, "it names nothing that ends it"
    if kind == "date":
        d = dt.datetime.fromisoformat(v).replace(tzinfo=dt.timezone.utc) + dt.timedelta(hours=8)   # morning here, not midnight UTC
        return (True, f"{v} has come") if now >= d else (False, "")
    if kind == "ask":
        e = items.get(v)
        if not e: return None, f"{v} is not in the register"
        if e.get("status") in ("done", "dropped"): return True, f"{v} is {e['status']}" + (f" ({e['evidence']})" if e.get("evidence") else "")
        return (None, f"{v} is held itself") if e.get("status") == "held" else (False, "")
    if kind == "tier":
        T, d = tiers or tiers_doc()
        if not d or d.get("missing"): return False, "the tiers can't be read"
        t = T.tier(d, v)
        if not t: return True, f"tier {v} is gone"   # tiers.tidy() drops a tier made for one pause when that pause is over; unusable() keeps misspelt ones out
        return (False, "") if stopped(T, d, t["id"]) else (True, f"tier {v} ({t['name']}) runs again")
    if kind == "on":
        d = (tiers or tiers_doc())[1]
        if not d or d.get("missing"): return False, "the tiers can't be read"
        return (False, "") if (tier_of or tier_now)(v)[0] else (True, f"{v} runs again")
    if kind == "post":
        th, _, since = v.partition(">"); since = when(since)
        if not since: return None, f"{v} has no time to count from"
        if posts is None: import asks; posts = asks.board()
        p = next((p for p in posts if p.get("from") == "person" and p.get("thread") == th and (t := when(p.get("at"))) and t > since), None)
        return (True, f"the person posted in {th} ({p.get('id')})") if p else (False, "")
    if kind == "file": return (True, f"{v} exists") if (Path.home() / Path(v).expanduser()).exists() else (False, "")
    if kind == "release":
        name, _, ver = v.partition(">")
        if "/" not in name: return None, f"{name} is no repo name"
        out = gh(["release", "view", "-R", name, "--json", "tagName", "-q", ".tagName"])
        if not out: return False, f"{name}'s releases can't be read now"
        if not _ver(out): return None, f"{name}'s release {out} has no version to compare"
        return (True, f"{name} {out} is out") if _ver(out) > _ver(ver) else (False, "")
    if kind in ("pr", "issue"):
        repo, _, n = v.partition("#"); out = gh([kind, "view", n, "-R", repo, "--json", "state", "-q", ".state"])
        if not out: return False, f"{v} can't be read now"
        return (True, f"{v} is {out.lower()}") if out in ("MERGED", "CLOSED") else (False, "")
    return None, f"only a reader can tell: {v}"

def unusable(ends, items, now=None, gh=_gh, tiers=None, posts=None, tier_of=None):
    """Why this can't be recorded as a hold's end, or "". One that has come already would send the ask back within the hour, again and again."""
    kind, _, v = str(ends).partition(":")
    if kind == "tier":
        T, d = tiers or tiers_doc()
        if d and not d.get("missing") and not T.tier(d, v): return f"there is no tier {v}"
    if kind == "post" and ">" not in v: return ""   # it counts from now, so it can't have come
    r = met(ends, items, now, gh, tiers, posts, tier_of)
    return f"{r[1]} already" if r[0] else ""

def when(s):
    try: d = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")); return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
    except ValueError: return None

def look_at(e, days=LOOK_DAYS):
    """When a hold no program can end is judged next. Counted from the last judgment or the day it was held, never from a re-hold:
    keepers wrote "still held" on 60 rows on 2026-12-21 and that kept every one of them looking fresh."""
    d = max((x for x in (when(e.get("looked")), when(e.get("status_at") or e.get("at"))) if x), default=None)
    return d + dt.timedelta(days=days) if d else None

TWIN = re.compile(r"\b(?:same|duplicate|merged|tracked|covered|carried|part of|kept)\b", re.I)
def held(items): return [e for e in items.values() if e.get("status") == "held" and e.get("kind") != "direction"]
def order(e): return (e.get("kind") == "leftover", str(e.get("when") or e.get("at") or ""))   # the person's own first, then oldest

def due(items, now=None, gh=_gh, tiers=None, posts=None, tier_of=None):
    """(ended, look): held asks whose end has come, as (ask, what happened), and those due a judgment, as (ask, why)."""
    now = now or dt.datetime.now(dt.timezone.utc); ended, look = [], []; seen = {}
    for e in sorted(held(items), key=order):
        k = e.get("ends"); k = f"on:{e.get('thread') or e.get('post')}" if k == "tier:off" else k
        try: r = seen[k] if k in seen else seen.setdefault(k, met(k, items, now, gh, tiers, posts, tier_of))
        except Exception as x: r = None, f"its end can't be checked ({type(x).__name__})"
        # Held as the same thing as an ask that is now closed: it is probably closed with it, so it is read before it goes back to work.
        if r[0] and str(k).startswith("ask:") and TWIN.search(str(e.get("why") or "")):
            if not e.get("looked") or (look_at(e) or now) <= now: look.insert(0, (e, r[1]))
        elif r[0]: ended.append((e, r[1]))
        elif r[0] is None and (look_at(e) or now) <= now: look.append((e, r[1]))
        elif r[0] is False and not str(k).startswith("date:") and (look_at(e, WAIT_DAYS) or now) <= now: look.append((e, f"{k} has not come in {WAIT_DAYS} days"))
    return ended, look

def rows_since(rows, now, *keys, days=1): return [r for r in rows if r.get("by") == BY and any(r.get(k) for k in keys) and (when(r.get("at")) or now) > now - dt.timedelta(days=days)]

def flat(s): return " ".join(str(s or "").split())
def proof(v, e, posts, items):
    """Does this verdict rest on words that are really there? Five or more of them, in the post it names, and not the post the ask itself came
    from: that one asks for the thing. The post is later than the ask: an older one can't have answered it. An ask replaced by another may name
    that ask, unless that one was dropped too: two that name each other would both be lost."""
    q = flat(v.get("quote")).lower().strip(' ."\''); i = str(v.get("evidence") or "")
    if len(re.findall(r"\w+", q)) < 5 or i in (e["id"], str(e.get("post"))): return False
    p = next((p for p in posts if p.get("id") == i), None)
    if p and not ((t := when(p.get("at"))) and (since := when(e.get("when") or e.get("at"))) and t > since): return False
    if p: return q in flat(p.get("text")).lower() or q in flat(p.get("reason")).lower()
    return v.get("verdict") == "over" and i in items and items[i].get("status") != "dropped" and q in flat(items[i].get("ask")).lower()

def owner_for(e, posts, now, sleeping=None):
    """The ask's old owner while it can still be woken and was here lately, else None: then the keeper gives it one."""
    o = str(e.get("owner") or "").lower()
    if not re.fullmatch(r"[a-z][0-9a-f]{4}", o): return None
    last = max((x for p in posts if str(p.get("from", "")).lower() == o and (x := when(p.get("at")))), default=None)
    if not last or last < now - dt.timedelta(days=OWNER_DAYS): return None
    try:
        if sleeping is None:
            import watchdog
            sleeping = watchdog._sleeping()
        why = sleeping(o)
    except Exception: return None
    return None if why and not re.search(r"\b(live|running|queued)\b", str(why)) else o

@contextlib.contextmanager
def alone(A):
    """True to the one pass that may write. A second one at the same time would count the same room twice."""
    A.STATE.mkdir(parents=True, exist_ok=True)
    with open(A.STATE / "asks-due.lock", "w") as f:
        try: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError: yield False; return
        yield True

def run(apply=False, now=None, A=None, say=print, **kw):
    """One pass. Returns the rows it wrote (or would write)."""
    if A is None: import asks as A
    if not apply: return _run(False, now, A, say=say, **kw)
    with alone(A) as mine:
        if mine: return _run(True, now, A, say=say, **kw)
    say("another pass is running: left to it"); return []

def _run(apply, now, A, gh=_gh, tiers=None, tier_of=tier_now, judge=None, sleeping=None, say=print):
    if not (tiers or tiers_doc())[1]: say("the tiers can't be read, so nobody can say what is paused: nothing comes back this time"); return []
    now = now or dt.datetime.now(dt.timezone.utc); rows = A.jsonl(A.LEDGER); items = A.ledger(); posts = A.board(); out = []
    room, looks = BACK_DAY - len(rows_since(rows, now, "back")), LOOK_DAY - len(rows_since(rows, now, "judged", "tried"))
    again, tried = {r["id"] for r in rows_since(rows, now, "back", days=AGAIN_DAYS)}, {r["id"] for r in rows_since(rows, now, "tried")}
    ended, look = due(items, now, gh, tiers, posts, tier_of)
    if (tiers or tiers_doc())[1].get("missing") and any(str(e.get("ends")).startswith(("tier:", "on:")) for e in held(items)):
        say("the tier settings are gone, though holds name tiers: nothing comes back this time"); return []
    last = {r["id"]: str(r.get("at")) for r in rows_since(rows, now, "tried", days=60)}   # one that keeps failing goes behind the rest
    look.sort(key=lambda x: last.get(x[0]["id"], "")); began = time.monotonic()
    def put(e, text, **kw):
        # Someone may have moved the ask while the judge was reading: then their word stands.
        cur = A.ledger().get(e["id"], {}) if apply else e
        if cur.get("status") != "held" or cur.get("updated") != e.get("updated"): say(f"{e['id']}: changed meanwhile, left"); return False
        r = {"id": e["id"], "at": A.iso(now), "by": BY, **kw}; out.append(r); say(f"{e['id']}: {text}")
        if apply: A.append(A.LEDGER, r)
        return True
    def back(e, what, **kw):
        nonlocal room
        t, why = tier_of(e.get("thread") or e.get("post"))
        if t: put(e, f"{what}, but its tier {t} is {why}: held for that", ends=own_end(f"tier:{t}", e), **kw); return
        if room <= 0:
            if kw: put(e, f"{what}: comes back when there is room", ends=f"date:{now.date().isoformat()}", **kw)
            return
        o = owner_for(e, posts, now, sleeping)
        if put(e, f"back ({what})" + (f", to {o}" if o else ", for the keeper to give an owner"), status="owned" if o else "open", owner=o, why=f"its hold ended: {what}", ends=None, back=True, **kw): room -= 1
    def settle(e, vs):
        a, b = vs; same = a.get("verdict") == b.get("verdict"); j = {"judged": True, "looked": A.iso(now)}
        sure = same and all(v.get("quoted") and v.get("sure") == "yes" for v in vs)
        if sure and a["verdict"] in ("done", "over") and all(proof(v, e, posts, A.ledger() if apply else items) for v in vs):
            put(e, f"{a['verdict']}: {a.get('why')}", status="done" if a["verdict"] == "done" else "dropped", evidence=str(a["evidence"]), why=f"judged twice: {a.get('why')}"[:400], **j)
        elif sure and a["verdict"] in ("start", "person"):
            back(e, ("nothing holds it now: " if a["verdict"] == "start" else "it may need the person, weigh that first: ") + str(a.get("why"))[:300], **j)
        else:
            k = next((c for v in vs if v.get("verdict") == "wait" and (c := own_end(clean(v.get("ends")), e, now)) and not unusable(c, items, now, gh, tiers, posts, tier_of)), None)
            put(e, "still held" + (f", ends {k}" if k else ""), **({"ends": k} if k else {}), **j)
    for e, what in ended:
        if e["id"] in again and not str(e.get("ends")).startswith("date:"): continue
        try: back(e, what)
        except Exception as x: say(f"{e['id']}: left as it is ({type(x).__name__}: {str(x)[:120]})")
    if judge is None: judge = judge_twice()
    for e, why in [x for x in look if x[0]["id"] not in tried][:max(0, looks)] if apply else []:
        if time.monotonic() - began > JUDGE_S: say("the rest is judged next time: the reads are slow"); break
        try: vs = judge(e); bad = "" if len(vs) == 2 else "no answer"
        except A.Limited as x: say(f"{e['id']}: not judged, the login is at its limit ({str(x)[:120]})"); break   # the next hour tries again
        except Exception as x: vs, bad = [], f"{type(x).__name__}: {str(x)[:120]}"
        if not bad:
            try: settle(e, vs)
            except Exception as x: bad = f"{type(x).__name__}: {str(x)[:120]}"
        if bad:   # counted, and not tried again for a day: one ask that can't be read must not use up every run
            say(f"{e['id']}: not judged ({bad})"); r = {"id": e["id"], "at": A.iso(now), "by": BY, "tried": True}; out.append(r); A.append(A.LEDGER, r)
    if not apply: say(f"-- {len(held(items))} held; {len(ended)} ended ({max(room, 0)} more may come back today), {len(look)} due a judgment (at most {LOOK_DAY} a day)")
    return out

def judge_twice():
    """A judge that reads each ask twice. The board is loaded once, at the first ask: it takes 12 s and 600 MB."""
    have = []
    def judge(e):
        import asks as A, heldlook as H
        if not have: have.extend((H.Board(), H.history()))
        items = A.ledger(); return [v for _ in range(2) for v in H.judge([e], have[0], items, have[1])[:1]]
    return judge
