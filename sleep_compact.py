#!/usr/bin/env python3
"""sleep_compact: compact a sleeping agent's session while its prompt cache is still warm (hive-meta L174/L175, ad467, 2026-11-29).

L173: a resume more than 1 h after a session's last call misses the cache and writes the whole conversation (~44 k) at the 1-hour price, 3.5% of
all money. L174 replayed compacting a session after 55 min idle, for contexts of 45 k and up: about +1.6% net. L175a measured the compaction's
own output at 0.95x the kept summary. This timer runs that as a trial.

Each tick (a 2-minute user timer; `tick` does nothing unless ~/.hive/sleep_compact.json exists and is before its "until"):
  eligible = the agent's last run has ended, no run of it is alive (run/NAME.json), no wake is queued for it in the starter (pending, resume,
  held), it did not end with `hive done` (~/.hive/done/NAME), it ran on Claude Code (no provider), its session's last main-chain call was 55 to 58 min
  ago (the cache's clock; a 2-minute tick sees each sleep once or twice), that call's context is at least 45 k, and nothing was compacted or logged
  for that session since. The arm is a fixed hash of trial name and session id against "share".
  Treated: lock ~/.hive/sleep_compact/NAME.lock (the starter holds that agent's wake while it names a live pid: starter.compacting), then skip if
  the starter marked a wake for it in the last 5 min (NAME.waking, written by starter.compacting before it reads the lock: each side writes its own
  mark, then reads the other's, so they can't both go), or no run started, or its last call moved or passed 57 min while earlier rows ran.
  Then a one-line warm-up turn (L175c: a /compact straight after launch measured cold, 66 k as input; after a resumed turn it read 82 k warm),
  then `claude -p "/compact ..." --resume SID`, both with the run's own launch (argv and CLAUDE_* env the starter kept in
  ~/.hive/sleep_compact/spec/SID.json): the same system prompt, tools, model and effort are what make the compaction read the warm cache instead of
  sending ~60 k as input. Hooks are off for it (--settings disableAllHooks); the PreCompact ask of the summary-length trial is passed in the
  /compact line instead. No spec (a run started before the starter kept them): skipped, logged as such.
  Usage: `/compact`'s json usage is zero (L175a); the session's cost-state record holds the session's running totals (kept across resumes), so
  each step's usage is the last record after it minus the last one before it, per model and field, priced by modules/cost (thinking is already
  inside output) in Opus 5.5 cache-read units ($0.20/M).
  skip_stop (L176d, off unless the flag lists it): a treated sleep whose agent's last post before its last call (the post's reason, or else its
  last non-empty line) begins with a listed stop word, e.g. "skip_stop": ["Done"], is logged as skipped ("stop Done"), not compacted. L176b: a
  sleep after Done: resumed 13-15% of the time, after Waiting:/Next: 61-73%, and a compaction pays only on a resume.
  Login at its limit (L191d): a treated sleep whose login the starter has at its limit is logged as skipped; every compaction there would fail.
  Control: logged once per sleep, not compacted. A treated row skipped as "woke while locking" stays in the treated arm (intent to treat).
  Gate: once 10 compactions are logged, a median warm share (cache read / all input, compaction step) under 0.6, or a median cost (warm-up plus
  compaction) over 0.6 M units, renames the flag to sleep_compact.json.gated and the trial stops.
Log: ~/.hive/sleep_compact.log, one json line per decision.

The early trial (L234e, a7ee4, 2027-01-02): a chat on the 5-minute cache (starter.cache_trial) is cold after an hour, so `tick` leaves it alone and
`early` (its own 1-minute timer) shortens it 180 to 250 s after its last call, while it is warm: Opus, 80 k and up, not after Done. It runs only while
~/.hive/sleep_early.json is there and sleep_compact.json too (the starter holds wakes and keeps launches only with that one). Its arm is a hash of the
agent's NAME, so a control chat is never shortened early; its rows carry its own trial name, and its gate renames only its own flag. Several run side
by side (EARLY_MAX): one that takes 2 min would make the next miss its window. It goes on looking every 30 s while one runs.

Usage: sleep_compact.py tick | early | dry [--early] [--any]   (dry: list what a tick would do now, flag or not; --any: every sleeping session
with its idle time and context, not only those in the window)
SLEEP_COMPACT_HOME moves ~ for a test."""
import datetime as dt, hashlib, json, os, re, statistics, subprocess, sys, threading, time
from pathlib import Path

