#!/usr/bin/env python3
"""precompact: Claude Code PreCompact hook: asks every compaction summary to mark unchecked claims, and runs the summary length trial
(projects/hive-meta/load.md, L16).

Whatever a PreCompact hook prints on exit 0 is appended to the compaction's instructions. Every compaction gets MARK: write UNVERIFIED after
each claim the conversation did not check, so the run that continues from the summary checks it before acting on it (improve-survey, field
scan pass 2, from Hermes; measure: projects/improve-survey/unverified_read.py). If ~/.hive/compact_limit.json exists and has not passed its
"until", half the agents, by a fixed hash of trial name and agent name, are also asked for a shorter summary. No file, no HIVE_NAME or any
error in the trial leaves only MARK and exits 0. Delete the file to end the trial; new compactions see it at once.
An agent at max effort is also asked to write straight out (STRAIGHT). It drafted the summary in its thinking first, for a median of about
200 s, and spent more than half its working time that way. On copies of five such chats the line took the median from 193 s to 52 (four much
faster, one the same) and the summaries kept as many ids, paths and quotes; one at high effort stayed at 32 s (a1315, 2026-12-29).
Effort is $CLAUDE_EFFORT, which the starter sets on a run.
Config: {"name": "...", "until": ISO, "share": 0.5, "limit": 10000, "base_limit": 8000}; agents outside share get base_limit
(L94b, a5234, 2026-11-15), or no ask when it is missing. Every compaction under a live trial adds a line to ~/.hive/compact_limit.log,
treated or not, with the session id: that is the map from a transcript to its arm.
It also holds a shortening off while a post from the person waits for this agent's answer (answer_first): exit 2 blocks it, and Claude Code
asks again at the next turn. At max effort one takes about 200 s, and the person waited behind it (improve-survey, 2026-12-25).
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

STRAIGHT = "Write the summary straight out. Do not draft it in your thinking first."

def straight():
    """The line for an agent at max effort, else ""."""
    return STRAIGHT if os.environ.get("CLAUDE_EFFORT") == "max" else ""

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
            with LOG.open("a") as f: f.write(json.dumps({"ts": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "trial": c["name"], "name": name, "on": on, "session": h.get("session_id"), "trigger": h.get("trigger"), "limit": lim, **({"straight": True} if straight() else {})}) + "\n")
        except OSError: pass
    return ASK.format(limit=lim) if lim else ""

HOLD_S = 600          # from the person's post: after that the shortening goes ahead, answered or not
HOLD_TOKENS = 170000  # above this it goes ahead too: the smallest model window is 200,000

def context_tokens(path):
    """The tokens in the session's last call, from the end of its transcript; None if unknown. It looks further back when the last 1 MB has
    no call (a7baf, 2026-12-27: two big tool results there, so the hold was skipped and the person waited 253 s), and past the line without a
    count that a resume writes."""
    for back in (1_000_000, 8_000_000, 64_000_000):
        with open(path, "rb") as f:
            size = f.seek(0, 2); f.seek(max(0, size - back)); lines = f.read().splitlines()
        for line in reversed(lines):
            if b'"usage"' not in line or b'"assistant"' not in line: continue
            try: m = json.loads(line)
            except ValueError: continue
            if m.get("type") != "assistant" or m.get("isSidechain"): continue
            u = m["message"]["usage"]
            n = sum(u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"))
            if n: return n
        if size <= back: return None

def answer_first(h):
    """The id of a post by the person, at most HOLD_S old, that is for this agent (names it, or is in its run's thread and names nobody) and that
    it has not posted after in that thread; else None."""
    name = os.environ.get("HIVE_NAME")
    if not name or h.get("trigger") != "auto" or os.environ.get("HIVE_DOOR"): return None
    n = context_tokens(h["transcript_path"])
    if n is None or n > HOLD_TOKENS: return None
    rec = json.loads((Path.home() / "run" / f"{name}.json").read_text())
    with (Path.home() / "board.jsonl").open("rb") as f:
        f.seek(max(0, f.seek(0, 2) - 2_000_000)); lines = f.read().splitlines()
    since, open_ = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=HOLD_S), {}
    for line in lines:
        try: p = json.loads(line)
        except ValueError: continue
        if not isinstance(p, dict): continue
        who, th = str(p.get("from", "")).lower(), p.get("thread") or p.get("id")
        if who == name: open_.pop(th, None); continue
        if who != "person": continue
        to = [str(t).lower().lstrip("@") for t in p.get("to") or []]
        if name not in to and (to or th != rec.get("thread")): continue
        if dt.datetime.fromisoformat(str(p["at"]).replace("Z", "+00:00")) >= since: open_[th] = p["id"]
    return next(iter(open_.values()), None)

def main():
    try: h = {} if sys.stdin.isatty() else json.load(sys.stdin)
    except ValueError: h = {}
    if not isinstance(h, dict): h = {}
    try: wait = answer_first(h)
    except Exception: wait = None
    if wait: print(f"held off: post {wait} from the person is answered first", file=sys.stderr); sys.exit(2)
    try: ask = trial_ask(h)
    except Exception: ask = ""
    print(" ".join(x for x in (ask, straight(), MARK) if x))

if __name__ == "__main__":
    try: main()
    except Exception: pass
    sys.exit(0)
