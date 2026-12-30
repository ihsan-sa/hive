#!/usr/bin/env python3
"""What still waits on the person, put to an agent at the moment it can answer: at Stop where the person has just written (inbox.person_waits), on writing a second wait in a thread (`hive post`, `hive asks person`), and on closing a thread's last one under a bar that still says it waits.
Warns and shows, never refuses; each reminder at most once per run, one line per item. The causes and counts are in projects/rsi-lab/simuse/foryou-pass.md.

`waits.py answered | threads-pct | decidable | repeats` prints the numbers `hive improve log --check` reads."""
import json, os, re, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))   # asks.py runs with -I, which leaves this folder off the path
import away, asks, foryou

MAX_ROWS = 8
JUST = 120      # seconds: the post that wakes a run comes a moment before the run's start
MAX_SHOWS = 2   # to one agent: at first, and once more after the person next writes there; in a thread they use daily, more would block every run over an old line

def agent():
    """The running agent's name, or None for a person, a door or a free agent (kept light, as hive's remind_asks)."""
    name = os.environ.get("HIVE_NAME", "")
    return name if away.AGENT.match(name) and not name.startswith("f") and not os.environ.get("HIVE_DOOR") else None

def once(kind):
    """True the first time this run asks for this reminder, and marks it. No run record means no run, so no reminder."""
    name = agent()
    if not name: return False
    try: at = json.loads((away.HOME / "run" / f"{name}.json").read_text()).get("at")
    except (OSError, ValueError): return False
    if not at: return False
    mark = away.STATE / "nudged-waits" / f"{name}.{kind}"
    try:
        if mark.read_text() == at: return False
    except OSError: pass
    mark.parent.mkdir(parents=True, exist_ok=True); mark.write_text(at)
    return True

def short(s, n=100): return " ".join(str(s or "").split())[:n]

def rows(o):
    """One dict per open item in an open_on_person answer. A For you tied to an open ask is that ask's line, so the ask alone stands for both."""
    out = [{"id": e["id"], "kind": "ask", "thread": e.get("thread") or e.get("post") or "asks", "at": away.stamp(e.get("at")), "text": e.get("ask"), "from": str(e.get("by") or "")} for e in o["asks"]]
    ids = {r["id"] for r in out}
    return out + [{"id": str(r["post"]), "kind": "for_you", "thread": r["thread"], "at": r["at"], "text": r["text"], "from": str(r.get("from") or "")} for r in o["for_yous"] if not ids & set(r.get("asks") or [])]

def label(r): return r["id"] if r["kind"] == "ask" else f"For you {r['id']}"

def in_thread(thread, skip_post=None, skip_ask=None):
    """What already waits on the person in this thread, leaving out the item just written: with it on the board, it would replace the older line it restates."""
    posts = [p for p in away.lines(away.HOME / "board.jsonl") if str(p.get("id")) != str(skip_post)]
    items = {i: e for i, e in asks.ledger().items() if i != skip_ask}
    return [r for r in rows(away.open_on_person(posts=posts, items=items)) if r["thread"] == thread]

def same_wait(thread, undo, skip_post=None, skip_ask=None):
    open_here = in_thread(thread, skip_post, skip_ask)
    if not open_here or not once("same-wait"): return None
    me = agent()
    theirs = [r for r in open_here if r.get("from") and r["from"] != me]   # another agent's first: in the relays (hive-mail-outbound 11-27) the poster closed its own older line and left the other agent's duplicate open
    open_here = theirs + [r for r in open_here if r not in theirs]
    said = "\n".join(f"{label(r)}" + (f" ({r['from']})" if r in theirs else "") + f": {short(r['text'])}" for r in open_here[:MAX_ROWS])
    other = f"\n{theirs[0]['from']} already waits on the person here ({label(theirs[0])}): if it is the same thing, close yours and add to theirs, not the other way round." if theirs else ""
    return f"This thread already has open on the person:\n{said}{other}\nIs yours the same wait? Then point to that one instead of opening another: {undo}"

