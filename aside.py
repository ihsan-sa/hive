"""A post from the person reaches an agent that sits in a long command within seconds: the command is moved to the background and runs on.

A post is handed over when a tool call ends (inbox.py, a PostToolUse hook), so one that lands in the middle of a 6-minute test waits for it.
Over 24..26 Dec, 35 of 121 replies to the person from an agent at work took over a minute, mostly behind such a command. Claude Code has a request
for this, what Ctrl+B does in its terminal: {"type": "control_request", "request": {"subtype": "background_tasks", "tool_use_id": ID}} on its
input. The call then ends at once, the hook runs, and the command goes on by itself; Claude Code tells the agent when it has finished.

So a run under this gets its opening message on its input, not on its command line, and the input stays open while it works:
  opening()  a pipe with the message already in it, for the run to read
  hold()     a process of its own (a `sleep`, "the holder") keeps the pipe's write end, so a restart of the starter doesn't close it
  step()     each pass: closes the input at the run's first `result`, or it would wait for more and never end; and when a post from the person
             waits behind a command, asks for that command to be moved
The holder is noted in ~/.hive/aside/NAME.json. Every way this can fail ends in the run the starter always had: input closed, posts handed over
when a call ends. The run itself never depends on it.

On only while ~/.hive/move_aside.json is there: {"name", "until", "share": 0..1 of the agents by a stable hash of their name, "agents": [names always in]}.
Not for a provider's run, the sandbox or a reviewer: starter.start leaves those as they are."""
import datetime as dt, fcntl, hashlib, json, os, re, signal, subprocess, time
from pathlib import Path

STATE = Path(os.environ.get("HOME", str(Path.home()))) / ".hive"
HOLD_S = 14400     # a holder that nobody ends goes by itself
RENEW_S = 7200     # a run still at work gets a new holder at this age: 323 of 27,588 runs outlast HOLD_S, and from then on no command of theirs could be moved
MIN_S = 5          # a command younger than this ends on its own about as soon
WAIT_S = 8         # `hive wait` returns by itself when a post lands
INTERRUPT_S = 6    # after the person's Interrupt, which ends the command: only what that could not end is moved
AGAIN_S = 3        # between two asks for the same post
TRIES = 5          # then the post waits for the call to end, as it always did
QUIET_S = 180      # nothing open and nothing printed for this long: the input is closed, in case the run waits for more
TAIL = 2 << 20     # after a restart of the starter, how much of a run's output is read again
CHUNK = 8 << 20    # the most read from one run in one pass
HIVE_WAIT = re.compile(r"\bh2 wait\b")
F_SETPIPE_SZ = 1031

kids = {}    # holder pid -> its Popen, while this starter lives
seen = {}    # name -> what its output said so far (Seen)

def folder(): return STATE / "aside"

def now(): return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")

def wanted(name):
    """True: this run keeps its input open. False: it is in the half that doesn't. None: switched off."""
    try:
        t = json.loads((STATE / "move_aside.json").read_text())
        if t.get("until") and now() > str(t["until"]): return None
        if name in (t.get("agents") or []): return True
        return int(hashlib.sha1(f"{t['name']}:{name}".encode()).hexdigest()[:8], 16) / 2**32 < float(t.get("share", 0))
    except Exception: return None

def message(prompt): return (json.dumps({"type": "user", "message": {"role": "user", "content": prompt}}) + "\n").encode()

def shut(ends):
    for fd in ends or ():
        try: os.close(fd)
        except (OSError, TypeError): pass

def opening(prompt):
    """(read end, write end) of a pipe that already holds the opening message, or None if it can't be had: then the run starts as always."""
    ends = None
    try:
        b = message(prompt); ends = os.pipe()
        if len(b) > 65536: fcntl.fcntl(ends[1], F_SETPIPE_SZ, len(b))   # only when needed: big pipes count against one limit for the whole account
        os.set_blocking(ends[1], False)   # a message that doesn't fit is an error here, not a starter that hangs
        if os.write(ends[1], b) != len(b): raise OSError("the opening message did not fit")
        return ends
    except Exception: shut(ends); return None

def start_of(pid):
    try: return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError): return None

def alive(pid, start):
    try: f = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    except OSError: return False
    return f[0] != "Z" and f[19] == start

def holder(name, w):
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HIVE_HOLDS": name}
    return subprocess.Popen(["sleep", str(HOLD_S)], stdin=w, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, cwd="/", start_new_session=True)

