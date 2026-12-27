"""Agents stop once half of Codex is used, so the other half is there for the person.

config.json fallback.agents_pct is the percent (50), read live; without it, or where the fallback is for everyone ("*" in fallback.for), nothing here holds.
Codex has two limits, one over 5 hours and one over a week, and gives each as a percent that counts everybody's use. Once either is at agents_pct:
  over()           an agent's run doesn't start on Codex (starter.provider_room asks last, after Codex's real limit)
  between_steps()  one already at work is stopped when Codex has been given the result of every command it ran (starter.stop_half_runs). It goes on in
                   the same session after the reset, or on Claude if it was on Codex only because Claude was full
The person's own asks pass both (starter.for_person): only Codex's real limit stops them.
A stopped run keeps its memory. A command it left running in the background gets BACKGROUND_S to end first, and is stopped with it after that.
Not covered: an agent that runs `codex exec` itself, from a shell. And a run stopped in the second in which Codex renews its sign-in, about once in
ten days, could leave Codex signed out; that is too rare to guard.

The figures come from ~/.hive/providers.json (the dashboard asks Codex every few minutes) and from the session file of each Codex run at work, where
Codex writes them after every answer. They dip by a few points now and then, so the highest of the last 20 minutes counts. With no figure, or on an
error, nobody is held."""
import datetime as dt, json, os, time
from pathlib import Path

STATE = Path(os.environ.get("HOME", str(Path.home()))) / ".hive"
HIGH_S = 1200      # the highest figure of this long counts
SAME_S = 600       # two reset times closer than this are the same window's
CHUNK = 8 << 20    # the most read from one session file in one pass; until it is all read, its run isn't ended
NAMES = {300: "5-hour", 10080: "weekly"}
BACKGROUND_S = 900   # how long a stop waits for commands a run left in the background
KEPT = "kept for the person"   # in the words of every hold made here, and of no other
MARKS = (b'"token_count"', b'_call"', b'_output"', b'"task_started"', b'"task_complete"', b'"turn_aborted"', b'"final_answer"')   # the lines worth parsing

wins = {}        # (provider, minutes) -> {"reset": epoch, "seen": [(when, percent), ...]}, the percents falling: older ones that a newer one beat are gone
files = {}       # a run's output file -> Turn
stamp = [None]   # providers.json's mtime when it was last read

def share(c, pc):
    """The percent at which agents stop on this provider, or None when nothing holds them."""
    fb = c.get("fallback") or {}
    pct = fb.get("agents_pct")
    if pc.get("harness") != "codex" or "*" in (fb.get("for") or ["person"]): return None
    return pct if isinstance(pct, (int, float)) and not isinstance(pct, bool) and 0 < pct < 100 else None

def note(name, used, reset, minutes, t):
    """One figure for one window, read at t."""
    if not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (used, reset, minutes)): return
    if reset - t > minutes * 60 + SAME_S: return   # further off than the window is long: not a time. None of the 6,676 looked at on 2026-12-27 was
    w = wins.get((name, minutes))
    if w and t < w["seen"][-1][0]: return   # older than what is known (the dashboard's look, read after a run's own)
    if not w or abs(reset - w["reset"]) > SAME_S: w = wins[(name, minutes)] = {"reset": reset, "seen": []}   # another window: the last one is over
    w["seen"] = [(s, u) for s, u in w["seen"] if t - s < HIGH_S and u > used] + [(t, used)]

def read_status():
    """The dashboard's last look at each Codex sign-in."""
    f = STATE / "providers.json"
    try:
        m = f.stat().st_mtime_ns
        if m == stamp[0]: return
        d = json.loads(f.read_text())   # cut off while it is being written: read again on the next pass
    except (OSError, ValueError): return
    stamp[0] = m
    if not isinstance(d, dict): return
    t = d.get("_checked") if isinstance(d.get("_checked"), (int, float)) else m / 1e9
    for name, p in d.items():
        for w in (p.get("windows") or []) if isinstance(p, dict) and p.get("kind") == "codex" else []:
            if not w.get("model"): note(name, w.get("used"), w.get("resets"), w.get("minutes"), t)   # a limit of one model's own is not the account's

