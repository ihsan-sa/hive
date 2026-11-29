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
  Treated: lock ~/.hive/sleep_compact/NAME.lock (the starter holds that agent's wake while it names a live pid: starter.compacting), check again that
  no run started, then `claude -p "/compact ..." --resume SID` with the run's own launch (argv and CLAUDE_* env the starter kept in
  ~/.hive/sleep_compact/spec/SID.json): the same system prompt, tools, model and effort are what make the compaction read the warm cache instead of
  sending ~60 k as input. Hooks are off for it (--settings disableAllHooks); the PreCompact ask of the summary-length trial is passed in the
  /compact line instead. No spec (a run started before the starter kept them): skipped, logged as such.
  Usage: `/compact`'s json usage is zero (L175a), so it is read from the session's cost-state record written by the compacting process.
  Control: logged once per sleep, not compacted.
  Gate: once 10 compactions are logged, a median cost over 0.6 M Opus cache-read units (the context billed as input, not read) renames the flag to
  sleep_compact.json.gated and the trial stops.
Log: ~/.hive/sleep_compact.log, one json line per decision.

Usage: sleep_compact.py tick | sleep_compact.py dry [--any]   (dry: list what a tick would do now, flag or not; --any: every sleeping session
with its idle time and context, not only the 55-58 min window)
SLEEP_COMPACT_HOME moves ~ for a test."""
import datetime as dt, hashlib, json, os, re, statistics, subprocess, sys, time
from pathlib import Path

HOME = Path(os.environ.get("SLEEP_COMPACT_HOME") or Path.home())
STATE, LOGF, RUN = HOME / ".hive", HOME / "log.jsonl", HOME / "run"
FLAG, OUT, DIR = STATE / "sleep_compact.json", STATE / "sleep_compact.log", STATE / "sleep_compact"
LO, HI, FLOOR, GATE_N, GATE_UNITS = 55 * 60, 58 * 60, 45000, 10, 600000
ENV_KEEP = re.compile(r"^(CLAUDE_|ANTHROPIC_|ENABLE_|DISABLE_|BASH_MAX|MAX_THINKING|MCP_)")

def now(): return time.time()
def iso(t=None): return dt.datetime.fromtimestamp(now() if t is None else t, dt.timezone.utc).isoformat(timespec="seconds")
def T(s):
    d = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")); return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).timestamp()

def flag():
    """The trial config, or None when there is none or it has passed its "until"."""
    try: t = json.loads(FLAG.read_text())
    except (OSError, ValueError): return None
    try:
        if t.get("until") and now() > T(t["until"]): return None
    except ValueError: return None
    return t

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

def candidates(any_idle=False):
    """Every sleeping session with why it is or isn't eligible: list of dicts."""
    t0, runs, q, seen, rows = now(), last_runs(), queued(), logged(), []
    for n, r in runs.items():
        s, e = r["start"], r["end"]
        if r["ended"] is None or t0 - r["ended"] > 6 * 3600: continue
        sid = (e or {}).get("session") or s.get("session"); login = s.get("login") or str(HOME / ".claude")
        row = {"name": n, "session": sid, "model": s.get("model"), "login": login, "why": None}
        if s.get("provider") or s.get("harness", "claude-code") != "claude-code": row["why"] = "not Claude Code"
        elif alive(n): row["why"] = "a run is alive"
        elif n in q: row["why"] = "a wake is queued"
        elif (STATE / "done" / n).exists(): row["why"] = "ended with hive done"
        p = transcript(login, sid) if sid else None
        ts = tail_state(p) if p else None
        if not ts:
            row["why"] = row["why"] or "no transcript"; row["idle"] = (t0 - r["ended"]) / 60
        else:
            last, ctx, model, bnd, cwd = ts
            row.update(idle=(t0 - last) / 60, ctx=ctx, api_model=model, cwd=cwd, path=str(p), last=last)
            if not row["why"]:
                if bnd: row["why"] = "already compacted since its last call"
                elif seen.get(sid, 0) >= last: row["why"] = "already logged for this sleep"
                elif ctx < FLOOR: row["why"] = f"context {ctx // 1000} k under {FLOOR // 1000} k"
                elif not LO <= t0 - last <= HI: row["why"] = "outside 55-58 min idle"
        row["spec"] = bool(sid) and (DIR / "spec" / f"{sid}.json").exists()
        if any_idle or not row["why"] or row["why"] == "outside 55-58 min idle" and LO - 600 <= (row.get("idle", 0) * 60) <= HI: rows.append(row)
    return rows

def log(**k):
    DIR.mkdir(parents=True, exist_ok=True)
    with OUT.open("a") as f: f.write(json.dumps({"ts": iso(), **k}) + "\n")

def units(mu):
    """Opus 5.5 cache-read units of a cost-state modelUsage (read 1, input 20, 5-min write 25, 1-hour write 40, output 100; Sonnet half)."""
    tot = 0.0
    for model, u in (mu or {}).items():
        k = 0.5 if "sonnet" in model else (0.2 if "haiku" in model else 1.0)
        tot += k * ((u.get("inputTokens") or 0) * 20 + (u.get("cacheCreationEphemeral5mInputTokens") or 0) * 25
                    + (u.get("cacheCreationEphemeral1hInputTokens") or 0) * 40 + (u.get("cacheReadInputTokens") or 0)
                    + ((u.get("outputTokens") or 0) + (u.get("thinkingTokens") or 0)) * 100)
    return tot