def note(name, rec):
    folder().mkdir(parents=True, exist_ok=True)
    f = folder() / f"{name}.json"; tmp = f.with_name(f".{name}.tmp"); tmp.write_text(json.dumps(rec)); os.replace(tmp, f)

def hold(name, w, pid, out):
    """Hand the write end `w` of run `pid`'s input to a holder and note it. `w` is closed here whatever happens, so if there is no holder the
    run reads its message and then the end of its input, like any other. Never raises."""
    p = None
    try:
        end(name)   # one left from an earlier run of this name
        p = holder(name, w)
        rec = {"name": name, "pid": p.pid, "start": start_of(p.pid), "ino": os.fstat(w).st_ino, "run": pid, "run_start": start_of(pid), "out": str(out), "at": time.time()}
        note(name, rec)
        kids[p.pid] = p; seen[name] = Seen(out, 0)
        return True
    except Exception:
        if p:
            try: p.kill(); p.wait(timeout=2)
            except Exception: pass
        return False
    finally: shut((w,))

def renew(name, h, t):
    """A new holder for a run that works on, before the old one goes by itself. The new one takes the pipe over first, so the input never closes
    in between. Returns the note as it is now; when it can't be done, the old holder stays and the next pass tries again."""
    if t - (h.get("held") or h.get("at") or t) < RENEW_S or not alive(h["pid"], h.get("start")): return h
    fd = p = None
    try:
        fd = os.open(f"/proc/{h['pid']}/fd/0", os.O_WRONLY | os.O_NONBLOCK | os.O_CLOEXEC)
        if os.fstat(fd).st_ino != h.get("ino"): return h
        p = holder(name, fd); new = {**h, "pid": p.pid, "start": start_of(p.pid), "held": t}
        note(name, new)
    except Exception:
        if p: p.kill(); p.wait()
        return h
    finally:
        if fd is not None: os.close(fd)
    kids[p.pid] = p; drop(h)
    return new

def end(name):
    """Close a run's input: its holder ends, and the note goes."""
    f = folder() / f"{name}.json"; seen.pop(name, None)
    try: h = json.loads(f.read_text())
    except FileNotFoundError: return
    except (OSError, ValueError): h = {}
    drop(h); f.unlink(missing_ok=True)

def drop(h):
    """End the holder that note `h` names."""
    if h.get("pid") and alive(h["pid"], h.get("start")):
        try: os.kill(h["pid"], signal.SIGKILL)
        except OSError: pass
    if (p := kids.pop(h.get("pid"), None)):
        try: p.wait(timeout=2)
        except subprocess.TimeoutExpired: pass

def send(h, o):
    """One line on a run's input, through its holder. False if it can't be: the holder is gone, or the pipe is full."""
    if not alive(h["pid"], h.get("start")): return False
    fd = None
    try:
        fd = os.open(f"/proc/{h['pid']}/fd/0", os.O_WRONLY | os.O_NONBLOCK | os.O_CLOEXEC)
        if os.fstat(fd).st_ino != h.get("ino"): return False
        b = json.dumps(o).encode() + b"\n"
        return os.write(fd, b) == len(b)   # a line this short goes in whole or not at all (PIPE_BUF)
    except OSError: return False
    finally:
        if fd is not None: os.close(fd)

def when(o, t):
    """The time a line of the stream carries, else t."""
    try: return min(t, dt.datetime.fromisoformat(str(o["timestamp"]).replace("Z", "+00:00")).timestamp())
    except (KeyError, ValueError): return t

class Seen:
    """What one run's output has said so far: its open calls {id: (tool, input, since)}, the ones moved aside, and whether it gave a result."""
    def __init__(self, out, at=None):
        self.out, self.half, self.calls, self.moved, self.done, self.grew = str(out), b"", {}, {}, False, time.time()
        self.post, self.tries, self.asked, self.told = None, 0, 0, set()
        if at is None:   # the starter came back: the end of the file says what is open now
            try: at = max(0, os.path.getsize(self.out) - TAIL)
            except OSError: at = 0
            self.cut = at > 0
        else: self.cut = False
        self.at = at
    def read(self, t):
        with open(self.out, "rb") as f: f.seek(self.at); b = f.read(CHUNK)
        if not b: return
        self.at += len(b); self.grew = t
        *lines, self.half = (self.half + b).split(b"\n")
        if self.cut and lines: lines.pop(0); self.cut = False   # the first line of a tail is a piece of one
        for ln in lines: self.line(ln, t)
    def line(self, ln, t):
        if not any(k in ln for k in (b'"tool_use', b'"tool_result', b'"type":"result"', b'"type": "result"', b'"control_response"')): return
        try: o = json.loads(ln)
        except ValueError: return
        if not isinstance(o, dict): return
        k = o.get("type")
        if k == "result": self.done = True
        elif k == "control_response":
            r = o.get("response") or {}; i = str(r.get("request_id") or "").rpartition(":")[2]
            if (r.get("response") or {}).get("backgrounded") is True and i: self.moved[i] = t
        elif k in ("assistant", "user") and not o.get("parent_tool_use_id"):
            c = (o.get("message") or {}).get("content")
            for x in c if isinstance(c, list) else []:
                if not isinstance(x, dict): continue
                if x.get("type") == "tool_use": self.calls[x.get("id")] = (x.get("name"), x.get("input") or {}, when(o, t))
                elif x.get("type") == "tool_result": self.calls.pop(x.get("tool_use_id"), None)