HOME = Path(os.environ.get("SLEEP_COMPACT_HOME") or Path.home())
STATE, LOGF, RUN = HOME / ".hive", HOME / "log.jsonl", HOME / "run"
FLAG, OUT, DIR = STATE / "sleep_compact.json", STATE / "sleep_compact.log", STATE / "sleep_compact"
LO, HI, FLOOR, GATE_N, GATE_UNITS, GATE_WARM = 54 * 60, 57 * 60, 45000, 10, 600000, 0.6  # HI: the assistant timestamp trails the cache refresh by the response time
EARLY, EARLY_LO, EARLY_HI, EARLY_FLOOR, EARLY_MAX = STATE / "sleep_early.json", 180, 250, 80000, 3  # 250: launch and the 3 s lock wait still fit in 300 s
EARLY_UNITS = 1200000  # its gate's money line: 175 Opus 5.6 chats over 80 k cost a median of 784 k units to shorten (sleep_compact.log since 2026-12-28)
ENV_PREFIXES = ("CLAUDE_", "ANTHROPIC_", "ENABLE_", "DISABLE_", "BASH_MAX", "MAX_THINKING", "MCP_")  # same list as starter.keep_launch
ENV_KEEP = re.compile("^(" + "|".join(ENV_PREFIXES) + ")")
WARM = "(Housekeeping while you sleep, not a task: reply with only the word ok and use no tools.)"
WAKING_S = 300
MAX_MB = 200  # a bigger transcript: `claude --resume` on it ran past the unit's MemoryMax=1500M (a0f4b 314 MB, ac009 324, aabe2 440 were OOM-killed
              # mid-compaction, then retried each tick); the largest that compacted was 127 MB. Also spares the tick reading it every 2 min

def now(): return time.time()
def iso(t=None): return dt.datetime.fromtimestamp(now() if t is None else t, dt.timezone.utc).isoformat(timespec="seconds")
def T(s):
    d = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")); return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).timestamp()

def flag(f=None):
    """The trial config, or None when there is none or it has passed its "until"."""
    try: t = json.loads((f or FLAG).read_text())
    except (OSError, ValueError): return None
    try:
        if t.get("until") and now() > T(t["until"]): return None
    except ValueError: return None
    return t

def boxed():
    """The sandbox is on: agents run in boxes and this runs outside, so it can't resume a session an agent wrote."""
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import sandbox  # the unit runs python3 -I, which leaves this folder off the path
    return sandbox.on()

def arm(trial, sid, share):
    return int(hashlib.sha1(f"{trial}:{sid}".encode()).hexdigest()[:8], 16) / 2**32 < share

def last_runs():
    """name -> {"start": its last start event, "ended": end time or None} from log.jsonl."""
    out = {}
    try:
        with LOGF.open(errors="replace") as f:
            for line in f:
                if '"start"' not in line and '"end"' not in line: continue
                try: e = json.loads(line)
                except ValueError: continue
                n, ev = e.get("name"), e.get("event")
                if not n: continue
                if ev == "start": out[n] = {"start": e, "ended": None, "end": None}
                elif ev == "end" and n in out: out[n]["ended"], out[n]["end"] = T(e["at"]), e
    except OSError: pass
    return out

def alive(n):
    try: pid = int(json.loads((RUN / f"{n}.json").read_text())["pid"])
    except (OSError, ValueError, KeyError, TypeError): return False
    return Path(f"/proc/{pid}").exists()