def used(w, t):
    """The highest figure of the last HIGH_S, else the last one there was."""
    return next((u for s, u in w["seen"] if t - s < HIGH_S), w["seen"][-1][1])

def over(c, name, pc, t=None):
    """(percent, minutes, reset) of the limit that holds agents off this Codex sign-in now, or None. With both at agents_pct it is the one that
    resets last: they wait for that."""
    pct = share(c, pc)
    if pct is None: return None
    t = time.time() if t is None else t
    read_status()
    full = [(w["reset"], m) for (n, m), w in wins.items() if n == name and w["reset"] > t and used(w, t) >= pct]
    return (pct, max(full)[1], max(full)[0]) if full else None

def limit_name(minutes): return f"Codex's {NAMES.get(minutes) or f'{minutes / 60:g}-hour'} limit"

def why(o, clock):
    """over() in words. They stay the same until agents may start again, so they are said once."""
    pct, minutes, reset = o
    return f"{'half' if pct == 50 else f'{pct:g}%'} of {limit_name(minutes)} is used, and the rest is {KEPT} until it resets at {clock(reset)}"

def back(o, clock): return f"{limit_name(o[1])} resets at {clock(o[2])}"   # after "as soon as"

class Turn:
    """Where a Codex run is in its turn, from its session file."""
    def __init__(self, path):
        self.path, self.at, self.on, self.open, self.said, self.whole = path, 0, False, set(), False, False
        self.waits = None   # since when a stop has waited for its commands in the background

    def read(self, name):
        """Take in what was written since the last pass. `whole` is False while there is more to read than one pass takes."""
        with open(self.path, "rb") as f:
            f.seek(self.at); data = f.read(CHUNK + 1)
        more = len(data) > CHUNK; self.whole = not more and data[-1:] in (b"", b"\n")   # a line still being written is more to read too
        data = data[:data.rfind(b"\n", 0, CHUNK) + 1]
        if more and not data: data = b"\n" * CHUNK   # one line longer than a pass: it is passed over in pieces
        self.at += len(data)
        for line in data.splitlines():
            if any(m in line for m in MARKS):
                try: e = json.loads(line)
                except ValueError: continue
                if isinstance(e, dict) and isinstance(e.get("payload"), dict): self.take(name, e, e["payload"])

    def take(self, name, e, p):
        kind = str(p.get("type"))
        if e.get("type") == "event_msg":
            if kind == "task_started": self.on, self.open, self.said = True, set(), False
            elif kind in ("task_complete", "turn_aborted"): self.on = False
            elif kind == "token_count" and isinstance(p.get("rate_limits"), dict) and p["rate_limits"].get("limit_id") in (None, "codex"):   # "premium" is one model's own
                try: t = dt.datetime.fromisoformat(str(e.get("timestamp")).replace("Z", "+00:00")).timestamp()
                except ValueError: return
                for w in (p["rate_limits"].get(k) for k in ("primary", "secondary")):
                    if isinstance(w, dict): note(name, w.get("used_percent"), w.get("resets_at"), w.get("window_minutes"), t)
        elif e.get("type") == "response_item":
            if kind.endswith("_call") and p.get("call_id"): self.open.add(p["call_id"])
            elif kind.endswith("_output"): self.open.discard(p.get("call_id"))
            elif p.get("phase") == "final_answer": self.said = True   # its turn is over within seconds: let it end by itself

def thread_of(out):
    """The id Codex gave this run's session: it prints it first."""
    with open(out, "rb") as f: head = f.read(1 << 16)
    for line in head.splitlines():
        if b'"thread_id"' in line:
            try: return json.loads(line).get("thread_id")
            except (ValueError, AttributeError): pass
    return None

def turn(name, home, out):
    """The Turn of the Codex run that prints to `out`, read up to now, or None before Codex has made its session file."""
    s = files.get(out)
    if s is None:
        sid = thread_of(out)
        f = next(Path(home).glob(f"sessions/*/*/*/*-{sid}.jsonl"), None) if sid and home else None
        if f is None: return None
        s = files[out] = Turn(f)
    s.read(name)
    return s

def between_steps(s): return bool(s and s.whole and s.on and not s.open and not s.said)

def forget(outs):
    """Drop the runs that have ended."""
    for k in [k for k in files if k not in outs]: files.pop(k)
