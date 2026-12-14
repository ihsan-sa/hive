#!/usr/bin/env python3
"""goalshint: once a run, after a Bash call that reads a goals.md by hand (grep, sed -n, awk, cat, head, tail), point at
`hive goals --show "words"` and `--outline`, which print the same thing with no read of the file (hive-meta L199h, acfed 2026-12-13).
L199f: hand reads of goals.md were 1.63% of all money on 12-10..12-13, four agents made half, and a quarter looked for the Measure,
section heads or open rungs (now --outline, core c096299) while another quarter looked up one rung by id (--show, since 12-04).
Behind a trial: ~/.hive/goals_hint.json {"name": "gh-1213", "until": ISO, "share": 0.5}; half the agents by a fixed hash of trial and
agent name get the note. Every first hand read of a run under a live trial adds a line to ~/.hive/goals_hint.log with the arm, treated
or not, so L199g reads uses of --show/--outline and hand reads by arm. No file, a passed until, or any error: no note.
GOALS_HINT_CONF, GOALS_HINT_LOG and GOALS_HINT_SEEN move the files for a test."""
import datetime as dt, hashlib, json, os, re
from pathlib import Path

CONF = Path(os.environ.get("GOALS_HINT_CONF") or Path.home() / ".hive/goals_hint.json")
LOG = Path(os.environ.get("GOALS_HINT_LOG") or Path.home() / ".hive/goals_hint.log")
SEEN = Path(os.environ.get("GOALS_HINT_SEEN") or Path.home() / ".hive/state/goals-hinted")
READ = re.compile(r"(?:^|[;&|(]\s*|\bcd \S+ && )(?:grep|egrep|rg|sed -n|sed\s+'[^']*p'|awk|cat|head|tail|less)\b[^|;&\n]*goals\.md")
NOTE = ("\n\nTo read a goals.md without grep or sed: `hive goals --file PROJECT --show \"words\"` prints every rung holding the words "
        "(an id like L199 works) with its heading and notes, and `hive goals --file PROJECT --outline` (add `--section \"words\"` for one "
        "section) prints the Measure lines and each section's counts, Weighed line and open rungs, one line each.")

def arm(trial, name, share):
    return int(hashlib.sha1(f"{trial}:{name}".encode()).hexdigest()[:8], 16) / 2**32 < share

def hand_read(cmd):
    """A Bash command that reads a goals.md by hand; `hive goals ... goals.md` and writes are not reads."""
    c = str(cmd)
    if "goals.md" not in c or re.search(r"sed -i|>>?\s*\S*goals\.md", c): return False
    return bool(READ.search(c))

def note(name, run, payload, now=None):
    if payload.get("tool_name") != "Bash" or not name or not CONF.exists(): return ""
    cmd = str((payload.get("tool_input") or {}).get("command", ""))
    if not hand_read(cmd) or re.search(r"\bh2 post\b", cmd): return ""   # never ride on an --end post call
    c = json.loads(CONF.read_text())
    now = now or dt.datetime.now(dt.timezone.utc)
    if now >= dt.datetime.fromisoformat(c["until"]): return ""
    mark = SEEN / f"{c['name']}-{name}-{re.sub(r'[^0-9A-Za-z]', '', str(run))}"
    first = not mark.exists()
    on = arm(c["name"], name, c.get("share", 0.5))
    try:
        with LOG.open("a") as f: f.write(json.dumps({"ts": now.isoformat(timespec="seconds"), "trial": c["name"], "name": name, "on": on,
                                                     "first": first, "session": payload.get("session_id"), "run": str(run)}) + "\n")
    except OSError: pass
    if not first: return ""
    try: mark.parent.mkdir(parents=True, exist_ok=True); mark.touch()
    except OSError: return ""
    return NOTE if on else ""

def reads_per_run(log=None):
    """L199g's reading: hand reads of goals.md per run that made one, on arm vs off arm. The hint cannot stop a run's first read,
    so the effect shows as fewer reads after it in the on arm."""
    runs = {}
    for l in Path(log or LOG).read_text().splitlines():
        r = json.loads(l); k = (r["on"], r["name"], r["run"]); runs[k] = runs.get(k, 0) + 1
    out = {}
    for on in (True, False):
        n = [v for k, v in runs.items() if k[0] is on]
        out["on" if on else "off"] = (round(sum(n) / len(n), 2) if n else None, len(n))
    return out

if __name__ == "__main__":
    import sys
    r = reads_per_run()
    if "--arm" in sys.argv: print(r[sys.argv[sys.argv.index("--arm") + 1]][0] or 1.0)   # no run yet: 1.0, the floor (every logged run read once)
    else: print(f"hand reads of goals.md per run: on arm {r['on'][0]} over {r['on'][1]} runs, off arm {r['off'][0]} over {r['off'][1]} runs")