def queued():
    """Names the starter has a wake, resume or held post queued for."""
    try: st = json.loads((STATE / "starter.json").read_text())
    except (OSError, ValueError): return set()
    return set(st.get("pending") or {}) | set(st.get("resume") or {}) | set(st.get("held") or {})

def transcript(login, sid):
    for p in Path(login).expanduser().glob(f"projects/*/{sid}.jsonl"): return p
    return None

def tail_state(p):
    """(last main-chain call time, its context, its model, a compact_boundary after it?, cwd) from the transcript."""
    last = None; cwd = None; bnd_after = False
    try:
        with p.open(errors="replace") as f:
            for l in f:
                if cwd is None and '"cwd"' in l:
                    try: cwd = json.loads(l).get("cwd")
                    except ValueError: pass
                if '"compact_boundary"' in l and last is not None: bnd_after = True
                if '"assistant"' not in l or '"usage"' not in l: continue
                try: e = json.loads(l)
                except ValueError: continue
                if e.get("isSidechain") or e.get("type") != "assistant": continue
                m = e.get("message") or {}; u = m.get("usage") or {}
                if m.get("model") == "<synthetic>" or not u: continue
                ctx = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0) + (u.get("output_tokens") or 0)
                last = (T(e["timestamp"]), ctx, m.get("model")); bnd_after = False
    except OSError: return None
    return (*last, bnd_after, cwd) if last else None

class Tails:
    """tail_state, kept in DIR/tails.json by path with the file's size and time: a sleeping session's transcript doesn't change, and reading every one
    again each 2 min was 79 files, 1.7 GB from the disk a tick (2026-12-24). Only the files asked for this time are kept."""
    def __init__(self):
        self.f, self.new = DIR / "tails.json", {}
        try: self.old = json.loads(self.f.read_text())
        except (OSError, ValueError): self.old = {}
        if not isinstance(self.old, dict): self.old = {}
    def get(self, p):
        try: st = p.stat()
        except OSError: return None
        was = self.old.get(str(p)); key = [st.st_size, st.st_mtime_ns]
        if not (isinstance(was, list) and len(was) == 2 and was[0] == key): was = [key, tail_state(p)]
        if was[1]: self.new[str(p)] = was  # a file that couldn't be read is tried again next time
        return was[1]
    def save(self):
        if self.new == self.old: return
        t = self.f.with_name(f"tails.json.{os.getpid()}")
        try: DIR.mkdir(parents=True, exist_ok=True); t.write_text(json.dumps(self.new)); t.replace(self.f)
        except OSError: t.unlink(missing_ok=True)

def logged():
    """session -> time of the last decision logged for it."""
    seen = {}
    try:
        for l in OUT.read_text(errors="replace").splitlines():
            try: e = json.loads(l)
            except ValueError: continue
            if e.get("session"): seen[e["session"]] = max(seen.get(e["session"], 0), T(e["ts"]))
    except OSError: pass
    return seen

def short_cache(sid):
    """Did the run keep its chat on the 5-minute cache (starter.cache_trial)? Shortening it an hour later would pay for the whole chat again,
    and reading cold it could trip the gate for everyone."""
    try: return json.loads((DIR / "spec" / f"{sid}.json").read_text())["env"].get("CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL") == "5m"
    except (OSError, ValueError, KeyError, AttributeError): return False