PLAN_DAYS = away.FOR_YOU_DAYS   # no list of the person's looks back further than this
def undated(text, now=None):
    """What `hive post` says in place of posting an agent's For you line that has no "by DATE, else ...", or None. With money, a secret, an account, their name or a deletion in it,
    the only thing that may follow "else" is "it stays undone": silence is never their word for one of those (blind panel R5-3)."""
    now = now or time.time()
    for l in foryou.lines(text):
        if foryou.NOTHING.match(l): continue
        p, word = away.plan(l, now), away.red(l); day = away.dt.datetime.fromtimestamp(now + 3 * 86400, away.promises.LOCAL); eg = f"{day.day} {day:%B}"
        if not p: say = (f'The For you line says neither by when nor what happens without an answer. End it with a date and one of these: "by {eg}, else it stays undone", or "by {eg}, else I <what you will do>". '
                         + (f'This one has "{word}" in it, so it takes the first. ' if word else "") + "You are woken on that date if no answer came.")
        elif p[0] > now + PLAN_DAYS * 86400: say = f"The date in the For you line is more than {PLAN_DAYS} days off, and the person's list goes back no further. Name a nearer one; you can ask again then."
        elif word and not away.UNDONE.match(p[1]): say = f'The For you line has "{word}" in it. For money, a key or password, an account, an approval, their name or a deletion, no answer is never a yes: write "by {eg}, else it stays undone".'
        else: continue
        return f"hive post: nothing posted. {say} (`--as-written` posts it as it is.)"
    return None

def on_for_you(text, thread, pid):
    """After `hive post` with a For you line, in a thread that already has one open."""
    lines = [l for l in foryou.lines(text) if not foryou.NOTHING.match(l)]
    if not lines: return None
    try: import putaway
    except Exception: putaway = None
    said = putaway and putaway.notice([{"src": "live", "th": thread, "post": pid, "text": " ".join(lines), "t": time.time()}], how=f'Close it (`hive foryou close {pid} --why "put away"`)')
    return "\n".join(x for x in (said, same_wait(thread, f'`hive foryou close {pid} --why "same wait as ID"`, naming the open one.', skip_post=pid)) if x) or None

def on_person(id_, why):
    """After `hive asks person`: the six-way test on the reason, and any wait already open in the thread."""
    e = asks.ledger().get(id_) or {}
    notes = [foryou.ask_advice(id_)] if foryou.decidable(why) and once("decide") else []
    if same := same_wait(e.get("thread") or e.get("post") or "asks", f'`hive asks drop {id_} --why "same wait as ID"`, naming the open one.', skip_ask=id_): notes.append(same)
    return "\n".join(notes) or None

def open_threads():
    """The threads with something open on the person now: taken before a close, for bar_note."""
    return set(away.open_on_person()["threads"])

def bar_reason(text):
    """The reason word a bar ends on, as away.bar_done reads it."""
    for line in reversed(str(text or "").splitlines()):
        if m := away.REASON.match(line.strip()): return m[1]
    return None

def bar_note(before):
    """After a close: the threads it emptied whose bar still ends `Needs the person:`."""
    if not before: return None
    bars = {e["thread"]: str(e.get("text") or "") for e in away.lines(away.STATE / "thread-status.jsonl") if e.get("thread")}
    gone = [t for t in sorted(before - open_threads()) if bar_reason(bars.get(t)) == "Needs the person"]
    if not gone or not once("bar"): return None
    return "Nothing is open on the person in these threads now, but the bar still ends `Needs the person:`. If the wait is over, write the bar again with `hive status THREAD`:\n" + "\n".join(gone[:MAX_ROWS])

def person_posts(posts):
    """{thread: [(epoch, post id)]} of what the person wrote."""
    heard = {}
    for p in posts:
        if str(p.get("from", "")).lower() in away.PERSON and (t := away.stamp(p.get("at"))): heard.setdefault(p.get("thread"), []).append((t, p.get("id")))
    return heard

