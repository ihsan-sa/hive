"""Keeper step 4's short checks in one call, no model cost: `python3 -I ~/core/keeper_checks.py [--since ISO]`.

Keeper rounds on Sonnet run about a minute, and from 11-18 21:42 to 11-19 15:04 every round but two wrote the same
"Not done: no lint fixes, no outcomes check, no unwatched-complaint search ... Next keeper: those" and the next round
skipped them again (thread improve, a5122). Each of these was a few hand-run commands; here they are one, so the round
can name each and act on what it lists.

Prints, since the last keeper result post (or 3 h back):
  watchdog: age of ~/.hive/watchdog.json and the posts in thread watchdog
  noticed: the person's posts that tell of something not working that they ran into first (noticed.py reads them every hour), each with id, thread and what is wrong
  runs: runs graded silent or nothing, each with name, thread and why
  lint: the `hive summary lint` count line
  progress: the steer line, each number with who has it and when it is looked at next, and the numbers `hive progress` marks worse (the brief's "name the worst numbers")
  due: `hive improve list --due` (the overdue revisits to judge)
  tidy: `tidy.py report --hours 24`'s first line and each miss under it
The last three were added 11-20 (ae65e): Sonnet keeper rounds on 11-18..20 still wrote "Not done: no progress read",
"no title/file-miss fix" and were graded partial for it; each was one more hand-run command.
"""
import datetime as dt, json, re, subprocess, sys, time
from pathlib import Path

HOME = Path.home()
def rows(path):
    try:
        for line in open(path):
            try: yield json.loads(line)
            except ValueError: pass
    except OSError: return

def clip(s, n): s = " ".join(str(s).split()); return s if len(s) <= n else s[:n - 1] + "…"

def since_default(posts, now):
    """The last keeper result post (an agent's, not the starter's brief), else 3 h back."""
    last = [p["at"] for p in posts if p.get("thread") == "keeper" and p.get("from") not in ("starter", "person") and p.get("at")]
    return max(last) if last else dt.datetime.fromtimestamp(now - 3 * 3600, dt.timezone.utc).isoformat(timespec="seconds")