def candidates(any_idle=False, early=False):
    """Every sleeping session with why it is or isn't eligible: list of dicts. early: for the 4-minute shortening of chats on the 5-minute cache."""
    lo, hi, floor, span = (EARLY_LO, EARLY_HI, EARLY_FLOOR, f"{EARLY_LO}-{EARLY_HI} s") if early else (LO, HI, FLOOR, f"{LO // 60}-{HI // 60} min")
    sys.path.insert(0, str(Path(__file__).resolve().parent)); import chat_split  # as in boxed()
    t0, runs, q, seen, rows, tails = now(), last_runs(), queued(), logged(), [], Tails()
    for n, r in runs.items():
        s, e = r["start"], r["end"]
        if r["ended"] is None or t0 - r["ended"] > 6 * 3600: continue
        sid = (e or {}).get("session") or s.get("session"); login = s.get("login") or str(HOME / ".claude")
        sid = chat_split.chat_of({"split_from": chat_split.note(sid).get("from"), "login": login}, sid)  # the old chat, if this run was to move it and didn't get through
        row = {"name": n, "session": sid, "model": s.get("model"), "login": login, "why": None, "window": (lo, hi)}
        if s.get("provider") or s.get("harness", "claude-code") != "claude-code": row["why"] = "not Claude Code"
        elif alive(n): row["why"] = "a run is alive"
        elif n in q: row["why"] = "a wake is queued"
        elif (STATE / "done" / n).exists(): row["why"] = "ended with hive done"
        p = transcript(login, sid) if sid else None
        try: mb = p.stat().st_size / 2**20 if p else 0
        except OSError: mb = 0
        if mb > MAX_MB: row["why"] = row["why"] or f"transcript {mb:.0f} MB over {MAX_MB} MB"; p = None
        ts = tails.get(p) if p else None
        if not ts:
            row["why"] = row["why"] or "no transcript"; row["idle"] = (t0 - r["ended"]) / 60
        else:
            last, ctx, model, bnd, cwd = ts
            row.update(idle=(t0 - last) / 60, ctx=ctx, api_model=model, cwd=cwd, path=str(p), last=last)
            if not row["why"]:
                if bnd: row["why"] = "already compacted since its last call"
                elif seen.get(sid, 0) >= last: row["why"] = "already logged for this sleep"
                elif ctx < floor: row["why"] = f"context {ctx // 1000} k under {floor // 1000} k"
                elif early and not short_cache(sid): row["why"] = "on the 1-hour cache: `tick` has it"
                elif early and "opus" not in str(model): row["why"] = "not an Opus chat"
                elif short_cache(sid) and not early: row["why"] = "on the 5-minute cache, cold by now (hive-meta L234)"
                elif not lo <= t0 - last <= hi: row["why"] = f"outside {span} idle"
        row["spec"] = bool(sid) and (DIR / "spec" / f"{sid}.json").exists()
        if any_idle or not row["why"] or row["why"].startswith("outside ") and lo - 600 <= (row.get("idle", 0) * 60) <= hi: rows.append(row)
    tails.save()
    return rows

BOARD, STOP = HOME / "board.jsonl", re.compile(r"^\**(Done|Waiting|Next|Blocked|Needs the person|Told to stop)\b", re.I)
def stop_line(post):
    """The stop word a post ends on (hive-meta L176b's rule: its reason, or else its last non-empty line), capitalised as in STOP, or None."""
    lines = [l.strip() for l in str(post.get("reason") or post.get("text") or "").splitlines() if l.strip()]
    m = STOP.match(lines[0] if post.get("reason") and lines else lines[-1] if lines else "")
    return next(w for w in ("Done", "Waiting", "Next", "Blocked", "Needs the person", "Told to stop") if w.lower() == m.group(1).lower()) if m else None

def stop_word(name, before, chunk=1 << 20, limit=64 << 20):
    """The stop word of NAME's last board post at or before BEFORE (+2 min: the post goes out just before the run's last call ends); None when
    it has none, or no post of it lies in the board's last LIMIT bytes. Reads the board backwards, so a 55 MB board costs a chunk or two."""
    try: f = BOARD.open("rb")
    except OSError: return None
    with f:
        end = f.seek(0, 2); pos, tail = end, b""
        while pos > 0 and end - pos < limit:
            new = max(0, pos - chunk); f.seek(new); buf = f.read(pos - new) + tail; pos = new
            lines = buf.split(b"\n"); tail = lines.pop(0) if pos > 0 else b""  # the first piece may be a cut line: carried into the next read
            for l in reversed(lines):
                if name.encode() not in l: continue
                try: e = json.loads(l)
                except ValueError: continue
                if e.get("from") != name: continue
                try:
                    if T(e["at"]) > before + 120: continue
                except (KeyError, ValueError): continue
                return stop_line(e)
    return None

