"""Agents stop once half of Codex is used, so the other half is there for the person.

config.json fallback.agents_pct is the percent (50), read live; without it, or where the fallback is for everyone ("*" in fallback.for), nothing here holds.
Codex has two limits, one over 5 hours and one over a week, and gives each as a percent that counts everybody's use. Once either is at agents_pct:
  over()           an agent's run doesn't start on Codex (starter.provider_room asks last, after Codex's real limit)
  between_steps()  one already at work is stopped when Codex has been given the result of every command it ran (starter.stop_half_runs). It goes on in
                   the same session after the reset, or on Claude if it was on Codex only because Claude was full
The person's own asks pass both (starter.for_person): only Codex's real limit stops them.
A stopped run keeps its memory. A command it left running in the background gets BACKGROUND_S to end first, and is stopped with it after that.
A session an agent started itself from a shell (`codex exec`) is stopped the same way (sessions() finds it, starter.own_codex_runs says whose it is).
Nothing starts that one again: its agent gets a post that says why, until when, and how to go on with it.
One started with --ephemeral keeps no file, so nothing says where it is in its turn. It is stopped once no command of it is at work, or after
BACKGROUND_S with one. That can be in the middle of an answer, and none of it is saved: its agent has to start it anew.
Not covered:
- a session on another CODEX_HOME than the config's, and Codex's cloud
- a session that uses nothing of the account: with a key of its own (CODEX_API_KEY), a local model (--oss) or another model_provider
- one that is no longer under its agent's run and has a terminal (tmux): that may be the person's own, so it is left alone
- one that an earlier run of its agent left behind before the starter had seen it (it looks every few seconds), and what a script left behind like
  that starts later: it may be the person's, so it is left alone. But if that script has ended by the starter's first look, or put it
  in the background and let go of it (`( codex exec ... & )`), nothing tells it from one of the present run, and it is stopped
- a loop that starts one `codex exec` after another: each is stopped, and has asked Codex once or twice by then
- a stop in the second in which Codex renews its sign-in, about once in ten days, could leave Codex signed out: too rare to guard

The figures come from ~/.hive/providers.json (the dashboard asks Codex every few minutes) and from the session file of each Codex run at work, where
Codex writes them after every answer. They dip by a few points now and then, so the highest of the last 20 minutes counts. With no figure, or on an
error, nobody is held."""
import datetime as dt, json, os, re, time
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
begun_as = {}    # a Codex process -> ((when it started, where its environment sits), what begun() read then)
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

class Blind:
    """The Turn of a session without a file: always between two steps, as far as anyone can tell. What it has at work, the starter sees (left_running)."""
    whole, on, open, said, waits = True, True, (), False, None

def thread_of(out):
    """The id Codex gave this run's session: it prints it first."""
    with open(out, "rb") as f: head = f.read(1 << 16)
    for line in head.splitlines():
        if b'"thread_id"' in line:
            try: return json.loads(line).get("thread_id")
            except (ValueError, AttributeError): pass
    return None

def sessions(homes):
    """The Codex processes that write to a session file in one of these sign-ins' homes: {pid: (home, file)}. Codex opens it about 5 s after it
    starts and holds it to the end. With several open (its helpers' too) the first is its own: theirs begin later. One without a file
    (--ephemeral) has its place in /proc instead (unsaved). One that doesn't use the sign-in's account isn't here. Takes about 10 ms."""
    at = {os.path.join(os.path.realpath(h), "sessions", ""): h for h in homes}; out = {}; bare = {}
    try: pids = [d for d in os.listdir("/proc") if d.isdigit()] if at else []
    except OSError: pids = []   # no /proc on this machine
    for pid in begun_as.keys() - set(pids): begun_as.pop(pid)
    for pid in pids:
        try:
            with open(f"/proc/{pid}/comm", errors="replace") as f: name = f.read().strip()   # a long name is cut at 15 bytes, maybe inside a letter
            if not name.startswith("codex"): continue
            fds = os.listdir(f"/proc/{pid}/fd"); apart, home = begun(pid)
            if apart: continue
            if name == "codex" and home: bare[int(pid)] = (at.get(os.path.join(home, "sessions", "")), f"/proc/{pid}")
        except OSError: continue   # it has ended, or is somebody else's
        for fd in fds:
            try: f = os.readlink(f"/proc/{pid}/fd/{fd}"); writes = os.lstat(f"/proc/{pid}/fd/{fd}").st_mode & 0o200
            except OSError: continue   # closed meanwhile
            home = next((h for d, h in at.items() if f.startswith(d)), None)
            if home and writes and is_session(f) and (int(pid) not in out or os.path.basename(f) < os.path.basename(out[int(pid)][1])): out[int(pid)] = (home, f)
    return {p: v for p, v in bare.items() if v[0] and parent(p) not in bare} | out   # just before it starts a program, Codex's fork looks like Codex itself

