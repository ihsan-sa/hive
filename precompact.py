#!/usr/bin/env python3
"""precompact: Claude Code PreCompact hook: asks every compaction summary to mark unchecked claims, and runs the summary length trial
(projects/hive-meta/load.md, L16).

Whatever a PreCompact hook prints on exit 0 is appended to the compaction's instructions. Every compaction gets MARK: write UNVERIFIED after
each claim the conversation did not check, so the run that continues from the summary checks it before acting on it (improve-survey, field
scan pass 2, from Hermes; measure: projects/improve-survey/unverified_read.py). If ~/.hive/compact_limit.json exists and has not passed its
"until", half the agents, by a fixed hash of trial name and agent name, are also asked for a shorter summary. No file, no HIVE_NAME or any
error in the trial leaves only MARK and exits 0. Delete the file to end the trial; new compactions see it at once.
Config: {"name": "...", "until": ISO, "share": 0.5, "limit": 10000, "base_limit": 8000}; agents outside share get base_limit
(L94b, a5234, 2026-11-15), or no ask when it is missing. Every compaction under a live trial adds a line to ~/.hive/compact_limit.log,
treated or not, with the session id: that is the map from a transcript to its arm.
COMPACT_LIMIT_CONF and COMPACT_LIMIT_LOG move those two files for a test.
"""
import datetime as dt, hashlib, json, os, sys
from pathlib import Path

CONF = Path(os.environ.get("COMPACT_LIMIT_CONF") or Path.home() / ".hive/compact_limit.json")
LOG = Path(os.environ.get("COMPACT_LIMIT_LOG") or Path.home() / ".hive/compact_limit.log")
ASK = ("Keep this summary under {limit} characters in total. Keep the exact ask and any later instructions word for word, the rules still in force, "
       "the file paths and ids needed to continue, what is unfinished and the next step. Drop finished detail, code already saved in files, and anything "
       "that can be read again from a file or the board.")

def arm(trial, name, share):
    return int(hashlib.sha1(f"{trial}:{name}".encode()).hexdigest()[:8], 16) / 2**32 < share

MARK = ("Write UNVERIFIED after each claim in this summary that nothing in this conversation checked (a file read, a command's output, a test "
        "run), such as a guess, a plan, or what someone else reported; keep the mark on such claims carried from an earlier summary unless this "
        "conversation checked them. The run that continues from this summary will check those before it relies on them.")

def trial_ask(h):
    """The length trial's ask for this agent, or "" with no live trial; logs the compaction to the trial's log."""
    name = os.environ.get("HIVE_NAME")
    if not name or not CONF.exists(): return ""
    c = json.loads(CONF.read_text())
    if dt.datetime.now(dt.timezone.utc) >= dt.datetime.fromisoformat(c["until"]): return ""
    on = arm(c["name"], name, c.get("share", 0.5))
    lim = c["limit"] if on else c.get("base_limit")
    if h.get("trigger") != "sleep":  # sleep_compact.py asks for the text before it knows the compaction will run; it logs its own (L175c)
        try:
            with LOG.open("a") as f: f.write(json.dumps({"ts": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "trial": c["name"], "name": name, "on": on, "session": h.get("session_id"), "trigger": h.get("trigger"), "limit": lim}) + "\n")
        except OSError: pass
    return ASK.format(limit=lim) if lim else ""

def main():
    try: h = {} if sys.stdin.isatty() else json.load(sys.stdin)
    except ValueError: h = {}
    if not isinstance(h, dict): h = {}
    try: ask = trial_ask(h)
    except Exception: ask = ""
    print(" ".join(x for x in (ask, MARK) if x))

if __name__ == "__main__":
    try: main()
    except Exception: pass
    sys.exit(0)