def log(**k):
    DIR.mkdir(parents=True, exist_ok=True)
    with OUT.open("a") as f: f.write(json.dumps({"ts": iso(), **k}) + "\n")

sys.path.insert(1, str(Path.home() / "modules" / "cost"))
try: from cost import price as _price
except Exception: _price = None
FIELDS = ("inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationEphemeral5mInputTokens", "cacheCreationEphemeral1hInputTokens")

def units(mu):
    """Opus 5.5 cache-read units ($0.20/M) of a modelUsage, each model at its own price (modules/cost); thinkingTokens is inside outputTokens.
    Without modules/cost, Opus 5.5 rates for all: read 1, input 20, 5-min write 25, 1-hour write 40, output 100."""
    tot = 0.0
    for model, u in (mu or {}).items():
        g = lambda k: u.get(k) or 0
        if _price:
            tot += _price(model, {"input_tokens": g("inputTokens"), "output_tokens": g("outputTokens"), "cache_read_input_tokens": g("cacheReadInputTokens"),
                                  "cache_creation": {"ephemeral_5m_input_tokens": g("cacheCreationEphemeral5mInputTokens"),
                                                     "ephemeral_1h_input_tokens": g("cacheCreationEphemeral1hInputTokens")}}) / 0.20e-6
        else:
            tot += (g("inputTokens") * 20 + g("cacheCreationEphemeral5mInputTokens") * 25 + g("cacheCreationEphemeral1hInputTokens") * 40
                    + g("cacheReadInputTokens") + g("outputTokens") * 100)
    return tot

def warm_share(mu):
    """Cache read over all input of a modelUsage: near 1 when the step read the warm cache, low when the context went in as input or a write."""
    tot = rd = 0
    for u in (mu or {}).values():
        rd += u.get("cacheReadInputTokens") or 0
        tot += sum(u.get(k) or 0 for k in FIELDS if k != "outputTokens")
    return rd / tot if tot else None

def cost_state(path, upto=None):
    """The last cost-state record's modelUsage in the transcript's first `upto` bytes (all of it when None), and the transcript's size."""
    best = None
    try:
        with Path(path).open("rb") as f:
            data = f.read() if upto is None else f.read(upto)
    except OSError: return None, 0
    for l in data.decode(errors="replace").splitlines():
        if '"cost-state"' not in l: continue
        try: best = json.loads(l).get("modelUsage") or {}
        except ValueError: pass
    return best, len(data)

def usage_diff(before, after):
    """after minus before, per model and field: the session's running totals across one step. A field that went down (a reset) counts in full."""
    if after is None: return None
    out = {}
    for m, u in after.items():
        b = (before or {}).get(m) or {}
        d = {k: (u.get(k) or 0) - (b.get(k) or 0) for k in FIELDS}
        if any(v < 0 for v in d.values()): d = {k: u.get(k) or 0 for k in FIELDS}
        if any(d.values()): out[m] = d
    return out

def effort_of(cmd):
    """The --effort a run was started with, or "" when it had none."""
    return cmd[cmd.index("--effort") + 1] if "--effort" in cmd[:-1] else ""

def ask_text(name, sid, effort=""):
    """What precompact.py asks for this agent at this effort, since hooks are off for the compaction."""
    try:
        r = subprocess.run([sys.executable, "-I", str(Path(__file__).with_name("precompact.py"))], input=json.dumps({"session_id": sid, "trigger": "sleep"}),
                           capture_output=True, text=True, timeout=10, env={**os.environ, "HIVE_NAME": name, "CLAUDE_EFFORT": effort})
        return r.stdout.strip()
    except Exception: return ""