def at_stop(name, at, thread, posts, items, seen, now=None):
    """Items to put to a run as it stops, where the person may have answered in words no rule reads: older than the run, in a thread it woke in or posted in, and the person has written there since. For a For you line that is any time since it opened; an ask is read against their posts by the register, so there it is only what they wrote while this run was going. One they have said nothing about clears without this: a For you line names a date, and its agent is woken then.
    Until 12-29 a post of the run's own in the thread was enough: over the two weeks before, 358 held stops showed 684 items and 18 of them were closed there. This rule would have held 56 of the 358, and kept 8 of the 18 (blind panel R17-7).
    An item comes once per agent, and one time more if the person writes in its thread after that. Updates seen, {item: [time of the person's latest post in its thread when shown, times shown]}."""
    t0, now = away.stamp(at), now or time.time()
    touched = {thread} | {p.get("thread") for p in posts if p.get("from") == name and (away.stamp(p.get("at")) or 0) >= t0}
    heard, out = person_posts(posts), []
    if not touched & set(heard): return out
    live = rows(away.open_on_person(now=now, posts=posts, items=items))
    for gone in set(seen) - {r["id"] for r in live}: del seen[gone]
    for r in live:
        if r["at"] is None or r["at"] >= t0 or r["thread"] not in touched: continue
        said = heard.get(r["thread"], [])
        after = [x for x in said if x[0] > (r["at"] if r["kind"] == "for_you" else max(r["at"], t0 - JUST))]
        if not after: continue
        last, shows = seen.get(r["id"], (0, 0))
        if shows >= MAX_SHOWS or (shows and not any(x[0] > last for x in said)): continue
        seen[r["id"]] = [max((x[0] for x in said), default=0), shows + 1]
        out.append({**r, "heard": after[-1][1]})
    return out

def stop_text(items):
    said = "\n".join(f"{label(r)} in {r['thread']}: {short(r['text'])} (the person posted {r['heard']} after it)" for r in items[:MAX_ROWS])
    return ("These wait on the person, and they have written in the thread since. If that settled one, close it with that post: "
            '`hive foryou close POST --why "settled by POSTID"` or `hive asks done ID --evidence POSTID`. If it still waits, leave it:\n' + said)

def answered(posts=None, items=None):
    """Open items whose thread got a person post and then an agent post, with the item still open: the week check for the wait that ended."""
    posts = list(away.lines(away.HOME / "board.jsonl")) if posts is None else posts
    heard, n = person_posts(posts), 0
    agents = {}
    for p in posts:
        if away.AGENT.match(str(p.get("from", ""))) and (t := away.stamp(p.get("at"))): agents[p.get("thread")] = max(agents.get(p.get("thread"), 0), t)
    for r in rows(away.open_on_person(posts=posts, items=asks.ledger() if items is None else items)):
        after = [t for t, _ in heard.get(r["thread"], []) if r["at"] and t > r["at"]]
        n += bool(after and agents.get(r["thread"], 0) > min(after))
    return n

def threads_pct():
    """Open threads per 100 open rows: 100 means no thread carries a wait twice."""
    o = away.open_on_person(); n = len(o["asks"]) + len(o["for_yous"])
    return round(100 * len(o["threads"]) / n, 1) if n else 100.0

def decidable():
    """Asks waiting on the person whose reason names none of the six."""
    return sum(foryou.decidable(e.get("why")) for e in asks.ledger().values() if e.get("status") == "person" and e.get("kind") != "direction")


STOP = set("a an and are as at be but by can do for from has have i if in is it its it's me my no not of on or our so than that the their them then there this to up us was we what when which will with would you your yours yes say said just one".split())
STOP |= set("they out come all first".split())  # a3973, 12-01: filler that kept the 12-01 pool sign-in For you under 60% against ask k3122
ROUTE = set("warden slack sudo word send sent line box post thread reply type paste message board".split())  # how to send, not what: 3 of 11 replay hits matched only on these (aa008, 2026-11-25)
WINDOW = 14 * 86400