def noticed_lines(posts, since):
    """The faults the person met first that were read since the last keeper round. By the hour of the reading, not of the post: the pass comes hourly, and a post
    made just before a round is read after it."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent)); import noticed
        early = (dt.datetime.fromisoformat(since) - dt.timedelta(hours=6)).isoformat(timespec="seconds"); ps = noticed.theirs(posts, early); got = noticed.found(ps)
    except Exception as e: return [f"noticed: couldn't read them ({clip(e, 80)}): `python3 -I ~/core/noticed.py list`"]
    if got is None: return [f"noticed: not counted, too few of their last {len(ps)} posts have been read (hive-asks.service runs `noticed.py tick` every hour)"]
    got = [(p, r) for p, r in got if r["at"] > since]
    return [f"noticed: {len(got)} posts of the person tell of something not working that they ran into first; for each real one, name what should have found it"] + [
        f"  {p['id']} ({p.get('thread')}): {clip(r['fault'], 140)}" for p, r in got]

def report(posts, outcomes, watchdog, since, now, lint_line=""):
    out = []
    at = (watchdog or {}).get("at")
    age = f"{(now - at) / 60:.0f} min old" + (" (over 10: the watchdog is not running)" if now - at > 600 else "") if isinstance(at, (int, float)) else "no `at` (the watchdog is not running)"
    wd = [p for p in posts if p.get("thread") == "watchdog" and p.get("at", "") > since]
    out.append(f"watchdog: watchdog.json {age}; {len(wd)} posts in thread watchdog since {since[:16]}")
    for p in wd[-5:]: out.append(f"  {p['id']} {p.get('from')}: {clip(p.get('text', ''), 110)}")
    out += noticed_lines(posts, since)
    bad = [r for r in outcomes if r.get("grade") in ("silent", "nothing") and str(r.get("started", "")) > since]
    out.append(f"runs: {len(bad)} graded silent or nothing since {since[:16]} (a person's one is an ask with no answer: check `hive asks list` has it and someone owns it)")
    for r in bad: out.append(f"  {r.get('name')} {r.get('grade')} ({r.get('thread')}, from {r.get('from')}): {clip(r.get('why', ''), 100)}")
    if lint_line: out.append(lint_line)
    return out

STEERED = re.compile(r"\b(\w+) \S+ \(target [^()]*(?=\))")   # "away_ratio 0.46 (target >= 0.8" in the steer line, up to its closing bracket
OWNERS = HOME / "projects" / "hive-meta" / "proactive.py"   # reads who has a short number; a Hive without it keeps the plain line

def owners(text):
    """{number: "i0737 by a1315, next look 2027-01-02"} for the numbers in the steer line. Until 2026-12-30 a round was told a number was
    short but not that someone had it, so it could only repeat the number or start a second fix."""
    names = STEERED.findall(next((l for l in text.splitlines() if l.startswith("Steer by these")), ""))
    said = run(["python3", "-I", str(OWNERS), "--next", *names], 20)
    return {n: w for n, _, w in (l.partition(": ") for l in said.splitlines()) if n in names}

def progress_lines(text, who=None):
    """From `hive progress` output: the steer targets (with `who` has each, from owners()) and the rows marked worse, as two short lines."""
    steer = next((l for l in text.splitlines() if l.startswith("Steer by these")), "")
    steer = steer.split(":", 1)[1].split(". Paused")[0].strip() if ":" in steer else ""
    steer = STEERED.sub(lambda m: m[0] + (f"; {who[m[1]]}" if m[1] in (who or {}) else ""), steer)
    worse = []
    for l in text.splitlines():
        c = [x.strip() for x in l.strip().strip("|").split("|")]
        if len(c) == 4 and c[3] == "worse": worse.append(f"{c[0]} {c[1]}->{c[2]}")
    # hive progress's own pause line (usage pauses included): without it a round relays a paused day's drops as worse
    # (keeper 121918109b00 named asks_done 17->1 and improvements_landed 7->1 on a window 73% paused)
    m = re.search(r"^Paused: this window (\d+)%", text, re.M)
    note = f"; this window was {m[1]}% paused, so these read the pause, not a change" if m and worse and int(m[1]) >= 25 else ""
    return [f"progress: off target: {steer or 'none listed'}",
            f"  worse than the day before ({len(worse)}): " + (", ".join(worse) if worse else "none") + note]

def tidy_lines(text, n=6):
    """`tidy.py report` text: its count line, then each miss line (the indented ones), at most n."""
    ls = [l for l in text.splitlines() if l.strip()]
    if not ls: return ["tidy: no output"]
    miss = [l.strip() for l in ls[1:] if l.startswith("  ")]
    return [f"tidy: {ls[0].strip()} (fix each miss's cause or add a rung)"] + [f"  {m}" for m in miss[-n:]]

PROGRESS_FRESH_H = 6.5  # hive-progress.timer posts the same table every 6 h

def progress_text(posts, now):
    """`hive progress` text: the timer's latest post in thread progress when under PROGRESS_FRESH_H old, else a live run.
    The live run took 60-100 s at load 40-50 on 12-03..04 (steer index ~45 s, cost read ~19 s), past the 90 s timeout,
    so three keeper rounds in a row printed no progress line and were graded partial for it (a0a5b, meta-moving)."""
    best = max((p for p in posts if p.get("thread") == "progress" and p.get("from") == "progress"
                and "| number | before | now |" in (p.get("text") or "")), key=lambda p: p.get("at", ""), default=None)
    if best:
        try: age = (now - dt.datetime.fromisoformat(best["at"]).timestamp()) / 3600
        except (KeyError, ValueError): age = None
        if age is not None and 0 <= age < PROGRESS_FRESH_H:
            return best["text"], f" (from the timer's post {best.get('id')}, {age:.1f} h old)"
    live = run(["hive", "progress"], timeout=LIVE_PROGRESS_S)
    if best and (not live.strip() or live.startswith("couldn't run")):
        # 12-04: after the person's 03:13-12:51 pause the timer posted nothing for 12 h, the live run took 80 s at load 58, and the
        # whole call ran 2 min, past the agent's 120 s tool limit, so keeper rounds lost every line (watchdog count unchecked twice)
        try: age = (now - dt.datetime.fromisoformat(best["at"]).timestamp()) / 3600
        except (KeyError, ValueError): age = float("nan")
        return best["text"], f" (live run gave nothing in {LIVE_PROGRESS_S} s; from the timer's post {best.get('id')}, {age:.1f} h old, so stale)"
    return live, ""

def due_lines(text):
    """What `hive improve list --due` asks for, without its table's heading. A line above the table (read worse, read in a pause) is work too: until
    2026-12-29 the first line was dropped whatever it was, so a round with either of those was not shown it."""
    due = [l for l in text.splitlines() if l.strip() and not re.match(r"id\s+at\s+by\b", l)]
    if len(due) == 1: return ["due: " + clip(due[0], 220)]
    return [f"due: {len(due)} lines from `hive improve list --due`: judge each you didn't log"] + [f"  {clip(l, 150)}" for l in due[:8]]

LIVE_PROGRESS_S = 70  # with the other checks run beside it, the whole call stays under the agent's 120 s tool limit

def run(cmd, timeout=90):
    try: return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except Exception as e: return f"couldn't run: {clip(e, 80)}"

def main(argv):
    from concurrent.futures import ThreadPoolExecutor
    now = time.time()
    posts = list(rows(HOME / "board.jsonl"))
    since = argv[argv.index("--since") + 1] if "--since" in argv else since_default(posts, now)
    try: watchdog = json.load(open(HOME / ".hive" / "watchdog.json"))
    except (OSError, ValueError): watchdog = {}
    with ThreadPoolExecutor(4) as pool:  # the slow ones side by side: the whole call is the slowest, not the sum (2 min at load 58, 12-04)
        f_lint = pool.submit(run, ["hive", "summary", "lint"], 60)
        f_prog = pool.submit(progress_text, posts, now)
        f_due = pool.submit(run, ["hive", "improve", "list", "--due"], 90)
        f_tidy = pool.submit(run, ["python3", "-I", str(HOME / "core" / "tidy.py"), "report", "--hours", "24"])
        lint = f_lint.result().strip().splitlines()
        lint_line = "lint: " + (lint[-1].removeprefix("lint: ") if lint else "no output") + " (`hive summary lint` lists each)"
        out = report(posts, rows(HOME / "outcomes.jsonl"), watchdog, since, now, lint_line)
        print("\n".join(out), flush=True)  # the quick lines first, so a call cut off later still shows them
        out = []
        ptext, pfrom = f_prog.result()
        pl = progress_lines(ptext, owners(ptext)); pl[0] += pfrom; out += pl
        out += due_lines(f_due.result())
        out += tidy_lines(f_tidy.result())
    print("\n".join(out))

if __name__ == "__main__": main(sys.argv[1:])