def command(spec, sid, line, turns=None, login=None):
    """The run's own argv (the starter keeps it without its prompt) with `line` as the prompt, resuming sid, json out, hooks off; turns caps
    the agent loop (the warm-up turn: 1). --max-turns is client-side, so the request prefix, and the cache it reads, stay the run's own.
    --allow-account-switch (L191d): with json out, Claude Code refuses to resume a session begun on another account; a starter run (stream-json)
    isn't refused. Passed only when `login`, the one the session's last run used, is the spec's, so its history goes to no account it hasn't been to."""
    a = list(spec["cmd"]); out = [a[0], "-p", line]
    skip = {"-p", "--include-partial-messages", "--verbose", "--fork-session"}; two = {"--input-format", "--resume", "--session-id", "--output-format", "--max-turns"}
    k = 1
    while k < len(a):
        if a[k] in two: k += 2; continue
        if a[k] not in skip: out.append(a[k])
        k += 1
    same = bool(login) and (spec.get("env") or {}).get("CLAUDE_CONFIG_DIR") == login
    return out + (["--allow-account-switch"] if same else []) + (["--max-turns", str(turns)] if turns else []) + ["--resume", sid, "--output-format", "json", "--settings", json.dumps({"disableAllHooks": True})]

def waking(n, last=0):
    """The starter marked a wake for this agent in the last WAKING_S seconds (starter.compacting writes NAME.waking before it reads the lock), after
    its `last` call: an older mark is the wake of the run that just ended (4 min after a short run it is still there)."""
    try: at = float((DIR / f"{n}.waking").read_text().split()[0]); return at > last and now() - at < WAKING_S
    except (OSError, ValueError, IndexError): return False

def still_asleep(row):
    """Nothing moved since the row was read: same last call, inside the window, no newer start of the agent."""
    ts = tail_state(Path(row["path"]))
    if not ts or ts[0] != row["last"] or ts[3] or not row["window"][0] <= now() - ts[0] <= row["window"][1]: return False
    r = last_runs().get(row["name"]) or {}
    return r.get("ended") is not None and T(r["start"]["at"]) <= row["last"]

def said_error(out, err):
    """What a step printed: its json `result` or `errors`, then stderr if it says more (56 of 119 compactions failed from 2026-12-22 with no reason
    kept). Long text keeps its start and its end; mail addresses are taken out (the account refusal names the login's)."""
    try: d = json.loads(out); d = d if isinstance(d, dict) else {}; o = " ".join(str(x) for x in [d.get("result") or "", *(d.get("errors") or [])] if x)
    except (ValueError, TypeError): o = out or ""
    o, e = (re.sub(r"[^\s@<>\"']+@[^\s@<>\"']+\.\w+", "(mail)", x).strip() for x in (o, err or ""))
    return " | ".join(x if len(x) <= 700 else x[:350] + " ... " + x[-300:] for x in (o, "" if e and e in o else e) if x)

def login_held(login, model):
    """When the starter has this login at its limit (starter.json `limits`: LOGIN, or LOGIN#family for one model's own bar), the reset time, else None."""
    try: lim = json.loads((STATE / "starter.json").read_text()).get("limits") or {}
    except (OSError, ValueError, AttributeError): return None
    t = [v for k, v in lim.items() if isinstance(v, (int, float)) and v > now()
         and (k == login or k.startswith(login + "#") and k.rpartition("#")[2] in str(model or "").lower())]
    return max(t) if t else None

