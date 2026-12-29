"""Who holds an ask that isn't done: the person, or the agents. Read from records, never from chat words (projects/hive-meta/done-check/holder-bar.md).

hive steer counts the person's asks that got done. Of the rest, some wait on a step only the person can take, and no agent can move those (a59e5, 28 Dec: 13 of 30).
The records, in the order they are read:
1. The ask's own rows in the register (asks.py). One an agent owns, or that nobody has taken: agent. One that stands on the person: person. A held or dropped row whose
   reason names another ask or For you post that stands on the person: person, and it is that same wait. Held for any other reason: agent.
2. No row of its own, or only done ones, and the day-after look still found a part missing: an ask on the person or an open For you line in the same chat, when it is about
   the missing part (they share SAME words or more).
3. What the look says is missing, when it names the person's step itself ("awaits approval", "waits for the person to").
Nothing found: agent."""
import collections, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asks, away

SAME = 2
LATER_S = 24 * 3600   # records are read as they stood a day after the look: a keeper has sorted the ask by then, and the person's step, once taken, doesn't turn the wait into a miss
IDS = re.compile(r"(?<![\w/])(k\d{4,}|[0-9a-f]{12})(?![\w/])")
REPLY = re.compile(r"\s*(?:@\S+\s+)?reply to message ([0-9a-f]{12})\b")
STEP = re.compile(r"\b(?:await(?:s|ing)|wait(?:s|ing)? (?:for|on)|needs?) (?:for )?(?:the person(?:'s)?|their|your)(?! (?:dislikes|said))\b|\bawait(?:s|ing) approval\b"
                  r"|\bthe person (?:must|has to|needs to|still has to)\b|\bneeds? an? paid\b", re.I)
PLAIN = set("the a an and or of to in on for with is are was were be been it its this that not no only but by from at as so if still yet never any all one two both them they their person person's agent agents "
            "said says say asked ask post posts posted thread chat done make made need needs wait waits waiting until than then there here has have had can could will would did does doesn't isn't wasn't "
            "find found part left live open new nothing work works working show shown them which what when who how first last more most other others also into out up down over dash hive press".split())


def words(s): return {w[:-1] if len(w) > 4 and w.endswith("s") else w for w in re.findall(r"[a-z0-9][a-z0-9'.-]*[a-z0-9]", str(s or "").lower()) if w not in PLAIN and len(w) > 2}


def holder(post, look, items, for_yous):
    """(person | agent, the record it stands on, the rule). post: the person's post. look: its day-after row, or {}. items: the register. for_yous: the open lines (away.for_yous)."""
    own = [(k, e) for k, e in items.items() if str(e.get("post")) == str(post.get("id")) and e.get("status") != "standing" and e.get("kind") != "direction"]
    waits = {k for k, e in items.items() if e.get("status") == "person"}; lines = {str(r["post"]): r for r in for_yous}
    for k, e in own:
        if e.get("status") in ("open", "owned"): return "agent", k, "an agent has it" if e["status"] == "owned" else "nobody has it"
    for k, e in own:
        if e.get("status") == "person": return "person", k, "ask on the person"
    for k, e in own:
        if e.get("status") not in ("held", "dropped"): continue
        for x in IDS.findall(f"{e.get('why') or ''} {e.get('ends') or ''}"):
            if x in waits: return "person", x, "same wait"
            if x in lines: return "person", (lines[x]["asks"] or [x])[0], "same wait"
    for k, e in own:
        if e.get("status") == "held": return "agent", k, "held"
    miss = f"{look.get('missing') or ''} {look.get('why') or ''}"; mw = words(miss); best = (SAME - 1, None)
    at = away.stamp(post.get("at")) or 0
    for k in sorted(waits):
        e = items[k]
        if e.get("thread") == post.get("thread"): best = max(best, (len(mw & words(f"{e.get('ask')} {e.get('why')}")), k), key=lambda b: b[0])
    for r in for_yous:
        if r.get("thread") == post.get("thread") and (r.get("at") or 0) >= at: best = max(best, (len(mw & words(r.get("whole") or r["text"])), (r["asks"] or [str(r["post"])])[0]), key=lambda b: b[0])
    if best[1]: return "person", best[1], "wait in the chat"
    if STEP.search(miss): return "person", str(post.get("id")), "the look names their step"
    return "agent", own[0][0] if own else str(post.get("id")), "no record"


def as_of(t, posts, ledger, closed):
    """(register, open For you lines) as they stood at t. The two live files away.py reads by itself (closed lines, pending approvals) are cut to t too, where they carry a time."""
    keep = asks.jsonl, away.closed_for_yous
    try:
        asks.jsonl = lambda p: [r for r in ledger if (away.stamp(r.get("at")) or 0) <= t]
        items = asks.ledger()
        away.closed_for_yous = lambda: {k: e for k, e in closed.items() if (away.stamp(e.get("at")) or 0) <= t}
        return items, away.for_yous([p for p in posts if (away.stamp(p.get("at")) or 0) <= t], items, away.needs_order()[1], t - away.FOR_YOU_DAYS * 86400, latest_only=True)
    finally: asks.jsonl, away.closed_for_yous = keep


def sort(runs, now, posts=None, ledger=None, closed=None):
    """runs: [(post id, look row or {}, epoch the run ended)], the not-done ones. One row an ask: {"post", "holder", "record", "rule", "posts"}; the latest run speaks for it."""
    posts = asks.board() if posts is None else posts; ledger = asks.jsonl(asks.LEDGER) if ledger is None else ledger
    closed = away.closed_for_yous() if closed is None else closed
    by = {str(p.get("id")): p for p in posts}; views, out = {}, collections.OrderedDict()
    for pid, look, ended in sorted(runs, key=lambda r: r[2]):
        if str(pid) not in by: continue
        t = min(now, (away.stamp(look.get("at")) or ended + LATER_S) + LATER_S); t = min(now, -(-t // 43200) * 43200)   # twice a day is close enough, and reads the board once per half day
        if t not in views: views[t] = as_of(t, posts, ledger, closed)
        who, rec, rule = holder(by[str(pid)], look, *views[t])
        if rec == str(pid) and (m := REPLY.match(str(by[rec].get("body") or by[rec].get("text") or ""))):   # "Start now" pressed on an older ask of theirs: that ask, not a second one. Who holds it stays as read above
            rec = next((k for k, e in views[t][0].items() if str(e.get("post")) == m[1] and e.get("status") not in ("standing", "done")), rec)
        old = out.pop(rec, None)
        out[rec] = {"post": str(pid), "holder": who, "record": rec, "rule": rule, "posts": sorted({str(pid), *(old["posts"] if old else ())})}
    return list(out.values())
