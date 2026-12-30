#!/usr/bin/env python3
"""Keep each thread's two-line status bar fresh (`hive status`). Run by hive-thread-status.timer every hour; a run sets its own bars at its end (inbox.run_end_bars), so this only picks up what that missed.
Finds threads with a post newer than their status (and active in the last 6 h), and if there are any posts one brief that starts a
single Haiku agent in thread `thread-status` to read them and set the statuses. No model cost when nothing changed."""
import json, os, re, subprocess, sys, time
from datetime import datetime, timezone
HOME = os.path.expanduser("~")
SKIP = {"thread-status", "watchdog", "keeper", "improve", "side"}
MAX = 20
READ_MAX = 60_000  # characters of a thread with no bar that one sweep reads
BAR_MAX = 900  # as hive status keeps (STATUS_MAX in core/hive); the brief names it, because 27 of 50 runs only met it when lines were cut
WAIT_HOLD = 24 * 3600  # a `Waiting:` bar an agent set is theirs for this long: the agent changes it when the wait ends
WAITED_ON = re.compile(r"(?<![\w/.-])@?`?([aw][0-9a-f]{4})\b")  # ... unless an agent the line names has posted there since: then what it says may be over

def ts(s):
    try: return datetime.fromisoformat(s).replace(tzinfo=datetime.fromisoformat(s).tzinfo or timezone.utc).timestamp()
    except (ValueError, TypeError): return 0

def stale():
    last, n, by = {}, {}, {}
    for ln in open(f"{HOME}/board.jsonl"):
        try: p = json.loads(ln)
        except ValueError: continue
        t = p.get("thread")
        if t: last[t] = max(last.get(t, 0), ts(p.get("at", ""))); n[t] = n.get(t, 0) + 1; by[t, p.get("from")] = last[t]
    st, bar = {}, {}
    try:
        for ln in open(f"{HOME}/.hive/thread-status.jsonl"):
            try: r = json.loads(ln)
            except ValueError: continue
            st[r["thread"]] = r["at"]; bar[r["thread"]] = r
    except OSError: pass
    now = time.time()
    def held_line(t):
        l = (str(bar.get(t, {}).get("text", "")).strip().splitlines() or [""])[-1]
        return l if l.lower().startswith("waiting:") else ""
    def waiting(t):   # the sweep sets bars in its own run's name and never posts in the thread, so a bar whose author never posted there is not held
        r, last_line = bar.get(t, {}), held_line(t)
        return (last_line and r.get("from") != "status-timer" and (t, r.get("from")) in by and now - r["at"] < WAIT_HOLD
                and not any(by.get((t, a), 0) > r["at"] + 60 for a in WAITED_ON.findall(last_line) if a != r.get("from")))
    seen_for = lambda t: 6 * 3600 + (WAIT_HOLD if held_line(t) else 0)   # posts under a held bar are read when the hold ends: 6 h alone had passed by then
    out = [(t, l) for t, l in last.items() if t not in SKIP and now - l < seen_for(t) and l > st.get(t, 0) + 60 and (t in st or n[t] > 1) and not waiting(t)]
    out.sort(key=lambda x: -x[1])
    return [t for t, _ in out[:MAX]]

def current_pct(day=24 * 3600, grace=65 * 60):
    """% of threads active in the last day, quiet long enough for the hourly timer to have run, whose bar is as new as their last post. What `thread_status.py current-pct` prints."""
    last, n, st = {}, {}, {}
    for ln in open(f"{HOME}/board.jsonl", errors="replace"):
        try: p = json.loads(ln)
        except ValueError: continue
        t = p.get("thread")
        if t: last[t] = max(last.get(t, 0), ts(p.get("at", ""))); n[t] = n.get(t, 0) + 1
    try:
        for ln in open(f"{HOME}/.hive/thread-status.jsonl", errors="replace"):
            try: r = json.loads(ln)
            except ValueError: continue
            st[r["thread"]] = max(st.get(r["thread"], 0), r["at"])
    except OSError: pass
    now = time.time()
    active = [t for t, l in last.items() if t not in SKIP and grace < now - l < day and (t in st or n[t] > 1)]
    return round(100 * sum(st.get(t, 0) >= last[t] - 60 for t in active) / len(active), 1) if active else 100.0