def step(spec, row, sid, line, env, turns=None):
    """Run one `claude -p` step on the session; (rc, its usage, secs, what it said when it failed)."""
    before, size = cost_state(row["path"]); t1 = now()
    try:
        p = subprocess.run(command(spec, sid, line, turns, row.get("login")), cwd=row.get("cwd") or str(HOME), env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=300)
        rc, said = p.returncode, said_error(p.stdout, p.stderr)
    except subprocess.TimeoutExpired: rc, said = "timeout", ""
    after, _ = cost_state(row["path"])
    return rc, usage_diff(before, after), round(now() - t1), said

def compact(row, t):
    n, sid = row["name"], row["session"]
    spec = json.loads((DIR / "spec" / f"{sid}.json").read_text())
    lock = DIR / f"{n}.lock"; DIR.mkdir(parents=True, exist_ok=True)
    lock.write_text(f"{os.getpid()} {now()}\n")
    try:
        time.sleep(3)  # a wake the starter launched just before the lock shows up as a run or a waking mark by now
        why = ("woke while locking" if alive(n) or n in queued() or waking(n, row["last"]) else
               "moved or passed the window while earlier rows ran" if not still_asleep(row) else None)
        if why:
            log(trial=t["name"], name=n, session=sid, arm=True, did="skipped", why=why); return
        env = {k: v for k, v in os.environ.items() if not ENV_KEEP.match(k) and k not in ("HIVE_NAME", "HIVE_THREAD")}
        env.update({k: v for k, v in spec.get("env", {}).items() if ENV_KEEP.match(k)})
        # L175e: the first /compact of a resumed run reads the live run's cache up to its next-to-last message (measured 0.95 warm on an agent-shaped
        # session), so the warm-up turn is off unless the flag sets "warm_up": true; the gate still stops a trial whose compactions read cold
        wrc, wmu, wsecs, _ = step(spec, row, sid, WARM, env, turns=1) if t.get("warm_up") else (None, None, None, None)
        ask = ask_text(n, sid, effort_of(spec["cmd"]))
        rc, mu, secs, said = step(spec, row, sid, "/compact" + ((" " + ask) if ask else ""), env)
        ts = tail_state(Path(row["path"]))
        tot = units(wmu) + units(mu) if (wmu is not None or mu is not None) else None
        ok = bool(ts and ts[3])
        log(trial=t["name"], name=n, session=sid, arm=True, did="compacted" if ok else "failed", **({} if ok else {"said": said}), rc=rc, warm_rc=wrc, secs=secs, warm_secs=wsecs,
            idle_min=round(row["idle"], 1), ctx=row["ctx"], ask=bool(ask), warm_usage=wmu, usage=mu, warm=warm_share(mu),
            warm_units=round(units(wmu)) if wmu else None, units=round(tot) if tot is not None else None)
    finally: lock.unlink(missing_ok=True)

def gate(t, f=None, most=GATE_UNITS):
    f, done = f or FLAG, []
    try:
        for l in OUT.read_text().splitlines():
            e = json.loads(l)
            if e.get("trial") == t["name"] and e.get("did") == "compacted": done.append((e.get("units"), e.get("warm")))
    except (OSError, ValueError): pass
    if len(done) < GATE_N: return False
    u = [x for x, _ in done if x is not None]; w = [x for _, x in done if x is not None]
    mu_, mw = (statistics.median(u) if u else None), (statistics.median(w) if w else None)
    if len(u) < GATE_N // 2 or mu_ > most or mw is None or mw < GATE_WARM:  # usage unread on most rows: can't show it pays, so stop too
        f.rename(f.with_name(f.name + ".gated"))
        log(trial=t["name"], did="gated", n=len(done), median_units=mu_, median_warm=mw); return True
    return False

def prune():
    d = DIR / "spec"
    for f in (d.glob("*.json") if d.is_dir() else []):
        try:
            if now() - f.stat().st_mtime > 3 * 86400: f.unlink()
        except OSError: pass

def tick():
    t = flag()
    if not t: return
    if boxed(): return
    prune()
    if gate(t): return
    for row in candidates():
        if not row["why"] and chosen(row, t, row["session"]): compact(row, t)