ELSEWHERE = re.compile(rb"(-c=?|--config=)?\s*model_provider\s*=")   # `-c model_provider=x`, in one word or two
def begun(pid):
    """How a Codex process was started: (apart, home). apart: with a key of its own, a local model or another provider, so it uses nothing of the
    sign-in's account. home: the sign-in's, if this is a `codex exec --ephemeral`, else None: not for a script with Codex's name, nor for
    `codex sandbox`, whose words are another program's. Read once per process, as starter.h2_names does and for its reason."""
    with open(f"/proc/{pid}/stat", errors="replace") as f: st = f.read().rsplit(")", 1)[1].split()
    at = (st[19], st[47])
    if (k := begun_as.get(pid)) and k[0] == at: return k[1]
    with open(f"/proc/{pid}/cmdline", "rb") as f: words = f.read().split(b"\0")
    with open(f"/proc/{pid}/environ", "rb") as f: raw = f.read()
    env = dict(x.split(b"=", 1) for x in raw.split(b"\0") if b"=" in x); home = None
    if b"--ephemeral" in words and (b"exec" in words or b"e" in words) and os.path.basename(os.readlink(f"/proc/{pid}/exe")).startswith("codex"):
        home = env.get(b"CODEX_HOME") or os.path.join(env.get(b"HOME") or os.fsencode(Path.home()), b".codex")
        home = os.path.realpath(os.path.join(f"/proc/{pid}/cwd", os.fsdecode(home)))   # one that isn't a whole path starts where Codex does
    got = bool(env.get(b"CODEX_API_KEY", b"").strip()) or b"--oss" in words or any(map(ELSEWHERE.match, words)), home
    if raw: begun_as[pid] = (at, got)
    return got

def parent(pid):
    try:
        with open(f"/proc/{pid}/stat", errors="replace") as f: return int(f.read().rsplit(")", 1)[1].split()[1])
    except (OSError, ValueError, IndexError): return None   # it has just ended

SESSION = re.compile(r"rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(.+)\.jsonl")   # rollout-2026-12-27T10-00-00-<id>.jsonl
def is_session(f): return bool(SESSION.fullmatch(os.path.basename(f)))
def unsaved(f): return str(f).startswith("/proc/")   # a session that has no file (--ephemeral)
def id_of(f): return None if unsaved(f) else SESSION.fullmatch(os.path.basename(f))[1]   # what `codex exec resume` takes

def turn(name, home, out):
    """The Turn of the Codex run that prints to `out`, read up to now, or None before Codex has made its session file. `out` may be that file itself."""
    if unsaved(out): return files.setdefault(out, Blind())
    s = files.get(out)
    if s is None:
        sid = None if is_session(out) else thread_of(out)
        f = Path(out) if is_session(out) else next(Path(home).glob(f"sessions/*/*/*/*-{sid}.jsonl"), None) if sid and home else None
        if f is None: return None
        s = files[out] = Turn(f)
    s.read(name)
    return s

def between_steps(s): return bool(s and s.whole and s.on and not s.open and not s.said)

def forget(outs):
    """Drop the runs that have ended."""
    for k in [k for k in files if k not in outs]: files.pop(k)