def words(line):
    """The content words of a For you line: lower case, 3 letters or more, common words and route words left out, code spans removed."""
    line = foryou.SPAN.sub(" ", str(line))   # a command or a quoted word is the route, not the thing asked
    ws = {re.sub(r"'s$", "", w) for w in (x.strip(".,;:!?()[]{}'\"`*_") for x in line.lower().split())}
    ws = {w for w in ws if len(w) >= 3 and w not in STOP and w not in ROUTE}
    return {SAME.get(w, w) for w in ws}

# one word for each spelling of a sign-in: the two missed login repeats (11291910ef21, 12010006f4d7 after 112421136b6e) shared only 3 words with it (a3973, 2026-12-01)
SAME = {w: "signin" for w in "login logins log-in logged signing sign sign-in sign-ins signin signed re-login relogin".split()} | {"accounts": "account", "settings": "setting"}
# a line naming every word of one topic asks the same thing as another that does, whatever else it says
TOPICS = [{"claude", "signin"}]

def answers(p, post_id, author):
    """The person's post p may answer For you post_id from author: it replies to that post, or names the author (@author in the text, or in to). For a warning to an agent, so wider than away.for_yous, which takes a line off."""
    to = p.get("to") if isinstance(p.get("to"), list) else [p.get("to") or ""]
    return str(p.get("reply_to") or "") == post_id or bool(re.search(rf"@{re.escape(author)}\b", str(p.get("text") or "").lower())) or author in {str(x).lower().lstrip("@") for x in to}

def alike(a, b, topics=True):
    """Two For you lines ask the same thing: both name a whole TOPICS entry, or at least 4 content words shared, and 60% of the shorter line's. Replaying 14 days of the board, this caught the sign-in and H4-yes repeats."""
    common = a & b
    if topics and any(t <= common for t in TOPICS): return True
    return len(common) >= 4 and len(common) >= 0.6 * min(len(a), len(b))

# the ending every For you line has had since 12-26 (bfa1e53e) and the button it names say how to answer, not what is asked
STOCK = set("approve approved press button pick else".split())
BY = re.compile(r"[,;]?\s*\bby\s+[^.,;:!?]{1,40}$", re.I)

def subject(line):
    """words() of a line without its "by DATE, else it stays undone" and without the button words: what is left is the thing asked. repeats() compares only this.
    a797a, 2026-12-27: 14 of the 22 warnings in the week to 12-27 matched nothing but "press Approve by DATE, else it stays undone" with an unrelated ask. What follows "else" stays in when it names something.
    abf25, 2026-12-30: that left the same thread out, on the idea that a second "press Approve" there is the same button asked again. All 5 warnings in the three days after were for a new thing, 4 of them on these words alone. Over the last 28 days the change drops 12 warnings, one of them a real repeat (12270025b313)."""
    line = " ".join(str(line or "").split())
    if m := away.ELSE.search(line):
        line = BY.sub("", line[:m.start()]) + ("" if away.UNDONE.match(m[1].strip()) else " " + m[1]) + line[m.end():]
    return words(line) - STOCK