def chosen(row, t, key):
    """Is this eligible sleep to be shortened? Every no is logged: the control arm (a hash of key), a listed stop word, no spec, a login at its limit."""
    no = lambda **k: log(trial=t["name"], name=row["name"], session=row["session"], **k)
    if not arm(t["name"], key, t.get("share", 0.5)): return no(arm=False, did="control", idle_min=round(row["idle"], 1), ctx=row["ctx"])
    w = stop_word(row["name"], row["last"]) if t.get("skip_stop") else None
    if w and w in t["skip_stop"]: return no(arm=True, did="skipped", why=f"stop {w}")
    if not row["spec"]: return no(arm=True, did="skipped", why="no launch spec")
    held = login_held(row["login"], row.get("api_model") or row["model"])
    if held: return no(arm=True, did="skipped", why=f"login at its limit until {iso(held)}")
    return True

def compact_or_say(row, t):
    """compact in a thread: what breaks it goes to the log, for a thread's error fails no unit."""
    try: compact(row, t)
    except Exception as e: log(trial=t["name"], name=row["name"], session=row["session"], arm=True, did="failed", said=f"{type(e).__name__}: {e}"[:300])

def early(look=30, most_s=420):
    """The 4-minute shortening. Looks once, and again every `look` s while a shortening runs; after most_s it starts no more, so the unit ends in time."""
    t1, taken, going = now(), set(), []
    while True:
        t = flag(EARLY) if now() - t1 < most_s and FLAG.exists() else None
        if t and not boxed() and not gate(t, EARLY, EARLY_UNITS):
            t.setdefault("skip_stop", ["Done"])
            for row in candidates(early=True):
                if row["why"] or (row["session"], row["last"]) in taken: continue
                taken.add((row["session"], row["last"]))
                if not chosen(row, t, row["name"]): continue
                if len(going) >= EARLY_MAX: log(trial=t["name"], name=row["name"], session=row["session"], arm=True, did="skipped", why=f"{EARLY_MAX} others were being shortened"); continue
                going.append(threading.Thread(target=compact_or_say, args=(row, t))); going[-1].start()
        end = now() + look
        while going and now() < end: going[0].join(1); going = [x for x in going if x.is_alive()]
        if not going: return

def dry(any_idle, early=False):
    t = flag(EARLY if early else None); name = (t or {}).get("name") or "(no trial)"; share = (t or {}).get("share", 0.5)
    print(f"flag: {'on, trial ' + name if t else 'off'}; window {f'{EARLY_LO}-{EARLY_HI} s' if early else f'{LO // 60}-{HI // 60} min'} idle, context >= {(EARLY_FLOOR if early else FLOOR) // 1000} k; at {iso()}")
    rows = candidates(any_idle, early)
    for r in sorted(rows, key=lambda r: r.get("idle", 0)):
        a = arm(name, r["name"] if early else r["session"], share) if r["session"] else None
        w = stop_word(r["name"], r["last"]) if r.get("last") else None; skip = (t or {}).get("skip_stop") or []
        what = r["why"] or (f"skipped: stop {w}" if a and w in skip else "WOULD COMPACT" if a and r["spec"] else "would compact, but no launch spec yet" if a else "control (logged, not compacted)")
        print(f"  {r['name']:8} {str(r['session'])[:8]}  idle {r.get('idle', 0):5.1f} min  ctx {r.get('ctx', 0) / 1e3:5.1f} k  {str(r['model']):7} arm {'on ' if a else 'off'}  stop {str(w):8} {what}")
    print(f"{len(rows)} listed, {sum(1 for r in rows if not r['why'])} eligible now")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "dry"
    if cmd == "tick": tick()
    elif cmd == "early": early()
    elif cmd == "dry": dry("--any" in sys.argv, "--early" in sys.argv)
    else: sys.exit(__doc__)
