#!/usr/bin/env python3
"""Of the asks that reached the person, how many they acted on. Read weekly by a row of `hive improve log`.

  asksread.py [WEEKS]   one line a week: shown, acted on, put away, neither; then the finished asks read again a day later (closelook.py)
  asksread.py pct       acted on per 100 shown, over the last seven days that have had two days to be answered
  asksread.py weekly    the last four weeks, posted in thread `progress` (hive-asks-weekly.timer, Mondays)

An ask is a line of a project card, a For you line or a bar that ends "Needs the person:". The same ask in near words is one ask, dated when it
first showed. What putaway.py or asklook.py folds now is left out. Acted on: the person wrote in a thread the ask names (or stands in) within
two days of it. That is a loose sign: they may have written there about something else, and a sign-in done with no word is missed. So read the
rate against last week's, not as a score. An ask that names no thread can't be read, and is counted apart.
Finished asks: the person's own, in the same weeks, by the day closelook.py read them; counted as `hive steer` counts person_held_next_day_pct.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path
CORE = Path(__file__).resolve().parent
if str(CORE) not in sys.path: sys.path.insert(0, str(CORE))
import asklook as L, closelook as C, focus, foryou, putaway as P
DAY, ANSWER, BAR = 86400, 2 * 86400, re.compile(r"Needs the person:\s*(.+)")
LOOKS = C.ROWS

def rows(path, word):
    try: f = open(path, errors="replace")
    except OSError: return
    with f:
        for line in f:
            if word not in line: continue
            try: r = json.loads(line)
            except ValueError: continue
            if isinstance(r, dict): yield r

def shown(since):
    """Every ask that showed since then, oldest first, one for each wording."""
    out, seen = [], set()
    def add(a):
        a["text"] = P.flat(a["text"]); k = (a["src"], a.get("focus") or a["th"], a["text"])
        if len(a["text"]) > 8 and k not in seen and not foryou.NOTHING.match(a["text"]): seen.add(k); out.append(a)
    for r in rows(P.FOCUS, '"summary"'):
        if r.get("kind") == "summary" and P.secs(r.get("at")) >= since:
            for b in focus.parse_summary(r.get("text") or "")["needs"]: add({"src": "summary", "focus": r.get("focus"), "th": None, "text": b, "t": P.secs(r["at"])})
    for r in rows(L.BARS, "Needs the person"):
        last = [x for x in str(r.get("text") or "").splitlines() if x.strip()][-1:]
        if last and P.secs(r.get("at")) >= since and (m := BAR.search(last[0])): add({"src": "bar", "th": r.get("thread"), "text": m[1], "t": P.secs(r["at"])})
    for r in rows(P.BOARD, "or you:"):
        if re.fullmatch("a[0-9a-f]{4}", str(r.get("from"))) and P.stamp(r.get("at")) >= since and (line := P.for_you(r.get("text"))):
            add({"src": "live", "th": r.get("thread"), "post": r.get("id"), "text": line, "t": P.stamp(r["at"])})
    return sorted(out, key=lambda a: a["t"])

def once(asks_):
    """The same ask in near words is one, under the first, and so are the post, the bar and the card line an agent writes of one ask within half an hour. The threads the later ones name are kept."""
    out = []
    for a in asks_:
        ths = P.threads(a["text"]) | ({a["th"]} if a.get("th") else set())
        same = next((o for o in reversed(out) if a["t"] - o["last"] < 14 * DAY and P.alike(o, a) or a["src"] not in o["srcs"] and ths & o["ths"] and a["t"] - o["last"] < 1800), None)
        if same: same["ths"] |= ths; same["srcs"].add(a["src"]); same["last"] = a["t"]
        else: out.append({**a, "ths": ths, "srcs": {a["src"]}, "last": a["t"]})
    return out

def folded():
    """Ids of the asks held off the page now, by either check that is on."""
    ids = {i for i, r in P.load().items() if r.get("key")} if P.on() else set()
    return ids | ({i for i, r in L.load()["asks"].items() if r.get("fold")} if L.on() else set())

def read(t0, t1):
    """{shown, acted, away, neither, unread} for the asks that first showed from t0 to t1."""
    off = folded(); wrote, away = {}, [e for e in P.entries() if e["what"] != "back"]
    for p in rows(P.BOARD, '"person"'):
        if p.get("from") == "person": wrote.setdefault(p.get("thread"), []).append(P.stamp(p.get("at")))
    n = {"shown": 0, "acted": 0, "away": 0, "neither": 0, "unread": 0}
    keys = {e["key"] for e in away}
    for a in once([x for x in shown(t0 - 14 * DAY) if P.ask_id(x) not in off and x["t"] < t1]):   # two weeks earlier: a repeat of an older ask is not a new one
        if not t0 <= a["t"] < t1: continue
        if any(a["t"] < t <= a["t"] + ANSWER for th in a["ths"] for t in wrote.get(th, [])): k = "acted"
        elif P.page_key(a) in keys or any(P.alike(e, a) for e in away): k = "away"
        else: k = "neither" if a["ths"] else "unread"
        n[k] += 1; n["shown"] += k != "unread"
    return n

def held(t0, t1, gone=None):
    """The week's words on finished asks: how many closelook.py read a day later, in how many it found a part missing or nothing tried, how many went back; and, given its lapsed(), how many
    it never read. "" when there was nothing to read."""
    rs = [r for r in rows(LOOKS, '"v"') if r.get("v") in ("ok", "left", "untried") and r.get("kind") != "leftover" and t0 <= P.stamp(r.get("at")) < t1]
    left, new, back = (sum(map(f, rs)) for f in (lambda r: r["v"] == "left", lambda r: r["v"] == "untried", lambda r: bool(r.get("back"))))
    miss = [k for at, k in gone or () if t0 <= at < t1]; own = sum(k != "leftover" for k in miss)
    if not rs and not miss: return ""
    out = f"{len(rs)} read again, {left} with a part missing, {new} said to work but never tried ({round(100 * (left + new) / len(rs), 1)}% together), {back} sent back to be finished" if rs else "none read again"
    return out if gone is None else out + f"; never read: {own} of theirs, {len(miss) - own} that agents had left over"

def pct(n): return round(100 * n["acted"] / n["shown"], 1) if n["shown"] else 0.0

def main():
    end = time.time() - ANSWER; arg = sys.argv[1] if len(sys.argv) > 1 else "4"
    if arg == "pct": return print(pct(read(end - 7 * DAY, end)))
    if arg != "weekly" and not arg.isdigit(): sys.exit(__doc__)
    out, back, gone = [], [], C.lapsed()
    for w in reversed(range(4 if arg == "weekly" else int(arg))):
        t0, t1 = end - (w + 1) * 7 * DAY, end - w * 7 * DAY; n = read(t0, t1); h = held(t0, t1, gone)
        if h: back.append(f"week to {P.day(t1)}: {h}")
        out.append(f"week to {P.day(end - w * 7 * DAY)}: {n['shown']} shown, {n['acted']} acted on ({pct(n)}%), {n['away']} put away, {n['neither']} neither; {n['unread']} name no thread")
    if arg != "weekly": return print("\n".join(out + back))
    text = "Asks that reached the person, and how many they acted on within two days:\n\n- " + "\n- ".join(out) + "\n\nRead it against the week before, not as a score: any word of theirs in the ask's thread counts as acting." + ("\n\nTheir finished asks, read again by a model a day after they were closed:\n\n- " + "\n- ".join(back) if back else "") + "\n\nCounted by `core/asksread.py`.\n\nDone: the weekly reading."
    hive = next((CORE / n for n in ("hive", "hive") if (CORE / n).exists()), CORE / "hive")   # an installed Hive's CLI is called hive
    sys.exit(subprocess.run([sys.executable, str(hive), "post", "--thread", "progress"], input=text, text=True, env={**os.environ, "HIVE_NAME": "progress"}).returncode)

if __name__ == "__main__": main()