def missed(posts, recs, log, now=None):
    """Model-free check on the last sweep that ran (hive-meta R109d): the threads the newest status-timer brief listed whose bar nobody
    set after that brief. On 12-03..12-04, 15 of 72 sweep runs skipped listed threads (39 threads), and 5 of 41 sweep runs were graded short.
    Judged only once the brief's run has started and ended (`log` rows): a brief the starter collapsed or dropped never ran, and
    stale() lists its threads again anyway. Returns (brief id, [threads]), or (None, []) when there is nothing to judge."""
    last = None
    for p in posts:
        if p.get("thread") == "thread-status" and p.get("from") == "status-timer" and "\nThreads: " in str(p.get("text", "")): last = p
    if not last: return None, []
    start = next((r for r in log if r.get("event") == "start" and r.get("post") == last.get("id")), None)
    if not start or not any(r.get("event") == "end" and r.get("name") == start.get("name") and r.get("session") == start.get("session") for r in log):
        return None, []
    at = ts(last.get("at", ""))
    listed = str(last["text"]).rsplit("\nThreads: ", 1)[1].split()
    done = {r.get("thread") for r in recs if isinstance(r, dict) and (r.get("at") or 0) > at}
    return last.get("id"), [t for t in listed if t not in done]

def rows(path, want=lambda l: l.strip()):
    """The JSON objects on a log's lines that pass `want`. A damaged line is skipped: one that a power cut left in the bar log on 12-21 made
    carry() give up on the whole file, so no missed thread was sent again for a week (hive-meta R115a6)."""
    out = []
    for l in open(path, errors="replace"):
        if not want(l): continue
        try: r = json.loads(l)
        except ValueError: continue
        if isinstance(r, dict): out.append(r)
    return out

def carry(ts_, log=None):
    """Log the last sweep's missed threads (~/.hive/thread-status-missed.jsonl) and put each in front of this sweep's list once: a thread
    already carried from an earlier brief is only logged, so a thread the run keeps skipping costs one retry, not one an hour."""
    log = log or f"{HOME}/.hive/thread-status-missed.jsonl"
    try:
        posts = rows(f"{HOME}/board.jsonl", lambda l: '"thread-status"' in l)
        recs = rows(f"{HOME}/.hive/thread-status.jsonl")
        bid = next((p.get("id") for p in reversed(posts) if p.get("from") == "status-timer" and p.get("thread") == "thread-status"), None)
        runs = rows(f"{HOME}/log.jsonl", lambda l: bid in l or '"end"' in l) if bid else []
    except OSError: return ts_
    bid, miss = missed(posts, recs, runs)
    if not bid or not miss: return ts_
    seen, carried = set(), set()
    try:
        for l in open(log):
            try: r = json.loads(l)
            except ValueError: continue
            seen.add(r.get("brief")); carried |= set(r.get("carried") or [])
    except OSError: pass
    if bid in seen: return ts_
    again = [t for t in miss if t not in carried and t not in ts_ and t not in SKIP]
    with open(log, "a") as f: f.write(json.dumps({"at": time.time(), "brief": bid, "missed": miss, "carried": again}) + "\n")
    print(f"thread_status: brief {bid} left {len(miss)} listed thread(s) unrefreshed: {' '.join(miss)}; re-sending {len(again)}", file=sys.stderr)
    return (again + ts_)[:MAX]