def front(s):
    """The commands that hold a run up: {call id: (command, since)}. Any other tool, and a command already in the background, ends on its own."""
    return {i: (str(inp.get("command") or ""), at) for i, (tool, inp, at) in s.calls.items() if tool == "Bash" and not inp.get("run_in_background") and i not in s.moved}

def due(cmds, posts, t):
    """Is it time to move `cmds` for `posts`? Once one of them is old enough; `hive wait` and the person's Interrupt get a moment to do it their way."""
    if not any(t - at >= (WAIT_S if HIVE_WAIT.search(c) else MIN_S) for c, at in cmds.values()): return False
    return not all(p.get("interrupt") and t - (epoch(p.get("at")) or 0) < INTERRUPT_S for p in posts)

def epoch(at):
    try: d = dt.datetime.fromisoformat(str(at).replace("Z", "+00:00"))
    except ValueError: return None
    return (d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)).timestamp()

def step(waiting, log, t=None):
    """Once a pass. waiting(name) -> the person's posts not yet handed to that run. Returns the names whose command was just asked for,
    or was moved and whose call is still open (the hook runs for some 6 s then): nothing else may stop that command meanwhile (starter.stop_wait_loops
    ends a wait loop, and what stands after it in the command is lost; a8217 and a9678 lost a moved command that way, 26 Dec)."""
    t, busy = time.time() if t is None else t, set()
    try: files = sorted(folder().glob("[!.]*.json"))
    except OSError: return busy
    for f in files:
        n = f.stem
        try:
            h = json.loads(f.read_text())
            if not alive(h["run"], h.get("run_start")): end(n); continue
            s = seen.get(n)
            if not s or s.out != h["out"]: s = seen[n] = Seen(h["out"])
            s.read(t)
            for i in set(s.moved) - s.told:
                s.told.add(i)
                if s.asked: log(event="aside_moved", name=n, post=s.post, call=i, n=s.tries)   # not after a restart, which reads old answers again
            if s.done: end(n); continue
            if not s.calls and t - max(s.grew, h.get("at") or 0) > QUIET_S: log(event="aside_closed", name=n, why="quiet"); end(n); continue
            h = renew(n, h, t)
            if any(i in s.calls for i in s.moved): busy.add(n)
            cmds = front(s)
            if not cmds: continue
            ps = waiting(n)
            if not ps: continue
            pid = ps[0].get("id")
            if s.post != pid: s.post, s.tries, s.asked = pid, 0, 0
            if s.tries >= TRIES:
                if s.tries == TRIES and t - s.asked >= AGAIN_S: s.tries += 1; log(event="aside_missed", name=n, post=pid, calls=list(cmds))   # Claude Code didn't do it: the post waits for the call to end
                continue
            if not due(cmds, ps, t): continue
            busy.add(n)
            if t - s.asked < AGAIN_S: continue
            s.tries += 1; s.asked = t
            sent = [i for i in cmds if send(h, {"type": "control_request", "request_id": f"hive-aside-{s.tries}:{i}", "request": {"subtype": "background_tasks", "tool_use_id": i}})]
            log(event="aside_ask", name=n, post=pid, calls=sent, age=round(t - min(at for _, at in cmds.values()), 1), n=s.tries, **({} if len(sent) == len(cmds) else {"failed": len(cmds) - len(sent)}))
        except Exception as e:
            log(event="aside_closed", name=n, why=f"{type(e).__name__}: {e}"[:200])
            try: end(n)
            except Exception: pass
    for n in set(seen) - {f.stem for f in files}: seen.pop(n, None)
    return busy