def repeats(text, thread, pid, posts, open_ids, now=None, open_asks=()):
    """For you lines in a new post that restate one from the last 14 days which is still open in another thread, or which the person may have answered since (a reply to it, or a post in its thread naming its author; another person post there isn't an answer). [(kind, earlier post, its thread, the person's post or None)], one per earlier post. The same thread's open line is same_wait's."""
    now = now or time.time()
    new = [l for l in foryou.lines(text) if not foryou.NOTHING.match(l)]
    if not new: return []
    mine = [subject(l) for l in new]
    posts = list(posts)
    out, said = [], {}
    for p in posts:
        if str(p.get("from", "")).lower() in away.PERSON and (t := away.stamp(p.get("at"))): said.setdefault(p.get("thread"), []).append((t, p.get("id"), p))
    for p in posts:
        if str(p.get("id")) == str(pid) or str(p.get("from", "")).lower() in away.PERSON: continue
        at = away.stamp(p.get("at"))
        if not at or at < now - WINDOW or not foryou.FOR_YOU.search(str(p.get("text") or "")): continue
        t, i = p.get("thread"), str(p.get("id"))
        if not any(alike(n, subject(l)) for l in foryou.lines(p.get("text")) for n in mine): continue
        if i in open_ids:
            if t != thread: out.append(("open", i, t, None))
        elif after := [x for x in said.get(t, []) if x[0] > at and answers(x[2], i, str(p.get("from", "")).lower())]:
            out.append(("answered", i, t, after[0][1]))
    for a in open_asks:   # a3973, 12-01: boxwatch's For you 12010006f4d7 restated ask k3122 (the same four pool sign-ins), open since 11-26 in another thread; asks live in asks.jsonl, not in For you lines, so nothing compared them. Words only: an ask is a long title, and the Claude + sign-in topic matched two demo-hive asks (k3749, k3754) that only mention a login
        if a.get("thread") != thread and any(alike(n, subject(a.get("ask", "")), topics=False) for n in mine): out.append(("ask", str(a.get("id")), a.get("thread"), None))
    return out

def on_repeat(text, thread, pid):
    """After `hive post` with a For you line: a line asked before and still open elsewhere, or already answered."""
    if not foryou.FOR_YOU.search(str(text or "")): return None
    posts = list(away.lines(away.HOME / "board.jsonl"))
    on = away.open_on_person(posts=posts)
    open_ids = {str(r["post"]) for r in on["for_yous"]}
    found = repeats(text, thread, pid, posts, open_ids, open_asks=on.get("asks", []))
    if not found: return None
    shown = once("repeat")
    try:   # ad59f, 12-10: the 12-01..07 inflow read could not say whether the warning fired; one row per hit, shown or held by once()
        with (away.HOME / "log.jsonl").open("a") as fh:
            fh.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime()), "event": "repeat_warned", "name": os.environ.get("HIVE_NAME", ""),
                                 "post": pid, "thread": thread, "matched": [[k, i, t] for k, i, t, _ in found[:MAX_ROWS]], "shown": shown}) + "\n")
    except OSError: pass
    if not shown: return None
    said = []
    for kind, i, t, heard in found[:MAX_ROWS]:
        if kind == "ask": said.append(f"Ask {i} in thread {t} already asks the person this and is still open (`hive asks list`).")
        elif kind == "open": said.append(f"For you {i} in thread {t} already asks this and is still open.")
        else: said.append(f"For you {i} in thread {t} asked this before, and the person wrote there after it ({heard}).")
    return ("Your For you line repeats an earlier one:\n" + "\n".join(said) +
            f"\nIf it is the same wait, close yours (`hive foryou close {pid} --why \"same wait as POST\"`) or point to the open one. If they answered, act on their answer; ask again only if something changed, and say what.")

def repeat_count(days=7, posts=None, now=None):
    """Agent posts in the last `days` days whose For you line restated an earlier one (open now in another thread, or answered by then): the week check for on_repeat. 14 days before it landed (2026-11-25): 11 of 121."""
    now = now or time.time()
    posts = list(away.lines(away.HOME / "board.jsonl")) if posts is None else posts
    open_ids = {str(r["post"]) for r in away.open_on_person(posts=posts)["for_yous"]}
    n = 0
    for k, p in enumerate(posts):
        at = away.stamp(p.get("at"))
        if not at or at < now - days * 86400 or not away.AGENT.match(str(p.get("from", ""))): continue
        n += bool(repeats(p.get("text"), p.get("thread"), p.get("id"), posts[:k], open_ids, now=at))
    return n

if __name__ == "__main__":
    do = {"answered": answered, "threads-pct": threads_pct, "decidable": decidable, "repeats": repeat_count}.get((sys.argv[1:] or [""])[0])
    if not do: sys.exit("usage: waits.py answered | threads-pct | decidable | repeats")
    print(do())