def reads(ts_):
    """One line per thread with the exact read: the posts since its bar was last set whole. A bar with `via` had only its last line replaced
    by a run's end or a post, so it doesn't count. The brief used to ask for the whole thread: 12-23..12-24 the middle listed thread held
    72,000 characters and 2,000 since its bar, so the Haiku runs read the newest posts, said so, and were graded short (hive-meta R115a).
    A thread with no whole bar is read from its start, or its newest posts when it is over READ_MAX characters."""
    full, posts = {}, {t: [] for t in ts_}
    try:
        for l in open(f"{HOME}/.hive/thread-status.jsonl", errors="replace"):
            try: r = json.loads(l)
            except ValueError: continue
            if not r.get("via") and str(r.get("text", "")).strip(): full[r["thread"]] = r["at"]
    except OSError: pass
    for l in open(f"{HOME}/board.jsonl", errors="replace"):
        try: p = json.loads(l)
        except ValueError: continue
        if p.get("thread") in posts: posts[p["thread"]].append(p)
    out = []
    for t in ts_:
        if t in full:
            since = datetime.fromtimestamp(full[t], timezone.utc).isoformat(timespec="seconds")
            out.append(f"- {t}: `hive read --thread {t} --since {since}` ({sum(ts(p.get('at', '')) > full[t] for p in posts[t])} posts since its bar)"); continue
        size = n = 0
        for p in reversed(posts[t]):
            size += len(str(p.get("text", "")))
            if n and size > READ_MAX: break
            n += 1
        out.append(f"- {t}: `hive read --thread {t} -n {n}` (no bar yet; its newest {n} of {len(posts[t])} posts)" if n < len(posts[t])
                   else f"- {t}: `hive read --thread {t}` (no bar yet; all {n} posts)")
    return out

if __name__ == "__main__":
    if sys.argv[1:] == ["current-pct"]: print(current_pct()); sys.exit(0)
    ts_ = carry(stale())
    if not ts_: sys.exit(0)
    brief = ("This brief is the whole job: do not run kb find or hive search, the threads below are all you read (status runs that searched opened nothing: 60 finds 12-13..16, and 5 of 5 Haiku runs still searched when this line came last, K167b). Refresh thread status bars. For each thread below, run its line under Reads and read all it prints: those are the posts its bar has not taken in yet, and the older posts are not part of this job. Read the existing bar with `hive status T --read`, then set it with "
             "`hive status T <<'X'`: line 1 what the thread is about, under 160 chars; then up to eight lines, one per topic, each `Topic: a sentence or two` (the web app draws them as bullets beside the chat, each with its own time), that carry what was finished and found (results, merged work, fixes, figures with their dates) "
             "and the method and progress of every side line the thread opened, so a question about where it stands can be answered from the bar; last the current state, starting Done:, Waiting:, Blocked: or Needs the person: (what is left, on whom, and any thread it depends on), under 160 chars. A newer figure replaces an older one of the same thing. Plain words, written to the person as you. "
             "Write a clock time with its Z, as the posts have it: 14:05Z (post times are UTC, and the app turns a Z time into the person's clock; without the Z they read it as their own). If a post names a clock beside a time, copy both. "
             f"The whole bar holds {BAR_MAX} characters, line breaks included, so aim for about 100 a line; past that `hive status` drops lines from the middle. Count before you set it. To make room, shorten or drop the oldest lines about finished work, never one about something still open. "
             "Otherwise copy every line that still holds word for word, so it keeps its time. A line starting Done:, Blocked:, Needs the person:, Waiting: or Told to stop: is an agent's own reason for stopping: keep it word for word unless a later post shows the work has moved on. A Needs the person: line is shown to them alone, as a card, so it says itself what to do, never 'the asks above' or 'the command in a post'; when each thing already has its own post for them, end with Waiting: or Done: instead. "
             "Write a new \"Needs the person:\" line only when an agent's post in that thread asks them for it. A post passed on from another chat is not an ask, and neither is work with no owner: end with the thread's last Done: or Waiting: line instead. "
             "Don't post in those threads. "
             "Work in groups of about four threads: read four with their bars, set those four, then read the next four. Never print them all at once, and never write a bar from memory: one run read all 20 first, ran out of room three times and set 6. "
             "Finish by posting one line in this thread saying how many you set. In that line and in the bars, name agents without the at sign (write sonnet): an at sign starts that agent.\nReads:\n" + "\n".join(reads(ts_)) + "\nThreads: " + " ".join(ts_))
    subprocess.run(["hive", "post", "--thread", "thread-status", "--to", "new", "--model", "haiku"], input=brief, text=True,
                   env={**os.environ, "HIVE_NAME": "status-timer"})