def usage_since(path, t_ms):
    """The modelUsage and $ of the last cost-state record a process started at or after t_ms wrote to the transcript."""
    best = None
    try:
        for l in Path(path).open(errors="replace"):
            if '"cost-state"' not in l: continue
            try: e = json.loads(l)
            except ValueError: continue
            if (e.get("startTime") or 0) >= t_ms - 2000: best = e
    except OSError: pass
    return (best.get("modelUsage"), best.get("totalCostUSD")) if best else (None, None)

def ask_text(name, sid):
    """The summary-length trial's PreCompact ask for this agent (precompact.py), since hooks are off for the compaction."""
    try:
        r = subprocess.run([sys.executable, "-I", str(Path(__file__).with_name("precompact.py"))], input=json.dumps({"session_id": sid, "trigger": "sleep"}),
                           capture_output=True, text=True, timeout=10, env={**os.environ, "HIVE_NAME": name})
        return r.stdout.strip()
    except Exception: return ""

def command(spec, sid, line):
    """The run's own argv (the starter keeps it without its prompt) with the /compact line as the prompt, resuming sid, json out, hooks off."""
    a = list(spec["cmd"]); out = [a[0], "-p", line]
    skip = {"-p", "--include-partial-messages", "--verbose"}; two = {"--input-format", "--resume", "--session-id", "--output-format"}
    k = 1
    while k < len(a):
        if a[k] in two: k += 2; continue
        if a[k] not in skip: out.append(a[k])
        k += 1
    return out + ["--resume", sid, "--output-format", "json", "--settings", json.dumps({"disableAllHooks": True})]

def compact(row, t):
    n, sid = row["name"], row["session"]
    spec = json.loads((DIR / "spec" / f"{sid}.json").read_text())
    lock = DIR / f"{n}.lock"; DIR.mkdir(parents=True, exist_ok=True)
    lock.write_text(f"{os.getpid()} {now()}\n")
    try:
        time.sleep(3)  # a wake the starter launched just before the lock shows up as a run by now
        if alive(n) or n in queued():
            log(trial=t["name"], name=n, session=sid, arm=True, did="skipped", why="woke while locking"); return
        line = "/compact" + ((" " + ask) if (ask := ask_text(n, sid)) else "")
        env = {k: v for k, v in os.environ.items() if not ENV_KEEP.match(k) and k not in ("HIVE_NAME", "HIVE_THREAD")}
        env.update({k: v for k, v in spec.get("env", {}).items() if ENV_KEEP.match(k)})
        t_ms = int(now() * 1000); t1 = now()
        try: r = subprocess.run(command(spec, sid, line), cwd=row.get("cwd") or str(HOME), env=env, capture_output=True, text=True, timeout=300); rc = r.returncode
        except subprocess.TimeoutExpired: rc = "timeout"
        mu, usd = usage_since(row["path"], t_ms)
        ts = tail_state(Path(row["path"]))
        log(trial=t["name"], name=n, session=sid, arm=True, did="compacted" if ts and ts[3] else "failed", rc=rc, secs=round(now() - t1),
            idle_min=round(row["idle"], 1), ctx=row["ctx"], usage=mu, usd=usd, units=round(units(mu)) if mu else None)
    finally: lock.unlink(missing_ok=True)

def gate(t):
    done = []
    try:
        for l in OUT.read_text().splitlines():
            e = json.loads(l)
            if e.get("trial") == t["name"] and e.get("did") == "compacted" and e.get("units"): done.append(e["units"])
    except (OSError, ValueError): pass
    if len(done) >= GATE_N and statistics.median(done) > GATE_UNITS:
        FLAG.rename(FLAG.with_name("sleep_compact.json.gated"))
        log(trial=t["name"], did="gated", n=len(done), median_units=statistics.median(done)); return True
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
    prune()
    if gate(t): return
    for row in candidates():
        if row["why"]: continue
        on = arm(t["name"], row["session"], t.get("share", 0.5))
        if not on: log(trial=t["name"], name=row["name"], session=row["session"], arm=False, did="control", idle_min=round(row["idle"], 1), ctx=row["ctx"]); continue
        if not row["spec"]: log(trial=t["name"], name=row["name"], session=row["session"], arm=True, did="skipped", why="no launch spec"); continue
        compact(row, t)

def dry(any_idle):
    t = flag(); name = (t or {}).get("name") or "(no trial)"; share = (t or {}).get("share", 0.5)
    print(f"flag: {'on, trial ' + name if t else 'off'}; window {LO // 60}-{HI // 60} min idle, context >= {FLOOR // 1000} k; at {iso()}")
    rows = candidates(any_idle)
    for r in sorted(rows, key=lambda r: r.get("idle", 0)):
        a = arm(name, r["session"], share) if r["session"] else None
        what = r["why"] or ("WOULD COMPACT" if a and r["spec"] else "would compact, but no launch spec yet" if a else "control (logged, not compacted)")
        print(f"  {r['name']:8} {str(r['session'])[:8]}  idle {r.get('idle', 0):5.1f} min  ctx {r.get('ctx', 0) / 1e3:5.1f} k  {str(r['model']):7} arm {'on ' if a else 'off'}  {what}")
    print(f"{len(rows)} listed, {sum(1 for r in rows if not r['why'])} eligible now")

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "dry"
    if cmd == "tick": tick()
    elif cmd == "dry": dry("--any" in sys.argv)
    else: sys.exit(__doc__)
